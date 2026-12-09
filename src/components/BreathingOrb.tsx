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

type StageDims = {
  width: number;
  height: number;
};

type SimState = {
  time: number;
  renderedExpansion: number;
  jumpOffset: number;
  thermalHeat: number;
  thermalJumpOffset: number;
  wasRunning: boolean;
  lastPatternSig: string;
};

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
  return {
    time: 0,
    renderedExpansion: 0.24,
    jumpOffset: 0,
    thermalHeat: 0.72,
    thermalJumpOffset: 0,
    wasRunning: false,
    lastPatternSig: '',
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
 * Cover-photo scenes: each session animates ITS cover image (public/assets/zen/<id>.jpg).
 * Effects are drawn in image coordinates (IW x IH = the cover size), breath-synced.
 * ============================================================================ */
const TARGET_FPS = 30;
const FRAME_MS = 1000 / TARGET_FPS;
const MAX_DPR = 2;
const IW = 720;
const IH = 402;

const GOLD_RGB: Rgb = [212, 175, 55];
const CHAMPAGNE_RGB: Rgb = [246, 226, 156];
const CYAN_RGB: Rgb = [70, 232, 255];
const ORANGE_RGB: Rgb = [255, 140, 40];
const COOL_RGB: Rgb = [56, 189, 248];

/** Focal point (normalised cover coordinates) kept at the stage centre by the object-fit cover crop. */
const FOCAL: Record<OrbThemeId, { x: number; y: number }> = {
  'morning-boot': { x: 0.55, y: 0.52 },
  'pre-meeting-buffer': { x: 0.53, y: 0.62 },
  'emergency-cooling': { x: 0.5, y: 0.5 },
  'incremental-peace': { x: 0.5, y: 0.52 },
  'smart-working-reset': { x: 0.5, y: 0.5 },
};

type Mote = { x: number; y: number; speed: number; size: number; phase: number; drift: number };

function createMotes(): Mote[] {
  const motes: Mote[] = [];
  for (let i = 0; i < 16; i += 1) {
    motes.push({
      x: ((i * 47 + 9) % 100) / 100,
      y: ((i * 31 + 5) % 100) / 100,
      speed: 0.012 + ((i * 7) % 6) * 0.006,
      size: i % 6 === 0 ? 1.9 : i % 2 === 0 ? 1.2 : 0.8,
      phase: (i * 1.91) % (Math.PI * 2),
      drift: 0.008 + ((i * 3) % 5) * 0.004,
    });
  }
  return motes;
}

type Layers = {
  key: string;
  overlay: HTMLCanvasElement;
  patch: HTMLCanvasElement | null;
  puffWarm: HTMLCanvasElement;
  puffCyan: HTMLCanvasElement;
};

type Fx = {
  c: CanvasRenderingContext2D;
  t: number;
  exp: number;
  heat: number;
  layers: Layers;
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

function frac(v: number): number {
  return v - Math.floor(v);
}

/** Soft round sprite (white-ish core fading to nothing): cheap smoke / steam puff. */
function buildPuff(rgb: Rgb): HTMLCanvasElement {
  const s = makeCanvas(64, 64);
  const c = s.getContext('2d');
  if (!c) return s;
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, rgbaStr(rgb, 1));
  g.addColorStop(0.35, rgbaStr(rgb, 0.45));
  g.addColorStop(1, rgbaStr(rgb, 0));
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  return s;
}

/** Vignette + depth fades + champagne-gold hairline frame with four screws (static, drawn once). */
function buildOverlay(w: number, h: number, dpr: number): HTMLCanvasElement {
  const canvas = makeCanvas(w * dpr, h * dpr);
  const c = canvas.getContext('2d');
  if (!c) return canvas;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const minDim = Math.min(w, h);

  const vig = c.createRadialGradient(w / 2, h * 0.47, minDim * 0.34, w / 2, h * 0.47, Math.hypot(w, h) * 0.55);
  vig.addColorStop(0, 'rgba(5, 9, 18, 0)');
  vig.addColorStop(0.7, 'rgba(5, 9, 18, 0.2)');
  vig.addColorStop(1, 'rgba(5, 9, 18, 0.7)');
  c.fillStyle = vig;
  c.fillRect(0, 0, w, h);

  const depth = c.createLinearGradient(0, 0, 0, h);
  depth.addColorStop(0, 'rgba(5, 9, 18, 0.3)');
  depth.addColorStop(0.16, 'rgba(5, 9, 18, 0)');
  depth.addColorStop(0.8, 'rgba(5, 9, 18, 0)');
  depth.addColorStop(1, 'rgba(5, 9, 18, 0.45)');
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

/** Paste `draw` into a w x h tile with feathered edges (fade widths in px) at (x, y) of `dst`. */
function pasteFeathered(
  dst: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fade: { l: number; r: number; t: number; b: number },
  draw: (c: CanvasRenderingContext2D) => void,
): void {
  const tile = makeCanvas(w, h);
  const c = tile.getContext('2d');
  if (!c) return;
  draw(c);
  c.globalCompositeOperation = 'destination-in';
  const gx = c.createLinearGradient(0, 0, w, 0);
  gx.addColorStop(0, fade.l > 0 ? 'rgba(0,0,0,0)' : 'rgba(0,0,0,1)');
  gx.addColorStop(fade.l / w, 'rgba(0,0,0,1)');
  gx.addColorStop(1 - fade.r / w, 'rgba(0,0,0,1)');
  gx.addColorStop(1, fade.r > 0 ? 'rgba(0,0,0,0)' : 'rgba(0,0,0,1)');
  c.fillStyle = gx;
  c.fillRect(0, 0, w, h);
  const gy = c.createLinearGradient(0, 0, 0, h);
  gy.addColorStop(0, fade.t > 0 ? 'rgba(0,0,0,0)' : 'rgba(0,0,0,1)');
  gy.addColorStop(fade.t / h, 'rgba(0,0,0,1)');
  gy.addColorStop(1 - fade.b / h, 'rgba(0,0,0,1)');
  gy.addColorStop(1, fade.b > 0 ? 'rgba(0,0,0,0)' : 'rgba(0,0,0,1)');
  c.fillStyle = gy;
  c.fillRect(0, 0, w, h);
  dst.drawImage(tile, x, y);
}

/**
 * Clean-up patches painted over the static waves of the cover so the animated waves replace them
 * (the backgrounds are smooth gradients: a clean strip stretched across the wave area matches them).
 */
function buildPatch(img: HTMLImageElement, id: OrbThemeId): HTMLCanvasElement | null {
  if (!img.complete || img.naturalWidth === 0) return null;
  if (id !== 'incremental-peace' && id !== 'smart-working-reset') return null;
  const patch = makeCanvas(IW, IH);
  const c = patch.getContext('2d');
  if (!c) return null;
  const kx = img.naturalWidth / IW;
  const ky = img.naturalHeight / IH;
  const src = (c2: CanvasRenderingContext2D, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) =>
    c2.drawImage(img, sx * kx, sy * ky, sw * kx, sh * ky, dx, dy, dw, dh);
  if (id === 'incremental-peace') {
    // background brightens toward the stones: interpolate each column between a clean row above and below
    const interp = (t: CanvasRenderingContext2D, sx: number, w: number, h: number) => {
      src(t, sx, 128, w, 2, 0, 0, w, h);
      const low = makeCanvas(w, h);
      const lc = low.getContext('2d');
      if (!lc) return;
      src(lc, sx, 270, w, 2, 0, 0, w, h);
      lc.globalCompositeOperation = 'destination-in';
      const g = lc.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,1)');
      lc.fillStyle = g;
      lc.fillRect(0, 0, w, h);
      t.drawImage(low, 0, 0);
    };
    pasteFeathered(c, 140, 136, 141, 134, { l: 14, r: 10, t: 10, b: 6 }, (t) => interp(t, 140, 141, 134));
    pasteFeathered(c, 439, 136, 141, 134, { l: 10, r: 14, t: 10, b: 6 }, (t) => interp(t, 439, 141, 134));
  } else {
    pasteFeathered(c, 222, 92, 286, 63, { l: 14, r: 12, t: 8, b: 0 }, (t) => {
      src(t, 212, 92, 6, 63, 0, 0, 286, 63);
      // window mullions are vertical and uniform: shift them from the clean rows above
      src(t, 246, 28, 22, 63, 246 - 222, 0, 22, 63);
      src(t, 456, 28, 20, 63, 456 - 222, 0, 20, 63);
    });
  }
  return patch;
}

function glowAt(c: CanvasRenderingContext2D, x: number, y: number, r: number, rgb: Rgb, a: number, ySquash = 1): void {
  if (a <= 0.002 || r <= 0) return;
  c.save();
  c.translate(x, y);
  c.scale(1, ySquash);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, rgbaStr(rgb, a));
  g.addColorStop(0.45, rgbaStr(rgb, a * 0.35));
  g.addColorStop(1, rgbaStr(rgb, 0));
  c.fillStyle = g;
  c.fillRect(-r, -r, r * 2, r * 2);
  c.restore();
}

/** A rising / drifting stateless puff stream along a quadratic curve. */
function puffStream(
  fx: Fx,
  sprite: HTMLCanvasElement,
  curve: [number, number, number, number, number, number],
  count: number,
  speed: number,
  size0: number,
  size1: number,
  alpha: number,
  sway: number,
  seed: number,
): void {
  const { c, t } = fx;
  const [x0, y0, x1, y1, x2, y2] = curve;
  for (let i = 0; i < count; i += 1) {
    const p = frac(t * speed + i / count + seed * 0.137);
    const q = 1 - p;
    let x = q * q * x0 + 2 * q * p * x1 + p * p * x2;
    let y = q * q * y0 + 2 * q * p * y1 + p * p * y2;
    x += sway * p * (Math.sin(p * 6.3 + i * 2.1 + t * 0.7 + seed) + 0.5 * Math.sin(p * 13 + i * 1.3 - t * 1.1));
    y += sway * 0.35 * p * Math.sin(p * 5 + i * 0.9 + t * 0.6);
    const r = size0 + (size1 - size0) * p;
    const a = alpha * Math.pow(Math.sin(Math.PI * p), 1.3);
    if (a < 0.003) continue;
    c.globalAlpha = a;
    c.drawImage(sprite, x - r, y - r, r * 2, r * 2);
  }
  c.globalAlpha = 1;
}

function strokeWave(
  c: CanvasRenderingContext2D,
  x0: number,
  x1: number,
  yAt: (x: number) => number,
  step: number,
): void {
  c.beginPath();
  for (let x = x0; x <= x1 + 0.01; x += step) {
    const y = yAt(x);
    if (x === x0) c.moveTo(x, y);
    else c.lineTo(x, y);
  }
}

/* ---------------------------------------------------------------- morning-boot */
function fxMorningBoot(fx: Fx): void {
  const { c, t, exp, layers } = fx;
  c.globalCompositeOperation = 'screen';

  // Dawn light through the window warms with the inhale
  glowAt(c, 580, 80, 190, [255, 186, 112], 0.05 + 0.2 * exp, 0.85);
  glowAt(c, 600, 160, 120, [255, 214, 160], 0.03 + 0.1 * exp, 0.7);
  // lamp-like glow on the table around the cup
  glowAt(c, 250, 250, 90, [255, 170, 90], 0.03 + 0.07 * exp, 0.4);

  // Steam wisps rising from the cup
  puffStream(fx, layers.puffWarm, [252, 244, 236, 150, 264, 36], 22, 0.075 + 0.04 * exp, 7, 30, 0.16 + 0.1 * exp, 26, 1);
  puffStream(fx, layers.puffWarm, [246, 244, 262, 170, 244, 70], 14, 0.06 + 0.03 * exp, 5, 20, 0.1 + 0.08 * exp, 18, 2);

  // Oscilloscope: repaint the glass, redraw the trace live
  const sx = 390;
  const sy = 177;
  const sw = 143;
  const sh = 98;
  c.globalCompositeOperation = 'source-over';
  c.save();
  roundedRectPath(c, sx, sy, sw, sh, 3);
  c.clip();
  c.fillStyle = 'rgba(4, 12, 16, 0.97)';
  c.fillRect(sx, sy, sw, sh);
  const sheen = c.createLinearGradient(sx, sy, sx + sw * 0.6, sy + sh);
  sheen.addColorStop(0, 'rgba(120, 170, 180, 0.07)');
  sheen.addColorStop(0.5, 'rgba(120, 170, 180, 0)');
  c.fillStyle = sheen;
  c.fillRect(sx, sy, sw, sh);
  c.strokeStyle = 'rgba(60, 170, 190, 0.16)';
  c.lineWidth = 0.6;
  c.beginPath();
  for (let gx = sx + 8; gx < sx + sw; gx += 14) {
    c.moveTo(gx, sy);
    c.lineTo(gx, sy + sh);
  }
  for (let gy = sy + 6; gy < sy + sh; gy += 14) {
    c.moveTo(sx, gy);
    c.lineTo(sx + sw, gy);
  }
  c.stroke();
  c.globalCompositeOperation = 'lighter';
  const amp = 11 + 30 * exp;
  const wave = (x: number) =>
    227 - amp * Math.sin(((x - 412) / 65) * Math.PI * 2 + t * 1.1 + 1.57) * (1 + 0.08 * Math.sin(t * 2.3 + x * 0.05));
  const glowA = 0.12 + 0.2 * exp;
  c.strokeStyle = rgbaStr(CYAN_RGB, glowA);
  c.lineWidth = 7;
  c.lineJoin = 'round';
  strokeWave(c, 395, 527, wave, 2);
  c.stroke();
  c.strokeStyle = rgbaStr(CYAN_RGB, 0.3 + 0.25 * exp);
  c.lineWidth = 3.4;
  c.stroke();
  c.strokeStyle = 'rgba(190, 252, 255, 0.95)';
  c.lineWidth = 1.5;
  c.stroke();
  c.restore();

  c.globalCompositeOperation = 'screen';
  glowAt(c, 460, 228, 120, CYAN_RGB, 0.04 + 0.11 * exp, 0.7);
}

/* ------------------------------------------------------------ pre-meeting-buffer */
function fxPreMeeting(fx: Fx): void {
  const { c, t, exp } = fx;
  c.globalCompositeOperation = 'screen';
  const cx = 493;
  const cy = 324;

  glowAt(c, cx, cy, 120, CYAN_RGB, 0.07 + 0.16 * exp, 0.3);
  glowAt(c, cx, cy - 22, 26, [255, 226, 150], 0.04 + 0.09 * exp, 1);

  // Ripple rings: expand on the inhale, contract and fade on the exhale
  const bases = [40, 62, 84, 106];
  for (let i = 0; i < bases.length; i += 1) {
    const wob = 1 + 0.025 * Math.sin(t * 1.6 + i * 1.4);
    const r = bases[i] * (0.56 + 0.62 * exp) * wob;
    const a = (0.7 - i * 0.12) * (0.35 + 0.65 * exp);
    c.save();
    c.translate(cx, cy);
    c.scale(1, 0.235);
    c.lineWidth = 9 / 0.235 * 0.35;
    c.strokeStyle = rgbaStr(CYAN_RGB, a * 0.16);
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.stroke();
    c.lineWidth = 2.6 / 0.235 * 0.45;
    c.strokeStyle = rgbaStr([150, 245, 255], a * 0.85);
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.stroke();
    c.restore();
  }

  // Soft glow on the headphones: cups and golden slider
  glowAt(c, 292, 262, 70, CYAN_RGB, 0.025 + 0.085 * exp, 0.9);
  glowAt(c, 215, 245, 52, CYAN_RGB, 0.02 + 0.06 * exp, 0.9);
  glowAt(c, 312, 275, 22, [255, 220, 140], 0.03 + 0.12 * exp * (0.7 + 0.3 * Math.sin(t * 1.3)), 0.8);
}

/* -------------------------------------------------------------- emergency-cooling */
function fxEmergency(fx: Fx): void {
  const { c, t, exp, heat, layers } = fx;
  const cold = 1 - heat;
  // Cooling: dim the tube's own orange before adding the live glow
  c.globalCompositeOperation = 'source-over';
  for (const [gx, gy, gr] of [
    [238, 124, 24],
    [236, 184, 30],
  ] as const) {
    const g = c.createRadialGradient(gx, gy, 0, gx, gy, gr);
    g.addColorStop(0, `rgba(6, 12, 20, ${(0.62 * cold).toFixed(3)})`);
    g.addColorStop(1, 'rgba(6, 12, 20, 0)');
    c.fillStyle = g;
    c.fillRect(gx - gr, gy - gr, gr * 2, gr * 2);
  }
  c.globalCompositeOperation = 'screen';
  const flick = 1 + 0.05 * Math.sin(t * 7.3) + 0.03 * Math.sin(t * 11.1);
  glowAt(c, 238, 130, 85, ORANGE_RGB, (0.05 + 0.5 * heat) * flick, 1.25);
  glowAt(c, 236, 182, 70, ORANGE_RGB, (0.04 + 0.42 * heat) * flick, 1);
  glowAt(c, 238, 126, 22, [255, 220, 150], 0.7 * heat * heat * flick, 1);
  glowAt(c, 238, 128, 95, COOL_RGB, 0.03 + 0.2 * cold, 1.3);
  // heated fins
  glowAt(c, 330, 175, 90, [255, 150, 70], 0.02 + 0.1 * heat, 0.6);

  // Cyan smoke flowing: faster and thicker while cooling
  const flow = 0.045 + 0.03 * (1 - heat);
  const dens = 0.1 + 0.07 * (1 - heat) + 0.03 * exp;
  puffStream(fx, layers.puffCyan, [300, 250, 340, 60, 470, 70], 22, flow, 16, 46, dens, 40, 1);
  puffStream(fx, layers.puffCyan, [340, 290, 560, 190, 650, 262], 22, flow * 0.9, 14, 40, dens, 30, 2);
  puffStream(fx, layers.puffCyan, [120, 210, 200, 70, 290, 40], 16, flow * 1.1, 14, 38, dens * 0.9, 34, 3);
  puffStream(fx, layers.puffCyan, [420, 300, 500, 200, 520, 110], 14, flow, 12, 34, dens * 0.8, 26, 4);

  // glint on the gold figurine
  const gl = Math.pow(Math.max(0, Math.sin(t * 1.1)), 6);
  glowAt(c, 452, 300, 24, [255, 226, 150], 0.05 + 0.3 * gl + 0.05 * exp, 1.2);
}

/* ------------------------------------------------------------ incremental-peace */
function fxPeace(fx: Fx): void {
  const { c, t, exp, layers } = fx;
  if (layers.patch) {
    c.globalCompositeOperation = 'source-over';
    c.drawImage(layers.patch, 0, 0);
  }
  c.globalCompositeOperation = 'lighter';
  const A = 38 + 46 * exp;
  const y0 = 205;
  const lines = 10;
  // brighter at the lobes, dim across the stones (the cover's own lines stay visible there)
  const fadeGrad = (edge: number, mid: number) => {
    const g = c.createLinearGradient(158, 0, 562, 0);
    g.addColorStop(0, rgbaStr([120, 242, 255], edge));
    g.addColorStop(0.3, rgbaStr([120, 242, 255], mid));
    g.addColorStop(0.7, rgbaStr([120, 242, 255], mid));
    g.addColorStop(1, rgbaStr([120, 242, 255], edge));
    return g;
  };
  const amp = (s: number) => {
    const a = Math.abs(s);
    return (0.1 + 0.9 * a * a) * smoothstep(1.02, 0.92, a);
  };
  const phase = (s: number) => Math.sign(s) * (3.1 * Math.abs(s) + 5.2 * s * s);
  for (let k = 0; k < lines; k += 1) {
    const off = k * 0.2;
    const wave = (x: number) => {
      const s = (x - 360) / 200;
      return y0 + A * amp(s) * Math.sin(phase(s) + t * 1.0 + off) * (1 - k * 0.035);
    };
    strokeWave(c, 158, 562, wave, 5);
    if (k % 3 === 0) {
      c.lineWidth = 4.2;
      c.strokeStyle = fadeGrad(0.07 + 0.05 * exp, 0.02);
      c.stroke();
    }
    c.lineWidth = 0.85;
    c.strokeStyle = fadeGrad(0.55 + 0.2 * exp, 0.16);
    c.stroke();
  }
  c.globalCompositeOperation = 'screen';
  glowAt(c, 165, 205, 60, CYAN_RGB, 0.03 + 0.06 * exp, 1.2);
  glowAt(c, 555, 205, 60, CYAN_RGB, 0.03 + 0.06 * exp, 1.2);

  // Gold rings: a glint sweeps across each of them
  const rings: Array<[number, number, number, number]> = [
    [306, 133, 105, 23],
    [306, 196, 105, 19],
    [284, 258, 153, 32],
  ];
  for (let i = 0; i < rings.length; i += 1) {
    const [rx, ry, rw, rh] = rings[i];
    const pos = frac(t * 0.16 + i * 0.37);
    const gx = rx - 20 + (rw + 40) * pos;
    const g = c.createLinearGradient(gx - 18, 0, gx + 18, 0);
    g.addColorStop(0, 'rgba(255, 240, 190, 0)');
    g.addColorStop(0.5, rgbaStr(CHAMPAGNE_RGB, 0.34 + 0.4 * exp));
    g.addColorStop(1, 'rgba(255, 240, 190, 0)');
    c.save();
    c.beginPath();
    c.rect(rx, ry, rw, rh);
    c.clip();
    c.fillStyle = g;
    c.fillRect(rx, ry, rw, rh);
    c.restore();
    glowAt(c, rx + rw / 2, ry + rh / 2, rw * 0.6, GOLD_RGB, 0.025 + 0.07 * exp, 0.3);
  }
}

/* ----------------------------------------------------------- smart-working-reset */
const STARS: Array<[number, number, number, number]> = (() => {
  const out: Array<[number, number, number, number]> = [];
  for (let i = 0; i < 46; i += 1) {
    const x = 64 + ((i * 97 + 31) % 580);
    const y = 8 + ((i * 53 + 17) % 170);
    if ((x > 247 && x < 270) || (x > 452 && x < 476)) continue;
    out.push([x, y, (i * 2.37) % 6.28, i % 5 === 0 ? 1.5 : 0.9]);
  }
  return out;
})();

function fxSmartWorking(fx: Fx): void {
  const { c, t, exp, layers } = fx;
  if (layers.patch) {
    c.globalCompositeOperation = 'source-over';
    c.drawImage(layers.patch, 0, 0);
  }
  c.globalCompositeOperation = 'screen';

  // twinkling stars
  for (const [x, y, ph, sz] of STARS) {
    const tw = 0.5 + 0.5 * Math.sin(t * 1.4 + ph);
    c.fillStyle = `rgba(215, 232, 255, ${(0.12 + 0.55 * tw * tw).toFixed(3)})`;
    c.fillRect(x, y, sz, sz);
  }

  // wave across the sky
  c.globalCompositeOperation = 'lighter';
  const env = (x: number) => smoothstep(226, 270, x) * smoothstep(504, 450, x);
  const k = 0.55 + 0.9 * exp;
  const w1 = (x: number) => 116 + 15 * k * env(x) * Math.sin(((x - 226) / 280) * Math.PI * 2 * 2.1 + t * 0.9) - 6 * (1 - env(x));
  strokeWave(c, 226, 504, w1, 3);
  c.lineJoin = 'round';
  c.lineWidth = 9;
  c.strokeStyle = rgbaStr(CYAN_RGB, 0.06 + 0.07 * exp);
  c.stroke();
  c.lineWidth = 3.4;
  c.strokeStyle = rgbaStr(CYAN_RGB, 0.24 + 0.14 * exp);
  c.stroke();
  c.lineWidth = 1.5;
  c.strokeStyle = 'rgba(210, 250, 255, 0.95)';
  c.stroke();
  const w2 = (x: number) => 146 + 6.5 * k * smoothstep(290, 320, x) * smoothstep(440, 410, x) * Math.sin(((x - 290) / 150) * Math.PI * 2 * 1.4 - t * 0.7 + 1);
  strokeWave(c, 290, 440, w2, 3);
  c.lineWidth = 3;
  c.strokeStyle = rgbaStr(CYAN_RGB, 0.05 + 0.04 * exp);
  c.stroke();
  c.lineWidth = 1.1;
  c.strokeStyle = rgbaStr([160, 225, 245], 0.35 + 0.15 * exp);
  c.stroke();

  c.globalCompositeOperation = 'screen';
  glowAt(c, 365, 112, 150, CYAN_RGB, 0.025 + 0.06 * exp, 0.4);
  // monitor glow breathes
  const mg = c.createLinearGradient(0, 158, 0, 245);
  mg.addColorStop(0, `rgba(120, 175, 255, ${(0.05 + 0.2 * exp).toFixed(3)})`);
  mg.addColorStop(1, `rgba(120, 175, 255, ${(0.02 + 0.07 * exp).toFixed(3)})`);
  c.fillStyle = mg;
  c.fillRect(283, 158, 154, 86);
  glowAt(c, 360, 250, 150, [120, 175, 255], 0.03 + 0.1 * exp, 0.35);
  // warm desk lamp
  glowAt(c, 205, 186, 60, [255, 205, 130], 0.04 + 0.08 * exp, 0.7);
}

function drawScene(themeId: OrbThemeId, fx: Fx): void {
  switch (themeId) {
    case 'morning-boot':
      fxMorningBoot(fx);
      break;
    case 'pre-meeting-buffer':
      fxPreMeeting(fx);
      break;
    case 'emergency-cooling':
      fxEmergency(fx);
      break;
    case 'incremental-peace':
      fxPeace(fx);
      break;
    case 'smart-working-reset':
      fxSmartWorking(fx);
      break;
  }
  fx.c.globalCompositeOperation = 'source-over';
  fx.c.globalAlpha = 1;
}

function drawMotes(
  ctx: CanvasRenderingContext2D,
  motes: Mote[],
  time: number,
  w: number,
  h: number,
  exp: number,
  dt: number,
  motionScale: number,
): void {
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const lift = (0.35 + 0.9 * exp) * motionScale;
  for (const m of motes) {
    m.y -= m.speed * dt * lift;
    if (m.y < -0.03) m.y = 1.03;
    const px = (m.x + Math.sin(time * 0.35 + m.phase) * m.drift) * w;
    const py = m.y * h;
    const tw = 0.45 + 0.55 * Math.sin(time * 1.3 + m.phase * 2);
    const alpha = (0.14 + 0.32 * tw) * (0.7 + 0.5 * exp);
    ctx.fillStyle = rgbaStr(CHAMPAGNE_RGB, alpha);
    ctx.beginPath();
    ctx.arc(px, py, m.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

let measureCtx: CanvasRenderingContext2D | null | undefined;

/** Largest font (<= 9.5px) at which the phase word fits the chord of the progress ring at its height. */
function fitPhaseLabel(label: string, diameter: number): { size: number; spacing: number } {
  // ring radius in px (svg inset 4 + radius 44% of the rest), minus stroke and a 3px margin
  const inner = (diameter - 6 - 8) * 0.44 - 1.1 - 3;
  const labelTop = 17 + 5.5; // distance from the centre to the top corners of the word
  const half = Math.sqrt(Math.max(1, inner * inner - labelTop * labelTop));
  const avail = half * 2;
  let size = 9.5;
  if (typeof document === 'undefined') return { size, spacing: 1 };
  if (measureCtx === undefined) measureCtx = document.createElement('canvas').getContext('2d');
  if (!measureCtx) return { size: 8, spacing: 1 };
  const fam = getComputedStyle(document.documentElement).getPropertyValue('--font-display').trim() || 'sans-serif';
  measureCtx.font = `600 100px ${fam}`;
  const per100 = measureCtx.measureText(label).width / 100; // width per px of font size
  const widthAt = (fs: number) => per100 * fs + label.length * 0.12 * fs;
  while (size > 6 && widthAt(size) > avail) size -= 0.25;
  return { size, spacing: 0.12 * size };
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
      const patch = coverReady && cover && cover.id === themeId ? buildPatch(cover.img, themeId) : null;
      layers = {
        key,
        overlay: buildOverlay(w, h, dpr),
        patch,
        puffWarm: layers?.puffWarm ?? buildPuff([236, 230, 220]),
        puffCyan: layers?.puffCyan ?? buildPuff([70, 215, 240]),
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
      sim.time += reducedMotion ? dt * 0.25 : dt;

      const {
        pattern: curPattern,
        running: isRunning,
        elapsedSec: curElapsed,
        themeId,
      } = propsRef.current;

      const breath = computeBreathState(curPattern, curElapsed);
      const isPausedMidway = !isRunning && curElapsed > 0.05;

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
      let targetHeat = 0.74;
      if (isRunning) {
        if (breath.key === 'inhale') {
          targetHeat = 0.42 + 0.46 * easeSinusoidal(breath.phaseProgress);
        } else if (breath.key === 'hold') {
          targetHeat = 0.88 + 0.05 * Math.sin(sim.time * 2.6);
        } else if (breath.key === 'exhale') {
          targetHeat = 0.88 - 0.82 * easeSinusoidal(breath.phaseProgress);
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

      const { width: w, height: h } = dimsRef.current;
      const dpr = dprRef.current;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        return; // backing store not updated yet
      }
      const L = ensureLayers(w, h, dpr, themeId);
      // reduced motion: static photo with a gentle slow glow instead of the full breath swing
      const exp = reducedMotion ? 0.5 + 0.12 * Math.sin(sim.time * 0.6) : sim.renderedExpansion;
      const heat = reducedMotion ? 0.55 + 0.1 * Math.sin(sim.time * 0.6) : sim.thermalHeat;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#070D17';
      ctx.fillRect(0, 0, w, h);

      const cover = coverRef.current;
      if (cover && cover.id === themeId && cover.img.complete && cover.img.naturalWidth > 0) {
        // object-fit: cover around a per-scene focal point, with a Ken Burns breath (1.00 -> 1.06)
        const focal = FOCAL[themeId];
        const zoom = reducedMotion ? 1.02 : 1 + 0.06 * exp;
        const s = Math.max(w / IW, h / IH) * zoom;
        const ox = Math.min(0, Math.max(w - IW * s, w / 2 - focal.x * IW * s));
        const oy = Math.min(0, Math.max(h - IH * s, h / 2 - focal.y * IH * s));
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * ox, dpr * oy);
        ctx.drawImage(cover.img, 0, 0, IW, IH);
        drawScene(themeId, { c: ctx, t: sim.time, exp, heat, layers: L });
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }

      drawMotes(ctx, motes, sim.time, w, h, exp, dt, reducedMotion ? 0.28 : 1);
      ctx.drawImage(L.overlay, 0, 0, w, h);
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
  const buttonDiameter = running ? 116 : 104;
  const buttonTop = running || isStarted ? `calc(100% - ${Math.round(buttonDiameter / 2) + 16}px)` : '50%';
  const labelFont = fitPhaseLabel(state.label, buttonDiameter);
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
                    position: 'absolute',
                    left: '50%',
                    top: 'calc(50% - 17px)',
                    transform: 'translate(-50%, -50%)',
                    whiteSpace: 'nowrap',
                    fontFamily: 'var(--font-display)',
                    fontSize: `${labelFont.size}px`,
                    fontWeight: 600,
                    letterSpacing: `${labelFont.spacing}px`,
                    textTransform: 'uppercase',
                    color: accent.labelColor,
                    lineHeight: 1,
                    paddingLeft: `${labelFont.spacing}px`,
                    textShadow: `0 0 8px ${accent.glow}`,
                    transition: 'color 0.6s ease',
                  }}
                >
                  {state.label}
                </span>
                <span
                  className="mono"
                  style={{
                    position: 'absolute',
                    left: '50%',
                    top: 'calc(50% + 7px)',
                    transform: 'translate(-50%, -50%)',
                    fontSize: '1.7rem',
                    fontWeight: 300,
                    lineHeight: 1,
                    fontVariantNumeric: 'tabular-nums',
                    color: '#FFFFFF',
                  }}
                >
                  {state.remainingSec}
                </span>
                <span
                  style={{
                    position: 'absolute',
                    left: '50%',
                    top: 'calc(50% + 29px)',
                    transform: 'translate(-50%, -50%)',
                    display: 'inline-flex',
                    color: 'rgba(246, 226, 156, 0.72)',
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
