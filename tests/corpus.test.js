// Golden-corpus runner.
//
// Loads every tests/corpus/*.json file and executes each case: `op` selects an operation,
// `input` (+ optional `args`) feeds it, and the result is compared to `expected` (numbers
// within `tol`, everything else exactly). This corpus is language-neutral by design — the
// same JSON files are intended to drive the future C++/Python/Rust ports, so keep the op
// contract simple and the data plain.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { parsePath, serializePath } from '../src/io/svg.js';
import { arcLength, boundingBox } from '../src/core/segment.js';
import { intersectSegments } from '../src/core/intersections.js';
import { cutPath } from '../src/core/cut.js';
import { windingAt, containsPoint } from '../src/core/winding.js';
import { nearestPointToPath } from '../src/core/nearest.js';
import { nearestPathToPath, isIntervalWitness } from '../src/core/distance.js';
import { samplePath, pathLength as pathLengthOf } from '../src/core/sample.js';
import { pathBoundingBox, path } from '../src/core/path.js';
import { booleanPath, simplify } from '../src/core/boolean.js';
import { pathArea } from '../src/core/area.js';
import { fillBetween, areaBetween } from '../src/core/between.js';
import { filletPath, chamferPath } from '../src/core/corner-ops.js';
import { unfilletPath, findFillets } from '../src/core/unfillet.js';
import { unstroke, fillRegions } from '../src/core/unstroke.js';
import { spiroToPath } from '../src/spiro/spiro.js';
import { pathToSpiro } from '../src/spiro/fit.js';
import { offsetPath } from '../src/core/offset.js';
import { stroke } from '../src/core/stroke.js';
import { rasterize } from '../src/raster/rasterize.js';
import { attr, reverseAttributes } from '../src/core/attributes.js';
import { transformAttribute } from '../src/core/affine.js';
import { interiorSideOf } from '../src/core/area.js';
import { parseDocument, documentPaths } from '../src/svg/document.js';
import { dotAt, isoNormalAngles, lightVector } from '../src/shade/lighting.js';
import { bevelBand, embossPath } from '../src/shade/emboss.js';
import * as Shapes from '../src/shapes/index.js';
import { supportPointOfPath, convexHull, convexHullPoints } from '../src/core/hull.js';
import {
  boundingCircle,
  boundingRect,
  boundingSquare,
  boundingTrapezoid,
  boundingRoundRect,
} from '../src/core/fit.js';
import { searchShape } from '../src/core/search.js';
import { resolveLocator, insertPointAt, crop, nodeCount } from '../src/core/edit.js';
import { mergeByDistance, dissolveDegenerate, adjustResolution, cleanPath } from '../src/core/clean.js';
import { linearizePath } from '../src/core/linearize.js';
import { nearestPoint, pointAt as segPointAt } from '../src/core/segment.js';
import { transformPath, composeAll, translation, rotation, scaling } from '../src/core/affine.js';
import { strokeSpace, fromPlane } from '../src/warp/strokespace.js';
import { pathAlongPath } from '../src/warp/along.js';
import { applyMarkers, markerSites, nodeAngle } from '../src/warp/markers.js';

const here = dirname(fileURLToPath(import.meta.url));
const corpusDir = join(here, 'corpus');

// How far a refit strayed from the curve it replaced.
function refitDeviation(input, args) {
  const want = parsePath(input);
  const got = adjustResolution(linearizePath(want, args.flatten), args);
  let worst = 0;
  for (const sp of got.subpaths) {
    for (const seg of sp.segments) {
      for (let k = 0; k <= 12; k++) {
        const q = segPointAt(seg, k / 12);
        let best = Infinity;
        for (const wsp of want.subpaths) {
          for (const wseg of wsp.segments) best = Math.min(best, nearestPoint(wseg, q).dist);
        }
        worst = Math.max(worst, best);
      }
    }
  }
  return worst;
}

// F19 helpers: the pattern arrives as `input`, the spine as `args.other`.
const alongPath = (input, args) => {
  const { other, ...opts } = args;
  return pathAlongPath(parsePath(input), parsePath(other), opts);
};
const markersOf = (input, args) => {
  const { marker, roles = ['start', 'mid', 'end'], ...opts } = args;
  const m = parsePath(marker);
  return applyMarkers(parsePath(input), Object.fromEntries(roles.map((r) => [r, m])), opts);
};

const countSegments = (p) => p.subpaths.reduce((n, sp) => n + sp.segments.length, 0);

// One dispatcher for the cleanup ops that share a result shape.
function cleanOp(input, args) {
  const p = parsePath(input);
  switch (args.op) {
    case 'merge':
      return mergeByDistance(p, args.tolerance, args);
    case 'dissolve':
      return dissolveDegenerate(p, args);
    default:
      return cleanPath(p, args);
  }
}

// Corpus shape constructions, dispatched by name so a case reads as data.
function shapeFrom(name, args = {}) {
  switch (name) {
    case 'regularPolygon':
      return Shapes.regularPolygon(args.n, args);
    case 'roundedPolygon':
      return Shapes.roundedPolygon(args.n, args);
    case 'star':
      return Shapes.star(args.points, args);
    case 'spiral':
      return Shapes.spiral(args);
    case 'plus':
      return Shapes.plus(args);
    case 'cross':
      return Shapes.cross(args);
    case 'arrow':
      return Shapes.arrow(args);
    case 'chevron':
      return Shapes.chevron(args);
    case 'brace':
      return Shapes.brace(args);
    default:
      throw new TypeError(`corpus: unknown shape ${name}`);
  }
}

// The first segment of the first subpath of a parsed `d` string.
const firstSeg = (d) => parsePath(d).subpaths[0].segments[0];

const withRule = (d, rule) => (rule ? path(parsePath(d).subpaths, { fillRule: rule }) : parsePath(d));

// Boolean corpus case: input = A's `d`, args = { other, boolOp, fillRule?, otherFillRule? }.
function corpusBoolean(input, args) {
  return booleanPath(withRule(input, args.fillRule), withRule(args.other, args.otherFillRule), args.boolOp);
}

// Registry of corpus operations. Each takes (input, args) and returns a comparable value.
const OPS = {
  'svg.canonical': (input) => serializePath(parsePath(input)),
  // F22. The covariance table as data: `input` names the type, `args.value` is the value
  // and `args.matrix` the map. `null` means the map destroyed the value's meaning and the
  // attribute is dropped rather than guessed. This is the part of F22 the DSL port must
  // reproduce exactly, so it belongs in the language-neutral corpus rather than only in
  // the JS tests.
  'attributes.transform': (input, args) => {
    const got = transformAttribute(attr(input, args.value), args.matrix);
    return got === undefined ? null : got.value;
  },
  'attributes.reverse': (input, args) =>
    reverseAttributes({ a: attr(input, args.value) }).a.value,
  'path.interiorSide': (input) => interiorSideOf(parsePath(input).subpaths[0]),
  // F15. The document layer needs a host DOM and does not itself port, but its
  // *semantics* do: a C++ port would use a different XML parser and must still resolve
  // the same cascade, the same viewports and the same paths. These cases pin that down.
  'svgdoc.paths': (input, args) =>
    documentPaths(parseDocument(input, args ?? {})).map((it) => serializePath(it.path)),
  'svgdoc.style': (input, args) => {
    const doc = parseDocument(input, {});
    const inst = doc.instances.find((i) => i.element.getAttribute('id') === args.id);
    return inst === undefined ? null : inst.style[args.prop] ?? null;
  },
  'svgdoc.instanceCount': (input) => parseDocument(input, {}).instances.length,
  // F16. The lighting model is closed form and the banding is exact, so both are pinned
  // as numbers rather than as pictures. `tilingError` is the load-bearing one: the bands
  // must *partition* the ribbon, which is what catches both double-counting at corners
  // and sectors leaking across a thin wall into another boundary's band.
  // F12. Constructions are exact, so they are pinned as numbers: areas and advances,
  // not pictures. The glyph cases lock the *metrics* — a redraw may change a curve, but
  // an advance or a bounding box changing is a layout regression.
  // F13. Exact fitters get exact expectations; the two iterative ones are pinned on cases
  // where the answer is known in closed form (a triangle's minimal trapezoid is the
  // triangle; a zero-radius round rect is the rectangle).
  // F18. Locators are pinned by the point they resolve to — the observable a caller
  // actually uses — and crop by its serialized `d`, which catches a wrong span, a wrong
  // direction and a lost segment in one value.
  // F20. Cleanup is pinned by its serialized `d` wherever the answer is exact, and by
  // segment counts and deviation where it is a budgeted approximation.
  'clean.mergeD': (input, args) =>
    serializePath(mergeByDistance(parsePath(input), args.tolerance, args)),
  'clean.dissolveD': (input, args) => serializePath(dissolveDegenerate(parsePath(input), args)),
  'clean.resolutionD': (input, args) => serializePath(adjustResolution(parsePath(input), args)),
  'clean.resolutionLength': (input, args) => pathLengthOf(adjustResolution(parsePath(input), args)),
  'clean.resolutionArea': (input, args) => Math.abs(pathArea(adjustResolution(parsePath(input), args))),
  'clean.resolutionSegments': (input, args) => countSegments(adjustResolution(parsePath(input), args)),
  'clean.cleanD': (input, args) => serializePath(cleanPath(parsePath(input), args)),
  'clean.flattenRefitSegments': (input, args) =>
    countSegments(adjustResolution(linearizePath(parsePath(input), args.flatten), args)),
  'clean.flattenRefitD': (input, args) =>
    serializePath(adjustResolution(linearizePath(parsePath(input), args.flatten), args)),
  // The contract is "the refit stays inside the budget", not a particular deviation:
  // pinning the exact number would fire on any legitimate improvement to the fitter.
  'clean.refitWithinBudget': (input, args) => refitDeviation(input, args) <= args.tolerance,
  'clean.flattenRefitDeviation': (input, args) => refitDeviation(input, args),
  // ── F19 — path along a path, and markers (Phase 20) ────────────────────────
  // The spine is a second `d` string in `args.other`, matching the convention the boolean
  // and distance cases already use for a second path.
  'warp.alongSubpaths': (input, args) => alongPath(input, args).subpaths.length,
  'warp.alongLength': (input, args) => pathLengthOf(alongPath(input, args)),
  'warp.alongArea': (input, args) => Math.abs(pathArea(alongPath(input, args))),
  'warp.alongMaxX': (input, args) => pathBoundingBox(alongPath(input, args)).maxX,
  'warp.alongClosed': (input, args) => alongPath(input, args).subpaths.every((sp) => sp.closed),
  'warp.alongD': (input, args) => serializePath(alongPath(input, args)),

  'warp.spaceLength': (input) => strokeSpace(parsePath(input)).length,
  'warp.cornerCount': (input, args) => strokeSpace(parsePath(input), args).corners.length,
  'warp.cornerTurn': (input, args) =>
    strokeSpace(parsePath(input), args).corners[args?.index ?? 0].turn,
  'warp.overRadius': (input, args) => strokeSpace(parsePath(input)).injectivity(args.v).overRadius,
  'warp.roundTrip': (input) => {
    // The map's own consistency as one number: the worst round-trip error over a grid.
    const space = strokeSpace(parsePath(input));
    let worst = 0;
    for (let i = 0; i <= 8; i++) {
      for (const v of [-4, 0, 3]) {
        const u = (space.length * i) / 8;
        const back = fromPlane(space, space.toPlane(u, v));
        worst = Math.max(worst, Math.abs(back.u - u), Math.abs(back.v - v));
      }
    }
    return worst;
  },

  'warp.markerCount': (input, args) => markersOf(input, args).subpaths.length,
  'warp.markerRoles': (input) =>
    markerSites(parsePath(input))
      .map((s) => s.role)
      .join(','),
  'warp.markerAngle': (input, args) => nodeAngle(markerSites(parsePath(input))[args.index].node),
  'warp.markerMaxX': (input, args) => pathBoundingBox(markersOf(input, args)).maxX,

  'clean.subpathCount': (input, args) => cleanOp(input, args).subpaths.length,
  'clean.closed': (input, args) => cleanOp(input, args).subpaths[0].closed,
  'edit.locate': (input, args) => resolveLocator(parsePath(input), args.locator).point,
  'edit.nodeCount': (input) => nodeCount(parsePath(input).subpaths[0]),
  'edit.insertD': (input, args) => serializePath(insertPointAt(parsePath(input), args.locator)),
  'edit.insertLength': (input, args) =>
    pathLengthOf(insertPointAt(parsePath(input), args.locator)),
  'edit.cropD': (input, args) =>
    serializePath(crop(parsePath(input), args.from, args.to, args.opts ?? {})),
  'edit.cropLength': (input, args) =>
    pathLengthOf(crop(parsePath(input), args.from, args.to, args.opts ?? {})),
  'edit.cropSide': (input, args) => {
    const got = crop(parsePath(input), args.from, args.to, args.opts ?? {});
    return got.subpaths.length ? interiorSideOf(got.subpaths[0]) : null;
  },
  'fit.support': (input, args) => supportPointOfPath(parsePath(input), { x: args.dx, y: args.dy }).point,
  'fit.hullArea': (input) => Math.abs(pathArea(convexHull(parsePath(input), { tolerance: 1e-6 }))),
  'fit.hullPoints': (input) => convexHullPoints(parsePath(input), { tolerance: 1e-6 }).length,
  'fit.circleRadius': (input) => boundingCircle(parsePath(input), { tolerance: 1e-6 }).radius,
  'fit.rectArea': (input) => boundingRect(parsePath(input), { tolerance: 1e-6 }).area,
  'fit.squareSize': (input) => boundingSquare(parsePath(input), { tolerance: 1e-6 }).size,
  'fit.trapezoidArea': (input) => boundingTrapezoid(parsePath(input), { tolerance: 1e-6 }).area,
  'fit.roundRectArea': (input, args) =>
    boundingRoundRect(parsePath(input), { tolerance: 1e-6, radius: args.radius }).area,
  'fit.searchCount': (input, args) => {
    const tpl = parsePath(input);
    const subpaths = [];
    for (const pl of args.placements) {
      const m = composeAll([
        translation(pl.tx, pl.ty),
        rotation(pl.angle ?? 0),
        scaling((pl.mirror ? -1 : 1) * (pl.scale ?? 1), pl.scale ?? 1),
      ]);
      subpaths.push(...transformPath(tpl, m).subpaths);
    }
    const target = { subpaths, fillRule: 'nonzero' };
    return searchShape(target, tpl, {
      scaleRange: args.scaleRange ?? [0.4, 4],
      mirror: args.mirror === true,
      maxDeviation: 0.05,
    }).matches.length;
  },
  'shapes.area': (input, args) => Math.abs(pathArea(shapeFrom(input, args))),
  'shapes.length': (input, args) => pathLengthOf(shapeFrom(input, args)),
  'shapes.segments': (input, args) =>
    shapeFrom(input, args).subpaths.reduce((n, sp) => n + sp.segments.length, 0),
  'shapes.d': (input, args) => serializePath(shapeFrom(input, args)),
  'shapes.advance': (input, args) => Shapes.glyph(input, (args ?? {}).axes ?? {}).advance,
  'shapes.glyphBox': (input, args) => pathBoundingBox(Shapes.glyph(input, (args ?? {}).axes ?? {}).path),
  'shapes.textAdvance': (input, args) => Shapes.textMetrics(input, args ?? {}).advance,
  'shapes.missing': (input, args) => Shapes.textMetrics(input, args ?? {}).missing,
  'shade.dot': (input, args) =>
    dotAt(args.psi, args.alpha, lightVector(args.azimuth, args.elevation)),
  'shade.iso': (input, args) =>
    isoNormalAngles(args.level, args.alpha, lightVector(args.azimuth, args.elevation)).sort(
      (a, b) => a - b,
    ),
  'shade.bandArea': (input, args) => Math.abs(pathArea(bevelBand(parsePath(input), args.width))),
  'shade.bandCount': (input, args) => embossPath(parsePath(input), args).regions.length,
  'shade.tilingError': (input, args) => {
    const got = embossPath(parsePath(input), args);
    const total = got.regions.reduce((s, r) => s + Math.abs(pathArea(r.path)), 0);
    return total - Math.abs(pathArea(got.band));
  },
  'kernel.arcLength': (input) => arcLength(firstSeg(input)),
  'kernel.boundingBox': (input) => boundingBox(firstSeg(input)),
  'path.windingAt': (input, args) => windingAt(parsePath(input), args.q),
  'nearest.pathPoint': (input, args) => nearestPointToPath(args.q, parsePath(input)),
  'path.sample': (input, args) => samplePath(parsePath(input), args),
  'path.contains': (input, args) => containsPoint(parsePath(input), args.q, args.fillRule),
  // F7. Distance is a portable observable; the witness *addresses* (segIndex/t) are not
  // fully portable when a tie is resolved differently, so cases assert the distance and
  // whether the tie widened to an interval.
  'nearest.pathDistance': (input, args) =>
    nearestPathToPath(parsePath(input), parsePath(args.other), args.opts).distance,
  'nearest.pathWitnessKind': (input, args) => {
    const hit = nearestPathToPath(parsePath(input), parsePath(args.other), args.opts);
    return isIntervalWitness(hit.a) && isIntervalWitness(hit.b) ? 'interval' : 'point';
  },
  'raster.coverage': (input, args) => rasterize(parsePath(input), args),
  'raster.coverageSum': (input, args) =>
    rasterize(parsePath(input), args).data.reduce((a, b) => a + b, 0),
  // F6. Both segments given as single-segment `d` strings (input = A, args.other = B).
  'segments.intersect': (input, args) => intersectSegments(firstSeg(input), firstSeg(args.other)),
  // Cut piece counts are geometry-determined (unlike offset subdivision counts) and
  // therefore portable corpus observables.
  'cut.segmentCounts': (input, args) =>
    cutPath(parsePath(input), parsePath(args.other)).subpaths.map((sp) => sp.segments.length),
  // F6. Boolean expectations are region observables (containment, subpath counts,
  // coverage) — the rechained boundary's segment order/count is not portable. Input
  // fill rules default to nonzero; override with args.fillRule / args.otherFillRule.
  'boolean.contains': (input, args) =>
    containsPoint(corpusBoolean(input, args), args.q),
  'boolean.subpathCount': (input, args) => corpusBoolean(input, args).subpaths.length,
  'boolean.coverageSum': (input, args) =>
    rasterize(corpusBoolean(input, args), args.raster).data.reduce((a, b) => a + b, 0),
  // F6 simplify (self-union); same region-observable rule, args (incl. fillRule) optional.
  'simplify.contains': (input, args) => containsPoint(simplify(withRule(input, args.fillRule)), args.q),
  'simplify.subpathCount': (input, args = {}) => simplify(withRule(input, args.fillRule)).subpaths.length,
  'simplify.coverageSum': (input, args) =>
    rasterize(simplify(withRule(input, args.fillRule)), args.raster).data.reduce((a, b) => a + b, 0),
  // F8. Area and fill-between are exact geometric observables, fully portable.
  'path.area': (input) => pathArea(parsePath(input)),
  'between.area': (input, args) => areaBetween(parsePath(input), parsePath(args.other), args.opts),
  'between.subpathCount': (input, args) =>
    fillBetween(parsePath(input), parsePath(args.other), args.opts).subpaths.length,
  'between.contains': (input, args) =>
    containsPoint(fillBetween(parsePath(input), parsePath(args.other), args.opts), args.q),
  // F10 corner treatments. Areas and containment are portable; segment counts are only
  // used where they are geometry-determined (one arc per rounded corner).
  'fillet.area': (input, args) => pathArea(filletPath(parsePath(input), args)),
  'fillet.arcCount': (input, args) =>
    filletPath(parsePath(input), args).subpaths.reduce(
      (n, sp) => n + sp.segments.filter((s) => s.type === 'arc').length,
      0,
    ),
  'chamfer.area': (input, args) => pathArea(chamferPath(parsePath(input), args)),
  'unfillet.deviation': (input, args) => {
    // Round-trip observable: how far the un-filleted result strays from the original.
    const original = parsePath(input);
    const back = unfilletPath(filletPath(original, args), args);
    let worst = 0;
    for (const pair of [
      [original, back],
      [back, original],
    ]) {
      for (const s of samplePath(pair[0], { count: 100 })) {
        worst = Math.max(worst, nearestPointToPath(s.point, pair[1]).dist);
      }
    }
    return worst;
  },
  'unfillet.acceptedCount': (input, args) => findFillets(parsePath(input), args).filter((f) => f.ok).length,
  // F11 centerline recovery. Two families, and the distinction is the point of the phase:
  // `unstroke.*` reads a filled outline as given (so a shape that is not a stroke can be
  // pinned as *refused*, with its reason), while `unstroke.roundTrip*` strokes the input
  // first and then inverts it — the observable being how much of the original survives the
  // round trip. Recovered geometry itself is not portable (a fitted chain's subdivision is
  // an implementation detail), so what is pinned is deviation, width, and reported styles.
  'unstroke.strokeCount': (input, args) => unstroke(parsePath(input), args).strokes.length,
  'unstroke.residualArea': (input, args) => Math.abs(pathArea(unstroke(parsePath(input), args).residual)),
  'unstroke.reason': (input, args) => unstroke(parsePath(input), args).reasons.map((r) => r.reason)[0] ?? null,
  'unstroke.regionCount': (input) => fillRegions(parsePath(input)).length,
  'unstroke.roundTripDeviation': (input, args) => {
    const original = parsePath(input);
    const got = unstroke(stroke(original, args), args);
    if (got.strokes.length !== 1) return null;
    let worst = 0;
    for (const pair of [
      [original, got.strokes[0].centerline],
      [got.strokes[0].centerline, original],
    ]) {
      for (const s of samplePath(pair[0], { count: 100 })) {
        worst = Math.max(worst, nearestPointToPath(s.point, pair[1]).dist);
      }
    }
    return worst;
  },
  'unstroke.roundTripWidth': (input, args) => {
    const got = unstroke(stroke(parsePath(input), args), args);
    return got.strokes.length === 1 ? got.strokes[0].width : null;
  },
  'unstroke.roundTripStyle': (input, args) => {
    const got = unstroke(stroke(parsePath(input), args), args);
    if (got.strokes.length !== 1) return null;
    const s = got.strokes[0];
    return `${s.caps ?? 'closed'}/${s.joins}${s.miterLimit === null ? '' : `/${s.miterLimit.toFixed(4)}`}`;
  },
  // F9 spiro. Conversions are approximate by contract — expectations are shape
  // observables with explicit tolerances (containment probes away from the
  // boundary; round-trip deviation numbers compared against 0 within tol).
  'spiro.contains': (input, args) => containsPoint(spiroToPath(input), args.q),
  'spiro.fitDeviation': (input, args = {}) => {
    const original = parsePath(input);
    const back = spiroToPath(pathToSpiro(original, args.opts));
    let worst = 0;
    for (const pth of [
      [original, back],
      [back, original],
    ]) {
      for (const s of samplePath(pth[0], { count: 200 })) {
        worst = Math.max(worst, nearestPointToPath(s.point, pth[1]).dist);
      }
    }
    return worst;
  },
  // F5. Offset/stroke expectations are geometric observables (bbox, containment,
  // coverage) — never segment counts, which legitimately differ between ports.
  'offset.boundingBox': (input, args) =>
    pathBoundingBox(offsetPath(parsePath(input), args.d, args.opts)),
  'offset.contains': (input, args) =>
    containsPoint(offsetPath(parsePath(input), args.d, args.opts), args.q),
  'stroke.contains': (input, args) => containsPoint(stroke(parsePath(input), args.opts), args.q),
  'stroke.coverageSum': (input, args) =>
    rasterize(stroke(parsePath(input), args.opts), args.raster).data.reduce((a, b) => a + b, 0),
};

// Deep comparison: numbers within tol, strings/booleans/null exact, arrays/objects recurse.
function approxEqual(actual, expected, tol) {
  if (typeof expected === 'number') {
    return typeof actual === 'number' && Math.abs(actual - expected) <= tol;
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || actual.length !== expected.length) return false;
    return expected.every((e, i) => approxEqual(actual[i], e, tol));
  }
  if (expected && typeof expected === 'object') {
    if (!actual || typeof actual !== 'object') return false;
    const ek = Object.keys(expected);
    return ek.every((k) => approxEqual(actual[k], expected[k], tol));
  }
  return actual === expected;
}

const files = readdirSync(corpusDir).filter((f) => f.endsWith('.json'));

for (const file of files) {
  const cases = JSON.parse(readFileSync(join(corpusDir, file), 'utf8'));
  for (const c of cases) {
    test(`corpus ${file}: ${c.id}`, () => {
      const op = OPS[c.op];
      assert.ok(op, `unknown corpus op '${c.op}'`);
      const result = op(c.input, c.args);
      const tol = c.tol ?? 1e-9;
      assert.ok(
        approxEqual(result, c.expected, tol),
        `${c.id}: got ${JSON.stringify(result)}, expected ${JSON.stringify(c.expected)}`,
      );
    });
  }
}
