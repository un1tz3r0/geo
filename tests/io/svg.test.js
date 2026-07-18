import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePath, serializePath } from '../../src/io/svg.js';
import { eq as veq } from '../../src/core/vec2.js';

// canonical string helper
const canon = (d) => serializePath(parsePath(d));

test('basic absolute commands → canonical', () => {
  assert.equal(canon('M0 0 L10 0 L10 10 Z'), 'M 0 0 L 10 0 L 10 10 Z');
});

test('relative commands resolve to absolute', () => {
  assert.equal(canon('m0 0 l10 0 l0 10 z'), 'M 0 0 L 10 0 L 10 10 Z');
});

test('H and V become lines', () => {
  assert.equal(canon('M0 0 H10 V10 H0 Z'), 'M 0 0 L 10 0 L 10 10 L 0 10 Z');
});

test('implicit lineto after moveto', () => {
  assert.equal(canon('M0 0 10 0 10 10'), 'M 0 0 L 10 0 L 10 10');
});

test('cubic and smooth-cubic reflection', () => {
  // S reflects the previous C control point about the current point.
  assert.equal(
    canon('M0 0 C0 5 5 5 5 0 S10 -5 10 0'),
    'M 0 0 C 0 5 5 5 5 0 C 5 -5 10 -5 10 0',
  );
});

test('quad and smooth-quad reflection', () => {
  assert.equal(canon('M0 0 Q0 10 10 10 T20 10'), 'M 0 0 Q 0 10 10 10 Q 20 10 20 10');
});

test('S with no preceding cubic uses current point as control', () => {
  assert.equal(canon('M0 0 S10 5 10 0'), 'M 0 0 C 0 0 10 5 10 0');
});

test('arc with packed flags parses correctly', () => {
  // "0110 0": largeArc=0, sweep=1, then x=10 y=0
  assert.equal(canon('M0 0 A5 5 0 0110 0'), 'M 0 0 A 5 5 0 0 1 10 0');
});

test('arc x-axis rotation round-trips in degrees', () => {
  assert.equal(canon('M0 0 A10 5 45 1 0 20 0'), 'M 0 0 A 10 5 45 1 0 20 0');
});

test('zero-radius arc degenerates to a line', () => {
  assert.equal(canon('M0 0 A0 5 0 0 0 10 0'), 'M 0 0 L 10 0');
});

test('scientific notation and packed negatives', () => {
  assert.equal(canon('M0 0 L1e1 0 L10-10'), 'M 0 0 L 10 0 L 10 -10');
});

test('multiple subpaths', () => {
  assert.equal(
    canon('M0 0 L1 0 Z M2 2 L3 2 Z'),
    'M 0 0 L 1 0 Z M 2 2 L 3 2 Z',
  );
});

test('Z followed by a draw command reopens at the subpath start', () => {
  // after Z the current point is the subpath start (0,0); L draws a new subpath from there
  assert.equal(canon('M0 0 L10 0 Z L5 5'), 'M 0 0 L 10 0 Z M 0 0 L 5 5');
});

test('leading/trailing whitespace and comma separators tolerated', () => {
  assert.equal(canon('  M0,0 L10,0  '), 'M 0 0 L 10 0');
});

test('errors on malformed input', () => {
  assert.throws(() => parsePath('L10 0'), SyntaxError); // no initial moveto
  assert.throws(() => parsePath('M0 0 A5 5 0 2 0 10 0'), SyntaxError); // bad flag
  assert.throws(() => parsePath('M0 0 L10'), SyntaxError); // missing coordinate
});

test('geometric round-trip stability (parse→serialize→parse)', () => {
  const cases = [
    'M0 0 C0 5 5 10 10 10 S20 0 20 10',
    'M1 2 Q3 4 5 6 T7 8',
    'M0 0 A10 5 30 1 1 20 10 Z',
    'M0 0 H5 V5 L0 5 Z M2 2 L3 3',
  ];
  for (const d of cases) {
    const p1 = parsePath(d);
    const p2 = parsePath(serializePath(p1));
    assert.equal(p1.subpaths.length, p2.subpaths.length, d);
    for (let i = 0; i < p1.subpaths.length; i++) {
      const a = p1.subpaths[i];
      const b = p2.subpaths[i];
      assert.equal(a.closed, b.closed, `${d} closed[${i}]`);
      assert.equal(a.segments.length, b.segments.length, `${d} segcount[${i}]`);
      for (let j = 0; j < a.segments.length; j++) {
        const sa = a.segments[j];
        const sb = b.segments[j];
        assert.equal(sa.type, sb.type, `${d} type[${i}][${j}]`);
        for (const key of ['p0', 'p1', 'p2', 'p3']) {
          if (sa[key]) assert.ok(veq(sa[key], sb[key], 1e-6), `${d} ${key}[${i}][${j}]`);
        }
        if (sa.type === 'arc') {
          assert.ok(Math.abs(sa.rx - sb.rx) < 1e-6);
          assert.ok(Math.abs(sa.ry - sb.ry) < 1e-6);
          assert.ok(Math.abs(sa.xAxisRotation - sb.xAxisRotation) < 1e-6);
          assert.equal(sa.largeArc, sb.largeArc);
          assert.equal(sa.sweep, sb.sweep);
        }
      }
    }
  }
});

test('canonical serialization is idempotent', () => {
  const cases = [
    'm0 0 l10 0 l0 10 z',
    'M0 0 C0 5 5 5 5 0 S10 -5 10 0',
    'M0 0 A5 5 0 0110 0',
  ];
  for (const d of cases) {
    const once = canon(d);
    assert.equal(canon(once), once, d);
  }
});
