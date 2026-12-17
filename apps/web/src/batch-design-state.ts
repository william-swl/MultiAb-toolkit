import {
  inspectFormatSlots,
  parseAbml,
  readBatchTable,
  swapFormatSpecificities,
  serializeStructureAbml,
  substituteFormatSpecificities,
} from '@multiab/core';
import type { DesignUnit, LightConstantGene } from '@multiab/core';
import type { EditorProject } from './editor-state';
import type { BatchDisplayRow } from './batch-worker';
export interface Format extends EditorProject {
  id: string;
  abml: string;
  origin: 'library' | 'editor';
}
export interface Unit extends DesignUnit {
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
export const info = (f: Format) => inspectFormatSlots(parseAbml(f.abml).molecule);
export const pairs = (s: string[]) => s.flatMap((a, i) => s.slice(i + 1).map(b => [a, b] as const));
export const swap = (f: Format, a: string, b: string, id = String(crypto.randomUUID())): Format => ({
  ...f,
  id,
  abml: swapFormatSpecificities(f.abml, a, b),
});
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
  const signatures = formats.map(f => {
    const s = info(f);
    return s.valid ? [s.slots.length, s.slots.some(x => x.kind === 'vhh')].join() : '';
  });
  return signatures.every(x => x && x === signatures[0]);
}
export function withFormats(d: Design, formats: Format[]): Design {
  if (!compatible(formats)) throw Error('formatMismatch');
  const slots = formats.flatMap(f => info(f).slots);
  const codes = new Set(slots.map(s => s.code));
  return {
    ...d,
    formats,
    bindings: Object.fromEntries(
      Object.entries(d.bindings).filter(([k, id]) =>
        slots.some(s => s.code === k && s.kind === (d.units.find(u => u.id === id)?.vl ? 'fv' : 'vhh'))
      )
    ),
    antigens: Object.fromEntries(
      [...codes].map(k => [k, d.antigens[k] ?? slots.find(s => s.code === k && s.antigen)?.antigen ?? ''])
    ),
  };
}
export const template = 'group,name,vh_or_vhh,vl,cl_override,notes\r\n';
export const genes = ['IGKC', 'IGLC1', 'IGLC2', 'IGLC3', 'IGLC7'] as const;
export function newUnit([group = '', name = '', rawH = '', rawL = '', gene = '', notes = '']: string[]): Unit {
  const clean = (s: string) => s.replace(/\s/g, '').toUpperCase();
  const vh = clean(rawH),
    vl = clean(rawL);
  if (
    !name.trim() ||
    !/^[ACDEFGHIKLMNPQRSTVWYBXZJUO]+$/.test(vh + vl) ||
    !vh ||
    (gene && (!vl || !genes.includes(gene as LightConstantGene)))
  )
    throw Error('invalidUnit');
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
export function parseUnits(text: string) {
  const table = readBatchTable(text, ',');
  if (table.headers.join(',') !== template.trim()) throw Error('invalidUnit');
  return table.rows.map((r, i) => {
    try {
      if (r.length > 6) throw Error();
      return { row: i + 2, unit: newUnit(r) };
    } catch {
      return { row: i + 2 };
    }
  });
}
export function preview(u: Unit, fr = !!u.fr) {
  return substituteFormatSpecificities({ abml: u.vl ? 'VH.a(1:2)|VL.a(2:1)' : 'VHH.a(1)' }, { a: { ...u, fr } });
}
export function generate(d: Design, source?: string): BatchDisplayRow[] {
  if (!compatible(d.formats)) throw Error('formatMismatch');
  const assignments: Record<string, Unit> = {};
  for (const code of Object.keys(withFormats(d, d.formats).antigens)) {
    const u = d.units.find(x => x.id === d.bindings[code]);
    if (!u || u.state !== 'ready') throw Error('notAssigned');
    assignments[code] = u;
  }
  return d.formats.map((f, index) => {
    const id = [...Object.values(assignments).map(x => x.name), f.moleculeName ?? f.origin].join('-');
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
      if (source === '-' && info(f).hasCommonLight) throw Error('COMMON_LIGHT_CONFLICT');
      const { abml, changes, warnings, ...project } = substituteFormatSpecificities(f, assignments, {
        antigens: d.antigens,
        ...(source ? { commonLightSource: source } : {}),
      });
      return {
        ...base,
        ...project,
        ...(f.pins ? { pins: f.pins } : {}),
        source: abml,
        original: abml,
        status: 'pass' as const,
        designWarnings: warnings,
        changes: changes.map(c => '.' + c.slot + ' CL #' + c.domainId + ' ' + c.fromGene + ' → ' + c.toGene),
      };
    } catch (e) {
      const reason = (e as Error).message;
      if ((reason === 'COMMON_LIGHT_CONFLICT' && !source) || reason === 'CL_TYPE_MISMATCH') throw e;
      return { ...base, status: 'error' as const, skipped: true, messages: [reason], statusReasons: [reason] };
    }
  });
}
