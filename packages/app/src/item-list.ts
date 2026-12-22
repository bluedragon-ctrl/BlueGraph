/**
 * What the item lists share: a section with a list, an entry in the panel's
 * "+ Add" menu (add-menu.ts), one row per item kept by item id (so typing is never
 * interrupted by a redraw), and the parts every row has: show/hide, colour,
 * and a remove button that hands the keyboard focus to the next row.
 *
 * A list only edits the scene through the store and redraws from the store's
 * scene, so changes made elsewhere (later: by Claude) show up too.
 */
import { addItem, removeItem, updateItem, type DrawnItem, type ItemPatch, type Scene } from "@bluegraph/core";
import { addMenuFor } from "./add-menu.js";
import type { SceneStore } from "./store.js";

/** The kind-specific part of a row. */
export interface RowBody {
  /** The middle of the row, between the colour and the remove button. */
  main: HTMLElement;
  /** What gets the focus when the item has just been added. */
  focus: HTMLElement;
}

export interface ItemListSpec<T extends DrawnItem, B extends RowBody> {
  /** Class of the section and its accessible name. */
  sectionClass: string;
  label: string;
  listClass: string;
  rowClass: string;
  /** Its entry in the "+ Add" menu: the group heading, the name and an example. */
  add: { group: string; label: string; example: string };
  /** Names the item in accessible labels: "Show {noun} 2", "Remove {noun} 2". */
  noun: string;
  /** The items of this list, in scene order. */
  items(scene: Scene): T[];
  /** A new item for the menu entry. */
  create(scene: Scene): T;
  /** Builds the body of a row; `edit` applies a patch to its item. */
  build(doc: Document, id: string, edit: (patch: ItemPatch) => void): B;
  /** Shows `item` (number `n` in the list) in the body; `li` is the whole row, `scene` the scene it is in (its parameters may be used). */
  update(body: B, item: T, n: number, li: HTMLLIElement, scene: Scene): void;
}

interface Row<B> {
  readonly li: HTMLLIElement;
  readonly visible: HTMLInputElement;
  readonly color: HTMLInputElement;
  readonly remove: HTMLButtonElement;
  readonly body: B;
}

/** Builds the list into `container` and keeps it in sync with `store`. Returns a function that detaches it. */
export function mountItemList<T extends DrawnItem, B extends RowBody>(container: HTMLElement, store: SceneStore, spec: ItemListSpec<T, B>): () => void {
  const doc = container.ownerDocument;
  const section = el(doc, "section", `item-list ${spec.sectionClass}`);
  section.setAttribute("aria-label", spec.label);
  const list = el(doc, "ul", spec.listClass);
  section.append(list);
  container.append(section);
  const menu = addMenuFor(container);
  const unregister = menu.register({
    ...spec.add,
    noun: spec.noun,
    run() {
      const item = spec.create(store.scene);
      store.set(addItem(store.scene, item));
      rows.get(item.id)?.body.focus.focus();
    },
  });

  const rows = new Map<string, Row<B>>();

  function createRow(id: string): Row<B> {
    const li = el(doc, "li", spec.rowClass);
    li.dataset.id = id;
    const edit = (patch: ItemPatch) => store.update((s) => updateItem(s, id, patch));

    const visible = el(doc, "input", "fn-visible");
    visible.type = "checkbox";
    visible.addEventListener("change", () => edit({ visible: visible.checked }));

    const color = el(doc, "input", "fn-color");
    color.type = "color";
    color.addEventListener("input", () => edit({ color: color.value }));

    const body = spec.build(doc, id, edit);

    const remove = el(doc, "button", "fn-remove");
    remove.type = "button";
    remove.textContent = "×";
    remove.addEventListener("click", () => {
      const index = spec.items(store.scene).findIndex((i) => i.id === id);
      const noun = spec.noun[0]!.toUpperCase() + spec.noun.slice(1);
      store.update((s) => removeItem(s, id), { notice: `${noun} ${index + 1} removed.` });
      // Keep the keyboard focus in the list.
      const items = spec.items(store.scene);
      const next = items[Math.min(index, items.length - 1)];
      (next ? rows.get(next.id)?.remove : menu.button)?.focus();
    });

    li.append(visible, color, body.main, remove);
    return { li, visible, color, remove, body };
  }

  function updateRow(row: Row<B>, item: T, n: number, scene: Scene): void {
    row.li.style.setProperty("--fn-color", item.color);
    row.li.classList.toggle("is-hidden", !item.visible);
    row.visible.checked = item.visible;
    row.visible.setAttribute("aria-label", `Show ${spec.noun} ${n}`);
    if (row.color.value.toLowerCase() !== item.color.toLowerCase()) row.color.value = item.color;
    row.color.setAttribute("aria-label", `Colour of ${spec.noun} ${n}`);
    row.remove.setAttribute("aria-label", `Remove ${spec.noun} ${n}`);
    spec.update(row.body, item, n, row.li, scene);
  }

  function render(scene: Scene): void {
    const items = spec.items(scene);
    const ids = new Set(items.map((i) => i.id));
    for (const [id, row] of rows) {
      if (!ids.has(id)) {
        row.li.remove();
        rows.delete(id);
      }
    }
    items.forEach((item, index) => {
      let row = rows.get(item.id);
      if (!row) {
        row = createRow(item.id);
        rows.set(item.id, row);
      }
      updateRow(row, item, index + 1, scene);
      // Keep the DOM order equal to the scene order (moves only what is out of place).
      if (list.children[index] !== row.li) list.insertBefore(row.li, list.children[index] ?? null);
    });
    section.classList.toggle("is-empty", items.length === 0);
  }

  render(store.scene);
  const unsubscribe = store.subscribe((scene) => render(scene));
  return () => {
    unsubscribe();
    unregister();
    section.remove();
  };
}

/** A new element with a class. */
export function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className: string): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  node.className = className;
  return node;
}

/** Enter leaves a text field (which commits it). */
export function blurOnEnter(input: HTMLInputElement): void {
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") input.blur();
  });
}

/** A text field for an expression: no autocorrect, Enter leaves it, `onInput` on every change. */
export function expressionInput(doc: Document, placeholder: string, onInput: (value: string) => void): HTMLInputElement {
  const input = el(doc, "input", "fn-expr");
  input.type = "text";
  input.placeholder = placeholder;
  for (const [k, v] of Object.entries({ autocomplete: "off", autocapitalize: "off", autocorrect: "off", spellcheck: "false", enterkeyhint: "done" })) {
    input.setAttribute(k, v);
  }
  input.addEventListener("input", () => onInput(input.value));
  blurOnEnter(input);
  return input;
}

/** An expression field with its prefix, such as "y =". */
export function prefixedField(doc: Document, prefix: string, input: HTMLInputElement): HTMLElement {
  const box = el(doc, "div", "fn-field");
  const label = el(doc, "span", "fn-prefix");
  label.textContent = prefix;
  label.setAttribute("aria-hidden", "true");
  box.append(label, input);
  return box;
}

/** The (hidden) error line of a row, announced when it changes. */
export function errorLine(doc: Document, id: string): HTMLElement {
  const p = el(doc, "p", "fn-error");
  p.id = id;
  p.hidden = true;
  p.setAttribute("aria-live", "polite");
  return p;
}
