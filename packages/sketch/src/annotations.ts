/**
 * Points, tangents and labels in screen pixels, shared by the clean and the
 * pencil look: where each goes on the page and which of them cannot be drawn.
 */
import {
  pointGeometry,
  tangentGeometry,
  type LabelItem,
  type Params,
  type PointItem,
  type Scene,
  type TangentItem,
  type Vec2,
  type ViewTransform,
} from "@bluegraph/core";
import type { ItemError } from "./clean/render.js";

/** Height of the digits of labels, in CSS pixels. */
export const LABEL_SIZE = 14;
/** Radius of a point's dot. */
export const POINT_RADIUS = 3.6;

/** Text placed on the page: `x`, `y` is its top-left corner, `size` the height of a digit. */
export interface TextPlacement {
  text: string;
  x: number;
  y: number;
  size: number;
}

export interface ScreenTangent {
  item: TangentItem;
  /** Point of tangency and the ends of the line across the view. */
  at: Vec2;
  line: [Vec2, Vec2];
}

export interface ScreenPoint {
  item: PointItem;
  at: Vec2;
  label: TextPlacement | null;
}

export interface ScreenLabel {
  item: LabelItem;
  text: TextPlacement;
}

export interface ScreenAnnotations {
  tangents: ScreenTangent[];
  points: ScreenPoint[];
  labels: ScreenLabel[];
  errors: ItemError[];
}

/** The visible points, tangents and labels of `scene`, in scene order. */
export function screenAnnotations(scene: Scene, t: ViewTransform, params: Params): ScreenAnnotations {
  const out: ScreenAnnotations = { tangents: [], points: [], labels: [], errors: [] };
  for (const item of scene.items) {
    if (item.kind === "parameter" || !item.visible) continue;
    if (item.kind === "tangent") {
      const g = tangentGeometry(item, t.view, params, scene.items);
      if (!g.ok) out.errors.push({ id: item.id, error: g.error, field: g.field });
      else {
        const [a, b] = g.tangent.line;
        out.tangents.push({ item, at: t.toScreen(...g.tangent.at), line: [t.toScreen(...a), t.toScreen(...b)] });
      }
    } else if (item.kind === "point") {
      const g = pointGeometry(item, params);
      if (!g.ok) out.errors.push({ id: item.id, error: g.error, field: g.field });
      else {
        const at = t.toScreen(...g.at);
        const size = LABEL_SIZE * 0.9;
        const label = item.label ? { text: item.label, x: at[0] + POINT_RADIUS + 4, y: at[1] - size - POINT_RADIUS - 2, size } : null;
        out.points.push({ item, at, label });
      }
    } else if (item.kind === "label") {
      const [x, y] = t.toScreen(item.x, item.y);
      if (Number.isFinite(x) && Number.isFinite(y)) out.labels.push({ item, text: { text: item.text, x, y: y - LABEL_SIZE / 2, size: LABEL_SIZE } });
    }
  }
  return out;
}

/** The part of the segment a–b inside the rectangle [-margin, width + margin] × [-margin, height + margin], or null. */
export function clipSegment(a: Vec2, b: Vec2, width: number, height: number, margin = 0): [Vec2, Vec2] | null {
  const [x0, y0] = a;
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  let t0 = 0;
  let t1 = 1;
  const edges: [number, number][] = [
    [-dx, x0 + margin],
    [dx, width + margin - x0],
    [-dy, y0 + margin],
    [dy, height + margin - y0],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return null;
    } else {
      const r = q / p;
      if (p < 0) t0 = Math.max(t0, r);
      else t1 = Math.min(t1, r);
    }
  }
  if (!(t0 < t1)) return null;
  return [
    [x0 + dx * t0, y0 + dy * t0],
    [x0 + dx * t1, y0 + dy * t1],
  ];
}
