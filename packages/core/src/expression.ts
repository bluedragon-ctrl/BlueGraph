/**
 * Expression parsing and evaluation.
 *
 * mathjs parses the text; the syntax tree is then checked against a small,
 * school-sized language and compiled into plain JavaScript closures. The
 * closures use real-number semantics: anything undefined (sqrt(-1), ln(0),
 * 1/0) evaluates to NaN or ±Infinity, which the sampler treats as a gap.
 *
 * Notation (English): decimal point, `^` for powers, implicit multiplication
 * (`2x`, `3sin(x)`), `ln` = natural log, `log` = base 10, `log(x, b)` = base b,
 * trigonometry in radians.
 */
import { parse, type MathNode } from "mathjs";

/** A problem with the text, with a character range in the original input for highlighting. */
export interface ExpressionError {
  message: string;
  /** Index of the first character of the problem in the original text. */
  start: number;
  /** Index after the last character of the problem (equal to `start` for a position). */
  end: number;
  /** A one-letter name the expression uses that is not defined: adding a parameter (a slider) with this name may fix it. */
  missing?: string;
  /** Text to put in place of `start` … `end` that, with the missing parameter, makes the expression valid ("k*x" for "kx"). */
  fix?: string;
}

/** A checked, compiled expression. */
export interface CompiledExpression {
  /** The text it was compiled from. */
  readonly source: string;
  /** The variable names, in the order `evaluate` takes their values. */
  readonly variables: readonly string[];
  /** Evaluates with the variables' values in the order of `variables`. NaN or ±Infinity where undefined. */
  evaluate(values: ArrayLike<number>): number;
}

export type CompileResult =
  | { ok: true; expression: CompiledExpression }
  | { ok: false; error: ExpressionError };

export interface CompileOptions {
  /** Allowed variable names (default `["x"]`). */
  variables?: readonly string[];
}

type Fn = (...args: number[]) => number;

interface FunctionDef {
  minArgs: number;
  maxArgs: number;
  fn: Fn;
}

const one = (fn: (x: number) => number): FunctionDef => ({ minArgs: 1, maxArgs: 1, fn: fn as Fn });

/** The functions an expression may use. */
const FUNCTIONS: Record<string, FunctionDef> = {
  sin: one(Math.sin),
  cos: one(Math.cos),
  tan: one(Math.tan),
  cot: one((x) => 1 / Math.tan(x)),
  sec: one((x) => 1 / Math.cos(x)),
  csc: one((x) => 1 / Math.sin(x)),
  asin: one(Math.asin),
  acos: one(Math.acos),
  atan: one(Math.atan),
  acot: one((x) => Math.PI / 2 - Math.atan(x)),
  arcsin: one(Math.asin),
  arccos: one(Math.acos),
  arctan: one(Math.atan),
  arccot: one((x) => Math.PI / 2 - Math.atan(x)),
  sinh: one(Math.sinh),
  cosh: one(Math.cosh),
  tanh: one(Math.tanh),
  sqrt: one(Math.sqrt),
  cbrt: one(Math.cbrt),
  abs: one(Math.abs),
  exp: one(Math.exp),
  ln: one(Math.log),
  log: { minArgs: 1, maxArgs: 2, fn: (x: number, base?: number) => (base === undefined ? Math.log10(x) : Math.log(x) / Math.log(base)) },
  floor: one(Math.floor),
  ceil: one(Math.ceil),
  round: one(Math.round),
  sign: one(Math.sign),
  min: { minArgs: 2, maxArgs: Infinity, fn: Math.min },
  max: { minArgs: 2, maxArgs: Infinity, fn: Math.max },
};

/** Named constants. */
const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E };

/** Common names from other notations, with the name to use instead. */
const HINTS: Record<string, string> = {
  tg: "tan",
  cotg: "cot",
  cotan: "cot",
  ctg: "cot",
  arctg: "atan",
  arccotg: "acot",
  sen: "sin",
  lg: "log",
  log10: "log",
  root: "sqrt",
  PI: "pi",
  Pi: "pi",
};

/**
 * Looks `name` up in one of the tables above. Only the table's own entries
 * count: a typed name such as `toString` or `constructor` must not find
 * Object.prototype's members.
 */
function lookup<T>(table: Record<string, T>, name: string): T | undefined {
  return Object.hasOwn(table, name) ? table[name] : undefined;
}

/** Supported functions, for help texts. */
export const EXPRESSION_FUNCTIONS: readonly string[] = Object.keys(FUNCTIONS);

/** Thrown inside the checker; turned into an ExpressionError. */
class CheckError extends Error {
  constructor(
    message: string,
    readonly token?: string,
    /** A parameter name that would make the expression valid. */
    readonly missing?: string,
    /** Replacement for the token that makes the expression valid (once `missing` exists). */
    readonly fix?: string,
  ) {
    super(message);
  }
}

/**
 * Turns typographic characters into ASCII and remembers, for every character of
 * the result, where it came from in the original text.
 */
function normalize(source: string): { text: string; origin: number[]; bar?: ExpressionError } {
  const REPLACE: Record<string, string> = {
    "×": "*",
    "·": "*",
    "⋅": "*",
    "÷": "/",
    "−": "-",
    "–": "-",
    "π": " pi ", // spaced, so 2πx reads as 2 pi x
    "²": "^2",
    "³": "^3",
  };
  let text = "";
  const origin: number[] = [];
  for (let i = 0; i < source.length; i++) {
    const out = REPLACE[source[i]] ?? source[i];
    text += out;
    for (let k = 0; k < out.length; k++) origin.push(i);
  }
  origin.push(source.length);
  return absoluteBars(text, origin);
}

/**
 * Rewrites absolute value bars, `|x - 1|`, as `abs(x - 1)` (mathjs reads `|`
 * as a bitwise or). A bar closes the innermost open bar when it follows
 * something that ends a value (a name, a number, `)` or a closing bar);
 * otherwise it opens one, so `||x| - 1|` and `2|x|` work. `origin` is mapped
 * along. An unmatched bar is reported as an error at that bar.
 */
function absoluteBars(input: string, inputOrigin: number[]): { text: string; origin: number[]; bar?: ExpressionError } {
  if (!input.includes("|")) return { text: input, origin: inputOrigin };
  let text = "";
  const origin: number[] = [];
  // Open "(" and "|", with the index of the source character.
  const stack: { kind: "(" | "|"; at: number }[] = [];
  let endsValue = false;
  const emit = (out: string, from: number) => {
    text += out;
    for (let k = 0; k < out.length; k++) origin.push(from);
  };
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    const at = inputOrigin[i];
    if (c === "|") {
      const top = stack[stack.length - 1];
      if (endsValue && top?.kind === "|") {
        stack.pop();
        emit(")", at);
        endsValue = true;
      } else {
        stack.push({ kind: "|", at });
        emit("abs(", at);
        endsValue = false;
      }
      continue;
    }
    if (c === "(") stack.push({ kind: "(", at });
    else if (c === ")") {
      const top = stack[stack.length - 1];
      if (top?.kind === "|") return { text, origin, bar: { message: "This | has no closing |.", start: top.at, end: top.at + 1 } };
      stack.pop();
    }
    emit(c, at);
    if (!/\s/.test(c)) endsValue = /[A-Za-z0-9_.)]/.test(c);
  }
  origin.push(inputOrigin[input.length]);
  const open = [...stack].reverse().find((s) => s.kind === "|");
  if (open) return { text, origin, bar: { message: "This | has no closing |.", start: open.at, end: open.at + 1 } };
  return { text, origin };
}

/** Accepts `y = ...` and `f(x) = ...` and returns where the right-hand side starts. */
function rightHandSideStart(text: string, variables: readonly string[]): number {
  // A function of x and y (a surface) may start with `z =` or `f(x, y) =`.
  const m = variables.includes("y")
    ? /^\s*(?:z|[a-zA-Z]\s*\(\s*x\s*,\s*y\s*\))\s*=(?!=)/.exec(text)
    : /^\s*(?:y|[a-zA-Z]\s*\(\s*x\s*\))\s*=(?!=)/.exec(text);
  return m ? m[0].length : 0;
}

/** Checks characters, commas and parentheses before mathjs sees the text, for clearer messages. */
function precheck(text: string, from: number): { message: string; at: number; length: number } | null {
  if (text.slice(from).trim() === "") return { message: "Type an expression, for example x^2.", at: from, length: 0 };
  const stack: number[] = [];
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (c === "(") stack.push(i);
    else if (c === ")") {
      if (stack.length === 0) return { message: "This ) has no matching (.", at: i, length: 1 };
      stack.pop();
    } else if (c === ",") {
      if (stack.length === 0) {
        const decimal = /\d/.test(text[i - 1] ?? "") && /\d/.test(text[i + 1] ?? "");
        return {
          message: decimal ? "Use a decimal point, for example 2.5, not a comma." : "A comma can only separate the arguments of a function, as in log(x, 2).",
          at: i,
          length: 1,
        };
      }
    } else if (c === "=" || c === "<" || c === ">") {
      return { message: "Write only the right-hand side, for example x^2 instead of y = x^2.", at: i, length: 1 };
    } else if (!/[A-Za-z0-9_.+\-*/^\s]/.test(c)) {
      return { message: `The character "${c}" can't be used here.`, at: i, length: 1 };
    }
  }
  if (stack.length > 0) return { message: "A closing parenthesis ) is missing.", at: stack[stack.length - 1], length: 1 };
  return null;
}

/** Rewrites mathjs parse errors in plain words. */
function friendlyParseMessage(raw: string): string {
  const message = raw.replace(/\s*\(char \d+\)\s*$/, "");
  if (message.startsWith("Unexpected end of expression")) return "The expression is incomplete.";
  if (message.startsWith("Value expected")) return "A number or x is missing here.";
  if (message.startsWith("Parenthesis ) expected")) return "A closing parenthesis ) is missing.";
  const op = /^Unexpected operator (.+)$/.exec(message);
  if (op) return `Unexpected "${op[1]}".`;
  const part = /^Unexpected part "(.+)"$/.exec(message);
  if (part) return `Can't read "${part[1]}".`;
  return "Can't read this expression.";
}

/** If `name` is made of known names stuck together (`ex`, `xpi`), the product to write instead. */
function splitIntoKnownNames(name: string, known: readonly string[]): string | null {
  const sorted = [...known].sort((a, b) => b.length - a.length);
  const parts: string[] = [];
  let rest = name;
  while (rest.length > 0) {
    const hit = sorted.find((k) => rest.startsWith(k));
    if (!hit) return null;
    parts.push(hit);
    rest = rest.slice(hit.length);
  }
  return parts.length > 1 ? parts.join("*") : null;
}

/**
 * Splits `name` into known names (variables, constants) and one new letter
 * that could be a parameter: "kx" → k*x with letter k. Null if no single new
 * letter does it.
 */
function splitWithNewParameter(name: string, variables: readonly string[]): { product: string; letter: string } | null {
  const known = [...variables, ...Object.keys(CONSTANTS)];
  for (const letter of new Set(name)) {
    if (!isParameterName(letter) || known.includes(letter)) continue;
    const product = name === letter ? letter : splitIntoKnownNames(name, [...known, letter]);
    if (product) return { product, letter };
  }
  return null;
}

type Eval = (values: ArrayLike<number>) => number;

function compileNode(node: MathNode, variables: readonly string[]): Eval {
  switch (node.type) {
    case "ConstantNode": {
      const value = (node as unknown as { value: unknown }).value;
      if (typeof value !== "number") throw new CheckError("Only numbers can be used here.");
      return () => value;
    }
    case "ParenthesisNode":
      return compileNode((node as unknown as { content: MathNode }).content, variables);
    case "SymbolNode": {
      const name = (node as unknown as { name: string }).name;
      const index = variables.indexOf(name);
      if (index >= 0) return (v) => v[index];
      const constant = lookup(CONSTANTS, name);
      if (constant !== undefined) return () => constant;
      if (lookup(FUNCTIONS, name)) throw new CheckError(`Write ${name}(x) with parentheses.`, name);
      const hint = lookup(HINTS, name);
      if (hint) throw new CheckError(`Unknown name "${name}". Did you mean ${hint}?`, name);
      const split = splitIntoKnownNames(name, [...variables, ...Object.keys(CONSTANTS)]);
      if (split) throw new CheckError(`Unknown name "${name}". Did you mean ${split}?`, name);
      if (name === "y" && !variables.includes("y")) {
        throw new CheckError("Use x here: write only the right-hand side of y = ...", name);
      }
      if (isParameterName(name)) {
        throw new CheckError(`Unknown name "${name}". Use ${variables.join(", ")}, pi, e or a function such as sin(x), or add a slider ${name}.`, name, name);
      }
      // "kx" without a parameter k: a new parameter would make it k*x.
      const glued = splitWithNewParameter(name, variables);
      if (glued && glued.product.includes("*")) {
        throw new CheckError(`Unknown name "${name}". Did you mean ${glued.product}? There is no slider ${glued.letter} yet.`, name, glued.letter, glued.product);
      }
      throw new CheckError(`Unknown name "${name}". Use ${variables.join(", ")}, pi, e or a function such as sin(x).`, name);
    }
    case "OperatorNode": {
      const op = node as unknown as { op: string; fn: string; args: MathNode[] };
      const args = op.args.map((a) => compileNode(a, variables));
      if (args.length === 1) {
        const [a] = args;
        if (op.fn === "unaryMinus") return (v) => -a(v);
        if (op.fn === "unaryPlus") return a;
      } else if (args.length === 2) {
        const [a, b] = args;
        switch (op.fn) {
          case "add":
            return (v) => a(v) + b(v);
          case "subtract":
            return (v) => a(v) - b(v);
          case "multiply":
            return (v) => a(v) * b(v);
          case "divide":
            return (v) => a(v) / b(v);
          case "pow":
            return (v) => Math.pow(a(v), b(v));
        }
      }
      throw new CheckError(`The operator "${op.op}" can't be used here.`, op.op);
    }
    case "FunctionNode": {
      const fnNode = node as unknown as { fn: MathNode; args: MathNode[] };
      if (fnNode.fn.type !== "SymbolNode") throw new CheckError("Can't read this expression.");
      const name = (fnNode.fn as unknown as { name: string }).name;
      const def = lookup(FUNCTIONS, name);
      if (!def) {
        if (variables.includes(name) || lookup(CONSTANTS, name) !== undefined) {
          throw new CheckError(`${name} is not a function. Write ${name}*( ... ) to multiply.`, name);
        }
        if (isParameterName(name)) {
          throw new CheckError(`Unknown name "${name}". There is no slider ${name} yet; to multiply, write ${name}*( ... ).`, name, name, `${name}*`);
        }
        const hint = lookup(HINTS, name);
        if (hint) throw new CheckError(`Unknown function "${name}". Did you mean ${hint}?`, name);
        // "ksin(x)": k*sin(x) was meant; without a parameter k, a new one would make it valid.
        for (const fn of Object.keys(FUNCTIONS).sort((a, b) => b.length - a.length)) {
          if (fn.length >= name.length || !name.endsWith(fn)) continue;
          const prefix = name.slice(0, -fn.length);
          const known = [...variables, ...Object.keys(CONSTANTS)].includes(prefix) ? prefix : splitIntoKnownNames(prefix, [...variables, ...Object.keys(CONSTANTS)]);
          if (known) throw new CheckError(`Unknown function "${name}". Did you mean ${known}*${fn}( ... )?`, name);
          const glued = splitWithNewParameter(prefix, variables);
          if (glued) {
            const fix = `${glued.product}*${fn}`;
            throw new CheckError(`Unknown function "${name}". Did you mean ${fix}( ... )? There is no slider ${glued.letter} yet.`, name, glued.letter, fix);
          }
        }
        throw new CheckError(`Unknown function "${name}".`, name);
      }
      const n = fnNode.args.length;
      if (n < def.minArgs || n > def.maxArgs) {
        const wanted =
          def.minArgs === def.maxArgs
            ? `${def.minArgs} argument${def.minArgs === 1 ? "" : "s"}`
            : def.maxArgs === Infinity
              ? `at least ${def.minArgs} arguments`
              : `${def.minArgs} or ${def.maxArgs} arguments`;
        throw new CheckError(`${name} takes ${wanted}.`, name);
      }
      const args = fnNode.args.map((a) => compileNode(a, variables));
      const fn = def.fn;
      if (args.length === 1) {
        const [a] = args;
        return (v) => fn(a(v));
      }
      if (args.length === 2) {
        const [a, b] = args;
        return (v) => fn(a(v), b(v));
      }
      return (v) => fn(...args.map((a) => a(v)));
    }
    default:
      throw new CheckError("This kind of expression is not supported.");
  }
}

/** Finds `token` in the text (as a whole word if it is a name) to highlight it. */
function locate(text: string, from: number, token: string | undefined): { at: number; length: number } {
  if (token) {
    const word = /^[A-Za-z_]\w*$/.test(token);
    const re = new RegExp(word ? `(?<![A-Za-z0-9_])${token}(?![A-Za-z0-9_])` : token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const m = re.exec(text.slice(from));
    if (m) return { at: from + m.index, length: token.length };
  }
  return { at: from, length: text.length - from };
}

/** Parses, checks and compiles an expression. Never throws. */
export function compileExpression(source: string, options: CompileOptions = {}): CompileResult {
  const variables = options.variables ?? ["x"];
  const { text, origin, bar } = normalize(source);
  if (bar) return { ok: false, error: bar };
  const fail = (message: string, at: number, length: number, missing?: string, fix?: string): CompileResult => ({
    ok: false,
    error: {
      message,
      start: origin[at],
      end: length > 0 ? origin[at + length - 1] + 1 : origin[at],
      ...(missing !== undefined ? { missing } : {}),
      ...(fix !== undefined ? { fix } : {}),
    },
  });

  const from = rightHandSideStart(text, variables);
  const pre = precheck(text, from);
  if (pre) return fail(pre.message, pre.at, pre.length);

  let tree: MathNode;
  try {
    tree = parse(text.slice(from));
  } catch (e) {
    const err = e as { message?: string; char?: number };
    const at = Math.min(text.length, from + Math.max(0, (err.char ?? 1) - 1));
    return fail(friendlyParseMessage(err.message ?? ""), at, at < text.length ? 1 : 0);
  }

  let run: Eval;
  try {
    run = compileNode(tree, variables);
  } catch (e) {
    if (!(e instanceof CheckError)) return fail("Can't read this expression.", from, text.length - from);
    const { at, length } = locate(text, from, e.token);
    return fail(e.message, at, length, e.missing, e.fix);
  }
  return { ok: true, expression: { source, variables, evaluate: run } };
}

/** Values of the scene's parameters by name (`a`, `b`, …), which expressions may use next to x. */
export type Params = Readonly<Record<string, number>>;

/** Names a parameter may have: one letter, but not x, y, z (axes) or e (Euler's number). */
export function isParameterName(name: string): boolean {
  return /^[A-Za-z]$/.test(name) && !["x", "y", "z", "e"].includes(name);
}

/** Why `name` cannot be a parameter's name, or null if it can. */
export function parameterNameProblem(name: string): string | null {
  if (isParameterName(name)) return null;
  if (name === "x" || name === "y" || name === "z") return `"${name}" is an axis; choose another letter.`;
  if (name === "e") return `"e" is Euler's number; choose another letter.`;
  return "A parameter is named with one letter, such as a, b or k.";
}

/**
 * Compiles a function of x that may also use the parameters in `params` (their
 * values are read when the function is compiled). Returns the function
 * `x => y` (NaN or ±Infinity where undefined) or the error.
 */
export function compileFunction(source: string, params: Params = {}): { ok: true; f: (x: number) => number } | { ok: false; error: ExpressionError } {
  const names = Object.keys(params).filter((n) => n !== "x");
  const result = compileExpression(source, { variables: ["x", ...names] });
  if (!result.ok) return result;
  const values = [0, ...names.map((n) => params[n]!)];
  const { evaluate } = result.expression;
  return {
    ok: true,
    f: (x) => {
      values[0] = x;
      return evaluate(values);
    },
  };
}

/** Compiles an expression without x, such as `pi/2` or `2a + 1` with a parameter a, and returns its value. */
export function evaluateConstant(source: string, params: Params = {}): { ok: true; value: number } | { ok: false; error: ExpressionError } {
  const names = Object.keys(params).filter((n) => n !== "x");
  const result = compileExpression(source, { variables: names });
  if (!result.ok) return result;
  return { ok: true, value: result.expression.evaluate(names.map((n) => params[n]!)) };
}

/** Compiles an expression in the variables `vars` (plus the parameters) and returns a function of their values. */
export function compileWith(
  source: string,
  vars: readonly string[],
  params: Params = {},
): { ok: true; f: (...values: number[]) => number } | { ok: false; error: ExpressionError } {
  const names = Object.keys(params).filter((n) => !vars.includes(n));
  const result = compileExpression(source, { variables: [...vars, ...names] });
  if (!result.ok) return result;
  const values = [...vars.map(() => 0), ...names.map((n) => params[n]!)];
  const { evaluate } = result.expression;
  return {
    ok: true,
    f: (...args) => {
      for (let i = 0; i < vars.length; i++) values[i] = args[i]!;
      return evaluate(values);
    },
  };
}
