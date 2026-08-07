// Smoke tests: the package's public surface loads and exposes what consumers expect,
// and the layering rule (kernel imports nothing from io/ or raster/) holds.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as api from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const coreDir = join(here, '..', 'src', 'core');

test('public API exposes the Phase 0 surface', () => {
  for (const name of [
    'vec2', // constructor
    'Vec2', // algebra namespace
    'line',
    'quad',
    'cubic',
    'arc',
    'subpath',
    'path',
    'eq',
    'isZero',
    'quadraticRoots',
    'cubicRoots',
    'NONZERO',
    'EVENODD',
  ]) {
    assert.ok(name in api, `missing export: ${name}`);
  }
  assert.equal(typeof api.line, 'function');
  assert.equal(typeof api.vec2, 'function');
  assert.equal(typeof api.Vec2.add, 'function');
});

test('a path can be constructed end-to-end through the public API', () => {
  const { vec2, line, subpath, path } = api;
  const p = path([
    subpath(
      [
        line(vec2(0, 0), vec2(1, 0)),
        line(vec2(1, 0), vec2(1, 1)),
        line(vec2(1, 1), vec2(0, 0)), // closed subpaths carry their whole loop (F21)
      ],
      { closed: true },
    ),
  ]);
  assert.equal(p.subpaths.length, 1);
  assert.equal(p.subpaths[0].segments.length, 3);
  assert.equal(p.fillRule, 'nonzero');
});

test('kernel (src/core) imports nothing from io/ or raster/', () => {
  const badImport = /from\s+['"][^'"]*\/(io|raster)\//;
  for (const f of readdirSync(coreDir)) {
    if (!f.endsWith('.js')) continue;
    const full = join(coreDir, f);
    if (!statSync(full).isFile()) continue;
    const src = readFileSync(full, 'utf8');
    assert.ok(!badImport.test(src), `${f} must not import from io/ or raster/`);
  }
});

test('raster (src/raster) imports only from core/ or its own layer', () => {
  const rasterDir = join(here, '..', 'src', 'raster');
  // Every relative import must resolve inside raster/ itself or ../core/.
  const importRe = /from\s+['"]([^'"]+)['"]/g;
  for (const f of readdirSync(rasterDir)) {
    if (!f.endsWith('.js')) continue;
    const src = readFileSync(join(rasterDir, f), 'utf8');
    for (const m of src.matchAll(importRe)) {
      const spec = m[1];
      assert.ok(
        spec.startsWith('./') || spec.startsWith('../core/'),
        `${f}: import '${spec}' must stay within raster/ or ../core/`,
      );
    }
  }
});

test('public API exposes the offset/stroke surface (Phase 6, F5)', () => {
  for (const name of [
    'offsetSegment',
    'offsetSubpath',
    'offsetPath',
    'stroke',
    'derivative2At',
    'curvatureAt',
    'reverseSegment',
    'reverseSubpath',
  ]) {
    assert.ok(name in api, `missing export: ${name}`);
  }
  const { vec2, line, subpath, path } = api;
  const p = path([subpath([line(vec2(0, 0), vec2(4, 0))], { closed: false })]);
  const outline = api.stroke(p, { width: 2 });
  assert.equal(outline.fillRule, 'nonzero');
  assert.equal(outline.subpaths.length, 1);
  assert.ok(api.containsPoint(outline, vec2(2, 0)));
});

test('public API exposes the boolean/cut surface (Phase 7, F6)', () => {
  for (const name of [
    'intersectSegments',
    'cutPath',
    'booleanPath',
    'union',
    'intersection',
    'difference',
    'xor',
    'simplify',
  ]) {
    assert.ok(name in api, `missing export: ${name}`);
  }
  const { vec2, line, subpath, path } = api;
  const square = (x, y, s) =>
    path([
      subpath(
        [
          line(vec2(x, y), vec2(x + s, y)),
          line(vec2(x + s, y), vec2(x + s, y + s)),
          line(vec2(x + s, y + s), vec2(x, y + s)),
          line(vec2(x, y + s), vec2(x, y)),
        ],
        { closed: true },
      ),
    ]);
  const u = api.union(square(0, 0, 10), square(5, 5, 10));
  assert.equal(u.fillRule, 'nonzero');
  assert.ok(api.containsPoint(u, vec2(7, 7)));
});

test('spiro (src/spiro) imports only from core/ or its own layer', () => {
  const spiroDir = join(here, '..', 'src', 'spiro');
  const importRe = /from\s+['"]([^'"]+)['"]/g;
  for (const f of readdirSync(spiroDir)) {
    if (!f.endsWith('.js')) continue;
    const src = readFileSync(join(spiroDir, f), 'utf8');
    for (const m of src.matchAll(importRe)) {
      const spec = m[1];
      assert.ok(
        spec.startsWith('./') || spec.startsWith('../core/'),
        `${f}: import '${spec}' must stay within spiro/ or ../core/`,
      );
    }
  }
});

test('public API exposes the spiro surface (Phase 8, F9)', () => {
  for (const name of ['spiroToPath', 'pathToSpiro', 'SPIRO_TYPES']) {
    assert.ok(name in api, `missing export: ${name}`);
  }
  const p = api.spiroToPath({
    points: [
      { x: 0, y: 0, type: 'corner' },
      { x: 10, y: 0, type: 'corner' },
      { x: 5, y: 8, type: 'corner' },
    ],
    closed: true,
  });
  assert.equal(p.subpaths.length, 1);
  assert.ok(api.containsPoint(p, api.vec2(5, 3)));
  const back = api.pathToSpiro(p);
  assert.equal(back.length, 1);
  assert.equal(back[0].points.length, 3);
});

test('public API exposes bounding volumes & shape search (Phase 17, F13)', () => {
  for (const name of [
    'supportPoint', 'convexHull', 'convexHullPoints',
    'boundingCircle', 'boundingRect', 'boundingSquare', 'boundingEllipse',
    'boundingRoundRect', 'boundingTrapezoid',
    'searchShape', 'fitWithin', 'shapeFeatures',
  ]) {
    assert.ok(name in api, `missing export: ${name}`);
  }
  const { parsePath, convexHull, boundingCircle, boundingRect, searchShape, fitWithin, pathArea, validatePath } = api;

  // The hull bounds the *curve*, not its control points: a circle's hull approaches πr².
  const circle = parsePath('M0 5 A5 5 0 0 1 10 5 A5 5 0 0 1 0 5 Z');
  const h = convexHull(circle, { tolerance: 1e-5 });
  assert.deepEqual(validatePath(h), []);
  assert.ok(Math.abs(Math.abs(pathArea(h)) - Math.PI * 25) < 0.01);

  const c = boundingCircle(circle, { tolerance: 1e-5 });
  assert.ok(Math.abs(c.radius - 5) < 1e-3);
  const sq = parsePath('M0 0 L10 0 L10 10 L0 10 Z');
  assert.ok(Math.abs(boundingRect(sq).area - 100) < 1e-9);

  // Search finds a placed motif and reports the similarity that placed it.
  const tpl = parsePath('M0 0 L3 0 L3 1 L1 1 L1 3 L0 3 Z');
  const placed = api.transformPath(tpl, api.composeAll([api.translation(20, 5), api.rotation(0.4)]));
  const found = searchShape({ subpaths: placed.subpaths, fillRule: 'nonzero' }, tpl, {
    scaleRange: [0.5, 2],
  });
  assert.equal(found.matches.length, 1);
  assert.ok(Math.abs(found.matches[0].similarity.angle - 0.4) < 1e-6);

  assert.ok(fitWithin(sq, circle, { angleSteps: 6, gridSteps: 4 }).scale > 0);
});

test('shapes (src/shapes) imports only from core/ or its own layer', () => {
  // Walks the nested font/ directory too, resolving each specifier rather than matching a
  // fixed prefix — `../../core/` from shapes/font is as legitimate as `../core/` is from
  // shapes/, and a prefix test would either miss it or wave through an escape.
  const root = join(here, '..', 'src');
  const shapesDir = join(root, 'shapes');
  const coreDir = join(root, 'core');
  // Anchored to a real import/export statement at the start of a line: a bare
  // /from ['"]…['"]/ also matches the words "from 'x'" inside a doc comment, which is
  // how this first ran.
  const importRe = /^\s*(?:import|export)\b[^\n]*?\bfrom\s+['"]([^'"]+)['"]/gm;
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.endsWith('.js')) continue;
      const src = readFileSync(full, 'utf8');
      for (const m of src.matchAll(importRe)) {
        const spec = m[1];
        assert.ok(spec.startsWith('.'), `${entry}: bare import '${spec}' is not allowed`);
        const target = join(dir, spec);
        assert.ok(
          target.startsWith(shapesDir) || target.startsWith(coreDir),
          `${entry}: import '${spec}' escapes shapes/ and core/`,
        );
      }
    }
  };
  walk(shapesDir);
});

test('public API exposes the shape & glyph surface (Phase 16, F12)', () => {
  for (const name of ['Shapes', 'glyph', 'glyphs', 'textMetrics']) {
    assert.ok(name in api, `missing export: ${name}`);
  }
  const { Shapes, glyphs, textMetrics, pathArea, validatePath } = api;
  const hex = Shapes.regularPolygon(6, { radius: 2 });
  assert.ok(Math.abs(Math.abs(pathArea(hex)) - (6 * 4 * Math.sin(Math.PI / 3)) / 2) < 1e-9);
  assert.deepEqual(validatePath(hex), []);

  const run = glyphs('Geo 42', { size: 10 });
  assert.deepEqual(validatePath(run), []);
  assert.ok(run.subpaths.length > 5);
  const m = textMetrics('Geo 42', { size: 10 });
  assert.ok(m.advance > 0 && m.missing.length === 0);
});

test('shade (src/shade) imports only from core/ or its own layer', () => {
  const shadeDir = join(here, '..', 'src', 'shade');
  const importRe = /from\s+['"]([^'"]+)['"]/g;
  for (const f of readdirSync(shadeDir)) {
    if (!f.endsWith('.js')) continue;
    const src = readFileSync(join(shadeDir, f), 'utf8');
    for (const m of src.matchAll(importRe)) {
      const spec = m[1];
      assert.ok(
        spec.startsWith('./') || spec.startsWith('../core/'),
        `${f}: import '${spec}' must stay within shade/ or ../core/`,
      );
    }
  }
});

test('public API exposes the emboss surface (Phase 15, F16)', () => {
  for (const name of ['Shade', 'embossPath', 'bevelBand']) {
    assert.ok(name in api, `missing export: ${name}`);
  }
  const { parsePath, embossPath, bevelBand, pathArea, validatePath } = api;
  const sq = parsePath('M0 0 L40 0 L40 40 L0 40 Z');
  assert.ok(Math.abs(Math.abs(pathArea(bevelBand(sq, 5))) - 700) < 1e-6);

  const got = embossPath(sq, {
    width: 5, azimuth: 0, elevation: Math.PI / 6, bevelAngle: Math.PI / 4,
    bands: 4, specularBands: 0,
  });
  assert.equal(got.regions.length, 4, 'one band per side');
  const total = got.regions.reduce((s, r) => s + Math.abs(pathArea(r.path)), 0);
  assert.ok(Math.abs(total - Math.abs(pathArea(got.band))) < 1e-4, 'the bands tile the ribbon');
  for (const r of got.regions) assert.deepEqual(validatePath(r.path), []);
  // Brightest faces the light (+x).
  const brightest = got.regions[got.regions.length - 1];
  assert.ok(api.containsPoint(brightest.path, api.vec2(38, 20)));
});

test('public API exposes the raster + winding surface (Phase 3)', () => {
  for (const name of [
    'rasterize',
    'fitTransform',
    'coverageToAscii',
    'coverageToPgm',
    'windingAt',
    'containsPoint',
    'pathBoundingBox',
    'FLATNESS_RASTER',
  ]) {
    assert.ok(name in api, `missing export: ${name}`);
  }
});

test('public API exposes the nearest-path-to-path surface (Phase 9, F7)', () => {
  for (const name of [
    'segmentDistance',
    'nearestPathToPath',
    'nearestRuns',
    'isIntervalWitness',
    'growEquidistantRun',
    'antiParallelAt',
    'oppositePoint',
    'matchedRuns',
  ]) {
    assert.ok(name in api, `missing export: ${name}`);
  }

  // End-to-end through the public surface: two parallel strokes, one width apart.
  const { parsePath, nearestPathToPath, isIntervalWitness, stroke, matchedRuns } = api;
  const hit = nearestPathToPath(parsePath('M0 0 L10 0'), parsePath('M0 3 L10 3'));
  assert.ok(Math.abs(hit.distance - 3) < 1e-9);
  assert.ok(isIntervalWitness(hit.a), 'parallel lines tie over a positive-length run');

  const outline = stroke(parsePath('M0 0 L20 0'), { width: 4, cap: 'butt' });
  const runs = matchedRuns(outline, outline, { distanceRange: [1, 10] });
  assert.ok(runs.length >= 1 && Math.abs(runs[0].distance - 4) < 1e-6);
});

test('public API exposes the area / fill-between surface (Phase 10, F8)', () => {
  for (const name of ['pathArea', 'subpathArea', 'segmentArea', 'fillBetween', 'areaBetween']) {
    assert.ok(name in api, `missing export: ${name}`);
  }
  const { parsePath, pathArea, areaBetween } = api;
  assert.ok(Math.abs(pathArea(parsePath('M0 0 L2 0 L2 3 L0 3 Z')) - 6) < 1e-12);
  assert.ok(Math.abs(areaBetween(parsePath('M0 0 L10 0'), parsePath('M0 4 L10 4')) - 40) < 1e-12);
});

test('public API exposes the F10 kernel groundwork (Phase 11, H1)', () => {
  for (const name of ['subsegment', 'withMeta', 'metaOf', 'linearizePath']) {
    assert.ok(name in api, `missing export: ${name}`);
  }
  const { vec2, cubic, subsegment, pointAt, linearizePath, parsePath, metaOf } = api;
  const c = cubic(vec2(0, 0), vec2(1, 3), vec2(4, 3), vec2(5, 0));
  const extended = subsegment(c, 0, 1.5);
  const want = pointAt(c, 1.5);
  assert.ok(Math.hypot(extended.p3.x - want.x, extended.p3.y - want.y) < 1e-9);
  const flat = linearizePath(parsePath('M0 0 C2 4 6 4 8 0'), 0.1);
  assert.equal(api.originOf(flat.subpaths[0].segments[0]), 'flatten');
});

test('public API exposes corner enumeration (Phase 11, H2)', () => {
  assert.ok('pathCorners' in api);
  const corners = api.pathCorners(api.parsePath('M0 0 L4 0 L4 4 L0 4 Z'));
  assert.equal(corners.length, 4);
  assert.ok(corners.every((c) => Math.abs(c.interiorAngle - Math.PI / 2) < 1e-12));
});

test('public API exposes the corner treatments (Phase 11, H3–H5)', () => {
  for (const name of [
    'filletCorner',
    'filletPath',
    'chamferCorner',
    'chamferPath',
    'planFillets',
    'planChamfers',
  ]) {
    assert.ok(name in api, `missing export: ${name}`);
  }
  const { parsePath, filletPath, chamferPath, pathArea } = api;
  const square = parsePath('M0 0 L10 0 L10 10 L0 10 Z');
  const rounded = filletPath(square, { radius: 2 });
  assert.ok(Math.abs(Math.abs(pathArea(rounded)) - (100 - (4 - Math.PI) * 4)) < 1e-9);
  const cut = chamferPath(square, { chamfer: 3 });
  assert.ok(Math.abs(Math.abs(pathArea(cut)) - (100 - 4 * 4.5)) < 1e-9);
});

test('public API exposes un-fillet / un-chamfer (Phase 11, H6–H8)', () => {
  for (const name of [
    'findFillets',
    'circleOf',
    'rejectDegenerateRuns',
    'removeTreatments',
    'unfilletPath',
    'unchamferPath',
    'uncornerPath',
    'meetExtended',
  ]) {
    assert.ok(name in api, `missing export: ${name}`);
  }
  const { parsePath, filletPath, unfilletPath, serializePath } = api;
  const square = parsePath('M0 0 L10 0 L10 10 L0 10 Z');
  const back = unfilletPath(filletPath(square, { radius: 2 }));
  // The recovered closing edge is a real segment now (F21), and `Z` re-implies it, so
  // the canonical string is the short form rather than `… L 0 0 Z`.
  assert.equal(serializePath(back), 'M 0 0 L 10 0 L 10 10 L 0 10 Z');
});

test('public API exposes centerline recovery (Phase 12, F11)', () => {
  for (const name of [
    'unstroke',
    'centerlinePath',
    'segmentRegions',
    'fillRegions',
    'strokeWidthOf',
    'pairWidth',
    'erosionHalfWidth',
    'fitCubicChain',
    'fitCubicCandidate',
  ]) {
    assert.ok(name in api, `missing export: ${name}`);
  }
  const { parsePath, serializePath, stroke, unstroke } = api;
  const got = unstroke(stroke(parsePath('M0 0 L60 0 L60 40'), { width: 8, join: 'miter' }), {
    widthRange: [2, 20],
  });
  assert.equal(got.strokes.length, 1);
  assert.equal(serializePath(got.strokes[0].centerline), 'M 0 0 L 60 0 L 60 40');
  assert.equal(got.strokes[0].width, 8);
  assert.equal(got.strokes[0].joins, 'miter');
});

test('public API exposes affine transforms and path-global length (Phase 13, F14)', () => {
  for (const name of [
    'affine',
    'IDENTITY',
    'translation',
    'rotation',
    'scaling',
    'compose',
    'invert',
    'applyPoint',
    'applyNormal',
    'classify',
    'isShapePreserving',
    'transformPath',
    'pathLength',
    'pointAtLength',
    'Affine',
  ]) {
    assert.ok(name in api, `missing export: ${name}`);
  }

  // End-to-end: a viewBox-style map and its inverse, through the public surface.
  const { parsePath, transformPath, compose, translation, scaling, invert, pathArea } = api;
  const toView = compose(translation(100, 50), scaling(2));
  const square = parsePath('M0 0 L10 0 L10 10 L0 10 Z');
  const mapped = transformPath(square, toView);
  assert.ok(Math.abs(Math.abs(pathArea(mapped)) - 400) < 1e-9, 'uniform scale squares the area');
  assert.deepEqual(mapped.subpaths[0].segments[0].p0, { x: 100, y: 50 });
  // Round-trip is exact here and `closed` survives without materializing the chord.
  const back = transformPath(mapped, invert(toView));
  assert.equal(api.serializePath(back), 'M 0 0 L 10 0 L 10 10 L 0 10 Z');

  // Classification is what "is it affine / shape-preserving" actually means here.
  assert.equal(api.classify(toView).kind, 'similarity');
  assert.equal(api.classify(scaling(2, 3)).kind, 'affine');
  assert.ok(api.isShapePreserving(toView));
  assert.ok(!api.isShapePreserving(scaling(2, 3)));

  assert.ok(Math.abs(api.pathLength(parsePath('M0 0 L3 0 L3 4')) - 7) < 1e-9);
  assert.ok(Math.abs(api.pointAtLength(parsePath('M0 0 L10 0'), 2.5).point.x - 2.5) < 1e-9);
});

test('svg (src/svg) imports only core/, io/, its own layer, and the host', () => {
  const svgDir = join(here, '..', 'src', 'svg');
  const importRe = /from\s+['"]([^'"]+)['"]/g;
  for (const f of readdirSync(svgDir)) {
    if (!f.endsWith('.js')) continue;
    const src = readFileSync(join(svgDir, f), 'utf8');
    for (const m of src.matchAll(importRe)) {
      const spec = m[1];
      const ok =
        spec.startsWith('./') ||
        spec.startsWith('../core/') ||
        spec.startsWith('../io/') ||
        spec === '#svg-host' ||
        spec === 'jsdom';
      assert.ok(ok, `${f}: import '${spec}' must stay within svg/, ../core/, ../io/, or the host`);
    }
  }
});

test('nothing outside src/svg imports it — including the package root (the port quarantine)', () => {
  // src/svg is the one layer that depends on a host DOM and does not transpile to the
  // C++/Rust targets. It is reached only through the `@geo/paths/svg` subpath export, so
  // `import '@geo/paths'` never loads jsdom and every other layer stays portable.
  const srcDir = join(here, '..', 'src');
  const offenders = [];
  const walk = (dir, rel) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        walk(full, `${rel}${entry}/`);
        continue;
      }
      if (!entry.endsWith('.js')) continue;
      if (rel === 'svg/') continue;
      const src = readFileSync(full, 'utf8');
      if (/from\s+['"][^'"]*\/svg\//.test(src) || /from\s+['"]#svg-host['"]/.test(src)) {
        offenders.push(`${rel}${entry}`);
      }
    }
  };
  walk(srcDir, '');
  assert.deepEqual(offenders, [], 'src/svg/ is reachable only via the @geo/paths/svg entry');
});

test('the package root loads without the SVG document layer', () => {
  // The practical consequence of the quarantine: the kernel surface is complete on its
  // own, so a consumer who never touches SVG documents never pays for jsdom.
  assert.equal('parseDocument' in api, false);
  assert.equal('documentPaths' in api, false);
  assert.ok('parsePath' in api, 'path-data I/O is kernel-side and stays available');
});

test('every operation emits structurally well-formed paths (F21)', () => {
  // The closing segment is real now, so "closed" is a claim about the segment list that
  // producers must actually honour. This sweep is the guard: a producer that returns a
  // closed subpath without its loop, or with a gap between consecutive segments, fails
  // here rather than three phases downstream.
  const { parsePath, validatePath } = api;
  const sq = parsePath('M0 0 L10 0 L10 10 L0 10 Z');
  const sq2 = parsePath('M5 5 L15 5 L15 15 L5 15 Z');
  const circle = parsePath('M0 5 A5 5 0 0 0 10 5 A5 5 0 0 0 0 5 Z');
  const open = parsePath('M0 0 L60 0 L60 40');

  const cases = {
    'parse square': sq,
    'parse circle': circle,
    'stroke open': api.stroke(open, { width: 8, join: 'miter' }),
    'stroke closed': api.stroke(sq, { width: 4 }),
    'stroke round': api.stroke(open, { width: 6, join: 'round', cap: 'round' }),
    'offsetPath out': api.offsetPath(sq, 2),
    'offsetPath in': api.offsetPath(sq, -2),
    'offsetPath circle': api.offsetPath(circle, 1.5),
    union: api.union(sq, sq2),
    intersection: api.intersection(sq, sq2),
    difference: api.difference(sq, sq2),
    xor: api.xor(sq, sq2),
    simplify: api.simplify(parsePath('M0 0 L10 10 L10 0 L0 10 Z')),
    filletPath: api.filletPath(sq, { radius: 2 }),
    chamferPath: api.chamferPath(sq, { chamfer: 2 }),
    unfilletPath: api.unfilletPath(api.filletPath(sq, { radius: 2 })),
    linearizePath: api.linearizePath(circle, 0.1),
    transformPath: api.transformPath(sq, api.scaling(2, 3)),
    cutPath: api.cutPath(sq, sq2),
    fillBetween: api.fillBetween(parsePath('M0 0 L10 0'), parsePath('M0 4 L10 4')),
    spiroToPath: api.spiroToPath({
      points: [
        { x: 0, y: 0, type: 'corner' },
        { x: 10, y: 0, type: 'corner' },
        { x: 5, y: 8, type: 'corner' },
      ],
      closed: true,
    }),
  };
  for (const [name, pth] of Object.entries(cases)) {
    assert.deepEqual(validatePath(pth), [], `${name} produced an ill-formed path`);
  }

  const recovered = api.unstroke(api.stroke(open, { width: 8, join: 'miter' }), {
    widthRange: [2, 20],
  });
  for (const s of recovered.strokes) {
    assert.deepEqual(validatePath(s.centerline), [], 'unstroke centerline');
  }
});

test('public API exposes typed attributes and interior side (Phase 13.6, F22)', () => {
  for (const name of [
    'Attr',
    'attr',
    'withAttrs',
    'attrsOf',
    'valuesOf',
    'isAttr',
    'transformAttribute',
    'transformAttributes',
    'interiorSideOf',
    'withInteriorSide',
    'inheritInteriorSide',
    'outwardSign',
    'INTERIOR_SIDE',
  ]) {
    assert.ok(name in api, `missing export: ${name}`);
  }
  const { Attr, withAttrs, transformPath, parsePath, scaling, interiorSideOf, offsetPath } = api;

  // A length scales under a similarity and is dropped under anisotropy; a side flips
  // under a mirror. Both through the public surface.
  const p = parsePath('M0 0 L10 0 L10 10 Z');
  const tagged = {
    ...p,
    subpaths: [withAttrs(p.subpaths[0], { w: Attr.length(4), tag: Attr.invariant('x') })],
  };
  const scaled = transformPath(tagged, scaling(3));
  assert.equal(scaled.subpaths[0].attrs.w.value, 12);
  const sheared = transformPath(tagged, scaling(2, 5));
  assert.equal('w' in sheared.subpaths[0].attrs, false);
  assert.equal(sheared.subpaths[0].attrs.tag.value, 'x');

  // Interior side is derived for closed subpaths and drives `outward` offsetting.
  const ccw = parsePath('M0 0 L10 0 L10 10 L0 10 Z');
  const cw = parsePath('M0 0 L0 10 L10 10 L10 0 Z');
  assert.equal(interiorSideOf(ccw.subpaths[0]), 'left');
  assert.equal(interiorSideOf(cw.subpaths[0]), 'right');
  for (const sq of [ccw, cw]) {
    const grown = offsetPath(sq, 2, { outward: true, join: 'miter' });
    assert.ok(Math.abs(api.pathArea(grown)) > 100, 'outward always grows');
  }
});

test('warp (src/warp) imports only from core/ or its own layer', () => {
  const warpDir = join(here, '..', 'src', 'warp');
  const importRe = /from\s+['"]([^'"]+)['"]/g;
  for (const f of readdirSync(warpDir)) {
    if (!f.endsWith('.js')) continue;
    const src = readFileSync(join(warpDir, f), 'utf8');
    for (const m of src.matchAll(importRe)) {
      const spec = m[1];
      assert.ok(
        spec.startsWith('./') || spec.startsWith('../core/'),
        `${f}: import '${spec}' must stay within warp/ or ../core/`,
      );
    }
  }
});

test('public API exposes the warp surface (Phase 20, F19)', () => {
  for (const name of [
    'strokeSpace',
    'fromPlane',
    'cornerFan',
    'pathAlongPath',
    'planCopies',
    'clipToSpine',
    'weldCopies',
    'applyMarkers',
    'markerSites',
    'nodeAngle',
  ]) {
    assert.equal(typeof api[name], 'function', `${name} must be exported`);
  }
});
