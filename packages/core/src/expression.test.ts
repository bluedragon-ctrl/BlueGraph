import { describe, expect, it } from "vitest";
import { compileExpression, compileFunction } from "./expression.js";

function f(source: string): (x: number) => number {
  const r = compileFunction(source);
  if (!r.ok) throw new Error(`${source}: ${r.error.message}`);
  return r.f;
}

function error(source: string) {
  const r = compileFunction(source);
  if (r.ok) throw new Error(`${source} should not compile`);
  return r.error;
}

describe("compileFunction: values", () => {
  it.each([
    ["x^2", 3, 9],
    ["2x + 1", 4, 9],
    ["3x^2 - 2x + 1", 2, 9],
    ["-x^2", 3, -9],
    ["2^-x", 1, 0.5],
    ["1/x", 4, 0.25],
    ["sqrt(x)", 9, 3],
    ["abs(x - 5)", 2, 3],
    ["|x - 5|", 2, 3],
    ["2|x|", -3, 6],
    ["|x|^2 + 1", -2, 5],
    ["||x| - 3|", -1, 2],
    ["|sin(x)| * |x - 1|", -Math.PI / 2, 1 + Math.PI / 2],
    ["| -x |", 4, 4],
    ["ln(e^x)", 2.5, 2.5],
    ["log(1000)", 0, 3],
    ["log(x, 2)", 8, 3],
    ["exp(0)", 0, 1],
    ["cbrt(x)", -8, -2],
    ["2.5x", 2, 5],
    ["2pi x", 1, 2 * Math.PI],
    ["2πx", 1, 2 * Math.PI],
    ["sin(πx)", 0.5, 1],
    ["sin(50x)", 0.01, Math.sin(0.5)],
    ["3sin(x)cos(x)", 1, 3 * Math.sin(1) * Math.cos(1)],
    ["min(x, 2)", 5, 2],
    ["floor(x)", 2.7, 2],
  ])("%s at x = %d is %d", (source, x, y) => {
    expect(f(source)(x)).toBeCloseTo(y, 12);
  });

  it("evaluates trigonometry in radians, with cot, sec, csc and inverses", () => {
    expect(f("sin(x)")(Math.PI / 2)).toBeCloseTo(1, 12);
    expect(f("tan(x)")(Math.PI / 4)).toBeCloseTo(1, 12);
    expect(f("cot(x)")(Math.PI / 4)).toBeCloseTo(1, 12);
    expect(f("sec(x)")(0)).toBeCloseTo(1, 12);
    expect(f("csc(x)")(Math.PI / 2)).toBeCloseTo(1, 12);
    expect(f("arcsin(x)")(1)).toBeCloseTo(Math.PI / 2, 12);
    expect(f("acot(x)")(1)).toBeCloseTo(Math.PI / 4, 12);
  });

  it("accepts y = ... and f(x) = ...", () => {
    expect(f("y = x^2")(3)).toBe(9);
    expect(f("f(x) = 2x")(3)).toBe(6);
  });

  it("accepts typographic characters", () => {
    expect(f("2·x − 1")(3)).toBe(5);
    expect(f("x²")(3)).toBe(9);
    expect(f("π")(0)).toBeCloseTo(Math.PI, 12);
  });

  it("returns NaN or ±Infinity where the function is undefined", () => {
    expect(f("sqrt(x)")(-1)).toBeNaN();
    expect(f("ln(x)")(-1)).toBeNaN();
    expect(f("ln(x)")(0)).toBe(-Infinity);
    expect(Number.isFinite(f("1/x")(0))).toBe(false);
    expect(f("asin(x)")(2)).toBeNaN();
  });

  it("compiles with other variables", () => {
    const r = compileExpression("a x^2 + b", { variables: ["x", "a", "b"] });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.expression.evaluate([2, 3, 1])).toBe(13);
  });
});

describe("compileFunction: friendly errors", () => {
  it("rejects empty input", () => {
    expect(error("  ").message).toMatch(/Type an expression/);
  });

  it("explains a decimal comma", () => {
    const e = error("2,5x");
    expect(e.message).toMatch(/decimal point/);
    expect([e.start, e.end]).toEqual([1, 2]);
  });

  it("finds unbalanced parentheses", () => {
    expect(error("sin(x").message).toMatch(/closing parenthesis/);
    const e = error("x + 1)");
    expect(e.message).toMatch(/no matching/);
    expect(e.start).toBe(5);
  });

  it("reports incomplete expressions", () => {
    expect(error("x +").message).toMatch(/incomplete/);
    expect(error("*x").message).toMatch(/missing/);
  });

  it("names unknown names and points at them", () => {
    const e = error("x + k");
    expect(e.message).toMatch(/Unknown name "k"/);
    expect([e.start, e.end]).toEqual([4, 5]);
  });

  it("names a missing one-letter parameter", () => {
    expect(error("k*x^2").missing).toBe("k");
    expect(error("k*x^2").message).toMatch(/add a slider k/);
    expect(error("x + y").missing).toBeUndefined();
    expect(error("x + foo").missing).toBeUndefined();
  });

  it("finds a missing parameter glued to known names", () => {
    const e = error("kx + 1");
    expect(e.message).toMatch(/Did you mean k\*x\? There is no slider k yet/);
    expect(e.missing).toBe("k");
    expect([e.start, e.end]).toEqual([0, 2]);
    expect(error("2abx").missing).toBeUndefined();
  });

  it("finds a missing parameter in front of a function or parentheses", () => {
    expect(error("ksin(x)").message).toMatch(/Did you mean k\*sin\( \.\.\. \)\? There is no slider k yet/);
    expect(error("ksin(x)").missing).toBe("k");
    expect(error("kxcos(x)").missing).toBe("k");
    expect(error("k(x + 1)").message).toMatch(/write k\*\( \.\.\. \)/);
    expect(error("k(x + 1)").missing).toBe("k");
    expect(error("foo(x)").missing).toBeUndefined();
  });

  it("tells how to write the expression once the parameter exists", () => {
    expect(error("k*x").fix).toBeUndefined();
    expect(error("kx + 1").fix).toBe("k*x");
    expect(error("ksin(x)").fix).toBe("k*sin");
    expect(error("k(x + 1)").fix).toBe("k*");
    expect(error("kxcos(x)").fix).toBe("k*x*cos");
  });

  it("suggests multiplication for a known name glued to a function", () => {
    const e = compileFunction("ksin(x)", { k: 2 });
    expect(e.ok).toBe(false);
    if (e.ok) return;
    expect(e.error.message).toMatch(/Did you mean k\*sin\( \.\.\. \)\?$/);
    expect(e.error.missing).toBeUndefined();
    expect(error("xsin(x)").message).toMatch(/Did you mean x\*sin/);
  });

  it("suggests multiplication for glued names", () => {
    expect(error("ex").message).toMatch(/e\*x/);
    expect(error("xpi").message).toMatch(/x\*pi/);
  });

  it("asks for parentheses after a function name", () => {
    expect(error("sin x").message).toMatch(/sin\(x\) with parentheses/);
  });

  it("suggests English names for other notations", () => {
    expect(error("tg(x)").message).toMatch(/Did you mean tan/);
    expect(error("cotg(x)").message).toMatch(/Did you mean cot/);
  });

  it("rejects unknown functions and wrong argument counts", () => {
    expect(error("foo(x)").message).toMatch(/Unknown function "foo"/);
    expect(error("sin(x, 2)").message).toMatch(/sin takes 1 argument/);
    expect(error("log()").message).toMatch(/log takes 1 or 2 arguments/);
  });

  it("does not take Object.prototype members for functions, constants or hints", () => {
    for (const name of ["toString", "valueOf", "constructor", "hasOwnProperty", "__proto__", "isPrototypeOf"]) {
      expect(error(`${name}(x)`).message).toMatch(/Unknown function/);
      expect(error(`x + ${name}`).message).toMatch(/Unknown name/);
    }
  });

  it("explains that x is not a function", () => {
    expect(error("x(x + 1)").message).toMatch(/x is not a function/);
  });

  it("rejects equations, y and unsupported characters", () => {
    expect(error("x = 2").message).toMatch(/right-hand side/);
    expect(error("x + y").message).toMatch(/Use x here/);
    expect(error("x!").message).toMatch(/character "!"/);
    expect(error("[1, 2]").message).toMatch(/character "\["/);
  });

  it("points at an absolute value bar without its partner", () => {
    const e = error("2 + |x - 1");
    expect(e.message).toMatch(/no closing \|/);
    expect([e.start, e.end]).toEqual([4, 5]);
    expect(error("(|x) + 1").message).toMatch(/no closing \|/);
  });

  it("maps positions back through absolute value bars", () => {
    const e = error("|x| + k");
    expect(e.message).toMatch(/Unknown name "k"/);
    expect([e.start, e.end]).toEqual([6, 7]);
  });

  it("maps positions back through typographic replacements", () => {
    const e = error("π + k");
    expect([e.start, e.end]).toEqual([4, 5]);
  });

  it("never throws on odd input", () => {
    for (const s of ["", "(", ")", "^", "..", "2..5", "x^", "sin(", "e^", "1e", "x x x", "((((x", "\u0000", "a".repeat(500)]) {
      expect(() => compileFunction(s)).not.toThrow();
    }
  });
});
