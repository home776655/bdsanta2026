import { describe, expect, it } from 'vitest';
import { rollOutcome } from './engine';
import { BETS, REFILL_TO, STORAGE_KEY, cycleBet, initialState, loadState, refill, saveState, settle } from './store';

const win = () => rollOutcome(() => 0.0).outcome; // jackpot
const lose = () => rollOutcome(() => 0.9).outcome; // plain
const rerun = () => rollOutcome(() => 0.18).outcome;

describe('settle', () => {
  it('charges the bet on a loss and records history', () => {
    const r = settle(initialState(), lose());
    expect(r.state.credits).toBe(100 - 5);
    expect(r.state.history).toHaveLength(1);
    expect(r.payout).toBe(0);
  });
  it('pays a jackpot and unlocks the achievement once', () => {
    const r = settle(initialState(), win());
    expect(r.state.credits).toBe(100 - 5 + 50);
    expect(r.toasts.join(' ')).toMatch(/JACKPOT/);
    const r2 = settle(r.state, win());
    expect(r2.toasts.join(' ')).not.toMatch(/JACKPOT/);
  });
  it('a free respin costs nothing and keeps the streak', () => {
    const a = settle(initialState(), win()).state;
    const b = settle(a, rerun(), true);
    expect(b.state.credits).toBe(a.credits + 5 - 0);
    expect(b.state.stats.streak).toBe(a.stats.streak);
  });
  it('streak resets on a loss and unlocks at 3', () => {
    let s = initialState();
    let all: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = settle(s, win());
      s = r.state;
      all = all.concat(r.toasts);
    }
    expect(all.join(' ')).toMatch(/Serie di 3/);
    expect(settle(s, lose()).state.stats.streak).toBe(0);
  });
  it('keeps only the last 5 estimates', () => {
    let s = initialState();
    for (let i = 0; i < 9; i++) s = settle({ ...s, credits: 100 }, lose()).state;
    expect(s.history).toHaveLength(5);
  });
});

describe('bet and refill', () => {
  it('cycles the bets', () => {
    let s = initialState();
    s = { ...s, credits: 100 };
    const seen = [s.bet];
    for (let i = 0; i < 3; i++) { s = cycleBet(s); seen.push(s.bet); }
    expect(seen).toEqual([BETS[0], BETS[1], BETS[2], BETS[0]]);
  });
  it('refills only when broke', () => {
    const s = initialState();
    expect(refill(s).state.credits).toBe(100);
    const r = refill({ ...s, credits: 2 });
    expect(r.state.credits).toBe(REFILL_TO);
    expect(r.toasts.length).toBe(1);
  });
});

describe('persistence', () => {
  const mem = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };
  it('round trips', () => {
    const st = mem();
    const s = settle(initialState(), win()).state;
    saveState(st, s);
    expect(loadState(st)).toEqual(s);
  });
  it('survives corrupt data and missing storage', () => {
    const st = mem();
    st.setItem(STORAGE_KEY, '{nope');
    expect(loadState(st).credits).toBe(100);
    expect(loadState(null).credits).toBe(100);
    st.setItem(STORAGE_KEY, JSON.stringify({ credits: -5, bet: 7 }));
    const l = loadState(st);
    expect(l.credits).toBe(0);
    expect(l.bet).toBe(5);
  });
});
