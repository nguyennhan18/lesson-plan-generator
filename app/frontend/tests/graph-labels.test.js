// Demo of 2026-12-25: «(0; 0)» and «CT(1; −2)» were drawn over the curve and next to each other.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { placeLabels } from '../src/features/workbench/graphLabels.js';

const bounds = { x: 44, y: 44, width: 672, height: 432 };
const size = 16;
const boxOf = (label, text) => ({ left: label.x, right: label.x + text.length * size * 0.56, top: label.y - size * 0.82, bottom: label.y + size * 0.18 });
const apart = (a, b) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;

test('nhãn của y = x³ − 3x không đè lên nhau, lên chữ O hay lên đường cong', () => {
  const sx = x => 44 + ((x + 3) / 6) * 672;
  const sy = y => 476 - ((y + 13.9) / 27.8) * 432;
  const curve = Array.from({ length: 401 }, (_, i) => -3 + (6 * i) / 400).map(x => [sx(x), sy(x ** 3 - 3 * x)]);
  const points = [
    { id: 'max', x: sx(-1), y: sy(2), text: 'CĐ(−1; 2)', prefer: 'above-right' }, { id: 'min', x: sx(1), y: sy(-2), text: 'CT(1; −2)', prefer: 'below-right' },
    { id: 'a', x: sx(-Math.sqrt(3)), y: sy(0), text: '(−√3; 0)', prefer: 'below-right' }, { id: 'o', x: sx(0), y: sy(0), text: '(0; 0)', prefer: 'below-right' },
    { id: 'b', x: sx(Math.sqrt(3)), y: sy(0), text: '(√3; 0)', prefer: 'below-right' },
  ];
  const letterO = { x: sx(0) - 14, y: sy(0) + 5, width: 12, height: 15 };
  const placed = placeLabels(points, { bounds, curve, taken: [letterO], size });
  const boxes = points.map(point => boxOf(placed[point.id], point.text));
  boxes.forEach((box, at) => {
    boxes.slice(at + 1).forEach(other => assert.ok(apart(box, other), `${points[at].id} đè nhãn khác`));
    assert.ok(apart(box, { left: letterO.x, right: letterO.x + 12, top: letterO.y, bottom: letterO.y + 15 }), `${points[at].id} đè chữ O`);
    assert.equal(curve.filter(([x, y]) => x > box.left && x < box.right && y > box.top && y < box.bottom).length, 0, `${points[at].id} đè đường cong`);
  });
});

test('nhãn ở sát mép phải lật sang trái để không bị cắt', () => {
  const placed = placeLabels([{ id: 'p', x: 700, y: 200, text: '(2√3; 0)', prefer: 'above-right' }], { bounds });
  assert.ok(placed.p.x + '(2√3; 0)'.length * size * 0.56 <= 716);
});
