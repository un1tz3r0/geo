import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vec2 } from '../../src/core/vec2.js';
import { line, quad, cubic, arc, pointAt } from '../../src/core/segment.js';
import { path, subpath } from '../../src/core/path.js';
import { parsePath } from '../../src/io/svg.js';
import { pathArea, subpathArea, segmentArea } from '../../src/core/area.js';
import { reverseSubpath, pathBoundingBox } from '../../src/core/path.js';
import { rasterize } from '../../src/raster/rasterize.js';
import { fitTransform } from '../../src/raster/edges.js';

// Shoelace over a dense flattening — an independent oracle that converges to the true
// area from below for convex shapes and to within O(h²) generally.
function polygonArea(pth, steps = 2000) {
  let sum = 0;
  for (const sp of pth.subpaths) {
    const pts = [];
    // Include each segment's endpoint (i ≤ steps): dropping it would replace the tail of
    // the last segment *and* the closing chord with a single edge, losing a real sliver.
    // Duplicated vertices at junctions are harmless to the shoelace sum.
    for (const seg of sp.segments) {
      for (let i = 0; i <= steps; i++) pts.push(pointAt(seg, i / steps));
    }
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      sum += 0.5 * (a.x * b.y - a.y * b.x);
    }
  }
  return sum;
}

test('pathArea: polygons are exact', () => {
  // Unit square, counter-clockwise in a y-up frame.
  const square = parsePath('M0 0 L1 0 L1 1 L0 1 Z');
  assert.ok(Math.abs(pathArea(square) - 1) < 1e-15, `${pathArea(square)}`);

  // 3-4-5 triangle: area 6.
  const tri = parsePath('M0 0 L4 0 L4 3 Z');
  assert.ok(Math.abs(pathArea(tri) - 6) < 1e-15);

  // A 10×4 rectangle placed away from the origin — the origin-referred derivation must
  // not leak position into the answer.
  const rect = parsePath('M100 50 L110 50 L110 54 L100 54 Z');
  assert.ok(Math.abs(pathArea(rect) - 40) < 1e-12, `${pathArea(rect)}`);
});

test('pathArea: reversing orientation flips the sign', () => {
  const sp = parsePath('M0 0 L4 0 L4 3 Z').subpaths[0];
  assert.ok(Math.abs(subpathArea(sp) + subpathArea(reverseSubpath(sp))) < 1e-12);
});

test('pathArea: a full circle of arcs is exactly πr²', () => {
  const r = 3;
  const circle = parsePath(`M${r} 0 A${r} ${r} 0 0 1 -${r} 0 A${r} ${r} 0 0 1 ${r} 0 Z`);
  const want = Math.PI * r * r;
  assert.ok(Math.abs(pathArea(circle) - want) < 1e-12, `${pathArea(circle)} vs ${want}`);
});

test('pathArea: elliptical and rotated arcs', () => {
  // Full ellipse rx=5, ry=2 → area π·rx·ry.
  const ell = parsePath('M5 0 A5 2 0 0 1 -5 0 A5 2 0 0 1 5 0 Z');
  assert.ok(Math.abs(pathArea(ell) - Math.PI * 10) < 1e-12, `${pathArea(ell)}`);

  // The same ellipse rotated 30° — a rigid motion must not change the area.
  const rot = parsePath('M4.330127018922194 2.5 A5 2 30 0 1 -4.330127018922194 -2.5 A5 2 30 0 1 4.330127018922194 2.5 Z');
  assert.ok(Math.abs(pathArea(rot) - Math.PI * 10) < 1e-9, `${pathArea(rot)}`);

  // Half-disc: semicircular arc closed by its implicit chord → πr²/2.
  const half = parsePath('M4 0 A4 4 0 0 1 -4 0 Z');
  assert.ok(Math.abs(pathArea(half) - Math.PI * 8) < 1e-12, `${pathArea(half)}`);
});

test('pathArea: curved shapes match a dense-flattening oracle', () => {
  const cases = [
    'M0 0 Q5 8 10 0 Z',
    'M0 0 C3 9 7 9 10 0 Z',
    'M0 0 C4 6 8 -6 12 0 L12 -4 L0 -4 Z',
    'M2 2 A2 2 0 0 1 6 2 L6 6 Q4 9 2 6 Z',
  ];
  for (const d of cases) {
    const pth = parsePath(d);
    const exact = pathArea(pth);
    const approx = polygonArea(pth);
    assert.ok(Math.abs(exact - approx) < 1e-4, `${d}: exact ${exact} vs sampled ${approx}`);
  }
});

test('pathArea: open subpaths close implicitly, matching fill semantics', () => {
  const open = parsePath('M0 0 L4 0 L4 3');
  const closed = parsePath('M0 0 L4 0 L4 3 Z');
  assert.ok(Math.abs(pathArea(open) - pathArea(closed)) < 1e-15);
});

test('pathArea: a hole wound the other way subtracts', () => {
  // 10×10 square CCW with a 2×2 square CW inside it.
  const outer = parsePath('M0 0 L10 0 L10 10 L0 10 Z').subpaths[0];
  const hole = reverseSubpath(parsePath('M4 4 L6 4 L6 6 L4 6 Z').subpaths[0]);
  assert.ok(Math.abs(pathArea(path([outer, hole])) - 96) < 1e-12);
});

test('pathArea: degenerate inputs are zero, unknown types throw', () => {
  assert.equal(pathArea(path([])), 0);
  assert.equal(pathArea(path([subpath([])])), 0);
  assert.equal(segmentArea(line(vec2(3, 3), vec2(3, 3))), 0);
  assert.throws(() => segmentArea({ type: 'blob' }), TypeError);
});

test('segmentArea: each type agrees with a dense sampling of its own sweep', () => {
  const segs = [
    line(vec2(1, 2), vec2(7, 5)),
    quad(vec2(0, 0), vec2(5, 6), vec2(10, 1)),
    cubic(vec2(0, 0), vec2(3, 7), vec2(7, -7), vec2(10, 2)),
    arc(vec2(0, 0), vec2(6, 4), 5, 3, 0.4, false, true),
  ];
  for (const seg of segs) {
    // ½∫(x y′ − y x′) dt by dense trapezoid over the chord fan from the origin.
    let sampled = 0;
    const n = 20000;
    for (let i = 0; i < n; i++) {
      const p = pointAt(seg, i / n);
      const q = pointAt(seg, (i + 1) / n);
      sampled += 0.5 * (p.x * q.y - p.y * q.x);
    }
    assert.ok(
      Math.abs(segmentArea(seg) - sampled) < 1e-5,
      `${seg.type}: ${segmentArea(seg)} vs ${sampled}`,
    );
  }
});

test('pathArea: magnitude agrees with rasterized coverage', () => {
  // An independent check against the F4 rasterizer: coverage sums to the filled area in
  // device pixels, so dividing by the transform's scale² returns path-space area.
  const shapes = [
    'M0 0 L10 0 L10 6 L0 6 Z',
    'M5 0 A5 5 0 0 1 -5 0 A5 5 0 0 1 5 0 Z',
    'M0 0 C4 8 12 8 16 0 L16 -3 L0 -3 Z',
  ];
  for (const d of shapes) {
    const pth = parsePath(d);
    const box = pathBoundingBox(pth);
    const transform = fitTransform(box, 400, 400, { margin: 4 });
    const cov = rasterize(pth, { width: 400, height: 400, transform });
    const pixels = cov.data.reduce((x, y) => x + y, 0);
    const scale = Math.abs(transform.a); // uniform fit: a == d
    const rasterArea = pixels / (scale * scale);
    const exact = Math.abs(pathArea(pth));
    assert.ok(
      Math.abs(exact - rasterArea) / exact < 2e-3,
      `${d}: exact ${exact} vs raster ${rasterArea}`,
    );
  }
});
