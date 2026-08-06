import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseDeclarations,
  parseSelector,
  specificity,
  matches,
  parseStylesheet,
  declaredStyle,
  computedStyle,
  INHERITED,
} from '../../src/svg/css.js';
import { parseSVG, childElements } from '../../src/svg/dom.js';

const SVG = (body) => parseSVG(`<svg xmlns="http://www.w3.org/2000/svg">${body}</svg>`);

// Find an element by id, returning it with its root-first ancestor chain.
function locate(root, id) {
  const walk = (el, chain) => {
    if (el.getAttribute('id') === id) return { el, ancestors: chain };
    for (const kid of childElements(el)) {
      const hit = walk(kid, [...chain, el]);
      if (hit) return hit;
    }
    return null;
  };
  return walk(root, []);
}

// --- declarations -------------------------------------------------------------------------

test('parseDeclarations handles values, !important, and malformed entries', () => {
  assert.deepEqual(parseDeclarations('fill: red; stroke-width:2'), [
    { prop: 'fill', value: 'red', important: false },
    { prop: 'stroke-width', value: '2', important: false },
  ]);
  assert.deepEqual(parseDeclarations('fill: blue !important'), [
    { prop: 'fill', value: 'blue', important: true },
  ]);
  assert.deepEqual(parseDeclarations('FILL: Red'), [
    { prop: 'fill', value: 'Red', important: false },
  ], 'property names fold, values do not');
  // CSS error handling: a declaration with no colon is dropped, the rest survive.
  assert.deepEqual(parseDeclarations('garbage; fill: red;;'), [
    { prop: 'fill', value: 'red', important: false },
  ]);
  assert.deepEqual(parseDeclarations(''), []);
});

// --- selectors ----------------------------------------------------------------------------

test('specificity counts ids, classes/attrs, and types', () => {
  assert.deepEqual(specificity(parseSelector('*')), [0, 0, 0]);
  assert.deepEqual(specificity(parseSelector('rect')), [0, 0, 1]);
  assert.deepEqual(specificity(parseSelector('.a')), [0, 1, 0]);
  assert.deepEqual(specificity(parseSelector('#a')), [1, 0, 0]);
  assert.deepEqual(specificity(parseSelector('g rect.a')), [0, 1, 2]);
  assert.deepEqual(specificity(parseSelector('#a > g.b[data-x=1]')), [1, 2, 1]);
});

test('unsupported selector syntax is refused, not silently ignored', () => {
  assert.throws(() => parseSelector('rect:hover'), SyntaxError);
  assert.throws(() => parseSelector('rect::before'), SyntaxError);
  assert.throws(() => parseSelector('rect + circle'), SyntaxError);
  assert.throws(() => parseSelector('rect ~ circle'), SyntaxError);
  assert.throws(() => parseSelector(''), SyntaxError);
});

test('type, class, id, universal and attribute selectors match', () => {
  const root = SVG('<rect id="r" class="a b" data-kind="box"/>');
  const { el, ancestors } = locate(root, 'r');
  const hit = (s) => matches(el, parseSelector(s), ancestors);
  assert.ok(hit('rect'));
  assert.ok(hit('*'));
  assert.ok(hit('.a'));
  assert.ok(hit('.a.b'));
  assert.ok(hit('#r'));
  assert.ok(hit('rect#r.a'));
  assert.ok(hit('[data-kind]'));
  assert.ok(hit('[data-kind=box]'));
  assert.ok(hit('[data-kind^=bo]'));
  assert.ok(hit('[data-kind$=ox]'));
  assert.ok(hit('[data-kind*=o]'));
  assert.ok(!hit('circle'));
  assert.ok(!hit('.c'));
  assert.ok(!hit('#other'));
  assert.ok(!hit('[data-kind=circle]'));
});

test('descendant and child combinators differ', () => {
  const root = SVG('<g id="outer"><g id="mid"><rect id="r"/></g></g>');
  const { el, ancestors } = locate(root, 'r');
  const hit = (s) => matches(el, parseSelector(s), ancestors);
  assert.ok(hit('g rect'), 'descendant');
  assert.ok(hit('#outer rect'), 'distant descendant');
  assert.ok(hit('#mid > rect'), 'direct child');
  assert.ok(!hit('#outer > rect'), 'not a direct child of the outer g');
  assert.ok(hit('#outer #mid > rect'), 'mixed combinators');
  assert.ok(!hit('rect rect'));
});

// --- stylesheets ---------------------------------------------------------------------------

test('parseStylesheet expands selector groups and records document order', () => {
  const rules = parseStylesheet('rect, circle { fill: red } .a { fill: blue }');
  assert.equal(rules.length, 3);
  assert.deepEqual(
    rules.map((r) => r.order),
    [0, 1, 2],
  );
  assert.equal(rules[2].declarations[0].value, 'blue');
});

test('comments are stripped and empty rules dropped', () => {
  const rules = parseStylesheet('/* c */ rect { fill: red } circle { }');
  assert.equal(rules.length, 1);
});

test('at-rules are refused rather than dropped', () => {
  // Silently ignoring a @media block would produce plausible, wrong geometry.
  assert.throws(() => parseStylesheet('@media print { rect { fill: red } }'), SyntaxError);
  assert.throws(() => parseStylesheet('@import url(x.css);'), SyntaxError);
});

// --- the cascade ----------------------------------------------------------------------------

test('a rule beats a presentation attribute', () => {
  const root = SVG('<rect id="r" fill="green"/>');
  const { el, ancestors } = locate(root, 'r');
  const rules = parseStylesheet('rect { fill: red }');
  assert.equal(declaredStyle(el, ancestors, rules).fill, 'red');
  // …and with no rule, the attribute stands
  assert.equal(declaredStyle(el, ancestors, []).fill, 'green');
});

test('inline style beats any rule, however specific', () => {
  const root = SVG('<rect id="r" style="fill: blue"/>');
  const { el, ancestors } = locate(root, 'r');
  const rules = parseStylesheet('#r { fill: red }');
  assert.equal(declaredStyle(el, ancestors, rules).fill, 'blue');
});

test('!important inverts the order, including over inline style', () => {
  const root = SVG('<rect id="r" style="fill: blue"/>');
  const { el, ancestors } = locate(root, 'r');
  const rules = parseStylesheet('rect { fill: red !important }');
  assert.equal(declaredStyle(el, ancestors, rules).fill, 'red');
});

test('specificity then document order decides between rules', () => {
  const root = SVG('<rect id="r" class="a"/>');
  const { el, ancestors } = locate(root, 'r');
  assert.equal(
    declaredStyle(el, ancestors, parseStylesheet('rect { fill: red } .a { fill: blue }')).fill,
    'blue',
    'class beats type',
  );
  assert.equal(
    declaredStyle(el, ancestors, parseStylesheet('.a { fill: blue } #r { fill: green }')).fill,
    'green',
    'id beats class',
  );
  assert.equal(
    declaredStyle(el, ancestors, parseStylesheet('rect { fill: red } rect { fill: teal }')).fill,
    'teal',
    'equal specificity — later wins',
  );
  assert.equal(
    declaredStyle(el, ancestors, parseStylesheet('#r { fill: green } rect { fill: teal }')).fill,
    'green',
    'later does NOT win over higher specificity',
  );
});

test('geometry attributes never enter the cascade', () => {
  const root = SVG('<rect id="r" x="5" width="10" d="M0 0"/>');
  const { el, ancestors } = locate(root, 'r');
  const style = declaredStyle(el, ancestors, []);
  for (const k of ['x', 'width', 'd']) {
    assert.equal(k in style, false, `${k} is element data, not styling`);
  }
});

// --- inheritance ----------------------------------------------------------------------------

test('inherited properties flow down; non-inherited ones do not', () => {
  assert.ok(INHERITED.has('fill'));
  assert.ok(INHERITED.has('stroke-width'));
  assert.ok(!INHERITED.has('opacity'), 'opacity composites per element');
  assert.ok(!INHERITED.has('transform'));
  assert.ok(!INHERITED.has('clip-path'));

  const root = SVG('<g id="g" fill="red" opacity="0.5"><rect id="r"/></g>');
  const g = locate(root, 'g');
  const r = locate(root, 'r');
  const gStyle = computedStyle(g.el, g.ancestors, [], {});
  assert.equal(gStyle.fill, 'red');
  assert.equal(gStyle.opacity, '0.5');

  const rStyle = computedStyle(r.el, r.ancestors, [], gStyle);
  assert.equal(rStyle.fill, 'red', 'fill inherits');
  assert.equal('opacity' in rStyle, false, 'opacity does not');
});

test('a child overrides an inherited value', () => {
  const root = SVG('<g id="g" fill="red"><rect id="r" fill="blue"/></g>');
  const g = locate(root, 'g');
  const r = locate(root, 'r');
  const gStyle = computedStyle(g.el, g.ancestors, [], {});
  assert.equal(computedStyle(r.el, r.ancestors, [], gStyle).fill, 'blue');
});

test('explicit `inherit` pulls the parent value through a rule that would override', () => {
  const root = SVG('<g id="g" fill="red"><rect id="r" style="fill: inherit"/></g>');
  const g = locate(root, 'g');
  const r = locate(root, 'r');
  const gStyle = computedStyle(g.el, g.ancestors, [], {});
  const rules = parseStylesheet('rect { fill: black }');
  assert.equal(computedStyle(r.el, r.ancestors, rules, gStyle).fill, 'red');
});

test('end-to-end: class-based styling through nested groups', () => {
  // The shape a design-tool export actually takes.
  const root = SVG(
    '<style>.frame { fill: none; stroke: #333; stroke-width: 2 } ' +
      'g.dark .frame { stroke: #eee }</style>' +
      '<g id="light"><rect id="a" class="frame"/></g>' +
      '<g id="dark" class="dark"><rect id="b" class="frame" stroke-width="4"/></g>',
  );
  const rules = parseStylesheet(childElements(root)[0].textContent);
  const a = locate(root, 'a');
  const b = locate(root, 'b');
  const sa = computedStyle(a.el, a.ancestors, rules, {});
  const sb = computedStyle(b.el, b.ancestors, rules, {});
  assert.equal(sa.stroke, '#333');
  assert.equal(sb.stroke, '#eee', 'the descendant rule wins inside .dark');
  assert.equal(sa['stroke-width'], '2');
  assert.equal(sb['stroke-width'], '2', 'a rule still beats the presentation attribute');
  assert.equal(sa.fill, 'none');
});
