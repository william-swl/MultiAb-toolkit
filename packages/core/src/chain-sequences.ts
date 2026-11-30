import { projectJunction } from './junction-sequence.js';
import { hasUnambiguousReferenceCoordinates, inspectFcSequence, type FcResidueChange } from './fc-sequence.js';
import { newAbmlComment } from './abml-edit.js';
import type { AbmlDomain, AbmlMolecule } from './abml-model.js';
import { FRAMEWORK_REFERENCES, HEAVY_REFERENCES, LIGHT_REFERENCES, HUMAN_SUBCLASSES } from './sequence-references.js';
import type { HumanSubclass, HumanLightType, SequenceReference, SequenceRegion } from './sequence-references.js';
export type { HumanSubclass, HumanLightType, SequenceRegion } from './sequence-references.js';

export interface ChainSequenceSegment {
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

const subclassKey = '@MultiAb:subclass=';
const lightTypeKey = '@MultiAb:lightType=';
function metadata(d: AbmlDomain, prefix: string) {
  const notes = d.commentGroups.flat().filter(c => c.key === 'NOTE' && c.value.trim().startsWith(prefix));
  return notes.length === 1 ? notes[0]!.value.trim().slice(prefix.length) : null;
}
function hasMetadata(d: AbmlDomain, prefix: string): boolean {
  return d.commentGroups.flat().some(c => c.key === 'NOTE' && c.value.trim().startsWith(prefix));
}
function replaceMetadata(d: AbmlDomain, key: string, value: string | null): AbmlDomain {
  const groups = d.commentGroups.map(group => group.filter(c => c.key !== 'NOTE' || !c.value.trim().startsWith(key))).filter(g => g.length);
  if (value !== null) groups.push([newAbmlComment('NOTE', key + value)]);
  return { ...d, commentGroups: groups };
}
/** Domain-local subclass reference. No chain-wide inheritance. */
export function getDomainSubclass(d: AbmlDomain): HumanSubclass | null {
  const v = metadata(d, subclassKey);
  return HUMAN_SUBCLASSES.find(subclass => subclass === v) ?? null;
}
export function setDomainSubclass(d: AbmlDomain, v: HumanSubclass | null): AbmlDomain {
  if (v !== null && !HUMAN_SUBCLASSES.includes(v)) throw new Error('Unsupported human IgG subclass');
  return replaceMetadata(d, subclassKey, v);
}
/** Domain-local NOTE:@MultiAb:lightType=kappa or lambda. No inference from its partner. */
export function getDomainLightType(d: AbmlDomain): HumanLightType | null {
  const v = metadata(d, lightTypeKey);
  return v === 'kappa' || v === 'lambda' ? v : null;
}
export function setDomainLightType(d: AbmlDomain, v: HumanLightType | null): AbmlDomain {
  if (v !== null && v !== 'kappa' && v !== 'lambda') throw new Error('Unsupported human light chain type');
  return replaceMetadata(d, lightTypeKey, v);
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
function inspectFabDifferences(s: ChainSequenceSegment): ChainSequenceSegment {
  const kind = s.domain.type;
  if ((kind !== 'CH1' && kind !== 'CL') || s.origin !== 'aseq' || !s.sequence || s.domain.split !== undefined || s.mutationWarnings.length) return s;
  const ref = reference(s.domain);
  if (!ref) return s;
  const boundary = s.changes.find(c => c.index === 0);
  const shift = boundary?.from === '' ? 1 : 0;
  const seq = s.sequence.slice(shift);
  if (!hasUnambiguousReferenceCoordinates(ref.sequence,seq,kind)) return s;
  const changes = [...s.changes];
  for (let i=0;i<seq.length;i++) if (ref.sequence[i] !== seq[i] && !(boundary && i+shift === 0)) {
    changes.push({index:i+shift,eu:null,from:ref.sequence[i]!,to:seq[i]!,presetId:null,category:'other',origin:'observed'});
  }
  return { ...s, changes };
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
export function assembleChains(molecule: AbmlMolecule): ChainSequence[] {
  const assigned = suppliedSequences(molecule);
  // Cap aggregate placeholder allocation for untrusted LENGTH values; real ASEQs need no expansion.
  let placeholderBudget = 1_000_000;
  return molecule.chains.map((chain, chainIndex) => {
    const segments = chain.domains.map((domain, domainIndex): ChainSequenceSegment => {
      const base = { domain, domainIndex, regions: [], changes: [], mutationWarnings: [] };
      const provided = assigned.get(`${chainIndex}:${domainIndex}`);
      const terminal = domainIndex === chain.domains.length - 1;
      if (provided) return { ...base, origin: 'aseq', ...inspectFcSequence(domain, provided, true, terminal), length: provided.length, source: `AbML ASEQ(${domain.id})` };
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
    }).map((s,i) => inspectFabDifferences(projectJunction(chain.domains[i-1],s)));
    return { chainIndex, segments, sequence: segments.length && segments.every(s => s.sequence !== null) ? segments.map(s => s.sequence).join('') : null,
      length: segments.every(s => s.length !== null) ? segments.reduce((n, s) => n + s.length!, 0) : null,
      isTemplate: segments.some(s => s.origin !== 'aseq' || s.sequence?.includes('X')) };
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
