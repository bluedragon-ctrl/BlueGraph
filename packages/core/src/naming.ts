/**
 * Ids and colours for new items, shared by the app and the MCP server so both
 * name and colour new items the same way.
 */
import { isParameterName } from "./expression.js";
import type { Scene } from "./scene.js";

/** Coloured pencils for new items, used in this order. */
export const PENCIL_COLORS: readonly string[] = [
  "#1f5fbf", // blue
  "#c0392b", // red
  "#2e8b57", // green
  "#d35400", // orange
  "#7d3c98", // violet
  "#8b5a2b", // brown
  "#c2185b", // magenta
  "#117a8b", // teal
];

/** The first id of the form `f1`, `f2`, … (or with another prefix) that no item uses yet. */
export function nextItemId(scene: Pick<Scene, "items">, prefix = "f"): string {
  const used = new Set(scene.items.map((i) => i.id));
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

/** The first pencil colour no item uses yet (or the next one in the cycle). */
export function nextColor(scene: Pick<Scene, "items">): string {
  const colors = scene.items.flatMap((i) => (i.kind === "parameter" ? [] : [i.color.toLowerCase()]));
  const used = new Set(colors);
  return PENCIL_COLORS.find((c) => !used.has(c)) ?? PENCIL_COLORS[colors.length % PENCIL_COLORS.length]!;
}

/** Letters offered to new parameters, in this order. */
const PARAMETER_LETTERS = "abcdkmnpqrstuvwzfghijlo";

/** The first parameter letter no parameter uses yet (`a`, `b`, …), or null when all are taken. */
export function nextParameterName(scene: Pick<Scene, "items">): string | null {
  const used = new Set(scene.items.flatMap((i) => (i.kind === "parameter" ? [i.name] : [])));
  return [...PARAMETER_LETTERS].find((c) => isParameterName(c) && !used.has(c)) ?? null;
}
