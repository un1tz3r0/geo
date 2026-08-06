import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLength, resolveLength, length, parseNumberList } from '../../src/svg/units.js';

const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;

test('parseLength splits number and unit', () => {
  assert.deepEqual(parseLength('12'), { value: 12, unit: '' });
  assert.deepEqual(parseLength('12px'), { value: 12, unit: 'px' });
  assert.deepEqual(parseLength('-3.5e1mm'), { value: -35, unit: 'mm' });
  assert.deepEqual(parseLength(' .5% '), { value: 0.5, unit: '%' });
  assert.deepEqual(parseLength('2q'), { value: 2, unit: 'Q' }, 'Q is case-insensitive');
});

test('parseLength rejects non-lengths', () => {
  assert.throws(() => parseLength(''), SyntaxError);
  assert.throws(() => parseLength('auto'), SyntaxError);
  assert.throws(() => parseLength('10 20'), SyntaxError);
  assert.throws(() => parseLength('10furlongs'), SyntaxError);
});

test('absolute units resolve against 96px per inch', () => {
  assert.ok(close(length('1in'), 96));
  assert.ok(close(length('72pt'), 96));
  assert.ok(close(length('6pc'), 96));
  assert.ok(close(length('25.4mm'), 96));
  assert.ok(close(length('2.54cm'), 96));
  assert.ok(close(length('101.6Q'), 96));
  assert.ok(close(length('5'), 5), 'unitless is user units');
});

test('percentages resolve per axis, with the diagonal rule for the rest', () => {
  const ctx = { viewport: { width: 300, height: 400 } };
  assert.ok(close(length('50%', { ...ctx, axis: 'x' }), 150));
  assert.ok(close(length('50%', { ...ctx, axis: 'y' }), 200));
  // √((300² + 400²)/2) = 500/√2
  assert.ok(close(length('100%', { ...ctx, axis: 'other' }), 500 / Math.SQRT2));
  assert.ok(close(length('100%', ctx), 500 / Math.SQRT2), "'other' is the default axis");
});

test('a percentage without a viewport is refused', () => {
  assert.throws(() => length('50%'), RangeError);
});

test('font-relative units throw unless metrics are supplied', () => {
  assert.throws(() => length('2em'), RangeError);
  assert.throws(() => length('2ex'), RangeError);
  assert.throws(() => length('2ch'), RangeError);
  assert.throws(() => length('2rem'), RangeError);
  // the message says which metric is missing rather than inventing a 16px default
  assert.throws(() => length('2em'), /ctx\.font\.size/);
  assert.throws(() => length('2ex'), /ctx\.font\.xHeight/);

  const font = { size: 10, xHeight: 5, chWidth: 6, rootSize: 20 };
  assert.ok(close(length('2em', { font }), 20));
  assert.ok(close(length('2ex', { font }), 10));
  assert.ok(close(length('2ch', { font }), 12));
  assert.ok(close(length('2rem', { font }), 40));
});

test('resolveLength works on an already-parsed length', () => {
  assert.ok(close(resolveLength(parseLength('1in')), 96));
});

test('parseNumberList tolerates SVG separator forms', () => {
  assert.deepEqual(parseNumberList('0 0 10 20'), [0, 0, 10, 20]);
  assert.deepEqual(parseNumberList(' 1,2 , 3 '), [1, 2, 3]);
  assert.deepEqual(parseNumberList('-1.5e2,.5'), [-150, 0.5]);
  assert.deepEqual(parseNumberList(''), []);
  assert.throws(() => parseNumberList('1 two'), SyntaxError);
});
