/**
 * @bluegraph/sketch: scene geometry → pictures. For now the clean (vector)
 * renderer; geometry → pencil strokes follows in step 6. No DOM globals.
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
} from "./clean/render.js";
export { GLYPHS, textStrokes, textWidth, type Glyph } from "./clean/glyphs.js";
export { formatTick, niceStep, tickValues, type TickStep } from "./clean/ticks.js";
