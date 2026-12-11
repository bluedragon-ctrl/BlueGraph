/**
 * Calls back once things have been quiet for a while: no changes (`poke`) for
 * `delay` milliseconds and nothing held down (`hold`). The graph uses it to
 * start the pencil picture only after the user stops dragging, zooming or
 * typing.
 */
export interface Timers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export class IdleTimer {
  #handle: unknown = null;
  #held = false;
  #armed = false;

  constructor(
    private readonly delay: number,
    private readonly callback: () => void,
    private readonly timers: Timers = { setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (h) => clearTimeout(h as number) },
  ) {}

  /** Something changed: wait `delay` again before calling back. */
  poke(): void {
    this.#armed = true;
    this.#restart();
  }

  /** While held (a finger or button is down), never call back; releasing waits `delay` again. */
  hold(held: boolean): void {
    if (held === this.#held) return;
    this.#held = held;
    this.#restart();
  }

  /** Forgets a pending call. */
  cancel(): void {
    this.#armed = false;
    this.#clear();
  }

  #restart(): void {
    this.#clear();
    if (!this.#armed || this.#held) return;
    this.#handle = this.timers.setTimeout(() => {
      this.#handle = null;
      this.#armed = false;
      this.callback();
    }, this.delay);
  }

  #clear(): void {
    if (this.#handle !== null) this.timers.clearTimeout(this.#handle);
    this.#handle = null;
  }
}
