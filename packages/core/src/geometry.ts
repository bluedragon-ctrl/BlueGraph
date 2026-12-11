/** Scene items → geometry in world coordinates. */
import { compileFunction, type ExpressionError } from "./expression.js";
import { sampleFunction, type SampledCurve } from "./sampling.js";
import type { FunctionItem, View } from "./scene.js";

export type FunctionGeometry = { ok: true; curve: SampledCurve } | { ok: false; error: ExpressionError };

/** Samples a function item for a view shown at `width` × `height` pixels. */
export function functionGeometry(item: FunctionItem, view: View, width: number, height: number): FunctionGeometry {
  const compiled = compileFunction(item.expr);
  if (!compiled.ok) return compiled;
  return { ok: true, curve: sampleFunction(compiled.f, { view, width, height, domain: item.domain }) };
}
