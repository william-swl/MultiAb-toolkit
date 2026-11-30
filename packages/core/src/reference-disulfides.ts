import { REFERENCE_FAB_NOTE } from './abml-model.js';
import type { AbmlDomain, AbmlMolecule } from './abml-model.js';
import { getDomainLightType, getDomainSubclass } from './chain-sequences.js';
import { HEAVY_REFERENCES, LIGHT_REFERENCES } from './sequence-references.js';
import type { HumanSubclass } from './sequence-references.js';

interface Site {
  readonly chain: number;
  readonly domain: AbmlDomain & { readonly id: number };
}

interface Fab {
  readonly ch1: Site;
  readonly hinge: Site | undefined;
  readonly cl: Site;
  readonly subclass: HumanSubclass;
}

export interface ReferenceDisulfide {
  readonly heavy: number;
  readonly other: number;
  readonly count: number;
  readonly fabSite?: 'Cys220' | 'Cys131';
  readonly lightSite?: { readonly position: number; readonly length: number };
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
    const subclass = getDomainSubclass(domain);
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

/** Template-only projections. They are not imported, measured or user-authored bonds. */
export function referenceDisulfides(molecule: AbmlMolecule): ReferenceDisulfide[] {
  const supplied = new Set(molecule.sequences.map(({ id }) => id));
  const fabs = conventionalFabs(molecule).filter(({ ch1, cl }) =>
    ch1.domain.commentGroups.some(group => group.some(({ key, value }) => key === 'NOTE' && value.trim() === REFERENCE_FAB_NOTE)) &&
    !supplied.has(ch1.domain.id) && !supplied.has(cl.domain.id));
  const result: ReferenceDisulfide[] = [];
  for (const { ch1, hinge, cl, subclass } of fabs) {
    const heavy = subclass === 'IgG4' ? ch1 : hinge;
    if (!heavy || supplied.has(heavy.domain.id) || getDomainSubclass(heavy.domain) !== subclass) continue;
    if (declaredWith(molecule, cl.domain.id).size) continue;
    const light = getDomainLightType(cl.domain);
    const sequence = light ? LIGHT_REFERENCES[light].sequence : '';
    const length = sequence.length;
    const position = light === 'lambda' ? length - 1 : length;
    result.push({ heavy: heavy.domain.id, other: cl.domain.id, count: 1,
      fabSite: subclass === 'IgG4' ? 'Cys131' : 'Cys220',
      ...(sequence[position - 1] === 'C' ? { lightSite: { position, length } } : {}) });
  }
  for (const [index, first] of fabs.entries()) for (const second of fabs.slice(index + 1)) {
    const a = first.hinge;
    const b = second.hinge;
    if (!a || !b || a.chain === b.chain || supplied.has(a.domain.id) || supplied.has(b.domain.id) ||
      getDomainSubclass(a.domain) !== first.subclass || getDomainSubclass(b.domain) !== second.subclass ||
      (first.subclass === 'IgG4') !== (second.subclass === 'IgG4') ||
      !a.domain.partners.includes(b.domain.id) || !b.domain.partners.includes(a.domain.id)) continue;
    if (!declaredWith(molecule, a.domain.id).has(b.domain.id)) result.push({ heavy: a.domain.id, other: b.domain.id, count: 2 });
  }
  return result;
}

/** Report the canonical heavy site only on sequence-supported, terminal IgG1 Fab boundaries. */
export function fabTruncationWarnings(molecule: AbmlMolecule, chain: number): string[] {
  const domains = molecule.chains[chain]?.domains;
  if (!domains) return [];
  return conventionalFabs(molecule).flatMap(({ ch1, hinge, subclass, cl }) => {
    if (ch1.chain !== chain || subclass === 'IgG4' || domains.at(-1)?.id !== (hinge ?? ch1).domain.id) return [];
    const ref = HEAVY_REFERENCES[subclass];
    const ch1Records = molecule.sequences.filter(({ id }) => id === ch1.domain.id);
    const template = ch1.domain.commentGroups.flat().some(({ key, value }) => key === 'NOTE' && value.trim() === REFERENCE_FAB_NOTE);
    const exactCh1 = ch1Records.length === 1 && ch1Records[0]?.kind === 'ASEQ' && ch1Records[0].value.toUpperCase() === ref.CH1.sequence;
    if (!exactCh1 && !(template && ch1Records.length === 0 && !ch1.domain.commentGroups.flat().some(({ key }) => key === 'LENGTH'))) return [];
    const paired = declaredWith(molecule, cl.domain.id);
    if (!hinge) return [`Truncated IgG1 Fab on chain ${chain + 1} ends before the conventional EU Cys220 site.${paired.size ? ' Review the declared Fab bond.' : ''}`];
    const records = molecule.sequences.filter(({ id }) => id === hinge.domain.id);
    const seq = records[0]?.value.toUpperCase();
    if (records.length !== 1 || records[0]?.kind !== 'ASEQ' || !seq || seq.length >= ref.H.sequence.length || !ref.H.sequence.startsWith(seq)) return [];
    if (seq.length < 5) return [`Truncated IgG1 Fab on chain ${chain + 1} ends before the conventional EU Cys220 site.${paired.size ? ' Review the declared Fab bond.' : ''}`];
    return paired.size ? [] : [`Truncated IgG1 Fab on chain ${chain + 1} retains EU Cys220. Fab disulfide connectivity is unconfirmed.`];
  });
}

/** Do not overwrite hand-authored or imported edges when a reference disagrees. */
export function fabSubclassBondWarnings(molecule: AbmlMolecule, chain: number): string[] {
  return conventionalFabs(molecule).flatMap(({ ch1, cl, hinge, subclass }) => {
    if (ch1.chain !== chain || !hinge) return [];
    const alternate = subclass === 'IgG4' ? hinge.domain.id : ch1.domain.id;
    return declaredWith(molecule, cl.domain.id).has(alternate)
      ? [`Kept the declared Fab disulfide on chain ${chain + 1}. Its heavy endpoint differs from the conventional ${subclass} reference; review the bond.`] : [];
  });
}
