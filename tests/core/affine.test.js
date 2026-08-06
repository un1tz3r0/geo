import * as Attr from '../../src/core/attributes.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../../src/core/affine.js';
import { vec2 } from '../../src/core/vec2.js';
import { line, cubic, arc, pointAt, withMeta } from '../../src/core/segment.js';
import { parsePath } from '../../src/io/svg.js';

const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;
const closePt = (p, q, tol = 1e-9) => close(p.x, q.x, tol) && close(p.y, q.y, tol);

test('constructors and the SVG matrix convention', () => {
  const p = vec2(2, 3);
  assert.deepEqual(A.applyPoint(A.IDENTITY, p), { x: 2, y: 3 });
  assert.deepEqual(A.applyPoint(A.translation(10, -1), p), { x: 12, y: 2 });
  assert.deepEqual(A.applyPoint(A.scaling(2, 3), p), { x: 4, y: 9 });
  // rotate +90° takes +x to +y (matching the library's CCW `perp` convention)
  const r = A.applyPoint(A.rotation(Math.PI / 2), vec2(1, 0));
  assert.ok(closePt(r, vec2(0, 1)));
  // skewX shears x by y
  assert.ok(closePt(A.applyPoint(A.skewX(Math.PI / 4), vec2(0, 2)), vec2(2, 2)));
  assert.ok(closePt(A.applyPoint(A.skewY(Math.PI / 4), vec2(2, 0)), vec2(2, 2)));
});

test('rotation about a center leaves the center fixed', () => {
  const c = vec2(5, -7);
  assert.ok(closePt(A.applyPoint(A.rotation(0.9, c), c), c));
});

test('compose applies the inner transform first', () => {
  const m = A.translation(10, 0);
  const n = A.scaling(2);
  const p = vec2(3, 4);
  assert.ok(closePt(A.applyPoint(A.compose(m, n), p), A.applyPoint(m, A.applyPoint(n, p))));
  // and that is not the same as the other order
  assert.ok(!closePt(A.applyPoint(A.compose(n, m), p), A.applyPoint(A.compose(m, n), p)));
});

test('composeAll composes outermost-first and is identity when empty', () => {
  const ms = [A.translation(1, 2), A.rotation(0.3), A.scaling(2, 5)];
  const p = vec2(-3, 8);
  let want = p;
  for (let i = ms.length - 1; i >= 0; i--) want = A.applyPoint(ms[i], want);
  assert.ok(closePt(A.applyPoint(A.composeAll(ms), p), want));
  assert.deepEqual(A.composeAll([]), A.IDENTITY);
});

test('invert round-trips points and throws on a singular map', () => {
  const m = A.composeAll([A.translation(4, -2), A.rotation(0.7), A.scaling(3, 0.5)]);
  const p = vec2(1.5, -6);
  assert.ok(closePt(A.applyPoint(A.invert(m), A.applyPoint(m, p)), p));
  assert.throws(() => A.invert(A.scaling(1, 0)), RangeError);
  assert.equal(A.isInvertible(A.scaling(1, 0)), false);
});

test('vectors ignore translation; normals use the inverse transpose', () => {
  const m = A.compose(A.translation(100, 100), A.scaling(2, 1));
  assert.ok(closePt(A.applyVector(m, vec2(1, 0)), vec2(2, 0)));

  // A line of slope 1 has normal (−1,1)/√2. Scaling x by 2 makes the line slope 1/2,
  // whose normal is (−1,2)/√5 — which is NOT the scaled normal (−2,2).
  const n = A.applyNormal(m, vec2(-1, 1));
  const want = 1 / Math.hypot(1, 2);
  assert.ok(closePt(n, vec2(-want, 2 * want)));
  // the naive (wrong) answer would be the normalized (−2, 2)
  assert.ok(!closePt(n, vec2(-Math.SQRT1_2, Math.SQRT1_2), 1e-6));
});

test('singular values are the extreme stretch factors', () => {
  const [s1, s2] = A.singularValues(A.scaling(3, 0.5));
  assert.ok(close(s1, 3) && close(s2, 0.5));
  // rotation is an isometry
  const [r1, r2] = A.singularValues(A.rotation(1.2));
  assert.ok(close(r1, 1) && close(r2, 1));
  // and they are invariant under pre/post rotation
  const m = A.composeAll([A.rotation(0.4), A.scaling(3, 0.5), A.rotation(-1.1)]);
  const [t1, t2] = A.singularValues(m);
  assert.ok(close(t1, 3) && close(t2, 0.5));
});

test('classify names the narrowest class', () => {
  assert.equal(A.classify(A.IDENTITY).kind, 'identity');
  assert.equal(A.classify(A.translation(3, 4)).kind, 'translation');
  assert.equal(A.classify(A.rotation(0.5)).kind, 'rigid');
  assert.equal(A.classify(A.compose(A.translation(1, 1), A.rotation(0.5))).kind, 'rigid');
  assert.equal(A.classify(A.scaling(2)).kind, 'similarity');
  assert.equal(A.classify(A.scaling(2, 3)).kind, 'affine');
  assert.equal(A.classify(A.skewX(0.3)).kind, 'affine');
  assert.equal(A.classify(A.scaling(1, 0)).kind, 'degenerate');
});

test('mirror is reported independently of kind', () => {
  const flip = A.scaling(-1, 1);
  const c = A.classify(flip);
  assert.equal(c.kind, 'rigid', 'a reflection is still an isometry');
  assert.equal(c.mirror, true);
  assert.ok(c.determinant < 0);
  assert.equal(A.classify(A.rotation(0.5)).mirror, false);
});

test('shape-preserving is exactly the similarities', () => {
  assert.ok(A.isShapePreserving(A.composeAll([A.translation(9, 2), A.rotation(1), A.scaling(4)])));
  assert.ok(A.isShapePreserving(A.scaling(-3, 3)), 'mirror + uniform scale still preserves shape');
  assert.ok(!A.isShapePreserving(A.scaling(2, 3)));
  assert.ok(!A.isShapePreserving(A.skewY(0.2)));
  assert.equal(A.classify(A.scaling(4)).scale, 4);
  assert.equal(A.classify(A.scaling(2, 3)).scale, null);
  assert.ok(close(A.classify(A.scaling(2, 3)).anisotropy, 1.5));
});

test('isAffine is a validity check, not a shape question', () => {
  assert.ok(A.isAffine(A.skewX(0.4)), 'a skew is affine');
  assert.ok(!A.isAffine(A.affine(NaN, 0, 0, 1, 0, 0)));
  assert.ok(!A.isAffine(A.affine(1, 0, 0, Infinity, 0, 0)));
});

// --- geometry ---------------------------------------------------------------------------

test('Béziers transform by their control points', () => {
  const m = A.composeAll([A.translation(3, -4), A.rotation(0.6), A.scaling(2, 5)]);
  const c = cubic(vec2(0, 0), vec2(1, 3), vec2(4, 3), vec2(5, 0));
  const got = A.transformSegment(c, m);
  assert.equal(got.type, 'cubic');
  // affine invariance: transforming then evaluating equals evaluating then transforming
  for (const t of [0, 0.25, 0.5, 0.9, 1]) {
    assert.ok(closePt(pointAt(got, t), A.applyPoint(m, pointAt(c, t)), 1e-9));
  }
});

test('arcs stay arcs, exactly, under a similarity', () => {
  // An exact semicircle — the shape `<circle>`/`<ellipse>` conversion produces. It is
  // also the worst-conditioned case for SVG's endpoint parameterization: when the chord
  // equals the diameter, `arcCenter` recovers the center through a square root of a
  // quantity that vanishes, so ~1e-16 of endpoint noise surfaces as ~1e-7 of position.
  // That is a property of the representation, not of the transform; the skew and mirror
  // cases below hold to 1e-8 because their chords are not diameters.
  const a = arc(vec2(0, 0), vec2(10, 0), 5, 5, 0, false, true);
  const m = A.composeAll([A.translation(-3, 7), A.rotation(0.9), A.scaling(2)]);
  const got = A.transformSegment(a, m);
  assert.equal(got.type, 'arc');
  assert.ok(close(got.rx, 10) && close(got.ry, 10), 'uniform scale doubles both radii');
  for (const t of [0, 0.2, 0.5, 0.75, 1]) {
    assert.ok(closePt(pointAt(got, t), A.applyPoint(m, pointAt(a, t)), 1e-6));
  }
});

test('a circle under a non-uniform scale becomes the right ellipse', () => {
  const semicircle = arc(vec2(-1, 0), vec2(1, 0), 1, 1, 0, false, true);
  const got = A.transformSegment(semicircle, A.scaling(3, 7));
  assert.equal(got.type, 'arc');
  // radii come back canonical (rx ≥ ry) with the major axis along y
  assert.ok(close(got.rx, 7) && close(got.ry, 3));
  assert.ok(close(Math.abs(Math.cos(got.xAxisRotation)), 0, 1e-9), 'major axis is vertical');
  for (const t of [0, 0.3, 0.5, 0.8, 1]) {
    assert.ok(closePt(pointAt(got, t), A.applyPoint(A.scaling(3, 7), pointAt(semicircle, t)), 1e-8));
  }
});

test('arcs survive a skew — the hard case for endpoint parameterization', () => {
  const a = arc(vec2(0, 0), vec2(6, 2), 4, 2.5, 0.4, true, false);
  const m = A.composeAll([A.skewX(0.5), A.scaling(1.3, 0.7), A.rotation(-0.8)]);
  const got = A.transformSegment(a, m);
  assert.equal(got.type, 'arc');
  for (const t of [0, 0.1, 0.35, 0.6, 0.85, 1]) {
    assert.ok(
      closePt(pointAt(got, t), A.applyPoint(m, pointAt(a, t)), 1e-8),
      `arc point mismatch at t=${t}`,
    );
  }
});

test('a mirror flips the sweep flag and still traces the same curve', () => {
  const a = arc(vec2(0, 0), vec2(4, 4), 4, 2, 0.3, false, true);
  const m = A.scaling(-1, 1);
  const got = A.transformSegment(a, m);
  assert.equal(got.sweep, !a.sweep);
  assert.equal(got.largeArc, a.largeArc);
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    assert.ok(closePt(pointAt(got, t), A.applyPoint(m, pointAt(a, t)), 1e-8));
  }
});

test('largeArc is preserved through an anisotropic map', () => {
  const a = arc(vec2(0, 0), vec2(2, 0), 3, 3, 0, true, true);
  const got = A.transformSegment(a, A.scaling(2, 0.4));
  assert.equal(got.largeArc, true);
  for (const t of [0, 0.5, 1]) {
    assert.ok(closePt(pointAt(got, t), A.applyPoint(A.scaling(2, 0.4), pointAt(a, t)), 1e-8));
  }
});

test('transformPath maps every subpath and keeps the fill rule', () => {
  const p = parsePath('M0 0 L10 0 L10 10 Z M2 2 L4 2 L4 4 Z');
  const got = A.transformPath({ ...p, fillRule: 'evenodd' }, A.translation(5, 5));
  assert.equal(got.subpaths.length, 2);
  assert.equal(got.fillRule, 'evenodd');
  assert.equal(got.subpaths[0].closed, true);
  assert.deepEqual(got.subpaths[0].segments[0].p0, { x: 5, y: 5 });
});

test('transformPath does not mutate its input', () => {
  const p = parsePath('M0 0 L10 0');
  A.transformPath(p, A.scaling(9));
  assert.deepEqual(p.subpaths[0].segments[0].p1, { x: 10, y: 0 });
});

test('a singular transform is refused rather than collapsing segment types', () => {
  assert.throws(() => A.transformPath(parsePath('M0 0 L10 5'), A.scaling(1, 0)), RangeError);
});

// --- provenance channels under transform -------------------------------------------------
//
// Since F22 there are two: untyped `meta`, carried verbatim, and typed `attrs`, which
// know their own covariance. The old behaviour — a hardcoded list of six "length-ish"
// meta key names that got rescaled — was removed rather than extended: it guessed right
// only for the names it knew and silently wrong for every other producer.

test('untyped meta is carried verbatim, never rescaled', () => {
  const seg = withMeta(line(vec2(0, 0), vec2(1, 0)), { origin: 'fillet', radius: 2, of: 'line' });
  const got = A.transformSegment(seg, A.composeAll([A.rotation(1), A.scaling(3)]));
  assert.equal(got.meta.radius, 2, 'an untyped number cannot be transformed correctly');
  assert.equal(got.meta.origin, 'fillet');
  assert.equal(got.meta.of, 'line');
  // …and it is not dropped under anisotropy either, because it never claimed to be a length
  assert.equal(A.transformSegment(seg, A.scaling(2, 5)).meta.radius, 2);
});

test('the typed channel is what tracks the geometry', () => {
  const seg = Attr.withAttrs(line(vec2(0, 0), vec2(1, 0)), {
    origin: Attr.invariant('fillet'),
    radius: Attr.length(2),
  });
  assert.equal(A.transformSegment(seg, A.scaling(3)).attrs.radius.value, 6);
  assert.equal('radius' in A.transformSegment(seg, A.scaling(2, 5)).attrs, false);
  assert.equal(A.transformSegment(seg, A.scaling(2, 5)).attrs.origin.value, 'fillet');
});

test('meta mode governs both channels', () => {
  const seg = Attr.withAttrs(withMeta(line(vec2(0, 0), vec2(1, 0)), { origin: 'fillet' }), {
    radius: Attr.length(2),
  });
  const kept = A.transformSegment(seg, A.scaling(2, 5), { meta: 'keep' });
  assert.equal(kept.attrs.radius.value, 2, 'keep bypasses the covariance rules');
  assert.equal(kept.meta.origin, 'fillet');
  const dropped = A.transformSegment(seg, A.scaling(3), { meta: 'drop' });
  assert.equal(dropped.meta, undefined);
  assert.equal(dropped.attrs, undefined);
});

test('segments without meta stay without meta', () => {
  const got = A.transformSegment(line(vec2(0, 0), vec2(1, 0)), A.scaling(2));
  assert.equal('meta' in got, false);
});
