import { describe, expect, it } from "vitest";
import { SWEEP_MS, advanceParameter } from "./parameter-animation.js";

describe("advanceParameter", () => {
  it("moves in proportion to the time", () => {
    expect(advanceParameter({ value: 0, direction: 1 }, 0, 10, SWEEP_MS / 2)).toEqual({ value: 5, direction: 1 });
  });
  it("turns round at the ends, within one step too", () => {
    expect(advanceParameter({ value: 9, direction: 1 }, 0, 10, SWEEP_MS / 5)).toEqual({ value: 9, direction: -1 });
    expect(advanceParameter({ value: 1, direction: -1 }, 0, 10, SWEEP_MS / 5)).toEqual({ value: 1, direction: 1 });
  });
  it("stays put for an empty range or no time", () => {
    const s = { value: 1, direction: 1 as const };
    expect(advanceParameter(s, 1, 1, 100)).toBe(s);
    expect(advanceParameter(s, 0, 2, 0)).toBe(s);
  });
});
