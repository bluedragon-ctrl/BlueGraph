/**
 * Curves other than y = f(x): implicit (`x^2 + y^2 = 25`, by marching
 * squares), parametric (x(t), y(t)) and polar (r(theta)). All come back as
 * polylines in world coordinates, like a sampled function.
 */
import { compileWith, evaluateConstant, type ExpressionError, type Params } from "./expression.js";
import { functionGeometry } from "./geometry.js";
import type { CurveItem, FunctionItem, ImplicitItem, ParametricItem, PolarItem, View } from "./scene.js";
import type { Vec2 } from "./view.js";

/** Which text of a curve an error is in. */
export type CurveField = "equation" | "x" | "y" | "r" | "tMin" | "tMax";

export type CurveGeometry = { ok: true; segments: Vec2[][] } | { ok: false; field?: CurveField; error: ExpressionError };

/** Target size of a marching-squares cell in pixels, and the most cells. */
const CELL = 4;
const MAX_CELLS = 90_000;
/** Samples of a parametric curve before refinement, and the pixel gap that triggers refining. */
const T_SAMPLES = 1000;
const MAX_GAP = 5;
const MAX_DEPTH = 8;

/** Splits `lhs = rhs` into the expression `(lhs) - (rhs)`; no sign means `= 0`. */
export function equationExpression(source: string): { expr: string; offset: number } | { error: ExpressionError } {
  const normal = source.replace(/≤|≥|<=|>=|=<|=>/g, "\u0000\u0000");
  const parts = normal.split("=");
  if (normal.includes("\u0000") || /[<>]/.test(source)) {
    const at = source.search(/[<>≤≥]/);
    return { error: { message: "Use = in an equation. Inequalities are shaded regions.", start: Math.max(0, at), end: Math.max(0, at) + 1 } };
  }
  if (parts.length > 2) {
    const second = source.indexOf("=", source.indexOf("=") + 1);
    return { error: { message: "Use only one = sign.", start: second, end: second + 1 } };
  }
  if (parts.length === 1) return { expr: source, offset: 0 };
  const [l, r] = parts as [string, string];
  if (l.trim() === "") return { error: { message: "Something is missing before the = sign.", start: 0, end: 1 } };
  if (r.trim() === "") return { error: { message: "Something is missing after the = sign.", start: source.length, end: source.length } };
  return { expr: `(${l}) - (${r})`, offset: -1 };
}

/** Compiles `source` for an equation; errors point into the original text where they can. */
function compileEquation(source: string, params: Params): { ok: true; f: (x: number, y: number) => number } | { ok: false; error: ExpressionError } {
  if (source.trim() === "") return { ok: false, error: { message: "Type an equation, for example x^2 + y^2 = 25.", start: 0, end: 0 } };
  const eq = equationExpression(source);
  if ("error" in eq) return { ok: false, error: eq.error };
  const c = compileWith(eq.expr, ["x", "y"], params);
  if (c.ok) return { ok: true, f: (x, y) => c.f(x, y) };
  // Positions refer to the rewritten text: show the whole equation unless it was not rewritten.
  const error = eq.offset === 0 ? c.error : { message: c.error.message, start: 0, end: source.length };
  return { ok: false, error };
}

/** The curves f(x, y) = 0 inside the view, joined into polylines. */
export function marchingSquares(f: (x: number, y: number) => number, view: View, width: number, height: number): Vec2[][] {
  const w = view.xMax - view.xMin;
  const h = view.yMax - view.yMin;
  let nx = Math.max(8, Math.ceil(width / CELL));
  let ny = Math.max(8, Math.ceil(height / CELL));
  const scale = Math.sqrt(MAX_CELLS / (nx * ny));
  if (scale < 1) {
    nx = Math.max(8, Math.floor(nx * scale));
    ny = Math.max(8, Math.floor(ny * scale));
  }
  const xAt = (i: number) => view.xMin + (w * i) / nx;
  const yAt = (j: number) => view.yMin + (h * j) / ny;
  const v = new Float64Array((nx + 1) * (ny + 1));
  const idx = (i: number, j: number) => j * (nx + 1) + i;
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) v[idx(i, j)] = f(xAt(i), yAt(j));

  const points = new Map<string, Vec2>();
  /** The crossing on the edge from node (i,j) to (i+di, j+dj). */
  const crossing = (i: number, j: number, di: number, dj: number): string => {
    const key = `${di === 1 ? "h" : "v"}${i},${j}`;
    if (!points.has(key)) {
      const a = v[idx(i, j)]!;
      const b = v[idx(i + di, j + dj)]!;
      const t = a / (a - b);
      points.set(key, [xAt(i) + (xAt(i + di) - xAt(i)) * t, yAt(j) + (yAt(j + dj) - yAt(j)) * t]);
    }
    return key;
  };

  const links = new Map<string, string[]>();
  const link = (a: string, b: string) => {
    for (const [p, q] of [[a, b], [b, a]] as const) {
      const list = links.get(p);
      if (list) list.push(q);
      else links.set(p, [q]);
    }
  };

  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const bl = v[idx(i, j)]!;
      const br = v[idx(i + 1, j)]!;
      const tl = v[idx(i, j + 1)]!;
      const tr = v[idx(i + 1, j + 1)]!;
      if (!Number.isFinite(bl + br + tl + tr)) continue;
      const sb = bl > 0;
      const sr = br > 0;
      const st = tr > 0;
      const sl = tl > 0;
      // Edges whose ends differ in sign, in order bottom, right, top, left.
      const edges: string[] = [];
      if (sb !== sr) edges.push(crossing(i, j, 1, 0));
      if (sr !== st) edges.push(crossing(i + 1, j, 0, 1));
      if (st !== sl) edges.push(crossing(i, j + 1, 1, 0));
      if (sl !== sb) edges.push(crossing(i, j, 0, 1));
      if (edges.length === 2) link(edges[0]!, edges[1]!);
      else if (edges.length === 4) {
        // A saddle: the centre decides which corners are joined.
        const centre = (bl + br + tl + tr) / 4 > 0;
        if (centre === sb) {
          link(edges[0]!, edges[3]!);
          link(edges[1]!, edges[2]!);
        } else {
          link(edges[0]!, edges[1]!);
          link(edges[2]!, edges[3]!);
        }
      }
    }
  }

  const used = new Set<string>();
  const out: Vec2[][] = [];
  const walk = (start: string) => {
    const line: Vec2[] = [];
    let prev: string | null = null;
    let cur: string | null = start;
    while (cur && !used.has(cur)) {
      used.add(cur);
      line.push(points.get(cur)!);
      const next: string | undefined = links.get(cur)!.find((k) => k !== prev && !used.has(k));
      prev = cur;
      cur = next ?? null;
    }
    // Close a loop.
    if (line.length > 2 && links.get(start)!.some((k) => k === prev)) line.push(line[0]!);
    if (line.length >= 2) out.push(line);
  };
  // Open curves from their ends first, then the closed loops.
  for (const [key, list] of links) if (list.length === 1) walk(key);
  for (const key of links.keys()) walk(key);
  return out;
}

/** Samples (x(t), y(t)) for t0 ≤ t ≤ t1; the polyline is cut where either is undefined. */
export function sampleParametric(fx: (t: number) => number, fy: (t: number) => number, t0: number, t1: number, view: View, width: number, height: number): Vec2[][] {
  const sx = width / (view.xMax - view.xMin);
  const sy = height / (view.yMax - view.yMin);
  const mx = (view.xMax - view.xMin) * 2;
  const my = (view.yMax - view.yMin) * 2;
  const far = (p: Vec2) => p[0] < view.xMin - mx || p[0] > view.xMax + mx || p[1] < view.yMin - my || p[1] > view.yMax + my;
  const at = (t: number): Vec2 | null => {
    const x = fx(t);
    const y = fy(t);
    return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null;
  };
  const segments: Vec2[][] = [];
  let current: Vec2[] = [];
  const flush = () => {
    if (current.length >= 2) segments.push(current);
    current = [];
  };
  const refine = (ta: number, pa: Vec2, tb: number, pb: Vec2, depth: number) => {
    if (depth < MAX_DEPTH && !(far(pa) && far(pb))) {
      const gap = Math.hypot((pb[0] - pa[0]) * sx, (pb[1] - pa[1]) * sy);
      if (gap > MAX_GAP) {
        const tm = (ta + tb) / 2;
        const pm = at(tm);
        if (pm) {
          refine(ta, pa, tm, pm, depth + 1);
          refine(tm, pm, tb, pb, depth + 1);
          return;
        }
      }
    }
    current.push(pb);
  };
  let prev: Vec2 | null = null;
  let tPrev = t0;
  for (let i = 0; i <= T_SAMPLES; i++) {
    const t = i === T_SAMPLES ? t1 : t0 + ((t1 - t0) * i) / T_SAMPLES;
    const p = at(t);
    if (!p) {
      flush();
      prev = null;
    } else {
      if (prev) refine(tPrev, prev, t, p, 0);
      else current.push(p);
      prev = p;
    }
    tPrev = t;
  }
  flush();
  return segments;
}

function range(item: ParametricItem | PolarItem, params: Params): { ok: true; t0: number; t1: number } | { ok: false; field: CurveField; error: ExpressionError } {
  const out: number[] = [];
  for (const field of ["tMin", "tMax"] as const) {
    const r = evaluateConstant(item[field], params);
    if (!r.ok) return { ok: false, field, error: r.error };
    if (!Number.isFinite(r.value)) return { ok: false, field, error: { message: "This is not a number.", start: 0, end: item[field].length } };
    out.push(r.value);
  }
  if (!(out[0]! < out[1]!)) return { ok: false, field: "tMax", error: { message: "The end must be greater than the start.", start: 0, end: item.tMax.length } };
  return { ok: true, t0: out[0]!, t1: out[1]! };
}

/** The expressions of a curve item that cannot be read, in field order (the same checks as `curveGeometry`). */
export function curveFieldErrors(item: CurveItem, params: Params = {}): { field: CurveField; source: string; error: ExpressionError }[] {
  const checks: [CurveField, string, (s: string) => { ok: boolean; error?: ExpressionError }][] =
    item.kind === "implicit"
      ? [["equation", item.equation, (s) => compileEquation(s, params)]]
      : item.kind === "parametric"
        ? [
            ["x", item.x, (s) => compileWith(s, ["t"], params)],
            ["y", item.y, (s) => compileWith(s, ["t"], params)],
            ["tMin", item.tMin, (s) => evaluateConstant(s, params)],
            ["tMax", item.tMax, (s) => evaluateConstant(s, params)],
          ]
        : [
            ["r", item.r, (s) => compileWith(s, ["theta"], params)],
            ["tMin", item.tMin, (s) => evaluateConstant(s, params)],
            ["tMax", item.tMax, (s) => evaluateConstant(s, params)],
          ];
  return checks.flatMap(([field, source, check]) => {
    const r = check(source);
    return r.ok ? [] : [{ field, source, error: r.error! }];
  });
}

/** The polylines of an implicit, parametric or polar curve for a view shown at `width` × `height` pixels. */
export function curveGeometry(item: ImplicitItem | ParametricItem | PolarItem, view: View, width: number, height: number, params: Params = {}): CurveGeometry {
  if (item.kind === "implicit") {
    const f = compileEquation(item.equation, params);
    if (!f.ok) return { ok: false, field: "equation", error: f.error };
    return { ok: true, segments: marchingSquares(f.f, view, width, height) };
  }
  const t = range(item, params);
  if (!t.ok) return t;
  if (item.kind === "parametric") {
    const fx = compileWith(item.x, ["t"], params);
    if (!fx.ok) return { ok: false, field: "x", error: fx.error };
    const fy = compileWith(item.y, ["t"], params);
    if (!fy.ok) return { ok: false, field: "y", error: fy.error };
    return { ok: true, segments: sampleParametric(fx.f, fy.f, t.t0, t.t1, view, width, height) };
  }
  const r = compileWith(item.r, ["theta"], params);
  if (!r.ok) return { ok: false, field: "r", error: r.error };
  const polar = r.f;
  return {
    ok: true,
    segments: sampleParametric(
      (th) => polar(th) * Math.cos(th),
      (th) => polar(th) * Math.sin(th),
      t.t0,
      t.t1,
      view,
      width,
      height,
    ),
  };
}

/** The polylines of any curve item, including y = f(x). */
export function itemCurve(item: FunctionItem | CurveItem, view: View, width: number, height: number, params: Params = {}): CurveGeometry {
  if (item.kind !== "function") return curveGeometry(item, view, width, height, params);
  const g = functionGeometry(item, view, width, height, params);
  return g.ok ? { ok: true, segments: g.curve.segments } : g;
}
