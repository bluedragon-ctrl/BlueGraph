/**
 * @bluegraph/sketch: scene geometry → pictures. The clean (vector) renderer
 * for interaction, and the pencil look: geometry → hand-drawn pencil strokes,
 * painted with @bluegraph/pencil. No DOM globals.
 */
import { CORE_PACKAGE } from "@bluegraph/core";

/** Name of this package. */
export const SKETCH_PACKAGE = "@bluegraph/sketch";

/** The workspace packages this one builds on. */
export const SKETCH_DEPENDS_ON: readonly string[] = [CORE_PACKAGE];

export {
  DEFAULT_CLEAN_THEME,
  axisLayout,
  renderClean,
  type CleanRenderOptions,
  type CleanRenderResult,
  type CleanTheme,
  type ItemError,
} from "./clean/render.js";
export {
  DASH,
  DASH_GAP,
  clipLine,
  dashPolyline,
  hatchLayers,
  hatchSegments,
  pageDirection,
  screenRegion,
  type HatchLayer,
  type HatchOptions,
  type HatchSegment,
  type ScreenRegion,
  type ScreenRegionResult,
} from "./shading.js";
export { GLYPHS, textStrokes, textWidth, type Glyph } from "./clean/glyphs.js";
export { formatTick, niceStep, tickValues, type TickStep } from "./clean/ticks.js";
export {
  DEFAULT_PENCIL_THEME,
  sketchScene,
  type PaperSquares,
  type PencilDrawing,
  type PencilOptions,
  type PencilTheme,
  type StrokeClip,
} from "./pencil/sketch.js";
export { maskToPolygons, polygonBounds, polygonCoverage, type PixelRect } from "./pencil/mask.js";
export { drawPaper, pencilSteps, renderPencil, type PencilRenderOptions } from "./pencil/render.js";
export { handCurve, handLine, rulerLine, resample, simplify, wobble } from "./pencil/hand.js";
export { createRng, hashString, mixSeed, noise1D, type Rng } from "./pencil/random.js";
