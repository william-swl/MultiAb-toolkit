import { implicitFabPartner, syncUpperHinge, upperHingeEdit } from './upper-hinge-bonds.js';
import { isImportOnly } from './sequence-metadata.js';
import { numberAbmlForEditing, setAbmlPair, updateAbmlDomains } from './abml-edit.js';
import type { DomainAddress } from './abml-edit.js';
import { setDomainMetadata } from './project-domain-metadata.js';
import type { AbmlDomain, AbmlMolecule } from './abml-model.js';
import { ABML_PRESETS, areExclusiveAbmlPresets, hasAbmlPreset, setAbmlPreset } from './abml-presets.js';
import type { StructureAnnotations } from './crossmab.js';
import { normalizeAseq } from './domain-annotations.js';
import type { BackendEuNumbering } from './domain-annotations.js';
import { applyFcPreset, fcPresetCategory, fcPresetMatchesReference, fcPresetSupportedSubclasses, hasFcPresetEdit, hasIgg4CfaeWildTypeSites, hasImportedFcPreset,
  hasVerifiedFcPresetEdit, matchesFcPresetSubstitutions,
  IGG4_CFAE_PRESET, inferredDomainSubclass, isRetiredFcPreset, readFcResidue, reviewFcSubclass } from './fc-sequence.js';
import { adjacentFcSite, declaresSeed, dhsSites, fcMechanisms, pairingPlatforms, chargeRole, fcPresetBackgroundLabel, fcRuleContains, fcRules, formatFcRuleSites, newFcPairs } from './fc-preset-rules.js';
import type { ChargeRole } from './fc-preset-rules.js';
import { hasFrPresetEdit } from './fr-sequence.js';
import { MUTATION_CATEGORIES } from './mutation-categories.js';
import type { MutationCategory } from './mutation-categories.js';
import { isNonIggConstant } from './sequence-metadata.js';
import { HUMAN_SUBCLASSES } from './sequence-references.js';
import type { HumanSubclass } from './sequence-references.js';

export interface FcMutationEntry {
  readonly id: string;
  readonly name: string;
  readonly domain: 'H' | 'CH2' | 'CH3';
  readonly presets: readonly [primary: string, secondary?: string, ...readableVariants: string[]];
  readonly domainLabel?: string;
  readonly parts?: readonly { readonly domain: FcMutationEntry['domain']; readonly preset: string }[];
  readonly annotationOnly?: true;
  readonly recognitionOnly?: true;
  readonly supportedSubclasses?: readonly HumanSubclass[];
}

export interface FcMutationGroup {
  readonly id: MutationCategory | 'crossmab';
  readonly name: string;
  readonly entries: readonly FcMutationEntry[];
}

function symmetric(id: string, domain: FcMutationEntry['domain'], name = id): FcMutationEntry {
  const supportedSubclasses = fcPresetSupportedSubclasses(id);
  return { id, name, domain, presets: [id], ...(supportedSubclasses.length < HUMAN_SUBCLASSES.length ? { supportedSubclasses } : {}) };
}

const legacyCharge: FcMutationEntry = { id: 'Charge pair', name: 'Charge pair (legacy annotation)', domain: 'CH3',
  presets: ['charge-positive', 'charge-negative'], annotationOnly: true };

function igg4HingeCombination(id: string, ch2: string): FcMutationEntry {
  return { id, name: id, domain: 'CH2', domainLabel: 'H + CH2', presets: [ch2], supportedSubclasses: ['IgG4'],
    parts: [{ domain: 'CH2', preset: ch2 }, { domain: 'H', preset: 'S228P' }] };
}

function ch2Ch3Combination(id: string, recognitionOnly?: true): FcMutationEntry {
  return { id, name: id, domain: 'CH2', domainLabel: 'CH2 + CH3', presets: [`${id}-CH2`],
    parts: [{ domain: 'CH2', preset: `${id}-CH2` }, { domain: 'CH3', preset: `${id}-CH3` }],
    ...(recognitionOnly ? { recognitionOnly } : {}),
    supportedSubclasses: fcPresetSupportedSubclasses(`${id}-CH2`) };
}

const entries: readonly FcMutationEntry[] = [
  symmetric('S228P', 'H'), symmetric('C220S', 'H'), symmetric('H-upper-del', 'H', 'Upper hinge deletion'),
  { id: 'KiH disulfide', name: 'KiH disulfide', domain: 'CH3', presets: ['KIH-S354C', 'KIH-Y349C'] },
  symmetric('YTE', 'CH2'), symmetric('LS', 'CH3'),
  ...['LALA', 'LALAPG', 'P329G', 'FALA', 'N297A', 'N297Q', 'N297G'].map(id => symmetric(id, 'CH2')),
  symmetric('L235E', 'CH2'),
  igg4HingeCombination('IgG4-PE', 'L235E'), igg4HingeCombination('IgG4-PAA', 'FALA'),
  igg4HingeCombination('SPLE-PG', 'L235E-P329G'), igg4HingeCombination('PAA-PG', 'FALA-P329G'),
  ...['FES', 'FEA', 'DAPA', 'LALAPA', 'LALAGA', 'AEASS', 'D265A', 'DE', 'DLE', 'GAALIE', 'GASDALIE', 'SELF']
    .map(id => symmetric(id, 'CH2')),
  symmetric('HEXABODY-E430G', 'CH3', 'HexaBody (E430G)'), symmetric('HEXABODY-E345R', 'CH3', 'HexaBody (E345R)'),
  ch2Ch3Combination('LPLIL', true),
  { id: 'KiH', name: 'KiH', domain: 'CH3', presets: ['KIH-knob', 'KIH-hole'] },
  { id: 'cFAE', name: 'cFAE (DuoBody)', domain: 'CH3', presets: ['cFAE-F405L', 'cFAE-K409R', IGG4_CFAE_PRESET, 'cFAE-R409K'] },
  ...newFcPairs.map((presets): FcMutationEntry => ({ id: presets[0].slice(0, -2), name: presets[0].slice(0, -2),
    domain: 'CH3', presets, supportedSubclasses: fcPresetSupportedSubclasses(presets[0]) })),
  { id: 'Charge pair (DD–KK)', name: 'Charge pair (DD–KK)', domain: 'CH3',
    presets: ['DDKK-pos-D', 'DDKK-neg-K', 'DDKK-pos-E', 'DDKK-neg-R'] },
  { id: 'Charge pair (ART-S3)', name: 'Charge pair (ART-S3)', domain: 'CH3',
    presets: ['ARTS3-pos-D', 'ARTS3-neg', 'ARTS3-pos-E'] },
  ch2Ch3Combination('IHH-AAA'), ch2Ch3Combination('QL'), symmetric('N434A', 'CH3'),
  symmetric('RF', 'CH3'), symmetric('K447del', 'CH3'), symmetric('GKdel', 'CH3'), symmetric('IgG4-R409K', 'CH3'),
];

export const FC_MUTATION_GROUPS: readonly FcMutationGroup[] = MUTATION_CATEGORIES.flatMap<FcMutationGroup>(category => {
  const group = { id: category.id, name: category.label, entries: entries.filter(entry => fcPresetCategory(entry.presets[0]) === category.id) };
  return category.id === 'other' ? [{ id: 'crossmab', name: 'CrossMab', entries: [] }, group] : [group];
});

export interface PresetDescription {
  readonly name: string;
  readonly sites: string;
  readonly summary: string;
}

export interface DomainMutationDescription extends PresetDescription {
  readonly declaredOnly?: true;
  readonly id: string;
}

const dsFvSummary = 'Engineered interchain Fv disulfide stabilizing VH–VL pairing';
const kihSummary = 'Complementary knob and hole shapes promote CH3 heterodimerization';
const kihDisulfideSummary = 'Engineered inter-CH3 disulfide stabilizing KiH';
const chargeSummary = 'Electrostatic steering promotes CH3 heterodimerization';
const cfaeSummary = 'Promotes heterodimerization by controlled Fab-arm exchange';
const ihhSummary = 'Reduces FcRn binding and can shorten half-life';
const legacyChargeSummary = 'Charge annotation only; no sequence edit';

function presetSummary(preset: (typeof ABML_PRESETS)[number]): string {
  if (chargeRole(preset.id)) return chargeSummary;
  switch (preset.id) {
    case 'N297A': case 'N297G': case 'N297Q': return 'Removes CH2 N-glycosylation to silence effector function';
    case 'S228P': return 'Stabilizes the IgG4 core hinge and suppresses Fab-arm exchange';
    case 'K447del': return 'Removes C-terminal heavy-chain K447';
    case 'GKdel': return 'Removes the last two reference CH3 residues (G446 and K447)';
    case 'IgG4-R409K': return 'Stabilizes the IgG4 CH3 interface';
    case 'C220S': case 'H-upper-del': return 'Removes the EU C220 site of a chain that has no light-chain partner';
    case 'RF': return 'Abrogates Protein A binding on one Fc chain for asymmetric purification';
    case 'DSFV-H44C': case 'DSFV-L100C': return dsFvSummary;
    case 'KIH-knob': case 'KIH-hole': return kihSummary;
    case 'KIH-S354C': case 'KIH-Y349C': return kihDisulfideSummary;
    case 'charge-positive': case 'charge-negative': return legacyChargeSummary;
    case 'cFAE-F405L': return 'IgG1 cFAE role; F405L alone is historical on IgG4.';
    case 'cFAE-K409R': return 'IgG1 cFAE role complementary to F405L.';
    case 'cFAE-R409K': return 'Historical IgG4 annotation; not a complementary cFAE role.';
    case IGG4_CFAE_PRESET: return 'IgG4 cFAE double mutant; the partner must retain CH3 F405/R409.';
    case 'IHH-AAA-CH2': case 'IHH-AAA-CH3': return ihhSummary;
    case 'ZW1-A': case 'ZW1-B': case 'EW-RVT-A': case 'EW-RVT-B': return 'Complementary CH3 roles promote heterodimerization';
  }
  switch (preset.term) {
    case 'ENHANCEFCRN': return 'Enhances FcRn binding to extend serum half-life';
    case 'ENHANCEFCGR': return 'Enhances activating Fcγ receptor engagement';
    case 'ENHANCEFCGR2B': return 'Enhances FcγRIIb engagement';
    case 'ENHANCECDC': return 'Promotes Fc assembly on antigen-bound surfaces and can enhance complement activity';
    case 'NOFCGR': return 'Reduces FcγR / C1q effector function';
    default: return '';
  }
}

export function describePreset(presetId: string): PresetDescription {
  const preset = ABML_PRESETS.find(({ id }) => id === presetId);
  if (preset) return { name: preset.name, sites: formatFcRuleSites(presetId), summary: presetSummary(preset) };
  const entry = [...entries, legacyCharge].find(({ id }) => id === presetId);
  if (entry) {
    const primary = describePreset(entry.presets[0]);
    return { name: entry.name, sites: mutationEntrySites(entry).join('\n'), summary: entry.id === 'cFAE' ? cfaeSummary : primary.summary };
  }
  return { name: presetId, sites: '', summary: '' };
}

/** One line per role, naming each background variant, because the two chains of one design can
 * carry different suffixes (an nG1m1 IgG1 pairs DD–KK E356K/D399K with K392D/K409D). */
function chargeEntrySites(entry: FcMutationEntry): string[] {
  return (['pos', 'neg'] as const).map(sign => {
    const variants = entry.presets.filter((id): id is string => id !== undefined && chargeRole(id)?.sign === sign);
    return `${sign === 'pos' ? '(+)' : '(−)'} ${variants.map(id => {
      const background = fcPresetBackgroundLabel(id);
      return `${background ? `${background}: ` : ''}${formatFcRuleSites(id)}`;
    }).join(' · ')}`;
  });
}

function mutationEntrySites(entry: FcMutationEntry): string[] {
  if (chargeRole(entry.presets[0])) return chargeEntrySites(entry);
  if (entry.id === 'cFAE') {
    const [primary, secondary] = entry.presets;
    return [
      `IgG1 / IgG1(REM): ${formatFcRuleSites(primary)} × ${formatFcRuleSites(secondary ?? '')}`,
      `IgG4: ${formatFcRuleSites(IGG4_CFAE_PRESET)} × unedited IgG4 CH3`,
    ];
  }
  if (entry.parts) return entry.parts.map(({ domain, preset }) => `${domain}: ${formatFcRuleSites(preset)}`);
  if (!entry.presets[1]) return [formatFcRuleSites(entry.presets[0])].filter(Boolean);
  return entry.presets.flatMap(id => {
    if (id === undefined) return [];
    const { name, sites } = describePreset(id);
    return [!sites || name === sites.replace(/ \(EU\)$/, '') ? name : `${name}: ${sites}`];
  });
}

export function describeFcMutationEntry(entry: FcMutationEntry): string {
  const summary = entry.id === 'cFAE' ? cfaeSummary : describePreset(entry.presets[0]).summary;
  return [entry.name, ...mutationEntrySites(entry), summary].filter(Boolean).join('\n');
}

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
  readonly removeWarning?: string;
  readonly removePairReason?: string;
  readonly swapReason?: string;
  readonly canRemoveChain?: boolean;
  readonly chainImported?: boolean;
  readonly pairImported?: boolean;
  readonly mixedParts?: boolean;
  readonly removePairWarning?: string;
  readonly removeChainReason?: string;
  readonly removeChainWarning?: string;
  readonly importedParts?: readonly DomainAddress[];
}

type FcPresetState = 'sequence' | 'annotation' | 'imported';

export function isFcPairEntry(entry: FcMutationEntry): boolean {
  return Boolean(entry.presets[1]) || entry.id === 'RF';
}

export interface FcMutationAction {
  readonly affectedChains?: readonly number[];
  readonly remaining?: readonly DomainAddress[];
  readonly directions?: readonly { first: number; roles: readonly { chain: number; preset?: string }[]; editable: boolean }[];
  readonly state: 'none' | 'partial' | 'all';
  readonly imported: boolean;
  readonly molecule?: AbmlMolecule;
  readonly reason?: string;
  readonly present?: readonly string[];
  readonly retained?: readonly string[];
  readonly overrideNote?: string;
  readonly warnings?: readonly string[];
  readonly standaloneChains: readonly number[];
}

export type EuByDomain = ReadonlyMap<number, BackendEuNumbering>;
type Target = { address: DomainAddress; domain: AbmlDomain };

function linked(a: AbmlDomain, b: AbmlDomain): boolean {
  return a.id !== undefined && b.id !== undefined && a.partners.includes(b.id) && b.partners.includes(a.id);
}

function hasNonIggTopology(domains: readonly AbmlDomain[]): boolean {
  return domains.some(({ type }) => type === 'CH4' || type === 'CHS');
}

export function findFcUnits(molecule: AbmlMolecule): FcUnit[] {
  const chains = molecule.chains.flatMap(({ domains }, chain) => !hasNonIggTopology(domains) && domains.some(d => d.split === undefined && !isNonIggConstant(d)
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

export function referenceSubclassChains(molecule: AbmlMolecule): number[] {
  return molecule.chains.flatMap(({ domains }, index) => !hasNonIggTopology(domains) && domains.some(domain => domain.split === undefined && !isNonIggConstant(domain)
    && ['CH1', 'H', 'CH2', 'CH3'].includes(domain.type)) ? [index] : []);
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
  const domains = molecule.chains[address.chain]?.domains;
  const domain = domains?.[address.index];
  return domain && domain.split === undefined && !isNonIggConstant(domain) && !hasNonIggTopology(domains) ? { domain, address } : undefined;
}

function targetsOn(molecule: AbmlMolecule, chain: number, kind: FcMutationEntry['domain']): Target[] {
  const domains = molecule.chains[chain]!.domains;
  if (hasNonIggTopology(domains)) return [];
  return domains.flatMap((domain, index) => domain.type === kind && domain.split === undefined && !isNonIggConstant(domain)
    ? [{ domain, address: { chain, index } }] : []);
}

function planTargets(molecule: AbmlMolecule, unit: FcUnit, kind: FcMutationEntry['domain'], selection?: DomainAddress): Target[] {
  const chains = unit.chains.filter((chain): chain is number => chain !== undefined);
  const selected = selection && targetAt(molecule, selection);
  const explicit = selected?.domain.type === kind ? selected : undefined;
  return chains.map(chain => {
    const candidates = targetsOn(molecule, chain, kind);
    if (explicit && chain === explicit.address.chain) return explicit;
    if (explicit) {
      const partner = partnerTarget(molecule, explicit, kind);
      if (!partner || partner.address.chain !== chain) throw Error('A unique partner domain is required.');
      return partner;
    }
    if (candidates.length === 1) return candidates[0]!;
    throw Error(candidates.length ? `Select a specific ${kind} on chain ${chain + 1} to resolve multiple targets.`
      : `Chain ${chain + 1} has no eligible ${kind} target.`);
  });
}

type GetState = (target: Target, id: string) => FcPresetState | undefined;

function getPresetState(molecule: AbmlMolecule, euByDomain?: EuByDomain): GetState {
  function state({ domain, address: { chain, index } }: Target, id: string): FcPresetState | undefined {
    const eu = domain.id === undefined ? undefined : euByDomain?.get(domain.id);
    if (hasFcPresetEdit(domain, id, eu)) return 'sequence';
    if (domain.id !== undefined && hasImportedFcPreset(molecule, chain, index, id, eu)) return 'imported';
    const preset = ABML_PRESETS.find(item => item.id === id)!;
    if (!hasAbmlPreset(domain, preset)) return undefined;
    // An overridden import may retain its note so removing the new edit can restore it.
    if (ABML_PRESETS.some(rival => areExclusiveAbmlPresets(rival.id, id) && hasFcPresetEdit(domain, rival.id, eu))) return undefined;
    return 'annotation';
  }
  return (target, id) => {
    const rule = fcRules.find(rule => rule.id === id);
    if (rule && id !== 'QL-CH3' && fcRules.some(other => fcRuleContains(other, rule)
      && ['sequence', 'imported'].includes(state(target, other.id) ?? ''))) return undefined;
    return state(target, id);
  };
}

/** Combine applied sequence presets and named annotations for one physical domain. */
export function describeDomainMutations(molecule: AbmlMolecule, chain: DomainAddress['chain'], index: DomainAddress['index'],
  euByDomain?: EuByDomain): readonly DomainMutationDescription[] {
  const target = targetAt(molecule, { chain, index });
  if (!target) return [];
  const { domain } = target;
  const eu = domain.id === undefined ? undefined : euByDomain?.get(domain.id);
  const state = getPresetState(molecule, euByDomain);
  const presets = ABML_PRESETS.filter(preset => preset.domain === domain.type);
  const hasSupplied = molecule.sequences.some(record => record.id === domain.id && record.kind === 'ASEQ');
  const managed = new Set(presets.filter(({ id }) => hasVerifiedFcPresetEdit(molecule, domain, id, eu)).map(({ id }) => id));
  const confirmed = new Set(eu?.presets);
  return presets.flatMap(({ id }) => {
    const localRule = fcRules.find(rule => rule.id === id);
    if (localRule && id !== 'QL-CH3' && fcRules.some(other => fcRuleContains(other, localRule)
      && (managed.has(other.id) || confirmed.has(other.id)))) return [];
    if (/^(IHH-AAA|QL|LPLIL)-CH[23]$/.test(id)) {
      const verified = (site: Target, preset: string) => {
        const map = site.domain.id === undefined ? undefined : euByDomain?.get(site.domain.id);
        return hasVerifiedFcPresetEdit(molecule, site.domain, preset, map) || Boolean(map && !map.alternate_reference && matchesFcPresetSubstitutions(preset, map));
      };
      if (!verified(target, id)) return [];
      const partner = adjacentFcSite(molecule, target.address, 'CH2', 'CH3');
      const peer = partner && targetAt(molecule, partner);
      const peerId = id.slice(0, -1) + (id.endsWith('2') ? '3' : '2');
      return [{ id, ...(peer && verified(peer, peerId) ? describePreset(id) : { name: formatFcRuleSites(id), sites: '', summary: '' }) }];
    }
    if (!managed.has(id)) {
      // Legacy annotations can be retained solely to restore an overridden import on removal.
      if ([...managed].some(rival => areExclusiveAbmlPresets(rival, id))) return [];
      const layer = state(target, id);
      if (!confirmed.has(id) && layer !== 'imported' && !hasFrPresetEdit(molecule, target.address, id)) {
        if (hasSupplied || !layer) return [];
        return [{ id, ...describePreset(id), declaredOnly: true as const }];
      }
    }
    return [{ id, ...describePreset(id) }];
  });
}

/** Distinct modification names across the whole molecule, ignoring chain and domain. Presets that belong to one
 * catalog entry (KiH knob and hole, both dsFv cysteines) collapse to the entry name; the list is sorted. */
export function listMoleculeModifications(molecule: AbmlMolecule, euByDomain?: EuByDomain) {
  const names = new Map<string, MutationCategory>();
  molecule.chains.forEach((chain, c) => chain.domains.forEach((_, i) => {
    for (const { id } of describeDomainMutations(molecule, c, i, euByDomain)) {
      const entry = [...entries, legacyCharge].find(item => item.presets.includes(id) || item.parts?.some(part => part.preset === id));
      const dsFv = id.startsWith('DSFV-');
      const name = entry?.name ?? (dsFv ? 'dsFv' : describePreset(id).name);
      names.set(name, dsFv ? 'disulfide' : fcPresetCategory(id) ?? 'other');
    }
  }));
  return [...names].sort(([a], [b]) => a.localeCompare(b, 'en'));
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
  if (enabled && isRetiredFcPreset(id, inferredDomainSubclass(domain, euByDomain))) {
    throw Error('This IgG4 cFAE preset has been retired.');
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

function requireIgg4CfaeWildType(molecule: AbmlMolecule, { address, domain }: Target, euByDomain?: EuByDomain) {
  const eu = domain.id === undefined ? undefined : euByDomain?.get(domain.id);
  if (!hasIgg4CfaeWildTypeSites(molecule, domain, eu)) {
    throw Error(`Chain ${address.chain + 1} must have verified IgG4 CH3 F405/R409.`);
  }
}

function igg4CfaeWarning({ address }: Target): string {
  return `Chain ${address.chain + 1} must retain IgG4 CH3 F405/R409. This edit does not change the hinge.`;
}

function igg4CfaeAssignments(targets: readonly Target[], existing: readonly (string | undefined)[], first: number): [Target, string][] {
  // Historical roles remain visible/removable; they are not complementary and
  // are never selected as new assignments.
  const active = targets.flatMap((target, i): [Target, string][] => {
    const id = existing[i];
    return id ? [[target, id]] : [];
  });
  if (active.length) return active;
  if (targets.length !== 2) throw Error('IgG4 cFAE requires a unique IgG4 Fc partner.');
  return [[targets[first]!, IGG4_CFAE_PRESET]];
}

/** Resolve each chain's charge role to the variant its own reference background supports. */
function chargeAssignments(targets: readonly Target[], entry: FcMutationEntry, existing: readonly (string | undefined)[],
  first: number, euByDomain?: EuByDomain): [Target, string][] {
  const variants = (sign: ChargeRole['sign']) => entry.presets.filter((candidate): candidate is string =>
    candidate !== undefined && chargeRole(candidate)?.sign === sign);
  const resolve = (target: Target, index: number, sign: ChargeRole['sign']): [Target, string] => {
    const eu = target.domain.id === undefined ? undefined : euByDomain?.get(target.domain.id);
    // Without a resolved subclass there is no background to pick from; stage the first variant so
    // the common-subclass check reports the real problem instead of a background mismatch.
    const id = existing[index] ?? (inferredDomainSubclass(target.domain, euByDomain) === null ? variants(sign)[0]
      : variants(sign).find(candidate => fcPresetMatchesReference(target.domain, candidate, eu)));
    if (!id) {
      throw Error(`Chain ${target.address.chain + 1} has no ${entry.name} ${sign === 'pos' ? '(+)' : '(−)'} variant for its reference background.`);
    }
    return [target, id];
  };
  if (targets.length === 1) return [resolve(targets[0]!, 0, 'pos')];
  const signs = existing.map(id => id === undefined ? undefined : chargeRole(id)?.sign);
  if (signs[0] && signs[0] === signs[1]) throw Error(`${entry.name} has the same role on both chains. Remove one role to resolve the pair.`);
  const positive = signs.includes('pos') ? signs.indexOf('pos') : signs.includes('neg') ? 1 - signs.indexOf('neg') : first;
  return targets.map((target, index) => resolve(target, index, index === positive ? 'pos' : 'neg'));
}

function assignments(targets: readonly Target[], entry: FcMutationEntry, state: GetState, selection?: DomainAddress,
  euByDomain?: EuByDomain): [Target, string][] {
  const [primary, secondary] = entry.presets;
  const selected = targets.findIndex(({ address }) => address.chain === selection?.chain);
  const first = selected < 0 ? 0 : selected;
  const existing = targets.map(target => appliedPreset(target, entry, state));
  if (targets.length !== 2 && newFcPairs.some(roles => roles[0] === primary) && !existing.some(Boolean)) {
    throw Error('This Fc design requires a unique complementary chain.');
  }
  if (chargeRole(entry.presets[0])) return chargeAssignments(targets, entry, existing, first, euByDomain);
  if (entry.id === 'cFAE') {
    const subclasses = targets.map(({ domain }) => inferredDomainSubclass(domain, euByDomain));
    if (subclasses.includes('IgG4')) {
      if (subclasses.some(sc => sc !== 'IgG4')) throw Error('IgG4 cFAE requires IgG4 CH3 on both chains.');
      return igg4CfaeAssignments(targets, existing, first);
    }
  }
  if (targets.length === 1) return [[targets[0]!, existing[0] ?? primary]];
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

function fcRnWarnings(molecule: AbmlMolecule, target: Target, id: string, state: GetState, euByDomain?: EuByDomain): string[] {
  const chain = target.address.chain;
  const adjacent = adjacentFcSite(molecule, target.address, 'CH2', 'CH3');
  const has = (kind: FcMutationEntry['domain'], preset: string) => {
    const site = target.domain.type === kind ? target : adjacent && targetAt(molecule, adjacent);
    if (!site || site.domain.type !== kind) return false;
    const layer = state(site, preset);
    return layer === 'sequence' || layer === 'imported';
  };
  const warnings: string[] = [];
  const active = (key: string) => {
    const rule = fcRules.find(item => item.id === key);
    return !!rule && has(rule.kind, key);
  };
  const present = (key: string) => key === id || active(key);
  const stack: [string, readonly string[]][] = Object.entries(fcMechanisms.fcrn).filter(([, roles]) => roles.some(key => key === id) || roles.every(active));
  if (dhsSites.every(([eu, aa]) => {
    const site = target.domain.type === (eu === 434 ? 'CH3' : 'CH2') ? target : adjacent && targetAt(molecule, adjacent);
    return site && editSite(molecule, site, eu, euByDomain) === aa;
  })) stack.push(['DHS', []]);
  if (stack.filter(([name]) => name !== 'IHH-AAA').length > 1 && !(stack.length === 2 && stack.some(([key]) => key === 'RF')
      && stack.some(([key]) => key === 'LS' || key === 'N434A')) && stack.some(([, roles]) => roles.some(key => key === id))
      && !(stack.length === 2 && stack.every(([key]) => key === 'YTE' || key === 'LS'))) {
    warnings.push(`Chain ${chain + 1} combines ${stack.map(([name]) => name).join(' + ')}. Review the net effect on FcRn binding.`);
  }
  if (fcMechanisms.hexabody.some(key => key === id) && fcMechanisms.hexabody.every(present)) {
    warnings.push(`Chain ${chain + 1} combines E345R and E430G. Review solution assembly and complement activation.`);
  }
  const peer = target.domain.type === 'CH3' ? partnerTarget(molecule, target, 'CH3') : undefined;
  const platforms = pairingPlatforms(key => present(key) || !!peer && !!state(peer, key));
  if (declaresSeed(target.domain)) platforms.push('SEED');
  if (pairingPlatforms(key => key === id).length && platforms.length > 1) {
    warnings.push(`Review overlapping CH3 pairing designs (${platforms.join(' + ')}).`);
  }
  const ihh = id.startsWith('IHH-AAA-');
  if (ihh && (stack.some(([name]) => name === 'DHS') || has('CH2', 'YTE') || has('CH3', 'LS') || has('CH3', 'N434A')
      || has('CH2', 'QL-CH2') && has('CH3', 'QL-CH3')) ||
    (id === 'YTE' || id === 'LS' || id === 'N434A' || id.startsWith('QL-')) && (has('CH2', 'IHH-AAA-CH2') || has('CH3', 'IHH-AAA-CH3'))) {
    warnings.push(`Chain ${chain + 1}: A half-life extension design is combined with IHH-AAA. Their opposing effects on FcRn binding make the net effect on half-life uncertain.`);
  }
  if (id === 'YTE' && has('CH3', 'LS') || id === 'LS' && has('CH2', 'YTE')) {
    warnings.push(`Chain ${chain + 1}: YTE and LS both alter FcRn binding. The combination may not extend half-life beyond either design alone.`);
  }
  return warnings;
}

function editSite(molecule: AbmlMolecule, target: Target, position: number, euByDomain?: EuByDomain): string | undefined {
  const { domain } = target;
  return readFcResidue(molecule, domain, position, domain.id === undefined ? undefined : euByDomain?.get(domain.id));
}

function hingeGuardrail(molecule: AbmlMolecule, chain: number, euByDomain?: EuByDomain) {
  const hinges = targetsOn(molecule, chain, 'H');
  const hinge = hinges.length === 1 ? hinges[0] : undefined;
  const residue = hinge && editSite(molecule, hinge, 228, euByDomain);
  const prefix = `Chain ${chain + 1}:`;
  if (residue === 'S') return { chain, warning: `${prefix} IgG4 hinge retains EU S228. Consider S228P for hinge stabilization.`,
    hinge: { index: hinge!.address.index, id: hinge!.domain.id } };
  if (!residue) return { chain, warning: `${prefix} IgG4 hinge EU 228 requires verified numbering before applying S228P.`, hinge: undefined };
  return undefined;
}

export function fcHingeGuardrails(molecule: AbmlMolecule, euByDomain?: EuByDomain) {
  const units = findFcUnits(molecule);
  const chains = new Set(units.flatMap(unit => unit.chains.filter(chain => chain !== undefined)));
  return [...chains].flatMap(chain => {
    const subclasses = new Set((['H', 'CH2', 'CH3'] as const).flatMap(kind =>
      targetsOn(molecule, chain, kind).map(({ domain }) => inferredDomainSubclass(domain, euByDomain))).filter(Boolean));
    const guardrail = subclasses.size === 1 && subclasses.has('IgG4') && hingeGuardrail(molecule, chain, euByDomain);
    return guardrail ? [guardrail] : [];
  });
}

function fcEditWarnings(molecule: AbmlMolecule, target: Target, id: string, state: GetState,
  euByDomain?: EuByDomain): string[] {
  const { chain } = target.address;
  const prefix = `Chain ${chain + 1}:`;
  const warnings: string[] = [];
  if (target.domain.type === 'CH3') {
    const site434 = id === 'LS' ? 'S' : id === 'N434A' ? 'A' : editSite(molecule, target, 434, euByDomain);
    const rf = id === 'RF' || editSite(molecule, target, 435, euByDomain) === 'R' && editSite(molecule, target, 436, euByDomain) === 'F';
    if (rf && (site434 === 'S' || site434 === 'A')) warnings.push(`${prefix} N434${site434} and RF are on the same chain. Verify their combined effect on FcRn binding.`);
    const peer = partnerTarget(molecule, target, 'CH3');
    if (id === 'RF' && peer && ['sequence', 'imported'].includes(state(peer, 'RF') ?? '')) {
      warnings.push(`${prefix} Both paired Fc chains have RF. Assess Fc-mediated Protein A binding and FcRn binding.`);
    }
  }
  if (inferredDomainSubclass(target.domain, euByDomain) !== 'IgG4') return warnings;
  const category = fcPresetCategory(id);
  if (category === 'effector' || category === 'kih') {
    const guardrail = hingeGuardrail(molecule, chain, euByDomain);
    if (guardrail) warnings.push(guardrail.warning);
  }
  if ((id.startsWith('KIH-') || chargeRole(id)?.family === 'ARTS3') && editSite(molecule, target, 409, euByDomain) === 'R') {
    warnings.push(`${prefix} IgG4 CH3 retains EU R409. Review CH3 stability and the IgG4-R409K option.`);
  }
  return warnings;
}

export function planFcMutationAction(molecule: AbmlMolecule, mutationId: string, selection?: DomainAddress,
  euByDomain?: EuByDomain, annotations?: StructureAnnotations, reversed: readonly number[] = []): FcMutationAction {
  const entry = entries.find(item => item.id === mutationId);
  const all = findFcUnits(molecule);
  const paired = entry && isFcPairEntry(entry);
  const chosen = selection && targetAt(molecule, selection);
  const peer = paired && chosen && partnerTarget(molecule, chosen, entry.domain);
  const selected = all.filter(unit => unit.chains.includes(selection?.chain) && (!peer || unit.chains.includes(peer.address.chain)));
  const units: FcUnit[] = !selection ? all : !paired && selected.length ? [{ chains: [selection.chain] }] : selected;
  const directions: NonNullable<FcMutationAction['directions']>[number][] = [];
  const standaloneChains = (selection ? selected : all).flatMap(({ chains: [a, b] }) => b === undefined ? [a] : []);
  let state: FcMutationAction['state'] = 'none';
  let imported = false;
  let present: string[] = [];
  const stateOf = getPresetState(molecule, euByDomain);
  try {
    if (!entry) throw Error('Unknown Fc mutation.');
    if (units.some(unit => unit.chains.some(index => index !== undefined && molecule.chains[index]?.domains.some(d =>
      isImportOnly(d.metadata?.subclass, d.id === undefined ? undefined : euByDomain?.get(d.id)?.reference))))) {
      throw Error('IgG2/3 outside engineering scope.');
    }
    if (entry.recognitionOnly) throw Error('This Fc design is recognized on import.');
    if (!units.length) throw Error('No Fc chains on the canvas.');
    if (selection && (!chosen || !matchesDomain(entry, chosen))) {
      throw Error('The selected Fc domain is unavailable.');
    }
    if (paired && standaloneChains.length && units.length > 1) {
      throw Error('Pair the Fc chains before applying this mutation to multiple chains.');
    }
    const chains = units.flatMap(({ chains: [a, b] }) => b === undefined ? [a] : [a, b]);
    if (new Set(chains).size !== chains.length) throw Error('An Fc chain has multiple partners. Resolve the Fc pairing before applying a group edit.');
    const layer = entry.annotationOnly ? 'annotation' : 'sequence';
    const scope = selected.length ? selection : undefined;
    const pairs: Target[][] = [];
    const cfaePartners = new Map<Target, Target>();
    let edits: [Target, string][] = units.flatMap(unit => {
      if (entry.parts) return planTargetsForParts(molecule, unit, entry, scope, euByDomain).map((target): [Target, string] => [
        target, entry.parts!.find(({ domain }) => domain === target.domain.type)!.preset,
      ]);
      const targets = planTargets(molecule, unit, entry.domain, scope);
      if (paired && targets.length === 1) {
        throw Error('This Fc design requires a unique complementary chain.');
      }
      if (entry.id === 'KiH disulfide') pairs.push(targets);
      const assigned = assignments(targets, entry, stateOf, scope, euByDomain);
      if (paired && targets.length === 2) {
        const first = unit.chains[0];
        const editable = !targets.some(target => appliedPreset(target, entry, stateOf));
        if (editable && reversed.includes(first)) {
          if (chargeRole(entry.presets[0])) {
            assigned.splice(0, assigned.length, ...chargeAssignments(targets, entry, [undefined, undefined],
              scope?.chain === unit.chains[1] ? 0 : 1, euByDomain));
          } else {
            for (const edit of assigned) edit[0] = targets.find(target => target !== edit[0])!;
          }
        }
        directions.push({ first, editable, roles: targets.map(target => {
          const preset = assigned.find(([site]) => site === target)?.[1];
          return { chain: target.address.chain, ...(preset ? { preset } : {}) };
        }) });
      }
      for (const [target, id] of assigned) {
        const partner = id === IGG4_CFAE_PRESET && targets.find(other => other !== target);
        if (partner) cfaePartners.set(target, partner);
      }
      return assigned;
    });
    if (!selection && upperHingeEdit(entry.id) && ABML_PRESETS.find(p => p.id === entry.id)?.scope === 'selected') {
      const available = edits.filter(([{ address, domain }]) => !implicitFabPartner(molecule, address.chain, address.index)
        && !molecule.chains.some(c => c.domains.some(d => d.type === 'CL' &&
          (domain.partners.includes(d.id!) || d.partners.includes(domain.id!)))));
      if (available.length) edits = available;
    }
    const active = edits.filter(([target, id]) => {
      const found = stateOf(target, id);
      return found === layer || found === 'imported' && layer === 'sequence';
    });
    state = active.length === edits.length ? 'all' : active.length ? 'partial' : 'none';
    present = [...new Set(active.map(([, id]) => id))];
    imported = state === 'all' && active.every(([target, id]) => stateOf(target, id) === 'imported');
    const overrides: { chain: number; notes: readonly string[]; conflicts: string[] }[] = [];
    const stage = (targets: readonly [Target, string][], enabled: boolean) => {
      let result = molecule;
      for (const [target, id] of targets) {
        try {
          const replace = enabled && (id === 'P329G' || id === 'LALA') && stateOf(target, 'LALAPG') === 'imported' ? 'LALAPG' : undefined;
          const before = result;
          result = setPreset(result, target, id, enabled, layer, euByDomain, replace, notes => {
            const positions = notes.map(note => Number(note.match(/\d+/)?.[0]));
            const covered = new Set<number>();
            const conflicts = fcRules.flatMap(rule => {
              if (rule.kind !== target.domain.type) return [];
              const overlap = rule.sites.filter(site => positions.includes(site.eu));
              if (!overlap.length || !stateOf(target, rule.id)) return [];
              overlap.forEach(site => covered.add(site.eu));
              return [rule.id + ' · EU ' + overlap.map(site => site.eu).join('/')];
            });
            overrides.push({ chain: target.address.chain + 1, conflicts, notes: notes.filter((_, i) => !covered.has(positions[i]!)) });
          });
          result = syncUpperHinge(before, result, target.domain.id, id, enabled, annotations);
        } catch (error) {
          throw Error(`Chain ${target.address.chain + 1} · ${errorMessage(error)}`);
        }
      }
      return syncKiHDisulfideBond(molecule, result, pairs, euByDomain, annotations);
    };
    if (!entry.annotationOnly && !selected.length && (state !== 'all' || !imported)) {
      const subclass = fcReferenceSubclass(molecule, chains, euByDomain);
      if (!subclass || chains.some(chain => !fcReferenceSubclass(molecule, [chain], euByDomain))) throw Error('Choose a common reference subclass for all Fc chains.');
    }
    const additions = edits.filter(edit => !active.includes(edit));
    if (entry.id === 'IgG4-R409K' && additions.some(([target]) => {
      const peer = partnerTarget(molecule, target, 'CH3');
      return stateOf(target, IGG4_CFAE_PRESET) || peer && stateOf(peer, IGG4_CFAE_PRESET);
    })) throw Error('IgG4 cFAE requires its complementary CH3 to retain F405/R409.');
    const cfaeWarnings = additions.flatMap(([target, id]) => {
      if (id !== IGG4_CFAE_PRESET) return [];
      const partner = cfaePartners.get(target);
      if (!partner) throw Error('IgG4 cFAE requires a unique IgG4 Fc partner.');
      requireIgg4CfaeWildType(molecule, target, euByDomain);
      requireIgg4CfaeWildType(molecule, partner, euByDomain);
      return [igg4CfaeWarning(partner), ...fcEditWarnings(molecule, partner, id, stateOf, euByDomain)];
    });
    const removal = state === 'all' ? removalTargets(entry, active, stateOf) : [];
    const retained = active.filter(edit => !removal.includes(edit)).map(([, id]) => id);
    let result = state === 'all' ? stage(removal, false) : stage(additions, true);
    if (entry.parts && additions.length) {
      result = updateAbmlDomains(result, (domain, address) => {
        const added = additions.find(([site]) => site.address.chain === address.chain && site.address.index === address.index);
        if (!added || !domain.metadata?.fcEdits) return domain;
        return setDomainMetadata(domain, { fcEdits: domain.metadata.fcEdits.map(edit =>
          edit.preset === added[1] ? { ...edit, combination: entry.id } : edit) });
      });
    }
    const warnings = new Set(additions.flatMap(([target, id]) => {
      const combined = (id === 'P329G' || id === 'LALA') && stateOf(target, 'LALAPG');
      const base = combined === 'sequence' || combined === 'imported'
        ? [`Chain ${target.address.chain + 1}: LALAPG already includes ${id}. Switching to ${id} alone removes ${id === 'P329G' ? 'L234A/L235A' : 'P329G'}.`]
        : fcRnWarnings(molecule, target, id, stateOf, euByDomain);
      const guardrails = fcEditWarnings(molecule, target, id, stateOf, euByDomain)
        .filter(warning => !warning.includes('hinge EU 228') && !warning.includes('hinge retains EU S228')
          || !edits.some(([site, preset]) => site.address.chain === target.address.chain && preset === 'S228P'));
      const edited = result.chains[target.address.chain]!.domains[target.address.index]!;
      if (upperHingeEdit(id) && (edited.metadata?.fcEdits?.find(e => e.preset === id)?.removedFab?.length
          || implicitFabPartner(molecule, target.address.chain, target.address.index))) {
        throw Error(`UNPAIRED-CL-C214 · Chain ${target.address.chain + 1}: removing C220 would leave the light chain unpaired.`);
      }
      const incompatible = id.startsWith('DDKK-neg-') && stateOf(target, 'IgG4-R409K') ? 'IgG4-R409K'
        : id === 'IgG4-R409K' ? ['DDKK-neg-R', 'DDKK-neg-K'].find(key => stateOf(target, key)) : undefined;
      if (incompatible) {
        throw Error(`Chain ${target.address.chain + 1}: remove ${incompatible} before changing EU 409.`);
      }
      return [...base, ...guardrails];
    }));
    // A start residue that is neither the reference nor the target means the record will not read
    // as the preset is named. Confirm it rather than writing it silently.
    const overrideWarnings = overrides.flatMap(({ chain, notes, conflicts }) => [
      ...conflicts.map(conflict => `Chain ${chain}: ${entry.id} conflicts with ${conflict}. Applying it replaces the overlapping residues.`),
      ...(notes.length ? [
        `Chain ${chain}: the start residue is not the reference, so this edit records ${notes.join(', ')}. Confirm the existing residue is intended.`] : []),
    ]);
    [...cfaeWarnings, ...overrideWarnings].forEach(warning => warnings.add(warning));
    const removalWarning = removalRisk(molecule, entry, removal, stateOf);
    if (removalWarning) warnings.add(removalWarning);
    return { state, imported, directions, molecule: result, present, standaloneChains,
      ...(!selection && upperHingeEdit(entry.id) ? {
        affectedChains: (state === 'all' ? removal : additions).map(([site]) => site.address.chain + 1),
      } : {}),
      ...(state === 'all' && retained.length ? { retained: [...new Set(retained)] } : {}),
      ...(state === 'partial' ? { remaining: additions.map(([target]) => target.address) } : {}),
      ...(warnings.size ? { warnings: [...warnings] } : {}),
      ...(overrides.length ? { overrideNote: `Overrides existing residues: ${overrides
        .map(({ chain, notes, conflicts }) => `Chain ${chain} · ${[...conflicts, ...notes].join(', ')}`).join('; ')}.` } : {}) };
  } catch (error) {
    return { state, imported, directions, reason: errorMessage(error), present, standaloneChains };
  }
}

function partnerTarget(molecule: AbmlMolecule, local: Target, kind: FcMutationEntry['domain']): Target | undefined {
  const units = findFcUnits(molecule).filter(unit => unit.chains.includes(local.address.chain));
  const partners = units.flatMap(unit => unit.chains.flatMap(chain => chain === undefined || chain === local.address.chain
    ? [] : targetsOn(molecule, chain, kind)));
  const explicit = partners.filter(({ domain }) => linked(local.domain, domain));
  if (explicit.length) {
    const peer = explicit[0]!;
    const owners = molecule.chains.flatMap((_, chain) => chain === peer.address.chain ? []
      : targetsOn(molecule, chain, kind).filter(site => linked(site.domain, peer.domain)));
    return explicit.length === 1 && owners.length === 1 ? peer : undefined;
  }
  // Infer from a chain-level link only when both chains have exactly one possible domain.
  if (units.length !== 1 || partners.length !== 1 || targetsOn(molecule, local.address.chain, kind).length !== 1) return undefined;
  const peer = partners[0]!;
  return findFcUnits(molecule).filter(unit => unit.chains.includes(peer.address.chain)).length === 1 ? peer : undefined;
}

const kihDisulfideIds = ['KIH-S354C', 'KIH-Y349C'] as const;

/** Imported coordinates are bound to the input, not the edited sequence. Check
 * that a previously verified Cys still survives at its substitution-only offset. */
function syncKiHDisulfideBond(before: AbmlMolecule, after: AbmlMolecule, pairs: readonly (readonly Target[])[],
  euByDomain?: EuByDomain, annotations?: StructureAnnotations): AbmlMolecule {
  if (!pairs.length || before === after) return after;
  const state = getPresetState(before, euByDomain);
  for (const [left, right] of pairs) {
    if (!left || !right) continue;
    const role = (target: Target, current: AbmlMolecule) => kihDisulfideIds.find((id, index) => {
      const domain = targetAt(current, target.address)?.domain;
      if (!domain) return false;
      const domainId = target.domain.id;
      if (hasFcPresetEdit(domain, id, domainId === undefined ? undefined : euByDomain?.get(domainId))) {
        if (domain !== target.domain) return true; // This transaction applied the mark using verified inputs.
        try { return setPreset(before, target, id, true, 'sequence', euByDomain) === before; }
        catch { return false; }
      }
      if (domainId === undefined || state(target, id) !== 'imported') return false;
      const euSite = euByDomain?.get(domainId)?.residues.find(site => site.eu === (index === 0 ? 354 : 349));
      const seq = current.sequences.find(record => record.kind === 'ASEQ' && record.id === domainId)?.value;
      return !!euSite && !!seq && normalizeAseq(seq)?.[euSite.domain_position - 1] === 'C';
    });
    const leftBefore = role(left, before), rightBefore = role(right, before);
    const leftAfter = role(left, after), rightAfter = role(right, after);
    const wasPaired = !!leftBefore && !!rightBefore && leftBefore !== rightBefore;
    const isPaired = !!leftAfter && !!rightAfter && leftAfter !== rightAfter;
    if (!wasPaired && !isPaired) continue;
    let a = targetAt(after, left.address)!.domain, b = targetAt(after, right.address)!.domain;
    const count = Math.max(a.disulfides[a.partners.indexOf(b.id ?? 0)] ?? 0, b.disulfides[b.partners.indexOf(a.id ?? 0)] ?? 0);
    const wasOwned = a.metadata?.kihDisulfideOwned === b.id && b.id !== undefined
      || b.metadata?.kihDisulfideOwned === a.id && a.id !== undefined;
    const supplied = (id: number) => before.sequences.find(s => s.kind === 'ASEQ' && s.id === id)?.value;
    const pairRecords = annotations?.disulfides?.flatMap(({ left: first, right: second }) => {
      if (normalizeAseq(supplied(first.domainId) ?? '') !== first.sequence || normalizeAseq(supplied(second.domainId) ?? '') !== second.sequence) return [];
      if (first.domainId === a.id && second.domainId === b.id) return [[first, second] as const];
      if (second.domainId === a.id && first.domainId === b.id) return [[second, first] as const];
      return [];
    }) ?? [];
    const position = (id: number, roleId: string) => euByDomain?.get(id)?.residues
      .find(site => site.eu === (roleId === 'KIH-S354C' ? 354 : 349))?.domain_position;
    // Explicit residue links take precedence over inferring ownership from the imported signature and count.
    const verifiedImport = wasPaired && state(left, leftBefore) === 'imported' && state(right, rightBefore) === 'imported'
      && (count > pairRecords.length || pairRecords.some(([first, second]) =>
        first.position === position(first.domainId, leftBefore) && second.position === position(second.domainId, rightBefore)));
    const add = isPaired && !wasPaired && count === 0;
    const remove = wasPaired && !isPaired && (wasOwned || verifiedImport);
    const recordOwnership = isPaired && !wasOwned && (add || verifiedImport && count > 0);
    if (!add && !remove && !recordOwnership) continue;
    // Fc units may be paired at the hinge even if the CH3 domains do not have IDs yet.
    if (a.id === undefined || b.id === undefined) {
      after = numberAbmlForEditing(after);
      a = targetAt(after, left.address)!.domain;
      b = targetAt(after, right.address)!.domain;
    }
    if (add || remove && count > 0) after = setAbmlPair(after, a.id!, b.id!, add ? 1 : count - 1);
    if (recordOwnership || remove && wasOwned) {
      const first = Math.min(a.id!, b.id!);
      const second = Math.max(a.id!, b.id!);
      after = updateAbmlDomains(after, domain => {
        if (recordOwnership && domain.id === first) return setDomainMetadata(domain, { kihDisulfideOwned: second });
        const peer = domain.id === first ? second : domain.id === second ? first : undefined;
        return remove && peer !== undefined && domain.metadata?.kihDisulfideOwned === peer
          ? setDomainMetadata(domain, { kihDisulfideOwned: undefined }) : domain;
      });
    }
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

function chainParts(molecule: AbmlMolecule, target: Target, entry: FcMutationEntry, euByDomain?: EuByDomain): Target[] {
  if (!entry.parts) return [target];
  return planTargetsForParts(molecule, { chains: [target.address.chain] }, entry, target.address, euByDomain);
}

function partNeighbor(molecule: AbmlMolecule, target: Target, entry: FcMutationEntry, euByDomain?: EuByDomain): Target | undefined {
  const pe = entry.parts?.some(part => part.domain === 'H');
  const address = pe ? adjacentFcSite(molecule, target.address, 'H', 'CH2')
    : adjacentFcSite(molecule, target.address, 'CH2', 'CH3');
  const peer = address && targetAt(molecule, address);
  return peer && (!pe || [target, peer].every(({ domain }) => inferredDomainSubclass(domain, euByDomain) === 'IgG4')) ? peer : undefined;
}

function planTargetsForParts(molecule: AbmlMolecule, unit: FcUnit, entry: FcMutationEntry, selection?: DomainAddress, euByDomain?: EuByDomain): Target[] {
  const selected = selection && targetAt(molecule, selection);
  if (selected && unit.chains[1] === undefined) {
    const neighbor = partNeighbor(molecule, selected, entry, euByDomain);
    if (neighbor) return selected.address.index < neighbor.address.index ? [selected, neighbor] : [neighbor, selected];
  }
  const targets = entry.parts!.flatMap(({ domain }) => planTargets(molecule, unit, domain, selection));
  for (const target of targets) {
    const subclass = inferredDomainSubclass(target.domain, euByDomain);
    const hinge = entry.parts!.some(part => part.domain === 'H');
    if (hinge && subclass && subclass !== 'IgG4') {
      throw Error(`Chain ${target.address.chain + 1} · IgG4 only (current: ${subclass}).`);
    }
    const peer = partNeighbor(molecule, target, entry, euByDomain);
    if (!peer || !targets.some(({ address }) => address.chain === peer.address.chain && address.index === peer.address.index)) {
      throw Error(`Chain ${target.address.chain + 1}: ${entry.name} requires adjacent ${hinge ? 'IgG4 H–CH2' : 'CH2–CH3'} domains in N-to-C order.`);
    }
  }
  return targets;
}

export function listDomainFcMutations(molecule: AbmlMolecule, address: DomainAddress, euByDomain?: EuByDomain,
  annotations?: StructureAnnotations): AppliedDomainMutation[] {
  const target = targetAt(molecule, address);
  if (!target) return [];
  const state = getPresetState(molecule, euByDomain);
  return [...entries, legacyCharge].filter(entry => matchesDomain(entry, target)).flatMap(entry => {
    const kind = target.domain.type as FcMutationEntry['domain'];
    if (entry.parts && !partNeighbor(molecule, target, entry, euByDomain)) return [];
    const candidate = partnerTarget(molecule, target, kind);
    const other = candidate && (!entry.parts || partNeighbor(molecule, candidate, entry, euByDomain)) ? candidate : undefined;
    const local = appliedPreset(target, entry, state);
    const partner = other && appliedPreset(other, entry, state);
    const extra = (site: Target | undefined) => {
      const peer = site && entry.parts && partNeighbor(molecule, site, entry, euByDomain);
      return peer ? [peer] : [];
    };
    const extraState = (site: Target) => {
      const id = appliedPreset(site, entry, state);
      return id ? state(site, id) : undefined;
    };
    const localParts = extra(target);
    const partnerParts = extra(other);
    const localExtra = localParts.map(extraState).filter(Boolean);
    const partnerExtra = partnerParts.map(extraState).filter(Boolean);
    const hingeCombo = entry.parts?.some(part => part.domain === 'H');
    if (hingeCombo && !(local && localExtra.length)) return [];
    if (entry.recognitionOnly && !(local && localExtra.length === 1 || partner && partnerExtra.length === 1)) return [];
    if (entry.recognitionOnly) return [{ entry, local, partner, localState: undefined, partnerState: undefined, hasPartner: false, canSwap: false }];
    if (!local && !partner && !localExtra.length && !partnerExtra.length) return [];
    const localState = local ? state(target, local) : undefined;
    const partnerState = other && partner ? state(other, partner) : undefined;
    const canRemoveChain = !!entry.parts && !!local && !!localExtra.length;
    const chainImported = localState === 'imported' && (!entry.parts || localExtra[0] === 'imported');
    const pairStates = [localState, ...localExtra, partnerState, ...partnerExtra].filter(Boolean);
    const pairImported = pairStates.every(layer => layer === 'imported');
    const mixedParts = canRemoveChain && !chainImported && (localState === 'imported' || localExtra.includes('imported'));
    const hasPartner = Boolean(other && (!entry.parts || canRemoveChain && partner && partnerExtra.length));
    const mutation: AppliedDomainMutation = { entry, local, partner, hasPartner, localState, partnerState,
      canRemoveChain, chainImported, pairImported, mixedParts,
      importedParts: [...localParts, ...partnerParts].filter(site => extraState(site) === 'imported').map(site => site.address),
      canSwap: Boolean(other && !entry.annotationOnly && (entry.presets[1] || entry.id === 'RF')
        && local !== partner) };
    const removeReason = local ? disabledReason(() => removeDomainFcMutation(molecule, address, mutation, 'single', euByDomain, annotations)) : undefined;
    const removePairReason = hasPartner ? disabledReason(() => removeDomainFcMutation(molecule, address, mutation, 'pair', euByDomain, annotations)) : undefined;
    const removeChainReason = canRemoveChain ? disabledReason(() => removeDomainFcMutation(molecule, address, mutation, 'chain', euByDomain, annotations)) : undefined;
    const swapReason = mutation.canSwap ? disabledReason(() => swapDomainFcMutation(molecule, address, mutation, euByDomain, annotations)) : undefined;
    const risk = (sites: Target[]) => {
      const active = sites.flatMap((site): [Target, string][] => {
        const id = appliedPreset(site, entry, state);
        return id ? [[site, id]] : [];
      });
      return removalRisk(molecule, entry, removalTargets(entry, active, state), state);
    };
    const removeWarning = local && !removeReason ? removalRisk(molecule, entry, [[target, local]], state) : undefined;
    const removeChainWarning = canRemoveChain && !removeChainReason ? risk([target, ...localParts]) : undefined;
    const removePairWarning = hasPartner && other && !removePairReason ? risk([target, ...localParts, other, ...partnerParts]) : undefined;
    return [{ ...mutation, ...(removePairWarning ? { removePairWarning } : {}), ...(removeWarning ? { removeWarning } : {}), ...(removeChainWarning ? { removeChainWarning } : {}),
      ...(removeReason ? { removeReason } : {}), ...(removePairReason ? { removePairReason } : {}),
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

const kihRemovalWarning = 'Removing one KiH cysteine breaks the engineered CH3 disulfide and leaves an unpaired cysteine that may form an unintended bond.';
const hingeRemovalWarning = 'Removing S228P from one chain leaves an asymmetric IgG4 hinge and may increase Fab-arm exchange.';

function removalRisk(molecule: AbmlMolecule, entry: FcMutationEntry, removal: [Target, string][], state: GetState) {
  for (const [site, id] of removal) {
    if (state(site, id) === 'annotation' || (id !== 'S228P' && entry.id !== 'KiH disulfide')) continue;
    const peer = partnerTarget(molecule, site, id === 'S228P' ? 'H' : 'CH3');
    if (!peer || removal.some(([other]) => other.domain === peer.domain)) continue;
    const partnerId = id === 'S228P' ? id : appliedPreset(peer, entry, state);
    if (!partnerId || !['imported', 'sequence'].includes(state(peer, partnerId) ?? '')) continue;
    if (id === 'S228P') return hingeRemovalWarning;
    if (id !== partnerId) return kihRemovalWarning;
  }
  return undefined;
}

function removalTargets(entry: FcMutationEntry, active: [Target, string][], state: GetState) {
  if (active.every(([target, id]) => state(target, id) === 'imported')) return active;
  const owned = active.filter(([target, id]) => state(target, id) !== 'imported'
    && (!entry.parts || target.domain.metadata?.fcEdits?.some(edit => edit.preset === id && edit.combination === entry.id)));
  if (!owned.length && active.length) throw Error('Remove the individual modifications separately.');
  return owned;
}

export function removeDomainFcMutation(molecule: AbmlMolecule, address: DomainAddress, mutation: AppliedDomainMutation,
  mode: 'single' | 'chain' | 'pair', euByDomain?: EuByDomain, annotations?: StructureAnnotations): AbmlMolecule {
  const { entry } = mutation;
  const local = targetAt(molecule, address);
  if (!local || !matchesDomain(entry, local)) throw Error('The selected Fc domain is unavailable.');
  const kind = local.domain.type as FcMutationEntry['domain'];
  const partner = mode === 'pair' || entry.id === 'KiH disulfide' ? partnerTarget(molecule, local, kind) : undefined;
  if (mode === 'pair' && !partner) throw Error('A unique partner domain is required.');
  const targets = mode === 'single' ? [local] : mode === 'pair'
    ? planTargetsForPartsOrPair(molecule, local, partner!, entry, euByDomain) : chainParts(molecule, local, entry, euByDomain);
  const state = getPresetState(molecule, euByDomain);
  let next = molecule;
  const active: [Target, string][] = [];
  for (const target of targets) {
    const id = appliedPreset(target, entry, state);
    const layer = id ? state(target, id) : undefined;
    if (target.domain === local.domain) requireCurrentImport(layer, mutation.localState);
    if (target.domain === partner?.domain) requireCurrentImport(layer, mutation.partnerState);
    if (mutation.importedParts?.some(({ chain, index }) => chain === target.address.chain && index === target.address.index)) {
      requireCurrentImport(layer, 'imported');
    }
    if (id && layer) {
      if (!isRetiredFcPreset(id, inferredDomainSubclass(target.domain, euByDomain))) {
        requireVerifiedRole(molecule, target, entry, layer);
      }
      active.push([target, id]);
    }
  }
  if (mode !== 'single' && entry.parts && active.length !== targets.length) throw Error('Remove the individual modifications separately.');
  const removal = mode === 'single' ? active : removalTargets(entry, active, state);
  for (const [target, id] of removal) {
    const before = next;
    next = setPreset(next, target, id, false, state(target, id)!, euByDomain);
    next = syncUpperHinge(before, next, target.domain.id, id, false, annotations);
  }
  return entry.id === 'KiH disulfide' && partner ? syncKiHDisulfideBond(molecule, next, [[local, partner]], euByDomain, annotations) : next;
}

function planTargetsForPartsOrPair(molecule: AbmlMolecule, local: Target, partner: Target, entry: FcMutationEntry, euByDomain?: EuByDomain): Target[] {
  return [local, partner].flatMap(target => chainParts(molecule, target, entry, euByDomain));
}

export function swapDomainFcMutation(molecule: AbmlMolecule, address: DomainAddress, mutation: AppliedDomainMutation,
  euByDomain?: EuByDomain, annotations?: StructureAnnotations): AbmlMolecule {
  return planDomainFcMutationSwap(molecule, address, mutation, euByDomain, annotations).molecule;
}

export function planDomainFcMutationSwap(molecule: AbmlMolecule, address: DomainAddress, mutation: AppliedDomainMutation,
  euByDomain?: EuByDomain, annotations?: StructureAnnotations): { molecule: AbmlMolecule; warnings: readonly string[] } {
  const { entry } = mutation;
  const local = targetAt(molecule, address);
  if (!local || local.domain.type !== entry.domain) throw Error('The selected Fc domain is unavailable.');
  const partner = partnerTarget(molecule, local, entry.domain);
  if (!partner || entry.annotationOnly || !(entry.presets[1] || entry.id === 'RF')) throw Error('This mutation requires a unique partner to swap.');
  const state = getPresetState(molecule, euByDomain);
  const localId = appliedPreset(local, entry, state);
  const partnerId = appliedPreset(partner, entry, state);
  if ((localId && isRetiredFcPreset(localId, inferredDomainSubclass(local.domain, euByDomain)))
    || (partnerId && isRetiredFcPreset(partnerId, inferredDomainSubclass(partner.domain, euByDomain)))) {
    throw Error('This IgG4 cFAE preset has been retired.');
  }
  requireCurrentImport(localId ? state(local, localId) : undefined, mutation.localState);
  requireCurrentImport(partnerId ? state(partner, partnerId) : undefined, mutation.partnerState);
  if (localId === partnerId) return { molecule, warnings: [] };
  if (entry.id !== 'RF' && (!localId || !partnerId) && (localId ?? partnerId) !== IGG4_CFAE_PRESET) {
    throw Error('This Fc design requires a unique complementary chain.');
  }
  const igg4Source = localId === IGG4_CFAE_PRESET ? local : partnerId === IGG4_CFAE_PRESET ? partner : undefined;
  if (igg4Source) {
    const destination = igg4Source === local ? partner : local;
    if ((igg4Source === local ? partnerId : localId) || state(igg4Source, IGG4_CFAE_PRESET) === 'annotation') {
      throw Error('Swapping IgG4 cFAE requires one verified double mutant and one CH3 F405/R409 partner.');
    }
    requireIgg4CfaeWildType(molecule, destination, euByDomain);
  }
  let next = molecule;
  let maps = euByDomain;
  const warnings: string[] = [];
  function swapRoles(roleEntry: FcMutationEntry, a?: string, b?: string) {
    const roles = [[local!, a, b, partner!], [partner!, b, a, local!]] as const;
    const beforeRoles = next;
    for (const [target, oldId, newId, source] of roles) {
      const oldLayer = oldId && state(target, oldId);
      const newLayer = newId && state(source, newId);
      if (oldLayer) requireVerifiedRole(molecule, target, roleEntry, oldLayer);
      const replaceResidues = oldLayer && oldLayer !== 'annotation' && newLayer && newLayer !== 'annotation';
      if (oldId && oldLayer && !replaceResidues) next = setPreset(next, target, oldId, false, oldLayer, maps);
      if (newId && newLayer) next = setPreset(next, target, newId, true, newLayer, maps,
        replaceResidues && oldLayer === 'imported' ? oldId : undefined);
    }
    // Every changed CH3 map was just verified by setPreset. These swaps only substitute,
    // so later steps can reuse the same domain positions inside this transaction.
    if (maps && next.sequences !== beforeRoles.sequences) {
      const updated = new Map(maps);
      for (const target of [local!, partner!]) {
        const id = target.domain.id;
        const prior = beforeRoles.sequences.find(s => s.kind === 'ASEQ' && s.id === id);
        const current = next.sequences.find(s => s.kind === 'ASEQ' && s.id === id);
        const map = id !== undefined ? updated.get(id) : undefined;
        if (map && prior && current && prior.value !== current.value) {
          const sequence = normalizeAseq(current.value)!;
          updated.set(id!, { ...map, residues: map.residues.map(site => ({ ...site, observed: sequence[site.domain_position - 1]! })) });
        }
      }
      maps = updated;
    }
  }
  swapRoles(entry, localId, partnerId);
  if (igg4Source) {
    requireIgg4CfaeWildType(next, targetAt(next, igg4Source.address)!, maps);
    warnings.push(igg4CfaeWarning(igg4Source));
  }
  if (entry.id === 'KiH') {
    const disulfide = entries.find(item => item.id === 'KiH disulfide')!;
    const a = appliedPreset(local, disulfide, state), b = appliedPreset(partner, disulfide, state);
    if (a !== b) swapRoles(disulfide, a, b);
    const rf = entries.find(item => item.id === 'RF')!;
    const leftRf = appliedPreset(local, rf, state), rightRf = appliedPreset(partner, rf, state);
    const oldHole = holeSide([local, partner], state);
    if (leftRf !== rightRf && (oldHole === 0 ? leftRf : oldHole === 1 && rightRf)) {
      swapRoles(rf, leftRf, rightRf);
      warnings.push('RF will move from the former Hole chain to the new Hole chain. This moves the Protein A binding modification with the Hole role.');
    }
  }
  if (entry.id === 'KiH' || entry.id === 'KiH disulfide') next = syncKiHDisulfideBond(molecule, next, [[local, partner]], euByDomain, annotations);
  return { molecule: next, warnings };
}
