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

## Phase 9 — F7 nearest path → path (brief §5, §10) ✅
Items lettered **N1–N5** (not F*, which would collide with the feature codes F0–F11).
Contract per brief §5: `{distance, a: Witness, b: Witness}` where a Witness is either a
point (`{subpathIndex, segIndex, t, point}`) or a parameter *interval*
(`{subpathIndex, segIndex, t0, t1, …}`) when a positive-measure set of points ties
within ε. Distance is **boundary-to-boundary**, not region-to-region (nested disjoint
boundaries report their gap, not zero).
- [x] N1: `core/distance.js` — `segmentDistance(a, b)`: nearest point pair between two
      segments. Closed form for line/line (incl. parallel/degenerate) and the concentric
      circular-arc case; generic = flatten-seeded alternating projection (kernel
      `nearestPoint` ping-pong) then a 2×2 Newton polish on ∇‖A(ta)−B(tb)‖² = 0, with a
      bracket guard. Returns {dist, tA, tB, pA, pB, tangential} + per-type-pair tests
      (16 pairs, cross-checked against dense sampling)
- [x] N2: `nearestPathToPath(a, b)` — branch-and-bound over segment pairs ordered by
      bbox↔bbox lower bounds (mirrors `nearestPointToPath`'s pruning), boundary walk
      includes the closing chord (`boundarySegments`), zero-distance short-circuit via
      the F6 intersection probe. Point witnesses only + tests (disjoint circles, nested,
      touching, crossing → 0, open vs closed, empty-path null)
- [x] N3: interval witnesses — detect ties (**all** pairs within ε of the minimum, not
      just the branch-and-bound winner: a parallel stretch usually surfaces on a
      different pair than the one b&b settles on) and grow each into a maximal parameter
      run by bisecting the |d(t) − dmin| ≤ ε boundary; drop entries subsumed by a longer
      run; `nearestRuns` returns the whole tied set, longest first. Runs stay
      **per segment pair** — a Witness addresses one segment, so a tie continuing across
      a junction is consecutive entries, not one merged witness; cross-junction
      stitching moved to N4, which is where F11 actually needs it. Interval vs point is
      decided by run *length* (`minRunLength`, default 1e-3 × bbox diagonal), because a
      transversal minimum broadens quadratically and so grows a microscopic run under
      any finite ε + tests (parallel lines, concentric arcs, coincident overlap, a
      genuine single-point minimum stays a point witness)
- [x] N4: **hoisted primitives for Phase 12 (F11)** — `oppositePoint(pth, loc, opts)`
      (inward-normal ray from a boundary location to its first re-hit, with distance and
      the anti-parallel tangent test) and `matchedRuns(a, b, opts)` (maximal stretches
      running equidistant and anti-parallel, as witness-interval pairs; `a === b` is the
      stroke-outline case). Built on N1/N3, exported in their own right + tests
- [x] N5: `index.js` exports + layering smoke test; corpus `nearest-path.json`;
      REFERENCE section; DESIGN "Nearest path → path" (witness contract, pruning,
      tie/interval rule); CHANGELOG
- **Hoisted requirement (for Phase 12, F11):** the sub-feature *interval* witness
  (`{segIndex, t0, t1}`, brief §5) is exactly the "these two boundary stretches run
  equidistant and anti-parallel" primitive that centerline recovery needs. Design it as
  a reusable, exported primitive — not an internal detail of the distance query — and
  include an "opposite point" query (inward-normal ray from a boundary location to its
  first re-hit, with the anti-parallel test) in the same module.

## Phase 10 — F8 fill-between regions (brief §1, §10) ✅
Items lettered **G1–G4**. "Region(s) enclosed between two paths / the area swept between
them." Two input shapes, one contract: `fillBetween(a, b, opts) → Path` and
`areaBetween(a, b, opts) → number`.
- [x] G1: exact `pathArea(pth)` — Green's theorem `∮x dy` per segment type (closed form
      for line/quad/cubic; arc via the center parameterization), subpaths implicitly
      closed, signed (holes wound the other way subtract). **Hoisted for Phase 12 (J1)**,
      which needs it for the erosion-based width estimator + tests (unit square/circle
      exactly, orientation flips sign, cross-checked against raster coverage sums)
- [x] G2: `fillBetween` for **open** inputs — the ribbon bounded by a, b and a link at
      each end: pair the ends (direct vs crossed, chosen by total link length unless
      `pairing` says otherwise), walk a forward and b reversed, close with `link:'line'`
      (default) or leave the ends open. Crossing inputs make the loop self-intersect, so
      the result is passed through `simplify` + tests (parallel lines → exact rectangle,
      crossing curves → two lobes, pairing choice, degenerate/empty inputs)
- [x] G3: `fillBetween` for **closed** inputs — the region covered by exactly one of the
      two, i.e. `xor` (which is the annulus when one is nested inside the other), routed
      through the F6 engine with the fill rules honoured + tests (concentric circles →
      annulus with a hole, overlapping blobs, one-inside-the-other, mixed open/closed
      rejected with a clear error)
- [x] G4: `areaBetween` = the filled area of `fillBetween` (signed sum over the
      simplified result, so crossing ribbons count each lobe positively); index exports
      + layering smoke test; corpus `between.json`; REFERENCE + DESIGN + CHANGELOG

## Phase 11 — F10 corner treatments: fillet / chamfer / unfillet / unchamfer ✅
Plan: `~/.claude/plans/okay-claude-i-d-like-floofy-meadow.md` · scope per user (2026-07-21).
Missing from the original brief; runs after F7/F8. Forward ops must be *exactly* tangent
(Newton-polished, not merely offset-approximation-accurate); reverse ops must refuse
degenerate geometry rather than guess at it.
- [x] H1: kernel — `subsegment(seg, t0, t1)` over an *arbitrary* param range, including
      t<0 / t>1 (Bézier blossom/unsplit, arc theta-range extension, line extrapolation);
      `meta` convention (optional field, propagated by splitAt/subsegment/reverseSegment,
      dropped by SVG I/O and booleans); `linearizePath(pth, tol)` marking its output
      `meta.origin='flatten'`; offsetSegment fit chains marked `origin:'offset-fit'`
- [x] H2: `core/corners.js` — `pathCorners(pth)`: every interior junction plus the seam
      of closed subpaths (via cut.js `boundarySegments`), reporting
      {subpathIndex, segIndex, point, tangentIn, tangentOut, turn, angle, convexity}
      + tests (open vs closed, seam, tangent-continuous joints reported with angle≈π)
- [x] H3: `core/fillet.js` part 1 — `filletCorner(a, b, radius, opts)`:
      inward-offset seed → 2×2 Newton on A(ta)+r·n − B(tb)−r·n (Jacobian from
      `curvatureAt`) → tangency residual ≤ EPS_COINCIDENT; returns {a', arc, b', ta, tb,
      center} or a skip reason. **No separate line/line + line/arc closed form was
      needed**: `offsetSegment` is exact for lines and circular arcs and
      `intersectSegments` is closed-form for those pairs, so the seed alone already
      solves them exactly — a hand-written branch would only duplicate it.
      Arc sweep/turn-sign convention copied from offset.js `joinAtCorner` (`sweep: turn>0`)
      + per-type-pair test table (16 pairs) asserting |dist(center,curve) − r| and
      tangent continuity at both joints
- [x] H4: fillet part 2 — per-corner guards, each with a named reason:
      `angle-too-shallow` / `angle-too-sharp` (`minAngle`, default 5°, gating both ends
      of the range), `radius-exceeds-feature` (tangency pinned at a neighbour's far end),
      `radius-exceeds-curvature` (1 − d·κ ≤ 0 — the radius reaches past the local centre
      of curvature, where the inward offset has folded through itself), `no-solution`.
      The `ok` result also reports `interiorAngle` + `setbackA`/`setbackB` (arc length
      given up per neighbour), which is the input the path-level budget needs.
      **Moved to H5** (they are inherently path-level, not per-corner): `budget-shared`
      with `overlap:'clamp'|'skip'|'error'`, and the `verify` post-probe via
      `pathSelfIntersects`.
- [x] H5: `chamferCorner` + path-level ops — chamfer parameterized by
      `{distance}` (equal arc-length setback, default), `{distances:[d1,d2]}`, or
      `{radius}` (chord of the equivalent fillet, reusing the H3 solver);
      `filletPath` / `chamferPath` (radius may be a number or `(corner)=>number|null`,
      plus a `select` predicate), two-pass plan→budget→apply, never mutating;
      `planFillets(pth, opts)` / `planChamfers` expose the decision list; `overlap`
      (clamp/skip/error) and the `verify` self-intersection post-probe moved here from H4
      + tests (polygon exactness, arc-neighbor cases, closed-seam corner, budget
      conflicts, raster-area sanity, fillRule preserved)
- [x] H6: `core/unfillet.js` detection — `findFillets(pth, opts)`:
      arc-ness (true arc with rx≈ry, or least-squares circle fit to a quad/cubic with a
      max-deviation check) / line-ness for chamfers; tangent continuity at both joints;
      **evenness** — center equidistant (=r) from both neighbors with the tangency points
      at the joints; radiusRange and minAngle gates; `meta.origin` used as a hint only
      (detection must work on tag-free imported paths)
      + tests over hand-built and offset/stroke-derived geometry.
      Also lands `meetExtended(a, b)` in corners.js (hoisted for Phase 12): extend both
      neighbours past their endpoints via `subsegment` and return the crossing *in front
      of* both — never one inside them. **Finding:** a chamfer is not locally
      distinguishable from an ordinary edge — every edge of a chamfered square is an even
      bridge between two corners, and a near-regular octagon reads both ways at once. The
      radius range is what separates them (as specified); where it cannot, the detector
      reports both readings instead of picking one.
- [x] H7: unfillet — **degenerate-run rejection** (the crux): group maximal runs of
      adjacent candidates (separated by ≤ `maxGapSegments` untreated segments); reject a
      run when radii vary slowly, sweeps are small (≤ `sliverAngle`, default 15°), and the
      run's joint polyline fits a single line or a single circle within `runFitTolerance`
      → reason `linearization-run`; plus `minRadius` → `sliver`.
      **Correction to the plan:** "interleaved spans short relative to r" is backwards and
      was dropped — in a linearize-then-fillet artifact the spans are the polygon's
      chords, *far longer* than the sliver radii (a 32-gon of r=100 rounded at 1.5 has
      19-long spans), so requiring short spans made the rejection never fire on the case
      it exists for. Small sweeps are what keep a rounded hexagon on the design side.
      + tests: a linearized circle with tiny fillets is left untouched; a genuine
      3-corner rounded polygon is not; near-threshold cases both ways
- [x] H8: unfillet — removal + API: extend both neighbors with `subsegment` beyond
      [0,1] (budget `extendFactor`, default 4× the fillet chord), meet via
      `intersectSegments`, require the corner on the outside of the removed arc, trim
      and rechain; `unfilletPath` / `unchamferPath` (+ combined `uncornerPath`);
      round-trip tests (`unfillet(fillet(poly,r)) ≈ poly` exactly for polygons,
      `fillet(unfillet(x),r) ≈ x`, idempotence, `unfillet(stroke(round-join))` →
      mitered outline — documented behaviour); index exports + layering smoke test;
      corpus `corners.json`; DESIGN/REFERENCE/CHANGELOG.
      Removal refuses rather than reconstructs when the recovered corner sits *inside*
      the arc it would replace (`corner-inside-arc`) or when two treatments share a
      neighbour (`adjacent-removal`).
- [x] H9 (X8): demo `examples/corners.html` — draggable polygon / bulged-edge closed
      curve / linearized-circle input; fillet, chamfer and un-fillet; radius and
      min-corner-angle sliders; budget policy; overlays for the input outline, arc
      centres + radii, and **every refusal annotated in place with its reason**. Landing
      card added. Verified in Chrome: all 3 shapes x 3 operations, sliders across their
      ranges, clean console, all 6 thumbnails render. The linearized circle shows
      `linearization-run x28` and removes nothing — the whole point, on screen.
- **Hoisted requirements (for Phase 12, F11):** `subsegment` (H1) and the
  extend-and-meet step of H8 must be exported as named, independently-tested helpers
  (`subsegment`, `meetExtended(a, b, opts)`) rather than living inside `unfilletPath` —
  centerline recovery re-uses both to consume miter/bevel joins. Likewise `unfilletPath`
  must accept a fixed target radius, since removing a stroke's round joins is exactly
  "unfillet at radius w/2".

## Phase 12 — F11 centerline recovery ("unstroke")
Plan: this session (2026-07-21). Recover the original centerline path **and** stroke
width from a stroked outline — the inverse of `stroke`. Constant width per stroke, with
`widthRange` bracketing the search; arbitrary artwork accepted (segmented into
stroke-like regions plus an unexplained residual); full report incl. detected cap/join
styles. Runs after F10 and is assembled from finished parts (see the hoist notes above).
Items lettered J1–J8.
- [x] J1: **already satisfied by the hoisted work** — `pathArea` landed in Phase 10 (G1)
      and the opposite-point probe landed in Phase 9 (N4) as `oppositePoint`, with
      `matchedRuns` on top. No `matchOpposite` alias added: a second name for the same
      function would be worse than none. The hoisting plan worked exactly as intended.
- [x] J2: width estimation (`src/core/unstroke.js`) — two independent estimators,
      cross-checked, both clamped to `widthRange`: (a) **pair histogram** `pairWidth` —
      cluster `matchedRuns` (F7) by separation and take the cluster with the most
      boundary length behind it, so a long ribbon outvotes short accidents; (b)
      **erosion** `erosionHalfWidth`. `strokeWidthOf` reports both plus a confidence.
      **Two corrections to the plan:** the eroded *area* is not a usable signal — past
      half-width the inward offset turns inside out and `simplify` reports the flipped
      loop as positive area, so erosion appears to vanish and come back and a bisection
      lands anywhere. The **signed area of the raw offset** is monotone through zero and
      needs no boolean pass at all, so bisect on its sign instead of fitting a line. It
      assumes a ribbon-like region: a square collapses in two directions, inverts twice
      and regains positive area, so the bracket check refuses it (right answer, method
      limitation). Erosion is accurate to ~10% and is a corroborator; pairing is the
      reported measurement + tests on known widths, cap/join matrix, taper, square, disc
- [x] J3: region segmentation — `fillRegions` (simplify → loop nesting by containment,
      an island inside a hole is its own region) + `segmentRegions` (per-region verdict).
      A region is stroke-like when enough of its boundary matches at a consistent distance
      (`minMatchFraction`, default 0.5) *and* the whole boundary can be explained; anything
      else is handed back in `residual` with a named reason. Tests: annulus = one region
      with a hole, island-in-hole, two strokes of different widths + a filled blob.
- [x] J4: exact centerline reconstruction from matched **segment** pairs. The walk is cut
      into blocks sharing a segment pair: anti-parallel lines → their midline (exact),
      concentric arcs at r ± w/2 → the arc of radius r (exact), everything else fitted —
      consecutive fitted blocks merged first so a stroked cubic is one fit, not a dozen.
      The fitter was hoisted out of `offset.js` into `src/core/fitcurve.js` unchanged (a
      *fittable* = point/tangent/error/split) and offset.js now calls it; 6 tests of its
      own. **Correction to the plan:** the fit tolerance cannot be the caller's — the sides
      of a stroked curve are themselves fitted offsets, and a fitter told to hit 1e-3
      against sides that disagree by 1e-2 subdivides to its depth cap (measured: 35 s and a
      chain of slivers). The ribbon's own spread is the floor, plus a depth cap.
- [x] J5: cap & join classification from the gap between ribbons — round cap = arc of
      radius w/2 (its centre *is* the endpoint), butt = the chord across the ribbon; round
      join = arc of w/2 about the corner, miter = two lines meeting at a tip (whose
      distance over w/2 is the implied `miterLimit`), bevel = anything else. Corners come
      from `meetExtended` on the adjacent centerline pieces. Votes are per stroke and
      disagreement lowers confidence. **Three corrections to the plan:** (a) no
      `unfilletPath` pre-pass was needed — round joins are read directly off the gap, and a
      pre-pass would have had to run before the ribbons were known; (b) a square cap is
      *not* a distinguishable third case — it is the same filled region as a butt cap on a
      centerline w/2 longer, so the simpler reading is reported and `caps: 'square'` asks
      for the other; (c) a join is classified from the **longer** of its two gaps, because
      the inside of a miter joint is shaped exactly like a miter.
- [x] J6: topology & assembly — ribbons are paired with the side facing them, then linked
      end to end: a gap leading back to a ribbon's own other side is a cap, one leading
      into a different ribbon is a join. Chains terminated by caps are open subpaths, cycles
      are closed ones (a circle comes back as two arcs, since no single SVG arc can sweep a
      full turn). Links that do not agree from both ends are refused as
      `unrecoverable-overlap`; a region whose midpoints never advance is
      `degenerate-centerline` (which is what a disc is).
- [x] J7: API — `unstroke(pth, opts)` → `{strokes:[{centerline, width, caps, joins,
      miterLimit, closed, deviation, confidence, region}], residual, reasons[]}`, plus
      `centerlinePath`, `segmentRegions`, `fillRegions` and the J2 probes. Validation,
      named reasons, no mutation, empty input → empty answer. Recovery aims with the
      pairing mode and re-measures from its own walk rather than requiring
      `strokeWidthOf`'s cross-check to pass — the end-to-end re-stroke check is the
      stronger judge, and a fat stroke is still a stroke.
- [x] J8: acceptance + docs — `tests/unstroke-roundtrip.test.js` runs the full cap × join
      matrix over eight shapes (line / polyline / arc / cubic / line+arc, open; triangle /
      circle / round-rect, closed) and asserts centerline deviation, width, styles, and a
      **raster XOR-area** bar under 0.2%. The per-shape deviation budgets are themselves
      documentation: 1e-8 where the ribbon is one exact segment pair, 1e-4 where it spans
      several, 1e-3 where the sides are fitted offsets. Negatives: blob, taper, disc,
      simplify'd self-crossing X. Index exports + layering smoke test; 21 corpus cases;
      demo `examples/unstroke.html` (X9) verified in Chrome (all four inputs, cap/join
      matrix, blob residual, clean console) + landing card; README/DESIGN/REFERENCE/
      CHANGELOG.
- ~~J9 (stretch): variable-width recovery~~ — **removed from planning 2026-07-21** (per
  user). It has no counterpart to invert: `stroke` takes a single constant `width`, so
  there is no variable-width stroking capability in the library and a variable-width
  *recovery* would answer a question nothing here can ask. F11 stays the exact inverse of
  F5. A ribbon whose separation varies is already handled honestly — the pairing
  estimator's `spread` refuses it and it lands in `residual`. If variable-width stroking
  is ever added, its inverse comes back with it, in the same phase.

## Phase 13 — F12 shape & glyph generators (planned 2026-07-21)
New module tree `src/shapes/`. Constructions only — pure functions returning Paths, no
new kernel concepts. Items **K1–K8**.
- [ ] K1: `shapes/primitives.js` — `regularPolygon(n, {radius|sideLength, rotation,
      center, inscribed})`, `star(points, {inner, outer, rotation})`, `spiral({turns,
      r0, r1, kind:'archimedean'|'logarithmic', direction})` emitted as arc/cubic chains
      to a deviation tolerance (never fixed step counts), `roundedPolygon` (= polygon +
      `filletPath`, reusing F10 rather than re-deriving), `cross`/`plus({arms, thickness,
      length, rounding})`, `arrow({length, headLength, headWidth, tail})`, `chevron`,
      `tick`, `brace({span, depth, kind:'curly'|'square'})`, `dimensionLine({from, to,
      extension, arrows, gap})` + tests (vertex positions exact, area/containment
      observables, spiral deviation bound)
- [ ] K2: `shapes/font/axes.js` — the **variable-font axis model** (per user, 2026-07-21).
      One `Axes` value resolved once and passed to every glyph builder; every axis has a
      documented range, default and clamp:
      *Metrics:* `emHeight`, `exHeight`, `capHeight`, `ascender`, `descender`, `width`
      (all ratios against a unit advance, so "relative to width" is the native form),
      `slant` (default 90° = upright), `advance:'proportional'|'monospace'`, `tracking`.
      *Shared feature axes* (each applies to every glyph that has the feature):
      `topProportion`/`bottomProportion` (waist placement — B E R S X 3 8),
      `innerProportion` (counter size vs outer), `roundingClosed` (o O D P b d p q),
      `roundingOpen` (C c e G S J U), `cornerSharpness` (closed-loop corners: P top-left,
      D both left corners, B, E), `terminalCut` (angle of open terminals),
      `serif` (0 = sans → 1 = full slab) + `serifSize`, `strokeContrast` (for later
      stroking), `overshoot` (round glyphs vs flat ones).
      *Misc axes:* `misc1..misc3` — character-specific variation wired per glyph and
      documented per glyph, the escape hatch for shapes no shared axis covers.
      + tests (defaults resolve, out-of-range clamps, axis vector is pure data)
- [ ] K3: `shapes/font/strokes.js` — the parametric construction toolkit every glyph is
      written in, so an axis change propagates by construction rather than by editing 60
      glyphs: `stem`, `bowl({open, side, rounding, cornerSharpness})`, `arm`, `crossbar`,
      `shoulder`, `diagonal`, `terminal`, `tail`, `dot`, `junction`. Each returns
      centerline geometry in the em frame and honours the axes it is sensitive to
      + tests (a bowl's rounding axis moves the curve monotonically; slant shears
      everything consistently; monospace vs proportional advances)
- [ ] K4: uppercase `A`–`Z` in terms of K3 + per-glyph axis-sensitivity table + tests
      (every glyph is a valid Path, stays inside its em box + overshoot, advance > 0,
      and re-renders under extreme axis values without self-intersecting)
- [ ] K5: lowercase `a`–`z` (incl. descenders, the `e` closed-top/open-bottom case, and
      `a`/`g` single- vs double-storey as a misc axis) + same test battery
- [ ] K6: digits `0`–`9`, punctuation, and symbols (arrows, braces, math signs,
      measurement/dimension marks) + tests
- [ ] K7: `shapes/font/text.js` — `glyph(ch, axes?)`, `glyphs(text, {axes, size,
      tracking, monospace})` → one Path with per-glyph advances and baseline placement;
      `textMetrics(text, opts)` → {advance, bbox, baseline}. Line breaking and shaping
      stay out of scope (brief §1 non-goal) — this is placement, not typography
      + tests (advance sums, monospace grid alignment, empty/unknown glyph handling)
- [ ] K8: index exports + layering smoke test (shapes imports core only); corpus
      `shapes.json` (vertex/area observables + a few glyph bbox/advance numbers);
      demo `examples/shapes.html` (axis sliders driving a live specimen); README /
      REFERENCE / DESIGN / CHANGELOG

## Phase 14 — F13 bounding volumes & shape search (planned 2026-07-21)
New module `src/core/fit.js` (+ `src/core/hull.js`). Items **L1–L7**.
- [ ] L1: `supportPoint(seg, direction)` — exact extreme point of a segment along a
      direction, closed form per type (Bézier: roots of `d/dt (C·u)`; arc: the extreme
      angle, clamped to the sweep) — then `convexHull(path, opts)`: hull of the exact
      per-segment extremes over a direction sweep, refined to a deviation tolerance so
      curved boundaries are bounded, not just their control points + tests (hull of a
      circle ≈ the circle, hull contains every sampled boundary point)
- [ ] L2: exact fitters on the hull — `boundingCircle` (Welzl, expected linear),
      `boundingRect(path, {by:'area'|'perimeter'})` (rotating calipers; the optimum is
      flush with a hull edge), `boundingSquare`, plus the existing axis-aligned
      `pathBoundingBox` + tests against brute-force angle sweeps
- [ ] L3: `boundingEllipse(path, {tolerance})` — Khachiyan minimum-volume enclosing
      ellipse, iterative with a documented convergence criterion + tests (circle → circle,
      known ellipse recovered, contains all points)
- [ ] L4: `boundingRoundRect(path, {radius|maxRadius})` and `boundingTrapezoid(path,
      {orientation})` — caliper-angle sweep with a per-angle closed-form inner solve,
      refined by golden-section on the angle + tests
- [ ] L5: `fitWithin(shape, container, {rotate, scale, translate, tolerance})` — largest
      placement of `shape` inside arbitrary `container`. Containment tested by
      `containsPoint` + boundary clearance (F7 `nearestPathToPath`), maximized over the
      allowed transform axes by coarse sweep → local refine; honours locks
      (`rotate:false`, fixed `scale`) + tests (square in circle = the inscribed square,
      rotation actually helps for a long bar in a diagonal slot, infeasible → null)
- [ ] L6: `searchShape(target, template, opts)` — find instances of `template` in
      `target` under **similarity + optional mirror** (per user). Pipeline: descriptor
      seeding from corner/curvature features on both paths (F10 `pathCorners` + kernel
      `curvatureAt`), candidate transforms from feature *pairs* (two correspondences fix
      translation, rotation and scale), verify by sampled two-way deviation and/or
      boolean overlap fraction, then non-maximum suppression on near-duplicate
      transforms. Options: `scaleRange`, `mirror`, `angleTolerance`, `lengthTolerance`,
      `minOverlap`, `maxDeviation`, `maxResults`, `maxWork`, `onProgress(p) → boolean`.
      Returns `{matches:[{transform:{tx,ty,angle,scale,mirror}, score, overlap,
      deviation}], truncated: 'maxWork'|'maxResults'|'cancelled'|null, work}` —
      **pure and synchronous** so it ports cleanly; the caller drives any concurrency
      + tests (exact motif found under known transforms, mirrored instance found only
      with `mirror:true`, tolerances exclude near-misses, budget truncates deterministically
      and reports which limit stopped it, cancellation returns partial results)
- [ ] L7: `applyTransform(path, transform)` + transform composition helpers (needed by
      L5/L6 and generally missing from the kernel); index exports + layering smoke test;
      corpus `fit.json`; demo `examples/fit.html`; REFERENCE / DESIGN / CHANGELOG

---
_Phases 0–8 complete (F0–F6 + F9 spiro) — 328 tests passing (`npm test`).
Interactive example demos (`examples/`) COMPLETE: X1–X9 (landing + 7 demos).
Phases 9 (F7) and 10 (F8) complete — 396 tests passing.
Phase 11 (F10 corner treatments) complete incl. the demo — 484 tests passing.
Phase 12 (F11 centerline recovery) complete incl. the demo — 551 tests passing. J9
(variable-width recovery) was removed from planning rather than deferred; see above.
Next: F12 shape/glyph generators (Phase 13) → F13 bounding volumes & shape search
(Phase 14). Phases 11–14 were all added 2026-07-21 and are absent from the original
brief._
