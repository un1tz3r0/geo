// F6 — cutting a path at its intersections with another path.
//
// cutPath(a, b) returns a's geometry unchanged but with every segment split at every
// intersection with b's drawn boundary (closed subpaths' implicit Z chords are
// materialized on both sides first, so cuts on and through the chord are real
// segments in the output). Overlap (coincident-stretch) endpoints cut too — a shared
// edge becomes its own piece. This is both a public feature and the first half of the
// boolean pipeline (boolean.js classifies and rechains the pieces).

import { splitAt } from './segment.js';
import { intersectSegments } from './intersections.js';
import { closingChord, subpath, path } from './path.js';
import { EPS_PARAM } from './tolerance.js';

// A subpath's drawn boundary: its segments plus, when closed, the materialized chord.
export function boundarySegments(sp) {
  const chord = closingChord(sp);
  return chord ? [...sp.segments, chord] : sp.segments;
}

// Ascending interior split parameters of seg against a set of other segments:
// intersection points plus overlap-interval endpoints, deduped, 0/1 excluded.
function cutParams(seg, others) {
  const ts = [];
  for (const o of others) {
    const res = intersectSegments(seg, o);
    for (const h of res.points) ts.push(h.tA);
    for (const ov of res.overlaps) ts.push(ov.tA0, ov.tA1);
  }
  ts.sort((x, y) => x - y);
  const out = [];
  for (const t of ts) {
    if (t <= EPS_PARAM || t >= 1 - EPS_PARAM) continue;
    if (out.length && t - out[out.length - 1] <= EPS_PARAM) continue;
    out.push(t);
  }
  return out;
}

// Split a segment at ascending interior parameters, remapping into each remainder.
export function splitSegmentAt(seg, params) {
  const out = [];
  let cur = seg;
  let prev = 0;
  for (const t of params) {
    const [l, r] = splitAt(cur, (t - prev) / (1 - prev));
    out.push(l);
    cur = r;
    prev = t;
  }
  out.push(cur);
  return out;
}

/**
 * Split every segment of `a` at its intersections with `b`'s drawn boundary.
 *
 * The result is geometrically identical to `a` (same subpaths, same fill rule, same
 * closed flags) with closed subpaths' implicit closing chords materialized and all
 * boundary segments subdivided at crossing points and coincidence endpoints.
 * @param {object} a  Path to cut
 * @param {object} b  Cutting path
 * @returns {object} Path
 */
export function cutPath(a, b) {
  const cutters = [];
  for (const sp of b.subpaths) cutters.push(...boundarySegments(sp));
  const outSubpaths = [];
  for (const sp of a.subpaths) {
    const out = [];
    for (const seg of boundarySegments(sp)) {
      out.push(...splitSegmentAt(seg, cutParams(seg, cutters)));
    }
    outSubpaths.push(subpath(out, { closed: sp.closed }));
  }
  return path(outSubpaths, { fillRule: a.fillRule });
}
