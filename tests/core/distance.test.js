import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vec2 } from '../../src/core/vec2.js';
import { line, quad, cubic, arc, pointAt } from '../../src/core/segment.js';
import { path } from '../../src/core/path.js';
import { parsePath } from '../../src/io/svg.js';
import { stroke } from '../../src/core/stroke.js';
import {
  segmentDistance,
  antiParallelAt,
  nearestPathToPath,
  nearestRuns,
  isIntervalWitness,
  growEquidistantRun,
  oppositePoint,
  matchedRuns,
} from '../../src/core/distance.js';

// Dense brute-force oracle over the parameter square. Coarse by design: it brackets the
// true minimum from above, so the analytic result must never exceed it (by more than the
// sampling's own resolution error).
function bruteDistance(a, b, steps = 240) {
  let best = Infinity;
  let at = 0;
  let bt = 0;
  for (let i = 0; i <= steps; i++) {
    const pa = pointAt(a, i / steps);
    for (let j = 0; j <= steps; j++) {
      const pb = pointAt(b, j / steps);
      const d = Math.hypot(pa.x - pb.x, pa.y - pb.y);
      if (d < best) {
        best = d;
        at = i / steps;
        bt = j / steps;
      }
    }
  }
  return { dist: best, tA: at, tB: bt };
}

const SEGMENTS = {
  line: line(vec2(0, 0), vec2(10, 0)),
  quad: quad(vec2(0, 0), vec2(5, 6), vec2(10, 0)),
  cubic: cubic(vec2(0, 0), vec2(3, 7), vec2(7, -7), vec2(10, 0)),
  arc: arc(vec2(0, 0), vec2(10, 0), 5, 5, 0, false, true),
};

// Translate a segment by (dx, dy) — every type, so the pair table can be built by
// offsetting one copy away from another.
function translate(seg, dx, dy) {
  const m = (p) => vec2(p.x + dx, p.y + dy);
  switch (seg.type) {
    case 'line':
      return line(m(seg.p0), m(seg.p1));
    case 'quad':
      return quad(m(seg.p0), m(seg.p1), m(seg.p2));
    case 'cubic':
      return cubic(m(seg.p0), m(seg.p1), m(seg.p2), m(seg.p3));
    default:
      return arc(m(seg.p0), m(seg.p1), seg.rx, seg.ry, seg.xAxisRotation, seg.largeArc, seg.sweep);
  }
}

test('segmentDistance: every type pair matches a dense sampling oracle', () => {
  const names = Object.keys(SEGMENTS);
  for (const na of names) {
    for (const nb of names) {
      const a = SEGMENTS[na];
      const b = translate(SEGMENTS[nb], 2, 14); // well separated: a genuine positive minimum
      const got = segmentDistance(a, b);
      const want = bruteDistance(a, b);
      assert.ok(
        got.dist <= want.dist + 1e-6,
        `${na}/${nb}: analytic ${got.dist} should not exceed sampled ${want.dist}`,
      );
      assert.ok(
        got.dist >= want.dist - 0.05,
        `${na}/${nb}: analytic ${got.dist} far below sampled ${want.dist}`,
      );
      // The reported parameters must actually realize the reported distance.
      const pa = pointAt(a, got.tA);
      const pb = pointAt(b, got.tB);
      assert.ok(Math.abs(Math.hypot(pa.x - pb.x, pa.y - pb.y) - got.dist) < 1e-12);
      assert.ok(got.tA >= 0 && got.tA <= 1 && got.tB >= 0 && got.tB <= 1);
    }
  }
});

test('segmentDistance: line/line closed forms', () => {
  // Parallel horizontal lines, vertical gap 3.
  const p = segmentDistance(line(vec2(0, 0), vec2(10, 0)), line(vec2(2, 3), vec2(8, 3)));
  assert.ok(Math.abs(p.dist - 3) < 1e-12);

  // Crossing lines → exactly zero at the crossing point.
  const x = segmentDistance(line(vec2(0, 0), vec2(10, 0)), line(vec2(5, -5), vec2(5, 5)));
  assert.ok(x.dist < 1e-12);
  assert.ok(Math.abs(x.tA - 0.5) < 1e-9);
  assert.ok(Math.abs(x.tB - 0.5) < 1e-9);

  // Collinear but disjoint → endpoint-to-endpoint.
  const c = segmentDistance(line(vec2(0, 0), vec2(4, 0)), line(vec2(7, 0), vec2(10, 0)));
  assert.ok(Math.abs(c.dist - 3) < 1e-12);
  assert.ok(Math.abs(c.tA - 1) < 1e-12);
  assert.ok(Math.abs(c.tB - 0) < 1e-12);

  // Degenerate (zero-length) segment behaves as a point.
  const d = segmentDistance(line(vec2(3, 4), vec2(3, 4)), line(vec2(0, 0), vec2(10, 0)));
  assert.ok(Math.abs(d.dist - 4) < 1e-12);
  assert.ok(Math.abs(d.tB - 0.3) < 1e-12);
});

test('segmentDistance: concentric circular arcs tie at radius difference', () => {
  // Two half-circles about the origin, radii 5 and 8: distance is exactly 3 everywhere
  // the sweeps overlap, and the representative pair must sit at the same angle.
  const inner = arc(vec2(5, 0), vec2(-5, 0), 5, 5, 0, false, true);
  const outer = arc(vec2(8, 0), vec2(-8, 0), 8, 8, 0, false, true);
  const got = segmentDistance(inner, outer);
  assert.ok(Math.abs(got.dist - 3) < 1e-9, `expected 3, got ${got.dist}`);
  const angA = Math.atan2(got.pA.y, got.pA.x);
  const angB = Math.atan2(got.pB.y, got.pB.x);
  assert.ok(Math.abs(angA - angB) < 1e-9, 'tied pair must be radially aligned');
});

test('segmentDistance: concentric arcs with disjoint sweeps fall back to endpoints', () => {
  // Upper half at r=5, lower half at r=8 — no angular overlap, so the minimum is
  // between the nearest endpoints (5,0)↔(8,0), i.e. 3 as well, but attained at a corner.
  const upper = arc(vec2(5, 0), vec2(-5, 0), 5, 5, 0, false, true);
  const lower = arc(vec2(-8, 0), vec2(8, 0), 8, 8, 0, false, true);
  const got = segmentDistance(upper, lower);
  const want = bruteDistance(upper, lower);
  assert.ok(got.dist <= want.dist + 1e-6);
});

test('segmentDistance: touching and overlapping pairs report zero', () => {
  // Endpoint touch.
  const touch = segmentDistance(line(vec2(0, 0), vec2(5, 0)), quad(vec2(5, 0), vec2(7, 3), vec2(9, 0)));
  assert.ok(touch.dist < 1e-9);

  // Coincident overlap: a representative pair inside the shared stretch.
  const ov = segmentDistance(line(vec2(0, 0), vec2(10, 0)), line(vec2(4, 0), vec2(14, 0)));
  assert.ok(ov.dist < 1e-9);
  const p = pointAt(line(vec2(0, 0), vec2(10, 0)), ov.tA);
  assert.ok(p.x >= 4 - 1e-9 && p.x <= 10 + 1e-9, 'representative pair lies in the overlap');

  // Tangential contact (circle sitting on a line) — zero, not a near-miss.
  const tangent = segmentDistance(
    line(vec2(-5, 0), vec2(5, 0)),
    arc(vec2(-3, 0), vec2(3, 0), 3, 3, 0, false, false),
  );
  assert.ok(tangent.dist < 1e-7, `tangential contact should be 0, got ${tangent.dist}`);
});

test('segmentDistance: curved pair beats its own seed grid', () => {
  // Two facing cubics whose closest approach is between sample points — the polish has
  // to do real work here, so compare against a much denser oracle.
  const a = cubic(vec2(0, 0), vec2(4, 6), vec2(8, 6), vec2(12, 0));
  const b = cubic(vec2(0, 9), vec2(4, 3.2), vec2(8, 3.2), vec2(12, 9));
  const got = segmentDistance(a, b);
  const want = bruteDistance(a, b, 600);
  assert.ok(got.dist <= want.dist + 1e-9, `${got.dist} vs ${want.dist}`);
  assert.ok(Math.abs(got.dist - want.dist) < 1e-3);
});

test('antiParallelAt: facing sides of a ribbon vs same-direction curves', () => {
  const top = line(vec2(0, 1), vec2(10, 1));
  const bottomReturn = line(vec2(10, -1), vec2(0, -1)); // traversed back, as a stroke outline does
  const bottomSame = line(vec2(0, -1), vec2(10, -1));
  assert.equal(antiParallelAt(top, bottomReturn, 0.5, 0.5), true);
  assert.equal(antiParallelAt(top, bottomSame, 0.5, 0.5), false);
  // Perpendicular is neither.
  assert.equal(antiParallelAt(top, line(vec2(5, -5), vec2(5, 5)), 0.5, 0.5), false);
});

// --- N2: path → path -------------------------------------------------------------------

// Brute-force path↔path oracle over every boundary segment pair, sampled densely.
function brutePathDistance(a, b, steps = 200) {
  let best = Infinity;
  const segsOf = (pth) => pth.subpaths.flatMap((sp) => sp.segments);
  for (const sa of segsOf(a)) {
    for (const sb of segsOf(b)) {
      for (let i = 0; i <= steps; i++) {
        const pa = pointAt(sa, i / steps);
        for (let j = 0; j <= steps; j++) {
          const pb = pointAt(sb, j / steps);
          best = Math.min(best, Math.hypot(pa.x - pb.x, pa.y - pb.y));
        }
      }
    }
  }
  return best;
}

test('nearestPathToPath: disjoint squares — gap, and the facing edges tie as an interval', () => {
  // a's right edge (x=4, y∈[0,4]) faces b's left edge (x=10, y∈[1,5]): the minimum is
  // attained on the whole y∈[1,4] overlap, so the contract calls for interval witnesses.
  const a = parsePath('M0 0 L4 0 L4 4 L0 4 Z');
  const b = parsePath('M10 1 L14 1 L14 5 L10 5 Z');
  const got = nearestPathToPath(a, b);
  assert.ok(Math.abs(got.distance - 6) < 1e-12, `expected 6, got ${got.distance}`);
  assert.ok(isIntervalWitness(got.a) && isIntervalWitness(got.b), 'tie must widen to intervals');
  assert.ok(Math.abs(got.a.point0.x - 4) < 1e-9 && Math.abs(got.a.point1.x - 4) < 1e-9);
  assert.ok(Math.abs(got.b.point0.x - 10) < 1e-9 && Math.abs(got.b.point1.x - 10) < 1e-9);
  // The run spans the y-overlap. Its ends sit at the tolerance boundary rather than
  // exactly on the corner: distance grows quadratically there, so a 1e-9 distance window
  // admits ~1e-4 of position slop. Documented behaviour, hence the loose bound.
  const ys = [got.a.point0.y, got.a.point1.y].sort((p, q) => p - q);
  assert.ok(Math.abs(ys[0] - 1) < 1e-3 && Math.abs(ys[1] - 4) < 1e-3, `run y-range ${ys}`);

  // Both ends of both intervals realize the reported distance.
  for (const [pa, pb] of [
    [got.a.point0, got.b.point0],
    [got.a.point1, got.b.point1],
  ]) {
    assert.ok(Math.abs(Math.hypot(pa.x - pb.x, pa.y - pb.y) - got.distance) < 1e-6);
  }

  // Opting out gives the plain point witness.
  const pt = nearestPathToPath(a, b, { intervals: false });
  assert.ok(!isIntervalWitness(pt.a));
  assert.ok(Math.abs(pt.distance - 6) < 1e-12);
});

test('nearestPathToPath: nested disjoint boundaries report the gap, not zero', () => {
  // Concentric circles r=3 and r=8 about (0,0): boundary distance is 5 even though one
  // region contains the other.
  const inner = parsePath('M3 0 A3 3 0 0 1 -3 0 A3 3 0 0 1 3 0 Z');
  const outer = parsePath('M8 0 A8 8 0 0 1 -8 0 A8 8 0 0 1 8 0 Z');
  const got = nearestPathToPath(inner, outer);
  assert.ok(Math.abs(got.distance - 5) < 1e-6, `expected 5, got ${got.distance}`);
});

test('nearestPathToPath: crossing and touching boundaries report zero', () => {
  const a = parsePath('M0 0 L10 0 L10 10 L0 10 Z');
  const crossing = parsePath('M5 -5 L5 15');
  assert.ok(nearestPathToPath(a, crossing).distance < 1e-9);

  const touching = parsePath('M10 5 L20 5'); // meets a's right edge at a single point
  assert.ok(nearestPathToPath(a, touching).distance < 1e-9);
});

test('nearestPathToPath: the closing chord is an ordinary segment', () => {
  // Triangle written without an explicit closing edge: the nearest feature of `b` is the
  // chord from (6,6) back to (0,0). Since F21 materializes it at parse time, it is the
  // last real segment — there is no longer a special `segIndex === segments.length`
  // address for boundary geometry that is not in the segment list.
  const tri = parsePath('M0 0 L6 0 L6 6 Z');
  const segs = tri.subpaths[0].segments;
  assert.equal(segs.length, 3, 'Z contributed a real segment');
  const probe = parsePath('M-2 4 L-1 4'); // sits left of the chord, far from the drawn edges
  const got = nearestPathToPath(probe, tri);
  assert.equal(got.b.segIndex, segs.length - 1, 'hit reported on the chord segment');
  assert.ok(got.distance <= brutePathDistance(probe, tri) + 1e-6);
});

test('nearestPathToPath: curved paths agree with dense sampling', () => {
  const cases = [
    ['M0 0 C2 6 8 6 10 0', 'M0 12 C3 7.5 7 7.5 10 12'],
    ['M0 0 Q5 -6 10 0', 'M0 4 L10 4'],
    ['M0 4 A4 4 0 0 1 8 4', 'M-3 -6 L12 -6'],
  ];
  for (const [da, db] of cases) {
    const a = parsePath(da);
    const b = parsePath(db);
    const got = nearestPathToPath(a, b);
    const want = brutePathDistance(a, b);
    assert.ok(got.distance <= want + 1e-6, `${da} vs ${db}: ${got.distance} > ${want}`);
    assert.ok(Math.abs(got.distance - want) < 1e-2, `${da} vs ${db}: ${got.distance} vs ${want}`);
  }
});

test('nearestPathToPath: multi-subpath picks the closest pair across all subpaths', () => {
  const a = parsePath('M0 0 L1 0 M0 20 L1 20');
  const b = parsePath('M0 22 L1 22 M40 40 L41 40');
  const got = nearestPathToPath(a, b);
  assert.ok(Math.abs(got.distance - 2) < 1e-12);
  assert.equal(got.a.subpathIndex, 1);
  assert.equal(got.b.subpathIndex, 0);
});

test('nearestPathToPath: empty paths return null', () => {
  assert.equal(nearestPathToPath(path([]), parsePath('M0 0 L1 1')), null);
  assert.equal(nearestPathToPath(parsePath('M0 0 L1 1'), path([])), null);
});

// --- N3: interval witnesses -------------------------------------------------------------

test('growEquidistantRun: parallel lines grow to the full overlap, crossing lines do not', () => {
  const a = line(vec2(0, 0), vec2(10, 0));
  const b = line(vec2(3, 2), vec2(7, 2)); // parallel, overlapping x∈[3,7]
  const run = growEquidistantRun(a, b, 0.5, 2);
  assert.ok(Math.abs(run.tA0 - 0.3) < 1e-3 && Math.abs(run.tA1 - 0.7) < 1e-3, JSON.stringify(run));
  assert.ok(Math.abs(run.length - 4) < 1e-2);

  // A transversal minimum broadens only quadratically: the run must stay microscopic.
  const cross = line(vec2(5, 2), vec2(5, 9));
  const pt = segmentDistance(a, cross);
  const tiny = growEquidistantRun(a, cross, pt.tA, pt.dist);
  assert.ok(tiny.length < 1e-3, `point minimum should not grow a run (got ${tiny.length})`);
});

test('nearestPathToPath: concentric arcs report an interval witness', () => {
  const inner = parsePath('M3 0 A3 3 0 0 1 -3 0');
  const outer = parsePath('M8 0 A8 8 0 0 1 -8 0');
  const got = nearestPathToPath(inner, outer);
  assert.ok(Math.abs(got.distance - 5) < 1e-6);
  assert.ok(isIntervalWitness(got.a) && isIntervalWitness(got.b));
  // Every point of the run is 5 away from the other circle's radius.
  for (const p of [got.a.point0, got.a.point1]) {
    assert.ok(Math.abs(Math.hypot(p.x, p.y) - 3) < 1e-6);
  }
});

test('nearestPathToPath: coincident overlap is a zero-distance interval', () => {
  const a = parsePath('M0 0 L10 0');
  const b = parsePath('M4 0 L14 0');
  const got = nearestPathToPath(a, b);
  assert.ok(got.distance < 1e-9);
  assert.ok(isIntervalWitness(got.a), 'a shared stretch is a positive-measure tie');
  const xs = [got.a.point0.x, got.a.point1.x].sort((p, q) => p - q);
  assert.ok(Math.abs(xs[0] - 4) < 1e-6 && Math.abs(xs[1] - 10) < 1e-6, `overlap ${xs}`);
});

test('nearestPathToPath: a genuine single-point minimum stays a point witness', () => {
  // Two circles side by side: closest approach is one point on each.
  const a = parsePath('M4 0 A4 4 0 0 1 -4 0 A4 4 0 0 1 4 0 Z');
  const b = parsePath('M24 0 A4 4 0 0 1 16 0 A4 4 0 0 1 24 0 Z');
  const got = nearestPathToPath(a, b);
  assert.ok(Math.abs(got.distance - 12) < 1e-6, `expected 12, got ${got.distance}`);
  assert.ok(!isIntervalWitness(got.a) && !isIntervalWitness(got.b));
  assert.ok(Math.abs(got.a.point.x - 4) < 1e-4 && Math.abs(got.a.point.y) < 1e-4);
});

test('nearestRuns: reports every tied run, longest first, without duplicates', () => {
  // A square inside a bigger square, sharing a center: all four edge pairs tie at 3.
  const inner = parsePath('M-2 -2 L2 -2 L2 2 L-2 2 Z');
  const outer = parsePath('M-5 -5 L5 -5 L5 5 L-5 5 Z');
  const runs = nearestRuns(inner, outer);
  assert.ok(Math.abs(runs[0].distance - 3) < 1e-9);
  assert.equal(runs.length, 4, `expected one run per edge pair, got ${runs.length}`);
  for (const r of runs) {
    assert.ok(isIntervalWitness(r.a) && isIntervalWitness(r.b));
    assert.ok(Math.abs(r.distance - 3) < 1e-9);
  }
  // Runs come back longest-first.
  assert.deepEqual(
    runs.map((r) => Math.round(Math.hypot(r.a.point1.x - r.a.point0.x, r.a.point1.y - r.a.point0.y))),
    [4, 4, 4, 4],
  );
});

test('nearestRuns: empty for an empty path, single entry for a point minimum', () => {
  assert.deepEqual(nearestRuns(path([]), parsePath('M0 0 L1 1')), []);
  const runs = nearestRuns(parsePath('M0 0 L0 1'), parsePath('M5 0 L5 1'));
  assert.ok(runs.length >= 1);
  assert.ok(Math.abs(runs[0].distance - 5) < 1e-12);
});

// --- N4: ribbon primitives (hoisted for F11) --------------------------------------------

test('oppositePoint: faces the other side of a stroked ribbon, one width away', () => {
  const centerline = parsePath('M0 0 L20 0');
  const outline = stroke(centerline, { width: 4, cap: 'butt' });
  // A location on a long side of the outline.
  const loc = { subpathIndex: 0, segIndex: 0, t: 0.5 };
  const opp = oppositePoint(outline, loc);
  assert.ok(opp !== null, 'ray should meet the far side');
  assert.ok(Math.abs(opp.distance - 4) < 1e-9, `expected width 4, got ${opp.distance}`);
  assert.equal(opp.antiparallel, true, 'the two sides of a stroke face each other');
});

test('oppositePoint: null when the ray escapes, and honours a target path', () => {
  // Open subpath with nothing across from it in either direction within maxDistance.
  const open = parsePath('M0 0 L10 0');
  assert.equal(oppositePoint(open, { subpathIndex: 0, segIndex: 0, t: 0.5 }, { maxDistance: 2 }), null);

  // Probing a different path: the facing line 5 away.
  const other = parsePath('M-5 5 L15 5');
  const hit = oppositePoint(open, { subpathIndex: 0, segIndex: 0, t: 0.5 }, { target: other });
  assert.ok(hit !== null && Math.abs(hit.distance - 5) < 1e-9);

  // Out-of-range addresses are rejected rather than throwing.
  assert.equal(oppositePoint(open, { subpathIndex: 9, segIndex: 0, t: 0 }), null);
  assert.equal(oppositePoint(open, { subpathIndex: 0, segIndex: 9, t: 0 }), null);
});

test('matchedRuns: a stroked line is one ribbon at the stroke width', () => {
  const outline = stroke(parsePath('M0 0 L40 0'), { width: 6, cap: 'butt' });
  const runs = matchedRuns(outline, outline, { distanceRange: [1, 20] });
  assert.ok(runs.length >= 1, 'the two long sides must match');
  assert.ok(Math.abs(runs[0].distance - 6) < 1e-6, `width ${runs[0].distance}`);
  assert.ok(runs[0].spread < 1e-6, 'a constant-width stroke has no spread');
  assert.ok(runs[0].length > 30, `run should cover most of the 40-long side (${runs[0].length})`);
});

test('matchedRuns: stitches across segment junctions of a curved stroke', () => {
  // Offsetting a cubic yields a fitted chain, so each side of this ribbon spans several
  // segments — the run has to walk across those junctions to cover the whole stroke.
  const outline = stroke(parsePath('M0 0 C10 20 30 -20 40 0'), { width: 5, cap: 'butt' });
  const runs = matchedRuns(outline, outline, { distanceRange: [1, 20], distanceTolerance: 0.02 });
  assert.ok(runs.length >= 1, 'the two sides of the curve must match');
  assert.ok(Math.abs(runs[0].distance - 5) < 0.02, `width ${runs[0].distance}`);
  assert.ok(runs[0].a.length > 1, `side a should span several segments (${runs[0].a.length})`);
  assert.ok(runs[0].b.length > 1, `side b should span several segments (${runs[0].b.length})`);
});

test('matchedRuns: an elbow reports each limb once, not once per side', () => {
  // Walking the outline against itself sees every ribbon from both sides; the mirror
  // sighting is the same ribbon and must not be reported twice.
  const outline = stroke(parsePath('M0 0 L30 0 L30 30'), { width: 5, cap: 'butt', join: 'round' });
  const runs = matchedRuns(outline, outline, { distanceRange: [1, 20] });
  assert.equal(runs.length, 2, `expected one run per limb, got ${runs.length}`);
  for (const r of runs) {
    assert.ok(Math.abs(r.distance - 5) < 1e-6);
    assert.ok(r.length > 25, `each limb is ~27 long (${r.length})`);
  }
});

test('matchedRuns: a tapering wedge is not reported as a constant-width ribbon', () => {
  // Sides converge from 8 apart to 1 apart — no constant-distance run survives.
  const wedge = parsePath('M0 -4 L40 -0.5 L40 0.5 L0 4 Z');
  const runs = matchedRuns(wedge, wedge, { distanceRange: [0.5, 20], distanceTolerance: 0.05 });
  for (const r of runs) {
    assert.ok(r.length < 12, `a taper must not yield a long constant run (${r.length} @ ${r.distance})`);
  }
});

test('matchedRuns: two different widths in one drawing come back separately', () => {
  const thin = stroke(parsePath('M0 0 L40 0'), { width: 2, cap: 'butt' });
  const thick = stroke(parsePath('M0 20 L40 20'), { width: 8, cap: 'butt' });
  const both = path([...thin.subpaths, ...thick.subpaths]);
  const runs = matchedRuns(both, both, { distanceRange: [1, 20] });
  const widths = runs.map((r) => Math.round(r.distance * 100) / 100).sort((x, y) => x - y);
  assert.ok(widths.includes(2), `expected a width-2 ribbon, got ${widths}`);
  assert.ok(widths.includes(8), `expected a width-8 ribbon, got ${widths}`);
});
