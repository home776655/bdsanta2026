import { describe, expect, it } from 'vitest';
import {
  LEVELS, WORLD_W, applyDrag, bugHp, comboMultiplier, formationSlots, formationSpeed, livesForLevel,
  mergeBestScore, parScore, shipBounds, shouldDropPowerUp, starsFromScore, stepFormation, worldHeightFor,
} from './bugLogic';

describe('levels', () => {
  it('has 5 levels, bosses on 3 and 5', () => {
    expect(LEVELS).toHaveLength(5);
    expect(LEVELS.filter((l) => l.boss).map((l) => l.level)).toEqual([3, 5]);
  });
  it('builds slots inside the world', () => {
    for (const l of LEVELS) for (const s of formationSlots(l.level)) {
      expect(s.x).toBeGreaterThan(0);
      expect(s.x).toBeLessThan(WORLD_W);
    }
    expect(formationSlots(1)).toHaveLength(18);
    expect(formationSlots(3)).toHaveLength(0);
  });
  it('hp rules', () => {
    expect(bugHp('MemLeak', 1)).toBe(2);
    expect(bugHp('NullPtr', 1)).toBe(1);
    expect(bugHp('NullPtr', 2)).toBe(2);
    expect(bugHp('MemLeak', 2)).toBe(3);
    expect(bugHp('Heisenbug', 4)).toBe(3);
  });
  it('gives +1 life on boss levels', () => {
    expect(livesForLevel(1)).toBe(3);
    expect(livesForLevel(3)).toBe(4);
    expect(livesForLevel(5)).toBe(4);
  });
});

describe('score and stars', () => {
  it('par of level 1', () => {
    expect(parScore(1)).toBe(6 * 15 + 12 * 10);
  });
  it('combo steps', () => {
    expect([0, 3, 4, 8, 9, 30].map(comboMultiplier)).toEqual([1, 1, 2, 2, 3, 3]);
  });
  it('stars by score', () => {
    const par = parScore(2);
    expect(starsFromScore(2, par)).toBe(1);
    expect(starsFromScore(2, par * 1.9)).toBe(2);
    expect(starsFromScore(2, par * 2.5)).toBe(3);
  });
  it('keeps the best', () => {
    expect(mergeBestScore(undefined, 100, 1)).toEqual({ record: { score: 100, stars: 1 }, newBest: true });
    expect(mergeBestScore({ score: 200, stars: 3 }, 100, 1)).toEqual({ record: { score: 200, stars: 3 }, newBest: false });
    expect(mergeBestScore({ score: 100, stars: 3 }, 150, 2).record).toEqual({ score: 150, stars: 3 });
  });
});

describe('movement', () => {
  it('drags relatively and clamps', () => {
    const b = shipBounds(480);
    expect(applyDrag({ x: 100, y: 400 }, 10, -20, 1.5, b)).toEqual({ x: 115, y: 370 });
    expect(applyDrag({ x: 300, y: 400 }, 100, 100, 1, b)).toEqual({ x: b.maxX, y: b.maxY });
    expect(applyDrag({ x: 20, y: 300 }, -100, -500, 1, b)).toEqual({ x: b.minX, y: b.minY });
  });
  it('world height clamps', () => {
    expect(worldHeightFor(390, 450)).toBe(380);
    expect(worldHeightFor(100, 1000)).toBe(640);
    expect(worldHeightFor(0, 0)).toBe(480);
  });
});

describe('formation', () => {
  it('bounces and steps down, capped', () => {
    let st = { fx: 0, fy: 0, dir: 1 as 1 | -1 };
    st = stepFormation(st, 26, 294, 100, 1, 20);
    expect(st.dir).toBe(-1);
    expect(st.fy).toBe(8);
    for (let i = 0; i < 10; i += 1) st = { ...stepFormation({ ...st, dir: 1 }, 26, 294, 100, 1, 20) };
    expect(st.fy).toBe(20);
  });
  it('speeds up when thin', () => {
    expect(formationSpeed(1, 2, 18)).toBeGreaterThan(formationSpeed(1, 18, 18));
  });
});

describe('drops', () => {
  it('is guaranteed after 14 kills', () => {
    expect(shouldDropPowerUp(0.9, 14)).toBe(true);
    expect(shouldDropPowerUp(0.9, 3)).toBe(false);
    expect(shouldDropPowerUp(0.01, 0)).toBe(true);
  });
});
