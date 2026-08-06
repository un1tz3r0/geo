import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vec2, dot, len } from '../../src/core/vec2.js';
import { arcLength, arcLengthTo, tAtLength, line } from '../../src/core/segment.js';
import { samplePath, nodeNormals, pathLength, pointAtLength } from '../../src/core/sample.js';
import { nearestPointToPath } from '../../src/core/nearest.js';
import { subpath, path } from '../../src/core/path.js';
import { parsePath } from '../../src/io/svg.js';

const SEGS = {
  line: parsePath('M0 0 L6 3').subpaths[0].segments[0],
  quad: parsePath('M0 0 Q3 6 6 0').subpaths[0].segments[0],
  cubic: parsePath('M0 0 C1 5 5 5 6 0').subpaths[0].segments[0],
  arc: parsePath('M0 0 A4 3 0.5 0 1 6 2').subpaths[0].segments[0],
};

test('tAtLength inverts arcLengthTo across all segment types', () => {
  for (const [name, seg] of Object.entries(SEGS)) {
    const L = arcLength(seg);
    let prev = -1;
    for (let i = 0; i <= 10; i++) {
      const s = (i / 10) * L;
      const t = tAtLength(seg, s);
      assert.ok(
        Math.abs(arcLengthTo(seg, t) - s) <= 1e-6 * Math.max(1, L),
        `${name}: arcLengthTo(tAtLength(${s})) drift`,
      );
      assert.ok(t >= prev, `${name}: tAtLength must be monotone in s`);
      prev = t;
    }
    assert.equal(tAtLength(seg, -1), 0);
    assert.equal(tAtLength(seg, L + 1), 1);
  }
});

test('samplePath count mode: exact count, s spans [0, L], on-path points', () => {
  const p = parsePath('M0 0 C1 5 5 5 6 0 L10 0');
  const L = p.subpaths[0].segments.reduce((a, seg) => a + arcLength(seg), 0);
  const samples = samplePath(p, { count: 9 });
  assert.equal(samples.length, 9);
  assert.equal(samples[0].s, 0);
  assert.ok(Math.abs(samples[8].s - L) <= 1e-9 * Math.max(1, L));
  for (const smp of samples) {
    // Every sample lies on the path (F2 × F3 cross-check).
    assert.ok(nearestPointToPath(smp.point, p).dist <= 1e-6, `s=${smp.s} off path`);
    // Unit, orthogonal frame.
    assert.ok(Math.abs(len(smp.tangent) - 1) <= 1e-9);
    assert.ok(Math.abs(len(smp.normal) - 1) <= 1e-9);
    assert.ok(Math.abs(dot(smp.tangent, smp.normal)) <= 1e-9);
  }
});

test('samplePath spacing mode: consecutive Δs equals spacing', () => {
  const p = parsePath('M0 0 Q5 8 10 0');
  const spacing = 1.25;
  const samples = samplePath(p, { spacing });
  for (let i = 0; i + 2 < samples.length; i++) {
    // All but the final (endpoint) gap.
    assert.ok(Math.abs(samples[i + 1].s - samples[i].s - spacing) <= 1e-9);
  }
  const L = arcLength(p.subpaths[0].segments[0]);
  assert.ok(Math.abs(samples[samples.length - 1].s - L) <= 1e-9 * Math.max(1, L));
});

test('samplePath on a closed subpath has no duplicate seam sample', () => {
  const square = parsePath('M0 0 L4 0 L4 4 L0 4 Z');
  const samples = samplePath(square, { count: 8 });
  assert.equal(samples.length, 8);
  // s = L (seam duplicate of s = 0) must not appear: max s is L·7/8 = 14.
  assert.ok(Math.abs(samples[7].s - 14) <= 1e-9);
  const first = samples[0].point;
  const last = samples[7].point;
  assert.ok(Math.hypot(first.x - last.x, first.y - last.y) > 1);
});

test('samplePath validates its options', () => {
  const p = parsePath('M0 0 L1 0');
  assert.throws(() => samplePath(p, {}), TypeError);
  assert.throws(() => samplePath(p, { count: 4, spacing: 1 }), TypeError);
  assert.throws(() => samplePath(p, { count: 1 }), TypeError);
  assert.throws(() => samplePath(p, { spacing: 0 }), TypeError);
});

test('nodeNormals: unit square corners get diagonal bisector normals', () => {
  const square = parsePath('M0 0 L4 0 L4 4 L0 4 Z');
  const nodes = nodeNormals(square);
  assert.equal(nodes.length, 4); // closed: one node per segment
  const r = Math.SQRT1_2;
  // Traversal is clockwise in y-up terms; left normals bisect outward or inward
  // consistently — check unit length, diagonal direction, and consistency.
  for (const nd of nodes) {
    assert.ok(Math.abs(len(nd.normal) - 1) <= 1e-9);
    assert.ok(Math.abs(Math.abs(nd.normal.x) - r) <= 1e-9);
    assert.ok(Math.abs(Math.abs(nd.normal.y) - r) <= 1e-9);
  }
  // Node 0 is the wrap junction at (0,0).
  assert.deepEqual(nodes[0].point, { x: 0, y: 0 });
  assert.notDeepEqual(nodes[0].tangentIn, nodes[0].tangentOut);
});

test('nodeNormals: open endpoints use the single available tangent', () => {
  const open = parsePath('M0 0 L4 0 L4 4');
  const nodes = nodeNormals(open);
  assert.equal(nodes.length, 3); // 2 segments → 3 nodes
  assert.deepEqual(nodes[0].tangentIn, nodes[0].tangentOut);
  assert.deepEqual(nodes[2].tangentIn, nodes[2].tangentOut);
  // Middle node bisects the right-angle turn.
  const mid = nodes[1];
  assert.ok(Math.abs(len(mid.normal) - 1) <= 1e-9);
  assert.ok(Math.abs(Math.abs(mid.normal.x) - Math.SQRT1_2) <= 1e-9);
});

test('nodeNormals: collinear join keeps the plain left normal', () => {
  const p = path([
    subpath([line(vec2(0, 0), vec2(2, 0)), line(vec2(2, 0), vec2(5, 0))]),
  ]);
  const nodes = nodeNormals(p);
  // Left normal of +x travel is (0, 1) with the y-up +90° convention.
  assert.ok(Math.abs(nodes[1].normal.x) <= 1e-12);
  assert.ok(Math.abs(Math.abs(nodes[1].normal.y) - 1) <= 1e-12);
});

test('nodeNormals: 180° cusp falls back to perp(tangentIn)', () => {
  const p = path([
    subpath([line(vec2(0, 0), vec2(4, 0)), line(vec2(4, 0), vec2(0, 0))]),
  ]);
  const nodes = nodeNormals(p);
  const cusp = nodes[1]; // tangents +x then −x: bisector sum cancels
  assert.ok(Math.abs(len(cusp.normal) - 1) <= 1e-9);
  // perp of tIn = perp(+x) — the documented fallback.
  assert.ok(Math.abs(cusp.normal.x) <= 1e-12);
});

// --- path-global arc-length parameterization (point along path) ------------------------

test('pathLength sums subpaths and includes the implicit closing chord', () => {
  assert.ok(Math.abs(pathLength(parsePath('M0 0 L3 0 L3 4')) - 7) < 1e-9);
  // closed triangle: the Z chord (5) counts toward the boundary length
  assert.ok(Math.abs(pathLength(parsePath('M0 0 L3 0 L3 4 Z')) - 12) < 1e-9);
  // two subpaths accumulate
  assert.ok(Math.abs(pathLength(parsePath('M0 0 L3 0 M10 0 L10 4')) - 7) < 1e-9);
  // and can be restricted to one
  const two = parsePath('M0 0 L3 0 M10 0 L10 4');
  assert.ok(Math.abs(pathLength(two, { subpath: 0 }) - 3) < 1e-9);
  assert.ok(Math.abs(pathLength(two, { subpath: 1 }) - 4) < 1e-9);
});

test('pointAtLength walks a polyline by arc length', () => {
  const p = parsePath('M0 0 L10 0 L10 10');
  const at = (s) => pointAtLength(p, s).point;
  assert.deepEqual(at(0), { x: 0, y: 0 });
  assert.ok(Math.abs(at(4).x - 4) < 1e-9 && Math.abs(at(4).y) < 1e-9);
  assert.ok(Math.abs(at(10).x - 10) < 1e-9 && Math.abs(at(10).y) < 1e-9);
  assert.ok(Math.abs(at(15).x - 10) < 1e-9 && Math.abs(at(15).y - 5) < 1e-9);
  const end = pointAtLength(p, 20);
  assert.ok(Math.abs(end.point.y - 10) < 1e-9);
  assert.equal(end.segIndex, 1);
});

test('pointAtLength reports tangent and normal consistently with samplePath', () => {
  const p = parsePath('M0 0 C2 6 8 6 10 0');
  const total = pathLength(p);
  for (const u of [0, 0.25, 0.5, 0.75, 1]) {
    const got = pointAtLength(p, u * total);
    const want = samplePath(p, { count: 5 })[Math.round(u * 4)];
    assert.ok(Math.hypot(got.point.x - want.point.x, got.point.y - want.point.y) < 1e-7);
    assert.ok(Math.abs(got.tangent.x - want.tangent.x) < 1e-7);
    assert.ok(Math.abs(got.normal.y - want.normal.y) < 1e-7);
    assert.ok(Math.abs(len(got.tangent) - 1) < 1e-9);
  }
});

test('pointAtLength crosses subpath boundaries in order', () => {
  const p = parsePath('M0 0 L4 0 M100 0 L100 6');
  assert.equal(pointAtLength(p, 2).subpathIndex, 0);
  const across = pointAtLength(p, 7); // 4 into subpath 0, then 3 into subpath 1
  assert.equal(across.subpathIndex, 1);
  assert.ok(Math.abs(across.point.x - 100) < 1e-9 && Math.abs(across.point.y - 3) < 1e-9);
  assert.ok(Math.abs(pathLength(p) - 10) < 1e-9);
});

test('the subpath option measures within one subpath only', () => {
  const p = parsePath('M0 0 L4 0 M100 0 L100 6');
  const got = pointAtLength(p, 3, { subpath: 1 });
  assert.equal(got.subpathIndex, 1);
  assert.ok(Math.abs(got.point.y - 3) < 1e-9);
});

test('normalized takes s as a fraction of the applicable total', () => {
  const p = parsePath('M0 0 L4 0 M100 0 L100 6');
  assert.ok(Math.abs(pointAtLength(p, 0.5, { normalized: true }).point.x - 100) < 1e-9);
  const half = pointAtLength(p, 0.5, { subpath: 0, normalized: true });
  assert.ok(Math.abs(half.point.x - 2) < 1e-9);
});

test('out-of-range arc length clamps rather than throwing', () => {
  const p = parsePath('M0 0 L10 0');
  assert.deepEqual(pointAtLength(p, -5).point, { x: 0, y: 0 });
  assert.ok(Math.abs(pointAtLength(p, 1e6).point.x - 10) < 1e-9);
});

test('pointAtLength returns null when there is nothing to walk', () => {
  assert.equal(pointAtLength(path([]), 0), null);
  assert.equal(pointAtLength(path([subpath([])]), 0), null);
  assert.equal(pointAtLength(parsePath('M0 0 L1 0'), 0, { subpath: 7 }), null);
});
