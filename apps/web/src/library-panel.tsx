import { useMemo, useState } from 'react';
import { ABML_LIBRARY, parseAbml, renderAbmlSvg, withDomainMetadata, withDomainSequences } from '@multiab/core';
import type { AbmlLibraryEntry, LibraryGroup } from '@multiab/core';
import { sequenceImportResources, sequenceImportText } from './sequence-import-language';
import type { SequenceImportLanguage } from './sequence-import-language';
import { Icon } from './ui';

const thumbnails = new Map<string, string>();
const groupLabels = {
  core: 'libraryCore',
  '1+1': 'libraryOneOne',
  '2+1': 'libraryTwoOne',
  '1+1+1': 'libraryOneOneOne',
  '2+2': 'libraryTwoTwo',
  blocks: 'libraryBlocks',
} as const satisfies Record<LibraryGroup, keyof typeof sequenceImportResources.en.translation>;

function thumbnail({ id, abml, sequences, annotations, domainAnnotations, domainMetadata }: AbmlLibraryEntry, theme: 'light' | 'dark') {
  const key = `${theme}:${id}`;
  let url = thumbnails.get(key);
  if (!url) {
    const molecule = withDomainMetadata(withDomainSequences(parseAbml(abml).molecule, sequences), domainMetadata);
    const svg = renderAbmlSvg(molecule, {
      theme, labels: false, comments: false, glycans: true, ...(annotations ? { annotations } : {}), domainAnnotations,
    });
    url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    thumbnails.set(key, url);
  }
  return url;
}

function searchText(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/[‐‑–—−]/g, '-').replace(/[′’]/g, "'");
}

export function LibraryPanel({ theme, active, language, onPick }: {
  active: boolean; theme: 'light' | 'dark'; language: SequenceImportLanguage; onPick: (entry: AbmlLibraryEntry) => void;
}) {
  const [query, setQuery] = useState('');
  const t = sequenceImportText(language);
  const groups = useMemo(() => {
    const words = searchText(query).split(/\s+/).filter(Boolean);
    const result = new Map<LibraryGroup, AbmlLibraryEntry[]>();
    for (const entry of ABML_LIBRARY) {
      const key = groupLabels[entry.group];
      const groups = Object.values(sequenceImportResources).map(({ translation }) => translation[key]);
      const haystack = searchText([entry.title, entry.id, entry.subclass, ...groups].join(' '));
      if (!words.every(word => haystack.includes(word))) continue;
      result.set(entry.group, [...(result.get(entry.group) ?? []), entry]);
    }
    return [...result];
  }, [query]);

  return <div className="library-panel" lang={language}>
    <label className="search-field library-search"><Icon name="search"/><input aria-label={t('librarySearch')}
      type="search" placeholder={t('libraryPlaceholder', { count: ABML_LIBRARY.length })}
      value={query} onChange={event => setQuery(event.currentTarget.value)}/></label>
    {groups.length === 0 && <p className="hint" role="status">{t('libraryEmpty', { query })}</p>}
    {groups.map(([group, entries]) => <section key={group} className="library-group">
      <div className="library-group-head"><h3>{t(groupLabels[group])}</h3><span className="library-group-count">{entries.length}</span></div>
      {group === 'blocks' && <p className="library-group-hint">{t('libraryBlocksHint')}</p>}
      <div className="library-grid">{entries.map(entry => {
        const title = [entry.title, entry.subclass].filter(Boolean).join(' · ');
        const action = t(group === 'blocks' ? 'libraryAddAction' : 'libraryReplaceAction', { title });
        return <button type="button" key={entry.id} data-library-id={entry.id}
          className="library-card" aria-label={action} data-hint={action} onClick={() => onPick(entry)}>
          {active && <img src={thumbnail(entry, theme)} alt="" loading="lazy"/>}
          {group === 'blocks' && <span className="library-add-mark" aria-hidden="true">+</span>}
          <span className="library-card-foot">
            <span className="library-card-name">{entry.title}</span>
            {entry.subclass && <span className="subclass-badge" data-subclass={entry.subclass}>{entry.subclass}</span>}
          </span>
        </button>;
      })}</div>
    </section>)}
  </div>;
}
