# DESIGN — @geo/paths

The living design record: data model, numeric policy, and the architectural decisions
behind the library. See `prompts/js-path-kernel.md` for the full brief and
`prompts/HANDOFF.md` for the locked decisions this implements.

## Purpose & dual role

This is a JavaScript (ES6) 2D path-geometry library. It is both a usable toolkit and the
**reference implementation** for a larger multi-language effort: its algorithms will later
be re-expressed in a DSL and transpiled to C++, Python, Rust, etc. Every design choice
serves that dual role — the code must be correct *and* translatable.

The **kernel is dependency-free**, and a layering test proves it. The one exception is the
SVG *document* layer (`src/svg/`, F15), which needs a host DOM (jsdom under Node) and
therefore does not port; it is quarantined behind its own directory and import rules so
that everything which does port stays clean.

## Architecture: three layers

```
src/core/   — the kernel: pure math on primitives. No I/O, no strings, no rendering.
src/io/     — parsing/serialization (strings ↔ values): SVG path data.
src/raster/ — values → pixel coverage.
src/spiro/  — spiro splines ↔ paths.
src/svg/    — the SVG *document* layer: host DOM, CSS cascade, viewports. Does not port.
```

**Rules (enforced by smoke tests):** the kernel imports nothing from `io/` or `raster/`;
`raster/` and `spiro/` import only `core/` or their own layer; `src/svg/` may import
`core/`, `io/`, its own layer and the host, and **nothing outside it may import it except
`src/index.js`**. `src/index.js` is the one place that composes the layers for consumers.

## Numeric model

- All arithmetic is IEEE-754 **f64** (JS `number`), treated as the library's single
  numeric type. Nothing relies on integer semantics.
- **One tolerance policy**, in `src/core/tolerance.js`. Every "equal / collinear /
  degenerate / coincident" decision routes through its helpers — no scattered magic
  epsilons. Primary `EPS = 1e-9`, with named derivatives `EPS_COINCIDENT`, `EPS_PARAM`,
  `EPS_ANGLE`, and `FLATNESS` (default subdivision tolerance).
- `eq(a,b)` combines absolute and relative comparison (absolute term for values near
  zero, relative term for large magnitudes) and treats non-finite values (`±Infinity`,
  `NaN`) as equal only when exactly identical.

## Value types (immutable by convention)

All value types are plain data objects, treated as **immutable**: operations take values
and return new values, never mutating inputs. Immutability is a documented contract, not
enforced with `Object.freeze` (freezing costs performance in hot paths and does not
translate to the other target languages). This pins down the value-vs-reference-semantics
divergence between targets as "always a copy".

- **`Vec2`** — `{ x, y }`. Also used for points. Algebra lives in free functions
  (`add`, `sub`, `dot`, `cross`, `normalize`, `perp`, `lerp`, `rotate`, …).
- **Segment** — tagged by a `type` discriminant; **true types are preserved** (arcs are
  never pre-flattened to cubics), because exact true-curve boolean ops, offset fidelity,
  and the concentric-arc nearest-path case depend on real geometry:
  - `line`  `{ type:'line',  p0, p1 }`
  - `quad`  `{ type:'quad',  p0, p1, p2 }`
  - `cubic` `{ type:'cubic', p0, p1, p2, p3 }`
  - `arc`   `{ type:'arc',   p0, p1, rx, ry, xAxisRotation, largeArc, sweep }`
    (SVG endpoint parameterization; center form derived on demand in Phase 2)
- **Subpath** — `{ segments[], closed }`.
- **Path** — `{ subpaths[], fillRule }` where `fillRule ∈ {'nonzero','evenodd'}`.
  The fill rule is carried on the Path (SVG semantics); ops read it by default with a
  per-call override.

### Optional `meta` — untyped provenance (decided 2026-07-21; superseded for the library's own use by F22)

A segment may carry an **optional** `meta` object recording where it came from. Since F22
the library's own producers write *typed* `attrs` instead (see "Typed geometry
attributes"), and `meta` remains as the untyped, free-form channel for callers. Its rules
are unchanged, plus one now stated explicitly: **it is carried verbatim through a
transform, never rescaled**, because an untyped number cannot be transformed correctly.
The historical rules:

- **Structurally a no-op.** No geometric operation may read `meta` to decide geometry.
  Nothing breaks if it is absent — and it is absent on anything parsed from SVG.
- **Advisory only.** The one consumer is the un-fillet detector (F10), which uses it as
  a *hint* (fast-accept a segment we generated, fast-reject a linearization artifact).
  Detection must still reach the same answer geometrically on tag-free input; the hint
  changes speed and confidence, never correctness.
- **Propagation:** `splitAt` / `subsegment` / `reverseSegment` carry it through (the
  pieces of a fillet arc are still fillet arcs). The producers that used to write it —
  `linearizePath` → `'flatten'`, `offsetSegment`'s fitted chains → `'offset-fit'`, the F10
  operators → `'fillet'` / `'chamfer'` — now write the same provenance as typed `attrs`.
- **Dropped** by SVG serialization (no representation) and by the boolean engine and
  `cutPath` (pieces of a boolean result have no meaningful single origin).
- Equality/comparison in tests ignores `meta`. It is not part of a segment's identity.

The motivation is the F10 hazard: a curve that was **linearized and then filleted** is
locally indistinguishable from a chain of designed fillets. Marking generated geometry at
production time gives the detector ground truth wherever we produced the path ourselves.

## Construction

Functional constructors only — `vec2`, `line`, `quad`, `cubic`, `arc`, `subpath`, `path`.
There is deliberately **no mutable builder**: fewer concepts and a cleaner port.

## Dispatch style

Generic kernel functions `switch` on `seg.type` and delegate to per-type modules
(`line.js`, `quad.js`, `cubic.js`, `arc.js`). A `switch` on a discriminant maps directly
to `match`/`switch` in the target languages, unlike JS prototype methods.

## Conventions

- **Normal orientation:** the normal is the left perpendicular of the tangent
  (`perp` = rotate +90° CCW). Documented so downstream offset/stroke sign is unambiguous.
- **Curve parameter** `t ∈ [0, 1]` per segment.
- **SVG round-trip** is defined as *geometric stability* (`parse → serialize → parse`
  yields a segment-equal Path within `EPS`), not byte-identity — formatting and command
  shorthand legitimately vary.

## Testing

- Runner: Node's built-in `node:test` + `node:assert/strict` (`npm test` → `node --test`).
  No toolchain, consistent with zero runtime deps.
- **Language-neutral JSON golden corpus** under `tests/corpus/` (`{id, op, input, args,
  expected, tol}`), executed by `tests/corpus.test.js`. This corpus is the future
  cross-language conformance suite — it must outlive the JS implementation.
- Roughly 1/5–1/3 of effort goes to tests (per the project workflow); smoke test minimum.

## Boundary contract: the closing segment is explicit (Phase 13.5, F21)

**A closed subpath's segments form the whole loop.** `Z`'s straight line is materialized
as a real segment at parse time, so `closed: true` is a claim about the segment list —
its last segment ends where its first begins — not a flag implying geometry that isn't
there. `validatePath` (`src/core/path.js`) checks that invariant along with segment-to-
segment continuity.

Fill-oriented operations (winding, area, rasterization) still implicitly close *every*
subpath, open ones included, per SVG fill semantics. That is unchanged and is a different
rule: it is about how an **open** path fills, not about what a **closed** path contains.

### Why it changed (decided 2026-08-05, per user)

The old model stored only `closed: true` and synthesized the chord on demand via
`closingChord(sp)`, with hits on it addressed as `segIndex = segments.length`. Two things
were wrong with that:

- **It was inexpressible.** `Z` can only draw a straight line, so a loop closed by a curve
  had no representation, and a closing junction could not state a segment type or a
  curvature-continuity constraint. Making the segment real removes the gap: a closed
  subpath may now end in a cubic, and the closing segment carries `meta` like any other.
- **It was a special case in every boundary walk.** Three separate `boundarySegments`
  helpers existed (`cut.js`, `sample.js`, `nearest.js`) whose only job was appending the
  phantom, plus the out-of-range `segIndex` convention that every consumer had to know.

The migration was far cheaper than its blast radius suggested, for two reasons worth
recording. First, `closingChord` already returned `null` when the endpoints coincided, so
materializing the chord at parse time turned the whole machinery into a no-op *before*
any of it was deleted — the change could be made incrementally, with the suite green at
every step. Second, every internal producer (stroke, offset, the boolean engine, fillet,
unstroke, spiro) was **already** emitting complete loops; the implicit chord was purely a
parse-time artifact. What actually broke was four hand-written *test fixtures* that
declared `closed: true` over three sides of a square — which is precisely the class of
latent inconsistency the invariant now catches, and why `validatePath` exists.

The corpus (`tests/corpus/`) needed no change at all: it encodes geometry as SVG `d`
strings and expectations as observables, so it is independent of the internal value model.
That property is worth protecting deliberately — it is what makes the model changes in
this phase and the next affordable.

## Winding & rasterization (Phase 3)

- **Exact winding number** (`src/core/winding.js`): `windingAt` casts a +x ray and sums
  signed crossings on the *true* curves — each segment is split into y-monotone pieces at
  the roots of `dy/dt = 0` and the crossing parameter is found in closed form (Bézier
  y-polynomial roots; arc extremum angles), with monotone bisection as a rounding
  fallback. The half-open vertex rule (a piece covers `[yStart, yEnd)` in its travel
  direction) counts shared vertices once and grazing extrema zero times. Subpaths are
  implicitly closed (SVG fill semantics). Results are specified only for query points
  farther than `EPS_COINCIDENT` from the boundary.
- **Coverage buffer** (`rasterize`): plain data `{width, height, data}` with `data` a
  row-major `Array<number>` (index `y·width + x`, y-down), each value the fraction of
  the pixel square `[x,x+1)×[y,y+1)` covered under the fill rule. A plain array keeps
  buffers JSON-serializable (the golden corpus embeds them) and portable.
- **Path→device transform**: SVG-style affine `{a,b,c,d,e,f}` applied to *flattened
  points*, never to segments — this sidesteps transforming arcs under affine maps.
  Curves flatten adaptively to `FLATNESS_RASTER` (0.25) device pixels of chord
  deviation, converted to path space via the transform's max column norm.
- **Three modes, one geometry front-end** (`edges.js` + the shared crossing routine in
  `scanline.js`), cross-validating each other per the brief:
  - **`analytic`** (default; the reference method) — font-rs / FreeType-smooth style
    signed-area accumulation (refs: R. Levien's font-rs write-up; FreeType
    `ftgrays.c`). Each edge is clipped to the buffer and split at integer y then
    integer x boundaries; an elementary piece of signed height `dy` in cell `(ix,iy)`
    with midpoint x-fraction `xmid` deposits `dy·(1−xmid)` into `a[iy][ix]` and
    `dy·xmid` into `a[iy][ix+1]` (an extra column absorbs right-spill). The inclusive
    left-to-right prefix sum of a row reconstructs the exact covered area per pixel;
    the fill rule maps the accumulated winding to coverage — nonzero `min(1,|acc|)`,
    evenodd the triangle wave of `acc mod 2`. Exact for the flattened polygon up to
    f64 rounding; curve error is bounded by the flattening tolerance.
    *Evenodd caveat:* the triangle-wave mapping is exact only where at most two
    winding parities straddle a pixel — the standard production trade-off (FreeType
    behaves the same); pathological pixels straddling ≥ 3 parities blend linearly.
  - **`supersample`** — regular N×N sample grid per pixel (default 4×4), running
    winding along each sub-scanline. Simple, deterministic, and an independent
    cross-check of the analytic method.
  - **`hybrid`** — exact winding intervals in x (no horizontal quantization), M
    sub-scanlines per pixel row in y (default 4): "analytic in x, sampled in y".

## Offset & stroke (Phase 6, F5)

- **Sign convention:** positive `d` displaces along the left normal (`perp` = +90°
  CCW), consistent with the normal-orientation convention above.
- **Exact where possible:** a line offsets to a translated line; a *circular* arc to a
  concentric arc (sweep-CCW travel has its left normal pointing at the center, so `+d`
  shrinks the radius; a radius collapsing to ≤ `EPS` drops the segment and the joins
  bridge the gap). True arcs staying arcs is why the segment model preserves them.
- **Approximated elsewhere:** the offset of a Bézier is not a Bézier and the offset of
  an ellipse is not an ellipse, so quads/cubics/elliptical arcs use recursive
  **subdivide-and-fit**: per piece, one cubic whose endpoints and end-tangent
  directions match the true offset and whose handle lengths interpolate the true
  offset midpoint (2×2 linear solve); accepted when the sampled offset-distance error
  at 6 interior parameters is ≤ `tolerance` (default `FLATNESS`), else split at
  t = ½ and recurse (depth cap 16). Offset cusps (curvature radius = |d|) are
  localized by the recursion, not solved for — best-effort in a vanishing
  neighborhood, the standard production trade-off.
- **Joins:** consecutive chains are bridged at corners. On the gap side (turn bending
  away from the offset side, `turn·d < 0`): `'round'` = exact arc centered on the
  corner (radius |d|), `'miter'` = tangent-line intersection with the SVG limit test
  (tip distance / |d| = 1/sin(θ/2) ≤ `miterLimit`, else bevel), `'bevel'` = chord. On
  the overlap side a straight connector is emitted; the overlap resolves under the
  nonzero rule. **Raw offsets/strokes may therefore self-intersect** — trimming is
  F6's union. `offsetPath` defaults to `'round'` (offsets invert cleanly:
  offset-then-offset-back ≈ identity), `stroke` to SVG's `'miter'`.
- **Stroke assembly:** both stroke sides are *left* offsets — the forward walk and the
  reversed walk (`reverseSubpath`) each offset by `+width/2` — so one join routine
  serves both sides. Open subpaths close into a single outline via end caps (`'butt'`
  chord, `'round'` semicircular arc, `'square'` extension by w/2); closed subpaths
  yield two opposite-winding boundaries forming an annulus. Output always carries
  `fillRule: 'nonzero'`.
- **Kernel additions:** `derivative2At`/`curvatureAt` (per-type second derivative;
  signed κ = cross(C′,C″)/‖C′‖³) and `reverseSegment`/`reverseSubpath` (arcs flip
  `sweep`) — the reversal utilities are shared groundwork for F6.
- **Corpus rule:** offset/stroke golden cases assert geometric observables (bounding
  boxes, containment, coverage sums), never segment counts — subdivision granularity
  may legitimately differ between ports.

## Boolean operations (Phase 7, F6)

Engine: **classify + rechain** (chosen over a full half-edge arrangement, per user
direction): each piece is classified against the *other* path only — no global planar
graph is built. Pipeline (`src/core/boolean.js`):

1. **Normalize.** Implicitly close every subpath (SVG fill semantics), then reorient
   loops into an additive-winding `nonzero` equivalent: a loop separating filled from
   unfilled winds +1 with its fill inside (holes wind −1); a loop with the same
   filledness on both sides (e.g. the inner loop of a doubly-wound nonzero region)
   bounds nothing and is dropped. This is what lets **evenodd inputs** — where a hole
   may run the same direction as its container — feed an engine whose reversal rules
   assume windings add. Sides are probed a loop-scaled step off one segment midpoint,
   which classifies the whole loop because a path's own subpaths are assumed
   mutually non-crossing (self-intersecting inputs are `simplify`'s job — item D).
2. **Cut** each path at all intersections with the other (`cutPath`). Afterwards no
   piece crosses the other boundary, so one midpoint classifies the whole piece.
3. **Classify** each piece at its midpoint by exact winding against the other path:
   `inside` / `outside`, or — when the midpoint lies within `EPS_ON = 1e-7` of the
   other boundary (nearest-point query) — a **coincident** (shared-edge) piece,
   split into `overlapSame` / `overlapOpp` by the tangent dot at the foot point.
4. **Keep/drop/reverse** per the table (difference = A − B; − marks drop):

   |            | union | intersect | difference | xor     |
   |------------|-------|-----------|------------|---------|
   | A outside  | keep  | −         | keep       | keep    |
   | A inside   | −     | keep      | −          | reverse |
   | A ovl same | keep  | keep      | −          | −       |
   | A ovl opp  | −     | −         | keep       | −       |
   | B outside  | keep  | −         | −          | keep    |
   | B inside   | −     | keep      | reverse    | reverse |
   | B overlap  | −     | −         | −          | −       |

   (B's overlap pieces always drop — A's copy represents the shared edge.)
5. **Rechain** kept pieces greedily by endpoint proximity (`EPS_LINK = 1e-6`) into
   closed subpaths; degenerate pieces (bbox diagonal ≤ `EPS_LINK`) and open remnants
   drop. At 4-valent crossing nodes the greedy pairing is arbitrary: any pairing
   encloses the same region under the nonzero rule, which is what the output
   declares.

Output contract: always `fillRule: 'nonzero'` with boundaries oriented so region
windings add (outers +1, holes −1 via the reversal rules).

Corpus rule: boolean golden cases assert **region observables** (containment,
subpath counts, coverage sums) — never the rechained boundary's segment order or
counts, which may legitimately differ between ports.

### Self-union: `simplify` (item D)

`simplify(path)` rewrites a self-intersecting path — crossing or coincident
subpaths, figure-eights, cubic double points, raw offset/stroke outlines — as a
crossing-free `nonzero` path over the same filled region (read under the input's
own rule). Same skeleton as the binary engine, with per-piece side classification
replacing the midpoint containment test:

1. **Self-cut** (`cutSelfPath`): every boundary segment split against every *other*
   boundary segment of the same path, plus its own double points
   (`segmentSelfIntersections` — only cubics can self-cross; found by splitting and
   cross-intersecting halves, recursing only into halves whose hodograph control
   vectors do *not* share an open half-plane, a cheap self-simplicity certificate).
2. **Classify by side**: a piece is a region boundary iff filledness flips across
   it — sampled at midpoint ± ε·normal against the input region (ε piece-scaled,
   floored well above `EPS_ON`). Kept pieces are oriented **fill-on-the-left**
   (= winding +1 under `windingAt`'s sign convention); pieces with equal filledness
   on both sides (interior seams, evenodd double covers, stroke overlap connectors)
   drop. Coincident piece groups — cutting aligns doubled edges 1:1 — are decided
   once through a single representative.
3. **Rechain** with the same sharpest-left-turn rule (a bowtie yields two lobes,
   not one figure-eight loop).

`booleanPath` runs a conservative probe (`pathSelfIntersects`: interior crossings,
coincident stretches, cubic double points, and non-adjacent endpoint contact — a
shared vertex may be a genuine crossing; false positives cost time, never
correctness) and self-unions only operands that need it; clean inputs keep the
cheap per-loop `normalize` path. Known limits: degenerate retracing cubics
(collinear back-and-forth within one segment) are not detected, and side sampling
inherits the engine-wide near-tangency margin assumptions.

## Spiro splines (Phase 8, F9)

Spiro (Raph Levien) represents a curve as knots joined by third-order polynomial
spirals — curvature k(s) = ks₀ + ks₁s + ks₂s²/2 + ks₃s³/6 over normalized
arclength. `src/spiro/` implements both directions. libspiro (GPLv3, the engine
behind FontForge) served as the **algorithm reference only** — this is an
independent implementation of the math from Levien's "From Spiral to Spline",
restructured for this library: Gauss–Legendre integration replaces the
machine-generated series; a dense cyclic Newton solve (mod-nmat row indexing)
replaces banded LU with cyclic triplication. The per-knot constraint bookkeeping
is kept semantically identical so knot behavior matches FontForge.

- **Knot types** (long names; FF letter codes also accepted): `corner` 'v' (no
  continuity), `g4` 'o' (θ, k, k′, k″ continuous — 4 crossing constraint rows),
  `g2` 'c' (θ, k — 2 rows), `left` '[' / `right` ']' (bracket an exactly straight
  stretch; θ and k cross into it, so curves enter lines at zero curvature),
  `anchor` 'a' + `handle` 'h' (the a→h chord is a phantom zero-parameter segment
  fixing the tangent direction at the anchor). Open contours get free ends
  (internally '{'/'}'); a trailing anchor+handle fixes the end tangent instead.
  Closed contours are auto-rotated to a start the solver accepts.
- **Solve:** unknowns are each segment's active ks (Σjinc of them); constraints
  are the per-knot continuity rows plus one-sided k′ = k″ = 0 pinning at loose
  ends of 4-parameter segments. Newton-iterate (numeric partials, ≤ 60 rounds)
  to update-norm < 1e-12; coordinates are pre-normalized to a ~±250 range for
  conditioning. Singular systems and non-convergence throw.
- **Emission:** a solved segment with bend ≤ 1e-8 becomes a line; bend below
  `bendTolerance` (default 1 rad) becomes one cubic (⅓-rule handles from the
  even/odd split of the curvature polynomial); otherwise split at the arclength
  midpoint (depth ≤ 5). Knots land on exact user coordinates.
- **Fitting** (`pathToSpiro`): seed knots at the path's own nodes — corners at
  tangent breaks, `g4` at smooth curve joins, `left`/`right` around straight
  stretches (collinear polyline nodes stay corners: exact, if knot-heavy) — then
  refine by greedy worst-point insertion: solve, measure boundary deviation,
  insert a `g4` knot at the worst sample of every span over `tolerance` (default
  bbox-diagonal × 1e-3), re-solve; ≤ 10 rounds / 200 knots, best-effort.
- **Tolerance contract (per brief §5):** conversions are approximate by design;
  round-trips are validated as *shape deviation within tolerance* (sampled
  nearest-point Hausdorff), never structural or byte equality. Corpus cases use
  containment probes away from the boundary and deviation-vs-zero observables.

## Nearest path → path (Phase 9, F7)

`nearestPathToPath` mirrors `nearestPointToPath`'s branch-and-bound: every segment pair
gets a bbox↔bbox lower bound, pairs are visited in ascending-bound order, and the walk
stops once the next bound cannot beat the best pair. Per-pair minima come from
`segmentDistance`, which prefers closed forms (line/line, concentric circular arcs) and
the F6 intersection contract (a crossing pair's minimum is not a stationary point of
`f = ‖A−B‖²`, so iteration alone would only approach it from one side), falling back to
flatten-seeded alternating projection plus a guarded Newton polish.

Distance is **boundary-to-boundary**, not region-to-region: two nested but disjoint
outlines report their gap. Containment is never consulted.

### The interval-witness rule

The brief requires a Witness to become a parameter *interval* when a positive-measure
set of pairs ties. Two things make that non-obvious in practice:

1. **A tie is not confined to the winning pair.** Branch-and-bound settles on the first
   pair to reach the minimum and strictly-better never displaces it, so a parallel
   stretch usually surfaces on a *different* pair than the winner (typically a corner
   pair reaching the same distance first). Interval detection therefore re-walks every
   pair whose lower bound could match the minimum, grows each into a run, drops runs
   subsumed by longer ones, and prefers the longest.
2. **Length, not flatness, is the discriminator.** Near a transversal minimum
   `d(t) ≈ dmin + c(t − t*)²`, so *any* finite tolerance admits a short run around an
   honest point minimum. A tie is therefore only reported as an interval once its run
   exceeds `minRunLength` (default `1e-3 ×` the bounding-box diagonal). The flip side is
   that an interval's endpoints sit at the tolerance boundary rather than exactly at the
   geometric corner — with a `1e-9` distance window that is ~`1e-4` of position slop,
   which is inherent to a quadratically-flat boundary rather than a bug.

Runs stay **per segment pair**, because a Witness addresses one segment: a tie that
continues across a junction comes back as consecutive entries from `nearestRuns`.
Cross-junction stitching lives in `matchedRuns`, where F11 actually needs it.

### Ribbon primitives (hoisted for F11)

`oppositePoint` casts a boundary location's inward normal (inward decided by the fill,
both directions tried on an open subpath) and reports the first re-hit. `matchedRuns`
walks a boundary by arc length, matches each sample to its opposite, and groups
consecutive samples that keep the same facing feature at the same distance — ending a
run exactly where a cap, a join, a taper, or a different stroke begins. Walking a path
against itself finds every ribbon twice, once from each side, so mirror sightings are
deduped.

## Area & fill-between (Phase 10, F8)

`pathArea` is exact, not sampled: Green's theorem turns the area integral into a
boundary walk, and `½∫(x y′ − y x′) dt` has a closed form for every segment type. Lines
and Béziers are polynomial integrals; for an elliptical arc, splitting `P = C + Q` makes
the integrand separate into the sector swept about the center (`½·rx·ry·Δθ` — the
rotation φ drops out, being a rigid motion) plus the triangle the center makes with the
chord. Subpaths close implicitly, matching `windingAt` and SVG fill semantics.

The signed convention does real work: a hole wound opposite its outer loop subtracts, so
for the consistently oriented output of the boolean engine the signed sum *is* the filled
area, with no fill-rule pass needed. (`pathArea` is deliberately not fill-rule aware —
same-direction overlap counts twice, exactly as the nonzero winding number does.)

**"Between" is two different questions**, and both are answered by the same entry point:

- **Open inputs** — the swept-ribbon reading: the two curves plus a link at each end.
  The link pairing (`'direct'` end-to-end vs `'crossed'` end-to-start) decides whether
  the loop is untwisted or a bow-tie, and `'auto'` picks the shorter total link, which is
  the untwisted loop in every non-pathological case. Curves that cross make the loop
  self-intersect, so the result goes through `simplify`: the lobes come back separately
  and correctly oriented instead of cancelling in the signed area.
- **Closed inputs** — the region covered by exactly one of the two, i.e. `xor`, which is
  the annulus for nested outlines.

Mixed open/closed input throws rather than guessing. Silently closing the open path would
invent a boundary the caller never drew, and there is no defensible default for "the
region between a curve and a disc".

## Corner treatments (Phase 11, F10)

Not in the original brief; added 2026-07-21. Four operators, two directions. Implemented
in H1–H8; what follows is the design as built, with the two places reality differed from
the plan called out.

### Forward: `fillet` / `chamfer`

A fillet of radius `r` at the junction of consecutive segments `A`, `B` is the circle of
radius `r` tangent to both, on the inside of the turn. Solve, in order:

1. **Seed** — offset both neighbors inward by `r` (`offsetSegment`, exact for line and
   circular arc, fitted cubics otherwise) and intersect the two chains
   (`intersectSegments`); take the hit nearest the corner as the trial center. *The
   planned separate closed form for line/line and line/arc turned out to be unnecessary:
   those offsets are exact and their intersections closed-form, so the seed alone already
   solves them exactly.*
2. **Polish** — 2×2 Newton on the exact tangency system
   `A(ta) + r·n_A(ta) − B(tb) − r·n_B(tb) = 0`, whose Jacobian columns are
   `A'(ta)·(1 − r·κ_A(ta))` and `−B'(tb)·(1 − r·κ_B(tb))` (Frenet, with the library's
   left-normal and signed-`curvatureAt` conventions). This is what makes the result
   *exactly* tangent rather than as-accurate-as-the-offset-approximation.
3. **Emit** — `subsegment(A, 0, ta)`, the arc `A(ta) → B(tb)` (`sweep: turn > 0`, matching
   `joinAtCorner` in `offset.js`; `largeArc` is always false because a gated corner turns
   by less than π), `subsegment(B, tb, 1)`.

A chamfer runs the same trim search but bridges with a line; it is parameterized by
setback distance (arc length, equal by default), by an explicit pair, or by the chord of
the equivalent fillet.

**Guards.** A corner treatment that silently clobbers geometry is worse than one that
declines, so every refusal has a name and is reported by `planFillets`:
`angle-too-shallow` / `angle-too-sharp` (the minimum corner angle — below it the "corner"
is discretization noise or a cusp), `radius-exceeds-feature` (the trim would consume more
arc length than a neighbor has), `radius-exceeds-curvature` (`r ≥ 1/|κ|` on a concave
neighbor, where the inward offset degenerates), `budget-shared` (both ends of one short
segment want it — clamped proportionally, or skipped), `no-solution`. A
`pathSelfIntersects` post-probe catches whatever the local guards miss.

### Reverse: `unfillet` / `unchamfer`

Detection ladder per interior segment `F` with neighbors `P`, `N`:

1. **Shape** — `F` is a circular arc (`rx ≈ ry`), or a quad/cubic that a least-squares
   circle fits within tolerance (how most exporters write fillets), or a straight bridge
   (chamfer case).
2. **Tangentialness** — tangent-continuous with `P` at `t=0` and `N` at `t=1`.
3. **Evenness** — the center is equidistant (`= r`) from both neighbors, with the
   tangency points *at* the joints. This is the "placed evenly between its two
   neighbors" criterion, in both center offset and tangency.
4. **Range gates** — radius within `[rmin, rmax]`; the reconstructed corner must turn by
   at least `minAngle` (a near-straight reconstruction means there was no corner).
5. **Degenerate-run rejection** — the crux. Runs of small arc slivers with slowly-varying
   radii and a joint polyline that fits a *single* much larger line or circle within
   tolerance are **linearization artifacts**, not design intent: rejected as
   `linearization-run`. `meta.origin` (see Value types) is consulted as a hint wherever we
   produced the path ourselves, but the geometric test stands alone and is what the tests
   exercise (they round-trip through SVG text first, stripping every tag).

   *One planned condition was wrong and was dropped: "short interleaved spans". In a
   linearize-then-fillet artifact the spans are the polygon's chords, far **longer** than
   the sliver radii — a 32-gon of radius 100 rounded at 1.5 has 19-long spans. Requiring
   short spans made the rejection never fire on the case it exists for. What actually
   separates design from discretization is the **sweep**: a rounded hexagon's vertices lie
   on a circle too, but a 60° arc is nobody's discretization noise.*

   A second finding, from the chamfer side: **a chamfer has no purely local signature.**
   Every edge of a chamfered square is an even bridge between two corners — including the
   original edges, which bridge the corners the chamfers created — and a near-regular
   octagon reads as a chamfered square and a crude circle simultaneously. The radius range
   separates them when the chamfer is small relative to what it cut; where it cannot, the
   detector reports both readings rather than picking one.

Removal extends `P` and `N` past their endpoints (`subsegment` with parameters outside
`[0,1]` — Bézier unsplit / arc theta extension), meets them with `intersectSegments`, and
requires the recovered corner to lie on the outside of the removed arc within a bounded
extension budget. Round-trip is exact for polygons: `unfillet(fillet(poly, r)) = poly`.

Note that a round stroke join *is* a fillet by this definition, so `unfillet` converts a
round-joined outline to a mitered one — correct, and a documented behaviour rather than
a bug.

The path-level operators add what a per-corner solver cannot know: selection (the radius
may be a function of the corner), the shared trim budget, and verification. The budget
handles two distinct failures with one mechanism — a corner too big to fit between its own
neighbours, and two corners that each fit but together want more of the segment between
them than exists — because under `overlap: 'clamp'` both are answered by asking for less
and re-solving. `'skip'` and `'error'` keep the distinction visible, reserving
`budget-shared` for genuine sum-overflow.

## Centerline recovery — "unstroke" (Phase 12, F11)

Absent from the original brief; added and built 2026-07-21. The inverse of `stroke`: given
a filled outline, recover the centerline path and the stroke width that produced it.

**Contract.** Width is **constant per stroke**; the caller supplies a `widthRange` that
brackets the search rather than the answer. Input may be arbitrary artwork, so the operator
segments it into filled regions and returns everything it could not explain as a `residual`
path with a named reason — recovering a plausible-looking centerline for a shape that was
never a stroke is the failure mode to avoid, so unexplained geometry is handed back rather
than guessed at. The report carries the detected cap and join styles, so re-stroking the
result reproduces the input.

**Why it comes last.** Every hard piece already existed by then: F7's opposite-point probe
(`oppositePoint`) is the matched-pair primitive; F10's `meetExtended` recovers the corner a
join was cut from; `simplify` gives region topology; `pathArea` gives erosion; and the
subdivide-and-fit cubic fitter was hoisted out of `offset.js` into `fitcurve.js` rather
than written a third time.

**Width estimation** (`strokeWidthOf`) runs two independent estimators and cross-checks
them, because a single one has no way to notice it was handed a non-stroke: a *pair
histogram* over `matchedRuns` (the mode the most boundary length agrees on) and an
*erosion* bisection (a ribbon's inward offset changes sign at `r = w/2`). Two corrections
came out of building it and are recorded in the module: the eroded *area* is not usable
(past half-width the offset inverts and `simplify` reports the flipped loop as positive, so
erosion appears to vanish and come back), while the **signed area of the raw offset** is
monotone through zero and needs no boolean pass at all; and erosion assumes a *ribbon-like*
region, so a square — which collapses in two directions — is refused by the bracket check.

`unstroke` uses that estimator only to *aim*. Its own walk re-measures the width as the
mode of what it saw, because the cross-check is deliberately strict (erosion's bias grows
with how wide a stroke is relative to its own shape) and recovery has a stronger test
available: explain the entire boundary, then re-stroke and compare.

**The walk.** Each region's boundary is sampled by arc length and each sample matched to
the point facing it across the interior. The walk is cut into **ribbons** wherever the
correspondence fails, and each break is a real feature: the separation changed (a taper),
consecutive cross-sections crossed (the pairing folded onto a different feature), the
facing point jumped a whole width, or the midpoint stopped advancing (the region is
collapsing around a point — which is why a disc, whose width estimate is perfectly good,
has no centerline to recover). Walking is *cyclic*: a ribbon straddling a loop's seam is
one ribbon, because where the seam falls is an artifact of whatever produced the path.

**Reconstruction** pairs boundary *segments*, not just sampled points, so the common cases
come out exact rather than fitted: two anti-parallel lines give their midline exactly, two
concentric circular arcs of radii `r ± w/2` give the arc of radius `r` exactly, and only
genuinely curved pairs are fitted. The fitter's tolerance is the *ribbon's own spread* when
that is coarser than the caller's: the two sides of a stroked curve are themselves fitted
offsets, so a fitter told to hit 1e-3 against sides that disagree by 1e-2 cannot converge —
it subdivides to its depth cap and returns slivers. (Measured: 35 s and a garbage answer,
versus 80 ms and a usable one.)

**Caps and joins** are read off the gap between two ribbons, and *which* gap it is follows
from where it leads: back to the same ribbon's other side closes the stroke (a cap), into a
different ribbon connects them (a join). A round cap is an arc of radius `w/2` whose centre
is the endpoint; a butt cap is the chord across the ribbon. A join is classified from the
*longer* of its two gaps, because a join's geometry is on the outside of the turn and the
inside is just where two ribbons meet — and the inside of a miter joint looks exactly like
a miter. The corner itself comes from `meetExtended` on the adjacent centerline pieces,
exactly as un-fillet recovers a trimmed corner.

**Two ambiguities are reported honestly rather than resolved silently:**

- *Square caps.* A square cap extends the ribbon by `w/2` of straight parallel sides and
  closes it with the same chord — which is precisely a butt cap on a centerline `w/2`
  longer. The two are **the same filled region**, so recovery reports the simpler reading
  and `caps: 'square'` asks for the other one (recovered by trimming `w/2` of arc length,
  since where a square cap *begins* is tangent-continuous and invisible in the geometry).
- *Miter past its limit.* `stroke` itself falls back to a bevel there, and the outline it
  leaves is a bevel in every respect. Reporting 'miter' would be inventing an intention the
  geometry does not carry.

**Verification.** Every recovered stroke is re-stroked and compared to the region it came
from; the deviation is reported and scaled into `confidence`, and a stroke that misses by
more than 2% of its width is *also* routed to `residual`. The comparison avoids a boolean
pass by asking the two directions differently: every point of the region's boundary must
lie on the raw re-stroked outline (trimming only removes pieces, so the trimmed boundary is
a subset of the raw one), and every point of the re-stroked outline must lie within the
region (the pieces trimming would have removed are exactly the ones inside it).

**Known limit.** A stroke that overlaps itself loses information at the merge: the outline
no longer has two matched sides there, and the ribbon links cannot be paired up. Reported
as `unrecoverable-overlap` and routed to the residual — not reconstructed by medial-axis
guesswork.

**Not built: variable-width recovery.** Dropped from planning (per user, 2026-07-21). There
is nothing to invert: `stroke` takes a single constant `width`, so a variable-width recovery
would answer a question the library cannot ask. A ribbon whose separation varies is already
handled honestly — its spread refuses it and it lands in `residual`. If variable-width
stroking is ever added, its inverse comes back with it.

## Affine transforms (Phase 13, F14)

`src/core/affine.js`. A 2×3 value type `{a,b,c,d,e,f}` in SVG `matrix()` order — the
convention `raster/edges.js` already used locally — so the linear part is the
column-major `L = [[a,c],[b,d]]` and `(e,f)` is the translation. Six flat numbers rather
than nested arrays: a plain struct in every target language.

`compose(outer, inner)` is the matrix product applying `inner` first, chosen so that a
child's effective transform reads exactly as it does walking down a tree:
`compose(parentTransform, childTransform)`.

### Arcs stay arcs

The image of an ellipse under an affine map is an ellipse, so `transformSegment` keeps
true types instead of degrading arcs to cubics — which the "true types are preserved"
invariant requires, and which F5 offset fidelity and F7's concentric-arc case depend on.

An ellipse is `C + M·(cosθ, sinθ)` with `M = R(φ)·diag(rx, ry)`; under linear part `L` it
becomes `L·C + (L·M)·(cosθ, sinθ)`. The image set depends on `L·M` only through
`(L·M)(L·M)ᵀ`, so a closed-form 2×2 symmetric eigendecomposition of that matrix yields
canonical `rx' ≥ ry'` and `φ'` directly — no SVD sign bookkeeping. The right-hand
orthogonal factor that step absorbs is a pure reparameterization of θ, which shifts or
reflects the parameter without changing how far it travels; hence `largeArc` is preserved
exactly, and `sweep` flips precisely when `det L < 0`.

Note the conditioning: an exact semicircle is the worst case for SVG's endpoint
parameterization, since `arcCenter` recovers the center through a square root that
vanishes when the chord equals the diameter. ~1e-16 of endpoint noise surfaces as ~1e-7 of
position. That is a property of the representation, not of the transform, and it bounds
what any round-trip through endpoint form can promise for `<circle>`/`<ellipse>` geometry.

### Classification, not "is it affine?"

Every SVG `transform` production is affine and so is every composition of them; nothing in
an SVG coordinate chain can be projective. So `isAffine` can only ever be a validity check
(finite entries). The question worth asking is *which kind*, and `classify` answers it from
the singular values σ₁ ≥ σ₂ of the linear part:

| condition | `kind` |
|---|---|
| linear part is the identity | `identity` / `translation` |
| σ₁ = σ₂ = 1 | `rigid` (isometry) |
| σ₁ = σ₂ | `similarity` — **shape-preserving** |
| σ₂ ≈ 0 | `degenerate` |
| otherwise | `affine`, with `anisotropy = σ₁/σ₂` |

`mirror` (negative determinant) is reported *independently* of `kind`, because a mirrored
map is still an isometry or a similarity. `invert` and `transformSegment` throw on a
singular map rather than propagating infinities or silently collapsing segment types.

Normals map by the **inverse transpose** (`applyNormal`), not by the linear part. Under
anisotropy the two differ, and pushing a normal through `applyVector` would tilt it off
the transformed surface.

### Amendment: `meta` under transform (2026-08-05, per user)

Transform is the one operation that must read `meta`, narrowing the "structurally a no-op"
rule above. Length-valued fields (`radius`, `d`, `distances`, `tolerance`, `width`,
`halfWidth`) are covariant and scale by σ under a similarity.

Under an anisotropic map they have **no correct scalar image at all**. Offsetting does not
commute with a non-uniform affine — a circular offset disc maps to an ellipse — so there
is no σ' for which `offset(T(P), σ')` equals `T(offset(P, σ))`. Emitting `√|det|` or σ₁
would produce a plausible number that a later `unfillet`/`unstroke` pass would trust and
be wrong about. So those fields are dropped, with `lengthsDropped` recording why.
`{meta:'keep'|'drop'}` overrides. Advisory-ness is preserved in the sense that still
matters: no *geometric* decision reads `meta`.

## Path-global arc length (Phase 13, F14)

`pathLength` / `pointAtLength` in `core/sample.js` extend the kernel's per-segment
`tAtLength` to a whole path: subpaths traverse in order and their lengths accumulate, so a
multi-subpath path is one continuous parameterization (`{subpath}` restricts,
`{normalized}` takes u ∈ [0,1]). Both honour the implicit-closing-chord contract, and
out-of-range `s` clamps rather than throwing, matching `tAtLength`. The returned record is
`samplePath`'s, so the two interchange downstream.

## Typed geometry attributes (Phase 13.6, F22)

`src/core/attributes.js`. Arbitrarily *named*, explicitly *typed* data attached to
geometry — Blender's attribute domains and USD primvars, in 2D. The type is not about
storage width. It is about **covariance**: how the value must behave when the geometry it
rides on is transformed. Declare that a number is a length and every operation knows what
to do with it, *including for attributes this library has never heard of* — which is
precisely what the hardcoded `LENGTH_META_KEYS` set it replaces could not do.

### Values are self-describing

An attribute is `{type, value, propagate}` stored inline in an `attrs` map on the object
it belongs to, rather than a bare value plus a registry saying what it means. Two reasons,
both about the port:

- A tagged union maps directly onto a Rust/C++ enum. A global registry does not — it
  becomes ambient mutable state in every target language.
- `transformSegment(seg, m)` needs no external context. A segment carries everything
  required to transform it correctly, keeping the value model closed under copying, which
  is the project's "always a copy" contract.

### The covariance table

| class | under a map | note |
|---|---|---|
| `invariant` | unchanged | ids, tags, colors, provenance |
| `length` | ×σ under a similarity; **dropped** otherwise | no scalar is correct under anisotropy |
| `area` | ×\|det\| under **any** invertible affine | needs no similarity — unlike a length |
| `angle` (subtended) | preserved by similarities; sign flips under a mirror | dropped under skew |
| `direction` (absolute) | angle of the mapped unit vector | never needs dropping |
| `point` | full affine | |
| `vector` | linear part | |
| `normal` | **inverse transpose** | |
| `side` | **flips under a mirror** | |

Two rows are easy to get wrong by hand and fall out for free once the type is declared.
An **area** is well defined under a skew even though a length is not (a skew preserves
area exactly). And a **side** flips under a reflection — without which a mirrored path
would offset inward where it used to offset outward.

Propagation through *structural* change (cutting, rechaining) is a separate axis from
covariance: `constant` (the default) or `drop`. Interpolating a value along a segment
needs per-endpoint storage, which needs the vertex domain — it arrives with change B
rather than being guessed at now.

### Domains

An attribute lives on whichever object holds its `attrs` map: `path`, `subpath`, or
`segment`. The `vertex` domain is deliberately absent — junctions have no object of their
own yet, and inventing a home here would prejudge the vertex-model work. Adding it is
additive.

### Resolving D-B: interior side

The open question was where to record which side of a path was the inside, so that
operations producing an open path from a closed one do not lose it. The original objection
to `meta` stands — it is documented as advisory and is stripped wholesale by the boolean
engine and `cutPath`, which is exactly where this must survive. But a typed attribute is
not `meta`, and it answers the objection outright rather than working around it.

So interior side is `{domain: 'subpath', type: 'side'}` under the conventional name
`interiorSide` (`src/core/area.js`), with three consequences worth stating:

- For a **closed** subpath it is *derived* from signed area, and the geometry outranks any
  stored tag — a stale attribute must never override what the winding actually says.
- For an **open** subpath it is genuinely unrecoverable, so it must be carried; that is
  the whole reason the attribute exists.
- It flips under a mirror **by construction**, because it is `side`-typed.

`offsetPath(path, d, {outward: true})` is the consumer: positive `d` grows the shape and
negative shrinks it, whichever way the boundary happens to run. Without it the raw
left-normal convention applies and the two orientations of the same square offset in
opposite directions — which is the ambiguity the attribute removes.

### `outAttrs` — stamping produced geometry

Every producer takes `{outAttrs}` and merges it **underneath** its own provenance, so the
operation's account of what happened always wins on a key collision. It covers geometry
the operation *creates or alters*, which is why offset tags at the subpath level (to catch
join arcs and miter tips) and corner treatments tag at the path level (to catch the
neighbours they trim back), rather than only tagging the obvious new segment.

### Migration (done)

All four producers — `linearizePath`, `offsetSegment`, `filletCorner`, `chamferCorner` —
now write typed `attrs`, and the one place the library reads its own provenance (the F10
un-fillet detector's hint) reads them back through `originOf`.

`meta` survives as the untyped, free-form channel, and its contract is now sharper:
**carried verbatim, never rescaled.** `LENGTH_META_KEYS` and `transformMeta` were deleted
rather than extended. That list could only guess right for the six key names it happened
to know and guessed silently wrong for every other producer — which is the concrete case
for typing, not an incidental cleanup. A caller who wants a value to track the geometry
declares its covariance; a caller who wants a scratch pad uses `meta`.

The boolean engine strips **both** channels, as it always stripped `meta`: a rechained
piece may come from either operand or from a stretch they share, so it has no single
origin. That is stronger than the `DROP` propagation rule, which governs only cutting.

## SVG document model (Phase 14, F15)

New tree `src/svg/`, and a deliberate breach of two founding constraints: it depends on
jsdom (per user, 2026-08-05) and therefore does **not** port to the C++/Rust targets.

### The quarantine

Reached only through the `@geo/paths/svg` **subpath export**, never from the package root.
`import '@geo/paths'` therefore never loads jsdom, so a consumer who only wants path
geometry pays nothing for a layer they are not using, and the dependency is opt-in at the
import site rather than at install time. Two smoke tests enforce it: `src/svg/` may import
only `core/`, `io/`, its own layer and the host; nothing outside `src/svg/` may import it —
**including `src/index.js`**.

The host is reached only through `svg/dom.js`, with `host-node.js` (jsdom) and
`host-browser.js` (native `DOMParser`) selected by the `#svg-host` subpath import under
the `browser`/`default` conditions. Parsing stays **synchronous**: a dynamic import would
have made every caller async, which nothing else in the library is. jsdom nodes *are* DOM
nodes, so the adapter is thin by design rather than a wrapper re-implementing the DOM;
what actually differs between hosts is only how a document is obtained, and how a parse
error surfaces (the browser reports `<parsererror>` instead of throwing, which
`host-browser.js` normalizes).

### Instancing is one-to-many

The structural point of `svg/tree.js`. `<use>` and `<symbol>` mean one element can appear
at many places under different effective transforms *and different computed styles*, so the
resolved output is a **flattened instance tree** — one node per instance, keyed by its
reference chain — not a map from elements to matrices, which could only ever record one of
them. Reference cycles are refused with the chain that caused them; a dangling reference
draws nothing, per spec.

`<use>` contributes an implicit `translate(x, y)`, and when it targets a `<symbol>` or
`<svg>` its `width`/`height` establish that instance's viewport. Nested `<svg>` and
instanced `<symbol>` each reset what a percentage length resolves against.

### The cascade is a declared subset

Presentation attributes at specificity 0, author rules by specificity then document order,
inline `style` above all rules, `!important` inverting the lot, and per-property
inheritance. Media queries, `@import`, pseudo-classes, pseudo-elements and sibling
combinators are **refused, not ignored** — a cascade that silently drops a rule it does not
understand produces geometry that is wrong in a way nobody can see, which is the worst
failure mode available to this layer.

Units that need font metrics (`em`/`ex`/`ch`/`rem`) throw naming the metric they want,
rather than inventing a 16px default and being wrong by an unknown factor.

### Coordinate spaces fall out of F14

Mapping between two elements under different parents needs no new machinery at all:
`between(a, b) = inverse(toViewBox(b)) ∘ toViewBox(a)`. That is the payoff for having built
real affines first. Typed length attributes ride the F22 covariance rules automatically, so
a stroke width survives a uniform viewport and is dropped under
`preserveAspectRatio="none"` — where no scalar is correct.

### What the corpus covers

The document layer does not port, but its **semantics** do: a C++ port would use a
different XML parser and must still resolve the same cascade, the same viewports and the
same paths. `tests/corpus/svgdoc.json` pins that down as SVG source in, serialized path
data (or a computed property, or an instance count) out — parser-independent by
construction.

## Vector emboss & specular shading (Phase 15, F16)

New module `src/shade/`, `core/`-only imports — portable, and part of the DSL translation.

### The identity

For a flat bevel rising at slope angle α from the base plane, the surface normal at a
boundary point is

```
N = (n · sin α,  cos α)
```

where `n` is the **2D outward normal** there. Derived rather than asserted (see
`lighting.js`): with `n = (1,0,0)` and tangent `t = (0,1,0)`, the in-face tangent walking
inward is `u = (−w, 0, h)/L`, and `t × u = (sin α, 0, cos α)`. It degenerates correctly at
both ends — α = 0 is a flat top with `N = ẑ`, α = 90° a vertical wall with `N = n` — and
both limits are pinned by tests.

The consequence is the whole design: **intensity depends on the boundary only through the
normal angle**. Iso-intensity contours are therefore not curves to be marched through a
field; they are the finitely many parameter values where the normal angle hits a level,
and `N·D` collapses to a single cosine, so `isoNormalAngles` solves them in closed form —
at most two per turn. Blinn-Phong specular is the same construction against
`H = normalize(L + V)` with `V = +z`.

### Three things the construction got wrong first, and why

**The band is a stroke, not an erosion.** The obvious `difference(P, offset(P, −w))` does
not work: an inward offset is *local* by design (F5 leaves self-intersection to F6), and
simplifying it keeps four spurious slivers per convex corner rather than the eroded core.
`P ∩ stroke(∂P, 2w)` sidesteps erosion entirely — exact (700 on a 40×40 square with w=5,
a circle to 3e-13), correct on shapes thinner than 2w where the band *is* the whole shape,
and needing no medial-axis reasoning.

**"Outward" is a question about the fill, not the winding.** A hole's own enclosed region
is the empty part, so away-from-material is *into* the hole — the opposite of what its
orientation says. `awayFromFillSign` probes `containsPoint`, which answers the question
actually being asked for outer loops and holes alike with no case analysis.

**Bands must be a partition, and two separate effects break that.** At a corner, a rung
perpendicular to one side hands the corner square to both neighbours, so end rungs follow
the **angle bisector**, which adjacent sectors agree on. And on narrow features — a star's
points — a sector deep enough to span the band reaches through to the far side of the same
boundary; regions are therefore made disjoint in order. Where runs genuinely compete the
earlier one wins: arbitrary, but a partition. `tilingError` is in the corpus for exactly
this reason, and it is what caught both bugs.

### Performance

The scan is sized by **segment count, not by a length tolerance**. Deriving it from
`FLATNESS` (1e-3) asked for forty thousand samples of a square and spent them all
re-running arc-length quadrature, at four seconds per emboss. Sampling resolves
*orientation*, exact boundaries come from bisection anyway, and the boundary walker
measures its segments once — together, 4000 ms → 20 ms.

Output is regions with intensity values, not pixels: they compose with the rest of the
library and serialize as SVG. A continuously shaded, rounded "pillow" emboss is a
different deliverable — it needs the distance field's gradient, which is raster work.

## Shape & glyph generators (Phase 16, F12)

`src/shapes/`, `core/`-only imports — portable, and part of the DSL translation.

The primitives are unremarkable except for two reuse decisions worth keeping:
`roundedPolygon` is `regularPolygon` + F10's `filletPath` rather than a second derivation
of the same tangency solve, and the spiral is emitted through F5's `fitCubicChain` against
a **deviation tolerance, never a fixed step count** — a spiral emitted as "64 segments" is
wrong at some scale.

### A variable stroke font, not a font

Scope per user (2026-07-21): upper and lower case, digits, punctuation and symbols, as
**centerline** paths meant to be stroked — and, since F11, un-strokable back to their
centerlines. Shaping, line breaking and hinting stay non-goals; this is placement.

What makes it worth building rather than embedding a static alphabet is that the glyphs are
**parametric constructions over a shared axis vector**. The load-bearing word is *shared*:
`roundingClosed` means the same thing to `o O D b d p q`, and `topProportion` puts the
waist of `3`, `5` and `8` where it puts `B`'s and `S`'s. That is what keeps figures and
letters looking like one alphabet, and it only holds because the glyphs are written in a
common vocabulary (`stem`, `bowl`, `shoulder`, `sSpine`, …) rather than drawn one at a
time.

Layering that makes it work: axes are pure data (clamped, complete, no unresolved reads);
a *frame* turns axes into one glyph's layout, so no glyph can privately disagree about
where the baseline is; slant is applied **once, at the end**, because a stroke that baked
it in could not be reused upright.

### The test that checks the actual claim

"An axis change propagates by construction" is a claim that can be false silently — a glyph
can *look* parametric while an axis is simply unwired. So the battery sweeps every axis a
glyph declares sensitivity to, between its extremes, and fails if the glyph does not move,
comparing a digest of **every control point** rather than a bounding box (`E`'s crossbar
sliding up and down changes neither the box nor the total length).

It found three real defects, all of which would have passed a visual check: `sSpine`
accepted a `sharpness` argument and never used it; `a`'s double-storey branch computed its
waist and discarded it; and `Z` was listed as sensitive to `terminalCut` when both its arms
are drawn with the cut suppressed. Two were code bugs and one was a wrong claim in the
table — and the table is the map for anyone changing an axis and wondering what should
move, so a wrong entry there matters as much as a wrong curve.

The rest of the battery is structural: every glyph a valid, finite Path with a positive
advance, inside its em box plus a stated slack, at **both extremes of every axis** — and
every glyph strokes into a well-formed outline, which is the end-to-end proof that the
centerlines are real letterforms rather than plausible-looking scribbles.

## Bounding volumes & shape search (Phase 17, F13)

`src/core/hull.js` + `src/core/fit.js` + `src/core/search.js`.

### The primitive that keeps it honest

`supportPoint(seg, direction)` — the exact extreme of a segment along a direction, closed
form per type. Hulling control points would bound the wrong shape (a cubic lies strictly
inside its control polygon, and an arc has no control polygon at all), so every volume here
is built from exact extremes over an adaptively refined direction sweep. Checked against a
20 000-sample oracle from 24 directions on every segment type.

### Exact where an algorithm exists, iterative where none does — and each says which

Welzl for the circle, rotating calipers for the rectangle and square. The ellipse, round
rect and trapezoid are iterative and report it. Three things testing the ellipse taught,
all recorded in the code:

- The convergence test has to be Khachiyan's **relative** one. An absolute criterion is
  scale-dependent and asks for accuracy the linear rate cannot deliver.
- The rate really is linear: at tolerances of 1e-5 and 1e-7 it returned a *bit-identical*
  ellipse and simply spun to the cap. It now detects that stall and reports `reason`
  rather than pretending or burning iterations.
- `tolerance` and `hullTolerance` had to be separated. One number conflated "how good is
  the input" with "how hard should the solver try", so asking for a better fit silently
  re-hulled the shape.

### Shape search: similarity, not affine

Similarity plus optional mirror, per user. That is not timidity — it is what makes the
tolerances mean anything: under a general affine, angles are not preserved, so an "angle
tolerance" is meaningless and a "length tolerance" means different things in different
directions.

Candidates come from *pairs* of corner correspondences, because two matched features fix
translation, rotation and scale **exactly** — a closed-form solve per pair rather than a
search over transform space. Corner turn angles are similarity invariants, so they gate
candidates before any geometry is built, which is what keeps the quadratic pair loop
affordable.

**Suppression is on the image, not the transform.** A square maps onto itself under four
rotations, so four genuinely different `{angle, tx, ty}` triples place identical geometry;
comparing transforms reports one find as four. Comparing where the template actually lands
— a symmetric Hausdorff distance between the mapped sample clouds — collapses those and
still separates two distinct placements that merely overlap.

### The performance lesson, twice

Both `searchShape` and `fitWithin` were first written against `pointAtLength`, which
re-measures the whole path on every call. Inside a verification loop that made a search
take **78 seconds**. Sampling each path once and querying a uniform grid over the target's
points took it to **22 milliseconds**. The trapezoid repeated the mistake in a different
shape — recomputing supporting lines inside the slope-pair loop instead of once per slope
— and went from 47 seconds to under one.

That is the same failure that cost F16 a 200× slowdown, and it is now three for three: the
rule is that anything called inside a candidate loop must not re-derive whole-path state.

## Path editing — nodes, locators, crop (Phase 19, F18)

`src/core/edit.js`.

### D-A resolved: nodes, not vertices (2026-08-06, per user)

Junctions are addressed by **node index** over the existing segment model, reusing the
order `nodeNormals` already defines, rather than introducing a first-class vertex type.
The vertex spike (branch `spike/vertex-model`) measured the alternative: the corpus is
model-independent, `resolveSegment` costs ~5 % on the tightest op, but **22 files walk
`sp.segments`**, so a vertex model is a *storage and editing* model rather than an
algorithmic one — and two of its three motivations had already been delivered by F21 and
`validatePath`. Deferred, not rejected; the spike branch and its findings remain.

The consequence is that a junction has nowhere of its own to store data, so attributes for
a junction ride on the segment that **starts** at it. `insertPointAt`'s `outAttrs` follows
that convention, which is what closes Phase 18's P2.

A test pins `pathNodes` against `nodeNormals`. That is deliberate: the whole value of node
addressing is that it reuses an order the library already commits to, and if the two ever
drift, the addressing quietly means something other than what every other consumer thinks.

### One resolver, many modes

Every addressing mode the user asked for — arc length, node index, fractional node index,
relative distance forward or backward, a direction chosen by what it heads *toward*, a
direction chosen relative to the interior, and a distance given as a proportion of the span
between two points — resolves through `resolveLocator` to one `{subpathIndex, segIndex, t,
s}`.

They all land **on the path**. An earlier draft split the direction-based forms into a
second, shape-*changing* function; the user corrected that, and the correction is the
better design: the direction only decides *which* on-path point, never whether the point is
on the path.

A fractional node index interpolates by **arc length**, not by segment parameter. On a
curve the two differ, and "half way between these two points" means half the distance.

### Crop

Walking by segment index, not by re-locating an arc length each step: at a segment boundary
a length lookup lands on the *previous* segment at t = 1 and makes no progress. `t` is also
not linear in arc length, so how much of a segment remains comes from `arcLengthTo`.

Where the walk finishes on the segment the end locator already resolved, its parameter is
used directly rather than re-derived — the round-trip through `arcLengthTo → tAtLength`
costs a Newton solve and about 2e-9 of drift, and skipping it makes `crop` agree with
`subsegment` **exactly** within a segment.

Opening a closed subpath carries `interiorSide` forward (D-B), because once a path is open
which side was inside is no longer recoverable from the geometry.

## Path cleanup (Phase 21, F20)

`src/core/clean.js`.

### One knob, lossless at both ends

`resolution` is a single axis rather than two switches because both of its extremes are
lossless: at 1 only provably redundant subdivision is removed (collinear runs, co-circular
runs — the exact inverse of subdivision), and at 0 the deviation budget is spent in full.
Between them it scales the budget: `effective = tolerance × (1 − resolution)`. At 1 that is
zero, which is *why* the top of the range is lossless by construction and not by a lucky
threshold.

### Two threshold mistakes worth remembering

**A corner threshold is not a numeric epsilon.** Refitting must never round off a designed
corner, so smooth runs are split at corners — and the first version used `EPS_ANGLE`
(1e-9). Flattening a cubic to 0.02 produces junctions turning by up to ~0.12 rad, so every
junction classified as a corner, every run was one segment long, and the refit silently did
nothing (44 segments in, 43 out). `CORNER_ANGLE` is 20°, which separates the two
populations.

**A collinearity test measures a deviation, not an angle.** The same angle is a different
geometric error at every length, and a caller's tolerance is a distance. The angle version
also produced a self-defeating cleanup: `cleanPath` welds first, which moves a point by up
to its tolerance, and that perturbation then made an exactly-collinear run non-collinear to
the angle test — so cleanup was blocked by its own rounding. `cleanPath` now passes its
tolerance through as `collinearTolerance`, because it knows how far it just moved things.

### What welding will not do

`mergeByDistance` welds adjacent nodes and, at wider scopes, subpath endpoints. It does not
weld two non-adjacent interior nodes that happen to be close. That would create a
self-touching subpath whose interior is ambiguous, and the operation that resolves such
contact correctly is F6's `simplify`. Producing it silently here would hand the caller
geometry that later operations disagree about.

## Path along a path (Phase 20, F19)

`src/warp/`.

### The pipeline is made of parts that already existed

    pattern -> flatten (F3) -> place copies in stroke space -> map (R1/R2) -> refit (F20)

Flattening first is what makes corner insertion possible at all: a corner contributes
*extra points* between two samples, so the thing being mapped has to be a point sequence,
not a control polygon. Mapping control points directly would be cheaper and wrong — the map
is nonlinear, so a cubic's image is not a cubic.

Refitting last is `adjustResolution` at `resolution: 0`, which is exactly what F20 built:
it collapses the flattening back into as few cubics as the tolerance allows **and**
preserves corners, so the fans inserted at spine corners survive the round trip instead of
being smoothed away. That is why this phase ran after F20 rather than before it.

### Corners: one sign test, two opposite treatments

With `θ` the signed turn at a corner and `v` the signed offset, the outer side is `v·θ < 0`
— the same test `offsetPath`'s `joinAtCorner` makes, for the same reason. The outer side
leaves a wedge that a join fills. The inner side genuinely folds over itself, and the honest
response is to let it and resolve the fold with a boolean union, because there is no set of
points that both stays on the offset and does not overlap.

Past the local radius of curvature even that stops being meaningful: the inner offset has
passed through the centre of curvature and turned inside out. `injectivity` reports it
rather than pretending, and the demo surfaces the warning.

### Three bugs that only geometry tests could find

**The frame at a junction had no "leaving" side.** `locate` claimed `side: +1` gave the
frame leaving a junction, but the walk always landed on the arriving segment at `t = 1`, so
the request silently returned the arriving frame. A pattern copy starting exactly on a
corner was therefore built half from each frame — a self-crossing ring whose area came out
at 12 instead of 60. Nothing about the output *looked* malformed; only checking a copy's
area against its known value caught it.

**The fan was emitted in build order regardless of travel direction.** A closed pattern's
return edge crosses the corner in *decreasing* `u`, so emitting the fan as built teleported
to its far end and swept backwards. Which frame to take at a junction, and which way to run
the fan, both follow the direction of travel — not the index in the point list.

**The fan stepped at a fixed angle.** A chord subtending `θ` at radius `r` sits
`r(1 − cos(θ/2))` inside the arc, so the angle a given sagitta allows shrinks as the radius
grows. A fixed step is needlessly fine on a shallow fan and visibly faceted on a deep one;
the step now comes from the tolerance, and the error falls with it.

### Clipping happens in stroke space, not in the plane

`u ≥ 0` and `u ≤ length` are **half-planes in stroke space**. That is the whole reason
`endpoints: 'clip'` clips there: a closed pattern can be clipped exactly by
Sutherland–Hodgman and stays closed, where clipping the bent image would need a boolean
against a curved band.

### Markers are rigid, and that is the point

`applyMarkers` shares nothing with stroke space. A marker is translated, scaled and rotated
and never distorted, so an arrowhead stays an arrowhead on a tight curve where a bent copy
would be visibly sheared. Orientation reuses `nodeNormals`' bisector — including its cusp
fallback — so a marker and the normal at the same node never disagree about which way the
path was going.

## Where the interior side is deliberately not recorded (Phase 18, P3)

`interiorSide` (D-B) exists so that "outward" keeps meaning the same thing after an
operation destroys closure. A closed subpath never stores it — the geometry is the ground
truth and `interiorSideOf` derives it from signed area, so a stale tag can never override
a shape that has since been reoriented.

Three operations that might have been expected to set it do not, for three different
reasons:

- **`cutPath`** preserves closure (`closed: sp.closed`), so it never destroys the thing the
  tag exists to survive. The side stays derivable.
- **`fillBetween`** produces closed regions, so the same applies.
- **`unstroke`'s centerlines** are the interesting case: a centerline runs through the
  *middle* of the filled band, so the fill lies on both sides of it. There is no interior
  side to record, and inventing one would make `offsetPath {outward}` confidently pick a
  direction that means nothing. An absent tag reads as "unknown", which is the truth, and
  `outwardSign` already falls back to the raw left-normal convention when it sees one.

## Status

- **Phase 0 (done):** scaffold, `Vec2`, tolerance policy, root solvers, segment/path
  constructors, public surface + layering smoke test.
- **Phase 1 (done):** SVG parse/serialize (`src/io/svg.js`).
- **Phase 2 (done):** the per-segment geometry kernel — eval/derivative/tangent/normal,
  exact bbox, split, arc length, adaptive flatten, nearest-point, and transversal
  intersect.
- **Phase 3 (done):** exact winding number/containment + the supersample rasterizer,
  `fitTransform`, and ASCII/PGM debug dumps.
- **Phase 4 (done):** F2 `nearestPointToPath` (bbox-pruned, corner-aware side) and F3
  `samplePath`/`nodeNormals` + `tAtLength` inverse arc length.
- **Phase 5 (done):** analytic (reference, now the default mode) and hybrid
  rasterization, cross-validated against supersampling.
- **Phase 6 (done):** F5 offset (`offsetSegment`/`offsetSubpath`/`offsetPath`) and
  `stroke`-to-path, plus kernel curvature/reversal utilities.
- **Phase 7 (done, incl. stretch):** F6 full intersection contract
  (`intersectSegments`), `cutPath`, the boolean engine
  (`booleanPath`/`union`/`intersection`/`difference`/`xor`) with degeneracy suite
  (shared/partial edges, corner and tangential contact, identical, nested), and
  `simplify` self-union (self-cut + side classification + coincident dedup) with
  auto-simplifying booleans behind the `pathSelfIntersects` probe; corpus
  `boolean.json`. 284 tests passing.
- **Phase 8 (done):** F9 spiro ↔ SVG (moved ahead of F7/F8 per user) —
  `spiroToPath` (solver + emission, all FF knot types) and `pathToSpiro`
  (deviation-driven fitting), tolerance-contract tests. 318 tests passing.
- **Examples (done):** interactive demo gallery under `examples/` (X1–X7).
- **Phase 9 (done):** F7 nearest path → path — `segmentDistance`, `nearestPathToPath`
  with interval witnesses, `nearestRuns`, and the `oppositePoint`/`matchedRuns` ribbon
  primitives hoisted for F11. 363 tests passing.
- **Phase 10 (done):** F8 — exact `pathArea` (Green's theorem, hoisted for F11's erosion
  width estimator) plus `fillBetween`/`areaBetween` over both readings of "between".
  396 tests passing.
- **Phase 11 (done, H1–H8):** F10 corner treatments — `subsegment` over arbitrary ranges
  and the advisory `meta` convention, `pathCorners`, `filletCorner`/`chamferCorner`,
  `filletPath`/`chamferPath` with the shared budget and self-intersection verification,
  and the un-fillet detection ladder with degenerate-run rejection. 484 tests passing.
  Remaining: H9, the `examples/corners.html` demo.
- **Phase 12 (done):** F11 centerline recovery — `unstroke` and its supporting ribbon
  walk, cap/join recovery and re-stroke verification. 551 tests passing.
- **Phase 13 (done, M1–M4):** F14 affine transforms — `core/affine.js` (the 2×3 type,
  composition, inversion, the inverse-transpose normal map, exact arc transform, and
  singular-value classification) plus `pathLength`/`pointAtLength`. Hoisted out of F13's
  L7 because F15 and F16 both stand on it. 585 tests passing.
- **Next:** F15 SVG document model (Phase 14), then F16 emboss/shading (Phase 15), then
  the previously planned F12 (Phase 16) and F13 (Phase 17). Phases 13–15 were added
  2026-08-05 per user and are absent from the original brief. Phase numbers track
  execution order; feature IDs do not move.
