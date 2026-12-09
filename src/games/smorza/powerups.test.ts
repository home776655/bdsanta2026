import { describe, expect, it } from 'vitest';
import {
  BOSS_FIRST_M,
  BOSS_INTERVAL_M,
  DROP_MULT,
  GAIN_MULT,
  LOWPASS_SPEED_FACTOR,
  POWER_DEFS,
  activatePower,
  activeList,
  createBossState,
  createPowerState,
  isBossPatternFair,
  magnetPull,
  nextPowerDistance,
  onBossRowCleared,
  resolveHit,
  rollPickup,
  shouldStartBoss,
  startBoss,
  streakMultiplier,
  streakTier,
  tickPowers,
  totalMultiplier,
  worldSpeedFactor,
} from './powerups';

const seq = (...v: number[]) => {
  let i = 0;
  return () => v[i++ % v.length];
};

describe('power timers', () => {
  it('activates with the full duration and expires', () => {
    const s = createPowerState();
    activatePower(s, 'magnet');
    expect(s.magnet).toBe(POWER_DEFS.magnet.duration);
    expect(tickPowers(s, 3)).toEqual([]);
    expect(s.magnet).toBeCloseTo(POWER_DEFS.magnet.duration - 3);
    expect(tickPowers(s, 99)).toEqual(['magnet']);
    expect(s.magnet).toBe(0);
    expect(tickPowers(s, 1)).toEqual([]);
  });

  it('refreshes the timer when picked again', () => {
    const s = createPowerState();
    activatePower(s, 'gain');
    tickPowers(s, 5);
    activatePower(s, 'gain');
    expect(s.gain).toBe(POWER_DEFS.gain.duration);
  });

  it('lists active powers in HUD order', () => {
    const s = createPowerState();
    activatePower(s, 'gain');
    activatePower(s, 'bypass');
    expect(activeList(s).map((a) => a.kind)).toEqual(['bypass', 'gain']);
  });

  it('LOW-PASS slows the world', () => {
    const s = createPowerState();
    expect(worldSpeedFactor(s)).toBe(1);
    activatePower(s, 'lowpass');
    expect(worldSpeedFactor(s)).toBe(LOWPASS_SPEED_FACTOR);
  });
});

describe('streak and multipliers', () => {
  it('raises the tier every 4 pickups, capped at x3', () => {
    expect(streakMultiplier(0)).toBe(1);
    expect(streakMultiplier(3)).toBe(1);
    expect(streakMultiplier(4)).toBe(1.5);
    expect(streakMultiplier(8)).toBe(2);
    expect(streakMultiplier(12)).toBe(2.5);
    expect(streakMultiplier(16)).toBe(3);
    expect(streakMultiplier(400)).toBe(3);
    expect(streakTier(4).name).toBe('GROOVE');
  });

  it('multiplies streak, GAIN and DROP', () => {
    const s = createPowerState();
    expect(totalMultiplier(s, 0)).toBe(1);
    activatePower(s, 'gain');
    expect(totalMultiplier(s, 0)).toBe(GAIN_MULT);
    activatePower(s, 'drop');
    expect(totalMultiplier(s, 8)).toBe(2 * GAIN_MULT * DROP_MULT);
  });
});

describe('hit resolution', () => {
  it('dies without power', () => {
    expect(resolveHit(createPowerState())).toBe('dead');
  });
  it('shield absorbs exactly one hit', () => {
    const s = createPowerState();
    activatePower(s, 'shield');
    expect(resolveHit(s)).toBe('shield');
    expect(s.shield).toBe(0);
    expect(resolveHit(s)).toBe('dead');
  });
  it('bypass smashes and keeps the shield', () => {
    const s = createPowerState();
    activatePower(s, 'bypass');
    activatePower(s, 'shield');
    expect(resolveHit(s)).toBe('smash');
    expect(s.shield).toBeGreaterThan(0);
  });
});

describe('pickup spawning', () => {
  it('schedules the next pickup 170..290 m ahead', () => {
    expect(nextPowerDistance(100, () => 0)).toBe(270);
    expect(nextPowerDistance(100, () => 1)).toBe(390);
  });
  it('rolls only pickups that are not active, never bypass/drop', () => {
    const s = createPowerState();
    const seen = new Set<string>();
    for (let i = 0; i < 40; i += 1) seen.add(rollPickup(s, () => i / 40) as string);
    expect(seen).toEqual(new Set(['shield', 'magnet', 'lowpass', 'gain']));
    activatePower(s, 'shield');
    activatePower(s, 'magnet');
    activatePower(s, 'lowpass');
    expect(rollPickup(s, () => 0.5)).toBe('gain');
    activatePower(s, 'gain');
    expect(rollPickup(s, () => 0.5)).toBeNull();
  });
});

describe('magnet', () => {
  it('pulls near collectibles toward the bird and ignores far ones', () => {
    const near = magnetPull(2.6, 1, -10, 0, 1.05, 0.1);
    expect(near.x).toBeLessThan(2.6);
    expect(near.x).toBeGreaterThan(0);
    expect(magnetPull(2.6, 1, -60, 0, 1.05, 0.1)).toEqual({ x: 2.6, y: 1 });
  });
});

describe('boss wave', () => {
  it('starts at the first distance, only when not busy', () => {
    const b = createBossState();
    expect(shouldStartBoss(b, BOSS_FIRST_M - 1)).toBe(false);
    expect(shouldStartBoss(b, BOSS_FIRST_M)).toBe(true);
    expect(shouldStartBoss(b, BOSS_FIRST_M, true)).toBe(false);
  });

  it('builds a fair pattern that grows with each boss', () => {
    const b = createBossState();
    const rows = startBoss(b, seq(0.1, 0.9, 0.1, 0.9, 0.9, 0.1));
    expect(rows).toHaveLength(3);
    expect(isBossPatternFair(rows)).toBe(true);
    expect(rows.map((r) => r.zOffset)).toEqual([0, 17, 34]);
    for (let n = 0; n < 6; n += 1) {
      const b2 = createBossState();
      b2.count = n;
      expect(startBoss(b2, Math.random).length).toBe(Math.min(6, 3 + n));
    }
  });

  it('detects an unfair pattern', () => {
    expect(isBossPatternFair([{ openLane: -1, zOffset: 0 }, { openLane: 1, zOffset: 17 }])).toBe(false);
    expect(isBossPatternFair([])).toBe(false);
  });

  it('every generated pattern is fair', () => {
    for (let i = 0; i < 200; i += 1) {
      const b = createBossState();
      b.count = i % 5;
      expect(isBossPatternFair(startBoss(b, Math.random))).toBe(true);
    }
  });

  it('fires THE DROP when the last row is cleared and schedules the next boss', () => {
    const b = createBossState();
    startBoss(b, () => 0.5);
    expect(shouldStartBoss(b, 99999)).toBe(false);
    expect(onBossRowCleared(b)).toBe(false);
    expect(onBossRowCleared(b)).toBe(false);
    expect(onBossRowCleared(b)).toBe(true);
    expect(b.active).toBe(false);
    expect(b.nextAt).toBe(BOSS_FIRST_M + BOSS_INTERVAL_M);
    expect(onBossRowCleared(b)).toBe(false);
  });
});
