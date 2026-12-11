import { mountFunctionList } from "./function-list.js";
import { mountGraph } from "./graph.js";
import { exampleScene } from "./example.js";
import { connectLive } from "./live.js";
import { mountLookControls } from "./look-controls.js";
import { mountRegionList } from "./region-list.js";
import { startPencilWorker } from "./pencil-client.js";
import { SceneStore } from "./store.js";
import { APP_TITLE } from "./title.js";
import { mountViewRanges } from "./view-ranges.js";
import "./styles.css";

document.title = APP_TITLE;

const store = new SceneStore(exampleScene());
const panel = document.querySelector<HTMLElement>("#panel")!;
const graphArea = document.querySelector<HTMLElement>("#graph")!;

const pencil = startPencilWorker();
const graph = mountGraph(graphArea, store, { pencil, look: pencil ? "pencil" : "clean" });
mountFunctionList(panel, store);
mountRegionList(panel, store);
mountViewRanges(panel, store, { onEqualScale: (view) => graph.fitView(view) });
mountLookControls(panel, store, {
  look: graph.look,
  onLookChange: (look) => graph.setLook(look),
  onExport: async () => {
    const png = await graph.exportPng();
    if (png) download(png, "bluegraph.png");
  },
});

// Optional: when served by the MCP server, follow its scene (and send edits back).
void connectLive(store);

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
