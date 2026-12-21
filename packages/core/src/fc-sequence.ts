import type { ChainSequenceSegment } from './chain-sequences.js';
import { constantReferenceSite } from './constant-numbering.js';
import { setDomainMetadata } from './project-domain-metadata.js';
import type { AbmlDomain, AbmlMolecule } from './abml-model.js';
import { getJunctionEdit, resetJunctionEdit } from './junction-annotations.js';
import { adjustAbmlLength } from './abml-edit.js';
import { ABML_PRESETS, areExclusiveAbmlPresets, hasAbmlPreset, setAbmlPreset } from './abml-presets.js';
import { normalizeAseq } from './domain-annotations.js';
import type { BackendEuNumbering } from './domain-annotations.js';
import { getDomainSubclass, setDomainSubclass } from './sequence-metadata.js';
import { HEAVY_REFERENCES, HUMAN_SUBCLASSES, referenceEuPosition } from './sequence-references.js';
import type { HumanSubclass } from './sequence-references.js';

import { chargeRole, fcRuleContains, fcRules as rules, isFc, newFcPairs, ruleAnchorResidue } from './fc-preset-rules.js';
import type { FcDomainKind as Kind, FcRule as Rule } from './fc-preset-rules.js';
import type { MutationCategory } from './mutation-categories.js';

export type FcCategory = MutationCategory;
export interface FcResidueChange {
  readonly junction?: true;
  readonly index: number; readonly eu: number | null; readonly from: string; readonly to: string;
  readonly presetId: string | null; readonly category: FcCategory; readonly origin: 'engineered' | 'observed';
}
/** EU356 is D in the IgG1 G1m1 allotype and E in nG1m1. A bound map can prove the nG1m1
 * background on an otherwise G1m1 (P01857) reference, so availability and ownership both read the
 * evidence-adjusted residue instead of the frozen reference alone. */
function referenceResidues(rule: Rule, sc: HumanSubclass, indexes: readonly number[],
  evidence?: BackendEuNumbering): readonly (string | undefined)[] {
  const sequence = HEAVY_REFERENCES[sc][rule.kind].sequence;
  const allotype = rule.kind === 'CH3' && sc === 'IgG1' && !evidence?.alternate_reference
    && (evidence?.reference_version === 'G1m17,nG1m1' || evidence?.reference_version === 'G1m17,nG1m1 / IGHG1*03');
  return indexes.map((index, j) => allotype && rule.sites[j]!.eu === 356 ? 'E' : sequence[index]);
}

function coordinates(r: Rule, sc: HumanSubclass, evidence?: BackendEuNumbering): number[] | null {
  if (r.supportedSubclasses && !r.supportedSubclasses.includes(sc)) return null;
  const ref = HEAVY_REFERENCES[sc][r.kind].sequence;
  const positions = Array.from(ref, (_,i) => referenceEuPosition(sc, r.kind, i));
  const indexes = r.sites.map(s => positions.indexOf(s.eu));
  const residues = referenceResidues(r, sc, indexes, evidence);
  const anchor = r.deletion === 'n-terminal' ? 0 : ref.length - r.sites.length;
  return indexes.every((i,j) => residues[j] === r.sites[j]!.from && (r.sites[j]!.to !== '' || i === anchor + j)) ? indexes : null;
}
function referenceChars(rule: Rule, sc: HumanSubclass, indexes: readonly number[], evidence?: BackendEuNumbering): string {
  return referenceResidues(rule, sc, indexes, evidence).join('');
}

/** Only a domain with a supplied ASEQ can carry a bound map, so a stale map never
 * reinterprets the frozen reference background of a template projection. */
function suppliedEvidence(m: AbmlMolecule, d: AbmlDomain, eu?: BackendEuNumbering): BackendEuNumbering | undefined {
  return m.sequences.some(record => record.id === d.id && record.kind === 'ASEQ') ? eu : undefined;
}

export function fcPresetCategory(presetId: string, siteName?: string): MutationCategory | undefined {
  if (siteName === undefined && (presetId === 'charge-positive' || presetId === 'charge-negative')) return 'kih';
  return rules.find(rule => rule.id === presetId && (siteName === undefined
    || rule.sites.some(({ from, eu, to }) => `${from}${eu}${to || 'del'}` === siteName)))?.category;
}

/** Detect a full numbered substitution signature without claiming a verified Fc pairing. */
export function matchesFcPresetSubstitutions(presetId: string, eu: BackendEuNumbering): boolean {
  const rule = rules.find(({ id }) => id === presetId);
  if (!rule) return false;
  const subclass = euReferenceSubclass(eu.reference);
  if (rule.supportedSubclasses && (!subclass || !coordinates(rule, subclass, eu))) return false;
  if (presetId === 'cFAE-R409K') return false;
  if (presetId === 'cFAE-K409R' || presetId === 'cFAE-F405L') {
    if (!['P01857', 'P01857-1', 'Y14737'].includes(eu.reference)) return false;
  }
  return rule.sites.every(({ eu: position, from, to }) => eu.substitutions.some(site =>
    site.eu === position && site.insertion === undefined && site.reference === from && site.observed === to));
}

export function fcPresetSupportedSubclasses(presetId: string): readonly HumanSubclass[] {
  const rule = rules.find(rule => rule.id === presetId);
  return rule ? HUMAN_SUBCLASSES.filter(sc => coordinates(rule, sc)) : HUMAN_SUBCLASSES;
}

export function isRetiredFcPreset(presetId: string, subclass: HumanSubclass | null): boolean {
  return presetId === 'cFAE-R409K' || (presetId === 'cFAE-F405L' && subclass === 'IgG4');
}

function euReferenceSubclass(reference: string | undefined): HumanSubclass | undefined {
  if (reference === 'P01857' || reference === 'P01857-1') return 'IgG1';
  if (reference === 'Y14737') return 'IgG1(REM)';
  if (reference === 'P01861' || reference === 'P01861-1') return 'IgG4';
  return undefined;
}

function subclassForDomain(d: AbmlDomain, eu: BackendEuNumbering | undefined): HumanSubclass | null {
  if (d.metadata?.subclass !== undefined) return getDomainSubclass(d);
  return eu && !eu.alternate_reference ? euReferenceSubclass(eu.reference) ?? null : null;
}

export function inferredDomainSubclass(d: AbmlDomain, euByDomain?: ReadonlyMap<number, BackendEuNumbering>): HumanSubclass | null {
  return subclassForDomain(d, d.id === undefined || d.split !== undefined ? undefined : euByDomain?.get(d.id));
}

function verifyEuReference(sc: HumanSubclass, eu: BackendEuNumbering | undefined) {
  if (!eu) return;
  const referenceSubclass = euReferenceSubclass(eu.reference);
  if (referenceSubclass !== sc) {
    throw Error(`Sequence EU reference is ${referenceSubclass ? `${referenceSubclass} (${eu.reference})` : eu.reference}, not ${sc}.`);
  }
}

interface Mark { rule: Rule; sc: HumanSubclass; mode: 'aseq' | 'ref'; owned: readonly number[]; fromChars: string; annotation: boolean }
function marks(d: AbmlDomain, eu?: BackendEuNumbering) {
  const list: Mark[] = [];
  let invalid = false;
  for (const { preset, subclass: sc, mode, owned, fromChars, annotation } of d.metadata?.fcEdits ?? []) {
    const rule = rules.find(candidate => candidate.id === preset && candidate.kind === d.type);
    const coords = rule && coordinates(rule, sc, mode === 'aseq' ? eu : undefined);
    if (!rule || !coords || list.some(mark => mark.rule.id === preset)
      || new Set(owned).size !== owned.length || owned.some(index => index < 0 || index >= rule.sites.length)
      || !/^[A-Z]+$/.test(fromChars) || fromChars.length !== rule.sites.length
      || ((mode === 'ref' || rule.deletion) && (owned.length !== rule.sites.length || fromChars !== referenceChars(rule, sc, coords)))
      || rule.sites.some(({ to }, i) => (fromChars[i] !== to) !== owned.includes(i))) {
      invalid = true;
      continue;
    }
    list.push({ rule, sc, mode, owned, fromChars, annotation });
  }
  return { list, invalid };
}
export function hasFcPresetEdit(d:AbmlDomain, presetId:string, eu?:BackendEuNumbering):boolean {
  const m=marks(d,eu); return !m.invalid && m.list.some(x=>x.rule.id===presetId);
}

/** Does this rule's reference background hold for the domain, including a bound nG1m1 map? */
export function fcPresetMatchesReference(d: AbmlDomain, presetId: string, eu?: BackendEuNumbering): boolean {
  const rule = rules.find(candidate => candidate.id === presetId && candidate.kind === d.type);
  const sc = subclassForDomain(d, eu);
  return Boolean(rule && sc && coordinates(rule, sc, eu));
}
type ResolveCoordinates = (rule: Rule, edited: boolean) => readonly number[] | null;

function ownedCoordinates(list: readonly Mark[], sc: HumanSubclass, supplied: boolean, sequence: string, resolve: ResolveCoordinates) {
  const result = new Map<Mark, readonly number[]>();
  const reserved = new Map<number, string>();
  const owners = new Set<number>();
  for (const mark of list) {
    const coords = resolve(mark.rule, supplied);
    if (mark.sc !== sc || mark.mode !== (supplied ? 'aseq' : 'ref') || !coords
      || coords.some((i, j) => (reserved.has(i) && reserved.get(i) !== mark.rule.sites[j]!.to)
        || (sequence[i] ?? '') !== (supplied ? mark.rule.sites[j]!.to : mark.fromChars[j]))
      || supplied && mark.owned.some(j => owners.has(coords[j]!))) {
      throw Error(`Stale or conflicting ${mark.rule.id} ownership.`);
    }
    for (const [j, i] of coords.entries()) reserved.set(i, mark.rule.sites[j]!.to);
    for (const j of mark.owned) owners.add(coords[j]!);
    result.set(mark, coords);
  }
  return result;
}

/** Project managed edits only on the exact frozen reference, not on supplied ASEQ. */
export function inspectFcSequence(d: AbmlDomain, sequence: string, supplied: boolean, _terminal = true): { sequence: string; changes: FcResidueChange[]; mutationWarnings: string[] } {
  const result = { sequence, changes: [] as FcResidueChange[], mutationWarnings: [] as string[] };
  const sc = getDomainSubclass(d), kind = d.type;
  if (supplied || !isFc(kind) || !sc || d.split !== undefined) return result;
  const { list, invalid } = marks(d);
  if (invalid) result.mutationWarnings.push('Unrecognized or duplicate Fc edit metadata; no changes projected.');
  if (invalid || sequence !== HEAVY_REFERENCES[sc][kind].sequence) return result;
  try {
    const owned = ownedCoordinates(list, sc, false, sequence, rule => coordinates(rule, sc));
    const chars = Array.from(sequence);
    for (const [mark, coords] of owned) for (const [j, index] of coords.entries()) {
      const { to } = mark.rule.sites[j]!;
      const from = mark.fromChars[j]!;
      if (chars[index] === to) continue;
      chars[index] = to;
      result.changes.push({ index, eu: null, from, to, category: mark.rule.category, presetId: mark.rule.id, origin: 'engineered' });
    }
    result.sequence = chars.join('');
    result.changes.sort((a, b) => a.index - b.index);
  } catch (error) {
    result.mutationWarnings.push(`${(error as Error).message} No changes projected.`);
  }
  return result;
}
function replace(m:AbmlMolecule,chain:number,index:number,d:AbmlDomain,aseq?:string):AbmlMolecule {
  return {...m,chains:m.chains.map((c,i)=>i!==chain?c:{...c,domains:c.domains.map((old,j)=>j===index?d:old)}),
    sequences:aseq===undefined ? m.sequences : m.sequences.map(s=>s.id===d.id && s.kind==='ASEQ'?{...s,value:aseq}:s)};
}
function withoutMark(d:AbmlDomain,m:Mark) {
  const preset=ABML_PRESETS.find(p=>p.id===m.rule.id)!;
  const domain=m.annotation?setAbmlPreset(d,preset,false):d;
  const fcEdits = domain.metadata?.fcEdits?.filter(edit => edit.preset !== m.rule.id);
  return setDomainMetadata(domain, { fcEdits: fcEdits?.length ? fcEdits : undefined });
}
function suppliedCoordinates(sequence: string, eu: BackendEuNumbering | undefined, sc: HumanSubclass): ResolveCoordinates {
  if (!eu) throw Error('Verified backend EU numbering is required to edit a supplied ASEQ.');
  const sites = new Map<number, BackendEuNumbering['residues'][number]>();
  const occupied = new Set<number>();
  // The async binder validates the fingerprint/dependencies. Recheck every observed residue
  // against this transaction's input before reading any coordinate; never use chain_position.
  if (eu.unnumbered !== sequence.length - eu.residues.length) throw Error('Stale backend EU numbering for the current ASEQ.');
  for (const site of eu.residues) {
    if (sequence[site.domain_position - 1] !== site.observed || sites.has(site.eu) || occupied.has(site.domain_position)) {
      throw Error('Stale or conflicting backend EU numbering for the current ASEQ.');
    }
    sites.set(site.eu, site);
    occupied.add(site.domain_position);
  }
  const reference = HEAVY_REFERENCES[sc];
  return (rule, edited) => {
    const indexes: number[] = [];
    const frozenPositions = coordinates(rule, sc, eu);
    if (!frozenPositions) return null;
    const references = referenceChars(rule, sc, frozenPositions, eu);
    const run = rule.deletion && rule.sites.length;
    for (const [j, { eu: position, from: allowed, to }] of rule.sites.entries()) {
      const from = references[j];
      if (allowed !== from) return null;
      const site = sites.get(position);
      if (to === '' && run && edited) {
        // A missing label is not proof of deletion. Require an explicit deletion record per
        // position plus a verified flanking anchor; do not guess from the ASEQ length.
        const deleted = eu.deletions.filter(entry => entry.eu === position);
        if (site || deleted.length !== 1 || deleted[0]!.reference !== from
          || deleted[0]!.name !== `${from}${position}del`) return null;
        indexes.push(sequence.length);
      } else {
        // An unedited deletion run must still occupy its own end of the physical ASEQ.
        const expected = rule.deletion === 'n-terminal' ? j + 1 : sequence.length - run! + 1 + j;
        if (!site || site.reference !== from || (to === '' && site.domain_position !== expected)) return null;
        indexes.push(site.domain_position - 1);
      }
    }
    if (run && edited) {
      const kindPositions = Array.from(reference[rule.kind].sequence, (_, i) => referenceEuPosition(sc, rule.kind, i));
      const expected = ruleAnchorResidue(rule, reference[rule.kind].sequence, kindPositions);
      const anchorEu = rule.deletion === 'n-terminal' ? rule.sites.at(-1)!.eu + 1 : rule.sites[0]!.eu - 1;
      const anchor = sites.get(anchorEu);
      const position = rule.deletion === 'n-terminal' ? 1 : sequence.length;
      if (!expected || anchor?.domain_position !== position || anchor.reference !== expected
        || anchor.observed !== expected) return null;
    }
    return indexes;
  };
}

/** Attribute changes only when the bound backend map proves the current managed signature. */
export function inspectSuppliedFcOwnership(d: AbmlDomain, sequence: string, eu: BackendEuNumbering | undefined, _terminal = true): readonly FcResidueChange[] {
  const sc = subclassForDomain(d, eu);
  const { list, invalid } = marks(d, eu);
  if (!eu || !sc || d.split !== undefined || !list.length || invalid) return [];
  try {
    verifyEuReference(sc, eu);
    const owned = ownedCoordinates(list, sc, true, sequence, suppliedCoordinates(sequence, eu, sc));
    return Array.from(owned).flatMap(([mark, coords]) => mark.owned.map(j => ({
      index: coords[j]!, ...mark.rule.sites[j]!, from: mark.fromChars[j]!, presetId: mark.rule.id, category: mark.rule.category, origin: 'engineered' as const,
    }))).sort((a, b) => a.index - b.index);
  } catch {
    return [];
  }
}

function residueSource(m: AbmlMolecule, d: AbmlDomain, sc: HumanSubclass, kind: Kind, eu?: BackendEuNumbering) {
  if (d.split !== undefined || (d.id !== undefined && m.chains.flatMap(c => c.domains).filter(x => x.id === d.id).length !== 1)) throw Error('Ambiguous or split domain ID');
  const records = m.sequences.filter(s => s.id === d.id && s.kind === 'ASEQ');
  if (records.length > 1) throw Error('Duplicate ASEQ records');
  const supplied = records.length === 1;
  const sequence = supplied ? normalizeAseq(records[0]!.value) : HEAVY_REFERENCES[sc][kind].sequence;
  if (!sequence) throw Error('Invalid supplied ASEQ');
  const lengths = d.commentGroups.flat().filter(c => c.key === 'LENGTH');
  if (lengths.length && (lengths.length !== 1 || !/^\d+$/.test(lengths[0]!.value.trim()) || Number(lengths[0]!.value) !== sequence.length)) throw Error('Conflicting domain LENGTH');
  if (supplied) verifyEuReference(sc, eu);
  const resolve: ResolveCoordinates = supplied ? suppliedCoordinates(sequence, eu, sc) : rule => coordinates(rule, sc);
  return { sequence, supplied, resolve };
}

export function hasVerifiedFcPresetEdit(molecule: AbmlMolecule, domain: AbmlDomain, id: string, eu?: BackendEuNumbering): boolean {
  const { list, invalid } = marks(domain, eu);
  const mark = list.find(candidate => candidate.rule.id === id);
  if (invalid || !mark || eu?.alternate_reference) return false;
  try {
    const { sequence, supplied, resolve } = residueSource(molecule, domain, mark.sc, mark.rule.kind, eu);
    return ownedCoordinates(list, mark.sc, supplied, sequence, resolve).has(mark);
  } catch {
    return false;
  }
}

const chargeRules = rules.filter(rule => chargeRole(rule.id));
const isChargeRole = (id: string): boolean => chargeRules.some(rule => rule.id === id);
const cfaeRules = rules.filter(rule => rule.id.startsWith('cFAE-'));
const isCfaeRole = (id: string): boolean => cfaeRules.some(rule => rule.id === id);
export const IGG4_CFAE_PRESET = 'cFAE-F405L-R409K';
const igg4CfaeRule = cfaeRules.find(rule => rule.id === IGG4_CFAE_PRESET)!;

/** Read a site only from the active frozen projection or a sequence-checked, unambiguous EU map. */
export function readFcResidue(molecule: AbmlMolecule, domain: AbmlDomain, position: number,
  eu?: BackendEuNumbering): string | undefined {
  const sc = subclassForDomain(domain, eu);
  if (!sc || !isFc(domain.type) || eu?.alternate_reference) return undefined;
  const kind = domain.type;
  try {
    const { sequence, supplied } = residueSource(molecule, domain, sc, kind, eu);
    if (supplied) return eu?.residues.find(site => site.eu === position && !site.insertion)?.observed;
    const index = Array.from(sequence, (_, i) => referenceEuPosition(sc, kind, i)).indexOf(position);
    const current = inspectFcSequence(domain, sequence, false);
    return current.mutationWarnings.length ? undefined : current.changes.find(change => change.index === index)?.to ?? sequence[index];
  } catch {
    return undefined;
  }
}

export function hasIgg4CfaeWildTypeSites(molecule: AbmlMolecule, domain: AbmlDomain, eu?: BackendEuNumbering): boolean {
  if (domain.type !== 'CH3' || subclassForDomain(domain, eu) !== 'IgG4' || eu?.alternate_reference) return false;
  try {
    const { sequence, supplied, resolve } = residueSource(molecule, domain, 'IgG4', 'CH3', eu);
    const positions = resolve(igg4CfaeRule, false);
    if (!positions) return false;
    const current = inspectFcSequence(domain, sequence, supplied);
    return !current.mutationWarnings.length && positions.every((index, j) => current.sequence[index] === igg4CfaeRule.sites[j]!.from);
  } catch {
    return false;
  }
}

function importedCoordinates(r: Rule, eu: BackendEuNumbering | undefined, sequence: string, resolve: ResolveCoordinates,
  owned: ReadonlyMap<Mark, readonly number[]>, domain?: AbmlDomain): readonly number[] | null {
  if (!eu || eu.alternate_reference) return null;
  const preset = ABML_PRESETS.find(({ id }) => id === r.id);
  if (isRetiredFcPreset(r.id, euReferenceSubclass(eu.reference) ?? null)
    && !(domain && preset && hasAbmlPreset(domain, preset))) return null;
  // The same change can occur outside the design it names: an ART-S3 substitution without its
  // complementary partner, or a crossed heavy chain that lacks EU 216-220 because its CH1 and the
  // Fab cysteine sit on the partner chain. Import these roles only once the service verified them.
  if ((chargeRole(r.id)?.family === 'ARTS3' || r.id === 'IHH-AAA-CH3' || r.id === 'H-upper-del'
    || /^(?:QL|LPLIL)-CH[23]$/.test(r.id))
    && !eu.presets?.includes(r.id)) return null;
  const coords = resolve(r, true);
  if (!coords || coords.some((i, j) => (sequence[i] ?? '') !== r.sites[j]!.to)) return null;
  // Match the backend's precedence, including the ART-Ig (+) signature that is
  // a subset of DD–KK (+). Only one charge role may be active on each domain.
  const chargeIndex = chargeRules.indexOf(r);
  if (chargeIndex >= 0 && chargeRules.slice(0, chargeIndex).some(rule => importedCoordinates(rule, eu, sequence, resolve, owned))) return null;
  if (isCfaeRole(r.id) && r.id !== IGG4_CFAE_PRESET && cfaeRules.some(other => other !== r && resolve(other, true)?.every((i, j) =>
    sequence[i] === other.sites[j]!.to))) return null;
  if (r.id !== 'QL-CH3' && rules.some(rule => fcRuleContains(rule, r)
    && importedCoordinates(rule, eu, sequence, resolve, owned, domain))) return null;
  // A managed edit can supply a compatible shared site, but it cannot be treated as an
  // independent imported preset when it supplies the whole signature.
  if (coords.every(i => [...owned.values()].some(sites => sites.includes(i)))) return null;
  return coords;
}

export function hasImportedFcPreset(m: AbmlMolecule, chain: number, index: number, id: string, eu?: BackendEuNumbering): boolean {
  const d = m.chains[chain]?.domains[index];
  const r = rules.find(rule => rule.id === id && rule.kind === d?.type);
  if (!r || !d || !eu) return false;
  const sc = subclassForDomain(d, eu);
  const { list, invalid } = marks(d, eu);
  if (!sc || !coordinates(r, sc, eu) || invalid) return false;
  try {
    const { sequence, supplied, resolve } = residueSource(m, d, sc, r.kind, eu);
    return supplied && Boolean(importedCoordinates(r, eu, sequence, resolve, ownedCoordinates(list, sc, true, sequence, resolve), d));
  } catch {
    return false;
  }
}

function ensureEditable(m: AbmlMolecule, d: AbmlDomain) {
  if (m.sequences.some(s => s.id === d.id && s.kind === 'DSEQ')) throw Error('Updating residues would leave a potentially conflicting DSEQ');
}

/** A deletion run is restored as a block at its own end; coordinates of removed residues are
 * deliberately out of range, so they cannot be written back one index at a time. */
function restoreRun(rule: Rule, run: readonly string[], chars: string[]): void {
  if (rule.deletion === 'n-terminal') chars.unshift(...run);
  else chars.push(...run);
}

function retainSharedEdit(domain: AbmlDomain, rule: Rule, index: number, from: string): AbmlDomain | undefined {
  const site = rule.sites[index]!;
  const edits = domain.metadata?.fcEdits ?? [];
  for (const edit of edits) {
    if (edit.preset === rule.id) continue;
    const peer = rules.find(candidate => candidate.id === edit.preset);
    const position = peer?.sites.findIndex(other => other.eu === site.eu && other.to === site.to) ?? -1;
    if (position < 0) continue;
    if (edit.owned.includes(position)) return domain;
    const fromChars = Array.from(edit.fromChars);
    fromChars[position] = from;
    return setDomainMetadata(domain, { fcEdits: edits.map(other => other === edit
      ? { ...edit, owned: [...edit.owned, position].sort((a, b) => a - b), fromChars: fromChars.join('') } : other) });
  }
  return undefined;
}

function resetMark(d: AbmlDomain, mark: Mark, coords: readonly number[], chars: string[], supplied: boolean) {
  if (supplied) {
    if (mark.rule.deletion) restoreRun(mark.rule, mark.owned.map(j => mark.fromChars[j]!), chars);
    else for (const j of mark.owned) {
      const retained = retainSharedEdit(d, mark.rule, j, mark.fromChars[j]!);
      if (retained) d = retained;
      else chars[coords[j]!] = mark.fromChars[j]!;
    }
  }
  return withoutMark(d, mark);
}

function replaceEdit(m: AbmlMolecule, chain: number, index: number, d: AbmlDomain, sequence: string, chars: string[], supplied: boolean) {
  const edited = chars.join('');
  const sized = supplied && edited.length !== sequence.length ? adjustAbmlLength(d, sequence.length, edited.length) : d;
  return replace(m, chain, index, sized, supplied ? edited : undefined);
}

/** Terminal deletions fail when the supplied sequence already lacks, or cannot verify, the residues they remove. */
const MISSING_TERMINUS: Readonly<Record<string, string>> = {
  K447del: 'EU K447 is absent or not verified at the end of the supplied CH3 sequence',
  GKdel: 'EU G446/K447 are absent or not verified at the end of the supplied CH3 sequence',
  'H-upper-del': 'EU E216–C220 are absent or not verified at the start of the supplied hinge sequence',
};

/** Immutable one-domain transaction. Supplied ASEQ edits require an already bound backend map. */
export function applyFcPreset(m: AbmlMolecule, chainIndex: number, domainIndex: number, presetId: string, enabled: boolean,
  eu?: BackendEuNumbering, replaceImportedId?: string, onOverride?: (notes: readonly string[]) => void): AbmlMolecule {
  const d = m.chains[chainIndex]?.domains[domainIndex];
  const r = rules.find(r => r.id === presetId && r.kind === d?.type);
  if (!r || !d) throw Error('No supported residue-level rule for this preset and domain');
  const evidence = suppliedEvidence(m, d, eu);
  const sc = subclassForDomain(d, eu), mk = marks(d, evidence);
  if (!sc || mk.invalid) throw Error('Import sequences with a supported subclass and resolve Fc edit metadata first');
  if (!coordinates(r, sc, evidence)) {
    const label = fcPresetSupportedSubclasses(r.id).join(' / ');
    throw Error(`${label} only (current: ${sc}) — incompatible reference residues for ${r.id}.`);
  }
  const { sequence, supplied, resolve } = residueSource(m, d, sc, r.kind, eu);
  const owned = ownedCoordinates(mk.list, sc, supplied, sequence, resolve);
  const mark = mk.list.find(e => e.rule.id === presetId);
  const imported = supplied && importedCoordinates(r, eu, sequence, resolve, owned, d);
  if (enabled && (mark || imported) && !replaceImportedId) return m;
  if (enabled && r.id.startsWith('LPLIL-')) throw Error('This Fc design is recognized on import.');
  if (enabled && (r.id === 'RF' || r.id === 'IHH-AAA-CH3')) {
    const at435 = readFcResidue(m, d, 435, eu);
    const other = r.id === 'RF' ? 'IHH-AAA-CH3' : 'RF';
    if (at435 === (r.id === 'RF' ? 'A' : 'R') || hasAbmlPreset(d, ABML_PRESETS.find(preset => preset.id === other)!)) {
      throw Error('EU 435 is incompatible with both IHH-AAA and RF. Remove the existing modification first.');
    }
  }
  if (enabled && isRetiredFcPreset(presetId, sc)) throw Error('This IgG4 cFAE preset has been retired.');
  if (enabled && presetId === IGG4_CFAE_PRESET && !hasIgg4CfaeWildTypeSites(m, d, eu)) {
    throw Error('IgG4 cFAE requires verified CH3 F405/R409 before applying the double mutation.');
  }
  if (!enabled && !mark && !imported) return m;
  ensureEditable(m, d);
  const chars = Array.from(sequence);
  let domain = d;
  function resetImported(rule: Rule, coords: readonly number[]) {
    const fromChars = referenceChars(rule, sc!, coordinates(rule, sc!, evidence)!, eu);
    if (rule.deletion) restoreRun(rule, Array.from(fromChars), chars);
    else for (const [j, i] of coords.entries()) {
      const sharedByImport = rules.some(other => other.id !== rule.id && eu?.presets?.includes(other.id)
        && (other.id === 'QL-CH3' || !fcRuleContains(rule, other))
        && !fcRuleContains(other, rule) && other.sites.some(site => site.eu === rule.sites[j]!.eu && site.to === rule.sites[j]!.to)
        && importedCoordinates(other, eu, sequence, resolve, owned, d));
      if (sharedByImport) continue;
      const retained = retainSharedEdit(domain, rule, j, fromChars[j]!);
      if (retained) domain = retained;
      else chars[i] = fromChars[j]!;
    }
    for (const candidate of rules) {
      if (candidate.kind !== rule.kind || !candidate.sites.some(site => rule.sites.some(other => other.eu === site.eu))) continue;
      const preset = ABML_PRESETS.find(p => p.id === candidate.id)!;
      if (!hasAbmlPreset(domain, preset)) continue;
      const actual = resolve(candidate, true);
      const matched = actual?.every((i, j) => (sequence[i] ?? '') === candidate.sites[j]!.to);
      if (candidate.id === rule.id || matched && actual?.some((i, j) => (chars[i] ?? '') !== candidate.sites[j]!.to)) {
        domain = setAbmlPreset(domain, preset, false);
      }
    }
  }
  if (!enabled) {
    if (mark) domain = resetMark(d, mark, owned.get(mark)!, chars, supplied);
    else if (imported) resetImported(r, imported);
    return replaceEdit(m, chainIndex, domainIndex, domain, sequence, chars, supplied);
  }
  if (replaceImportedId) {
    const previous = rules.find(rule => rule.id === replaceImportedId && rule.kind === r.kind && rule.id !== r.id);
    const previousCoords = previous && supplied && importedCoordinates(previous, eu, sequence, resolve, owned);
    if (!previous || !previousCoords) throw Error(`Cannot verify imported ${replaceImportedId} for replacement.`);
    resetImported(previous, previousCoords);
  }

  const coords = resolve(r, false);
  if (!coords) throw Error(MISSING_TERMINUS[r.id] ?? `Backend EU numbering does not verify all reference residues for ${r.id}`);
  // Work from the original verified coordinates throughout the transaction. Rival substitutions
  // do not shift positions, so they can be reset locally without reusing a map against edited ASEQ.
  const conflicts = (other: Rule): boolean => other.id !== r.id && other.kind === r.kind && (
    areExclusiveAbmlPresets(other.id, r.id)
    || newFcPairs.some(pair => pair.some(id => id === r.id) && pair.some(id => id === other.id))
    || other.sites.some(site => r.sites.some(next => site.eu === next.eu && (site.to !== next.to || !site.to))));
  for (const [rival, positions] of owned) {
    if (!conflicts(rival.rule)) continue;
    const current = marks(domain, evidence).list.find(mark => mark.rule.id === rival.rule.id)!;
    domain = resetMark(domain, current, positions, chars, supplied);
    if (r.id === 'P329G' && rival.rule.id === 'LALAPG') {
      // Selecting P329G alone also drops any LALA substitutions inherited by the managed edit.
      const reference = referenceChars(rival.rule, sc, coordinates(rival.rule, sc)!);
      for (const [j, site] of rival.rule.sites.entries()) {
        if (site.eu !== 329 && chars[positions[j]!] === site.to) chars[positions[j]!] = reference[j]!;
      }
      domain = setAbmlPreset(domain, ABML_PRESETS.find(preset => preset.id === 'LALA')!, false);
    }
  }
  const retainedImports = new Set<string>();
  for (const other of rules.filter(conflicts)) {
    const preset = ABML_PRESETS.find(p => p.id === other.id)!;
    const otherImported = supplied && importedCoordinates(other, eu, sequence, resolve, owned, d);
    if (other.id === replaceImportedId) continue;
    if (otherImported) {
      // Charge and cFAE designs are alternative roles, not independent substitutions.
      if (isChargeRole(r.id) && isChargeRole(other.id) || isCfaeRole(r.id) && isCfaeRole(other.id)) resetImported(other, otherImported);
      // For other imported substitutions, retain their original note for Remove,
      // which restores the prior residues. That note alone does not verify a conflicting edit.
      else retainedImports.add(other.id);
      continue;
    }
    if (hasAbmlPreset(domain, preset)) throw Error(`Conflicting annotation: ${other.id}`);
  }
  const reference = referenceChars(r, sc, coordinates(r, sc, evidence)!, supplied ? eu : undefined);
  const fromChars = coords.map(i => chars[i]!).join('');
  const overrides: string[] = [];
  const bits = coords.map((i, j) => {
    const { to, eu } = r.sites[j]!;
    const prior = chars[i]!;
    if (prior !== reference[j] && prior !== to) {
      if (!to && eu !== 447) throw Error(`Cannot delete EU ${eu}. Check the current residue.`);
      if (!to) throw Error(`Conflicting residue at EU ${eu}; K447del requires terminal lysine.`);
      // The start residue is neither the reference nor the target, so the recorded change is
      // prior→to, not the reference→to this preset is named for. Name both so the caller can say so.
      overrides.push(`${prior}${eu}${to} instead of ${reference[j]}${eu}${to}`);
    }
    chars[i] = to;
    return prior === to ? '0' : '1';
  });
  const sharedQl = r.id === 'QL-CH3' && (mk.list.some(mark => mark.rule.id === 'LS')
    || importedCoordinates(rules.find(rule => rule.id === 'LS')!, eu, sequence, resolve, owned, d));
  if (supplied && !bits.includes('1') && !sharedQl) throw Error(`The supplied ASEQ already has ${r.id} but its imported state cannot be verified unambiguously.`);
  const preset = ABML_PRESETS.find(p => p.id === presetId)!, annotation = !hasAbmlPreset(domain, preset);
  const next = annotation ? setAbmlPreset(domain, preset, true, retainedImports) : domain;
  if (overrides.length) onOverride?.(overrides);
  return replaceEdit(m, chainIndex, domainIndex, setDomainMetadata(next, { fcEdits: [...next.metadata?.fcEdits ?? [], {
    preset: r.id, subclass: sc, mode: supplied ? 'aseq' : 'ref', owned: bits.flatMap((bit, index) => bit === '1' ? [index] : []), fromChars, annotation,
  }] }), sequence, chars, supplied);
}

/** Stage a chain-wide subclass change. Compatible frozen edits are rescoped, and supplied
 * residues are never reset without verified old ownership. Maps refer to the input molecule. */
export function reviewFcSubclass(molecule: AbmlMolecule, chainIndex: number, subclass: HumanSubclass | null, euByDomainId?: ReadonlyMap<number, BackendEuNumbering>): { molecule: AbmlMolecule; conflicts: readonly string[] } {
  let m = molecule;
  const conflicts: string[] = [];
  const chain = m.chains[chainIndex];
  if (!chain) throw Error('Unknown chain');
  for (const [i, original] of chain.domains.entries()) {
    const sc = inferredDomainSubclass(original, euByDomainId);
    if ((!isFc(original.type) && original.type !== 'CH1') || getDomainSubclass(original) === subclass) continue;
    if (sc === subclass) {
      m = replace(m, chainIndex, i, setDomainSubclass(original, subclass));
      continue;
    }
    if (original.type === 'CH1' && getJunctionEdit(original) && !m.sequences.some(s => s.kind === 'ASEQ' && s.id === original.id)) {
      conflicts.push(`Junction on CH1 (${i+1}) uses the previous subclass reference`);
      m = resetJunctionEdit(m, chainIndex, i, original);
    }
    const originalEvidence = original.id === undefined ? undefined : euByDomainId?.get(original.id);
    const { list, invalid } = marks(original, suppliedEvidence(m, original, originalEvidence));
    if (invalid) throw Error('Resolve malformed Fc edit metadata before changing subclass');
    const keep: Rule[] = [];
    if (list.length && isFc(original.type)) {
      if (!sc) throw Error('Import sequences with a supported subclass and resolve Fc edit metadata first');
      const { sequence, supplied, resolve } = residueSource(m, original, sc, original.type, originalEvidence);
      const owned = ownedCoordinates(list, sc, supplied, sequence, resolve);
      ensureEditable(m, original);
      const chars = Array.from(sequence);
      let domain = original;
      for (const [mark, coords] of owned) {
        if (!supplied && subclass && !isRetiredFcPreset(mark.rule.id, subclass) && coordinates(mark.rule, subclass)) keep.push(mark.rule);
        else conflicts.push(`${mark.rule.id} on ${original.type} (${i+1})`);
        domain = resetMark(domain, mark, coords, chars, supplied);
      }
      m = replaceEdit(m, chainIndex, i, domain, sequence, chars, supplied);
    }
    m = replace(m, chainIndex, i, setDomainSubclass(m.chains[chainIndex]!.domains[i]!, subclass));
    for (const rule of keep) m = applyFcPreset(m, chainIndex, i, rule.id, true);
  }
  return { molecule: m, conflicts };
}

const aminoAcid = /^[ACDEFGHIKLMNPQRSTVWY]$/;
const sequonPattern = /^N[ACDEFGHIKLMNQRSTVWY][ST]$/;

export function fcN297Site(segment: ChainSequenceSegment): {
  readonly position: number; readonly present: boolean;
} | undefined {
  const { domain, eu, sequence } = segment;
  if (domain.type !== 'CH2' || domain.split !== undefined || !eu || !sequence
    || constantReferenceSite(eu.reference.accession, 'CH2', 297)?.reference !== 'N') return undefined;
  const index = eu.residues.find(site => site.eu === 297 && site.reference === 'N')?.domainPosition;
  if (index === undefined) return undefined;
  return n297Sequon(sequence, index);
}

export function n297Sequon(sequence: string, index: number) {
  const motif = sequence.slice(index - 1, index + 2);
  if (motif.length !== 3 || [...motif].some(residue => !aminoAcid.test(residue))) return undefined;
  return { position: index, present: sequonPattern.test(motif) };
}
