import { describe, expect, it } from "vitest";
import { GLYPHS, textStrokes, textWidth } from "./glyphs.js";

describe("stroke font", () => {
  it("covers every character tick labels use", () => {
    for (const ch of "0123456789-.+exy") expect(GLYPHS[ch], ch).toBeDefined();
  });

  it("covers letters and the signs labels use", () => {
    for (const ch of "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ ()=,:'/^<>*π") expect(GLYPHS[ch], ch).toBeDefined();
  });

  it("keeps digits inside their em box", () => {
    for (const ch of "0123456789") {
      for (const s of GLYPHS[ch]!.strokes) {
        for (const [x, y] of s) {
          expect(x).toBeGreaterThanOrEqual(-0.01);
          expect(x).toBeLessThanOrEqual(0.61);
          expect(y).toBeGreaterThanOrEqual(-0.01);
          expect(y).toBeLessThanOrEqual(1.01);
        }
      }
    }
  });

  it("measures and lays out text", () => {
    expect(textWidth("")).toBe(0);
    expect(textWidth("10")).toBeGreaterThan(textWidth("1"));
    const strokes = textStrokes("-1", 10, 20, 10);
    expect(strokes).toHaveLength(2);
    // The "1" starts after the minus sign's advance.
    expect(Math.min(...strokes[1]!.map(([x]) => x))).toBeGreaterThan(15);
    expect(Math.max(...strokes.flat().map(([, y]) => y))).toBeCloseTo(30);
  });

  it("skips unknown characters", () => {
    expect(textStrokes("1?", 0, 0, 10)).toHaveLength(1);
  });
});
