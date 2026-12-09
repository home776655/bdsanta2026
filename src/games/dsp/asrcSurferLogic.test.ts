import { describe, expect, it } from 'vitest';
import {
  LEVELS,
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
    expect(starsFromTime(1, 10)).toBe(3);
    expect(starsFromTime(1, 30)).toBe(2);
    expect(starsFromTime(1, 90)).toBe(1);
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
