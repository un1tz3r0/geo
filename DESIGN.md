# DESIGN — @geo/paths

The living design record: data model, numeric policy, and the architectural decisions
behind the library. See `prompts/js-path-kernel.md` for the full brief and
`prompts/HANDOFF.md` for the locked decisions this implements.

## Purpose & dual role

This is a zero-dependency JavaScript (ES6) 2D path-geometry library. It is both a usable
toolkit and the **reference implementation** for a larger multi-language effort: its
algorithms will later be re-expressed in a DSL and transpiled to C++, Python, Rust, etc.
Every design choice serves that dual role — the code must be correct *and* translatable.

## Architecture: three layers

```
src/core/   — the kernel: pure math on primitives. No I/O, no strings, no rendering.
src/io/     — parsing/serialization (strings ↔ values): SVG now, spiro later.
src/raster/ — values → pixel coverage (later phases).
```

**Rule (enforced by a smoke test):** the kernel imports nothing from `io/` or `raster/`.
`src/index.js` is the one place that composes the layers for consumers.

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

### Optional `meta` — advisory provenance (decided 2026-07-21, used from Phase 11)

A segment may carry an **optional** `meta` object recording where it came from, e.g.
`{ origin: 'flatten' | 'offset-fit' | 'fillet' | 'chamfer', … }` plus op-specific fields
(a fillet arc records its `radius` and the corner it replaced). Rules:

- **Structurally a no-op.** No geometric operation may read `meta` to decide geometry.
  Nothing breaks if it is absent — and it is absent on anything parsed from SVG.
- **Advisory only.** The one consumer is the un-fillet detector (F10), which uses it as
  a *hint* (fast-accept a segment we generated, fast-reject a linearization artifact).
  Detection must still reach the same answer geometrically on tag-free input; the hint
  changes speed and confidence, never correctness.
- **Propagation:** `splitAt` / `subsegment` / `reverseSegment` carry it through (the
  pieces of a fillet arc are still fillet arcs). Producers of *new* geometry set it:
  `linearizePath` → `'flatten'`, `offsetSegment`'s fitted cubic chains → `'offset-fit'`,
  the F10 operators → `'fillet'` / `'chamfer'`.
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

## Boundary contract: the implicit closing chord

SVG's `Z` closes a subpath with a straight line but the parser stores only
`closed: true` — the chord is not materialized as a segment. Operations that walk the
*boundary geometry* of a closed subpath (arc-length sampling, node normals,
nearest-point) therefore append the implicit chord via `closingChord(sp)`
(`src/core/path.js`), reporting hits on it with `segIndex = segments.length`.
Fill-oriented operations (winding, rasterization) implicitly close *every* subpath —
open ones included — per SVG fill semantics.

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

## Centerline recovery — "unstroke" (Phase 12, F11) — planned

Also absent from the original brief; added 2026-07-21. The inverse of `stroke`: given a
filled outline, recover the centerline path and the stroke width that produced it.

**Contract.** Width is **constant per stroke**; the caller supplies a `widthRange` that
brackets the search rather than the answer. Input may be arbitrary artwork, so the
operator segments it into stroke-like regions and returns everything it could not explain
as a `residual` path — recovering a plausible-looking centerline for a shape that was
never a stroke is the failure mode to avoid, so unexplained geometry is handed back
rather than guessed at. The report carries the detected cap and join styles, so
re-stroking the result reproduces the input.

**Why it comes last.** Every hard piece already exists by then:

- The matched-pair primitive — "these two boundary stretches run equidistant and
  anti-parallel" — is F7's sub-feature *interval* witness (brief §5), hoisted into a
  reusable export.
- A stroke's round joins **are** fillets of radius `w/2`, so F10's `unfilletPath` removes
  them, and F10's extend-and-meet recovers a miter or bevel join's centerline corner.
- Inward `offsetPath` + `simplify` give the erosion used to estimate width.

**Width estimation** runs two independent estimators and cross-checks them, because a
single one has no way to notice it was handed a non-stroke:

1. *Pair histogram* — sample the boundary by arc length, match each sample to its
   opposite, and take the sharp mode of the distance distribution. A real stroke has one;
   a blob has none.
2. *Erosion* — for a constant-width stroke, `area(erode(r))` is linear in `r` and reaches
   zero at `r = w/2`, so fit the line and extrapolate. Robust to noise, and it needs an
   exact `pathArea` (Green's theorem), which the kernel wants anyway.

Disagreement between the two lowers `confidence` or rejects the region outright.

**Reconstruction** pairs boundary *segments*, not just sampled points, so the common
cases come out exact rather than fitted: two parallel lines at distance `w` give the
midline exactly; two concentric circular arcs of radii `r ± w/2` give the arc of radius
`r` exactly. Only genuinely curved pairs fall back to fitting a cubic chain to the
sampled midpoints — reusing the subdivide-and-fit helper from `offset.js` rather than
introducing a third fitter.

**Known limit.** A stroke that overlaps itself loses information at the merge: the
outline no longer has two matched sides there. That is reported as
`unrecoverable-overlap` and routed to the residual — not reconstructed by
medial-axis guesswork.

## Shape & glyph generators (Phase 13, F12) — planned

New tree `src/shapes/`, pure constructions returning Paths. Polygons, stars, spirals,
crosses, arrows, braces and dimension marks are unremarkable; the glyphs are not.

**A variable stroke font, not a font.** Scope per user (2026-07-21): upper and lower case,
digits, punctuation and symbols, as *centerline* paths meant to be stroked (and, since
F11, un-strokable back to their centerlines). Shaping, line breaking and hinting stay
non-goals per brief §1 — this is placement, not typography.

What makes it worth building rather than embedding a static alphabet is that the glyphs
are **parametric constructions over a shared axis vector**, not fixed outlines. The axes
fall into three groups:

- *Metrics* — em/ex/cap height, ascender, descender, width (ratios against a unit
  advance, so "height relative to width" is the native form), slant (90° = upright),
  proportional vs monospace advance, tracking.
- *Shared feature axes* — each applies to every glyph that has the feature, which is the
  whole point: `topProportion`/`bottomProportion` (where the waist sits: B E R S X 3 8),
  `innerProportion` (counter vs outer), `roundingClosed` (o O D b d p q),
  `roundingOpen` (C c e G J U S), `cornerSharpness` (P's top-left, D's left corners),
  `terminalCut`, `serif` + `serifSize`, `overshoot`.
- *Misc axes* — `misc1..misc3`, wired per glyph and documented per glyph, for the
  character-specific variation no shared axis covers (single- vs double-storey `a`/`g`).

The design consequence: glyphs are written in a small vocabulary of parametric strokes
(`stem`, `bowl`, `arm`, `crossbar`, `shoulder`, `diagonal`, `terminal`, `tail`, `dot`),
so moving an axis propagates by construction instead of by hand-editing sixty glyphs.

## Bounding volumes & shape search (Phase 14, F13) — planned

New `src/core/fit.js` + `src/core/hull.js`.

**Exact where a known algorithm exists** (per user): convex hull, minimum enclosing circle
(Welzl), minimum-area and minimum-perimeter rotated rectangle (rotating calipers — the
optimum is always flush with a hull edge), minimum enclosing square. Iterative to a
documented tolerance where no exact method exists: minimum enclosing ellipse (Khachiyan),
round-rect, trapezoid, and arbitrary shape-in-shape fitting.

The primitive that keeps this honest on curved input is `supportPoint(seg, direction)` —
the exact extreme point of a segment along a direction, in closed form per type. Hulling
control points would bound the wrong shape; hulling exact extremes over a refined
direction sweep bounds the real one.

**Shape search** finds instances of a template inside a target under **similarity plus
optional mirror** — translation, rotation, uniform scale. That choice keeps the angle and
length tolerances meaningful (affine would not preserve angles, so an "angle tolerance"
would mean nothing). Candidate transforms come from *pairs* of feature correspondences
(two matched features fix translation, rotation and scale exactly), are verified by
sampled two-way deviation and boolean overlap fraction, and are then non-maximum
suppressed.

Long searches are bounded by `{maxResults, maxWork, onProgress(p) → boolean}` and report
`truncated` saying which limit stopped them, returning partial results. The function stays
**pure and synchronous**: no promises, no generators, nothing that fails to port to the
other target languages. Concurrency is the caller's business, and the progress callback is
the hook for it.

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
- **Next:** F11 centerline recovery (Phase 12 — "unstroke"), added 2026-07-21 and absent
  from the original brief; see the section above. F7 and F10 carry its hoisted
  requirements (interval witness, `subsegment`/`meetExtended`, fixed-radius unfillet).
