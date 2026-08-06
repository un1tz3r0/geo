import { test } from 'node:test';
import assert from 'node:assert/strict';
import { glyph, glyphs, textMetrics, glyphCoverage, hasGlyph, GLYPHS } from '../../src/shapes/font/text.js';
import { UPPERCASE, UPPERCASE_AXIS_SENSITIVITY } from '../../src/shapes/font/uppercase.js';
import { LOWERCASE, LOWERCASE_AXIS_SENSITIVITY } from '../../src/shapes/font/lowercase.js';
import { SYMBOLS } from '../../src/shapes/font/symbols.js';
import { resolveAxes, AXES, verticalExtent } from '../../src/shapes/font/axes.js';
import { validatePath, pathBoundingBox } from '../../src/core/path.js';
import { pathLength } from '../../src/core/sample.js';
import { stroke } from '../../src/core/stroke.js';
import { pathArea } from '../../src/core/area.js';

const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;
const ALL = glyphCoverage();

const finitePath = (pth) =>
  pth.subpaths.every((sp) =>
    sp.segments.every((s) =>
      ['p0', 'p1', 'p2', 'p3'].every((k) => !s[k] || (Number.isFinite(s[k].x) && Number.isFinite(s[k].y))),
    ),
  );

test('the alphabet covers upper, lower, digits and punctuation', () => {
  assert.equal(Object.keys(UPPERCASE).length, 26);
  assert.equal(Object.keys(LOWERCASE).length, 26);
  for (const ch of 'ABCXYZ') assert.ok(hasGlyph(ch));
  for (const ch of 'abcxyz') assert.ok(hasGlyph(ch));
  for (const ch of '0123456789') assert.ok(hasGlyph(ch));
  for (const ch of '.,:;!?()[]{}+-=<>/*#') assert.ok(hasGlyph(ch), `missing ${ch}`);
  assert.ok(ALL.length >= 85, `coverage is ${ALL.length}`);
});

test('every glyph is a valid, finite Path with a positive advance', () => {
  for (const ch of ALL) {
    const g = glyph(ch);
    assert.ok(g !== null, `${ch} returned null`);
    assert.deepEqual(validatePath(g.path), [], `${ch} is ill-formed`);
    assert.ok(g.path.subpaths.length > 0, `${ch} drew nothing`);
    assert.ok(finitePath(g.path), `${ch} has a non-finite point`);
    assert.ok(g.advance > 0, `${ch} has advance ${g.advance}`);
    assert.ok(pathLength(g.path) > 0, `${ch} has zero length`);
  }
});

test('every glyph stays inside its em box plus overshoot', () => {
  const axes = resolveAxes({});
  const v = verticalExtent(axes);
  // Brackets and braces legitimately overhang a little, which is why the slack is stated
  // rather than assumed to be zero.
  const slack = 0.12;
  for (const ch of ALL) {
    const g = glyph(ch, axes);
    const box = pathBoundingBox(g.path);
    assert.ok(box.maxY <= v.top + slack, `${ch} rises to ${box.maxY}, above ${v.top}`);
    assert.ok(box.minY >= v.bottom - slack, `${ch} drops to ${box.minY}, below ${v.bottom}`);
    assert.ok(box.minX >= -slack, `${ch} starts left of the origin at ${box.minX}`);
    assert.ok(box.maxX <= g.advance + slack, `${ch} runs to ${box.maxX}, past its advance ${g.advance}`);
  }
});

test('every glyph survives the extremes of every axis', () => {
  // The point of a parametric alphabet is that it does not fall apart at the ends of the
  // ranges — a specimen slider goes there, so the tests do too.
  const extremes = [];
  for (const [name, spec] of Object.entries(AXES)) {
    extremes.push({ [name]: spec.range[0] }, { [name]: spec.range[2] });
  }
  extremes.push({ advance: 'monospace' });
  for (const partial of extremes) {
    const axes = resolveAxes(partial);
    const label = JSON.stringify(partial);
    for (const ch of ALL) {
      const g = glyph(ch, axes);
      assert.ok(g !== null, `${ch} null at ${label}`);
      assert.deepEqual(validatePath(g.path), [], `${ch} ill-formed at ${label}`);
      assert.ok(finitePath(g.path), `${ch} non-finite at ${label}`);
      assert.ok(g.advance > 0, `${ch} advance ${g.advance} at ${label}`);
    }
  }
});

test('a glyph claiming sensitivity to an axis actually moves when it changes', () => {
  // This is the test that checks the design claim: axes propagate *by construction*. If a
  // glyph lists an axis and nothing moves, the wiring was never made.
  const table = { ...UPPERCASE_AXIS_SENSITIVITY, ...LOWERCASE_AXIS_SENSITIVITY };
  // A digest of every control point, not just the bounding box and length: E's crossbar
  // moving up and down changes neither of those, so a coarser signature would report the
  // axis as unwired when it is not.
  const shapeOf = (ch, partial) => {
    const g = glyph(ch, resolveAxes(partial));
    const out = [];
    for (const sp of g.path.subpaths) {
      for (const seg of sp.segments) {
        for (const k of ['p0', 'p1', 'p2', 'p3']) {
          if (seg[k]) out.push(seg[k].x.toFixed(6), seg[k].y.toFixed(6));
        }
      }
    }
    return out.join(',');
  };
  // Some axes are *conditional* — `serifSize` does nothing while `serif` is 0, which is
  // the default. Sweeping against a base that turns those on tests the wiring that is
  // actually claimed, rather than reporting a correctly-inert axis as unwired.
  const base = { serif: 1 };
  for (const [ch, axesList] of Object.entries(table)) {
    for (const name of axesList) {
      const [lo, , hi] = AXES[name].range;
      const a = shapeOf(ch, { ...base, [name]: lo });
      const b = shapeOf(ch, { ...base, [name]: hi });
      assert.notEqual(a, b, `${ch} claims sensitivity to ${name} but does not move`);
    }
  }
});

test('the misc axis switches a/g between storeys', () => {
  // The documented escape hatch: character-specific variation no shared axis covers.
  for (const ch of ['a', 'g']) {
    const single = glyph(ch, resolveAxes({ misc1: 1 }));
    const double = glyph(ch, resolveAxes({ misc1: 0 }));
    assert.notEqual(
      single.path.subpaths.length + '/' + pathLength(single.path).toFixed(4),
      double.path.subpaths.length + '/' + pathLength(double.path).toFixed(4),
      `${ch} ignores misc1`,
    );
  }
});

test('slant shears every glyph without changing its height', () => {
  for (const ch of ['H', 'o', '8']) {
    const upright = glyph(ch, resolveAxes({ slant: 90 }));
    const italic = glyph(ch, resolveAxes({ slant: 65 }));
    const a = pathBoundingBox(upright.path);
    const b = pathBoundingBox(italic.path);
    assert.ok(close(a.maxY, b.maxY, 1e-9), `${ch} changed height under slant`);
    assert.ok(b.maxX > a.maxX, `${ch} did not shear`);
  }
});

// --- placement and metrics -------------------------------------------------------------

test('advances sum, and the trailing tracking is not counted', () => {
  const m1 = textMetrics('A');
  const m2 = textMetrics('AA');
  const gap = m2.advance - 2 * m1.advance;
  const axes = resolveAxes({});
  assert.ok(close(gap, axes.tracking, 1e-9), `one gap between two glyphs, got ${gap}`);
  // Three glyphs, two gaps — not three.
  const m3 = textMetrics('AAA');
  assert.ok(close(m3.advance - 3 * m1.advance, 2 * axes.tracking, 1e-9));
});

test('glyph x positions follow the accumulated advances', () => {
  const m = textMetrics('Hey');
  assert.equal(m.glyphs.length, 3);
  assert.ok(close(m.glyphs[0].x, 0));
  assert.ok(m.glyphs[1].x > m.glyphs[0].x);
  assert.ok(m.glyphs[2].x > m.glyphs[1].x);
  const axes = resolveAxes({});
  assert.ok(close(m.glyphs[1].x, m.glyphs[0].advance + axes.tracking, 1e-9));
});

test('monospace puts every glyph on the same grid', () => {
  const m = textMetrics('Mil.', { axes: { advance: 'monospace', tracking: 0 } });
  const advances = m.glyphs.map((g) => g.advance);
  for (const a of advances) assert.ok(close(a, advances[0], 1e-12), 'advances differ');
  for (let i = 1; i < m.glyphs.length; i++) {
    assert.ok(close(m.glyphs[i].x - m.glyphs[i - 1].x, advances[0], 1e-12), 'grid step differs');
  }
  // …and a wide M is still wide inside its cell, not squashed to the narrow one.
  const M = glyph('M', resolveAxes({ advance: 'monospace' }));
  const i = glyph('i', resolveAxes({ advance: 'monospace' }));
  assert.ok(close(M.advance, i.advance, 1e-12));
  const wM = pathBoundingBox(M.path);
  const wi = pathBoundingBox(i.path);
  assert.ok(wM.maxX - wM.minX > wi.maxX - wi.minX, 'M should still draw wider than i');
});

test('a space advances without drawing', () => {
  const g = glyph(' ');
  assert.equal(g.path.subpaths.length, 0);
  assert.ok(g.advance > 0);
  const withSpace = textMetrics('A A');
  const without = textMetrics('AA');
  assert.ok(withSpace.advance > without.advance);
});

test('unknown characters are reported, not silently dropped', () => {
  assert.equal(glyph('☃'), null);
  const m = textMetrics('A☃B');
  assert.deepEqual(m.missing, ['☃']);
  assert.equal(m.glyphs.length, 2, 'the known glyphs are still placed');
  // …and the run is laid out as though the unknown character were not there.
  assert.ok(close(m.advance, textMetrics('AB').advance, 1e-9));
});

test('empty text yields an empty path and zero advance', () => {
  const m = textMetrics('');
  assert.equal(m.advance, 0);
  assert.deepEqual(m.glyphs, []);
  assert.equal(glyphs('').subpaths.length, 0);
});

test('size scales the run about the origin', () => {
  const one = textMetrics('Hi');
  const ten = textMetrics('Hi', { size: 10 });
  assert.ok(close(ten.advance, one.advance * 10, 1e-9));
  assert.ok(close(ten.bbox.maxY, one.bbox.maxY * 10, 1e-9));
});

test('the laid-out run is a valid path containing every glyph', () => {
  const p = glyphs('Hamburgefonstiv 0123', { size: 12 });
  assert.deepEqual(validatePath(p), []);
  assert.ok(p.subpaths.length > 20);
  const box = pathBoundingBox(p);
  assert.ok(box.maxX > box.minX && box.maxY > box.minY);
});

test('the alphabet strokes into letterforms — the point of centerlines', () => {
  // Glyphs are centerlines, so `stroke` is what turns them into drawn letters, and the
  // whole alphabet is one weight parameter away from any other. If a centerline is
  // malformed this is where it shows.
  const p = glyphs('ABCDEFGHIJKLMNOPQRSTUVWXYZ', { size: 1 });
  const drawn = stroke(p, { width: 0.09, cap: 'round', join: 'round' });
  assert.deepEqual(validatePath(drawn), []);
  assert.ok(drawn.subpaths.length > 20);
  assert.ok(Math.abs(pathArea(drawn)) > 0);
});

test('every glyph strokes cleanly on its own', () => {
  for (const ch of ALL) {
    const drawn = stroke(glyph(ch).path, { width: 0.08, cap: 'round', join: 'round' });
    assert.deepEqual(validatePath(drawn), [], `${ch} produced a malformed outline`);
    assert.ok(Math.abs(pathArea(drawn)) > 0, `${ch} stroked to nothing`);
  }
});
