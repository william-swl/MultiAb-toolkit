import { expect, test } from 'vitest';
import { applyFcPreset, assembleChains, parseAbml, withDomainMetadata } from '@multiab/core';
import { mutationPreview, segmentChanges } from './mutation-preview';
import { sequenceImportText } from './sequence-import-language';

const t = sequenceImportText('en');
const model = (text: string) => withDomainMetadata(parseAbml(text).molecule,
  { 1: { subclass: 'IgG1' }, 3: { subclass: 'IgG1' } });

test('reference EU positions follow physical chains and omit unchanged segments', () => {
  const original = model('CH2(1)|VL(2)|CH2(3)');
  const edited = applyFcPreset(applyFcPreset(original, 0, 0, 'LALAPG', true), 2, 0, 'LALAPG', true);
  expect(mutationPreview(original, original, t, undefined)).toEqual([]);
  expect(mutationPreview(edited, original, t, undefined)).toEqual([1, 3].map(i =>
    `Chain ${i}: A234 → L234, A235 → L235, G329 → P329`));
});

test('Kabat insertion codes survive, stale and missing positions fall back independently', () => {
  const base = assembleChains(parseAbml('VH(1) ASEQ(1)=CGA;').molecule)[0]!.segments[0]!;
  const site = { domainPosition: 1, observed: 'C', chainPosition: 1, position: 44, insertion: 'A' };
  const segment = { ...base, variableNumbering: { warnings: [], maps: [{ scheme: 'Kabat' as const, source: 'fixture',
    unnumbered: 1, residues: [site, { ...site, domainPosition: 2, position: 45 }] }] } };
  expect(segmentChanges(segment, 'GAC', 'local')).toEqual(['VH: C44A → G44A', 'VH · local G2 → A2', 'VH · local A3 → C3']);
  expect(segmentChanges(segment, 'GA', 'local')).toEqual(['VH · local 1 · C → ∅']);
});

test('Swap shows the changed role on each side', () => {
  const segment = assembleChains(model('CH3(1)'))[0]!.segments[0]!;
  const replace = (pos: string) => Array.from(segment.sequence!, (aa, i) =>
    segment.eu!.residues.find(site => site.domainPosition === i + 1)?.position === pos ? 'C' : aa).join('');
  expect(segmentChanges({ ...segment, sequence: replace('354'), eu: { ...segment.eu!,
    residues: segment.eu!.residues.map(site => site.position === '354' ? { ...site, observed: 'C' } : site) } },
    replace('349'), 'local', true)).toEqual(['S354C → Y349C']);
});
