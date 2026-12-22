/**
 * What the item lists share: a section with a list, an entry in the panel's
 * "+ Add" menu (add-menu.ts), one row per item kept by item id (so typing is never
 * interrupted by a redraw), and the parts every row has: show/hide, colour,
 * and a remove button that hands the keyboard focus to the next row.
 *
 * A row is one line: a coloured dot that shows or hides the item, a title with
 * a summary, and the remove button. Only the open row (open-row.ts) shows its
 * fields and the colour picker. Rows without a `summary` (functions, surfaces,
 * equations) show their expression instead, always, and open when it gets the
 * focus. Errors and results (`notes`) show in folded rows too.
 *
 * A list only edits the scene through the store and redraws from the store's
 * scene, so changes made elsewhere (later: by Claude) show up too.
 */
import { addItem, removeItem, updateItem, type DrawnItem, type ItemPatch, type Scene } from "@bluegraph/core";
import { addMenuFor } from "./add-menu.js";
import { openRowOf } from "./open-row.js";
import type { SceneStore } from "./store.js";

/** The kind-specific part of a row. */
export interface RowBody {
  /** The fields. Without a `summary` they always show, except those with the class "open-only". */
  main: HTMLElement;
  /** What stays visible when the row is folded: its error and result lines. */
  notes?: readonly HTMLElement[];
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
  /** Title and one-line summary of a row whose fields fold away; left out, the row always shows its (single) expression. */
  fold?: { title: string; summary(item: T, scene: Scene): string };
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
  /** The title and summary, which opens and folds the row. */
  readonly toggle: HTMLButtonElement | null;
  readonly summary: HTMLElement | null;
  /** What is wrong with a value that was typed but not accepted. */
  readonly problem: HTMLElement;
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
  const openRow = openRowOf(store);
  const unregister = menu.register({
    ...spec.add,
    noun: spec.noun,
    run() {
      const item = spec.create(store.scene);
      store.set(addItem(store.scene, item));
      openRow.open(item.id);
      const row = rows.get(item.id);
      row?.li.scrollIntoView?.({ block: "nearest" });
      row?.body.focus.focus();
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

    // A number that cannot be used stays in its field, with the reason as its title; the row tells it, folded or not.
    const problem = el(doc, "p", "range-error fn-problem");
    problem.setAttribute("aria-live", "polite");
    problem.hidden = true;
    li.addEventListener("change", () => showProblem(li, problem));

    let toggle: HTMLButtonElement | null = null;
    let summary: HTMLElement | null = null;
    if (spec.fold) {
      toggle = el(doc, "button", "row-toggle");
      toggle.type = "button";
      const title = el(doc, "span", "row-title");
      title.textContent = spec.fold.title;
      summary = el(doc, "span", "row-summary");
      const text = el(doc, "span", "row-text");
      text.append(title, summary);
      toggle.append(text);
      body.main.id = `row-fields-${id}`;
      toggle.setAttribute("aria-controls", body.main.id);
      toggle.addEventListener("click", () => openRow.openAt(li, openRow.id === id ? null : id));
      li.classList.add("folds");
    } else openOnFocus(li, body.main, () => openRow.openAt(li, id));

    li.append(visible, ...(toggle ? [toggle] : []), color, body.main, ...(body.notes ?? []), problem, remove);
    return { li, visible, color, remove, toggle, summary, problem, body };
  }

  function showOpen(row: Row<B>, id: string): void {
    const open = openRow.id === id;
    row.li.classList.toggle("is-open", open);
    row.color.hidden = !open;
    if (!row.toggle) return;
    row.toggle.setAttribute("aria-expanded", String(open));
    // Leaving a field applies what was typed in it, so this comes before it is hidden.
    if (!open && row.body.main.contains(doc.activeElement)) row.toggle.focus();
    row.body.main.hidden = !open;
  }

  function updateRow(row: Row<B>, item: T, n: number, scene: Scene): void {
    row.li.style.setProperty("--fn-color", item.color);
    row.li.classList.toggle("is-hidden", !item.visible);
    row.visible.checked = item.visible;
    row.visible.setAttribute("aria-label", `Show ${spec.noun} ${n}`);
    row.visible.title = item.visible ? "Hide" : "Show";
    if (row.color.value.toLowerCase() !== item.color.toLowerCase()) row.color.value = item.color;
    row.color.setAttribute("aria-label", `Colour of ${spec.noun} ${n}`);
    row.remove.setAttribute("aria-label", `Remove ${spec.noun} ${n}`);
    spec.update(row.body, item, n, row.li, scene);
    if (row.summary && spec.fold) {
      const summary = spec.fold.summary(item, scene);
      if (row.summary.textContent !== summary) row.summary.textContent = summary;
    }
    if (!row.problem.hidden) showProblem(row.li, row.problem);
    showOpen(row, item.id);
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
  const unsubscribeOpen = openRow.subscribe(() => rows.forEach(showOpen));
  return () => {
    unsubscribe();
    unsubscribeOpen();
    unregister();
    section.remove();
  };
}

/** Shows why the first number in `li` that was not accepted cannot be used (its field's title), or nothing. */
function showProblem(li: HTMLElement, line: HTMLElement): void {
  const input = [...li.querySelectorAll<HTMLInputElement>('.range-input[aria-invalid="true"]')].find((i) => i.title !== "" && !i.closest(".so-field[hidden]"));
  const text = input?.title ?? "";
  if (line.textContent !== text) line.textContent = text;
  line.hidden = text === "";
}

/**
 * Opens a row that always shows its fields when one of them gets the focus or
 * the row is clicked. Folding another row moves this one, so with a pointer it
 * waits until the button is released: the click lands where it was aimed.
 */
function openOnFocus(li: HTMLElement, fields: HTMLElement, open: () => void): void {
  const doc = li.ownerDocument;
  let pressed = false;
  li.addEventListener("pointerdown", () => {
    pressed = true;
    const release = () => {
      doc.removeEventListener("pointerup", release);
      doc.removeEventListener("pointercancel", release);
      // After the click, if there is one.
      setTimeout(() => {
        pressed = false;
        if (fields.contains(doc.activeElement)) open();
      });
    };
    doc.addEventListener("pointerup", release);
    doc.addEventListener("pointercancel", release);
  });
  fields.addEventListener("focusin", () => {
    if (!pressed) open();
  });
  li.addEventListener("click", (e) => {
    if (!(e.target as Element).closest("button, .fn-visible")) open();
  });
}

/** Fields that belong together, under a short heading. */
export function fieldGroup(doc: Document, label: string, ...children: HTMLElement[]): HTMLElement {
  const box = el(doc, "div", "row-group");
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", label);
  const heading = el(doc, "span", "row-group-label");
  heading.textContent = label;
  heading.setAttribute("aria-hidden", "true");
  const content = el(doc, "div", "row-group-fields");
  content.append(...children);
  box.append(heading, content);
  return box;
}

/** The problem of a number field with other text in it. */
export const NOT_A_NUMBER = "Type a number.";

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
