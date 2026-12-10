/*
 * Smorza Usei: pure world logic (no three.js, no DOM, no Math.random): level length, obstacle wave planning
 * (jump-over / slide-under / lane-change, always fair) and the schedule of the background districts.
 */
import { SMORZA_LEVELS } from '../../data/smorzaData';
import type { SmorzaLevelConfig } from '../../data/smorzaData';
import type { LaneIdx, Rng } from './powerups';

/* ---------------- level length ---------------- */

/** Level thresholds of smorzaData are in "old" metres; the game stretches them so level 1 lasts ~85 s. */
export const LEVEL_LENGTH_SCALE = 2.5;
/** Distance gained per world unit travelled (the game loop adds speed * dt * this). */
export const DISTANCE_PER_UNIT = 0.72;

export const SCALED_LEVELS: readonly SmorzaLevelConfig[] = SMORZA_LEVELS.map((l) => ({
  ...l,
  startDistance: l.startDistance * LEVEL_LENGTH_SCALE,
  nextDistance: l.nextDistance === null ? null : l.nextDistance * LEVEL_LENGTH_SCALE,
}));

export function levelAt(distance: number): SmorzaLevelConfig {
  for (let i = SCALED_LEVELS.length - 1; i >= 0; i -= 1) {
    if (distance >= SCALED_LEVELS[i].startDistance) return SCALED_LEVELS[i];
  }
  return SCALED_LEVELS[0];
}

/** 0..1 progress inside a level (the last level ramps over 2500 * scale metres). */
export function levelProgressAt(distance: number): number {
  const l = levelAt(distance);
  const span = l.nextDistance === null ? 2500 * LEVEL_LENGTH_SCALE : l.nextDistance - l.startDistance;
  return Math.max(0, Math.min(1, (distance - l.startDistance) / span));
}

/** Rough duration of a level for a normal player (average of base and max speed). */
export function estimateLevelSeconds(level: number): number {
  const l = SCALED_LEVELS.find((x) => x.level === level);
  if (!l || l.nextDistance === null) return Infinity;
  const avgSpeed = (l.baseSpeed + l.maxSpeed) / 2;
  return (l.nextDistance - l.startDistance) / (avgSpeed * DISTANCE_PER_UNIT);
}

/* ---------------- obstacle waves ---------------- */

/** low = jump over, high = slide UNDER an overhead bar, tall = change lane. */
export type ObstacleCat = 'low' | 'high' | 'tall';

export interface WaveSlot {
  lane: LaneIdx;
  cat: ObstacleCat;
}

export interface WavePlan {
  slots: WaveSlot[];
  openLane: LaneIdx;
  /** Multiplier for the time to the next wave (more room after a slide-under). */
  gapMul: number;
}

export interface WaveHistory {
  waves: number;
  underStreak: number;
  lastOpen: LaneIdx | null;
  lastHadTall: boolean;
}

/** The first waves are jump-only, to let the player learn the lanes. */
export const UNDER_FIRST_WAVE = 3;
export const UNDER_MAX_STREAK = 2;

export function createWaveHistory(): WaveHistory {
  return { waves: 0, underStreak: 0, lastOpen: null, lastHadTall: false };
}

export function categoryWeights(level: number, hist: WaveHistory): Record<ObstacleCat, number> {
  const underOk = hist.waves >= UNDER_FIRST_WAVE && hist.underStreak < UNDER_MAX_STREAK;
  return {
    low: 1,
    high: underOk ? (level <= 1 ? 0.5 : 0.7) : 0,
    tall: level >= 2 ? (level === 2 ? 0.4 : 0.55) : 0,
  };
}

function pickCat(w: Record<ObstacleCat, number>, rng: Rng): ObstacleCat {
  const total = w.low + w.high + w.tall;
  let r = rng() * total;
  for (const c of ['low', 'high', 'tall'] as ObstacleCat[]) {
    r -= w[c];
    if (r <= 0) return c;
  }
  return 'low';
}

const LANES: readonly LaneIdx[] = [-1, 0, 1];

/** Plan the next wave (1 or 2 obstacles, always one lane without a wall) and update the history. */
export function planWave(rng: Rng, level: number, doubleChance: number, hist: WaveHistory): WavePlan {
  // the open lane must be reachable (<= 1 lane) from the previous open lane when that wave had a wall
  const reachable = LANES.filter(
    (l) => !(hist.lastHadTall && hist.lastOpen !== null) || Math.abs(l - hist.lastOpen!) <= 1,
  );
  const openLane = reachable[Math.min(reachable.length - 1, Math.floor(rng() * reachable.length))];
  const rest = LANES.filter((l) => l !== openLane);
  if (rng() < 0.5) rest.reverse();
  const count = rng() < doubleChance ? 2 : 1;
  const w = categoryWeights(level, hist);
  const slots: WaveSlot[] = [];
  for (let i = 0; i < count; i += 1) {
    slots.push({ lane: rest[i], cat: pickCat(w, rng) });
  }
  const hasHigh = slots.some((s) => s.cat === 'high');
  hist.waves += 1;
  hist.underStreak = hasHigh ? hist.underStreak + 1 : 0;
  hist.lastOpen = openLane;
  hist.lastHadTall = slots.some((s) => s.cat === 'tall');
  return { slots, openLane, gapMul: hasHigh ? 1.18 : 1 };
}

/** A wave is fair when it never walls all lanes and the open lane has no obstacle at all. */
export function isWaveFair(plan: WavePlan): boolean {
  if (plan.slots.length === 0 || plan.slots.length > 2) return false;
  if (plan.slots.some((s) => s.lane === plan.openLane)) return false;
  const lanes = new Set(plan.slots.map((s) => s.lane));
  return lanes.size === plan.slots.length;
}

/** Short sign words: big letters, readable at 360 px. Max 8 characters. */
export const SIGN_WORDS: Record<string, string> = {
  five_min: '5 MIN!',
  deadline_ieri: 'IERI!',
  hype_ai: 'HYPE AI',
  slide_infinite: 'SLIDE',
  cambiamo_tutto: 'CAMBIO',
  zero_req: 'ZERO REQ',
  big_bang: 'BIG BANG',
};

export const SIGN_CUES: Record<ObstacleCat, string> = {
  low: 'SALTA',
  high: 'SCIVOLA',
  tall: 'SPOSTATI',
};

/* ---------------- background districts ---------------- */

export const DISTRICT_IDS = ['office', 'servers', 'studio', 'harbour', 'lab'] as const;
export type DistrictId = (typeof DISTRICT_IDS)[number];
/** Metres per district (~35 s) and length of the cross-fade at its end (~4 s). */
export const DISTRICT_LEN_M = 650;
export const DISTRICT_FADE_M = 80;

export interface DistrictBlend {
  a: number;
  b: number;
  /** 0 = only `a`, 1 = only `b`. */
  t: number;
}

export function districtAt(distance: number, len = DISTRICT_LEN_M, fade = DISTRICT_FADE_M): DistrictBlend {
  const d = Math.max(0, distance);
  const idx = Math.floor(d / len);
  const pos = d - idx * len;
  const n = DISTRICT_IDS.length;
  const a = idx % n;
  if (pos <= len - fade) return { a, b: a, t: 0 };
  const x = (pos - (len - fade)) / fade;
  return { a, b: (a + 1) % n, t: x * x * (3 - 2 * x) };
}
