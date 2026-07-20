import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vec2, eq as veq, dist } from '../../src/core/vec2.js';
import { line, quad, cubic, arc, startPoint, endPoint } from '../../src/core/segment.js';
import {
  pointAt,
  derivativeAt,
  tangentAt,
  normalAt,
  boundingBox,
  splitAt,
  arcLength,
  arcLengthTo,
  nearestPoint,
  intersect,
} from '../../src/core/segment.js';

const L = line(vec2(0, 0), vec2(3, 4));
const Q = quad(vec2(0, 0), vec2(2, 4), vec2(4, 0));
const C = cubic(vec2(0, 0), vec2(0, 10), vec2(10, 10), vec2(10, 0));
const A = arc(vec2(0, 0), vec2(10, 0), 5, 5, 0, false, false); // semicircle r=5, above x-axis
const SEGS = { L, Q, C, A };

function polylineLength(seg, n = 4000) {
  let len = 0;
  let prev = pointAt(seg, 0);
  for (let i = 1; i <= n; i++) {
    const p = pointAt(seg, i / n);
    len += Math.hypot(p.x - prev.x, p.y - prev.y);
    prev = p;
  }
  return len;
}

function sampleNearestDist(seg, q, n = 8000) {
  let best = Infinity;
  for (let i = 0; i <= n; i++) {
    best = Math.min(best, dist(pointAt(seg, i / n), q));
  }
  return best;
}

test('pointAt hits endpoints for every segment type', () => {
  for (const [name, seg] of Object.entries(SEGS)) {
    assert.ok(veq(pointAt(seg, 0), startPoint(seg), 1e-9), `${name} start`);
    assert.ok(veq(pointAt(seg, 1), endPoint(seg), 1e-9), `${name} end`);
  }
});

test('boundingBox contains densely sampled points', () => {
  for (const [name, seg] of Object.entries(SEGS)) {
    const bb = boundingBox(seg);
    for (let i = 0; i <= 200; i++) {
      const p = pointAt(seg, i / 200);
      assert.ok(
        p.x >= bb.minX - 1e-9 && p.x <= bb.maxX + 1e-9 && p.y >= bb.minY - 1e-9 && p.y <= bb.maxY + 1e-9,
        `${name} sample ${i} inside bbox`,
      );
    }
  }
});

test('boundingBox is tight on known cases', () => {
  // symmetric cubic arch peaks at y=7.5 at t=0.5, spans x in [0,10]
  const bb = boundingBox(C);
  assert.ok(Math.abs(bb.minX - 0) < 1e-9 && Math.abs(bb.maxX - 10) < 1e-9);
  assert.ok(Math.abs(bb.minY - 0) < 1e-9 && Math.abs(bb.maxY - 7.5) < 1e-9);
  // semicircle radius 5 above the x-axis: y in [0,5], x in [0,10]
  const ba = boundingBox(A);
  assert.ok(Math.abs(ba.minX) < 1e-6 && Math.abs(ba.maxX - 10) < 1e-6);
  assert.ok(Math.abs(ba.maxY - 5) < 1e-6);
});

test('splitAt joins continuously and preserves the curve', () => {
  for (const [name, seg] of Object.entries(SEGS)) {
    const t0 = 0.3;
    const [left, right] = splitAt(seg, t0);
    const mid = pointAt(seg, t0);
    assert.ok(veq(endPoint(left), mid, 1e-7), `${name} left end == mid`);
    assert.ok(veq(startPoint(right), mid, 1e-7), `${name} right start == mid`);
    // param remapping: left[s] == seg[s*t0], right[s] == seg[t0 + s*(1-t0)]
    for (const s of [0.25, 0.5, 0.9]) {
      assert.ok(veq(pointAt(left, s), pointAt(seg, s * t0), 1e-6), `${name} left remap`);
      assert.ok(veq(pointAt(right, s), pointAt(seg, t0 + s * (1 - t0)), 1e-6), `${name} right remap`);
    }
  }
});

test('arcLength: line is exact, curves match a fine polyline', () => {
  assert.ok(Math.abs(arcLength(L) - 5) < 1e-9);
  for (const [name, seg] of Object.entries({ Q, C, A })) {
    const approx = polylineLength(seg);
    assert.ok(Math.abs(arcLength(seg) - approx) < 1e-3 * approx, `${name} length`);
  }
  // semicircle radius 5 → π·5
  assert.ok(Math.abs(arcLength(A) - Math.PI * 5) < 1e-6);
});

test('arcLengthTo is monotone and bounded by total', () => {
  for (const seg of Object.values(SEGS)) {
    const total = arcLength(seg);
    let prev = 0;
    for (let i = 1; i <= 10; i++) {
      const l = arcLengthTo(seg, i / 10);
      assert.ok(l >= prev - 1e-9, 'monotone');
      assert.ok(l <= total + 1e-9, 'bounded');
      prev = l;
    }
  }
});

test('tangent and normal are unit and orthogonal', () => {
  for (const [name, seg] of Object.entries(SEGS)) {
    for (const t of [0.2, 0.5, 0.8]) {
      const tan = tangentAt(seg, t);
      const nor = normalAt(seg, t);
      assert.ok(Math.abs(Math.hypot(tan.x, tan.y) - 1) < 1e-9, `${name} unit tangent`);
      assert.ok(Math.abs(tan.x * nor.x + tan.y * nor.y) < 1e-9, `${name} orthogonal`);
    }
  }
  // line tangent points along its direction (3,4)/5
  const tl = tangentAt(L, 0.5);
  assert.ok(veq(tl, vec2(0.6, 0.8), 1e-9));
});

test('nearestPoint: distance ≤ dense-sample minimum, point on curve', () => {
  const queries = [vec2(2, 2), vec2(-3, 5), vec2(5, -4), vec2(12, 3)];
  for (const [name, seg] of Object.entries(SEGS)) {
    for (const q of queries) {
      const np = nearestPoint(seg, q);
      const sampled = sampleNearestDist(seg, q);
      assert.ok(np.dist <= sampled + 1e-6, `${name} q=${q.x},${q.y} dist`);
      assert.ok(veq(pointAt(seg, np.t), np.point, 1e-9), `${name} point consistent`);
    }
  }
});

test('nearestPoint on a line is the closed-form projection', () => {
  const seg = line(vec2(0, 0), vec2(10, 0));
  assert.ok(veq(nearestPoint(seg, vec2(3, 5)).point, vec2(3, 0), 1e-12));
  // clamps beyond the endpoints
  assert.ok(veq(nearestPoint(seg, vec2(-4, 2)).point, vec2(0, 0), 1e-12));
  assert.ok(veq(nearestPoint(seg, vec2(14, 2)).point, vec2(10, 0), 1e-12));
});

test('intersect: two crossing lines (exact)', () => {
  const a = line(vec2(0, 0), vec2(10, 10));
  const b = line(vec2(0, 10), vec2(10, 0));
  const hits = intersect(a, b);
  assert.equal(hits.length, 1);
  assert.ok(veq(hits[0].point, vec2(5, 5), 1e-12));
});

test('intersect: parallel lines report nothing (degenerate → F6)', () => {
  const a = line(vec2(0, 0), vec2(10, 0));
  const b = line(vec2(0, 1), vec2(10, 1));
  assert.equal(intersect(a, b).length, 0);
});

test('intersect: line through a semicircle yields two points', () => {
  const chord = line(vec2(-1, 3), vec2(11, 3)); // horizontal line y=3 across r=5 arc
  const hits = intersect(chord, A);
  assert.equal(hits.length, 2);
  for (const h of hits) {
    // points lie on the circle centered (5,0) radius 5
    assert.ok(Math.abs(Math.hypot(h.point.x - 5, h.point.y - 0) - 5) < 1e-6);
    assert.ok(Math.abs(h.point.y - 3) < 1e-6);
  }
});

test('intersect: two crossing cubics', () => {
  const c1 = cubic(vec2(0, 0), vec2(3, 10), vec2(7, 10), vec2(10, 0));
  const c2 = cubic(vec2(0, 8), vec2(3, -2), vec2(7, -2), vec2(10, 8));
  const hits = intersect(c1, c2);
  assert.ok(hits.length >= 2, `expected ≥2 crossings, got ${hits.length}`);
  for (const h of hits) {
    const p1 = pointAt(c1, h.tA);
    const p2 = pointAt(c2, h.tB);
    assert.ok(dist(p1, p2) < 1e-6, 'intersection consistent on both curves');
  }
});

// --- Phase 6 kernel additions: second derivative, curvature, reversal ------------------

test('derivative2At matches central finite difference of derivativeAt (all types)', async () => {
  const { derivative2At } = await import('../../src/core/segment.js');
  const h = 1e-6;
  for (const [name, seg] of Object.entries(SEGS)) {
    for (const t of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      const d2 = derivative2At(seg, t);
      const dp = derivativeAt(seg, t + h);
      const dm = derivativeAt(seg, t - h);
      const fdx = (dp.x - dm.x) / (2 * h);
      const fdy = (dp.y - dm.y) / (2 * h);
      const scale = Math.max(1, Math.hypot(fdx, fdy));
      assert.ok(
        Math.hypot(d2.x - fdx, d2.y - fdy) / scale < 1e-4,
        `${name} d2 at t=${t}: got (${d2.x},${d2.y}), fd (${fdx},${fdy})`,
      );
    }
  }
});

test('curvatureAt: line is zero, circular arc is ±1/r by sweep direction', async () => {
  const { curvatureAt } = await import('../../src/core/segment.js');
  assert.equal(curvatureAt(L, 0.5), 0);
  // A is sweep=false (CW in the y-up sense → dtheta < 0): κ = −1/5.
  for (const t of [0.1, 0.5, 0.9]) {
    assert.ok(Math.abs(curvatureAt(A, t) - -1 / 5) < 1e-9, `sweep=false κ at t=${t}`);
  }
  const Accw = arc(vec2(0, 0), vec2(10, 0), 5, 5, 0, false, true);
  for (const t of [0.1, 0.5, 0.9]) {
    assert.ok(Math.abs(curvatureAt(Accw, t) - 1 / 5) < 1e-9, `sweep=true κ at t=${t}`);
  }
});

test('reverseSegment: pointAt(rev, t) = pointAt(seg, 1−t), type preserved (all types)', async () => {
  const { reverseSegment } = await import('../../src/core/segment.js');
  for (const [name, seg] of Object.entries(SEGS)) {
    const rev = reverseSegment(seg);
    assert.equal(rev.type, seg.type, `${name} type`);
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      assert.ok(
        veq(pointAt(rev, t), pointAt(seg, 1 - t), 1e-9),
        `${name} reversed point at t=${t}`,
      );
    }
  }
});

test('reverseSubpath: reversed order and geometry, closed flag preserved', async () => {
  const { reverseSubpath } = await import('../../src/core/path.js');
  const { subpath, subpathStart, subpathEnd } = await import('../../src/core/path.js');
  const sp = subpath(
    [line(vec2(0, 0), vec2(10, 0)), quad(vec2(10, 0), vec2(12, 5), vec2(10, 10))],
    { closed: false },
  );
  const rev = reverseSubpath(sp);
  assert.equal(rev.closed, false);
  assert.equal(rev.segments.length, 2);
  assert.ok(veq(subpathStart(rev), subpathEnd(sp), 1e-12));
  assert.ok(veq(subpathEnd(rev), subpathStart(sp), 1e-12));
  assert.equal(rev.segments[0].type, 'quad');
  const closed = subpath([line(vec2(0, 0), vec2(4, 0)), line(vec2(4, 0), vec2(4, 4))], {
    closed: true,
  });
  assert.equal(reverseSubpath(closed).closed, true);
});
