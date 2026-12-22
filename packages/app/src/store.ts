/**
 * Holds the current scene, the single source of truth of the app, and the
 * history for undo and redo. The UI replaces the scene through `set` or
 * `update`; everything that shows it (function list, range fields, canvas)
 * subscribes and redraws from it.
 *
 * Every change is a step that can be undone, but a run of changes to the same
 * thing (typing an expression, turning the mouse wheel) is one step while the
 * changes follow each other quickly, and one drag is one step however long it
 * takes (`hold`, wired to the pointer in history-controls.ts). Claude's edits
 * from the live view are steps of the same history, each one its own.
 */
import type { Scene } from "@bluegraph/core";

/** Where a change comes from: the student, undo or redo, Claude (live view), or the graph adapting the view to its size. */
export type ChangeOrigin = "edit" | "undo" | "redo" | "live" | "fit";

/** Identifies one step of the history. */
export type Step = object;

export interface ChangeOptions {
  /** Default "edit". */
  origin?: ChangeOrigin;
  /** Part of what is already there, not a step of its own: it cannot be undone separately. */
  join?: boolean;
  /** A message to show with an "Undo" button, such as "Function 2 removed." */
  notice?: string;
}

export interface Change extends Readonly<ChangeOptions> {
  readonly origin: ChangeOrigin;
  readonly join: boolean;
  /** The step that undo would take back now; null when there is none. */
  readonly step: Step | null;
}

export type SceneListener = (scene: Scene, previous: Scene, change: Change) => void;

/** Changes to the same thing that follow each other within this time (ms) are one step. */
export const MERGE_MS = 1000;
/** The oldest steps are forgotten beyond this many. */
export const MAX_STEPS = 200;

interface Entry {
  readonly step: Step;
  /** The scene to go back (or forward) to. */
  readonly scene: Scene;
}

export class SceneStore {
  #scene: Scene;
  readonly #listeners = new Set<SceneListener>();
  #past: Entry[] = [];
  #future: Entry[] = [];
  /** What the last step changed and when, while more changes may still join it. */
  #open: { key: string; time: number } | null = null;
  #held = false;
  /** Inside `step`: whether its step has been made; null outside. */
  #grouped: boolean | null = null;

  constructor(
    scene: Scene,
    private readonly now: () => number = () => Date.now(),
  ) {
    this.#scene = scene;
  }

  get scene(): Scene {
    return this.#scene;
  }

  get canUndo(): boolean {
    return this.#past.length > 0;
  }

  get canRedo(): boolean {
    return this.#future.length > 0;
  }

  /** Replaces the scene and notifies the listeners (unless it is the same object). */
  set(scene: Scene, options: ChangeOptions = {}): void {
    if (scene === this.#scene) return;
    const previous = this.#scene;
    const change = { ...options, origin: options.origin ?? "edit", join: options.join ?? false };
    if (!change.join) this.#record(previous, scene, change.origin);
    this.#replace(scene, change);
  }

  /** Applies a pure edit to the current scene. */
  update(edit: (scene: Scene) => Scene, options?: ChangeOptions): void {
    this.set(edit(this.#scene), options);
  }

  /** Makes all changes inside `run` one step. */
  step(run: () => void): void {
    if (this.#grouped !== null) return run();
    this.#grouped = false;
    try {
      run();
    } finally {
      this.#grouped = null;
      this.#open = null;
    }
  }

  /** A finger or button goes down (true): a new step starts, and changes to one thing belong to it until it is released (false). */
  hold(held: boolean): void {
    if (held) this.#open = null;
    this.#held = held;
  }

  undo(): void {
    this.#travel(this.#past, this.#future, 1, "undo");
  }

  redo(): void {
    this.#travel(this.#future, this.#past, 1, "redo");
  }

  /** Whether `step` can be undone. */
  hasStep(step: Step): boolean {
    return this.#past.some((e) => e.step === step);
  }

  /** Undoes `step` and everything after it, as one change. */
  undoTo(step: Step): void {
    const index = this.#past.findIndex((e) => e.step === step);
    if (index >= 0) this.#travel(this.#past, this.#future, this.#past.length - index, "undo");
  }

  /** Calls `listener` after every change; returns a function that unsubscribes. */
  subscribe(listener: SceneListener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Adds a step that goes back to `previous`, unless the change belongs to the last step. */
  #record(previous: Scene, next: Scene, origin: ChangeOrigin): void {
    if (this.#grouped) return;
    const key = origin === "edit" && this.#grouped === null ? changeKey(previous, next) : null;
    const time = this.now();
    const open = this.#open;
    this.#open = key === null ? null : { key, time };
    if (open && open.key === key && (this.#held || time - open.time < MERGE_MS)) return;
    if (this.#grouped === false) this.#grouped = true;
    this.#past.push({ step: {}, scene: previous });
    if (this.#past.length > MAX_STEPS) this.#past.shift();
    this.#future = [];
  }

  #travel(from: Entry[], to: Entry[], count: number, origin: "undo" | "redo"): void {
    let scene = this.#scene;
    for (let i = 0; i < count; i++) {
      const entry = from.pop();
      if (!entry) break;
      to.push({ step: entry.step, scene });
      scene = entry.scene;
    }
    if (scene === this.#scene) return;
    this.#open = null;
    this.#replace(scene, { origin, join: false });
  }

  #replace(scene: Scene, change: Omit<Change, "step">): void {
    const previous = this.#scene;
    this.#scene = scene;
    const full: Change = { ...change, step: this.#past.at(-1)?.step ?? null };
    for (const listener of this.#listeners) listener(scene, previous, full);
  }
}

/**
 * Names the one thing an edit changed ("view", "a.value"), so a run of edits to
 * it can be one step. Null for edits that always are a step of their own:
 * adding and removing, on/off switches, and changes to several things.
 */
export function changeKey(previous: Scene, next: Scene): string | null {
  const field = onlyDifference(previous, next);
  if (field !== "items") return field;
  if (previous.items.length !== next.items.length) return null;
  const changed = next.items.flatMap((item, i) => (item === previous.items[i] ? [] : [[previous.items[i]!, item] as const]));
  if (changed.length !== 1) return null;
  const [before, after] = changed[0]!;
  const part = before.id === after.id ? onlyDifference(before, after) : null;
  return part === null ? null : `${after.id}.${part}`;
}

/** The only field in which `a` and `b` differ; null if there are several, or if it is an on/off switch. */
function onlyDifference<T extends object>(a: T, b: T): string | null {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof T & string>;
  const changed = [...keys].filter((k) => a[k] !== b[k]);
  return changed.length === 1 && typeof b[changed[0]!] !== "boolean" ? changed[0]! : null;
}
