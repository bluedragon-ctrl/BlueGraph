/**
 * Visual regression for the clean renderer: renders a fixed set of scenes and
 * compares them with the reference PNGs in __fixtures__/visual/ (pattern from
 * @bluegraph/pencil's visual.test.ts).
 *
 * A tolerance of one level per channel absorbs rounding differences between
 * machines. Text uses the built-in stroke font, so no system fonts are
 * involved.
 *
 * After an intended change to the look, regenerate the references with
 *   npm run test:visual:update -w @bluegraph/sketch
 * and look at the new PNGs before committing them. On a mismatch the actual
 * image and a diff (changed pixels in red) are written to visual-out/.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseScene, type Scene, type SceneInput } from "@bluegraph/core";
import type { VectorContext2DLike } from "@bluegraph/pencil";
import { createCanvas, loadImage, type Canvas } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import { renderClean } from "./render.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const REF_DIR = join(HERE, "..", "__fixtures__", "visual");
const OUT_DIR = join(HERE, "..", "..", "visual-out");
const UPDATE = process.env.UPDATE_VISUAL === "1";

/** A channel may differ by this much (rounding between machines) without counting as changed. */
const CHANNEL_TOLERANCE = 1;
/** Fraction of pixels allowed to exceed the tolerance. */
const MAX_CHANGED = 0.001;

interface Case {
  name: string;
  width: number;
  height: number;
  pixelRatio?: number;
  scene: SceneInput;
}

const EXAMPLE_ITEMS: SceneInput["items"] = [
  { id: "parabola", kind: "function", expr: "x^2 - 3", color: "#1f5fbf" },
  { id: "sine", kind: "function", expr: "2 sin(x)", color: "#c0392b" },
  { id: "hyperbola", kind: "function", expr: "1/x", color: "#2e8b57" },
];

const CASES: Case[] = [
  // The app's example scene, one unit equally long on both axes.
  { name: "example", width: 400, height: 280, scene: { items: EXAMPLE_ITEMS } },
  // A high-density screen: lines snapped to device pixels, everything twice as large.
  { name: "example-2x", width: 200, height: 140, pixelRatio: 2, scene: { view: { xMin: -5, xMax: 5, yMin: -3.5, yMax: 3.5 }, items: EXAMPLE_ITEMS } },
  // The origin is out of view: the axes are pinned to the left and bottom edges.
  {
    name: "pinned-axes",
    width: 320,
    height: 220,
    scene: { view: { xMin: 2, xMax: 12, yMin: 1, yMax: 8 }, items: [{ id: "root", kind: "function", expr: "2 sqrt(x)", color: "#8e44ad" }] },
  },
  // Small ranges need decimals; unequal scales give different steps on x and y.
  {
    name: "decimals",
    width: 320,
    height: 220,
    scene: {
      view: { xMin: -0.3, xMax: 1.1, yMin: -0.02, yMax: 0.07 },
      items: [{ id: "cubic", kind: "function", expr: "0.2 x^3 - 0.1x^2", color: "#d35400" }],
    },
  },
  // No grid, no axes; tan has breaks, ln a domain gap, a domain limit, a hidden item, an invalid one.
  {
    name: "breaks-no-grid",
    width: 320,
    height: 220,
    scene: {
      grid: false,
      axes: false,
      items: [
        { id: "tan", kind: "function", expr: "tan(x)", color: "#1f5fbf" },
        { id: "ln", kind: "function", expr: "ln(x)", color: "#c0392b", domain: { max: 6 } },
        { id: "hidden", kind: "function", expr: "x", color: "#000000", visible: false },
        { id: "broken", kind: "function", expr: "2*(x", color: "#000000" },
      ],
    },
  },
];

function sceneOf(input: SceneInput): Scene {
  const parsed = parseScene(input);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.scene;
}

function render(c: Case): { canvas: Canvas; errors: string[] } {
  const pr = c.pixelRatio ?? 1;
  const canvas = createCanvas(c.width * pr, c.height * pr);
  const ctx = canvas.getContext("2d") as unknown as VectorContext2DLike;
  const result = renderClean(ctx, sceneOf(c.scene), { width: c.width, height: c.height, pixelRatio: pr });
  return { canvas, errors: result.errors.map((e) => e.id) };
}

async function pixelsOf(png: Buffer): Promise<Uint8ClampedArray> {
  const img = await loadImage(png);
  const c = createCanvas(img.width, img.height);
  const ctx = c.getContext("2d");
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, img.width, img.height).data;
}

function diff(actual: Uint8ClampedArray, expected: Uint8ClampedArray, w: number, h: number): { changed: number; maxDelta: number; image: Canvas } {
  const image = createCanvas(w, h);
  const ctx = image.getContext("2d");
  const out = ctx.createImageData(w, h);
  let changed = 0;
  let maxDelta = 0;
  for (let i = 0; i < actual.length; i += 4) {
    const d = Math.max(
      Math.abs(actual[i]! - expected[i]!),
      Math.abs(actual[i + 1]! - expected[i + 1]!),
      Math.abs(actual[i + 2]! - expected[i + 2]!),
      Math.abs(actual[i + 3]! - expected[i + 3]!),
    );
    maxDelta = Math.max(maxDelta, d);
    // Faded reference underneath, changed pixels in red.
    const grey = 192 + (expected[i]! + expected[i + 1]! + expected[i + 2]!) / 12;
    const hit = d > CHANNEL_TOLERANCE;
    if (hit) changed++;
    out.data[i] = hit ? 255 : grey;
    out.data[i + 1] = hit ? 0 : grey;
    out.data[i + 2] = hit ? 0 : grey;
    out.data[i + 3] = 255;
  }
  ctx.putImageData(out, 0, 0);
  return { changed, maxDelta, image };
}

describe("clean renderer visual regression", () => {
  it("reports invalid expressions of visible items only", () => {
    expect(render(CASES.find((c) => c.name === "breaks-no-grid")!).errors).toEqual(["broken"]);
  });

  for (const c of CASES) {
    it(c.name, async () => {
      const { canvas } = render(c);
      const w = canvas.width;
      const h = canvas.height;
      const png = canvas.toBuffer("image/png");
      const ref = join(REF_DIR, `${c.name}.png`);
      if (UPDATE) {
        mkdirSync(REF_DIR, { recursive: true });
        writeFileSync(ref, png);
        return;
      }
      if (!existsSync(ref)) expect.fail(`missing reference ${c.name}.png; run test:visual:update to create it`);
      const actual = canvas.getContext("2d").getImageData(0, 0, w, h).data;
      const expected = await pixelsOf(readFileSync(ref));
      expect(expected.length).toBe(actual.length);
      const d = diff(actual, expected, w, h);
      if (d.changed > MAX_CHANGED * w * h) {
        mkdirSync(OUT_DIR, { recursive: true });
        writeFileSync(join(OUT_DIR, `${c.name}.png`), png);
        writeFileSync(join(OUT_DIR, `${c.name}-diff.png`), d.image.toBuffer("image/png"));
        expect.fail(`${c.name}: ${d.changed} pixels changed (max delta ${d.maxDelta}); see visual-out/${c.name}.png and ${c.name}-diff.png`);
      }
    });
  }
});
