import type { AbmlDomain, AbmlMolecule } from './abml-model.js';
import { getDomainSubclass } from './sequence-metadata.js';
import { HEAVY_REFERENCES } from './sequence-references.js';
import type { HumanSubclass } from './sequence-references.js';

interface Site {
  readonly chain: number;
  readonly domain: AbmlDomain & { readonly id: number };
}

interface Fab {
  readonly ch1: Site;
  readonly hinge: Site | undefined;
  readonly cl: Site;
  readonly subclass: HumanSubclass | 'IgG2' | 'IgG3';
}

function conventionalFabs(molecule: AbmlMolecule): Fab[] {
  const occurrences = new Map<number, Site[]>();
  for (const [chain, { domains }] of molecule.chains.entries()) for (const domain of domains) {
    const id = domain.id;
    if (id === undefined) continue;
    const sites = occurrences.get(id) ?? [];
    sites.push({ chain, domain: { ...domain, id } });
    occurrences.set(id, sites);
  }
  function site(id: number | undefined): Site | undefined {
    const matches = id === undefined ? undefined : occurrences.get(id);
    return matches?.length === 1 && matches[0]?.domain.split === undefined ? matches[0] : undefined;
  }
  const fabs: Fab[] = [];
  for (const { domains } of molecule.chains) for (const [index, domain] of domains.entries()) {
    if (domain.type !== 'CH1' || domains[index - 1]?.type !== 'VH') continue;
    const raw = domain.metadata?.subclass;
    const subclass = raw === 'IgG2' || raw === 'IgG3' ? raw : getDomainSubclass(domain);
    const ch1 = site(domain.id);
    if (!subclass || !ch1) continue;
    const lightPartners = domain.partners.map(site).filter((peer): peer is Site => peer?.domain.type === 'CL');
    const cl = lightPartners.length === 1 ? lightPartners[0] : undefined;
    if (!cl || cl.chain === ch1.chain || cl.domain.partners.filter(id => site(id)?.domain.type === 'CH1').length !== 1 ||
      !cl.domain.partners.includes(ch1.domain.id)) continue;
    const lightDomains = molecule.chains[cl.chain]?.domains;
    const clIndex = lightDomains?.findIndex(({ id }) => id === cl.domain.id) ?? -1;
    if (lightDomains?.[clIndex - 1]?.type !== 'VL') continue;
    const proposedHinge = site(domains[index + 1]?.id);
    const hinge = proposedHinge?.domain.type === 'H' ? proposedHinge : undefined;
    fabs.push({ ch1, hinge, cl, subclass });
  }
  return fabs;
}

function declaredWith(molecule: AbmlMolecule, id: number): Set<number> {
  const peers = new Set<number>();
  for (const { domains } of molecule.chains) for (const domain of domains) {
    for (const [i, peer] of domain.partners.entries()) if ((domain.disulfides[i] ?? 0) > 0) {
      if (domain.id === id) peers.add(peer);
      else if (peer === id && domain.id !== undefined) peers.add(domain.id);
    }
  }
  return peers;
}

/** Report the canonical heavy site on sequence-supported IgG1 Fab boundaries. */
export function fabTruncationWarnings(molecule: AbmlMolecule, chain: number): string[] {
  const domains = molecule.chains[chain]?.domains;
  if (!domains) return [];
  return conventionalFabs(molecule).flatMap(({ ch1, hinge, subclass, cl }) => {
    if (ch1.chain !== chain || (subclass !== 'IgG1' && subclass !== 'IgG1(REM)')) return [];
    const ref = HEAVY_REFERENCES[subclass];
    const ch1Records = molecule.sequences.filter(({ id }) => id === ch1.domain.id);
    const exactCh1 = ch1Records.length === 1 && ch1Records[0]?.kind === 'ASEQ' && ch1Records[0].value.toUpperCase() === ref.CH1.sequence;
    if (!exactCh1) return [];
    const paired = declaredWith(molecule, cl.domain.id);
    if (!hinge) {
      const terminal = domains.at(-1)?.id === ch1.domain.id;
      return [`${terminal ? 'Truncated IgG1 Fab' : 'IgG1 Fab without an adjacent hinge'} on chain ${chain + 1} ends before the conventional EU C220 site.${paired.size ? ' Review the declared Fab bond.' : ''}`];
    }
    if (domains.at(-1)?.id !== hinge.domain.id) return [];
    const records = molecule.sequences.filter(({ id }) => id === hinge.domain.id);
    const seq = records[0]?.value.toUpperCase();
    if (records.length !== 1 || records[0]?.kind !== 'ASEQ' || !seq || seq.length >= ref.H.sequence.length || !ref.H.sequence.startsWith(seq)) return [];
    if (seq.length < 5) return [`Truncated IgG1 Fab on chain ${chain + 1} ends before the conventional EU C220 site.${paired.size ? ' Review the declared Fab bond.' : ''}`];
    return paired.size ? [] : [`Truncated IgG1 Fab on chain ${chain + 1} retains EU C220. Fab disulfide connectivity is unconfirmed.`];
  });
}

/** Do not overwrite hand-authored or imported edges when a reference disagrees. */
export function fabSubclassBondWarnings(molecule: AbmlMolecule, chain: number): string[] {
  return conventionalFabs(molecule).flatMap(({ ch1, cl, hinge, subclass }) => {
    if (ch1.chain !== chain) return [];
    const alternate = ['IgG1', 'IgG1(REM)'].includes(subclass) ? ch1.domain.id : hinge?.domain.id;
    if (alternate === undefined) return [];
    return declaredWith(molecule, cl.domain.id).has(alternate)
      ? [`Kept the declared Fab disulfide on chain ${chain + 1}. Its heavy endpoint differs from the conventional ${subclass} reference; review the bond.`] : [];
  });
}
