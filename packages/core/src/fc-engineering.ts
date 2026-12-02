import { numberAbmlForEditing, setAbmlPair, updateAbmlDomains } from './abml-edit.js';
import type { DomainAddress } from './abml-edit.js';
import type { AbmlDomain, AbmlMolecule } from './abml-model.js';
import { ABML_PRESETS, hasAbmlPreset, setAbmlPreset } from './abml-presets.js';
import { normalizeAseq } from './domain-annotations.js';
import type { BackendEuNumbering } from './domain-annotations.js';
import { applyFcPreset, fcPresetCategory, fcPresetSupportedSubclasses, hasFcPresetEdit, hasImportedFcPreset,
  inferredDomainSubclass, reviewFcSubclass } from './fc-sequence.js';
import { MUTATION_CATEGORIES } from './mutation-categories.js';
import type { MutationCategory } from './mutation-categories.js';
import { HUMAN_SUBCLASSES } from './sequence-references.js';
import type { HumanSubclass } from './sequence-references.js';

export interface FcMutationEntry {
  readonly id: string;
  readonly name: string;
  readonly domain: 'H' | 'CH2' | 'CH3';
  readonly presets: readonly [string, string?];
  readonly domainLabel?: string;
  readonly parts?: readonly { readonly domain: FcMutationEntry['domain']; readonly preset: string }[];
  readonly annotationOnly?: true;
  readonly supportedSubclasses?: readonly HumanSubclass[];
}

export interface FcMutationGroup {
  readonly id: MutationCategory | 'crossmab';
  readonly name: string;
  readonly entries: readonly FcMutationEntry[];
}

function symmetric(id: string, domain: FcMutationEntry['domain']): FcMutationEntry {
  const supportedSubclasses = fcPresetSupportedSubclasses(id);
  return { id, name: id, domain, presets: [id], ...(supportedSubclasses.length < HUMAN_SUBCLASSES.length ? { supportedSubclasses } : {}) };
}

const legacyCharge: FcMutationEntry = { id: 'Charge pair', name: 'Charge pair (legacy annotation)', domain: 'CH3',
  presets: ['charge-positive', 'charge-negative'], annotationOnly: true };

const entries: readonly FcMutationEntry[] = [
  symmetric('S228P', 'H'),
  { id: 'KiH disulfide', name: 'KiH disulfide', domain: 'CH3', presets: ['KIH-S354C', 'KIH-Y349C'] },
  symmetric('YTE', 'CH2'), symmetric('LS', 'CH3'),
  ...['LALA', 'LALAPG', 'P329G', 'FALA', 'N297A', 'N297Q', 'N297G'].map(id => symmetric(id, 'CH2')),
  { id: 'KiH', name: 'KiH', domain: 'CH3', presets: ['KIH-knob', 'KIH-hole'] },
  { id: 'Charge pair (DD–KK)', name: 'Charge pair (DD–KK)', domain: 'CH3', presets: ['DDKK-pos', 'DDKK-neg'] },
  { id: 'Charge pair (ART-Ig)', name: 'Charge pair (ART-Ig)', domain: 'CH3', presets: ['ARTIG-pos', 'ARTIG-neg'] },
  { id: 'IHH-AAA', name: 'IHH-AAA', domain: 'CH2', domainLabel: 'CH2 + CH3', presets: ['IHH-AAA-CH2'],
    parts: [{ domain: 'CH2', preset: 'IHH-AAA-CH2' }, { domain: 'CH3', preset: 'IHH-AAA-CH3' }] },
  symmetric('RF', 'CH3'), symmetric('K447del', 'CH3'),
];

export const FC_MUTATION_GROUPS: readonly FcMutationGroup[] = MUTATION_CATEGORIES.flatMap<FcMutationGroup>(category => {
  if (category.id === 'fr') return [];
  const group = { id: category.id, name: category.label, entries: entries.filter(entry => fcPresetCategory(entry.presets[0]) === category.id) };
  return category.id === 'other' ? [{ id: 'crossmab', name: 'CrossMab', entries: [] }, group] : [group];
});

export interface FcUnit {
  readonly chains: readonly [number, number?];
}

export interface AppliedDomainMutation {
  readonly entry: FcMutationEntry;
  readonly local: string | undefined;
  readonly partner: string | undefined;
  readonly localState: FcPresetState | undefined;
  readonly partnerState: FcPresetState | undefined;
  readonly hasPartner: boolean;
  readonly canSwap: boolean;
  readonly removeReason?: string;
  readonly removePairReason?: string;
  readonly swapReason?: string;
  readonly canRemoveChain?: boolean;
  readonly chainImported?: boolean;
  readonly pairImported?: boolean;
  readonly removeChainReason?: string;
}

type FcPresetState = 'sequence' | 'annotation' | 'imported';

export interface FcMutationAction {
  readonly state: 'none' | 'partial' | 'all';
  readonly imported: boolean;
  readonly molecule?: AbmlMolecule;
  readonly reason?: string;
  readonly revertMolecule?: AbmlMolecule;
  readonly revertReason?: string;
  readonly overrideNote?: string;
  readonly standaloneChains: readonly number[];
}

type EuByDomain = ReadonlyMap<number, BackendEuNumbering>;
type Target = { address: DomainAddress; domain: AbmlDomain };

function linked(a: AbmlDomain, b: AbmlDomain): boolean {
  return (b.id !== undefined && a.partners.includes(b.id)) || (a.id !== undefined && b.partners.includes(a.id));
}

export function findFcUnits(molecule: AbmlMolecule): FcUnit[] {
  const chains = molecule.chains.flatMap(({ domains }, chain) => domains.some(d => d.split === undefined
    && (d.type === 'CH2' || d.type === 'CH3')) ? [chain] : []);
  const units: FcUnit[] = [];
  const paired = new Set<number>();
  for (const [index, a] of chains.entries()) {
    for (const b of chains.slice(index + 1)) {
      if (!molecule.chains[a]!.domains.some(left => left.split === undefined && ['H', 'CH2', 'CH3'].includes(left.type)
        && molecule.chains[b]!.domains.some(right => right.split === undefined && left.type === right.type && linked(left, right)))) continue;
      units.push({ chains: [a, b] });
      paired.add(a);
      paired.add(b);
    }
    if (!paired.has(a)) units.push({ chains: [a] });
  }
  return units;
}

export function fcReferenceSubclass(molecule: AbmlMolecule, chains: readonly number[], euByDomain?: EuByDomain): HumanSubclass | 'mixed' | null {
  const subclasses = new Set(chains.flatMap(index => (molecule.chains[index]?.domains ?? [])
    .filter(d => d.split === undefined && ['CH1', 'H', 'CH2', 'CH3'].includes(d.type))
    .map(d => inferredDomainSubclass(d, euByDomain)).filter(sc => sc !== null)));
  return subclasses.size > 1 ? 'mixed' : [...subclasses][0] ?? null;
}

export function reviewFcSubclassBatch(molecule: AbmlMolecule, chains: readonly number[], subclass: HumanSubclass | null,
  euByDomain?: EuByDomain): { molecule: AbmlMolecule; conflicts: readonly string[] } {
  const conflicts: string[] = [];
  for (const chain of new Set(chains)) {
    const review = reviewFcSubclass(molecule, chain, subclass, euByDomain);
    molecule = review.molecule;
    conflicts.push(...review.conflicts.map(conflict => `Chain ${chain + 1} · ${conflict}`));
  }
  return { molecule, conflicts };
}

function targetAt(molecule: AbmlMolecule, address: DomainAddress): Target | undefined {
  const domain = molecule.chains[address.chain]?.domains[address.index];
  return domain && domain.split === undefined ? { domain, address } : undefined;
}

function targetsOn(molecule: AbmlMolecule, chain: number, kind: FcMutationEntry['domain']): Target[] {
  return molecule.chains[chain]!.domains.flatMap((domain, index) => domain.type === kind && domain.split === undefined
    ? [{ domain, address: { chain, index } }] : []);
}

function planTargets(molecule: AbmlMolecule, unit: FcUnit, kind: FcMutationEntry['domain'], terminal: boolean, selection?: DomainAddress): Target[] {
  const chains = unit.chains.filter((chain): chain is number => chain !== undefined);
  const selected = selection && targetAt(molecule, selection);
  const explicit = selected?.domain.type === kind ? selected : undefined;
  return chains.map(chain => {
    let candidates = targetsOn(molecule, chain, kind);
    if (explicit && chain === explicit.address.chain) return explicit;
    if (explicit) {
      const partners = candidates.filter(({ domain }) => linked(explicit.domain, domain));
      if (partners.length) candidates = partners;
    }
    if (terminal && candidates.length > 1) {
      candidates = candidates.filter(({ address }) => address.index === molecule.chains[chain]!.domains.length - 1);
    }
    if (candidates.length === 1) return candidates[0]!;
    throw Error(candidates.length ? `Select a specific ${kind} on chain ${chain + 1} to resolve multiple targets.`
      : `Chain ${chain + 1} has no eligible ${kind} target.`);
  });
}

type GetState = (target: Target, id: string) => FcPresetState | undefined;

function getPresetState(molecule: AbmlMolecule, euByDomain?: EuByDomain): GetState {
  return ({ domain, address: { chain, index } }, id) => {
    if (hasFcPresetEdit(domain, id)) return 'sequence';
    if (domain.id !== undefined && hasImportedFcPreset(molecule, chain, index, id, euByDomain?.get(domain.id))) return 'imported';
    const preset = ABML_PRESETS.find(item => item.id === id)!;
    return hasAbmlPreset(domain, preset) ? 'annotation' : undefined;
  };
}

function appliedPreset(target: Target, entry: FcMutationEntry, state: GetState): string | undefined {
  const ids = entry.parts ? entry.parts.filter(part => part.domain === target.domain.type).map(part => part.preset) : entry.presets;
  // Proven residue state wins if a legacy annotation advertises a different role.
  return ids.find(id => id !== undefined && ['sequence', 'imported'].includes(state(target, id) ?? ''))
    ?? ids.find(id => id !== undefined && state(target, id));
}

function setPreset(molecule: AbmlMolecule, { address: { chain, index }, domain }: Target, id: string,
  enabled: boolean, layer: FcPresetState, euByDomain?: EuByDomain, replaceImportedId?: string, onOverride?: (notes: readonly string[]) => void): AbmlMolecule {
  if (layer !== 'annotation') {
    return applyFcPreset(molecule, chain, index, id, enabled, domain.id === undefined ? undefined : euByDomain?.get(domain.id), replaceImportedId, onOverride);
  }
  const preset = ABML_PRESETS.find(item => item.id === id)!;
  return updateAbmlDomains(molecule, (current, address) => address.chain === chain && address.index === index
    ? setAbmlPreset(current, preset, enabled) : current);
}

function holeSide(targets: readonly Target[], state: GetState): number {
  const roles = targets.map(target => appliedPreset(target, entries.find(entry => entry.id === 'KiH')!, state));
  if (roles[0] && roles[0] === roles[1]) throw Error('KiH has the same role on both chains. Remove one role to resolve the pair.');
  const hole = roles.indexOf('KIH-hole');
  if (hole >= 0) return hole;
  const knob = roles.indexOf('KIH-knob');
  return knob < 0 ? -1 : 1 - knob;
}

function assignments(targets: readonly Target[], entry: FcMutationEntry, state: GetState, selection?: DomainAddress): [Target, string][] {
  const [primary, secondary] = entry.presets;
  if (targets.length === 1) {
    const target = targets[0]!;
    return [[target, appliedPreset(target, entry, state) ?? primary]];
  }
  const selected = targets.findIndex(({ address }) => address.chain === selection?.chain);
  const first = selected < 0 ? 0 : selected;
  const existing = targets.map(target => appliedPreset(target, entry, state));
  const hole = !existing.some(Boolean) && (entry.id === 'RF' || entry.id === 'KiH disulfide') ? holeSide(targets, state) : -1;
  if (entry.id === 'RF') {
    const sides = targets.filter((_, index) => existing[index]);
    return (sides.length ? sides : [targets[hole < 0 ? first : hole]!]).map(target => [target, primary]);
  }
  if (!secondary) return targets.map(target => [target, primary]);
  if (existing[0] && existing[0] === existing[1]) throw Error(`${entry.name} has the same role on both chains. Remove one role to resolve the pair.`);
  const primarySide = existing.includes(primary) ? existing.indexOf(primary)
    : existing.includes(secondary) ? 1 - existing.indexOf(secondary) : hole >= 0 ? 1 - hole : first;
  return targets.map((target, index) => [target, index === primarySide ? primary : secondary]);
}

export function planFcMutationAction(molecule: AbmlMolecule, mutationId: string, selection?: DomainAddress,
  euByDomain?: EuByDomain): FcMutationAction {
  const entry = entries.find(item => item.id === mutationId);
  const all = findFcUnits(molecule);
  const selected = all.filter(unit => unit.chains.includes(selection?.chain));
  const units = selected.length ? selected : all;
  const standaloneChains = units.flatMap(({ chains: [a, b] }) => b === undefined ? [a] : []);
  let state: FcMutationAction['state'] = 'none';
  let imported = false;
  let revert: Pick<FcMutationAction, 'revertMolecule' | 'revertReason'> = {};
  const stateOf = getPresetState(molecule, euByDomain);
  try {
    if (!entry) throw Error('Unknown Fc mutation.');
    if (!units.length) throw Error('No Fc chains on the canvas.');
    const chains = units.flatMap(({ chains: [a, b] }) => b === undefined ? [a] : [a, b]);
    if (new Set(chains).size !== chains.length) throw Error('An Fc chain has multiple partners. Resolve the Fc pairing before applying a group edit.');
    const layer = entry.annotationOnly ? 'annotation' : 'sequence';
    const scope = selected.length ? selection : undefined;
    const pairs: Target[][] = [];
    const edits: [Target, string][] = units.flatMap(unit => {
      if (entry.parts) return entry.parts.flatMap(({ domain, preset }) =>
        planTargets(molecule, unit, domain, false, scope).map((target): [Target, string] => [target, preset]));
      const targets = planTargets(molecule, unit, entry.domain, entry.id === 'K447del', scope);
      if (entry.id === 'KiH disulfide') pairs.push(targets);
      return assignments(targets, entry, stateOf, scope);
    });
    const active = edits.filter(([target, id]) => {
      const found = stateOf(target, id);
      return found === layer || found === 'imported' && layer === 'sequence';
    });
    state = active.length === edits.length ? 'all' : active.length ? 'partial' : 'none';
    imported = active.some(([target, id]) => stateOf(target, id) === 'imported');
    const overrideNotes: string[] = [];
    const stage = (targets: readonly [Target, string][], enabled: boolean) => {
      let result = molecule;
      for (const [target, id] of targets) {
        try {
          result = setPreset(result, target, id, enabled, layer, euByDomain, undefined, notes => {
            overrideNotes.push(`Chain ${target.address.chain + 1} · ${notes.join(', ')}`);
          });
        } catch (error) {
          throw Error(`Chain ${target.address.chain + 1} · ${errorMessage(error)}`);
        }
      }
      return syncKiHDisulfideBond(molecule, result, pairs, euByDomain);
    };
    if (state === 'partial' && imported) {
      try { revert = { revertMolecule: stage(active, false) }; }
      catch (error) { revert = { revertReason: errorMessage(error) }; }
    }
    if (!entry.annotationOnly && !selected.length && (state !== 'all' || !imported)) {
      const subclass = fcReferenceSubclass(molecule, chains, euByDomain);
      if (!subclass || subclass === 'mixed') throw Error('Choose a common reference subclass for all Fc chains.');
    }
    const result = state === 'all' ? stage(active, false) : stage(edits.filter(edit => !active.includes(edit)), true);
    return { state, imported, molecule: result, ...revert, standaloneChains,
      ...(overrideNotes.length ? { overrideNote: `Overrides existing residues: ${overrideNotes.join('; ')}.` } : {}) };
  } catch (error) {
    return { state, imported, reason: errorMessage(error), ...revert, standaloneChains };
  }
}

function partnerTarget(molecule: AbmlMolecule, local: Target, kind: FcMutationEntry['domain']): Target | undefined {
  const units = findFcUnits(molecule).filter(unit => unit.chains.includes(local.address.chain));
  const partners = units.flatMap(unit => unit.chains.flatMap(chain => chain === undefined || chain === local.address.chain
    ? [] : targetsOn(molecule, chain, kind)));
  const explicit = partners.filter(({ domain }) => linked(local.domain, domain));
  const candidates = explicit.length ? explicit : partners;
  return candidates.length === 1 ? candidates[0] : undefined;
}

const kihDisulfideIds = ['KIH-S354C', 'KIH-Y349C'] as const;

/** Imported coordinates are bound to the input, not the edited sequence. Check
 * that a previously verified Cys still survives at its substitution-only offset. */
function syncKiHDisulfideBond(before: AbmlMolecule, after: AbmlMolecule, pairs: readonly (readonly Target[])[], euByDomain?: EuByDomain): AbmlMolecule {
  if (!pairs.length || before === after) return after;
  const state = getPresetState(before, euByDomain);
  for (const [left, right] of pairs) {
    if (!left || !right) continue;
    const role = (target: Target, current: AbmlMolecule) => kihDisulfideIds.find((id, index) => {
      const domain = targetAt(current, target.address)?.domain;
      if (!domain) return false;
      const domainId = target.domain.id;
      if (hasFcPresetEdit(domain, id)) {
        if (domain !== target.domain) return true; // This transaction applied the mark using verified inputs.
        try { return setPreset(before, target, id, true, 'sequence', euByDomain) === before; }
        catch { return false; }
      }
      if (domainId === undefined || state(target, id) !== 'imported') return false;
      const euSite = euByDomain?.get(domainId)?.residues.find(site => site.eu === (index === 0 ? 354 : 349));
      const seq = current.sequences.find(record => record.kind === 'ASEQ' && record.id === domainId)?.value;
      return !!euSite && !!seq && normalizeAseq(seq)?.[euSite.domain_position - 1] === 'C';
    });
    const complements = (molecule: AbmlMolecule) => {
      const a = role(left, molecule), b = role(right, molecule);
      return !!a && !!b && a !== b;
    };
    const wasPaired = complements(before), isPaired = complements(after);
    if (!wasPaired && !isPaired) continue;
    let a = targetAt(after, left.address)!.domain, b = targetAt(after, right.address)!.domain;
    const count = Math.max(a.disulfides[a.partners.indexOf(b.id ?? 0)] ?? 0, b.disulfides[b.partners.indexOf(a.id ?? 0)] ?? 0);
    const next = isPaired && count === 0 ? 1 : wasPaired && !isPaired && count > 0 ? count - 1 : count;
    if (next === count) continue;
    // Fc units may be paired at the hinge even if the CH3 domains do not have IDs yet.
    if (a.id === undefined || b.id === undefined) {
      after = numberAbmlForEditing(after);
      a = targetAt(after, left.address)!.domain;
      b = targetAt(after, right.address)!.domain;
    }
    after = setAbmlPair(after, a.id!, b.id!, next);
  }
  return after;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function disabledReason(action: () => AbmlMolecule): string | undefined {
  try { action(); }
  catch (error) { return errorMessage(error); }
  return undefined;
}

function matchesDomain(entry: FcMutationEntry, target: Target): boolean {
  return entry.parts ? entry.parts.some(part => part.domain === target.domain.type) : target.domain.type === entry.domain;
}

function chainParts(molecule: AbmlMolecule, target: Target, entry: FcMutationEntry): Target[] {
  if (!entry.parts) return [target];
  return planTargetsForParts(molecule, { chains: [target.address.chain] }, entry, target.address);
}

function planTargetsForParts(molecule: AbmlMolecule, unit: FcUnit, entry: FcMutationEntry, selection: DomainAddress): Target[] {
  return entry.parts!.flatMap(({ domain }) => planTargets(molecule, unit, domain, false, selection));
}

export function listDomainFcMutations(molecule: AbmlMolecule, address: DomainAddress, euByDomain?: EuByDomain): AppliedDomainMutation[] {
  const target = targetAt(molecule, address);
  if (!target) return [];
  const state = getPresetState(molecule, euByDomain);
  return [...entries, legacyCharge].filter(entry => matchesDomain(entry, target)).flatMap(entry => {
    const kind = target.domain.type as FcMutationEntry['domain'];
    const other = partnerTarget(molecule, target, kind);
    const local = appliedPreset(target, entry, state);
    const partner = other && appliedPreset(other, entry, state);
    const extra = (site: Target | undefined) => entry.parts?.flatMap(({ domain }) => site && domain !== kind
      ? targetsOn(molecule, site.address.chain, domain) : []) ?? [];
    const extraState = (site: Target) => {
      const id = appliedPreset(site, entry, state);
      return id ? state(site, id) : undefined;
    };
    const localExtra = extra(target).map(extraState).filter(Boolean);
    const partnerExtra = extra(other).map(extraState).filter(Boolean);
    if (!local && !partner && !localExtra.length && !partnerExtra.length) return [];
    const localState = local ? state(target, local) : undefined;
    const partnerState = other && partner ? state(other, partner) : undefined;
    const canRemoveChain = !!entry.parts && !!(local || localExtra.length);
    const chainImported = localState === 'imported' || localExtra.includes('imported');
    const pairImported = chainImported || partnerState === 'imported' || partnerExtra.includes('imported');
    const mutation: AppliedDomainMutation = { entry, local, partner, hasPartner: Boolean(other), localState, partnerState,
      canRemoveChain, chainImported, pairImported,
      canSwap: Boolean(other && !entry.annotationOnly && (entry.presets[1] || entry.id === 'RF') && local !== partner) };
    const removeReason = local ? disabledReason(() => removeDomainFcMutation(molecule, address, mutation, 'single', euByDomain)) : undefined;
    const removePairReason = other ? disabledReason(() => removeDomainFcMutation(molecule, address, mutation, 'pair', euByDomain)) : undefined;
    const removeChainReason = canRemoveChain ? disabledReason(() => removeDomainFcMutation(molecule, address, mutation, 'chain', euByDomain)) : undefined;
    const swapReason = mutation.canSwap ? disabledReason(() => swapDomainFcMutation(molecule, address, mutation, euByDomain)) : undefined;
    return [{ ...mutation, ...(removeReason ? { removeReason } : {}), ...(removePairReason ? { removePairReason } : {}),
      ...(removeChainReason ? { removeChainReason } : {}), ...(swapReason ? { swapReason } : {}) }];
  });
}

function requireCurrentImport(state: FcPresetState | undefined, previous: FcPresetState | undefined) {
  if (previous === 'imported' && state !== 'imported') {
    throw Error('Verified backend EU numbering must confirm this imported residue edit on the current ASEQ.');
  }
}

function requireVerifiedRole(molecule: AbmlMolecule, target: Target, entry: FcMutationEntry, state: FcPresetState) {
  if (state === 'annotation' && !entry.annotationOnly
    && molecule.sequences.some(record => record.id === target.domain.id && record.kind === 'ASEQ')) {
    throw Error('Verified backend EU numbering must confirm this residue edit on the supplied ASEQ.');
  }
}

export function removeDomainFcMutation(molecule: AbmlMolecule, address: DomainAddress, mutation: AppliedDomainMutation,
  mode: 'single' | 'chain' | 'pair', euByDomain?: EuByDomain): AbmlMolecule {
  const { entry } = mutation;
  const local = targetAt(molecule, address);
  if (!local || !matchesDomain(entry, local)) throw Error('The selected Fc domain is unavailable.');
  const kind = local.domain.type as FcMutationEntry['domain'];
  const partner = mode === 'pair' || entry.id === 'KiH disulfide' ? partnerTarget(molecule, local, kind) : undefined;
  if (mode === 'pair' && !partner) throw Error('A unique partner domain is required.');
  const targets = mode === 'single' ? [local] : mode === 'pair'
    ? planTargetsForPartsOrPair(molecule, local, partner!, entry) : chainParts(molecule, local, entry);
  const state = getPresetState(molecule, euByDomain);
  let next = molecule;
  for (const target of targets) {
    const id = appliedPreset(target, entry, state);
    const layer = id ? state(target, id) : undefined;
    if (target.domain === local.domain) requireCurrentImport(layer, mutation.localState);
    if (target.domain === partner?.domain) requireCurrentImport(layer, mutation.partnerState);
    if (id && layer) {
      requireVerifiedRole(molecule, target, entry, layer);
      next = setPreset(next, target, id, false, layer, euByDomain);
    }
  }
  return entry.id === 'KiH disulfide' && partner ? syncKiHDisulfideBond(molecule, next, [[local, partner]], euByDomain) : next;
}

function planTargetsForPartsOrPair(molecule: AbmlMolecule, local: Target, partner: Target, entry: FcMutationEntry): Target[] {
  return entry.parts ? planTargetsForParts(molecule, { chains: [local.address.chain, partner.address.chain] }, entry, local.address) : [local, partner];
}

export function swapDomainFcMutation(molecule: AbmlMolecule, address: DomainAddress, mutation: AppliedDomainMutation,
  euByDomain?: EuByDomain): AbmlMolecule {
  const { entry } = mutation;
  const local = targetAt(molecule, address);
  if (!local || local.domain.type !== entry.domain) throw Error('The selected Fc domain is unavailable.');
  const partner = partnerTarget(molecule, local, entry.domain);
  if (!partner || entry.annotationOnly || !(entry.presets[1] || entry.id === 'RF')) throw Error('This mutation requires a unique partner to swap.');
  const state = getPresetState(molecule, euByDomain);
  const localId = appliedPreset(local, entry, state);
  const partnerId = appliedPreset(partner, entry, state);
  requireCurrentImport(localId ? state(local, localId) : undefined, mutation.localState);
  requireCurrentImport(partnerId ? state(partner, partnerId) : undefined, mutation.partnerState);
  if (localId === partnerId) return molecule;
  const before = molecule;
  const roles: [Target, string | undefined, string | undefined, Target][] = [
    [local, localId, partnerId, partner], [partner, partnerId, localId, local],
  ];
  for (const [target, oldId, newId, source] of roles) {
    const oldLayer = oldId && state(target, oldId);
    const newLayer = newId && state(source, newId);
    if (oldLayer) requireVerifiedRole(molecule, target, entry, oldLayer);
    const replaceResidues = oldLayer && oldLayer !== 'annotation' && newLayer && newLayer !== 'annotation';
    // Replace competing roles in one transaction; each EU map binds the original ASEQ only.
    if (oldId && oldLayer && !replaceResidues) molecule = setPreset(molecule, target, oldId, false, oldLayer, euByDomain);
    if (newId && newLayer) molecule = setPreset(molecule, target, newId, true, newLayer, euByDomain,
      replaceResidues && oldLayer === 'imported' ? oldId : undefined);
  }
  return entry.id === 'KiH disulfide' ? syncKiHDisulfideBond(before, molecule, [[local, partner]], euByDomain) : molecule;
}
