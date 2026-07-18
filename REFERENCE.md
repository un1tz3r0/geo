# API Reference — @geo/paths

All exports come from the package root (`import { … } from '@geo/paths'`). Values are
immutable by convention; functions never mutate their arguments. Curve parameter `t ∈ [0,1]`.

## Vectors

- `vec2(x, y) → {x, y}` — constructor.
- `Vec2` namespace: `add, sub, scale, neg, dot, cross, len, len2, normalize, perp, lerp,
  rotate, angle, dist, dist2, eq`.

## Tolerance

- `EPS`, `EPS_COINCIDENT`, `EPS_PARAM`, `EPS_ANGLE`, `FLATNESS` — the numeric policy.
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
- `intersect(a, b) → {tA, tB, point}[]` — **transversal** crossings only. Degenerate cases
  (coincident/overlapping, tangency, endpoint-on-curve) are deferred to the boolean engine
  (F6) and may return fewer points.
- `arcCenter(seg) → {cx, cy, rx, ry, phi, theta1, dtheta}` — endpoint→center parameterization.

## Paths

- `subpath(segments, {closed?}) → {segments, closed}`
- `path(subpaths, {fillRule?}) → {subpaths, fillRule}` — `fillRule ∈ {NONZERO, EVENODD}`.
- `subpathStart(sp)`, `subpathEnd(sp)`.

## SVG I/O

- `parsePath(d) → Path` — full `d` grammar; arcs preserved.
- `serializePath(path, {precision?}) → string` — canonical absolute output.
- Also available under the `svg` namespace: `svg.parsePath`, `svg.serializePath`.
