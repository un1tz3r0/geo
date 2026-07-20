import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vec2 } from '../../src/core/vec2.js';
import { line, arc } from '../../src/core/segment.js';
import {
  subpath,
  path,
  subpathStart,
  subpathEnd,
  pathBoundingBox,
  NONZERO,
  EVENODD,
} from '../../src/core/path.js';

test('subpath defaults to open and copies segments', () => {
  const segs = [line(vec2(0, 0), vec2(1, 0))];
  const sp = subpath(segs);
  assert.equal(sp.closed, false);
  assert.notEqual(sp.segments, segs); // defensive copy
  assert.equal(sp.segments.length, 1);
});

test('subpath start/end points', () => {
  const sp = subpath(
    [line(vec2(0, 0), vec2(1, 0)), line(vec2(1, 0), vec2(1, 1))],
    { closed: true },
  );
  assert.deepEqual(subpathStart(sp), { x: 0, y: 0 });
  assert.deepEqual(subpathEnd(sp), { x: 1, y: 1 });
  assert.equal(sp.closed, true);
});

test('empty subpath has null start/end', () => {
  const sp = subpath([]);
  assert.equal(subpathStart(sp), null);
  assert.equal(subpathEnd(sp), null);
});

test('path default fill rule is nonzero; evenodd accepted', () => {
  const sp = subpath([line(vec2(0, 0), vec2(1, 0))]);
  assert.equal(path([sp]).fillRule, NONZERO);
  assert.equal(path([sp], { fillRule: EVENODD }).fillRule, EVENODD);
});

test('path rejects unknown fill rule and non-array input', () => {
  assert.throws(() => path([], { fillRule: 'bogus' }), TypeError);
  assert.throws(() => path('nope'), TypeError);
  assert.throws(() => subpath('nope'), TypeError);
});

test('pathBoundingBox unions segment boxes across subpaths', () => {
  const p = path([
    subpath([line(vec2(0, 0), vec2(2, 1))]),
    // Semicircle from (4,0) to (8,0), radius 2, positive sweep — bulges to y = −2.
    subpath([arc(vec2(4, 0), vec2(8, 0), 2, 2, 0, false, true)]),
  ]);
  const b = pathBoundingBox(p);
  assert.ok(Math.abs(b.minX - 0) <= 1e-9);
  assert.ok(Math.abs(b.minY - -2) <= 1e-6);
  assert.ok(Math.abs(b.maxX - 8) <= 1e-9);
  assert.ok(Math.abs(b.maxY - 1) <= 1e-9);
});

test('pathBoundingBox of an empty path is null', () => {
  assert.equal(pathBoundingBox(path([])), null);
  assert.equal(pathBoundingBox(path([subpath([])])), null);
});
