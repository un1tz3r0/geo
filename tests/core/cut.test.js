import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vec2, dist } from '../../src/core/vec2.js';
import { line, arc, arcLength, pointAt } from '../../src/core/segment.js';
import { subpath, path } from '../../src/core/path.js';
import { parsePath } from '../../src/io/svg.js';
import { cutPath, boundarySegments } from '../../src/core/cut.js';
import { nearestPointToPath } from '../../src/core/nearest.js';

// Boundary length including the implicit Z chord (the cut output materializes it).
const totalLength = (pth) =>
  pth.subpaths.reduce(
    (s, sp) => s + boundarySegments(sp).reduce((t, seg) => t + arcLength(seg), 0),
    0,
  );

// The cut result must be the same geometry: every dense sample of every piece lies on
// the original, and total boundary length is preserved.
function assertSameGeometry(cut, original, lenTol = 1e-9) {
  const lc = totalLength(cut);
  const lo = totalLength(original);
  assert.ok(Math.abs(lc - lo) <= lenTol * Math.max(1, lo), `length ${lc} vs ${lo}`);
  for (const sp of cut.subpaths) {
    for (const seg of sp.segments) {
      for (const t of [0.25, 0.5, 0.75]) {
        const hit = nearestPointToPath(pointAt(seg, t), original);
        assert.ok(hit.dist < 1e-7, `piece sample on original (dist ${hit.dist})`);
      }
    }
  }
}

const openLine = (x0, y0, x1, y1) =>
  path([subpath([line(vec2(x0, y0), vec2(x1, y1))], { closed: false })]);

test('cutPath: crossing lines split one segment into two at the crossing', () => {
  const a = openLine(0, 0, 10, 0);
  const b = openLine(4, -5, 4, 5);
  const cut = cutPath(a, b);
  assert.equal(cut.subpaths.length, 1);
  assert.equal(cut.subpaths[0].closed, false);
  assert.equal(cut.subpaths[0].segments.length, 2);
  assert.ok(dist(cut.subpaths[0].segments[0].p1, vec2(4, 0)) < 1e-9);
  assertSameGeometry(cut, a);
});

test('cutPath: no intersections leaves the drawn geometry unchanged', () => {
  const a = openLine(0, 0, 10, 0);
  const b = openLine(0, 5, 10, 5);
  const cut = cutPath(a, b);
  assert.equal(cut.subpaths[0].segments.length, 1);
  assertSameGeometry(cut, a);
});

test('cutPath: overlapping squares each gain a cut per crossed side', () => {
  // Classic union setup: [0,10]² and [5,15]² cross at (10,5) and (5,10).
  const A = parsePath('M0 0 L10 0 L10 10 L0 10 Z');
  const B = parsePath('M5 5 L15 5 L15 15 L5 15 Z');
  const cutA = cutPath(A, B);
  const cutB = cutPath(B, A);
  // 4 explicit sides + materialized Z chord = 5 boundary segments; 2 get split once.
  assert.equal(cutA.subpaths[0].segments.length, 6);
  assert.equal(cutB.subpaths[0].segments.length, 6);
  assert.equal(cutA.subpaths[0].closed, true);
  assertSameGeometry(cutA, A);
  assertSameGeometry(cutB, B);
  const ends = cutA.subpaths[0].segments.map((s) => s.p1 ?? null);
  assert.ok(ends.some((p) => p && dist(p, vec2(10, 5)) < 1e-9), 'cut at (10,5)');
  assert.ok(ends.some((p) => p && dist(p, vec2(5, 10)) < 1e-9), 'cut at (5,10)');
});

test('cutPath: a cut through the implicit Z chord splits the materialized chord', () => {
  // Triangle closed by Z: chord from (10,10) back to (0,0); vertical line hits it at (5,5).
  const A = parsePath('M0 0 L10 0 L10 10 Z');
  const B = openLine(5, 2, 5, 20);
  const cut = cutPath(A, B);
  // Sides: (0,0)→(10,0) [no hit... x=5 crosses y=0 at (5,0)? B spans y∈[2,20]: no],
  // (10,0)→(10,10) [no], chord (10,10)→(0,0) [hit at (5,5)] → 3 boundary + 1 = 4.
  assert.equal(cut.subpaths[0].segments.length, 4);
  assertSameGeometry(cut, parsePath('M0 0 L10 0 L10 10 L0 0 Z'));
});

test('cutPath: line through a circle splits both arcs', () => {
  const circle = parsePath('M1 4 A3 3 0 0 0 7 4 A3 3 0 0 0 1 4 Z'); // center (4,4) r=3
  const cutter = openLine(4, -2, 4, 10);
  const cut = cutPath(circle, cutter);
  const segs = cut.subpaths[0].segments;
  assert.equal(segs.length, 4);
  assert.ok(segs.every((s) => s.type === 'arc'));
  const ends = segs.map((s) => s.p1);
  assert.ok(ends.some((p) => dist(p, vec2(4, 7)) < 1e-7), 'split at (4,7)');
  assert.ok(ends.some((p) => dist(p, vec2(4, 1)) < 1e-7), 'split at (4,1)');
  assertSameGeometry(cut, circle, 1e-7);
});

test('cutPath: partial shared edge cuts at the overlap interval endpoints', () => {
  const A = parsePath('M0 0 L10 0 L10 10 L0 10 Z');
  const B = parsePath('M10 3 L20 3 L20 7 L10 7 Z'); // left edge shares x=10, y∈[3,7]
  const cut = cutPath(A, B);
  // A's right side splits at y=3 and y=7 → 4 boundary (3 sides + chord) + 2 = 6 pieces.
  assert.equal(cut.subpaths[0].segments.length, 6);
  const ends = cut.subpaths[0].segments.map((s) => s.p1);
  assert.ok(ends.some((p) => dist(p, vec2(10, 3)) < 1e-9), 'cut at (10,3)');
  assert.ok(ends.some((p) => dist(p, vec2(10, 7)) < 1e-9), 'cut at (10,7)');
  assertSameGeometry(cut, A);
});

test('cutPath: cuts land on arc geometry exactly (multi-split single segment)', () => {
  // One quarter arc crossed twice by a slanted line.
  const quarter = path([
    subpath([arc(vec2(0, 5), vec2(5, 0), 5, 5, 0, false, false)], { closed: false }),
  ]);
  const chordLine = openLine(0.5, 5.2, 5.2, 0.5); // secant: hits the quarter twice
  const cut = cutPath(quarter, chordLine);
  assert.equal(cut.subpaths[0].segments.length, 3);
  assertSameGeometry(cut, quarter, 1e-7);
});
