import { describe, expect, it } from "vitest";
import { addItem, itemErrors, newFunction, newRegion, patchItem, sameExpr } from "./edit.js";
import { PENCIL_COLORS } from "./naming.js";
import { createScene, type Item, type Scene } from "./scene.js";

function withFunctions(...exprs: string[]): Scene {
  return exprs.reduce((scene, expr) => addItem(scene, newFunction(scene, { expr })), createScene());
}

describe("scene edits", () => {
  it("names and colours new items", () => {
    const scene = withFunctions("x", "x^2");
    expect(scene.items.map((i) => [i.id, i.color])).toEqual([
      ["f1", PENCIL_COLORS[0]],
      ["f2", PENCIL_COLORS[1]],
    ]);
    expect(newRegion(scene, { inequality: "y > x" })).toMatchObject({ id: "r1", shape: "inequality", color: PENCIL_COLORS[2], style: "hatch", tone: 0.5, angle: 45 });
  });

  it("draws a new region from the function it matches, else the last one", () => {
    const scene = withFunctions("x^2", "x + 2", "");
    expect(newRegion(scene)).toMatchObject({ f: "x + 2", g: "0", color: PENCIL_COLORS[1] });
    expect(newRegion(scene, { f: "y = x+2", g: "x ^ 2" })).toMatchObject({ color: PENCIL_COLORS[0] });
    expect(newRegion(scene, { f: "sin(x)" }).color).toBe(PENCIL_COLORS[3]);
    expect(newRegion(createScene())).toMatchObject({ f: "", color: PENCIL_COLORS[0] });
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
