// The shared subdivide-and-fit cubic fitter (hoisted out of offset.js for F11).
//
// offset.js exercises it heavily through every curved offset; what is checked here is the
// abstraction itself — that a fittable which is *not* an offset gets fitted correctly, and
// that the candidate solve does what its derivation claims.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitCubicCandidate, fitCubicChain, parameterDeviation, CHECK_TS } from '../../src/core/fitcurve.js';
import { pointAt, tangentAt, startPoint, endPoint } from '../../src/core/segment.js';

// An analytic circular arc as a fittable: exact everything, so the fit's error is the
// fitter's alone. Error is measured radially, which is this curve's version of "how far
// off am I" (the same role |distance − |d|| plays for an offset).
function arcFittable(r, a0, a1) {
  const at = (t) => a0 + (a1 - a0) * t;
  return {
    point: (t) => ({ x: r * Math.cos(at(t)), y: r * Math.sin(at(t)) }),
    tangent: (t) => {
      const s = Math.sign(a1 - a0) || 1;
      return { x: -Math.sin(at(t)) * s, y: Math.cos(at(t)) * s };
    },
    error: (cand) => {
      let worst = 0;
      for (const u of CHECK_TS) {
        const q = pointAt(cand, u);
        worst = Math.max(worst, Math.abs(Math.hypot(q.x, q.y) - r));
      }
      return worst;
    },
    split: () => {
      const mid = (a0 + a1) / 2;
      return [arcFittable(r, a0, mid), arcFittable(r, mid, a1)];
    },
  };
}

test('fitCubicCandidate: endpoints, end tangents and midpoint all interpolate', () => {
  const piece = arcFittable(10, 0, Math.PI / 2);
  const c = fitCubicCandidate(piece);
  assert.ok(c !== null);

  for (const t of [0, 1]) {
    const want = piece.point(t);
    const got = t === 0 ? startPoint(c) : endPoint(c);
    assert.ok(Math.hypot(got.x - want.x, got.y - want.y) < 1e-12, `endpoint at t=${t}`);
    const tw = piece.tangent(t);
    const tg = tangentAt(c, t);
    assert.ok(Math.abs(tg.x * tw.y - tg.y * tw.x) < 1e-12, `end tangent at t=${t}`);
  }
  // The midpoint constraint is the whole reason for the α/β solve.
  const m = piece.point(0.5);
  const cm = pointAt(c, 0.5);
  assert.ok(Math.hypot(cm.x - m.x, cm.y - m.y) < 1e-12, 'midpoint interpolated');
});

test('fitCubicCandidate: a cusp (zero end tangent) has no candidate', () => {
  const flat = {
    point: () => ({ x: 0, y: 0 }),
    tangent: () => ({ x: 0, y: 0 }),
    error: () => 0,
    split: () => [flat, flat],
  };
  assert.equal(fitCubicCandidate(flat), null);
});

test('fitCubicChain: subdivides until the tolerance is met, and no further', () => {
  const quarter = arcFittable(10, 0, Math.PI / 2);
  // A quarter circle is within ~2.7e-4 of one cubic (the classic κ=0.5523 fit), so a
  // loose tolerance takes one piece and a tight one has to split.
  const loose = fitCubicChain(quarter, { tolerance: 1e-2 });
  assert.equal(loose.length, 1);
  const tight = fitCubicChain(quarter, { tolerance: 1e-9 });
  assert.ok(tight.length > 1, `expected subdivision, got ${tight.length}`);

  // Every emitted piece really is within tolerance, densely sampled (not just at the
  // parameters the fitter checked).
  for (const tol of [1e-3, 1e-6, 1e-9]) {
    const chain = fitCubicChain(quarter, { tolerance: tol });
    let worst = 0;
    for (const seg of chain) {
      for (let i = 0; i <= 32; i++) {
        const q = pointAt(seg, i / 32);
        worst = Math.max(worst, Math.abs(Math.hypot(q.x, q.y) - 10));
      }
    }
    assert.ok(worst <= tol * 1.5, `tol ${tol}: worst radial error ${worst}`);
  }
});

test('fitCubicChain: the chain is continuous and spans the whole curve', () => {
  const half = arcFittable(5, 0, Math.PI);
  const chain = fitCubicChain(half, { tolerance: 1e-6 });
  assert.ok(Math.hypot(startPoint(chain[0]).x - 5, startPoint(chain[0]).y) < 1e-12);
  const last = endPoint(chain[chain.length - 1]);
  assert.ok(Math.hypot(last.x + 5, last.y) < 1e-12);
  for (let i = 1; i < chain.length; i++) {
    const a = endPoint(chain[i - 1]);
    const b = startPoint(chain[i]);
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-12, `gap at piece ${i}`);
  }
});

test('fitCubicChain: the depth cap always emits something', () => {
  // A fittable that never accepts any candidate — the refusal has to survive splitting,
  // or the halves would happily fit and nothing would reach the cap. The recursion must
  // bottom out rather than run forever, and must still produce geometry.
  const stubborn = (piece) => ({
    ...piece,
    error: () => Infinity,
    split: () => piece.split().map(stubborn),
  });
  const chain = fitCubicChain(stubborn(arcFittable(1, 0, Math.PI / 2)), { tolerance: 1, maxDepth: 4 });
  assert.equal(chain.length, 16); // 2^4
});

test('parameterDeviation: zero for a candidate that is the curve', () => {
  const piece = arcFittable(3, 0, Math.PI / 3);
  const c = fitCubicCandidate(piece);
  const asCurve = {
    point: (t) => pointAt(c, t),
  };
  assert.ok(parameterDeviation(c, asCurve) < 1e-12);
  assert.ok(parameterDeviation(c, piece) > 0); // a cubic is not a circular arc
});
