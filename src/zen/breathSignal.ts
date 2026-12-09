import type { BreathPattern } from '../types';

export type BreathPhase = 'inhale' | 'hold' | 'exhale' | 'rest';

export type BreathSignal = {
  phase: BreathPhase;
  /** 0..1 inside the current phase. */
  phaseProgress: number;
  /** Seconds left in the phase, rounded up, never below 1 (for the countdown). */
  remainingSec: number;
  /** Breath level b: eases 0 -> 1 on inhale, 1 on hold, 1 -> 0 on exhale, 0 on rest. */
  level: number;
  /**
   * Signed flow, normalised to the peak velocity of the ease: +sin(pi p) on inhale,
   * -sin(pi p) on exhale, 0 on hold and rest. Always in [-1, 1].
   */
  flow: number;
};

export const PHASE_LABEL: Record<BreathPhase, 'INSPIRA' | 'TRATTIENI' | 'ESPIRA' | 'PAUSA'> = {
  inhale: 'INSPIRA',
  hold: 'TRATTIENI',
  exhale: 'ESPIRA',
  rest: 'PAUSA',
};

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/** easeInOutSine: 0 -> 1. */
export function easeInOutSine(p: number): number {
  return 0.5 - 0.5 * Math.cos(Math.PI * clamp01(p));
}

/** Pure, deterministic breath signal for a pattern at `elapsedSec` (the pattern loops). */
export function computeBreathSignal(pattern: BreathPattern, elapsedSec: number): BreathSignal {
  const all: Array<{ key: BreathPhase; duration: number }> = [
    { key: 'inhale', duration: Math.max(0, pattern.inhaleSec) },
    { key: 'hold', duration: Math.max(0, pattern.holdSec) },
    { key: 'exhale', duration: Math.max(0, pattern.exhaleSec) },
    { key: 'rest', duration: Math.max(0, pattern.restSec) },
  ];
  const phases = all.filter((p) => p.duration > 0);
  if (phases.length === 0) {
    return { phase: 'inhale', phaseProgress: 0, remainingSec: 4, level: 0, flow: 0 };
  }
  const cycle = phases.reduce((a, p) => a + p.duration, 0);
  const e = Number.isFinite(elapsedSec) ? Math.max(0, elapsedSec) : 0;
  const pos = e % cycle;

  let cursor = 0;
  let cur = phases[phases.length - 1];
  let inPhase = 0;
  for (let i = 0; i < phases.length; i += 1) {
    const p = phases[i];
    if (pos < cursor + p.duration - 1e-9 || i === phases.length - 1) {
      cur = p;
      inPhase = Math.max(0, pos - cursor);
      break;
    }
    cursor += p.duration;
  }
  const phaseProgress = clamp01(inPhase / cur.duration);
  const remainingSec = Math.max(1, Math.ceil(cur.duration - inPhase));
  const s = Math.sin(Math.PI * phaseProgress);
  let level = 0;
  let flow = 0;
  if (cur.key === 'inhale') {
    level = easeInOutSine(phaseProgress);
    flow = s;
  } else if (cur.key === 'hold') {
    level = 1;
  } else if (cur.key === 'exhale') {
    level = 1 - easeInOutSine(phaseProgress);
    flow = -s;
  }
  return { phase: cur.key, phaseProgress, remainingSec, level, flow };
}
