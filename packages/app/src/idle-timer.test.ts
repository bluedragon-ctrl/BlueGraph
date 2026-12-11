import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IdleTimer } from "./idle-timer.js";

describe("IdleTimer", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("calls back once things are quiet", () => {
    const callback = vi.fn();
    const timer = new IdleTimer(250, callback);
    timer.poke();
    vi.advanceTimersByTime(200);
    timer.poke();
    vi.advanceTimersByTime(200);
    expect(callback).not.toHaveBeenCalled();
    vi.advanceTimersByTime(50);
    expect(callback).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("waits while held, then waits the delay again", () => {
    const callback = vi.fn();
    const timer = new IdleTimer(250, callback);
    timer.poke();
    timer.hold(true);
    vi.advanceTimersByTime(5000);
    expect(callback).not.toHaveBeenCalled();
    timer.hold(false);
    vi.advanceTimersByTime(249);
    expect(callback).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("does nothing on release without a change, or after cancel", () => {
    const callback = vi.fn();
    const timer = new IdleTimer(100, callback);
    timer.hold(true);
    timer.hold(false);
    vi.advanceTimersByTime(500);
    timer.poke();
    timer.cancel();
    vi.advanceTimersByTime(500);
    expect(callback).not.toHaveBeenCalled();
  });
});
