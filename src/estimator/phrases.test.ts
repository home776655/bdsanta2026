import { describe, expect, it } from 'vitest';
import {
  BALL_PHRASES,
  DICE_PHRASES,
  SLOT_FILLERS,
  SLOT_PHRASES,
  pickFillers,
  pickPhrase,
} from './phrases';

describe('phrase lists', () => {
  it('have unique ids and enough entries', () => {
    for (const list of [SLOT_PHRASES, BALL_PHRASES, DICE_PHRASES, SLOT_FILLERS]) {
      expect(new Set(list.map((p) => p.id)).size).toBe(list.length);
    }
    expect(BALL_PHRASES.length).toBeGreaterThanOrEqual(20);
    expect(SLOT_PHRASES.length).toBeGreaterThanOrEqual(9);
  });
  it('contain the required phrases', () => {
    const t = SLOT_PHRASES.map((p) => p.text);
    for (const s of ['2 settimane', '10 giorni lavorativi', '336 ore', '14 giorni', 'mezzo mese', '20160 minuti', '1.209.600 secondi', '0,038 anni', 'un sprint']) {
      expect(t).toContain(s);
    }
  });
});

describe('pickPhrase', () => {
  it('never repeats within the memory window', () => {
    let recent: string[] = [];
    let seed = 7;
    const rng = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    let prev = '';
    for (let i = 0; i < 500; i++) {
      const r = pickPhrase(BALL_PHRASES, recent, rng, 3);
      expect(r.phrase.id).not.toBe(prev);
      expect(recent.slice(-3)).not.toContain(r.phrase.id);
      prev = r.phrase.id;
      recent = r.recent;
    }
  });
  it('works with tiny lists', () => {
    const one = [{ id: 'a', text: 'a' }];
    expect(pickPhrase(one, ['a'], () => 0.5).phrase.id).toBe('a');
    const two = [{ id: 'a', text: 'a' }, { id: 'b', text: 'b' }];
    expect(pickPhrase(two, ['a'], () => 0.99).phrase.id).toBe('b');
  });
  it('handles rng edge values', () => {
    expect(() => pickPhrase(BALL_PHRASES, [], () => 1)).not.toThrow();
    expect(() => pickPhrase(BALL_PHRASES, [], () => 0)).not.toThrow();
  });
  it('throws on an empty list', () => {
    expect(() => pickPhrase([], [])).toThrow();
  });
});

describe('pickFillers', () => {
  it('returns the requested count', () => {
    expect(pickFillers(SLOT_FILLERS, 20)).toHaveLength(20);
  });
});
