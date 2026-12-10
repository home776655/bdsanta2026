import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PERSONAS, decide, thinkDelay, type PersonaId } from './engine/ai';
import { mulberry32, sameCard, type Card } from './engine/cards';
import { liveLabel } from './engine/evaluator';
import {
  advance, applyAction, isLive, legalActions, potTotal, presetRaiseTo, type Action, type GameState, type Player,
} from './engine/game';
import { PhraseBook } from './engine/phrases';
import { SESSION_CONFIG, beginHand, blindsForHand, createSession, finishHand, type Session } from './engine/session';
import { EmptyCardSlot, PlayingCard } from './PlayingCard';
import { RobotBust } from './RobotBust';
import { ChiptuneSynth } from '../../utils/chiptune';
import './holdem.css';

const BOT_PERSONA: PersonaId[] = ['ceo', 'sales', 'ai', 'pm']; // seats 1..4
const ACT_LABEL: Record<string, string> = { fold: 'FOLD', check: 'CHECK', call: 'CALL', raise: 'RAISE', allin: 'ALL-IN' };
const fmt = (n: number) => n.toLocaleString('it-IT');

interface Bubble {
  id: number;
  text: string;
}

const INTRO_TITLE = 'ENGINEERING HOLD’EM';

function Seat({
  idx, player, session, turn, bubble, showdown, winSet, isButton, isSb, isBb,
}: {
  idx: number;
  player: Player | null;
  session: Session;
  turn: boolean;
  bubble?: Bubble;
  showdown: boolean;
  winSet: Card[];
  isButton: boolean;
  isSb: boolean;
  isBb: boolean;
}) {
  const persona = PERSONAS[BOT_PERSONA[idx - 1]];
  const info = session.seats[idx];
  const stack = player ? player.stack : info.stack;
  const out = player ? player.out : info.out;
  const folded = Boolean(player && !out && player.folded);
  const live = Boolean(player && isLive(player));
  const cls = ['hd-seat', `hd-seat-${idx}`, turn ? 'is-turn' : '', folded ? 'is-folded' : '', out ? 'is-out' : ''].join(' ');
  return (
    <div className={cls} data-seat={idx} data-testid={`seat-${persona.id}`}>
      {bubble && (
        <div key={bubble.id} className="hd-bubble" role="status">
          {bubble.text}
        </div>
      )}
      <div className="hd-bust">
        <RobotBust kind={persona.id} size={42} />
        {player?.lastAct && !out && <span className={`hd-act hd-act-${player.lastAct}`}>{ACT_LABEL[player.lastAct]}</span>}
        {out && <span className="hd-act hd-act-fold">FUORI</span>}
      </div>
      <div className="hd-minis">
        {live &&
          player!.hole.map((c, i) =>
            showdown ? (
              <PlayingCard key={i} card={c} size="mini" win={winSet.some((w) => sameCard(w, c))} dim={!winSet.some((w) => sameCard(w, c))} delay={i * 80} />
            ) : (
              <PlayingCard key={i} faceDown size="mini" />
            ),
          )}
      </div>
      <div className="hd-nameplate">
        <span className="hd-role">{persona.tag}</span>
        {isButton && <span className="hd-mark hd-mark-d">D</span>}
        {isSb && <span className="hd-mark">SB</span>}
        {isBb && <span className="hd-mark">BB</span>}
      </div>
      <div className="hd-stack">{fmt(stack)}</div>
      <div className="hd-bet-slot">
        {player && player.bet > 0 && (
          <span className="hd-bet">
            <i className="hd-chip" />
            {fmt(player.bet)}
          </span>
        )}
      </div>
    </div>
  );
}

export function HoldemGame() {
  const rngRef = useRef(mulberry32((Date.now() ^ 0x5bd1e995) >>> 0));
  const bookRef = useRef(new PhraseBook(mulberry32((Date.now() * 7) >>> 0)));
  const synthRef = useRef<ChiptuneSynth | null>(null);
  const bubbleTimers = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());
  const tickerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idRef = useRef(1);
  const doneRef = useRef<GameState | null>(null);

  const [introOpen, setIntroOpen] = useState(true);
  const [session, setSession] = useState<Session>(() => createSession(rngRef.current));
  const sessionRef = useRef<Session>(session);
  const [table, setTable] = useState<GameState | null>(null);
  const [bubbles, setBubbles] = useState<Record<number, Bubble>>({});
  const [ticker, setTicker] = useState<Bubble | null>(null);
  const [raiseTo, setRaiseTo] = useState(0);
  const [showEnd, setShowEnd] = useState(false);

  useEffect(() => {
    const synth = new ChiptuneSynth();
    synthRef.current = synth;
    const timers = bubbleTimers.current;
    return () => {
      synth.dispose();
      synthRef.current = null;
      timers.forEach((t) => clearTimeout(t));
      if (tickerTimer.current) clearTimeout(tickerTimer.current);
    };
  }, []);

  const showBubble = useCallback((seat: number, text: string) => {
    const id = idRef.current++;
    setBubbles((b) => ({ ...b, [seat]: { id, text } }));
    const old = bubbleTimers.current.get(seat);
    if (old) clearTimeout(old);
    bubbleTimers.current.set(
      seat,
      setTimeout(() => setBubbles((b) => {
        if (b[seat]?.id !== id) return b;
        const n = { ...b };
        delete n[seat];
        return n;
      }), 2600),
    );
  }, []);

  const showTicker = useCallback((text: string, ms = 3200) => {
    const id = idRef.current++;
    setTicker({ id, text });
    if (tickerTimer.current) clearTimeout(tickerTimer.current);
    tickerTimer.current = setTimeout(() => setTicker((t) => (t?.id === id ? null : t)), ms);
  }, []);

  const sfx = useCallback((kind: 'blip' | 'raise' | 'deal' | 'win' | 'lose' | 'allin' | 'fold') => {
    const s = synthRef.current;
    if (!s) return;
    if (kind === 'blip') s.playBlip(false);
    else if (kind === 'raise') s.playBlip(true);
    else if (kind === 'deal') s.playShoot();
    else if (kind === 'win') s.playPoint();
    else if (kind === 'lose') s.playFail();
    else if (kind === 'allin') s.playPowerup();
    else s.playHit();
  }, []);

  const startNext = useCallback(() => {
    setShowEnd(false);
    const cur = sessionRef.current;
    const r = beginHand(cur, rngRef.current);
    sessionRef.current = r.session;
    setSession(r.session);
    setTable(r.table);
    setBubbles({});
    sfx('deal');
    if (cur.rebuyJustHappened) showTicker(bookRef.current.system('rebuy'), 4200);
  }, [sfx, showTicker]);

  const handleStart = () => {
    setIntroOpen(false);
    startNext();
  };

  const restart = () => {
    const r = beginHand(createSession(rngRef.current), rngRef.current);
    sessionRef.current = r.session;
    setShowEnd(false);
    setSession(r.session);
    setTable(r.table);
    setBubbles({});
    sfx('deal');
  };

  const act = useCallback((state: GameState, seat: number, a: Action, bluff = false) => {
    const next = applyAction(state, a);
    const type = next.players[seat].lastAct ?? a.type;
    sfx(type === 'raise' ? 'raise' : type === 'allin' ? 'allin' : type === 'fold' ? 'fold' : 'blip');
    const book = bookRef.current;
    if (seat !== 0) {
      const id = BOT_PERSONA[seat - 1];
      const p = type === 'raise' || type === 'allin' ? 0.5 : type === 'fold' ? 0.16 : 0.12;
      if (book.chance(p)) showBubble(seat, book.character(id));
      if (bluff && (type === 'raise' || type === 'allin') && book.chance(0.4)) showTicker(book.system('botBluff'));
    }
    setTable(next);
    return next;
  }, [showBubble, showTicker, sfx]);

  // fix: Andrea all-in uses the dedicated key
  const humanAct = (a: Action) => {
    if (!table || table.phase !== 'betting' || table.current !== 0) return;
    const book = bookRef.current;
    const next = act(table, 0, a);
    if (next.players[0].lastAct === 'allin') showTicker(book.system('andreaAllIn'));
    else if (a.type === 'fold' && book.chance(0.6)) showTicker(book.system('fold'));
  };

  // game loop: bots act, streets are dealt
  useEffect(() => {
    if (introOpen || !table) return undefined;
    const fast = table.players[0].folded;
    if (table.phase === 'advance') {
      const t = setTimeout(() => {
        sfx('deal');
        setTable(advance(table));
      }, fast ? 250 : 650);
      return () => clearTimeout(t);
    }
    if (table.phase === 'betting' && table.current !== 0) {
      const seat = table.current;
      const t = setTimeout(() => {
        const d = decide(table, seat, PERSONAS[BOT_PERSONA[seat - 1]], rngRef.current, 250);
        act(table, seat, d.action, d.bluff);
      }, fast ? 120 : thinkDelay(rngRef.current));
      return () => clearTimeout(t);
    }
    return undefined;
  }, [table, introOpen, act, sfx]);

  // end of hand
  useEffect(() => {
    if (!table || table.phase !== 'done' || doneRef.current === table) return;
    doneRef.current = table;
    const r = table.result!;
    const me = table.players[0];
    const net = r.awards[0] - me.totalBet;
    const book = bookRef.current;
    if (net > 0) {
      sfx('win');
      showTicker(book.system('andreaWins'), 4000);
    } else if (net < 0 && !me.folded) {
      sfx('lose');
      showTicker(book.system('andreaLoses'), 4000);
    } else {
      sfx('blip');
    }
    const fin = finishHand(sessionRef.current, table);
    sessionRef.current = fin;
    setSession(fin);
  }, [table, sfx, showTicker]);

  const legal = useMemo(
    () => (table && table.phase === 'betting' && table.current === 0 ? legalActions(table) : null),
    [table],
  );

  useEffect(() => {
    if (legal?.raise) setRaiseTo(legal.raise.min);
  }, [legal]);

  const winSet: Card[] = table?.result?.showdown ? table.result.winningCards : [];
  const showdown = Boolean(table?.result?.showdown);
  const done = table?.phase === 'done';

  const me = table?.players[0] ?? null;
  const myLabel = useMemo(() => {
    if (!table || !me) return '';
    if (me.folded) return 'Hai foldato';
    return liveLabel([...me.hole, ...table.board]);
  }, [table, me]);

  const blinds = blindsForHand(Math.max(1, session.handNo));
  const pot = table ? potTotal(table) : 0;

  const renderResult = () => {
    if (!table?.result) return null;
    const r = table.result;
    const names = r.winners.map((w) => (w === 0 ? 'Andrea' : session.seats[w].name));
    const myWin = r.awards[0];
    let title: string;
    if (r.winners.length > 1) title = `Piatto diviso: ${names.join(' + ')}`;
    else if (r.winners[0] === 0) title = `Andrea vince ${fmt(myWin)}`;
    else title = `${names[0]} vince ${fmt(r.awards[r.winners[0]])}`;
    const over = session.status !== 'playing';
    return (
      <div className="hd-result" data-testid="hd-result">
        <div className={`hd-result-title ${myWin > 0 ? 'is-win' : ''}`}>{title}</div>
        <div className="hd-result-sub">{r.headline}</div>
        {session.rebuyJustHappened && <div className="hd-result-note">Budget extra approvato · +{fmt(SESSION_CONFIG.startStack)} chips</div>}
        <button type="button" className="hd-btn hd-btn-next" onClick={over ? () => setShowEnd(true) : startNext}>
          {over ? 'ESITO SESSIONE' : 'PROSSIMA MANO'}
        </button>
      </div>
    );
  };

  const canRaise = Boolean(legal?.raise && legal.raise.min < legal.raise.max);
  const clampRaise = (v: number) => (legal?.raise ? Math.max(legal.raise.min, Math.min(legal.raise.max, Math.round(v))) : v);
  const step = table?.bb ?? 20;
  const preset = (k: 'x2' | 'half' | 'pot') => {
    if (!table) return;
    const v = presetRaiseTo(table, k);
    if (v != null) setRaiseTo(v);
  };

  const renderBar = () => {
    if (done) return renderResult();
    const mine = Boolean(legal);
    return (
      <>
        <div className={`hd-raise-row ${canRaise ? '' : 'is-hidden'}`}>
          <div className="hd-stepper">
            <button type="button" aria-label="Meno" onClick={() => setRaiseTo(clampRaise(raiseTo - step))}>−</button>
            <output data-testid="raise-amount">{fmt(raiseTo)}</output>
            <button type="button" aria-label="Più" onClick={() => setRaiseTo(clampRaise(raiseTo + step))}>+</button>
          </div>
          <button type="button" className="hd-preset" onClick={() => preset('x2')}>2×</button>
          <button type="button" className="hd-preset" onClick={() => preset('half')}>½ pot</button>
          <button type="button" className="hd-preset" onClick={() => preset('pot')}>Pot</button>
        </div>
        <div className="hd-actions">
          <button type="button" className="hd-btn hd-btn-fold" disabled={!mine} onClick={() => humanAct({ type: 'fold' })}>
            <b>FOLD</b>
          </button>
          {legal?.canCheck || !mine ? (
            <button type="button" className="hd-btn hd-btn-call" disabled={!mine} onClick={() => humanAct({ type: 'check' })}>
              <b>CHECK</b>
            </button>
          ) : (
            <button type="button" className="hd-btn hd-btn-call" disabled={!mine} onClick={() => humanAct({ type: 'call' })}>
              <b>CALL</b>
              <small>{fmt(legal?.toCall ?? 0)}</small>
            </button>
          )}
          <button
            type="button"
            className="hd-btn hd-btn-raise"
            disabled={!mine || !canRaise}
            onClick={() => humanAct({ type: 'raise', amount: raiseTo })}
          >
            <b>{table && table.currentBet === 0 ? 'BET' : 'RAISE'}</b>
            <small>{canRaise ? fmt(raiseTo) : '—'}</small>
          </button>
          <button
            type="button"
            className="hd-btn hd-btn-allin"
            disabled={!mine || !legal || legal.allInTo <= 0}
            onClick={() => humanAct({ type: 'allin' })}
          >
            <b>ALL-IN</b>
            <small>{legal ? fmt(legal.allInTo) : '—'}</small>
          </button>
        </div>
      </>
    );
  };

  const seatProps = (i: number) => ({
    idx: i,
    player: table?.players[i] ?? null,
    session,
    turn: Boolean(table && table.phase === 'betting' && table.current === i),
    bubble: bubbles[i],
    showdown,
    winSet,
    isButton: table?.button === i,
    isSb: table?.sbSeat === i,
    isBb: table?.bbSeat === i,
  });

  const board = table?.board ?? [];
  const myTurn = Boolean(legal);

  return (
    <div className="hd-stage" data-testid="holdem">
      <div className="hd-topbar">
        <span className="hd-topbar-title">QUARTERLY REVIEW</span>
        <span className="hd-topbar-info">
          Mano <b>{Math.max(1, session.handNo)}</b>/{SESSION_CONFIG.totalHands} · Blinds <b>{blinds.sb}/{blinds.bb}</b> · Rebuy {SESSION_CONFIG.maxRebuys - session.rebuys}
        </span>
      </div>

      <div className="hd-table">
        <div className="hd-felt" aria-hidden="true" />
        <div className="hd-row hd-row-top">
          <Seat {...seatProps(2)} />
          <Seat {...seatProps(3)} />
        </div>
        <div className="hd-row hd-row-mid">
          <Seat {...seatProps(1)} />
          <div className="hd-center">
            <div className="hd-pot" data-testid="pot">
              <span className="hd-potchips" aria-hidden="true"><i className="hd-chip" /><i className="hd-chip" /><i className="hd-chip" /></span>
              <span className="hd-pot-label">PIATTO</span>
              <b>{fmt(pot)}</b>
            </div>
            <div className="hd-board">
              {[0, 1, 2, 3, 4].map((i) => {
                const c = board[i];
                if (!c) return <EmptyCardSlot key={i} />;
                const inWin = winSet.some((w) => sameCard(w, c));
                return (
                  <PlayingCard
                    key={`${c.r}-${c.s}`}
                    card={c}
                    delay={i < 3 ? i * 110 : 0}
                    win={showdown && inWin}
                    dim={showdown && !inWin}
                  />
                );
              })}
            </div>
            <div className="hd-ticker" aria-live="polite">{ticker && <span key={ticker.id}>{ticker.text}</span>}</div>
          </div>
          <Seat {...seatProps(4)} />
        </div>

        <div className={`hd-hero ${myTurn ? 'is-turn' : ''} ${me?.folded ? 'is-folded' : ''}`}>
          {bubbles[0] && <div className="hd-bubble">{bubbles[0].text}</div>}
          <div className="hd-hero-side">
            <div className="hd-nameplate">
              <span className="hd-role hd-role-me">ANDREA</span>
              {table?.button === 0 && <span className="hd-mark hd-mark-d">D</span>}
              {table?.sbSeat === 0 && <span className="hd-mark">SB</span>}
              {table?.bbSeat === 0 && <span className="hd-mark">BB</span>}
            </div>
            <div className="hd-stack hd-stack-me" data-testid="my-stack">{fmt(me ? me.stack : session.seats[0].stack)}</div>
            <div className="hd-bet-slot">
              {me && me.bet > 0 && (
                <span className="hd-bet"><i className="hd-chip" />{fmt(me.bet)}</span>
              )}
            </div>
            {me?.lastAct && <span className={`hd-act hd-act-${me.lastAct} hd-act-me`}>{ACT_LABEL[me.lastAct]}</span>}
          </div>
          <div className="hd-hero-cards">
            {me && me.hole.length === 2
              ? me.hole.map((c, i) => (
                  <PlayingCard
                    key={`${c.r}-${c.s}`}
                    card={c}
                    size="hero"
                    delay={i * 120}
                    win={showdown && winSet.some((w) => sameCard(w, c))}
                    dim={showdown && !winSet.some((w) => sameCard(w, c)) && !me.folded}
                  />
                ))
              : [0, 1].map((i) => <PlayingCard key={i} faceDown size="hero" />)}
          </div>
          <div className="hd-hero-label" data-testid="best-hand">
            {myLabel && <><span>La tua mano</span><b>{myLabel}</b></>}
          </div>
        </div>
      </div>

      <div className={`hd-bar ${done ? 'is-result' : ''} ${myTurn ? 'is-turn' : ''}`}>{renderBar()}</div>

      {introOpen && (
        <div className="hd-intro" role="dialog" aria-label="Istruzioni Engineering Hold’em">
          <h2>{INTRO_TITLE}</h2>
          <div className="hd-intro-kicker">Texas Hold’em · Management Edition</div>
          <p className="hd-intro-story">
            Cinque giocatori. Due carte personali. Cinque carte comuni.
            <br />
            Infinite possibilità di bluffare, sottostimare la complessità e promettere troppo.
          </p>
          <p className="hd-intro-story">
            Al tavolo siedono il CEO, il Sales Manager, l’AI Evangelist e il Project Manager.
          </p>
          <div className="hd-intro-bots" aria-hidden="true">
            {BOT_PERSONA.map((id) => (
              <div key={id}>
                <RobotBust kind={id} size={46} />
                <span>{PERSONAS[id].tag}</span>
              </div>
            ))}
          </div>
          <p className="hd-intro-story hd-intro-hint">
            Tu sei Andrea. Gioca bene, osserva gli avversari e cerca di capire chi sta bluffando.
          </p>
          <div className="hd-verdict">
            <span>ENGINEERING VERDICT</span>
            <em>Five minutes to learn. Two weeks to deliver.</em>
          </div>
          <button type="button" className="hd-start" onClick={handleStart} aria-label="Start">START</button>
          <div className="hd-intro-foot">Dopo START parte il gioco.</div>
        </div>
      )}

      {showEnd && session.status !== 'playing' && (
        <div className="hd-intro hd-end" role="dialog" aria-label="Esito sessione">
          <h2>{session.status === 'won' ? 'Quarterly review superata' : 'Quarterly review non superata'}</h2>
          <p className="hd-intro-story">{session.outcome}</p>
          <div className="hd-end-stats">
            <div><b>{fmt(session.seats[0].stack)}</b><span>chips di Andrea</span></div>
            <div><b>{session.handNo}/{SESSION_CONFIG.totalHands}</b><span>mani</span></div>
            <div><b>{session.rebuys}</b><span>rebuy usati</span></div>
          </div>
          <ul className="hd-end-list">
            {session.seats.map((s, i) => (
              <li key={i} className={i === 0 ? 'is-me' : ''}><span>{s.name}</span><b>{s.out ? 'fuori' : fmt(s.stack)}</b></li>
            ))}
          </ul>
          <button type="button" className="hd-start" onClick={restart}>RIGIOCA</button>
        </div>
      )}
    </div>
  );
}
