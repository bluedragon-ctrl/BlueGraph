// @vitest-environment happy-dom
import { createScene } from "@bluegraph/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountGraph, type GraphHandle } from "./graph.js";
import type { PencilClient } from "./pencil-client.js";
import { setView } from "./scene-edit.js";
import { SceneStore } from "./store.js";

/** A 2D context that accepts every call and draws nothing. */
function fakeContext(): CanvasRenderingContext2D {
  return new Proxy({} as Record<string | symbol, unknown>, {
    get: (target, key) => (key in target ? target[key] : () => undefined),
    set: (target, key, value) => {
      target[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

/** The media query the graph listens to, so tests can fire its "change". */
class FakeMediaQuery extends EventTarget {
  constructor(readonly media: string) {
    super();
  }
}

let container: HTMLElement;
let store: SceneStore;
let graph: GraphHandle;
let size: { width: number; height: number };
let resizeCallback: () => void;
let queries: FakeMediaQuery[];
let render: ReturnType<typeof vi.fn<PencilClient["render"]>>;

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => fakeContext() as never);
  size = { width: 400, height: 300 };
  container = document.createElement("div");
  Object.defineProperty(container, "clientWidth", { get: () => size.width });
  Object.defineProperty(container, "clientHeight", { get: () => size.height });
  document.body.append(container);
  window.devicePixelRatio = 1;
  queries = [];
  window.matchMedia = ((media: string) => {
    const query = new FakeMediaQuery(media);
    queries.push(query);
    return query;
  }) as unknown as typeof window.matchMedia;
  window.ResizeObserver = class {
    constructor(callback: () => void) {
      resizeCallback = callback;
    }
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  window.requestAnimationFrame = (callback: FrameRequestCallback) => {
    callback(0);
    return 0;
  };
  store = new SceneStore(createScene());
  render = vi.fn<PencilClient["render"]>(() => new Promise(() => {}));
  graph = mountGraph(container, store, { pencil: { render, dispose: () => {} }, look: "pencil", pencilDelay: 10 });
});

afterEach(() => {
  graph.destroy();
  container.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const canvas = () => container.querySelector<HTMLCanvasElement>("canvas.graph-canvas:not(.graph-pencil)")!;

describe("graph", () => {
  it("draws at the screen's pixel density", () => {
    expect([canvas().width, canvas().height]).toEqual([400, 300]);
    expect(queries.at(-1)?.media).toBe("(resolution: 1dppx)");
  });

  it("redraws sharper when the pixel density changes without a resize", () => {
    window.devicePixelRatio = 2;
    queries.at(-1)!.dispatchEvent(new Event("change"));
    expect([canvas().width, canvas().height]).toEqual([800, 600]);
    // It keeps listening at the new density.
    expect(queries.at(-1)?.media).toBe("(resolution: 2dppx)");
    expect(container.dataset.pencil).toBe("waiting");
  });

  it("stops listening once destroyed", () => {
    const query = queries.at(-1)!;
    graph.destroy();
    window.devicePixelRatio = 3;
    query.dispatchEvent(new Event("change"));
    expect(canvas()).toBeNull();
    expect(queries.at(-1)).toBe(query);
  });

  it("keeps the scale when the canvas grows, and asks for one pencil picture", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { view } = store.scene;
    const unitsPerPx = (view.xMax - view.xMin) / 400;
    size = { width: 600, height: 300 };
    resizeCallback();
    const next = store.scene.view;
    expect((next.xMax - next.xMin) / 600).toBeCloseTo(unitsPerPx, 12);
    expect([canvas().width, canvas().height]).toEqual([600, 300]);
    expect(container.dataset.pencil).toBe("waiting");
    await vi.advanceTimersByTimeAsync(20);
    expect(render).toHaveBeenCalledTimes(1);
    expect(render.mock.calls[0]![1]).toMatchObject({ width: 600, height: 300 });
  });

  it("turns a 3D graph when dragged, zooms it with the wheel, and draws it in pencil once it is still", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    canvas().setPointerCapture = () => {};
    store.set({ ...createScene("3d"), seed: store.scene.seed });
    expect(container.dataset.pencil).toBe("waiting");
    expect(canvas().getAttribute("aria-label")).toMatch(/^3D graph/);
    const view = store.scene.view;
    const pointer = (type: string, x: number, y: number) =>
      canvas().dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: "mouse", button: 0, clientX: x, clientY: y, bubbles: true }));
    pointer("pointerdown", 100, 100);
    pointer("pointermove", 150, 80);
    pointer("pointerup", 150, 80);
    // Dragging right turns the box's front to the right; dragging up lowers the eye.
    expect(store.scene.camera.azimuth).toBeCloseTo(30 - 50 * 0.4);
    expect(store.scene.camera.elevation).toBeCloseTo(25 - 20 * 0.4);
    expect(store.scene.view).toBe(view);
    canvas().dispatchEvent(new WheelEvent("wheel", { deltaY: -200, clientX: 10, clientY: 10, bubbles: true, cancelable: true }));
    expect(store.scene.camera.zoom).toBeGreaterThan(1);
    // Every turn of the box starts the wait over; once it is still, one pencil picture is asked for.
    expect(render).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(50);
    expect(render).toHaveBeenCalledTimes(1);
    expect(render.mock.calls[0]![0]).toMatchObject({ dimension: "3d" });
  });

  it("shows the x and y under the mouse on a 2D graph only", () => {
    const coords = container.querySelector<HTMLElement>(".graph-coords")!;
    const move = (pointerType: string, x: number, y: number) =>
      canvas().dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, pointerType, clientX: x, clientY: y, bubbles: true }));
    store.update((s) => ({ ...s, view: { xMin: -20, xMax: 20, yMin: -15, yMax: 15 } }));
    expect(coords.hidden).toBe(true);
    move("mouse", 250, 100);
    expect(coords.hidden).toBe(false);
    expect(coords.textContent).toBe("(5.0, 5.0)");
    // A zoom under a still pointer updates the numbers.
    store.update((s) => ({ ...s, view: { xMin: -2, xMax: 2, yMin: -1.5, yMax: 1.5 } }));
    expect(coords.textContent).toBe("(0.50, 0.50)");
    canvas().dispatchEvent(new PointerEvent("pointerleave", { pointerType: "mouse" }));
    expect(coords.hidden).toBe(true);
    move("touch", 250, 100);
    expect(coords.hidden).toBe(true);
    move("mouse", 250, 100);
    store.set(createScene("3d"));
    expect(coords.hidden).toBe(true);
  });

  it("fits a view that undo brings back to the size the canvas has now, and a saved view to another canvas", () => {
    const before = store.scene.view;
    store.update((s) => setView(s, { ...before, xMin: before.xMin + 1, xMax: before.xMax + 1 }));
    size = { width: 800, height: 300 };
    resizeCallback();
    store.undo();
    graph.refitView();
    const { view } = store.scene;
    expect(view.xMax - view.xMin).toBeCloseTo(2 * (before.xMax - before.xMin));
    expect(view.yMin).toBeCloseTo(before.yMin);
    expect(store.canRedo).toBe(true);

    const other = new SceneStore(setView(createScene(), { xMin: 0, xMax: 1, yMin: 0, yMax: 30 }));
    const second = mountGraph(container, other, { viewSize: { width: 400, height: 300 } });
    expect(other.scene.view.xMax - other.scene.view.xMin).toBeCloseTo(2);
    expect(other.scene.view.yMax).toBeCloseTo(30);
    expect(other.canUndo).toBe(false);
    second.destroy();
  });
});
