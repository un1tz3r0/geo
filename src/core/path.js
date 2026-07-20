// Subpath and Path constructors.
//
// A Subpath is an ordered list of segments plus a `closed` flag. A Path is a list of
// subpaths plus a fill rule. Fill rule is carried on the Path (SVG semantics); operations
// read it by default and accept a per-call override.
//
// Construction is functional only — these factories return immutable-by-convention plain
// data. There is deliberately no mutable builder: fewer concepts, and a clean port to the
// other target languages.

import { startPoint, endPoint, boundingBox, line, reverseSegment } from './segment.js';
import { EPS_COINCIDENT } from './tolerance.js';

/** @typedef {'nonzero'|'evenodd'} FillRule */

export const NONZERO = 'nonzero';
export const EVENODD = 'evenodd';

/**
 * Build a subpath from an array of segments.
 * @param {object[]} segments
 * @param {{closed?: boolean}} [opts]
 */
export function subpath(segments, opts = {}) {
  if (!Array.isArray(segments)) {
    throw new TypeError('subpath: segments must be an array');
  }
  const closed = !!opts.closed;
  return { segments: segments.slice(), closed };
}

/**
 * Build a path from an array of subpaths.
 * @param {object[]} subpaths
 * @param {{fillRule?: FillRule}} [opts]
 */
export function path(subpaths, opts = {}) {
  if (!Array.isArray(subpaths)) {
    throw new TypeError('path: subpaths must be an array');
  }
  const fillRule = opts.fillRule ?? NONZERO;
  if (fillRule !== NONZERO && fillRule !== EVENODD) {
    throw new TypeError(`path: fillRule must be '${NONZERO}' or '${EVENODD}'`);
  }
  return { subpaths: subpaths.slice(), fillRule };
}

/** First point of a subpath (start of its first segment), or null if empty. */
export function subpathStart(sp) {
  return sp.segments.length ? startPoint(sp.segments[0]) : null;
}

/** Last point of a subpath (end of its last segment), or null if empty. */
export function subpathEnd(sp) {
  return sp.segments.length ? endPoint(sp.segments[sp.segments.length - 1]) : null;
}

/**
 * The implicit closing chord of a closed subpath, as a line segment — the straight
 * line SVG's `Z` draws from the last point back to the first. Returns null for open
 * subpaths, empty subpaths, and closed subpaths whose endpoints already coincide
 * (within EPS_COINCIDENT). Geometry operations that walk "the boundary" of a closed
 * subpath (sampling, node normals, nearest-point) must include this segment.
 * @returns {object | null}  a line segment or null
 */
export function closingChord(sp) {
  if (!sp.closed || sp.segments.length === 0) return null;
  const s = subpathStart(sp);
  const e = subpathEnd(sp);
  if (Math.hypot(e.x - s.x, e.y - s.y) <= EPS_COINCIDENT) return null;
  return line(e, s);
}

/**
 * The same boundary traversed in the opposite direction: segment order and each
 * segment reversed. The closed flag is preserved (the implicit closing chord of the
 * reversal is the original chord reversed).
 */
export function reverseSubpath(sp) {
  const segments = sp.segments.map((seg) => reverseSegment(seg)).reverse();
  return subpath(segments, { closed: sp.closed });
}

/**
 * Exact axis-aligned bounding box of a whole path — the union of its segments'
 * exact bounding boxes. Returns null for a path with no segments.
 * @returns {{minX:number,minY:number,maxX:number,maxY:number} | null}
 */
export function pathBoundingBox(pth) {
  let box = null;
  for (const sp of pth.subpaths) {
    for (const seg of sp.segments) {
      const b = boundingBox(seg);
      if (box === null) {
        box = { minX: b.minX, minY: b.minY, maxX: b.maxX, maxY: b.maxY };
      } else {
        box.minX = Math.min(box.minX, b.minX);
        box.minY = Math.min(box.minY, b.minY);
        box.maxX = Math.max(box.maxX, b.maxX);
        box.maxY = Math.max(box.maxY, b.maxY);
      }
    }
  }
  return box;
}
