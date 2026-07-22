import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePath } from '../../src/io/svg.js';
import { stroke } from '../../src/core/stroke.js';
import { simplify } from '../../src/core/boolean.js';
import { path } from '../../src/core/path.js';
import { pathArea, subpathArea } from '../../src/core/area.js';
import { containsPoint } from '../../src/core/winding.js';
import { boundarySegments } from '../../src/core/cut.js';
import { nearestPointToPath } from '../../src/core/nearest.js';
import { arcCenter } from '../../src/core/arc.js';
import { pointAt, startPoint, endPoint } from '../../src/core/segment.js';
import {
  centerlinePath,
  erosionHalfWidth,
  fillRegions,
  pairWidth,
  segmentRegions,
  strokeWidthOf,
  unstroke,
} from '../../src/core/unstroke.js';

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

// ==========================================================================================
// J3 — region segmentation
// ==========================================================================================

test('fillRegions: an annulus is one region with a hole, not two regions', () => {
  const ring = stroke(parsePath('M30 0 A30 30 0 0 1 -30 0 A30 30 0 0 1 30 0 Z'), { width: 6 });
  const regions = fillRegions(ring);
  assert.equal(regions.length, 1);
  assert.equal(regions[0].subpaths.length, 2);
  // Outer boundary first, hole second, and the hole really is a hole.
  assert.ok(subpathArea(regions[0].subpaths[0]) > 0);
  assert.ok(subpathArea(regions[0].subpaths[1]) < 0);
  assert.equal(containsPoint(regions[0], { x: 0, y: 0 }), false);
  assert.equal(containsPoint(regions[0], { x: 30, y: 0 }), true);
});

test('fillRegions: disjoint shapes separate, and an island in a hole is its own region', () => {
  const two = parsePath('M0 0 L10 0 L10 10 L0 10 Z M20 0 L30 0 L30 10 L20 10 Z');
  assert.equal(fillRegions(two).length, 2);

  // Square, hole, island inside the hole → the outer ring and the island are regions.
  const nested = parsePath(
    'M0 0 L40 0 L40 40 L0 40 Z M10 10 L10 30 L30 30 L30 10 Z M15 15 L25 15 L25 25 L15 25 Z',
  );
  const regions = fillRegions(nested);
  assert.equal(regions.length, 2);
  const areas = regions.map((r) => Math.round(pathArea(r))).sort((a, b) => a - b);
  assert.deepEqual(areas, [100, 1200]); // island 10×10, ring 40² − 20²
});

test('segmentRegions: two strokes of different widths and a blob, told apart', () => {
  const thin = stroke(parsePath('M0 0 L80 0'), { width: 4, cap: 'butt' });
  const thick = stroke(parsePath('M0 30 L80 30'), { width: 10, cap: 'round' });
  const blob = parsePath('M0 60 L30 60 L30 90 L0 90 Z');
  const art = path([...thin.subpaths, ...thick.subpaths, ...blob.subpaths], { fillRule: 'nonzero' });

  const got = segmentRegions(art, { widthRange: [1, 20] });
  assert.equal(got.length, 3);
  const strokes = got.filter((r) => r.strokeLike).map((r) => r.width).sort((a, b) => a - b);
  assert.equal(strokes.length, 2);
  assert.ok(Math.abs(strokes[0] - 4) < 1e-9, `thin ${strokes[0]}`);
  assert.ok(Math.abs(strokes[1] - 10) < 1e-9, `thick ${strokes[1]}`);
  // The blob is refused, with a reason rather than a guess.
  const rejected = got.find((r) => !r.strokeLike);
  assert.ok(typeof rejected.reason === 'string' && rejected.reason.length > 0);

  // ...and the same input through the full API keeps the blob out of `strokes`.
  const un = unstroke(art, { widthRange: [1, 20] });
  assert.equal(un.strokes.length, 2);
  assert.equal(un.residual.subpaths.length, 1);
  assert.ok(Math.abs(pathArea(un.residual) - 900) < 1e-9);
});

// ==========================================================================================
// J4 — centerline reconstruction
// ==========================================================================================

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

const only = (res) => {
  assert.equal(res.strokes.length, 1, `expected one stroke, got ${res.strokes.length}: ${JSON.stringify(res.reasons)}`);
  return res.strokes[0];
};

test('J4: a stroked line gives back the line exactly — one segment, no fitting', () => {
  const src = parsePath('M10 5 L70 25');
  const got = only(unstroke(stroke(src, { width: 6, cap: 'butt' }), { widthRange: [2, 20] }));
  const segs = got.centerline.subpaths[0].segments;
  assert.equal(segs.length, 1);
  assert.equal(segs[0].type, 'line');
  // Exact means exact: the endpoints are the originals to round-off, either way round.
  const ends = [startPoint(segs[0]), endPoint(segs[0])];
  const near = (p, q) => Math.hypot(p.x - q.x, p.y - q.y) < 1e-9;
  assert.ok(
    (near(ends[0], { x: 10, y: 5 }) && near(ends[1], { x: 70, y: 25 })) ||
      (near(ends[1], { x: 10, y: 5 }) && near(ends[0], { x: 70, y: 25 })),
    `endpoints ${JSON.stringify(ends)}`,
  );
  assert.ok(Math.abs(got.width - 6) < 1e-9);
});

test('J4: a stroked circular arc gives back the arc exactly — same centre and radius', () => {
  const src = parsePath('M0 0 A40 40 0 0 1 60 20');
  const got = only(unstroke(stroke(src, { width: 6, cap: 'butt' }), { widthRange: [2, 20] }));
  const segs = got.centerline.subpaths[0].segments;
  assert.equal(segs.length, 1);
  assert.equal(segs[0].type, 'arc');
  const want = arcCenter(parsePath('M0 0 A40 40 0 0 1 60 20').subpaths[0].segments[0]);
  const have = arcCenter(segs[0]);
  assert.ok(Math.hypot(have.cx - want.cx, have.cy - want.cy) < 1e-9, 'centre');
  assert.ok(Math.abs(have.rx - 40) < 1e-9 && Math.abs(have.ry - 40) < 1e-9, `radius ${have.rx}`);
  assert.ok(deviation(got.centerline, src) < 1e-9);
});

test('J4: a stroked cubic is fitted, and the fit stays inside tolerance', () => {
  const src = parsePath('M0 0 C20 30 60 30 80 0');
  // The sides of this outline are themselves *fitted* offsets, so exactness is not on
  // offer; what is on offer is a deviation bounded by the tolerance those fits used.
  const got = only(unstroke(stroke(src, { width: 7, cap: 'butt' }), { widthRange: [2, 20] }));
  assert.ok(deviation(got.centerline, src) < 1e-3, `deviation ${deviation(got.centerline, src)}`);
  assert.ok(Math.abs(got.width - 7) < 1e-3, `width ${got.width}`);
  for (const seg of got.centerline.subpaths[0].segments) {
    assert.ok(seg.type === 'cubic' || seg.type === 'line', `unexpected ${seg.type}`);
  }
});

test('J4: a stroked polyline comes back as its exact straight pieces', () => {
  const src = parsePath('M0 0 L40 0 L40 30 L80 30');
  const got = only(unstroke(stroke(src, { width: 8, join: 'miter' }), { widthRange: [2, 20] }));
  const segs = got.centerline.subpaths[0].segments;
  assert.equal(segs.length, 3);
  assert.ok(segs.every((s) => s.type === 'line'));
  assert.ok(deviation(got.centerline, src) < 1e-9);
});

// ==========================================================================================
// J5 — caps and joins
// ==========================================================================================

test('J5: cap styles are read off the geometry', () => {
  for (const cap of ['butt', 'round']) {
    const got = only(unstroke(stroke(parsePath('M0 0 L60 0'), { width: 8, cap }), { widthRange: [2, 20] }));
    assert.equal(got.caps, cap);
    assert.ok(deviation(got.centerline, parsePath('M0 0 L60 0')) < 1e-9, cap);
  }
});

test('J5: a square cap is a butt cap on a longer centerline — the same region', () => {
  // Not a shortcoming: stroking (0,0)–(60,0) with square caps and stroking
  // (−4,0)–(64,0) with butt caps produce *identical* filled regions, so recovery reports
  // the simpler reading and `caps: 'square'` asks for the other one. Both re-stroke back
  // to the input, which is the only test that can be applied to an ambiguity.
  const outline = stroke(parsePath('M0 0 L60 0'), { width: 8, cap: 'square' });

  const asButt = only(unstroke(outline, { widthRange: [2, 20] }));
  assert.equal(asButt.caps, 'butt');
  assert.ok(deviation(asButt.centerline, parsePath('M-4 0 L64 0')) < 1e-9);
  assert.ok(asButt.deviation < 1e-9, `re-stroke deviation ${asButt.deviation}`);

  const asSquare = only(unstroke(outline, { widthRange: [2, 20], caps: 'square' }));
  assert.equal(asSquare.caps, 'square');
  assert.ok(deviation(asSquare.centerline, parsePath('M0 0 L60 0')) < 1e-9);
  assert.ok(asSquare.deviation < 1e-9, `re-stroke deviation ${asSquare.deviation}`);
});

test('J5: join styles are read off the geometry, and a miter implies its limit', () => {
  const src = parsePath('M0 0 L40 0 L40 30'); // a right angle
  for (const join of ['miter', 'round', 'bevel']) {
    const got = only(unstroke(stroke(src, { width: 8, join }), { widthRange: [2, 20] }));
    assert.equal(got.joins, join, `join ${join}`);
    assert.ok(deviation(got.centerline, src) < 1e-9, `join ${join} centerline`);
  }
  // The miter tip's distance from the corner over w/2 is SVG's miter ratio, 1/sin(θ/2).
  const miter = only(unstroke(stroke(src, { width: 8, join: 'miter' }), { widthRange: [2, 20] }));
  assert.ok(Math.abs(miter.miterLimit - 1 / Math.sin(Math.PI / 4)) < 1e-9, `ratio ${miter.miterLimit}`);
  // A sharper corner implies a bigger one: 1/sin(22.5°) for a 45° corner.
  const sharp = only(unstroke(stroke(parsePath('M0 0 L40 0 L10 30'), { width: 6, join: 'miter' }), { widthRange: [2, 20] }));
  assert.ok(Math.abs(sharp.miterLimit - 1 / Math.sin(Math.PI / 8)) < 1e-6, `sharp ${sharp.miterLimit}`);
});

test('J5: a miter past its limit was drawn as a bevel, and comes back as one', () => {
  // `stroke` itself falls back to a bevel when the miter ratio exceeds `miterLimit`, and
  // the outline it leaves is a bevel in every respect. Reporting 'miter' here would be
  // inventing an intention the geometry does not carry — this right angle needs √2 and the
  // limit is 1.2 — so the answer is 'bevel', with no implied limit to report.
  const src = parsePath('M0 0 L40 0 L40 30');
  const got = only(unstroke(stroke(src, { width: 8, join: 'miter', miterLimit: 1.2 }), { widthRange: [2, 20] }));
  assert.equal(got.joins, 'bevel');
  assert.equal(got.miterLimit, null);
  assert.ok(deviation(got.centerline, src) < 1e-9);
  // ...and a limit that admits the miter puts it back, along with the ratio it needed.
  const kept = only(unstroke(stroke(src, { width: 8, join: 'miter', miterLimit: 4 }), { widthRange: [2, 20] }));
  assert.equal(kept.joins, 'miter');
  assert.ok(Math.abs(kept.miterLimit - Math.SQRT2) < 1e-9, `implied limit ${kept.miterLimit}`);
});

// ==========================================================================================
// J6 — topology
// ==========================================================================================

test('J6: open strokes come back open, closed strokes come back closed', () => {
  const open = only(unstroke(stroke(parsePath('M0 0 L60 0'), { width: 8 }), { widthRange: [2, 20] }));
  assert.equal(open.closed, false);
  assert.equal(open.centerline.subpaths[0].closed, false);
  assert.equal(open.caps, 'butt');

  const closed = only(unstroke(stroke(parsePath('M0 0 L60 0 L30 40 Z'), { width: 8 }), { widthRange: [2, 20] }));
  assert.equal(closed.closed, true);
  assert.equal(closed.centerline.subpaths[0].closed, true);
  assert.equal(closed.caps, null); // a closed stroke has no caps to report
  assert.ok(deviation(closed.centerline, parsePath('M0 0 L60 0 L30 40 Z')) < 1e-9);
});

test('J6: a self-overlapping stroke is refused, not guessed at', () => {
  // An X drawn as one stroke: `simplify` merges the two bars into a single region whose
  // ribbons meet in the middle with no cap and no join. There is no honest answer.
  const x = simplify(stroke(parsePath('M0 0 L40 40 M40 0 L0 40'), { width: 8 }));
  const got = unstroke(x, { widthRange: [2, 20] });
  assert.equal(got.strokes.length, 0);
  assert.ok(got.reasons.some((r) => r.reason === 'unrecoverable-overlap'), JSON.stringify(got.reasons));
  assert.ok(got.residual.subpaths.length > 0, 'the region is handed back untouched');
});

test('J6: a disc has no centerline to recover', () => {
  // Its width estimate is perfectly good (see the J2 test above) — every facing pair is
  // 40 apart. What it lacks is a centerline: every midpoint is the same point.
  const disc = parsePath('M20 0 A20 20 0 0 1 -20 0 A20 20 0 0 1 20 0 Z');
  const got = unstroke(disc, { widthRange: [1, 60] });
  assert.equal(got.strokes.length, 0);
  assert.equal(got.residual.subpaths.length, 1);
});

// ==========================================================================================
// J7 — API
// ==========================================================================================

test('unstroke: validation and no mutation', () => {
  assert.throws(() => unstroke(null), TypeError);
  assert.throws(() => unstroke({}), TypeError);
  assert.throws(() => unstroke(parsePath('M0 0 L1 0'), { caps: 'flat' }), TypeError);
  assert.throws(() => unstroke(parsePath('M0 0 L1 0'), { joins: 'sharp' }), TypeError);

  const outline = stroke(parsePath('M0 0 L60 0'), { width: 8 });
  const before = JSON.stringify(outline);
  unstroke(outline, { widthRange: [2, 20] });
  assert.equal(JSON.stringify(outline), before, 'input must not be mutated');
});

test('unstroke: an empty path is an empty answer, not an error', () => {
  const got = unstroke({ subpaths: [], fillRule: 'nonzero' });
  assert.deepEqual(got.strokes, []);
  assert.equal(got.residual.subpaths.length, 0);
});

test('centerlinePath: the geometry without the report', () => {
  const thin = stroke(parsePath('M0 0 L80 0'), { width: 4 });
  const thick = stroke(parsePath('M0 30 L80 30'), { width: 10 });
  const art = path([...thin.subpaths, ...thick.subpaths], { fillRule: 'nonzero' });
  const centers = centerlinePath(art, { widthRange: [1, 20] });
  assert.equal(centers.subpaths.length, 2);
  assert.ok(deviation(centers, parsePath('M0 0 L80 0 M0 30 L80 30')) < 1e-9);
});
