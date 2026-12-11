import { describe, expect, it } from "vitest";
import { PENCIL_COLORS, nextColor, nextItemId } from "./naming.js";
import type { Item } from "./scene.js";

const fn = (id: string, color: string): Item => ({ id, kind: "function", expr: "x", color, visible: true });

describe("naming", () => {
  it("finds the first free id with a prefix", () => {
    expect(nextItemId({ items: [] })).toBe("f1");
    expect(nextItemId({ items: [fn("f1", "#000000"), fn("f3", "#000000")] })).toBe("f2");
    expect(nextItemId({ items: [fn("f1", "#000000")] }, "r")).toBe("r1");
  });

  it("takes the first unused pencil, then cycles", () => {
    expect(nextColor({ items: [fn("a", PENCIL_COLORS[0]!.toUpperCase())] })).toBe(PENCIL_COLORS[1]);
    const all = PENCIL_COLORS.map((c, i) => fn(`f${i}`, c));
    expect(nextColor({ items: [...all, fn("x", "#000000")] })).toBe(PENCIL_COLORS[(all.length + 1) % PENCIL_COLORS.length]);
  });
});
