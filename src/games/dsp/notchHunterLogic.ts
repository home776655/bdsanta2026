/* Pure logic of Notch Hunter: frequency axis, notch response, match tolerance, auto-zap, combo, whistle level. */

export const FS_HZ = 48000;
export const F_MIN_HZ = 200;
export const F_MAX_HZ = 8000;
export const Q_MIN = 2;
export const Q_MAX = 18;
/** Below this Q the notch is "sloppy" (it eats the whole band) and does not arm the auto-zap. */
export const Q_ADEQUATE_MIN = 3.5;
export const ZAP_HOLD_SEC = 0.5;
export const COMBO_FOR_BOMB = 3;
/** Pacing of a level: how many peaks, how many at once, the pause between spawns, the time a good player needs per peak. */
export interface LevelPlan {
  totalToClear: number;
  maxSimultaneous: number;
  /** Pause (s) before the next peak appears; it only runs while fewer than maxSimultaneous peaks are alive. */
  spawnGapSec: number;
  /** Good player: spot + move + 0.5 s hold, per peak (more for drifting peaks). */
  serviceSec: number;
}

export const LEVEL_PLANS: readonly LevelPlan[] = [
  { totalToClear: 12, maxSimultaneous: 1, spawnGapSec: 3.6, serviceSec: 2.6 },
  { totalToClear: 14, maxSimultaneous: 2, spawnGapSec: 6.4, serviceSec: 2.8 },
  { totalToClear: 16, maxSimultaneous: 2, spawnGapSec: 6.0, serviceSec: 3.5 },
  { totalToClear: 16, maxSimultaneous: 2, spawnGapSec: 6.4, serviceSec: 3.7 },
  { totalToClear: 18, maxSimultaneous: 3, spawnGapSec: 6.5, serviceSec: 3.9 },
];

/** Time (s) a good player needs to clear a level: replays the spawn rules of the game with a serial player. */
export function estimateLevelSeconds(plan: LevelPlan): number {
  const dt = 0.05;
  let t = 0;
  let alive = Math.min(plan.maxSimultaneous, plan.totalToClear);
  let spawned = alive;
  let killed = 0;
  let cooldown = 0.25;
  let busyUntil = -1;
  while (killed < plan.totalToClear && t < 600) {
    if (spawned < plan.totalToClear && alive < plan.maxSimultaneous) {
      cooldown -= dt;
      if (cooldown <= 0) {
        alive += 1;
        spawned += 1;
        cooldown = plan.spawnGapSec;
      }
    }
    if (busyUntil < 0 && alive > 0) busyUntil = t + plan.serviceSec;
    if (busyUntil >= 0 && t >= busyUntil) {
      alive -= 1;
      killed += 1;
      busyUntil = -1;
    }
    t += dt;
  }
  return t;
}

/** Seconds per level: [3 stars if <=, 2 stars if <=]. Else 1 star. About 1.15x and 1.5x the good player time. */
export const STAR_TIMES_SEC: readonly (readonly [number, number])[] = [
  [75, 100],
  [90, 120],
  [105, 140],
  [115, 155],
  [135, 180],
];

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function normToFreqHz(u: number): number {
  return F_MIN_HZ * Math.pow(F_MAX_HZ / F_MIN_HZ, clamp(u, 0, 1));
}

export function freqHzToNorm(freqHz: number): number {
  return Math.log(clamp(freqHz, F_MIN_HZ, F_MAX_HZ) / F_MIN_HZ) / Math.log(F_MAX_HZ / F_MIN_HZ);
}

/** 0 = widest (Q_MIN), 1 = narrowest (Q_MAX), logarithmic. */
export function qFromNorm(v: number): number {
  return Q_MIN * Math.pow(Q_MAX / Q_MIN, clamp(v, 0, 1));
}

export function qToNorm(q: number): number {
  return Math.log(clamp(q, Q_MIN, Q_MAX) / Q_MIN) / Math.log(Q_MAX / Q_MIN);
}

export function formatHz(freqHz: number): string {
  return freqHz >= 1000 ? `${(freqHz / 1000).toFixed(2)} kHz` : `${Math.round(freqHz)} Hz`;
}

/** Power gain |H|^2 of a biquad notch at `freqHz`. */
export function notchMagSq(freqHz: number, centerHz: number, q: number): number {
  const w0 = (2 * Math.PI * centerHz) / FS_HZ;
  const alpha = Math.sin(w0) / (2 * Math.max(0.5, q));
  const b1 = -2 * Math.cos(w0);
  const a0 = 1 + alpha;
  const a2 = 1 - alpha;
  const w = (2 * Math.PI * freqHz) / FS_HZ;
  const cosw = Math.cos(w);
  const sinw = Math.sin(w);
  const cos2w = Math.cos(2 * w);
  const sin2w = Math.sin(2 * w);
  const numRe = 1 + b1 * cosw + cos2w;
  const numIm = -b1 * sinw - sin2w;
  const denRe = a0 + b1 * cosw + a2 * cos2w;
  const denIm = -b1 * sinw - a2 * sin2w;
  return (numRe * numRe + numIm * numIm) / (denRe * denRe + denIm * denIm + 1e-18);
}

/** Attenuation (positive dB, 0 far away, large at the centre) of a peak at `peakHz` by the notch. */
export function attenuationDb(peakHz: number, notchHz: number, q: number): number {
  return -10 * Math.log10(Math.max(1e-4, notchMagSq(peakHz, notchHz, q)));
}

/** Tolerance (octaves) around a peak inside which the notch counts as centred: wider notch, easier. */
export function toleranceOct(q: number): number {
  return 0.8 / Math.max(Q_MIN, q) + 0.04;
}

/** Q is adequate when not sloppy-wide and not narrower than the peak itself needs to be hit. */
export function isQAdequate(q: number, peakQ: number): boolean {
  return q >= Q_ADEQUATE_MIN && q <= peakQ;
}

export interface MatchResult {
  distOct: number;
  centered: boolean;
  qOk: boolean;
  armed: boolean;
}

export function matchPeak(peakHz: number, notchHz: number, q: number, peakQ: number): MatchResult {
  const distOct = Math.abs(Math.log2(peakHz / notchHz));
  const centered = distOct <= toleranceOct(q);
  const qOk = isQAdequate(q, peakQ);
  return { distOct, centered, qOk, armed: centered && qOk };
}

/** The armed peak closest to the notch, or -1. peaks: [{ hz, q }]. */
export function pickArmedPeak(
  peaks: readonly { hz: number; q: number }[],
  notchHz: number,
  q: number,
): number {
  let best = -1;
  let bestDist = Infinity;
  peaks.forEach((p, i) => {
    const m = matchPeak(p.hz, notchHz, q, p.q);
    if (m.armed && m.distOct < bestDist) {
      best = i;
      bestDist = m.distOct;
    }
  });
  return best;
}

export interface ComboState {
  combo: number;
  bombReady: boolean;
}

/** Kills in a row. Each COMBO_FOR_BOMB kills charge the Q-BOMB (only source of charge). */
export function registerKills(s: ComboState, kills: number): ComboState {
  const combo = s.combo + kills;
  const earned = Math.floor(combo / COMBO_FOR_BOMB) > Math.floor(s.combo / COMBO_FOR_BOMB);
  return { combo, bombReady: s.bombReady || earned };
}

export function registerMiss(s: ComboState): ComboState {
  return { combo: 0, bombReady: s.bombReady };
}

export function consumeBomb(s: ComboState): ComboState {
  return { combo: s.combo, bombReady: false };
}

/** Pips (0..COMBO_FOR_BOMB) filled towards the next bomb charge. */
export function comboPips(s: ComboState): number {
  return s.bombReady ? COMBO_FOR_BOMB : s.combo % COMBO_FOR_BOMB;
}

/** Linear amplitude (0..maxAmp) of a peak's feedback whistle: falls as the notch attenuates it. */
export function whistleAmp(peakDb: number, attDb: number, maxAmp = 0.05): number {
  const lin = Math.pow(10, (peakDb - attDb) / 20) / 1.4;
  return maxAmp * clamp(lin, 0, 1);
}
