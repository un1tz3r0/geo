// F8 part 1 — exact signed area of a path.
//
// Green's theorem turns the area integral into a boundary walk: for a closed curve,
//
//     A = ½ ∮ (x dy − y dx)
//
// Each segment contributes ½∫₀¹ (x·y′ − y·x′) dt, which is a polynomial integral in
// closed form for lines and Béziers, and an elementary one for elliptical arcs. Nothing
// is flattened, so the result is exact rather than tolerance-limited.
//
// Sign follows orientation: counter-clockwise is positive in a y-up frame (and, since
// SVG's y axis points down, clockwise is positive on screen — orientation is relative,
// which is all the callers here care about). A hole wound opposite its outer loop
// subtracts, so the signed sum over a well-oriented path is its filled area.
//
// Subpaths are implicitly closed, matching SVG fill semantics and `windingAt`: an open
// subpath contributes as if its closing chord were drawn.

import { LINE, QUAD, CUBIC, ARC, startPoint, endPoint } from './segment.js';
import { arcCenter } from './arc.js';

// Twice the signed area swept by the chord from the origin — the ½(x₀y₁ − x₁y₀) term
// that every segment's contribution is measured against.
function cross2(p, q) {
  return p.x * q.y - p.y * q.x;
}

// Line: the triangle formed with the origin.
function lineArea(seg) {
  return 0.5 * cross2(seg.p0, seg.p1);
}

// Quadratic Bézier. Expanding ½∫(x y′ − y x′) dt for the Bernstein form and collecting
// terms gives a symmetric combination of the three control points' pairwise crosses.
function quadArea(seg) {
  const { p0, p1, p2 } = seg;
  return (cross2(p0, p1) + cross2(p1, p2) + 0.5 * cross2(p0, p2)) / 3;
}

// Cubic Bézier, same derivation one degree up (the classic closed form; see e.g.
// Sederberg, *Computer Aided Geometric Design*, on Bézier area integrals).
function cubicArea(seg) {
  const { p0, p1, p2, p3 } = seg;
  return (
    (6 * cross2(p0, p1) +
      3 * cross2(p1, p2) +
      6 * cross2(p2, p3) +
      3 * cross2(p0, p2) +
      3 * cross2(p1, p3) +
      cross2(p0, p3)) /
    20
  );
}

// Elliptical arc. Split the point into center + offset, P(t) = C + Q(t). Since C is
// constant, P′ = Q′ and the integrand separates:
//
//   ½∫(x y′ − y x′) dt = ½∫(qx qy′ − qy qx′) dt + ½[Cx·Δqy − Cy·Δqx]
//                      = ½·rx·ry·Δθ            + ½·cross(C, P₁ − P₀)
//
// The first term is the sector swept about the center (the rotation φ drops out — it is
// a rigid motion); the second is the triangle the center makes with the chord.
function arcArea(seg) {
  const c = arcCenter(seg);
  const chord = { x: seg.p1.x - seg.p0.x, y: seg.p1.y - seg.p0.y };
  return 0.5 * c.rx * c.ry * c.dtheta + 0.5 * cross2({ x: c.cx, y: c.cy }, chord);
}

/**
 * Exact signed area contributed by one segment to Green's boundary integral — the area
 * swept by the ray from the origin as the segment is traversed.
 * @param {object} seg
 * @returns {number}
 */
export function segmentArea(seg) {
  switch (seg.type) {
    case LINE:
      return lineArea(seg);
    case QUAD:
      return quadArea(seg);
    case CUBIC:
      return cubicArea(seg);
    case ARC:
      return arcArea(seg);
    default:
      throw new TypeError(`segmentArea: unknown segment type ${seg && seg.type}`);
  }
}

/**
 * Exact signed area of a subpath. The subpath is implicitly closed (SVG fill semantics):
 * an open subpath contributes as though its closing chord were drawn.
 * @param {object} sp  Subpath
 * @returns {number}
 */
export function subpathArea(sp) {
  if (sp.segments.length === 0) return 0;
  let sum = 0;
  for (const seg of sp.segments) sum += segmentArea(seg);
  // The implicit chord back to the start, whether or not `closed` is set.
  const first = startPoint(sp.segments[0]);
  const last = endPoint(sp.segments[sp.segments.length - 1]);
  sum += 0.5 * cross2(last, first);
  return sum;
}

/**
 * Exact signed area of a path — the sum over its subpaths.
 *
 * Positive for counter-clockwise traversal in a y-up frame. A hole wound opposite its
 * outer loop subtracts, so for a consistently oriented path (what the boolean engine
 * emits) this *is* the filled area. It is not a fill-rule-aware measure: a path whose
 * loops overlap in the same direction counts the overlap twice, exactly as the nonzero
 * winding number does. Take `Math.abs` when only magnitude matters.
 *
 * @param {object} pth  Path
 * @returns {number}
 */
export function pathArea(pth) {
  let sum = 0;
  for (const sp of pth.subpaths) sum += subpathArea(sp);
  return sum;
}
