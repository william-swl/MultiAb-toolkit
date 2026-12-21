import { DiagramImage } from './structure-preview';
import { useMemo, useState } from 'react';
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

function specificitySlotCount(abml: string) {
  const molecule = parseAbml(abml).molecule;
  return new Set(molecule.chains.flatMap(chain => chain.domains.map(domain => domain.specificity).filter(Boolean))).size;
}

export function matchesComposition(abml:string,filter:string){
  const profile=formatSlotProfile(parseAbml(abml).molecule);
  return !filter || (filter==='fv'?profile.fvCount>0&&!profile.vhhCount:profile.vhhCount>0);
}
export function profileKeywords(abml:string){
  const {fvCount,vhhCount,composition}=formatSlotProfile(parseAbml(abml).molecule);
  return [composition,vhhCount?'nanobody 纳米抗体':'',vhhCount&&fvCount?'mixed 混合':''].join(' ');
}
export function LibraryPanel({ active, language, onPick }: {
  active: boolean; language: SequenceImportLanguage; onPick: (entry: AbmlLibraryEntry) => void;
}) {
  const [versions, setVersions] = useState<Record<string,string>>({});
  const [filter,setFilter]=useState('');
  const [subclass, setSubclass] = useState('');
  const [slots, setSlots] = useState('');
  const [query, setQuery] = useState('');
  const t = sequenceImportText(language);
  const groups = useMemo(() => {
    const words = searchText(query).split(/\s+/).filter(Boolean);
    const result = new Map<LibraryGroup, { title: string; entry: AbmlLibraryEntry; entries: AbmlLibraryEntry[] }[]>();
    for (const {title, entries} of libraryFormats) {
      const group = entries[0]!.group;
      const names = Object.values(sequenceImportResources).map(({translation}) => translation[groupLabels[group]]);
      const matches = entries.filter(e => {
        const text = searchText([profileKeywords(e.abml),title, /scFv|BiTE/.test(title) ? title.includes('VL–VH') ? 'lh' : 'hl' : '', e.title, e.id, e.subclass, e.stabilized ? 'S228P' : '', ...names].join(' '));
        return (!subclass || e.subclass === subclass) && matchesComposition(e.abml,filter) && (!slots || specificitySlotCount(e.abml) === Number(slots)) && words.every(word => text.includes(word));
      });
      const entry = matches.length ? matches.find(e => e.id === versions[title]) ?? matches[0] : undefined;
      if (entry) result.set(group, [...result.get(group) ?? [], {title,entry,entries: matches}]);
    }
    return [...result];
  }, [query, versions, filter, slots, subclass]);

  return <div className="library-panel" lang={language}>
    <div className="library-filters"><div className="library-subclass-filter" role="group" aria-label={t('librarySubclass')}><button type="button" aria-pressed={!subclass} onClick={() => setSubclass('')}>{t('filterAny')}</button>{['IgG1', 'IgG4'].map(x => <button type="button" key={x} aria-pressed={subclass === x} onClick={() => setSubclass(x)}>{x}</button>)}</div><label className="search-field library-search"><Icon name="search"/><input aria-label={t('librarySearch')}
      type="search" placeholder={t('libraryPlaceholder', { count: libraryFormats.length })}
      value={query} onChange={event => setQuery(event.currentTarget.value)}/></label>
    <select aria-label={t('libraryVType')} value={filter} onChange={e=>setFilter(e.target.value)}><option value="">{t('filterAny')}</option><option value="fv">{t('iaFv')}</option><option value="vhh">{t('iaVhh')}</option></select>
    <select aria-label={t('librarySpecificitySlots')} value={slots} onChange={e=>setSlots(e.target.value)}><option value="">{t('filterAny')}</option>{[1, 2, 3].map(n => <option key={n} value={n}>{n}</option>)}</select></div>
    {groups.length === 0 && <p className="hint" role="status">{t('libraryEmpty', { query })} {filter && t(filter === 'fv' ? 'iaFv' : 'iaVhh')}
      <button type="button" onClick={() => { setQuery(''); setFilter(''); setSlots(''); setSubclass(''); }}>{t('resetFilters')}</button></p>}
    {groups.map(([group, entries]) => <section key={group} className="library-group">
      <div className="library-group-head"><h3>{t(groupLabels[group])}</h3><span className="library-group-count">{entries.length}</span></div>
      {group === 'blocks' && <p className="library-group-hint">{t('libraryBlocksHint')}</p>}
      <div className="library-grid">{entries.map(({entry,title: name, entries: variants}) => {
        const title = [entry.title, entry.subclass].filter(Boolean).join(' · ');
        const action = t(group === 'blocks' ? 'libraryAddAction' : 'libraryReplaceAction', { title });
        return <div className="format-card" key={name}><button type="button" data-library-id={entry.id}
          className="library-card" aria-label={action} onClick={() => onPick(entry)}>
          <small className="ia-tag">{formatSlotProfile(parseAbml(entry.abml).molecule).composition}</small>{active && <DiagramImage svg={thumbnail(entry)} alt=""/>}
          {group === 'blocks' && <span className="library-add-mark" aria-hidden="true">+</span>}
          <span className="library-card-foot">
            <span className="library-card-name"> {name}</span>
          </span>
        </button>
        {variants.length > 1 && <div className="variant-row" role="group" aria-label={name}>
          {variants.map(v => <button key={v.id} type="button" aria-pressed={entry.id === v.id}
            onClick={() => {
              setVersions(values => ({...values, [name]: v.id}));
            }}>{v.stabilized ? 'IgG4 (S228P)' : v.subclass}</button>)}
        </div>}</div>;
      })}</div>
    </section>)}
  </div>;
}
