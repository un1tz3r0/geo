import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vec2, dist } from '../../src/core/vec2.js';
import { line, arc, startPoint, endPoint } from '../../src/core/segment.js';
import { subpath, path } from '../../src/core/path.js';
import { stroke } from '../../src/core/stroke.js';
import { containsPoint } from '../../src/core/winding.js';
import { rasterize } from '../../src/raster/rasterize.js';

const hline = () => path([subpath([line(vec2(0, 0), vec2(10, 0))], { closed: false })]);

// CW square over [0,10]² (left normals outward). A closed subpath's segments form the
// whole loop (F21), so the fourth side is a real segment rather than an implicit chord.
const cwSquare = () =>
  path([
    subpath(
      [
        line(vec2(0, 0), vec2(0, 10)),
        line(vec2(0, 10), vec2(10, 10)),
        line(vec2(10, 10), vec2(10, 0)),
        line(vec2(10, 0), vec2(0, 0)),
      ],
      { closed: true },
    ),
  ]);

// Coverage-sum area of a path over the region [x0,x1]×[y0,y1] at `scale` px per unit.
function rasterArea(pth, x0, y0, x1, y1, scale = 4) {
  const buf = rasterize(pth, {
    width: Math.round((x1 - x0) * scale),
    height: Math.round((y1 - y0) * scale),
    transform: { a: scale, b: 0, c: 0, d: scale, e: -x0 * scale, f: -y0 * scale },
  });
  let sum = 0;
  for (const v of buf.data) sum += v;
  return sum / (scale * scale);
}

test('stroke: validates width, cap, and join', () => {
  assert.throws(() => stroke(hline(), {}), TypeError);
  assert.throws(() => stroke(hline(), { width: 0 }), TypeError);
  assert.throws(() => stroke(hline(), { width: -1 }), TypeError);
  assert.throws(() => stroke(hline(), { width: 2, cap: 'flat' }), TypeError);
  assert.throws(() => stroke(hline(), { width: 2, join: 'chamfer' }), TypeError);
});

test('stroke: butt-capped line is the exact rectangle, one closed subpath', () => {
  const out = stroke(hline(), { width: 2 });
  assert.equal(out.fillRule, 'nonzero');
  assert.equal(out.subpaths.length, 1);
  const sp = out.subpaths[0];
  assert.equal(sp.closed, true);
  assert.equal(sp.segments.length, 4);
  assert.ok(sp.segments.every((s) => s.type === 'line'));
  const corners = [vec2(0, 1), vec2(10, 1), vec2(10, -1), vec2(0, -1)];
  for (const c of corners) {
    assert.ok(
      sp.segments.some((s) => dist(startPoint(s), c) < 1e-9),
      `corner (${c.x},${c.y}) present`,
    );
  }
  assert.ok(containsPoint(out, vec2(5, 0)));
  assert.ok(containsPoint(out, vec2(0.5, 0.9)));
  assert.ok(!containsPoint(out, vec2(5, 1.5)));
  assert.ok(!containsPoint(out, vec2(-0.5, 0)));
});

test('stroke: round caps bulge past the endpoints; area ≈ L·w + π(w/2)²', () => {
  const out = stroke(hline(), { width: 2, cap: 'round' });
  const sp = out.subpaths[0];
  assert.equal(sp.segments.filter((s) => s.type === 'line').length, 2);
  assert.equal(sp.segments.filter((s) => s.type === 'arc').length, 2);
  assert.ok(containsPoint(out, vec2(-0.5, 0)), 'inside the start cap');
  assert.ok(containsPoint(out, vec2(10.5, 0)), 'inside the end cap');
  assert.ok(!containsPoint(out, vec2(-1.1, 0)));
  // Finer scale: flattening of the circular caps is inscribed (area-deficient), and
  // the device-pixel flatness tolerance shrinks in path units as the scale grows.
  const area = rasterArea(out, -2, -2, 12, 2, 16);
  assert.ok(Math.abs(area - (20 + Math.PI)) < 0.05, `area ${area} ≈ ${20 + Math.PI}`);
});

test('stroke: square caps extend by w/2; exact 12×2 rectangle area', () => {
  const out = stroke(hline(), { width: 2, cap: 'square' });
  const sp = out.subpaths[0];
  assert.ok(sp.segments.every((s) => s.type === 'line'));
  const pts = sp.segments.map((s) => startPoint(s));
  for (const c of [vec2(-1, 1), vec2(-1, -1), vec2(11, 1), vec2(11, -1)]) {
    assert.ok(pts.some((p) => dist(p, c) < 1e-9), `extended corner (${c.x},${c.y})`);
  }
  const area = rasterArea(out, -2, -2, 12, 2);
  assert.ok(Math.abs(area - 24) < 0.01, `area ${area} ≈ 24`);
});

test('stroke: closed subpath yields an annulus (two closed subpaths, opposite sides)', () => {
  const out = stroke(cwSquare(), { width: 2 });
  assert.equal(out.subpaths.length, 2);
  assert.ok(out.subpaths.every((sp) => sp.closed));
  // Band of half-width 1 around the square boundary.
  assert.ok(containsPoint(out, vec2(-0.5, 5)), 'outside band');
  assert.ok(containsPoint(out, vec2(0.5, 5)), 'inside band');
  assert.ok(containsPoint(out, vec2(5, 9.5)), 'inside band, top edge');
  assert.ok(!containsPoint(out, vec2(5, 5)), 'hole in the middle');
  assert.ok(!containsPoint(out, vec2(-1.5, 5)), 'outside the outer boundary');
  assert.ok(!containsPoint(out, vec2(11.5, 5)), 'outside the outer boundary (right)');
});

test('stroke: closed-square band area ≈ perimeter·w with miter corners exact', () => {
  // Miter joins on a right-angle square make the band an exact rectangular frame:
  // outer 12×12 minus inner 8×8 = 144 − 64 = 80.
  const out = stroke(cwSquare(), { width: 2, join: 'miter' });
  const area = rasterArea(out, -3, -3, 13, 13);
  assert.ok(Math.abs(area - 80) < 0.02, `area ${area} ≈ 80`);
});

test('stroke: circular-arc subpath strokes to concentric arcs (true arcs preserved)', () => {
  // Open semicircle radius 5 about (5,0), stroked: boundary arcs at radii 4 and 6.
  const semi = path([
    subpath([arc(vec2(0, 0), vec2(10, 0), 5, 5, 0, false, false)], { closed: false }),
  ]);
  const out = stroke(semi, { width: 2, cap: 'butt' });
  const sp = out.subpaths[0];
  const arcs = sp.segments.filter((s) => s.type === 'arc');
  assert.equal(arcs.length, 2);
  const radii = arcs.map((a) => a.rx).sort((x, y) => x - y);
  assert.ok(Math.abs(radii[0] - 4) < 1e-9 && Math.abs(radii[1] - 6) < 1e-9);
  assert.ok(containsPoint(out, vec2(5, 5.5)), 'inside the band at the top');
  assert.ok(!containsPoint(out, vec2(5, 3)), 'inside the hole');
});

test('stroke: polyline elbow with round join covers the outer corner', () => {
  const elbow = path([
    subpath([line(vec2(0, 0), vec2(10, 0)), line(vec2(10, 0), vec2(10, 10))], {
      closed: false,
    }),
  ]);
  const out = stroke(elbow, { width: 2, join: 'round' });
  assert.equal(out.subpaths.length, 1);
  assert.ok(containsPoint(out, vec2(10.9, -0.9)) === false, 'beyond the round join radius');
  assert.ok(containsPoint(out, vec2(10.6, -0.6)), 'inside the round join');
  assert.ok(containsPoint(out, vec2(8.5, 0.5)), 'inner corner region');
});
