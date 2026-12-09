import { expect, test } from 'vitest';
import { sequenceImportResources, sequenceImportText } from './sequence-import-language';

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
});
