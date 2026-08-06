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
  validatePath,
  NONZERO,
  EVENODD,
} from '../../src/core/path.js';
import { parsePath, serializePath } from '../../src/io/svg.js';

test('subpath defaults to open and copies segments', () => {
  const segs = [line(vec2(0, 0), vec2(1, 0))];
  const sp = subpath(segs);
  assert.equal(sp.closed, false);
  assert.notEqual(sp.segments, segs); // defensive copy
  assert.equal(sp.segments.length, 1);
});

test('subpath start/end points', () => {
  // Open: start and end differ. (A *closed* subpath's segments form the whole loop
  // since F21, so its start and end necessarily coincide — see the test below.)
  const sp = subpath([line(vec2(0, 0), vec2(1, 0)), line(vec2(1, 0), vec2(1, 1))], {
    closed: false,
  });
  assert.deepEqual(subpathStart(sp), { x: 0, y: 0 });
  assert.deepEqual(subpathEnd(sp), { x: 1, y: 1 });
  assert.equal(sp.closed, false);
});

test('a closed subpath starts and ends at the same point (F21)', () => {
  const sp = subpath(
    [
      line(vec2(0, 0), vec2(1, 0)),
      line(vec2(1, 0), vec2(1, 1)),
      line(vec2(1, 1), vec2(0, 0)),
    ],
    { closed: true },
  );
  assert.deepEqual(subpathStart(sp), subpathEnd(sp));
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

// --- F21: materialized closing segment + structural invariants ------------------------

test('validatePath accepts well-formed paths and reports nothing', () => {
  assert.deepEqual(validatePath(parsePath('M0 0 L10 0 L10 10 Z')), []);
  assert.deepEqual(validatePath(parsePath('M0 0 L10 0')), []);
  assert.deepEqual(validatePath(parsePath('')), []);
});

test('validatePath catches a closed subpath whose loop is not materialized', () => {
  const bad = path([
    subpath([line(vec2(0, 0), vec2(10, 0)), line(vec2(10, 0), vec2(10, 10))], { closed: true }),
  ]);
  const issues = validatePath(bad);
  assert.equal(issues.length, 1);
  assert.match(issues[0], /closed but its loop is open/);
});

test('validatePath catches a discontinuity between consecutive segments', () => {
  const bad = path([
    subpath([line(vec2(0, 0), vec2(10, 0)), line(vec2(99, 0), vec2(99, 10))], { closed: false }),
  ]);
  const issues = validatePath(bad);
  assert.equal(issues.length, 1);
  assert.match(issues[0], /segment 0 ends at .* but segment 1 starts at/);
});

test('Z materializes the closing chord as a real segment', () => {
  const tri = parsePath('M0 0 L6 0 L6 6 Z');
  const segs = tri.subpaths[0].segments;
  assert.equal(segs.length, 3, 'two drawn edges plus the chord');
  assert.equal(segs[2].type, 'line');
  assert.deepEqual(segs[2].p0, { x: 6, y: 6 });
  assert.deepEqual(segs[2].p1, { x: 0, y: 0 });
  assert.equal(tri.subpaths[0].closed, true);
});

test('Z adds no segment when the loop already closes', () => {
  const explicit = parsePath('M0 0 L6 0 L6 6 L0 0 Z');
  assert.equal(explicit.subpaths[0].segments.length, 3, 'no zero-length duplicate chord');
  assert.deepEqual(validatePath(explicit), []);
});

test('a closed subpath may end in a curve — the reason the chord became explicit', () => {
  // `Z` can only draw a straight line, so this loop could not be expressed at all while
  // the closing segment was implicit.
  const p = parsePath('M0 0 L10 0 C10 10 0 10 0 0 Z');
  const segs = p.subpaths[0].segments;
  assert.equal(segs.length, 2);
  assert.equal(segs[1].type, 'cubic');
  assert.equal(p.subpaths[0].closed, true);
  assert.deepEqual(validatePath(p), []);
});

test('serialization re-implies a straight closing segment as Z, and round-trips', () => {
  const d = 'M 0 0 L 10 0 L 10 10 Z';
  const p = parsePath(d);
  assert.equal(serializePath(p), d, 'the canonical form stays the short one');
  // idempotent through a second cycle, and the segment count is stable
  const again = parsePath(serializePath(p));
  assert.equal(serializePath(again), d);
  assert.equal(again.subpaths[0].segments.length, p.subpaths[0].segments.length);
});

test('a curved closing segment is emitted explicitly, then Z', () => {
  const p = parsePath('M0 0 L10 0 C10 10 0 10 0 0 Z');
  const out = serializePath(p);
  assert.match(out, /C .*Z$/);
  assert.equal(serializePath(parsePath(out)), out, 'idempotent');
  assert.equal(parsePath(out).subpaths[0].segments.length, 2, 'no spurious chord on reparse');
});
