import { describe, expect, it } from 'vitest';
import { WORLD_W, brickMotion, buildLevel, shouldDropCapsule } from './arkanoidLogic';
import { medianDuration } from './arkanoidSim';

describe('level duration (good player, power-ups on)', () => {
  const med: number[] = [];
  it('level 1 lasts about a minute, later levels ramp up to ~2 minutes', () => {
    for (let l = 1; l <= 5; l += 1) med.push(medianDuration(l, 15));
    expect(med[0]).toBeGreaterThanOrEqual(55);
    expect(med[0]).toBeLessThanOrEqual(80);
    for (let l = 2; l <= 5; l += 1) {
      expect(med[l - 1]).toBeGreaterThanOrEqual(75);
      expect(med[l - 1]).toBeLessThanOrEqual(125);
    }
    expect(med[4]).toBeGreaterThanOrEqual(med[1]);
  }, 60000);
  it('moving bricks stay inside the walls', () => {
    for (let l = 1; l <= 5; l += 1) {
      for (const b of buildLevel(l)) {
        if (!b.move) continue;
        for (let t = 0; t < b.move.period; t += 0.1) {
          const m = brickMotion(b.move, t);
          expect(b.x + m.dx).toBeGreaterThanOrEqual(4);
          expect(b.x + b.w + m.dx).toBeLessThanOrEqual(WORLD_W - 4);
        }
      }
    }
  });
  it('capsules drop one at a time and not during a boost', () => {
    expect(shouldDropCapsule(0.01, 0, 0)).toBe(true);
    expect(shouldDropCapsule(0.01, 1, 0)).toBe(false);
    expect(shouldDropCapsule(0.01, 0, 1)).toBe(false);
    expect(shouldDropCapsule(0.5, 0, 0)).toBe(false);
  });
});
