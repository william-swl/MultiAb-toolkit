import { useState } from 'react';
import type { StructureAnnotations } from '@multiab/core';
import { GALLERY } from './gallery';
import { StructurePreview } from './structure-preview';

export function GalleryPanel({ active, theme, onPick }: {
  active: boolean; theme: 'light' | 'dark'; onPick: (abml: string, title: string, annotations?: StructureAnnotations) => void;
}) {
  const [selected, setSelected] = useState(0);
  const entry = GALLERY[selected] ?? GALLERY[0]!;
  return <div className="gallery-panel">
    <ul className="gallery-list" aria-label="Antibodies">{GALLERY.map(({ name }, index) => <li key={name}>
      <button type="button" aria-pressed={selected === index} data-hint={`Preview the ${name} reference`} onClick={() => setSelected(index)}>{name}</button>
    </li>)}</ul>
    <section className="gallery-detail" aria-label={`${entry.name} details`}>
      <h3>{entry.name}</h3>
      {active && <StructurePreview abml={entry.abml} theme={theme} label={`${entry.name} format`} annotations={entry.annotations}/>}
      <dl>
        <div><dt>Target</dt><dd>{entry.target}</dd></div>
        <div><dt>Format and chains</dt><dd>{entry.format}</dd></div>
        <div><dt>Sequence coverage</dt><dd>{entry.sequenceSummary}</dd></div>
        <div><dt>Reported mutations and modifications</dt><dd><ul>{entry.modifications.map((item) => <li key={item}>{item}</li>)}</ul></dd></div>
        <div><dt>Sources</dt><dd><ul>{entry.sources.map(({ url, label }) => <li key={url}><a href={url} target="_blank" rel="noreferrer">{label}</a></li>)}</ul></dd></div>
      </dl>
      <button type="button" className="primary" data-hint="Load this reference into the canvas" onClick={() => onPick(entry.abml, entry.name, entry.annotations)}>Open in Editor</button>
    </section>
  </div>;
}
