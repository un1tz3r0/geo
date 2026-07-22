// F11 acceptance: `unstroke(stroke(p, w, cap, join))` over the full cap × join matrix.
//
// The bar is not "does the centerline look right" — it is **re-stroke and compare**: take
// the recovered centerline, width and styles, stroke them again, and rasterize both
// outlines to measure the area that disagrees. That single number exercises every stage at
// once (width, centerline, caps, joins, topology) and cannot be satisfied by a plausible
// answer that is subtly wrong.
//
// This test crosses layers on purpose — the kernel may not import the rasterizer, but a
// test may, and an area comparison is what the rasterizer is for.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePath } from '../src/io/svg.js';
import { stroke } from '../src/core/stroke.js';
import { simplify } from '../src/core/boolean.js';
import { unstroke } from '../src/core/unstroke.js';
import { pathBoundingBox } from '../src/core/path.js';
import { boundarySegments } from '../src/core/cut.js';
import { pointAt } from '../src/core/segment.js';
import { nearestPointToPath } from '../src/core/nearest.js';
import { rasterize } from '../src/raster/rasterize.js';
import { fitTransform } from '../src/raster/edges.js';

const GRID = 256;

// Fraction of the covered area where the two outlines disagree: Σ|a − b| / Σ max(a, b),
// on analytic (exact per-pixel area) coverage, both rasterized through the same transform.
function xorFraction(a, b) {
  const boxes = [pathBoundingBox(a), pathBoundingBox(b)];
  const box = {
    minX: Math.min(...boxes.map((x) => x.minX)),
    minY: Math.min(...boxes.map((x) => x.minY)),
    maxX: Math.max(...boxes.map((x) => x.maxX)),
    maxY: Math.max(...boxes.map((x) => x.maxY)),
  };
  const opts = {
    width: GRID,
    height: GRID,
    mode: 'analytic',
    flatness: 0.02,
    transform: fitTransform(box, GRID, GRID, { margin: 4 }),
  };
  const ca = rasterize(a, opts).data;
  const cb = rasterize(b, opts).data;
  let diff = 0;
  let total = 0;
  for (let i = 0; i < ca.length; i++) {
    diff += Math.abs(ca[i] - cb[i]);
    total += Math.max(ca[i], cb[i]);
  }
  return total === 0 ? 0 : diff / total;
}

// Max distance from densely sampled points of `a`'s boundary to path `b`.
function deviation(a, b) {
  let worst = 0;
  for (const sp of a.subpaths) {
    for (const seg of boundarySegments(sp)) {
      for (let i = 0; i <= 16; i++) {
        const q = nearestPointToPath(pointAt(seg, i / 16), b);
        if (q !== null) worst = Math.max(worst, q.dist);
      }
    }
  }
  return worst;
}

// name, d, closed, centerline budget — and the budget is the interesting column, because
// it says exactly where exactness stops:
//
//   1e-8   the whole ribbon is one segment pair of exact offsets (straight sides, or
//          concentric circular ones), so the midline is a construction, not a fit
//   1e-4   the ribbon spans several segment pairs: each pair is still exact, but the
//          pieces are joined where the *samples* say the junction is, half a step out
//   1e-3   the sides are fitted offsets (a cubic's offset is not a cubic), so the inverse
//          cannot be better than the forward approximation it is inverting
const SHAPES = [
  ['line', 'M0 0 L60 0', false, 1e-8],
  ['polyline', 'M0 0 L40 0 L40 30 L75 45', false, 1e-8],
  ['arc', 'M0 0 A40 40 0 0 1 60 20', false, 1e-8],
  ['cubic', 'M0 0 C20 30 60 30 80 0', false, 1e-3],
  ['line+arc', 'M0 0 L30 0 A20 20 0 0 1 50 20 L50 45', false, 1e-4],
  ['closed-triangle', 'M0 0 L60 0 L30 40 Z', true, 1e-8],
  ['closed-circle', 'M30 0 A30 30 0 0 1 -30 0 A30 30 0 0 1 30 0 Z', true, 1e-8],
  ['closed-roundrect', 'M10 0 L50 0 A10 10 0 0 1 50 20 L10 20 A10 10 0 0 1 10 0 Z', true, 1e-3],
];

const W = 7;

for (const [name, d, closed, tolerance] of SHAPES) {
  test(`round-trip: ${name} over the cap × join matrix`, () => {
    const src = parsePath(d);
    for (const cap of closed ? ['butt'] : ['butt', 'round', 'square']) {
      for (const join of ['miter', 'round', 'bevel']) {
        const where = `${name}/${cap}/${join}`;
        const outline = stroke(src, { width: W, cap, join });
        // A square cap is a butt cap on a longer centerline — the same region — so the
        // square reading has to be asked for. Everything else is read off the geometry.
        const got = unstroke(outline, {
          widthRange: [2, 20],
          caps: cap === 'square' ? 'square' : undefined,
        });

        assert.equal(got.strokes.length, 1, `${where}: ${JSON.stringify(got.reasons)}`);
        assert.equal(got.residual.subpaths.length, 0, `${where}: unexplained residual`);
        const s = got.strokes[0];

        // The square reading is recovered by walking w/2 back along the centerline, and
        // inverting arc length is iterative where inverting a straight line is not — so a
        // square cap on a curve lands within ~1e-6 rather than on the nose.
        const budget = Math.max(tolerance, cap === 'square' ? 1e-6 : 0);
        assert.ok(Math.abs(s.width - W) < budget, `${where}: width ${s.width}`);
        assert.ok(deviation(s.centerline, src) < budget, `${where}: centerline ${deviation(s.centerline, src)}`);
        assert.equal(s.closed, closed, `${where}: closed`);
        assert.equal(s.caps, closed ? null : cap, `${where}: caps ${s.caps}`);
        assert.ok(s.confidence > 0.99, `${where}: confidence ${s.confidence}`);

        // The acceptance bar: re-stroke the answer and compare the filled areas.
        const again = simplify(stroke(s.centerline, {
          width: s.width,
          cap: closed ? 'butt' : s.caps,
          join: s.joins,
          miterLimit: Math.max(s.miterLimit ?? 4, 4),
        }));
        const xor = xorFraction(simplify(outline), again);
        assert.ok(xor < 2e-3, `${where}: ${(xor * 100).toFixed(3)}% of the area disagrees`);
      }
    }
  });
}

test('round-trip: join styles are reported, not assumed', () => {
  // Only a shape with real corners can vote on a join style; a tangent-continuous path
  // has no join geometry anywhere, and this is what keeps the matrix above honest.
  const src = parsePath('M0 0 L40 0 L40 30 L75 45');
  for (const join of ['miter', 'round', 'bevel']) {
    const got = unstroke(stroke(src, { width: W, join }), { widthRange: [2, 20] });
    assert.equal(got.strokes[0].joins, join);
  }
});

test('round-trip: a stroke recovered from a *simplified* outline is the same answer', () => {
  // `stroke` emits a raw outline that self-intersects at concave corners; artwork arriving
  // from a file has been trimmed. Both must recover identically, or the module is only
  // inverting its own output.
  const src = parsePath('M0 0 L40 0 L40 30');
  const raw = stroke(src, { width: 9, join: 'miter' });
  const trimmed = simplify(raw);
  const a = unstroke(raw, { widthRange: [2, 20] }).strokes[0];
  const b = unstroke(trimmed, { widthRange: [2, 20] }).strokes[0];
  assert.ok(Math.abs(a.width - b.width) < 1e-9);
  assert.ok(deviation(a.centerline, b.centerline) < 1e-9);
  assert.equal(a.joins, b.joins);
});

test('round-trip: widths across two orders of magnitude', () => {
  const src = parsePath('M0 0 L100 0 L100 70');
  for (const w of [0.5, 2, 8, 24]) {
    const got = unstroke(stroke(src, { width: w, join: 'miter' }), { widthRange: [w / 4, w * 4] });
    assert.equal(got.strokes.length, 1, `w=${w}: ${JSON.stringify(got.reasons)}`);
    assert.ok(Math.abs(got.strokes[0].width - w) < w * 1e-6, `w=${w}: got ${got.strokes[0].width}`);
    assert.ok(deviation(got.strokes[0].centerline, src) < w * 1e-6, `w=${w}: centerline`);
  }
});

test('round-trip: a variable-width ribbon is refused, not averaged', () => {
  // A taper has no constant separation anywhere, so no ribbon survives and the region is
  // handed back whole. (Recovering w(s) would need a variable-width `stroke` to invert.)
  const wedge = parsePath('M0 -6 L60 -0.5 L60 0.5 L0 6 Z');
  const got = unstroke(wedge, { widthRange: [0.5, 20] });
  assert.equal(got.strokes.length, 0);
  assert.equal(got.residual.subpaths.length, 1);
  assert.ok(got.reasons.length > 0);
});
