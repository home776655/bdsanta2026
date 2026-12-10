import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronRight, Lock, RotateCcw, Star, Trophy, Zap } from 'lucide-react';
import { ArcadeStage } from '../../components/ArcadeStage';
import { pollPrimaryGamepad } from '../../hooks/useGamepad';
import { AdaptiveQualityMonitor, QUALITY_PROFILES } from '../../utils/adaptiveQuality';
import { ChiptuneSynth } from '../../utils/chiptune';
import { safeGetJson, safeSetJson } from '../../utils/storage';
import { mergeBest } from '../dsp/phaseLockLogic';
import type { BestRecord } from '../dsp/phaseLockLogic';
import {
  MAX_LEVELS,
  START_LEN,
  STAR_TIMES_SEC,
  buildLayout,
  createGame,
  gridFor,
  queueTurn,
  starsFromTime,
  stepGame,
  stepIntervalMs,
  unlockedAfter,
} from './pcbdash/pcbDashLogic';
import type { Cell, Dir, FaultCause, GameState } from './pcbdash/pcbDashLogic';
import {
  THEMES,
  drawBoard,
  drawClk,
  drawParticles,
  drawParts,
  drawSnake,
  metrics,
  snakePath,
  spawnCollect,
  spawnShort,
  updateParticles,
} from './pcbdash/pcbDashRender';
import type { Metrics, Particle } from './pcbdash/pcbDashRender';

const BEST_KEY = 'pcbdash:best';
const UNLOCK_KEY = 'pcbdash:unlocked';
const SWIPE_PX = 16;
const BOOST_HOLD_MS = 260;

interface EndCard {
  kind: 'win' | 'fault';
  level: number;
  stars: number;
  timeSec: number;
  length: number;
  cause: FaultCause | null;
  best: BestRecord | null;
  newBest: boolean;
}

const CAUSE_TEXT: Record<FaultCause, string> = {
  edge: 'Il segnale è uscito dal bordo scheda.',
  keepout: 'Hai toccato un componente: corto!',
  self: 'Hai incrociato la tua stessa pista.',
  gate: 'CLK_OUT è ancora chiuso: raccogli tutti gli SMD.',
};

export function PcbDashGame() {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gameRef = useRef<GameState | null>(null);
  const levelRef = useRef(1);
  const pausedRef = useRef(false);
  const apiRef = useRef<{ load: (lv: number) => void }>({ load: () => undefined });
  const synthRef = useRef<ChiptuneSynth | null>(null);

  const [level, setLevel] = useState(1);
  const [unlocked, setUnlocked] = useState(() => Math.max(1, Math.min(MAX_LEVELS, safeGetJson<number>(UNLOCK_KEY, 1))));
  const [bestMap, setBestMap] = useState<Record<string, BestRecord>>(() => safeGetJson<Record<string, BestRecord>>(BEST_KEY, {}));
  const [collected, setCollected] = useState(0);
  const [totalParts, setTotalParts] = useState(0);
  const [len, setLen] = useState(START_LEN);
  const [status, setStatus] = useState<GameState['status']>('ready');
  const [boosting, setBoosting] = useState(false);
  const [paused, setPaused] = useState(true); // held until the intro START
  const [card, setCard] = useState<EndCard | null>(null);
  const unlockedRef = useRef(unlocked);
  unlockedRef.current = unlocked;
  pausedRef.current = paused;

  useEffect(() => {
    const synth = new ChiptuneSynth();
    synthRef.current = synth;
    synth.startMusic('hex-groove');
    return () => {
      synth.dispose();
      synthRef.current = null;
    };
  }, []);
  useEffect(() => {
    synthRef.current?.setLocalMuted(paused);
  }, [paused]);

  useEffect(() => {
    const box = boxRef.current;
    const canvas = canvasRef.current;
    if (!box || !canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    const off = document.createElement('canvas');
    const monitor = new AdaptiveQualityMonitor();
    let profile = QUALITY_PROFILES[monitor.sampleFrame(16)];
    let size = { w: 0, h: 0, dpr: 1 };
    let mt: Metrics | null = null;
    const particles: Particle[] = [];
    let prevTail: Cell | null = null;
    let acc = 0;
    let runTime = 0;
    let faultT = -1;
    let winT = -1;
    let boost = false;
    let downAt = 0;
    let pointer: { id: number; x: number; y: number } | null = null;
    let keyBoost = false;
    let cardTimer = 0;
    let t = 0;
    const pad = { up: false, down: false, left: false, right: false, b: false };
    let raf = 0;
    let last = performance.now();
    let lastGrid = '';

    const clearTimers = () => {
      if (cardTimer) window.clearTimeout(cardTimer);
      cardTimer = 0;
    };

    const paintStatic = () => {
      const g = gameRef.current;
      if (!g || !mt) return;
      off.width = canvas.width;
      off.height = canvas.height;
      const oc = off.getContext('2d');
      if (!oc) return;
      oc.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
      drawBoard(oc, mt, g.layout, THEMES[(g.layout.level - 1) % THEMES.length]);
    };

    // Small read-only snapshot for automated UI tests (data-* attributes).
    const publish = () => {
      const g = gameRef.current;
      if (!g) return;
      const l = g.layout;
      canvas.dataset.layout = JSON.stringify({ cols: l.cols, rows: l.rows, blocked: Array.from(l.blocked).join(''), parts: l.parts, clk: l.clk });
      canvas.dataset.snake = JSON.stringify({ cells: g.cells, dir: g.dir, taken: g.taken, status: g.status, collected: g.collected, cause: g.cause, queued: g.queued });
    };

    const load = (lv: number) => {
      clearTimers();
      levelRef.current = lv;
      setLevel(lv);
      setCard(null);
      setCollected(0);
      setLen(START_LEN);
      setStatus('ready');
      setBoosting(false);
      particles.length = 0;
      prevTail = null;
      acc = 0;
      runTime = 0;
      faultT = -1;
      winT = -1;
      if (!size.w) return;
      const { cols, rows } = gridFor(size.w, size.h);
      lastGrid = `${cols}x${rows}`;
      gameRef.current = createGame(buildLayout(lv, cols, rows));
      setTotalParts(gameRef.current.layout.parts.length);
      mt = metrics(size.w, size.h, { cols, rows });
      paintStatic();
      publish();
    };
    apiRef.current.load = load;

    const applySize = () => {
      const w = box.clientWidth;
      const h = box.clientHeight;
      if (w < 40 || h < 40) return;
      const dpr = Math.max(1, Math.min(2, profile.dprCap, window.devicePixelRatio || 1));
      if (Math.abs(w - size.w) < 1 && Math.abs(h - size.h) < 1 && dpr === size.dpr) return;
      size = { w, h, dpr };
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const { cols, rows } = gridFor(w, h);
      if (!gameRef.current || lastGrid !== `${cols}x${rows}`) {
        load(levelRef.current);
      } else {
        mt = metrics(w, h, { cols, rows });
        paintStatic();
      }
    };
    const ro = new ResizeObserver(applySize);
    ro.observe(box);
    applySize();

    const turn = (d: Dir) => {
      const g = gameRef.current;
      if (!g || pausedRef.current) return;
      const was = g.status;
      if (queueTurn(g, d) && was === 'ready') {
        setStatus('running');
        publish();
      }
    };

    // ---- input: swipe anywhere to turn, hold anywhere = boost ----
    const onDown = (e: PointerEvent) => {
      if (e.target !== canvas || pointer) return;
      pointer = { id: e.pointerId, x: e.clientX, y: e.clientY };
      downAt = performance.now();
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    };
    const onMove = (e: PointerEvent) => {
      if (!pointer || pointer.id !== e.pointerId) return;
      const dx = e.clientX - pointer.x;
      const dy = e.clientY - pointer.y;
      if (Math.hypot(dx, dy) < SWIPE_PX) return;
      turn(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up');
      pointer.x = e.clientX;
      pointer.y = e.clientY;
    };
    const onUp = (e: PointerEvent) => {
      if (pointer && pointer.id === e.pointerId) pointer = null;
    };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);

    const KEYS: Record<string, Dir> = {
      ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
      w: 'up', s: 'down', a: 'left', d: 'right', W: 'up', S: 'down', A: 'left', D: 'right',
    };
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === ' ') {
        keyBoost = e.type === 'keydown';
        e.preventDefault();
        return;
      }
      const d = KEYS[e.key];
      if (d && e.type === 'keydown') {
        e.preventDefault();
        turn(d);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);

    const finish = (g: GameState, kind: 'win' | 'fault') => {
      const lv = levelRef.current;
      const timeSec = runTime;
      if (kind === 'win') {
        const stars = starsFromTime(lv, timeSec);
        const map = safeGetJson<Record<string, BestRecord>>(BEST_KEY, {});
        const { record, newBest } = mergeBest(map[String(lv)], timeSec, stars);
        const next = { ...map, [String(lv)]: record };
        safeSetJson(BEST_KEY, next);
        setBestMap(next);
        const u = unlockedAfter(unlockedRef.current, lv);
        safeSetJson(UNLOCK_KEY, u);
        setUnlocked(u);
        cardTimer = window.setTimeout(
          () => setCard({ kind, level: lv, stars, timeSec, length: g.cells.length, cause: null, best: record, newBest }),
          1500,
        );
      } else {
        cardTimer = window.setTimeout(
          () => setCard({ kind, level: lv, stars: 0, timeSec, length: g.cells.length, cause: g.cause, best: null, newBest: false }),
          1100,
        );
      }
    };

    const doStep = (g: GameState) => {
      const lenBefore = g.cells.length;
      const tail = { ...g.cells[lenBefore - 1] };
      const ev = stepGame(g);
      if (ev === 'none' || !mt) return;
      prevTail = g.cells.length > lenBefore ? null : tail;
      publish();
      const hc = g.cells[0];
      const px = (hc.x + 0.5) * mt.sx;
      const py = (hc.y + 0.5) * mt.sy;
      if (ev === 'eat') {
        spawnCollect(particles, px, py, profile.particleScale, mt.u);
        synthRef.current?.playPoint();
        setCollected(g.collected);
        setLen(g.cells.length + g.grow);
      } else if (ev === 'fault') {
        const v = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[g.dir];
        spawnShort(particles, px + v[0] * mt.sx * 0.5, py + v[1] * mt.sy * 0.5, profile.particleScale, mt.u);
        synthRef.current?.playFail();
        faultT = 0;
        setStatus('fault');
        finish(g, 'fault');
      } else if (ev === 'win') {
        synthRef.current?.playLevelUp();
        winT = 0;
        setStatus('won');
        finish(g, 'win');
      } else {
        setLen(g.cells.length + g.grow);
      }
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const rawDt = now - last;
      last = now;
      const dt = Math.min(0.05, rawDt / 1000);
      const tier = monitor.sampleFrame(rawDt);
      if (QUALITY_PROFILES[tier] !== profile) {
        profile = QUALITY_PROFILES[tier];
        applySize();
      }
      const g = gameRef.current;
      if (!g || !mt) return;
      t += dt;

      // gamepad (dpad turns, B = boost)
      const gp = pollPrimaryGamepad();
      if (gp.connected && !pausedRef.current) {
        if (gp.up && !pad.up) turn('up');
        else if (gp.down && !pad.down) turn('down');
        else if (gp.left && !pad.left) turn('left');
        else if (gp.right && !pad.right) turn('right');
      }
      pad.up = gp.up; pad.down = gp.down; pad.left = gp.left; pad.right = gp.right; pad.b = gp.connected && gp.actionB;

      const wantBoost = (pointer !== null && now - downAt > BOOST_HOLD_MS) || keyBoost || pad.b;
      if (wantBoost !== boost) {
        boost = wantBoost;
        setBoosting(boost);
      }

      if (!pausedRef.current) {
        if (g.status === 'running') {
          runTime += dt;
          acc += dt * 1000;
          let guard = 0;
          while (g.status === 'running' && guard < 3) {
            const iv = stepIntervalMs(g.cells.length, g.layout.level, boost);
            if (acc < iv) break;
            acc -= iv;
            doStep(g);
            guard += 1;
          }
        }
        if (faultT >= 0) faultT += dt;
        if (winT >= 0) winT += dt;
        updateParticles(particles, dt);
      }

      // ---- render ----
      const iv = stepIntervalMs(g.cells.length, g.layout.level, boost);
      const a = g.status === 'running' ? Math.min(1, acc / iv) : 1;
      ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
      ctx.clearRect(0, 0, size.w, size.h);
      ctx.save();
      if (faultT >= 0 && faultT < 0.4) {
        const k = (1 - faultT / 0.4) * mt.u * 0.22;
        ctx.translate(Math.sin(faultT * 90) * k, Math.cos(faultT * 77) * k);
      }
      ctx.drawImage(off, 0, 0, size.w, size.h);
      const theme = THEMES[(g.layout.level - 1) % THEMES.length];
      drawParts(ctx, mt, g, theme, t, profile.enablePostGlow);
      drawClk(ctx, mt, g, theme, t, profile.enablePostGlow);
      const pts = snakePath(mt, g, prevTail, a);
      drawSnake(ctx, mt, g, pts, { t, glow: profile.enablePostGlow, faultT, winT });
      if (faultT >= 0 && faultT < 0.18) {
        ctx.fillStyle = `rgba(255,230,180,${0.5 * (1 - faultT / 0.18)})`;
        ctx.fillRect(0, 0, size.w, size.h);
      }
      drawParticles(ctx, particles);
      ctx.restore();
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      clearTimers();
      ro.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
    };
  }, []);

  const restart = useCallback(() => apiRef.current.load(levelRef.current), []);
  const next = useCallback(() => {
    const lv = levelRef.current;
    apiRef.current.load(lv >= MAX_LEVELS ? 1 : lv + 1);
  }, []);

  const hudTop = (
    <div
      className="mono"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        height: 40,
        padding: '0 8px',
        borderRadius: 12,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        fontSize: '0.72rem',
        fontWeight: 800,
        color: '#E2E8F0',
        background: 'linear-gradient(180deg, rgba(22, 36, 54, 0.9) 0%, rgba(10, 17, 30, 0.94) 100%)',
        border: `1px solid ${boosting ? 'rgba(252, 211, 77, 0.7)' : 'rgba(0, 230, 255, 0.34)'}`,
      }}
    >
      <span style={{ color: '#A5F3FC' }}>PCB {level}/{MAX_LEVELS}</span>
      <span style={{ color: '#FCD34D' }}>{collected}/{totalParts}</span>
      <span style={{ color: '#E2E8F0' }} title="Lunghezza pista">Lun {len}</span>
      {boosting && <Zap size={13} color="#FCD34D" aria-label="boost" />}
    </div>
  );

  const chips = (
    <div style={{ display: 'flex', gap: 6, width: '100%' }} role="group" aria-label="Livelli">
      {Array.from({ length: MAX_LEVELS }, (_, i) => i + 1).map((n) => {
        const isLocked = n > unlocked;
        const cur = n === level;
        const st = bestMap[String(n)]?.stars ?? 0;
        return (
          <button
            key={n}
            type="button"
            disabled={isLocked}
            aria-label={isLocked ? `Livello ${n} bloccato` : `Livello ${n}`}
            aria-current={cur ? 'true' : undefined}
            onClick={() => apiRef.current.load(n)}
            className="mono"
            style={{
              flex: 1,
              minWidth: 44,
              minHeight: 44,
              borderRadius: 10,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 1,
              fontSize: '0.8rem',
              fontWeight: 800,
              color: isLocked ? '#64748B' : cur ? '#0B1220' : '#E2E8F0',
              background: cur ? 'linear-gradient(180deg, #F6E29C, #D4AF37)' : 'rgba(15, 23, 42, 0.85)',
              border: `1px solid ${cur ? '#F6E29C' : 'rgba(0, 230, 255, 0.28)'}`,
              opacity: isLocked ? 0.65 : 1,
            }}
          >
            {isLocked ? <Lock size={15} /> : <span>{n}</span>}
            <span style={{ fontSize: '0.62rem', letterSpacing: 1, color: cur ? '#5B4410' : '#FCD34D' }}>
              {isLocked ? '' : `${'★'.repeat(st)}${'☆'.repeat(3 - st)}`}
            </span>
          </button>
        );
      })}
    </div>
  );

  const tierTimes = card ? STAR_TIMES_SEC[card.level - 1] : null;

  return (
    <ArcadeStage
      title="PCB Dash"
      subtitle={`${THEMES[(level - 1) % THEMES.length].title} · ${THEMES[(level - 1) % THEMES.length].code}`}
      tutorialHint="Scorri per girare, tieni premuto per il boost. Raccogli gli SMD che si accendono, uno alla volta: la pista cresce. Poi raggiungi CLK_OUT."
      paused={paused}
      onTogglePause={() => setPaused((p) => !p)}
      onStart={() => {
        setPaused(false);
        const g = gameRef.current;
        if (g && g.status === 'ready') {
          g.status = 'running';
          setStatus('running');
        }
      }}
      onRestart={restart}
      hudTop={hudTop}
      overlayControls={chips}
    >
      <div
        ref={boxRef}
        style={{
          position: 'relative',
          width: '100%',
          flex: '1 1 0',
          minHeight: 0,
          overflow: 'hidden',
          borderRadius: 10,
          background: '#02060C',
          boxShadow: '0 0 0 1.5px rgba(0, 230, 255, 0.3), 0 10px 26px rgba(0, 0, 0, 0.6)',
        }}
      >
        <canvas
          ref={canvasRef}
          data-testid="pcb-canvas"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block', touchAction: 'none' }}
        />
        {status === 'ready' && !card && (
          <div
            className="mono"
            style={{
              position: 'absolute',
              left: 8,
              right: 8,
              bottom: 22,
              textAlign: 'center',
              pointerEvents: 'none',
              fontSize: '0.7rem',
              fontWeight: 800,
              color: '#E2E8F0',
              padding: '6px 8px',
              borderRadius: 10,
              background: 'rgba(5, 10, 20, 0.72)',
              border: '1px solid rgba(0, 230, 255, 0.4)',
            }}
          >
            Scorri per partire · tieni premuto = boost
          </div>
        )}
        {paused && !card && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'rgba(3, 7, 14, 0.72)',
              backdropFilter: 'blur(4px)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
            }}
          >
            <span className="mono" style={{ fontSize: '1.1rem', fontWeight: 900, color: '#00E6FF', letterSpacing: '0.12em' }}>
              SEGNALE IN PAUSA
            </span>
            <button type="button" className="btn btn-primary" onClick={() => setPaused(false)} style={{ minHeight: 44, padding: '6px 16px', fontWeight: 700 }}>
              Riprendi
            </button>
          </div>
        )}
        {card && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 10,
              background: 'rgba(3, 7, 14, 0.66)',
              backdropFilter: 'blur(3px)',
            }}
          >
            <div className="card-frame-legendary" data-testid="level-card" style={{ width: 'min(100%, 280px)', maxHeight: '100%' }}>
              <div className="card-frame-inner" style={{ alignItems: 'center', textAlign: 'center', gap: 6, padding: '10px 12px 12px' }}>
                <span className="mono" style={{ fontSize: '0.66rem', letterSpacing: '0.14em', color: '#F6E29C' }}>
                  {card.kind === 'win' ? (card.level >= MAX_LEVELS ? 'CAMPAGNA COMPLETATA' : `PCB ${card.level}/${MAX_LEVELS}`) : 'CORTOCIRCUITO'}
                </span>
                <h3 className="collector-title" style={{ fontSize: '1rem', display: 'flex', alignItems: 'center', gap: 6 }}>
                  {card.kind === 'win' ? <Trophy size={18} /> : <Zap size={16} />}
                  {card.kind === 'win' ? 'CLK_OUT acceso' : 'Magic smoke!'}
                </h3>
                <hr className="collector-divider" />
                {card.kind === 'win' ? (
                  <>
                    <div style={{ display: 'flex', gap: 6 }} aria-label={`${card.stars} stelle su 3`}>
                      {[1, 2, 3].map((n) => (
                        <Star
                          key={n}
                          size={30}
                          strokeWidth={1.6}
                          color={n <= card.stars ? '#F6E29C' : '#475569'}
                          fill={n <= card.stars ? '#D4AF37' : 'transparent'}
                          style={{ filter: n <= card.stars ? 'drop-shadow(0 0 6px rgba(212,175,55,0.7))' : 'none' }}
                        />
                      ))}
                    </div>
                    <div className="mono" style={{ fontSize: '0.8rem', color: '#E2E8F0', lineHeight: 1.45 }}>
                      <div>TEMPO {card.timeSec.toFixed(1)}s · PISTA {card.length}</div>
                      <div style={{ color: card.newBest ? '#6EE7B7' : '#94A3B8' }}>
                        {card.newBest ? 'NUOVO RECORD ' : 'RECORD '}
                        {card.best?.time.toFixed(1)}s{tierTimes ? ` · ★★★ ≤${tierTimes[0]}s` : ''}
                      </div>
                    </div>
                    <p className="collector-tagline" style={{ fontSize: '0.72rem' }}>
                      {card.stars === 3 ? 'Routing da manuale. Il DRC non trova nulla.' : card.stars === 2 ? 'Pulito, ma la pista poteva essere più corta.' : 'Funziona. Ma il layout fa piangere.'}
                    </p>
                  </>
                ) : (
                  <p className="collector-tagline" style={{ fontSize: '0.78rem' }}>
                    {card.cause ? CAUSE_TEXT[card.cause] : ''}
                  </p>
                )}
                <div style={{ display: 'flex', gap: 8, marginTop: 2, width: '100%' }}>
                  <button type="button" className="btn btn-ghost" onClick={restart} style={{ flex: 1, minHeight: 44, padding: '6px 10px', fontWeight: 700, justifyContent: 'center' }}>
                    <RotateCcw size={15} />
                    <span>Riprova</span>
                  </button>
                  {card.kind === 'win' && (
                    <button type="button" className="btn btn-primary" onClick={next} style={{ flex: 1.2, minHeight: 44, padding: '6px 10px', fontWeight: 700, justifyContent: 'center' }}>
                      <span>{card.level >= MAX_LEVELS ? 'Da capo' : 'Avanti'}</span>
                      <ChevronRight size={16} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </ArcadeStage>
  );
}
