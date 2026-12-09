import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronRight,
  Shield,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  Waves,
  Zap,
} from 'lucide-react';
import { ArcadeStage } from '../../components/ArcadeStage';
import { VirtualJoypad, type JoypadState } from '../../components/VirtualJoypad';
import { pollPrimaryGamepad } from '../../hooks/useGamepad';
import { ChiptuneSynth } from '../../utils/chiptune';
import { isGlobalAudioMuted, subscribeGlobalAudioMuted } from '../../utils/audioSettings';

type StreamItemKind = 'sync' | 'turbo' | 'magnet' | 'shield' | 'spike';

interface StreamItem {
  id: number;
  kind: StreamItemKind;
  fifoX: number; // 0..100
  depth: number; // 0 (vanishing point) .. 1.15 (past camera)
  speed: number;
  phase: number;
  resolved: boolean;
}

interface SplashParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

interface SpeedStreak {
  angle: number;
  depth: number;
  speed: number;
}

interface SampleRateLevel {
  level: number;
  name: string;
  rateLabel: string;
  targetSyncs: number;
  basePpm: number;
  thermalAmp: number;
  thermalFreq: number;
  flowSpeed: number;
}

const LEVELS: readonly SampleRateLevel[] = [
  {
    level: 1,
    name: '44.1 kHz',
    rateLabel: '44.1 kHz · +45 ppm',
    targetSyncs: 5,
    basePpm: 45,
    thermalAmp: 0,
    thermalFreq: 0,
    flowSpeed: 0.36,
  },
  {
    level: 2,
    name: '48 kHz',
    rateLabel: '48 kHz · -58 ppm',
    targetSyncs: 6,
    basePpm: -58,
    thermalAmp: 8,
    thermalFreq: 0.45,
    flowSpeed: 0.41,
  },
  {
    level: 3,
    name: '96 kHz',
    rateLabel: '96 kHz · Drift Osc.',
    targetSyncs: 7,
    basePpm: 36,
    thermalAmp: 34,
    thermalFreq: 0.6,
    flowSpeed: 0.47,
  },
  {
    level: 4,
    name: '192 kHz Thermal Drift',
    rateLabel: '192 kHz · Thermal Drift',
    targetSyncs: 8,
    basePpm: -48,
    thermalAmp: 46,
    thermalFreq: 0.8,
    flowSpeed: 0.54,
  },
];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function projectTunnelPoint(
  fifoPct: number,
  depth: number,
  width: number,
  height: number,
  vpX: number,
  vpY: number,
): { x: number; y: number; scale: number; halfW: number } {
  const craftY = height * 0.78;
  const p = 0.06 + 0.94 * Math.pow(Math.max(0, depth), 1.85);
  const y = vpY + p * (craftY - vpY);
  const halfW = width * 0.055 + p * (width * 0.41);
  const laneNorm = (clamp(fifoPct, 0, 100) - 50) / 50;
  const x = vpX + laneNorm * halfW;
  const scale = 0.22 + p * 0.96;
  return { x, y, scale, halfW };
}

function drawHexDataCrystal(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  isTurbo: boolean,
  phase: number,
): void {
  ctx.save();
  ctx.translate(x, y);

  const aura = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 2.0);
  aura.addColorStop(0, isTurbo ? 'rgba(212, 175, 55, 0.5)' : 'rgba(0, 230, 255, 0.5)');
  aura.addColorStop(0.55, isTurbo ? 'rgba(212, 175, 55, 0.16)' : 'rgba(0, 230, 255, 0.16)');
  aura.addColorStop(1, 'rgba(11, 18, 32, 0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, 0, r * 2.0, 0, Math.PI * 2);
  ctx.fill();

  const pts: Array<{ x: number; y: number }> = [];
  const innerPts: Array<{ x: number; y: number }> = [];
  const rot = Math.sin(phase * 0.5) * 0.22;
  for (let i = 0; i < 6; i += 1) {
    const a = rot + (i * Math.PI) / 3 - Math.PI / 2;
    const rx = r * (i % 3 === 0 ? 1.05 : 0.92);
    const ry = r * (i % 3 === 0 ? 1.15 : 0.98);
    pts.push({ x: Math.cos(a) * rx, y: Math.sin(a) * ry });
    innerPts.push({ x: Math.cos(a) * rx * 0.52, y: Math.sin(a) * ry * 0.52 });
  }

  const faceColors = isTurbo
    ? ['#FFF2B8', '#F6E29C', '#D4AF37', '#8F6F1A', '#A16207', '#EAB308']
    : ['#E2E8F0', '#7DD3FC', '#00E6FF', '#0284C7', '#172434', '#D4AF37'];

  for (let i = 0; i < 6; i += 1) {
    const next = (i + 1) % 6;
    ctx.beginPath();
    ctx.moveTo(pts[i].x, pts[i].y);
    ctx.lineTo(pts[next].x, pts[next].y);
    ctx.lineTo(innerPts[next].x, innerPts[next].y);
    ctx.lineTo(innerPts[i].x, innerPts[i].y);
    ctx.closePath();
    ctx.fillStyle = faceColors[i];
    ctx.fill();
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }

  ctx.beginPath();
  innerPts.forEach((p, idx) => {
    if (idx === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  ctx.closePath();
  const tableGrad = ctx.createLinearGradient(-r * 0.5, -r * 0.5, r * 0.5, r * 0.5);
  tableGrad.addColorStop(0, '#FFFFFF');
  tableGrad.addColorStop(0.5, isTurbo ? '#D4AF37' : '#00E6FF');
  tableGrad.addColorStop(1, '#172434');
  ctx.fillStyle = tableGrad;
  ctx.fill();

  ctx.beginPath();
  pts.forEach((p, idx) => {
    if (idx === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  ctx.closePath();
  ctx.strokeStyle = isTurbo ? '#FFF2B8' : '#A5F3FC';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Crisp specular glint star on upper crystal crown
  const glintPulse = 0.65 + 0.35 * Math.sin(phase * 1.9);
  const gx = -r * 0.24;
  const gy = -r * 0.42;
  const gLen = r * 0.42 * glintPulse;
  ctx.strokeStyle = isTurbo ? 'rgba(255, 251, 235, 0.95)' : 'rgba(240, 253, 255, 0.95)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(gx - gLen, gy);
  ctx.lineTo(gx + gLen, gy);
  ctx.moveTo(gx, gy - gLen);
  ctx.lineTo(gx, gy + gLen);
  ctx.stroke();

  ctx.restore();
}

function drawCrystalFacet(
  ctx: CanvasRenderingContext2D,
  r: number,
  topColor: string,
  midColor: string,
  edgeColor: string,
): void {
  ctx.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const a = (i * Math.PI) / 3 - Math.PI / 2;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();

  const grad = ctx.createLinearGradient(-r, -r, r, r);
  grad.addColorStop(0, topColor);
  grad.addColorStop(0.55, midColor);
  grad.addColorStop(1, '#0B1220');
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = edgeColor;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.lineTo(r * 0.86, -r * 0.5);
  ctx.lineTo(0, 0);
  ctx.lineTo(-r * 0.86, -r * 0.5);
  ctx.closePath();
  ctx.fill();

  // Specular chrome edge highlight
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-r * 0.78, -r * 0.45);
  ctx.lineTo(0, -r * 0.94);
  ctx.lineTo(r * 0.78, -r * 0.45);
  ctx.stroke();
}

export function AsrcSurferGame() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef<{ width: number; height: number }>({ width: 540, height: 300 });
  const synthRef = useRef<ChiptuneSynth | null>(null);

  const joypadRef = useRef<JoypadState>({
    up: false,
    down: false,
    left: false,
    right: false,
    x: 0,
    y: 0,
    actionA: false,
    actionB: false,
  });

  const dragSteerRef = useRef<{ pointerId: number | null; x: number }>({
    pointerId: null,
    x: 0,
  });
  const prevGamepadBtnRef = useRef<{ a: boolean; b: boolean; pause: boolean }>({
    a: false,
    b: false,
    pause: false,
  });

  const [paused, setPaused] = useState<boolean>(false);
  const [localAudioOn, setLocalAudioOn] = useState<boolean>(true);
  const [globalMuted, setGlobalMuted] = useState<boolean>(() => isGlobalAudioMuted());
  const audioActive = localAudioOn && !globalMuted;

  const initialStreaks: SpeedStreak[] = Array.from({ length: 28 }, (_, i) => ({
    angle: (i / 28) * Math.PI * 2 + Math.random() * 0.2,
    depth: Math.random(),
    speed: 0.7 + Math.random() * 0.9,
  }));

  const simRef = useRef({
    score: 0,
    levelIdx: 0,
    levelSyncs: 0,
    totalTime: 0,
    tunnelScroll: 0,
    fifoPct: 50,
    trimPpm: 0,
    estimPpm: 0,
    trueDriftPpm: LEVELS[0].basePpm,
    estimPulse: 0,
    lockTimer: 0,
    turboTimer: 0,
    magnetTimer: 0,
    shields: 0,
    hitFlash: 0,
    edgeCooldown: 0,
    bankRoll: 0,
    paused: false,
    pausedForLevelModal: false,
    feedbackMsg: 'Raccogli cristalli SYNC, Power-up e schiva i Jitter Spike!',
    feedbackTone: 'cyan' as 'cyan' | 'green' | 'amber' | 'danger',
    nextItemId: 1,
    spawnTimer: 0.65,
    items: [] as StreamItem[],
    particles: [] as SplashParticle[],
    streaks: initialStreaks,
  });

  simRef.current.paused = paused;

  const [hud, setHud] = useState({
    score: 0,
    levelIdx: 0,
    levelSyncs: 0,
    fifoPct: 50,
    trimPpm: 0,
    estimPpm: 0,
    errPpm: LEVELS[0].basePpm,
    locked: false,
    lockTimer: 0,
    turboTimer: 0,
    magnetTimer: 0,
    shields: 0,
    feedbackMsg: 'Raccogli cristalli SYNC, Power-up e schiva i Jitter Spike!',
    feedbackTone: 'cyan' as 'cyan' | 'green' | 'amber' | 'danger',
  });

  const [levelModal, setLevelModal] = useState<{
    completedLevel: number;
    isVictory: boolean;
  } | null>(null);

  useEffect(() => {
    const synth = new ChiptuneSynth();
    synthRef.current = synth;
    synth.startMusic('dsp-chill');
    const unsub = subscribeGlobalAudioMuted((muted) => {
      setGlobalMuted(muted);
    });
    return () => {
      unsub();
      synth.dispose();
      synthRef.current = null;
    };
  }, []);

  useEffect(() => {
    synthRef.current?.setLocalMuted(!localAudioOn || paused);
  }, [localAudioOn, paused]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const width = Math.max(280, Math.floor(rect.width));
      const height = Math.max(220, Math.floor(rect.height));
      sizeRef.current = { width, height };
    };
    updateSize();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateSize);
      return () => window.removeEventListener('resize', updateSize);
    }
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const spawnBurst = useCallback((x: number, y: number, color: string, count = 14) => {
    const s = simRef.current;
    for (let i = 0; i < count; i += 1) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.3;
      const spd = 65 + Math.random() * 110;
      s.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0,
        maxLife: 0.5,
        color,
        size: 2.2 + Math.random() * 2.0,
      });
    }
  }, []);

  const setupLevel = useCallback((lvlIdx: number, resetScore: boolean) => {
    const s = simRef.current;
    const lvl = LEVELS[lvlIdx];
    if (resetScore) {
      s.score = 0;
      s.shields = 0;
      s.turboTimer = 0;
      s.magnetTimer = 0;
    }
    s.levelIdx = lvlIdx;
    s.levelSyncs = 0;
    s.fifoPct = 50;
    s.trimPpm = 0;
    s.estimPpm = 0;
    s.trueDriftPpm = lvl.basePpm;
    s.estimPulse = 0;
    s.lockTimer = 0;
    s.hitFlash = 0;
    s.edgeCooldown = 0;
    s.bankRoll = 0;
    s.spawnTimer = 0.55;
    s.items = [];
    s.particles = [];
    s.pausedForLevelModal = false;
    s.feedbackMsg = `LV ${lvl.level}/4 ${lvl.name} · Raccogli ${lvl.targetSyncs} cristalli SYNC!`;
    s.feedbackTone = 'cyan';
    setLevelModal(null);
  }, []);

  const handleReset = useCallback(() => {
    setPaused(false);
    setupLevel(0, true);
    synthRef.current?.playBlip(false);
  }, [setupLevel]);

  const handleNextLevel = useCallback(() => {
    if (!levelModal) return;
    if (levelModal.isVictory) {
      setupLevel(0, true);
    } else {
      setupLevel(levelModal.completedLevel, false);
    }
    synthRef.current?.playBlip(true);
  }, [levelModal, setupLevel]);

  const handlePressEstim = useCallback(() => {
    const s = simRef.current;
    if (s.pausedForLevelModal || s.paused) return;
    s.estimPpm += (s.trueDriftPpm - s.estimPpm) * 0.8;
    s.trimPpm += (s.trueDriftPpm - s.trimPpm) * 0.36;
    s.estimPulse = 1.0;
    s.feedbackMsg = `Stimatore: ~${s.estimPpm >= 0 ? '+' : ''}${s.estimPpm.toFixed(1)} ppm`;
    s.feedbackTone = 'cyan';
    synthRef.current?.playBlip(true);
  }, []);

  const handlePressLock = useCallback(() => {
    const s = simRef.current;
    if (s.pausedForLevelModal || s.paused) return;
    const err = Math.abs(s.trueDriftPpm - s.trimPpm);
    if (err < 4.5) {
      s.lockTimer = 6.0;
      s.score += 200;
      s.feedbackMsg = 'ASRC LOCKED! +200 pt · Trim agganciato!';
      s.feedbackTone = 'green';
      const { width, height } = sizeRef.current;
      const vpX = width * 0.5 - s.bankRoll * 26;
      const vpY = height * 0.25;
      const pt = projectTunnelPoint(s.fifoPct, 1.0, width, height, vpX, vpY);
      spawnBurst(pt.x, pt.y, '#10B981', 20);
      synthRef.current?.playPowerup();
    } else {
      s.feedbackMsg = `Errore ${err.toFixed(1)} ppm (serve < 4.5 ppm per LOCK)`;
      s.feedbackTone = 'amber';
      synthRef.current?.playBlip(false);
    }
  }, [spawnBurst]);

  const handleJoypadChange = useCallback((state: JoypadState) => {
    joypadRef.current = state;
  }, []);

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let hudAccum = 0;

    const step = (now: number) => {
      const dt = Math.min(0.035, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const s = simRef.current;
      const gp = pollPrimaryGamepad();

      if (gp.pausePressed && !prevGamepadBtnRef.current.pause) {
        setPaused((p) => !p);
      }
      prevGamepadBtnRef.current.pause = gp.pausePressed;

      if (!s.paused) {
        if (gp.actionA && !prevGamepadBtnRef.current.a) {
          handlePressEstim();
        }
        if (gp.actionB && !prevGamepadBtnRef.current.b) {
          handlePressLock();
        }
      }
      prevGamepadBtnRef.current.a = gp.actionA;
      prevGamepadBtnRef.current.b = gp.actionB;

      const joy = joypadRef.current;
      const steerInput =
        dragSteerRef.current.pointerId !== null
          ? dragSteerRef.current.x
          : Math.abs(joy.x) > 0.05
            ? joy.x
            : gp.x;

      const lvl = LEVELS[s.levelIdx];
      const { width, height } = sizeRef.current;

      if (!s.paused) {
        s.totalTime += dt;
        if (s.estimPulse > 0) s.estimPulse = Math.max(0, s.estimPulse - dt * 1.5);
        if (s.hitFlash > 0) s.hitFlash = Math.max(0, s.hitFlash - dt * 2.1);
        if (s.edgeCooldown > 0) s.edgeCooldown = Math.max(0, s.edgeCooldown - dt);

        // Smooth Wipeout banking roll
        const targetBank = clamp(steerInput * 0.45, -0.45, 0.45);
        s.bankRoll += (targetBank - s.bankRoll) * Math.min(1, dt * 10);

        const isTurbo = s.turboTimer > 0;
        const speedMult = isTurbo ? 1.62 : 1;

        if (!s.pausedForLevelModal) {
          if (s.lockTimer > 0) s.lockTimer = Math.max(0, s.lockTimer - dt);
          if (s.turboTimer > 0) s.turboTimer = Math.max(0, s.turboTimer - dt);
          if (s.magnetTimer > 0) s.magnetTimer = Math.max(0, s.magnetTimer - dt);

          s.tunnelScroll = (s.tunnelScroll + dt * (isTurbo ? 2.85 : 1.45)) % 1;

          s.trueDriftPpm =
            lvl.basePpm +
            (lvl.thermalAmp > 0 ? lvl.thermalAmp * Math.sin(s.totalTime * lvl.thermalFreq) : 0);

          if (Math.abs(steerInput) > 0.05) {
            s.trimPpm = clamp(s.trimPpm + steerInput * 88 * dt, -120, 120);
          }

          if (s.lockTimer > 0) {
            s.trimPpm += (s.trueDriftPpm - s.trimPpm) * Math.min(1, dt * 4.5);
            s.fifoPct += (50 - s.fifoPct) * Math.min(1, dt * 2.2);
          }

          const errPpm = s.trueDriftPpm - s.trimPpm;
          s.fifoPct += errPpm * 0.135 * dt + steerInput * 34 * dt;

          if ((s.fifoPct <= 6 || s.fifoPct >= 94) && s.edgeCooldown <= 0) {
            s.edgeCooldown = 1.1;
            if (s.shields > 0) {
              s.shields -= 1;
              s.fifoPct = 50;
              s.feedbackMsg = '🛡️ BUFFER SHIELD ha assorbito un Underrun/Overrun!';
              s.feedbackTone = 'cyan';
              const vpX = width * 0.5 - s.bankRoll * 26;
              const vpY = height * 0.25;
              const pt = projectTunnelPoint(s.fifoPct, 1.0, width, height, vpX, vpY);
              spawnBurst(pt.x, pt.y, '#00E6FF', 16);
              synthRef.current?.playPowerup();
            } else {
              s.hitFlash = 0.85;
              s.fifoPct = clamp(s.fifoPct, 12, 88);
              s.score = Math.max(0, s.score - 50);
              s.feedbackMsg =
                s.fifoPct <= 14
                  ? 'UNDERRUN! -50 pt · Centra il FIFO'
                  : 'OVERRUN! -50 pt · Centra il FIFO';
              s.feedbackTone = 'danger';
              synthRef.current?.playHit();
            }
          } else {
            s.fifoPct = clamp(s.fifoPct, 6, 94);
          }

          // Spawn 3D items at tunnel vanishing point
          s.spawnTimer -= dt * speedMult;
          if (s.spawnTimer <= 0) {
            s.spawnTimer = 0.72 + Math.random() * 0.44;
            const r = Math.random();
            let kind: StreamItemKind = 'sync';
            if (r < 0.54) kind = 'sync';
            else if (r < 0.74) kind = 'spike';
            else if (r < 0.84) kind = 'turbo';
            else if (r < 0.93) kind = 'magnet';
            else kind = 'shield';

            s.items.push({
              id: s.nextItemId,
              kind,
              fifoX: 16 + Math.random() * 68,
              depth: 0.03,
              speed: lvl.flowSpeed * (kind === 'spike' ? 1.12 : 1.0),
              phase: Math.random() * Math.PI * 2,
              resolved: false,
            });
            s.nextItemId += 1;
          }

          const vpX = width * 0.5 - s.bankRoll * 26;
          const vpY = height * 0.25;
          const inGreenZone = s.fifoPct >= 35 && s.fifoPct <= 65;

          for (const item of s.items) {
            item.depth += item.speed * speedMult * dt;
            item.phase += dt * 3.8;

            if (s.magnetTimer > 0 && item.kind === 'sync' && item.depth > 0.22 && item.depth < 1.04) {
              const diffFifo = s.fifoPct - item.fifoX;
              item.fifoX += diffFifo * Math.min(1, dt * 5.2);
            }

            if (!item.resolved && item.depth >= 0.88 && item.depth <= 1.08) {
              if (Math.abs(item.fifoX - s.fifoPct) < 10.5) {
                item.resolved = true;
                const pt = projectTunnelPoint(item.fifoX, item.depth, width, height, vpX, vpY);

                if (item.kind === 'sync') {
                  const mult = (isTurbo ? 2 : 1) * (s.lockTimer > 0 ? 2 : 1);
                  const pts = (inGreenZone ? 100 : 60) * mult;
                  s.score += pts;
                  s.levelSyncs += 1;
                  s.feedbackMsg = `SYNC +${pts} pt${mult > 1 ? ` (${mult}×!)` : ''}`;
                  s.feedbackTone = 'green';
                  spawnBurst(pt.x, pt.y, isTurbo ? '#F6E29C' : '#00E6FF', 12);
                  synthRef.current?.playPoint();

                  if (s.levelSyncs >= lvl.targetSyncs) {
                    s.pausedForLevelModal = true;
                    s.score += 180 + lvl.level * 70;
                    synthRef.current?.playLevelUp();
                    setLevelModal({
                      completedLevel: lvl.level,
                      isVictory: lvl.level >= LEVELS.length,
                    });
                  }
                } else if (item.kind === 'turbo') {
                  s.turboTimer = 6.0;
                  s.score += 120;
                  s.feedbackMsg = '⚡ TURBO CLOCK! Punti 2× e ipervelocità 6s!';
                  s.feedbackTone = 'amber';
                  spawnBurst(pt.x, pt.y, '#F6E29C', 18);
                  synthRef.current?.playPowerup();
                } else if (item.kind === 'magnet') {
                  s.magnetTimer = 6.0;
                  s.score += 100;
                  s.feedbackMsg = '🧲 PHASE MAGNET! I cristalli Sync puntano su di te!';
                  s.feedbackTone = 'cyan';
                  spawnBurst(pt.x, pt.y, '#C084FC', 18);
                  synthRef.current?.playPowerup();
                } else if (item.kind === 'shield') {
                  s.shields = Math.min(2, s.shields + 1);
                  s.score += 100;
                  s.feedbackMsg = '🛡️ BUFFER SHIELD pronto! Assorbe 1 colpo o underrun.';
                  s.feedbackTone = 'green';
                  spawnBurst(pt.x, pt.y, '#34D399', 16);
                  synthRef.current?.playPowerup();
                } else if (item.kind === 'spike') {
                  if (s.shields > 0) {
                    s.shields -= 1;
                    s.feedbackMsg = '🛡️ BUFFER SHIELD ha bloccato il Jitter Spike!';
                    s.feedbackTone = 'cyan';
                    spawnBurst(pt.x, pt.y, '#00E6FF', 16);
                    synthRef.current?.playPowerup();
                  } else {
                    s.hitFlash = 1.0;
                    s.score = Math.max(0, s.score - 80);
                    s.turboTimer = 0;
                    s.feedbackMsg = '🔥 JITTER SPIKE! -80 pt!';
                    s.feedbackTone = 'danger';
                    spawnBurst(pt.x, pt.y, '#EF4444', 20);
                    synthRef.current?.playHit();
                  }
                }
              }
            }
          }
          s.items = s.items.filter((it) => !it.resolved && it.depth < 1.16);
        }

        // Speed streaks
        for (const st of s.streaks) {
          st.depth += st.speed * speedMult * dt;
          if (st.depth > 1) {
            st.depth = 0.04;
            st.angle = Math.random() * Math.PI * 2;
          }
        }

        // Particles
        for (const p of s.particles) {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.life += dt;
        }
        s.particles = s.particles.filter((p) => p.life < p.maxLife);
      }

      // Render Wipeout 2.5D Digital Tunnel Canvas
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetW = Math.round(width * dpr);
        const targetH = Math.round(height * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
          canvas.style.width = `${width}px`;
          canvas.style.height = `${height}px`;
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);

          const isTurbo = s.turboTimer > 0;
          const inGreenZone = s.fifoPct >= 35 && s.fifoPct <= 65;
          const errPpm = s.trueDriftPpm - s.trimPpm;
          const vpX = width * 0.5 - s.bankRoll * 26;
          const vpY = height * 0.25;

          // Deep hyperspace tunnel backdrop
          const bgGrad = ctx.createRadialGradient(vpX, vpY, 8, vpX, vpY, width * 0.78);
          bgGrad.addColorStop(0, isTurbo ? '#2A1F0A' : '#092B3D');
          bgGrad.addColorStop(0.32, '#0A1628');
          bgGrad.addColorStop(1, '#03060E');
          ctx.fillStyle = bgGrad;
          ctx.fillRect(0, 0, width, height);

          if (s.hitFlash > 0) {
            ctx.fillStyle = `rgba(239, 68, 68, ${s.hitFlash * 0.26})`;
            ctx.fillRect(0, 0, width, height);
          }

          // Starfield / Speed Streaks emerging from vanishing point
          ctx.save();
          for (const st of s.streaks) {
            const p0 = 0.04 + 0.96 * Math.pow(st.depth, 1.8);
            const p1 = 0.04 + 0.96 * Math.pow(Math.min(1, st.depth + 0.08), 1.8);
            const rx = width * 0.55;
            const ry = height * 0.55;
            ctx.strokeStyle = isTurbo
              ? `rgba(246, 226, 156, ${p0 * 0.55})`
              : `rgba(0, 230, 255, ${p0 * 0.45})`;
            ctx.lineWidth = 0.8 + p0 * 1.4;
            ctx.beginPath();
            ctx.moveTo(vpX + Math.cos(st.angle) * rx * p0, vpY + Math.sin(st.angle) * ry * p0);
            ctx.lineTo(vpX + Math.cos(st.angle) * rx * p1, vpY + Math.sin(st.angle) * ry * p1);
            ctx.stroke();
          }
          ctx.restore();

          // Perspective 3D Metallic Tunnel Octagonal Rings & Sharp Chrome-Cyan/Gold Chevrons
          const ringCount = 13;
          for (let i = 0; i < ringCount; i += 1) {
            const ringDepth = (i / ringCount + s.tunnelScroll * (1 / ringCount)) % 1;
            const d = clamp(ringDepth, 0.02, 1.0);
            const p = 0.06 + 0.94 * Math.pow(d, 1.85);
            const rx = width * 0.06 + p * width * 0.48;
            const ry = height * 0.05 + p * height * 0.55;
            const cy = vpY + p * (height * 0.55 - vpY);
            const alpha = 0.14 + p * 0.62;

            ctx.save();
            ctx.strokeStyle = isTurbo
              ? `rgba(212, 175, 55, ${alpha})`
              : `rgba(0, 230, 255, ${alpha})`;
            ctx.lineWidth = 1.0 + p * 1.9;
            ctx.beginPath();
            for (let v = 0; v < 8; v += 1) {
              const ang = (v / 8) * Math.PI * 2 + Math.PI / 8 + s.bankRoll * 0.18;
              const px = vpX + Math.cos(ang) * rx;
              const py = cy + Math.sin(ang) * ry;
              if (v === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.stroke();

            // Crisp metallic chrome inner highlight on near rings
            if (p > 0.24) {
              ctx.strokeStyle = isTurbo
                ? `rgba(255, 242, 184, ${alpha * 0.48})`
                : `rgba(226, 244, 255, ${alpha * 0.42})`;
              ctx.lineWidth = 0.7 + p * 0.7;
              ctx.stroke();
            }

            // Sharp metallic side chevron brackets along tunnel walls
            if (p > 0.16) {
              const chevSize = 4 + p * 14;
              const wallY = cy + ry * 0.12;
              const leftX = vpX - rx * 0.88;
              const rightX = vpX + rx * 0.88;
              ctx.strokeStyle = isTurbo
                ? `rgba(246, 226, 156, ${alpha * 0.9})`
                : `rgba(203, 213, 225, ${alpha * 0.78})`;
              ctx.lineWidth = 1.1 + p * 1.2;
              ctx.beginPath();
              // Left chevron >
              ctx.moveTo(leftX - chevSize * 0.45, wallY - chevSize * 0.55);
              ctx.lineTo(leftX + chevSize * 0.45, wallY);
              ctx.lineTo(leftX - chevSize * 0.45, wallY + chevSize * 0.55);
              // Right chevron <
              ctx.moveTo(rightX + chevSize * 0.45, wallY - chevSize * 0.55);
              ctx.lineTo(rightX - chevSize * 0.45, wallY);
              ctx.lineTo(rightX + chevSize * 0.45, wallY + chevSize * 0.55);
              ctx.stroke();
            }
            ctx.restore();
          }

          // Tunnel Floor Lane Grid + Green Safe-Zone Track (35%..65%)
          const farSafeL = projectTunnelPoint(35, 0.04, width, height, vpX, vpY);
          const farSafeR = projectTunnelPoint(65, 0.04, width, height, vpX, vpY);
          const nearSafeL = projectTunnelPoint(35, 1.05, width, height, vpX, vpY);
          const nearSafeR = projectTunnelPoint(65, 1.05, width, height, vpX, vpY);

          ctx.save();
          ctx.beginPath();
          ctx.moveTo(farSafeL.x, farSafeL.y);
          ctx.lineTo(farSafeR.x, farSafeR.y);
          ctx.lineTo(nearSafeR.x, nearSafeR.y);
          ctx.lineTo(nearSafeL.x, nearSafeL.y);
          ctx.closePath();
          ctx.fillStyle = 'rgba(16, 185, 129, 0.11)';
          ctx.fill();

          // Longitudinal lane rails along tunnel floor
          for (const lanePct of [0, 18, 35, 50, 65, 82, 100]) {
            const pFar = projectTunnelPoint(lanePct, 0.04, width, height, vpX, vpY);
            const pNear = projectTunnelPoint(lanePct, 1.06, width, height, vpX, vpY);
            const isSafeEdge = lanePct === 35 || lanePct === 65;
            const isOuterEdge = lanePct === 0 || lanePct === 100;
            ctx.strokeStyle = isSafeEdge
              ? 'rgba(52, 211, 153, 0.5)'
              : isOuterEdge
                ? isTurbo
                  ? 'rgba(246, 226, 156, 0.72)'
                  : 'rgba(239, 68, 68, 0.55)'
                : isTurbo
                  ? 'rgba(212, 175, 55, 0.22)'
                  : 'rgba(0, 230, 255, 0.18)';
            ctx.lineWidth = isOuterEdge ? 2 : isSafeEdge ? 1.4 : 0.9;
            ctx.beginPath();
            ctx.moveTo(pFar.x, pFar.y);
            ctx.lineTo(pNear.x, pNear.y);
            ctx.stroke();
          }
          ctx.restore();

          // Vanishing Point Portal Glow
          const portalGlow = ctx.createRadialGradient(vpX, vpY, 2, vpX, vpY, 44);
          portalGlow.addColorStop(0, isTurbo ? 'rgba(255, 242, 184, 0.85)' : 'rgba(0, 230, 255, 0.8)');
          portalGlow.addColorStop(0.5, isTurbo ? 'rgba(212, 175, 55, 0.25)' : 'rgba(0, 230, 255, 0.2)');
          portalGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = portalGlow;
          ctx.beginPath();
          ctx.arc(vpX, vpY, 44, 0, Math.PI * 2);
          ctx.fill();

          // Sort items far-to-near so closer 3D objects draw on top
          const sortedItems = [...s.items].sort((a, b) => a.depth - b.depth);
          for (const item of sortedItems) {
            const pt = projectTunnelPoint(item.fifoX, item.depth, width, height, vpX, vpY);
            const r = 12 * pt.scale;

            // Perspective ground shadow
            ctx.save();
            ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
            ctx.beginPath();
            ctx.ellipse(pt.x, pt.y + r * 0.95, r * 0.95, r * 0.34, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();

            ctx.save();
            if (item.kind === 'sync') {
              drawHexDataCrystal(ctx, pt.x, pt.y - r * 0.3, r * 0.92, isTurbo, item.phase);
            } else if (item.kind === 'turbo') {
              ctx.translate(pt.x, pt.y - r * 0.3);
              ctx.scale(pt.scale, pt.scale);
              ctx.shadowColor = '#D4AF37';
              ctx.shadowBlur = 13;
              drawCrystalFacet(ctx, 13, '#FFF2B8', '#D4AF37', '#F6E29C');
              ctx.shadowBlur = 0;
              ctx.fillStyle = '#0B1220';
              ctx.beginPath();
              ctx.moveTo(1.5, -7.5);
              ctx.lineTo(-4.5, 0.5);
              ctx.lineTo(-0.5, 0.5);
              ctx.lineTo(-2.5, 7.5);
              ctx.lineTo(4.5, -1);
              ctx.lineTo(0.5, -1);
              ctx.closePath();
              ctx.fill();
            } else if (item.kind === 'magnet') {
              ctx.translate(pt.x, pt.y - r * 0.3);
              ctx.scale(pt.scale, pt.scale);
              ctx.shadowColor = '#00E6FF';
              ctx.shadowBlur = 13;
              drawCrystalFacet(ctx, 13, '#E0F2FE', '#00E6FF', '#A5F3FC');
              ctx.shadowBlur = 0;
              ctx.strokeStyle = '#0B1220';
              ctx.lineWidth = 2.8;
              ctx.beginPath();
              ctx.arc(0, 1.5, 4.6, 0, Math.PI, false);
              ctx.stroke();
              ctx.beginPath();
              ctx.moveTo(-4.6, 1.5);
              ctx.lineTo(-4.6, -4.5);
              ctx.moveTo(4.6, 1.5);
              ctx.lineTo(4.6, -4.5);
              ctx.stroke();
            } else if (item.kind === 'shield') {
              ctx.translate(pt.x, pt.y - r * 0.3);
              ctx.scale(pt.scale, pt.scale);
              ctx.shadowColor = '#10B981';
              ctx.shadowBlur = 13;
              drawCrystalFacet(ctx, 13, '#A7F3D0', '#10B981', '#34D399');
              ctx.shadowBlur = 0;
              ctx.fillStyle = '#0B1220';
              ctx.beginPath();
              ctx.moveTo(0, -6.5);
              ctx.lineTo(5.2, -4);
              ctx.lineTo(4.4, 2.2);
              ctx.lineTo(0, 6.8);
              ctx.lineTo(-4.4, 2.2);
              ctx.lineTo(-5.2, -4);
              ctx.closePath();
              ctx.fill();
            } else if (item.kind === 'spike') {
              ctx.translate(pt.x, pt.y - r * 0.3);
              ctx.scale(pt.scale, pt.scale);
              ctx.rotate(item.phase * 0.8);
              const dangerAura = ctx.createRadialGradient(0, 0, 2, 0, 0, 17);
              dangerAura.addColorStop(0, 'rgba(239, 68, 68, 0.52)');
              dangerAura.addColorStop(1, 'rgba(239, 68, 68, 0)');
              ctx.fillStyle = dangerAura;
              ctx.beginPath();
              ctx.arc(0, 0, 17, 0, Math.PI * 2);
              ctx.fill();

              ctx.beginPath();
              for (let k = 0; k < 10; k += 1) {
                const sr = k % 2 === 0 ? 12.5 : 5.8;
                const a = (k / 10) * Math.PI * 2;
                const px = Math.cos(a) * sr;
                const py = Math.sin(a) * sr;
                if (k === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
              }
              ctx.closePath();
              const spikeGrad = ctx.createRadialGradient(-2, -2, 1, 0, 0, 12.5);
              spikeGrad.addColorStop(0, '#FDE68A');
              spikeGrad.addColorStop(0.45, '#EF4444');
              spikeGrad.addColorStop(1, '#4C0519');
              ctx.fillStyle = spikeGrad;
              ctx.strokeStyle = '#FECDD3';
              ctx.lineWidth = 1.3;
              ctx.fill();
              ctx.stroke();
            }
            ctx.restore();
          }

          // Craft Position in 2.5D Tunnel Plane
          const craftPt = projectTunnelPoint(s.fifoPct, 0.98, width, height, vpX, vpY);
          const craftX = craftPt.x;
          const craftY = craftPt.y;

          // Drift Estimator radar pulse
          if (s.estimPulse > 0) {
            ctx.beginPath();
            ctx.ellipse(
              craftX,
              craftY,
              (1 - s.estimPulse) * 78 + 16,
              ((1 - s.estimPulse) * 78 + 16) * 0.45,
              0,
              0,
              Math.PI * 2,
            );
            ctx.strokeStyle = `rgba(0, 230, 255, ${s.estimPulse * 0.8})`;
            ctx.lineWidth = 2.4;
            ctx.stroke();
          }

          // Magnet field aura
          if (s.magnetTimer > 0) {
            const pulseR = 32 + Math.sin(s.totalTime * 10) * 5;
            ctx.save();
            ctx.strokeStyle = 'rgba(192, 132, 252, 0.72)';
            ctx.setLineDash([5, 4]);
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.ellipse(craftX, craftY, pulseR, pulseR * 0.55, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }

          // Particles
          for (const p of s.particles) {
            const alpha = Math.max(0, 1 - p.life / p.maxLife);
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.fillStyle = p.color;
            ctx.shadowColor = p.color;
            ctx.shadowBlur = 9;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          // 2.5D Wipeout Banking Anti-Gravity Craft
          ctx.save();
          ctx.translate(craftX, craftY - 4);

          // Ground hover shadow
          ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
          ctx.beginPath();
          ctx.ellipse(0, 16, 26, 7, 0, 0, Math.PI * 2);
          ctx.fill();

          // Banking roll rotation + horizontal foreshortening
          ctx.rotate(s.bankRoll);
          const rollScaleX = 1 - Math.abs(s.bankRoll) * 0.22;
          ctx.scale(rollScaleX * 1.15, 1.15);

          if (s.shields > 0) {
            ctx.beginPath();
            ctx.arc(0, 0, 28, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
            ctx.strokeStyle = '#10B981';
            ctx.lineWidth = 1.8;
            ctx.fill();
            ctx.stroke();
          }

          // Luminous Gold / Cyan Volumetric Energy Trail & Twin Afterburner Plumes
          const trailLen = (isTurbo ? 44 : 30) + Math.sin(s.totalTime * 28) * 4;
          const wakeGrad = ctx.createLinearGradient(0, 8, 0, 12 + trailLen);
          wakeGrad.addColorStop(0, isTurbo ? 'rgba(255, 242, 184, 0.72)' : 'rgba(0, 230, 255, 0.62)');
          wakeGrad.addColorStop(0.42, isTurbo ? 'rgba(212, 175, 55, 0.34)' : 'rgba(212, 175, 55, 0.24)');
          wakeGrad.addColorStop(1, 'rgba(0, 230, 255, 0)');
          ctx.fillStyle = wakeGrad;
          ctx.beginPath();
          ctx.moveTo(-13, 10);
          ctx.lineTo(13, 10);
          ctx.lineTo(20, 12 + trailLen);
          ctx.lineTo(-20, 12 + trailLen);
          ctx.closePath();
          ctx.fill();

          const thrustLen = (isTurbo ? 26 : 16) + Math.sin(s.totalTime * 36) * 3;
          for (const tx of [-6.5, 6.5]) {
            const plumeGrad = ctx.createLinearGradient(tx, 9, tx, 9 + thrustLen);
            plumeGrad.addColorStop(0, '#FFFFFF');
            plumeGrad.addColorStop(0.32, isTurbo ? '#F6E29C' : '#00E6FF');
            plumeGrad.addColorStop(0.68, isTurbo ? 'rgba(212, 175, 55, 0.55)' : 'rgba(246, 226, 156, 0.38)');
            plumeGrad.addColorStop(1, 'rgba(0, 230, 255, 0)');
            ctx.fillStyle = plumeGrad;
            ctx.beginPath();
            ctx.moveTo(tx - 3.6, 9);
            ctx.lineTo(tx + 3.6, 9);
            ctx.lineTo(tx, 9 + thrustLen);
            ctx.closePath();
            ctx.fill();
          }

          // Swept Wipeout Wings (Gold & Titanium)
          const wingGrad = ctx.createLinearGradient(-24, -4, 24, 12);
          wingGrad.addColorStop(0, '#FFF2B8');
          wingGrad.addColorStop(0.5, '#D4AF37');
          wingGrad.addColorStop(1, '#78350F');
          ctx.shadowColor = isTurbo ? '#D4AF37' : '#00E6FF';
          ctx.shadowBlur = isTurbo ? 18 : 12;
          ctx.fillStyle = wingGrad;
          ctx.strokeStyle = '#F6E29C';
          ctx.lineWidth = 1;

          ctx.beginPath();
          ctx.moveTo(-4, -8);
          ctx.lineTo(-24, 6);
          ctx.lineTo(-21, 12);
          ctx.lineTo(-6, 9);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(4, -8);
          ctx.lineTo(24, 6);
          ctx.lineTo(21, 12);
          ctx.lineTo(6, 9);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.shadowBlur = 0;

          // Tapered Twin-Shaded 3D Fuselage
          const leftFuse = ctx.createLinearGradient(-8, -22, 0, 10);
          leftFuse.addColorStop(0, '#FFFFFF');
          leftFuse.addColorStop(0.5, '#E2E8F0');
          leftFuse.addColorStop(1, '#64748B');
          ctx.fillStyle = leftFuse;
          ctx.beginPath();
          ctx.moveTo(0, -24);
          ctx.lineTo(-6.5, -5);
          ctx.lineTo(-8, 10);
          ctx.lineTo(0, 12);
          ctx.closePath();
          ctx.fill();

          const rightFuse = ctx.createLinearGradient(0, -22, 8, 10);
          rightFuse.addColorStop(0, '#CBD5E1');
          rightFuse.addColorStop(0.55, '#475569');
          rightFuse.addColorStop(1, '#1E293B');
          ctx.fillStyle = rightFuse;
          ctx.beginPath();
          ctx.moveTo(0, -24);
          ctx.lineTo(6.5, -5);
          ctx.lineTo(8, 10);
          ctx.lineTo(0, 12);
          ctx.closePath();
          ctx.fill();

          // Specular Chrome Spine Sheen along fuselage ridge
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(0, -23.5);
          ctx.lineTo(0, 10.5);
          ctx.stroke();

          // Cockpit Canopy with Glass Specular Glint
          const canopyGrad = ctx.createLinearGradient(-3, -12, 3, 5);
          canopyGrad.addColorStop(0, '#67E8F9');
          canopyGrad.addColorStop(0.35, '#0E7490');
          canopyGrad.addColorStop(1, '#041C28');
          ctx.fillStyle = canopyGrad;
          ctx.strokeStyle = s.lockTimer > 0 ? '#10B981' : '#00E6FF';
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.moveTo(0, -13);
          ctx.lineTo(3.6, -3);
          ctx.lineTo(2.4, 5);
          ctx.lineTo(-2.4, 5);
          ctx.lineTo(-3.6, -3);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          // Diagonal glass specular streak on canopy
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          ctx.moveTo(-1.8, -7.5);
          ctx.lineTo(1.2, -3.5);
          ctx.stroke();

          ctx.restore();

          // Integrated Wipeout Cockpit FIFO Buffer Bar along bottom of canvas
          const barW = Math.min(width - 28, 420);
          const barX = (width - barW) * 0.5;
          const barY = height - 26;
          const barH = 16;

          ctx.save();
          ctx.fillStyle = 'rgba(6, 12, 22, 0.88)';
          ctx.fillRect(barX, barY, barW, barH);
          ctx.fillStyle = 'rgba(239, 68, 68, 0.35)';
          ctx.fillRect(barX, barY, barW * 0.16, barH);
          ctx.fillRect(barX + barW * 0.84, barY, barW * 0.16, barH);
          ctx.fillStyle = 'rgba(16, 185, 129, 0.36)';
          ctx.fillRect(barX + barW * 0.35, barY, barW * 0.3, barH);
          ctx.strokeStyle = inGreenZone ? 'rgba(52, 211, 153, 0.85)' : 'rgba(248, 113, 113, 0.85)';
          ctx.lineWidth = 1.4;
          ctx.strokeRect(barX, barY, barW, barH);

          const cursorX = barX + (s.fifoPct / 100) * barW;
          ctx.fillStyle = '#FFFFFF';
          ctx.shadowColor = inGreenZone ? '#10B981' : '#EF4444';
          ctx.shadowBlur = 8;
          ctx.fillRect(cursorX - 2.5, barY - 3, 5, barH + 6);
          ctx.shadowBlur = 0;

          ctx.font = '700 8.5px JetBrains Mono, monospace';
          ctx.fillStyle = '#FCA5A5';
          ctx.fillText('UNDER', barX + 5, barY + 11);
          ctx.textAlign = 'right';
          ctx.fillText('OVER', barX + barW - 5, barY + 11);
          ctx.textAlign = 'center';
          ctx.fillStyle = '#DCFCE7';
          ctx.fillText(`FIFO ${Math.round(s.fifoPct)}%`, barX + barW * 0.5, barY + 11);

          // Top-left / top-right telemetry strip inside tunnel HUD
          ctx.textAlign = 'left';
          ctx.font = '700 9.5px JetBrains Mono, monospace';
          ctx.fillStyle = '#22D3EE';
          ctx.fillText(`TRIM ${s.trimPpm >= 0 ? '+' : ''}${s.trimPpm.toFixed(1)}`, 12, 18);
          ctx.fillStyle = '#A5F3FC';
          ctx.fillText(`EST ${s.estimPpm >= 0 ? '+' : ''}${s.estimPpm.toFixed(1)}`, 128, 18);
          ctx.textAlign = 'right';
          ctx.fillStyle = Math.abs(errPpm) < 4.5 ? '#4ADE80' : '#FBBF24';
          ctx.fillText(`ERR ${errPpm >= 0 ? '+' : ''}${errPpm.toFixed(1)} ppm`, width - 12, 18);
          ctx.restore();

          ctx.restore();
        }
      }

      hudAccum += dt;
      if (hudAccum >= 0.08) {
        hudAccum = 0;
        const errPpm = s.trueDriftPpm - s.trimPpm;
        setHud({
          score: s.score,
          levelIdx: s.levelIdx,
          levelSyncs: s.levelSyncs,
          fifoPct: Math.round(s.fifoPct),
          trimPpm: Math.round(s.trimPpm * 10) / 10,
          estimPpm: Math.round(s.estimPpm * 10) / 10,
          errPpm: Math.round(errPpm * 10) / 10,
          locked: s.lockTimer > 0,
          lockTimer: Math.ceil(s.lockTimer),
          turboTimer: Math.ceil(s.turboTimer),
          magnetTimer: Math.ceil(s.magnetTimer),
          shields: s.shields,
          feedbackMsg: s.feedbackMsg,
          feedbackTone: s.feedbackTone,
        });
      }

      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [handlePressEstim, handlePressLock, spawnBurst]);

  const currentLvl = LEVELS[hud.levelIdx];
  const fifoInZone = hud.fifoPct >= 35 && hud.fifoPct <= 65;
  const levelProgressPct = clamp((hud.levelSyncs / currentLvl.targetSyncs) * 100, 0, 100);

  const hudTop = (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        width: '100%',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          flexWrap: 'wrap',
          padding: '6px 10px',
          borderRadius: 12,
          background:
            'linear-gradient(180deg, rgba(22, 36, 54, 0.9) 0%, rgba(10, 17, 30, 0.94) 100%)',
          border: '1px solid rgba(0, 230, 255, 0.36)',
          boxShadow:
            '0 6px 18px rgba(2, 6, 14, 0.45), inset 0 1px 0 rgba(226, 244, 255, 0.18), inset 0 -1px 0 rgba(212, 175, 55, 0.16)',
          backdropFilter: 'blur(12px)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span className="badge badge-cyan mono" style={{ fontSize: '0.72rem' }}>
            <Waves size={12} />
            <span>
              LV {currentLvl.level}/{LEVELS.length} · {currentLvl.name} ({hud.levelSyncs}/
              {currentLvl.targetSyncs})
            </span>
          </span>
          <span className="badge badge-amber mono" style={{ fontSize: '0.72rem' }}>
            SCORE {hud.score}
          </span>
          <span
            className={`badge mono ${fifoInZone ? 'badge-success' : 'badge-danger'}`}
            style={{ fontSize: '0.72rem' }}
          >
            FIFO {hud.fifoPct}%
          </span>
          <span
            className={`badge mono ${Math.abs(hud.errPpm) < 4.5 ? 'badge-success' : 'badge-amber'}`}
            style={{ fontSize: '0.72rem' }}
          >
            |ERR| {Math.abs(hud.errPpm).toFixed(1)} ppm
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div
            style={{
              width: 52,
              height: 6,
              borderRadius: 999,
              background: 'rgba(15, 23, 42, 0.9)',
              overflow: 'hidden',
              border: '1px solid rgba(148, 163, 184, 0.25)',
            }}
            aria-hidden="true"
          >
            <div
              style={{
                width: `${levelProgressPct}%`,
                height: '100%',
                background: 'linear-gradient(90deg, #00E6FF, #10B981)',
              }}
            />
          </div>
          <button
            type="button"
            className={`btn ${audioActive ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setLocalAudioOn((prev) => !prev)}
            aria-pressed={audioActive}
            aria-label="Attiva o disattiva audio"
            style={{ minHeight: 30, padding: '3px 9px', fontSize: '0.72rem' }}
          >
            {audioActive ? <Volume2 size={14} /> : <VolumeX size={14} />}
            <span>{globalMuted ? 'MUTO' : 'AUDIO'}</span>
          </button>
        </div>
      </div>

      {(hud.turboTimer > 0 || hud.magnetTimer > 0 || hud.shields > 0 || hud.locked) && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {hud.turboTimer > 0 && (
            <span className="badge badge-amber mono" style={{ fontSize: '0.7rem' }}>
              <Zap size={12} />
              <span>TURBO 2× ({hud.turboTimer}s)</span>
            </span>
          )}
          {hud.magnetTimer > 0 && (
            <span className="badge badge-cyan mono" style={{ fontSize: '0.7rem' }}>
              <span>🧲 MAGNET ({hud.magnetTimer}s)</span>
            </span>
          )}
          {hud.shields > 0 && (
            <span className="badge badge-success mono" style={{ fontSize: '0.7rem' }}>
              <Shield size={12} />
              <span>SHIELD ×{hud.shields}</span>
            </span>
          )}
          {hud.locked && (
            <span className="badge badge-success mono" style={{ fontSize: '0.7rem' }}>
              LOCK ({hud.lockTimer}s)
            </span>
          )}
        </div>
      )}
    </div>
  );

  const overlayControls = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div
        className="mono"
        style={{
          padding: '5px 10px',
          borderRadius: 10,
          background: 'rgba(11, 18, 32, 0.86)',
          border: `1px solid ${
            hud.feedbackTone === 'green'
              ? 'rgba(34, 197, 94, 0.45)'
              : hud.feedbackTone === 'danger'
                ? 'rgba(239, 68, 68, 0.55)'
                : hud.feedbackTone === 'amber'
                  ? 'rgba(245, 158, 11, 0.45)'
                  : 'rgba(0, 230, 255, 0.35)'
          }`,
          fontSize: '0.74rem',
          fontWeight: 700,
          color: '#E2E8F0',
          textAlign: 'center',
        }}
      >
        {hud.feedbackMsg}
      </div>

      <VirtualJoypad
        mode="2way"
        labelA="ESTIM"
        toneA="cyan"
        labelB="LOCK"
        toneB="green"
        onChange={handleJoypadChange}
        onPressA={handlePressEstim}
        onPressB={handlePressLock}
      />
    </div>
  );

  return (
    <ArcadeStage
      title="ASRC Surfer"
      subtitle="Tunnel Digitale 2.5D · Naviga il flusso tra Turbo, Magnet, Shield e Jitter Spike."
      tutorialHint="Sterza nel tunnel 3D con Joypad/Frecce/Gamepad o trascinando sullo schermo, premi ESTIM e poi LOCK (< 4.5 ppm)."
      paused={paused}
      onTogglePause={() => setPaused((p) => !p)}
      onRestart={handleReset}
      preferLandscape
      hudTop={hudTop}
      overlayControls={overlayControls}
    >
      <div
        ref={containerRef}
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          minHeight: 246,
          borderRadius: 14,
          border: '1.5px solid rgba(0, 230, 255, 0.48)',
          background: '#03060E',
          overflow: 'hidden',
          boxShadow:
            'inset 0 0 30px rgba(0, 0, 0, 0.88), inset 0 0 0 2px rgba(212, 175, 55, 0.22), 0 12px 30px rgba(2, 6, 14, 0.6)',
        }}
      >
        <canvas
          ref={canvasRef}
          style={{
            display: 'block',
            width: '100%',
            height: '100%',
            touchAction: 'none',
            cursor: 'ew-resize',
          }}
          onPointerDown={(e) => {
            if (simRef.current.paused || simRef.current.pausedForLevelModal) return;
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = clamp(((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2, -1, 1);
            dragSteerRef.current = { pointerId: e.pointerId, x: relX };
          }}
          onPointerMove={(e) => {
            if (dragSteerRef.current.pointerId !== e.pointerId) return;
            e.preventDefault();
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = clamp(((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2, -1, 1);
            dragSteerRef.current.x = relX;
          }}
          onPointerUp={(e) => {
            if (dragSteerRef.current.pointerId !== e.pointerId) return;
            dragSteerRef.current = { pointerId: null, x: 0 };
          }}
          onPointerCancel={(e) => {
            if (dragSteerRef.current.pointerId !== e.pointerId) return;
            dragSteerRef.current = { pointerId: null, x: 0 };
          }}
        />

        {paused && !levelModal && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'rgba(3, 6, 14, 0.72)',
              backdropFilter: 'blur(4px)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
            }}
          >
            <span
              className="mono"
              style={{
                fontSize: '1.08rem',
                fontWeight: 900,
                color: '#00E6FF',
                letterSpacing: '0.12em',
              }}
            >
              CORSA IN PAUSA
            </span>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setPaused(false)}
              style={{ minHeight: 40, padding: '6px 16px', fontWeight: 700 }}
            >
              Riprendi
            </button>
          </div>
        )}

        {levelModal && (
          <div
            style={{
              position: 'absolute',
              inset: 10,
              borderRadius: 10,
              background: 'rgba(4, 9, 20, 0.92)',
              border: '1.5px solid rgba(34, 211, 238, 0.72)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              padding: 14,
              textAlign: 'center',
              backdropFilter: 'blur(5px)',
            }}
          >
            <div className="row" style={{ color: '#4ADE80', fontWeight: 800, fontSize: '1.02rem' }}>
              {levelModal.isVictory ? <Trophy size={20} /> : <Sparkles size={20} />}
              <span>
                {levelModal.isVictory
                  ? '192 kHz MASTERED!'
                  : `LV ${levelModal.completedLevel}/4 (${LEVELS[levelModal.completedLevel - 1].name}) COMPLETATO!`}
              </span>
            </div>
            <div className="mono" style={{ fontSize: '0.8rem', color: '#CBD5E1' }}>
              SCORE {hud.score} PT · PROSSIMO SAMPLE RATE PRONTO
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleNextLevel}
              style={{ minHeight: 44, padding: '8px 18px', fontWeight: 700 }}
            >
              <span>
                {levelModal.isVictory
                  ? 'NUOVA CORSA 44.1→192 kHz'
                  : `PASSA A ${LEVELS[levelModal.completedLevel].name}`}
              </span>
              <ChevronRight size={17} />
            </button>
          </div>
        )}
      </div>
    </ArcadeStage>
  );
}
