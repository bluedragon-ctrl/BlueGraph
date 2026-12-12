/**
 * Pan and zoom maths for pointer gestures, in screen pixels (2D), and orbit
 * and zoom of the camera (3D). Pure functions: the DOM wiring is in `graph.ts`.
 */
import { ORBIT_DEGREES_PER_PIXEL, createViewTransform, orbitCamera, panView, zoomCamera, zoomView, type Camera, type ViewRange, type ViewTransform } from "@bluegraph/core";

export type Point = readonly [number, number];

/** The world point under screen point (px, py) as "(x, y)", with just enough decimals to tell neighbouring pixels apart. */
export function formatPoint(t: ViewTransform, px: number, py: number): string {
  const [x, y] = t.toWorld(px, py);
  const format = (v: number, scale: number): string => {
    const text = v.toFixed(Math.min(20, Math.max(0, Math.ceil(Math.log10(scale)))));
    return Number(text) === 0 ? text.replace("-", "") : text;
  };
  return `(${format(x, t.scaleX)}, ${format(y, t.scaleY)})`;
}

/** The view after dragging the graph from screen point `from` to `to`. */
export function dragView(view: ViewRange, width: number, height: number, from: Point, to: Point): ViewRange {
  const t = createViewTransform(view, width, height);
  return panView(view, -(to[0] - from[0]) / t.scaleX, (to[1] - from[1]) / t.scaleY);
}

/** Zoom factor for a mouse wheel delta in pixels (> 1 zooms in, for scrolling up). */
export function wheelZoomFactor(deltaY: number): number {
  return Math.exp(-deltaY * 0.0015);
}

/** The view after zooming by `factor` (> 1 zooms in) around the screen point `at`. */
export function zoomViewAt(view: ViewRange, width: number, height: number, at: Point, factor: number): ViewRange {
  const t = createViewTransform(view, width, height);
  return zoomView(view, t.toWorld(at[0], at[1]), factor);
}

/**
 * The view after a two-finger gesture moves the fingers from `a0`, `b0` to
 * `a1`, `b1`: the world points under the fingers follow them (zoom by the
 * change in distance, pan by the move of the midpoint).
 */
export function pinchView(view: ViewRange, width: number, height: number, a0: Point, b0: Point, a1: Point, b1: Point): ViewRange {
  const d0 = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]);
  const d1 = Math.hypot(b1[0] - a1[0], b1[1] - a1[1]);
  const m0: Point = [(a0[0] + b0[0]) / 2, (a0[1] + b0[1]) / 2];
  const m1: Point = [(a1[0] + b1[0]) / 2, (a1[1] + b1[1]) / 2];
  const factor = d0 > 0 && d1 > 0 ? d1 / d0 : 1;
  const zoomed = zoomViewAt(view, width, height, m0, factor);
  return dragView(zoomed, width, height, m0, m1);
}

/**
 * The view after the canvas changed size from `w0 × h0` to `w1 × h1`: the
 * centre and the scale (units per pixel) stay, so the graph is not stretched;
 * more or less of the plane comes into sight instead.
 */
export function resizeView(view: ViewRange, w0: number, h0: number, w1: number, h1: number): ViewRange {
  const cx = (view.xMin + view.xMax) / 2;
  const cy = (view.yMin + view.yMax) / 2;
  const hw = ((view.xMax - view.xMin) * (w1 / w0)) / 2;
  const hh = ((view.yMax - view.yMin) * (h1 / h0)) / 2;
  return { xMin: cx - hw, xMax: cx + hw, yMin: cy - hh, yMax: cy + hh };
}

/**
 * The camera after dragging from screen point `from` to `to`: the box turns
 * with the pointer (dragging right turns its front to the right, dragging
 * down tips its top towards the viewer).
 */
export function orbitDrag(camera: Camera, from: Point, to: Point): Camera {
  return orbitCamera(camera, -(to[0] - from[0]) * ORBIT_DEGREES_PER_PIXEL, (to[1] - from[1]) * ORBIT_DEGREES_PER_PIXEL);
}

/** The camera after a two-finger gesture moves the fingers from `a0`, `b0` to `a1`, `b1`: zoom by the change in distance. */
export function pinchCamera(camera: Camera, a0: Point, b0: Point, a1: Point, b1: Point): Camera {
  const d0 = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]);
  const d1 = Math.hypot(b1[0] - a1[0], b1[1] - a1[1]);
  return d0 > 0 && d1 > 0 ? zoomCamera(camera, d1 / d0) : camera;
}
