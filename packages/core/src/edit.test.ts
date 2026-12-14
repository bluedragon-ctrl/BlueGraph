import { describe, expect, it } from "vitest";
import { addItem, itemErrors, itemIdProblem, renameItem, newFunction, newRegion, newTangent, patchItem, removeItem, sameExpr, setRegionShape, updateItem } from "./edit.js";
import { PENCIL_COLORS, nextItemId } from "./naming.js";
import { createScene, parseScene, type FunctionItem, type Item, type Scene } from "./scene.js";

function withFunctions(...exprs: string[]): Scene {
  return exprs.reduce((scene, expr) => addItem(scene, newFunction(scene, { expr })), createScene());
}

function valid(scene: Scene): Scene {
  const parsed = parseScene(scene);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.scene;
}

describe("scene edits", () => {
  it("reuses a free id and skips used colours", () => {
    const scene = removeItem(withFunctions("x", "x"), "f1"); // f2 red is left
    expect(nextItemId(scene)).toBe("f1");
    expect(newFunction(scene)).toMatchObject({ id: "f1", color: PENCIL_COLORS[0] });
  });

  it("updates one item without changing the input scene", () => {
    const scene = withFunctions("x", "1");
    const copy = JSON.parse(JSON.stringify(scene));
    const next = updateItem(scene, "f2", { color: "#123456", visible: false });
    expect(valid(next).items[1]).toMatchObject({ id: "f2", expr: "1", color: "#123456", visible: false });
    expect(next.items[0]).toBe(scene.items[0]);
    expect(scene).toEqual(copy);
  });

  it("returns the same scene when nothing changes", () => {
    const scene = withFunctions("x");
    expect(updateItem(scene, "f1", { expr: "x" })).toBe(scene);
    expect(updateItem(scene, "nope", { expr: "x^2" })).toBe(scene);
    expect(removeItem(scene, "nope")).toBe(scene);
  });

  it("updates only the fields a region has; null removes the x-range", () => {
    const scene = addItem(withFunctions("x"), newRegion(withFunctions("x")));
    const next = updateItem(scene, "r1", { g: "1", style: "smudge", tone: 0.9, domain: { min: 0 } });
    expect(valid(next).items[1]).toMatchObject({ fId: "f1", g: "1", style: "smudge", tone: 0.9, domain: { min: 0 } });
    expect(updateItem(scene, "r1", { expr: "x" })).toBe(scene);
    const open = updateItem(next, "r1", { domain: null });
    expect("domain" in open.items[1]!).toBe(false);
    expect(updateItem(open, "r1", { domain: null })).toBe(open);
  });

  it("turns a region into the other shape and keeps the bounds", () => {
    const between = addItem(createScene(), newRegion(createScene(), { f: "x + 2", g: "x^2" }));
    const ineq = valid(setRegionShape(between, "r1", "inequality"));
    expect(ineq.items[0]).toMatchObject({ shape: "inequality", inequality: "x^2 <= y <= x + 2" });
    expect("f" in ineq.items[0]!).toBe(false);
    expect(valid(setRegionShape(ineq, "r1", "between")).items[0]).toMatchObject({ shape: "between", f: "x + 2", g: "x^2" });
    // One bound: between it and the x-axis.
    const one = valid(setRegionShape(updateItem(ineq, "r1", { inequality: "y > 2x" }), "r1", "between"));
    expect(one.items[0]).toMatchObject({ f: "2x", g: "0" });
    expect(setRegionShape(ineq, "r1", "inequality")).toBe(ineq);
  });

  it("names and colours new items", () => {
    const scene = withFunctions("x", "x^2");
    expect(scene.items.map((i) => [i.id, (i as FunctionItem).color])).toEqual([
      ["f1", PENCIL_COLORS[0]],
      ["f2", PENCIL_COLORS[1]],
    ]);
    expect(newRegion(scene, { inequality: "y > x" })).toMatchObject({ id: "r1", shape: "inequality", color: PENCIL_COLORS[2], style: "hatch", tone: 0.5, angle: 45 });
  });

  it("draws a new region from the function it matches, else the last one", () => {
    const scene = withFunctions("x^2", "x + 2", "");
    expect(newRegion(scene)).toMatchObject({ fId: "f2", f: "", g: "0", color: PENCIL_COLORS[1] });
    expect(newRegion(scene, { fId: "f1", gId: "f2" })).toMatchObject({ fId: "f1", gId: "f2", color: PENCIL_COLORS[0] });
    expect(newRegion(scene, { f: "y = x+2", g: "x ^ 2" })).toMatchObject({ color: PENCIL_COLORS[0] });
    expect(newRegion(scene, { f: "sin(x)" }).color).toBe(PENCIL_COLORS[3]);
    expect(newRegion(createScene())).toMatchObject({ f: "", color: PENCIL_COLORS[0] });
  });

  it("names the graphs of a region by id or by expression, and giving one drops the other", () => {
    const scene = withFunctions("x^2", "x + 2");
    const region = newRegion(scene, { fId: "f1", gId: "f2" });
    const typed = patchItem(region, { f: "sin(x)" });
    expect(typed).toMatchObject({ f: "sin(x)", gId: "f2" });
    expect(typed).not.toHaveProperty("fId");
    expect(patchItem(typed, { fId: "f2", g: "1" })).toMatchObject({ fId: "f2", f: "", g: "1" });
    expect(patchItem(typed, { fId: "f2", g: "1" })).not.toHaveProperty("gId");
    const ineq = patchItem(region, { inequality: "y > x" });
    expect(ineq).toMatchObject({ shape: "inequality", inequality: "y > x" });
    expect(ineq).not.toHaveProperty("fId");
    expect(patchItem(ineq, { fId: "f1" })).toMatchObject({ shape: "between", fId: "f1", f: "", g: "0" });
  });

  it("turns a region of functions into an inequality with their expressions", () => {
    const scene = withFunctions("x^2", "x + 2");
    const withRegion = addItem(scene, newRegion(scene, { fId: "f2", gId: "f1" }));
    expect(valid(setRegionShape(withRegion, "r1", "inequality")).items[2]).toMatchObject({ inequality: "x^2 <= y <= x + 2" });
  });

  it("checks the functions a region or tangent names, and the ends of the x-range", () => {
    const scene = withFunctions("x^2");
    const params = { a: 2 };
    expect(itemErrors(newRegion(scene, { fId: "f1", domain: { min: 0, max: "a" } }), params, scene.items)).toEqual([]);
    expect(itemErrors(newRegion(scene, { fId: "f9" }), params, scene.items).map((e) => [e.field, e.error.message])).toEqual([["fId", 'There is no function with id "f9" (f1 can be used).']]);
    expect(itemErrors(newRegion(scene, { fId: "f1", domain: { max: "b" } }), params, scene.items).map((e) => e.field)).toEqual(["max"]);
    expect(itemErrors(newTangent(scene, { fId: "f1", at: "a" }), params, scene.items)).toEqual([]);
    expect(itemErrors(newTangent(scene, { fId: "nope" }), params, scene.items).map((e) => e.field)).toEqual(["fId"]);
  });

  it("compares expressions without spaces or a leading y =", () => {
    expect(sameExpr("y = x ^ 2", "x^2")).toBe(true);
    expect(sameExpr("x^2", "x^3")).toBe(false);
  });

  it("switches a region's shape when the patch asks for the other one", () => {
    const between = newRegion(createScene(), { f: "x", g: "1", domain: { min: 0 } });
    const ineq = patchItem(between, { inequality: "y > x", tone: 0.8 });
    expect(ineq).toMatchObject({ shape: "inequality", inequality: "y > x", tone: 0.8, domain: { min: 0 } });
    expect(ineq).not.toHaveProperty("f");
    // g alone stays out of an inequality region.
    expect(patchItem(ineq, { g: "2" })).toBe(ineq);
    const back = patchItem(ineq, { f: "x^2" });
    expect(back).toMatchObject({ shape: "between", f: "x^2", g: "0" });
    expect(back).not.toHaveProperty("inequality");
  });

  it("ignores fields an item does not take and returns the same item when nothing changes", () => {
    const fn = newFunction(createScene(), { expr: "x", domain: { min: 0 } });
    expect(patchItem(fn, { tone: 1, expr: "x" })).toBe(fn);
    expect(patchItem(fn, { domain: null })).not.toHaveProperty("domain");
  });

  it("lists the expressions that cannot be read", () => {
    const fn: Item = newFunction(createScene(), { expr: "sn(x)" });
    expect(itemErrors(fn)).toEqual([expect.objectContaining({ field: "expr", source: "sn(x)" })]);
    const region = newRegion(createScene(), { f: "x +", g: "(" });
    expect(itemErrors(region).map((e) => e.field)).toEqual(["f", "g"]);
    expect(itemErrors(newRegion(createScene(), { inequality: "y >" }))[0]?.field).toBe("inequality");
    expect(itemErrors(newRegion(createScene(), { f: "x" }))).toEqual([]);
  });
});

describe("renameItem", () => {
  function scene(): Scene {
    const parsed = parseScene({
      items: [
        { kind: "function", id: "f1", expr: "x^2" },
        { kind: "function", id: "f2", expr: "x" },
        { kind: "region", id: "r", shape: "between", fId: "f1", gId: "f2", domain: { min: 0, max: 1 } },
        { kind: "tangent", id: "t", fId: "f1", at: "1" },
      ],
    });
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    return parsed.scene;
  }

  it("renames the item and every reference to it", () => {
    const s = renameItem(scene(), "f1", "parabola");
    expect(s.items.map((i) => i.id)).toEqual(["parabola", "f2", "r", "t"]);
    expect(s.items[2]).toMatchObject({ fId: "parabola", gId: "f2" });
    expect(s.items[3]).toMatchObject({ fId: "parabola" });
    expect(itemErrors(s.items[2]!, {}, s.items)).toEqual([]);
  });

  it("renames section references to solids", () => {
    const parsed = parseScene({
      dimension: "3d",
      items: [
        { kind: "solid", id: "s1", shape: "cube" },
        { kind: "section", id: "c", shape: "cut", of: "s1", equation: "z = 1" },
      ],
    });
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    expect(renameItem(parsed.scene, "s1", "box").items[1]).toMatchObject({ of: "box" });
  });

  it("leaves the scene alone for the same or an unknown id", () => {
    const s = scene();
    expect(renameItem(s, "f1", "f1")).toBe(s);
    expect(renameItem(s, "nope", "x2")).toBe(s);
  });
});

describe("itemIdProblem", () => {
  const s = { items: [{ id: "f1" }, { id: "f2" }] as Item[] };
  it("accepts short names", () => {
    expect(itemIdProblem(s, "f1", "parabola")).toBeNull();
    expect(itemIdProblem(s, "f1", "f1")).toBeNull();
    expect(itemIdProblem(s, "f1", "g_2")).toBeNull();
  });
  it("rejects empty, odd, long and taken names", () => {
    expect(itemIdProblem(s, "f1", "")).toMatch(/name/);
    expect(itemIdProblem(s, "f1", "2f")).toMatch(/starts with a letter/);
    expect(itemIdProblem(s, "f1", "my curve")).toMatch(/letters, digits/);
    expect(itemIdProblem(s, "f1", "a".repeat(25))).toMatch(/too long/);
    expect(itemIdProblem(s, "f1", "f2")).toMatch(/already called f2/);
  });
});
