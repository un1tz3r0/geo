# TODO — @geo/paths

> **Resuming after a context flush?** Read `prompts/HANDOFF.v0.17.0.md` first — it carries
> the session context, the open decisions, and the next steps in order.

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

## Phase 3 — F4 part 1: supersample rasterizer ✅
Plan: `~/.claude/plans/snazzy-wondering-sparrow.md`
- [x] tolerance.js: FLATNESS_RASTER; path.js: pathBoundingBox
- [x] core/winding.js: windingAt/containsPoint (exact, y-monotone + closed-form roots) + tests
- [x] raster/edges.js: pathToEdges (flatten→transform→close) + fitTransform
- [x] raster/scanline.js: scanlineCrossings + fill-rule mappers
- [x] raster/supersample.js + raster/rasterize.js (mode dispatch, validation)
- [x] raster/debug.js: coverageToAscii/coverageToPgm
- [x] index.js exports; smoke test: raster imports core only
- [x] tests (invariants, area sums, fill rules) + corpus raster.json seed; CHANGELOG note

## Phase 4 — F2 + F3 ✅
- [x] segment.js: tAtLength (Newton/bisection inverse arc length) + tests
- [x] core/nearest.js: nearestPointToPath (bbox pruning, side w/ corner bisector) + tests
- [x] core/sample.js: samplePath (count|spacing, arc length) + nodeNormals + tests
- [x] index.js exports; corpus nearest.json; CHANGELOG note
- [x] path.js: closingChord — implicit `Z` chord included in boundary walks (found
      during testing: sampling/nearest previously missed a closed square's fourth edge)

## Phase 5 — F4 part 2: analytic + hybrid ✅
- [x] raster/analytic.js: signed-area accumulation (font-rs/FreeType refs in comments)
- [x] raster/hybrid.js: exact-x intervals × ySamples
- [x] rasterize default mode → 'analytic' (CHANGELOG)
- [x] cross-method tests (analytic↔supersample↔hybrid), polygon-exactness, area sums
- [x] corpus analytic/hybrid cases; DESIGN.md raster section (coverage semantics,
      accumulation math, fill-rule mapping + evenodd caveat)

## Phase 6 — F5 offset / stroke-to-path ✅
Plan: `~/.claude/plans/mossy-puzzling-cookie.md`
- [x] kernel: `derivative2At` + `curvatureAt` (all types), `reverseSegment`/`reverseSubpath` + tests
- [x] offset.js part 1: `offsetSegment` — exact line/circular-arc, subdivide-and-fit
      cubic approximation for quad/cubic/elliptical + tests (sampled distance ≈ |d|)
- [x] offset.js part 2: joins (round/miter+limit/bevel, concave connector) +
      `offsetSubpath`/`offsetPath` + tests (circle exact, offset-back ≈ identity)
- [x] stroke.js: caps (butt/round/square) + assembly (open→1 closed outline,
      closed→annulus pair) + tests (rect exactness, raster area, miterLimit fallback)
- [x] index.js exports + smoke test; corpus offset.json; DESIGN/REFERENCE/CHANGELOG

## Phase 7 — F6 boolean ops / cut ✅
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

## Phase 8 — F9 spiro ↔ SVG (moved ahead of F7/F8 per user, 2026-07-20) ✅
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

## Phase 12 — F11 centerline recovery ("unstroke") ✅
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

## Phase 13 — F14 affine transforms & path-global parameterization ✅
The prerequisite the SVG document model (F15) and the shading pass (F16) both stand on,
and the transform work item **L7** used to carry. Hoisted out of Phase 17 for the same
reason the ribbon primitives were hoisted for F11: three later features need it, and
building it inside one of them would bury it. Items **M1–M4**.
- [x] M1: `core/affine.js` — the 2×3 value type in SVG `matrix(a b c d e f)` order (the
      convention `raster/edges.js` already speaks), constructors (`translation`,
      `scaling`, `rotation` about an optional center, `skewX`/`skewY`), `compose`
      (outer·inner, so a child's effective transform reads as
      `compose(parent, child)`), `composeAll`, `determinant`, `isInvertible`, `invert`
      (throws on singular rather than propagating infinities)
- [x] M2: the action on geometry — `applyPoint`, `applyVector` (linear part only),
      `applyNormal` (**inverse transpose** — normals are covectors and do not map like
      vectors under anisotropy), and `transformSegment`/`transformSubpath`/`transformPath`
      preserving true segment types. `transformArc` keeps an arc an arc by mapping the
      center form and eigendecomposing `(L·M)(L·M)ᵀ` for canonical `rx' ≥ ry'`, `φ'`;
      `largeArc` is preserved (the absorbed factor only reparameterizes θ) and `sweep`
      flips exactly when the determinant is negative
- [x] M3: classification from the singular values — `singularValues`, `classify` →
      `identity | translation | rigid | similarity | affine | degenerate` with `mirror`
      reported independently, plus `isShapePreserving` (= similarity) and `isAffine`
      (a validity check: a 2×3 matrix is affine by construction, so this can only fail on
      non-finite entries — the real question is *which kind*, which `classify` answers)
- [x] M4: `pathLength` / `pointAtLength` in `core/sample.js` — path-global arc-length
      parameterization across subpaths (`{subpath}` to restrict, `{normalized}` for
      u ∈ [0,1]), honouring the implicit-closing-chord contract and clamping out-of-range
      `s` like the kernel's `tAtLength`. Returns `samplePath`'s record shape so the two
      interchange
- [x] index exports + smoke test; 34 tests (585 passing)

**Meta under transform (decided 2026-08-05, per user).** Length-valued `meta` fields
(`radius`, `d`, `distances`, `tolerance`, `width`, `halfWidth`) are covariant: they scale
by σ under a similarity. Under an anisotropic map they have **no correct scalar image** —
offsetting does not commute with a non-uniform affine, because a circular offset disc maps
to an ellipse, so no σ' makes `offset(T(P), σ')` equal `T(offset(P, σ))`. Those fields are
therefore *dropped* with `lengthsDropped` recording why, rather than filled with a
plausible wrong number that a later unfillet/unstroke pass would trust. `{meta:'keep'}`
and `{meta:'drop'}` override. This is a deliberate amendment to the "meta is structurally
a no-op" rule: transform is the one operation that must read it.

## Phase 13.5 — F21 explicit closing segment ✅ (decided 2026-08-05, per user)
The first of three data-model changes (**A → C → B**, see the data-model block below).
Inserted mid-Phase-14 rather than appended, because every later phase would otherwise be
written against the model being replaced. Items **T1–T4**.
- [x] T1: `parsePath` materializes `Z`'s chord as a real segment (skipped when the loop
      already closes within `EPS_COINCIDENT`); `serializePath` re-implies a straight
      closing segment as `Z`, so the canonical string is unchanged and round-trips stay
      idempotent. A **curved** closing segment is emitted explicitly and then closed —
      the case that was inexpressible before, and the reason for the change
- [x] T2: remove `closingChord` and the three duplicate `boundarySegments` helpers
      (`cut.js`, `sample.js`, `nearest.js`); boundary walks are now `sp.segments`. The
      out-of-range `segIndex === segments.length` addressing convention for chord hits is
      gone with them
- [x] T3: `validatePath(path) → string[]` replaces `closingChord` on the public surface —
      reports closure and segment-to-segment continuity violations. A *reporting*
      function, not a constructor check: `subpath` runs in hot loops and the project's
      model is that well-formedness, like immutability, is a documented contract
- [x] T4: producer sweep in the smoke test (`validatePath` clean across stroke, offset,
      booleans, fillet/chamfer, unfillet, linearize, transform, cut, fillBetween, spiro,
      unstroke); doc/DESIGN/REFERENCE/CHANGELOG updates. 629 tests passing

**What it cost, for the record.** Far less than the blast radius suggested — 51
`.segments` sites and 43 chord sites — for two reasons. `closingChord` already returned
`null` when the endpoints coincided, so materializing at parse time made the whole
machinery a no-op *before* anything was deleted, keeping the suite green at every step.
And every internal producer already emitted complete loops: the implicit chord was purely
a parse-time artifact. The only real breakage was four hand-written **test fixtures**
declaring `closed: true` over three sides of a square — exactly the latent inconsistency
`validatePath` now catches. The corpus needed **no change**, because it encodes `d`
strings and observables rather than the internal value model.

## Phase 13.6 — F22 typed geometry attributes ✅
Change **C**: an explicitly *typed*, arbitrarily *named* attribute system on geometry
components, in the spirit of Blender's attribute domains and USD primvars. Additive and
non-breaking, so it lands on main; it also de-risks change **B** by showing empirically
how much vertex-domain data real operations need. Items **U1–U6**.
- [x] U1: `core/attributes.js` — the value model. An attribute declares a **domain**
      (`path | subpath | segment | vertex`) and a **type**. The type that matters is the
      *covariance class* — how the value behaves under a map — not its storage width:
      `invariant` (ids, tags, colors), `length` (×σ; **undefined** under anisotropy),
      `area` (×σ²), `angle`, `point` (full affine), `vector` (linear part), `normal`
      (inverse transpose), `side` (**flips under mirror**). Plus a propagation rule for
      the non-transform ops: `constant | linear-in-t | recompute | drop-on-merge |
      pick-first`, applied at `splitAt`, `cutPath` and boolean rechaining + tests
- [x] U2: `transformAttribute`/`transformAttributes` in `affine.js` — one switch over the
      covariance class, wired into `transformSegment`/`transformSubpath`/`transformPath`
      for all three domains. `LENGTH_META_KEYS` and `transformMeta` are **marked legacy**
      rather than deleted, since the existing producers still write untyped `meta`; they
      go with the U5 migration. Two results the typing gets right for free: an *area*
      needs no similarity (×|det| under any affine, unlike a length), and a *side* flips
      under a mirror
- [x] U2b: **deleted** `LENGTH_META_KEYS` and `transformMeta` from `affine.js` — the closed
      world becomes a lookup on the declared type, and user-defined attributes get the
      same treatment for free. The F14 anisotropy policy (drop rather than guess) stays,
      now as a property of the `length` class + tests
- [x] U3: resolved **D-B** as an attribute rather than a special-case field: interior side
      is `{domain:'subpath', type:'side'}`, which flips under a mirror **by
      construction** — the bug a hand-rolled version forgets. Set it wherever an
      operation opens a closed path; consume it in `offsetPath`/normal-driven callers
      + tests (mirroring a cropped ring keeps "outward" outward)
- [x] U4: the `outMeta` request from Phase 18 (P1) became "set these attributes on
      output geometry", unified with this system rather than a parallel mechanism.
      `meta` survives as *provenance attributes* of class `invariant`, so the advisory
      rule holds where it always applied + tests
- [x] U5: threaded the attribute table through the existing producers, replacing ad-hoc
      `meta` writes; the declarative table is also the thing the DSL transpiles, which is
      the strongest argument for the design — a bespoke `meta` special case in thirty
      functions does not port, one table plus one generic apply does
- [x] U6: index exports; corpus `attributes.json` (29 cases — the covariance table as
      language-neutral data, which is the part the DSL port must reproduce exactly);
      REFERENCE / DESIGN / CHANGELOG.
      Phase 18's P1–P4 collapse into this phase where they overlap; re-scope what remains

## Phase 14 — F15 SVG document model ✅
New tree `src/svg/`. The first part of the library that is **not** portable to the C++/
Rust targets and not zero-dependency (jsdom, per user 2026-08-05) — so it is quarantined
behind its own directory and its own layering test: `src/svg/` may import `core/` and
`io/`, and nothing may import `src/svg/` except `index.js`. Items **N1–N9**.
- [x] N1: `svg/dom.js` — the host adapter, plus `svg/host-node.js` (jsdom) and
      `svg/host-browser.js` (native `DOMParser`), selected by the `#svg-host` subpath
      import in `package.json` under the `browser`/`default` conditions. Node resolves
      this natively and bundlers honour it, so the browser build never pulls jsdom in and
      **parsing stays synchronous** — a dynamic import would have made every caller async,
      which nothing else in the library is. jsdom nodes *are* DOM nodes, so the adapter is
      thin by design (`localName`, `attributes`, `childElements`, `textContent`,
      `hrefOf` with the `xlink` fallback, `resolveRef` which never fetches externally)
      rather than a wrapper re-implementing the DOM. Both hosts throw `SyntaxError` on
      malformed XML — the browser's `DOMParser` reports it as a `<parsererror>` element
      instead of throwing, which `host-browser.js` normalizes
- [x] N2: `svg/units.js` — `px/pt/pc/mm/cm/in/Q` against 96 px/in; percentages against the
      viewport with the spec's `√((w² + h²)/2)` rule for lengths that are neither
      horizontal nor vertical; `em/ex/ch/rem` throw naming the metric they need, rather
      than assuming a 16px default. Plus `parseNumberList` (shared by `viewBox`, `points`
      and the transform list)
- [x] N3: `svg/viewport.js` — `parseViewBox`, `parsePreserveAspectRatio`, and
      `viewportTransform` following the spec algorithm directly (all nine alignments ×
      `meet`/`slice`, nested viewport origin, zero-extent viewBox disabling the mapping).
      Plus `svg/transform.js` — the `transform` attribute list → one F14 affine, degrees
      converted here and nowhere else, malformed lists refused rather than ignored.
      Layering tests added with the module: `src/svg/` may import only `core/`, `io/`, its
      own layer and the host; nothing outside may import `src/svg/` except `index.js`
- [x] N4: `svg/css.js` — the practical cascade subset (per user 2026-08-05): `<style>`
      rules with type/class/id/universal/descendant/child/grouping/attribute selectors,
      correct specificity ordering, `!important`, presentation attributes at specificity
      0, inline `style` above all rules, and property inheritance (`fill`, `stroke`,
      `stroke-width`, … inherit; `opacity`, `transform`, `filter`, `clip-path` do not).
      No media queries, no `@import`, no pseudo-classes + tests
- [x] N5: `svg/tree.js` — resolves the document into a **flattened instance tree**. `<use>`
      and `<symbol>` make element→transform one-to-*many*, so the output is one node per
      *instance* keyed by its reference chain, not a map from elements to matrices.
      Handles `<defs>` (not rendered, only referenced), `<use>`'s implicit
      `translate(x, y)`, and its `width`/`height` override when the target is `symbol` or
      `svg`. Reference cycles are detected and refused + tests
- [x] N6: `svg/shapes.js` — `rect` (incl. the `rx`/`ry` auto-correction and "one
      specified implies both" rule), `circle`, `ellipse` (as true arcs, not cubics),
      `line`, `polyline`, `polygon` → Paths, carrying the source element reference and
      its computed style in `meta` + tests (area/containment observables)
- [x] N7: the coordinate-space API — `toViewBox` / `fromViewBox` for points
      and paths, and `between(nodeA, nodeB)` = `compose(invert(toViewBox(B)),
      toViewBox(A))` for mapping across two different parents' local systems. Length
      metadata rides the F14 meta policy automatically + tests
- [x] N8: `parseDocument(source, opts)` → `{root, instances, viewBox, width, height, rules}`
      and `documentPaths(doc)` → every drawable as a Path in viewBox coordinates
      + tests on real-world SVG (design-tool export with class-based styling, nested
      `g` transforms, a `use`d `symbol`)
- [x] N9: exposed as the **`@geo/paths/svg` subpath export** rather than from the package
      root — better than planned: `import '@geo/paths'` never loads jsdom, so a consumer
      who only wants path geometry pays nothing for a layer they are not using, and the
      dependency is opt-in at the import site. Two layering tests enforce the quarantine
      (nothing outside `src/svg/` imports it, *including* `src/index.js`). Corpus
      `svgdoc.json` (23 cases — the document layer does not port, but its semantics do, so
      the cases are SVG source in / path data out, parser-independent). Demo
      `examples/svg-document.html`, with an import map for `#svg-host` (a raw browser does
      not read package.json) — which is also the only place the browser `DOMParser` host
      gets exercised; its samples are validated by a test so a broken one cannot hide
      until someone opens a browser. REFERENCE / DESIGN / CHANGELOG updated, and the
      "zero-dependency" claim narrowed to "the kernel is dependency-free"

## Phase 15 — F16 vector emboss & specular shading ✅
New module `src/shade/`. Items **O1–O4**.
- [x] O1: the bevel band — built as `P ∩ stroke(∂P, 2w)` rather than the planned
      erode-and-subtract. The planned form does not work: an inward offset is local by
      design (F5 leaves self-intersection to F6) and simplifying it keeps four spurious
      slivers per convex corner instead of the eroded core. Stroking the boundary
      sidesteps the medial axis entirely — exact on a square and a circle, and a shape
      thinner than 2w correctly comes back as all band
- [x] O2: `shade/lighting.js` — the key identity: for a flat bevel the surface normal is
      `N ∝ (n₂d·cos α, sin α)` with `n₂d` the 2D boundary normal and α the bevel
      inclination, so **diffuse intensity depends only on boundary orientation**.
      Iso-intensity contours are therefore the points where the boundary normal hits a
      fixed angle to the light azimuth — found by root-finding on `n(s)·L` along the
      band, not by clipping against a half-plane + tests (a circle's terminator lands
      exactly on the azimuth's perpendicular; a square's four sides are four constant
      bands)
- [x] O3: `embossPath(pth, {...})` → `{band, regions:[{path, intensity, kind}], model}`.
      Quantized shading as real Paths: cut the band at the threshold crossings (F6
      `cutPath`) and rechain. Blinn-Phong specular is the same construction against
      `H = normalize(L + V)` with `V = +z` (orthographic) + tests
- [x] O4: index exports + layering test (`shade/` imports `core/` only); corpus
      `shade.json` (14 cases, including `tilingError` — the observable that caught both
      partition bugs); demo `examples/emboss.html`, its shapes validated by a test;
      REFERENCE / DESIGN / CHANGELOG

**What the tests caught, for the record.** Three defects that a visual check would have
passed: bands double-counting the corner square (fixed by running end rungs along the
angle **bisector**, which adjacent sectors agree on); sectors on narrow features reaching
through to the far side of the same boundary and claiming it twice (fixed by making
regions disjoint in order); and a hole's bevel facing the wrong way, because
away-from-material is the opposite of away-from-its-own-winding for a hole. Also a 200×
performance bug: sizing the scan from `FLATNESS` asked for 40,000 samples of a square and
spent them all on arc-length quadrature — 4000 ms → 20 ms once the walker measured once
and the scan was sized by segment count.

## Phase 16 — F12 shape & glyph generators ✅
New module tree `src/shapes/`. Constructions only — pure functions returning Paths, no
new kernel concepts. Items **K1–K8**.
- [x] K1: `shapes/primitives.js` — `regularPolygon(n, {radius|sideLength, rotation,
      center, inscribed})`, `star(points, {inner, outer, rotation})`, `spiral({turns,
      r0, r1, kind:'archimedean'|'logarithmic', direction})` emitted as arc/cubic chains
      to a deviation tolerance (never fixed step counts), `roundedPolygon` (= polygon +
      `filletPath`, reusing F10 rather than re-deriving), `cross`/`plus({arms, thickness,
      length, rounding})`, `arrow({length, headLength, headWidth, tail})`, `chevron`,
      `tick`, `brace({span, depth, kind:'curly'|'square'})`, `dimensionLine({from, to,
      extension, arrows, gap})` + tests (vertex positions exact, area/containment
      observables, spiral deviation bound)
- [x] K2: `shapes/font/axes.js` — the **variable-font axis model** (per user, 2026-07-21).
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
- [x] K3: `shapes/font/strokes.js` — the parametric construction toolkit every glyph is
      written in, so an axis change propagates by construction rather than by editing 60
      glyphs: `stem`, `bowl({open, side, rounding, cornerSharpness})`, `arm`, `crossbar`,
      `shoulder`, `diagonal`, `terminal`, `tail`, `dot`, `junction`. Each returns
      centerline geometry in the em frame and honours the axes it is sensitive to
      + tests (a bowl's rounding axis moves the curve monotonically; slant shears
      everything consistently; monospace vs proportional advances)
- [x] K4: uppercase `A`–`Z` in terms of K3 + per-glyph axis-sensitivity table + tests
      (every glyph is a valid Path, stays inside its em box + overshoot, advance > 0,
      and re-renders under extreme axis values without self-intersecting)
- [x] K5: lowercase `a`–`z` (incl. descenders, the `e` closed-top/open-bottom case, and
      `a`/`g` single- vs double-storey as a misc axis) + same test battery
- [x] K6: digits `0`–`9`, punctuation, and symbols (arrows, braces, math signs,
      measurement/dimension marks) + tests
- [x] K7: `shapes/font/text.js` — `glyph(ch, axes?)`, `glyphs(text, {axes, size,
      tracking, monospace})` → one Path with per-glyph advances and baseline placement;
      `textMetrics(text, opts)` → {advance, bbox, baseline}. Line breaking and shaping
      stay out of scope (brief §1 non-goal) — this is placement, not typography
      + tests (advance sums, monospace grid alignment, empty/unknown glyph handling)
- [x] K8: index exports + layering smoke test (shapes imports core only); corpus
      `shapes.json` (vertex/area observables + a few glyph bbox/advance numbers);
      demo `examples/shapes.html` (axis sliders driving a live specimen); README /
      REFERENCE / DESIGN / CHANGELOG

## Phase 17 — F13 bounding volumes & shape search ✅
New module `src/core/fit.js` (+ `src/core/hull.js`). Items **L1–L7**.
- [x] L1: `supportPoint(seg, direction)` — exact extreme point of a segment along a
      direction, closed form per type (Bézier: roots of `d/dt (C·u)`; arc: the extreme
      angle, clamped to the sweep) — then `convexHull(path, opts)`: hull of the exact
      per-segment extremes over a direction sweep, refined to a deviation tolerance so
      curved boundaries are bounded, not just their control points + tests (hull of a
      circle ≈ the circle, hull contains every sampled boundary point)
- [x] L2: exact fitters on the hull — `boundingCircle` (Welzl, expected linear),
      `boundingRect(path, {by:'area'|'perimeter'})` (rotating calipers; the optimum is
      flush with a hull edge), `boundingSquare`, plus the existing axis-aligned
      `pathBoundingBox` + tests against brute-force angle sweeps
- [x] L3: `boundingEllipse(path, {tolerance})` — Khachiyan minimum-volume enclosing
      ellipse, iterative with a documented convergence criterion + tests (circle → circle,
      known ellipse recovered, contains all points)
- [x] L4: `boundingRoundRect(path, {radius|maxRadius})` and `boundingTrapezoid(path,
      {orientation})` — caliper-angle sweep with a per-angle closed-form inner solve,
      refined by golden-section on the angle + tests
- [x] L5: `fitWithin(shape, container, {rotate, scale, translate, tolerance})` — largest
      placement of `shape` inside arbitrary `container`. Containment tested by
      `containsPoint` + boundary clearance (F7 `nearestPathToPath`), maximized over the
      allowed transform axes by coarse sweep → local refine; honours locks
      (`rotate:false`, fixed `scale`) + tests (square in circle = the inscribed square,
      rotation actually helps for a long bar in a diagonal slot, infeasible → null)
- [x] L6: `searchShape(target, template, opts)` — find instances of `template` in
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
- [x] L7: index exports + layering smoke test; corpus `fit.json`; demo
      `examples/fit.html`; REFERENCE / DESIGN / CHANGELOG.
      (The transform helpers L5/L6 need — `transformPath` and composition — were hoisted
      into Phase 13 (F14) on 2026-08-05 and are already done; L6's `{tx,ty,angle,scale,
      mirror}` result should be reported alongside the equivalent F14 matrix.)

---

# Added 2026-08-05 (second batch, per user)

Four phases filed at the end of the plan, as offered. Two design questions block parts of
them and are recorded here rather than guessed at.

**Open decision D-A — there is no vertex type.** A Path is subpaths of *segments*;
"vertices" are implicit junctions, which only `nodeNormals` currently names (as *nodes*,
with a defined index order that already handles closed-subpath wrap and the implicit
closing chord). Several requests below — "point indexes", "fractional point indexes",
"metadata on vertices" — presuppose a first-class vertex the data model does not have.
Recommendation: **keep vertices implicit and address them by node index**, reusing
`nodeNormals`' indexing, which needs no data-model change and no new port surface. The
alternative (a Vertex record) touches every value type and every target language.
Consequence for metadata: a junction has nowhere of its own to store `meta`, so junction
metadata attaches to the segment that *starts* at that junction (the final junction of an
open subpath attaching to the segment that ends there).

**Open decision D-B — interior/exterior side must not live in `meta`.** The request is
that operations producing an open path from a closed one record which side was interior,
and that `offset`/`normal` then *read* it. That is `meta` deciding geometry, which the
"structurally a no-op" rule forbids and which the F14 amendment deliberately did not open
up (transform reads `meta`, but only to keep advisory numbers honest — nothing downstream
branches on it). Recommendation: carry it as a **first-class field on the subpath**
(`interiorSide: 'left' | 'right' | null`), not in `meta`, because a fact that changes
geometry must not live in a channel documented as droppable — the boolean engine and
`cutPath` already strip `meta` wholesale, which would silently lose it. The information is
genuinely unrecoverable once the path is open (winding tells you nothing about an open
curve), so it does have to be carried; it just needs a load-bearing home.

## Phase 18 — F17 output metadata & orientation provenance ✅
Cross-cutting: no new module, a convention threaded through existing operations. Items
**P1–P4**. **Sequencing note:** this is cheaper *before* Phases 16–17 than after, since
their new code would otherwise need retrofitting — flagged for the user's call rather
than reordered unilaterally.
- [x] P1: **done as F22 U4** — `{outAttrs}` rather than a parallel untyped mechanism.
      The original wording follows for the record: the `outMeta` option convention — every operation that produces geometry accepts
      `{outMeta}`, merged onto newly created or altered segments *in addition to* the
      operation's own provenance fields (which win on key collision, since they describe
      what actually happened). Applies to `linearizePath`, `offsetPath`, `stroke`,
      `filletPath`/`chamferPath`, `cutPath`, the boolean engine, `transformPath`,
      `spiroToPath`, and every F15–F20 producer + tests (tag survives each op; op fields
      are not clobbered; absent `outMeta` changes nothing)
- [x] P2: **D-A resolved 2026-08-06** (node indices; junction attributes ride on the
      segment that starts at the junction) and `insertPointAt`'s `outAttrs` follows it.
      Original wording: resolve **D-A** for metadata placement, then extend `outMeta` to junctions
      created or altered by an operation, under the chosen convention
- [x] P3: **D-B resolved in F22 U3** (a `side`-typed attribute, with `interiorSideOf`
      deriving it from orientation for closed subpaths and `offsetPath {outward}` as the
      consumer). Closed 2026-08-07: `crop` carries the tag and `offsetPath {outward}`
      consumes it, and the end-to-end claim — *a cropped ring offsets outward on the same
      side the ring did* — is now tested for both orientations. The other producers named
      in the original wording turned out not to need it: `cutPath` preserves closure
      (`closed: sp.closed`), so the side stays derivable from geometry, and `fillBetween`
      produces closed regions. `unstroke`'s centerlines are **deliberately** left untagged:
      a centerline runs through the middle of the filled band, so the fill is on *both*
      sides and there is no interior side to record. Original wording:
      resolve **D-B**, then set `interiorSide` wherever an operation opens a closed
      path — `cutPath`, `crop` (F18), `unstroke`'s centerlines, `fillBetween` edges — and
      *consume* it in `offsetPath` (sign of a positive offset) and `normalAt`-driven
      callers, so "outward" stays meaningful on a path that is no longer closed
      + tests (a cropped ring offsets outward on the same side the ring did)
- [x] P4: **done as F22 U5** — `cutPath` keeps both channels (splitting is the same
      geometry, and `DROP`-marked attributes are the opt-out); the boolean engine strips
      both, since a rechained piece may come from either operand. Original wording:
      the boolean engine and `cutPath` currently strip `meta` wholesale (a rechained
      piece has no single origin). Decide and document what they do with `outMeta` and
      `interiorSide` specifically — the latter must survive, which is the concrete reason
      D-B lands outside `meta` + tests

## Phase 19 — F18 vertex insertion & crop ✅
New module `src/core/edit.js`. Items **Q1–Q5**.
- [x] Q1: **locators** — one resolver turning any of the user's addressing modes into a
      concrete `{subpathIndex, segIndex, t}`: absolute arc length forward/backward from an
      existing node, node index, *fractional* node index (the proportional position
      between adjacent nodes), and normalized path position. Reuses F14's `pointAtLength`
      + tests (each mode agrees with the others where they overlap)
- [x] Q2: `insertPointAt(path, locator, opts)` — **one** function, always shape-preserving:
      split the owning segment at `t` (kernel `splitAt`), adding a junction without moving
      the curve + tests (geometry unchanged to EPS, node count +1, meta carried per
      `splitAt`)
- [x] Q3: the remaining Q1 locator modes, which differ only in *how they choose the
      on-path point* — not in whether it is on-path (corrected 2026-08-05, per user; an
      earlier draft wrongly split these into a second shape-*changing* function).
      `{toward: <point|locator>}` picks the direction along the path from the reference
      node; `{side: 'left'|'right'}` picks it relative to the interior of a closed subpath
      (or `interiorSide` on an open one — see D-B); distance is either absolute arc length
      or `{proportionalTo: [a, b], factor}`, a fraction of the distance between two named
      points + tests
- [x] Q4: `crop(path, from, to, opts)` — the clip. `from`/`to` are Q1 locators, so
      distance-along-path, node index and fractional node index all work, as does
      `{normalized:true}`. Closed subpaths crop to an open subpath (setting `interiorSide`
      per D-B); `wrap` allows a crop that spans the seam; out-of-range clamps like
      `pointAtLength` + tests (round-trip against `subsegment`, seam-spanning crop, whole
      path is identity)
- [x] Q5: index exports; corpus `edit.json`; REFERENCE / DESIGN / CHANGELOG

## Phase 20 — F19 path-along-path & markers ✅
New module `src/warp/`. Items **R1–R6**.
- [x] R1: `strokeSpace(spine, opts)` — the coordinate map. A point `(u, v)` in stroke
      space (u = arc length along the spine, v = signed offset) maps to the plane via
      F14's frame at `pointAtLength(spine, u)`. Provides `toStrokeSpace`/`fromStrokeSpace`
      for points and paths + tests (round-trip; a straight spine is a rigid motion)
- [x] R2: corner handling — the actual difficulty. At a **convex** corner the outer side
      stretches and the map is not injective on the inner side; at a **concave** corner the
      inner offset self-intersects. Modes: `'miter'`/`'round'`/`'bevel'` fan on the
      outside, and overlap removal (F6 union) on the inside, with a documented fallback
      when the pattern is deeper than the corner's radius of curvature + tests on a
      right-angle and a cusp
- [x] R3: `pathAlongPath(pattern, spine, opts)` — fitting and spacing: `fit:'stretch' |
      'repeat' | 'repeat-fit' | 'single'`, `spacing`, `align`, and `weld` (merge abutting
      copies via F6 union, with a coincidence tolerance) + tests (arc-length spacing is
      uniform on a curved spine; welded output is a single subpath)
- [x] R4: endpoint handling — `endpoints:'clip' | 'extend' | 'shrink-to-fit' | 'overhang'`
      for a pattern that does not divide the spine length evenly + tests
- [x] R5: `applyMarkers(path, {start, mid, end}, opts)` — patterns placed at nodes rather
      than continuously, with SVG's orientation semantics (`auto`, `auto-start-reverse`, a
      fixed angle) and scaling relative to stroke width. Reuses `nodeNormals` for
      placement and bisector orientation; F15's `<marker>` element feeds this once it lands
      + tests
- [x] R6: index exports + layering test (`warp/` imports `core/` only); corpus
      `warp.json`; demo `examples/path-along-path.html`; REFERENCE / DESIGN / CHANGELOG

## Phase 21 — F20 path cleanup & resolution ✅
New module `src/core/clean.js`. Items **S1–S5**.
- [x] S1: `mergeByDistance(path, tolerance, opts)` — weld nodes within `tolerance`.
      `scope:'subpath' | 'connected' | 'path'` limits which nodes may merge, and
      `normalDot:[lo, hi]` restricts merging to node pairs whose normals agree within a
      range, so a fold-back is not welded to its own neighbour + tests
- [x] S2: `dissolveDegenerate(path, opts)` — drop near-zero-length segments, empty
      subpaths, and duplicate consecutive points; optionally rejoin subpaths whose
      endpoints are coincident within tolerance (same `normalDot` gate) + tests
- [x] S3: `adjustResolution(path, {resolution, tolerance})` — one axis, lossless at both
      ends by construction, which is what makes it coherent as a single knob:
      *maximum resolution* + ε tolerance merges every run of collinear line segments into
      one line and every run of arcs sharing a center and radii into one arc (the exact
      inverse of subdivision); *no minimum resolution* + ε tolerance dissolves
      near-zero-length segments. Between the two it retargets segment density against the
      deviation tolerance, reusing F5's `fitCubicChain` rather than re-deriving a fitter
      + tests (a subdivided circle rebuilds as arcs; a flattened cubic re-fits within
      tolerance; both extremes are geometry-preserving to EPS)
- [x] S4: `cleanPath(path, opts)` — the ordered composition of S1–S3 with one options
      object, since the order matters (dissolve → merge → resolution) + tests
- [x] S5: index exports; corpus `clean.json`; REFERENCE / DESIGN / CHANGELOG

---
_Phases 0–8 complete (F0–F6 + F9 spiro) — 328 tests passing (`npm test`).
Interactive example demos (`examples/`) COMPLETE: X1–X9 (landing + 7 demos).
Phases 9 (F7) and 10 (F8) complete — 396 tests passing.
Phase 11 (F10 corner treatments) complete incl. the demo — 484 tests passing.
Phase 12 (F11 centerline recovery) complete incl. the demo — 551 tests passing. J9
(variable-width recovery) was removed from planning rather than deferred; see above.
Phase 13 (F14 affine transforms + path-global parameterization) complete — 585 tests
passing.
Phase 13.6 (F22 typed geometry attributes) complete — 687 tests passing.
Phase 14 (F15 SVG document model) complete incl. the demo — 780 tests passing.
Change **B** (the explicit-vertex model) was spiked on branch `spike/vertex-model` and
**deferred** — see `docs/spike-vertex-model.md`. Two of its three motivations were already
delivered (the closing chord by F21, discontinuity detection by `validatePath`), and 22
files walk `sp.segments`, so it is a storage/editing model rather than an algorithmic one.
Revisit when vertex-domain attributes or per-junction continuity constraints become
load-bearing; deferring is cheap because the corpus is model-independent.
Phase 15 (F16 emboss/shading) complete incl. the demo — 821 tests passing.
Phase 16 (F12 shapes & glyphs) complete incl. the demo — 906 tests passing. 89 glyphs.
Phase 17 (F13 bounding volumes & shape search) complete incl. the demo — 987 tests
passing.
Phase 19 (F18 locators, insertion, crop) complete — 1037 tests passing.
Phase 21 (F20 path cleanup) complete — 1078 tests passing.
Phase 20 (F19 path-along-path & markers) complete — 1178 tests passing. Phases 20 and 21
ran in the opposite order to their numbering: F19 needs F20's welding and refitting.
Phase 18 P3 closed 2026-08-07. **Every phase in the plan is complete.** **D-A resolved**:
node-index addressing over the current segment model; junction attributes ride on the
segment that starts at the junction. That also closes Phase 18's P2, so Phase 18 is now
fully subsumed.
The axis-sensitivity sweep caught three defects a visual check would have passed:
`sSpine` ignored its `sharpness` argument, `a` computed its waist and discarded it, and
`Z` claimed a `terminalCut` sensitivity it does not have.
Next: F12
shape/glyph generators (Phase 16) → F13 bounding volumes & shape search (Phase 17) →
F17 metadata/orientation sweep (Phase 18) → F18 vertex insertion & crop (Phase 19) →
F19 path-along-path & markers (Phase 20) → F20 path cleanup (Phase 21).
Phases 11–14 were added 2026-07-21; phases 13–15 (F14–F16) and 18–21 (F17–F20) on
2026-08-05, per user; all are absent from the original brief. F12/F13 kept their feature
IDs and moved back to Phases 16/17 — phase numbers track execution order, feature IDs do
not. Open decisions **D-A** (no vertex type) and **D-B** (interior side must not live in
`meta`) block parts of Phases 18–19; see the second-batch header above._
