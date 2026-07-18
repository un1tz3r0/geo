# Prompt: JavaScript 2D Path Geometry Library — Planning & Implementation

## 0. How to read this brief

This is the spec for a **standalone JavaScript library of 2D path geometry**. It is
the first deliverable of a larger effort (a multi-language geometry library generated
from a DSL). This JS library serves three purposes, in priority order:

1. A **correct, usable** 2D vector-path toolkit in its own right.
2. A **reference implementation** whose algorithms will later be re-expressed in a DSL
   and transpiled to C++, Python, Rust, etc. — so the code must be *translatable*.
3. A **warm-up** that surfaces the real algorithmic and numerical problems while they're
   cheap to solve in one language.

Because of (2), coding style is a hard constraint, not a preference — see §3.

Your job: **first produce a short implementation plan** (module graph, phase order, the
data model, and the signatures of the public API and the geometry kernel), get it
reviewed, **then implement phase by phase** with tests landing alongside each phase.

---

## 1. Scope

A pure-geometry path library. Feature set (roughly in dependency order):

| # | Feature | Notes |
|---|---------|-------|
| F0 | **SVG path parse / serialize** | Full `d`-attribute grammar: `M m L l H h V v C c S s Q q T t A a Z z`. Lossless round-trip. |
| F1 | **Geometry kernel** | Per-segment: eval, tangent/normal, arc length, bbox, split at t, nearest-point, segment∩segment. Foundation for everything below. |
| F2 | **Nearest point → path** | Given a point, closest point on a path (+ segment index, t, distance, signed side). |
| F3 | **Path → normals** | Sample or per-node outward normals / tangents. |
| F4 | **Rasterize** | Fill a path to a coverage buffer with anti-aliasing. Three modes: exact analytic coverage; fast NxN supersample; hybrid. Also useful early as a visual-debug tool. |
| F5 | **Offset path / stroke → path** | Offset a path by distance d; convert a stroke (width, caps, joins, miter limit) to a fillable outline. |
| F6 | **Boolean ops / cut** | union, intersection, difference, xor on filled regions; "cut path by path" (split a path at its intersections with another). |
| F7 | **Nearest path → path** | Minimum distance between two paths. The **witness** is a point-pair, OR — when a positive-length set of points achieves the minimum within ε (parallel segments, concentric arcs) — a pair of corresponding sub-features. |
| F8 | **Fill-between regions** | Region(s) enclosed between two paths / the area swept between them. |
| F9 | **Spiro (FontForge "FF-style") ↔ SVG** | Convert FF spiro control-point sets to Bézier paths and back. Hardest-fidelity item; see §5. |

**Non-goals (explicitly out of scope):** raster→vector (tracing), text/font shaping,
3D, GPU backends, a rendering/scene layer. Reverse rasterization is a separate project.

---

## 2. Runtime & dependency constraints

- **ES6 modules**, no build step required to consume. Runs unmodified in **Node ≥ 18 and
  modern browsers**. No Node-only or browser-only APIs in the kernel.
- **Zero runtime dependencies.** Every algorithm is implemented explicitly and in the
  open (this is a reference impl that must be portable — a black-box dependency defeats
  the purpose). Dev-only deps (test runner, etc.) are fine.
- All arithmetic is IEEE-754 **f64** (JS `number`). Treat this as the library's one
  numeric type; do not rely on integer semantics anywhere.
- No global state, no singletons, no ambient config.

---

## 3. Coding style (hard constraints — this code will be transpiled)

- **Pure functions over a small set of plain value types.** Geometry operations take
  values and return new values; they do not mutate their inputs.
- **Immutable value objects.** `Point`, `Vec2`, segments, `Subpath`, `Path` are treated
  as immutable. This sidesteps the value-vs-reference-semantics divergence between target
  languages (a copy in C++, an alias in JS/Python) — pin it down here as "always a copy."
- **Separate three layers cleanly:**
  1. **Kernel** — pure math on primitives (no I/O, no strings, no rendering).
  2. **I/O** — SVG and spiro parsing/serialization (strings ↔ values).
  3. **Raster** — values → pixel coverage.
  The kernel must never import from I/O or raster.
- Prefer small, named, single-purpose functions with explicit parameters over clever
  chaining, closures-as-objects, prototype tricks, or getters with side effects — those
  don't translate. Plain data in, plain data out.
- **Explicit numeric tolerance.** A single documented `EPS` policy, passed or module-level,
  never a scatter of magic `1e-9`s. Every "are these equal / collinear / degenerate?"
  decision routes through named tolerance helpers.
- Document the **math** in comments (the formula / method / reference), not the syntax.
- Deterministic: same inputs → bit-identical outputs across runs.

---

## 4. Data model (proposed — confirm in the plan)

- `Vec2 { x, y }` — also used for points. Free functions: add, sub, scale, dot, cross
  (scalar z), len, len2, normalize, perp, lerp, rotate, angle, distance.
- **Segment** — a tagged value; **preserve true segment types**, do not flatten arcs to
  cubics (F7's "concentric arcs" case and offset fidelity depend on real arcs):
  - `Line   { p0, p1 }`
  - `Quad   { p0, p1, p2 }`
  - `Cubic  { p0, p1, p2, p3 }`
  - `Arc    { p0, p1, rx, ry, xAxisRotation, largeArc, sweep }` (SVG-style elliptical arc;
    keep an internal center-parameterization form for math).
- `Subpath { segments[], closed: bool }`.
- `Path { subpaths[] }` + a `fillRule: "nonzero" | "evenodd"`.
- Every segment supports the **kernel interface** (F1): `eval(t)`, `tangent(t)`,
  `normal(t)`, `length()` / `lengthTo(t)`, `bbox()`, `split(t)`, `nearestPoint(q)`,
  and pairwise `intersect(other)`. Implement per type; flatten to lines only as a last
  resort for ops that genuinely need it (rasterization, some boolean fallbacks), via
  **adaptive subdivision to a flatness tolerance**, never fixed step counts.

---

## 5. Notes on the hard items

- **F6 Boolean ops** is the robustness sink, and we've chosen the harder, higher-fidelity
  approach: **exact true-curve boolean ops** — no flattening of the topology. Pipeline:
  exact curve/curve intersection for every segment-type pair (line, quad, cubic, arc),
  then a winding graph built on the *real* segments, then region traversal by winding.
  This is the make-or-break item; budget for it accordingly. Degeneracy handling is the
  crux, not an afterthought — coincident/overlapping curves, tangential contact,
  endpoints lying on another curve, near-parallel grazes. Every intersection decision
  routes through the named ε policy (§3). Flattening is permitted only as a *last-resort
  numerical fallback* for an intersection that won't resolve in closed form, never as the
  primary representation.
- **F7 Nearest path→path** needs the "witness may be a sub-feature" contract designed
  up front: return `{ distance, a: Witness, b: Witness }` where a `Witness` is either a
  point (`{segIndex, t}`) or a parameter *interval* (`{segIndex, t0, t1}`) when a set of
  points of positive measure ties within ε.
- **F4 Rasterize** — implement the exact analytic coverage path as the reference
  (signed-area / scanline coverage accumulation, à la the FreeType smooth / font-rs
  approach), then supersampling as a simpler cross-check, then hybrid (e.g. analytic in x,
  a few samples in y). The two independent methods validate each other.
- **F9 Spiro** is the fidelity risk. SVG→spiro is curve *fitting* (approximate, lossy);
  spiro→SVG is solving the spiro clothoid/G2 system then fitting Béziers. Use libspiro's
  algorithm as the reference (ported, not depended on). Scope round-trip as
  "geometrically close within tolerance," not byte-exact. Support the FF control-point
  types (corner, G4, G2, left, right, and anchor/handle). If full fitting is too large
  for a first pass, ship spiro→Bézier first and mark SVG→spiro as a follow-up.

---

## 6. Public API shape

- Named ES6 exports, grouped by module (`path`, `svg`, `spiro`, `nearest`, `boolean`,
  `stroke`, `raster`). A convenience index re-exports the common surface.
- Functional style: `stroke(path, {width, cap, join, miterLimit})`,
  `union(a, b)`, `nearestPointToPath(q, path)`, `rasterize(path, {width, height, mode})`.
- Everything JSON-serializable (plain objects/arrays) so paths cross language and process
  boundaries trivially — important for cross-language conformance testing later.

---

## 7. Testing (core to the mission — this is the reference implementation)

- **SVG round-trip**: parse→serialize→parse is stable; fuzz with generated `d` strings.
- **Golden tests**: a corpus of `{input, op, expected}` cases in a **language-neutral JSON
  format**, so the exact same corpus can later drive the C++/Python/Rust ports. Treat the
  corpus as the real spec-enforcer.
- **Property-based tests**: e.g. `nearestPoint` distance ≤ distance to any sample;
  offset then offset-back ≈ identity within tolerance; boolean `A∪B` area ≥ `A` area;
  rasterized coverage of a shape ≈ its analytic area.
- **Cross-method checks**: analytic raster vs supersampled raster agree within ε;
  arc-length by closed form vs by adaptive integration agree.
- **Visual/raster diffs** for stroke/boolean/fill-between (render to a small buffer,
  compare coverage).
- Deterministic, fast, no network. State the chosen dev test runner in the plan.

---

## 8. Suggested phase order

0. Data model + `Vec2` + tolerance helpers.
1. **F0** SVG parse/serialize (unlocks test authoring).
2. **F1** kernel per segment (eval/tangent/normal/length/bbox/split/nearest/intersect).
3. **F4** a basic rasterizer early (supersample first) — invaluable for visual debugging.
4. **F2, F3** nearest-point-to-path, normals (fall out of the kernel cheaply).
5. **F4** exact analytic + hybrid AA.
6. **F5** offset / stroke-to-path.
7. **F6** boolean ops / cut.
8. **F7** nearest path-to-path.
9. **F8** fill-between.
10. **F9** spiro conversion (largely self-contained; can proceed in parallel once F0/F1 exist).

Each phase: implement → tests → brief note in `CHANGELOG.md`. Keep a running `TODO.md`.

---

## 9. Deliverables

- The library (ES6 modules) under a clear `src/` layout with the three-layer separation.
- A language-neutral golden-test corpus (JSON) + the JS test harness that runs it.
- `README.md` (usage), `DESIGN.md` (data model, tolerance policy, algorithm choices &
  references), `CHANGELOG.md`, `TODO.md`.
- Short doc comments citing the method/reference for every non-trivial algorithm.

---

## 10. Resolved decisions (locked)

1. **Boolean/cut engine → exact true-curve ops.** Winding graph on real segments; no
   flattening of topology. Degeneracy handling is the crux (see §5). Flattening only as a
   last-resort numerical fallback for an unresolvable intersection.
2. **Spiro → spiro→Bézier first.** Ship the solver→Bézier direction in v1; defer the lossy
   SVG→spiro fitting to a follow-up phase.
3. **Fill rule → carried on `Path`.** Ops and rasterization read `path.fillRule` by
   default, with a per-call override.
4. **Construction → functional constructors only.** Pure factories returning immutable
   values (`path(...)`, `subpath(...)`, `line/quad/cubic/arc(...)`). No mutable builder —
   keeps the concept count low and the port clean.

### Still open
- Package/module name (provisional: `@geo/paths`).
```

---

### Key design decisions I baked in (override any of these)

- **Zero-dependency, everything explicit** — because this is a reference impl bound for transpilation.
- **True arcs preserved as a first-class segment type** (not flattened to cubics) — driven by your "concentric arcs" nearest-path case and offset fidelity.
- **Immutable value objects + pure functions** — pins down the value/reference-semantics divergence before it becomes N different bugs in N languages.
- **A language-neutral JSON golden-test corpus** as the real spec — so the exact same tests later validate the C++/Python/Rust ports.
