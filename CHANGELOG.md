# Changelog

All notable changes to `@geo/paths`. Grouped by Added/Changed/Fixed/Removed.

Versions track the last completed phase of the plan in [`TODO.md`](./TODO.md):
`0.<phase>.0`. Entries below `0.12.0` predate the convention and are dated only — they
are not retro-labelled, because those releases never happened.

## 0.22.1 — 2026-08-07

**Every phase in the plan is now complete.**

### Closed
- **Phase 18 P3** — the last outstanding item. No source change was needed: `crop` already
  carried `interiorSide` forward when it opens a closed subpath, and `offsetPath {outward}`
  already consumed it. What was missing was the acceptance test that the two actually meet
  — *a cropped ring offsets outward on the same side the ring did* — now checked for both
  orientations, since a CW and a CCW ring have opposite left-normals and only the carried
  side tells them apart once open.
- Documented why the other producers named in P3 deliberately do **not** set it: `cutPath`
  preserves closure so the side stays derivable, `fillBetween` produces closed regions, and
  `unstroke`'s centerlines run through the middle of the filled band — the fill is on both
  sides, so there is no interior side to record. An absent tag reads as "unknown", which is
  the truth.

## 0.22.0 — 2026-08-07

**On the version number.** Versions have tracked the last completed phase. Phases 20 and 21
were executed in the opposite order to their numbering — deliberately, because F19 needs
F20's `mergeByDistance` for welding and `adjustResolution` for refitting — so `0.21.0`
shipped first and this release cannot be `0.20.0` without going backwards. `0.22.0` is one
past the last phase in the plan. From here versions stop tracking phase numbers.

Every phase is now complete except **Phase 18 P3**, which remains partial: `interiorSide`
still has to be set by the producers that open a closed path, `crop` especially.

### Added
- **Phase 20 — F19 path along a path, and markers** (`src/warp/`), items R1–R6.
  - `strokeSpace` (R1) — the coordinate map. `(u, v)` is arc length along the spine and
    signed offset across it. The spine is measured once at construction and every query
    reuses it.
  - Corner handling (R2), the real work of the phase. With `θ` the signed turn and `v` the
    signed offset, the outer side is `v·θ < 0`: it leaves a wedge, filled by a `miter`,
    `round` or `bevel` join. The inner side converges and genuinely folds, so nothing is
    inserted and F6's union resolves it. Past the local radius of curvature the map stops
    being injective altogether — `injectivity` reports that rather than silently producing
    folded geometry.
  - `pathAlongPath` (R3) with `fit`, `spacing`, `align`, `offset`, `scaleY` and `weld`, and
    four genuinely distinct `endpoints` modes (R4): `clip`, `overhang`, `shrink-to-fit`
    (narrow the pattern) and `extend` (grow the gaps). A closed spine has no endpoints, so
    the modes that describe one fall back to fitting evenly.
  - `applyMarkers` (R5) — rigid placement at nodes with SVG's `orient` semantics, including
    `auto-start-reverse`, and scaling relative to stroke width. Orientation reuses
    `nodeNormals`' bisector, which is what `orient="auto"` means at an interior node.
  - Exports, the `warp/` layering test, corpus `warp.json` (47 cases) and the
    `examples/path-along-path.html` demo (R6). 1178 tests passing.

### Fixed
- Three bugs in the new corner handling, none of which made malformed-looking output:
  - `locate` claimed `side: +1` gave the frame *leaving* a junction, but the walk always
    landed on the arriving segment, so a pattern copy starting exactly on a corner was
    built half from each frame — a self-crossing ring whose area came out at 12 instead of
    60.
  - The corner fan was emitted in build order regardless of travel direction, so a closed
    pattern's return edge — which crosses the corner in decreasing `u` — teleported to the
    far end of the fan and swept backwards.
  - The fan stepped at a fixed angle rather than from the tolerance, which is needlessly
    fine on a shallow fan and visibly faceted on a deep one.
- `planCopies` placed one copy too many under `clip`/`overhang`: the count is how many
  copies *start* before the end, not how many finish inside it, so an extra copy was being
  placed exactly at the end contributing nothing.

## 0.21.0 — 2026-08-07

### Added
- **Phase 21 — F20 path cleanup** (`src/core/clean.js`), items S1–S5.
  - `mergeByDistance` — welds nodes within a tolerance, with a `scope` ladder
    (`'connected'` → `'subpath'` → `'path'`) of increasing topological reach and a
    `normalDot` window that stops a hairpin fold-back welding shut. It deliberately does
    not weld non-adjacent interior nodes: that is self-contact, and `simplify` is what
    resolves it correctly.
  - `dissolveDegenerate` — sub-tolerance segments, empty subpaths, duplicate points, with
    an optional `join` that rejoins coincident subpath ends.
  - `adjustResolution` — **one knob, lossless at both ends**. At 1, only provably redundant
    subdivision goes (collinear runs, co-circular arc runs — the exact inverse of
    subdivision); at 0, smooth runs are refitted through F5's `fitCubicChain` to as few
    cubics as the deviation budget allows. In between, `resolution` scales the budget, so
    the top of the range is lossless by construction.
  - `cleanPath` — dissolve → merge → resolution, in that order because it matters.
  - Corpus `clean.json` (18 cases). 1078 tests passing.

### Fixed
- Two threshold errors in the new cleanup, both found by testing rather than by reading:
  the corner threshold used `EPS_ANGLE` (1e-9) when it needed a *design* angle — a
  flattened curve's junctions turn by several degrees, so every junction counted as a
  corner and refitting silently did nothing (44 segments in, 43 out). And collinearity was
  tested as an angle rather than a deviation, which made `cleanPath` self-defeating: its
  own weld moved a point by less than its tolerance, and that perturbation then blocked the
  collinear merge the weld had just made possible.

## 0.19.0 — 2026-08-06

### Added
- **Phase 19 — F18 path editing** (`src/core/edit.js`), items Q1–Q5, plus Phase 18's P2.
  - **Decision D-A resolved**: junctions are addressed by **node index** over the existing
    segment model — `nodeNormals`' order — rather than by introducing a vertex type. A test
    pins `pathNodes` against `nodeNormals` so the two cannot drift. Junction attributes ride
    on the segment that *starts* at the junction, which is what closes P2.
  - `resolveLocator` — one resolver for every addressing mode: arc length (absolute or
    normalized), node index, **fractional** node index (interpolating by arc length, not by
    parameter), relative distance forward/backward, a direction chosen by what it heads
    `toward`, a direction chosen by `side` relative to the interior, and a distance given as
    a proportion of the span between two points. `wrap` wraps a closed subpath instead of
    clamping. Every mode lands **on the path**.
  - `insertPointAt` — adds a junction without moving the curve; a no-op at an existing node.
  - `crop` — the piece between two locators, always open, carrying `interiorSide` forward
    (D-B) since an open path cannot derive it. `wrap` spans the seam; a full-length wrap
    crop opens the loop.
  - `pathNodes`, `nodeCount`, `nodeLength`, `measureSubpath`. Corpus `edit.json` (23 cases).
  - 1037 tests passing.

## 0.17.0 — 2026-08-06

### Added
- **Phase 17 — F13 bounding volumes & shape search** (`src/core/hull.js`,
  `src/core/fit.js`, `src/core/search.js`), items L1–L7.
  - `supportPoint(seg, direction)` — the **exact** extreme of a segment along a direction,
    closed form per type. Everything else is built on it, because hulling control points
    bounds the wrong shape.
  - `convexHull` — adaptive, refined until no hull edge is violated by more than a
    deviation tolerance, so a tighter tolerance provably adds points.
  - Exact: `boundingCircle` (Welzl, seeded shuffle for reproducibility), `boundingRect`
    (rotating calipers, `by:'area'|'perimeter'`), `boundingSquare`.
  - Iterative and honest about it: `boundingEllipse` (Khachiyan, with `reason`
    ∈ `tolerance | stalled | maxIterations` and separate `tolerance`/`hullTolerance`),
    `boundingRoundRect`, `boundingTrapezoid`.
  - `searchShape` under similarity + optional mirror, with candidates from *pairs* of
    corner correspondences (two fix the transform exactly), a `{maxResults, maxWork,
    onProgress}` budget that reports which limit stopped it, and non-maximum suppression
    **on the image rather than the transform** — a square's four self-symmetries otherwise
    report one find as four.
  - `fitWithin` — largest placement under a similarity, honouring `rotate:false` and a
    fixed `scale`.
  - Corpus `fit.json` (22 cases), and demo `examples/fit.html` — every fitter over one
    shape, the motif search with a mirrored placement and a near-miss that the deviation
    gate rejects until you open it, and `fitWithin` with rotation on and off. Its shapes
    and its search scene are both validated by tests, so a tweak cannot quietly make the
    demo lie. 987 tests passing.

### Fixed
- Two order-of-magnitude performance bugs found while testing F13, both the same mistake:
  work re-derived inside a candidate loop. `searchShape` and `fitWithin` were calling
  `pointAtLength`, which re-measures the whole path per call — 78 s → 22 ms once each path
  was sampled once and queried through a grid. `boundingTrapezoid` recomputed supporting
  lines inside its slope-pair loop instead of once per slope — 47 s → under 1 s.

## 0.16.0 — 2026-08-06

### Added
- **Phase 16 — F12 shape & glyph generators** (`src/shapes/`), items K1–K8.
  - Primitives: `regularPolygon` (to the vertices, or `inscribed` to the edge, or solved
    from `sideLength`), `star`, `roundedPolygon` (= polygon + F10 `filletPath`, so it emits
    true arcs), `spiral` (through F5's `fitCubicChain` against a **deviation tolerance,
    never a fixed step count**), `cross`/`plus`, `arrow`, `chevron`, `tick`, `brace`,
    `dimensionLine`.
  - A **variable stroke alphabet**: 89 characters as parametric constructions over a
    *shared* axis vector, drawn as **centerlines** that `stroke` turns into letterforms —
    so the whole alphabet is one weight parameter away from any other. Metrics axes,
    shared feature axes (`roundingClosed` means the same thing to `o O D b d p q`), and
    `misc1..3` as the per-glyph escape hatch (single- vs double-storey `a`/`g`).
  - `glyph`, `glyphs`, `textMetrics` — placement, not typography. Trailing tracking is not
    counted in a run's advance; unknown characters are reported in `missing` rather than
    silently dropped; a space is a real glyph with an advance and no geometry.
  - Corpus `shapes.json` (23 cases: exact areas and glyph metrics — an advance or bounding
    box changing is a layout regression even when a curve legitimately changes). Demo
    `examples/shapes.html` with live axis sliders.
  - 906 tests passing.

### Fixed
- Three defects in the alphabet, all found by the axis-sensitivity sweep and none of which
  a visual check would have caught: `sSpine` accepted a `sharpness` argument and never used
  it; lowercase `a`'s double-storey branch computed its waist and discarded it; and `Z`
  claimed sensitivity to `terminalCut` when both its arms are drawn with the cut
  suppressed.
- A layering test's import regex matched the words "from '…'" inside a doc comment. It is
  now anchored to real import/export statements.

## 0.15.0 — 2026-08-06

### Added
- **Phase 15 — F16 vector emboss & specular shading** (`src/shade/`), items O1–O4.
  Quantized bevel shading as real Paths, not pixels.
  - The identity it rests on: for a flat bevel of slope α the surface normal is
    `N = (n·sin α, cos α)` with `n` the 2D outward normal, so **intensity depends on the
    boundary only through the normal angle**. `N·D` collapses to a single cosine, so
    `isoNormalAngles` solves the level sets in closed form — at most two per turn — and
    the bands are *cut* rather than marched.
  - `embossPath(path, opts) → {band, regions, model}`; `bevelBand`, `bevelBandsBySubpath`,
    and the `Shade` namespace for the model itself. Regions carry typed attributes,
    including a `length`-typed `bevelWidth` and a `direction`-typed `lightAzimuth`.
  - The band is `P ∩ stroke(∂P, 2w)`, not the planned erode-and-subtract: an inward offset
    is local by design, and simplifying it keeps spurious corner slivers rather than the
    eroded core. Stroking sidesteps the medial axis entirely.
  - The regions **partition** the band. Getting that right needed the corner **bisector**
    for end rungs (a perpendicular rung hands the corner square to both neighbours) and
    disjoint-in-order emission (on a star's points a sector reaches through to the far
    side of the same boundary). `tilingError` is in the corpus because it is what caught
    both.
  - "Outward" is decided by probing the **fill**, not the winding: a hole's own enclosed
    region is the empty part, so away-from-material is *into* the hole.
  - Corpus `shade.json` (14 cases); demo `examples/emboss.html` with its shapes validated
    by a test.
  - 821 tests passing.

### Fixed
- A 200× performance bug in the shading scan, found while writing its tests: sizing the
  sample count from `FLATNESS` (1e-3) asked for 40,000 samples of a square and spent them
  all re-running arc-length quadrature, because `pointAtLength` re-measures the whole
  subpath per call. Hoisting the measurement and sizing the scan by segment count took an
  emboss from 4000 ms to 20 ms.

## 0.14.0 — 2026-08-06

### Added
- **F22 — typed geometry attributes** (`src/core/attributes.js`), items U1–U3. Named,
  explicitly typed data on a `path`, `subpath` or `segment`, in the spirit of Blender's
  attribute domains and USD primvars.
  - The type is the **covariance class**, not a storage width: `invariant`, `length`,
    `area`, `angle`, `direction`, `point`, `vector`, `normal`, `side`. Declare that a
    number is a length and every operation handles it correctly — including attributes
    this library has never heard of, which the hardcoded `LENGTH_META_KEYS` set could not
    do.
  - Values are **self-describing** (`{type, value, propagate}` stored inline) rather than
    bare values plus a registry: a tagged union ports to a Rust/C++ enum, ambient mutable
    state does not, and `transformSegment` needs no external context.
  - Two rules the typing gets right for free: an **area** scales by |det| under *any*
    invertible affine — no similarity needed, unlike a length — and a **side** flips under
    a mirror, without which a reflected path would offset inward where it offset outward.
  - `transformAttribute` / `transformAttributes` return what they had to drop rather than
    inventing a value; wired into `transformSegment`/`transformSubpath`/`transformPath`
    across all three domains.
  - Propagation through cuts and rechaining (`CONSTANT` / `DROP`) is a separate axis from
    covariance. Interpolation along a segment needs per-endpoint storage, so it waits for
    the vertex domain rather than being guessed at.
- **Interior side** (`src/core/area.js`) — resolves open decision **D-B** as a `side`-typed
  attribute rather than a special-case field, since a typed attribute answers the original
  objection (that `meta` is advisory and stripped by the boolean engine) outright.
  - `interiorSideOf(sp)` derives it from signed area for a **closed** subpath, with the
    geometry outranking any stored tag; for an **open** subpath it is genuinely
    unrecoverable and is read from the carried attribute.
  - `withInteriorSide`, `inheritInteriorSide`, `outwardSign`, and
    `offsetPath(p, d, {outward: true})` — positive `d` grows the shape and negative
    shrinks it whichever way the boundary runs. Without it the two orientations of the
    same square offset in opposite directions.
  - **`{outAttrs}` on every producer** (U4) — `linearizePath`, `offsetPath`, `stroke`,
    `filletPath`, `chamferPath`, `cutPath`, the booleans, `transformPath`, `spiroToPath`.
    Merged *underneath* the operation's own provenance, so what actually happened always
    wins on a key collision. It covers geometry an operation creates **or alters**, which
    is why offset tags at the subpath level (catching join arcs and miter tips) and corner
    treatments tag at the path level (catching the neighbours they trim back).
  - **Producers migrated** (U5): `linearizePath`, `offsetSegment`, `filletCorner` and
    `chamferCorner` write typed `attrs`; the F10 un-fillet detector reads them back via
    `originOf`. `reverseSegment`/`reverseSubpath` re-express `side` and `direction`
    attributes for reversed travel.
  - **Corpus `attributes.json`** (U6) — 29 cases encoding the covariance table as
    language-neutral data. This is the part of F22 the DSL port must reproduce exactly,
    so it belongs in the conformance suite rather than only in the JS tests.
  - 687 tests passing.
### Removed
- **`LENGTH_META_KEYS` and `transformMeta`** (U2b). The hardcoded list of six "length-ish"
  `meta` key names could only guess right for the names it knew and guessed silently wrong
  for every other producer — which is the concrete argument for typing, not an incidental
  cleanup. `meta` is not deprecated: it remains the untyped, free-form channel, with its
  contract now sharpened to **carried verbatim, never rescaled**. Callers who want a value
  to track the geometry declare its covariance with a typed attribute.

### Changed
- **F21 — the closing segment is explicit.** A closed subpath's segments now form the
  whole loop: `Z`'s straight line is materialized as a real segment at parse time, and
  `closed: true` asserts that the list closes rather than implying geometry that is not
  in it. **Breaking** for code that hand-built closed subpaths without their final side.
  - A closed subpath may now end in a **curve** — previously inexpressible, since `Z`
    only draws straight lines. This was the motivating case: a closing junction can now
    state its own segment type and carry `meta` like any other.
  - `closingChord` is **removed**, along with the three duplicate `boundarySegments`
    helpers and the out-of-range `segIndex === segments.length` addressing convention for
    hits on the chord. Boundary walks are now just `sp.segments`.
  - `validatePath(path) → string[]` replaces it on the public surface: reports closure
    and segment-to-segment continuity violations (empty array = well formed). A reporting
    function, not a constructor check — `subpath` runs in hot loops and the project's
    model is that well-formedness is a documented contract.
  - `serializePath` re-implies a straight closing segment as `Z`, so the canonical string
    is unchanged and round-trips stay idempotent; a curved closing segment is emitted
    explicitly and then closed with `Z`.
  - Fill semantics are **unchanged**: winding, area and rasterization still implicitly
    close every subpath, open ones included.
  - Every producer already emitted complete loops, so no operation changed behaviour. A
    new smoke sweep asserts `validatePath` is clean across stroke, offset, the booleans,
    fillet/chamfer, unfillet, linearize, transform, cut, fillBetween, spiro and unstroke.
  - 629 tests passing.

### Added
- **Phase 14 — F15 SVG document model** (`src/svg/`), items N1–N9. Exposed as the
  **`@geo/paths/svg` subpath export**, not from the package root, so `import '@geo/paths'`
  never loads jsdom and the dependency is opt-in at the import site.
  - `svg/css.js` — the declared cascade subset: `<style>` rules with type/class/id/
    universal/descendant/child/grouping/attribute selectors, real specificity ordering,
    `!important`, presentation attributes at specificity 0, inline `style` above all
    rules, and per-property inheritance. `@media`, `@import`, pseudo-classes,
    pseudo-elements and sibling combinators are **refused, not ignored** — a cascade that
    silently drops a rule it does not understand produces geometry that is wrong in a way
    nobody can see.
  - `svg/tree.js` — the **flattened instance tree**. `<use>`/`<symbol>` make
    element→transform one-to-*many*, so the output is one node per instance keyed by its
    reference chain, each with its own effective transform *and* computed style. Handles
    `<defs>` and friends (skipped with their subtrees), `<use>`'s implicit
    `translate(x, y)` and its `width`/`height` viewport when targeting a `symbol`/`svg`,
    and nested viewports. Reference cycles throw with the chain that caused them; a
    dangling reference draws nothing.
  - `svg/shapes.js` — `path`, `rect` (with the `rx`/`ry` auto-correction and half-side
    clamp), `circle`/`ellipse` as **true arcs**, `line`, `polyline`, `polygon` (closing
    side materialized per F21). Provenance rides along as `invariant` attributes on the
    path domain: source element, tag, computed style, instance key.
  - `svg/document.js` — `parseDocument`, `documentPaths`, and the coordinate-space API.
    Mapping between two elements under different parents needs no new machinery:
    `between(a, b) = inverse(toViewBox(b)) ∘ toViewBox(a)`. Typed length attributes ride
    the F22 rules, so a stroke width survives a uniform viewport and is dropped under
    `preserveAspectRatio="none"`.
  - Corpus `svgdoc.json` (23 cases). The layer does not port, but its semantics do — a
    C++ port would use a different XML parser and must still resolve the same cascade,
    viewports and paths — so the cases are SVG source in, path data out.
  - Demo `examples/svg-document.html`, with an import map for `#svg-host` (a raw browser
    does not read `package.json`), which is also the only place the browser `DOMParser`
    host is exercised. Its samples are validated by a test.
  - 780 tests passing.
- **Phase 14 N1–N3** — the host layer:
  - `src/svg/dom.js` with `host-node.js` (jsdom) and `host-browser.js` (native
    `DOMParser`), selected by the `#svg-host` subpath import in `package.json` under the
    `browser`/`default` conditions. Parsing stays **synchronous**; both hosts raise
    `SyntaxError` on malformed XML.
  - `src/svg/units.js` — absolute units against 96 px/in, per-axis percentages with the
    spec's `√((w² + h²)/2)` rule, and `em`/`ex`/`ch`/`rem` refused unless the caller
    supplies font metrics. Plus `parseNumberList`.
  - `src/svg/viewport.js` — `parseViewBox`, `parsePreserveAspectRatio`,
    `viewportTransform` (nine alignments × meet/slice, nested viewport origins).
  - `src/svg/transform.js` — the `transform` attribute list → one F14 affine, degrees
    converted at this boundary only, malformed lists refused rather than ignored.
  - Layering tests: `src/svg/` may import only `core/`, `io/`, its own layer and the
    host; nothing outside may import `src/svg/` except `index.js`.
- `jsdom` is now a runtime dependency (per user, 2026-08-05). The kernel remains
  dependency-free and the layering test proves it.

## 0.13.0 — 2026-08-05

### Added
- **Phase 13 — F14 affine transforms & path-global parameterization**
  (`src/core/affine.js`), items M1–M4. Hoisted out of Phase 17's item L7 because the
  planned SVG document model (F15) and shading pass (F16) both stand on it:
  - **`affine(a,b,c,d,e,f)`** — a 2×3 value type in SVG `matrix()` order, with
    `translation`, `scaling`, `rotation` (about an optional center), `skewX`/`skewY`,
    `compose`/`composeAll`, `determinant`, `isInvertible` and `invert`. `compose(outer,
    inner)` applies `inner` first, so a child's effective transform reads as
    `compose(parentTransform, childTransform)`.
  - **`transformSegment` / `transformSubpath` / `transformPath`** preserve true segment
    types. Arcs stay arcs: the center form maps through the linear part and a closed-form
    2×2 symmetric eigendecomposition of `(L·M)(L·M)ᵀ` recovers canonical `rx' ≥ ry'` and
    `φ'`. `largeArc` is preserved exactly (the absorbed factor only reparameterizes θ) and
    `sweep` flips precisely when the determinant is negative.
  - **`applyPoint` / `applyVector` / `applyNormal`** — normals map by the *inverse
    transpose*, which differs from the linear part under anisotropy.
  - **`classify`** — `identity | translation | rigid | similarity | affine | degenerate`
    from the singular values, with `mirror` reported independently, plus
    `isShapePreserving` (= similarity), `singularValues` and `anisotropy`. `isAffine` is
    documented as a validity check: a 2×3 matrix is affine by construction, so the useful
    question is which kind.
  - **`pathLength` / `pointAtLength`** (`src/core/sample.js`) — path-global arc-length
    parameterization across subpaths, with `{subpath}` to restrict and `{normalized}` for
    u ∈ [0,1]. Honours the implicit-closing-chord contract, clamps out-of-range `s` like
    the kernel's `tAtLength`, and returns `samplePath`'s record shape.
  - 34 new tests; 585 passing.

### Changed
- **`meta` under transform** (DESIGN amendment, per user 2026-08-05). Length-valued
  `meta` fields (`radius`, `d`, `distances`, `tolerance`, `width`, `halfWidth`) scale by
  σ under a similarity. Under an anisotropic map they are **dropped**, with
  `lengthsDropped` recording why, rather than filled with a plausible wrong number:
  offsetting does not commute with a non-uniform affine (a circular offset disc maps to
  an ellipse), so no scalar is correct. `{meta:'keep'|'drop'}` overrides. Transform is
  now the one operation that reads `meta`; no *geometric* decision still does.
- **Phase renumbering.** The previously planned F12 (shape & glyph generators) and F13
  (bounding volumes & shape search) moved from Phases 13/14 to Phases 16/17 to make room
  for F14–F16. Feature IDs are unchanged — phase numbers track execution order.

## 0.12.0 — 2026-07-21

### Added
- **Phase 12 — F11 centerline recovery ("unstroke")** (`src/core/unstroke.js`,
  `src/core/fitcurve.js`), items J1–J8:
  - **`unstroke(path, opts)`** — the inverse of `stroke`. Splits arbitrary artwork into
    filled regions, recovers each stroke's centerline, width, caps, joins and implied
    miter limit, and hands back everything it could not explain as `residual` with a
    named reason (`no-consistent-width`, `boundary-unmatched`, `no-ribbons`,
    `unpaired-side`, `degenerate-centerline`, `unrecoverable-overlap`,
    `restroke-mismatch`). Plus `centerlinePath` (geometry only), `segmentRegions` (the
    per-region verdict) and `fillRegions` (connected regions with their holes; an island
    inside a hole is its own region).
  - **Exact where exactness exists:** two anti-parallel straight sides give their midline
    exactly, two concentric circular arcs of radii `r ± w/2` give the arc of radius `r`
    exactly. `unstroke(stroke(p, w, cap, join))` reproduces line, polyline, arc and closed
    centerlines to ~1e-14; a stroked cubic — whose sides are themselves *fitted* offsets —
    to ~3e-5.
  - **Ribbon walk** — each boundary sample matched to the point facing it across the
    interior (F7's `oppositePoint`), cut into ribbons wherever the pairing changes
    separation, folds onto another feature, jumps a width, or stops advancing. Cyclic, so
    a ribbon straddling a loop's seam stays one ribbon.
  - **Caps and joins** read off the gap between ribbons — a gap leading back to the same
    ribbon's other side is a cap, one leading elsewhere is a join — with the corner
    recovered by F10's `meetExtended`, and the join classified from the *longer* of its
    two gaps (the inside of a miter joint looks exactly like a miter).
  - **Two ambiguities reported rather than resolved:** a square cap is the same filled
    region as a butt cap on a centerline `w/2` longer (butt is reported; `caps: 'square'`
    asks for the other), and a miter past its limit was drawn as a bevel and comes back as
    one.
  - **Verification** — every recovered stroke is re-stroked and compared to its region;
    `deviation` is reported, scaled into `confidence`, and a miss over 2% of the width
    also routes the region to `residual`.
  - **`src/core/fitcurve.js`** — the subdivide-and-fit cubic fitter hoisted out of
    `offset.js` unchanged (`fitCubicChain` over a *fittable*: `point`/`tangent`/`error`/
    `split`), so centerline recovery reuses it instead of adding a third fitter.
  - **Demo `examples/unstroke.html`** (X9) — draggable centerline (polyline / curve /
    closed / self-crossing) → stroke → recovered centerline drawn over the original, with
    width, styles, deviation and confidence live, and residual regions annotated in place
    with the reason they were refused. Verified in Chrome; landing card added.
  - 27 unit tests + 12 round-trip/acceptance tests (full cap × join matrix over eight
    shapes, with a raster XOR-area bar) + 6 fitter tests, 21 corpus cases in
    `tests/corpus/unstroke.json`, REFERENCE + DESIGN sections. 551 tests passing.
- **Phase 11 — F10 corner treatments** (`src/core/{fillet,corner-ops,corners,unfillet,
  linearize}.js`), items H1–H8:
  - **Kernel groundwork:** `subsegment(seg, t0, t1)` over arbitrary parameter ranges,
    including outside `[0,1]` where it extrapolates exactly (Bézier blossom / arc angle
    sweep); the advisory `meta` provenance convention (`withMeta`/`metaOf`, propagated by
    `splitAt`/`subsegment`/`reverseSegment`/`cutPath`, stripped by the boolean engine);
    `linearizePath`; `offsetSegment`'s fitted chains marked `'offset-fit'`.
  - **`pathCorners`** — every junction with its turn, interior angle, convexity (measured
    against the subpath's own orientation) and smooth/cusp flags.
  - **`filletCorner`** — inward-offset seed plus a Newton polish on the exact tangency
    system (Jacobian `(1 − d·κ)·P′` from the signed `curvatureAt`), so tangency is
    machine-precise rather than fit-limited. No separate line/line closed form was needed:
    those offsets and their intersections are already exact. Guards with named refusals —
    `angle-too-shallow`/`angle-too-sharp`, `radius-exceeds-feature`,
    `radius-exceeds-curvature`, `no-solution`.
  - **`chamferCorner`** by equal setback, independent setbacks, or the chord of the
    equivalent fillet; **`filletPath`/`chamferPath`** with corner selection, the shared
    trim budget (`overlap: 'clamp' | 'skip' | 'error'`) and a `pathSelfIntersects`
    verification pass; **`planFillets`/`planChamfers`** expose every decision.
  - **`findFillets`** — the detection ladder (shape → tangentialness → evenness → range
    gates), with `circleOf` accepting true arcs exactly and validating fitted circles for
    quads/cubics; **`rejectDegenerateRuns`** rejects linearize-then-fillet artifacts;
    **`unfilletPath`/`unchamferPath`/`uncornerPath`/`removeTreatments`** extend the
    neighbours with `meetExtended` and restore the corner, refusing when the recovered
    corner sits inside the arc it would replace.
  - Round-trips are exact: `unfillet(fillet(polygon, r))` reproduces the polygon.
  - **Demo `examples/corners.html`** (X8) — draggable polygon / bulged-edge closed curve /
    linearized-circle input, all three operations, refusals annotated in place with their
    reason. Verified in Chrome; landing card added.
  - 62 unit tests across four new files, 9 corpus cases in `tests/corpus/corners.json`,
    REFERENCE + DESIGN sections. 484 tests passing.
- **Phase 10 — F8 fill-between + exact area** (`src/core/area.js`, `src/core/between.js`):
  - `pathArea` / `subpathArea` / `segmentArea` — exact signed area by Green's theorem,
    closed form per segment type (arcs via the center parameterization: sector about the
    center plus the center-chord triangle). Nothing is flattened. Hoisted for Phase 12's
    erosion-based width estimator (J1).
  - `fillBetween(a, b, opts?)` — the region between two paths. Open inputs give the
    ribbon bounded by both curves plus an end link, with `pairing` choosing the linking
    topology (`'auto'` takes the shorter total link); crossing inputs are routed through
    `simplify` so the lobes come back separately instead of cancelling. Closed inputs
    give `xor` — the annulus for nested outlines. Mixed open/closed input throws rather
    than inventing a boundary the caller never drew.
  - `areaBetween(a, b, opts?)`; exports, smoke surface test, 19 unit tests, and 12 corpus
    cases in `tests/corpus/between.json` (new ops `path.area`, `between.area`,
    `between.subpathCount`, `between.contains`). 396 tests passing.
- **Phase 9 — F7 nearest path → path** (`src/core/distance.js`):
  - `segmentDistance(a, b)` — nearest point pair between two segments. Closed form for
    line/line (Ericson's clamped-projection formulation, degenerate-safe) and for
    concentric circular arcs; exact parameters from the F6 intersection contract when
    the pair crosses; otherwise a flatten-seeded alternating projection followed by a
    Newton polish on `∇‖A−B‖² = 0` that rejects any step which fails to decrease it.
  - `nearestPathToPath(a, b, opts?)` — branch-and-bound over segment pairs with
    bbox↔bbox lower bounds. Distance is boundary-to-boundary (nested disjoint outlines
    report their gap, not zero); the closing chord participates and is addressed as
    `segIndex = segments.length`.
  - **Interval witnesses** per brief §5: a positive-measure tie (parallel stretches,
    concentric arcs, coincident overlaps) returns `{t0, t1, point0, point1}` on both
    sides. Detection re-walks every pair that could match the minimum, because the tie
    usually surfaces on a different pair than branch-and-bound's winner; interval vs
    point is decided by run *length*, since a transversal minimum broadens quadratically
    and so grows a microscopic run under any finite ε. `nearestRuns` returns the whole
    tied set, `isIntervalWitness` discriminates, `growEquidistantRun` is the primitive.
  - **Ribbon primitives hoisted for Phase 12 (F11):** `oppositePoint` (inward-normal ray
    from a boundary location to its first re-hit, with the anti-parallel test) and
    `matchedRuns` (maximal equidistant anti-parallel stretches, stitched across segment
    junctions, mirror sightings deduped) — the "where is there a stroke, and how wide"
    probe. Plus `antiParallelAt`.
  - Exports in `src/index.js`; 33 unit tests in `tests/core/distance.test.js` (dense
    sampling oracles for every segment-type pair) and 8 corpus cases in
    `tests/corpus/nearest-path.json` (new ops `nearest.pathDistance`,
    `nearest.pathWitnessKind`). 363 tests passing.
- **Planned Phase 11 — F10 corner treatments** (`fillet` / `chamfer` / `unfillet` /
  `unchamfer`), a feature family missing from the original brief. No code yet; this is
  the specification. `TODO.md` gains the phase (items H1–H8) plus placeholders for
  Phase 9 (F7) and Phase 10 (F8) so the numbering is fixed. `DESIGN.md` gains a
  "Corner treatments" section: the fillet solve (inward-offset seed → 2×2 Newton on the
  exact tangency system, Jacobian from `curvatureAt`), the named refusal reasons
  (minimum corner angle, radius vs. feature size, radius vs. local curvature, shared
  trim budget), the chamfer parameterizations, and the un-fillet detection ladder —
  shape → tangentialness → evenness of the center offset → range gates → rejection of
  slowly-varying runs of arc slivers that fit one much larger line or circle
  (linearized-curve artifacts, not design intent).
- **Planned Phase 12 — F11 centerline recovery ("unstroke")**, the inverse of `stroke`:
  recover the centerline path and stroke width from a stroked outline. Spec only.
  Constant width per stroke with a caller-supplied `widthRange` as the search bracket;
  arbitrary artwork accepted and segmented into stroke-like regions, with everything
  unexplained handed back as a `residual` rather than guessed at; report includes the
  detected cap/join styles so re-stroking reproduces the input. Width is cross-checked by
  two independent estimators (boundary-pair distance histogram, and linear extrapolation
  of eroded area to zero at `r = w/2`); segment-pair reconstruction is exact for parallel
  lines and concentric arcs. TODO items J1–J9 (J9 = variable-width stretch), DESIGN
  section added.
- **Hoisted requirements** recorded on Phase 9 (F7) and Phase 11 (F10) so Phase 12 is
  assembled from finished parts: F7's sub-feature interval witness becomes an exported
  matched-pair primitive; F10 exports `subsegment` and `meetExtended` as independently
  tested helpers, and `unfilletPath` accepts a fixed target radius (a stroke's round
  joins are fillets of radius `w/2`).
- **`meta` provenance convention** (design decision, applied from Phase 11): segments may
  carry an optional, advisory `meta` (`origin: 'flatten' | 'offset-fit' | 'fillet' |
  'chamfer'`, …). Structurally a no-op — no operation may read it to decide geometry;
  the un-fillet detector uses it only as a hint and must reach the same answer on
  tag-free imported paths. Documented under DESIGN "Value types".

## 2026-07-20

### Added
- **Examples X1 — interactive-demo scaffolding (`examples/`):**
  - `examples/serve.js` — zero-dependency static server rooted at the project
    (so browser pages can `import` straight from `../../src`, no build step);
    correct JS/HTML/CSS/JSON MIME types, root-containment guard on top of the
    WHATWG-URL parser's own `..` clamping. Wired as `npm run examples`.
  - Shared demo kit `examples/common/`: `geom.js` (pure, DOM-free world↔screen
    view math, `fitView`, `hitTest`, scalar helpers — unit-tested),
    `render.js` (palette + canvas drawing: world-space paths via
    `Path2D(serializePath(...))`, screen-space dots/handles/arrows/dashed
    construction lines/text), `drag.js` (pointer handle drag + hover controller),
    `ui.js` (declarative toggle/slider/select/button/readout control panel).
  - `tests/examples.test.js` — 6 smoke cases over the pure `geom.js` helpers.
- **Examples X2 — landing page + playground demo:**
  - `examples/index.html` — demo gallery; the playground card's thumbnail is a live
    inline `<svg>` built from `serializePath(...)` (SVG I/O shown on the landing
    page itself). Not-yet-built demos shown as disabled "coming soon" cards.
  - `examples/playground.html` — editable path (cubic handles + an elliptical arc)
    with a path-derived handle model, so a freshly parsed `d`-string edits cleanly
    (shared anchors move both neighbours). Overlays: reference grid, bounding box,
    adaptive flatten, arc center + radii, arc-length samples with tangent/normal
    arrows, and a live nearest-point-to-cursor witness. Live arc rx/ry/rotation/
    large-arc/sweep controls, and a two-way SVG `d` field (edit + blur re-parses,
    invalid input flagged, arc controls re-sync). Verified in Chrome (clean console,
    live drag, round-trip).
  - `examples/common/demo.css` — shared demo styling (header, canvas stage, control
    panel styling the `ui-*` classes, `d`-string field, landing-page cards).
  - `examples/serve.js` — `/` now 302-redirects to `/examples/` and directory
    requests resolve to `index.html`, so demo pages load at a `/examples/` base URL
    where their relative asset paths resolve; graceful `EADDRINUSE`/SIGINT handling.
- **Examples X3–X7 — four more demos + shared kit growth:**
  - `examples/offset-stroke.html` — draggable base path; live `offsetPath(±d)` and a
    filled `stroke()` outline (width / cap / join / miterLimit), base normals as
    construction, and a "trim with `simplify()`" toggle.
  - `examples/booleans.html` — an editable cubic blob and a parametric circle
    (center + radius handles); union / intersection / difference / xor with the
    filled result, input outlines as construction, and a subpath/segment readout.
  - `examples/spiro.html` — draggable spiro knots with per-type glyphs (g4 circle,
    g2 diamond, corner square, brackets), type editing, add/remove knots, open/closed
    toggle, emitted-Bézier construction handles, a live emitted `d`-string, and
    "fit from d" (`pathToSpiro`) to reload knots from an edited path.
  - `examples/raster.html` — a magnified coverage grid over an editable pentagram,
    analytic / supersample / hybrid modes, nonzero vs even-odd fill rules (even-odd
    leaves the pentagram centre hollow), resolution and samples controls.
  - Shared kit additions used across the demos: `common/handles.js` (the path-derived
    editable-handle model, now unit-tested and imported by the playground too),
    `common/stage.js` (canvas + view + resize lifecycle), and
    `render.drawHandles` / `render.drawHandleGuides`.
  - Landing page now links all five demos with live `serializePath`-generated SVG
    thumbnails. `tests/examples.test.js` grew to 10 cases (handle-model coverage).
- **Phase 8 — F9 spiro ↔ SVG (`src/spiro/`; moved ahead of F7/F8 per user):**
  - `spiroToPath(contours, opts)` — FontForge-style spiro splines to Bézier
    paths: full knot set (corner/g4/g2/left/right/anchor+handle, long names or
    FF letter codes), open contours with free or anchor-fixed ends, closed
    contours auto-rotated to a valid start. Solver is an independent
    implementation of Levien's polynomial-spiral math (libspiro as algorithm
    reference only, GPLv3 — not ported code): Gauss–Legendre spiral integration,
    dense cyclic Newton solve with reference-identical per-knot constraint
    bookkeeping. Emission: lines / one cubic per ≤`bendTolerance` radians of
    bend (default 1), midpoint subdivision above.
  - `pathToSpiro(path, opts)` — lossy inverse: knots seeded at nodes (corners at
    tangent breaks, g4 at smooth joins, left/right bracketing straight runs),
    refined by deviation-driven worst-point knot insertion to `tolerance`
    (default bbox diagonal × 1e-3, best effort).
  - Per the tolerance contract (brief §5), all round-trip tests assert sampled
    shape deviation within chosen tolerances — never exact equality. Tests:
    solver invariants (integrator closed forms, ends identities, jinc table),
    behavior (4-G4 near-circle, curvature continuity, exact bracketed lines,
    fixed anchor tangents), fitting round-trips; corpus `spiro.json`
    (containment + deviation observables); spiro layering smoke test.
    Suite: **318 passing**.
- **Phase 7 stage D — F6 `simplify` (self-union):**
  - `simplify(path)` — rewrites a self-intersecting path (crossing/coincident
    subpaths, figure-eights, cubic double points, raw offset/stroke outlines) as a
    crossing-free `nonzero` path over the same region: self-cut, keep pieces where
    filledness flips across midpoint ± ε·normal oriented fill-left, decide
    coincident (doubled-edge) groups through one representative, rechain.
  - cut.js self machinery: `segmentSelfIntersections` (cubic double points via
    half-split recursion gated by a hodograph half-plane self-simplicity test),
    `cutSelfPath`, and the conservative `pathSelfIntersects` probe.
  - `booleanPath` now auto-simplifies self-intersecting operands (probe-gated fast
    path keeps clean inputs on the per-loop `normalize` route).
  - Acceptance (per plan): `simplify(stroke(...))` on the elbow/closed-square cases
    removes inner-corner overlap loops and preserves raster coverage.
### Changed
- Rechaining (booleans + simplify) resolves multi-valent crossing nodes by the
  sharpest-left-turn rule — minimal fill-left loops, deterministic output (a bowtie
  simplifies to two lobes rather than one figure-eight loop).
  Tests: **284 passing** (simplify suite, self-cut suite, corpus `simplify.*` ops).
- **Phase 7 stage C — F6 boolean engine (`src/core/boolean.js`):**
  - `booleanPath(a, b, op)` + `union`/`intersection`/`difference`/`xor` — classify +
    rechain engine: inputs implicitly closed and orientation-normalized to an
    additive-winding nonzero equivalent (evenodd inputs with same-wound holes
    supported; redundant loops dropped), cut at mutual intersections (`cutPath`),
    pieces classified at their midpoints by exact winding / nearest-point
    coincidence, kept/dropped/reversed per the op table (DESIGN.md), and greedily
    rechained into closed loops. Output always `fillRule: 'nonzero'`.
  - `windingAt` piece counting now snaps endpoint ys within `EPS_COINCIDENT` of the
    ray onto it, so junction vertices rebuilt by cutting still count exactly once.
  - Tests: exact/property suites (areas, containment, inclusion–exclusion on circle
    unions, pixel-consistency oracle) + degeneracy suite (full/partial shared edges,
    corner touch, external/internal tangency, identical, nested, evenodd annulus);
    corpus `tests/corpus/boolean.json` (region observables: containment, subpath
    counts, coverage sums). Suite: **261 passing**.
  - Docs: DESIGN.md engine section (normalization, classification, op table,
    rechaining, output contract), REFERENCE.md F6 section.

## 2026-07-19

### Added
- **Phase 7 stage A — F6 full intersection contract (`src/core/intersections.js`):**
  - `intersectSegments(a, b) → {points, overlaps}` — every intersection as a point
    `{tA, tB, point, tangential}` or a coincident-stretch interval
    `{tA0, tA1, tB0, tB1}`. Closed forms for line/line (incl. collinear overlaps),
    line/quad, line/cubic (normal-coordinate polynomial roots), line/arc (unit-circle
    transform), and circular arc pairs (circle–circle incl. coincident-circle angular
    overlaps). Remaining pairs use exact-bbox subdivision with box clustering (one
    Newton polish per true intersection — a tangency's contiguous leaf run stays one
    point) and alternating-projection fallback at singular Jacobians; coincidence
    probed by sampled distance and boundary-refined by bisection. Parameters snap to
    exact 0/1 (`EPS_PARAM`); tangency classified by tangent-angle sine
    (`EPS_TANGENT`, new named tolerance).
  - `intersect` in `segment.js` is now a thin transversal view over the full contract
    (tangential/overlap results omitted); the old flatten-seeded search is gone.
  - Tests: 26 intersection cases (closed-form exactness, tangencies, shared
    endpoints, T-junctions, full/partial/reversed coincidence, consistency checks);
    corpus `tests/corpus/intersections.json`. Suite: **216 passing**.
- **Phase 7 stage B — F6 `cutPath` (`src/core/cut.js`):**
  - `cutPath(a, b)` — a's geometry with every boundary segment split at intersections
    with b's drawn boundary (points + coincidence endpoints; implicit Z chords
    materialized on both sides); `boundarySegments`/`splitSegmentAt` shared with the
    upcoming boolean engine. Tests: geometry identity (boundary length + dense
    samples on original), chord cutting, multi-split arcs, partial shared edges;
    corpus `cut.segmentCounts` cases. Suite: **226 passing**.
- **Phase 6 — F5 offset / stroke-to-path:**
  - Kernel: `derivative2At` (all segment types), signed `curvatureAt`
    (cross(C′,C″)/‖C′‖³), `reverseSegment` (arcs flip `sweep`), `reverseSubpath`.
  - `src/core/offset.js` — `offsetSegment` (exact translated line / concentric
    circular arc; recursive subdivide-and-fit cubic approximation for quads, cubics,
    and elliptical arcs, error-checked against sampled offset distance),
    `offsetSubpath`/`offsetPath` (round/miter+limit/bevel joins on the gap side per
    SVG semantics, straight connectors on the overlap side, implicit closing chord
    included; positive d = left-normal side).
  - `src/core/stroke.js` — `stroke(path, {width, cap, join, miterLimit, tolerance})`:
    open subpaths → one closed outline (both sides as left offsets of the forward and
    reversed walks + butt/round/square caps); closed subpaths → two opposite-winding
    boundaries (annulus). Output fillRule is always `'nonzero'`; raw outlines may
    self-intersect at concave corners (trimming deferred to F6 union).
  - Tests: per-type offset-distance invariants vs dense sampling, exact
    circle/rectangle cases, join/corner counts, miterLimit fallback,
    offset-then-offset-back ≈ identity, annulus containment, raster area
    cross-checks (butt 20, +π round caps, square frame 80). Corpus
    `tests/corpus/offset.json` (bbox/containment/coverage observables — deliberately
    no segment counts, which may differ between ports). Suite: **185 passing**.
- Docs: DESIGN.md offset/stroke section; REFERENCE.md F5 API + kernel additions.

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
