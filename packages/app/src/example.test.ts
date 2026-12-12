import { describe, expect, it } from "vitest";
import { exampleScene } from "./example.js";

describe("exampleScene", () => {
  it("holds x^2, sin(x) and 1/x, and the area under one arch of sin(x)", () => {
    expect(exampleScene().items.map((i) => (i.kind === "function" ? i.expr : i.kind === "region" ? (i.shape === "between" ? `${i.g} … ${i.fId ?? i.f}` : i.inequality) : i.kind))).toEqual([
      "x^2",
      "sin(x)",
      "1/x",
      "0 … sine",
    ]);
  });
});
