import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeByDistance,
  dissolveDegenerate,
  adjustResolution,
  cleanPath,
  CORNER_ANGLE,
} from '../../src/core/clean.js';
import { parsePath, serializePath } from '../../src/io/svg.js';
import { validatePath } from '../../src/core/path.js';
import { pathArea } from '../../src/core/area.js';
import { pathLength } from '../../src/core/sample.js';
import { linearizePath } from '../../src/core/linearize.js';
import { cutPath } from '../../src/core/cut.js';
import { pointAt, nearestPoint, tangentAt } from '../../src/core/segment.js';
import { vec2 } from '../../src/core/vec2.js';
import { attrsOf, invariant } from '../../src/core/attributes.js';

const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;
const segCount = (p) => p.subpaths.reduce((n, sp) => n + sp.segments.length, 0);

// Worst distance from any point of `got` to the geometry of `want` — how far cleanup moved
// the shape, which is the only thing a tolerance can honestly promise.
function deviationFrom(got, want) {
  let worst = 0;
  for (const sp of got.subpaths) {
    for (const seg of sp.segments) {
      for (let k = 0; k <= 12; k++) {
        const q = pointAt(seg, k / 12);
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

// --- mergeByDistance -----------------------------------------------------------------------

test('welding collapses a segment shorter than the tolerance', () => {
  const p = parsePath('M0 0 L10 0 L10.0001 0.0001 L10 10');
  const got = mergeByDistance(p, 0.01);
  assert.deepEqual(validatePath(got), []);
  assert.equal(segCount(got), 2, 'the hairline segment is gone');
  assert.ok(deviationFrom(got, p) < 0.01);
});

test('welding leaves a path with nothing to weld alone', () => {
  const p = parsePath('M0 0 L10 0 L10 10 L0 10 Z');
  assert.equal(serializePath(mergeByDistance(p, 0.01)), serializePath(p));
});

test('the scope ladder controls how much topology may change', () => {
  // Ends that meet, but as two separate subpaths.
  const two = parsePath('M0 0 L10 0 L10 10 M10.001 10 L0 10 L0 0.001');
  const connected = mergeByDistance(two, 0.01, { scope: 'connected' });
  assert.equal(connected.subpaths.length, 2, 'connected never joins subpaths');

  const joined = mergeByDistance(two, 0.01, { scope: 'path' });
  assert.equal(joined.subpaths.length, 1, 'path scope chains them');
  assert.deepEqual(validatePath(joined), []);

  // An open subpath whose own ends meet closes at subpath scope.
  const nearlyClosed = parsePath('M0 0 L10 0 L10 10 L0 10 L0 0.001');
  assert.equal(mergeByDistance(nearlyClosed, 0.01, { scope: 'connected' }).subpaths[0].closed, false);
  const shut = mergeByDistance(nearlyClosed, 0.01, { scope: 'subpath' });
  assert.equal(shut.subpaths[0].closed, true);
  assert.deepEqual(validatePath(shut), []);
});

test('the normalDot window stops a hairpin welding shut', () => {
  // A fold-back: the path runs out and doubles straight back, so the two junction normals
  // oppose. Welding it would silently delete the spike.
  const hairpin = parsePath('M0 0 L10 0 L10.0001 0 L0 0.0001');
  const unguarded = mergeByDistance(hairpin, 0.01);
  const guarded = mergeByDistance(hairpin, 0.01, { normalDot: [0.5, 1] });
  assert.ok(segCount(guarded) >= segCount(unguarded), 'the window can only prevent welds');
  assert.equal(segCount(guarded), segCount(hairpin), 'nothing welded through the gate');
  assert.deepEqual(validatePath(guarded), []);
});

test('mergeByDistance validates its arguments and does not mutate', () => {
  const p = parsePath('M0 0 L10 0');
  const before = serializePath(p);
  assert.throws(() => mergeByDistance(p, -1), RangeError);
  assert.throws(() => mergeByDistance(p, 1, { scope: 'universe' }), TypeError);
  mergeByDistance(p, 1);
  assert.equal(serializePath(p), before);
});

// --- dissolveDegenerate ----------------------------------------------------------------------

test('dissolve drops duplicate points and empty subpaths', () => {
  const p = parsePath('M0 0 L10 0 L10 0 L10 10');
  const got = dissolveDegenerate(p, { tolerance: 1e-6 });
  assert.equal(segCount(got), 2);
  assert.deepEqual(validatePath(got), []);
  assert.ok(close(pathLength(got), pathLength(p), 1e-6));
});

test('dissolve removes a subpath that is nothing but a dot', () => {
  const p = parsePath('M0 0 L10 0 M5 5 L5.0000001 5');
  const got = dissolveDegenerate(p, { tolerance: 1e-6 });
  assert.equal(got.subpaths.length, 1);
});

test('dissolve can rejoin subpaths whose ends coincide', () => {
  const p = parsePath('M0 0 L10 0 M10 0 L10 10');
  assert.equal(dissolveDegenerate(p, { tolerance: 1e-6 }).subpaths.length, 2, 'not by default');
  const joined = dissolveDegenerate(p, { tolerance: 1e-6, join: true });
  assert.equal(joined.subpaths.length, 1);
  assert.deepEqual(validatePath(joined), []);
  assert.ok(close(pathLength(joined), 20, 1e-6));
});

// --- adjustResolution: the lossless end ------------------------------------------------------

test('resolution 1 merges a collinear run and nothing else', () => {
  const p = parsePath('M0 0 L2 0 L5 0 L10 0 L10 5');
  const got = adjustResolution(p);
  assert.equal(segCount(got), 2, 'four collinear pieces become one line, the corner survives');
  assert.equal(serializePath(got), 'M 0 0 L 10 0 L 10 5');
  assert.ok(close(pathLength(got), pathLength(p), 1e-9), 'exactly lossless');
});

test('resolution 1 merges a subdivided arc run back into one arc', () => {
  // The exact inverse of subdivision: cut a circle, then put it back together.
  const circle = parsePath('M0 5 A5 5 0 0 1 10 5 A5 5 0 0 1 0 5 Z');
  const split = cutPath(circle, parsePath('M5 -9 L5 19'));
  assert.ok(segCount(split) > segCount(circle), 'the cut really did subdivide');
  const got = adjustResolution(split);
  assert.equal(segCount(got), segCount(circle));
  assert.ok(got.subpaths[0].segments.every((s) => s.type === 'arc'), 'still true arcs');
  assert.ok(close(Math.abs(pathArea(got)), Math.abs(pathArea(split)), 1e-9), 'area unchanged');
  assert.deepEqual(validatePath(got), []);
});

test('resolution 1 refuses to merge arcs that only look similar', () => {
  // Same radii, different centres: merging these would move the curve.
  const p = parsePath('M0 0 A5 5 0 0 1 10 0 A5 5 0 0 0 20 0');
  const got = adjustResolution(p);
  assert.equal(segCount(got), 2, 'opposite sweeps are not one arc');
  assert.ok(close(pathLength(got), pathLength(p), 1e-9));
});

test('resolution 1 never merges a run into an arc of a full turn', () => {
  // SVG's endpoint form cannot express a 2π arc — the endpoints would coincide.
  const circle = parsePath('M0 5 A5 5 0 0 1 10 5 A5 5 0 0 1 0 5 Z');
  const got = adjustResolution(circle);
  assert.deepEqual(validatePath(got), []);
  assert.ok(segCount(got) >= 2, 'the circle stays in at least two arcs');
  assert.ok(close(Math.abs(pathArea(got)), Math.PI * 25, 1e-6));
});

// --- adjustResolution: the lossy end ----------------------------------------------------------

test('resolution 0 refits a flattened cubic within tolerance', () => {
  const curve = parsePath('M0 0 C10 20 30 -10 40 10');
  const flat = linearizePath(curve, 0.02);
  assert.ok(segCount(flat) > 30, `flattening produced ${segCount(flat)} segments`);
  for (const tol of [0.05, 0.2]) {
    const got = adjustResolution(flat, { resolution: 0, tolerance: tol });
    assert.ok(segCount(got) < 5, `${segCount(got)} segments at tolerance ${tol}`);
    assert.ok(deviationFrom(got, curve) <= tol, `deviation exceeded ${tol}`);
    assert.deepEqual(validatePath(got), []);
  }
});

test('refitting never rounds off a corner', () => {
  // The corner threshold is a *design* angle, not a numeric epsilon: a flattened curve's
  // junctions turn by several degrees, so an epsilon would make every junction a corner
  // and the refit would silently do nothing.
  assert.ok(CORNER_ANGLE > 0.1, 'the threshold must exceed flattening turns');
  const square = parsePath('M0 0 L10 0 L10 10 L0 10 Z');
  const subdivided = linearizePath(square, 0.01);
  const got = adjustResolution(subdivided, { resolution: 0, tolerance: 0.5 });
  assert.equal(serializePath(got), serializePath(square), 'the square comes back exactly');
});

test('resolution scales the budget monotonically', () => {
  const flat = linearizePath(parsePath('M0 0 C10 20 30 -10 40 10'), 0.02);
  let prev = 0;
  for (const resolution of [1, 0.75, 0.5, 0.25, 0]) {
    const got = adjustResolution(flat, { resolution, tolerance: 0.3 });
    const n = segCount(got);
    assert.ok(n >= 1);
    if (prev) assert.ok(n <= prev, `resolution ${resolution} gave ${n}, up from ${prev}`);
    prev = n;
  }
});

test('both extremes preserve the geometry', () => {
  const shapes = [
    'M0 0 L2 0 L5 0 L10 0 L10 5',
    'M0 5 A5 5 0 0 1 10 5 A5 5 0 0 1 0 5 Z',
    'M0 0 C10 20 30 -10 40 10',
    'M0 0 L10 0 L10 10 L0 10 Z',
  ];
  for (const d of shapes) {
    const p = parsePath(d);
    const lossless = adjustResolution(p, { resolution: 1 });
    assert.ok(deviationFrom(lossless, p) < 1e-9, `${d}: resolution 1 moved the curve`);
    const loose = adjustResolution(p, { resolution: 0, tolerance: 0.05 });
    assert.ok(deviationFrom(loose, p) <= 0.05, `${d}: resolution 0 exceeded its budget`);
    assert.deepEqual(validatePath(loose), [], d);
  }
});

test('adjustResolution clamps a nonsense resolution instead of throwing', () => {
  const p = parsePath('M0 0 L2 0 L5 0 L10 0');
  assert.equal(segCount(adjustResolution(p, { resolution: 99 })), 1);
  assert.equal(segCount(adjustResolution(p, { resolution: -5, tolerance: 0.1 })), 1);
});

// --- cleanPath --------------------------------------------------------------------------------

test('cleanPath composes the three stages in order', () => {
  // A hairline, a duplicate point and a collinear run, all at once.
  const messy = parsePath('M0 0 L5 0 L10 0 L10 0.000001 L10 10 L10 10 L0 10 Z');
  const got = cleanPath(messy, { tolerance: 1e-3 });
  assert.deepEqual(validatePath(got), []);
  assert.ok(segCount(got) < segCount(messy));
  assert.ok(deviationFrom(got, messy) < 1e-3);
  assert.ok(close(Math.abs(pathArea(got)), Math.abs(pathArea(messy)), 1e-3));
});

test('cleanPath at resolution 0 also refits', () => {
  const flat = linearizePath(parsePath('M0 0 C10 20 30 -10 40 10'), 0.02);
  const tidy = cleanPath(flat, { tolerance: 1e-6, resolution: 0, resolutionTolerance: 0.2 });
  assert.ok(segCount(tidy) < 5, `${segCount(tidy)} segments`);
  assert.deepEqual(validatePath(tidy), []);
});

test('cleanPath on already-clean geometry is a no-op', () => {
  for (const d of ['M0 0 L10 0 L10 10 L0 10 Z', 'M0 5 A5 5 0 0 1 10 5 A5 5 0 0 1 0 5 Z']) {
    const p = parsePath(d);
    assert.equal(serializePath(cleanPath(p)), serializePath(p), d);
  }
});

test('the cleanups tag their output when asked', () => {
  const tag = { pass: invariant('tidy') };
  const p = parsePath('M0 0 L5 0 L10 0');
  for (const [name, got] of [
    ['merge', mergeByDistance(p, 1e-6, { outAttrs: tag })],
    ['dissolve', dissolveDegenerate(p, { outAttrs: tag })],
    ['resolution', adjustResolution(p, { outAttrs: tag })],
    ['clean', cleanPath(p, { outAttrs: tag })],
  ]) {
    for (const seg of got.subpaths.flatMap((sp) => sp.segments)) {
      assert.equal(attrsOf(seg).pass.value, 'tidy', name);
    }
  }
});

test('the cleanups survive empty and degenerate input', () => {
  const empty = parsePath('');
  for (const fn of [
    (p) => mergeByDistance(p, 1),
    (p) => dissolveDegenerate(p),
    (p) => adjustResolution(p),
    (p) => cleanPath(p),
  ]) {
    const got = fn(empty);
    assert.deepEqual(validatePath(got), []);
    assert.equal(got.subpaths.length, 0);
  }
});
