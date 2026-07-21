// F5 — offsetting segments, subpaths, and paths by a signed distance.
//
// Sign convention: positive d displaces along the LEFT normal (perp = rotate +90° CCW),
// matching the library's documented normal orientation.
//
// Exact cases: a line offsets to a translated line; a circular arc offsets to a
// concentric arc (radius r ∓ d by sweep direction — sweep-CCW travel has its left
// normal pointing at the center). Everything else (quads, cubics, elliptical arcs)
// has no closed-form offset in the segment vocabulary: the offset of a Bézier is not
// a Bézier, the offset of an ellipse is not an ellipse. Those are approximated by
// recursive subdivide-and-fit (the standard approach; see e.g. Pomax's Bézier primer,
// "offsetting"): fit one cubic per piece whose endpoints/end tangents match the true
// offset and whose midpoint interpolates it, subdividing until sampled offset-distance
// error is within tolerance. Offset cusps (curvature radius = |d| on the concave side)
// are localized by the recursion rather than solved for; the depth cap bounds work
// there and the result is best-effort in a vanishing neighborhood of the cusp.

import {
  line,
  cubic,
  arc,
  pointAt,
  derivativeAt,
  tangentAt,
  normalAt,
  splitAt,
  nearestPoint,
  startPoint,
  endPoint,
} from './segment.js';
import { withMeta } from './segment.js';
import { arcCenter } from './arc.js';
import { closingChord, subpath, path } from './path.js';
import { vec2, add, scale, sub, len, cross, dist } from './vec2.js';
import { eq, EPS, EPS_COINCIDENT, FLATNESS } from './tolerance.js';

// Maximum subdivide-and-fit recursion depth (2^16 pieces worst case; in practice the
// error test converges in a handful of levels except at offset cusps).
const MAX_FIT_DEPTH = 16;

// Candidate error is validated at these parameters (midpoint is interpolated exactly).
const CHECK_TS = [1 / 8, 1 / 4, 3 / 8, 5 / 8, 3 / 4, 7 / 8];

// True offset point at parameter t of the base segment.
function offsetPointAt(seg, t, d) {
  const p = pointAt(seg, t);
  const n = normalAt(seg, t);
  return vec2(p.x + d * n.x, p.y + d * n.y);
}

// Exact offset of a straight line: translate both endpoints along the left normal.
function offsetLine(seg, d) {
  const n = normalAt(seg, 0);
  const off = scale(n, d);
  return [line(add(seg.p0, off), add(seg.p1, off))];
}

// Exact offset of a circular arc: the concentric arc. Sweep-CCW travel (dtheta > 0)
// has its left normal pointing toward the center, so +d shrinks the radius; sweep-CW
// grows it. A radius shrinking to ≤ EPS collapses the arc — nothing is emitted and
// the caller's joins bridge the gap.
function offsetCircularArc(seg, d) {
  const c = arcCenter(seg);
  const r = c.rx; // == c.ry (checked by the caller)
  const rNew = c.dtheta > 0 ? r - d : r + d;
  if (rNew <= EPS) return [];
  const center = vec2(c.cx, c.cy);
  const radial0 = scale(sub(seg.p0, center), rNew / r);
  const radial1 = scale(sub(seg.p1, center), rNew / r);
  return [
    arc(add(center, radial0), add(center, radial1), rNew, rNew, seg.xAxisRotation, seg.largeArc, seg.sweep),
  ];
}

// One candidate cubic for the offset of a whole base piece: endpoints at the true
// offset endpoints, handle directions along the base end tangents (offset tangents are
// parallel to base tangents), handle lengths α, β solved so the candidate's midpoint
// B(1/2) = (P0 + 3P1 + 3P2 + P3)/8 interpolates the true offset midpoint:
//   α·T0 − β·T1 = (8/3)·(m − (p0+p3)/2).
// Near-parallel end tangents make the 2×2 system singular; fall back to chord/3 handle
// lengths and let the error check force subdivision if that is not good enough.
function fitCandidate(piece, d) {
  const p0 = offsetPointAt(piece, 0, d);
  const p3 = offsetPointAt(piece, 1, d);
  const t0 = tangentAt(piece, 0);
  const t1 = tangentAt(piece, 1);
  if (len(t0) <= EPS || len(t1) <= EPS) return null; // base cusp at an endpoint
  const m = offsetPointAt(piece, 0.5, d);

  const rx = (8 / 3) * (m.x - (p0.x + p3.x) / 2);
  const ry = (8 / 3) * (m.y - (p0.y + p3.y) / 2);
  const det = t0.x * -t1.y - -t1.x * t0.y; // |T0 −T1|
  let alpha;
  let beta;
  if (Math.abs(det) > 1e-12) {
    alpha = (rx * -t1.y - -t1.x * ry) / det;
    beta = (t0.x * ry - rx * t0.y) / det;
  }
  if (!(alpha > 0) || !(beta > 0)) {
    // Singular or backwards-pointing solution: neutral heuristic handles.
    const third = Math.hypot(p3.x - p0.x, p3.y - p0.y) / 3;
    alpha = third;
    beta = third;
  }
  return cubic(p0, add(p0, scale(t0, alpha)), sub(p3, scale(t1, beta)), p3);
}

// Max |distance(candidate(t), base piece) − |d|| over the check parameters.
function fitError(candidate, piece, d) {
  let worst = 0;
  for (const t of CHECK_TS) {
    const q = pointAt(candidate, t);
    worst = Math.max(worst, Math.abs(nearestPoint(piece, q).dist - Math.abs(d)));
  }
  return worst;
}

// Recursive subdivide-and-fit for segments without an exact offset.
function fitOffset(piece, d, tolerance, depth, out) {
  const candidate = fitCandidate(piece, d);
  if (candidate !== null && fitError(candidate, piece, d) <= tolerance) {
    out.push(candidate);
    return;
  }
  if (depth >= MAX_FIT_DEPTH) {
    // Best effort at the cap (offset cusp neighborhood): emit the candidate, or a
    // straight connector when the piece endpoint tangents are degenerate.
    out.push(candidate ?? line(offsetPointAt(piece, 0, d), offsetPointAt(piece, 1, d)));
    return;
  }
  const [a, b] = splitAt(piece, 0.5);
  fitOffset(a, d, tolerance, depth + 1, out);
  fitOffset(b, d, tolerance, depth + 1, out);
}

/**
 * Offset a single segment by signed distance d (positive = left normal side).
 *
 * Returns a chain of segments running from the displaced start point to the displaced
 * end point. Lines and circular arcs are exact (one segment); quads, cubics, and
 * elliptical arcs are approximated by cubics to `tolerance` (sampled offset-distance
 * error). A circular arc whose offset radius collapses to ≤ EPS returns [].
 *
 * The raw offset is local: it does not trim self-intersections (deferred to F6).
 * @param {object} seg
 * @param {number} d
 * @param {number} [tolerance=FLATNESS]
 * @returns {object[]} segment chain
 */
export function offsetSegment(seg, d, tolerance = FLATNESS) {
  if (typeof d !== 'number' || !Number.isFinite(d)) {
    throw new TypeError('offsetSegment: d must be a finite number');
  }
  if (seg.type === 'line') return offsetLine(seg, d);
  if (seg.type === 'arc' && eq(seg.rx, seg.ry)) return offsetCircularArc(seg, d);
  const out = [];
  fitOffset(seg, d, tolerance, 0, out);
  // Mark the approximation. Lines and circular arcs above return *exact* offsets and are
  // deliberately left unmarked: `meta.origin` says "this geometry is a fit", which is
  // what the F10 detectors use to tell an approximation apart from designed geometry.
  const meta = { origin: 'offset-fit', of: seg.type, d, tolerance };
  return out.map((piece) => withMeta(piece, meta));
}

// --- joins & assembly ------------------------------------------------------------------

const JOINS = ['miter', 'round', 'bevel'];

// Join the gap between consecutive offset chains at a base-path corner. `a` is where
// the previous chain ends, `b` where the next begins — both at distance |d| from the
// corner. The turn direction tells the side: the offset has a gap when the turn bends
// away from the offset side (turn·d < 0); on the other side the chains overlap past
// each other and a straight connector suffices — the overlap resolves under nonzero
// winding (trimming is deferred to F6).
function joinAtCorner(a, b, corner, tIn, tOut, d, join, miterLimit) {
  if (dist(a, b) <= EPS_COINCIDENT) return []; // tangent-continuous: nothing to bridge
  const turn = cross(tIn, tOut);
  if (turn * d >= 0) return [line(a, b)];

  if (join === 'round') {
    // Circular join centered on the corner, radius |d|; the sweep follows the turn.
    return [arc(a, b, Math.abs(d), Math.abs(d), 0, false, turn > 0)];
  }
  if (join === 'miter') {
    // Miter tip: intersect the offset tangent lines a + s·tIn and b − u·tOut
    // (s·tIn + u·tOut = b − a, solved by Cramer). SVG's miter test compares
    // miterLength/strokeWidth = 1/sin(θ/2) to the limit; that equals tip distance
    // over |d|, so the ratio is measured directly from the tip.
    const w = sub(b, a);
    const s = cross(w, tOut) / turn;
    const u = cross(tIn, w) / turn;
    if (s > 0 && u > 0) {
      const tip = add(a, scale(tIn, s));
      if (dist(tip, corner) / Math.abs(d) <= miterLimit) {
        return [line(a, tip), line(tip, b)];
      }
    }
  }
  return [line(a, b)]; // bevel, and the miter fallback
}

/**
 * Offset a whole subpath by signed distance d (positive = left normal side).
 *
 * Walks the boundary segments (the implicit closing chord included for closed
 * subpaths), offsets each, and bridges consecutive chains at corners per `join`
 * ('round' default, 'miter' with `miterLimit`, 'bevel'). Closed subpaths join the
 * seam and stay closed; open subpaths get no end caps (see stroke for caps).
 * Returns null when every segment's offset collapses (or the subpath is empty).
 *
 * The raw result may self-intersect at concave corners or where |d| exceeds the
 * local feature size; it fills correctly under the nonzero rule. Trimming → F6.
 * @param {object} sp  Subpath
 * @param {number} d
 * @param {{join?: 'miter'|'round'|'bevel', miterLimit?: number, tolerance?: number}} [opts]
 * @returns {object | null} Subpath or null
 */
export function offsetSubpath(sp, d, opts = {}) {
  const join = opts.join ?? 'round';
  const miterLimit = opts.miterLimit ?? 4;
  const tolerance = opts.tolerance ?? FLATNESS;
  if (!JOINS.includes(join)) {
    throw new TypeError(`offsetSubpath: join must be one of ${JOINS.join(', ')}`);
  }

  const chord = sp.closed ? closingChord(sp) : null;
  const base = chord ? [...sp.segments, chord] : sp.segments;
  const entries = [];
  for (const seg of base) {
    const chain = offsetSegment(seg, d, tolerance);
    if (chain.length) entries.push({ seg, chain });
  }
  if (!entries.length) return null;

  const out = [];
  for (let i = 0; i < entries.length; i++) {
    out.push(...entries[i].chain);
    if (i === entries.length - 1 && !sp.closed) break;
    const next = entries[(i + 1) % entries.length];
    const a = endPoint(entries[i].chain[entries[i].chain.length - 1]);
    const b = startPoint(next.chain[0]);
    const corner = endPoint(entries[i].seg);
    if (dist(corner, startPoint(next.seg)) <= EPS_COINCIDENT) {
      out.push(...joinAtCorner(a, b, corner, tangentAt(entries[i].seg, 1), tangentAt(next.seg, 0), d, join, miterLimit));
    } else if (dist(a, b) > EPS_COINCIDENT) {
      // Non-adjacent chains (a collapsed segment between them): straight bridge.
      out.push(line(a, b));
    }
  }
  return subpath(out, { closed: sp.closed });
}

/**
 * Offset every subpath of a path by signed distance d. Subpaths whose offset
 * collapses entirely are dropped; the fill rule is preserved.
 * @param {object} pth  Path
 * @param {number} d
 * @param {{join?: 'miter'|'round'|'bevel', miterLimit?: number, tolerance?: number}} [opts]
 * @returns {object} Path
 */
export function offsetPath(pth, d, opts = {}) {
  const out = [];
  for (const sp of pth.subpaths) {
    const o = offsetSubpath(sp, d, opts);
    if (o !== null) out.push(o);
  }
  return path(out, { fillRule: pth.fillRule });
}
