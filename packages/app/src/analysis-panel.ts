/**
 * The "Analyze graphs" panel: zeros, local maxima and minima, y-intercepts and
 * intersections of the visible functions (in the visible x-range), each with
 * a button that marks the point on the graph.
 *
 * The points fold by function and by pair of functions, under a line with
 * their number ("sine and hyperbola: 10 points"). What falls on the same point
 * is one line ("zero, minimum (0, 0)"), so the number counts points. A group
 * that is alone opens by itself.
 */
import { addItem, analyzeScene, formatValue, MAX_ANALYSIS_POINTS, newPoint, type AnalysisPoint, type Scene } from "@bluegraph/core";
import { el } from "./item-list.js";
import type { SceneStore } from "./store.js";

/** The points of one function, or of one pair. */
export interface AnalysisGroup {
  key: string;
  /** The items it is about, by id. */
  ids: string[];
  title: string;
  points: { text: string; x: string; y: string }[];
}

/** What the panel lists for `scene`: a group for each function and each pair with points. */
export function analysisGroups(scene: Scene): AnalysisGroup[] {
  const { functions, intersections } = analyzeScene(scene);
  const groups: AnalysisGroup[] = [];

  function add(ids: string[], found: [what: string, points: AnalysisPoint[]][]): void {
    const at = new Map<string, { what: string[]; x: string; y: string }>();
    for (const [what, points] of found) {
      for (const p of points) {
        const [x, y] = [formatValue(p.x), formatValue(p.y)];
        const key = `(${x}, ${y})`;
        const same = at.get(key);
        if (!same) at.set(key, { what: [what], x, y });
        else if (!same.what.includes(what)) same.what.push(what);
      }
    }
    if (at.size === 0) return;
    // The search stops at a most number of points of one kind; then there may be more.
    const more = found.some(([, points]) => points.length >= MAX_ANALYSIS_POINTS);
    const count = `${at.size}${more ? " or more" : ""} ${at.size === 1 ? "point" : "points"}`;
    groups.push({
      key: ids.join(" "),
      ids,
      title: `${ids.join(" and ")}: ${count}`,
      points: [...at].map(([key, { what, x, y }]) => ({ text: `${what.join(", ")} ${key}`.trim(), x, y })),
    });
  }

  for (const f of functions) {
    add([f.id], [["zero", f.zeros], ["maximum", f.maxima], ["minimum", f.minima], ["y-intercept", f.yIntercept ? [f.yIntercept] : []]]);
  }
  for (const i of intersections) add([i.a, i.b], [["meet at", i.points]]);
  return groups;
}

interface GroupView {
  readonly root: HTMLDetailsElement;
  readonly summary: HTMLElement;
  readonly list: HTMLElement;
  readonly ids: string[];
  /** The points the list shows. */
  shown: string;
}

export function mountAnalysisPanel(container: HTMLElement, store: SceneStore): () => void {
  const doc = container.ownerDocument;
  const details = el(doc, "details", "analysis");
  const summary = doc.createElement("summary");
  summary.textContent = "Analyze graphs";
  const body = el(doc, "div", "an-results");
  const none = el(doc, "p", "an-none");
  none.textContent = "Nothing found in the visible part of the graph.";
  body.append(none);
  details.append(summary, body);
  container.append(details);

  /** Kept while their functions are there, so a group stays open when its points come and go. */
  const views = new Map<string, GroupView>();

  function createView(group: AnalysisGroup, open: boolean): GroupView {
    const root = el(doc, "details", "an-group");
    root.open = open;
    const title = doc.createElement("summary");
    const list = el(doc, "ul", "an-found");
    root.append(title, list);
    return { root, summary: title, list, ids: group.ids, shown: "" };
  }

  function pointRow({ text, x, y }: AnalysisGroup["points"][number], title: string): HTMLElement {
    const li = el(doc, "li", "an-result");
    const span = doc.createElement("span");
    span.textContent = text;
    const button = el(doc, "button", "an-mark");
    button.type = "button";
    button.textContent = "Mark";
    button.setAttribute("aria-label", `Mark ${title}, ${text}, on the graph`);
    button.addEventListener("click", () => store.update((s) => addItem(s, newPoint(s, { x, y }))));
    li.append(span, button);
    return li;
  }

  function render(scene: Scene): void {
    const groups = analysisGroups(scene);
    const there = new Set(scene.items.map((i) => i.id));
    for (const [key, view] of views) if (!view.ids.every((id) => there.has(id))) views.delete(key);

    const shown = groups.map((group) => {
      let view = views.get(group.key);
      if (!view) views.set(group.key, (view = createView(group, groups.length === 1)));
      view.summary.textContent = group.title;
      // Unchanged lines stay, and with them the focus on a "Mark" button.
      const points = group.points.map((p) => p.text).join("\n");
      if (view.shown !== points) {
        view.shown = points;
        view.list.replaceChildren(...group.points.map((p) => pointRow(p, group.ids.join(" and "))));
      }
      return view.root;
    });
    for (const child of [...body.children]) if (child !== none && !shown.includes(child as HTMLDetailsElement)) child.remove();
    shown.forEach((root, i) => {
      if (body.children[i] !== root) body.insertBefore(root, body.children[i] ?? null);
    });
    none.hidden = shown.length > 0;
  }

  let frame = 0;
  const win = doc.defaultView!;
  const schedule = () => {
    if (!details.open || frame !== 0) return;
    frame = win.requestAnimationFrame(() => {
      frame = 0;
      render(store.scene);
    });
  };
  details.addEventListener("toggle", () => details.open && render(store.scene));
  const unsubscribe = store.subscribe((scene, prev) => {
    // Marking a point or moving a slider changes what is found; points alone do not.
    if (scene.items !== prev.items || scene.view !== prev.view) schedule();
  });
  return () => {
    unsubscribe();
    if (frame !== 0) win.cancelAnimationFrame(frame);
    details.remove();
  };
}
