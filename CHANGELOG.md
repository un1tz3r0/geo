# Changelog

All notable changes to `@geo/paths`. Grouped by Added/Changed/Fixed/Removed.

## 2026-07-18 (later)

### Added
- **Phase 3 — exact winding + supersample rasterizer (F4 part 1):**
  - `src/core/winding.js` — `windingAt` (exact signed winding on the true curves:
    y-monotone splitting at `dy/dt = 0` roots + closed-form crossing parameters,
    half-open vertex rule) and `containsPoint` (nonzero/evenodd).
  - `src/core/path.js` — `pathBoundingBox` (exact union of segment boxes).
  - `src/core/tolerance.js` — `FLATNESS_RASTER` (0.25 device px) added to the policy.
  - New `src/raster/` layer (imports core only, enforced by smoke test):
    `edges.js` (path → flattened directed device-space edges + `fitTransform`),
    `scanline.js` (shared crossing routine + fill-rule mappers),
    `supersample.js` (N×N regular-grid coverage, default 4×4),
    `rasterize.js` (public entry, plain-array `{width, height, data}` buffer),
    `debug.js` (`coverageToAscii`, `coverageToPgm` — pure string producers).
  - Tests: winding invariants incl. a dense flattened-oracle cross-check; rasterizer
    exactness on pixel-aligned rects, area sums, fill rules, determinism, validation.
    New corpus files `tests/corpus/path.json` (winding/contains) and
    `tests/corpus/raster.json` (coverage grids + sums). Suite: **113 passing**.
- Docs: DESIGN.md winding/rasterization section; REFERENCE.md raster API.

- **Phase 4 — F2 nearest-point-to-path + F3 sampling/normals:**
  - `src/core/segment.js` — `tAtLength` (inverse arc length; Newton guarded by a
    bisection bracket, unconditionally convergent).
  - `src/core/nearest.js` — `nearestPointToPath(q, path)`: branch-and-bound over the
    kernel's per-segment `nearestPoint` with exact-bbox lower-bound pruning; signed
    `side` via the left normal, using the corner angle-bisector pseudo-normal at
    segment junctions.
  - `src/core/sample.js` — `samplePath` (equal arc-length sampling, `{count}` or
    `{spacing}`, closed subpaths skip the seam duplicate) and `nodeNormals`
    (per-junction miter-bisector normals with 180°-cusp fallback).
  - `src/core/path.js` — `closingChord(sp)`: the implicit `Z` chord as a real segment;
    boundary walks (nearest/sampling/normals) now include it (`segIndex =
    segments.length`), matching SVG geometry.
  - Tests: property checks against dense-sampling oracles, side-vs-winding consistency,
    inverse-arc-length round-trips, seam/cusp/corner cases; corpus
    `tests/corpus/nearest.json`. Suite: **135 passing**.

- **Phase 5 — analytic + hybrid rasterization (F4 part 2):**
  - `src/raster/analytic.js` — exact signed-area accumulation (font-rs / FreeType
    `ftgrays.c` method, cited in comments): per-cell trapezoid deposits + row prefix
    sum; exact on polygons to f64 rounding, both fill rules (evenodd caveat documented
    in DESIGN.md).
  - `src/raster/hybrid.js` — exact winding intervals in x × `ySamples` sub-scanlines
    in y (default 4).
  - Tests: polygon-exactness (fractional rect per-pixel vs geometric overlap at 1e-12,
    triangle Σ = exact area at 1e-9), three-way cross-method agreement on
    rect/triangle/circle/star, evenodd fold/saturation, buffer-edge clipping.
    Corpus: analytic + hybrid coverage/sum cases. Suite: **149 passing**.

### Changed
- **`rasterize` default mode is now `'analytic'`** (the brief's reference method);
  Phase 3 callers relying on the implicit `'supersample'` default should pass
  `mode: 'supersample'` explicitly.

### Fixed
- DESIGN.md referenced the corpus runner as `tests/corpus-runner.js`; the actual file is
  `tests/corpus.test.js`. README status blurb no longer predates Phases 1–2.
- Closed subpaths' implicit closing chord was invisible to boundary-geometry queries
  (a closed square effectively had three sides for nearest/sampling); fixed via
  `closingChord` (see Phase 4 above).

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
