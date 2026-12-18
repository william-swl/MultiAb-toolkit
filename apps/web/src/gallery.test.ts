import snapshots from "./gallery-snapshots.json";
import { galleryProject } from "./gallery-project";
import { assembleChains, bindDomainAnnotationsSync, reviewAntibodyEngineering } from "@multiab/core";
import catalog from './fc-preset-catalog.json';
import { collectSpecificityAntigens, layoutAbml, renderAbmlSvg, summarizeAbml } from '@multiab/core';
import type { DiagramLayout } from '@multiab/core';
import { expect, test } from 'vitest';
import { assess } from './editor-state';
import { annotateGalleryAntigens, GALLERY } from './gallery';

const formats = [
  ['Dupilumab', [451, 219, 451, 219]], ['Abdakibart', [447, 214, 447, 214]],
  ['Bimekizumab', [455, 214, 455, 214]], ['Sonelokimab', [378]],
  ['Faricimab', [453, 214, 463, 213]], ['Glofitamab', [674, 449, 219, 219, 232]],
  ['Ivonescimab', [719, 719, 214, 214]], ['Pumitamig', [578, 214, 578, 214]], ['CVL006', [452, 335, 452, 335]],
] as const;

test('includes sourced references in display order', () => {
  expect(GALLERY.map(({ name }) => name)).toEqual(formats.map(([name]) => name));
  for (const { name, modifications, sources } of GALLERY) {
    expect(modifications.length, name).toBeGreaterThan(0);
    expect(sources.every(({ url }) => new URL(url).protocol === 'https:'), name).toBe(true);
    expect(sources.length, name).toBeGreaterThan(0);
  }
});

test.each(formats)('submits the complete physical chains for %s', (name, lengths) => {
  const entry = GALLERY.find(reference => reference.name === name)!;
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
  const { molecule } = assess('VH.a(1:8)[ANTI:VEGF]-CH1(2:9)-H(3:9,12){1,2}[LENGTH:16]-CH2(4)-CH3*(5:14)[MOD:OTHER,NOTE:K447del]|VHH.b(6)[ANTI:PD-L1]-L(7)[LENGTH:10]-VL.a(8:1)[ANTI:VEGF]-CL(9:2,3){0,1}|VH.a(10:17)[ANTI:VEGF]-CH1(11:18)-H(12:18,3){1,2}[LENGTH:16]-CH2(13)-CH3*(14:5)[MOD:OTHER,NOTE:K447del]|VHH.b(15)[ANTI:PD-L1]-L(16)[LENGTH:10]-VL.a(17:10)[ANTI:VEGF]-CL(18:11,12){0,1}');
  const layout = layoutAbml(molecule, false);
  const svg = renderAbmlSvg(molecule, { layout, comments: false });
  for (const [a, b] of [[1, 8], [2, 9], [10, 17], [11, 18]] as const) {
    const left = nodeWithId(layout, a);
    const right = nodeWithId(layout, b);
    const angle = (left.angle ?? 0) * Math.PI / 180;
    expect((left.y - right.y) * Math.cos(angle) - (left.x - right.x) * Math.sin(angle)).toBeCloseTo(0);
    expect(layout.edges).toContainEqual(expect.objectContaining({ kind: 'interaction', disulfides: expect.any(Number),
      from: left.key, to: right.key }));
  }
  expect(svg).not.toContain('stroke-dasharray="1 5"');
  expect(svg).toContain('data-bond-line');
  expect(summarizeAbml(molecule).disulfideCount).toBe(4);
});

test('CVL006 fusion has the patent linker and two copies of each chain', () => {
  const [a,b,c,d] = GALLERY.find(entry => entry.name === 'CVL006')!.chains;
  expect(b!.sequence.slice(111,121)).toBe('GGGGSGGGGS');
  expect([a!.sequence,b!.sequence]).toEqual([c!.sequence,d!.sequence]);
});

test('labels the curated Pumitamig IMGT substitutions and Faricimab KiH sequences', () => {
  const pumi = GALLERY.find(({ name }) => name === 'Pumitamig')!;
  expect(pumi.modifications.join(' ')).toMatch(/IMGT W118K and M123Q.*WHO List 94 printed W113K\/M118Q/);
  const pdL1 = pumi.chains?.filter(({ sequence }) => sequence.length === 578);
  expect(pdL1?.map(({ sequence }) => `${sequence[567]}${sequence[572]}`)).toEqual(['KQ', 'KQ']);
  const faricimab = GALLERY.find(({ name }) => name === 'Faricimab')!;
  expect(faricimab.modifications.join(' ')).toMatch(/Vλ.*Cκ.*T366W.*T366S\/L368A\/Y407V/);
});

// .specs/feature-map.md#editor-的抗体-gallery-和序列导入
test.each([
  ['CVL006', 'VH.a|VHH.b-L-VL.a|VH.a|VHH.b-L-VL.a', { a: 'VEGF', b: 'PD-L1' }],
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

test('skips ambiguous or incomplete recognition', () => {
  const sonelokimab = GALLERY.find(({ name }) => name === 'Sonelokimab')!;
  expect(annotateGalleryAntigens('VHH.a-L-VHH.b', sonelokimab)).toBe('VHH.a-L-VHH.b');
  const ambiguous = 'VHH.a(1)[NOTE:Retain]-L-VHH.a-L-VHH.c';
  expect(annotateGalleryAntigens(ambiguous, sonelokimab)).toBe(ambiguous + '[ANTI:IL-17A/F]');
});

test('assigns clinical examples to the matching Fc catalog entries', () => {
  const clinical = (id: keyof typeof catalog.entries): string => catalog.entries[id].clinical;
  expect(clinical('cFAE-IgG4')).toMatch(/Teclistamab.*talquetamab/);
  expect(clinical('cFAE-IgG1')).not.toMatch(/teclistamab|talquetamab/i);
  expect(clinical('N297G')).toMatch(/runimotamab/i);
  expect(clinical('LALAPG')).not.toMatch(/runimotamab/i);
});

test('loads every Gallery snapshot without a service and preserves physical chain sequences', () => {
  expect(Object.keys(snapshots)).toEqual(GALLERY.map(entry => entry.name));
  for (const entry of GALLERY) {
    const project = galleryProject(entry);
    const { molecule, diagnostics } = assess(project.abml, project.sequences, project.domainMetadata);
    expect(diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    expect(assembleChains(molecule).map(chain => chain.sequence)).toEqual(entry.chains.map(chain => chain.sequence));
    const reviews = reviewAntibodyEngineering(molecule, project.annotations,
      assembleChains(molecule, bindDomainAnnotationsSync(molecule, project.domainAnnotations)));
    expect(reviews.filter(r => r.code === 'MISSING-INTRACHAIN-CYS'), entry.name).toEqual([]);
    expect(reviews.filter(r => r.code === 'CYS-NUMBERING-REVIEW'), entry.name)
      .toHaveLength(['Dupilumab', 'Bimekizumab', 'Glofitamab'].includes(entry.name) ? 2 : 0);
    expect(annotateGalleryAntigens(project.abml, entry)).toBe(project.abml);
    for (const domain of molecule.chains.flatMap(chain => chain.domains)) {
      if (!['CH1', 'H', 'CH2', 'CH3', 'CL'].includes(domain.type)) continue;
      const binding = project.domainAnnotations?.find(record => record.domain_id === domain.id);
      expect(binding?.eu?.unnumbered, entry.name + ' ' + domain.id).toBe(0);
    }
  }
});

test('supplement notes describe the examples without referring to hidden estimates', () => {
  const { C220S: swap, 'H-upper-del': boundary } = catalog.supplement;
  expect(swap.estimate).toBe('≥2');
  expect(swap.en).toMatch(/Chain B only.*KEGG D13233/);
  expect(swap.zh).toMatch(/仅 B 链.*KEGG D13233/);
  expect(boundary.en).toMatch(/EU 221.*Boundary example only/);
  expect(boundary.zh).toMatch(/EU 221.*仅供边界对照/);
  for (const entry of [swap, boundary]) expect(entry.en + entry.zh).not.toMatch(/\bcounts?\b|数量/i);
});
