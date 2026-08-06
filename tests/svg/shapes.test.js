import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSVG, childElements } from '../../src/svg/dom.js';
import { shapeToPath, shapeToPathWithProvenance } from '../../src/svg/shapes.js';
import { pathArea } from '../../src/core/area.js';
import { containsPoint } from '../../src/core/winding.js';
import { validatePath } from '../../src/core/path.js';
import { pathLength } from '../../src/core/sample.js';
import { vec2 } from '../../src/core/vec2.js';
import { attrsOf } from '../../src/core/attributes.js';

const el = (markup) =>
  childElements(parseSVG(`<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`))[0];

const area = (p) => Math.abs(pathArea(p));
const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;

// --- rect ---------------------------------------------------------------------------------

test('rect: four sides, exact area, well formed', () => {
  const p = shapeToPath(el('<rect x="1" y="2" width="10" height="4"/>'));
  assert.equal(p.subpaths[0].segments.length, 4, 'the loop is materialized (F21)');
  assert.equal(p.subpaths[0].closed, true);
  assert.deepEqual(validatePath(p), []);
  assert.ok(close(area(p), 40));
  assert.ok(containsPoint(p, vec2(6, 4)));
  assert.ok(!containsPoint(p, vec2(0, 0)));
});

test('rect: zero or missing extent renders nothing', () => {
  assert.equal(shapeToPath(el('<rect width="0" height="5"/>')).subpaths.length, 0);
  assert.equal(shapeToPath(el('<rect width="5"/>')).subpaths.length, 0);
});

test('rect: rounded corners are true arcs, and one radius implies both', () => {
  const both = shapeToPath(el('<rect width="10" height="10" rx="2" ry="2"/>'));
  const onlyX = shapeToPath(el('<rect width="10" height="10" rx="2"/>'));
  const onlyY = shapeToPath(el('<rect width="10" height="10" ry="2"/>'));
  assert.equal(both.subpaths[0].segments.filter((s) => s.type === 'arc').length, 4);
  assert.ok(close(area(both), area(onlyX)));
  assert.ok(close(area(both), area(onlyY)));
  // 10×10 minus the four corner cut-offs: 100 − (4 − π)·r²
  assert.ok(close(area(both), 100 - (4 - Math.PI) * 4, 1e-9));
  assert.deepEqual(validatePath(both), []);
});

test('rect: radii clamp to half the side', () => {
  const huge = shapeToPath(el('<rect width="10" height="10" rx="99" ry="99"/>'));
  const circleish = shapeToPath(el('<rect width="10" height="10" rx="5" ry="5"/>'));
  assert.ok(close(area(huge), area(circleish)));
  assert.ok(close(area(huge), Math.PI * 25, 1e-9), 'clamped all the way is a circle');
});

test('rect: rx="auto" behaves as absent', () => {
  const a = shapeToPath(el('<rect width="10" height="10" rx="auto" ry="3"/>'));
  const b = shapeToPath(el('<rect width="10" height="10" ry="3"/>'));
  assert.ok(close(area(a), area(b)));
});

// --- circle / ellipse -----------------------------------------------------------------------

test('circle: two true arcs with the exact area', () => {
  const p = shapeToPath(el('<circle cx="5" cy="5" r="3"/>'));
  assert.equal(p.subpaths[0].segments.length, 2);
  assert.ok(p.subpaths[0].segments.every((s) => s.type === 'arc'));
  assert.ok(close(area(p), Math.PI * 9, 1e-9));
  assert.ok(close(pathLength(p), 2 * Math.PI * 3, 1e-6));
  assert.ok(containsPoint(p, vec2(5, 5)));
  assert.ok(!containsPoint(p, vec2(9, 5)));
  assert.deepEqual(validatePath(p), []);
});

test('ellipse: exact area, and auto radii mirror each other', () => {
  const p = shapeToPath(el('<ellipse cx="0" cy="0" rx="4" ry="2"/>'));
  assert.ok(close(area(p), Math.PI * 8, 1e-9));
  const autoY = shapeToPath(el('<ellipse rx="4" ry="auto"/>'));
  assert.ok(close(area(autoY), Math.PI * 16, 1e-9), 'ry=auto matches rx');
});

test('a zero radius renders nothing, per spec', () => {
  assert.equal(shapeToPath(el('<circle r="0"/>')).subpaths.length, 0);
  assert.equal(shapeToPath(el('<ellipse rx="3" ry="0"/>')).subpaths.length, 0);
  assert.equal(shapeToPath(el('<circle/>')).subpaths.length, 0);
});

// --- line / polyline / polygon ----------------------------------------------------------------

test('line: one open segment', () => {
  const p = shapeToPath(el('<line x1="0" y1="0" x2="3" y2="4"/>'));
  assert.equal(p.subpaths[0].closed, false);
  assert.ok(close(pathLength(p), 5));
  assert.equal(shapeToPath(el('<line x1="1" y1="1" x2="1" y2="1"/>')).subpaths.length, 0);
});

test('polyline stays open; polygon closes with a materialized segment', () => {
  const pl = shapeToPath(el('<polyline points="0,0 10,0 10,10"/>'));
  assert.equal(pl.subpaths[0].closed, false);
  assert.equal(pl.subpaths[0].segments.length, 2);

  const pg = shapeToPath(el('<polygon points="0,0 10,0 10,10"/>'));
  assert.equal(pg.subpaths[0].closed, true);
  assert.equal(pg.subpaths[0].segments.length, 3, 'closing side is a real segment');
  assert.ok(close(area(pg), 50));
  assert.deepEqual(validatePath(pg), []);
});

test('a polygon already returning to its start gains no duplicate segment', () => {
  const pg = shapeToPath(el('<polygon points="0,0 10,0 10,10 0,0"/>'));
  assert.equal(pg.subpaths[0].segments.length, 3);
  assert.deepEqual(validatePath(pg), []);
});

test('point lists tolerate separators and drop an odd trailing coordinate', () => {
  const a = shapeToPath(el('<polygon points="0 0 10 0 10 10"/>'));
  const b = shapeToPath(el('<polygon points="0,0, 10,0, 10,10"/>'));
  const c = shapeToPath(el('<polygon points="0,0 10,0 10,10 5"/>'));
  assert.ok(close(area(a), 50) && close(area(b), 50) && close(area(c), 50));
  assert.equal(shapeToPath(el('<polyline points=""/>')).subpaths.length, 0);
});

// --- path ---------------------------------------------------------------------------------

test('path passes its d through the F0 parser', () => {
  const p = shapeToPath(el('<path d="M0 0 L10 0 L10 10 Z"/>'));
  assert.ok(close(area(p), 50));
  assert.equal(shapeToPath(el('<path/>')).subpaths.length, 0);
  assert.equal(shapeToPath(el('<path d=""/>')).subpaths.length, 0);
});

test('a non-shape element is refused', () => {
  assert.throws(() => shapeToPath(el('<g/>')), TypeError);
});

// --- units & provenance ---------------------------------------------------------------------

test('percentages resolve against the instance viewport', () => {
  const ctx = { viewport: { width: 200, height: 100 } };
  const p = shapeToPath(el('<rect width="50%" height="50%"/>'), ctx);
  assert.ok(close(area(p), 100 * 50));
});

test('absolute units resolve at 96px per inch', () => {
  const p = shapeToPath(el('<rect width="1in" height="1in"/>'));
  assert.ok(close(area(p), 96 * 96));
});

test('provenance carries the element, tag and computed style, and sets the fill rule', () => {
  const source = el('<circle r="3"/>');
  const style = { fill: 'red', 'fill-rule': 'evenodd' };
  const p = shapeToPathWithProvenance(source, { style, key: 'use#u/circle' });
  const a = attrsOf(p);
  assert.equal(a.origin.value, 'svg-shape');
  assert.equal(a.element.value, source, 'the source element itself, for round-tripping');
  assert.equal(a.tag.value, 'circle');
  assert.deepEqual(a.style.value, style);
  assert.equal(a.instanceKey.value, 'use#u/circle');
  assert.equal(p.fillRule, 'evenodd', 'taken from the cascade');
  // All of it is invariant — a DOM node and a style map do not scale or rotate.
  for (const v of Object.values(a)) assert.equal(v.type, 'invariant');
});

test('the fill rule defaults to nonzero', () => {
  assert.equal(shapeToPathWithProvenance(el('<rect width="1" height="1"/>')).fillRule, 'nonzero');
});
