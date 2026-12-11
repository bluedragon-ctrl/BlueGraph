/** Scene items → geometry in world coordinates. */
import { compileFunction, evaluateConstant, type ExpressionError, type Params } from "./expression.js";
import { sampleFunction, type SampledCurve } from "./sampling.js";
import type { FunctionItem, PointItem, TangentItem, View } from "./scene.js";
import type { Vec2 } from "./view.js";

export type FunctionGeometry = { ok: true; curve: SampledCurve } | { ok: false; error: ExpressionError };

/** Samples a function item for a view shown at `width` × `height` pixels. */
export function functionGeometry(item: FunctionItem, view: View, width: number, height: number, params: Params = {}): FunctionGeometry {
  const compiled = compileFunction(item.expr, params);
  if (!compiled.ok) return compiled;
  return { ok: true, curve: sampleFunction(compiled.f, { view, width, height, domain: item.domain }) };
}

/** Which text of a point or tangent an error is in. */
export type AnnotationField = "x" | "y" | "f" | "at";

export type PointGeometry = { ok: true; at: Vec2 } | { ok: false; field: AnnotationField; error: ExpressionError };

/** Where a point item lies; its coordinates may use parameters. A point that is not defined or not finite is an error. */
export function pointGeometry(item: PointItem, params: Params = {}): PointGeometry {
  const coords: number[] = [];
  for (const field of ["x", "y"] as const) {
    const source = item[field];
    const value = evaluateConstant(source, params);
    if (!value.ok) return { ok: false, field, error: value.error };
    if (!Number.isFinite(value.value)) return { ok: false, field, error: { message: `${field} is not a number.`, start: 0, end: source.length } };
    coords.push(value.value);
  }
  return { ok: true, at: [coords[0]!, coords[1]!] };
}

/** The slope of `f` at `x` by a five-point difference; NaN where `f` is not defined around x. */
export function derivative(f: (x: number) => number, x: number): number {
  const h = 1e-3 * Math.max(1, Math.abs(x));
  return (8 * (f(x + h) - f(x - h)) - (f(x + 2 * h) - f(x - 2 * h))) / (12 * h);
}

export interface TangentShape {
  /** The point of tangency. */
  at: Vec2;
  slope: number;
  /** The tangent line from the left edge of the view to the right. */
  line: [Vec2, Vec2];
}

export type TangentGeometry = { ok: true; tangent: TangentShape } | { ok: false; field: AnnotationField; error: ExpressionError };

/** The tangent of a tangent item across `view`. */
export function tangentGeometry(item: TangentItem, view: View, params: Params = {}): TangentGeometry {
  const f = compileFunction(item.f, params);
  if (!f.ok) return { ok: false, field: "f", error: f.error };
  const at = evaluateConstant(item.at, params);
  if (!at.ok) return { ok: false, field: "at", error: at.error };
  const a = at.value;
  const fail = (message: string): TangentGeometry => ({ ok: false, field: "at", error: { message, start: 0, end: item.at.length } });
  if (!Number.isFinite(a)) return fail("This is not a number.");
  const y = f.f(a);
  if (!Number.isFinite(y)) return fail(`The function is not defined at x = ${a}.`);
  const slope = derivative(f.f, a);
  if (!Number.isFinite(slope)) return fail(`There is no tangent at x = ${a}.`);
  // Across the view in x; the renderers cut it to the picture.
  const line: [Vec2, Vec2] = [
    [view.xMin, y + slope * (view.xMin - a)],
    [view.xMax, y + slope * (view.xMax - a)],
  ];
  return { ok: true, tangent: { at: [a, y], slope, line } };
}
