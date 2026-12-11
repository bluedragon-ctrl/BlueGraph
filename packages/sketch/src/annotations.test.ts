import { createViewTransform, parseScene, sceneParams, type SceneInput } from "@bluegraph/core";
import { describe, expect, it } from "vitest";
import { clipSegment, screenAnnotations } from "./annotations.js";
import { sketchScene } from "./pencil/sketch.js";

const items: SceneInput["items"] = [
  { id: "a", kind: "parameter", name: "a", value: 2 },
  { id: "f1", kind: "function", expr: "a*x" },
  { id: "pt1", kind: "point", x: "1", y: "a", label: "P" },
  { id: "t1", kind: "tangent", f: "a*x", at: "1" },
  { id: "l1", kind: "label", x: 0, y: 0, text: "hi" },
  { id: "bad", kind: "point", x: "b", y: "0" },
  { id: "hid", kind: "label", x: 0, y: 0, text: "no", visible: false },
];
const scene = (() => {
  const p = parseScene({ items });
  if (!p.ok) throw new Error(p.errors.join());
  return p.scene;
})();

describe("annotations", () => {
  it("are placed on the page, with errors for unreadable ones", () => {
    const t = createViewTransform(scene.view, 400, 280);
    const n = screenAnnotations(scene, t, sceneParams(scene));
    expect(n.points).toHaveLength(1);
    expect(n.points[0]!.at).toEqual(t.toScreen(1, 2));
    expect(n.points[0]!.label).not.toBeNull();
    expect(n.tangents).toHaveLength(1);
    expect(n.labels).toHaveLength(1);
    expect(n.errors.map((e) => e.id)).toEqual(["bad"]);
  });

  it("are drawn in pencil, deterministically, and follow the parameter", () => {
    const a = sketchScene(scene, { width: 400, height: 280 });
    expect(a).toEqual(sketchScene(scene, { width: 400, height: 280 }));
    const moved = parseScene({ items: items!.map((i) => (i.kind === "parameter" ? { ...i, value: 3 } : i)) });
    if (!moved.ok) throw new Error("bad");
    expect(sketchScene(moved.scene, { width: 400, height: 280 }).strokes).not.toEqual(a.strokes);
    expect(a.errors.map((e) => e.id)).toEqual(["bad"]);
  });

  it("clips segments to the picture", () => {
    expect(clipSegment([-100, 50], [500, 50], 400, 300)).toEqual([[0, 50], [400, 50]]);
    expect(clipSegment([-100, -100], [-50, -50], 400, 300)).toBeNull();
  });
});
