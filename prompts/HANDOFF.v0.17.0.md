# Handoff — `@geo/paths` v0.17.0 (2026-08-06)

Written to survive a context flush. Read this, then `TODO.md` (the plan), then `DESIGN.md`
(the *why*). Those two are the source of truth — this file is only what lives outside them:
session context, working conventions, and exactly what to do next.

**State:** `main` @ `4c5f447`, version 0.17.0, **985 tests passing** (`npm test`).
Everything is committed. Nothing is in flight.

---

## 1. Orientation in 60 seconds

`@geo/paths` is a 2D path-geometry library that is *also* the reference implementation for
a multi-language effort — its algorithms will be re-expressed in a DSL and transpiled to
C++/Python/Rust. That dual role drives most design choices and is the reason for:

- **Layering, enforced by smoke tests.** `core/` (portable kernel) ← `io/`, `raster/`,
  `spiro/`, `shapes/`, `shade/`. `svg/` is **quarantined**: it needs jsdom, does *not*
  port, and is reachable only via the `@geo/paths/svg` subpath export — nothing else
  imports it, including `src/index.js`.
- **A language-neutral golden corpus** in `tests/corpus/*.json`, executed by
  `tests/corpus.test.js`. It encodes SVG `d` strings in and *observables* out — **zero
  structural geometry**. That is deliberate and load-bearing: it is why two data-model
  changes this session cost nothing to migrate. **Protect this property.**
- `switch` on a type discriminant, functional constructors, immutable-by-convention plain
  data ("always a copy"), one tolerance policy in `core/tolerance.js`.

**Conventions:** phase numbers track *execution order* and get renumbered; feature IDs
(F0…F22) never move. Version = `0.<last completed phase>.0`. Commits are phase-scoped with
a prose body explaining *why*, ending with the `Co-Authored-By` / `Claude-Session`
trailers (see `git log` for the house style).

---

## 2. What this session built (phases 13 → 17)

| Commit | Phase | What |
|---|---|---|
| `3d38816` | 13 (F14), 13.5 (F21), 14 N1–N3 (F15) | affine transforms; explicit closing segment; SVG host layer |
| `18983f9` `8f5d21f` | 13.6 (F22) | typed geometry attributes; D-B resolved |
| `a1bfc93` | 14 N4–N9 (F15) | CSS cascade, instance tree, shapes→paths, document API |
| `cd62e95` | 15 (F16) | vector emboss & specular shading |
| `559672e` `67cc7ca` | 16 (F12) | shape primitives + 89-glyph variable stroke alphabet |
| `3f8fe95` `4c5f447` | 17 (F13) | support points, convex hull, bounding volumes, shape search |

Branch `spike/vertex-model` holds the **deferred** explicit-vertex prototype plus
`docs/spike-vertex-model.md`. Do not merge it; see §4.

---

## 3. Decisions made this session that are NOT obvious from the code

These were argued through with the user. Do not silently re-litigate them.

**jsdom is an accepted dependency** (user's call, 2026-08-05) after being shown it ends the
zero-dependency claim and will not port. Mitigated by the subpath export + quarantine
tests. The *kernel* is still dependency-free and a test proves it.

**F21 — the closing segment is explicit.** A closed subpath's segments form the whole loop;
`Z` materializes a real segment at parse time. This exists so a loop can be closed by a
*curve* (`Z` only draws straight lines) and so the closing junction can carry attributes.
`closingChord` and three duplicate `boundarySegments` helpers are gone. `validatePath`
replaced them and is the guard.

**F22 — typed attributes, and `meta`'s contract sharpened.** The *type* is the covariance
class (how a value behaves under a map), not a storage width. Values are self-describing
`{type, value, propagate}` inline — a tagged union ports to a Rust enum; a global registry
does not. Two rules the typing gets right that hand-rolling forgets: an **area** scales by
|det| under *any* affine (no similarity needed, unlike a length), and a **side** flips
under a mirror. `LENGTH_META_KEYS`/`transformMeta` were **deleted**: untyped `meta` is now
carried verbatim and never rescaled, because an untyped number cannot be transformed
correctly.

**D-B is resolved**: interior side is a `side`-typed attribute (`interiorSideOf`,
`withInteriorSide`, `outwardSign`, `offsetPath(…, {outward:true})`). For a *closed* subpath
it is derived from signed area and **geometry outranks any stored tag**; only an open
subpath reads the carried value. Note `outwardNormalSign` (own winding) and
`awayFromFillSign` (probes the fill) **disagree on holes** — that is intentional and
documented in `shade/emboss.js`.

**Shape search is similarity + optional mirror, not affine** (user's call). Under a general
affine an "angle tolerance" would be meaningless. Suppression is on the **image**, not the
transform — a square's four self-symmetries otherwise report one find as four.

---

## 4. Open decisions

**D-A — there is no vertex type. UNRESOLVED, and Phase 19 needs it.**
A Path is subpaths of *segments*; junctions are implicit and only `nodeNormals` names them.
"Point indexes", "fractional point indexes" and "metadata on vertices" all presuppose a
first-class vertex the model lacks.

**Standing recommendation (mine, endorsed by the vertex spike):** keep vertices implicit and
address them by **node index**, reusing `nodeNormals`' existing index order (it already
handles closed-subpath wrap). No data-model change, no new port surface. Consequence:
junction metadata attaches to the segment that *starts* at that junction.

The vertex spike (branch `spike/vertex-model`, `docs/spike-vertex-model.md`) measured this:
`resolveSegment` costs ~5 % on the tightest real op and 0 % on booleans; the corpus is
model-independent; **22 files walk `sp.segments`**, so the vertex model is a *storage and
editing* model, not an algorithmic one. Two of its three original motivations were already
delivered (closing chord by F21, discontinuity detection by `validatePath`). Verdict:
**defer**; revisit when vertex-domain attributes or per-junction continuity constraints
become load-bearing rather than anticipated.

**Confirm D-A with the user before building Phase 19's Q1 locators** — it is one sentence
("node indices over the current model, per the spike?") and it shapes the whole API.

---

## 5. Hard-won lessons — apply these, they cost real time

**⚠ The performance rule, learned three times.** *Nothing called inside a candidate/verify
loop may re-derive whole-path state.*

- F16 emboss: sized a scan from `FLATNESS` (1e-3) → 40,000 samples of a square, all spent
  re-running arc-length quadrature. **4000 ms → 20 ms.**
- F13 `searchShape`/`fitWithin`: called `pointAtLength`, which re-measures the whole path
  per call. **78 s → 22 ms** after sampling each path once into a grid.
- F13 `boundingTrapezoid`: recomputed supporting lines inside the slope-pair loop instead
  of once per slope. **47 s → <1 s**, identical answers.

`pointAtLength` and `pathLength` re-measure. Hoist. Size scans by *segment count* or by
what the scan actually resolves, not by a length tolerance.

**Tests that check the design claim, not just the output.** The glyph axis-sensitivity
sweep ("a glyph claiming sensitivity to an axis must move when that axis moves", comparing
a digest of *every control point* — a bounding box misses `E`'s crossbar sliding) found
three defects a visual check would have passed: `sSpine` ignored its `sharpness` argument,
`a` computed its waist and discarded it, `Z` claimed a sensitivity it does not have.
Similarly F16's `tilingError` corpus observable caught two partition bugs. **Look for the
observable that would expose the claim being false.**

**My own arithmetic is the least reliable part.** Several test/corpus expectations I
*guessed* were wrong while the code was right: an L-shape's hull is a pentagon (82) not the
enclosing square; two diagonal squares hull to a band of area 44; a cubic's extreme; a
triangle's circumradius. **Derive golden values (brute force, closed form) — never guess
them.** Corpus values especially.

**Some failures are correct behaviour meeting a wrong premise.** A horizontal light leaves
three sides of a square equally lit, so adjacent ones *should* merge into one band. A
symmetric template has no canonical correspondence, only a canonical image. Check the
premise before "fixing" the code.

**Known precision floor:** an exact semicircle is the worst case for SVG's endpoint arc
parameterization (`arcCenter` recovers the centre through a vanishing square root), so
~1e-16 of endpoint noise becomes ~1e-7 of position. Circles/ellipses from `<circle>` land
exactly there. Do not chase it; use a tolerance that respects it.

---

## 6. What to do next — the user's instruction, verbatim in intent

> "get the fit.html demo out of the way so we can close out L7 fully, then commit, and
> proceed straight into finishing the remaining major phases, in the most efficient order
> you determine at that time."

The user is an expert; they want peer-level reasoning, honest pushback, and a plainly
stated recommendation over a survey. They explicitly do not want unnecessary stopping —
stop only for a genuinely blocking question, three consecutive failed fix attempts, or
completion. They like: tests run before claiming done, docs updated before ticking a box,
and limitations named rather than buried.

### Step 1 — `examples/fit.html` (closes Phase 17 L7)

The only outstanding Phase 17 item. Follow the existing demo pattern exactly:

- Structure/skeleton: copy `examples/emboss.html` or `examples/shapes.html`.
- Helpers: `examples/common/{render,stage,ui,geom}.js`. `makePanel` uses **`id`** (not
  `key`), types `toggle|slider|select|button|readout|group`, and `panel.get/set/setReadout`.
  There is **no textarea control** — hand-roll one with the `dfield` class (see
  `playground.html`).
- Palette names: `palette.primary|secondary|ink|muted|witness|danger` (there is **no**
  `palette.accent` — I tripped on that).
- `view.toScreen(p)` / `view.toWorld(p)` for coordinate mapping.
- Register a card in `examples/index.html` (the `demos` array).
- Add a test that the demo's sample shapes parse and behave — see the precedents in
  `tests/examples.test.js` and the emboss-samples test in `tests/shade/emboss.test.js`.
  This is how a broken sample gets caught without opening a browser.

Content: draw a shape with its convex hull, `boundingCircle`, `boundingRect`,
`boundingSquare`, `boundingEllipse`, `boundingRoundRect`, `boundingTrapezoid` toggleable;
plus a `searchShape` panel (place a motif a few times, show the found transforms) and a
`fitWithin` demo. Report areas and, for the ellipse, `iterations`/`reason`.

Then: tick L7 in `TODO.md`, note the demo in `CHANGELOG.md` under 0.17.0, commit.

### Step 2 — remaining phases, in this order

My determination, with reasons:

**Phase 19 (F18) — vertex insertion & crop. FIRST.**
Confirm **D-A** first (§4). It establishes node-index addressing that Phases 18-P2 and 21
both want, and it delivers the editing operations the user originally asked for. Note the
user *corrected* me on this: the direction-based locator is **shape-preserving** — it picks
an on-path point, differing only in *how* it chooses which side and how far along. It is
**one** function with several locator modes, not a shape-preserving and a shape-changing
pair. `Q4 crop` also completes the remainder of Phase 18's P3 (setting `interiorSide` when
an operation opens a closed path).
**Fold Phase 18's P2 into this phase** — it is one item and it depends on the same decision.

**Phase 21 (F20) — path cleanup. SECOND.**
Small, independently valuable, and uses the node addressing from 19. `mergeByDistance` is
natively a junction operation. Also supplies the `weld` primitive Phase 20's R3 wants.

**Phase 20 (F19) — path-along-path & markers. LAST.**
The largest remaining chunk, and it benefits from 21's welding existing. R2 (corner
handling) is the genuine difficulty: at a **convex** corner the outer side stretches and
the map is not injective on the inner side; at a **concave** corner the inner offset
self-intersects. Budget for that, and reuse F6 union for overlap removal rather than
re-deriving it.

**Phase 18 (F17)** is otherwise **already done**: P1 and P4 were subsumed by F22's
`outAttrs` and the boolean/cut policy; P3 is resolved in mechanism (D-B) with only the
"set it at the remaining producers" part outstanding, which `crop` completes.

### Working rhythm that has been productive

Per item: implement → write tests that would catch the claim being false → run → fix →
update `TODO.md`/`DESIGN.md`/`REFERENCE.md`/`CHANGELOG.md` → tick the box → commit at a
phase or sub-phase boundary. Add a corpus file per phase with **derived** expectations.
Add a layering smoke test for any new `src/` directory. Bump the version at phase
completion.

---

## 7. Gotchas that will bite immediately

- `npm test` runs everything; a single file is `node --test tests/path/to/x.test.js`.
  Full suite ≈ 10 s. `tests/core/fit.test.js` alone ≈ 1.3 s.
- **Layering test regex**: import scanners must be anchored to real import/export
  statements (`/^\s*(?:import|export)\b[^\n]*?\bfrom\s+['"]([^'"]+)['"]/gm`). A bare
  `from '…'` pattern matches prose inside doc comments — that happened.
- Closed subpaths must carry their whole loop (F21). Hand-built test fixtures that declare
  `closed: true` over three sides of a square are now *invalid*; `validatePath` catches it.
- `stroke()`/`offsetPath()` are local: the raw inward offset self-intersects and
  `simplify` keeps spurious corner slivers. To get a band inside a boundary use
  `P ∩ stroke(∂P, 2w)` (see `shade/emboss.js`), not erode-and-subtract.
- `applySlant` in the font layer **refuses arcs** on purpose — a sheared arc is not an arc,
  which is why glyph curves are cubics.
- The alphabet's tests verify structure, not aesthetics. They prove `A` is a valid path in
  its box that strokes cleanly; they cannot prove it looks like an *A*.
  `examples/shapes.html` is where a human checks that.
