import { describe, expect, it } from 'vitest';
import { EchoSuppressor } from './echoSuppressor';

const DT = 33;

function run(
  s: EchoSuppressor,
  ms: number,
  mic: number,
  ref: number | null,
  playing: boolean,
): number {
  let out = 0;
  for (let t = 0; t < ms; t += DT) {
    out = s.step(mic, ref, playing, DT);
  }
  return out;
}

describe('EchoSuppressor', () => {
  it('passes the mic through when nothing plays', () => {
    const s = new EchoSuppressor();
    expect(run(s, 1000, -35, null, false)).toBeCloseTo(-35, 5);
  });

  it('keeps the meter at the floor for playback-only bleed', () => {
    const s = new EchoSuppressor();
    run(s, 2000, -45, null, false);
    // Phrase at -10 dB, bleed arrives at -25 dB.
    let max = -100;
    for (let t = 0; t < 4000; t += DT) {
      max = Math.max(max, s.step(-25, -10, true, DT));
    }
    expect(max).toBeLessThan(-42);
  });

  it('shows a voice louder than the predicted echo', () => {
    const s = new EchoSuppressor();
    run(s, 2000, -45, null, false);
    run(s, 1500, -25, -10, true);
    s.setCouplingDb(-15);
    const out = run(s, 1000, -8, -10, true);
    expect(out).toBeGreaterThan(-12);
  });

  it('adapts the coupling to a different phone', () => {
    const s = new EchoSuppressor();
    run(s, 1000, -45, null, false);
    run(s, 4000, -30, -10, true); // coupling -20
    expect(s.getCouplingDb()).toBeCloseTo(-20, 0);
    run(s, 12000, -25, -10, true); // bleed 5 dB louder, within the margin: coupling -15
    expect(s.getCouplingDb()).toBeGreaterThan(-17);
  });

  it('keeps strong bleed (coupling 0..+3 dB) hidden by default', () => {
    const s = new EchoSuppressor();
    run(s, 2000, -45, null, false);
    let max = -100;
    for (let t = 0; t < 3000; t += DT) {
      max = Math.max(max, s.step(-9, -10, true, DT));
    }
    expect(max).toBeLessThan(-40);
  });

  it('learns upward when the mic tracks the reference', () => {
    const s = new EchoSuppressor();
    s.setCouplingDb(-30);
    run(s, 1000, -45, null, false);
    // Reference moves between -10 and -22 dB, the mic follows with a steady -10 dB gap.
    for (let t = 0; t < 6000; t += DT) {
      const ref = Math.floor(t / 200) % 2 === 0 ? -10 : -22;
      s.step(ref - 10, ref, true, DT);
    }
    expect(s.getCouplingDb()).toBeGreaterThan(-15);
  });

  it('persists: a restored coupling is clamped and reset returns the default', () => {
    const s = new EchoSuppressor();
    s.setCouplingDb(100);
    expect(s.getCouplingDb()).toBe(6);
    s.setCouplingDb(-12);
    expect(s.getCouplingDb()).toBe(-12);
    s.resetCoupling();
    expect(s.getCouplingDb()).toBe(3);
  });

  it('holds the pre-playback level without a reference (speech synthesis)', () => {
    const s = new EchoSuppressor();
    run(s, 2000, -44, null, false);
    const out = run(s, 3000, -15, null, true);
    expect(out).toBeLessThan(-40);
  });

  it('keeps suppressing during the tail, then releases', () => {
    const s = new EchoSuppressor();
    run(s, 2000, -44, null, false);
    run(s, 1000, -20, null, true);
    const during = run(s, 99, -20, null, false); // 99 ms < 250 ms tail
    expect(during).toBeLessThan(-40);
    expect(s.isSuppressing()).toBe(true);
    run(s, 400, -44, null, false);
    expect(s.isSuppressing()).toBe(false);
    expect(run(s, 100, -30, null, false)).toBeCloseTo(-30, 5);
  });

  it('does not jump when suppression starts', () => {
    const s = new EchoSuppressor();
    run(s, 2000, -40, null, false);
    const first = s.step(-15, null, true, DT);
    expect(Math.abs(first - -40)).toBeLessThan(2);
  });
});

describe('EchoSuppressor recovery', () => {
  it('passes the mic through again when the playing flag is stuck', () => {
    const s = new EchoSuppressor();
    run(s, 1000, -50, null, false);
    // Flag stuck true for a minute with a loud real voice and no reference.
    run(s, 40000, -20, null, true);
    expect(s.isSuppressing()).toBe(false);
    expect(run(s, 1000, -20, null, true)).toBeCloseTo(-20, 1);
  });

  it('keeps the coupling inside its clamp for any input', () => {
    const s = new EchoSuppressor();
    for (let i = 0; i < 400; i++) {
      s.step(0, -45, true, DT);
    }
    expect(s.getCouplingDb()).toBeLessThanOrEqual(6);
    expect(s.getCouplingDb()).toBeGreaterThanOrEqual(-45);
    s.setCouplingDb(999);
    expect(s.getCouplingDb()).toBe(6);
    s.setCouplingDb(Number.NaN);
    expect(s.getCouplingDb()).toBe(6);
  });
});
