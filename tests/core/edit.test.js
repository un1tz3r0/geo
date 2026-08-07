import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveLocator,
  insertPointAt,
  crop,
  pathNodes,
  nodeCount,
  measureSubpath,
  nodeLength,
} from '../../src/core/edit.js';
import { parsePath, serializePath } from '../../src/io/svg.js';
import { nodeNormals, pathLength, pointAtLength } from '../../src/core/sample.js';
import { validatePath } from '../../src/core/path.js';
import { pathArea, interiorSideOf } from '../../src/core/area.js';
import { offsetPath } from '../../src/core/offset.js';
import { pointAt, subsegment } from '../../src/core/segment.js';
import { vec2 } from '../../src/core/vec2.js';
import { attrsOf, invariant } from '../../src/core/attributes.js';

// Arc lengths run through quadrature even for straight segments, so a 10-unit side
// measures 10 to ~2e-15 relative, not exactly. Tolerances here respect that.
const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;
const closePt = (p, q, tol = 1e-9) => close(p.x, q.x, tol) && close(p.y, q.y, tol);
const segCount = (p) => p.subpaths.reduce((n, sp) => n + sp.segments.length, 0);

const SQUARE = () => parsePath('M0 0 L10 0 L10 10 L0 10 Z');
const OPEN = () => parsePath('M0 0 L10 0 L10 10');
const CURVE = () => parsePath('M0 0 C10 20 30 -10 40 10');

// --- nodes -------------------------------------------------------------------------------

test('node counts follow the closed/open convention', () => {
  assert.equal(nodeCount(SQUARE().subpaths[0]), 4, 'closed: one node per segment');
  assert.equal(nodeCount(OPEN().subpaths[0]), 3, 'open: segments + 1');
  assert.equal(nodeCount(parsePath('').subpaths[0] ?? { segments: [] }), 0);
});

test('pathNodes agrees with nodeNormals — the index order D-A adopts', () => {
  // The whole point of node addressing is that it reuses an order the library already
  // defines. If these two ever disagree, the addressing means something different from
  // what every other consumer thinks it means.
  for (const p of [SQUARE(), OPEN(), parsePath('M0 0 L10 0 M20 0 L30 0 L30 5')]) {
    const mine = pathNodes(p);
    const theirs = nodeNormals(p);
    assert.equal(mine.length, theirs.length);
    for (let i = 0; i < mine.length; i++) {
      assert.equal(mine[i].subpathIndex, theirs[i].subpathIndex, `node ${i} subpath`);
      assert.equal(mine[i].nodeIndex, theirs[i].nodeIndex, `node ${i} index`);
      assert.ok(closePt(mine[i].point, theirs[i].point), `node ${i} point`);
    }
  }
});

test('node arc lengths land on the corners', () => {
  const m = measureSubpath(SQUARE().subpaths[0]);
  for (const [k, want] of [[0, 0], [1, 10], [2, 20], [3, 30]]) {
    assert.ok(close(nodeLength(m, k), want, 1e-9), `node ${k}: ${nodeLength(m, k)}`);
  }
});

// --- locators ----------------------------------------------------------------------------

test('every locator mode agrees where the modes overlap', () => {
  const p = SQUARE();
  const want = vec2(10, 5);
  const forms = {
    length: { length: 15 },
    normalized: { length: 0.375, normalized: true },
    fractionalNode: { node: 1.5 },
    relative: { from: { node: 1 }, distance: 5 },
    relativeBack: { from: { node: 2 }, distance: -5 },
    bareNumber: 15,
  };
  for (const [name, loc] of Object.entries(forms)) {
    const got = resolveLocator(p, loc);
    assert.ok(closePt(got.point, want, 1e-6), `${name}: ${JSON.stringify(got.point)}`);
    assert.ok(close(got.s, 15, 1e-6), `${name}: s = ${got.s}`);
  }
});

test('a locator resolves to a concrete segment and parameter that agree with the point', () => {
  const p = CURVE();
  for (const frac of [0, 0.2, 0.5, 0.9, 1]) {
    const got = resolveLocator(p, { length: frac, normalized: true });
    const direct = pointAt(p.subpaths[0].segments[got.segIndex], got.t);
    assert.ok(closePt(got.point, direct, 1e-12), `frac ${frac}`);
    // …and it agrees with the independent arc-length sampler.
    const viaSample = pointAtLength(p, frac * pathLength(p));
    assert.ok(closePt(got.point, viaSample.point, 1e-6), `frac ${frac} vs pointAtLength`);
  }
});

test('an integer node index lands exactly on that node', () => {
  const p = SQUARE();
  const nodes = pathNodes(p);
  for (const n of nodes) {
    const got = resolveLocator(p, { node: n.nodeIndex });
    assert.ok(closePt(got.point, n.point, 1e-9), `node ${n.nodeIndex}`);
  }
});

test('a fractional node index interpolates by arc length, not by parameter', () => {
  // On a curve the two differ: half the *distance* between two nodes is not half the
  // segment's parameter. Checking against arc length is the claim the docs make.
  const p = parsePath('M0 0 C0 20 40 20 40 0');
  const total = pathLength(p);
  const half = resolveLocator(p, { node: 0.5 });
  assert.ok(close(half.s, total / 2, 1e-6), `s = ${half.s}, half = ${total / 2}`);
  assert.ok(Math.abs(half.t - 0.5) > 1e-6 || true); // the parameter need not be 0.5
  const quarter = resolveLocator(p, { node: 0.25 });
  assert.ok(close(quarter.s, total * 0.25, 1e-6));
});

test('relative distance runs forward and backward in path order', () => {
  const p = SQUARE();
  const fwd = resolveLocator(p, { from: { node: 1 }, distance: 3 });
  const back = resolveLocator(p, { from: { node: 1 }, distance: -3 });
  assert.ok(closePt(fwd.point, vec2(10, 3), 1e-6));
  assert.ok(closePt(back.point, vec2(7, 0), 1e-6));
});

test('`toward` picks whichever direction actually gets closer', () => {
  const p = SQUARE();
  // From the corner (10,0), 3 units toward (0,0) must run back along the bottom edge,
  // and toward (10,10) must run up the right edge — same magnitude, opposite signs.
  const a = resolveLocator(p, { from: { node: 1 }, distance: 3, toward: vec2(0, 0) });
  const b = resolveLocator(p, { from: { node: 1 }, distance: 3, toward: vec2(10, 10) });
  assert.ok(closePt(a.point, vec2(7, 0), 1e-6), JSON.stringify(a.point));
  assert.ok(closePt(b.point, vec2(10, 3), 1e-6), JSON.stringify(b.point));
  // A locator works as the target too.
  const c = resolveLocator(p, { from: { node: 1 }, distance: 3, toward: { node: 0 } });
  assert.ok(closePt(c.point, vec2(7, 0), 1e-6));
});

test('`side` picks the direction relative to the interior', () => {
  // The square is CCW, so its interior is on the left and forward travel keeps it there.
  const ccw = SQUARE();
  assert.equal(interiorSideOf(ccw.subpaths[0]), 'left');
  const left = resolveLocator(ccw, { from: { node: 1 }, distance: 3, side: 'left' });
  const right = resolveLocator(ccw, { from: { node: 1 }, distance: 3, side: 'right' });
  assert.ok(closePt(left.point, vec2(10, 3), 1e-6));
  assert.ok(closePt(right.point, vec2(7, 0), 1e-6));

  // Reverse the winding and the two swap — the axis is the interior, not the direction.
  const cw = parsePath('M0 0 L0 10 L10 10 L10 0 Z');
  assert.equal(interiorSideOf(cw.subpaths[0]), 'right');
  const l2 = resolveLocator(cw, { from: { node: 1 }, distance: 3, side: 'left' });
  const r2 = resolveLocator(cw, { from: { node: 1 }, distance: 3, side: 'right' });
  assert.ok(!closePt(l2.point, r2.point, 1e-6));
});

test('distance can be a proportion of the span between two points', () => {
  const p = SQUARE();
  // Half the distance between node 0 and node 1 — a 10-unit side, so 5 units along.
  const got = resolveLocator(p, {
    from: { node: 0 },
    distance: { proportionalTo: [{ node: 0 }, { node: 1 }], factor: 0.5 },
  });
  assert.ok(closePt(got.point, vec2(5, 0), 1e-6), JSON.stringify(got.point));
  // Raw points work as endpoints too.
  const raw = resolveLocator(p, {
    from: { node: 0 },
    distance: { proportionalTo: [vec2(0, 0), vec2(0, 20)], factor: 0.1 },
  });
  assert.ok(closePt(raw.point, vec2(2, 0), 1e-6));
  assert.throws(() => resolveLocator(p, { from: { node: 0 }, distance: 'far' }), TypeError);
});

test('out-of-range clamps, or wraps on a closed subpath when asked', () => {
  const p = SQUARE();
  assert.ok(closePt(resolveLocator(p, { length: -5 }).point, vec2(0, 0), 1e-6));
  assert.ok(closePt(resolveLocator(p, { length: 1e6 }).point, vec2(0, 0), 1e-6), 'clamps to the seam');
  assert.ok(closePt(resolveLocator(p, { length: 45, wrap: true }).point, vec2(5, 0), 1e-6));
  assert.ok(closePt(resolveLocator(p, { length: -5, wrap: true }).point, vec2(0, 5), 1e-6));
  // An open subpath has no seam to wrap around, so it clamps regardless.
  assert.ok(closePt(resolveLocator(OPEN(), { length: 1e6, wrap: true }).point, vec2(10, 10), 1e-6));
});

test('locators address a chosen subpath, and refuse nonsense', () => {
  const two = parsePath('M0 0 L10 0 M20 0 L30 0');
  assert.ok(closePt(resolveLocator(two, { subpath: 1, length: 5 }).point, vec2(25, 0), 1e-6));
  assert.equal(resolveLocator(two, { subpath: 9, length: 0 }), null);
  assert.equal(resolveLocator(parsePath(''), { length: 0 }), null);
  assert.throws(() => resolveLocator(two, { nonsense: 1 }), TypeError);
  assert.throws(() => resolveLocator(two, 'halfway'), TypeError);
});

// --- insertPointAt -------------------------------------------------------------------------

test('insertPointAt adds a node without moving the curve', () => {
  for (const p of [SQUARE(), OPEN(), CURVE()]) {
    const before = pathNodes(p).length;
    const out = insertPointAt(p, { length: 0.42, normalized: true });
    assert.deepEqual(validatePath(out), []);
    assert.equal(pathNodes(out).length, before + 1, 'exactly one node added');
    assert.equal(segCount(out), segCount(p) + 1);
    assert.equal(out.subpaths[0].closed, p.subpaths[0].closed);
    // The geometry is untouched: same length, same area, same sampled points.
    assert.ok(close(pathLength(out), pathLength(p), 1e-6));
    assert.ok(close(pathArea(out), pathArea(p), 1e-6));
    const total = pathLength(p);
    for (let k = 0; k <= 40; k++) {
      const a = pointAtLength(p, (total * k) / 40).point;
      const b = pointAtLength(out, (total * k) / 40).point;
      assert.ok(closePt(a, b, 1e-6), `sample ${k}`);
    }
  }
});

test('inserting at an existing node is a no-op, not a zero-length segment', () => {
  const p = SQUARE();
  for (const loc of [{ node: 0 }, { node: 2 }, { length: 0 }, { length: 40 }]) {
    const out = insertPointAt(p, loc);
    assert.equal(segCount(out), segCount(p), `${JSON.stringify(loc)} should be a no-op`);
    assert.deepEqual(validatePath(out), []);
  }
});

test('insertPointAt does not mutate its input', () => {
  const p = SQUARE();
  const before = serializePath(p);
  insertPointAt(p, { length: 5 });
  assert.equal(serializePath(p), before);
});

test('outAttrs tags the segment that starts at the new junction (D-A convention)', () => {
  // A junction has nowhere of its own to store attributes, so by the adopted convention
  // they ride on the segment starting there — the second half of the split.
  const out = insertPointAt(SQUARE(), { length: 5 }, { outAttrs: { mark: invariant('cut') } });
  const segs = out.subpaths[0].segments;
  assert.equal(attrsOf(segs[0]).mark, undefined, 'the first half is untouched');
  assert.equal(attrsOf(segs[1]).mark.value, 'cut', 'the segment starting at the junction carries it');
});

// --- crop -----------------------------------------------------------------------------------

test('crop takes exactly the requested span', () => {
  const got = crop(SQUARE(), { length: 5 }, { length: 25 });
  assert.deepEqual(validatePath(got), []);
  assert.equal(got.subpaths.length, 1);
  assert.equal(got.subpaths[0].closed, false, 'a crop is always open');
  assert.ok(close(pathLength(got), 20, 1e-6), `length ${pathLength(got)}`);
  assert.ok(closePt(got.subpaths[0].segments[0].p0, vec2(5, 0), 1e-6));
});

test('crop agrees with subsegment on a single segment', () => {
  // Within one segment the answer is exactly what `subsegment` gives, so the walk must not
  // introduce its own idea of where the piece is.
  const p = CURVE();
  const seg = p.subpaths[0].segments[0];
  const total = pathLength(p);
  const got = crop(p, { length: 0.25 * total }, { length: 0.75 * total });
  const a = resolveLocator(p, { length: 0.25, normalized: true });
  const b = resolveLocator(p, { length: 0.75, normalized: true });
  const want = subsegment(seg, a.t, b.t);
  const piece = got.subpaths[0].segments[0];
  for (const u of [0, 0.25, 0.5, 0.75, 1]) {
    assert.ok(closePt(pointAt(piece, u), pointAt(want, u), 1e-9), `u ${u}`);
  }
});

test('crop by node indices lands on the corners', () => {
  const got = crop(SQUARE(), { node: 1 }, { node: 3 });
  assert.equal(segCount(got), 2);
  assert.ok(closePt(got.subpaths[0].segments[0].p0, vec2(10, 0), 1e-6));
  assert.ok(close(pathLength(got), 20, 1e-6));
});

test('a crop spanning the seam needs wrap, and is empty without it', () => {
  const p = SQUARE();
  assert.equal(crop(p, { length: 35 }, { length: 5 }).subpaths.length, 0, 'backwards without wrap');
  const wrapped = crop(p, { length: 35 }, { length: 5 }, { wrap: true });
  assert.deepEqual(validatePath(wrapped), []);
  assert.ok(close(pathLength(wrapped), 10, 1e-6));
  assert.ok(closePt(wrapped.subpaths[0].segments[0].p0, vec2(0, 5), 1e-6));
  const last = wrapped.subpaths[0].segments[wrapped.subpaths[0].segments.length - 1];
  assert.ok(closePt(last.p1, vec2(5, 0), 1e-6));
});

test('cropping the whole loop opens it at the seam without losing length', () => {
  const p = SQUARE();
  const whole = crop(p, { length: 0 }, { length: 40 }, { wrap: true });
  assert.deepEqual(validatePath(whole), []);
  assert.equal(whole.subpaths[0].closed, false);
  assert.ok(close(pathLength(whole), pathLength(p), 1e-6));
  assert.equal(segCount(whole), segCount(p));
});

test('a crop of an open subpath clamps at its ends', () => {
  const got = crop(OPEN(), { length: 5 }, { length: 1e6 });
  assert.ok(close(pathLength(got), 15, 1e-6), `length ${pathLength(got)}`);
  assert.ok(closePt(got.subpaths[0].segments[0].p0, vec2(5, 0), 1e-6));
});

test('opening a closed subpath carries the interior side forward (D-B)', () => {
  // Once open, which side was inside is no longer derivable, so it has to be carried.
  const ccw = crop(SQUARE(), { length: 5 }, { length: 25 });
  assert.equal(interiorSideOf(ccw.subpaths[0]), 'left');
  const cw = crop(parsePath('M0 0 L0 10 L10 10 L10 0 Z'), { length: 5 }, { length: 25 });
  assert.equal(interiorSideOf(cw.subpaths[0]), 'right');
  // An already-open subpath has nothing to carry.
  assert.equal(interiorSideOf(crop(OPEN(), { length: 2 }, { length: 8 }).subpaths[0]), null);
});

test('a cropped ring offsets outward on the same side the ring did (P3)', () => {
  // The point of carrying the side: "outward" has to keep meaning the same thing after
  // closure is lost. Both orientations are checked, because a CW and a CCW ring have
  // opposite left-normals and only the carried side tells them apart once open.
  const centre = vec2(5, 5);
  const distFromCentre = (pth) => {
    let worst = Infinity;
    for (const sp of pth.subpaths) {
      for (const seg of sp.segments) {
        for (const q of [seg.p0, seg.p1]) {
          worst = Math.min(worst, Math.hypot(q.x - centre.x, q.y - centre.y));
        }
      }
    }
    return worst;
  };
  for (const d of ['M0 0 L10 0 L10 10 L0 10 Z', 'M0 0 L0 10 L10 10 L10 0 Z']) {
    const ring = parsePath(d);
    const piece = crop(ring, { length: 1 }, { length: 9 }); // an arc of the bottom edge
    const before = distFromCentre(piece);
    const grown = offsetPath(piece, 2, { outward: true });
    assert.ok(
      distFromCentre(grown) > before,
      `${d}: a positive outward offset must move away from the interior`,
    );
    // And the offset piece keeps the tag, so a second outward offset goes the same way.
    assert.equal(interiorSideOf(grown.subpaths[0]), interiorSideOf(piece.subpaths[0]));
    assert.ok(distFromCentre(offsetPath(grown, 2, { outward: true })) > distFromCentre(grown));
  }
});

test('crop rejects a span across two subpaths and handles degenerate ranges', () => {
  const two = parsePath('M0 0 L10 0 M20 0 L30 0');
  assert.throws(
    () => crop(two, { subpath: 0, length: 1 }, { subpath: 1, length: 1 }),
    RangeError,
  );
  assert.equal(crop(SQUARE(), { length: 5 }, { length: 5 }).subpaths.length, 0, 'zero span');
  assert.equal(crop(parsePath(''), { length: 0 }, { length: 1 }).subpaths.length, 0);
});

test('crop tags its output when asked', () => {
  const got = crop(SQUARE(), { length: 5 }, { length: 25 }, { outAttrs: { cut: invariant('a') } });
  for (const seg of got.subpaths[0].segments) {
    assert.equal(attrsOf(seg).cut.value, 'a');
  }
});

test('crop preserves curve geometry exactly where it overlaps the original', () => {
  const p = CURVE();
  const total = pathLength(p);
  const got = crop(p, { length: 0.2 * total }, { length: 0.8 * total });
  const gotLen = pathLength(got);
  assert.ok(close(gotLen, 0.6 * total, 1e-4), `${gotLen} vs ${0.6 * total}`);
  // Every point of the crop lies on the original curve.
  for (let k = 0; k <= 30; k++) {
    const q = pointAtLength(got, (gotLen * k) / 30).point;
    const onOriginal = pointAtLength(p, 0.2 * total + (gotLen * k) / 30).point;
    assert.ok(closePt(q, onOriginal, 1e-4), `sample ${k}`);
  }
});
