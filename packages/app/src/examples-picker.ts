/**
 * The "Teaching graphs" menu: a list of ready-made graphs (examples.ts),
 * grouped by topic. Choosing one replaces the graph and shows what to try.
 */
import { EXAMPLES, exampleToScene } from "./examples.js";
import type { SceneStore } from "./store.js";

export interface ExamplesPickerOptions {
  /** Called after a 2D example is loaded, so its view can be fitted to the screen. */
  onLoadFlat(): void;
}

export function mountExamplesPicker(container: HTMLElement, store: SceneStore, options: ExamplesPickerOptions): () => void {
  const doc = container.ownerDocument;
  const root = doc.createElement("div");
  root.className = "examples";
  const select = doc.createElement("select");
  select.className = "look-paper examples-select";
  select.setAttribute("aria-label", "Teaching graphs");
  const option = (text: string, value: string) => {
    const node = doc.createElement("option");
    node.textContent = text;
    node.value = value;
    return node;
  };
  const placeholder = option("Load a teaching graph…", "");
  placeholder.disabled = true;
  select.append(placeholder);
  const groups = new Map<string, HTMLOptGroupElement>();
  for (const example of EXAMPLES) {
    let group = groups.get(example.topic);
    if (!group) {
      group = doc.createElement("optgroup");
      group.label = example.topic;
      groups.set(example.topic, group);
      select.append(group);
    }
    group.append(option(example.title, example.id));
  }
  select.value = "";
  const note = doc.createElement("p");
  note.className = "examples-note";
  note.setAttribute("role", "status");
  note.hidden = true;
  root.append(select, note);
  container.append(root);

  let loading = false;
  select.addEventListener("change", () => {
    const example = EXAMPLES.find((e) => e.id === select.value);
    // Back to the placeholder, so the same graph can be chosen again to start it over.
    select.value = "";
    if (!example) return;
    loading = true;
    store.set(exampleToScene(example, store.scene));
    if (store.scene.dimension === "2d") options.onLoadFlat();
    loading = false;
    note.textContent = `${example.title}. ${example.note}`;
    note.hidden = false;
  });
  // The note belongs to the dimension it was loaded in.
  const unsubscribe = store.subscribe((scene, previous) => {
    if (!loading && scene.dimension !== previous.dimension) note.hidden = true;
  });
  return () => {
    unsubscribe();
    root.remove();
  };
}
