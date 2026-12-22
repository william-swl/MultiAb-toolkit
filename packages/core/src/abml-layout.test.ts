import { expect, test } from 'vitest';
import { checkDiagramGeometry, layoutAbml, parseAbml } from './index.js';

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
