// @vitest-environment happy-dom
import { createScene } from "@bluegraph/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Look } from "./graph.js";
import { setNeatness, setPaper } from "./scene-edit.js";
import { mountSettingsMenu, neatnessText } from "./settings-menu.js";
import type { Speed } from "./speeds.js";
import { SceneStore } from "./store.js";

let container: HTMLElement;
let store: SceneStore;
let unmount: () => void;
const onLookChange = vi.fn<(look: Look) => void>();
const onDrawSpeedChange = vi.fn<(speed: Speed) => void>();
const onParameterSpeedChange = vi.fn<(speed: Speed) => void>();

const q = <T extends HTMLElement>(selector: string) => container.querySelector<T>(selector)!;
const lookButton = (look: Look) => q<HTMLButtonElement>(`[data-look="${look}"]`);
const change = (selector: string, value: string) => {
  const field = q<HTMLSelectElement>(selector);
  field.value = value;
  field.dispatchEvent(new Event("change"));
};

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  store = new SceneStore(createScene());
  vi.clearAllMocks();
  unmount = mountSettingsMenu(container, store, {
    look: "pencil",
    onLookChange,
    drawSpeed: "fast",
    onDrawSpeedChange,
    parameterSpeed: "medium",
    onParameterSpeedChange,
  });
});

afterEach(() => {
  unmount();
  container.remove();
});

describe("settings menu", () => {
  it("opens with its button and closes with Escape or a click elsewhere", () => {
    const toggle = q<HTMLButtonElement>(".settings-button");
    const popup = q(".settings-popup");
    expect(popup.hidden).toBe(true);
    toggle.click();
    expect(popup.hidden).toBe(false);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    popup.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(popup.hidden).toBe(true);
    toggle.click();
    popup.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(popup.hidden).toBe(false);
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(popup.hidden).toBe(true);
  });

  it("shows the scene's paper and neatness, and the speeds", () => {
    expect(q<HTMLSelectElement>(".settings-paper").value).toBe("squared");
    expect(Number(q<HTMLInputElement>(".look-neatness").value)).toBe(0.7);
    expect(q<HTMLSelectElement>(".settings-draw-speed").value).toBe("fast");
    expect(q<HTMLSelectElement>(".settings-parameter-speed").value).toBe("medium");
    expect(lookButton("pencil").getAttribute("aria-checked")).toBe("true");
    expect(lookButton("clean").getAttribute("aria-checked")).toBe("false");
  });

  it("edits paper and neatness in the scene", () => {
    change(".settings-paper", "plain");
    expect(store.scene.paper).toBe("plain");
    const slider = q<HTMLInputElement>(".look-neatness");
    slider.value = "0.25";
    slider.dispatchEvent(new Event("input"));
    expect(store.scene.neatness).toBe(0.25);
    expect(slider.getAttribute("aria-valuetext")).toBe("sketchy");
  });

  it("reports the speeds", () => {
    change(".settings-draw-speed", "slow");
    change(".settings-parameter-speed", "fast");
    expect(onDrawSpeedChange).toHaveBeenCalledWith("slow");
    expect(onParameterSpeedChange).toHaveBeenCalledWith("fast");
  });

  it("follows changes made elsewhere", () => {
    store.update((s) => setPaper(setNeatness(s, 1), "plain"));
    expect(q<HTMLSelectElement>(".settings-paper").value).toBe("plain");
    expect(Number(q<HTMLInputElement>(".look-neatness").value)).toBe(1);
  });

  it("switches the look and hides the pencil settings in the clean look", () => {
    lookButton("clean").click();
    expect(onLookChange).toHaveBeenCalledWith("clean");
    expect(lookButton("clean").getAttribute("aria-checked")).toBe("true");
    expect(q(".look-pencil").hidden).toBe(true);
    lookButton("clean").click();
    expect(onLookChange).toHaveBeenCalledTimes(1);
    lookButton("pencil").click();
    expect(q(".look-pencil").hidden).toBe(false);
  });

  it("describes neatness in words", () => {
    expect([0, 0.4, 0.7, 1].map(neatnessText)).toEqual(["sketchy", "hand-drawn", "neat", "ruler-precise"]);
  });
});
