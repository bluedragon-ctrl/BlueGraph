import { parseScene, type Scene, type SceneInput } from "@bluegraph/core";

/** The scene the app starts with. */
export function exampleScene(): Scene {
  return parsed({
    view: { xMin: -10, xMax: 10, yMin: -7, yMax: 7 },
    items: [
      { id: "parabola", kind: "function", expr: "x^2", color: "#1f5fbf" },
      { id: "sine", kind: "function", expr: "sin(x)", color: "#c0392b" },
      { id: "hyperbola", kind: "function", expr: "1/x", color: "#2e8b57" },
      // The area under one arch of the sine curve.
      { id: "area", kind: "region", shape: "between", fId: "sine", domain: { min: 0, max: Math.PI }, color: "#c0392b" },
    ],
  });
}

/** The scene the app shows when the student first switches to 3D. */
export function example3dScene(): Scene {
  return parsed({
    dimension: "3d",
    box: { xMin: -4, xMax: 4, yMin: -4, yMax: 4, zMin: -2, zMax: 2 },
    items: [{ id: "waves", kind: "surface", expr: "sin(x) * cos(y)", color: "#1f5fbf" }],
  });
}

function parsed(input: SceneInput): Scene {
  const result = parseScene(input);
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.scene;
}
