import { useCallback, useEffect, useRef, useState } from 'react';
import { Bug, Clock, Coffee, Coins, Cpu, Maximize2, Rocket, Users, Wrench, Zap } from 'lucide-react';
import { fillerSymbols, rollOutcome, type Outcome, type SymbolId } from './engine';
import { canSpin, cycleBet, loadState, refill, saveState, settle, type SlotState } from './store';
import { useShake, vibrate, type EstimatorSfx } from './hooks';
import { MotionHint } from './MotionHint';

function Sym({ id }: { id: SymbolId }) {
  const p = { size: 30, strokeWidth: 2.2 } as const;
  switch (id) {
    case 'two':
      return (
        <span className="sl-logo">
          <b>2</b>
          <i>SETT.</i>
        </span>
      );
    case 'bd':
      return <span className="sl-bd">BD</span>;
    case 'bug':
      return <Bug {...p} className="s-bug" />;
    case 'coffee':
      return <Coffee {...p} className="s-coffee" />;
    case 'rocket':
      return <Rocket {...p} className="s-rocket" />;
    case 'chip':
      return <Cpu {...p} className="s-chip" />;
    case 'scope':
      return <Maximize2 {...p} className="s-scope" />;
    case 'meet':
      return <Users {...p} className="s-meet" />;
    default:
      return <Wrench {...p} className="s-hotfix" />;
  }
}

type Phase = 'idle' | 'spinning' | 'result';
const DURS = [1500, 2100, 2700];

export function SlotMachine({ sfx }: { sfx: EstimatorSfx }) {
  const strips = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
  const win = useRef<HTMLDivElement>(null);
  const recent = useRef<string[]>([]);
  const timers = useRef<number[]>([]);
  const anims = useRef<Animation[]>([]);
  const busy = useRef(false);
  const [st, setSt] = useState<SlotState>(() => loadState(typeof localStorage === 'undefined' ? null : localStorage));
  const stRef = useRef(st);
  stRef.current = st;
  const [reels, setReels] = useState<SymbolId[][]>([
    ['bug', 'two', 'coffee'],
    ['rocket', 'bd', 'chip'],
    ['coffee', 'two', 'bug'],
  ]);
  const [phase, setPhase] = useState<Phase>('idle');
  const [stopped, setStopped] = useState(0);
  const [out, setOut] = useState<Outcome | null>(null);
  const [pending, setPending] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [popGain, setPopGain] = useState(0);
  const [popup, setPopup] = useState(false);
  const spinRef = useRef<(free?: boolean) => void>(() => {});

  useEffect(() => saveState(typeof localStorage === 'undefined' ? null : localStorage, st), [st]);
  useEffect(
    () => () => {
      timers.current.forEach((t) => window.clearTimeout(t));
      anims.current.forEach((a) => a.cancel());
    },
    [],
  );
  const later = (fn: () => void, ms: number) => timers.current.push(window.setTimeout(fn, ms));

  const showToasts = (list: string[]) => {
    list.forEach((t, i) =>
      later(() => {
        setToast(t);
        later(() => setToast((c) => (c === t ? null : c)), 2800);
      }, 900 + i * 3000),
    );
  };

  const spin = useCallback(
    (free = false) => {
      if (busy.current) return;
      let cur = stRef.current;
      if (!canSpin(cur, free)) {
        const r = refill(cur);
        setSt(r.state);
        setOut(null);
        setPhase('idle');
        showToasts(r.toasts);
        sfx.win();
        return;
      }
      busy.current = true;
      const bet = cur.bet;
      const { outcome, recent: rc } = rollOutcome(Math.random, recent.current);
      recent.current = rc;
      setPending(free ? 0 : bet);
      setPhase('spinning');
      setStopped(0);
      setOut(null);
      setPopGain(0);
      setPopup(false);
      sfx.shake();
      vibrate([25, 30, 25]);
      const teaser = outcome.kind === 'near' || outcome.kind === 'jackpot';
      const prev = reels;
      const next = prev.map((p, i) => [...p, ...fillerSymbols(9 + i * 5), ...outcome.grid[i]]);
      setReels(next);
      requestAnimationFrame(() => {
        const row = (win.current?.offsetHeight ?? 141) / 3;
        const durs = DURS.map((d, i) => (i === 2 && teaser ? d + 1000 : d));
        anims.current = strips.map((r, i) => {
          const el = r.current!;
          const to = -(next[i].length - 3) * row;
          return el.animate(
            [
              { transform: 'translateY(0)', filter: 'blur(0px)', offset: 0, easing: 'cubic-bezier(.5,0,.9,.6)' },
              { transform: `translateY(${to * 0.2}px)`, filter: 'blur(3px)', offset: 0.18, easing: 'linear' },
              { transform: `translateY(${to * 0.8}px)`, filter: 'blur(3px)', offset: 0.7, easing: 'cubic-bezier(.2,.7,.3,1)' },
              { transform: `translateY(${to - 14}px)`, filter: 'blur(0px)', offset: 0.9, easing: 'ease-in-out' },
              { transform: `translateY(${to}px)`, filter: 'blur(0px)', offset: 1 },
            ],
            { duration: durs[i], fill: 'forwards' },
          );
        });
        for (let i = 0; i < 24; i++) later(() => sfx.tick(), Math.pow(i / 23, 1.8) * durs[0] * 0.95);
        durs.forEach((d, i) =>
          later(() => {
            sfx.thud();
            vibrate(20);
            setStopped(i + 1);
          }, d),
        );
        later(() => {
          anims.current.forEach((a) => a.cancel());
          anims.current = [];
          setReels(outcome.grid);
          cur = stRef.current;
          const r = settle(cur, outcome, free);
          setSt(r.state);
          setPending(0);
          setOut(outcome);
          setPhase('result');
          setPopGain(r.payout);
          setPopup(true);
          later(() => setPopup(false), outcome.kind === 'jackpot' ? 2300 : 1800);
          showToasts(r.toasts);
          busy.current = false;
          if (outcome.kind === 'jackpot') {
            sfx.win();
            for (let k = 1; k < 9; k++) later(() => sfx.tick(), k * 140);
            later(() => sfx.win(), 1300);
            vibrate([80, 40, 80, 40, 80, 40, 200]);
          } else if (r.payout > 0) {
            sfx.win();
            vibrate([60, 40, 90]);
          } else if (outcome.kind === 'near') {
            sfx.thud();
            vibrate([50, 80, 50]);
          }
          if (outcome.respin) later(() => spinRef.current(true), 1500);
        }, durs[2] + 150);
      });
    },
    [reels, sfx],
  );
  spinRef.current = spin;

  useShake(() => spin(), true);
  const spinning = phase === 'spinning';
  const kind = phase === 'result' ? out?.kind : undefined;
  const broke = !spinning && !canSpin(st);
  const credits = st.credits - pending;
  const lit = kind === 'jackpot' || kind === 'triple' || kind === 'scope' || kind === 'hotfix';
  const bigWin = kind === 'jackpot';

  return (
    <div className="est-stage sl-stage">
      <div className="sl-hud">
        <div className="sl-credits" aria-label="Ore-uomo">
          <Coins size={16} />
          <b>{credits}</b>
          <span>ore-uomo</span>
          {popGain > 0 && <em key={st.stats.spins}>+{popGain}</em>}
        </div>
        <button type="button" className="sl-bet" onClick={() => setSt(cycleBet(st))} disabled={spinning} aria-label="Cambia puntata">
          <Zap size={13} /> Puntata {st.bet}
        </button>
      </div>
      <div className={`sl-machine ${spinning ? 'spinning' : ''} ${phase === 'result' ? 'win' : ''} ${bigWin ? 'jackpot' : ''} ${kind === 'near' ? 'near' : ''}`}>
        <div className="sl-marquee">
          <div className="sl-title">BdSound Slots</div>
        </div>
        <div className="sl-body">
          <div className="sl-cabinet">
            <div className="sl-window" ref={win}>
              {reels.map((col, i) => (
                <div className={`sl-reel ${spinning && stopped <= i ? 'run' : ''} ${spinning && stopped === i + 1 ? 'land' : ''}`} key={i}>
                  <div className="sl-strip" ref={strips[i]}>
                    {col.map((s, j) => (
                      <div className={`sl-cell ${lit && col.length === 3 && j === 1 ? 'hit' : ''}`} key={j}>
                        <Sym id={s} />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              {toast && <div className="sl-toast" role="status" key={toast}>{toast}</div>}
              <div className="sl-shade" />
              <div className="sl-glass" />
              <div className="sl-payline" />
              <span className="sl-arrow l" />
              <span className="sl-arrow r" />
            </div>
            <div className="sl-history" aria-label="Ultime stime">
              {st.history.length === 0 && <span className="sl-h0">Nessuna stima ancora</span>}
              {st.history.map((h, i) => (
                <span key={i} className={`sl-chip k-${h.kind}`} title={h.text}>
                  {h.text}
                </span>
              ))}
            </div>
          </div>
          <button type="button" className={`sl-lever ${spinning ? 'pulled' : ''}`} onClick={() => spin()} aria-label="Tira la leva" disabled={spinning}>
            <span className="sl-lever-rod" />
            <span className="sl-lever-ball" />
            <span className="sl-lever-base" />
          </button>
        </div>
      </div>
      <div className={`est-result sl-result-below ${phase === 'result' ? 'show' : ''}`} aria-live="polite">
        {phase === 'result' && out ? (
          <>
            <div className={`est-result-big ${out.title.length > 24 ? 'long' : ''}`}>{out.title}</div>
            <div className="est-result-sub">{out.text}</div>
          </>
        ) : (
          <div className="est-result-sub">
            {spinning ? 'I rulli girano…' : broke ? 'Ore-uomo finite: chiedi al PM' : 'Scuoti, tira la leva o premi GIRA'}
          </div>
        )}
      </div>
      {phase === 'result' && out && (out.multiplier > 0 || out.kind === 'rerun') && (
        <div className="sl-burst" aria-hidden="true">
          {Array.from({ length: bigWin ? 46 : 16 }, (_, i) => (
            <i
              key={i}
              className={i % 3 === 0 ? 'coin' : i % 3 === 1 ? 'conf a' : 'conf b'}
              style={{
                ['--a' as string]: `${(i / (bigWin ? 46 : 16)) * 360 + (i % 5) * 7}deg`,
                ['--r' as string]: `${80 + ((i * 37) % 110)}px`,
                animationDelay: `${(i % 6) * 0.03}s`,
              }}
            />
          ))}
        </div>
      )}
      {bigWin && phase === 'result' && (
        <div className="sl-rain" aria-hidden="true">
          {Array.from({ length: 22 }, (_, i) => (
            <i key={i} style={{ left: `${(i * 47) % 100}%`, animationDelay: `${(i % 7) * 0.18}s` }} />
          ))}
        </div>
      )}
          {popup && out && (
        <div className={`sl-pop k-${out.kind}`} role="presentation" key={st.stats.spins} aria-hidden="true">
          {out.kind === 'jackpot' ? (
            <div className="sl-stamp gold">JACKPOT</div>
          ) : out.kind === 'rerun' || out.kind === 'scope' || out.kind === 'hotfix' ? (
            <>
              <Clock className="sl-clock" size={46} />
              <div className="sl-stamp bonus">{out.kind === 'rerun' ? 'RIGIRO' : 'BONUS'}</div>
            </>
          ) : out.multiplier > 0 ? (
            <div className="sl-stamp ok">APPROVATO</div>
          ) : (
            <div className="sl-stamp no">{out.estimate}</div>
          )}
          {(out.multiplier > 0 || out.kind === 'jackpot' || out.kind === 'rerun' || out.kind === 'scope' || out.kind === 'hotfix') && (
            <div className="sl-pop-est">{out.estimate}</div>
          )}
          {popGain > 0 && <div className="sl-pop-gain">+{popGain} ore-uomo</div>}
        </div>
      )}
      <MotionHint label="Scuoti il telefono per girare" />
      <button type="button" className="est-cta" onClick={() => spin()} disabled={spinning}>
        {spinning ? 'Rulli in corsa…' : broke ? 'Chiedi altre ore-uomo' : `GIRA · ${st.bet}`}
      </button>
    </div>
  );
}
