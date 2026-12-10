import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { ChevronRight, RotateCcw, Sparkles, Star, Trophy } from 'lucide-react';
import { ArcadeStage } from '../../components/ArcadeStage';
import { ChiptuneSynth } from '../../utils/chiptune';
import { pollPrimaryGamepad } from '../../hooks/useGamepad';
import { AdaptiveQualityMonitor } from '../../utils/adaptiveQuality';
import { safeGetJson, safeSetJson } from '../../utils/storage';
import {
  LEVELS,
  LOCK_HOLD_SEC,
  POCKET,
  POWER_DURATION,
  pocketRange,
  SPEED_UNIT,
  clamp,
  createSim,
  levelDef,
  mergeBest,
  ratioOf,
  starsFromTime,
  stepSim,
  totalTime,
} from './asrcSurferLogic';
import type { BestRecord, PowerKind, SimEvent, SimState } from './asrcSurferLogic';
import type { SceneHandle } from './asrc/scene';

/*
 * ASRC Buffer Surfer (3D, camera behind the surfer).
 * The wave face is the FIFO buffer: lip = overrun, flats = underrun, pocket = half full.
 * One thumb: drag = carve up/down the face, hold = crouch (accelerate), release = stand (slow).
 * Layout follows the ArcadeStage contract: one root with `flex: 1 1 0; min-height: 0`, canvas sized from the box.
 */

const BEST_KEY = 'asrcsurfer:best';
const HUD_MS = 110;

type Phase = 'intro' | 'play' | 'done';

interface LevelModal {
  completedLevel: number;
  timeSec: number;
  stars: 1 | 2 | 3;
  best: BestRecord;
  newBest: boolean;
  isCampaignWin: boolean;
  orbs: number;
  lockSec: number;
  wipeouts: number;
}

interface Hud {
  score: number;
  time: number;
  pll: number; // remaining seconds (shield: 1 when armed), rounded to 0.1
  os2: number;
  magnet: number;
  shield: number;
}

const POWER_UI: Record<PowerKind, { label: string; toast: string; sub: string; color: string }> = {
  pll: { label: 'PLL', toast: 'PLL BOOST', sub: 'tasca larga', color: '#FFC83A' },
  shield: { label: 'SHD', toast: 'CLOCK SHIELD', sub: 'para un colpo', color: '#38E8FF' },
  os2: { label: 'OS×2', toast: 'OVERSAMPLE ×2', sub: 'SYNC doppi', color: '#B37BFF' },
  magnet: { label: 'MAG', toast: 'FIFO MAGNET', sub: 'attira i SYNC', color: '#34F5A0' },
};
const POWER_ORDER: readonly PowerKind[] = ['pll', 'shield', 'os2', 'magnet'];

const TOAST_BY_EVENT: Partial<Record<SimEvent, { text: string; sub: string; color: string }>> = {
  lock: { text: 'RATIO LOCKED', sub: 'tubo! SYNC doppi', color: '#6EE7B7' },
  shield: { text: 'SHIELD!', sub: 'colpo parato', color: '#7DF3FF' },
  spike: { text: 'JITTER!', sub: '+1 s', color: '#FCA5A5' },
  'wipeout-lip': { text: 'OVERRUN', sub: "l'onda si chiude · +3 s", color: '#FCA5A5' },
  'wipeout-flat': { text: 'UNDERRUN', sub: "l'onda muore · +3 s", color: '#FCA5A5' },
};

const STYLE = `
@keyframes asrc-lines { from { transform: rotate(0deg) scale(1.15); } to { transform: rotate(8deg) scale(1.15); } }
@keyframes asrc-flash { from { opacity: 0.85; } to { opacity: 0; } }
@keyframes asrc-toast { 0% { opacity: 0; transform: translateY(6px) scale(0.96); } 12% { opacity: 1; transform: none; } 80% { opacity: 1; } 100% { opacity: 0; } }
`;

export function AsrcSurferGame() {
  const [level, setLevel] = useState(1);
  const [phase, setPhase] = useState<Phase>('intro');
  const [paused, setPaused] = useState(false);
  const [hud, setHud] = useState<Hud>({ score: 0, time: 0, pll: 0, os2: 0, magnet: 0, shield: 0 });
  const [modal, setModal] = useState<LevelModal | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string; sub: string; color: string } | null>(null);
  const [flash, setFlash] = useState(0);
  const [glError, setGlError] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);
  const [begun, setBegun] = useState(false);

  const boxRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sceneRef = useRef<SceneHandle | null>(null);
  const simRef = useRef<SimState>(createSim(1));
  const phaseRef = useRef<Phase>('intro');
  const pausedRef = useRef(false);
  const levelRef = useRef(1);
  const holdPtrs = useRef<Map<number, number>>(new Map());
  const steerAcc = useRef(0);
  const keys = useRef({ left: false, right: false, hold: false });
  const boxW = useRef(360);
  const lockSmooth = useRef(0);
  const wipeTimer = useRef(0);
  const prevPad = useRef({ pause: false, a: false });
  const toastId = useRef(0);
  const toastTimer = useRef<number | undefined>(undefined);
  const synthRef = useRef<ChiptuneSynth | null>(null);

  const bufMarkRef = useRef<HTMLDivElement | null>(null);
  const ratioMarkRef = useRef<HTMLDivElement | null>(null);
  const ratioBandRef = useRef<HTMLDivElement | null>(null);
  const ratioTextRef = useRef<HTMLSpanElement | null>(null);
  const lockFillRef = useRef<HTMLDivElement | null>(null);
  const edgeLRef = useRef<HTMLDivElement | null>(null);
  const edgeRRef = useRef<HTMLDivElement | null>(null);
  const linesRef = useRef<HTMLDivElement | null>(null);

  phaseRef.current = phase;
  pausedRef.current = paused;
  levelRef.current = level;

  const showToast = useCallback((text: string, sub: string, color: string) => {
    toastId.current += 1;
    setToast({ id: toastId.current, text, sub, color });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 1500);
  }, []);

  const prepareLevel = useCallback((lv: number) => {
    const s = createSim(lv, 1000 + lv * 77 + Math.floor(Math.random() * 1000));
    s.v = 0.7;
    simRef.current = s;
    lockSmooth.current = 0;
    wipeTimer.current = 0;
    steerAcc.current = 0;
    setLevel(lv);
    setModal(null);
    setToast(null);
    setHud({ score: 0, time: 0, pll: 0, os2: 0, magnet: 0, shield: 0 });
    setPaused(false);
    setPhase('intro');
  }, []);

  const startPlay = useCallback(() => {
    if (phaseRef.current !== 'intro') return;
    setPhase('play');
  }, []);

  const finishLevel = useCallback((s: SimState) => {
    const lv = s.level;
    const timeSec = totalTime(s);
    const stars = starsFromTime(lv, timeSec);
    const bestMap = safeGetJson<Record<string, BestRecord>>(BEST_KEY, {});
    const { record, newBest } = mergeBest(bestMap[String(lv)], timeSec, stars);
    safeSetJson(BEST_KEY, { ...bestMap, [String(lv)]: record });
    setPhase('done');
    setModal({
      completedLevel: lv,
      timeSec,
      stars,
      best: record,
      newBest,
      isCampaignWin: lv >= LEVELS.length,
      orbs: s.orbsCaught,
      lockSec: s.lockTotal,
      wipeouts: s.wipeouts,
    });
  }, []);

  // keyboard
  useEffect(() => {
    const set = (e: KeyboardEvent, down: boolean) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      const k = e.key;
      let used = true;
      if (k === 'ArrowLeft' || k === 'a' || k === 'A') keys.current.left = down;
      else if (k === 'ArrowRight' || k === 'd' || k === 'D') keys.current.right = down;
      else if (k === ' ' || k === 'ArrowUp' || k === 'w' || k === 'W') {
        keys.current.hold = down;
        if (down && phaseRef.current === 'intro') startPlay();
      } else used = false;
      if (used) e.preventDefault();
    };
    const kd = (e: KeyboardEvent) => set(e, true);
    const ku = (e: KeyboardEvent) => set(e, false);
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    return () => {
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
    };
  }, [startPlay]);

  // scene + loop
  useEffect(() => {
    const canvas = canvasRef.current;
    const box = boxRef.current;
    if (!canvas || !box) return undefined;
    let alive = true;
    let raf = 0;
    let handle: SceneHandle | null = null;
    let ro: ResizeObserver | null = null;
    const monitor = new AdaptiveQualityMonitor();
    let lastTier = monitor.getProfile().tier;
    let last = performance.now();
    let hudAt = 0;
    let idleScroll = 0;
    let lastSteerVel = 0;
    let prevF = 0.5;

    const applySize = () => {
      boxW.current = box.clientWidth || 360;
      handle?.resize(box.clientWidth, box.clientHeight);
    };

    const handleEvents = (evs: SimEvent[], s: SimState) => {
      const sfx = synthRef.current; // SFX only: the per-game music is a separate system; ChiptuneSynth honors the global mute
      for (const ev of evs) {
        if (ev === 'orb') {
          handle?.event('orb', s.f, 0);
          sfx?.playPoint();
        } else if (ev === 'power') {
          handle?.event('power', s.f, 0);
          sfx?.playPowerup();
          const k = s.lastPower;
          if (k) showToast(POWER_UI[k].toast, POWER_UI[k].sub, POWER_UI[k].color);
        } else if (ev === 'shield') {
          handle?.event('shield', s.f, 0);
          sfx?.playBlip(true);
        } else if (ev === 'spike') {
          handle?.event('spike', s.f, 0);
          sfx?.playHit();
        } else if (ev === 'wipeout-lip' || ev === 'wipeout-flat') {
          wipeTimer.current = 1.1;
          sfx?.playFail();
          handle?.event('wipeout', s.f, 0);
          setFlash((n) => n + 1);
        } else if (ev === 'lock') {
          handle?.event('lock', s.f, 0);
          sfx?.playLevelUp();
        }
        const t = TOAST_BY_EVENT[ev];
        if (t) showToast(t.text, t.sub, t.color);
        if (ev === 'done') {
          finishLevel(s);
          sfx?.playWin();
        }
      }
    };

    const frame = (now: number) => {
      if (!alive) return;
      raf = requestAnimationFrame(frame);
      const dtMs = now - last;
      last = now;
      const dt = Math.min(0.05, Math.max(0.001, dtMs / 1000));
      const tier = monitor.sampleFrame(dtMs);
      if (tier !== lastTier) {
        lastTier = tier;
        handle?.setQuality(monitor.getProfile());
      }
      const s = simRef.current;
      const pad = pollPrimaryGamepad();
      if (pad.pausePressed && !prevPad.current.pause && phaseRef.current === 'play') setPaused((p) => !p);
      if (pad.actionA && !prevPad.current.a && phaseRef.current === 'intro') startPlay();
      prevPad.current = { pause: pad.pausePressed, a: pad.actionA };

      let dist = 0;
      if (phaseRef.current === 'play' && !pausedRef.current) {
        let steer = steerAcc.current;
        steerAcc.current = 0;
        if (keys.current.right) steer += 0.9 * dt;
        if (keys.current.left) steer -= 0.9 * dt;
        steer += pad.x * 0.95 * dt;
        const hold = holdPtrs.current.size > 0 || keys.current.hold || pad.actionA || pad.actionB || pad.y < -0.6;
        const n = Math.max(1, Math.ceil(dt / (1 / 60)));
        const evs: SimEvent[] = [];
        const before = s.scroll;
        for (let i = 0; i < n; i += 1) {
          evs.push(...stepSim(s, { hold, steer: steer / n }, dt / n));
        }
        dist = s.scroll - before;
        holdFlag.current = hold;
        if (evs.length) handleEvents(evs, s);
      } else {
        // idle drift of the sea (intro, pause, level card)
        const sp = phaseRef.current === 'done' ? 0.9 : phaseRef.current === 'intro' ? 0.55 : 0;
        dist = sp * SPEED_UNIT * dt * 0.6;
        idleScroll += dist;
        holdFlag.current = false;
      }
      const def = levelDef(s.level);
      lockSmooth.current += ((s.lockActive ? 1 : 0) - lockSmooth.current) * Math.min(1, dt * 2.2);
      wipeTimer.current = Math.max(0, wipeTimer.current - dt);
      const steerVel = (s.f - prevF) / dt;
      prevF = s.f;
      lastSteerVel += (steerVel - lastSteerVel) * Math.min(1, dt * 8);
      const playing = phaseRef.current === 'play';
      handle?.render({
        time: now / 1000,
        dt,
        scroll: s.scroll + idleScroll,
        dist,
        v: playing ? s.v : 0.6,
        f: s.f,
        hold: holdFlag.current,
        lock: lockSmooth.current,
        lockProgress: s.lock.progress,
        height: def.height,
        jitter: def.jitter,
        objs: playing || phaseRef.current === 'done' ? s.objs : [],
        tumble: wipeTimer.current > 0 ? wipeTimer.current / 1.1 : 0,
        steerVel: lastSteerVel * 3,
        pll: s.pll > 0 ? Math.min(1, s.pll / POWER_DURATION.pll) : 0,
        os2: s.os2 > 0 ? Math.min(1, s.os2 / POWER_DURATION.os2) : 0,
        magnet: s.magnet > 0 ? Math.min(1, s.magnet / POWER_DURATION.magnet) : 0,
        shield: s.shield,
        pocketLo: pocketRange(s)[0],
        pocketHi: pocketRange(s)[1],
      });

      // DOM gauges (no React re-render)
      if (bufMarkRef.current) bufMarkRef.current.style.top = `${(1 - s.f) * 100}%`;
      const r = clamp(ratioOf(s), 0.5, 1.5);
      if (ratioMarkRef.current) ratioMarkRef.current.style.left = `${(r - 0.5) * 100}%`;
      if (ratioBandRef.current) {
        ratioBandRef.current.style.left = `${(1 - def.lockTol - 0.5) * 100}%`;
        ratioBandRef.current.style.width = `${def.lockTol * 2 * 100}%`;
      }
      if (lockFillRef.current) lockFillRef.current.style.width = `${(s.lockActive ? 1 : s.lock.progress) * 100}%`;
      if (edgeRRef.current) edgeRRef.current.style.opacity = String(clamp((s.f - 0.78) / 0.15, 0, 1) * (0.55 + 0.45 * Math.sin(now / 90)));
      if (edgeLRef.current) edgeLRef.current.style.opacity = String(clamp((0.22 - s.f) / 0.15, 0, 1) * (0.55 + 0.45 * Math.sin(now / 90)));
      if (linesRef.current) linesRef.current.style.opacity = String(lockSmooth.current * 0.6);
      if (now - hudAt > HUD_MS) {
        hudAt = now;
        if (ratioTextRef.current) {
          const t = s.lockActive
            ? 'RATIO LOCKED'
            : s.lock.progress > 0.02
              ? `LOCK ${Math.round(s.lock.progress * 100)}%`
              : `RATIO ${ratioOf(s).toFixed(2)}×`;
          if (ratioTextRef.current.textContent !== t) ratioTextRef.current.textContent = t;
          ratioTextRef.current.style.color = s.lockActive ? '#6EE7B7' : Math.abs(ratioOf(s) - 1) < def.lockTol ? '#FCD34D' : '#E2E8F0';
        }
        if (phaseRef.current === 'play') {
          setHud((h) => {
            const time = Math.round(totalTime(s) * 10) / 10;
            const r1 = (n: number) => Math.round(n * 10) / 10;
            const n = { score: s.score, time, pll: r1(s.pll), os2: r1(s.os2), magnet: r1(s.magnet), shield: s.shield ? 1 : 0 };
            return h.score === n.score && h.time === n.time && h.pll === n.pll && h.os2 === n.os2 && h.magnet === n.magnet && h.shield === n.shield ? h : n;
          });
        }
      }
    };

    const holdFlag = { current: false };

    (async () => {
      try {
        const mod = await import('./asrc/scene');
        if (!alive) return;
        handle = mod.createScene(canvas, monitor.getProfile());
        sceneRef.current = handle;
        applySize();
        ro = new ResizeObserver(applySize);
        ro.observe(box);
        setSceneReady(true);
        last = performance.now();
        raf = requestAnimationFrame(frame);
      } catch {
        if (alive) setGlError(true);
      }
    })();

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      ro?.disconnect();
      handle?.dispose();
      sceneRef.current = null;
    };
  }, [finishLevel, showToast, startPlay]);

  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  // sound effects only (global mute is handled inside ChiptuneSynth)
  useEffect(() => {
    const synth = new ChiptuneSynth();
    synthRef.current = synth;
    return () => {
      synth.dispose();
      synthRef.current = null;
    };
  }, []);

  const handleRetry = useCallback(() => prepareLevel(levelRef.current), [prepareLevel]);
  const handleNext = useCallback(() => {
    const lv = levelRef.current;
    prepareLevel(lv >= LEVELS.length ? 1 : lv + 1);
  }, [prepareLevel]);

  const def = levelDef(level);
  const bestForLevel = safeGetJson<Record<string, BestRecord>>(BEST_KEY, {})[String(level)];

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
        border: '1px solid rgba(0, 230, 255, 0.34)',
      }}
      title={`LV ${level}/${LEVELS.length} · ${def.title}`}
    >
      <span style={{ color: '#A5F3FC' }}>LV{level}/{LEVELS.length}</span>
      <span style={{ color: '#FCD34D' }}>◈{Math.min(hud.score, def.target)}/{def.target}</span>
      <span style={{ color: '#E2E8F0' }}>{hud.time.toFixed(1)}s</span>
      <span
        aria-hidden
        data-testid="asrc-goal-bar"
        style={{ flex: 1, minWidth: 18, height: 6, borderRadius: 3, background: 'rgba(148, 163, 184, 0.28)', overflow: 'hidden' }}
      >
        <span style={{ display: 'block', height: '100%', width: `${Math.min(100, (hud.score / def.target) * 100)}%`, background: 'linear-gradient(90deg, #FCD34D, #F59E0B)' }} />
      </span>
    </div>
  );

  const pocketNow = hud.pll > 0 ? [0.3, 0.7] : POCKET;
  const gLo = Math.round((1 - pocketNow[1]) * 100);
  const gHi = Math.round((1 - pocketNow[0]) * 100);
  const stageStars = modal?.stars ?? 0;
  const tierTimes = modal ? LEVELS[modal.completedLevel - 1].stars : null;
  const mono10: CSSProperties = { fontSize: '0.66rem', fontWeight: 800, letterSpacing: '0.06em' };

  return (
    <ArcadeStage
      title="ASRC Buffer Surfer"
      subtitle="Surfa il buffer: il labbro è overrun, il piatto è underrun, la tasca è a metà."
      tutorialHint="Trascina per salire e scendere sull'onda. Tieni premuto = accelera, rilascia = rallenta. Pareggia la velocità dell'onda per 2 s: RATIO LOCKED."
      paused={paused}
      onTogglePause={() => setPaused((p) => !p)}
      onRestart={handleRetry}
      onStart={() => { setBegun(true); startPlay(); }}
      hudTop={hudTop}
    >
      <div
        ref={boxRef}
        style={{
          position: 'relative',
          width: '100%',
          flex: '1 1 0',
          minHeight: 0,
          borderRadius: 14,
          overflow: 'hidden',
          background: '#050A14',
          border: '1.5px solid rgba(0, 230, 255, 0.4)',
          boxShadow: 'inset 0 0 26px rgba(0, 0, 0, 0.7), inset 0 0 0 2px rgba(212, 175, 55, 0.2), 0 12px 30px rgba(2, 6, 14, 0.6)',
          userSelect: 'none',
          WebkitUserSelect: 'none',
        }}
      >
        <style>{STYLE}</style>
        <canvas
          ref={canvasRef}
          data-testid="asrc-canvas"
          style={{ position: 'absolute', inset: 0, display: 'block', width: '100%', height: '100%', touchAction: 'none' }}
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={(e) => {
            if (phaseRef.current === 'intro') {
              startPlay();
            }
            if (phaseRef.current !== 'play' || pausedRef.current) return;
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            holdPtrs.current.set(e.pointerId, e.clientX);
          }}
          onPointerMove={(e) => {
            const x0 = holdPtrs.current.get(e.pointerId);
            if (x0 === undefined) return;
            e.preventDefault();
            holdPtrs.current.set(e.pointerId, e.clientX);
            steerAcc.current += (e.clientX - x0) / (boxW.current * 0.55);
          }}
          onPointerUp={(e) => {
            holdPtrs.current.delete(e.pointerId);
          }}
          onPointerCancel={(e) => {
            holdPtrs.current.delete(e.pointerId);
          }}
        />

        {/* edge danger glow: red on the lip side (right) and on the flats side (left) */}
        <div ref={edgeLRef} aria-hidden style={{ position: 'absolute', inset: '0 auto 0 0', width: '34%', pointerEvents: 'none', opacity: 0, background: 'linear-gradient(90deg, rgba(255, 40, 50, 0.55), rgba(255, 40, 50, 0))' }} />
        <div ref={edgeRRef} aria-hidden style={{ position: 'absolute', inset: '0 0 0 auto', width: '34%', pointerEvents: 'none', opacity: 0, background: 'linear-gradient(270deg, rgba(255, 40, 50, 0.55), rgba(255, 40, 50, 0))' }} />
        {/* speed lines on RATIO LOCKED */}
        <div
          ref={linesRef}
          aria-hidden
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            opacity: 0,
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              position: 'absolute',
              inset: '-20%',
              background:
                'repeating-conic-gradient(from 0deg at 50% 48%, rgba(255, 236, 170, 0) 0deg, rgba(255, 236, 170, 0.55) 0.5deg, rgba(255, 236, 170, 0) 1.6deg, rgba(255, 236, 170, 0) 4.1deg, rgba(120, 240, 255, 0.45) 4.4deg, rgba(120, 240, 255, 0) 5.4deg, rgba(255, 236, 170, 0) 9deg)',
              WebkitMaskImage: 'radial-gradient(circle at 50% 48%, transparent 34%, #000 78%)',
              maskImage: 'radial-gradient(circle at 50% 48%, transparent 34%, #000 78%)',
              animation: 'asrc-lines 0.35s linear infinite alternate',
            }}
          />
        </div>

        {/* active power-ups: chip with remaining time */}
        <div aria-hidden style={{ position: 'absolute', left: 6, top: 6, display: 'flex', flexDirection: 'column', gap: 4, pointerEvents: 'none' }}>
          {POWER_ORDER.map((k) => {
            const left = hud[k];
            if (left <= 0) return null;
            const ui = POWER_UI[k];
            const total = k === 'shield' ? 1 : POWER_DURATION[k];
            return (
              <div
                key={k}
                data-testid={`power-chip-${k}`}
                className="mono"
                style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 5, height: 24, padding: '0 8px 0 6px', borderRadius: 12, overflow: 'hidden', fontSize: '0.66rem', fontWeight: 900, color: '#fff', background: 'rgba(5, 10, 20, 0.72)', border: `1.5px solid ${ui.color}`, boxShadow: `0 0 10px ${ui.color}66`, opacity: left < 1.5 && k !== 'shield' ? 0.65 : 1 }}
              >
                <span style={{ width: 9, height: 9, borderRadius: '50%', background: ui.color, boxShadow: `0 0 6px ${ui.color}` }} />
                <span style={{ color: ui.color, letterSpacing: '0.05em' }}>{ui.label}</span>
                {k !== 'shield' && <span>{left.toFixed(1)}s</span>}
                <span style={{ position: 'absolute', left: 0, bottom: 0, height: 2.5, width: `${Math.min(1, left / total) * 100}%`, background: ui.color }} />
              </div>
            );
          })}
        </div>

        {/* buffer gauge: lip (overrun) on top, flats (underrun) below, pocket in the middle */}
        <div aria-hidden style={{ position: 'absolute', right: 7, top: '16%', bottom: '24%', width: 26, pointerEvents: 'none', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 }}>
          <span style={{ ...mono10, color: '#FCA5A5' }}>OVR</span>
          <div style={{ position: 'relative', flex: 1, width: 9, borderRadius: 5, background: `linear-gradient(180deg, rgba(255,70,70,0.9) 0%, rgba(255,70,70,0.9) 9%, rgba(212,175,55,0.35) 9%, rgba(212,175,55,0.35) ${gLo}%, rgba(52,211,153,0.9) ${gLo}%, rgba(52,211,153,0.9) ${gHi}%, rgba(212,175,55,0.35) ${gHi}%, rgba(212,175,55,0.35) 91%, rgba(255,70,70,0.9) 91%)`, border: '1px solid rgba(226,232,240,0.55)', boxShadow: '0 0 8px rgba(0,0,0,0.6)' }}>
            <div
              ref={bufMarkRef}
              style={{ position: 'absolute', left: '50%', top: '50%', width: 17, height: 17, marginLeft: -8.5, marginTop: -8.5, borderRadius: '50%', background: 'radial-gradient(circle at 35% 30%, #FFF3C4, #D4AF37 60%, #8A6A12)', boxShadow: '0 0 10px rgba(246,226,156,0.9)' }}
            />
          </div>
          <span style={{ ...mono10, color: '#FCA5A5' }}>UND</span>
        </div>

        {/* ratio bar (speed / wave speed) */}
        <div aria-hidden style={{ position: 'absolute', left: '50%', bottom: 10, transform: 'translateX(-50%)', width: 'min(72%, 250px)', pointerEvents: 'none', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
          <span ref={ratioTextRef} className="mono" style={{ ...mono10, fontSize: '0.72rem', textShadow: '0 1px 4px #000, 0 0 8px #000' }}>RATIO 1.00×</span>
          <div style={{ position: 'relative', width: '100%', height: 9, borderRadius: 5, background: 'rgba(5, 10, 20, 0.72)', border: '1px solid rgba(226,232,240,0.5)' }}>
            <div ref={ratioBandRef} style={{ position: 'absolute', top: 0, bottom: 0, borderRadius: 4, background: 'rgba(52, 211, 153, 0.55)' }} />
            <div ref={lockFillRef} style={{ position: 'absolute', left: 0, bottom: -4, height: 3, borderRadius: 2, background: '#00E6FF', boxShadow: '0 0 6px #00E6FF' }} />
            <div ref={ratioMarkRef} style={{ position: 'absolute', top: -3, width: 5, height: 15, marginLeft: -2.5, borderRadius: 3, background: '#F6E29C', boxShadow: '0 0 8px rgba(246,226,156,0.9)' }} />
          </div>
        </div>

        {toast && (
          <div
            key={toast.id}
            aria-live="polite"
            className="mono"
            style={{ position: 'absolute', left: 0, right: 0, top: '19%', textAlign: 'center', pointerEvents: 'none', animation: 'asrc-toast 1.5s ease-out forwards' }}
          >
            <div style={{ fontSize: '1.05rem', fontWeight: 900, letterSpacing: '0.14em', color: toast.color, textShadow: '0 2px 8px #000, 0 0 14px rgba(0,0,0,0.8)' }}>{toast.text}</div>
            <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#E2E8F0', textShadow: '0 1px 5px #000' }}>{toast.sub}</div>
          </div>
        )}
        {flash > 0 && (
          <div key={flash} aria-hidden style={{ position: 'absolute', inset: 0, pointerEvents: 'none', background: '#fff', animation: 'asrc-flash 0.7s ease-out forwards' }} />
        )}

        {glError && (
          <div className="mono" style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, textAlign: 'center', fontSize: '0.8rem', color: '#E2E8F0' }}>
            WebGL non disponibile su questo dispositivo.
          </div>
        )}

        {phase === 'intro' && begun && sceneReady && !paused && (
          <div
            data-testid="intro-card"
            onPointerDown={startPlay}
            style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 10, background: 'rgba(3, 7, 14, 0.5)', cursor: 'pointer' }}
          >
            <div className="card-frame-legendary" style={{ width: 'min(100%, 290px)' }}>
              <div className="card-frame-inner" style={{ alignItems: 'center', textAlign: 'center', gap: 6, padding: '10px 12px 12px' }}>
                <span className="mono" style={{ fontSize: '0.66rem', letterSpacing: '0.14em', color: '#F6E29C' }}>
                  LIVELLO {level}/{LEVELS.length} · {def.rate}
                </span>
                <h3 className="collector-title" style={{ fontSize: '1.05rem' }}>{def.title}</h3>
                <hr className="collector-divider" />
                <p className="mono" style={{ fontSize: '0.72rem', lineHeight: 1.45, color: '#E2E8F0', margin: 0 }}>
                  Trascina: sali/scendi sull&apos;onda.<br />
                  Premi = accelera · rilascia = frena.<br />
                  Pareggia l&apos;onda {LOCK_HOLD_SEC} s: RATIO LOCKED.
                </p>
                <p className="mono" style={{ fontSize: '0.68rem', color: '#94A3B8', margin: 0 }}>
                  {bestForLevel ? `Record ${bestForLevel.time.toFixed(1)}s · ★★★ ≤${def.stars[0]}s` : `★★★ entro ${def.stars[0]}s`}
                </p>
                <span className="btn btn-primary" style={{ minHeight: 44, width: '100%', justifyContent: 'center', fontWeight: 800 }}>
                  Tocca per partire
                </span>
              </div>
            </div>
          </div>
        )}

        {paused && !modal && (
          <div style={{ position: 'absolute', inset: 0, background: 'rgba(3, 7, 14, 0.72)', backdropFilter: 'blur(4px)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
            <span className="mono" style={{ fontSize: '1.1rem', fontWeight: 900, color: '#00E6FF', letterSpacing: '0.12em' }}>
              SURF IN PAUSA
            </span>
            <button type="button" className="btn btn-primary" onClick={() => setPaused(false)} style={{ minHeight: 44, padding: '6px 16px', fontWeight: 700 }}>
              Riprendi
            </button>
          </div>
        )}

        {modal && (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 10, background: 'rgba(3, 7, 14, 0.66)', backdropFilter: 'blur(3px)' }}>
            <div className="card-frame-legendary" data-testid="level-card" style={{ width: 'min(100%, 280px)', maxHeight: '100%' }}>
              <div className="card-frame-inner" style={{ alignItems: 'center', textAlign: 'center', gap: 6, padding: '10px 12px 12px' }}>
                <span className="mono" style={{ fontSize: '0.66rem', letterSpacing: '0.14em', color: '#F6E29C' }}>
                  {modal.isCampaignWin ? 'CAMPAGNA COMPLETATA' : `LIVELLO ${modal.completedLevel}/${LEVELS.length}`}
                </span>
                <h3 className="collector-title" style={{ fontSize: '1rem', display: 'flex', alignItems: 'center', gap: 6 }}>
                  {modal.isCampaignWin ? <Trophy size={18} /> : <Sparkles size={16} />}
                  {LEVELS[modal.completedLevel - 1].title}
                </h3>
                <hr className="collector-divider" />
                <div style={{ display: 'flex', gap: 6 }} aria-label={`${stageStars} stelle su 3`}>
                  {[1, 2, 3].map((n) => (
                    <Star
                      key={n}
                      size={30}
                      strokeWidth={1.6}
                      color={n <= stageStars ? '#F6E29C' : '#475569'}
                      fill={n <= stageStars ? '#D4AF37' : 'transparent'}
                      style={{ filter: n <= stageStars ? 'drop-shadow(0 0 6px rgba(212,175,55,0.7))' : 'none' }}
                    />
                  ))}
                </div>
                <div className="mono" style={{ fontSize: '0.8rem', color: '#E2E8F0', lineHeight: 1.45 }}>
                  <div>TEMPO {modal.timeSec.toFixed(1)}s · LOCK {modal.lockSec.toFixed(0)}s</div>
                  <div style={{ color: modal.newBest ? '#6EE7B7' : '#94A3B8' }}>
                    {modal.newBest ? 'NUOVO RECORD ' : 'RECORD '}
                    {modal.best.time.toFixed(1)}s
                    {tierTimes ? ` · ★★★ ≤${tierTimes[0]}s` : ''}
                  </div>
                </div>
                <p className="collector-tagline" style={{ fontSize: '0.72rem' }}>
                  {modal.stars === 3
                    ? 'Rate perfetto. Il buffer ti deve un caffè.'
                    : modal.stars === 2
                      ? 'Bella onda. Un filo di jitter, ma si perdona.'
                      : modal.wipeouts > 0
                        ? 'Overrun, underrun… ma sei tornato a galla.'
                        : 'Arrivato a riva. Con calma.'}
                </p>
                <div style={{ display: 'flex', gap: 8, marginTop: 2, width: '100%' }}>
                  <button type="button" className="btn btn-ghost" onClick={handleRetry} style={{ flex: 1, minHeight: 44, padding: '6px 10px', fontWeight: 700, justifyContent: 'center' }}>
                    <RotateCcw size={15} />
                    <span>Riprova</span>
                  </button>
                  <button type="button" className="btn btn-primary" onClick={handleNext} style={{ flex: 1.2, minHeight: 44, padding: '6px 10px', fontWeight: 700, justifyContent: 'center' }}>
                    <span>{modal.isCampaignWin ? 'Da capo' : 'Avanti'}</span>
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </ArcadeStage>
  );
}
