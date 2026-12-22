/**
 * The graph canvas: draws the store's scene with the clean renderer (at most
 * once per animation frame) and turns mouse and touch gestures into view
 * changes in the scene.
 *
 * - drag with the mouse or one finger: pan (3D: turn the box)
 * - mouse wheel or trackpad pinch: zoom around the pointer (3D: zoom the camera)
 * - two fingers: pinch to zoom, move to pan (3D: pinch to zoom)
 * - mouse or pen over a 2D graph: its x and y are shown beside the pointer
 *
 * The canvas shows exactly `scene.view`. When it first gets a size the view is
 * widened so both axes have the same scale; later size changes keep the scale.
 *
 * Two looks: "clean" shows only the fast vector drawing. "pencil" shows the
 * lite pencil drawing while the scene changes (dragging, zooming, typing): the
 * same strokes as the pencil picture, painted as plain paths, fast enough for
 * every frame. Once things are quiet for a moment it asks the pencil worker
 * for the full pencil picture, which then fades in over the lite one. Any
 * change hides it again at once. 3D graphs work the same way: the box turns
 * in lite pencil while the student drags, the full picture comes when they let
 * go.
 */
import type { CanvasFactory } from "@bluegraph/pencil";
import { renderClean, renderLite } from "@bluegraph/sketch";
import { IdleTimer } from "./idle-timer.js";
import type { PencilClient } from "./pencil-client.js";
import { createViewTransform, equalAspectView, zoomCamera, type Camera, type View } from "@bluegraph/core";
import { dragView, formatPoint, orbitDrag, pinchCamera, pinchView, resizeView, wheelZoomFactor, zoomViewAt, type Point } from "./gestures.js";
import { setCamera, setView } from "./scene-edit.js";
import { createShownScene } from "./shown-scene.js";
import type { SceneStore } from "./store.js";

export type Look = "pencil" | "clean";

export interface GraphOptions {
  /** The pencil worker; without one the graph stays clean. */
  pencil?: PencilClient | null;
  /** The look to start with (default pencil). */
  look?: Look;
  /** Quiet time before the pencil picture is started, in ms (default 250). */
  pencilDelay?: number;
  /** The canvas size the first view was made for (a saved graph); without it the view gets equal scales. */
  viewSize?: { width: number; height: number } | null;
}

export interface GraphHandle {
  /** Sets the view to `view` widened to equal scale on both axes at the current canvas size. */
  fitView(view: View): void;
  /** After undo or redo: adapts a view that was made at another canvas size, keeping its scale. */
  refitView(): void;
  /** The size of the canvas; null before it has one. */
  size(): { width: number; height: number } | null;
  readonly look: Look;
  setLook(look: Look): void;
  /**
   * Paints the pencil picture again, stroke by stroke, as if it were being drawn
   * (pencil look only), taking about `drawMs` (0 = as fast as it paints).
   */
  replay(drawMs?: number): void;
  /** The graph as a PNG in the current look, at twice the screen size; null if it has no size yet. */
  exportPng(): Promise<Blob | null>;
  destroy(): void;
}

/** Device pixels per CSS pixel of exported pictures. */
const EXPORT_PIXEL_RATIO = 2;
/** The pencil picture is painted at most this sharp (phones have 3, which would make it slow). */
const PENCIL_MAX_PIXEL_RATIO = 2;

export function mountGraph(container: HTMLElement, store: SceneStore, options: GraphOptions = {}): GraphHandle {
  const doc = container.ownerDocument;
  const win = doc.defaultView!;
  const canvas = doc.createElement("canvas");
  canvas.className = "graph-canvas";
  canvas.setAttribute("role", "img");
  const label = () => (store.scene.dimension === "3d" ? "3D graph. Drag to turn, scroll or pinch to zoom." : "Graph. Drag to move, scroll or pinch to zoom.");
  canvas.setAttribute("aria-label", label());
  const overlay = doc.createElement("canvas");
  overlay.className = "graph-canvas graph-pencil";
  overlay.setAttribute("aria-hidden", "true");
  const coords = doc.createElement("div");
  coords.className = "graph-coords";
  coords.setAttribute("aria-hidden", "true");
  coords.hidden = true;
  container.append(canvas, overlay, coords);
  const ctx = canvas.getContext("2d")!;
  /** Makes the lite painter's grain tile (it keeps one per factory, so this one lives as long as the graph). */
  const factory = ((w: number, h: number) => {
    const c = doc.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }) as unknown as CanvasFactory;

  const pencil = options.pencil ?? null;
  let look: Look = options.look ?? "pencil";
  let width = 0;
  let height = 0;
  let frame = 0;
  /** Bumped by every change; a pencil picture for an older one is thrown away. */
  let version = 0;
  // The scene to draw: items with a typing error show their last good version, faded.
  const shownScene = createShownScene();
  const shown = () => shownScene(store.scene);
  const idle = new IdleTimer(options.pencilDelay ?? 250, startPencil);

  /** "off" (clean look), "waiting" (for quiet), "drawing" (in the worker) or "shown". Read by tests and screenshots. */
  function setPencilState(state: "off" | "waiting" | "drawing" | "shown"): void {
    container.dataset.pencil = state;
    overlay.classList.toggle("is-shown", state === "shown");
    if (state !== "drawing") overlay.classList.remove("is-replaying");
  }

  /** The canvas size each view was made for. */
  const viewSizes = new WeakMap<View, readonly [number, number]>();

  /** Whether the pencil picture is wanted: the pencil look, a worker and a size. */
  function pencilWanted(): boolean {
    return look === "pencil" && pencil !== null && width > 0 && height > 0;
  }

  /** The scene or the size changed: show the clean drawing and start over with the pencil one. */
  function changed(): void {
    // Sees every scene, so it knows the last error-free version of each item.
    shown();
    if (width > 0 && height > 0 && !viewSizes.has(store.scene.view)) viewSizes.set(store.scene.view, [width, height]);
    version++;
    schedule();
    showCoords();
    canvas.setAttribute("aria-label", label());
    if (pencilWanted()) {
      setPencilState("waiting");
      idle.poke();
    } else {
      idle.cancel();
      setPencilState("off");
    }
  }

  function startPencil(): void {
    if (!pencil || !pencilWanted()) return;
    const started = version;
    const size = { width, height, pixelRatio: Math.min(PENCIL_MAX_PIXEL_RATIO, win.devicePixelRatio || 1) };
    setPencilState("drawing");
    pencil.render(shown(), size, "view").then(
      (result) => {
        const bitmap = result?.bitmap;
        if (!bitmap) return;
        if (started !== version || look !== "pencil") {
          bitmap.close();
          return;
        }
        overlay.width = bitmap.width;
        overlay.height = bitmap.height;
        overlay.getContext("2d")!.drawImage(bitmap, 0, 0);
        bitmap.close();
        setPencilState("shown");
      },
      (error: unknown) => {
        console.error("Pencil rendering failed:", error);
        if (started === version) setPencilState("off");
      },
    );
  }

  function replay(drawMs = 0): void {
    if (!pencil || !pencilWanted()) return;
    idle.cancel();
    version++;
    const started = version;
    const size = { width, height, pixelRatio: Math.min(PENCIL_MAX_PIXEL_RATIO, win.devicePixelRatio || 1) };
    setPencilState("drawing");
    // Each frame covers the clean drawing (it holds the paper), so the picture seems to grow on the paper.
    const show = (bitmap: ImageBitmap) => {
      if (started !== version) return bitmap.close();
      overlay.width = bitmap.width;
      overlay.height = bitmap.height;
      overlay.getContext("2d")!.drawImage(bitmap, 0, 0);
      bitmap.close();
      overlay.classList.add("is-shown", "is-replaying");
    };
    pencil.render(shown(), size, "draw", show, drawMs).then(
      (result) => {
        const bitmap = result?.bitmap;
        if (!bitmap) return;
        if (started !== version) return bitmap.close();
        show(bitmap);
        overlay.classList.remove("is-replaying");
        setPencilState("shown");
      },
      (error: unknown) => {
        console.error("Pencil rendering failed:", error);
        if (started === version) setPencilState("off");
      },
    );
  }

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
    if (look === "pencil") renderLite(ctx, shown(), { width, height, pixelRatio, factory });
    else renderClean(ctx, shown(), { width, height, pixelRatio });
  }

  function schedule(): void {
    if (frame === 0) frame = win.requestAnimationFrame(draw);
  }

  /** Reads the container size and adapts the view to it. */
  function syncSize(): void {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w === width && h === height) return;
    const first = width === 0 || height === 0 ? options.viewSize : null;
    const [w0, h0] = first ? [first.width, first.height] : [width, height];
    [width, height] = [w, h];
    for (const c of [canvas, overlay]) {
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
    }
    const before = store.scene;
    // A saved view that was made at this very size stays exactly as it is.
    if (w > 0 && h > 0 && (w !== w0 || h !== h0)) {
      const view = before.view;
      store.update((s) => setView(s, w0 > 0 && h0 > 0 ? resizeView(view, w0, h0, w, h) : equalAspectView(view, w, h)), { origin: "fit", join: true });
    }
    // A new view has already called changed() through the store.
    if (store.scene === before) changed();
  }

  /**
   * Watches the screen's pixel density: moving the window to another screen
   * (or browser zoom) changes it without resizing the container, and the
   * canvases would stay at the old sharpness until the next edit.
   */
  let pixelRatioQuery: MediaQueryList | null = null;
  function watchPixelRatio(): void {
    pixelRatioQuery?.removeEventListener("change", onPixelRatioChange);
    pixelRatioQuery = typeof win.matchMedia === "function" ? win.matchMedia(`(resolution: ${win.devicePixelRatio || 1}dppx)`) : null;
    pixelRatioQuery?.addEventListener("change", onPixelRatioChange);
  }
  function onPixelRatioChange(): void {
    watchPixelRatio();
    changed();
  }

  function changeView(change: (view: View) => View): void {
    if (width === 0 || height === 0) return;
    store.update((s) => setView(s, change(s.view)));
  }

  function changeCamera(change: (camera: Camera) => Camera): void {
    store.update((s) => setCamera(s, change(s.camera)));
  }

  const is3d = () => store.scene.dimension === "3d";

  /** Where the mouse or pen is over the canvas; null when it is away (or for touch, which would hide it). */
  let hover: Point | null = null;
  /** Gap between the pointer and the coordinates, in px. */
  const COORDS_OFFSET = 14;

  /** Puts the x and y under the pointer beside it (2D only), above right unless that leaves the graph. */
  function showCoords(): void {
    coords.hidden = !hover || is3d() || width === 0 || height === 0;
    if (coords.hidden) return;
    const [px, py] = hover!;
    coords.textContent = formatPoint(createViewTransform(store.scene.view, width, height), px, py);
    const [w, h] = [coords.offsetWidth, coords.offsetHeight];
    const x = px + COORDS_OFFSET + w > width ? px - COORDS_OFFSET - w : px + COORDS_OFFSET;
    const y = py - COORDS_OFFSET - h < 0 ? py + COORDS_OFFSET : py - COORDS_OFFSET - h;
    coords.style.transform = `translate(${x}px, ${y}px)`;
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
    idle.hold(true);
    e.preventDefault();
  });
  const trackHover = (e: PointerEvent): void => {
    const [x, y] = local(e);
    // While dragging, the captured pointer can leave the canvas.
    hover = e.pointerType !== "touch" && x >= 0 && y >= 0 && x <= width && y <= height ? [x, y] : null;
    showCoords();
  };
  canvas.addEventListener("pointerleave", () => {
    hover = null;
    showCoords();
  });
  canvas.addEventListener("pointermove", (e) => {
    trackHover(e);
    const previous = pointers.get(e.pointerId);
    if (!previous) return;
    const current = local(e);
    if (pointers.size === 1) {
      if (is3d()) changeCamera((c) => orbitDrag(c, previous, current));
      else changeView((v) => dragView(v, width, height, previous, current));
    } else if (pointers.size === 2) {
      // One finger moved; the other one stays where it was last seen.
      const other = [...pointers].find(([id]) => id !== e.pointerId)![1];
      if (is3d()) changeCamera((c) => pinchCamera(c, previous, other, current, other));
      else changeView((v) => pinchView(v, width, height, previous, other, current, other));
    }
    pointers.set(e.pointerId, current);
  });
  const release = (e: PointerEvent): void => {
    pointers.delete(e.pointerId);
    if (pointers.size === 0) {
      canvas.classList.remove("is-dragging");
      idle.hold(false);
    }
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
      if (is3d()) changeCamera((c) => zoomCamera(c, factor));
      else changeView((v) => zoomViewAt(v, width, height, at, factor));
    },
    { passive: false },
  );

  const unsubscribe = store.subscribe(changed);
  container.dataset.look = look;
  setPencilState("off");
  const resize = new win.ResizeObserver(syncSize);
  resize.observe(container);
  syncSize();
  watchPixelRatio();

  return {
    fitView(view) {
      if (width > 0 && height > 0) store.update((s) => setView(s, equalAspectView(view, width, height)));
    },
    refitView() {
      const { view } = store.scene;
      const [w, h] = viewSizes.get(view) ?? [width, height];
      if (width > 0 && height > 0 && (w !== width || h !== height)) store.update((s) => setView(s, resizeView(view, w, h, width, height)), { origin: "fit", join: true });
    },
    size: () => (width > 0 && height > 0 ? { width, height } : null),
    replay,
    get look() {
      return look;
    },
    setLook(next) {
      if (next === look) return;
      look = next;
      container.dataset.look = look;
      changed();
    },
    async exportPng() {
      if (width === 0 || height === 0) return null;
      const size = { width, height, pixelRatio: EXPORT_PIXEL_RATIO };
      if (look === "pencil" && pencil) {
        const result = await pencil.render(shown(), size, "export");
        if (result?.png) return result.png;
      }
      const out = doc.createElement("canvas");
      out.width = width * EXPORT_PIXEL_RATIO;
      out.height = height * EXPORT_PIXEL_RATIO;
      renderClean(out.getContext("2d")!, shown(), size);
      return new Promise((resolve) => out.toBlob(resolve, "image/png"));
    },
    destroy() {
      unsubscribe();
      resize.disconnect();
      pixelRatioQuery?.removeEventListener("change", onPixelRatioChange);
      idle.cancel();
      if (frame !== 0) win.cancelAnimationFrame(frame);
      canvas.remove();
      overlay.remove();
      coords.remove();
    },
  };
}
