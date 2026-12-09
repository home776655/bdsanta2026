/* Shared pure helpers for arcade levels: hold-to-confirm timer, stars by time, best time. */

export interface HoldTimerState {
  progress: number; // 0..1
  done: boolean;
}

/** Fills in `holdSec` while `active`; falls back 2x faster when not active. Once done it stays done. */
export function stepHoldTimer(
  state: HoldTimerState,
  active: boolean,
  dtSec: number,
  holdSec: number,
): HoldTimerState {
  if (state.done) return state;
  if (active) {
    const progress = Math.min(1, state.progress + dtSec / holdSec);
    return { progress, done: progress >= 1 };
  }
  return { progress: Math.max(0, state.progress - (2 * dtSec) / holdSec), done: false };
}

/** table[level-1] = [3 stars if <=, 2 stars if <=]. Else 1 star. */
export function starsFromTable(
  table: readonly (readonly [number, number])[],
  level: number,
  seconds: number,
): 1 | 2 | 3 {
  const i = Math.max(0, Math.min(table.length - 1, level - 1));
  const [t3, t2] = table[i];
  if (seconds <= t3) return 3;
  if (seconds <= t2) return 2;
  return 1;
}

export interface BestRecord {
  time: number;
  stars: number;
}

export function mergeBest(
  prev: BestRecord | undefined,
  time: number,
  stars: number,
): { record: BestRecord; newBest: boolean } {
  if (!prev || time < prev.time) {
    return { record: { time, stars: Math.max(stars, prev?.stars ?? 0) }, newBest: true };
  }
  return { record: { time: prev.time, stars: Math.max(stars, prev.stars) }, newBest: false };
}
