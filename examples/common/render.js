// examples/common/render.js — canvas drawing kit for the demos.
//
// Two kinds of helper, deliberately separated:
//   * world-space path drawing (drawPath) applies the view as a canvas transform so the
//     geometry is drawn in its own coordinates; stroke widths and dashes are divided by
//     the view scale to stay a constant pixel size regardless of zoom.
//   * screen-space overlays (dots, handles, arrows, dashed construction lines, text) take
//     already-projected screen points so they never scale with zoom.
//
// Paths are drawn via `new Path2D(serializePath(path))` — this exercises the library's
// SVG serializer on every frame, which is exactly the round-trip the demos mean to show.

import { serializePath } from '../../src/index.js';

/**
 * Demo palette. Two accents: `primary` for the active/subject geometry, `secondary` for
 * construction overlays (drawn dashed). Tuned for a light background.
 */
export const palette = {
  bg: '#fbfbfd',
  grid: '#eceef3',
  gridAxis: '#dfe2ea',
  ink: '#20222b', // primary geometry stroke
  muted: '#9aa0ad', // secondary text / inactive
  primary: '#3b6ef5', // active path / result
  primarySoft: 'rgba(59,110,245,0.14)', // fill wash
  secondary: '#e8823c', // construction lines / normals / tangents
  secondarySoft: 'rgba(232,130,60,0.16)',
  witness: '#12b886', // measurement / witness points
  handle: '#ffffff',
  handleStroke: '#20222b',
  danger: '#e0407a',
};

/** Clear the whole canvas to the background colour. */
export function clear(ctx, { width, height }, color = palette.bg) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, width, height);
}

/** Run `fn` with the canvas transform set to the view (world coordinates). */
export function withView(ctx, view, fn) {
  ctx.save();
  ctx.setTransform(view.scale, 0, 0, view.scale, view.tx, view.ty);
  fn();
  ctx.restore();
}

/**
 * A light reference grid in world space at `step` world units. Purely cosmetic; keeps the
 * demos readable when dragging far from the origin.
 */
export function drawGrid(ctx, view, { width, height }, step = 20) {
  const tl = view.toWorld({ x: 0, y: 0 });
  const br = view.toWorld({ x: width, y: height });
  const x0 = Math.floor(tl.x / step) * step;
  const y0 = Math.floor(tl.y / step) * step;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.lineWidth = 1;
  ctx.strokeStyle = palette.grid;
  ctx.beginPath();
  for (let x = x0; x <= br.x; x += step) {
    const s = view.toScreen({ x, y: 0 });
    ctx.moveTo(Math.round(s.x) + 0.5, 0);
    ctx.lineTo(Math.round(s.x) + 0.5, height);
  }
  for (let y = y0; y <= br.y; y += step) {
    const s = view.toScreen({ x: 0, y });
    ctx.moveTo(0, Math.round(s.y) + 0.5);
    ctx.lineTo(width, Math.round(s.y) + 0.5);
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * Draw a Path object in world space.
 * opts: { stroke, fill, width=2, dash, fillRule='nonzero' }
 */
export function drawPath(ctx, view, pathObj, opts = {}) {
  const { stroke, fill, width = 2, dash, fillRule = 'nonzero' } = opts;
  const p2d = new Path2D(serializePath(pathObj));
  withView(ctx, view, () => {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill(p2d, fillRule);
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width / view.scale;
      ctx.setLineDash(dash ? dash.map((d) => d / view.scale) : []);
      ctx.stroke(p2d);
      ctx.setLineDash([]);
    }
  });
}

/** A filled dot at a screen point. */
export function drawDot(ctx, sp, opts = {}) {
  const { r = 3, fill = palette.ink, stroke, width = 1.5 } = opts;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.beginPath();
  ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

/** A draggable control handle (white disc, inked ring; filled primary when active/hovered). */
export function drawHandle(ctx, sp, opts = {}) {
  const { r = 6, active = false } = opts;
  drawDot(ctx, sp, {
    r,
    fill: active ? palette.primary : palette.handle,
    stroke: active ? palette.primary : palette.handleStroke,
    width: 2,
  });
}

/** A straight line between two screen points (optionally dashed). */
export function drawLine(ctx, a, b, opts = {}) {
  const { color = palette.ink, width = 1.5, dash } = opts;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(dash || []);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.setLineDash([]);
}

/** A dashed construction line (secondary accent by default). */
export function drawConstruction(ctx, a, b, opts = {}) {
  drawLine(ctx, a, b, { color: palette.secondary, width: 1.5, dash: [5, 4], ...opts });
}

/** An arrow from screen point `a` to `b` with a small filled head. */
export function drawArrow(ctx, a, b, opts = {}) {
  const { color = palette.secondary, width = 1.5, head = 8 } = opts;
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(b.x, b.y);
  ctx.lineTo(b.x - head * Math.cos(ang - Math.PI / 7), b.y - head * Math.sin(ang - Math.PI / 7));
  ctx.lineTo(b.x - head * Math.cos(ang + Math.PI / 7), b.y - head * Math.sin(ang + Math.PI / 7));
  ctx.closePath();
  ctx.fill();
}

/** Dashed guide lines from Bézier control handles to their anchors (from handles.js segMeta). */
export function drawHandleGuides(ctx, view, segMeta) {
  for (const m of segMeta) {
    for (const c of m.controls) {
      const cs = view.toScreen(c.h);
      if (c.link === 'start' || c.link === 'both') drawLine(ctx, view.toScreen(m.startH), cs, { color: palette.muted, width: 1, dash: [4, 3] });
      if (c.link === 'end' || c.link === 'both') drawLine(ctx, view.toScreen(m.endH), cs, { color: palette.muted, width: 1, dash: [4, 3] });
    }
  }
}

/** Draw all editable handles (anchors filled, controls hollow); `activeIdx` is highlighted. */
export function drawHandles(ctx, view, handles, activeIdx = -1) {
  handles.forEach((h, i) => {
    const sp = view.toScreen(h);
    const active = i === activeIdx;
    if (h.kind === 'control') {
      drawDot(ctx, sp, { r: 4.5, fill: active ? palette.muted : '#fff', stroke: palette.muted, width: 1.5 });
    } else {
      drawHandle(ctx, sp, { r: 6, active });
    }
  });
}

/** A short text label anchored at a screen point. */
export function drawText(ctx, text, sp, opts = {}) {
  const { color = palette.muted, font = '12px ui-monospace, monospace', align = 'left', baseline = 'alphabetic' } = opts;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = color;
  ctx.font = font;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.fillText(text, sp.x, sp.y);
}
