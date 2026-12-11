// @vitest-environment happy-dom
import { DEFAULT_VIEW, createScene, type View } from "@bluegraph/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setView } from "./scene-edit.js";
import { SceneStore } from "./store.js";
import { formatRangeValue, mountViewRanges, parseRangeValue } from "./view-ranges.js";

describe("range values", () => {
  it("formats with sensible precision", () => {
    expect(formatRangeValue(-10, 20)).toBe("-10");
    expect(formatRangeValue(3.14159265, 20)).toBe("3.14");
    expect(formatRangeValue(0.0123456, 0.05)).toBe("0.01235");
    expect(formatRangeValue(-0.00001, 20)).toBe("0");
    expect(formatRangeValue(123456.7, 50000)).toBe("123457");
  });

  it("parses decimal point or comma", () => {
    expect(parseRangeValue(" -2.5 ")).toBe(-2.5);
    expect(parseRangeValue("2,5")).toBe(2.5);
    expect(parseRangeValue(".5")).toBe(0.5);
    expect(parseRangeValue("1e3")).toBe(1000);
    expect(parseRangeValue("")).toBeNull();
    expect(parseRangeValue("pi")).toBeNull();
    expect(parseRangeValue("1-2")).toBeNull();
  });
});

describe("view range fields", () => {
  let container: HTMLElement;
  let store: SceneStore;
  let unmount: () => void;
  const onEqualScale = vi.fn<(view: View) => void>();
  const input = (label: string) => container.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
  const commit = (label: string, value: string) => {
    input(label).value = value;
    input(label).dispatchEvent(new Event("change"));
  };

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    store = new SceneStore(setView(createScene(), { xMin: -10, xMax: 10, yMin: -5, yMax: 5 }));
    onEqualScale.mockClear();
    unmount = mountViewRanges(container, store, { onEqualScale });
  });

  afterEach(() => {
    unmount();
    container.remove();
  });

  it("shows the view", () => {
    expect(["x from", "x to", "y from", "y to"].map((l) => input(l).value)).toEqual(["-10", "10", "-5", "5"]);
  });

  it("sets one end of a range", () => {
    commit("y to", "8");
    expect(store.scene.view).toEqual({ xMin: -10, xMax: 10, yMin: -5, yMax: 8 });
  });

  it("explains and refuses bad values", () => {
    const message = container.querySelector<HTMLElement>(".range-error")!;
    commit("x from", "abc");
    expect(message.hidden).toBe(false);
    expect(message.textContent).toMatch(/not a number/);
    commit("x from", "20");
    expect(message.textContent).toMatch(/smaller to a larger/);
    expect(input("x from").getAttribute("aria-invalid")).toBe("true");
    expect(store.scene.view.xMin).toBe(-10);
    commit("x from", "-3");
    expect(message.hidden).toBe(true);
    expect(store.scene.view.xMin).toBe(-3);
  });

  it("follows the view while it is panned, except for the field being edited", () => {
    input("x to").focus();
    input("x to").value = "1";
    store.update((s) => setView(s, { xMin: 0, xMax: 20, yMin: 1, yMax: 11 }));
    expect(input("x from").value).toBe("0");
    expect(input("y to").value).toBe("11");
    expect(input("x to").value).toBe("1");
  });

  it("asks the graph to equalise the scale or reset", () => {
    container.querySelector<HTMLButtonElement>(".range-buttons button:first-child")!.click();
    expect(onEqualScale).toHaveBeenLastCalledWith(store.scene.view);
    container.querySelector<HTMLButtonElement>(".range-buttons button:last-child")!.click();
    expect(onEqualScale).toHaveBeenLastCalledWith(DEFAULT_VIEW);
  });
});
