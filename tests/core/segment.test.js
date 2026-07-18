import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vec2 } from '../../src/core/vec2.js';
import {
  line,
  quad,
  cubic,
  arc,
  startPoint,
  endPoint,
  LINE,
  ARC,
} from '../../src/core/segment.js';

test('line constructor and endpoints', () => {
  const s = line(vec2(0, 0), vec2(1, 1));
  assert.equal(s.type, LINE);
  assert.deepEqual(startPoint(s), { x: 0, y: 0 });
  assert.deepEqual(endPoint(s), { x: 1, y: 1 });
});

test('quad / cubic endpoints', () => {
  const q = quad(vec2(0, 0), vec2(1, 2), vec2(2, 0));
  assert.deepEqual(endPoint(q), { x: 2, y: 0 });
  const c = cubic(vec2(0, 0), vec2(0, 1), vec2(1, 1), vec2(1, 0));
  assert.deepEqual(endPoint(c), { x: 1, y: 0 });
});

test('arc normalizes radii to non-negative and coerces flags to boolean', () => {
  const a = arc(vec2(0, 0), vec2(10, 0), -5, -3, 0, 1, 0);
  assert.equal(a.type, ARC);
  assert.equal(a.rx, 5);
  assert.equal(a.ry, 3);
  assert.equal(a.largeArc, true);
  assert.equal(a.sweep, false);
  assert.deepEqual(endPoint(a), { x: 10, y: 0 });
});

test('constructors reject non-finite / malformed points', () => {
  assert.throws(() => line(vec2(0, 0), vec2(NaN, 1)), TypeError);
  assert.throws(() => line({ x: 0 }, vec2(1, 1)), TypeError);
  assert.throws(() => arc(vec2(0, 0), vec2(1, 1), Infinity, 1, 0, 0, 0), TypeError);
});
