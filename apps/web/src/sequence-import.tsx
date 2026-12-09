import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, ReactElement } from 'react';
import { assess } from './editor-state';
import { FARICIMAB_CHAINS } from './gallery-faricimab';
import { annotateSequences, duplicateSymmetricChains, inspectSymmetricFcCandidate, MAX_SEQUENCE_CHAINS, readFasta } from './sequence-request';
import type { SequenceChain, SequenceMolecule } from './sequence-request';
import { domainNumberingMessages, loadSequenceImportLanguage, rememberSequenceImportLanguage, sequenceImportText } from './sequence-import-language';
import { StructurePreview } from './structure-preview';

type DraftChain = SequenceChain & { key: number };
const FIRST_CHAIN: DraftChain = { key: 1, name: 'Chain 1', sequence: '' };

export function SequenceImport({ theme, initialEndpoint, onClose, onLoad, onEndpointConfirmed }: {
  theme: 'light' | 'dark'; initialEndpoint: string; onClose: () => void; onLoad: (molecule: SequenceMolecule) => void;
  onEndpointConfirmed: (endpoint: string) => void;
}): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null);
  const preview = useRef<HTMLElement>(null);
  const serviceSettings = useRef<HTMLDetailsElement>(null);
  const title = useId();
  const nextKey = useRef(2);
  const request = useRef<AbortController | undefined>(undefined);
  const [chains, setChains] = useState<DraftChain[]>([FIRST_CHAIN]);
  const [endpoint, setEndpoint] = useState(initialEndpoint);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | { count: number; expected: number }>('');
  const [result, setResult] = useState<{ molecule: SequenceMolecule; notes: string[]; fcCandidate: ReturnType<typeof inspectSymmetricFcCandidate> }>();
  const [language, setLanguage] = useState(loadSequenceImportLanguage);
  const t = sequenceImportText(language);
  const notes = [...(result?.notes ?? []), ...domainNumberingMessages(language, result?.molecule.domainNumberingIssues)];

  useEffect(() => {
    const modal = dialog.current;
    modal?.showModal();
    modal?.querySelector('textarea')?.focus();
    return () => request.current?.abort();
  }, []);

  useEffect(() => { if (result) preview.current?.focus(); }, [result]);

  function updateChains(next: DraftChain[]): void {
    setChains(next);
    setResult(undefined);
    setMessage('');
  }

  function addChain() {
    const key = nextKey.current++;
    let number = key;
    while (chains.some(({ name }) => name.trim() === `Chain ${number}`)) number++;
    updateChains([...chains, { key, name: `Chain ${number}`, sequence: '' }]);
  }

  async function importFile(file: File) {
    setBusy(true);
    setMessage('');
    setResult(undefined);
    try {
      const imported = await readFasta(file);
      updateChains(imported.map((chain) => ({ ...chain, key: nextKey.current++ })));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t('uploadError'));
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
      const { molecule: parsed, diagnostics } = assess(molecule.abml);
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
      setResult({ molecule, fcCandidate, notes: [...molecule.pending, molecule.specificity_note, ...diagnostics.map(({ message }) => message)].filter(Boolean) });
    } catch (error) {
      if (controller.signal.aborted) return;
      const timeout = error instanceof DOMException && error.name === 'TimeoutError';
      const detail = timeout ? t('timeout') : error instanceof TypeError ? t('unreachable')
        : error instanceof Error ? error.message : t('annotationError');
      if (serviceSettings.current && (timeout || error instanceof SyntaxError || error instanceof TypeError ||
        /^(?:(?:the )?sequence service|use a local HTTP address)/i.test(detail))) {
        serviceSettings.current.open = true;
      }
      setMessage(detail);
    } finally {
      request.current = undefined;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <dialog className="sequence-dialog" lang={language} ref={dialog} aria-labelledby={title} onClose={onClose}>
    <header>
      <div className="row wrap">
        <h2 id={title}>{t('title')}</h2>
        <label className="row hint">{t('language')} <select value={language} onChange={(event) => {
          const next = event.currentTarget.value === 'zh' ? 'zh' : 'en';
          setLanguage(next);
          rememberSequenceImportLanguage(next);
        }}><option value="en" lang="en">English</option><option value="zh" lang="zh">简体中文</option></select></label>
      </div>
      <p className="hint">{t('instructions')}</p>
    </header>
    <form onSubmit={submit}>
      <fieldset disabled={busy}>
        <button type="button" data-hint={t('useExampleHint')}
          onClick={() => updateChains(FARICIMAB_CHAINS.map((chain) => ({ ...chain, key: nextKey.current++ })))}>{t('useExample')}</button>
        <label className="field stacked">{t('upload')} <span className="hint">{t('uploadHint')}</span>
          <input type="file" aria-label={t('upload')} accept=".fa,.faa,.fasta,.fas" onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void importFile(file);
          }}/>
        </label>
        <ol className="sequence-chains" aria-label={t('moleculeChains')}>{chains.map(({ key, name, sequence }, index) => <li key={key}>
          <div className="sequence-chain-heading">
            <label className="field stacked">{t('chainName', { number: index + 1 })}<input value={name} maxLength={200} onChange={(event) => {
              const next = event.currentTarget.value;
              updateChains(chains.map((chain, row) => row === index ? { ...chain, name: next } : chain));
            }}/></label>
            <button type="button" aria-label={t('removeChain', { number: index + 1 })} disabled={chains.length === 1}
              data-hint={chains.length === 1 ? t('keepChain') : t('removeHint', { number: index + 1 })}
              onClick={() => updateChains(chains.filter((chain) => chain.key !== key))}>{t('remove')}</button>
          </div>
          <label className="field stacked">{t('sequence')}<textarea aria-label={t('chainSequence', { number: index + 1 })} rows={4} value={sequence} spellCheck={false} placeholder={t('sequencePlaceholder')} onChange={(event) => {
            const next = event.currentTarget.value;
            updateChains(chains.map((chain, row) => row === index ? { ...chain, sequence: next } : chain));
          }}/></label>
        </li>)}</ol>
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
      {message && <p className="alert" role="alert">{typeof message === 'string' ? message : t('assemblyMismatch', message)}</p>}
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
        <StructurePreview abml={result.molecule.abml} annotations={result.molecule.annotations} domainAnnotations={result.molecule.domainAnnotations} theme={theme} label={t('inferredFormat')}/>
        {notes.length > 0 && <ul>{notes.map((note, index) => <li key={index}>{note}</li>)}</ul>}
      </section>}
      <footer className="row wrap end">
        <button type="button" data-hint={t('cancelHint')} onClick={() => dialog.current?.close()}>{t('cancel')}</button>
        <button type="submit" className={result ? undefined : 'primary'} disabled={busy}
          data-hint={t('annotateHint')}>{t(busy ? 'working' : 'annotate')}</button>
        {result && <button type="button" disabled={busy} className="primary" data-hint={t('loadHint')} onClick={() => {
          onLoad(result.molecule);
          dialog.current?.close();
        }}>{t('load')}</button>}
      </footer>
    </form>
  </dialog>;
}
