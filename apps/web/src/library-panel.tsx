import { DiagramImage } from './structure-preview';
import { useMemo, useState } from 'react';
import type { JSX } from 'react';
import { formatSlotProfile, ABML_LIBRARY, parseAbml, renderAbmlSvg, withDomainMetadata, withDomainSequences } from '@multiab/core';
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

function thumbnail({ id, abml, sequences, annotations, domainAnnotations, domainMetadata }: AbmlLibraryEntry) {
  let url = thumbnails.get(id);
  if (!url) {
    const molecule = withDomainMetadata(withDomainSequences(parseAbml(abml).molecule, sequences), domainMetadata);
    const svg = renderAbmlSvg(molecule, {
      labels: false, comments: false, glycans: true, ...(annotations ? { annotations } : {}), domainAnnotations,
    });
    url = svg;
    thumbnails.set(id, url);
  }
  return url;
}

function searchText(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/[‐‑–—−]/g, '-').replace(/[′’]/g, "'");
}

export const libraryFormats = ([
  ["IgG", "igg1", "igg4"],
  ["VHH–Fc", "vhh-fc-igg1", "vhh-fc-igg4"],
  ["KiH CrossMab (CH1–CL)", "igg1-kih-crossmab-ch1-cl", "igg4-kih-crossmab-ch1-cl"],
  ["KiH CrossMab (Fab)", "igg1-kih-crossmab-fab", "igg4-kih-crossmab-fab"],
  ["KiH CrossMab (VH–VL)", "igg1-kih-crossmab-vh-vl", "igg4-kih-crossmab-vh-vl"],
  ["Common-light KiH", "common-light-igg1-kih", "common-light-igg4-kih"],
  ["Fab–scFv (VH–VL)–Fc KiH", "fab-scfv-fc-igg1-kih", "fab-scfv-fc-igg4-kih"],
  ["Fab–scFv (VL–VH)–Fc KiH", "fab-scfv-lh-fc-igg1-kih", "fab-scfv-lh-fc-igg4-kih"],
  ["BiTE (VH–VL / VH–VL)", "bite"],
  ["BiTE (VL–VH / VL–VH)", "bite-lh-lh"],
  ["Tandem VHH (1+1)", "tandem-vhh-1-1"],
  ["KiH CrossMab (2+1)", "igg1-kih-crossmab-2-1", "igg4-kih-crossmab-2-1"],
  ["IgG–scFv (VH–VL) KiH (2+1)", "igg1-scfv-kih-2-1", "igg4-scfv-kih-2-1"],
  ["IgG–scFv (VL–VH) KiH (2+1)", "igg1-scfv-lh-kih-2-1", "igg4-scfv-lh-kih-2-1"],
  ["Tandem VHH (1+1+1)", "tandem-vhh-1-1-1"],
  ["IgG–scFv (VH–VL, C-term)", "igg1-scfv-2-2", "igg4-scfv-2-2"],
  ["IgG–scFv (VL–VH, C-term)", "igg1-scfv-lh-2-2", "igg4-scfv-lh-2-2"],
  ["IgG–VHH (C-term)", "igg1-vhh-2-2", "igg4-vhh-2-2"],
  ["DVD-Ig", "dvd-ig-igg1", "dvd-ig-igg4"],
  ["Fab", "fab-igg1", "fab-igg4"],
  ["F(ab′)₂", "fab2-igg1", "fab2-igg4"],
  ["Fc", "fc-igg1", "fc-igg4"],
  ["scFv (VH–VL)", "scfv"],
  ["scFv (VL–VH)", "scfv-lh"]
 ] as const).map(([title,...ids]) => ({ title, entries: ids.map(id => ABML_LIBRARY.find(entry => entry.id === id)!) }));

export type LibraryDomain = '' | 'fv' | 'vhh';
export interface LibraryFilter { query: string; domain: LibraryDomain; specificities: string }
export const emptyLibraryFilter: LibraryFilter = { query: '', domain: '', specificities: '' };
/** One card per format; variants differ only by subclass and are switched on the card. */
export interface LibraryCard { title: string; group: LibraryGroup; variants: AbmlLibraryEntry[] }
type LibraryText = ReturnType<typeof sequenceImportText>;

export function hasLibraryFilter({ query, domain, specificities }: LibraryFilter): boolean {
  return !!(query.trim() || domain || specificities);
}

/** One rule for Editor Library and Assemble: every search word AND each non-Any dropdown must match. */
export function matchesLibraryFilter(entry: AbmlLibraryEntry, title: string, filter: LibraryFilter): boolean {
  const molecule = parseAbml(entry.abml).molecule;
  const { fvCount, vhhCount, composition, slots } = formatSlotProfile(molecule);
  if (filter.domain === 'fv' && (!fvCount || vhhCount)) return false;
  if (filter.domain === 'vhh' && !vhhCount) return false;
  if (filter.specificities && slots.length !== Number(filter.specificities)) return false;
  const words = searchText(filter.query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const groupNames = Object.values(sequenceImportResources).map(({ translation }) => translation[groupLabels[entry.group]]);
  const order = /scFv|BiTE/.test(title) ? title.includes('VL–VH') ? 'lh' : 'hl' : '';
  const keywords = [composition, vhhCount ? 'nanobody 纳米抗体' : '', vhhCount && fvCount ? 'mixed 混合' : ''];
  const text = searchText([...keywords, title, order, entry.title, entry.id, entry.subclass, entry.stabilized ? 'S228P' : '', ...groupNames].join(' '));
  return words.every(word => text.includes(word));
}

/** Cards grouped in Library order; a card keeps only the variants that match, and drops out when none do. */
export function libraryCards(filter: LibraryFilter, { blocks = true }: { blocks?: boolean } = {}): [LibraryGroup, LibraryCard[]][] {
  const result = new Map<LibraryGroup, LibraryCard[]>();
  for (const { title, entries } of libraryFormats) {
    const group = entries[0]!.group;
    const variants = blocks || group !== 'blocks' ? entries.filter(e => matchesLibraryFilter(e, title, filter)) : [];
    if (variants.length) result.set(group, [...result.get(group) ?? [], { title, group, variants }]);
  }
  return [...result];
}

export function shownVariant(card: LibraryCard, versions: Record<string, string>): AbmlLibraryEntry {
  return card.variants.find(e => e.id === versions[card.title]) ?? card.variants[0]!;
}

export function LibraryGroupHead({ group, count, t }: { group: LibraryGroup; count: number; t: LibraryText }): JSX.Element {
  return <>
    <div className="library-group-head"><h3>{t(groupLabels[group])}</h3><span className="library-group-count">{count}</span></div>
    {group === 'blocks' && <p className="library-group-hint">{t('libraryBlocksHint')}</p>}
  </>;
}

export function LibraryVariantSwitch({ card, shown, onSwitch }: {
  card: LibraryCard; shown: AbmlLibraryEntry; onSwitch: (entry: AbmlLibraryEntry) => void;
}): JSX.Element | null {
  if (card.variants.length < 2) return null;
  return <div className="variant-row" role="group" aria-label={card.title}>
    {card.variants.map(v => <button key={v.id} type="button" aria-pressed={shown.id === v.id}
      onClick={() => onSwitch(v)}>{v.stabilized ? 'IgG4 (S228P)' : v.subclass}</button>)}
  </div>;
}

export function LibraryFilterBar({ filter, onChange, t, count }: {
  filter: LibraryFilter; onChange: (filter: LibraryFilter) => void; t: LibraryText; count: number;
}): JSX.Element {
  const set = (patch: Partial<LibraryFilter>) => onChange({ ...filter, ...patch });
  const facet = (label: string, value: string, options: [string, string][], patch: (value: string) => Partial<LibraryFilter>) =>
    <label className="library-facet"><span>{label}</span>
      <select value={value} onChange={event => set(patch(event.currentTarget.value))}>
        <option value="">{t('filterAny')}</option>{options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select></label>;
  return <div className="library-filters">
    <label className="search-field library-search"><Icon name="search"/><input aria-label={t('librarySearch')}
      type="search" placeholder={t('libraryPlaceholder', { count: libraryFormats.length })}
      value={filter.query} onChange={event => set({ query: event.currentTarget.value })}/></label>
    <div className="library-facets">
      {facet(t('libraryBindingDomain'), filter.domain, [['fv', t('iaFv')], ['vhh', t('iaVhh')]], domain => ({ domain: domain as LibraryDomain }))}
      {facet(t('librarySpecificities'), filter.specificities, ['1', '2', '3'].map(n => [n, n]), specificities => ({ specificities }))}
    </div>
    {hasLibraryFilter(filter) && count > 0 && <p className="library-filter-foot">
      <span role="status">{t('libraryResults', { count })}</span>
      <button type="button" onClick={() => onChange(emptyLibraryFilter)}>{t('resetFilters')}</button></p>}
    {count === 0 && <p className="library-empty" role="status">{t('libraryEmpty')}
      <button type="button" onClick={() => onChange(emptyLibraryFilter)}>{t('resetFilters')}</button></p>}
  </div>;
}

export function LibraryPanel({ active, language, onPick }: {
  active: boolean; language: SequenceImportLanguage; onPick: (entry: AbmlLibraryEntry) => void;
}): JSX.Element {
  const [versions, setVersions] = useState<Record<string,string>>({});
  const [filter, setFilter] = useState(emptyLibraryFilter);
  const t = sequenceImportText(language);
  const groups = useMemo(() => libraryCards(filter), [filter]);
  const count = groups.reduce((total, [, cards]) => total + cards.length, 0);

  return <div className="library-panel" lang={language}>
    <LibraryFilterBar filter={filter} onChange={setFilter} t={t} count={count}/>
    {groups.map(([group, cards]) => <section key={group} className="library-group">
      <LibraryGroupHead group={group} count={cards.length} t={t}/>
      <div className="library-grid">{cards.map(card => {
        const entry = shownVariant(card, versions);
        const title = [entry.title, entry.subclass].filter(Boolean).join(' · ');
        const action = t(group === 'blocks' ? 'libraryAddAction' : 'libraryReplaceAction', { title });
        return <div className="format-card" key={card.title}><button type="button" data-library-id={entry.id}
          className="library-card" aria-label={action} onClick={() => onPick(entry)}>
          <small className="ia-tag">{formatSlotProfile(parseAbml(entry.abml).molecule).composition}</small>{active && <DiagramImage svg={thumbnail(entry)} alt=""/>}
          {group === 'blocks' && <span className="library-add-mark" aria-hidden="true">+</span>}
          <span className="library-card-foot">
            <span className="library-card-name"> {card.title}</span>
          </span>
        </button>
        <LibraryVariantSwitch card={card} shown={entry} onSwitch={v => setVersions(values => ({ ...values, [card.title]: v.id }))}/>
        </div>;
      })}</div>
    </section>)}
  </div>;
}
