// Smoke tests for the demo kit's pure, DOM-free helpers (examples/common/geom.js).
//
// The render/drag/ui modules need a browser (canvas + DOM) and are exercised by hand in
// Chrome; geom.js is deliberately environment-free so its coordinate math can be checked
// here under `node --test`.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  lerp,
  clamp,
  dist,
  fmt,
  boundsOfPoints,
  fitView,
  makeView,
  hitTest,
} from '../examples/common/geom.js';
import { extractHandles, setHandle, coincident, segFields } from '../examples/common/handles.js';
import { vec2, path, subpath, line, cubic, arc, validatePath } from '../src/index.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));

test('scalar helpers: lerp / clamp / dist / fmt', () => {
  assert.equal(lerp(0, 10, 0.25), 2.5);
  assert.equal(clamp(5, 0, 3), 3);
  assert.equal(clamp(-1, 0, 3), 0);
  assert.equal(clamp(2, 0, 3), 2);
  assert.equal(dist({ x: 0, y: 0 }, { x: 3, y: 4 }), 5);
  assert.equal(fmt(3.14159, 2), '3.14');
  assert.equal(fmt(-0.0001, 1), '0.0'); // no "-0.0"
});

test('boundsOfPoints', () => {
  assert.equal(boundsOfPoints([]), null);
  const b = boundsOfPoints([
    { x: 1, y: 2 },
    { x: -3, y: 5 },
    { x: 4, y: -1 },
  ]);
  assert.deepEqual(b, { minX: -3, minY: -1, maxX: 4, maxY: 5 });
});

test('makeView round-trips world↔screen', () => {
  const view = makeView({ scale: 2, tx: 10, ty: -5 });
  const world = { x: 3, y: 7 };
  const screen = view.toScreen(world);
  assert.deepEqual(screen, { x: 16, y: 9 });
  const back = view.toWorld(screen);
  assert.ok(Math.abs(back.x - world.x) < 1e-12);
  assert.ok(Math.abs(back.y - world.y) < 1e-12);
});

test('fitView centers bounds inside the canvas', () => {
  const bounds = { minX: 0, minY: 0, maxX: 100, maxY: 50 };
  const view = makeView(fitView(bounds, 400, 300, 20));
  // The bounds center must map to the canvas center.
  const c = view.toScreen({ x: 50, y: 25 });
  assert.ok(Math.abs(c.x - 200) < 1e-9);
  assert.ok(Math.abs(c.y - 150) < 1e-9);
  // Fitted content stays within the padded box.
  const tl = view.toScreen({ x: 0, y: 0 });
  const br = view.toScreen({ x: 100, y: 50 });
  assert.ok(tl.x >= 20 - 1e-9 && br.x <= 380 + 1e-9);
  assert.ok(tl.y >= 20 - 1e-9 && br.y <= 280 + 1e-9);
});

test('fitView handles degenerate / empty bounds without NaN', () => {
  const v1 = makeView(fitView(null, 200, 200));
  assert.deepEqual(v1.toScreen({ x: 0, y: 0 }), { x: 100, y: 100 });
  const v2 = fitView({ minX: 5, minY: 5, maxX: 5, maxY: 5 }, 200, 200);
  assert.ok(Number.isFinite(v2.scale) && v2.scale > 0);
});

test('hitTest picks the nearest point within radius, else -1', () => {
  const pts = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
  ];
  assert.equal(hitTest(pts, { x: 3, y: 4 }, 10), 0);
  assert.equal(hitTest(pts, { x: 98, y: 2 }, 10), 1);
  assert.equal(hitTest(pts, { x: 50, y: 50 }, 10), -1); // nothing in radius
  // Ties resolve to the later index (<= comparison) — deterministic, documented here.
  assert.equal(hitTest([{ x: 0, y: 0 }, { x: 0, y: 0 }], { x: 0, y: 0 }, 5), 1);
});

test('segFields / coincident basics', () => {
  assert.deepEqual(segFields({ type: 'cubic' }).controls.map((c) => c.key), ['p1', 'p2']);
  assert.deepEqual(segFields({ type: 'line' }).controls, []);
  assert.ok(coincident({ x: 1, y: 1 }, { x: 1 + 1e-9, y: 1 - 1e-9 }));
  assert.ok(!coincident({ x: 1, y: 1 }, { x: 1.01, y: 1 }));
});

test('extractHandles: shared anchors merge across adjacent segments', () => {
  // cubic (40,160)->(200,150) then arc (200,150)->(300,160): the shared middle anchor
  // is one handle; total = 3 anchors + 2 cubic controls = 5.
  const pth = path([
    subpath([
      cubic(vec2(40, 160), vec2(70, 40), vec2(170, 40), vec2(200, 150)),
      arc(vec2(200, 150), vec2(300, 160), 70, 55, 0, false, true),
    ]),
  ]);
  const { handles, segMeta } = extractHandles(pth);
  assert.equal(handles.length, 5);
  assert.equal(handles.filter((h) => h.kind === 'anchor').length, 3);
  assert.equal(handles.filter((h) => h.kind === 'control').length, 2);
  // The middle anchor is bound to both segments (cubic end + arc start).
  const mid = handles.find((h) => h.kind === 'anchor' && h.bindings.length === 2);
  assert.ok(mid, 'shared anchor bound to two segments');
  assert.equal(segMeta.length, 2);
});

test('setHandle propagates to every bound segment field', () => {
  const pth = path([
    subpath([
      line(vec2(0, 0), vec2(10, 0)),
      line(vec2(10, 0), vec2(10, 10)),
    ]),
  ]);
  const { handles } = extractHandles(pth);
  const shared = handles.find((h) => h.bindings.length === 2); // the (10,0) corner
  setHandle(shared, 12, 3);
  assert.deepEqual(pth.subpaths[0].segments[0].p1, { x: 12, y: 3 });
  assert.deepEqual(pth.subpaths[0].segments[1].p0, { x: 12, y: 3 });
});

test('extractHandles: closed subpath folds coincident ends into one anchor', () => {
  // Triangle drawn with an explicit closing line back to the start.
  const pth = path([
    subpath([
      line(vec2(0, 0), vec2(10, 0)),
      line(vec2(10, 0), vec2(5, 8)),
      line(vec2(5, 8), vec2(0, 0)),
    ], { closed: true }),
  ]);
  const { handles } = extractHandles(pth);
  // 3 distinct corners, not 4 — the last segment's end folds into the first's start.
  assert.equal(handles.length, 3);
  const start = handles.find((h) => coincident(h, { x: 0, y: 0 }));
  assert.equal(start.bindings.length, 2, 'start anchor drives both the first and last segment');
});

// --- the SVG document demo's samples --------------------------------------------------

test('every sample in examples/svg-document.html parses and produces geometry', async () => {
  // The demo's samples are the only place several F15 features are exercised together
  // (symbol instancing, a `none` viewport, the full shape set). A broken sample would
  // otherwise only surface by opening a browser.
  const { parseDocument, documentPaths } = await import('../src/svg/document.js');
  const html = readFileSync(join(here, '..', 'examples', 'svg-document.html'), 'utf8');
  const samples = [...html.matchAll(/'([^']+)':\s*`(<svg[\s\S]*?<\/svg>)`/g)];
  assert.ok(samples.length >= 4, `expected the demo's samples, found ${samples.length}`);

  for (const [, name, source] of samples) {
    const doc = parseDocument(source);
    const items = documentPaths(doc);
    assert.ok(items.length > 0, `${name}: produced no geometry`);
    for (const it of items) {
      assert.deepEqual(validatePath(it.path), [], `${name}: ${it.key} is ill-formed`);
    }
  }
});

test('the SVG document demo declares an import map for the browser host', () => {
  // `#svg-host` is a package-imports specifier: Node and bundlers resolve it from
  // package.json, but a raw browser does not read package.json, so the demo must map it
  // itself or the module graph fails to load.
  const html = readFileSync(join(here, '..', 'examples', 'svg-document.html'), 'utf8');
  assert.match(html, /<script type="importmap">/);
  assert.match(html, /"#svg-host":\s*"\.\.\/src\/svg\/host-browser\.js"/);
});

// --- the bounding-volumes demo's samples ----------------------------------------------

test('every shape in examples/fit.html fits with every volume', async () => {
  const G = await import('../src/index.js');
  const html = readFileSync(join(here, '..', 'examples', 'fit.html'), 'utf8');
  const shapes = [...html.matchAll(/^ {4}'?([\w -]+)'?: '(M[^']+)',$/gm)];
  assert.ok(shapes.length >= 6, `expected the demo's shapes, found ${shapes.length}`);

  for (const [, name, d] of shapes) {
    const p = G.parsePath(d);
    assert.deepEqual(G.validatePath(p), [], `${name} is ill-formed`);
    const opts = { tolerance: 0.01 };
    assert.ok(G.convexHull(p, opts).subpaths.length > 0, `${name}: no hull`);
    assert.ok(G.boundingCircle(p, opts).radius > 0, `${name}: no circle`);
    assert.ok(G.boundingRect(p, opts).area > 0, `${name}: no rect`);
    assert.ok(G.boundingSquare(p, opts).size > 0, `${name}: no square`);
    assert.ok(G.boundingRoundRect(p, { ...opts, radius: 10 }).area > 0, `${name}: no round rect`);
    assert.ok(G.boundingTrapezoid(p, opts).area > 0, `${name}: no trapezoid`);
    const e = G.boundingEllipse(p, { hullTolerance: 0.01 });
    assert.ok(e.converged, `${name}: ellipse did not converge (${e.iterations}, ${e.reason})`);
    // Every rendered volume must be a well-formed path — that is what the demo draws.
    for (const [label, pth] of [
      ['circle', G.circlePath(G.boundingCircle(p, opts))],
      ['rect', G.rectPath(G.boundingRect(p, opts))],
      ['ellipse', G.ellipsePath(e)],
      ['roundRect', G.roundRectPath(G.boundingRoundRect(p, { ...opts, radius: 10 }))],
      ['trapezoid', G.trapezoidPath(G.boundingTrapezoid(p, opts))],
    ]) {
      assert.deepEqual(G.validatePath(pth), [], `${name}: ${label} path is ill-formed`);
    }
  }
});

test("the fit demo's search scene hides exactly the placements it claims", async () => {
  // The demo asserts in its readout that N of 4 placements are found, and that the
  // near-miss stays out until the deviation gate is opened. Both are checked here so a
  // tweak to the scene cannot quietly make the demo lie.
  const G = await import('../src/index.js');
  const tpl = G.parsePath('M0 0 L30 0 L30 10 L10 10 L10 30 L0 30 Z');
  const placements = [
    { tx: 10, ty: 10, angle: 0, scale: 1 },
    { tx: 150, ty: 30, angle: 0.9, scale: 1.4 },
    { tx: 60, ty: 120, angle: -0.5, scale: 0.7 },
    { tx: 210, ty: 130, angle: 0.3, scale: 1, mirror: true },
  ];
  const subpaths = [];
  for (const pl of placements) {
    const m = G.composeAll([
      G.translation(pl.tx, pl.ty),
      G.rotation(pl.angle),
      G.scaling((pl.mirror ? -1 : 1) * pl.scale, pl.scale),
    ]);
    subpaths.push(...G.transformPath(tpl, m).subpaths);
  }
  subpaths.push(...G.parsePath('M150 190 L186 190 L186 210 L170 210 L170 226 L150 226 Z').subpaths);
  const target = { subpaths, fillRule: 'nonzero' };

  const plain = G.searchShape(target, tpl, { scaleRange: [0.5, 2], maxDeviation: 0.05 });
  assert.equal(plain.matches.length, 3, 'the three upright placements, and not the near-miss');
  assert.ok(plain.matches.every((m) => !m.similarity.mirror));

  const mirrored = G.searchShape(target, tpl, { mirror: true, scaleRange: [0.5, 2], maxDeviation: 0.05 });
  assert.equal(mirrored.matches.length, 4);
  assert.equal(mirrored.matches.filter((m) => m.similarity.mirror).length, 1);

  // The near-miss is admitted only once the gate is opened past ~0.22, which is inside the
  // demo's slider range — otherwise that claim in the demo would be undemonstrable.
  const near = { subpaths: G.parsePath('M150 190 L186 190 L186 210 L170 210 L170 226 L150 226 Z').subpaths, fillRule: 'nonzero' };
  assert.equal(G.searchShape(near, tpl, { scaleRange: [0.5, 2], maxDeviation: 0.2 }).matches.length, 0);
  assert.ok(G.searchShape(near, tpl, { scaleRange: [0.5, 2], maxDeviation: 0.3 }).matches.length > 0);
});

test('every spine × pattern the path-along-path demo offers produces valid geometry', async () => {
  // The demo's whole point is the corner cases, so the combinations it offers are exactly
  // the ones most likely to break. Running all of them headlessly means a regression shows
  // up here rather than as a blank canvas someone has to open a browser to notice.
  const G = await import('../src/index.js');
  const html = readFileSync(new URL('../examples/path-along-path.html', import.meta.url), 'utf8');
  const grab = (start, end) => {
    const block = html.slice(html.indexOf(start), html.indexOf(end));
    return [...block.matchAll(/^ {4}'?([\w -]+)'?: '(M[^']+)',$/gm)].map((m) => [m[1], m[2]]);
  };
  const spines = grab('const SPINES', 'const PATTERNS');
  const patterns = grab('const PATTERNS', 'const MARKERS');
  const markers = grab('const MARKERS', 'const canvas');
  assert.ok(spines.length >= 6 && patterns.length >= 5 && markers.length >= 3, 'demo lists parsed');

  for (const [spineName, spineD] of spines) {
    const spine = G.parsePath(spineD);
    for (const [patName, patD] of patterns) {
      const pattern = G.parsePath(patD);
      for (const fit of ['repeat', 'repeat-fit', 'stretch', 'single']) {
        for (const endpoints of ['shrink-to-fit', 'clip', 'overhang', 'extend']) {
          const where = `${spineName} / ${patName} / ${fit} / ${endpoints}`;
          const out = G.pathAlongPath(pattern, spine, { fit, endpoints, tolerance: 0.05 });
          assert.deepEqual(G.validatePath(out), [], `${where}: ill-formed`);
          assert.ok(out.subpaths.length > 0, `${where}: produced nothing`);
        }
      }
      // Welding only claims to merge closed patterns; an open one must survive untouched.
      const welded = G.pathAlongPath(pattern, spine, { fit: 'repeat', weld: true, tolerance: 0.05 });
      assert.deepEqual(G.validatePath(welded), [], `${spineName} / ${patName}: weld ill-formed`);
    }
    for (const [, markerD] of markers) {
      const m = G.parsePath(markerD);
      for (const orient of ['auto', 'auto-start-reverse']) {
        const placed = G.applyMarkers(spine, { start: m, mid: m, end: m }, { orient });
        assert.deepEqual(G.validatePath(placed), [], `${spineName}: markers ill-formed`);
        assert.equal(placed.subpaths.length, G.markerSites(spine).length, `${spineName}: one per site`);
      }
    }
  }
});

test("the path-along-path demo's join and corner claims hold", async () => {
  // The demo labels which side of each corner fans, and offers three joins. If the
  // ordering of their reach ever inverted, the labels would be wrong and nothing else
  // would notice.
  const G = await import('../src/index.js');
  const spine = G.parsePath('M20 40 L160 40 L160 180');
  const tooth = G.parsePath('M0 0 L14 0 L14 -14 L0 -14 Z');
  const space = G.strokeSpace(spine);
  assert.equal(space.corners.length, 1, 'the right-angle spine has one corner');

  const len = (join) =>
    G.pathLength(G.pathAlongPath(tooth, spine, { fit: 'single', align: 'center', join, tolerance: 0.002 }));
  assert.ok(len('bevel') < len('round'), 'bevel is the shortest reach');
  assert.ok(len('round') < len('miter'), 'miter reaches furthest');

  // And the side the demo marks as fanning is the side that actually gains length.
  const turn = space.corners[0].turn;
  const outerY = turn > 0 ? -1 : 1;
  const outer = G.pathLength(
    G.pathAlongPath(G.parsePath(`M0 0 L14 0 L14 ${14 * outerY} L0 ${14 * outerY} Z`), spine, {
      fit: 'single', align: 'center', tolerance: 0.002,
    }),
  );
  const inner = G.pathLength(
    G.pathAlongPath(G.parsePath(`M0 0 L14 0 L14 ${-14 * outerY} L0 ${-14 * outerY} Z`), spine, {
      fit: 'single', align: 'center', tolerance: 0.002,
    }),
  );
  assert.ok(outer > inner, `the fanning side is longer: ${outer.toFixed(2)} > ${inner.toFixed(2)}`);
});
