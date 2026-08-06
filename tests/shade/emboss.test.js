import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  lightVector,
  halfVector,
  dotAt,
  diffuseAt,
  specularAt,
  isoNormalAngles,
  dotRange,
  shadingModel,
} from '../../src/shade/lighting.js';
import {
  bevelBand,
  embossPath,
  outwardNormalSign,
  bandLevels,
  terminatorAngles,
} from '../../src/shade/emboss.js';
import { parsePath } from '../../src/io/svg.js';
import { pathArea } from '../../src/core/area.js';
import { validatePath } from '../../src/core/path.js';
import { containsPoint } from '../../src/core/winding.js';
import { vec2 } from '../../src/core/vec2.js';
import { attrsOf } from '../../src/core/attributes.js';

const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;
const area = (p) => Math.abs(pathArea(p));
const square = () => parsePath('M0 0 L40 0 L40 40 L0 40 Z');
const circle = () => parsePath('M0 20 A20 20 0 0 1 40 20 A20 20 0 0 1 0 20 Z');

// --- the lighting model ----------------------------------------------------------------

test('lightVector and halfVector are unit', () => {
  for (const [az, el] of [[0, 0], [1.2, 0.4], [-2.5, 1.5]]) {
    const L = lightVector(az, el);
    assert.ok(close(Math.hypot(L.x, L.y, L.z), 1));
    const H = halfVector(L);
    assert.ok(close(Math.hypot(H.x, H.y, H.z), 1));
  }
});

test('the bevel normal degenerates correctly at both ends', () => {
  // alpha = 0 is a flat top: N = +z, so N·D is just D_z, independent of the boundary.
  const d = lightVector(0.7, 0.3);
  for (const psi of [0, 1, 2, 3]) assert.ok(close(dotAt(psi, 0, d), d.z));
  // alpha = 90° is a vertical wall: N is the 2D normal, so N·D has no z term at all.
  for (const psi of [0, 1, 2]) {
    assert.ok(close(dotAt(psi, Math.PI / 2, d), Math.cos(psi) * d.x + Math.sin(psi) * d.y));
  }
});

test('intensity depends on the boundary only through the normal angle', () => {
  // The identity the whole design rests on: same psi ⇒ same intensity, always.
  const m = shadingModel({ azimuth: 0.6, elevation: 0.5, bevelAngle: 0.7 });
  for (const psi of [0, 0.5, 2.2, -1.3]) {
    assert.ok(close(diffuseAt(psi, m), diffuseAt(psi + 2 * Math.PI, m), 1e-15));
  }
  // Facing the light directly is the maximum.
  const best = diffuseAt(m.azimuth, m);
  for (const psi of [0, 1, 2, 3, 4, 5]) assert.ok(diffuseAt(psi, m) <= best + 1e-12);
});

test('diffuse and specular clamp at zero and one', () => {
  const m = shadingModel({ azimuth: 0, elevation: 0.2, bevelAngle: Math.PI / 2 });
  for (const psi of [0, 1, 2, 3, 4, 5, 6]) {
    const d = diffuseAt(psi, m);
    assert.ok(d >= 0 && d <= 1, `diffuse ${d}`);
    const s = specularAt(psi, m);
    assert.ok(s >= 0 && s <= 1, `specular ${s}`);
  }
  // Facing directly away from a horizontal light is fully dark.
  assert.ok(close(diffuseAt(Math.PI, shadingModel({ azimuth: 0, elevation: 0, bevelAngle: Math.PI / 2 })), 0));
});

test('isoNormalAngles solves the level set in closed form', () => {
  const m = shadingModel({ azimuth: 0.3, elevation: 0.6, bevelAngle: 0.9 });
  const [lo, hi] = dotRange(m.alpha, m.light);
  const level = (lo + hi) / 2;
  const angles = isoNormalAngles(level, m.alpha, m.light);
  assert.equal(angles.length, 2, 'a cosine crosses a mid level exactly twice per turn');
  for (const a of angles) assert.ok(close(dotAt(a, m.alpha, m.light), level, 1e-12));
});

test('isoNormalAngles reports unreachable levels and the degenerate cases', () => {
  const m = shadingModel({ azimuth: 0, elevation: 0.5, bevelAngle: 0.5 });
  const [lo, hi] = dotRange(m.alpha, m.light);
  assert.deepEqual(isoNormalAngles(hi + 1, m.alpha, m.light), []);
  assert.deepEqual(isoNormalAngles(lo - 1, m.alpha, m.light), []);
  assert.equal(isoNormalAngles(hi, m.alpha, m.light).length, 1, 'the extreme is a single tangency');
  // A flat bevel has no planar variation at all.
  assert.deepEqual(isoNormalAngles(0.5, 0, m.light), []);
});

test('the terminator is perpendicular to the azimuth for a horizontal light', () => {
  // With elevation 0 the base term vanishes, so N·L = 0 exactly where the normal is
  // perpendicular to the light direction — the sharpest check available on the model.
  const m = shadingModel({ azimuth: 0, elevation: 0, bevelAngle: Math.PI / 3 });
  const angles = terminatorAngles(m).map((a) => (a > Math.PI ? a - 2 * Math.PI : a)).sort((x, y) => x - y);
  assert.equal(angles.length, 2);
  assert.ok(close(Math.abs(angles[0]), Math.PI / 2, 1e-9));
  assert.ok(close(Math.abs(angles[1]), Math.PI / 2, 1e-9));
});

test('bandLevels spans the range and centres each band', () => {
  const { thresholds, values } = bandLevels(0, 1, 4);
  assert.deepEqual(thresholds, [0.25, 0.5, 0.75]);
  assert.deepEqual(values, [0.125, 0.375, 0.625, 0.875]);
});

// --- the band --------------------------------------------------------------------------

test('outwardNormalSign follows the boundary orientation', () => {
  const ccw = parsePath('M0 0 L10 0 L10 10 L0 10 Z').subpaths[0];
  const cw = parsePath('M0 0 L0 10 L10 10 L10 0 Z').subpaths[0];
  assert.equal(outwardNormalSign(ccw), -1, 'CCW: interior is left, so outward is −left');
  assert.equal(outwardNormalSign(cw), 1);
});

test('the bevel band is the ribbon inside the boundary', () => {
  const p = square();
  const band = bevelBand(p, 5);
  assert.deepEqual(validatePath(band), []);
  // 40×40 minus the 30×30 core.
  assert.ok(close(area(band), 1600 - 900, 1e-6), `area ${area(band)}`);
  assert.ok(containsPoint(band, vec2(2, 20)), 'a point in the ribbon');
  assert.ok(!containsPoint(band, vec2(20, 20)), 'the core is not in the ribbon');
});

test('the band of a circle is an annulus', () => {
  const band = bevelBand(circle(), 4);
  assert.ok(close(area(band), Math.PI * (400 - 256), 0.5), `area ${area(band)}`);
});

test('a shape thinner than the band becomes all band', () => {
  const thin = parsePath('M0 0 L40 0 L40 3 L0 3 Z');
  const band = bevelBand(thin, 10);
  assert.ok(close(area(band), area(thin), 1e-6), 'nothing survives the erosion, so it is all band');
});

test('bevelBand refuses a non-positive width', () => {
  assert.throws(() => bevelBand(square(), 0), RangeError);
  assert.throws(() => bevelBand(square(), -1), RangeError);
});

// --- emboss ------------------------------------------------------------------------------

// Light with some elevation and a sloped bevel, so all four sides land in distinct
// bands. With a *horizontal* light and a vertical bevel three sides are equally (zero)
// lit and the adjacent ones correctly merge into one region — see the test after this.
const FOUR_WAY = { azimuth: 0, elevation: Math.PI / 6, bevelAngle: Math.PI / 4 };

test('a square emboss yields one constant band per side', () => {
  // Each side has a constant normal, so each side is exactly one diffuse band — the
  // cleanest possible demonstration that intensity follows orientation.
  const got = embossPath(square(), { width: 5, ...FOUR_WAY, bands: 4, specularBands: 0 });
  const diffuse = got.regions.filter((r) => r.kind === 'diffuse');
  assert.equal(diffuse.length, 4, `four sides, four bands (got ${diffuse.length})`);
  for (const r of diffuse) assert.deepEqual(validatePath(r.path), []);
  // The bands tile the whole ribbon.
  const total = diffuse.reduce((s, r) => s + area(r.path), 0);
  assert.ok(close(total, area(got.band), 1e-4), `${total} vs ${area(got.band)}`);
});

test('the lit side faces the light and the dark side faces away', () => {
  const got = embossPath(square(), { width: 5, ...FOUR_WAY, bands: 4, specularBands: 0 });
  const diffuse = got.regions.filter((r) => r.kind === 'diffuse');
  const brightest = diffuse[diffuse.length - 1];
  const darkest = diffuse[0];
  // The square spans [0,40]²; the +x-facing side is the strip at x ≈ 40.
  assert.ok(containsPoint(brightest.path, vec2(38, 20)), 'brightest is the +x side');
  assert.ok(containsPoint(darkest.path, vec2(2, 20)), 'darkest is the −x side');
});

test('equally lit adjacent sides merge into one region', () => {
  // A horizontal light with a vertical bevel leaves three sides at zero: the two that
  // are adjacent must come back as a single band, not two touching copies.
  const got = embossPath(square(), {
    width: 5, azimuth: 0, elevation: 0, bevelAngle: Math.PI / 2, bands: 4, specularBands: 0,
  });
  const diffuse = got.regions.filter((r) => r.kind === 'diffuse');
  assert.equal(diffuse.length, 3, 'bottom, right, and the merged top+left');
  const total = diffuse.reduce((s, r) => s + area(r.path), 0);
  assert.ok(close(total, area(got.band), 1e-4));
});

test('rotating the light rotates which side is bright', () => {
  const bright = (azimuth) => {
    const got = embossPath(square(), {
      width: 5, azimuth, elevation: Math.PI / 6, bevelAngle: Math.PI / 4, bands: 4, specularBands: 0,
    });
    const d = got.regions.filter((r) => r.kind === 'diffuse');
    return d[d.length - 1].path;
  };
  assert.ok(containsPoint(bright(0), vec2(38, 20)), '+x');
  assert.ok(containsPoint(bright(Math.PI / 2), vec2(20, 38)), '+y');
  assert.ok(containsPoint(bright(Math.PI), vec2(2, 20)), '−x');
});

test('a circle emboss bands smoothly and tiles its annulus', () => {
  const got = embossPath(circle(), { width: 4, bands: 5, specularBands: 0, tolerance: 0.01 });
  const diffuse = got.regions.filter((r) => r.kind === 'diffuse');
  assert.ok(diffuse.length >= 5, `expected at least 5 bands, got ${diffuse.length}`);
  const total = diffuse.reduce((s, r) => s + area(r.path), 0);
  assert.ok(close(total, area(got.band), area(got.band) * 0.02), `${total} vs ${area(got.band)}`);
  for (const r of diffuse) assert.deepEqual(validatePath(r.path), []);
});

test('specular regions are a narrower highlight than the diffuse bands', () => {
  const got = embossPath(circle(), { width: 4, bands: 4, specularBands: 2, exponent: 32 });
  const spec = got.regions.filter((r) => r.kind === 'specular');
  const diff = got.regions.filter((r) => r.kind === 'diffuse');
  assert.ok(spec.length > 0, 'produced a specular highlight');
  const specArea = spec.reduce((s, r) => s + area(r.path), 0);
  const diffArea = diff.reduce((s, r) => s + area(r.path), 0);
  assert.ok(specArea < diffArea, `specular ${specArea} should be tighter than diffuse ${diffArea}`);
});

test('bands are ordered and carry typed provenance', () => {
  const got = embossPath(square(), { width: 5, bands: 3, specularBands: 0 });
  const d = got.regions.filter((r) => r.kind === 'diffuse');
  for (let i = 1; i < d.length; i++) assert.ok(d[i].intensity >= d[i - 1].intensity);
  const a = attrsOf(d[0].path);
  assert.equal(a.origin.value, 'emboss');
  assert.equal(a.kind.value, 'diffuse');
  assert.equal(a.bevelWidth.type, 'length', 'so a transform rescales it');
  assert.equal(a.lightAzimuth.type, 'direction', 'so a rotation turns it');
});

test('emboss handles a shape with a hole', () => {
  const withHole = parsePath('M0 0 L40 0 L40 40 L0 40 Z M10 10 L10 30 L30 30 L30 10 Z');
  const got = embossPath(withHole, { width: 4, bands: 4, specularBands: 0, tolerance: 0.02 });
  assert.ok(got.regions.length > 0);
  for (const r of got.regions) assert.deepEqual(validatePath(r.path), []);
  const total = got.regions.reduce((s, r) => s + area(r.path), 0);
  assert.ok(close(total, area(got.band), area(got.band) * 0.05), `${total} vs ${area(got.band)}`);
});

test('a flat bevel is uniformly lit, so it produces no bands', () => {
  // alpha = 0 removes all planar variation: there is nothing to band, and saying so is
  // better than emitting one region per sample.
  const got = embossPath(square(), { width: 5, bevelAngle: 0, bands: 4, specularBands: 0 });
  assert.equal(got.regions.length, 0);
  assert.ok(area(got.band) > 0, 'the band itself still exists');
});

test('bands partition the ribbon even on narrow features', () => {
  // A star's points are thinner than twice the bevel width, so a sector deep enough to
  // span the band also reaches through to the far side of the same boundary. The regions
  // are made disjoint in order for exactly this case; without that they overlap by ~20%.
  const star = parsePath('M60 8 L74 44 L112 46 L82 70 L92 106 L60 85 L28 106 L38 70 L8 46 L46 44 Z');
  const got = embossPath(star, { width: 8, bands: 6, specularBands: 0, tolerance: 0.05 });
  const total = got.regions.reduce((s, r) => s + area(r.path), 0);
  assert.ok(
    close(total, area(got.band), 1e-4),
    `star bands must tile: ${total} vs ${area(got.band)}`,
  );
  for (const r of got.regions) assert.deepEqual(validatePath(r.path), []);
});

test('a true ring bands both of its boundaries', () => {
  // The hole must wind against the outer loop, or under nonzero it is not a hole at all —
  // it is a doubly-wound disc, and the "inner" band lands in empty space.
  const ring = parsePath(
    'M10 60 A50 50 0 0 1 110 60 A50 50 0 0 1 10 60 Z M35 60 A25 25 0 0 0 85 60 A25 25 0 0 0 35 60 Z',
  );
  const got = embossPath(ring, { width: 8, bands: 6, specularBands: 0, tolerance: 0.05 });
  const onOuter = got.regions.filter((r) => r.subpathIndex === 0);
  const onHole = got.regions.filter((r) => r.subpathIndex === 1);
  assert.ok(onOuter.length > 0 && onHole.length > 0, 'both boundaries are bevelled');
  // Relative, not absolute: these boundaries are arcs, and the boolean engine's agreement
  // on curved input is proportional to the areas involved (~5e-5 here), not fixed.
  const total = got.regions.reduce((s, r) => s + area(r.path), 0);
  const bandArea = area(got.band);
  assert.ok(close(total, bandArea, bandArea * 1e-3), `${total} vs ${bandArea}`);
  assert.ok(bandArea > 0);
});

test('every sample in examples/emboss.html tiles its ribbon', async () => {
  const { readFileSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const { dirname, join } = await import('node:path');
  const here = dirname(fileURLToPath(import.meta.url));
  const html = readFileSync(join(here, '..', '..', 'examples', 'emboss.html'), 'utf8');
  const shapes = [...html.matchAll(/^ {4}(\w+): '(M[^']+)',$/gm)];
  assert.ok(shapes.length >= 4, `expected the demo's shapes, found ${shapes.length}`);
  for (const [, name, d] of shapes) {
    const got = embossPath(parsePath(d), {
      width: 8, azimuth: -Math.PI / 4, elevation: 0.7, bevelAngle: 0.96,
      bands: 6, specularBands: 0, tolerance: 0.05,
    });
    assert.ok(got.regions.length > 0, `${name}: no bands`);
    const total = got.regions.reduce((s, r) => s + area(r.path), 0);
    const bandArea = area(got.band);
    assert.ok(close(total, bandArea, bandArea * 1e-3), `${name}: ${total} vs ${bandArea}`);
  }
});
