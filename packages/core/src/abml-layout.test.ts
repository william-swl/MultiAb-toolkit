import { expect, test } from 'vitest';
import { entries } from '../acceptance/corpus.js';
import { renderAbmlSvg, checkDiagramGeometry, layoutAbml, parseAbml } from './index.js';

// docs/en/guide/editor.md — scFab. Synthetic paired topology with a second CL partner.
const left = 'VL.a(1:4)-CL(2:5,6){0,1}-L(3)[LENGTH:35]-VH.a(4:1)-CH1(5:2)-H(6:2,16){1,2}-CH2(7)-CH3>(8:18)';
const right = 'VL.b(11:14)-CL(12:15,16){0,1}-L(13)[LENGTH:35]-VH.b(14:11)-CH1(15:12)-H(16:12,6){1,2}-CH2(17)-CH3@(18:8)';
const fab = 'VH.b(14:11)-CH1(15:12)-H(16:6){2}-CH2(17)-CH3@(18:8)|VL.b(11:14)-CL(12:15)';
const single = 'VL(1:4)-CL(2:5)-L(3)[LENGTH:35]-VH(4:1)-CH1(5:2)';
function layout(source: string) {
  const diagram = layoutAbml(parseAbml(source).molecule, false);
  expect(checkDiagramGeometry(diagram)).toEqual([]);
  const { nodes } = diagram;
  return (id: number) => nodes.find(n => n.domain.id === id)!;
}

test.each([single, single.replace('CL','CH1').replace('CH1(5','CL(5'),
  single.replace('VL','VH').replace('VH(4','VL(4'), single+'|VHH(10)', left+'|'+right, left+'|'+fab, fab+'|'+left,
  left+'|'+fab.split('|')[0]+'-L(21)-VL(22:25)-CL(23:26)-L(24)-VH(25:22)-CH1(26:23)|'+fab.split('|')[1],
  'VHH(9)-L(10)-'+left+'|'+right, 'H(6:16){2}-CH2(7)-CH3(8:18)-L(9)-'+single+'|H(16:6){2}-CH2(17)-CH3(18:8)'])(
  'folds both scFab pairs along the local normal in %s', source => {
    const node = layout(source);
    for (const id of [1, 2]) {
      const a = node(id), b = node(id+3);
      const rad = (b.angle ?? 0) * Math.PI / 180;
      const dx = a.x-b.x, dy = a.y-b.y;
      expect(Math.hypot(dx,dy)).toBeCloseTo(92, 5);
      expect(dy*Math.cos(rad)-dx*Math.sin(rad)).toBeCloseTo(0,5);
    }
    if (source.includes('L(21)')) expectTail(node, 22, 18);
    if (source === single) expect(node(1).x).toBeLessThan(node(4).x);
    if (source.includes('H(6:2')) {
      expect(Math.abs(node(1).x - node(6).x)).toBeGreaterThan(Math.abs(node(4).x - node(6).x));
      expect(node(6).y).toBeCloseTo(node(16).y);
      if (!source.startsWith('VHH')) expect(node(4).y).toBeCloseTo(node(14).y);
    }
  });

test.each([single.replace('4:1','4'),single.replace('2:5','2'),single.replace('L(3)','X(3)')])(
  'leaves incomplete scFab pairs unfolded in %s', source => {
    const node = layout(source);
    expect(node(4).y).toBeGreaterThan(node(1).y);
  });

function expectTail(node: ReturnType<typeof layout>, first: number, stem: number) {
  const center = (id: number) => node(id).x + node(id).width / 2;
  const axis = (center(8) + center(18)) / 2;
  const side = Math.sign(center(stem) - axis);
  for (const id of [first, first + 1]) {
    expect((center(id) - center(stem)) * side).toBeCloseTo(64, 5);
    expect((center(id + 3) - center(id)) * side).toBeCloseTo(92, 5);
    expect(node(id).y).toBeCloseTo(node(id + 3).y, 5);
  }
}

const fcLeft = 'H(6:16){2}-CH2(7)-CH3(8:18)';
const fcRight = 'H(16:6){2}-CH2(17)-CH3(18:8)';
const rightTail = '-L(21)-VL(22:25)-CL(23:26)-L(24)[LENGTH:35]-VH(25:22)-CH1(26:23)';

test.each([single, 'VH(1:4)-CH1(2:5)-L(3)-VL(4:1)-CL(5:2)',
  'VL(1:4)-CH1(2:5)-L(3)-VH(4:1)-CL(5:2)', 'VH(1:4)-CL(2:5)-L(3)-VL(4:1)-CH1(5:2)'])(
  'keeps the CH3-linked half inside on both sides for %s', tail => {
    const node = layout(fcLeft + '-L(9)-' + tail + '|' + fcRight + rightTail);
    expectTail(node, 1, 8);
    expectTail(node, 22, 18);
  });

const sample = (name: string) => entries.find(([label]) => label === name)![1];
const knob = 'VHH.a(1)-H(2:6){2}-CH2(3)-CH3>(4:8)';
const hole = 'VHH.b(5)-H(6:2){2}-CH2(7)-CH3@(8:4)';
const shortArm = 'VH.a(1:6)-CH1(2:7){1}-H(3:11){2}-CH2(4)-CH3(5:13)|VL.a(6:1)-CL(7:2){1}|X(8)-X(9)-CH1(10:15){1}-H(11:3){2}-CH2(12)-CH3(13:5)|';
const dimer = 'VH.a(1:3)-L(2)-VL.a(3:1)-H(4:9){2}-X(5:10)|VH.b(6:8)-L(7)-VL.b(8:6)-H(9:4){2}-X(10:5)';
const extra = [
  knob+'|'+hole, hole+'|'+knob, hole+'|'+knob+'|VHH(9)', hole+'|'+knob+'|CL(9)',
  ...['X(14)-CL(15:10){1}', 'VHH(14)-CL(15:10){1}', 'CL(15:10){1}', 'X(14)-CH1(15:10){1}'].map(s => shortArm+s),
  dimer, dimer.replaceAll('X(', 'CH3('), dimer.replaceAll('VH.', 'VL.').replaceAll('VL.a(3','VH.a(3').replaceAll('VL.b(8','VH.b(8'),
  single, left+'|'+right, fab+'|'+left, fcLeft+'|'+fcRight+rightTail,
  ...['VH(1:7)-L(2)-VL(3:5)-L(4)-VH(5:3)-L(6)-VL(7:1)', 'VL(1:7)-L(2)-VL(3:5)-L(4)-VH(5:3)-L(6)-VH(7:1)',
    'VH(1)-L(2)-VL(3:5)-L(4)-VH(5:3)-L(6)-VL(7)', 'VH(1:3)-L(2)-VL(3:1)', 'VL(1:3)-L(2)-VH(3:1)'],
];
test('keeps 31 named cases and 20 additional inputs', () => {
  expect(new Set(entries.map(([label]) => label)).size).toBe(31);
  expect(new Set(extra.map(s => s.replace(/\s/g,''))).size).toBe(20);
});
test.each([...entries, ...extra.map((s,i) => ['case '+(i+1),s] as const)])('format review %s', (_, source) => {
  const { molecule, diagnostics } = parseAbml(source, { strict: true });
  expect(diagnostics).toEqual([]);
  const diagram = layoutAbml(molecule, false);
  expect(checkDiagramGeometry(diagram)).toEqual([]);
  const svg = renderAbmlSvg(molecule, {layout: diagram, chainLabels:true});
  expect(svg).toMatch(/^<svg/);
  expect(svg).not.toMatch(/NaN|Infinity/);
});
test.each(extra.slice(0,3))('puts Knob left without renumbering %s', source => {
  const node = layout(source);
  expect(node(4).x).toBeLessThan(node(8).x);
  expect(node(4).chain).toBe(source.startsWith(knob) ? 0 : 1);
});
test('aligns attached chains, rotated pairs and tail columns', () => {
  const side = layout(extra[4]!);
  expect(side(15).angle).toBe(28);
  const tail = layout(sample('KIH IgG-scFab'));
  expect(tail(7).x).toBeCloseTo(tail(8).x);
  const pair = layout(sample('scFV4-IgG'));
  for (const i of [1,5,12,16]) expect(Math.hypot(pair(i).x-pair(i+2).x,pair(i).y-pair(i+2).y)).toBeCloseTo(104);
});
test.each(['BiTe(H:L)','scDiabody-CH3'])('folds nested pairs in %s', name => {
  const node=layout(sample(name));
  expect(node(1).y).toBe(node(7).y);
  expect(node(3).y).toBe(node(5).y);
  expect(node(1).y).toBeGreaterThan(node(3).y);
});
test('mirrors both ends and glycans', () => {
  const node=layout(sample('Intrabody'));
  expect(node(1).x).toBeLessThan(node(3).x);
  expect(node(11).x).toBeGreaterThan(node(13).x);
  expect(node(10).x).toBeLessThan(node(8).x);
  expect(node(20).x).toBeGreaterThan(node(18).x);
  expect([node(6).glycanDirection,node(16).glycanDirection]).toEqual([1,-1]);
});

test('does not reclassify a detached third constant chain as a two-chain KiH', () => {
  const node = layout(extra[3]!);
  expect(node(8).x).toBeLessThan(node(4).x);
});
test('keeps the first standalone scDb column on the left and routes the return outside it', () => {
  const node = layout(sample('BiTe(H:L)'));
  expect(node(1).x).toBeLessThan(node(7).x);
  expect(node(2).outerLoop).toBe(-1);
});
test('mirrors the H-X pair with both first domains outside', () => {
  const node = layout(dimer);
  expect(node(1).x).toBeLessThan(node(3).x);
  expect(node(6).x).toBeGreaterThan(node(8).x);
  expect(node(4).x-node(3).x).toBeCloseTo(node(9).x-node(8).x);
});

test('anchors C-terminal nested dimers at the first variable domain', () => {
  const tail = 'H(8:18){2}-X(9:19)-L(10)-VH(1:7)-L(2)-VL(3:5)-L(4)-VH(5:3)-L(6)-VL(7:1)';
  const node = layout(tail+'|H(18:8){2}-X(19:9)');
  expect(node(1).x).toBeCloseTo(node(8).x - 21);
  expect(node(7).x).toBeLessThan(node(1).x);
  expect(node(1).y).toBeLessThan(node(3).y);
  expect(node(6).outerLoop).toBe(-1);
});

test('preserves the loop hit paths and falls back for incomplete nesting', () => {
  const svg = renderAbmlSvg(parseAbml(sample('BiTe(H:L)')).molecule, { interactive: true });
  expect(svg.match(/data-linker-hit=/g)).toHaveLength(3);
  expect(svg.match(/data-linker-loop=/g)).toHaveLength(2);
  expect(layout(extra[17]!)(2).outerLoop).toBeUndefined();
});

test('sorts a non-Fc KiH pair but keeps ambiguous interfaces in input order', () => {
  const pair = layout('CH3@(1:2)|CH3>(2:1)');
  expect(pair(2).x).toBeLessThan(pair(1).x);
  const node = layout(hole + '|' + knob.replace('>', '@'));
  expect(node(8).x).toBeLessThan(node(4).x);
});

test('scFV4-IgG opens paired scFvs away from their constant interface', () => {
  const source = sample('scFV4-IgG');
  const node = layout(source);
  for (const [base, side] of [[0, 1], [11, -1]] as const) {
    const dx = (i: number, j: number) => {
      const a = node(base+i), b = node(base+j);
      const r = a.angle! * Math.PI / 180;
      return side * ((a.x-b.x)*Math.cos(r) + (a.y-b.y)*Math.sin(r));
    };
    expect(dx(8,4)).toBeCloseTo(92);
    expect(dx(5,7)).toBeCloseTo(104);
    expect(dx(1,3)).toBeCloseTo(-104);
  }
  const asymmetric = layout(source.replace('VH.a(1:3)-L(2)-VL.a(3:1)', 'VL.a(3)'));
  expect(asymmetric(5).x).toBeLessThan(asymmetric(7).x);
  expect(asymmetric(16).x).toBeLessThan(asymmetric(18).x);
});

// .specs: KiH Knob-left must hold with paired light chains (IgG KiH, CrossMab KiH, scFv-Fc × Fab-Fc).
test('puts Knob left of Hole for every library KiH with paired light chains', async () => {
  const { ABML_LIBRARY } = await import('./index.js');
  const cases = ABML_LIBRARY.filter(({ abml }) => /CH3>/.test(abml) && /CH3@/.test(abml));
  expect(cases.length).toBeGreaterThan(5);
  for (const { id, abml } of cases) {
    const { molecule } = parseAbml(abml);
    const nodes = layoutAbml(molecule, false).nodes;
    const x = (flag: string) => nodes.find(n => n.domain.type === 'CH3' && n.domain.modifiers.includes(flag as '>'))!.x;
    expect(x('>'), id).toBeLessThan(x('@'));
  }
});
