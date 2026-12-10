/** Cards, deck and seeded RNG for Engineering Hold'em. Pure TS. */
export type Suit = 0 | 1 | 2 | 3; // clubs, diamonds, hearts, spades
export interface Card {
  /** 2..14 (14 = Ace) */
  r: number;
  s: Suit;
}
export type Rng = () => number;

export const SUIT_SYMBOLS = ['♣', '♦', '♥', '♠'] as const;
const RANK_CHARS: Record<number, string> = { 10: '10', 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };

export function rankLabel(r: number): string {
  return RANK_CHARS[r] ?? String(r);
}
export function isRedSuit(s: Suit): boolean {
  return s === 1 || s === 2;
}
export function cardId(c: Card): string {
  return `${rankLabel(c.r)}${SUIT_SYMBOLS[c.s]}`;
}
export function sameCard(a: Card, b: Card): boolean {
  return a.r === b.r && a.s === b.s;
}

/** Small fast seeded PRNG (mulberry32). */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createDeck(): Card[] {
  const d: Card[] = [];
  for (let s = 0; s < 4; s++) for (let r = 2; r <= 14; r++) d.push({ r, s: s as Suit });
  return d;
}

/** Fisher-Yates on a copy. */
export function shuffle<T>(arr: readonly T[], rng: Rng): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Parse "As Kh 9c" style (tests helper). Suits: c d h s. */
export function parseCards(text: string): Card[] {
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => {
      const rc = t.slice(0, -1).toUpperCase();
      const sc = t.slice(-1).toLowerCase();
      const r = rc === 'A' ? 14 : rc === 'K' ? 13 : rc === 'Q' ? 12 : rc === 'J' ? 11 : rc === 'T' ? 10 : Number(rc);
      const s = 'cdhs'.indexOf(sc) as Suit;
      if (!(r >= 2 && r <= 14) || s < 0) throw new Error(`bad card ${t}`);
      return { r, s };
    });
}
