/*
 * Pure math of the JogWheel: velocity based acceleration.
 * gain = fraction of the span per px of drag. Slow drag = `base` (fine), fast drag = `base * maxMult` (coarse),
 * with a smoothstep between `slowPxPerSec` and `fastPxPerSec`.
 */
export interface JogAccelOptions {
  base: number;
  maxMult: number;
  slowPxPerSec: number;
  fastPxPerSec: number;
}

export const JOG_DEFAULTS: JogAccelOptions = {
  base: 0.001, // 0.1% of span per px when slow
  maxMult: 12, // 1.2% of span per px when fast
  slowPxPerSec: 120,
  fastPxPerSec: 1800,
};

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

export function jogGain(speedPxPerSec: number, opts: JogAccelOptions = JOG_DEFAULTS): number {
  const s = Math.abs(speedPxPerSec);
  const t = (s - opts.slowPxPerSec) / Math.max(1, opts.fastPxPerSec - opts.slowPxPerSec);
  return opts.base * (1 + (opts.maxMult - 1) * smoothstep(t));
}

/** Smooth the instantaneous speed (EMA) so one noisy pointer event does not jump the gain. */
export function smoothSpeed(prev: number, instant: number, alpha = 0.4): number {
  return prev + (instant - prev) * alpha;
}

export function applyJog(
  value: number,
  dxPx: number,
  speedPxPerSec: number,
  min: number,
  max: number,
  wrap = false,
  opts: JogAccelOptions = JOG_DEFAULTS,
): number {
  const span = max - min;
  const next = value + dxPx * jogGain(speedPxPerSec, opts) * span;
  if (wrap) {
    return min + ((((next - min) % span) + span) % span);
  }
  return Math.max(min, Math.min(max, next));
}

/** Number of tick marks crossed going from a to b (tick every `tickSize` value units). */
export function ticksCrossed(a: number, b: number, tickSize: number): number {
  if (tickSize <= 0) return 0;
  return Math.abs(Math.floor(b / tickSize) - Math.floor(a / tickSize));
}
