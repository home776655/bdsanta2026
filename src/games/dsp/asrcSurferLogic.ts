/*
 * Pure logic of ASRC Buffer Surfer (no DOM, no three).
 *
 * Model: the wave face is the FIFO buffer. Position on the face f in 0..1:
 *   0 = the flats (underrun, the wave dies under you), 1 = the lip (overrun, the wave closes out),
 *   0.5 = the green pocket (half-full buffer).
 * v = surfer speed, w = wave speed (the rate ratio is v / w). A mismatch pushes the fill level:
 * slower than the wave -> the buffer fills (you drift to the lip), faster -> it drains (to the flats).
 */
import { stepLockTimer } from './phaseLockLogic';
import type { BestRecord, LockTimerState } from './phaseLockLogic';

export { mergeBest } from './phaseLockLogic';
export type { BestRecord, LockTimerState };

export interface LevelDef {
  title: string;
  rate: string; // shown in the UI
  tag: string;
  waveSpeed: number; // w0
  drift: number; // relative amplitude of the slow clock drift of w
  jitter: number; // 0..1 choppiness + fill noise
  height: number; // wave height (world units)
  target: number; // SYNC points needed (an orb is 2 while the ratio is locked)
  lockTol: number; // |v/w - 1| band for RATIO LOCKED
  spikeRate: number; // probability that a gap holds a jitter spike
  stars: readonly [number, number]; // seconds for 3 / 2 stars
  powerRate: number; // probability that a spawn slot also holds a power-up
}

export const LEVELS: readonly LevelDef[] = [
  { title: 'Onda calma', rate: '44,1 → 48 kHz', tag: 'calma', waveSpeed: 1.0, drift: 0, jitter: 0, height: 4.2, target: 112, lockTol: 0.15, spikeRate: 0.18, stars: [56, 85], powerRate: 0.07 },
  { title: 'Onda veloce', rate: '96 kHz', tag: 'veloce', waveSpeed: 1.25, drift: 0, jitter: 0.1, height: 4.8, target: 180, lockTol: 0.13, spikeRate: 0.25, stars: [68, 100], powerRate: 0.07 },
  { title: 'Clock drift', rate: '48 kHz ±ppm', tag: 'drift', waveSpeed: 1.1, drift: 0.2, jitter: 0.15, height: 5, target: 160, lockTol: 0.12, spikeRate: 0.3, stars: [78, 115], powerRate: 0.08 },
  { title: 'Mare mosso', rate: '48 kHz + jitter', tag: 'jitter', waveSpeed: 1.15, drift: 0.08, jitter: 1, height: 5.2, target: 216, lockTol: 0.11, spikeRate: 0.4, stars: [88, 130], powerRate: 0.09 },
  { title: 'Onda gigante', rate: '192 kHz', tag: 'gigante', waveSpeed: 1.45, drift: 0.12, jitter: 0.5, height: 7, target: 290, lockTol: 0.1, spikeRate: 0.45, stars: [102, 150], powerRate: 0.1 },
];

export const LOCK_HOLD_SEC = 2;
export const LOCK_EXIT_MULT = 1.8;
export const V_MIN = 0.45;
export const V_MAX = 1.9;
export const V_TAU = 1.5; // s, first-order lag of the speed
export const SPEED_UNIT = 12; // world units per second at v = 1
export const SPAWN_AHEAD = 78;
export const SPAWN_GAP = 9;
export const POCKET: readonly [number, number] = [0.4, 0.6];
export const EDGE = 0.09; // f below / above: danger zone
export const EDGE_GRACE = 0.65; // s in the danger zone before the wipeout
export const WIPEOUT_PENALTY = 3; // s
export const DRIFT_GAIN = 0.32;
export const POCKET_CALM = 0.55;
export const ORB_HIT_F = 0.12;
export const SPIKE_HIT_F = 0.085;

/* Wave geometry shared with the shaders. */
export const X_CREST = -6;
export const X_FLAT = 5.2;
export const X_LIP_STAND = -4.4; // position of f = 1
export const FACE_END = 7.5; // x where the face melts into the flats

export function fToX(f: number): number {
  return X_FLAT + (X_LIP_STAND - X_FLAT) * Math.max(0, Math.min(1, f));
}

/** Height of the wave face at lateral position x (the main wave, no ripples). */
export function faceHeight(x: number, height: number): number {
  if (x >= FACE_END) return 0;
  if (x <= X_CREST) {
    // back of the wave: falls off slowly behind the crest
    const b = Math.min(1, (X_CREST - x) / 14);
    return height * (1 - b * b * (3 - 2 * b));
  }
  const t = (x - X_CREST) / (FACE_END - X_CREST);
  return height * Math.pow(1 - t, 1.55);
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function levelDef(level: number): LevelDef {
  return LEVELS[clamp(level, 1, LEVELS.length) - 1];
}

/** Wave speed (the reference rate) at time t. */
export function waveSpeedAt(def: LevelDef, t: number): number {
  if (def.drift <= 0) return def.waveSpeed;
  const k = Math.sin(t * 0.45) * 0.7 + Math.sin(t * 0.17 + 1.3) * 0.3;
  return def.waveSpeed * (1 + def.drift * k);
}

export function starsFromTime(level: number, seconds: number): 1 | 2 | 3 {
  const [t3, t2] = levelDef(level).stars;
  if (seconds <= t3) return 3;
  if (seconds <= t2) return 2;
  return 1;
}

export type PowerKind = 'pll' | 'shield' | 'os2' | 'magnet';
export const POWER_KINDS: readonly PowerKind[] = ['pll', 'shield', 'os2', 'magnet'];
export const POWER_DURATION: Record<PowerKind, number> = { pll: 6, shield: 0, os2: 8, magnet: 6 };
export const POCKET_PLL: readonly [number, number] = [0.3, 0.7];
export const MAGNET_RANGE = 16; // distance ahead where orbs are pulled
export const POWER_MIN_GAP = 70; // min distance between two power-ups
export const POWER_HIT_F = 0.15;
/** Relative spawn weights per level (pll, shield, os2, magnet): harder levels drop more shields. */
const POWER_WEIGHTS: readonly (readonly number[])[] = [
  [3, 1, 2, 2],
  [3, 1, 2, 2],
  [2, 2, 2, 2],
  [2, 3, 2, 2],
  [2, 3, 2, 2],
];

export type ObjKind = 'orb' | 'spike' | 'power';
export interface SimObj {
  id: number;
  kind: ObjKind;
  d: number; // distance ahead of the surfer
  f: number;
  taken: boolean;
  power?: PowerKind; // only for kind 'power'
}

export interface SimInput {
  hold: boolean; // crouch / pump
  steer: number; // change of the target fill level (f units), already scaled
}

export type SimEvent = 'orb' | 'spike' | 'wipeout-lip' | 'wipeout-flat' | 'lock' | 'unlock' | 'done' | 'power' | 'shield';

export interface SimState {
  level: number;
  t: number; // play time
  penalty: number;
  v: number;
  w: number;
  f: number;
  fTarget: number;
  lock: LockTimerState;
  lockActive: boolean;
  lockTotal: number;
  score: number; // SYNC points
  orbsCaught: number;
  hits: number;
  wipeouts: number;
  edgeTimer: number;
  invuln: number;
  scroll: number; // distance travelled
  spawnLeft: number; // distance to the next spawn slot
  chainF: number;
  chainLeft: number;
  nextId: number;
  seed: number;
  objs: SimObj[];
  done: boolean;
  noise: number; // smooth jitter noise
  pseed: number; // separate random stream for the power-ups (keeps the orb layout stable)
  powerLeft: number; // distance to the next possible power-up
  pll: number; // remaining seconds of each timed power-up
  os2: number;
  magnet: number;
  shield: boolean;
  lastPower: PowerKind | null;
  powersTaken: number;
}

/** Is the buffer in the green pocket? */
export function pocketRange(s: Pick<SimState, 'pll'>): readonly [number, number] {
  return s.pll > 0 ? POCKET_PLL : POCKET;
}

export function inPocket(s: Pick<SimState, 'pll' | 'f'>): boolean {
  const [lo, hi] = pocketRange(s);
  return s.f >= lo && s.f <= hi;
}

/** Remaining time of a power-up (shield: 1 when armed). */
export function powerLeft(s: SimState, k: PowerKind): number {
  return k === 'shield' ? (s.shield ? 1 : 0) : s[k];
}

function prng(s: SimState): number {
  s.pseed = (s.pseed + 0x6d2b79f5) | 0;
  let t = s.pseed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function pickPowerKind(s: SimState): PowerKind {
  const w = POWER_WEIGHTS[clamp(s.level, 1, POWER_WEIGHTS.length) - 1];
  let r = prng(s) * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < POWER_KINDS.length; i += 1) {
    r -= w[i];
    if (r <= 0) return POWER_KINDS[i];
  }
  return POWER_KINDS[0];
}

/** Starts a power-up (public for tests and the UI). */
export function activatePower(s: SimState, k: PowerKind): void {
  if (k === 'shield') s.shield = true;
  else s[k] = POWER_DURATION[k];
  s.lastPower = k;
  s.powersTaken += 1;
}

function rng(s: SimState): number {
  // mulberry32
  s.seed = (s.seed + 0x6d2b79f5) | 0;
  let t = s.seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function createSim(level: number, seed = 1234): SimState {
  const def = levelDef(level);
  return {
    level,
    t: 0,
    penalty: 0,
    v: 1,
    w: def.waveSpeed,
    f: 0.5,
    fTarget: 0.5,
    lock: { progress: 0, locked: false },
    lockActive: false,
    lockTotal: 0,
    score: 0,
    orbsCaught: 0,
    hits: 0,
    wipeouts: 0,
    edgeTimer: 0,
    invuln: 0,
    scroll: 0,
    spawnLeft: 14,
    chainF: 0.5,
    chainLeft: 0,
    nextId: 1,
    seed,
    objs: [],
    done: false,
    noise: 0,
    pseed: seed * 31 + 7,
    powerLeft: 55,
    pll: 0,
    os2: 0,
    magnet: 0,
    shield: false,
    lastPower: null,
    powersTaken: 0,
  };
}

function spawnSlot(s: SimState, def: LevelDef, d: number): void {
  if (s.chainLeft <= 0) {
    s.chainLeft = 3 + Math.floor(rng(s) * 3);
    s.chainF = 0.22 + rng(s) * 0.56;
  } else {
    // the chain curves up or down the face
    s.chainF = clamp(s.chainF + (rng(s) - 0.5) * 0.28, 0.2, 0.8);
  }
  s.chainLeft -= 1;
  s.objs.push({ id: s.nextId++, kind: 'orb', d, f: s.chainF, taken: false });
  if (rng(s) < def.spikeRate) {
    const side = s.chainF > 0.5 ? -1 : 1;
    const fs = clamp(s.chainF + side * (0.22 + rng(s) * 0.12), 0.16, 0.84);
    s.objs.push({ id: s.nextId++, kind: 'spike', d: d + SPAWN_GAP * 0.5, f: fs, taken: false });
  }
  if (s.powerLeft <= 0 && prng(s) < def.powerRate * 2.2) {
    // a power-up floats between two orbs, away from the chain
    const fp = clamp(s.chainF + (prng(s) < 0.5 ? -1 : 1) * (0.2 + prng(s) * 0.1), 0.24, 0.76);
    s.objs.push({ id: s.nextId++, kind: 'power', d: d + SPAWN_GAP * 0.5, f: fp, taken: false, power: pickPowerKind(s) });
    s.powerLeft = POWER_MIN_GAP;
  }
}

function wipeout(s: SimState, ev: SimEvent[], kind: 'wipeout-lip' | 'wipeout-flat'): void {
  if (s.shield) {
    // the clock shield eats the wipeout: back to the pocket, no penalty
    s.shield = false;
    s.f = 0.5;
    s.fTarget = 0.5;
    s.edgeTimer = 0;
    s.invuln = 1.2;
    ev.push('shield');
    return;
  }
  s.wipeouts += 1;
  s.penalty += WIPEOUT_PENALTY;
  s.f = 0.5;
  s.fTarget = 0.5;
  s.edgeTimer = 0;
  s.invuln = 1.6;
  s.lock = { progress: 0, locked: false };
  if (s.lockActive) ev.push('unlock');
  s.lockActive = false;
  s.v = clamp(s.v, 0.8, 1.3);
  for (const o of s.objs) if (o.d < 10) o.taken = true;
  ev.push(kind);
}

/** One simulation step. Returns the events of the step. */
export function stepSim(s: SimState, input: SimInput, dt: number): SimEvent[] {
  const ev: SimEvent[] = [];
  if (s.done) return ev;
  const def = levelDef(s.level);
  s.t += dt;
  s.w = waveSpeedAt(def, s.t);
  s.invuln = Math.max(0, s.invuln - dt);
  s.pll = Math.max(0, s.pll - dt);
  s.os2 = Math.max(0, s.os2 - dt);
  s.magnet = Math.max(0, s.magnet - dt);

  // speed: crouch accelerates, stand slows (first order lag)
  const vTarget = input.hold ? V_MAX : V_MIN;
  s.v += ((vTarget - s.v) * dt) / V_TAU;
  s.v = clamp(s.v, V_MIN, V_MAX);

  // fill level: steer + push of the rate mismatch (+ jitter noise)
  s.noise += (((rng(s) - 0.5) * 2 - s.noise) * Math.min(1, dt * 6));
  const calm = inPocket(s) ? POCKET_CALM : 1; // the green pocket damps the push and the noise
  const push = ((s.w - s.v) / s.w) * DRIFT_GAIN * dt * calm;
  s.fTarget = clamp(s.fTarget + input.steer + push, 0, 1);
  s.f += (s.fTarget - s.f) * Math.min(1, dt * 7);
  s.f = clamp(s.f + s.noise * def.jitter * 0.55 * dt * calm, 0, 1);

  // world scroll and spawner
  const dist = s.v * SPEED_UNIT * dt;
  s.scroll += dist;
  for (const o of s.objs) o.d -= dist;
  s.spawnLeft -= dist;
  s.powerLeft -= dist;
  while (s.spawnLeft <= 0) {
    spawnSlot(s, def, SPAWN_AHEAD + s.spawnLeft);
    s.spawnLeft += SPAWN_GAP;
  }

  // ratio lock
  const err = Math.abs(s.v / s.w - 1);
  if (s.lockActive) {
    s.lockTotal += dt;
    if (err > def.lockTol * LOCK_EXIT_MULT) {
      s.lockActive = false;
      s.lock = { progress: 0, locked: false };
      ev.push('unlock');
    }
  } else {
    s.lock = stepLockTimer(s.lock, err <= def.lockTol ? 100 : 0, 50, dt, LOCK_HOLD_SEC);
    if (s.lock.locked) {
      s.lockActive = true;
      ev.push('lock');
    }
  }

  // pickups
  const magnet = s.lockActive ? 0.05 : 0;
  if (s.magnet > 0) {
    // FIFO magnet: orbs ahead slide toward the surfer's level
    for (const o of s.objs) {
      if (o.kind === 'orb' && !o.taken && o.d > 0 && o.d < MAGNET_RANGE) {
        o.f += (s.f - o.f) * Math.min(1, dt * (2 + (MAGNET_RANGE - o.d) * 0.5));
      }
    }
  }
  for (const o of s.objs) {
    if (o.taken || o.d > 1.1 || o.d < -1.1) continue;
    const df = Math.abs(o.f - s.f);
    if (o.kind === 'orb' && df < ORB_HIT_F + magnet + (s.magnet > 0 ? 0.04 : 0)) {
      o.taken = true;
      s.orbsCaught += 1;
      s.score += (s.lockActive ? 2 : 1) * (s.os2 > 0 ? 2 : 1);
      ev.push('orb');
    } else if (o.kind === 'power' && o.power && df < POWER_HIT_F) {
      o.taken = true;
      activatePower(s, o.power);
      ev.push('power');
    } else if (o.kind === 'spike' && df < SPIKE_HIT_F && s.invuln <= 0 && s.shield) {
      o.taken = true;
      s.shield = false;
      s.invuln = 0.8;
      ev.push('shield');
    } else if (o.kind === 'spike' && df < SPIKE_HIT_F && s.invuln <= 0) {
      o.taken = true;
      s.hits += 1;
      s.penalty += 1;
      s.v = Math.max(V_MIN, s.v * 0.7);
      s.fTarget = clamp(s.fTarget + (rng(s) - 0.5) * 0.3, 0, 1);
      s.lock = { progress: 0, locked: false };
      if (s.lockActive) ev.push('unlock');
      s.lockActive = false;
      s.invuln = 0.8;
      ev.push('spike');
    }
  }
  s.objs = s.objs.filter((o) => o.d > -4);

  // edges: closeout / dying wave
  if (s.f > 1 - EDGE || s.f < EDGE) s.edgeTimer += dt;
  else s.edgeTimer = Math.max(0, s.edgeTimer - dt * 2);
  if (s.edgeTimer >= EDGE_GRACE && s.invuln <= 0) {
    wipeout(s, ev, s.f > 0.5 ? 'wipeout-lip' : 'wipeout-flat');
  }

  if (s.score >= def.target) {
    s.done = true;
    ev.push('done');
  }
  return ev;
}

export function totalTime(s: SimState): number {
  return s.t + s.penalty;
}

/** Speed ratio v / w. */
export function ratioOf(s: SimState): number {
  return s.v / s.w;
}

/** Hold fraction that parks v on w (for tests and bots). */
export function holdDutyFor(w: number): number {
  return clamp((w - V_MIN) / (V_MAX - V_MIN), 0, 1);
}
