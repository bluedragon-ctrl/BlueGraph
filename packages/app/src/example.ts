import { parseScene, type Scene } from "@bluegraph/core";

/** The scene the app starts with. */
export function exampleScene(): Scene {
  const parsed = parseScene({
    view: { xMin: -10, xMax: 10, yMin: -7, yMax: 7 },
    items: [
      { id: "parabola", kind: "function", expr: "x^2", color: "#1f5fbf" },
      { id: "sine", kind: "function", expr: "sin(x)", color: "#c0392b" },
      { id: "hyperbola", kind: "function", expr: "1/x", color: "#2e8b57" },
      // The area under one arch of the sine curve.
      { id: "area", kind: "region", shape: "between", f: "sin(x)", domain: { min: 0, max: Math.PI }, color: "#c0392b" },
    ],
  });
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.scene;
}
