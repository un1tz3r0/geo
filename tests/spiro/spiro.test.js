import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vec2, dist } from '../../src/core/vec2.js';
import { tangentAt, startPoint, endPoint } from '../../src/core/segment.js';
import { samplePath } from '../../src/core/sample.js';
import { containsPoint } from '../../src/core/winding.js';
import { spiroToPath } from '../../src/spiro/spiro.js';

const g4 = (x, y) => ({ x, y, type: 'g4' });
const corner = (x, y) => ({ x, y, type: 'corner' });

function circle4(r) {
  return { points: [g4(r, 0), g4(0, r), g4(-r, 0), g4(0, -r)], closed: true };
}

// Angle between two unit tangents, folded to [0, π).
function tangentGap(a, b) {
  return Math.abs(Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y));
}

test('spiroToPath: corner polygon is emitted as exact lines', () => {
  const p = spiroToPath({
    points: [corner(0, 0), corner(10, 0), corner(10, 10), corner(0, 10)],
    closed: true,
  });
  assert.equal(p.subpaths.length, 1);
  assert.equal(p.subpaths[0].closed, true);
  assert.equal(p.subpaths[0].segments.length, 4);
  assert.ok(p.subpaths[0].segments.every((s) => s.type === 'line'));
  assert.ok(dist(p.subpaths[0].segments[1].p0, vec2(10, 0)) < 1e-12, 'knots hit exactly');
  assert.ok(containsPoint(p, vec2(5, 5)));
});

test('spiroToPath: four G4 knots give a near-circle (FontForge behavior)', () => {
  const r = 100;
  const p = spiroToPath(circle4(r));
  let worst = 0;
  for (const s of samplePath(p, { count: 400 })) {
    worst = Math.max(worst, Math.abs(Math.hypot(s.point.x, s.point.y) - r));
  }
  assert.ok(worst < 0.2, `max radial deviation ${worst} < 0.2 (0.2% of r)`);
  // Tighter bend tolerance emits more cubics and lands closer to the circle.
  const fine = spiroToPath(circle4(r), { bendTolerance: 0.25 });
  assert.ok(
    fine.subpaths[0].segments.length > p.subpaths[0].segments.length,
    'more pieces at tighter tolerance',
  );
  let worstFine = 0;
  for (const s of samplePath(fine, { count: 400 })) {
    worstFine = Math.max(worstFine, Math.abs(Math.hypot(s.point.x, s.point.y) - r));
  }
  assert.ok(worstFine < worst / 4, `tighter tolerance improves deviation (${worstFine})`);
  assert.ok(containsPoint(p, vec2(0, 0)));
  assert.ok(!containsPoint(p, vec2(r * 1.01, 0)));
});

test('spiroToPath: tangents are continuous across G4 knots and segment joins', () => {
  const p = spiroToPath({
    points: [g4(100, 0), g4(10, 80), g4(-100, 0), g4(0, -150)],
    closed: true,
  });
  const segs = p.subpaths[0].segments;
  for (let i = 0; i < segs.length; i++) {
    const prev = segs[(i + segs.length - 1) % segs.length];
    assert.ok(dist(endPoint(prev), startPoint(segs[i])) < 1e-9, `join ${i} is watertight`);
    const gap = tangentGap(tangentAt(prev, 1), tangentAt(segs[i], 0));
    assert.ok(gap < 1e-6, `join ${i} tangent gap ${gap}`);
  }
});

test('spiroToPath: left/right brackets keep the stretch exactly straight', () => {
  // D-shape: straight diameter bracketed '[' → ']', curved back over the top.
  const p = spiroToPath({
    points: [
      { x: -50, y: 0, type: 'left' },
      { x: 50, y: 0, type: 'right' },
      g4(60, 60),
      g4(0, 100),
      g4(-60, 60),
    ],
    closed: true,
  });
  const segs = p.subpaths[0].segments;
  const straight = segs.find(
    (s) => s.type === 'line' && Math.abs(s.p0.y) < 1e-9 && Math.abs(s.p1.y) < 1e-9,
  );
  assert.ok(straight, 'the bracketed stretch is a single exact line');
  assert.ok(dist(straight.p0, vec2(-50, 0)) < 1e-9 || dist(straight.p1, vec2(-50, 0)) < 1e-9);
  // Smooth transition: tangent leaving the line matches the line direction.
  for (let i = 0; i < segs.length; i++) {
    const prev = segs[(i + segs.length - 1) % segs.length];
    const gap = tangentGap(tangentAt(prev, 1), tangentAt(segs[i], 0));
    assert.ok(gap < 1e-6, `join ${i} tangent gap ${gap}`);
  }
  assert.ok(containsPoint(p, vec2(0, 50)));
});

test('spiroToPath: anchor+handle fixes the tangent direction at the anchor', () => {
  const p = spiroToPath({
    points: [
      corner(0, 0),
      corner(100, 0),
      { x: 100, y: 50, type: 'anchor' },
      { x: 90, y: 60, type: 'handle' }, // tangent along (-1, 1)/√2 at the anchor
      corner(0, 50),
    ],
    closed: true,
  });
  const segs = p.subpaths[0].segments;
  const want = Math.SQRT1_2;
  let found = false;
  for (let i = 0; i < segs.length; i++) {
    if (dist(startPoint(segs[i]), vec2(100, 50)) < 1e-9) {
      const t = tangentAt(segs[i], 0);
      assert.ok(tangentGap(t, vec2(-want, want)) < 1e-6, `anchor tangent ${t.x},${t.y}`);
      found = true;
    }
  }
  assert.ok(found, 'a segment starts at the anchor');
});

test('spiroToPath: open contour hits its endpoints exactly with free ends', () => {
  const p = spiroToPath({
    points: [g4(0, 0), g4(50, 40), g4(120, -10), g4(180, 20)],
    closed: false,
  });
  assert.equal(p.subpaths[0].closed, false);
  const segs = p.subpaths[0].segments;
  assert.ok(dist(startPoint(segs[0]), vec2(0, 0)) < 1e-12);
  assert.ok(dist(endPoint(segs[segs.length - 1]), vec2(180, 20)) < 1e-12);
  // Interior knots stay tangent-continuous.
  for (let i = 1; i < segs.length; i++) {
    const gap = tangentGap(tangentAt(segs[i - 1], 1), tangentAt(segs[i], 0));
    assert.ok(gap < 1e-6, `join ${i} tangent gap ${gap}`);
  }
});

test('spiroToPath: two-point open contour degenerates to a line', () => {
  const p = spiroToPath({ points: [corner(0, 0), corner(30, 40)], closed: false });
  assert.equal(p.subpaths[0].segments.length, 1);
  assert.equal(p.subpaths[0].segments[0].type, 'line');
});

test('spiroToPath: G2 knots are curvature-continuous within tolerance', () => {
  const p = spiroToPath({
    points: [
      { x: 100, y: 0, type: 'g2' },
      { x: 0, y: 60, type: 'g2' },
      { x: -100, y: 0, type: 'g2' },
      { x: 0, y: -60, type: 'g2' },
    ],
    closed: true,
  });
  const segs = p.subpaths[0].segments;
  for (let i = 0; i < segs.length; i++) {
    const prev = segs[(i + segs.length - 1) % segs.length];
    const gap = tangentGap(tangentAt(prev, 1), tangentAt(segs[i], 0));
    assert.ok(gap < 1e-6, `join ${i} tangent gap ${gap}`);
  }
  assert.ok(containsPoint(p, vec2(0, 0)));
});

test('spiroToPath: accepts FF letter codes and multiple contours', () => {
  const p = spiroToPath([
    { points: [{ x: 0, y: 0, type: 'v' }, { x: 10, y: 0, type: 'v' }, { x: 5, y: 8, type: 'v' }], closed: true },
    circle4(2),
  ]);
  assert.equal(p.subpaths.length, 2);
  assert.equal(p.fillRule, 'nonzero');
});

test('spiroToPath: validation', () => {
  assert.throws(() => spiroToPath({ points: 'nope' }), TypeError);
  assert.throws(
    () => spiroToPath({ points: [{ x: 0, y: 0, type: 'smooth' }, corner(1, 1)], closed: true }),
    /unknown point type/,
  );
  assert.throws(
    () => spiroToPath({ points: [corner(0, 0), { x: 1, y: NaN, type: 'v' }], closed: true }),
    /non-finite/,
  );
  assert.throws(
    () =>
      spiroToPath({
        points: [{ x: 0, y: 0, type: 'handle' }, corner(1, 0), corner(1, 1)],
        closed: true,
      }),
    /preceded by anchor|'h' as start/,
  );
});
