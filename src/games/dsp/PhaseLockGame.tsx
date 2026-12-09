import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronRight,
  Lock,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { ArcadeStage } from '../../components/ArcadeStage';
import { RotaryKnob } from '../../components/RotaryKnob';
import { ChiptuneSynth } from '../../utils/chiptune';
import { isGlobalAudioMuted, subscribeGlobalAudioMuted } from '../../utils/audioSettings';

interface LevelDef {
  level: number;
  title: string;
  subtitle: string;
  varyFreq: boolean;
  hasHarmonic2: boolean;
  hasHarmonic3: boolean;
  drifting: boolean;
}

interface TargetConfig {
  level: number;
  baseFreq: number;
  basePhaseDeg: number;
  baseAmp: number;
  harmonic: number;
  harmonic3Scale: number;
  drifting: boolean;
}

interface UserWaveParams {
  freq: number;
  phaseDeg: number;
  amp: number;
  harmonic: number;
}

interface BurstParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  radius: number;
  color: string;
}

interface HarmonicAudioNodes {
  ctx: AudioContext;
  masterGain: GainNode;
  targetFund: OscillatorNode;
  targetH2: OscillatorNode;
  targetH3: OscillatorNode;
  targetH2Gain: GainNode;
  targetH3Gain: GainNode;
  userFund: OscillatorNode;
  userH2: OscillatorNode;
  userH3: OscillatorNode;
  userH2Gain: GainNode;
  userH3Gain: GainNode;
}

const LEVELS: readonly LevelDef[] = [
  {
    level: 1,
    title: 'Sinusoide Pura',
    subtitle: 'Trascina l’onda sullo schermo (Fase/Amp) o usa le manopole, poi premi LOCK.',
    varyFreq: false,
    hasHarmonic2: false,
    hasHarmonic3: false,
    drifting: false,
  },
  {
    level: 2,
    title: 'Cambio Frequenza',
    subtitle: 'Allinea FREQ con la manopola oro insieme ad AMP e FASE.',
    varyFreq: true,
    hasHarmonic2: false,
    hasHarmonic3: false,
    drifting: false,
  },
  {
    level: 3,
    title: 'Doppia Armonica',
    subtitle: 'Regola la manopola HARM per domare la 2ª armonica.',
    varyFreq: true,
    hasHarmonic2: true,
    hasHarmonic3: false,
    drifting: false,
  },
  {
    level: 4,
    title: 'Deriva Termica',
    subtitle: 'Target in deriva termica: tieni Shift sulle manopole per micro-trim e blocca ≥ 94%!',
    varyFreq: true,
    hasHarmonic2: true,
    hasHarmonic3: false,
    drifting: true,
  },
  {
    level: 5,
    title: 'Master Harmonic Lock',
    subtitle: 'Precisione multi-armonica (H1+H2+H3) · sincro da banco completo.',
    varyFreq: true,
    hasHarmonic2: true,
    hasHarmonic3: true,
    drifting: true,
  },
];

const SAMPLE_COUNT = 240;
const LOCK_THRESHOLD_PCT = 94;
const TARGET_AUDIO_HZ = 220;

function wrapDeg(deg: number): number {
  let d = (((deg + 180) % 360) + 360) % 360 - 180;
  if (d === -180) d = 180;
  return d;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function generateRandomStage(levelNum: number): {
  target: TargetConfig;
  initialUser: UserWaveParams;
} {
  const def = LEVELS[clamp(levelNum - 1, 0, LEVELS.length - 1)];

  const baseFreq = Number(randRange(1.15, 2.75).toFixed(2));
  const basePhaseDeg = Math.round(randRange(-165, 165));
  const baseAmp = Number(randRange(0.48, 0.92).toFixed(2));
  const harmonic = def.hasHarmonic2
    ? Number(randRange(def.hasHarmonic3 ? 0.2 : 0.14, 0.44).toFixed(2))
    : 0;
  const harmonic3Scale = def.hasHarmonic3 ? 0.55 : 0;

  const phaseSign = Math.random() < 0.5 ? -1 : 1;
  const startPhaseDeg = Math.round(wrapDeg(basePhaseDeg + phaseSign * randRange(80, 145)));

  const ampSign = baseAmp > 0.7 ? -1 : 1;
  const startAmp = Number(clamp(baseAmp + ampSign * randRange(0.2, 0.3), 0.28, 1.0).toFixed(2));

  let startFreq = baseFreq;
  if (def.varyFreq) {
    const fSign = baseFreq > 2.0 ? -1 : 1;
    startFreq = Number(clamp(baseFreq + fSign * randRange(0.35, 0.72), 0.85, 3.1).toFixed(2));
  }

  let startHarmonic = 0;
  if (def.hasHarmonic2) {
    const hSign = harmonic > 0.28 ? -1 : 1;
    startHarmonic = Number(clamp(harmonic + hSign * randRange(0.14, 0.26), 0, 0.5).toFixed(2));
  }

  return {
    target: {
      level: def.level,
      baseFreq,
      basePhaseDeg,
      baseAmp,
      harmonic,
      harmonic3Scale,
      drifting: def.drifting,
    },
    initialUser: {
      freq: startFreq,
      phaseDeg: startPhaseDeg,
      amp: startAmp,
      harmonic: startHarmonic,
    },
  };
}

function evalWave(
  normX: number,
  freq: number,
  phaseRad: number,
  amp: number,
  harmonic: number,
  harmonic3Scale: number,
  scrollRad: number,
): number {
  const arg = normX * Math.PI * 2 * freq + phaseRad + scrollRad;
  const h1 = Math.sin(arg);
  const h2 = harmonic > 0 ? harmonic * Math.sin(2 * arg) : 0;
  const h3 = harmonic > 0 && harmonic3Scale > 0 ? harmonic * harmonic3Scale * Math.sin(3 * arg) : 0;
  const normFactor = 1 / (1 + harmonic + harmonic * harmonic3Scale);
  return amp * normFactor * (h1 + h2 + h3);
}

function computeTargetAtTime(
  cfg: TargetConfig,
  elapsedSec: number,
): { freq: number; phaseDeg: number; amp: number } {
  if (!cfg.drifting) {
    return {
      freq: cfg.baseFreq,
      phaseDeg: cfg.basePhaseDeg,
      amp: cfg.baseAmp,
    };
  }
  const driftScale = cfg.level >= 5 ? 1.05 : 0.82;
  const freqDrift = 0.065 * driftScale * Math.sin(elapsedSec * 0.34);
  const phaseDrift = 14 * driftScale * Math.sin(elapsedSec * 0.26 + 0.7);
  const ampDrift = 0.04 * driftScale * Math.cos(elapsedSec * 0.29);
  return {
    freq: cfg.baseFreq + freqDrift,
    phaseDeg: wrapDeg(cfg.basePhaseDeg + phaseDrift),
    amp: clamp(cfg.baseAmp + ampDrift, 0.35, 0.98),
  };
}

function computeCorrelationPct(
  target: {
    freq: number;
    phaseDeg: number;
    amp: number;
    harmonic: number;
    harmonic3Scale: number;
  },
  user: UserWaveParams,
): number {
  const tPhase = (target.phaseDeg * Math.PI) / 180;
  const uPhase = (user.phaseDeg * Math.PI) / 180;

  let sumSqDiff = 0;
  let sumSqT = 0;
  let sumSqU = 0;

  for (let i = 0; i < SAMPLE_COUNT; i += 1) {
    const x = i / (SAMPLE_COUNT - 1);
    const tv = evalWave(
      x,
      target.freq,
      tPhase,
      target.amp,
      target.harmonic,
      target.harmonic3Scale,
      0,
    );
    const uv = evalWave(
      x,
      user.freq,
      uPhase,
      user.amp,
      user.harmonic,
      target.harmonic3Scale,
      0,
    );
    const diff = tv - uv;
    sumSqDiff += diff * diff;
    sumSqT += tv * tv;
    sumSqU += uv * uv;
  }

  const denom = sumSqT + sumSqU + 1e-9;
  const similarity = Math.max(0, 1 - sumSqDiff / denom);
  return Math.round(similarity * 1000) / 10;
}

export function PhaseLockGame() {
  const [stage, setStage] = useState(() => generateRandomStage(1));
  const [userFreq, setUserFreq] = useState<number>(stage.initialUser.freq);
  const [userPhaseDeg, setUserPhaseDeg] = useState<number>(stage.initialUser.phaseDeg);
  const [userAmp, setUserAmp] = useState<number>(stage.initialUser.amp);
  const [userHarmonic, setUserHarmonic] = useState<number>(stage.initialUser.harmonic);

  const [paused, setPaused] = useState<boolean>(false);
  const [isDraggingWave, setIsDraggingWave] = useState<boolean>(false);
  const [score, setScore] = useState<number>(0);
  const [combo, setCombo] = useState<number>(1);
  const [localAudioOn, setLocalAudioOn] = useState<boolean>(true);
  const [globalMuted, setGlobalMuted] = useState<boolean>(() => isGlobalAudioMuted());
  const [correlationPct, setCorrelationPct] = useState<number>(0);
  const [bannerState, setBannerState] = useState<'idle' | 'locked' | 'miss'>('idle');
  const [levelModal, setLevelModal] = useState<{
    completedLevel: number;
    gained: number;
    accuracy: number;
    isCampaignWin: boolean;
  } | null>(null);

  const levelDef = LEVELS[stage.target.level - 1];
  const audioActive = localAudioOn && !globalMuted;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef<{ width: number; height: number }>({ width: 520, height: 260 });

  const sfxRef = useRef<ChiptuneSynth | null>(null);
  const harmonicAudioRef = useRef<HarmonicAudioNodes | null>(null);
  const simElapsedRef = useRef<number>(0);
  const scrollPhaseRef = useRef<number>(0);
  const lockAnimTimerRef = useRef<number>(0);
  const bannerTimerRef = useRef<number | null>(null);
  const modalDelayTimerRef = useRef<number | null>(null);

  const particlesRef = useRef<BurstParticle[]>([]);
  const trailHistoryRef = useRef<number[][]>([]);
  const dragPointerIdRef = useRef<number | null>(null);
  const dragStartRef = useRef<{
    x: number;
    y: number;
    phase: number;
    amp: number;
  } | null>(null);
  const lockFrozenRef = useRef<boolean>(false);

  const liveRef = useRef({
    target: stage.target,
    userFreq,
    userPhaseDeg,
    userAmp,
    userHarmonic,
    audioActive,
    paused,
    correlationPct,
  });

  liveRef.current = {
    target: stage.target,
    userFreq,
    userPhaseDeg,
    userAmp,
    userHarmonic,
    audioActive,
    paused,
    correlationPct,
  };

  useEffect(() => {
    const synth = new ChiptuneSynth();
    sfxRef.current = synth;
    const unsub = subscribeGlobalAudioMuted((muted) => {
      setGlobalMuted(muted);
    });
    return () => {
      unsub();
      synth.dispose();
      sfxRef.current = null;
    };
  }, []);

  useEffect(() => {
    sfxRef.current?.setLocalMuted(!localAudioOn);
  }, [localAudioOn]);

  useEffect(() => {
    if (!audioActive || paused) {
      const nodes = harmonicAudioRef.current;
      if (nodes) {
        try {
          nodes.masterGain.gain.setTargetAtTime(0.0001, nodes.ctx.currentTime, 0.025);
        } catch {
          // Ignore gain update errors
        }
      }
      return;
    }

    const win = window as Window & { webkitAudioContext?: typeof AudioContext };
    const AudioCtx = window.AudioContext ?? win.webkitAudioContext;
    if (!AudioCtx) return;

    let disposed = false;

    const ensureNodes = () => {
      if (disposed) return;
      if (!harmonicAudioRef.current) {
        try {
          const ctx = new AudioCtx();
          const masterGain = ctx.createGain();
          masterGain.gain.value = 0.0001;
          masterGain.connect(ctx.destination);

          const targetFund = ctx.createOscillator();
          const targetH2 = ctx.createOscillator();
          const targetH3 = ctx.createOscillator();
          const targetFundGain = ctx.createGain();
          const targetH2Gain = ctx.createGain();
          const targetH3Gain = ctx.createGain();

          targetFund.type = 'sine';
          targetH2.type = 'sine';
          targetH3.type = 'sine';
          targetFund.frequency.value = TARGET_AUDIO_HZ;
          targetH2.frequency.value = TARGET_AUDIO_HZ * 2;
          targetH3.frequency.value = TARGET_AUDIO_HZ * 3;
          targetFundGain.gain.value = 0.52;
          targetH2Gain.gain.value = 0;
          targetH3Gain.gain.value = 0;

          targetFund.connect(targetFundGain).connect(masterGain);
          targetH2.connect(targetH2Gain).connect(masterGain);
          targetH3.connect(targetH3Gain).connect(masterGain);

          const userFund = ctx.createOscillator();
          const userH2 = ctx.createOscillator();
          const userH3 = ctx.createOscillator();
          const userFundGain = ctx.createGain();
          const userH2Gain = ctx.createGain();
          const userH3Gain = ctx.createGain();

          userFund.type = 'triangle';
          userH2.type = 'sine';
          userH3.type = 'sine';
          userFund.frequency.value = TARGET_AUDIO_HZ;
          userH2.frequency.value = TARGET_AUDIO_HZ * 2;
          userH3.frequency.value = TARGET_AUDIO_HZ * 3;
          userFundGain.gain.value = 0.48;
          userH2Gain.gain.value = 0;
          userH3Gain.gain.value = 0;

          userFund.connect(userFundGain).connect(masterGain);
          userH2.connect(userH2Gain).connect(masterGain);
          userH3.connect(userH3Gain).connect(masterGain);

          targetFund.start();
          targetH2.start();
          targetH3.start();
          userFund.start();
          userH2.start();
          userH3.start();

          harmonicAudioRef.current = {
            ctx,
            masterGain,
            targetFund,
            targetH2,
            targetH3,
            targetH2Gain,
            targetH3Gain,
            userFund,
            userH2,
            userH3,
            userH2Gain,
            userH3Gain,
          };
        } catch {
          return;
        }
      }

      const nodes = harmonicAudioRef.current;
      if (!nodes) return;
      if (nodes.ctx.state === 'suspended') {
        void nodes.ctx.resume().catch(() => {});
      }
      if (nodes.ctx.state === 'running') {
        nodes.masterGain.gain.setTargetAtTime(0.042, nodes.ctx.currentTime, 0.04);
      }
    };

    ensureNodes();

    const unlockHandler = () => {
      ensureNodes();
      const nodes = harmonicAudioRef.current;
      if (nodes && nodes.ctx.state === 'running') {
        nodes.masterGain.gain.setTargetAtTime(0.042, nodes.ctx.currentTime, 0.04);
        window.removeEventListener('pointerdown', unlockHandler);
        window.removeEventListener('keydown', unlockHandler);
      }
    };

    window.addEventListener('pointerdown', unlockHandler, { passive: true });
    window.addEventListener('keydown', unlockHandler, { passive: true });

    return () => {
      disposed = true;
      window.removeEventListener('pointerdown', unlockHandler);
      window.removeEventListener('keydown', unlockHandler);
    };
  }, [audioActive, paused]);

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current !== null) window.clearTimeout(bannerTimerRef.current);
      if (modalDelayTimerRef.current !== null) window.clearTimeout(modalDelayTimerRef.current);

      const nodes = harmonicAudioRef.current;
      if (nodes) {
        harmonicAudioRef.current = null;
        try {
          nodes.targetFund.stop();
          nodes.targetH2.stop();
          nodes.targetH3.stop();
          nodes.userFund.stop();
          nodes.userH2.stop();
          nodes.userH3.stop();
          nodes.masterGain.disconnect();
          void nodes.ctx.close();
        } catch {
          // Ignore teardown errors
        }
      }
    };
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const width = Math.max(260, Math.floor(rect.width));
      const height = Math.max(200, Math.floor(rect.height));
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

  const spawnBurst = useCallback(() => {
    const { width, height } = sizeRef.current;
    const colors = ['#00E6FF', '#F6E29C', '#D4AF37', '#10B981', '#FFFFFF'];
    const cx = width * 0.5;
    const cy = height * 0.5;
    const next: BurstParticle[] = [];
    for (let i = 0; i < 72; i += 1) {
      const angle = (i / 72) * Math.PI * 2 + (Math.random() - 0.5) * 0.22;
      const speed = 90 + Math.random() * 240;
      next.push({
        x: cx + (Math.random() - 0.5) * (width * 0.55),
        y: cy + (Math.random() - 0.5) * 34,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed * 0.72,
        life: 0,
        maxLife: 0.7 + Math.random() * 0.5,
        radius: 1.8 + Math.random() * 3.2,
        color: colors[i % colors.length],
      });
    }
    particlesRef.current = [...particlesRef.current, ...next];
  }, []);

  useEffect(() => {
    let rafId = 0;
    let prevMs = performance.now();
    let lastUiSyncMs = 0;

    const renderFrame = (nowMs: number) => {
      const dtSec = Math.min(0.035, Math.max(0.001, (nowMs - prevMs) / 1000));
      prevMs = nowMs;

      const cur = liveRef.current;
      if (!cur.paused) {
        if (!lockFrozenRef.current) {
          simElapsedRef.current += dtSec;
          scrollPhaseRef.current += dtSec * 1.18;
        } else {
          // Cinematic standing-wave convergence on lock
          lockAnimTimerRef.current = Math.min(1.4, lockAnimTimerRef.current + dtSec);
        }
      }

      const elapsedSec = simElapsedRef.current;
      const targetNow = computeTargetAtTime(cur.target, elapsedSec);

      // When locked, smoothly converge user parameters onto target for a pure standing wave
      let renderFreq = cur.userFreq;
      let renderPhaseDeg = cur.userPhaseDeg;
      let renderAmp = cur.userAmp;
      let renderHarmonic = cur.userHarmonic;
      if (lockFrozenRef.current) {
        const snap = clamp(lockAnimTimerRef.current * 4.5, 0, 1);
        renderFreq = cur.userFreq + (targetNow.freq - cur.userFreq) * snap;
        renderPhaseDeg = cur.userPhaseDeg + wrapDeg(targetNow.phaseDeg - cur.userPhaseDeg) * snap;
        renderAmp = cur.userAmp + (targetNow.amp - cur.userAmp) * snap;
        renderHarmonic = cur.userHarmonic + (cur.target.harmonic - cur.userHarmonic) * snap;
      }

      const corr = computeCorrelationPct(
        {
          freq: targetNow.freq,
          phaseDeg: targetNow.phaseDeg,
          amp: targetNow.amp,
          harmonic: cur.target.harmonic,
          harmonic3Scale: cur.target.harmonic3Scale,
        },
        {
          freq: cur.userFreq,
          phaseDeg: cur.userPhaseDeg,
          amp: cur.userAmp,
          harmonic: cur.userHarmonic,
        },
      );

      cur.correlationPct = corr;
      if (nowMs - lastUiSyncMs >= 42) {
        lastUiSyncMs = nowMs;
        setCorrelationPct(corr);
      }

      const nodes = harmonicAudioRef.current;
      if (nodes && cur.audioActive && !cur.paused && nodes.ctx.state === 'running') {
        const freqErr = cur.userFreq - targetNow.freq;
        const phaseDiffRad = (wrapDeg(cur.userPhaseDeg - targetNow.phaseDeg) * Math.PI) / 180;
        const ampErr = Math.abs(cur.userAmp - targetNow.amp);
        const harmErr = Math.abs(cur.userHarmonic - cur.target.harmonic);
        const lockedNow = corr >= LOCK_THRESHOLD_PCT || lockFrozenRef.current;

        const detuneHz = lockedNow
          ? 0
          : freqErr * 16 + (phaseDiffRad / Math.PI) * 3.6 + ampErr * 2.4 + harmErr * 4.5;
        const userFundHz = clamp(TARGET_AUDIO_HZ + detuneHz, 120, 420);
        const t = nodes.ctx.currentTime;

        nodes.targetFund.frequency.setTargetAtTime(TARGET_AUDIO_HZ, t, 0.03);
        nodes.targetH2.frequency.setTargetAtTime(TARGET_AUDIO_HZ * 2, t, 0.03);
        nodes.targetH3.frequency.setTargetAtTime(TARGET_AUDIO_HZ * 3, t, 0.03);
        nodes.targetH2Gain.gain.setTargetAtTime(cur.target.harmonic * 0.42, t, 0.04);
        nodes.targetH3Gain.gain.setTargetAtTime(
          cur.target.harmonic * cur.target.harmonic3Scale * 0.28,
          t,
          0.04,
        );

        nodes.userFund.frequency.setTargetAtTime(userFundHz, t, 0.03);
        nodes.userH2.frequency.setTargetAtTime(userFundHz * 2, t, 0.03);
        nodes.userH3.frequency.setTargetAtTime(userFundHz * 3, t, 0.03);
        nodes.userH2Gain.gain.setTargetAtTime(cur.userHarmonic * 0.42, t, 0.04);
        nodes.userH3Gain.gain.setTargetAtTime(
          cur.userHarmonic * cur.target.harmonic3Scale * 0.28,
          t,
          0.04,
        );
      }

      if (particlesRef.current.length > 0 && !cur.paused) {
        const alive: BurstParticle[] = [];
        for (const p of particlesRef.current) {
          const nextLife = p.life + dtSec;
          if (nextLife < p.maxLife) {
            p.x += p.vx * dtSec;
            p.y += p.vy * dtSec;
            p.vx *= 0.955;
            p.vy *= 0.955;
            p.life = nextLife;
            alive.push(p);
          }
        }
        particlesRef.current = alive;
      }

      const canvas = canvasRef.current;
      if (canvas) {
        const { width, height } = sizeRef.current;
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

          // Hanmatek / Tektronix deep volumetric smoked-phosphor CRT backdrop
          const bgGrad = ctx.createRadialGradient(
            width * 0.5,
            height * 0.46,
            20,
            width * 0.5,
            height * 0.5,
            width * 0.74,
          );
          bgGrad.addColorStop(0, '#0F253A');
          bgGrad.addColorStop(0.55, '#07121F');
          bgGrad.addColorStop(1, '#02060C');
          ctx.fillStyle = bgGrad;
          ctx.fillRect(0, 0, width, height);

          // Subtle CRT scanline texture
          ctx.save();
          ctx.fillStyle = 'rgba(0, 230, 255, 0.02)';
          for (let sy = 0; sy < height; sy += 3) {
            ctx.fillRect(0, sy, width, 1);
          }
          ctx.restore();

          // Precision Tektronix 10x8 graticule grid
          ctx.save();
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.13)';
          ctx.lineWidth = 1;
          for (let gx = 1; gx < 10; gx += 1) {
            const x = (gx / 10) * width;
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, height);
            ctx.stroke();
          }
          for (let gy = 1; gy < 8; gy += 1) {
            const y = (gy / 8) * height;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(width, y);
            ctx.stroke();
          }
          ctx.restore();

          const centerX = width * 0.5;
          const centerY = height * 0.5;
          const ampScale = height * 0.35;
          const scrollRad = scrollPhaseRef.current;

          // Center axes with fine 0.2-div vernier ticks (Hanmatek style)
          ctx.save();
          ctx.strokeStyle = 'rgba(212, 175, 55, 0.32)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(0, centerY);
          ctx.lineTo(width, centerY);
          ctx.moveTo(centerX, 0);
          ctx.lineTo(centerX, height);
          for (let t = 1; t < 50; t += 1) {
            const tx = (t / 50) * width;
            const tickH = t % 5 === 0 ? 4.5 : 2.2;
            ctx.moveTo(tx, centerY - tickH);
            ctx.lineTo(tx, centerY + tickH);
          }
          for (let t = 1; t < 40; t += 1) {
            const ty = (t / 40) * height;
            const tickW = t % 5 === 0 ? 4.5 : 2.2;
            ctx.moveTo(centerX - tickW, ty);
            ctx.lineTo(centerX + tickW, ty);
          }
          ctx.stroke();
          ctx.restore();

          // Right-edge Trigger Level Arrow
          ctx.save();
          ctx.fillStyle = '#F6E29C';
          ctx.beginPath();
          ctx.moveTo(width - 2, centerY - 5);
          ctx.lineTo(width - 10, centerY);
          ctx.lineTo(width - 2, centerY + 5);
          ctx.closePath();
          ctx.fill();
          ctx.restore();

          const tPhase = (targetNow.phaseDeg * Math.PI) / 180;
          const uPhase = (renderPhaseDeg * Math.PI) / 180;
          const targetYs: number[] = [];
          const userYs: number[] = [];

          for (let i = 0; i <= SAMPLE_COUNT; i += 1) {
            const nx = i / SAMPLE_COUNT;
            targetYs.push(
              centerY -
                evalWave(
                  nx,
                  targetNow.freq,
                  tPhase,
                  targetNow.amp,
                  cur.target.harmonic,
                  cur.target.harmonic3Scale,
                  scrollRad,
                ) *
                  ampScale,
            );
            userYs.push(
              centerY -
                evalWave(
                  nx,
                  renderFreq,
                  uPhase,
                  renderAmp,
                  renderHarmonic,
                  cur.target.harmonic3Scale,
                  scrollRad,
                ) *
                  ampScale,
            );
          }

          if (!cur.paused) {
            trailHistoryRef.current.unshift(userYs);
            if (trailHistoryRef.current.length > 7) {
              trailHistoryRef.current.length = 7;
            }
          }

          const lockedNow = corr >= LOCK_THRESHOLD_PCT || lockFrozenRef.current;

          // Warm champagne-amber/gold volumetric lock flare when phase-locked
          if (lockedNow) {
            const pulse = 0.78 + 0.22 * Math.sin(nowMs * 0.008);
            const lockFlare = ctx.createRadialGradient(
              centerX,
              centerY,
              8,
              centerX,
              centerY,
              width * 0.56,
            );
            lockFlare.addColorStop(0, `rgba(253, 230, 138, ${0.22 * pulse})`);
            lockFlare.addColorStop(0.35, `rgba(212, 175, 55, ${0.14 * pulse})`);
            lockFlare.addColorStop(0.7, `rgba(0, 230, 255, ${0.06 * pulse})`);
            lockFlare.addColorStop(1, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = lockFlare;
            ctx.fillRect(0, 0, width, height);

            // Warm horizontal phase-alignment flare band along center axis
            const bandGrad = ctx.createLinearGradient(0, centerY - 26, 0, centerY + 26);
            bandGrad.addColorStop(0, 'rgba(212, 175, 55, 0)');
            bandGrad.addColorStop(0.5, `rgba(246, 226, 156, ${0.16 * pulse})`);
            bandGrad.addColorStop(1, 'rgba(212, 175, 55, 0)');
            ctx.fillStyle = bandGrad;
            ctx.fillRect(0, centerY - 26, width, 52);
          }

          // Target wave: luminous CH1 chrome-cyan #00E6FF twin-pass atmospheric bloom
          ctx.save();
          ctx.strokeStyle = 'rgba(0, 230, 255, 0.16)';
          ctx.lineWidth = 11;
          ctx.shadowColor = '#00E6FF';
          ctx.shadowBlur = 20;
          ctx.setLineDash([10, 5]);
          ctx.beginPath();
          for (let i = 0; i <= SAMPLE_COUNT; i += 1) {
            const x = (i / SAMPLE_COUNT) * width;
            if (i === 0) ctx.moveTo(x, targetYs[i]);
            else ctx.lineTo(x, targetYs[i]);
          }
          ctx.stroke();

          ctx.shadowBlur = 10;
          ctx.strokeStyle = 'rgba(103, 232, 249, 0.72)';
          ctx.lineWidth = 3.2;
          ctx.stroke();

          ctx.shadowBlur = 4;
          ctx.strokeStyle = '#E0F9FF';
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.restore();

          // Phosphor persistence afterglow trails (7 frames)
          for (let tIdx = trailHistoryRef.current.length - 1; tIdx >= 1; tIdx -= 1) {
            const ghost = trailHistoryRef.current[tIdx];
            ctx.save();
            ctx.globalAlpha = 0.26 / (tIdx * 0.9);
            ctx.strokeStyle = lockedNow ? '#F6E29C' : '#D4AF37';
            ctx.lineWidth = Math.max(1.2, 3.0 - tIdx * 0.26);
            ctx.beginPath();
            for (let i = 0; i <= SAMPLE_COUNT; i += 2) {
              const x = (i / SAMPLE_COUNT) * width;
              if (i === 0) ctx.moveTo(x, ghost[i]);
              else ctx.lineTo(x, ghost[i]);
            }
            ctx.stroke();
            ctx.restore();
          }

          // User wave primary trace: luminous twin-waveform bloom with warm amber/gold lock flare
          ctx.save();
          ctx.strokeStyle = lockFrozenRef.current
            ? 'rgba(253, 230, 138, 0.56)'
            : lockedNow
              ? 'rgba(245, 185, 66, 0.44)'
              : 'rgba(212, 175, 55, 0.34)';
          ctx.shadowColor = lockFrozenRef.current ? '#FDE68A' : lockedNow ? '#F59E0B' : '#D4AF37';
          ctx.shadowBlur = lockFrozenRef.current ? 28 : lockedNow ? 22 : 16;
          ctx.lineWidth = lockFrozenRef.current ? 12 : lockedNow ? 9.5 : 7.5;
          ctx.beginPath();
          for (let i = 0; i <= SAMPLE_COUNT; i += 1) {
            const x = (i / SAMPLE_COUNT) * width;
            if (i === 0) ctx.moveTo(x, userYs[i]);
            else ctx.lineTo(x, userYs[i]);
          }
          ctx.stroke();

          ctx.shadowColor = lockedNow ? '#10B981' : '#F6E29C';
          ctx.shadowBlur = lockedNow ? 12 : 8;
          ctx.strokeStyle = lockFrozenRef.current
            ? '#FFFBEB'
            : lockedNow
              ? '#FDE68A'
              : '#F6E29C';
          ctx.lineWidth = lockFrozenRef.current ? 3.4 : lockedNow ? 3.0 : 2.5;
          ctx.stroke();

          ctx.shadowBlur = 0;
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
          ctx.lineWidth = lockFrozenRef.current ? 1.5 : 1.0;
          ctx.stroke();
          ctx.restore();

          // Cinematic Lock Synchronization Flash & Expanding Harmonic Ring
          if (lockFrozenRef.current && lockAnimTimerRef.current < 1.35) {
            const tAnim = lockAnimTimerRef.current;
            const flashAlpha = Math.max(0, 1 - tAnim / 0.55);
            if (flashAlpha > 0) {
              const flashGrad = ctx.createLinearGradient(0, centerY - 40, 0, centerY + 40);
              flashGrad.addColorStop(0, 'rgba(0, 230, 255, 0)');
              flashGrad.addColorStop(0.5, `rgba(246, 226, 156, ${flashAlpha * 0.48})`);
              flashGrad.addColorStop(1, 'rgba(0, 230, 255, 0)');
              ctx.fillStyle = flashGrad;
              ctx.fillRect(0, 0, width, height);
            }

            const ringProgress = clamp(tAnim / 0.9, 0, 1);
            ctx.save();
            ctx.globalAlpha = 1 - ringProgress;
            ctx.strokeStyle = '#00E6FF';
            ctx.shadowColor = '#00E6FF';
            ctx.shadowBlur = 16;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.ellipse(
              centerX,
              centerY,
              24 + ringProgress * width * 0.52,
              16 + ringProgress * height * 0.45,
              0,
              0,
              Math.PI * 2,
            );
            ctx.stroke();

            ctx.strokeStyle = '#F6E29C';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.ellipse(
              centerX,
              centerY,
              12 + ringProgress * width * 0.38,
              8 + ringProgress * height * 0.32,
              0,
              0,
              Math.PI * 2,
            );
            ctx.stroke();
            ctx.restore();
          }

          // Mini Harmonic Spectrum Analyzer in glass & gold housing (top-left)
          const boxX = 10;
          const boxY = 10;
          const boxW = 92;
          const boxH = 48;
          ctx.save();
          ctx.fillStyle = 'rgba(6, 12, 22, 0.86)';
          ctx.strokeStyle = 'rgba(212, 175, 55, 0.52)';
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.roundRect(boxX, boxY, boxW, boxH, 5);
          ctx.fill();
          ctx.stroke();

          ctx.font = '700 8px JetBrains Mono, monospace';
          ctx.fillStyle = '#E2E8F0';
          ctx.fillText('FFT H1·H2·H3', boxX + 7, boxY + 11);

          const targetBars = [
            targetNow.amp,
            cur.target.harmonic * 1.9,
            cur.target.harmonic * cur.target.harmonic3Scale * 2.5,
          ];
          const userBars = [
            renderAmp,
            renderHarmonic * 1.9,
            renderHarmonic * cur.target.harmonic3Scale * 2.5,
          ];

          for (let b = 0; b < 3; b += 1) {
            const bx = boxX + 12 + b * 25;
            const maxBarH = 23;
            const baseY = boxY + boxH - 9;
            const th = clamp(targetBars[b], 0.04, 1) * maxBarH;
            const uh = clamp(userBars[b], 0.04, 1) * maxBarH;

            ctx.fillStyle = 'rgba(0, 230, 255, 0.88)';
            ctx.fillRect(bx, baseY - th, 7, th);

            ctx.fillStyle = lockedNow ? '#10B981' : '#D4AF37';
            ctx.fillRect(bx + 8, baseY - uh, 7, uh);

            ctx.fillStyle = '#94A3B8';
            ctx.font = '600 7px JetBrains Mono, monospace';
            ctx.fillText(`H${b + 1}`, bx + 3, boxY + boxH - 1.5);
          }
          ctx.restore();

          // Channel / Timebase bench annotations (top-right & bottom-left)
          ctx.save();
          ctx.font = '700 9.5px JetBrains Mono, monospace';
          ctx.textAlign = 'right';
          ctx.fillStyle = lockedNow ? '#34D399' : '#E2E8F0';
          ctx.fillText(
            lockFrozenRef.current
              ? 'STANDING WAVE LOCKED'
              : lockedNow
                ? 'SYNC ≥94% · PREMI [LOCK]'
                : 'DRAG ONDA (FASE/AMP) · MANOPOLE',
            width - 14,
            20,
          );
          ctx.font = '700 8.5px JetBrains Mono, monospace';
          ctx.fillStyle = '#38BDF8';
          ctx.textAlign = 'left';
          ctx.fillText(
            `CH1 REF ${targetNow.freq.toFixed(2)}×`,
            12,
            height - 10,
          );
          ctx.fillStyle = '#F6E29C';
          ctx.fillText(
            `CH2 DUT ${renderFreq.toFixed(2)}× · ${Math.round(renderPhaseDeg)}°`,
            122,
            height - 10,
          );
          ctx.restore();

          // Particle burst overlay
          for (const p of particlesRef.current) {
            const alpha = Math.max(0, 1 - p.life / p.maxLife);
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.fillStyle = p.color;
            ctx.shadowColor = p.color;
            ctx.shadowBlur = 10;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.radius * (0.55 + alpha * 0.55), 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          // CRT glass specular reflection + chrome/cyan & gold double-bevel inner rim
          const sheen = ctx.createLinearGradient(0, 0, width * 0.85, height);
          sheen.addColorStop(0, 'rgba(226, 244, 255, 0.09)');
          sheen.addColorStop(0.24, 'rgba(255, 255, 255, 0.02)');
          sheen.addColorStop(0.32, 'rgba(255, 255, 255, 0)');
          sheen.addColorStop(1, 'rgba(0, 0, 0, 0.3)');
          ctx.fillStyle = sheen;
          ctx.fillRect(0, 0, width, height);

          ctx.strokeStyle = lockedNow
            ? 'rgba(246, 226, 156, 0.78)'
            : 'rgba(0, 230, 255, 0.46)';
          ctx.lineWidth = 2;
          ctx.strokeRect(1, 1, width - 2, height - 2);
          ctx.strokeStyle = 'rgba(226, 232, 240, 0.16)';
          ctx.lineWidth = 1;
          ctx.strokeRect(3.5, 3.5, width - 7, height - 7);

          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const loadLevel = useCallback((lvlNum: number) => {
    if (modalDelayTimerRef.current !== null) {
      window.clearTimeout(modalDelayTimerRef.current);
      modalDelayTimerRef.current = null;
    }
    const next = generateRandomStage(lvlNum);
    trailHistoryRef.current = [];
    lockFrozenRef.current = false;
    lockAnimTimerRef.current = 0;
    setStage(next);
    setUserFreq(next.initialUser.freq);
    setUserPhaseDeg(next.initialUser.phaseDeg);
    setUserAmp(next.initialUser.amp);
    setUserHarmonic(next.initialUser.harmonic);
    setBannerState('idle');
    setLevelModal(null);
  }, []);

  const handleAttemptLock = useCallback(() => {
    if (lockFrozenRef.current || levelModal || paused) return;
    const currentCorr = liveRef.current.correlationPct;
    const curLevel = liveRef.current.target.level;

    if (currentCorr >= LOCK_THRESHOLD_PCT) {
      lockFrozenRef.current = true;
      lockAnimTimerRef.current = 0;
      setBannerState('locked');
      spawnBurst();
      sfxRef.current?.playLevelUp();

      const gained = Math.round(120 * combo + (curLevel - 1) * 60 + (currentCorr - 94) * 15);
      setScore((prev) => prev + gained);
      setCombo((prev) => Math.min(8, prev + 1));

      if (modalDelayTimerRef.current !== null) {
        window.clearTimeout(modalDelayTimerRef.current);
      }
      modalDelayTimerRef.current = window.setTimeout(() => {
        modalDelayTimerRef.current = null;
        setLevelModal({
          completedLevel: curLevel,
          gained,
          accuracy: currentCorr,
          isCampaignWin: curLevel >= LEVELS.length,
        });
      }, 820);
    } else {
      setCombo(1);
      setBannerState('miss');
      sfxRef.current?.playHit();
      if (bannerTimerRef.current !== null) window.clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = window.setTimeout(() => {
        setBannerState('idle');
      }, 950);
    }
  }, [combo, levelModal, paused, spawnBurst]);

  // Keyboard Space/Enter shortcut for LOCK
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === ' ' || e.key === 'Enter') {
        if (document.activeElement?.getAttribute('role') === 'slider') {
          e.preventDefault();
          handleAttemptLock();
        } else if (e.key === ' ') {
          e.preventDefault();
          handleAttemptLock();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleAttemptLock]);

  const handleReset = useCallback(() => {
    setPaused(false);
    setScore(0);
    setCombo(1);
    loadLevel(1);
    sfxRef.current?.playBlip(false);
  }, [loadLevel]);

  const handleNextLevel = useCallback(() => {
    if (!levelModal) return;
    if (levelModal.isCampaignWin) {
      setScore(0);
      setCombo(1);
      loadLevel(1);
    } else {
      loadLevel(levelModal.completedLevel + 1);
    }
    sfxRef.current?.playBlip(true);
  }, [levelModal, loadLevel]);

  const isReadyToLock = correlationPct >= LOCK_THRESHOLD_PCT;
  const levelProgressPct = (stage.target.level / LEVELS.length) * 100;

  const hudTop = (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        flexWrap: 'wrap',
        width: '100%',
        padding: '6px 10px',
        borderRadius: 12,
        background:
          'linear-gradient(180deg, rgba(22, 36, 54, 0.9) 0%, rgba(10, 17, 30, 0.94) 100%)',
        border: '1px solid rgba(0, 230, 255, 0.34)',
        boxShadow:
          '0 6px 18px rgba(2, 6, 14, 0.45), inset 0 1px 0 rgba(226, 244, 255, 0.16), inset 0 -1px 0 rgba(212, 175, 55, 0.14)',
        backdropFilter: 'blur(12px)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <span className="badge badge-cyan mono" style={{ fontSize: '0.72rem' }}>
          LV {stage.target.level}/{LEVELS.length} · {levelDef.title}
        </span>
        <span className="badge badge-amber mono" style={{ fontSize: '0.72rem' }}>
          SCORE {score} · x{combo}
        </span>
        <span
          className={`badge mono ${isReadyToLock ? 'badge-success' : 'badge-amber'}`}
          style={{ fontSize: '0.74rem', fontWeight: 800 }}
        >
          CORR {correlationPct.toFixed(1)}%
        </span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div
          style={{
            width: 56,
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
              background: 'linear-gradient(90deg, #D4AF37, #00E6FF, #10B981)',
            }}
          />
        </div>
        <button
          type="button"
          className={`btn ${audioActive ? 'btn-primary' : 'btn-ghost'}`}
          onClick={() => setLocalAudioOn((prev) => !prev)}
          aria-pressed={audioActive}
          aria-label="Attiva o disattiva audio armonico"
          style={{ minHeight: 30, padding: '3px 9px', fontSize: '0.72rem' }}
        >
          {audioActive ? <Volume2 size={14} /> : <VolumeX size={14} />}
          <span>{globalMuted ? 'MUTO' : 'TONE'}</span>
        </button>
      </div>
    </div>
  );

  const benchControls = (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        padding: '10px 12px',
        borderRadius: 14,
        background:
          'repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.014) 0px, rgba(255, 255, 255, 0.014) 1px, transparent 1px, transparent 4px), linear-gradient(180deg, rgba(31, 45, 66, 0.95) 0%, rgba(14, 22, 36, 0.98) 100%)',
        border: '1.5px solid rgba(212, 175, 55, 0.44)',
        boxShadow:
          '0 12px 30px rgba(2, 6, 14, 0.64), inset 0 1px 0 rgba(246, 226, 156, 0.24), inset 0 0 0 2px rgba(203, 213, 225, 0.08)',
      }}
    >
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(0, 1fr)) minmax(76px, 0.95fr)',
          gap: 8,
          alignItems: 'center',
        }}
      >
        <RotaryKnob
          label="AMP"
          value={userAmp}
          min={0.25}
          max={1.05}
          step={0.01}
          defaultValue={stage.initialUser.amp}
          accent="cyan"
          size={62}
          formatValue={(v) => `${Math.round(v * 100)}%`}
          onChange={(next) => {
            if (lockFrozenRef.current || paused) return;
            setUserAmp(next);
          }}
        />
        <RotaryKnob
          label="FREQ"
          value={userFreq}
          min={0.8}
          max={3.2}
          step={0.01}
          defaultValue={stage.initialUser.freq}
          accent="gold"
          size={62}
          formatValue={(v) => `${v.toFixed(2)}×`}
          onChange={(next) => {
            if (lockFrozenRef.current || paused) return;
            setUserFreq(next);
          }}
        />
        <RotaryKnob
          label="FASE"
          value={userPhaseDeg}
          min={-180}
          max={180}
          step={1}
          unit="°"
          defaultValue={stage.initialUser.phaseDeg}
          accent="cyan"
          size={62}
          formatValue={(v) => `${Math.round(v) > 0 ? `+${Math.round(v)}` : Math.round(v)}`}
          onChange={(next) => {
            if (lockFrozenRef.current || paused) return;
            setUserPhaseDeg(Math.round(next));
          }}
        />
        <RotaryKnob
          label={levelDef.hasHarmonic3 ? 'HARM 2+3' : 'HARM'}
          value={userHarmonic}
          min={0}
          max={0.5}
          step={0.01}
          defaultValue={stage.initialUser.harmonic}
          accent="gold"
          size={62}
          formatValue={(v) => `${Math.round(v * 100)}%`}
          onChange={(next) => {
            if (lockFrozenRef.current || paused) return;
            setUserHarmonic(next);
          }}
        />

        <button
          type="button"
          onClick={handleAttemptLock}
          disabled={paused || Boolean(levelModal)}
          className="mono"
          style={{
            height: '100%',
            minHeight: 92,
            borderRadius: 12,
            border: isReadyToLock
              ? '2px solid #10B981'
              : bannerState === 'miss'
                ? '2px solid #EF4444'
                : '2px solid rgba(0, 230, 255, 0.55)',
            background: isReadyToLock
              ? 'linear-gradient(180deg, rgba(16, 185, 129, 0.92), rgba(5, 150, 105, 0.98))'
              : bannerState === 'miss'
                ? 'linear-gradient(180deg, rgba(239, 68, 68, 0.32), rgba(127, 29, 29, 0.65))'
                : 'linear-gradient(180deg, rgba(0, 230, 255, 0.2), rgba(11, 18, 32, 0.95))',
            color: isReadyToLock ? '#04120C' : '#E2E8F0',
            boxShadow: isReadyToLock
              ? '0 0 22px rgba(16, 185, 129, 0.55), inset 0 1px 0 rgba(255,255,255,0.35)'
              : '0 4px 14px rgba(0,0,0,0.45)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 5,
            fontWeight: 900,
            fontSize: '0.82rem',
            letterSpacing: '0.06em',
            cursor: 'pointer',
            touchAction: 'manipulation',
            transition: 'all 120ms ease',
          }}
        >
          {isReadyToLock ? <Sparkles size={20} /> : <Lock size={19} />}
          <span>LOCK</span>
          <span style={{ fontSize: '0.64rem', opacity: 0.85 }}>
            {correlationPct.toFixed(0)}%
          </span>
        </button>
      </div>

      {/* Compact Oscilloscope Status Strip */}
      <div
        className="mono"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          fontSize: '0.72rem',
          color:
            bannerState === 'locked' || isReadyToLock
              ? '#6EE7B7'
              : bannerState === 'miss'
                ? '#FCA5A5'
                : '#CBD5E1',
          padding: '2px 4px',
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          {bannerState === 'locked' ? (
            <>
              <Sparkles size={13} />
              <span>PHASE LOCKED ✓ — Onda stazionaria agganciata!</span>
            </>
          ) : bannerState === 'miss' ? (
            <>
              <Zap size={13} />
              <span>Serve ≥ {LOCK_THRESHOLD_PCT}% di correlazione per il LOCK</span>
            </>
          ) : isReadyToLock ? (
            <>
              <Sparkles size={13} />
              <span>In fase! Premi LOCK per sincronizzare!</span>
            </>
          ) : (
            <span>Trascina sullo schermo (↔ Fase, ↕ Amp) o ruota le 4 manopole (Shift = fine)</span>
          )}
        </span>
      </div>
    </div>
  );

  return (
    <ArcadeStage
      title="Phase Lock"
      subtitle={`Oscilloscopio da Banco · ${levelDef.subtitle}`}
      tutorialHint="Trascina le forme d’onda sullo schermo CRT (↔ Fase, ↕ Amp) o usa le 4 manopole, poi premi LOCK ≥ 94%."
      paused={paused}
      onTogglePause={() => setPaused((prev) => !prev)}
      onRestart={handleReset}
      hudTop={hudTop}
      overlayControls={benchControls}
    >
      {/* Brushed Chrome-Cyan & Gold Bench Oscilloscope Chassis */}
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          minHeight: 238,
          padding: 10,
          borderRadius: 14,
          background:
            'repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.018) 0px, rgba(255, 255, 255, 0.018) 1px, transparent 1px, transparent 3px), linear-gradient(155deg, #33465E 0%, #1B2A3E 44%, #0C1524 100%)',
          border: '1.5px solid rgba(203, 213, 225, 0.42)',
          boxShadow:
            'inset 0 1px 0 rgba(248, 250, 252, 0.28), inset 0 0 0 2px rgba(0, 230, 255, 0.16), 0 14px 34px rgba(0, 0, 0, 0.62)',
          display: 'flex',
          flexDirection: 'column',
          boxSizing: 'border-box',
        }}
      >
        {/* Top Bezel Instrument Markings */}
        <div
          className="mono"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '0.66rem',
            fontWeight: 800,
            letterSpacing: '0.07em',
            color: '#CBD5E1',
            padding: '0 6px 6px',
            borderBottom: '1px solid rgba(212, 175, 55, 0.22)',
            marginBottom: 6,
          }}
        >
          <span
            style={{
              fontFamily: "'Cinzel', 'Didot', Georgia, serif",
              color: '#F6E29C',
              letterSpacing: '0.1em',
              textShadow: '0 0 10px rgba(212, 175, 55, 0.28)',
            }}
          >
            BDS-2500 · PHASE ALIGNMENT
          </span>
          <span style={{ color: '#A5F3FC' }}>
            100 MHz · 1 GS/s · {isDraggingWave ? 'DIRECT DRAG' : 'TRIG: AUTO'}
          </span>
        </div>

        {/* Recessed Phosphor CRT Viewport */}
        <div
          ref={containerRef}
          style={{
            position: 'relative',
            flex: '1 1 auto',
            minHeight: 204,
            borderRadius: 10,
            overflow: 'hidden',
            background: '#02060C',
            border: '1.5px solid rgba(0, 230, 255, 0.34)',
            boxShadow:
              'inset 0 0 28px rgba(0, 0, 0, 0.94), 0 0 16px rgba(0, 230, 255, 0.12)',
          }}
        >
          <canvas
            ref={canvasRef}
            style={{
              display: 'block',
              width: '100%',
              height: '100%',
              touchAction: 'none',
              cursor: isDraggingWave ? 'grabbing' : 'grab',
            }}
            onPointerDown={(e) => {
              if (lockFrozenRef.current || levelModal || paused) return;
              e.preventDefault();
              e.currentTarget.setPointerCapture(e.pointerId);
              dragPointerIdRef.current = e.pointerId;
              setIsDraggingWave(true);
              dragStartRef.current = {
                x: e.clientX,
                y: e.clientY,
                phase: userPhaseDeg,
                amp: userAmp,
              };
            }}
            onPointerMove={(e) => {
              if (dragPointerIdRef.current !== e.pointerId || !dragStartRef.current) return;
              e.preventDefault();
              const dx = e.clientX - dragStartRef.current.x;
              const dy = e.clientY - dragStartRef.current.y;
              const { width, height } = sizeRef.current;

              const nextPhase = Math.round(
                wrapDeg(dragStartRef.current.phase + (dx / Math.max(180, width)) * 360),
              );
              const nextAmp = Number(
                clamp(
                  dragStartRef.current.amp - (dy / Math.max(120, height)) * 0.9,
                  0.25,
                  1.05,
                ).toFixed(2),
              );
              setUserPhaseDeg(nextPhase);
              setUserAmp(nextAmp);
            }}
            onPointerUp={(e) => {
              if (dragPointerIdRef.current !== e.pointerId) return;
              dragPointerIdRef.current = null;
              dragStartRef.current = null;
              setIsDraggingWave(false);
            }}
            onPointerCancel={(e) => {
              if (dragPointerIdRef.current !== e.pointerId) return;
              dragPointerIdRef.current = null;
              dragStartRef.current = null;
              setIsDraggingWave(false);
            }}
          />

          {paused && !levelModal && (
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
              <span
                className="mono"
                style={{
                  fontSize: '1.1rem',
                  fontWeight: 900,
                  color: '#00E6FF',
                  letterSpacing: '0.12em',
                }}
              >
                OSCILLOSCOPIO IN PAUSA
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
                background: 'rgba(6, 12, 22, 0.9)',
                border: '1.5px solid rgba(16, 185, 129, 0.82)',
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
              <div className="row" style={{ color: '#10B981', fontWeight: 800, fontSize: '1.05rem' }}>
                {levelModal.isCampaignWin ? <Trophy size={20} /> : <Sparkles size={20} />}
                <span>
                  {levelModal.isCampaignWin
                    ? 'MASTER HARMONIC LOCK COMPLETATO!'
                    : `LIVELLO ${levelModal.completedLevel}/5 COMPLETATO!`}
                </span>
              </div>
              <div className="mono" style={{ fontSize: '0.8rem', color: '#E2E8F0' }}>
                PRECISIONE {levelModal.accuracy.toFixed(1)}% · BONUS +{levelModal.gained} PT
              </div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleNextLevel}
                style={{ minHeight: 44, padding: '8px 18px', fontWeight: 700 }}
              >
                <span>
                  {levelModal.isCampaignWin
                    ? 'NUOVA SFIDA RANDOM'
                    : `LIVELLO ${levelModal.completedLevel + 1}`}
                </span>
                <ChevronRight size={17} />
              </button>
            </div>
          )}
        </div>
      </div>
    </ArcadeStage>
  );
}
