import { test } from 'node:test';
import assert from 'node:assert/strict';
import { supportPoint, supportPointOfPath, convexHull, convexHullPoints } from '../../src/core/hull.js';
import { parsePath } from '../../src/io/svg.js';
import { vec2 } from '../../src/core/vec2.js';
import { line, quad, cubic, arc, pointAt } from '../../src/core/segment.js';
import { pathArea } from '../../src/core/area.js';
import { validatePath } from '../../src/core/path.js';
import { containsPoint } from '../../src/core/winding.js';

const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;
const dot = (p, u) => p.x * u.x + p.y * u.y;

// Brute-force extreme by dense sampling — the oracle every exact case is checked against.
function bruteExtreme(seg, u, n = 20000) {
  let best = -Infinity;
  for (let i = 0; i <= n; i++) {
    best = Math.max(best, dot(pointAt(seg, i / n), u));
  }
  return best;
}

const DIRECTIONS = [];
for (let i = 0; i < 24; i++) {
  const a = (2 * Math.PI * i) / 24 + 0.017;
  DIRECTIONS.push(vec2(Math.cos(a), Math.sin(a)));
}

test('supportPoint is exact on every segment type', () => {
  const segs = {
    line: line(vec2(0, 0), vec2(10, 4)),
    quad: quad(vec2(0, 0), vec2(5, 9), vec2(10, 0)),
    cubic: cubic(vec2(0, 0), vec2(2, 7), vec2(8, -5), vec2(10, 2)),
    arcCircle: arc(vec2(6, 0), vec2(0, 6), 6, 6, 0, false, true),
    arcEllipse: arc(vec2(0, 0), vec2(6, 2), 4, 2.5, 0.4, true, false),
  };
  for (const [name, seg] of Object.entries(segs)) {
    for (const u of DIRECTIONS) {
      const got = supportPoint(seg, u);
      const want = bruteExtreme(seg, u);
      // The exact answer is never below the sampled one, and matches it to sampling error.
      assert.ok(got.value >= want - 1e-6, `${name}: ${got.value} < sampled ${want}`);
      assert.ok(got.value - want < 1e-4, `${name}: ${got.value} exceeds sampled ${want}`);
      assert.ok(got.t >= 0 && got.t <= 1, `${name}: t out of range`);
    }
  }
});

test('supportPoint finds an interior extreme, not just an endpoint', () => {
  // A quad arching over its chord: straight up, the extreme is the interior apex.
  const q = quad(vec2(0, 0), vec2(5, 9), vec2(10, 0));
  const hit = supportPoint(q, vec2(0, 1));
  assert.ok(hit.t > 0 && hit.t < 1, 'the apex is interior');
  assert.ok(close(hit.point.y, 4.5, 1e-9), `apex at ${hit.point.y}`);
});

test('supportPoint on an arc respects the swept range', () => {
  // A quarter arc from (6,0) to (0,6): its topmost point is the endpoint (0,6), not the
  // ellipse's overall top, because the sweep stops there.
  const a = arc(vec2(6, 0), vec2(0, 6), 6, 6, 0, false, true);
  const up = supportPoint(a, vec2(0, 1));
  assert.ok(close(up.point.y, 6, 1e-9));
  // …while up-and-right lands in the arc's interior.
  const diag = supportPoint(a, vec2(1, 1));
  assert.ok(diag.t > 0 && diag.t < 1);
  assert.ok(close(Math.hypot(diag.point.x, diag.point.y), 6, 1e-9), 'still on the circle');
});

test('supportPointOfPath picks the extreme across every segment', () => {
  const p = parsePath('M0 0 L10 0 L10 10 L0 10 Z');
  assert.ok(close(supportPointOfPath(p, vec2(1, 0)).point.x, 10));
  assert.ok(close(supportPointOfPath(p, vec2(0, -1)).point.y, 0));
  assert.equal(supportPointOfPath({ subpaths: [], fillRule: 'nonzero' }, vec2(1, 0)), null);
});

// --- convex hull ---------------------------------------------------------------------

test('the hull of a convex polygon is the polygon', () => {
  const sq = parsePath('M0 0 L10 0 L10 10 L0 10 Z');
  const pts = convexHullPoints(sq);
  assert.equal(pts.length, 4);
  const h = convexHull(sq);
  assert.deepEqual(validatePath(h), []);
  assert.ok(close(Math.abs(pathArea(h)), 100, 1e-9));
});

test('the hull drops reflex vertices', () => {
  // An L. The hull is a *pentagon*, not the enclosing square: the shape never reaches
  // (10,10), so the hull cuts straight from (10,4) to (4,10).
  const L = parsePath('M0 0 L10 0 L10 4 L4 4 L4 10 L0 10 Z');
  const h = convexHull(L);
  assert.deepEqual(convexHullPoints(L), [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 4 },
    { x: 4, y: 10 },
    { x: 0, y: 10 },
  ]);
  // 100 minus the 6×6 corner triangle the diagonal cuts off.
  assert.ok(close(Math.abs(pathArea(h)), 100 - 18, 1e-9), `hull area ${Math.abs(pathArea(h))}`);
  assert.ok(!containsPoint(h, vec2(9.5, 9.5)), 'the missing corner is outside the hull');
});

test('the hull of a circle approaches the circle, not its control points', () => {
  // The whole point of exact support points: hulling control points would bound a larger
  // shape, and an arc has no control polygon to hull at all.
  const c = parsePath('M0 5 A5 5 0 0 1 10 5 A5 5 0 0 1 0 5 Z');
  for (const tol of [1e-1, 1e-3, 1e-5]) {
    const h = convexHull(c, { tolerance: tol });
    const area = Math.abs(pathArea(h));
    assert.ok(area <= Math.PI * 25 + 1e-9, `hull ${area} exceeds the circle`);
    assert.ok(area > Math.PI * 25 - 3 * tol * 2 * Math.PI * 5 - 1e-6, `hull ${area} too loose at tol ${tol}`);
  }
  // Tighter tolerance means more hull points, never a fixed count.
  assert.ok(
    convexHullPoints(c, { tolerance: 1e-5 }).length > convexHullPoints(c, { tolerance: 1e-1 }).length,
  );
});

test('the hull contains every point of the geometry', () => {
  const shapes = [
    'M0 0 C2 12 8 -6 10 4',
    'M0 5 A5 5 0 0 1 10 5 A5 5 0 0 1 0 5 Z',
    'M0 0 Q5 9 10 0 Q5 -9 0 0 Z',
    'M0 0 L10 0 L10 4 L4 4 L4 10 L0 10 Z',
  ];
  for (const d of shapes) {
    const p = parsePath(d);
    const h = convexHull(p, { tolerance: 1e-4 });
    assert.deepEqual(validatePath(h), []);
    for (const sp of p.subpaths) {
      for (const seg of sp.segments) {
        for (let k = 0; k <= 40; k++) {
          const q = pointAt(seg, k / 40);
          // On or inside — a boundary sample may sit exactly on a hull edge.
          const inside = containsPoint(h, q) || nearHull(h, q, 1e-3);
          assert.ok(inside, `${d}: point (${q.x}, ${q.y}) escaped the hull`);
        }
      }
    }
  }
});

// Distance from a point to the hull boundary, for the on-the-edge case.
function nearHull(h, q, tol) {
  for (const seg of h.subpaths[0].segments) {
    const ax = seg.p1.x - seg.p0.x;
    const ay = seg.p1.y - seg.p0.y;
    const l2 = ax * ax + ay * ay;
    const t = l2 <= 0 ? 0 : Math.max(0, Math.min(1, ((q.x - seg.p0.x) * ax + (q.y - seg.p0.y) * ay) / l2));
    const d = Math.hypot(seg.p0.x + ax * t - q.x, seg.p0.y + ay * t - q.y);
    if (d <= tol) return true;
  }
  return false;
}

test('the hull spans multiple subpaths', () => {
  // Two 2×2 squares on a diagonal. The hull is the slanted band joining them — six
  // points, area 44 — not the 12×12 box that a per-subpath hull or a bounding box gives.
  const two = parsePath('M0 0 L2 0 L2 2 L0 2 Z M10 10 L12 10 L12 12 L10 12 Z');
  const h = convexHull(two);
  assert.equal(convexHullPoints(two).length, 6);
  assert.ok(close(Math.abs(pathArea(h)), 44, 1e-9), `hull area ${Math.abs(pathArea(h))}`);
  assert.ok(containsPoint(h, vec2(6, 6)), 'the gap between them is inside the hull');
  assert.ok(!containsPoint(h, vec2(11, 1)), 'but the far corner of the box is not');
});

test('degenerate input yields an empty hull rather than a broken path', () => {
  assert.deepEqual(convexHull({ subpaths: [], fillRule: 'nonzero' }).subpaths, []);
  assert.deepEqual(convexHull(parsePath('M3 3 L3 3')).subpaths, []);
  assert.deepEqual(convexHullPoints({ subpaths: [], fillRule: 'nonzero' }), []);
});

test('the hull is counter-clockwise', () => {
  // Positive signed area: the fitters downstream rely on the orientation.
  for (const d of ['M0 0 L10 0 L10 10 L0 10 Z', 'M0 0 L0 10 L10 10 L10 0 Z']) {
    assert.ok(pathArea(convexHull(parsePath(d))) > 0, d);
  }
});
