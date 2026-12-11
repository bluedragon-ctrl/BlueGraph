/**
 * @bluegraph/core: scene schema, expressions, sampling, regions and view transforms.
 * No DOM globals; runs in the browser, in workers and in Node.
 */

/** Name of this package. */
export const CORE_PACKAGE = "@bluegraph/core";

export {
  BetweenRegionSchema,
  ColorSchema,
  DEFAULT_VIEW,
  DomainSchema,
  FunctionItemSchema,
  InequalityRegionSchema,
  ItemSchema,
  PaperSchema,
  REGION_DEFAULTS,
  RegionItemSchema,
  SceneSchema,
  ShadingStyleSchema,
  ViewSchema,
  createScene,
  parseScene,
  type BetweenRegion,
  type Domain,
  type FunctionItem,
  type InequalityRegion,
  type Item,
  type Paper,
  type ParseSceneResult,
  type RegionItem,
  type Scene,
  type SceneInput,
  type ShadingStyle,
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
export { parseInequality, type InequalityBound, type InequalityResult, type ParsedInequality } from "./inequality.js";
export {
  regionGeometry,
  shadeBetween,
  type RegionBoundary,
  type RegionField,
  type RegionGeometry,
  type RegionShape,
  type ShadeOptions,
} from "./region.js";
export { PENCIL_COLORS, nextColor, nextItemId } from "./naming.js";
export {
  addItem,
  itemErrors,
  newFunction,
  newRegion,
  patchFields,
  patchItem,
  removeItem,
  sameExpr,
  setRegionShape,
  updateItem,
  type FieldError,
  type FunctionInput,
  type ItemField,
  type ItemPatch,
  type RegionInput,
} from "./edit.js";
