/**
 * The one line a folded row shows after its title: "sine to x-axis,
 * 0 ≤ x ≤ 3.142". Expressions are shown as they were typed.
 */
import { solidSpec, type ConicSection, type CutSection, type LabelItem, type ParametricItem, type PointItem, type PolarItem, type RegionItem, type RevolutionItem, type Scene, type SliceSection, type SolidItem, type TangentItem } from "@bluegraph/core";
import { formatRangeValue } from "./view-ranges.js";

type End = number | string | undefined;

/** A number as its field shows it, or the expression; "…" where nothing is typed yet. */
function valueText(value: number | string): string {
  if (typeof value === "number") return formatRangeValue(value, Math.abs(value) || 1);
  return value.trim() || "…";
}

/** Keeps a short part, such as "distance 1.5", on one line. */
const together = (text: string) => text.replaceAll(" ", "\u00a0");

/** "0 ≤ x ≤ 2", "x ≥ 0", "x ≤ 2", or "" without limits. */
export function rangeText(variable: string, min: End, max: End): string {
  if (min !== undefined && max !== undefined) return together(`${valueText(min)} ≤ ${variable} ≤ ${valueText(max)}`);
  if (min !== undefined) return together(`${variable} ≥ ${valueText(min)}`);
  return max !== undefined ? together(`${variable} ≤ ${valueText(max)}`) : "";
}

const list = (...parts: string[]) => parts.filter((p) => p !== "").join(", ");

/** What an item is of, by id: its name, marked when it is not there. */
function reference(scene: Scene, id: string): string {
  if (id === "") return "…";
  return scene.items.some((i) => i.id === id) ? id : `${id} (missing)`;
}

const graph = (scene: Scene, id: string | undefined, expr: string) => (id !== undefined ? reference(scene, id) : valueText(expr));

export function regionSummary(item: RegionItem, scene: Scene): string {
  const range = rangeText("x", item.domain?.min, item.domain?.max);
  if (item.shape === "inequality") return list(valueText(item.inequality), range);
  const other = item.gId === undefined && item.g.trim() === "0" ? "x-axis" : graph(scene, item.gId, item.g);
  return list(`${graph(scene, item.fId, item.f)} to ${other}`, range);
}

export function pointSummary(item: PointItem): string {
  return `${item.label ? `${item.label} ` : ""}(${valueText(item.x)}, ${valueText(item.y)})`;
}

export function tangentSummary(item: TangentItem, scene: Scene): string {
  return `${graph(scene, item.fId, item.f)} at x = ${valueText(item.at)}`;
}

export const labelSummary = (item: LabelItem) => valueText(item.text);

/** A full turn from 0, the usual range, is left out. */
const turnText = (variable: string, min: string, max: string) => (min.trim() === "0" && /^2\s*\*?\s*pi$/.test(max.trim()) ? "" : rangeText(variable, min, max));

export function parametricSummary(item: ParametricItem): string {
  return list(together(`x = ${valueText(item.x)}`), together(`y = ${valueText(item.y)}`), turnText("t", item.tMin, item.tMax));
}

export function polarSummary(item: PolarItem): string {
  return list(`r = ${valueText(item.r)}`, turnText("θ", item.tMin, item.tMax));
}

export function solidSummary(item: SolidItem): string {
  const s = solidSpec(item);
  const n = (v: number) => formatRangeValue(v, 1);
  switch (item.shape) {
    case "cube":
      return `cube, edge ${n(s.side)}`;
    case "cuboid":
      return `cuboid, ${n(s.width)} × ${n(s.depth)} × ${n(s.height)}`;
    case "prism":
    case "pyramid":
      return `${item.shape}, ${s.sides} corners, edge ${n(s.side)}, height ${n(s.height)}`;
    case "cylinder":
    case "cone":
      return `${item.shape}, radius ${n(s.radius)}, height ${n(s.height)}`;
    case "sphere":
      return `sphere, radius ${n(s.radius)}`;
  }
}

export function revolutionSummary(item: RevolutionItem): string {
  return list(`y = ${valueText(item.expr)}`, rangeText("x", item.from, item.to), `around the ${item.axis}-axis`);
}

export function cutSummary(item: CutSection, scene: Scene): string {
  const solids = scene.items.filter((i) => i.kind === "solid" || i.kind === "revolution");
  // The only solid needs no name: "cube" says more than its id.
  const only = solids.length === 1 && solids[0]!.id === item.of ? solids[0]! : null;
  return list(only ? (only.kind === "solid" ? only.shape : "solid of revolution") : reference(scene, item.of), item.points ? "through 3 points" : valueText(item.equation ?? ""));
}

export function sliceSummary(item: SliceSection, scene: Scene): string {
  const surfaces = scene.items.filter((i) => i.kind === "surface");
  const only = surfaces.length === 1 && surfaces[0]!.id === item.of;
  return list(only ? "" : reference(scene, item.of), `${item.axis} = ${valueText(item.at)}`);
}

export function conicSummary(item: ConicSection): string {
  return `tilt ${typeof item.tilt === "number" ? `${formatRangeValue(item.tilt, 90)}°` : valueText(item.tilt)}, ${together(`distance ${valueText(item.distance)}`)}`;
}
