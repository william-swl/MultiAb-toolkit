import { findFcUnits } from '@multiab/core';
import type { AbmlMolecule } from '@multiab/core';
import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, ReactElement } from 'react';
import { assess } from './editor-state';
import { FARICIMAB_CHAINS } from './gallery-faricimab';
import { annotateSequences, MAX_SEQUENCE_CHAINS, readFasta, symmetricIggChains } from './sequence-request';
import type { SequenceChain, SequenceMolecule } from './sequence-request';
import { StructurePreview } from './structure-preview';

type DraftChain = SequenceChain & { key: number };
const FIRST_CHAIN: DraftChain = { key: 1, name: 'Chain 1', sequence: '' };

function isHalfIgg(molecule: AbmlMolecule): boolean {
  if (molecule.chains.length !== 2) return false;
  const units = findFcUnits(molecule);
  const heavyIndex = units[0]?.chains[0];
  if (units.length !== 1 || units[0]?.chains.length !== 1 || heavyIndex === undefined) return false;
  const heavy = molecule.chains[heavyIndex]!.domains;
  const light = molecule.chains[1 - heavyIndex]!.domains;
  return ['VH-CH1-H-CH2-CH3', 'VH-CH1-CH2-CH3'].includes(heavy.map(({ type }) => type).join('-')) &&
    light.map(({ type }) => type).join('-') === 'VL-CL' && heavy.every(({ modifiers, commentGroups }) =>
      !modifiers.some(flag => ['>', '@', '+', '_'].includes(flag)) &&
      !commentGroups.flat().some(({ key, value }) => key === 'NOTE' && /\b(?:S354C|Y349C)\b/.test(value)));
}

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
  const [message, setMessage] = useState('');
  const [result, setResult] = useState<{ molecule: SequenceMolecule; notes: string[]; halfIgg: boolean }>();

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
      setMessage(error instanceof Error ? error.message : 'Could not read the FASTA file.');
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
        throw new Error('The sequence service returned invalid AbML. The Editor has not changed.');
      }
      onEndpointConfirmed(endpoint);
      if (assemble) {
        if (parsed.chains.length !== input.length) throw new Error('The sequence service did not return four chain copies.');
        setChains([...input]);
      }
      setResult({ molecule, halfIgg: isHalfIgg(parsed), notes: [...molecule.pending, molecule.specificity_note, ...diagnostics.map(({ message }) => message)].filter(Boolean) });
    } catch (error) {
      if (controller.signal.aborted) return;
      const detail = error instanceof DOMException && error.name === 'TimeoutError' ? 'The sequence service timed out. Try again.'
        : error instanceof TypeError ? 'Could not reach the sequence service. Check that it is running and allows this site.'
        : error instanceof Error ? error.message : 'Sequence annotation failed.';
      if (serviceSettings.current && (error instanceof SyntaxError ||
        /^(?:(?:the )?sequence service|could not reach the sequence service|use a local HTTP address)/i.test(detail))) {
        serviceSettings.current.open = true;
      }
      setMessage(detail);
    } finally {
      request.current = undefined;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <dialog className="sequence-dialog" ref={dialog} aria-labelledby={title} onClose={onClose}>
    <header><h2 id={title}>Start from sequences</h2><p className="hint">Enter one row per chain copy. All chains form one molecule.</p></header>
    <form onSubmit={submit}>
      <fieldset disabled={busy}>
        <button type="button" data-hint="Replace the chain list with the four Faricimab reference chains"
          onClick={() => updateChains(FARICIMAB_CHAINS.map((chain) => ({ ...chain, key: nextKey.current++ })))}>Use Faricimab example</button>
        <label className="field stacked">Upload FASTA <span className="hint">Replaces the chain list with the file’s records.</span>
          <input type="file" aria-label="Upload FASTA" accept=".fa,.faa,.fasta,.fas" onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void importFile(file);
          }}/>
        </label>
        <ol className="sequence-chains" aria-label="Molecule chains">{chains.map(({ key, name, sequence }, index) => <li key={key}>
          <div className="sequence-chain-heading">
            <label className="field stacked">Chain {index + 1} name<input value={name} maxLength={200} onChange={(event) => {
              const next = event.currentTarget.value;
              updateChains(chains.map((chain, row) => row === index ? { ...chain, name: next } : chain));
            }}/></label>
            <button type="button" aria-label={`Remove chain ${index + 1}`} disabled={chains.length === 1}
              data-hint={chains.length === 1 ? 'Keep at least one chain' : `Remove chain ${index + 1} from this import`}
              onClick={() => updateChains(chains.filter((chain) => chain.key !== key))}>Remove</button>
          </div>
          <label className="field stacked">Amino-acid sequence<textarea aria-label={`Chain ${index + 1} sequence`} rows={4} value={sequence} spellCheck={false} placeholder="Paste a protein sequence" onChange={(event) => {
            const next = event.currentTarget.value;
            updateChains(chains.map((chain, row) => row === index ? { ...chain, sequence: next } : chain));
          }}/></label>
        </li>)}</ol>
        <button type="button" disabled={chains.length >= MAX_SEQUENCE_CHAINS}
          data-hint={chains.length >= MAX_SEQUENCE_CHAINS ? `This import supports up to ${MAX_SEQUENCE_CHAINS} chains` : 'Add a row for another chain copy'} onClick={addChain}>Add chain</button>
        <details className="sequence-service-settings" ref={serviceSettings}>
          <summary>Sequence service ({endpoint})</summary>
          <label className="field stacked sequence-service">Sequence service URL<input type="url" required value={endpoint} onInvalid={() => {
            if (serviceSettings.current) serviceSettings.current.open = true;
          }} onChange={(event) => {
            setEndpoint(event.currentTarget.value);
            setResult(undefined);
            setMessage('');
          }}/></label>
          <p className="hint">Annotate sends these sequences to the service above. If the request succeeds, the editor uses this service for numbering refreshes.</p>
        </details>
      </fieldset>
      {message && <p className="alert" role="alert">{message}</p>}
      {result && <section className="sequence-result" ref={preview} tabIndex={-1} aria-label="Annotation preview">
        <h3>Review the inferred format</h3>
        <p className="hint">Chain copy counts are based on the input rows, not inferred.</p>
        {result.halfIgg && <>
          <p className="hint">One heavy chain and one light chain were found. This preview shows a half-antibody.</p>
          <button type="button" disabled={busy} onClick={() => void annotate(symmetricIggChains(chains)
            .map((chain, index) => ({ ...chain, key: chains[index]?.key ?? nextKey.current++ })), true)}>Assemble symmetric IgG (×2 copies)</button>
        </>}
        <StructurePreview abml={result.molecule.abml} annotations={result.molecule.annotations} domainAnnotations={result.molecule.domainAnnotations} theme={theme} label="Inferred antibody format"/>
        {result.notes.length > 0 && <ul>{result.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>}
      </section>}
      <footer className="row wrap end">
        <button type="button" data-hint="Close the import without changing the canvas" onClick={() => dialog.current?.close()}>Cancel</button>
        <button type="submit" className={result ? undefined : 'primary'} disabled={busy}
          data-hint="Send the entered chains to the sequence service">{busy ? 'Working…' : 'Annotate sequences'}</button>
        {result && <button type="button" disabled={busy} className="primary" data-hint="Load the reviewed result into the canvas" onClick={() => {
          onLoad(result.molecule);
          dialog.current?.close();
        }}>Load into Editor</button>}
      </footer>
    </form>
  </dialog>;
}
