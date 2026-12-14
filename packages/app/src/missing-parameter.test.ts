// @vitest-environment happy-dom
import { parseScene, type ParameterItem, type Scene } from "@bluegraph/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mountFunctionList } from "./function-list.js";
import { mountMissingParameters } from "./missing-parameter.js";
import { SceneStore } from "./store.js";

function scene(exprs: string[]): Scene {
  const parsed = parseScene({ items: exprs.map((expr, i) => ({ kind: "function", id: `f${i + 1}`, expr })) });
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.scene;
}

let container: HTMLElement;
let store: SceneStore;
let unmount: (() => void)[] = [];

function mount(s: Scene): void {
  store = new SceneStore(s);
  unmount = [mountFunctionList(container, store), mountMissingParameters(container, store)];
}

const addButtons = () => [...container.querySelectorAll<HTMLButtonElement>("button.fn-error-add")];
const parameters = () => store.scene.items.filter((i): i is ParameterItem => i.kind === "parameter");

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
});

afterEach(() => {
  for (const u of unmount) u();
  container.remove();
});

describe("missing parameters", () => {
  it("offers a slider for an unknown letter and adds it", () => {
    mount(scene(["k*x^2", "x + 1"]));
    expect(addButtons().map((b) => b.textContent)).toEqual(["+ Add slider k"]);
    addButtons()[0]!.click();
    expect(parameters().map((p) => p.name)).toEqual(["k"]);
    expect(addButtons()).toEqual([]);
    expect(container.querySelector(".fn-error")!.hasAttribute("hidden")).toBe(true);
  });

  it("gives the focus back to the expression field", () => {
    mount(scene(["kx"]));
    addButtons()[0]!.click();
    expect(document.activeElement).toBe(container.querySelector(".fn-expr"));
  });

  it("writes the multiplication that was meant", () => {
    mount(scene(["2 + ksin(x)", "kx"]));
    addButtons()[0]!.click();
    const exprs = () => store.scene.items.flatMap((i) => (i.kind === "function" ? [i.expr] : []));
    expect(exprs()).toEqual(["2 + k*sin(x)", "kx"]);
    expect(parameters().map((p) => p.name)).toEqual(["k"]);
    // The second row's error now says to write k*x; the slider is already there.
    expect(container.querySelectorAll<HTMLElement>(".fn-error:not([hidden])")).toHaveLength(1);
    expect(addButtons()).toEqual([]);
  });

  it("offers nothing for names that cannot be parameters", () => {
    mount(scene(["foo + x", "x + y"]));
    expect(addButtons()).toEqual([]);
  });
});
