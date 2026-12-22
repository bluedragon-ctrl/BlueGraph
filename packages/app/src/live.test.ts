import { addItem, createScene, newFunction, type Scene } from "@bluegraph/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { connectLive } from "./live.js";
import { setView } from "./scene-edit.js";
import { SceneStore } from "./store.js";

class FakeSource {
  onmessage: ((e: MessageEvent<string>) => void) | null = null;
  onerror: (() => void) | null = null;
  onopen: (() => void) | null = null;
  readyState = 1;
  closed = false;
  close(): void {
    this.closed = true;
  }
  push(data: unknown): void {
    this.onmessage?.({ data: JSON.stringify(data) } as MessageEvent<string>);
  }
}

const json = (body: unknown, type = "application/json") => new Response(JSON.stringify(body), { headers: { "content-type": type } });

afterEach(() => vi.useRealTimers());

describe("connectLive", () => {
  it("does nothing without a server", async () => {
    const store = new SceneStore(createScene());
    const before = store.scene;
    const html = vi.fn(async () => new Response("<html>", { headers: { "content-type": "text/html" } }));
    expect(await connectLive(store, { fetch: html as unknown as typeof fetch })).toBeNull();
    const down = vi.fn(async () => Promise.reject(new Error("offline")));
    expect(await connectLive(store, { fetch: down as unknown as typeof fetch })).toBeNull();
    expect(store.scene).toBe(before);
  });

  it("takes the server's scene, applies pushed changes and sends local edits once", async () => {
    vi.useFakeTimers();
    const remote = setView(createScene(), { xMin: -1, xMax: 1, yMin: -1, yMax: 1 });
    const source = new FakeSource();
    const calls: { url: string; init?: RequestInit }[] = [];
    const fake = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, ...(init ? { init } : {}) });
      return json({ scene: remote });
    });
    const store = new SceneStore(createScene());
    const stop = await connectLive(store, { fetch: fake as unknown as typeof fetch, eventSource: () => source as unknown as EventSource, delay: 50 });
    expect(stop).not.toBeNull();
    expect(store.scene.view.xMax).toBe(1);
    expect(calls).toHaveLength(1); // the initial GET; taking the server's scene sends nothing back

    const pushed = setView(remote, { xMin: -5, xMax: 5, yMin: -5, yMax: 5 });
    source.push({ scene: pushed, source: null });
    expect(store.scene.view.xMax).toBe(5);
    await vi.advanceTimersByTimeAsync(100);
    expect(calls).toHaveLength(1); // pushed changes are not echoed

    store.update((s) => setView(s, { xMin: 0, xMax: 2, yMin: 0, yMax: 2 }));
    store.update((s) => setView(s, { xMin: 0, xMax: 3, yMin: 0, yMax: 3 }));
    await vi.advanceTimersByTimeAsync(100);
    expect(calls).toHaveLength(2);
    const put = calls[1]!;
    expect(put.init?.method).toBe("PUT");
    expect(JSON.parse(put.init!.body as string).view.xMax).toBe(3);

    const id = (put.init!.headers as Record<string, string>)["x-client-id"];
    const before = store.scene;
    source.push({ scene: remote, source: id });
    expect(store.scene).toBe(before); // own echo ignored

    stop!();
    expect(source.closed).toBe(true);
  });

  describe("with undo and a saved graph", () => {
    const withItem = (expr: string) => addItem(createScene(), newFunction(createScene(), { expr }));
    async function connect(server: Scene, local: Scene, saved: boolean) {
      vi.useFakeTimers();
      const source = new FakeSource();
      const puts: Scene[] = [];
      const fake = vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === "PUT") puts.push(JSON.parse(init.body as string));
        return json({ scene: server });
      });
      const store = new SceneStore(local);
      await connectLive(store, { fetch: fake as unknown as typeof fetch, eventSource: () => source as unknown as EventSource, delay: 50, saved });
      return { store, source, puts };
    }

    it("undoing Claude's edit is sent to the server, also back to a scene that came from it", async () => {
      const { store, source, puts } = await connect(withItem("x"), createScene(), false);
      expect(store.canUndo).toBe(false); // the start scene is nothing to go back to
      source.push({ scene: withItem("x"), source: null });
      expect(store.canUndo).toBe(false); // the stream repeats the scene first
      source.push({ scene: withItem("x^2"), source: null });
      const claude = store.scene;
      store.update((s) => setView(s, { xMin: 0, xMax: 2, yMin: 0, yMax: 2 }));
      await vi.advanceTimersByTimeAsync(100);
      store.undo();
      expect(store.scene).toBe(claude);
      await vi.advanceTimersByTimeAsync(100);
      expect(puts).toHaveLength(2);
      expect(puts[1]).toEqual(claude);
      store.undo();
      await vi.advanceTimersByTimeAsync(100);
      expect(puts[2]).toEqual(withItem("x"));
    });

    it("keeps the saved graph and sends it when the server's is empty, also after a new server started", async () => {
      const mine = withItem("x");
      const { store, source, puts } = await connect(createScene(), mine, true);
      expect(store.scene).toBe(mine);
      expect(puts).toEqual([mine]);
      source.push({ scene: mine, source: null });
      expect(store.canUndo).toBe(false);
      source.onopen!();
      source.push({ scene: createScene(), source: null });
      expect(store.scene).toBe(mine);
      expect(puts).toEqual([mine, mine]);
      // But Claude may clear the graph.
      source.push({ scene: createScene(), source: null });
      expect(store.scene.items).toHaveLength(0);
      store.undo();
      expect(store.scene).toBe(mine);
    });

    it("shows the server's graph instead of the saved one, which undo brings back", async () => {
      const mine = withItem("x");
      const { store, puts } = await connect(withItem("x^2"), mine, true);
      expect(store.scene).toEqual(withItem("x^2"));
      expect(puts).toEqual([]);
      store.undo();
      expect(store.scene).toBe(mine);
    });
  });
});
