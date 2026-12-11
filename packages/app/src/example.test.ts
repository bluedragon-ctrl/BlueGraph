import { describe, expect, it } from "vitest";
import { exampleScene } from "./example.js";

describe("exampleScene", () => {
  it("holds x^2, sin(x) and 1/x", () => {
    expect(exampleScene().items.map((i) => i.expr)).toEqual(["x^2", "sin(x)", "1/x"]);
  });
});
