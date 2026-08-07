import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  boundingCircle,
  boundingRect,
  boundingSquare,
  boundingEllipse,
  boundingRoundRect,
  boundingTrapezoid,
  roundRectPath,
  trapezoidPath,
  rectPath,
  circlePath,
  ellipsePath,
} from '../../src/core/fit.js';
import { convexHullPoints } from '../../src/core/hull.js';
import { parsePath } from '../../src/io/svg.js';
import { vec2 } from '../../src/core/vec2.js';
import { pathArea } from '../../src/core/area.js';
import { validatePath } from '../../src/core/path.js';
import { pointAt } from '../../src/core/segment.js';
import { pathBoundingBox } from '../../src/core/path.js';

const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;
const area = (p) => Math.abs(pathArea(p));

// Every hull point must be inside the volume, within slack.
function encloses(pts, inside, slack = 1e-9) {
  return pts.every((p) => inside(p, slack));
}

const inCircle = (c) => (p, slack) => Math.hypot(p.x - c.center.x, p.y - c.center.y) <= c.radius + slack;
const inRect = (r) => (p, slack) => {
  const co = Math.cos(-r.angle);
  const si = Math.sin(-r.angle);
  const cx = p.x - r.center.x;
  const cy = p.y - r.center.y;
  const u = cx * co - cy * si;
  const v = cx * si + cy * co;
  return Math.abs(u) <= r.width / 2 + slack && Math.abs(v) <= r.height / 2 + slack;
};
// The ellipse's slack is *relative*, matching Khachiyan's relative convergence criterion:
// an absolute margin on the radii means something different at every scale.
const inEllipse = (e) => (p, rel) => {
  const co = Math.cos(-e.angle);
  const si = Math.sin(-e.angle);
  const cx = p.x - e.center.x;
  const cy = p.y - e.center.y;
  const u = cx * co - cy * si;
  const v = cx * si + cy * co;
  return (u / e.rx) ** 2 + (v / e.ry) ** 2 <= 1 + Math.max(rel, 1e-9);
};

const SHAPES = {
  square: 'M0 0 L10 0 L10 10 L0 10 Z',
  // An exact 8 × 2.5 rectangle rotated by atan2(3,4) — the 3-4-5 triangle keeps every
  // corner rational, so "the fit equals the bar" is an exact claim rather than a rounded
  // one. Area is exactly 20.
  rotatedBar: 'M0 0 L6.4 4.8 L4.9 6.8 L-1.5 2 Z',
  circle: 'M0 5 A5 5 0 0 1 10 5 A5 5 0 0 1 0 5 Z',
  ellipse: 'M0 4 A8 4 0 0 1 16 4 A8 4 0 0 1 0 4 Z',
  triangle: 'M0 0 L10 0 L3 8 Z',
  curvy: 'M0 0 C4 12 12 -6 16 4 L8 9 Z',
  L: 'M0 0 L10 0 L10 4 L4 4 L4 10 L0 10 Z',
};

// --- minimum enclosing circle ------------------------------------------------------------

test('boundingCircle encloses everything and is minimal', () => {
  for (const [name, d] of Object.entries(SHAPES)) {
    const p = parsePath(d);
    const pts = convexHullPoints(p, { tolerance: 1e-5 });
    const c = boundingCircle(p, { tolerance: 1e-5 });
    assert.ok(encloses(pts, inCircle(c), 1e-7), `${name}: a hull point escaped`);
    // Minimal: shrinking by any margin must leave something outside.
    const shrunk = { center: c.center, radius: c.radius * (1 - 1e-6) - 1e-9 };
    assert.ok(!encloses(pts, inCircle(shrunk), 0), `${name}: circle is not tight`);
  }
});

test('boundingCircle of a circle is that circle', () => {
  const c = boundingCircle(parsePath(SHAPES.circle), { tolerance: 1e-6 });
  assert.ok(close(c.center.x, 5, 1e-4) && close(c.center.y, 5, 1e-4));
  assert.ok(close(c.radius, 5, 1e-4), `radius ${c.radius}`);
});

test('boundingCircle of a square is its circumcircle', () => {
  const c = boundingCircle(parsePath(SHAPES.square));
  assert.ok(close(c.center.x, 5, 1e-9) && close(c.center.y, 5, 1e-9));
  assert.ok(close(c.radius, Math.hypot(5, 5), 1e-9));
});

test('boundingCircle handles degenerate input', () => {
  assert.equal(boundingCircle({ subpaths: [], fillRule: 'nonzero' }), null);
  const two = boundingCircle([vec2(0, 0), vec2(4, 0)]);
  assert.ok(close(two.radius, 2) && close(two.center.x, 2));
  const one = boundingCircle([vec2(3, 7)]);
  assert.ok(close(one.radius, 0));
});

test('boundingCircle is deterministic across runs', () => {
  // Welzl shuffles; a seeded shuffle keeps a golden corpus meaningful.
  const p = parsePath(SHAPES.curvy);
  const a = boundingCircle(p, { tolerance: 1e-5 });
  const b = boundingCircle(p, { tolerance: 1e-5 });
  assert.deepEqual(a, b);
});

// --- rotating calipers -------------------------------------------------------------------

test('boundingRect encloses, and beats every sampled angle', () => {
  for (const [name, d] of Object.entries(SHAPES)) {
    const p = parsePath(d);
    const pts = convexHullPoints(p, { tolerance: 1e-5 });
    const r = boundingRect(p, { tolerance: 1e-5 });
    assert.ok(encloses(pts, inRect(r), 1e-7), `${name}: a hull point escaped`);
    // Brute force over a fine angle sweep — the calipers must be at least as good.
    let bestSampled = Infinity;
    for (let i = 0; i < 2000; i++) {
      const a = (Math.PI * i) / 2000;
      const co = Math.cos(a);
      const si = Math.sin(a);
      let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
      for (const q of pts) {
        const u = q.x * co + q.y * si;
        const v = -q.x * si + q.y * co;
        minU = Math.min(minU, u); maxU = Math.max(maxU, u);
        minV = Math.min(minV, v); maxV = Math.max(maxV, v);
      }
      bestSampled = Math.min(bestSampled, (maxU - minU) * (maxV - minV));
    }
    assert.ok(r.area <= bestSampled + 1e-6, `${name}: ${r.area} worse than sampled ${bestSampled}`);
  }
});

test('boundingRect of an axis-aligned square is that square', () => {
  const r = boundingRect(parsePath(SHAPES.square));
  assert.ok(close(r.area, 100, 1e-9));
  assert.ok(close(Math.min(r.width, r.height), 10, 1e-9));
});

test('boundingRect finds the rotated bar flush with its long edge', () => {
  // An 8×2.67 bar rotated to ~37°: the minimum rectangle is the bar itself.
  const r = boundingRect(parsePath(SHAPES.rotatedBar));
  assert.ok(close(r.area, 20, 1e-9), `rect ${r.area} vs the bar's exact 20`);
  assert.ok(close(Math.max(r.width, r.height), 8, 1e-9));
  assert.ok(close(Math.min(r.width, r.height), 2.5, 1e-9));
  // …and it beats the axis-aligned box by a wide margin.
  const box = pathBoundingBox(parsePath(SHAPES.rotatedBar));
  assert.ok(r.area < (box.maxX - box.minX) * (box.maxY - box.minY) * 0.75);
});

test('minimum-perimeter and minimum-area rectangles can differ', () => {
  const p = parsePath(SHAPES.triangle);
  const byArea = boundingRect(p, { by: 'area' });
  const byPerimeter = boundingRect(p, { by: 'perimeter' });
  assert.ok(byArea.area <= byPerimeter.area + 1e-9, 'the area fit wins on area');
  assert.ok(byPerimeter.perimeter <= byArea.perimeter + 1e-9, 'and the perimeter fit on perimeter');
  assert.throws(() => boundingRect(p, { by: 'diagonal' }), TypeError);
});

test('boundingSquare encloses and is not just the rectangle squared', () => {
  for (const [name, d] of Object.entries(SHAPES)) {
    const p = parsePath(d);
    const pts = convexHullPoints(p, { tolerance: 1e-5 });
    const sq = boundingSquare(p, { tolerance: 1e-5 });
    const asRect = { ...sq, width: sq.size, height: sq.size };
    assert.ok(encloses(pts, inRect(asRect), 1e-7), `${name}: a hull point escaped the square`);
    const r = boundingRect(p, { tolerance: 1e-5 });
    // The best square is never worse than making the best rectangle square.
    assert.ok(sq.size <= Math.max(r.width, r.height) + 1e-9, `${name}`);
  }
});

test('boundingSquare of a circle is the circumscribed square', () => {
  const sq = boundingSquare(parsePath(SHAPES.circle), { tolerance: 1e-6 });
  assert.ok(close(sq.size, 10, 1e-3), `size ${sq.size}`);
});

// --- minimum enclosing ellipse ------------------------------------------------------------

test('boundingEllipse encloses and reports its convergence', () => {
  for (const [name, d] of Object.entries(SHAPES)) {
    const p = parsePath(d);
    const pts = convexHullPoints(p, {});
    const e = boundingEllipse(p);
    assert.ok(e.converged, `${name} did not converge in ${e.iterations} iterations`);
    assert.equal(e.reason, 'tolerance', name);
    // The criterion is relative, so the enclosing allowance is too — twice the default
    // tolerance, since the normalized radius can sit at 1 + tol.
    assert.ok(encloses(pts, inEllipse(e), 4e-3), `${name}: a hull point escaped the ellipse`);
    assert.ok(e.rx >= e.ry - 1e-9, `${name}: axes should be ordered`);
  }
});

test('boundingEllipse of a circle is that circle', () => {
  const e = boundingEllipse(parsePath(SHAPES.circle), { hullTolerance: 1e-6 });
  assert.ok(close(e.rx, 5, 1e-3) && close(e.ry, 5, 1e-3), `${e.rx} × ${e.ry}`);
  assert.ok(close(e.center.x, 5, 1e-3) && close(e.center.y, 5, 1e-3));
});

test('boundingEllipse recovers a known ellipse', () => {
  const e = boundingEllipse(parsePath(SHAPES.ellipse), { hullTolerance: 1e-6 });
  assert.ok(close(e.rx, 8, 5e-3) && close(e.ry, 4, 5e-3), `${e.rx} × ${e.ry}`);
  assert.ok(close(Math.abs(Math.sin(e.angle)), 0, 1e-3), 'axis-aligned');
  // It beats the enclosing circle on area, which is the point of fitting an ellipse.
  const c = boundingCircle(parsePath(SHAPES.ellipse), { tolerance: 1e-5 });
  assert.ok(e.area < Math.PI * c.radius * c.radius);
});

test('boundingEllipse of a rotated bar follows the bar', () => {
  const e = boundingEllipse(parsePath(SHAPES.rotatedBar));
  assert.ok(e.rx > e.ry * 1.5, 'clearly elongated');
  const barAngle = Math.atan2(6, 8);
  const d = Math.abs(((e.angle - barAngle + Math.PI / 2) % Math.PI) - Math.PI / 2);
  assert.ok(d < 0.1, `ellipse angle ${e.angle} vs bar ${barAngle}`);
});

test('boundingEllipse reports non-convergence rather than pretending', () => {
  // Khachiyan's rate is linear, so an unreachable tolerance must be reported, not hidden.
  const e = boundingEllipse(parsePath(SHAPES.curvy), { tolerance: 1e-14, maxIterations: 3 });
  assert.equal(e.converged, false);
  assert.equal(e.reason, 'maxIterations');
  assert.equal(e.iterations, 3);
  // …and it still encloses, because every iterate is a valid enclosing ellipse.
  const pts = convexHullPoints(parsePath(SHAPES.curvy), {});
  assert.ok(encloses(pts, inEllipse(e), 2));
});

test('the ellipse separates its two tolerances', () => {
  // `hullTolerance` is how tightly the hull follows the curve; `tolerance` is how hard the
  // solver tries. Conflating them means asking for a better fit silently re-hulls.
  const p = parsePath(SHAPES.circle);
  const coarse = boundingEllipse(p, { hullTolerance: 1e-1 });
  const fine = boundingEllipse(p, { hullTolerance: 1e-6 });
  assert.ok(fine.area >= coarse.area - 1e-9, 'a tighter hull cannot shrink the bound');
  assert.ok(close(fine.rx, 5, 1e-3), `fine rx ${fine.rx}`);
});

// --- paths -----------------------------------------------------------------------------

test('the fitters render to well-formed paths', () => {
  const p = parsePath(SHAPES.curvy);
  const c = circlePath(boundingCircle(p));
  const r = rectPath(boundingRect(p));
  const e = ellipsePath(boundingEllipse(p));
  for (const [name, out] of Object.entries({ circle: c, rect: r, ellipse: e })) {
    assert.deepEqual(validatePath(out), [], name);
    assert.ok(area(out) > 0, name);
  }
  assert.ok(close(area(r), boundingRect(p).area, 1e-6));
  // Empty inputs render to empty paths rather than throwing.
  assert.deepEqual(circlePath(null).subpaths, []);
  assert.deepEqual(rectPath(null).subpaths, []);
  assert.deepEqual(ellipsePath(null).subpaths, []);
});

test('every volume contains the original curve, not just its hull', () => {
  const p = parsePath(SHAPES.curvy);
  const c = boundingCircle(p, { tolerance: 1e-5 });
  const r = boundingRect(p, { tolerance: 1e-5 });
  const e = boundingEllipse(p);
  for (const sp of p.subpaths) {
    for (const seg of sp.segments) {
      for (let k = 0; k <= 60; k++) {
        const q = pointAt(seg, k / 60);
        assert.ok(inCircle(c)(q, 1e-4), 'escaped the circle');
        assert.ok(inRect(r)(q, 1e-4), 'escaped the rectangle');
        assert.ok(inEllipse(e)(q, 4e-3), 'escaped the ellipse');
      }
    }
  }
});

// --- round rectangle & trapezoid ------------------------------------------------------

const inRoundRect = (rr) => (p, slack) => {
  const c = Math.cos(-rr.angle);
  const s = Math.sin(-rr.angle);
  const dx = p.x - rr.center.x;
  const dy = p.y - rr.center.y;
  const u = dx * c - dy * s;
  const v = dx * s + dy * c;
  const A = rr.width / 2 - rr.radius;
  const B = rr.height / 2 - rr.radius;
  const cu = Math.max(-A, Math.min(A, u));
  const cv = Math.max(-B, Math.min(B, v));
  return Math.hypot(u - cu, v - cv) <= rr.radius + slack;
};

test('boundingRoundRect encloses at its stated radius', () => {
  for (const [name, d] of Object.entries(SHAPES)) {
    const p = parsePath(d);
    const pts = convexHullPoints(p, {});
    const rr = boundingRoundRect(p, { radius: 1 });
    assert.equal(rr.radius, 1, name);
    assert.ok(encloses(pts, inRoundRect(rr), 1e-6), `${name}: a hull point escaped`);
  }
});

test('rounding the corners costs area on a sharp shape and saves it on a round one', () => {
  // A square's corners must be reached, so a rounded box has to grow; a circle sits
  // better in a rounded box than a sharp one. Both directions are the point.
  const sq = parsePath(SHAPES.square);
  assert.ok(boundingRoundRect(sq, { radius: 1 }).area > boundingRect(sq).area);
  const ci = parsePath(SHAPES.circle);
  assert.ok(boundingRoundRect(ci, { radius: 3 }).area < boundingRect(ci).area);
});

test('a zero radius degenerates to the exact rectangle', () => {
  const p = parsePath(SHAPES.triangle);
  const rr = boundingRoundRect(p, { radius: 0 });
  assert.ok(close(rr.area, boundingRect(p).area, 1e-9));
});

test('maxRadius caps the rounding against the fitted size', () => {
  const p = parsePath(SHAPES.square);
  const rr = boundingRoundRect(p, { maxRadius: 100 });
  assert.ok(rr.radius <= Math.min(rr.width, rr.height) / 2 + 1e-9, `radius ${rr.radius}`);
  assert.ok(rr.radius > 0);
});

test('boundingTrapezoid encloses and beats the rectangle on tapered shapes', () => {
  for (const [name, d] of Object.entries(SHAPES)) {
    const p = parsePath(d);
    const tz = boundingTrapezoid(p, {});
    assert.ok(tz !== null, name);
    const hull = convexHullPoints(p, {});
    const poly = trapezoidPath(tz);
    assert.deepEqual(validatePath(poly), [], name);
    for (const q of hull) {
      assert.ok(containsTrapezoid(tz, q, 1e-6), `${name}: a hull point escaped the trapezoid`);
    }
    // A trapezoid is a superset of the rectangle family, so it can never be worse.
    assert.ok(tz.area <= boundingRect(p).area + 1e-6, `${name}: ${tz.area}`);
  }
});

test('the minimal trapezoid of a triangle is the triangle itself', () => {
  // A triangle is a degenerate trapezoid with a zero-length top, so the fit is exact.
  const tri = parsePath(SHAPES.triangle);
  const tz = boundingTrapezoid(tri, {});
  assert.ok(close(tz.area, area(tri), 1e-6), `${tz.area} vs ${area(tri)}`);
  assert.ok(Math.min(tz.top, tz.bottom) < 1e-6, 'one parallel side collapses');
});

test('a fixed orientation constrains the trapezoid', () => {
  const p = parsePath(SHAPES.curvy);
  const free = boundingTrapezoid(p, {});
  const fixed = boundingTrapezoid(p, { orientation: 0 });
  assert.ok(fixed !== null);
  assert.ok(free.area <= fixed.area + 1e-9, 'the free sweep cannot be worse');
});

test('the round rect and trapezoid render to well-formed paths', () => {
  const p = parsePath(SHAPES.curvy);
  const rr = roundRectPath(boundingRoundRect(p, { radius: 1.5 }));
  assert.deepEqual(validatePath(rr), []);
  assert.ok(rr.subpaths[0].segments.some((s) => s.type === 'arc'), 'true arcs at the corners');
  assert.deepEqual(validatePath(trapezoidPath(boundingTrapezoid(p, {}))), []);
  assert.deepEqual(roundRectPath(null).subpaths, []);
  assert.deepEqual(trapezoidPath(null).subpaths, []);
});

// Point-in-trapezoid by its four corners, with slack.
function containsTrapezoid(tz, q, slack) {
  const c = tz.corners;
  for (let i = 0; i < 4; i++) {
    const a = c[i];
    const b = c[(i + 1) % 4];
    const cross = (b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x);
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > 1e-12 && cross / len < -slack) return false;
  }
  return true;
}
