import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSVG } from '../../src/svg/dom.js';
import { resolveTree, collectStylesheets } from '../../src/svg/tree.js';
import { applyPoint, classify } from '../../src/core/affine.js';
import { vec2 } from '../../src/core/vec2.js';

const doc = (body, attrs = 'viewBox="0 0 100 100"') =>
  parseSVG(`<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${body}</svg>`);

const keys = (t) => t.instances.map((i) => i.key);
const byKey = (t, k) => t.instances.find((i) => i.key.endsWith(k));
const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;
const at = (inst, x, y) => applyPoint(inst.transform, vec2(x, y));

// --- basic traversal ----------------------------------------------------------------------

test('shapes are collected; containers are walked', () => {
  const t = resolveTree(doc('<rect id="a"/><g id="g"><circle id="b"/></g>'));
  assert.equal(t.instances.length, 2);
  assert.deepEqual(
    t.instances.map((i) => i.tag),
    ['rect', 'circle'],
  );
});

test('non-rendered elements and their subtrees are skipped', () => {
  const t = resolveTree(
    doc(
      '<defs><rect id="hidden"/></defs><symbol id="s"><circle id="alsohidden"/></symbol>' +
        '<title>t</title><rect id="shown"/>',
    ),
  );
  assert.equal(t.instances.length, 1);
  assert.ok(byKey(t, 'rect#shown'));
});

test('display:none removes an element and its subtree', () => {
  const t = resolveTree(doc('<g style="display:none"><rect id="a"/></g><rect id="b"/>'));
  assert.equal(t.instances.length, 1);
  assert.ok(byKey(t, 'rect#b'));
});

// --- transforms ---------------------------------------------------------------------------

test('nested group transforms compose down the tree', () => {
  const t = resolveTree(
    doc('<g transform="translate(10 0)"><g transform="scale(2)"><rect id="r"/></g></g>'),
  );
  const r = byKey(t, 'rect#r');
  // translate then scale: (1,1) → (2,2) → (12,2)
  const p = at(r, 1, 1);
  assert.ok(close(p.x, 12) && close(p.y, 2));
});

test('the root viewBox maps into the requested viewport', () => {
  const t = resolveTree(doc('<rect id="r"/>', 'viewBox="0 0 10 10"'), { width: 100, height: 100 });
  const p = at(byKey(t, 'rect#r'), 10, 10);
  assert.ok(close(p.x, 100) && close(p.y, 100));
});

test('with no explicit size the root transform is the identity', () => {
  // "viewBox coordinates" is the natural default for a geometry library.
  const t = resolveTree(doc('<rect id="r"/>', 'viewBox="0 0 40 20"'));
  const p = at(byKey(t, 'rect#r'), 7, 3);
  assert.ok(close(p.x, 7) && close(p.y, 3));
});

test('a nested <svg> establishes its own viewport', () => {
  const t = resolveTree(
    doc('<svg id="inner" x="10" y="20" width="50" height="50" viewBox="0 0 10 10"><rect id="r"/></svg>'),
  );
  const r = byKey(t, 'rect#r');
  assert.ok(close(at(r, 0, 0).x, 10) && close(at(r, 0, 0).y, 20));
  assert.ok(close(at(r, 10, 10).x, 60) && close(at(r, 10, 10).y, 70));
  assert.deepEqual(r.viewport, { width: 10, height: 10 }, 'percentages now resolve against it');
});

// --- instancing: the one-to-many case -----------------------------------------------------

test('one element used twice yields two instances with different transforms', () => {
  const t = resolveTree(
    doc(
      '<defs><rect id="r"/></defs>' +
        '<use id="u1" href="#r" x="10" y="0"/>' +
        '<use id="u2" href="#r" x="50" y="30"/>',
    ),
  );
  assert.equal(t.instances.length, 2, 'one node per instance, not per element');
  const [a, b] = t.instances;
  assert.equal(a.element, b.element, 'the same source element');
  assert.notDeepEqual(a.transform, b.transform);
  assert.ok(close(at(a, 0, 0).x, 10) && close(at(a, 0, 0).y, 0));
  assert.ok(close(at(b, 0, 0).x, 50) && close(at(b, 0, 0).y, 30));
  assert.notEqual(a.key, b.key, 'keys distinguish the instances');
});

test('use keys record the reference chain', () => {
  const t = resolveTree(doc('<defs><rect id="r"/></defs><use id="u" href="#r"/>'));
  assert.match(keys(t)[0], /use#u\/rect#r/);
});

test('use of a symbol applies the symbol viewBox to the use width/height', () => {
  const t = resolveTree(
    doc(
      '<symbol id="s" viewBox="0 0 10 10"><rect id="r"/></symbol>' +
        '<use id="u" href="#s" x="5" y="5" width="20" height="20"/>',
    ),
  );
  const r = byKey(t, 'rect#r');
  // symbol units 0..10 map onto a 20×20 box placed at (5,5): scale 2, offset 5.
  assert.ok(close(at(r, 0, 0).x, 5) && close(at(r, 0, 0).y, 5));
  assert.ok(close(at(r, 10, 10).x, 25) && close(at(r, 10, 10).y, 25));
  assert.equal(classify(r.transform).kind, 'similarity');
});

test('use of a plain element carries only the implicit translate', () => {
  const t = resolveTree(
    doc('<defs><rect id="r"/></defs><use id="u" href="#r" x="3" y="4" width="99" height="99"/>'),
  );
  // width/height are ignored unless the target is a symbol or svg
  const p = at(byKey(t, 'rect#r'), 1, 1);
  assert.ok(close(p.x, 4) && close(p.y, 5));
});

test('xlink:href is followed too', () => {
  const root = parseSVG(
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ' +
      'viewBox="0 0 100 100"><defs><rect id="r"/></defs><use xlink:href="#r" x="7"/></svg>',
  );
  const t = resolveTree(root);
  assert.equal(t.instances.length, 1);
  assert.ok(close(at(t.instances[0], 0, 0).x, 7));
});

test('a dangling reference draws nothing rather than throwing', () => {
  const t = resolveTree(doc('<use href="#nope"/><rect id="r"/>'));
  assert.equal(t.instances.length, 1);
});

test('a use cycle is refused with the chain that caused it', () => {
  const t = () =>
    resolveTree(
      doc('<g id="a"><use id="u" href="#a"/></g>'),
    );
  assert.throws(t, RangeError);
  assert.throws(t, /reference cycle/);
});

test('an indirect use cycle is caught too', () => {
  assert.throws(
    () =>
      resolveTree(
        doc('<g id="a"><use href="#b"/></g><defs><g id="b"><use href="#a"/></g></defs>'),
      ),
    RangeError,
  );
});

test('nested use chains compose their transforms', () => {
  const t = resolveTree(
    doc(
      '<defs><rect id="r"/><g id="wrap" transform="scale(2)"><use href="#r" x="1"/></g></defs>' +
        '<use id="outer" href="#wrap" x="10"/>',
    ),
  );
  assert.equal(t.instances.length, 1);
  // outer translate(10) → wrap scale(2) → inner translate(1) → point (0,0)
  const p = at(t.instances[0], 0, 0);
  assert.ok(close(p.x, 12) && close(p.y, 0), `got ${JSON.stringify(p)}`);
});

// --- style through instancing ---------------------------------------------------------------

test('styles are computed per instance and inherit through use', () => {
  const t = resolveTree(
    doc(
      '<style>.a { fill: red }</style>' +
        '<defs><rect id="r"/></defs>' +
        '<use href="#r" class="a"/>' +
        '<g fill="blue"><use href="#r"/></g>',
    ),
  );
  assert.equal(t.instances.length, 2);
  assert.equal(t.instances[0].style.fill, 'red');
  assert.equal(t.instances[1].style.fill, 'blue', 'the same element, a different style');
});

test('collectStylesheets numbers rules globally across style blocks', () => {
  const root = doc('<style>rect{fill:red}</style><g><style>rect{fill:blue}</style></g>');
  const rules = collectStylesheets(root);
  assert.equal(rules.length, 2);
  assert.deepEqual(
    rules.map((r) => r.order),
    [0, 1],
  );
});
