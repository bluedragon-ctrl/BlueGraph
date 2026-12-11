import { mountFunctionList } from "./function-list.js";
import { mountGraph } from "./graph.js";
import { exampleScene } from "./example.js";
import { SceneStore } from "./store.js";
import { APP_TITLE } from "./title.js";
import { mountViewRanges } from "./view-ranges.js";
import "./styles.css";

document.title = APP_TITLE;

const store = new SceneStore(exampleScene());
const panel = document.querySelector<HTMLElement>("#panel")!;
const graphArea = document.querySelector<HTMLElement>("#graph")!;

const graph = mountGraph(graphArea, store);
mountFunctionList(panel, store);
mountViewRanges(panel, store, { onEqualScale: (view) => graph.fitView(view) });
