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

/** Magic 8-ball answers (Italian office and engineering humor). */
export const BALL_PHRASES: Phrase[] = mk('b', [
  'Massì, 2 settimane e si fa',
  'Facciamo così, poi ci pensiamo',
  '2 settimane, ma non ti prometto niente',
  'Dipende… quindi 2 settimane',
  'Lo mettiamo nel prossimo sprint',
  'Ci sentiamo tra 2 settimane',
  'Le stime sono stime: 2 settimane',
  'Fra 2 settimane è già in produzione',
  'Con un po’ di fortuna, 2 settimane',
  '2 settimane, test inclusi (forse)',
  'Vedo… 2 settimane nel tuo futuro',
  'Lo chiedo al team, ma direi 2 settimane',
  'Basta un fine settimana. Cioè 2 settimane',
  'Non è un bug, sono 2 settimane',
  'Sul mio PC funziona in 2 settimane',
  'Prima la documentazione: 2 settimane',
  'Tecnicamente sì, in 2 settimane',
  'Ottima domanda: 2 settimane',
  'Segnati 2 settimane a calendario',
  'Rilasciamo in 2 settimane, parola di firmware',
]);

/** Line shown under the dice after the roll. */
export const DICE_PHRASES: Phrase[] = mk('d', [
  'Doppio uno: 2 settimane',
  'Occhi di serpente, stima di ferro',
  'Il dado è tratto: 2 settimane',
  'Fortuna? No, pianificazione',
  'Uno più uno: 2 settimane',
  'Tiro truccato? Mai: 2 settimane',
  'Statisticamente inevitabile',
  'Il generatore è certificato BdSound',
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
