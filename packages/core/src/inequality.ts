/**
 * Inequalities in y, as students write them: `y > 2x + 1`, `y <= sin(x)`,
 * `3 > y`, `x^2 < y < x + 2`.
 *
 * `y` must stand alone on one side (or in the middle of a double inequality);
 * the other sides are expressions in x, compiled like function expressions.
 * `≤`, `≥`, `=<` and `=>` are accepted too. Errors point at the faulty part of
 * the original text.
 */
import { compileFunction, type ExpressionError, type Params } from "./expression.js";

/** One side of the region: y lies above (lower bound) or below (upper bound) the graph of `f`. */
export interface InequalityBound {
  /** The bounding function, NaN or ±Infinity where undefined. */
  f: (x: number) => number;
  /** Whether the boundary itself is left out (`<`, `>`). */
  strict: boolean;
  /** The expression text, as typed. */
  source: string;
}

/** The region lower(x) < y < upper(x); a missing bound is open (−∞ or +∞). */
export interface ParsedInequality {
  lower: InequalityBound | null;
  upper: InequalityBound | null;
}

export type InequalityResult = { ok: true; inequality: ParsedInequality } | { ok: false; error: ExpressionError };

interface Relation {
  /** "<" means the left side is smaller. */
  dir: "<" | ">";
  strict: boolean;
  start: number;
  end: number;
}

const EXAMPLE = "for example y > 2x + 1";

/** Parses an inequality in y. Never throws. */
export function parseInequality(source: string, params: Params = {}): InequalityResult {
  const fail = (message: string, start: number, end: number): InequalityResult => ({ ok: false, error: { message, start, end } });
  if (source.trim() === "") return fail(`Type an inequality, ${EXAMPLE}.`, 0, 0);

  const relations: Relation[] = [];
  const re = /<=|>=|=<|=>|≤|≥|<|>|=+/g;
  for (let m = re.exec(source); m !== null; m = re.exec(source)) {
    const op = m[0];
    const start = m.index;
    const end = start + op.length;
    if (/^=+$/.test(op)) return fail(`Use <, <=, > or >= here (an equation y = ... is a function, not a region).`, start, end);
    const dir = op.includes("<") || op === "≤" ? "<" : ">";
    relations.push({ dir, strict: op === "<" || op === ">", start, end });
  }
  if (relations.length === 0) return fail(`Write an inequality with <, <=, > or >=, ${EXAMPLE}.`, 0, source.length);
  if (relations.length > 2) return fail("Use at most two inequality signs, as in 0 < y < x^2.", relations[2]!.start, relations[2]!.end);

  // The sides between the signs, with their position in the text.
  const cuts = [0, ...relations.flatMap((r) => [r.start, r.end]), source.length];
  const sides: { text: string; start: number; end: number }[] = [];
  for (let i = 0; i < cuts.length; i += 2) sides.push({ text: source.slice(cuts[i], cuts[i + 1]), start: cuts[i]!, end: cuts[i + 1]! });
  for (let i = 0; i < sides.length; i++) {
    if (sides[i]!.text.trim() === "") {
      const at = i === 0 ? relations[0]!.start : relations[i - 1]!.end;
      return fail("Something is missing on this side of the sign.", at, at);
    }
  }

  const isY = (i: number) => sides[i]!.text.trim() === "y";
  const yIndex = relations.length === 2 ? 1 : isY(0) ? 0 : isY(1) ? 1 : -1;
  if (yIndex < 0 || !isY(yIndex)) {
    const s = relations.length === 2 ? sides[1]! : sides[0]!;
    return fail(
      relations.length === 2 ? `Put y in the middle, as in x^2 < y < x + 2.` : `Put y alone on one side, ${EXAMPLE}.`,
      s.start,
      s.end,
    );
  }
  if (relations.length === 2 && relations[0]!.dir !== relations[1]!.dir) {
    return fail("Both signs must point the same way, as in 0 < y < x^2.", relations[1]!.start, relations[1]!.end);
  }

  const compileSide = (i: number): { ok: true; f: (x: number) => number } | { ok: false; error: ExpressionError } => {
    const side = sides[i]!;
    const result = compileFunction(side.text, params);
    if (result.ok) return result;
    const { message, start, end } = result.error;
    const yMisplaced = message.startsWith("Use x here");
    return {
      ok: false,
      error: { message: yMisplaced ? `Put y alone on one side, ${EXAMPLE}.` : message, start: side.start + start, end: side.start + end },
    };
  };

  const inequality: ParsedInequality = { lower: null, upper: null };
  // A side left of y with "<" (or right of y with ">") is a lower bound.
  for (const i of [yIndex - 1, yIndex + 1]) {
    if (i < 0 || i >= sides.length) continue;
    const relation = relations[i < yIndex ? i : yIndex]!;
    const compiled = compileSide(i);
    if (!compiled.ok) return compiled;
    const bound: InequalityBound = { f: compiled.f, strict: relation.strict, source: sides[i]!.text.trim() };
    const lower = i < yIndex ? relation.dir === "<" : relation.dir === ">";
    if (lower) inequality.lower = bound;
    else inequality.upper = bound;
  }
  return { ok: true, inequality };
}
