import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vec2, dist } from '../../src/core/vec2.js';
import { line, arc, arcLength, pointAt } from '../../src/core/segment.js';
import { subpath, path } from '../../src/core/path.js';
import { parsePath } from '../../src/io/svg.js';
import {
  cutPath,
  boundarySegments,
  segmentSelfIntersections,
  cutSelfPath,
  pathSelfIntersects,
} from '../../src/core/cut.js';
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

// --- D1: self-cut machinery ---

test('segmentSelfIntersections: loop cubic yields one param pair at a shared point', () => {
  const loop = parsePath('M0 0 C3 3 -2 3 1 0').subpaths[0].segments[0];
  const ts = segmentSelfIntersections(loop);
  assert.equal(ts.length, 2, `params: ${ts}`);
  const [t1, t2] = ts;
  assert.ok(t1 > 0 && t1 < t2 && t2 < 1);
  assert.ok(dist(pointAt(loop, t1), pointAt(loop, t2)) < 1e-6, 'both params hit the double point');
});

test('segmentSelfIntersections: simple segments have none', () => {
  for (const d of ['M0 0 C1 1 2 1 3 0', 'M0 0 L10 5', 'M0 0 Q5 8 10 0', 'M0 5 A5 5 0 0 0 10 5']) {
    assert.deepEqual(segmentSelfIntersections(parsePath(d).subpaths[0].segments[0]), [], d);
  }
});

test('cutSelfPath: bowtie splits both crossing segments at the center', () => {
  const bow = parsePath('M0 0 L10 10 L10 0 L0 10 Z');
  const cut = cutSelfPath(bow);
  assert.equal(cut.subpaths.length, 1);
  assert.equal(cut.subpaths[0].segments.length, 6); // 4 boundary (3 drawn + chord) + 2 cuts
  const ends = cut.subpaths[0].segments.map((s) => pointAt(s, 1));
  assert.equal(ends.filter((p) => dist(p, vec2(5, 5)) < 1e-9).length, 2, 'two pieces end at the crossing');
  assertSameGeometry(cut, bow);
});

test('cutSelfPath: loop cubic splits into three pieces at the double point', () => {
  const p = parsePath('M0 0 C3 3 -2 3 1 0');
  const cut = cutSelfPath(p);
  assert.equal(cut.subpaths[0].segments.length, 3);
  assertSameGeometry(cut, p, 1e-7);
});

test('pathSelfIntersects: false for simple, nested, and disjoint geometry', () => {
  for (const d of [
    'M0 0 L10 0 L10 10 L0 10 Z',
    'M0 0 L10 0 L10 10 L0 10 Z M3 3 L7 3 L7 7 L3 7 Z', // annulus (nested, no contact)
    'M0 0 L10 0 L10 10 L0 10 Z M20 0 L30 0 L30 10 L20 10 Z', // disjoint
    'M0 0 C1 1 2 1 3 0 L4 -1', // smooth open polyline, adjacent touches only
  ]) {
    assert.equal(pathSelfIntersects(parsePath(d)), false, d);
  }
});

test('pathSelfIntersects: true for crossings, overlaps, retraces, loops, and vertex contact', () => {
  for (const d of [
    'M0 0 L10 10 L10 0 L0 10 Z', // bowtie (interior crossing)
    'M0 0 L10 0 L10 10 L0 10 Z M5 5 L15 5 L15 15 L5 15 Z', // crossing subpaths
    'M0 0 L10 0 L10 10 L0 10 Z M0 0 L10 0 L10 10 L0 10 Z', // doubled (coincident) loops
    'M0 0 L10 0 L5 0 L5 5 Z', // adjacent retrace (overlap)
    'M0 0 C3 3 -2 3 1 0', // loop cubic
    'M0 0 L10 0 L10 10 L0 10 Z M10 10 L20 10 L20 20 L10 20 Z', // corner touch (conservative)
  ]) {
    assert.equal(pathSelfIntersects(parsePath(d)), true, d);
  }
});
