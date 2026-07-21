// F11 — centerline recovery: the inverse of `stroke`.
//
// Given a filled outline, recover the centerline path and the stroke width that produced
// it. The hard part is not the arithmetic; it is knowing when the answer is "this was
// never a stroke". A single estimator can always return *a* number, so this module runs
// two independent ones and cross-checks them:
//
//   1. **Pair histogram** — walk the boundary, match each sample to the point facing it
//      across the interior (`matchedRuns`, F7), and take the width that the most boundary
//      length agrees on. A real stroke has a sharp mode; a blob has none.
//   2. **Erosion** — for a constant-width stroke, eroding the region by r leaves a stroke
//      of width w − 2r, which vanishes exactly at r = w/2. Bisecting on "does anything
//      survive erosion by r" finds w/2 directly, and needs no assumption about the
//      stroke's length or shape.
//
// Agreement between the two is the confidence signal. Disagreement means the region is
// not a constant-width stroke, and saying so is the whole point.

import { pathArea } from './area.js';
import { offsetPath } from './offset.js';
import { matchedRuns } from './distance.js';
import { pathBoundingBox } from './path.js';
import { EPS } from './tolerance.js';

/** Bisection steps for the erosion estimator. 24 gives ~1e-7 of the initial bracket. */
const EROSION_STEPS = 24;

// Signed area of the region eroded by `r`, measured in the region's own orientation.
//
// The obvious survival test — "does anything have positive area after eroding" — does not
// work, and the way it fails is instructive: past half-width the inward offset turns
// inside out, and `simplify` faithfully reports the flipped loop as a positive area. So
// erosion appears to vanish and then *come back*, and a bisection on it lands anywhere.
//
// The signed area of the *raw* offset has no such problem. It decreases monotonically
// through zero exactly as the region collapses, because the inverted loop carries the
// opposite sign. It is also far cheaper: no boolean pass at all.
function erodedSigned(pth, r, orient, tolerance) {
  try {
    return orient * pathArea(offsetPath(pth, orient * r, { join: 'round', tolerance }));
  } catch {
    return -Infinity; // an offset that cannot be built has certainly collapsed
  }
}

/**
 * Half-width by erosion: the radius at which the region collapses.
 *
 * For a constant-width stroke the eroded signed area falls to zero at r = w/2, so this
 * bisects on the sign rather than fitting a line — no assumption about the stroke's
 * length, and caps and joins barely move it.
 *
 * This is a **corroborating** estimate, not a precise one: the round connectors the
 * offset inserts at concave corners bias the crossing by up to ~10%. Its job is to
 * disagree loudly when the region is not a constant-width stroke, not to measure one.
 *
 * It also assumes a **ribbon-like** region, one that collapses in a single direction. A
 * region that collapses in two directions at once (a square, a wide blob) inverts twice
 * and regains a positive signed area, so the bracket check fails and this returns null.
 * That is the right answer for those shapes — they are not strokes — but it is a
 * limitation of the method rather than a judgement about the shape.
 *
 * @returns {number | null}  half-width, or null when the region never collapses within
 *   the bracket (which is itself evidence that it is not a stroke)
 */
export function erosionHalfWidth(pth, opts = {}) {
  const area0 = pathArea(pth);
  if (Math.abs(area0) <= EPS) return null;
  const orient = Math.sign(area0) || 1;
  const box = pathBoundingBox(pth);
  const scale = box === null ? 1 : Math.hypot(box.maxX - box.minX, box.maxY - box.minY);
  const tolerance = opts.tolerance;

  let lo = 0; // survives
  let hi = opts.maxHalfWidth ?? scale / 2; // expected to have collapsed
  if (erodedSigned(pth, hi, orient, tolerance) > 0) return null;

  for (let i = 0; i < EROSION_STEPS; i++) {
    const mid = 0.5 * (lo + hi);
    if (erodedSigned(pth, mid, orient, tolerance) > 0) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

/**
 * Width by boundary pairing: the separation that the most boundary length agrees on.
 *
 * Runs come from `matchedRuns` (F7) — maximal stretches of boundary that face each other
 * at a constant distance with anti-parallel tangents, which is precisely what the two
 * sides of a stroke do. Weighting by run length is what makes this a *mode* rather than
 * an average: a long stretch of genuine ribbon outvotes any number of short accidents.
 *
 * @returns {{width:number, support:number, spread:number, runs:object[]} | null}
 *   `support` is the boundary length backing the winning width.
 */
export function pairWidth(pth, opts = {}) {
  const runs = matchedRuns(pth, pth, opts);
  if (runs.length === 0) return null;

  // Cluster runs by distance and pick the cluster with the most length behind it.
  const tol = opts.widthTolerance ?? (opts.distanceTolerance ?? 1e-3) * 10;
  const clusters = [];
  for (const run of runs) {
    const hit = clusters.find((c) => Math.abs(c.width - run.distance) <= tol);
    if (hit === undefined) {
      clusters.push({ width: run.distance, support: run.length, runs: [run] });
    } else {
      // Length-weighted mean keeps the cluster centred as it absorbs runs.
      const total = hit.support + run.length;
      hit.width = (hit.width * hit.support + run.distance * run.length) / total;
      hit.support = total;
      hit.runs.push(run);
    }
  }
  clusters.sort((a, b) => b.support - a.support);
  const best = clusters[0];
  const spread = Math.max(...best.runs.map((r) => r.spread));
  return { width: best.width, support: best.support, spread, runs: best.runs, clusters };
}

/**
 * The stroke width of a region, cross-checked by two independent estimators.
 *
 * Returns null when the two disagree beyond `agreement` — which is the useful answer for
 * a shape that was never a stroke, since neither estimator can tell that alone.
 *
 * @param {object} pth  a single filled region (see `segmentRegions` for arbitrary artwork)
 * @param {{widthRange?:[number,number], agreement?:number, tolerance?:number}} [opts]
 * @returns {{width:number, confidence:number, pairs:number|null, erosion:number|null,
 *            support:number, spread:number} | null}
 */
export function strokeWidthOf(pth, opts = {}) {
  const box = pathBoundingBox(pth);
  if (box === null) return null;
  const scale = Math.hypot(box.maxX - box.minX, box.maxY - box.minY);
  const [wMin, wMax] = opts.widthRange ?? [scale * 1e-3, scale];

  const pairs = pairWidth(pth, { ...opts, distanceRange: [wMin, wMax] });
  const half = erosionHalfWidth(pth, { ...opts, maxHalfWidth: wMax / 2 });
  const erosion = half === null ? null : half * 2;

  if (pairs === null && erosion === null) return null;
  if (pairs === null || erosion === null) {
    // One estimator only. Confidence is deliberately asymmetric: pairing is the
    // discriminating measurement (a real ribbon has a sharp, well-supported mode), while
    // erosion alone proves very little — every convex-ish blob has a collapse radius.
    const width = pairs === null ? erosion : pairs.width;
    if (width < wMin || width > wMax) return null;
    return {
      width,
      confidence: pairs === null ? 0.25 : 0.6,
      pairs: pairs === null ? null : pairs.width,
      erosion,
      support: pairs === null ? 0 : pairs.support,
      spread: pairs === null ? 0 : pairs.spread,
    };
  }

  // Erosion is deliberately loose (see `erosionHalfWidth`): the offset's round connectors
  // move the crossing by a few percent, so this threshold asks "same ballpark", not
  // "same number". The pairing estimate is what gets reported.
  const agreement = opts.agreement ?? 0.12;
  const disagreement = Math.abs(pairs.width - erosion) / Math.max(pairs.width, erosion, EPS);
  if (disagreement > agreement) return null;
  const width = pairs.width; // the pairing estimate is the sharper of the two
  if (width < wMin || width > wMax) return null;
  return {
    width,
    confidence: Math.max(0, 1 - disagreement / agreement),
    pairs: pairs.width,
    erosion,
    support: pairs.support,
    spread: pairs.spread,
  };
}
