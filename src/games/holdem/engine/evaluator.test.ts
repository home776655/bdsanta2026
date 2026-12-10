import { describe, expect, it } from 'vitest';
import { createDeck, mulberry32, parseCards, shuffle } from './cards';
import { evaluateHand, evalScore, liveLabel } from './evaluator';

const ev = (s: string) => evaluateHand(parseCards(s));
const sc = (s: string) => evalScore(parseCards(s));

describe('deck and shuffle', () => {
  it('has 52 unique cards and a seeded shuffle is deterministic', () => {
    const d = createDeck();
    expect(new Set(d.map((c) => c.r * 4 + c.s)).size).toBe(52);
    const a = shuffle(d, mulberry32(7)).map((c) => c.r * 4 + c.s);
    const b = shuffle(d, mulberry32(7)).map((c) => c.r * 4 + c.s);
    const c = shuffle(d, mulberry32(8)).map((c2) => c2.r * 4 + c2.s);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    expect([...a].sort((x, y) => x - y)).toEqual(d.map((x) => x.r * 4 + x.s).sort((x, y) => x - y));
  });
});

describe('evaluator categories', () => {
  it('names every category', () => {
    expect(ev('As 7d 4c 9h 2s Kd 3c').name).toBe('Carta alta Asso');
    expect(ev('As Ad 4c 9h 2s Kd 3c').name).toBe('Coppia di Assi');
    expect(ev('Ks Kd 4c 4h 2s 9d 3c').name).toBe('Doppia coppia Re e Quattro');
    expect(ev('Ks Kd Kc 4h 2s 9d 3c').name).toBe('Tris di Re');
    expect(ev('5s 6d 7c 8h 9s Kd 2c').name).toBe('Scala al Nove');
    expect(ev('As 9s 4s Js 2s Kd 3c').name).toBe("Colore all'Asso");
    expect(ev('Ks Kd Kc 4h 4s 9d 3c').name).toBe('Full di Re');
    expect(ev('Ks Kd Kc Kh 4s 9d 3c').name).toBe('Poker di Re');
    expect(ev('5s 6s 7s 8s 9s Kd 2c').name).toBe('Scala colore al Nove');
    expect(ev('As Ks Qs Js Ts 2d 3c').name).toBe('Scala reale');
  });
  it('orders categories strictly', () => {
    const order = [
      '2s 4d 6c 8h Ts Qd Ac',
      'As Ad 4c 9h 2s Kd 7c',
      'Ks Kd 4c 4h 2s 9d 7c',
      'Ks Kd Kc 4h 2s 9d 7c',
      '5s 6d 7c 8h 9s Kd 2c',
      'As 9s 4s Js 2s Kd 3c',
      'Ks Kd Kc 4h 4s 9d 3c',
      'Ks Kd Kc Kh 4s 9d 3c',
      '5s 6s 7s 8s 9s Kd 2c',
    ].map(sc);
    for (let i = 1; i < order.length; i++) expect(order[i]).toBeGreaterThan(order[i - 1]);
  });
  it('handles the wheel and the steel wheel', () => {
    const w = ev('As 2d 3c 4h 5s Kd 9c');
    expect(w.name).toBe('Scala al Cinque');
    expect(w.best.map((c) => c.r).sort((a, b) => a - b)).toEqual([2, 3, 4, 5, 14]);
    expect(sc('6s 2d 3c 4h 5s Kd 9c')).toBeGreaterThan(sc('As 2d 3c 4h 5s Kd 9c'));
    const sw = ev('As 2s 3s 4s 5s Kd 9c');
    expect(sw.name).toBe('Scala colore al Cinque');
    expect(sc('6s 2s 3s 4s 5s Kd 9c')).toBeGreaterThan(sw.score);
    expect(ev('As 2s 3s 4s 5s Ad 2d').name).toBe('Scala colore al Cinque');
  });
  it('prefers a straight flush over a flush/straight mix and a full over a flush', () => {
    expect(ev('5s 6s 7s 8s 9d Ts Kc').name).toBe('Colore al Dieci');
    expect(ev('5s 6s 7s 8s 9d Ts 2s').category).toBe(5);
    expect(ev('Ks Kd Kc 4s 4d 9s 3s').name).toBe('Full di Re');
  });
  it('picks the higher trips in a double-trips full and best pair', () => {
    expect(ev('Ks Kd Kc 4h 4s 4d 3c').name).toBe('Full di Re');
    expect(ev('Ks Kd Kc 4h 4s 9d 9c').name).toBe('Full di Re');
    expect(sc('Ks Kd Kc 4h 4s 9d 9c')).toBeGreaterThan(sc('Ks Kd Kc 4h 4s 2d 3c'));
  });
  it('compares kickers and detects ties', () => {
    expect(sc('As Ad Kc 9h 2s 5d 3c')).toBeGreaterThan(sc('As Ad Qc 9h 2s 5d 3c'));
    expect(sc('As Ad Kc Qh 2s 5d 3c')).toBeGreaterThan(sc('As Ad Kc Jh 2s 5d 3c'));
    // board plays: same score regardless of hole cards
    expect(sc('Ts Js Qd Kh Ac 2d 3c')).toBe(sc('Ts Js Qd Kh Ac 4d 5c'));
    expect(sc('Ks Kd 5c 5h 2s 9d 3c')).toBeGreaterThan(sc('Ks Kd 5c 5h 2s 8d 3c'));
    // two pair kicker may be the third pair
    expect(sc('Ks Kd 5c 5h 4s 4d 3c')).toBeGreaterThan(sc('Ks Kd 5c 5h 3s 2d 3c'));
  });
  it('returns the best five cards', () => {
    const e = ev('As Ad Ac Kh Ks 2d 3c');
    expect(e.best).toHaveLength(5);
    expect(e.name).toBe('Full di Assi');
    expect(e.best.filter((c) => c.r === 14)).toHaveLength(3);
    expect(e.best.filter((c) => c.r === 13)).toHaveLength(2);
  });
  it('live label', () => {
    expect(liveLabel(parseCards('As Ah'))).toBe('Coppia di Assi');
    expect(liveLabel(parseCards('As Kh'))).toBe('Asso-Re');
    expect(liveLabel(parseCards('As Ks'))).toBe('Asso-Re · stesso seme');
    expect(liveLabel(parseCards('As Kh Qd Jc 2s'))).toBe('Carta alta Asso');
  });
  it('random hands: score decode is consistent with evaluateHand', () => {
    const rng = mulberry32(3);
    for (let i = 0; i < 300; i++) {
      const cards = shuffle(createDeck(), rng).slice(0, 7);
      const e = evaluateHand(cards);
      expect(evalScore(e.best)).toBe(e.score);
    }
  });
});
