import { describe, expect, it } from 'vitest';
import { createSim, startSimPlay, type MissionLevel, type SimInput } from '../gargantuaSim';
import { getMannPacing, setMannTurretAim, updateMann } from './mann';

const idle: SimInput = { x: 0, y: 0, actionA: false, actionB: false, justPressedA: false, justPressedB: false };

/** Perfect bot: aims at the nearest block (with lead) and fires. Returns the win time in seconds (or null). */
function winTime(level: MissionLevel): { t: number | null; hull: number } {
  const sim = createSim('mann', level);
  startSimPlay(sim);
  const dt = 1 / 60;
  const events: never[] = [];
  for (let i = 0; i < 60 * 400 && sim.phase === 'playing'; i += 1) {
    let best = null as (typeof sim.m3Blocks)[number] | null;
    let bd = Infinity;
    for (const b of sim.m3Blocks) {
      const d = Math.hypot(b.x, b.y - 1.4, b.z);
      if (d < bd) { bd = d; best = b; }
    }
    if (best) {
      const lt = bd / 27;
      const tx = best.x + best.vx * lt;
      const ty = best.y + best.vy * lt - 0.5 * 2 * lt * lt;
      const tz = best.z + best.vz * lt;
      const dx = tx;
      const dy = ty - 1.38;
      const dz = tz - 0.1;
      const yaw = Math.atan2(dx, -dz);
      const pitch = Math.asin(dy / Math.hypot(dx, dy, dz));
      setMannTurretAim(sim, yaw, pitch);
    }
    updateMann(sim, { ...idle, actionA: !!best }, dt, events);
    sim.time += dt;
    if ((sim.phase as string) === 'winning') return { t: sim.time, hull: sim.m3Hull };
  }
  return { t: null, hull: sim.m3Hull };
}

describe('mann pacing', () => {
  it('ramps spawn rate, speed and concurrency over L1-L3', () => {
    const p = [1, 2, 3].map((l) => getMannPacing(l));
    for (let i = 1; i < 3; i += 1) {
      expect(p[i]!.spawnBase).toBeLessThan(p[i - 1]!.spawnBase);
      expect(p[i]!.spawnMin).toBeLessThan(p[i - 1]!.spawnMin);
      expect(p[i]!.speed).toBeGreaterThan(p[i - 1]!.speed);
      expect(p[i]!.maxConcurrent).toBeGreaterThanOrEqual(p[i - 1]!.maxConcurrent);
      expect(p[i]!.dualChance).toBeGreaterThan(p[i - 1]!.dualChance);
    }
  });

  it('level 1 lasts at least 60 s even for a perfect player', () => {
    const r = winTime(1);
    expect(r.t).not.toBeNull();
    expect(r.t!).toBeGreaterThanOrEqual(60);
    expect(r.t!).toBeLessThanOrEqual(85);
  });
});
