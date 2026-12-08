import type { AbmlDomain, AbmlMolecule } from './abml-model.js';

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

/** Bind endpoints locally; unknown upstream lengths do not release an occupied Cys. */
export function boundResidueDisulfides(molecule: AbmlMolecule, bonds: readonly ResidueDisulfide[] | undefined): readonly ResidueDisulfide[] {
  if (!bonds?.length) return [];
  const sequences = new Map<number, string | null>();
  for (const record of molecule.sequences) if (record.kind === 'ASEQ') {
    sequences.set(record.id, sequences.has(record.id) || !/^[A-Z]+$/i.test(record.value) ? null : record.value.toUpperCase());
  }
  const domains = new Map<number, AbmlDomain | null>();
  for (const { domains: chain } of molecule.chains) for (const domain of chain) {
    if (domain.id !== undefined) domains.set(domain.id, domains.has(domain.id) || domain.split !== undefined ? null : domain);
  }
  return bonds.filter(({ left, right }) => {
    const a = domains.get(left.domainId);
    const b = domains.get(right.domainId);
    if (!a || !b || left.domainId === right.domainId) return false;
    const valid = (site: DisulfideEndpoint) => sequences.get(site.domainId) === site.sequence && site.sequence[site.position - 1] === 'C';
    return valid(left) && valid(right) && (a.disulfides[a.partners.indexOf(right.domainId)] ?? 0) > 0
      && (b.disulfides[b.partners.indexOf(left.domainId)] ?? 0) > 0;
  });
}
