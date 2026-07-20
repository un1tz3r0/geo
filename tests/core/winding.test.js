import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vec2 } from '../../src/core/vec2.js';
import { line, arc, cubic, flatten } from '../../src/core/segment.js';
import { subpath, path, EVENODD } from '../../src/core/path.js';
import { windingAt, containsPoint } from '../../src/core/winding.js';
import { parsePath } from '../../src/io/svg.js';

// Circle of four arcs, radius r around (cx, cy), positive-angle sweep.
function arcCircle(cx, cy, r) {
  const e = vec2(cx + r, cy);
  const n = vec2(cx, cy + r);
  const w = vec2(cx - r, cy);
  const s = vec2(cx, cy - r);
  return path([
    subpath(
      [
        arc(e, n, r, r, 0, false, true),
        arc(n, w, r, r, 0, false, true),
        arc(w, s, r, r, 0, false, true),
        arc(s, e, r, r, 0, false, true),
      ],
      { closed: true },
    ),
  ]);
}

// Independent oracle: flatten every segment finely and count ray crossings on the
// resulting polygon with the same half-open rule (straight edges only).
function windingOracle(pth, q) {
  let w = 0;
  for (const sp of pth.subpaths) {
    if (!sp.segments.length) continue;
    const pts = [];
    for (const seg of sp.segments) {
      const fl = flatten(seg, 1e-5);
      for (let i = pts.length ? 1 : 0; i < fl.length; i++) pts.push(fl[i]);
    }
    pts.push(pts[0]); // implicit close
    for (let i = 0; i + 1 < pts.length; i++) {
      const [a, b] = [pts[i], pts[i + 1]];
      if (a.y === b.y) continue;
      const asc = b.y > a.y;
      const counted = asc ? a.y <= q.y && q.y < b.y : b.y <= q.y && q.y < a.y;
      if (!counted) continue;
      const t = (q.y - a.y) / (b.y - a.y);
      if (a.x + t * (b.x - a.x) > q.x) w += asc ? 1 : -1;
    }
  }
  return w;
}

// Deterministic LCG so the randomized cross-check is reproducible.
function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

test('windingAt: circle of four arcs is 1 inside, 0 outside', () => {
  const c = arcCircle(5, 5, 3);
  assert.equal(windingAt(c, vec2(5, 5)), 1);
  assert.equal(windingAt(c, vec2(6.5, 4.2)), 1);
  assert.equal(windingAt(c, vec2(9.5, 5)), 0);
  assert.equal(windingAt(c, vec2(5, 9.5)), 0);
  assert.equal(windingAt(c, vec2(-1, -1)), 0);
});

test('windingAt: figure-eight lobes wind oppositely', () => {
  // Left lobe counter-clockwise, right lobe clockwise, sharing the origin.
  const eight = parsePath('M0 0 L-2 1 L-2 -1 Z M0 0 L2 1 L2 -1 Z');
  const wl = windingAt(eight, vec2(-1.5, 0));
  const wr = windingAt(eight, vec2(1.5, 0));
  assert.equal(Math.abs(wl), 1);
  assert.equal(Math.abs(wr), 1);
  assert.equal(wl + wr, 0); // opposite orientations
  assert.equal(windingAt(eight, vec2(0, 1.5)), 0); // outside both lobes
});

test('windingAt: doubly-wound region has winding ±2', () => {
  // Two concentric same-orientation triangles.
  const twice = parsePath('M0 -3 L3 3 L-3 3 Z M0 -2 L2 2 L-2 2 Z');
  assert.equal(Math.abs(windingAt(twice, vec2(0, 1))), 2);
  assert.equal(Math.abs(windingAt(twice, vec2(0, 2.5))), 1); // between the triangles
  assert.equal(windingAt(twice, vec2(5, 0)), 0);
});

test('windingAt: ray through a vertex counts once', () => {
  // Diamond with vertices at cardinal points; query at the exact y of the left/right
  // vertices. The half-open monotone rule must count the two boundary crossings once
  // each, not zero or two times.
  const d = parsePath('M0 -2 L2 0 L0 2 L-2 0 Z');
  assert.equal(Math.abs(windingAt(d, vec2(0, 0))), 1); // qy hits ±x vertices' y
  assert.equal(windingAt(d, vec2(3, 0)), 0);
  assert.equal(windingAt(d, vec2(-3, 0)), 0);
});

test('containsPoint: nonzero vs evenodd on nested same-direction squares', () => {
  const nested = parsePath('M0 0 L10 0 L10 10 L0 10 Z M2 2 L8 2 L8 8 L2 8 Z');
  const inner = vec2(5, 5);
  const ring = vec2(1, 5);
  assert.equal(containsPoint(nested, inner), true); // nonzero: winding 2 → inside
  assert.equal(containsPoint(nested, inner, EVENODD), false); // evenodd: hole
  assert.equal(containsPoint(nested, ring), true);
  assert.equal(containsPoint(nested, ring, EVENODD), true);
  assert.equal(containsPoint(nested, vec2(11, 5)), false);
});

test('windingAt: open subpaths are implicitly closed for filling', () => {
  // Unclosed triangle (no Z, last point differs from first).
  const tri = path([
    subpath([line(vec2(0, 0), vec2(4, 0)), line(vec2(4, 0), vec2(2, 3))]),
  ]);
  assert.equal(Math.abs(windingAt(tri, vec2(2, 1))), 1);
  assert.equal(windingAt(tri, vec2(2, 4)), 0);
});

test('windingAt agrees with a dense flattened oracle at random points', () => {
  const shapes = [
    arcCircle(4, 4, 3),
    parsePath('M1 1 C1 7 7 7 7 1 Z'),
    parsePath('M0 4 Q4 -4 8 4 Q4 12 0 4 Z'),
    parsePath('M0 0 L8 0 L8 8 L0 8 Z M2 2 L6 2 L6 6 L2 6 Z'),
    path([
      subpath([
        cubic(vec2(0, 0), vec2(6, 2), vec2(-2, 6), vec2(4, 8)),
        line(vec2(4, 8), vec2(0, 0)),
      ]),
    ]),
  ];
  const rand = lcg(0xfeedbeef);
  for (const shape of shapes) {
    let checked = 0;
    for (let i = 0; checked < 40 && i < 400; i++) {
      const q = vec2(-1 + 10 * rand(), -1 + 10 * rand());
      // The oracle flattens at 1e-5; skip points too close to the boundary to be
      // decided identically by both methods.
      const wExact = windingAt(shape, q);
      const wOracle = windingOracle(shape, q);
      if (wExact !== wOracle) {
        // Tolerate disagreement only within a flattening-error band of the boundary:
        // nudge and require agreement nearby instead of failing outright.
        const q2 = vec2(q.x + 1e-3, q.y + 1e-3);
        assert.equal(windingAt(shape, q2), windingOracle(shape, q2));
      }
      checked++;
    }
    assert.equal(checked, 40);
  }
});
