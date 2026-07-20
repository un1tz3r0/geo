// examples/common/handles.js — a path-derived, editable handle model (pure, DOM-free).
//
// The demos treat a Path object as the source of truth and derive draggable handles from
// its segments, so a freshly parsed `d`-string edits cleanly. Handles come in two kinds:
//   'anchor'  — an on-curve endpoint (shared endpoints of adjacent segments become one
//               handle that moves both)
//   'control' — an off-curve Bézier control point, with the anchor(s) its guide line
//               attaches to recorded in segMeta for drawing.
//
// Pure and node-importable → unit-tested in tests/examples.test.js.

const COINCIDENT = 1e-6;

/** True when two points are within the coincidence tolerance. */
export function coincident(a, b) {
  return Math.abs(a.x - b.x) < COINCIDENT && Math.abs(a.y - b.y) < COINCIDENT;
}

/**
 * Editable fields of a segment by type: which fields are the on-curve endpoints, and which
 * are off-curve controls (with the anchor each control's guide line attaches to).
 */
export function segFields(seg) {
  switch (seg.type) {
    case 'line': return { start: 'p0', end: 'p1', controls: [] };
    case 'quad': return { start: 'p0', end: 'p2', controls: [{ key: 'p1', link: 'both' }] };
    case 'cubic': return { start: 'p0', end: 'p3', controls: [{ key: 'p1', link: 'start' }, { key: 'p2', link: 'end' }] };
    case 'arc': return { start: 'p0', end: 'p1', controls: [] };
    default: return { start: 'p0', end: 'p1', controls: [] };
  }
}

/**
 * Derive handles + per-segment metadata from a Path.
 * @returns {{handles: Array, segMeta: Array}}
 *   handles: [{ x, y, kind:'anchor'|'control', bindings:[{seg,key}] }]
 *   segMeta: [{ seg, startH, endH, controls:[{h, link:'start'|'end'|'both'}] }]
 */
export function extractHandles(pth) {
  const handles = [];
  const segMeta = [];
  const mk = (pt, kind) => {
    const h = { x: pt.x, y: pt.y, kind, bindings: [] };
    handles.push(h);
    return h;
  };
  const bind = (h, seg, key) => h.bindings.push({ seg, key });

  for (const sp of pth.subpaths) {
    const segs = sp.segments;
    let prevEnd = null;
    let firstStart = null;
    for (const seg of segs) {
      const f = segFields(seg);
      let startH;
      if (prevEnd && coincident(prevEnd, seg[f.start])) {
        startH = prevEnd;
      } else {
        startH = mk(seg[f.start], 'anchor');
      }
      bind(startH, seg, f.start);
      if (firstStart === null) firstStart = startH;

      const controls = [];
      for (const c of f.controls) {
        const ch = mk(seg[c.key], 'control');
        bind(ch, seg, c.key);
        controls.push({ h: ch, link: c.link });
      }

      const endH = mk(seg[f.end], 'anchor');
      bind(endH, seg, f.end);
      prevEnd = endH;
      segMeta.push({ seg, startH, endH, controls });
    }
    // A closed subpath whose ends coincide shares one anchor: fold the trailing end handle
    // into the leading start handle so the two move together.
    if (sp.closed && prevEnd && firstStart && prevEnd !== firstStart && coincident(prevEnd, firstStart)) {
      for (const b of prevEnd.bindings) firstStart.bindings.push(b);
      handles.splice(handles.indexOf(prevEnd), 1);
      segMeta[segMeta.length - 1].endH = firstStart;
    }
  }
  return { handles, segMeta };
}

/** Move a handle to (x, y), writing back to every segment field it is bound to. */
export function setHandle(h, x, y) {
  h.x = x;
  h.y = y;
  for (const { seg, key } of h.bindings) seg[key] = { x, y };
}
