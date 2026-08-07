import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchShape, fitWithin, shapeFeatures } from '../../src/core/search.js';
import { parsePath } from '../../src/io/svg.js';
import { transformPath, composeAll, translation, rotation, scaling, applyPoint } from '../../src/core/affine.js';
import { vec2 } from '../../src/core/vec2.js';
import { containsPoint } from '../../src/core/winding.js';
import { pathLength, pointAtLength } from '../../src/core/sample.js';
import { pathBoundingBox } from '../../src/core/path.js';

const close = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;
const scene = (...paths) => ({
  subpaths: paths.flatMap((p) => p.subpaths),
  fillRule: 'nonzero',
});

const SQUARE = () => parsePath('M0 0 L2 0 L2 2 L0 2 Z');
const ELL = () => parsePath('M0 0 L3 0 L3 1 L1 1 L1 3 L0 3 Z');

test('shapeFeatures finds corners and ignores near-straight joins', () => {
  const f = shapeFeatures(SQUARE());
  assert.equal(f.length, 4);
  for (const c of f) assert.ok(Math.abs(Math.abs(c.turn) - Math.PI / 2) < 1e-9);
  // A smooth circle has no corners to match on.
  assert.equal(shapeFeatures(parsePath('M0 5 A5 5 0 0 1 10 5 A5 5 0 0 1 0 5 Z')).length, 0);
});

test('searchShape finds an exact motif under a known similarity', () => {
  const tpl = SQUARE();
  const m = composeAll([translation(10, 10), rotation(0.6), scaling(1.5)]);
  const target = scene(transformPath(tpl, m), parsePath('M50 0 L58 0 L58 3 L50 3 Z'));
  const r = searchShape(target, tpl, { scaleRange: [0.5, 3], maxDeviation: 0.05 });
  assert.equal(r.matches.length, 1, `expected one find, got ${r.matches.length}`);
  const hit = r.matches[0];
  assert.ok(close(hit.similarity.scale, 1.5, 1e-6), `scale ${hit.similarity.scale}`);
  assert.ok(hit.deviation < 0.05);
  // The *image* is what is recovered, not a canonical correspondence: a square has no
  // distinguished corner, so any of its four rotations is an equally correct answer.
  // Checked against the placed instance's bounding box rather than a chosen vertex.
  const placed = transformPath(tpl, hit.transform);
  const truth = transformPath(tpl, m);
  const a = pathBoundingBox(placed);
  const b = pathBoundingBox(truth);
  for (const k of ['minX', 'minY', 'maxX', 'maxY']) {
    assert.ok(close(a[k], b[k], 1e-6), `${k}: ${a[k]} vs ${b[k]}`);
  }
});

test('an asymmetric template recovers the correspondence exactly', () => {
  // With no symmetry to hide behind, the transform itself must be the one that was used.
  const tpl = ELL();
  const m = composeAll([translation(12, 7), rotation(0.9), scaling(1.75)]);
  const r = searchShape(scene(transformPath(tpl, m)), tpl, { scaleRange: [0.5, 3], maxDeviation: 0.03 });
  assert.equal(r.matches.length, 1);
  const got = r.matches[0].transform;
  for (const q of [vec2(0, 0), vec2(3, 0), vec2(1, 3)]) {
    const want = applyPoint(m, q);
    const have = applyPoint(got, q);
    assert.ok(close(have.x, want.x, 1e-6) && close(have.y, want.y, 1e-6), `${JSON.stringify(have)}`);
  }
  assert.ok(close(r.matches[0].similarity.scale, 1.75, 1e-6));
  assert.ok(close(r.matches[0].similarity.angle, 0.9, 1e-6));
});

test('a symmetric template reports one find, not one per symmetry', () => {
  // A square maps onto itself under four rotations, so four different transforms place
  // identical geometry. Suppression is on the *image*, so they collapse.
  const tpl = SQUARE();
  const target = scene(transformPath(tpl, translation(30, 5)));
  const r = searchShape(target, tpl, { scaleRange: [0.5, 3], maxDeviation: 0.05 });
  assert.equal(r.matches.length, 1);
});

test('searchShape finds several instances at different scales and angles', () => {
  const tpl = SQUARE();
  const a = transformPath(tpl, composeAll([translation(10, 10), rotation(0.6), scaling(1.5)]));
  const b = transformPath(tpl, translation(30, 5));
  const r = searchShape(scene(a, b), tpl, { scaleRange: [0.5, 3], maxDeviation: 0.05 });
  assert.equal(r.matches.length, 2);
  const scales = r.matches.map((x) => x.similarity.scale).sort((x, y) => x - y);
  assert.ok(close(scales[0], 1, 1e-6) && close(scales[1], 1.5, 1e-6));
});

test('a mirrored instance is found only when mirror is allowed', () => {
  const tpl = ELL();
  const plain = transformPath(tpl, translation(0, 0));
  const rotated = transformPath(tpl, composeAll([translation(20, 4), rotation(1.1)]));
  const mirrored = transformPath(tpl, composeAll([translation(40, 0), scaling(-1, 1)]));
  const target = scene(plain, rotated, mirrored);

  const without = searchShape(target, tpl, { scaleRange: [0.5, 2], maxDeviation: 0.05 });
  assert.equal(without.matches.length, 2);
  assert.ok(without.matches.every((m) => !m.similarity.mirror));

  const with_ = searchShape(target, tpl, { mirror: true, scaleRange: [0.5, 2], maxDeviation: 0.05 });
  assert.equal(with_.matches.length, 3);
  assert.equal(with_.matches.filter((m) => m.similarity.mirror).length, 1);
});

test('scaleRange excludes instances outside it', () => {
  const tpl = SQUARE();
  const big = transformPath(tpl, composeAll([translation(0, 0), scaling(4)]));
  const target = scene(big);
  assert.equal(searchShape(target, tpl, { scaleRange: [0.5, 2] }).matches.length, 0);
  assert.equal(searchShape(target, tpl, { scaleRange: [0.5, 8] }).matches.length, 1);
});

test('maxDeviation excludes a near-miss', () => {
  // A rectangle is not a square: with a tight tolerance it must not match.
  const tpl = SQUARE();
  const target = scene(parsePath('M0 0 L2 0 L2 3.2 L0 3.2 Z'));
  assert.equal(searchShape(target, tpl, { maxDeviation: 0.02 }).matches.length, 0);
});

test('the work budget truncates deterministically and says which limit stopped it', () => {
  const tpl = ELL();
  const target = scene(
    transformPath(tpl, translation(0, 0)),
    transformPath(tpl, translation(20, 0)),
    transformPath(tpl, translation(40, 0)),
  );
  const full = searchShape(target, tpl, { scaleRange: [0.5, 2] });
  assert.equal(full.truncated, null);
  assert.ok(full.work > 4);

  const capped = searchShape(target, tpl, { scaleRange: [0.5, 2], maxWork: 3 });
  assert.equal(capped.truncated, 'maxWork');
  assert.ok(capped.work <= 4);
  // Deterministic: the same call twice gives the same partial answer.
  const again = searchShape(target, tpl, { scaleRange: [0.5, 2], maxWork: 3 });
  assert.deepEqual(capped.matches.length, again.matches.length);
});

test('maxResults caps the report and is flagged', () => {
  const tpl = ELL();
  const target = scene(
    transformPath(tpl, translation(0, 0)),
    transformPath(tpl, translation(20, 0)),
    transformPath(tpl, translation(40, 0)),
  );
  const r = searchShape(target, tpl, { scaleRange: [0.5, 2], maxResults: 2 });
  assert.equal(r.matches.length, 2);
  assert.equal(r.truncated, 'maxResults');
});

test('onProgress can cancel, and partial results come back', () => {
  const tpl = ELL();
  const target = scene(transformPath(tpl, translation(0, 0)), transformPath(tpl, translation(20, 0)));
  let calls = 0;
  const r = searchShape(target, tpl, {
    scaleRange: [0.5, 2],
    maxWork: 1e9,
    onProgress: () => {
      calls += 1;
      return false; // cancel at the first opportunity
    },
  });
  assert.ok(calls > 0, 'progress was reported');
  assert.equal(r.truncated, 'cancelled');
});

test('searchShape is pure and synchronous', () => {
  const tpl = SQUARE();
  const target = scene(transformPath(tpl, translation(5, 5)));
  const before = JSON.stringify([target, tpl]);
  const r = searchShape(target, tpl, {});
  assert.ok(!(r instanceof Promise));
  assert.equal(JSON.stringify([target, tpl]), before, 'inputs were mutated');
});

test('a featureless template finds nothing rather than throwing', () => {
  const circle = parsePath('M0 5 A5 5 0 0 1 10 5 A5 5 0 0 1 0 5 Z');
  const r = searchShape(scene(circle), circle, {});
  assert.deepEqual(r.matches, []);
  assert.equal(r.truncated, null);
});

// --- fitWithin -------------------------------------------------------------------------

test('the largest square in a circle is the inscribed square', () => {
  const circle = parsePath('M0 10 A10 10 0 0 1 20 10 A10 10 0 0 1 0 10 Z');
  const unitSquare = parsePath('M0 0 L1 0 L1 1 L0 1 Z');
  const f = fitWithin(unitSquare, circle, { angleSteps: 8, gridSteps: 5, refineRounds: 16 });
  assert.ok(f !== null && f.fits);
  // side = r·√2 for a square inscribed in a circle of radius 10.
  assert.ok(close(f.scale, 10 * Math.SQRT2, 5e-3), `scale ${f.scale}`);
});

test('rotation genuinely helps a long bar in a diagonal slot', () => {
  const slot = parsePath('M0 0 L14 14 L12 16 L-2 2 Z');
  const bar = parsePath('M0 0 L4 0 L4 0.5 L0 0.5 Z');
  const upright = fitWithin(bar, slot, { rotate: false, gridSteps: 7, refineRounds: 12 });
  const rotated = fitWithin(bar, slot, { rotate: true, angleSteps: 24, gridSteps: 7, refineRounds: 12 });
  assert.ok(rotated.scale > upright.scale * 3, `${rotated.scale} vs ${upright.scale}`);
  assert.ok(Math.abs(rotated.angle) > 0.1, 'it actually rotated');
});

test('the fitted placement really is inside the container', () => {
  const circle = parsePath('M0 10 A10 10 0 0 1 20 10 A10 10 0 0 1 0 10 Z');
  const tri = parsePath('M0 0 L1 0 L0.5 1 Z');
  const f = fitWithin(tri, circle, { angleSteps: 8, gridSteps: 5, refineRounds: 14 });
  const placed = transformPath(tri, f.transform);
  const total = pathLength(placed);
  for (let i = 0; i < 60; i++) {
    const q = pointAtLength(placed, (total * i) / 60).point;
    assert.ok(containsPoint(circle, q), `escaped at (${q.x}, ${q.y})`);
  }
});

test('a fixed scale that cannot fit reports infeasible', () => {
  // `null` is only reachable with the scale locked: with it free, some small enough
  // placement always fits, so the honest answer is a small number rather than a refusal.
  const tiny = parsePath('M0 0 L1 0 L1 1 L0 1 Z');
  const big = parsePath('M0 0 L10 0 L10 10 L0 10 Z');
  assert.equal(fitWithin(big, tiny, { scale: 1, angleSteps: 4, gridSteps: 3 }), null);
  assert.ok(fitWithin(big, tiny, { angleSteps: 4, gridSteps: 3 }).scale > 0, 'free scale always fits');
  assert.ok(fitWithin(tiny, big, { scale: 2, angleSteps: 4, gridSteps: 5 }) !== null);
});

test('fitWithin handles empty input', () => {
  const empty = { subpaths: [], fillRule: 'nonzero' };
  assert.equal(fitWithin(empty, parsePath('M0 0 L1 0 L1 1 L0 1 Z')), null);
  assert.equal(fitWithin(parsePath('M0 0 L1 0 L1 1 L0 1 Z'), empty), null);
});
