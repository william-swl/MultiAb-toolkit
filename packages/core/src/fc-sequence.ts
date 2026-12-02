import type { AbmlDomain, AbmlMolecule } from './abml-model.js';
import { getJunctionEdit, resetJunctionEdit } from './junction-annotations.js';
import { adjustAbmlLength, newAbmlComment } from './abml-edit.js';
import { ABML_PRESETS, hasAbmlPreset, setAbmlPreset } from './abml-presets.js';
import { normalizeAseq } from './domain-annotations.js';
import type { BackendEuNumbering } from './domain-annotations.js';
import { getDomainSubclass, hasMetadata, setDomainSubclass, subclassKey } from './sequence-metadata.js';
import { HEAVY_REFERENCES, HUMAN_SUBCLASSES, referenceEuPosition } from './sequence-references.js';
import type { HumanSubclass } from './sequence-references.js';

import type { MutationCategory } from './mutation-categories.js';

export type FcCategory = MutationCategory;
export interface FcResidueChange {
  readonly junction?: true;
  readonly index: number; readonly eu: number | null; readonly from: string; readonly to: string;
  readonly presetId: string | null; readonly category: FcCategory; readonly origin: 'engineered' | 'observed';
}
type Kind = 'CH2' | 'CH3' | 'H';
const isFc = (kind: string): kind is Kind => kind === 'CH2' || kind === 'CH3' || kind === 'H';
function rule(id:string, kind:Kind, category:FcCategory, ...changes:string[]) {
  return { id, kind, category, sites: changes.map(s => {
    const deletion = s.endsWith('del');
    return { from: s[0]!, eu: Number(s.slice(1, deletion ? -3 : -1)), to: deletion ? '' : s.at(-1)! };
  }) };
}
// Reference-relative signatures and offsets mirror apps/sequence_service/eu_numbering.py.
// S228P stabilizes the IgG4 hinge, not a new Cys; KiH/Protein A are not FcRn/effector edits.
const rules = [rule('YTE','CH2','fcrn','M252Y','S254T','T256E'), rule('LS','CH3','fcrn','M428L','N434S'),
  rule('LALAPG','CH2','effector','L234A','L235A','P329G'), rule('LALA','CH2','effector','L234A','L235A'),
  rule('N297A','CH2','effector','N297A'), rule('N297G','CH2','effector','N297G'),
  rule('N297Q','CH2','effector','N297Q'), rule('P329G','CH2','effector','P329G'),
  rule('FALA','CH2','effector','F234A','L235A'), rule('K447del','CH3','other','K447del'), rule('RF','CH3','other','H435R','Y436F'),
  rule('KIH-knob','CH3','kih','T366W'), rule('KIH-hole','CH3','kih','T366S','L368A','Y407V'),
  rule('KIH-S354C','CH3','disulfide','S354C'), rule('KIH-Y349C','CH3','disulfide','Y349C'), rule('S228P','H','disulfide','S228P')];
type Rule = typeof rules[number];
function coordinates(r:Rule, sc:HumanSubclass) {
  const ref = HEAVY_REFERENCES[sc][r.kind].sequence;
  const positions = Array.from(ref, (_,i) => referenceEuPosition(sc, r.kind, i));
  const indexes = r.sites.map(s => positions.indexOf(s.eu));
  return indexes.every((i,j) => ref[i] === r.sites[j]!.from && (r.sites[j]!.to !== '' || i === ref.length - 1)) ? indexes : null;
}
export function fcPresetCategory(presetId: string, siteName?: string): MutationCategory | undefined {
  if (siteName === undefined && (presetId === 'charge-positive' || presetId === 'charge-negative')) return 'kih';
  return rules.find(rule => rule.id === presetId && (siteName === undefined
    || rule.sites.some(({ from, eu, to }) => `${from}${eu}${to || 'del'}` === siteName)))?.category;
}

export function fcPresetSupportedSubclasses(presetId: string): readonly HumanSubclass[] {
  const rule = rules.find(rule => rule.id === presetId);
  return rule ? HUMAN_SUBCLASSES.filter(sc => coordinates(rule, sc)) : HUMAN_SUBCLASSES;
}

function euReferenceSubclass(reference: string | undefined): HumanSubclass | undefined {
  if (reference === 'P01857' || reference === 'P01857-1') return 'IgG1';
  if (reference === 'Y14737') return 'IgG1 REM';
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

const prefix = '@MultiAb:fcEdit:v1:';
interface Mark { rule:Rule; sc:HumanSubclass; mode:'aseq'|'ref'; owned:number[]; annotation:boolean; raw:string }
function marks(d:AbmlDomain) {
  const list:Mark[] = []; let invalid=false;
  for (const c of d.commentGroups.flat()) {
    if (c.key !== 'NOTE' || !c.value.trim().startsWith('@MultiAb:fcEdit:')) continue;
    const raw=c.value.trim(); const [subclass,id,mode,bits,ann,...extra] = raw.slice(prefix.length).split(':');
    const sc=HUMAN_SUBCLASSES.find(value => value===subclass);
    const r=rules.find(r => r.id === id && r.kind === d.type);
    if (!raw.startsWith(prefix) || extra.length || !sc || !r || !coordinates(r,sc)
      || (mode!=='aseq' && mode!=='ref') || (ann!=='0' && ann!=='1') || !bits || !/^[01]+$/.test(bits) || bits.length!==r.sites.length
      || ((mode==='ref' || r.id==='K447del') && bits.includes('0')) || list.some(m => m.rule.id===id)) {invalid=true; continue;}
    list.push({rule:r,sc,mode,owned:Array.from(bits).flatMap((b,i)=>b==='1'?[i]:[]),annotation:ann==='1',raw});
  }
  return { list, invalid };
}
export function hasFcPresetEdit(d:AbmlDomain, presetId:string):boolean {
  const m=marks(d); return !m.invalid && m.list.some(x=>x.rule.id===presetId);
}
type ResolveCoordinates = (rule: Rule, edited: boolean) => readonly number[] | null;

function ownedCoordinates(list: readonly Mark[], sc: HumanSubclass, supplied: boolean, sequence: string, resolve: ResolveCoordinates, terminal: boolean) {
  const result = new Map<Mark, readonly number[]>();
  const reserved = new Set<number>();
  for (const mark of list) {
    const coords = resolve(mark.rule, supplied);
    if ((mark.rule.id === 'K447del' && !terminal) || mark.sc !== sc || mark.mode !== (supplied ? 'aseq' : 'ref') || !coords
      || coords.some((i, j) => reserved.has(i) || (sequence[i] ?? '') !== (supplied ? mark.rule.sites[j]!.to : mark.rule.sites[j]!.from))) {
      throw Error(`Stale or conflicting ${mark.rule.id} ownership.`);
    }
    for (const i of coords) reserved.add(i);
    result.set(mark, coords);
  }
  return result;
}

/** Project managed edits only on the exact frozen reference, not on supplied ASEQ. */
export function inspectFcSequence(d: AbmlDomain, sequence: string, supplied: boolean, terminal = true): { sequence: string; changes: FcResidueChange[]; mutationWarnings: string[] } {
  const result = { sequence, changes: [] as FcResidueChange[], mutationWarnings: [] as string[] };
  const sc = getDomainSubclass(d), kind = d.type;
  if (supplied || !isFc(kind) || !sc || d.split !== undefined) return result;
  const { list, invalid } = marks(d);
  if (invalid) result.mutationWarnings.push('Unrecognized or duplicate Fc edit metadata; no changes projected.');
  if (invalid || sequence !== HEAVY_REFERENCES[sc][kind].sequence) return result;
  try {
    const owned = ownedCoordinates(list, sc, false, sequence, rule => coordinates(rule, sc), terminal);
    const chars = Array.from(sequence);
    for (const [mark, coords] of owned) for (const [j, index] of coords.entries()) {
      const { from, to } = mark.rule.sites[j]!;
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
function suppliedCoordinates(sequence: string, eu: BackendEuNumbering | undefined): ResolveCoordinates {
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
    for (const { eu: position, from, to } of rule.sites) {
      const site = sites.get(position);
      if (to === '' && edited) {
        // A missing label is not proof of deletion. Require an explicit deletion and a verified
        // anchor immediately before the physical end of this ASEQ; do not guess from its length.
        const deleted = eu.deletions.filter(entry => entry.eu === position);
        const anchor = sites.get(position - 1);
        if (site || deleted.length !== 1 || deleted[0]!.reference !== from || anchor?.domain_position !== sequence.length
          || anchor.reference !== 'G') return null;
        indexes.push(sequence.length);
      } else {
        if (site?.reference !== from || (to === '' && site.domain_position !== sequence.length)) return null;
        indexes.push(site.domain_position - 1);
      }
    }
    return indexes;
  };
}

/** Attribute changes only when the bound backend map proves the current managed signature. */
export function inspectSuppliedFcOwnership(d: AbmlDomain, sequence: string, eu: BackendEuNumbering | undefined, terminal: boolean): readonly FcResidueChange[] {
  const sc = subclassForDomain(d, eu);
  const { list, invalid } = marks(d);
  if (!eu || !sc || d.split !== undefined || !list.length || invalid) return [];
  try {
    verifyEuReference(sc, eu);
    const owned = ownedCoordinates(list, sc, true, sequence, suppliedCoordinates(sequence, eu), terminal);
    return Array.from(owned).flatMap(([mark, coords]) => mark.owned.map(j => ({
      index: coords[j]!, ...mark.rule.sites[j]!, presetId: mark.rule.id, category: mark.rule.category, origin: 'engineered' as const,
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
  const resolve: ResolveCoordinates = supplied ? suppliedCoordinates(sequence, eu) : rule => coordinates(rule, sc);
  return { sequence, supplied, resolve };
}

function importedCoordinates(r: Rule, eu: BackendEuNumbering | undefined, sequence: string, resolve: ResolveCoordinates,
  owned: ReadonlyMap<Mark, readonly number[]>, terminal: boolean): readonly number[] | null {
  if (!eu || eu.alternate_reference || (r.id === 'K447del' && !terminal)) return null;
  const coords = resolve(r, true);
  if (!coords || coords.some((i, j) => (sequence[i] ?? '') !== r.sites[j]!.to)) return null;
  // A second signature can include the same sites (e.g. LALA inside LALAPG).
  // Never revert those sites independently of an existing managed transaction.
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
    const terminal = index === m.chains[chain]!.domains.length - 1;
    return supplied && Boolean(importedCoordinates(r, eu, sequence, resolve, ownedCoordinates(list, sc, true, sequence, resolve, terminal), terminal));
  } catch {
    return false;
  }
}

function ensureEditable(m: AbmlMolecule, d: AbmlDomain) {
  if (m.sequences.some(s => s.id === d.id && s.kind === 'DSEQ')) throw Error('Updating residues would leave a potentially conflicting DSEQ');
}

function resetMark(d: AbmlDomain, mark: Mark, coords: readonly number[], chars: string[], supplied: boolean) {
  if (supplied) for (const j of mark.owned) chars[coords[j]!] = mark.rule.sites[j]!.from;
  return withoutMark(d, mark);
}

function replaceEdit(m: AbmlMolecule, chain: number, index: number, d: AbmlDomain, sequence: string, chars: string[], supplied: boolean) {
  const edited = chars.join('');
  const sized = supplied && edited.length !== sequence.length ? adjustAbmlLength(d, sequence.length, edited.length) : d;
  return replace(m, chain, index, sized, supplied ? edited : undefined);
}

/** Immutable one-domain transaction. Supplied ASEQ edits require an already bound backend map. */
export function applyFcPreset(m: AbmlMolecule, chainIndex: number, domainIndex: number, presetId: string, enabled: boolean,
  eu?: BackendEuNumbering, replaceImportedId?: string): AbmlMolecule {
  const d = m.chains[chainIndex]?.domains[domainIndex];
  const r = rules.find(r => r.id === presetId && r.kind === d?.type);
  if (!r || !d) throw Error('No supported residue-level rule for this preset and domain');
  const sc = subclassForDomain(d, eu), mk = marks(d);
  if (!sc || mk.invalid) throw Error('Select a supported subclass and resolve Fc edit metadata first');
  if (!coordinates(r, sc)) {
    const label = fcPresetSupportedSubclasses(r.id).includes('IgG4') ? 'IgG4' : 'IgG1';
    throw Error(`${label} only (current: ${sc}) — incompatible reference residues for ${r.id}.`);
  }
  const terminal = domainIndex === m.chains[chainIndex]!.domains.length - 1;
  if (r.id === 'K447del' && enabled && !terminal) throw Error('K447del requires a C-terminal CH3 domain');
  const { sequence, supplied, resolve } = residueSource(m, d, sc, r.kind, eu);
  const owned = ownedCoordinates(mk.list, sc, supplied, sequence, resolve, terminal || (!enabled && r.id === 'K447del'));
  const mark = mk.list.find(e => e.rule.id === presetId);
  const imported = supplied && importedCoordinates(r, eu, sequence, resolve, owned, terminal);
  if (enabled && (mark || imported) && !replaceImportedId) return m;
  if (!enabled && !mark && !imported) return m;
  ensureEditable(m, d);
  const chars = Array.from(sequence);
  let domain = d;
  function resetImported(rule: Rule, coords: readonly number[]) {
    for (const [j, i] of coords.entries()) chars[i] = rule.sites[j]!.from;
    for (const candidate of rules) {
      if (candidate.kind !== rule.kind || !candidate.sites.some(site => rule.sites.some(other => other.eu === site.eu))) continue;
      const preset = ABML_PRESETS.find(p => p.id === candidate.id)!;
      if (!hasAbmlPreset(domain, preset)) continue;
      const actual = importedCoordinates(candidate, eu, sequence, resolve, owned, terminal);
      if (candidate.id === rule.id || actual?.some((i, j) => (chars[i] ?? '') !== candidate.sites[j]!.to)) {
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
    const previousCoords = previous && supplied && importedCoordinates(previous, eu, sequence, resolve, owned, terminal);
    if (!previous || !previousCoords) throw Error(`Cannot verify imported ${replaceImportedId} for replacement.`);
    resetImported(previous, previousCoords);
  }

  const coords = resolve(r, false);
  if (!coords) throw Error(r.id === 'K447del' ? 'EU Lys447 is absent or not verified at the end of the supplied CH3 sequence' : `Backend EU numbering does not verify all reference residues for ${r.id}`);
  // Work from the original verified coordinates throughout the transaction. Rival substitutions
  // do not shift positions, so they can be reset locally without reusing a map against edited ASEQ.
  const disulfideRoles = ['KIH-S354C', 'KIH-Y349C'];
  const conflicts = (a: Rule): boolean => a.id !== r.id && a.kind === r.kind && (
    (disulfideRoles.includes(a.id) && disulfideRoles.includes(r.id)) || a.sites.some(s => r.sites.some(t => s.eu === t.eu)));
  for (const [rival, positions] of owned) if (conflicts(rival.rule)) domain = resetMark(domain, rival, positions, chars, supplied);
  for (const other of rules.filter(conflicts)) {
    if (!hasAbmlPreset(domain, ABML_PRESETS.find(p => p.id === other.id)!)) continue;
    // A verified imported subset (e.g. LALA/P329G before LALAPG) agrees with the
    // requested edit and is not a conflicting annotation. Its residues remain unowned.
    const compatible = other.sites.every(site => r.sites.some(next => site.eu === next.eu && site.from === next.from && site.to === next.to));
    if (!compatible || !supplied || !importedCoordinates(other, eu, sequence, resolve, owned, terminal)) {
      throw Error(`Conflicting annotation: ${other.id}`);
    }
  }
  const bits = coords.map((i, j) => {
    const { from, to, eu } = r.sites[j]!;
    if (chars[i] !== from && chars[i] !== to) throw Error(`Conflicting residue at EU ${eu}`);
    const changed = chars[i] !== to;
    chars[i] = to;
    return changed ? '1' : '0';
  });
  if (supplied && !bits.includes('1')) throw Error(`The supplied ASEQ already has ${r.id} but its imported state cannot be verified unambiguously.`);
  const preset = ABML_PRESETS.find(p => p.id === presetId)!, annotation = !hasAbmlPreset(domain, preset);
  const next = annotation ? setAbmlPreset(domain, preset, true) : domain;
  const raw = `${prefix}${sc}:${r.id}:${supplied ? 'aseq' : 'ref'}:${bits.join('')}:${annotation ? '1' : '0'}`;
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
      const owned = ownedCoordinates(list, sc, supplied, sequence, resolve, true);
      ensureEditable(m, original);
      const chars = Array.from(sequence);
      let domain = original;
      for (const [mark, coords] of owned) {
        if (!supplied && subclass && coordinates(mark.rule, subclass)) keep.push(mark.rule);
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
