// @geo/paths — public API surface.
//
// Curated re-exports grouped by concern. The kernel (src/core) never imports from io/ or
// raster/; this index is the one place that composes the layers for consumers.

// --- core value types & algebra ---
// `vec2` is the constructor (most-used entry); `Vec2` is the algebra namespace
// (Vec2.add, Vec2.dot, …). Both point at the same module.
export { vec2 } from './core/vec2.js';
export * as Vec2 from './core/vec2.js';
export {
  EPS,
  EPS_COINCIDENT,
  EPS_PARAM,
  EPS_ANGLE,
  FLATNESS,
  eq,
  isZero,
  clamp01,
  signum,
} from './core/tolerance.js';
export { quadraticRoots, cubicRoots, linearRoots } from './core/roots.js';

// --- geometry primitives ---
export {
  LINE,
  QUAD,
  CUBIC,
  ARC,
  line,
  quad,
  cubic,
  arc,
  startPoint,
  endPoint,
  // kernel (F1)
  pointAt,
  derivativeAt,
  tangentAt,
  normalAt,
  boundingBox,
  splitAt,
  flatten,
  flattenParam,
  arcLength,
  arcLengthTo,
  nearestPoint,
  intersect,
} from './core/segment.js';
export { arcCenter } from './core/arc.js';
export {
  NONZERO,
  EVENODD,
  subpath,
  path,
  subpathStart,
  subpathEnd,
} from './core/path.js';

// --- I/O ---
// `svg` namespace (svg.parsePath, svg.serializePath) plus top-level convenience.
export * as svg from './io/svg.js';
export { parsePath, serializePath } from './io/svg.js';
