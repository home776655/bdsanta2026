import { describe, expect, it } from 'vitest';
import {
  closeness,
  goodPlayerWallSec,
  roundsForLevel,
  STAR_TIMES_SEC,
  mergeBest,
  starsFromTime,
  stepLockTimer,
  thresholdForLevel,
} from './phaseLockLogic';
import { applyJog, jogGain, ticksCrossed } from '../../components/jogMath';

describe('jog acceleration', () => {
  it('slow = 0.1% of span per px, fast = coarse', () => {
    expect(jogGain(50)).toBeCloseTo(0.001, 6);
    expect(jogGain(3000)).toBeCloseTo(0.012, 6);
    expect(jogGain(600)).toBeGreaterThan(jogGain(200));
  });
  it('applies, clamps and wraps', () => {
    expect(applyJog(0, 10, 50, 0, 100)).toBeCloseTo(1, 6);
    expect(applyJog(99, 1000, 3000, 0, 100)).toBe(100);
    expect(applyJog(175, 100, 3000, -180, 180, true)).toBeCloseTo(-180 + ((175 + 180 + 432) % 360), 6);
  });
  it('counts ticks', () => {
    expect(ticksCrossed(0.15, 0.35, 0.1)).toBe(2);
    expect(ticksCrossed(0.1, 0.19, 0.1)).toBe(0);
  });
});

describe('auto-lock timer', () => {
  it('locks after 1 s above threshold', () => {
    let s = { progress: 0, locked: false };
    for (let i = 0; i < 59; i += 1) s = stepLockTimer(s, 95, 94, 1 / 60);
    expect(s.locked).toBe(false);
    s = stepLockTimer(s, 95, 94, 1 / 60);
    s = stepLockTimer(s, 95, 94, 1 / 60);
    expect(s.locked).toBe(true);
  });
  it('drops smoothly below threshold', () => {
    let s = stepLockTimer({ progress: 0.5, locked: false }, 80, 94, 0.1);
    expect(s.progress).toBeCloseTo(0.3, 6);
    s = stepLockTimer(s, 80, 94, 1);
    expect(s.progress).toBe(0);
  });
});

describe('stars and thresholds', () => {
  it('thresholds 90..95', () => {
    expect([1, 2, 3, 4, 5].map(thresholdForLevel)).toEqual([90, 92, 93, 94, 95]);
  });
  it('stars by time', () => {
    expect(starsFromTime(1, 55)).toBe(3);
    expect(starsFromTime(1, 90)).toBe(2);
    expect(starsFromTime(1, 200)).toBe(1);
    expect(starsFromTime(5, 100)).toBe(3);
  });
  it('best time and closeness', () => {
    expect(mergeBest(undefined, 20, 3).newBest).toBe(true);
    expect(mergeBest({ time: 10, stars: 3 }, 20, 2)).toEqual({ record: { time: 10, stars: 3 }, newBest: false });
    expect(closeness(0, 1)).toBe(1);
    expect(closeness(2, 1)).toBe(0);
  });
});

describe('level duration (good player)', () => {
  it('level 1 lasts 60-75 s and later levels ramp up within 75-120 s', () => {
    const walls = [1, 2, 3, 4, 5].map(goodPlayerWallSec);
    expect(walls[0]).toBeGreaterThanOrEqual(60);
    expect(walls[0]).toBeLessThanOrEqual(75);
    for (let i = 1; i < walls.length; i += 1) {
      expect(walls[i]).toBeGreaterThanOrEqual(75);
      expect(walls[i]).toBeLessThanOrEqual(120);
      expect(walls[i]).toBeGreaterThanOrEqual(walls[i - 1] - 1);
    }
  });
  it('has several rounds per level and coherent star times', () => {
    for (let l = 1; l <= 5; l += 1) expect(roundsForLevel(l)).toBeGreaterThanOrEqual(6);
    for (const [t3, t2] of STAR_TIMES_SEC) expect(t2).toBeGreaterThan(t3);
  });
});
