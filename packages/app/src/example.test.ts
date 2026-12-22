import { describe, expect, it } from "vitest";
import { exampleScene } from "./example.js";

describe("exampleScene", () => {
  it("holds one parabola and the slider it uses", () => {
    expect(exampleScene().items).toMatchObject([
      { kind: "parameter", name: "a", value: 1 },
      { kind: "function", expr: "a*x^2" },
    ]);
  });
});
