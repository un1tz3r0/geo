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
    subpath([line(vec2(0, 0), vec2(1, 0)), line(vec2(1, 0), vec2(1, 1))], {
      closed: true,
    }),
  ]);
  assert.equal(p.subpaths.length, 1);
  assert.equal(p.subpaths[0].segments.length, 2);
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
  assert.equal(metaOf(flat.subpaths[0].segments[0]).origin, 'flatten');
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
  assert.equal(serializePath(back), 'M 0 0 L 10 0 L 10 10 L 0 10 L 0 0 Z');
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
