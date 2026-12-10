import { describe, expect, it } from 'vitest';
import { createSim, getHoleSpec, startSimPlay, type MissionLevel, type SimInput } from '../gargantuaSim';
import { setSlingshotAim, updateSlingshot } from './slingshot';

const idle: SimInput = { x: 0, y: 0, actionA: false, actionB: false, justPressedA: false, justPressedB: false };

interface ShotResult {
  collected: number;
  total: number;
  horizon: boolean;
}

function shoot(level: MissionLevel, angle: number, power: number): ShotResult {
  const sim = createSim('slingshot', level);
  startSimPlay(sim);
  setSlingshotAim(sim, angle, power);
  const events: never[] = [];
  updateSlingshot(sim, { ...idle, justPressedA: true }, 0.016, events);
  let horizon = false;
  for (let i = 0; i < 700 && sim.m4SubState === 'flying' && sim.phase === 'playing'; i += 1) {
    updateSlingshot(sim, idle, 0.016, events);
  }
  if (sim.phase === 'lost' && sim.loseReasonOverride?.includes('spaghettificazione')) horizon = true;
  const collected = sim.m4Buoys.filter((b) => b.collected).length;
  return { collected, total: sim.m4Buoys.length, horizon };
}

function sweep(level: MissionLevel) {
  let n = 0;
  let win = 0;
  let any = 0;
  let hor = 0;
  for (let a = -82; a <= 82; a += 2) {
    for (let p = 22; p <= 100; p += 4) {
      n += 1;
      const r = shoot(level, a, p);
      if (r.horizon) hor += 1;
      if (r.collected > 0) any += 1;
      if (r.collected === r.total && !r.horizon) win += 1;
    }
  }
  return { n, win: win / n, any: any / n, hor: hor / n };
}

describe('slingshot winnability (reachable aim range: angle -82..82, power 22..100)', () => {
  // Measured (2 deg x 4 % grid): L1 6.7%, L2 2.3%, L3 1.7% winning. Floors keep a margin.
  const min: Record<number, number> = { 1: 0.05, 2: 0.015, 3: 0.012 };
  for (const level of [1, 2, 3] as MissionLevel[]) {
    it(`level ${level}`, () => {
      const s = sweep(level);
      const hole = getHoleSpec(level);
      const d = shoot(level, hole.defaultAngle, hole.defaultPower);
      console.log(`L${level}`, JSON.stringify(s), 'default', JSON.stringify(d));
      expect(s.win).toBeGreaterThanOrEqual(min[level]);
      expect(s.any).toBeGreaterThan(s.win);
      expect(d.horizon).toBe(false);
      expect(d.collected).toBeGreaterThanOrEqual(level === 1 ? 1 : 0);
    });
  }
});
