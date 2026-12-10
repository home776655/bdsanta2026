/**
 * Phrase lists and anti-repeat picking for the BdSound Estimator.
 * Every answer means "2 weeks". Pure module: no DOM, no React.
 */

export interface Phrase {
  id: string;
  text: string;
}

const mk = (prefix: string, texts: string[]): Phrase[] =>
  texts.map((text, i) => ({ id: `${prefix}${i}`, text }));

/** Slot machine reel phrases: the same duration written in many ways. */
export const SLOT_PHRASES: Phrase[] = mk('s', [
  '2 settimane',
  '10 giorni lavorativi',
  '336 ore',
  '14 giorni',
  'mezzo mese',
  '20160 minuti',
  '1.209.600 secondi',
  '0,038 anni',
  'un sprint',
  'una fortnight',
  '2 settimane (circa)',
  '2 × 7 giorni',
  '1/26 di anno',
  '2 settimane, tutto incluso',
]);

/** Filler phrases that scroll by on the reel while it spins. They are not answers. */
export const SLOT_FILLERS: Phrase[] = mk('f', [
  'Domani',
  'Ieri (già fatto)',
  '5 minuti',
  'Dipende',
  'Q4',
  'Dopo il meeting',
  'TBD',
  'Mai',
  'Venerdì',
  'Subito',
  'Boh',
  'A breve',
]);

/**
 * Pick a phrase different from the most recent ones.
 * `recentIds` is the history (oldest first); returns the pick and the new history.
 * `rng` returns a number in [0, 1).
 */
export function pickPhrase(
  list: Phrase[],
  recentIds: string[],
  rng: () => number = Math.random,
  memory = 3,
): { phrase: Phrase; recent: string[] } {
  if (list.length === 0) {
    throw new Error('pickPhrase: empty list');
  }
  const keep = Math.max(0, Math.min(memory, list.length - 1));
  const blocked = new Set(recentIds.slice(recentIds.length - keep));
  const pool = list.filter((p) => !blocked.has(p.id));
  const r = Math.min(Math.max(rng(), 0), 0.999999999);
  const phrase = pool[Math.floor(r * pool.length)];
  return { phrase, recent: [...recentIds, phrase.id].slice(-Math.max(memory, 1)) };
}

/** Pick `count` distinct fillers in random order (Fisher-Yates), for the reel strip. */
export function pickFillers(
  list: Phrase[],
  count: number,
  rng: () => number = Math.random,
): Phrase[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  const out: Phrase[] = [];
  for (let i = 0; i < count; i++) out.push(a[i % a.length]);
  return out;
}
