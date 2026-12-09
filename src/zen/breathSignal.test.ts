import { describe, expect, it } from 'vitest';
import { computeBreathSignal } from './breathSignal';
import zen from '../data/zenSessions.json';

const P = (inhaleSec: number, holdSec: number, exhaleSec: number, restSec = 0) => ({
  inhaleSec,
  holdSec,
  exhaleSec,
  restSec,
});

const PATTERNS = [P(4, 2, 6), P(4, 4, 6), P(4, 2, 7), P(4, 2, 6, 2), P(4, 4, 8)];

describe('computeBreathSignal', () => {
  it('walks inhale/hold/exhale/rest for 4-2-6-2 with the right level and flow', () => {
    const p = P(4, 2, 6, 2);
    const at = (t: number) => computeBreathSignal(p, t);
    expect(at(0)).toMatchObject({ phase: 'inhale', level: 0, flow: 0 });
    expect(at(2).level).toBeCloseTo(0.5, 6);
    expect(at(2).flow).toBeCloseTo(1, 6);
    expect(at(3.999).level).toBeGreaterThan(0.999);
    expect(at(4)).toMatchObject({ phase: 'hold', level: 1, flow: 0 });
    expect(at(5.9)).toMatchObject({ phase: 'hold', level: 1, flow: 0 });
    expect(at(6)).toMatchObject({ phase: 'exhale', level: 1 });
    expect(at(9).level).toBeCloseTo(0.5, 6);
    expect(at(9).flow).toBeCloseTo(-1, 6);
    expect(at(12)).toMatchObject({ phase: 'rest', level: 0, flow: 0 });
    expect(at(13.9)).toMatchObject({ phase: 'rest', level: 0, flow: 0 });
    expect(at(14)).toMatchObject({ phase: 'inhale', level: 0 });
  });

  it('has phase boundaries at the cumulative durations for every session pattern', () => {
    for (const p of PATTERNS) {
      const t1 = p.inhaleSec;
      const t2 = t1 + p.holdSec;
      const t3 = t2 + p.exhaleSec;
      expect(computeBreathSignal(p, t1 - 1e-3).phase).toBe('inhale');
      expect(computeBreathSignal(p, t1).phase).toBe('hold');
      expect(computeBreathSignal(p, t2).phase).toBe('exhale');
      if (p.restSec > 0) {
        expect(computeBreathSignal(p, t3).phase).toBe('rest');
        expect(computeBreathSignal(p, t3 + p.restSec).phase).toBe('inhale');
      } else {
        expect(computeBreathSignal(p, t3).phase).toBe('inhale');
      }
    }
  });

  it('keeps level continuous at every boundary and across the loop (all patterns)', () => {
    const sessions = (zen as Array<{ breath: ReturnType<typeof P> }>).map((s) => s.breath);
    for (const p of [...PATTERNS, ...sessions]) {
      const cycle = p.inhaleSec + p.holdSec + p.exhaleSec + p.restSec;
      let prev = computeBreathSignal(p, 0);
      const dt = 1 / 120;
      // max per-step change of a sine ease is pi/2 * dt / shortest ramp
      const maxStep = (Math.PI / 2) * dt / Math.min(p.inhaleSec, p.exhaleSec) * 1.05 + 1e-9;
      for (let t = dt; t < cycle * 2; t += dt) {
        const cur = computeBreathSignal(p, t);
        expect(Math.abs(cur.level - prev.level)).toBeLessThanOrEqual(maxStep);
        expect(Math.abs(cur.flow - prev.flow)).toBeLessThan(0.2);
        prev = cur;
      }
    }
  });

  it('is monotonic up on inhale and down on exhale, bounded 0..1', () => {
    const p = P(4, 2, 6, 2);
    let prev = 0;
    for (let t = 0; t <= 4; t += 0.05) {
      const l = computeBreathSignal(p, t).level;
      expect(l).toBeGreaterThanOrEqual(prev - 1e-12);
      expect(l).toBeLessThanOrEqual(1);
      prev = l;
    }
    for (let t = 6; t <= 12; t += 0.05) {
      const l = computeBreathSignal(p, t).level;
      expect(l).toBeLessThanOrEqual(prev + 1e-12);
      expect(l).toBeGreaterThanOrEqual(0);
      prev = l;
    }
  });

  it('survives bad input and an empty pattern', () => {
    expect(computeBreathSignal(P(4, 2, 6), NaN).level).toBe(0);
    expect(computeBreathSignal(P(0, 0, 0), 3).phase).toBe('inhale');
  });
});
