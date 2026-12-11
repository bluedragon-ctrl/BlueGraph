/**
 * The optional link to the BlueGraph MCP server's live view. When the app is
 * served by that server, the server's scene replaces the local one, changes
 * Claude makes arrive as they happen, and edits made here are sent back
 * (after a short pause, so a drag is one edit). Without a server (for example
 * the GitHub Pages copy) nothing happens and the app works on its own.
 */
import { parseScene, type Scene } from "@bluegraph/core";
import type { SceneStore } from "./store.js";

export interface LiveOptions {
  /** Pause after the last local change before it is sent (ms). */
  delay?: number;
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

  let remote: Scene | null = first;
  store.set(first);
  options.onStatus?.(true);

  let timer: ReturnType<typeof setTimeout> | undefined;
  const send = (): void => {
    timer = undefined;
    void doFetch("api/scene", {
      method: "PUT",
      headers: { "content-type": "application/json", "x-client-id": clientId },
      body: JSON.stringify(store.scene),
    }).catch(() => {});
  };
  const unsubscribe = store.subscribe((scene) => {
    if (scene === remote) return;
    clearTimeout(timer);
    timer = setTimeout(send, delay);
  });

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
    // A change of ours that is still waiting is dropped: the newer scene wins.
    clearTimeout(timer);
    timer = undefined;
    remote = parsed.scene;
    store.set(parsed.scene);
  };
  events.onerror = () => options.onStatus?.(events.readyState === 1);
  events.onopen = () => options.onStatus?.(true);

  return () => {
    clearTimeout(timer);
    unsubscribe();
    events.close();
    options.onStatus?.(false);
  };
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
