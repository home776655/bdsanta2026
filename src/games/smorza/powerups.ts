/*
 * Smorza Usei: pure power-up, streak and boss logic (no three.js, no DOM, no Math.random).
 * Every function takes an `rng` (0..1) where it needs randomness, so it is testable.
 */

export type Rng = () => number;
export type LaneIdx = -1 | 0 | 1;

/** Timed effects. `drop` is not a pickup: it is the reward after a boss wave. */
export type PowerKind = 'bypass' | 'shield' | 'magnet' | 'lowpass' | 'gain' | 'drop';
export type PickupKind = Exclude<PowerKind, 'drop'>;

export interface PowerDef {
  kind: PowerKind;
  /** HUD chip label (max 4 chars). */
  chip: string;
  /** Toast on pickup (2-3 words). */
  toast: string;
  /** Short joke under the toast. */
  sub: string;
  color: string;
  hex: number;
  duration: number;
  /** Spawn weight among pickups (0 = never spawned as pickup). */
  weight: number;
}

export const POWER_DEFS: Record<PowerKind, PowerDef> = {
  bypass: {
    kind: 'bypass', chip: 'CEO', toast: 'CEO BYPASS', sub: 'Antonio dà luce verde',
    color: '#F6E29C', hex: 0xf6e29c, duration: 6, weight: 0,
  },
  shield: {
    kind: 'shield', chip: 'PoC', toast: 'PoC SHIELD', sub: 'prima si prova, poi si crolla',
    color: '#38E8FF', hex: 0x38e8ff, duration: 12, weight: 30,
  },
  magnet: {
    kind: 'magnet', chip: 'FIFO', toast: 'FIFO MAGNET', sub: 'i PoC fanno la coda da te',
    color: '#34F5A0', hex: 0x34f5a0, duration: 8, weight: 28,
  },
  lowpass: {
    kind: 'lowpass', chip: 'LPF', toast: 'LOW-PASS', sub: 'taglia il caos ad alta frequenza',
    color: '#B37BFF', hex: 0xb37bff, duration: 6, weight: 22,
  },
  gain: {
    kind: 'gain', chip: '+6dB', toast: '+6 dB GAIN', sub: 'punti ×2 (ampiezza ×2)',
    color: '#FF9F43', hex: 0xff9f43, duration: 8, weight: 20,
  },
  drop: {
    kind: 'drop', chip: 'DROP', toast: 'THE DROP!', sub: 'Antonio approva ×3',
    color: '#FFD84A', hex: 0xffd84a, duration: 9, weight: 0,
  },
};

export const POWER_ORDER: readonly PowerKind[] = ['bypass', 'drop', 'shield', 'magnet', 'lowpass', 'gain'];

export const LOWPASS_SPEED_FACTOR = 0.7;
export const GAIN_MULT = 2;
export const DROP_MULT = 3;
export const MAGNET_RANGE_Z = 20;
export const POWER_SPAWN_MIN_M = 170;
export const POWER_SPAWN_MAX_M = 290;

export type PowerState = Record<PowerKind, number>;

export function createPowerState(): PowerState {
  return { bypass: 0, shield: 0, magnet: 0, lowpass: 0, gain: 0, drop: 0 };
}

export function resetPowerState(s: PowerState): void {
  for (const k of POWER_ORDER) s[k] = 0;
}

export function isActive(s: PowerState, k: PowerKind): boolean {
  return s[k] > 0;
}

/** Start or refresh a power-up (refresh sets the timer back to the full duration). */
export function activatePower(s: PowerState, k: PowerKind): void {
  s[k] = POWER_DEFS[k].duration;
}

/** Advance the timers; returns the kinds that just expired. */
export function tickPowers(s: PowerState, dt: number): PowerKind[] {
  const expired: PowerKind[] = [];
  for (const k of POWER_ORDER) {
    if (s[k] > 0) {
      s[k] = Math.max(0, s[k] - dt);
      if (s[k] === 0) expired.push(k);
    }
  }
  return expired;
}

export function activeList(s: PowerState): Array<{ kind: PowerKind; left: number; total: number }> {
  return POWER_ORDER.filter((k) => s[k] > 0).map((k) => ({ kind: k, left: s[k], total: POWER_DEFS[k].duration }));
}

/** World speed factor (LOW-PASS slows the world). */
export function worldSpeedFactor(s: PowerState): number {
  return s.lowpass > 0 ? LOWPASS_SPEED_FACTOR : 1;
}

/* ---------------- streak ---------------- */

export interface StreakTier {
  tier: number;
  mult: number;
  name: string;
}

const STREAK_TIERS: readonly StreakTier[] = [
  { tier: 0, mult: 1, name: '' },
  { tier: 1, mult: 1.5, name: 'GROOVE' },
  { tier: 2, mult: 2, name: 'FLOW' },
  { tier: 3, mult: 2.5, name: 'RESONANCE' },
  { tier: 4, mult: 3, name: 'FULL SCALE' },
];

/** Every 4 pickups in a row raise the tier (max x3). */
export function streakTier(combo: number): StreakTier {
  const t = Math.max(0, Math.min(STREAK_TIERS.length - 1, Math.floor(Math.max(0, combo) / 4)));
  return STREAK_TIERS[t];
}

export function streakMultiplier(combo: number): number {
  return streakTier(combo).mult;
}

/** Total score multiplier = streak x GAIN x DROP. */
export function totalMultiplier(s: PowerState, combo: number): number {
  return streakMultiplier(combo) * (s.gain > 0 ? GAIN_MULT : 1) * (s.drop > 0 ? DROP_MULT : 1);
}

/* ---------------- hit resolution ---------------- */

export type HitResult = 'smash' | 'shield' | 'dead';

/** What a collision does: BYPASS smashes, SHIELD absorbs once (consumed), otherwise death. */
export function resolveHit(s: PowerState): HitResult {
  if (s.bypass > 0) return 'smash';
  if (s.shield > 0) {
    s.shield = 0;
    return 'shield';
  }
  return 'dead';
}

/* ---------------- pickup spawning ---------------- */

export function nextPowerDistance(distance: number, rng: Rng): number {
  return distance + POWER_SPAWN_MIN_M + rng() * (POWER_SPAWN_MAX_M - POWER_SPAWN_MIN_M);
}

/** Weighted pick among pickups that are not already active; null when all are active. */
export function rollPickup(s: PowerState, rng: Rng): PickupKind | null {
  const pool = (POWER_ORDER.filter((k) => POWER_DEFS[k].weight > 0 && s[k] <= 0)) as PickupKind[];
  if (pool.length === 0) return null;
  const total = pool.reduce((a, k) => a + POWER_DEFS[k].weight, 0);
  let r = rng() * total;
  for (const k of pool) {
    r -= POWER_DEFS[k].weight;
    if (r <= 0) return k;
  }
  return pool[pool.length - 1];
}

/* ---------------- magnet ---------------- */

/** Pull a collectible toward the bird (x,y) when it is within range in z. Returns the new x,y. */
export function magnetPull(
  cx: number, cy: number, cz: number, bx: number, by: number, dt: number,
): { x: number; y: number } {
  if (cz < -MAGNET_RANGE_Z || cz > 1.5) return { x: cx, y: cy };
  const k = 1 - Math.exp(-7 * dt);
  return { x: cx + (bx - cx) * k, y: cy + (by - cy) * k };
}

/* ---------------- boss wave + THE DROP ---------------- */

export const BOSS_FIRST_M = 450;
export const BOSS_INTERVAL_M = 900;
export const BOSS_ROW_SPACING = 17;

export interface BossRow {
  openLane: LaneIdx;
  /** z offset behind the first row (positive = further away). */
  zOffset: number;
}

export interface BossState {
  nextAt: number;
  count: number;
  active: boolean;
  rowsTotal: number;
  rowsCleared: number;
}

export function createBossState(): BossState {
  return { nextAt: BOSS_FIRST_M, count: 0, active: false, rowsTotal: 0, rowsCleared: 0 };
}

export function shouldStartBoss(b: BossState, distance: number, powerBusy = false): boolean {
  return !b.active && distance >= b.nextAt && !powerBusy;
}

/** A boss wave is fair when the open lane never moves by more than one lane between rows. */
export function isBossPatternFair(rows: readonly BossRow[]): boolean {
  for (let i = 1; i < rows.length; i += 1) {
    if (Math.abs(rows[i].openLane - rows[i - 1].openLane) > 1) return false;
  }
  return rows.length > 0;
}

/** Rows grow with each boss (3..6). Starts the boss and returns its rows. */
export function startBoss(b: BossState, rng: Rng): BossRow[] {
  const total = Math.min(6, 3 + b.count);
  const rows: BossRow[] = [];
  let lane = (Math.floor(rng() * 3) - 1) as LaneIdx;
  for (let i = 0; i < total; i += 1) {
    if (i > 0) {
      const step = Math.floor(rng() * 3) - 1; // -1, 0, +1
      lane = Math.max(-1, Math.min(1, lane + step)) as LaneIdx;
    }
    rows.push({ openLane: lane, zOffset: i * BOSS_ROW_SPACING });
  }
  b.active = true;
  b.rowsTotal = total;
  b.rowsCleared = 0;
  b.count += 1;
  return rows;
}

/** A row went past the bird. Returns true when the last row is cleared (time for THE DROP). */
export function onBossRowCleared(b: BossState): boolean {
  if (!b.active) return false;
  b.rowsCleared += 1;
  if (b.rowsCleared >= b.rowsTotal) {
    b.active = false;
    b.nextAt += BOSS_INTERVAL_M;
    return true;
  }
  return false;
}

/** Called when a boss wave ends for any other reason (new run): schedule from scratch. */
export function resetBoss(b: BossState): void {
  b.nextAt = BOSS_FIRST_M;
  b.count = 0;
  b.active = false;
  b.rowsTotal = 0;
  b.rowsCleared = 0;
}
