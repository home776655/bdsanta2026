import { describe, expect, it } from 'vitest';
import {
  BIT_OPS,
  HEX_LEVELS,
  bitDiff,
  computeStars,
  mergeBestMoves,
  opsForWorld,
  solve,
  solveLevel,
} from './hexCalmLogic';

describe('hexcalm levels', () => {
  it('has 12 levels, 4 per world, unique ids', () => {
    expect(HEX_LEVELS).toHaveLength(12);
    expect(new Set(HEX_LEVELS.map((l) => l.id)).size).toBe(12);
    for (const w of [1, 2, 3] as const) {
      expect(HEX_LEVELS.filter((l) => l.world === w)).toHaveLength(4);
    }
  });

  it('every level is solvable within par using only its unlocked ops', () => {
    for (const l of HEX_LEVELS) {
      const path = solveLevel(l);
      expect(path, l.id).not.toBeNull();
      expect(path!.length, l.id).toBeLessThanOrEqual(l.parMoves);
      expect(path!.length, `${l.id} par is tight`).toBe(l.parMoves);
      for (const s of path!) {
        if (!s.move.startsWith('b')) {
          const op = BIT_OPS.find((o) => o.id === s.move)!;
          expect(op.world, `${l.id} uses ${op.id}`).toBeLessThanOrEqual(l.world);
        }
      }
    }
  });

  it('par grows with the worlds', () => {
    const avg = (w: number) => {
      const ls = HEX_LEVELS.filter((l) => l.world === w);
      return ls.reduce((a, l) => a + l.parMoves, 0) / ls.length;
    };
    expect(avg(2)).toBeGreaterThan(avg(1));
    expect(avg(3)).toBeGreaterThanOrEqual(avg(2));
  });

  it('unlocks ops per world', () => {
    expect(opsForWorld(1).map((o) => o.id)).toEqual(['xor-0f', 'xor-55', 'not']);
    expect(opsForWorld(2).some((o) => o.id === 'lshift')).toBe(true);
    expect(opsForWorld(2).some((o) => o.id === 'rol')).toBe(false);
    expect(opsForWorld(3).some((o) => o.id === 'rol')).toBe(true);
  });

  it('locked bit is never toggled by the solver', () => {
    expect(solve(0x00, 0x80, 1, 7)?.some((s) => s.move === 'b7')).toBe(false);
  });
});

describe('hexcalm helpers', () => {
  it('stars from moves vs par', () => {
    expect(computeStars(3, 3)).toBe(3);
    expect(computeStars(5, 3)).toBe(2);
    expect(computeStars(6, 3)).toBe(1);
  });
  it('bitDiff counts differing bits', () => {
    expect(bitDiff(0xff, 0x0f)).toBe(4);
    expect(bitDiff(0x12, 0x12)).toBe(0);
  });
  it('mergeBestMoves keeps the fewest moves and best stars', () => {
    expect(mergeBestMoves(undefined, 5, 2).newBest).toBe(true);
    const a = mergeBestMoves({ moves: 5, stars: 2 }, 3, 3);
    expect(a.record).toEqual({ moves: 3, stars: 3 });
    const b = mergeBestMoves({ moves: 3, stars: 3 }, 6, 1);
    expect(b.newBest).toBe(false);
    expect(b.record).toEqual({ moves: 3, stars: 3 });
  });
});
