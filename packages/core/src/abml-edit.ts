import type { AbmlComment, AbmlDomain, AbmlDomainType, AbmlMolecule, AbmlSpan } from './abml-model.js';

export const NEW_SPAN: AbmlSpan = { start: 0, end: 0 };
export interface DomainAddress { readonly chain: number; readonly index: number }

export function createAbmlDomain(type: AbmlDomainType): AbmlDomain {
  return { type, modifiers: [], partners: [], disulfides: [], commentGroups: [], span: NEW_SPAN };
}

export function updateAbmlDomains(molecule: AbmlMolecule, update: (domain: AbmlDomain, address: DomainAddress) => AbmlDomain): AbmlMolecule {
  return { ...molecule, chains: molecule.chains.map((chain, c) => ({ ...chain, domains: chain.domains.map((domain, index) => update(domain, { chain: c, index })) })) };
}

export function numberAbmlForEditing(molecule: AbmlMolecule): AbmlMolecule {
  const assigned = new Set(molecule.chains.flatMap(({ domains }) => domains.flatMap(({ id }) => id === undefined ? [] : [id])));
  let next = 1;
  return updateAbmlDomains(molecule, (domain) => {
    if (domain.id !== undefined) return domain;
    while (assigned.has(next)) next++;
    return { ...domain, id: next++ };
  });
}

export function deleteAbmlDomain(molecule: AbmlMolecule, address: DomainAddress): AbmlMolecule {
  const id = molecule.chains[address.chain]?.domains[address.index]?.id;
  const chains = molecule.chains.map((chain, c) => ({ ...chain, domains: chain.domains.filter((_, index) => c !== address.chain || index !== address.index) })).filter(({ domains }) => domains.length > 0);
  const result = { ...molecule, chains, adc: molecule.adc && chains.length > 0 };
  if (id === undefined || chains.some(({ domains }) => domains.some((domain) => domain.id === id))) return result;
  const withoutSequence = { ...result, sequences: molecule.sequences.filter((sequence) => sequence.id !== id) };
  return updateAbmlDomains(withoutSequence, (domain) => {
    const kept = domain.partners.map((partner, i) => ({ partner, bond: domain.disulfides[i] ?? 0 })).filter(({ partner }) => partner !== id);
    return { ...domain, partners: kept.map(({ partner }) => partner), disulfides: domain.disulfides.length ? kept.map(({ bond }) => bond) : [] };
  });
}

export function duplicateAbmlDomain(molecule: AbmlMolecule, { chain, index }: DomainAddress): AbmlMolecule {
  const target = molecule.chains[chain]?.domains[index];
  if (!target || target.split !== undefined) return molecule;
  let id = 1;
  for (const entry of molecule.chains) for (const domain of entry.domains) id = Math.max(id, (domain.id ?? 0) + 1);
  if (!Number.isSafeInteger(id)) throw new Error('Run Tidy to make a new domain ID available.');
  const copy: AbmlDomain = { ...target, id, partners: [], disulfides: [], span: NEW_SPAN };
  return {
    ...molecule,
    chains: molecule.chains.map((entry, at) => at !== chain ? entry : {
      ...entry, domains: [...entry.domains.slice(0, index + 1), copy, ...entry.domains.slice(index + 1)],
    }),
    sequences: [...molecule.sequences, ...molecule.sequences.filter((sequence) => sequence.id === target.id)
      .map((sequence) => ({ ...sequence, id, span: NEW_SPAN }))],
  };
}

/** Applies an update to a domain and every fragment that shares its split ID. */
export function updateAbmlDomainGroup(molecule: AbmlMolecule, address: DomainAddress, update: (domain: AbmlDomain) => AbmlDomain): AbmlMolecule {
  const target = molecule.chains[address.chain]?.domains[address.index];
  const shared = target?.split !== undefined && target.id !== undefined;
  return updateAbmlDomains(molecule, (domain, at) => {
    const same = at.chain === address.chain && (at.index === address.index || (shared && domain.id === target?.id && domain.split !== undefined));
    return same ? update(domain) : domain;
  });
}

/** True when a split fragment is the only one left with its ID. */
export function isIsolatedAbmlSplit(molecule: AbmlMolecule, address: DomainAddress): boolean {
  const target = molecule.chains[address.chain]?.domains[address.index];
  if (target?.split === undefined || target.id === undefined) return false;
  return molecule.chains.flatMap(({ domains }) => domains).filter(({ id, split }) => id === target.id && split !== undefined).length === 1;
}

/** Turns a lone split fragment back into an ordinary domain. */
export function clearAbmlSplit(molecule: AbmlMolecule, address: DomainAddress): AbmlMolecule {
  if (!isIsolatedAbmlSplit(molecule, address)) return molecule;
  return updateAbmlDomains(molecule, (domain, at) => at.chain === address.chain && at.index === address.index ? (({ split: _, ...rest }) => rest)(domain) : domain);
}

export function setAbmlPair(molecule: AbmlMolecule, a: number, b: number, disulfides: number | null): AbmlMolecule {
  if (a === b) return molecule;
  const firstRef = new Set<number>();
  const existing = new Set<number>();
  for (const { domains } of molecule.chains) for (const domain of domains) {
    if ((domain.id === a && domain.partners.includes(b)) || (domain.id === b && domain.partners.includes(a))) existing.add(domain.id);
  }
  return updateAbmlDomains(molecule, (domain) => {
    if (domain.id !== a && domain.id !== b) return domain;
    const partner = domain.id === a ? b : a;
    const partners = [...domain.partners];
    const bonds = partners.map((_, i) => domain.disulfides[i] ?? 0);
    const current = partners.indexOf(partner);
    if (disulfides === null) {
      if (current < 0) return domain;
      partners.splice(current, 1);
      bonds.splice(current, 1);
    } else if (current >= 0) {
      bonds[current] = disulfides;
      firstRef.add(domain.id);
    } else if (!existing.has(domain.id) && !firstRef.has(domain.id)) {
      partners.push(partner);
      bonds.push(disulfides);
      firstRef.add(domain.id);
    }
    return { ...domain, partners, disulfides: bonds.some(Boolean) ? bonds : [] };
  });
}

export function copyAbmlChain(molecule: AbmlMolecule, chainIndex: number): AbmlMolecule {
  const chain = molecule.chains[chainIndex];
  if (!chain) return molecule;
  let highest = 0;
  for (const item of molecule.chains) for (const domain of item.domains) highest = Math.max(highest, domain.id ?? 0);
  if (highest + chain.domains.length >= Number.MAX_SAFE_INTEGER) return molecule;
  const copied = new Map<number, number>();
  for (const { id } of chain.domains) if (id !== undefined && !copied.has(id)) copied.set(id, ++highest);
  const domains = chain.domains.map((domain) => {
    const id = domain.id;
    const partners = domain.partners.flatMap((partner, i) => {
      const target = copied.get(partner);
      return target === undefined ? [] : [{ target, value: domain.disulfides[i] ?? 0 }];
    });
    return {
      ...domain, ...(id === undefined ? {} : { id: copied.get(id) ?? id }),
      partners: partners.map(({ target }) => target), disulfides: domain.disulfides.length ? partners.map(({ value }) => value) : [],
    };
  });
  const sequences = [...molecule.sequences, ...molecule.sequences.flatMap((sequence) => {
    const id = copied.get(sequence.id);
    return id === undefined ? [] : [{ ...sequence, id }];
  })];
  let result: AbmlMolecule = { ...molecule, chains: [...molecule.chains, { ...chain, domains }], sequences };
  for (const domain of chain.domains) {
    if (domain.id !== undefined && ['H', 'CH2', 'CH3'].includes(domain.type) && domain.partners.length === 0) {
      const id = copied.get(domain.id);
      if (id !== undefined) result = setAbmlPair(result, domain.id, id, domain.type === 'H' ? 2 : 0);
    }
  }
  return result;
}

const complementary: Partial<Record<AbmlDomainType, AbmlDomainType>> = { VH: 'VL', VL: 'VH', CH1: 'CL', CL: 'CH1', VA: 'VB', VB: 'VA', CA: 'CB', CB: 'CA', VG: 'VD', VD: 'VG', CG: 'CD', CD: 'CG', H: 'H', CH2: 'CH2', CH3: 'CH3' };

export function autoPairAbml(molecule: AbmlMolecule, includeDisulfides = false): AbmlMolecule {
  const domains = molecule.chains.flatMap(({ domains }, chain) => domains.flatMap((domain) => domain.id === undefined || domain.split !== undefined || domain.partners.length > 0 ? [] : [{ id: domain.id, domain, chain }]));
  const potentials = new Map<number, number[]>();
  for (const a of domains) {
    const candidates = domains.filter((b) => a.id !== b.id && b.domain.type === complementary[a.domain.type] &&
      (a.domain.type !== b.domain.type || a.chain !== b.chain) &&
      (a.domain.specificity === undefined || b.domain.specificity === undefined || a.domain.specificity === b.domain.specificity));
    potentials.set(a.id, candidates.map(({ id }) => id));
  }
  let result = molecule;
  for (const { id, domain } of domains) {
    const peers = potentials.get(id) ?? [];
    const peer = peers[0];
    const reverse = peer === undefined ? undefined : potentials.get(peer);
    if (peers.length === 1 && peer !== undefined && id < peer && reverse?.length === 1 && reverse[0] === id) {
      const count = domain.type === 'H' ? 2 : ['CH1', 'CL'].includes(domain.type) ? 1 : 0;
      result = setAbmlPair(result, id, peer, includeDisulfides ? count : 0);
    }
  }
  return result;
}

export function newAbmlComment(key: AbmlComment['key'], value: string): AbmlComment {
  return { key, value, span: NEW_SPAN };
}

/** Update a declared domain length together with its edited ASEQ. */
export function adjustAbmlLength(d:AbmlDomain,oldSize:number,newSize:number):AbmlDomain {
  const lengths=d.commentGroups.flat().filter(c=>c.key==='LENGTH');
  if(lengths.length===0) return d;
  if(lengths.length!==1 || !/^\d+$/.test(lengths[0]!.value.trim()) || Number(lengths[0]!.value)!==oldSize) throw Error('Resolve conflicting LENGTH before editing this domain');
  return {...d,commentGroups:d.commentGroups.map(g=>g.map(c=>c.key==='LENGTH'?{...c,value:String(newSize)}:c))};
}
