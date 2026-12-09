import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import {
  ArrowLeft,
  CheckCircle2,
  Cpu,
  Dices,
  Disc3,
  Mic,
  MicOff,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import {
  FEATURED_TASKS,
  PREDEFINED_TASKS,
} from '../data/timeEstimatorData';
import {
  pullBdSoundSlot,
  rollBdSoundDice,
  SLOT_REEL1_SYMBOLS,
  SLOT_REEL2_SYMBOLS,
  SLOT_REEL3_SYMBOLS,
  spinBdSoundWheel,
  WHEEL_WEDGES,
  type DiceRollResult,
  type DieFace,
  type SlotContextSymbol,
  type SlotNumberSymbol,
  type SlotPullResult,
  type SlotUnitSymbol,
  type WheelSpinResult,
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

type EstimatorMode = 'dice' | 'wheel' | 'slot';

/* -------------------------------------------------------------------------- */
/*  Minimal local SpeechRecognition typings                                   */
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
/*  Web Audio API SFX Synthesizer (Dice, Wheel Pegs, Slot Reels & Chimes)     */
/* -------------------------------------------------------------------------- */
function useEstimatorAudioSfx() {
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
      osc.frequency.exponentialRampToValueAtTime(pitchHz * 0.45, now + 0.03);
      gain.gain.setValueAtTime(0.055, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.036);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.04);
    },
    [getContext],
  );

  const playDiceBounce = useCallback(
    (intensity = 0.8) => {
      const ctx = getContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const clamped = Math.max(0.16, Math.min(1, intensity));

      // 1. Woody/resin transient clack
      const sampleRate = ctx.sampleRate;
      const length = Math.floor(sampleRate * 0.036);
      const buffer = ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.22));
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1500 + Math.random() * 680, now);
      filter.Q.setValueAtTime(2.8, now);

      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.17 * clamped, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.038);

      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(ctx.destination);
      noise.start(now);

      // 2. Warm felt-table resonant thud
      const thud = ctx.createOscillator();
      const thudGain = ctx.createGain();
      thud.type = 'sine';
      const baseHz = 185 + Math.random() * 75;
      thud.frequency.setValueAtTime(baseHz, now);
      thud.frequency.exponentialRampToValueAtTime(baseHz * 0.42, now + 0.055);
      thudGain.gain.setValueAtTime(0.09 * clamped, now);
      thudGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
      thud.connect(thudGain);
      thudGain.connect(ctx.destination);
      thud.start(now);
      thud.stop(now + 0.065);

      // 3. Champagne-gold bevel metallic shimmer tick
      const ping = ctx.createOscillator();
      const pingGain = ctx.createGain();
      ping.type = 'triangle';
      ping.frequency.setValueAtTime(2200 + Math.random() * 540, now);
      pingGain.gain.setValueAtTime(0.025 * clamped, now);
      pingGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);
      ping.connect(pingGain);
      pingGain.connect(ctx.destination);
      ping.start(now);
      ping.stop(now + 0.032);
    },
    [getContext],
  );

  const playDiceShake = useCallback(() => {
    playDiceBounce(0.42);
    window.setTimeout(() => playDiceBounce(0.58), 60);
    window.setTimeout(() => playDiceBounce(0.46), 125);
  }, [playDiceBounce]);

  const playWheelPinTick = useCallback(
    (speed01 = 0.6) => {
      const ctx = getContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const clamped = Math.max(0.12, Math.min(1, speed01));

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const startHz = 980 + clamped * 680;
      osc.frequency.setValueAtTime(startHz, now);
      osc.frequency.exponentialRampToValueAtTime(340, now + 0.024);

      gain.gain.setValueAtTime(0.068 * (0.45 + clamped * 0.55), now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.032);
    },
    [getContext],
  );

  const playSlotSpinTick = useCallback(
    (reelIndex: number) => {
      const ctx = getContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      const base = 360 + reelIndex * 90;
      osc.frequency.setValueAtTime(base, now);
      osc.frequency.exponentialRampToValueAtTime(base * 0.65, now + 0.018);
      gain.gain.setValueAtTime(0.018, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.02);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.022);
    },
    [getContext],
  );

  const playSlotReelClunk = useCallback(
    (reelIndex: number) => {
      const ctx = getContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      // Low mechanical drum thump
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const pitch = 175 + reelIndex * 32;
      osc.frequency.setValueAtTime(pitch, now);
      osc.frequency.exponentialRampToValueAtTime(62, now + 0.09);
      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.11);

      // Metallic latch click
      const click = ctx.createOscillator();
      const clickGain = ctx.createGain();
      click.type = 'sine';
      click.frequency.setValueAtTime(1450 + reelIndex * 220, now);
      clickGain.gain.setValueAtTime(0.055, now);
      clickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);
      click.connect(clickGain);
      clickGain.connect(ctx.destination);
      click.start(now);
      click.stop(now + 0.036);
    },
    [getContext],
  );

  const playSlotJackpotDing = useCallback(() => {
    const ctx = getContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const bellNotes = [1046.5, 1318.51, 1567.98, 2093.0];
    bellNotes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = now + idx * 0.045;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.075, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.42);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.45);
    });
  }, [getContext]);

  const playLockChime = useCallback(
    (
      variant:
        | 'standard'
        | 'snake-eyes-tease'
        | 'snake-eyes-slam'
        | 'double-six'
        | 'wheel-near-miss',
    ) => {
      const ctx = getContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      if (variant === 'snake-eyes-tease') {
        [587.33, 880].forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          const start = now + idx * 0.06;
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, start);
          gain.gain.setValueAtTime(0.0001, start);
          gain.gain.linearRampToValueAtTime(0.068, start + 0.014);
          gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.24);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(start);
          osc.stop(start + 0.26);
        });
        return;
      }

      if (variant === 'snake-eyes-slam') {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(215, now);
        osc.frequency.exponentialRampToValueAtTime(86, now + 0.24);

        const lpf = ctx.createBiquadFilter();
        lpf.type = 'lowpass';
        lpf.frequency.setValueAtTime(680, now);

        gain.gain.setValueAtTime(0.09, now);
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
          : variant === 'wheel-near-miss'
            ? [523.25, 659.25, 783.99, 1046.5]
            : [392.0, 523.25, 659.25];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const start = now + idx * 0.055;
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(0.072, start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.32);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.35);
      });
    },
    [getContext],
  );

  return {
    playKeyClick,
    playDiceShake,
    playDiceBounce,
    playWheelPinTick,
    playSlotSpinTick,
    playSlotReelClunk,
    playSlotJackpotDing,
    playLockChime,
  };
}

/* -------------------------------------------------------------------------- */
/*  TAB 1: Photorealistic Three.js PBR 3D Dice Arena                          */
/* -------------------------------------------------------------------------- */
const PIP_LAYOUTS: Record<DieFace, Array<[number, number]>> = {
  1: [[0, 0]],
  2: [
    [-0.5, -0.5],
    [0.5, 0.5],
  ],
  3: [
    [-0.5, -0.5],
    [0, 0],
    [0.5, 0.5],
  ],
  4: [
    [-0.5, -0.5],
    [0.5, -0.5],
    [-0.5, 0.5],
    [0.5, 0.5],
  ],
  5: [
    [-0.5, -0.5],
    [0.5, -0.5],
    [0, 0],
    [-0.5, 0.5],
    [0.5, 0.5],
  ],
  6: [
    [-0.5, -0.5],
    [0.5, -0.5],
    [-0.5, 0],
    [0.5, 0],
    [-0.5, 0.5],
    [0.5, 0.5],
  ],
};

// BoxGeometry material groups: 0:+X(3), 1:-X(4), 2:+Y(1), 3:-Y(6), 4:+Z(2), 5:-Z(5)
const BOX_GROUP_FACES: DieFace[] = [3, 4, 1, 6, 2, 5];

function getTargetEulerForFace(face: DieFace): { rx: number; rz: number } {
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
 * Creates a smooth rounded/beveled cube geometry while preserving BoxGeometry's
 * 6 material groups and clean [0..1] UVs per face.
 */
function createRoundedDieGeometry(
  size: number,
  radius: number,
  segments = 10,
): THREE.BoxGeometry {
  const geom = new THREE.BoxGeometry(size, size, size, segments, segments, segments);
  const pos = geom.attributes.position;
  const norm = geom.attributes.normal;
  const half = size * 0.5;
  const inner = half - radius;
  const v = new THREE.Vector3();
  const clamped = new THREE.Vector3();
  const diff = new THREE.Vector3();

  for (let i = 0; i < pos.count; i += 1) {
    v.fromBufferAttribute(pos, i);
    clamped.set(
      THREE.MathUtils.clamp(v.x, -inner, inner),
      THREE.MathUtils.clamp(v.y, -inner, inner),
      THREE.MathUtils.clamp(v.z, -inner, inner),
    );
    diff.subVectors(v, clamped);
    const len = diff.length();
    if (len > 1e-5) {
      diff.divideScalar(len);
      v.copy(clamped).addScaledVector(diff, radius);
      pos.setXYZ(i, v.x, v.y, v.z);
      norm.setXYZ(i, diff.x, diff.y, diff.z);
    }
  }

  pos.needsUpdate = true;
  norm.needsUpdate = true;
  return geom;
}

interface ProceduralDieTextures {
  materials: THREE.MeshStandardMaterial[];
  textures: THREE.Texture[];
}

function createDieFaceMaterialSet(
  maxAnisotropy: number,
): ProceduralDieTextures {
  const materials: THREE.MeshStandardMaterial[] = [];
  const textures: THREE.Texture[] = [];

  const drawRoundedRect = (
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
  ) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  };

  const size = 512;

  for (const face of BOX_GROUP_FACES) {
    const albedoCanvas = document.createElement('canvas');
    albedoCanvas.width = size;
    albedoCanvas.height = size;
    const aCtx = albedoCanvas.getContext('2d')!;

    const bumpCanvas = document.createElement('canvas');
    bumpCanvas.width = size;
    bumpCanvas.height = size;
    const bCtx = bumpCanvas.getContext('2d')!;

    const roughCanvas = document.createElement('canvas');
    roughCanvas.width = size;
    roughCanvas.height = size;
    const rCtx = roughCanvas.getContext('2d')!;

    const metalCanvas = document.createElement('canvas');
    metalCanvas.width = size;
    metalCanvas.height = size;
    const mCtx = metalCanvas.getContext('2d')!;

    // 1. Gold chamfered outer bevel ring (wraps around the rounded edges)
    const goldBevel = aCtx.createLinearGradient(0, 0, size, size);
    goldBevel.addColorStop(0, '#f4de94');
    goldBevel.addColorStop(0.35, '#d4af37');
    goldBevel.addColorStop(0.7, '#9e7a22');
    goldBevel.addColorStop(1, '#e8c766');
    aCtx.fillStyle = goldBevel;
    aCtx.fillRect(0, 0, size, size);

    // Base bump/rough/metal for gold chamfer rim
    bCtx.fillStyle = 'rgb(168, 168, 168)';
    bCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = 'rgb(42, 42, 42)'; // glossy polished gold (~0.16 roughness)
    rCtx.fillRect(0, 0, size, size);
    mCtx.fillStyle = 'rgb(245, 245, 245)'; // metallic gold (~0.96)
    mCtx.fillRect(0, 0, size, size);

    // 2. Dark obsidian satin inner face
    const inset = 42;
    const obsidianGrad = aCtx.createRadialGradient(
      size * 0.42,
      size * 0.38,
      24,
      size * 0.5,
      size * 0.5,
      size * 0.58,
    );
    obsidianGrad.addColorStop(0, '#1e2536');
    obsidianGrad.addColorStop(0.55, '#121722');
    obsidianGrad.addColorStop(1, '#090c13');
    drawRoundedRect(aCtx, inset, inset, size - inset * 2, size - inset * 2, 42);
    aCtx.fillStyle = obsidianGrad;
    aCtx.fill();

    // Subtle satin micro-grain on obsidian face
    aCtx.save();
    drawRoundedRect(aCtx, inset, inset, size - inset * 2, size - inset * 2, 42);
    aCtx.clip();
    aCtx.strokeStyle = 'rgba(255, 255, 255, 0.018)';
    aCtx.lineWidth = 1;
    for (let y = inset; y < size - inset; y += 6) {
      aCtx.beginPath();
      aCtx.moveTo(inset, y);
      aCtx.lineTo(size - inset, y);
      aCtx.stroke();
    }
    aCtx.restore();

    // Fine engraved champagne-gold inner hairline
    drawRoundedRect(
      aCtx,
      inset + 14,
      inset + 14,
      size - (inset + 14) * 2,
      size - (inset + 14) * 2,
      32,
    );
    aCtx.strokeStyle = 'rgba(212, 175, 55, 0.34)';
    aCtx.lineWidth = 3;
    aCtx.stroke();

    // Obsidian bump, roughness, metalness masks
    drawRoundedRect(bCtx, inset, inset, size - inset * 2, size - inset * 2, 42);
    bCtx.fillStyle = 'rgb(138, 138, 138)';
    bCtx.fill();

    drawRoundedRect(rCtx, inset, inset, size - inset * 2, size - inset * 2, 42);
    rCtx.fillStyle = 'rgb(96, 96, 96)'; // satin ~0.38 roughness
    rCtx.fill();

    drawRoundedRect(mCtx, inset, inset, size - inset * 2, size - inset * 2, 42);
    mCtx.fillStyle = 'rgb(52, 52, 52)'; // subtle satin metalness ~0.2
    mCtx.fill();

    // 3. Recessed champagne-gold metallic pips (1..6)
    const pips = PIP_LAYOUTS[face];
    const pipRadius = face === 1 ? 48 : 34;
    const spread = 185;

    for (const [pu, pv] of pips) {
      const px = size * 0.5 + pu * spread;
      const py = size * 0.5 + pv * spread;

      // Dark outer bevel groove
      aCtx.beginPath();
      aCtx.arc(px, py, pipRadius + 5, 0, Math.PI * 2);
      aCtx.fillStyle = '#06080d';
      aCtx.fill();

      // Recessed concave champagne-gold pip
      const pipGrad = aCtx.createRadialGradient(
        px - pipRadius * 0.28,
        py - pipRadius * 0.28,
        pipRadius * 0.08,
        px,
        py,
        pipRadius,
      );
      if (face === 1) {
        pipGrad.addColorStop(0, '#fff7d6');
        pipGrad.addColorStop(0.32, '#f0ce6e');
        pipGrad.addColorStop(0.72, '#c89b2c');
        pipGrad.addColorStop(1, '#705212');
      } else {
        pipGrad.addColorStop(0, '#fdf0be');
        pipGrad.addColorStop(0.35, '#e2be58');
        pipGrad.addColorStop(0.75, '#b88c24');
        pipGrad.addColorStop(1, '#684c10');
      }

      aCtx.beginPath();
      aCtx.arc(px, py, pipRadius, 0, Math.PI * 2);
      aCtx.fillStyle = pipGrad;
      aCtx.fill();

      // Subtle inner specular ring on face 1 (BdSound signature ace)
      if (face === 1) {
        aCtx.beginPath();
        aCtx.arc(px, py, pipRadius * 0.72, 0, Math.PI * 2);
        aCtx.strokeStyle = 'rgba(255, 248, 214, 0.55)';
        aCtx.lineWidth = 2.5;
        aCtx.stroke();
      }

      // Bump map: deeply recessed concave dimple
      const bumpDimple = bCtx.createRadialGradient(
        px,
        py,
        2,
        px,
        py,
        pipRadius + 4,
      );
      bumpDimple.addColorStop(0, 'rgb(12, 12, 12)');
      bumpDimple.addColorStop(0.72, 'rgb(52, 52, 52)');
      bumpDimple.addColorStop(0.92, 'rgb(112, 112, 112)');
      bumpDimple.addColorStop(1, 'rgb(138, 138, 138)');
      bCtx.beginPath();
      bCtx.arc(px, py, pipRadius + 4, 0, Math.PI * 2);
      bCtx.fillStyle = bumpDimple;
      bCtx.fill();

      // Roughness & metalness: mirror-bright metallic gold inside pips
      rCtx.beginPath();
      rCtx.arc(px, py, pipRadius, 0, Math.PI * 2);
      rCtx.fillStyle = 'rgb(34, 34, 34)';
      rCtx.fill();

      mCtx.beginPath();
      mCtx.arc(px, py, pipRadius, 0, Math.PI * 2);
      mCtx.fillStyle = 'rgb(248, 248, 248)';
      mCtx.fill();
    }

    const albedoTex = new THREE.CanvasTexture(albedoCanvas);
    albedoTex.colorSpace = THREE.SRGBColorSpace;
    albedoTex.anisotropy = maxAnisotropy;

    const bumpTex = new THREE.CanvasTexture(bumpCanvas);
    bumpTex.anisotropy = maxAnisotropy;

    const roughTex = new THREE.CanvasTexture(roughCanvas);
    roughTex.anisotropy = maxAnisotropy;

    const metalTex = new THREE.CanvasTexture(metalCanvas);
    metalTex.anisotropy = maxAnisotropy;

    textures.push(albedoTex, bumpTex, roughTex, metalTex);

    materials.push(
      new THREE.MeshStandardMaterial({
        map: albedoTex,
        bumpMap: bumpTex,
        bumpScale: 0.06,
        roughnessMap: roughTex,
        roughness: 1.0,
        metalnessMap: metalTex,
        metalness: 1.0,
      }),
    );
  }

  return { materials, textures };
}

function createStudioFeltTextures(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const albedo = document.createElement('canvas');
  albedo.width = size;
  albedo.height = size;
  const ctx = albedo.getContext('2d')!;

  const bump = document.createElement('canvas');
  bump.width = size;
  bump.height = size;
  const bCtx = bump.getContext('2d')!;

  // Rich dark slate/obsidian felt base
  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    30,
    size * 0.5,
    size * 0.5,
    size * 0.65,
  );
  grad.addColorStop(0, '#16202e');
  grad.addColorStop(0.6, '#0f1622');
  grad.addColorStop(1, '#090d15');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  bCtx.fillStyle = 'rgb(128,128,128)';
  bCtx.fillRect(0, 0, size, size);

  // Fine woven felt micro-grain
  const img = ctx.getImageData(0, 0, size, size);
  const bImg = bCtx.getImageData(0, 0, size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 14;
    img.data[i] = Math.max(0, Math.min(255, img.data[i] + n));
    img.data[i + 1] = Math.max(0, Math.min(255, img.data[i + 1] + n));
    img.data[i + 2] = Math.max(0, Math.min(255, img.data[i + 2] + n * 1.1));

    const bn = Math.max(0, Math.min(255, 128 + n * 3.4));
    bImg.data[i] = bn;
    bImg.data[i + 1] = bn;
    bImg.data[i + 2] = bn;
  }
  ctx.putImageData(img, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const map = new THREE.CanvasTexture(albedo);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2.5, 2.5);
  map.anisotropy = maxAnisotropy;

  const bumpMap = new THREE.CanvasTexture(bump);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(3.5, 3.5);
  bumpMap.anisotropy = maxAnisotropy;

  return { map, bumpMap };
}

function createSparkSpriteTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.35, 'rgba(255, 224, 130, 0.9)');
  grad.addColorStop(0.75, 'rgba(212, 175, 55, 0.25)');
  grad.addColorStop(1, 'rgba(212, 175, 55, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface ThreeDieTrajectory {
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
  delayFrac: number;
  peakHeight: number;
}

interface SparkItem {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  isCyan: boolean;
}

interface ThreeDiceStageProps {
  die1: DieFace;
  die2: DieFace;
  rollTrigger: number;
  isRolling: boolean;
  isLocked: boolean;
  isDoubleSix: boolean;
  onCanvasClick: () => void;
  onBounceSfx: (intensity: number) => void;
}

const DICE_ROLL_DURATION_MS = 1320;
const DIE_SIZE = 1.24;
const DIE_HALF = DIE_SIZE * 0.5;
const MAX_SPARKS = 96;

function ThreeDiceStage({
  die1,
  die2,
  rollTrigger,
  isRolling,
  isLocked,
  isDoubleSix,
  onCanvasClick,
  onBounceSfx,
}: ThreeDiceStageProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const bounceSfxRef = useRef(onBounceSfx);
  bounceSfxRef.current = onBounceSfx;

  const visualFlagsRef = useRef({ isLocked, isDoubleSix });
  visualFlagsRef.current = { isLocked, isDoubleSix };

  const animRef = useRef<{
    active: boolean;
    startTime: number;
    dice: [ThreeDieTrajectory, ThreeDieTrajectory];
    bouncesFired: boolean[];
    sparks: SparkItem[];
  }>({
    active: false,
    startTime: 0,
    dice: [
      {
        startX: -1.18,
        endX: -1.18,
        startZ: 0.12,
        endZ: 0.12,
        startRx: 0,
        endRx: 0,
        startRy: 0.34,
        endRy: 0.34,
        startRz: 0,
        endRz: 0,
        delayFrac: 0,
        peakHeight: 2.4,
      },
      {
        startX: 1.18,
        endX: 1.18,
        startZ: -0.1,
        endZ: -0.1,
        startRx: -Math.PI / 2,
        endRx: -Math.PI / 2,
        startRy: -0.42,
        endRy: -0.42,
        startRz: 0,
        endRz: 0,
        delayFrac: 0.055,
        peakHeight: 2.6,
      },
    ],
    bouncesFired: [false, false, false, false, false, false],
    sparks: [],
  });

  // Update target dice trajectories whenever rollTrigger increments
  useEffect(() => {
    const t1 = getTargetEulerForFace(die1);
    const t2 = getTargetEulerForFace(die2);
    const yaw1 = 0.28 + (Math.random() - 0.5) * 0.55;
    const yaw2 = -0.34 + (Math.random() - 0.5) * 0.55;
    const randSpin = () =>
      (Math.random() > 0.5 ? 1 : -1) *
      (2 + Math.floor(Math.random() * 2)) *
      Math.PI *
      2;

    const d1: ThreeDieTrajectory = {
      startX: -3.5 + (Math.random() - 0.5) * 0.45,
      endX: -1.16 + (Math.random() - 0.5) * 0.28,
      startZ: -2.2 + (Math.random() - 0.5) * 0.35,
      endZ: 0.16 + (Math.random() - 0.5) * 0.32,
      startRx: t1.rx + randSpin(),
      endRx: t1.rx,
      startRy: yaw1 + randSpin() * 0.5,
      endRy: yaw1,
      startRz: t1.rz + randSpin(),
      endRz: t1.rz,
      delayFrac: 0,
      peakHeight: 2.55 + Math.random() * 0.35,
    };

    const d2: ThreeDieTrajectory = {
      startX: 3.45 + (Math.random() - 0.5) * 0.45,
      endX: 1.16 + (Math.random() - 0.5) * 0.28,
      startZ: -2.35 + (Math.random() - 0.5) * 0.35,
      endZ: -0.1 + (Math.random() - 0.5) * 0.32,
      startRx: t2.rx + randSpin(),
      endRx: t2.rx,
      startRy: yaw2 + randSpin() * 0.5,
      endRy: yaw2,
      startRz: t2.rz + randSpin(),
      endRz: t2.rz,
      delayFrac: 0.055,
      peakHeight: 2.75 + Math.random() * 0.35,
    };

    animRef.current.dice = [d1, d2];
    animRef.current.bouncesFired = [false, false, false, false, false, false];
    animRef.current.sparks = [];

    if (rollTrigger === 0 || prefersReducedMotion()) {
      animRef.current.active = false;
      animRef.current.startTime = 0;
    } else {
      animRef.current.active = true;
      animRef.current.startTime = performance.now();
    }
  }, [die1, die2, rollTrigger]);

  // Mount Three.js PBR Scene
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.22;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.className = 'te-three-canvas';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#090d14');
    scene.fog = new THREE.FogExp2('#090d14', 0.048);

    const camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 60);
    camera.position.set(0, 6.2, 5.4);
    camera.lookAt(0, 0.28, 0.1);

    const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    // 1. Studio Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xdce9ff, 0x0b0f18, 0.72);
    scene.add(hemiLight);

    const overheadSpot = new THREE.SpotLight(
      0xfff1d6,
      78,
      28,
      Math.PI / 3.7,
      0.56,
      1.25,
    );
    overheadSpot.position.set(0.6, 9.0, 2.2);
    overheadSpot.castShadow = true;
    overheadSpot.shadow.mapSize.set(1024, 1024);
    overheadSpot.shadow.camera.near = 2.5;
    overheadSpot.shadow.camera.far = 18;
    overheadSpot.shadow.bias = -0.0005;
    overheadSpot.shadow.normalBias = 0.02;
    overheadSpot.shadow.radius = 4;
    scene.add(overheadSpot);
    scene.add(overheadSpot.target);

    const goldRim = new THREE.DirectionalLight(0xe8c468, 1.9);
    goldRim.position.set(5.6, 4.4, -4.6);
    scene.add(goldRim);

    const cyanRim = new THREE.DirectionalLight(0x00e6ff, 1.35);
    cyanRim.position.set(-5.8, 3.8, -4.2);
    scene.add(cyanRim);

    const centerBounce = new THREE.PointLight(0xd4af37, 2.4, 12, 1.5);
    centerBounce.position.set(0, 1.65, 1.0);
    scene.add(centerBounce);

    // 2. Dark Studio Felt / Slate Table + Gold Inlay Frame
    const feltTextures = createStudioFeltTextures(maxAniso);
    const tableGeom = new THREE.PlaneGeometry(24, 18);
    const tableMat = new THREE.MeshStandardMaterial({
      map: feltTextures.map,
      bumpMap: feltTextures.bumpMap,
      bumpScale: 0.015,
      roughness: 0.88,
      metalness: 0.06,
    });
    const tableMesh = new THREE.Mesh(tableGeom, tableMat);
    tableMesh.rotation.x = -Math.PI / 2;
    tableMesh.receiveShadow = true;
    scene.add(tableMesh);

    const goldInlayMat = new THREE.MeshStandardMaterial({
      color: 0xd4af37,
      metalness: 0.92,
      roughness: 0.24,
      emissive: 0x3a2a06,
      emissiveIntensity: 0.25,
    });

    const inlayGeoms: THREE.BufferGeometry[] = [];
    const buildRectInlay = (w: number, h: number, thickness: number) => {
      const bars: Array<[number, number, number, number]> = [
        [w + thickness, thickness, 0, -h * 0.5],
        [w + thickness, thickness, 0, h * 0.5],
        [thickness, h, -w * 0.5, 0],
        [thickness, h, w * 0.5, 0],
      ];
      for (const [bw, bh, bx, bz] of bars) {
        const g = new THREE.PlaneGeometry(bw, bh);
        inlayGeoms.push(g);
        const m = new THREE.Mesh(g, goldInlayMat);
        m.rotation.x = -Math.PI / 2;
        m.position.set(bx, 0.004, bz);
        scene.add(m);
      }
    };
    buildRectInlay(6.8, 3.8, 0.036);
    buildRectInlay(6.48, 3.48, 0.016);

    const ringGeom = new THREE.RingGeometry(1.88, 1.915, 64);
    inlayGeoms.push(ringGeom);
    const ringMesh = new THREE.Mesh(ringGeom, goldInlayMat);
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.set(0, 0.003, 0.04);
    scene.add(ringMesh);

    // 3. Two Photorealistic Rounded/Beveled Dice
    const dieGeom = createRoundedDieGeometry(DIE_SIZE, 0.145, 10);
    const dieTexSet = createDieFaceMaterialSet(maxAniso);

    const mesh1 = new THREE.Mesh(dieGeom, dieTexSet.materials);
    mesh1.castShadow = true;
    mesh1.receiveShadow = true;
    mesh1.rotation.order = 'YXZ';
    scene.add(mesh1);

    const mesh2 = new THREE.Mesh(dieGeom, dieTexSet.materials);
    mesh2.castShadow = true;
    mesh2.receiveShadow = true;
    mesh2.rotation.order = 'YXZ';
    scene.add(mesh2);

    const dieMeshes: [THREE.Mesh, THREE.Mesh] = [mesh1, mesh2];

    // 4. Gold & Cyan Impact Spark Particles
    const sparkPositions = new Float32Array(MAX_SPARKS * 3);
    const sparkColors = new Float32Array(MAX_SPARKS * 3);
    const sparkGeom = new THREE.BufferGeometry();
    sparkGeom.setAttribute(
      'position',
      new THREE.BufferAttribute(sparkPositions, 3),
    );
    sparkGeom.setAttribute('color', new THREE.BufferAttribute(sparkColors, 3));

    const sparkSprite = createSparkSpriteTexture();
    const sparkMat = new THREE.PointsMaterial({
      size: 0.24,
      map: sparkSprite,
      transparent: true,
      opacity: 0.92,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sparkPoints = new THREE.Points(sparkGeom, sparkMat);
    scene.add(sparkPoints);

    const spawnSparks = (wx: number, wz: number, count: number, cyanBias: boolean) => {
      for (let i = 0; i < count; i += 1) {
        if (animRef.current.sparks.length >= MAX_SPARKS) {
          animRef.current.sparks.shift();
        }
        const angle = Math.random() * Math.PI * 2;
        const speed = 1.1 + Math.random() * 2.4;
        animRef.current.sparks.push({
          x: wx + (Math.random() - 0.5) * 0.45,
          y: 0.08,
          z: wz + (Math.random() - 0.5) * 0.45,
          vx: Math.cos(angle) * speed,
          vy: 1.6 + Math.random() * 2.2,
          vz: Math.sin(angle) * speed,
          life: 0,
          maxLife: 0.34 + Math.random() * 0.3,
          isCyan: cyanBias ? Math.random() < 0.58 : Math.random() < 0.28,
        });
      }
    };

    // 3 natural damped bounces at u = 0.36, 0.64, 0.84, settled at 1.0
    const computeBounceY = (u: number, peak: number): number => {
      if (u <= 0) return DIE_HALF + peak * 0.72;
      if (u >= 1) return DIE_HALF;
      if (u < 0.36) {
        const p = u / 0.36;
        const arc = Math.max(0, 1 - Math.pow((p - 0.28) / 0.72, 2));
        return DIE_HALF + peak * arc;
      }
      if (u < 0.64) {
        const p = (u - 0.36) / 0.28;
        return DIE_HALF + peak * 0.38 * 4 * p * (1 - p);
      }
      if (u < 0.84) {
        const p = (u - 0.64) / 0.2;
        return DIE_HALF + peak * 0.14 * 4 * p * (1 - p);
      }
      const p = (u - 0.84) / 0.16;
      return DIE_HALF + peak * 0.035 * 4 * p * (1 - p);
    };

    // Resize observer
    const updateSize = () => {
      const rect = host.getBoundingClientRect();
      const w = Math.max(280, Math.round(rect.width));
      const h = Math.max(220, Math.round(rect.height));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(host);

    let rafId = 0;
    let lastTime = performance.now();

    const animate = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const anim = animRef.current;
      const elapsed = anim.active ? now - anim.startTime : DICE_ROLL_DURATION_MS;
      const globalT = anim.active ? Math.min(1, elapsed / DICE_ROLL_DURATION_MS) : 1;
      if (anim.active && globalT >= 1) {
        anim.active = false;
      }

      const idlePhase = now * 0.0018;
      const reduced = prefersReducedMotion();

      anim.dice.forEach((cfg, idx) => {
        const localT = anim.active
          ? Math.min(1, Math.max(0, (globalT - cfg.delayFrac) / (1 - cfg.delayFrac)))
          : 1;

        const easePos = 1 - Math.pow(1 - localT, 3);
        const easeRot = 1 - Math.pow(1 - localT, 4);

        const x = cfg.startX + (cfg.endX - cfg.startX) * easePos;
        const z = cfg.startZ + (cfg.endZ - cfg.startZ) * easePos;
        const idleBreath = !anim.active && !reduced ? Math.max(0, Math.sin(idlePhase + idx * 1.5)) * 0.028 : 0;
        const y = anim.active
          ? computeBounceY(localT, cfg.peakHeight)
          : DIE_HALF + idleBreath;

        const rx = cfg.startRx + (cfg.endRx - cfg.startRx) * easeRot;
        const ry = cfg.startRy + (cfg.endRy - cfg.startRy) * easeRot;
        const rz = cfg.startRz + (cfg.endRz - cfg.startRz) * easeRot;

        const mesh = dieMeshes[idx];
        mesh.position.set(x, y, z);
        mesh.rotation.set(rx, ry, rz, 'YXZ');

        // 3 synchronized bounces per die
        if (anim.active) {
          const baseIdx = idx * 3;
          if (!anim.bouncesFired[baseIdx] && localT >= 0.36) {
            anim.bouncesFired[baseIdx] = true;
            bounceSfxRef.current(0.95 - idx * 0.08);
            spawnSparks(x, z, 14, idx === 1);
          }
          if (!anim.bouncesFired[baseIdx + 1] && localT >= 0.64) {
            anim.bouncesFired[baseIdx + 1] = true;
            bounceSfxRef.current(0.54 - idx * 0.06);
            spawnSparks(x, z, 8, idx === 1);
          }
          if (!anim.bouncesFired[baseIdx + 2] && localT >= 0.84) {
            anim.bouncesFired[baseIdx + 2] = true;
            bounceSfxRef.current(0.28 - idx * 0.04);
            spawnSparks(x, z, 4, idx === 1);
          }
        }
      });

      // Double-six golden glow pulse
      const flags = visualFlagsRef.current;
      const targetBounceIntensity = flags.isDoubleSix && flags.isLocked ? 5.2 : 2.4;
      centerBounce.intensity += (targetBounceIntensity - centerBounce.intensity) * 0.08;

      // Update sparks
      const posAttr = sparkGeom.attributes.position as THREE.BufferAttribute;
      const colAttr = sparkGeom.attributes.color as THREE.BufferAttribute;
      let activeCount = 0;

      for (let i = anim.sparks.length - 1; i >= 0; i -= 1) {
        const s = anim.sparks[i];
        s.life += dt;
        if (s.life >= s.maxLife) {
          anim.sparks.splice(i, 1);
          continue;
        }
        s.vy -= 7.8 * dt;
        s.x += s.vx * dt;
        s.y = Math.max(0.03, s.y + s.vy * dt);
        s.z += s.vz * dt;

        const fade = 1 - s.life / s.maxLife;
        posAttr.setXYZ(activeCount, s.x, s.y, s.z);
        if (s.isCyan) {
          colAttr.setXYZ(activeCount, 0.1 * fade, 0.92 * fade, 1.0 * fade);
        } else {
          colAttr.setXYZ(activeCount, 1.0 * fade, 0.84 * fade, 0.36 * fade);
        }
        activeCount += 1;
      }

      sparkGeom.setDrawRange(0, activeCount);
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;

      renderer.render(scene, camera);
      rafId = window.requestAnimationFrame(animate);
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      dieGeom.dispose();
      dieTexSet.materials.forEach((m) => m.dispose());
      dieTexSet.textures.forEach((t) => t.dispose());
      tableGeom.dispose();
      tableMat.dispose();
      feltTextures.map.dispose();
      feltTextures.bumpMap.dispose();
      goldInlayMat.dispose();
      inlayGeoms.forEach((g) => g.dispose());
      sparkGeom.dispose();
      sparkMat.dispose();
      sparkSprite.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      className={`te-stage-frame ${isRolling ? 'is-rolling' : ''} ${
        isDoubleSix && isLocked ? 'is-double-six' : ''
      }`}
      onClick={() => {
        if (!isRolling) onCanvasClick();
      }}
      role="button"
      tabIndex={0}
      aria-label="Tavolo 3D Dadi BdSound — clicca per lanciare i dadi"
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !isRolling) {
          e.preventDefault();
          onCanvasClick();
        }
      }}
    >
      {webglFailed ? (
        <div className="te-webgl-fallback">
          <div className="te-fallback-die">{die1}</div>
          <div className="te-fallback-die">{die2}</div>
        </div>
      ) : (
        <div ref={hostRef} className="te-three-host" />
      )}
      <span className="te-stage-watermark">
        BdSound 3D PBR STUDIO DICE // 2D6 → 2 SETTIMANE
      </span>
      <span className="te-stage-hint">
        {isRolling ? 'Lancio 3D in corso...' : 'Clicca il tavolo per lanciare'}
      </span>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  TAB 2: 60fps Luxury Metallic/Gold Wheel of Estimation Canvas              */
/* -------------------------------------------------------------------------- */
interface WheelStageCanvasProps {
  spinResult: WheelSpinResult | null;
  spinTrigger: number;
  isSpinning: boolean;
  onWheelClick: () => void;
  onPinTickSfx: (speed01: number) => void;
}

const WHEEL_SPIN_DURATION_MS = 3650;
const WEDGE_BOUNDARIES_DEG = WHEEL_WEDGES.map((w) => w.startDeg);

function WheelStageCanvas({
  spinResult,
  spinTrigger,
  isSpinning,
  onWheelClick,
  onPinTickSfx,
}: WheelStageCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pinSfxRef = useRef(onPinTickSfx);
  pinSfxRef.current = onPinTickSfx;

  const animRef = useRef<{
    active: boolean;
    startTime: number;
    startAngleDeg: number;
    endAngleDeg: number;
    currentAngleDeg: number;
    nearMiss: boolean;
    lastPinIndex: number;
    clapperKick: number;
    clapperVel: number;
  }>({
    active: false,
    startTime: 0,
    startAngleDeg: 18,
    endAngleDeg: 18,
    currentAngleDeg: 18,
    nearMiss: false,
    lastPinIndex: -1,
    clapperKick: 0,
    clapperVel: 0,
  });

  useEffect(() => {
    if (!spinResult || spinTrigger === 0) return;

    // To bring `targetAngleDeg` on the wheel under the top 12-o'clock pointer,
    // the wheel rotates clockwise by `-targetAngleDeg` (mod 360).
    // Let's express `wheelAngleDeg` as the wedge coordinate currently under 12 o'clock!
    // As the wheel spins clockwise, the wedge coordinate under 12 o'clock decreases;
    // spinning counter-clockwise increases it. Spinning clockwise looks classic:
    // we advance `pointerCoordDeg` smoothly forward by 5-6 full turns + targetAngleDeg!
    const current = animRef.current.currentAngleDeg;
    const baseMod = ((current % 360) + 360) % 360;
    let delta = spinResult.targetAngleDeg - baseMod;
    if (delta < 0) delta += 360;
    const extraTurns = 5 * 360;
    const finalAngle = current + extraTurns + delta;

    if (prefersReducedMotion()) {
      animRef.current.active = false;
      animRef.current.currentAngleDeg = finalAngle;
      animRef.current.startAngleDeg = finalAngle;
      animRef.current.endAngleDeg = finalAngle;
      animRef.current.nearMiss = false;
      return;
    }

    animRef.current.active = true;
    animRef.current.startTime = performance.now();
    animRef.current.startAngleDeg = current;
    animRef.current.endAngleDeg = finalAngle;
    animRef.current.nearMiss = spinResult.wasNearMissFiveMin;
  }, [spinResult, spinTrigger]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();

    const findPinBucket = (deg: number): number => {
      const mod = ((deg % 360) + 360) % 360;
      let idx = 0;
      for (let i = 0; i < WEDGE_BOUNDARIES_DEG.length; i += 1) {
        if (mod >= WEDGE_BOUNDARIES_DEG[i]) idx = i;
      }
      return idx;
    };

    const render = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const anim = animRef.current;
      let angularSpeed01 = 0;

      if (anim.active) {
        const t = Math.min(1, (now - anim.startTime) / WHEEL_SPIN_DURATION_MS);
        const totalDelta = anim.endAngleDeg - anim.startAngleDeg;

        let eased: number;
        if (anim.nearMiss) {
          // Dramatic choreography:
          // 0..0.78: decelerate smoothly almost to a stop RIGHT inside the 4-deg "5 Minuti" sliver (~4.8° before end)
          // 0.78..0.90: agonizing slow creep inside "5 Minuti"
          // 0.90..1.00: elastic *tick* past the pin onto "2 Settimane"!
          const preTargetFrac = Math.max(0.92, (totalDelta - 5.2) / totalDelta);
          const edgeFrac = Math.max(0.95, (totalDelta - 3.0) / totalDelta);

          if (t < 0.78) {
            const p = t / 0.78;
            eased = preTargetFrac * (1 - Math.pow(1 - p, 4));
          } else if (t < 0.9) {
            const p = (t - 0.78) / 0.12;
            eased = preTargetFrac + (edgeFrac - preTargetFrac) * p;
          } else {
            const p = (t - 0.9) / 0.1;
            const snap = 1 - Math.pow(1 - p, 2.6);
            eased = edgeFrac + (1 - edgeFrac) * snap;
          }
        } else {
          eased = 1 - Math.pow(1 - t, 4.2);
        }

        const prevAngle = anim.currentAngleDeg;
        anim.currentAngleDeg = anim.startAngleDeg + totalDelta * eased;
        const deltaDeg = Math.abs(anim.currentAngleDeg - prevAngle);
        angularSpeed01 = Math.min(1, deltaDeg / 14);

        const bucket = findPinBucket(anim.currentAngleDeg);
        if (anim.lastPinIndex !== -1 && bucket !== anim.lastPinIndex) {
          anim.clapperKick = Math.min(0.62, 0.24 + angularSpeed01 * 0.42);
          pinSfxRef.current(angularSpeed01);
        }
        anim.lastPinIndex = bucket;

        if (t >= 1) {
          anim.active = false;
          anim.currentAngleDeg = anim.endAngleDeg;
        }
      }

      // Spring physics for the golden clapper needle
      const springForce = -anim.clapperKick * 180;
      const damping = -anim.clapperVel * 16;
      anim.clapperVel += (springForce + damping) * dt;
      anim.clapperKick += anim.clapperVel * dt;

      // HiDPI setup
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(300, Math.round(rect.width));
      const height = Math.max(260, Math.round(rect.height));

      if (
        canvas.width !== Math.round(width * dpr) ||
        canvas.height !== Math.round(height * dpr)
      ) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      // Studio radial backdrop
      const cx = width * 0.5;
      const cy = height * 0.53;
      const radius = Math.min(width * 0.41, height * 0.415);

      const bg = ctx.createRadialGradient(cx, cy, 12, cx, cy, Math.max(width, height) * 0.65);
      bg.addColorStop(0, '#182130');
      bg.addColorStop(0.55, '#0e131d');
      bg.addColorStop(1, '#070a0f');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // Outer metallic gold bezel ring
      const outerR = radius + 14;
      const bezelGrad = ctx.createLinearGradient(cx - outerR, cy - outerR, cx + outerR, cy + outerR);
      bezelGrad.addColorStop(0, '#f4de94');
      bezelGrad.addColorStop(0.3, '#b8902a');
      bezelGrad.addColorStop(0.55, '#3b2e12');
      bezelGrad.addColorStop(0.8, '#e3be58');
      bezelGrad.addColorStop(1, '#8c6919');

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 8;
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
      ctx.fillStyle = bezelGrad;
      ctx.fill();
      ctx.restore();

      // Recessed dark ring track for chase LEDs
      ctx.beginPath();
      ctx.arc(cx, cy, radius + 7.5, 0, Math.PI * 2);
      ctx.fillStyle = '#0c1018';
      ctx.fill();

      // 24 rim LEDs
      const ledCount = 24;
      const chaseIdx = Math.floor(now / (anim.active ? 55 : 220)) % ledCount;
      for (let i = 0; i < ledCount; i += 1) {
        const a = (i / ledCount) * Math.PI * 2 - Math.PI / 2;
        const lx = cx + Math.cos(a) * (radius + 10.6);
        const ly = cy + Math.sin(a) * (radius + 10.6);
        const lit = anim.active
          ? i % 3 === chaseIdx % 3
          : i % 2 === chaseIdx % 2;
        ctx.beginPath();
        ctx.arc(lx, ly, lit ? 2.4 : 1.8, 0, Math.PI * 2);
        ctx.fillStyle = lit ? '#ffe69a' : 'rgba(212, 175, 55, 0.25)';
        ctx.fill();
      }

      // Draw rotating wheel wedges
      // Pointer is at -90° (-Math.PI / 2). Wedge coordinate `thetaDeg` sits at `-Math.PI/2 + (thetaDeg - currentAngleDeg)*deg2rad`
      const deg2rad = Math.PI / 180;
      ctx.save();
      ctx.translate(cx, cy);

      WHEEL_WEDGES.forEach((wedge, idx) => {
        const a0 = -Math.PI / 2 + (wedge.startDeg - anim.currentAngleDeg) * deg2rad;
        const a1 = -Math.PI / 2 + (wedge.endDeg - anim.currentAngleDeg) * deg2rad;
        const mid = (a0 + a1) * 0.5;

        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, radius, a0, a1);
        ctx.closePath();

        if (wedge.isForbiddenFiveMin) {
          const sliverGrad = ctx.createRadialGradient(0, 0, 14, 0, 0, radius);
          sliverGrad.addColorStop(0, '#0f5132');
          sliverGrad.addColorStop(0.55, '#10b981');
          sliverGrad.addColorStop(1, '#34d399');
          ctx.fillStyle = sliverGrad;
        } else {
          const wGrad = ctx.createRadialGradient(0, 0, 18, 0, 0, radius);
          if (idx % 3 === 1) {
            wGrad.addColorStop(0, '#2a2211');
            wGrad.addColorStop(0.6, '#1f1b14');
            wGrad.addColorStop(1, '#14120e');
          } else if (idx % 3 === 2) {
            wGrad.addColorStop(0, '#162333');
            wGrad.addColorStop(0.65, '#101824');
            wGrad.addColorStop(1, '#0b1019');
          } else {
            wGrad.addColorStop(0, '#1f2533');
            wGrad.addColorStop(0.65, '#141923');
            wGrad.addColorStop(1, '#0d1118');
          }
          ctx.fillStyle = wGrad;
        }
        ctx.fill();

        // Crisp champagne-gold divider lines
        ctx.strokeStyle = wedge.isForbiddenFiveMin
          ? '#6ee7b7'
          : 'rgba(212, 175, 55, 0.52)';
        ctx.lineWidth = wedge.isForbiddenFiveMin ? 1.5 : 1.1;
        ctx.stroke();

        // Wedge label
        ctx.save();
        ctx.rotate(mid);
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        if (wedge.isForbiddenFiveMin) {
          ctx.fillStyle = '#041b11';
          ctx.font = `800 ${Math.max(8, Math.round(radius * 0.068))}px ui-monospace, SFMono-Regular, monospace`;
          ctx.fillText('5 MIN', radius - 10, 0);
        } else {
          ctx.fillStyle = idx === 1 ? '#f6df96' : '#e6edf7';
          ctx.font = `700 ${Math.max(10, Math.round(radius * 0.095))}px system-ui, -apple-system, sans-serif`;
          ctx.fillText(wedge.shortLabel, radius - 16, 0);
        }
        ctx.restore();
      });

      // Brass rim pegs at every wedge boundary
      WHEEL_WEDGES.forEach((wedge) => {
        const a = -Math.PI / 2 + (wedge.startDeg - anim.currentAngleDeg) * deg2rad;
        const px = Math.cos(a) * (radius - 3.5);
        const py = Math.sin(a) * (radius - 3.5);
        ctx.beginPath();
        ctx.arc(px, py, 3.1, 0, Math.PI * 2);
        ctx.fillStyle = '#f6df96';
        ctx.fill();
        ctx.strokeStyle = '#5c4310';
        ctx.lineWidth = 1;
        ctx.stroke();
      });

      // Center metallic hub medallion
      const hubR = Math.max(24, radius * 0.22);
      const hubGrad = ctx.createRadialGradient(-hubR * 0.3, -hubR * 0.3, 4, 0, 0, hubR);
      hubGrad.addColorStop(0, '#fff3c4');
      hubGrad.addColorStop(0.42, '#d4af37');
      hubGrad.addColorStop(0.85, '#7c5d16');
      hubGrad.addColorStop(1, '#3b2b08');
      ctx.beginPath();
      ctx.arc(0, 0, hubR, 0, Math.PI * 2);
      ctx.fillStyle = hubGrad;
      ctx.fill();
      ctx.strokeStyle = '#f7e4a6';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.fillStyle = '#120e05';
      ctx.font = `800 ${Math.max(9, Math.round(hubR * 0.36))}px ui-monospace, SFMono-Regular, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('BdSound', 0, -hubR * 0.14);
      ctx.font = `900 ${Math.max(9, Math.round(hubR * 0.34))}px ui-monospace, SFMono-Regular, monospace`;
      ctx.fillText('2W', 0, hubR * 0.28);

      ctx.restore();

      // Golden Clapper Needle at 12 o'clock (pivots & deflects on pegs)
      ctx.save();
      ctx.translate(cx, cy - radius - 14);
      ctx.rotate(-anim.clapperKick);
      ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 3;

      ctx.beginPath();
      ctx.moveTo(0, 26);
      ctx.lineTo(-10, -2);
      ctx.lineTo(0, -10);
      ctx.lineTo(10, -2);
      ctx.closePath();

      const needleGrad = ctx.createLinearGradient(-10, -10, 10, 26);
      needleGrad.addColorStop(0, '#fff3c6');
      needleGrad.addColorStop(0.45, '#d4af37');
      needleGrad.addColorStop(1, '#8c6918');
      ctx.fillStyle = needleGrad;
      ctx.fill();
      ctx.strokeStyle = '#fff5d1';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Pivot rivet
      ctx.beginPath();
      ctx.arc(0, -1, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = '#151922';
      ctx.fill();
      ctx.restore();

      ctx.restore();
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  return (
    <div
      className={`te-stage-frame te-stage-frame--wheel ${isSpinning ? 'is-rolling' : ''}`}
      onClick={() => {
        if (!isSpinning) onWheelClick();
      }}
      role="button"
      tabIndex={0}
      aria-label="Ruota BdSound della Stima — clicca per girare la ruota"
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !isSpinning) {
          e.preventDefault();
          onWheelClick();
        }
      }}
    >
      <canvas ref={canvasRef} className="te-wheel-canvas" />
      <span className="te-stage-watermark">
        RUOTA BdSound // 11 × 2 SETTIMANE · 1 × 5 MINUTI (4° IMPOSSIBILE)
      </span>
      <span className="te-stage-hint">
        {isSpinning ? 'Inerzia rotazionale...' : 'Clicca la ruota per girare'}
      </span>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  TAB 3: Brushed-Metal 3-Reel BdSound Estimation Slot Machine               */
/* -------------------------------------------------------------------------- */
interface SlotMachineStageProps {
  reel1Value: SlotContextSymbol;
  reel2Value: SlotNumberSymbol;
  reel3Value: SlotUnitSymbol;
  reelSpinning: [boolean, boolean, boolean];
  leverPulled: boolean;
  isJackpot: boolean;
  isBusy: boolean;
  onPullLever: () => void;
}

const SLOT_LED_COUNT = 18;

function SlotMachineStage({
  reel1Value,
  reel2Value,
  reel3Value,
  reelSpinning,
  leverPulled,
  isJackpot,
  isBusy,
  onPullLever,
}: SlotMachineStageProps) {
  const [ledTick, setLedTick] = useState(0);

  useEffect(() => {
    const interval = window.setInterval(
      () => setLedTick((prev) => (prev + 1) % SLOT_LED_COUNT),
      isBusy ? 75 : isJackpot ? 130 : 360,
    );
    return () => window.clearInterval(interval);
  }, [isBusy, isJackpot]);

  const reels: Array<{
    label: string;
    value: string;
    spinning: boolean;
    accent: 'cyan' | 'gold' | 'gold-bright';
  }> = [
    { label: 'CONTESTO', value: reel1Value, spinning: reelSpinning[0], accent: 'cyan' },
    { label: 'NUMERO', value: reel2Value, spinning: reelSpinning[1], accent: 'gold' },
    { label: 'UNITÀ', value: reel3Value, spinning: reelSpinning[2], accent: 'gold-bright' },
  ];

  return (
    <div className={`te-slot-stage ${isJackpot ? 'is-jackpot' : ''}`}>
      {/* Golden LED chase header bar */}
      <div className="te-slot-led-bar" aria-hidden="true">
        {Array.from({ length: SLOT_LED_COUNT }).map((_, i) => {
          const lit = isBusy
            ? i % 3 === ledTick % 3
            : isJackpot
              ? (i + ledTick) % 2 === 0
              : i === ledTick || i === (ledTick + 9) % SLOT_LED_COUNT;
          return (
            <span
              key={i}
              className={`te-slot-bulb ${lit ? 'is-lit' : ''} ${
                isJackpot ? 'is-jackpot' : ''
              }`}
            />
          );
        })}
      </div>

      <div className="te-slot-body">
        <div className="te-slot-cabinet">
          <div className="te-slot-payline" aria-hidden="true" />
          <div className="te-slot-reels">
            {reels.map((reel, idx) => (
              <div
                key={reel.label}
                className={`te-slot-reel-col ${reel.spinning ? 'is-spinning' : 'is-locked'}`}
              >
                <span className="te-slot-reel-head">{reel.label}</span>
                <div className="te-slot-window">
                  <div className="te-slot-drum-shadow" aria-hidden="true" />
                  <div
                    className={`te-slot-symbol te-slot-symbol--${reel.accent} ${
                      reel.spinning ? 'is-blur' : ''
                    } ${idx === 1 ? 'is-number' : ''}`}
                  >
                    {reel.value}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Physical chrome side lever */}
        <button
          type="button"
          className={`te-slot-lever ${leverPulled ? 'is-pulled' : ''}`}
          onClick={onPullLever}
          disabled={isBusy}
          aria-label="Tira la leva della Slot Stime BdSound"
          title="Tira la leva"
        >
          <span className="te-lever-base" />
          <span className="te-lever-arm">
            <span className="te-lever-knob" />
          </span>
        </button>
      </div>

      <div className="te-slot-footer">
        <span>BdSound 3-REEL ESTIMATION SLOT // PAYLINE: [∗ · 2 · SETTIMANE]</span>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  MAIN VIEW: BdSound Time Estimator™                                        */
/* -------------------------------------------------------------------------- */
export function TimeEstimatorView({ onBack }: TimeEstimatorViewProps) {
  const sfx = useEstimatorAudioSfx();

  // Shared 3-way task input state
  const [taskText, setTaskText] = useState<string>(PREDEFINED_TASKS[0].title);
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    PREDEFINED_TASKS[0].id,
  );
  const recentTaskIdsRef = useRef<string[]>([PREDEFINED_TASKS[0].id]);

  // Voice dictation (it-IT)
  const speechSupported = useMemo(() => getSpeechRecognitionCtor() !== null, []);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [speechError, setSpeechError] = useState('');

  // Global mute state
  const [muted, setMuted] = useState<boolean>(() => isGlobalAudioMuted());

  // Mode switcher ('dice' | 'wheel' | 'slot')
  const [mode, setMode] = useState<EstimatorMode>('dice');

  // Shared busy + OLED display state
  const [isBusy, setIsBusy] = useState(false);
  const [telemetryText, setTelemetryText] = useState('');
  const [revealKey, setRevealKey] = useState(0);

  // Mode 1: 3D Dice state
  const [displayDice, setDisplayDice] = useState<[DieFace, DieFace]>([2, 5]);
  const [rollTrigger, setRollTrigger] = useState(0);
  const [activeDiceRoll, setActiveDiceRoll] = useState<DiceRollResult | null>(null);
  const [snakeEyesPhase, setSnakeEyesPhase] = useState<'none' | 'tease' | 'slam'>(
    'none',
  );

  // Mode 2: Wheel state
  const [wheelTrigger, setWheelTrigger] = useState(0);
  const [activeWheelSpin, setActiveWheelSpin] = useState<WheelSpinResult | null>(
    null,
  );
  const [wheelSettled, setWheelSettled] = useState(false);

  // Mode 3: Slot Machine state
  const [reel1Value, setReel1Value] = useState<SlotContextSymbol>('ICC');
  const [reel2Value, setReel2Value] = useState<SlotNumberSymbol>('2');
  const [reel3Value, setReel3Value] = useState<SlotUnitSymbol>('SETTIMANE');
  const [reelSpinning, setReelSpinning] = useState<[boolean, boolean, boolean]>([
    false,
    false,
    false,
  ]);
  const [leverPulled, setLeverPulled] = useState(false);
  const [activeSlotPull, setActiveSlotPull] = useState<SlotPullResult | null>(null);

  const timersRef = useRef<number[]>([]);
  const intervalsRef = useRef<number[]>([]);

  const clearAllTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
    intervalsRef.current.forEach((id) => window.clearInterval(id));
    intervalsRef.current = [];
  }, []);

  useEffect(() => {
    return subscribeGlobalAudioMuted(setMuted);
  }, []);

  useEffect(() => {
    return () => {
      clearAllTimers();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
    };
  }, [clearAllTimers]);

  const stopVoiceIfActive = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
  }, []);

  const handleToggleVoice = useCallback(() => {
    setSpeechError('');
    if (!speechSupported) {
      setSpeechError('Dettatura vocale non supportata da questo browser.');
      return;
    }
    if (isListening) {
      stopVoiceIfActive();
      sfx.playKeyClick(420);
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;

    try {
      const rec = new Ctor();
      rec.lang = 'it-IT';
      rec.continuous = false;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      rec.onstart = () => {
        setIsListening(true);
        sfx.playKeyClick(780);
      };

      rec.onresult = (event: SpeechRecognitionEventLike) => {
        let transcript = '';
        for (let i = 0; i < event.results.length; i += 1) {
          transcript += event.results[i]?.[0]?.transcript ?? '';
        }
        const cleaned = transcript.trim();
        if (cleaned) {
          setTaskText(cleaned);
          setSelectedPresetId('');
        }
      };

      rec.onerror = (event: SpeechRecognitionErrorEventLike) => {
        if (event.error === 'not-allowed') {
          setSpeechError('Permesso microfono negato dal browser.');
        } else if (event.error === 'no-speech') {
          setSpeechError('Nessuna voce rilevata. Riprova parlando vicino al microfono.');
        } else if (event.error !== 'aborted') {
          setSpeechError(`Dettatura interrotta (${event.error}).`);
        }
        setIsListening(false);
      };

      rec.onend = () => {
        setIsListening(false);
        recognitionRef.current = null;
      };

      recognitionRef.current = rec;
      rec.start();
    } catch {
      setSpeechError('Impossibile avviare la dettatura vocale.');
      setIsListening(false);
    }
  }, [isListening, sfx, speechSupported, stopVoiceIfActive]);

  const handleToggleMute = useCallback(() => {
    toggleGlobalAudioMuted();
  }, []);

  const handleSelectTask = useCallback(
    (taskId: string) => {
      if (!taskId) {
        setSelectedPresetId('');
        return;
      }
      const found = PREDEFINED_TASKS.find((t) => t.id === taskId);
      if (!found) return;
      sfx.playKeyClick(620);
      setTaskText(found.title);
      setSelectedPresetId(found.id);
      setSpeechError('');
      recentTaskIdsRef.current = [
        found.id,
        ...recentTaskIdsRef.current.filter((id) => id !== found.id),
      ].slice(0, 6);
    },
    [sfx],
  );

  const handleRandomTask = useCallback(() => {
    sfx.playKeyClick(720);
    const picked = pickWithoutRecentRepeat(
      PREDEFINED_TASKS,
      'bdsound-estimator-tasks',
      0.5,
    );
    if (!picked) {
      return;
    }
    recentTaskIdsRef.current = [
      picked.id,
      ...recentTaskIdsRef.current.filter((id) => id !== picked.id),
    ].slice(0, 6);
    setTaskText(picked.title);
    setSelectedPresetId(picked.id);
    setSpeechError('');
  }, [sfx]);

  const handleSwitchMode = useCallback(
    (nextMode: EstimatorMode) => {
      if (nextMode === mode) return;
      clearAllTimers();
      setIsBusy(false);
      setTelemetryText('');
      setReelSpinning([false, false, false]);
      setLeverPulled(false);
      setSnakeEyesPhase('none');
      sfx.playKeyClick(680);
      setMode(nextMode);
    },
    [clearAllTimers, mode, sfx],
  );

  const handleReset = useCallback(() => {
    clearAllTimers();
    stopVoiceIfActive();
    sfx.playKeyClick(460);
    setIsBusy(false);
    setTelemetryText('');
    setActiveDiceRoll(null);
    setSnakeEyesPhase('none');
    setActiveWheelSpin(null);
    setWheelSettled(false);
    setActiveSlotPull(null);
    setReelSpinning([false, false, false]);
    setLeverPulled(false);
    setSpeechError('');
  }, [clearAllTimers, sfx, stopVoiceIfActive]);

  /* ---- ACTION 1: Roll 3D PBR Dice ---- */
  const handleRollDice = useCallback(() => {
    if (isBusy) return;
    stopVoiceIfActive();
    clearAllTimers();

    const roll = rollBdSoundDice();
    const reduced = prefersReducedMotion();

    setIsBusy(true);
    setSnakeEyesPhase('none');
    setDisplayDice([roll.die1, roll.die2]);
    setRollTrigger((prev) => prev + 1);
    setTelemetryText('Lancio dadi PBR 3D sul tavolo BdSound...');
    sfx.playDiceShake();

    if (reduced) {
      setIsBusy(false);
      setActiveDiceRoll(roll);
      setRevealKey((prev) => prev + 1);
      sfx.playLockChime(roll.isDoubleSix ? 'double-six' : 'standard');
      return;
    }

    timersRef.current.push(
      window.setTimeout(() => {
        setTelemetryText(`Rimbalzo rilevato · Lettura facce (${roll.die1} + ${roll.die2} = ${roll.sum})...`);
      }, 680),
      window.setTimeout(() => {
        setTelemetryText('Applicazione costante universale BdSound...');
      }, 1080),
      window.setTimeout(() => {
        setIsBusy(false);
        setActiveDiceRoll(roll);
        setRevealKey((prev) => prev + 1);

        if (roll.isSnakeEyes) {
          setSnakeEyesPhase('tease');
          sfx.playLockChime('snake-eyes-tease');
          timersRef.current.push(
            window.setTimeout(() => {
              setSnakeEyesPhase('slam');
              sfx.playLockChime('snake-eyes-slam');
            }, 720),
          );
        } else if (roll.isDoubleSix) {
          sfx.playLockChime('double-six');
        } else {
          sfx.playLockChime('standard');
        }
      }, DICE_ROLL_DURATION_MS + 60),
    );
  }, [clearAllTimers, isBusy, sfx, stopVoiceIfActive]);

  /* ---- ACTION 2: Spin Wheel of Estimation ---- */
  const handleSpinWheel = useCallback(() => {
    if (isBusy) return;
    stopVoiceIfActive();
    clearAllTimers();

    const spin = spinBdSoundWheel();
    const reduced = prefersReducedMotion();

    setIsBusy(true);
    setWheelSettled(false);
    setActiveWheelSpin(spin);
    setWheelTrigger((prev) => prev + 1);
    setTelemetryText('Rotazione Ruota BdSound ad alta inerzia...');
    sfx.playKeyClick(760);

    if (reduced) {
      setIsBusy(false);
      setWheelSettled(true);
      setRevealKey((prev) => prev + 1);
      sfx.playLockChime(spin.wasNearMissFiveMin ? 'wheel-near-miss' : 'standard');
      return;
    }

    if (spin.wasNearMissFiveMin) {
      timersRef.current.push(
        window.setTimeout(() => {
          setTelemetryText('Attenzione! Il puntatore sta rallentando su "5 Minuti"...');
        }, 2200),
        window.setTimeout(() => {
          setTelemetryText('*TICK!* Superato lo spicchio da 4° — blocco su 2 SETTIMANE!');
        }, 3250),
      );
    } else {
      timersRef.current.push(
        window.setTimeout(() => {
          setTelemetryText('Decelerazione magnetica verso lo standard BdSound...');
        }, 1900),
      );
    }

    timersRef.current.push(
      window.setTimeout(() => {
        setIsBusy(false);
        setWheelSettled(true);
        setRevealKey((prev) => prev + 1);
        sfx.playLockChime(spin.wasNearMissFiveMin ? 'wheel-near-miss' : 'standard');
      }, WHEEL_SPIN_DURATION_MS + 80),
    );
  }, [clearAllTimers, isBusy, sfx, stopVoiceIfActive]);

  /* ---- ACTION 3: Pull Slot Machine Lever ---- */
  const handlePullSlot = useCallback(() => {
    if (isBusy) return;
    stopVoiceIfActive();
    clearAllTimers();

    const pull = pullBdSoundSlot(taskText);
    const reduced = prefersReducedMotion();

    setIsBusy(true);
    setActiveSlotPull(null);
    setLeverPulled(true);
    setTelemetryText('Avvio rulli meccanici BdSound Slot...');
    sfx.playKeyClick(520);

    timersRef.current.push(
      window.setTimeout(() => setLeverPulled(false), 340),
    );

    if (reduced) {
      setReel1Value(pull.reel1);
      setReel2Value(pull.reel2);
      setReel3Value(pull.reel3);
      setReelSpinning([false, false, false]);
      setIsBusy(false);
      setActiveSlotPull(pull);
      setRevealKey((prev) => prev + 1);
      sfx.playSlotJackpotDing();
      return;
    }

    setReelSpinning([true, true, true]);

    let r1Idx = 0;
    let r2Idx = 0;
    let r3Idx = 0;

    const int1 = window.setInterval(() => {
      r1Idx = (r1Idx + 1) % SLOT_REEL1_SYMBOLS.length;
      setReel1Value(SLOT_REEL1_SYMBOLS[r1Idx]);
      sfx.playSlotSpinTick(0);
    }, 68);

    const int2 = window.setInterval(() => {
      r2Idx = (r2Idx + 1) % SLOT_REEL2_SYMBOLS.length;
      setReel2Value(SLOT_REEL2_SYMBOLS[r2Idx]);
    }, 78);

    const int3 = window.setInterval(() => {
      r3Idx = (r3Idx + 1) % SLOT_REEL3_SYMBOLS.length;
      setReel3Value(SLOT_REEL3_SYMBOLS[r3Idx]);
    }, 84);

    intervalsRef.current.push(int1, int2, int3);

    // Staggered stops: Reel 1 -> Reel 2 -> Reel 3
    timersRef.current.push(
      window.setTimeout(() => {
        window.clearInterval(int1);
        setReel1Value(pull.reel1);
        setReelSpinning([false, true, true]);
        setTelemetryText(`Rullo 1 bloccato: [${pull.reel1}] · Decelerazione Rullo 2...`);
        sfx.playSlotReelClunk(0);
      }, 980),

      window.setTimeout(() => {
        window.clearInterval(int2);
        setReel2Value('2');
        setReelSpinning([false, false, true]);
        setTelemetryText(`Rullo 2 bloccato: [2] · Tensione massima su Rullo 3...`);
        sfx.playSlotReelClunk(1);
      }, 1580),

      window.setTimeout(() => {
        window.clearInterval(int3);
        setReel3Value('SETTIMANE');
        setReelSpinning([false, false, false]);
        setIsBusy(false);
        setActiveSlotPull(pull);
        setRevealKey((prev) => prev + 1);
        sfx.playSlotJackpotDing();
      }, 2260),
    );
  }, [clearAllTimers, isBusy, sfx, stopVoiceIfActive, taskText]);

  const isDiceLocked = mode === 'dice' && Boolean(activeDiceRoll) && !isBusy;
  const isWheelLocked = mode === 'wheel' && Boolean(activeWheelSpin) && wheelSettled && !isBusy;
  const isSlotLocked = mode === 'slot' && Boolean(activeSlotPull) && !isBusy;

  const hasCurrentResult = isDiceLocked || isWheelLocked || isSlotLocked;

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
                Universal Engineering Estimation Console · 3 Macchine, 1 Verdetto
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
            isDiceLocked && activeDiceRoll?.isDoubleSix ? 'te-chassis--gold' : ''
          }`}
          aria-label="BdSound Time Estimator Console"
        >
          <span className="te-screw te-screw--tl" aria-hidden="true" />
          <span className="te-screw te-screw--tr" aria-hidden="true" />
          <span className="te-screw te-screw--bl" aria-hidden="true" />
          <span className="te-screw te-screw--br" aria-hidden="true" />

          <div className="te-bezel-header">
            <span className="te-engraved-tag">
              BdSound ESTIMATION CORE // 3-MODE HARDWARE SUITE
            </span>
            <span className="te-status-led-group">
              <span className={`te-led ${isBusy ? 'is-pulsing' : 'is-ready'}`} />
              <span className="te-mono-xs">
                {isBusy ? 'COMPUTING...' : 'LOCKED TO 2W'}
              </span>
            </span>
          </div>

          {/* 3-PILL MODE SWITCHER */}
          <div className="te-mode-bar" role="tablist" aria-label="Modalità di stima BdSound">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'dice'}
              className={`te-mode-pill ${mode === 'dice' ? 'is-active' : ''}`}
              onClick={() => handleSwitchMode('dice')}
            >
              <Dices size={16} />
              <span>Dadi 3D</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'wheel'}
              className={`te-mode-pill ${mode === 'wheel' ? 'is-active' : ''}`}
              onClick={() => handleSwitchMode('wheel')}
            >
              <Disc3 size={16} />
              <span>Ruota BdSound</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'slot'}
              className={`te-mode-pill ${mode === 'slot' ? 'is-active' : ''}`}
              onClick={() => handleSwitchMode('slot')}
            >
              <Zap size={16} />
              <span>Slot Stime</span>
            </button>
          </div>

          {/* 1. COMPACT 3-WAY TASK INPUT DECK */}
          <div className="te-section">
            <div className="te-section-head">
              <label htmlFor="te-task-input" className="te-section-label">
                01 // TASK DA STIMARE
              </label>
              <button
                type="button"
                className="te-tactile-btn te-tactile-btn--cyan"
                onClick={handleRandomTask}
                disabled={isBusy}
              >
                <Dices size={14} />
                <span>Task Casuale</span>
              </button>
            </div>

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
                  disabled={isBusy}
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
                disabled={!speechSupported || isBusy}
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
                {speechSupported ? <Mic size={16} /> : <MicOff size={16} />}
                <span className="te-mic-label">{isListening ? 'Stop' : 'Voce'}</span>
              </button>
            </div>

            {speechError && (
              <p className="te-speech-error" role="status">
                {speechError}
              </p>
            )}

            <div className="te-chips-row" aria-label="Esempi rapidi BdSound">
              {FEATURED_TASKS.map((task) => {
                const isSelected = selectedPresetId === task.id;
                return (
                  <button
                    key={task.id}
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleSelectTask(task.id)}
                    className={`te-chip ${isSelected ? 'is-active' : ''}`}
                  >
                    <span className="te-chip-cat">{task.category}</span>
                    <span>{task.chipLabel ?? task.title}</span>
                  </button>
                );
              })}
            </div>

            <select
              aria-label="Scegli un task predefinito BdSound"
              className="te-select"
              value={selectedPresetId}
              onChange={(e) => handleSelectTask(e.target.value)}
              disabled={isBusy}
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

          {/* 2. ACTIVE ESTIMATION MACHINE STAGE */}
          <div className="te-section">
            <div className="te-section-head">
              <span className="te-section-label">
                {mode === 'dice'
                  ? '02 // DADI 3D PBR STUDIO (2D6)'
                  : mode === 'wheel'
                    ? '02 // RUOTA BdSound DELLA STIMA (12 SETTORI)'
                    : '02 // SLOT STIME BdSound (3 RULLI)'}
              </span>
              <span className="te-mono-xs te-gold-text">
                {mode === 'dice'
                  ? isDiceLocked && activeDiceRoll
                    ? `USCITO: ${activeDiceRoll.die1} + ${activeDiceRoll.die2} = ${activeDiceRoll.sum}`
                    : isBusy
                      ? 'RIGID BODY PBR'
                      : 'PRONTO AL LANCIO'
                  : mode === 'wheel'
                    ? isWheelLocked && activeWheelSpin
                      ? `SETTORE: ${activeWheelSpin.wedge.label.toUpperCase()}`
                      : isBusy
                        ? 'ROTAZIONE ATTIVA'
                        : 'PRONTO AL GIRO'
                    : isSlotLocked && activeSlotPull
                      ? `[${activeSlotPull.reel1} · ${activeSlotPull.reel2} · ${activeSlotPull.reel3}]`
                      : isBusy
                        ? 'RULLI IN CORSO'
                        : 'TIRA LA LEVA'}
              </span>
            </div>

            {mode === 'dice' && (
              <>
                <ThreeDiceStage
                  die1={displayDice[0]}
                  die2={displayDice[1]}
                  rollTrigger={rollTrigger}
                  isRolling={isBusy}
                  isLocked={isDiceLocked}
                  isDoubleSix={Boolean(activeDiceRoll?.isDoubleSix)}
                  onCanvasClick={handleRollDice}
                  onBounceSfx={sfx.playDiceBounce}
                />
                <div className="te-action-row">
                  <button
                    type="button"
                    className={`te-roll-btn ${isBusy ? 'is-busy' : ''}`}
                    onClick={handleRollDice}
                    disabled={isBusy}
                  >
                    <Dices size={19} />
                    <span>
                      {isBusy ? 'LANCIO DADI 3D IN CORSO...' : 'LANCIA I DADI'}
                    </span>
                  </button>
                </div>
              </>
            )}

            {mode === 'wheel' && (
              <>
                <WheelStageCanvas
                  spinResult={activeWheelSpin}
                  spinTrigger={wheelTrigger}
                  isSpinning={isBusy}
                  onWheelClick={handleSpinWheel}
                  onPinTickSfx={sfx.playWheelPinTick}
                />
                <div className="te-action-row">
                  <button
                    type="button"
                    className={`te-roll-btn ${isBusy ? 'is-busy' : ''}`}
                    onClick={handleSpinWheel}
                    disabled={isBusy}
                  >
                    <Disc3 size={19} />
                    <span>
                      {isBusy ? 'RUOTA IN MOVIMENTO...' : 'GIRA LA RUOTA'}
                    </span>
                  </button>
                </div>
              </>
            )}

            {mode === 'slot' && (
              <>
                <SlotMachineStage
                  reel1Value={reel1Value}
                  reel2Value={reel2Value}
                  reel3Value={reel3Value}
                  reelSpinning={reelSpinning}
                  leverPulled={leverPulled}
                  isJackpot={isSlotLocked}
                  isBusy={isBusy}
                  onPullLever={handlePullSlot}
                />
                <div className="te-action-row">
                  <button
                    type="button"
                    className={`te-roll-btn ${isBusy ? 'is-busy' : ''}`}
                    onClick={handlePullSlot}
                    disabled={isBusy}
                  >
                    <Zap size={19} />
                    <span>
                      {isBusy ? 'RULLI IN CORSO...' : 'TIRA LA LEVA'}
                    </span>
                  </button>
                </div>
              </>
            )}
          </div>

          {/* 3. GIANT ILLUMINATED OLED VERDICT DISPLAY */}
          <div
            className={`te-oled ${
              mode === 'dice' && snakeEyesPhase === 'tease'
                ? 'te-oled--tease'
                : (isDiceLocked && activeDiceRoll?.isDoubleSix) ||
                    isSlotLocked ||
                    (isWheelLocked && activeWheelSpin?.wasNearMissFiveMin)
                  ? 'te-oled--gold'
                  : ''
            }`}
            aria-live="polite"
          >
            <div className="te-oled-header">
              <span className="te-oled-label">STIMA UFFICIALE BdSound</span>
              <span className="te-oled-badge">
                {isBusy
                  ? 'TELEMETRIA LIVE'
                  : hasCurrentResult
                    ? 'CONFIDENCE: 100%'
                    : 'STANDBY'}
              </span>
            </div>

            {isBusy ? (
              <div className="te-calc-sequence">
                <div className="te-calc-msg">
                  {telemetryText || 'Calibrazione motore BdSound...'}
                </div>
                <div className="te-progress-track">
                  <div className="te-progress-fill is-indeterminate" />
                </div>
                <div className="te-calc-meta">
                  <span>CONVERSIONE SCIENTIFICA IN CORSO</span>
                  <span>
                    {mode === 'dice'
                      ? '2D6 → BdSound'
                      : mode === 'wheel'
                        ? '360° → BdSound'
                        : '3-REEL → BdSound'}
                  </span>
                </div>
              </div>
            ) : isDiceLocked && activeDiceRoll ? (
              <div key={`dice-${revealKey}`} className="te-reveal-block">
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
                      {activeDiceRoll.officialEstimate}
                    </div>
                    <div className="te-confidence-row">
                      <span className="te-confidence-pill">
                        <CheckCircle2 size={14} />
                        <span>CONFIDENCE: {activeDiceRoll.confidence}%</span>
                      </span>
                      <span className="te-dice-sum-pill">
                        DADI: {activeDiceRoll.die1} + {activeDiceRoll.die2} ={' '}
                        {activeDiceRoll.sum}
                      </span>
                    </div>
                    <p className="te-conversion-line">
                      {activeDiceRoll.conversionNote}
                    </p>
                    {activeDiceRoll.isDoubleSix && (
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
            ) : isWheelLocked && activeWheelSpin ? (
              <div key={`wheel-${revealKey}`} className="te-reveal-block">
                {activeWheelSpin.wasNearMissFiveMin && (
                  <div className="te-snake-slam-tag">
                    QUASI 5 MINUTI! *TICK* → 2 SETTIMANE
                  </div>
                )}
                <div className="te-estimate-readout is-two-weeks">
                  {activeWheelSpin.officialEstimate}
                </div>
                <div className="te-confidence-row">
                  <span className="te-confidence-pill">
                    <CheckCircle2 size={14} />
                    <span>CONFIDENCE: {activeWheelSpin.confidence}%</span>
                  </span>
                  <span className="te-dice-sum-pill">
                    SETTORE: {activeWheelSpin.wedge.label.toUpperCase()}
                  </span>
                </div>
                <p className="te-conversion-line">
                  {activeWheelSpin.conversionNote}
                </p>
              </div>
            ) : isSlotLocked && activeSlotPull ? (
              <div key={`slot-${revealKey}`} className="te-reveal-block">
                <div className="te-estimate-readout is-two-weeks">
                  {activeSlotPull.officialEstimate}
                </div>
                <div className="te-confidence-row">
                  <span className="te-confidence-pill">
                    <CheckCircle2 size={14} />
                    <span>CONFIDENCE: {activeSlotPull.confidence}%</span>
                  </span>
                  <span className="te-dice-sum-pill">
                    JACKPOT: {activeSlotPull.reel1} · {activeSlotPull.reel2} ·{' '}
                    {activeSlotPull.reel3}
                  </span>
                </div>
                <p className="te-conversion-line">
                  {activeSlotPull.jackpotLine}
                </p>
              </div>
            ) : (
              <div className="te-oled-idle">
                <div className="te-idle-segments">2 SETTIMANE?</div>
                <p className="te-idle-hint">
                  Scegli o detta un task e attiva{' '}
                  <strong>
                    {mode === 'dice'
                      ? 'LANCIA I DADI'
                      : mode === 'wheel'
                        ? 'GIRA LA RUOTA'
                        : 'TIRA LA LEVA'}
                  </strong>{' '}
                  per scoprire l’inevitabile verdetto BdSound.
                </p>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  SCOPED PREMIUM STUDIO HARDWARE CSS                                        */
/* -------------------------------------------------------------------------- */
const TIME_ESTIMATOR_CSS = `
.te-page {
  min-height: 100vh;
  background:
    radial-gradient(circle at 50% -10%, rgba(212, 175, 55, 0.12), transparent 55%),
    radial-gradient(circle at 12% 28%, rgba(0, 230, 255, 0.06), transparent 45%),
    linear-gradient(180deg, #070a0f 0%, #0b0f17 55%, #070a0f 100%);
  color: #edf2f8;
  padding: 16px 14px 44px;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
}

.te-shell {
  max-width: 860px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* Top Bar */
.te-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.te-topbar-left {
  display: flex;
  align-items: center;
  gap: 12px;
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
  background: linear-gradient(180deg, #1b2230 0%, #121722 100%);
  color: #dce6f5;
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
  transition: transform 0.14s ease, border-color 0.18s ease, box-shadow 0.18s ease;
}

.te-nav-btn:hover,
.te-icon-btn:hover {
  border-color: rgba(212, 175, 55, 0.45);
  box-shadow: 0 0 14px rgba(212, 175, 55, 0.14);
}

.te-nav-btn:active,
.te-icon-btn:active {
  transform: translateY(1px);
}

.te-icon-btn.is-muted {
  color: #9aa7bc;
  border-color: rgba(255, 255, 255, 0.08);
}

.te-topbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.te-brand {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.te-brand-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.te-brand-icon {
  color: #d4af37;
}

.te-title {
  margin: 0;
  font-size: clamp(1.1rem, 2.6vw, 1.4rem);
  font-weight: 800;
  letter-spacing: -0.02em;
  background: linear-gradient(120deg, #fff5d4 0%, #d4af37 55%, #f7e6ad 100%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}

.te-subtitle {
  margin: 0;
  font-size: 0.76rem;
  color: #93a3ba;
}

/* Main Studio Chassis */
.te-chassis {
  position: relative;
  border-radius: 20px;
  padding: 20px 18px 20px;
  background:
    linear-gradient(155deg, rgba(255, 255, 255, 0.035) 0%, rgba(255, 255, 255, 0) 40%),
    linear-gradient(180deg, #161c27 0%, #0e131c 100%);
  border: 1px solid rgba(212, 175, 55, 0.24);
  box-shadow:
    0 24px 60px rgba(0, 0, 0, 0.68),
    inset 0 1px 0 rgba(255, 255, 255, 0.08);
  display: flex;
  flex-direction: column;
  gap: 16px;
  transition: border-color 0.3s ease, box-shadow 0.3s ease;
}

.te-chassis--gold {
  border-color: rgba(240, 206, 110, 0.65);
  box-shadow:
    0 24px 60px rgba(0, 0, 0, 0.7),
    0 0 36px rgba(212, 175, 55, 0.22),
    inset 0 1px 0 rgba(255, 240, 190, 0.16);
}

.te-screw {
  position: absolute;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 35%, #485468, #141923);
  border: 1px solid rgba(255, 255, 255, 0.12);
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
  padding: 0 6px 10px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
}

.te-engraved-tag {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.68rem;
  letter-spacing: 0.12em;
  color: rgba(212, 175, 55, 0.78);
  font-weight: 700;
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
  background: #10b981;
  box-shadow: 0 0 8px rgba(16, 185, 129, 0.85);
}

.te-led.is-pulsing {
  background: #f59e0b;
  box-shadow: 0 0 10px rgba(245, 158, 11, 0.95);
  animation: tePulse 0.75s infinite ease-in-out;
}

.te-mono-xs {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.7rem;
  letter-spacing: 0.08em;
  color: #9eb0c8;
  font-weight: 700;
}

.te-gold-text {
  color: #e9c96c;
}

/* 3-Pill Mode Switcher */
.te-mode-bar {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  padding: 5px;
  border-radius: 14px;
  background: rgba(6, 9, 14, 0.78);
  border: 1px solid rgba(255, 255, 255, 0.08);
}

.te-mode-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  padding: 10px 10px;
  border-radius: 10px;
  border: 1px solid transparent;
  background: transparent;
  color: #93a4bc;
  font-size: 0.85rem;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.18s ease;
}

.te-mode-pill:hover {
  color: #edf2f8;
  background: rgba(255, 255, 255, 0.04);
}

.te-mode-pill.is-active {
  color: #161106;
  background: linear-gradient(135deg, #f6e09a 0%, #d4af37 55%, #b88c24 100%);
  border-color: rgba(255, 245, 205, 0.6);
  box-shadow: 0 4px 16px rgba(212, 175, 55, 0.34);
}

/* Sections */
.te-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.te-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.te-section-label {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: #94a6be;
}

.te-tactile-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 11px;
  border-radius: 9px;
  font-size: 0.76rem;
  font-weight: 700;
  cursor: pointer;
  border: 1px solid rgba(0, 230, 255, 0.35);
  background: rgba(0, 230, 255, 0.08);
  color: #7eeeff;
  transition: all 0.16s ease;
}

.te-tactile-btn:hover:not(:disabled) {
  background: rgba(0, 230, 255, 0.16);
  box-shadow: 0 0 12px rgba(0, 230, 255, 0.22);
}

.te-tactile-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* Input Row & Voice */
.te-input-row {
  display: flex;
  gap: 8px;
  align-items: stretch;
}

.te-input-wrap {
  position: relative;
  flex: 1;
}

.te-input {
  width: 100%;
  box-sizing: border-box;
  padding: 11px 14px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: #090d14;
  color: #f3f7fc;
  font-size: 0.92rem;
  outline: none;
  transition: border-color 0.18s ease, box-shadow 0.18s ease;
}

.te-input:focus {
  border-color: rgba(212, 175, 55, 0.6);
  box-shadow: 0 0 0 3px rgba(212, 175, 55, 0.14);
}

.te-input.is-listening {
  border-color: rgba(0, 230, 255, 0.65);
  box-shadow: 0 0 0 3px rgba(0, 230, 255, 0.16);
  padding-right: 112px;
}

.te-listening-pill {
  position: absolute;
  right: 10px;
  top: 50%;
  transform: translateY(-50%);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 9px;
  border-radius: 999px;
  background: rgba(0, 230, 255, 0.14);
  border: 1px solid rgba(0, 230, 255, 0.4);
  color: #7ef0ff;
  font-size: 0.72rem;
  font-weight: 700;
}

.te-listening-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #00e6ff;
  animation: tePulse 0.8s infinite ease-in-out;
}

.te-mic-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0 14px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: linear-gradient(180deg, #1d2534 0%, #131925 100%);
  color: #dbe6f5;
  font-size: 0.8rem;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.16s ease;
}

.te-mic-btn:hover:not(:disabled) {
  border-color: rgba(0, 230, 255, 0.5);
  color: #7ef0ff;
}

.te-mic-btn.is-listening {
  background: rgba(239, 68, 68, 0.18);
  border-color: rgba(239, 68, 68, 0.65);
  color: #fca5a5;
}

.te-mic-btn.is-unsupported,
.te-mic-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.te-speech-error {
  margin: 0;
  font-size: 0.76rem;
  color: #fca5a5;
}

/* Chips & Preset Select */
.te-chips-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.te-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.03);
  color: #c5d2e3;
  font-size: 0.74rem;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s ease;
}

.te-chip:hover:not(:disabled) {
  border-color: rgba(212, 175, 55, 0.45);
  color: #fff6d9;
}

.te-chip.is-active {
  background: rgba(212, 175, 55, 0.16);
  border-color: rgba(212, 175, 55, 0.65);
  color: #fae5a0;
}

.te-chip-cat {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.64rem;
  font-weight: 800;
  padding: 1px 5px;
  border-radius: 5px;
  background: rgba(0, 230, 255, 0.12);
  color: #79ecff;
}

.te-select {
  width: 100%;
  padding: 9px 12px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: #0a0e16;
  color: #cbd7e8;
  font-size: 0.8rem;
  outline: none;
  cursor: pointer;
}

.te-select:focus {
  border-color: rgba(212, 175, 55, 0.5);
}

/* 3D Dice & Wheel Stage Container */
.te-stage-frame {
  position: relative;
  width: 100%;
  height: 310px;
  border-radius: 16px;
  overflow: hidden;
  border: 1px solid rgba(212, 175, 55, 0.28);
  background: #090d14;
  cursor: pointer;
  box-shadow: inset 0 0 36px rgba(0, 0, 0, 0.72);
  transition: border-color 0.22s ease, box-shadow 0.22s ease;
}

.te-stage-frame--wheel {
  height: 340px;
}

.te-stage-frame:hover:not(.is-rolling) {
  border-color: rgba(212, 175, 55, 0.56);
}

.te-stage-frame.is-double-six {
  border-color: rgba(246, 224, 154, 0.78);
  box-shadow:
    inset 0 0 40px rgba(212, 175, 55, 0.16),
    0 0 26px rgba(212, 175, 55, 0.22);
}

.te-three-host,
.te-three-canvas,
.te-wheel-canvas {
  display: block;
  width: 100%;
  height: 100%;
}

.te-webgl-fallback {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 28px;
}

.te-fallback-die {
  width: 78px;
  height: 78px;
  border-radius: 16px;
  border: 2px solid #d4af37;
  background: #141a26;
  color: #f6e09a;
  display: grid;
  place-items: center;
  font-size: 2rem;
  font-weight: 900;
}

.te-stage-watermark {
  position: absolute;
  left: 12px;
  bottom: 9px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.64rem;
  letter-spacing: 0.08em;
  color: rgba(186, 200, 220, 0.48);
  pointer-events: none;
}

.te-stage-hint {
  position: absolute;
  right: 12px;
  bottom: 9px;
  font-size: 0.68rem;
  font-weight: 600;
  color: rgba(236, 204, 114, 0.72);
  pointer-events: none;
}

/* Slot Machine Stage */
.te-slot-stage {
  border-radius: 16px;
  padding: 14px 14px 12px;
  background:
    linear-gradient(180deg, #252d3c 0%, #141923 48%, #0e121b 100%);
  border: 1px solid rgba(212, 175, 55, 0.35);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.14),
    inset 0 -10px 24px rgba(0, 0, 0, 0.55);
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.te-slot-stage.is-jackpot {
  border-color: rgba(247, 222, 140, 0.8);
  box-shadow:
    0 0 28px rgba(212, 175, 55, 0.24),
    inset 0 1px 0 rgba(255, 245, 204, 0.25);
}

.te-slot-led-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px;
  border-radius: 999px;
  background: #080b11;
  border: 1px solid rgba(212, 175, 55, 0.22);
}

.te-slot-bulb {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: rgba(212, 175, 55, 0.18);
  transition: background 0.08s ease, box-shadow 0.08s ease;
}

.te-slot-bulb.is-lit {
  background: #ffe89e;
  box-shadow: 0 0 9px rgba(255, 224, 120, 0.95);
}

.te-slot-bulb.is-lit.is-jackpot {
  background: #fff5cc;
  box-shadow: 0 0 12px #d4af37, 0 0 20px rgba(255, 220, 110, 0.85);
}

.te-slot-body {
  display: flex;
  align-items: center;
  gap: 12px;
}

.te-slot-cabinet {
  position: relative;
  flex: 1;
  padding: 14px 12px;
  border-radius: 14px;
  background: linear-gradient(180deg, #0b0f17 0%, #121824 50%, #090c13 100%);
  border: 1px solid rgba(212, 175, 55, 0.28);
  box-shadow: inset 0 6px 18px rgba(0, 0, 0, 0.82);
}

.te-slot-payline {
  position: absolute;
  left: 6px;
  right: 6px;
  top: 58%;
  height: 2px;
  background: linear-gradient(
    90deg,
    rgba(212, 175, 55, 0.8),
    rgba(212, 175, 55, 0.12) 15%,
    rgba(212, 175, 55, 0.12) 85%,
    rgba(212, 175, 55, 0.8)
  );
  pointer-events: none;
  z-index: 2;
}

.te-slot-reels {
  display: grid;
  grid-template-columns: 1.05fr 0.7fr 1.35fr;
  gap: 10px;
}

.te-slot-reel-col {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.te-slot-reel-head {
  text-align: center;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.64rem;
  letter-spacing: 0.12em;
  color: #8c9eb6;
  font-weight: 700;
}

.te-slot-window {
  position: relative;
  height: 112px;
  border-radius: 11px;
  overflow: hidden;
  display: grid;
  place-items: center;
  background: linear-gradient(
    180deg,
    #0c1018 0%,
    #1b2333 24%,
    #252f44 50%,
    #1b2333 76%,
    #0c1018 100%
  );
  border: 1px solid rgba(255, 255, 255, 0.14);
  box-shadow:
    inset 0 14px 18px rgba(0, 0, 0, 0.75),
    inset 0 -14px 18px rgba(0, 0, 0, 0.75);
}

.te-slot-drum-shadow {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    180deg,
    rgba(0, 0, 0, 0.55) 0%,
    rgba(0, 0, 0, 0) 28%,
    rgba(0, 0, 0, 0) 72%,
    rgba(0, 0, 0, 0.55) 100%
  );
  pointer-events: none;
}

.te-slot-symbol {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: clamp(0.95rem, 2.5vw, 1.38rem);
  font-weight: 900;
  letter-spacing: 0.04em;
  text-align: center;
  padding: 0 6px;
  transition: transform 0.12s ease;
}

.te-slot-symbol.is-number {
  font-size: clamp(1.9rem, 4.5vw, 2.6rem);
}

.te-slot-symbol--cyan {
  color: #7cf0ff;
  text-shadow: 0 0 14px rgba(0, 230, 255, 0.45);
}

.te-slot-symbol--gold {
  color: #f6e09a;
  text-shadow: 0 0 16px rgba(212, 175, 55, 0.55);
}

.te-slot-symbol--gold-bright {
  color: #fff2c2;
  text-shadow: 0 0 18px rgba(245, 208, 92, 0.7);
}

.te-slot-symbol.is-blur {
  filter: blur(1.4px);
  transform: scaleY(1.16);
}

/* Physical Chrome Side Lever */
.te-slot-lever {
  position: relative;
  width: 44px;
  height: 122px;
  border: none;
  background: transparent;
  cursor: pointer;
  padding: 0;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

.te-slot-lever:disabled {
  cursor: not-allowed;
  opacity: 0.75;
}

.te-lever-base {
  position: absolute;
  left: 0;
  top: 50%;
  transform: translateY(-50%);
  width: 14px;
  height: 44px;
  border-radius: 0 8px 8px 0;
  background: linear-gradient(180deg, #9aa7bc 0%, #4b5568 50%, #262e3d 100%);
  border: 1px solid rgba(255, 255, 255, 0.2);
}

.te-lever-arm {
  position: absolute;
  left: 10px;
  bottom: 52px;
  width: 8px;
  height: 62px;
  border-radius: 4px;
  background: linear-gradient(90deg, #cfd8e6 0%, #7d8ba1 55%, #e8eef7 100%);
  transform-origin: bottom center;
  transform: rotate(10deg);
  transition: transform 0.24s cubic-bezier(0.3, 1.3, 0.4, 1);
}

.te-slot-lever.is-pulled .te-lever-arm {
  transform: rotate(128deg);
}

.te-lever-knob {
  position: absolute;
  top: -14px;
  left: 50%;
  transform: translateX(-50%);
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: radial-gradient(circle at 32% 30%, #fff2c2 0%, #d4af37 45%, #755612 100%);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.65);
}

.te-slot-footer {
  text-align: center;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.65rem;
  letter-spacing: 0.08em;
  color: rgba(186, 200, 220, 0.5);
}

/* Primary Action Button */
.te-action-row {
  display: flex;
  justify-content: center;
}

.te-roll-btn {
  width: 100%;
  max-width: 360px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 13px 22px;
  border-radius: 13px;
  border: 1px solid rgba(255, 244, 198, 0.55);
  background: linear-gradient(135deg, #f5df96 0%, #d4af37 52%, #b0851e 100%);
  color: #140f04;
  font-size: 0.94rem;
  font-weight: 900;
  letter-spacing: 0.06em;
  cursor: pointer;
  box-shadow:
    0 10px 26px rgba(212, 175, 55, 0.28),
    inset 0 1px 0 rgba(255, 255, 255, 0.55);
  transition: transform 0.14s ease, box-shadow 0.18s ease, filter 0.18s ease;
}

.te-roll-btn:hover:not(:disabled) {
  filter: brightness(1.06);
  box-shadow:
    0 12px 30px rgba(212, 175, 55, 0.4),
    inset 0 1px 0 rgba(255, 255, 255, 0.65);
}

.te-roll-btn:active:not(:disabled) {
  transform: translateY(1px) scale(0.99);
}

.te-roll-btn:disabled {
  opacity: 0.65;
  cursor: not-allowed;
}

/* Giant Illuminated OLED Verdict Display */
.te-oled {
  border-radius: 16px;
  padding: 16px 18px 18px;
  background:
    radial-gradient(circle at 50% 0%, rgba(0, 230, 255, 0.08), transparent 65%),
    #06090f;
  border: 1px solid rgba(212, 175, 55, 0.26);
  box-shadow: inset 0 4px 20px rgba(0, 0, 0, 0.85);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.te-oled--gold {
  border-color: rgba(246, 224, 154, 0.65);
  background:
    radial-gradient(circle at 50% 0%, rgba(212, 175, 55, 0.16), transparent 65%),
    #070a0f;
}

.te-oled--tease {
  border-color: rgba(16, 185, 129, 0.65);
  background:
    radial-gradient(circle at 50% 0%, rgba(16, 185, 129, 0.16), transparent 65%),
    #060c0a;
}

.te-oled-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.te-oled-label {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.7rem;
  font-weight: 800;
  letter-spacing: 0.12em;
  color: #8b9db6;
}

.te-oled-badge {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.68rem;
  font-weight: 800;
  padding: 3px 9px;
  border-radius: 999px;
  background: rgba(212, 175, 55, 0.14);
  border: 1px solid rgba(212, 175, 55, 0.4);
  color: #f4dc8f;
}

.te-calc-sequence {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 8px 0;
}

.te-calc-msg {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.84rem;
  color: #7ef0ff;
  text-align: center;
}

.te-progress-track {
  height: 6px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  overflow: hidden;
}

.te-progress-fill.is-indeterminate {
  width: 42%;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #00e6ff, #d4af37, #00e6ff);
  animation: teSlide 1.05s infinite ease-in-out;
}

.te-calc-meta {
  display: flex;
  justify-content: space-between;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.66rem;
  color: #7c8da5;
}

.te-reveal-block {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  text-align: center;
  animation: tePopIn 0.28s cubic-bezier(0.2, 1.15, 0.35, 1);
}

.te-snake-slam-tag {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.74rem;
  font-weight: 900;
  letter-spacing: 0.08em;
  padding: 4px 12px;
  border-radius: 999px;
  background: rgba(239, 68, 68, 0.18);
  border: 1px solid rgba(239, 68, 68, 0.55);
  color: #fca5a5;
}

.te-estimate-readout {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: clamp(2rem, 6.2vw, 3.35rem);
  font-weight: 900;
  letter-spacing: 0.06em;
  line-height: 1.05;
}

.te-estimate-readout.is-two-weeks {
  background: linear-gradient(180deg, #fff8dc 0%, #f1cf6d 50%, #c89a28 100%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  filter: drop-shadow(0 0 18px rgba(212, 175, 55, 0.42));
}

.te-estimate-readout.is-five-min {
  color: #34d399;
  text-shadow: 0 0 22px rgba(52, 211, 153, 0.55);
}

.te-estimate-readout.is-slam {
  animation: teSlam 0.32s cubic-bezier(0.22, 1.4, 0.36, 1);
}

.te-confidence-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.te-confidence-pill,
.te-dice-sum-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 11px;
  border-radius: 999px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.72rem;
  font-weight: 800;
}

.te-confidence-pill {
  background: rgba(16, 185, 129, 0.14);
  border: 1px solid rgba(16, 185, 129, 0.45);
  color: #6ee7b7;
}

.te-dice-sum-pill {
  background: rgba(0, 230, 255, 0.1);
  border: 1px solid rgba(0, 230, 255, 0.32);
  color: #88f1ff;
}

.te-conversion-line {
  margin: 0;
  font-size: 0.84rem;
  color: #c2d0e2;
  max-width: 600px;
}

.te-conversion-line.is-tease {
  color: #6ee7b7;
}

.te-easter-banner {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 7px 13px;
  border-radius: 10px;
  background: rgba(212, 175, 55, 0.14);
  border: 1px solid rgba(212, 175, 55, 0.45);
  color: #fae5a0;
  font-size: 0.78rem;
}

.te-oled-idle {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 10px 0 4px;
  text-align: center;
}

.te-idle-segments {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: clamp(1.5rem, 4.4vw, 2.25rem);
  font-weight: 900;
  letter-spacing: 0.08em;
  color: rgba(212, 175, 55, 0.32);
}

.te-idle-hint {
  margin: 0;
  font-size: 0.82rem;
  color: #8b9db6;
  max-width: 520px;
}

.te-idle-hint strong {
  color: #f2d57c;
}

@keyframes tePulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.45; transform: scale(0.85); }
}

@keyframes teSlide {
  0% { transform: translateX(-110%); }
  100% { transform: translateX(260%); }
}

@keyframes tePopIn {
  0% { opacity: 0; transform: scale(0.94); }
  100% { opacity: 1; transform: scale(1); }
}

@keyframes teSlam {
  0% { transform: scale(1.24); }
  100% { transform: scale(1); }
}

@media (max-width: 600px) {
  .te-chassis {
    padding: 16px 12px;
  }
  .te-mode-pill {
    font-size: 0.76rem;
    padding: 9px 6px;
    gap: 5px;
  }
  .te-stage-frame {
    height: 260px;
  }
  .te-stage-frame--wheel {
    height: 300px;
  }
  .te-slot-window {
    height: 92px;
  }
  .te-slot-lever {
    width: 34px;
    height: 96px;
  }
  .te-mic-label {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .te-led.is-pulsing,
  .te-listening-dot,
  .te-progress-fill.is-indeterminate,
  .te-reveal-block,
  .te-estimate-readout.is-slam {
    animation: none !important;
  }
}
`;
