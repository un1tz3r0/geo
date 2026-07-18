import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vec2 } from '../../src/core/vec2.js';
import { line } from '../../src/core/segment.js';
import {
  subpath,
  path,
  subpathStart,
  subpathEnd,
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
