import { describe, expect, it } from "vitest";
import { parseInequality, type ParsedInequality } from "./inequality.js";

function parsed(text: string): ParsedInequality {
  const r = parseInequality(text);
  if (!r.ok) throw new Error(r.error.message);
  return r.inequality;
}

/** The bounds at x as [lower, strict, upper, strict] (null for an open side). */
function at(text: string, x: number) {
  const { lower, upper } = parsed(text);
  return [lower ? lower.f(x) : null, lower?.strict ?? null, upper ? upper.f(x) : null, upper?.strict ?? null];
}

function error(text: string) {
  const r = parseInequality(text);
  if (r.ok) throw new Error(`"${text}" parsed`);
  return { message: r.error.message, marked: text.slice(r.error.start, r.error.end) };
}

describe("parseInequality", () => {
  it("reads y above and below a graph, strict or not", () => {
    expect(at("y > 2x + 1", 1)).toEqual([3, true, null, null]);
    expect(at("y >= 2x + 1", 1)).toEqual([3, false, null, null]);
    expect(at("y < x^2", 3)).toEqual([null, null, 9, true]);
    expect(at("y <= x^2", 3)).toEqual([null, null, 9, false]);
    expect(at("y ≤ x", 2)).toEqual([null, null, 2, false]);
    expect(at("y ≥ x", 2)).toEqual([2, false, null, null]);
    expect(at("y => x", 2)).toEqual([2, false, null, null]);
    expect(at("y > |x - 1|", -2)).toEqual([3, true, null, null]);
    expect(at("|x| <= y", -2)).toEqual([2, false, null, null]);
  });

  it("reads y on the right-hand side", () => {
    expect(at("2x + 1 < y", 1)).toEqual([3, true, null, null]);
    expect(at("x^2 >= y", 2)).toEqual([null, null, 4, false]);
  });

  it("reads double inequalities either way round", () => {
    expect(at("x^2 < y <= x + 2", 1)).toEqual([1, true, 3, false]);
    expect(at("x + 2 >= y > x^2", 1)).toEqual([1, true, 3, false]);
    expect(at("0 < y < sqrt(x)", 4)).toEqual([0, true, 2, true]);
  });

  it("keeps the bound texts", () => {
    expect(parsed(" x^2 < y < x + 2 ").lower!.source).toBe("x^2");
    expect(parsed(" x^2 < y < x + 2 ").upper!.source).toBe("x + 2");
  });

  it("explains mistakes and marks where they are", () => {
    expect(error("").message).toMatch(/Type an inequality/);
    expect(error("2x + 1")).toMatchObject({ marked: "2x + 1" });
    expect(error("y = 2x").message).toMatch(/equation/);
    expect(error("y = 2x").marked).toBe("=");
    expect(error("x > 2").message).toMatch(/y alone/);
    expect(error("y > y^2").message).toMatch(/y alone/);
    expect(error("1 < x < 2").message).toMatch(/y in the middle/);
    expect(error("0 < y > x")).toMatchObject({ marked: ">" });
    expect(error("0 < y < x < 3").marked).toBe("<");
    expect(error("y > ").message).toMatch(/missing/);
    expect(error("y > 2*(x")).toMatchObject({ message: "A closing parenthesis ) is missing.", marked: "(" });
    expect(error("y > sinx").marked).toBe("sinx");
  });
});
