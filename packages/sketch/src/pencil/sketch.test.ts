import { parseScene, type Scene, type SceneInput } from "@bluegraph/core";
import { describe, expect, it } from "vitest";
import { DEFAULT_PENCIL_THEME, sketchScene } from "./sketch.js";

function scene(input: SceneInput): Scene {
  const parsed = parseScene(input);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.scene;
}

const ITEMS: SceneInput["items"] = [
  { id: "a", kind: "function", expr: "x^2", color: "#1F5FBF" },
  { id: "b", kind: "function", expr: "sin(x)", color: "#c0392b" },
];
const SIZE = { width: 400, height: 280 };

describe("sketchScene", () => {
  it("is deterministic", () => {
    const s = scene({ items: ITEMS });
    expect(sketchScene(s, SIZE)).toEqual(sketchScene(s, SIZE));
  });

  it("changes with the scene's seed, and only an item's own strokes change when it changes", () => {
    const base = sketchScene(scene({ items: ITEMS }), SIZE);
    const reseeded = sketchScene(scene({ seed: 2, items: ITEMS }), SIZE);
    expect(reseeded.strokes).not.toEqual(base.strokes);

    // Recolouring "b" leaves the strokes of "a" (blue) exactly as they were.
    const recoloured = sketchScene(scene({ items: [ITEMS[0]!, { ...ITEMS[1]!, color: "#2e8b57" }] }), SIZE);
    const blue = (d: typeof base) => d.strokes.filter((s) => s.color === "#1f5fbf");
    expect(blue(base).length).toBeGreaterThan(0);
    expect(blue(recoloured)).toEqual(blue(base));
  });

  it("draws functions in coloured pencil and the rest in graphite", () => {
    const d = sketchScene(scene({ items: ITEMS }), SIZE);
    const colours = new Set(d.strokes.map((s) => s.color));
    expect(colours).toEqual(new Set(["#1f5fbf", "#c0392b", DEFAULT_PENCIL_THEME.graphite]));
    for (const s of d.strokes) {
      expect(s.medium).toBe("pencil");
      expect(s.width).toBeGreaterThanOrEqual(1);
    }
  });

  it("leaves out grid, axes, hidden and broken items, and reports the broken ones", () => {
    const d = sketchScene(
      scene({
        grid: false,
        axes: false,
        items: [
          { id: "hidden", kind: "function", expr: "x", color: "#000000", visible: false },
          { id: "broken", kind: "function", expr: "2*(x", color: "#000000" },
        ],
      }),
      SIZE,
    );
    expect(d.strokes).toEqual([]);
    expect(d.errors.map((e) => e.id)).toEqual(["broken"]);
  });

  it("scales to device pixels", () => {
    const s = scene({ items: ITEMS });
    const one = sketchScene(s, SIZE);
    const two = sketchScene(s, { ...SIZE, pixelRatio: 2 });
    expect([two.width, two.height]).toEqual([800, 560]);
    expect(two.strokes.length).toBe(one.strokes.length);
    expect(two.strokes[0]!.width).toBeCloseTo(one.strokes[0]!.width * 2);
    expect(two.strokes[0]!.start[0]).toBeCloseTo(one.strokes[0]!.start[0] * 2);
  });

  it("puts the axes on printed lines of squared paper", () => {
    const d = sketchScene(scene({ view: { xMin: -3, xMax: 7, yMin: -2, yMax: 5 } }), SIZE);
    const step = DEFAULT_PENCIL_THEME.squareSize;
    expect(d.squares).not.toBeNull();
    expect(d.squares!.step).toBeCloseTo(step);
    // The y-axis is at x = 120 px, the x-axis at y = 200 px.
    expect((120 - d.squares!.offsetX) / step % 1).toBeCloseTo(0);
    expect((200 - d.squares!.offsetY) / step % 1).toBeCloseTo(0);
    expect(sketchScene(scene({ paper: "plain" }), SIZE).squares).toBeNull();
  });

  it("keeps neat curves close to the clean curve and lets loose ones wander", () => {
    const flat = (neatness: number) => {
      const d = sketchScene(scene({ axes: false, grid: false, neatness, view: { xMin: -10, xMax: 10, yMin: -7, yMax: 7 }, items: [{ id: "c", kind: "function", expr: "0", color: "#000000" }] }), SIZE);
      const ys = d.strokes.flatMap((s) => [s.start, ...s.segments.map((g) => g.end)]).map((p) => p[1]);
      return Math.max(...ys.map((y) => Math.abs(y - 140)));
    };
    expect(flat(1)).toBeLessThan(0.5);
    expect(flat(0)).toBeGreaterThan(1.5);
  });
});
