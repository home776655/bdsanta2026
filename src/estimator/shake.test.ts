import { describe, expect, it } from 'vitest';
import { createShakeDetector, sampleFromMotion, shakeStrength } from './shake';

describe('shakeStrength', () => {
  it('removes gravity when the sample includes it', () => {
    expect(shakeStrength({ x: 0, y: 0, z: 9.81, includesGravity: true })).toBeCloseTo(0, 5);
    expect(shakeStrength({ x: 3, y: 4, z: 0, includesGravity: false })).toBeCloseTo(5, 5);
  });
});

describe('createShakeDetector', () => {
  it('ignores a phone at rest and small movements', () => {
    const d = createShakeDetector({ threshold: 14 });
    expect(d.feed({ x: 0, y: 0, z: 9.8, includesGravity: true }, 0)).toBe(false);
    expect(d.feed({ x: 2, y: 3, z: 10, includesGravity: true }, 100)).toBe(false);
  });
  it('detects a strong shake', () => {
    const d = createShakeDetector({ threshold: 14 });
    expect(d.feed({ x: 20, y: 15, z: 10, includesGravity: true }, 0)).toBe(true);
  });
  it('debounces repeated shakes', () => {
    const d = createShakeDetector({ threshold: 14, debounceMs: 1000 });
    const hard = { x: 25, y: 0, z: 0, includesGravity: false };
    expect(d.feed(hard, 0)).toBe(true);
    expect(d.feed(hard, 300)).toBe(false);
    expect(d.feed(hard, 999)).toBe(false);
    expect(d.feed(hard, 1000)).toBe(true);
  });
  it('reset clears the debounce', () => {
    const d = createShakeDetector({ debounceMs: 1000 });
    const hard = { x: 30, y: 0, z: 0, includesGravity: false };
    expect(d.feed(hard, 0)).toBe(true);
    d.reset();
    expect(d.feed(hard, 10)).toBe(true);
  });
  it('rejects null and non finite samples', () => {
    const d = createShakeDetector();
    expect(d.feed(null, 0)).toBe(false);
    expect(d.feed({ x: NaN, y: 0, z: 0, includesGravity: false }, 0)).toBe(false);
  });
});

describe('sampleFromMotion', () => {
  it('prefers linear acceleration', () => {
    const s = sampleFromMotion({
      acceleration: { x: 1, y: 2, z: 3 },
      accelerationIncludingGravity: { x: 9, y: 9, z: 9 },
    });
    expect(s).toEqual({ x: 1, y: 2, z: 3, includesGravity: false });
  });
  it('falls back to gravity data', () => {
    const s = sampleFromMotion({
      acceleration: { x: null, y: null, z: null },
      accelerationIncludingGravity: { x: 1, y: 2, z: 3 },
    });
    expect(s?.includesGravity).toBe(true);
  });
  it('returns null without data', () => {
    expect(sampleFromMotion({})).toBeNull();
  });
});
