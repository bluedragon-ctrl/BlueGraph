// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountLookControls, type LookControls } from "./look-controls.js";

let container: HTMLElement;
let controls: LookControls;
let finishExport: () => void;
const onExport = vi.fn(() => new Promise<void>((resolve) => (finishExport = resolve)));
const onReplay = vi.fn();

const q = <T extends HTMLElement>(selector: string) => container.querySelector<T>(selector)!;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  vi.clearAllMocks();
  controls = mountLookControls(container, { look: "pencil", onExport, onReplay });
});

afterEach(() => {
  controls.destroy();
  container.remove();
});

describe("look controls", () => {
  it("offers being drawn in the pencil look only", () => {
    const replay = q<HTMLButtonElement>(".look-replay");
    replay.click();
    expect(onReplay).toHaveBeenCalledTimes(1);
    controls.setLook("clean");
    expect(replay.hidden).toBe(true);
    controls.setLook("pencil");
    expect(replay.hidden).toBe(false);
  });

  it("disables Save while saving", async () => {
    const save = q<HTMLButtonElement>(".look-save");
    save.click();
    expect(onExport).toHaveBeenCalledTimes(1);
    expect(save.disabled).toBe(true);
    finishExport();
    await new Promise((r) => setTimeout(r, 0));
    expect(save.disabled).toBe(false);
    expect(save.textContent).toBe("Save PNG");
  });
});
