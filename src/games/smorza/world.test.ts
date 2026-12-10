import { describe, expect, it } from 'vitest';
import {
  DISTRICT_FADE_M,
  DISTRICT_IDS,
  DISTRICT_LEN_M,
  SCALED_LEVELS,
  SIGN_WORDS,
  UNDER_FIRST_WAVE,
  UNDER_MAX_STREAK,
  categoryWeights,
  createWaveHistory,
  districtAt,
  estimateLevelSeconds,
  isWaveFair,
  levelAt,
  levelProgressAt,
  planWave,
} from './world';
import type { WavePlan } from './world';

const lcg = (seed: number) => {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
};

describe('level length', () => {
  it('level 1 lasts 60-120 s for a normal player', () => {
    const s = estimateLevelSeconds(1);
    expect(s).toBeGreaterThanOrEqual(60);
    expect(s).toBeLessThanOrEqual(120);
  });
  it('levels are contiguous and progress is 0..1', () => {
    for (let i = 1; i < SCALED_LEVELS.length; i += 1) {
      expect(SCALED_LEVELS[i - 1].nextDistance).toBe(SCALED_LEVELS[i].startDistance);
    }
    expect(levelAt(0).level).toBe(1);
    expect(levelAt(SCALED_LEVELS[1].startDistance).level).toBe(2);
    expect(levelProgressAt(0)).toBe(0);
    expect(levelProgressAt(1e9)).toBe(1);
  });
});

describe('wave planning', () => {
  it('no slide-under in the first waves, then it appears already in level 1', () => {
    const rng = lcg(7);
    const h = createWaveHistory();
    let underAt = -1;
    for (let i = 0; i < 200 && underAt < 0; i += 1) {
      const p = planWave(rng, 1, 0.22, h);
      if (p.slots.some((s) => s.cat === 'high')) underAt = i;
    }
    expect(underAt).toBeGreaterThanOrEqual(UNDER_FIRST_WAVE);
    expect(underAt).toBeGreaterThan(-1);
  });
  it('level 1 never plans walls', () => {
    const rng = lcg(3);
    const h = createWaveHistory();
    for (let i = 0; i < 500; i += 1) {
      expect(planWave(rng, 1, 0.5, h).slots.every((s) => s.cat !== 'tall')).toBe(true);
    }
  });
  it('weights: under is off at the start and after a streak', () => {
    const h = createWaveHistory();
    expect(categoryWeights(1, h).high).toBe(0);
    h.waves = 10;
    expect(categoryWeights(1, h).high).toBeGreaterThan(0);
    h.underStreak = UNDER_MAX_STREAK;
    expect(categoryWeights(3, h).high).toBe(0);
  });
  it('every wave is fair, under streak is capped, open lane is reachable', () => {
    for (const level of [1, 2, 3, 4, 5]) {
      const rng = lcg(level * 101);
      const h = createWaveHistory();
      let prev: WavePlan | null = null;
      let streak = 0;
      let unders = 0;
      for (let i = 0; i < 2000; i += 1) {
        const p = planWave(rng, level, 0.8, h);
        expect(isWaveFair(p)).toBe(true);
        const hasHigh = p.slots.some((s) => s.cat === 'high');
        streak = hasHigh ? streak + 1 : 0;
        if (hasHigh) unders += 1;
        expect(streak).toBeLessThanOrEqual(UNDER_MAX_STREAK);
        if (hasHigh) expect(p.gapMul).toBeGreaterThan(1);
        if (prev && prev.slots.some((s) => s.cat === 'tall')) {
          expect(Math.abs(p.openLane - prev.openLane)).toBeLessThanOrEqual(1);
        }
        prev = p;
      }
      expect(unders).toBeGreaterThan(100);
    }
  });
  it('isWaveFair rejects walled/duplicate lanes', () => {
    expect(isWaveFair({ slots: [{ lane: 0, cat: 'low' }], openLane: 0, gapMul: 1 })).toBe(false);
    expect(isWaveFair({ slots: [{ lane: 1, cat: 'low' }, { lane: 1, cat: 'high' }], openLane: 0, gapMul: 1 })).toBe(false);
    expect(isWaveFair({ slots: [{ lane: 1, cat: 'high' }], openLane: 0, gapMul: 1 })).toBe(true);
  });
});

describe('sign words', () => {
  it('are short', () => {
    for (const w of Object.values(SIGN_WORDS)) expect(w.length).toBeLessThanOrEqual(8);
  });
});

describe('districts', () => {
  it('starts at the first district, no blend inside, blends at the end', () => {
    expect(districtAt(0)).toEqual({ a: 0, b: 0, t: 0 });
    expect(districtAt(DISTRICT_LEN_M * 0.5).t).toBe(0);
    const mid = districtAt(DISTRICT_LEN_M - DISTRICT_FADE_M / 2);
    expect(mid.a).toBe(0);
    expect(mid.b).toBe(1);
    expect(mid.t).toBeGreaterThan(0.4);
    expect(mid.t).toBeLessThan(0.6);
    expect(districtAt(DISTRICT_LEN_M + 1)).toEqual({ a: 1, b: 1, t: 0 });
  });
  it('cycles through all districts', () => {
    const seen = new Set<number>();
    for (let i = 0; i < DISTRICT_IDS.length; i += 1) seen.add(districtAt(i * DISTRICT_LEN_M + 1).a);
    expect(seen.size).toBe(DISTRICT_IDS.length);
    expect(districtAt(DISTRICT_IDS.length * DISTRICT_LEN_M + 1).a).toBe(0);
  });
});
