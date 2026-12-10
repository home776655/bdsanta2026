/* Pure logic of Phase Lock: thresholds, auto-lock timer, stars, hot/cold. */

export const LOCK_THRESHOLDS_PCT: readonly number[] = [90, 92, 93, 94, 95];
export const LOCK_HOLD_SEC = 1.0;
/** Rounds (targets to lock in a row) per level: levels must last, not end after a single lock. */
export const ROUNDS_PER_LEVEL: readonly number[] = [6, 7, 7, 8, 8];
/** Seconds a good player needs to acquire one target (find it, fine tune), per level. */
export const GOOD_ACQUIRE_SEC: readonly number[] = [8, 10, 12, 11, 12];
/** Seconds of lock animation between rounds (wall time, the simulation clock is frozen). */
export const ROUND_ANIM_SEC = 1.3;

export function roundsForLevel(level: number): number {
  return ROUNDS_PER_LEVEL[Math.max(0, Math.min(ROUNDS_PER_LEVEL.length - 1, level - 1))];
}

/** Play time (simulation clock, what the star timer counts) of a good player for a whole level. */
export function goodPlayerPlaySec(level: number): number {
  const i = Math.max(0, Math.min(GOOD_ACQUIRE_SEC.length - 1, level - 1));
  return roundsForLevel(level) * (GOOD_ACQUIRE_SEC[i] + LOCK_HOLD_SEC);
}

/** Wall time of a level for a good player, animations included (what the user feels). */
export function goodPlayerWallSec(level: number): number {
  return goodPlayerPlaySec(level) + roundsForLevel(level) * ROUND_ANIM_SEC;
}

/** Seconds to finish a level (all rounds): [3 stars if <=, 2 stars if <=]. Else 1 star. */
export const STAR_TIMES_SEC: readonly (readonly [number, number])[] = ROUNDS_PER_LEVEL.map((_, i) => {
  const play = goodPlayerPlaySec(i + 1);
  return [Math.round((play * 1.15) / 5) * 5, Math.round((play * 1.9) / 5) * 5] as const;
});

export function thresholdForLevel(level: number): number {
  const i = Math.max(0, Math.min(LOCK_THRESHOLDS_PCT.length - 1, level - 1));
  return LOCK_THRESHOLDS_PCT[i];
}

export function starsFromTime(level: number, seconds: number): 1 | 2 | 3 {
  const i = Math.max(0, Math.min(STAR_TIMES_SEC.length - 1, level - 1));
  const [t3, t2] = STAR_TIMES_SEC[i];
  if (seconds <= t3) return 3;
  if (seconds <= t2) return 2;
  return 1;
}

export interface LockTimerState {
  progress: number; // 0..1
  locked: boolean;
}

/** Fills in LOCK_HOLD_SEC while similarity >= threshold; falls back smoothly (2x faster) when below. */
export function stepLockTimer(
  state: LockTimerState,
  similarityPct: number,
  thresholdPct: number,
  dtSec: number,
  holdSec = LOCK_HOLD_SEC,
): LockTimerState {
  if (state.locked) return state;
  if (similarityPct >= thresholdPct) {
    const progress = Math.min(1, state.progress + dtSec / holdSec);
    return { progress, locked: progress >= 1 };
  }
  return { progress: Math.max(0, state.progress - (2 * dtSec) / holdSec), locked: false };
}

/** 1 = on target, 0 = far. `far` is the error at which the indicator reaches 0. */
export function closeness(absErr: number, far: number): number {
  return Math.max(0, Math.min(1, 1 - absErr / far));
}

/** Red (far) to green (near). */
export function heatColor(c: number): string {
  return `hsl(${Math.round(c * 130)}, 85%, 50%)`;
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
