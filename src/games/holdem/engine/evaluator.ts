/** Hand evaluator (5 to 7 cards). Score is a comparable integer: higher wins. */
import type { Card } from './cards';

export const CATEGORY_NAMES = [
  'Carta alta',
  'Coppia',
  'Doppia coppia',
  'Tris',
  'Scala',
  'Colore',
  'Full',
  'Poker',
  'Scala colore',
] as const;

const BASE = 15;
const CAT_MUL = BASE ** 5;

function make(cat: number, ranks: number[]): number {
  let score = cat;
  for (let i = 0; i < 5; i++) score = score * BASE + (ranks[i] ?? 0);
  return score;
}

function straightHigh(mask: number): number {
  for (let h = 14; h >= 5; h--) {
    let ok = true;
    for (let k = 0; k < 5; k++) {
      if (!(mask & (1 << (h - k)))) {
        ok = false;
        break;
      }
    }
    if (ok) return h;
  }
  return 0;
}
const withAce = (m: number) => (m & (1 << 14) ? m | 2 : m);

/** Numeric score of the best 5-card hand among the given 5..7 cards. */
export function evalScore(cards: readonly Card[]): number {
  const rc = new Array<number>(15).fill(0);
  const sm = [0, 0, 0, 0];
  const sc = [0, 0, 0, 0];
  let all = 0;
  for (const c of cards) {
    rc[c.r]++;
    sm[c.s] |= 1 << c.r;
    sc[c.s]++;
    all |= 1 << c.r;
  }
  let fs = -1;
  for (let s = 0; s < 4; s++) if (sc[s] >= 5) fs = s;
  if (fs >= 0) {
    const h = straightHigh(withAce(sm[fs]));
    if (h) return make(8, [h]);
  }
  let quad = 0;
  const trips: number[] = [];
  const pairs: number[] = [];
  for (let r = 14; r >= 2; r--) {
    if (rc[r] === 4) quad = r;
    else if (rc[r] === 3) trips.push(r);
    else if (rc[r] === 2) pairs.push(r);
  }
  const kickers = (exclude: number[], n: number): number[] => {
    const out: number[] = [];
    for (let r = 14; r >= 2 && out.length < n; r--) if (rc[r] > 0 && !exclude.includes(r)) out.push(r);
    return out;
  };
  if (quad) return make(7, [quad, ...kickers([quad], 1)]);
  if (trips.length && (trips.length >= 2 || pairs.length)) {
    const p = Math.max(trips[1] ?? 0, pairs[0] ?? 0);
    return make(6, [trips[0], p]);
  }
  if (fs >= 0) {
    const top: number[] = [];
    for (let r = 14; r >= 2 && top.length < 5; r--) if (sm[fs] & (1 << r)) top.push(r);
    return make(5, top);
  }
  const h = straightHigh(withAce(all));
  if (h) return make(4, [h]);
  if (trips.length) return make(3, [trips[0], ...kickers([trips[0]], 2)]);
  if (pairs.length >= 2) return make(2, [pairs[0], pairs[1], ...kickers([pairs[0], pairs[1]], 1)]);
  if (pairs.length === 1) return make(1, [pairs[0], ...kickers([pairs[0]], 3)]);
  return make(0, kickers([], 5));
}

export function categoryOf(score: number): number {
  return Math.floor(score / CAT_MUL);
}
function decode(score: number): number[] {
  const out: number[] = [];
  let s = score % CAT_MUL;
  for (let i = 0; i < 5; i++) {
    out.unshift(s % BASE);
    s = Math.floor(s / BASE);
  }
  return out;
}

const RANK_SING = ['', '', 'Due', 'Tre', 'Quattro', 'Cinque', 'Sei', 'Sette', 'Otto', 'Nove', 'Dieci', 'Fante', 'Donna', 'Re', 'Asso'];
const RANK_PLUR = ['', '', 'Due', 'Tre', 'Quattro', 'Cinque', 'Sei', 'Sette', 'Otto', 'Nove', 'Dieci', 'Fanti', 'Donne', 'Re', 'Assi'];
const RANK_AL: Record<number, string> = {
  5: 'al Cinque', 6: 'al Sei', 7: 'al Sette', 8: "all'Otto", 9: 'al Nove', 10: 'al Dieci',
  11: 'al Fante', 12: 'alla Donna', 13: 'al Re', 14: "all'Asso",
};

export function rankName(r: number): string {
  return RANK_SING[r] ?? '?';
}

/** Italian name of a score, e.g. "Full di Re", "Scala reale". */
export function scoreName(score: number): string {
  const cat = categoryOf(score);
  const d = decode(score);
  switch (cat) {
    case 0: return `Carta alta ${RANK_SING[d[0]]}`;
    case 1: return `Coppia di ${RANK_PLUR[d[0]]}`;
    case 2: return `Doppia coppia ${RANK_PLUR[d[0]]} e ${RANK_PLUR[d[1]]}`;
    case 3: return `Tris di ${RANK_PLUR[d[0]]}`;
    case 4: return `Scala ${RANK_AL[d[0]]}`;
    case 5: return `Colore ${RANK_AL[d[0]]}`;
    case 6: return `Full di ${RANK_PLUR[d[0]]}`;
    case 7: return `Poker di ${RANK_PLUR[d[0]]}`;
    default: return d[0] === 14 ? 'Scala reale' : `Scala colore ${RANK_AL[d[0]]}`;
  }
}

export interface HandEval {
  score: number;
  category: number;
  /** the best 5 cards */
  best: Card[];
  name: string;
}

function combos5(cards: readonly Card[]): Card[][] {
  const out: Card[][] = [];
  const n = cards.length;
  for (let a = 0; a < n - 4; a++)
    for (let b = a + 1; b < n - 3; b++)
      for (let c = b + 1; c < n - 2; c++)
        for (let d = c + 1; d < n - 1; d++)
          for (let e = d + 1; e < n; e++) out.push([cards[a], cards[b], cards[c], cards[d], cards[e]]);
  return out;
}

/** Full evaluation: score, best five cards and Italian name. Needs 5 to 7 cards. */
export function evaluateHand(cards: readonly Card[]): HandEval {
  if (cards.length < 5 || cards.length > 7) throw new Error('evaluateHand needs 5-7 cards');
  const score = evalScore(cards);
  let best: Card[] = cards.slice(0, 5);
  if (cards.length > 5) {
    for (const combo of combos5(cards)) {
      if (evalScore(combo) === score) {
        best = combo;
        break;
      }
    }
  }
  return { score, category: categoryOf(score), best, name: scoreName(score) };
}

/** Live label for 2..7 cards (below 5 cards: pair / high card / suited hint). */
export function liveLabel(cards: readonly Card[]): string {
  if (cards.length >= 5) return evaluateHand(cards).name;
  if (cards.length === 2) {
    const [a, b] = cards;
    if (a.r === b.r) return `Coppia di ${RANK_PLUR[a.r]}`;
    const hi = Math.max(a.r, b.r);
    const lo = Math.min(a.r, b.r);
    return `${RANK_SING[hi]}-${RANK_SING[lo]}${a.s === b.s ? ' · stesso seme' : ''}`;
  }
  return '';
}
