import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSim, startSimPlay, type MissionLevel, type SimInput } from '../gargantuaSim';
import { updateMiller } from './miller';

const base: SimInput = { x: 0, y: 0, actionA: false, actionB: false, justPressedA: false, justPressedB: false };

/** Simple bot: burns about half of the time (hold when low or wave close), no steering. Returns seconds to win. */
function play(level: MissionLevel): { t: number; won: boolean } {
  const sim = createSim('miller', level);
  startSimPlay(sim);
  sim.m2Hull = 999; // the bot does not dodge: measure the pace only
  const dt = 1 / 60;
  const events: never[] = [];
  let t = 0;
  while (sim.phase === 'playing' && t < 400) {
    const burn = sim.m2WaveDistance < 11 || Math.floor(t * 0.8) % 2 === 0;
    updateMiller(sim, { ...base, actionA: burn, justPressedB: sim.m2Fuel <= 45 && !sim.m2Staged }, dt, events);
    t += dt;
  }
  return { t, won: sim.phase !== 'playing' && sim.phase !== 'lost' };
}

/** Seeded PRNG (mulberry32) so the pacing test does not depend on Math.random luck. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('miller pacing', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random').mockImplementation(seeded(20261210));
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('level 1 lasts at least 60 s and levels get longer/harder', () => {
    const t = [1, 2, 3].map((l) => play(l as MissionLevel).t);
    expect(t[0]).toBeGreaterThan(60);
    expect(t[1]).toBeGreaterThanOrEqual(t[0]!);
    expect(t[2]).toBeGreaterThanOrEqual(t[1]!);
  });

  it('left input moves the Ranger to negative x (screen left for the straight rear camera)', () => {
    const sim = createSim('miller', 1);
    startSimPlay(sim);
    for (let i = 0; i < 30; i += 1) updateMiller(sim, { ...base, x: -1 }, 1 / 60, []);
    expect(sim.m2X).toBeLessThan(-0.2);
  });
});
