/** Scene items → geometry in world coordinates. */
import { compileFunction, evaluateConstant, type ExpressionError, type Params } from "./expression.js";
import { sampleFunction, type SampledCurve } from "./sampling.js";
import type { Domain, FunctionItem, Item, PointItem, TangentItem, View } from "./scene.js";
import type { Vec2 } from "./view.js";

export type FunctionGeometry = { ok: true; curve: SampledCurve } | { ok: false; error: ExpressionError };

/** An x-range with numbers for ends. */
export interface NumericDomain {
  min?: number;
  max?: number;
}

export type ResolvedDomain = { ok: true; domain: NumericDomain | undefined } | { ok: false; end: "min" | "max"; source: string; error: ExpressionError };

/** The x-range with its ends evaluated (they may use parameters). */
export function resolveDomain(domain: Domain | undefined, params: Params = {}): ResolvedDomain {
  if (!domain) return { ok: true, domain: undefined };
  const out: NumericDomain = {};
  for (const end of ["min", "max"] as const) {
    const bound = domain[end];
    if (bound === undefined) continue;
    if (typeof bound === "number") {
      out[end] = bound;
      continue;
    }
    const v = evaluateConstant(bound, params);
    if (!v.ok) return { ok: false, end, source: bound, error: v.error };
    if (!Number.isFinite(v.value)) return { ok: false, end, source: bound, error: { message: "This is not a number.", start: 0, end: bound.length } };
    out[end] = v.value;
  }
  return { ok: true, domain: out };
}

/** Whether x lies in `domain`. */
export function inDomain(x: number, domain: NumericDomain | undefined): boolean {
  return !domain || ((domain.min === undefined || x >= domain.min) && (domain.max === undefined || x <= domain.max));
}

/** The domain as text, e.g. "0 ≤ x ≤ a". */
export function formatDomain(domain: Domain): string {
  return `${domain.min ?? "-∞"} ≤ x ≤ ${domain.max ?? "∞"}`;
}

/** Samples a function item for a view shown at `width` × `height` pixels. */
export function functionGeometry(item: FunctionItem, view: View, width: number, height: number, params: Params = {}): FunctionGeometry {
  const compiled = compileFunction(item.expr, params);
  if (!compiled.ok) return compiled;
  const domain = resolveDomain(item.domain, params);
  if (!domain.ok) return { ok: false, error: { message: `The domain's ${domain.end} "${domain.source}" cannot be read: ${domain.error.message}`, start: 0, end: 0 } };
  return { ok: true, curve: sampleFunction(compiled.f, { view, width, height, domain: domain.domain }) };
}

/**
 * A graph y = f(x) that is either a function item, named by its id, or an
 * expression. A function item's graph is not defined outside its domain.
 */
export type GraphFunction =
  | {
      ok: true;
      /** The graph: NaN outside the function item's domain. */
      f: (x: number) => number;
      /** The expression without the domain (for slopes at the ends of the domain). */
      whole: (x: number) => number;
      expr: string;
      domain?: NumericDomain;
      item?: FunctionItem;
    }
  | { ok: false; reference: boolean; error: ExpressionError };

/**
 * The graph of the function item with id `id` among `items` when `id` is
 * given, else of the expression `expr`. Errors in a reference point at the
 * id (`reference: true`), errors in an expression at the expression.
 */
export function graphFunction(id: string | undefined, expr: string, items: readonly Item[], params: Params = {}): GraphFunction {
  if (id === undefined) {
    const c = compileFunction(expr, params);
    return c.ok ? { ok: true, f: c.f, whole: c.f, expr } : { ok: false, reference: false, error: c.error };
  }
  const whole = { start: 0, end: id.length };
  const fail = (message: string): GraphFunction => ({ ok: false, reference: true, error: { message, ...whole } });
  const target = items.find((i) => i.id === id);
  if (!target || target.kind !== "function") {
    const ids = items.filter((i) => i.kind === "function").map((i) => i.id);
    const hint = ids.length > 0 ? ` (${ids.join(", ")} can be used)` : "";
    return fail(id.trim() === "" ? "Choose a function." : !target ? `There is no function with id "${id}"${hint}.` : `"${id}" is not a function${hint}.`);
  }
  const c = compileFunction(target.expr, params);
  if (!c.ok) return fail(target.expr.trim() === "" ? `The function "${id}" is empty.` : `The function "${id}" cannot be drawn: ${c.error.message}`);
  const d = resolveDomain(target.domain, params);
  if (!d.ok) return fail(`The domain of "${id}" cannot be read: ${d.error.message}`);
  const domain = d.domain;
  const f = domain ? (x: number) => (inDomain(x, domain) ? c.f(x) : NaN) : c.f;
  return { ok: true, f, whole: c.f, expr: target.expr, ...(domain ? { domain } : {}), item: target };
}

/** Which text of a point or tangent an error is in. */
export type AnnotationField = "x" | "y" | "f" | "fId" | "at";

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

/** The tangent of a tangent item across `view`; `items` are the scene's items (the function it may be of). */
export function tangentGeometry(item: TangentItem, view: View, params: Params = {}, items: readonly Item[] = []): TangentGeometry {
  const graph = graphFunction(item.fId, item.f, items, params);
  if (!graph.ok) return { ok: false, field: graph.reference ? "fId" : "f", error: graph.error };
  const at = evaluateConstant(item.at, params);
  if (!at.ok) return { ok: false, field: "at", error: at.error };
  const a = at.value;
  const fail = (message: string): TangentGeometry => ({ ok: false, field: "at", error: { message, start: 0, end: item.at.length } });
  if (!Number.isFinite(a)) return fail("This is not a number.");
  if (graph.item?.domain && !inDomain(a, graph.domain)) return fail(`x = ${a} is outside the domain of ${graph.item.id} (${formatDomain(graph.item.domain)}).`);
  const y = graph.f(a);
  if (!Number.isFinite(y)) return fail(`The function is not defined at x = ${a}.`);
  const slope = derivative(graph.whole, a);
  if (!Number.isFinite(slope)) return fail(`There is no tangent at x = ${a}.`);
  // Across the view in x; the renderers cut it to the picture.
  const line: [Vec2, Vec2] = [
    [view.xMin, y + slope * (view.xMin - a)],
    [view.xMax, y + slope * (view.xMax - a)],
  ];
  return { ok: true, tangent: { at: [a, y], slope, line } };
}
