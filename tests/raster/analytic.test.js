import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePath } from '../../src/io/svg.js';
import { EVENODD } from '../../src/core/path.js';
import { rasterize } from '../../src/raster/rasterize.js';

const sum = (cov) => cov.data.reduce((a, b) => a + b, 0);
const px = (cov, x, y) => cov.data[y * cov.width + x];

test('analytic: fractional rect coverage equals geometric overlap exactly', () => {
  // Rect [1.25, 5.75] × [2.5, 6.25] in an 8×8 buffer.
  const r = parsePath('M1.25 2.5 L5.75 2.5 L5.75 6.25 L1.25 6.25 Z');
  const cov = rasterize(r, { width: 8, height: 8, mode: 'analytic' });
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const ox = Math.max(0, Math.min(x + 1, 5.75) - Math.max(x, 1.25));
      const oy = Math.max(0, Math.min(y + 1, 6.25) - Math.max(y, 2.5));
      assert.ok(
        Math.abs(px(cov, x, y) - ox * oy) <= 1e-12,
        `pixel (${x},${y}): ${px(cov, x, y)} vs ${ox * oy}`,
      );
    }
  }
});

test('analytic: triangle total coverage equals its exact area', () => {
  // Non-axis-aligned triangle; area = ½|cross| = ½ |(6−1)(6−1) − (2−1)(1−1)| … compute
  // from vertices (1,1), (6,2), (2,6): ½ |5·5 − 1·1| = 12.
  const t = parsePath('M1 1 L6 2 L2 6 Z');
  const cov = rasterize(t, { width: 8, height: 8, mode: 'analytic' });
  assert.ok(Math.abs(sum(cov) - 12) <= 1e-9, `sum ${sum(cov)}`);
});

test('analytic vs supersample vs hybrid agree within quantization bounds', () => {
  const shapes = [
    parsePath('M1 1 L7 1 L7 5 L1 5 Z'),
    parsePath('M1 7 L7 7 L4 1 Z'),
    parsePath('M1 4 A3 3 0 0 0 7 4 A3 3 0 0 0 1 4 Z'),
    parsePath('M4 0 L5 3 L8 3 L5.5 5 L6.5 8 L4 6 L1.5 8 L2.5 5 L0 3 L3 3 Z'), // star
  ];
  for (const shape of shapes) {
    const an = rasterize(shape, { width: 8, height: 8, mode: 'analytic' });
    const ss = rasterize(shape, { width: 8, height: 8, mode: 'supersample', samples: 4 });
    const hy = rasterize(shape, { width: 8, height: 8, mode: 'hybrid', ySamples: 4 });
    let maxSS = 0;
    let totSS = 0;
    let maxHY = 0;
    for (let i = 0; i < an.data.length; i++) {
      maxSS = Math.max(maxSS, Math.abs(an.data[i] - ss.data[i]));
      totSS += Math.abs(an.data[i] - ss.data[i]);
      maxHY = Math.max(maxHY, Math.abs(an.data[i] - hy.data[i]));
    }
    // Supersample at N=4 quantizes each pixel to 1/16 steps; allow a generous but
    // meaningful per-pixel band and a tight mean.
    assert.ok(maxSS <= 0.15, `supersample max |Δ| ${maxSS}`);
    assert.ok(totSS / an.data.length <= 0.02, `supersample mean |Δ| ${totSS / an.data.length}`);
    // Hybrid is exact in x — only y quantization remains, so it must sit closer.
    assert.ok(maxHY <= 0.13, `hybrid max |Δ| ${maxHY}`);
    // All three totals agree.
    assert.ok(Math.abs(sum(an) - sum(ss)) <= 0.6, `sums an/ss`);
    assert.ok(Math.abs(sum(an) - sum(hy)) <= 0.35, `sums an/hy`);
  }
});

test('analytic: circle of arcs approximates πr² within the flattening bound', () => {
  const circle = parsePath('M1 4 A3 3 0 0 0 7 4 A3 3 0 0 0 1 4 Z');
  const cov = rasterize(circle, { width: 8, height: 8, mode: 'analytic', flatness: 0.01 });
  const area = Math.PI * 9;
  // Inscribed-polygon deficit ≈ perimeter · ⅔ · flatness ≈ 18.85·0.0067 ≈ 0.13.
  assert.ok(Math.abs(sum(cov) - area) <= 0.2, `sum ${sum(cov)} vs ${area}`);
});

test('analytic evenodd matches supersample on nested squares', () => {
  const nested = parsePath('M0 0 L8 0 L8 8 L0 8 Z M2 2 L6 2 L6 6 L2 6 Z');
  const an = rasterize(nested, { width: 8, height: 8, mode: 'analytic', fillRule: EVENODD });
  const ss = rasterize(nested, {
    width: 8,
    height: 8,
    mode: 'supersample',
    samples: 4,
    fillRule: EVENODD,
  });
  assert.deepEqual(an.data, ss.data); // pixel-aligned: both are exact here
  assert.ok(Math.abs(sum(an) - (64 - 16)) <= 1e-9);
});

test('analytic nonzero saturates self-overlap at 1; evenodd folds to 0', () => {
  // Two overlapping same-direction squares: overlap has winding 2.
  const overlap = parsePath('M0 0 L5 0 L5 5 L0 5 Z M3 0 L8 0 L8 5 L3 5 Z');
  const nz = rasterize(overlap, { width: 8, height: 8, mode: 'analytic' });
  const eo = rasterize(overlap, { width: 8, height: 8, mode: 'analytic', fillRule: EVENODD });
  assert.equal(px(nz, 4, 2), 1); // winding-2 region clamps to 1
  assert.equal(px(eo, 4, 2), 0); // evenodd folds winding 2 to 0
  assert.equal(px(eo, 1, 2), 1); // single-winding region stays 1
  assert.ok(nz.data.every((v) => v <= 1 + 1e-12));
});

test('analytic and hybrid are deterministic and validate ySamples', () => {
  const p = parsePath('M1 1 C1 7 7 7 7 1 Z');
  assert.deepEqual(
    rasterize(p, { width: 8, height: 8, mode: 'analytic' }),
    rasterize(p, { width: 8, height: 8, mode: 'analytic' }),
  );
  assert.deepEqual(
    rasterize(p, { width: 8, height: 8, mode: 'hybrid' }),
    rasterize(p, { width: 8, height: 8, mode: 'hybrid' }),
  );
  assert.throws(() => rasterize(p, { width: 8, height: 8, mode: 'hybrid', ySamples: 0 }), TypeError);
});

test('analytic clips content straddling the buffer edges', () => {
  // Rect extending past every side; visible part covers the whole 4×4 buffer.
  const big = parsePath('M-5 -5 L9 -5 L9 9 L-5 9 Z');
  const cov = rasterize(big, { width: 4, height: 4, mode: 'analytic' });
  assert.ok(cov.data.every((v) => Math.abs(v - 1) <= 1e-12));
  // Rect fully to the left contributes nothing visible.
  const left = parsePath('M-10 0 L-6 0 L-6 4 L-10 4 Z');
  const cov2 = rasterize(left, { width: 4, height: 4, mode: 'analytic' });
  assert.ok(cov2.data.every((v) => v === 0));
});
