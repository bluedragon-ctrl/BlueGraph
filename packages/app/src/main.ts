import { equalAspectView } from "@bluegraph/core";
import { renderClean } from "@bluegraph/sketch";
import { exampleScene } from "./example.js";
import { APP_TITLE } from "./title.js";

document.title = APP_TITLE;

const scene = exampleScene();
const app = document.querySelector<HTMLElement>("#app")!;
const canvas = document.createElement("canvas");
canvas.setAttribute("aria-label", "Graph");
app.append(canvas);
const ctx = canvas.getContext("2d")!;

/** Renders the scene at the canvas's current size; one unit is equally long on both axes. */
function draw(): void {
  const width = app.clientWidth;
  const height = app.clientHeight;
  if (width === 0 || height === 0) return;
  const pixelRatio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  const view = equalAspectView(scene.view, width, height);
  renderClean(ctx, { ...scene, view }, { width, height, pixelRatio });
}

let frame = 0;
new ResizeObserver(() => {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(draw);
}).observe(app);
draw();
