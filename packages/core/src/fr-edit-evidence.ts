import type { AbmlDomain } from './abml-model.js';
import type { DomainAnnotationBinding } from './domain-annotations.js';

export const roles = { VH: { presetId: 'DSFV-H44C', position: 44 }, VL: { presetId: 'DSFV-L100C', position: 100 } } as const;
export type Role = keyof typeof roles;
export const role = (domain: AbmlDomain): Role | undefined => domain.type === 'VH' || domain.type === 'VL' ? domain.type : undefined;
export const markPrefix = '@MultiAb:frEdit:';
export const aminoAcid = /^[ACDEFGHIKLMNPQRSTVWY]$/;

export interface FrMark {
  readonly mode: 'ref' | 'aseq';
  readonly from: string;
  readonly annotation: boolean;
  readonly bond: boolean;
  readonly index: number;
  /** Reference accession or exact post-edit ASEQ, not an inferred mapping. */
  readonly signature: string;
  readonly raw: string;
}

export function readMark(domain: AbmlDomain): FrMark | undefined {
  const notes = domain.commentGroups.flat().filter(c => c.key === 'NOTE' && c.value.trim().startsWith(markPrefix));
  if (!notes.length) return undefined;
  const raw = notes[0]!.value.trim();
  const [version, kind, mode, from, ann, bond, position, signature, ...extra] = raw.slice(markPrefix.length).split(':');
  if (notes.length !== 1 || version !== 'v1' || kind !== role(domain) || !kind || domain.split !== undefined || extra.length
    || (mode !== 'ref' && mode !== 'aseq') || !from || !aminoAcid.test(from) || (ann !== '0' && ann !== '1')
    || (bond !== '0' && bond !== '1') || !position || !/^[1-9]\d*$/.test(position) || !Number.isSafeInteger(Number(position))
    || !signature || (mode === 'aseq' ? !/^[ACDEFGHIKLMNPQRSTVWYBXZJUO]+$/.test(signature) : !/^[A-Z0-9]+_\d+$/.test(signature))) {
    throw Error('Unrecognized, conflicting or duplicate FR edit metadata.');
  }
  return { mode, from, annotation: ann === '1', bond: bond === '1', index: Number(position) - 1, signature, raw };
}

export function suppliedIndex(domain: AbmlDomain, kind: Role, sequence: string, binding?: DomainAnnotationBinding): number | undefined {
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

export function retainedFrSequenceEdit(domain: AbmlDomain, before: string, after: string,
  binding?: DomainAnnotationBinding): { readonly note?: string } | undefined {
  const kind = role(domain);
  if (!kind || before.length !== after.length) return undefined;
  let mark: FrMark | undefined;
  try {
    mark = readMark(domain);
  } catch {
    mark = undefined;
  }
  if (mark?.mode === 'aseq' && mark.signature === before && before[mark.index] === 'C' && after[mark.index] === 'C') {
    return { note: `${mark.raw.slice(0, -mark.signature.length)}${after}` };
  }
  try {
    const index = suppliedIndex(domain, kind, before, binding);
    return index !== undefined && before[index] === 'C' && after[index] === 'C' ? {} : undefined;
  } catch {
    return undefined;
  }
}
