// Subpath and Path constructors.
//
// A Subpath is an ordered list of segments plus a `closed` flag. A Path is a list of
// subpaths plus a fill rule. Fill rule is carried on the Path (SVG semantics); operations
// read it by default and accept a per-call override.
//
// Construction is functional only — these factories return immutable-by-convention plain
// data. There is deliberately no mutable builder: fewer concepts, and a clean port to the
// other target languages.

import { startPoint, endPoint } from './segment.js';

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
