import catalog from './fc-preset-catalog.json';
import { ABML_LIBRARY, FC_MUTATION_GROUPS, describePreset, parseAbml, renderAbmlSvg, reviewAntibodyEngineering, withDomainMetadata } from '@multiab/core';
import { expect, test } from 'vitest';
import { engineeringReviewText, evidenceText, presetText, sequenceImportResources, sequenceImportText } from './sequence-import-language';

test('keeps English and Chinese keys and interpolation variables synchronized', () => {
  const { en, zh } = sequenceImportResources;
  expect(Object.keys(zh.translation).sort()).toEqual(Object.keys(en.translation).sort());
  for (const key of Object.keys(en.translation) as (keyof typeof en.translation)[]) {
    const variables = (value: string) => (value.match(/{{\w+}}/g) ?? []).sort();
    expect(variables(zh.translation[key]), key).toEqual(variables(en.translation[key]));
  }
  expect(sequenceImportText('zh')('batchMolecules', { count: 2 })).toBe('2 个分子');
  expect(sequenceImportText('en')('vhhReviewSwitch', { type: 'VH' })).toBe('Switch to VH');
  expect(sequenceImportText('zh')('vhhReviewKeep', { type: 'VHH' })).toBe('保留 VHH');
  expect(sequenceImportText('zh')('batchMoreReasons', { count: 3 })).toBe('另有 3 条原因');
  expect(sequenceImportText('en')('batchDownloadRowPdf', { number: 2, name: 'Sample' })).toBe('Download sequence PDF for row 2: Sample');
  expect(sequenceImportText('zh')('batchDownloadRowPdf', { number: 2, name: '样本' })).toBe('下载第 2 行含序列 PDF：样本');
  expect(sequenceImportText('en')('libraryTwoOne')).toBe('2+1 Formats');
  expect(sequenceImportText('zh')('libraryOneOneOne')).toBe('1+1+1 三抗');
  expect(sequenceImportText('en')('libraryAddAction', { title: 'Fab' })).toBe('Add Fab to diagram');
  expect(sequenceImportText('zh')('libraryAddAction', { title: 'Fab' })).toBe('将 Fab 添加到当前图');
});

test('translates mutation names, nested reasons, numbering details and SVG hover text', () => {
  const zh = sequenceImportText('zh');
  const en = sequenceImportText('en');
  expect(presetText(zh, describePreset('KIH-knob'))).toMatchObject({ name: 'KiH 凸起（Knob）', sites: 'T366W (EU)', summary: expect.stringContaining('异源二聚') });
  const reason = 'Chain 2 · Backend EU numbering does not verify all reference residues for LS';
  expect(evidenceText(en, reason)).toBe(reason);
  expect(evidenceText(zh, reason)).toBe('链 2 · 后端 EU 编号未验证 LS 的所有参考残基');
  expect(evidenceText(zh, 'Kabat unavailable: ANARCI found no variable-domain hit.')).toBe('Kabat 编号不可用：ANARCI 未命中可变域。');
  expect(evidenceText(zh, 'Unexpected source note: <raw>')).toBe('Unexpected source note: <raw>');
  expect(evidenceText(zh, 'Pair the Fc chains before applying this mutation to multiple chains.'))
    .toBe('请先配对 Fc 链，再对多条链应用此突变。');
  expect(evidenceText(zh, 'HC A: Fc pairing role KIH-knob requires a complementary Fc chain.'))
    .toBe('HC A：Fc 配对角色 KIH-knob 需要一条互补的 Fc 链。');
  const { molecule } = parseAbml('CH3>(1)[MOD:NOPROTEINA]');
  const svg = renderAbmlSvg(molecule, { interactive: true, formatHoverText: text => evidenceText(zh, text) });
  expect(svg).toContain('凸起符号（&gt;） · 无序列编辑');
  expect(svg).toContain('不结合 Protein A（NOPROTEINA）');
  expect(svg).toContain('链 1，CH3（ID 1）');
});

test('keeps engineering evidence and source links stable when switching review language', () => {
  const english = engineeringReviewText(sequenceImportText('en'));
  const chinese = engineeringReviewText(sequenceImportText('zh'));
  const molecules = ABML_LIBRARY.map(entry => withDomainMetadata(parseAbml(entry.abml).molecule, entry.domainMetadata));
  molecules.push(parseAbml('VH-L[LENGTH:4]-VL|VHH(1)\nASEQ(1)=QNSSDP;').molecule);
  const codes = new Set<string>();
  for (const molecule of molecules) {
    const original = reviewAntibodyEngineering(molecule);
    const localized = reviewAntibodyEngineering(molecule, undefined, undefined, chinese);
    expect(reviewAntibodyEngineering(molecule, undefined, undefined, english)).toEqual(original);
    expect(localized.map(({ message, ...entry }) => {
      expect(message).toMatch(/\p{Script=Han}/u);
      expect(message).not.toMatch(/{{\d+}}/);
      codes.add(entry.code);
      return entry;
    })).toEqual(original.map(({ message: _message, ...entry }) => entry));
  }
  expect([...codes]).toEqual(expect.arrayContaining(['PROTEIN-A', 'PROTEIN-L']));
});

test('connects all workbook rows to a supported Fc catalog entry with bilingual evidence notes', () => {
  const ids = FC_MUTATION_GROUPS.flatMap(group => group.entries.map(({ id }) => id));
  for (const [id, record] of Object.entries(catalog.entries)) {
    expect(ids, id).toContain(id.startsWith('cFAE-') ? 'cFAE' : id);
    expect(record.notes, id).toMatch(/[a-z]/i);
    expect(record.notesZh, id).toMatch(/\p{Script=Han}/u);
    expect(record.estimate, id).toMatch(/\d/);
    expect(record.patentSource, id).toBeTruthy();
  }
  for (const [sheet, count] of [['audit', 21], ['proposed', 23]] as const) {
    expect(Object.values(catalog.entries).filter(record => record.sheet === sheet).map(record => record.row))
      .toEqual(Array.from({ length: count }, (_, index) => index + 5));
  }
});

test('every Fc preset has workbook or supplemental evidence', () => {
  const ids = FC_MUTATION_GROUPS.flatMap(group => group.entries.map(e => e.id));
  expect(ids.filter(id => id !== 'cFAE' && !(id in catalog.entries)).sort()).toEqual(['C220S', 'H-upper-del', 'PAA-PG']);
  expect(Object.keys(catalog.supplement).sort()).toEqual(['C220S', 'H-upper-del', 'PAA-PG', 'dsfv']);
});

test('patent expiry excludes priority, disclosure and filing years', () => {
  expect(catalog.entries.DE.expiry).toBe('2023-09-21');
  expect(catalog.entries.DAPA.expiry).toBe('');
  expect(catalog.entries.AEASS.expiry).toBe('');
  expect(catalog.entries.LS.expiry).toContain('US8367805B2 2029-07-09');
});

test('translates Phase 2 reviews while preserving lengths and source chain names', () => {
  const t = sequenceImportText('zh');
  expect(evidenceText(t, 'scFab auto-paired. Review short linker (24 aa).')).toContain('短接头（24 aa）');
  expect(evidenceText(t, 'HC2: IgG2 outside engineering scope.')).toContain('HC2 的 IgG2 超出工程支持范围');
  expect(evidenceText(t, 'HC1: ambiguous CH3 tail. Review EU 444–447.')).toContain('复核 EU 444–447');
});

test('links reviewed publication numbers and scopes reported dates to individual publications', () => {
  for (const record of Object.values(catalog.entries)) {
    for (const id of record.patentIds) {
      const publication = catalog.publications[id as keyof typeof catalog.publications];
      expect(publication.number.startsWith(id)).toBe(true);
      if (publication.expiry) expect(publication.expiry).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  }
  expect(catalog.publications.US8367805B2.expiry).toBe('2029-07-09');
  expect(catalog.entries.S228P.patentIds).not.toContain('EP0689549');
  expect(catalog.entries.FES.patentIds).not.toContain('US7704497');
});

test('P7 uses one-letter numbered sites and recommends only available templates', () => {
  for (const language of ['en','zh'] as const) {
    const t = sequenceImportText(language);
    expect(t('libraryEmpty', { query: 'xyz' })).not.toContain('REM');
    expect(t('fcHingeMissingP228', { 0: '1' })).toContain('S228');
    expect(evidenceText(t, 'Chain 1: IgG4 hinge retains EU Ser' + '228. Consider S228P for hinge stabilization.')).toContain('S228');
    expect(JSON.stringify(sequenceImportResources[language].translation)).not.toMatch(/\b(Cys|Ser|Arg|Gly|Lys|Gln|Asn)\d/);
  }
  expect(catalog.entries['KiH disulfide'].notes).toContain('C349/C354');
});

test('catalog only attaches reviewed dates and examples to matching records',()=>{
  const {entries,publications,supplement}=catalog;
  expect(entries.FES.patentIds).toEqual(['WO2009100309']);
  expect(entries.FALA.patentIds).toEqual([]);
  expect(entries.YTE.expiry).toContain(publications.US7083784.expiry);
  expect(entries.LPLIL.expiry).toBe('');
  expect(supplement.dsfv.expiry).toBe(publications.EP2480577B1.expiry);
  expect(entries['IgG4-PAA']).toMatchObject({clinical:'Teclistamab'});
  for(const row of [entries.KiH,entries['KiH disulfide'],entries.LS,entries.FALA,entries['IgG4-PAA'],entries['IgG4-PE']])
    expect(JSON.stringify(row)).not.toMatch(/emactuzumab|vilobelimab|sintilimab|ixekizumab|tralokinumab|teprotumumab/i);
  for(const row of [entries.SELF,entries['HEXABODY-E430G'],entries['HEXABODY-E345R']])
    expect(row.templates).toEqual('IgG1 / IgG1(REM)');
});
