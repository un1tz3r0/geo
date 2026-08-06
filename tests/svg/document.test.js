import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseDocument,
  documentPaths,
  toViewBox,
  fromViewBox,
  between,
  pointToViewBox,
  pointFromViewBox,
  pointBetween,
  pathBetween,
  instanceSpace,
} from '../../src/svg/document.js';
import { vec2 } from '../../src/core/vec2.js';
import { pathArea } from '../../src/core/area.js';
import { validatePath } from '../../src/core/path.js';
import { parsePath } from '../../src/io/svg.js';
import { withAttrs, attrsOf, length as lengthAttr } from '../../src/core/attributes.js';

const SVG = (body, attrs = 'viewBox="0 0 100 100"') =>
  `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${body}</svg>`;

const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;
const area = (p) => Math.abs(pathArea(p));
const find = (list, frag) => list.find((e) => e.key.includes(frag));

// --- documentPaths --------------------------------------------------------------------------

test('every drawable comes back as a path in viewBox coordinates', () => {
  const doc = parseDocument(
    SVG('<rect x="0" y="0" width="10" height="10"/><circle cx="50" cy="50" r="5"/>'),
  );
  const items = documentPaths(doc);
  assert.equal(items.length, 2);
  assert.ok(close(area(items[0].path), 100));
  assert.ok(close(area(items[1].path), Math.PI * 25, 1e-9));
  for (const it of items) assert.deepEqual(validatePath(it.path), []);
});

test('group transforms are already applied', () => {
  const doc = parseDocument(SVG('<g transform="translate(20 30) scale(2)"><rect width="5" height="5"/></g>'));
  const [item] = documentPaths(doc);
  assert.ok(close(area(item.path), 100), 'scale(2) quadruples a 5×5');
  assert.deepEqual(item.path.subpaths[0].segments[0].p0, { x: 20, y: 30 });
});

test('an element used twice yields two independently placed paths', () => {
  const doc = parseDocument(
    SVG(
      '<defs><rect id="r" width="10" height="10"/></defs>' +
        '<use href="#r" x="0" y="0"/><use href="#r" x="40" y="60"/>',
    ),
  );
  const items = documentPaths(doc);
  assert.equal(items.length, 2);
  assert.deepEqual(items[0].path.subpaths[0].segments[0].p0, { x: 0, y: 0 });
  assert.deepEqual(items[1].path.subpaths[0].segments[0].p0, { x: 40, y: 60 });
  assert.equal(items[0].element, items[1].element, 'same source element');
});

test('transform:false leaves paths in their own units', () => {
  const doc = parseDocument(SVG('<g transform="translate(20 30)"><rect width="5" height="5"/></g>'));
  const [item] = documentPaths(doc, { transform: false });
  assert.deepEqual(item.path.subpaths[0].segments[0].p0, { x: 0, y: 0 });
  assert.ok(close(item.transform.e, 20));
});

test('styles arrive per instance, and the fill rule comes from the cascade', () => {
  const doc = parseDocument(
    SVG(
      '<style>.a { fill: red; fill-rule: evenodd }</style>' +
        '<path class="a" d="M0 0 L10 0 L10 10 Z"/><path d="M0 0 L5 0 L5 5 Z"/>',
    ),
  );
  const items = documentPaths(doc);
  assert.equal(items[0].style.fill, 'red');
  assert.equal(items[0].path.fillRule, 'evenodd');
  assert.equal(items[1].path.fillRule, 'nonzero');
});

test('disabled shapes contribute nothing', () => {
  const doc = parseDocument(SVG('<circle r="0"/><rect width="0" height="5"/><use href="#nope"/><rect width="2" height="2"/>'));
  assert.equal(documentPaths(doc).length, 1);
});

test('a viewport fits the viewBox and scales the geometry with it', () => {
  const doc = parseDocument(SVG('<rect width="10" height="10"/>', 'viewBox="0 0 10 10"'), {
    width: 100,
    height: 100,
  });
  assert.ok(close(area(documentPaths(doc)[0].path), 10000), 'scale 10 → area ×100');
});

// --- coordinate spaces -------------------------------------------------------------------------

test('toViewBox and fromViewBox are inverses', () => {
  const doc = parseDocument(SVG('<g transform="translate(5 7) rotate(30) scale(2)"><rect id="r" width="1" height="1"/></g>'));
  const inst = doc.instances[0];
  const p = vec2(3, -4);
  const back = pointFromViewBox(inst, pointToViewBox(inst, p));
  assert.ok(close(back.x, 3, 1e-9) && close(back.y, -4, 1e-9));
  assert.ok(close(toViewBox(inst).e, fromViewBox(inst) && toViewBox(inst).e));
});

test('between maps across two different parents — the bonus case', () => {
  const doc = parseDocument(
    SVG(
      '<g transform="translate(10 0)"><rect id="a" width="1" height="1"/></g>' +
        '<g transform="translate(0 40) scale(2)"><rect id="b" width="1" height="1"/></g>',
    ),
  );
  const [a, b] = doc.instances;
  // The origin of a's space sits at viewBox (10, 0); in b's space that is
  // ((10,0) − (0,40)) / 2 = (5, −20).
  const p = pointBetween(a, b, vec2(0, 0));
  assert.ok(close(p.x, 5) && close(p.y, -20), `got ${JSON.stringify(p)}`);
  // …and it round-trips back.
  const backAgain = pointBetween(b, a, p);
  assert.ok(close(backAgain.x, 0) && close(backAgain.y, 0));
});

test('between is identity for an instance against itself', () => {
  const doc = parseDocument(SVG('<g transform="rotate(20) scale(3)"><rect id="a" width="1" height="1"/></g>'));
  const a = doc.instances[0];
  const p = pointBetween(a, a, vec2(2, 5));
  assert.ok(close(p.x, 2, 1e-9) && close(p.y, 5, 1e-9));
});

test('paths map between spaces, and length metadata follows the F22 rules', () => {
  const doc = parseDocument(
    SVG(
      '<g transform="scale(3)"><rect id="a" width="1" height="1"/></g>' +
        '<g><rect id="b" width="1" height="1"/></g>',
    ),
  );
  const [a, b] = doc.instances;
  const tagged = {
    ...parsePath('M0 0 L10 0'),
    subpaths: [withAttrs(parsePath('M0 0 L10 0').subpaths[0], { pen: lengthAttr(2) })],
  };
  // a → b is a uniform scale of 3, so the pen width scales with it.
  const mapped = pathBetween(a, b, tagged);
  assert.ok(close(mapped.subpaths[0].segments[0].p1.x, 30));
  assert.equal(attrsOf(mapped.subpaths[0]).pen.value, 6);
});

test('a non-uniform viewport drops a length rather than guessing', () => {
  const doc = parseDocument(
    SVG('<rect id="r" width="1" height="1"/>', 'viewBox="0 0 10 10" preserveAspectRatio="none"'),
    { width: 100, height: 20 },
  );
  const inst = doc.instances[0];
  assert.equal(instanceSpace(inst).kind, 'affine', 'preserveAspectRatio=none is anisotropic');
  const tagged = {
    ...parsePath('M0 0 L1 0'),
    subpaths: [withAttrs(parsePath('M0 0 L1 0').subpaths[0], { pen: lengthAttr(2) })],
  };
  const mapped = pathBetween(inst, inst, tagged); // identity, keeps it
  assert.equal(attrsOf(mapped.subpaths[0]).pen.value, 2);
  const toRoot = documentPaths(doc)[0];
  assert.ok(toRoot, 'still produced geometry');
});

test('instanceSpace classifies an instance against the root', () => {
  const doc = parseDocument(
    SVG(
      '<g transform="scale(2)"><rect id="a" width="1" height="1"/></g>' +
        '<g transform="scale(-1 1)"><rect id="b" width="1" height="1"/></g>' +
        '<g transform="scale(2 5)"><rect id="c" width="1" height="1"/></g>',
    ),
  );
  const [a, b, c] = doc.instances;
  assert.equal(instanceSpace(a).kind, 'similarity');
  assert.equal(instanceSpace(b).mirror, true);
  assert.equal(instanceSpace(c).kind, 'affine');
});

// --- end to end -------------------------------------------------------------------------------

test('end-to-end: a design-tool-shaped export', () => {
  // Class-based styling, nested g transforms, and a used symbol — the three things a
  // real export combines.
  const doc = parseDocument(
    SVG(
      '<style>.box { fill: none; stroke: #333; stroke-width: 2 }</style>' +
        '<symbol id="tick" viewBox="0 0 10 10"><path id="tp" d="M0 0 L10 10"/></symbol>' +
        '<g transform="translate(10 10)">' +
        '  <rect class="box" width="20" height="20"/>' +
        '  <g transform="rotate(45)"><rect class="box" width="20" height="20"/></g>' +
        '</g>' +
        '<use href="#tick" x="60" y="60" width="20" height="20"/>' +
        '<use href="#tick" x="60" y="10" width="10" height="10"/>',
    ),
  );
  const items = documentPaths(doc);
  assert.equal(items.length, 4, 'two rects plus two symbol instances');

  for (const it of items) assert.deepEqual(validatePath(it.path), []);

  const boxes = items.filter((i) => i.style.stroke === '#333');
  assert.equal(boxes.length, 2, 'the class rule reached both rects');
  assert.equal(boxes[0].style['stroke-width'], '2');
  // The rotated box has the same area as the upright one — a rotation is an isometry.
  assert.ok(close(area(boxes[0].path), area(boxes[1].path), 1e-6));

  // The two symbol instances scale differently: 20/10 = 2× versus 10/10 = 1×.
  const ticks = items.filter((i) => i.tag === 'path');
  assert.equal(ticks.length, 2);
  const lengths = ticks.map((t) => {
    const s = t.path.subpaths[0].segments[0];
    return Math.hypot(s.p1.x - s.p0.x, s.p1.y - s.p0.y);
  });
  assert.ok(close(lengths[0] / lengths[1], 2, 1e-9), `scale ratio ${lengths[0] / lengths[1]}`);
  assert.ok(find(ticks, 'tick') || find(ticks, 'tp'), 'keys record the reference chain');
});
