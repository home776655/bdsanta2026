/**
 * Credits, history, streaks and achievements of the BdSound Estimator slot.
 * Pure functions plus a small localStorage persistence. No React.
 */
import type { Outcome } from './engine';

export const START_CREDITS = 100;
export const REFILL_TO = 50;
export const BETS = [5, 10, 20] as const;
export const HISTORY_MAX = 5;
export const STORAGE_KEY = 'bdsanta.estimator.slot.v1';

export interface HistoryItem {
  text: string;
  kind: Outcome['kind'];
}

export interface Stats {
  spins: number;
  streak: number;
  bestStreak: number;
  jackpots: number;
  nearMisses: number;
  refills: number;
}

export interface SlotState {
  credits: number;
  bet: number;
  history: HistoryItem[];
  stats: Stats;
  unlocked: string[];
}

export const ACHIEVEMENTS: Record<string, string> = {
  first_win: 'Primo premio: la stima regge',
  streak3: 'Serie di 3 vittorie: sei in fiamma',
  streak5: 'Serie di 5: project manager leggendario',
  jackpot: 'JACKPOT: 2 settimane, a norma di legge',
  near3: 'Tre quasi-jackpot: la sfortuna ha un budget',
  refill: 'Rifinanziamento approvato dal PM',
  spins20: '20 stime richieste: sempre la stessa',
};

export function initialState(): SlotState {
  return {
    credits: START_CREDITS,
    bet: BETS[0],
    history: [],
    stats: { spins: 0, streak: 0, bestStreak: 0, jackpots: 0, nearMisses: 0, refills: 0 },
    unlocked: [],
  };
}

export function canSpin(s: SlotState, free = false): boolean {
  return free || s.credits >= s.bet;
}

/** Next bet in the cycle, never above the credits when possible. */
export function cycleBet(s: SlotState): SlotState {
  const i = BETS.indexOf(s.bet as (typeof BETS)[number]);
  let next: number = BETS[(i + 1) % BETS.length];
  if (next > s.credits) next = BETS[0];
  return { ...s, bet: next };
}

/** Refill gag: when you are broke, the PM gives some man-hours back. */
export function refill(s: SlotState): { state: SlotState; toasts: string[] } {
  if (s.credits >= s.bet) return { state: s, toasts: [] };
  const stats = { ...s.stats, refills: s.stats.refills + 1 };
  return unlock({ ...s, credits: REFILL_TO, bet: BETS[0], stats }, []);
}

function unlock(s: SlotState, hits: string[]): { state: SlotState; toasts: string[] } {
  const want = [...hits];
  if (s.stats.refills > 0) want.push('refill');
  if (s.stats.spins >= 20) want.push('spins20');
  const fresh = want.filter((k, i) => want.indexOf(k) === i && !s.unlocked.includes(k));
  return {
    state: fresh.length ? { ...s, unlocked: [...s.unlocked, ...fresh] } : s,
    toasts: fresh.map((k) => ACHIEVEMENTS[k]),
  };
}

/**
 * Applies a finished spin: pays the bet (not for a free respin), adds the win,
 * records the history, updates the streak and returns the new achievement toasts.
 */
export function settle(s: SlotState, outcome: Outcome, free = false): { state: SlotState; toasts: string[]; payout: number } {
  const payout = outcome.multiplier * s.bet;
  const won = outcome.multiplier > 0 && outcome.kind !== 'rerun';
  const streak = won ? s.stats.streak + 1 : outcome.kind === 'rerun' ? s.stats.streak : 0;
  const stats: Stats = {
    spins: s.stats.spins + 1,
    streak,
    bestStreak: Math.max(s.stats.bestStreak, streak),
    jackpots: s.stats.jackpots + (outcome.kind === 'jackpot' ? 1 : 0),
    nearMisses: s.stats.nearMisses + (outcome.kind === 'near' ? 1 : 0),
    refills: s.stats.refills,
  };
  const history = [{ text: outcome.title, kind: outcome.kind }, ...s.history].slice(0, HISTORY_MAX);
  const next: SlotState = {
    ...s,
    credits: s.credits - (free ? 0 : s.bet) + payout,
    history,
    stats,
  };
  const hits: string[] = [];
  if (won) hits.push('first_win');
  if (streak === 3) hits.push('streak3');
  if (streak === 5) hits.push('streak5');
  if (outcome.kind === 'jackpot') hits.push('jackpot');
  if (stats.nearMisses === 3 && outcome.kind === 'near') hits.push('near3');
  const u = unlock(next, hits);
  return { ...u, payout };
}

export function loadState(storage: Pick<Storage, 'getItem'> | null): SlotState {
  const d = initialState();
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return d;
    const p = JSON.parse(raw) as Partial<SlotState>;
    const credits = typeof p.credits === 'number' && Number.isFinite(p.credits) ? Math.max(0, Math.floor(p.credits)) : d.credits;
    const bet = (BETS as readonly number[]).includes(p.bet as number) ? (p.bet as number) : d.bet;
    return {
      credits,
      bet,
      history: Array.isArray(p.history) ? p.history.filter((h) => h && typeof h.text === 'string').slice(0, HISTORY_MAX) : [],
      stats: { ...d.stats, ...(p.stats ?? {}) },
      unlocked: Array.isArray(p.unlocked) ? p.unlocked.filter((x) => typeof x === 'string') : [],
    };
  } catch {
    return d;
  }
}

export function saveState(storage: Pick<Storage, 'setItem'> | null, s: SlotState): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    // ignore (private mode, quota)
  }
}
