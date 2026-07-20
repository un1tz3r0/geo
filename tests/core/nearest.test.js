import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vec2, scale, add } from '../../src/core/vec2.js';
import { nearestPoint, pointAt, normalAt } from '../../src/core/segment.js';
import { windingAt } from '../../src/core/winding.js';
import { nearestPointToPath } from '../../src/core/nearest.js';
import { path } from '../../src/core/path.js';
import { parsePath } from '../../src/io/svg.js';

// Dense brute-force distance oracle: min over samples of every segment.
function bruteDist(q, pth, steps = 400) {
  let best = Infinity;
  for (const sp of pth.subpaths) {
    for (const seg of sp.segments) {
      for (let i = 0; i <= steps; i++) {
        const p = pointAt(seg, i / steps);
        best = Math.min(best, Math.hypot(p.x - q.x, p.y - q.y));
      }
    }
  }
  return best;
}

function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

test('nearestPointToPath: dist ≤ dense sampling minimum (property)', () => {
  const shapes = [
    parsePath('M0 0 L8 0 L8 8 L0 8 Z'),
    parsePath('M1 1 C1 7 7 7 7 1 Z'),
    parsePath('M1 4 A3 3 0 0 0 7 4 A3 3 0 0 0 1 4 Z'),
    parsePath('M0 4 Q4 -4 8 4 M0 6 L8 6 L4 10 Z'),
  ];
  const rand = lcg(0xdecafbad);
  for (const shape of shapes) {
    for (let i = 0; i < 25; i++) {
      const q = vec2(-2 + 12 * rand(), -2 + 12 * rand());
      const hit = nearestPointToPath(q, shape);
      const ref = bruteDist(q, shape);
      assert.ok(
        hit.dist <= ref + 1e-6,
        `dist ${hit.dist} exceeds sampled min ${ref} at (${q.x},${q.y})`,
      );
      // The reported point actually lies at the reported distance.
      const d = Math.hypot(hit.point.x - q.x, hit.point.y - q.y);
      assert.ok(Math.abs(d - hit.dist) <= 1e-9);
    }
  }
});

test('nearestPointToPath on a single-segment path equals kernel nearestPoint', () => {
  const p = parsePath('M0 0 C2 4 6 4 8 0');
  const seg = p.subpaths[0].segments[0];
  const q = vec2(4, 5);
  const a = nearestPointToPath(q, p);
  const b = nearestPoint(seg, q);
  assert.ok(Math.abs(a.dist - b.dist) <= 1e-12);
  assert.ok(Math.abs(a.t - b.t) <= 1e-12);
  assert.equal(a.subpathIndex, 0);
  assert.equal(a.segIndex, 0);
});

test('nearestPointToPath identifies the owning segment', () => {
  // Two well-separated subpaths.
  const p = parsePath('M0 0 L2 0 M10 0 L12 0');
  const hit = nearestPointToPath(vec2(11, 3), p);
  assert.equal(hit.subpathIndex, 1);
  assert.equal(hit.segIndex, 0);
  assert.ok(Math.abs(hit.dist - 3) <= 1e-12);
});

test('side flips across the curve and is 0 on it', () => {
  const p = parsePath('M0 0 C2 4 6 4 8 0');
  const seg = p.subpaths[0].segments[0];
  for (const t of [0.2, 0.5, 0.8]) {
    const on = pointAt(seg, t);
    const n = normalAt(seg, t);
    const left = nearestPointToPath(add(on, scale(n, 0.05)), p);
    const right = nearestPointToPath(add(on, scale(n, -0.05)), p);
    assert.equal(left.side, 1, `left of t=${t}`);
    assert.equal(right.side, -1, `right of t=${t}`);
    assert.equal(nearestPointToPath(on, p).side, 0, `on curve at t=${t}`);
  }
});

test('side is consistent with winding inside a closed circle', () => {
  const circle = parsePath('M1 4 A3 3 0 0 0 7 4 A3 3 0 0 0 1 4 Z');
  const rand = lcg(0xc0ffee);
  let insideSign = 0;
  for (let i = 0; i < 30; i++) {
    const q = vec2(1 + 6 * rand(), 1 + 6 * rand());
    const w = windingAt(circle, q);
    const hit = nearestPointToPath(q, circle);
    if (hit.dist < 1e-3) continue; // too close to the boundary to classify
    if (w !== 0) {
      // All interior points must report the same side.
      if (insideSign === 0) insideSign = hit.side;
      assert.equal(hit.side, insideSign, `interior side at (${q.x},${q.y})`);
      assert.notEqual(hit.side, 0);
    } else {
      assert.equal(hit.side, -insideSign || hit.side, 'exterior side mirrors interior');
    }
  }
  assert.notEqual(insideSign, 0, 'test must have hit interior points');
});

test('corner query: distance to the vertex, side from the bisector', () => {
  const sq = parsePath('M0 0 L4 0 L4 4 L0 4 Z');
  // Diagonally out from the (4,4) corner.
  const out = nearestPointToPath(vec2(6, 6), sq);
  assert.ok(Math.abs(out.dist - Math.hypot(2, 2)) <= 1e-9);
  assert.deepEqual(out.point, { x: 4, y: 4 });
  assert.notEqual(out.side, 0, 'corner side must classify via the bisector');
  // Diagonally into the square from the same corner: opposite side.
  const inn = nearestPointToPath(vec2(3.9, 3.9), sq);
  assert.equal(inn.side, -out.side);
});

test('empty path returns null', () => {
  assert.equal(nearestPointToPath(vec2(0, 0), path([])), null);
});
