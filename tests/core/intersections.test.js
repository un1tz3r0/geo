import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vec2, dist } from '../../src/core/vec2.js';
import { line, quad, cubic, arc, pointAt } from '../../src/core/segment.js';
import { intersectSegments } from '../../src/core/intersections.js';

// Every reported point must lie on both curves at its reported parameters.
function assertConsistent(a, b, res) {
  for (const hit of res.points) {
    const pa = pointAt(a, hit.tA);
    const pb = pointAt(b, hit.tB);
    assert.ok(dist(pa, hit.point) < 1e-7, `point on A (off by ${dist(pa, hit.point)})`);
    assert.ok(dist(pb, hit.point) < 1e-7, `point on B (off by ${dist(pb, hit.point)})`);
  }
  for (const ov of res.overlaps) {
    assert.ok(ov.tA0 < ov.tA1, 'overlap interval ordered on A');
    // Corresponding endpoints coincide physically.
    assert.ok(dist(pointAt(a, ov.tA0), pointAt(b, ov.tB0)) < 1e-7, 'overlap start matches');
    assert.ok(dist(pointAt(a, ov.tA1), pointAt(b, ov.tB1)) < 1e-7, 'overlap end matches');
  }
}

// --- line/line -------------------------------------------------------------------------

test('line/line: transversal crossing', () => {
  const a = line(vec2(0, 0), vec2(10, 10));
  const b = line(vec2(0, 10), vec2(10, 0));
  const res = intersectSegments(a, b);
  assert.equal(res.points.length, 1);
  assert.equal(res.overlaps.length, 0);
  assert.ok(dist(res.points[0].point, vec2(5, 5)) < 1e-12);
  assert.ok(Math.abs(res.points[0].tA - 0.5) < 1e-12);
  assert.equal(res.points[0].tangential, false);
  assertConsistent(a, b, res);
});

test('line/line: parallel disjoint yields nothing', () => {
  const res = intersectSegments(line(vec2(0, 0), vec2(10, 0)), line(vec2(0, 1), vec2(10, 1)));
  assert.equal(res.points.length, 0);
  assert.equal(res.overlaps.length, 0);
});

test('line/line: collinear overlap reports the interval on both parameters', () => {
  const a = line(vec2(0, 0), vec2(10, 0));
  const b = line(vec2(4, 0), vec2(14, 0));
  const res = intersectSegments(a, b);
  assert.equal(res.overlaps.length, 1);
  const ov = res.overlaps[0];
  assert.ok(Math.abs(ov.tA0 - 0.4) < 1e-12 && Math.abs(ov.tA1 - 1) < 1e-12);
  assert.ok(Math.abs(ov.tB0 - 0) < 1e-12 && Math.abs(ov.tB1 - 0.6) < 1e-12);
  assertConsistent(a, b, res);

  // Opposite direction: tB runs backwards, still endpoint-consistent.
  const br = line(vec2(14, 0), vec2(4, 0));
  const res2 = intersectSegments(a, br);
  assert.equal(res2.overlaps.length, 1);
  assertConsistent(a, br, res2);
});

test('line/line: collinear but disjoint yields nothing', () => {
  const res = intersectSegments(line(vec2(0, 0), vec2(4, 0)), line(vec2(6, 0), vec2(10, 0)));
  assert.equal(res.points.length, 0);
  assert.equal(res.overlaps.length, 0);
});

test('line/line: shared endpoint snaps to t = 1 / t = 0', () => {
  const a = line(vec2(0, 0), vec2(10, 0));
  const b = line(vec2(10, 0), vec2(10, 10));
  const res = intersectSegments(a, b);
  assert.equal(res.points.length, 1);
  assert.equal(res.points[0].tA, 1);
  assert.equal(res.points[0].tB, 0);
  assert.equal(res.points[0].tangential, false);
});

// --- line/quad, line/cubic -------------------------------------------------------------

test('line/quad: two crossings, exact parameters', () => {
  const q = quad(vec2(0, 0), vec2(2, 4), vec2(4, 0)); // apex y = 2 at u = 0.5
  const l = line(vec2(-1, 1), vec2(5, 1)); // y = 1 crosses twice
  const res = intersectSegments(l, q);
  assert.equal(res.points.length, 2);
  for (const hit of res.points) assert.equal(hit.tangential, false);
  assertConsistent(l, q, res);
});

test('line/quad: tangent line at the apex is flagged tangential', () => {
  const q = quad(vec2(0, 0), vec2(2, 4), vec2(4, 0));
  const l = line(vec2(-1, 2), vec2(5, 2)); // y = 2 touches the apex (2,2)
  const res = intersectSegments(l, q);
  assert.equal(res.points.length, 1);
  assert.ok(dist(res.points[0].point, vec2(2, 2)) < 1e-9);
  assert.ok(Math.abs(res.points[0].tB - 0.5) < 1e-9);
  assert.equal(res.points[0].tangential, true);
});

test('line/cubic: three crossings including snapped endpoints', () => {
  // By(u) = 30u(1−u)(1−2u): crosses y = 0 at u = 0, 0.5, 1.
  const c = cubic(vec2(0, 0), vec2(4, 10), vec2(6, -10), vec2(10, 0));
  const l = line(vec2(-1, 0), vec2(11, 0));
  const res = intersectSegments(l, c);
  assert.equal(res.points.length, 3);
  const tBs = res.points.map((h) => h.tB).sort((x, y) => x - y);
  assert.ok(Math.abs(tBs[0] - 0) < 1e-9);
  assert.ok(Math.abs(tBs[1] - 0.5) < 1e-9);
  assert.ok(Math.abs(tBs[2] - 1) < 1e-9);
  assertConsistent(l, c, res);
});

test('line/cubic: line missing the curve yields nothing', () => {
  const c = cubic(vec2(0, 0), vec2(0, 10), vec2(10, 10), vec2(10, 0));
  const res = intersectSegments(line(vec2(-1, 9), vec2(11, 9)), c);
  assert.equal(res.points.length, 0);
});

// --- line/arc --------------------------------------------------------------------------

const upperSemi = () => arc(vec2(0, 0), vec2(10, 0), 5, 5, 0, false, false); // center (5,0)

test('line/arc: secant line crosses the semicircle twice', () => {
  const l = line(vec2(-1, 3), vec2(11, 3));
  const res = intersectSegments(l, upperSemi());
  assert.equal(res.points.length, 2);
  const xs = res.points.map((h) => h.point.x).sort((a, b) => a - b);
  assert.ok(Math.abs(xs[0] - 1) < 1e-9 && Math.abs(xs[1] - 9) < 1e-9);
  assertConsistent(l, upperSemi(), res);
});

test('line/arc: tangent line at the top is flagged tangential', () => {
  const l = line(vec2(-1, 5), vec2(11, 5));
  const res = intersectSegments(l, upperSemi());
  assert.equal(res.points.length, 1);
  assert.ok(dist(res.points[0].point, vec2(5, 5)) < 1e-9);
  assert.equal(res.points[0].tangential, true);
});

test('line/arc: line outside the swept range yields nothing', () => {
  const l = line(vec2(-1, -3), vec2(11, -3)); // would hit the LOWER semicircle
  const res = intersectSegments(l, upperSemi());
  assert.equal(res.points.length, 0);
});

test('line/arc: elliptical arc secant (consistency-checked)', () => {
  const e = arc(vec2(0, 0), vec2(10, 0), 8, 4, 0.3, false, true);
  const l = line(vec2(0, -3), vec2(10, 2));
  const res = intersectSegments(l, e);
  assert.ok(res.points.length >= 1, `expected ≥1 hit, got ${res.points.length}`);
  assertConsistent(l, e, res);
});

// --- circular arc / circular arc -------------------------------------------------------

test('arc/arc: two overlapping circles cross where the upper arcs meet', () => {
  const a1 = arc(vec2(-5, 0), vec2(5, 0), 5, 5, 0, false, false); // center (0,0), upper
  const a2 = arc(vec2(1, 0), vec2(11, 0), 5, 5, 0, false, false); // center (6,0), upper
  const res = intersectSegments(a1, a2);
  assert.equal(res.points.length, 1); // circles meet at (3,±4); only (3,4) is on both arcs
  assert.ok(dist(res.points[0].point, vec2(3, 4)) < 1e-9);
  assert.equal(res.points[0].tangential, false);
  assertConsistent(a1, a2, res);
});

test('arc/arc: externally tangent circles are flagged tangential', () => {
  const a1 = arc(vec2(-5, 0), vec2(5, 0), 5, 5, 0, false, false); // center (0,0)
  const a2 = arc(vec2(5, 0), vec2(15, 0), 5, 5, 0, false, false); // center (10,0)
  const res = intersectSegments(a1, a2);
  assert.equal(res.points.length, 1);
  assert.ok(dist(res.points[0].point, vec2(5, 0)) < 1e-9);
  assert.equal(res.points[0].tangential, true);
});

test('arc/arc: concentric different radii yield nothing', () => {
  const a1 = arc(vec2(-5, 0), vec2(5, 0), 5, 5, 0, false, false);
  const a2 = arc(vec2(-3, 0), vec2(3, 0), 3, 3, 0, false, false);
  const res = intersectSegments(a1, a2);
  assert.equal(res.points.length, 0);
  assert.equal(res.overlaps.length, 0);
});

test('arc/arc: coincident circle pieces report the angular overlap interval', () => {
  // Same circle (center (0,0), r=5): upper semicircle vs the quarter from (0,5) to (5,0).
  const a1 = arc(vec2(-5, 0), vec2(5, 0), 5, 5, 0, false, false);
  const a2 = arc(vec2(0, 5), vec2(5, 0), 5, 5, 0, false, false);
  const res = intersectSegments(a1, a2);
  assert.equal(res.overlaps.length, 1);
  const ov = res.overlaps[0];
  assert.ok(Math.abs(ov.tA0 - 0.5) < 1e-9 && Math.abs(ov.tA1 - 1) < 1e-9);
  assertConsistent(a1, a2, res);
});

// --- general curve/curve (A2: subdivision + Newton, tangency, coincidence) -------------

const { reverseSegment, splitAt } = await import('../../src/core/segment.js');

test('quad/quad: two transversal crossings', () => {
  // y = x² (upward) and y = −x² + 2 (downward) on x ∈ [−2,2]: cross at x = ±1, y = 1.
  const up = quad(vec2(-2, 4), vec2(0, -4), vec2(2, 4));
  const down = quad(vec2(-2, -2), vec2(0, 6), vec2(2, -2));
  const res = intersectSegments(up, down);
  assert.equal(res.points.length, 2);
  const xs = res.points.map((h) => h.point.x).sort((a, b) => a - b);
  assert.ok(Math.abs(xs[0] + 1) < 1e-7 && Math.abs(xs[1] - 1) < 1e-7);
  for (const h of res.points) assert.equal(h.tangential, false);
  assertConsistent(up, down, res);
});

test('quad/quad: tangential touch is a single flagged point', () => {
  // y = x² and y = 2x² on x ∈ [−1,1]: meet only at the origin with equal (zero) slope.
  const f = quad(vec2(-1, 1), vec2(0, -1), vec2(1, 1));
  const g = quad(vec2(-1, 2), vec2(0, -2), vec2(1, 2));
  const res = intersectSegments(f, g);
  assert.equal(res.points.length, 1);
  assert.ok(dist(res.points[0].point, vec2(0, 0)) < 1e-7);
  assert.ok(Math.abs(res.points[0].tA - 0.5) < 1e-4);
  assert.equal(res.points[0].tangential, true);
});

test('cubic/cubic: transversal crossings found and consistent', () => {
  const c1 = cubic(vec2(0, 0), vec2(3, 10), vec2(7, 10), vec2(10, 0));
  const c2 = cubic(vec2(0, 8), vec2(3, -2), vec2(7, -2), vec2(10, 8));
  const res = intersectSegments(c1, c2);
  assert.equal(res.points.length, 2);
  assertConsistent(c1, c2, res);
});

test('cubic/cubic: shared endpoint reported once with snapped parameters', () => {
  const c1 = cubic(vec2(0, 0), vec2(3, 5), vec2(7, 5), vec2(10, 0));
  const c2 = cubic(vec2(10, 0), vec2(13, 5), vec2(17, 5), vec2(20, 0));
  const res = intersectSegments(c1, c2);
  assert.equal(res.points.length, 1);
  assert.equal(res.points[0].tA, 1);
  assert.equal(res.points[0].tB, 0);
});

test('identical cubics report the full overlap interval', () => {
  const c = cubic(vec2(0, 0), vec2(0, 10), vec2(10, 10), vec2(10, 0));
  const res = intersectSegments(c, c);
  assert.equal(res.overlaps.length, 1);
  const ov = res.overlaps[0];
  assert.ok(Math.abs(ov.tA0 - 0) < 1e-6 && Math.abs(ov.tA1 - 1) < 1e-6);
  assert.ok(Math.abs(ov.tB0 - 0) < 1e-6 && Math.abs(ov.tB1 - 1) < 1e-6);
});

test('cubic vs its right half: partial overlap with correct interval', () => {
  const c = cubic(vec2(0, 0), vec2(0, 10), vec2(10, 10), vec2(10, 0));
  const half = splitAt(c, 0.5)[1];
  const res = intersectSegments(c, half);
  assert.equal(res.overlaps.length, 1);
  const ov = res.overlaps[0];
  assert.ok(Math.abs(ov.tA0 - 0.5) < 1e-6 && Math.abs(ov.tA1 - 1) < 1e-6);
  assert.ok(Math.abs(ov.tB0 - 0) < 1e-6 && Math.abs(ov.tB1 - 1) < 1e-6);
  assertConsistent(c, half, res);
});

test('cubic vs its reversed half: overlap with tB running backwards', () => {
  const c = cubic(vec2(0, 0), vec2(0, 10), vec2(10, 10), vec2(10, 0));
  const half = reverseSegment(splitAt(c, 0.5)[1]);
  const res = intersectSegments(c, half);
  assert.equal(res.overlaps.length, 1);
  const ov = res.overlaps[0];
  assert.ok(Math.abs(ov.tA0 - 0.5) < 1e-6 && Math.abs(ov.tA1 - 1) < 1e-6);
  assert.ok(ov.tB0 > ov.tB1, 'tB reversed');
  assertConsistent(c, half, res);
});

test('elliptical arc vs cubic: transversal hits are consistent', () => {
  const e = arc(vec2(0, 0), vec2(10, 0), 8, 4, 0.3, false, true);
  const c = cubic(vec2(0, 6), vec2(3, -4), vec2(7, -4), vec2(10, 6));
  const res = intersectSegments(e, c);
  assert.ok(res.points.length >= 1, `expected ≥1, got ${res.points.length}`);
  assertConsistent(e, c, res);
});

test('disjoint curves yield nothing (fast bbox reject)', () => {
  const c1 = cubic(vec2(0, 0), vec2(0, 10), vec2(10, 10), vec2(10, 0));
  const c2 = cubic(vec2(20, 0), vec2(20, 10), vec2(30, 10), vec2(30, 0));
  const res = intersectSegments(c1, c2);
  assert.equal(res.points.length, 0);
  assert.equal(res.overlaps.length, 0);
});
