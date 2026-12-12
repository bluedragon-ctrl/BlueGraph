/**
 * The settings menu: a "Settings" button that opens pencil or clean drawing,
 * the paper (plain or squared), the neatness slider (loose sketch …
 * ruler-precise), the speed of "being drawn" and the speed of playing
 * parameters.
 *
 * Paper and neatness are part of the scene; the look and the speeds are viewing
 * choices of this browser. The menu opens in the flow of the panel, so the
 * scrolling panel never clips it.
 */
import type { Paper } from "@bluegraph/core";
import type { Look } from "./graph.js";
import { setNeatness, setPaper } from "./scene-edit.js";
import type { Speed } from "./speeds.js";
import type { SceneStore } from "./store.js";

export interface SettingsMenuOptions {
  look: Look;
  onLookChange(look: Look): void;
  drawSpeed: Speed;
  onDrawSpeedChange(speed: Speed): void;
  parameterSpeed: Speed;
  onParameterSpeedChange(speed: Speed): void;
}

const LOOKS: { value: Look; label: string }[] = [
  { value: "pencil", label: "Pencil" },
  { value: "clean", label: "Clean" },
];

const PAPERS: { value: Paper; label: string }[] = [
  { value: "squared", label: "Squared" },
  { value: "plain", label: "Plain" },
];

const SPEEDS: { value: Speed; label: string }[] = [
  { value: "slow", label: "Slow" },
  { value: "medium", label: "Medium" },
  { value: "fast", label: "Fast" },
];

export function mountSettingsMenu(container: HTMLElement, store: SceneStore, options: SettingsMenuOptions): () => void {
  const doc = container.ownerDocument;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string) => {
    const node = doc.createElement(tag);
    node.className = className;
    return node;
  };

  const root = make("div", "settings");
  const toggle = make("button", "settings-button");
  toggle.type = "button";
  toggle.textContent = "⚙ Settings";
  toggle.setAttribute("aria-expanded", "false");
  toggle.setAttribute("aria-controls", "settings-popup");
  const popup = make("div", "settings-popup");
  popup.id = "settings-popup";
  popup.setAttribute("role", "group");
  popup.setAttribute("aria-label", "Settings");
  popup.hidden = true;

  // Pencil / Clean as a two-way switch.
  const looks = make("div", "look-switch");
  looks.setAttribute("role", "radiogroup");
  looks.setAttribute("aria-label", "Drawing");
  let current = options.look;
  const lookButtons = LOOKS.map(({ value, label }) => {
    const button = doc.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.setAttribute("role", "radio");
    button.dataset.look = value;
    button.addEventListener("click", () => {
      if (value === current) return;
      current = value;
      showLook();
      options.onLookChange(value);
    });
    looks.append(button);
    return button;
  });
  function showLook(): void {
    for (const b of lookButtons) b.setAttribute("aria-checked", String(b.dataset.look === current));
    pencilOnly.hidden = current !== "pencil";
  }

  function select<T extends string>(label: string, className: string, choices: { value: T; label: string }[], onChange: (value: T) => void) {
    const row = make("label", "look-row");
    row.append(label);
    const field = make("select", `look-paper ${className}`);
    for (const choice of choices) {
      const option = doc.createElement("option");
      option.value = choice.value;
      option.textContent = choice.label;
      field.append(option);
    }
    field.addEventListener("change", () => onChange(field.value as T));
    row.append(field);
    return { row, field };
  }

  const paper = select("Paper", "settings-paper", PAPERS, (value) => store.update((s) => setPaper(s, value)));

  const neatLabel = make("label", "look-row");
  neatLabel.append("Neatness");
  const neatness = make("input", "look-neatness");
  neatness.type = "range";
  neatness.min = "0";
  neatness.max = "1";
  neatness.step = "0.05";
  neatness.addEventListener("input", () => store.update((s) => setNeatness(s, Number(neatness.value))));
  const ends = make("span", "look-ends");
  ends.setAttribute("aria-hidden", "true");
  const loose = doc.createElement("span");
  loose.textContent = "sketchy";
  const neat = doc.createElement("span");
  neat.textContent = "ruler";
  ends.append(loose, neat);
  const slider = make("span", "look-slider");
  slider.append(neatness, ends);
  neatLabel.append(slider);

  const draw = select("Drawing speed", "settings-draw-speed", SPEEDS, options.onDrawSpeedChange);
  draw.field.value = options.drawSpeed;
  const sweep = select("Parameter speed", "settings-parameter-speed", SPEEDS, options.onParameterSpeedChange);
  sweep.field.value = options.parameterSpeed;

  // Settings that only the pencil look uses.
  const pencilOnly = make("div", "look-pencil");
  pencilOnly.append(paper.row, neatLabel, draw.row);
  popup.append(looks, pencilOnly, sweep.row);
  root.append(toggle, popup);
  container.append(root);

  function open(): void {
    popup.hidden = false;
    toggle.setAttribute("aria-expanded", "true");
    doc.addEventListener("pointerdown", onOutside);
  }
  function close(): void {
    popup.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
    doc.removeEventListener("pointerdown", onOutside);
  }
  const onOutside = (e: Event) => {
    if (!root.contains(e.target as Node)) close();
  };
  toggle.addEventListener("click", () => (popup.hidden ? open() : close()));
  root.addEventListener("keydown", (e) => {
    if (popup.hidden || e.key !== "Escape") return;
    e.preventDefault();
    close();
    toggle.focus();
  });

  function showScene(): void {
    const scene = store.scene;
    paper.field.value = scene.paper;
    neatness.value = String(scene.neatness);
    neatness.setAttribute("aria-valuetext", neatnessText(scene.neatness));
  }

  showLook();
  showScene();
  const unsubscribe = store.subscribe((scene, previous) => {
    if (scene.paper !== previous.paper || scene.neatness !== previous.neatness) showScene();
  });
  return () => {
    unsubscribe();
    close();
    root.remove();
  };
}

/** Words for the slider's value, read out by screen readers. */
export function neatnessText(neatness: number): string {
  if (neatness >= 0.9) return "ruler-precise";
  if (neatness >= 0.6) return "neat";
  if (neatness >= 0.3) return "hand-drawn";
  return "sketchy";
}
