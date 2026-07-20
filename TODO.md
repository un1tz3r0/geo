# TODO — @geo/paths

Plan: `~/.claude/plans/spicy-kindling-cerf.md` · Brief: `prompts/js-path-kernel.md`

## Phase 0 — scaffold + core value types ✅
- [x] package.json (type:module), repo scaffold, `node --test` wired
- [x] tolerance.js (EPS policy + eq/isZero/clamp01) + tests
- [x] vec2.js (algebra) + tests
- [x] roots.js (quadratic/cubic) + tests
- [x] segment/path constructors (line/quad/cubic/arc/subpath/path) + validation + tests
- [x] index.js public surface + smoke test (kernel imports no io/raster)
- [x] seed DESIGN.md / README.md / CHANGELOG.md

## Phase 1 — F0 SVG parse/serialize ✅
- [x] tokenizer (number/flag/command edge cases)
- [x] parsePath (all commands, relative/absolute, implicit repeat, S/T reflection, arcs kept)
- [x] serializePath (canonical, deterministic)
- [x] round-trip + edge-case tests; seed JSON corpus + runner (`tests/corpus.test.js`)

## Phase 2 — F1 kernel ✅
- [x] pointAt/derivativeAt/tangentAt/normalAt (all types)
- [x] arcLength/arcLengthTo (all types)
- [x] boundingBox (all types)
- [x] splitAt (all types)
- [x] flatten (adaptive) + arcCenter
- [x] nearestPoint (all types)
- [x] intersect (transversal; TODO(F6) for degeneracies)
- [x] invariant + cross-check tests; extend JSON corpus

## Phase 3 — F4 part 1: supersample rasterizer
Plan: `~/.claude/plans/snazzy-wondering-sparrow.md`
- [x] tolerance.js: FLATNESS_RASTER; path.js: pathBoundingBox
- [x] core/winding.js: windingAt/containsPoint (exact, y-monotone + closed-form roots) + tests
- [x] raster/edges.js: pathToEdges (flatten→transform→close) + fitTransform
- [x] raster/scanline.js: scanlineCrossings + fill-rule mappers
- [x] raster/supersample.js + raster/rasterize.js (mode dispatch, validation)
- [x] raster/debug.js: coverageToAscii/coverageToPgm
- [x] index.js exports; smoke test: raster imports core only
- [x] tests (invariants, area sums, fill rules) + corpus raster.json seed; CHANGELOG note

## Phase 4 — F2 + F3
- [x] segment.js: tAtLength (Newton/bisection inverse arc length) + tests
- [x] core/nearest.js: nearestPointToPath (bbox pruning, side w/ corner bisector) + tests
- [x] core/sample.js: samplePath (count|spacing, arc length) + nodeNormals + tests
- [x] index.js exports; corpus nearest.json; CHANGELOG note
- [x] path.js: closingChord — implicit `Z` chord included in boundary walks (found
      during testing: sampling/nearest previously missed a closed square's fourth edge)

## Phase 5 — F4 part 2: analytic + hybrid
- [x] raster/analytic.js: signed-area accumulation (font-rs/FreeType refs in comments)
- [x] raster/hybrid.js: exact-x intervals × ySamples
- [x] rasterize default mode → 'analytic' (CHANGELOG)
- [x] cross-method tests (analytic↔supersample↔hybrid), polygon-exactness, area sums
- [x] corpus analytic/hybrid cases; DESIGN.md raster section (coverage semantics,
      accumulation math, fill-rule mapping + evenodd caveat)

## Phase 6 — F5 offset / stroke-to-path
Plan: `~/.claude/plans/mossy-puzzling-cookie.md`
- [x] kernel: `derivative2At` + `curvatureAt` (all types), `reverseSegment`/`reverseSubpath` + tests
- [x] offset.js part 1: `offsetSegment` — exact line/circular-arc, subdivide-and-fit
      cubic approximation for quad/cubic/elliptical + tests (sampled distance ≈ |d|)
- [x] offset.js part 2: joins (round/miter+limit/bevel, concave connector) +
      `offsetSubpath`/`offsetPath` + tests (circle exact, offset-back ≈ identity)
- [x] stroke.js: caps (butt/round/square) + assembly (open→1 closed outline,
      closed→annulus pair) + tests (rect exactness, raster area, miterLimit fallback)
- [x] index.js exports + smoke test; corpus offset.json; DESIGN/REFERENCE/CHANGELOG

## Phase 7 — F6 boolean ops / cut
Plan: `~/.claude/plans/mossy-puzzling-cookie.md` (engine: classify+rechain, per user)
- [x] A1: intersections.js closed-form pairs (line/line+overlap, line/quad, line/cubic,
      line/arc, circle/circle+overlap) + tests
- [x] A2: general curve/curve (bbox subdivision + Newton, tangential flag, overlap
      sampling, dedupe/snap to 0/1); segment.js `intersect` → thin wrapper; corpus
- [x] B: cut.js `cutPath` (split at sorted params, chord materialized) + tests + corpus
- [x] C1: boolean.js classify (midpoint containsPoint, own fill rules) + op table +
      rechain + `union`/`intersection`/`difference`/`xor` + property/exact tests +
      loop-orientation normalization (evenodd holes → additive nonzero windings)
- [x] C2: degeneracy suite (full/partial shared edge, corner touch, identical,
      tangential ext/int, nested) + corpus boolean.json + docs (DESIGN engine +
      overlap table, REFERENCE, CHANGELOG)
- [x] D (stretch): `simplify` self-union; exit to own phase after 3 stuck attempts.
      Scope per user (2026-07-20): transversal **and** coincident (doubled-edge)
      degeneracies; booleanPath auto-simplifies inputs behind a self-intersection probe.
  - [x] D1: cut.js self machinery — `segmentSelfIntersections` (cubic self-loop via
        recursive half-split), `cutSelfPath` (every boundary segment cut against all
        others + own loops), `pathSelfIntersects` probe (bbox prefilter, early exit)
        + tests
  - [x] D2: boolean.js `simplify` — side-sampled piece classification (keep pieces
        where filledness flips across ±ε·normal, oriented fill-left), coincident-group
        dedup (one representative or drop-all), rechain + tests (figure-eight
        nonzero/evenodd, crossing subpaths, doubled edges, loop cubic, idempotence)
  - [x] D3: booleanPath fast path — probe inputs, simplify only when self-intersecting
        + tests (self-intersecting operands; clean-input behavior unchanged)
  - [x] D4: acceptance (`simplify(stroke(...))` raster-area + connector removal on
        Phase 6 elbow/square) + index export/smoke + corpus + docs

## Phase 8 — F9 spiro ↔ SVG (moved ahead of F7/F8 per user, 2026-07-20)
Reference: libspiro `spiro.c` (GPLv3 — algorithm reference only, clean implementation;
math from Levien's thesis). Behavior should match FontForge; round-trips are
tolerance-based, never exact — tests assert shape deviation within chosen tolerances.
- [x] E1: src/spiro/solve.js part 1 — `integrateSpiro` (Gauss–Legendre over the
      polynomial spiral, subdivision scaled by bend), `computeEnds` (endpoint
      th/k/k′/k″ vs chord + arclength rescale), `setupPath` (bbox normalization,
      chords/bends, anchor+handle phantom segment) + unit tests (line/arc limits,
      symmetry identities)
- [x] E2: solve — per-knot constraint rows (crossing θ/k/k′/k″ by type: o=G4 4,
      c=G2 2, [/]=1-sided, v/{/} free; jj/j walk incl. cyclic wrap + start offsets),
      numeric pderivs, dense Newton solve (mod-nmat indexing replaces banded+cyclic
      triplication), ks wrap, ≤60 iters to norm < 1e-12 + convergence tests
- [x] E3: bézier emission (bend ≤ 1e-8 → line; bend < 1 rad or depth > 5 → one cubic
      via th_even/th_odd ⅓-handles; else curvature-poly halving) + `spiroToPath`
      API (contour = {points:[{x,y,type}],closed}, long + FF letter type names,
      validation) + behavior tests: 'v' square exact, 4-'o' near-circle (radial +
      area tolerance), tangent/curvature continuity at o/c knots, [/] straight
      stretch, a/h fixed tangent, open {…}, degenerate/error inputs
- [x] E4: src/spiro/fit.js `pathToSpiro` — node classification (corner 'v' via
      tangent break, smooth 'o', line runs bracketed [/] or 'v'), deviation-driven
      knot insertion loop (split worst spans, re-solve, cap rounds) + round-trip
      tests within tolerance both directions (polygon exact, circle, cubic blob,
      open polyline)
- [x] E5: index exports + spiro layering smoke test + corpus spiro cases
      (tolerance-based region/deviation observables) + DESIGN/REFERENCE/CHANGELOG

## Examples — interactive demos (started 2026-07-20, per user)
Goal: discoverable, real-time demos — draggable handles on control points, live
geometry reaction, toggleable overlays (normals, tangents, miter apexes, arc
centers; construction lines dashed in the secondary accent color). HTML + canvas
(`Path2D(serializePath(...))` — showcases SVG I/O), no build step.
- [x] X1: scaffolding — `examples/serve.js` (tiny static server, `npm run examples`),
      shared kit `examples/common/` (render.js: palette/paths/dots/arrows/dashes;
      drag.js: pointer handles + hover; ui.js: declarative control panel;
      geom.js: pure node-importable helpers) + smoke test for the pure parts
      (`tests/examples.test.js`, 6 cases). Server is root-scoped with URL-parser
      traversal defense; no build step (browser imports `../../src/index.js` directly).
- [x] X2: `index.html` + demo 1 `playground.html` — editable path (anchors + cubic
      handles + arc), overlays: bbox, samples w/ normals+tangents, arc center,
      flatten; live nearest-point-to-cursor witness; two-way d-string field
      (parsePath/serializePath round-trip). Also `common/demo.css` (shared styling);
      path-derived handle model (extractHandles) so any parsed `d` edits cleanly;
      live arc rx/ry/rotation/flag controls; landing page with serializePath-generated
      SVG thumbnail. Verified in Chrome: no console errors, live drag, d-string
      re-parse (valid + invalid), arc-slider sync. (In X3 the handle-extraction logic
      was lifted to `common/handles.js` and unit-tested; playground now imports it.)
- [x] X3: demo 2 `offset-stroke.html` — draggable base path; offset ±d, stroke
      outline w/ width/cap/join/miterLimit; base normals as construction; "trim with
      simplify()" toggle. Also extracted `common/handles.js` (path-derived handle
      model, unit-tested) + `common/stage.js` (canvas/view/resize lifecycle) +
      `render.drawHandles`/`drawHandleGuides` helpers, reused by X3–X6.
- [x] X4: demo 3 `booleans.html` — editable cubic blob A + parametric circle B
      (center+radius handles), op selector (union/intersect/difference/xor), filled
      result, input outlines as construction, subpath/segment readout. All four ops
      verified in Chrome (xor → 2 subpaths).
- [x] X5: demo 4 `spiro.html` — draggable typed knots (per-type glyphs), type
      editing, add/remove knots, open/closed toggle, emitted-Bézier construction
      handles, live emitted d-string + "fit from d" (pathToSpiro round-trip).
- [x] X6: demo 5 `raster.html` — magnified coverage grid over an editable pentagram,
      mode select (analytic/supersample/hybrid), nonzero vs even-odd (hollow center)
      fill rules, resolution + samples sliders. World→device→screen composed to one view.
- [x] X7: verified every page in Chrome (console clean, live drag, op/fill-rule/
      d-string round-trips, all 5 landing thumbnails) + README examples section +
      CHANGELOG + commit. Bug found & fixed during verification: the four new demo
      files were missing their closing `</script>` tag (browser kept the script in
      the DOM but never executed it — silent blank page).

---
_Phases 0–8 complete (F0–F6 + F9 spiro) — 328 tests passing (`npm test`).
Interactive example demos (`examples/`) COMPLETE: X1–X7 (landing + 5 demos).
Next: F7 nearest path-to-path, F8 fill-between (brief §10)._
