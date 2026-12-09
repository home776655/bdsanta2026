import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import type { BreathPattern } from '../types';

export interface BreathingOrbProps {
  pattern: BreathPattern;
  running: boolean;
  elapsedSec: number;
  theme?: string;
  onToggleRun: () => void;
  /** Fill the parent height (flex child) instead of clamp(320px, 54dvh, 430px). */
  fill?: boolean;
}

type OrbThemeId =
  | 'morning-boot'
  | 'pre-meeting-buffer'
  | 'emergency-cooling'
  | 'incremental-peace'
  | 'smart-working-reset';

type PhaseKey = 'inhale' | 'hold' | 'exhale' | 'rest';

type PhaseMeta = {
  key: PhaseKey;
  label: 'INSPIRA' | 'TRATTIENI' | 'ESPIRA' | 'PAUSA';
  duration: number;
};

type BreathState = {
  key: PhaseKey;
  label: PhaseMeta['label'];
  remainingSec: number;
  phaseProgress: number;
  expansion: number;
};

type Rgb = readonly [number, number, number];

type PhaseWeights = {
  inhale: number;
  hold: number;
  exhale: number;
  rest: number;
  idle: number;
};

type StageDims = {
  width: number;
  height: number;
};

type DawnParticle = {
  xNorm: number;
  yNorm: number;
  speed: number;
  swayFreq: number;
  swayAmp: number;
  radius: number;
  alpha: number;
  phase: number;
  tint: number;
};

type BokehOrb = {
  xNorm: number;
  yNorm: number;
  vx: number;
  vy: number;
  radiusFrac: number;
  alpha: number;
  phase: number;
  colorIdx: 0 | 1 | 2;
};

type CoolingVapor = {
  xOffset: number;
  yProgress: number;
  speed: number;
  radiusFrac: number;
  curlPhase: number;
  curlAmp: number;
  alpha: number;
  isParticle: boolean;
};

type SpaceDust = {
  xNorm: number;
  yOffset: number;
  speed: number;
  size: number;
  alpha: number;
  twinklePhase: number;
  twinkleSpeed: number;
  tint: 0 | 1 | 2;
  frontLayer: boolean;
};

type StarPoint = {
  xNorm: number;
  yNorm: number;
  depth: number;
  size: number;
  alpha: number;
  twinklePhase: number;
};

type SimState = {
  time: number;
  renderedExpansion: number;
  jumpOffset: number;
  thermalHeat: number;
  thermalJumpOffset: number;
  wasRunning: boolean;
  lastPatternSig: string;
  weights: PhaseWeights;
  dawnParticles: DawnParticle[];
  bokehOrbs: BokehOrb[];
  coolingVapors: CoolingVapor[];
  spaceDust: SpaceDust[];
  stars: StarPoint[];
};

const GOLD_RGB: Rgb = [212, 175, 55];
const CHAMPAGNE_RGB: Rgb = [246, 226, 156];
const CYAN_RGB: Rgb = [0, 230, 255];

function resolveOrbTheme(theme?: string): OrbThemeId {
  switch (theme) {
    case 'morning-boot':
    case 'pre-meeting-buffer':
    case 'emergency-cooling':
    case 'incremental-peace':
    case 'smart-working-reset':
      return theme;
    default:
      return 'incremental-peace';
  }
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function easeSinusoidal(p: number): number {
  return 0.5 - 0.5 * Math.cos(Math.PI * clamp01(p));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = clamp01(t);
  return [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ];
}

function rgbaStr(rgb: Rgb, alpha: number): string {
  const r = Math.round(rgb[0]);
  const g = Math.round(rgb[1]);
  const b = Math.round(rgb[2]);
  const a = clamp01(alpha);
  return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
}

function patternSignature(p: BreathPattern): string {
  return `${p.inhaleSec}:${p.holdSec}:${p.exhaleSec}:${p.restSec}`;
}

/**
 * Pure deterministic mapping from elapsedSec + BreathPattern -> phase, remainingSec, expansion.
 * Used identically for both Canvas 2D motion and the HTML countdown display.
 */
function computeBreathState(pattern: BreathPattern, elapsedSec: number): BreathState {
  const rawPhases: PhaseMeta[] = [
    { key: 'inhale', label: 'INSPIRA', duration: Math.max(0, pattern.inhaleSec) },
    { key: 'hold', label: 'TRATTIENI', duration: Math.max(0, pattern.holdSec) },
    { key: 'exhale', label: 'ESPIRA', duration: Math.max(0, pattern.exhaleSec) },
    { key: 'rest', label: 'PAUSA', duration: Math.max(0, pattern.restSec) },
  ];

  const phases = rawPhases.filter((p) => p.duration > 0);
  if (phases.length === 0) {
    return {
      key: 'inhale',
      label: 'INSPIRA',
      remainingSec: 4,
      phaseProgress: 0,
      expansion: 0,
    };
  }

  const totalCycle = phases.reduce((acc, item) => acc + item.duration, 0);
  const safeElapsed = Number.isFinite(elapsedSec) ? Math.max(0, elapsedSec) : 0;
  const posInCycle = safeElapsed % totalCycle;

  let cursor = 0;
  let current = phases[phases.length - 1];
  let elapsedInPhase = 0;

  for (let i = 0; i < phases.length; i += 1) {
    const phase = phases[i];
    if (posInCycle < cursor + phase.duration - 1e-9 || i === phases.length - 1) {
      current = phase;
      elapsedInPhase = Math.max(0, posInCycle - cursor);
      break;
    }
    cursor += phase.duration;
  }

  const phaseProgress = clamp01(elapsedInPhase / current.duration);
  const remainingSec = Math.max(1, Math.ceil(current.duration - elapsedInPhase));

  let expansion = 0;
  if (current.key === 'inhale') {
    expansion = easeSinusoidal(phaseProgress);
  } else if (current.key === 'hold') {
    expansion = 1;
  } else if (current.key === 'exhale') {
    expansion = 1 - easeSinusoidal(phaseProgress);
  } else {
    expansion = 0;
  }

  return {
    key: current.key,
    label: current.label,
    remainingSec,
    phaseProgress,
    expansion,
  };
}

function createInitialSimState(): SimState {
  const dawnParticles: DawnParticle[] = [];
  for (let i = 0; i < 34; i += 1) {
    dawnParticles.push({
      xNorm: 0.14 + ((i * 37) % 73) / 100,
      yNorm: ((i * 29) % 100) / 100,
      speed: 0.055 + ((i * 7) % 8) * 0.011,
      swayFreq: 0.6 + ((i * 3) % 5) * 0.22,
      swayAmp: 0.014 + ((i * 5) % 4) * 0.006,
      radius: i % 5 === 0 ? 3.2 : i % 2 === 0 ? 2.1 : 1.4,
      alpha: 0.35 + ((i * 11) % 5) * 0.1,
      phase: (i * 1.47) % (Math.PI * 2),
      tint: i % 3,
    });
  }

  const bokehOrbs: BokehOrb[] = [];
  for (let i = 0; i < 24; i += 1) {
    bokehOrbs.push({
      xNorm: 0.06 + ((i * 43) % 88) / 100,
      yNorm: 0.06 + ((i * 31) % 86) / 100,
      vx: (((i % 2 === 0 ? 1 : -1) * (2 + (i % 5))) / 1000) * 1.4,
      vy: (-0.008 - (i % 4) * 0.003),
      radiusFrac: 0.014 + ((i * 7) % 7) * 0.007,
      alpha: 0.14 + ((i * 5) % 5) * 0.06,
      phase: (i * 1.13) % (Math.PI * 2),
      colorIdx: (i % 3) as 0 | 1 | 2,
    });
  }

  const coolingVapors: CoolingVapor[] = [];
  for (let i = 0; i < 42; i += 1) {
    const isParticle = i >= 18;
    coolingVapors.push({
      xOffset: -0.34 + (((i * 23) % 69) / 100),
      yProgress: (i * 0.137) % 1,
      speed: isParticle ? 0.2 + (i % 6) * 0.032 : 0.11 + (i % 5) * 0.022,
      radiusFrac: isParticle ? 0.006 + (i % 4) * 0.003 : 0.045 + (i % 5) * 0.016,
      curlPhase: (i * 1.29) % (Math.PI * 2),
      curlAmp: 0.025 + (i % 4) * 0.01,
      alpha: isParticle ? 0.45 + (i % 4) * 0.12 : 0.11 + (i % 4) * 0.03,
      isParticle,
    });
  }

  const spaceDust: SpaceDust[] = [];
  for (let i = 0; i < 96; i += 1) {
    const bandSign = i % 2 === 0 ? 1 : -1;
    const spread = Math.pow(((i * 19) % 100) / 100, 1.35) * 0.17;
    spaceDust.push({
      xNorm: ((i * 29) % 100) / 100,
      yOffset: bandSign * spread,
      speed: 0.012 + ((i * 7) % 6) * 0.004,
      size: i % 9 === 0 ? 2.8 : i % 3 === 0 ? 1.9 : 1.15,
      alpha: 0.36 + ((i * 13) % 6) * 0.1,
      twinklePhase: (i * 1.71) % (Math.PI * 2),
      twinkleSpeed: 1.4 + (i % 5) * 0.42,
      tint: (i % 3) as 0 | 1 | 2,
      frontLayer: i % 4 === 0,
    });
  }

  const stars: StarPoint[] = [];
  for (let i = 0; i < 42; i += 1) {
    stars.push({
      xNorm: ((i * 53 + 11) % 100) / 100,
      yNorm: ((i * 37 + 17) % 100) / 100,
      depth: 0.3 + ((i * 13) % 7) * 0.1,
      size: i % 7 === 0 ? 1.7 : 1.0,
      alpha: 0.22 + ((i * 7) % 5) * 0.1,
      twinklePhase: (i * 2.13) % (Math.PI * 2),
    });
  }

  return {
    time: 0,
    renderedExpansion: 0.24,
    jumpOffset: 0,
    thermalHeat: 0.72,
    thermalJumpOffset: 0,
    wasRunning: false,
    lastPatternSig: '',
    weights: { inhale: 0, hold: 0, exhale: 0, rest: 0, idle: 1 },
    dawnParticles,
    bokehOrbs,
    coolingVapors,
    spaceDust,
    stars,
  };
}

function getButtonAccent(
  themeId: OrbThemeId,
  phaseKey: PhaseKey,
  running: boolean,
): {
  border: string;
  glow: string;
  labelColor: string;
  ringColor: string;
  playColor: string;
} {
  if (!running) {
    switch (themeId) {
      case 'morning-boot':
        return {
          border: 'rgba(246, 226, 156, 0.56)',
          glow: 'rgba(212, 175, 55, 0.28)',
          labelColor: '#F6E29C',
          ringColor: 'rgba(246, 226, 156, 0.75)',
          playColor: '#F6E29C',
        };
      case 'pre-meeting-buffer':
        return {
          border: 'rgba(0, 230, 255, 0.54)',
          glow: 'rgba(0, 230, 255, 0.25)',
          labelColor: '#BAE6FD',
          ringColor: 'rgba(0, 230, 255, 0.8)',
          playColor: '#7DD3FC',
        };
      case 'emergency-cooling':
        return {
          border: 'rgba(245, 158, 11, 0.56)',
          glow: 'rgba(245, 158, 11, 0.26)',
          labelColor: '#FDE68A',
          ringColor: 'rgba(56, 189, 248, 0.8)',
          playColor: '#FCD34D',
        };
      case 'incremental-peace':
        return {
          border: 'rgba(248, 194, 168, 0.56)',
          glow: 'rgba(212, 175, 55, 0.28)',
          labelColor: '#FDE6D8',
          ringColor: 'rgba(246, 226, 156, 0.82)',
          playColor: '#F6E29C',
        };
      case 'smart-working-reset':
        return {
          border: 'rgba(0, 230, 255, 0.56)',
          glow: 'rgba(16, 185, 129, 0.28)',
          labelColor: '#A5F3FC',
          ringColor: 'rgba(0, 230, 255, 0.82)',
          playColor: '#67E8F9',
        };
    }
  }

  switch (phaseKey) {
    case 'inhale':
      return {
        border:
          themeId === 'incremental-peace' || themeId === 'morning-boot'
            ? 'rgba(246, 226, 156, 0.72)'
            : 'rgba(0, 230, 255, 0.72)',
        glow:
          themeId === 'emergency-cooling'
            ? 'rgba(249, 115, 22, 0.34)'
            : 'rgba(0, 230, 255, 0.32)',
        labelColor:
          themeId === 'morning-boot' || themeId === 'incremental-peace'
            ? '#FEF3C7'
            : '#CFFAFE',
        ringColor:
          themeId === 'morning-boot' || themeId === 'incremental-peace'
            ? '#F6E29C'
            : '#00E6FF',
        playColor: '#E2E8F0',
      };
    case 'hold':
      return {
        border: 'rgba(246, 226, 156, 0.78)',
        glow: 'rgba(212, 175, 55, 0.36)',
        labelColor: '#FEF3C7',
        ringColor: '#F6E29C',
        playColor: '#F6E29C',
      };
    case 'exhale':
      return {
        border:
          themeId === 'emergency-cooling'
            ? 'rgba(56, 189, 248, 0.74)'
            : 'rgba(110, 231, 183, 0.68)',
        glow:
          themeId === 'emergency-cooling'
            ? 'rgba(0, 230, 255, 0.32)'
            : 'rgba(16, 185, 129, 0.28)',
        labelColor:
          themeId === 'emergency-cooling' ? '#BAE6FD' : '#D1FAE5',
        ringColor:
          themeId === 'emergency-cooling' ? '#38BDF8' : '#6EE7B7',
        playColor: '#E2E8F0',
      };
    case 'rest':
      return {
        border: 'rgba(148, 186, 216, 0.46)',
        glow: 'rgba(59, 130, 246, 0.2)',
        labelColor: '#CBD5E1',
        ringColor: '#94A3B8',
        playColor: '#CBD5E1',
      };
  }
}

/* ============================================================================
 * SCENE 1: morning-boot — Nucleo Energetico che si accende gradualmente
 * ============================================================================ */
function drawMorningBootScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  sim: SimState,
  exp: number,
  dt: number,
  motionScale: number,
): void {
  const cx = w * 0.5;
  const horizonY = h * 0.675;
  const minDim = Math.min(w, h);
  const ignition = clamp01(0.24 + 0.76 * exp + 0.12 * sim.weights.hold);
  const coreY = h * (0.425 - 0.024 * exp);

  // 1. Deep Indigo Sky + Warm Horizon Sunset Glow
  const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
  skyGrad.addColorStop(0, '#050914');
  skyGrad.addColorStop(0.55, '#0F152B');
  skyGrad.addColorStop(0.85, rgbaStr([58, 42, 48], 0.88));
  skyGrad.addColorStop(1, rgbaStr([128, 86, 40], 0.5 + 0.35 * ignition));
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, horizonY + 2);

  // Horizon radial solar warmth
  const horizonBloom = ctx.createRadialGradient(
    cx,
    horizonY - h * 0.04,
    minDim * 0.02,
    cx,
    horizonY,
    w * 0.68,
  );
  horizonBloom.addColorStop(0, rgbaStr([255, 226, 152], 0.44 * ignition));
  horizonBloom.addColorStop(0.35, rgbaStr([212, 160, 58], 0.26 * ignition));
  horizonBloom.addColorStop(0.72, rgbaStr([56, 72, 128], 0.14));
  horizonBloom.addColorStop(1, 'rgba(7, 13, 23, 0)');
  ctx.fillStyle = horizonBloom;
  ctx.fillRect(0, 0, w, horizonY + h * 0.12);

  // 2. Vertical Soft Light Pillar + Gentle Dawn Rays
  ctx.save();
  ctx.globalCompositeOperation = 'screen';

  const pillarHalfW = minDim * (0.095 + 0.055 * ignition);
  const pillarGrad = ctx.createLinearGradient(cx - pillarHalfW, 0, cx + pillarHalfW, 0);
  pillarGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
  pillarGrad.addColorStop(0.28, rgbaStr([0, 224, 250], 0.15 * ignition));
  pillarGrad.addColorStop(0.45, rgbaStr([186, 250, 255], 0.32 * ignition));
  pillarGrad.addColorStop(0.5, rgbaStr([255, 250, 232], 0.48 * ignition));
  pillarGrad.addColorStop(0.55, rgbaStr([186, 250, 255], 0.32 * ignition));
  pillarGrad.addColorStop(0.72, rgbaStr([0, 224, 250], 0.15 * ignition));
  pillarGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');

  ctx.fillStyle = pillarGrad;
  ctx.globalAlpha = 0.72 + 0.28 * ignition;
  ctx.fillRect(cx - pillarHalfW, 0, pillarHalfW * 2, horizonY);

  // Subtle vertical mask taper near top
  const topFade = ctx.createLinearGradient(0, 0, 0, h * 0.24);
  topFade.addColorStop(0, 'rgba(5, 9, 20, 0.92)');
  topFade.addColorStop(1, 'rgba(5, 9, 20, 0)');
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = topFade;
  ctx.fillRect(cx - pillarHalfW, 0, pillarHalfW * 2, h * 0.24);

  // Soft diagonal sunrise shafts from horizon
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = 1;
  for (let i = -3; i <= 3; i += 1) {
    if (i === 0) continue;
    const spread = i * 0.22 + Math.sin(sim.time * 0.4 + i) * 0.03;
    const topX = cx + Math.sin(spread) * h * 0.72;
    const topHalf = minDim * 0.07;
    ctx.beginPath();
    ctx.moveTo(cx - minDim * 0.03, coreY + minDim * 0.05);
    ctx.lineTo(cx + minDim * 0.03, coreY + minDim * 0.05);
    ctx.lineTo(topX + topHalf, 0);
    ctx.lineTo(topX - topHalf, 0);
    ctx.closePath();

    const shaftGrad = ctx.createLinearGradient(cx, coreY, topX, 0);
    shaftGrad.addColorStop(0, rgbaStr(CHAMPAGNE_RGB, 0.14 * ignition));
    shaftGrad.addColorStop(0.5, rgbaStr(CYAN_RGB, 0.05 * ignition));
    shaftGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = shaftGrad;
    ctx.fill();
  }

  // 3. Concentric Luminous Golden & Cyan Coronas
  const ringSpecs = [
    { r: minDim * (0.245 + 0.045 * exp), lw: 1.5, color: GOLD_RGB, a: 0.46 * ignition },
    { r: minDim * (0.178 + 0.032 * exp), lw: 1.8, color: CHAMPAGNE_RGB, a: 0.62 * ignition },
    { r: minDim * (0.118 + 0.024 * exp), lw: 1.2, color: CYAN_RGB, a: 0.52 * ignition },
  ];
  for (const ring of ringSpecs) {
    ctx.strokeStyle = rgbaStr(ring.color, ring.a * 0.35);
    ctx.lineWidth = ring.lw * 5;
    ctx.beginPath();
    ctx.arc(cx, coreY, ring.r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = rgbaStr(ring.color, ring.a);
    ctx.lineWidth = ring.lw;
    ctx.beginPath();
    ctx.arc(cx, coreY, ring.r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 4. Organic Solar/Plasma Core
  const coreRadius = minDim * (0.068 + 0.03 * exp);
  const plasmaGlow = ctx.createRadialGradient(
    cx,
    coreY,
    coreRadius * 0.1,
    cx,
    coreY,
    coreRadius * 3.4,
  );
  plasmaGlow.addColorStop(0, rgbaStr([255, 252, 240], 0.92 * (0.45 + 0.55 * ignition)));
  plasmaGlow.addColorStop(0.24, rgbaStr(CHAMPAGNE_RGB, 0.72 * ignition));
  plasmaGlow.addColorStop(0.5, rgbaStr([0, 224, 250], 0.32 * ignition));
  plasmaGlow.addColorStop(0.76, rgbaStr(GOLD_RGB, 0.14 * ignition));
  plasmaGlow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = plasmaGlow;
  ctx.beginPath();
  ctx.arc(cx, coreY, coreRadius * 3.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 5. Balanced Zen Cairn Stones below the Plasma Core
  const stoneSpecs = [
    { dy: 0.19, rx: 0.088, ry: 0.025 },
    { dy: 0.148, rx: 0.07, ry: 0.021 },
    { dy: 0.111, rx: 0.054, ry: 0.017 },
    { dy: 0.079, rx: 0.039, ry: 0.014 },
  ];
  for (let i = 0; i < stoneSpecs.length; i += 1) {
    const s = stoneSpecs[i];
    const sy = horizonY - h * (0.215 - s.dy);
    const srx = minDim * s.rx;
    const sry = minDim * s.ry;

    const stoneGrad = ctx.createRadialGradient(
      cx,
      sy - sry * 0.55,
      srx * 0.1,
      cx,
      sy + sry * 0.2,
      srx * 1.15,
    );
    stoneGrad.addColorStop(0, rgbaStr(mixRgb([120, 94, 62], CHAMPAGNE_RGB, ignition * 0.55), 0.92));
    stoneGrad.addColorStop(0.55, rgbaStr([32, 30, 44], 0.96));
    stoneGrad.addColorStop(1, 'rgba(10, 14, 24, 0.98)');

    ctx.fillStyle = stoneGrad;
    ctx.beginPath();
    ctx.ellipse(cx, sy, srx, sry, 0, 0, Math.PI * 2);
    ctx.fill();

    // Warm rim edge from plasma light above
    ctx.strokeStyle = rgbaStr(CHAMPAGNE_RGB, 0.34 * ignition);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(cx, sy, srx, sry, 0, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
  }

  // Scattered horizon stones on left & right
  const scatterStones = [
    { x: 0.16, y: 0.01, rx: 0.032, ry: 0.012 },
    { x: 0.25, y: 0.03, rx: 0.022, ry: 0.008 },
    { x: 0.34, y: -0.005, rx: 0.018, ry: 0.007 },
    { x: 0.68, y: 0.008, rx: 0.02, ry: 0.007 },
    { x: 0.77, y: 0.025, rx: 0.028, ry: 0.01 },
    { x: 0.86, y: 0.004, rx: 0.035, ry: 0.013 },
  ];
  for (const st of scatterStones) {
    const sx = w * st.x;
    const sy = horizonY + h * st.y;
    const rx = minDim * st.rx;
    const ry = minDim * st.ry;
    const g = ctx.createLinearGradient(sx, sy - ry, sx, sy + ry);
    g.addColorStop(0, rgbaStr(mixRgb([96, 78, 56], CHAMPAGNE_RGB, ignition * 0.4), 0.78));
    g.addColorStop(1, 'rgba(8, 12, 22, 0.95)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(sx, sy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 6. Dark Water Plane & Trembling Liquid Reflection (y > horizonY)
  const waterGrad = ctx.createLinearGradient(0, horizonY, 0, h);
  waterGrad.addColorStop(0, '#0C1426');
  waterGrad.addColorStop(0.45, '#070E1B');
  waterGrad.addColorStop(1, '#050912');
  ctx.fillStyle = waterGrad;
  ctx.fillRect(0, horizonY, w, h - horizonY);

  // Horizon shimmer hairline
  const hLine = ctx.createLinearGradient(w * 0.08, 0, w * 0.92, 0);
  hLine.addColorStop(0, 'rgba(0,0,0,0)');
  hLine.addColorStop(0.5, rgbaStr(CHAMPAGNE_RGB, 0.42 * ignition));
  hLine.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = hLine;
  ctx.fillRect(0, horizonY - 1, w, 2);

  // Reflected column & shimmering golden rings in water ribbons
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const reflectionHeight = h - horizonY;
  const bandCount = 22;
  for (let i = 0; i < bandCount; i += 1) {
    const t = i / bandCount;
    const ry = horizonY + 3 + t * reflectionHeight * 0.92;
    const bandH = Math.max(2, (reflectionHeight / bandCount) * (0.72 + t * 0.35));
    const waveX =
      Math.sin(t * 16 - sim.time * 2.4 * motionScale) * (1.8 + t * 7.5);
    const fade = (1 - t) * (1 - t * 0.45);
    const colW = minDim * (0.16 + t * 0.12);

    const refGrad = ctx.createLinearGradient(
      cx + waveX - colW,
      ry,
      cx + waveX + colW,
      ry,
    );
    refGrad.addColorStop(0, 'rgba(0,0,0,0)');
    refGrad.addColorStop(0.32, rgbaStr(GOLD_RGB, 0.2 * fade * ignition));
    refGrad.addColorStop(0.5, rgbaStr(mixRgb(CHAMPAGNE_RGB, CYAN_RGB, 0.32), 0.42 * fade * ignition));
    refGrad.addColorStop(0.68, rgbaStr(GOLD_RGB, 0.2 * fade * ignition));
    refGrad.addColorStop(1, 'rgba(0,0,0,0)');

    ctx.fillStyle = refGrad;
    ctx.beginPath();
    ctx.ellipse(cx + waveX, ry, colW, bandH * 0.6, 0, 0, Math.PI * 2);
    ctx.fill();

    // Reflected stone shadows interrupting reflection near top of water
    if (i < 5) {
      ctx.fillStyle = rgbaStr([8, 12, 22], 0.42 * (1 - i / 5));
      ctx.beginPath();
      ctx.ellipse(
        cx - waveX * 0.4,
        ry,
        minDim * (0.075 - i * 0.008),
        bandH * 0.48,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  }

  // 7. Rising Warm Luminous Bokeh Particles
  const liftFactor = 0.65 + 0.75 * exp + 0.3 * sim.weights.inhale;
  for (const p of sim.dawnParticles) {
    p.yNorm -= p.speed * liftFactor * motionScale * dt;
    if (p.yNorm < -0.05) {
      p.yNorm = 0.92;
    }

    const px = w * p.xNorm + Math.sin(sim.time * p.swayFreq + p.phase) * w * p.swayAmp;
    const py = h * p.yNorm;
    const edgeFade = smoothstep(0, 0.14, p.yNorm) * smoothstep(0.95, 0.65, p.yNorm);
    const twinkle = 0.55 + 0.45 * Math.sin(sim.time * 2.1 + p.phase);
    const pAlpha = p.alpha * edgeFade * twinkle * (0.45 + 0.65 * ignition);
    if (pAlpha <= 0.015) continue;

    const pColor =
      p.tint === 0 ? CHAMPAGNE_RGB : p.tint === 1 ? CYAN_RGB : [255, 200, 110] as const;
    const rad = p.radius * (1.8 + 0.8 * ignition);
    const g = ctx.createRadialGradient(px, py, 0, px, py, rad * 2.2);
    g.addColorStop(0, rgbaStr([255, 250, 236], pAlpha));
    g.addColorStop(0.4, rgbaStr(pColor, pAlpha * 0.7));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, rad * 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/* ============================================================================
 * SCENE 2: pre-meeting-buffer — 7 Onde Sonore 3D verso sinusoide armonica
 * ============================================================================ */
function drawAcousticWavesScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  sim: SimState,
  exp: number,
  isRunning: boolean,
  elapsedSec: number,
  dt: number,
  motionScale: number,
): void {
  const cx = w * 0.5;
  const waveCy = h * 0.44;
  const horizonY = h * 0.685;
  const minDim = Math.min(w, h);

  // 1. Studio Depth Backdrop
  const bg = ctx.createRadialGradient(cx, waveCy, minDim * 0.05, cx, waveCy, minDim * 0.85);
  bg.addColorStop(0, 'rgba(0, 120, 165, 0.16)');
  bg.addColorStop(0.55, 'rgba(12, 24, 42, 0.52)');
  bg.addColorStop(1, 'rgba(6, 12, 22, 0)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle horizontal horizon reflection glow
  const hGlow = ctx.createLinearGradient(0, horizonY - 2, 0, h);
  hGlow.addColorStop(0, 'rgba(0, 210, 245, 0.09)');
  hGlow.addColorStop(0.3, 'rgba(8, 16, 30, 0.85)');
  hGlow.addColorStop(1, '#050A14');
  ctx.fillStyle = hGlow;
  ctx.fillRect(0, horizonY, w, h - horizonY);

  // 2. Depth-of-Field Bokeh Circles
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (const b of sim.bokehOrbs) {
    b.xNorm = (b.xNorm + b.vx * motionScale * dt * 16 + 1) % 1;
    b.yNorm += b.vy * motionScale * dt * 0.35;
    if (b.yNorm < -0.08) b.yNorm = 1.06;

    const bx = w * b.xNorm;
    const by = h * b.yNorm;
    const br = minDim * b.radiusFrac * (0.9 + 0.15 * exp);
    const bColor: Rgb =
      b.colorIdx === 0 ? CYAN_RGB : b.colorIdx === 1 ? [203, 213, 225] : GOLD_RGB;
    const pulse = 0.72 + 0.28 * Math.sin(sim.time * 1.1 + b.phase);
    const alpha = b.alpha * pulse * 0.55;

    const g = ctx.createRadialGradient(bx, by, br * 0.15, bx, by, br);
    g.addColorStop(0, rgbaStr(bColor, alpha * 0.45));
    g.addColorStop(0.7, rgbaStr(bColor, alpha * 0.25));
    g.addColorStop(0.88, rgbaStr(bColor, alpha * 0.55));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Coherence & Turbulence -> Harmonic Lock
  const sessionCalm = isRunning ? smoothstep(0, 40, elapsedSec) : 0;
  const breathOrder = isRunning ? 0.32 + 0.58 * exp + 0.12 * sim.weights.hold : 0.08;
  const coherence = clamp01(0.16 + 0.48 * sessionCalm + 0.44 * breathOrder);
  const disorder = 1 - coherence;

  const ribbonSpecs: ReadonlyArray<{
    depthZ: number;
    yOffsetFrac: number;
    color: Rgb;
    ribbonH: number;
    alpha: number;
    phaseBias: number;
  }> = [
    { depthZ: -0.9, yOffsetFrac: -0.055, color: [148, 163, 184], ribbonH: 7.5, alpha: 0.26, phaseBias: -1.4 },
    { depthZ: -0.55, yOffsetFrac: 0.045, color: [0, 196, 232], ribbonH: 8.5, alpha: 0.36, phaseBias: -0.9 },
    { depthZ: -0.25, yOffsetFrac: -0.025, color: GOLD_RGB, ribbonH: 9.0, alpha: 0.45, phaseBias: -0.45 },
    { depthZ: 0.0, yOffsetFrac: 0.0, color: CYAN_RGB, ribbonH: 11.5, alpha: 0.78, phaseBias: 0 },
    { depthZ: 0.28, yOffsetFrac: 0.026, color: CHAMPAGNE_RGB, ribbonH: 8.5, alpha: 0.56, phaseBias: 0.45 },
    { depthZ: 0.58, yOffsetFrac: -0.038, color: [226, 232, 240], ribbonH: 7.0, alpha: 0.44, phaseBias: 0.9 },
    { depthZ: 0.88, yOffsetFrac: 0.05, color: [0, 230, 255], ribbonH: 6.0, alpha: 0.34, phaseBias: 1.4 },
  ];

  const step = 6;
  const baseAmp = h * (0.046 + 0.068 * exp);
  const waveFreq = Math.PI * (2.6 + 0.4 * disorder);
  const waveSpeed = sim.time * (1.35 + 0.55 * disorder) * motionScale;

  const evalRibbonY = (
    u: number,
    specIdx: number,
    spec: (typeof ribbonSpecs)[number],
  ): number => {
    const env = Math.pow(Math.sin(Math.PI * u), 1.35);
    const phaseShift = spec.phaseBias * disorder * 0.95;
    const mainHarmonic = Math.sin(u * waveFreq - waveSpeed + phaseShift) * baseAmp;

    // Micro-turbulence harmonics that fade out into serene smoothness
    const turbA = Math.sin(u * Math.PI * (6.2 + specIdx * 1.1) + sim.time * (2.5 + specIdx * 0.3) + specIdx * 1.7);
    const turbB = Math.cos(u * Math.PI * (10.4 + specIdx * 0.8) - sim.time * 3.1 + specIdx);
    const turbulence = disorder * (turbA * 0.62 + turbB * 0.38) * h * 0.075;

    const depthShift = spec.yOffsetFrac * h * (0.35 + 0.65 * disorder);
    return waveCy + depthShift + env * (mainHarmonic + turbulence);
  };

  // Draw 7 volumetric 3D ribbons back-to-front
  for (let k = 0; k < ribbonSpecs.length; k += 1) {
    const spec = ribbonSpecs[k];
    const pts: Array<{ x: number; y: number; env: number }> = [];

    for (let x = 0; x <= w + step; x += step) {
      const clampedX = Math.min(w, x);
      const u = clampedX / w;
      const env = Math.pow(Math.sin(Math.PI * u), 1.2);
      pts.push({ x: clampedX, y: evalRibbonY(u, k, spec), env });
    }

    // Translucent volumetric ribbon sheath
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 1) {
      const p = pts[i];
      const halfThick = spec.ribbonH * p.env * (0.7 + 0.4 * exp);
      if (i === 0) ctx.moveTo(p.x, p.y - halfThick);
      else ctx.lineTo(p.x, p.y - halfThick);
    }
    for (let i = pts.length - 1; i >= 0; i -= 1) {
      const p = pts[i];
      const halfThick = spec.ribbonH * p.env * (0.7 + 0.4 * exp);
      ctx.lineTo(p.x, p.y + halfThick);
    }
    ctx.closePath();

    const sheathGrad = ctx.createLinearGradient(0, waveCy - h * 0.14, 0, waveCy + h * 0.14);
    sheathGrad.addColorStop(0, rgbaStr(spec.color, spec.alpha * 0.14));
    sheathGrad.addColorStop(0.5, rgbaStr(spec.color, spec.alpha * 0.32));
    sheathGrad.addColorStop(1, rgbaStr(spec.color, spec.alpha * 0.08));
    ctx.fillStyle = sheathGrad;
    ctx.fill();

    // Soft outer halo stroke + crisp bright inner filament
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 1) {
      const p = pts[i];
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = rgbaStr(spec.color, spec.alpha * 0.35);
    ctx.lineWidth = 4.2 - Math.abs(spec.depthZ) * 1.4;
    ctx.stroke();

    ctx.strokeStyle = rgbaStr(mixRgb(spec.color, [255, 255, 255], 0.32), spec.alpha * 0.95);
    ctx.lineWidth = k === 3 ? 1.85 : 1.15;
    ctx.stroke();

    // Soft mirror reflection below horizonY for primary ribbons
    if (k >= 2 && k <= 5) {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i += 1) {
        const p = pts[i];
        const distFromHorizon = Math.max(0, horizonY - p.y);
        const refY =
          horizonY +
          distFromHorizon * 0.48 +
          Math.sin(p.x * 0.06 + sim.time * 2.1 + k) * 2.2;
        if (i === 0) ctx.moveTo(p.x, refY);
        else ctx.lineTo(p.x, refY);
      }
      ctx.strokeStyle = rgbaStr(spec.color, spec.alpha * 0.16);
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
  }
  ctx.restore();
}

/* ============================================================================
 * SCENE 3: emergency-cooling — Processore 3D Isometrico che si raffredda
 * ============================================================================ */
function drawIsoBox(
  ctx: CanvasRenderingContext2D,
  project: (u: number, v: number, z: number) => { x: number; y: number },
  u0: number,
  v0: number,
  z0: number,
  du: number,
  dv: number,
  dz: number,
  topFill: string,
  leftFill: string,
  rightFill: string,
  edgeStroke?: string,
): void {
  const p001 = project(u0, v0, z0 + dz);
  const p101 = project(u0 + du, v0, z0 + dz);
  const p111 = project(u0 + du, v0 + dv, z0 + dz);
  const p011 = project(u0, v0 + dv, z0 + dz);
  const p110 = project(u0 + du, v0 + dv, z0);
  const p010 = project(u0, v0 + dv, z0);
  const p100 = project(u0 + du, v0, z0);

  // Left-front face (v = v0 + dv)
  ctx.beginPath();
  ctx.moveTo(p011.x, p011.y);
  ctx.lineTo(p111.x, p111.y);
  ctx.lineTo(p110.x, p110.y);
  ctx.lineTo(p010.x, p010.y);
  ctx.closePath();
  ctx.fillStyle = leftFill;
  ctx.fill();

  // Right-front face (u = u0 + du)
  ctx.beginPath();
  ctx.moveTo(p101.x, p101.y);
  ctx.lineTo(p111.x, p111.y);
  ctx.lineTo(p110.x, p110.y);
  ctx.lineTo(p100.x, p100.y);
  ctx.closePath();
  ctx.fillStyle = rightFill;
  ctx.fill();

  // Top face (z = z0 + dz)
  ctx.beginPath();
  ctx.moveTo(p001.x, p001.y);
  ctx.lineTo(p101.x, p101.y);
  ctx.lineTo(p111.x, p111.y);
  ctx.lineTo(p011.x, p011.y);
  ctx.closePath();
  ctx.fillStyle = topFill;
  ctx.fill();

  if (edgeStroke) {
    ctx.strokeStyle = edgeStroke;
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
}

function drawCoolingProcessorScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  sim: SimState,
  exp: number,
  heat: number,
  dt: number,
  motionScale: number,
): void {
  const cx = w * 0.5;
  const chipCy = h * (0.505 - 0.022 * exp);
  const minDim = Math.min(w, h);
  const scale = minDim * 0.255;
  const isoX = Math.cos(Math.PI / 6.3); // ~28.5 deg isometric pitch
  const isoY = Math.sin(Math.PI / 6.3);

  const project = (u: number, v: number, z: number) => ({
    x: cx + (u - v) * isoX * scale,
    y: chipCy + (u + v) * isoY * scale - z * scale,
  });

  // Thermal color interpolation: Hot Amber-Orange <-> Ice Cyan & Deep Blue
  const hotGlow: Rgb = [255, 118, 26];
  const hotCore: Rgb = [255, 212, 112];
  const hotDeep: Rgb = [175, 42, 14];

  const coldGlow: Rgb = [0, 224, 255];
  const coldCore: Rgb = [204, 250, 255];
  const coldDeep: Rgb = [20, 74, 168];

  const activeGlow = mixRgb(coldGlow, hotGlow, heat);
  const activeCore = mixRgb(coldCore, hotCore, heat);
  const activeDeep = mixRgb(coldDeep, hotDeep, heat);
  const pulse = 0.84 + 0.16 * Math.sin(sim.time * (2.2 + 2.4 * heat));

  // 1. Ambient Thermal / Ice Aura & Surface Reflection Under Chip
  const auraGrad = ctx.createRadialGradient(
    cx,
    chipCy + scale * 0.2,
    scale * 0.15,
    cx,
    chipCy + scale * 0.15,
    minDim * 0.46,
  );
  auraGrad.addColorStop(0, rgbaStr(activeGlow, (0.28 + 0.2 * heat) * pulse));
  auraGrad.addColorStop(0.45, rgbaStr(activeDeep, 0.22));
  auraGrad.addColorStop(1, 'rgba(6, 12, 22, 0)');
  ctx.fillStyle = auraGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle dark mirror reflection shadow under the processor
  const shadowGrad = ctx.createRadialGradient(
    cx,
    chipCy + scale * 0.56,
    scale * 0.1,
    cx,
    chipCy + scale * 0.56,
    scale * 1.45,
  );
  shadowGrad.addColorStop(0, rgbaStr(activeGlow, 0.24 * pulse));
  shadowGrad.addColorStop(0.55, rgbaStr(activeDeep, 0.12));
  shadowGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = shadowGrad;
  ctx.beginPath();
  ctx.ellipse(cx, chipCy + scale * 0.56, scale * 1.4, scale * 0.58, 0, 0, Math.PI * 2);
  ctx.fill();

  // 2. Back Cooling Fins (drawn behind the central die for true 3D occlusion)
  const finColorTop = mixRgb([36, 62, 92], [72, 42, 32], heat);
  const finColorLeft = mixRgb([18, 36, 58], [46, 24, 22], heat);
  const finColorRight = mixRgb([12, 24, 42], [32, 16, 16], heat);
  const finEdge = rgbaStr(activeGlow, 0.45 * pulse);

  // Substrate PCB slab
  drawIsoBox(
    ctx,
    project,
    -1.0,
    -1.0,
    -0.12,
    2.0,
    2.0,
    0.12,
    rgbaStr(mixRgb([20, 34, 54], [38, 24, 26], heat), 0.96),
    rgbaStr([12, 20, 34], 0.98),
    rgbaStr([9, 14, 26], 0.98),
    rgbaStr(activeGlow, 0.45),
  );

  // Gold/icy micro contact pads along front edges of PCB
  const pinCount = 8;
  for (let i = 0; i < pinCount; i += 1) {
    const t = -0.82 + (i * 1.64) / (pinCount - 1);
    const pLeft = project(t, 1.0, -0.04);
    const pRight = project(1.0, t, -0.04);
    ctx.fillStyle = rgbaStr(mixRgb(CYAN_RGB, GOLD_RGB, 0.45 + 0.55 * heat), 0.72);
    ctx.fillRect(pLeft.x - 1.5, pLeft.y - 1.5, 3, 3);
    ctx.fillRect(pRight.x - 1.5, pRight.y - 1.5, 3, 3);
  }

  // Back-wing heatsink fins (u in [-0.92, -0.58] and v in [-0.92, -0.58])
  const finCount = 5;
  for (let i = 0; i < finCount; i += 1) {
    const pos = -0.86 + i * 0.39;
    drawIsoBox(
      ctx,
      project,
      -0.94,
      pos,
      0,
      0.34,
      0.08,
      0.28,
      rgbaStr(finColorTop, 0.95),
      rgbaStr(finColorLeft, 0.95),
      rgbaStr(finColorRight, 0.95),
      finEdge,
    );
    if (i > 0) {
      drawIsoBox(
        ctx,
        project,
        pos,
        -0.94,
        0,
        0.08,
        0.34,
        0.28,
        rgbaStr(finColorTop, 0.95),
        rgbaStr(finColorLeft, 0.95),
        rgbaStr(finColorRight, 0.95),
        finEdge,
      );
    }
  }

  // 3. Central Silicon Die & Luminous Micro-Circuits
  drawIsoBox(
    ctx,
    project,
    -0.52,
    -0.52,
    0,
    1.04,
    1.04,
    0.1,
    rgbaStr(mixRgb([16, 36, 62], [44, 20, 14], heat), 0.98),
    rgbaStr(mixRgb([12, 28, 48], [34, 14, 10], heat), 0.98),
    rgbaStr(mixRgb([8, 20, 38], [24, 10, 8], heat), 0.98),
    rgbaStr(activeCore, 0.72 * pulse),
  );

  // Inner glowing silicon core pad on top of die
  const dieCenter = project(0, 0, 0.11);
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const coreGlow = ctx.createRadialGradient(
    dieCenter.x,
    dieCenter.y,
    2,
    dieCenter.x,
    dieCenter.y,
    scale * 0.72,
  );
  coreGlow.addColorStop(0, rgbaStr(activeCore, 0.85 * pulse));
  coreGlow.addColorStop(0.35, rgbaStr(activeGlow, 0.52 * pulse));
  coreGlow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = coreGlow;
  ctx.beginPath();
  ctx.ellipse(dieCenter.x, dieCenter.y, scale * 0.68, scale * 0.36, 0, 0, Math.PI * 2);
  ctx.fill();

  // Isometric micro-circuit traces radiating across the die
  const tracePaths: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
    [[-0.44, -0.18], [-0.22, -0.18], [-0.14, -0.1]],
    [[-0.44, 0.18], [-0.22, 0.18], [-0.14, 0.1]],
    [[0.44, -0.18], [0.22, -0.18], [0.14, -0.1]],
    [[0.44, 0.18], [0.22, 0.18], [0.14, 0.1]],
    [[-0.18, -0.44], [-0.18, -0.22], [-0.1, -0.14]],
    [[0.18, -0.44], [0.18, -0.22], [0.1, -0.14]],
    [[-0.18, 0.44], [-0.18, 0.22], [-0.1, 0.14]],
    [[0.18, 0.44], [0.18, 0.22], [0.1, 0.14]],
  ];

  ctx.strokeStyle = rgbaStr(activeCore, 0.82 * pulse);
  ctx.lineWidth = 1.25;
  for (const path of tracePaths) {
    ctx.beginPath();
    path.forEach(([u, v], idx) => {
      const pt = project(u, v, 0.105);
      if (idx === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.stroke();

    const endPt = project(path[0][0], path[0][1], 0.105);
    ctx.fillStyle = rgbaStr(activeCore, 0.9 * pulse);
    ctx.beginPath();
    ctx.arc(endPt.x, endPt.y, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Central micro-core diamond
  const c0 = project(-0.18, -0.18, 0.108);
  const c1 = project(0.18, -0.18, 0.108);
  const c2 = project(0.18, 0.18, 0.108);
  const c3 = project(-0.18, 0.18, 0.108);
  ctx.beginPath();
  ctx.moveTo(c0.x, c0.y);
  ctx.lineTo(c1.x, c1.y);
  ctx.lineTo(c2.x, c2.y);
  ctx.lineTo(c3.x, c3.y);
  ctx.closePath();
  ctx.fillStyle = rgbaStr(activeCore, 0.55 * pulse);
  ctx.fill();
  ctx.strokeStyle = rgbaStr([255, 255, 255], 0.72 * pulse);
  ctx.lineWidth = 1.1;
  ctx.stroke();
  ctx.restore();

  // 4. Front-wing Heatsink Fins (drawn in front of die edges for depth)
  for (let i = 0; i < finCount; i += 1) {
    const pos = -0.86 + i * 0.39;
    drawIsoBox(
      ctx,
      project,
      0.6,
      pos,
      0,
      0.34,
      0.08,
      0.26,
      rgbaStr(finColorTop, 0.96),
      rgbaStr(finColorLeft, 0.96),
      rgbaStr(finColorRight, 0.96),
      finEdge,
    );
    if (i < finCount - 1) {
      drawIsoBox(
        ctx,
        project,
        pos,
        0.6,
        0,
        0.08,
        0.34,
        0.26,
        rgbaStr(finColorTop, 0.96),
        rgbaStr(finColorLeft, 0.96),
        rgbaStr(finColorRight, 0.96),
        finEdge,
      );
    }
  }

  // 5. Soft Rising Cooling Vapor Plumes & Frost Mist Particles
  const coolIntensity = clamp01(1 - heat * 0.85 + sim.weights.exhale * 0.45);
  const speedBoost = 0.6 + 0.9 * sim.weights.exhale + 0.35 * coolIntensity;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';

  for (const v of sim.coolingVapors) {
    v.yProgress += v.speed * speedBoost * motionScale * dt;
    if (v.yProgress >= 1) {
      v.yProgress -= 1;
    }

    const travelY = chipCy - v.yProgress * h * 0.46;
    const curl =
      Math.sin(sim.time * 1.5 + v.curlPhase + v.yProgress * 4) * w * v.curlAmp;
    const spread = 1 + v.yProgress * 0.65;
    const px = cx + v.xOffset * minDim * 0.85 * spread + curl;
    const fade =
      smoothstep(0.02, 0.2, v.yProgress) * smoothstep(1.0, 0.32, v.yProgress);
    const vAlpha = v.alpha * fade * (0.28 + 0.88 * coolIntensity);
    if (vAlpha <= 0.01) continue;

    const vaporRgb = mixRgb([165, 243, 252], [255, 198, 130], heat * 0.45);
    const rad = minDim * v.radiusFrac * (v.isParticle ? 1.1 : 1 + v.yProgress * 0.9);
    const g = ctx.createRadialGradient(px, travelY, 0, px, travelY, rad);
    g.addColorStop(0, rgbaStr(v.isParticle ? [232, 253, 255] : vaporRgb, vAlpha));
    g.addColorStop(0.5, rgbaStr(mixRgb(CYAN_RGB, vaporRgb, 0.4), vAlpha * 0.45));
    g.addColorStop(1, 'rgba(0,0,0,0)');

    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, travelY, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/* ============================================================================
 * SCENE 4: incremental-peace — Fiore di Loto 3D Organico sull'Acqua
 * ============================================================================ */
type LotusPetalRenderItem = {
  zDepth: number;
  phi: number;
  tiltRad: number;
  length: number;
  width: number;
  ring: 0 | 1 | 2;
  seed: number;
};

function drawOrganicLotusScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  sim: SimState,
  exp: number,
  dt: number,
  motionScale: number,
): void {
  const cx = w * 0.5;
  const waterY = h * 0.63;
  const baseY = h * 0.595;
  const minDim = Math.min(w, h);

  // 1. Deep Teal-Emerald Atmospheric Mist + Dark Mirror Water
  const skyGrad = ctx.createRadialGradient(
    w * 0.66,
    h * 0.14,
    minDim * 0.04,
    cx,
    h * 0.42,
    minDim * 0.88,
  );
  skyGrad.addColorStop(0, 'rgba(26, 98, 96, 0.34)');
  skyGrad.addColorStop(0.45, 'rgba(10, 34, 46, 0.58)');
  skyGrad.addColorStop(1, 'rgba(5, 11, 20, 0)');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, waterY + 10);

  const waterGrad = ctx.createLinearGradient(0, waterY - 8, 0, h);
  waterGrad.addColorStop(0, 'rgba(10, 30, 38, 0.82)');
  waterGrad.addColorStop(0.42, 'rgba(6, 16, 26, 0.96)');
  waterGrad.addColorStop(1, '#040912');
  ctx.fillStyle = waterGrad;
  ctx.fillRect(0, waterY - 8, w, h - waterY + 8);

  // Subtle dark lily pads framing water foreground
  const drawLilyPad = (lx: number, ly: number, rx: number, ry: number, rot: number) => {
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rot);
    const lg = ctx.createRadialGradient(0, -ry * 0.3, rx * 0.1, 0, 0, rx);
    lg.addColorStop(0, 'rgba(22, 62, 58, 0.72)');
    lg.addColorStop(0.75, 'rgba(10, 32, 34, 0.88)');
    lg.addColorStop(1, 'rgba(5, 14, 18, 0)');
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(130, 214, 198, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * 0.96, ry * 0.92, 0, Math.PI * 0.95, Math.PI * 1.95);
    ctx.stroke();
    ctx.restore();
  };
  drawLilyPad(w * 0.1, h * 0.78, minDim * 0.15, minDim * 0.048, -0.22);
  drawLilyPad(w * 0.9, h * 0.77, minDim * 0.14, minDim * 0.044, 0.25);

  // 2. Background Warm & Teal Floating Bokeh
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (let i = 0; i < 16; i += 1) {
    const b = sim.bokehOrbs[i];
    b.xNorm = (b.xNorm + b.vx * motionScale * dt * 12 + 1) % 1;
    b.yNorm += b.vy * motionScale * dt * 0.45;
    if (b.yNorm < -0.05) b.yNorm = 0.94;
    const bx = w * b.xNorm;
    const by = h * b.yNorm;
    const br = minDim * (0.011 + (i % 5) * 0.005);
    const pulse = 0.65 + 0.35 * Math.sin(sim.time * 1.3 + b.phase);
    const bCol: Rgb =
      i % 3 === 0
        ? [255, 198, 120]
        : i % 3 === 1
          ? [244, 124, 92]
          : [110, 224, 200];
    const g = ctx.createRadialGradient(bx, by, 0, bx, by, br);
    g.addColorStop(0, rgbaStr(bCol, b.alpha * 1.25 * pulse));
    g.addColorStop(0.65, rgbaStr(bCol, b.alpha * 0.55 * pulse));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // 3. Rippled Specular Water Reflection & Calm Concentric Water Ripples
  const heartGlowStrength = 0.65 + 0.35 * exp + 0.15 * sim.weights.hold;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const refSlices = 14;
  for (let i = 0; i < refSlices; i += 1) {
    const t = i / refSlices;
    const ry = waterY + 4 + t * (h - waterY - 8) * 0.85;
    const waveShift =
      Math.sin(t * 13 - sim.time * 1.9 * motionScale) * (1.5 + t * 5.2);
    const rx = minDim * (0.31 - t * 0.11) * (0.8 + 0.25 * exp);
    const rySlice = Math.max(2, (h - waterY) / (refSlices * 1.4));
    const fade = (1 - t) * (1 - t * 0.35);

    const refGrad = ctx.createRadialGradient(
      cx + waveShift,
      ry,
      rx * 0.05,
      cx + waveShift,
      ry,
      rx,
    );
    refGrad.addColorStop(0, rgbaStr([255, 196, 98], 0.32 * fade * heartGlowStrength));
    refGrad.addColorStop(0.45, rgbaStr([224, 118, 96], 0.22 * fade));
    refGrad.addColorStop(0.85, rgbaStr([96, 178, 174], 0.1 * fade));
    refGrad.addColorStop(1, 'rgba(0,0,0,0)');

    ctx.fillStyle = refGrad;
    ctx.beginPath();
    ctx.ellipse(cx + waveShift, ry, rx, rySlice, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle concentric water rings expanding gently on exhale
  for (let r = 0; r < 3; r += 1) {
    const phase = ((sim.time * 0.22 + r * 0.33) % 1);
    const ringRx = minDim * (0.28 + phase * 0.26);
    const ringRy = ringRx * 0.22;
    const alpha = (1 - phase) * (1 - phase) * (0.14 + 0.12 * sim.weights.exhale);
    ctx.strokeStyle = rgbaStr([168, 224, 218], alpha);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(cx, waterY + 6, ringRx, ringRy, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  // 4. Build 3D Perspective Petal Rings (sorted back-to-front)
  const slowYaw = sim.time * 0.045 * motionScale;
  const items: LotusPetalRenderItem[] = [];

  const ringConfigs: ReadonlyArray<{
    ring: 0 | 1 | 2;
    count: number;
    tiltMin: number;
    tiltMax: number;
    len: number;
    wid: number;
    yawOffset: number;
  }> = [
    {
      ring: 0,
      count: 10,
      tiltMin: 0.96,
      tiltMax: 1.46, // rests gracefully toward water surface on inhale
      len: minDim * 0.34,
      wid: minDim * 0.118,
      yawOffset: 0.18,
    },
    {
      ring: 1,
      count: 8,
      tiltMin: 0.56,
      tiltMax: 1.04,
      len: minDim * 0.305,
      wid: minDim * 0.106,
      yawOffset: 0.52,
    },
    {
      ring: 2,
      count: 7,
      tiltMin: 0.25,
      tiltMax: 0.62,
      len: minDim * 0.25,
      wid: minDim * 0.088,
      yawOffset: 0.9,
    },
  ];

  for (const cfg of ringConfigs) {
    const tiltRad = cfg.tiltMin + (cfg.tiltMax - cfg.tiltMin) * exp;
    for (let i = 0; i < cfg.count; i += 1) {
      const phi = slowYaw + cfg.yawOffset + (i * Math.PI * 2) / cfg.count;
      // Depth: sin(phi) < 0 is behind center, > 0 is in front
      const zDepth = Math.sin(phi) * (0.45 + 0.55 * Math.sin(tiltRad)) - cfg.ring * 0.06;
      items.push({
        zDepth,
        phi,
        tiltRad,
        length: cfg.len,
        width: cfg.wid,
        ring: cfg.ring,
        seed: i * 1.7 + cfg.ring * 4.3,
      });
    }
  }

  items.sort((a, b) => a.zDepth - b.zDepth);

  const drawPetal = (item: LotusPetalRenderItem) => {
    const cosPhi = Math.cos(item.phi);
    const sinPhi = Math.sin(item.phi);
    const sinT = Math.sin(item.tiltRad);
    const cosT = Math.cos(item.tiltRad);

    // 3D tip & shoulder projection with subtle camera pitch (0.34)
    const projPoint = (along: number, side: number, cupDepth: number) => {
      const rOut = along * sinT + cupDepth * cosT;
      const yUp = along * cosT - cupDepth * sinT;
      const x3d = cosPhi * rOut - sinPhi * side;
      const z3d = sinPhi * rOut + cosPhi * side;
      return {
        x: cx + x3d,
        y: baseY - yUp * 0.94 + z3d * 0.34,
      };
    };

    const basePt = projPoint(item.length * 0.04, 0, 0);
    const tipPt = projPoint(item.length, 0, item.length * 0.04);
    const rMid = projPoint(item.length * 0.42, item.width * 0.54, -item.length * 0.04);
    const rShoulder = projPoint(item.length * 0.78, item.width * 0.36, 0);
    const lMid = projPoint(item.length * 0.42, -item.width * 0.54, -item.length * 0.04);
    const lShoulder = projPoint(item.length * 0.78, -item.width * 0.36, 0);

    ctx.beginPath();
    ctx.moveTo(basePt.x, basePt.y);
    ctx.bezierCurveTo(rMid.x, rMid.y, rShoulder.x, rShoulder.y, tipPt.x, tipPt.y);
    ctx.bezierCurveTo(lShoulder.x, lShoulder.y, lMid.x, lMid.y, basePt.x, basePt.y);
    ctx.closePath();

    // Warm inner-lit coral/peach/pearlescent shading matching reference lotus
    const isOuter = item.ring === 0;
    const isFront = item.zDepth > 0;
    const petalGrad = ctx.createLinearGradient(basePt.x, basePt.y, tipPt.x, tipPt.y);

    const baseWarm: Rgb = isOuter
      ? [210, 96, 72]
      : item.ring === 1
        ? [242, 128, 76]
        : [255, 168, 86];
    const midTone: Rgb = isOuter
      ? [178, 166, 174]
      : item.ring === 1
        ? [244, 184, 158]
        : [252, 212, 174];
    const tipTone: Rgb = isOuter
      ? [196, 224, 226]
      : [255, 232, 214];

    const depthShade = isFront ? 0.94 : 0.86;
    petalGrad.addColorStop(0, rgbaStr(baseWarm, 0.94 * depthShade));
    petalGrad.addColorStop(0.46, rgbaStr(midTone, 0.88 * depthShade));
    petalGrad.addColorStop(0.88, rgbaStr(tipTone, 0.92 * depthShade));
    petalGrad.addColorStop(1, rgbaStr([255, 244, 228], 0.95));

    ctx.fillStyle = petalGrad;
    ctx.fill();

    // Luminous delicate petal veins
    ctx.save();
    ctx.clip();
    const veinAlpha = 0.22 + 0.14 * heartGlowStrength;
    ctx.strokeStyle = rgbaStr([255, 226, 192], veinAlpha);
    ctx.lineWidth = 0.75;
    for (const sideFactor of [-0.36, 0, 0.36]) {
      const ctrl = projPoint(item.length * 0.52, item.width * sideFactor, -item.length * 0.02);
      const vEnd = projPoint(item.length * 0.94, item.width * sideFactor * 0.25, item.length * 0.02);
      ctx.beginPath();
      ctx.moveTo(basePt.x, basePt.y);
      ctx.quadraticCurveTo(ctrl.x, ctrl.y, vEnd.x, vEnd.y);
      ctx.stroke();
    }

    // Dew / golden pollen sparkles along upper petal curve
    for (let s = 0; s < 5; s += 1) {
      const alongFrac = 0.45 + s * 0.11;
      const sideFrac = ((s % 2 === 0 ? 1 : -1) * (0.14 + (s % 3) * 0.12));
      const sp = projPoint(item.length * alongFrac, item.width * sideFrac, 0);
      const twinkle = 0.4 + 0.6 * Math.sin(sim.time * 2.5 + item.seed + s * 1.3);
      ctx.fillStyle = rgbaStr([255, 248, 220], 0.55 * twinkle);
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, s === 2 ? 1.35 : 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Crisp illuminated rim outline
    ctx.strokeStyle = rgbaStr(
      isOuter ? [216, 236, 236] : [255, 232, 206],
      0.48 + 0.22 * heartGlowStrength,
    );
    ctx.lineWidth = 0.95;
    ctx.stroke();
  };

  // Draw back petals (zDepth <= 0.04)
  let splitIdx = 0;
  while (splitIdx < items.length && items[splitIdx].zDepth <= 0.04) {
    drawPetal(items[splitIdx]);
    splitIdx += 1;
  }

  // 5. Warm Golden Glowing Center Stamen Heart
  const heartY = baseY - minDim * 0.085;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const coreBloomR = minDim * (0.14 + 0.04 * exp);
  const heartGrad = ctx.createRadialGradient(cx, heartY, 2, cx, heartY, coreBloomR);
  heartGrad.addColorStop(0, rgbaStr([255, 250, 225], 0.98));
  heartGrad.addColorStop(0.28, rgbaStr([255, 202, 74], 0.85 * heartGlowStrength));
  heartGrad.addColorStop(0.62, rgbaStr([238, 114, 42], 0.42 * heartGlowStrength));
  heartGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = heartGrad;
  ctx.beginPath();
  ctx.arc(cx, heartY, coreBloomR, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Golden inner stamen crown petals
  const stamenCount = 11;
  for (let i = 0; i < stamenCount; i += 1) {
    const angle = slowYaw * 1.2 + (i * Math.PI * 2) / stamenCount;
    const sx = cx + Math.cos(angle) * minDim * 0.036;
    const syBase = baseY - minDim * 0.03 + Math.sin(angle) * minDim * 0.014;
    const tipH = minDim * (0.095 + 0.015 * exp);
    const tipX = sx + Math.cos(angle) * minDim * 0.018;
    const tipY = syBase - tipH;

    const sg = ctx.createLinearGradient(sx, syBase, tipX, tipY);
    sg.addColorStop(0, rgbaStr([235, 118, 36], 0.92));
    sg.addColorStop(0.6, rgbaStr([255, 208, 86], 0.95));
    sg.addColorStop(1, rgbaStr([255, 248, 208], 0.98));

    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.moveTo(sx - 2.5, syBase);
    ctx.quadraticCurveTo(sx, syBase - tipH * 0.65, tipX, tipY);
    ctx.quadraticCurveTo(sx + 4, syBase - tipH * 0.65, sx + 2.5, syBase);
    ctx.closePath();
    ctx.fill();
  }

  // Draw front petals in front of golden heart
  for (let i = splitIdx; i < items.length; i += 1) {
    drawPetal(items[i]);
  }
}

/* ============================================================================
 * SCENE 5: smart-working-reset — Sfera Energetica Sospesa nello Spazio Infinito
 * ============================================================================ */
function drawSpaceEnergySphereScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  sim: SimState,
  exp: number,
  dt: number,
  motionScale: number,
): void {
  const cx = w * 0.5;
  const cy = h * 0.47;
  const minDim = Math.min(w, h);
  const sphereR = minDim * (0.245 + 0.085 * exp);

  // 1. Deep Cosmic Void & Soft Nebula Pockets
  const spaceBg = ctx.createRadialGradient(cx, cy, sphereR * 0.2, cx, cy, minDim * 0.85);
  spaceBg.addColorStop(0, 'rgba(0, 72, 92, 0.26)');
  spaceBg.addColorStop(0.48, 'rgba(5, 24, 38, 0.55)');
  spaceBg.addColorStop(1, 'rgba(3, 8, 16, 0)');
  ctx.fillStyle = spaceBg;
  ctx.fillRect(0, 0, w, h);

  // 2. Parallax Distant Stars & Deep Space Bokeh
  ctx.save();
  ctx.globalCompositeOperation = 'screen';

  for (const st of sim.stars) {
    const px = ((st.xNorm + sim.time * 0.003 * st.depth * motionScale) % 1) * w;
    const py = st.yNorm * h;
    const twinkle = 0.55 + 0.45 * Math.sin(sim.time * 1.7 + st.twinklePhase);
    ctx.fillStyle = rgbaStr([190, 244, 255], st.alpha * twinkle);
    ctx.beginPath();
    ctx.arc(px, py, st.size, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < 10; i += 1) {
    const b = sim.bokehOrbs[i];
    const bx = w * b.xNorm;
    const by = h * b.yNorm;
    const br = minDim * (0.045 + (i % 4) * 0.018);
    const g = ctx.createRadialGradient(bx, by, 0, bx, by, br);
    g.addColorStop(0, rgbaStr([0, 175, 195], 0.075));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
  }

  // Helper to draw golden/emerald cosmic particle belt (split behind/front of sphere)
  const drawSpaceDustLayer = (front: boolean) => {
    const breathSpread = 1.08 - 0.16 * exp;
    for (const d of sim.spaceDust) {
      if (d.frontLayer !== front) continue;
      d.xNorm = (d.xNorm + d.speed * motionScale * dt) % 1;

      const px = d.xNorm * w;
      const waveY = Math.sin(d.xNorm * Math.PI * 2.2 + sim.time * 0.4) * h * 0.028;
      const py = cy + d.yOffset * h * breathSpread + waveY;
      const edgeFade = smoothstep(0.0, 0.14, d.xNorm) * smoothstep(1.0, 0.86, d.xNorm);
      const twinkle = 0.55 + 0.45 * Math.sin(sim.time * d.twinkleSpeed + d.twinklePhase);
      const alpha = d.alpha * edgeFade * twinkle;
      if (alpha <= 0.015) continue;

      const dustColor: Rgb =
        d.tint === 0
          ? [234, 212, 64]
          : d.tint === 1
            ? [163, 230, 53]
            : [52, 211, 153];
      const rad = d.size * (0.9 + 0.25 * exp);
      const g = ctx.createRadialGradient(px, py, 0, px, py, rad * 2.2);
      g.addColorStop(0, rgbaStr([254, 252, 224], alpha));
      g.addColorStop(0.42, rgbaStr(dustColor, alpha * 0.78));
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, rad * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  drawSpaceDustLayer(false);

  // 3. Volumetric Cyan/Turquoise Energy Sphere Atmosphere & Fresnel Rim
  const outerHalo = ctx.createRadialGradient(
    cx,
    cy,
    sphereR * 0.55,
    cx,
    cy,
    sphereR * 1.55,
  );
  outerHalo.addColorStop(0, rgbaStr([0, 238, 255], 0.22 + 0.1 * exp));
  outerHalo.addColorStop(0.55, rgbaStr([16, 185, 165], 0.12));
  outerHalo.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = outerHalo;
  ctx.beginPath();
  ctx.arc(cx, cy, sphereR * 1.55, 0, Math.PI * 2);
  ctx.fill();

  const innerVolume = ctx.createRadialGradient(
    cx - sphereR * 0.22,
    cy - sphereR * 0.22,
    sphereR * 0.08,
    cx,
    cy,
    sphereR,
  );
  innerVolume.addColorStop(0, rgbaStr([130, 252, 255], 0.2 + 0.1 * exp));
  innerVolume.addColorStop(0.65, rgbaStr([0, 198, 222], 0.24));
  innerVolume.addColorStop(0.94, rgbaStr([0, 245, 255], 0.44));
  innerVolume.addColorStop(1, rgbaStr([185, 255, 255], 0.58));
  ctx.fillStyle = innerVolume;
  ctx.beginPath();
  ctx.arc(cx, cy, sphereR, 0, Math.PI * 2);
  ctx.fill();

  // 4. Organic 3D Swirling Fluid Ribbon Filaments & Mesh Lattice
  const rotY = sim.time * 0.24 * motionScale;
  const rotX = Math.sin(sim.time * 0.17 * motionScale) * 0.34 + 0.25;
  const cosRy = Math.cos(rotY);
  const sinRy = Math.sin(rotY);
  const cosRx = Math.cos(rotX);
  const sinRx = Math.sin(rotX);

  const bandCount = 11;
  const segCount = 46;
  const morphPhase = sim.time * (1.25 - 0.4 * sim.weights.hold) * motionScale;

  for (let b = 0; b < bandCount; b += 1) {
    const tilt = ((b / bandCount) - 0.5) * Math.PI * 1.15;
    const yaw = (b * Math.PI * 2) / bandCount;
    const cosTilt = Math.cos(tilt);
    const sinTilt = Math.sin(tilt);
    const cosYaw = Math.cos(yaw);
    const sinYaw = Math.sin(yaw);

    const pts: Array<{ x: number; y: number; z: number }> = [];
    for (let s = 0; s <= segCount; s += 1) {
      const a = (s / segCount) * Math.PI * 2;
      const organicFold =
        1 +
        0.075 *
          Math.sin(a * 3 + morphPhase + b * 0.9) *
          Math.cos(a * 2 - morphPhase * 0.6 + b);
      const r = sphereR * organicFold;

      // Local orbital ring
      const lx = Math.cos(a) * r;
      const ly = Math.sin(a) * cosTilt * r;
      const lz = Math.sin(a) * sinTilt * r;

      // Band yaw rotation
      const yx = lx * cosYaw - lz * sinYaw;
      const yz = lx * sinYaw + lz * cosYaw;
      const yy = ly;

      // Global sphere 3D rotation
      const gx = yx * cosRy - yz * sinRy;
      const gz1 = yx * sinRy + yz * cosRy;
      const gy = yy * cosRx - gz1 * sinRx;
      const gz = yy * sinRx + gz1 * cosRx;

      pts.push({ x: cx + gx, y: cy + gy, z: gz });
    }

    // Draw back segments softly & front segments crisply with plasma mesh dots
    for (let s = 0; s < segCount; s += 1) {
      const p0 = pts[s];
      const p1 = pts[s + 1];
      const avgZ = (p0.z + p1.z) * 0.5;
      const frontFactor = clamp01((avgZ / sphereR + 1) * 0.5);

      ctx.strokeStyle = rgbaStr(
        mixRgb([0, 155, 185], [145, 255, 255], frontFactor),
        0.12 + frontFactor * 0.52,
      );
      ctx.lineWidth = 0.75 + frontFactor * 1.45;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();

      if (frontFactor > 0.58 && s % 2 === 0) {
        ctx.fillStyle = rgbaStr([205, 255, 255], (frontFactor - 0.5) * 1.25);
        ctx.beginPath();
        ctx.arc(p0.x, p0.y, 1.05, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Front golden/emerald dust glinting near sphere edges
  drawSpaceDustLayer(true);
  ctx.restore();
}


/* ============================================================================
 * Shared premium layers: cached backdrop / overlay / bloom, gold motes, phase wash
 * ============================================================================ */
const TARGET_FPS = 30;
const FRAME_MS = 1000 / TARGET_FPS;
const MAX_DPR = 2;
const WARM_THEMES: ReadonlySet<OrbThemeId> = new Set<OrbThemeId>(['morning-boot', 'incremental-peace']);

type Mote = { x: number; y: number; speed: number; size: number; phase: number; drift: number };

function createMotes(): Mote[] {
  const motes: Mote[] = [];
  for (let i = 0; i < 26; i += 1) {
    motes.push({
      x: ((i * 47 + 9) % 100) / 100,
      y: ((i * 31 + 5) % 100) / 100,
      speed: 0.012 + ((i * 7) % 6) * 0.006,
      size: i % 6 === 0 ? 2.1 : i % 2 === 0 ? 1.3 : 0.85,
      phase: (i * 1.91) % (Math.PI * 2),
      drift: 0.008 + ((i * 3) % 5) * 0.004,
    });
  }
  return motes;
}

type Layers = {
  key: string;
  overlay: HTMLCanvasElement;
  backdrop: HTMLCanvasElement | null;
  bloomA: HTMLCanvasElement;
  bloomB: HTMLCanvasElement;
};

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

function roundedRectPath(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

/** Vignette + depth fades + champagne-gold hairline frame with four screws (static, drawn once). */
function buildOverlay(w: number, h: number, dpr: number): HTMLCanvasElement {
  const canvas = makeCanvas(w * dpr, h * dpr);
  const c = canvas.getContext('2d');
  if (!c) return canvas;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const minDim = Math.min(w, h);

  const vig = c.createRadialGradient(w / 2, h * 0.47, minDim * 0.28, w / 2, h * 0.47, Math.hypot(w, h) * 0.55);
  vig.addColorStop(0, 'rgba(5, 9, 18, 0)');
  vig.addColorStop(0.62, 'rgba(5, 9, 18, 0.34)');
  vig.addColorStop(1, 'rgba(5, 9, 18, 0.9)');
  c.fillStyle = vig;
  c.fillRect(0, 0, w, h);

  const depth = c.createLinearGradient(0, 0, 0, h);
  depth.addColorStop(0, 'rgba(5, 9, 18, 0.5)');
  depth.addColorStop(0.2, 'rgba(5, 9, 18, 0)');
  depth.addColorStop(0.78, 'rgba(5, 9, 18, 0)');
  depth.addColorStop(1, 'rgba(5, 9, 18, 0.62)');
  c.fillStyle = depth;
  c.fillRect(0, 0, w, h);

  const frameGrad = c.createLinearGradient(0, 0, w, h);
  frameGrad.addColorStop(0, 'rgba(246, 226, 156, 0.62)');
  frameGrad.addColorStop(0.35, 'rgba(160, 124, 36, 0.22)');
  frameGrad.addColorStop(0.65, 'rgba(160, 124, 36, 0.2)');
  frameGrad.addColorStop(1, 'rgba(246, 226, 156, 0.5)');
  c.strokeStyle = frameGrad;
  c.lineWidth = 1.2;
  roundedRectPath(c, 6.5, 6.5, w - 13, h - 13, 16);
  c.stroke();
  c.strokeStyle = 'rgba(246, 226, 156, 0.1)';
  c.lineWidth = 1;
  roundedRectPath(c, 10.5, 10.5, w - 21, h - 21, 12);
  c.stroke();

  const screwR = 2.7;
  const inset = 15;
  const spots: Array<[number, number, number]> = [
    [inset, inset, 0.6],
    [w - inset, inset, 2.1],
    [inset, h - inset, 1.2],
    [w - inset, h - inset, 2.6],
  ];
  for (const [sx, sy, ang] of spots) {
    const g = c.createRadialGradient(sx - 0.8, sy - 0.9, 0.2, sx, sy, screwR);
    g.addColorStop(0, '#FBEFC0');
    g.addColorStop(0.55, '#D4AF37');
    g.addColorStop(1, '#6B5115');
    c.fillStyle = g;
    c.globalAlpha = 0.85;
    c.beginPath();
    c.arc(sx, sy, screwR, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = 'rgba(40, 28, 6, 0.8)';
    c.lineWidth = 0.9;
    c.beginPath();
    c.moveTo(sx - Math.cos(ang) * screwR * 0.75, sy - Math.sin(ang) * screwR * 0.75);
    c.lineTo(sx + Math.cos(ang) * screwR * 0.75, sy + Math.sin(ang) * screwR * 0.75);
    c.stroke();
    c.globalAlpha = 1;
  }
  return canvas;
}

/** Cover image reduced to a tiny dimmed canvas: upscaling it each frame gives a free blur. */
function buildBackdrop(img: HTMLImageElement, w: number, h: number): HTMLCanvasElement | null {
  if (!img.complete || img.naturalWidth === 0) return null;
  const cover = (c: CanvasRenderingContext2D, src: CanvasImageSource, sw: number, sh: number, dw: number, dh: number) => {
    const s = Math.max(dw / sw, dh / sh);
    const rw = sw * s;
    const rh = sh * s;
    c.drawImage(src, (dw - rw) / 2, (dh - rh) / 2, rw, rh);
  };
  const aw = 160;
  const ah = Math.max(8, Math.round((aw * h) / w));
  const a = makeCanvas(aw, ah);
  const ac = a.getContext('2d');
  const bw = 40;
  const bh = Math.max(6, Math.round((bw * h) / w));
  const b = makeCanvas(bw, bh);
  const bc = b.getContext('2d');
  if (!ac || !bc) return null;
  ac.imageSmoothingQuality = 'high';
  bc.imageSmoothingQuality = 'high';
  cover(ac, img, img.naturalWidth, img.naturalHeight, aw, ah);
  bc.drawImage(a, 0, 0, bw, bh);
  bc.fillStyle = 'rgba(7, 13, 23, 0.32)';
  bc.fillRect(0, 0, bw, bh);
  return b;
}

function phaseWashColor(themeId: OrbThemeId, weights: PhaseWeights): Rgb {
  const warm = WARM_THEMES.has(themeId);
  const inhale: Rgb = warm ? [255, 206, 118] : [0, 230, 255];
  const hold: Rgb = GOLD_RGB;
  const exhale: Rgb = themeId === 'emergency-cooling' ? [56, 189, 248] : [16, 185, 129];
  const rest: Rgb = [167, 139, 250];
  const idle: Rgb = warm ? [212, 175, 55] : [0, 200, 230];
  const total = weights.inhale + weights.hold + weights.exhale + weights.rest + weights.idle || 1;
  const mix = (i: number) =>
    (inhale[i] * weights.inhale +
      hold[i] * weights.hold +
      exhale[i] * weights.exhale +
      rest[i] * weights.rest +
      idle[i] * weights.idle) /
    total;
  return [mix(0), mix(1), mix(2)];
}

function drawPremiumLayers(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  layers: Layers,
  motes: Mote[],
  sim: SimState,
  themeId: OrbThemeId,
  w: number,
  h: number,
  exp: number,
  dt: number,
  motionScale: number,
): void {
  const minDim = Math.min(w, h);

  // Cover image as a soft dimmed light layer
  if (layers.backdrop) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.26;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(layers.backdrop, 0, 0, w, h);
    ctx.restore();
  }

  // Phase colour wash: cyan/champagne on inhale, gold on hold, emerald on exhale
  const wash = phaseWashColor(themeId, sim.weights);
  const washGrad = ctx.createRadialGradient(w / 2, h * 0.46, minDim * 0.04, w / 2, h * 0.46, minDim * (0.46 + 0.3 * exp));
  washGrad.addColorStop(0, rgbaStr(wash, 0.2 + 0.16 * exp));
  washGrad.addColorStop(0.6, rgbaStr(wash, 0.06 + 0.05 * exp));
  washGrad.addColorStop(1, rgbaStr(wash, 0));
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.fillStyle = washGrad;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  // Bloom: two cascaded downscales of the frame, drawn back additively (cheap gaussian-like glow)
  const a = layers.bloomA;
  const b = layers.bloomB;
  const ac = a.getContext('2d');
  const bc = b.getContext('2d');
  if (ac && bc) {
    ac.setTransform(1, 0, 0, 1, 0, 0);
    ac.globalCompositeOperation = 'copy';
    ac.drawImage(canvas, 0, 0, a.width, a.height);
    bc.setTransform(1, 0, 0, 1, 0, 0);
    bc.globalCompositeOperation = 'copy';
    bc.drawImage(a, 0, 0, b.width, b.height);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = 0.3 + 0.22 * exp;
    ctx.drawImage(a, 0, 0, w, h);
    ctx.globalAlpha = 0.34 + 0.2 * exp;
    ctx.drawImage(b, 0, 0, w, h);
    ctx.restore();
  }

  // Gold motes: slow dust catching the light, lifting faster while the lungs fill
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const lift = (0.35 + 0.9 * exp) * motionScale;
  for (const m of motes) {
    m.y -= m.speed * dt * lift;
    if (m.y < -0.03) {
      m.y = 1.03;
    }
    const px = (m.x + Math.sin(sim.time * 0.35 + m.phase) * m.drift) * w;
    const py = m.y * h;
    const tw = 0.45 + 0.55 * Math.sin(sim.time * 1.3 + m.phase * 2);
    const alpha = (0.18 + 0.4 * tw) * (0.7 + 0.5 * exp);
    if (m.size > 1.8) {
      ctx.fillStyle = rgbaStr(CHAMPAGNE_RGB, alpha * 0.22);
      ctx.beginPath();
      ctx.arc(px, py, m.size * 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = rgbaStr(CHAMPAGNE_RGB, alpha);
    ctx.beginPath();
    ctx.arc(px, py, m.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Cached vignette + gold frame
  ctx.drawImage(layers.overlay, 0, 0, w, h);
}

export function BreathingOrb({
  pattern,
  running,
  elapsedSec,
  theme,
  onToggleRun,
  fill = false,
}: BreathingOrbProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [stageDims, setStageDims] = useState<StageDims>({ width: 380, height: 370 });
  const [hovered, setHovered] = useState<boolean>(false);

  const dimsRef = useRef<StageDims>(stageDims);
  dimsRef.current = stageDims;
  const dprRef = useRef<number>(1);

  const activeThemeId = resolveOrbTheme(theme);

  const propsRef = useRef<{
    pattern: BreathPattern;
    running: boolean;
    elapsedSec: number;
    themeId: OrbThemeId;
  }>({ pattern, running, elapsedSec, themeId: activeThemeId });
  propsRef.current = { pattern, running, elapsedSec, themeId: activeThemeId };

  const simRef = useRef<SimState | null>(null);
  if (!simRef.current) {
    simRef.current = createInitialSimState();
  }
  const motesRef = useRef<Mote[] | null>(null);
  if (!motesRef.current) {
    motesRef.current = createMotes();
  }

  const coverRef = useRef<{ id: string; img: HTMLImageElement } | null>(null);
  const coverVersionRef = useRef(0);

  // Cover image (already precached by the service worker), decoded once per theme
  useEffect(() => {
    if (typeof Image === 'undefined') return undefined;
    const img = new Image();
    img.decoding = 'async';
    const entry = { id: activeThemeId, img };
    coverRef.current = entry;
    img.onload = () => {
      coverVersionRef.current += 1;
    };
    img.src = `${import.meta.env.BASE_URL}assets/zen/${activeThemeId}.jpg`;
    return () => {
      img.onload = null;
    };
  }, [activeThemeId]);

  // Size comes from the stage container only; the canvas is absolutely positioned (never feeds back)
  useEffect(() => {
    const el = stageRef.current;
    if (!el) {
      return undefined;
    }

    const measure = () => {
      const rect = el.getBoundingClientRect();
      const width = Math.floor(rect.width);
      const height = Math.floor(rect.height);
      if (width > 0 && height > 0) {
        setStageDims((prev) =>
          prev.width === width && prev.height === height ? prev : { width, height },
        );
      }
    };

    measure();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => {
        window.removeEventListener('resize', measure);
      };
    }

    const observer = new ResizeObserver(() => {
      measure();
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [fill]);

  // Canvas backing store only (CSS size is 100% of the stage)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const dpr =
      typeof window !== 'undefined'
        ? Math.max(1, Math.min(MAX_DPR, window.devicePixelRatio || 1))
        : 1;
    dprRef.current = dpr;
    canvas.width = Math.round(stageDims.width * dpr);
    canvas.height = Math.round(stageDims.height * dpr);
  }, [stageDims]);

  // Animation loop: 30 fps cap, paused when hidden / off screen, locked to propsRef.elapsedSec
  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas) {
      return undefined;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return undefined;
    }

    let rafId = 0;
    let lastNow = 0;
    let lastDraw = 0;
    let inView = true;
    let layers: Layers | null = null;
    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const ensureLayers = (w: number, h: number, dpr: number, themeId: OrbThemeId): Layers => {
      const coverReady = coverRef.current?.id === themeId && coverVersionRef.current > 0 ? coverVersionRef.current : 0;
      const key = `${themeId}|${w}|${h}|${dpr}|${coverReady}`;
      if (layers && layers.key === key) {
        return layers;
      }
      const cover = coverRef.current;
      const backdrop =
        coverReady && cover && cover.id === themeId ? buildBackdrop(cover.img, w, h) : null;
      const bw = Math.max(8, Math.round((w * dpr) / 4));
      const bh = Math.max(8, Math.round((h * dpr) / 4));
      layers = {
        key,
        overlay: buildOverlay(w, h, dpr),
        backdrop,
        bloomA: makeCanvas(bw, bh),
        bloomB: makeCanvas(Math.max(4, Math.round(bw / 4)), Math.max(4, Math.round(bh / 4))),
      };
      return layers;
    };

    const renderFrame = (now: number) => {
      rafId = requestAnimationFrame(renderFrame);
      if (now - lastDraw < FRAME_MS - 2) {
        return;
      }
      lastDraw = now;
      const sim = simRef.current;
      const motes = motesRef.current;
      if (!sim || !motes) {
        return;
      }

      const dt = Math.max(0.001, Math.min(0.1, (now - lastNow) / 1000));
      lastNow = now;
      sim.time += dt;

      const {
        pattern: curPattern,
        running: isRunning,
        elapsedSec: curElapsed,
        themeId,
      } = propsRef.current;

      const breath = computeBreathState(curPattern, curElapsed);
      const isPausedMidway = !isRunning && curElapsed > 0.05;
      const activeMode: keyof PhaseWeights = isRunning ? breath.key : 'idle';

      // Smooth phase weight blending for atmospheric color transitions
      const blendRate = 1 - Math.exp(-dt * 4.2);
      const targetWeights: PhaseWeights = {
        inhale: activeMode === 'inhale' ? 1 : 0,
        hold: activeMode === 'hold' ? 1 : 0,
        exhale: activeMode === 'exhale' ? 1 : 0,
        rest: activeMode === 'rest' ? 1 : 0,
        idle: activeMode === 'idle' ? 1 : 0,
      };
      sim.weights.inhale += (targetWeights.inhale - sim.weights.inhale) * blendRate;
      sim.weights.hold += (targetWeights.hold - sim.weights.hold) * blendRate;
      sim.weights.exhale += (targetWeights.exhale - sim.weights.exhale) * blendRate;
      sim.weights.rest += (targetWeights.rest - sim.weights.rest) * blendRate;
      sim.weights.idle += (targetWeights.idle - sim.weights.idle) * blendRate;

      // Direct clock-locked expansion (sinusoidal ease from computeBreathState),
      // jumpOffset decays only on start/pause/pattern transitions.
      const idleWave = 0.5 + 0.5 * Math.sin(sim.time * 0.72 - Math.PI / 2);
      const directTarget = isRunning
        ? breath.expansion
        : isPausedMidway
          ? breath.expansion + 0.012 * Math.sin(sim.time * 0.9)
          : 0.22 + 0.24 * idleWave;

      const curSig = patternSignature(curPattern);
      if (isRunning !== sim.wasRunning || (sim.lastPatternSig !== '' && curSig !== sim.lastPatternSig)) {
        sim.jumpOffset = sim.renderedExpansion - directTarget;
      }
      sim.wasRunning = isRunning;
      sim.lastPatternSig = curSig;

      sim.jumpOffset *= Math.exp(-dt * 7.5);
      if (Math.abs(sim.jumpOffset) < 0.001) {
        sim.jumpOffset = 0;
      }
      sim.renderedExpansion = clamp01(directTarget + sim.jumpOffset);

      // Emergency-cooling thermal curve synced to breath phase & exhale progress
      const sessionCooldown = isRunning ? 1 - 0.16 * smoothstep(0, 90, curElapsed) : 1;
      let targetHeat = 0.74;
      if (isRunning) {
        if (breath.key === 'inhale') {
          targetHeat = (0.42 + 0.46 * easeSinusoidal(breath.phaseProgress)) * sessionCooldown;
        } else if (breath.key === 'hold') {
          targetHeat = (0.88 + 0.05 * Math.sin(sim.time * 2.6)) * sessionCooldown;
        } else if (breath.key === 'exhale') {
          targetHeat = (0.88 - 0.82 * easeSinusoidal(breath.phaseProgress)) * sessionCooldown;
        } else {
          targetHeat = 0.06;
        }
      } else {
        targetHeat = isPausedMidway
          ? (breath.key === 'exhale' ? 0.88 - 0.82 * breath.phaseProgress : 0.48)
          : 0.72 + 0.14 * Math.sin(sim.time * 1.4);
      }

      if (Math.abs(targetHeat - sim.thermalHeat) > 0.25) {
        sim.thermalJumpOffset = sim.thermalHeat - targetHeat;
      }
      sim.thermalJumpOffset *= Math.exp(-dt * 7.5);
      sim.thermalHeat = clamp01(targetHeat + sim.thermalJumpOffset);

      const motionScale = reducedMotion ? 0.28 : 1;
      const { width: w, height: h } = dimsRef.current;
      const dpr = dprRef.current;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        return; // backing store not updated yet
      }
      const L = ensureLayers(w, h, dpr, themeId);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, w, h);

      switch (themeId) {
        case 'morning-boot':
          drawMorningBootScene(ctx, w, h, sim, sim.renderedExpansion, dt, motionScale);
          break;
        case 'pre-meeting-buffer':
          drawAcousticWavesScene(ctx, w, h, sim, sim.renderedExpansion, isRunning, curElapsed, dt, motionScale);
          break;
        case 'emergency-cooling':
          drawCoolingProcessorScene(ctx, w, h, sim, sim.renderedExpansion, sim.thermalHeat, dt, motionScale);
          break;
        case 'incremental-peace':
          drawOrganicLotusScene(ctx, w, h, sim, sim.renderedExpansion, dt, motionScale);
          break;
        case 'smart-working-reset':
          drawSpaceEnergySphereScene(ctx, w, h, sim, sim.renderedExpansion, dt, motionScale);
          break;
      }

      drawPremiumLayers(ctx, canvas, L, motes, sim, themeId, w, h, sim.renderedExpansion, dt, motionScale);
    };

    const start = () => {
      if (rafId || !inView || (typeof document !== 'undefined' && document.hidden)) {
        return;
      }
      lastNow = performance.now();
      rafId = requestAnimationFrame(renderFrame);
    };
    const stop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };
    const onVisibility = () => {
      if (document.hidden) stop();
      else start();
    };

    let io: IntersectionObserver | null = null;
    if (stage && typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver((entries) => {
        inView = entries.some((e) => e.isIntersecting);
        if (inView) start();
        else stop();
      });
      io.observe(stage);
    }
    document.addEventListener('visibilitychange', onVisibility);
    start();

    return () => {
      stop();
      io?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const state = computeBreathState(pattern, elapsedSec);
  const isStarted = elapsedSec > 0.05;
  const accent = getButtonAccent(activeThemeId, state.key, running);

  const schemaText =
    pattern.holdSec > 0 || pattern.restSec > 0
      ? pattern.restSec > 0
        ? `${pattern.inhaleSec} · ${pattern.holdSec} · ${pattern.exhaleSec} · ${pattern.restSec}`
        : `${pattern.inhaleSec} · ${pattern.holdSec} · ${pattern.exhaleSec}`
      : `${pattern.inhaleSec} · ${pattern.exhaleSec}`;

  const buttonAriaLabel = running
    ? `Metti in pausa respirazione: fase ${state.label}, ${state.remainingSec} secondi`
    : isStarted
      ? `Riprendi respirazione: fase ${state.label}, ${state.remainingSec} secondi`
      : 'Avvia sessione di respirazione';

  const ringRadius = 44;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - state.phaseProgress);

  // Before the first start the button sits exactly on the stage centre (50% / 50%);
  // once breathing it drops low so the scene is unobstructed.
  const buttonTop = running || isStarted ? '81%' : '50%';
  const buttonDiameter = running ? 92 : 104;
  const goldRing = 3;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        width: '100%',
        height: fill ? '100%' : undefined,
      }}
    >
      <div
        ref={stageRef}
        style={{
          position: 'relative',
          width: 'min(100%, 420px)',
          height: fill ? '100%' : 'clamp(320px, 54dvh, 430px)',
          margin: '0 auto',
          overflow: 'hidden',
          borderRadius: 20,
          background: '#070D17',
          boxShadow: '0 10px 30px rgba(2, 6, 14, 0.55), 0 0 0 1px rgba(212, 175, 55, 0.12)',
        }}
      >
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            display: 'block',
            width: '100%',
            height: '100%',
            pointerEvents: 'none',
          }}
        />

        <button
          type="button"
          onClick={onToggleRun}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          onBlur={() => setHovered(false)}
          aria-label={buttonAriaLabel}
          style={{
            position: 'absolute',
            top: buttonTop,
            left: '50%',
            transform: hovered
              ? 'translate(-50%, -50%) scale(1.035)'
              : 'translate(-50%, -50%) scale(1)',
            width: buttonDiameter,
            height: buttonDiameter,
            borderRadius: '9999px',
            border: 'none',
            padding: goldRing,
            margin: 0,
            cursor: 'pointer',
            // brushed champagne-gold ring (conic sheen like the collector-card frames)
            background:
              'conic-gradient(from 200deg, #7A5E18, #F6E29C 14%, #D4AF37 30%, #6B5115 48%, #F6E29C 66%, #D4AF37 82%, #7A5E18)',
            boxShadow: hovered
              ? `0 10px 28px rgba(2, 6, 14, 0.7), 0 0 30px ${accent.glow}, 0 0 0 1px rgba(246, 226, 156, 0.25)`
              : `0 8px 22px rgba(2, 6, 14, 0.62), 0 0 22px ${accent.glow}, 0 0 0 1px rgba(246, 226, 156, 0.18)`,
            transition:
              'top 0.6s cubic-bezier(0.22, 1, 0.36, 1), width 0.4s ease, height 0.4s ease, transform 0.2s ease, box-shadow 0.5s ease',
          }}
        >
          <span
            style={{
              position: 'relative',
              width: '100%',
              height: '100%',
              borderRadius: '9999px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 1,
              color: '#F4FBFF',
              // anodized dark face with a soft top highlight
              background:
                'radial-gradient(circle at 50% 18%, rgba(44, 62, 80, 0.92), rgba(23, 36, 52, 0.96) 58%, rgba(9, 15, 26, 0.98))',
              boxShadow:
                'inset 0 1px 1px rgba(255, 255, 255, 0.22), inset 0 -6px 14px rgba(0, 0, 0, 0.45), inset 0 0 0 1px rgba(0, 0, 0, 0.5)',
            }}
          >
            {/* Clock-synced circular phase progress ring */}
            {(running || isStarted) && (
              <svg
                aria-hidden="true"
                viewBox="0 0 100 100"
                style={{
                  position: 'absolute',
                  inset: 4,
                  width: 'calc(100% - 8px)',
                  height: 'calc(100% - 8px)',
                  transform: 'rotate(-90deg)',
                  pointerEvents: 'none',
                  filter: `drop-shadow(0 0 3px ${accent.glow})`,
                }}
              >
                <circle
                  cx="50"
                  cy="50"
                  r={ringRadius}
                  fill="none"
                  stroke={accent.ringColor}
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  opacity={running ? 0.95 : 0.5}
                />
              </svg>
            )}

            {running ? (
              <>
                <span
                  style={{
                    fontFamily: 'var(--font-display)',
                    fontSize: '0.5rem',
                    fontWeight: 600,
                    letterSpacing: '0.2em',
                    textTransform: 'uppercase',
                    color: accent.labelColor,
                    lineHeight: 1.15,
                    paddingLeft: '0.2em',
                    marginTop: 4,
                    textShadow: `0 0 8px ${accent.glow}`,
                    transition: 'color 0.6s ease',
                  }}
                >
                  {state.label}
                </span>
                <span
                  className="mono"
                  style={{
                    fontSize: '1.6rem',
                    fontWeight: 300,
                    lineHeight: 1.0,
                    fontVariantNumeric: 'tabular-nums',
                    color: '#FFFFFF',
                    marginTop: 1,
                  }}
                >
                  {state.remainingSec}
                </span>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'rgba(246, 226, 156, 0.72)',
                    marginTop: 2,
                  }}
                >
                  <Pause size={11} strokeWidth={2.2} aria-hidden="true" />
                </span>
              </>
            ) : (
              <>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#F6E29C',
                    transform: 'translateX(1px)',
                    marginBottom: 3,
                    filter: 'drop-shadow(0 0 6px rgba(212, 175, 55, 0.55))',
                  }}
                >
                  <Play size={20} strokeWidth={2} aria-hidden="true" />
                </span>
                <span
                  style={{
                    fontFamily: 'var(--font-display)',
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    letterSpacing: '0.3em',
                    color: '#F6E29C',
                    lineHeight: 1.2,
                    paddingLeft: '0.3em',
                  }}
                >
                  START
                </span>
                <span
                  className="mono"
                  style={{
                    fontSize: '0.58rem',
                    color: 'rgba(203, 213, 225, 0.8)',
                    marginTop: 3,
                    letterSpacing: '0.04em',
                  }}
                >
                  {isStarted ? `${state.label} · ${state.remainingSec}s` : schemaText}
                </span>
              </>
            )}
          </span>
        </button>
      </div>
    </div>
  );
}
