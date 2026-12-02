import { updateAbmlDomains } from './abml-edit.js';
import type { DomainAddress } from './abml-edit.js';
import type { AbmlDomain, AbmlMolecule } from './abml-model.js';
import { ABML_PRESETS, hasAbmlPreset, setAbmlPreset } from './abml-presets.js';
import type { BackendEuNumbering } from './domain-annotations.js';
import { applyFcPreset, hasFcPresetEdit, reviewFcSubclass } from './fc-sequence.js';
import { getDomainSubclass } from './sequence-metadata.js';
import type { HumanSubclass } from './sequence-references.js';

export interface FcMutationEntry {
  readonly id: string;
  readonly name: string;
  readonly domain: 'H' | 'CH2' | 'CH3';
  readonly presets: readonly [string, string?];
  readonly annotationOnly?: true;
}

export interface FcMutationGroup {
  readonly name: string;
  readonly entries: readonly FcMutationEntry[];
}

function symmetric(id: string, domain: FcMutationEntry['domain'], name = id): FcMutationEntry {
  return { id, name, domain, presets: [id] };
}

export const FC_MUTATION_GROUPS: readonly FcMutationGroup[] = [
  { name: 'Disulfide', entries: [symmetric('S228P', 'H')] },
  { name: 'FcRn', entries: [symmetric('YTE', 'CH2'), symmetric('LS', 'CH3')] },
  { name: 'Effector function', entries: ['LALA', 'LALAPG', 'P329G', 'FALA', 'N297A', 'N297Q', 'N297G'].map(id => symmetric(id, 'CH2')) },
  { name: 'KiH / Heterodimerization', entries: [
    { id: 'KiH', name: 'KiH', domain: 'CH3', presets: ['KIH-knob', 'KIH-hole'] },
    { id: 'KiH disulfide', name: 'KiH disulfide', domain: 'CH3', presets: ['KIH-S354C', 'KIH-Y349C'] },
    { id: 'Charge pair', name: 'Charge pair', domain: 'CH3', presets: ['charge-positive', 'charge-negative'], annotationOnly: true },
  ] },
  { name: 'CrossMab', entries: [] },
  { name: 'Others', entries: [symmetric('RF', 'CH3'), symmetric('K447del', 'CH3')] },
];
const entries = FC_MUTATION_GROUPS.flatMap(group => group.entries);

export interface FcUnit {
  readonly chains: readonly [number, number?];
}

export interface AppliedDomainMutation {
  readonly entry: FcMutationEntry;
  readonly local: string | undefined;
  readonly partner: string | undefined;
  readonly hasPartner: boolean;
  readonly canSwap: boolean;
}

export interface FcMutationAction {
  readonly state: 'none' | 'partial' | 'all';
  readonly molecule?: AbmlMolecule;
  readonly reason?: string;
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

export function fcReferenceSubclass(molecule: AbmlMolecule, chains: readonly number[]): HumanSubclass | 'mixed' | null {
  const subclasses = new Set(chains.flatMap(index => (molecule.chains[index]?.domains ?? [])
    .filter(d => ['CH1', 'H', 'CH2', 'CH3'].includes(d.type)).map(getDomainSubclass)));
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

function planTargets(molecule: AbmlMolecule, unit: FcUnit, entry: FcMutationEntry, selection?: DomainAddress): Target[] {
  const chains = unit.chains.filter((chain): chain is number => chain !== undefined);
  const selected = selection && targetAt(molecule, selection);
  const explicit = selected?.domain.type === entry.domain ? selected : undefined;
  return chains.map(chain => {
    let candidates = targetsOn(molecule, chain, entry.domain);
    if (explicit && chain === explicit.address.chain) return explicit;
    if (explicit) {
      const partners = candidates.filter(({ domain }) => linked(explicit.domain, domain));
      if (partners.length) candidates = partners;
    }
    if (entry.id === 'K447del' && candidates.length > 1) {
      candidates = candidates.filter(({ address }) => address.index === molecule.chains[chain]!.domains.length - 1);
    }
    if (candidates.length === 1) return candidates[0]!;
    throw Error(candidates.length ? `Select a specific ${entry.domain} on chain ${chain + 1} to resolve multiple targets.`
      : `Chain ${chain + 1} has no eligible ${entry.domain} target.`);
  });
}

function presetState(domain: AbmlDomain, id: string): 'sequence' | 'annotation' | undefined {
  const preset = ABML_PRESETS.find(item => item.id === id)!;
  if (hasFcPresetEdit(domain, id)) return 'sequence';
  return hasAbmlPreset(domain, preset) ? 'annotation' : undefined;
}

function appliedPreset(domain: AbmlDomain, entry: FcMutationEntry): string | undefined {
  return entry.presets.find(id => id !== undefined && presetState(domain, id));
}

function setPreset(molecule: AbmlMolecule, { address: { chain, index }, domain }: Target, id: string,
  enabled: boolean, layer: 'sequence' | 'annotation', euByDomain?: EuByDomain): AbmlMolecule {
  if (layer === 'sequence') {
    return applyFcPreset(molecule, chain, index, id, enabled, domain.id === undefined ? undefined : euByDomain?.get(domain.id));
  }
  const preset = ABML_PRESETS.find(item => item.id === id)!;
  return updateAbmlDomains(molecule, (current, address) => address.chain === chain && address.index === index
    ? setAbmlPreset(current, preset, enabled) : current);
}

function holeSide(targets: readonly Target[]): number {
  const hole = targets.findIndex(({ domain }) => presetState(domain, 'KIH-hole'));
  if (hole >= 0) return hole;
  const knob = targets.findIndex(({ domain }) => presetState(domain, 'KIH-knob'));
  return knob < 0 ? -1 : 1 - knob;
}

function assignments(targets: readonly Target[], entry: FcMutationEntry, selection?: DomainAddress): [Target, string][] {
  const [primary, secondary] = entry.presets;
  if (targets.length === 1) {
    const target = targets[0]!;
    return [[target, appliedPreset(target.domain, entry) ?? primary]];
  }
  const selected = targets.findIndex(({ address }) => address.chain === selection?.chain);
  const first = selected < 0 ? 0 : selected;
  const hole = entry.id === 'RF' || entry.id === 'KiH disulfide' ? holeSide(targets) : -1;
  const existing = targets.map(({ domain }) => appliedPreset(domain, entry));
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
  try {
    if (!entry) throw Error('Unknown Fc mutation.');
    if (!units.length) throw Error('No Fc chains on the canvas.');
    const chains = units.flatMap(({ chains: [a, b] }) => b === undefined ? [a] : [a, b]);
    if (new Set(chains).size !== chains.length) throw Error('An Fc chain has multiple partners. Resolve the Fc pairing before applying a group edit.');
    const layer = entry.annotationOnly ? 'annotation' : 'sequence';
    const edits = units.flatMap(unit => assignments(planTargets(molecule, unit, entry, selected.length ? selection : undefined), entry, selection));
    const active = edits.filter(([{ domain }, id]) => presetState(domain, id) === layer);
    state = active.length === edits.length ? 'all' : active.length ? 'partial' : 'none';
    if (!entry.annotationOnly && !selected.length) {
      const subclass = fcReferenceSubclass(molecule, chains);
      if (!subclass || subclass === 'mixed') throw Error('Choose a common reference subclass for all Fc chains.');
    }
    for (const [target, id] of state === 'all' ? active : edits.filter(edit => !active.includes(edit))) {
      try {
        molecule = setPreset(molecule, target, id, state !== 'all', layer, euByDomain);
      } catch (error) {
        throw Error(`Chain ${target.address.chain + 1} · ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return { state, molecule, standaloneChains };
  } catch (error) {
    return { state, reason: error instanceof Error ? error.message : String(error), standaloneChains };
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

export function listDomainFcMutations(molecule: AbmlMolecule, address: DomainAddress): AppliedDomainMutation[] {
  const target = targetAt(molecule, address);
  if (!target) return [];
  return entries.filter(entry => entry.domain === target.domain.type).flatMap(entry => {
    const other = partnerTarget(molecule, target, entry.domain);
    const local = appliedPreset(target.domain, entry);
    const partner = other && appliedPreset(other.domain, entry);
    if (!local && !partner) return [];
    return [{ entry, local, partner, hasPartner: Boolean(other),
      canSwap: Boolean(other && (entry.presets[1] || entry.id === 'RF') && local !== partner) }];
  });
}

export function removeDomainFcMutation(molecule: AbmlMolecule, address: DomainAddress, mutation: AppliedDomainMutation,
  mode: 'single' | 'pair', euByDomain?: EuByDomain): AbmlMolecule {
  const local = targetAt(molecule, address);
  if (!local || local.domain.type !== mutation.entry.domain) throw Error('The selected Fc domain is unavailable.');
  const partner = mode === 'pair' ? partnerTarget(molecule, local, mutation.entry.domain) : undefined;
  if (mode === 'pair' && !partner) throw Error('A unique partner domain is required.');
  for (const target of partner ? [local, partner] : [local]) {
    const id = appliedPreset(target.domain, mutation.entry);
    const layer = id && presetState(target.domain, id);
    if (id && layer) molecule = setPreset(molecule, target, id, false, layer, euByDomain);
  }
  return molecule;
}

export function swapDomainFcMutation(molecule: AbmlMolecule, address: DomainAddress, mutation: AppliedDomainMutation,
  euByDomain?: EuByDomain): AbmlMolecule {
  const { entry } = mutation;
  const local = targetAt(molecule, address);
  if (!local || local.domain.type !== entry.domain) throw Error('The selected Fc domain is unavailable.');
  const partner = partnerTarget(molecule, local, entry.domain);
  if (!partner || !(entry.presets[1] || entry.id === 'RF')) throw Error('This mutation requires a unique partner to swap.');
  const localId = appliedPreset(local.domain, entry);
  const partnerId = appliedPreset(partner.domain, entry);
  if (localId === partnerId) return molecule;
  const roles: [Target, string | undefined, string | undefined, Target][] = [
    [local, localId, partnerId, partner], [partner, partnerId, localId, local],
  ];
  for (const [target, oldId, newId, source] of roles) {
    const oldLayer = oldId && presetState(target.domain, oldId);
    const newLayer = newId && presetState(source.domain, newId);
    // Replacing two managed roles in one domain must use the original verified EU map once.
    if (oldId && oldLayer && (!newLayer || oldLayer !== newLayer)) {
      molecule = setPreset(molecule, target, oldId, false, oldLayer, euByDomain);
    }
    if (newId && newLayer) molecule = setPreset(molecule, target, newId, true, newLayer, euByDomain);
  }
  return molecule;
}
