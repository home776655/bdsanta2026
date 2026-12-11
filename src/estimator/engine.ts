/**
 * Slot outcomes for the BdSound Estimator. Pure module: no DOM, no React.
 * Whatever the reels show, the estimate is always 2 weeks.
 */
import { pickPhrase, SLOT_PHRASES } from './phrases';

export type SymbolId = 'two' | 'bd' | 'bug' | 'coffee' | 'rocket' | 'chip' | 'scope' | 'meet' | 'hotfix';
/** Symbols of the normal combos (never the bonus ones). */
export const BASE_SYMBOLS: SymbolId[] = ['two', 'bd', 'bug', 'coffee', 'rocket', 'chip'];
/** Symbols that only appear when a bonus lands. */
export const BONUS_SYMBOLS: SymbolId[] = ['scope', 'meet', 'hotfix'];
export const ALL_SYMBOLS: SymbolId[] = [...BASE_SYMBOLS, ...BONUS_SYMBOLS];

export type OutcomeKind = 'jackpot' | 'triple' | 'pair' | 'near' | 'scope' | 'rerun' | 'hotfix' | 'plain';

export interface Outcome {
  kind: OutcomeKind;
  /** 3 reels x 3 rows [top, middle, bottom]; the payline is the middle row. */
  grid: SymbolId[][];
  /** Win multiplier of the bet (1 = bet back). */
  multiplier: number;
  /** Free respin (the bet is refunded). */
  respin: boolean;
  title: string;
  text: string;
  /** The estimate of this spin ("2 settimane", "14 giorni", ...), shown in the pop-up. */
  estimate: string;
}

/** Cumulative thresholds, tuned to a return of about 97% of the bet. */
const TABLE: Array<[number, OutcomeKind]> = [
  [0.04, 'jackpot'],
  [0.09, 'triple'],
  [0.13, 'scope'],
  [0.16, 'hotfix'],
  [0.2, 'rerun'],
  [0.36, 'pair'],
  [0.51, 'near'],
  [1, 'plain'],
];
export const MULTIPLIER: Record<OutcomeKind, number> = {
  jackpot: 10, triple: 4, scope: 2, hotfix: 3, rerun: 1, pair: 1, near: 0, plain: 0,
};

type Rng = () => number;
const pick = <T,>(a: T[], rng: Rng): T => a[Math.min(a.length - 1, Math.floor(rng() * a.length))];

function shuffle<T>(a: T[], rng: Rng): T[] {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}

/** Fills top and bottom rows around a payline; they never add a fake win on their own. */
function gridFor(mid: SymbolId[], rng: Rng, force?: Array<SymbolId | undefined>): SymbolId[][] {
  return mid.map((m, i) => {
    const f = force?.[i];
    const others = BASE_SYMBOLS.filter((s) => s !== m);
    const a = f ?? pick(others, rng);
    const b = pick(others.filter((s) => s !== a), rng);
    return f ? [f, m, b] : [a, m, b];
  });
}

/** Rolls one spin. `recent` is the phrase history for the anti repeat. */
export function rollOutcome(
  rng: Rng = Math.random,
  recent: string[] = [],
): { outcome: Outcome; recent: string[] } {
  const r = rng();
  const kind = TABLE.find(([t]) => r < t)![1];
  const ph = pickPhrase(SLOT_PHRASES, recent, rng, 4);
  const base = (mid: SymbolId[], title: string, text: string, force?: Array<SymbolId | undefined>, respin = false): Outcome => ({
    kind,
    grid: gridFor(mid, rng, force),
    multiplier: MULTIPLIER[kind],
    respin,
    title,
    text,
    estimate: ph.phrase.text,
  });
  let outcome: Outcome;
  switch (kind) {
    case 'jackpot':
      outcome = base(['two', 'two', 'two'], 'JACKPOT! 2 SETTIMANE', 'Tris di logo: stima certificata BdSound');
      break;
    case 'triple': {
      const s = pick(BASE_SYMBOLS.filter((x) => x !== 'two'), rng);
      outcome = base([s, s, s], ph.phrase.text, 'Tris! Puntata ×4');
      break;
    }
    case 'scope':
      outcome = base(['scope', 'scope', 'scope'], 'Scope creep! +2 settimane', 'Ora sono 2 settimane (quelle nuove incluse)');
      break;
    case 'hotfix':
      outcome = base(['hotfix', 'hotfix', 'hotfix'], 'Hotfix: 2 settimane anche lui', 'Urgente, ma sempre 2 settimane');
      break;
    case 'rerun':
      outcome = base(['meet', 'meet', 'meet'], 'Riunione di allineamento: rigira', 'Puntata rimborsata, si rigira gratis', undefined, true);
      break;
    case 'pair': {
      const s = pick(BASE_SYMBOLS.filter((x) => x !== 'two'), rng);
      const o = pick(BASE_SYMBOLS.filter((x) => x !== s && x !== 'two'), rng);
      const mid = shuffle<SymbolId>([s, s, o], rng);
      outcome = base(mid, ph.phrase.text, 'Coppia: puntata rimborsata');
      break;
    }
    case 'near': {
      // two logos on the payline, the third one just above or below it: a tease
      const o = pick(BASE_SYMBOLS.filter((x) => x !== 'two'), rng);
      outcome = base(['two', 'two', o], ph.phrase.text, 'Ci sei quasi: il jackpot era a un passo', [undefined, undefined, 'two']);
      break;
    }
    default: {
      const mid = shuffle(BASE_SYMBOLS.filter((x) => x !== 'two'), rng).slice(0, 3);
      outcome = base(mid, ph.phrase.text, 'Stima confermata: sempre quella');
    }
  }
  return { outcome, recent: ph.recent };
}

/** Random symbols for the blur part of a spinning reel (bonus ones are rare). */
export function fillerSymbols(count: number, rng: Rng = Math.random): SymbolId[] {
  return Array.from({ length: count }, () => (rng() < 0.12 ? pick(BONUS_SYMBOLS, rng) : pick(BASE_SYMBOLS, rng)));
}
