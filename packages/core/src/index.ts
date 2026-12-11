/**
 * @bluegraph/core: scene schema, expressions, sampling and view transforms.
 * No DOM globals; runs in the browser, in workers and in Node.
 */

/** Name of this package. */
export const CORE_PACKAGE = "@bluegraph/core";

export {
  ColorSchema,
  FunctionItemSchema,
  ItemSchema,
  PaperSchema,
  SceneSchema,
  ViewSchema,
  createScene,
  parseScene,
  type FunctionItem,
  type Item,
  type Paper,
  type ParseSceneResult,
  type Scene,
  type SceneInput,
  type View,
} from "./scene.js";
export {
  EXPRESSION_FUNCTIONS,
  compileExpression,
  compileFunction,
  type CompileOptions,
  type CompileResult,
  type CompiledExpression,
  type ExpressionError,
} from "./expression.js";
export { clipVertically, sampleFunction, type SampleOptions, type SampledCurve } from "./sampling.js";
export {
  createViewTransform,
  equalAspectView,
  panView,
  zoomView,
  type Vec2,
  type ViewRange,
  type ViewTransform,
} from "./view.js";
export { functionGeometry, type FunctionGeometry } from "./geometry.js";
