import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  regularPolygon,
  star,
  roundedPolygon,
  spiral,
  cross,
  plus,
  arrow,
  chevron,
  tick,
  brace,
  dimensionLine,
} from '../../src/shapes/primitives.js';
import { pathArea } from '../../src/core/area.js';
import { validatePath } from '../../src/core/path.js';
import { containsPoint } from '../../src/core/winding.js';
import { pathBoundingBox } from '../../src/core/path.js';
import { pathLength, pointAtLength } from '../../src/core/sample.js';
import { vec2 } from '../../src/core/vec2.js';
import { pointAt } from '../../src/core/segment.js';

const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;
const area = (p) => Math.abs(pathArea(p));
const segCount = (p) => p.subpaths.reduce((n, sp) => n + sp.segments.length, 0);

// --- regular polygons ---------------------------------------------------------------------

test('regularPolygon: exact vertices, exact area, well formed', () => {
  const sq = regularPolygon(4, { radius: 1 });
  assert.deepEqual(validatePath(sq), []);
  assert.equal(segCount(sq), 4, 'the closing side is a real segment');
  assert.equal(sq.subpaths[0].closed, true);
  // Vertex 0 at angle 0.
  assert.ok(close(sq.subpaths[0].segments[0].p0.x, 1) && close(sq.subpaths[0].segments[0].p0.y, 0));
  // n·r²·sin(2π/n)/2
  for (const n of [3, 4, 5, 6, 12]) {
    const p = regularPolygon(n, { radius: 2 });
    assert.ok(close(area(p), (n * 4 * Math.sin((2 * Math.PI) / n)) / 2, 1e-9), `n=${n}`);
  }
});

test('regularPolygon: inscribed measures to the edge, not the vertex', () => {
  const n = 6;
  const apothem = 3;
  const p = regularPolygon(n, { radius: apothem, inscribed: true });
  // Every edge midpoint sits at exactly `apothem` from the centre.
  const segs = p.subpaths[0].segments;
  for (const s of segs) {
    const m = pointAt(s, 0.5);
    assert.ok(close(Math.hypot(m.x, m.y), apothem, 1e-9));
  }
});

test('regularPolygon: sideLength solves for the radius', () => {
  const p = regularPolygon(6, { sideLength: 2 });
  const s = p.subpaths[0].segments[0];
  assert.ok(close(Math.hypot(s.p1.x - s.p0.x, s.p1.y - s.p0.y), 2, 1e-9));
});

test('regularPolygon: rotation and centre move it rigidly', () => {
  const a = regularPolygon(5, { radius: 2 });
  const b = regularPolygon(5, { radius: 2, rotation: 0.7, center: vec2(10, -3) });
  assert.ok(close(area(a), area(b), 1e-9));
  // Checked against the vertices, not the bounding box: an odd polygon's bbox is not
  // centred on its centroid, so a bbox-centre assertion would be testing the wrong thing.
  for (const seg of b.subpaths[0].segments) {
    assert.ok(close(Math.hypot(seg.p0.x - 10, seg.p0.y + 3), 2, 1e-9));
  }
  // Vertex 0 sits at the requested rotation.
  const v0 = b.subpaths[0].segments[0].p0;
  assert.ok(close(Math.atan2(v0.y + 3, v0.x - 10), 0.7, 1e-9));
});

test('regularPolygon: validates n and radius', () => {
  assert.throws(() => regularPolygon(2, { radius: 1 }), RangeError);
  assert.throws(() => regularPolygon(4.5, { radius: 1 }), RangeError);
  assert.throws(() => regularPolygon(4, { radius: 0 }), RangeError);
  assert.throws(() => regularPolygon(4, { sideLength: -1 }), RangeError);
});

test('star: alternating radii, exact area', () => {
  const s = star(5, { outer: 2, inner: 1 });
  assert.deepEqual(validatePath(s), []);
  assert.equal(segCount(s), 10);
  // 2n triangles of (outer, inner) with apex angle π/n.
  assert.ok(close(area(s), 5 * 2 * 1 * Math.sin(Math.PI / 5), 1e-9));
  assert.ok(containsPoint(s, vec2(0, 0)));
  assert.ok(!containsPoint(s, vec2(1.9, 1.9)));
});

test('roundedPolygon: fillets reduce the area by the corner cut', () => {
  const sharp = regularPolygon(4, { radius: Math.SQRT2 }); // a 2×2 square on its corner
  const round = roundedPolygon(4, { radius: Math.SQRT2, rounding: 0.4 });
  assert.deepEqual(validatePath(round), []);
  assert.ok(area(round) < area(sharp));
  assert.ok(round.subpaths[0].segments.some((s) => s.type === 'arc'), 'true arcs, not cubics');
  // Square with four r-fillets: A − (4 − π)r².
  assert.ok(close(area(round), area(sharp) - (4 - Math.PI) * 0.16, 1e-9));
  // rounding 0 is the plain polygon
  assert.ok(close(area(roundedPolygon(4, { radius: 1, rounding: 0 })), area(regularPolygon(4, { radius: 1 }))));
});

// --- spiral -------------------------------------------------------------------------------

test('spiral: endpoints are exact and the deviation bound is met', () => {
  const tol = 1e-4;
  const s = spiral({ turns: 3, r0: 0.5, r1: 5, tolerance: tol });
  assert.deepEqual(validatePath(s), []);
  assert.equal(s.subpaths[0].closed, false);
  const segs = s.subpaths[0].segments;
  assert.ok(close(Math.hypot(segs[0].p0.x, segs[0].p0.y), 0.5, 1e-9), 'starts at r0');
  const last = segs[segs.length - 1];
  assert.ok(close(Math.hypot(last.p3.x, last.p3.y), 5, 1e-6), 'ends at r1');

  // Every sampled point sits on the true Archimedean spiral within the tolerance.
  const total = pathLength(s);
  for (let k = 0; k <= 200; k++) {
    const hit = pointAtLength(s, (total * k) / 200);
    const r = Math.hypot(hit.point.x, hit.point.y);
    const a = Math.atan2(hit.point.y, hit.point.x);
    // Recover the turn count from the radius, then check the angle agrees mod 2π.
    const u = (r - 0.5) / 4.5;
    const wantA = 2 * Math.PI * 3 * u;
    let d = ((a - wantA) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
    assert.ok(Math.abs(d) * r < 5e-3, `deviation ${Math.abs(d) * r} at r=${r}`);
  }
});

test('spiral: a tighter tolerance emits more segments, never a fixed count', () => {
  const coarse = spiral({ turns: 2, r0: 0.1, r1: 3, tolerance: 1e-2 });
  const fine = spiral({ turns: 2, r0: 0.1, r1: 3, tolerance: 1e-6 });
  assert.ok(segCount(fine) > segCount(coarse), `${segCount(fine)} vs ${segCount(coarse)}`);
});

test('spiral: logarithmic grows geometrically and needs a positive r0', () => {
  const s = spiral({ turns: 2, r0: 1, r1: 8, kind: 'logarithmic', tolerance: 1e-5 });
  assert.deepEqual(validatePath(s), []);
  const segs = s.subpaths[0].segments;
  const last = segs[segs.length - 1];
  assert.ok(close(Math.hypot(last.p3.x, last.p3.y), 8, 1e-4));
  // The defining property: log r is affine in the swept angle. Checked by sampling the
  // emitted curve and unwrapping, rather than by assuming arc-length position maps to
  // parameter — on a log spiral most of the length lives in the outer turns, so it does
  // not.
  const total = pathLength(s);
  let prevA = null;
  let swept = 0;
  const obs = [];
  for (let k = 0; k <= 120; k++) {
    const q = pointAtLength(s, (total * k) / 120).point;
    const a = Math.atan2(q.y, q.x);
    if (prevA !== null) {
      let d = a - prevA;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      swept += d;
    }
    prevA = a;
    obs.push([swept, Math.log(Math.hypot(q.x, q.y))]);
  }
  // ln r = ln r0 + (ln(r1/r0) / totalAngle) · swept
  const k = Math.log(8) / (2 * Math.PI * 2);
  for (const [sw, lr] of obs) {
    assert.ok(Math.abs(lr - (Math.log(1) + k * sw)) < 1e-3, `ln r off by ${lr - k * sw}`);
  }
  assert.throws(() => spiral({ kind: 'logarithmic', r0: 0, r1: 4 }), RangeError);
});

test('spiral: direction reverses the winding', () => {
  const ccw = spiral({ turns: 1, r0: 1, r1: 2, direction: 1, tolerance: 1e-4 });
  const cw = spiral({ turns: 1, r0: 1, r1: 2, direction: -1, tolerance: 1e-4 });
  const yOf = (p) => pointAtLength(p, pathLength(p) * 0.25).point.y;
  assert.ok(yOf(ccw) > 0 && yOf(cw) < 0);
});

test('spiral: validates its parameters', () => {
  assert.throws(() => spiral({ turns: 0 }), RangeError);
  assert.throws(() => spiral({ kind: 'fibonacci' }), TypeError);
  assert.throws(() => spiral({ r0: -1 }), RangeError);
});

// --- marks ---------------------------------------------------------------------------------

test('cross/plus: exact area and containment', () => {
  const p = plus({ length: 2, thickness: 1 });
  assert.deepEqual(validatePath(p), []);
  assert.equal(segCount(p), 16, 'four arms × four sides');
  // A plus of arm length L and thickness t: the 4 arms beyond the centre square, plus it.
  // arms reach to 2, the centre square is 1×1 → 4·(2−0.5)·1 + 1 = 7.
  assert.ok(close(area(p), 7, 1e-9), `area ${area(p)}`);
  assert.ok(containsPoint(p, vec2(0, 0)));
  assert.ok(containsPoint(p, vec2(1.8, 0)));
  assert.ok(!containsPoint(p, vec2(1.8, 1.8)));
});

test('cross: three arms works and rounding fillets it', () => {
  const three = cross({ arms: 3, length: 2, thickness: 0.6 });
  assert.deepEqual(validatePath(three), []);
  const rounded = cross({ arms: 4, length: 2, thickness: 1, rounding: 0.2 });
  assert.ok(rounded.subpaths[0].segments.some((s) => s.type === 'arc'));
  assert.ok(area(rounded) < area(plus({ length: 2, thickness: 1 })));
  assert.throws(() => cross({ arms: 1 }), RangeError);
  assert.throws(() => cross({ length: 1, thickness: 4 }), RangeError);
});

test('arrow: spans from→to with a head at the far end', () => {
  const a = arrow({ from: vec2(0, 0), to: vec2(10, 0), headLength: 3, headWidth: 4, tail: 1 });
  assert.deepEqual(validatePath(a), []);
  const box = pathBoundingBox(a);
  assert.ok(close(box.minX, 0) && close(box.maxX, 10));
  assert.ok(close(box.minY, -2) && close(box.maxY, 2), 'the head is the widest part');
  assert.ok(containsPoint(a, vec2(9, 0)), 'inside the head');
  assert.ok(!containsPoint(a, vec2(9, 1.5)), 'the head tapers');
  assert.ok(containsPoint(a, vec2(2, 0)) && !containsPoint(a, vec2(2, 1)), 'the shaft is thin');
});

test('arrow: works on a diagonal and refuses a zero span', () => {
  const a = arrow({ from: vec2(1, 1), to: vec2(4, 5) });
  assert.deepEqual(validatePath(a), []);
  assert.ok(area(a) > 0);
  assert.throws(() => arrow({ from: vec2(1, 1), to: vec2(1, 1) }), RangeError);
});

test('chevron and tick are open marks', () => {
  const c = chevron({ size: 2, angle: Math.PI / 2 });
  assert.equal(c.subpaths[0].closed, false);
  assert.equal(segCount(c), 2);
  assert.ok(close(pathLength(c), 4, 1e-9));

  const t = tick({ length: 3, rotation: 0 });
  assert.equal(segCount(t), 1);
  assert.ok(close(pathLength(t), 3, 1e-9));
  const centred = tick({ at: vec2(5, 0), length: 2, rotation: 0, center: true });
  assert.ok(close(centred.subpaths[0].segments[0].p0.x, 4, 1e-9));
});

test('brace: curly bulges to its depth, square is a bracket', () => {
  const curly = brace({ from: vec2(0, 0), to: vec2(0, 10), depth: 2 });
  assert.deepEqual(validatePath(curly), []);
  assert.equal(segCount(curly), 2);
  assert.ok(curly.subpaths[0].segments.every((s) => s.type === 'cubic'));
  // The spike sits at mid-span, out at the full depth.
  const mid = pointAtLength(curly, pathLength(curly) / 2).point;
  assert.ok(close(Math.abs(mid.x), 2, 1e-6), `spike at ${mid.x}`);

  const sq = brace({ from: vec2(0, 0), to: vec2(0, 10), depth: 2, kind: 'square' });
  assert.equal(segCount(sq), 3);
  assert.ok(sq.subpaths[0].segments.every((s) => s.type === 'line'));
  assert.throws(() => brace({ kind: 'wavy' }), TypeError);
});

test('dimensionLine: shaft, heads and extension lines', () => {
  const d = dimensionLine({
    from: vec2(0, 0), to: vec2(20, 0), offset: 5, extension: 1, gap: 0.5, headLength: 2, headWidth: 1.4,
  });
  assert.deepEqual(validatePath(d), []);
  // two extension lines + the shaft + two arrowheads
  assert.equal(d.subpaths.length, 5);
  const heads = d.subpaths.filter((sp) => sp.closed);
  assert.equal(heads.length, 2);
  const box = pathBoundingBox(d);
  assert.ok(close(box.minX, 0) && close(box.maxX, 20));
  // The dimension line sits at the offset, the extensions run past it.
  assert.ok(box.maxY > 5);

  const plain = dimensionLine({ from: vec2(0, 0), to: vec2(10, 0), arrows: false });
  assert.equal(plain.subpaths.length, 1);
  assert.ok(close(pathLength(plain), 10, 1e-9));
  assert.throws(() => dimensionLine({ from: vec2(0, 0), to: vec2(0, 0) }), RangeError);
});
