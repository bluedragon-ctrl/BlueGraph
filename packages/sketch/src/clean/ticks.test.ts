import { describe, expect, it } from "vitest";
import { formatTick, niceStep, tickValues } from "./ticks.js";

describe("niceStep", () => {
  it("rounds up to 1, 2 or 5 times a power of ten", () => {
    expect(niceStep(0.7).step).toBe(1);
    expect(niceStep(1).step).toBe(1);
    expect(niceStep(1.3).step).toBe(2);
    expect(niceStep(3).step).toBe(5);
    expect(niceStep(6).step).toBe(10);
    expect(niceStep(0.013).step).toBe(0.02);
    expect(niceStep(0.2).step).toBe(0.2);
    expect(niceStep(4000).step).toBe(5000);
  });

  it("picks minor divisions that give nice minor steps", () => {
    expect(niceStep(1).minorDivisions).toBe(5);
    expect(niceStep(2).minorDivisions).toBe(4);
    expect(niceStep(5).minorDivisions).toBe(5);
  });

  it("rejects non-positive input", () => {
    expect(() => niceStep(0)).toThrow(RangeError);
    expect(() => niceStep(Number.NaN)).toThrow(RangeError);
  });
});

describe("tickValues", () => {
  it("lists the multiples of the step inside the range", () => {
    expect(tickValues(-3.5, 4.2, 2)).toEqual([-2, 0, 2, 4]);
    expect(tickValues(1, 3, 1)).toEqual([1, 2, 3]);
  });

  it("gives an exact zero", () => {
    expect(Object.is(tickValues(-1, 1, 1)[1], 0)).toBe(true);
  });
});

describe("formatTick", () => {
  it("uses as many decimals as the step needs", () => {
    expect(formatTick(4, niceStep(2))).toBe("4");
    expect(formatTick(0.30000000000000004, niceStep(0.1))).toBe("0.3");
    expect(formatTick(-0.05, niceStep(0.05))).toBe("-0.05");
    expect(formatTick(0, niceStep(0.05))).toBe("0");
  });

  it("switches to exponential notation for very large and very small steps", () => {
    expect(formatTick(2e6, niceStep(1e6))).toBe("2e+6");
    expect(formatTick(2.5e-6, niceStep(5e-7))).toBe("2.5e-6");
  });
});
