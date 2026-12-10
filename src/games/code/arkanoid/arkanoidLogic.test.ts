import { describe, expect, it } from 'vitest';
import {
  AUTO_LAUNCH_SEC,
  MAX_LIVES,
  WORLD_W,
  buildLevel,
  circleCircleHit,
  circleRectHit,
  crackStage,
  dragPaddle,
  isTap,
  livesAfterClear,
  mergeBestScore,
  normalizeVelocity,
  paddleBounce,
  reflect,
  starsForLevel,
  stepDockTimer,
} from './arkanoidLogic';

describe('levels', () => {
  it('builds 5 non-empty levels inside the field without overlaps', () => {
    for (let l = 1; l <= 5; l += 1) {
      const b = buildLevel(l);
      expect(b.length).toBeGreaterThan(8);
      for (const k of b) {
        expect(k.x).toBeGreaterThanOrEqual(0);
        expect(k.x + k.w).toBeLessThanOrEqual(WORLD_W);
      }
      for (let i = 0; i < b.length; i += 1) {
        for (let j = i + 1; j < b.length; j += 1) {
          const a = b[i];
          const c = b[j];
          const ov = a.x < c.x + c.w && c.x < a.x + a.w && a.y < c.y + c.h && c.y < a.y + a.h;
          expect(ov).toBe(false);
        }
      }
    }
  });
  it('level 5 has a core', () => {
    expect(buildLevel(5).some((b) => b.kind === 'Core')).toBe(true);
  });
});

describe('lives and stars', () => {
  it('adds one life on clear, max 5', () => {
    expect(livesAfterClear(3)).toBe(4);
    expect(livesAfterClear(MAX_LIVES)).toBe(MAX_LIVES);
  });
  it('stars by time, capped by lost lives', () => {
    expect(starsForLevel(1, 30, 0)).toBe(3);
    expect(starsForLevel(1, 100, 0)).toBe(2);
    expect(starsForLevel(1, 200, 0)).toBe(1);
    expect(starsForLevel(1, 30, 2)).toBe(2);
  });
  it('merges best score', () => {
    expect(mergeBestScore(undefined, 100)).toEqual({ best: 100, newBest: true });
    expect(mergeBestScore(500, 100)).toEqual({ best: 500, newBest: false });
  });
});

describe('collisions', () => {
  it('hits the top face of a rect', () => {
    const h = circleRectHit(50, 8, 6, 40, 10, 30, 20);
    expect(h).not.toBeNull();
    expect(h!.ny).toBe(-1);
  });
  it('misses far away', () => {
    expect(circleRectHit(0, 0, 5, 40, 40, 10, 10)).toBeNull();
  });
  it('circle-circle normal points to the ball', () => {
    const h = circleCircleHit(7, 0, 3, 0, 0, 5)!;
    expect(h.nx).toBeCloseTo(1);
  });
  it('reflects only when approaching', () => {
    expect(reflect(0, -10, 0, -1)).toEqual({ vx: 0, vy: -10 });
    expect(reflect(3, 10, 0, -1)).toEqual({ vx: 3, vy: -10 });
  });
  it('keeps speed and avoids flat trajectories', () => {
    const v = normalizeVelocity(300, 5, 300);
    expect(Math.hypot(v.vx, v.vy)).toBeCloseTo(300);
    expect(Math.abs(v.vy)).toBeGreaterThan(90);
  });
  it('paddle bounce goes up and steers by offset', () => {
    const c = paddleBounce(0, 300);
    expect(c.vy).toBeCloseTo(-300);
    expect(paddleBounce(1, 300).vx).toBeGreaterThan(0);
    expect(paddleBounce(-1, 300).vx).toBeLessThan(0);
    expect(paddleBounce(1, 300).vy).toBeLessThan(0);
  });
});

describe('controls', () => {
  it('relative drag moves by delta and clamps', () => {
    expect(dragPaddle(100, 20, 80)).toBe(120);
    expect(dragPaddle(100, -500, 80)).toBe(44);
    expect(dragPaddle(100, 900, 80)).toBe(WORLD_W - 44);
  });
  it('auto-launches after 1.5 s docked', () => {
    let t = 0;
    let launched = false;
    for (let i = 0; i < 20; i += 1) {
      const r = stepDockTimer(t, true, 0.1);
      t = r.timer;
      if (r.launch) {
        launched = true;
        expect(i * 0.1 + 0.1).toBeGreaterThanOrEqual(AUTO_LAUNCH_SEC - 1e-9);
        break;
      }
    }
    expect(launched).toBe(true);
    expect(stepDockTimer(1, false, 0.1)).toEqual({ timer: 0, launch: false });
  });
  it('tap detection', () => {
    expect(isTap(2, 120)).toBe(true);
    expect(isTap(30, 120)).toBe(false);
    expect(isTap(2, 900)).toBe(false);
  });
  it('crack stages', () => {
    expect(crackStage(1, 1)).toBe(0);
    expect(crackStage(2, 2)).toBe(0);
    expect(crackStage(1, 2)).toBe(1);
    expect(crackStage(2, 8)).toBe(2);
  });
});
