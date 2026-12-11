/**
 * The graph canvas: draws the store's scene with the clean renderer (at most
 * once per animation frame) and turns mouse and touch gestures into view
 * changes in the scene.
 *
 * - drag with the mouse or one finger: pan
 * - mouse wheel or trackpad pinch: zoom around the pointer
 * - two fingers: pinch to zoom, move to pan
 *
 * The canvas shows exactly `scene.view`. When it first gets a size the view is
 * widened so both axes have the same scale; later size changes keep the scale.
 */
import { equalAspectView, type View } from "@bluegraph/core";
import { renderClean } from "@bluegraph/sketch";
import { dragView, pinchView, resizeView, wheelZoomFactor, zoomViewAt, type Point } from "./gestures.js";
import { setView } from "./scene-edit.js";
import type { SceneStore } from "./store.js";

export interface GraphHandle {
  /** Sets the view to `view` widened to equal scale on both axes at the current canvas size. */
  fitView(view: View): void;
  destroy(): void;
}

export function mountGraph(container: HTMLElement, store: SceneStore): GraphHandle {
  const doc = container.ownerDocument;
  const win = doc.defaultView!;
  const canvas = doc.createElement("canvas");
  canvas.className = "graph-canvas";
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "Graph. Drag to move, scroll or pinch to zoom.");
  container.append(canvas);
  const ctx = canvas.getContext("2d")!;

  let width = 0;
  let height = 0;
  let frame = 0;

  function draw(): void {
    frame = 0;
    if (width === 0 || height === 0) return;
    const pixelRatio = win.devicePixelRatio || 1;
    const w = Math.round(width * pixelRatio);
    const h = Math.round(height * pixelRatio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    renderClean(ctx, store.scene, { width, height, pixelRatio });
  }

  function schedule(): void {
    if (frame === 0) frame = win.requestAnimationFrame(draw);
  }

  /** Reads the container size and adapts the view to it. */
  function syncSize(): void {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w === width && h === height) return;
    const [w0, h0] = [width, height];
    [width, height] = [w, h];
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    if (w > 0 && h > 0) {
      const view = store.scene.view;
      store.update((s) => setView(s, w0 > 0 && h0 > 0 ? resizeView(view, w0, h0, w, h) : equalAspectView(view, w, h)));
    }
    schedule();
  }

  function changeView(change: (view: View) => View): void {
    if (width === 0 || height === 0) return;
    store.update((s) => setView(s, change(s.view)));
  }

  // --- pointers (mouse, pen, touch) ---
  const pointers = new Map<number, Point>();
  const local = (e: PointerEvent | WheelEvent): Point => {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  canvas.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    pointers.set(e.pointerId, local(e));
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add("is-dragging");
    e.preventDefault();
  });
  canvas.addEventListener("pointermove", (e) => {
    const previous = pointers.get(e.pointerId);
    if (!previous) return;
    const current = local(e);
    if (pointers.size === 1) {
      changeView((v) => dragView(v, width, height, previous, current));
    } else if (pointers.size === 2) {
      // One finger moved; the other one stays where it was last seen.
      const other = [...pointers].find(([id]) => id !== e.pointerId)![1];
      changeView((v) => pinchView(v, width, height, previous, other, current, other));
    }
    pointers.set(e.pointerId, current);
  });
  const release = (e: PointerEvent): void => {
    pointers.delete(e.pointerId);
    if (pointers.size === 0) canvas.classList.remove("is-dragging");
  };
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);
  canvas.addEventListener("lostpointercapture", release);

  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      // Lines or pages (some mice) → roughly pixels.
      const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? height : 1;
      // A trackpad pinch arrives as a wheel event with ctrlKey and small deltas.
      const factor = wheelZoomFactor(e.deltaY * scale * (e.ctrlKey ? 4 : 1));
      const at = local(e);
      changeView((v) => zoomViewAt(v, width, height, at, factor));
    },
    { passive: false },
  );

  const unsubscribe = store.subscribe(schedule);
  const resize = new win.ResizeObserver(syncSize);
  resize.observe(container);
  syncSize();

  return {
    fitView(view) {
      if (width > 0 && height > 0) store.update((s) => setView(s, equalAspectView(view, width, height)));
    },
    destroy() {
      unsubscribe();
      resize.disconnect();
      if (frame !== 0) win.cancelAnimationFrame(frame);
      canvas.remove();
    },
  };
}
