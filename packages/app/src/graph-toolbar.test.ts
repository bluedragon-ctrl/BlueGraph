// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Look } from "./graph.js";
import { mountGraphToolbar } from "./graph-toolbar.js";

let container: HTMLElement;
let unmount: () => void;
let finishExport: () => void;
const onLookChange = vi.fn<(look: Look) => void>();
const onReset = vi.fn();
const onReplay = vi.fn();
const onExport = vi.fn(() => new Promise<void>((resolve) => (finishExport = resolve)));

const button = (label: string) => container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
const lookButton = (look: Look) => container.querySelector<HTMLButtonElement>(`[data-look="${look}"]`)!;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  vi.clearAllMocks();
  unmount = mountGraphToolbar(container, { look: "pencil", onLookChange, onReset, onReplay, onExport });
});

afterEach(() => {
  unmount();
  container.remove();
});

describe("graph toolbar", () => {
  it("switches the look", () => {
    expect(lookButton("pencil").getAttribute("aria-checked")).toBe("true");
    lookButton("clean").click();
    lookButton("clean").click();
    expect(onLookChange).toHaveBeenCalledTimes(1);
    expect(onLookChange).toHaveBeenCalledWith("clean");
    expect(lookButton("clean").getAttribute("aria-checked")).toBe("true");
    expect(lookButton("pencil").getAttribute("aria-checked")).toBe("false");
  });

  it("offers being drawn in the pencil look only", () => {
    const replay = button("Watch it being drawn");
    replay.click();
    expect(onReplay).toHaveBeenCalledTimes(1);
    lookButton("clean").click();
    expect(replay.hidden).toBe(true);
    lookButton("pencil").click();
    expect(replay.hidden).toBe(false);
  });

  it("resets the view", () => {
    button("Reset view").click();
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it("disables Save while saving", async () => {
    const save = button("Save PNG");
    save.click();
    expect(onExport).toHaveBeenCalledTimes(1);
    expect(save.disabled).toBe(true);
    finishExport();
    await new Promise((r) => setTimeout(r, 0));
    expect(save.disabled).toBe(false);
  });
});
