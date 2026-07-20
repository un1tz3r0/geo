import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vec2 } from '../../src/core/vec2.js';
import { path } from '../../src/core/path.js';
import { parsePath } from '../../src/io/svg.js';
import {
  booleanPath,
  union,
  intersection,
  difference,
  xor,
  simplify,
} from '../../src/core/boolean.js';
import { containsPoint } from '../../src/core/winding.js';
import { pathSelfIntersects } from '../../src/core/cut.js';
import { stroke } from '../../src/core/stroke.js';
import { rasterize } from '../../src/raster/rasterize.js';

const sqA = () => parsePath('M0 0 L10 0 L10 10 L0 10 Z'); // [0,10]²
const sqB = () => parsePath('M5 5 L15 5 L15 15 L5 15 Z'); // [5,15]²

function rasterArea(pth, x0, y0, x1, y1, scale = 4) {
  const buf = rasterize(pth, {
    width: Math.round((x1 - x0) * scale),
    height: Math.round((y1 - y0) * scale),
    transform: { a: scale, b: 0, c: 0, d: scale, e: -x0 * scale, f: -y0 * scale },
  });
  let sum = 0;
  for (const v of buf.data) sum += v;
  return sum / (scale * scale);
}

test('booleanPath validates the op', () => {
  assert.throws(() => booleanPath(sqA(), sqB(), 'merge'), TypeError);
});

test('union of overlapping squares: exact area, single closed boundary', () => {
  const u = union(sqA(), sqB());
  assert.equal(u.fillRule, 'nonzero');
  assert.equal(u.subpaths.length, 1);
  assert.equal(u.subpaths[0].closed, true);
  assert.equal(u.subpaths[0].segments.length, 8);
  assert.ok(Math.abs(rasterArea(u, -1, -1, 16, 16) - 175) < 0.01);
  assert.ok(containsPoint(u, vec2(2, 2)));
  assert.ok(containsPoint(u, vec2(12, 12)));
  assert.ok(containsPoint(u, vec2(7, 7)), 'overlap region inside the union');
  assert.ok(!containsPoint(u, vec2(12, 2)));
  assert.ok(!containsPoint(u, vec2(2, 12)));
});

test('intersection of overlapping squares: the exact shared square', () => {
  const i = intersection(sqA(), sqB());
  assert.equal(i.subpaths.length, 1);
  assert.equal(i.subpaths[0].segments.length, 4);
  assert.ok(Math.abs(rasterArea(i, -1, -1, 16, 16) - 25) < 0.01);
  assert.ok(containsPoint(i, vec2(7, 7)));
  assert.ok(!containsPoint(i, vec2(2, 2)));
  assert.ok(!containsPoint(i, vec2(12, 12)));
});

test('difference of overlapping squares: the L-shape', () => {
  const d = difference(sqA(), sqB());
  assert.ok(Math.abs(rasterArea(d, -1, -1, 16, 16) - 75) < 0.01);
  assert.ok(containsPoint(d, vec2(2, 2)));
  assert.ok(containsPoint(d, vec2(9, 2)));
  assert.ok(!containsPoint(d, vec2(7, 7)), 'overlap removed');
  assert.ok(!containsPoint(d, vec2(12, 12)));
});

test('xor of overlapping squares: both L-shapes, hole where they overlap', () => {
  const x = xor(sqA(), sqB());
  assert.ok(Math.abs(rasterArea(x, -1, -1, 16, 16) - 150) < 0.01);
  assert.ok(containsPoint(x, vec2(2, 2)));
  assert.ok(containsPoint(x, vec2(12, 12)));
  assert.ok(!containsPoint(x, vec2(7, 7)), 'overlap excluded');
});

test('disjoint shapes: union keeps both, intersection is empty, difference is A', () => {
  const far = parsePath('M20 0 L30 0 L30 10 L20 10 Z');
  const u = union(sqA(), far);
  assert.equal(u.subpaths.length, 2);
  assert.ok(Math.abs(rasterArea(u, -1, -1, 31, 11) - 200) < 0.01);
  const i = intersection(sqA(), far);
  assert.equal(i.subpaths.length, 0);
  const d = difference(sqA(), far);
  assert.ok(Math.abs(rasterArea(d, -1, -1, 31, 11) - 100) < 0.01);
});

test('nested shapes: A − B(inside) leaves a hole', () => {
  const inner = parsePath('M3 3 L7 3 L7 7 L3 7 Z');
  const d = difference(sqA(), inner);
  assert.equal(d.subpaths.length, 2);
  assert.ok(Math.abs(rasterArea(d, -1, -1, 11, 11) - 84) < 0.01);
  assert.ok(containsPoint(d, vec2(1, 1)));
  assert.ok(!containsPoint(d, vec2(5, 5)), 'hole');
  // Union with a contained shape is just A; intersection is the inner shape.
  assert.ok(Math.abs(rasterArea(union(sqA(), inner), -1, -1, 11, 11) - 100) < 0.01);
  assert.ok(Math.abs(rasterArea(intersection(sqA(), inner), -1, -1, 11, 11) - 16) < 0.01);
});

test('identical shapes: A∪A = A, A−A = ∅, A xor A = ∅', () => {
  assert.ok(Math.abs(rasterArea(union(sqA(), sqA()), -1, -1, 11, 11) - 100) < 0.01);
  assert.equal(difference(sqA(), sqA()).subpaths.length, 0);
  assert.equal(xor(sqA(), sqA()).subpaths.length, 0);
});

test('squares sharing a full edge: union is one rectangle without a seam', () => {
  const right = parsePath('M10 0 L20 0 L20 10 L10 10 Z');
  const u = union(sqA(), right);
  assert.equal(u.subpaths.length, 1);
  assert.ok(Math.abs(rasterArea(u, -1, -1, 21, 11) - 200) < 0.01);
  assert.ok(containsPoint(u, vec2(10, 5)), 'former shared edge is interior');
  // The intersection of edge-adjacent regions has no area.
  assert.ok(rasterArea(intersection(sqA(), right), -1, -1, 21, 11) < 0.01);
});

test('squares sharing part of an edge: union has no seam across the shared stretch', () => {
  const right = parsePath('M10 2 L20 2 L20 8 L10 8 Z'); // abuts x=10 for y∈[2,8]
  const u = union(sqA(), right);
  assert.equal(u.subpaths.length, 1);
  assert.ok(Math.abs(rasterArea(u, -1, -1, 21, 11) - 160) < 0.01);
  assert.ok(containsPoint(u, vec2(10, 5)), 'shared stretch is interior');
  assert.ok(!containsPoint(u, vec2(10.5, 1)), 'outside the smaller square');
});

test('squares touching at a corner: union keeps both areas, intersection is empty', () => {
  const diag = parsePath('M10 10 L20 10 L20 20 L10 20 Z'); // touches sqA at (10,10)
  const u = union(sqA(), diag);
  assert.ok(Math.abs(rasterArea(u, -1, -1, 21, 21) - 200) < 0.01);
  assert.ok(containsPoint(u, vec2(5, 5)) && containsPoint(u, vec2(15, 15)));
  assert.ok(!containsPoint(u, vec2(5, 15)) && !containsPoint(u, vec2(15, 5)));
  assert.ok(rasterArea(intersection(sqA(), diag), -1, -1, 21, 21) < 0.01);
});

// Exact-winding area on a sample grid — no flattening involved, unlike the raster
// oracle (whose inscribed-polygon deficits differ between an input's whole arcs and
// the result's arc pieces and so do not cancel in area identities).
function gridArea(pth, x0, y0, x1, y1, n = 200) {
  let count = 0;
  const dx = (x1 - x0) / n;
  const dy = (y1 - y0) / n;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (containsPoint(pth, vec2(x0 + (i + 0.503) * dx, y0 + (j + 0.497) * dy))) count++;
    }
  }
  return count * dx * dy;
}

test('circles: inclusion–exclusion |A∪B| + |A∩B| ≈ |A| + |B| (exact winding)', () => {
  const cA = parsePath('M1 4 A3 3 0 0 0 7 4 A3 3 0 0 0 1 4 Z'); // center (4,4) r=3
  const cB = parsePath('M5 4 A3 3 0 0 0 11 4 A3 3 0 0 0 5 4 Z'); // center (8,4) r=3
  const areaA = gridArea(cA, 0, 0, 12, 8);
  const areaB = gridArea(cB, 0, 0, 12, 8);
  const areaU = gridArea(union(cA, cB), 0, 0, 12, 8);
  const areaI = gridArea(intersection(cA, cB), 0, 0, 12, 8);
  assert.ok(Math.abs(areaA - Math.PI * 9) < 0.05, `|A| ${areaA} ≈ 9π`);
  assert.ok(areaU > areaA - 0.05, 'union at least as big as A');
  assert.ok(areaI > 0.5, 'lens has positive area');
  assert.ok(
    Math.abs(areaU + areaI - (areaA + areaB)) < 0.05,
    `inclusion-exclusion: ${areaU} + ${areaI} vs ${areaA} + ${areaB}`,
  );
  const u = union(cA, cB);
  const i = intersection(cA, cB);
  assert.ok(containsPoint(u, vec2(2, 4)) && containsPoint(u, vec2(10, 4)));
  assert.ok(containsPoint(i, vec2(6, 4)));
  assert.ok(!containsPoint(i, vec2(2, 4)));
  const d = difference(cA, cB);
  assert.ok(containsPoint(d, vec2(2, 4)) && !containsPoint(d, vec2(6, 4)));
});

test('circles: union coverage is pixel-consistent with the inputs', () => {
  const cA = parsePath('M1 4 A3 3 0 0 0 7 4 A3 3 0 0 0 1 4 Z');
  const cB = parsePath('M5 4 A3 3 0 0 0 11 4 A3 3 0 0 0 5 4 Z');
  const opts = {
    width: 96,
    height: 64,
    transform: { a: 8, b: 0, c: 0, d: 8, e: 0, f: 0 },
  };
  const bufA = rasterize(cA, opts);
  const bufB = rasterize(cB, opts);
  const bufU = rasterize(union(cA, cB), opts);
  // Compare only pixels whose full 8-neighborhood agrees — flattening chords of the
  // union's arc pieces differ from the inputs' by up to FLATNESS_RASTER device px,
  // so single boundary pixels legitimately deviate.
  const solid = (buf, k, hi) => {
    const x = k % opts.width;
    const y = (k / opts.width) | 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= opts.width || yy >= opts.height) return false;
        const v = buf.data[yy * opts.width + xx];
        if (hi ? v < 0.999 : v > 0.001) return false;
      }
    }
    return true;
  };
  for (let k = 0; k < bufU.data.length; k++) {
    if (solid(bufA, k, true) || solid(bufB, k, true)) {
      assert.ok(bufU.data[k] >= 0.99, `interior pixel ${k} stays covered`);
    }
    if (solid(bufA, k, false) && solid(bufB, k, false)) {
      assert.ok(bufU.data[k] <= 0.01, `exterior pixel ${k} stays empty`);
    }
  }
});

test('externally tangent circles: union is both discs, intersection has no area', () => {
  const cA = parsePath('M0 5 A5 5 0 0 0 10 5 A5 5 0 0 0 0 5 Z'); // center (5,5) r=5
  const cB = parsePath('M10 5 A5 5 0 0 0 20 5 A5 5 0 0 0 10 5 Z'); // center (15,5) r=5, tangent at (10,5)
  const u = union(cA, cB);
  const areaU = gridArea(u, -1, -1, 21, 11);
  const areaA = gridArea(cA, -1, -1, 21, 11);
  const areaB = gridArea(cB, -1, -1, 21, 11);
  assert.ok(Math.abs(areaU - (areaA + areaB)) < 0.05, `|A∪B| ${areaU} ≈ |A|+|B| ${areaA + areaB}`);
  assert.ok(containsPoint(u, vec2(5, 5)) && containsPoint(u, vec2(15, 5)));
  assert.ok(gridArea(intersection(cA, cB), -1, -1, 21, 11) < 0.05, 'point contact has no area');
});

test('internally tangent circles: difference is the crescent', () => {
  const big = parsePath('M0 5 A5 5 0 0 0 10 5 A5 5 0 0 0 0 5 Z'); // center (5,5) r=5
  const small = parsePath('M4 5 A3 3 0 0 0 10 5 A3 3 0 0 0 4 5 Z'); // center (7,5) r=3, tangent at (10,5)
  const areaBig = gridArea(big, -1, -1, 11, 11);
  const areaSmall = gridArea(small, -1, -1, 11, 11);
  const d = difference(big, small);
  const areaD = gridArea(d, -1, -1, 11, 11);
  assert.ok(
    Math.abs(areaD - (areaBig - areaSmall)) < 0.05,
    `|A−B| ${areaD} ≈ |A|−|B| ${areaBig - areaSmall}`,
  );
  assert.ok(containsPoint(d, vec2(1, 5)), 'crescent body');
  assert.ok(!containsPoint(d, vec2(7, 5)), 'removed disc');
  const areaI = gridArea(intersection(big, small), -1, -1, 11, 11);
  assert.ok(Math.abs(areaI - areaSmall) < 0.05, 'A∩B = the small disc');
});

test('evenodd input: annulus ∩ half yields the half-annulus', () => {
  const annulus = path(
    parsePath('M0 0 L10 0 L10 10 L0 10 Z M3 3 L7 3 L7 7 L3 7 Z').subpaths,
    { fillRule: 'evenodd' },
  );
  const half = parsePath('M0 0 L5 0 L5 10 L0 10 Z');
  const i = intersection(annulus, half);
  assert.ok(Math.abs(rasterArea(i, -1, -1, 11, 11) - 42) < 0.01);
  assert.ok(containsPoint(i, vec2(1, 5)));
  assert.ok(containsPoint(i, vec2(4, 1)));
  assert.ok(!containsPoint(i, vec2(4, 5)), 'inside the annulus hole');
  assert.ok(!containsPoint(i, vec2(6, 5)), 'outside the half');
});

// --- D2: simplify (self-union) ---

test('simplify: a simple path passes through with its region intact', () => {
  const s = simplify(sqA());
  assert.equal(s.fillRule, 'nonzero');
  assert.equal(s.subpaths.length, 1);
  assert.ok(Math.abs(rasterArea(s, -1, -1, 11, 11) - 100) < 0.01);
});

test('simplify: bowtie under nonzero keeps both lobes as separate loops', () => {
  // M0 0 L10 10 L10 0 L0 10 Z crosses itself at (5,5): lobes wind +1 and -1,
  // both filled under nonzero. |each lobe| = 25.
  const bow = parsePath('M0 0 L10 10 L10 0 L0 10 Z');
  const s = simplify(bow);
  assert.equal(s.subpaths.length, 2);
  assert.ok(Math.abs(rasterArea(s, -1, -1, 11, 11) - 50) < 0.01);
  assert.ok(containsPoint(s, vec2(1, 5)) && containsPoint(s, vec2(9, 5)));
  assert.ok(!containsPoint(s, vec2(5, 2)) && !containsPoint(s, vec2(5, 8)));
  // Every output loop winds +1 around its own interior (additive contract).
  assert.ok(containsPoint(s, vec2(1, 5), 'evenodd'), 'output reads the same under evenodd');
});

test('simplify: overlapping subpaths (nonzero) fuse into the union outline', () => {
  const two = parsePath('M0 0 L10 0 L10 10 L0 10 Z M5 5 L15 5 L15 15 L5 15 Z');
  const s = simplify(two);
  assert.equal(s.subpaths.length, 1);
  assert.ok(Math.abs(rasterArea(s, -1, -1, 16, 16) - 175) < 0.01);
  assert.ok(containsPoint(s, vec2(7, 7)));
});

test('simplify: overlapping subpaths (evenodd) leave the overlap as a hole', () => {
  const two = path(
    parsePath('M0 0 L10 0 L10 10 L0 10 Z M5 5 L15 5 L15 15 L5 15 Z').subpaths,
    { fillRule: 'evenodd' },
  );
  const s = simplify(two);
  assert.equal(s.fillRule, 'nonzero');
  assert.ok(Math.abs(rasterArea(s, -1, -1, 16, 16) - 150) < 0.01);
  assert.ok(!containsPoint(s, vec2(7, 7)), 'overlap is a hole');
  assert.ok(containsPoint(s, vec2(2, 2)) && containsPoint(s, vec2(12, 12)));
});

test('simplify: doubled (coincident) loops dedupe under nonzero, vanish under evenodd', () => {
  const doubledD = 'M0 0 L10 0 L10 10 L0 10 Z M0 0 L10 0 L10 10 L0 10 Z';
  const nz = simplify(parsePath(doubledD));
  assert.equal(nz.subpaths.length, 1);
  assert.ok(Math.abs(rasterArea(nz, -1, -1, 11, 11) - 100) < 0.01);
  const eo = simplify(path(parsePath(doubledD).subpaths, { fillRule: 'evenodd' }));
  assert.equal(eo.subpaths.length, 0, 'evenodd double cover cancels to nothing');
});

test('simplify: loop cubic keeps the filled region on both sides of the double point', () => {
  const p = parsePath('M0 0 C3 3 -2 3 1 0 Z');
  const before = gridArea(p, -1, -1, 3, 3);
  const s = simplify(p);
  assert.ok(before > 0.1, `input area ${before}`);
  assert.ok(Math.abs(gridArea(s, -1, -1, 3, 3) - before) < 0.02, 'region preserved');
});

test('simplify: idempotent on its own output', () => {
  const bow = parsePath('M0 0 L10 10 L10 0 L0 10 Z');
  const once = simplify(bow);
  const twice = simplify(once);
  assert.equal(twice.subpaths.length, once.subpaths.length);
  assert.ok(Math.abs(rasterArea(twice, -1, -1, 11, 11) - rasterArea(once, -1, -1, 11, 11)) < 0.01);
});

// --- D3: booleanPath auto-simplifies self-intersecting inputs ---

test('boolean ops accept a self-intersecting operand (bowtie ∪ square)', () => {
  // Bowtie lobes are the triangles (0,0)(5,5)(0,10) and (10,0)(5,5)(10,10), 25 each;
  // the square [4,6]² (area 4) overlaps each lobe by 1 ⇒ |bowtie ∪ square| = 52.
  const bow = parsePath('M0 0 L10 10 L10 0 L0 10 Z');
  const sq = parsePath('M4 4 L6 4 L6 6 L4 6 Z');
  const u = union(bow, sq);
  assert.ok(Math.abs(rasterArea(u, -1, -1, 11, 11) - 52) < 0.01);
  assert.ok(containsPoint(u, vec2(5, 5)), 'waist filled by the square');
  assert.ok(containsPoint(u, vec2(1, 5)) && containsPoint(u, vec2(9, 5)));
  assert.ok(!containsPoint(u, vec2(5, 2)) && !containsPoint(u, vec2(5, 8)));
  // Intersection: the two 1-unit slivers of the square inside the lobes.
  assert.ok(Math.abs(rasterArea(intersection(bow, sq), -1, -1, 11, 11) - 2) < 0.01);
});

test('boolean ops read a self-overlapping evenodd operand correctly', () => {
  const two = path(
    parsePath('M0 0 L10 0 L10 10 L0 10 Z M5 5 L15 5 L15 15 L5 15 Z').subpaths,
    { fillRule: 'evenodd' }, // overlap [5,10]² is a hole
  );
  const cover = parsePath('M-1 -1 L16 -1 L16 16 L-1 16 Z');
  const i = intersection(two, cover);
  assert.ok(Math.abs(rasterArea(i, -2, -2, 17, 17) - 150) < 0.01);
  assert.ok(!containsPoint(i, vec2(7, 7)), 'evenodd hole survives the round trip');
  assert.ok(containsPoint(i, vec2(2, 2)) && containsPoint(i, vec2(12, 12)));
});

// --- D4 acceptance: simplify cleans raw stroke outlines (plan mossy-puzzling-cookie) ---

test('simplify(stroke(elbow)): removes the inner-corner overlap, preserves coverage', () => {
  const elbow = parsePath('M0 0 L10 0 L10 10');
  const raw = stroke(elbow, { width: 2, join: 'round' });
  assert.equal(pathSelfIntersects(raw), true, 'raw outline overlaps itself at the inner corner');
  const s = simplify(raw);
  assert.equal(pathSelfIntersects(s), false, 'simplified outline is self-intersection free');
  const before = rasterArea(raw, -3, -3, 14, 14);
  const after = rasterArea(s, -3, -3, 14, 14);
  assert.ok(Math.abs(after - before) < 0.05, `coverage preserved: ${after} vs ${before}`);
  assert.ok(containsPoint(s, vec2(10.6, -0.6)), 'round outer join');
  assert.ok(containsPoint(s, vec2(8.5, 0.5)), 'inner corner region');
  assert.ok(!containsPoint(s, vec2(8.5, 2.5)), 'off the stroke');
});

test('simplify(stroke(closed square)): annulus region intact, corners cleaned', () => {
  const sq = parsePath('M0 0 L10 0 L10 10 L0 10 Z');
  const raw = stroke(sq, { width: 2, join: 'miter' });
  const s = simplify(raw);
  assert.equal(pathSelfIntersects(s), false);
  // Stroke of the square boundary: [−1,11]² minus [1,9]² = 144 − 64 = 80.
  assert.ok(Math.abs(rasterArea(s, -3, -3, 14, 14) - 80) < 0.05);
  assert.ok(containsPoint(s, vec2(0, 0)) && containsPoint(s, vec2(10.5, 10.5)));
  assert.ok(!containsPoint(s, vec2(5, 5)), 'annulus hole');
});
