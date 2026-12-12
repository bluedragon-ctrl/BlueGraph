/** How fast things move: viewing choices of this browser, set in the settings menu. */
export type Speed = "slow" | "medium" | "fast";

/** How long "Watch it being drawn" takes (ms); 0 = as fast as the pencil paints. */
export const DRAW_MS: Record<Speed, number> = { slow: 12_000, medium: 6_000, fast: 0 };

/** Time for a playing parameter to sweep from one end of its slider to the other (ms). */
export const SWEEP_MS: Record<Speed, number> = { slow: 8_000, medium: 4_000, fast: 2_000 };
