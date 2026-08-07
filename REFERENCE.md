# API Reference — @geo/paths

All exports come from the package root (`import { … } from '@geo/paths'`). Values are
immutable by convention; functions never mutate their arguments. Curve parameter `t ∈ [0,1]`.

## Vectors

- `vec2(x, y) → {x, y}` — constructor.
- `Vec2` namespace: `add, sub, scale, neg, dot, cross, len, len2, normalize, perp, lerp,
  rotate, angle, dist, dist2, eq`.

## Tolerance

- `EPS`, `EPS_COINCIDENT`, `EPS_PARAM`, `EPS_ANGLE`, `FLATNESS`, `FLATNESS_RASTER` — the
  numeric policy.
- `eq(a, b, eps?)`, `isZero(x, eps?)`, `clamp01(t)`, `signum(x, eps?)`.

## Polynomial roots

- `linearRoots(a, b)`, `quadraticRoots(a, b, c)`, `cubicRoots(a, b, c, d)` — real roots,
  coefficients in descending degree.

## Segments

Constructors (arcs are kept as true arcs, never flattened):

- `line(p0, p1)`
- `quad(p0, p1, p2)`
- `cubic(p0, p1, p2, p3)`
- `arc(p0, p1, rx, ry, xAxisRotation, largeArc, sweep)` — SVG endpoint form; `xAxisRotation`
  in **radians**; `largeArc`/`sweep` booleans.
- `startPoint(seg)`, `endPoint(seg)`.
- `LINE`, `QUAD`, `CUBIC`, `ARC` — the `type` discriminant values.

### Kernel (per segment)

- `pointAt(seg, t) → Vec2`
- `derivativeAt(seg, t) → Vec2`
- `tangentAt(seg, t) → Vec2` — unit; zero vector at a cusp.
- `normalAt(seg, t) → Vec2` — unit **left** normal (tangent rotated +90°).
- `boundingBox(seg) → {minX, minY, maxX, maxY}` — exact.
- `splitAt(seg, t) → [segA, segB]` — same-type halves.
- `arcLength(seg) → number`, `arcLengthTo(seg, t) → number`.
- `flatten(seg, tol?) → Vec2[]`, `flattenParam(seg, tol?) → {t, point}[]` — adaptive.
- `nearestPoint(seg, q) → {t, point, dist}`.
- `tAtLength(seg, s) → t` — inverse arc length (Newton + bisection bracket), clamped.
- `intersect(a, b) → {tA, tB, point}[]` — **transversal** crossings only. Degenerate cases
  (coincident/overlapping, tangency, endpoint-on-curve) are deferred to the boolean engine
  (F6) and may return fewer points.
- `arcCenter(seg) → {cx, cy, rx, ry, phi, theta1, dtheta}` — endpoint→center parameterization.
- `derivative2At(seg, t) → Vec2` — second derivative (acceleration).
- `curvatureAt(seg, t) → number` — signed curvature `cross(C′, C″)/‖C′‖³`; positive when
  bending toward the left normal; `0` at a degenerate point (`‖C′‖ ≈ 0`).
- `reverseSegment(seg) → seg` — same geometry traversed backwards (`t ↦ 1−t`);
  arcs swap endpoints and flip `sweep`.

### Arbitrary-range extraction & provenance (F10 groundwork)

- `subsegment(seg, t0, t1) → segment` — the piece between two parameters, **including
  parameters outside `[0,1]`**, where the result is the segment's exact extrapolation
  (Bézier blossom; an arc simply sweeps a longer angle). `t0 > t1` reverses. Extending an
  arc to a sweep of 2π or more throws `RangeError` — SVG's endpoint parameterization
  cannot express it.
- `withMeta(seg, meta) → segment` / `metaOf(seg) → meta | undefined` — the optional,
  **untyped** provenance channel. No geometric operation reads it to decide geometry.
  `splitAt`, `subsegment` and `reverseSegment` carry it through; `cutPath` keeps it
  (splitting is the same geometry); the boolean engine strips it; SVG I/O has nowhere to
  put it; a transform carries it **verbatim, never rescaled**. The library's own producers
  write typed `attrs` instead — see "Typed geometry attributes (F22)".
- `linearizePath(path, tolerance?, {outAttrs}?) → Path` — every segment replaced by a
  polyline carrying `origin:'flatten'` plus `of` and a typed `tolerance` length.
  `offsetSegment`'s *fitted* chains carry `origin:'offset-fit'`; its exact line and
  circular-arc offsets are deliberately unmarked, which is how the F10 detectors tell an
  approximation from designed geometry.

## Corners (F10)

- `pathCorners(path, opts?) → [{subpathIndex, inIndex, outIndex, point, tangentIn,
  tangentOut, normal, turn, interiorAngle, convex, smooth, cusp}]` — every junction
  between two consecutive segments, the seam and the closing segment included; the free
  ends of an open subpath are not corners. `inIndex`/`outIndex` index `subpath.segments`. `turn` is the signed angle from the incoming to the
  outgoing tangent in (−π, π] (positive = left, 0 = tangent-continuous, ±π = cusp);
  `interiorAngle` = π − |turn| is the included angle a minimum-angle gate wants.
  `convex` is relative to the subpath's own orientation (so it does not flip when the
  same shape is drawn backwards), and is `null` for open subpaths. `opts.smoothTolerance`
  (radians, default `EPS_TANGENT`) sets the `smooth`/`cusp` flags.

### Fillet & chamfer

- `filletCorner(a, b, radius, opts?) → {ok:true, a, b, arc, ta, tb, center, radius, turn,
  interiorAngle, setbackA, setbackB} | {ok:false, reason}` — the tangent arc of `radius`
  on the inside of the corner where `a` ends and `b` begins, with both neighbours
  trimmed. The centre is seeded where the two inward offsets meet (exact for line and
  circular-arc neighbours, since those offsets and their intersections are closed-form)
  and then polished by Newton on the exact tangency system, so tangency is
  machine-precise even when the seed came from a fitted offset. `opts.minAngle`
  (default `DEFAULT_MIN_ANGLE` = 5°), `opts.tolerance` (offset-fit tolerance of the seed).
- `chamferCorner(a, b, spec, opts?)` — same trim, straight bridge. `spec` is
  `{distance}` (equal arc-length setback), `{distances:[dA,dB]}`, or `{radius}` (cut
  where the equivalent fillet would have).
- `filletPath(path, opts?) → Path` / `chamferPath(path, opts?) → Path` — apply to every
  selected corner. `radius` (or `chamfer`/`distance`) may be a function of the corner
  returning `null` to skip it; `select` filters corners first. `overlap` resolves two
  corners competing for one segment: `'clamp'` (default — shrink and re-solve, which
  also rescues a treatment too big to fit at all), `'skip'`, `'error'`. `verify`
  (`'auto'` default / `'always'` / `'never'`) probes the result for self-intersection the
  input did not have, dropping the greediest corners until it is clean.
- `planFillets(path, opts?)` / `planChamfers(path, opts?) → [plan]` — the same decision
  per corner without applying it: `ok: true` with the solved trim (plus `clamped`/`shrunk`
  when the budget resized it), or `ok: false` with a named `reason` — `'not-selected'`,
  `'tangent-continuous'`, `'angle-too-shallow'`, `'angle-too-sharp'`,
  `'radius-exceeds-feature'`, `'setback-exceeds-feature'`, `'radius-exceeds-curvature'`,
  `'budget-shared'`, `'verify-self-intersection'`, `'no-solution'`, `'bad-radius'`,
  `'bad-spec'`, `'not-adjacent'`, `'degenerate-neighbour'`.

### Un-fillet & un-chamfer

Detection is a ladder — shape → tangentialness → evenness → range gates → run rejection —
and every candidate comes back with the gate that stopped it, so `findFillets` doubles as
the diagnostic view.

- `circleOf(seg, tolerance?) → {center, radius, deviation, exact} | null` — is this a
  circular arc, exactly (a true arc with equal radii) or within tolerance (a quad/cubic
  fitted and *validated* against its samples)?
- `findFillets(path, opts?) → [candidate]` — every interior boundary segment that could be
  a fillet or chamfer. Options: `radiusRange`, `tangentTolerance`, `minCornerAngle`,
  `evennessTolerance`, `fitTolerance`, `kinds`, plus the run-rejection knobs below
  (`runRejection: false` returns raw local verdicts). Refusal reasons: `'tangent-break'`,
  `'uneven'`, `'tangency-off-joint'`, `'radius-out-of-range'`, `'corner-too-shallow'`,
  `'not-a-bridge'`, `'no-corner'`, `'not-a-treatment'`, `'linearization-run'`, `'sliver'`.
- `rejectDegenerateRuns(path, candidates, opts?) → [candidate]` — the run analysis:
  rejects a run of ≥ `runLength` (3) adjacent candidates whose radii vary by less than
  `radiusRatio` (3), whose sweeps are under `sliverAngle` (15°), and whose joints fit one
  line or circle within `runFitTolerance` (2% of the run's extent). `maxGapSegments` (1)
  controls grouping; `minRadius` rejects slivers outright.
- `unfilletPath(path, opts?)` / `unchamferPath(path, opts?)` / `uncornerPath(path, opts?)`
  `→ Path`, and `removeTreatments(path, opts?) → {path, removed, candidates}` for the
  full report. Neighbours are extended with `meetExtended` and the treatment dropped.
- `meetExtended(a, b, opts?) → {point, ta, tb} | null` — extend `a` forward and `b`
  backward until they cross, in the originals' parameter space (`ta > 1`, `tb < 0`).
  Only a crossing *in front of* both counts. `opts.extendFactor` (default 4).

**Two documented properties.** A round stroke join *is* a fillet of radius `w/2`, so
un-filleting a stroke outline converts it to a mitered one. And a chamfer has no purely
local signature — every edge of a chamfered square is an even bridge between two corners,
including the original edges — so `radiusRange` is what says which bridges are chamfers.

## Paths

- `subpath(segments, {closed?}) → {segments, closed}` — **a closed subpath's segments
  form the whole loop** (F21): its last segment ends where its first begins. There is no
  implicit closing chord, so a loop may be closed by a curve, and the closing segment
  carries `meta` like any other. `Z` materializes that segment at parse time.
- `path(subpaths, {fillRule?}) → {subpaths, fillRule}` — `fillRule ∈ {NONZERO, EVENODD}`.
- `subpathStart(sp)`, `subpathEnd(sp)` — equal for a well-formed closed subpath.
- `pathBoundingBox(path) → {minX, minY, maxX, maxY} | null` — exact union of segment
  boxes; `null` for an empty path.
- `validatePath(path) → string[]` — structural problems, empty when well formed: a closed
  subpath whose loop does not close, or consecutive segments that do not meet. A
  reporting function, not a constructor check — construction stays allocation-cheap and
  well-formedness stays a documented contract, as with immutability.
- `reverseSubpath(sp) → Subpath` — segment order and each segment reversed; `closed`
  preserved (no special case for the closing segment, since it is in the list).

Fill-oriented operations (winding, area, rasterization) implicitly close *every* subpath,
open ones included, per SVG fill semantics. That is a separate rule from closure and is
unaffected by F21.

## Nearest point / sampling (F2, F3)

- `nearestPointToPath(q, path) → {point, dist, subpathIndex, segIndex, t, side} | null`
  — branch-and-bound over per-segment `nearestPoint` with exact-bbox lower-bound
  pruning. `side` is the sign of `(q − point)·normal` (+1 = left of travel direction,
  0 = on the curve within `EPS_COINCIDENT`); at segment junctions the side uses the
  corner's angle-bisector pseudo-normal. `null` for a path with no segments.
- `samplePath(path, {count} | {spacing}) → [{subpathIndex, segIndex, t, s, point,
  tangent, normal}]` — equal arc-length sampling per subpath (`count ≥ 2`: open
  subpaths include both endpoints, closed subpaths skip the duplicate seam; `spacing >
  0`: multiples of the spacing plus the open endpoint). Tangent/normal are unit.
- `nodeNormals(path) → [{subpathIndex, nodeIndex, point, normal, tangentIn,
  tangentOut}]` — per segment junction; `normal` is the unit angle-bisector (miter)
  direction `normalize(perp(tIn) + perp(tOut))`, falling back to `perp(tIn)` at a 180°
  cusp; open endpoints repeat their single tangent.

- `pathLength(path, {subpath?}) → number` — total boundary arc length, summed over
  subpaths, each including its implicit closing chord when closed.
- `pointAtLength(path, s, {subpath?, normalized?}) → {subpathIndex, segIndex, t, s,
  point, tangent, normal} | null` — the point a given arc length along the path.
  Subpaths traverse in order and their lengths accumulate, so a multi-subpath path is one
  continuous parameterization; `subpath` restricts to one, `normalized` takes `s` as a
  fraction u ∈ [0, 1] of whichever total applies. Out-of-range `s` clamps (matching
  `tAtLength`); `null` when there is nothing to walk. Same record shape as `samplePath`.

## Typed geometry attributes (F22)

Named, typed data on a `path`, `subpath`, or `segment` — whichever object holds the
`attrs` map. The type is the **covariance class**: how the value behaves under a
transform. Constructors are namespaced (`Attr.length(4)`) because `length`, `point`,
`normal` and `area` would collide at the top level.

- `attr(type, value, {propagate?}) → {type, value, propagate}` — validates the type, the
  value's shape, and the propagation rule. Shorthands: `Attr.invariant`, `Attr.length`,
  `Attr.area`, `Attr.angle`, `Attr.direction`, `Attr.point`, `Attr.vector`, `Attr.normal`,
  `Attr.side`.
- `withAttrs(obj, {name: attr, …}) → obj` — merge onto a copy; `undefined` removes an
  entry; bare (untyped) values are refused. `attrsOf(obj)`, `valuesOf(attrs)`, `isAttr(x)`.
- Covariance: `invariant` unchanged · `length` ×σ under a similarity, **dropped** under
  anisotropy · `area` ×|det| under **any** affine · `angle` (subtended) similarity-only,
  sign flips under a mirror · `direction` (absolute) always maps · `point` full affine ·
  `vector` linear part · `normal` inverse transpose · `side` flips under a mirror.
- `propagate ∈ {Attr.CONSTANT, Attr.DROP}` — survival through a cut or rechain, a separate
  axis from covariance. `propagateThroughCut(attrs)` applies it.
- `tagOutput(obj, outAttrs)` / `tagOutputAll(segs, …)` / `tagOutputPath(path, …)` — merge
  caller attributes **underneath** an object's own, so an operation's provenance always
  wins on a key collision.
- **`{outAttrs}` is accepted by every producer**: `linearizePath(p, tol, {outAttrs})`,
  `offsetPath`, `stroke`, `filletPath`, `chamferPath`, `cutPath(a, b, {outAttrs})`,
  `booleanPath`/`union`/`intersection`/`difference`/`xor`, `transformPath`, `spiroToPath`.
  It stamps every segment the operation creates *or alters* — including offset join
  segments and the neighbours a corner treatment trims back. Entries must be typed
  attributes; a bare value throws.
- `reverseAttributes(attrs)` — re-express for reversed travel: `side` swaps and
  `direction` turns by π. Applied automatically by `reverseSegment`/`reverseSubpath`.
  Nothing else changes, deliberately: a stored `normal` or `vector` may or may not be
  travel-relative and this cannot know which.
- `originOf(obj) → string | undefined` — the conventional `origin` provenance value.
- `transformAttribute(a, m, cls?) → attr | undefined` — `undefined` means the map destroyed
  the value's meaning. `transformAttributes(attrs, m, cls?) → {attrs, dropped[]}`.
  `transformSegment`/`transformSubpath`/`transformPath` apply these automatically.

**`meta` vs `attrs`.** `meta` (`withMeta`/`metaOf`) is the untyped, free-form channel: it
follows the same routes but is **carried verbatim and never rescaled**, because an untyped
number cannot be transformed correctly. That is the whole thesis of F22. Use a typed
attribute for anything that must track the geometry.

### Interior side (resolves D-B)

- `interiorSideOf(sp) → 'left' | 'right' | null` — for a **closed** subpath, derived from
  signed area (geometry outranks any stored tag); for an **open** one, read from the
  `interiorSide` attribute, or `null` if never recorded.
- `withInteriorSide(sp, side|null) → Subpath`, `inheritInteriorSide(to, from) → Subpath` —
  for operations that open a closed path and must not lose which side was inside.
- `outwardSign(sp) → 1 | -1 | null` — the offset sign that moves away from the interior.
- `offsetPath(path, d, {outward: true})` — positive `d` grows the shape, negative shrinks
  it, regardless of boundary direction. Without it the raw left-normal convention applies,
  and the two orientations of the same square offset opposite ways.

## Affine transforms (F14)

Value type `{a, b, c, d, e, f}` in SVG `matrix()` order: `x' = a·x + c·y + e`,
`y' = b·x + d·y + f`. Exposed both top-level and as the `Affine` namespace.

- `affine(a,b,c,d,e,f)`, `IDENTITY`, `translation(tx, ty)`, `scaling(sx, sy = sx)`,
  `rotation(angle, center?)`, `skewX(angle)`, `skewY(angle)` — constructors (angles in
  radians).
- `compose(outer, inner)` — the product applying `inner` first, so a child's effective
  transform is `compose(parentTransform, childTransform)`. `composeAll(ms)` composes a
  list outermost-first (the order transforms appear walking down a tree); empty = identity.
- `determinant(m)`, `isInvertible(m)`, `invert(m)` — `invert` **throws** `RangeError` on a
  singular map rather than returning infinities.
- `applyPoint(m, p)` (translation included), `applyVector(m, v)` (linear part only — how
  tangents map), `applyNormal(m, n)` — the **inverse transpose**, normalized. Normals are
  covectors; under anisotropy `applyVector` would tilt them off the surface.
- `singularValues(m) → [σ₁, σ₂]` — max and min stretch factors, σ₁ ≥ σ₂ ≥ 0.
- `classify(m) → {kind, mirror, degenerate, determinant, singularValues, anisotropy,
  scale}` — `kind` is the narrowest of `identity | translation | rigid | similarity |
  affine | degenerate`; `mirror` (negative determinant) is independent, since a mirrored
  map can still be rigid; `scale` is the uniform factor for a similarity, else `null`.
- `isShapePreserving(m)` — true exactly for similarities (angles and length *ratios*
  preserved). `isAffine(m)` is a **validity check** (finite entries): a 2×3 matrix is
  affine by construction, and every SVG `transform` production is too, so use `classify`
  for the question you actually mean.
- `transformSegment(seg, m, {meta?})`, `transformSubpath`, `transformPath` — preserve true
  segment types. Béziers map by control points; arcs stay arcs (`transformArc`), with
  `largeArc` preserved and `sweep` flipped exactly when the determinant is negative.
  Throws `RangeError` on a singular map. `meta` is `'auto'` (default) | `'keep'` |
  `'drop'`: `'auto'` scales length-valued `meta` fields by σ under a similarity and drops
  them under anisotropy (setting `lengthsDropped`), because no scalar offset distance is
  correct there — offsetting does not commute with a non-uniform affine.

## Nearest path → path (F7)

Distance is **boundary-to-boundary**: nested but disjoint outlines report the gap
between them, not zero. A `Witness` is either a point (`{subpathIndex, segIndex, t,
point}`) or a parameter *interval* (`{subpathIndex, segIndex, t0, t1, point0, point1}`)
when a positive-measure set of point pairs ties for the minimum — parallel stretches,
concentric arcs, coincident overlaps. Use `isIntervalWitness` to tell them apart.

- `segmentDistance(a, b) → {dist, tA, tB, pA, pB}` — nearest point pair between two
  segments. Closed form for line/line and concentric circular arcs; exact parameters
  from the F6 intersection contract when the pair crosses; otherwise flatten-seeded
  alternating projection plus a guarded 2×2 Newton polish on `∇‖A(tA) − B(tB)‖² = 0`.
- `nearestPathToPath(a, b, opts?) → {distance, a: Witness, b: Witness} | null` —
  branch-and-bound over segment pairs with bbox↔bbox lower bounds. `opts.intervals =
  false` forces point witnesses; `opts.tolerance` is the distance window a tie must hold
  within (default `EPS_COINCIDENT`); `opts.minRunLength` is the arc length a tie must
  span to be reported as an interval (default `1e-3 ×` the bbox diagonal of `a`).
  `null` when either path has no drawn segments.
- `nearestRuns(a, b, opts?) → [{distance, a: Witness, b: Witness}]` — the whole tied
  set, longest run first, deduped. Runs are per segment pair: a tie continuing across a
  junction is consecutive entries, not one merged witness.
- `isIntervalWitness(w) → boolean`.
- `growEquidistantRun(a, b, tA, target, eps?) → {tA0, tA1, tB0, tB1, length}` — grow a
  pair into the maximal stretch holding `target` apart. `length` is arc length along `a`.

### Ribbon primitives

Hoisted for F11 (centerline recovery), useful on their own:

- `antiParallelAt(a, b, tA, tB, eps?) → boolean` — do the tangents oppose within `eps`?
- `oppositePoint(path, loc, opts?) → {point, distance, subpathIndex, segIndex, t,
  antiparallel} | null` — cast the inward normal from a boundary location and report the
  first re-hit. Inward is decided by the fill; open subpaths probe both directions.
  `opts.target` probes a different path (default: the same path — the self-facing case).
- `matchedRuns(a, b, opts?) → [{distance, spread, length, a: [span], b: [span]}]` —
  maximal stretches running equidistant and anti-parallel, **stitched across segment
  junctions** (a `span` is `{subpathIndex, segIndex, t0, t1}`). Pass the same path twice
  for a stroke outline. `distance` is the run's mean separation, `spread` its max−min —
  how constant the ribbon is. Options: `spacing`, `distanceRange`, `distanceTolerance`
  (default `FLATNESS`), `angleTolerance`, `minRunLength`.

## Area & fill-between (F8)

- `pathArea(path) → number` / `subpathArea(subpath) → number` / `segmentArea(seg) →
  number` — **exact** signed area by Green's theorem (`A = ½∮(x dy − y dx)`), closed
  form per segment type; nothing is flattened. Positive for counter-clockwise traversal
  in a y-up frame; a hole wound the other way subtracts. Subpaths close implicitly (SVG
  fill semantics), so an open subpath contributes as though its chord were drawn. Not
  fill-rule aware: same-direction overlap counts twice, exactly as the nonzero winding
  number does.
- `fillBetween(a, b, opts?) → Path` — the region(s) between two paths. **Open** inputs
  give the ribbon bounded by the two curves plus a straight link at each end (subpaths
  paired in order, so the counts must match). **Closed** inputs give `xor` — the annulus
  when one is nested in the other. Mixing open and closed inputs throws. Options:
  `pairing` (`'direct'` end-to-end, `'crossed'` end-to-start, `'auto'` = shorter total
  link, the default), `simplify: false` to keep the raw self-crossing loop.
- `areaBetween(a, b, opts?) → number` — magnitude of the filled area of `fillBetween`.
  Curves that cross contribute each lobe positively.

## Winding / containment

- `windingAt(path, q) → number` — exact signed winding number of the filled path around
  `q` (subpaths implicitly closed; specified for `q` off the boundary).
- `containsPoint(path, q, fillRule?) → boolean` — inside test; fill rule defaults to the
  one carried on the path.

## Offset / stroke (F5)

Sign convention: positive `d` offsets along the **left** normal. Lines and circular
arcs offset exactly (translated line / concentric arc); quads, cubics, and elliptical
arcs are approximated by cubics to `tolerance` (sampled offset-distance error, default
`FLATNESS`). Raw results may self-intersect at concave corners or where `|d|` exceeds
the local feature size — they fill correctly under `nonzero`; trimming is deferred to
the boolean engine (F6).

- `offsetSegment(seg, d, tolerance?) → seg[]` — chain from the displaced start to the
  displaced end point; `[]` when a circular arc's offset radius collapses to ≤ `EPS`.
- `offsetSubpath(sp, d, {join?, miterLimit?, tolerance?}) → Subpath | null` — offsets
  the boundary (implicit closing chord included) and bridges corner gaps per `join`
  (`'round'` default here | `'miter'` + `miterLimit` (default 4, SVG semantics:
  falls back to bevel past the limit) | `'bevel'`); overlapping (concave) corners get
  a straight connector. `null` when everything collapses.
- `offsetPath(path, d, opts?) → Path` — per-subpath offset; collapsed subpaths drop
  out; fill rule preserved.
- `stroke(path, {width, cap?, join?, miterLimit?, tolerance?}) → Path` — fillable
  outline of the stroked geometry, always `fillRule: 'nonzero'`. `width` required
  (> 0); `cap ∈ {'butt'(default),'round','square'}`; `join` defaults to `'miter'`
  (SVG). Open subpaths become one closed outline (two offset sides + two caps);
  closed subpaths become two opposite-winding boundaries (an annulus).

### Curve fitting (shared by F5 and F11)

- `fitCubicCandidate(piece) → seg | null` — one cubic whose endpoints and end tangents
  match the *fittable* `piece` (`{point(t), tangent(t)}`) and whose midpoint interpolates
  it; `null` at a cusp.
- `fitCubicChain(piece, {tolerance?, maxDepth?}) → seg[]` — subdivide-and-fit. `piece`
  also supplies `error(candidate)` — its own notion of "close enough", because the
  meaningful one differs (offsetting measures |distance to the base curve − |d||,
  centerline recovery measures |distance to the ribbon's side − w/2|) — and `split()`,
  the same curve as two fittables. Always returns at least one segment; at `maxDepth`
  it emits the best candidate rather than recursing.
- `parameterDeviation(candidate, piece) → number` — the plain same-parameter deviation
  metric, for callers with nothing better to compare against.

## Centerline recovery — "unstroke" (F11)

The inverse of `stroke`. Nothing is guessed: a region that cannot be explained as a
constant-width stroke comes back in `residual` with a named reason.

- `unstroke(path, {widthRange?, tolerance?, caps?, joins?, minMatchFraction?, spacing?,
  widthTolerance?, verify?}) → {strokes, residual, reasons}` —
  `strokes[i] = {centerline, width, caps, joins, miterLimit, closed, deviation,
  confidence, region}`. `caps` is `null` for a closed stroke, otherwise
  `'butt' | 'round' | 'square' | 'unknown'`; `joins ∈ {'miter','round','bevel'}`;
  `miterLimit` is the ratio the recovered miters *needed* (a lower bound on the
  original), or `null`. `deviation` is how far re-stroking the answer strays from the
  region it came from, in length units; `confidence` is that scaled against the
  half-width and reduced when the style votes disagree. `residual` is a Path of every
  region that was not explained (plus any whose re-stroke missed by more than 2% of its
  width), and `reasons[]` says why: `no-consistent-width`, `boundary-unmatched`,
  `no-ribbons`, `unpaired-side`, `degenerate-centerline`, `unrecoverable-overlap`,
  `restroke-mismatch`, `analysis-failed`.
- `centerlinePath(path, opts?) → Path` — the recovered centerlines only, one subpath
  each; regions that were not strokes contribute nothing.
- `segmentRegions(path, opts?) → {path, width, confidence, strokeLike, reason}[]` — the
  per-region verdict, without assembling the answer.
- `fillRegions(path) → Path[]` — connected filled regions of arbitrary artwork, one Path
  each with its holes (outer boundary first). An island inside a hole is its own region.
- `strokeWidthOf(path, {widthRange?, agreement?, tolerance?}) → {width, confidence,
  pairs, erosion, support, spread} | null` — the width probe: two independent estimators,
  cross-checked. `null` when they disagree beyond `agreement` (default 12%), which is the
  useful answer for a shape that was never a stroke.
- `pairWidth(path, opts?)` / `erosionHalfWidth(path, opts?)` — the two estimators
  separately. Erosion is a *corroborator* accurate to ~10%, and returns `null` for a
  region that collapses in two directions at once (a square, a blob) rather than
  reporting a number for it.

**Two documented ambiguities.** A square cap on a straight end is the same filled region
as a butt cap on a centerline `w/2` longer, so the butt reading is reported and
`caps: 'square'` asks for the other. A miter that exceeded its limit was drawn as a bevel
and is reported as a bevel. Both re-stroke back to the input, which is the only test an
ambiguity admits.

## Intersections / cut / booleans (F6)

- `intersectSegments(a, b) → {points, overlaps}` — every intersection of two
  segments: transversal or tangential points `{tA, tB, point, tangential}` plus
  coincident stretches `{tA0, tA1, tB0, tB1}`. Closed forms where they exist
  (line/line, line/quad, line/cubic, line/arc, circle/circle incl. coincident
  overlaps); other pairs via exact-bbox subdivision + Newton. Parameters snap to
  exact 0/1.
- `cutPath(a, b) → Path` — a's drawn geometry with every boundary segment split at
  its intersections with b's boundary (implicit closing chords materialized on both
  sides). Same region, refined boundary.
- `booleanPath(a, b, op) → Path` with `op ∈ {'union','intersect','difference','xor'}`
  — boolean combination of the two filled regions, each read under its own carried
  fill rule (open subpaths implicitly closed; evenodd inputs supported). Result is
  always `fillRule: 'nonzero'` with additive boundary orientation (holes wound
  opposite); shared/coincident edges, tangential contact, identical and nested
  shapes handled per the op table in DESIGN.md. Self-intersecting operands are
  rewritten by `simplify` automatically. Convenience wrappers: `union(a, b)`,
  `intersection(a, b)`, `difference(a, b)` (= a − b), `xor(a, b)`.
- `simplify(path) → Path` — self-union: rewrites a self-intersecting path (crossing
  or coincident subpaths, figure-eights, cubic double points, raw offset/stroke
  outlines) as a crossing-free `fillRule: 'nonzero'` path bounding the same filled
  region, read under the input's own fill rule. Doubled edges collapse to one copy
  under nonzero and cancel under evenodd; overlap connectors from raw strokes
  disappear. Idempotent on its own output.

## Spiro splines (F9)

Spiro knots (FontForge-style) ↔ Bézier paths. Conversions are approximate by
contract: round-trips hold within tolerances, never exactly (see DESIGN.md).

- `spiroToPath(contours, {bendTolerance?, fillRule?}) → Path` — solve spiro
  contour(s) `{ points: [{x, y, type}], closed }` and emit lines/cubics. Types by
  long name — `'corner' | 'g4' | 'g2' | 'left' | 'right' | 'anchor' | 'handle'` —
  or FF letter code (`v o c [ ] a h`). G4/G2 knots are curvature-continuous,
  `left`/`right` bracket exactly straight stretches, `anchor`+`handle` fixes the
  tangent at the anchor. Open contours get free ends; closed contours may be
  internally rotated to a valid start. `bendTolerance` (radians per emitted
  cubic, default 1) trades segment count for accuracy.
- `pathToSpiro(path, {tolerance?, cornerAngle?, maxRounds?}) → contour[]` — fit
  spiro contours to existing geometry: corners at tangent breaks, `g4` at smooth
  joins, brackets around line runs, then deviation-driven knot insertion until
  `spiroToPath` of the result stays within `tolerance` (default bbox diagonal ×
  1e-3; best effort). The fill rule is not carried over.
- `SPIRO_TYPES` — map from FF letter codes to the long type names.

## Rasterization (F4)

- `rasterize(path, {width, height, mode?, fillRule?, transform?, samples?, ySamples?,
  flatness?}) → {width, height, data}` — anti-aliased coverage buffer; `data` is a
  row-major `Array<number>` (index `y·width + x`, y-down) of per-pixel coverage in
  `[0,1]`. Modes: `'analytic'` (default — exact signed-area accumulation, font-rs /
  FreeType-smooth style), `'supersample'` (N×N grid, `samples` default 4), `'hybrid'`
  (exact in x, `ySamples` sub-scanlines in y, default 4). `transform` is an SVG-style
  affine `{a,b,c,d,e,f}` mapping path → device space; `flatness` is the
  curve-flattening tolerance in device pixels.
- `fitTransform(bbox, width, height, {margin?}) → {a,b,c,d,e,f}` — uniform-scale
  center-fit of a bounding box into a buffer.
- `coverageToAscii(cov, {ramp?}) → string`, `coverageToPgm(cov, {maxval?}) → string` —
  pure-string debug dumps (ASCII art / plain PGM).

## SVG I/O

- `parsePath(d) → Path` — full `d` grammar; arcs preserved.
- `serializePath(path, {precision?}) → string` — canonical absolute output.
- Also available under the `svg` namespace: `svg.parsePath`, `svg.serializePath`.

## Path along a path, and markers (F19)

`src/warp/`. Imports `core/` only.

### Stroke space

- `strokeSpace(spine, {join, miterLimit, smoothTurn, extend, tolerance}) → space` — the
  coordinate map. `(u, v)` is `u` of **arc length** along the spine and `v` of signed
  offset across it, along the left normal; the plane point is `P(u) + v·N(u)`. The spine is
  measured once, at construction, and every query reuses that measurement.
  - `space.at(u, side)` → `{point, tangent, normal, segIndex, t}`. Exactly at a junction two
    frames are valid — arriving and leaving — and `side` (−1 / +1) picks between them.
  - `space.toPlane(u, v, side)`, `space.length`, `space.corners`, `space.curvatureAt(u)`.
  - `space.mapPolyline(pts)` — maps a stroke-space point sequence, inserting the corner
    treatment wherever a span crosses a corner, in the direction of travel.
  - `space.injectivity(v)` → `{overRadius, worst, atU}` — see the fallback below.
  - `extend: true` continues the frame along the end tangent outside `[0, length]`, which
    is what an overhanging copy needs.
- `fromPlane(space, p) → {u, v}` — the inverse, by a sweep plus a golden-section refine.
- `cornerFan(corner, v, join, miterLimit, tolerance) → points` — what a corner contributes
  at offset `v`.

### Corners

The frame is discontinuous at a corner, and the two sides need opposite treatment. With `θ`
the signed turn and `v` the signed offset, the **outer** side is `v·θ < 0`:

- **Outer** — the offsets diverge and leave a wedge, filled by `'miter'` (to the
  intersection of the two offset lines, subject to `miterLimit`, falling back to bevel),
  `'round'` (a fan at radius `|v|`, stepped from the tolerance) or `'bevel'` (a chord).
- **Inner** — they converge and run past each other. Nothing is inserted; the geometry
  genuinely folds, and `weld` (F6 union) is what resolves it.

**The documented fallback:** when `|v|` exceeds the spine's local radius of curvature, the
inner offset has passed through the centre of curvature and the map is no longer injective.
No join style rescues that. `space.injectivity(v)` reports it rather than silently
producing folded geometry.

### Bending a pattern

- `pathAlongPath(pattern, spine, opts) → Path` — the pattern lives in its own space, **x
  along** and **y across**, with `y = 0` on the spine; its bounding box sets the natural
  width.
  - `fit`: `'repeat'` (natural width, as many as fit), `'repeat-fit'` (repeat, made to come
    out even), `'stretch'` (one copy scaled to the spine), `'single'` (one copy, natural
    width).
  - `endpoints`, for a pattern that does not divide the spine evenly — four distinct
    behaviours: `'clip'` cuts partial copies at the ends, `'overhang'` draws them in full
    past the end along the extended frame, `'shrink-to-fit'` narrows the pattern so a whole
    number fits, `'extend'` keeps the natural width and grows the **gaps** instead. A closed
    spine has no endpoints, so `'clip'` and `'overhang'` fall back to `'shrink-to-fit'`.
  - `align` (`'start'|'center'|'end'`) places the slack, `spacing` gaps the copies,
    `offset` and `scaleY` shift and scale across the spine, `weld` unions abutting copies.
- `planCopies(naturalW, spineLen, {fit, endpoints, align, spacing})` — the placement
  arithmetic on its own, without a spine.
- `clipToSpine(uv, closed, spineLen, endpoints)` — `u ≥ 0` and `u ≤ length` are half-planes
  *in stroke space*, so a closed pattern clips exactly (Sutherland–Hodgman) and stays
  closed; an open one splits into pieces.
- `weldCopies(path, tolerance)` — union of the closed subpaths; open ones pass through
  untouched, since union is an operation on areas.

### Markers

- `applyMarkers(path, {start, mid, end}, opts) → Path` — patterns placed **at nodes**,
  rigidly: translated, scaled and rotated, never distorted. Returns only the markers, not
  the path they decorate.
  - `orient`: `'auto'`, `'auto-start-reverse'` (the start marker turns 180°, so one
    arrowhead definition serves both ends), or a fixed angle in radians.
  - `markerUnits`: `'strokeWidth'` (scale by `strokeWidth`) or `'userSpaceOnUse'`.
  - `ref` picks which marker point lands on the node.
- `markerSites(path)` → which node takes which role. A closed subpath has no first or last
  node, so `start` and `end` both land on the seam and the rest take `mid`.
- `nodeAngle(node)` — the **bisector** of the incoming and outgoing tangents, which is what
  SVG `orient="auto"` means at an interior node; using either tangent alone puts an
  arrowhead visibly askew at every corner. Falls back to the incoming tangent at a cusp.

## Path cleanup (F20)

- `mergeByDistance(path, tolerance, {scope, normalDot, outAttrs}) → Path` — weld nodes
  within `tolerance`. `scope` is a ladder of topological reach: `'connected'` (default,
  adjacent nodes only — collapses short segments, no topology change), `'subpath'` (also
  closes an open subpath whose ends meet), `'path'` (also joins two subpaths whose ends
  meet). `normalDot: [lo, hi]` restricts welding to node pairs whose junction normals agree
  in that window, so a hairpin fold-back is not welded shut by `[0, 1]`.
  It deliberately does **not** weld non-adjacent interior nodes: that creates self-contact
  whose interior is ambiguous, and `simplify` (F6) is the operation that resolves it.
- `dissolveDegenerate(path, {tolerance, join, normalDot, outAttrs}) → Path` — drops segments
  shorter than `tolerance`, empty subpaths and duplicate consecutive points. `join: true`
  rejoins subpaths whose endpoints coincide.
- `adjustResolution(path, {resolution, tolerance, collinearTolerance, angleTolerance,
  outAttrs}) → Path` — **one knob, lossless at both ends**.
  - `resolution: 1` — preserve every feature. Only provably redundant subdivision goes:
    collinear line runs collapse to one line, arc runs sharing a centre and radii collapse
    to one arc (the exact inverse of subdivision).
  - `resolution: 0` — no density requirement: also dissolves sub-tolerance segments and
    refits smooth runs to as few cubics as the budget allows, through F5's `fitCubicChain`.
  - In between, `resolution` scales the deviation budget spent:
    `effective = tolerance × (1 − resolution)`. At 1 that is zero, which is *why* the top of
    the range is lossless by construction.
  - `angleTolerance` (`CORNER_ANGLE`, 20°) is the turn above which a junction is a designed
    **corner** and is never refitted across. It is a design threshold, not a numeric
    epsilon — a flattened curve's junctions turn by several degrees.
  - `collinearTolerance` (default `EPS`) is how far merging a run may move the curve,
    measured as a **deviation**, not an angle: the same angle is a different error at every
    length, and a caller's tolerance is a distance.
- `cleanPath(path, opts) → Path` — the three in the order that makes them compose:
  **dissolve → merge → resolution**. Dissolving first removes hairlines that would weld
  neighbours to the wrong place; merging next fixes near-duplicate nodes that would block a
  run from being recognised; retargeting last works on clean geometry. It passes its own
  tolerance through as `collinearTolerance`, since welding has already moved points by that
  much and would otherwise block the merge it just enabled.

## Path editing — locators, insertion, crop (F18)

Junctions are addressed by **node index**, not by a vertex type (decision D-A): a closed
subpath of *n* segments has *n* nodes (node *k* starts segment *k*, node 0 is the seam); an
open one has *n+1*. This is exactly `nodeNormals`' order, and a test pins the two together.

- `resolveLocator(path, locator) → {subpathIndex, segIndex, t, s, point} | null` — one
  resolver for every addressing mode. All of them land **on the path**; they differ only in
  how they choose the point.
  - `{subpath?, length}` — arc length; `normalized: true` makes it a fraction. A bare
    number is shorthand for `{length}`.
  - `{subpath?, node}` — node index. A **fractional** index interpolates by *arc length*
    between that node and the next (half way between two nodes means half the distance).
  - `{from, distance}` — along the path from a reference locator or node index; positive is
    forward in path order, negative backward.
  - `{from, distance, toward}` — the sign is chosen so the point moves toward the given
    point or locator.
  - `{from, distance, side: 'left'|'right'}` — the sign is chosen relative to the subpath's
    interior (F22 `interiorSideOf`), so it survives a reversed winding.
  - `distance` may be `{proportionalTo: [a, b], factor}` — a fraction of the straight-line
    span between two named points.
  - `wrap: true` wraps past the seam of a closed subpath instead of clamping.
- `pathNodes(path) → [{subpathIndex, nodeIndex, s, point}]`, `nodeCount(subpath)`,
  `nodeLength(measure, nodeIndex)`, `measureSubpath(subpath)` — the arc-length measurement
  the locators share, exposed so callers can avoid re-measuring too.
- `insertPointAt(path, locator, {outAttrs}) → Path` — adds a junction **without moving the
  curve** (kernel `splitAt`). Landing on an existing node is a no-op, not a zero-length
  segment. Per D-A, `outAttrs` tags the segment that *starts* at the new junction.
- `crop(path, from, to, {wrap, outAttrs}) → Path` — the piece between two locators, always
  an **open** subpath. A closed subpath carries its `interiorSide` forward (D-B), since
  once open that is no longer derivable. Without `wrap`, a `to` before `from` yields an
  empty path rather than a silently reversed one; with it, the crop runs past the seam, and
  a full-length wrap crop opens the loop at the seam. `from` and `to` must address the same
  subpath.

## Bounding volumes & shape search (F13)

Everything works on the **convex hull of the true curve**, not on control points: a bound
on the control polygon is a correct bound on the wrong shape.

### Support points and the hull

- `supportPoint(seg, direction) → {point, t, value}` — the **exact** extreme of a segment
  along a direction, closed form per type: the roots of `d/dt (C·u)` for a Bézier (linear
  for a quad, quadratic for a cubic), and for an arc the two angles where the ellipse's
  tangent is perpendicular to `u`, clamped to the swept range. `supportPointOfPath` for a
  whole path.
- `convexHullPoints(path, {tolerance, seedDirections, maxPoints}) → Vec2[]` (CCW) and
  `convexHull(path, opts) → Path`. **Adaptive**: a coarse ring of support points, then each
  hull edge is asked whether the geometry pokes outside it and the support point in that
  edge's outward normal is inserted where it does. Terminates on a deviation bound, so a
  tighter tolerance provably adds points.

### Exact fitters

- `boundingCircle(path|points, opts) → {center, radius}` — Welzl, expected linear. The
  shuffle is **seeded**, so results are reproducible across runs and ports.
- `boundingRect(path, {by:'area'|'perimeter'}) → {angle, width, height, area, perimeter,
  center, corners}` — rotating calipers over the hull's own edge directions, since the
  optimum is always flush with an edge.
- `boundingSquare(path, opts) → {angle, size, center, corners}` — the same sweep scored on
  `max(w,h)`; the best square's angle is generally *not* the best rectangle's.
- `boundingBox` — the axis-aligned box (`pathBoundingBox`), re-exported so the family reads
  as one set.

### Iterative fitters (each says so)

- `boundingEllipse(path, {tolerance, hullTolerance, maxIterations}) → {center, rx, ry,
  angle, area, iterations, converged, reason}` — Khachiyan. `reason` is `'tolerance'`,
  `'stalled'` (no further progress is representable in f64) or `'maxIterations'`. The two
  tolerances are separate on purpose: `hullTolerance` is how tightly the hull follows the
  curve, `tolerance` is how hard the solver tries.
- `boundingRoundRect(path, {radius|maxRadius, rounds})` — flush-edge sweep with a
  golden-section search on the half-height and the half-width solved exactly per candidate.
  The centre is fixed at the extent's midpoint, a documented restriction.
- `boundingTrapezoid(path, {orientation, maxDirections})` — the parallel direction is
  swept; for each one the legs are exact, since a minimal trapezoid's leg is flush with a
  hull edge. `maxDirections` (64) subsamples a finely-tessellated hull.
- `rectPath`, `circlePath`, `ellipsePath`, `roundRectPath`, `trapezoidPath` — each volume
  as a closed Path, with true arcs where the shape has them.

### Shape search

- `searchShape(target, template, opts) → {matches, truncated, work}` under **similarity +
  optional mirror**. That restriction is what keeps the tolerances meaningful: under a
  general affine an "angle tolerance" would mean nothing. Options: `scaleRange`, `mirror`,
  `angleTolerance`, `maxDeviation`, `minOverlap`, `maxResults`, `maxWork`, `onProgress`.
  `truncated` is `'maxResults' | 'maxWork' | 'cancelled' | null`.
  Candidates come from *pairs* of corner correspondences — two fix translation, rotation
  and scale exactly, so there is no search over transform space.
  **Suppression is on the image, not the transform**: a square maps onto itself under four
  rotations, so four different transforms place identical geometry and a transform-space
  comparison would report one find as four.
- `shapeFeatures(path, {minAngle})` — the corners used as landmarks.
- `fitWithin(shape, container, {rotate, scale, angleSteps, gridSteps, refineRounds})` →
  `{transform, scale, angle, center, fits} | null`. `null` means infeasible, which is only
  reachable with a fixed `scale` — with the scale free some small enough placement always
  fits, so the honest answer is a small number rather than a refusal.

## Shapes & glyphs (F12)

Pure constructions returning Paths. `Shapes` namespace, plus `glyph`/`glyphs`/`textMetrics`
at the top level.

### Primitives

- `regularPolygon(n, {radius|sideLength, rotation, center, inscribed})` — `radius` is to
  the **vertices**; `inscribed` makes it the apothem. `star(points, {outer, inner, …})`.
- `roundedPolygon(n, {…, rounding})` — the polygon through F10's `filletPath`, so it emits
  true arcs and its area is exactly `A − (4 − π)r²` on a square.
- `spiral({turns, r0, r1, kind:'archimedean'|'logarithmic', direction, center, tolerance})`
  — emitted through F5's `fitCubicChain` against a **deviation tolerance, never a fixed
  step count**. A logarithmic spiral needs `r0 > 0`.
- `cross({arms, length, thickness, rounding})` / `plus(…)`, `arrow({from, to, headLength,
  headWidth, tail})`, `chevron`, `tick`, `brace({from, to, depth, kind:'curly'|'square'})`,
  `dimensionLine({from, to, offset, extension, gap, arrows})`.

### The variable alphabet

Glyphs are **parametric constructions over a shared axis vector**, not stored outlines, and
they are **centerlines** — `stroke` turns them into letterforms, so the whole alphabet is
one weight parameter away from any other. 89 characters: A–Z, a–z, 0–9, punctuation,
brackets, math signs and arrows.

- `resolveAxes(partial) → axes` — completes and **clamps** every axis. Out-of-range values
  clamp (a specimen slider should reach the extreme, not throw); an unknown axis *name*
  throws, because a silently ignored typo reads as "the slider does nothing".
  `AXES` is the table of `[min, default, max]` plus a doc line; `defaultAxes()`,
  `slantShear(axes)`, `verticalExtent(axes)`.
- Metrics axes: `emHeight`, `capHeight`, `exHeight`, `ascender`, `descender`, `width`,
  `slant` (degrees, 90 = upright), `tracking`, `sidebearing`, and `advance:
  'proportional'|'monospace'`.
- Shared feature axes — each applies to *every* glyph with the feature, which is what keeps
  the alphabet coherent: `topProportion`/`bottomProportion`, `innerProportion`,
  `roundingClosed`, `roundingOpen`, `cornerSharpness`, `terminalCut`, `serif`/`serifSize`,
  `strokeContrast`, `overshoot`. Plus `misc1..3`, the per-glyph escape hatch — `misc1`
  selects single- vs double-storey `a` and `g`.
- `glyph(ch, axes) → {path, advance, frame} | null` — `null` for a character the font does
  not have, so a caller can tell that from "drew nothing". A space is a real glyph with an
  advance and no geometry.
- `glyphs(text, {axes, size, tracking, origin}) → Path`, `textMetrics(text, opts) →
  {advance, bbox, baseline, glyphs, missing}`. Trailing tracking is **not** counted in the
  advance — it is space *between* glyphs. Unknown characters are skipped and reported in
  `missing`. Shaping, kerning and line breaking are non-goals: this is placement.
- `glyphCoverage()`, `hasGlyph(ch)`, `GLYPHS`, `GLYPH_WIDTHS`, and the per-case
  `UPPERCASE_AXIS_SENSITIVITY` / `LOWERCASE_AXIS_SENSITIVITY` tables — which axes each
  glyph responds to, checked by a test that sweeps every claimed axis and fails if the
  glyph does not move.

### The stroke vocabulary

The parts glyphs are written in, so an axis change propagates by construction rather than
by editing sixty drawings: `stem`, `crossbar`, `arm`, `diagonal`, `bowl`, `roundedForm`,
`openForm`, `shoulder`, `sSpine`, `tail`, `dot`, `serifBar`, `cornerCurve`, plus
`glyphFrame`/`waist` for layout and `applySlant` (applied once, at the end — and it
**refuses arcs**, since a sheared arc is not an arc, which is why glyph curves are cubics).

## Emboss & specular shading (F16)

Quantized bevel shading as real Paths. `Shade` namespace plus `embossPath`/`bevelBand` at
the top level.

- `embossPath(path, opts) → {band, regions, model}` — `regions` are
  `{path, intensity, kind, subpathIndex}` with `kind ∈ {'diffuse','specular'}`, ascending
  in intensity. Options: `width` (4), `azimuth` (−45°), `elevation` (45°), `bevelAngle`
  (45°, the slope from the base plane), `bands` (4), `specularBands` (2; `0` to skip),
  `exponent` (24), `tolerance`, `join`.
  The regions **partition** the band — they tile it without overlap, including on shapes
  with holes and on narrow features where sectors would otherwise double-claim.
  Each region carries typed attributes: `origin:'emboss'`, `kind`, `intensity`, a
  `length`-typed `bevelWidth` and a `direction`-typed `lightAzimuth`, so a transform
  rescales and rotates them correctly.
- `bevelBand(path, width, {tolerance?, join?}) → Path` — the ribbon inside the boundary,
  built as `path ∩ stroke(∂path, 2·width)`. A shape thinner than `2·width` correctly comes
  back as all band. `bevelBandsBySubpath` returns it partitioned per boundary.
- `Shade.shadingModel(opts)` → `{azimuth, elevation, alpha, light, half, exponent}`.
- `Shade.diffuseAt(psi, model)` / `Shade.specularAt(psi, model)` — intensity at a boundary
  whose **outward normal angle** is `psi`. That is the only geometric input: two points
  with parallel normals are lit identically wherever they sit.
- `Shade.isoNormalAngles(level, alpha, d) → number[]` — the normal angles where `N·D`
  equals `level`, in closed form; at most two per turn, `[]` when unreachable or when the
  bevel is flat. `Shade.dotAt`, `Shade.dotRange`, `Shade.terminatorAngles(model)`.
- `Shade.outwardNormalSign(sp)` — out of a subpath's *own* region, from orientation.
  `Shade.awayFromFillSign(path, walker, eps)` — away from the *material*, by probing the
  fill. **They disagree on holes**, and the second is the one lighting uses.

## SVG documents (F15) — `@geo/paths/svg`

A **separate entry point**: `import { parseDocument } from '@geo/paths/svg'`. This is the
one layer that needs a host DOM (jsdom under Node, native `DOMParser` in the browser), so
importing `@geo/paths` never loads it. It is also the one layer that does not transpile to
the C++/Rust targets.

### Documents

- `parseDocument(source, {width?, height?}) → {root, viewBox, width, height, instances,
  rules}` — parse and resolve. Omitting `width`/`height` fits the root to the viewBox's own
  extent, making the root transform the identity — "give me viewBox coordinates".
- `documentPaths(doc, {transform?}) → [{key, element, tag, path, style, transform,
  viewport}]` — every drawable as a Path in root viewBox coordinates, **one entry per
  instance**. `transform: false` leaves paths in their own user units. Shapes the spec
  disables (zero radius or extent, dangling `href`) contribute nothing. Fill rule comes
  from the cascade.

### The instance tree

`<use>` and `<symbol>` make element→transform one-to-**many**, so `resolveTree` returns one
node per *instance*, keyed by its reference chain (`use#u/rect#r`), not a map from elements
to matrices.

- `resolveTree(root, {width?, height?, rules?}) → {root, viewBox, width, height, instances}`.
- `collectStylesheets(root) → rules[]` — every `<style>`, numbered in global document order.
- `NON_RENDERED`, `SHAPES`, `CONTAINERS` — the element classification.
- `<defs>`, `<symbol>`, `<marker>`, `<clipPath>`, gradients and metadata are skipped **with
  their subtrees**. `<use>` adds an implicit `translate(x, y)`, and when it targets a
  `<symbol>` or `<svg>` its `width`/`height` establish that instance's viewport. Nested
  `<svg>` and instanced `<symbol>` each reset what a percentage resolves against.
  A reference **cycle throws** `RangeError` naming the chain; a dangling reference draws
  nothing.

### Coordinate spaces

- `toViewBox(instance)` / `fromViewBox(instance)` → affine.
- `between(a, b)` → affine — instance `a`'s units into instance `b`'s, i.e.
  `inverse(toViewBox(b)) ∘ toViewBox(a)`. The "different parents" case needs no new
  machinery.
- `pointToViewBox` / `pointFromViewBox` / `pointBetween`, and `pathToViewBox` /
  `pathFromViewBox` / `pathBetween` (each taking the usual `{meta}` option). Typed length
  attributes rescale under a similarity and are **dropped** under a non-uniform viewport
  (`preserveAspectRatio="none"`), per F22.
- `instanceSpace(instance)` → `classify` of its effective transform: is this instance
  shape-preserving, mirrored, degenerate?

### Shapes → paths

- `shapeToPath(el, {viewport?}) → Path` — `path`, `rect` (with the `rx`/`ry`
  auto-correction and half-side clamp), `circle`, `ellipse` (as **true arcs**, two of
  them), `line`, `polyline`, `polygon` (closing side materialized per F21). An empty Path
  for anything the spec disables.
- `shapeToPathWithProvenance(el, {viewport?, style?, key?})` — the same, plus `invariant`
  attributes on the **path** domain: `origin:'svg-shape'`, `element` (the source node),
  `tag`, `style`, `instanceKey`. `invariant` is the honest class — a DOM node and a style
  map do not scale or rotate.

### The cascade (declared subset)

- `parseStylesheet(css) → rules[]`, `parseSelector(sel)`, `specificity(parsed)`,
  `matches(el, parsed, ancestors)`, `parseDeclarations(text)`.
- `declaredStyle(el, ancestors, rules)` — the cascade before inheritance;
  `computedStyle(el, ancestors, rules, inherited)` — after.
- Order, lowest to highest: presentation attributes (specificity 0) → author rules (by
  specificity, then document order) → inline `style` → `!important` (inverted).
- `INHERITED` / `PRESENTATION_ATTRIBUTES` — the property classification. Geometry
  attributes (`x`, `width`, `d`) never enter the cascade.
- **Refused, not ignored:** `@media`, `@import`, `@supports`, pseudo-classes,
  pseudo-elements, sibling combinators. A cascade that silently drops a rule it does not
  understand produces geometry that is wrong in a way nobody can see.

### Units, viewports, transforms

- `parseLength(str)`, `resolveLength(len, ctx)`, `length(str, ctx)`, `parseNumberList(str)`.
  Absolute units against **96 px/in**; percentages against the viewport, using the spec's
  `√((w² + h²)/2)` for lengths that are neither horizontal nor vertical; `em`/`ex`/`ch`/
  `rem` **throw** naming the metric they need rather than assuming a default.
- `parseViewBox`, `parsePreserveAspectRatio`, `viewportTransform({viewBox,
  preserveAspectRatio, x, y, width, height})` — all nine alignments × `meet`/`slice`.
- `parseTransform(attr) → affine` — the transform list as one F14 affine; **degrees are
  converted here and nowhere else**. Malformed lists throw.
- `parseSVG(source) → Element`, plus `localName`, `attributes`, `childElements`,
  `textContent`, `hrefOf` (with the `xlink` fallback), `resolveRef` (same-document only —
  this library never fetches), `isSVGElement`.
