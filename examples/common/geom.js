// examples/common/geom.js — pure, DOM-free helpers shared by the demos.
//
// Everything here is deliberately free of `window`, `document`, and canvas so it can be
// imported and unit-tested under `node --test` (see tests/examples.test.js). The demos
// layer render/drag/ui on top of these primitives.
//
// Coordinate spaces:
//   world  — the path's own coordinates (what the geometry kernel sees)
//   screen — canvas pixels. y grows downward in both spaces (SVG convention), so a view
//            is a pure scale + translation with no axis flip.

/** Linear interpolation. */
export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** Clamp v into [lo, hi]. */
export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Euclidean distance between two {x,y} points. */
export function dist(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/** Format a number for on-screen readouts (fixed precision, no trailing "-0"). */
export function fmt(n, precision = 1) {
  const s = n.toFixed(precision);
  return s === `-${(0).toFixed(precision)}` ? (0).toFixed(precision) : s;
}

/**
 * Axis-aligned bounds of a list of {x,y} points. Returns null for an empty list so
 * callers can decide on a fallback viewport.
 */
export function boundsOfPoints(points) {
  if (!points || points.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

/**
 * Compute a {scale, tx, ty} that fits `bounds` into a width×height canvas with `padding`
 * pixels of margin, centered. A degenerate (zero-size) bounds falls back to scale 1.
 */
export function fitView(bounds, width, height, padding = 40) {
  if (!bounds) return { scale: 1, tx: width / 2, ty: height / 2 };
  const w = bounds.maxX - bounds.minX;
  const h = bounds.maxY - bounds.minY;
  const availW = Math.max(1, width - 2 * padding);
  const availH = Math.max(1, height - 2 * padding);
  const scale = w > 0 || h > 0 ? Math.min(w > 0 ? availW / w : Infinity, h > 0 ? availH / h : Infinity) : 1;
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  return { scale: s, tx: width / 2 - cx * s, ty: height / 2 - cy * s };
}

/**
 * A view is a scale + translation mapping world↔screen. Pass {scale, tx, ty} (e.g. from
 * fitView) and get back the same fields plus toScreen/toWorld converters.
 */
export function makeView({ scale = 1, tx = 0, ty = 0 } = {}) {
  return {
    scale,
    tx,
    ty,
    toScreen(p) {
      return { x: p.x * scale + tx, y: p.y * scale + ty };
    },
    toWorld(p) {
      return { x: (p.x - tx) / scale, y: (p.y - ty) / scale };
    },
  };
}

/**
 * Return the index of the point in `pts` nearest to `probe` within `radius`, or -1 if
 * none qualifies. `pts` and `probe` must share a coordinate space (hit-testing in screen
 * space keeps the pick radius a constant number of pixels regardless of zoom).
 */
export function hitTest(pts, probe, radius) {
  let best = -1;
  let bestD = radius;
  for (let i = 0; i < pts.length; i++) {
    const d = dist(pts[i], probe);
    if (d <= bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}
