import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AXES,
  AXIS_NAMES,
  ADVANCE_MODES,
  resolveAxes,
  defaultAxes,
  slantShear,
  verticalExtent,
} from '../../src/shapes/font/axes.js';

const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;

test('every axis declares a documented [min, default, max] with the default inside it', () => {
  for (const [name, spec] of Object.entries(AXES)) {
    assert.equal(spec.range.length, 3, `${name}`);
    const [lo, def, hi] = spec.range;
    assert.ok(lo <= def && def <= hi, `${name}: default ${def} outside [${lo}, ${hi}]`);
    assert.ok(typeof spec.doc === 'string' && spec.doc.length > 0, `${name} needs a doc line`);
  }
});

test('resolveAxes fills in every axis', () => {
  const a = resolveAxes({});
  for (const name of AXIS_NAMES) {
    assert.equal(typeof a[name], 'number', `${name} missing`);
  }
  assert.equal(a.advance, 'proportional');
  assert.deepEqual(defaultAxes(), a);
});

test('resolveAxes clamps rather than throwing on an out-of-range value', () => {
  // An interactive specimen sweeping a slider past its end should get the extreme glyph,
  // not an exception.
  assert.equal(resolveAxes({ serif: 99 }).serif, AXES.serif.range[2]);
  assert.equal(resolveAxes({ serif: -99 }).serif, AXES.serif.range[0]);
  assert.equal(resolveAxes({ width: 1e9 }).width, AXES.width.range[2]);
});

test('an unknown axis name throws instead of being ignored', () => {
  // A silently ignored typo shows up as "the slider does nothing", which is far harder to
  // track down than an exception at the call site.
  assert.throws(() => resolveAxes({ roundingClosd: 1 }), TypeError);
  assert.throws(() => resolveAxes({ roundingClosd: 1 }), /unknown axis/);
  assert.throws(() => resolveAxes({ width: 'wide' }), TypeError);
  assert.throws(() => resolveAxes({ width: NaN }), TypeError);
});

test('advance mode is validated', () => {
  assert.equal(resolveAxes({ advance: 'monospace' }).advance, 'monospace');
  for (const m of ADVANCE_MODES) assert.equal(resolveAxes({ advance: m }).advance, m);
  assert.throws(() => resolveAxes({ advance: 'duospace' }), TypeError);
});

test('the resolved vector is pure data and does not alias its input', () => {
  const input = { width: 1.4 };
  const a = resolveAxes(input);
  a.width = 99;
  assert.equal(input.width, 1.4, 'the caller object is untouched');
  assert.deepEqual(Object.keys(input), ['width'], 'and not backfilled');
  assert.equal(JSON.parse(JSON.stringify(a)).width, 99, 'plain JSON round-trips');
});

test('slantShear converts degrees-from-baseline to a shear', () => {
  assert.ok(close(slantShear(resolveAxes({ slant: 90 })), 0), 'upright shears not at all');
  assert.ok(close(slantShear(resolveAxes({ slant: 45 })), 1));
  // Leaning the other way reverses the shear.
  assert.ok(slantShear(resolveAxes({ slant: 100 })) < 0);
});

test('verticalExtent covers the tallest and deepest features plus overshoot', () => {
  const a = resolveAxes({ capHeight: 1.1, ascender: 1.2, descender: 0.3, overshoot: 0.02 });
  const e = verticalExtent(a);
  assert.ok(close(e.top, 1.22));
  assert.ok(close(e.bottom, -0.32));
  // A tall cap height with a short ascender still sets the top.
  const b = resolveAxes({ capHeight: 2, ascender: 0.5, overshoot: 0 });
  assert.ok(close(verticalExtent(b).top, 2));
});

test('the shared feature axes exist under the agreed names', () => {
  // These names are the contract that keeps the alphabet coherent: `roundingClosed` has
  // to mean the same thing to o, O, D, b, d, p and q, so a rename is a breaking change.
  for (const name of [
    'topProportion',
    'bottomProportion',
    'innerProportion',
    'roundingClosed',
    'roundingOpen',
    'cornerSharpness',
    'terminalCut',
    'serif',
    'serifSize',
    'strokeContrast',
    'overshoot',
    'misc1',
    'misc2',
    'misc3',
  ]) {
    assert.ok(name in AXES, `missing shared axis ${name}`);
  }
});
