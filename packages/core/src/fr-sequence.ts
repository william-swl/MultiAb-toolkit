import { adjustAbmlLength, newAbmlComment, setAbmlPair } from './abml-edit.js';
import type { DomainAddress } from './abml-edit.js';
import type { AbmlDomain, AbmlMolecule } from './abml-model.js';
import { ABML_PRESETS, hasAbmlPreset, setAbmlPreset } from './abml-presets.js';
import type { StructureAnnotations } from './crossmab.js';
import { normalizeAseq } from './domain-annotations.js';
import type { DomainAnnotationBinding } from './domain-annotations.js';
import type { MutationCategory } from './mutation-categories.js';
import { getDomainLightType, hasMetadata, lightTypeKey, setDomainLightType } from './sequence-metadata.js';
import type { HumanLightType } from './sequence-references.js';
import { FRAMEWORK_REFERENCES, LEGACY_LAMBDA_FRAMEWORK } from './sequence-references.js';
import type { SequenceReference } from './sequence-references.js';
import { referenceVariableNumbering } from './variable-numbering.js';

export const FR_PRESET_NAME = 'VH (H44C)-VL (L100C)';
const roles = { VH: { presetId: 'DSFV-H44C', position: 44 }, VL: { presetId: 'DSFV-L100C', position: 100 } } as const;
type Role = keyof typeof roles;
type FvAddress = DomainAddress & { readonly id: number };
export interface FvUnit { readonly vh: FvAddress; readonly vl: FvAddress }
type FvStructure = { readonly chains: readonly { readonly domains: readonly AbmlDomain[] }[] };
type Site = DomainAddress & { readonly domain: AbmlDomain };
const role = (domain: AbmlDomain): Role | undefined => domain.type === 'VH' || domain.type === 'VL' ? domain.type : undefined;

/** Unique reciprocal VH/VL assignments only; incoming one-way competitors count. */
export function findFvUnits({ chains }: FvStructure): FvUnit[] {
  const sites = chains.flatMap(({ domains }, chain) => domains.map((domain, index) => ({ chain, index, domain })));
  const byId = new Map<number, Site[]>();
  const incoming = new Map<number, Site[]>();
  const add = (map: Map<number, Site[]>, id: number, site: Site) => {
    const entries = map.get(id) ?? [];
    entries.push(site);
    map.set(id, entries);
  };
  for (const site of sites) {
    if (site.domain.id !== undefined) add(byId, site.domain.id, site);
    if (role(site.domain)) for (const id of site.domain.partners) add(incoming, id, site);
  }
  const partners = ({ domain }: Site, kind: Role) => [...new Set([
    ...domain.partners.flatMap(id => byId.get(id) ?? []), ...incoming.get(domain.id ?? 0) ?? [],
  ])].filter(site => site.domain.type === kind);
  const units: FvUnit[] = [];
  for (const h of sites) {
    const vh = h.domain;
    if (vh.type !== 'VH' || vh.id === undefined || vh.split !== undefined || byId.get(vh.id)?.length !== 1) continue;
    const [l, ...others] = partners(h, 'VL');
    if (!l || others.length) continue;
    const vl = l.domain;
    if (vl.id === undefined || vl.split !== undefined || byId.get(vl.id)?.length !== 1 || partners(l, 'VH').length !== 1
      || vh.partners.filter(id => id === vl.id).length !== 1 || vl.partners.filter(id => id === vh.id).length !== 1
      || [...vh.partners, ...vl.partners].some(id => byId.get(id)?.length !== 1)) continue;
    units.push({ vh: { chain: h.chain, index: h.index, id: vh.id }, vl: { chain: l.chain, index: l.index, id: vl.id } });
  }
  return units;
}

export function fvUnitUnavailableReason({ chains }: FvStructure, domainId?: number): string {
  const domains = chains.flatMap(chain => chain.domains);
  if (!domains.some(domain => role(domain) && (domainId === undefined || domain.id === domainId))) return 'No eligible VH or VL domain.';
  return 'Requires a unique, reciprocal, unsplit VH–VL pair with unique domain IDs. Isolated domains and competing or common-light assignments cannot be edited.';
}

const markPrefix = '@MultiAb:frEdit:';
const aminoAcid = /^[ACDEFGHIKLMNPQRSTVWY]$/;
const category = 'fr' satisfies MutationCategory;
interface FrMark {
  readonly mode: 'ref' | 'aseq';
  readonly from: string;
  readonly annotation: boolean;
  readonly bond: boolean;
  readonly index: number;
  /** Reference accession or exact post-edit ASEQ, not an inferred mapping. */
  readonly signature: string;
  readonly raw: string;
}

function readMark(domain: AbmlDomain): FrMark | undefined {
  const notes = domain.commentGroups.flat().filter(c => c.key === 'NOTE' && c.value.trim().startsWith(markPrefix));
  if (!notes.length) return undefined;
  const raw = notes[0]!.value.trim();
  const [version, kind, mode, from, ann, bond, position, signature, ...extra] = raw.slice(markPrefix.length).split(':');
  if (notes.length !== 1 || version !== 'v1' || kind !== role(domain) || !kind || domain.split !== undefined || extra.length
    || (mode !== 'ref' && mode !== 'aseq') || !from || !aminoAcid.test(from) || (ann !== '0' && ann !== '1')
    || (bond !== '0' && bond !== '1') || !position || !/^[1-9]\d*$/.test(position) || !Number.isSafeInteger(Number(position))
    || !signature || (mode === 'aseq' ? normalizeAseq(signature) !== signature : !/^[A-Z0-9]+_\d+$/.test(signature))) {
    throw Error('Unrecognized, conflicting or duplicate FR edit metadata.');
  }
  return { mode, from, annotation: ann === '1', bond: bond === '1', index: Number(position) - 1, signature, raw };
}

function setMark(domain: AbmlDomain, old: FrMark | undefined, edit?: Omit<FrMark, 'raw'>): AbmlDomain {
  const commentGroups = old ? domain.commentGroups.map(group => group.filter(note => note.key !== 'NOTE' || note.value.trim() !== old.raw))
    .filter(group => group.length) : [...domain.commentGroups];
  if (edit) commentGroups.push([newAbmlComment('NOTE',
    `${markPrefix}v1:${domain.type}:${edit.mode}:${edit.from}:${Number(edit.annotation)}:${Number(edit.bond)}:${edit.index + 1}:${edit.signature}`)]);
  return { ...domain, commentGroups };
}

export function lambdaFrameworkFor(domain: AbmlDomain): SequenceReference {
  const lengths = domain.commentGroups.flat().filter(({ key }) => key === 'LENGTH');
  if (lengths.length === 1 && lengths[0]?.value.trim() === String(LEGACY_LAMBDA_FRAMEWORK.sequence.length)) return LEGACY_LAMBDA_FRAMEWORK;
  try {
    const mark = readMark(domain);
    if (mark?.mode === 'ref' && mark.signature === LEGACY_LAMBDA_FRAMEWORK.accession) return LEGACY_LAMBDA_FRAMEWORK;
  } catch {
    // The sequence projector reports malformed edit metadata.
    return FRAMEWORK_REFERENCES.lambda;
  }
  return FRAMEWORK_REFERENCES.lambda;
}

function frameworkFor(domain: AbmlDomain): SequenceReference | undefined {
  if (domain.type === 'VH') return FRAMEWORK_REFERENCES.VH;
  if (domain.type !== 'VL') return undefined;
  const light = getDomainLightType(domain);
  return light === 'lambda' ? lambdaFrameworkFor(domain) : light ? FRAMEWORK_REFERENCES[light] : !hasMetadata(domain, lightTypeKey) ? FRAMEWORK_REFERENCES.kappa : undefined;
}

function frameworkIndex(reference: SequenceReference, kind: Role): number {
  const map = referenceVariableNumbering(reference.accession, reference.sequence).find(value => value.scheme === 'Kabat');
  const site = map?.residues.find(value => value.position === roles[kind].position && value.insertion === '');
  if (!site || !aminoAcid.test(site.observed) || site.observed === 'C') throw Error(`No verified framework reference for ${kind} Kabat ${roles[kind].position}.`);
  return site.domainPosition - 1;
}

function suppliedIndex(domain: AbmlDomain, kind: Role, sequence: string, binding?: DomainAnnotationBinding): number | undefined {
  if (binding?.evidence.domain_id !== domain.id || binding?.evidence.domain_type !== kind) return undefined;
  const maps = binding.variable_numbering.filter(map => map.scheme === 'Kabat');
  const map = maps[0];
  if (maps.length !== 1 || !map) return undefined;
  const labels = new Set<string>();
  const offsets = new Set<number>();
  if (map.unnumbered !== sequence.length - map.residues.length || map.residues.some(site => {
    const label = `${site.position}${site.insertion}`;
    if (labels.has(label) || offsets.has(site.domain_position) || sequence[site.domain_position - 1] !== site.observed) return true;
    labels.add(label);
    offsets.add(site.domain_position);
    return false;
  })) throw Error(`Stale or conflicting backend Kabat numbering for ${kind}.`);
  const site = map.residues.find(candidate => candidate.position === roles[kind].position && candidate.insertion === '');
  return site === undefined ? undefined : site.domain_position - 1;
}

export function importedFrRestoreOptions(domain: AbmlDomain): readonly string[] {
  if (domain.type === 'VH') return ['G'];
  if (domain.type !== 'VL') return [];
  const light = getDomainLightType(domain);
  if (light === 'lambda') return ['G', 'T', 'S'];
  if (light === 'kappa') return ['Q', 'P', 'G'];
  return ['Q', 'G', 'P', 'T', 'S'];
}

export function changeFrLightType(domain: AbmlDomain, light: HumanLightType | null): AbmlDomain {
  const updated = setDomainLightType(domain, light);
  const mark = domain.type === 'VL' ? readMark(domain) : undefined;
  if (mark?.mode !== 'ref') return updated;
  const previous = frameworkFor(domain);
  const next = frameworkFor(updated);
  if (!previous || !next) throw Error('Select a supported VL framework for the managed FR edit.');
  checkMark(mark, previous.sequence, 'VL', previous);
  const index = frameworkIndex(next, 'VL');
  const resized = adjustAbmlLength(updated, previous.sequence.length, next.sequence.length);
  return setMark(resized, mark, { ...mark, index, from: next.sequence[index]!, signature: next.accession });
}

function substitution(sequence: string, index: number, residue: string): string {
  return sequence.slice(0, index) + residue + sequence.slice(index + 1);
}

function checkMark(mark: FrMark, sequence: string, kind: Role, framework?: SequenceReference): void {
  const valid = framework ? mark.mode === 'ref' && mark.signature === framework.accession
    && sequence === framework.sequence && mark.index === frameworkIndex(framework, kind) && sequence[mark.index] === mark.from
    : mark.mode === 'aseq' && mark.signature === sequence && sequence[mark.index] === 'C';
  if (!valid) throw Error(`Stale or conflicting FR ownership for ${kind}.`);
}

export interface FrResidueChange {
  readonly index: number;
  readonly eu: null;
  readonly kabat: number;
  readonly from: string;
  readonly to: 'C';
  readonly presetId: string;
  readonly category: typeof category;
  readonly origin: 'engineered' | 'observed';
}

export function projectFrSequence(domain: AbmlDomain, sequence: string, framework?: SequenceReference, binding?: DomainAnnotationBinding): {
  sequence: string; changes: FrResidueChange[]; mutationWarnings: string[];
} {
  const result = { sequence, changes: [] as FrResidueChange[], mutationWarnings: [] as string[] };
  const kind = role(domain);
  if (!kind || domain.split !== undefined) return result;
  try {
    const mark = readMark(domain);
    if (mark) checkMark(mark, sequence, kind, framework);
    const index = mark?.index ?? (framework ? undefined : suppliedIndex(domain, kind, sequence, binding));
    if (index === undefined || (!mark && sequence[index] !== 'C')) return result;
    // Imported numbering identifies the cysteine, but its original residue is unknown.
    const from = mark?.from === 'C' || !mark ? '' : mark.from;
    const origin = mark && mark.from !== 'C' ? 'engineered' : 'observed';
    return { ...result, sequence: framework ? substitution(sequence, index, 'C') : sequence,
      changes: [{ index, eu: null, kabat: roles[kind].position, from, to: 'C', presetId: roles[kind].presetId, category, origin }] };
  } catch (error) {
    result.mutationWarnings.push((error as Error).message);
    return result;
  }
}

type FrEndpointState = 'available' | 'applied' | 'imported' | 'unavailable';
export interface FrEndpointStatus { readonly id: number; readonly status: FrEndpointState; readonly reason?: string }
export interface FrPresetStatus {
  readonly status: FrEndpointState | 'partial';
  readonly reason?: string;
  readonly endpoints: readonly FrEndpointStatus[];
}
type Bindings = ReadonlyMap<number, DomainAnnotationBinding>;
interface ResolvedEndpoint {
  readonly address: FvAddress;
  readonly domain: AbmlDomain;
  readonly kind: Role;
  readonly status: Exclude<FrEndpointState, 'unavailable'>;
  readonly mark: FrMark | undefined;
  readonly sequence: string;
  readonly framework: SequenceReference | undefined;
  readonly index: number;
  readonly from: string | undefined;
  readonly reason?: string;
}

function requireUnit(molecule: AbmlMolecule, unit: FvUnit): void {
  const same = (a: FvAddress, b: FvAddress) => a.chain === b.chain && a.index === b.index && a.id === b.id;
  if (!findFvUnits(molecule).some(candidate => same(candidate.vh, unit.vh) && same(candidate.vl, unit.vl))) {
    throw Error(fvUnitUnavailableReason(molecule));
  }
}

function resolveEndpoint(molecule: AbmlMolecule, address: FvAddress, kind: Role, bindings?: Bindings, allowOldFramework = false): ResolvedEndpoint {
  const domain = molecule.chains[address.chain]!.domains[address.index]!;
  const mark = readMark(domain);
  const records = molecule.sequences.filter(s => s.id === address.id);
  if (records.some(s => s.kind === 'DSEQ')) throw Error(`${kind} has a conflicting DSEQ.`);
  const aseq = records.filter(s => s.kind === 'ASEQ');
  if (aseq.length > 1) throw Error(`Duplicate ${kind} ASEQ records.`);
  const selectedFramework = aseq.length ? undefined : frameworkFor(domain);
  // Reference changes don't rewrite ASEQ. Permit deleting a known old projection
  // (not reapplying it onto a new framework) if the selector has since changed.
  if (allowOldFramework && !aseq.length && mark?.mode === 'ref' && mark.signature !== selectedFramework?.accession) {
    const previous = (kind === 'VH' ? [FRAMEWORK_REFERENCES.VH] : [FRAMEWORK_REFERENCES.kappa, FRAMEWORK_REFERENCES.lambda, LEGACY_LAMBDA_FRAMEWORK])
      .find(ref => ref.accession === mark.signature);
    if (previous) {
      checkMark(mark, previous.sequence, kind, previous);
      return { address, domain, kind, mark, framework: previous, sequence: previous.sequence, status: 'applied',
        from: mark.from, index: mark.index, reason: `Remove the ${kind} FR edit from the previous framework.` };
    }
  }
  const framework = selectedFramework;
  const sequence = aseq.length ? normalizeAseq(aseq[0]!.value) : framework?.sequence;
  if (!sequence) throw Error(aseq.length ? `Invalid ${kind} ASEQ.` : `Select a supported ${kind} reference framework.`);
  const lengths = domain.commentGroups.flat().filter(c => c.key === 'LENGTH');
  if (lengths.length && (lengths.length !== 1 || !/^\d+$/.test(lengths[0]!.value.trim()) || Number(lengths[0]!.value) !== sequence.length)) {
    throw Error(`Conflicting ${kind} LENGTH.`);
  }
  const base = { address, domain, kind, mark, sequence, framework };
  if (mark) {
    checkMark(mark, sequence, kind, framework);
    return { ...base, status: 'applied', from: mark.from, index: mark.index };
  }
  const index = framework ? frameworkIndex(framework, kind) : suppliedIndex(domain, kind, sequence, bindings?.get(address.id));
  if (index === undefined) throw Error(`Current backend Kabat numbering must verify exact ${kind} position ${roles[kind].position} (no insertion).`);
  const observed = sequence[index];
  if (!observed || !aminoAcid.test(observed)) throw Error(`Unknown residue at ${kind} Kabat ${roles[kind].position}.`);
  if (observed !== 'C') return { ...base, status: 'available', from: observed, index };
  return { ...base, status: 'imported', from: undefined, index };
}

export function frPresetStatus(molecule: AbmlMolecule, unit: FvUnit, bindings?: Bindings): FrPresetStatus {
  try { requireUnit(molecule, unit); } catch (error) {
    return { status: 'unavailable', reason: (error as Error).message, endpoints: [] };
  }
  const endpoints = (['VH', 'VL'] as const).map((kind): FrEndpointStatus => {
    const address = kind === 'VH' ? unit.vh : unit.vl;
    try {
      const { status, reason } = resolveEndpoint(molecule, address, kind, bindings, true);
      return { id: address.id, status, ...(reason ? { reason } : {}) };
    } catch (error) { return { id: address.id, status: 'unavailable', reason: (error as Error).message }; }
  });
  const blocked = endpoints.find(endpoint => endpoint.status === 'unavailable');
  if (blocked?.reason) return { status: 'unavailable', reason: blocked.reason, endpoints };
  const reason = endpoints.find(endpoint => endpoint.reason)?.reason;
  return { status: endpoints[0]!.status === endpoints[1]!.status ? endpoints[0]!.status : 'partial', endpoints, ...(reason ? { reason } : {}) };
}

export type FrEditResult = { readonly ok: true; readonly molecule: AbmlMolecule; readonly annotations: StructureAnnotations | undefined }
  | { readonly ok: false; readonly reason: string };

type Edit = { readonly domain: AbmlDomain; readonly oldSequence?: string; readonly newSequence?: string };
function stageEdits(molecule: AbmlMolecule, annotations: StructureAnnotations | undefined, edits: ReadonlyMap<number, Edit>) {
  const next = { ...molecule, chains: molecule.chains.map(chain => ({ ...chain, domains: chain.domains.map(domain =>
    (domain.id === undefined ? undefined : edits.get(domain.id)?.domain) ?? domain) })),
    sequences: molecule.sequences.map(record => {
      const value = record.kind === 'ASEQ' ? edits.get(record.id)?.newSequence : undefined;
      return value === undefined ? record : { ...record, value };
    }) };
  if (!annotations?.disulfides?.length) return { molecule: next, annotations };
  // Equal-length substitutions do not move preexisting endpoints. Carry their
  // sequence snapshot forward only when it matched before and the cysteine survives.
  const update = (endpoint: NonNullable<StructureAnnotations['disulfides']>[number]['left']) => {
    const edit = edits.get(endpoint.domainId);
    if (!edit?.newSequence || edit.oldSequence !== endpoint.sequence || edit.newSequence[endpoint.position - 1] !== 'C') return endpoint;
    return { ...endpoint, sequence: edit.newSequence };
  };
  return { molecule: next, annotations: { ...annotations, disulfides: annotations.disulfides.map(bond => ({
    ...bond, left: update(bond.left), right: update(bond.right),
  })) } };
}

const samePair = (a: number, b: number, unit: FvUnit) => (a === unit.vh.id && b === unit.vl.id) || (a === unit.vl.id && b === unit.vh.id);
function pairBondCounts(molecule: AbmlMolecule, unit: FvUnit): readonly [number, number] {
  const vh = molecule.chains[unit.vh.chain]!.domains[unit.vh.index]!;
  const vl = molecule.chains[unit.vl.chain]!.domains[unit.vl.index]!;
  return [vh.disulfides[vh.partners.indexOf(unit.vl.id)] ?? 0, vl.disulfides[vl.partners.indexOf(unit.vh.id)] ?? 0];
}

function clearBond(molecule: AbmlMolecule, annotations: StructureAnnotations | undefined, unit: FvUnit,
  matchesEndpoint: (bond: NonNullable<StructureAnnotations['disulfides']>[number]) => boolean):
  { molecule: AbmlMolecule; annotations: StructureAnnotations | undefined } {
  const bonds = annotations?.disulfides?.filter(bond => !matchesEndpoint(bond)) ?? [];
  return { molecule: setAbmlPair(molecule, unit.vh.id, unit.vl.id, 0),
    annotations: bonds.length || annotations?.arms.length
      ? { version: 1, arms: annotations?.arms ?? [], ...(bonds.length ? { disulfides: bonds } : {}) } : undefined };
}

export function applyFrPreset(molecule: AbmlMolecule, annotations: StructureAnnotations | undefined, unit: FvUnit, bindings?: Bindings): FrEditResult {
  try {
    requireUnit(molecule, unit);
    const h = resolveEndpoint(molecule, unit.vh, 'VH', bindings);
    const l = resolveEndpoint(molecule, unit.vl, 'VL', bindings);
    if (h.mark && l.mark) return { ok: true, molecule, annotations };
    const addsBond = !pairBondCounts(molecule, unit).some(count => count > 0);
    const edits = new Map<number, Edit>();
    for (const endpoint of [h, l]) {
      const { address, domain, kind, framework, index, sequence, mark } = endpoint;
      const preset = ABML_PRESETS.find(p => p.id === roles[kind].presetId)!;
      const annotation = mark?.annotation ?? !hasAbmlPreset(domain, preset);
      const newSequence = framework || sequence[index] === 'C' ? undefined : substitution(sequence, index, 'C');
      const base = annotation ? setAbmlPreset(domain, preset, true) : domain;
      edits.set(address.id, { domain: setMark(base, mark, { mode: framework ? 'ref' : 'aseq',
        from: mark?.from ?? sequence[index]!, annotation, bond: addsBond, index,
        signature: framework?.accession ?? newSequence ?? sequence }),
        ...(newSequence ? { oldSequence: sequence, newSequence } : {}) });
    }
    const staged = stageEdits(molecule, annotations, edits);
    return { ok: true, ...staged, molecule: addsBond ? setAbmlPair(staged.molecule, unit.vh.id, unit.vl.id, 1) : staged.molecule };
  } catch (error) { return { ok: false, reason: (error as Error).message }; }
}

export function removeFrPreset(molecule: AbmlMolecule, annotations: StructureAnnotations | undefined, unit: FvUnit,
  bindings?: Bindings, domainId?: number, restore: Readonly<Record<number, string>> = {}): FrEditResult {
  try {
    requireUnit(molecule, unit);
    if (domainId !== undefined && domainId !== unit.vh.id && domainId !== unit.vl.id) throw Error('Select a domain in this VH–VL pair.');
    const byKind = [['VH', unit.vh], ['VL', unit.vl]] as const;
    const reverted = new Map<number, ResolvedEndpoint>();
    const edits = new Map<number, Edit>();
    for (const [kind, address] of byKind) {
      if (domainId !== undefined && domainId !== address.id) continue;
      const endpoint = resolveEndpoint(molecule, address, kind, bindings, true);
      const { domain, status, mark, framework, sequence, index } = endpoint;
      if (status === 'available') continue;
      const from = status === 'imported' ? restore[address.id] : endpoint.from;
      if (!from || (status === 'imported' && !importedFrRestoreOptions(domain).includes(from))) {
        throw Error(`Choose a restoration residue for imported ${kind} ${address.id}.`);
      }
      const preset = ABML_PRESETS.find(p => p.id === roles[kind].presetId)!;
      const base = mark?.annotation || status === 'imported' ? setAbmlPreset(domain, preset, false) : domain;
      const newSequence = framework || sequence[index] === from ? undefined : substitution(sequence, index, from);
      if (from !== 'C') reverted.set(address.id, endpoint);
      const cleared = setMark(base, mark);
      const preserveLegacy = framework === LEGACY_LAMBDA_FRAMEWORK && getDomainLightType(cleared) === 'lambda' && lambdaFrameworkFor(cleared) !== framework;
      const restored = preserveLegacy ? { ...cleared, commentGroups: [...cleared.commentGroups, [newAbmlComment('LENGTH', String(sequence.length))]] } : cleared;
      edits.set(address.id, { domain: restored, ...(newSequence ? { oldSequence: sequence, newSequence } : {}) });
    }
    if (!edits.size) return { ok: true, molecule, annotations };
    const endpoints = byKind.map(([, address]) => ({ address, domain: molecule.chains[address.chain]!.domains[address.index]! }));
    const marks = endpoints.map(({ domain }) => readMark(domain));
    const pairRecords = annotations?.disulfides?.filter(({ left, right }) => samePair(left.domainId, right.domainId, unit)) ?? [];
    const matchesReverted = ({ left, right }: (typeof pairRecords)[number]) => [left, right].some(site => {
      const endpoint = reverted.get(site.domainId);
      return endpoint?.status === 'imported' && site.position === endpoint.index + 1 && site.sequence === endpoint.sequence;
    });
    const imported = [...reverted.values()].some(endpoint => endpoint.status === 'imported');
    const previouslyPaired = () => byKind.every(([kind, address]) => {
      try { return resolveEndpoint(molecule, address, kind, bindings, true).status !== 'available'; }
      catch { return false; }
    });
    const counts = pairBondCounts(molecule, unit);
    const removesBond = Math.max(...counts) === 1 && reverted.size > 0 && (pairRecords.length === 0
      ? marks.every(mark => mark?.bond) || (imported && previouslyPaired())
      : imported && pairRecords.every(matchesReverted));
    if (removesBond) endpoints.forEach(({ address, domain }, index) => {
      const mark = marks[index];
      if (mark?.bond && !edits.has(address.id)) edits.set(address.id, { domain: setMark(domain, mark, { ...mark, bond: false }) });
    });
    const staged = stageEdits(molecule, annotations, edits);
    return { ok: true, ...(removesBond ? clearBond(staged.molecule, staged.annotations, unit, ({ left, right }) => samePair(left.domainId, right.domainId, unit)) : staged) };
  } catch (error) { return { ok: false, reason: (error as Error).message }; }
}
