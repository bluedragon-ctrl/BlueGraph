/**
 * The list of solids of revolution of 3D graphs: one row per solid with f(x),
 * the x-range (expressions, so `pi` or a parameter can be typed), the axis it
 * turns around, whether the generating curve and the axis are shown, and the
 * volume. Rows work as in curve-lists.ts.
 */
import { formatValue, newRevolution, revolutionVolume, sceneParams, type CleanStyle, type Item, type RevolutionAxis, type RevolutionItem } from "@bluegraph/core";
import { checkRow, setValue } from "./annotation-lists.js";
import { cleanStyleField } from "./clean-style.js";
import { el, errorLine, expressionInput, fieldGroup, mountItemList, prefixedField } from "./item-list.js";
import { revolutionSummary } from "./summaries.js";
import type { SceneStore } from "./store.js";

/** The volume as the row shows it, or a dash when the solid cannot be made. */
export function volumeText(item: RevolutionItem, params: Record<string, number>): string {
  const volume = revolutionVolume(item, params);
  return volume === null ? "V = –" : `V ≈ ${formatValue(volume)}`;
}

export function mountRevolutionList(container: HTMLElement, store: SceneStore): () => void {
  return mountItemList<RevolutionItem, ReturnType<typeof body>>(container, store, {
    sectionClass: "revolutions",
    label: "Solids of revolution",
    listClass: "an-list",
    rowClass: "fn an rv",
    add: { group: "Objects", label: "Solid of revolution", example: "y = √x turned" },
    noun: "solid of revolution",
    fold: { title: "Solid of revolution", summary: revolutionSummary },
    items: (scene) => scene.items.filter((i: Item): i is RevolutionItem => i.kind === "revolution"),
    create: (scene) => newRevolution(scene),
    build: (doc, id, edit) => body(doc, id, edit),
    update(b, item, n, li, scene) {
      for (const k of ["expr", "from", "to"] as const) setValue(b[k], item[k]);
      b.expr.setAttribute("aria-label", `Solid of revolution ${n}: f(x)`);
      b.from.setAttribute("aria-label", `Solid of revolution ${n}: x from`);
      b.to.setAttribute("aria-label", `Solid of revolution ${n}: x to`);
      b.axis.value = item.axis;
      b.style.select.value = item.clean ?? "shaded";
      b.style.select.setAttribute("aria-label", `Solid of revolution ${n}: style`);
      b.axis.setAttribute("aria-label", `Solid of revolution ${n}: axis`);
      b.curve.checked = item.curve;
      b.curve.setAttribute("aria-label", `Solid of revolution ${n}: show the curve and the axis`);
      // The volume needs many values of f: only work it out again when f, the range, the axis or a parameter changed (not on every orbit).
      const params = sceneParams(scene);
      const key = JSON.stringify([item.expr, item.from, item.to, item.axis, params]);
      if (b.volumeKey !== key) {
        b.volumeKey = key;
        b.volume.textContent = item.expr.trim() === "" ? "" : volumeText(item, params);
      }
      checkRow(b, li, item, scene);
    },
  });

  function body(doc: Document, id: string, edit: (patch: { expr?: string; from?: string; to?: string; axis?: RevolutionAxis; curve?: boolean; clean?: CleanStyle }) => void) {
    const error = errorLine(doc, `rv-error-${id}`);
    const expr = expressionInput(doc, "e.g. sqrt(x)", (v) => edit({ expr: v }));
    const from = expressionInput(doc, "0", (v) => edit({ from: v }));
    const to = expressionInput(doc, "2", (v) => edit({ to: v }));
    for (const i of [expr, from, to]) i.setAttribute("aria-describedby", error.id);
    const range = el(doc, "div", "an-at");
    range.append(prefixedField(doc, "x from", from), prefixedField(doc, "to", to));

    const axis = el(doc, "select", "so-shape");
    for (const a of ["x", "y"] as const) {
      const option = el(doc, "option", "");
      option.value = a;
      option.textContent = `around the ${a}-axis`;
      axis.append(option);
    }
    axis.addEventListener("change", () => edit({ axis: axis.value as RevolutionAxis }));
    const curve = el(doc, "input", "rv-curve");
    curve.type = "checkbox";
    curve.addEventListener("change", () => edit({ curve: curve.checked }));
    const curveBox = el(doc, "label", "so-field");
    const curveText = el(doc, "span", "range-dash");
    curveText.textContent = "show curve";
    curveBox.append(curve, curveText);
    const volume = el(doc, "p", "rv-volume");
    volume.setAttribute("aria-live", "polite");

    const main = el(doc, "div", "fn-main an-main");
    const style = cleanStyleField(doc, (clean) => edit({ clean }));
    main.append(fieldGroup(doc, "Curve", prefixedField(doc, "y =", expr), range), fieldGroup(doc, "Turned", axis, curveBox), style.box);
    return { main, notes: [volume, error], focus: expr, style, expr, from, to, axis, curve, volume, error, fields: { expr, from, to } as Record<string, HTMLInputElement>, checked: null as string | null, volumeKey: null as string | null };
  }
}
