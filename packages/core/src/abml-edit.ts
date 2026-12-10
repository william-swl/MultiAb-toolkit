import { ABML_PRESETS, hasAbmlPreset, setAbmlPreset } from './abml-presets.js';
import { fcRules } from './fc-preset-rules.js';
import type { BackendEuNumbering, ClassificationReviewGroup, DomainAnnotation, DomainAnnotationBinding, HeavyVariableType } from './domain-annotations.js';
import { markPrefix, retainedFrSequenceEdit } from './fr-edit-evidence.js';
import { isDomainModifierAllowed, NEW_SPAN, newAbmlComment, supportsDomainSpecificity } from './abml-model.js';
import type { AbmlDomain, AbmlDomainType, AbmlMolecule, AbmlSequence } from './abml-model.js';
import { getDomainLightType, getDomainSubclass, hasMetadata, lightTypeKey, remapBondNote, setDomainLightType, setDomainSubclass, subclassKey } from './sequence-metadata.js';
import { specificitySlots } from './abml-glyph.js';
import { hasFvSpecificityMismatch } from './abml-validation.js';

export { NEW_SPAN, newAbmlComment } from './abml-model.js';
export const DEFAULT_LINKER_SEQUENCE = 'GGGGSGGGGSGGGGS';
export interface DomainAddress { readonly chain: number; readonly index: number }
export type DomainInsertPosition = 'before' | 'after' | 'chain';
export interface InsertedDomain extends DomainAddress { readonly id: number }
export interface DomainInsertionResult { readonly molecule: AbmlMolecule; readonly inserted: readonly InsertedDomain[] }

function addressKey({ chain, index }: DomainAddress): string { return `${chain}:${index}`; }

function addressedDomains(molecule: AbmlMolecule, targets: readonly DomainAddress[]) {
  const addressed = new Map<string, { address: DomainAddress; domain: AbmlDomain }>();
  for (const address of targets) {
    const { chain, index } = address;
    const domain = molecule.chains[chain]?.domains[index];
    if (!domain) throw new Error(`No domain at chain ${chain + 1}, position ${index + 1}.`);
    addressed.set(addressKey(address), { address, domain });
  }
  return Array.from(addressed.values());
}

/** Reserve even dangling references so a new domain cannot accidentally inherit them. */
function domainIdAllocator(molecule: AbmlMolecule): () => number {
  const used = new Set<number>();
  let highest = 0;
  const reserve = (id: number) => { used.add(id); highest = Math.max(highest, id); };
  for (const { domains } of molecule.chains) for (const domain of domains) {
    if (domain.id !== undefined) reserve(domain.id);
    domain.partners.forEach(reserve);
  }
  for (const sequence of molecule.sequences) reserve(sequence.id);
  let next = highest + 1;
  return () => {
    if (!Number.isSafeInteger(next)) next = 1;
    while (used.has(next)) next++;
    used.add(next);
    return next++;
  };
}

export function normalizeDomainAseq(sequence: string): string {
  const residues = sequence.replace(/\s/g, '');
  if (!residues) throw new Error('Enter an amino acid sequence.');
  if (residues.length > 2500) throw new Error('A domain sequence cannot exceed 2500 amino acids.');
  if (!/^[ACDEFGHIKLMNPQRSTVWYBXZJUO]+$/i.test(residues)) throw new Error('Use only valid amino acid letters.');
  return residues.toUpperCase();
}

const sequenceEditPrefixes = ['@MultiAb:variableFamily=', '@MultiAb:variableNumbering=', '@MultiAb:junction='];
const bondPrefixes = ['@multiab:kihdisulfide=', '@multiab:referencefabbond=', '@multiab:referencehingebond='];
const typeEditPrefixes = [...sequenceEditPrefixes, '@MultiAb:fcEdit:', '@MultiAb:frEdit:', '@MultiAb:kihDisulfide=',
  '@MultiAb:dsFv=', '@MultiAb:referenceFab'];

function stripChangedSequenceMetadata(domain: AbmlDomain, before: string | undefined, after: string,
  eu: BackendEuNumbering | undefined, binding: DomainAnnotationBinding | undefined): AbmlDomain {
  const retainedFr = before === undefined ? undefined : retainedFrSequenceEdit(domain, before, after, binding);
  const invalidPresets = new Set<string>();
  for (const preset of ABML_PRESETS) {
    const rule = fcRules.find(item => item.id === preset.id);
    const dsFv = preset.id.startsWith('DSFV-');
    if ((!rule && !dsFv) || !hasAbmlPreset(domain, preset)) continue;
    const verified = before?.length === after.length && rule?.sites.every(({ eu: position, to }) => {
      if (!to) {
        const anchor = eu?.residues.find(site => site.eu === position - 1 && site.domain_position === after.length);
        return anchor?.observed === 'G' && after.endsWith('G') && eu?.deletions.some(site => site.eu === position);
      }
      const site = eu?.residues.find(item => item.eu === position && item.observed === to);
      return site && after[site.domain_position - 1] === to;
    });
    if (verified || dsFv && retainedFr) continue;
    invalidPresets.add(preset.id);
    domain = setAbmlPreset(domain, preset, false);
    if (preset.flag !== '*' && !ABML_PRESETS.some(other => other.flag === preset.flag && hasAbmlPreset(domain, other))) {
      domain = { ...domain, modifiers: domain.modifiers.filter(flag => flag !== preset.flag) };
    }
  }
  const commentGroups = domain.commentGroups.map(group => group.filter(({ key, value }) => {
    if (key !== 'NOTE') return true;
    const note = value.trim();
    if (sequenceEditPrefixes.some(prefix => note.startsWith(prefix))) return false;
    if (bondPrefixes.some(prefix => note.toLowerCase().startsWith(prefix)) || note.toLowerCase().startsWith('@multiab:dsfv=')) return false;
    if (note.startsWith(markPrefix)) return false;
    if (note.startsWith('@MultiAb:fcEdit:')) {
      const preset = ABML_PRESETS.find(item => item.id === note.split(':')[4]);
      return preset !== undefined && hasAbmlPreset(domain, preset) && !invalidPresets.has(preset.id) && note.split(':')[5] === 'aseq';
    }
    return true;
  })).filter(group => group.length);
  if (retainedFr?.note) commentGroups.push([newAbmlComment('NOTE', retainedFr.note)]);
  return { ...domain, commentGroups };
}

/** Replace the explicit sequence without applying or reverting a controlled edit. */
export function setDomainAseq(molecule: AbmlMolecule, targets: readonly DomainAddress[], sequence: string,
  euByDomain?: ReadonlyMap<number, BackendEuNumbering>, bindings?: ReadonlyMap<number, DomainAnnotationBinding>): { molecule: AbmlMolecule; domainIds: number[] } {
  if (!targets.length) return { molecule, domainIds: [] };
  const value = normalizeDomainAseq(sequence);
  const allocateId = domainIdAllocator(molecule);
  const idCounts = new Map<number, number>();
  for (const { domains } of molecule.chains) for (const { id } of domains) {
    if (id !== undefined) idCounts.set(id, (idCounts.get(id) ?? 0) + 1);
  }
  const records = new Map<number, AbmlSequence[]>();
  for (const record of molecule.sequences) {
    const list = records.get(record.id);
    if (list) list.push(record);
    else records.set(record.id, [record]);
  }
  const updates = new Map<string, AbmlDomain>();
  const edited = new Map<number, AbmlSequence>();
  for (const { address, domain } of addressedDomains(molecule, targets)) {
    if (domain.type === 'C') throw new Error('A chemical crosslinker (C) cannot have an amino acid sequence.');
    if (domain.split !== undefined) throw new Error('Split domains cannot be edited here.');
    const id = domain.id ?? allocateId();
    if (domain.id !== undefined && idCounts.get(id) !== 1) throw new Error(`Domain ID ${id} is shared; resolve the ID before editing its sequence.`);
    const existing = records.get(id) ?? [];
    if (existing.some(record => record.kind === 'DSEQ')) throw new Error(`Remove the conflicting DSEQ(${id}) before editing this domain sequence.`);
    if (existing.length > 1) throw new Error(`Resolve duplicate ASEQ(${id}) records before editing this domain sequence.`);
    const previous = existing[0];
    const before = previous?.value.toUpperCase();
    const updated = before === value ? domain : stripChangedSequenceMetadata(domain, before, value, euByDomain?.get(id), bindings?.get(id));
    let hasLength = false;
    const commentGroups = updated.commentGroups.map(group => group.flatMap(comment => {
      if (comment.key !== 'LENGTH') return [comment];
      if (hasLength) return [];
      hasLength = true;
      return [{ ...comment, value: String(value.length) }];
    })).filter(group => group.length > 0);
    if (domain.type === 'L' && !hasLength) commentGroups.push([newAbmlComment('LENGTH', String(value.length))]);
    updates.set(addressKey(address), { ...updated, id, commentGroups });
    edited.set(id, { kind: 'ASEQ', id, value, span: previous?.span ?? NEW_SPAN });
  }
  const sequences = molecule.sequences.map(record => edited.get(record.id) ?? record);
  for (const [id, record] of edited) if (!records.has(id)) sequences.push(record);
  return { molecule: { ...updateAbmlDomains(molecule, (domain, at) => updates.get(addressKey(at)) ?? domain), sequences }, domainIds: [...edited.keys()] };
}

/** Change the identity of a domain and remove data tied to its previous type. */
export function setAbmlDomainType(molecule: AbmlMolecule, address: DomainAddress, type: AbmlDomainType): AbmlMolecule {
  return changeAbmlDomainType(molecule, address, type, false);
}

function changeAbmlDomainType(molecule: AbmlMolecule, address: DomainAddress, type: AbmlDomainType,
  preserveAseq: boolean): AbmlMolecule {
  const domain = molecule.chains[address.chain]?.domains[address.index];
  if (!domain || domain.type === type) return molecule;
  const id = domain.id;
  const peers = molecule.chains.flatMap(({ domains }) => domains.map(candidate => ({ candidate, hasCH4: domains.some(part => part.type === 'CH4') }))).filter(({ candidate }) =>
    candidate.id !== undefined && candidate.id !== id && (domain.partners.includes(candidate.id) || (id !== undefined && candidate.partners.includes(id))));
  const hasCH4 = type === 'CH4' || molecule.chains[address.chain]!.domains.some(part => part !== domain && part.type === 'CH4');
  for (const { candidate: peer, hasCH4: extendedPeer } of peers) if (id !== undefined) {
    const pair = [type, peer.type].sort().join(':');
    if (!['VH:VL', 'CH1:CL', 'CL:H', 'H:H', 'CH3:CH3', 'CH4:CH4', 'CHS:J', 'CHS:CHS'].includes(pair)
      && !(pair === 'CH2:CH2' && hasCH4 && extendedPeer)) molecule = setAbmlPair(molecule, id, peer.id!, null);
    else if (domain.disulfides[domain.partners.indexOf(peer.id!)] || peer.disulfides[peer.partners.indexOf(id)]) {
      molecule = setAbmlPair(molecule, id, peer.id!, 0);
    }
  }
  const updated = updateAbmlDomainGroup(molecule, address, part => {
    for (const preset of ABML_PRESETS) part = setAbmlPreset(part, preset, false);
    const { specificity, ...rest } = part;
    const keepSpecificity = supportsDomainSpecificity(type) && supportsDomainSpecificity(part.type);
    const commentGroups = part.commentGroups.map(group => group.filter(({ key, value }) => {
      if (key === 'LENGTH') return preserveAseq;
      if (key === 'ANTI') return keepSpecificity;
      if (key !== 'NOTE') return true;
      const note = value.trim();
      if (typeEditPrefixes.some(prefix => note.startsWith(prefix))) return false;
      if (note.startsWith(lightTypeKey)) return type === 'VL' || type === 'CL';
      if (note.startsWith(subclassKey)) return ['CH1', 'H', 'CH2', 'CH3'].includes(type);
      return true;
    })).filter(group => group.length);
    return { ...rest, type, ...(keepSpecificity && specificity ? { specificity } : {}), commentGroups,
      modifiers: part.modifiers.filter(flag => isDomainModifierAllowed(type, flag, hasCH4)) };
  });
  return cleanBondOwnership({ ...updated, sequences: updated.sequences.filter(record => record.id !== id
    || preserveAseq && record.kind === 'ASEQ') });
}

export function reclassifyHeavyVariableDomains(molecule: AbmlMolecule, domainIds: readonly number[],
  targetType: HeavyVariableType): AbmlMolecule {
  const ids = new Set(domainIds);
  for (const [chain, row] of molecule.chains.entries()) for (const [index, domain] of row.domains.entries()) {
    if (domain.id !== undefined && ids.has(domain.id) && (domain.type === 'VH' || domain.type === 'VHH')) {
      molecule = changeAbmlDomainType(molecule, { chain, index }, targetType, true);
    }
  }
  return molecule;
}

export function resolveClassificationReview(molecule: AbmlMolecule, records: readonly DomainAnnotation[],
  group: ClassificationReviewGroup, action: 'keep' | 'switch'): { molecule: AbmlMolecule; domainAnnotations: readonly DomainAnnotation[] } {
  const target = action === 'switch' ? group.alternate : group.current;
  return {
    molecule: target === group.current ? molecule : reclassifyHeavyVariableDomains(molecule, group.domainIds, target),
    domainAnnotations: records.map(record => {
      if (!group.domainIds.includes(record.domain_id)) return record;
      const { classification_review: _, ...resolved } = record;
      // ANARCI uses the same heavy-chain alignment for VH and VHH.
      return { ...resolved, domain_type: target };
    }),
  };
}

export function createAbmlDomain(type: AbmlDomainType): AbmlDomain {
  return { type, modifiers: [], partners: [], disulfides: [], commentGroups: [], span: NEW_SPAN };
}

export function updateAbmlDomains(molecule: AbmlMolecule, update: (domain: AbmlDomain, address: DomainAddress) => AbmlDomain): AbmlMolecule {
  return { ...molecule, chains: molecule.chains.map((chain, c) => ({ ...chain, domains: chain.domains.map((domain, index) => update(domain, { chain: c, index })) })) };
}

export interface SpecificityAntigen {
  readonly specificity: string;
  readonly antigen?: string;
  readonly inferred?: string;
  readonly slot?: number;
}

export function collectSpecificityAntigens(molecule: AbmlMolecule): SpecificityAntigen[] {
  const names = new Map<string, string | undefined>();
  for (const { domains } of molecule.chains) for (const domain of domains) {
    const { specificity } = domain;
    if (!specificity) continue;
    const antigen = domain.commentGroups.flat().find(comment => comment.key === 'ANTI' && comment.value.trim())?.value.trim();
    names.set(specificity, names.get(specificity) ?? antigen);
  }
  const slots = specificitySlots([...names.keys()]);
  return [...names.keys()].sort().map(specificity => {
    const antigen = names.get(specificity);
    const components = [...new Set(specificity)].map(letter => names.get(letter));
    const inferred = !antigen && specificity.length > 1 && components.every(Boolean) ? components.join('/') : undefined;
    const slot = slots.get(specificity);
    return { specificity, ...(antigen ? { antigen } : {}), ...(inferred ? { inferred } : {}), ...(slot !== undefined ? { slot } : {}) };
  });
}

export function setSpecificityAntigen(molecule: AbmlMolecule, specificity: string, antigen: string): AbmlMolecule {
  const value = antigen.trim();
  if (value.includes(']') || value.includes(',')) throw new Error('Antigen names cannot contain ] or ,.');
  if (!specificity) return molecule;
  return updateAbmlDomains(molecule, domain => {
    if (domain.specificity !== specificity) return domain;
    let replaced = false;
    const commentGroups = domain.commentGroups.map(group => group.flatMap(comment => {
      if (comment.key !== 'ANTI') return [comment];
      if (!value || replaced) return [];
      replaced = true;
      return [{ ...comment, value }];
    })).filter(group => group.length > 0);
    if (value && !replaced) commentGroups.push([newAbmlComment('ANTI', value)]);
    return { ...domain, commentGroups };
  });
}

export function numberAbmlForEditing(molecule: AbmlMolecule): AbmlMolecule {
  const assigned = new Set([...molecule.sequences.map(({ id }) => id), ...molecule.chains.flatMap(({ domains }) =>
    domains.flatMap(({ id, partners }) => id === undefined ? partners : [id, ...partners]))]);
  let next = 1;
  return updateAbmlDomains(molecule, (domain) => {
    if (domain.id !== undefined) return domain;
    while (assigned.has(next)) next++;
    return { ...domain, id: next++ };
  });
}

export function appendAbmlMolecule(base: AbmlMolecule, addition: AbmlMolecule): {
  readonly molecule: AbmlMolecule;
  readonly idMap: ReadonlyMap<number, number>;
  readonly firstAdded?: DomainAddress;
} {
  const first = addition.chains.findIndex(({ domains }) => domains.length > 0);
  if (first < 0) return { molecule: base, idMap: new Map() };
  const firstAdded = { chain: base.chains.length + first, index: 0 };
  const idMap = new Map<number, number>();
  const empty = !base.chains.length && !base.sequences.length;
  const allocate = domainIdAllocator(base);
  const remap = (id: number): number => {
    const mapped = idMap.get(id);
    if (mapped !== undefined) return mapped;
    const next = empty ? id : allocate();
    idMap.set(id, next);
    return next;
  };
  for (const chain of addition.chains) for (const { id } of chain.domains) if (id !== undefined) remap(id);
  if (empty) return { molecule: addition, idMap, firstAdded };
  const appended = updateAbmlDomains(addition, domain => ({
    ...domain,
    ...(domain.id === undefined ? {} : { id: remap(domain.id) }),
    partners: domain.partners.map(remap),
    commentGroups: domain.commentGroups.map(group => group.map(comment =>
      comment.key === 'NOTE' ? { ...comment, value: remapBondNote(comment.value, remap) } : comment)),
  }));
  const molecule = {
    chains: [...base.chains, ...appended.chains],
    sequences: [...base.sequences, ...addition.sequences.map(record => ({ ...record, id: remap(record.id) }))],
  };
  return { molecule, idMap, firstAdded };
}

const iggConstantTypes = new Set<AbmlDomainType>(['CH1', 'H', 'CH2', 'CH3']);
const lightTypes = new Set<AbmlDomainType>(['VL', 'CL']);

function inheritedMetadata<T>(domains: readonly AbmlDomain[], types: ReadonlySet<AbmlDomainType>, key: string, read: (domain: AbmlDomain) => T | null): T | null {
  const values = new Set(domains.filter(domain => types.has(domain.type) && hasMetadata(domain, key)).map(read));
  return values.size === 1 ? values.values().next().value ?? null : null;
}

/** Insert at original addresses and report the resulting addresses in target order. */
export function insertAbmlDomains(molecule: AbmlMolecule, targets: readonly DomainAddress[], type: AbmlDomainType, position: DomainInsertPosition): DomainInsertionResult {
  const allocateId = domainIdAllocator(molecule);
  const sequences = [...molecule.sequences];
  const newDomain = (domains: readonly AbmlDomain[]): AbmlDomain & { id: number } => {
    const id = allocateId();
    let domain = createAbmlDomain(type);
    if (type === 'L') {
      domain = { ...domain, commentGroups: [[newAbmlComment('LENGTH', String(DEFAULT_LINKER_SEQUENCE.length))]] };
      sequences.push({ kind: 'ASEQ', id, value: DEFAULT_LINKER_SEQUENCE, span: NEW_SPAN });
    } else if (iggConstantTypes.has(type)) {
      const subclass = inheritedMetadata(domains, iggConstantTypes, subclassKey, getDomainSubclass);
      if (subclass !== null) domain = setDomainSubclass(domain, subclass);
    } else if (lightTypes.has(type)) {
      const lightType = inheritedMetadata(domains, lightTypes, lightTypeKey, getDomainLightType);
      if (lightType !== null) domain = setDomainLightType(domain, lightType);
    }
    return { ...domain, id };
  };
  if (position === 'chain') {
    const chain = molecule.chains.length;
    const created = newDomain([]);
    return { molecule: { ...molecule, chains: [...molecule.chains, { domains: [created], span: NEW_SPAN }], sequences },
      inserted: [{ chain, index: 0, id: created.id }] };
  }
  if (!targets.length) return { molecule, inserted: [] };
  const additions = new Map<string, AbmlDomain & { id: number }>();
  for (const { address } of addressedDomains(molecule, targets)) {
    additions.set(addressKey(address), newDomain(molecule.chains[address.chain]!.domains));
  }
  const resultingAddresses = new Map<number, InsertedDomain>();
  const chains = molecule.chains.map((entry, chain) => {
    const domains: AbmlDomain[] = [];
    for (const [index, domain] of entry.domains.entries()) {
      if (position === 'after') domains.push(domain);
      const added = additions.get(addressKey({ chain, index }));
      if (added) {
        resultingAddresses.set(added.id, { chain, index: domains.length, id: added.id });
        domains.push(added);
      }
      if (position === 'before') domains.push(domain);
    }
    return domains.length === entry.domains.length ? entry : { ...entry, domains };
  });
  return { molecule: { ...molecule, chains, sequences }, inserted: [...additions.values()].map(({ id }) => resultingAddresses.get(id)!) };
}

/** Remove domains at original addresses, cleaning records only for IDs no longer present. */
export function deleteAbmlDomains(molecule: AbmlMolecule, targets: readonly DomainAddress[]): AbmlMolecule {
  if (!targets.length) return molecule;
  const addressed = addressedDomains(molecule, targets);
  const remove = new Set(addressed.map(({ address }) => addressKey(address)));
  const removedIds = new Set(addressed.flatMap(({ domain }) => domain.id === undefined ? [] : [domain.id]));
  const chains = molecule.chains.map((chain, c) => {
    const domains = chain.domains.filter((_, index) => !remove.has(addressKey({ chain: c, index })));
    for (const { id } of domains) if (id !== undefined) removedIds.delete(id);
    return domains.length === chain.domains.length ? chain : { ...chain, domains };
  }).filter(({ domains }) => domains.length > 0);
  const result = { ...molecule, chains };
  if (!removedIds.size) return cleanBondOwnership(result);
  return cleanBondOwnership(updateAbmlDomains({ ...result, sequences: molecule.sequences.filter(({ id }) => !removedIds.has(id)) }, (domain) => {
    if (!domain.partners.some(partner => removedIds.has(partner))) return domain;
    const kept = domain.partners.map((partner, i) => ({ partner, bond: domain.disulfides[i] ?? 0 })).filter(({ partner }) => !removedIds.has(partner));
    return { ...domain, partners: kept.map(({ partner }) => partner), disulfides: domain.disulfides.length ? kept.map(({ bond }) => bond) : [] };
  }));
}

function cleanBondOwnership(molecule: AbmlMolecule): AbmlMolecule {
  const typeById = new Map(molecule.chains.flatMap(({ domains }) => domains.flatMap(domain => domain.id === undefined ? [] : [[domain.id, domain.type] as const])));
  return updateAbmlDomains(molecule, (domain, { chain, index }) => {
    const groups = domain.commentGroups.map(group => group.filter(({ key, value }) => {
      if (key !== 'NOTE') return true;
      const note = value.trim().toLowerCase();
      if (!bondPrefixes.some(prefix => note.startsWith(prefix))) return true;
      const hinge = molecule.chains[chain]!.domains[index + 1];
      const id = note.endsWith('=h') && hinge?.type === 'H' ? hinge.id : domain.id;
      if (id === undefined) return false;
      const counts = declaredDisulfidesForDomain(molecule, id);
      if (note.startsWith('@multiab:referencefabbond=')) return domain.type === 'CH1' && [...counts].some(([peer, count]) => count && typeById.get(peer) === 'CL');
      const peer = Number(note.slice(note.lastIndexOf(note.includes('owned:') ? ':' : '=') + 1));
      return Boolean(counts.get(peer)) && typeById.get(peer) === domain.type;
    })).filter(group => group.length);
    return groups.length === domain.commentGroups.length && groups.every((group, i) => group.length === domain.commentGroups[i]?.length)
      ? domain : { ...domain, commentGroups: groups };
  });
}

export function deleteAbmlDomain(molecule: AbmlMolecule, address: DomainAddress): AbmlMolecule {
  return molecule.chains[address.chain]?.domains[address.index] ? deleteAbmlDomains(molecule, [address]) : molecule;
}

export function duplicateAbmlDomain(molecule: AbmlMolecule, { chain, index }: DomainAddress): AbmlMolecule {
  const target = molecule.chains[chain]?.domains[index];
  if (!target || target.split !== undefined) return molecule;
  const id = domainIdAllocator(molecule)();
  const commentGroups = target.commentGroups.map(group => group.filter(({ key, value }) => key !== 'NOTE'
    || !['@MultiAb:kihDisulfide=owned:', '@MultiAb:referenceFabBond='].some(prefix => value.trim().startsWith(prefix))))
    .filter(group => group.length);
  const copy: AbmlDomain = { ...target, id, partners: [], disulfides: [], commentGroups, span: NEW_SPAN };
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

export function declaredDisulfidesForDomain(molecule: AbmlMolecule, id: number): ReadonlyMap<number, number> {
  const declared = new Map<number, number>();
  for (const { domains } of molecule.chains) for (const domain of domains) {
    for (const [index, partner] of domain.partners.entries()) {
      const peer: number | undefined = domain.id === id ? partner : partner === id ? domain.id : undefined;
      const count = domain.disulfides[index] ?? 0;
      if (peer !== undefined && peer !== id && count > 0) declared.set(peer, Math.max(declared.get(peer) ?? 0, count));
    }
  }
  return declared;
}

const cfaePresets = ABML_PRESETS.filter(({ id }) => id.startsWith('cFAE-'));

export function copyAbmlChain(molecule: AbmlMolecule, chainIndex: number): AbmlMolecule {
  const chain = molecule.chains[chainIndex];
  if (!chain) return molecule;
  const allocateId = domainIdAllocator(molecule);
  const copied = new Map<number, number>();
  for (const { id } of chain.domains) if (id !== undefined && !copied.has(id)) copied.set(id, allocateId());
  const ch2Ids = new Set(chain.domains.flatMap(domain => domain.type === 'CH2' && domain.id !== undefined ? [domain.id] : []));
  const domains = chain.domains.map((domain) => {
    const id = domain.id;
    const partners = domain.partners.flatMap((partner, i) => {
      if (domain.type === 'CH2' && ch2Ids.has(partner)) return [];
      const target = copied.get(partner);
      return target === undefined ? [] : [{ target, value: domain.disulfides[i] ?? 0 }];
    });
    return {
      ...domain, ...(id === undefined ? {} : { id: copied.get(id) ?? id }),
      span: NEW_SPAN,
      commentGroups: domain.commentGroups.map(group => group.filter(({ key, value }) => key !== 'NOTE'
        || !bondPrefixes.some(prefix => value.trim().toLowerCase().startsWith(prefix)))).filter(group => group.length),
      partners: partners.map(({ target }) => target), disulfides: domain.disulfides.length ? partners.map(({ value }) => value) : [],
    };
  });
  const sequences = [...molecule.sequences, ...molecule.sequences.flatMap((sequence) => {
    const id = copied.get(sequence.id);
    return id === undefined ? [] : [{ ...sequence, id, span: NEW_SPAN }];
  })];
  let result: AbmlMolecule = { ...molecule, chains: [...molecule.chains, { ...chain, domains, span: NEW_SPAN }], sequences };
  const asymmetric = chain.domains.some(domain => domain.modifiers.some(flag => ['>', '@', '+', '_'].includes(flag)) ||
    cfaePresets.some(preset => hasAbmlPreset(domain, preset)) ||
    domain.commentGroups.flat().some(({ key, value }) => key === 'NOTE' && /\b(?:S354C|Y349C)\b/.test(value)) ||
    (domain.type === 'CH3' && domain.id !== undefined && molecule.sequences.some(({ kind, id, value }) =>
      kind === 'ASEQ' && id === domain.id && /PQVCT|TLPPC[RQ]/i.test(value))));
  if (asymmetric) return result;
  const otherDomains = molecule.chains.flatMap((entry, index) => index === chainIndex ? [] : entry.domains);
  for (const domain of chain.domains) {
    if (domain.id === undefined || !['H', 'CH3', 'CH4'].includes(domain.type)) continue;
    const id = copied.get(domain.id)!;
    const paired = otherDomains.some(peer => peer.id !== undefined && (domain.type !== 'H' || peer.type === 'H')
      && (domain.partners.includes(peer.id) || peer.partners.includes(domain.id!)));
    if (paired || (domain.type === 'CH3' || domain.type === 'CH4') && domain.partners.length > 0) continue;
    // Copying can suggest a symmetric association, but Cys count alone does not
    // establish hinge connectivity. Only existing intrachain bonds are copied.
    result = setAbmlPair(result, domain.id, id, 0);
  }
  return result;
}

const complementary: Partial<Record<AbmlDomainType, AbmlDomainType>> = { VH: 'VL', VL: 'VH', CH1: 'CL', CL: 'CH1', H: 'H', CH3: 'CH3', CH4: 'CH4' };

export function autoPairAbml(molecule: AbmlMolecule, includeDisulfides = false): AbmlMolecule {
  const paired = new Set(molecule.chains.flatMap(({ domains }) => domains.flatMap(({ partners }) => partners)));
  const domains = molecule.chains.flatMap(({ domains }, chain) => domains.flatMap((domain) =>
    domain.id === undefined || domain.split !== undefined || domain.partners.length > 0 || paired.has(domain.id) ? [] : [{ id: domain.id, domain, chain }]));
  const byId = new Map(domains.map(candidate => [candidate.id, candidate]));
  const potentials = new Map<number, number[]>();
  for (const a of domains) {
    const candidates = domains.filter((b) => a.id !== b.id && b.domain.type === complementary[a.domain.type] &&
      (a.domain.type !== b.domain.type || a.chain !== b.chain) &&
      !hasFvSpecificityMismatch(a.domain, b.domain));
    potentials.set(a.id, candidates.map(({ id }) => id));
  }
  let result = molecule;
  for (const { id, domain, chain } of domains) {
    const peers = potentials.get(id) ?? [];
    const peer = peers[0];
    const reverse = peer === undefined ? undefined : potentials.get(peer);
    if (peers.length === 1 && peer !== undefined && id < peer && reverse?.length === 1 && reverse[0] === id) {
      const other = byId.get(peer)!;
      const heavy = domain.type === 'CH1' ? { id, domain, chain }
        : other.domain.type === 'CH1' ? other : undefined;
      const subclass = (site: AbmlDomain) => getDomainSubclass(site) ?? site.commentGroups.flat().find(({ key, value }) =>
        key === 'NOTE' && /^@MultiAb:subclass=IgG[23]$/i.test(value.trim()))?.value.trim().slice(subclassKey.length);
      const heavySubclass = chain !== other.chain && heavy ? subclass(heavy.domain) : undefined;
      const hingeSubclass = domain.type === 'H' ? subclass(domain) : undefined;
      const hingeCounts: Record<string, number> = { IgG1: 2, 'IgG1(REM)': 2, IgG2: 4, IgG3: 11, IgG4: 2 };
      const count = !includeDisulfides ? 0 : hingeSubclass && hingeSubclass === subclass(other.domain) ? hingeCounts[hingeSubclass] ?? 0
        : heavySubclass && ['IgG2', 'IgG3', 'IgG4'].includes(heavySubclass) ? 1 : 0;
      result = setAbmlPair(result, id, peer, count);
      if (includeDisulfides && heavy && (heavySubclass === 'IgG1' || heavySubclass === 'IgG1(REM)')) {
        const chainDomains = molecule.chains[heavy.chain]!.domains;
        const hinge = chainDomains[chainDomains.indexOf(heavy.domain) + 1];
        if (hinge?.type === 'H' && hinge.id !== undefined) {
          const explicit = molecule.sequences.find(seq => seq.id === hinge.id && seq.kind === 'ASEQ');
          if (explicit && !/^EPKSC/i.test(explicit.value)) continue;
          result = setAbmlPair(result, hinge.id, heavy.id === id ? peer : id, 1);
        }
      }
    }
  }
  return result;
}

/** Update a declared domain length together with its edited ASEQ. */
export function adjustAbmlLength(d:AbmlDomain,oldSize:number,newSize:number):AbmlDomain {
  const lengths=d.commentGroups.flat().filter(c=>c.key==='LENGTH');
  if(lengths.length===0) return d;
  if(lengths.length!==1 || !/^\d+$/.test(lengths[0]!.value.trim()) || Number(lengths[0]!.value)!==oldSize) throw Error('Resolve conflicting LENGTH before editing this domain');
  return {...d,commentGroups:d.commentGroups.map(g=>g.map(c=>c.key==='LENGTH'?{...c,value:String(newSize)}:c))};
}
