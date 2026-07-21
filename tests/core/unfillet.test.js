import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vec2 } from '../../src/core/vec2.js';
import { parsePath } from '../../src/io/svg.js';
import { cubic, quad, line, arc } from '../../src/core/segment.js';
import { path, subpath } from '../../src/core/path.js';
import { filletPath, chamferPath } from '../../src/core/corner-ops.js';
import { stroke } from '../../src/core/stroke.js';
import { circleOf, findFillets } from '../../src/core/unfillet.js';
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
