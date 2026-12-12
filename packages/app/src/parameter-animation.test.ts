import { describe, expect, it } from "vitest";
import { advanceParameter } from "./parameter-animation.js";
import { SWEEP_MS as SPEEDS } from "./speeds.js";

const SWEEP_MS = SPEEDS.medium;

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

  it("sweeps faster or slower with another sweep time", () => {
    expect(advanceParameter({ value: 0, direction: 1 }, 0, 10, 1000, SPEEDS.fast).value).toBe(5);
    expect(advanceParameter({ value: 0, direction: 1 }, 0, 10, 1000, SPEEDS.slow).value).toBe(1.25);
  });
});
