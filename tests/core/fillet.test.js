import { originOf, attrsOf } from '../../src/core/attributes.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vec2 } from '../../src/core/vec2.js';
import {
  line,
  quad,
  cubic,
  arc,
  pointAt,
  tangentAt,
  nearestPoint,
  startPoint,
  endPoint,
  metaOf,
} from '../../src/core/segment.js';
import { filletCorner } from '../../src/core/fillet.js';

// Every check a good fillet must satisfy, regardless of what the neighbours are:
//   * the arc starts where a was trimmed and ends where b resumes (no gaps),
//   * its centre is exactly `radius` from both original curves,
//   * the tangents match across both joints (that is what "fillet" means).
function assertWellFormed(res, a, b, radius, label, tol = 1e-7) {
  assert.equal(res.ok, true, `${label}: ${res.reason}`);
  const arcStart = startPoint(res.arc);
  const arcEnd = endPoint(res.arc);
  assert.ok(dist(endPoint(res.a), arcStart) < 1e-9, `${label}: gap before the arc`);
  assert.ok(dist(arcEnd, startPoint(res.b)) < 1e-9, `${label}: gap after the arc`);

  // Centre equidistant from both neighbours, at exactly the radius.
  assert.ok(
    Math.abs(nearestPoint(a, res.center).dist - radius) < tol,
    `${label}: centre ${nearestPoint(a, res.center).dist} from a, want ${radius}`,
  );
  assert.ok(
    Math.abs(nearestPoint(b, res.center).dist - radius) < tol,
    `${label}: centre ${nearestPoint(b, res.center).dist} from b, want ${radius}`,
  );
  // ...and exactly the radius from both ends of the arc it generated.
  assert.ok(Math.abs(dist(res.center, arcStart) - radius) < tol, `${label}: arc start radius`);
  assert.ok(Math.abs(dist(res.center, arcEnd) - radius) < tol, `${label}: arc end radius`);

  // Tangent continuity at both joints.
  const t1 = tangentAt(res.a, 1);
  const t2 = tangentAt(res.arc, 0);
  const t3 = tangentAt(res.arc, 1);
  const t4 = tangentAt(res.b, 0);
  assert.ok(1 - (t1.x * t2.x + t1.y * t2.y) < tol, `${label}: tangent break entering the arc`);
  assert.ok(1 - (t3.x * t4.x + t3.y * t4.y) < tol, `${label}: tangent break leaving the arc`);
}

function dist(p, q) {
  return Math.hypot(p.x - q.x, p.y - q.y);
}

// Build a corner from any two segment types: `b` is generated to start where `a` ends,
// leaving at `angle` from a's incoming direction.
function makeNeighbours(type, from, angle, length) {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const to = vec2(from.x + dx * length, from.y + dy * length);
  const px = -dy;
  const py = dx;
  switch (type) {
    case 'line':
      return line(from, to);
    case 'quad':
      return quad(from, vec2(from.x + dx * length * 0.5 + px, from.y + dy * length * 0.5 + py), to);
    case 'cubic':
      return cubic(
        from,
        vec2(from.x + dx * length * 0.33, from.y + dy * length * 0.33),
        vec2(from.x + dx * length * 0.66 + px * 2, from.y + dy * length * 0.66 + py * 2),
        to,
      );
    default:
      return arc(from, to, length * 0.8, length * 0.8, 0, false, true);
  }
}

const TYPES = ['line', 'quad', 'cubic', 'arc'];

test('filletCorner: right-angle line/line is exact', () => {
  // The classic case: r=2 into a 90° corner trims exactly 2 from each side.
  const a = line(vec2(0, 0), vec2(10, 0));
  const b = line(vec2(10, 0), vec2(10, 10));
  const res = filletCorner(a, b, 2);
  assertWellFormed(res, a, b, 2, 'line/line', 1e-12);
  assert.ok(dist(endPoint(res.a), vec2(8, 0)) < 1e-12, 'trim point on a');
  assert.ok(dist(startPoint(res.b), vec2(10, 2)) < 1e-12, 'trim point on b');
  assert.ok(dist(res.center, vec2(8, 2)) < 1e-12, 'centre');
  assert.equal(originOf(res.arc), 'fillet');
  assert.equal(attrsOf(res.arc).radius.value, 2);
  assert.equal(attrsOf(res.arc).radius.type, 'length', 'typed, so a transform rescales it');
});

test('filletCorner: every neighbour-type pair produces a tangent arc', () => {
  const meet = vec2(0, 0);
  for (const ta of TYPES) {
    for (const tb of TYPES) {
      // `a` arrives at the origin travelling +x; reverse a segment built outward.
      const outgoingA = makeNeighbours(ta, meet, Math.PI, 12); // points −x from origin
      const a = reverse(outgoingA);
      const b = makeNeighbours(tb, meet, Math.PI / 2, 12); // leaves +y
      const res = filletCorner(a, b, 1.5);
      assertWellFormed(res, a, b, 1.5, `${ta}/${tb}`);
    }
  }
});

// Local reverse helper (the kernel's reverseSegment, inlined to keep the table readable).
function reverse(seg) {
  switch (seg.type) {
    case 'line':
      return line(seg.p1, seg.p0);
    case 'quad':
      return quad(seg.p2, seg.p1, seg.p0);
    case 'cubic':
      return cubic(seg.p3, seg.p2, seg.p1, seg.p0);
    default:
      return arc(seg.p1, seg.p0, seg.rx, seg.ry, seg.xAxisRotation, seg.largeArc, !seg.sweep);
  }
}

test('filletCorner: the arc bends the way the corner turns', () => {
  const a = line(vec2(0, 0), vec2(10, 0));
  const left = filletCorner(a, line(vec2(10, 0), vec2(10, 10)), 2);
  const right = filletCorner(a, line(vec2(10, 0), vec2(10, -10)), 2);
  assert.equal(left.arc.sweep, true, 'a left turn sweeps positively');
  assert.equal(right.arc.sweep, false);
  assert.ok(left.center.y > 0 && right.center.y < 0, 'centre sits inside the turn');
  // Neither is ever the large arc: the sweep is π − interiorAngle < π.
  assert.equal(left.arc.largeArc, false);
  assert.equal(right.arc.largeArc, false);
});

test('filletCorner: shallow and sharp corners trim by r/tan(θ/2)', () => {
  // For straight neighbours the setback is r/tan(θ/2) with θ the interior angle, so a
  // *sharp* corner is the expensive one — the opposite of the intuition that a nearly
  // straight corner needs a long run-in.
  const setback = (res) => dist(endPoint(res.a), vec2(10, 0));

  // 170° interior (a 10° turn): barely any trim.
  const shallow = filletCorner(
    line(vec2(0, 0), vec2(10, 0)),
    line(vec2(10, 0), vec2(19.85, 1.74)),
    0.5,
  );
  assert.equal(shallow.ok, true, shallow.reason);
  assert.ok(Math.abs(setback(shallow) - 0.5 / Math.tan((170 * Math.PI) / 180 / 2)) < 1e-3);
  assert.ok(setback(shallow) < 0.1, `shallow setback ${setback(shallow)}`);

  // ~20° interior: a spike, where the same radius eats nearly 3 units of each side.
  const sharp = filletCorner(line(vec2(0, 0), vec2(10, 0)), line(vec2(10, 0), vec2(0.6, 3.4)), 0.5);
  assert.equal(sharp.ok, true, sharp.reason);
  assert.ok(setback(sharp) > 2.5, `sharp setback ${setback(sharp)}`);
});

test('filletCorner: refuses when the radius cannot fit', () => {
  // The neighbours are 10 long; a radius of 50 has nowhere to sit.
  const res = filletCorner(line(vec2(0, 0), vec2(10, 0)), line(vec2(10, 0), vec2(10, 10)), 50);
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'no-solution');
});

test('filletCorner: refuses non-corners and bad input', () => {
  const a = line(vec2(0, 0), vec2(10, 0));
  // Tangent-continuous: nothing turns, so there is nothing to round.
  assert.equal(filletCorner(a, line(vec2(10, 0), vec2(20, 0)), 2).reason, 'tangent-continuous');
  // Not adjacent.
  assert.equal(filletCorner(a, line(vec2(11, 1), vec2(20, 5)), 2).reason, 'not-adjacent');
  // Degenerate radius.
  assert.equal(filletCorner(a, line(vec2(10, 0), vec2(10, 10)), 0).reason, 'bad-radius');
  assert.equal(filletCorner(a, line(vec2(10, 0), vec2(10, 10)), -1).reason, 'bad-radius');
  assert.equal(filletCorner(a, line(vec2(10, 0), vec2(10, 10)), NaN).reason, 'bad-radius');
  // Degenerate neighbour (zero length → no tangent).
  assert.equal(
    filletCorner(a, line(vec2(10, 0), vec2(10, 0)), 2).reason,
    'degenerate-neighbour',
  );
});

test('filletCorner: circular-arc neighbours are solved exactly by the seed', () => {
  // Both offsets are exact here (concentric arc / translated line), and the
  // intersection is closed form, so the answer should be tight to machine precision
  // rather than to the offset-fit tolerance.
  // Quarter circle about the origin arriving at (0,10) heading −x, then a line heading
  // +y: a genuine right-angle corner between an arc and a line.
  const a = arc(vec2(10, 0), vec2(0, 10), 10, 10, 0, false, true);
  const b = line(vec2(0, 10), vec2(0, 30));
  const res = filletCorner(a, b, 2);
  assertWellFormed(res, a, b, 2, 'arc/line exact', 1e-9);
});

test('filletCorner: a tighter offset tolerance does not change a converged answer', () => {
  // The seed gets better with a tighter tolerance, but Newton polishes against the true
  // curves either way — so the solved tangency must agree far below both tolerances.
  const a = cubic(vec2(0, 0), vec2(6, 2), vec2(10, 6), vec2(12, 12));
  const b = cubic(vec2(12, 12), vec2(14, 6), vec2(20, 2), vec2(26, 0));
  const loose = filletCorner(a, b, 3, { tolerance: 0.5 });
  const tight = filletCorner(a, b, 3, { tolerance: 1e-6 });
  assert.equal(loose.ok, true, loose.reason);
  assert.equal(tight.ok, true, tight.reason);
  assert.ok(Math.abs(loose.ta - tight.ta) < 1e-9, `${loose.ta} vs ${tight.ta}`);
  assert.ok(dist(loose.center, tight.center) < 1e-9);
});

// --- H4: guards -------------------------------------------------------------------------

test('filletCorner: the angle gate rejects both a near-straight joint and a near-cusp', () => {
  const a = line(vec2(0, 0), vec2(10, 0));

  // 2° turn — 178° interior. Below the 5° default this is discretization noise, not a
  // corner someone asked to round.
  const shallow = filletCorner(a, line(vec2(10, 0), vec2(20, 0.35)), 0.2);
  assert.equal(shallow.ok, false);
  assert.equal(shallow.reason, 'angle-too-shallow');
  assert.ok(shallow.interiorAngle > (177 * Math.PI) / 180);

  // Lowering the gate lets the same corner through.
  assert.equal(filletCorner(a, line(vec2(10, 0), vec2(20, 0.35)), 0.2, { minAngle: 0.01 }).ok, true);

  // A 2° spike doubling back: the fillet would have to reach absurdly far along both
  // sides, so it is refused from the other end of the range.
  const spike = filletCorner(a, line(vec2(10, 0), vec2(0, 0.35)), 0.2);
  assert.equal(spike.ok, false);
  assert.equal(spike.reason, 'angle-too-sharp');
});

test('filletCorner: a radius past the local centre of curvature is refused', () => {
  // A left-turning corner at the origin whose neighbours both curve *toward* the inside
  // of the turn with radius 3 (centres at (0,3) and (−3,0)). A fillet of radius 5 would
  // put its centre beyond those centres of curvature, where the inward offset has folded
  // through itself and a "tangent" circle sits on the wrong side of the curve.
  const a = arc(vec2(-3, 3), vec2(0, 0), 3, 3, 0, false, true);
  const b = arc(vec2(0, 0), vec2(-3, 3), 3, 3, 0, false, true);
  const res = filletCorner(a, b, 5);
  assert.equal(res.ok, false);
  assert.ok(
    res.reason === 'radius-exceeds-curvature' || res.reason === 'no-solution',
    `unexpected reason ${res.reason}`,
  );
  // A radius comfortably inside the curvature limit is fine.
  assert.equal(filletCorner(a, b, 0.5).ok, true);
});

test('filletCorner: setbacks report what each neighbour gives up', () => {
  // 90° corner, r=2 → each straight neighbour loses exactly r·tan(45°) = 2.
  const res = filletCorner(line(vec2(0, 0), vec2(10, 0)), line(vec2(10, 0), vec2(10, 10)), 2);
  assert.ok(Math.abs(res.setbackA - 2) < 1e-12, `setbackA ${res.setbackA}`);
  assert.ok(Math.abs(res.setbackB - 2) < 1e-12, `setbackB ${res.setbackB}`);
  assert.ok(Math.abs(res.interiorAngle - Math.PI / 2) < 1e-12);

  // A sharper corner gives up more of each side, which is what the path-level budget
  // has to divide when both ends of one segment are being filleted.
  const sharp = filletCorner(line(vec2(0, 0), vec2(10, 0)), line(vec2(10, 0), vec2(2, 4)), 2);
  assert.ok(sharp.setbackA > res.setbackA);
});

test('filletCorner: a radius that eats a whole neighbour is refused by feature size', () => {
  // The outgoing segment is only 1 long; a radius of 3 at a 90° corner needs 3 of it.
  const res = filletCorner(line(vec2(0, 0), vec2(10, 0)), line(vec2(10, 0), vec2(10, 1)), 3);
  assert.equal(res.ok, false);
  assert.ok(
    res.reason === 'radius-exceeds-feature' || res.reason === 'no-solution',
    `unexpected reason ${res.reason}`,
  );
  // Small enough to fit inside the short neighbour: accepted.
  assert.equal(filletCorner(line(vec2(0, 0), vec2(10, 0)), line(vec2(10, 0), vec2(10, 1)), 0.4).ok, true);
});
