import { originOf, attrsOf, withAttrs, invariant } from '../../src/core/attributes.js';
import { transformPath, scaling } from '../../src/core/affine.js';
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
  splitAt,
  subsegment,
  reverseSegment,
  withMeta,
  metaOf,
} from '../../src/core/segment.js';
import { parsePath, serializePath } from '../../src/io/svg.js';
import { linearizePath } from '../../src/core/linearize.js';
import { offsetSegment } from '../../src/core/offset.js';
import { union } from '../../src/core/boolean.js';
import { cutPath } from '../../src/core/cut.js';

const SEGS = {
  line: line(vec2(0, 0), vec2(10, 4)),
  quad: quad(vec2(0, 0), vec2(5, 8), vec2(10, 0)),
  cubic: cubic(vec2(0, 0), vec2(2, 7), vec2(8, -5), vec2(10, 2)),
  arc: arc(vec2(6, 0), vec2(0, 6), 6, 6, 0, false, true),
};

// A point of subsegment(seg, t0, t1) at local parameter u corresponds to the original at
// t0 + u·(t1 − t0) — the defining property, inside *and outside* [0,1].
function assertReparameterizes(seg, t0, t1, name, tol = 1e-9) {
  const piece = subsegment(seg, t0, t1);
  for (const u of [0, 0.25, 0.5, 0.75, 1]) {
    const got = pointAt(piece, u);
    const want = pointAt(seg, t0 + u * (t1 - t0));
    assert.ok(
      Math.hypot(got.x - want.x, got.y - want.y) < tol,
      `${name} [${t0},${t1}] at u=${u}: ${JSON.stringify(got)} vs ${JSON.stringify(want)}`,
    );
  }
}

test('subsegment: reparameterizes every type inside [0,1]', () => {
  for (const [name, seg] of Object.entries(SEGS)) {
    assertReparameterizes(seg, 0, 1, name);
    assertReparameterizes(seg, 0.25, 0.75, name);
    assertReparameterizes(seg, 0, 0.4, name);
    assertReparameterizes(seg, 0.6, 1, name);
  }
});

test('subsegment: extrapolates exactly outside [0,1]', () => {
  for (const [name, seg] of Object.entries(SEGS)) {
    // Extending the quarter arc by exactly 2× would land on a π sweep, which the
    // half-turn test below covers separately; use 1.5× here so this case stays at the
    // kernel's normal accuracy.
    assertReparameterizes(seg, -0.25, 1.25, name);
    assertReparameterizes(seg, 1, 1.4, name); // pure extension past the end
    assertReparameterizes(seg, -0.3, 0, name); // pure extension before the start
  }
});

test('subsegment: agrees with splitAt on the same cut', () => {
  for (const [name, seg] of Object.entries(SEGS)) {
    const [l, r] = splitAt(seg, 0.35);
    for (const [a, b, label] of [
      [l, subsegment(seg, 0, 0.35), 'left'],
      [r, subsegment(seg, 0.35, 1), 'right'],
    ]) {
      for (const u of [0, 0.5, 1]) {
        const p = pointAt(a, u);
        const q = pointAt(b, u);
        assert.ok(Math.hypot(p.x - q.x, p.y - q.y) < 1e-9, `${name} ${label} at ${u}`);
      }
    }
  }
});

test('subsegment: reversed range gives the reversed piece', () => {
  for (const [name, seg] of Object.entries(SEGS)) {
    const fwd = subsegment(seg, 0.2, 0.8);
    const back = subsegment(seg, 0.8, 0.2);
    const a = pointAt(fwd, 0);
    const b = pointAt(back, 1);
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-9, name);
    // Travel direction flips.
    const ta = tangentAt(fwd, 0.5);
    const tb = tangentAt(back, 0.5);
    assert.ok(ta.x * tb.x + ta.y * tb.y < 0, `${name} tangents must oppose`);
  }
});

test('subsegment: an arc extended to a half turn is exact only to ~1e-7', () => {
  // Arcs are stored in SVG's *endpoint* parameterization, so reading a point back means
  // re-deriving the center — and that solve is ill-conditioned at a π sweep: the
  // discriminant under its square root vanishes, leaving the center free to slide along
  // the diameter. Extending this quarter arc by 2× lands exactly there. The conditioning
  // belongs to the representation (`arcCenter` behaves the same on any half-turn arc),
  // not to the extension, so it is pinned here rather than hidden behind a loose bound
  // on every arc case.
  const quarter = arc(vec2(6, 0), vec2(0, 6), 6, 6, 0, false, true);
  // Off-axis: the cancelling terms in the discriminant do not round to exactly zero the
  // way an axis-aligned diameter does, so this is the case that actually loses digits.
  const half = subsegment(quarter, -0.5, 1.5);
  for (const u of [0, 0.5, 1]) {
    const got = pointAt(half, u);
    const want = pointAt(quarter, -0.5 + u * 2);
    const err = Math.hypot(got.x - want.x, got.y - want.y);
    assert.ok(err < 1e-6, `half-turn error ${err} at u=${u}`);
  }
  // An axis-aligned half turn happens to round exactly, so it stays at full accuracy —
  // further evidence that this is conditioning, not a systematic error in the extension.
  const axis = subsegment(quarter, 0, 2);
  const p = pointAt(axis, 1);
  const q = pointAt(quarter, 2);
  assert.ok(Math.hypot(p.x - q.x, p.y - q.y) < 1e-12);
});

test('subsegment: an arc cannot be extended to a full turn', () => {
  const quarter = arc(vec2(5, 0), vec2(0, 5), 5, 5, 0, false, true);
  assert.doesNotThrow(() => subsegment(quarter, 0, 3.9)); // 351°
  assert.throws(() => subsegment(quarter, 0, 4), RangeError); // 360° — inexpressible
  assert.throws(() => subsegment(quarter, 0, 6), RangeError);
});

test('subsegment: validates its parameters and type', () => {
  assert.throws(() => subsegment(SEGS.line, NaN, 1), TypeError);
  assert.throws(() => subsegment(SEGS.line, 0, Infinity), TypeError);
  assert.throws(() => subsegment({ type: 'blob' }, 0, 1), TypeError);
});

// --- meta provenance --------------------------------------------------------------------

test('meta: withMeta copies, never mutates, and metaOf reads back', () => {
  const bare = SEGS.cubic;
  const tagged = withMeta(bare, { origin: 'fillet', radius: 3 });
  assert.equal(metaOf(bare), undefined, 'the original is untouched');
  assert.deepEqual(metaOf(tagged), { origin: 'fillet', radius: 3 });
  assert.equal(metaOf(withMeta(tagged, undefined)), undefined, 'undefined strips it');
  // Geometry is unchanged by tagging.
  assert.deepEqual(pointAt(tagged, 0.5), pointAt(bare, 0.5));
});

test('meta: splitAt, subsegment and reverseSegment carry it through', () => {
  const tagged = withMeta(SEGS.arc, { origin: 'fillet', radius: 6 });
  for (const piece of splitAt(tagged, 0.5)) {
    assert.equal(metaOf(piece).origin, 'fillet');
  }
  assert.equal(metaOf(subsegment(tagged, 0.2, 1.3)).origin, 'fillet');
  assert.equal(metaOf(reverseSegment(tagged)).origin, 'fillet');
  // Untagged input stays untagged (no stray empty objects).
  assert.equal(metaOf(splitAt(SEGS.arc, 0.5)[0]), undefined);
});

test('meta: is advisory — geometry operations ignore it entirely', () => {
  const plain = parsePath('M0 0 L10 0 L10 10 L0 10 Z');
  const tagged = {
    ...plain,
    subpaths: plain.subpaths.map((sp) => ({
      ...sp,
      segments: sp.segments.map((seg) => withMeta(seg, { origin: 'flatten' })),
    })),
  };
  const other = parsePath('M5 5 L15 5 L15 15 L5 15 Z');
  assert.equal(
    serializePath(union(tagged, other)),
    serializePath(union(plain, other)),
    'a tag must not change any result',
  );
});

// Both provenance channels follow the same routes; they differ only in whether the
// values know how to transform. `meta` is untyped and rides along verbatim; `attrs`
// carry a covariance class. Neither survives SVG serialization or boolean rechaining.

test('attrs: SVG I/O drops them, cutPath keeps them, the boolean engine strips them', () => {
  const tagged = withAttrs(line(vec2(0, 0), vec2(10, 0)), { origin: invariant('flatten') });
  const pth = { subpaths: [{ segments: [tagged], closed: false }], fillRule: 'nonzero' };

  // Round-tripping through SVG has nowhere to put them.
  assert.equal(originOf(parsePath(serializePath(pth)).subpaths[0].segments[0]), undefined);

  // cutPath is splitAt: the pieces are the same geometry, so provenance survives.
  const cut = cutPath(pth, parsePath('M5 -5 L5 5'));
  assert.ok(cut.subpaths[0].segments.length > 1, 'the cut actually split something');
  assert.ok(cut.subpaths[0].segments.every((s) => originOf(s) === 'flatten'));

  // The boolean engine interleaves and reverses pieces from both operands — no single
  // origin survives that, so it is stripped.
  const square = parsePath('M0 0 L10 0 L10 10 L0 10 Z');
  const marked = {
    ...square,
    subpaths: square.subpaths.map((sp) => ({
      ...sp,
      segments: sp.segments.map((s) => withAttrs(s, { origin: invariant('flatten') })),
    })),
  };
  const result = union(marked, parsePath('M5 5 L15 5 L15 15 L5 15 Z'));
  for (const sp of result.subpaths) {
    for (const seg of sp.segments) {
      assert.equal(originOf(seg), undefined);
      assert.equal(seg.attrs, undefined);
    }
  }
});

test('meta: the untyped channel follows the same routes, carried verbatim', () => {
  const tagged = withMeta(line(vec2(0, 0), vec2(10, 0)), { origin: 'flatten', radius: 3 });
  const pth = { subpaths: [{ segments: [tagged], closed: false }], fillRule: 'nonzero' };

  assert.equal(metaOf(parsePath(serializePath(pth)).subpaths[0].segments[0]), undefined);

  const cut = cutPath(pth, parsePath('M5 -5 L5 5'));
  assert.ok(cut.subpaths[0].segments.every((s) => metaOf(s).origin === 'flatten'));

  // Untyped means untransformable: `meta` is carried through a transform unchanged,
  // never rescaled. A caller who wants covariance uses a typed attribute instead.
  const scaled = transformPath(pth, scaling(3));
  assert.equal(metaOf(scaled.subpaths[0].segments[0]).radius, 3, 'not rescaled — untyped');

  const square = parsePath('M0 0 L10 0 L10 10 L0 10 Z');
  const marked = {
    ...square,
    subpaths: square.subpaths.map((sp) => ({
      ...sp,
      segments: sp.segments.map((s) => withMeta(s, { origin: 'flatten' })),
    })),
  };
  const result = union(marked, parsePath('M5 5 L15 5 L15 15 L5 15 Z'));
  for (const sp of result.subpaths) {
    for (const seg of sp.segments) assert.equal(metaOf(seg), undefined);
  }
});

test('linearizePath: marks its output and stays within tolerance', () => {
  const curved = parsePath('M0 0 C4 8 12 8 16 0 Z');
  const flat = linearizePath(curved, 0.05);
  assert.ok(flat.subpaths[0].segments.length > 4, 'the curve became several lines');
  for (const seg of flat.subpaths[0].segments) {
    assert.equal(seg.type, 'line');
    assert.equal(originOf(seg), 'flatten');
    assert.equal(attrsOf(seg).tolerance.value, 0.05);
  }
  assert.equal(flat.subpaths[0].closed, true, 'closed flag preserved');
  assert.equal(flat.fillRule, curved.fillRule);
  assert.ok(attrsOf(flat.subpaths[0].segments[0]).of.value === 'cubic', 'records what it replaced');
});

test('offsetSegment: fitted chains are marked, exact offsets are not', () => {
  // A cubic has no exact offset — the chain is a fit and says so.
  const fitted = offsetSegment(SEGS.cubic, 2);
  assert.ok(fitted.length >= 1);
  for (const piece of fitted) assert.equal(originOf(piece), 'offset-fit');

  // Lines and circular arcs offset exactly, and must stay unmarked: `origin` means
  // "this is an approximation".
  assert.equal(originOf(offsetSegment(SEGS.line, 2)[0]), undefined);
  assert.equal(originOf(offsetSegment(SEGS.arc, 2)[0]), undefined);
});
