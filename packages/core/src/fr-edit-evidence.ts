import type { FrEditMetadata } from './project-domain-metadata.js';
import type { AbmlDomain } from './abml-model.js';
import type { DomainAnnotationBinding } from './domain-annotations.js';

export const roles = { VH: { presetId: 'DSFV-H44C', position: 44 }, VL: { presetId: 'DSFV-L100C', position: 100 } } as const;
export type Role = keyof typeof roles;
export const role = (domain: AbmlDomain): Role | undefined => domain.type === 'VH' || domain.type === 'VL' ? domain.type : undefined;
export const aminoAcid = /^[ACDEFGHIKLMNPQRSTVWY]$/;
export type FrMark = FrEditMetadata;

export function readMark(domain: AbmlDomain): FrMark | undefined {
  const mark = domain.metadata?.frEdit;
  if (mark && (!role(domain) || domain.split !== undefined)) throw Error('FR edit metadata is incompatible with this domain.');
  return mark;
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
  binding?: DomainAnnotationBinding): { readonly mark?: FrMark } | undefined {
  const kind = role(domain);
  if (!kind || before.length !== after.length) return undefined;
  let mark: FrMark | undefined;
  try {
    mark = readMark(domain);
  } catch {
    mark = undefined;
  }
  if (mark?.mode === 'aseq' && mark.signature === before && before[mark.index] === 'C' && after[mark.index] === 'C') {
    return { mark: { ...mark, signature: after } };
  }
  try {
    const index = suppliedIndex(domain, kind, before, binding);
    return index !== undefined && before[index] === 'C' && after[index] === 'C' ? {} : undefined;
  } catch {
    return undefined;
  }
}
