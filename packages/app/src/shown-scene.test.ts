import { parseScene, type FunctionItem, type RegionItem, type Scene } from "@bluegraph/core";
import { describe, expect, it } from "vitest";
import { createShownScene, fadeColor } from "./shown-scene.js";

function scene(items: unknown[]): Scene {
  const parsed = parseScene({ items });
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.scene;
}

const fn = (expr: string, extra: object = {}) => ({ kind: "function", id: "f", expr, color: "#1f5fbf", ...extra });
const region = { kind: "region", id: "r", shape: "between", fId: "f", g: "0", domain: { min: "0", max: "1" } };

describe("shown scene", () => {
  it("shows a scene without errors as it is", () => {
    const shown = createShownScene();
    const s = scene([fn("x^2")]);
    expect(shown(s)).toBe(s);
  });

  it("keeps the last error-free version of an item, faded", () => {
    const shown = createShownScene();
    shown(scene([fn("x^2")]));
    const typing = shown(scene([fn("x^2 + (3")]));
    const f = typing.items[0] as FunctionItem;
    expect(f.expr).toBe("x^2");
    expect(f.color).toBe(fadeColor("#1f5fbf"));
    expect(f.color).not.toBe("#1f5fbf");
  });

  it("follows show/hide and colour changes made while the error is there", () => {
    const shown = createShownScene();
    shown(scene([fn("x^2")]));
    const f = shown(scene([fn("x^2 +", { visible: false, color: "#c0392b" })])).items[0] as FunctionItem;
    expect(f.visible).toBe(false);
    expect(f.color).toBe(fadeColor("#c0392b"));
  });

  it("keeps a shading of the function drawn", () => {
    const shown = createShownScene();
    shown(scene([fn("x^2"), region]));
    const items = shown(scene([fn("x^2 + (3"), region])).items;
    expect((items[0] as FunctionItem).expr).toBe("x^2");
    expect(items[1] as RegionItem).toMatchObject({ id: "r", fId: "f" });
  });

  it("draws nothing for an item that never was valid, or a field that is empty", () => {
    const shown = createShownScene();
    expect((shown(scene([fn("x^2 +")])).items[0] as FunctionItem).expr).toBe("x^2 +");
    shown(scene([fn("x^2")]));
    expect((shown(scene([fn("")])).items[0] as FunctionItem).expr).toBe("");
  });

  it("forgets removed items", () => {
    const shown = createShownScene();
    shown(scene([fn("x^2")]));
    shown(scene([]));
    expect((shown(scene([fn("x +")])).items[0] as FunctionItem).expr).toBe("x +");
  });

  it("reuses its work when only the view changed", () => {
    const shown = createShownScene();
    shown(scene([fn("x^2")]));
    const s = scene([fn("x^2 +")]);
    const a = shown(s);
    const b = shown({ ...s, view: { ...s.view, xMin: -3 } });
    expect(b.items).toBe(a.items);
    expect(b.view.xMin).toBe(-3);
  });
});

describe("fadeColor", () => {
  it("mixes #rrggbb with white", () => {
    expect(fadeColor("#000000")).toBe("#999999");
    expect(fadeColor("#ffffff")).toBe("#ffffff");
    expect(fadeColor("red")).toBe("red");
  });
});
