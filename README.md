# @geo/paths

Zero-dependency 2D path geometry for JavaScript (ES6 modules) — SVG path parsing, a curve
kernel (Bézier + true elliptical arcs), exact winding/containment, anti-aliased
rasterization, and (in later phases) nearest-point, offset/stroke, and boolean ops.

It is also the **reference implementation** for a larger multi-language geometry library;
see [`DESIGN.md`](./DESIGN.md) and [`prompts/`](./prompts/) for the why.

> Status: Phases 0–6 done — core value types, SVG parse/serialize, the per-segment
> geometry kernel, exact winding/containment, nearest-point-to-path, arc-length
> sampling/normals, a three-mode rasterizer (analytic reference, supersample,
> hybrid), and offset/stroke-to-path. Next: boolean ops. See [`TODO.md`](./TODO.md).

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

## Testing

```bash
npm test        # node --test
```

## License

MIT
