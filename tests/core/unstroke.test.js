import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePath } from '../../src/io/svg.js';
import { stroke } from '../../src/core/stroke.js';
import { erosionHalfWidth, pairWidth, strokeWidthOf } from '../../src/core/unstroke.js';

test('erosionHalfWidth: a stroke collapses at about half its width', () => {
  // Within ~10%: the round connectors the offset inserts at concave corners move the
  // crossing, which is why this is documented as a corroborator rather than a
  // measurement. The pairing estimator is the precise one.
  for (const w of [2, 6, 11]) {
    const outline = stroke(parsePath('M0 0 L60 0'), { width: w, cap: 'butt' });
    const half = erosionHalfWidth(outline);
    assert.ok(half !== null, `w=${w}: expected a collapse radius`);
    assert.ok(Math.abs(half - w / 2) < w * 0.1, `w=${w}: got half-width ${half}`);
  }
});

test('erosionHalfWidth: caps and joins do not bias it', () => {
  const base = parsePath('M0 0 L40 0 L40 30');
  for (const cap of ['butt', 'round', 'square']) {
    for (const join of ['miter', 'round', 'bevel']) {
      const outline = stroke(base, { width: 8, cap, join });
      const half = erosionHalfWidth(outline);
      assert.ok(half !== null, `${cap}/${join}: no collapse radius`);
      assert.ok(Math.abs(half - 4) < 0.6, `${cap}/${join}: half-width ${half}`);
    }
  }
});

test('pairWidth: the mode is the stroke width, weighted by boundary length', () => {
  const outline = stroke(parsePath('M0 0 L80 0'), { width: 5, cap: 'butt' });
  const got = pairWidth(outline, { distanceRange: [1, 20] });
  assert.ok(got !== null);
  assert.ok(Math.abs(got.width - 5) < 1e-6, `width ${got.width}`);
  assert.ok(got.support > 60, `most of the 80-long side should back it (${got.support})`);
  assert.ok(got.spread < 1e-6, 'a constant-width stroke has no spread');
});

test('pairWidth: a long ribbon outvotes short accidental pairings', () => {
  // A long width-4 stroke plus a small width-12 one: the long one wins the mode.
  const long = stroke(parsePath('M0 0 L120 0'), { width: 4, cap: 'butt' });
  const short = stroke(parsePath('M0 40 L14 40'), { width: 12, cap: 'butt' });
  const both = { subpaths: [...long.subpaths, ...short.subpaths], fillRule: 'nonzero' };
  const got = pairWidth(both, { distanceRange: [1, 20] });
  assert.ok(Math.abs(got.width - 4) < 1e-6, `winner ${got.width}`);
  // ...but the other width is still visible in the cluster list, not thrown away.
  assert.ok(got.clusters.some((c) => Math.abs(c.width - 12) < 1e-6), 'both widths reported');
});

test('strokeWidthOf: both estimators agree on real strokes, across shapes', () => {
  const cases = [
    ['M0 0 L60 0', 6, 'butt', 'miter'],
    ['M0 0 L40 0 L40 40', 5, 'round', 'round'],
    ['M0 0 C20 30 60 30 80 0', 7, 'square', 'bevel'],
  ];
  for (const [d, w, cap, join] of cases) {
    const outline = stroke(parsePath(d), { width: w, cap, join });
    const got = strokeWidthOf(outline, { widthRange: [1, 20] });
    assert.ok(got !== null, `${d}: expected a width`);
    assert.ok(Math.abs(got.width - w) < w * 0.05, `${d}: width ${got.width} vs ${w}`);
    assert.ok(got.confidence > 0.5, `${d}: confidence ${got.confidence}`);
    assert.ok(Math.abs(got.erosion - w) < w * 0.1, `${d}: erosion ${got.erosion}`);
  }
});

test('strokeWidthOf: shapes that are not constant-width ribbons', () => {
  // A tapering wedge: no constant-distance run survives, so the pairing estimator — the
  // discriminating one — declines, and what is left is a low-confidence erosion guess.
  const wedge = parsePath('M0 -6 L60 -0.5 L60 0.5 L0 6 Z');
  const got = strokeWidthOf(wedge, { widthRange: [0.5, 20] });
  assert.ok(got === null || got.confidence <= 0.25, `wedge reported ${JSON.stringify(got)}`);

  // A square collapses in two directions at once, so the erosion bracket refuses it
  // outright — and a square is not a stroke, so null is right.
  assert.equal(strokeWidthOf(parsePath('M0 0 L40 0 L40 40 L0 40 Z'), { widthRange: [1, 60] }), null);
});

test('strokeWidthOf: a disc really is a stroke, and is reported as one', () => {
  // Not a wrong answer: a disc of radius 20 *is* what stroking a zero-length path with
  // round caps at width 40 produces, and both estimators agree on 40. Rejecting it needs
  // the centerline to be degenerate, which is the topology stage's business (J6), not the
  // width stage's.
  const disc = parsePath('M20 0 A20 20 0 0 1 -20 0 A20 20 0 0 1 20 0 Z');
  const got = strokeWidthOf(disc, { widthRange: [1, 60] });
  assert.ok(got !== null);
  assert.ok(Math.abs(got.width - 40) < 1e-6, `disc width ${got.width}`);
  assert.ok(got.confidence > 0.9);
});

test('strokeWidthOf: width outside the caller\'s range is refused', () => {
  const outline = stroke(parsePath('M0 0 L60 0'), { width: 6, cap: 'butt' });
  assert.equal(strokeWidthOf(outline, { widthRange: [10, 20] }), null);
  assert.equal(strokeWidthOf(outline, { widthRange: [0.1, 2] }), null);
  assert.ok(strokeWidthOf(outline, { widthRange: [4, 8] }) !== null);
});

test('strokeWidthOf: a closed stroke (annulus) is measured too', () => {
  const ring = stroke(parsePath('M30 0 A30 30 0 0 1 -30 0 A30 30 0 0 1 30 0 Z'), { width: 6 });
  const got = strokeWidthOf(ring, { widthRange: [1, 20] });
  assert.ok(got !== null, 'the annulus pair is a stroke');
  assert.ok(Math.abs(got.width - 6) < 0.3, `width ${got.width}`);
});

test('strokeWidthOf: degenerate input returns null rather than throwing', () => {
  assert.equal(strokeWidthOf({ subpaths: [], fillRule: 'nonzero' }), null);
  assert.equal(erosionHalfWidth({ subpaths: [], fillRule: 'nonzero' }), null);
});
