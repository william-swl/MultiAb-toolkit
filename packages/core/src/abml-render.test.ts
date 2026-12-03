import { expect, test } from 'vitest';
import { ABML_LIBRARY, autoPairAbml, checkDiagramGeometry, diagramNodeBoxes, fabSubclassBondWarnings, fabTruncationWarnings, HEAVY_REFERENCES, layoutAbml, parseAbml, renderAbmlDomainIcon, renderAbmlLegend, renderAbmlSvg, reviewFcSubclass, serializeAbml, summarizeAbml, validateAbml } from '@multiab/core';

const defaultIgG = ABML_LIBRARY.find(({ id }) => id === 'igg-base')!.abml;

function referenceFabLine(svg: string, heavy: string, light: string): number[] | undefined {
  return svg.match(new RegExp(`data-reference-fab="${heavy}:${light}"[^>]*>[^<]*<title>[^<]*</title><line data-bond-line="true" x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"`))?.slice(1).map(Number);
}

test.each([
  ['IgG1', 'c0d2'], ['IgG4', 'c0d1'],
] as const)('places both %s reference Fab bond lines on the actual glyphed domains', (subclass, heavyKey) => {
  const initial = parseAbml(defaultIgG).molecule;
  // The generic template describes interactions, not an observed bond map.
  const first = reviewFcSubclass(initial, 0, subclass).molecule;
  const firstSvg = renderAbmlSvg(first);
  expect(firstSvg).not.toMatch(/Cys\d+/);
  expect(firstSvg.match(/data-reference-fab=/g)).toHaveLength(1);
  expect(summarizeAbml(initial)).toMatchObject({ disulfideCount: 0, referenceDisulfideCount: 0 });
  expect(summarizeAbml(first)).toMatchObject({ disulfideCount: 0, referenceDisulfideCount: 1 });
  const both = parseAbml(serializeAbml(reviewFcSubclass(first, 2, subclass).molecule)).molecule;
  expect(summarizeAbml(both)).toMatchObject({ disulfideCount: 0, referenceDisulfideCount: 4 });
  const layout = layoutAbml(both);
  const svg = renderAbmlSvg(both, { layout });
  for (const [hc, lc] of [[heavyKey, 'c1d1'], [heavyKey.replace('c0', 'c2'), 'c3d1']] as const) {
    const a = layout.nodes.find(({ key }) => key === hc)!;
    const b = layout.nodes.find(({ key }) => key === lc)!;
    // Independent checks use diagram boxes and the glyph's intended attachment region.
    expect(referenceFabLine(svg, hc!, lc!)).toEqual([a.x + a.width / 2, a.y + a.height / 2, b.x + b.width / 2, b.y + b.height / 2]);
  }
});

test('manually declared Fab bonds survive a conflicting subclass change, without a second reference bond', () => {
  const source = defaultIgG.replace('CL(7:2)', 'CL(7:2){1}');
  const { molecule } = reviewFcSubclass(parseAbml(source).molecule, 0, 'IgG1');
  expect(serializeAbml(molecule)).toContain('CL(7:2){1}');
  expect(renderAbmlSvg(molecule)).not.toContain('data-reference-fab');
  expect(summarizeAbml(molecule)).toMatchObject({ disulfideCount: 1, referenceDisulfideCount: 0 });
  expect(fabSubclassBondWarnings(molecule, 0)).toEqual([expect.stringContaining('conventional IgG1 reference')]);
});

test('keeps default auto-pair noncovalent and does not project a reference onto supplied constants', () => {
  const generic = autoPairAbml(parseAbml('CH1(1)-H(2)|CL(3)|H(4)').molecule);
  expect(serializeAbml(generic)).toBe('CH1(1:3)-H(2:4)|CL(3:1)|H(4:2)');
  const selected = reviewFcSubclass(parseAbml(`${defaultIgG}\nASEQ(3)=EPKSADK;`).molecule, 0, 'IgG1').molecule;
  expect(renderAbmlSvg(selected)).not.toContain('data-reference-fab');
});

test.each(['IgG1', 'IgG1 REM'] as const)('reviews %s Fab truncation without projecting a bond on supplied chains', subclass => {
  const ch1 = HEAVY_REFERENCES[subclass].CH1.sequence;
  for (const [tail, retained] of [['', false], ['EPKS', false], ['EPKSC', true]] as const) {
    const source = `VH(1)-CH1(2:4)[NOTE:@MultiAb:subclass=${subclass}]${tail ? '-H(5)' : ''}|VL(3)-CL(4:2)\nASEQ(2)=${ch1};${tail ? `ASEQ(5)=${tail};` : ''}`;
    const { molecule } = parseAbml(source);
    expect(fabTruncationWarnings(molecule, 0)).toEqual([expect.stringContaining(retained ? 'retains EU Cys220' : 'ends before the conventional EU Cys220')]);
    expect(summarizeAbml(molecule)).toMatchObject({ disulfideCount: 0, referenceDisulfideCount: 0 });
    expect(renderAbmlSvg(molecule)).not.toContain('data-reference-fab');
  }
});

test.each([
  ['IgG1', 'kappa', 107], ['IgG1', 'lambda', 105], ['IgG4', 'kappa', 107], ['IgG4', 'lambda', 105],
] as const)('keeps the %s / %s template bond schematic while retaining its reference coordinates', (subclass, light, site) => {
  const source = defaultIgG.replace('CL(7:2)', `CL(7:2)[NOTE:@MultiAb:lightType=${light}]`);
  const { molecule } = reviewFcSubclass(parseAbml(source).molecule, 0, subclass);
  const layout = layoutAbml(molecule);
  const cl = layout.nodes.find(node => node.key === 'c1d1')!;
  const svg = renderAbmlSvg(molecule, { layout });
  const line = referenceFabLine(svg, subclass === 'IgG4' ? 'c0d1' : 'c0d2', 'c1d1');
  expect(svg).not.toMatch(/Cys\d+/);
  expect(line?.[3]).toBe(cl.y + cl.height / 2);
  expect(layout.edges.find(({ to, reference }) => to === cl.key && typeof reference === 'string')?.lightSite?.position).toBe(site);
});

test.each([1, 2, 3])('draws %i separate tracks with spacing around the domain centers', count => {
  const { molecule } = parseAbml(`H(1:2){${count}}|H(2:1){${count}}`);
  const layout = layoutAbml(molecule);
  const svg = renderAbmlSvg(molecule, { layout });
  const lines = [...svg.matchAll(/<line data-bond-line="true" x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"/g)]
    .map(match => match.slice(1).map(Number));
  expect(lines).toHaveLength(count);
  expect(lines.every(([, y1, , y2]) => y1 === y2)).toBe(true);
  const heights = lines.map(line => line[1]!).sort((a, b) => a - b);
  expect(heights.slice(1).map((height, i) => height - heights[i]!)).toEqual(Array(count - 1).fill(5));
  expect((heights[0]! + heights.at(-1)!) / 2).toBe(layout.nodes[0]!.y + layout.nodes[0]!.height / 2);
});

test('ships 48 distinct construction strings', () => {
  expect(ABML_LIBRARY).toHaveLength(48);
  expect(new Set(ABML_LIBRARY.map(({ abml }) => abml)).size).toBe(48);
});

test.each(ABML_LIBRARY)('$id renders without overlap or out-of-bounds labels', ({ abml, title }) => {
  const { molecule, diagnostics } = parseAbml(abml, { strict: true });
  expect(diagnostics).toEqual([]);
  expect(validateAbml(molecule)).toEqual([]);
  expect(checkDiagramGeometry(layoutAbml(molecule))).toEqual([]);
  expect(renderAbmlSvg(molecule, { title })).toBe(renderAbmlSvg(parseAbml(abml).molecule, { title }));
});

test('merges consecutive linkers into one solid curve through moved linkers and domain anchors', () => {
  const { molecule } = parseAbml('VH(1:4)-L-L-VL(4:1)-CH1');
  const layout = layoutAbml(molecule, false);
  const moved = { ...layout, nodes: layout.nodes.map(node => node.index === 1 || node.index === 3
    ? { ...node, x: node.x + 24, y: node.y + 8 } : node) };
  const [start, a, b, end] = moved.nodes;
  const cx = (node: typeof start) => node!.x + node!.width / 2;
  for (const currentLayout of [layout, moved]) {
    const svg = renderAbmlSvg(molecule, { layout: currentLayout, interactive: true, selected: 'c0d1' });
    expect(svg.match(/data-linker=/g)).toHaveLength(1);
    const linker = svg.match(/<path data-linker="c0d0:c0d3" data-chain="0"[^>]+>/)?.[0];
    expect(linker).toContain('stroke-width="5.7"');
    expect(linker).not.toContain('stroke-dasharray');
    expect(svg).toMatch(/<path [^>]*stroke-dasharray="1 5" data-interaction="c0d0:c0d3"><title>Domain interaction<\/title>/);
    expect(svg.match(/<title>Chain backbone<\/title>/g)).toHaveLength(1);
    expect(svg).toMatch(/<line [^>]+data-chain="0"><title>Chain backbone<\/title>/);
    expect(svg).toMatch(/data-node="c0d1" data-chain="0"><title>[^<]+<\/title>\s*<rect[^>]*fill="transparent"/);
  }
  const exported = renderAbmlSvg(molecule, { layout: moved });
  expect(exported).not.toContain('data-chain=');
  const d = exported.match(/data-linker="c0d0:c0d3" d="([^"]+)"/)?.[1];
  expect(d?.split('C').map(command => command.split(' ').slice(-2).join(' '))).toEqual([
    `M${cx(start)} ${start!.y + start!.height}`, `${cx(a)} ${a!.y + a!.height / 2}`,
    `${cx(b)} ${b!.y + b!.height / 2}`, `${cx(end)} ${end!.y}`,
  ]);
  expect(renderAbmlSvg(molecule, { layout: moved, interactive: true })).toContain(`d="${d}"`);
});

test.each(['L(1)[LENGTH:1]-VL\nASEQ(1)=S;', 'VL-L(1)[LENGTH:1]\nASEQ(1)=R;'])('connects the actual terminal anchors for %s', source => {
  const { molecule } = parseAbml(source);
  const layout = layoutAbml(molecule);
  const [first, last] = layout.nodes;
  const svg = renderAbmlSvg(molecule, { layout });
  const d = svg.match(/data-linker="c0d0:c0d1" d="([^"]+)"/)?.[1];
  expect(d).toMatch(/^M[^C]+C[^C]+C[^C]+$/);
  expect(d?.split('C')[0]).toBe(`M${first!.x + first!.width / 2} ${first!.y + (first!.domain.type === 'L' ? 0 : first!.height)}`);
  expect(d?.split(' ').slice(-2).join(' ')).toBe(`${last!.x + last!.width / 2} ${last!.y + (last!.domain.type === 'L' ? last!.height : 0)}`);
});

test('uses a solid curve for a standalone linker, its icon, and its legend entry', () => {
  const standalone = renderAbmlSvg(parseAbml('L').molecule, { interactive: true, selected: 'c0d0' });
  expect(standalone).toMatch(/data-node="c0d0" data-chain="0"[^>]*><title>[^<]+<\/title>\s*<path[^>]+stroke-width="5.7"[^>]*\/><rect[^>]*fill="transparent"/);
  const legend = renderAbmlLegend();
  for (const svg of [standalone, renderAbmlDomainIcon('L'), legend]) {
    const glyph = svg.match(/<path data-glyph="L"[^>]+>/)?.[0];
    expect(glyph).toMatch(/d="M[^C]+C[^"]+" fill="none"/);
    expect(glyph).not.toContain('stroke-dasharray');
  }
  expect(legend).toMatch(/stroke-dasharray="2 4"[^>]*\/><text[^>]*>Stretched domain pairing<\/text>/);
});

test('keeps the accessible SVG name and domain hover details in interactive mode', () => {
  const { molecule } = parseAbml('VH[NOTE:Example]-CH1');
  const interactive = renderAbmlSvg(molecule, { interactive: true });
  expect(interactive).toMatch(/^<svg [^>]*aria-label="AbML domain schematic"[^>]*>\s*<desc>/);
  expect(interactive).toMatch(/data-node="c0d0" data-chain="0" data-domain-comments="NOTE: Example">\s*<path/);
  expect(interactive).toContain('data-node="c0d1" data-chain="0"><title>Chain 1, CH1</title>');
  expect(renderAbmlSvg(molecule)).toMatch(/^<svg [^>]*>\s*<title>AbML domain schematic<\/title>/);
});

test('renders a stable compact light SVG and a distinct dark theme', () => {
  const { molecule } = parseAbml('VHH.a(5)[ANTI:Target A]');
  expect(renderAbmlSvg(molecule)).toMatchSnapshot();
  expect(renderAbmlSvg(molecule, { theme: 'dark' })).toContain('fill="#1a1a19"');
});

test.each(['light', 'dark'] as const)('separates specificity, variable type and constants in %s diagrams', theme => {
  const { molecule } = parseAbml('VH.a-VL.a-VH.b-VL.b-VH.c-VL.c-VHH.a-CH1-CL-CH2-CH3');
  const svg = renderAbmlSvg(molecule, { theme });
  const colors = Array.from(svg.matchAll(/data-glyph="(?:variable|constant)"[^>]*?fill="(#[\da-f]+)"/g), match => match[1]);
  expect(colors).toHaveLength(11);
  expect(new Set(colors.slice(0, 6)).size).toBe(6);
  expect(colors[6]).toBe(colors[0]);
  expect(new Set(colors.slice(7)).size).toBe(1);
  expect(colors.slice(0, 7)).not.toContain(colors[7]);
});

test('renders an Fc dimer scaffold and bounds long annotations and ADC text', () => {
  const { molecule } = parseAbml(`VH-CH1-H-CH2-CH3|VL-CL|VH-CH1-H-CH2-CH3|VL-CL[NOTE:${'中A'.repeat(100)}]|[ADC]`);
  const layout = layoutAbml(molecule);
  expect(layout.scaffold).toBe('fc-dimer');
  expect(checkDiagramGeometry(layout)).toEqual([]);
  expect(layout.labels[0]?.lines.length).toBeGreaterThan(6);
  expect(renderAbmlSvg(parseAbml('VHH|[ADC]').molecule, { comments: false })).toContain('width="240"');
});

test('escapes user title, comments and metadata as text', () => {
  const input = 'VHH[NOTE:<script>alert(1)</script>]';
  const svg = renderAbmlSvg(parseAbml(input).molecule, { title: '"<title>', metadata: input });
  expect(svg).not.toContain('<script>');
  expect(svg).toContain('&lt;script&gt;');
  expect(svg).toContain('&quot;&lt;title&gt;');
});

test.each([defaultIgG, 'CH2-CH3'])('leaves room for both complete CH2 glycan branches in %s', source => {
  const { molecule } = parseAbml(source);
  const layout = layoutAbml(molecule, false);
  expect(checkDiagramGeometry(layout)).toEqual([]);
  for (const node of layout.nodes.filter(({ domain }) => domain.type === 'CH2')) {
    const glycan = diagramNodeBoxes(node)[1]!;
    const next = layout.nodes.find(({ chain, index }) => chain === node.chain && index === node.index + 1)!;
    expect(next.y - (glycan.y + glycan.height)).toBeGreaterThan(1);
  }
  const svg = renderAbmlSvg(molecule, { layout });
  expect(svg.match(/data-glyph="glycan"/g)).toHaveLength(layout.nodes.filter(({ domain }) => domain.type === 'CH2').length);
  expect(renderAbmlSvg(molecule, { layout, glycans: false })).not.toContain('data-glyph="glycan"');
});

test('includes the CH2 pendant in collision geometry without treating its own attachment as an overlap', () => {
  const layout = layoutAbml(parseAbml('CH2-CH3').molecule);
  const [a, b] = layout.nodes;
  expect(checkDiagramGeometry({ ...layout, nodes: [a!, { ...b!, y: a!.y + a!.height + 14 }] })).toEqual(['overlap:glycan:c0d0:c0d1']);
  for (const source of ['CH2', 'CH2!-CH3']) {
    const example = parseAbml(source).molecule;
    expect(checkDiagramGeometry(layoutAbml(example))).toEqual([]);
    expect(renderAbmlSvg(example).includes('data-glyph="glycan"')).toBe(source === 'CH2');
  }
});

test('keeps the base Fab S–S label clear of both domain bodies', () => {
  const { molecule } = parseAbml(ABML_LIBRARY.find(({ id }) => id === 'fab-base')!.abml);
  const layout = layoutAbml(molecule);
  const svg = renderAbmlSvg(molecule, { layout });
  const match = svg.match(/data-bond-label="S–S"[^>]*><rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"/);
  expect(match).toBeTruthy();
  const [x, y, w, h] = match!.slice(1).map(Number);
  const overlaps = layout.nodes.some(node => node.x < x! + w! && x! < node.x + node.width && node.y < y! + h! && y! < node.y + node.height);
  expect(overlaps).toBe(false);
});

test('detects overlap and boxes outside the viewBox', () => {
  const layout = layoutAbml(parseAbml('VL-CL').molecule);
  const [first, second] = layout.nodes;
  if (!first || !second) throw new Error('Expected two nodes');
  expect(checkDiagramGeometry({ ...layout, nodes: [first, { ...second, x: first.x, y: first.y }, { ...second, key: 'out', x: -99 }] })).toEqual(['overlap:c0d0:c0d1', 'out-of-bounds:out']);
});

test('CrossMab light chains and inward-facing KIH marks retain the Fc scaffold', () => {
  const { molecule } = parseAbml('VH-CL-H-CH2-CH3>|VH-CH1-H-CH2-CH3@|VL-CH1|VL-CL');
  const layout = layoutAbml(molecule);
  expect(layout.scaffold).toBe('fc-dimer');
  const svg = renderAbmlSvg(molecule, { layout });
  expect(svg.match(/scale\(-1 1\)/g)).toHaveLength(1);
  expect(svg).toMatch(/data-node="c1d4"[^]*?<path transform="translate\(/);
});

test('split fragments share one interaction and public labels hide preset metadata', () => {
  const { molecule } = parseAbml("VL'1(1)-X(2)-VL'2(1:4)|VH(4:1){1}|CH2*[MOD:ENHANCEFCRN, NOTE:YTE; @MultiAb:flag][MOD:NOFCGR, NOTE:LALAPG; @MultiAb:preset]");
  const layout = layoutAbml(molecule);
  expect(layout.edges.filter(({ kind }) => kind === 'interaction')).toEqual([
    { from: 'c1d0', to: 'c0d2', kind: 'interaction', disulfides: 1 },
  ]);
  const svg = renderAbmlSvg(molecule, { layout });
  expect(svg).toContain('YTE / LALAPG');
  expect(svg).not.toContain('@MultiAb:');
});


test('puts the hinge preset in the annotation panel without extending the glyph', () => {
  const { molecule } = parseAbml('CH1-H*[MOD:STABILIZATION,NOTE:S228P; @MultiAb:flag]-CH2');
  const svg = renderAbmlSvg(molecule);
  expect(svg.match(/<g data-node="c0d1">[\s\S]*?<\/g>/)?.[0]).not.toContain('>S228P</text>');
  expect(svg).toContain('>NOTE: S228P</text>');
  expect(checkDiagramGeometry(layoutAbml(molecule))).toEqual([]);
});
