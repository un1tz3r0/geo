import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vec2, eq as veq, dist } from '../../src/core/vec2.js';
import {
  line,
  quad,
  cubic,
  arc,
  pointAt,
  normalAt,
  startPoint,
  endPoint,
  nearestPoint,
} from '../../src/core/segment.js';
import { offsetSegment } from '../../src/core/offset.js';

// Distance from point q to a base segment (its true perpendicular foot).
function distToSeg(seg, q) {
  return nearestPoint(seg, q).dist;
}

// Every densely sampled point of every offset piece lies at distance ≈ |d| from the
// base segment, and the pieces chain start-to-end across the whole offset.
function assertOffsetInvariant(seg, d, tolFactor = 2.5e-3) {
  const pieces = offsetSegment(seg, d);
  assert.ok(pieces.length >= 1, 'non-empty offset');

  const first = startPoint(pieces[0]);
  const last = endPoint(pieces[pieces.length - 1]);
  const n0 = normalAt(seg, 0);
  const n1 = normalAt(seg, 1);
  const p0 = pointAt(seg, 0);
  const p1 = pointAt(seg, 1);
  assert.ok(
    veq(first, vec2(p0.x + d * n0.x, p0.y + d * n0.y), 1e-6),
    'offset starts at displaced start point',
  );
  assert.ok(
    veq(last, vec2(p1.x + d * n1.x, p1.y + d * n1.y), 1e-6),
    'offset ends at displaced end point',
  );

  for (let i = 0; i < pieces.length; i++) {
    if (i > 0) {
      assert.ok(
        veq(endPoint(pieces[i - 1]), startPoint(pieces[i]), 1e-9),
        `piece ${i} chains to piece ${i - 1}`,
      );
    }
    for (let k = 0; k <= 50; k++) {
      const q = pointAt(pieces[i], k / 50);
      const err = Math.abs(distToSeg(seg, q) - Math.abs(d));
      assert.ok(err <= tolFactor, `piece ${i} sample ${k}: offset distance error ${err}`);
    }
  }
  return pieces;
}

test('offsetSegment: line is exact (single translated line)', () => {
  const seg = line(vec2(0, 0), vec2(10, 0));
  const out = offsetSegment(seg, 2);
  assert.equal(out.length, 1);
  assert.equal(out[0].type, 'line');
  // Left normal of (1,0) travel is (0,1): the offset sits at y = +2.
  assert.ok(veq(out[0].p0, vec2(0, 2), 1e-12));
  assert.ok(veq(out[0].p1, vec2(10, 2), 1e-12));
  const neg = offsetSegment(seg, -2);
  assert.ok(veq(neg[0].p0, vec2(0, -2), 1e-12));
});

test('offsetSegment: circular arc is exact (single concentric arc)', () => {
  // Semicircle above the x-axis, center (5,0), r=5, sweep=false → left normal outward.
  const seg = arc(vec2(0, 0), vec2(10, 0), 5, 5, 0, false, false);
  const out = offsetSegment(seg, 2);
  assert.equal(out.length, 1);
  assert.equal(out[0].type, 'arc');
  assert.ok(Math.abs(out[0].rx - 7) < 1e-9 && Math.abs(out[0].ry - 7) < 1e-9);
  for (let k = 0; k <= 50; k++) {
    const q = pointAt(out[0], k / 50);
    assert.ok(Math.abs(Math.hypot(q.x - 5, q.y - 0) - 7) < 1e-9, `on r=7 circle at ${k}`);
  }
  // sweep=true → left normal points inward: same d shrinks the radius.
  const ccw = arc(vec2(0, 0), vec2(10, 0), 5, 5, 0, false, true);
  const inner = offsetSegment(ccw, 2);
  assert.equal(inner.length, 1);
  assert.ok(Math.abs(inner[0].rx - 3) < 1e-9);
});

test('offsetSegment: circular arc collapsing to its center yields no segments', () => {
  const ccw = arc(vec2(0, 0), vec2(10, 0), 5, 5, 0, false, true); // inward offset side
  assert.equal(offsetSegment(ccw, 5).length, 0);
  assert.equal(offsetSegment(ccw, 6).length, 0);
});

test('offsetSegment: cubic offset stays within tolerance of true distance', () => {
  const seg = cubic(vec2(0, 0), vec2(0, 10), vec2(10, 10), vec2(10, 0));
  assertOffsetInvariant(seg, 1);
  assertOffsetInvariant(seg, -1);
});

test('offsetSegment: quad offset stays within tolerance of true distance', () => {
  const seg = quad(vec2(0, 0), vec2(2, 4), vec2(4, 0));
  assertOffsetInvariant(seg, 0.5);
  assertOffsetInvariant(seg, -0.5);
});

test('offsetSegment: elliptical arc offset stays within tolerance of true distance', () => {
  const seg = arc(vec2(0, 0), vec2(10, 0), 8, 4, 0, false, true);
  assertOffsetInvariant(seg, 0.5);
  const rotated = arc(vec2(0, 0), vec2(10, 0), 8, 4, 0.3, false, true);
  assertOffsetInvariant(rotated, 0.5);
});

test('offsetSegment: d = 0 returns the same geometry', () => {
  const seg = cubic(vec2(0, 0), vec2(0, 10), vec2(10, 10), vec2(10, 0));
  const out = offsetSegment(seg, 0);
  for (let k = 0; k <= 20; k++) {
    // The zero offset of the whole chain matches the base curve pointwise.
    let found = false;
    const q = pointAt(seg, k / 20);
    for (const piece of out) {
      if (nearestPoint(piece, q).dist < 1e-6) found = true;
    }
    assert.ok(found, `base sample ${k} lies on zero-offset result`);
  }
});

// --- offsetSubpath / offsetPath (joins + assembly) -------------------------------------

const { subpath, path } = await import('../../src/core/path.js');
const { offsetPath } = await import('../../src/core/offset.js');
const { nearestPointToPath } = await import('../../src/core/nearest.js');
const { containsPoint } = await import('../../src/core/winding.js');
const { samplePath } = await import('../../src/core/sample.js');

// CW square (up the left side first): left normals point OUTWARD, so d > 0 is an
// outward offset with a gap (join) at each corner. Closing chord (10,0)→(0,0).
// A closed subpath's segments form the whole loop (F21) — the fourth side is a real
// segment, not geometry implied by `closed: true`.
function cwSquare() {
  return path([
    subpath(
      [
        line(vec2(0, 0), vec2(0, 10)),
        line(vec2(0, 10), vec2(10, 10)),
        line(vec2(10, 10), vec2(10, 0)),
        line(vec2(10, 0), vec2(0, 0)),
      ],
      { closed: true },
    ),
  ]);
}

// Full circle of radius 5 about the origin from two sweep=true (CCW) arcs:
// left normals point INWARD, so d > 0 shrinks the circle.
function ccwCircle() {
  return path([
    subpath(
      [
        arc(vec2(-5, 0), vec2(5, 0), 5, 5, 0, false, true),
        arc(vec2(5, 0), vec2(-5, 0), 5, 5, 0, false, true),
      ],
      { closed: true },
    ),
  ]);
}

test('offsetPath: circle offsets to the exact concentric circle, no join segments', () => {
  for (const [d, r] of [
    [2, 3],
    [-2, 7],
  ]) {
    const out = offsetPath(ccwCircle(), d);
    assert.equal(out.subpaths.length, 1);
    assert.equal(out.subpaths[0].closed, true);
    assert.equal(out.subpaths[0].segments.length, 2, `d=${d}: two arcs, no joins`);
    for (const seg of out.subpaths[0].segments) {
      for (let k = 0; k <= 32; k++) {
        const q = pointAt(seg, k / 32);
        assert.ok(Math.abs(Math.hypot(q.x, q.y) - r) < 1e-9, `d=${d} radius ${r}`);
      }
    }
  }
});

test('offsetPath: square outward with round joins — 4 lines + 4 arcs at distance d', () => {
  const sq = cwSquare();
  const out = offsetPath(sq, 2, { join: 'round' });
  const segs = out.subpaths[0].segments;
  assert.equal(segs.filter((s) => s.type === 'line').length, 4);
  assert.equal(segs.filter((s) => s.type === 'arc').length, 4);
  for (const seg of segs) {
    for (let k = 0; k <= 24; k++) {
      const q = pointAt(seg, k / 24);
      const hit = nearestPointToPath(q, sq);
      assert.ok(Math.abs(hit.dist - 2) < 1e-6, `distance ${hit.dist} ≈ 2`);
    }
  }
});

test('offsetPath: square miter joins keep corner tips; bevel cuts them', () => {
  const sq = cwSquare();
  const miter = offsetPath(sq, 2, { join: 'miter', miterLimit: 4 });
  const msegs = miter.subpaths[0].segments;
  assert.equal(msegs.length, 12); // 4 sides + 2 lines per mitered corner
  assert.ok(msegs.every((s) => s.type === 'line'));
  // Right angle: ratio 1/sin(45°) = √2 < 4 → mitered; tip of corner (0,0) at (−2,−2).
  const tips = msegs.map((s) => s.p1);
  assert.ok(
    tips.some((p) => dist(p, vec2(-2, -2)) < 1e-9),
    'miter tip at (−2,−2) present',
  );
  const bevel = offsetPath(sq, 2, { join: 'bevel' });
  const bsegs = bevel.subpaths[0].segments;
  assert.equal(bsegs.length, 8); // 4 sides + 1 bevel per corner
  assert.ok(bsegs.every((s) => s.type === 'line'));
});

test('offsetPath: miterLimit exceeded falls back to bevel', () => {
  // Sharp wedge at the origin (open polyline); the gap side of the turn is d < 0.
  const wedge = path([
    subpath([line(vec2(10, 1), vec2(0, 0)), line(vec2(0, 0), vec2(10, -1))], {
      closed: false,
    }),
  ]);
  const beveled = offsetPath(wedge, -1, { join: 'miter', miterLimit: 4 });
  assert.equal(beveled.subpaths[0].segments.length, 3, 'sharp corner beveled');
  const mitered = offsetPath(wedge, -1, { join: 'miter', miterLimit: 100 });
  assert.equal(mitered.subpaths[0].segments.length, 4, 'huge limit keeps the miter');
  assert.equal(mitered.subpaths[0].closed, false);
});

test('offsetPath: open subpath stays open with displaced endpoints, no caps', () => {
  const pl = path([
    subpath([line(vec2(0, 0), vec2(10, 0)), line(vec2(10, 0), vec2(10, 10))], {
      closed: false,
    }),
  ]);
  const out = offsetPath(pl, 1, { join: 'round' });
  const sp = out.subpaths[0];
  assert.equal(sp.closed, false);
  assert.ok(veq(startPoint(sp.segments[0]), vec2(0, 1), 1e-12));
  assert.ok(veq(endPoint(sp.segments[sp.segments.length - 1]), vec2(9, 10), 1e-12));
});

test('offsetPath: offset out then back with round joins ≈ identity (square, circle)', () => {
  for (const original of [cwSquare(), ccwCircle()]) {
    const there = offsetPath(original, 2, { join: 'round' });
    const back = offsetPath(there, -2, { join: 'round' });
    for (const s of samplePath(back, { count: 64 })) {
      const hit = nearestPointToPath(s.point, original);
      assert.ok(hit.dist < 5e-3, `round-trip point within tol (got ${hit.dist})`);
    }
    for (const s of samplePath(original, { count: 64 })) {
      const hit = nearestPointToPath(s.point, back);
      assert.ok(hit.dist < 5e-3, `original covered by round-trip (got ${hit.dist})`);
    }
  }
});

test('offsetPath: concave corner connector keeps the region valid under nonzero', () => {
  // CW L-shape: outward offset (d > 0); the reflex corner at (5,5) overlaps.
  const L = path([
    subpath(
      [
        line(vec2(0, 0), vec2(0, 10)),
        line(vec2(0, 10), vec2(5, 10)),
        line(vec2(5, 10), vec2(5, 5)),
        line(vec2(5, 5), vec2(10, 5)),
        line(vec2(10, 5), vec2(10, 0)),
      ],
      { closed: true },
    ),
  ]);
  const out = offsetPath(L, 1, { join: 'round' });
  assert.equal(out.subpaths[0].closed, true);
  // Chain continuity: every segment starts where the previous one ends (incl. seam).
  const segs = out.subpaths[0].segments;
  for (let i = 0; i < segs.length; i++) {
    const prev = segs[(i + segs.length - 1) % segs.length];
    assert.ok(veq(endPoint(prev), startPoint(segs[i]), 1e-9), `chain link ${i}`);
  }
  // Every point of the original boundary lies inside the outward-offset region.
  for (const s of samplePath(L, { count: 80 })) {
    assert.ok(containsPoint(out, s.point), `boundary sample inside offset region`);
  }
});
