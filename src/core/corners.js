// F10 part 1 — enumerating a path's corners.
//
// A corner is a junction between two consecutive boundary segments, described by how the
// travel direction turns there. This is the shared vocabulary of every corner treatment:
// fillet and chamfer consume corners, un-fillet and un-chamfer produce them, and both
// directions gate on the same measurements (how sharp, which way, how much room).
//
// The junction walk itself — including a closed subpath's wrap-around seam and its
// implicit closing chord — already exists as `nodeNormals` (F3), so this builds on it
// rather than re-deriving it. What is added is the turn measurement and the addressing a
// treatment needs: *which two segments* meet here, in boundary-segment indices.
//
// Open subpaths' free ends are not corners: nothing turns there, and there is no second
// segment to trim.

import { nodeNormals } from './sample.js';
import { boundarySegments } from './cut.js';
import { subpathArea } from './area.js';
import { cross, dot } from './vec2.js';
import { EPS_TANGENT } from './tolerance.js';

/**
 * Every corner of a path.
 *
 * Each corner reports the two boundary segments that meet there by index into
 * `boundarySegments(subpath)` — i.e. the same addressing the rest of the library uses,
 * where a closed subpath's implicit chord is `segments.length`. `inIndex` is the segment
 * arriving at the corner and `outIndex` the one leaving it; for the seam of a closed
 * subpath those wrap.
 *
 * `turn` is the signed angle from the incoming to the outgoing tangent, in (−π, π]:
 * positive turns left, zero means tangent-continuous, and ±π is a cusp that doubles
 * back. `interiorAngle` = π − |turn| is the corner's included angle, which is the
 * quantity a minimum-corner-angle gate wants (a shallow corner has interiorAngle near π).
 *
 * @param {object} pth  Path
 * @param {{smoothTolerance?: number}} [opts]  angular tolerance for the `smooth`/`cusp`
 *   flags, in radians (default `EPS_TANGENT`)
 * @returns {{subpathIndex:number, inIndex:number, outIndex:number, point:{x,y},
 *            tangentIn:{x,y}, tangentOut:{x,y}, normal:{x,y}, turn:number,
 *            interiorAngle:number, convex:boolean|null, smooth:boolean, cusp:boolean}[]}
 */
export function pathCorners(pth, opts = {}) {
  const smoothTol = opts.smoothTolerance ?? EPS_TANGENT;
  // Orientation per subpath, so "convex" can mean "bulging away from the filled side"
  // rather than merely "turning left". Open subpaths have no inside, hence null.
  const orientation = pth.subpaths.map((sp) =>
    sp.closed && sp.segments.length ? Math.sign(subpathArea(sp)) : 0,
  );

  const out = [];
  for (const node of nodeNormals(pth, opts)) {
    const sp = pth.subpaths[node.subpathIndex];
    const n = boundarySegments(sp).length;
    // Free ends of an open subpath are not corners: `nodeNormals` reports them with the
    // incoming and outgoing tangent equal because there is only one segment there.
    if (!sp.closed && (node.nodeIndex === 0 || node.nodeIndex === n)) continue;

    const turn = Math.atan2(cross(node.tangentIn, node.tangentOut), dot(node.tangentIn, node.tangentOut));
    const orient = orientation[node.subpathIndex];
    out.push({
      subpathIndex: node.subpathIndex,
      inIndex: (node.nodeIndex + n - 1) % n,
      outIndex: node.nodeIndex % n,
      point: node.point,
      tangentIn: node.tangentIn,
      tangentOut: node.tangentOut,
      normal: node.normal,
      turn,
      interiorAngle: Math.PI - Math.abs(turn),
      convex: orient === 0 ? null : turn * orient > 0,
      smooth: Math.abs(turn) <= smoothTol,
      cusp: Math.PI - Math.abs(turn) <= smoothTol,
    });
  }
  return out;
}
