import type { AbmlMolecule } from './abml-model.js';
import { aseqDomains } from './domain-annotations.js';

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
  const domains = aseqDomains(molecule);
  const valid = (site: DisulfideEndpoint, partnerId: number): boolean => {
    const entry = domains.get(site.domainId);
    return entry?.aseq === site.sequence && site.sequence[site.position - 1] === 'C'
      && entry.sites.some(({ domain }) => (domain.disulfides[domain.partners.indexOf(partnerId)] ?? 0) > 0);
  };
  return bonds.filter(({ left, right }) => left.domainId !== right.domainId && valid(left, right.domainId) && valid(right, left.domainId));
}
