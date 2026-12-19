import {
  MAX_BATCH_BYTES,
  batchInputs,
  batchResultsCsv,
  batchTableFromSheet,
  bindDomainAnnotations,
  classificationReviewGroups,
  extractDomainMetadata,
  extractDomainSequences,
  inferBatchMapping,
  layoutAbml,
  parseAbml,
  readBatchTable,
  renderBatchRow,
  resolveClassificationReview,
  serializeStructureAbml,
  updateAbmlDomains,
  validatedStructureAnnotations,
  withDomainMetadata,
  withDomainSequences,
} from '@multiab/core';
import type { AbmlMolecule, BatchInput, BatchMapping, BatchResult, BatchTable, ClassificationReviewGroup } from '@multiab/core';
import { pinLayout, sequenceProvenance, splitAbmlSequences } from './editor-state';
import type { EditorProject, EditorSnapshot } from './editor-state';
import { SequenceRequestError } from './sequence-request';
import { needsRetry, annotateBatchFasta, annotateBatchSequences, DuplicateFastaName, readBatchFasta } from './batch-sequences';
import type { BatchFastaMolecule, BatchUploadMode } from './batch-sequences';
import { domainNumberingMessages, sequenceImportText } from './sequence-import-language';
import type { SequenceImportLanguage } from './sequence-import-language';
import type { RecognitionWarning, SequenceNumberingIssue } from './sequence-request';

export interface BatchDisplayRow extends BatchResult, EditorProject {
  draftBase?: string;
  skipped?: boolean;
  designWarnings?: string[];
  changes?: string[];
  importedId?: string;
  annotationEndpoint?: string;
  autoPaired?: true;
  statusReasons: readonly string[];
  classificationReviews: readonly ClassificationReviewGroup[];
  sequenceNotes?: {
    warnings: readonly RecognitionWarning[];
    numbering: readonly SequenceNumberingIssue[];
    language: SequenceImportLanguage;
    reviewIds: readonly number[];
  };
}

export type BatchRequest =
  | { kind: 'stop' }
  | { kind: 'hydrate' | 'select'; rows: BatchDisplayRow[] }
  | { kind: 'read'; language: SequenceImportLanguage; file: File; separator: ',' | '\t' }
  | { kind: 'render'; table: BatchTable; mapping: BatchMapping }
  | {
      kind: 'annotate';
      autoPair?: boolean;
      table: BatchTable;
      columns: readonly number[];
      endpoint: string;
      language: SequenceImportLanguage;
    }
  | {
      kind: 'fasta';
      retry?: boolean;
      files: File[];
      mode: BatchUploadMode;
      autoPair: boolean;
      endpoint: string;
      language: SequenceImportLanguage;
    }
  | { kind: 'rename'; index: number; name: string }
  | { kind: 'reclassifyVhh'; index: number; domainId: number; action: 'keep' | 'switch' }
  | ({ kind: 'edit'; row: BatchInput; pins: EditorSnapshot['pins'] } & EditorProject)
  | { kind: 'export'; format: 'csv' };
export type BatchReply =
  | { kind: 'table'; table: BatchTable; mapping: BatchMapping }
  | { kind: 'annotating'; pairing: boolean; done: number; total: number }
  | { kind: 'rows'; rows: BatchDisplayRow[] }
  | { kind: 'fastaRows'; mode: BatchUploadMode; rows: BatchDisplayRow[] }
  | { kind: 'edited'; row: BatchDisplayRow }
  | { kind: 'exported'; format: 'csv'; content: string }
  | { kind: 'done' }
  | { kind: 'error'; message: string };

function reply(message: BatchReply): void {
  self.postMessage(message);
}

let rendered: BatchDisplayRow[] = [];

async function renderRows<T>(
  inputs: readonly T[],
  render: (input: T, index: number) => BatchDisplayRow | Promise<BatchDisplayRow>
): Promise<void> {
  const results: BatchDisplayRow[] = [];
  for (let index = 0; index < inputs.length; index += 32) {
    const rows = await Promise.all(inputs.slice(index, index + 32).map((row, offset) => render(row, index + offset)));
    results.push(...rows);
  }
  rendered = results;
  reply({ kind: 'rows', rows: results });
}

function sequenceWarningsApply(source: string, original: string, reviewIds: readonly number[], molecule?: AbmlMolecule): boolean {
  if (source === original) return true;
  if (!reviewIds.length || !molecule) return false;
  const normalize = (model: AbmlMolecule) =>
    serializeStructureAbml(
      updateAbmlDomains(model, domain =>
        domain.id !== undefined && reviewIds.includes(domain.id) && (domain.type === 'VH' || domain.type === 'VHH')
          ? { ...domain, type: 'VH' }
          : domain
      )
    );
  return normalize(molecule) === normalize(parseAbml(original).molecule);
}

async function renderProjectRow(
  input: BatchInput,
  project: EditorProject,
  pins?: EditorSnapshot['pins'],
  sequenceNotes?: BatchDisplayRow['sequenceNotes']
): Promise<BatchDisplayRow> {
  const { annotations, domainAnnotations, domainMetadata, provenance, moleculeName, specificityDisplay } = project;
  const split = splitAbmlSequences(input.source, project.sequences);
  const sequences = split.sequences;
  const splitOriginal = splitAbmlSequences(input.original, project.sequences);
  const hasPins = !!pins && Object.keys(pins).length > 0;
  const molecule =
    hasPins || domainMetadata || domainAnnotations?.length || sequenceNotes?.reviewIds.length || sequences?.length
      ? withDomainMetadata(withDomainSequences(parseAbml(split.abml).molecule, sequences), domainMetadata)
      : undefined;
  const bound =
    molecule && domainAnnotations?.length
      ? await bindDomainAnnotations(molecule, domainAnnotations).catch(() => {
          console.warn('Could not bind numbering evidence for this batch row.');
          return undefined;
        })
      : undefined;
  const { id, index } = input;
  const row = renderBatchRow(
    { id, index, source: split.abml, original: splitOriginal.abml },
    {
      ...(molecule && hasPins ? { layout: pinLayout(layoutAbml(molecule, false, bound), pins) } : {}),
      ...(sequences?.length ? { sequences } : {}),
      ...(annotations ? { annotations } : {}),
      ...(domainAnnotations?.length ? { domainAnnotations } : {}),
      ...(domainMetadata ? { domainMetadata } : {}),
      ...(specificityDisplay ? { specificityDisplay } : {}),
    },
    bound
  );
  const reviews = molecule && row.svg ? classificationReviewGroups(molecule, domainAnnotations) : [];
  const activeNotes =
    sequenceNotes && sequenceWarningsApply(split.abml, splitOriginal.abml, sequenceNotes.reviewIds, molecule)
      ? sequenceNotes
      : undefined;
  const numbering = activeNotes ? domainNumberingMessages(activeNotes.language, activeNotes.numbering) : [];
  const importedWarnings = activeNotes
    ? activeNotes.warnings
        .filter(
          warning => warning.code !== 'vhh_classification' || !warning.domain_ids?.some(id => activeNotes.reviewIds.includes(id))
        )
        .map(warning => warning.message)
    : [];
  const statusReasons = [...new Set([...row.warnings, ...importedWarnings, ...numbering])];
  const reviewMessage = reviews.length ? sequenceImportText(sequenceNotes?.language ?? 'en')('vhhReviewTitle') : undefined;
  const warnings = reviewMessage ? [...statusReasons, reviewMessage] : statusReasons;
  const messages = [
    ...row.messages,
    ...importedWarnings.map(note => `Sequence import: ${note}`),
    ...numbering,
    ...(reviewMessage ? [reviewMessage] : []),
  ];
  return {
    ...row,
    warnings,
    messages,
    statusReasons,
    classificationReviews: reviews,
    status: row.status === 'pass' && warnings.length ? 'warning' : row.status,
    ...(sequences?.length ? { sequences } : {}),
    ...(annotations ? { annotations } : {}),
    ...(domainAnnotations?.length ? { domainAnnotations } : {}),
    ...(domainMetadata ? { domainMetadata } : {}),
    ...(provenance ? { provenance } : {}),
    ...(sequenceNotes ? { sequenceNotes } : {}),
    ...(pins ? { pins } : {}),
    ...(moleculeName ? { moleculeName } : {}),
    ...(specificityDisplay ? { specificityDisplay } : {}),
  };
}

async function renderAnnotatedRow(
  molecule: BatchFastaMolecule,
  index: number,
  endpoint: string,
  language: SequenceImportLanguage
): Promise<BatchDisplayRow> {
  if (molecule.unfinished) {
    const note = sequenceImportText(language)('unfinished');
    return {
      id: molecule.id,
      index,
      source: '',
      original: '',
      status: 'unfinished',
      messages: [note],
      warnings: [note],
      statusReasons: [],
      classificationReviews: [],
      annotationEndpoint: endpoint,
    };
  }
  const { id, abml, sequences, annotations, domainAnnotations, domainMetadata, domainNumberingIssues, autoPaired, warnings } =
    molecule;
  const notes = {
    warnings: warnings ?? [],
    numbering: domainNumberingIssues ?? [],
    language,
    reviewIds: domainAnnotations?.filter(record => record.classification_review).map(record => record.domain_id) ?? [],
  };
  const project: EditorProject = {
    ...(sequences?.length ? { sequences } : {}),
    annotations,
    domainAnnotations,
    domainMetadata,
    provenance: sequenceProvenance('batch-sequences', abml, { sequences, annotations, domainAnnotations, domainMetadata }),
  };
  return renderProjectRow({ id, index, source: abml, original: abml }, project, undefined, notes).then(row => ({
    ...row,
    annotationEndpoint: endpoint,
    ...(autoPaired ? { autoPaired } : {}),
  }));
}

function mergeDesign(row: BatchDisplayRow, previous: BatchDisplayRow): BatchDisplayRow {
  const notes = previous.designWarnings ?? [];
  return {
    ...row,
    ...(row.status === 'error' && previous.draftBase ? { draftBase: previous.draftBase } : {}),
    ...(previous.importedId ? { importedId: previous.importedId } : {}),
    ...(previous.autoPaired ? { autoPaired: true } : {}),
    ...(previous.changes ? { changes: previous.changes, designWarnings: notes } : {}),
    status: notes.length && row.status === 'pass' ? 'warning' : row.status,
    messages: [...row.messages, ...notes],
    warnings: [...row.warnings, ...notes],
    statusReasons: [...row.statusReasons, ...notes],
  };
}
async function handleRequest(data: Exclude<BatchRequest, { kind: 'stop' }>, signal?: AbortSignal): Promise<void> {
  try {
    if (data.kind === 'select') {
      rendered = data.rows;
      return;
    }
    if (data.kind === 'hydrate') {
      await renderRows(data.rows, async row =>
        row.skipped || row.status === 'unfinished'
          ? row
          : mergeDesign(await renderProjectRow(row, row, row.pins, row.sequenceNotes), row)
      );
    } else if (data.kind === 'read') {
      if (data.file.size > MAX_BATCH_BYTES) throw new Error(sequenceImportText(data.language)('batchTableLimit'));
      let table: BatchTable;
      if (/\.xlsx$/i.test(data.file.name)) {
        const { readSheet } = await import('read-excel-file/web-worker');
        table = batchTableFromSheet(await readSheet(data.file, 1));
      } else {
        table = readBatchTable(await data.file.text(), data.separator);
      }
      rendered = [];
      reply({ kind: 'table', table, mapping: inferBatchMapping(table) });
    } else if (data.kind === 'render') {
      const provenance = { source: 'batch-abml' } as const;
      await renderRows(batchInputs(data.table, data.mapping), row => {
        const split = splitAbmlSequences(row.source);
        const sequences = split.sequences;
        const rendered = renderBatchRow(
          { ...row, source: split.abml, original: split.abml },
          {
            ...(sequences?.length ? { sequences } : {}),
          }
        );
        return {
          ...rendered,
          ...(sequences?.length ? { sequences } : {}),
          statusReasons: rendered.warnings,
          classificationReviews: [],
          provenance,
        };
      });
    } else if (data.kind === 'annotate') {
      const molecules = await annotateBatchSequences(
        data.table,
        data.columns,
        data.endpoint,
        (done, total, pairing = false) => reply({ kind: 'annotating', done, total, pairing }),
        data.autoPair,
        signal, data.language
      );
      await renderRows(molecules, (molecule, index) => renderAnnotatedRow(molecule, index, data.endpoint, data.language));
    } else if (data.kind === 'fasta') {
      const retry = new Map(rendered.filter(row => data.retry && needsRetry(row)).map(row => [row.id, row.index]));
      const inputs = await readBatchFasta(
        data.files,
        rendered.filter(row => !retry.has(row.id)).map(row => row.id),
        data.mode, data.language
      );
      const molecules = await annotateBatchFasta(
        inputs,
        data.endpoint,
        data.autoPair,
        (done, total, pairing = false) => reply({ kind: 'annotating', done, total, pairing }),
        signal, data.language
      );
      const start = data.mode === 'append' ? rendered.length : 0;
      const rows: BatchDisplayRow[] = [];
      for (const [index, molecule] of molecules.entries()) {
        rows.push(await renderAnnotatedRow(molecule, retry.get(molecule.id) ?? start + index, data.endpoint, data.language));
      }
      if (data.mode === 'replace') rendered = rows;
      else for (const row of rows) rendered[row.index] = row;
      reply({ kind: 'fastaRows', mode: data.mode, rows });
    } else if (data.kind === 'edit' || data.kind === 'rename' || data.kind === 'reclassifyVhh') {
      const index = data.kind === 'edit' ? data.row.index : data.index;
      const previous = rendered[index];
      if (!previous) throw new Error('The batch row no longer exists.');
      let project: EditorProject = previous;
      let input: BatchInput = previous;
      if (data.kind === 'edit') {
        project = data;
        input = data.row;
      } else if (data.kind === 'rename') {
        project = { ...previous, moleculeName: data.name };
        input = { ...previous, id: data.name };
      } else {
        const group = previous.classificationReviews.find(review => review.domainIds[0] === data.domainId);
        if (!group || !previous.domainAnnotations) throw new Error('The VH/VHH review no longer exists.');
        const before = withDomainMetadata(
          withDomainSequences(parseAbml(previous.source).molecule, previous.sequences),
          previous.domainMetadata
        );
        const { molecule, domainAnnotations } = resolveClassificationReview(
          before,
          previous.domainAnnotations,
          group,
          data.action
        );
        const sequences = extractDomainSequences(molecule);
        project = {
          ...previous,
          ...(sequences.length ? { sequences } : {}),
          domainAnnotations,
          domainMetadata: extractDomainMetadata(molecule),
          annotations: validatedStructureAnnotations(molecule, previous.annotations),
        };
        if (data.action === 'switch') input = { ...previous, source: serializeStructureAbml(molecule) };
      }
      const row = mergeDesign(
        {
          ...(await renderProjectRow(input, project, project.pins, previous.sequenceNotes)),
          importedId: previous.importedId ?? previous.id,
          ...(previous.annotationEndpoint ? { annotationEndpoint: previous.annotationEndpoint } : {}),
          ...(previous.autoPaired ? { autoPaired: previous.autoPaired } : {}),
        },
        previous
      );
      rendered[row.index] = row;
      reply({ kind: 'edited', row });
    } else if (data.kind === 'export') {
      reply({
        kind: 'exported',
        format: data.format,
        content: batchResultsCsv(rendered),
      });
    }
    reply({ kind: 'done' });
  } catch (error) {
    const sequenceRequest = data.kind === 'annotate' || data.kind === 'fasta';
    const t = sequenceImportText('language' in data ? data.language : 'en');
    const message =
      error instanceof DuplicateFastaName
        ? t('batchFastaDuplicate', { name: error.moleculeName })
        : sequenceRequest && error instanceof DOMException && error.name === 'TimeoutError'
          ? t('timeout')
          : error instanceof SequenceRequestError
            ? t(error.code, error.params)
            : error instanceof Error
              ? error.message
              : t('batchRunError');
    reply({ kind: 'error', message });
  }
}

// Keep exports and edits behind earlier renders even while numbering hashes are in flight.
let requests = Promise.resolve();
let active: AbortController | undefined;
self.addEventListener('message', ({ data }: MessageEvent<BatchRequest>) => {
  if (data.kind === 'stop') {
    active?.abort();
    return;
  }
  requests = requests.then(async () => {
    active = data.kind === 'annotate' || data.kind === 'fasta' ? new AbortController() : undefined;
    try {
      await handleRequest(data, active?.signal);
    } finally {
      active = undefined;
    }
  });
});
