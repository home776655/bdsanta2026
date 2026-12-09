/**
 * Shake detection from DeviceMotion samples. Pure logic: threshold + debounce.
 */

export const GRAVITY = 9.81;

export interface MotionSample {
  x: number;
  y: number;
  z: number;
  /** true when the sample includes gravity (accelerationIncludingGravity). */
  includesGravity: boolean;
}

export interface ShakeOptions {
  /** Acceleration (m/s^2, gravity removed) that counts as a shake. */
  threshold?: number;
  /** Minimum time between two detected shakes, in ms. */
  debounceMs?: number;
}

export const DEFAULT_SHAKE_THRESHOLD = 14;
export const DEFAULT_SHAKE_DEBOUNCE_MS = 1200;

export function motionMagnitude(x: number, y: number, z: number): number {
  return Math.sqrt(x * x + y * y + z * z);
}

/** Linear acceleration strength with gravity removed. */
export function shakeStrength(s: MotionSample): number {
  const m = motionMagnitude(s.x, s.y, s.z);
  return s.includesGravity ? Math.abs(m - GRAVITY) : m;
}

export interface ShakeDetector {
  /** Feed one sample with a timestamp in ms. Returns true on a new shake. */
  feed(sample: MotionSample | null, nowMs: number): boolean;
  reset(): void;
}

export function createShakeDetector(opts: ShakeOptions = {}): ShakeDetector {
  const threshold = opts.threshold ?? DEFAULT_SHAKE_THRESHOLD;
  const debounceMs = opts.debounceMs ?? DEFAULT_SHAKE_DEBOUNCE_MS;
  let lastShake = -Infinity;
  return {
    feed(sample, nowMs) {
      if (!sample) return false;
      const { x, y, z } = sample;
      if (![x, y, z].every((v) => Number.isFinite(v))) return false;
      if (shakeStrength(sample) < threshold) return false;
      if (nowMs - lastShake < debounceMs) return false;
      lastShake = nowMs;
      return true;
    },
    reset() {
      lastShake = -Infinity;
    },
  };
}

/** Extract a sample from a DeviceMotionEvent-like object (prefers gravity-free data). */
export function sampleFromMotion(e: {
  acceleration?: { x: number | null; y: number | null; z: number | null } | null;
  accelerationIncludingGravity?: { x: number | null; y: number | null; z: number | null } | null;
}): MotionSample | null {
  const lin = e.acceleration;
  if (lin && lin.x !== null && lin.y !== null && lin.z !== null) {
    return { x: lin.x, y: lin.y, z: lin.z, includesGravity: false };
  }
  const g = e.accelerationIncludingGravity;
  if (g && g.x !== null && g.y !== null && g.z !== null) {
    return { x: g.x, y: g.y, z: g.z, includesGravity: true };
  }
  return null;
}
