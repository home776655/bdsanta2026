import { describe, expect, it } from 'vitest';
import { MULTIPLIER, rollOutcome, type Outcome } from './engine';

const seeded = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const mid = (o: Outcome) => o.grid.map((c) => c[1]);

describe('rollOutcome', () => {
  it('always returns a 3x3 grid and a text', () => {
    const rng = seeded(11);
    let recent: string[] = [];
    for (let i = 0; i < 400; i++) {
      const r = rollOutcome(rng, recent);
      recent = r.recent;
      expect(r.outcome.grid).toHaveLength(3);
      r.outcome.grid.forEach((c) => expect(c).toHaveLength(3));
      expect(r.outcome.title.length).toBeGreaterThan(0);
      expect(r.outcome.multiplier).toBe(MULTIPLIER[r.outcome.kind]);
    }
  });
  it('jackpot is 3 logos on the payline', () => {
    const o = rollOutcome(() => 0.0).outcome;
    expect(o.kind).toBe('jackpot');
    expect(mid(o)).toEqual(['two', 'two', 'two']);
  });
  it('near miss shows two logos and a tease under or over the third', () => {
    const o = rollOutcome(() => 0.4).outcome;
    expect(o.kind).toBe('near');
    expect(mid(o).slice(0, 2)).toEqual(['two', 'two']);
    expect(mid(o)[2]).not.toBe('two');
    expect(o.grid[2][0]).toBe('two');
  });
  it('rerun refunds and respins; bonus titles mean 2 weeks', () => {
    const rerun = rollOutcome(() => 0.18).outcome;
    expect(rerun.kind).toBe('rerun');
    expect(rerun.respin).toBe(true);
    expect(rollOutcome(() => 0.11).outcome.title).toMatch(/Scope creep/);
    expect(rollOutcome(() => 0.15).outcome.title).toMatch(/2 settimane/);
  });
  it('plain spins never show a payline win', () => {
    const o = rollOutcome(() => 0.9).outcome;
    expect(o.kind).toBe('plain');
    expect(new Set(mid(o)).size).toBe(3);
  });
  it('the long run return stays below the bet', () => {
    const rng = seeded(5);
    let back = 0;
    const n = 20000;
    for (let i = 0; i < n; i++) back += rollOutcome(rng).outcome.multiplier;
    expect(back / n).toBeLessThan(1.05);
    expect(back / n).toBeGreaterThan(0.8);
  });
});
