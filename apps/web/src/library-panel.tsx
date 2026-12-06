import { useMemo, useState } from 'react';
import { ABML_LIBRARY, parseAbml, renderAbmlSvg } from '@multiab/core';
import { Icon } from './ui';

const thumbnails = new Map<string, string>();

function thumbnail(abml: string, theme: 'light' | 'dark') {
  const key = `${theme}\n${abml}`;
  let url = thumbnails.get(key);
  if (!url) {
    const svg = renderAbmlSvg(parseAbml(abml).molecule, { theme, labels: false, comments: false, glycans: true });
    url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    thumbnails.set(key, url);
  }
  return url;
}

export function LibraryPanel({ theme, active, onPick }: { active: boolean; theme: 'light' | 'dark'; onPick: (abml: string, title: string) => void }) {
  const [query, setQuery] = useState('');
  const groups = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const result = new Map<string, typeof ABML_LIBRARY[number][]>();
    for (const entry of ABML_LIBRARY) {
      const haystack = `${entry.title} ${entry.id}`.toLowerCase();
      if (!words.every((word) => haystack.includes(word))) continue;
      result.set(entry.group, [...(result.get(entry.group) ?? []), entry]);
    }
    return [...result];
  }, [query]);

  return <div className="library-panel">
    <label className="search-field library-search"><Icon name="search"/><input aria-label="Search library" type="search" placeholder={`Search ${ABML_LIBRARY.length} structures`} value={query} onChange={(event) => setQuery(event.target.value)}/></label>
    {groups.length === 0 && <p className="hint">No structure matches “{query}”. Try a format such as scFv or Fab.</p>}
    {groups.map(([group, entries]) => <section key={group} className="library-group">
      <h3>{group}</h3>
      <div className="library-grid">{entries.map(({ id, title, abml, description }) => {
        const name = title.includes(' · ') ? title.slice(title.indexOf(' · ') + 3) : title;
        return <button type="button" key={id} className="library-card" title={description ?? title} aria-label={title.startsWith(group) ? title : `${group} · ${title}`} onClick={() => onPick(abml, title)}>
          {active && <img src={thumbnail(abml, theme)} alt="" loading="lazy"/>}
          <span>{name}</span>{description && <span className="hint">{description}</span>}
        </button>;
      })}</div>
    </section>)}
  </div>;
}
