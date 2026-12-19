import { inspectDomainAnnotations, readDomainSequences, readDomainMetadata, readStructureAnnotations } from '@multiab/core';
import { splitAbmlSequences, MAX_SESSION_BYTES, readEditorSession, serializeEditorSession } from './editor-state';
import type { EditorSnapshot } from './editor-state';
import { emptyDesign, compatible, info, genes } from './batch-design-state';
import type { Design } from './batch-design-state';
import type { BatchDisplayRow } from './batch-worker';
import type { WorkspaceMode } from './ui';
export interface Group {
  origin: 'assembled' | 'parsed' | 'editor';
  id: string;
  name: string;
  created: string;
  filename: string;
  rows: BatchDisplayRow[];
}
export interface Workspace {
  activeView: WorkspaceMode;
  design: Design;
  groups: Group[];
  activeGroup?: string | undefined;
  autoPair: boolean;
}
export const emptyWorkspace = (): Workspace => ({
  activeView: 'editor',
  design: emptyDesign(),
  groups: [],
  autoPair: true,
});
export function removeGroup(state: Workspace, id?: string): Workspace {
  return {
    ...state,
    groups: id ? state.groups.filter(group => group.id !== id) : [],
    activeGroup: !id || state.activeGroup === id ? undefined : state.activeGroup,
  };
}

function check(ok: unknown): asserts ok {
  if (!ok) throw Error('sessionInvalid');
}
function unique(items: { id: string }[]) {
  check(
    Array.isArray(items) &&
      items.every((x) => typeof x.id === 'string' && x.id) &&
      new Set(items.map((x) => x.id)).size === items.length
  );
}
function object(value: unknown) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
const texts = (a: unknown) => Array.isArray(a) && a.every((v) => typeof v === 'string');
export function validateDesign(d: Design) {
  check(object(d.bindings) && object(d.antigens));
  unique(d.formats);
  unique(d.units);
  check(d.defaultLambda === 'IGLC2' && compatible(d.formats));
  for (const f of d.formats) {
    check(
      (f.sequences === undefined || Array.isArray(f.sequences)) &&
        typeof f.abml === 'string' &&
        ['library', 'editor'].includes(f.origin)
    );
    if (f.slotMap !== undefined) {
      check(object(f.slotMap));
      const codes = info(f).slots.map((s) => s.code);
      const mapped = codes.map((code) => f.slotMap?.[code] ?? code);
      check(
        Object.keys(f.slotMap).every((code) => codes.includes(code)) &&
          mapped.every((code) => codes.includes(code)) &&
          new Set(mapped).size === codes.length
      );
    }
    const opened = readEditorSession(JSON.stringify({ ...f, format: 'MultiAb session', version: 1 }));
    Object.assign(f, { abml: opened.validText, ...(opened.sequences ? { sequences: opened.sequences } : {}) });
  }
  const codes = d.formats.flatMap((f) => info(f).slots.map((s) => s.code));
  for (const u of d.units) {
    check((!u.lightType || ['kappa', 'lambda'].includes(u.lightType)) && (u.fr === undefined || typeof u.fr === 'boolean'));
    for (const evidence of [u.heavy, u.light])
      if (evidence !== undefined) check(inspectDomainAnnotations([evidence])?.records.length === 1);
    check(
      [u.name, u.group, u.vh, u.vl, u.rawH, u.rawL, u.notes].every((x) => typeof x === 'string') &&
        u.name &&
        u.vh &&
        ['ready', 'pending', 'failed', 'review'].includes(u.state) &&
        (!u.clOverride || genes.includes(u.clOverride))
    );
  }
  for (const [code, id] of Object.entries(d.bindings))
    check(
      codes.includes(code) &&
        d.units.some(
          (u) =>
            u.id === id &&
            d.formats.some((f) => info(f).slots.some((s) => s.code === code && s.kind === (u.vl ? 'fv' : 'vhh')))
        )
    );
  for (const [code, value] of Object.entries(d.antigens)) check(codes.includes(code) && typeof value === 'string');
  for (const unit of d.units) {
    if (unit.state !== 'pending') continue;
    unit.state = 'failed';
    unit.failure = { code: 'bdInterrupted' };
  }
  return d;
}
export function writeSession(snapshot: EditorSnapshot, state: Workspace) {
  const content = JSON.stringify(
    { format: 'MultiAb session', version: 3, editor: JSON.parse(serializeEditorSession(snapshot)), ...state },
    (k, v) => (['svg', 'normalized', 'summary', 'annotationEndpoint', 'actionLabel'].includes(k) ? undefined : v)
  );
  if (new Blob([content]).size > MAX_SESSION_BYTES) throw Error('sessionLimit');
  return content;
}
export function readSession(content: string): { editor: EditorSnapshot; workspace?: Workspace } {
  if (new Blob([content]).size > MAX_SESSION_BYTES) throw Error('sessionLimit');
  const input = JSON.parse(content, (k, v) =>
    ['svg', 'fullAbml', '__proto__', 'constructor', 'prototype'].includes(k) ? undefined : v
  );
  if (input.version !== 2 && input.version !== 3) return { editor: readEditorSession(content) };
  check(input.format === 'MultiAb session');
  const editor =
    input.editor?.abml === '' && input.editor.version === 1 && input.editor.format === 'MultiAb session'
      ? { text: input.editor.draft ?? '', validText: '', pins: {} }
      : readEditorSession(JSON.stringify(input.editor));
  check(typeof editor.text === 'string');
  if (input.version === 2) {
    input.groups = [
      ...(input.designGroups ?? []).map((g: Group) => ({ ...g, origin: 'assembled' })),
      ...(input.parseGroups ?? []).map((g: Group) => ({ ...g, origin: 'parsed' })),
    ];
    if (input.activeView === 'batch-design') input.activeView = 'assemble';
    if (input.activeView === 'batch-parse') input.activeView = 'collection';
  }
  const state = emptyWorkspace();
  if (input.activeGroup !== undefined) state.activeGroup = input.activeGroup;
  for (const key of Object.keys(state) as (keyof Workspace)[])
    if (Object.hasOwn(input, key)) Object.assign(state, { [key]: input[key] });
  check(['editor', 'collection', 'assemble'].includes(state.activeView) && typeof state.autoPair === 'boolean');
  validateDesign(state.design);
  const groups = state.groups;
  unique(groups);
  check(state.activeGroup === undefined || groups.some((g) => g.id === state.activeGroup));
  for (const g of groups) {
    check(['assembled', 'parsed', 'editor'].includes(g.origin));
    check([g.name, g.filename, g.created].every((x) => typeof x === 'string') && Array.isArray(g.rows));
    g.rows.forEach((r, i) => {
      check(
        r.index === i &&
          [r.id, r.original, r.source].every((x) => typeof x === 'string') &&
          ['pass', 'warning', 'error', 'unfinished'].includes(r.status)
      );
      check(
        [r.messages, r.warnings, r.statusReasons].every((a) => Array.isArray(a) && a.every((x) => typeof x === 'string')) &&
          Array.isArray(r.classificationReviews)
      );
      check(r.sequences === undefined || (Array.isArray(r.sequences) && readDomainSequences(r.sequences)));
      check(r.domainMetadata === undefined || readDomainMetadata(r.domainMetadata));
      check(r.annotations === undefined || readStructureAnnotations(r.annotations));
      check(r.domainAnnotations === undefined || inspectDomainAnnotations(r.domainAnnotations)?.issues.length === 0);
      check(r.draftBase === undefined || typeof r.draftBase === 'string');
      check(r.moleculeName === undefined || typeof r.moleculeName === 'string');
      check(r.changes === undefined || texts(r.changes));
      check(r.information === undefined || texts(r.information));
      check(r.designWarnings === undefined || texts(r.designWarnings));
      check(
        r.diagnostics === undefined ||
          (Array.isArray(r.diagnostics) &&
            r.diagnostics.every((x) => typeof x.code === 'string' && typeof x.message === 'string'))
      );
      check(
        r.classificationReviews.every(
          (x) =>
            Array.isArray(x.domainIds) &&
            x.domainIds.every(Number.isSafeInteger) &&
            ['VH', 'VHH'].includes(x.current) &&
            ['VH', 'VHH'].includes(x.alternate)
        )
      );
      check(
        !r.sequenceNotes ||
          (Array.isArray(r.sequenceNotes.warnings) &&
            Array.isArray(r.sequenceNotes.reviewIds) &&
            Array.isArray(r.sequenceNotes.numbering))
      );
      delete r.annotationEndpoint;
      if (r.status === 'pass' || r.status === 'warning') {
        const opened = readEditorSession(JSON.stringify({ ...r, abml: r.source, version: 1, format: 'MultiAb session' }));
        Object.assign(r, { source: opened.validText, ...(opened.sequences ? { sequences: opened.sequences } : {}) });
      }
      r.original = splitAbmlSequences(r.original).abml;
    });
  }
  return { editor, workspace: state };
}
