import {
  commonLightConflict,
  formatSlotProfile,
  parseAbml,
  readBatchTable,
  swapFormatSpecificities,
  serializeStructureAbml,
  substituteFormatSpecificities,
} from '@multiab/core';
import type { DesignUnit, LightConstantGene } from '@multiab/core';
import { MAX_RESIDUES } from './sequence-request';
import type { EditorProject } from './editor-state';
import type { BatchDisplayRow } from './batch-worker';
export interface Format extends EditorProject {
  id: string;
  abml: string;
  slotMap?: Record<string, string>;
  origin: 'library' | 'editor';
}
export interface Unit extends DesignUnit {
  failure?: {
    code: import('./sequence-request').RequestCode | 'bdInterrupted' | 'annotationStopped' | 'annotationError' | 'timeout';
    params?: Record<string, string | number>;
  };
  id: string;
  name: string;
  group: string;
  notes: string;
  rawH: string;
  rawL: string;
  state: 'pending' | 'failed' | 'ready' | 'review';
}
export interface Design {
  formats: Format[];
  units: Unit[];
  antigens: Record<string, string>;
  bindings: Record<string, string>;
  defaultLambda: 'IGLC2';
}
export const designKey = 'multiab.batch-design.v1';
export const emptyDesign = (): Design => ({ formats: [], units: [], antigens: {}, bindings: {}, defaultLambda: 'IGLC2' });
export const info = (f: Format) => {
  const parsed = parseAbml(f.abml);
  const profile = formatSlotProfile(parsed.molecule);
  return { ...profile, valid: profile.valid && !parsed.diagnostics.some((x) => x.severity === 'error') };
};
export const pairs = (s: string[]) => s.flatMap((a, i) => s.slice(i + 1).map((b) => [a, b] as const));
export const swap = (f: Format, a: string, b: string, id = String(crypto.randomUUID())): Format => {
  const { slotMap, ...base } = f;
  const entries = info(f)
    .slots.map(({ code }) => {
      const current = slotMap?.[code] ?? code;
      return [code, current === a ? b : current === b ? a : current] as const;
    })
    .filter(([from, to]) => from !== to);
  return {
    ...base,
    id,
    abml: swapFormatSpecificities(f.abml, a, b),
    ...(entries.length ? { slotMap: Object.fromEntries(entries) } : {}),
  };
};
export function formatName(f: Format) {
  const slots = f.slotMap ?? {};
  const pairs: string[] = [], mapping: string[] = [];
  for (const [from, to] of Object.entries(slots).sort()) {
    if (slots[to] === from && from !== to) {
      if (from < to) pairs.push(from + '-' + to);
    } else mapping.push(from + '-' + to);
  }
  if (pairs.length) mapping.unshift('swap_' + pairs.join('_'));
  return [f.moleculeName || f.origin, ...mapping].join('_');
}
export function uniqueId(used: Set<string>, base: string) {
  let id = base;
  for (let n = 2; used.has(id); n++) id = base + '-' + n;
  used.add(id);
  return id;
}
export function formatKey(f: Format) {
  return JSON.stringify(
    [serializeStructureAbml(parseAbml(f.abml).molecule), f.sequences, f.annotations, f.domainMetadata, f.domainAnnotations],
    (_, v) =>
      v && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
        : v
  );
}
export function compatible(formats: Format[]) {
  const signatures = formats.map((f) => {
    const s = info(f);
    return s.valid ? s.signature : '';
  });
  return signatures.every((x) => x && x === signatures[0]);
}
export function withFormats(d: Design, formats: Format[]): Design {
  if (!compatible(formats)) throw Error('formatMismatch');
  const slots = formats.flatMap((f) => info(f).slots);
  const codes = new Set(slots.map((s) => s.code));
  return {
    ...d,
    formats,
    bindings: Object.fromEntries(
      Object.entries(d.bindings).filter(([k, id]) =>
        slots.some((s) => s.code === k && s.kind === (d.units.find((u) => u.id === id)?.vl ? 'fv' : 'vhh'))
      )
    ),
    antigens: Object.fromEntries(
      [...codes].map((k) => [k, d.antigens[k] ?? slots.find((s) => s.code === k && s.antigen)?.antigen ?? ''])
    ),
  };
}
export const template = 'group,name,vh_or_vhh,vl,cl_override,notes\r\n';
export const genes = ['IGKC', 'IGLC1', 'IGLC2', 'IGLC3', 'IGLC7'] as const;
const clean = (s: string) => s.replace(/\s/g, '').toUpperCase();
export function newUnit([group = '', name = '', rawH = '', rawL = '', gene = '', notes = '']: string[]): Unit {
  const vh = clean(rawH),
    vl = clean(rawL);
  if (!name.trim()) throw Error('name');
  if (vh.length > MAX_RESIDUES || !/^[ACDEFGHIKLMNPQRSTVWYBXZJUO]+$/.test(vh)) throw Error('vh_or_vhh');
  if (vl.length > MAX_RESIDUES || !/^[ACDEFGHIKLMNPQRSTVWYBXZJUO]*$/.test(vl)) throw Error('vl');
  if (gene && (!vl || !genes.includes(gene as LightConstantGene))) throw Error('cl_override');
  return {
    id: crypto.randomUUID(),
    group: group.trim(),
    name: name.trim(),
    rawH: vh,
    rawL: vl,
    vh,
    vl,
    notes,
    state: 'pending',
    ...(gene ? { clOverride: gene as LightConstantGene } : {}),
  };
}
export function editUnit(old: Unit, next: Unit): Unit {
  if (clean(old.rawH) !== next.rawH || clean(old.rawL) !== next.rawL) return { ...next, id: old.id };
  const result = { ...old, name: next.name, group: next.group, notes: next.notes };
  if (next.clOverride) result.clOverride = next.clOverride;
  else delete result.clOverride;
  return result;
}
export function parseUnits(text: string) {
  const table = readBatchTable(text, ',');
  if (table.headers.join(',') !== template.trim()) throw Error('invalidUnit');
  return table.rows.map((r, i) => {
    try {
      if (r.length > 6) throw Error('columns');
      return { row: i + 2, unit: newUnit(r) };
    } catch (e) {
      return { row: i + 2, error: (e as Error).message };
    }
  });
}
export function preview(u: Unit, fr = !!u.fr) {
  return substituteFormatSpecificities({ abml: u.vl ? 'VH.a(1:2)|VL.a(2:1)' : 'VHH.a(1)' }, { a: { ...u, fr } });
}
export function conflictingSlots(f: Format, d: Design) {
  return parseAbml(f.abml).molecule.chains.flatMap((chain) =>
    chain.domains.flatMap((domain) => {
      if (domain.type !== 'VL' || !domain.specificity || domain.specificity.length < 2) return [];
      const codes = [...domain.specificity];
      return commonLightConflict(codes.map((code) => d.units.find((u) => u.id === d.bindings[code])!)) ? codes : [];
    })
  );
}
export function generate(d: Design, source?: string): BatchDisplayRow[] {
  if (!compatible(d.formats)) throw Error('formatMismatch');
  const assignments: Record<string, Unit> = {};
  for (const code of Object.keys(withFormats(d, d.formats).antigens)) {
    const u = d.units.find((x) => x.id === d.bindings[code]);
    if (!u || u.state !== 'ready') throw Error('notAssigned');
    assignments[code] = u;
  }
  const used = new Set<string>();
  return d.formats.map((f, index) => {
    const id = uniqueId(used, [...Object.values(assignments).map((x) => x.name), formatName(f)].join('-'));
    const base = {
      index,
      id,
      original: f.abml,
      source: '',
      messages: [],
      warnings: [],
      classificationReviews: [],
      statusReasons: [],
    };
    try {
      const { abml, changes, warnings, ...project } = substituteFormatSpecificities(f, assignments, {
        antigens: d.antigens,
        ...(source && source !== '-' ? { commonLightSource: source } : {}),
      });
      return {
        ...base,
        ...project,
        ...(f.pins ? { pins: f.pins } : {}),
        source: abml,
        original: abml,
        status: 'pass' as const,
        designWarnings: warnings,
        changes: changes.map((c) => '.' + c.slot + ' CL #' + c.domainId + ' ' + c.fromGene + ' → ' + c.toGene),
      };
    } catch (e) {
      const reason = (e as Error).message;
      if ((reason === 'COMMON_LIGHT_CONFLICT' && !source) || reason === 'CL_TYPE_MISMATCH') throw e;
      return { ...base, status: 'error' as const, skipped: true, messages: [reason], statusReasons: [reason] };
    }
  });
}

export function undoDesign(before: Design, after: Design, current: Design): Design | undefined {
  const inputs = (d: Design) =>
    JSON.stringify(d.units.map((u) => [u.id, u.rawH, u.rawL, u.name, u.group, u.notes, u.clOverride, u.fr]));
  if (
    after.formats !== current.formats ||
    after.antigens !== current.antigens ||
    after.bindings !== current.bindings ||
    inputs(after) !== inputs(current)
  )
    return;
  const latest = new Map(current.units.map((u) => [u.id, u]));
  return {
    ...before,
    units: before.units.map((u) => {
      const annotated = latest.get(u.id);
      if (!annotated) return u;
      if (annotated.fr === u.fr) return annotated;
      const { fr, ...rest } = annotated;
      return u.fr === undefined ? rest : { ...rest, fr: u.fr };
    }),
  };
}
