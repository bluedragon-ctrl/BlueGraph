/**
 * Keeps the graph in this browser's storage, so it survives a reload: the last
 * scene of each dimension (the 2D / 3D switch brings both back) and the size of
 * the canvas, so the view can be fitted to another one without stretching.
 * The history of undo is not kept.
 */
import { parseScene, type Dimension, type Scene } from "@bluegraph/core";
import type { SceneStore } from "./store.js";

export const AUTOSAVE_KEY = "bluegraph.autosave";

export interface CanvasSize {
  width: number;
  height: number;
}

export interface SavedGraph {
  /** The dimension that was shown. */
  dimension: Dimension;
  scenes: Partial<Record<Dimension, Scene>>;
  size: CanvasSize | null;
}

type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;

/** The browser's storage, or null where it is switched off. */
export function browserStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Reads the saved graph; null if there is none that can be used. */
export function loadSaved(storage: Storage | null): SavedGraph | null {
  try {
    const data = JSON.parse(storage?.getItem(AUTOSAVE_KEY) ?? "null") as { dimension?: unknown; scenes?: Record<string, unknown>; size?: Partial<CanvasSize> | null } | null;
    if (!data) return null;
    const scenes: SavedGraph["scenes"] = {};
    for (const dimension of ["2d", "3d"] as const) {
      const parsed = parseScene(data.scenes?.[dimension]);
      if (parsed.ok && parsed.scene.dimension === dimension) scenes[dimension] = parsed.scene;
    }
    const dimension = data.dimension === "3d" ? "3d" : "2d";
    if (!scenes[dimension]) return null;
    const { width = 0, height = 0 } = data.size ?? {};
    return { dimension, scenes, size: width > 0 && height > 0 ? { width, height } : null };
  } catch {
    return null;
  }
}

export interface AutosaveOptions {
  storage: Storage | null;
  /** What was loaded, so the scene of the other dimension is kept. */
  saved: SavedGraph | null;
  /** The size of the canvas now. */
  size(): CanvasSize | null;
  /** Saves at most this often (ms, default 300). */
  delay?: number;
}

/** Saves the store's scene after every change. Returns a function that stops it. */
export function startAutosave(store: SceneStore, options: AutosaveOptions): () => void {
  const scenes: SavedGraph["scenes"] = { ...options.saved?.scenes };
  let timer: ReturnType<typeof setTimeout> | undefined;

  function save(): void {
    clearTimeout(timer);
    timer = undefined;
    const saved: SavedGraph = { dimension: store.scene.dimension, scenes, size: options.size() };
    try {
      options.storage?.setItem(AUTOSAVE_KEY, JSON.stringify(saved));
    } catch {
      // Full or switched off: the app works on without it.
    }
  }
  /** Leaving the page: what still waits is saved now. */
  const flush = () => {
    if (timer !== undefined) save();
  };

  const unsubscribe = store.subscribe((scene, previous, { origin }) => {
    // The start scene fitted to the screen is not the student's work yet.
    if (origin === "fit" && !scenes[scene.dimension]) return;
    if (scene.dimension !== previous.dimension) scenes[previous.dimension] = previous;
    scenes[scene.dimension] = scene;
    // Not restarted by further changes: a playing slider never pauses.
    timer ??= setTimeout(save, options.delay ?? 300);
  });
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", flush);
  return () => {
    clearTimeout(timer);
    unsubscribe();
    window.removeEventListener("pagehide", flush);
    document.removeEventListener("visibilitychange", flush);
  };
}
