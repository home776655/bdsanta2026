/* Pure logic of Beamformer Defender: array pattern, capture/null zones, auto-null target, stars, best. */

export const TWO_PI = Math.PI * 2;

/** Mic array: NARROW uses 8 mics, WIDE (hold) uses 4 mics: broader main lobe, higher side lobes. */
export const MICS_NARROW = 8;
export const MICS_WIDE = 4;
/** Angle (rad) of the first null of the main lobe. */
export const FIRST_NULL_NARROW = 0.62;
export const FIRST_NULL_WIDE = 0.98;
/** A VOX source is captured when the pattern gain at its angle is at least -6 dB. */
export const CAPTURE_GAIN = 0.5;
/** Extra angle (rad) around the capture lobe where the automatic null can lock an EMI. */
export const NULL_MARGIN = 0.26;
/** Max distance (radar units) at which the automatic null can reach an EMI. */
export const NULL_RANGE = 124;
export const NULL_COOLDOWN_SEC = 0.85;
export const NULL_COOLDOWN_WIDE_SEC = 1.3;

export function normAngle(d: number): number {
  let a = d % TWO_PI;
  if (a > Math.PI) a -= TWO_PI;
  if (a < -Math.PI) a += TWO_PI;
  return a;
}

/**
 * Normalised amplitude (0..1) of the pattern at `offset` rad from the beam axis: array factor of an
 * N-mic uniform array (sin(Nu)/(N sin u), first null at `firstNull`) times a cardioid mic element
 * (no back lobe). Main lobe + side lobes.
 */
export function patternGain(offset: number, wide: boolean): number {
  const n = wide ? MICS_WIDE : MICS_NARROW;
  const d0 = wide ? FIRST_NULL_WIDE : FIRST_NULL_NARROW;
  const d = normAngle(offset);
  const u = (d / d0) * (Math.PI / n);
  const s = Math.sin(u);
  const af = Math.abs(s) < 1e-6 ? 1 : Math.abs(Math.sin(n * u) / (n * s));
  const card = 0.5 + 0.5 * Math.cos(d);
  return Math.min(1, af * card);
}

/** Half width (rad) of the capture lobe: first angle where the gain falls under CAPTURE_GAIN. */
export function captureHalfAngle(wide: boolean): number {
  let lo = 0;
  let hi = wide ? FIRST_NULL_WIDE : FIRST_NULL_NARROW;
  for (let i = 0; i < 30; i += 1) {
    const mid = (lo + hi) / 2;
    if (patternGain(mid, wide) >= CAPTURE_GAIN) lo = mid;
    else hi = mid;
  }
  return lo;
}

export function nullHalfAngle(wide: boolean): number {
  return captureHalfAngle(wide) + NULL_MARGIN;
}

export function nullCooldown(wide: boolean): number {
  return wide ? NULL_COOLDOWN_WIDE_SEC : NULL_COOLDOWN_SEC;
}

export function isCaptured(sourceAngle: number, beamAngle: number, wide: boolean): boolean {
  return patternGain(sourceAngle - beamAngle, wide) >= CAPTURE_GAIN;
}

export interface NullCandidate {
  angle: number;
  dist: number;
  /** false for VOX sources (never nulled). */
  isNoise: boolean;
  resolved?: boolean;
}

/** Index of the strongest (closest to the array) EMI inside the null zone, or -1. */
export function pickNullTarget(
  waves: readonly NullCandidate[],
  beamAngle: number,
  wide: boolean,
  range = NULL_RANGE,
): number {
  const half = nullHalfAngle(wide);
  let best = -1;
  let bestDist = Infinity;
  for (let i = 0; i < waves.length; i += 1) {
    const w = waves[i];
    if (!w.isNoise || w.resolved || w.dist > range) continue;
    if (Math.abs(normAngle(w.angle - beamAngle)) > half) continue;
    if (w.dist < bestDist) {
      bestDist = w.dist;
      best = i;
    }
  }
  return best;
}

/** Relative drag: tangential finger motion around the radar centre turns the beam (rad). */
export function dragAngleDelta(
  prevX: number,
  prevY: number,
  curX: number,
  curY: number,
  cx: number,
  cy: number,
  minRadius: number,
): number {
  const ax = prevX - cx;
  const ay = prevY - cy;
  const bx = curX - cx;
  const by = curY - cy;
  const cross = ax * by - ay * bx;
  const dot = ax * bx + ay * by;
  const ang = Math.atan2(cross, dot);
  const r = Math.max(Math.hypot(bx, by), 1e-6);
  // near the centre a small move would spin the beam wildly: scale the turn down
  return ang * Math.min(1, r / Math.max(1, minRadius));
}

/** Exponential smoothing of the beam angle toward the target (shortest way). */
export function smoothAngle(current: number, target: number, rate: number, dt: number): number {
  const k = 1 - Math.exp(-rate * dt);
  return current + normAngle(target - current) * k;
}

/** Stars from hits taken in the level: 0 hits = 3, 1-2 = 2, else 1. */
export function starsFromHits(hits: number): 1 | 2 | 3 {
  if (hits <= 0) return 3;
  if (hits <= 2) return 2;
  return 1;
}

export interface BestScore {
  score: number;
  stars: number;
}

export function mergeBestScore(
  prev: BestScore | undefined,
  score: number,
  stars: number,
): { record: BestScore; newBest: boolean } {
  if (!prev || score > prev.score) {
    return { record: { score, stars: Math.max(stars, prev?.stars ?? 0) }, newBest: true };
  }
  return { record: { score: prev.score, stars: Math.max(stars, prev.stars) }, newBest: false };
}

/* ---------- Level pacing (duration of a level for a good player) ---------- */

/** Radar radius in game units and the distance at which a source reaches the array. */
export const MAX_DIST = 158;
export const ARRAY_ARRIVE = 31;
export const BOSS_HP = 34;
/** Boss approach speed (units/s) and push-back after a hit (units). */
export const BOSS_SPEED = 8.5;
export const BOSS_PUSH = 26;
export const ENGINE_INTERVAL_SEC = 2.6;
export const PAIR_CHANCE = 0.6;
export const FIRST_SPAWN_SEC = 0.65;

export interface LevelPacing {
  targetResolved: number;
  spawnIntervalSec: number;
  baseSpeed: number;
  oppositePairs: boolean;
  carCabinNoise: boolean;
  isBoss: boolean;
}

export const LEVEL_PACING: readonly LevelPacing[] = [
  { targetResolved: 40, spawnIntervalSec: 1.6, baseSpeed: 34, oppositePairs: false, carCabinNoise: false, isBoss: false },
  { targetResolved: 68, spawnIntervalSec: 1.85, baseSpeed: 36, oppositePairs: true, carCabinNoise: false, isBoss: false },
  { targetResolved: 60, spawnIntervalSec: 1.45, baseSpeed: 34, oppositePairs: false, carCabinNoise: false, isBoss: false },
  { targetResolved: 108, spawnIntervalSec: 1.4, baseSpeed: 40, oppositePairs: false, carCabinNoise: true, isBoss: false },
  { targetResolved: 1, spawnIntervalSec: 2.2, baseSpeed: 38, oppositePairs: false, carCabinNoise: false, isBoss: true },
];

/**
 * Expected duration (s) of a level for a good player who resolves every source: first spawn, travel of the
 * first source, then the resolve rate (spawns, pairs, engine hum). Boss: one hit per max(null cooldown,
 * time the boss needs to come back in null range after the push-back).
 */
export function estimateLevelSeconds(p: LevelPacing): number {
  if (p.isBoss) {
    const approach = Math.max(0, (MAX_DIST - 8 - NULL_RANGE) / BOSS_SPEED);
    const cycle = Math.max(NULL_COOLDOWN_SEC, (BOSS_PUSH + 0) / BOSS_SPEED);
    return 1.4 + approach + BOSS_HP * cycle;
  }
  const travel = (MAX_DIST - ARRAY_ARRIVE) / (p.baseSpeed + 6);
  const perSpawn = 1 + (p.oppositePairs ? PAIR_CHANCE : 0);
  const rate = perSpawn / p.spawnIntervalSec + (p.carCabinNoise ? 1 / ENGINE_INTERVAL_SEC : 0);
  return FIRST_SPAWN_SEC + travel + (p.targetResolved - 1) / rate;
}
