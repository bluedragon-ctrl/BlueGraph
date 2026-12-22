// @vitest-environment happy-dom
import { parseScene, removeItem, updateItem, type Scene, type SceneInput } from "@bluegraph/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { analysisGroups, mountAnalysisPanel } from "./analysis-panel.js";
import { SceneStore } from "./store.js";

function scene(functions: Record<string, string>, extra: SceneInput["items"] = []): Scene {
  const parsed = parseScene({
    view: { xMin: -10, xMax: 10, yMin: -7, yMax: 7 },
    items: [...Object.entries(functions).map(([id, expr]) => ({ id, kind: "function" as const, expr })), ...extra],
  });
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.scene;
}

describe("analysisGroups", () => {
  it("has a group with a count for each function and each pair", () => {
    const groups = analysisGroups(scene({ sine: "sin(x)", hyperbola: "1/x", line: "x + 100" }));
    // 7 zeros (one is the y-intercept), 3 maxima and 3 minima; 1/x has no such points. x sin(x) = 1 has 4 solutions on each side.
    expect(groups.map((g) => g.title)).toEqual(["sine: 13 points", "line: 1 point", "sine and hyperbola: 8 points"]);
  });

  it("counts what falls on one point once", () => {
    expect(analysisGroups(scene({ f: "x^2" }))[0]).toMatchObject({ title: "f: 1 point", points: [{ text: "zero, minimum, y-intercept (0, 0)", x: "0", y: "0" }] });
  });

  it("says when there may be more points than were looked for", () => {
    expect(analysisGroups(scene({ f: "sin(50x)" }))[0]!.title).toMatch(/^f: \d+ or more points$/);
  });
});

describe("analysis panel", () => {
  let container: HTMLElement;
  let store: SceneStore;
  let unmount: () => void;
  let frames: FrameRequestCallback[];

  function mount(s: Scene): void {
    store = new SceneStore(s);
    unmount = mountAnalysisPanel(container, store);
    const panel = container.querySelector<HTMLDetailsElement>(".analysis")!;
    panel.open = true;
    panel.dispatchEvent(new Event("toggle"));
  }
  const draw = () => frames.splice(0).forEach((f) => f(0));
  const groups = () => [...container.querySelectorAll<HTMLDetailsElement>(".an-group")];
  const titles = () => groups().map((g) => g.querySelector("summary")!.textContent);

  beforeEach(() => {
    frames = [];
    window.requestAnimationFrame = (f) => frames.push(f);
    container = document.createElement("div");
    document.body.append(container);
  });
  afterEach(() => {
    unmount();
    container.remove();
  });

  it("folds the groups, but opens one that is alone", () => {
    mount(scene({ f: "x^2 - 1", g: "x" }));
    expect(groups().map((g) => g.open)).toEqual([false, false, false]);
    unmount();
    mount(scene({ f: "x^2 - 1" }));
    expect(groups().map((g) => g.open)).toEqual([true]);
  });

  it("marks a point and keeps the focus", () => {
    mount(scene({ f: "x^2 - 1" }));
    const button = container.querySelector<HTMLButtonElement>(".an-mark")!;
    button.focus();
    button.click();
    draw();
    expect(store.scene.items.at(-1)).toMatchObject({ kind: "point", x: "-1", y: "0" });
    expect(document.activeElement).toBe(button);
  });

  it("keeps a group open while a slider changes its points, even when they are gone for a moment", () => {
    mount(scene({ f: "x^2 - a", g: "x - 20" }, [{ id: "a", kind: "parameter", name: "a", value: 1 }]));
    const pair = () => groups().find((g) => g.textContent!.startsWith("f"))!;
    pair().open = true;
    store.update((s) => updateItem(s, "a", { value: 4 }));
    draw();
    expect(pair().open).toBe(true);
    expect(pair().textContent).toContain("(-2, 0)");
    store.update((s) => updateItem(s, "f", { visible: false }));
    draw();
    expect(titles()).toEqual(["g: 1 point"]);
    store.update((s) => updateItem(s, "f", { visible: true }));
    draw();
    expect(pair().open).toBe(true);
  });

  it("says when nothing is found", () => {
    mount(scene({ f: "x" }));
    const none = container.querySelector<HTMLElement>(".an-none")!;
    expect(none.hidden).toBe(true);
    store.update((s) => removeItem(s, "f"));
    draw();
    expect(groups()).toEqual([]);
    expect(none.hidden).toBe(false);
  });
});
