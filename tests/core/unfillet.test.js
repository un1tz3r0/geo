import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vec2 } from '../../src/core/vec2.js';
import { parsePath } from '../../src/io/svg.js';
import { cubic, quad, line, arc } from '../../src/core/segment.js';
import { path, subpath } from '../../src/core/path.js';
import { filletPath, chamferPath } from '../../src/core/corner-ops.js';
import { stroke } from '../../src/core/stroke.js';
import {
  circleOf,
  findFillets,
  rejectDegenerateRuns,
  removeTreatments,
  unfilletPath,
  unchamferPath,
  uncornerPath,
} from '../../src/core/unfillet.js';
import { samplePath } from '../../src/core/sample.js';
import { nearestPointToPath } from '../../src/core/nearest.js';
import { pathArea } from '../../src/core/area.js';
import { meetExtended } from '../../src/core/corners.js';

const SQUARE = 'M0 0 L10 0 L10 10 L0 10 Z';

test('circleOf: recognises true arcs, arc-like cubics, and nothing else', () => {
  // A true circular arc answers exactly.
  const exact = circleOf(arc(vec2(5, 0), vec2(0, 5), 5, 5, 0, false, true));
  assert.ok(Math.abs(exact.radius - 5) < 1e-12);
  assert.ok(Math.hypot(exact.center.x, exact.center.y) < 1e-12);
  assert.equal(exact.exact, true);

  // An elliptical arc is not a circle.
  assert.equal(circleOf(arc(vec2(5, 0), vec2(0, 3), 5, 3, 0, false, true)), null);

  // The standard cubic approximation of a quarter circle — how exporters write fillets.
  const k = 0.5522847498307936;
  const approx = cubic(vec2(5, 0), vec2(5, 5 * k), vec2(5 * k, 5), vec2(0, 5));
  const fitted = circleOf(approx);
  assert.ok(fitted !== null, 'an arc-like cubic must be recognised');
  assert.ok(Math.abs(fitted.radius - 5) < 0.01, `radius ${fitted.radius}`);
  assert.equal(fitted.exact, false);
  assert.ok(fitted.deviation < 0.01);

  // A cubic that is nothing like a circle.
  assert.equal(circleOf(cubic(vec2(0, 0), vec2(0, 10), vec2(10, -10), vec2(10, 0))), null);
  // Lines and collinear samples have no circle.
  assert.equal(circleOf(line(vec2(0, 0), vec2(10, 0))), null);
  assert.equal(circleOf(quad(vec2(0, 0), vec2(5, 0), vec2(10, 0))), null);
});

test('findFillets: recovers exactly the fillets that filletPath just made', () => {
  const rounded = filletPath(parsePath(SQUARE), { radius: 2 });
  const found = findFillets(rounded);
  const good = found.filter((f) => f.ok);
  assert.equal(good.length, 4, 'four corners were rounded, four must be found');
  for (const f of good) {
    assert.equal(f.kind, 'fillet');
    assert.ok(Math.abs(f.radius - 2) < 1e-9, `radius ${f.radius}`);
    assert.ok(f.tangentError < 1e-9, `tangent error ${f.tangentError}`);
    assert.ok(f.evennessError < 1e-9, `evenness error ${f.evennessError}`);
    assert.ok(Math.abs(f.cornerAngle - Math.PI / 2) < 1e-9);
    assert.equal(f.hint, 'fillet', 'our own provenance tag comes back as a hint');
  }
});

test('findFillets: works with no provenance at all (the imported-artwork case)', () => {
  // Round-trip through SVG text strips every tag, which is the realistic input.
  const rounded = parsePath(
    'M 2 0 L 8 0 A 2 2 0 0 1 10 2 L 10 8 A 2 2 0 0 1 8 10 L 2 10 A 2 2 0 0 1 0 8 L 0 2 A 2 2 0 0 1 2 0 Z',
  );
  const good = findFillets(rounded).filter((f) => f.ok);
  assert.equal(good.length, 4);
  assert.ok(good.every((f) => f.hint === undefined), 'no tags, same answer');
});

test('findFillets: an arc that is not tangent to its neighbours is rejected', () => {
  // A quarter arc dropped between two edges it meets at an angle: right shape, wrong
  // relationship.
  const p = path([
    subpath(
      [
        line(vec2(0, 0), vec2(8, 0)),
        arc(vec2(8, 0), vec2(10, 4), 2, 2, 0, false, true),
        line(vec2(10, 4), vec2(10, 10)),
        line(vec2(10, 10), vec2(0, 10)),
        line(vec2(0, 10), vec2(0, 0)), // the loop is materialized (F21)
      ],
      { closed: true },
    ),
  ]);
  const entry = findFillets(p).find((f) => f.segIndex === 1);
  assert.equal(entry.ok, false);
  assert.ok(
    entry.reason === 'tangent-break' || entry.reason === 'uneven',
    `unexpected reason ${entry.reason}`,
  );
});

test('findFillets: radius range and corner-angle gates', () => {
  const rounded = filletPath(parsePath(SQUARE), { radius: 2 });
  assert.equal(findFillets(rounded, { radiusRange: [3, 10] }).filter((f) => f.ok).length, 0);
  assert.ok(
    findFillets(rounded, { radiusRange: [3, 10] }).some((f) => f.reason === 'radius-out-of-range'),
  );
  assert.equal(findFillets(rounded, { radiusRange: [1, 3] }).filter((f) => f.ok).length, 4);

  // A fillet on a very shallow corner: real geometry, but restoring the corner would
  // barely change the shape, so it is gated out by minCornerAngle.
  const shallow = filletPath(parsePath('M0 0 L10 0 L20 1.4 L20 -5 L0 -5 Z'), {
    radius: 0.3,
    minAngle: 0.01,
  });
  const found = findFillets(shallow, { minCornerAngle: 0.3 });
  assert.ok(found.some((f) => f.reason === 'corner-too-shallow'));
});

test('findFillets: chamfers are detected as bridges between two real corners', () => {
  // Every edge of a chamfered square is an even bridge between two corners — including
  // the *original* edges, which bridge the corners the chamfers created. Locally the two
  // are the same object, so the radius range is what separates them (a chamfer is small
  // relative to what it cut). With a 1.5 chamfer on a 10 square the equivalent radii are
  // 1.5 and 7, which no amount of squinting confuses.
  const cut = chamferPath(parsePath(SQUARE), { chamfer: 1.5 });
  assert.equal(findFillets(cut).filter((f) => f.ok).length, 8, 'all eight edges qualify locally');

  const good = findFillets(cut, { radiusRange: [0, 3] }).filter((f) => f.ok);
  assert.equal(good.length, 4, 'four chamfers');
  for (const f of good) {
    assert.equal(f.kind, 'chamfer');
    assert.ok(f.evennessError < 1e-6, `setbacks should be equal, got ${f.setbacks}`);
    assert.ok(Math.abs(f.radius - 1.5) < 1e-6, `equivalent radius ${f.radius}`);
    assert.ok(Math.hypot(f.corner.x - Math.round(f.corner.x)) < 1e-6, 'corner recovered');
  }

  // An uneven chamfer is still a chamfer, but its evenness error says so.
  const uneven = parsePath('M0 0 L6 0 L10 2 L10 10 L0 10 Z');
  const entry = findFillets(uneven).find((f) => f.segIndex === 1);
  assert.equal(entry.kind, 'chamfer');
  assert.ok(entry.evennessError > 0.1, `expected uneven setbacks, got ${entry.setbacks}`);
});

test('findFillets: a near-regular octagon is genuinely ambiguous, and says so', () => {
  // Chamfering a 10 square by 3 gives edges of 4 and 4.24 — a near-regular octagon. Is it
  // a chamfered square or a crude circle? Nothing local can tell, and the equivalent
  // radii (2.83 and 3.0) are too close for a range to separate. The detector reports both
  // readings rather than picking one; deciding is the run analysis's job (H7) or the
  // caller's.
  const cut = chamferPath(parsePath(SQUARE), { chamfer: 3 });
  const good = findFillets(cut).filter((f) => f.ok);
  assert.equal(good.length, 8, 'all eight edges read as chamfers');
  const radii = [...new Set(good.map((f) => Math.round(f.radius * 100) / 100))].sort();
  assert.deepEqual(radii, [2.83, 3]);
});

test('findFillets: an ordinary edge is not a treatment', () => {
  const square = parsePath(SQUARE);
  // A square's edges are even bridges between two corners by shape, but removing one
  // would require its neighbours to meet — and in a square the two neighbours of any edge
  // are the parallel opposite pair, which never do. So the removal is refused for the
  // most concrete possible reason: there is no corner to restore.
  const found = findFillets(square, { radiusRange: [0, 2] });
  assert.equal(found.length, 4);
  assert.ok(found.every((f) => !f.ok));
  assert.ok(found.every((f) => f.reason === 'no-corner'), JSON.stringify(found.map((f) => f.reason)));

  // A triangle refuses for the same reason, from the other direction: its two remaining
  // edges already share the apex, so there is no corner *in front of* them to restore —
  // `meetExtended` only accepts a crossing past both endpoints, never one inside them.
  const tri = findFillets(parsePath('M0 0 L12 0 L6 9 Z'), { radiusRange: [0, 1] });
  assert.equal(tri.length, 3);
  assert.ok(tri.every((f) => f.reason === 'no-corner'));
});

test('findFillets: kinds filter, open subpaths, and degenerate input', () => {
  const rounded = filletPath(parsePath(SQUARE), { radius: 2 });
  assert.equal(findFillets(rounded, { kinds: ['chamfer'] }).filter((f) => f.ok).length, 0);

  // An open polyline's end segments have only one neighbour, so they are never candidates.
  const open = filletPath(parsePath('M0 0 L10 0 L10 10'), { radius: 2 });
  const found = findFillets(open);
  assert.equal(found.filter((f) => f.ok).length, 1);
  assert.equal(found.length, 1, 'only the middle segment is even considered');

  assert.deepEqual(findFillets(path([])), []);
  assert.deepEqual(findFillets(parsePath('M0 0 L10 0')), []);
});

test('findFillets: a stroke outline\'s round joins read as fillets of half the width', () => {
  // Documented behaviour: a round join *is* a fillet of radius w/2, so the detector says
  // so. Whether that is desirable is the caller's decision, which is why unfilleting is
  // opt-in per radius range.
  const outline = stroke(parsePath('M0 0 L30 0 L30 30'), { width: 6, cap: 'butt', join: 'round' });
  const good = findFillets(outline, { radiusRange: [2.5, 3.5] }).filter((f) => f.ok);
  assert.ok(good.length >= 1, 'the round join is a fillet of radius 3');
  assert.ok(good.every((f) => Math.abs(f.radius - 3) < 1e-6));
});

test('meetExtended: recovers a trimmed corner, and refuses when there was none', () => {
  const rounded = filletPath(parsePath(SQUARE), { radius: 2 });
  const segs = rounded.subpaths[0].segments;
  const meet = meetExtended(segs[0], segs[2]);
  assert.ok(meet !== null);
  assert.ok(Math.hypot(meet.point.x - 10, meet.point.y) < 1e-9, JSON.stringify(meet.point));
  assert.ok(meet.ta > 1 && meet.tb < 0, 'the crossing is past both endpoints');

  // Two parallel segments never meet.
  assert.equal(meetExtended(line(vec2(0, 0), vec2(10, 0)), line(vec2(0, 5), vec2(10, 5))), null);
  // A crossing *inside* the segments is not a recovered corner.
  assert.equal(meetExtended(line(vec2(0, 0), vec2(10, 0)), line(vec2(5, -5), vec2(5, 5))), null);
});

// --- H7: degenerate-run rejection ---------------------------------------------------------

// A circle flattened to a polygon and then rounded at every vertex — the exact hazard the
// run analysis exists for. Locally each arc is a perfect fillet.
function linearizedThenFilleted(radius, sides, filletRadius) {
  const pts = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * 2 * Math.PI;
    pts.push(`${(radius * Math.cos(a)).toFixed(6)} ${(radius * Math.sin(a)).toFixed(6)}`);
  }
  const polygon = parsePath(`M${pts.join(' L')} Z`);
  return filletPath(polygon, { radius: filletRadius, minAngle: 0.01 });
}

test('findFillets: a linearized-then-filleted circle is left alone', () => {
  const shape = linearizedThenFilleted(100, 32, 1.5);
  // Locally every one of them is a textbook fillet...
  const local = findFillets(shape, { runRejection: false });
  assert.ok(local.filter((f) => f.ok).length >= 24, 'local tests see fillets everywhere');

  // ...and the run analysis rejects the lot: slowly-varying radii, small sweeps, short
  // spans, and joints that lie on one much larger circle.
  const analysed = findFillets(shape);
  assert.equal(analysed.filter((f) => f.ok).length, 0, 'nothing survives run rejection');
  const rejects = analysed.filter((f) => f.reason === 'linearization-run');
  assert.ok(rejects.length >= 24, `expected a rejected run, got ${rejects.length}`);
  assert.ok(rejects[0].runLength >= 3);
  assert.ok(rejects[0].runFit < 100 * 0.02, `run fit ${rejects[0].runFit}`);
});

test('findFillets: a linearized-then-filleted straight run is left alone too', () => {
  // The same artifact along a line rather than a circle: the joints fit a line instead.
  const zig = parsePath('M0 0 L20 0.02 L40 0 L60 0.02 L80 0 L100 0.02 L100 -20 L0 -20 Z');
  const shape = filletPath(zig, { radius: 0.8, minAngle: 0.0005 });
  const analysed = findFillets(shape, { minCornerAngle: 0.0005 });
  const surviving = analysed.filter((f) => f.ok && f.point && Math.abs(f.center.y) < 1);
  assert.equal(surviving.length, 0, 'the near-collinear run must not be un-filleted');
});

test('findFillets: a genuinely rounded polygon survives the run analysis', () => {
  // Four corners, generous radii, long edges between them: none of the run conditions
  // hold, so nothing is rejected.
  const rounded = filletPath(parsePath(SQUARE), { radius: 2 });
  const analysed = findFillets(rounded);
  assert.equal(analysed.filter((f) => f.ok).length, 4);
  assert.ok(analysed.every((f) => f.reason !== 'linearization-run'));
});

test('findFillets: a rounded hexagon is design, a rounded 32-gon is discretization', () => {
  // The boundary case, and the reason the rule is a conjunction rather than any single
  // test: a hexagon's fillets have wide sweeps and long spans between them, so it reads
  // as design even though its vertices also lie on a circle.
  const hexagon = linearizedThenFilleted(100, 6, 12);
  assert.ok(findFillets(hexagon).filter((f) => f.ok).length >= 5, 'a rounded hexagon is design');

  const many = linearizedThenFilleted(100, 32, 1.5);
  assert.equal(findFillets(many).filter((f) => f.ok).length, 0);
});

test('rejectDegenerateRuns: each condition can be tuned, and each one alone can save a run', () => {
  const shape = linearizedThenFilleted(100, 32, 1.5);
  const raw = findFillets(shape, { runRejection: false });
  assert.ok(rejectDegenerateRuns(shape, raw).every((f) => !f.ok), 'default: rejected');

  // Requiring a longer run than exists.
  assert.ok(rejectDegenerateRuns(shape, raw, { runLength: 99 }).some((f) => f.ok));
  // Accepting only tighter sweeps than these arcs have.
  assert.ok(rejectDegenerateRuns(shape, raw, { sliverAngle: 0.001 }).some((f) => f.ok));
  // Refusing to look across the spans between them at all.
  assert.ok(rejectDegenerateRuns(shape, raw, { maxGapSegments: 0 }).some((f) => f.ok));
  // Demanding a far tighter fit to the underlying circle.
  assert.ok(rejectDegenerateRuns(shape, raw, { runFitTolerance: 1e-9 }).some((f) => f.ok));
});

test('rejectDegenerateRuns: minRadius rejects slivers outright', () => {
  const rounded = filletPath(parsePath(SQUARE), { radius: 0.05 });
  const kept = findFillets(rounded);
  assert.ok(kept.some((f) => f.ok), 'small but legitimate by default');
  const gated = findFillets(rounded, { minRadius: 0.5 });
  assert.ok(gated.every((f) => !f.ok));
  assert.ok(gated.some((f) => f.reason === 'sliver' || f.reason === 'radius-out-of-range'));
});

// --- H8: removal --------------------------------------------------------------------------

// Sampled Hausdorff-ish deviation between two paths, both directions.
function deviation(a, b) {
  let worst = 0;
  for (const [from, to] of [
    [a, b],
    [b, a],
  ]) {
    for (const s of samplePath(from, { count: 200 })) {
      worst = Math.max(worst, nearestPointToPath(s.point, to).dist);
    }
  }
  return worst;
}

test('unfilletPath: undoes filletPath exactly on a polygon', () => {
  const square = parsePath(SQUARE);
  for (const r of [0.5, 2, 4]) {
    const back = unfilletPath(filletPath(square, { radius: r }));
    assert.ok(deviation(back, square) < 1e-9, `r=${r}: deviation ${deviation(back, square)}`);
    assert.equal(back.subpaths[0].segments.length, 4);
    assert.ok(back.subpaths[0].segments.every((s) => s.type === 'line'));
  }

  // A non-rectangular polygon, including a reflex corner.
  const arrow = parsePath('M0 0 L20 6 L40 0 L20 40 Z');
  const round = filletPath(arrow, { radius: 1.5 });
  assert.ok(deviation(unfilletPath(round), arrow) < 1e-6);
});

test('unfilletPath: undoes filletPath on curved neighbours within tolerance', () => {
  const blob = parsePath('M0 0 C6 2 10 6 12 12 C14 6 20 2 26 0 Z');
  const rounded = filletPath(blob, { radius: 1.5 });
  const back = unfilletPath(rounded);
  // Curved neighbours are extended exactly, so the corner comes back where it was.
  assert.ok(deviation(back, blob) < 1e-6, `deviation ${deviation(back, blob)}`);
});

test('filletPath ∘ unfilletPath: re-rounding reproduces the rounded shape', () => {
  const rounded = filletPath(parsePath(SQUARE), { radius: 2 });
  const again = filletPath(unfilletPath(rounded), { radius: 2 });
  assert.ok(deviation(again, rounded) < 1e-9);
});

test('unfilletPath: is idempotent', () => {
  const once = unfilletPath(filletPath(parsePath(SQUARE), { radius: 2 }));
  const twice = unfilletPath(once);
  assert.ok(deviation(once, twice) < 1e-9);
  assert.equal(twice.subpaths[0].segments.length, once.subpaths[0].segments.length);
});

test('unfilletPath: leaves a linearized-then-filleted curve completely alone', () => {
  const shape = linearizedThenFilleted(100, 32, 1.5);
  const back = unfilletPath(shape);
  assert.ok(deviation(back, shape) < 1e-9, 'the artifact must survive untouched');
  assert.equal(
    back.subpaths[0].segments.length,
    shape.subpaths[0].segments.length,
    'not one segment removed',
  );
});

test('unchamferPath: undoes chamferPath when the range says which bridges are chamfers', () => {
  const square = parsePath(SQUARE);
  const cut = chamferPath(square, { chamfer: 1.5 });
  const back = unchamferPath(cut, { radiusRange: [0, 3] });
  assert.ok(deviation(back, square) < 1e-6, `deviation ${deviation(back, square)}`);
  assert.equal(back.subpaths[0].segments.length, 4);

  // Without a range the operation is ambiguous, and refuses to make something up:
  // neighbouring bridges cannot both be removed, so it stops rather than inventing.
  const blind = unchamferPath(cut);
  assert.ok(blind.subpaths[0].segments.length >= 4);
});

test('uncornerPath: removes both kinds in one pass', () => {
  // Round two corners and chamfer the other two.
  const square = parsePath(SQUARE);
  const mixed = chamferPath(filletPath(square, { radius: 2, select: (c) => c.point.x === 0 }), {
    chamfer: 1.5,
    select: (c) => c.point.x === 10,
  });
  const back = uncornerPath(mixed, { radiusRange: [0, 3] });
  assert.ok(deviation(back, square) < 1e-6, `deviation ${deviation(back, square)}`);
});

test('removeTreatments: reports what it did and why it declined', () => {
  const rounded = filletPath(parsePath(SQUARE), { radius: 2 });
  const res = removeTreatments(rounded, { kinds: ['fillet'] });
  assert.equal(res.removed.length, 4);
  for (const r of res.removed) {
    assert.ok(r.corner, 'each removal reports the corner it restored');
    assert.ok(Math.abs(r.corner.x - Math.round(r.corner.x / 10) * 10) < 1e-9);
  }
  // The full analysis is available, refusals included.
  assert.ok(res.candidates.length >= 8);
  assert.ok(res.candidates.some((c) => !c.ok));
});

test('unfilletPath: a stroke outline\'s round joins become mitered corners', () => {
  // Documented behaviour: a round join is a fillet of radius w/2, so un-filleting an
  // outline converts it to a mitered one. The area grows by the miter wedges.
  const outline = stroke(parsePath('M0 0 L30 0 L30 30'), { width: 6, cap: 'butt', join: 'round' });
  const mitered = unfilletPath(outline, { radiusRange: [2.5, 3.5] });
  assert.ok(Math.abs(pathArea(mitered)) > Math.abs(pathArea(outline)), 'a miter covers more');
  assert.ok(!mitered.subpaths[0].segments.some((s) => s.type === 'arc'), 'the join arc is gone');
});

test('unfilletPath: degenerate inputs are returned unchanged', () => {
  assert.deepEqual(unfilletPath(path([])).subpaths, []);
  const single = parsePath('M0 0 L10 0');
  assert.equal(unfilletPath(single).subpaths[0].segments.length, 1);
});
