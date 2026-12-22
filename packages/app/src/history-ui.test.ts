// @vitest-environment happy-dom
import { parseScene, type Scene } from "@bluegraph/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { wavesScene } from "./waves-scene.test-helper.js";
import { mountExamplesPicker } from "./examples-picker.js";
import { mountFunctionList } from "./function-list.js";
import { mountHistoryControls } from "./history-controls.js";
import { mountParameterList } from "./parameter-list.js";
import { setNeatness, setView } from "./scene-edit.js";
import { MERGE_MS, SceneStore } from "./store.js";
import { mountUndoNotice, NOTICE_MS } from "./undo-notice.js";
import { mountViewRanges } from "./view-ranges.js";

let container: HTMLElement;
let store: SceneStore;
let start: Scene;
let unmount: (() => void)[];
let frames: FrameRequestCallback[];

beforeEach(() => {
  vi.useFakeTimers();
  frames = [];
  window.requestAnimationFrame = (f) => frames.push(f);
  container = document.createElement("div");
  document.body.append(container);
  const parsed = parseScene({ ...wavesScene(), items: [...wavesScene().items, { id: "a", kind: "parameter", name: "a", value: 1, min: 0, max: 4 }] });
  if (!parsed.ok) throw new Error("bad scene");
  start = parsed.scene;
  store = new SceneStore(start);
  unmount = [
    mountHistoryControls(container, store),
    mountExamplesPicker(container, store, { onLoadFlat: () => pan(5) }),
    mountParameterList(container, store),
    mountFunctionList(container, store),
    mountViewRanges(container, store, { onEqualScale() {} }),
    mountUndoNotice(container, store),
  ];
});
afterEach(() => {
  for (const f of unmount) f();
  container.remove();
  vi.useRealTimers();
});

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => container.querySelector<T>(selector)!;
const pan = (x: number) => store.update((s) => setView(s, { xMin: x, xMax: x + 1, yMin: 0, yMax: 1 }));
const notice = () => ($(".undo-notice").hidden ? null : $(".undo-notice-text").textContent);
const type = (input: HTMLInputElement, value: string) => {
  input.focus();
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
};
const press = (key: string, init: KeyboardEventInit = { ctrlKey: true }) => {
  const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  (document.activeElement ?? document.body).dispatchEvent(e);
  return e.defaultPrevented;
};

describe("undo message", () => {
  it("brings a removed function back with one click, also after moving the graph", () => {
    $('li[data-id="sine"] .fn-remove').click();
    expect(notice()).toBe("Function 2 removed.");
    pan(2);
    expect(notice()).not.toBeNull();
    $(".undo-notice-button").click();
    expect(store.scene).toBe(start);
    expect(notice()).toBeNull();
    expect($('li[data-id="sine"]')).not.toBeNull();
  });

  it("brings a removed slider back", () => {
    $(".pm .fn-remove").click();
    expect(notice()).toBe("Slider a removed.");
    $(".undo-notice-button").click();
    expect(store.scene).toBe(start);
  });

  it("brings back the graph that an example replaced, and takes its note away", () => {
    const select = $<HTMLSelectElement>(".examples-select");
    select.value = [...select.options].find((o) => o.value !== "")!.value;
    const title = [...select.options].find((o) => o.value !== "")!.textContent;
    select.dispatchEvent(new Event("change"));
    expect(notice()).toBe(`“${title}” loaded.`);
    expect($(".examples-note").hidden).toBe(false);
    $(".undo-notice-button").click();
    expect(store.scene).toBe(start);
    expect(store.canUndo).toBe(false);
    expect($(".examples-note").hidden).toBe(true);
    store.redo();
    expect($(".examples-note").hidden).toBe(false);
  });

  it("goes after a while, after another edit, and after an edit of Claude", () => {
    const remove = () => $('li[data-id="sine"] .fn-remove').click();
    remove();
    vi.advanceTimersByTime(NOTICE_MS);
    expect(notice()).toBeNull();
    store.undo();
    remove();
    store.update((s) => setNeatness(s, 0.1));
    expect(notice()).toBeNull();
    store.undo();
    store.undo();
    remove();
    store.set(setNeatness(store.scene, 0.1), { origin: "live" });
    expect(notice()).toBeNull();
  });
});

describe("undo and redo controls", () => {
  it("the buttons follow the history", () => {
    const [undo, redo] = [$<HTMLButtonElement>(".history-undo"), $<HTMLButtonElement>(".history-redo")];
    expect([undo.disabled, redo.disabled]).toEqual([true, true]);
    pan(1);
    expect([undo.disabled, redo.disabled]).toEqual([false, true]);
    undo.click();
    expect(store.scene).toBe(start);
    expect([undo.disabled, redo.disabled]).toEqual([true, false]);
    redo.click();
    expect(store.scene.view.xMin).toBe(1);
  });

  it("the shortcuts work in an expression field, which shows the older text and keeps the focus", () => {
    const field = $<HTMLInputElement>('li[data-id="sine"] .fn-expr');
    type(field, "sin(2x)");
    expect(press("z")).toBe(true);
    expect(store.scene).toBe(start);
    expect(field.value).toBe("sin(x)");
    expect(document.activeElement).toBe(field);
    press("Z", { ctrlKey: true, shiftKey: true });
    expect(field.value).toBe("sin(2x)");
    press("z", { metaKey: true });
    press("y");
    expect(field.value).toBe("sin(2x)");
    expect(press("z", {})).toBe(false);
  });

  it("leaves Ctrl+Z to the browser in a range field that is not applied yet", () => {
    pan(1);
    vi.advanceTimersByTime(MERGE_MS);
    const field = $<HTMLInputElement>('[aria-label="x from"]');
    type(field, "0.5");
    expect(press("z")).toBe(false);
    expect(store.scene.view.xMin).toBe(1);
    field.dispatchEvent(new Event("change", { bubbles: true }));
    expect(store.scene.view.xMin).toBe(0.5);
    expect(press("z")).toBe(true);
    expect(store.scene.view.xMin).toBe(1);
    expect(field.value).toBe("1");
  });

  it("one drag of a slider is one step", () => {
    const slider = $<HTMLInputElement>(".pm-slider");
    const pointer = (kind: string) => slider.dispatchEvent(new PointerEvent(kind, { bubbles: true, isPrimary: true }));
    for (const values of [["1.5", "2"], ["2.5", "3"]]) {
      pointer("pointerdown");
      for (const v of values) {
        vi.advanceTimersByTime(3000);
        slider.value = v;
        slider.dispatchEvent(new Event("input", { bubbles: true }));
      }
      pointer("pointerup");
    }
    store.undo();
    expect(slider.value).toBe("2");
    store.undo();
    expect(store.scene).toBe(start);
  });

  it("one run of a playing slider is one step, even if the graph is moved meanwhile, and undo stops it", () => {
    const run = (n: number) => {
      for (let i = 0; i < n; i++) frames.shift()?.(i * 16 + 1);
    };
    $(".pm-play").click();
    run(5);
    pan(1);
    run(5);
    pan(2);
    store.undo();
    expect($(".pm-play").getAttribute("aria-pressed")).toBe("false");
    const value = store.scene.items.at(-1);
    run(3);
    expect(store.scene.items.at(-1)).toBe(value);
    store.undo();
    expect(store.scene).toBe(start);
  });
});
