// F10 — filleting a single corner.
//
// A fillet of radius r at the junction of segments A and B is the circle of radius r
// tangent to both, sitting on the inside of the turn, with the corner trimmed back to
// the two tangency points.
//
// The centre is where the two *inward offsets* meet — that is the whole idea, and it
// gives the solve for free in the cases that matter most: `offsetSegment` is exact for
// lines and circular arcs, and `intersectSegments` is closed-form for the line/line,
// line/arc and arc/arc pairs, so a corner between straight or circular neighbours is
// solved exactly by the seed alone, with no iteration. There is deliberately no separate
// "closed form for line/line" branch: it would duplicate machinery that already answers
// the question exactly.
//
// For quad, cubic and elliptical neighbours the offset is a *fitted* chain (accurate to
// `FLATNESS`, not exact), so the seed is only approximate. Those get polished by Newton
// on the exact tangency system
//
//     F(ta, tb) = [A(ta) + d·N_A(ta)] − [B(tb) + d·N_B(tb)] = 0,      d = ±r
//
// whose Jacobian columns follow from the 2D Frenet relations (with the library's left
// normal and signed `curvatureAt`): d/dt [P + d·N] = (1 − d·κ)·P′. Polishing against the
// true curves rather than their approximations is what makes the result tangent to
// machine precision instead of merely fit-accurate.

import {
  pointAt,
  tangentAt,
  normalAt,
  curvatureAt,
  derivativeAt,
  nearestPoint,
  subsegment,
  arc,
  withMeta,
  startPoint,
  endPoint,
} from './segment.js';
import { offsetSegment } from './offset.js';
import { intersectSegments } from './intersections.js';
import { boundingBox } from './segment.js';
import { cross, dist } from './vec2.js';
import { EPS, EPS_COINCIDENT, FLATNESS } from './tolerance.js';

const NEWTON_ITERS = 24;

// Diagonal of a segment's bounding box — the local length scale used to turn absolute
// tolerances into something proportionate.
function segScale(seg) {
  const b = boundingBox(seg);
  return Math.max(Math.hypot(b.maxX - b.minX, b.maxY - b.minY), 1);
}

function fail(reason, extra = {}) {
  return { ok: false, reason, ...extra };
}

// Where the two inward offsets meet, nearest the corner. Returns null when they do not
// meet at all — which is what "this radius does not fit here" looks like geometrically.
function seedCenter(a, b, d, corner, tolerance) {
  const chainA = offsetSegment(a, d, tolerance);
  const chainB = offsetSegment(b, d, tolerance);
  if (chainA.length === 0 || chainB.length === 0) return null;

  let best = null;
  for (const sa of chainA) {
    for (const sb of chainB) {
      const { points } = intersectSegments(sa, sb);
      for (const h of points) {
        const dd = dist(h.point, corner);
        if (best === null || dd < best.dist) best = { point: h.point, dist: dd };
      }
    }
  }
  return best === null ? null : best.point;
}

// Newton on the tangency system. Returns the polished parameters, or null if it walks
// out of the segments or fails to converge.
function polish(a, b, d, ta0, tb0, tol) {
  let ta = ta0;
  let tb = tb0;
  for (let i = 0; i < NEWTON_ITERS; i++) {
    const pa = pointAt(a, ta);
    const na = normalAt(a, ta);
    const pb = pointAt(b, tb);
    const nb = normalAt(b, tb);
    const fx = pa.x + d * na.x - (pb.x + d * nb.x);
    const fy = pa.y + d * na.y - (pb.y + d * nb.y);
    if (Math.hypot(fx, fy) <= tol) return { ta, tb };

    // Columns of the Jacobian: (1 − d·κ)·P′ for each side, the second negated.
    const da = derivativeAt(a, ta);
    const db = derivativeAt(b, tb);
    const ka = 1 - d * curvatureAt(a, ta);
    const kb = 1 - d * curvatureAt(b, tb);
    const j11 = ka * da.x;
    const j21 = ka * da.y;
    const j12 = -kb * db.x;
    const j22 = -kb * db.y;
    const det = j11 * j22 - j12 * j21;
    if (Math.abs(det) < EPS) return null; // parallel offsets: no isolated solution
    const dta = (-fx * j22 + fy * j12) / det;
    const dtb = (-j11 * fy + j21 * fx) / det;
    ta += dta;
    tb += dtb;
    // A solution outside the segments means the fillet does not fit between them.
    if (ta < -EPS || ta > 1 + EPS || tb < -EPS || tb > 1 + EPS) return null;
    ta = Math.min(1, Math.max(0, ta));
    tb = Math.min(1, Math.max(0, tb));
  }
  return null;
}

/**
 * Fillet the corner where segment `a` ends and segment `b` begins.
 *
 * Returns the trimmed neighbours and the tangent arc between them, or a refusal with a
 * named `reason`. This is the single-corner primitive; the path-level operators (H5) add
 * corner selection, the shared trim budget, and the rest of the guard set.
 *
 * @param {object} a  the segment arriving at the corner
 * @param {object} b  the segment leaving it
 * @param {number} radius
 * @param {{tolerance?: number}} [opts]  `tolerance` is the offset-fit tolerance used for
 *   the seed (default `FLATNESS`); the returned tangency is polished well past it.
 * @returns {{ok:true, a:object, b:object, arc:object, ta:number, tb:number,
 *            center:{x,y}, radius:number, turn:number}
 *        | {ok:false, reason:string}}
 *   Refusals: `'bad-radius'`, `'not-adjacent'`, `'tangent-continuous'` (nothing turns
 *   here, so there is no corner to round), `'degenerate-neighbour'`, `'no-solution'`
 *   (the inward offsets never meet, or the tangency lands outside the neighbours — the
 *   geometric signature of a radius too large for the corner).
 */
export function filletCorner(a, b, radius, opts = {}) {
  if (typeof radius !== 'number' || !Number.isFinite(radius) || radius <= 0) {
    return fail('bad-radius');
  }
  const corner = endPoint(a);
  if (dist(corner, startPoint(b)) > EPS_COINCIDENT) return fail('not-adjacent');

  const tIn = tangentAt(a, 1);
  const tOut = tangentAt(b, 0);
  if (Math.hypot(tIn.x, tIn.y) <= EPS || Math.hypot(tOut.x, tOut.y) <= EPS) {
    return fail('degenerate-neighbour');
  }
  const turn = cross(tIn, tOut);
  if (Math.abs(turn) <= EPS) return fail('tangent-continuous');

  // The centre lies on the inside of the turn: a left turn puts it on the left normal.
  const d = turn > 0 ? radius : -radius;
  const tolerance = opts.tolerance ?? FLATNESS;
  const seed = seedCenter(a, b, d, corner, tolerance);
  if (seed === null) return fail('no-solution');

  const scale = Math.max(segScale(a), segScale(b));
  const solved = polish(
    a,
    b,
    d,
    nearestPoint(a, seed).t,
    nearestPoint(b, seed).t,
    EPS_COINCIDENT * scale,
  );
  if (solved === null) return fail('no-solution');

  const { ta, tb } = solved;
  const pa = pointAt(a, ta);
  const pb = pointAt(b, tb);
  const na = normalAt(a, ta);
  const center = { x: pa.x + d * na.x, y: pa.y + d * na.y };
  if (dist(pa, pb) <= EPS_COINCIDENT) return fail('no-solution'); // zero-length arc

  // The fillet arc bends the way the corner turns. Its sweep is π − interiorAngle < π,
  // so it is never the large arc.
  const filletArc = withMeta(arc(pa, pb, radius, radius, 0, false, turn > 0), {
    origin: 'fillet',
    radius,
  });

  return {
    ok: true,
    a: subsegment(a, 0, ta),
    b: subsegment(b, tb, 1),
    arc: filletArc,
    ta,
    tb,
    center,
    radius,
    turn,
  };
}
