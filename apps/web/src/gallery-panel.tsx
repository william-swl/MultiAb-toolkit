import { galleryTextKeys, useWorkbenchText } from './sequence-import-language';
import { useEffect, useRef, useState } from 'react';
import { assess, sequenceProvenance } from './editor-state';
import type { EditorProject } from './editor-state';
import { annotateGalleryAntigens, GALLERY } from './gallery';
import { annotateSequences } from './sequence-request';
import type { SequenceMolecule } from './sequence-request';
import { StructurePreview } from './structure-preview';

import { IconButton } from './ui';
import type { GalleryEntry } from './gallery';

interface Props {
  active: boolean; endpoint: string;
  onEndpointChange: (endpoint: string) => void;
  onPick: (abml: string, title: string, project: EditorProject) => void;
}

export function GalleryPanel(props: Props) {
  const t = useWorkbenchText();
  const queue = useRef(Promise.resolve());
  const cache = useRef(new Map<string, SequenceMolecule>()).current;
  const [query, setQuery] = useState('');
  const search = query.trim().toLowerCase();
  const matches = GALLERY.filter(e => [e.name,...e.antigens.flat()].join(' ').toLowerCase().includes(search));
  return <div className="gallery-panel">
    <input type="search" aria-label={t('antibodies')} placeholder={t('gallerySearch')} value={query} onChange={e => setQuery(e.target.value)}/>
    {!matches.length && <p role="status">{t('libraryEmpty',{query})}</p>}
    <div className="library-grid">{matches.map(entry => <GalleryCard queue={queue} cache={cache} {...props} key={entry.name} entry={entry}/>)}</div>
  </div>;
}

function GalleryCard({active, endpoint, onEndpointChange, onPick, entry, queue, cache}: Props & {entry: GalleryEntry; queue: {current: Promise<void>}; cache: Map<string, SequenceMolecule>}) {
  const t = useWorkbenchText();
  const [openDetails, setOpenDetails] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (openDetails) dialog.current?.showModal(); }, [openDetails]);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!active) { dialog.current?.close(); return; }
    const observer = new IntersectionObserver(entries => setVisible(entries.some(e => e.isIntersecting)));
    observer.observe(card.current!);
    return () => observer.disconnect();
  }, [active]);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; molecule: SequenceMolecule } | { key: string; error: string }>();


  const copy = galleryTextKeys[entry.name as keyof typeof galleryTextKeys];
  const key = `${endpoint}\n${entry.name}`;
  useEffect(() => {
    if (!active || !visible) return;
    const cached = cache.get(key);
    if (cached) { setResult({ key, molecule: cached }); return; }
    const controller = new AbortController();
    // Leave capacity for foreground imports while thumbnails are being annotated.
    queue.current = queue.current.then(async () => {
      if (controller.signal.aborted) return;
      const molecule = await annotateSequences(entry.chains, endpoint, controller.signal);
      if (controller.signal.aborted) return;
      const parsed = assess(molecule.abml, molecule.sequences);
      if (!parsed.molecule.chains.length || parsed.diagnostics.some(({ severity }) => severity === 'error')) {
        throw new Error(t('galleryInvalidAbml'));
      }
      const annotated = { ...molecule, abml: annotateGalleryAntigens(molecule.abml, entry) };
      cache.set(key, annotated);
      setResult({ key, molecule: annotated });
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      const message = error instanceof TypeError ? t('galleryUnreachable')
        : error instanceof Error ? error.message : t('referenceAnnotationFailed');
      setResult({ key, error: message });
    });
    return () => controller.abort();
  }, [active, visible, attempt, endpoint, entry, key, t, queue, cache]);
  const current = result?.key === key ? result : undefined;
  const molecule = current && 'molecule' in current ? current.molecule : undefined;
  const preview = molecule?.abml;
  const image = molecule && <StructurePreview {...molecule} specificityDisplay="antigen" label={t('referenceFormat', {name: entry.name})}/>;
  const open = () => {
    if (!molecule) return;
    dialog.current?.close();
    onPick(molecule.abml, entry.name, {...molecule, moleculeName: entry.name, specificityDisplay: 'antigen',
      provenance: sequenceProvenance('gallery', molecule.abml, molecule)});
  };
  const title = t('referenceDetails', {name: entry.name});
  return <div className="format-card" ref={card}>
    <button className="gallery-pick" type="button" disabled={!preview} onClick={open}>
      {image ?? <span>{current && 'error' in current ? t('referenceAnnotationFailed') : t('annotatingReference')}</span>}
      <strong>{entry.name}</strong><small>{[...new Set(entry.antigens.flat())].join(' × ')}</small>
    </button>
    <IconButton icon="info" label={title} aria-haspopup="dialog" onClick={() => setOpenDetails(true)}/>
    {openDetails && <dialog onClose={() => setOpenDetails(false)} ref={dialog} className="sequence-dialog gallery-window" aria-label={title} onClick={e => {
      if (e.target === e.currentTarget) dialog.current?.close();
    }}>
    <section className="gallery-detail">
      <header className="gallery-detail-header">
        <h3>{entry.name}</h3><IconButton icon="close" label={t('galleryClose')} onClick={() => dialog.current?.close()}/>
      </header>
      {active && (preview ? image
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
      <button type="button" className="primary" disabled={!preview} onClick={open}>{t('openInEditor')}</button>
    </section>
    </dialog>}
  </div>;
}
