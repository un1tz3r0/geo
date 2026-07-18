# Changelog

All notable changes to `@geo/paths`. Grouped by Added/Changed/Fixed/Removed.

## 2026-07-18

### Added
- Project scaffold: `package.json` (`type: module`, zero runtime deps), `node --test`
  wired via `npm test`, three-layer `src/` layout (`core` / `io` / `raster`).
- **Phase 0 — core value types:**
  - `src/core/tolerance.js` — single numeric-tolerance policy (`EPS` + named derivatives,
    `eq`, `isZero`, `clamp01`, `signum`).
  - `src/core/vec2.js` — `Vec2` value type and algebra (add/sub/scale/dot/cross/len/
    normalize/perp/lerp/rotate/angle/dist/eq).
  - `src/core/roots.js` — real-root solvers `linearRoots`, `quadraticRoots`, `cubicRoots`.
  - `src/core/segment.js` — segment constructors `line`/`quad`/`cubic`/`arc` (arcs kept as
    a first-class type) with validation, plus `startPoint`/`endPoint`.
  - `src/core/path.js` — `subpath`/`path` constructors, fill rule carried on `Path`.
  - `src/index.js` — curated public surface.
  - Tests: 37 cases across tolerance/vec2/roots/segment/path + a smoke test asserting the
    public API and the kernel-imports-no-io/raster layering rule.
- Docs: `DESIGN.md`, `README.md`, and this changelog.
- **Phase 1 — SVG parse/serialize (`src/io/svg.js`):**
  - `parsePath(d)` — full `d`-grammar: all commands, absolute/relative, implicit command
    repetition, S/T smooth-curve reflection, packed arc flags, scientific notation and
    packed-negative numbers. Arcs preserved as true `arc` segments; degenerate arcs
    (zero radius / zero length) handled per SVG rules.
  - `serializePath(path, {precision})` — deterministic canonical absolute output.
  - Round-trip defined as geometric stability; canonical string is idempotent.
  - Tests: 21 SVG unit/round-trip cases + a language-neutral golden corpus
    (`tests/corpus/svg.json`) executed by `tests/corpus.test.js`. Suite: 62 passing.
- **Phase 2 — geometry kernel (`src/core/{line,quad,cubic,arc}.js` + dispatchers in
  `segment.js`):**
  - Per-type primitives: `pointAt`, `derivativeAt`, `boundingBox` (exact), `splitAt`, plus
    `arcCenter` (SVG endpoint→center parameterization with radius correction).
  - Generic kernel: `tangentAt`/`normalAt` (unit; left normal), `arcLength`/`arcLengthTo`
    (composite Gauss–Legendre, `src/core/quadrature.js`), `flatten`/`flattenParam`
    (adaptive), `nearestPoint` (seed + Newton; closed form for lines), and `intersect`
    (transversal crossings via flatten + 2D-Newton refine; degeneracies deferred to F6).
  - Tests: 17 invariant/cross-check cases (endpoint hits, bbox tightness, split remap,
    length vs polyline, tangent/normal orthogonality, nearest-vs-sampling, line/arc/cubic
    intersections) + 4 kernel golden-corpus cases (`tests/corpus/kernel.json`).
    Suite: **79 passing**.
- Docs: added `REFERENCE.md` (public API surface).
