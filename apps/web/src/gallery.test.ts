import { assembleChains, collectSpecificityAntigens, layoutAbml, renderAbmlSvg, summarizeAbml } from '@multiab/core';
import type { DiagramLayout } from '@multiab/core';
import { expect, test } from 'vitest';
import { assess } from './editor-state';
import { annotateGalleryAntigens, GALLERY } from './gallery';

const formats = [
  ['Dupilumab', [451, 219, 451, 219]], ['Abdakibart', [447, 214, 447, 214]],
  ['Bimekizumab', [455, 214, 455, 214]], ['Sonelokimab', [378]],
  ['Faricimab', [453, 214, 463, 213]], ['Glofitamab', [674, 449, 219, 219, 232]],
  ['Ivonescimab', [719, 719, 214, 214]], ['Pumitamig', [578, 214, 578, 214]],
] as const;

test('includes sourced references in display order', () => {
  expect(GALLERY.map(({ name }) => name)).toEqual([...formats.map(([name]) => name), 'CVL006']);
  for (const { name, modifications, sources } of GALLERY) {
    expect(modifications.length, name).toBeGreaterThan(0);
    expect(sources.every(({ url }) => new URL(url).protocol === 'https:'), name).toBe(true);
    expect(sources.length, name).toBeGreaterThan(0);
  }
});

test.each(formats)('submits the complete physical chains for %s', (name, lengths) => {
  const entry = GALLERY.find(reference => reference.name === name)!;
  expect(entry.topology).toBeUndefined();
  expect(entry.chains?.map(({ sequence }) => sequence.length)).toEqual(lengths);
  expect(new Set(entry.chains?.map(({ name: chain }) => chain)).size).toBe(lengths.length);
  expect(entry.chains?.every(({ sequence }) => /^[ACDEFGHIKLMNPQRSTVWY]+$/.test(sequence))).toBe(true);
});

function nodeWithId(layout: DiagramLayout, id: number): DiagramLayout['nodes'][number] {
  const node = layout.nodes.find(node => node.domain.id === id);
  if (!node) throw new Error(`Missing domain ${id}`);
  return node;
}

test('aligns the CVL006 paired VL and CL after the leading fusion modules', () => {
  const { molecule } = assess(GALLERY.find(({ name }) => name === 'CVL006')!.topology!);
  const layout = layoutAbml(molecule, false);
  const svg = renderAbmlSvg(molecule, { layout, comments: false });
  for (const [a, b] of [[1, 8], [2, 9], [10, 17], [11, 18]] as const) {
    const left = nodeWithId(layout, a);
    const right = nodeWithId(layout, b);
    const angle = (left.angle ?? 0) * Math.PI / 180;
    expect((left.y - right.y) * Math.cos(angle) - (left.x - right.x) * Math.sin(angle)).toBeCloseTo(0);
    expect(layout.edges).toContainEqual(expect.objectContaining({ kind: 'interaction', disulfides: 0,
      from: left.key, to: right.key }));
  }
  expect(svg).not.toContain('stroke-dasharray="1 5"');
  expect(svg).not.toContain('data-bond-line');
  expect(summarizeAbml(molecule).disulfideCount).toBe(0);
});

test('models the published CVL006 light-chain fusion without supplying inferred residues', () => {
  const entry = GALLERY.find(({ name }) => name === 'CVL006')!;
  const { molecule } = assess(entry.topology!);
  const heavy = ['VH', 'CH1', 'H', 'CH2', 'CH3'];
  const light = ['VHH', 'L', 'VL', 'CL'];
  expect(entry.sequenceSummary).toContain('0 of 4');
  expect(molecule.chains.map(({ domains }) => domains.map(({ type }) => type))).toEqual([heavy, light, heavy, light]);
  expect(summarizeAbml(molecule).specificityValency).toEqual({ a: 2, b: 2 });
  const chains = assembleChains(molecule);
  expect(chains.map(({ isTemplate }) => isTemplate)).toEqual([true, true, true, true]);
  expect(chains[1]?.sequence).toBeNull();
  expect(chains[3]?.sequence).toBeNull();
  expect(chains.flatMap(({ segments }) => segments).every(({ origin }) => origin !== 'aseq')).toBe(true);
});


test('labels the curated Pumitamig IMGT substitutions and Faricimab KiH sequences', () => {
  const pumi = GALLERY.find(({ name }) => name === 'Pumitamig')!;
  expect(pumi.modifications.join(' ')).toMatch(/IMGT W118K and M123Q.*WHO List 94 printed W113K\/M118Q/);
  const pdL1 = pumi.chains?.filter(({ sequence }) => sequence.length === 578);
  expect(pdL1?.map(({ sequence }) => `${sequence[567]}${sequence[572]}`)).toEqual(['KQ', 'KQ']);
  const faricimab = GALLERY.find(({ name }) => name === 'Faricimab')!;
  expect(faricimab.modifications.join(' ')).toMatch(/Vλ.*Cκ.*T366W.*T366S\/L368A\/Y407V/);
});

// docs/feature-map.md#editor-的抗体-gallery-和序列导入
test.each([
  ['Dupilumab', 'VH.z|VL.z|VH.z|VL.z', { z: 'IL-4Rα' }],
  ['Abdakibart', 'VH.k|VL.k|VH.k|VL.k', { k: 'IL-1β' }],
  ['Bimekizumab', 'VH.a|VL.a|VH.a|VL.a', { a: 'IL-17A/F' }],
  ['Sonelokimab', 'VHH.c-L-VH.b-L-VHH.a', { a: 'IL-17A/F', b: 'Albumin', c: 'IL-17F' }],
  ['Faricimab', 'VH.b|VL.b|VH.a|VL.a', { a: 'Ang-2', b: 'VEGF-A' }],
  ['Glofitamab', 'VH.z(1:2)-CH1-L-VL.a|VH.z|VL.z(2:1)|VL.z|VH.a', { a: 'CD3ε', z: 'CD20' }],
  ['Ivonescimab', 'VH.b-CH3-L-VH.a-L-VL.a|VH.b-CH3-L-VH.a-L-VL.a|VL.b|VL.b', { a: 'PD-1', b: 'VEGF-A' }],
  ['Pumitamig', 'VH.b-CH3-L-VH.a|VL.b|VH.b-CH3-L-VH.a|VL.b', { a: 'PD-L1', b: 'VEGF-A' }],
] as const)('maps %s targets by chain and variable domain order', (name, abml, expected) => {
  const entry = GALLERY.find(reference => reference.name === name)!;
  const annotated = annotateGalleryAntigens(abml, entry);
  expect(Object.fromEntries(collectSpecificityAntigens(assess(annotated).molecule).map(({ specificity, antigen }) => [specificity, antigen]))).toEqual(expected);
  expect(annotated.replace(/\[ANTI:[^\]]*\]/g, '')).toBe(abml);
  expect(annotateGalleryAntigens(annotated, entry)).toBe(annotated);
});

test('preserves CVL006 labels and skips ambiguous or incomplete recognition', () => {
  const cvl = GALLERY.find(({ name }) => name === 'CVL006')!;
  expect(annotateGalleryAntigens(cvl.topology!, cvl)).toBe(cvl.topology);
  const sonelokimab = GALLERY.find(({ name }) => name === 'Sonelokimab')!;
  expect(annotateGalleryAntigens('VHH.a-L-VHH.b', sonelokimab)).toBe('VHH.a-L-VHH.b');
  const ambiguous = 'VHH.a(1)[NOTE:Retain]-L-VHH.a-L-VHH.c';
  expect(annotateGalleryAntigens(ambiguous, sonelokimab)).toBe(ambiguous + '[ANTI:IL-17A/F]');
});
