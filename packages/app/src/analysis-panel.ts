/**
 * The "Analyze" panel: zeros, local maxima and minima, y-intercepts and
 * intersections of the visible functions (in the visible x-range), each with
 * a button that marks the point on the graph.
 */
import { addItem, analyzeScene, formatValue, newPoint, type AnalysisPoint, type Scene } from "@bluegraph/core";
import { el } from "./item-list.js";
import type { SceneStore } from "./store.js";

export function mountAnalysisPanel(container: HTMLElement, store: SceneStore): () => void {
  const doc = container.ownerDocument;
  const details = el(doc, "details", "analysis");
  const summary = doc.createElement("summary");
  summary.textContent = "Analyze graphs";
  const body = el(doc, "div", "an-results");
  details.append(summary, body);
  container.append(details);

  const mark = (p: AnalysisPoint, label?: string) =>
    store.update((s) => addItem(s, newPoint(s, { x: formatValue(p.x), y: formatValue(p.y), ...(label ? { label } : {}) })));

  function row(text: string, p: AnalysisPoint, label: string): HTMLElement {
    const li = el(doc, "li", "an-result");
    const span = doc.createElement("span");
    span.textContent = text;
    const button = el(doc, "button", "an-mark");
    button.type = "button";
    button.textContent = "Mark";
    button.setAttribute("aria-label", `Mark ${text} on the graph`);
    button.addEventListener("click", () => mark(p, label));
    li.append(span, button);
    return li;
  }

  const pt = (p: AnalysisPoint) => `(${formatValue(p.x)}, ${formatValue(p.y)})`;

  function render(scene: Scene): void {
    body.replaceChildren();
    const result = analyzeScene(scene);
    const ul = el(doc, "ul", "an-found");
    for (const f of result.functions) {
      const items: [string, AnalysisPoint][] = [
        ...f.zeros.map((p): [string, AnalysisPoint] => [`zero ${pt(p)}`, p]),
        ...f.maxima.map((p): [string, AnalysisPoint] => [`maximum ${pt(p)}`, p]),
        ...f.minima.map((p): [string, AnalysisPoint] => [`minimum ${pt(p)}`, p]),
        ...(f.yIntercept ? [[`y-intercept ${pt(f.yIntercept)}`, f.yIntercept] as [string, AnalysisPoint]] : []),
      ];
      if (items.length === 0) continue;
      const h = el(doc, "li", "an-heading");
      h.textContent = `y = ${f.expr}`;
      ul.append(h, ...items.map(([t, p]) => row(t, p, "")));
    }
    for (const i of result.intersections) {
      const h = el(doc, "li", "an-heading");
      h.textContent = `${i.a} and ${i.b} meet`;
      ul.append(h, ...i.points.map((p) => row(`at ${pt(p)}`, p, "")));
    }
    if (ul.children.length === 0) {
      const none = el(doc, "p", "an-none");
      none.textContent = "Nothing found in the visible part of the graph.";
      body.append(none);
    } else body.append(ul);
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
