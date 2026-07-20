// F6 — boolean operations on filled regions: classify + rechain.
//
// The engine (chosen over a full half-edge arrangement — see DESIGN.md):
//   1. Implicitly close every subpath (SVG fill semantics), normalize loop
//      orientation to an additive-winding 'nonzero' equivalent (see `normalize`),
//      and cut each path at all intersections with the other (cut.js) — after
//      cutting, no piece crosses the other boundary, so a piece's midpoint
//      classifies the whole piece.
//   2. Classify each piece by exact winding queries (winding.js) at its midpoint,
//      under each input's own fill rule; keep/drop/reverse per the op table below.
//      Pieces *coincident* with the other boundary (shared edges — midpoint on the
//      other boundary within EPS_ON) get their own rule keyed on whether the two
//      boundaries run the same way (fill on the same side) or opposite.
//   3. Chain kept pieces into closed subpaths by endpoint matching. At 4-valent
//      crossing nodes the greedy choice is arbitrary: any pairing yields the same
//      region under the nonzero rule (windings add), which is what the output
//      declares.
//
// Keep/drop/reverse table (difference = A − B; − marks drop):
//              union     intersect  difference  xor
//   A outside  keep      −          keep        keep
//   A inside   −         keep       −           reverse
//   A ovl same keep      keep       −           −
//   A ovl opp  −         −          keep        −
//   B outside  keep      −          −           keep
//   B inside   −         keep       reverse     reverse
//   B overlap  −         −          −           −     (A's copy represents the edge)
//
// Output always carries fillRule 'nonzero' with boundaries oriented so region
// windings add correctly (reversal rules above).

import { pointAt, tangentAt, startPoint, endPoint, reverseSegment, boundingBox } from './segment.js';
import { subpath, path, pathBoundingBox, reverseSubpath, NONZERO } from './path.js';
import { containsPoint, windingAt } from './winding.js';
import { nearestPointToPath } from './nearest.js';
import { cutPath, boundarySegments } from './cut.js';
import { dot, dist } from './vec2.js';

// A piece midpoint within this distance of the other boundary is a shared
// (coincident) edge — cut pieces either lie fully on the other boundary or, being
// crossing-free, stay well clear of it; numerically derived coincidences (arcs,
// Newton-refined cuts) land far inside this margin while transversal pieces stay
// far outside it.
const EPS_ON = 1e-7;

// Endpoint-matching tolerance when chaining pieces (cut endpoints agree to Newton
// accuracy, ~1e-9; transversal gaps are geometric and far larger).
const EPS_LINK = 1e-6;

const OPS = ['union', 'intersect', 'difference', 'xor'];

// Fill-semantics normalization: every subpath participates as a closed loop.
function closeAll(pth) {
  const subs = [];
  for (const sp of pth.subpaths) {
    if (!sp.segments.length) continue;
    subs.push(subpath(boundarySegments({ segments: sp.segments, closed: true }), { closed: true }));
  }
  return path(subs, { fillRule: pth.fillRule });
}

// Rewrite the path as an orientation-normalized 'nonzero' equivalent: every loop
// separating filled from unfilled winds +1 with its fill inside (holes wind −1), and
// loops with the same filledness on both sides (e.g. an inner loop of a doubly-wound
// nonzero region) bound nothing and are dropped. This is what lets evenodd inputs —
// where a hole may run the same way as its container — feed an engine whose output
// and reversal rules assume additive windings. Side samples are taken a loop-scaled
// step off one segment midpoint, which classifies the whole loop because a path's
// own subpaths are assumed disjoint (self-crossing inputs are `simplify`'s job).
function normalize(pth) {
  const subs = [];
  for (const sp of pth.subpaths) {
    const bb = pathBoundingBox(path([sp], { fillRule: NONZERO }));
    const eps = Math.max(Math.hypot(bb.maxX - bb.minX, bb.maxY - bb.minY) * 1e-5, 1e-12);
    const seg = sp.segments[0];
    const m = pointAt(seg, 0.5);
    const tn = tangentAt(seg, 0.5);
    const pL = { x: m.x - tn.y * eps, y: m.y + tn.x * eps };
    const pR = { x: m.x + tn.y * eps, y: m.y - tn.x * eps };
    if (containsPoint(pth, pL) === containsPoint(pth, pR)) continue;
    const own = path([sp], { fillRule: NONZERO });
    let pIn = pL;
    let w = windingAt(own, pIn);
    if (w === 0) {
      pIn = pR;
      w = windingAt(own, pIn);
    }
    if (w === 0) continue; // hairline loop thinner than eps
    const desired = containsPoint(pth, pIn) ? 1 : -1;
    subs.push(Math.sign(w) === desired ? sp : reverseSubpath(sp));
  }
  return path(subs, { fillRule: NONZERO });
}

// Unit tangent of pth's boundary at a nearestPointToPath hit.
function boundaryTangentAt(pth, hit) {
  const segs = boundarySegments(pth.subpaths[hit.subpathIndex]);
  return tangentAt(segs[hit.segIndex], hit.t);
}

// 'outside' | 'inside' | 'overlapSame' | 'overlapOpp' of one piece vs the other path.
function classify(seg, other) {
  const mid = pointAt(seg, 0.5);
  const hit = nearestPointToPath(mid, other);
  if (hit && hit.dist <= EPS_ON) {
    const dir = dot(tangentAt(seg, 0.5), boundaryTangentAt(other, hit));
    return dir >= 0 ? 'overlapSame' : 'overlapOpp';
  }
  return containsPoint(other, mid) ? 'inside' : 'outside';
}

// 'keep' | 'drop' | 'reverse' per the table in the header comment.
function action(side, kind, op) {
  if (kind === 'overlapSame') {
    if (side === 'B') return 'drop';
    return op === 'union' || op === 'intersect' ? 'keep' : 'drop';
  }
  if (kind === 'overlapOpp') {
    return side === 'A' && op === 'difference' ? 'keep' : 'drop';
  }
  if (kind === 'outside') {
    if (op === 'intersect') return 'drop';
    if (op === 'difference') return side === 'A' ? 'keep' : 'drop';
    return 'keep'; // union, xor
  }
  // inside
  if (op === 'union') return 'drop';
  if (op === 'intersect') return 'keep';
  if (op === 'difference') return side === 'A' ? 'drop' : 'reverse';
  return 'reverse'; // xor
}

function isDegenerate(seg) {
  const bb = boundingBox(seg);
  return Math.hypot(bb.maxX - bb.minX, bb.maxY - bb.minY) <= EPS_LINK;
}

// Greedy endpoint chaining into closed subpaths; open remnants (degenerate
// leftovers) are dropped.
function rechain(pieces) {
  const out = [];
  const used = new Array(pieces.length).fill(false);
  for (let i = 0; i < pieces.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    const chain = [pieces[i]];
    for (let guard = 0; guard <= pieces.length; guard++) {
      const tail = endPoint(chain[chain.length - 1]);
      if (dist(tail, startPoint(chain[0])) <= EPS_LINK) break; // loop closed
      let found = -1;
      let best = EPS_LINK;
      for (let j = 0; j < pieces.length; j++) {
        if (used[j]) continue;
        const d = dist(startPoint(pieces[j]), tail);
        if (d < best) {
          best = d;
          found = j;
        }
      }
      if (found < 0) break;
      used[found] = true;
      chain.push(pieces[found]);
    }
    if (dist(endPoint(chain[chain.length - 1]), startPoint(chain[0])) <= EPS_LINK) {
      out.push(subpath(chain, { closed: true }));
    }
  }
  return out;
}

/**
 * Boolean operation on two filled regions.
 *
 * Inputs are read under their own carried fill rules (open subpaths implicitly
 * closed, per SVG fill semantics). The result is a Path with `fillRule: 'nonzero'`;
 * degenerate zero-area remnants are dropped. Shared (coincident) boundary stretches
 * are handled per the table in this module's header.
 * @param {object} a  Path
 * @param {object} b  Path
 * @param {'union'|'intersect'|'difference'|'xor'} op  difference = a − b
 * @returns {object} Path
 */
export function booleanPath(a, b, op) {
  if (!OPS.includes(op)) {
    throw new TypeError(`booleanPath: op must be one of ${OPS.join(', ')}`);
  }
  const A = normalize(closeAll(a));
  const B = normalize(closeAll(b));
  const pieces = [];
  const collect = (cut, other, side) => {
    for (const sp of cut.subpaths) {
      for (const seg of sp.segments) {
        if (isDegenerate(seg)) continue;
        const act = action(side, classify(seg, other), op);
        if (act === 'keep') pieces.push(seg);
        else if (act === 'reverse') pieces.push(reverseSegment(seg));
      }
    }
  };
  collect(cutPath(A, B), B, 'A');
  collect(cutPath(B, A), A, 'B');
  return path(rechain(pieces), { fillRule: NONZERO });
}

/** A ∪ B. */
export const union = (a, b) => booleanPath(a, b, 'union');
/** A ∩ B. */
export const intersection = (a, b) => booleanPath(a, b, 'intersect');
/** A − B. */
export const difference = (a, b) => booleanPath(a, b, 'difference');
/** (A − B) ∪ (B − A). */
export const xor = (a, b) => booleanPath(a, b, 'xor');
