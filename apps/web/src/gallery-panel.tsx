import { galleryTextKeys, useWorkbenchText } from './sequence-import-language';
import { useEffect, useMemo, useRef, useState } from 'react';
import { galleryProject } from './gallery-project';
import { sequenceProvenance } from './editor-state';
import type { EditorProject } from './editor-state';
import { GALLERY } from './gallery';
import { StructurePreview } from './structure-preview';

import { IconButton, Icon } from './ui';
import type { GalleryEntry } from './gallery';

interface Props {
  onPick: (abml: string, title: string, project: EditorProject) => void;
}

export function GalleryPanel(props: Props) {
  const t = useWorkbenchText();
  const [query, setQuery] = useState('');
  const search = query.trim().toLowerCase();
  const matches = GALLERY.filter(e => {
    const copy = galleryTextKeys[e.name as keyof typeof galleryTextKeys];
    return [e.name, ...e.antigens.flat(), e.target, e.format, ...e.modifications,
      ...(copy ? [copy.target, copy.format, ...copy.modifications].map(key => t(key)) : [])].join(' ').toLowerCase().includes(search);
  });
  return <div className="gallery-panel">
    <label className="search-field"><Icon name="search"/><input type="search" aria-label={t('antibodies')} placeholder={t('gallerySearch')} value={query} onChange={e => setQuery(e.target.value)}/></label>
    {!matches.length && <p role="status">{t('libraryEmpty',{query})}</p>}
    <div className="library-grid">{matches.map(entry => <GalleryCard {...props} key={entry.name} entry={entry}/>)}</div>
  </div>;
}

function GalleryCard({onPick, entry}: Props & {entry: GalleryEntry}) {
  const t = useWorkbenchText();
  const [openDetails, setOpenDetails] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (openDetails) dialog.current?.showModal(); }, [openDetails]);
  const copy = galleryTextKeys[entry.name as keyof typeof galleryTextKeys];
  const molecule = useMemo(() => galleryProject(entry), [entry]);
  const image = <StructurePreview {...molecule} specificityDisplay="antigen" label={t('referenceFormat', {name: entry.name})}/>;
  const open = () => {
    dialog.current?.close();
    onPick(molecule.abml, entry.name, {...molecule, moleculeName: entry.name, specificityDisplay: 'antigen',
      provenance: sequenceProvenance('gallery', molecule.abml, molecule)});
  };
  const title = t('referenceDetails', {name: entry.name});
  return <div className="format-card">
    <button className="gallery-pick" type="button" onClick={open}>
      {image}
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
      {image}
      <dl>
        <div><dt>{t('target')}</dt><dd>{copy ? t(copy.target) : entry.target}</dd></div>
        <div><dt>{t('formatAndChains')}</dt><dd>{copy ? t(copy.format) : entry.format}</dd></div>
        <div><dt>{t('sequenceCoverage')}</dt><dd>{copy ? t(copy.sequences) : entry.sequenceSummary}</dd></div>
        <div><dt>{t('reportedModifications')}</dt><dd><ul>{(copy ? copy.modifications.map(key => t(key)) : entry.modifications).map(item => <li key={item}>{item}</li>)}</ul></dd></div>
        <div><dt>{t('sources')}</dt><dd><ul>{entry.sources.map(({ url, label }) => <li key={url}><a href={url} target="_blank" rel="noreferrer">{label}</a></li>)}</ul></dd></div>
      </dl>
      <button type="button" className="primary" onClick={open}>{t('openInEditor')}</button>
    </section>
    </dialog>}
  </div>;
}
