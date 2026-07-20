import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  integrateSpiro,
  computeEnds,
  computeJinc,
  setupPath,
  solveSpiro,
  mod2pi,
  segmentBend,
} from '../../src/spiro/solve.js';

// Knot tangent directions around a solved contour: right side of knot i is
// segTh_i - ends_i[0][0]; left side is segTh_{i-1} + ends_{i-1}[1][0].
function knotTangents(segs, nseg, i) {
  const prev = (i + nseg - 1) % nseg;
  const { ends } = computeEnds(segs[i].ks, segs[i].segCh);
  const { ends: pe } = computeEnds(segs[prev].ks, segs[prev].segCh);
  return {
    incoming: segs[prev].segTh + pe[1][0],
    outgoing: segs[i].segTh - ends[0][0],
    kIn: pe[1][1],
    kOut: ends[0][1],
  };
}

test('integrateSpiro: straight line and circular-arc closed forms', () => {
  const straight = integrateSpiro([0, 0, 0, 0]);
  assert.ok(Math.abs(straight.x - 1) < 1e-14 && Math.abs(straight.y) < 1e-14);
  for (const k of [0.1, 1, Math.PI / 2, 3]) {
    const arc = integrateSpiro([k, 0, 0, 0]);
    assert.ok(Math.abs(arc.x - (2 * Math.sin(k / 2)) / k) < 1e-12, `arc chord k=${k}`);
    assert.ok(Math.abs(arc.y) < 1e-14, `arc symmetry k=${k}`);
  }
});

test('integrateSpiro: matches brute-force integration for a general spiral', () => {
  const ks = [0.7, 1.3, -2.1, 0.9];
  let x = 0;
  let y = 0;
  const n = 200000;
  for (let i = 0; i < n; i++) {
    const s = -0.5 + (i + 0.5) / n;
    const th = s * (ks[0] + s * (ks[1] / 2 + s * (ks[2] / 6 + (s * ks[3]) / 24)));
    x += Math.cos(th) / n;
    y += Math.sin(th) / n;
  }
  const xy = integrateSpiro(ks);
  assert.ok(Math.abs(xy.x - x) < 1e-9 && Math.abs(xy.y - y) < 1e-9, `${xy.x},${xy.y} vs ${x},${y}`);
});

test('computeEnds: circular arc endpoint identities', () => {
  const k = 1.2;
  const xy = integrateSpiro([k, 0, 0, 0]);
  const ch = Math.hypot(xy.x, xy.y);
  const { ends, l } = computeEnds([k, 0, 0, 0], ch); // chord matches ⇒ unit arclength
  assert.ok(Math.abs(l - 1) < 1e-12);
  // Symmetric arc: tangents make ±k/2 with the chord; curvature k, k'=k''=0.
  assert.ok(Math.abs(ends[0][0] - k / 2) < 1e-12);
  assert.ok(Math.abs(ends[1][0] - k / 2) < 1e-12);
  assert.ok(Math.abs(ends[0][1] - k) < 1e-12 && Math.abs(ends[1][1] - k) < 1e-12);
  assert.ok(Math.abs(ends[0][2]) < 1e-12 && Math.abs(ends[0][3]) < 1e-12);
});

test('computeEnds: curvature rescales with chord length per derivative order', () => {
  const ks = [1, 0.5, 0.25, 0.125];
  const { ends: e1 } = computeEnds(ks, 1);
  const { ends: e2 } = computeEnds(ks, 2); // twice the chord ⇒ half the curvature
  for (const e of [0, 1]) {
    assert.ok(Math.abs(e1[e][0] - e2[e][0]) < 1e-12, 'angles are scale-free');
    for (let p = 1; p < 4; p++) {
      assert.ok(Math.abs(e1[e][p] / e2[e][p] - 2 ** p) < 1e-9, `order ${p} scales by l^${p}`);
    }
  }
});

test('computeJinc: reference degrees-of-freedom table', () => {
  assert.equal(computeJinc('o', 'o'), 4);
  assert.equal(computeJinc('v', 'o'), 4);
  assert.equal(computeJinc(']', 'v'), 4); // segment after a line stretch
  assert.equal(computeJinc('v', '['), 4); // segment before a line stretch
  assert.equal(computeJinc('c', 'c'), 2);
  assert.equal(computeJinc('{', 'c'), 1);
  assert.equal(computeJinc('c', '}'), 1);
  assert.equal(computeJinc('v', 'v'), 0); // polygon edge stays a line
  assert.equal(computeJinc('[', ']'), 0); // the bracketed stretch stays a line
  assert.equal(computeJinc('a', 'h'), 0); // the phantom anchor chord
});

test('setupPath: validation errors', () => {
  const p = (x, y, ty) => ({ x, y, ty });
  assert.throws(() => setupPath([p(0, 0, 'v')]), /at least 2/);
  assert.throws(() => setupPath([p(0, 0, ']'), p(1, 0, 'v')]), /']' as start/);
  assert.throws(() => setupPath([p(0, 0, 'v'), p(1, 0, '[')]), /'\[' as end/);
  assert.throws(() => setupPath([p(0, 0, 'a'), p(1, 0, 'v'), p(2, 0, 'v')]), /followed by handle/);
  assert.throws(() => setupPath([p(0, 0, 'v'), p(1, 0, 'h'), p(2, 0, 'v')]), /preceded by anchor/);
  assert.throws(() => setupPath([p(0, 0, 'a'), p(0, 0, 'h'), p(2, 0, 'v')]), /coincide/);
});

test('solve: four G4 knots on a circle become four quarter arcs', () => {
  const r = 100;
  const knots = [
    { x: r, y: 0, ty: 'o' },
    { x: 0, y: r, ty: 'o' },
    { x: -r, y: 0, ty: 'o' },
    { x: 0, y: -r, ty: 'o' },
  ];
  const { segs, nseg } = setupPath(knots);
  solveSpiro(segs, nseg);
  for (let i = 0; i < nseg; i++) {
    // Pure arc: ks[0] = π/2 turn, higher coefficients vanish.
    assert.ok(Math.abs(segs[i].ks[0] - Math.PI / 2) < 1e-6, `seg ${i} turn`);
    for (let k = 1; k < 4; k++) assert.ok(Math.abs(segs[i].ks[k]) < 1e-6, `seg ${i} ks[${k}]`);
    const t = knotTangents(segs, nseg, i);
    assert.ok(Math.abs(mod2pi(t.outgoing - t.incoming)) < 1e-8, `knot ${i} tangent continuity`);
    assert.ok(Math.abs(t.kOut - t.kIn) < 1e-8, `knot ${i} curvature continuity`);
  }
});

test('solve: mixed corner/G4 contour converges with continuity at the smooth knots', () => {
  const knots = [
    { x: 0, y: 0, ty: 'v' },
    { x: 100, y: 0, ty: 'v' },
    { x: 100, y: 60, ty: 'o' },
    { x: 50, y: 90, ty: 'o' },
    { x: 0, y: 60, ty: 'o' },
  ];
  const { segs, nseg } = setupPath(knots);
  solveSpiro(segs, nseg);
  for (const i of [2, 3, 4]) {
    const t = knotTangents(segs, nseg, i);
    assert.ok(Math.abs(mod2pi(t.outgoing - t.incoming)) < 1e-8, `knot ${i} tangent`);
    assert.ok(Math.abs(t.kOut - t.kIn) < 1e-8, `knot ${i} curvature`);
  }
  assert.ok(segs.slice(0, nseg).every((s) => s.ks.every(Number.isFinite)));
});

test('solve: all-corner polygon needs no iteration and stays straight', () => {
  const knots = [
    { x: 0, y: 0, ty: 'v' },
    { x: 10, y: 0, ty: 'v' },
    { x: 10, y: 10, ty: 'v' },
  ];
  const { segs, nseg } = setupPath(knots);
  solveSpiro(segs, nseg);
  for (let i = 0; i < nseg; i++) {
    assert.ok(segmentBend(segs[i].ks) === 0, `seg ${i} is a line`);
  }
});

test('solve: open contour with G2 interior knots converges', () => {
  const knots = [
    { x: 0, y: 0, ty: '{' },
    { x: 40, y: 50, ty: 'c' },
    { x: 80, y: -20, ty: 'c' },
    { x: 120, y: 0, ty: '}' },
  ];
  const { segs, nseg } = setupPath(knots);
  solveSpiro(segs, nseg);
  assert.equal(nseg, 3);
  for (const i of [1, 2]) {
    const t = knotTangents(segs, nseg, i);
    assert.ok(Math.abs(mod2pi(t.outgoing - t.incoming)) < 1e-8, `knot ${i} tangent`);
    assert.ok(Math.abs(t.kOut - t.kIn) < 1e-8, `knot ${i} curvature (G2)`);
  }
});
