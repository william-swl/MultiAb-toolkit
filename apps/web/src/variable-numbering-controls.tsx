import type { ChainEuAnnotation, VariableNumbering } from '@multiab/core';

export function numberingHeading(map: VariableNumbering): string {
  return `${map.scheme} numbering (${map.source}) · ${map.unnumbered} residues unnumbered`;
}

export function numberingLabels(map: VariableNumbering): string[] {
  return map.residues.map(({ position, insertion, observed, domainPosition, chainPosition }) =>
    `${position}${insertion} ${observed}, domain residue ${domainPosition}, ${chainPosition === null ? 'chain position unresolved' : `chain residue ${chainPosition}`}`);
}

export function euHeading(map: ChainEuAnnotation): string {
  const { alternate_reference: alternate, source, source_version: version } = map.evidence ?? {};
  const scheme = map.coordinateSystem ?? 'EU';
  return [`${scheme} numbering (${map.reference.accession})`, `${map.unnumbered} residues unnumbered`,
    map.evidence ? source && [source, version].filter(Boolean).join(' ') : 'Reference template',
    alternate && `alternate reference ${alternate}`].filter(Boolean).join(' · ');
}

export function euLabels(map: ChainEuAnnotation): string[] {
  return [...map.residues.map(({ position, observed, reference, domainPosition, chainPosition }) =>
    `${position} ${observed}${reference === observed ? '' : ` (reference ${reference})`}, domain residue ${domainPosition}, ${chainPosition === null ? 'chain position unresolved' : `chain residue ${chainPosition}`}`),
  ...map.evidence?.deletions.map(({ name }) => `${name} (reference deletion)`) ?? []];
}
