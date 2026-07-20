import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePath } from '../../src/io/svg.js';
import { samplePath } from '../../src/core/sample.js';
import { nearestPointToPath } from '../../src/core/nearest.js';
import { pathBoundingBox } from '../../src/core/path.js';
import { spiroToPath } from '../../src/spiro/spiro.js';
import { pathToSpiro } from '../../src/spiro/fit.js';

// One-sided shape deviation: how far a's boundary strays from b.
function deviation(a, b, count = 300) {
  let worst = 0;
  for (const s of samplePath(a, { count })) {
    worst = Math.max(worst, nearestPointToPath(s.point, b).dist);
  }
  return worst;
}

// Symmetric (both-sided) deviation.
const roundTripDev = (p, back) => Math.max(deviation(p, back), deviation(back, p));

const defaultTol = (p) => {
  const bb = pathBoundingBox(p);
  return Math.hypot(bb.maxX - bb.minX, bb.maxY - bb.minY) * 1e-3;
};

test('pathToSpiro: a polygon becomes pure corner knots and round-trips exactly', () => {
  const square = parsePath('M0 0 L100 0 L100 100 L0 100 Z');
  const contours = pathToSpiro(square);
  assert.equal(contours.length, 1);
  assert.equal(contours[0].closed, true);
  assert.deepEqual(
    contours[0].points.map((p) => p.type),
    ['corner', 'corner', 'corner', 'corner'],
  );
  assert.ok(roundTripDev(square, spiroToPath(contours)) < 1e-9, 'polygon round-trip is exact');
});

test('pathToSpiro: a circle fits with few G4 knots within default tolerance', () => {
  const circle = parsePath('M0 100 A100 100 0 0 0 200 100 A100 100 0 0 0 0 100 Z');
  const contours = pathToSpiro(circle);
  const pts = contours[0].points;
  assert.ok(pts.every((p) => p.type === 'g4'), 'all knots are G4 on a smooth closed curve');
  assert.ok(pts.length <= 8, `knot count stays small (${pts.length})`);
  const dev = roundTripDev(circle, spiroToPath(contours));
  assert.ok(dev < defaultTol(circle), `round-trip deviation ${dev} within tolerance`);
});

test('pathToSpiro: cubic blob round-trips within tolerance, corner detected', () => {
  const blob = parsePath(
    'M0 0 C100 120 200 -40 300 30 C350 65 320 140 250 150 C180 160 90 130 0 0 Z',
  );
  const contours = pathToSpiro(blob);
  const types = contours[0].points.map((p) => p.type);
  assert.equal(types[0], 'corner', 'the tangent break at (0,0) is a corner knot');
  assert.ok(types.slice(1).every((t) => t === 'g4'));
  const dev = roundTripDev(blob, spiroToPath(contours));
  assert.ok(dev < defaultTol(blob), `round-trip deviation ${dev} within tolerance`);
});

test('pathToSpiro: explicit tolerance drives refinement depth', () => {
  const blob = parsePath(
    'M0 0 C100 120 200 -40 300 30 C350 65 320 140 250 150 C180 160 90 130 0 0 Z',
  );
  const coarse = pathToSpiro(blob, { tolerance: 5 });
  const fine = pathToSpiro(blob, { tolerance: 0.2 });
  assert.ok(
    fine[0].points.length > coarse[0].points.length,
    `finer tolerance uses more knots (${fine[0].points.length} > ${coarse[0].points.length})`,
  );
  const dev = roundTripDev(blob, spiroToPath(fine));
  assert.ok(dev < 0.2, `fine round-trip deviation ${dev} < 0.2`);
});

test('pathToSpiro: open path keeps line runs straight and brackets them', () => {
  const open = parsePath('M0 0 L100 0 C150 0 200 50 200 100');
  const contours = pathToSpiro(open);
  assert.equal(contours[0].closed, false);
  const types = contours[0].points.map((p) => p.type);
  assert.ok(types.includes('right'), "line → curve junction is a 'right' bracket");
  const back = spiroToPath(contours);
  assert.ok(roundTripDev(open, back) < defaultTol(open));
  // The straight run survives exactly: a point mid-line stays on y = 0.
  const mid = nearestPointToPath({ x: 50, y: 0 }, back);
  assert.ok(mid.dist < 1e-9, 'line stretch is exact');
});

test('pathToSpiro: multiple subpaths yield one contour each', () => {
  const two = parsePath('M0 0 L10 0 L10 10 L0 10 Z M20 5 A5 5 0 0 0 30 5 A5 5 0 0 0 20 5 Z');
  const contours = pathToSpiro(two);
  assert.equal(contours.length, 2);
  assert.ok(contours[0].points.every((p) => p.type === 'corner'));
  assert.ok(contours[1].points.every((p) => p.type === 'g4'));
  const dev = roundTripDev(two, spiroToPath(contours));
  assert.ok(dev < defaultTol(two), `round-trip deviation ${dev}`);
});
