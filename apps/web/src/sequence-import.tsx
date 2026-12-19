import { useConfirmDialog } from './ui';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent, ReactElement } from 'react';
import { assess } from './editor-state';
import { FARICIMAB_CHAINS } from './gallery-faricimab';
import { SequenceRequestError, MAX_RESIDUES, ambiguousResidues, annotateSequences, duplicateSymmetricChains, FASTA_FILE_PATTERN, FASTA_FILE_TYPES, inspectSymmetricFcCandidate, MAX_SEQUENCE_CHAINS, parseFasta, readFasta } from './sequence-request';
import type { SequenceChain, SequenceMolecule } from './sequence-request';
import { domainNumberingMessages, evidenceText, sequenceImportText } from './sequence-import-language';
import type { LanguagePreference } from './sequence-import-language';
import { Icon } from './ui';
import { StructurePreview } from './structure-preview';

type DraftChain = SequenceChain & { key: number; automatic?: boolean };
const FIRST_CHAIN: DraftChain = { key: 1, automatic: true, name: '', sequence: '' };

export function SequenceImport({ initialEndpoint, onClose, onLoad, onEndpointConfirmed, language }: LanguagePreference & {
  initialEndpoint: string; onClose: () => void; onLoad: (molecule: SequenceMolecule, name?: string) => void;
  onEndpointConfirmed: (endpoint: string) => void;
}): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const newChain = useRef<HTMLTextAreaElement>(null);
  const addedKey = useRef<number>(undefined);
  const preview = useRef<HTMLElement>(null);
  const serviceSettings = useRef<HTMLDetailsElement>(null);
  const title = useId();
  const nextKey = useRef(2);
  const request = useRef<AbortController | undefined>(undefined);
  const t = sequenceImportText(language);
  const [fileStem, setFileStem] = useState<string>();
  const [example, setExample] = useState(false);
  const [chains, setChains] = useState<DraftChain[]>([{ ...FIRST_CHAIN, name: t('chainNumber', { number: 1 }) }]);
  const [endpoint, setEndpoint] = useState(initialEndpoint);
  const [busy, setBusy] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [message, setMessage] = useState<string | SequenceRequestError | { count: number; expected: number }>('');
  const [result, setResult] = useState<{ molecule: SequenceMolecule; notes: string[]; fcCandidate: ReturnType<typeof inspectSymmetricFcCandidate> }>();
  const { confirm, confirmDialog } = useConfirmDialog();
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!busy) return;
    const start = Date.now();
    setElapsed(0);
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [busy]);
  const dirty = !!result || chains.some(c => c.sequence.trim() || !c.automatic);
  function allowReplace(count: number) {
    return !dirty || confirm({ title: t('replacePaste'), body: t('replaceRecords', { count }), danger: true, confirmLabel: t('confirm') });
  }
  async function closeImport() {
    if (busy) return;
    if (!dirty || await confirm({ title: t('cancel'), body: t('importDiscard'), danger: true, confirmLabel: t('confirm') })) dialog.current?.close();
  }
  const notes = [...(result?.notes ?? []), ...domainNumberingMessages(language, result?.molecule.domainNumberingIssues)];

  useEffect(() => {
    const modal = dialog.current;
    modal?.showModal();
    modal?.querySelector('textarea')?.focus();
    return () => request.current?.abort();
  }, []);

  useEffect(() => {
    if (!result) return;
    preview.current?.focus({ preventScroll: true });
    scrollTo(preview.current);
  }, [result]);

  useLayoutEffect(() => {
    if (addedKey.current === undefined) return;
    addedKey.current = undefined;
    newChain.current?.focus({ preventScroll: true });
    scrollTo(newChain.current?.closest('li') ?? null);
  }, [chains]);

  function scrollTo(element: HTMLElement | null) {
    const scroller = body.current;
    if (!scroller || !element) return;
    const frame = scroller.getBoundingClientRect();
    const target = element.getBoundingClientRect();
    if (target.top < frame.top || target.bottom > frame.bottom) {
      scroller.scrollTo({ top: scroller.scrollTop + target.top - frame.top - 12 });
    }
  }

  function updateChains(next: DraftChain[], isExample = false): void {
    setExample(isExample);
    if (isExample || next.every(c => !chains.some(old => c.key === old.key))) setFileStem(undefined);
    setChains(next);
    setResult(undefined);
    setMessage('');
  }

  function addChain() {
    const key = nextKey.current++;
    addedKey.current = key;
    let number = key;
    while (chains.some(({ name }) => name.trim() === t('chainNumber', { number }))) number++;
    updateChains([...chains, { key, automatic: true, name: t('chainNumber', { number }), sequence: '' }]);
  }

  async function importFiles(files: FileList) {
    if (busy || !files.length) return;
    const file = files[0]!;
    if (files.length !== 1) { setMessage(t('singleFasta')); return; }
    if (!FASTA_FILE_PATTERN.test(file.name)) { setMessage(t('batchFastaTypes')); return; }
    setBusy(true);
    setMessage('');
    try {
      const imported = await readFasta(file);
      if (!await allowReplace(imported.length)) return;
      updateChains(imported.map((chain) => ({ ...chain, key: nextKey.current++ })));
      setFileStem(file.name.replace(FASTA_FILE_PATTERN, ''));
    } catch (error) {
      setMessage(error instanceof SequenceRequestError ? error : t('uploadError'));
    } finally { setBusy(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void annotate(chains);
  }

  async function annotate(input: readonly DraftChain[], assemble = false) {
    if (busy) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setMessage('');
    if (!assemble) setResult(undefined);
    try {
      const molecule = await annotateSequences(input, endpoint, controller.signal);
      if (controller.signal.aborted) return;
      const { molecule: parsed, diagnostics } = assess(molecule.abml, molecule.sequences, molecule.domainMetadata);
      if (!parsed.chains.length || diagnostics.some(({ severity }) => severity === 'error')) {
        if (serviceSettings.current) serviceSettings.current.open = true;
        setMessage(t('invalidAbml'));
        return;
      }
      if (assemble && parsed.chains.length !== input.length) {
        setMessage({ count: parsed.chains.length, expected: input.length });
        return;
      }
      onEndpointConfirmed(endpoint);
      if (assemble) setChains([...input]);
      const fcCandidate = parsed.chains.length === input.length ? inspectSymmetricFcCandidate(parsed, molecule.domainAnnotations) : 'none';
      const ambiguous = input.flatMap(({ name, sequence }) => {
        const residues = ambiguousResidues(sequence);
        return residues ? [t('ambiguousImport', { name: name.trim(), residues })] : [];
      });
      setResult({ molecule, fcCandidate, notes: [...new Set([
        ...ambiguous,
        ...molecule.warnings?.map(({ message }) => message) ?? [],
        ...diagnostics.filter(({ severity }) => severity !== 'info').map(({ message }) => message),
      ])] });
    } catch (error) {
      if (controller.signal.aborted) return;
      const timeout = error instanceof DOMException && error.name === 'TimeoutError';
      const detail = timeout ? t('timeout') : error instanceof TypeError ? t('unreachable')
        : error instanceof Error ? error.message : t('annotationError');
      if (serviceSettings.current && (timeout || error instanceof SyntaxError || error instanceof SequenceRequestError && error.code === 'unreachable' ||
        /^(?:(?:the )?sequence service|use a local HTTP address)/i.test(detail))) {
        serviceSettings.current.open = true;
      }
      setMessage(error instanceof SequenceRequestError ? error : detail);
    } finally {
      if (request.current === controller) request.current = undefined;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function stop() {
    request.current?.abort();
    request.current = undefined;
    setBusy(false);
    setMessage(t('annotationStopped'));
    requestAnimationFrame(() => dialog.current?.querySelector<HTMLTextAreaElement>('textarea')?.focus());
  }

  return <>{confirmDialog}<dialog onCancel={event => {
    event.preventDefault(); if (request.current) stop(); else void closeImport();
  }} onClick={e => {
    if (e.target !== e.currentTarget) return;
    const r = e.currentTarget.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) void closeImport();
  }} className="sequence-dialog sequence-import-dialog"  lang={language} ref={dialog} aria-labelledby={title} onClose={onClose} data-dropping={dropping || undefined}
    onDragOver={event => {
      if (!event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = busy ? 'none' : 'copy';
      if (!busy) setDropping(true);
    }}
    onDragLeave={event => { if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDropping(false); }}
    onDrop={event => { event.preventDefault(); setDropping(false); void importFiles(event.dataTransfer.files); }}>
    <header>
      <div className="row"><h2 id={title}>{t('title')}</h2><button type="button" disabled={busy} aria-label={t('cancel')} onClick={() => void closeImport()}>×</button></div>
      <p className="hint">{t('instructions')}</p>
    </header>
    <form aria-busy={busy} onSubmit={submit}>
      <div className="sequence-dialog-body" ref={body}>
        <fieldset disabled={busy}>
          <button type="button" data-hint={t('useExampleHint')}
            onClick={async () => { if (await allowReplace(FARICIMAB_CHAINS.length)) updateChains(FARICIMAB_CHAINS.map((chain) => ({ ...chain, key: nextKey.current++ })), true); }}>{t('useExample')}</button>
          <label className="compact-dropzone" data-dropping={dropping || undefined} data-disabled={busy || undefined}>
            <input type="file" aria-label={t('upload')} accept={FASTA_FILE_TYPES} onChange={event => {
              if (event.currentTarget.files) void importFiles(event.currentTarget.files);
              event.currentTarget.value = '';
            }}/>
            <Icon name="upload" size={22}/>
            <span><strong>{t('dropFasta')}</strong><small>{t('uploadHint')}</small></span>
          </label>
          <ol className="sequence-chains" aria-label={t('moleculeChains')}>{chains.map(({ key, name, sequence }, index) => {
            const duplicate = chains.some(c => c.key !== key && c.name.trim() === name.trim());
            const invalid = !!sequence.trim() && (!/^[A-Z]+[*]?$/i.test(sequence.replace(/\s/g, '')) || sequence.replace(/\s/g, '').replace(/\*$/, '').length > MAX_RESIDUES);
            return <li key={key}>
            <div className="sequence-chain-heading">
              <label className="field stacked">{t('chainName', { number: index + 1 })}<input aria-invalid={duplicate} aria-describedby={duplicate ? `name-${key}` : undefined} value={name} maxLength={200} onChange={(event) => {
                const next = event.currentTarget.value;
                updateChains(chains.map((chain, row) => row === index ? { ...chain, automatic: false, name: next } : chain));
              }}/></label>
              <button type="button" aria-label={t('removeChain', { number: index + 1 })} disabled={chains.length === 1}
                data-hint={chains.length === 1 ? t('keepChain') : t('removeHint', { number: index + 1 })}
                onClick={() => updateChains(chains.filter((chain) => chain.key !== key))}>{t('remove')}</button>
            </div>
            <label className="field stacked">{t('sequence')}<textarea aria-invalid={invalid} aria-describedby={invalid ? `seq-${key}` : undefined} onPaste={async event => {
              const text = event.clipboardData.getData('text');
              if (!/^\s*>/m.test(text)) return;
              event.preventDefault();
              try {
                const records = parseFasta(text);
                if (!await allowReplace(records.length)) return;
                updateChains(records.map(chain => ({ ...chain, key: nextKey.current++ })));
              } catch (error) {
                setMessage(error instanceof SequenceRequestError ? error : t('uploadError'));
              }
            }} ref={key === addedKey.current ? newChain : undefined} aria-label={t('chainSequence', { number: index + 1 })} rows={4} value={sequence} spellCheck={false} placeholder={t('sequencePlaceholder')} onChange={(event) => {
              const next = event.currentTarget.value;
              updateChains(chains.map((chain, row) => row === index ? { ...chain, sequence: next } : chain));
            }}/></label>
            <small>{sequence.replace(/\s/g, '').replace(/\*$/, '').length} aa</small>
            {duplicate && <p role="alert" id={`name-${key}`} className="field-error">{t('requestDuplicate', { label: name })}</p>}
            {invalid &&
              <p role="alert" id={`seq-${key}`} className="field-error">{t('requestResidues', { label: name, limit: MAX_RESIDUES })}</p>}
          </li>; })}</ol>
          <button type="button" disabled={chains.length >= MAX_SEQUENCE_CHAINS}
            data-hint={chains.length >= MAX_SEQUENCE_CHAINS ? t('limit', { number: MAX_SEQUENCE_CHAINS }) : t('addHint')} onClick={addChain}>{t('addChain')}</button>
          <details className="sequence-service-settings" ref={serviceSettings}>
            <summary>{t('service', { endpoint })}</summary>
            <label className="field stacked sequence-service">{t('serviceUrl')}<input type="url" required value={endpoint} onInvalid={() => {
              if (serviceSettings.current) serviceSettings.current.open = true;
            }} onChange={(event) => {
              setEndpoint(event.currentTarget.value);
              setResult(undefined);
              setMessage('');
            }}/></label>
            <p className="hint">{t('serviceHint')}</p>
          </details>
        </fieldset>
        {message && <p className="alert" role="alert">{typeof message === 'string' ? message : message instanceof SequenceRequestError ? t(message.code, message.params) : t('assemblyMismatch', message)}</p>}
        {result && <section className="sequence-result" ref={preview} tabIndex={-1} aria-label={t('preview')}>
          <h3>{t('heading')}</h3>
          <p className="hint">{t('count')}</p>
          {result.fcCandidate === 'heterodimer' && <p className="hint">{t('heterodimer')}</p>}
          {result.fcCandidate === 'symmetric' && <>
            <p className="hint">{t('symmetric')}</p>
            <button type="button" disabled={busy} onClick={() => void annotate(duplicateSymmetricChains(chains)
              .map((chain, index) => ({ ...chain, key: chains[index]?.key ?? nextKey.current++ })), true)}>
              {t('assemble', { input: chains.length, output: 2 * chains.length })}
            </button>
          </>}
          <StructurePreview abml={result.molecule.abml} sequences={result.molecule.sequences} annotations={result.molecule.annotations} domainAnnotations={result.molecule.domainAnnotations} domainMetadata={result.molecule.domainMetadata} label={t('inferredFormat')}/>
          {notes.length > 0 && <ul>{notes.map((note, index) => <li key={index}>{evidenceText(t, note)}</li>)}</ul>}
        </section>}
      </div>
      <footer className="row wrap end">
        {busy && <span role="status">{request.current ? t('annotationElapsed', { seconds: elapsed }) : t('readElapsed')}</span>}
        {busy && request.current ? <button type="button" onClick={stop}>{t('stopAnnotation')}</button>
          : <button type="button" disabled={busy} data-hint={t('cancelHint')} onClick={() => void closeImport()}>{t('cancel')}</button>}
        <button type="submit" className={result ? undefined : 'primary'} disabled={busy}
          data-hint={t('annotateHint')}>{t(busy ? 'working' : 'annotate')}</button>
        {result && <button type="button" disabled={busy} className="primary" data-hint={t('loadHint')} onClick={() => {
          onLoad(result.molecule, example ? 'Faricimab' : fileStem);
          dialog.current?.close();
        }}>{t('load')}</button>}
      </footer>
    </form>
  </dialog></>;
}
