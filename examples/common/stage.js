// examples/common/stage.js — canvas + view lifecycle shared by the demos.
//
// Wraps the boilerplate every demo repeats: size the canvas to its CSS box, keep a
// world↔screen view, re-fit on resize, and convert pointer events to canvas pixels. The
// demo supplies a draw callback and, on resize, refits the view to its current content.
//
//   const stage = makeStage(canvas, (ctx, view, dims) => { ... });
//   stage.onResize = () => stage.fitTo(currentBounds());
//   stage.render();   // redraw on demand (after edits)

import { makeView, fitView } from './geom.js';

export function makeStage(canvas, drawFn) {
  const ctx = canvas.getContext('2d');
  const stage = {
    ctx,
    view: makeView(),
    onResize: null,
    dims: () => ({ width: canvas.width, height: canvas.height }),
    /** Fit `bounds` ({minX,minY,maxX,maxY}) into the canvas with a pixel margin. */
    fitTo(bounds, margin = 48) {
      stage.view = makeView(fitView(bounds, canvas.width, canvas.height, margin));
    },
    render() {
      drawFn(ctx, stage.view, stage.dims());
    },
    /** Pointer event → canvas pixel coordinates (accounts for CSS scaling). */
    localPoint(ev) {
      const r = canvas.getBoundingClientRect();
      return {
        x: (ev.clientX - r.left) * (canvas.width / r.width),
        y: (ev.clientY - r.top) * (canvas.height / r.height),
      };
    },
  };

  const ro = new ResizeObserver(() => {
    const r = canvas.getBoundingClientRect();
    canvas.width = Math.max(1, Math.round(r.width));
    canvas.height = Math.max(1, Math.round(r.height));
    if (stage.onResize) stage.onResize();
    stage.render();
  });
  ro.observe(canvas);
  return stage;
}
