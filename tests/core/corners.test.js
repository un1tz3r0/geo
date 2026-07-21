import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePath } from '../../src/io/svg.js';
import { path, subpath } from '../../src/core/path.js';
import { boundarySegments } from '../../src/core/cut.js';
import { pointAt } from '../../src/core/segment.js';
import { pathCorners } from '../../src/core/corners.js';

const DEG = Math.PI / 180;

test('pathCorners: a closed square has four right-angle corners, seam included', () => {
  // Written with only three explicit edges: the fourth is the implicit closing chord, and
  // both corners it takes part in must still be reported.
  const square = parsePath('M0 0 L4 0 L4 4 L0 4 Z');
  const corners = pathCorners(square);
  assert.equal(corners.length, 4, 'one corner per junction, including the seam');
  for (const c of corners) {
    assert.ok(Math.abs(Math.abs(c.turn) - Math.PI / 2) < 1e-12, `turn ${c.turn}`);
    assert.ok(Math.abs(c.interiorAngle - Math.PI / 2) < 1e-12);
    assert.equal(c.smooth, false);
    assert.equal(c.cusp, false);
    assert.equal(c.convex, true, 'every corner of a convex polygon is convex');
  }
  // The corners sit on the square's vertices.
  const pts = corners.map((c) => `${c.point.x},${c.point.y}`).sort();
  assert.deepEqual(pts, ['0,0', '0,4', '4,0', '4,4']);
});

test('pathCorners: indices address the two segments that actually meet', () => {
  const square = parsePath('M0 0 L4 0 L4 4 L0 4 Z');
  const segs = boundarySegments(square.subpaths[0]);
  for (const c of pathCorners(square)) {
    const arrives = pointAt(segs[c.inIndex], 1);
    const leaves = pointAt(segs[c.outIndex], 0);
    assert.ok(Math.hypot(arrives.x - c.point.x, arrives.y - c.point.y) < 1e-12);
    assert.ok(Math.hypot(leaves.x - c.point.x, leaves.y - c.point.y) < 1e-12);
  }
  // The seam corner wraps: the chord (index 3) arrives, segment 0 leaves.
  const seam = pathCorners(square).find((c) => c.point.x === 0 && c.point.y === 0);
  assert.equal(seam.inIndex, 3);
  assert.equal(seam.outIndex, 0);
});

test('pathCorners: an open polyline reports only its interior corners', () => {
  const open = parsePath('M0 0 L10 0 L10 10');
  const corners = pathCorners(open);
  assert.equal(corners.length, 1, 'the two free ends are not corners');
  assert.deepEqual(corners[0].point, { x: 10, y: 0 });
  assert.equal(corners[0].convex, null, 'an open subpath has no inside to be convex to');
});

test('pathCorners: turn sign follows the direction of the bend', () => {
  // Right turn (clockwise in a y-up frame) → negative.
  const right = pathCorners(parsePath('M0 0 L10 0 L10 -10'))[0];
  assert.ok(right.turn < 0, `${right.turn}`);
  // Left turn → positive.
  const left = pathCorners(parsePath('M0 0 L10 0 L10 10'))[0];
  assert.ok(left.turn > 0, `${left.turn}`);
  // Reversing the whole path flips every turn.
  const back = pathCorners(parsePath('M10 10 L10 0 L0 0'))[0];
  assert.ok(Math.abs(back.turn + left.turn) < 1e-12);
});

test('pathCorners: reflex corners are marked non-convex', () => {
  // An arrowhead: three convex corners and one reflex notch at (5,3).
  const arrow = parsePath('M0 0 L5 3 L10 0 L5 10 Z');
  const corners = pathCorners(arrow);
  assert.equal(corners.length, 4);
  const notch = corners.find((c) => c.point.x === 5 && c.point.y === 3);
  assert.equal(notch.convex, false, 'the notch bends into the shape');
  assert.equal(corners.filter((c) => c.convex).length, 3);
});

test('pathCorners: convexity is orientation-independent', () => {
  const cw = pathCorners(parsePath('M0 0 L5 3 L10 0 L5 10 Z'));
  const ccw = pathCorners(parsePath('M5 10 L10 0 L5 3 L0 0 Z'));
  const notchOf = (cs) => cs.find((c) => c.point.x === 5 && c.point.y === 3);
  assert.equal(notchOf(cw).convex, false);
  assert.equal(notchOf(ccw).convex, false, 'drawing the same shape backwards changes nothing');
  assert.ok(notchOf(cw).turn * notchOf(ccw).turn < 0, 'though the raw turn sign does flip');
});

test('pathCorners: smooth joints and cusps are flagged', () => {
  // A line meeting a curve that leaves along the same tangent.
  const smooth = parsePath('M0 0 L10 0 C13 0 16 3 16 6');
  const joint = pathCorners(smooth)[0];
  assert.equal(joint.smooth, true, `turn ${joint.turn}`);
  assert.ok(Math.abs(joint.interiorAngle - Math.PI) < 1e-6, 'a smooth joint is a straight-through corner');

  // A spike doubling back on itself.
  const spike = parsePath('M0 0 L10 0 L0 0.0000001 Z');
  assert.ok(pathCorners(spike).some((c) => c.cusp), 'the tip is a cusp');
});

test('pathCorners: shallow corners report a near-π interior angle', () => {
  // 5° bend — the case a minimum-corner-angle gate has to reject.
  const shallow = parsePath('M0 0 L10 0 L19.96 0.872');
  const c = pathCorners(shallow)[0];
  assert.ok(Math.abs(c.turn) < 6 * DEG && Math.abs(c.turn) > 4 * DEG, `turn ${c.turn / DEG}°`);
  assert.ok(c.interiorAngle > 174 * DEG);
  assert.equal(c.smooth, false, 'not smooth at the default tolerance, just shallow');
  assert.equal(pathCorners(shallow, { smoothTolerance: 10 * DEG })[0].smooth, true);
});

test('pathCorners: degenerate inputs yield nothing', () => {
  assert.deepEqual(pathCorners(path([])), []);
  assert.deepEqual(pathCorners(path([subpath([])])), []);
  assert.deepEqual(pathCorners(parsePath('M0 0 L10 0')), [], 'a single open segment has no corner');
});

test('pathCorners: a closed single-segment loop reports its seam', () => {
  // One cubic closed back on itself: exactly one corner, where the chord rejoins.
  const loop = parsePath('M0 0 C6 8 14 8 20 0 Z');
  const corners = pathCorners(loop);
  assert.equal(corners.length, 2, 'the chord makes two junctions');
  for (const c of corners) assert.ok(Number.isFinite(c.turn));
});
