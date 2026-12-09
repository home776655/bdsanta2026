import { useEffect, useRef, useState } from 'react';
import { ZenAtmosphere, buildZenSprites, initialParticleBudget, type Rgb3, type ZenSprites } from '../zen/zenFx';
import { Pause, Play } from 'lucide-react';
import type { BreathPattern } from '../types';
import { PHASE_LABEL, computeBreathSignal, type BreathPhase } from '../zen/breathSignal';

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

type PhaseKey = BreathPhase;

type BreathState = {
  key: PhaseKey;
  label: (typeof PHASE_LABEL)[BreathPhase];
  remainingSec: number;
  phaseProgress: number;
  expansion: number;
  flow: number;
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
  tex: number;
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

/** Breath state for the HTML countdown / ring; the level and flow come from src/zen/breathSignal.ts. */
function computeBreathState(pattern: BreathPattern, elapsedSec: number): BreathState {
  const sig = computeBreathSignal(pattern, elapsedSec);
  return {
    key: sig.phase,
    label: PHASE_LABEL[sig.phase],
    remainingSec: sig.remainingSec,
    phaseProgress: sig.phaseProgress,
    expansion: sig.level,
    flow: sig.flow,
  };
}
function createInitialSimState(): SimState {
  return {
    time: 0,
    renderedExpansion: 0.24,
    jumpOffset: 0,
    tex: 0,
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

  // Same colour per phase in every scene: cyan inhale, gold hold, emerald exhale, violet rest
  switch (phaseKey) {
    case 'inhale':
      return {
        border: 'rgba(0, 230, 255, 0.72)',
        glow: 'rgba(0, 230, 255, 0.32)',
        labelColor: '#CFFAFE',
        ringColor: '#00E6FF',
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
        border: 'rgba(110, 231, 183, 0.68)',
        glow: 'rgba(16, 185, 129, 0.28)',
        labelColor: '#D1FAE5',
        ringColor: '#6EE7B7',
        playColor: '#E2E8F0',
      };
    case 'rest':
      return {
        border: 'rgba(167, 139, 250, 0.6)',
        glow: 'rgba(139, 92, 246, 0.3)',
        labelColor: '#DDD6FE',
        ringColor: '#A78BFA',
        playColor: '#DDD6FE',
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

/** Accent colour of the atmosphere (particles, halo, rays) per scene. */
const ATMO_RGB: Record<OrbThemeId, Rgb3> = {
  'morning-boot': [255, 205, 140],
  'pre-meeting-buffer': [130, 232, 255],
  'emergency-cooling': [255, 190, 130],
  'incremental-peace': [190, 238, 255],
  'smart-working-reset': [160, 205, 255],
};

/** Halo centre (cover image px) and radius around each scene's focal object. */
const HALO: Record<OrbThemeId, { x: number; y: number; r: number }> = {
  'morning-boot': { x: 430, y: 215, r: 95 },
  'pre-meeting-buffer': { x: 493, y: 310, r: 82 },
  'emergency-cooling': { x: 330, y: 190, r: 80 },
  'incremental-peace': { x: 360, y: 200, r: 90 },
  'smart-working-reset': { x: 365, y: 140, r: 85 },
};

type Layers = {
  key: string;
  overlay: HTMLCanvasElement;
  patch: HTMLCanvasElement | null;
  puffWarm: HTMLCanvasElement;
  puffCyan: HTMLCanvasElement;
};

type Fx = {
  c: CanvasRenderingContext2D;
  /** Texture clock: never stops (ambient floor), faster with |flow|. */
  t: number;
  /** Breath level b (0..1): drives light, alpha, colour. */
  b: number;
  /** Shape level: = b, or a fixed mid value with reduced motion (no geometry swing). */
  g: number;
  /** Signed flow in [-1, 1]: + inhale, - exhale, 0 on hold / rest. */
  flow: number;
  /** 0 with reduced motion (no travelling elements), else 1. */
  motion: number;
  /** Smoothed phase weights: inhale, hold, exhale, rest. */
  w: Float32Array;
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
  travel: number,
  size0: number,
  size1: number,
  alpha: number,
  sway: number,
  seed: number,
): void {
  const { c, t } = fx;
  const [x0, y0, x1, y1, x2, y2] = curve;
  for (let i = 0; i < count; i += 1) {
    const p = frac(travel + i / count + seed * 0.137);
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

/* Scene effects follow the breath signal: b (level), flow (signed velocity), w (phase weights) and
 * t, a clock that never stops (ambient floor) and speeds up with |flow|. */
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const mixRgb = (a: Rgb, b: Rgb, k: number): Rgb => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];

/* ---------------------------------------------------------------- morning-boot */
function fxMorningBoot(fx: Fx): void {
  const { c, t, b, g, layers, motion } = fx;
  c.globalCompositeOperation = 'screen';

  // Dawn light warms with the inhale and cools on the exhale (cool blue-grey -> amber)
  const dawn = mixRgb([150, 175, 220], [255, 186, 112], b);
  glowAt(c, 580, 80, 190, dawn, 0.03 + 0.22 * b, 0.85);
  glowAt(c, 600, 160, 120, mixRgb([170, 190, 230], [255, 214, 160], b), 0.02 + 0.11 * b, 0.7);
  glowAt(c, 250, 250, 90, [255, 170, 90], 0.02 + 0.08 * b, 0.4);

  // Steam rises and thickens on the inhale, hovers on hold, drifts away and thins on the exhale
  const thick = 0.18 + 0.82 * b + 0.3 * fx.w[2];
  puffStream(fx, layers.puffWarm, [252, 244, 236, 150, 264, 36], 22, t * 0.09 * motion, 7 + 3 * b, 30, 0.04 + 0.26 * thick, 26, 1);
  puffStream(fx, layers.puffWarm, [246, 244, 262, 170, 244, 70], 14, t * 0.07 * motion, 5 + 2 * b, 20, 0.03 + 0.2 * thick, 18, 2);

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
  // amplitude: almost flat at rest, full at the top of the breath, damped back down on the exhale
  const amp = 1.2 + 40 * Math.pow(g, 1.3);
  const wave = (x: number) => 227 - amp * Math.sin(((x - 412) / 65) * Math.PI * 2 + t * 2.2 + 1.57);
  c.strokeStyle = rgbaStr(CYAN_RGB, 0.05 + 0.25 * b);
  c.lineWidth = 7;
  c.lineJoin = 'round';
  strokeWave(c, 395, 527, wave, 2);
  c.stroke();
  c.strokeStyle = rgbaStr(CYAN_RGB, 0.22 + 0.33 * b);
  c.lineWidth = 3.4;
  c.stroke();
  c.strokeStyle = `rgba(190, 252, 255, ${(0.55 + 0.4 * b).toFixed(3)})`;
  c.lineWidth = 1.5;
  c.stroke();
  c.restore();

  c.globalCompositeOperation = 'screen';
  glowAt(c, 460, 228, 120, CYAN_RGB, 0.02 + 0.14 * b, 0.7);
}

/* ------------------------------------------------------------ pre-meeting-buffer */
function fxPreMeeting(fx: Fx): void {
  const { c, t, b, g } = fx;
  c.globalCompositeOperation = 'screen';
  const cx = 493;
  const cy = 324;

  glowAt(c, cx, cy, 120, CYAN_RGB, 0.05 + 0.2 * b, 0.3);
  glowAt(c, cx, cy - 22, 26, [255, 226, 150], 0.03 + 0.1 * b, 1);

  // Rings leave the duck on the inhale (staggered), sit at max radius on hold, and
  // contract back into the duck on the exhale; at rest only the base ring is left.
  const bases = [40, 62, 84, 106];
  for (let i = 0; i < bases.length; i += 1) {
    const local = clamp01(g * 1.3 - i * 0.1);
    const wob = 1 + 0.012 * Math.sin(t * 1.6 + i * 1.4);
    const r = (i === 0 ? mix(34, 40, g) : mix(bases[0], bases[i], local)) * wob;
    const a = i === 0 ? 0.5 + 0.3 * b : (0.72 - i * 0.12) * clamp01(b * 1.3 - i * 0.1) ;
    if (a < 0.004) continue;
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

  // always-on slow ripples leaving the duck
  for (let i = 0; i < 3; i += 1) {
    const u = frac(t * 0.09 + i / 3);
    const a = 0.3 * Math.sin(Math.PI * u) * (0.5 + 0.5 * b + 0.4 * fx.w[2]);
    c.save();
    c.translate(cx, cy);
    c.scale(1, 0.235);
    c.lineWidth = 1.1 / 0.235 * 0.45;
    c.strokeStyle = rgbaStr([150, 245, 255], a);
    c.beginPath();
    c.arc(0, 0, 36 + 90 * u, 0, Math.PI * 2);
    c.stroke();
    c.restore();
  }
  glowAt(c, 292, 262, 70, CYAN_RGB, 0.02 + 0.09 * b, 0.9);
  glowAt(c, 215, 245, 52, CYAN_RGB, 0.015 + 0.065 * b, 0.9);
  glowAt(c, 312, 275, 22, [255, 220, 140], 0.02 + 0.12 * b, 0.8);
}

/* -------------------------------------------------------------- emergency-cooling */
function fxEmergency(fx: Fx): void {
  const { c, t, b, g, layers, motion } = fx;
  const heat = 0.06 + 0.84 * b; // the tube heats on the inhale, stays hot on hold, cools on the exhale
  const cold = 1 - heat;
  c.globalCompositeOperation = 'source-over';
  for (const [gx, gy, gr] of [
    [238, 124, 24],
    [236, 184, 30],
  ] as const) {
    const gr2 = c.createRadialGradient(gx, gy, 0, gx, gy, gr);
    gr2.addColorStop(0, `rgba(6, 12, 20, ${(0.62 * cold).toFixed(3)})`);
    gr2.addColorStop(1, 'rgba(6, 12, 20, 0)');
    c.fillStyle = gr2;
    c.fillRect(gx - gr, gy - gr, gr * 2, gr * 2);
  }
  c.globalCompositeOperation = 'screen';
  const flick = 1 + 0.04 * Math.sin(t * 3.1) + 0.02 * Math.sin(t * 5.3 + 1);
  glowAt(c, 238, 130, 85, ORANGE_RGB, (0.05 + 0.5 * heat) * flick, 1.25);
  glowAt(c, 236, 182, 70, ORANGE_RGB, (0.04 + 0.42 * heat) * flick, 1);
  glowAt(c, 238, 126, 22, [255, 220, 150], 0.7 * heat * heat * flick, 1);
  glowAt(c, 238, 128, 95, COOL_RGB, 0.03 + 0.2 * cold, 1.3);
  glowAt(c, 330, 175, 90, [255, 150, 70], 0.02 + 0.1 * heat, 0.6);

  // Smoke is pulled in toward the tube on the inhale (travel falls with b) and flows
  // out, away from the heatsink, on the exhale (travel rises as b falls back).
  const travel = (-1.1 * g + t * 0.025) * motion;
  const dens = 0.05 + 0.1 * b + 0.05 * cold * (1 - b);
  puffStream(fx, layers.puffCyan, [300, 250, 340, 60, 470, 70], 22, travel, 16, 46, dens, 40, 1);
  puffStream(fx, layers.puffCyan, [340, 290, 560, 190, 650, 262], 22, travel * 0.9, 14, 40, dens, 30, 2);
  puffStream(fx, layers.puffCyan, [120, 210, 200, 70, 290, 40], 16, travel * 1.1, 14, 38, dens * 0.9, 34, 3);
  puffStream(fx, layers.puffCyan, [420, 300, 500, 200, 520, 110], 14, travel, 12, 34, dens * 0.8, 26, 4);

  // glint on the gold figurine follows the breath
  glowAt(c, 452, 300, 24, [255, 226, 150], 0.04 + 0.25 * b, 1.2);
}

/* ------------------------------------------------------------ incremental-peace */
function fxPeace(fx: Fx): void {
  const { c, t, b, g, layers } = fx;
  if (layers.patch) {
    c.globalCompositeOperation = 'source-over';
    c.drawImage(layers.patch, 0, 0);
  }
  c.globalCompositeOperation = 'lighter';
  const A = 3 + 82 * g; // grows with the inhale, still at max on hold, flattens on the exhale
  const y0 = 205;
  const lines = 10;
  const fadeGrad = (edge: number, mid: number) => {
    const gr = c.createLinearGradient(158, 0, 562, 0);
    gr.addColorStop(0, rgbaStr([120, 242, 255], edge));
    gr.addColorStop(0.3, rgbaStr([120, 242, 255], mid));
    gr.addColorStop(0.7, rgbaStr([120, 242, 255], mid));
    gr.addColorStop(1, rgbaStr([120, 242, 255], edge));
    return gr;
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
      return y0 + A * amp(s) * Math.sin(phase(s) + t * 2 + off) * (1 - k * 0.035);
    };
    strokeWave(c, 158, 562, wave, 5);
    if (k % 3 === 0) {
      c.lineWidth = 4.2;
      c.strokeStyle = fadeGrad(0.03 + 0.09 * b, 0.01 + 0.02 * b);
      c.stroke();
    }
    c.lineWidth = 0.85;
    c.strokeStyle = fadeGrad(0.3 + 0.45 * b, 0.1 + 0.08 * b);
    c.stroke();
  }
  c.globalCompositeOperation = 'screen';
  glowAt(c, 165, 205, 60, CYAN_RGB, 0.02 + 0.08 * b, 1.2);
  glowAt(c, 555, 205, 60, CYAN_RGB, 0.02 + 0.08 * b, 1.2);

  // Gold rings light up one by one, bottom -> top, as b rises; dim top -> bottom as it falls
  const rings: Array<[number, number, number, number]> = [
    [284, 258, 153, 32], // bottom
    [306, 196, 105, 19],
    [306, 133, 105, 23], // top
  ];
  for (let j = 0; j < rings.length; j += 1) {
    const [rx, ry, rw, rh] = rings[j];
    const lit = smoothstep(0, 1, clamp01(b * 3 - j));
    if (lit <= 0.003) continue;
    const pos = frac(t * 0.22 + j * 0.37);
    const gx = rx - 20 + (rw + 40) * pos;
    const gg = c.createLinearGradient(gx - 18, 0, gx + 18, 0);
    gg.addColorStop(0, 'rgba(255, 240, 190, 0)');
    gg.addColorStop(0.5, rgbaStr(CHAMPAGNE_RGB, 0.15 + 0.6 * lit));
    gg.addColorStop(1, 'rgba(255, 240, 190, 0)');
    c.save();
    c.beginPath();
    c.rect(rx, ry, rw, rh);
    c.clip();
    c.globalAlpha = lit;
    c.fillStyle = gg;
    c.fillRect(rx, ry, rw, rh);
    c.restore();
    glowAt(c, rx + rw / 2, ry + rh / 2, rw * 0.6, GOLD_RGB, 0.1 * lit, 0.3);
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
  const { c, t, b, g, layers } = fx;
  if (layers.patch) {
    c.globalCompositeOperation = 'source-over';
    c.drawImage(layers.patch, 0, 0);
  }
  c.globalCompositeOperation = 'screen';

  // stars brighten with the breath (tiny twinkle, scaled by the flow clock)
  for (const [x, y, ph, sz] of STARS) {
    const tw = 0.5 + 0.5 * Math.sin(t * 1.4 + ph);
    c.fillStyle = `rgba(215, 232, 255, ${(0.05 + 0.6 * b * (0.65 + 0.35 * tw)).toFixed(3)})`;
    c.fillRect(x, y, sz, sz);
  }

  // sky wave: rises and grows on the inhale, lowers and flattens on the exhale
  c.globalCompositeOperation = 'lighter';
  const env = (x: number) => smoothstep(226, 270, x) * smoothstep(504, 450, x);
  const k = 0.1 + 1.35 * g;
  const lift = 16 * (1 - g);
  const w1 = (x: number) =>
    116 + lift + 15 * k * env(x) * Math.sin(((x - 226) / 280) * Math.PI * 2 * 2.1 + t * 1.8) - 6 * (1 - env(x)) * g;
  strokeWave(c, 226, 504, w1, 3);
  c.lineJoin = 'round';
  c.lineWidth = 9;
  c.strokeStyle = rgbaStr(CYAN_RGB, 0.03 + 0.1 * b);
  c.stroke();
  c.lineWidth = 3.4;
  c.strokeStyle = rgbaStr(CYAN_RGB, 0.12 + 0.28 * b);
  c.stroke();
  c.lineWidth = 1.5;
  c.strokeStyle = `rgba(210, 250, 255, ${(0.5 + 0.45 * b).toFixed(3)})`;
  c.stroke();
  const w2 = (x: number) =>
    146 + lift * 0.6 + 6.5 * k * smoothstep(290, 320, x) * smoothstep(440, 410, x) * Math.sin(((x - 290) / 150) * Math.PI * 2 * 1.4 - t * 1.4 + 1);
  strokeWave(c, 290, 440, w2, 3);
  c.lineWidth = 3;
  c.strokeStyle = rgbaStr(CYAN_RGB, 0.03 + 0.06 * b);
  c.stroke();
  c.lineWidth = 1.1;
  c.strokeStyle = rgbaStr([160, 225, 245], 0.2 + 0.3 * b);
  c.stroke();

  c.globalCompositeOperation = 'screen';
  glowAt(c, 365, 112, 150, CYAN_RGB, 0.015 + 0.08 * b, 0.4);
  // monitor glow follows the breath
  const mg = c.createLinearGradient(0, 158, 0, 245);
  mg.addColorStop(0, `rgba(120, 175, 255, ${(0.02 + 0.24 * b).toFixed(3)})`);
  mg.addColorStop(1, `rgba(120, 175, 255, ${(0.01 + 0.09 * b).toFixed(3)})`);
  c.fillStyle = mg;
  c.fillRect(283, 158, 154, 86);
  glowAt(c, 360, 250, 150, [120, 175, 255], 0.02 + 0.12 * b, 0.35);
  glowAt(c, 205, 186, 60, [255, 205, 130], 0.03 + 0.09 * b, 0.7);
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
  const atmoRef = useRef<ZenAtmosphere | null>(null);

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
    let sprites: ZenSprites | null = null;
    let spritesTheme: OrbThemeId | null = null;
    let costAcc = 0;
    let costN = 0;
    let costMax = 0;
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
      if (!sim) {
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

      // Flow (signed, normalised velocity): from the breath signal while running, 0 when paused
      // midway; in idle preview it follows the idle wave.
      const flow = isRunning
        ? breath.flow
        : isPausedMidway
          ? 0
          : Math.cos(sim.time * 0.72 - Math.PI / 2) * 0.6;
      const phW = atmoRef.current?.weights();
      // ambient floor 0.4 (never still), faster with the flow; the hold keeps a gentle swell
      sim.tex += dt * (0.4 + 0.9 * Math.abs(flow) + (phW ? 0.15 * phW[1] : 0)) * (reducedMotion ? 0.35 : 1);

      const { width: w, height: h } = dimsRef.current;
      const dpr = dprRef.current;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        return; // backing store not updated yet
      }
      const L = ensureLayers(w, h, dpr, themeId);
      // reduced motion: no geometry swing or travel, only a gentle glow that follows b
      const exp = sim.renderedExpansion;
      const shape = reducedMotion ? 0.5 : exp;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#070D17';
      ctx.fillRect(0, 0, w, h);

      if (!atmoRef.current) {
        const bud = initialParticleBudget(dpr);
        atmoRef.current = new ZenAtmosphere(bud.max, bud.start);
      }
      const atmo = atmoRef.current;
      if (!sprites || spritesTheme !== themeId) {
        sprites = buildZenSprites(ATMO_RGB[themeId]);
        spritesTheme = themeId;
      }
      // parallax camera: slow drift plus a dolly that follows the breath level
      const camX = reducedMotion ? 0 : 3.5 * Math.sin(sim.time * 0.21) + 3 * (exp - 0.5);
      const camY = reducedMotion ? 0 : 2.5 * Math.cos(sim.time * 0.17) - 6 * (exp - 0.5);
      const t0 = performance.now();

      const cover = coverRef.current;
      if (cover && cover.id === themeId && cover.img.complete && cover.img.naturalWidth > 0) {
        // object-fit: cover around a per-scene focal point, with a Ken Burns breath (1.03 -> 1.09)
        const focal = FOCAL[themeId];
        const zoom = reducedMotion ? 1.04 : 1.03 + 0.06 * exp; // in on inhale, steady on hold, out on exhale
        const s = Math.max(w / IW, h / IH) * zoom;
        const ox = Math.min(0, Math.max(w - IW * s, w / 2 - focal.x * IW * s + camX * 0.35));
        const oy = Math.min(0, Math.max(h - IH * s, h / 2 - focal.y * IH * s + camY * 0.35));
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * ox, dpr * oy);
        ctx.drawImage(cover.img, 0, 0, IW, IH);
        drawScene(themeId, { c: ctx, t: sim.tex, b: exp, g: shape, flow, motion: reducedMotion ? 0 : 1, w: atmo.weights(), layers: L });
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const ha = HALO[themeId];
        const hx = Math.min(w * 0.85, Math.max(w * 0.15, ox + ha.x * s));
        const hy = Math.min(h * 0.85, Math.max(h * 0.15, oy + ha.y * s));
        atmo.draw(ctx, sprites, {
          w,
          h,
          hx,
          hy,
          hr: ha.r * s,
          phase: isRunning || isPausedMidway ? breath.key : 'rest',
          progress: isRunning ? breath.phaseProgress : 1,
          b: exp,
          time: sim.time,
          dt,
          camX,
          camY,
          reduced: reducedMotion,
        });
      }
      // adaptive particle count from the measured cost of this frame
      costAcc += performance.now() - t0;
      costN += 1;
      if (costN >= 45) {
        const avg = costAcc / costN;
        if (avg > 9 && atmo.active > 60) atmo.active = Math.max(60, atmo.active - 20);
        else if (avg < 3.5 && atmo.active < atmo.max) atmo.active = Math.min(atmo.max, atmo.active + 10);
        (window as unknown as { __zenCost?: unknown }).__zenCost = { avg, max: costMax, n: atmo.active };
        costAcc = 0;
        costN = 0;
        costMax = 0;
      }
      costMax = Math.max(costMax, performance.now() - t0);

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
      className="orb-wrap"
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
        className={fill ? 'orb-stage orb-stage-fill' : 'orb-stage'}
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
