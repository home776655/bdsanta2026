import { describe, expect, it } from 'vitest';
import {
  LEVEL_PACING,
  captureHalfAngle,
  estimateLevelSeconds,
  dragAngleDelta,
  isCaptured,
  mergeBestScore,
  nullHalfAngle,
  patternGain,
  pickNullTarget,
  smoothAngle,
  starsFromHits,
} from './beamformerLogic';

describe('patternGain', () => {
  it('is 1 on axis and has no back lobe', () => {
    expect(patternGain(0, false)).toBeCloseTo(1, 5);
    expect(patternGain(Math.PI, false)).toBeLessThan(0.05);
  });
  it('has a null at the first-null angle and side lobes beyond it', () => {
    expect(patternGain(0.62, false)).toBeLessThan(0.02);
    expect(patternGain(0.62 * 1.5, false)).toBeGreaterThan(0.05);
  });
  it('WIDE gives a wider capture lobe', () => {
    expect(captureHalfAngle(true)).toBeGreaterThan(captureHalfAngle(false) * 1.3);
    expect(nullHalfAngle(false)).toBeGreaterThan(captureHalfAngle(false));
  });
});

describe('isCaptured', () => {
  it('captures inside the lobe, not outside, across the wrap', () => {
    expect(isCaptured(0.1, 0, false)).toBe(true);
    expect(isCaptured(1.2, 0, false)).toBe(false);
    expect(isCaptured(Math.PI - 0.05, -Math.PI + 0.05, false)).toBe(true);
  });
});

describe('pickNullTarget', () => {
  it('picks the closest EMI in the zone, ignores VOX, far and resolved ones', () => {
    const waves = [
      { angle: 0.1, dist: 100, isNoise: true },
      { angle: 0.05, dist: 60, isNoise: false },
      { angle: -0.1, dist: 80, isNoise: true },
      { angle: 0, dist: 70, isNoise: true, resolved: true },
      { angle: 0, dist: 150, isNoise: true },
      { angle: 2, dist: 50, isNoise: true },
    ];
    expect(pickNullTarget(waves, 0, false)).toBe(2);
    expect(pickNullTarget([], 0, false)).toBe(-1);
  });
});

describe('dragAngleDelta', () => {
  it('turns by the swept angle, scaled down near the centre', () => {
    expect(dragAngleDelta(100, 0, 0, 100, 0, 0, 50)).toBeCloseTo(Math.PI / 2, 5);
    expect(Math.abs(dragAngleDelta(10, 0, 0, 10, 0, 0, 100))).toBeLessThan(0.2);
  });
});

describe('smoothAngle / stars / best', () => {
  it('moves toward the target by the short way', () => {
    const a = smoothAngle(3, -3, 10, 0.05);
    expect(a).toBeGreaterThan(3);
  });
  it('stars from hits', () => {
    expect(starsFromHits(0)).toBe(3);
    expect(starsFromHits(2)).toBe(2);
    expect(starsFromHits(5)).toBe(1);
  });
  it('keeps the best score and stars', () => {
    expect(mergeBestScore(undefined, 500, 2).newBest).toBe(true);
    const m = mergeBestScore({ score: 900, stars: 1 }, 700, 3);
    expect(m.newBest).toBe(false);
    expect(m.record).toEqual({ score: 900, stars: 3 });
  });
});

describe('level pacing', () => {
  const d = LEVEL_PACING.map(estimateLevelSeconds);
  it('level 1 lasts about 60-75 s', () => {
    expect(d[0]).toBeGreaterThanOrEqual(60);
    expect(d[0]).toBeLessThanOrEqual(75);
  });
  it('later levels last 75-120 s and never get shorter', () => {
    for (let i = 1; i < d.length; i += 1) {
      expect(d[i]).toBeGreaterThanOrEqual(75);
      expect(d[i]).toBeLessThanOrEqual(120);
      expect(d[i]).toBeGreaterThanOrEqual(d[i - 1] - 3);
    }
  });
});
