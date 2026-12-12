/**
 * Playing a parameter: its value sweeps from one end of the slider to the
 * other and back, as a student would drag the slider to and fro.
 */

import { SWEEP_MS } from "./speeds.js";

export interface SweepState {
  value: number;
  /** +1 going up, -1 going down. */
  direction: 1 | -1;
}

/**
 * The state after `dt` ms: the value moves a share `dt / sweepMs` of the
 * range and turns round at the ends (also within one step). `sweepMs` is the
 * time from one end of the slider to the other.
 */
export function advanceParameter(state: SweepState, min: number, max: number, dt: number, sweepMs = SWEEP_MS.medium): SweepState {
  const range = max - min;
  if (!(range > 0) || !(dt > 0)) return state;
  let value = Math.min(max, Math.max(min, state.value));
  let direction = state.direction;
  let left = (dt / sweepMs) * range;
  // A few turns at most: the caller caps long pauses, but this never loops forever.
  for (let guard = 0; left > 0 && guard < 8; guard++) {
    const room = direction === 1 ? max - value : value - min;
    const move = Math.min(room, left);
    value += direction * move;
    left -= move;
    if (left > 0) direction = direction === 1 ? -1 : 1;
  }
  return { value: Math.min(max, Math.max(min, value)), direction };
}
