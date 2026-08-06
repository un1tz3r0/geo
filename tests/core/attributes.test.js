import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Attr from '../../src/core/attributes.js';
import { attrsOf, originOf } from '../../src/core/attributes.js';
import * as A from '../../src/core/affine.js';
import { vec2 } from '../../src/core/vec2.js';
import { line } from '../../src/core/segment.js';
import { parsePath } from '../../src/io/svg.js';
import { subpathArea, pathArea, interiorSideOf, withInteriorSide, inheritInteriorSide, outwardSign } from '../../src/core/area.js';
import { offsetPath } from '../../src/core/offset.js';
import { transformPath, scaling } from '../../src/core/affine.js';
import { linearizePath } from '../../src/core/linearize.js';
import { stroke } from '../../src/core/stroke.js';
import { filletPath, chamferPath } from '../../src/core/corner-ops.js';
import { cutPath } from '../../src/core/cut.js';
import { union } from '../../src/core/boolean.js';
import { spiroToPath } from '../../src/spiro/spiro.js';

const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;

// --- the value model ---------------------------------------------------------------------

test('attributes are self-describing {type, value, propagate}', () => {
  const a = Attr.length(4);
  assert.equal(a.type, Attr.LENGTH);
  assert.equal(a.value, 4);
  assert.equal(a.propagate, Attr.CONSTANT, 'constant is the default');
  assert.ok(Attr.isAttr(a));
  assert.ok(!Attr.isAttr(4));
  assert.ok(!Attr.isAttr({ type: 'nonsense', value: 1 }));
});

test('construction validates type, value shape, and propagation', () => {
  assert.throws(() => Attr.attr('furlong', 1), TypeError);
  assert.throws(() => Attr.attr(Attr.LENGTH, 1, { propagate: 'maybe' }), TypeError);
  assert.throws(() => Attr.side('sideways'), TypeError);
  assert.throws(() => Attr.length('four'), TypeError);
  assert.throws(() => Attr.point(4), TypeError);
  assert.deepEqual(Attr.side('left').value, 'left');
});

test('withAttrs merges, copies, and removes', () => {
  const seg = line(vec2(0, 0), vec2(1, 0));
  const a = Attr.withAttrs(seg, { w: Attr.length(2) });
  assert.equal(a.attrs.w.value, 2);
  assert.equal('attrs' in seg, false, 'input untouched');

  const b = Attr.withAttrs(a, { tag: Attr.invariant('x') });
  assert.deepEqual(Object.keys(b.attrs).sort(), ['tag', 'w']);

  const c = Attr.withAttrs(b, { w: undefined, tag: undefined });
  assert.equal('attrs' in c, false, 'emptied out entirely');
  assert.throws(() => Attr.withAttrs(seg, { w: 2 }), TypeError, 'bare values refused');
});

test('valuesOf unwraps for readers', () => {
  const attrs = { w: Attr.length(3), tag: Attr.invariant('fillet') };
  assert.deepEqual(Attr.valuesOf(attrs), { w: 3, tag: 'fillet' });
  assert.deepEqual(Attr.valuesOf(undefined), {});
});

test('DROP propagation removes an attribute through a cut; CONSTANT survives', () => {
  const attrs = {
    keep: Attr.length(2),
    lose: Attr.length(2, { propagate: Attr.DROP }),
  };
  assert.deepEqual(Object.keys(Attr.propagateThroughCut(attrs)), ['keep']);
  const allDropped = { lose: Attr.invariant(1, { propagate: Attr.DROP }) };
  assert.equal(Attr.propagateThroughCut(allDropped), undefined);
});

// --- covariance under transform ----------------------------------------------------------

test('invariant attributes never change', () => {
  const a = Attr.invariant('fillet');
  for (const m of [A.scaling(3), A.scaling(2, 5), A.rotation(1), A.scaling(-1, 1)]) {
    assert.deepEqual(A.transformAttribute(a, m), a);
  }
});

test('lengths scale by σ under a similarity and are dropped under anisotropy', () => {
  const a = Attr.length(4);
  assert.equal(A.transformAttribute(a, A.scaling(3)).value, 12);
  assert.equal(A.transformAttribute(a, A.composeAll([A.rotation(1), A.scaling(2.5)])).value, 10);
  assert.equal(A.transformAttribute(a, A.scaling(2, 5)), undefined, 'no scalar is correct');
  assert.equal(A.transformAttribute(a, A.skewX(0.4)), undefined);
  // a mirror is still a similarity — a length stays positive
  assert.equal(A.transformAttribute(a, A.scaling(-3, 3)).value, 12);
});

test('areas scale by |det| under ANY affine — no similarity needed', () => {
  // The asymmetry with `length` is the point: an area is well defined under a skew,
  // a length is not.
  const a = Attr.area(6);
  assert.equal(A.transformAttribute(a, A.scaling(3)).value, 54);
  assert.equal(A.transformAttribute(a, A.scaling(2, 5)).value, 60);
  assert.equal(A.transformAttribute(a, A.skewX(0.9)).value, 6, 'a skew preserves area');
  assert.equal(A.transformAttribute(a, A.scaling(-2, 3)).value, 36, 'magnitude, not sign');
});

test('a subtended angle survives a similarity, flips under a mirror, dies under skew', () => {
  const a = Attr.angle(0.5);
  assert.equal(A.transformAttribute(a, A.scaling(7)).value, 0.5);
  assert.equal(A.transformAttribute(a, A.rotation(2)).value, 0.5);
  assert.equal(A.transformAttribute(a, A.scaling(-1, 1)).value, -0.5);
  assert.equal(A.transformAttribute(a, A.skewY(0.3)), undefined);
});

test('an absolute direction maps under any invertible affine', () => {
  assert.ok(close(A.transformAttribute(Attr.direction(0), A.rotation(Math.PI / 2)).value, Math.PI / 2));
  // under scale(1,2) the 45° direction tips toward the y axis: atan2(2,1)
  const got = A.transformAttribute(Attr.direction(Math.PI / 4), A.scaling(1, 2)).value;
  assert.ok(close(got, Math.atan2(2, 1)));
  assert.notEqual(A.transformAttribute(Attr.direction(0.3), A.skewX(0.5)), undefined);
});

test('points, vectors and normals each use their own rule', () => {
  const m = A.compose(A.translation(100, 0), A.scaling(2, 1));
  assert.deepEqual(A.transformAttribute(Attr.point(vec2(1, 1)), m).value, { x: 102, y: 1 });
  assert.deepEqual(A.transformAttribute(Attr.vector(vec2(1, 1)), m).value, { x: 2, y: 1 });
  // a normal uses the inverse transpose: (−1,1) → normalized (−1,2), not (−2,2)
  const n = A.transformAttribute(Attr.normal(vec2(-1, 1)), m).value;
  const k = 1 / Math.hypot(1, 2);
  assert.ok(close(n.x, -k) && close(n.y, 2 * k));
});

test('a side flips under a mirror — the rule a hand-rolled version forgets', () => {
  const s = Attr.side('left');
  assert.equal(A.transformAttribute(s, A.rotation(1)).value, 'left');
  assert.equal(A.transformAttribute(s, A.scaling(3)).value, 'left');
  assert.equal(A.transformAttribute(s, A.scaling(-1, 1)).value, 'right');
  assert.equal(A.transformAttribute(s, A.scaling(1, -1)).value, 'right');
  assert.equal(A.transformAttribute(s, A.scaling(-1, -1)).value, 'left', 'two flips = rotation');
});

test('transformAttributes reports what it had to drop', () => {
  const attrs = {
    w: Attr.length(4),
    tag: Attr.invariant('x'),
    a: Attr.area(6),
  };
  const same = A.transformAttributes(attrs, A.scaling(2));
  assert.deepEqual(same.dropped, []);
  assert.equal(same.attrs.w.value, 8);
  assert.equal(same.attrs.a.value, 24);

  const skewed = A.transformAttributes(attrs, A.scaling(2, 5));
  assert.deepEqual(skewed.dropped, ['w']);
  assert.equal(skewed.attrs.a.value, 60, 'the area still maps');
  assert.equal('w' in skewed.attrs, false);
  assert.equal(A.transformAttributes(undefined, A.scaling(2)).attrs, undefined);
});

// --- attributes riding on geometry -------------------------------------------------------

test('transformSegment carries typed attributes through', () => {
  const seg = Attr.withAttrs(line(vec2(0, 0), vec2(1, 0)), {
    strokeWidth: Attr.length(4),
    interior: Attr.side('left'),
    origin: Attr.invariant('stroke'),
  });
  const got = A.transformSegment(seg, A.composeAll([A.rotation(0.5), A.scaling(2)]));
  assert.equal(got.attrs.strokeWidth.value, 8);
  assert.equal(got.attrs.interior.value, 'left');
  assert.equal(got.attrs.origin.value, 'stroke');

  const mirrored = A.transformSegment(seg, A.scaling(-2, 2));
  assert.equal(mirrored.attrs.strokeWidth.value, 8);
  assert.equal(mirrored.attrs.interior.value, 'right', 'mirroring swaps which side is inside');

  const sheared = A.transformSegment(seg, A.scaling(2, 5));
  assert.equal('strokeWidth' in sheared.attrs, false);
  assert.equal(sheared.attrs.interior.value, 'left');
});

test('subpath- and path-domain attributes transform too', () => {
  const p = parsePath('M0 0 L10 0 L10 10 Z');
  const withSub = {
    ...p,
    attrs: { title: Attr.invariant('outer') },
    subpaths: [{ ...p.subpaths[0], attrs: { interior: Attr.side('left'), w: Attr.length(3) } }],
  };
  const got = A.transformPath(withSub, A.scaling(-2, 2));
  assert.equal(got.attrs.title.value, 'outer');
  assert.equal(got.subpaths[0].attrs.interior.value, 'right');
  assert.equal(got.subpaths[0].attrs.w.value, 6);
});

test("meta modes govern attributes as well", () => {
  const seg = Attr.withAttrs(line(vec2(0, 0), vec2(1, 0)), { w: Attr.length(4) });
  assert.equal(A.transformSegment(seg, A.scaling(2, 5), { meta: 'keep' }).attrs.w.value, 4);
  assert.equal(A.transformSegment(seg, A.scaling(2), { meta: 'drop' }).attrs, undefined);
});

test('geometry without attributes stays without attributes', () => {
  const got = A.transformSegment(line(vec2(0, 0), vec2(1, 0)), A.scaling(2));
  assert.equal('attrs' in got, false);
  assert.equal('attrs' in A.transformPath(parsePath('M0 0 L1 0'), A.scaling(2)), false);
});

// --- interior side: D-B resolved as an attribute (U3) ------------------------------------

test('a closed subpath knows its interior side from its own orientation', () => {
  const ccw = parsePath('M0 0 L10 0 L10 10 L0 10 Z'); // positive area
  const cw = parsePath('M0 0 L0 10 L10 10 L10 0 Z');
  assert.ok(subpathArea(ccw.subpaths[0]) > 0);
  assert.equal(interiorSideOf(ccw.subpaths[0]), 'left');
  assert.equal(interiorSideOf(cw.subpaths[0]), 'right');
  assert.equal(outwardSign(ccw.subpaths[0]), -1, 'left normal points inward here');
  assert.equal(outwardSign(cw.subpaths[0]), 1);
});

test('geometry outranks a stale tag on a closed subpath', () => {
  const ccw = parsePath('M0 0 L10 0 L10 10 L0 10 Z');
  const lying = withInteriorSide(ccw.subpaths[0], 'right');
  assert.equal(interiorSideOf(lying), 'left', 'orientation is the ground truth');
});

test('an open subpath has no derivable interior — it must be carried', () => {
  const open = parsePath('M0 0 L10 0 L10 10').subpaths[0];
  assert.equal(interiorSideOf(open), null);
  const tagged = withInteriorSide(open, 'right');
  assert.equal(interiorSideOf(tagged), 'right');
  assert.equal(outwardSign(tagged), 1);
  assert.equal(interiorSideOf(withInteriorSide(tagged, null)), null);
});

test('inheritInteriorSide carries closure information across an opening operation', () => {
  const closed = parsePath('M0 0 L10 0 L10 10 L0 10 Z').subpaths[0]; // interior left
  const opened = parsePath('M0 0 L10 0 L10 10').subpaths[0];
  assert.equal(interiorSideOf(inheritInteriorSide(opened, closed)), 'left');
});

test('the interior side survives a mirror by flipping — the whole point of typing it', () => {
  const open = withInteriorSide(parsePath('M0 0 L10 0 L10 10').subpaths[0], 'left');
  const p = { subpaths: [open], fillRule: 'nonzero' };
  const mirrored = A.transformPath(p, A.scaling(-1, 1));
  assert.equal(interiorSideOf(mirrored.subpaths[0]), 'right');
  // and a rotation leaves it alone
  assert.equal(interiorSideOf(A.transformPath(p, A.rotation(1.2)).subpaths[0]), 'left');
});

test('offsetPath outward grows the shape whichever way its boundary runs', () => {
  const ccw = parsePath('M0 0 L10 0 L10 10 L0 10 Z');
  const cw = parsePath('M0 0 L0 10 L10 10 L10 0 Z');
  const areaOf = (p) => Math.abs(pathArea(p));
  for (const [name, sq] of [['ccw', ccw], ['cw', cw]]) {
    const grown = offsetPath(sq, 2, { outward: true, join: 'miter' });
    const shrunk = offsetPath(sq, -2, { outward: true, join: 'miter' });
    assert.ok(areaOf(grown) > 100, `${name}: outward +2 grows (got ${areaOf(grown)})`);
    assert.ok(areaOf(shrunk) < 100, `${name}: outward −2 shrinks (got ${areaOf(shrunk)})`);
  }
  // Without `outward`, the raw left-normal convention still applies and the two
  // orientations go opposite ways — which is exactly the ambiguity `outward` removes.
  assert.ok(areaOf(offsetPath(ccw, 2, { join: 'miter' })) < 100);
  assert.ok(areaOf(offsetPath(cw, 2, { join: 'miter' })) > 100);
});

test('offsetting an open subpath honours its carried interior side', () => {
  const open = withInteriorSide(parsePath('M0 0 L10 0').subpaths[0], 'left');
  const p = { subpaths: [open], fillRule: 'nonzero' };
  // interior on the left → outward is the right normal → +2 moves to negative y
  const out = offsetPath(p, 2, { outward: true });
  assert.ok(out.subpaths[0].segments[0].p0.y < 0);
  // and the tag rides along to whatever comes next
  assert.equal(interiorSideOf(out.subpaths[0]), 'left');
});

// --- outAttrs: "set these on the geometry you produce" (U4) -------------------------------

test('every producer accepts outAttrs and stamps its output', () => {
  const tag = { batch: Attr.invariant('run-7') };
  const sq = parsePath('M0 0 L10 0 L10 10 L0 10 Z');
  const curvy = parsePath('M0 0 C2 6 8 6 10 0');
  const open = parsePath('M0 0 L60 0 L60 40');

  const stamped = {
    linearizePath: linearizePath(curvy, 0.1, { outAttrs: tag }),
    offsetPath: offsetPath(sq, 2, { outAttrs: tag }),
    'offsetPath (exact lines)': offsetPath(sq, 2, { outAttrs: tag, join: 'miter' }),
    stroke: stroke(open, { width: 6, outAttrs: tag }),
    filletPath: filletPath(sq, { radius: 2, outAttrs: tag }),
    chamferPath: chamferPath(sq, { chamfer: 2, outAttrs: tag }),
    cutPath: cutPath(sq, parsePath('M5 -5 L5 15'), { outAttrs: tag }),
    union: union(sq, parsePath('M5 5 L15 5 L15 15 L5 15 Z'), { outAttrs: tag }),
    transformPath: transformPath(sq, scaling(2), { outAttrs: tag }),
    spiroToPath: spiroToPath(
      {
        points: [
          { x: 0, y: 0, type: 'corner' },
          { x: 10, y: 0, type: 'corner' },
          { x: 5, y: 8, type: 'corner' },
        ],
        closed: true,
      },
      { outAttrs: tag },
    ),
  };
  for (const [name, pth] of Object.entries(stamped)) {
    const segs = pth.subpaths.flatMap((sp) => sp.segments);
    assert.ok(segs.length > 0, `${name} produced nothing`);
    for (const seg of segs) {
      assert.equal(attrsOf(seg).batch?.value, 'run-7', `${name} did not stamp a segment`);
    }
  }
});

test("an operation's own provenance wins over a caller's tag", () => {
  // The op describes what actually happened; a caller label must not overwrite it.
  const collide = { origin: Attr.invariant('mine'), extra: Attr.invariant('ok') };
  const flat = linearizePath(parsePath('M0 0 C2 6 8 6 10 0'), 0.1, { outAttrs: collide });
  const seg = flat.subpaths[0].segments[0];
  assert.equal(originOf(seg), 'flatten', 'the op keeps its own origin');
  assert.equal(attrsOf(seg).extra.value, 'ok', 'non-colliding caller keys still land');
});

test('outAttrs must be typed, and omitting it changes nothing', () => {
  const sq = parsePath('M0 0 L10 0 L10 10 L0 10 Z');
  assert.throws(() => offsetPath(sq, 2, { outAttrs: { bad: 'plain string' } }), TypeError);
  const plain = offsetPath(sq, 2);
  for (const seg of plain.subpaths.flatMap((sp) => sp.segments)) {
    assert.equal(attrsOf(seg).batch, undefined);
  }
});

test('a stamped length still obeys its covariance class', () => {
  const stamped = stroke(parsePath('M0 0 L10 0'), {
    width: 4,
    outAttrs: { pen: Attr.length(4) },
  });
  const scaled = transformPath(stamped, scaling(3));
  assert.equal(attrsOf(scaled.subpaths[0].segments[0]).pen.value, 12);
  const sheared = transformPath(stamped, scaling(2, 5));
  assert.equal(attrsOf(sheared.subpaths[0].segments[0]).pen, undefined);
});
