import { projectJunction } from './junction-annotations.js';
import { inspectFcSequence, inspectSuppliedFcOwnership, type FcCategory, type FcResidueChange } from './fc-sequence.js';
import { numberableDomain } from './domain-annotations.js';
import type { BackendEuNumbering, DomainAnnotationBinding } from './domain-annotations.js';
import { getDomainLightType, getDomainSubclass, hasMetadata, lightTypeKey, subclassKey } from './sequence-metadata.js';
import type { AbmlDomain, AbmlMolecule } from './abml-model.js';
import { FRAMEWORK_REFERENCES, HEAVY_REFERENCES, LIGHT_REFERENCES } from './sequence-references.js';
import type { SequenceReference, SequenceRegion } from './sequence-references.js';
import type { VariableNumbering } from './variable-numbering.js';
export { getDomainLightType, getDomainSubclass, setDomainLightType, setDomainSubclass } from './sequence-metadata.js';
export type { HumanSubclass, HumanLightType, SequenceRegion } from './sequence-references.js';

export interface ChainEuAnnotation {
  readonly scheme: 'EU';
  readonly reference: Pick<SequenceReference, 'accession' | 'version' | 'sourceUrl'>;
  readonly residues: readonly {
    readonly eu: number;
    readonly domainPosition: number;
    readonly chainPosition: number | null;
    readonly reference: string;
    readonly observed: string;
  }[];
  readonly unnumbered: number;
  readonly evidence: BackendEuNumbering;
}

export interface ChainSequenceSegment {
  readonly eu?: ChainEuAnnotation;
  readonly numbering?: { readonly status: DomainAnnotationBinding['status'] | 'not-annotated'; readonly warnings: readonly string[] };
  readonly variableNumbering?: { readonly maps: readonly VariableNumbering[]; readonly warnings: readonly string[] };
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
      const type = getDomainLightType(d) ?? (allowExample && !hasMetadata(d, lightTypeKey) ? 'kappa' : null);
      return type ? (d.type === 'VL' ? FRAMEWORK_REFERENCES : LIGHT_REFERENCES)[type] : undefined;
    }
    case 'CH1': case 'H': case 'CH2': case 'CH3': {
      const subclass = getDomainSubclass(d) ?? (allowExample && !hasMetadata(d, subclassKey) ? 'IgG1' : null);
      return subclass ? HEAVY_REFERENCES[subclass][d.type] : undefined;
    }
    default: return undefined;
  }
}
// Display categories for presets the backend has already identified, not a numbering fallback.
const presetSites: Readonly<Record<string, readonly [FcCategory, readonly string[]]>> = {
  YTE: ['fcrn', ['M252Y', 'S254T', 'T256E']], LS: ['fcrn', ['M428L', 'N434S']],
  LALA: ['effector', ['L234A', 'L235A']], LALAPG: ['effector', ['L234A', 'L235A', 'P329G']],
  P329G: ['effector', ['P329G']], FALA: ['effector', ['F234A', 'L235A']],
  N297A: ['effector', ['N297A']], N297G: ['effector', ['N297G']], N297Q: ['effector', ['N297Q']],
  S228P: ['disulfide', ['S228P']], 'KIH-S354C': ['disulfide', ['S354C']], 'KIH-Y349C': ['disulfide', ['Y349C']],
};

function displayEu(segment: ChainSequenceSegment, evidence: BackendEuNumbering, precedingLength: number | null, terminal: boolean): ChainSequenceSegment {
  const { reference: accession, reference_version: version } = evidence;
  const sourceUrl = accession === 'Y14737' ? 'https://www.ebi.ac.uk/ena/browser/view/Y14737'
    : `https://www.uniprot.org/uniprotkb/${encodeURIComponent(accession)}/entry`;
  const owned = inspectSuppliedFcOwnership(segment.domain, segment.sequence!, evidence, terminal);
  const changes: FcResidueChange[] = [...segment.changes, ...owned];
  for (const site of evidence.substitutions) {
    const index = site.domain_position - 1;
    if (changes.some(change => change.index === index)) continue;
    const presetId = evidence.presets?.find(id => presetSites[id]?.[1].includes(site.name)) ?? null;
    changes.push({ index, eu: site.eu, from: site.reference, to: site.observed, origin: 'observed',
      presetId, category: presetId ? presetSites[presetId]![0] : 'other' });
  }
  return { ...segment, changes, eu: { scheme: 'EU', reference: { accession, sourceUrl, ...(version ? { version } : {}) },
    residues: evidence.residues.map(site => ({ eu: site.eu, domainPosition: site.domain_position,
      chainPosition: precedingLength === null ? null : precedingLength + site.domain_position, reference: site.reference, observed: site.observed })),
    unnumbered: evidence.unnumbered, evidence } };
}

function displayNumbering(segment: ChainSequenceSegment, binding: DomainAnnotationBinding | undefined,
  precedingLength: number | null, partStart: number, terminal: boolean): ChainSequenceSegment {
  if (!numberableDomain(segment.domain.type)) return segment;
  const warnings = binding ? [...binding.stale.map(scheme => `${scheme} numbering is stale.`), ...binding.unavailable] : [];
  if (segment.domain.commentGroups.flat().some(note => note.key === 'NOTE' && note.value.trim().startsWith('@MultiAb:variableNumbering='))) {
    warnings.push('This domain contains a legacy manual numbering note. It is not active backend evidence.');
  }
  const displayable = segment.origin === 'aseq' && segment.sequence !== null;
  const withEu = displayable && binding?.eu && segment.domain.split === undefined ? displayEu(segment, binding.eu, precedingLength, terminal) : segment;
  const maps: VariableNumbering[] = displayable ? (binding?.variable_numbering ?? []).map(map => ({
    scheme: map.scheme, source: `${map.source} ${map.source_version}`, unnumbered: map.unnumbered,
    residues: map.residues.filter(site => site.domain_position > partStart && site.domain_position <= partStart + (segment.length ?? 0))
      .map(site => ({ domainPosition: site.domain_position, position: site.position, insertion: site.insertion, observed: site.observed,
        chainPosition: precedingLength === null ? null : precedingLength + site.domain_position - partStart })),
  })) : [];
  return { ...withEu, numbering: { status: binding?.status ?? 'not-annotated', warnings },
    ...(maps.length ? { variableNumbering: { maps, warnings: [] } } : {}) };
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
  // Cap aggregate placeholder allocation for untrusted LENGTH values; real ASEQs need no expansion.
  let placeholderBudget = 1_000_000;
  return molecule.chains.map((chain, chainIndex) => {
    const segments = chain.domains.map((domain, domainIndex): ChainSequenceSegment => {
      const base = { domain, domainIndex, regions: [], changes: [], mutationWarnings: [] };
      const provided = assigned.get(`${chainIndex}:${domainIndex}`);
      const terminal = domainIndex === chain.domains.length - 1;
      if (provided) return { ...base, origin: 'aseq', sequence: provided, length: provided.length, source: `AbML ASEQ(${domain.id})` };
      const length = declaredLength(domain);
      const unknown = (source: string): ChainSequenceSegment => ({ ...base, origin: 'unknown', length, source, sequence: null });
      if (provided === null || domain.split !== undefined) return unknown('Ambiguous ASEQ or unresolved split boundaries');
      const explicit = reference(domain);
      const ref = explicit ?? reference(domain, true);
      if (ref) {
        if (domain.commentGroups.flat().some(c => c.key === 'LENGTH') && length !== ref.sequence.length) return unknown('Declared LENGTH does not match reference');
        const inspected = inspectFcSequence(domain, ref.sequence, false, terminal);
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
    let length: number | null = 0;
    const numbered = segments.map((segment, index) => {
      const resolved = projectJunction(chain.domains[index - 1], segment);
      const { id, split } = resolved.domain;
      const partStart = split === undefined ? 0 : segments.reduce((total, part) => part.domain.id === id
        && part.domain.split !== undefined && part.domain.split < split ? total + (part.length ?? 0) : total, 0);
      const annotated = displayNumbering(resolved, id === undefined ? undefined : numbering?.get(id), length, partStart, index === segments.length - 1);
      length = length === null || resolved.length === null ? null : length + resolved.length;
      return annotated;
    });
    return { chainIndex, segments: numbered, sequence: numbered.length && numbered.every(s => s.sequence !== null) ? numbered.map(s => s.sequence).join('') : null,
      length,
      isTemplate: numbered.some(s => s.origin !== 'aseq' || s.sequence?.includes('X')) };
  });
}

export interface ChainSequenceGroup {
  readonly chains: readonly ChainSequence[];
  readonly representative: ChainSequence;
  readonly isTemplate: boolean;
}

/** Group resolved chains by their complete sequence, in first-occurrence order. */
export function groupChainSequences(chains: readonly ChainSequence[]): ChainSequenceGroup[] {
  const groups: ChainSequence[][] = [];
  const bySequence = new Map<string, ChainSequence[]>();
  for (const chain of chains) {
    const group = chain.sequence ? bySequence.get(chain.sequence) : undefined;
    if (group) group.push(chain);
    else {
      const next = [chain];
      groups.push(next);
      if (chain.sequence) bySequence.set(chain.sequence, next);
    }
  }
  return groups.map(members => ({ chains: members, representative: members[0]!, isTemplate: members.some(chain => chain.isTemplate) }));
}

function fastaEntry(chain: ChainSequence, heading: string, isTemplate: boolean): string {
  if (!chain.sequence) throw new Error(`Chain ${chain.chainIndex + 1} contains unresolved segments`);
  return `>${heading}${isTemplate ? ' TEMPLATE' : ''}\n${chain.sequence.match(/.{1,80}/g)!.join('\n')}\n`;
}

/** Atomic FASTA export: no partial records, no fake one-residue tokens for unknown lengths. */
export function exportChainsFasta(chains: readonly ChainSequence[]): string {
  if (!chains.length) throw new Error('No chains to export');
  return chains.map(chain => fastaEntry(chain, `chain_${chain.chainIndex + 1}`, chain.isTemplate)).join('');
}

export function exportUniqueChainsFasta(groups: readonly ChainSequenceGroup[]): string {
  if (!groups.length) throw new Error('No chains to export');
  return groups.map((group, index) => fastaEntry(group.representative,
    `unique_${index + 1} copies=${group.chains.length} chains=${group.chains.map(chain => chain.chainIndex + 1).join(',')}`, group.isTemplate)).join('');
}
