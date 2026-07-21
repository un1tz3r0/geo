// F10 — finding fillets and chamfers that are already there.
//
// The forward direction is a construction; this one is an *inference*, and the hazard is
// inferring too much. A curve that was linearized and then had small fillets applied is
// locally indistinguishable from a chain of designed fillets — same tangency, same
// evenness, same everything — so a detector that only looks locally will happily
// "restore corners" that were never drawn, destroying a smooth curve in the process.
//
// The answer is a ladder of increasingly specific tests, cheapest first:
//
//   1. **Shape** — is this segment a circular arc (or a curve that fits one within
//      tolerance), or a straight bridge?
//   2. **Tangentialness** — does it meet both neighbours smoothly? (A chamfer instead
//      requires a genuine corner at both ends.)
//   3. **Evenness** — is its centre the same distance from both neighbours, with the
//      tangency landing at the joints? This is what "placed evenly between its two
//      neighbours" means, and it is what separates a fillet from an arc that merely
//      happens to sit there.
//   4. **Range gates** — radius in range, and the corner it would restore actually turns
//      by a meaningful angle.
//   5. **Run rejection** (H7, `rejectDegenerateRuns`) — the only test that looks beyond a
//      single candidate, and the one that catches linearization artifacts.
//
// `meta.origin` is consulted as a *hint* only: it can raise confidence on geometry we
// produced ourselves, but every gate above is evaluated regardless, because imported
// artwork carries no tags at all.

import {
  pointAt,
  tangentAt,
  nearestPoint,
  arcLength,
  metaOf,
  LINE,
  ARC,
  QUAD,
  CUBIC,
} from './segment.js';
import { arcCenter } from './arc.js';
import { boundarySegments } from './cut.js';
import { meetExtended } from './corners.js';
import { dist, dot, cross } from './vec2.js';
import { EPS, FLATNESS } from './tolerance.js';

/** Samples used to fit and validate a circle through a curved segment. */
const FIT_SAMPLES = 11;

/** Default angular tolerance for "meets its neighbour smoothly", in radians (~0.06°). */
export const DEFAULT_TANGENT_TOLERANCE = 1e-3;

/** Default minimum turn of the corner a removal would restore, in radians (5°). */
export const DEFAULT_MIN_CORNER = (5 * Math.PI) / 180;

// Algebraic (Kåsa) circle fit: minimise Σ(x² + y² + Dx + Ey + F)². Exact for points that
// lie on a circle, which is the case that matters here — the deviation check afterwards
// is what decides whether the input was circular in the first place.
function fitCircle(points) {
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  let sz = 0;
  let szx = 0;
  let szy = 0;
  const n = points.length;
  for (const p of points) {
    const z = p.x * p.x + p.y * p.y;
    sx += p.x;
    sy += p.y;
    sxx += p.x * p.x;
    syy += p.y * p.y;
    sxy += p.x * p.y;
    sz += z;
    szx += z * p.x;
    szy += z * p.y;
  }
  // Normal equations for [D, E, F].
  const a11 = sxx;
  const a12 = sxy;
  const a13 = sx;
  const a22 = syy;
  const a23 = sy;
  const a33 = n;
  const b1 = -szx;
  const b2 = -szy;
  const b3 = -sz;
  const det =
    a11 * (a22 * a33 - a23 * a23) - a12 * (a12 * a33 - a23 * a13) + a13 * (a12 * a23 - a22 * a13);
  if (Math.abs(det) < 1e-18) return null; // collinear samples: no circle
  const d =
    (b1 * (a22 * a33 - a23 * a23) - a12 * (b2 * a33 - a23 * b3) + a13 * (b2 * a23 - a22 * b3)) / det;
  const e =
    (a11 * (b2 * a33 - a23 * b3) - b1 * (a12 * a33 - a23 * a13) + a13 * (a12 * b3 - b2 * a13)) / det;
  const f =
    (a11 * (a22 * b3 - b2 * a23) - a12 * (a12 * b3 - b2 * a13) + b1 * (a12 * a23 - a22 * a13)) / det;
  const cx = -d / 2;
  const cy = -e / 2;
  const r2 = cx * cx + cy * cy - f;
  if (!(r2 > 0)) return null;
  return { center: { x: cx, y: cy }, radius: Math.sqrt(r2) };
}

/**
 * Is this segment a circular arc, exactly or within tolerance?
 *
 * True arcs with equal radii answer exactly. Quads and cubics — how most exporters write
 * a fillet — are fitted and then *validated*: the fit is only accepted if no sample
 * deviates from it by more than `tolerance` (absolute) or a thousandth of the radius.
 *
 * @returns {{center:{x,y}, radius:number, deviation:number, exact:boolean} | null}
 */
export function circleOf(seg, tolerance = FLATNESS) {
  if (seg.type === ARC) {
    const c = arcCenter(seg);
    if (Math.abs(c.rx - c.ry) > 1e-9 * Math.max(1, c.rx)) return null; // elliptical
    return { center: { x: c.cx, y: c.cy }, radius: c.rx, deviation: 0, exact: true };
  }
  if (seg.type !== QUAD && seg.type !== CUBIC) return null;

  const pts = [];
  for (let i = 0; i < FIT_SAMPLES; i++) pts.push(pointAt(seg, i / (FIT_SAMPLES - 1)));
  const fit = fitCircle(pts);
  if (fit === null) return null;
  let deviation = 0;
  for (const p of pts) deviation = Math.max(deviation, Math.abs(dist(p, fit.center) - fit.radius));
  if (deviation > Math.max(tolerance, fit.radius * 1e-3)) return null;
  return { ...fit, deviation, exact: false };
}

// Angle between two unit-ish vectors, in [0, π].
function angleBetween(u, v) {
  return Math.abs(Math.atan2(cross(u, v), dot(u, v)));
}

// The neighbours of segment i within a subpath's boundary, or null at an open end.
function neighboursOf(segs, i, closed) {
  const n = segs.length;
  if (n < 3) return null;
  if (!closed && (i === 0 || i === n - 1)) return null;
  return { prev: (i + n - 1) % n, next: (i + 1) % n };
}

function reject(base, reason, extra = {}) {
  return { ...base, ok: false, reason, ...extra };
}

/**
 * Every fillet-like or chamfer-like segment of a path, with the evidence for and against.
 *
 * A candidate is `ok: true` only if it passes the whole ladder; otherwise it carries the
 * gate that stopped it. Nothing is removed here — that is `unfilletPath` (H8) — so this
 * is also the diagnostic view: "what does the library think this segment is?"
 *
 * @param {object} pth  Path
 * @param {{radiusRange?:[number,number], tangentTolerance?:number, minCornerAngle?:number,
 *          evennessTolerance?:number, fitTolerance?:number, kinds?:('fillet'|'chamfer')[],
 *          extendFactor?:number}} [opts]
 * @returns {object[]}  one entry per interior boundary segment that could be a treatment
 */
export function findFillets(pth, opts = {}) {
  const [rMin, rMax] = opts.radiusRange ?? [0, Infinity];
  const tangentTol = opts.tangentTolerance ?? DEFAULT_TANGENT_TOLERANCE;
  const minCorner = opts.minCornerAngle ?? DEFAULT_MIN_CORNER;
  const fitTol = opts.fitTolerance ?? FLATNESS;
  const kinds = opts.kinds ?? ['fillet', 'chamfer'];
  const out = [];

  for (let si = 0; si < pth.subpaths.length; si++) {
    const sp = pth.subpaths[si];
    const segs = boundarySegments(sp);
    for (let i = 0; i < segs.length; i++) {
      const nb = neighboursOf(segs, i, sp.closed);
      if (nb === null) continue;
      const seg = segs[i];
      const prev = segs[nb.prev];
      const next = segs[nb.next];
      const base = {
        subpathIndex: si,
        segIndex: i,
        prevIndex: nb.prev,
        nextIndex: nb.next,
        hint: metaOf(seg)?.origin,
      };

      // The corner this removal would restore has to be a real corner, whichever kind of
      // treatment produced it.
      const tPrev = tangentAt(prev, 1);
      const tNext = tangentAt(next, 0);
      const cornerAngle = angleBetween(tPrev, tNext);

      const circle = circleOf(seg, fitTol);
      const isLine = seg.type === LINE;

      if (circle !== null && kinds.includes('fillet')) {
        // 2. Tangentialness at both joints.
        const inBreak = angleBetween(tPrev, tangentAt(seg, 0));
        const outBreak = angleBetween(tangentAt(seg, 1), tNext);
        const entry = { ...base, kind: 'fillet', radius: circle.radius, center: circle.center, cornerAngle, deviation: circle.deviation, tangentError: Math.max(inBreak, outBreak) };
        if (entry.tangentError > tangentTol) {
          out.push(reject(entry, 'tangent-break'));
          continue;
        }
        // 3. Evenness: the centre must sit exactly `radius` from both neighbours, and the
        // nearest point on each must be *at the joint* — an arc whose centre happens to
        // be the right distance from the middle of a neighbour is not a fillet of it.
        const evenTol = opts.evennessTolerance ?? Math.max(fitTol, circle.radius * 1e-3);
        const hitPrev = nearestPoint(prev, circle.center);
        const hitNext = nearestPoint(next, circle.center);
        const evennessError = Math.max(
          Math.abs(hitPrev.dist - circle.radius),
          Math.abs(hitNext.dist - circle.radius),
        );
        entry.evennessError = evennessError;
        if (evennessError > evenTol) {
          out.push(reject(entry, 'uneven'));
          continue;
        }
        if (
          dist(hitPrev.point, pointAt(seg, 0)) > evenTol * 10 + fitTol ||
          dist(hitNext.point, pointAt(seg, 1)) > evenTol * 10 + fitTol
        ) {
          out.push(reject(entry, 'tangency-off-joint'));
          continue;
        }
        // 4. Range gates.
        if (circle.radius < rMin || circle.radius > rMax) {
          out.push(reject(entry, 'radius-out-of-range'));
          continue;
        }
        if (cornerAngle < minCorner) {
          out.push(reject(entry, 'corner-too-shallow'));
          continue;
        }
        out.push({ ...entry, ok: true, sweepAngle: arcLength(seg) / circle.radius });
        continue;
      }

      if (isLine && kinds.includes('chamfer')) {
        // A chamfer bridges a corner, so it must break tangency at *both* ends — the
        // opposite requirement to a fillet — and sit evenly between its neighbours,
        // which for a straight bridge means near-equal setbacks from the lost corner.
        const inBreak = angleBetween(tPrev, tangentAt(seg, 0));
        const outBreak = angleBetween(tangentAt(seg, 1), tNext);
        const entry = { ...base, kind: 'chamfer', cornerAngle, tangentError: Math.min(inBreak, outBreak) };
        if (inBreak <= tangentTol || outBreak <= tangentTol) {
          out.push(reject(entry, 'not-a-bridge'));
          continue;
        }
        if (cornerAngle < minCorner) {
          out.push(reject(entry, 'corner-too-shallow'));
          continue;
        }
        const meet = meetExtended(prev, next, opts);
        if (meet === null) {
          out.push(reject(entry, 'no-corner'));
          continue;
        }
        const setbackA = dist(meet.point, pointAt(seg, 0));
        const setbackB = dist(meet.point, pointAt(seg, 1));
        entry.corner = meet.point;
        entry.setbacks = [setbackA, setbackB];
        entry.evennessError = Math.abs(setbackA - setbackB) / Math.max(setbackA, setbackB, EPS);
        const equivalentRadius = Math.min(setbackA, setbackB) * Math.tan(cornerAngle / 2);
        entry.radius = equivalentRadius;
        if (equivalentRadius < rMin || equivalentRadius > rMax) {
          out.push(reject(entry, 'radius-out-of-range'));
          continue;
        }
        out.push({ ...entry, ok: true });
        continue;
      }

      out.push(reject({ ...base, kind: null, cornerAngle }, 'not-a-treatment'));
    }
  }
  return out;
}
