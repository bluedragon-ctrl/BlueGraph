/**
 * Reference-image comparison for the visual tests (pattern from
 * @bluegraph/pencil's visual.test.ts).
 *
 * A tolerance of one level per channel absorbs rounding differences between
 * machines. With UPDATE_VISUAL=1 the reference is (re)written instead; look at
 * the new PNGs before committing them. On a mismatch the actual image and a
 * diff (changed pixels in red) are written to visual-out/.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvas, loadImage, type Canvas } from "@napi-rs/canvas";
import { expect } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));
const REF_DIR = join(HERE, "..", "__fixtures__", "visual");
const OUT_DIR = join(HERE, "..", "..", "visual-out");
const UPDATE = process.env.UPDATE_VISUAL === "1";

/** A channel may differ by this much (rounding between machines) without counting as changed. */
const CHANNEL_TOLERANCE = 1;
/** Fraction of pixels allowed to exceed the tolerance. */
const MAX_CHANGED = 0.001;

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

/** Compares `canvas` with `__fixtures__/visual/<name>.png` (or writes it when updating). */
export async function expectMatchesReference(name: string, canvas: Canvas, updateCommand: string): Promise<void> {
  const w = canvas.width;
  const h = canvas.height;
  const png = canvas.toBuffer("image/png");
  const ref = join(REF_DIR, `${name}.png`);
  if (UPDATE) {
    mkdirSync(REF_DIR, { recursive: true });
    writeFileSync(ref, png);
    return;
  }
  if (!existsSync(ref)) expect.fail(`missing reference ${name}.png; run ${updateCommand} to create it`);
  const actual = canvas.getContext("2d").getImageData(0, 0, w, h).data;
  const expected = await pixelsOf(readFileSync(ref));
  expect(expected.length).toBe(actual.length);
  const d = diff(actual, expected, w, h);
  if (d.changed > MAX_CHANGED * w * h) {
    mkdirSync(OUT_DIR, { recursive: true });
    writeFileSync(join(OUT_DIR, `${name}.png`), png);
    writeFileSync(join(OUT_DIR, `${name}-diff.png`), d.image.toBuffer("image/png"));
    expect.fail(`${name}: ${d.changed} pixels changed (max delta ${d.maxDelta}); see visual-out/${name}.png and ${name}-diff.png`);
  }
}
