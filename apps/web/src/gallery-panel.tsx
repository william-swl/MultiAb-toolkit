import { useEffect, useRef, useState } from 'react';
import { assess, sequenceProvenance } from './editor-state';
import type { EditorProject } from './editor-state';
import { GALLERY } from './gallery';
import { annotateSequences } from './sequence-request';
import type { SequenceMolecule } from './sequence-request';
import { StructurePreview } from './structure-preview';

export function GalleryPanel({ active, theme, endpoint, onEndpointChange, onPick }: {
  active: boolean; theme: 'light' | 'dark'; endpoint: string;
  onEndpointChange: (endpoint: string) => void;
  onPick: (abml: string, title: string, project: EditorProject) => void;
}) {
  const [selected, setSelected] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; molecule: SequenceMolecule } | { key: string; error: string }>();
  const cache = useRef(new Map<string, SequenceMolecule>());
  const entry = GALLERY[selected] ?? GALLERY[0]!;
  const key = `${endpoint}\n${entry.name}`;
  useEffect(() => {
    if (!active || !entry.chains) return;
    const cached = cache.current.get(key);
    if (cached) { setResult({ key, molecule: cached }); return; }
    const controller = new AbortController();
    void annotateSequences(entry.chains, endpoint, controller.signal).then(molecule => {
      if (controller.signal.aborted) return;
      const parsed = assess(molecule.abml, molecule.sequences);
      if (!parsed.molecule.chains.length || parsed.diagnostics.some(({ severity }) => severity === 'error')) {
        throw new Error('The sequence service returned invalid AbML.');
      }
      cache.current.set(key, molecule);
      setResult({ key, molecule });
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      const message = error instanceof TypeError ? 'Could not reach the sequence service.'
        : error instanceof Error ? error.message : 'The reference could not be annotated.';
      setResult({ key, error: message });
    });
    return () => controller.abort();
  }, [active, attempt, endpoint, entry, key]);
  const current = result?.key === key ? result : undefined;
  const molecule = current && 'molecule' in current ? current.molecule : undefined;
  const preview = entry.topology ?? molecule?.abml;
  return <div className="gallery-panel">
    <ul className="gallery-list" aria-label="Antibodies">{GALLERY.map(({ name }, index) => <li key={name}>
      <button type="button" aria-pressed={selected === index} data-hint={`Preview the ${name} reference`} onClick={() => setSelected(index)}>{name}</button>
    </li>)}</ul>
    <section className="gallery-detail" aria-label={`${entry.name} details`}>
      <header className="gallery-detail-header">
        <h3>{entry.name}</h3>
        <button type="button" className="primary" data-hint="Load this reference into the canvas" disabled={!preview} onClick={() => {
          if (preview) onPick(preview, entry.name, { sequences: molecule?.sequences, annotations: molecule?.annotations, domainAnnotations: molecule?.domainAnnotations,
            domainNumberingIssues: molecule?.domainNumberingIssues,
            provenance: sequenceProvenance('gallery', preview, molecule ?? {}) });
        }}>Open in Editor</button>
      </header>
      {active && (preview ? <StructurePreview abml={preview} theme={theme} label={`${entry.name} format`}
        sequences={molecule?.sequences} annotations={molecule?.annotations} domainAnnotations={molecule?.domainAnnotations}/>
        : current && 'error' in current ? <form className="gallery-service-error" onSubmit={event => {
          event.preventDefault();
          const nextEndpoint = new FormData(event.currentTarget).get('endpoint');
          if (typeof nextEndpoint !== 'string') return;
          onEndpointChange(nextEndpoint.trim());
          setResult(undefined);
          setAttempt(value => value + 1);
        }}>
          <p className="alert" role="alert">{current.error}</p>
          <label className="field stacked">Sequence service URL
            <input name="endpoint" type="url" required defaultValue={endpoint}/>
          </label>
          <button type="submit">Retry annotation</button>
        </form> : <p role="status">Annotating reference…</p>)}
      <dl>
        <div><dt>Target</dt><dd>{entry.target}</dd></div>
        <div><dt>Format and chains</dt><dd>{entry.format}</dd></div>
        <div><dt>Sequence coverage</dt><dd>{entry.sequenceSummary}</dd></div>
        <div><dt>Reported mutations and modifications</dt><dd><ul>{entry.modifications.map((item) => <li key={item}>{item}</li>)}</ul></dd></div>
        <div><dt>Sources</dt><dd><ul>{entry.sources.map(({ url, label }) => <li key={url}><a href={url} target="_blank" rel="noreferrer">{label}</a></li>)}</ul></dd></div>
      </dl>
    </section>
  </div>;
}
