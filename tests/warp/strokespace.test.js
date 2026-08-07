import test from 'node:test';
import assert from 'node:assert/strict';

import { strokeSpace, fromPlane, cornerFan, SMOOTH_TURN } from '../../src/warp/strokespace.js';
import { parsePath } from '../../src/io/svg.js';
import { pathLength } from '../../src/core/sample.js';

const near = (a, b, tol, msg) =>
  assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} got ${a}, expected ${b} ±${tol}`);

// ── R1: the map itself ────────────────────────────────────────────────────────

test('a straight spine makes stroke space a rigid motion', () => {
  const space = strokeSpace(parsePath('M10 20 L110 20'));
  near(space.length, 100, 1e-9, 'length');
  // Two stroke-space points, and the same two mapped: distances must agree exactly.
  const pairs = [
    [{ u: 5, v: 3 }, { u: 40, v: -12 }],
    [{ u: 0, v: 0 }, { u: 100, v: 7 }],
  ];
  for (const [a, b] of pairs) {
    const pa = space.toPlane(a.u, a.v);
    const pb = space.toPlane(b.u, b.v);
    near(
      Math.hypot(pb.x - pa.x, pb.y - pa.y),
      Math.hypot(b.u - a.u, b.v - a.v),
      1e-9,
      'rigid motion preserves distance',
    );
  }
});

test('u is arc length, not a parameter — checked on a curve', () => {
  const space = strokeSpace(parsePath('M0 0 C30 60 90 -40 120 20'));
  near(space.length, pathLength(parsePath('M0 0 C30 60 90 -40 120 20')), 1e-6, 'total');
  // Equal steps in u are equal distances along the spine.
  let prev = space.at(0).point;
  const step = space.length / 20;
  for (let k = 1; k <= 20; k++) {
    const p = space.at(step * k).point;
    // Chord ≤ arc, and for a step this small they agree closely.
    near(Math.hypot(p.x - prev.x, p.y - prev.y), step, step * 0.02, `step ${k}`);
    prev = p;
  }
});

test('toPlane and fromPlane round-trip', () => {
  const space = strokeSpace(parsePath('M0 0 C30 60 90 -40 120 20'));
  for (const u of [3, 25, 60, 95, 120]) {
    for (const v of [-6, 0, 4]) {
      const p = space.toPlane(u, v);
      const back = fromPlane(space, p);
      near(back.u, u, 1e-5, `u round-trip at (${u},${v})`);
      near(back.v, v, 1e-5, `v round-trip at (${u},${v})`);
    }
  }
});

test('the left normal is the library convention', () => {
  const space = strokeSpace(parsePath('M0 0 L10 0'));
  const p = space.toPlane(5, 2);
  // Travelling +x, the left normal in a y-down plane is (0, +1) here by the same rule
  // the rest of the library uses: N = perp(T) = (−Ty, Tx).
  near(p.x, 5, 1e-12);
  near(p.y, 2, 1e-12);
});

// ── R2: corners ───────────────────────────────────────────────────────────────

test('a right angle is found as one corner with a quarter turn', () => {
  const space = strokeSpace(parsePath('M0 0 L50 0 L50 50'));
  assert.equal(space.corners.length, 1);
  near(space.corners[0].u, 50, 1e-9, 'corner arc length');
  near(Math.abs(space.corners[0].turn), Math.PI / 2, 1e-9, 'turn');
});

test('a smooth junction is not a corner', () => {
  const space = strokeSpace(parsePath('M0 0 L50 0 L100 0'));
  assert.equal(space.corners.length, 0, 'collinear junction turns by 0');
  const curved = strokeSpace(parsePath('M0 0 C20 0 30 0 50 0 C70 0 80 0 100 0'));
  assert.equal(curved.corners.length, 0, 'tangent-continuous junction');
});

test('the outer side of a corner fans and the inner side folds', () => {
  const space = strokeSpace(parsePath('M0 0 L50 0 L50 50'), { join: 'round' });
  const c = space.corners[0];
  // v·turn < 0 is the outer side — it gets more than the two bare endpoints.
  const outerV = c.turn > 0 ? -10 : 10;
  const innerV = -outerV;
  const outer = cornerFan(c, outerV, 'round', 4);
  const inner = cornerFan(c, innerV, 'round', 4);
  assert.ok(outer.length > 2, `outer fans (got ${outer.length} points)`);
  assert.equal(inner.length, 2, 'inner side inserts nothing — it folds');
  // Every fan point sits at radius |v| from the corner.
  for (const p of outer) {
    near(Math.hypot(p.x - c.point.x, p.y - c.point.y), Math.abs(outerV), 1e-9, 'fan radius');
  }
});

test('miter reaches the intersection, and yields to its limit', () => {
  const space = strokeSpace(parsePath('M0 0 L50 0 L50 50'));
  const c = space.corners[0];
  const v = c.turn > 0 ? -10 : 10;
  const mitered = cornerFan(c, v, 'miter', 4);
  assert.equal(mitered.length, 3, 'a, tip, b');
  // For a right angle the miter tip is at |v|·√2 from the corner.
  near(
    Math.hypot(mitered[1].x - c.point.x, mitered[1].y - c.point.y),
    Math.abs(v) * Math.SQRT2,
    1e-9,
    'miter tip',
  );
  // A limit below √2 must reject it and fall back to the bevel.
  assert.equal(cornerFan(c, v, 'miter', 1.2).length, 2, 'past the limit → bevel');
});

test('bevel is the bare chord', () => {
  const space = strokeSpace(parsePath('M0 0 L50 0 L50 50'));
  const c = space.corners[0];
  assert.equal(cornerFan(c, c.turn > 0 ? -10 : 10, 'bevel', 4).length, 2);
});

test('a cusp — a full reversal — still fans a half turn', () => {
  // Out and back along the same line: the turn is ±π.
  const space = strokeSpace(parsePath('M0 0 L50 0 L0 0'), { join: 'round' });
  assert.equal(space.corners.length, 1, 'the reversal is one corner');
  near(Math.abs(space.corners[0].turn), Math.PI, 1e-9, 'a half turn');
  const c = space.corners[0];
  const fan = cornerFan(c, c.turn > 0 ? -8 : 8, 'round', 4);
  assert.ok(fan.length > 4, 'a half turn needs several fan points');
  // The fan runs from one side to the other, so it must cross the spine's own line.
  const ys = fan.map((p) => p.y);
  assert.ok(Math.max(...ys) - Math.min(...ys) > 7, 'the fan sweeps across');
});

test('on the spine itself a corner pivots in place', () => {
  const space = strokeSpace(parsePath('M0 0 L50 0 L50 50'));
  const at0 = cornerFan(space.corners[0], 0, 'round', 4);
  assert.equal(at0.length, 1, 'v = 0 has no wedge to fill');
});

test('mapPolyline inserts the corner treatment when a span crosses one', () => {
  const space = strokeSpace(parsePath('M0 0 L50 0 L50 50'), { join: 'round' });
  const outerV = space.corners[0].turn > 0 ? -10 : 10;
  const straightAcross = space.mapPolyline([
    { u: 40, v: outerV },
    { u: 60, v: outerV },
  ]);
  assert.ok(straightAcross.length > 2, 'the crossing span picked up the fan');
  const noCrossing = space.mapPolyline([
    { u: 10, v: outerV },
    { u: 30, v: outerV },
  ]);
  assert.equal(noCrossing.length, 2, 'a span that stays in one segment gets nothing extra');
});

// ── R2: the documented fallback ───────────────────────────────────────────────

test('injectivity reports when an offset exceeds the radius of curvature', () => {
  // A circle of radius 20: curvature 1/20, so |v| ≥ 20 on the concave side folds through
  // the centre and the map stops being invertible.
  const circle = parsePath('M20 0 A20 20 0 1 1 -20 0 A20 20 0 1 1 20 0');
  const space = strokeSpace(circle);
  const safe = space.injectivity(5);
  assert.equal(safe.overRadius, false, 'v = 5 is well inside');
  near(safe.worst, 0.25, 0.02, 'v/R');
  // Test both signs — only the concave side can fold.
  const a = space.injectivity(25);
  const b = space.injectivity(-25);
  assert.ok(a.overRadius || b.overRadius, 'v = 25 exceeds R = 20 on the concave side');
  assert.ok(!(a.overRadius && b.overRadius), 'only one side folds');
});

test('a straight spine never exceeds a radius of curvature', () => {
  const space = strokeSpace(parsePath('M0 0 L100 0'));
  assert.equal(space.injectivity(1e6).overRadius, false, 'zero curvature, infinite radius');
});

test('strokeSpace rejects an empty spine and a bad join', () => {
  assert.throws(() => strokeSpace(parsePath('M0 0')), /no segments/);
  assert.throws(() => strokeSpace(parsePath('M0 0 L1 0'), { join: 'nope' }), /join must be/);
});

test('SMOOTH_TURN is a real threshold, not a stand-in for zero', () => {
  assert.ok(SMOOTH_TURN > 0 && SMOOTH_TURN < 1e-3);
});
