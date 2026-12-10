/** AI personalities: strength estimate (preflop chart + Monte Carlo equity) and per-character style. */
import { createDeck, sameCard, type Card, type Rng } from './cards';
import { evalScore } from './evaluator';
import { isLive, legalActions, normalizeAction, potTotal, type Action, type GameState } from './game';

export type PersonaId = 'ceo' | 'sales' | 'ai' | 'pm';
export interface Persona {
  id: PersonaId;
  /** seat label */
  tag: string;
  title: string;
  /** 0..1 how often it bets/raises with a good hand */
  aggression: number;
  /** 0..1 chance to fake strength with a weak hand */
  bluff: number;
  /** base strength below which it folds to a bet */
  foldThreshold: number;
  /** noise on its judgement */
  randomness: number;
  /** added to its perceived strength (ceo optimism) */
  optimism: number;
}

export const PERSONAS: Record<PersonaId, Persona> = {
  ceo: { id: 'ceo', tag: 'CEO', title: 'The CEO', aggression: 0.8, bluff: 0.12, foldThreshold: 0.2, randomness: 0.25, optimism: 0.1 },
  sales: { id: 'sales', tag: 'Sales', title: 'The Sales Manager', aggression: 0.6, bluff: 0.38, foldThreshold: 0.3, randomness: 0.3, optimism: 0.03 },
  ai: { id: 'ai', tag: 'AI', title: 'The AI Evangelist', aggression: 0.5, bluff: 0.2, foldThreshold: 0.3, randomness: 0.7, optimism: 0.04 },
  pm: { id: 'pm', tag: 'PM', title: 'The Project Manager', aggression: 0.2, bluff: 0.03, foldThreshold: 0.45, randomness: 0.1, optimism: -0.03 },
};

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** Chen-style preflop score mapped to 0..1. */
export function preflopStrength(hole: readonly Card[]): number {
  const [a, b] = hole;
  const hi = Math.max(a.r, b.r);
  const lo = Math.min(a.r, b.r);
  const pts = (r: number) => (r === 14 ? 10 : r === 13 ? 8 : r === 12 ? 7 : r === 11 ? 6 : r / 2);
  let score = pts(hi);
  if (a.r === b.r) score = Math.max(5, score * 2);
  else {
    if (a.s === b.s) score += 2;
    const gap = hi - lo - 1;
    score -= gap === 0 ? 0 : gap === 1 ? 1 : gap === 2 ? 2 : gap === 3 ? 4 : 5;
    if (gap <= 1 && hi < 12) score += 1;
  }
  return clamp01((Math.ceil(score) + 1) / 20);
}

/** Monte Carlo equity of `hole` on `board` against `nOpp` random hands (ties count as half). */
export function estimateEquity(hole: readonly Card[], board: readonly Card[], nOpp: number, samples: number, rng: Rng): number {
  const known = [...hole, ...board];
  const rest = createDeck().filter((c) => !known.some((k) => sameCard(k, c)));
  const need = 5 - board.length;
  let wins = 0;
  for (let i = 0; i < samples; i++) {
    // partial Fisher-Yates: only the cards we need
    const take = need + nOpp * 2;
    const deck = rest.slice();
    for (let k = 0; k < take; k++) {
      const j = k + Math.floor(rng() * (deck.length - k));
      [deck[k], deck[j]] = [deck[j], deck[k]];
    }
    const full = [...board, ...deck.slice(0, need)];
    const mine = evalScore([...hole, ...full]);
    let best = 0;
    let ties = 1;
    for (let o = 0; o < nOpp; o++) {
      const idx = need + o * 2;
      const sc = evalScore([deck[idx], deck[idx + 1], ...full]);
      if (sc > mine) {
        best = 2;
        break;
      }
      if (sc === mine) ties++;
    }
    if (best === 0) wins += 1 / ties;
  }
  return wins / samples;
}

export interface Decision {
  action: Action;
  /** raising/betting with a weak hand on purpose */
  bluff: boolean;
  strength: number;
}

export function decide(state: GameState, seat: number, persona: Persona, rng: Rng, samples = 250): Decision {
  const p = state.players[seat];
  const L = legalActions(state);
  const opps = state.players.filter((o) => o.id !== seat && isLive(o)).length;
  const strength =
    state.board.length === 0 ? preflopStrength(p.hole) : estimateEquity(p.hole, state.board, Math.max(1, opps), samples, rng);
  let eff = clamp01(strength + persona.optimism + (rng() - 0.5) * persona.randomness * 0.5);
  const pot = L.pot;
  let bluff = false;
  if (L.raise && eff < 0.4 && rng() < persona.bluff * (L.canCheck ? 0.7 : 0.35)) {
    bluff = true;
    eff = 0.86;
  }
  // "scientific" rare madness of the AI evangelist
  if (persona.id === 'ai' && L.raise && rng() < 0.025) {
    return { action: normalizeAction(state, { type: 'allin' }), bluff: strength < 0.4, strength };
  }
  const mk = (a: Action): Decision => ({ action: normalizeAction(state, a), bluff: bluff && a.type !== 'check' && a.type !== 'call' && a.type !== 'fold', strength });
  const sizeTo = (frac: number): number => {
    const base = state.currentBet + Math.max(state.bb, Math.round(frac * (pot + L.toCall)));
    return Math.round(base / Math.max(1, Math.floor(state.sb / 2))) * Math.max(1, Math.floor(state.sb / 2));
  };
  const frac = eff > 0.85 ? 0.7 + rng() * 0.5 : eff > 0.7 ? 0.5 + rng() * 0.3 : 0.35 + rng() * 0.25;

  if (L.canCheck) {
    const betLine = 0.6 - persona.aggression * 0.2;
    if (L.raise && eff >= betLine && rng() < 0.45 + persona.aggression * 0.5) {
      const to = sizeTo(frac);
      return mk(to >= L.raise.max * 0.7 ? { type: 'allin' } : { type: 'raise', amount: to });
    }
    return mk({ type: 'check' });
  }
  const potOdds = L.toCall / (pot + L.toCall);
  let foldLine = persona.foldThreshold + potOdds * 0.7;
  if (state.board.length === 0 && L.toCall <= state.bb) foldLine -= 0.12;
  if (L.toCall >= p.stack && persona.id !== 'ceo') foldLine += 0.12;
  if (eff < foldLine) {
    if (rng() < persona.randomness * 0.08) return mk({ type: 'call' });
    return mk({ type: 'fold' });
  }
  const raiseLine = 0.72 - persona.aggression * 0.2;
  if (L.raise && eff >= raiseLine && rng() < 0.3 + persona.aggression * 0.5) {
    const to = sizeTo(frac);
    return mk(to >= L.raise.max * 0.65 ? { type: 'allin' } : { type: 'raise', amount: to });
  }
  return mk({ type: 'call' });
}

/** Visual thinking delay (ms), 300-700. */
export function thinkDelay(rng: Rng): number {
  return 300 + Math.floor(rng() * 400);
}

export { potTotal };
