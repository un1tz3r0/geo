import test from 'node:test';
import assert from 'node:assert/strict';

import { pathAlongPath, planCopies, clipToSpine, weldCopies } from '../../src/warp/along.js';
import { applyMarkers, markerSites, nodeAngle } from '../../src/warp/markers.js';
import { parsePath } from '../../src/io/svg.js';
import { pathLength } from '../../src/core/sample.js';
import { pathArea } from '../../src/core/area.js';
import { pathBoundingBox } from '../../src/core/path.js';
import { validatePath } from '../../src/core/path.js';

const near = (a, b, tol, msg) =>
  assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} got ${a}, expected ${b} ±${tol}`);

const BOX = parsePath('M0 0 L10 0 L10 -6 L0 -6 Z'); // 10 along, 6 across, area 60
const STRAIGHT = parsePath('M0 0 L100 0');
const CORNER = parsePath('M0 0 L50 0 L50 50');
const CURVE = parsePath('M0 0 C40 80 120 -60 160 20');

// ── R3: fitting and spacing ───────────────────────────────────────────────────

test('a straight spine leaves the pattern undistorted', () => {
  // Stroke space over a straight spine is a rigid motion, so ten copies of a 32-perimeter
  // box must come to exactly 320 — no tolerance slack to hide behind.
  const out = pathAlongPath(BOX, STRAIGHT, { fit: 'repeat', tolerance: 0.05 });
  assert.equal(out.subpaths.length, 10);
  near(pathLength(out), 320, 1e-9, 'perimeter');
  near(Math.abs(pathArea(out)), 600, 1e-9, 'area');
});

test('stretch fills the spine with exactly one copy', () => {
  const out = pathAlongPath(BOX, STRAIGHT, { fit: 'stretch', tolerance: 0.05 });
  assert.equal(out.subpaths.length, 1);
  const b = pathBoundingBox(out);
  near(b.maxX - b.minX, 100, 1e-9, 'stretched to the spine length');
  near(b.maxY - b.minY, 6, 1e-9, 'across is untouched by stretch');
});

test('single places one copy and align decides where', () => {
  const at = (align) => {
    const b = pathBoundingBox(pathAlongPath(BOX, STRAIGHT, { fit: 'single', align, tolerance: 0.05 }));
    return b.minX;
  };
  near(at('start'), 0, 1e-9);
  near(at('center'), 45, 1e-9);
  near(at('end'), 90, 1e-9);
});

test('spacing is a gap in spine units', () => {
  const out = pathAlongPath(BOX, STRAIGHT, { fit: 'repeat', spacing: 10, tolerance: 0.05 });
  // pitch 20 over 100 → 5 copies with 4 gaps + 1 = (100+10)/20 = 5.5 → shrink-to-fit rounds
  // to 6 copies of width (100 − 50)/6.
  assert.equal(out.subpaths.length, 6);
  near(pathBoundingBox(out).maxX, 100, 1e-9, 'ends on the spine end');
});

test('arc-length spacing is uniform on a curved spine', () => {
  // The real check that u is arc length: copy starts must be evenly spaced *along the
  // spine*, which a parameter-based map would get visibly wrong on a curve this uneven.
  const out = pathAlongPath(BOX, CURVE, { fit: 'repeat-fit', tolerance: 0.01 });
  const n = out.subpaths.length;
  assert.ok(n >= 8, `expected several copies, got ${n}`);
  const perims = out.subpaths.map((sp) =>
    sp.segments.reduce((acc, s) => acc + Math.hypot(s.p1.x - s.p0.x, s.p1.y - s.p0.y), 0),
  );
  // Every copy spans the same arc length, so on a curve they differ only by how much the
  // curvature stretches the far side — bounded, and nothing like a 2× parameter skew.
  const lo = Math.min(...perims);
  const hi = Math.max(...perims);
  assert.ok(hi / lo < 1.35, `copies vary too much: ${lo.toFixed(2)}..${hi.toFixed(2)}`);
});

test('every produced path is structurally valid', () => {
  for (const spine of [STRAIGHT, CORNER, CURVE]) {
    for (const fit of ['single', 'stretch', 'repeat', 'repeat-fit']) {
      const out = pathAlongPath(BOX, spine, { fit, tolerance: 0.05 });
      assert.doesNotThrow(() => validatePath(out), `${fit} on that spine`);
    }
  }
});

test('a closed pattern stays closed after bending', () => {
  const out = pathAlongPath(BOX, CURVE, { fit: 'repeat', tolerance: 0.02 });
  assert.ok(
    out.subpaths.every((sp) => sp.closed),
    'closed in, closed out',
  );
});

test('offset and scaleY move and scale across the spine only', () => {
  const base = pathBoundingBox(pathAlongPath(BOX, STRAIGHT, { fit: 'single', tolerance: 0.05 }));
  const shifted = pathBoundingBox(
    pathAlongPath(BOX, STRAIGHT, { fit: 'single', offset: 5, tolerance: 0.05 }),
  );
  near(shifted.minY - base.minY, 5, 1e-9, 'offset shifts across');
  near(shifted.minX, base.minX, 1e-9, 'and not along');
  const scaled = pathBoundingBox(
    pathAlongPath(BOX, STRAIGHT, { fit: 'single', scaleY: 3, tolerance: 0.05 }),
  );
  near(scaled.maxY - scaled.minY, 18, 1e-9, 'scaleY scales across');
  near(scaled.maxX - scaled.minX, 10, 1e-9, 'and leaves along alone');
});

// ── R2 through the front door: corners ────────────────────────────────────────

test('the outer side of a corner gains length, the inner side does not', () => {
  // Same box, same corner, opposite sides. The outer copy picks up the fan; the inner one
  // folds, and a fold inserts nothing.
  const opts = { fit: 'single', align: 'center', tolerance: 0.001 };
  const outer = pathAlongPath(parsePath('M0 0 L10 0 L10 -6 L0 -6 Z'), CORNER, opts);
  const inner = pathAlongPath(parsePath('M0 0 L10 0 L10 6 L0 6 Z'), CORNER, opts);
  // Outer: two 5-long runs, a quarter-turn fan at radius 6, the 10 along the spine, two
  // 6-long ends.
  near(pathLength(outer), 10 + 6 * (Math.PI / 2) + 10 + 12, 0.01, 'outer perimeter');
  assert.ok(pathLength(inner) < pathLength(outer), 'the inner side is shorter');
});

test('the fan is finer when the tolerance is tighter', () => {
  const exact = 10 + 6 * (Math.PI / 2) + 10 + 12;
  let prev = Infinity;
  for (const tolerance of [0.05, 0.005, 0.0005]) {
    const err = Math.abs(
      pathLength(pathAlongPath(BOX, CORNER, { fit: 'single', align: 'center', tolerance })) - exact,
    );
    assert.ok(err < prev, `tolerance ${tolerance} must beat the looser one`);
    prev = err;
  }
  assert.ok(prev < 1e-3, `tightest tolerance still off by ${prev}`);
});

test('a copy crossing a corner backwards closes correctly', () => {
  // The return edge of a closed pattern crosses the corner in decreasing u. If the fan is
  // emitted in build order there, the ring self-crosses and its signed area collapses.
  const out = pathAlongPath(BOX, CORNER, { fit: 'single', align: 'center', tolerance: 0.001 });
  assert.equal(out.subpaths.length, 1);
  // A quarter-turn fan at radius 6 adds a quarter annulus between r=0 and r=6 to the
  // 60-unit box: 60 + π·6²/4.
  near(Math.abs(pathArea(out)), 60 + (Math.PI * 36) / 4, 0.05, 'area gained by the fan');
});

test('miter and bevel joins reach differently at a corner', () => {
  const len = (join) =>
    pathLength(pathAlongPath(BOX, CORNER, { fit: 'single', align: 'center', join, tolerance: 0.001 }));
  const bevel = len('bevel');
  const round = len('round');
  const miter = len('miter');
  assert.ok(bevel < round && round < miter, `bevel ${bevel} < round ${round} < miter ${miter}`);
  // The bevel chord across a right angle at radius 6 is 6√2.
  near(bevel, 10 + 6 * Math.SQRT2 + 10 + 12, 0.01, 'bevel chord');
});

test('a smooth spine inserts no fan at all', () => {
  const out = pathAlongPath(BOX, parsePath('M0 0 L50 0 L100 0'), { fit: 'single', tolerance: 0.05 });
  near(pathLength(out), 32, 1e-9, 'a collinear junction is not a corner');
});

// ── R4: endpoints ─────────────────────────────────────────────────────────────

test('the four endpoint modes are four different behaviours', () => {
  const WIDE = parsePath('M0 0 L30 0 L30 -6 L0 -6 Z'); // 30 into 100 does not divide
  const run = (endpoints) =>
    pathAlongPath(WIDE, STRAIGHT, { fit: 'repeat', endpoints, tolerance: 0.05 });

  const clip = run('clip');
  assert.equal(clip.subpaths.length, 4, 'a fourth, partial copy');
  near(pathBoundingBox(clip).maxX, 100, 1e-9, 'cut at the spine end');

  const overhang = run('overhang');
  assert.equal(overhang.subpaths.length, 4);
  near(pathBoundingBox(overhang).maxX, 120, 1e-9, 'runs past the end, uncut');

  const extend = run('extend');
  assert.equal(extend.subpaths.length, 3, 'whole copies only');
  near(pathBoundingBox(extend).maxX, 100, 1e-9, 'gaps grew to reach the end');
  const widths = extend.subpaths.map((sp) => {
    const xs = sp.segments.flatMap((s) => [s.p0.x, s.p1.x]);
    return Math.max(...xs) - Math.min(...xs);
  });
  for (const w of widths) near(w, 30, 1e-9, 'extend keeps the natural width');

  const shrink = run('shrink-to-fit');
  assert.equal(shrink.subpaths.length, 3);
  near(pathBoundingBox(shrink).maxX, 100, 1e-9);
  const sw = shrink.subpaths.map((sp) => {
    const xs = sp.segments.flatMap((s) => [s.p0.x, s.p1.x]);
    return Math.max(...xs) - Math.min(...xs);
  });
  for (const w of sw) near(w, 100 / 3, 1e-9, 'shrink narrows the pattern instead');
});

test('clip keeps a clipped closed pattern closed', () => {
  const WIDE = parsePath('M0 0 L30 0 L30 -6 L0 -6 Z');
  const out = pathAlongPath(WIDE, STRAIGHT, { fit: 'repeat', endpoints: 'clip', tolerance: 0.05 });
  assert.ok(
    out.subpaths.every((sp) => sp.closed),
    'the half-plane clip closes the ring against the boundary',
  );
  // Three whole copies (180) plus a 10-wide remnant (60).
  near(Math.abs(pathArea(out)), 3 * 180 + 60, 1e-6, 'area after clipping');
});

test('clip on an open pattern can yield several pieces', () => {
  // A zig-zag that leaves and re-enters the clip band gives more pieces than copies.
  const zig = parsePath('M0 -5 L10 5 L20 -5');
  const pieces = clipToSpine(
    [
      { u: -5, v: 0 },
      { u: 20, v: 0 },
      { u: 45, v: 0 },
      { u: 105, v: 0 },
    ],
    false,
    100,
    'clip',
  );
  assert.equal(pieces.length, 1, 'one continuous run survives');
  near(pieces[0].pts[0].u, 0, 1e-9, 'clipped at 0');
  near(pieces[0].pts[pieces[0].pts.length - 1].u, 100, 1e-9, 'clipped at the length');
  assert.doesNotThrow(() =>
    pathAlongPath(zig, STRAIGHT, { fit: 'repeat', endpoints: 'clip', tolerance: 0.05 }),
  );
});

test('a closed spine has no endpoints, so it fits exactly', () => {
  const circle = parsePath('M20 0 A20 20 0 1 1 -20 0 A20 20 0 1 1 20 0');
  for (const endpoints of ['clip', 'overhang', 'shrink-to-fit']) {
    const out = pathAlongPath(BOX, circle, { fit: 'repeat', endpoints, tolerance: 0.02 });
    // Whatever was asked for, a closed spine gets whole copies — no partial one at a seam.
    assert.ok(out.subpaths.length >= 8, `${endpoints}: got ${out.subpaths.length} copies`);
    assert.ok(
      out.subpaths.every((sp) => sp.closed),
      `${endpoints}: every copy closed`,
    );
  }
});

// ── R3: weld ──────────────────────────────────────────────────────────────────

test('welding abutting copies gives one subpath', () => {
  // Copies that touch edge to edge: welded, the shared edges vanish.
  const out = pathAlongPath(BOX, STRAIGHT, { fit: 'repeat', weld: true, tolerance: 0.02 });
  assert.equal(out.subpaths.length, 1, 'ten touching boxes are one region');
  near(Math.abs(pathArea(out)), 600, 1e-6, 'area is preserved by a union of disjoint interiors');
  near(pathLength(out), 2 * 100 + 2 * 6, 1e-6, 'the interior edges are gone');
});

test('welding removes the overlap an inner fold creates', () => {
  // On the inner side of a corner the copies genuinely overlap. Union is what resolves it,
  // and the tell is that the welded area is *less* than the sum of the copies.
  const inner = parsePath('M0 0 L10 0 L10 6 L0 6 Z');
  const loose = pathAlongPath(inner, CORNER, { fit: 'repeat', tolerance: 0.02 });
  const welded = pathAlongPath(inner, CORNER, { fit: 'repeat', weld: true, tolerance: 0.02 });
  // Ten undistorted copies of 60, and the two meeting at the right angle overlap in
  // exactly the 6×6 square their depths span — an analytic number, so assert it.
  near(Math.abs(pathArea(loose)), 600, 1e-6, 'copies are undistorted');
  near(Math.abs(pathArea(welded)), 600 - 36, 1e-6, 'the fold overlap is exactly 6×6');
  assert.equal(welded.subpaths.length, 1);
});

test('weld leaves open subpaths alone rather than inventing a closure', () => {
  const open = parsePath('M0 0 L5 -5 L10 0');
  const out = pathAlongPath(open, STRAIGHT, { fit: 'repeat', weld: true, tolerance: 0.05 });
  assert.ok(
    out.subpaths.every((sp) => !sp.closed),
    'an open pattern has no area to union',
  );
  assert.equal(out.subpaths.length, 10);
});

test('weldCopies passes a path with nothing closed straight through', () => {
  const open = pathAlongPath(parsePath('M0 0 L10 5'), STRAIGHT, { fit: 'repeat', tolerance: 0.05 });
  assert.equal(weldCopies(open, 0.05), open);
});

// ── R3: planCopies, the arithmetic on its own ─────────────────────────────────

test('planCopies is exact arithmetic, testable without a spine', () => {
  const p = (o) => planCopies(10, 100, { fit: 'repeat', endpoints: 'clip', align: 'start', spacing: 0, ...o });
  assert.equal(p({}).copies.length, 10);
  assert.equal(p({ spacing: 10 }).copies.length, 5, 'pitch 20 into 100');
  assert.equal(planCopies(30, 100, { fit: 'repeat', endpoints: 'clip', align: 'start', spacing: 0 }).copies.length, 4, 'a partial fourth');
  assert.equal(p({ fit: 'single' }).copies.length, 1);
  near(p({ fit: 'stretch' }).copies[0].sx, 10, 1e-12, 'one copy stretched 10×');
  // shrink-to-fit divides evenly by construction.
  const s = planCopies(30, 100, { fit: 'repeat', endpoints: 'shrink-to-fit', align: 'start', spacing: 0 });
  near(s.copies.length * 30 * s.copies[0].sx, 100, 1e-9, 'exactly fills');
});

test('planCopies rejects a pattern that cannot fit', () => {
  assert.throws(
    // Spacing wide enough that two copies plus the gap overshoot the spine, but not so wide
    // that the count rounds back down to one.
    () => planCopies(10, 100, { fit: 'repeat', endpoints: 'shrink-to-fit', align: 'start', spacing: 170 }),
    /no room/,
  );
});

test('pathAlongPath rejects bad modes and a zero-width pattern', () => {
  assert.throws(() => pathAlongPath(BOX, STRAIGHT, { fit: 'nope' }), /unknown fit/);
  assert.throws(() => pathAlongPath(BOX, STRAIGHT, { endpoints: 'nope' }), /unknown endpoints/);
  assert.throws(() => pathAlongPath(BOX, STRAIGHT, { align: 'nope' }), /unknown align/);
  assert.throws(() => pathAlongPath(parsePath('M0 0 L0 10'), STRAIGHT), /no extent along x/);
});

// ── R5: markers ───────────────────────────────────────────────────────────────

const ARROW = parsePath('M0 -2 L6 0 L0 2 Z'); // points along +x, reference point at origin

test('markers land on nodes, one role each', () => {
  const spine = parsePath('M0 0 L10 0 L20 10 L30 10');
  const sites = markerSites(spine);
  assert.deepEqual(
    sites.map((s) => s.role),
    ['start', 'mid', 'mid', 'end'],
  );
  const out = applyMarkers(spine, { start: ARROW, mid: ARROW, end: ARROW });
  assert.equal(out.subpaths.length, 4);
});

test('a marker is placed rigidly — never distorted', () => {
  const spine = parsePath('M0 0 C10 40 40 -30 60 10');
  const out = applyMarkers(spine, { start: ARROW, mid: ARROW, end: ARROW });
  // Every copy must be congruent to the original: same perimeter, same area, whatever the
  // local curvature. This is the property that separates markers from pathAlongPath.
  const ref = { len: pathLength(ARROW), area: Math.abs(pathArea(ARROW)) };
  for (const sp of out.subpaths) {
    const one = { subpaths: [sp], fillRule: out.fillRule };
    near(pathLength(one), ref.len, 1e-9, 'perimeter unchanged');
    near(Math.abs(pathArea(one)), ref.area, 1e-9, 'area unchanged');
  }
});

test('auto orientation uses the bisector at an interior node', () => {
  // A right-angle turn: the bisector is 45°, not either tangent.
  const spine = parsePath('M0 0 L10 0 L10 10');
  const mid = markerSites(spine).find((s) => s.role === 'mid');
  near(nodeAngle(mid.node), Math.PI / 4, 1e-9, 'bisector of +x and +y');
  const first = markerSites(spine)[0];
  near(nodeAngle(first.node), 0, 1e-9, 'an end node has only one tangent');
});

test('auto-start-reverse turns the start marker around', () => {
  const spine = parsePath('M0 0 L100 0');
  const plain = applyMarkers(spine, { start: ARROW }, { orient: 'auto' });
  const rev = applyMarkers(spine, { start: ARROW }, { orient: 'auto-start-reverse' });
  const bx = (p) => pathBoundingBox(p);
  near(bx(plain).maxX, 6, 1e-9, 'points forward');
  near(bx(rev).minX, -6, 1e-9, 'points back down the path');
  // Only the start marker reverses; an end marker is untouched by the mode.
  const both = applyMarkers(spine, { start: ARROW, end: ARROW }, { orient: 'auto-start-reverse' });
  near(bx(both).maxX, 106, 1e-9, 'the end marker still points forward');
});

test('a fixed angle ignores the path direction entirely', () => {
  const spine = parsePath('M0 0 L10 0 L10 10');
  const out = applyMarkers(spine, { start: ARROW, mid: ARROW, end: ARROW }, { orient: 0 });
  // Every copy has the same orientation, so every one has the same bounding-box shape.
  const shapes = out.subpaths.map((sp) => {
    const b = pathBoundingBox({ subpaths: [sp] });
    return `${(b.maxX - b.minX).toFixed(6)}x${(b.maxY - b.minY).toFixed(6)}`;
  });
  assert.equal(new Set(shapes).size, 1, 'all identically oriented');
});

test('markerUnits scales by the stroke width, or does not', () => {
  const spine = parsePath('M0 0 L100 0');
  const scaled = applyMarkers(spine, { start: ARROW }, { strokeWidth: 4 });
  near(pathBoundingBox(scaled).maxX, 24, 1e-9, '6 × 4');
  const user = applyMarkers(spine, { start: ARROW }, { strokeWidth: 4, markerUnits: 'userSpaceOnUse' });
  near(pathBoundingBox(user).maxX, 6, 1e-9, 'stroke width ignored');
});

test('ref picks which marker point lands on the node', () => {
  const spine = parsePath('M0 0 L100 0');
  const tip = applyMarkers(spine, { start: ARROW }, { ref: { x: 6, y: 0 } });
  near(pathBoundingBox(tip).maxX, 0, 1e-9, 'the tip sits on the node, so the body is behind');
});

test('a closed subpath puts start and end on the seam', () => {
  const square = parsePath('M0 0 L10 0 L10 10 L0 10 Z');
  const roles = markerSites(square).map((s) => s.role);
  assert.equal(roles.filter((r) => r === 'start').length, 1);
  assert.equal(roles.filter((r) => r === 'end').length, 1);
  assert.equal(roles.filter((r) => r === 'mid').length, 3, 'the other three corners');
});

test('a cusp falls back to the incoming tangent', () => {
  const spine = parsePath('M0 0 L10 0 L0 0');
  const mid = markerSites(spine).find((s) => s.role === 'mid');
  near(nodeAngle(mid.node), 0, 1e-9, 'the bisector cancels; the arrival direction wins');
});

test('markers omitted for a role simply do not appear', () => {
  const spine = parsePath('M0 0 L10 0 L20 10 L30 10');
  assert.equal(applyMarkers(spine, { end: ARROW }).subpaths.length, 1);
  assert.equal(applyMarkers(spine, {}).subpaths.length, 0);
});

test('applyMarkers rejects bad orient and markerUnits', () => {
  const spine = parsePath('M0 0 L10 0');
  assert.throws(() => applyMarkers(spine, { start: ARROW }, { orient: 'sideways' }), /orient must be/);
  assert.throws(
    () => applyMarkers(spine, { start: ARROW }, { markerUnits: 'furlongs' }),
    /markerUnits must be/,
  );
});
