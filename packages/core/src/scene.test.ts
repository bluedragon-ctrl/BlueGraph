import { describe, expect, it } from "vitest";
import { createScene, parseScene } from "./scene.js";

describe("scene schema", () => {
  it("fills in defaults", () => {
    const scene = createScene();
    expect(scene).toMatchObject({ version: 1, dimension: "2d", paper: "squared", axes: true, grid: true, items: [] });
    expect(scene.view.xMin).toBeLessThan(scene.view.xMax);
  });

  it("accepts a function item and fills its defaults", () => {
    const r = parseScene({ items: [{ id: "f", kind: "function", expr: "x^2" }] });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.scene.items[0]).toEqual({ id: "f", kind: "function", expr: "x^2", color: "#1f5fbf", visible: true });
  });

  it("keeps an expression with a typo (the UI shows the error)", () => {
    expect(parseScene({ items: [{ id: "f", kind: "function", expr: "x +" }] }).ok).toBe(true);
  });

  it("reports errors with their path", () => {
    const r = parseScene({
      view: { xMin: 5, xMax: 1, yMin: -1, yMax: 1 },
      items: [
        { id: "a", kind: "function", expr: "x", color: "blue" },
        { id: "a", kind: "function", expr: "x" },
      ],
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors).toContain("view.xMax: xMin must be less than xMax.");
      expect(r.errors.some((e) => e.startsWith("items.0.color:"))).toBe(true);
    }
    const dup = parseScene({ items: [{ id: "a", kind: "function", expr: "x" }, { id: "a", kind: "function", expr: "x" }] });
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.errors).toEqual(['items.1.id: Duplicate item id "a".']);
  });

  it("rejects unknown kinds and unknown keys", () => {
    expect(parseScene({ items: [{ id: "a", kind: "circle" }] }).ok).toBe(false);
    expect(parseScene({ zoom: 2 }).ok).toBe(false);
    expect(parseScene({ items: [{ id: "a", kind: "function", expr: "x", colour: "#000000" }] }).ok).toBe(false);
  });
});
