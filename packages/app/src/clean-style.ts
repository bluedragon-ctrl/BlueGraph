/**
 * The menu in a surface's or solid's row that picks how the clean look draws
 * it. The pencil look ignores it, so the panel hides it there (styles.css).
 */
import { CLEAN_STYLES, type CleanStyle } from "@bluegraph/core";
import { el } from "./item-list.js";

const LABELS: Record<CleanStyle, string> = {
  shaded: "Shaded",
  smooth: "Smooth",
  wireframe: "Wireframe",
  transparent: "See-through",
  height: "Colour by height",
};

export function cleanStyleField(doc: Document, onStyle: (style: CleanStyle) => void) {
  const select = el(doc, "select", "clean-style-select");
  for (const style of CLEAN_STYLES) {
    const option = el(doc, "option", "");
    option.value = style;
    option.textContent = LABELS[style];
    select.append(option);
  }
  select.addEventListener("change", () => onStyle(select.value as CleanStyle));
  const box = el(doc, "label", "clean-style");
  const text = el(doc, "span", "range-dash");
  text.textContent = "style";
  box.append(text, select);
  return { box, select };
}
