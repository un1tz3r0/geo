import { test } from 'node:test';
import assert from 'node:assert/strict';
import { path } from '../../src/core/path.js';
import { parsePath } from '../../src/io/svg.js';
import { containsPoint } from '../../src/core/winding.js';
import { pathArea } from '../../src/core/area.js';
import { fillBetween, areaBetween } from '../../src/core/between.js';

test('fillBetween: two parallel lines give the exact rectangle between them', () => {
  const a = parsePath('M0 0 L10 0');
  const b = parsePath('M0 4 L10 4');
  const region = fillBetween(a, b);
  assert.equal(areaBetween(a, b), 40);
  assert.ok(containsPoint(region, { x: 5, y: 2 }), 'midpoint is inside');
  assert.ok(!containsPoint(region, { x: 5, y: 6 }), 'above the strip is outside');
  assert.ok(!containsPoint(region, { x: 12, y: 2 }), 'past the ends is outside');
});

test('fillBetween: pairing keeps the ribbon untwisted for opposed curves', () => {
  // b is drawn right-to-left, so a direct end-to-end link would cross the strip.
  const a = parsePath('M0 0 L10 0');
  const b = parsePath('M10 4 L0 4');
  assert.equal(areaBetween(a, b), 40, 'auto pairing must find the untwisted loop');

  // The names describe the linking topology, not the outcome: 'direct' always pairs
  // end-with-end, which for these opposed curves is the *twisted* loop — a bow-tie of
  // two triangles meeting at (5,2), 10 each.
  const twisted = areaBetween(a, b, { pairing: 'direct' });
  assert.ok(Math.abs(twisted - 20) < 1e-9, `bow-tie should be 20, got ${twisted}`);
  assert.equal(fillBetween(a, b, { pairing: 'direct' }).subpaths.length, 2);
});

test('fillBetween: a curve and its chord', () => {
  // Quadratic over its own chord: the enclosed area is ⅔·base·height.
  const a = parsePath('M0 0 Q5 6 10 0');
  const b = parsePath('M0 0 L10 0');
  assert.ok(Math.abs(areaBetween(a, b) - (2 / 3) * 10 * 3) < 1e-9, `${areaBetween(a, b)}`);
});

test('fillBetween: crossing curves come back as separate lobes', () => {
  // An X: the ribbon loop crosses itself at (5,2), and simplify must split it into the
  // two triangles that meet there (10 each) rather than letting them cancel.
  const a = parsePath('M0 0 L10 4');
  const b = parsePath('M0 4 L10 0');
  const region = fillBetween(a, b);
  assert.equal(region.subpaths.length, 2, 'two lobes');
  assert.ok(Math.abs(areaBetween(a, b) - 20) < 1e-9, `${areaBetween(a, b)}`);
  assert.ok(containsPoint(region, { x: 2, y: 2 }), 'left lobe filled');
  assert.ok(containsPoint(region, { x: 8, y: 2 }), 'right lobe filled');
  assert.ok(!containsPoint(region, { x: 5, y: 3.5 }), 'above the crossing is empty');
});

test('fillBetween: simplify:false returns the raw self-crossing loop', () => {
  const a = parsePath('M0 0 L10 4');
  const b = parsePath('M0 4 L10 0');
  const raw = fillBetween(a, b, { simplify: false });
  assert.equal(raw.subpaths.length, 1, 'one uncut loop');
  // The two lobes are wound opposite ways, so the signed area cancels — exactly the
  // failure mode `simplify` exists to fix.
  assert.ok(Math.abs(pathArea(raw)) < 1e-9, `raw signed area ${pathArea(raw)}`);
});

test('fillBetween: closed inputs give the annulus between them', () => {
  const inner = parsePath('M3 0 A3 3 0 0 1 -3 0 A3 3 0 0 1 3 0 Z');
  const outer = parsePath('M8 0 A8 8 0 0 1 -8 0 A8 8 0 0 1 8 0 Z');
  const region = fillBetween(inner, outer);
  const want = Math.PI * (64 - 9);
  assert.ok(Math.abs(areaBetween(inner, outer) - want) < 1e-6, `${areaBetween(inner, outer)}`);
  assert.ok(containsPoint(region, { x: 5, y: 0 }), 'the ring is filled');
  assert.ok(!containsPoint(region, { x: 0, y: 0 }), 'the hole is empty');
  assert.ok(!containsPoint(region, { x: 20, y: 0 }), 'outside is empty');
});

test('fillBetween: closed inputs that overlap give the symmetric difference', () => {
  const a = parsePath('M0 0 L10 0 L10 10 L0 10 Z');
  const b = parsePath('M5 5 L15 5 L15 15 L5 15 Z');
  const region = fillBetween(a, b);
  assert.ok(Math.abs(areaBetween(a, b) - (100 + 100 - 2 * 25)) < 1e-9, `${areaBetween(a, b)}`);
  assert.ok(!containsPoint(region, { x: 7, y: 7 }), 'the shared part is excluded');
  assert.ok(containsPoint(region, { x: 2, y: 2 }) && containsPoint(region, { x: 13, y: 13 }));
});

test('fillBetween: multiple open subpaths pair in order', () => {
  const a = parsePath('M0 0 L10 0 M0 20 L10 20');
  const b = parsePath('M0 2 L10 2 M0 25 L10 25');
  assert.ok(Math.abs(areaBetween(a, b) - (20 + 50)) < 1e-9, `${areaBetween(a, b)}`);
});

test('fillBetween: rejects mixed and mismatched inputs, tolerates empty ones', () => {
  const open = parsePath('M0 0 L10 0');
  const closed = parsePath('M0 0 L10 0 L10 10 Z');
  assert.throws(() => fillBetween(open, closed), /between an open path and a closed one/);
  assert.throws(() => fillBetween(open, parsePath('M0 5 L5 5 M0 9 L5 9')), /paired subpath by subpath/);
  assert.throws(() => fillBetween(open, open, { pairing: 'sideways' }), /pairing must be one of/);
  assert.throws(
    () => fillBetween(parsePath('M0 0 L1 0 M2 2 L3 3 Z'), open),
    /mixes open and closed subpaths/,
  );

  assert.equal(fillBetween(path([]), open).subpaths.length, 0);
  assert.equal(areaBetween(open, path([])), 0);
});
