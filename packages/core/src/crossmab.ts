import { displayResidueSites } from './sequence-references.js';
import { englishReviewText } from './engineering-review-text.js';
import type { EngineeringReviewText } from './engineering-review-text.js';
import type { AbmlDomain, AbmlMolecule } from './abml-model.js';
import { adjustAbmlLength, numberAbmlForEditing, setAbmlPair, updateAbmlDomains } from './abml-edit.js';
import { extractDomainSequences, withDomainSequences } from './abml-model.js';
import { extractDomainMetadata, withDomainMetadata } from './project-domain-metadata.js';
import { parseAbml } from './abml-parser.js';
import { serializeStructureAbml } from './abml-serializer.js';
import type { BackendEuNumbering, DomainAnnotationBinding } from './domain-annotations.js';
import { sha256Ascii } from './sha256-ascii.js';
import type { DomainAddress } from './abml-edit.js';
import { assembleChains } from './chain-sequences.js';
import { observedLinkerChange } from './junction-annotations.js';
import type { DisulfideEndpoint, ResidueDisulfide } from './residue-disulfide-evidence.js';
import { boundResidueDisulfides } from './residue-disulfide-evidence.js';
export type { DisulfideEndpoint, ResidueDisulfide } from './residue-disulfide-evidence.js';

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
  readonly ch1Eu?: BackendEuNumbering;
  readonly annotations?: StructureAnnotations;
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
  const sites = new Map<number, { chain: number; start: number | null; sequence: string; part: number }[]>();
  for (const { chainIndex, segments } of assembleChains(molecule)) {
    let offset: number | null = 0;
    for (const { domain, sequence, origin, length } of segments) {
      if (domain.id !== undefined && origin === 'aseq' && sequence !== null) {
        const parts = sites.get(domain.id) ?? [];
        parts.push({ chain: chainIndex, start: offset, sequence, part: domain.split ?? 0 });
        sites.set(domain.id, parts);
      }
      offset = offset === null || length === null ? null : offset + length;
    }
  }
  const locate = (site: DisulfideEndpoint): { position: number; chain: number } | undefined => {
    const parts = sites.get(site.domainId)?.toSorted((a, b) => a.part - b.part);
    if (parts?.map(part => part.sequence).join('') !== site.sequence) return undefined;
    let position = site.position;
    for (const part of parts) {
      if (position <= part.sequence.length) return part.start === null ? undefined : { chain: part.chain, position: part.start + position };
      position -= part.sequence.length;
    }
    return undefined;
  };
  const used = new Set<string>();
  return boundResidueDisulfides(molecule, annotations.disulfides).flatMap(bond => {
    const left = locate(bond.left);
    const right = locate(bond.right);
    if (!left || !right) return [];
    const keys = [bond.left, bond.right].map(site => `${site.domainId}:${site.position}`);
    if (keys.some(key => used.has(key))) return [];
    keys.forEach(key => used.add(key));
    return [{ bond, leftPosition: left.position, rightPosition: right.position,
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
  first: DomainAddress, second: DomainAddress, enabled: boolean, count?: number): { molecule: AbmlMolecule; annotations: StructureAnnotations | undefined } {
  const a = molecule.chains[first.chain]?.domains[first.index];
  const b = molecule.chains[second.chain]?.domains[second.index];
  if (!a || !b || a === b || a.split !== undefined || b.split !== undefined) return { molecule, annotations };
  const hingePair = a.type === 'H' && b.type === 'H';
  if (count !== undefined && (!positive(count) || (!hingePair && count !== 1))) throw Error('Enter a positive bond count for a hinge pair.');
  const numbered = numberAbmlForEditing(molecule);
  const from = numbered.chains[first.chain]?.domains[first.index]?.id;
  const to = numbered.chains[second.chain]?.domains[second.index]?.id;
  if (from === undefined || to === undefined || from === to) return { molecule, annotations };
  const { ambiguous } = sitesById(numbered);
  if (ambiguous.has(from) || ambiguous.has(to)) return { molecule, annotations };
  const key = disulfideKey(from, to);
  const arm = diagramCrossMabArms(numbered, annotations).find(({ arm }) => disulfideKey(arm.ch1, arm.cl) === key)?.arm;
  const leftCount = a.disulfides[a.partners.indexOf(to)] ?? 0;
  const rightCount = b.disulfides[b.partners.indexOf(from)] ?? 0;
  const declared = Math.max(leftCount, rightCount);
  const bonds = annotations?.disulfides ?? [];
  const others = bonds.filter(({ left, right }) => disulfideKey(left.domainId, right.domainId) !== key);
  const connected = declared > 0 || arm?.bond === 'annotated' || others.length !== bonds.length;
  if (connected === enabled && (!enabled || leftCount === rightCount && (count === undefined || count === declared))) {
    return { molecule, annotations };
  }
  const nextCount = enabled ? count ?? (declared || (hingePair ? 2 : 1)) : 0;
  if (enabled && nextCount < bonds.length - others.length) throw Error('Remove the residue-level hinge bond annotations before reducing their declared count.');
  const next = enabled || declared ? setAbmlPair(numbered, from, to, nextCount) : molecule;
  const arms = (annotations?.arms ?? []).map((entry): CrossMabArm => {
    if (entry !== arm || entry.bond === 'unknown') return entry;
    const endpoints = localEndpoints(entry);
    return { ...entry, ...(endpoints ? { endpoints } : {}), bond: enabled ? 'unknown' : 'removed' };
  });
  if (connected && enabled) return { molecule: next, annotations };
  return { molecule: next, annotations: arms.length || others.length
    ? { version: 1, arms, ...(others.length ? { disulfides: others } : {}) } : undefined };
}

export function annotateCrossMabArm(molecule: AbmlMolecule, selected: number, upper: string | null, source: string,
  options: CrossMabBoundaryOptions = {}): { molecule: AbmlMolecule; arm: CrossMabArm; disulfides?: readonly ResidueDisulfide[] } {
  const sites = molecule.chains.flatMap(({ domains }, chain) => domains.map((domain, index) => ({ chain, index, domain })));
  const picked = sites.find(({ domain }) => domain.id === selected);
  const partners = picked && sites.filter(({ domain }) =>
    (picked.domain.type === 'CH1' && domain.type === 'CL' || picked.domain.type === 'CL' && domain.type === 'CH1')
    && domain.id !== undefined && (picked.domain.partners.includes(domain.id) || domain.partners.includes(selected)));
  const partner = partners?.[0];
  if (!picked || partners?.length !== 1 || !partner) throw new Error('Pair the CH1 and CL of a single Fab arm first.');
  const ch1 = picked.domain.type === 'CH1' ? picked : partner;
  const cl = picked.domain.type === 'CL' ? picked : partner;
  const hinges = sites.filter(({ chain, index, domain }) => domain.type === 'H' && [ch1, cl].some(constant =>
    chain === constant.chain && index > constant.index && molecule.chains[chain]!.domains
      .slice(constant.index + 1, index).every(intermediate => intermediate.type === 'L')));
  const adjacent = hinges.filter(site => [ch1, cl].some(constant => site.chain === constant.chain && site.index === constant.index + 1));
  const candidates = adjacent.length ? adjacent : hinges;
  const hinge = candidates.length === 1 ? candidates[0] : undefined;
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
  const eu131 = upper === '' && options.ch1Eu?.aseq_sha256 === sha256Ascii(ch1Seq) && options.ch1Eu.reference === 'P01861' && !options.ch1Eu.alternate_reference
    ? options.ch1Eu.residues.find(site => site.eu === 131 && site.observed === 'C' && ch1Seq[site.domain_position - 1] === 'C')?.domain_position : undefined;
  const clPosition = clSeq.endsWith('TECS') || clSeq.endsWith('AECS') ? clSeq.length - 1 : clSeq.endsWith('GEC') ? clSeq.length : undefined;
  const crossed = hinge.chain === cl.chain;
  const atHingeStart = !!upper && hingeSeq.startsWith(upper);
  const moveFromHinge = !crossed && hinge.index === ch1.index + 1 && atHingeStart && !ch1Seq.endsWith(upper!);
  if (upper && !ch1Seq.endsWith(upper) && !moveFromHinge) throw new Error('The fragment must be at the end of CH1 or at the beginning of its adjacent hinge.');
  if (!crossed && atHingeStart && !moveFromHinge) throw new Error('The fragment is present in both records. Resolve the boundary in AbML first.');
  if (moveFromHinge && molecule.sequences.some(({ id, kind }) => kind === 'DSEQ' && (id === ch1Id || id === hingeId))) {
    throw new Error('Align the amino-acid and DNA records to this boundary in AbML first.');
  }
  const ch1Sequence = moveFromHinge ? ch1Seq + upper : ch1Seq;
  const ch1Position = upper?.endsWith('C') ? ch1Sequence.length : eu131;
  const endpoints = options.endpoints ?? (ch1Position && clPosition ? { ch1: ch1Position, cl: clPosition } : undefined);
  const bond = options.boundaryOnly || (!upper && !endpoints) ? 'unknown' : 'annotated';
  if ((endpoints && !isEndpoints(endpoints, ch1Sequence, clSeq)) || ((bond === 'annotated' || options.boundaryOnly === false) && !endpoints)) {
    throw new Error('Specify cysteine offsets or use an upper-hinge cysteine and a recognized CL terminus.');
  }
  const arm: CrossMabArm = { ch1: ch1Id, cl: clId, hinge: hingeId, upper,
    longName: `Chain ${hinge.chain + 1}`, shortName: `Chain ${(crossed ? ch1 : cl).chain + 1}`,
    ch1Sequence, clSequence: clSeq,
    hingeSequence: moveFromHinge ? hingeSeq.slice(upper!.length) : hingeSeq, source, bond,
    ...(endpoints ? { endpoints } : {}), ...(eu131 ? { eu: 131 } : {}) };
  const updated = moveFromHinge ? updateAbmlDomains(molecule, (domain) => {
    if (domain.id === ch1Id) return adjustAbmlLength(domain, ch1Seq.length, ch1Sequence.length);
    if (domain.id === hingeId) return adjustAbmlLength(domain, hingeSeq.length, arm.hingeSequence.length);
    return domain;
  }) : molecule;
  let next = moveFromHinge ? { ...updated, sequences: updated.sequences.map((record) => {
    if (record.kind === 'ASEQ' && record.id === ch1Id) return { ...record, value: arm.ch1Sequence };
    if (record.kind === 'ASEQ' && record.id === hingeId) return { ...record, value: arm.hingeSequence };
    return record;
  }) } : updated;
  let disulfides = options.annotations?.disulfides;
  if (moveFromHinge) {
    const transferred = upper!.length;
    const count = Math.max(hinge.domain.disulfides[hinge.domain.partners.indexOf(clId)] ?? 0,
      cl.domain.disulfides[cl.domain.partners.indexOf(hingeId)] ?? 0);
    if (count) {
      const currentCount = Math.max(ch1.domain.disulfides[ch1.domain.partners.indexOf(clId)] ?? 0,
        cl.domain.disulfides[cl.domain.partners.indexOf(ch1Id)] ?? 0);
      next = setAbmlPair(setAbmlPair(next, hingeId, clId, null), ch1Id, clId, Math.max(count, currentCount));
    }
    const rebase = (site: DisulfideEndpoint): DisulfideEndpoint => {
      if (site.domainId === ch1Id && site.sequence === ch1Seq) return { ...site, sequence: ch1Sequence };
      if (site.domainId !== hingeId || site.sequence !== hingeSeq) return site;
      return site.position <= transferred
        ? { ...site, domainId: ch1Id, position: ch1Seq.length + site.position, sequence: ch1Sequence }
        : { ...site, position: site.position - transferred, sequence: arm.hingeSequence };
    };
    disulfides = residueDisulfideDetails(molecule, options.annotations).map(({ bond }) => ({
      ...bond, left: rebase(bond.left), right: rebase(bond.right),
    }));
  }
  const [details] = crossMabDetails(next, { version: 1, arms: [arm] });
  if (!details) throw new Error('The paired Fab constants and hinge need unambiguous sequence records and physical chain positions.');
  return { molecule: next, arm, ...(disulfides?.length ? { disulfides } : {}) };
}

/** Restore only after the constants have returned to their conventional chains. */
export function restoreFabBoundary(molecule: AbmlMolecule, arm: CrossMabArm, annotations: StructureAnnotations) {
  const { ch1, cl, hinge, upper, ch1Sequence, hingeSequence } = arm;
  if (!upper) return { molecule, annotations };
  const sites = molecule.chains.flatMap(({ domains }) => domains.filter(domain => domain.id === ch1 || domain.id === hinge));
  const [constant] = sites.filter(domain => domain.id === ch1);
  const adjacent = molecule.chains.some(({ domains }) => domains.some((domain, i) =>
    domain === constant && domains[i + 1]?.id === hinge && domains[i + 1]?.type === 'H'));
  const records = molecule.sequences.filter(record => record.id === ch1 || record.id === hinge);
  const core = ch1Sequence.slice(0, -upper.length);
  if (!arm.source.trim() || !adjacent || constant?.type !== 'CH1' || sites.length !== 2 || sites.some(domain => domain.split !== undefined)
    || !core || !ch1Sequence.endsWith(upper) || core.endsWith(upper) || hingeSequence.startsWith(upper)
    || records.length !== 2 || !records.some(r => r.kind === 'ASEQ' && r.id === ch1 && r.value === ch1Sequence)
    || !records.some(r => r.kind === 'ASEQ' && r.id === hinge && r.value === hingeSequence)) {
    throw new Error('The fragment must be at the end of CH1 or at the beginning of its adjacent hinge.');
  }
  const full = upper + hingeSequence;
  const adjusted = updateAbmlDomains(molecule, domain => domain.id === ch1
    ? adjustAbmlLength(domain, ch1Sequence.length, core.length) : domain.id === hinge
      ? adjustAbmlLength(domain, hingeSequence.length, full.length) : domain);
  let next = { ...adjusted, sequences: adjusted.sequences.map(record => record.id === ch1 ? { ...record, value: core }
    : record.id === hinge ? { ...record, value: full } : record) } as AbmlMolecule;
  const count = constant.disulfides[constant.partners.indexOf(cl)] ?? 0;
  if (count && (arm.endpoints?.ch1 ?? ch1Sequence.length) > core.length) {
    next = setAbmlPair(setAbmlPair(next, ch1, cl, 0), hinge, cl, count);
  }
  function rebase(site: DisulfideEndpoint, chainPosition: number): DisulfideEndpoint {
    if (site.domainId === hinge) return { ...site, chainPosition, sequence: full, position: upper!.length + site.position };
    if (site.domainId !== ch1) return site.domainId === cl ? { ...site, chainPosition } : site;
    return site.position <= core.length ? { ...site, chainPosition, sequence: core }
      : { ...site, chainPosition, domainId: hinge, sequence: full, position: site.position - core.length };
  }
  const disulfides = residueDisulfideDetails(molecule, annotations).map(({ bond, leftPosition, rightPosition }) => ({
    ...bond, left: rebase(bond.left, leftPosition), right: rebase(bond.right, rightPosition),
  }));
  return { molecule: next, annotations: { ...annotations, arms: annotations.arms.filter(item => item.ch1 !== ch1), disulfides } };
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

export function fabCrossoverTopology(molecule: AbmlMolecule) {
  const { sites, ambiguous } = sitesById(molecule);
  const constants = [...sites.values()].filter(({ domain }) => (domain.type === 'CH1' || domain.type === 'CL') && !ambiguous.has(domain.id!));
  const partners = (site: Site, type: 'CH1' | 'CL') => constants.filter(target => target.domain.type === type
    && (site.domain.partners.includes(target.domain.id!) || target.domain.partners.includes(site.domain.id!)));
  const priorVariable = (site: Site) => {
    const domains = molecule.chains[site.chain]!.domains;
    const prior = domains[site.index - 1];
    return prior?.type === 'L' ? domains[site.index - 2]?.type : prior?.type;
  };
  return constants.flatMap(ch1 => {
    if (ch1.domain.type !== 'CH1') return [];
    const [cl, ...others] = partners(ch1, 'CL');
    if (!cl || others.length || ch1.chain === cl.chain || partners(cl, 'CH1').length !== 1
      || !ch1.domain.partners.includes(cl.domain.id!) || !cl.domain.partners.includes(ch1.domain.id!)) return [];
    const heavy = priorVariable(ch1);
    const light = priorVariable(cl);
    const domains = molecule.chains[cl.chain]!.domains;
    const crossConstant = domains[cl.index + 1]?.type === 'H' || domains.slice(cl.index + 1).some(domain => domain.type === 'CH3');
    const kind = heavy === 'VH' && light === 'VL' ? crossConstant ? 'CrossMab Fab' : 'Conventional Fab'
      : heavy === 'VL' && light === 'VH' ? crossConstant ? 'CrossMab CH1–CL' : 'CrossMab VH–VL' : undefined;
    const fcChain = crossConstant ? cl.chain : ch1.chain;
    return kind ? [{ ch1, cl, kind, fcChain }] : [];
  });
}

export function describeCrossMabBond({ arm, crossed, bondPositions, residueBond }: CrossMabDetails, text: EngineeringReviewText = englishReviewText): string {
  if (!bondPositions) return text('crossMabBondUnknown', 'Residue-level disulfide unknown · {{0}}', displayResidueSites(arm.source));
  const ch1Chain = crossed ? arm.shortName : arm.longName;
  const clChain = crossed ? arm.longName : arm.shortName;
  const evidence = residueBond?.evidence ?? arm.bond;
  const status = {
    annotated: () => text('crossMabBondAnnotated', 'annotated bond'),
    canonical: () => text('crossMabBondCanonical', 'canonical bond'),
    predicted: () => text('crossMabBondPredicted', 'predicted bond'),
    removed: () => text('crossMabBondRemoved', 'bond removed from this design'),
    unknown: () => text('crossMabBondUnknownEvidence', 'bond evidence unknown'),
  }[evidence]();
  return `${ch1Chain} C${bondPositions.ch1} ↔ ${clChain} C${bondPositions.cl} · ${status} · ${displayResidueSites(residueBond?.source ?? arm.source)}${arm.eu === undefined ? '' : text('crossMabBondSource', ' (source notation: EU C{{0}})', arm.eu)}`;
}

/** Prepare each arm independently. No boundary changes are committed until exchange. */
export function automaticFabExchanges(molecule: AbmlMolecule, existing: StructureAnnotations | undefined,
  bindings: ReadonlyMap<number, DomainAnnotationBinding> | undefined) {
  const aseq = (id?: number) => molecule.sequences.find(s => s.kind === 'ASEQ' && s.id === id)?.value;
  return fabCrossoverTopology(molecule).flatMap(({ ch1, cl, kind, fcChain }) => {
    const id = ch1.domain.id!;
    if (existing?.arms.some(a => a.ch1 === id || a.cl === cl.domain.id)
      || (kind !== 'Conventional Fab' && kind !== 'CrossMab CH1–CL')) return [];
    const ch1Eu = bindings?.get(id)?.eu;
    if (!ch1Eu || ch1Eu.alternate_reference) return [];
    const constant = fcChain === ch1.chain ? ch1 : cl;
    const hinge = molecule.chains[fcChain]?.domains[constant.index + 1];
    if (hinge?.type !== 'H') return [];
    const h = aseq(hinge.id);
    const upper = ch1Eu.reference === 'P01861' && h?.startsWith('ESKYG') ? ''
      : ['P01857', 'Y14737'].includes(ch1Eu.reference)
        && (kind === 'Conventional Fab' ? h?.startsWith('EPKSC') : aseq(id)?.endsWith('EPKSC')) ? 'EPKSC' : undefined;
    if (upper === undefined) return [];
    try {
      const prepared = annotateCrossMabArm(molecule, id, upper, ch1Eu.reference, {
        boundaryOnly: true, ch1Eu, ...(existing ? { annotations: existing } : {}),
      });
      const sites = prepared.disulfides?.flatMap(bond => [bond.left, bond.right]) ?? [];
      const ch1Site = sites.find(site => site.domainId === id && site.position === prepared.arm.endpoints?.ch1);
      const clSite = sites.find(site => site.domainId === prepared.arm.cl && site.position === prepared.arm.endpoints?.cl);
      const eu = hinge.id === undefined ? undefined : bindings?.get(hinge.id)?.eu?.residues.find(row =>
        row.domain_position === upper.length && row.observed === 'C')?.eu;
      const arm = { ...prepared.arm, ...(ch1Site && clSite ? {
        longName: clSite.chain,
        shortName: ch1Site.chain,
      } : {}), ...(eu ? { eu } : {}) };
      const annotations: StructureAnnotations = { version: 1, arms: [...(existing?.arms ?? []), arm],
        ...(prepared.disulfides ? { disulfides: prepared.disulfides } : {}) };
      const source = serializeStructureAbml(prepared.molecule);
      const sequences = extractDomainSequences(prepared.molecule);
      const model = withDomainMetadata(withDomainSequences(parseAbml(source).molecule, sequences), extractDomainMetadata(prepared.molecule));
      const details = crossMabDetails(model, annotations).find(a => a.arm.ch1 === id);
      return details?.canExchange ? [{ details, source, sequences, annotations }] : [];
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      return [];
    }
  });
}

/** See docs/antibody-engineering-qa.md · CrossMab 交换与恢复. */
export function exchangeEvidence(current: readonly ResidueDisulfide[], moved: ReadonlySet<number | undefined>,
  original?: readonly ResidueDisulfide[]): ResidueDisulfide[] {
  const count = ({ left, right }: ResidueDisulfide) => Number(moved.has(left.domainId)) + Number(moved.has(right.domainId));
  if (!original) return current.filter(bond => count(bond) !== 1)
    .map(bond => count(bond) === 2 ? { ...bond, evidence: 'predicted' } : bond);

  const site = (endpoint: DisulfideEndpoint) => `${endpoint.domainId}:${endpoint.position}`;
  const key = (bond: ResidueDisulfide) => [site(bond.left), site(bond.right)].sort().join('|');
  const downgraded = new Map(original.filter(bond => count(bond) === 2).map(bond => [key(bond), bond]));
  const occupied = new Set<string>();
  const restored = current.map(bond => {
    occupied.add(site(bond.left));
    occupied.add(site(bond.right));
    const saved = downgraded.get(key(bond));
    return saved && bond.evidence === 'predicted' && bond.source === saved.source ? saved : bond;
  });
  for (const bond of original) {
    if (count(bond) !== 1 || occupied.has(site(bond.left)) || occupied.has(site(bond.right))) continue;
    restored.push(bond);
    occupied.add(site(bond.left));
    occupied.add(site(bond.right));
  }
  return restored;
}
