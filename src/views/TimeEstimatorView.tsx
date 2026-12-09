import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Dices,
  Layers,
  Mic,
  MicOff,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import {
  ANDREA_COMMENTS_BY_CATEGORY,
  FEATURED_TASKS,
  PREDEFINED_TASKS,
  REALITY_CHECK_CLOSERS,
  REALITY_CHECK_PHASES,
} from '../data/timeEstimatorData';
import {
  buildAndreaReaction,
  rollBdSoundDice,
  type AndreaReaction,
  type DiceRollResult,
  type DieFace,
  type ValidationStatus,
} from '../dsp/timeEstimatorEngine';
import { pickWithoutRecentRepeat } from '../utils/antiRepeat';
import {
  isGlobalAudioMuted,
  subscribeGlobalAudioMuted,
  toggleGlobalAudioMuted,
} from '../utils/audioSettings';

export interface TimeEstimatorViewProps {
  onBack: () => void;
}

/* -------------------------------------------------------------------------- */
/*  Minimal local SpeechRecognition typings (no external @types required)     */
/* -------------------------------------------------------------------------- */
interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  readonly length: number;
  readonly isFinal: boolean;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionResultListLike {
  readonly length: number;
  [index: number]: SpeechRecognitionResultLike;
}

interface SpeechRecognitionEventLike {
  readonly results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike {
  readonly error: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

interface WindowWithSpeech extends Window {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
}

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const w = window as WindowWithSpeech;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/* -------------------------------------------------------------------------- */
/*  Web Audio API Dice & Console SFX Synthesizer                              */
/* -------------------------------------------------------------------------- */
function useDiceAudioSfx() {
  const ctxRef = useRef<AudioContext | null>(null);

  const getContext = useCallback((): AudioContext | null => {
    if (isGlobalAudioMuted()) return null;
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctxRef.current) {
      ctxRef.current = new AudioCtx();
    }
    if (ctxRef.current.state === 'suspended') {
      ctxRef.current.resume().catch(() => {});
    }
    return ctxRef.current;
  }, []);

  useEffect(() => {
    return () => {
      if (ctxRef.current) {
        ctxRef.current.close().catch(() => {});
        ctxRef.current = null;
      }
    };
  }, []);

  const playKeyClick = useCallback(
    (pitchHz = 640) => {
      const ctx = getContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(pitchHz, now);
      osc.frequency.exponentialRampToValueAtTime(pitchHz * 0.45, now + 0.032);
      gain.gain.setValueAtTime(0.055, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.038);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.042);
    },
    [getContext],
  );

  const playDiceBounce = useCallback(
    (intensity = 0.8) => {
      const ctx = getContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const clamped = Math.max(0.18, Math.min(1, intensity));

      // 1. Short woody/acrylic transient clack (filtered noise burst)
      const sampleRate = ctx.sampleRate;
      const length = Math.floor(sampleRate * 0.035);
      const buffer = ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.24));
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1450 + Math.random() * 700, now);
      filter.Q.setValueAtTime(2.6, now);

      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.16 * clamped, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.036);

      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(ctx.destination);
      noise.start(now);

      // 2. Warm felt-table resonant thud
      const thud = ctx.createOscillator();
      const thudGain = ctx.createGain();
      thud.type = 'sine';
      const baseHz = 195 + Math.random() * 75;
      thud.frequency.setValueAtTime(baseHz, now);
      thud.frequency.exponentialRampToValueAtTime(baseHz * 0.42, now + 0.055);
      thudGain.gain.setValueAtTime(0.085 * clamped, now);
      thudGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
      thud.connect(thudGain);
      thudGain.connect(ctx.destination);
      thud.start(now);
      thud.stop(now + 0.065);

      // 3. Subtle champagne-gold bevel metallic tick
      const ping = ctx.createOscillator();
      const pingGain = ctx.createGain();
      ping.type = 'triangle';
      ping.frequency.setValueAtTime(2150 + Math.random() * 520, now);
      pingGain.gain.setValueAtTime(0.022 * clamped, now);
      pingGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);
      ping.connect(pingGain);
      pingGain.connect(ctx.destination);
      ping.start(now);
      ping.stop(now + 0.03);
    },
    [getContext],
  );

  const playDiceShake = useCallback(() => {
    playDiceBounce(0.45);
    window.setTimeout(() => playDiceBounce(0.6), 65);
    window.setTimeout(() => playDiceBounce(0.5), 135);
  }, [playDiceBounce]);

  const playLockChime = useCallback(
    (variant: 'standard' | 'snake-eyes-tease' | 'snake-eyes-slam' | 'double-six') => {
      const ctx = getContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      if (variant === 'snake-eyes-tease') {
        const notes = [587.33, 880];
        notes.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          const start = now + idx * 0.06;
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, start);
          gain.gain.setValueAtTime(0.0001, start);
          gain.gain.linearRampToValueAtTime(0.065, start + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(start);
          osc.stop(start + 0.24);
        });
        return;
      }

      if (variant === 'snake-eyes-slam') {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(210, now);
        osc.frequency.exponentialRampToValueAtTime(88, now + 0.24);

        const lpf = ctx.createBiquadFilter();
        lpf.type = 'lowpass';
        lpf.frequency.setValueAtTime(680, now);

        gain.gain.setValueAtTime(0.085, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

        osc.connect(lpf);
        lpf.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.3);
        return;
      }

      const notes =
        variant === 'double-six'
          ? [440, 554.37, 659.25, 880]
          : [392.0, 523.25, 659.25];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const start = now + idx * 0.055;
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(0.072, start + 0.016);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.3);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.32);
      });
    },
    [getContext],
  );

  return {
    playKeyClick,
    playDiceShake,
    playDiceBounce,
    playLockChime,
  };
}

/* -------------------------------------------------------------------------- */
/*  3D Luxury Dice Physics & HTML5 Canvas Renderer (60fps)                    */
/* -------------------------------------------------------------------------- */
interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface DieFaceDef {
  value: DieFace;
  normal: Vec3;
  u: Vec3;
  v: Vec3;
}

const DIE_FACES: DieFaceDef[] = [
  { value: 1, normal: { x: 0, y: 1, z: 0 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 0, z: 1 } },
  { value: 6, normal: { x: 0, y: -1, z: 0 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 0, z: -1 } },
  { value: 2, normal: { x: 0, y: 0, z: 1 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 } },
  { value: 5, normal: { x: 0, y: 0, z: -1 }, u: { x: -1, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 } },
  { value: 3, normal: { x: 1, y: 0, z: 0 }, u: { x: 0, y: 0, z: -1 }, v: { x: 0, y: 1, z: 0 } },
  { value: 4, normal: { x: -1, y: 0, z: 0 }, u: { x: 0, y: 0, z: 1 }, v: { x: 0, y: 1, z: 0 } },
];

const PIP_OFFSET = 0.5;
const PIP_LAYOUTS: Record<DieFace, Array<[number, number]>> = {
  1: [[0, 0]],
  2: [
    [-PIP_OFFSET, -PIP_OFFSET],
    [PIP_OFFSET, PIP_OFFSET],
  ],
  3: [
    [-PIP_OFFSET, -PIP_OFFSET],
    [0, 0],
    [PIP_OFFSET, PIP_OFFSET],
  ],
  4: [
    [-PIP_OFFSET, -PIP_OFFSET],
    [PIP_OFFSET, -PIP_OFFSET],
    [-PIP_OFFSET, PIP_OFFSET],
    [PIP_OFFSET, PIP_OFFSET],
  ],
  5: [
    [-PIP_OFFSET, -PIP_OFFSET],
    [PIP_OFFSET, -PIP_OFFSET],
    [0, 0],
    [-PIP_OFFSET, PIP_OFFSET],
    [PIP_OFFSET, PIP_OFFSET],
  ],
  6: [
    [-PIP_OFFSET, -PIP_OFFSET],
    [PIP_OFFSET, -PIP_OFFSET],
    [-PIP_OFFSET, 0],
    [PIP_OFFSET, 0],
    [-PIP_OFFSET, PIP_OFFSET],
    [PIP_OFFSET, PIP_OFFSET],
  ],
};

function getTargetRotationForFace(face: DieFace): { rx: number; rz: number } {
  switch (face) {
    case 1:
      return { rx: 0, rz: 0 };
    case 6:
      return { rx: Math.PI, rz: 0 };
    case 2:
      return { rx: -Math.PI / 2, rz: 0 };
    case 5:
      return { rx: Math.PI / 2, rz: 0 };
    case 3:
      return { rx: 0, rz: Math.PI / 2 };
    case 4:
      return { rx: 0, rz: -Math.PI / 2 };
  }
}

/**
 * Applies R_y(ry) * R_x(rx) * R_z(rz) so ry rotates around world +Y
 * while (rx, rz) cleanly select which face sits on top (+Y).
 */
function rotateVec3(v: Vec3, rx: number, ry: number, rz: number): Vec3 {
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);
  const x1 = v.x * cz - v.y * sz;
  const y1 = v.x * sz + v.y * cz;
  const z1 = v.z;

  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const x2 = x1;
  const y2 = y1 * cx - z1 * sx;
  const z2 = y1 * sx + z1 * cx;

  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  return {
    x: x2 * cy + z2 * sy,
    y: y2,
    z: -x2 * sy + z2 * cy,
  };
}

function normalize3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

const KEY_LIGHT = normalize3({ x: 0.34, y: 0.92, z: 0.36 });
const RIM_LIGHT = normalize3({ x: -0.78, y: 0.36, z: -0.52 });

interface SparkParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  isCyan: boolean;
}

interface DieAnimConfig {
  startX: number;
  endX: number;
  startZ: number;
  endZ: number;
  startRx: number;
  endRx: number;
  startRy: number;
  endRy: number;
  startRz: number;
  endRz: number;
  bouncePhase: number;
  peakHeight: number;
  targetFace: DieFace;
}

interface DiceStageCanvasProps {
  die1: DieFace;
  die2: DieFace;
  rollTrigger: number;
  isRolling: boolean;
  isLocked: boolean;
  isDoubleSix: boolean;
  isSnakeEyes: boolean;
  onCanvasClick: () => void;
  onBounceSfx: (intensity: number) => void;
}

const ROLL_DURATION_MS = 1280;
const DIE_HALF_SIZE = 0.88;

function DiceStageCanvas({
  die1,
  die2,
  rollTrigger,
  isRolling,
  isLocked,
  isDoubleSix,
  isSnakeEyes,
  onCanvasClick,
  onBounceSfx,
}: DiceStageCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animRef = useRef<{
    active: boolean;
    startTime: number;
    dice: [DieAnimConfig, DieAnimConfig];
    bouncesFired: boolean[];
    sparks: SparkParticle[];
  }>({
    active: false,
    startTime: 0,
    dice: [
      {
        startX: -1.65,
        endX: -1.65,
        startZ: 0.05,
        endZ: 0.05,
        startRx: 0,
        endRx: 0,
        startRy: 0.32,
        endRy: 0.32,
        startRz: 0,
        endRz: 0,
        bouncePhase: 0,
        peakHeight: 2.3,
        targetFace: die1,
      },
      {
        startX: 1.65,
        endX: 1.65,
        startZ: -0.08,
        endZ: -0.08,
        startRx: -Math.PI / 2,
        endRx: -Math.PI / 2,
        startRy: -0.36,
        endRy: -0.36,
        startRz: 0,
        endRz: 0,
        bouncePhase: 0.06,
        peakHeight: 2.5,
        targetFace: die2,
      },
    ],
    bouncesFired: [false, false, false, false],
    sparks: [],
  });

  const bounceSfxRef = useRef(onBounceSfx);
  bounceSfxRef.current = onBounceSfx;

  const visualStateRef = useRef({ isLocked, isDoubleSix, isSnakeEyes });
  visualStateRef.current = { isLocked, isDoubleSix, isSnakeEyes };

  // Configure new roll trajectory whenever rollTrigger increments
  useEffect(() => {
    const t1 = getTargetRotationForFace(die1);
    const t2 = getTargetRotationForFace(die2);
    const yaw1 = 0.24 + (Math.random() - 0.5) * 0.45;
    const yaw2 = -0.28 + (Math.random() - 0.5) * 0.45;

    const spins = () => (Math.random() > 0.5 ? 1 : -1) * (2 + Math.floor(Math.random() * 2)) * Math.PI * 2;

    const d1: DieAnimConfig = {
      startX: -3.25 + (Math.random() - 0.5) * 0.4,
      endX: -1.55 + (Math.random() - 0.5) * 0.28,
      startZ: -1.9 + (Math.random() - 0.5) * 0.35,
      endZ: 0.14 + (Math.random() - 0.5) * 0.32,
      startRx: t1.rx + spins(),
      endRx: t1.rx,
      startRy: yaw1 + spins() * 0.5,
      endRy: yaw1,
      startRz: t1.rz + spins(),
      endRz: t1.rz,
      bouncePhase: 0,
      peakHeight: 2.45 + Math.random() * 0.35,
      targetFace: die1,
    };

    const d2: DieAnimConfig = {
      startX: 3.15 + (Math.random() - 0.5) * 0.4,
      endX: 1.55 + (Math.random() - 0.5) * 0.28,
      startZ: -2.1 + (Math.random() - 0.5) * 0.35,
      endZ: -0.06 + (Math.random() - 0.5) * 0.32,
      startRx: t2.rx + spins(),
      endRx: t2.rx,
      startRy: yaw2 + spins() * 0.5,
      endRy: yaw2,
      startRz: t2.rz + spins(),
      endRz: t2.rz,
      bouncePhase: 0.06,
      peakHeight: 2.65 + Math.random() * 0.35,
      targetFace: die2,
    };

    const reduced = prefersReducedMotion();
    animRef.current.dice = [d1, d2];
    animRef.current.bouncesFired = [false, false, false, false];
    animRef.current.sparks = [];

    if (rollTrigger === 0 || reduced) {
      animRef.current.active = false;
      animRef.current.startTime = 0;
    } else {
      animRef.current.active = true;
      animRef.current.startTime = performance.now();
    }
  }, [die1, die2, rollTrigger]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastFrameTime = performance.now();

    const spawnSparks = (wx: number, wz: number, count: number, cyanBias: boolean) => {
      for (let i = 0; i < count; i += 1) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 0.9 + Math.random() * 2.1;
        animRef.current.sparks.push({
          x: wx + (Math.random() - 0.5) * 0.4,
          y: 0.08,
          z: wz + (Math.random() - 0.5) * 0.4,
          vx: Math.cos(angle) * speed,
          vy: 1.4 + Math.random() * 2.0,
          vz: Math.sin(angle) * speed,
          life: 0,
          maxLife: 0.34 + Math.random() * 0.28,
          size: 1.8 + Math.random() * 2.6,
          isCyan: cyanBias ? Math.random() < 0.6 : Math.random() < 0.32,
        });
      }
    };

    // Bounce height curve with 3 damped impacts:
    // Impact 1 at u = 0.42, Impact 2 at u = 0.72, Impact 3 at u = 0.90, flat settle at 1.0
    const computeBounceY = (u: number, peak: number): number => {
      if (u <= 0) return DIE_HALF_SIZE + peak * 0.65;
      if (u >= 1) return DIE_HALF_SIZE;
      if (u < 0.42) {
        const p = u / 0.42;
        // Launch arc peaking around p=0.35 then dropping to 0 at p=1
        const arc = Math.max(0, 1 - Math.pow((p - 0.32) / 0.68, 2));
        return DIE_HALF_SIZE + peak * arc;
      }
      if (u < 0.72) {
        const p = (u - 0.42) / 0.3;
        return DIE_HALF_SIZE + peak * 0.36 * 4 * p * (1 - p);
      }
      if (u < 0.9) {
        const p = (u - 0.72) / 0.18;
        return DIE_HALF_SIZE + peak * 0.12 * 4 * p * (1 - p);
      }
      const p = (u - 0.9) / 0.1;
      return DIE_HALF_SIZE + peak * 0.03 * 4 * p * (1 - p);
    };

    const renderFrame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
      lastFrameTime = now;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(300, Math.round(rect.width));
      const height = Math.max(210, Math.round(rect.height));

      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      // Camera parameters (elevated studio view looking down at the felt table)
      const camPitch = 0.68;
      const cosP = Math.cos(camPitch);
      const sinP = Math.sin(camPitch);
      const camDist = 7.8;
      const focal = Math.min(width * 0.72, height * 1.48);
      const cx = width * 0.5;
      const cy = height * 0.56;

      const projectPoint = (p: Vec3): { sx: number; sy: number; depth: number; scale: number } => {
        // Rotate world point by -camPitch around X so camera looks down onto the table
        const yRot = p.y * cosP - p.z * sinP;
        const zRot = p.y * sinP + p.z * cosP;
        const depth = camDist - zRot;
        const scale = focal / Math.max(1.2, depth);
        return {
          sx: cx + p.x * scale,
          sy: cy - yRot * scale,
          depth,
          scale,
        };
      };

      // 1. Studio dark satin-metal/felt surface backdrop
      const bgGrad = ctx.createRadialGradient(
        cx,
        height * 0.34,
        18,
        cx,
        height * 0.54,
        Math.max(width, height) * 0.78,
      );
      bgGrad.addColorStop(0, '#1B2230');
      bgGrad.addColorStop(0.45, '#10151F');
      bgGrad.addColorStop(1, '#070A0F');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Warm overhead studio rim spotlight pool on the felt surface
      const spotGrad = ctx.createRadialGradient(
        cx,
        cy + 4,
        10,
        cx,
        cy + 4,
        width * 0.44,
      );
      if (visualStateRef.current.isDoubleSix && visualStateRef.current.isLocked) {
        spotGrad.addColorStop(0, 'rgba(212, 175, 55, 0.24)');
        spotGrad.addColorStop(0.55, 'rgba(212, 175, 55, 0.06)');
        spotGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      } else {
        spotGrad.addColorStop(0, 'rgba(212, 175, 55, 0.14)');
        spotGrad.addColorStop(0.45, 'rgba(0, 230, 255, 0.05)');
        spotGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      }
      ctx.fillStyle = spotGrad;
      ctx.fillRect(0, 0, width, height);

      // Subtle perspective studio table rings
      ctx.save();
      ctx.strokeStyle = 'rgba(212, 175, 55, 0.14)';
      ctx.lineWidth = 1;
      for (const radius of [2.5, 3.6]) {
        ctx.beginPath();
        const steps = 48;
        for (let i = 0; i <= steps; i += 1) {
          const a = (i / steps) * Math.PI * 2;
          const pt = projectPoint({
            x: Math.cos(a) * radius * 1.15,
            y: 0,
            z: Math.sin(a) * radius * 0.68,
          });
          if (i === 0) ctx.moveTo(pt.sx, pt.sy);
          else ctx.lineTo(pt.sx, pt.sy);
        }
        ctx.stroke();
      }
      ctx.restore();

      // Subtle engraved horizon line & studio telemetry watermark
      ctx.save();
      ctx.fillStyle = 'rgba(154, 168, 190, 0.22)';
      ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('BdSound 3D STUDIO DICE CORE // 2D6 → 2 SETTIMANE', cx, height - 12);
      ctx.restore();

      // 2. Compute current 3D state of both dice
      const anim = animRef.current;
      const idlePhase = now * 0.0018;
      const elapsed = anim.active ? now - anim.startTime : ROLL_DURATION_MS;
      const globalT = anim.active ? Math.min(1, elapsed / ROLL_DURATION_MS) : 1;

      if (anim.active && globalT >= 1) {
        anim.active = false;
      }

      const dieStates = anim.dice.map((cfg, idx) => {
        const localT = anim.active
          ? Math.min(1, Math.max(0, (globalT - cfg.bouncePhase) / (1 - cfg.bouncePhase)))
          : 1;

        // Smooth quintic ease-out for horizontal travel and rotation settle
        const easePos = 1 - Math.pow(1 - localT, 3);
        const easeRot = 1 - Math.pow(1 - localT, 4);

        const x = cfg.startX + (cfg.endX - cfg.startX) * easePos;
        const z = cfg.startZ + (cfg.endZ - cfg.startZ) * easePos;
        const idleLift =
          !anim.active && !prefersReducedMotion()
            ? Math.sin(idlePhase + idx * 1.4) * 0.035
            : 0;
        const y = anim.active
          ? computeBounceY(localT, cfg.peakHeight)
          : DIE_HALF_SIZE + Math.max(0, idleLift);

        const rx = cfg.startRx + (cfg.endRx - cfg.startRx) * easeRot;
        const ry = cfg.startRy + (cfg.endRy - cfg.startRy) * easeRot;
        const rz = cfg.startRz + (cfg.endRz - cfg.startRz) * easeRot;

        // Fire impact SFX & sparks on primary & secondary floor bounces
        if (anim.active) {
          const b1Index = idx * 2;
          const b2Index = idx * 2 + 1;
          if (!anim.bouncesFired[b1Index] && localT >= 0.42) {
            anim.bouncesFired[b1Index] = true;
            bounceSfxRef.current(0.92 - idx * 0.08);
            spawnSparks(x, z, 11, idx === 1);
          }
          if (!anim.bouncesFired[b2Index] && localT >= 0.72) {
            anim.bouncesFired[b2Index] = true;
            bounceSfxRef.current(0.48 - idx * 0.06);
            spawnSparks(x, z, 6, idx === 1);
          }
        }

        const centerProj = projectPoint({ x, y, z });
        return {
          idx,
          x,
          y,
          z,
          rx,
          ry,
          rz,
          targetFace: cfg.targetFace,
          depth: centerProj.depth,
        };
      });

      // 3. Render dynamic soft shadows on the felt table first
      for (const die of dieStates) {
        const heightAboveFloor = Math.max(0, die.y - DIE_HALF_SIZE);
        const shadowCenter = projectPoint({
          x: die.x + heightAboveFloor * 0.14,
          y: 0.01,
          z: die.z + heightAboveFloor * 0.12,
        });
        const rxShadow = (DIE_HALF_SIZE * 1.18 + heightAboveFloor * 0.22) * shadowCenter.scale;
        const ryShadow = rxShadow * 0.56;
        const shadowAlpha = Math.max(0.16, 0.62 - heightAboveFloor * 0.14);

        const shadowGrad = ctx.createRadialGradient(
          shadowCenter.sx,
          shadowCenter.sy,
          rxShadow * 0.12,
          shadowCenter.sx,
          shadowCenter.sy,
          rxShadow,
        );
        shadowGrad.addColorStop(0, `rgba(0, 0, 0, ${shadowAlpha.toFixed(3)})`);
        shadowGrad.addColorStop(0.65, `rgba(0, 0, 0, ${(shadowAlpha * 0.45).toFixed(3)})`);
        shadowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');

        ctx.save();
        ctx.translate(shadowCenter.sx, shadowCenter.sy);
        ctx.scale(1, ryShadow / rxShadow);
        ctx.fillStyle = shadowGrad;
        ctx.beginPath();
        ctx.arc(0, 0, rxShadow, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 4. Sort dice back-to-front by camera depth and render 3D cubes
      const sortedDice = [...dieStates].sort((a, b) => b.depth - a.depth);
      const camPos: Vec3 = { x: 0, y: camDist * sinP, z: camDist * cosP };

      for (const die of sortedDice) {
        const visibleFaces: Array<{
          face: DieFaceDef;
          worldNormal: Vec3;
          worldU: Vec3;
          worldV: Vec3;
          corners2D: Array<{ sx: number; sy: number }>;
          avgDepth: number;
        }> = [];

        for (const face of DIE_FACES) {
          const wn = rotateVec3(face.normal, die.rx, die.ry, die.rz);
          const wu = rotateVec3(face.u, die.rx, die.ry, die.rz);
          const wv = rotateVec3(face.v, die.rx, die.ry, die.rz);

          const faceCenterWorld: Vec3 = {
            x: die.x + wn.x * DIE_HALF_SIZE,
            y: die.y + wn.y * DIE_HALF_SIZE,
            z: die.z + wn.z * DIE_HALF_SIZE,
          };

          const toCam: Vec3 = {
            x: camPos.x - faceCenterWorld.x,
            y: camPos.y - faceCenterWorld.y,
            z: camPos.z - faceCenterWorld.z,
          };

          if (dot3(wn, toCam) <= 0.02) continue;

          const cornerSigns: Array<[number, number]> = [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
          ];
          const corners2D: Array<{ sx: number; sy: number }> = [];
          let depthSum = 0;

          for (const [su, sv] of cornerSigns) {
            const wp: Vec3 = {
              x: faceCenterWorld.x + (wu.x * su + wv.x * sv) * DIE_HALF_SIZE,
              y: faceCenterWorld.y + (wu.y * su + wv.y * sv) * DIE_HALF_SIZE,
              z: faceCenterWorld.z + (wu.z * su + wv.z * sv) * DIE_HALF_SIZE,
            };
            const pr = projectPoint(wp);
            corners2D.push({ sx: pr.sx, sy: pr.sy });
            depthSum += pr.depth;
          }

          visibleFaces.push({
            face,
            worldNormal: wn,
            worldU: wu,
            worldV: wv,
            corners2D,
            avgDepth: depthSum / 4,
          });
        }

        // Back-to-front face sorting
        visibleFaces.sort((a, b) => b.avgDepth - a.avgDepth);

        for (const vf of visibleFaces) {
          const keyDot = Math.max(0, dot3(vf.worldNormal, KEY_LIGHT));
          const rimDot = Math.max(0, dot3(vf.worldNormal, RIM_LIGHT));
          const isTopSettledFace =
            !anim.active &&
            visualStateRef.current.isLocked &&
            vf.face.value === die.targetFace;

          // Dark satin anthracite face gradient with warm overhead shading
          const baseLuma = Math.round(18 + keyDot * 28 + rimDot * 8);
          const rCol = baseLuma + (isTopSettledFace ? 6 : 2);
          const gCol = baseLuma + (isTopSettledFace ? 7 : 3);
          const bCol = baseLuma + (isTopSettledFace ? 12 : 9);

          const c0 = vf.corners2D[0];
          const c2 = vf.corners2D[2];
          const faceGrad = ctx.createLinearGradient(c0.sx, c0.sy, c2.sx, c2.sy);
          faceGrad.addColorStop(0, `rgb(${rCol + 12}, ${gCol + 12}, ${bCol + 16})`);
          faceGrad.addColorStop(0.55, `rgb(${rCol}, ${gCol}, ${bCol})`);
          faceGrad.addColorStop(1, `rgb(${Math.max(8, rCol - 10)}, ${Math.max(9, gCol - 10)}, ${Math.max(12, bCol - 8)})`);

          ctx.beginPath();
          ctx.moveTo(vf.corners2D[0].sx, vf.corners2D[0].sy);
          ctx.lineTo(vf.corners2D[1].sx, vf.corners2D[1].sy);
          ctx.lineTo(vf.corners2D[2].sx, vf.corners2D[2].sy);
          ctx.lineTo(vf.corners2D[3].sx, vf.corners2D[3].sy);
          ctx.closePath();

          ctx.fillStyle = faceGrad;
          ctx.fill();

          // Champagne-gold metallic bevel stroke
          const bevelAlpha = 0.42 + keyDot * 0.48 + (isTopSettledFace ? 0.1 : 0);
          ctx.lineWidth = isTopSettledFace ? 2.2 : 1.65;
          ctx.lineJoin = 'round';
          ctx.strokeStyle = isTopSettledFace
            ? `rgba(244, 210, 108, ${Math.min(1, bevelAlpha).toFixed(2)})`
            : `rgba(212, 175, 55, ${Math.min(0.88, bevelAlpha * 0.85).toFixed(2)})`;
          ctx.stroke();

          // Subtle cyan rim specular accent on angled edges
          if (rimDot > 0.25) {
            ctx.strokeStyle = `rgba(0, 230, 255, ${(rimDot * 0.28).toFixed(2)})`;
            ctx.lineWidth = 1;
            ctx.stroke();
          }

          // Render recessed glowing 3D perspective pips
          const pips = PIP_LAYOUTS[vf.face.value];
          const faceCenterWorld: Vec3 = {
            x: die.x + vf.worldNormal.x * (DIE_HALF_SIZE + 0.008),
            y: die.y + vf.worldNormal.y * (DIE_HALF_SIZE + 0.008),
            z: die.z + vf.worldNormal.z * (DIE_HALF_SIZE + 0.008),
          };
          const pipRadius3D = DIE_HALF_SIZE * 0.175;
          const isCyanDie = die.idx === 1;

          for (const [pu, pv] of pips) {
            const pipWorld: Vec3 = {
              x: faceCenterWorld.x + (vf.worldU.x * pu + vf.worldV.x * pv) * DIE_HALF_SIZE,
              y: faceCenterWorld.y + (vf.worldU.y * pu + vf.worldV.y * pv) * DIE_HALF_SIZE,
              z: faceCenterWorld.z + (vf.worldU.z * pu + vf.worldV.z * pv) * DIE_HALF_SIZE,
            };

            const pCenter = projectPoint(pipWorld);
            const pRight = projectPoint({
              x: pipWorld.x + vf.worldU.x * pipRadius3D,
              y: pipWorld.y + vf.worldU.y * pipRadius3D,
              z: pipWorld.z + vf.worldU.z * pipRadius3D,
            });
            const pUp = projectPoint({
              x: pipWorld.x + vf.worldV.x * pipRadius3D,
              y: pipWorld.y + vf.worldV.y * pipRadius3D,
              z: pipWorld.z + vf.worldV.z * pipRadius3D,
            });

            // Affine 2D transform mapping unit circle -> perspective pip ellipse
            const a = pRight.sx - pCenter.sx;
            const b = pRight.sy - pCenter.sy;
            const c = pUp.sx - pCenter.sx;
            const d = pUp.sy - pCenter.sy;

            ctx.save();
            ctx.transform(a, b, c, d, pCenter.sx, pCenter.sy);

            // Recessed dark bevel ring
            ctx.beginPath();
            ctx.arc(0, 0, 1.18, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(5, 7, 11, 0.88)';
            ctx.fill();

            // Glowing metallic pip fill (champagne gold on die 1, luminous cyan-gold on die 2)
            const pipGrad = ctx.createRadialGradient(-0.22, -0.22, 0.08, 0, 0, 1.0);
            if (isCyanDie) {
              pipGrad.addColorStop(0, '#E8FFFF');
              pipGrad.addColorStop(0.45, '#38E8FF');
              pipGrad.addColorStop(1, '#0891B2');
            } else {
              pipGrad.addColorStop(0, '#FFF5C4');
              pipGrad.addColorStop(0.45, '#F0C64E');
              pipGrad.addColorStop(1, '#A67C1E');
            }

            ctx.beginPath();
            ctx.arc(0, 0, 0.96, 0, Math.PI * 2);
            ctx.fillStyle = pipGrad;
            ctx.fill();

            // Subtle specular highlight inside pip
            ctx.beginPath();
            ctx.arc(-0.28, -0.28, 0.28, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
            ctx.fill();

            ctx.restore();
          }
        }
      }

      // 5. Update & draw impact spark/dust bursts
      const nextSparks: SparkParticle[] = [];
      for (const sp of anim.sparks) {
        sp.life += dt;
        if (sp.life >= sp.maxLife) continue;
        sp.vy -= 7.8 * dt;
        sp.x += sp.vx * dt;
        sp.y = Math.max(0.02, sp.y + sp.vy * dt);
        sp.z += sp.vz * dt;

        const alpha = 1 - sp.life / sp.maxLife;
        const pr = projectPoint({ x: sp.x, y: sp.y, z: sp.z });
        ctx.save();
        ctx.fillStyle = sp.isCyan
          ? `rgba(0, 230, 255, ${(alpha * 0.85).toFixed(2)})`
          : `rgba(244, 210, 108, ${(alpha * 0.9).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(pr.sx, pr.sy, sp.size * (0.5 + alpha * 0.6), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        nextSparks.push(sp);
      }
      anim.sparks = nextSparks;

      ctx.restore();
      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div
      className={`te-dice-stage ${isRolling ? 'is-rolling' : ''} ${
        isDoubleSix && isLocked ? 'is-double-six' : ''
      } ${isSnakeEyes && isLocked ? 'is-snake-eyes' : ''}`}
      onClick={onCanvasClick}
      role="button"
      tabIndex={0}
      aria-label="Lancia i dadi BdSound cliccando sul tavolo 3D"
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onCanvasClick();
        }
      }}
    >
      <canvas ref={canvasRef} className="te-dice-canvas" />
      <span className="te-stage-hint">
        {isRolling ? 'Lancio in corso...' : 'Tocca i dadi per rilanciare'}
      </span>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Status badge palette helper                                               */
/* -------------------------------------------------------------------------- */
function getStatusBadgeStyle(status: ValidationStatus): {
  color: string;
  bg: string;
  border: string;
} {
  switch (status) {
    case 'Physics Violation Detected':
      return {
        color: '#C084FC',
        bg: 'rgba(168, 85, 247, 0.16)',
        border: 'rgba(168, 85, 247, 0.45)',
      };
    case 'Missing Requirements':
      return {
        color: '#F87171',
        bg: 'rgba(239, 68, 68, 0.15)',
        border: 'rgba(239, 68, 68, 0.44)',
      };
    case 'Complexity Underestimated':
      return {
        color: '#FB923C',
        bg: 'rgba(249, 115, 22, 0.15)',
        border: 'rgba(249, 115, 22, 0.44)',
      };
    case 'Requires Technical Review':
      return {
        color: '#00E6FF',
        bg: 'rgba(0, 230, 255, 0.13)',
        border: 'rgba(0, 230, 255, 0.4)',
      };
    case 'Estimate Not Validated':
      return {
        color: '#D4AF37',
        bg: 'rgba(212, 175, 55, 0.15)',
        border: 'rgba(212, 175, 55, 0.44)',
      };
    case 'Further Analysis Required':
    default:
      return {
        color: '#FBBF24',
        bg: 'rgba(245, 158, 11, 0.14)',
        border: 'rgba(245, 158, 11, 0.42)',
      };
  }
}

/* -------------------------------------------------------------------------- */
/*  Main View Component                                                       */
/* -------------------------------------------------------------------------- */
export function TimeEstimatorView({ onBack }: TimeEstimatorViewProps) {
  const [taskText, setTaskText] = useState<string>(PREDEFINED_TASKS[0].title);
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    PREDEFINED_TASKS[0].id,
  );

  // Dice & roll states
  const [rollTrigger, setRollTrigger] = useState<number>(0);
  const [isRolling, setIsRolling] = useState<boolean>(false);
  const [activeRoll, setActiveRoll] = useState<DiceRollResult | null>(null);
  const [displayDice, setDisplayDice] = useState<[DieFace, DieFace]>([4, 3]);
  const [telemetryText, setTelemetryText] = useState<string>('');
  const [snakeEyesPhase, setSnakeEyesPhase] = useState<'none' | 'tease' | 'slam'>(
    'none',
  );
  const [revealKey, setRevealKey] = useState<number>(0);

  // Andrea Reality Check state
  const [andreaReaction, setAndreaReaction] = useState<AndreaReaction | null>(null);
  const [andreaComment, setAndreaComment] = useState<string>('');
  const [showRealityCheck, setShowRealityCheck] = useState<boolean>(false);
  const [realityCloser, setRealityCloser] = useState<string>('');

  // Audio mute state
  const [muted, setMuted] = useState<boolean>(() => isGlobalAudioMuted());

  // Voice dictation state
  const speechSupported = useMemo(() => getSpeechRecognitionCtor() !== null, []);
  const [isListening, setIsListening] = useState<boolean>(false);
  const [speechError, setSpeechError] = useState<string>('');
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  const timersRef = useRef<number[]>([]);
  const sfx = useDiceAudioSfx();

  useEffect(() => {
    return subscribeGlobalAudioMuted(setMuted);
  }, []);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      clearTimers();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore cleanup errors
        }
        recognitionRef.current = null;
      }
    };
  }, [clearTimers]);

  const stopVoiceDictation = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
    }
    setIsListening(false);
  }, []);

  const handleToggleVoice = () => {
    if (!speechSupported || isRolling) return;
    setSpeechError('');

    if (isListening) {
      sfx.playKeyClick(460);
      stopVoiceDictation();
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;

    sfx.playKeyClick(780);
    try {
      const recognition = new Ctor();
      recognition.lang = 'it-IT';
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setIsListening(true);
      };

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        let transcript = '';
        for (let i = 0; i < event.results.length; i += 1) {
          const item = event.results[i];
          if (item && item[0]) {
            transcript += item[0].transcript;
          }
        }
        const cleaned = transcript.trim();
        if (cleaned) {
          setTaskText(cleaned);
          setSelectedPresetId('');
        }
      };

      recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
        setIsListening(false);
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setSpeechError('Permesso microfono negato dal browser.');
        } else if (event.error !== 'aborted' && event.error !== 'no-speech') {
          setSpeechError('Dettatura interrotta: riprova.');
        }
      };

      recognition.onend = () => {
        setIsListening(false);
        recognitionRef.current = null;
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setIsListening(false);
      setSpeechError('Impossibile avviare il microfono.');
    }
  };

  const handleToggleMute = () => {
    const nextMuted = toggleGlobalAudioMuted();
    setMuted(nextMuted);
    if (!nextMuted) {
      sfx.playKeyClick(740);
    }
  };

  const handleReset = () => {
    clearTimers();
    stopVoiceDictation();
    sfx.playKeyClick(420);
    setIsRolling(false);
    setActiveRoll(null);
    setAndreaReaction(null);
    setAndreaComment('');
    setTelemetryText('');
    setSnakeEyesPhase('none');
    setShowRealityCheck(false);
    setRealityCloser('');
    setSpeechError('');
    setTaskText(PREDEFINED_TASKS[0].title);
    setSelectedPresetId(PREDEFINED_TASKS[0].id);
  };

  const handleSelectTask = (taskId: string) => {
    const found = PREDEFINED_TASKS.find((t) => t.id === taskId);
    setSelectedPresetId(taskId);
    if (found) {
      sfx.playKeyClick(660);
      setTaskText(found.title);
      setSpeechError('');
    }
  };

  const handleRandomTask = () => {
    if (isRolling) return;
    const picked = pickWithoutRecentRepeat(PREDEFINED_TASKS, 'te-random-task');
    if (!picked) return;
    sfx.playKeyClick(780);
    setSelectedPresetId(picked.id);
    setTaskText(picked.title);
    setSpeechError('');
  };

  const finalizeRoll = useCallback(
    (roll: DiceRollResult, snapshotTask: string) => {
      const reaction = buildAndreaReaction(snapshotTask, roll);
      const pool = ANDREA_COMMENTS_BY_CATEGORY[reaction.commentCategory];
      const comment =
        pickWithoutRecentRepeat(pool, `te-andrea-${reaction.commentCategory}`)
          ?.text ?? pool[0].text;

      setActiveRoll(roll);
      setAndreaReaction(reaction);
      setAndreaComment(comment);
      setIsRolling(false);
      setRevealKey((k) => k + 1);

      if (roll.isSnakeEyes && !prefersReducedMotion()) {
        setSnakeEyesPhase('tease');
        setTelemetryText('ANOMALIA STATISTICA: 1 + 1 = 2...');
        sfx.playLockChime('snake-eyes-tease');

        const slamId = window.setTimeout(() => {
          setSnakeEyesPhase('slam');
          setTelemetryText('COSTANTE TEMPORALE BdSound RIPRISTINATA — 100% CONFIDENCE');
          sfx.playLockChime('snake-eyes-slam');
        }, 600);
        timersRef.current.push(slamId);
      } else if (roll.isSnakeEyes) {
        setSnakeEyesPhase('slam');
        setTelemetryText('COSTANTE TEMPORALE BdSound RIPRISTINATA — 100% CONFIDENCE');
        sfx.playLockChime('snake-eyes-slam');
      } else {
        setSnakeEyesPhase('none');
        setTelemetryText(
          roll.isDoubleSix
            ? 'DOPPIO SEI! RECORD STATISTICO — STIMA BLOCCATA'
            : 'STIMA BdSound BLOCCATA — 100% CONFIDENCE',
        );
        sfx.playLockChime(roll.isDoubleSix ? 'double-six' : 'standard');
      }
    },
    [sfx],
  );

  const handleRollDice = useCallback(() => {
    if (isRolling) return;
    clearTimers();
    stopVoiceDictation();

    const roll = rollBdSoundDice();
    const snapshotTask = taskText;
    setDisplayDice([roll.die1, roll.die2]);
    setRollTrigger((n) => n + 1);
    setSnakeEyesPhase('none');

    if (prefersReducedMotion()) {
      sfx.playDiceBounce(0.75);
      finalizeRoll(roll, snapshotTask);
      return;
    }

    setIsRolling(true);
    setActiveRoll(null);
    setTelemetryText('Lancio dadi BdSound...');
    sfx.playDiceShake();

    const t1 = window.setTimeout(() => {
      setTelemetryText(`Dadi: ${roll.die1} + ${roll.die2} = ${roll.sum}...`);
    }, 560);

    const t2 = window.setTimeout(() => {
      setTelemetryText('Conversione in costante temporale BdSound...');
    }, 940);

    const tFinish = window.setTimeout(() => {
      finalizeRoll(roll, snapshotTask);
    }, ROLL_DURATION_MS + 30);

    timersRef.current.push(t1, t2, tFinish);
  }, [clearTimers, finalizeRoll, isRolling, sfx, stopVoiceDictation, taskText]);

  const handleToggleRealityCheck = () => {
    sfx.playKeyClick(showRealityCheck ? 480 : 720);
    if (!showRealityCheck) {
      const closer =
        pickWithoutRecentRepeat(REALITY_CHECK_CLOSERS, 'te-reality-closer')
          ?.text ?? REALITY_CHECK_CLOSERS[0].text;
      setRealityCloser(closer);
    }
    setShowRealityCheck((prev) => !prev);
  };

  const statusStyle = andreaReaction
    ? getStatusBadgeStyle(andreaReaction.validationStatus)
    : null;

  const isLocked = Boolean(activeRoll && !isRolling);

  return (
    <div className="te-page">
      <style>{TIME_ESTIMATOR_CSS}</style>

      <div className="te-shell">
        {/* Top Console Bar */}
        <header className="te-topbar">
          <div className="te-topbar-left">
            <button
              type="button"
              className="te-nav-btn"
              onClick={() => {
                sfx.playKeyClick(440);
                onBack();
              }}
            >
              <ArrowLeft size={16} />
              <span>Home</span>
            </button>

            <div className="te-brand">
              <div className="te-brand-row">
                <Cpu size={16} className="te-brand-icon" />
                <h1 className="te-title">BdSound Time Estimator™</h1>
              </div>
              <p className="te-subtitle">
                Universal Dice-Driven Engineering Estimation Engine
              </p>
              <p className="te-slogan">
                “Qualsiasi numero esca sui dadi, il risultato è sempre lo stesso.”
              </p>
            </div>
          </div>

          <div className="te-topbar-actions">
            <button
              type="button"
              className={`te-icon-btn ${muted ? 'is-muted' : ''}`}
              onClick={handleToggleMute}
              aria-label={muted ? 'Attiva audio' : 'Disattiva audio'}
              title={muted ? 'Audio disattivato' : 'Audio attivo'}
            >
              {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
              <span>{muted ? 'Muted' : 'SFX On'}</span>
            </button>
            <button
              type="button"
              className="te-icon-btn"
              onClick={handleReset}
              title="Ripristina console"
            >
              <RotateCcw size={15} />
              <span>Reset</span>
            </button>
          </div>
        </header>

        {/* PRIMARY STUDIO HARDWARE CHASSIS */}
        <section
          className={`te-chassis ${
            activeRoll?.isDoubleSix ? 'te-chassis--gold' : ''
          }`}
          aria-label="BdSound Time Estimator Console"
        >
          <span className="te-screw te-screw--tl" aria-hidden="true" />
          <span className="te-screw te-screw--tr" aria-hidden="true" />
          <span className="te-screw te-screw--bl" aria-hidden="true" />
          <span className="te-screw te-screw--br" aria-hidden="true" />

          <div className="te-bezel-header">
            <span className="te-engraved-tag">
              PLUGIN 02 // BdSound DICE ESTIMATION CORE
            </span>
            <span className="te-status-led-group">
              <span
                className={`te-led ${isRolling ? 'is-pulsing' : 'is-ready'}`}
              />
              <span className="te-mono-xs">
                {isRolling ? 'ROLLING 2D6' : 'LOCKED TO 2W'}
              </span>
            </span>
          </div>

          {/* 1. TASK INPUT DECK (3 EFFORTLESS WAYS) */}
          <div className="te-section">
            <div className="te-section-head">
              <label htmlFor="te-task-input" className="te-section-label">
                01 // TASK DA STIMARE
              </label>
              <button
                type="button"
                className="te-tactile-btn te-tactile-btn--cyan"
                onClick={handleRandomTask}
                disabled={isRolling}
              >
                <Dices size={15} />
                <span>Task Casuale</span>
              </button>
            </div>

            {/* Manual input + Voice dictation mic button */}
            <div className="te-input-row">
              <div className="te-input-wrap">
                <input
                  id="te-task-input"
                  type="text"
                  className={`te-input ${isListening ? 'is-listening' : ''}`}
                  value={taskText}
                  onChange={(e) => {
                    setTaskText(e.target.value);
                    setSelectedPresetId('');
                    setSpeechError('');
                  }}
                  placeholder="Scrivi o detta un task BdSound (es. Nuova app con ICC)..."
                  disabled={isRolling}
                />
                {isListening && (
                  <span className="te-listening-pill" aria-live="polite">
                    <span className="te-listening-dot" />
                    In ascolto...
                  </span>
                )}
              </div>

              <button
                type="button"
                className={`te-mic-btn ${isListening ? 'is-listening' : ''} ${
                  !speechSupported ? 'is-unsupported' : ''
                }`}
                onClick={handleToggleVoice}
                disabled={!speechSupported || isRolling}
                aria-label={
                  !speechSupported
                    ? 'Dettatura vocale non supportata da questo browser'
                    : isListening
                      ? 'Ferma dettatura vocale'
                      : 'Detta il task a voce (italiano)'
                }
                title={
                  !speechSupported
                    ? 'Dettatura vocale non supportata da questo browser'
                    : isListening
                      ? 'Clicca per fermare la dettatura'
                      : 'Detta il task a voce (it-IT)'
                }
              >
                {speechSupported ? <Mic size={17} /> : <MicOff size={17} />}
                <span className="te-mic-label">
                  {isListening ? 'Stop' : 'Voce'}
                </span>
              </button>
            </div>

            {speechError && (
              <p className="te-speech-error" role="status">
                {speechError}
              </p>
            )}

            {/* Quick-pick chips */}
            <div className="te-chips-row" aria-label="Esempi rapidi BdSound">
              {FEATURED_TASKS.map((task) => {
                const isSelected = selectedPresetId === task.id;
                return (
                  <button
                    key={task.id}
                    type="button"
                    disabled={isRolling}
                    onClick={() => handleSelectTask(task.id)}
                    className={`te-chip ${isSelected ? 'is-active' : ''}`}
                  >
                    <span className="te-chip-cat">{task.category}</span>
                    <span>{task.chipLabel ?? task.title}</span>
                  </button>
                );
              })}
            </div>

            {/* Full 22-task dropdown */}
            <select
              aria-label="Scegli un task predefinito BdSound"
              className="te-select"
              value={selectedPresetId}
              onChange={(e) => handleSelectTask(e.target.value)}
              disabled={isRolling}
            >
              <option value="">
                — Oppure scegli tra tutti i {PREDEFINED_TASKS.length} task BdSound —
              </option>
              {PREDEFINED_TASKS.map((task) => (
                <option key={task.id} value={task.id}>
                  [{task.category}] {task.title}
                </option>
              ))}
            </select>
          </div>

          {/* 2. HIGH-CRAFT 3D DICE ARENA */}
          <div className="te-section">
            <div className="te-section-head">
              <span className="te-section-label">
                02 // STUDIO 3D DICE ROLLER (2D6)
              </span>
              <span className="te-mono-xs te-gold-text">
                {activeRoll && !isRolling
                  ? `USCITO: ${activeRoll.die1} + ${activeRoll.die2} = ${activeRoll.sum}`
                  : isRolling
                    ? 'FISICA 3D ATTIVA'
                    : 'PRONTO AL LANCIO'}
              </span>
            </div>

            <DiceStageCanvas
              die1={displayDice[0]}
              die2={displayDice[1]}
              rollTrigger={rollTrigger}
              isRolling={isRolling}
              isLocked={isLocked}
              isDoubleSix={Boolean(activeRoll?.isDoubleSix)}
              isSnakeEyes={Boolean(activeRoll?.isSnakeEyes)}
              onCanvasClick={handleRollDice}
              onBounceSfx={sfx.playDiceBounce}
            />

            <div className="te-action-row">
              <button
                type="button"
                className={`te-roll-btn ${isRolling ? 'is-busy' : ''}`}
                onClick={handleRollDice}
                disabled={isRolling}
              >
                <Dices size={20} />
                <span>
                  {isRolling ? 'LANCIO DADI IN CORSO...' : 'LANCIA I DADI'}
                </span>
              </button>
            </div>
          </div>

          {/* 3. GIANT ILLUMINATED SEGMENTED DISPLAY */}
          <div
            className={`te-oled ${
              snakeEyesPhase === 'tease'
                ? 'te-oled--tease'
                : activeRoll?.isDoubleSix && isLocked
                  ? 'te-oled--gold'
                  : ''
            }`}
            aria-live="polite"
          >
            <div className="te-oled-header">
              <span className="te-oled-label">STIMA UFFICIALE BdSound</span>
              <span className="te-oled-badge">
                {isRolling
                  ? 'TELEMETRIA LIVE'
                  : activeRoll
                    ? `CONFIDENCE: ${activeRoll.confidence}%`
                    : 'STANDBY'}
              </span>
            </div>

            {isRolling ? (
              <div className="te-calc-sequence">
                <div className="te-calc-msg">
                  {telemetryText || 'Lancio dadi BdSound...'}
                </div>
                <div className="te-progress-track">
                  <div className="te-progress-fill is-indeterminate" />
                </div>
                <div className="te-calc-meta">
                  <span>CONVERSIONE SCIENTIFICA IN CORSO</span>
                  <span>2D6 → BdSound</span>
                </div>
              </div>
            ) : activeRoll ? (
              <div key={revealKey} className="te-reveal-block">
                {snakeEyesPhase === 'tease' ? (
                  <>
                    <div className="te-estimate-readout is-five-min">
                      5 MINUTI?
                    </div>
                    <p className="te-conversion-line is-tease">
                      Dadi: 1 + 1 = 2 — Aspetta un secondo...
                    </p>
                  </>
                ) : (
                  <>
                    {snakeEyesPhase === 'slam' && (
                      <div className="te-snake-slam-tag">
                        NO, FACCIAMO 2 SETTIMANE
                      </div>
                    )}
                    <div
                      className={`te-estimate-readout is-two-weeks ${
                        snakeEyesPhase === 'slam' ? 'is-slam' : ''
                      }`}
                    >
                      {activeRoll.officialEstimate}
                    </div>

                    <div className="te-confidence-row">
                      <span className="te-confidence-pill">
                        <CheckCircle2 size={14} />
                        <span>CONFIDENCE: {activeRoll.confidence}%</span>
                      </span>
                      <span className="te-dice-sum-pill">
                        DADI: {activeRoll.die1} + {activeRoll.die2} ={' '}
                        {activeRoll.sum}
                      </span>
                    </div>

                    <p className="te-conversion-line">
                      {activeRoll.conversionNote}
                    </p>

                    {activeRoll.isDoubleSix && (
                      <div className="te-easter-banner is-double-six">
                        <Sparkles size={15} />
                        <span>
                          <strong>DOPPIO SEI!</strong> Record statistico sui
                          dadi (6 + 6 = 12) → comunque{' '}
                          <strong>2 SETTIMANE</strong>.
                        </span>
                      </div>
                    )}
                  </>
                )}
              </div>
            ) : (
              <div className="te-oled-idle">
                <div className="te-idle-segments">2 SETTIMANE?</div>
                <p className="te-idle-hint">
                  Scegli un task (o dettalo a voce) e premi{' '}
                  <strong>LANCIA I DADI</strong> per scoprire l’inevitabile
                  verdetto BdSound.
                </p>
              </div>
            )}
          </div>
        </section>

        {/* COMPACT ANDREA REALITY CHECK CARD (BELOW THE DICE) */}
        {activeRoll && andreaReaction && !isRolling && snakeEyesPhase !== 'tease' && (
          <section
            key={`andrea-${revealKey}`}
            className="te-andrea-card"
            aria-label="Andrea Reality Check"
          >
            <div className="te-andrea-header">
              <div className="te-andrea-title-group">
                <ShieldAlert size={18} className="te-andrea-icon" />
                <div>
                  <h2 className="te-andrea-title">ANDREA REALITY CHECK™</h2>
                  <p className="te-andrea-sub">
                    Audit ingegneristico indipendente contro i dadi BdSound
                  </p>
                </div>
              </div>

              {statusStyle && (
                <span
                  className="te-status-badge"
                  style={{
                    color: statusStyle.color,
                    background: statusStyle.bg,
                    borderColor: statusStyle.border,
                  }}
                >
                  {andreaReaction.validationStatus}
                </span>
              )}
            </div>

            {/* Non-repeating satirical Andrea comment */}
            <blockquote className="te-andrea-quote">
              <span className="te-quote-tag">ANDREA // COMMENTO LIVE</span>
              <p>“{andreaComment}”</p>
            </blockquote>

            {/* Detected complexity hints */}
            <div className="te-hints-row">
              {andreaReaction.detectedHints.map((hint) => (
                <span
                  key={hint.id}
                  className="te-hint-pill"
                  title={hint.detail}
                >
                  <AlertTriangle size={12} />
                  <span>{hint.label}</span>
                </span>
              ))}
            </div>

            {/* Compact critical notes + incremental tip */}
            <div className="te-andrea-grid">
              <div className="te-andrea-box">
                <h3 className="te-box-title">
                  <AlertTriangle size={14} />
                  <span>Cosa ignorano i dadi</span>
                </h3>
                <ul className="te-notes-list">
                  {andreaReaction.criticalNotes.slice(0, 3).map((note, idx) => (
                    <li key={idx}>{note}</li>
                  ))}
                </ul>
              </div>

              <div className="te-andrea-box te-andrea-box--tip">
                <h3 className="te-box-title">
                  <Wrench size={14} />
                  <span>Approccio incrementale suggerito</span>
                </h3>
                <p className="te-tip-text">{andreaReaction.constructiveTip}</p>
              </div>
            </div>

            {/* Expandable Reality Check Toggle */}
            <div className="te-reality-wrap">
              <button
                type="button"
                className={`te-reality-toggle ${showRealityCheck ? 'is-open' : ''}`}
                onClick={handleToggleRealityCheck}
                aria-expanded={showRealityCheck}
              >
                <span className="te-reality-toggle-left">
                  <Layers size={15} />
                  <span>
                    {showRealityCheck
                      ? 'Nascondi fasi reali (Reality Check)'
                      : 'Mostra Reality Check: le fasi nascoste dietro "2 SETTIMANE"'}
                  </span>
                </span>
                {showRealityCheck ? (
                  <ChevronUp size={16} />
                ) : (
                  <ChevronDown size={16} />
                )}
              </button>

              {showRealityCheck && (
                <div className="te-reality-panel">
                  <div className="te-reality-banner">
                    <span>Stima Dadi BdSound:</span>
                    <strong>2 SETTIMANE (immutabile)</strong>
                    <span className="te-reality-sep">•</span>
                    <span>Fasi ingegneristiche reali:</span>
                    <strong>{REALITY_CHECK_PHASES.length}</strong>
                  </div>

                  <ol className="te-phase-grid">
                    {REALITY_CHECK_PHASES.map((phase) => (
                      <li key={phase.id} className="te-phase-item">
                        <span className="te-phase-num">{phase.stepNumber}</span>
                        <div>
                          <div className="te-phase-title">{phase.title}</div>
                          <div className="te-phase-note">{phase.note}</div>
                        </div>
                      </li>
                    ))}
                  </ol>

                  {realityCloser && (
                    <div className="te-reality-closer">— {realityCloser}</div>
                  )}
                </div>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Scoped Console Styles (Dark Luxury Studio / BdSound Hardware Aesthetic)   */
/* -------------------------------------------------------------------------- */
const TIME_ESTIMATOR_CSS = `
.te-page {
  width: 100%;
  min-height: 100%;
  padding: 12px 10px 44px;
  color: #E8EEF7;
  font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}

.te-shell {
  max-width: 920px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.te-topbar {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
}

.te-topbar-left {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  flex-wrap: wrap;
}

.te-nav-btn,
.te-icon-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 13px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: linear-gradient(180deg, rgba(28, 34, 46, 0.92), rgba(16, 20, 29, 0.95));
  color: #DCE5F2;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.18s ease, transform 0.15s ease, color 0.18s ease;
}

.te-nav-btn:hover,
.te-icon-btn:hover {
  border-color: rgba(212, 175, 55, 0.55);
  color: #FFFFFF;
  transform: translateY(-1px);
}

.te-icon-btn.is-muted {
  color: #94A3B8;
  border-color: rgba(148, 163, 184, 0.25);
}

.te-topbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.te-brand {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.te-brand-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.te-brand-icon {
  color: #D4AF37;
  flex-shrink: 0;
}

.te-title {
  margin: 0;
  font-size: clamp(18px, 2.6vw, 23px);
  font-weight: 800;
  letter-spacing: 0.03em;
  background: linear-gradient(90deg, #F8E29B 0%, #D4AF37 52%, #00E6FF 100%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
}

.te-subtitle {
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #9FB0C7;
}

.te-slogan {
  margin: 2px 0 0;
  font-size: 12.5px;
  font-style: italic;
  color: rgba(212, 175, 55, 0.88);
}

/* Primary Hardware Chassis */
.te-chassis {
  position: relative;
  border-radius: 20px;
  padding: 22px 20px 22px;
  background:
    radial-gradient(120% 80% at 50% 0%, rgba(212, 175, 55, 0.07), transparent 55%),
    linear-gradient(180deg, #151A24 0%, #0E121A 100%);
  border: 1px solid rgba(212, 175, 55, 0.28);
  box-shadow:
    0 22px 54px rgba(0, 0, 0, 0.56),
    inset 0 1px 0 rgba(255, 255, 255, 0.08);
  display: flex;
  flex-direction: column;
  gap: 20px;
  transition: border-color 0.35s ease, box-shadow 0.35s ease;
}

.te-chassis--gold {
  border-color: rgba(244, 210, 108, 0.65);
  box-shadow:
    0 22px 56px rgba(0, 0, 0, 0.6),
    0 0 36px rgba(212, 175, 55, 0.18),
    inset 0 1px 0 rgba(255, 240, 180, 0.16);
}

.te-screw {
  position: absolute;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 35%, #5E687B, #1C212C 70%);
  border: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.8);
}
.te-screw--tl { top: 10px; left: 10px; }
.te-screw--tr { top: 10px; right: 10px; }
.te-screw--bl { bottom: 10px; left: 10px; }
.te-screw--br { bottom: 10px; right: 10px; }

.te-bezel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-bottom: 12px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
}

.te-engraved-tag {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.12em;
  color: rgba(186, 200, 222, 0.72);
}

.te-status-led-group {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.te-led {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #10B981;
  box-shadow: 0 0 8px rgba(16, 185, 129, 0.85);
}

.te-led.is-pulsing {
  background: #00E6FF;
  box-shadow: 0 0 10px rgba(0, 230, 255, 0.95);
  animation: tePulse 0.6s ease-in-out infinite;
}

.te-mono-xs {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: #9FB0C7;
}

.te-gold-text {
  color: #E7C45A;
}

.te-section {
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.te-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.te-section-label {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: #DCE5F2;
}

.te-tactile-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 9px;
  border: 1px solid rgba(0, 230, 255, 0.38);
  background: rgba(0, 230, 255, 0.1);
  color: #7CF3FF;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.18s ease, transform 0.14s ease, border-color 0.18s ease;
}

.te-tactile-btn:hover:not(:disabled) {
  background: rgba(0, 230, 255, 0.18);
  border-color: rgba(0, 230, 255, 0.7);
  transform: translateY(-1px);
}

.te-tactile-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* Task input + voice dictation */
.te-input-row {
  display: flex;
  align-items: stretch;
  gap: 9px;
}

.te-input-wrap {
  position: relative;
  flex: 1;
  min-width: 0;
}

.te-input,
.te-select {
  width: 100%;
  box-sizing: border-box;
  border-radius: 11px;
  border: 1px solid rgba(255, 255, 255, 0.13);
  background: rgba(7, 10, 16, 0.85);
  color: #F1F5FB;
  font-size: 14px;
  padding: 11px 14px;
  outline: none;
  transition: border-color 0.18s ease, box-shadow 0.18s ease;
}

.te-input:focus,
.te-select:focus {
  border-color: rgba(212, 175, 55, 0.65);
  box-shadow: 0 0 0 3px rgba(212, 175, 55, 0.12);
}

.te-input.is-listening {
  border-color: rgba(244, 63, 94, 0.72);
  box-shadow: 0 0 0 3px rgba(244, 63, 94, 0.15);
  padding-right: 112px;
}

.te-select {
  font-size: 13px;
  color: #CBD6E6;
  cursor: pointer;
}

.te-listening-pill {
  position: absolute;
  right: 10px;
  top: 50%;
  transform: translateY(-50%);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 9px;
  border-radius: 999px;
  background: rgba(244, 63, 94, 0.18);
  border: 1px solid rgba(244, 63, 94, 0.45);
  color: #FDA4AF;
  font-size: 11px;
  font-weight: 700;
  pointer-events: none;
}

.te-listening-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #FB7185;
  animation: tePulse 0.85s ease-in-out infinite;
}

.te-mic-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0 14px;
  border-radius: 11px;
  border: 1px solid rgba(212, 175, 55, 0.4);
  background: linear-gradient(180deg, rgba(36, 42, 56, 0.95), rgba(18, 22, 31, 0.98));
  color: #F0D27A;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.18s ease;
}

.te-mic-btn:hover:not(:disabled) {
  border-color: rgba(244, 210, 108, 0.8);
  color: #FFF4CA;
  transform: translateY(-1px);
}

.te-mic-btn.is-listening {
  border-color: rgba(244, 63, 94, 0.8);
  background: rgba(244, 63, 94, 0.22);
  color: #FFE4E6;
  box-shadow: 0 0 16px rgba(244, 63, 94, 0.3);
}

.te-mic-btn.is-unsupported,
.te-mic-btn:disabled {
  opacity: 0.42;
  cursor: not-allowed;
  border-color: rgba(148, 163, 184, 0.22);
  color: #94A3B8;
}

.te-speech-error {
  margin: 0;
  font-size: 12px;
  color: #FCA5A5;
}

/* Quick-pick chips */
.te-chips-row {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.te-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.11);
  background: rgba(22, 27, 38, 0.85);
  color: #C7D3E6;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.16s ease;
}

.te-chip:hover:not(:disabled) {
  border-color: rgba(212, 175, 55, 0.55);
  color: #FFFFFF;
  background: rgba(34, 41, 56, 0.95);
}

.te-chip.is-active {
  border-color: rgba(212, 175, 55, 0.8);
  background: rgba(212, 175, 55, 0.16);
  color: #FCE9A8;
}

.te-chip:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.te-chip-cat {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: 5px;
  background: rgba(0, 230, 255, 0.12);
  color: #67E8F9;
}

/* 3D Dice Studio Stage */
.te-dice-stage {
  position: relative;
  width: 100%;
  height: clamp(235px, 34vw, 300px);
  border-radius: 16px;
  overflow: hidden;
  border: 1px solid rgba(212, 175, 55, 0.3);
  background: #090C12;
  cursor: pointer;
  box-shadow:
    inset 0 0 38px rgba(0, 0, 0, 0.72),
    0 10px 26px rgba(0, 0, 0, 0.42);
  transition: border-color 0.25s ease, box-shadow 0.25s ease;
}

.te-dice-stage:hover {
  border-color: rgba(244, 210, 108, 0.62);
}

.te-dice-stage.is-rolling {
  border-color: rgba(0, 230, 255, 0.55);
  box-shadow:
    inset 0 0 38px rgba(0, 0, 0, 0.72),
    0 0 24px rgba(0, 230, 255, 0.16);
}

.te-dice-stage.is-double-six {
  border-color: rgba(244, 210, 108, 0.78);
  box-shadow:
    inset 0 0 38px rgba(0, 0, 0, 0.7),
    0 0 28px rgba(212, 175, 55, 0.26);
}

.te-dice-canvas {
  display: block;
  width: 100%;
  height: 100%;
}

.te-stage-hint {
  position: absolute;
  top: 10px;
  right: 12px;
  padding: 4px 9px;
  border-radius: 999px;
  background: rgba(9, 13, 20, 0.72);
  border: 1px solid rgba(255, 255, 255, 0.1);
  color: rgba(203, 214, 232, 0.78);
  font-size: 11px;
  font-weight: 600;
  pointer-events: none;
}

/* Primary Roll Actuator */
.te-action-row {
  display: flex;
  justify-content: center;
  margin-top: 2px;
}

.te-roll-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  width: 100%;
  max-width: 380px;
  padding: 14px 24px;
  border-radius: 13px;
  border: 1px solid rgba(244, 210, 108, 0.75);
  background: linear-gradient(180deg, #E8C55A 0%, #B88B1E 100%);
  color: #0B0E14;
  font-size: 15px;
  font-weight: 900;
  letter-spacing: 0.08em;
  cursor: pointer;
  box-shadow:
    0 8px 24px rgba(212, 175, 55, 0.32),
    inset 0 1px 0 rgba(255, 250, 224, 0.65);
  transition: transform 0.15s ease, box-shadow 0.2s ease, filter 0.18s ease;
}

.te-roll-btn:hover:not(:disabled) {
  transform: translateY(-2px);
  filter: brightness(1.06);
  box-shadow:
    0 12px 28px rgba(212, 175, 55, 0.44),
    inset 0 1px 0 rgba(255, 250, 224, 0.8);
}

.te-roll-btn:active:not(:disabled) {
  transform: translateY(0);
}

.te-roll-btn.is-busy,
.te-roll-btn:disabled {
  opacity: 0.72;
  cursor: wait;
}

/* Illuminated Segmented OLED Display */
.te-oled {
  position: relative;
  border-radius: 15px;
  padding: 16px 18px 18px;
  background:
    radial-gradient(90% 100% at 50% 0%, rgba(0, 230, 255, 0.08), transparent 65%),
    #06090E;
  border: 1px solid rgba(0, 230, 255, 0.26);
  box-shadow: inset 0 0 28px rgba(0, 0, 0, 0.82);
  display: flex;
  flex-direction: column;
  gap: 12px;
  overflow: hidden;
}

.te-oled--tease {
  border-color: rgba(16, 185, 129, 0.65);
  background:
    radial-gradient(90% 100% at 50% 0%, rgba(16, 185, 129, 0.16), transparent 65%),
    #050C0A;
}

.te-oled--gold {
  border-color: rgba(244, 210, 108, 0.65);
  background:
    radial-gradient(90% 100% at 50% 0%, rgba(212, 175, 55, 0.14), transparent 65%),
    #090805;
}

.te-oled-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.te-oled-label {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.12em;
  color: rgba(165, 184, 210, 0.8);
}

.te-oled-badge {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.08em;
  padding: 3px 9px;
  border-radius: 999px;
  background: rgba(0, 230, 255, 0.12);
  border: 1px solid rgba(0, 230, 255, 0.35);
  color: #67E8F9;
}

.te-calc-sequence {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 0 4px;
}

.te-calc-msg {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 14px;
  font-weight: 700;
  color: #7CF3FF;
  text-align: center;
}

.te-progress-track {
  height: 7px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  overflow: hidden;
}

.te-progress-fill.is-indeterminate {
  height: 100%;
  width: 45%;
  border-radius: 999px;
  background: linear-gradient(90deg, #00E6FF, #D4AF37);
  animation: teSlide 0.9s ease-in-out infinite;
}

.te-calc-meta {
  display: flex;
  justify-content: space-between;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10.5px;
  color: #7E90AA;
}

.te-reveal-block {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  text-align: center;
  animation: teReveal 0.32s cubic-bezier(0.22, 1, 0.36, 1);
}

.te-snake-slam-tag {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.1em;
  padding: 4px 12px;
  border-radius: 999px;
  background: rgba(249, 115, 22, 0.18);
  border: 1px solid rgba(249, 115, 22, 0.52);
  color: #FDBA74;
}

.te-estimate-readout {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: clamp(34px, 7vw, 54px);
  font-weight: 900;
  letter-spacing: 0.08em;
  line-height: 1.08;
}

.te-estimate-readout.is-two-weeks {
  color: #F6D878;
  text-shadow:
    0 0 18px rgba(212, 175, 55, 0.65),
    0 0 42px rgba(212, 175, 55, 0.25);
}

.te-estimate-readout.is-five-min {
  color: #34D399;
  text-shadow:
    0 0 18px rgba(16, 185, 129, 0.7),
    0 0 40px rgba(16, 185, 129, 0.3);
}

.te-estimate-readout.is-slam {
  animation: teSlam 0.36s cubic-bezier(0.22, 1, 0.36, 1);
}

.te-confidence-row {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 10px;
}

.te-confidence-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 11px;
  border-radius: 999px;
  background: rgba(16, 185, 129, 0.14);
  border: 1px solid rgba(16, 185, 129, 0.42);
  color: #6EE7B7;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
  font-weight: 800;
}

.te-dice-sum-pill {
  padding: 5px 11px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.14);
  color: #CBD6E8;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
  font-weight: 700;
}

.te-conversion-line {
  margin: 0;
  font-size: 13.5px;
  font-weight: 600;
  color: #D7E2F2;
}

.te-conversion-line.is-tease {
  color: #6EE7B7;
}

.te-easter-banner {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 13px;
  border-radius: 10px;
  font-size: 12.5px;
  color: #FCE9A8;
  background: rgba(212, 175, 55, 0.14);
  border: 1px solid rgba(212, 175, 55, 0.44);
}

.te-oled-idle {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 8px 0 4px;
  text-align: center;
}

.te-idle-segments {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: clamp(24px, 5vw, 34px);
  font-weight: 800;
  letter-spacing: 0.1em;
  color: rgba(212, 175, 55, 0.34);
}

.te-idle-hint {
  margin: 0;
  font-size: 13px;
  color: #93A4BD;
  max-width: 520px;
}

/* Compact Andrea Reality Check Card */
.te-andrea-card {
  border-radius: 18px;
  padding: 18px 20px;
  background: linear-gradient(180deg, rgba(20, 25, 36, 0.96), rgba(12, 16, 24, 0.98));
  border: 1px solid rgba(0, 230, 255, 0.24);
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.42);
  display: flex;
  flex-direction: column;
  gap: 14px;
  animation: teReveal 0.3s ease-out;
}

.te-andrea-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.te-andrea-title-group {
  display: flex;
  align-items: center;
  gap: 10px;
}

.te-andrea-icon {
  color: #00E6FF;
  flex-shrink: 0;
}

.te-andrea-title {
  margin: 0;
  font-size: 15px;
  font-weight: 800;
  letter-spacing: 0.06em;
  color: #F1F5FB;
}

.te-andrea-sub {
  margin: 2px 0 0;
  font-size: 12px;
  color: #8EA1BC;
}

.te-status-badge {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  font-weight: 800;
  padding: 5px 10px;
  border-radius: 999px;
  border: 1px solid;
  white-space: nowrap;
}

.te-andrea-quote {
  margin: 0;
  padding: 12px 14px;
  border-radius: 12px;
  background: rgba(212, 175, 55, 0.07);
  border-left: 3px solid #D4AF37;
}

.te-quote-tag {
  display: block;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.1em;
  color: #D4AF37;
  margin-bottom: 4px;
}

.te-andrea-quote p {
  margin: 0;
  font-size: 14px;
  line-height: 1.5;
  color: #F2F6FC;
  font-style: italic;
}

.te-hints-row {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.te-hint-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(249, 115, 22, 0.12);
  border: 1px solid rgba(249, 115, 22, 0.34);
  color: #FDBA74;
  font-size: 11.5px;
  font-weight: 700;
}

.te-andrea-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 12px;
}

.te-andrea-box {
  border-radius: 12px;
  padding: 12px 14px;
  background: rgba(8, 11, 18, 0.65);
  border: 1px solid rgba(255, 255, 255, 0.08);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.te-andrea-box--tip {
  border-color: rgba(16, 185, 129, 0.28);
  background: rgba(16, 185, 129, 0.05);
}

.te-box-title {
  margin: 0;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 12.5px;
  font-weight: 800;
  letter-spacing: 0.04em;
  color: #DCE5F2;
}

.te-notes-list {
  margin: 0;
  padding-left: 17px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12.5px;
  line-height: 1.45;
  color: #B9C7DC;
}

.te-tip-text {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.5;
  color: #CBEAD9;
}

/* Expandable Reality Check */
.te-reality-wrap {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.te-reality-toggle {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  border-radius: 11px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.04);
  color: #DCE5F2;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
  transition: border-color 0.18s ease, background 0.18s ease;
}

.te-reality-toggle:hover {
  border-color: rgba(0, 230, 255, 0.45);
  background: rgba(0, 230, 255, 0.07);
}

.te-reality-toggle-left {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  text-align: left;
}

.te-reality-panel {
  border-radius: 12px;
  padding: 14px;
  background: rgba(7, 10, 16, 0.78);
  border: 1px solid rgba(212, 175, 55, 0.22);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.te-reality-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: #A9B8CE;
  padding-bottom: 10px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
}

.te-reality-banner strong {
  color: #F6D878;
}

.te-reality-sep {
  opacity: 0.45;
}

.te-phase-grid {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 9px;
}

.te-phase-item {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 9px 10px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.06);
}

.te-phase-num {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  font-weight: 800;
  color: #00E6FF;
  background: rgba(0, 230, 255, 0.12);
  border-radius: 6px;
  padding: 2px 6px;
  flex-shrink: 0;
}

.te-phase-title {
  font-size: 12.5px;
  font-weight: 700;
  color: #ECF2FA;
}

.te-phase-note {
  margin-top: 2px;
  font-size: 11.5px;
  line-height: 1.4;
  color: #93A5BE;
}

.te-reality-closer {
  text-align: right;
  font-size: 12px;
  font-style: italic;
  font-weight: 600;
  color: #D4AF37;
}

@keyframes tePulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.4; transform: scale(0.85); }
}

@keyframes teSlide {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(250%); }
}

@keyframes teReveal {
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: translateY(0); }
}

@keyframes teSlam {
  0% { transform: scale(1.22); }
  45% { transform: scale(0.95); }
  100% { transform: scale(1); }
}

@media (max-width: 600px) {
  .te-chassis {
    padding: 16px 14px;
  }
  .te-andrea-card {
    padding: 15px 14px;
  }
  .te-mic-label {
    display: none;
  }
  .te-mic-btn {
    padding: 0 12px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .te-led.is-pulsing,
  .te-listening-dot,
  .te-progress-fill.is-indeterminate,
  .te-reveal-block,
  .te-andrea-card,
  .te-estimate-readout.is-slam {
    animation: none !important;
  }
}
`;
