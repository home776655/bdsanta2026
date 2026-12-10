/* Pure logic of Oscilloscope Flappy: physics, stages, gap generator with guaranteed reachability, stars, best. */

export const GRAVITY = 700; // px/s^2
export const PULSE_IMPULSE = -250; // px/s, vy set on each tap
export const GLIDE_GRAVITY_K = 0.46;
export const GLIDE_FALL_CAP = 80; // px/s while gliding
export const FALL_CAP = 360; // px/s
export const GLIDE_HOLD_SEC = 0.18; // press longer than this = glide (DAMP)
export const PLAYER_R = 8;
export const HIT_MARGIN = 2.5;
export const GATE_W = 32;
export const GATES_PER_STAGE = 33; // stage 1 (see StageDef.gates)
/** x of the first gate from the start (px), used by the duration estimate. */
export const FIRST_GATE_X = 330;
export const GATE_POINTS = 10;
export const COIN_POINTS = 5;

export interface StageDef {
  stage: number;
  gainDb: string;
  speed: number; // px/s
  gap: number; // px
  spacing: number; // px between gate starts
  gates: number; // gates to pass to clear the stage
}

export const STAGES: readonly StageDef[] = [
  { stage: 1, gainDb: '+6dB', speed: 100, gap: 150, spacing: 200, gates: 33 },
  { stage: 2, gainDb: '+12dB', speed: 108, gap: 142, spacing: 205, gates: 42 },
  { stage: 3, gainDb: '+18dB', speed: 116, gap: 134, spacing: 210, gates: 51 },
  { stage: 4, gainDb: '+24dB', speed: 124, gap: 126, spacing: 215, gates: 60 },
  { stage: 5, gainDb: 'MASTER', speed: 132, gap: 118, spacing: 220, gates: 70 },
];

/** Seconds a flawless run of the stage lasts (start to the last gate cleared). */
export function stageDurationSec(st: StageDef): number {
  return (FIRST_GATE_X + (st.gates - 1) * st.spacing + GATE_W + PLAYER_R) / st.speed;
}

export function stageDef(index: number): StageDef {
  return STAGES[Math.max(0, Math.min(STAGES.length - 1, index))];
}

export interface PlayerState {
  y: number;
  vy: number;
}

/** One integration step. `glide` = DAMP held. Returns a new state. */
export function stepPlayer(p: PlayerState, dt: number, glide: boolean): PlayerState {
  let vy = p.vy + (glide ? GRAVITY * GLIDE_GRAVITY_K : GRAVITY) * dt;
  if (glide && vy > 0) vy = Math.min(vy * Math.exp(-7.5 * dt), GLIDE_FALL_CAP);
  else vy = Math.min(vy, FALL_CAP);
  return { y: p.y + vy * dt, vy };
}

export function pulse(p: PlayerState): PlayerState {
  return { y: p.y, vy: PULSE_IMPULSE };
}

/** Seconds the player has between leaving one gate and entering the next. */
export function gateTravelSec(spacing: number, speed: number): number {
  return Math.max(0.2, (spacing - GATE_W) / speed);
}

/**
 * Max |delta| between the centres of two consecutive gaps that is always reachable:
 * a conservative 40% of the ideal one-pulse climb rate, plus a share of the gap height.
 */
export function maxGapDelta(spacing: number, speed: number, gapH: number): number {
  const t = gateTravelSec(spacing, speed);
  return 0.4 * Math.abs(PULSE_IMPULSE) * t + 0.2 * gapH;
}

export interface FieldBounds {
  top: number; // first usable y (below the top rail)
  bottom: number; // last usable y
}

export function gapCenterRange(b: FieldBounds, gapH: number): [number, number] {
  const margin = 10 + gapH / 2;
  return [b.top + margin, b.bottom - margin];
}

/** Next gap centre: random but within maxGapDelta of the previous one and inside the field. */
export function nextGapCenter(
  prevY: number,
  rand: () => number,
  b: FieldBounds,
  stage: StageDef,
): number {
  const [lo, hi] = gapCenterRange(b, stage.gap);
  const d = maxGapDelta(stage.spacing, stage.speed, stage.gap);
  const a = Math.max(lo, prevY - d);
  const z = Math.min(hi, prevY + d);
  if (z <= a) return Math.max(lo, Math.min(hi, prevY));
  return a + rand() * (z - a);
}

/** 3 stars if >= 7 coins of 8, 2 if >= 4, else 1. */
export function starsFromCoins(coins: number, gates = GATES_PER_STAGE): 1 | 2 | 3 {
  const f = coins / Math.max(1, gates);
  if (f >= 0.85) return 3;
  if (f >= 0.5) return 2;
  return 1;
}

export interface BestRecord {
  score: number;
  stars: Record<string, number>;
}

export function mergeBest(
  prev: BestRecord | undefined,
  score: number,
  stage: number,
  stars: number,
): { record: BestRecord; newBest: boolean } {
  const base: BestRecord = prev ?? { score: 0, stars: {} };
  const key = String(stage);
  const newBest = score > base.score;
  return {
    record: {
      score: Math.max(base.score, score),
      stars: { ...base.stars, [key]: Math.max(base.stars[key] ?? 0, stars) },
    },
    newBest,
  };
}
