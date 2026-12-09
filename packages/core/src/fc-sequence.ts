import type { AbmlDomain, AbmlMolecule } from './abml-model.js';
import { getJunctionEdit, resetJunctionEdit } from './junction-annotations.js';
import { adjustAbmlLength, newAbmlComment } from './abml-edit.js';
import { ABML_PRESETS, areExclusiveAbmlPresets, hasAbmlPreset, setAbmlPreset } from './abml-presets.js';
import { normalizeAseq } from './domain-annotations.js';
import type { BackendEuNumbering } from './domain-annotations.js';
import { updateReferenceFabBond } from './reference-disulfides.js';
import { getDomainSubclass, hasMetadata, setDomainSubclass, subclassKey } from './sequence-metadata.js';
import { HEAVY_REFERENCES, HUMAN_SUBCLASSES, referenceEuPosition } from './sequence-references.js';
import type { HumanSubclass } from './sequence-references.js';

import { fcRules as rules, isFc } from './fc-preset-rules.js';
import type { FcDomainKind as Kind, FcRule as Rule } from './fc-preset-rules.js';
import type { MutationCategory } from './mutation-categories.js';

export type FcCategory = MutationCategory;
export interface FcResidueChange {
  readonly junction?: true;
  readonly index: number; readonly eu: number | null; readonly from: string; readonly to: string;
  readonly presetId: string | null; readonly category: FcCategory; readonly origin: 'engineered' | 'observed';
}
const allowsReference = (from: string, residue: string | undefined): boolean =>
  residue !== undefined && from.split('/').includes(residue);

function coordinates(r: Rule, sc: HumanSubclass): number[] | null {
  if (r.supportedSubclasses && !r.supportedSubclasses.includes(sc)) return null;
  const ref = HEAVY_REFERENCES[sc][r.kind].sequence;
  const positions = Array.from(ref, (_,i) => referenceEuPosition(sc, r.kind, i));
  const indexes = r.sites.map(s => positions.indexOf(s.eu));
  return indexes.every((i,j) => allowsReference(r.sites[j]!.from, ref[i]) && (r.sites[j]!.to !== '' || i === ref.length - 1)) ? indexes : null;
}
function referenceChars(rule: Rule, sc: HumanSubclass, indexes: readonly number[], evidence?: BackendEuNumbering): string {
  const sequence = HEAVY_REFERENCES[sc][rule.kind].sequence;
  // The two versions share the same CH3 reference residue at EU 356.
  const allotype = rule.kind === 'CH3' && sc === 'IgG1' && !evidence?.alternate_reference
    && (evidence?.reference_version === 'G1m17,nG1m1' || evidence?.reference_version === 'G1m17,nG1m1 / IGHG1*03');
  return indexes.map((index, j) => allotype && rule.sites[j]!.eu === 356 ? 'E' : sequence[index]!).join('');
}

export function fcPresetCategory(presetId: string, siteName?: string): MutationCategory | undefined {
  if (siteName === undefined && (presetId === 'charge-positive' || presetId === 'charge-negative')) return 'kih';
  return rules.find(rule => rule.id === presetId && (siteName === undefined
    || rule.sites.some(({ from, eu, to }) => from.split('/').some(residue => `${residue}${eu}${to || 'del'}` === siteName))))?.category;
}

/** Detect a full numbered substitution signature without claiming a verified Fc pairing. */
export function matchesFcPresetSubstitutions(presetId: string, eu: BackendEuNumbering): boolean {
  const rule = rules.find(({ id }) => id === presetId);
  if (!rule) return false;
  if (presetId === 'cFAE-R409K') return false;
  if (presetId === 'cFAE-K409R' || presetId === 'cFAE-F405L') {
    if (!['P01857', 'P01857-1', 'Y14737'].includes(eu.reference)) return false;
  }
  return rule.sites.every(({ eu: position, from, to }) => eu.substitutions.some(site =>
    site.eu === position && site.insertion === undefined && allowsReference(from, site.reference) && site.observed === to));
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
  if (hasMetadata(d, subclassKey)) return getDomainSubclass(d);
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

const prefix = '@MultiAb:fcEdit:';
interface Mark { rule:Rule; sc:HumanSubclass; mode:'aseq'|'ref'; owned:number[]; fromChars:string; annotation:boolean; raw:string }
function marks(d:AbmlDomain) {
  const list:Mark[] = []; let invalid=false;
  for (const c of d.commentGroups.flat()) {
    if (c.key !== 'NOTE' || !c.value.trim().startsWith(prefix)) continue;
    const raw = c.value.trim();
    const [version, subclass, id, mode, bits, ann, ...extra] = raw.slice(prefix.length).split(':');
    const sc = HUMAN_SUBCLASSES.find(value => value === subclass);
    const r = rules.find(rule => rule.id === id && rule.kind === d.type);
    const coords = sc && r && coordinates(r, sc);
    if (!sc || !r || !coords || (version !== 'v1' && version !== 'v2') || extra.length !== (version === 'v2' ? 1 : 0)
      || (mode !== 'aseq' && mode !== 'ref') || (ann !== '0' && ann !== '1') || !bits || !/^[01]+$/.test(bits) || bits.length !== r.sites.length
      || ((mode === 'ref' || r.id === 'K447del') && bits.includes('0')) || list.some(m => m.rule.id === id)) { invalid = true; continue; }
    const reference = referenceChars(r, sc, coords);
    const fromChars = version === 'v1' ? reference : extra[0]!;
    if (!/^[A-Z]+$/.test(fromChars) || fromChars.length !== r.sites.length
      || ((mode === 'ref' || r.id === 'K447del') && fromChars !== reference)
      || (version === 'v2' && r.sites.some(({ to }, i) => (fromChars[i] !== to) !== (bits[i] === '1')))) { invalid = true; continue; }
    list.push({ rule: r, sc, mode, owned: Array.from(bits).flatMap((b, i) => b === '1' ? [i] : []), fromChars, annotation: ann === '1', raw });
  }
  return { list, invalid };
}
export function hasFcPresetEdit(d:AbmlDomain, presetId:string):boolean {
  const m=marks(d); return !m.invalid && m.list.some(x=>x.rule.id===presetId);
}
type ResolveCoordinates = (rule: Rule, edited: boolean) => readonly number[] | null;

function ownedCoordinates(list: readonly Mark[], sc: HumanSubclass, supplied: boolean, sequence: string, resolve: ResolveCoordinates) {
  const result = new Map<Mark, readonly number[]>();
  const reserved = new Set<number>();
  for (const mark of list) {
    const coords = resolve(mark.rule, supplied);
    if (mark.sc !== sc || mark.mode !== (supplied ? 'aseq' : 'ref') || !coords
      || coords.some((i, j) => reserved.has(i) || (sequence[i] ?? '') !== (supplied ? mark.rule.sites[j]!.to : mark.fromChars[j]))) {
      throw Error(`Stale or conflicting ${mark.rule.id} ownership.`);
    }
    for (const i of coords) reserved.add(i);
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
  return {...domain,commentGroups:domain.commentGroups.map(g=>g.filter(c=>c.key!=='NOTE'||c.value.trim()!==m.raw)).filter(g=>g.length)};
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
  return (rule, edited) => {
    const indexes: number[] = [];
    const frozenPositions = coordinates(rule, sc);
    if (!frozenPositions) return null;
    const references = referenceChars(rule, sc, frozenPositions, eu);
    for (const [j, { eu: position, from: allowed, to }] of rule.sites.entries()) {
      const from = references[j];
      if (!allowsReference(allowed, from)) return null;
      const site = sites.get(position);
      if (to === '' && edited) {
        // A missing label is not proof of deletion. Require an explicit deletion and a verified
        // anchor immediately before the physical end of this ASEQ; do not guess from its length.
        const deleted = eu.deletions.filter(entry => entry.eu === position);
        const anchor = sites.get(position - 1);
        if (site || deleted.length !== 1 || deleted[0]!.reference !== from || deleted[0]!.name !== 'K447del'
          || anchor?.domain_position !== sequence.length || anchor.reference !== 'G' || anchor.observed !== 'G') return null;
        indexes.push(sequence.length);
      } else {
        if (!site || site.reference !== from || (to === '' && site.domain_position !== sequence.length)) return null;
        indexes.push(site.domain_position - 1);
      }
    }
    return indexes;
  };
}

/** Attribute changes only when the bound backend map proves the current managed signature. */
export function inspectSuppliedFcOwnership(d: AbmlDomain, sequence: string, eu: BackendEuNumbering | undefined, _terminal = true): readonly FcResidueChange[] {
  const sc = subclassForDomain(d, eu);
  const { list, invalid } = marks(d);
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

const chargeRules = rules.filter(rule => /^(DDKK|ARTIG)-(pos|neg)$/.test(rule.id));
const isChargeRole = (id: string): boolean => chargeRules.some(rule => rule.id === id);
const cfaeRules = rules.filter(rule => rule.id.startsWith('cFAE-'));
const isCfaeRole = (id: string): boolean => cfaeRules.some(rule => rule.id === id);
export const IGG4_CFAE_PRESET = 'cFAE-F405L-R409K';
const igg4CfaeRule = cfaeRules.find(rule => rule.id === IGG4_CFAE_PRESET)!;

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
  // The same substitution can occur outside an ART-Ig design. Import the role
  // only when the sequence service has verified a complementary partner.
  if ((r.id.startsWith('ARTIG-') || r.id === 'IHH-AAA-CH3') && !eu.presets?.includes(r.id)) return null;
  const coords = resolve(r, true);
  if (!coords || coords.some((i, j) => (sequence[i] ?? '') !== r.sites[j]!.to)) return null;
  // Match the backend's precedence, including the ART-Ig (+) signature that is
  // a subset of DD–KK (+). Only one charge role may be active on each domain.
  const chargeIndex = chargeRules.indexOf(r);
  if (chargeIndex >= 0 && chargeRules.slice(0, chargeIndex).some(rule => importedCoordinates(rule, eu, sequence, resolve, owned))) return null;
  if (isCfaeRole(r.id) && r.id !== IGG4_CFAE_PRESET && cfaeRules.some(other => other !== r && resolve(other, true)?.every((i, j) =>
    sequence[i] === other.sites[j]!.to))) return null;
  if ((r.id === 'LALA' || r.id === 'P329G')
    && importedCoordinates(rules.find(rule => rule.id === 'LALAPG')!, eu, sequence, resolve, owned)) return null;
  // Never revert sites independently of an existing managed transaction.
  if ([...owned.values()].some(sites => sites.some(i => coords.includes(i)))) return null;
  return coords;
}

export function hasImportedFcPreset(m: AbmlMolecule, chain: number, index: number, id: string, eu?: BackendEuNumbering): boolean {
  const d = m.chains[chain]?.domains[index];
  const r = rules.find(rule => rule.id === id && rule.kind === d?.type);
  if (!r || !d || !eu) return false;
  const sc = subclassForDomain(d, eu);
  const { list, invalid } = marks(d);
  if (!sc || !coordinates(r, sc) || invalid) return false;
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

function resetMark(d: AbmlDomain, mark: Mark, coords: readonly number[], chars: string[], supplied: boolean) {
  if (supplied) for (const j of mark.owned) chars[coords[j]!] = mark.fromChars[j]!;
  return withoutMark(d, mark);
}

function replaceEdit(m: AbmlMolecule, chain: number, index: number, d: AbmlDomain, sequence: string, chars: string[], supplied: boolean) {
  const edited = chars.join('');
  const sized = supplied && edited.length !== sequence.length ? adjustAbmlLength(d, sequence.length, edited.length) : d;
  return replace(m, chain, index, sized, supplied ? edited : undefined);
}

/** Immutable one-domain transaction. Supplied ASEQ edits require an already bound backend map. */
export function applyFcPreset(m: AbmlMolecule, chainIndex: number, domainIndex: number, presetId: string, enabled: boolean,
  eu?: BackendEuNumbering, replaceImportedId?: string, onOverride?: (notes: readonly string[]) => void): AbmlMolecule {
  const d = m.chains[chainIndex]?.domains[domainIndex];
  const r = rules.find(r => r.id === presetId && r.kind === d?.type);
  if (!r || !d) throw Error('No supported residue-level rule for this preset and domain');
  const sc = subclassForDomain(d, eu), mk = marks(d);
  if (!sc || mk.invalid) throw Error('Select a supported subclass and resolve Fc edit metadata first');
  if (!coordinates(r, sc)) {
    const label = fcPresetSupportedSubclasses(r.id).join(' / ');
    throw Error(`${label} only (current: ${sc}) — incompatible reference residues for ${r.id}.`);
  }
  const { sequence, supplied, resolve } = residueSource(m, d, sc, r.kind, eu);
  const owned = ownedCoordinates(mk.list, sc, supplied, sequence, resolve);
  const mark = mk.list.find(e => e.rule.id === presetId);
  const imported = supplied && importedCoordinates(r, eu, sequence, resolve, owned, d);
  if (enabled && (mark || imported) && !replaceImportedId) return m;
  if (enabled && isRetiredFcPreset(presetId, sc)) throw Error('This IgG4 cFAE preset has been retired.');
  if (enabled && presetId === IGG4_CFAE_PRESET && !hasIgg4CfaeWildTypeSites(m, d, eu)) {
    throw Error('IgG4 cFAE requires verified CH3 F405/R409 before applying the double mutation.');
  }
  if (!enabled && !mark && !imported) return m;
  ensureEditable(m, d);
  const chars = Array.from(sequence);
  let domain = d;
  function resetImported(rule: Rule, coords: readonly number[]) {
    const fromChars = referenceChars(rule, sc!, coordinates(rule, sc!)!, eu);
    for (const [j, i] of coords.entries()) chars[i] = fromChars[j]!;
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
  if (!coords) throw Error(r.id === 'K447del' ? 'EU Lys447 is absent or not verified at the end of the supplied CH3 sequence' : `Backend EU numbering does not verify all reference residues for ${r.id}`);
  // Work from the original verified coordinates throughout the transaction. Rival substitutions
  // do not shift positions, so they can be reset locally without reusing a map against edited ASEQ.
  const conflicts = (other: Rule): boolean => other.id !== r.id && other.kind === r.kind && (
    areExclusiveAbmlPresets(other.id, r.id) || other.sites.some(site => r.sites.some(next => site.eu === next.eu)));
  for (const [rival, positions] of owned) {
    if (!conflicts(rival.rule)) continue;
    domain = resetMark(domain, rival, positions, chars, supplied);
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
  const reference = referenceChars(r, sc, coordinates(r, sc)!, supplied ? eu : undefined);
  const fromChars = coords.map(i => chars[i]!).join('');
  const overrides: string[] = [];
  const bits = coords.map((i, j) => {
    const { to, eu } = r.sites[j]!;
    const prior = chars[i]!;
    if (prior !== reference[j] && prior !== to) {
      if (!to) throw Error(`Conflicting residue at EU ${eu}; K447del requires terminal lysine.`);
      overrides.push(`${prior}${eu} → ${to}${eu}`);
    }
    chars[i] = to;
    return prior === to ? '0' : '1';
  });
  if (supplied && !bits.includes('1')) throw Error(`The supplied ASEQ already has ${r.id} but its imported state cannot be verified unambiguously.`);
  const preset = ABML_PRESETS.find(p => p.id === presetId)!, annotation = !hasAbmlPreset(domain, preset);
  const next = annotation ? setAbmlPreset(domain, preset, true, retainedImports) : domain;
  const raw = `${prefix}v2:${sc}:${r.id}:${supplied ? 'aseq' : 'ref'}:${bits.join('')}:${annotation ? '1' : '0'}:${fromChars}`;
  if (overrides.length) onOverride?.(overrides);
  return replaceEdit(m, chainIndex, domainIndex, { ...next, commentGroups: [...next.commentGroups, [newAbmlComment('NOTE', raw)]] }, sequence, chars, supplied);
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
    const { list, invalid } = marks(original);
    if (invalid) throw Error('Resolve malformed Fc edit metadata before changing subclass');
    const keep: Rule[] = [];
    if (list.length && isFc(original.type)) {
      if (!sc) throw Error('Select a supported subclass and resolve Fc edit metadata first');
      const eu = original.id === undefined ? undefined : euByDomainId?.get(original.id);
      const { sequence, supplied, resolve } = residueSource(m, original, sc, original.type, eu);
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
  return { molecule: updateReferenceFabBond(m, chainIndex), conflicts };
}
