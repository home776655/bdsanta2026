import { describe, expect, it } from 'vitest';
import {
  attenuationDb,
  comboPips,
  consumeBomb,
  matchPeak,
  pickArmedPeak,
  qFromNorm,
  qToNorm,
  registerKills,
  registerMiss,
  toleranceOct,
  whistleAmp,
  ZAP_HOLD_SEC,
  normToFreqHz,
  freqHzToNorm,
} from './notchHunterLogic';
import { mergeBest, starsFromTable, stepHoldTimer } from '../shared/gameProgress';
import { STAR_TIMES_SEC, LEVEL_PLANS, estimateLevelSeconds } from './notchHunterLogic';

describe('axes', () => {
  it('log frequency and Q round trip', () => {
    expect(normToFreqHz(0)).toBeCloseTo(200, 6);
    expect(normToFreqHz(1)).toBeCloseTo(8000, 6);
    expect(freqHzToNorm(normToFreqHz(0.37))).toBeCloseTo(0.37, 6);
    expect(qToNorm(qFromNorm(0.6))).toBeCloseTo(0.6, 6);
  });
});

describe('match tolerance', () => {
  it('wider notch tolerates more offset', () => {
    expect(toleranceOct(3)).toBeGreaterThan(toleranceOct(12));
  });
  it('centred peak with adequate Q is armed', () => {
    expect(matchPeak(1000, 1000, 8, 12).armed).toBe(true);
    expect(matchPeak(1000, 1040, 8, 12).armed).toBe(true);
  });
  it('far or sloppy or too narrow does not arm', () => {
    expect(matchPeak(1000, 1500, 8, 12).armed).toBe(false);
    expect(matchPeak(1000, 1000, 2.5, 12).qOk).toBe(false);
    expect(matchPeak(1000, 1000, 16, 12).qOk).toBe(false);
  });
  it('picks the closest armed peak', () => {
    const peaks = [
      { hz: 1000, q: 12 },
      { hz: 1030, q: 12 },
    ];
    expect(pickArmedPeak(peaks, 1025, 6)).toBe(1);
    expect(pickArmedPeak(peaks, 3000, 6)).toBe(-1);
  });
});

describe('auto-zap timer', () => {
  it('fires after 0.5 s armed, decays when not', () => {
    let s = { progress: 0, done: false };
    s = stepHoldTimer(s, true, 0.25, ZAP_HOLD_SEC);
    expect(s.done).toBe(false);
    s = stepHoldTimer(s, false, 0.1, ZAP_HOLD_SEC);
    expect(s.progress).toBeCloseTo(0.1, 6);
    s = stepHoldTimer(s, true, 0.5, ZAP_HOLD_SEC);
    expect(s.done).toBe(true);
  });
});

describe('combo and Q-BOMB', () => {
  it('charges only after 3 kills in a row', () => {
    let c = { combo: 0, bombReady: false };
    c = registerKills(c, 1);
    c = registerKills(c, 1);
    expect(c.bombReady).toBe(false);
    expect(comboPips(c)).toBe(2);
    c = registerKills(c, 1);
    expect(c.bombReady).toBe(true);
  });
  it('a miss resets the combo but keeps a charge; consume empties it', () => {
    let c = registerKills({ combo: 0, bombReady: false }, 2);
    c = registerMiss(c);
    expect(c.combo).toBe(0);
    c = registerKills(c, 3);
    expect(c.bombReady).toBe(true);
    c = registerMiss(c);
    expect(c.bombReady).toBe(true);
    expect(consumeBomb(c).bombReady).toBe(false);
  });
});

describe('attenuation and whistle', () => {
  it('attenuation grows as the notch nears the peak', () => {
    const far = attenuationDb(1000, 2000, 8);
    const mid = attenuationDb(1000, 1100, 8);
    const near = attenuationDb(1000, 1010, 8);
    expect(far).toBeLessThan(1);
    expect(mid).toBeGreaterThan(far);
    expect(near).toBeGreaterThan(mid);
  });
  it('whistle gets quieter with attenuation and with a lower peak', () => {
    expect(whistleAmp(0, 30)).toBeLessThan(whistleAmp(0, 0));
    expect(whistleAmp(-30, 0)).toBeLessThan(whistleAmp(0, 0));
    expect(whistleAmp(5, 0)).toBeLessThanOrEqual(0.05);
  });
});

describe('stars and best', () => {
  it('stars by time', () => {
    expect(starsFromTable(STAR_TIMES_SEC, 1, 60)).toBe(3);
    expect(starsFromTable(STAR_TIMES_SEC, 1, 90)).toBe(2);
    expect(starsFromTable(STAR_TIMES_SEC, 1, 150)).toBe(1);
  });
  it('best time merges', () => {
    const a = mergeBest(undefined, 12, 3);
    expect(a.newBest).toBe(true);
    expect(mergeBest(a.record, 15, 2).newBest).toBe(false);
  });
});

describe('level durations (good player)', () => {
  const d = LEVEL_PLANS.map(estimateLevelSeconds);
  it('level 1 lasts 60-75 s', () => {
    expect(d[0]).toBeGreaterThanOrEqual(60);
    expect(d[0]).toBeLessThanOrEqual(75);
  });
  it('later levels last 75-120 s and never get shorter', () => {
    for (let i = 1; i < d.length; i += 1) {
      expect(d[i]).toBeGreaterThanOrEqual(75);
      expect(d[i]).toBeLessThanOrEqual(120);
      expect(d[i]).toBeGreaterThanOrEqual(d[i - 1] - 1);
    }
  });
  it('3 star time is above the good player time', () => {
    d.forEach((x, i) => expect(STAR_TIMES_SEC[i][0]).toBeGreaterThan(x));
  });
});
