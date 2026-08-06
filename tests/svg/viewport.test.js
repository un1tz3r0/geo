import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseViewBox,
  parsePreserveAspectRatio,
  viewportTransform,
} from '../../src/svg/viewport.js';
import { parseTransform } from '../../src/svg/transform.js';
import { applyPoint, IDENTITY, classify } from '../../src/core/affine.js';
import { vec2 } from '../../src/core/vec2.js';

const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;
const closePt = (p, q, tol = 1e-9) => close(p.x, q.x, tol) && close(p.y, q.y, tol);

// --- viewBox / preserveAspectRatio -------------------------------------------------------

test('parseViewBox', () => {
  assert.deepEqual(parseViewBox('0 0 10 20'), { minX: 0, minY: 0, width: 10, height: 20 });
  assert.deepEqual(parseViewBox('-5,-5, 10 , 10'), {
    minX: -5,
    minY: -5,
    width: 10,
    height: 10,
  });
  assert.throws(() => parseViewBox('0 0 10'), SyntaxError);
  assert.throws(() => parseViewBox('0 0 -1 10'), SyntaxError);
});

test('parsePreserveAspectRatio defaults to xMidYMid meet', () => {
  assert.deepEqual(parsePreserveAspectRatio(undefined), { align: 'xMidYMid', meetOrSlice: 'meet' });
  assert.deepEqual(parsePreserveAspectRatio(''), { align: 'xMidYMid', meetOrSlice: 'meet' });
  assert.deepEqual(parsePreserveAspectRatio('xMinYMax slice'), {
    align: 'xMinYMax',
    meetOrSlice: 'slice',
  });
  assert.deepEqual(parsePreserveAspectRatio('none'), { align: 'none', meetOrSlice: 'meet' });
  assert.deepEqual(parsePreserveAspectRatio('defer xMidYMid meet').align, 'xMidYMid');
  assert.throws(() => parsePreserveAspectRatio('xMidYBottom'), SyntaxError);
  assert.throws(() => parsePreserveAspectRatio('xMidYMid fill'), SyntaxError);
});

test('no viewBox gives a translation to the viewport origin', () => {
  assert.deepEqual(viewportTransform({ width: 10, height: 10 }), IDENTITY);
  const m = viewportTransform({ x: 4, y: 6, width: 10, height: 10 });
  assert.ok(closePt(applyPoint(m, vec2(1, 1)), vec2(5, 7)));
});

test('a matching aspect ratio is a plain uniform scale', () => {
  const m = viewportTransform({
    viewBox: parseViewBox('0 0 10 10'),
    width: 100,
    height: 100,
  });
  assert.ok(closePt(applyPoint(m, vec2(0, 0)), vec2(0, 0)));
  assert.ok(closePt(applyPoint(m, vec2(10, 10)), vec2(100, 100)));
  assert.equal(classify(m).kind, 'similarity');
});

test('meet letterboxes: the whole viewBox fits, centered by default', () => {
  // viewBox 10×10 into a 200×100 viewport: scale 10, 100px of slack in x, centered.
  const m = viewportTransform({ viewBox: parseViewBox('0 0 10 10'), width: 200, height: 100 });
  assert.ok(closePt(applyPoint(m, vec2(0, 0)), vec2(50, 0)));
  assert.ok(closePt(applyPoint(m, vec2(10, 10)), vec2(150, 100)));
});

test('slice fills the viewport and overflows the viewBox', () => {
  const m = viewportTransform({
    viewBox: parseViewBox('0 0 10 10'),
    preserveAspectRatio: parsePreserveAspectRatio('xMidYMid slice'),
    width: 200,
    height: 100,
  });
  // scale 20; the viewBox is 200 tall, 100 of overflow, centered → −50
  assert.ok(closePt(applyPoint(m, vec2(0, 0)), vec2(0, -50)));
  assert.ok(closePt(applyPoint(m, vec2(10, 10)), vec2(200, 150)));
});

test('none stretches non-uniformly — and is the only alignment that does', () => {
  const m = viewportTransform({
    viewBox: parseViewBox('0 0 10 10'),
    preserveAspectRatio: parsePreserveAspectRatio('none'),
    width: 200,
    height: 100,
  });
  assert.ok(closePt(applyPoint(m, vec2(10, 10)), vec2(200, 100)));
  assert.equal(classify(m).kind, 'affine', 'preserveAspectRatio="none" is not shape-preserving');
  assert.ok(close(classify(m).anisotropy, 2));
});

test('the nine alignments place the slack correctly', () => {
  const vb = parseViewBox('0 0 10 10');
  const at = (align) =>
    applyPoint(
      viewportTransform({
        viewBox: vb,
        preserveAspectRatio: parsePreserveAspectRatio(`${align} meet`),
        width: 200,
        height: 100,
      }),
      vec2(0, 0),
    );
  // 200×100 viewport, uniform scale 10 → 100px of horizontal slack, none vertical.
  assert.ok(closePt(at('xMinYMin'), vec2(0, 0)));
  assert.ok(closePt(at('xMidYMin'), vec2(50, 0)));
  assert.ok(closePt(at('xMaxYMin'), vec2(100, 0)));

  // Transposed viewport: 100×200 → 100px of vertical slack, none horizontal.
  const atY = (align) =>
    applyPoint(
      viewportTransform({
        viewBox: vb,
        preserveAspectRatio: parsePreserveAspectRatio(`${align} meet`),
        width: 100,
        height: 200,
      }),
      vec2(0, 0),
    );
  assert.ok(closePt(atY('xMinYMin'), vec2(0, 0)));
  assert.ok(closePt(atY('xMinYMid'), vec2(0, 50)));
  assert.ok(closePt(atY('xMinYMax'), vec2(0, 100)));
});

test('a non-zero viewBox origin shifts the content', () => {
  const m = viewportTransform({ viewBox: parseViewBox('-5 -5 10 10'), width: 100, height: 100 });
  assert.ok(closePt(applyPoint(m, vec2(-5, -5)), vec2(0, 0)));
  assert.ok(closePt(applyPoint(m, vec2(5, 5)), vec2(100, 100)));
});

test('a nested viewport composes its origin with its scale', () => {
  const m = viewportTransform({
    viewBox: parseViewBox('0 0 10 10'),
    x: 20,
    y: 30,
    width: 50,
    height: 50,
  });
  assert.ok(closePt(applyPoint(m, vec2(0, 0)), vec2(20, 30)));
  assert.ok(closePt(applyPoint(m, vec2(10, 10)), vec2(70, 80)));
});

test('a zero-extent viewBox disables the mapping rather than dividing by zero', () => {
  const m = viewportTransform({ viewBox: parseViewBox('0 0 0 10'), width: 100, height: 100 });
  assert.deepEqual(m, IDENTITY);
});

// --- the transform attribute -------------------------------------------------------------

test('parseTransform handles every SVG function, in degrees', () => {
  assert.deepEqual(parseTransform(''), IDENTITY);
  assert.deepEqual(parseTransform(null), IDENTITY);
  assert.ok(closePt(applyPoint(parseTransform('translate(3 4)'), vec2(0, 0)), vec2(3, 4)));
  assert.ok(closePt(applyPoint(parseTransform('translate(3)'), vec2(0, 0)), vec2(3, 0)));
  assert.ok(closePt(applyPoint(parseTransform('scale(2)'), vec2(1, 1)), vec2(2, 2)));
  assert.ok(closePt(applyPoint(parseTransform('scale(2,3)'), vec2(1, 1)), vec2(2, 3)));
  assert.ok(closePt(applyPoint(parseTransform('rotate(90)'), vec2(1, 0)), vec2(0, 1)));
  assert.ok(closePt(applyPoint(parseTransform('rotate(90 1 0)'), vec2(1, 0)), vec2(1, 0)));
  assert.ok(closePt(applyPoint(parseTransform('skewX(45)'), vec2(0, 2)), vec2(2, 2)));
  assert.ok(closePt(applyPoint(parseTransform('skewY(45)'), vec2(2, 0)), vec2(2, 2)));
  assert.ok(closePt(applyPoint(parseTransform('matrix(1 0 0 1 5 6)'), vec2(0, 0)), vec2(5, 6)));
});

test('a transform list applies left to right as written', () => {
  // translate then rotate: the point is rotated first in matrix terms, then translated.
  const m = parseTransform('translate(10 0) rotate(90)');
  assert.ok(closePt(applyPoint(m, vec2(1, 0)), vec2(10, 1)));
  const n = parseTransform('rotate(90) translate(10 0)');
  assert.ok(closePt(applyPoint(n, vec2(1, 0)), vec2(0, 11)));
});

test('transform separators are flexible', () => {
  const want = applyPoint(parseTransform('translate(1 2) scale(3)'), vec2(1, 1));
  for (const s of ['translate(1,2)scale(3)', ' translate( 1 , 2 ) , scale( 3 ) ']) {
    assert.ok(closePt(applyPoint(parseTransform(s), vec2(1, 1)), want), s);
  }
});

test('malformed transforms are refused, not silently ignored', () => {
  assert.throws(() => parseTransform('rotate()'), SyntaxError);
  assert.throws(() => parseTransform('translate(1 2 3)'), SyntaxError);
  assert.throws(() => parseTransform('matrix(1 0 0 1 0)'), SyntaxError);
  assert.throws(() => parseTransform('perspective(3)'), SyntaxError);
  assert.throws(() => parseTransform('garbage'), SyntaxError);
  assert.throws(() => parseTransform('translate(1) junk scale(2)'), SyntaxError);
});
