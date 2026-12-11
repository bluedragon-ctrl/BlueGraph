import { createViewTransform } from "@bluegraph/core";
import { describe, expect, it } from "vitest";
import { dragView, orbitDrag, pinchCamera, pinchView, resizeView, wheelZoomFactor, zoomViewAt } from "./gestures.js";

const view = { xMin: -10, xMax: 10, yMin: -5, yMax: 5 };
const W = 400;
const H = 200;

function expectView(actual: typeof view, expected: typeof view): void {
  for (const k of ["xMin", "xMax", "yMin", "yMax"] as const) expect(actual[k]).toBeCloseTo(expected[k], 9);
}

describe("gestures", () => {
  it("drags the plane with the pointer", () => {
    // 20 px per unit; dragging right and down by one unit shows more of the left and top.
    expectView(dragView(view, W, H, [100, 100], [120, 120]), { xMin: -11, xMax: 9, yMin: -4, yMax: 6 });
  });

  it("keeps the world point under the pointer when zooming", () => {
    const at = [300, 50] as const;
    const before = createViewTransform(view, W, H).toWorld(...at);
    const zoomed = zoomViewAt(view, W, H, at, 2);
    const after = createViewTransform(zoomed, W, H).toWorld(...at);
    expect(after[0]).toBeCloseTo(before[0], 9);
    expect(after[1]).toBeCloseTo(before[1], 9);
    expect(zoomed.xMax - zoomed.xMin).toBeCloseTo(10, 9);
  });

  it("zooms in for wheel up and out for wheel down", () => {
    expect(wheelZoomFactor(-100)).toBeGreaterThan(1);
    expect(wheelZoomFactor(100)).toBeLessThan(1);
    expect(wheelZoomFactor(100) * wheelZoomFactor(-100)).toBeCloseTo(1, 12);
  });

  it("pinches so the points under the fingers follow them", () => {
    const a0 = [100, 100] as const;
    const b0 = [200, 100] as const;
    const a1 = [80, 120] as const;
    const b1 = [280, 120] as const;
    const t0 = createViewTransform(view, W, H);
    const next = pinchView(view, W, H, a0, b0, a1, b1);
    const t1 = createViewTransform(next, W, H);
    for (const [p0, p1] of [[a0, a1], [b0, b1]] as const) {
      const w0 = t0.toWorld(p0[0], p0[1]);
      const w1 = t1.toWorld(p1[0], p1[1]);
      expect(w1[0]).toBeCloseTo(w0[0], 9);
      expect(w1[1]).toBeCloseTo(w0[1], 9);
    }
  });

  it("keeps the centre and scale when the canvas is resized", () => {
    const next = resizeView(view, W, H, 200, 400);
    expectView(next, { xMin: -5, xMax: 5, yMin: -10, yMax: 10 });
    const t0 = createViewTransform(view, W, H);
    const t1 = createViewTransform(next, 200, 400);
    expect(t1.scaleX).toBeCloseTo(t0.scaleX, 9);
    expect(t1.scaleY).toBeCloseTo(t0.scaleY, 9);
  });

  it("orbits the camera with a drag and zooms it with a pinch", () => {
    const camera = { azimuth: 30, elevation: 25, zoom: 1 };
    expect(orbitDrag(camera, [0, 0], [10, 5])).toEqual({ azimuth: 26, elevation: 27, zoom: 1 });
    expect(orbitDrag(camera, [0, 0], [0, 1000]).elevation).toBe(90);
    expect(pinchCamera(camera, [0, 0], [100, 0], [0, 0], [200, 0]).zoom).toBe(2);
    expect(pinchCamera(camera, [0, 0], [0, 0], [0, 0], [200, 0])).toBe(camera);
  });
});
