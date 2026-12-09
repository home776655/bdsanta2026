import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Play,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { ArcadeStage } from '../components/ArcadeStage';
import { VirtualJoypad, type JoypadState } from '../components/VirtualJoypad';
import { pollPrimaryGamepad } from '../hooks/useGamepad';
import { ChiptuneSynth } from '../utils/chiptune';
import { GargantuaRenderer3D } from './gargantua/GargantuaRenderer3D';
import {
  MISSIONS,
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
  padding: 12,
  background: 'rgba(6, 10, 20, 0.68)',
  backdropFilter: 'blur(5px)',
  WebkitBackdropFilter: 'blur(5px)',
  zIndex: 12,
};

const MODAL_CARD_STYLE: CSSProperties = {
  width: '100%',
  maxWidth: 356,
  padding: '13px 14px',
  borderRadius: 14,
  background: 'linear-gradient(180deg, rgba(23, 36, 52, 0.96), rgba(11, 18, 32, 0.98))',
  border: '1px solid rgba(212, 175, 55, 0.48)',
  boxShadow: '0 14px 36px rgba(0, 0, 0, 0.68)',
  display: 'flex',
  flexDirection: 'column',
  gap: 9,
};

export function GargantuaLabGame() {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<GargantuaRenderer3D | null>(null);

  const synthRef = useRef<ChiptuneSynth | null>(null);
  const joypadRef = useRef<JoypadState>({ ...INITIAL_JOYPAD });
  const simRef = useRef<SimState>(createSim('docking', 1, 'briefing'));

  const pausedRef = useRef<boolean>(false);
  const pendingPressARef = useRef<boolean>(false);
  const pendingPressBRef = useRef<boolean>(false);
  const prevGamepadARef = useRef<boolean>(false);
  const prevGamepadBRef = useRef<boolean>(false);
  const prevGamepadPauseRef = useRef<boolean>(false);
  const pointerAimingRef = useRef<boolean>(false);
  const toastSeqRef = useRef<number>(0);
  const toastTimerRef = useRef<number | null>(null);

  const [missionId, setMissionId] = useState<MissionId>('docking');
  const [paused, setPaused] = useState<boolean>(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [toast, setToast] = useState<TacticalToast | null>(null);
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
      synth.dispose();
      synthRef.current = null;
    };
  }, []);

  useEffect(() => {
    pausedRef.current = paused;
    synthRef.current?.setLocalMuted(paused);
  }, [paused]);

  const resetMission = useCallback(
    (nextMission: MissionId, nextLevel: MissionLevel, targetPhase: MissionPhase) => {
      pendingPressARef.current = false;
      pendingPressBRef.current = false;
      simRef.current = createSim(nextMission, nextLevel, targetPhase);
      setPaused(false);
      setToast(null);
      setMissionId(nextMission);
      setHud(buildHudSnapshot(simRef.current));
    },
    [],
  );

  const selectMission = useCallback(
    (nextMission: MissionId) => {
      resetMission(nextMission, 1, 'briefing');
    },
    [resetMission],
  );

  const startMission = useCallback(() => {
    const sim = simRef.current;
    if (sim.phase !== 'briefing') return;
    pendingPressARef.current = false;
    pendingPressBRef.current = false;
    const evs = startSimPlay(sim);
    dispatchSimEvents(evs);
    setPaused(false);
    syncHudNow();
  }, [dispatchSimEvents, syncHudNow]);

  const advanceLevel = useCallback(() => {
    const sim = simRef.current;
    if (sim.level >= 3) return;
    const nextLvl = (sim.level + 1) as MissionLevel;
    resetMission(sim.mission, nextLvl, 'playing');
    const info = getLevelDescription(sim.mission, nextLvl);
    showToast(info.levelLabel.toUpperCase(), '#00E6FF');
    synthRef.current?.playPoint();
  }, [resetMission, showToast]);

  const advanceMission = useCallback(() => {
    const order: MissionId[] = ['docking', 'miller', 'mann', 'slingshot'];
    const idx = order.indexOf(missionId);
    const next = order[(idx + 1) % order.length] ?? 'docking';
    resetMission(next, 1, 'briefing');
  }, [missionId, resetMission]);

  const handleTogglePause = useCallback(() => {
    if (simRef.current.phase !== 'playing') return;
    setPaused((prev) => !prev);
  }, []);

  const handleRestart = useCallback(() => {
    resetMission(simRef.current.mission, simRef.current.level, 'playing');
  }, [resetMission]);

  const handleJoypadChange = useCallback((state: JoypadState) => {
    joypadRef.current = state;
  }, []);

  const handlePressA = useCallback(() => {
    const sim = simRef.current;
    if (sim.phase === 'briefing') {
      startMission();
      return;
    }
    if (sim.phase === 'playing' && !pausedRef.current) {
      pendingPressARef.current = true;
    }
  }, [startMission]);

  const handlePressB = useCallback(() => {
    if (simRef.current.phase === 'playing' && !pausedRef.current) {
      pendingPressBRef.current = true;
    }
  }, []);

  // Enter starts briefing cleanly on desktop keyboard
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && simRef.current.phase === 'briefing') {
        e.preventDefault();
        startMission();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [startMission]);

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
      handleCanvasPointer(e.clientX, e.clientY, true);
    },
    [handleCanvasPointer],
  );

  const onCanvasPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      if (!pointerAimingRef.current) return;
      handleCanvasPointer(e.clientX, e.clientY, false);
    },
    [handleCanvasPointer],
  );

  const onCanvasPointerUp = useCallback(() => {
    pointerAimingRef.current = false;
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

      if (sim.phase === 'briefing' && gpJustA) {
        startMission();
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
  }, [dispatchSimEvents, startMission, syncHudNow]);

  const activeMeta = getMissionMeta(missionId);
  const activeLevelInfo = getLevelDescription(missionId, hud.level);
  const pillStyle = pillColors(hud.pillTone);
  const simSnapshot = simRef.current;

  let inlinePrompt: string | null = null;
  if (hud.phase === 'playing' && !paused) {
    if (missionId === 'docking' && simSnapshot.m1LockProgress >= 0.72) {
      inlinePrompt = 'COLLARE ALLINEATO — PREMI A: DOCK!';
    } else if (missionId === 'miller') {
      if (simSnapshot.m2GraceTimer > 0) {
        inlinePrompt = `ONDA ${activeLevelInfo.levelLabel} · TIENI A: BURN!`;
      } else if (simSnapshot.m2Fuel <= 50 && !simSnapshot.m2Staged) {
        inlinePrompt = 'FUEL < 50% — PREMI B: STAGE!';
      }
    } else if (missionId === 'slingshot' && simSnapshot.m4SubState === 'aiming') {
      inlinePrompt = 'TRASCINA O USA PAD · PREMI A: LAUNCH';
    }
  }

  const hudTop = (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        width: '100%',
      }}
    >
      {/* 4-Mission Selector Pills */}
      <div
        role="tablist"
        aria-label="Seleziona missione Gargantua"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(0, 1fr)) auto',
          gap: 5,
          alignItems: 'center',
        }}
      >
        {MISSIONS.map((m) => {
          const active = m.id === missionId;
          return (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => selectMission(m.id)}
              style={{
                minHeight: 34,
                padding: '4px 5px',
                borderRadius: 999,
                border: active
                  ? '1px solid rgba(0, 230, 255, 0.76)'
                  : '1px solid rgba(212, 175, 55, 0.28)',
                background: active
                  ? 'linear-gradient(135deg, rgba(0, 230, 255, 0.2), rgba(212, 175, 55, 0.14))'
                  : 'rgba(23, 36, 52, 0.88)',
                color: active ? '#ECFEFF' : '#94A3B8',
                fontSize: '0.67rem',
                fontWeight: 700,
                fontFamily: 'var(--font-mono)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                backdropFilter: 'blur(8px)',
                cursor: 'pointer',
              }}
            >
              {m.shortLabel}
            </button>
          );
        })}

        <button
          type="button"
          aria-label="Riavvia briefing missione"
          onClick={() => resetMission(missionId, hud.level, 'briefing')}
          style={{
            minHeight: 34,
            minWidth: 34,
            padding: '0 8px',
            borderRadius: 999,
            border: '1px solid rgba(212, 175, 55, 0.42)',
            background: 'rgba(23, 36, 52, 0.88)',
            color: '#F6E29C',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <RotateCcw size={13} />
        </button>
      </div>

      {/* Compact Glassmorphic Telemetry Strip */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          padding: '6px 9px',
          borderRadius: 12,
          background: 'rgba(11, 18, 32, 0.86)',
          border: '1px solid rgba(212, 175, 55, 0.28)',
          backdropFilter: 'blur(10px)',
          WebkitBackdropFilter: 'blur(10px)',
          minWidth: 0,
        }}
      >
        <span
          className="mono"
          style={{
            flexShrink: 0,
            padding: '2px 7px',
            borderRadius: 999,
            border: '1px solid rgba(212, 175, 55, 0.6)',
            background: 'rgba(212, 175, 55, 0.14)',
            color: '#F6E29C',
            fontSize: '0.62rem',
            fontWeight: 800,
            letterSpacing: '0.03em',
            whiteSpace: 'nowrap',
          }}
        >
          {hud.levelBadge}
        </span>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            minWidth: 0,
            flex: 1,
            overflow: 'hidden',
          }}
        >
          {hud.metrics.map((metric) => (
            <div
              key={metric.label}
              style={{
                display: 'flex',
                alignItems: 'baseline',
                gap: 3,
                minWidth: 0,
                whiteSpace: 'nowrap',
              }}
            >
              <span
                style={{
                  fontSize: '0.57rem',
                  color: '#94A3B8',
                  fontFamily: 'var(--font-mono)',
                  letterSpacing: '0.015em',
                }}
              >
                {metric.label}
              </span>
              <span
                className="mono"
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  color: metricTextColor(metric.tone),
                }}
              >
                {metric.value}
              </span>
            </div>
          ))}
        </div>

        <span
          className="mono"
          style={{
            flexShrink: 0,
            padding: '3px 7px',
            borderRadius: 999,
            border: `1px solid ${pillStyle.border}`,
            background: pillStyle.bg,
            color: pillStyle.text,
            boxShadow: pillStyle.glow,
            fontSize: '0.61rem',
            fontWeight: 800,
            letterSpacing: '0.02em',
            whiteSpace: 'nowrap',
          }}
        >
          {hud.pillText}
        </span>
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
      subtitle={activeLevelInfo.levelLabel}
      tutorialHint={activeMeta.line1}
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
          width: '100%',
          height: '100%',
          minHeight: 'clamp(300px, 46dvh, 410px)',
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
            display: 'block',
            width: '100%',
            height: '100%',
            touchAction: 'none',
          }}
        />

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
              top: 12,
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
        {inlinePrompt && !toast && (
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

        {/* Pre-Start Briefing Overlay */}
        {hud.phase === 'briefing' && !webglError && (
          <div style={OVERLAY_BACKDROP_STYLE}>
            <div style={MODAL_CARD_STYLE}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <strong style={{ fontSize: '0.88rem', color: '#E2E8F0', lineHeight: 1.2 }}>
                  {activeMeta.title}
                </strong>
                <span className="badge badge-gold" style={{ fontSize: '0.62rem', padding: '2px 7px' }}>
                  <Sparkles size={11} />
                  <span>{`${hud.levelBadge} · ${activeLevelInfo.levelLabel}`}</span>
                </span>
              </div>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                  fontSize: '0.75rem',
                  lineHeight: 1.36,
                  color: '#E2E8F0',
                }}
              >
                <div>• {activeMeta.line1}</div>
                <div>• {activeMeta.line2}</div>
              </div>

              <div
                style={{
                  padding: '7px 9px',
                  borderRadius: 9,
                  background: 'rgba(212, 175, 55, 0.1)',
                  border: '1px solid rgba(212, 175, 55, 0.34)',
                  fontSize: '0.72rem',
                  lineHeight: 1.35,
                  color: '#F6E29C',
                  fontStyle: 'italic',
                }}
              >
                {activeLevelInfo.joke}
              </div>

              <button
                type="button"
                className="btn btn-primary"
                style={{ width: '100%', minHeight: 44, fontSize: '0.86rem' }}
                onClick={startMission}
              >
                <Play size={15} fill="currentColor" />
                <span>AVVIA MISSIONE ({hud.levelBadge})</span>
              </button>
            </div>
          </div>
        )}

        {/* Victory / Defeat Debrief Overlay */}
        {(hud.phase === 'won' || hud.phase === 'lost') && (
          <div style={OVERLAY_BACKDROP_STYLE}>
            <div
              style={{
                ...MODAL_CARD_STYLE,
                border:
                  hud.phase === 'won'
                    ? '1px solid rgba(16, 185, 129, 0.58)'
                    : '1px solid rgba(239, 68, 68, 0.58)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                  {hud.phase === 'won' ? (
                    <CheckCircle2 size={18} color="#10B981" style={{ flexShrink: 0 }} />
                  ) : (
                    <AlertTriangle size={18} color="#EF4444" style={{ flexShrink: 0 }} />
                  )}
                  <strong
                    style={{
                      fontSize: '0.86rem',
                      color: hud.phase === 'won' ? '#A7F3D0' : '#FECACA',
                      lineHeight: 1.2,
                    }}
                  >
                    {hud.outcomeTitle}
                  </strong>
                </div>
                <span
                  className="mono"
                  style={{
                    flexShrink: 0,
                    padding: '2px 6px',
                    borderRadius: 999,
                    border: '1px solid rgba(212, 175, 55, 0.5)',
                    background: 'rgba(212, 175, 55, 0.14)',
                    color: '#F6E29C',
                    fontSize: '0.62rem',
                    fontWeight: 700,
                  }}
                >
                  {hud.levelBadge}
                </span>
              </div>

              <p
                style={{
                  margin: 0,
                  fontSize: '0.76rem',
                  lineHeight: 1.42,
                  color: '#E2E8F0',
                }}
              >
                {hud.outcomeBody}
              </p>

              {hud.phase === 'won' && hud.level < 3 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ width: '100%', minHeight: 44, padding: '8px 12px', fontSize: '0.84rem' }}
                    onClick={advanceLevel}
                  >
                    <span>Livello Successivo (LV {hud.level + 1}/3)</span>
                    <ChevronRight size={15} />
                  </button>
                  <div style={{ display: 'flex', gap: 7 }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ flex: 1, minHeight: 44, padding: '8px 10px', fontSize: '0.78rem' }}
                      onClick={() => resetMission(missionId, hud.level, 'playing')}
                    >
                      <RotateCcw size={13} />
                      <span>Riprova</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      style={{ flex: 1, minHeight: 44, padding: '8px 10px', fontSize: '0.78rem' }}
                      onClick={advanceMission}
                    >
                      <span>Cambia Missione</span>
                      <ChevronRight size={13} />
                    </button>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ flex: 1, minHeight: 44, padding: '8px 10px', fontSize: '0.82rem' }}
                    onClick={() => resetMission(missionId, hud.level, 'playing')}
                  >
                    <RotateCcw size={14} />
                    <span>Riprova</span>
                  </button>

                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ flex: 1, minHeight: 44, padding: '8px 10px', fontSize: '0.8rem' }}
                    onClick={advanceMission}
                  >
                    <span>Prossima Missione</span>
                    <ChevronRight size={14} />
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </ArcadeStage>
  );
}

export default GargantuaLabGame;
