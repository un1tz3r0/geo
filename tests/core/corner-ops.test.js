import { originOf, attrsOf } from '../../src/core/attributes.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePath } from '../../src/io/svg.js';
import { path } from '../../src/core/path.js';
import { pointAt, arcLength, metaOf, startPoint, endPoint } from '../../src/core/segment.js';
import { pathArea } from '../../src/core/area.js';
import { containsPoint } from '../../src/core/winding.js';
import { pathSelfIntersects } from '../../src/core/cut.js';
import { pathCorners } from '../../src/core/corners.js';
import {
  filletPath,
  chamferPath,
  planFillets,
  planChamfers,
  chamferCorner,
} from '../../src/core/corner-ops.js';

const SQUARE = 'M0 0 L10 0 L10 10 L0 10 Z';

// Every segment must start where the previous one ended.
function assertContiguous(pth, label) {
  for (const sp of pth.subpaths) {
    for (let i = 1; i < sp.segments.length; i++) {
      const a = endPoint(sp.segments[i - 1]);
      const b = startPoint(sp.segments[i]);
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-9, `${label}: gap at segment ${i}`);
    }
    if (sp.closed && sp.segments.length) {
      const a = endPoint(sp.segments[sp.segments.length - 1]);
      const b = startPoint(sp.segments[0]);
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-9, `${label}: closed loop does not meet`);
    }
  }
}

test('filletPath: a rounded square has the exact area a rounded square should', () => {
  const r = 2;
  const rounded = filletPath(parsePath(SQUARE), { radius: r });
  assertContiguous(rounded, 'rounded square');
  // Four corners rounded: the shape loses (4 − π)r² relative to the square.
  const want = 100 - (4 - Math.PI) * r * r;
  assert.ok(Math.abs(Math.abs(pathArea(rounded)) - want) < 1e-9, `${pathArea(rounded)} vs ${want}`);
  // Eight segments: four trimmed edges and four arcs.
  assert.equal(rounded.subpaths[0].segments.length, 8);
  assert.equal(rounded.subpaths[0].segments.filter((s) => s.type === 'arc').length, 4);
  assert.equal(rounded.subpaths[0].closed, true);
  // The corner points are gone, the interior is not.
  assert.ok(!containsPoint(rounded, { x: 0.1, y: 0.1 }), 'the corner was cut away');
  assert.ok(containsPoint(rounded, { x: 5, y: 5 }));
});

test('filletPath: every emitted arc is marked and carries its radius', () => {
  const rounded = filletPath(parsePath(SQUARE), { radius: 1.5 });
  for (const seg of rounded.subpaths[0].segments) {
    if (seg.type !== 'arc') continue;
    assert.equal(originOf(seg), 'fillet');
    assert.equal(attrsOf(seg).radius.value, 1.5);
  }
});

test('filletPath: the seam corner of a closed subpath is treated like any other', () => {
  // The square above is written with three explicit edges — the corner at (0,0) is the
  // seam, and it must be rounded too. All four arcs are congruent, so their total arc
  // length is exactly 2πr.
  const rounded = filletPath(parsePath(SQUARE), { radius: 2 });
  const arcs = rounded.subpaths[0].segments.filter((s) => s.type === 'arc');
  const total = arcs.reduce((sum, s) => sum + arcLength(s), 0);
  assert.ok(Math.abs(total - 2 * Math.PI * 2) < 1e-9, `total arc length ${total}`);
});

test('filletPath: radius may be a function, and null skips the corner', () => {
  // Round only the two corners on the left edge, by their y coordinate.
  const rounded = filletPath(parsePath(SQUARE), {
    radius: (c) => (c.point.x === 0 ? 3 : null),
  });
  assert.equal(rounded.subpaths[0].segments.filter((s) => s.type === 'arc').length, 2);

  // `select` does the same job as a predicate.
  const selected = filletPath(parsePath(SQUARE), {
    radius: 3,
    select: (c) => c.point.x === 0,
  });
  assert.equal(selected.subpaths[0].segments.filter((s) => s.type === 'arc').length, 2);
});

test('filletPath: an open polyline keeps its free ends', () => {
  const open = parsePath('M0 0 L10 0 L10 10');
  const rounded = filletPath(open, { radius: 2 });
  assertContiguous(rounded, 'open');
  assert.equal(rounded.subpaths[0].closed, false);
  assert.deepEqual(startPoint(rounded.subpaths[0].segments[0]), { x: 0, y: 0 });
  const segs = rounded.subpaths[0].segments;
  assert.deepEqual(endPoint(segs[segs.length - 1]), { x: 10, y: 10 });
  assert.equal(segs.filter((s) => s.type === 'arc').length, 1);
});

test('filletPath: the shared budget clamps two corners competing for one segment', () => {
  // A 5-long segment between two right angles: r=3 fits at either corner on its own, but
  // the two together want 6 of the 5 available.
  const zigzag = parsePath('M0 0 L10 0 L10 5 L20 5');
  const plans = planFillets(zigzag, { radius: 3 });
  const applied = plans.filter((p) => p.ok);
  assert.equal(applied.length, 2, 'both corners still get rounded, just smaller');
  for (const p of applied) {
    assert.equal(p.clamped, true, 'clamping is reported');
    assert.ok(p.spec < 3, `radius should shrink, got ${p.spec}`);
  }
  assert.ok(applied[0].setbackB + applied[1].setbackA <= 5, 'the shared segment survives');
  assertContiguous(filletPath(zigzag, { radius: 3 }), 'clamped zigzag');
});

test('filletPath: overlap policy — skip and error', () => {
  const zigzag = parsePath('M0 0 L10 0 L10 5 L20 5');
  const skipped = planFillets(zigzag, { radius: 3, overlap: 'skip' });
  assert.equal(skipped.filter((p) => p.ok).length, 0);
  assert.ok(skipped.every((p) => p.reason === 'budget-shared'));
  assert.equal(filletPath(zigzag, { radius: 3, overlap: 'skip' }).subpaths[0].segments.length, 3);
  // A corner that cannot fit *at all* keeps its own reason under 'skip' — only the
  // sum-overflow case is `budget-shared`.
  const tight = planFillets(parsePath('M0 0 L10 0 L10 2 L20 2'), { radius: 3, overlap: 'skip' });
  assert.ok(tight.every((p) => p.reason === 'no-solution'));
  // Under 'clamp' the same corners are shrunk until they do fit.
  const clamped = planFillets(parsePath('M0 0 L10 0 L10 2 L20 2'), { radius: 3 });
  assert.ok(clamped.every((p) => p.ok && p.spec < 1), JSON.stringify(clamped.map((p) => p.spec)));

  assert.throws(() => filletPath(zigzag, { radius: 3, overlap: 'error' }), RangeError);
  assert.throws(() => filletPath(zigzag, { radius: 1, overlap: 'sideways' }), TypeError);
});

test('planFillets: refusals keep their names', () => {
  // A 2° corner is below the default minimum angle.
  const shallow = planFillets(parsePath('M0 0 L10 0 L20 0.35'), { radius: 0.2 });
  assert.equal(shallow[0].reason, 'angle-too-shallow');

  // Unselected corners say so rather than silently vanishing.
  const unselected = planFillets(parsePath(SQUARE), { radius: 1, select: () => false });
  assert.equal(unselected.length, 4);
  assert.ok(unselected.every((p) => p.reason === 'not-selected'));

  // A radius far too big for the shape: under the default clamp policy it is shrunk
  // until it fits rather than refused, which is the whole point of clamping.
  const huge = planFillets(parsePath(SQUARE), { radius: 40 });
  assert.ok(huge.every((p) => p.ok && p.spec < 5 && p.clamped), JSON.stringify(huge.map((p) => p.spec)));
  // Told not to clamp, the same corners are refused with their own reason.
  assert.ok(planFillets(parsePath(SQUARE), { radius: 40, overlap: 'skip' }).every((p) => !p.ok));
});

test('filletPath: verification drops corners that would fold the path over itself', () => {
  // A thin sliver: aggressive rounding here can push the trimmed edges through each
  // other. Whatever survives, the result must not self-intersect when the input did not.
  const sliver = parsePath('M0 0 L20 0 L20 0.6 L0 0.6 Z');
  assert.equal(pathSelfIntersects(sliver), false);
  const rounded = filletPath(sliver, { radius: 0.9, overlap: 'clamp' });
  assert.equal(pathSelfIntersects(rounded), false, 'result must stay simple');
  assertContiguous(rounded, 'sliver');

  // 'never' skips the probe entirely — the escape hatch when the caller knows better.
  assert.doesNotThrow(() => filletPath(sliver, { radius: 0.9, verify: 'never' }));
  assert.throws(() => filletPath(sliver, { radius: 0.9, verify: 'maybe' }), TypeError);
});

// --- chamfer ------------------------------------------------------------------------------

test('chamferCorner: distance, distances and radius specs', () => {
  const a = parsePath('M0 0 L10 0').subpaths[0].segments[0];
  const b = parsePath('M10 0 L10 10').subpaths[0].segments[0];

  const equal = chamferCorner(a, b, { distance: 2 });
  assert.equal(equal.ok, true, equal.reason);
  assert.ok(Math.hypot(startPoint(equal.line).x - 8, startPoint(equal.line).y) < 1e-9);
  assert.ok(Math.hypot(endPoint(equal.line).x - 10, endPoint(equal.line).y - 2) < 1e-9);
  assert.equal(originOf(equal.line), 'chamfer');

  // Setbacks are arc lengths, resolved by the kernel's iterative inverse — exact to its
  // convergence tolerance rather than bit-exact.
  const uneven = chamferCorner(a, b, { distances: [4, 1] });
  assert.ok(Math.hypot(startPoint(uneven.line).x - 6, startPoint(uneven.line).y) < 1e-9);
  assert.ok(Math.hypot(endPoint(uneven.line).x - 10, endPoint(uneven.line).y - 1) < 1e-9);

  // Equivalent-fillet chamfer: cuts exactly where the r=2 fillet's arc would have.
  const byRadius = chamferCorner(a, b, { radius: 2 });
  assert.ok(Math.hypot(startPoint(byRadius.line).x - 8, startPoint(byRadius.line).y) < 1e-9);
  assert.ok(Math.hypot(endPoint(byRadius.line).x - 10, endPoint(byRadius.line).y - 2) < 1e-9);

  // Bad specs and setbacks that do not fit.
  assert.equal(chamferCorner(a, b, {}).reason, 'bad-spec');
  assert.equal(chamferCorner(a, b, { distance: -1 }).reason, 'bad-spec');
  assert.equal(chamferCorner(a, b, { distance: 50 }).reason, 'setback-exceeds-feature');
  // Corner-angle gates are shared with fillet.
  const straight = parsePath('M10 0 L20 0').subpaths[0].segments[0];
  assert.equal(chamferCorner(a, straight, { distance: 1 }).reason, 'tangent-continuous');
});

test('chamferPath: an octagon from a square, with the exact area', () => {
  const d = 3;
  const cut = chamferPath(parsePath(SQUARE), { chamfer: d });
  assertContiguous(cut, 'chamfered square');
  assert.equal(cut.subpaths[0].segments.length, 8, 'four edges plus four bridges');
  // Each corner loses a right triangle of legs d.
  const want = 100 - 4 * (d * d) / 2;
  assert.ok(Math.abs(Math.abs(pathArea(cut)) - want) < 1e-12, `${pathArea(cut)} vs ${want}`);
  for (const seg of cut.subpaths[0].segments) assert.equal(seg.type, 'line');
});

test('chamferPath: shares the budget and reports refusals like fillet does', () => {
  const zigzag = parsePath('M0 0 L10 0 L10 5 L20 5');
  const plans = planChamfers(zigzag, { chamfer: 3 });
  const applied = plans.filter((p) => p.ok);
  assert.ok(applied.length > 0);
  assert.ok(applied.every((p) => p.clamped));
  assertContiguous(chamferPath(zigzag, { chamfer: 3 }), 'clamped chamfer');

  const unselected = planChamfers(parsePath(SQUARE), { chamfer: 1, select: () => false });
  assert.ok(unselected.every((p) => p.reason === 'not-selected'));
});

test('corner treatments: curved neighbours and degenerate paths', () => {
  // A corner between two cubics: the arc has to be tangent to both curves.
  const curvy = parsePath('M0 0 C6 2 10 6 12 12 C14 6 20 2 26 0 Z');
  const rounded = filletPath(curvy, { radius: 2 });
  assertContiguous(rounded, 'curvy');
  assert.ok(rounded.subpaths[0].segments.some((s) => s.type === 'arc'), 'something was rounded');

  // Nothing to do, nothing to break.
  assert.deepEqual(filletPath(path([])).subpaths, []);
  assert.deepEqual(planFillets(path([]), { radius: 1 }), []);
  assert.equal(filletPath(parsePath('M0 0 L10 0'), { radius: 1 }).subpaths[0].segments.length, 1);
});
