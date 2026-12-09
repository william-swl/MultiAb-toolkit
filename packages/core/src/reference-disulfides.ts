import type { AbmlDomain, AbmlMolecule } from './abml-model.js';
import { getDomainSubclass } from './sequence-metadata.js';
import { newAbmlComment, REFERENCE_FAB_NOTE } from './abml-model.js';
import { declaredDisulfidesForDomain, setAbmlPair, updateAbmlDomains } from './abml-edit.js';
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
  readonly subclass: HumanSubclass;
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

/** Report the canonical heavy site on sequence-supported IgG1 Fab boundaries. */
export function fabTruncationWarnings(molecule: AbmlMolecule, chain: number): string[] {
  const domains = molecule.chains[chain]?.domains;
  if (!domains) return [];
  return conventionalFabs(molecule).flatMap(({ ch1, hinge, subclass, cl }) => {
    if (ch1.chain !== chain || subclass === 'IgG4') return [];
    const ref = HEAVY_REFERENCES[subclass];
    const ch1Records = molecule.sequences.filter(({ id }) => id === ch1.domain.id);
    const template = ch1.domain.commentGroups.flat().some(({ key, value }) => key === 'NOTE' && value.trim() === '@MultiAb:referenceFab');
    const exactCh1 = ch1Records.length === 1 && ch1Records[0]?.kind === 'ASEQ' && ch1Records[0].value.toUpperCase() === ref.CH1.sequence;
    if (!exactCh1 && !(template && ch1Records.length === 0 && !ch1.domain.commentGroups.flat().some(({ key }) => key === 'LENGTH'))) return [];
    const paired = declaredWith(molecule, cl.domain.id);
    if (!hinge) {
      const terminal = domains.at(-1)?.id === ch1.domain.id;
      return [`${terminal ? 'Truncated IgG1 Fab' : 'IgG1 Fab without an adjacent hinge'} on chain ${chain + 1} ends before the conventional EU Cys220 site.${paired.size ? ' Review the declared Fab bond.' : ''}`];
    }
    if (domains.at(-1)?.id !== hinge.domain.id) return [];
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
    if (ch1.chain !== chain) return [];
    const alternate = subclass === 'IgG4' ? hinge?.domain.id : ch1.domain.id;
    if (alternate === undefined) return [];
    return declaredWith(molecule, cl.domain.id).has(alternate)
      ? [`Kept the declared Fab disulfide on chain ${chain + 1}. Its heavy endpoint differs from the conventional ${subclass} reference; review the bond.`] : [];
  });
}

const managedFabBond = '@MultiAb:referenceFabBond=';
const managedHingeBond = '@MultiAb:referenceHingeBond=';

function isReferenceFab(domain?: AbmlDomain): boolean {
  return domain?.commentGroups.flat().some(({ key, value }) => key === 'NOTE'
    && value.trim().toLowerCase() === REFERENCE_FAB_NOTE.toLowerCase()) ?? false;
}

function updateReferenceHinge(molecule: AbmlMolecule, changedChain: number): AbmlMolecule {
  const hinges = molecule.chains.flatMap(({ domains }, chain) => domains.flatMap((domain, index) =>
    domain.type === 'H' && domain.id !== undefined && domain.split === undefined
      ? [{ chain, domain, id: domain.id, reference: isReferenceFab(domain) || isReferenceFab(domains[index - 1]) }]
      : []));
  for (const a of hinges) {
    const b = hinges.find(peer => peer.chain !== a.chain && (a.domain.partners.includes(peer.id) || peer.domain.partners.includes(a.id)));
    if (!b || a.id >= b.id || ![a.chain, b.chain].includes(changedChain)) continue;
    if (hinges.filter(peer => peer.chain !== a.chain && (a.domain.partners.includes(peer.id) || peer.domain.partners.includes(a.id))).length !== 1
      || hinges.filter(peer => peer.chain !== b.chain && (b.domain.partners.includes(peer.id) || peer.domain.partners.includes(b.id))).length !== 1) continue;
    const marker = `${managedHingeBond}${b.id}`;
    const owned = a.domain.commentGroups.flat().some(({ key, value }) => key === 'NOTE' && value.trim() === marker);
    const sc = (domain: AbmlDomain) => {
      const value = getDomainSubclass(domain);
      return value === 'IgG1(REM)' ? 'IgG1' : value;
    };
    const subclass = sc(a.domain);
    const canProject = a.reference && b.reference && (subclass === 'IgG1' || subclass === 'IgG4') && sc(b.domain) === subclass
      && !molecule.sequences.some(({ id }) => id === a.id || id === b.id);
    const existing = declaredDisulfidesForDomain(molecule, a.id).get(b.id) ?? 0;
    if (!owned && canProject && !existing) {
      molecule = setAbmlPair(molecule, a.id, b.id, 2);
      molecule = updateAbmlDomains(molecule, domain => domain.id === a.id ? { ...domain,
        commentGroups: [...domain.commentGroups, [newAbmlComment('NOTE', marker)]] } : domain);
    } else if (owned && (!canProject || existing !== 2)) {
      if (existing === 2) molecule = setAbmlPair(molecule, a.id, b.id, 0);
      molecule = updateAbmlDomains(molecule, domain => domain.id === a.id ? { ...domain,
        commentGroups: domain.commentGroups.map(group => group.filter(({ key, value }) => key !== 'NOTE' || value.trim() !== marker)).filter(group => group.length) } : domain);
    }
  }
  return molecule;
}

/** Set a reference bond only for an opted-in, sequence-free reference Fab. */
export function updateReferenceFabBond(molecule: AbmlMolecule, chain: number): AbmlMolecule {
  const selected = molecule.chains[chain]?.domains.filter(domain => domain.type === 'CH1' && isReferenceFab(domain)) ?? [];
  for (const domain of selected) {
    const old = domain.commentGroups.flat().find(({ key, value }) => key === 'NOTE' && value.startsWith(managedFabBond));
    if (!old) continue;
    const chainDomains = molecule.chains[chain]!.domains;
    const mode = old.value.slice(managedFabBond.length);
    const candidate = chainDomains[chainDomains.findIndex(d => d.id === domain.id) + 1];
    const heavy = mode === 'CH1' ? domain.id : mode === 'H' && candidate?.type === 'H' ? candidate.id : undefined;
    const lights = molecule.chains.flatMap(({ domains }) => domains.filter(d => d.type === 'CL' && d.id !== undefined &&
      (domain.partners.includes(d.id) || (domain.id !== undefined && d.partners.includes(domain.id)))));
    const light = lights.length === 1 ? lights[0]?.id : undefined;
    if (heavy !== undefined && light !== undefined && declaredWith(molecule, light).has(heavy)) {
      molecule = setAbmlPair(molecule, heavy, light, mode === 'CH1' ? 0 : null);
    }
    molecule = updateAbmlDomains(molecule, d => d.id !== domain.id ? d : ({ ...d,
      commentGroups: d.commentGroups.map(group => group.filter(c => c !== old)).filter(group => group.length) }));
  }
  for (const { ch1, cl, hinge, subclass } of conventionalFabs(molecule)) {
    if (ch1.chain !== chain || !selected.some(domain => domain.id === ch1.domain.id)) continue;
    const heavy = subclass === 'IgG4' ? ch1 : hinge;
    if (!heavy || declaredWith(molecule, cl.domain.id).size || molecule.sequences.some(({ id }) =>
      [ch1.domain.id, heavy.domain.id, cl.domain.id].includes(id))) continue;
    molecule = setAbmlPair(molecule, heavy.domain.id, cl.domain.id, 1);
    molecule = updateAbmlDomains(molecule, d => d.id !== ch1.domain.id ? d : ({ ...d,
      commentGroups: [...d.commentGroups, [newAbmlComment('NOTE', `${managedFabBond}${heavy.domain.type}`)]] }));
  }
  return updateReferenceHinge(molecule, chain);
}
