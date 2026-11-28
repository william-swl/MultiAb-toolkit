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
