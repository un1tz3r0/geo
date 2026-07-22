# @geo/paths

Zero-dependency 2D path geometry for JavaScript (ES6 modules) — SVG path parsing, a curve
kernel (Bézier + true elliptical arcs), exact winding/containment, anti-aliased
rasterization, nearest-point queries, arc-length sampling/normals, offset/stroke-to-path,
exact true-curve boolean ops (union / intersection / difference / xor, path cutting,
and `simplify` self-union), corner treatments (fillet / chamfer and their removal),
centerline recovery from a stroked outline, and FontForge-style spiro spline conversion
in both directions.

It is also the **reference implementation** for a larger multi-language geometry library;
see [`DESIGN.md`](./DESIGN.md) and [`prompts/`](./prompts/) for the why.

> Status: **v0.12.0** — Phases 0–12 done (F0–F11), 551 tests passing. The version
> tracks the last completed phase (`0.<phase>.0`). Booleans read each operand
> under its own fill rule, handle shared/tangential/nested/identical degeneracies, and
> auto-simplify self-intersecting operands. Spiro conversion (`spiroToPath` /
> `pathToSpiro`) follows FontForge knot semantics with tolerance-based round-trips.
> `unstroke` inverts `stroke` — centerline, width, caps and joins out of a filled
> outline, with everything it cannot explain handed back as `residual` rather than
> guessed at. Next: F12 shape & glyph generators, F13 bounding volumes & shape search.
> See [`TODO.md`](./TODO.md) and [`REFERENCE.md`](./REFERENCE.md) for the full API.

## Requirements

- Node ≥ 18 (developed on 22) or any modern browser. No build step, no runtime deps.

## Install / use

```js
import { vec2, Vec2, line, cubic, arc, subpath, path } from '@geo/paths';

// Build geometry with functional constructors (values are immutable by convention):
const p = path([
  subpath(
    [
      line(vec2(0, 0), vec2(10, 0)),
      cubic(vec2(10, 0), vec2(15, 5), vec2(15, 15), vec2(10, 20)),
      arc(vec2(10, 20), vec2(0, 0), 12, 12, 0, false, true),
    ],
    { closed: true },
  ),
]);

// Vector algebra lives in the `Vec2` namespace:
Vec2.add(vec2(1, 2), vec2(3, 4)); // { x: 4, y: 6 }
Vec2.normalize(vec2(3, 4));       // unit vector
```

`vec2` is the constructor; `Vec2` is the algebra namespace (`Vec2.dot`, `Vec2.cross`,
`Vec2.perp`, `Vec2.lerp`, …).

```js
import { parsePath, serializePath, union, simplify, stroke } from '@geo/paths';

// Boolean ops on filled regions (each operand read under its own fill rule):
const a = parsePath('M0 0 L10 0 L10 10 L0 10 Z');
const b = parsePath('M5 5 L15 5 L15 15 L5 15 Z');
serializePath(union(a, b)); // one clean 8-segment outline, fillRule 'nonzero'

// Stroke to a fillable outline, then self-union away its overlap loops:
const outline = simplify(stroke(parsePath('M0 0 L10 0 L10 10'), { width: 2, join: 'round' }));
```

## Examples

Interactive, zero-build demos live in [`examples/`](examples/). They import the library
straight from `src/` and draw every path with `new Path2D(serializePath(...))`, so the
demos double as a live round-trip of the SVG I/O layer.

```bash
npm run examples   # serves the project and prints a localhost URL
```

Then open the printed URL for the demo gallery:

- **Playground** — editable path (cubic handles + arc); overlays for bounding box,
  arc-length samples with tangents/normals, arc center, adaptive flatten, and a live
  nearest-point-to-cursor witness; a two-way SVG `d`-string field.
- **Offset & stroke** — `offsetPath(±d)` and a filled `stroke()` outline
  (width / cap / join / miterLimit), with a `simplify()` trim toggle.
- **Boolean ops** — union / intersection / difference / xor of a draggable blob and a
  circle.
- **Spiro splines** — typed, draggable spiro knots → `spiroToPath`, plus "fit from d"
  (`pathToSpiro`).
- **Corner treatments** — fillet / chamfer / un-fillet on a draggable polygon or closed
  curve, with every refused corner annotated in place with the reason it was refused; the
  linearized-circle input shows the run analysis declining to "restore" corners that were
  never drawn.
- **Centerline recovery** — the inverse of stroke: drag a centerline, watch it get
  stroked and then recovered from the filled outline alone, drawn back over the original.
  Width, caps, joins, re-stroke deviation and confidence are live; a self-crossing stroke
  and a filled blob show the residual being handed back with the reason it was refused.
- **Rasterizer** — a magnified coverage grid over an editable pentagram; analytic /
  supersample / hybrid modes and nonzero vs even-odd fill rules.

## Testing

```bash
npm test        # node --test
```

## License

MIT
