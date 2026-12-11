/**
 * World (maths) ↔ screen (pixel) transform for 2D graphs, and pan / zoom of a view.
 *
 * Screen coordinates have their origin at the top-left corner with y growing
 * downwards; world y grows upwards.
 */

/** A rectangle of the maths plane. */
export interface ViewRange {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}

/** A point `[x, y]`. */
export type Vec2 = [number, number];

export interface ViewTransform {
  readonly view: ViewRange;
  readonly width: number;
  readonly height: number;
  /** Pixels per world unit along x. */
  readonly scaleX: number;
  /** Pixels per world unit along y (positive; the flip is in the transform). */
  readonly scaleY: number;
  toScreen(x: number, y: number): Vec2;
  toWorld(px: number, py: number): Vec2;
}

/** Maps `view` onto a `width` × `height` pixel area. */
export function createViewTransform(view: ViewRange, width: number, height: number): ViewTransform {
  if (!(view.xMax > view.xMin) || !(view.yMax > view.yMin)) throw new RangeError("The view must have xMin < xMax and yMin < yMax.");
  if (!(width > 0) || !(height > 0)) throw new RangeError("The screen size must be positive.");
  const scaleX = width / (view.xMax - view.xMin);
  const scaleY = height / (view.yMax - view.yMin);
  return {
    view,
    width,
    height,
    scaleX,
    scaleY,
    toScreen: (x, y) => [(x - view.xMin) * scaleX, (view.yMax - y) * scaleY],
    toWorld: (px, py) => [view.xMin + px / scaleX, view.yMax - py / scaleY],
  };
}

/** Moves the view by a world-space offset. */
export function panView(view: ViewRange, dx: number, dy: number): ViewRange {
  return { xMin: view.xMin + dx, xMax: view.xMax + dx, yMin: view.yMin + dy, yMax: view.yMax + dy };
}

/**
 * Zooms the view by `factor` (> 1 zooms in) around a world point, which stays
 * at the same place on the screen. `factorY` defaults to `factor`.
 */
export function zoomView(view: ViewRange, center: Vec2, factor: number, factorY = factor): ViewRange {
  if (!(factor > 0) || !(factorY > 0)) throw new RangeError("The zoom factor must be positive.");
  const [cx, cy] = center;
  return {
    xMin: cx + (view.xMin - cx) / factor,
    xMax: cx + (view.xMax - cx) / factor,
    yMin: cy + (view.yMin - cy) / factorY,
    yMax: cy + (view.yMax - cy) / factorY,
  };
}

/**
 * Widens the view along x or y so that one unit has the same length on both
 * axes on a `width` × `height` screen, keeping the centre.
 */
export function equalAspectView(view: ViewRange, width: number, height: number): ViewRange {
  const w = view.xMax - view.xMin;
  const h = view.yMax - view.yMin;
  const cx = (view.xMin + view.xMax) / 2;
  const cy = (view.yMin + view.yMax) / 2;
  const unitsPerPx = Math.max(w / width, h / height);
  const hw = (unitsPerPx * width) / 2;
  const hh = (unitsPerPx * height) / 2;
  return { xMin: cx - hw, xMax: cx + hw, yMin: cy - hh, yMax: cy + hh };
}
