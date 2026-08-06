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
