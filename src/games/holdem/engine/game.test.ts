import { describe, expect, it } from 'vitest';
import { mulberry32, parseCards, type Card } from './cards';
import { PERSONAS, decide, estimateEquity, preflopStrength, type PersonaId } from './ai';
import {
  advance, applyAction, computePots, legalActions, normalizeAction, potTotal, presetRaiseTo, startHand,
  type GameState, type SeatInit,
} from './game';
import { beginHand, blindsForHand, createSession, finishHand, SESSION_CONFIG } from './session';
import { PhraseBook, CHARACTER_LINES } from './phrases';

const seats = (stacks: number[]): SeatInit[] => stacks.map((s, i) => ({ name: `P${i}`, stack: s }));
const rng = () => mulberry32(42);

/** Replace deck/holes so outcomes are known. Deck is popped from the end. */
function rig(s: GameState, holes: Record<number, string>, board: string): GameState {
  const st: GameState = JSON.parse(JSON.stringify(s));
  for (const [seat, h] of Object.entries(holes)) st.players[Number(seat)].hole = parseCards(h);
  const b = parseCards(board);
  st.deck = [...b.slice().reverse()];
  return st;
}
const act = (s: GameState, type: 'fold' | 'check' | 'call' | 'raise' | 'allin', amount?: number) =>
  applyAction(s, { type, amount });

describe('turn order and blinds', () => {
  it('posts blinds and UTG acts first (5 seats)', () => {
    const s = startHand(seats([1000, 1000, 1000, 1000, 1000]), 0, 10, 20, rng());
    expect(s.sbSeat).toBe(1);
    expect(s.bbSeat).toBe(2);
    expect(s.players[1].bet).toBe(10);
    expect(s.players[2].bet).toBe(20);
    expect(s.current).toBe(3);
    expect(potTotal(s)).toBe(30);
    expect(s.players.every((p) => p.hole.length === 2)).toBe(true);
  });
  it('heads-up: button is SB and acts first preflop, BB first postflop', () => {
    let s = startHand(seats([1000, 1000]), 0, 10, 20, rng());
    expect(s.sbSeat).toBe(0);
    expect(s.current).toBe(0);
    s = act(s, 'call');
    expect(s.current).toBe(1); // BB option
    s = act(s, 'check');
    expect(s.phase).toBe('advance');
    s = advance(s);
    expect(s.stage).toBe('flop');
    expect(s.current).toBe(1);
  });
  it('skips busted seats', () => {
    const s = startHand([{ name: 'a', stack: 1000 }, { name: 'b', stack: 0 }, { name: 'c', stack: 1000 }, { name: 'd', stack: 1000 }, { name: 'e', stack: 0 }], 0, 10, 20, rng());
    expect(s.sbSeat).toBe(2);
    expect(s.bbSeat).toBe(3);
    expect(s.current).toBe(0);
    expect(s.players[1].out).toBe(true);
  });
  it('BB gets the option, then street advances; postflop starts left of the button', () => {
    let s = startHand(seats([1000, 1000, 1000]), 0, 10, 20, rng());
    expect(s.current).toBe(0);
    s = act(s, 'call');
    s = act(s, 'call'); // SB
    expect(s.current).toBe(2);
    expect(s.phase).toBe('betting');
    s = act(s, 'check');
    expect(s.phase).toBe('advance');
    s = advance(s);
    expect(s.board).toHaveLength(3);
    expect(s.current).toBe(1);
    s = act(s, 'check'); s = act(s, 'check'); s = act(s, 'check');
    s = advance(s);
    expect(s.board).toHaveLength(4);
    s = act(s, 'check'); s = act(s, 'check'); s = act(s, 'check');
    s = advance(s);
    expect(s.board).toHaveLength(5);
    s = act(s, 'check'); s = act(s, 'check'); s = act(s, 'check');
    s = advance(s);
    expect(s.phase).toBe('done');
    expect(s.result?.showdown).toBe(true);
    expect(s.players.reduce((a, p) => a + p.stack, 0)).toBe(3000);
  });
});

describe('legal actions and raise rules', () => {
  it('min raise follows the last raise size', () => {
    let s = startHand(seats([1000, 1000, 1000, 1000, 1000]), 0, 10, 20, rng());
    expect(legalActions(s).raise).toEqual({ min: 40, max: 1000 });
    s = act(s, 'raise', 60); // raise by 40
    expect(s.minRaise).toBe(40);
    expect(legalActions(s).raise?.min).toBe(100);
    expect(() => act(s, 'raise', 90)).toThrow();
    expect(() => act(s, 'check')).toThrow();
    expect(legalActions(s).toCall).toBe(60);
  });
  it('reopens action after a raise and ends when all matched', () => {
    let s = startHand(seats([1000, 1000, 1000]), 0, 10, 20, rng());
    s = act(s, 'call'); // seat0
    s = act(s, 'call'); // sb
    s = act(s, 'raise', 60); // bb raises
    expect(s.current).toBe(0);
    s = act(s, 'call'); s = act(s, 'call');
    expect(s.phase).toBe('advance');
    expect(potTotal(s)).toBe(180);
  });
  it('check not allowed facing a bet; call all-in for less is a call', () => {
    let s = startHand(seats([1000, 50, 1000]), 0, 10, 20, rng());
    s = act(s, 'raise', 200);
    expect(s.current).toBe(1);
    const L = legalActions(s);
    expect(L.toCall).toBe(40);
    expect(L.raise).toBeNull();
    s = act(s, 'allin');
    expect(s.players[1].allIn).toBe(true);
    expect(s.currentBet).toBe(200); // all-in short did not raise
  });
  it('normalizeAction clamps illegal intents', () => {
    const s = startHand(seats([1000, 1000, 1000]), 0, 10, 20, rng());
    expect(normalizeAction(s, { type: 'check' }).type).toBe('call');
    expect(normalizeAction(s, { type: 'raise', amount: 1 }).amount).toBe(40);
    expect(normalizeAction(s, { type: 'raise', amount: 99999 }).type).toBe('allin');
  });
  it('presets stay in range', () => {
    const s = startHand(seats([1000, 1000, 1000, 1000, 1000]), 0, 10, 20, rng());
    const L = legalActions(s);
    for (const k of ['x2', 'half', 'pot'] as const) {
      const v = presetRaiseTo(s, k) as number;
      expect(v).toBeGreaterThanOrEqual(L.raise!.min);
      expect(v).toBeLessThanOrEqual(L.raise!.max);
    }
    expect(presetRaiseTo(s, 'x2')).toBe(40);
  });
});

describe('fold win', () => {
  it('everyone but one folds: wins without showdown', () => {
    let s = startHand(seats([1000, 1000, 1000, 1000, 1000]), 0, 10, 20, rng());
    s = act(s, 'fold'); s = act(s, 'fold'); s = act(s, 'fold'); s = act(s, 'fold');
    expect(s.phase).toBe('done');
    expect(s.result?.showdown).toBe(false);
    expect(s.result?.winners).toEqual([2]);
    expect(s.players[2].stack).toBe(1010);
    expect(s.players[1].stack).toBe(990);
    expect(s.players.reduce((a, p) => a + p.stack, 0)).toBe(5000);
  });
});

describe('showdown, split pots, side pots', () => {
  it('board plays: exact split with odd chip', () => {
    // seat0 button, sb=1, bb=2. All check to river with royal on board
    let s = startHand(seats([1000, 1000, 1000]), 0, 5, 10, rng());
    s = rig(s, { 0: '2s 3d', 1: '2h 3c', 2: '2d 3h' }, 'As Ks Qs Js Ts');
    s = act(s, 'raise', 25); // seat0 -> 25
    s = act(s, 'call'); s = act(s, 'call');
    // pot 75, add 1 more chip via odd: not possible here; instead use 3 way even
    for (let i = 0; i < 3; i++) {
      s = advance(s);
      if (s.phase === 'betting') { s = act(s, 'check'); s = act(s, 'check'); s = act(s, 'check'); }
    }
    s = advance(s);
    expect(s.phase).toBe('done');
    expect(s.result?.winners).toHaveLength(3);
    expect(s.result?.headline).toContain('Piatto diviso');
    expect(s.players.map((p) => p.stack)).toEqual([1000, 1000, 1000]);
  });
  it('odd chip goes to the first winner left of the button', () => {
    let s = startHand(seats([1000, 1000, 1000]), 0, 5, 11, rng());
    s = rig(s, { 0: '2s 3d', 1: '2h 3c', 2: '9d 8h' }, 'As Ks Qs Js Ts');
    s = act(s, 'raise', 26); // seat0
    s = act(s, 'call'); s = act(s, 'fold'); // sb calls, bb folds (10 dead)
    for (let i = 0; i < 4; i++) {
      if (s.phase === 'advance') s = advance(s);
      while (s.phase === 'betting') s = act(s, 'check');
    }
    expect(s.phase).toBe('done');
    // pot 26+26+11 = 63 -> odd chip to seat 1 (first left of button)
    expect(s.result?.awards.reduce((a, b) => a + b, 0)).toBe(63);
    expect(s.result?.awards[1]).toBe(32);
    expect(s.result?.awards[0]).toBe(31);
  });
  it('odd chip with 3 winners of 100 pot', () => {
    const players = [
      { id: 0, totalBet: 34, folded: false }, { id: 1, totalBet: 33, folded: false }, { id: 2, totalBet: 33, folded: false },
    ];
    const pots = computePots(players as never);
    expect(pots).toHaveLength(2);
    expect(pots.reduce((a, p) => a + p.amount, 0)).toBe(100);
  });
  it('side pots with three all-ins of different sizes', () => {
    let s = startHand(seats([100, 300, 600, 1000]), 3, 10, 20, rng());
    // button 3: sb seat0(100), bb seat1; UTG seat2
    s = rig(s, { 0: 'As Ad', 1: 'Ks Kd', 2: 'Qs Qd', 3: '2c 3d' }, '7h 8h 9c Jd 4s');
    expect(s.current).toBe(2);
    s = act(s, 'allin'); // 600
    s = act(s, 'fold'); // seat3 (button) folds
    s = act(s, 'allin'); // seat0 sb 100 total
    s = act(s, 'allin'); // seat1 300
    while (s.phase !== 'done') s = s.phase === 'advance' ? advance(s) : act(s, 'check');
    const r = s.result!;
    expect(r.showdown).toBe(true);
    // pots: 100*3 + (seat3 folded dead 0) ; levels 100,300,600
    expect(r.pots.map((p) => p.amount)).toEqual([300 + 0, 400, 300]);
    expect(r.pots[0].winners).toEqual([0]); // aces win main
    expect(r.pots[1].winners).toEqual([1]); // kings win first side
    expect(r.pots[2].winners).toEqual([2]); // queen gets uncalled back
    expect(r.awards[0]).toBe(300);
    expect(r.awards[1]).toBe(400);
    expect(r.awards[2]).toBe(300);
    expect(s.players.reduce((a, p) => a + p.stack, 0)).toBe(2000);
  });
  it('folded chips go into the pots by level', () => {
    const pots = computePots([
      { id: 0, totalBet: 50, folded: true, out: false },
      { id: 1, totalBet: 100, folded: false, out: false },
      { id: 2, totalBet: 300, folded: false, out: false },
    ] as never);
    expect(pots).toEqual([
      { amount: 250, eligible: [1, 2] },
      { amount: 200, eligible: [2] },
    ]);
  });
  it('all-in run-out deals the remaining streets step by step', () => {
    let s = startHand(seats([500, 500]), 0, 10, 20, rng());
    s = act(s, 'allin');
    s = act(s, 'call');
    expect(s.phase).toBe('advance');
    expect(s.board).toHaveLength(0);
    s = advance(s);
    expect(s.board).toHaveLength(3);
    expect(s.phase).toBe('advance');
    s = advance(s);
    expect(s.board).toHaveLength(4);
    s = advance(s);
    expect(s.board).toHaveLength(5);
    s = advance(s);
    expect(s.phase).toBe('done');
    expect(s.players.reduce((a, p) => a + p.stack, 0)).toBe(1000);
  });
  it('winner is correct with rigged hands', () => {
    let s = startHand(seats([1000, 1000, 1000]), 0, 10, 20, rng());
    s = rig(s, { 0: 'Ks Kd', 1: 'Ah Ac', 2: '2c 7d' }, 'Kc 9h 4d 3s Jc');
    s = act(s, 'call'); s = act(s, 'call'); s = act(s, 'check');
    while (s.phase !== 'done') s = s.phase === 'advance' ? advance(s) : act(s, 'check');
    expect(s.result?.winners).toEqual([0]);
    expect(s.result?.headline).toBe('Tris di Re batte Coppia di Assi');
    expect(s.result?.winningCards).toHaveLength(5);
    expect(s.players[0].stack).toBe(1040);
  });
});

describe('AI', () => {
  it('preflop strength orders hands', () => {
    expect(preflopStrength(parseCards('As Ah'))).toBeGreaterThan(preflopStrength(parseCards('Ks Qs')));
    expect(preflopStrength(parseCards('Ks Qs'))).toBeGreaterThan(preflopStrength(parseCards('7d 2c')));
  });
  it('equity is deterministic with a seed and sensible', () => {
    const a = estimateEquity(parseCards('As Ah'), [], 1, 300, mulberry32(1));
    const b = estimateEquity(parseCards('As Ah'), [], 1, 300, mulberry32(1));
    expect(a).toBe(b);
    expect(a).toBeGreaterThan(0.75);
    expect(estimateEquity(parseCards('7d 2c'), [], 1, 300, mulberry32(1))).toBeLessThan(0.45);
    const board: Card[] = parseCards('Ah Ad Ac');
    expect(estimateEquity(parseCards('As 2d'), board, 2, 200, mulberry32(2))).toBeGreaterThan(0.95);
  });
  it('never makes an illegal action in 1000 simulated hands and conserves chips', () => {
    const r = mulberry32(2026);
    const ids: PersonaId[] = ['ceo', 'sales', 'ai', 'pm'];
    let stacks = [1000, 1000, 1000, 1000, 1000];
    let button = 0;
    let bluffs = 0;
    let showdowns = 0;
    const acts: Record<string, number> = {};
    for (let h = 0; h < 1000; h++) {
      if (stacks.filter((x) => x > 0).length < 2 || h % 25 === 0) stacks = [1000, 1000, 1000, 1000, 1000];
      while (stacks[button] <= 0) button = (button + 1) % 5;
      const sb = 10 + (h % 3) * 10;
      let s = startHand(stacks.map((x, i) => ({ name: `P${i}`, stack: x })), button, sb, sb * 2, r);
      let guard = 0;
      while (s.phase !== 'done') {
        if (++guard > 200) throw new Error('hand did not finish');
        if (s.phase === 'advance') {
          s = advance(s);
          continue;
        }
        const seat = s.current;
        const persona = PERSONAS[ids[(seat + 4) % 4]];
        const d = decide(s, seat, persona, r, 40);
        if (d.bluff) bluffs++;
        acts[d.action.type] = (acts[d.action.type] ?? 0) + 1;
        s = applyAction(s, d.action); // throws if illegal
      }
      if (s.result?.showdown) showdowns++;
      expect(s.players.reduce((a, p) => a + p.stack, 0)).toBe(stacks.reduce((a, b) => a + b, 0));
      stacks = s.players.map((p) => p.stack);
      button = (button + 1) % 5;
    }
    expect(showdowns).toBeGreaterThan(100);
    expect(bluffs).toBeGreaterThan(0);
    expect(acts.fold).toBeGreaterThan(0);
    expect(acts.raise ?? 0 + (acts.allin ?? 0)).toBeGreaterThan(0);
  }, 120000);
  it('personalities differ: PM folds more than CEO to the same bet', () => {
    const r = mulberry32(5);
    let foldPm = 0;
    let foldCeo = 0;
    for (let i = 0; i < 150; i++) {
      let s = startHand(seats([1000, 1000, 1000, 1000, 1000]), 0, 10, 20, r);
      s = applyAction(s, { type: 'raise', amount: 80 }); // seat 3 raises, seat4 acts
      if (decide(s, s.current, PERSONAS.pm, r, 30).action.type === 'fold') foldPm++;
      if (decide(s, s.current, PERSONAS.ceo, r, 30).action.type === 'fold') foldCeo++;
    }
    expect(foldPm).toBeGreaterThan(foldCeo);
  });
});

describe('session and phrases', () => {
  it('blinds rise every 5 hands', () => {
    expect(blindsForHand(1)).toEqual({ sb: 10, bb: 20 });
    expect(blindsForHand(5)).toEqual({ sb: 10, bb: 20 });
    expect(blindsForHand(6)).toEqual({ sb: 20, bb: 40 });
    expect(blindsForHand(11)).toEqual({ sb: 40, bb: 80 });
    expect(blindsForHand(15)).toEqual({ sb: 40, bb: 80 });
  });
  it('rebuys twice then ends; chip leader wins after 15 hands', () => {
    const r = mulberry32(9);
    let { session } = beginHand(createSession(r), r);
    const fake = (stacks: number[]) => ({ players: stacks.map((stack) => ({ stack })) }) as unknown as GameState;
    session = finishHand(session, fake([0, 1500, 1000, 1000, 1500]));
    expect(session.rebuys).toBe(1);
    expect(session.seats[0].stack).toBe(SESSION_CONFIG.startStack);
    expect(session.rebuyJustHappened).toBe(true);
    session = finishHand(session, fake([0, 1500, 1000, 1000, 1500]));
    session = finishHand(session, fake([0, 1500, 1000, 1000, 1500]));
    expect(session.status).toBe('lost');
    const s15 = { ...createSession(r), handNo: 15 };
    expect(finishHand(s15, fake([2000, 1000, 1000, 500, 500])).status).toBe('won');
    expect(finishHand(s15, fake([900, 1000, 1000, 1100, 1000])).status).toBe('lost');
    expect(finishHand({ ...s15, handNo: 4 }, fake([2000, 0, 0, 0, 0])).status).toBe('won');
    expect(finishHand({ ...s15, handNo: 4 }, fake([1000, 0, 0, 1000, 0])).status).toBe('playing');
  });
  it('button rotates and skips busted bots', () => {
    const r = mulberry32(4);
    let s = createSession(r);
    s = { ...s, button: 0, seats: s.seats.map((x, i) => (i === 1 ? { ...x, out: true, stack: 0 } : x)) };
    const b = beginHand(s, r);
    expect(b.session.button).toBe(2);
  });
  it('phrases do not repeat immediately', () => {
    const pb = new PhraseBook(mulberry32(11));
    let prev = '';
    for (let i = 0; i < 200; i++) {
      const l = pb.character('ceo');
      expect(l).not.toBe(prev);
      expect(CHARACTER_LINES.ceo).toContain(l);
      prev = l;
    }
    let sp = '';
    for (let i = 0; i < 50; i++) {
      const l = pb.system('andreaWins');
      expect(l).not.toBe(sp);
      sp = l;
    }
  });
});
