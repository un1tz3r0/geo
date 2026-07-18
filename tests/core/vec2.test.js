import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as v from '../../src/core/vec2.js';
import { eq as scalarEq } from '../../src/core/tolerance.js';

test('constructor and basic algebra', () => {
  const a = v.vec2(1, 2);
  const b = v.vec2(3, 4);
  assert.deepEqual(v.add(a, b), { x: 4, y: 6 });
  assert.deepEqual(v.sub(b, a), { x: 2, y: 2 });
  assert.deepEqual(v.scale(a, 2), { x: 2, y: 4 });
  assert.deepEqual(v.neg(a), { x: -1, y: -2 });
});

test('does not mutate inputs', () => {
  const a = v.vec2(1, 2);
  const b = v.vec2(3, 4);
  v.add(a, b);
  assert.deepEqual(a, { x: 1, y: 2 });
  assert.deepEqual(b, { x: 3, y: 4 });
});

test('dot and cross', () => {
  assert.equal(v.dot(v.vec2(1, 0), v.vec2(0, 1)), 0);
  assert.equal(v.dot(v.vec2(2, 3), v.vec2(4, 5)), 23);
  assert.equal(v.cross(v.vec2(1, 0), v.vec2(0, 1)), 1);
});

test('len / len2 / dist', () => {
  assert.equal(v.len2(v.vec2(3, 4)), 25);
  assert.equal(v.len(v.vec2(3, 4)), 5);
  assert.equal(v.dist(v.vec2(0, 0), v.vec2(3, 4)), 5);
  assert.equal(v.dist2(v.vec2(0, 0), v.vec2(3, 4)), 25);
});

test('normalize yields unit length; zero vector stays zero', () => {
  const n = v.normalize(v.vec2(3, 4));
  assert.ok(scalarEq(v.len(n), 1));
  assert.deepEqual(v.normalize(v.vec2(0, 0)), { x: 0, y: 0 });
});

test('perp is left rotation and orthogonal', () => {
  // tolerant compare: perp may yield -0 for a zero component (mathematically 0)
  assert.ok(v.eq(v.perp(v.vec2(1, 0)), v.vec2(0, 1)));
  const a = v.vec2(2, -5);
  assert.ok(scalarEq(v.dot(v.perp(a), a), 0));
});

test('lerp endpoints and midpoint', () => {
  const a = v.vec2(0, 0);
  const b = v.vec2(10, 20);
  assert.deepEqual(v.lerp(a, b, 0), a);
  assert.deepEqual(v.lerp(a, b, 1), b);
  assert.deepEqual(v.lerp(a, b, 0.5), { x: 5, y: 10 });
});

test('rotate by 90 degrees matches perp', () => {
  const r = v.rotate(v.vec2(1, 0), Math.PI / 2);
  assert.ok(v.eq(r, v.vec2(0, 1)));
});

test('angle', () => {
  assert.ok(scalarEq(v.angle(v.vec2(1, 0)), 0));
  assert.ok(scalarEq(v.angle(v.vec2(0, 1)), Math.PI / 2));
});

test('tolerant eq', () => {
  assert.ok(v.eq(v.vec2(1, 1), v.vec2(1 + 1e-12, 1 - 1e-12)));
  assert.ok(!v.eq(v.vec2(1, 1), v.vec2(1.1, 1)));
});
