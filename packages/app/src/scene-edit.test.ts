import { createScene, parseScene, type Scene } from "@bluegraph/core";
import { describe, expect, it } from "vitest";
import { PENCIL_COLORS, addFunction, addRegion, nextItemId, removeItem, setNeatness, setPaper, setRegionShape, setView, updateItem } from "./scene-edit.js";

function valid(scene: Scene): Scene {
  const parsed = parseScene(scene);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.scene;
}

describe("scene edits", () => {
  it("adds functions with fresh ids and colours", () => {
    let scene = createScene();
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = addFunction(scene, "x");
      scene = valid(r.scene);
      ids.push(r.id);
    }
    expect(ids).toEqual(["f1", "f2", "f3"]);
    expect(scene.items.map((i) => i.color)).toEqual(PENCIL_COLORS.slice(0, 3));
  });

  it("reuses a free id and skips used colours", () => {
    let scene = addFunction(addFunction(createScene()).scene).scene; // f1 blue, f2 red
    scene = removeItem(scene, "f1");
    expect(nextItemId(scene)).toBe("f1");
    const r = addFunction(scene);
    expect(r.id).toBe("f1");
    expect(r.scene.items.at(-1)!.color).toBe(PENCIL_COLORS[0]);
  });

  it("does not change the input scene", () => {
    const scene = addFunction(createScene(), "x").scene;
    const copy = structuredClone(scene);
    updateItem(scene, "f1", { expr: "x^2", visible: false });
    removeItem(scene, "f1");
    setView(scene, { xMin: 0, xMax: 1, yMin: 0, yMax: 1 });
    expect(scene).toEqual(copy);
  });

  it("returns the same scene when nothing changes", () => {
    const scene = addFunction(createScene(), "x").scene;
    expect(updateItem(scene, "f1", { expr: "x" })).toBe(scene);
    expect(updateItem(scene, "nope", { expr: "x^2" })).toBe(scene);
    expect(removeItem(scene, "nope")).toBe(scene);
    expect(setView(scene, { ...scene.view })).toBe(scene);
  });

  it("updates one item", () => {
    const scene = addFunction(addFunction(createScene(), "x").scene, "1").scene;
    const next = updateItem(scene, "f2", { color: "#123456", visible: false });
    valid(next);
    expect(next.items[1]).toMatchObject({ id: "f2", expr: "1", color: "#123456", visible: false });
    expect(next.items[0]).toBe(scene.items[0]);
  });

  it("refuses unusable views", () => {
    const scene = createScene();
    expect(setView(scene, { xMin: 1, xMax: 0, yMin: 0, yMax: 1 })).toBe(scene);
    expect(setView(scene, { xMin: 0, xMax: 1e-9, yMin: 0, yMax: 1 })).toBe(scene);
    expect(setView(scene, { xMin: 0, xMax: Infinity, yMin: 0, yMax: 1 })).toBe(scene);
    expect(setView(scene, { xMin: -1, xMax: 1, yMin: -2, yMax: 2 }).view).toEqual({ xMin: -1, xMax: 1, yMin: -2, yMax: 2 });
  });

  it("sets neatness (clamped) and paper", () => {
    const scene = createScene();
    expect(setNeatness(scene, 0.3).neatness).toBe(0.3);
    expect(setNeatness(scene, 2).neatness).toBe(1);
    expect(setNeatness(scene, -1).neatness).toBe(0);
    expect(setNeatness(scene, Number.NaN)).toBe(scene);
    expect(setNeatness(scene, scene.neatness)).toBe(scene);
    expect(valid(setPaper(scene, "plain")).paper).toBe("plain");
    expect(setPaper(scene, scene.paper)).toBe(scene);
  });

  describe("regions", () => {
    it("adds a region under the last function, in its colour", () => {
      let scene = addFunction(createScene(), "x^2").scene;
      scene = addFunction(scene, "sin(x)").scene;
      scene = addFunction(scene, "").scene;
      const r = addRegion(scene);
      expect(r.id).toBe("r1");
      expect(valid(r.scene).items.at(-1)).toMatchObject({ id: "r1", kind: "region", shape: "between", f: "sin(x)", g: "0", color: PENCIL_COLORS[1] });
      expect(addRegion(r.scene).id).toBe("r2");
      // Without functions: an empty region in a fresh colour.
      expect(addRegion(createScene()).scene.items[0]).toMatchObject({ f: "", color: PENCIL_COLORS[0] });
    });

    it("updates only the fields a region has", () => {
      const scene = addRegion(addFunction(createScene(), "x").scene).scene;
      const next = updateItem(scene, "r1", { g: "1", style: "smudge", tone: 0.9, domain: { min: 0 } });
      expect(valid(next).items[1]).toMatchObject({ f: "x", g: "1", style: "smudge", tone: 0.9, domain: { min: 0 } });
      // An inequality's text does not belong to a "between" region; a function's expr neither.
      expect(updateItem(scene, "r1", { inequality: "y > 0" })).toBe(scene);
      expect(updateItem(scene, "r1", { expr: "x" } as never)).toBe(scene);
      // null removes the x-range.
      const open = updateItem(next, "r1", { domain: null });
      expect("domain" in open.items[1]!).toBe(false);
      expect(updateItem(open, "r1", { domain: null })).toBe(open);
    });

    it("switches the shape and keeps the bounds", () => {
      const between = updateItem(addRegion(addFunction(createScene(), "x + 2").scene).scene, "r1", { g: "x^2" });
      const ineq = valid(setRegionShape(between, "r1", "inequality"));
      expect(ineq.items[1]).toMatchObject({ shape: "inequality", inequality: "x^2 <= y <= x + 2" });
      expect("f" in ineq.items[1]!).toBe(false);
      const back = valid(setRegionShape(ineq, "r1", "between"));
      expect(back.items[1]).toMatchObject({ shape: "between", f: "x + 2", g: "x^2" });
      // One bound: between it and the x-axis.
      const one = valid(setRegionShape(updateItem(ineq, "r1", { inequality: "y > 2x" }), "r1", "between"));
      expect(one.items[1]).toMatchObject({ f: "2x", g: "0" });
      expect(setRegionShape(ineq, "r1", "inequality")).toBe(ineq);
    });
  });
});
