import type { AbmlDomain, AbmlMolecule } from './abml-model.js';
import { newAbmlComment, numberAbmlForEditing, setAbmlPair, updateAbmlDomains } from './abml-edit.js';
import type { DomainAddress } from './abml-edit.js';
import { assembleChains } from './chain-sequences.js';
import { observedLinkerChange } from './junction-annotations.js';

export interface CrossMabArm {
  readonly ch1: number;
  readonly cl: number;
  readonly hinge: number;
  readonly longName: string;
  readonly shortName: string;
  /** A CH1 ASEQ suffix, an empty string for no transfer, or null if unknown. */
  readonly upper: string | null;
  /** One-based offsets in the current CH1 and CL ASEQ records. */
  readonly endpoints?: CrossMabEndpoints;
  readonly ch1Sequence: string;
  readonly clSequence: string;
  readonly hingeSequence: string;
  readonly eu?: number;
  readonly source: string;
  readonly bond: 'annotated' | 'removed' | 'unknown';
}

export interface CrossMabEndpoints {
  readonly ch1: number;
  readonly cl: number;
}

export interface CrossMabBoundaryOptions {
  readonly boundaryOnly?: boolean;
  readonly endpoints?: CrossMabEndpoints;
}

export interface DisulfideEndpoint {
  readonly domainId: number;
  readonly position: number;
  readonly sequence: string;
  readonly chain: string;
  readonly chainPosition: number;
}

export interface ResidueDisulfide {
  readonly left: DisulfideEndpoint;
  readonly right: DisulfideEndpoint;
  readonly evidence: 'annotated' | 'canonical' | 'predicted';
  readonly source: string;
}

export interface StructureAnnotations {
  readonly version: 1;
  readonly arms: readonly CrossMabArm[];
  readonly disulfides?: readonly ResidueDisulfide[];
}

interface Site {
  readonly chain: number;
  readonly index: number;
  readonly domain: AbmlDomain;
}

export interface DiagramCrossMabArm {
  readonly arm: CrossMabArm;
  readonly crossed: boolean;
  readonly ch1: Site;
  readonly cl: Site;
  readonly upperAtChainEnd: boolean;
}

interface TopologicalCrossMabArm extends DiagramCrossMabArm {
  readonly hinge: Site;
}

export interface CrossMabDetails extends DiagramCrossMabArm {
  readonly ch1JunctionLinker?: AbmlDomain;
  readonly upperEnd: number;
  readonly clEnd: number;
  readonly bondPositions?: CrossMabEndpoints;
  readonly residueBond?: ResidueDisulfide;
  readonly canExchange: boolean;
}

const positive = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const residues = (value: unknown): value is string => typeof value === 'string' && value.length <= 2500 && /^[A-Z]+$/.test(value);
const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= 500;

function isEndpoints(value: unknown, ch1: string, cl: string): value is CrossMabEndpoints {
  return !!value && typeof value === 'object' && 'ch1' in value && 'cl' in value &&
    positive(value.ch1) && positive(value.cl) && ch1[value.ch1 - 1] === 'C' && cl[value.cl - 1] === 'C';
}

function isArm(value: unknown): value is CrossMabArm {
  if (!value || typeof value !== 'object') return false;
  const arm = value as Partial<Record<keyof CrossMabArm, unknown>>;
  if (!positive(arm.ch1) || !positive(arm.cl) || !positive(arm.hinge) || !text(arm.longName) || !text(arm.shortName) ||
    arm.longName === arm.shortName || !residues(arm.ch1Sequence) || !residues(arm.clSequence) || !residues(arm.hingeSequence) ||
    (arm.eu !== undefined && !positive(arm.eu)) || !text(arm.source)) return false;
  const upper = arm.upper;
  if (upper !== null && upper !== '' && (!residues(upper) || upper.length >= arm.ch1Sequence.length || !arm.ch1Sequence.endsWith(upper))) return false;
  if (arm.endpoints !== undefined && !isEndpoints(arm.endpoints, arm.ch1Sequence, arm.clSequence)) return false;
  if (arm.bond === 'unknown') return true;
  if (arm.bond !== 'annotated' && arm.bond !== 'removed') return false;
  // Original v1 records encoded both endpoints at the ends of their ASEQ records.
  return arm.endpoints !== undefined || (!!upper && upper.endsWith('C') && arm.clSequence.endsWith('C'));
}

function localEndpoints(arm: CrossMabArm): CrossMabEndpoints | undefined {
  return arm.endpoints ?? (arm.bond !== 'unknown' ? { ch1: arm.ch1Sequence.length, cl: arm.clSequence.length } : undefined);
}

export const disulfideKey = (a: number, b: number): string => `${Math.min(a, b)}:${Math.max(a, b)}`;

function isDisulfideEndpoint(value: unknown): value is DisulfideEndpoint {
  if (!value || typeof value !== 'object') return false;
  const site = value as Partial<Record<keyof DisulfideEndpoint, unknown>>;
  return positive(site.domainId) && positive(site.position) && positive(site.chainPosition)
    && text(site.chain) && residues(site.sequence) && site.sequence[site.position - 1] === 'C';
}

function isResidueDisulfide(value: unknown): value is ResidueDisulfide {
  if (!value || typeof value !== 'object') return false;
  const bond = value as Partial<Record<keyof ResidueDisulfide, unknown>>;
  return isDisulfideEndpoint(bond.left) && isDisulfideEndpoint(bond.right) && bond.left.domainId !== bond.right.domainId
    && (bond.evidence === 'predicted' || bond.evidence === 'annotated' || bond.evidence === 'canonical') && text(bond.source);
}

export function readStructureAnnotations(value: unknown): StructureAnnotations | undefined {
  if (!value || typeof value !== 'object' || !('version' in value) || value.version !== 1 || !('arms' in value)
      || !Array.isArray(value.arms) || value.arms.length > 64) return undefined;
  // Old projects can store proposals in either an arm or a separate sidecar. Neither is evidence.
  const arms: unknown[] = value.arms.map((arm: unknown): unknown =>
    arm && typeof arm === 'object' && 'bond' in arm && arm.bond === 'designed' ? { ...arm, bond: 'unknown' } : arm);
  if (!arms.every(isArm)) return undefined;
  const ids = arms.flatMap(({ ch1, cl, hinge }) => [ch1, cl, hinge]);
  if (new Set(ids).size !== ids.length) return undefined;
  const bonds = 'disulfides' in value ? value.disulfides : undefined;
  if (bonds !== undefined && (!Array.isArray(bonds) || bonds.length > 4096 || !bonds.every(isResidueDisulfide))) return undefined;
  return { version: 1, arms, ...(bonds ? { disulfides: bonds } : {}) };
}

function sitesById(molecule: AbmlMolecule): { sites: Map<number, Site>; ambiguous: Set<number> } {
  const sites = new Map<number, Site>();
  const ambiguous = new Set<number>();
  for (const [chain, entry] of molecule.chains.entries()) for (const [index, domain] of entry.domains.entries()) {
    if (domain.id === undefined) continue;
    if (sites.has(domain.id) || domain.split !== undefined) ambiguous.add(domain.id);
    sites.set(domain.id, { chain, index, domain });
  }
  return { sites, ambiguous };
}

function topologicalCrossMabArms(molecule: AbmlMolecule, arms: readonly CrossMabArm[],
  { sites, ambiguous }: ReturnType<typeof sitesById>): TopologicalCrossMabArm[] {
  const used = new Set<number>();
  const duplicates = new Set<number>();
  for (const { ch1, cl, hinge } of arms) for (const id of [ch1, cl, hinge]) {
    if (used.has(id)) duplicates.add(id);
    used.add(id);
  }
  return arms.flatMap((arm) => {
    const ch1 = sites.get(arm.ch1);
    const cl = sites.get(arm.cl);
    const hinge = sites.get(arm.hinge);
    if (ch1?.domain.type !== 'CH1' || cl?.domain.type !== 'CL' || hinge?.domain.type !== 'H' || ch1.chain === cl.chain ||
        [arm.ch1, arm.cl, arm.hinge].some(id => ambiguous.has(id) || duplicates.has(id)) ||
        (!ch1.domain.partners.includes(arm.cl) && !cl.domain.partners.includes(arm.ch1))) return [];
    const crossed = hinge.chain === cl.chain;
    const long = crossed ? cl : ch1;
    if (hinge.chain !== long.chain || hinge.index <= long.index) return [];
    const upperAtChainEnd = !!arm.upper && crossed && ch1.index === (molecule.chains[ch1.chain]?.domains.length ?? 0) - 1;
    return [{ arm, crossed, ch1, cl, hinge, upperAtChainEnd }];
  });
}

/** View of the supplied structure evidence, checked only against the current topology. */
export function diagramCrossMabArms(molecule: AbmlMolecule, annotations?: StructureAnnotations): DiagramCrossMabArm[] {
  if (!annotations?.arms.length) return [];
  return topologicalCrossMabArms(molecule, annotations.arms, sitesById(molecule));
}

export function crossMabDetails(molecule: AbmlMolecule, annotations?: StructureAnnotations): CrossMabDetails[] {
  if (!annotations?.arms.length) return [];
  const ids = sitesById(molecule);
  const { ambiguous } = ids;
  const seqs = new Map<number, string | null>();
  for (const { id, kind, value } of molecule.sequences) {
    if (kind === 'ASEQ') seqs.set(id, seqs.has(id) ? null : value);
  }
  function end({ chain, index }: Site): number | undefined {
    let total = 0;
    for (const { id } of molecule.chains[chain]?.domains.slice(0, index + 1) ?? []) {
      const sequence = id === undefined || ambiguous.has(id) ? undefined : seqs.get(id);
      if (!sequence) return undefined;
      total += sequence.length;
    }
    return total;
  }
  const importedBonds = new Map<string, ResidueDisulfide | null>();
  for (const { bond } of residueDisulfideDetails(molecule, annotations)) {
    const key = disulfideKey(bond.left.domainId, bond.right.domainId);
    importedBonds.set(key, importedBonds.has(key) ? null : bond);
  }
  return topologicalCrossMabArms(molecule, annotations.arms, ids).flatMap(({ arm, ch1, cl, hinge, crossed, upperAtChainEnd }) => {
    if (!isArm(arm) || seqs.get(arm.ch1) !== arm.ch1Sequence || seqs.get(arm.cl) !== arm.clSequence
        || seqs.get(arm.hinge) !== arm.hingeSequence) return [];
    const long = crossed ? cl : ch1;
    const short = crossed ? ch1 : cl;
    const longDomains = molecule.chains[long.chain]?.domains;
    const shortDomains = molecule.chains[short.chain]?.domains;
    if (!longDomains || !shortDomains) return [];
    const ch1Domains = crossed ? shortDomains : longDomains;
    const seam = ch1Domains[ch1.index - 1];
    const ch1JunctionLinker = seam?.id !== undefined && !ambiguous.has(seam.id) && !seam.partners.length &&
      observedLinkerChange(ch1Domains[ch1.index - 2], seam, ch1.domain, seqs.get(seam.id)) ? seam : undefined;
    const expectedLong = 1 + Number(!crossed && !!ch1JunctionLinker);
    const expectedShort = 1 + Number(crossed && !!ch1JunctionLinker);
    const canExchange = arm.upper !== null && long.index === expectedLong && short.index === expectedShort
      && shortDomains.length === short.index + 1 && hinge.index === long.index + 1
      && longDomains[0]?.type === 'VH' && shortDomains[0]?.type === 'VL'
      && longDomains[hinge.index + 1]?.type === 'CH2' && longDomains[hinge.index + 2]?.type === 'CH3';
    const upperEnd = end(ch1);
    const clEnd = end(cl);
    if (upperEnd === undefined || clEnd === undefined) return [];
    const residueBond = arm.bond === 'unknown' ? importedBonds.get(disulfideKey(arm.ch1, arm.cl)) : undefined;
    const endpoints = residueBond
      ? residueBond.left.domainId === arm.ch1 ? { ch1: residueBond.left.position, cl: residueBond.right.position }
        : { ch1: residueBond.right.position, cl: residueBond.left.position }
      : localEndpoints(arm);
    const bondPositions = endpoints ? { ch1: upperEnd - arm.ch1Sequence.length + endpoints.ch1,
      cl: clEnd - arm.clSequence.length + endpoints.cl } : undefined;
    return [{ arm, crossed, ch1, cl, upperEnd, clEnd, upperAtChainEnd, canExchange,
      ...(ch1JunctionLinker ? { ch1JunctionLinker } : {}), ...(bondPositions ? { bondPositions } : {}), ...(residueBond ? { residueBond } : {}) }];
  });
}

export interface ResidueDisulfideDetail {
  readonly bond: ResidueDisulfide;
  readonly leftPosition: number;
  readonly rightPosition: number;
  readonly leftChain: number;
  readonly rightChain: number;
}

export function residueDisulfideDetails(molecule: AbmlMolecule, annotations?: StructureAnnotations): ResidueDisulfideDetail[] {
  if (!annotations?.disulfides?.length) return [];
  const sites = new Map<number, { domain: AbmlDomain; chain: number; start: number | null; sequence: string | null } | null>();
  for (const { chainIndex, segments } of assembleChains(molecule)) {
    let offset: number | null = 0;
    for (const { domain, sequence, origin, length } of segments) {
      if (domain.id !== undefined) sites.set(domain.id, sites.has(domain.id) || domain.split !== undefined ? null : {
        domain, chain: chainIndex, start: offset, sequence: origin === 'aseq' ? sequence : null,
      });
      offset = offset === null || length === null ? null : offset + length;
    }
  }
  const used = new Set<string>();
  return annotations.disulfides.flatMap(bond => {
    const left = sites.get(bond.left.domainId);
    const right = sites.get(bond.right.domainId);
    if (!left || !right || left.chain === right.chain || left.sequence !== bond.left.sequence || right.sequence !== bond.right.sequence
      || left.start === null || right.start === null) return [];
    const link = left.domain.partners.indexOf(bond.right.domainId);
    const reverse = right.domain.partners.indexOf(bond.left.domainId);
    if (!((left.domain.disulfides[link] ?? 0) > 0 && (right.domain.disulfides[reverse] ?? 0) > 0)) return [];
    const keys = [bond.left, bond.right].map(site => `${site.domainId}:${site.position}`);
    if (keys.some(key => used.has(key))) return [];
    keys.forEach(key => used.add(key));
    return [{ bond, leftPosition: left.start + bond.left.position, rightPosition: right.start + bond.right.position,
      leftChain: left.chain, rightChain: right.chain }];
  });
}

export function validatedStructureAnnotations(molecule: AbmlMolecule, annotations?: StructureAnnotations): StructureAnnotations | undefined {
  if (!annotations) return undefined;
  const arms = crossMabDetails(molecule, annotations).map(({ arm }) => arm);
  const bonds = residueDisulfideDetails(molecule, annotations).map(({ bond }) => bond);
  if (!arms.length && !bonds.length) return undefined;
  if (!('designedDisulfides' in annotations) && arms.length === annotations.arms.length &&
      bonds.length === (annotations.disulfides?.length ?? 0)) return annotations;
  return { version: 1, arms, ...(bonds.length ? { disulfides: bonds } : {}) };
}

export function editAbmlDisulfide(molecule: AbmlMolecule, annotations: StructureAnnotations | undefined,
  first: DomainAddress, second: DomainAddress, enabled: boolean): { molecule: AbmlMolecule; annotations: StructureAnnotations | undefined } {
  const a = molecule.chains[first.chain]?.domains[first.index];
  const b = molecule.chains[second.chain]?.domains[second.index];
  if (!a || !b || first.chain === second.chain || a.split !== undefined || b.split !== undefined) return { molecule, annotations };
  const numbered = numberAbmlForEditing(molecule);
  const from = numbered.chains[first.chain]?.domains[first.index]?.id;
  const to = numbered.chains[second.chain]?.domains[second.index]?.id;
  if (from === undefined || to === undefined || from === to) return { molecule, annotations };
  const { ambiguous } = sitesById(numbered);
  if (ambiguous.has(from) || ambiguous.has(to)) return { molecule, annotations };
  const key = disulfideKey(from, to);
  const arm = diagramCrossMabArms(numbered, annotations).find(({ arm }) => disulfideKey(arm.ch1, arm.cl) === key)?.arm;
  const declared = Math.max(a.disulfides[a.partners.indexOf(to)] ?? 0, b.disulfides[b.partners.indexOf(from)] ?? 0) > 0;
  const bonds = annotations?.disulfides ?? [];
  const others = bonds.filter(({ left, right }) => disulfideKey(left.domainId, right.domainId) !== key);
  const connected = declared || arm?.bond === 'annotated' || others.length !== bonds.length;
  if (connected === enabled) return { molecule, annotations };
  const next = enabled || declared ? setAbmlPair(numbered, from, to, enabled ? 1 : 0) : molecule;
  const arms = (annotations?.arms ?? []).map((entry): CrossMabArm => {
    if (entry !== arm || entry.bond === 'unknown') return entry;
    const endpoints = localEndpoints(entry);
    return { ...entry, ...(endpoints ? { endpoints } : {}), bond: enabled ? 'unknown' : 'removed' };
  });
  return { molecule: next, annotations: arms.length || others.length
    ? { version: 1, arms, ...(others.length ? { disulfides: others } : {}) } : undefined };
}

export function annotateCrossMabArm(molecule: AbmlMolecule, selected: number, upper: string | null, source: string,
  options: CrossMabBoundaryOptions = {}): { molecule: AbmlMolecule; arm: CrossMabArm } {
  const sites = molecule.chains.flatMap(({ domains }, chain) => domains.map((domain, index) => ({ chain, index, domain })));
  const picked = sites.find(({ domain }) => domain.id === selected);
  const partners = picked && sites.filter(({ domain }) =>
    (picked.domain.type === 'CH1' && domain.type === 'CL' || picked.domain.type === 'CL' && domain.type === 'CH1')
    && domain.id !== undefined && (picked.domain.partners.includes(domain.id) || domain.partners.includes(selected)));
  const partner = partners?.[0];
  if (!picked || partners?.length !== 1 || !partner) throw new Error('Pair the CH1 and CL of a single Fab arm first.');
  const ch1 = picked.domain.type === 'CH1' ? picked : partner;
  const cl = picked.domain.type === 'CL' ? picked : partner;
  const hinges = sites.filter(({ chain, index, domain }) => domain.type === 'H' &&
    ((chain === ch1.chain && index > ch1.index) || (chain === cl.chain && index > cl.index)));
  const hinge = hinges.length === 1 ? hinges[0] : undefined;
  const ch1Id = ch1.domain.id;
  const clId = cl.domain.id;
  const hingeId = hinge?.domain.id;
  if (!hinge || ch1Id === undefined || clId === undefined || hingeId === undefined) throw new Error('The Fc-bearing chain needs a numbered hinge.');
  const aseq = (id: number) => molecule.sequences.find((record) => record.kind === 'ASEQ' && record.id === id)?.value;
  const ch1Seq = aseq(ch1Id);
  const clSeq = aseq(clId);
  const hingeSeq = aseq(hingeId);
  if (!ch1Seq || !clSeq || !hingeSeq) throw new Error('Add amino-acid sequence records for CH1, CL and the hinge first.');
  if (!text(source) || (upper && !residues(upper))) throw new Error('Enter a valid transfer sequence and a source.');
  const bond = options.boundaryOnly || (!upper && !options.endpoints) ? 'unknown' : 'annotated';
  if (bond === 'annotated' && !options.endpoints && (!upper?.endsWith('C') || !clSeq.endsWith('C'))) {
    throw new Error('Enter an upper-hinge sequence ending in C and a CL ending in C, or specify the two cysteine offsets.');
  }
  const crossed = hinge.chain === cl.chain;
  const atHingeStart = !!upper && hingeSeq.startsWith(upper);
  const moveFromHinge = !crossed && hinge.index === ch1.index + 1 && atHingeStart && !ch1Seq.endsWith(upper!);
  if (upper && !ch1Seq.endsWith(upper) && !moveFromHinge) throw new Error('The fragment must be at the end of CH1 or at the beginning of its adjacent hinge.');
  if (!crossed && atHingeStart && !moveFromHinge) throw new Error('The fragment is present in both records. Resolve the boundary in AbML first.');
  if (moveFromHinge && molecule.sequences.some(({ id, kind }) => kind === 'DSEQ' && (id === ch1Id || id === hingeId))) {
    throw new Error('Align the amino-acid and DNA records to this boundary in AbML first.');
  }
  const arm: CrossMabArm = { ch1: ch1Id, cl: clId, hinge: hingeId, upper,
    longName: `Chain ${hinge.chain + 1}`, shortName: `Chain ${(crossed ? ch1 : cl).chain + 1}`,
    ch1Sequence: moveFromHinge ? ch1Seq + upper : ch1Seq, clSequence: clSeq,
    hingeSequence: moveFromHinge ? hingeSeq.slice(upper!.length) : hingeSeq, source, bond,
    ...(options.endpoints ? { endpoints: options.endpoints } : {}) };
  if (options.endpoints && !isEndpoints(options.endpoints, arm.ch1Sequence, arm.clSequence)) {
    throw new Error('Each endpoint must identify a cysteine in the final CH1 or CL sequence.');
  }
  const updated = moveFromHinge ? updateAbmlDomains(molecule, (domain) => {
    if (domain.id !== hingeId) return domain;
    const groups = domain.commentGroups.map((group) => group.filter(({ key }) => key !== 'LENGTH')).filter(({ length }) => length);
    return { ...domain, commentGroups: [...groups, [newAbmlComment('LENGTH', String(arm.hingeSequence.length))]] };
  }) : molecule;
  const next = moveFromHinge ? { ...updated, sequences: updated.sequences.map((record) => {
    if (record.kind === 'ASEQ' && record.id === ch1Id) return { ...record, value: arm.ch1Sequence };
    if (record.kind === 'ASEQ' && record.id === hingeId) return { ...record, value: arm.hingeSequence };
    return record;
  }) } : updated;
  const [details] = crossMabDetails(next, { version: 1, arms: [arm] });
  if (!details) throw new Error('The paired Fab constants and hinge need unambiguous sequence records and physical chain positions.');
  return { molecule: next, arm };
}

/** Swap the two supported Fab constants; the upper-hinge suffix travels in the CH1 record. */
export function exchangeCrossMabArm(source: string, details: CrossMabDetails): string {
  if (!details.canExchange) return source;
  const { ch1, cl, ch1JunctionLinker } = details;
  const a = { start: ch1JunctionLinker?.span.start ?? ch1.domain.span.start, end: ch1.domain.span.end };
  const b = cl.domain.span;
  const [left, right] = a.start < b.start ? [a, b] : [b, a];
  return source.slice(0, left.start) + source.slice(right.start, right.end) + source.slice(left.end, right.start)
    + source.slice(left.start, left.end) + source.slice(right.end);
}

export function describeCrossMabBond({ arm, crossed, bondPositions, residueBond }: CrossMabDetails): string {
  if (!bondPositions) return `Residue-level disulfide unknown · ${arm.source}`;
  const ch1Chain = crossed ? arm.shortName : arm.longName;
  const clChain = crossed ? arm.longName : arm.shortName;
  const status = residueBond ? `${residueBond.evidence} bond` :
    { annotated: 'annotated bond', removed: 'bond removed from this design', unknown: 'bond evidence unknown' }[arm.bond];
  return `${ch1Chain} Cys${bondPositions.ch1} ↔ ${clChain} Cys${bondPositions.cl} · ${status} · ${residueBond?.source ?? arm.source}${arm.eu === undefined ? '' : ` (source notation: EU Cys${arm.eu})`}`;
}
