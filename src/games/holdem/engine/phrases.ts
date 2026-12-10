/** Local phrase library (Italian) with random rotation without immediate repeats. */
import type { Rng } from './cards';
import type { PersonaId } from './ai';

export type SystemEvent =
  | 'andreaWins'
  | 'andreaLoses'
  | 'andreaAllIn'
  | 'botBluff'
  | 'fold'
  | 'rebuy';

export const CHARACTER_LINES: Record<PersonaId, string[]> = {
  ceo: [
    'Secondo me questa mano la vinciamo in cinque minuti.',
    'Bisogna credere nelle carte.',
    'Io rilancio. Poi vediamo come farlo funzionare.',
    "L'importante è l'entusiasmo.",
    'Sinergia sul flop!',
  ],
  sales: [
    'Ho già promesso il risultato al cliente.',
    'Bluff? No, no, piena fiducia nel valore.',
    'Le carte non sono ancora uscite, ma il deal è chiuso.',
    'Se parli con sicurezza, metà del lavoro è fatto.',
    'Offerta valida solo oggi.',
  ],
  ai: [
    'Secondo il mio modello, questa mano ha potenziale rivoluzionario.',
    "Tanto adesso c'è l'intelligenza artificiale.",
    'Sto leggendo il tavolo con un approccio predittivo.',
    'Ho fatto fine-tuning sul river.',
    'Ottimizzo il bluff con un prompt migliore.',
  ],
  pm: [
    'Io eviterei rischi non pianificati.',
    'Raise approvato solo se giustificato dal budget.',
    'Preferirei una strategia incrementale.',
    'Per me check.',
    'Serve una stima più precisa.',
  ],
};

export const SYSTEM_LINES: Record<SystemEvent, string[]> = {
  andreaWins: ['Andrea was right. Again.', 'Engineering review completed successfully.'],
  andreaLoses: ['Anche questa mano era più complessa del previsto.', 'Si consiglia una sessione di Emergency Cooling.'],
  andreaAllIn: ['Approccio incrementale momentaneamente sospeso.', 'Escalation rilevata.'],
  botBluff: ['Confidence level: 100%. Evidence level: limited.', 'Promessa commerciale rilevata.'],
  fold: ['Problema rimandato alla prossima iterazione.', 'Decisione prudente approvata.'],
  rebuy: [
    'Budget extra approvato. Il CEO lo chiama "investimento".',
    'Rifinanziamento Serie B concesso. Nessuna domanda.',
  ],
};

/** Picks lines at random, never the same line twice in a row for the same key. */
export class PhraseBook {
  private last = new Map<string, number>();

  constructor(private rng: Rng) {}

  private pickFrom(key: string, pool: readonly string[]): string {
    if (pool.length === 1) return pool[0];
    const prev = this.last.get(key) ?? -1;
    let i = Math.floor(this.rng() * pool.length);
    if (i === prev) i = (i + 1 + Math.floor(this.rng() * (pool.length - 1))) % pool.length;
    this.last.set(key, i);
    return pool[i];
  }

  character(id: PersonaId): string {
    return this.pickFrom(`c:${id}`, CHARACTER_LINES[id]);
  }

  system(ev: SystemEvent): string {
    return this.pickFrom(`s:${ev}`, SYSTEM_LINES[ev]);
  }

  /** true with probability p (uses the same rng) */
  chance(p: number): boolean {
    return this.rng() < p;
  }
}
