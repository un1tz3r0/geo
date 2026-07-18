# Handoff Instructions — JS Path Geometry Library

Use these to kick off planning + implementation from `js-path-kernel.md`. The brief is
the *what*; this is the *how we start*.

## What to hand over

1. **`prompts/js-path-kernel.md`** — the full brief (scope, constraints, data model,
   hard-item notes, testing, phasing, locked decisions).
2. This file.

## Locked decisions (do not re-litigate; §10 of the brief)

- Boolean/cut engine: **exact true-curve ops** — degeneracy handling is the make-or-break.
- Spiro: **spiro→Bézier first**; SVG→spiro deferred.
- Fill rule: **carried on `Path`**, per-call override.
- Construction: **functional constructors only**, no mutable builder.
- Zero runtime deps; ES6 modules; f64 throughout; immutable value objects; three-layer
  separation (kernel / I/O / raster) with the kernel importing neither of the others.

Still open: package name (provisional `@geo/paths`).

## Workflow this project runs under (the `test-driven-devel` skill)

Before writing any implementation code, the implementer must:

1. **Produce a PLAN first** (plan mode) — module graph, phase order, the data model, and
   the signatures of the public API and the geometry kernel. Get it approved before coding.
2. **Create `TODO.md`** from the approved plan — a markdown checklist, tasks + subtasks
   with brief descriptions. Work items one at a time; check each off when complete.
3. **No item is "done" until documented AND tested-passing** — tests in `tests/` (smoke
   test at minimum), docs in `docs/`/`README.md`/`DESIGN.md`/`REFERENCE.md` as
   appropriate. Roughly 1/5–1/3 of feature time on tests; don't chase every edge case.
4. **On repeated failure**: at most 3 attempts without forward progress on the same
   problem, then stop and check in.

Also maintain `DESIGN.md` (data model, tolerance policy, algorithm choices + references)
and a dated `CHANGELOG.md`.

## First response expected from the implementer

A **plan**, not code. It should contain:

- Proposed `src/` module layout with the kernel/IO/raster split.
- The confirmed data-model types and the kernel interface signatures (per §4 of the brief).
- Public API surface (function signatures) for at least phases 0–2.
- Chosen dev test runner and the JSON golden-corpus format.
- Phase order (start from the brief's §8) with the first `TODO.md` milestone broken out.
- Any deviations from the brief, called out explicitly with rationale.

## Acceptance gate for the plan

- Three-layer separation is real (kernel imports nothing from IO/raster).
- Tolerance (`EPS`) policy is centralized and named, not scattered.
- The golden corpus is language-neutral JSON (it must outlive JS and drive future ports).
- The true-curve boolean approach names its degeneracy cases (coincident/overlapping
  curves, tangency, endpoint-on-curve, near-parallel graze).
- Arcs are a first-class segment type, not pre-flattened to cubics.

## Starting order

Phase 0 (data model + `Vec2` + tolerance helpers) → **F0** SVG parse/serialize (unlocks
test authoring) → **F1** kernel → a basic supersample rasterizer early for visual
debugging. Everything else follows the brief's §8.
