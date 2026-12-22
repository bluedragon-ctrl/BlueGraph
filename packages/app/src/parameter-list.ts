/**
 * The parameter list: one row per parameter with its name, a slider, the
 * value and a play button that sweeps the slider to and fro, plus an entry in
 * the "+ Add" menus (add-menu.ts). The app's texts call a parameter a slider; "parameter" is
 * its name in the scene and the MCP tools. Expressions of functions, points
 * and tangents may use the names (`a*x^2 + b`), so a slider redraws a whole
 * family of graphs.
 *
 * The slider's range (from … to …) shows under the open row (open-row.ts),
 * which the "⌄" button opens: moving a slider opens nothing, so the panel stays
 * still under the pointer. A row only edits the
 * scene through the store and shows the store's scene.
 */
import { addItem, newParameter, nextParameterName, parameterNameProblem, removeItem, updateItem, type ItemPatch, type ParameterItem, type Scene } from "@bluegraph/core";
import { addMenuFor, type AddMenu } from "./add-menu.js";
import { blurOnEnter, el } from "./item-list.js";
import { advanceParameter, type SweepState } from "./parameter-animation.js";
import { openRowOf } from "./open-row.js";
import type { SceneStore } from "./store.js";
import { formatRangeValue, parseRangeValue } from "./view-ranges.js";

interface Row {
  readonly li: HTMLLIElement;
  readonly name: HTMLInputElement;
  readonly slider: HTMLInputElement;
  readonly value: HTMLOutputElement;
  readonly play: HTMLButtonElement;
  readonly remove: HTMLButtonElement;
  readonly toggle: HTMLButtonElement;
  readonly range: HTMLElement;
  readonly min: HTMLInputElement;
  readonly max: HTMLInputElement;
}

/** Longest step of the animation, so a stalled tab does not jump. */
const MAX_FRAME_MS = 100;

export interface ParameterListOptions {
  /** Time for one sweep of a playing parameter (ms), asked for at every frame. */
  sweepMs?(): number;
  /** The "+ Add" menus that offer a slider (default: the one of `container`). Sliders are in 2D and 3D, which have a menu each. */
  addMenus?: readonly AddMenu[];
}

/** Builds the list into `container` and keeps it in sync with `store`. Returns a function that detaches it. */
export function mountParameterList(container: HTMLElement, store: SceneStore, options: ParameterListOptions = {}): () => void {
  const doc = container.ownerDocument;
  const win = doc.defaultView!;
  const section = el(doc, "section", "parameters");
  section.setAttribute("aria-label", "Sliders");
  const list = el(doc, "ul", "pm-list");
  const menus = options.addMenus ?? [addMenuFor(container)];
  const canAdd = () => nextParameterName(store.scene) !== null;
  const add = () => {
    if (!canAdd()) return;
    const item = newParameter(store.scene);
    store.set(addItem(store.scene, item));
    openRow.open(item.id);
    rows.get(item.id)?.li.scrollIntoView?.({ block: "nearest" });
    rows.get(item.id)?.slider.focus();
  };
  const unregister = menus.map((menu) => menu.register({ group: "Sliders", label: "Slider", example: "a in y = a·x²", noun: "slider", enabled: canAdd, run: add }));
  section.append(list);
  container.append(section);

  const openRow = openRowOf(store);
  const rows = new Map<string, Row>();
  /** The parameters being played. */
  const playing = new Map<string, SweepState>();
  /** Those of them that have moved since they were started. */
  const started = new Set<string>();
  let frame = 0;
  let last = 0;

  const items = (scene: Scene) => scene.items.filter((i): i is ParameterItem => i.kind === "parameter");

  function tick(now: number): void {
    frame = 0;
    const dt = Math.min(MAX_FRAME_MS, last === 0 ? 16 : now - last);
    last = now;
    for (const [id, state] of [...playing]) {
      const item = items(store.scene).find((p) => p.id === id);
      if (!item) {
        playing.delete(id);
        continue;
      }
      const next = advanceParameter({ ...state, value: item.value }, item.min, item.max, dt, options.sweepMs?.());
      playing.set(id, next);
      // One run of the animation is one step for undo.
      store.update((s) => updateItem(s, id, { value: Number(next.value.toFixed(4)) }), { join: started.has(id) });
      started.add(id);
    }
    if (playing.size > 0) frame = win.requestAnimationFrame(tick);
    else last = 0;
  }

  function setPlaying(id: string, on: boolean): void {
    if (on) {
      const item = items(store.scene).find((p) => p.id === id);
      if (!item) return;
      // Start upwards, unless the slider is at its right end.
      started.delete(id);
      playing.set(id, { value: item.value, direction: item.value >= item.max ? -1 : 1 });
      if (frame === 0) frame = win.requestAnimationFrame(tick);
    } else playing.delete(id);
    const row = rows.get(id);
    if (row) showPlaying(row, on);
  }

  function showPlaying(row: Row, on: boolean): void {
    row.play.setAttribute("aria-pressed", String(on));
    row.play.textContent = on ? "❚❚" : "▶";
    row.play.setAttribute("aria-label", `${on ? "Stop" : "Play"} slider ${row.name.value || ""}`.trim());
  }

  function createRow(id: string): Row {
    const li = el(doc, "li", "pm");
    li.dataset.id = id;
    const edit = (patch: ItemPatch) => store.update((s) => updateItem(s, id, patch));
    const current = () => items(store.scene).find((p) => p.id === id);

    const error = el(doc, "p", "range-error pm-error");
    error.hidden = true;
    error.setAttribute("aria-live", "polite");
    const report = (problem: string | null) => {
      error.textContent = problem ?? "";
      error.hidden = problem === null;
    };

    const name = el(doc, "input", "pm-name");
    name.type = "text";
    name.maxLength = 1;
    for (const [k, v] of Object.entries({ autocomplete: "off", autocapitalize: "off", spellcheck: "false" })) name.setAttribute(k, v);
    name.addEventListener("change", () => {
      const taken = items(store.scene).some((p) => p.id !== id && p.name === name.value);
      const problem = taken ? `There is already a slider ${name.value}.` : parameterNameProblem(name.value);
      name.setAttribute("aria-invalid", String(problem !== null));
      report(problem);
      if (problem === null) edit({ name: name.value });
    });
    blurOnEnter(name);

    const slider = el(doc, "input", "pm-slider");
    slider.type = "range";
    slider.addEventListener("input", () => {
      setPlaying(id, false);
      edit({ value: Number(slider.value) });
    });

    const value = el(doc, "output", "pm-value");

    const play = el(doc, "button", "pm-play");
    play.type = "button";
    play.addEventListener("click", () => setPlaying(id, !playing.has(id)));

    const remove = el(doc, "button", "fn-remove");
    remove.type = "button";
    remove.textContent = "×";
    remove.addEventListener("click", () => {
      const index = items(store.scene).findIndex((p) => p.id === id);
      const name = current()?.name ?? "";
      setPlaying(id, false);
      store.update((s) => removeItem(s, id), { notice: `Slider ${name} removed.` });
      const rest = items(store.scene);
      const next = rest[Math.min(index, rest.length - 1)];
      (next ? rows.get(next.id)?.remove : menus.find((menu) => !menu.root.hidden)?.button)?.focus();
    });

    const toggle = el(doc, "button", "pm-toggle");
    toggle.type = "button";
    toggle.title = "Range";
    toggle.addEventListener("click", () => openRow.openAt(li, openRow.id === id ? null : id));

    const rangeInput = (end: "min" | "max") => {
      const input = el(doc, "input", "range-input pm-range-input");
      input.type = "text";
      input.inputMode = "decimal";
      input.setAttribute("autocomplete", "off");
      input.addEventListener("change", () => {
        const number = parseRangeValue(input.value);
        const item = current();
        const other = item ? (end === "min" ? item.max : item.min) : 0;
        const bad = number === null || (end === "min" ? !(number < other) : !(number > other));
        input.setAttribute("aria-invalid", String(bad));
        report(bad ? (number === null ? "Type a number." : "“from” must be less than “to”.") : null);
        if (!bad) edit({ [end]: number });
      });
      blurOnEnter(input);
      return input;
    };
    const min = rangeInput("min");
    const max = rangeInput("max");
    const range = el(doc, "div", "pm-range");
    range.id = `row-fields-${id}`;
    toggle.setAttribute("aria-controls", range.id);
    const from = el(doc, "span", "range-dash");
    from.textContent = "slider from";
    const to = el(doc, "span", "range-dash");
    to.textContent = "to";
    range.append(from, min, to, max);

    const equals = el(doc, "span", "pm-equals");
    equals.textContent = "=";
    equals.setAttribute("aria-hidden", "true");
    const top = el(doc, "div", "pm-top");
    top.append(name, equals, slider, value, play, toggle, remove);
    const main = el(doc, "div", "pm-main");
    main.append(top, range, error);
    li.append(main);
    return { li, name, slider, value, play, remove, toggle, range, min, max };
  }

  function showOpen(row: Row, id: string): void {
    const open = openRow.id === id;
    row.li.classList.toggle("is-open", open);
    row.toggle.setAttribute("aria-expanded", String(open));
    if (!open && row.range.contains(doc.activeElement)) row.toggle.focus();
    row.range.hidden = !open;
  }

  function updateRow(row: Row, item: ParameterItem, n: number): void {
    const active = doc.activeElement;
    if (active !== row.name && row.name.getAttribute("aria-invalid") !== "true") row.name.value = item.name;
    row.name.setAttribute("aria-label", `Name of slider ${n}`);
    // The range goes first: a slider clamps its value to the range it has.
    row.slider.min = String(item.min);
    row.slider.max = String(item.max);
    row.slider.step = String(item.step);
    if (Number(row.slider.value) !== item.value) row.slider.value = String(item.value);
    row.slider.setAttribute("aria-label", `Value of slider ${item.name}`);
    const span = item.max - item.min;
    row.value.textContent = formatRangeValue(item.value, span / 10);
    for (const [input, v, label] of [
      [row.min, item.min, "from"],
      [row.max, item.max, "to"],
    ] as const) {
      if (active !== input && input.getAttribute("aria-invalid") !== "true") input.value = formatRangeValue(v, span);
      input.setAttribute("aria-label", `Slider ${label} for ${item.name}`);
    }
    row.toggle.setAttribute("aria-label", `Range of slider ${item.name}`);
    showPlaying(row, playing.has(item.id));
    showOpen(row, item.id);
  }

  function render(scene: Scene): void {
    const params = items(scene);
    const ids = new Set(params.map((p) => p.id));
    for (const [id, row] of rows) {
      if (!ids.has(id)) {
        playing.delete(id);
        row.li.remove();
        rows.delete(id);
      }
    }
    params.forEach((item, index) => {
      let row = rows.get(item.id);
      if (!row) {
        row = createRow(item.id);
        rows.set(item.id, row);
      }
      updateRow(row, item, index + 1);
      if (list.children[index] !== row.li) list.insertBefore(row.li, list.children[index] ?? null);
    });
    section.classList.toggle("is-empty", params.length === 0);
  }

  render(store.scene);
  const unsubscribe = store.subscribe((scene, _previous, { origin }) => {
    // Undo brings a value back; a playing slider would run away from it.
    if (origin === "undo" || origin === "redo") playing.clear();
    render(scene);
  });
  const unsubscribeOpen = openRow.subscribe(() => rows.forEach(showOpen));
  return () => {
    unsubscribe();
    unsubscribeOpen();
    for (const remove of unregister) remove();
    if (frame !== 0) win.cancelAnimationFrame(frame);
    section.remove();
  };
}
