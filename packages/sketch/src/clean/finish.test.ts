import { describe, expect, it } from "vitest";
import { heightBands, heightColor, type HeightPoint } from "./finish.js";

describe("height colours", () => {
  it("run from blue at the bottom to red at the top", () => {
    expect(heightColor(0)).toEqual([44, 79, 184]);
    expect(heightColor(1)).toEqual([212, 67, 47]);
    expect(heightColor(-3)).toEqual(heightColor(0));
  });

  it("cut a tall face into bands and leave a level one whole", () => {
    const wall: HeightPoint[] = [[[0, 8, 0], 0], [[10, 8, 0], 0], [[10, 0, 0], 8], [[0, 0, 0], 8]];
    const bands = heightBands(wall, 0, 8);
    expect(bands).toHaveLength(16);
    expect(bands[0]!.t).toBeLessThan(bands[15]!.t);
    // The lowest band is at the bottom of the screen (large y).
    expect(Math.min(...bands[0]!.points.map((p) => p[1]))).toBeCloseTo(7.5);
    const lid: HeightPoint[] = [[[0, 0, 0], 8], [[10, 0, 0], 8], [[5, 2, 0], 8]];
    expect(heightBands(lid, 0, 8)).toEqual([{ points: lid.map((p) => p[0]), t: 1 }]);
  });
});
