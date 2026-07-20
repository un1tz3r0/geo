import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePath } from '../../src/io/svg.js';
import { path, subpath, pathBoundingBox, EVENODD } from '../../src/core/path.js';
import { rasterize } from '../../src/raster/rasterize.js';
import { fitTransform, pathToEdges } from '../../src/raster/edges.js';
import { scanlineCrossings } from '../../src/raster/scanline.js';
import { coverageToAscii, coverageToPgm } from '../../src/raster/debug.js';

const sum = (cov) => cov.data.reduce((a, b) => a + b, 0);
const px = (cov, x, y) => cov.data[y * cov.width + x];

test('scanlineCrossings: sorted, signed, half-open at vertices', () => {
  // Two edges of a triangle meeting at apex (2, 0): down-going then up-going.
  const edges = [
    { x0: 2, y0: 0, x1: 4, y1: 4 }, // descending the buffer: dir +1
    { x0: 0, y0: 4, x1: 2, y1: 0 }, // ascending: dir −1
  ];
  const mid = scanlineCrossings(edges, 2);
  assert.equal(mid.length, 2);
  assert.ok(mid[0].x < mid[1].x);
  assert.equal(mid[0].dir + mid[1].dir, 0);
  // At the apex y the vertex is shared; half-open rule counts each edge's [min,max)
  // range, so exactly the two edges *starting* there are counted — winding stays
  // balanced (sum of dirs 0), no double-count spike.
  const apex = scanlineCrossings(edges, 0);
  assert.equal(apex.reduce((a, c) => a + c.dir, 0), 0);
  // Below both edges: nothing.
  assert.equal(scanlineCrossings(edges, 5).length, 0);
});

test('pathToEdges drops horizontal edges and closes subpaths', () => {
  const square = parsePath('M0 0 L4 0 L4 4 L0 4 Z');
  const edges = pathToEdges(square);
  // Top and bottom edges are horizontal → only the two verticals remain.
  assert.equal(edges.length, 2);
  for (const e of edges) assert.equal(e.x0, e.x1);
  // Unclosed triangle gains its implicit closing chord.
  const tri = parsePath('M0 0 L4 0 L2 3');
  const triEdges = pathToEdges(tri);
  assert.equal(triEdges.length, 2); // both slanted sides; base is horizontal
});

test('pixel-aligned rectangle: interior exactly 1, exterior exactly 0', () => {
  const r = parsePath('M2 2 L6 2 L6 6 L2 6 Z');
  const cov = rasterize(r, { width: 8, height: 8 });
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const inside = x >= 2 && x < 6 && y >= 2 && y < 6;
      assert.equal(px(cov, x, y), inside ? 1 : 0, `pixel (${x},${y})`);
    }
  }
});

test('half-pixel-offset rectangle: boundary pixels near 0.5', () => {
  const r = parsePath('M1.5 1.5 L6.5 1.5 L6.5 6.5 L1.5 6.5 Z');
  const cov = rasterize(r, { width: 8, height: 8, samples: 4 });
  // Fully interior pixel.
  assert.equal(px(cov, 3, 3), 1);
  // Edge-centre pixels are half covered; N=4 quantizes in steps of 1/4 per axis.
  assert.ok(Math.abs(px(cov, 3, 1) - 0.5) <= 0.25 + 1e-12, `top edge ${px(cov, 3, 1)}`);
  assert.ok(Math.abs(px(cov, 1, 3) - 0.5) <= 0.25 + 1e-12, `left edge ${px(cov, 1, 3)}`);
  // Corner pixel ≈ 0.25.
  assert.ok(Math.abs(px(cov, 1, 1) - 0.25) <= 0.25, `corner ${px(cov, 1, 1)}`);
  // Total coverage ≈ area 25.
  assert.ok(Math.abs(sum(cov) - 25) <= 25 * 0.05, `sum ${sum(cov)}`);
});

test('coverage sums approximate analytic areas', () => {
  const cases = [
    [parsePath('M1 1 L7 1 L7 5 L1 5 Z'), 24], // rect 6×4
    [parsePath('M1 7 L7 7 L4 1 Z'), 18], // triangle: ½·6·6
    [parsePath('M2 5 A3 3 0 0 0 8 5 A3 3 0 0 0 2 5 Z'), Math.PI * 9], // circle r=3
  ];
  // Tight flatness: the supersample estimate converges on the area of the *flattened*
  // polygon, so curve cases need the flattening error held below the area tolerance
  // (inscribed-polygon area deficit ≈ perimeter · ⅔ · flatness).
  for (const [p, area] of cases) {
    const cov = rasterize(p, { width: 10, height: 10, samples: 8, flatness: 0.02 });
    assert.ok(
      Math.abs(sum(cov) - area) <= area * 0.03 + 0.5,
      `area ${area}: got ${sum(cov)}`,
    );
  }
});

test('fill rules: nested squares solid under nonzero, annular under evenodd', () => {
  const nested = parsePath('M0 0 L10 0 L10 10 L0 10 Z M2 2 L8 2 L8 8 L2 8 Z');
  const nz = rasterize(nested, { width: 10, height: 10 });
  const eo = rasterize(nested, { width: 10, height: 10, fillRule: EVENODD });
  assert.equal(px(nz, 5, 5), 1); // winding 2 → filled
  assert.equal(px(eo, 5, 5), 0); // evenodd hole
  assert.equal(px(nz, 1, 5), 1); // ring filled under both
  assert.equal(px(eo, 1, 5), 1);
  // The evenodd hole is the inner 6×6.
  assert.ok(Math.abs(sum(nz) - 100) <= 1e-9);
  assert.ok(Math.abs(sum(eo) - 64) <= 1e-9);
});

test('empty and degenerate paths rasterize to all-zero', () => {
  const empty = rasterize(path([]), { width: 4, height: 4 });
  assert.ok(empty.data.every((v) => v === 0));
  const emptySub = rasterize(path([subpath([])]), { width: 4, height: 4 });
  assert.ok(emptySub.data.every((v) => v === 0));
});

test('rasterize is deterministic', () => {
  const p = parsePath('M1 1 C1 7 7 7 7 1 Z');
  const a = rasterize(p, { width: 8, height: 8 });
  const b = rasterize(p, { width: 8, height: 8 });
  assert.deepEqual(a, b);
});

test('rasterize validates its arguments', () => {
  const p = parsePath('M0 0 L1 0 L1 1 Z');
  assert.throws(() => rasterize(p, { width: 0, height: 4 }), TypeError);
  assert.throws(() => rasterize(p, { width: 4.5, height: 4 }), TypeError);
  assert.throws(() => rasterize(p, { width: 4, height: 4, mode: 'bogus' }), TypeError);
  assert.throws(() => rasterize(p, { width: 4, height: 4, fillRule: 'bogus' }), TypeError);
  assert.throws(() => rasterize(p, { width: 4, height: 4, samples: 0 }), TypeError);
});

test('fitTransform maps a large path into the buffer with margin', () => {
  const p = parsePath('M0 0 L100 0 L100 50 L0 50 Z');
  const t = fitTransform(pathBoundingBox(p), 20, 20, { margin: 2 });
  const cov = rasterize(p, { width: 20, height: 20, transform: t });
  const total = sum(cov);
  // 100×50 fits 16×16 at uniform scale 0.16 → 16×8 device units = 128 px² covered.
  assert.ok(Math.abs(total - 128) <= 128 * 0.05, `sum ${total}`);
  // Nothing outside the margin box.
  for (let x = 0; x < 20; x++) {
    assert.equal(px(cov, x, 0), 0);
    assert.equal(px(cov, x, 19), 0);
  }
});

test('coverageToAscii and coverageToPgm shapes', () => {
  const p = parsePath('M1 1 L7 1 L7 7 L1 7 Z');
  const cov = rasterize(p, { width: 8, height: 6 });
  const art = coverageToAscii(cov);
  const rows = art.split('\n');
  assert.equal(rows.length, 7); // 6 rows + trailing empty from final newline
  assert.equal(rows[6], '');
  for (let i = 0; i < 6; i++) assert.equal(rows[i].length, 8);
  assert.ok(art.includes('@')); // full-coverage interior maps to ramp end

  const pgm = coverageToPgm(cov);
  const tokens = pgm.trim().split(/\s+/);
  assert.equal(tokens[0], 'P2');
  assert.equal(Number(tokens[1]), 8);
  assert.equal(Number(tokens[2]), 6);
  assert.equal(Number(tokens[3]), 255);
  const values = tokens.slice(4).map(Number);
  assert.equal(values.length, 8 * 6);
  assert.ok(values.every((v) => Number.isInteger(v) && v >= 0 && v <= 255));
});
