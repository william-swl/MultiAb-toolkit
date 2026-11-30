import { expect, test } from 'vitest';
import { ABML_LIBRARY, checkDiagramGeometry, layoutAbml, parseAbml, renderAbmlSvg, validateAbml } from '@multiab/core';

test('ships 56 distinct construction strings', () => {
  expect(ABML_LIBRARY).toHaveLength(56);
  expect(new Set(ABML_LIBRARY.map(({ abml }) => abml)).size).toBe(56);
});

test.each(ABML_LIBRARY)('$id renders without overlap or out-of-bounds labels', ({ abml, title }) => {
  const { molecule, diagnostics } = parseAbml(abml, { strict: true });
  expect(diagnostics).toEqual([]);
  expect(validateAbml(molecule)).toEqual([]);
  expect(checkDiagramGeometry(layoutAbml(molecule))).toEqual([]);
  expect(renderAbmlSvg(molecule, { title })).toBe(renderAbmlSvg(parseAbml(abml).molecule, { title }));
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
