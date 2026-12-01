import { assembleChains, checkDiagramGeometry, crossMabDetails, exportChainsFasta, layoutAbml, renderAbmlSvg, serializeAbml, summarizeAbml } from '@multiab/core';
import type { DiagramBox, DiagramLayout } from '@multiab/core';
import { expect, test } from 'vitest';
import { assess } from './editor-state';
import { GALLERY } from './gallery';

test('includes sourced reference formats in display order', () => {
  expect(GALLERY.map(({ name }) => name)).toEqual([
    'Dupilumab', 'Abdakibart', 'Bimekizumab', 'Sonelokimab', 'Faricimab', 'Glofitamab', 'Ivonescimab', 'Pumitamig', 'CVL006',
  ]);
  for (const { name, abml, modifications, sources } of GALLERY) {
    const { molecule, diagnostics } = assess(abml);
    expect(molecule.chains.length, name).toBeGreaterThan(0);
    expect(diagnostics.filter(({ severity }) => severity === 'error'), name).toEqual([]);
    expect(modifications.length, name).toBeGreaterThan(0);
    expect(sources.every(({ url }) => new URL(url).protocol === 'https:'), name).toBe(true);
    expect(sources.length, name).toBeGreaterThan(0);
  }
});

// SHA-256 of the contiguous uppercase amino-acid strings from NIH GSRS protein.subunits,
// not from the Gallery AbML. Dupilumab and Bimekizumab also match the v2/v3 acceptance CSVs.
const IGG_REFERENCES = [
  {
    name: 'Dupilumab',
    heavyLengths: [125, 98, 12, 110, 106], lightLengths: [112, 107],
    hcHash: 'd88360969aa77d542c3fc86742ba5dee093a44ea27f556397cc5c35f6b32996b',
    lcHash: 'a511572151a3a734b63ef5339a44784b3aeb851f74fedc717adb0f2a2118788e',
    disulfides: [[2, 7, 1], [3, 10, 2], [9, 14, 1]],
  },
  {
    name: 'Abdakibart',
    heavyLengths: [120, 98, 12, 110, 107], lightLengths: [107, 107],
    hcHash: '46811583f30f1e1ba7349666e8eb00157938825d6e8ffd0f66362bdef91dcbe7',
    lcHash: '130687f9f8106b395c1c6d429d60926d7e657a9c8e7c1f6e29d94c56f1a30e84',
    disulfides: [[2, 7, 1], [3, 10, 2], [9, 14, 1]],
  },
  {
    name: 'Bimekizumab',
    heavyLengths: [125, 98, 15, 110, 107], lightLengths: [107, 107],
    hcHash: '0e32e7d68e45fd53fd6f5948a12b372db137502489aa0e85bb7bbf1d58b95e15',
    lcHash: '665b952cc11253d8c07da14b14bd26a8caf4287c02456bf25054bc64b1758c44',
    disulfides: [[3, 7, 1], [3, 10, 2], [10, 14, 1]],
  },
] as const;

async function hash(sequence: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sequence));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

const aseqHashes = (chains: ReturnType<typeof assembleChains>) => Promise.all(chains.map(({ sequence, segments, isTemplate }) => {
  expect(isTemplate).toBe(false);
  expect(segments.every(({ origin }) => origin === 'aseq')).toBe(true);
  expect(sequence).toMatch(/^[ACDEFGHIKLMNPQRSTVWY]+$/);
  return hash(sequence!);
}));

test.each(IGG_REFERENCES)('reconstructs both published $name heavy and light chain copies exactly', async ({
  name, heavyLengths, lightLengths, hcHash, lcHash, disulfides,
}) => {
  const { molecule } = assess(GALLERY.find((entry) => entry.name === name)!.abml);
  const chains = assembleChains(molecule);
  expect(await aseqHashes(chains)).toEqual([hcHash, lcHash, hcHash, lcHash]);
  expect(chains.map(({ segments }) => segments.map(({ length }) => length))).toEqual([heavyLengths, lightLengths, heavyLengths, lightLengths]);
  const modules = molecule.chains.map(({ domains }) => domains.map(({ type }) => type));
  expect(modules).toEqual([['VH', 'CH1', 'H', 'CH2', 'CH3'], ['VL', 'CL'], ['VH', 'CH1', 'H', 'CH2', 'CH3'], ['VL', 'CL']]);
  const domains = molecule.chains.flatMap(({ domains }) => domains);
  const bonds = domains.flatMap(({ id, partners, disulfides }) => partners.flatMap((partner, i) =>
    id !== undefined && id < partner && disulfides[i] ? [[id, partner, disulfides[i]]] : []))
    .sort(([a, b], [c, d]) => a! - c! || b! - d!);
  expect(bonds).toEqual(disulfides);
  const layout = layoutAbml(molecule);
  const svg = renderAbmlSvg(molecule, { layout });
  const singleBondLines = [...svg.matchAll(/<line x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"[^>]*><title>1 disulfide bond\(s\)/g)]
    .map(match => match.slice(1, 5).map(Number));
  const heavyIndex = name === 'Bimekizumab' ? 2 : 1;
  expect(singleBondLines).toHaveLength(2);
  for (const [heavyChain, lightChain] of [[0, 1], [2, 3]]) {
    const heavy = layout.nodes.find(node => node.chain === heavyChain && node.index === heavyIndex)!;
    const light = layout.nodes.find(node => node.chain === lightChain && node.index === 1)!;
    const a = [heavy.x + heavy.width / 2, heavy.y + heavy.height / 2];
    const b = [light.x + light.width / 2, light.y + light.height / 2];
    expect(singleBondLines.some(line => [[...a, ...b], [...b, ...a]].some(points => points.every((point, i) => point === line[i]))),
      `${name} chain ${heavyChain! + 1} SVG disulfide endpoints`).toBe(true);
  }
  expect(await aseqHashes(assembleChains(assess(serializeAbml(molecule)).molecule))).toEqual([hcHash, lcHash, hcHash, lcHash]);
});

test('reconstructs Sonelokimab as one published chain with both exact linkers', async () => {
  const { molecule } = assess(GALLERY.find(({ name }) => name === 'Sonelokimab')!.abml);
  const chains = assembleChains(molecule);
  const expected = '16a033cf6d4e359f7cc758ce2f3edc02fa561b5e961513d212e52f8471ef133a';
  expect(await aseqHashes(chains)).toEqual([expected]);
  expect(chains[0]!.segments.map(({ domain, length }) => [domain.type, length])).toEqual([
    ['VHH', 123], ['L', 9], ['VHH', 115], ['L', 9], ['VHH', 122],
  ]);
  expect(chains[0]!.segments.filter(({ domain }) => domain.type === 'L').map(({ sequence }) => sequence)).toEqual(['GGGGSGGGS', 'GGGGSGGGS']);
  const [header, ...lines] = exportChainsFasta(chains).split('\n');
  expect(header).toBe('>chain_1');
  expect(await hash(lines.join(''))).toBe(expected);
});

test('reconstructs Faricimab and keeps the annotated Ang-2 CrossMab bond', async () => {
  const entry = GALLERY.find(({ name }) => name === 'Faricimab')!;
  const { molecule } = assess(entry.abml);
  const chains = assembleChains(molecule);
  expect(chains.map(({ length }) => length)).toEqual([453, 214, 463, 213]);
  expect(await aseqHashes(chains)).toEqual([
    'ba1e9db8bc9a51495f65a3d7370ae7402e8f03a177f7aa8f81736485ceade74a',
    'c677851d063181e81c434540e4850c453c5d7adee338fff8262aee500f6a88ab',
    'e19cf09b4a1e3ee33bf0d47c5cdd579d4303a8a6864b685462f955fabb0d153a',
    '357effe3fb142c267cfeadabb12ce43dfe44c790bc20b65ba16eba0da0570c3e',
  ]);
  expect(crossMabDetails(molecule, entry.annotations).map(({ crossed, upperEnd, clEnd }) => [crossed, upperEnd, clEnd])).toEqual([
    [false, 226, 214], [true, 213, 236],
  ]);
  const layout = layoutAbml(molecule, false);
  expect(summarizeAbml(molecule).disulfideCount).toBe(5);
  expect(layout.edges.filter(({ disulfides }) => disulfides > 0)).toHaveLength(4);
  expect(layout.edges.find(({ from, to }) => from === 'c0d4' && to === 'c2d4')?.disulfides).toBe(1);
  for (const interactive of [false, true]) {
    const svg = renderAbmlSvg(molecule, { layout, annotations: entry.annotations!, interactive, comments: false });
    for (const [ch1, cl] of [[2, 7], [14, 9]] as const) {
      const group = svg.match(new RegExp(`<g data-bond="${ch1}"[^]*?</g>`))?.[0] ?? '';
      const anchors = [...group.matchAll(/<circle cx="([^"]+)" cy="([^"]+)"/g)].map(([, x, y]) => [Number(x), Number(y)]);
      const heavy = nodeWithId(layout, ch1);
      const light = nodeWithId(layout, cl);
      expect(anchors).toEqual([[heavy.x + heavy.width / 2, heavy.y + heavy.height + 11], [light.x + light.width / 2, light.y + light.height]]);
    }
  }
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

function expectClearLabels(svg: string, layout: DiagramLayout): string[] {
  const labels = [...svg.matchAll(/data-bond-label="([^"]+)"[^>]*><rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"/g)];
  for (const [, name, x, y, width, height] of labels) {
    const box = { x: Number(x), y: Number(y), width: Number(width), height: Number(height) };
    for (const other of layout.nodes) expect(overlap(box, other), `${name} overlaps ${other.key}`).toBe(false);
  }
  return labels.map(([, name]) => name!);
}

test('draws the 2+1 Glofitamab scaffold with aligned Fc, correctly paired short chains, and unobstructed S–S', () => {
  const { molecule } = assess(GALLERY.find(({ name }) => name === 'Glofitamab')!.abml);
  const layout = layoutAbml(molecule, false);
  const svg = renderAbmlSvg(molecule, { layout, comments: false });
  expect(layout.scaffold).toBe('fc-dimer');
  expect(checkDiagramGeometry(layout)).toEqual([]);
  expect(summarizeAbml(molecule).disulfideCount).toBe(6);
  for (const [a, b] of [[8, 13], [9, 14], [10, 15]] as const) expect(nodeWithId(layout, a).y).toBe(nodeWithId(layout, b).y);
  expect(svg.match(/scale\(-1 1\)/g)).toHaveLength(1);
  const bonds = layout.edges.filter(edge => edge.disulfides > 0);
  const id = (key: string): number => layout.nodes.find(node => node.key === key)!.domain.id!;
  expect(bonds.map(({ from, to, disulfides }) => [...[id(from), id(to)].sort((a, b) => a - b), disulfides]))
    .toEqual(expect.arrayContaining([[3, 17, 1], [8, 21, 1], [13, 19, 1], [8, 13, 2], [10, 15, 1]]));
  expect(bonds).toHaveLength(5);
  for (const { from, to } of bonds) expectClearInteraction(svg, layout, id(from), id(to));
  expectClearInteraction(svg, layout, 5, 20);
  expect(expectClearLabels(svg, layout)).toHaveLength(5);
});

test('aligns the CVL006 paired VL and CL after the leading fusion modules', () => {
  const { molecule } = assess(GALLERY.find(({ name }) => name === 'CVL006')!.abml);
  const layout = layoutAbml(molecule, false);
  const svg = renderAbmlSvg(molecule, { layout, comments: false });
  for (const [a, b] of [[1, 8], [2, 9], [10, 17], [11, 18]] as const) {
    expect(nodeWithId(layout, a).y).toBe(nodeWithId(layout, b).y);
    expectClearInteraction(svg, layout, a, b);
  }
  expect(summarizeAbml(molecule).disulfideCount).toBe(0);
});

test('routes each Ivonescimab scFv pair around its linker instead of along the backbone', () => {
  const { molecule } = assess(GALLERY.find(({ name }) => name === 'Ivonescimab')!.abml);
  const layout = layoutAbml(molecule, false);
  const svg = renderAbmlSvg(molecule, { layout, comments: false });
  for (const [a, b] of [[7, 9], [16, 18]] as const) {
    const points = expectClearInteraction(svg, layout, a, b);
    expect(points.length).toBeGreaterThan(2);
    expect(points[1]?.[0]).not.toBe(points[0]?.[0]);
  }
});

test.each([
  { name: 'Glofitamab', valency: { a: 2, b: 1 }, lengths: [674, 449, 219, 219, 232] },
  { name: 'Ivonescimab', valency: { a: 2, b: 2 }, lengths: [719, 719, 214, 214] },
  { name: 'Pumitamig', valency: { a: 2, b: 2 }, lengths: [578, 214, 578, 214] },
])('preserves the physical chain copies and site counts for $name', async ({ name, valency, lengths }) => {
  const { molecule } = assess(GALLERY.find((entry) => entry.name === name)!.abml);
  const chains = assembleChains(molecule);
  expect(summarizeAbml(molecule).specificityValency).toEqual(valency);
  expect(chains.map(({ length }) => length)).toEqual(lengths);
  await aseqHashes(chains);
});

test('models the published CVL006 light-chain fusion without supplying inferred residues', () => {
  const entry = GALLERY.find(({ name }) => name === 'CVL006')!;
  const { molecule } = assess(entry.abml);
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
