import { galleryTextKeys, useWorkbenchText } from './sequence-import-language';
import { useEffect, useRef, useState } from 'react';
import { assess, sequenceProvenance } from './editor-state';
import type { EditorProject } from './editor-state';
import { annotateGalleryAntigens, GALLERY } from './gallery';
import { annotateSequences } from './sequence-request';
import type { SequenceMolecule } from './sequence-request';
import { StructurePreview } from './structure-preview';

export function GalleryPanel({ active, endpoint, onEndpointChange, onPick }: {
  active: boolean; endpoint: string;
  onEndpointChange: (endpoint: string) => void;
  onPick: (abml: string, title: string, project: EditorProject) => void;
}) {
  const t = useWorkbenchText();
  const [selected, setSelected] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; molecule: SequenceMolecule } | { key: string; error: string }>();
  const cache = useRef(new Map<string, SequenceMolecule>());
  const entry = GALLERY[selected] ?? GALLERY[0]!;
  const copy = galleryTextKeys[entry.name as keyof typeof galleryTextKeys];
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
        throw new Error(t('galleryInvalidAbml'));
      }
      const annotated = { ...molecule, abml: annotateGalleryAntigens(molecule.abml, entry) };
      cache.current.set(key, annotated);
      setResult({ key, molecule: annotated });
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      const message = error instanceof TypeError ? t('galleryUnreachable')
        : error instanceof Error ? error.message : t('referenceAnnotationFailed');
      setResult({ key, error: message });
    });
    return () => controller.abort();
  }, [active, attempt, endpoint, entry, key, t]);
  const current = result?.key === key ? result : undefined;
  const molecule = current && 'molecule' in current ? current.molecule : undefined;
  const preview = entry.topology ?? molecule?.abml;
  return <div className="gallery-panel">
    <ul className="gallery-list" aria-label={t('antibodies')}>{GALLERY.map(({ name }, index) => <li key={name}>
      <button type="button" aria-pressed={selected === index} data-hint={t('previewReference', { name })} onClick={() => setSelected(index)}>{name}</button>
    </li>)}</ul>
    <section className="gallery-detail" aria-label={t('referenceDetails', { name: entry.name })}>
      <header className="gallery-detail-header">
        <h3>{entry.name}</h3>
        <button type="button" className="primary" data-hint={t('loadReferenceHint')} disabled={!preview} onClick={() => {
          if (preview) onPick(preview, entry.name, { moleculeName: entry.name, specificityDisplay: 'antigen', sequences: molecule?.sequences, annotations: molecule?.annotations, domainAnnotations: molecule?.domainAnnotations, domainMetadata: molecule?.domainMetadata ?? entry.domainMetadata,
            domainNumberingIssues: molecule?.domainNumberingIssues,
            provenance: sequenceProvenance('gallery', preview, molecule ?? {}) });
        }}>{t('openInEditor')}</button>
      </header>
      {active && (preview ? <StructurePreview abml={preview} specificityDisplay="antigen" label={t('referenceFormat', { name: entry.name })}
        sequences={molecule?.sequences} annotations={molecule?.annotations} domainAnnotations={molecule?.domainAnnotations} domainMetadata={molecule?.domainMetadata ?? entry.domainMetadata}/>
        : current && 'error' in current ? <form className="gallery-service-error" onSubmit={event => {
          event.preventDefault();
          const nextEndpoint = new FormData(event.currentTarget).get('endpoint');
          if (typeof nextEndpoint !== 'string') return;
          onEndpointChange(nextEndpoint.trim());
          setResult(undefined);
          setAttempt(value => value + 1);
        }}>
          <p className="alert" role="alert">{current.error}</p>
          <label className="field stacked">{t('serviceUrl')}
            <input name="endpoint" type="url" required defaultValue={endpoint}/>
          </label>
          <button type="submit">{t('retryAnnotation')}</button>
        </form> : <p className="structure-preview gallery-preview-loading" role="status">{t('annotatingReference')}</p>)}
      <dl>
        <div><dt>{t('target')}</dt><dd>{copy ? t(copy.target) : entry.target}</dd></div>
        <div><dt>{t('formatAndChains')}</dt><dd>{copy ? t(copy.format) : entry.format}</dd></div>
        <div><dt>{t('sequenceCoverage')}</dt><dd>{copy ? t(copy.sequences) : entry.sequenceSummary}</dd></div>
        <div><dt>{t('reportedModifications')}</dt><dd><ul>{(copy ? copy.modifications.map(key => t(key)) : entry.modifications).map(item => <li key={item}>{item}</li>)}</ul></dd></div>
        <div><dt>{t('sources')}</dt><dd><ul>{entry.sources.map(({ url, label }) => <li key={url}><a href={url} target="_blank" rel="noreferrer">{label}</a></li>)}</ul></dd></div>
      </dl>
    </section>
  </div>;
}
