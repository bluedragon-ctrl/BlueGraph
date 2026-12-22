import { DEFAULT_CAMERA, DEFAULT_VIEW } from "@bluegraph/core";
import { addMenuFor, mountAddMenu } from "./add-menu.js";
import { mountAnalysisPanel } from "./analysis-panel.js";
import { mountLabelList, mountPointList, mountTangentList } from "./annotation-lists.js";
import { mountImplicitList, mountParametricList, mountPolarList } from "./curve-lists.js";
import { mountBoxRanges } from "./box-ranges.js";
import { mountDimensionSwitch } from "./dimension-switch.js";
import { mountFunctionList, mountSurfaceList } from "./function-list.js";
import { mountSolidList } from "./solid-list.js";
import { mountRevolutionList } from "./revolution-list.js";
import { mountConicList, mountCutList, mountSliceList } from "./section-list.js";
import { mountParameterList } from "./parameter-list.js";
import { mountGraph } from "./graph.js";
import { mountGraphToolbar } from "./graph-toolbar.js";
import { example3dScene, exampleScene } from "./example.js";
import { mountExamplesPicker } from "./examples-picker.js";
import { browserStorage, loadSaved, startAutosave } from "./autosave.js";
import { mountHistoryControls } from "./history-controls.js";
import { connectLive } from "./live.js";
import { mountKeypad } from "./keypad.js";
import { mountMissingParameters } from "./missing-parameter.js";
import { setCamera } from "./scene-edit.js";
import { mountSettingsMenu } from "./settings-menu.js";
import { DRAW_MS, SWEEP_MS, type Speed } from "./speeds.js";
import { mountRegionList } from "./region-list.js";
import { startPencilWorker } from "./pencil-client.js";
import { mountStartHint } from "./start-hint.js";
import { SceneStore } from "./store.js";
import { APP_TITLE } from "./title.js";
import { mountUndoNotice } from "./undo-notice.js";
import { mountViewPanel } from "./view-panel.js";
import { mountViewRanges } from "./view-ranges.js";
import "./styles.css";

document.title = APP_TITLE;

// The graph of the last visit, or the start scene.
const storage = browserStorage();
const saved = loadSaved(storage);
const store = new SceneStore(saved?.scenes[saved.dimension] ?? exampleScene());
const panel = document.querySelector<HTMLElement>("#panel")!;
const graphArea = document.querySelector<HTMLElement>("#graph")!;

const pencil = startPencilWorker();
const graph = mountGraph(graphArea, store, { pencil, look: pencil ? "pencil" : "clean", viewSize: saved?.size ?? null });
startAutosave(store, { storage, saved, size: () => graph.size() });
mountUndoNotice(graphArea, store);
// Viewing choices of this browser, set in the settings menu.
let drawSpeed: Speed = "fast";
let parameterSpeed: Speed = "medium";

// The top row: the dimension switch, undo and redo, and the settings menu.
const top = document.createElement("div");
top.className = "panel-top";
panel.append(top);
mountDimensionSwitch(top, store, { fresh: (dimension) => saved?.scenes[dimension] ?? (dimension === "3d" ? example3dScene() : exampleScene()) });
mountHistoryControls(top, store);
// Where every graph starts: "+ Add" (one menu per dimension) and the examples.
const start = document.createElement("div");
start.className = "panel-start";
panel.append(start);
// "+ Add slider k" in the error lines of every list.
mountMissingParameters(panel, store);

// The lists and view settings of each dimension; only the scene's dimension is shown.
const flat = panelGroup("2d");
mountFunctionList(flat, store);
mountImplicitList(flat, store);
mountParametricList(flat, store);
mountPolarList(flat, store);
mountRegionList(flat, store);
mountPointList(flat, store);
mountTangentList(flat, store);
mountLabelList(flat, store);
mountAnalysisPanel(flat, store);
const space = panelGroup("3d");
mountSurfaceList(space, store);
mountSolidList(space, store);
mountRevolutionList(space, store);
mountCutList(space, store);
mountSliceList(space, store);
mountConicList(space, store);
// The sliders of both dimensions are above the lists; they come last in the "+ Add" menus.
const addMenus = [addMenuFor(flat), addMenuFor(space)] as const;
mountAddMenu(flat, start);
mountAddMenu(space, start);
mountExamplesPicker(start, store, { onLoadFlat: () => graph.fitView(store.scene.view) });
mountParameterList(panel, store, { sweepMs: () => SWEEP_MS[parameterSpeed], addMenus });
panel.append(flat, space);
mountStartHint(graphArea, store, {
  onType: (dimension) => (dimension === "3d" ? addMenus[1].run("surface") : addMenus[0].run("function")),
  onExamples: () => {
    const select = start.querySelector<HTMLSelectElement>(".examples-select")!;
    select.focus();
    try {
      select.showPicker();
    } catch {
      // An older browser: the focus shows where the examples are.
    }
  },
});
// The "View" panel, below the lists: the ranges of each dimension.
const view = mountViewPanel(panel);
mountViewRanges(view.flat, store, { onEqualScale: (v) => graph.fitView(v) });
mountBoxRanges(view.space, store);
const showGroups = () => {
  flat.hidden = view.flat.hidden = addMenus[0].root.hidden = store.scene.dimension !== "2d";
  space.hidden = view.space.hidden = addMenus[1].root.hidden = store.scene.dimension !== "3d";
};
showGroups();
store.subscribe((scene, previous) => {
  if (scene.dimension !== previous.dimension) showGroups();
});

// The style menus of 3D items are for the clean look only.
panel.dataset.look = graph.look;

mountGraphToolbar(graphArea, {
  look: graph.look,
  onLookChange: (look) => {
    graph.setLook(look);
    settings.setLook(look);
    panel.dataset.look = look;
  },
  onReset: () => {
    if (store.scene.dimension === "3d") store.update((s) => setCamera(s, { ...DEFAULT_CAMERA }));
    else graph.fitView(DEFAULT_VIEW);
  },
  onReplay: () => graph.replay(DRAW_MS[drawSpeed]),
  onExport: async () => {
    const png = await graph.exportPng();
    if (png) download(png, "bluegraph.png");
  },
});

const settings = mountSettingsMenu(top, store, {
  look: graph.look,
  drawSpeed,
  onDrawSpeedChange: (speed) => (drawSpeed = speed),
  parameterSpeed,
  onParameterSpeedChange: (speed) => (parameterSpeed = speed),
});

// Last in the panel: it stays at the panel's bottom edge while an expression field has the focus.
mountKeypad(panel);

// Optional: when served by the MCP server, follow its scene (and send edits back).
void connectLive(store, { saved: saved !== null });
// Last, when everything shows the scene: the view an undo brings back may be from before the window was resized.
store.subscribe((_scene, _previous, { origin }) => {
  if (origin === "undo" || origin === "redo") graph.refitView();
});

function panelGroup(dimension: "2d" | "3d"): HTMLElement {
  const group = document.createElement("div");
  group.className = "panel-group";
  group.dataset.dimension = dimension;
  return group;
}

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
