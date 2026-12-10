/**
 * Betting state machine for one Texas Hold'em hand (up to 5 seats). Pure functions, immutable API:
 * every function returns a new state. Chips are integers.
 *
 * phase: 'betting' (someone must act: `current`), 'advance' (round over: call advance() to deal the
 * next street or showdown; also used step by step for an all-in run-out), 'done' (result available).
 */
import { createDeck, shuffle, type Card, type Rng } from './cards';
import { evaluateHand, type HandEval } from './evaluator';

export type Stage = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';
export type Phase = 'betting' | 'advance' | 'done';
export type ActionType = 'fold' | 'check' | 'call' | 'raise' | 'allin';
export interface Action {
  type: ActionType;
  /** raise: total bet of the round to reach ("raise to") */
  amount?: number;
}

export interface Player {
  id: number;
  name: string;
  stack: number;
  /** chips put in during the current betting round */
  bet: number;
  /** chips put in during the whole hand */
  totalBet: number;
  folded: boolean;
  allIn: boolean;
  hasActed: boolean;
  /** busted seat: not dealt in */
  out: boolean;
  hole: Card[];
  lastAct: ActionType | null;
}

export interface Pot {
  amount: number;
  eligible: number[];
}
export interface PotAward extends Pot {
  winners: number[];
}
export interface HandResult {
  showdown: boolean;
  pots: PotAward[];
  /** chips won per seat (gross) */
  awards: number[];
  /** evaluations of the live hands (showdown only) */
  evals: Record<number, HandEval>;
  /** winners of the main pot */
  winners: number[];
  headline: string;
  /** best five cards of the first main-pot winner (showdown only) */
  winningCards: Card[];
}

export interface GameState {
  players: Player[];
  button: number;
  sbSeat: number;
  bbSeat: number;
  sb: number;
  bb: number;
  deck: Card[];
  board: Card[];
  stage: Stage;
  phase: Phase;
  current: number;
  currentBet: number;
  /** size of the last full raise (min raise increment) */
  minRaise: number;
  result: HandResult | null;
}

export interface Legal {
  toCall: number;
  canCheck: boolean;
  canCall: boolean;
  raise: { min: number; max: number } | null;
  /** total round bet if the seat goes all-in */
  allInTo: number;
  pot: number;
}

export interface SeatInit {
  name: string;
  stack: number;
  out?: boolean;
}

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

export function potTotal(s: GameState): number {
  return s.players.reduce((a, p) => a + p.totalBet, 0);
}
export const isLive = (p: Player) => !p.out && !p.folded;
const canActP = (p: Player) => !p.out && !p.folded && !p.allIn;

/** Next seat with chips after `from`, wrapping. */
export function nextActiveSeat(seats: readonly { stack: number; out?: boolean }[], from: number): number {
  const n = seats.length;
  for (let i = 1; i <= n; i++) {
    const idx = (((from + i) % n) + n) % n;
    if (!seats[idx].out && seats[idx].stack > 0) return idx;
  }
  return -1;
}

function pay(p: Player, n: number): void {
  const amt = Math.min(n, p.stack);
  p.stack -= amt;
  p.bet += amt;
  p.totalBet += amt;
  if (p.stack === 0) p.allIn = true;
}

function nextToAct(s: GameState, from: number): number {
  const can = s.players.filter(canActP);
  if (can.length === 0) return -1;
  if (can.length === 1 && can[0].bet >= s.currentBet) return -1;
  const n = s.players.length;
  for (let i = 1; i <= n; i++) {
    const idx = (from + i) % n;
    const p = s.players[idx];
    if (canActP(p) && (!p.hasActed || p.bet < s.currentBet)) return idx;
  }
  return -1;
}

/** Start a hand. `button` must be a seat with chips. Needs at least 2 seats with chips. */
export function startHand(seats: readonly SeatInit[], button: number, sb: number, bb: number, rng: Rng): GameState {
  const players: Player[] = seats.map((x, i) => {
    const out = Boolean(x.out) || x.stack <= 0;
    return {
      id: i, name: x.name, stack: x.stack, bet: 0, totalBet: 0, folded: out, allIn: false,
      hasActed: false, out, hole: [], lastAct: null,
    };
  });
  const active = players.filter((p) => !p.out);
  if (active.length < 2) throw new Error('need at least 2 players with chips');
  const deck = shuffle(createDeck(), rng);
  // deal 2 cards each starting left of the button
  const n = players.length;
  for (let round = 0; round < 2; round++) {
    for (let i = 1; i <= n; i++) {
      const p = players[(button + i) % n];
      if (!p.out) p.hole.push(deck.pop() as Card);
    }
  }
  let sbSeat: number;
  let bbSeat: number;
  if (active.length === 2) {
    sbSeat = button;
    bbSeat = nextActiveSeat(players, button);
  } else {
    sbSeat = nextActiveSeat(players, button);
    bbSeat = nextActiveSeat(players, sbSeat);
  }
  pay(players[sbSeat], sb);
  pay(players[bbSeat], bb);
  const s: GameState = {
    players, button, sbSeat, bbSeat, sb, bb, deck, board: [], stage: 'preflop', phase: 'betting',
    current: -1, currentBet: Math.max(players[sbSeat].bet, players[bbSeat].bet), minRaise: bb, result: null,
  };
  const first = nextToAct(s, bbSeat);
  if (first < 0) s.phase = 'advance';
  else s.current = first;
  return s;
}

export function legalActions(s: GameState): Legal {
  const p = s.players[s.current];
  const pot = potTotal(s);
  if (!p || s.phase !== 'betting') {
    return { toCall: 0, canCheck: false, canCall: false, raise: null, allInTo: 0, pot };
  }
  const toCall = Math.min(s.currentBet - p.bet, p.stack);
  const allInTo = p.bet + p.stack;
  const canCheck = p.bet >= s.currentBet;
  const raise = allInTo > s.currentBet ? { min: Math.min(s.currentBet + s.minRaise, allInTo), max: allInTo } : null;
  return { toCall, canCheck, canCall: !canCheck, raise, allInTo, pot };
}

/** Turn any intent into a legal action (never throws). Used by the AI and the UI. */
export function normalizeAction(s: GameState, a: Action): Action {
  const L = legalActions(s);
  switch (a.type) {
    case 'fold':
      return L.canCheck ? { type: 'check' } : { type: 'fold' };
    case 'check':
      return L.canCheck ? { type: 'check' } : { type: 'call' };
    case 'call':
      return L.canCheck ? { type: 'check' } : { type: 'call' };
    case 'allin':
      return L.allInTo > 0 ? { type: 'allin' } : L.canCheck ? { type: 'check' } : { type: 'fold' };
    default: {
      if (!L.raise) return L.canCheck ? { type: 'check' } : { type: 'call' };
      const amt = Math.round(a.amount ?? L.raise.min);
      if (amt >= L.raise.max) return { type: 'allin' };
      return { type: 'raise', amount: Math.max(L.raise.min, amt) };
    }
  }
}

/** Apply a legal action of the current seat. Throws on an illegal one. */
export function applyAction(state: GameState, action: Action): GameState {
  if (state.phase !== 'betting') throw new Error('not in betting phase');
  const s = clone(state);
  const L = legalActions(s);
  const p = s.players[s.current];
  const seat = s.current;

  switch (action.type) {
    case 'fold':
      p.folded = true;
      break;
    case 'check':
      if (!L.canCheck) throw new Error('cannot check');
      break;
    case 'call':
      if (L.canCheck) throw new Error('nothing to call');
      pay(p, L.toCall);
      break;
    case 'raise':
    case 'allin': {
      if (!L.raise && action.type === 'raise') throw new Error('cannot raise');
      let to: number;
      if (action.type === 'allin') {
        to = L.allInTo;
        if (to <= 0) throw new Error('no chips');
      } else {
        to = action.amount ?? 0;
        if (!L.raise || to < L.raise.min || to > L.raise.max) throw new Error(`illegal raise ${to}`);
      }
      const prevBet = s.currentBet;
      pay(p, to - p.bet);
      if (p.bet > prevBet) {
        const size = p.bet - prevBet;
        s.currentBet = p.bet;
        if (size >= s.minRaise) {
          s.minRaise = size;
          for (const o of s.players) if (o.id !== seat && canActP(o)) o.hasActed = false;
        }
      }
      break;
    }
    default:
      throw new Error('unknown action');
  }
  p.hasActed = true;
  p.lastAct = action.type === 'raise' && p.allIn ? 'allin' : action.type;

  if (s.players.filter(isLive).length === 1) {
    settle(s);
    return s;
  }
  const next = nextToAct(s, seat);
  if (next < 0) {
    s.phase = 'advance';
    s.current = -1;
  } else {
    s.current = next;
  }
  return s;
}

/** After 'advance': deal the next street (or go to showdown) and open betting if anyone can act. */
export function advance(state: GameState): GameState {
  if (state.phase !== 'advance') throw new Error('not in advance phase');
  const s = clone(state);
  for (const p of s.players) {
    p.bet = 0;
    p.hasActed = false;
    p.lastAct = null;
  }
  s.currentBet = 0;
  s.minRaise = s.bb;
  switch (s.stage) {
    case 'preflop':
      s.board.push(s.deck.pop() as Card, s.deck.pop() as Card, s.deck.pop() as Card);
      s.stage = 'flop';
      break;
    case 'flop':
      s.board.push(s.deck.pop() as Card);
      s.stage = 'turn';
      break;
    case 'turn':
      s.board.push(s.deck.pop() as Card);
      s.stage = 'river';
      break;
    default:
      s.stage = 'showdown';
      settle(s);
      return s;
  }
  const first = nextToAct(s, s.button);
  if (first < 0) {
    s.phase = 'advance';
    s.current = -1;
  } else {
    s.phase = 'betting';
    s.current = first;
  }
  return s;
}

/** Main pot and side pots from the chips put in during the hand. */
export function computePots(players: readonly Player[]): Pot[] {
  const live = players.filter(isLive);
  const levels = [...new Set(live.map((p) => p.totalBet))].sort((a, b) => a - b);
  const pots: Pot[] = [];
  let prev = 0;
  let allocated = 0;
  for (const L of levels) {
    const amount = players.reduce((a, p) => a + Math.min(p.totalBet, L) - Math.min(p.totalBet, prev), 0);
    const eligible = live.filter((p) => p.totalBet >= L).map((p) => p.id);
    if (amount > 0) {
      pots.push({ amount, eligible });
      allocated += amount;
    }
    prev = L;
  }
  const total = players.reduce((a, p) => a + p.totalBet, 0);
  if (total > allocated && pots.length) pots[pots.length - 1].amount += total - allocated;
  return pots;
}

/** Seats clockwise from the left of the button, used for the odd chip. */
function orderFromButton(s: GameState, seats: number[]): number[] {
  const n = s.players.length;
  return [...seats].sort((a, b) => ((a - s.button + n - 1) % n) - ((b - s.button + n - 1) % n));
}

function settle(s: GameState): void {
  const live = s.players.filter(isLive);
  const pots = computePots(s.players);
  const awards = new Array<number>(s.players.length).fill(0);
  const evals: Record<number, HandEval> = {};
  const showdown = live.length > 1;
  if (showdown) for (const p of live) evals[p.id] = evaluateHand([...p.hole, ...s.board]);
  const potResults: PotAward[] = pots.map((pot) => {
    let winners: number[];
    if (!showdown) winners = [live[0].id];
    else {
      const best = Math.max(...pot.eligible.map((id) => evals[id].score));
      winners = pot.eligible.filter((id) => evals[id].score === best);
    }
    const ordered = orderFromButton(s, winners);
    const base = Math.floor(pot.amount / ordered.length);
    let rem = pot.amount - base * ordered.length;
    for (const id of ordered) {
      awards[id] += base + (rem > 0 ? 1 : 0);
      if (rem > 0) rem--;
    }
    return { ...pot, winners: ordered };
  });
  for (const p of s.players) p.stack += awards[p.id];
  const winners = potResults[0]?.winners ?? [];
  let headline: string;
  let winningCards: Card[] = [];
  if (!showdown) {
    headline = 'Tutti foldano: il piatto va senza showdown';
  } else {
    const w = evals[winners[0]];
    winningCards = w.best;
    if (winners.length > 1) {
      headline = `Piatto diviso: ${w.name}`;
    } else {
      const others = live.filter((p) => p.id !== winners[0]).map((p) => evals[p.id]);
      const runner = others.sort((a, b) => b.score - a.score)[0];
      headline =
        runner.name === w.name ? `${w.name} con kicker migliore` : `${w.name} batte ${runner.name}`;
    }
  }
  s.result = { showdown, pots: potResults, awards, evals, winners, headline, winningCards };
  s.phase = 'done';
  s.current = -1;
}

/** Preset raise targets for the UI: 2x the current bet, half pot, pot. Clamped to the legal range. */
export function presetRaiseTo(s: GameState, kind: 'x2' | 'half' | 'pot'): number | null {
  const L = legalActions(s);
  if (!L.raise) return null;
  const p = s.players[s.current];
  const potAfterCall = L.pot + (s.currentBet - p.bet);
  let to: number;
  if (kind === 'x2') to = Math.max(s.currentBet * 2, s.bb * 2);
  else if (kind === 'half') to = s.currentBet + Math.round(potAfterCall / 2);
  else to = s.currentBet + potAfterCall;
  const step = Math.max(1, Math.floor(s.sb / 2));
  to = Math.round(to / step) * step;
  return Math.max(L.raise.min, Math.min(L.raise.max, to));
}
