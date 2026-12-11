/**
 * The "Look" section: pencil or clean drawing, the paper (plain or squared),
 * the neatness slider (loose sketch … ruler-precise) and "Save PNG".
 *
 * Paper and neatness are part of the scene; the look is a viewing choice of
 * this browser and lives in the graph. 3D graphs are always clean for now, so
 * in 3D the switch is disabled and a note says why.
 */
import type { Paper } from "@bluegraph/core";
import type { Look } from "./graph.js";
import { setNeatness, setPaper } from "./scene-edit.js";
import type { SceneStore } from "./store.js";

export interface LookControlsOptions {
  look: Look;
  onLookChange(look: Look): void;
  /** Saves the picture; the button is disabled until the promise settles. */
  onExport(): Promise<void>;
  /** Draws the pencil picture again, stroke by stroke. */
  onReplay?(): void;
}

const LOOKS: { value: Look; label: string }[] = [
  { value: "pencil", label: "Pencil" },
  { value: "clean", label: "Clean" },
];

const PAPERS: { value: Paper; label: string }[] = [
  { value: "squared", label: "Squared" },
  { value: "plain", label: "Plain" },
];

export function mountLookControls(container: HTMLElement, store: SceneStore, options: LookControlsOptions): () => void {
  const doc = container.ownerDocument;
  const section = doc.createElement("section");
  section.className = "look";
  section.setAttribute("aria-label", "Look");

  // Pencil / Clean as a two-way switch.
  const looks = doc.createElement("div");
  looks.className = "look-switch";
  looks.setAttribute("role", "radiogroup");
  looks.setAttribute("aria-label", "Drawing");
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
  let current = options.look;
  function showLook(): void {
    const flat = store.scene.dimension === "2d";
    for (const b of lookButtons) {
      b.setAttribute("aria-checked", String(flat ? b.dataset.look === current : b.dataset.look === "clean"));
      b.disabled = !flat;
    }
    pencilOnly.hidden = !flat || current !== "pencil";
    note.hidden = flat;
  }

  const note = doc.createElement("p");
  note.className = "look-note";
  note.textContent = "3D graphs are drawn clean for now; their pencil look is coming.";

  // Settings that only the pencil look shows.
  const pencilOnly = doc.createElement("div");
  pencilOnly.className = "look-pencil";

  const paperLabel = doc.createElement("label");
  paperLabel.className = "look-row";
  paperLabel.append("Paper");
  const paper = doc.createElement("select");
  paper.className = "look-paper";
  for (const { value, label } of PAPERS) {
    const option = doc.createElement("option");
    option.value = value;
    option.textContent = label;
    paper.append(option);
  }
  paper.addEventListener("change", () => store.update((s) => setPaper(s, paper.value as Paper)));
  paperLabel.append(paper);

  const neatLabel = doc.createElement("label");
  neatLabel.className = "look-row";
  neatLabel.append("Neatness");
  const neatness = doc.createElement("input");
  neatness.type = "range";
  neatness.className = "look-neatness";
  neatness.min = "0";
  neatness.max = "1";
  neatness.step = "0.05";
  neatness.addEventListener("input", () => store.update((s) => setNeatness(s, Number(neatness.value))));
  const ends = doc.createElement("span");
  ends.className = "look-ends";
  ends.setAttribute("aria-hidden", "true");
  const loose = doc.createElement("span");
  loose.textContent = "sketchy";
  const neat = doc.createElement("span");
  neat.textContent = "ruler";
  ends.append(loose, neat);
  const slider = doc.createElement("span");
  slider.className = "look-slider";
  slider.append(neatness, ends);
  neatLabel.append(slider);
  pencilOnly.append(paperLabel, neatLabel);
  if (options.onReplay) {
    const replay = doc.createElement("button");
    replay.type = "button";
    replay.className = "look-replay";
    replay.textContent = "Watch it being drawn";
    replay.addEventListener("click", () => options.onReplay!());
    pencilOnly.append(replay);
  }

  const save = doc.createElement("button");
  save.type = "button";
  save.className = "look-save";
  save.textContent = "Save PNG";
  save.addEventListener("click", () => {
    save.disabled = true;
    save.textContent = "Saving…";
    options.onExport().finally(() => {
      save.disabled = false;
      save.textContent = "Save PNG";
    });
  });

  section.append(looks, note, pencilOnly, save);
  container.append(section);

  function showScene(): void {
    const scene = store.scene;
    paper.value = scene.paper;
    neatness.value = String(scene.neatness);
    neatness.setAttribute("aria-valuetext", neatnessText(scene.neatness));
  }

  showLook();
  showScene();
  const unsubscribe = store.subscribe((scene, previous) => {
    if (scene.paper !== previous.paper || scene.neatness !== previous.neatness) showScene();
    if (scene.dimension !== previous.dimension) showLook();
  });
  return () => {
    unsubscribe();
    section.remove();
  };
}

/** Words for the slider's value, read out by screen readers. */
export function neatnessText(neatness: number): string {
  if (neatness >= 0.9) return "ruler-precise";
  if (neatness >= 0.6) return "neat";
  if (neatness >= 0.3) return "hand-drawn";
  return "sketchy";
}
