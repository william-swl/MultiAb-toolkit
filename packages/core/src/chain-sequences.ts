import { declaredDisulfidesForDomain } from './abml-edit.js';
import type { DomainAddress } from './abml-edit.js';
import type { ResidueDisulfide } from './crossmab.js';
import { observedLinkerChange, projectJunction } from './junction-annotations.js';
import { fcPresetCategory, inspectFcSequence, inspectSuppliedFcOwnership, type FcResidueChange } from './fc-sequence.js';
import { constantImgtPosition, constantReferenceCoordinateSystem, referenceConstantNumbering } from './constant-numbering.js';
import { lambdaFrameworkFor, projectFrSequence } from './fr-sequence.js';
import { numberableDomain } from './domain-annotations.js';
import type { BackendEuNumbering, DomainAnnotationBinding } from './domain-annotations.js';
import { getDomainLightType, getDomainSubclass } from './sequence-metadata.js';
import type { AbmlDomain, AbmlMolecule } from './abml-model.js';
import { FRAMEWORK_REFERENCES, HEAVY_REFERENCES, LIGHT_REFERENCES } from './sequence-references.js';
import type { SequenceReference, SequenceRegion } from './sequence-references.js';
import { referenceVariableNumbering } from './variable-numbering.js';
import type { GermlineEvidence, VariableNumbering } from './variable-numbering.js';
import { normalizeMoleculeName } from './molecule-name.js';
export { getDomainLightType, getDomainSubclass, setDomainLightType, setDomainSubclass } from './sequence-metadata.js';
export type { HumanSubclass, HumanLightType, SequenceRegion } from './sequence-references.js';

export interface ChainEuAnnotation {
  readonly scheme: 'EU';
  readonly coordinateSystem?: 'Kabat';
  readonly reference: Pick<SequenceReference, 'accession' | 'version' | 'sourceUrl'>;
  readonly residues: readonly {
    readonly position: string;
    readonly eu?: number;
    readonly domainPosition: number;
    readonly chainPosition: number | null;
    readonly reference: string;
    readonly observed: string;
  }[];
  readonly unnumbered: number;
  readonly evidence?: BackendEuNumbering;
}

export interface ChainSequenceSegment {
  readonly eu?: ChainEuAnnotation;
  /** IMGT C-domain or hinge positions keyed by 1-based domain index. */
  readonly constantImgt?: ReadonlyMap<number, string>;
  readonly numbering?: { readonly status: DomainAnnotationBinding['status'] | 'not-annotated'; readonly warnings: readonly string[] };
  readonly variableNumbering?: { readonly maps: readonly VariableNumbering[]; readonly warnings: readonly string[] };
  /** ANARCI germline assignment for a complete, current variable domain. */
  readonly germline?: GermlineEvidence;
  readonly domainIndex: number;
  readonly changes: readonly FcResidueChange[];
  readonly mutationWarnings: readonly string[];
  readonly domain: AbmlDomain;
  readonly origin: 'aseq' | 'reference' | 'framework' | 'unknown';
  readonly sequence: string | null;
  readonly length: number | null;
  readonly source: string;
  readonly sourceUrl?: string;
  readonly accession?: string;
  /** Domain-local half-open residue offsets, not IMGT numbers. */
  readonly regions: readonly SequenceRegion[];
}
export interface ChainSequence {
  readonly chainIndex: number;
  readonly segments: readonly ChainSequenceSegment[];
  readonly sequence: string | null;
  readonly length: number | null;
  readonly isTemplate: boolean;
}

function declaredLength(d: AbmlDomain): number | null {
  const values = d.commentGroups.flat().filter(c => c.key === 'LENGTH');
  const v = values[0]?.value.trim();
  if (values.length !== 1 || !v || !/^\d+$/.test(v)) return null;
  const n = Number(v);
  return Number.isSafeInteger(n) ? n : null;
}
function reference(d: AbmlDomain, allowExample = false): SequenceReference | undefined {
  switch (d.type) {
    case 'VH': case 'VHH': return FRAMEWORK_REFERENCES[d.type];
    case 'VL': case 'CL': {
      const type = getDomainLightType(d) ?? (allowExample && d.metadata?.lightType === undefined ? 'kappa' : null);
      if (d.type === 'VL' && type === 'lambda') return lambdaFrameworkFor(d);
      return type ? (d.type === 'VL' ? FRAMEWORK_REFERENCES : LIGHT_REFERENCES)[type] : undefined;
    }
    case 'CH1': case 'H': case 'CH2': case 'CH3': {
      const subclass = getDomainSubclass(d) ?? (allowExample && d.metadata?.subclass === undefined ? 'IgG1' : null);
      return subclass ? HEAVY_REFERENCES[subclass][d.type] : undefined;
    }
    default: return undefined;
  }
}
function agreesOnConstantImgt(accession: string, alternate: string, domainType: string): boolean {
  // Backend alternates can be profile names such as P0DOY2_CL.
  const suffix = `_${domainType}`;
  const alternateAccession = alternate.endsWith(suffix) ? alternate.slice(0, -suffix.length) : alternate;
  const primaryRows = referenceConstantNumbering(accession, domainType);
  const alternateRows = referenceConstantNumbering(alternateAccession, domainType);
  return primaryRows.length > 0 && primaryRows.length === alternateRows.length
    && primaryRows.every(({ position, imgt, imgtDomain }, index) => {
      const row = alternateRows[index]!;
      return position === row.position && imgt === row.imgt && imgtDomain === row.imgtDomain;
    });
}

function displayEu(segment: ChainSequenceSegment, evidence: BackendEuNumbering, precedingLength: number | null, terminal: boolean): ChainSequenceSegment {
  const { reference: accession, reference_version: version } = evidence;
  const sourceUrl = accession === 'Y14737' ? 'https://www.ebi.ac.uk/ena/browser/view/Y14737'
    : `https://www.uniprot.org/uniprotkb/${encodeURIComponent(accession)}/entry`;
  const owned = inspectSuppliedFcOwnership(segment.domain, segment.sequence!, evidence, terminal);
  const changes: FcResidueChange[] = [...segment.changes, ...owned];
  function observed(eu: number, index: number, from: string, to: string, name: string): void {
    if (changes.some(change => change.index === index && change.to === to)) return;
    const presetId = evidence.presets?.find(id => fcPresetCategory(id, name)) ?? (name === 'K447del' ? name : null);
    changes.push({ index, eu: evidence.coordinate_system ? null : eu, from, to, origin: 'observed', presetId,
      category: (presetId && fcPresetCategory(presetId, name)) || 'other' });
  }
  for (const site of evidence.substitutions) observed(site.eu, site.domain_position - 1, site.reference, site.observed, site.name);
  for (const site of evidence.deletions) {
    if (site.name === 'K447del') observed(site.eu, segment.sequence!.length, site.reference, '', site.name);
  }
  const constantImgt = new Map<number, string>();
  const { alternate_reference: alternate } = evidence;
  const showImgt = !alternate || agreesOnConstantImgt(accession, alternate, segment.domain.type);
  const residues = evidence.residues.map(site => {
    const position = `${site.eu}${site.insertion ?? ''}`;
    if (showImgt) {
      const imgt = constantImgtPosition(accession, segment.domain.type, position);
      if (imgt) constantImgt.set(site.domain_position, imgt);
    }
    return { ...(site.insertion ? {} : { eu: site.eu }), position, domainPosition: site.domain_position,
      chainPosition: precedingLength === null ? null : precedingLength + site.domain_position, reference: site.reference, observed: site.observed };
  });
  return { ...segment, changes, constantImgt, eu: { scheme: 'EU', reference: { accession, sourceUrl, ...(version ? { version } : {}) },
    ...(evidence.coordinate_system ? { coordinateSystem: evidence.coordinate_system } : {}), residues, unnumbered: evidence.unnumbered, evidence } };
}

function displayReferenceNumbering(segment: ChainSequenceSegment, ref: SequenceReference, chainOffset: number | null): ChainSequenceSegment {
  if (segment.sequence === null) return segment;
  if (segment.origin === 'framework') {
    const maps = referenceVariableNumbering(ref.accession ?? '', ref.sequence, chainOffset).map(map => ({
      ...map, residues: map.residues.map(site => ({ ...site, observed: segment.sequence![site.domainPosition - 1] ?? site.observed })),
    }));
    return maps.length ? { ...segment, variableNumbering: { maps, warnings: [] } } : segment;
  }
  if (segment.origin !== 'reference' || !ref.accession) return segment;
  const referenceRows = referenceConstantNumbering(ref.accession, segment.domain.type);
  if (referenceRows.length !== ref.sequence.length || referenceRows.some((row, index) => row.reference !== ref.sequence[index])) return segment;
  const boundaryShift = segment.domain.type === 'CH2' ? segment.sequence.length - ref.sequence.length : 0;
  const rows = boundaryShift === -1 ? referenceRows.slice(0, -1) : boundaryShift === 1
    ? [...referenceRows, referenceConstantNumbering('P01857-1', 'CH2').at(-1)!] : referenceRows;
  const junction = segment.changes.find(change => change.junction);
  const added = junction?.from === '' ? junction.to.length : 0;
  const removed = junction?.to === '' ? junction.from.length : 0;
  const constantImgt = new Map<number, string>();
  const residues = rows.slice(removed).flatMap((row, index) => {
    const domainPosition = index + 1 + added;
    const observed = segment.sequence![domainPosition - 1];
    if (!observed) return [];
    constantImgt.set(domainPosition, row.imgt);
    if (row.position === undefined) return [];
    return [{ ...(row.eu === undefined ? {} : { eu: row.eu }), position: row.position, reference: row.reference,
      domainPosition, observed, chainPosition: chainOffset === null ? null : chainOffset + domainPosition }];
  });
  return { ...segment, constantImgt, eu: { scheme: 'EU', reference: { accession: ref.accession, ...(ref.version ? { version: ref.version } : {}), sourceUrl: ref.sourceUrl },
    ...(constantReferenceCoordinateSystem(ref.accession) === 'Kabat' ? { coordinateSystem: 'Kabat' } : {}),
    residues, unnumbered: segment.sequence.length - residues.length } };
}

function displayNumbering(segment: ChainSequenceSegment, binding: DomainAnnotationBinding | undefined,
  precedingLength: number | null, partStart: number, terminal: boolean): ChainSequenceSegment {
  if (!numberableDomain(segment.domain.type)) return segment;
  const warnings = binding ? [...binding.stale.filter(scheme => scheme !== 'Germline').map(scheme => `${scheme} numbering is stale.`),
    ...binding.unavailable.filter(reason => !reason.startsWith('Germline unavailable:'))] : [];
  const displayable = segment.origin === 'aseq' && segment.sequence !== null;
  const withEu = displayable && binding?.eu && segment.domain.split === undefined ? displayEu(segment, binding.eu, precedingLength, terminal) : segment;
  const maps: VariableNumbering[] = displayable ? (binding?.variable_numbering ?? []).map(map => ({
    scheme: map.scheme, source: `${map.source} ${map.source_version}`, unnumbered: map.unnumbered,
    residues: map.residues.filter(site => site.domain_position > partStart && site.domain_position <= partStart + (segment.length ?? 0))
      .map(site => ({ domainPosition: site.domain_position, position: site.position, insertion: site.insertion, observed: site.observed,
        chainPosition: precedingLength === null ? null : precedingLength + site.domain_position - partStart })),
  })) : [];
  return { ...withEu, numbering: { status: binding?.status ?? 'not-annotated', warnings },
    ...(maps.length ? { variableNumbering: { maps, warnings: [] } } : {}),
    ...(displayable && segment.domain.split === undefined && binding?.germline ? { germline: binding.germline } : {}) };
}

interface Site { chain: number; index: number; domain: AbmlDomain }
/** AbML part ordinals describe the shared domain sequence; chain array order, independently,
 * describes the physical polypeptide. Only explicit fragment lengths justify slicing ASEQ. */
function suppliedSequences(m: AbmlMolecule) {
  const sites = new Map<number, Site[]>();
  for (const [chain, c] of m.chains.entries()) for (const [index, domain] of c.domains.entries()) {
    if (domain.id === undefined) continue;
    const list = sites.get(domain.id) ?? [];
    list.push({ chain, index, domain }); sites.set(domain.id, list);
  }
  const records = new Map<number, string | null>();
  for (const r of m.sequences) if (r.kind === 'ASEQ') {
    records.set(r.id, records.has(r.id) || !/^[A-Z]+$/i.test(r.value) ? null : r.value.toUpperCase());
  }
  const assigned = new Map<string, string | null>();
  for (const [id, parts] of sites) {
    const seq = records.get(id);
    if (seq === undefined && parts.length === 1 && parts[0]!.domain.split === undefined) continue;
    for (const p of parts) assigned.set(`${p.chain}:${p.index}`, null);
    if (!seq) continue;
    const first = parts[0]!;
    if (parts.length === 1 && first.domain.split === undefined) { assigned.set(`${first.chain}:${first.index}`, seq); continue; }
    const ordered = parts.toSorted((a, b) => (a.domain.split ?? 0) - (b.domain.split ?? 0));
    const lengths = ordered.map(p => declaredLength(p.domain));
    if (parts.length < 2 || ordered.some((p, i) => p.chain !== first.chain || p.domain.type !== first.domain.type || p.domain.split !== i + 1)
      || lengths.some(n => n === null || n <= 0) || lengths.reduce<number>((s,n) => s + (n ?? 0), 0) !== seq.length) continue;
    let start = 0;
    ordered.forEach((p, i) => { const end = start + lengths[i]!; assigned.set(`${p.chain}:${p.index}`, seq.slice(start, end)); start = end; });
  }
  return assigned;
}

/** N→C order is exactly that of each physical AbML chain (including crossed constants,
 * tandem/scFv modules and fusions). Pairing/disulfide links do not move or duplicate residues. */
export function assembleChains(molecule: AbmlMolecule, numbering?: ReadonlyMap<number, DomainAnnotationBinding>): ChainSequence[] {
  const assigned = suppliedSequences(molecule);
  const aseqIds = new Set(molecule.sequences.filter(({ kind }) => kind === 'ASEQ').map(({ id }) => id));
  const dnaOnlyIds = new Set(molecule.sequences.filter(({ kind, id }) => kind === 'DSEQ' && !aseqIds.has(id)).map(({ id }) => id));
  // Cap aggregate placeholder allocation for untrusted LENGTH values; real ASEQs need no expansion.
  let placeholderBudget = 1_000_000;
  return molecule.chains.map((chain, chainIndex) => {
    const rawSegments = chain.domains.map((domain, domainIndex): ChainSequenceSegment => {
      const base = { domain, domainIndex, regions: [], changes: [], mutationWarnings: [] };
      const provided = assigned.get(`${chainIndex}:${domainIndex}`);
      const terminal = domainIndex === chain.domains.length - 1;
      if (provided) {
        const inspected = projectFrSequence(domain, provided, undefined, domain.id === undefined ? undefined : numbering?.get(domain.id));
        return { ...base, ...inspected, origin: 'aseq', length: provided.length, source: `AbML ASEQ(${domain.id})` };
      }
      const length = declaredLength(domain);
      const unknown = (source: string): ChainSequenceSegment => ({ ...base, origin: 'unknown', length, source, sequence: null });
      if (provided === null || domain.split !== undefined) return unknown('Ambiguous ASEQ or unresolved split boundaries');
      const explicit = reference(domain);
      const ref = explicit ?? reference(domain, true);
      if (ref) {
        if (domain.commentGroups.flat().some(c => c.key === 'LENGTH') && length !== ref.sequence.length) return unknown('Declared LENGTH does not match reference');
        const inspected = ref.regions.length ? projectFrSequence(domain, ref.sequence, ref) : inspectFcSequence(domain, ref.sequence, false, terminal);
        return { ...base, ...ref, ...inspected, source: explicit ? ref.source : `Default example · ${ref.source}`, sequence: inspected.mutationWarnings.length ? null : inspected.sequence, length: inspected.sequence.length, origin: ref.regions.length ? 'framework' : 'reference' };
      }
      if (domain.type === 'VL' || domain.type === 'CL') return unknown('Missing or unsupported human light chain type');
      if (domain.type === 'H' || domain.type === 'CH1' || domain.type === 'CH2' || domain.type === 'CH3') return unknown('Missing or unsupported human IgG subclass');
      // A length describes the span, never its chemistry. Non-peptide conjugates do not
      // get a peptide representation. Split/subclass conflicts are not rescued by padding.
      if (domain.type !== 'C' && length !== null && length > 0 && length <= placeholderBudget) {
        placeholderBudget -= length;
        return { ...unknown('Declared LENGTH only; residues unknown'), sequence: 'X'.repeat(length) };
      }
      return unknown('No supported sequence reference or explicit ASEQ');
    });
    // A DSEQ is DNA evidence only. It never supplies residues, so the fallback must say it is not the encoded protein.
    const segments = rawSegments.map((segment): ChainSequenceSegment => {
      const id = segment.domain.id;
      if (segment.origin === 'aseq' || id === undefined || !dnaOnlyIds.has(id)) return segment;
      return { ...segment, source: `${segment.source} · DSEQ(${id}) has no ASEQ`,
        mutationWarnings: [...segment.mutationWarnings, `DSEQ(${id}) has no ASEQ. This chain does not contain the encoded protein sequence.`] };
    });
    let length: number | null = 0;
    const numbered = segments.map((segment, index) => {
      const next = segments[index + 1];
      const observation = segment.origin === 'aseq' && next?.origin === 'aseq'
        ? observedLinkerChange(chain.domains[index - 1], segment.domain, next.domain, segment.sequence) : undefined;
      const junction = projectJunction(chain.domains[index - 1],
        observation ? { ...segment, changes: [...segment.changes, observation] } : segment, segments[index - 1], chain.domains[index - 2]);
      // The selected references put EU G341 on opposite sides of the CH2–CH3 boundary.
      let resolved = junction;
      if (junction.domain.type === 'CH2' && next?.domain.type === 'CH3' && junction.origin === 'reference'
        && next.origin === 'reference' && junction.sequence && next.sequence) {
        const ch2IgG4 = junction.accession === HEAVY_REFERENCES.IgG4.CH2.accession;
        const ch3IgG4 = next.accession === HEAVY_REFERENCES.IgG4.CH3.accession;
        if (ch2IgG4 !== ch3IgG4) {
          const sequence = ch2IgG4 ? `${junction.sequence}G` : junction.sequence.slice(0, -1);
          resolved = { ...junction, sequence, length: sequence.length };
        }
      }
      const { id, split } = resolved.domain;
      const partStart = split === undefined ? 0 : segments.reduce((total, part) => part.domain.id === id
        && part.domain.split !== undefined && part.domain.split < split ? total + (part.length ?? 0) : total, 0);
      const ref = resolved.origin === 'reference' || resolved.origin === 'framework' ? reference(resolved.domain, true) : undefined;
      const annotated = ref ? displayReferenceNumbering(resolved, ref, length)
        : displayNumbering(resolved, id === undefined ? undefined : numbering?.get(id), length, partStart, index === segments.length - 1);
      length = length === null || resolved.length === null ? null : length + resolved.length;
      return annotated;
    });
    return { chainIndex, segments: numbered, sequence: numbered.length && numbered.every(s => s.sequence !== null) ? numbered.map(s => s.sequence).join('') : null,
      length,
      isTemplate: numbered.some(s => s.origin !== 'aseq' || s.sequence?.includes('X')) };
  });
}

const conservedConstantSites: Partial<Record<AbmlDomain['type'], readonly number[]>> = {
  CH1: [144, 200], CL: [134, 194], CH2: [261, 321], CH3: [367, 425], CH4: [], CH5: [],
};

export function conservedCysteinePositions(segment: ChainSequenceSegment): number[] | undefined {
  const { domain, variableNumbering, eu, constantImgt } = segment;
  if (domain.type === 'VH' || domain.type === 'VL' || domain.type === 'VHH') {
    const imgt = variableNumbering?.maps.find(map => map.scheme === 'IMGT');
    const map = imgt ?? variableNumbering?.maps.find(entry => entry.scheme === 'Kabat');
    const sites = imgt ? [23, 104] : domain.type === 'VL' ? [23, 88] : [22, 92];
    return map?.residues.filter(site => !site.insertion && sites.includes(site.position)).map(site => site.domainPosition);
  }
  const sites = conservedConstantSites[domain.type];
  if (!sites) return [];
  if (constantImgt?.size) return [...constantImgt].filter(([, position]) => position === '23' || position === '104').map(([position]) => position);
  return sites.length ? eu?.residues.filter(site => site.eu !== undefined && sites.includes(site.eu)).map(site => site.domainPosition) : undefined;
}

/** Check the available cysteines for the proposed total number of bonds between two domains. */
export function disulfideEditWarnings(molecule: AbmlMolecule, chains: readonly ChainSequence[], first: DomainAddress, second: DomainAddress,
  count: number, residueBonds: readonly ResidueDisulfide[] = []): string[] {
  const left = chains[first.chain]?.segments[first.index];
  const right = chains[second.chain]?.segments[second.index];
  if (!left || !right) return [];
  function hasCapacity(segment: ChainSequenceSegment, targetId: number | undefined): boolean {
    const { domain, sequence } = segment;
    if (!sequence) return false;
    const conserved = conservedCysteinePositions(segment);
    const reserved = new Set(conserved);
    const annotated = new Map<number, number>();
    if (domain.id !== undefined) {
      for (const { left, right } of residueBonds) {
        const endpoint = left.domainId === domain.id ? left : right.domainId === domain.id ? right : undefined;
        if (!endpoint) continue;
        const peer = endpoint === left ? right.domainId : left.domainId;
        reserved.add(endpoint.position);
        annotated.set(peer, (annotated.get(peer) ?? 0) + 1);
      }
    }
    const declared = domain.id === undefined ? [] : [...declaredDisulfidesForDomain(molecule, domain.id)];
    const otherBonds = declared.reduce((total, [id, bonds]) => id === targetId ? total
      : total + Math.max(0, bonds - (annotated.get(id) ?? 0)), 0);
    const available = Array.from(sequence).filter((residue, index) => residue === 'C' && !reserved.has(index + 1)).length;
    return Math.max(0, available - (conserved === undefined ? 2 : 0) - otherBonds) >= count - (targetId === undefined ? 0 : annotated.get(targetId) ?? 0);
  }
  const warnings: string[] = [];
  if (!hasCapacity(left, right.domain.id) || !hasCapacity(right, left.domain.id)) {
    warnings.push('The current sequences do not show enough available cysteines on both domains.');
  }
  const types = [left.domain.type, right.domain.type];
  const ordinaryMixedPairs = new Set(['CH1|CL', 'CH1|H', 'CL|H', 'H|J', 'CH3|J', 'CH4|J', 'CHS|J', 'CH4|CHS', 'VH|VL', 'VHH|VHH']);
  const crossRegion = types[0] !== types[1] && !ordinaryMixedPairs.has([...types].sort().join('|'));
  if (types.every(type => type === 'CH2') || types.some(type => type === 'L' || type === 'C') || crossRegion) {
    warnings.push(`Review the unusual ${types.join('–')} disulfide.`);
  }
  return warnings;
}

export interface ChainSequenceGroup {
  readonly chains: readonly ChainSequence[];
  readonly representative: ChainSequence;
  readonly isTemplate: boolean;
}

/** Complete sequence identity alone does not establish one-to-one editing addresses. */
export function haveMatchingChainDomainStructure(chains: readonly ChainSequence[]): boolean {
  if (chains.length < 2) return true;
  function structure(chain: ChainSequence) {
    const splitStarts = new Map<number, number>();
    return chain.segments.map(({ domain: { type, split, id }, length }, index) => {
      let splitStart: number | undefined;
      if (split !== undefined && id !== undefined) {
        splitStart = splitStarts.get(id) ?? index;
        splitStarts.set(id, splitStart);
      }
      return { type, split, splitStart, length };
    });
  }
  const [first, ...rest] = chains;
  const reference = structure(first!);
  return rest.every(chain => chain.segments.length === reference.length && structure(chain).every(({ type, split, splitStart, length }, index) => {
    const expected = reference[index]!;
    return type === expected.type && split === expected.split && splitStart === expected.splitStart && length === expected.length;
  }));
}

/** Masked templates also require matching specificity labels in physical domain order. */
export function groupChainSequences(chains: readonly ChainSequence[]): ChainSequenceGroup[] {
  const groups: ChainSequence[][] = [];
  const bySequence = new Map<string, ChainSequence[]>();
  for (const chain of chains) {
    const key = chain.sequence?.includes('X')
      ? JSON.stringify([chain.sequence, chain.segments.flatMap(({ domain }) => domain.specificity ?? [])])
      : chain.sequence;
    const group = key ? bySequence.get(key) : undefined;
    if (group) group.push(chain);
    else {
      const next = [chain];
      groups.push(next);
      if (key) bySequence.set(key, next);
    }
  }
  return groups.map(members => ({ chains: members, representative: members[0]!, isTemplate: members.some(chain => chain.isTemplate) }));
}

function fastaEntry(chain: ChainSequence, heading: string, isTemplate: boolean, name: string): string {
  if (!chain.sequence) throw new Error(`Chain ${chain.chainIndex + 1} contains unresolved segments`);
  return `>${heading}${isTemplate ? ' TEMPLATE' : ''}${name ? ` molecule=${name}` : ''}\n${chain.sequence.match(/.{1,80}/g)!.join('\n')}\n`;
}

/** Atomic FASTA export: no partial records, no fake one-residue tokens for unknown lengths. */
export function exportChainsFasta(chains: readonly ChainSequence[], moleculeName?: string): string {
  if (!chains.length) throw new Error('No chains to export');
  const name = normalizeMoleculeName(moleculeName);
  return chains.map(chain => fastaEntry(chain, `chain_${chain.chainIndex + 1}`, chain.isTemplate, name)).join('');
}

export function exportUniqueChainsFasta(groups: readonly ChainSequenceGroup[], moleculeName?: string): string {
  if (!groups.length) throw new Error('No chains to export');
  const name = normalizeMoleculeName(moleculeName);
  return groups.map((group, index) => fastaEntry(group.representative,
    `unique_${index + 1} copies=${group.chains.length} chains=${group.chains.map(chain => chain.chainIndex + 1).join(',')}${haveMatchingChainDomainStructure(group.chains) ? '' : ' note=domain-boundaries-differ'}`,
    group.isTemplate, name)).join('');
}

/** Where a cysteine at 1-based `position` of `before` sits in `after`, or null when the edit replaced or removed it.
 * Residues outside the changed span keep their identity; those after it shift by the length difference. */
export function shiftedCysteinePosition(before: string, after: string, position: number): number | null {
  if (before[position - 1] !== 'C') return null;
  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) prefix++;
  if (position - 1 < prefix) return position;
  let suffix = 0;
  while (suffix < before.length - prefix && suffix < after.length - prefix
    && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix++;
  if (position - 1 < before.length - suffix) return null;
  const next = position + after.length - before.length;
  return after[next - 1] === 'C' ? next : null;
}
