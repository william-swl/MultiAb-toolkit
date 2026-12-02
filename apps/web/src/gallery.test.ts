import { assembleChains, layoutAbml, renderAbmlSvg, summarizeAbml } from '@multiab/core';
import type { DiagramBox, DiagramLayout } from '@multiab/core';
import { expect, test } from 'vitest';
import { assess } from './editor-state';
import { GALLERY } from './gallery';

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

function diagramPoints(svg: string, from: string, to: string): number[][] {
  const tag = [...svg.matchAll(/<(?:line|path) [^>]+data-interaction="([^"]+)"[^>]*>/g)]
    .find(([, key]) => key === `${from}:${to}` || key === `${to}:${from}`)?.[0];
  if (!tag) throw new Error(`Missing interaction ${from}:${to}`);
  if (tag.startsWith('<line')) return [...tag.matchAll(/(?:x|y)[12]="([^"]+)"/g)].reduce<number[][]>((points, [, number], i) => {
    if (i % 2 === 0) points.push([]);
    points.at(-1)!.push(Number(number));
    return points;
  }, []);
  return [...tag.matchAll(/[ML]([-\d.]+) ([-\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)]);
}

function overlap(a: DiagramBox, b: DiagramBox): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

function expectClearInteraction(svg: string, layout: DiagramLayout, from: number, to: number): number[][] {
  const a = nodeWithId(layout, from);
  const b = nodeWithId(layout, to);
  const points = diagramPoints(svg, a.key, b.key);
  for (const [i, end] of points.slice(1).entries()) {
    const [x0, y0] = points[i]!;
    const [x1, y1] = end;
    const distance = Math.hypot(x1! - x0!, y1! - y0!);
    const steps = Math.max(1, Math.ceil(distance * 2));
    for (const other of layout.nodes.filter(node => node !== a && node !== b)) {
      let crosses = false;
      for (let step = 0; step <= steps; step++) {
        const x = x0! + (x1! - x0!) * step / steps;
        const y = y0! + (y1! - y0!) * step / steps;
        if (overlap({ x: x - 1, y: y - 1, width: 2, height: 2 }, other)) { crosses = true; break; }
      }
      expect(crosses, `${from}–${to} crosses ${other.domain.id}`).toBe(false);
    }
  }
  return points;
}

test('aligns the CVL006 paired VL and CL after the leading fusion modules', () => {
  const { molecule } = assess(GALLERY.find(({ name }) => name === 'CVL006')!.topology!);
  const layout = layoutAbml(molecule, false);
  const svg = renderAbmlSvg(molecule, { layout, comments: false });
  for (const [a, b] of [[1, 8], [2, 9], [10, 17], [11, 18]] as const) {
    expect(nodeWithId(layout, a).y).toBe(nodeWithId(layout, b).y);
    expectClearInteraction(svg, layout, a, b);
  }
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
