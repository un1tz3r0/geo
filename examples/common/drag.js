// examples/common/drag.js — pointer-driven dragging of control handles on a canvas.
//
// The demo owns its geometry. This controller only answers "which handle is under the
// pointer" and, while dragging, hands back the pointer position in world coordinates so
// the demo can update that control point and redraw.
//
// Wiring:
//   makeDragController(canvas, {
//     getView,               // () => current view (from makeView)
//     getHandles,            // () => array of world-space {x,y} handle positions
//     onDrag(i, worldPt, ev),// called while handle i is dragged
//     onHover(i),            // optional: called when hovered handle changes (i or -1)
//     radius = 10,           // pick radius in screen pixels
//   })

import { hitTest } from './geom.js';

/** Convert a pointer event to canvas pixel coordinates (accounts for CSS scaling & DPR). */
function eventToCanvas(canvas, ev) {
  const rect = canvas.getBoundingClientRect();
  const sx = canvas.width / rect.width;
  const sy = canvas.height / rect.height;
  return { x: (ev.clientX - rect.left) * sx, y: (ev.clientY - rect.top) * sy };
}

export function makeDragController(canvas, opts) {
  const { getView, getHandles, onDrag, onHover, radius = 10 } = opts;
  const state = { dragging: -1, hovered: -1 };

  function screenHandles() {
    const view = getView();
    return getHandles().map((p) => view.toScreen(p));
  }

  function setHover(i) {
    if (i !== state.hovered) {
      state.hovered = i;
      canvas.style.cursor = i >= 0 ? 'grab' : 'default';
      if (onHover) onHover(i);
    }
  }

  function onPointerDown(ev) {
    const pt = eventToCanvas(canvas, ev);
    const i = hitTest(screenHandles(), pt, radius);
    if (i >= 0) {
      state.dragging = i;
      canvas.setPointerCapture(ev.pointerId);
      canvas.style.cursor = 'grabbing';
      ev.preventDefault();
    }
  }

  function onPointerMove(ev) {
    const pt = eventToCanvas(canvas, ev);
    if (state.dragging >= 0) {
      const world = getView().toWorld(pt);
      onDrag(state.dragging, world, ev);
    } else {
      setHover(hitTest(screenHandles(), pt, radius));
    }
  }

  function onPointerUp(ev) {
    if (state.dragging >= 0) {
      state.dragging = -1;
      try {
        canvas.releasePointerCapture(ev.pointerId);
      } catch {
        /* pointer already released */
      }
      const pt = eventToCanvas(canvas, ev);
      setHover(hitTest(screenHandles(), pt, radius));
    }
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointerleave', () => setHover(-1));

  return {
    get hovered() {
      return state.hovered;
    },
    get dragging() {
      return state.dragging;
    },
    destroy() {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
    },
  };
}
