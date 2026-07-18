import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linearRoots, quadraticRoots, cubicRoots } from '../../src/core/roots.js';
import { eq } from '../../src/core/tolerance.js';

const sorted = (xs) => xs.slice().sort((a, b) => a - b);

function assertRoots(actual, expected, msg) {
  assert.equal(actual.length, expected.length, `${msg}: root count`);
  const a = sorted(actual);
  const e = sorted(expected);
  for (let i = 0; i < e.length; i++) {
    assert.ok(eq(a[i], e[i], 1e-7), `${msg}: root ${i} ${a[i]} ≈ ${e[i]}`);
  }
}

test('linearRoots', () => {
  assertRoots(linearRoots(2, -4), [2], 'linear');
  assert.deepEqual(linearRoots(0, 5), []);
});

test('quadraticRoots: two real roots', () => {
  // (x-1)(x-3) = x² -4x +3
  assertRoots(quadraticRoots(1, -4, 3), [1, 3], 'two roots');
});

test('quadraticRoots: double root', () => {
  // (x-2)² = x² -4x +4
  assertRoots(quadraticRoots(1, -4, 4), [2], 'double root');
});

test('quadraticRoots: no real roots', () => {
  assert.deepEqual(quadraticRoots(1, 0, 1), []);
});

test('quadraticRoots: degenerate to linear', () => {
  assertRoots(quadraticRoots(0, 2, -4), [2], 'degenerate');
});

test('cubicRoots: three distinct real roots', () => {
  // (x+1)(x-2)(x-3) = x³ -4x² +x +6
  assertRoots(cubicRoots(1, -4, 1, 6), [-1, 2, 3], 'three roots');
});

test('cubicRoots: one real root', () => {
  // x³ + x + (-2) has a single real root at x=1  → verify by evaluation
  const r = cubicRoots(1, 0, 1, -2);
  assert.equal(r.length, 1);
  const x = r[0];
  assert.ok(eq(x * x * x + x - 2, 0, 1e-7));
});

test('cubicRoots: repeated root', () => {
  // (x-1)²(x+2) = x³ -3x +2
  const r = cubicRoots(1, 0, -3, 2);
  // roots {1,1,-2}; verify each returned root is an actual root
  for (const x of r) {
    assert.ok(eq(x * x * x - 3 * x + 2, 0, 1e-7), `root ${x}`);
  }
  assert.ok(r.some((x) => eq(x, 1, 1e-6)));
  assert.ok(r.some((x) => eq(x, -2, 1e-6)));
});

test('cubicRoots: degenerate to quadratic', () => {
  assertRoots(cubicRoots(0, 1, -4, 3), [1, 3], 'degenerate cubic');
});
