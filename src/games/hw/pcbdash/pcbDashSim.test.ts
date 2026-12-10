import { describe, expect, it } from 'vitest';
import { simulate } from './pcbDashSim';

describe('level duration (bot x1.2 = good player)', () => {
  const sizes: [number, number][] = [[14, 18], [15, 20], [13, 17], [16, 22]];
  it('every level is winnable and not too short', () => {
    for (const [c, r] of sizes) {
      for (let lv = 1; lv <= 5; lv += 1) {
        const x = simulate(lv, c, r);
        expect(x.won, `${c}x${r} L${lv}`).toBe(true);
        expect(x.seconds, `${c}x${r} L${lv} ${x.seconds.toFixed(0)}s`).toBeGreaterThanOrEqual(50);
        expect(x.seconds, `${c}x${r} L${lv} ${x.seconds.toFixed(0)}s`).toBeLessThanOrEqual(135);
      }
    }
  });
});
