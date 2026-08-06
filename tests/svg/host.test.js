import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as dom from '../../src/svg/dom.js';

const SVG = (body, attrs = 'xmlns="http://www.w3.org/2000/svg"') => `<svg ${attrs}>${body}</svg>`;

test('parseSVG returns the root element', () => {
  const root = dom.parseSVG(SVG('<rect/>', 'xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 4"'));
  assert.equal(dom.localName(root), 'svg');
  assert.ok(dom.isSVGElement(root));
  assert.equal(dom.attributes(root).viewBox, '0 0 8 4');
});

test('malformed XML throws rather than yielding a broken tree', () => {
  assert.throws(() => dom.parseSVG('<svg><g></svg>'), SyntaxError);
  assert.throws(() => dom.parseSVG(''), SyntaxError);
});

test('a non-svg root is refused', () => {
  assert.throws(() => dom.parseSVG('<html xmlns="http://www.w3.org/1999/xhtml"/>'), SyntaxError);
});

test('SVG is case-sensitive — camel-cased tag names survive', () => {
  const root = dom.parseSVG(SVG('<linearGradient id="g"/>'));
  assert.equal(dom.localName(dom.childElements(root)[0]), 'linearGradient');
});

test('childElements skips text and comments', () => {
  const root = dom.parseSVG(SVG('\n  <!-- c -->\n  <rect/>\n  text\n  <circle/>\n'));
  assert.deepEqual(dom.childElements(root).map(dom.localName), ['rect', 'circle']);
});

test('foreign-namespace content is identifiable', () => {
  const root = dom.parseSVG(
    SVG('<foreignObject><b xmlns="http://www.w3.org/1999/xhtml"/></foreignObject>'),
  );
  const fo = dom.childElements(root)[0];
  assert.ok(dom.isSVGElement(fo));
  assert.ok(!dom.isSVGElement(dom.childElements(fo)[0]));
});

test('href falls back to xlink:href', () => {
  const root = dom.parseSVG(
    SVG(
      '<use href="#a"/><use xlink:href="#b"/>',
      'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"',
    ),
  );
  const [a, b] = dom.childElements(root);
  assert.equal(dom.hrefOf(a), '#a');
  assert.equal(dom.hrefOf(b), '#b');
});

test('references resolve in-document, in both bare and url() form', () => {
  const root = dom.parseSVG(SVG('<rect id="r"/>'));
  assert.equal(dom.localName(dom.resolveRef(root, '#r')), 'rect');
  assert.equal(dom.localName(dom.resolveRef(root, 'url(#r)')), 'rect');
  assert.equal(dom.resolveRef(root, '#missing'), null);
  assert.equal(dom.resolveRef(root, 'other.svg#r'), null, 'external refs are never fetched');
  assert.equal(dom.resolveRef(root, null), null);
});

test('textContent reads style/title bodies', () => {
  const root = dom.parseSVG(SVG('<style>.a { fill: red }</style>'));
  assert.equal(dom.textContent(dom.childElements(root)[0]), '.a { fill: red }');
});
