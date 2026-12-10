import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { AlertTriangle, Play, RotateCcw } from 'lucide-react';
import { ArcadeStage } from '../components/ArcadeStage';
import { VirtualJoypad, type JoypadState } from '../components/VirtualJoypad';
import { pollPrimaryGamepad } from '../hooks/useGamepad';
import { ChiptuneSynth } from '../utils/chiptune';
import { safeGetJson, safeSetJson } from '../utils/storage';
import { EndCard } from './shared/EndCard';
import { mergeBest, type BestRecord } from './shared/gameProgress';
import { GargantuaRenderer3D } from './gargantua/core';
import { GARGANTUA_BEST_KEY, GARGANTUA_LEVELS, bestKey, getMissionEntry } from './gargantua/missionCatalog';
import {
  buildHudSnapshot,
  clamp,
  createSim,
  getLevelDescription,
  getMissionMeta,
  setMannTurretAim,
  setSlingshotAim,
  startSimPlay,
  stepSim,
  triggerMannShot,
  type HudSnapshot,
  type HudTone,
  type MissionId,
  type MissionLevel,
  type MissionPhase,
  type SimEvent,
  type SimInput,
  type SimState,
} from './gargantua/gargantuaSim';

const INITIAL_JOYPAD: JoypadState = {
  up: false,
  down: false,
  left: false,
  right: false,
  x: 0,
  y: 0,
  actionA: false,
  actionB: false,
};

/* One mission = 3 levels (L1 -> L2 -> L3), chosen from the Gargantua menu. */
const LEVELS = GARGANTUA_LEVELS;
const BEST_KEY = GARGANTUA_BEST_KEY;

const GOALS: Record<MissionId, string> = {
  docking: 'OBIETTIVO: giri al target, asse al centro, poi DOCK',
  miller: 'OBIETTIVO: tieni BURN, prendi le celle, evita l’onda',
  mann: 'OBIETTIVO: tocca lo schermo e spara ai ghiacci',
  slingshot: 'OBIETTIVO: trascina, rilascia e prendi tutte le boe',
};

interface EndInfo {
  won: boolean;
  stars: number;
  timeSec: number;
  detail: string;
  best?: BestRecord;
  newBest: boolean;
}

/** Stars by remaining hull (3 shields = 3 stars) or by probe launches used. */
function rateStage(sim: SimState): { stars: number; detail: string } {
  switch (sim.mission) {
    case 'docking':
      return { stars: clamp(sim.m1Hull, 1, 3), detail: `Scudi ${sim.m1Hull}/3` };
    case 'miller':
      return { stars: clamp(sim.m2Hull, 1, 3), detail: `Scudi ${sim.m2Hull}/3` };
    case 'mann':
      return { stars: clamp(sim.m3Hull, 1, 3), detail: `Scudi ${sim.m3Hull}/3` };
    case 'slingshot':
      return {
        stars: sim.m4ShotsUsed <= 2 ? 3 : sim.m4ShotsUsed <= 3 ? 2 : 1,
        detail: `Lanci ${sim.m4ShotsUsed}/${sim.m4MaxShots}`,
      };
  }
}

function firstSentence(text: string): string {
  const m = text.match(/^.*?[.!?](\s|$)/);
  const t = (m ? m[0] : text).trim();
  return t.length > 120 ? `${t.slice(0, 117)}...` : t;
}

interface TacticalToast {
  id: number;
  text: string;
  color: string;
}

function metricTextColor(tone: HudTone): string {
  switch (tone) {
    case 'cyan':
      return '#00E6FF';
    case 'amber':
      return '#F6E29C';
    case 'green':
      return '#34D399';
    case 'danger':
      return '#FCA5A5';
    case 'neutral':
      return '#E2E8F0';
  }
}

function pillColors(tone: HudTone): { border: string; bg: string; text: string; glow: string } {
  switch (tone) {
    case 'green':
      return {
        border: 'rgba(16, 185, 129, 0.58)',
        bg: 'rgba(16, 185, 129, 0.16)',
        text: '#A7F3D0',
        glow: '0 0 12px rgba(16, 185, 129, 0.24)',
      };
    case 'amber':
      return {
        border: 'rgba(212, 175, 55, 0.62)',
        bg: 'rgba(212, 175, 55, 0.18)',
        text: '#F6E29C',
        glow: '0 0 12px rgba(212, 175, 55, 0.22)',
      };
    case 'danger':
      return {
        border: 'rgba(239, 68, 68, 0.65)',
        bg: 'rgba(239, 68, 68, 0.2)',
        text: '#FECACA',
        glow: '0 0 14px rgba(239, 68, 68, 0.32)',
      };
    case 'cyan':
    case 'neutral':
      return {
        border: 'rgba(0, 230, 255, 0.55)',
        bg: 'rgba(0, 230, 255, 0.14)',
        text: '#B8F8FF',
        glow: '0 0 12px rgba(0, 230, 255, 0.22)',
      };
  }
}

const OVERLAY_BACKDROP_STYLE: CSSProperties = {
  position: 'absolute',
  inset: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '64px 8px 8px',
  boxSizing: 'border-box',
  background: 'rgba(6, 10, 20, 0.68)',
  backdropFilter: 'blur(5px)',
  WebkitBackdropFilter: 'blur(5px)',
  zIndex: 12,
};

const MODAL_CARD_STYLE: CSSProperties = {
  width: '100%',
  maxWidth: 356,
  padding: '10px 12px',
  borderRadius: 14,
  background: 'linear-gradient(180deg, rgba(23, 36, 52, 0.96), rgba(11, 18, 32, 0.98))',
  border: '1px solid rgba(212, 175, 55, 0.48)',
  boxShadow: '0 14px 36px rgba(0, 0, 0, 0.68)',
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  maxHeight: '100%',
  overflowY: 'auto',
  boxSizing: 'border-box',
};

export interface GargantuaLabGameProps {
  mission: MissionId;
  /** Back to the Gargantua menu (end card of level 3). */
  onExit: () => void;
}

/* "FISICA VERA" card shown in the mission intro: what is real, what does not add up. */
function PhysicsCard({ mission }: { mission: string }) {
  const entry = getMissionEntry(mission);
  if (!entry) return null;
  const head = (color: string, text: string) => (
    <div style={{ color, fontSize: '0.68rem', fontWeight: 800, letterSpacing: '0.12em', textAlign: 'left', marginTop: 2 }}>{text}</div>
  );
  const paras = (list: string[]) =>
    list.map((t, i) => (
      <p key={i} style={{ margin: 0, fontSize: '0.66rem', lineHeight: 1.32, color: '#CBD5E1', textAlign: 'left' }}>
        {t}
      </p>
    ));
  return (
    <div
      style={{
        width: '100%',
        maxWidth: 340,
        boxSizing: 'border-box',
        padding: '7px 9px',
        borderRadius: 12,
        border: '1px solid rgba(212, 175, 55, 0.5)',
        background: 'rgba(212, 175, 55, 0.07)',
        display: 'flex',
        flexDirection: 'column',
        gap: 4,
        position: 'relative',
      }}
    >
      <div style={{ color: '#F6E29C', fontSize: '0.7rem', fontWeight: 800, letterSpacing: '0.16em', textAlign: 'center' }}>
        FISICA VERA
      </div>
      <div
        tabIndex={0}
        aria-label="Fisica vera, scorri per leggere"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 5,
          maxHeight: 'max(110px, calc(100dvh - 480px))',
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          paddingBottom: 14,
          WebkitMaskImage: 'linear-gradient(to bottom, #000 calc(100% - 16px), transparent)',
          maskImage: 'linear-gradient(to bottom, #000 calc(100% - 16px), transparent)',
        }}
      >
        {head('#4ADE80', '✓ REAL SCIENCE')}
        {paras(entry.realScience)}
        {head('#F87171', '✗ HOLLYWOOD MODE')}
        {paras(entry.hollywood)}
        {head('#F6E29C', 'ENGINEERING VERDICT')}
        <p style={{ margin: 0, fontSize: '0.7rem', lineHeight: 1.3, color: '#F6E29C', fontStyle: 'italic', textAlign: 'left' }}>
          {entry.verdict}
        </p>
      </div>
    </div>
  );
}

export function GargantuaLabGame({ mission, onExit }: GargantuaLabGameProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<GargantuaRenderer3D | null>(null);

  const synthRef = useRef<ChiptuneSynth | null>(null);
  const joypadRef = useRef<JoypadState>({ ...INITIAL_JOYPAD });
  const simRef = useRef<SimState>(createSim(mission, 1, 'briefing'));

  const pausedRef = useRef<boolean>(false);
  const pendingPressARef = useRef<boolean>(false);
  const pendingPressBRef = useRef<boolean>(false);
  const prevGamepadARef = useRef<boolean>(false);
  const prevGamepadBRef = useRef<boolean>(false);
  const prevGamepadPauseRef = useRef<boolean>(false);
  const pointerAimingRef = useRef<boolean>(false);
  const toastSeqRef = useRef<number>(0);
  const toastTimerRef = useRef<number | null>(null);
  const goalTimerRef = useRef<number | null>(null);
  const levelRef = useRef<MissionLevel>(1);
  const playStartRef = useRef<number>(0);
  const dragRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  const missionId = mission;
  const [paused, setPaused] = useState<boolean>(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [toast, setToast] = useState<TacticalToast | null>(null);
  const [level, setLevel] = useState<MissionLevel>(1);
  const [goal, setGoal] = useState<string | null>(null);
  const [end, setEnd] = useState<EndInfo | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(() => buildHudSnapshot(simRef.current));

  const syncHudNow = useCallback(() => {
    setHud(buildHudSnapshot(simRef.current));
  }, []);

  const showToast = useCallback((text: string, color: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastSeqRef.current += 1;
    const id = toastSeqRef.current;
    setToast({ id, text, color });
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast((prev) => (prev && prev.id === id ? null : prev));
    }, 1050);
  }, []);

  const dispatchSimEvents = useCallback(
    (events: SimEvent[]) => {
      const synth = synthRef.current;
      for (let i = 0; i < events.length; i += 1) {
        const ev = events[i];
        if (!ev) continue;
        switch (ev.type) {
          case 'point':
          case 'lockReady':
            synth?.playPoint();
            break;
          case 'shoot':
            synth?.playShoot();
            break;
          case 'hit':
            synth?.playHit();
            break;
          case 'fail':
            synth?.playFail();
            break;
          case 'powerup':
            synth?.playPowerup();
            break;
          case 'levelUp':
            synth?.playLevelUp();
            break;
          case 'win':
            synth?.playWin();
            break;
        }
        if (ev.text) {
          showToast(ev.text, ev.color ?? '#00E6FF');
        }
      }
    },
    [showToast],
  );

  useEffect(() => {
    const synth = new ChiptuneSynth();
    synthRef.current = synth;
    synth.startMusic('space-synth');
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      if (goalTimerRef.current !== null) {
        window.clearTimeout(goalTimerRef.current);
        goalTimerRef.current = null;
      }
      synth.dispose();
      synthRef.current = null;
    };
  }, []);

  useEffect(() => {
    pausedRef.current = paused;
    synthRef.current?.setLocalMuted(paused);
  }, [paused]);

  const showGoal = useCallback((mission: MissionId) => {
    if (goalTimerRef.current !== null) window.clearTimeout(goalTimerRef.current);
    setGoal(GOALS[mission]);
    goalTimerRef.current = window.setTimeout(() => {
      goalTimerRef.current = null;
      setGoal(null);
    }, 4200);
  }, []);

  const beginStage = useCallback(
    (lvl: MissionLevel, phase: MissionPhase) => {
      pendingPressARef.current = false;
      pendingPressBRef.current = false;
      levelRef.current = lvl;
      playStartRef.current = 0;
      simRef.current = createSim(mission, lvl, phase);
      setLevel(lvl);
      setPaused(false);
      setToast(null);
      setEnd(null);
      setHud(buildHudSnapshot(simRef.current));
      if (phase === 'playing') {
        showGoal(mission);
        synthRef.current?.playPoint();
      }
    },
    [mission, showGoal],
  );

  /** Called by the ArcadeStage intro START button: level 1 starts only then. */
  const startMission = useCallback(() => {
    const sim = simRef.current;
    if (sim.phase !== 'briefing') return;
    pendingPressARef.current = false;
    pendingPressBRef.current = false;
    playStartRef.current = sim.time;
    const evs = startSimPlay(sim);
    dispatchSimEvents(evs);
    setPaused(false);
    showGoal(sim.mission);
    syncHudNow();
  }, [dispatchSimEvents, showGoal, syncHudNow]);

  // End of a stage: rate it, save the best, show the end card.
  useEffect(() => {
    if (hud.phase !== 'won' && hud.phase !== 'lost') return;
    const sim = simRef.current;
    const lvl = levelRef.current;
    if (hud.phase === 'lost') {
      setEnd({ won: false, stars: 0, timeSec: 0, detail: '', newBest: false });
      return;
    }
    const timeSec = Math.max(1, sim.time - playStartRef.current - sim.cinematicDuration);
    const { stars, detail } = rateStage(sim);
    const bestMap = safeGetJson<Record<string, BestRecord>>(BEST_KEY, {});
    const { record, newBest } = mergeBest(bestMap[bestKey(mission, lvl)], timeSec, stars);
    safeSetJson(BEST_KEY, { ...bestMap, [bestKey(mission, lvl)]: record });
    setEnd({ won: true, stars, timeSec, detail, best: record, newBest });
  }, [hud.phase, mission]);

  const handleTogglePause = useCallback(() => {
    if (simRef.current.phase !== 'playing') return;
    setPaused((prev) => !prev);
  }, []);

  const handleRestart = useCallback(() => {
    if (simRef.current.phase === 'briefing') return;
    beginStage(levelRef.current, 'playing');
  }, [beginStage]);

  const handleJoypadChange = useCallback((state: JoypadState) => {
    joypadRef.current = state;
  }, []);

  const handlePressA = useCallback(() => {
    const sim = simRef.current;
    if (sim.phase === 'playing' && !pausedRef.current) {
      pendingPressARef.current = true;
    }
  }, []);

  const handlePressB = useCallback(() => {
    if (simRef.current.phase === 'playing' && !pausedRef.current) {
      pendingPressBRef.current = true;
    }
  }, []);

  const handleCanvasPointer = useCallback(
    (clientX: number, clientY: number, isPress: boolean) => {
      const sim = simRef.current;
      const canvas = canvasRef.current;
      const renderer = rendererRef.current;
      if (sim.phase !== 'playing' || pausedRef.current || !canvas || !renderer) return;

      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
      const ndcY = -(((clientY - rect.top) / rect.height) * 2 - 1);

      if (sim.mission === 'mann') {
        const aim = renderer.aimMannFromNdc(ndcX, ndcY);
        setMannTurretAim(sim, aim.yaw, aim.pitch);
        if (isPress) {
          const evs = triggerMannShot(sim);
          dispatchSimEvents(evs);
        }
      } else if (sim.mission === 'slingshot' && sim.m4SubState === 'aiming') {
        const aim = renderer.aimSlingshotFromNdc(ndcX, ndcY, sim);
        if (aim) {
          setSlingshotAim(sim, aim.angleDeg, aim.power);
        }
      }
    },
    [dispatchSimEvents],
  );

  const onCanvasPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      if (simRef.current.phase !== 'playing' || pausedRef.current) return;
      if (simRef.current.mission !== 'mann' && simRef.current.mission !== 'slingshot') return;
      e.currentTarget.setPointerCapture(e.pointerId);
      pointerAimingRef.current = true;
      dragRef.current = { x: e.clientX, y: e.clientY, moved: false };
      handleCanvasPointer(e.clientX, e.clientY, true);
    },
    [handleCanvasPointer],
  );

  const onCanvasPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      if (!pointerAimingRef.current) return;
      const d = dragRef.current;
      if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) d.moved = true;
      handleCanvasPointer(e.clientX, e.clientY, false);
    },
    [handleCanvasPointer],
  );

  const onCanvasPointerUp = useCallback(() => {
    pointerAimingRef.current = false;
    const d = dragRef.current;
    dragRef.current = null;
    // Slingshot: release after a drag launches the probe (the LAUNCH button still works).
    const sim = simRef.current;
    if (
      d?.moved &&
      sim.phase === 'playing' &&
      sim.mission === 'slingshot' &&
      sim.m4SubState === 'aiming' &&
      !pausedRef.current
    ) {
      pendingPressARef.current = true;
    }
  }, []);

  // Main WebGL 3D Renderer + Simulation Loop
  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return undefined;

    let renderer: GargantuaRenderer3D;
    try {
      const initW = Math.max(260, stage.clientWidth);
      const initH = Math.max(220, stage.clientHeight);
      renderer = new GargantuaRenderer3D(canvas, initW, initH);
      rendererRef.current = renderer;
      setWebglError(null);
    } catch {
      setWebglError('WebGL 3D non disponibile su questo dispositivo/browser.');
      return undefined;
    }

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      renderer.resize(entry.contentRect.width, entry.contentRect.height);
    });
    ro.observe(stage);

    let rafId = 0;
    let lastTs = performance.now();
    let hudAccum = 0;

    const tick = (now: number) => {
      const rawDtMs = now - lastTs;
      lastTs = now;
      const dt = clamp(rawDtMs / 1000, 0.001, 0.05);

      const sim = simRef.current;
      const gp = pollPrimaryGamepad();

      if (gp.pausePressed && !prevGamepadPauseRef.current && sim.phase === 'playing') {
        setPaused((prev) => !prev);
      }
      prevGamepadPauseRef.current = gp.pausePressed;

      const gpJustA = gp.actionA && !prevGamepadARef.current;
      const gpJustB = gp.actionB && !prevGamepadBRef.current;
      prevGamepadARef.current = gp.actionA;
      prevGamepadBRef.current = gp.actionB;

      if (sim.phase === 'briefing') {
        pendingPressARef.current = false;
        pendingPressBRef.current = false;
      } else if (!pausedRef.current) {
        const joy = joypadRef.current;
        const input: SimInput = {
          x: Math.abs(gp.x) > Math.abs(joy.x) ? gp.x : joy.x,
          y: Math.abs(gp.y) > Math.abs(joy.y) ? gp.y : joy.y,
          actionA: joy.actionA || gp.actionA,
          actionB: joy.actionB || gp.actionB,
          justPressedA: pendingPressARef.current || gpJustA,
          justPressedB: pendingPressBRef.current || gpJustB,
        };
        pendingPressARef.current = false;
        pendingPressBRef.current = false;

        const prevPhase = sim.phase;
        const events = stepSim(sim, input, dt);
        if (events.length > 0) {
          dispatchSimEvents(events);
        }
        if (sim.phase !== prevPhase) {
          syncHudNow();
        }
      } else {
        pendingPressARef.current = false;
        pendingPressBRef.current = false;
      }

      renderer.render(sim, rawDtMs);

      hudAccum += dt;
      if (hudAccum >= 0.085) {
        hudAccum = 0;
        syncHudNow();
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.dispose();
      rendererRef.current = null;
    };
  }, [dispatchSimEvents, syncHudNow]);

  const activeMeta = getMissionMeta(missionId);
  const activeLevelInfo = getLevelDescription(missionId, hud.level);
  const pillStyle = pillColors(hud.pillTone);
  const simSnapshot = simRef.current;

  let inlinePrompt: string | null = null;
  if (hud.phase === 'playing' && !paused) {
    if (missionId === 'docking' && simSnapshot.m1LockProgress >= 0.72) {
      inlinePrompt = 'ALLINEATO: PREMI DOCK!';
    } else if (missionId === 'miller') {
      if (simSnapshot.m2GraceTimer > 0) {
        inlinePrompt = 'ONDA! TIENI BURN';
      } else if (simSnapshot.m2Fuel <= 50 && !simSnapshot.m2Staged) {
        inlinePrompt = 'FUEL BASSO: PREMI STAGE';
      }
    } else if (missionId === 'slingshot' && simSnapshot.m4SubState === 'aiming') {
      inlinePrompt = 'TRASCINA E RILASCIA PER LANCIARE';
    }
  }

  const hudTop = (
    <div
      className="mono"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        height: 40,
        padding: '0 8px',
        borderRadius: 12,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        fontSize: '0.68rem',
        fontWeight: 800,
        color: '#E2E8F0',
        background: 'linear-gradient(180deg, rgba(22, 36, 54, 0.9) 0%, rgba(10, 17, 30, 0.94) 100%)',
        border: '1px solid rgba(212, 175, 55, 0.34)',
      }}
      title={`Livello ${level}/${LEVELS} · ${activeLevelInfo.levelLabel}`}
    >
      <span style={{ color: '#F6E29C', flexShrink: 0 }}>{`L${level}/${LEVELS}`}</span>
      <span
        style={{
          color: pillStyle.text,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          minWidth: 0,
        }}
      >
        {hud.pillText}
      </span>
    </div>
  );

  /* Mission name + live metrics float on top of the canvas (the toolbar has one line only). */
  const topOverlay = (
    <div
      style={{
        position: 'absolute',
        top: 6,
        left: 6,
        right: 6,
        zIndex: 13,
        display: 'flex',
        flexDirection: 'column',
        gap: 4,
        pointerEvents: 'none',
      }}
    >
      <div
        className="mono"
        style={{
          display: 'flex',
          gap: 8,
          alignSelf: 'flex-start',
          padding: '2px 8px',
          borderRadius: 8,
          background: 'rgba(11, 18, 32, 0.6)',
          whiteSpace: 'nowrap',
          maxWidth: '100%',
          overflow: 'hidden',
        }}
      >
        <span style={{ fontSize: '0.64rem', fontWeight: 800, color: '#F6E29C' }}>
          {activeMeta.shortLabel}
        </span>
        {hud.metrics.map((metric) => (
          <span key={metric.label} style={{ fontSize: '0.64rem' }}>
            <span style={{ color: '#94A3B8' }}>{metric.label} </span>
            <span style={{ fontWeight: 800, color: metricTextColor(metric.tone) }}>{metric.value}</span>
          </span>
        ))}
      </div>
    </div>
  );

  const overlayControls = (
    <VirtualJoypad
      mode={activeMeta.joypadMode}
      labelA={activeMeta.labelA}
      toneA={activeMeta.toneA}
      labelB={activeMeta.labelB}
      toneB={activeMeta.toneB}
      onChange={handleJoypadChange}
      onPressA={handlePressA}
      onPressB={handlePressB}
    />
  );

  return (
    <ArcadeStage
      title="GARGANTUA: No Time for Hollywood"
      subtitle={`${activeMeta.title}: 3 livelli, sempre più difficili. Più stelle con meno danni.`}
      tutorialHint={GOALS[mission]}
      introExtra={<PhysicsCard mission={mission} />}
      onStart={startMission}
      paused={paused}
      onTogglePause={hud.phase === 'playing' ? handleTogglePause : undefined}
      onRestart={handleRestart}
      preferLandscape
      hudTop={hudTop}
      overlayControls={overlayControls}
    >
      <div
        ref={stageRef}
        style={{
          position: 'relative',
          flex: '1 1 0',
          minHeight: 0,
          width: '100%',
          background: '#050914',
          overflow: 'hidden',
        }}
      >
        <canvas
          ref={canvasRef}
          onPointerDown={onCanvasPointerDown}
          onPointerMove={onCanvasPointerMove}
          onPointerUp={onCanvasPointerUp}
          onPointerCancel={onCanvasPointerUp}
          style={{
            position: 'absolute',
            inset: 0,
            display: 'block',
            width: '100%',
            height: '100%',
            touchAction: 'none',
          }}
        />

        {topOverlay}

        {/* WebGL Fallback Warning */}
        {webglError && (
          <div style={OVERLAY_BACKDROP_STYLE}>
            <div style={MODAL_CARD_STYLE}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#FCA5A5' }}>
                <AlertTriangle size={18} />
                <strong>Motore 3D non inizializzato</strong>
              </div>
              <p style={{ margin: 0, fontSize: '0.8rem', color: '#E2E8F0' }}>{webglError}</p>
            </div>
          </div>
        )}

        {/* Transient Tactical Event Toast */}
        {toast && hud.phase === 'playing' && (
          <div
            className="mono"
            style={{
              position: 'absolute',
              top: 36,
              left: '50%',
              transform: 'translateX(-50%)',
              padding: '4px 11px',
              borderRadius: 999,
              background: 'rgba(11, 18, 32, 0.86)',
              border: `1px solid ${toast.color}`,
              color: toast.color,
              fontSize: '0.72rem',
              fontWeight: 800,
              letterSpacing: '0.03em',
              pointerEvents: 'none',
              whiteSpace: 'nowrap',
              boxShadow: '0 6px 18px rgba(0, 0, 0, 0.5)',
              zIndex: 8,
            }}
          >
            {toast.text}
          </div>
        )}

        {/* Contextual Non-Blocking Tactical Prompt */}
        {goal && hud.phase === 'playing' && !paused && (
          <div
            className="mono"
            style={{
              position: 'absolute',
              bottom: 12,
              left: '50%',
              transform: 'translateX(-50%)',
              maxWidth: 'calc(100% - 16px)',
              padding: '5px 11px',
              borderRadius: 999,
              background: 'rgba(11, 18, 32, 0.9)',
              border: '1px solid rgba(212, 175, 55, 0.7)',
              color: '#F6E29C',
              fontSize: '0.66rem',
              fontWeight: 800,
              pointerEvents: 'none',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              zIndex: 8,
            }}
          >
            {goal}
          </div>
        )}

        {inlinePrompt && !toast && !goal && (
          <div
            className="mono"
            style={{
              position: 'absolute',
              bottom: 12,
              left: '50%',
              transform: 'translateX(-50%)',
              padding: '4px 10px',
              borderRadius: 999,
              background: 'rgba(11, 18, 32, 0.8)',
              border: '1px solid rgba(0, 230, 255, 0.45)',
              color: '#B8F8FF',
              fontSize: '0.67rem',
              fontWeight: 700,
              letterSpacing: '0.02em',
              pointerEvents: 'none',
              whiteSpace: 'nowrap',
              zIndex: 7,
            }}
          >
            {inlinePrompt}
          </div>
        )}

        {/* Non-Blocking Victory Cinematic Banner */}
        {hud.phase === 'winning' && (
          <div
            className="mono"
            style={{
              position: 'absolute',
              bottom: 14,
              left: '50%',
              transform: 'translateX(-50%)',
              padding: '6px 14px',
              borderRadius: 999,
              background: 'rgba(16, 185, 129, 0.22)',
              border: '1px solid rgba(16, 185, 129, 0.72)',
              color: '#A7F3D0',
              fontSize: '0.72rem',
              fontWeight: 800,
              letterSpacing: '0.04em',
              pointerEvents: 'none',
              whiteSpace: 'nowrap',
              boxShadow: '0 0 22px rgba(16, 185, 129, 0.35)',
              zIndex: 9,
            }}
          >
            {`SEQUENZA CINEMATICA ✓ · ${Math.round(hud.cinematicProgress * 100)}%`}
          </div>
        )}

        {/* Paused Overlay */}
        {paused && hud.phase === 'playing' && (
          <div style={OVERLAY_BACKDROP_STYLE}>
            <div style={{ ...MODAL_CARD_STYLE, maxWidth: 290, textAlign: 'center' }}>
              <strong style={{ fontSize: '1rem', color: '#F6E29C', letterSpacing: '0.06em' }}>
                SIMULAZIONE IN PAUSA
              </strong>
              <p style={{ margin: 0, fontSize: '0.76rem', color: '#CBD5E1' }}>
                Relatività temporale congelata per {activeMeta.title}.
              </p>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ flex: 1, minHeight: 42 }}
                  onClick={handleTogglePause}
                >
                  <Play size={14} fill="currentColor" />
                  <span>Riprendi</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ flex: 1, minHeight: 42 }}
                  onClick={handleRestart}
                >
                  <RotateCcw size={14} />
                  <span>Riavvia</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* End of stage: stars, best, retry / next (shared EndCard) */}
        {(hud.phase === 'won' || hud.phase === 'lost') && end && (
          <EndCard
            caption={`LIVELLO ${level}/${LEVELS} · ${hud.levelBadge}`}
            title={end.won ? hud.outcomeTitle : 'Missione fallita'}
            stars={end.stars}
            victory={end.won && level >= LEVELS}
            lines={
              end.won ? (
                <span>{`${end.detail} · ${end.timeSec.toFixed(0)}s`}</span>
              ) : (
                <span style={{ fontSize: '0.72rem' }}>{firstSentence(hud.outcomeBody)}</span>
              )
            }
            bestLine={end.won && end.best ? `${end.best.time.toFixed(0)}s · ${end.best.stars}/3` : undefined}
            newBest={end.newBest}
            tagline={end.won && level >= LEVELS ? 'Missione completata!' : undefined}
            onRetry={() => beginStage(level, 'playing')}
            onNext={
              end.won
                ? () => (level >= LEVELS ? onExit() : beginStage((level + 1) as MissionLevel, 'playing'))
                : undefined
            }
            nextLabel={end.won ? (level >= LEVELS ? 'Menu' : `Livello ${level + 1}`) : undefined}
          />
        )}
      </div>
    </ArcadeStage>
  );
}

export default GargantuaLabGame;
