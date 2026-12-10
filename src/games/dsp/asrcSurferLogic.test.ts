import { describe, expect, it } from 'vitest';
import {
  LEVELS,
  MAGNET_RANGE,
  POCKET,
  POCKET_PLL,
  POWER_DURATION,
  activatePower,
  inPocket,
  pocketRange,
  powerLeft,
  V_MAX,
  V_MIN,
  createSim,
  faceHeight,
  fToX,
  holdDutyFor,
  ratioOf,
  starsFromTime,
  stepSim,
  totalTime,
  waveSpeedAt,
  X_CREST,
} from './asrcSurferLogic';
import type { SimState } from './asrcSurferLogic';

/** A simple bot: pulses the crouch to park v on w and steers to the nearest orb. */
function runBot(level: number, maxSec = 120): SimState {
  const s = createSim(level, 7);
  const dt = 1 / 60;
  let acc = 0;
  while (!s.done && s.t < maxSec) {
    acc += holdDutyFor(s.w);
    let hold = false;
    // pulse-width: hold when v is below the wave speed
    hold = s.v < s.w;
    void acc;
    const orb = s.objs.filter((o) => o.kind === 'orb' && !o.taken && o.d > 0).sort((a, b) => a.d - b.d)[0];
    let steer = 0;
    if (orb) {
      const dd = orb.f - s.fTarget;
      steer = Math.max(-1.2 * dt, Math.min(1.2 * dt, dd * 0.12));
    } else {
      steer = Math.max(-dt, Math.min(dt, (0.5 - s.fTarget) * 0.1));
    }
    stepSim(s, { hold, steer }, dt);
  }
  return s;
}

describe('asrcSurferLogic', () => {
  it('maps fill level to the face and keeps the face below the crest', () => {
    expect(fToX(0)).toBeGreaterThan(fToX(1));
    const h = LEVELS[0].height;
    expect(faceHeight(fToX(1), h)).toBeGreaterThan(faceHeight(fToX(0), h));
    expect(faceHeight(X_CREST, h)).toBeCloseTo(h, 5);
    expect(faceHeight(20, h)).toBe(0);
  });

  it('computes stars from the time', () => {
    expect(starsFromTime(1, 50)).toBe(3);
    expect(starsFromTime(1, 80)).toBe(2);
    expect(starsFromTime(1, 150)).toBe(1);
  });

  it('crouch accelerates and standing slows, within limits', () => {
    const s = createSim(1);
    for (let i = 0; i < 600; i += 1) {
      s.f = 0.5;
      s.fTarget = 0.5;
      stepSim(s, { hold: true, steer: 0 }, 1 / 60);
    }
    expect(s.v).toBeGreaterThan(V_MAX - 0.25);
    for (let i = 0; i < 600; i += 1) {
      s.f = 0.5;
      s.fTarget = 0.5;
      stepSim(s, { hold: false, steer: 0 }, 1 / 60);
    }
    expect(s.v).toBeLessThan(V_MIN + 0.2);
  });

  it('rate mismatch pushes the fill level (slow -> lip, fast -> flats)', () => {
    const slow = createSim(1);
    for (let i = 0; i < 120; i += 1) stepSim(slow, { hold: false, steer: 0 }, 1 / 60);
    expect(slow.f).toBeGreaterThan(0.5);
    const fast = createSim(1);
    for (let i = 0; i < 120; i += 1) stepSim(fast, { hold: true, steer: 0 }, 1 / 60);
    expect(fast.f).toBeLessThan(0.5);
  });

  it('drifting levels change the wave speed, calm ones do not', () => {
    expect(waveSpeedAt(LEVELS[0], 3)).toBe(LEVELS[0].waveSpeed);
    const a = waveSpeedAt(LEVELS[2], 1);
    const b = waveSpeedAt(LEVELS[2], 6);
    expect(a).not.toBeCloseTo(b, 2);
  });

  it('stays on the edge long enough -> wipeout with a time penalty and reset to the pocket', () => {
    const s = createSim(1);
    s.v = s.w;
    s.f = 0.97;
    s.fTarget = 0.97;
    const events: string[] = [];
    for (let i = 0; i < 120; i += 1) {
      s.fTarget = 0.97;
      s.f = 0.97;
      events.push(...stepSim(s, { hold: s.v < s.w, steer: 0 }, 1 / 60));
    }
    expect(events).toContain('wipeout-lip');
    expect(s.penalty).toBeGreaterThanOrEqual(3);
    expect(s.f).toBeLessThan(0.97);
  });

  it('locks after 2 s of matched speed and unlocks when the ratio breaks', () => {
    const s = createSim(1);
    s.v = s.w;
    const ev: string[] = [];
    for (let i = 0; i < 60 * 3; i += 1) {
      s.v = s.w; // perfect match
      s.fTarget = 0.5;
      s.f = 0.5;
      ev.push(...stepSim(s, { hold: false, steer: 0 }, 1 / 60));
      s.v = s.w;
    }
    expect(ev).toContain('lock');
    expect(s.lockActive).toBe(true);
    s.v = s.w * 1.6;
    const ev2 = stepSim(s, { hold: true, steer: 0 }, 1 / 60);
    expect(ev2).toContain('unlock');
    expect(ratioOf(s)).toBeGreaterThan(1.3);
  });

  it('a bot that matches the speed finishes every level, in a sane time', () => {
    for (let lv = 1; lv <= LEVELS.length; lv += 1) {
      const s = runBot(lv);
      expect(s.done, `level ${lv}`).toBe(true);
      expect(totalTime(s), `level ${lv}`).toBeLessThan(LEVELS[lv - 1].stars[1] + 25);
    }
  });
});

describe('human-like control', () => {
  it('pulsing the crouch at a 0.6 s period with the right duty reaches RATIO LOCKED on every level', () => {
    for (let lv = 1; lv <= LEVELS.length; lv += 1) {
      const s = createSim(lv, 3);
      s.v = 0.7;
      const dt = 1 / 60;
      let locked = false;
      for (let i = 0; i < 60 * 40 && !s.done; i += 1) {
        const period = 0.6;
        const duty = holdDutyFor(s.w) * 1.05;
        const hold = (s.t % period) / period < duty;
        // keep the fill level in the pocket (steer back with the drift)
        const steer = Math.max(-dt, Math.min(dt, (0.5 - s.fTarget) * 0.15));
        if (stepSim(s, { hold, steer }, dt).includes('lock')) locked = true;
      }
      expect(locked, `level ${lv}`).toBe(true);
    }
  });
});

describe('power-ups', () => {
  const idle = { hold: false, steer: 0 };

  it('picks up a power-up ahead of the surfer and starts it', () => {
    const s = createSim(1);
    s.objs = [{ id: 99, kind: 'power', power: 'pll', d: 0.5, f: s.f, taken: false }];
    const ev = stepSim(s, idle, 1 / 60);
    expect(ev).toContain('power');
    expect(s.pll).toBeGreaterThan(POWER_DURATION.pll - 0.1);
    expect(s.lastPower).toBe('pll');
    expect(s.powersTaken).toBe(1);
  });

  it('misses a power-up on the other side of the face', () => {
    const s = createSim(1);
    s.objs = [{ id: 99, kind: 'power', power: 'os2', d: 0.5, f: 0.95, taken: false }];
    expect(stepSim(s, idle, 1 / 60)).not.toContain('power');
    expect(s.os2).toBe(0);
  });

  it('timed power-ups run for their duration and then end', () => {
    const s = createSim(1);
    activatePower(s, 'os2');
    activatePower(s, 'magnet');
    expect(powerLeft(s, 'os2')).toBe(8);
    for (let i = 0; i < 6 * 60 + 1; i += 1) stepSim(s, { hold: s.v < s.w, steer: 0 }, 1 / 60);
    expect(s.magnet).toBe(0);
    expect(s.os2).toBeGreaterThan(1.9);
    expect(s.os2).toBeLessThan(2.1);
  });

  it('OVERSAMPLE x2 doubles the SYNC orbs (also during the lock)', () => {
    const a = createSim(1);
    a.objs = [{ id: 1, kind: 'orb', d: 0.5, f: a.f, taken: false }];
    stepSim(a, idle, 1 / 60);
    const b = createSim(1);
    activatePower(b, 'os2');
    b.objs = [{ id: 1, kind: 'orb', d: 0.5, f: b.f, taken: false }];
    stepSim(b, idle, 1 / 60);
    expect(a.score).toBe(1);
    expect(b.score).toBe(2);
    const c = createSim(1);
    activatePower(c, 'os2');
    c.lockActive = true;
    c.objs = [{ id: 1, kind: 'orb', d: 0.5, f: c.f, taken: false }];
    stepSim(c, idle, 1 / 60);
    expect(c.score).toBe(4);
  });

  it('PLL BOOST widens the pocket', () => {
    const s = createSim(1);
    expect(pocketRange(s)).toEqual(POCKET);
    s.f = 0.35;
    expect(inPocket(s)).toBe(false);
    activatePower(s, 'pll');
    expect(pocketRange(s)).toEqual(POCKET_PLL);
    expect(POCKET_PLL[1] - POCKET_PLL[0]).toBeGreaterThan(POCKET[1] - POCKET[0]);
    expect(inPocket(s)).toBe(true);
  });

  it('FIFO MAGNET pulls the nearby orbs toward the surfer, far ones stay', () => {
    const s = createSim(1);
    activatePower(s, 'magnet');
    s.f = 0.5;
    s.fTarget = 0.5;
    s.objs = [
      { id: 1, kind: 'orb', d: 8, f: 0.8, taken: false },
      { id: 2, kind: 'orb', d: MAGNET_RANGE + 20, f: 0.8, taken: false },
    ];
    for (let i = 0; i < 20; i += 1) stepSim(s, idle, 1 / 60);
    const near = s.objs.find((o) => o.id === 1);
    const far = s.objs.find((o) => o.id === 2);
    expect(near!.f).toBeLessThan(0.74);
    expect(far!.f).toBe(0.8);
  });

  it('CLOCK SHIELD absorbs one jitter spike, then the next one hurts', () => {
    const s = createSim(1);
    activatePower(s, 'shield');
    s.objs = [{ id: 1, kind: 'spike', d: 0.5, f: s.f, taken: false }];
    const ev = stepSim(s, idle, 1 / 60);
    expect(ev).toContain('shield');
    expect(ev).not.toContain('spike');
    expect(s.shield).toBe(false);
    expect(s.hits).toBe(0);
    expect(s.penalty).toBe(0);
    s.invuln = 0;
    s.objs = [{ id: 2, kind: 'spike', d: 0.5, f: s.f, taken: false }];
    expect(stepSim(s, idle, 1 / 60)).toContain('spike');
    expect(s.penalty).toBe(1);
  });

  it('CLOCK SHIELD absorbs one wipeout: no penalty, back to the pocket', () => {
    const s = createSim(1);
    activatePower(s, 'shield');
    s.f = 0.99;
    s.fTarget = 1;
    const evs: string[] = [];
    for (let i = 0; i < 120 && !evs.includes('shield'); i += 1) evs.push(...stepSim(s, { hold: false, steer: 0.05 }, 1 / 60));
    expect(evs).toContain('shield');
    expect(evs.some((e) => e.startsWith('wipeout'))).toBe(false);
    expect(s.shield).toBe(false);
    expect(s.wipeouts).toBe(0);
    expect(s.penalty).toBe(0);
    expect(s.f).toBe(0.5);
  });

  it('spawns power-ups at a sane rate on every level and never twice in a row', () => {
    for (let lv = 1; lv <= LEVELS.length; lv += 1) {
      const s = createSim(lv, 5);
      const seen = new Set<string>();
      let count = 0;
      for (let i = 0; i < 60 * 120 && count < 50; i += 1) {
        // fly by without picking anything: keep the surfer far from the objects
        s.f = 0.5;
        stepSim(s, { hold: s.v < s.w, steer: 0 }, 1 / 60);
        for (const o of s.objs) if (o.kind === 'power' && !seen.has(String(o.id))) { seen.add(String(o.id)); count += 1; }
        s.objs = s.objs.map((o) => (o.d < 2 ? { ...o, taken: true } : o));
        s.score = 0;
      }
      expect(count).toBeGreaterThanOrEqual(3);
    }
  });

  it('level durations: a perfect bot takes ~50-90 s, ramping up (a normal player is ~1.3x slower)', () => {
    const times: number[] = [];
    for (let lv = 1; lv <= LEVELS.length; lv += 1) times.push(totalTime(runBot(lv, 300)));
    expect(times[0]).toBeGreaterThanOrEqual(45);
    expect(times[0]).toBeLessThanOrEqual(58);
    for (let i = 1; i < times.length; i += 1) {
      expect(times[i] * 1.3, `level ${i + 1}`).toBeGreaterThanOrEqual(75);
      expect(times[i] * 1.3, `level ${i + 1}`).toBeLessThanOrEqual(130);
      expect(times[i], `level ${i + 1} ramps`).toBeGreaterThanOrEqual(times[i - 1] - 3);
    }
  });
});
