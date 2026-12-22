/**
 * The optional link to the BlueGraph MCP server's live view. When the app is
 * served by that server, the server's scene replaces the local one, changes
 * Claude makes arrive as they happen, and edits made here are sent back
 * (after a short pause, so a drag is one edit). Claude's changes are steps of
 * the student's undo history, and undoing one is an edit like any other. A new
 * server starts with an empty graph: then the student's graph stays and is
 * sent to it. Without a server (for example the GitHub Pages copy) nothing
 * happens and the app works on its own.
 */
import { parseScene, type Scene } from "@bluegraph/core";
import type { SceneStore } from "./store.js";

export interface LiveOptions {
  /** Pause after the last local change before it is sent (ms). */
  delay?: number;
  /** The store holds the student's own graph (saved in this browser), not the start scene. */
  saved?: boolean;
  fetch?: typeof fetch;
  eventSource?: (url: string) => EventSource;
  /** Called when the connection is made or lost. */
  onStatus?: (connected: boolean) => void;
}

/** Connects the store to the server if there is one; returns a function that disconnects. */
export async function connectLive(store: SceneStore, options: LiveOptions = {}): Promise<(() => void) | null> {
  const doFetch = options.fetch ?? fetch.bind(globalThis);
  const delay = options.delay ?? 300;
  const clientId = Math.random().toString(36).slice(2);

  const first = await getScene(doFetch);
  if (!first) return null;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const send = async (): Promise<void> => {
    clearTimeout(timer);
    timer = undefined;
    await doFetch("api/scene", {
      method: "PUT",
      headers: { "content-type": "application/json", "x-client-id": clientId },
      body: JSON.stringify(store.scene),
    }).catch(() => {});
  };
  const unsubscribe = store.subscribe((_scene, _previous, { origin }) => {
    if (origin === "live") return;
    clearTimeout(timer);
    timer = setTimeout(send, delay);
  });

  /** Takes the scene the server has when the connection is made (again), unless the student's graph should stay. */
  let own = options.saved ?? false;
  const connected = async (scene: Scene): Promise<void> => {
    if (own && scene.items.length === 0 && store.scene.items.length > 0) return send();
    // No step for undo if there is nothing of the student's to go back to, or only the view differs.
    const join = !own || sameGraph(scene, store.scene);
    own = true;
    if (!sameScene(scene, store.scene)) store.set(scene, { origin: "live", join });
  };
  await connected(first);
  options.onStatus?.(true);

  /** The stream starts with the server's scene, also after a lost connection. */
  let snapshot: "first" | "again" | null = "first";

  const events = (options.eventSource ?? ((url) => new EventSource(url)))("api/events");
  events.onmessage = (event: MessageEvent<string>) => {
    let data: { scene?: unknown; source?: string | null };
    try {
      data = JSON.parse(event.data);
    } catch {
      return;
    }
    if (data.source === clientId) return;
    const parsed = parseScene(data.scene);
    if (!parsed.ok) return;
    const at = snapshot;
    snapshot = null;
    if (at !== null) {
      // An edit made while connecting is newer than the server's scene.
      if (at === "again" || timer === undefined) void connected(parsed.scene);
      return;
    }
    // A change of ours that is still waiting is dropped: the newer scene wins.
    clearTimeout(timer);
    timer = undefined;
    store.set(parsed.scene, { origin: "live" });
  };
  events.onerror = () => options.onStatus?.(events.readyState === 1);
  events.onopen = () => {
    snapshot ??= "again";
    options.onStatus?.(true);
  };

  return () => {
    clearTimeout(timer);
    unsubscribe();
    events.close();
    options.onStatus?.(false);
  };
}

/** Compares by content; both are parsed, so the order of fields does not matter. */
function sameScene(a: Scene, b: Scene): boolean {
  return JSON.stringify(parseScene(a)) === JSON.stringify(parseScene(b));
}

/** The same graph, though perhaps seen from elsewhere. */
function sameGraph(a: Scene, b: Scene): boolean {
  return sameScene(a, { ...b, view: a.view, camera: a.camera });
}

async function getScene(doFetch: typeof fetch): Promise<Scene | null> {
  try {
    const res = await doFetch("api/scene", { headers: { accept: "application/json" } });
    if (!res.ok || !(res.headers.get("content-type") ?? "").includes("json")) return null;
    const parsed = parseScene(((await res.json()) as { scene?: unknown }).scene);
    return parsed.ok ? parsed.scene : null;
  } catch {
    return null;
  }
}
