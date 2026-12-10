import { describe, expect, it } from 'vitest';
import {
  GATE_W,
  GLIDE_HOLD_SEC,
  PLAYER_R,
  STAGES,
  gapCenterRange,
  gateTravelSec,
  maxGapDelta,
  mergeBest,
  stageDurationSec,
  nextGapCenter,
  pulse,
  starsFromCoins,
  stepPlayer,
  type PlayerState,
  type StageDef,
} from './oscFlappyLogic';

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A human-like bot: taps at most every 160 ms, glides to lose speed. Returns y at arrival. */
function fly(from: number, to: number, stage: StageDef): { y: number; minY: number; maxY: number } {
  let p: PlayerState = { y: from, vy: 0 };
  const dt = 1 / 120;
  const T = gateTravelSec(stage.spacing, stage.speed);
  let last = -1;
  let minY = from;
  let maxY = from;
  for (let t = 0; t < T; t += dt) {
    const below = p.y - to; // > 0 = under the target
    if (below > 4 && p.vy > -60 && t - last > 0.16) {
      p = pulse(p);
      last = t;
    }
    const glide = p.vy > 0 && below > -p.vy * 0.3 && below < 0;
    p = stepPlayer(p, dt, glide);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  return { y: p.y, minY, maxY };
}

describe('gap generator reachability', () => {
  const bounds = { top: 7, bottom: 480 };
  it('consecutive gaps never differ more than maxGapDelta and stay in the field', () => {
    for (const st of STAGES) {
      const r = rng(st.stage * 77);
      const [lo, hi] = gapCenterRange(bounds, st.gap);
      let prev = 240;
      for (let i = 0; i < 400; i += 1) {
        const y = nextGapCenter(prev, r, bounds, st);
        expect(Math.abs(y - prev)).toBeLessThanOrEqual(maxGapDelta(st.spacing, st.speed, st.gap) + 1e-9);
        expect(y).toBeGreaterThanOrEqual(lo);
        expect(y).toBeLessThanOrEqual(hi);
        prev = y;
      }
    }
  });
  it('the max delta is physically flyable (bot arrives inside the gap, both directions)', () => {
    for (const st of STAGES) {
      const d = maxGapDelta(st.spacing, st.speed, st.gap);
      for (const dir of [-1, 1]) {
        const from = 240;
        const to = from + dir * d;
        const res = fly(from, to, st);
        expect(Math.abs(res.y - to)).toBeLessThanOrEqual(st.gap / 2 - PLAYER_R - 2);
      }
    }
  });
  it('travel time is positive and gates fit the spacing', () => {
    for (const st of STAGES) {
      expect(st.spacing).toBeGreaterThan(GATE_W * 3);
      expect(gateTravelSec(st.spacing, st.speed)).toBeGreaterThan(0.8);
    }
    expect(GLIDE_HOLD_SEC).toBeGreaterThan(0.1);
  });
});

describe('physics', () => {
  it('pulse lifts, gravity pulls, glide caps the fall', () => {
    let p = pulse({ y: 100, vy: 0 });
    p = stepPlayer(p, 0.1, false);
    expect(p.y).toBeLessThan(100);
    let g: PlayerState = { y: 0, vy: 0 };
    for (let i = 0; i < 120; i += 1) g = stepPlayer(g, 1 / 60, true);
    expect(g.vy).toBeLessThanOrEqual(80.0001);
  });
});

describe('stars and best', () => {
  it('stars from coins', () => {
    expect(starsFromCoins(8, 8)).toBe(3);
    expect(starsFromCoins(7, 8)).toBe(3);
    expect(starsFromCoins(5, 8)).toBe(2);
    expect(starsFromCoins(1, 8)).toBe(1);
  });
  it('mergeBest keeps the best score and stars per stage', () => {
    const a = mergeBest(undefined, 100, 1, 2);
    expect(a.newBest).toBe(true);
    const b = mergeBest(a.record, 80, 1, 3);
    expect(b.newBest).toBe(false);
    expect(b.record.score).toBe(100);
    expect(b.record.stars['1']).toBe(3);
  });
});

describe('stage duration', () => {
  it('level 1 lasts 60-75 s and later levels ramp inside 75-120 s', () => {
    const d = STAGES.map(stageDurationSec);
    expect(d[0]).toBeGreaterThanOrEqual(60);
    expect(d[0]).toBeLessThanOrEqual(75);
    for (let i = 1; i < d.length; i += 1) {
      expect(d[i]).toBeGreaterThanOrEqual(75);
      expect(d[i]).toBeLessThanOrEqual(120);
      expect(d[i]).toBeGreaterThanOrEqual(d[i - 1]);
    }
  });
});
