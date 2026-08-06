import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  open,
  closed,
  glyphPath,
  applySlant,
  cornerCurve,
  stem,
  crossbar,
  arm,
  diagonal,
  roundedForm,
  openForm,
  shoulder,
  tail,
  dot,
  serifBar,
} from '../../src/shapes/font/strokes.js';
import { resolveAxes } from '../../src/shapes/font/axes.js';
import { vec2 } from '../../src/core/vec2.js';
import { pathArea } from '../../src/core/area.js';
import { validatePath, pathBoundingBox } from '../../src/core/path.js';
import { pathLength } from '../../src/core/sample.js';
import { pointAt } from '../../src/core/segment.js';

const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;
const area = (p) => Math.abs(pathArea(p));

test('the simple strokes are exactly where they are asked to be', () => {
  const s = stem(0.3, 0, 1.1);
  assert.deepEqual(s.p0, { x: 0.3, y: 0 });
  assert.deepEqual(s.p1, { x: 0.3, y: 1.1 });
  const c = crossbar(0.1, 0.6, 0.5);
  assert.deepEqual(c.p0, { x: 0.1, y: 0.5 });
  assert.deepEqual(c.p1, { x: 0.6, y: 0.5 });
  const d = diagonal(vec2(0, 0), vec2(1, 2));
  assert.ok(close(Math.hypot(d.p1.x - d.p0.x, d.p1.y - d.p0.y), Math.sqrt(5)));
});

test('arm cuts its free end by the terminalCut axis', () => {
  const flat = arm(0, 0.5, 0.6, resolveAxes({ terminalCut: 0 }));
  assert.ok(close(flat.p1.y, 0.6), 'no cut is a plain crossbar');
  const up = arm(0, 0.5, 0.6, resolveAxes({ terminalCut: 30 }));
  assert.ok(up.p1.y > 0.6, 'a positive cut lifts the free end');
  const down = arm(0, 0.5, 0.6, resolveAxes({ terminalCut: -30 }));
  assert.ok(down.p1.y < 0.6);
  assert.ok(close(up.p0.y, 0.6), 'the joined end never moves');
});

test('roundedForm goes from rectangle to ellipse with the rounding axis', () => {
  const rect = glyphPath([roundedForm(0, 0, 2, 1, 0, 0)]);
  const ellipse = glyphPath([roundedForm(0, 0, 2, 1, 1, 0)]);
  assert.deepEqual(validatePath(rect), []);
  assert.deepEqual(validatePath(ellipse), []);
  assert.ok(close(area(rect), 2, 1e-9), 'rounding 0 is the full rectangle');
  // A cubic quarter-turn approximation of an ellipse, so ~0.02% rather than exact.
  assert.ok(close(area(ellipse), Math.PI * 1 * 0.5, 1e-3), `ellipse area ${area(ellipse)}`);
  assert.ok(area(ellipse) < area(rect));
});

test('rounding is monotonic — the axis moves the shape one way', () => {
  let prev = Infinity;
  for (const r of [0, 0.2, 0.4, 0.6, 0.8, 1]) {
    const a = area(glyphPath([roundedForm(0, 0, 1, 1, r, 0)]));
    assert.ok(a <= prev + 1e-12, `area rose at rounding ${r}`);
    prev = a;
  }
});

test('cornerSharpness tightens a corner without squaring it', () => {
  const soft = area(glyphPath([roundedForm(0, 0, 1, 1, 1, 0)]));
  const sharp = area(glyphPath([roundedForm(0, 0, 1, 1, 1, 1)]));
  assert.ok(sharp > soft, 'a sharper corner encloses more');
  assert.ok(sharp < 1, 'but it is still not the full square');
});

test('roundedForm can round only the corners it is asked to', () => {
  // This is how D keeps square corners on its stem side while staying round on the other.
  const d = glyphPath([roundedForm(0, 0, 1, 1, 1, 0, { corners: { tl: false, bl: false } })]);
  assert.deepEqual(validatePath(d), []);
  const box = pathBoundingBox(d);
  assert.ok(close(box.minX, 0) && close(box.maxX, 1));
  assert.ok(close(box.minY, 0) && close(box.maxY, 1));
  // Half-round encloses more than fully round, less than the square.
  const full = area(glyphPath([roundedForm(0, 0, 1, 1, 1, 0)]));
  assert.ok(area(d) > full && area(d) < 1);
});

test('a fully rounded form leaves no zero-length straights behind', () => {
  const e = roundedForm(0, 0, 1, 1, 1, 0);
  for (const s of e.segments) {
    if (s.type !== 'line') continue;
    assert.ok(Math.hypot(s.p1.x - s.p0.x, s.p1.y - s.p0.y) > 1e-9, 'degenerate straight');
  }
});

test('openForm leaves a gap and stays open', () => {
  const c = glyphPath([openForm(0, 0, 1, 1, 1, 0, 0, 0.25)]);
  assert.deepEqual(validatePath(c), []);
  assert.equal(c.subpaths[0].closed, false);
  const full = glyphPath([openForm(0, 0, 1, 1, 1, 0, 0, 0)]);
  assert.ok(pathLength(c) < pathLength(full), 'the gap shortens it');
  // The gap is centred on the requested angle: the ends straddle +x.
  const segs = c.subpaths[0].segments;
  const startY = segs[0].p0.y;
  const endY = segs[segs.length - 1].p3.y;
  assert.ok(startY > 0.5 && endY < 0.5, 'the opening faces +x');
});

test('shoulder leaves and lands at the join height, cresting between', () => {
  const segs = shoulder(0.2, 0.8, 0.4, 0.9, 0.8);
  assert.equal(segs.length, 2);
  assert.ok(close(segs[0].p0.x, 0.2) && close(segs[0].p0.y, 0.4));
  assert.ok(close(segs[1].p3.x, 0.8) && close(segs[1].p3.y, 0.4));
  const crest = segs[0].p3;
  assert.ok(close(crest.x, 0.5), 'crests at mid-span');
  assert.ok(close(crest.y, 0.9), 'and at the requested height');
});

test('tail sweeps to its endpoint whatever the curl', () => {
  for (const curl of [0, 0.5, 1]) {
    const t = tail(vec2(0.5, 0.2), 0.3, -0.4, curl);
    assert.ok(close(t.p0.x, 0.5) && close(t.p0.y, 0.2));
    assert.ok(close(t.p3.x, 0.8) && close(t.p3.y, -0.2));
  }
  // More curl bends it further from the straight run.
  const straightish = tail(vec2(0, 0), 1, -1, 0);
  const curly = tail(vec2(0, 0), 1, -1, 1);
  const off = (t) => Math.abs(pointAt(t, 0.5).x - 0.5);
  assert.ok(off(curly) > off(straightish));
});

test('dot is a small closed round form of the right area', () => {
  const d = glyphPath([dot(0.4, 1.3, 0.08)]);
  assert.deepEqual(validatePath(d), []);
  assert.equal(d.subpaths[0].closed, true);
  assert.ok(close(area(d), Math.PI * 0.08 * 0.08, 1e-4));
});

test('serifBar appears only when the serif axis is on', () => {
  assert.equal(serifBar(0.5, 0, resolveAxes({ serif: 0 })), null);
  const s = serifBar(0.5, 0, resolveAxes({ serif: 1, serifSize: 0.2 }));
  assert.ok(s !== null);
  assert.ok(close(pathLength(glyphPath([s])), 0.2, 1e-9));
  // Half the serif axis gives half the bar.
  const half = serifBar(0.5, 0, resolveAxes({ serif: 0.5, serifSize: 0.2 }));
  assert.ok(close(pathLength(glyphPath([half])), 0.1, 1e-9));
});

// --- slant ---------------------------------------------------------------------------------

test('applySlant shears everything consistently and leaves the baseline alone', () => {
  const p = glyphPath([open([stem(0.3, 0, 1), crossbar(0.3, 0.7, 0.5)])]);
  const upright = applySlant(p, resolveAxes({ slant: 90 }));
  assert.deepEqual(upright, p, 'an upright slant is a no-op');

  const slanted = applySlant(p, resolveAxes({ slant: 60 }));
  const k = 1 / Math.tan((60 * Math.PI) / 180);
  const s0 = slanted.subpaths[0].segments[0];
  assert.ok(close(s0.p0.x, 0.3), 'a point on the baseline does not move');
  assert.ok(close(s0.p1.x, 0.3 + k * 1), 'and one at y=1 moves by the full shear');
});

test('slant preserves lengths along x and areas', () => {
  // A shear has determinant 1, so a closed form keeps its area exactly.
  const o = glyphPath([roundedForm(0.1, 0, 0.6, 0.8, 1, 0)]);
  const slanted = applySlant(o, resolveAxes({ slant: 70 }));
  assert.deepEqual(validatePath(slanted), []);
  assert.ok(close(area(slanted), area(o), 1e-9));
});

test('applySlant refuses an arc, because a sheared arc is not an arc', () => {
  const withArc = { subpaths: [{ segments: [{ type: 'arc', p0: vec2(0, 0), p1: vec2(1, 0), rx: 1, ry: 1, xAxisRotation: 0, largeArc: false, sweep: true }], closed: false }], fillRule: 'nonzero' };
  assert.throws(() => applySlant(withArc, resolveAxes({ slant: 60 })), TypeError);
  assert.throws(() => applySlant(withArc, resolveAxes({ slant: 60 })), /must be cubics/);
});
