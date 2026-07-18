import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eq, isZero, clamp01, signum, EPS } from '../../src/core/tolerance.js';

test('eq: exact and within absolute epsilon', () => {
  assert.ok(eq(1, 1));
  assert.ok(eq(0, 1e-12));
  assert.ok(!eq(0, 1e-3));
});

test('eq: relative tolerance at large magnitude', () => {
  // 1e12 vs 1e12 + 1e6: diff/scale = 1e-6 > EPS → not equal
  assert.ok(!eq(1e12, 1e12 + 1e6));
  // within relative EPS at large magnitude
  assert.ok(eq(1e12, 1e12 + 1));
});

test('eq: handles infinities', () => {
  assert.ok(eq(Infinity, Infinity));
  assert.ok(!eq(Infinity, -Infinity));
});

test('isZero', () => {
  assert.ok(isZero(0));
  assert.ok(isZero(EPS / 2));
  assert.ok(!isZero(1e-3));
});

test('clamp01', () => {
  assert.equal(clamp01(-0.5), 0);
  assert.equal(clamp01(0.5), 0.5);
  assert.equal(clamp01(1.5), 1);
});

test('signum with dead-zone', () => {
  assert.equal(signum(0), 0);
  assert.equal(signum(EPS / 2), 0);
  assert.equal(signum(-3), -1);
  assert.equal(signum(3), 1);
});
