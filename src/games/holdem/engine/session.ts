/**
 * Session rules ("Quarterly review"): 5 seats, stack 1000, blinds 10/20 -> 20/40 -> 40/80 (every 5 hands),
 * 15 hands. Goal: be the chip leader after hand 15, or bust all the bots earlier.
 * Casual: when Andrea is broke the CEO approves an "arcade" rebuy (max 2); a third bust ends the session.
 */
import { mulberry32, type Rng } from './cards';
import { nextActiveSeat, startHand, type GameState } from './game';

export const SESSION_CONFIG = {
  startStack: 1000,
  totalHands: 15,
  handsPerLevel: 5,
  blindLevels: [
    [10, 20],
    [20, 40],
    [40, 80],
  ] as const,
  maxRebuys: 2,
};

export type SessionStatus = 'playing' | 'won' | 'lost';

export interface SeatInfo {
  name: string;
  tag: string;
  stack: number;
  out: boolean;
}

export interface Session {
  seats: SeatInfo[];
  button: number;
  handNo: number;
  rebuys: number;
  status: SessionStatus;
  /** line about how the session ended */
  outcome: string;
  /** Andrea was refinanced after the last hand */
  rebuyJustHappened: boolean;
}

export const SEAT_NAMES: { name: string; tag: string }[] = [
  { name: 'Andrea', tag: 'ANDREA' },
  { name: 'CEO', tag: 'CEO' },
  { name: 'Sales', tag: 'Sales' },
  { name: 'AI', tag: 'AI' },
  { name: 'PM', tag: 'PM' },
];

export function createSession(rng: Rng = mulberry32(Date.now())): Session {
  return {
    seats: SEAT_NAMES.map((n) => ({ ...n, stack: SESSION_CONFIG.startStack, out: false })),
    button: Math.floor(rng() * SEAT_NAMES.length),
    handNo: 0,
    rebuys: 0,
    status: 'playing',
    outcome: '',
    rebuyJustHappened: false,
  };
}

export function blindsForHand(handNo: number): { sb: number; bb: number } {
  const lvl = Math.min(
    SESSION_CONFIG.blindLevels.length - 1,
    Math.floor((Math.max(1, handNo) - 1) / SESSION_CONFIG.handsPerLevel),
  );
  const [sb, bb] = SESSION_CONFIG.blindLevels[lvl];
  return { sb, bb };
}

/** Begin the next hand: moves the button, returns the new session and table state. */
export function beginHand(session: Session, rng: Rng): { session: Session; table: GameState } {
  const handNo = session.handNo + 1;
  const button = nextActiveSeat(session.seats, session.button);
  const { sb, bb } = blindsForHand(handNo);
  const table = startHand(session.seats, button, sb, bb, rng);
  return { session: { ...session, handNo, button, rebuyJustHappened: false }, table };
}

/** Fold the finished hand into the session: stacks, busts, rebuy, goal check. */
export function finishHand(session: Session, table: GameState): Session {
  const seats = session.seats.map((s, i) => {
    const stack = table.players[i].stack;
    return { ...s, stack, out: i === 0 ? false : stack <= 0 };
  });
  let rebuys = session.rebuys;
  let rebuyJustHappened = false;
  let status: SessionStatus = 'playing';
  let outcome = '';
  if (seats[0].stack <= 0) {
    if (rebuys < SESSION_CONFIG.maxRebuys) {
      rebuys++;
      seats[0] = { ...seats[0], stack: SESSION_CONFIG.startStack };
      rebuyJustHappened = true;
    } else {
      status = 'lost';
      outcome = 'Budget esaurito. Il progetto viene cancellato.';
    }
  }
  if (status === 'playing') {
    const botsAlive = seats.slice(1).filter((s) => !s.out).length;
    if (botsAlive === 0) {
      status = 'won';
      outcome = 'Tutti i reparti sono stati riallocati. Quarterly review superata.';
    } else if (session.handNo >= SESSION_CONFIG.totalHands) {
      const top = Math.max(...seats.map((s) => s.stack));
      if (seats[0].stack >= top) {
        status = 'won';
        outcome = 'Andrea è il leader dei chips. Quarterly review superata.';
      } else {
        status = 'lost';
        outcome = 'Obiettivi trimestrali non raggiunti. Si consiglia un piano di miglioramento.';
      }
    }
  }
  return { ...session, seats, rebuys, rebuyJustHappened, status, outcome };
}
