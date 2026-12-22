import { parseScene, type Scene, type SceneInput } from "@bluegraph/core";

/** The scene the app starts with: one parabola, and a slider that opens and closes it. */
export function exampleScene(): Scene {
  return parsed({
    view: { xMin: -10, xMax: 10, yMin: -7, yMax: 7 },
    items: [
      { id: "a", kind: "parameter", name: "a", value: 1, min: -3, max: 3 },
      { id: "parabola", kind: "function", expr: "a*x^2", color: "#1f5fbf" },
    ],
  });
}

/** The scene the app shows when the student first switches to 3D. */
export function example3dScene(): Scene {
  return parsed({
    dimension: "3d",
    box: { xMin: -4, xMax: 4, yMin: -4, yMax: 4, zMin: -4, zMax: 4 },
    items: [{ id: "waves", kind: "surface", expr: "sin(x) * cos(y)", color: "#1f5fbf" }],
  });
}

function parsed(input: SceneInput): Scene {
  const result = parseScene(input);
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.scene;
}
