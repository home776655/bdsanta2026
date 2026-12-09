import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronRight, RotateCcw, Sparkles, Star, Trophy, Volume2, VolumeX } from 'lucide-react';
import { ArcadeStage } from '../../components/ArcadeStage';
import { JogWheel } from '../../components/JogWheel';
import { applyJog, JOG_DEFAULTS, smoothSpeed } from '../../components/jogMath';
import type { JogAccelOptions } from '../../components/jogMath';
import { pollPrimaryGamepad } from '../../hooks/useGamepad';
import { ChiptuneSynth } from '../../utils/chiptune';
import { isGlobalAudioMuted, subscribeGlobalAudioMuted } from '../../utils/audioSettings';
import { safeGetJson, safeSetJson } from '../../utils/storage';
import {
  closeness,
  heatColor,
  mergeBest,
  starsFromTime,
  stepLockTimer,
  thresholdForLevel,
  LOCK_HOLD_SEC,
  STAR_TIMES_SEC,
} from './phaseLockLogic';
import type { BestRecord, LockTimerState } from './phaseLockLogic';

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
    subtitle: 'Allinea AMP e FASE: trascina l’onda o usa la rotella.',
    varyFreq: false,
    hasHarmonic2: false,
    hasHarmonic3: false,
    drifting: false,
  },
  {
    level: 2,
    title: 'Cambio Frequenza',
    subtitle: 'Ora anche la FREQ. Il segnale non perdona.',
    varyFreq: true,
    hasHarmonic2: false,
    hasHarmonic3: false,
    drifting: false,
  },
  {
    level: 3,
    title: 'Doppia Armonica',
    subtitle: 'Arriva la 2ª armonica: domala con HARM.',
    varyFreq: true,
    hasHarmonic2: true,
    hasHarmonic3: false,
    drifting: false,
  },
  {
    level: 4,
    title: 'Deriva Termica',
    subtitle: 'Il target deriva col calore, come il caffè in riunione.',
    varyFreq: true,
    hasHarmonic2: true,
    hasHarmonic3: false,
    drifting: true,
  },
  {
    level: 5,
    title: 'Master Harmonic Lock',
    subtitle: 'H1+H2+H3 in deriva: solo tu e il banco.',
    varyFreq: true,
    hasHarmonic2: true,
    hasHarmonic3: true,
    drifting: true,
  },
];

const SAMPLE_COUNT = 240;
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


type ParamKey = 'amp' | 'freq' | 'phaseDeg' | 'harmonic';

interface ParamDef {
  key: ParamKey;
  chip: string;
  min: number;
  max: number;
  wrap: boolean;
  far: number;
  accent: string;
  fmt: (v: number) => string;
}

const PARAMS: readonly ParamDef[] = [
  { key: 'amp', chip: 'AMP', min: 0.25, max: 1.05, wrap: false, far: 0.45, accent: '#00E6FF', fmt: (v) => `${Math.round(v * 100)}%` },
  { key: 'freq', chip: 'FREQ', min: 0.8, max: 3.2, wrap: false, far: 0.7, accent: '#D4AF37', fmt: (v) => `${v.toFixed(2)}×` },
  { key: 'phaseDeg', chip: 'FASE', min: -180, max: 180, wrap: true, far: 120, accent: '#00E6FF', fmt: (v) => `${Math.round(v) > 0 ? '+' : ''}${Math.round(v)}°` },
  { key: 'harmonic', chip: 'HARM', min: 0, max: 0.5, wrap: false, far: 0.3, accent: '#D4AF37', fmt: (v) => `${Math.round(v * 100)}%` },
];

function availableParams(def: LevelDef): readonly ParamDef[] {
  return PARAMS.filter((p) => (p.key === 'freq' ? def.varyFreq : p.key === 'harmonic' ? def.hasHarmonic2 : true));
}

const CRT_PHASE_OPTS: JogAccelOptions = { ...JOG_DEFAULTS, base: 0.0012, maxMult: 8 };
const CRT_AMP_OPTS: JogAccelOptions = { ...JOG_DEFAULTS, base: 0.002, maxMult: 8 };
const BEST_KEY = 'phaselock:best';

interface Layers {
  key: string;
  bg: HTMLCanvasElement;
  overlay: HTMLCanvasElement;
  phos: HTMLCanvasElement;
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/* Static CRT layers, drawn once per size: bg (glass, graticule with minor ticks) and overlay (scanlines, vignette, reflection). */
function buildLayers(width: number, height: number, dpr: number): Layers {
  const pw = Math.round(width * dpr);
  const ph = Math.round(height * dpr);
  const bg = makeCanvas(pw, ph);
  const overlay = makeCanvas(pw, ph);
  const phos = makeCanvas(pw, ph);
  const cx = width * 0.5;
  const cy = height * 0.5;

  const b = bg.getContext('2d');
  if (b) {
    b.scale(dpr, dpr);
    const g = b.createRadialGradient(cx, cy * 0.92, 20, cx, cy, width * 0.78);
    g.addColorStop(0, '#0C2236');
    g.addColorStop(0.55, '#06101C');
    g.addColorStop(1, '#02060C');
    b.fillStyle = g;
    b.fillRect(0, 0, width, height);

    b.lineWidth = 1;
    b.strokeStyle = 'rgba(56, 189, 248, 0.16)';
    b.beginPath();
    for (let gx = 1; gx < 10; gx += 1) {
      const x = Math.round((gx / 10) * width) + 0.5;
      b.moveTo(x, 0);
      b.lineTo(x, height);
    }
    for (let gy = 1; gy < 8; gy += 1) {
      const y = Math.round((gy / 8) * height) + 0.5;
      b.moveTo(0, y);
      b.lineTo(width, y);
    }
    b.stroke();

    // centre axes + minor ticks (5 per division)
    b.strokeStyle = 'rgba(212, 175, 55, 0.4)';
    b.beginPath();
    b.moveTo(0, cy);
    b.lineTo(width, cy);
    b.moveTo(cx, 0);
    b.lineTo(cx, height);
    for (let t = 1; t < 50; t += 1) {
      const tx = (t / 50) * width;
      const tick = t % 5 === 0 ? 5 : 2.5;
      b.moveTo(tx, cy - tick);
      b.lineTo(tx, cy + tick);
    }
    for (let t = 1; t < 40; t += 1) {
      const ty = (t / 40) * height;
      const tick = t % 5 === 0 ? 5 : 2.5;
      b.moveTo(cx - tick, ty);
      b.lineTo(cx + tick, ty);
    }
    b.stroke();

    // trigger level arrow
    b.fillStyle = '#F6E29C';
    b.beginPath();
    b.moveTo(width - 2, cy - 5);
    b.lineTo(width - 10, cy);
    b.lineTo(width - 2, cy + 5);
    b.closePath();
    b.fill();
  }

  const o = overlay.getContext('2d');
  if (o) {
    o.scale(dpr, dpr);
    // scanlines
    o.fillStyle = 'rgba(0, 0, 0, 0.16)';
    for (let sy = 0; sy < height; sy += 3) o.fillRect(0, sy, width, 1);
    // vignette
    const v = o.createRadialGradient(cx, cy, Math.min(width, height) * 0.3, cx, cy, Math.max(width, height) * 0.78);
    v.addColorStop(0, 'rgba(0, 0, 0, 0)');
    v.addColorStop(1, 'rgba(0, 0, 0, 0.55)');
    o.fillStyle = v;
    o.fillRect(0, 0, width, height);
    // glass reflection
    const s = o.createLinearGradient(0, 0, width * 0.7, height * 0.8);
    s.addColorStop(0, 'rgba(226, 244, 255, 0.11)');
    s.addColorStop(0.22, 'rgba(255, 255, 255, 0.025)');
    s.addColorStop(0.3, 'rgba(255, 255, 255, 0)');
    o.fillStyle = s;
    o.beginPath();
    o.moveTo(0, 0);
    o.lineTo(width * 0.85, 0);
    o.quadraticCurveTo(width * 0.35, height * 0.18, 0, height * 0.55);
    o.closePath();
    o.fill();
    o.strokeStyle = 'rgba(226, 232, 240, 0.14)';
    o.lineWidth = 1;
    o.strokeRect(3.5, 3.5, width - 7, height - 7);
  }

  return { key: `${pw}x${ph}`, bg, overlay, phos };
}

function strokeWave(ctx: CanvasRenderingContext2D, ys: number[], width: number): void {
  ctx.beginPath();
  for (let i = 0; i < ys.length; i += 1) {
    const x = (i / (ys.length - 1)) * width;
    if (i === 0) ctx.moveTo(x, ys[i]);
    else ctx.lineTo(x, ys[i]);
  }
  ctx.stroke();
}

function playLockChord(ctx: AudioContext): void {
  // C major add9 (C5 E5 G5 D6), soft attack, clean decay
  const freqs = [523.25, 659.25, 783.99, 1174.66];
  const t = ctx.currentTime + 0.02;
  freqs.forEach((f, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = i === 3 ? 'sine' : 'triangle';
    osc.frequency.value = f;
    const peak = i === 3 ? 0.035 : 0.06;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(peak, t + 0.04 + i * 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t + i * 0.03);
    osc.stop(t + 1.7);
  });
}

function stepUser(u: UserState, def: ParamDef, delta: number): UserState {
  const cur = def.key === 'phaseDeg' ? u.phaseDeg : def.key === 'amp' ? u.amp : def.key === 'freq' ? u.freq : u.harmonic;
  const span = def.max - def.min;
  const n = cur + delta;
  const next = def.wrap ? def.min + ((((n - def.min) % span) + span) % span) : clamp(n, def.min, def.max);
  return { ...u, [def.key]: next };
}

interface UserState {
  freq: number;
  phaseDeg: number;
  amp: number;
  harmonic: number;
}

interface LevelEnd {
  completedLevel: number;
  gained: number;
  accuracy: number;
  isCampaignWin: boolean;
  stars: number;
  timeSec: number;
  best: BestRecord;
  newBest: boolean;
}

export function PhaseLockGame() {
  const [stage, setStage] = useState(() => generateRandomStage(1));
  const [user, setUser] = useState<UserState>(stage.initialUser);
  const { freq: userFreq, phaseDeg: userPhaseDeg, amp: userAmp, harmonic: userHarmonic } = user;

  const [paused, setPaused] = useState<boolean>(true); // held until the intro START
  const [isDraggingWave, setIsDraggingWave] = useState<boolean>(false);
  const [score, setScore] = useState<number>(0);
  const [combo, setCombo] = useState<number>(1);
  const [localAudioOn, setLocalAudioOn] = useState<boolean>(true);
  const [globalMuted, setGlobalMuted] = useState<boolean>(() => isGlobalAudioMuted());
  const [correlationPct, setCorrelationPct] = useState<number>(0);
  const [heat, setHeat] = useState<number[]>([0, 0, 0, 0]);
  const [selected, setSelected] = useState<ParamKey>('phaseDeg');
  const [levelModal, setLevelModal] = useState<LevelEnd | null>(null);

  const levelDef = LEVELS[stage.target.level - 1];
  const threshold = thresholdForLevel(stage.target.level);
  const avail = availableParams(levelDef);
  const selDef = avail.find((p) => p.key === selected) ?? avail[0];
  const audioActive = localAudioOn && !globalMuted;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef<{ width: number; height: number }>({ width: 520, height: 260 });
  const layersRef = useRef<Layers | null>(null);
  const clearPhosRef = useRef<boolean>(false);

  const sfxRef = useRef<ChiptuneSynth | null>(null);
  const harmonicAudioRef = useRef<HarmonicAudioNodes | null>(null);
  const simElapsedRef = useRef<number>(0);
  const levelStartRef = useRef<number>(0);
  const scrollPhaseRef = useRef<number>(0);
  const lockAnimTimerRef = useRef<number>(0);
  const lockTimerRef = useRef<LockTimerState>({ progress: 0, locked: false });
  const modalDelayTimerRef = useRef<number | null>(null);

  const particlesRef = useRef<BurstParticle[]>([]);
  const dragRef = useRef<{ id: number; x: number; y: number; t: number; sx: number; sy: number } | null>(null);
  const lockFrozenRef = useRef<boolean>(false);
  const onLockRef = useRef<(corr: number) => void>(() => {});
  const selRef = useRef<ParamDef>(selDef);
  const availRef = useRef<readonly ParamDef[]>(avail);
  const prevPadRef = useRef({ up: false, down: false });

  const liveRef = useRef({
    target: stage.target,
    userFreq,
    userPhaseDeg,
    userAmp,
    userHarmonic,
    audioActive,
    paused,
    correlationPct,
    modalOpen: false,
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
    modalOpen: levelModal !== null,
  };
  selRef.current = selDef;
  availRef.current = avail;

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
      const width = Math.max(200, Math.floor(el.clientWidth));
      const height = Math.max(100, Math.floor(el.clientHeight));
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
      const thr = thresholdForLevel(cur.target.level);
      if (!cur.paused) {
        if (!lockFrozenRef.current) {
          simElapsedRef.current += dtSec;
          scrollPhaseRef.current += dtSec * 1.18;
        } else {
          lockAnimTimerRef.current = Math.min(3, lockAnimTimerRef.current + dtSec);
        }
      }

      // Gamepad: stick/d-pad X adjusts the selected parameter, up/down changes the parameter.
      if (!cur.paused && !lockFrozenRef.current && !cur.modalOpen) {
        const gp = pollPrimaryGamepad();
        if (gp.connected) {
          const def = selRef.current;
          if (Math.abs(gp.x) > 0) {
            const delta = Math.sign(gp.x) * gp.x * gp.x * 0.4 * dtSec * (def.max - def.min);
            setUser((u) => stepUser(u, def, delta));
          }
          const list = availRef.current;
          const idx = list.findIndex((p) => p.key === def.key);
          if (gp.down && !prevPadRef.current.down) setSelected(list[(idx + 1) % list.length].key);
          if (gp.up && !prevPadRef.current.up) setSelected(list[(idx - 1 + list.length) % list.length].key);
          prevPadRef.current = { up: gp.up, down: gp.down };
        }
      }

      const elapsedSec = simElapsedRef.current;
      const targetNow = computeTargetAtTime(cur.target, elapsedSec);

      let renderFreq = cur.userFreq;
      let renderPhaseDeg = cur.userPhaseDeg;
      let renderAmp = cur.userAmp;
      let renderHarmonic = cur.userHarmonic;
      let snap = 0;
      if (lockFrozenRef.current) {
        snap = clamp(lockAnimTimerRef.current * 3.2, 0, 1);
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

      // Auto-lock: similarity >= threshold for LOCK_HOLD_SEC
      if (!cur.paused && !cur.modalOpen && !lockFrozenRef.current) {
        lockTimerRef.current = stepLockTimer(lockTimerRef.current, corr, thr, dtSec);
        if (lockTimerRef.current.locked) onLockRef.current(corr);
      }

      if (nowMs - lastUiSyncMs >= 42) {
        lastUiSyncMs = nowMs;
        setCorrelationPct(corr);
        const r = (n: number) => Math.round(n * 50) / 50;
        setHeat([
          r(closeness(Math.abs(cur.userAmp - targetNow.amp), PARAMS[0].far)),
          r(closeness(Math.abs(cur.userFreq - targetNow.freq), PARAMS[1].far)),
          r(closeness(Math.abs(wrapDeg(cur.userPhaseDeg - targetNow.phaseDeg)), PARAMS[2].far)),
          r(closeness(Math.abs(cur.userHarmonic - cur.target.harmonic), PARAMS[3].far)),
        ]);
      }

      const nodes = harmonicAudioRef.current;
      if (nodes && cur.audioActive && !cur.paused && nodes.ctx.state === 'running') {
        const freqErr = cur.userFreq - targetNow.freq;
        const phaseDiffRad = (wrapDeg(cur.userPhaseDeg - targetNow.phaseDeg) * Math.PI) / 180;
        const ampErr = Math.abs(cur.userAmp - targetNow.amp);
        const harmErr = Math.abs(cur.userHarmonic - cur.target.harmonic);
        const lockedNow = corr >= thr || lockFrozenRef.current;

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
        }
        if (!layersRef.current || layersRef.current.key !== `${targetW}x${targetH}`) {
          layersRef.current = buildLayers(width, height, dpr);
        }
        const layers = layersRef.current;

        const ctx = canvas.getContext('2d');
        const pctx = layers.phos.getContext('2d');
        if (ctx && pctx) {
          const centerX = width * 0.5;
          const centerY = height * 0.5;
          const ampScale = height * 0.35;
          const scrollRad = scrollPhaseRef.current;
          const merged = lockFrozenRef.current && snap >= 0.98;
          const armed = lockTimerRef.current.progress > 0 || lockFrozenRef.current;

          const tPhase = (targetNow.phaseDeg * Math.PI) / 180;
          const uPhase = (renderPhaseDeg * Math.PI) / 180;
          const targetYs: number[] = [];
          const userYs: number[] = [];
          for (let i = 0; i <= SAMPLE_COUNT; i += 1) {
            const nx = i / SAMPLE_COUNT;
            targetYs.push(
              centerY -
                evalWave(nx, targetNow.freq, tPhase, targetNow.amp, cur.target.harmonic, cur.target.harmonic3Scale, scrollRad) *
                  ampScale,
            );
            userYs.push(
              centerY -
                evalWave(nx, renderFreq, uPhase, renderAmp, renderHarmonic, cur.target.harmonic3Scale, scrollRad) *
                  ampScale,
            );
          }

          // Phosphor persistence layer: fade previous frames, add the new trace.
          pctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          if (clearPhosRef.current) {
            pctx.clearRect(0, 0, width, height);
            clearPhosRef.current = false;
          }
          if (!cur.paused) {
            pctx.globalCompositeOperation = 'destination-out';
            pctx.fillStyle = `rgba(0, 0, 0, ${1 - Math.exp(-dtSec / 0.09)})`;
            pctx.fillRect(0, 0, width, height);
            pctx.globalCompositeOperation = 'source-over';
            pctx.lineJoin = 'round';
            pctx.shadowColor = merged ? '#10B981' : armed ? '#34D399' : '#D4AF37';
            pctx.shadowBlur = 12;
            pctx.strokeStyle = merged ? 'rgba(52, 211, 153, 0.55)' : armed ? 'rgba(110, 231, 183, 0.5)' : 'rgba(246, 226, 156, 0.5)';
            pctx.lineWidth = 4.5;
            strokeWave(pctx, userYs, width);
            pctx.shadowBlur = 0;
          }

          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.drawImage(layers.bg, 0, 0, width, height);

          // target: dashed ghost trace (fades out when the traces merge)
          if (!merged) {
            ctx.save();
            ctx.globalAlpha = 1 - snap;
            ctx.setLineDash([7, 5]);
            ctx.lineWidth = 1.6;
            ctx.strokeStyle = 'rgba(0, 230, 255, 0.85)';
            ctx.shadowColor = '#00E6FF';
            ctx.shadowBlur = 7;
            strokeWave(ctx, targetYs, width);
            ctx.restore();
          }

          ctx.drawImage(layers.phos, 0, 0, width, height);

          // user trace: bright core
          ctx.save();
          ctx.lineJoin = 'round';
          ctx.shadowColor = merged || armed ? '#10B981' : '#F6E29C';
          ctx.shadowBlur = 6;
          ctx.strokeStyle = merged ? '#D1FAE5' : armed ? '#BBF7D0' : '#FFF4C7';
          ctx.lineWidth = 1.9;
          strokeWave(ctx, userYs, width);
          ctx.restore();

          // lock flash + stamp
          if (lockFrozenRef.current) {
            const tAnim = lockAnimTimerRef.current;
            const flash = Math.max(0, 1 - tAnim / 0.6);
            if (flash > 0) {
              ctx.fillStyle = `rgba(16, 185, 129, ${flash * 0.34})`;
              ctx.fillRect(0, 0, width, height);
            }
            const ringP = clamp(tAnim / 0.9, 0, 1);
            if (ringP < 1) {
              ctx.save();
              ctx.globalAlpha = 1 - ringP;
              ctx.strokeStyle = '#34D399';
              ctx.shadowColor = '#10B981';
              ctx.shadowBlur = 14;
              ctx.lineWidth = 3;
              ctx.beginPath();
              ctx.ellipse(centerX, centerY, 20 + ringP * width * 0.5, 14 + ringP * height * 0.42, 0, 0, Math.PI * 2);
              ctx.stroke();
              ctx.restore();
            }
            if (tAnim > 0.12) {
              const sp = clamp((tAnim - 0.12) / 0.22, 0, 1);
              const sc = 1.7 - 0.7 * sp;
              ctx.save();
              ctx.translate(centerX, centerY);
              ctx.rotate(-0.12);
              ctx.scale(sc, sc);
              ctx.globalAlpha = sp;
              ctx.font = '900 30px JetBrains Mono, monospace';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              const tw = ctx.measureText('LOCKED').width;
              ctx.lineWidth = 3;
              ctx.strokeStyle = '#34D399';
              ctx.shadowColor = '#10B981';
              ctx.shadowBlur = 14;
              ctx.strokeRect(-tw / 2 - 14, -26, tw + 28, 52);
              ctx.fillStyle = '#ECFDF5';
              ctx.fillText('LOCKED', 0, 2);
              ctx.restore();
            }
          }

          // particles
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

          // glass: scanlines, vignette, reflection
          ctx.drawImage(layers.overlay, 0, 0, width, height);

          // readouts (>= 10px)
          ctx.save();
          ctx.font = '700 10px JetBrains Mono, monospace';
          ctx.textBaseline = 'alphabetic';
          ctx.textAlign = 'left';
          ctx.fillStyle = '#38BDF8';
          ctx.fillText(`CH1 REF ${targetNow.freq.toFixed(2)}× 500mV/div`, 11, 18);
          ctx.fillStyle = '#F6E29C';
          ctx.fillText(`CH2 DUT ${renderFreq.toFixed(2)}× ${Math.round(renderPhaseDeg)}° 500mV/div`, 11, 31);
          ctx.fillStyle = '#94A3B8';
          ctx.fillText(`M ${(targetNow.freq * 0.4545).toFixed(2)}ms/div`, 11, height - 10);
          ctx.textAlign = 'right';
          ctx.fillText('TRIG AUTO ↑ DC', width - 14, height - 10);

          const elapsedLevel = Math.max(0, simElapsedRef.current - levelStartRef.current);
          if (!lockFrozenRef.current) {
            const st = starsFromTime(cur.target.level, elapsedLevel);
            ctx.textAlign = 'center';
            ctx.fillStyle = st === 3 ? '#FCD34D' : st === 2 ? '#CBD5E1' : '#B45309';
            ctx.fillText(`${'★'.repeat(st)}${'☆'.repeat(3 - st)}  ${elapsedLevel.toFixed(0)}s`, centerX, height - 10);
          }

          // lock ring (top right)
          const ringX = width - 24;
          const ringY = 24;
          const prog = lockFrozenRef.current ? 1 : lockTimerRef.current.progress;
          ctx.textAlign = 'right';
          ctx.fillStyle = corr >= thr ? '#6EE7B7' : '#CBD5E1';
          ctx.fillText(`LOCK ≥${thr}%`, ringX - 20, ringY + 4);
          ctx.lineWidth = 3.5;
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
          ctx.beginPath();
          ctx.arc(ringX, ringY, 13, 0, Math.PI * 2);
          ctx.stroke();
          if (prog > 0) {
            ctx.strokeStyle = prog >= 1 ? '#10B981' : `hsl(${Math.round(45 + prog * 85)}, 85%, 55%)`;
            ctx.shadowColor = ctx.strokeStyle;
            ctx.shadowBlur = 8;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.arc(ringX, ringY, 13, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
            ctx.stroke();
            ctx.shadowBlur = 0;
          }
          ctx.textAlign = 'center';
          ctx.fillStyle = '#F8FAFC';
          ctx.fillText(`${Math.round(corr)}`, ringX, ringY + 3.5);
          ctx.restore();

          // outer bezel
          ctx.strokeStyle = lockFrozenRef.current ? 'rgba(52, 211, 153, 0.85)' : 'rgba(0, 230, 255, 0.4)';
          ctx.lineWidth = 2;
          ctx.strokeRect(1, 1, width - 2, height - 2);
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
    clearPhosRef.current = true;
    lockFrozenRef.current = false;
    lockAnimTimerRef.current = 0;
    lockTimerRef.current = { progress: 0, locked: false };
    levelStartRef.current = simElapsedRef.current;
    setStage(next);
    setUser(next.initialUser);
    setLevelModal(null);
  }, []);

  const performLock = useCallback(
    (currentCorr: number) => {
      if (lockFrozenRef.current) return;
      const curLevel = liveRef.current.target.level;
      const thr = thresholdForLevel(curLevel);
      lockFrozenRef.current = true;
      lockAnimTimerRef.current = 0;
      spawnBurst();

      // chord through the game's audio context; respects local + global mute
      const nodes = harmonicAudioRef.current;
      if (liveRef.current.audioActive && nodes && nodes.ctx.state === 'running') {
        try {
          playLockChord(nodes.ctx);
        } catch {
          // ignore audio errors
        }
      } else {
        sfxRef.current?.playLevelUp();
      }

      const timeSec = Math.max(0, simElapsedRef.current - levelStartRef.current);
      const stars = starsFromTime(curLevel, timeSec);
      const bestMap = safeGetJson<Record<string, BestRecord>>(BEST_KEY, {});
      const { record, newBest } = mergeBest(bestMap[String(curLevel)], timeSec, stars);
      safeSetJson(BEST_KEY, { ...bestMap, [String(curLevel)]: record });

      const gained = Math.round(120 * combo + (curLevel - 1) * 60 + (currentCorr - thr) * 15 + stars * 40);
      setScore((prev) => prev + gained);
      setCombo((prev) => Math.min(8, prev + 1));

      if (modalDelayTimerRef.current !== null) window.clearTimeout(modalDelayTimerRef.current);
      modalDelayTimerRef.current = window.setTimeout(() => {
        modalDelayTimerRef.current = null;
        setLevelModal({
          completedLevel: curLevel,
          gained,
          accuracy: currentCorr,
          isCampaignWin: curLevel >= LEVELS.length,
          stars,
          timeSec,
          best: record,
          newBest,
        });
      }, 1300);
    },
    [combo, spawnBurst],
  );
  onLockRef.current = performLock;

  // Keyboard: Left/Right adjust the selected parameter (Shift = x10), Up/Down or 1-4 select it.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (document.activeElement?.hasAttribute('data-jogwheel')) return;
      if (lockFrozenRef.current || liveRef.current.paused || liveRef.current.modalOpen) return;
      const list = availRef.current;
      const def = selRef.current;
      const idx = list.findIndex((p) => p.key === def.key);
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const step = ((def.max - def.min) / 100) * (e.shiftKey ? 10 : 1) * (e.key === 'ArrowRight' ? 1 : -1);
        setUser((u) => stepUser(u, def, step));
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const d = e.key === 'ArrowDown' ? 1 : -1;
        setSelected(list[(idx + d + list.length) % list.length].key);
      } else if (/^[1-4]$/.test(e.key)) {
        const p = list[Number(e.key) - 1];
        if (p) setSelected(p.key);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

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

  const handleRetry = useCallback(() => {
    if (!levelModal) return;
    setScore((prev) => Math.max(0, prev - levelModal.gained));
    setCombo(1);
    loadLevel(levelModal.completedLevel);
    sfxRef.current?.playBlip(false);
  }, [levelModal, loadLevel]);

  const isReady = correlationPct >= threshold;
  const userValueOf = (k: ParamKey): number =>
    k === 'amp' ? userAmp : k === 'freq' ? userFreq : k === 'phaseDeg' ? userPhaseDeg : userHarmonic;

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
      title={`LV ${stage.target.level}/${LEVELS.length} · ${levelDef.title}`}
    >
      <span style={{ color: '#A5F3FC' }}>LV{stage.target.level}/{LEVELS.length}</span>
      <span style={{ color: '#FCD34D' }}>{score}·x{combo}</span>
      <span style={{ color: isReady ? '#6EE7B7' : '#FCD34D' }}>{correlationPct.toFixed(0)}%</span>
    </div>
  );

  const locked = lockFrozenRef.current || levelModal !== null;

  const benchControls = (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        padding: '6px 8px 8px',
        borderRadius: 12,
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
          gridTemplateColumns: `repeat(${avail.length}, minmax(0, 1fr)) 40px`,
          gap: 6,
          alignItems: 'stretch',
        }}
      >
        {avail.map((p) => {
          const c = heat[PARAMS.findIndex((q) => q.key === p.key)] ?? 0;
          const isSel = p.key === selDef.key;
          const col = heatColor(c);
          return (
            <button
              key={p.key}
              type="button"
              className="mono"
              onClick={() => setSelected(p.key)}
              aria-pressed={isSel}
              aria-label={`Parametro ${p.chip}`}
              style={{
                minHeight: 44,
                padding: '4px 6px 5px',
                borderRadius: 10,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                alignItems: 'stretch',
                gap: 2,
                cursor: 'pointer',
                touchAction: 'manipulation',
                color: '#E2E8F0',
                background: isSel
                  ? 'linear-gradient(180deg, rgba(212, 175, 55, 0.26), rgba(11, 18, 32, 0.96))'
                  : 'linear-gradient(180deg, rgba(30, 41, 59, 0.9), rgba(11, 18, 32, 0.96))',
                border: isSel ? '1.5px solid #D4AF37' : '1.5px solid rgba(148, 163, 184, 0.3)',
                boxShadow: isSel ? '0 0 12px rgba(212, 175, 55, 0.4)' : 'none',
              }}
            >
              <span style={{ display: 'flex', justifyContent: 'space-between', gap: 4, fontSize: '0.62rem', fontWeight: 800, letterSpacing: '0.04em', color: isSel ? '#F6E29C' : '#94A3B8' }}>
                <span>{p.chip}</span>
              </span>
              <span style={{ fontSize: '0.74rem', fontWeight: 800, lineHeight: 1 }}>{p.fmt(userValueOf(p.key))}</span>
              <span
                aria-hidden
                data-heat={c}
                style={{ display: 'block', height: 4, borderRadius: 2, background: 'rgba(148, 163, 184, 0.2)', overflow: 'hidden' }}
              >
                <span
                  style={{
                    display: 'block',
                    height: '100%',
                    width: `${Math.max(6, c * 100)}%`,
                    background: col,
                    boxShadow: c > 0.9 ? `0 0 6px ${col}` : 'none',
                    transition: 'width 90ms linear, background 90ms linear',
                  }}
                />
              </span>
            </button>
          );
        })}
        <button
          type="button"
          className={`btn ${audioActive ? 'btn-primary' : 'btn-ghost'}`}
          onClick={() => setLocalAudioOn((prev) => !prev)}
          aria-pressed={audioActive}
          aria-label="Attiva o disattiva audio armonico"
          style={{ minHeight: 44, minWidth: 40, padding: 0, justifyContent: 'center' }}
        >
          {audioActive ? <Volume2 size={16} /> : <VolumeX size={16} />}
        </button>
      </div>

      <JogWheel
        label={selDef.chip}
        value={userValueOf(selDef.key)}
        min={selDef.min}
        max={selDef.max}
        wrap={selDef.wrap}
        accent={selDef.accent}
        format={selDef.fmt}
        disabled={paused || locked}
        onChange={(next) => {
          if (lockFrozenRef.current || liveRef.current.paused) return;
          const key = selRef.current.key;
          setUser((u) => ({ ...u, [key]: next }));
        }}
      />
    </div>
  );

  const stageStars = levelModal?.stars ?? 0;
  const tierTimes = levelModal ? STAR_TIMES_SEC[levelModal.completedLevel - 1] : null;

  return (
    <ArcadeStage
      title="Phase Lock"
      subtitle={`Oscilloscopio da Banco · ${levelDef.subtitle}`}
      tutorialHint={`Rotella: piano = fine, veloce = grosso. I LED dicono caldo/freddo. Il LOCK scatta da solo (${LOCK_HOLD_SEC.toFixed(0)} s sopra ${threshold}%).`}
      paused={paused}
      onTogglePause={() => setPaused((prev) => !prev)}
      onStart={() => setPaused(false)}
      onRestart={handleReset}
      hudTop={hudTop}
      overlayControls={benchControls}
    >
      <div
        style={{
          position: 'relative',
          width: '100%',
          flex: '1 1 0',
          minHeight: 0,
          padding: 6,
          borderRadius: 12,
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
        <div
          ref={containerRef}
          style={{
            position: 'relative',
            flex: '1 1 0',
            minHeight: 0,
            borderRadius: 10,
            overflow: 'hidden',
            background: '#02060C',
            border: '1.5px solid rgba(0, 230, 255, 0.34)',
            boxShadow: 'inset 0 0 28px rgba(0, 0, 0, 0.94), 0 0 16px rgba(0, 230, 255, 0.12)',
          }}
        >
          <canvas
            ref={canvasRef}
            style={{
              position: 'absolute',
              inset: 0,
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
              dragRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), sx: 0, sy: 0 };
              setIsDraggingWave(true);
            }}
            onPointerMove={(e) => {
              const d = dragRef.current;
              if (!d || d.id !== e.pointerId) return;
              e.preventDefault();
              const now = performance.now();
              const dt = Math.max(1, now - d.t);
              const dx = e.clientX - d.x;
              const dy = e.clientY - d.y;
              d.sx = smoothSpeed(d.sx, (Math.abs(dx) / dt) * 1000);
              d.sy = smoothSpeed(d.sy, (Math.abs(dy) / dt) * 1000);
              d.x = e.clientX;
              d.y = e.clientY;
              d.t = now;
              setUser((u) => ({
                ...u,
                phaseDeg: dx !== 0 ? applyJog(u.phaseDeg, dx, d.sx, -180, 180, true, CRT_PHASE_OPTS) : u.phaseDeg,
                amp: dy !== 0 ? applyJog(u.amp, -dy, d.sy, 0.25, 1.05, false, CRT_AMP_OPTS) : u.amp,
              }));
            }}
            onPointerUp={(e) => {
              if (dragRef.current?.id !== e.pointerId) return;
              dragRef.current = null;
              setIsDraggingWave(false);
            }}
            onPointerCancel={(e) => {
              if (dragRef.current?.id !== e.pointerId) return;
              dragRef.current = null;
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
              <span className="mono" style={{ fontSize: '1.1rem', fontWeight: 900, color: '#00E6FF', letterSpacing: '0.12em' }}>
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
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 10,
                background: 'rgba(3, 7, 14, 0.66)',
                backdropFilter: 'blur(3px)',
              }}
            >
              <div
                className="card-frame-legendary"
                data-testid="level-card"
                style={{ width: 'min(100%, 280px)', maxHeight: '100%' }}
              >
                <div
                  className="card-frame-inner"
                  style={{ alignItems: 'center', textAlign: 'center', gap: 6, padding: '10px 12px 12px' }}
                >
                  <span className="mono" style={{ fontSize: '0.66rem', letterSpacing: '0.14em', color: '#F6E29C' }}>
                    {levelModal.isCampaignWin ? 'CAMPAGNA COMPLETATA' : `LIVELLO ${levelModal.completedLevel}/${LEVELS.length}`}
                  </span>
                  <h3 className="collector-title" style={{ fontSize: '1rem', display: 'flex', alignItems: 'center', gap: 6 }}>
                    {levelModal.isCampaignWin ? <Trophy size={18} /> : <Sparkles size={16} />}
                    {LEVELS[levelModal.completedLevel - 1].title}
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
                    <div>TEMPO {levelModal.timeSec.toFixed(1)}s · PREC {levelModal.accuracy.toFixed(1)}%</div>
                    <div style={{ color: levelModal.newBest ? '#6EE7B7' : '#94A3B8' }}>
                      {levelModal.newBest ? 'NUOVO RECORD ' : 'RECORD '}
                      {levelModal.best.time.toFixed(1)}s
                      {tierTimes ? ` · ★★★ ≤${tierTimes[0]}s` : ''}
                    </div>
                  </div>
                  <p className="collector-tagline" style={{ fontSize: '0.72rem' }}>
                    {levelModal.stars === 3
                      ? 'Cristallino. Il tuo oscilloscopio è commosso.'
                      : levelModal.stars === 2
                        ? 'Buono. Il rumore di fondo ha ancora qualcosa da dire.'
                        : 'Agganciato. Con un po’ di terapia di gruppo.'}
                  </p>
                  <div style={{ display: 'flex', gap: 8, marginTop: 2, width: '100%' }}>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={handleRetry}
                      style={{ flex: 1, minHeight: 44, padding: '6px 10px', fontWeight: 700, justifyContent: 'center' }}
                    >
                      <RotateCcw size={15} />
                      <span>Riprova</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={handleNextLevel}
                      style={{ flex: 1.2, minHeight: 44, padding: '6px 10px', fontWeight: 700, justifyContent: 'center' }}
                    >
                      <span>{levelModal.isCampaignWin ? 'Da capo' : 'Avanti'}</span>
                      <ChevronRight size={16} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </ArcadeStage>
  );
}
