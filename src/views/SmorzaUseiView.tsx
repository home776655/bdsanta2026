import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Crown,
  Maximize2,
  Minimize2,
  Play,
  RotateCcw,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  CEO_BYPASS_BANNER_TEXT,
  CEO_BYPASS_DURATION_SEC,
  CEO_BYPASS_SMASH_POINTS,
  SMORZA_BEST_STORAGE_KEY,
  SMORZA_BYPASS_SUBTITLES,
  SMORZA_COLLECTIBLES,
  SMORZA_GAMEOVER_QUOTES,
  SMORZA_OBSTACLE_BLUEPRINTS,
} from '../data/smorzaData';
import type {
  CollectibleKind,
  ObstacleBlueprint,
  SmorzaQuoteItem,
} from '../data/smorzaData';
import { pickWithoutRecentRepeat } from '../utils/antiRepeat';
import {
  isGlobalAudioMuted,
  subscribeGlobalAudioMuted,
} from '../utils/audioSettings';

export interface SmorzaUseiViewProps {
  onBack: () => void;
}

type GamePhase = 'ready' | 'playing' | 'gameover';

interface ObstacleEntity {
  id: number;
  blueprint: ObstacleBlueprint;
  x: number;
  y: number;
  w: number;
  h: number;
  phase: number;
  smashed: boolean;
}

interface CollectibleEntity {
  id: number;
  kind: CollectibleKind;
  x: number;
  baseY: number;
  radius: number;
  phase: number;
  collected: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
  shape: 'circle' | 'feather' | 'shard' | 'ring';
  rotation: number;
  vRot: number;
}

interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

interface BokehLight {
  x: number;
  y: number;
  r: number;
  speed: number;
  alpha: number;
  hue: 'gold' | 'cyan';
}

interface HudSnapshot {
  score: number;
  best: number;
  distance: number;
  speedMult: number;
  bypassRemaining: number;
  collectiblesCount: number;
  smashedCount: number;
  isNewBest: boolean;
}

/* ============================================================================
   Game Constants (2:1 Logical World Space)
   ============================================================================ */

const WORLD_W = 920;
const WORLD_H = 460;
const GROUND_Y = 368;
const BIRD_X = 164;

const BIRD_STAND_W = 54;
const BIRD_STAND_H = 60;
const BIRD_DUCK_W = 64;
const BIRD_DUCK_H = 34;

const GRAVITY = 2350;
const JUMP_VELOCITY = -760;
const DOUBLE_JUMP_VELOCITY = -680;
const FAST_FALL_VELOCITY = 860;
const COYOTE_TIME_SEC = 0.09;
const JUMP_BUFFER_SEC = 0.1;

const BASE_SPEED = 335;
const MAX_SPEED = 665;
const FLYING_CLEARANCE_PX = 46;

/* ============================================================================
   Local Storage Best Score Helpers (Exact Key: andrea-dsp-smorza-best)
   ============================================================================ */

function loadBestScore(): number {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 0;
    const raw = window.localStorage.getItem(SMORZA_BEST_STORAGE_KEY);
    if (!raw) return 0;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function saveBestScore(score: number): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(SMORZA_BEST_STORAGE_KEY, String(Math.floor(score)));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

/* ============================================================================
   100% Local Web Audio API SFX Engine
   ============================================================================ */

class SmorzaRunnerSfx {
  private ctx: AudioContext | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  public playJump(muted: boolean): void {
    if (muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(260, t);
    osc.frequency.exponentialRampToValueAtTime(560, t + 0.095);

    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.085, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.14);
  }

  public playDoubleJump(muted: boolean): void {
    if (muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const freqs = [440, 680];
    freqs.forEach((f, idx) => {
      const start = t + idx * 0.042;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, start);
      osc.frequency.exponentialRampToValueAtTime(f * 1.38, start + 0.08);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.075, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.12);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.13);
    });
  }

  public playDuck(muted: boolean): void {
    if (muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, t);
    osc.frequency.exponentialRampToValueAtTime(110, t + 0.07);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(600, t);

    gain.gain.setValueAtTime(0.04, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.09);
  }

  public playCollect(muted: boolean, isGold: boolean): void {
    if (muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const notes = isGold ? [659.25, 880, 1174.66] : [587.33, 880];
    notes.forEach((freq, idx) => {
      const start = t + idx * 0.048;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isGold ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.072, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.19);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.21);
    });
  }

  public playCeoBypassChord(muted: boolean): void {
    if (muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    // Radiant champagne-gold Cmaj9 arpeggio
    const notes = [523.25, 659.25, 783.99, 987.77, 1174.66];
    notes.forEach((freq, idx) => {
      const start = t + idx * 0.045;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.068, start + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.62);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.66);
    });
  }

  public playSmash(muted: boolean): void {
    if (muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220, t);
    osc.frequency.exponentialRampToValueAtTime(75, t + 0.11);

    gain.gain.setValueAtTime(0.07, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.14);

    // Golden sparkle overtone
    const chime = ctx.createOscillator();
    const chimeGain = ctx.createGain();
    chime.type = 'sine';
    chime.frequency.setValueAtTime(1046.5, t + 0.01);
    chime.frequency.exponentialRampToValueAtTime(1318.5, t + 0.14);
    chimeGain.gain.setValueAtTime(0.048, t + 0.01);
    chimeGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);
    chime.connect(chimeGain);
    chimeGain.connect(ctx.destination);
    chime.start(t + 0.01);
    chime.stop(t + 0.18);
  }

  public playCollisionThud(muted: boolean): void {
    if (muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    // Low impact thud
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(145, t);
    sub.frequency.exponentialRampToValueAtTime(42, t + 0.24);
    subGain.gain.setValueAtTime(0.14, t);
    subGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    sub.connect(subGain);
    subGain.connect(ctx.destination);
    sub.start(t);
    sub.stop(t + 0.3);

    // Gentle descending "reality check" tone
    const tone = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const toneGain = ctx.createGain();
    tone.type = 'sawtooth';
    tone.frequency.setValueAtTime(300, t + 0.02);
    tone.frequency.exponentialRampToValueAtTime(125, t + 0.28);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(900, t + 0.02);
    filter.frequency.exponentialRampToValueAtTime(220, t + 0.28);
    toneGain.gain.setValueAtTime(0.055, t + 0.02);
    toneGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);

    tone.connect(filter);
    filter.connect(toneGain);
    toneGain.connect(ctx.destination);
    tone.start(t + 0.02);
    tone.stop(t + 0.32);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
  }
}

/* ============================================================================
   Canvas Drawing Helpers
   ============================================================================ */

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawPillLabel(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  text: string,
  bg: string,
  border: string,
  fg: string,
  fontSize = 11,
): void {
  ctx.save();
  ctx.font = `800 ${fontSize}px 'JetBrains Mono', monospace`;
  const metrics = ctx.measureText(text);
  const padX = 8;
  const pillW = Math.ceil(metrics.width + padX * 2);
  const pillH = fontSize + 9;
  const rx = cx - pillW / 2;
  const ry = cy - pillH / 2;

  ctx.fillStyle = bg;
  drawRoundedRect(ctx, rx, ry, pillW, pillH, 6);
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy + 0.5);
  ctx.restore();
}

function drawBackground(
  ctx: CanvasRenderingContext2D,
  time: number,
  scrollDist: number,
  bypassBlend: number,
  reducedMotion: boolean,
  bokeh: BokehLight[],
): void {
  // Deep studio console sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
  if (bypassBlend > 0.05) {
    sky.addColorStop(0, '#090F1E');
    sky.addColorStop(0.55, '#131C2E');
    sky.addColorStop(1, '#231D15');
  } else {
    sky.addColorStop(0, '#060B15');
    sky.addColorStop(0.58, '#0C1628');
    sky.addColorStop(1, '#122036');
  }
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, WORLD_W, GROUND_Y);

  // Warm ambient studio top glow
  const ambGlow = ctx.createRadialGradient(
    WORLD_W * 0.5,
    GROUND_Y * 0.72,
    24,
    WORLD_W * 0.5,
    GROUND_Y * 0.72,
    WORLD_W * 0.62,
  );
  if (bypassBlend > 0.05) {
    ambGlow.addColorStop(0, `rgba(246, 226, 156, ${0.14 + bypassBlend * 0.14})`);
    ambGlow.addColorStop(0.6, 'rgba(212, 175, 55, 0.06)');
    ambGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  } else {
    ambGlow.addColorStop(0, 'rgba(212, 175, 55, 0.09)');
    ambGlow.addColorStop(0.55, 'rgba(0, 230, 255, 0.04)');
    ambGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  }
  ctx.fillStyle = ambGlow;
  ctx.fillRect(0, 0, WORLD_W, GROUND_Y);

  // Far parallax bokeh studio lights
  for (let i = 0; i < bokeh.length; i += 1) {
    const b = bokeh[i];
    const motion = reducedMotion ? 0.25 : 1;
    const bx =
      (((b.x - scrollDist * b.speed * motion) % (WORLD_W + 120)) +
        (WORLD_W + 120)) %
        (WORLD_W + 120) -
      60;
    const grad = ctx.createRadialGradient(bx, b.y, 0, bx, b.y, b.r);
    const isGold = b.hue === 'gold' || bypassBlend > 0.3;
    const col = isGold ? '245, 196, 81' : '0, 230, 255';
    grad.addColorStop(0, `rgba(${col}, ${b.alpha})`);
    grad.addColorStop(1, `rgba(${col}, 0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(bx, b.y, b.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Distant parallax studio rack grid lines
  ctx.save();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.045)';
  ctx.lineWidth = 1;
  const gridOffset = (scrollDist * 0.16) % 92;
  for (let gx = -gridOffset; gx < WORLD_W; gx += 92) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, GROUND_Y);
    ctx.stroke();
  }
  ctx.restore();

  // Distant audio spectrum analyzer bars (mid-far parallax)
  const barCount = 34;
  const barSpacing = WORLD_W / barCount;
  const specOffset = (scrollDist * 0.24) % barSpacing;
  const animT = reducedMotion ? time * 0.35 : time;

  for (let i = -1; i <= barCount + 1; i += 1) {
    const idx = i + Math.floor((scrollDist * 0.24) / barSpacing);
    const bx = i * barSpacing - specOffset + 3;
    const bw = barSpacing - 7;
    const wave1 = Math.sin(idx * 0.45 + animT * 2.1);
    const wave2 = Math.cos(idx * 0.9 - animT * 1.45);
    const wave3 = Math.sin(idx * 0.22 + animT * 0.7);
    const norm = Math.max(0.12, (wave1 * 0.42 + wave2 * 0.33 + wave3 * 0.25 + 1) * 0.46);
    const bh = 28 + norm * (108 + bypassBlend * 26);
    const by = GROUND_Y - bh;

    const barGrad = ctx.createLinearGradient(0, by, 0, GROUND_Y);
    if (bypassBlend > 0.2) {
      barGrad.addColorStop(0, 'rgba(246, 226, 156, 0.32)');
      barGrad.addColorStop(0.55, 'rgba(212, 175, 55, 0.15)');
      barGrad.addColorStop(1, 'rgba(212, 175, 55, 0.02)');
    } else {
      const isCyanBar = Math.abs(idx) % 4 === 0;
      barGrad.addColorStop(
        0,
        isCyanBar ? 'rgba(0, 230, 255, 0.22)' : 'rgba(212, 175, 55, 0.2)',
      );
      barGrad.addColorStop(
        0.6,
        isCyanBar ? 'rgba(0, 230, 255, 0.08)' : 'rgba(212, 175, 55, 0.08)',
      );
      barGrad.addColorStop(1, 'rgba(15, 23, 42, 0.02)');
    }
    ctx.fillStyle = barGrad;
    drawRoundedRect(ctx, bx, by, bw, bh, 3);
    ctx.fill();

    // Subtle peak LED cap
    ctx.fillStyle =
      bypassBlend > 0.2
        ? 'rgba(246, 226, 156, 0.65)'
        : Math.abs(idx) % 4 === 0
          ? 'rgba(0, 230, 255, 0.48)'
          : 'rgba(245, 196, 81, 0.48)';
    ctx.fillRect(bx, by - 4, bw, 2.2);
  }

  // Glowing golden audio waveform horizon (matching card_smorza_usei.jpg!)
  const horizonY = GROUND_Y - 94;
  ctx.save();
  ctx.beginPath();
  for (let x = 0; x <= WORLD_W; x += 6) {
    const nx = x * 0.014 + scrollDist * 0.008;
    const env =
      0.55 +
      0.45 * Math.sin(x * 0.009 - animT * 1.1) * Math.cos(x * 0.004 + animT * 0.5);
    const amp = (18 + bypassBlend * 12) * env;
    const wy =
      horizonY +
      Math.sin(nx * 2.2 - animT * 3.1) * amp +
      Math.sin(nx * 4.8 + animT * 2.2) * (amp * 0.38);
    if (x === 0) ctx.moveTo(x, wy);
    else ctx.lineTo(x, wy);
  }
  ctx.strokeStyle =
    bypassBlend > 0.1
      ? 'rgba(255, 234, 158, 0.65)'
      : 'rgba(245, 184, 52, 0.42)';
  ctx.lineWidth = bypassBlend > 0.1 ? 3 : 2.2;
  ctx.shadowColor = 'rgba(245, 180, 48, 0.85)';
  ctx.shadowBlur = bypassBlend > 0.1 ? 18 : 12;
  ctx.stroke();
  ctx.restore();

  // Brushed dark metal 2.5D ground track
  const trackGrad = ctx.createLinearGradient(0, GROUND_Y, 0, WORLD_H);
  trackGrad.addColorStop(0, '#1B283C');
  trackGrad.addColorStop(0.12, '#121C2D');
  trackGrad.addColorStop(0.55, '#0C1422');
  trackGrad.addColorStop(1, '#070C15');
  ctx.fillStyle = trackGrad;
  ctx.fillRect(0, GROUND_Y, WORLD_W, WORLD_H - GROUND_Y);

  // Subtle horizontal brushed-metal grooves
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.04)';
  ctx.lineWidth = 1;
  for (let gy = GROUND_Y + 14; gy < WORLD_H; gy += 16) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(WORLD_W, gy);
    ctx.stroke();
  }

  // Animated 2.5D perspective tick marks & studio dB markers
  const tickStep = 72;
  const tickOffset = scrollDist % tickStep;
  const baseIdx = Math.floor(scrollDist / tickStep);
  const centerPerspectiveX = WORLD_W * 0.38;

  for (let i = -2; i <= Math.ceil(WORLD_W / tickStep) + 2; i += 1) {
    const tx = i * tickStep - tickOffset;
    const isMajor = (baseIdx + i) % 4 === 0;
    const slant = (tx - centerPerspectiveX) * 0.16;

    ctx.beginPath();
    ctx.moveTo(tx, GROUND_Y + 2);
    ctx.lineTo(tx + slant, isMajor ? WORLD_H : GROUND_Y + 26);
    ctx.strokeStyle = isMajor
      ? bypassBlend > 0.15
        ? 'rgba(246, 226, 156, 0.22)'
        : 'rgba(0, 230, 255, 0.16)'
      : 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = isMajor ? 1.6 : 1;
    ctx.stroke();

    if (isMajor) {
      ctx.save();
      ctx.font = "600 9px 'JetBrains Mono', monospace";
      ctx.fillStyle =
        bypassBlend > 0.15
          ? 'rgba(246, 226, 156, 0.36)'
          : 'rgba(148, 163, 184, 0.28)';
      ctx.fillText('0dB', tx + 8, GROUND_Y + 20);
      ctx.restore();
    }
  }

  // Glowing top track rail (cyan normally, champagne-gold during CEO Bypass)
  ctx.save();
  const railColor = bypassBlend > 0.15 ? '#F6E29C' : '#00E6FF';
  ctx.strokeStyle = railColor;
  ctx.lineWidth = 2.4;
  ctx.shadowColor = railColor;
  ctx.shadowBlur = bypassBlend > 0.15 ? 16 : 11;
  ctx.beginPath();
  ctx.moveTo(0, GROUND_Y);
  ctx.lineTo(WORLD_W, GROUND_Y);
  ctx.stroke();
  ctx.restore();
}

function drawBirdHero(
  ctx: CanvasRenderingContext2D,
  x: number,
  feetY: number,
  vy: number,
  onGround: boolean,
  duckBlend: number,
  runPhase: number,
  wingFlap: number,
  bypassActive: boolean,
  isGameOver: boolean,
  time: number,
): void {
  const heightAboveGround = Math.max(0, GROUND_Y - feetY);
  const shadowScale = Math.max(0.32, 1 - heightAboveGround / 260);

  // Soft 2.5D ground contact shadow
  ctx.save();
  ctx.fillStyle = bypassActive
    ? `rgba(246, 226, 156, ${0.24 * shadowScale})`
    : `rgba(2, 6, 14, ${0.52 * shadowScale})`;
  ctx.beginPath();
  ctx.ellipse(x, GROUND_Y + 6, 27 * shadowScale, 6.5 * shadowScale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Body geometry interpolated smoothly for ducking
  const bodyRx = 25 + duckBlend * 6;
  const bodyRy = 24 - duckBlend * 8.5;
  const bounce = onGround && !isGameOver ? Math.abs(Math.sin(runPhase)) * 3.2 : 0;
  const centerY = feetY - (bodyRy + 9 - duckBlend * 4) - bounce;

  // Pitch tilt based on vertical velocity or ducking
  let tilt = 0;
  if (isGameOver) {
    tilt = -0.28;
  } else if (!onGround) {
    tilt = Math.max(-0.32, Math.min(0.36, vy * 0.00042));
  } else {
    tilt = duckBlend * 0.18 + Math.sin(runPhase * 2) * 0.03;
  }

  ctx.save();
  ctx.translate(x, centerY);

  // Radiant champagne-gold CEO Bypass aura
  if (bypassActive) {
    const pulse = 1 + Math.sin(time * 12) * 0.08;
    const aura = ctx.createRadialGradient(0, 0, 14, 0, 0, 56 * pulse);
    aura.addColorStop(0, 'rgba(255, 240, 175, 0.45)');
    aura.addColorStop(0.55, 'rgba(212, 175, 55, 0.22)');
    aura.addColorStop(1, 'rgba(212, 175, 55, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, 56 * pulse, 0, Math.PI * 2);
    ctx.fill();

    // Orbiting golden ring
    ctx.strokeStyle = 'rgba(246, 226, 156, 0.55)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(0, 2, 39 * pulse, 28 * pulse, -0.15, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.rotate(tilt);

  // 1. Orange legs & claws (animated running stride or tucked in air)
  const legSpread = onGround && !isGameOver ? Math.sin(runPhase) * 10 : 0;
  const legDrop = bodyRy + 9 - duckBlend * 4;
  const drawFoot = (lx: number, ly: number, strideAngle: number) => {
    ctx.save();
    ctx.translate(lx, ly - 8);
    ctx.rotate(strideAngle);
    ctx.strokeStyle = '#EA7A1E';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 9);
    ctx.stroke();
    // Three-toe claw
    ctx.beginPath();
    ctx.moveTo(-4, 9);
    ctx.lineTo(6.5, 9);
    ctx.moveTo(2, 9);
    ctx.lineTo(7, 11.5);
    ctx.stroke();
    ctx.restore();
  };

  if (onGround) {
    drawFoot(-6 + legSpread * 0.45, legDrop, -legSpread * 0.05);
    drawFoot(7 - legSpread * 0.45, legDrop, legSpread * 0.05);
  } else {
    // Tucked feet in flight
    drawFoot(-6, legDrop - 4, 0.45);
    drawFoot(5, legDrop - 5, 0.55);
  }

  // 2. Fanned golden tail feathers sticking out behind
  const tailWag = Math.sin(runPhase * 1.5 + time * 4) * 0.08 + (onGround ? 0 : 0.14);
  ctx.save();
  ctx.translate(-bodyRx + 3, 5);
  ctx.rotate(tailWag);
  const tailFeathers = [
    { angle: -0.35, len: 22, w: 6.5, col: '#D98A12' },
    { angle: -0.12, len: 26, w: 7, col: '#F5B324' },
    { angle: 0.14, len: 21, w: 6, col: '#FFD563' },
  ];
  tailFeathers.forEach((tf) => {
    ctx.save();
    ctx.rotate(tf.angle);
    ctx.fillStyle = tf.col;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-tf.len * 0.55, -tf.w * 0.7, -tf.len, 0);
    ctx.quadraticCurveTo(-tf.len * 0.55, tf.w * 0.7, 0, 2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  });
  ctx.restore();

  // 3. Plump fluffy golden-yellow body with rich 2.5D shading
  const bodyGrad = ctx.createRadialGradient(
    5,
    -bodyRy * 0.45,
    4,
    0,
    2,
    bodyRx * 1.25,
  );
  bodyGrad.addColorStop(0, bypassActive ? '#FFF9C8' : '#FFE885');
  bodyGrad.addColorStop(0.5, bypassActive ? '#FCD34D' : '#F4B425');
  bodyGrad.addColorStop(0.88, '#D48110');
  bodyGrad.addColorStop(1, '#9E5606');

  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.ellipse(0, 0, bodyRx, bodyRy, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle fluffy chest highlight
  ctx.fillStyle = 'rgba(255, 245, 190, 0.32)';
  ctx.beginPath();
  ctx.ellipse(6, 6, bodyRx * 0.56, bodyRy * 0.48, -0.18, 0, Math.PI * 2);
  ctx.fill();

  // 4. Spiky golden crest feathers on top of head (like card_smorza_usei.jpg)
  ctx.save();
  ctx.translate(2, -bodyRy + 2);
  ctx.rotate(-duckBlend * 0.35);
  ctx.fillStyle = '#FFD966';
  ctx.beginPath();
  ctx.moveTo(-6, 3);
  ctx.lineTo(-2, -11);
  ctx.lineTo(3, 1);
  ctx.lineTo(9, -13);
  ctx.lineTo(10, 1);
  ctx.lineTo(16, -6);
  ctx.lineTo(12, 4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 5. Animated fluffy wing
  const flapAngle =
    !onGround
      ? -0.65 + Math.sin(wingFlap * 14) * 0.75
      : duckBlend > 0.2
        ? -0.25
        : Math.sin(runPhase) * 0.14;
  ctx.save();
  ctx.translate(-4, 4);
  ctx.rotate(flapAngle);
  const wingGrad = ctx.createLinearGradient(-14, -8, 12, 12);
  wingGrad.addColorStop(0, '#FFD45E');
  wingGrad.addColorStop(0.6, '#E89B16');
  wingGrad.addColorStop(1, '#B46709');
  ctx.fillStyle = wingGrad;
  ctx.beginPath();
  ctx.ellipse(-2, 4, 15, 9.5, -0.2, 0, Math.PI * 2);
  ctx.fill();
  // Wing feather strokes
  ctx.strokeStyle = 'rgba(130, 68, 4, 0.48)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-10, 5);
  ctx.lineTo(-2, 9);
  ctx.moveTo(-4, 3);
  ctx.lineTo(4, 8);
  ctx.stroke();
  ctx.restore();

  // 6. Big Champagne-Gold Studio Headphones (matching artwork!)
  // Dark padded headband arching over head
  ctx.save();
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 5.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, -3, bodyRx - 1, Math.PI * 1.06, Math.PI * 1.92);
  ctx.stroke();

  // Subtle gold metallic highlight on headband
  ctx.strokeStyle = '#F6E29C';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(0, -3.5, bodyRx + 0.5, Math.PI * 1.18, Math.PI * 1.78);
  ctx.stroke();

  // Near-side headphone earcup (champagne-gold rim + dark studio cup + LED)
  const cupX = -8;
  const cupY = -3;
  // Gold yoke connector
  ctx.fillStyle = '#D4AF37';
  drawRoundedRect(ctx, cupX - 3, cupY - 14, 6, 8, 2);
  ctx.fill();
  // Outer cushion
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.ellipse(cupX, cupY, 10, 12.5, -0.1, 0, Math.PI * 2);
  ctx.fill();
  // Metallic champagne-gold shell
  const cupGrad = ctx.createLinearGradient(cupX - 8, cupY - 10, cupX + 8, cupY + 10);
  cupGrad.addColorStop(0, '#FFF1B8');
  cupGrad.addColorStop(0.45, '#D4AF37');
  cupGrad.addColorStop(1, '#7D5B12');
  ctx.fillStyle = cupGrad;
  ctx.beginPath();
  ctx.ellipse(cupX - 1.5, cupY, 7.8, 10.2, -0.1, 0, Math.PI * 2);
  ctx.fill();
  // Glossy dark center cap
  ctx.fillStyle = '#0B1220';
  ctx.beginPath();
  ctx.ellipse(cupX - 2.5, cupY, 5, 6.8, -0.1, 0, Math.PI * 2);
  ctx.fill();
  // Tiny status LED (gold in CEO bypass, cyan normally)
  ctx.fillStyle = bypassActive ? '#FDE68A' : '#00E6FF';
  ctx.beginPath();
  ctx.arc(cupX - 2.5, cupY + 2, 1.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 7. Expressive Face (Eyes, Eyebrows & Orange Beak)
  const eyeX = 12;
  const eyeY = -5 + duckBlend * 1.5;

  // White sclera
  ctx.fillStyle = '#F8FAFC';
  ctx.beginPath();
  ctx.ellipse(eyeX, eyeY, 6.8, 6.2, 0, 0, Math.PI * 2);
  ctx.fill();

  // Pupil
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.arc(eyeX + 2, eyeY + (isGameOver ? 0 : 0.6), isGameOver ? 2.1 : 3.2, 0, Math.PI * 2);
  ctx.fill();
  // Specular glint
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(eyeX + 3.1, eyeY - 1.1, 1.2, 0, Math.PI * 2);
  ctx.fill();

  if (bypassActive) {
    // Happy lifted golden eyebrow!
    ctx.strokeStyle = '#9A5B06';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(eyeX - 6, eyeY - 7.5);
    ctx.quadraticCurveTo(eyeX + 1, eyeY - 11.5, eyeX + 7.5, eyeY - 7.5);
    ctx.stroke();
  } else if (isGameOver) {
    // Surprised raised brows
    ctx.strokeStyle = '#9A5B06';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(eyeX - 6, eyeY - 9);
    ctx.lineTo(eyeX + 6, eyeY - 8);
    ctx.stroke();
  } else {
    // Classic sceptical half-lidded grumpy eyelid + furrowed golden eyebrow!
    ctx.fillStyle = '#F4B425';
    ctx.beginPath();
    ctx.moveTo(eyeX - 8, eyeY - 7);
    ctx.lineTo(eyeX + 8.5, eyeY - 3.5);
    ctx.lineTo(eyeX + 8.5, eyeY - 9);
    ctx.lineTo(eyeX - 8, eyeY - 9);
    ctx.closePath();
    ctx.fill();

    // Furrowed grumpy brow line
    ctx.strokeStyle = '#7C3E04';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(eyeX - 7.5, eyeY - 6.8);
    ctx.lineTo(eyeX + 8, eyeY - 2.6);
    ctx.stroke();
  }

  // Orange Beak
  const beakX = bodyRx - 2;
  const beakY = 1 + duckBlend * 1.5;
  const beakGrad = ctx.createLinearGradient(beakX - 4, beakY - 5, beakX + 12, beakY + 6);
  beakGrad.addColorStop(0, '#FB923C');
  beakGrad.addColorStop(1, '#C2410C');
  ctx.fillStyle = beakGrad;

  ctx.beginPath();
  if (bypassActive) {
    // Cheerful smiling open beak!
    ctx.moveTo(beakX - 3, beakY - 4);
    ctx.lineTo(beakX + 12, beakY - 1);
    ctx.lineTo(beakX - 1, beakY + 5);
    ctx.closePath();
    ctx.fill();

    // Smile crease
    ctx.strokeStyle = '#7C2D12';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(beakX - 2, beakY + 0.5);
    ctx.quadraticCurveTo(beakX + 4, beakY + 3.2, beakX + 9.5, beakY - 0.5);
    ctx.stroke();
  } else {
    // Classic sceptical/unimpressed downturned beak
    ctx.moveTo(beakX - 3, beakY - 4.5);
    ctx.lineTo(beakX + 11, beakY + 1);
    ctx.lineTo(beakX - 2, beakY + 4.5);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#7C2D12';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(beakX - 2, beakY + 2);
    ctx.quadraticCurveTo(beakX + 4, beakY - 0.2, beakX + 9.5, beakY + 1.4);
    ctx.stroke();
  }

  ctx.restore();
}

function drawObstacle(
  ctx: CanvasRenderingContext2D,
  obs: ObstacleEntity,
  time: number,
  bypassActive: boolean,
): void {
  const { x, y, w, h, blueprint } = obs;
  const cx = x + w / 2;

  ctx.save();
  if (bypassActive) {
    // Subtle golden vulnerability shimmer during CEO Bypass
    ctx.shadowColor = 'rgba(246, 226, 156, 0.35)';
    ctx.shadowBlur = 10;
  }

  // Ground contact shadow for ground obstacles
  if (blueprint.lane === 'ground') {
    ctx.fillStyle = 'rgba(2, 6, 14, 0.48)';
    ctx.beginPath();
    ctx.ellipse(cx, GROUND_Y + 5, w * 0.52, 6, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  switch (blueprint.kind) {
    case 'five_min': {
      // Amber road-sign barrier
      ctx.fillStyle = '#334155';
      ctx.fillRect(x + 12, y + h - 18, 6, 18);
      ctx.fillRect(x + w - 18, y + h - 18, 6, 18);

      const boardH = h - 14;
      const grad = ctx.createLinearGradient(x, y, x, y + boardH);
      grad.addColorStop(0, '#F59E0B');
      grad.addColorStop(1, '#B45309');
      ctx.fillStyle = grad;
      drawRoundedRect(ctx, x, y, w, boardH, 8);
      ctx.fill();
      ctx.strokeStyle = '#FDE68A';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Warning stripe top bar
      ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
      drawRoundedRect(ctx, x + 4, y + 4, w - 8, 12, 4);
      ctx.fill();
      ctx.fillStyle = '#FDE68A';
      ctx.font = "800 8px 'JetBrains Mono', monospace";
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('⏱ EASY?', cx, y + 10.5);

      ctx.fillStyle = '#0F172A';
      ctx.font = "900 11px 'JetBrains Mono', monospace";
      ctx.fillText('5 MINUTI!', cx, y + 32);
      break;
    }

    case 'deadline_ieri': {
      // Red hazard pylon with flashing beacon
      const blink = Math.sin(time * 12 + obs.phase) > 0;

      // Base plate
      ctx.fillStyle = '#1E293B';
      drawRoundedRect(ctx, x + 2, y + h - 10, w - 4, 10, 3);
      ctx.fill();

      // Trapezoid cone body
      const coneGrad = ctx.createLinearGradient(x, y + 12, x + w, y + h - 10);
      coneGrad.addColorStop(0, '#EF4444');
      coneGrad.addColorStop(1, '#991B1B');
      ctx.fillStyle = coneGrad;
      ctx.beginPath();
      ctx.moveTo(cx - 11, y + 12);
      ctx.lineTo(cx + 11, y + 12);
      ctx.lineTo(x + w - 7, y + h - 10);
      ctx.lineTo(x + 7, y + h - 10);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#FCA5A5';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Reflective white stripe
      ctx.fillStyle = 'rgba(248, 250, 252, 0.88)';
      ctx.beginPath();
      ctx.moveTo(cx - 14, y + 28);
      ctx.lineTo(cx + 14, y + 28);
      ctx.lineTo(cx + 17, y + 40);
      ctx.lineTo(cx - 17, y + 40);
      ctx.closePath();
      ctx.fill();

      // Top beacon light
      ctx.fillStyle = blink ? '#FEF08A' : '#DC2626';
      ctx.shadowColor = '#EF4444';
      ctx.shadowBlur = blink ? 16 : 6;
      ctx.beginPath();
      ctx.arc(cx, y + 8, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;

      drawPillLabel(
        ctx,
        cx,
        y - 12,
        'DEADLINE IERI',
        'rgba(127, 29, 29, 0.92)',
        'rgba(252, 165, 165, 0.7)',
        '#FEE2E2',
        9.5,
      );
      break;
    }

    case 'zero_req': {
      // Metallic industrial crate
      const crateGrad = ctx.createLinearGradient(x, y, x, y + h);
      crateGrad.addColorStop(0, '#475569');
      crateGrad.addColorStop(0.5, '#334155');
      crateGrad.addColorStop(1, '#1E293B');
      ctx.fillStyle = crateGrad;
      drawRoundedRect(ctx, x, y, w, h, 7);
      ctx.fill();
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Recessed inner frame + cross brace
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.65)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 6, y + 6, w - 12, h - 12);

      // Corner bolts
      ctx.fillStyle = '#CBD5E1';
      [
        [x + 10, y + 10],
        [x + w - 10, y + 10],
        [x + 10, y + h - 10],
        [x + w - 10, y + h - 10],
      ].forEach(([bx, by]) => {
        ctx.beginPath();
        ctx.arc(bx, by, 2.2, 0, Math.PI * 2);
        ctx.fill();
      });

      ctx.fillStyle = '#F8FAFC';
      ctx.font = "800 9.5px 'JetBrains Mono', monospace";
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('ZERO', cx, y + h * 0.4);
      ctx.fillStyle = '#93C5FD';
      ctx.fillText('REQUISITI', cx, y + h * 0.66);
      break;
    }

    case 'big_bang': {
      // Tall imposing monolith barrier
      const monoGrad = ctx.createLinearGradient(x, y, x + w, y + h);
      monoGrad.addColorStop(0, '#292524');
      monoGrad.addColorStop(0.5, '#1C1917');
      monoGrad.addColorStop(1, '#0C0A09');
      ctx.fillStyle = monoGrad;
      drawRoundedRect(ctx, x, y, w, h, 8);
      ctx.fill();
      ctx.strokeStyle = '#F97316';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Glowing server heat-bars
      for (let i = 0; i < 3; i += 1) {
        const barY = y + 12 + i * 11;
        ctx.fillStyle = i === 0 ? '#EF4444' : '#F97316';
        drawRoundedRect(ctx, x + 10, barY, w - 20, 5, 2);
        ctx.fill();
      }

      ctx.fillStyle = '#FED7AA';
      ctx.font = "900 9.5px 'JetBrains Mono', monospace";
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('BIG BANG', cx, y + h - 32);
      ctx.fillStyle = '#FB923C';
      ctx.fillText('REWRITE', cx, y + h - 17);
      break;
    }

    case 'hype_ai': {
      // Hovering glowing cyan/magenta AI drone
      const hoverY = y + Math.sin(time * 7 + obs.phase) * 3.5;
      const rotorW = 14 + Math.sin(time * 42) * 5;

      // Subtle scanner cone downward
      const scanGrad = ctx.createLinearGradient(cx, hoverY + h, cx, GROUND_Y);
      scanGrad.addColorStop(0, 'rgba(0, 230, 255, 0.18)');
      scanGrad.addColorStop(1, 'rgba(0, 230, 255, 0)');
      ctx.fillStyle = scanGrad;
      ctx.beginPath();
      ctx.moveTo(cx - 10, hoverY + h - 4);
      ctx.lineTo(cx + 10, hoverY + h - 4);
      ctx.lineTo(cx + 28, GROUND_Y);
      ctx.lineTo(cx - 28, GROUND_Y);
      ctx.closePath();
      ctx.fill();

      // Spinning top rotors
      ctx.strokeStyle = '#67E8F9';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x + 10 - rotorW, hoverY + 4);
      ctx.lineTo(x + 10 + rotorW, hoverY + 4);
      ctx.moveTo(x + w - 10 - rotorW, hoverY + 4);
      ctx.lineTo(x + w - 10 + rotorW, hoverY + 4);
      ctx.stroke();

      // Drone chassis
      const droneGrad = ctx.createLinearGradient(x, hoverY + 8, x, hoverY + h);
      droneGrad.addColorStop(0, '#1E293B');
      droneGrad.addColorStop(1, '#0F172A');
      ctx.fillStyle = droneGrad;
      drawRoundedRect(ctx, x + 4, hoverY + 10, w - 8, h - 12, 12);
      ctx.fill();
      ctx.strokeStyle = '#00E6FF';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Glowing eye strip + label
      ctx.fillStyle = '#00E6FF';
      ctx.font = "900 10.5px 'JetBrains Mono', monospace";
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('HYPE AI', cx, hoverY + h * 0.58);
      break;
    }

    case 'cambiamo_tutto': {
      // Floating purple/amber storm-hype cloud
      const bobY = y + Math.sin(time * 5.2 + obs.phase) * 4;
      const cloudGrad = ctx.createLinearGradient(x, bobY, x, bobY + h);
      cloudGrad.addColorStop(0, '#581C87');
      cloudGrad.addColorStop(0.65, '#3B0764');
      cloudGrad.addColorStop(1, '#1E1B4B');

      ctx.fillStyle = cloudGrad;
      ctx.strokeStyle = '#D8B4FE';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(x + 24, bobY + 28, 18, Math.PI * 0.5, Math.PI * 1.45);
      ctx.arc(x + 48, bobY + 16, 20, Math.PI * 1.05, Math.PI * 1.9);
      ctx.arc(x + 76, bobY + 18, 19, Math.PI * 1.1, Math.PI * 1.95);
      ctx.arc(x + w - 22, bobY + 28, 16, Math.PI * 1.5, Math.PI * 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Tiny animated lightning spark underneath
      if (Math.sin(time * 16 + obs.phase) > 0.45) {
        ctx.strokeStyle = '#FDE047';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx, bobY + h - 4);
        ctx.lineTo(cx - 5, bobY + h + 6);
        ctx.lineTo(cx + 2, bobY + h + 6);
        ctx.lineTo(cx - 3, bobY + h + 15);
        ctx.stroke();
      }

      ctx.fillStyle = '#FAF5FF';
      ctx.font = "900 9.5px 'JetBrains Mono', monospace";
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('CAMBIAMO TUTTO', cx, bobY + 29);
      break;
    }
  }

  ctx.restore();
}

function drawCollectible(
  ctx: CanvasRenderingContext2D,
  item: CollectibleEntity,
  time: number,
): void {
  const bob = Math.sin(time * 5.2 + item.phase) * 5;
  const x = item.x;
  const y = item.baseY + bob;
  const r = item.radius;

  ctx.save();
  ctx.translate(x, y);

  if (item.kind === 'poc') {
    // Cyan glowing hexagonal PoC token
    ctx.shadowColor = 'rgba(0, 230, 255, 0.72)';
    ctx.shadowBlur = 14;
    const grad = ctx.createRadialGradient(-4, -5, 2, 0, 0, r);
    grad.addColorStop(0, '#CFFAFE');
    grad.addColorStop(0.55, '#06B6D4');
    grad.addColorStop(1, '#0E7490');

    ctx.fillStyle = grad;
    ctx.beginPath();
    for (let i = 0; i < 6; i += 1) {
      const a = (Math.PI / 3) * i - Math.PI / 6;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#A5F3FC';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.fillStyle = '#082F49';
    ctx.font = "900 11px 'JetBrains Mono', monospace";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('PoC', 0, 0.5);
  } else if (item.kind === 'un_passo') {
    // Gleaming gold coin ("UN PASSO")
    ctx.shadowColor = 'rgba(245, 196, 81, 0.75)';
    ctx.shadowBlur = 14;
    const grad = ctx.createRadialGradient(-5, -6, 2, 0, 0, r);
    grad.addColorStop(0, '#FEF9C3');
    grad.addColorStop(0.52, '#F5B82E');
    grad.addColorStop(1, '#A16207');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#FEF08A';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Inner coin rim
    ctx.strokeStyle = 'rgba(120, 53, 15, 0.45)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(0, 0, r - 4, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#451A03';
    ctx.font = "900 7.5px 'JetBrains Mono', monospace";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('UN', 0, -4.5);
    ctx.fillText('PASSO', 0, 5);
  } else {
    // Rare radiant gold star/feather: ANTONIO CEO BYPASS!
    const pulse = 1 + Math.sin(time * 9) * 0.1;
    ctx.shadowColor = 'rgba(246, 226, 156, 0.95)';
    ctx.shadowBlur = 22;

    // Outer halo ring
    ctx.strokeStyle = 'rgba(246, 226, 156, 0.65)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, (r + 5) * pulse, 0, Math.PI * 2);
    ctx.stroke();

    // Rotating 5-point champagne-gold star
    ctx.save();
    ctx.rotate(time * 1.4);
    const starGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, r);
    starGrad.addColorStop(0, '#FFFFFF');
    starGrad.addColorStop(0.45, '#FDE68A');
    starGrad.addColorStop(1, '#D4AF37');
    ctx.fillStyle = starGrad;
    ctx.beginPath();
    for (let i = 0; i < 10; i += 1) {
      const rad = i % 2 === 0 ? r * pulse : r * 0.48 * pulse;
      const a = (Math.PI / 5) * i - Math.PI / 2;
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.shadowBlur = 0;
    drawPillLabel(
      ctx,
      0,
      -r - 14,
      'CEO BYPASS',
      'rgba(120, 53, 15, 0.92)',
      'rgba(246, 226, 156, 0.9)',
      '#FEF3C7',
      9,
    );
  }

  ctx.restore();
}

/* ============================================================================
   Main Component: SmorzaUseiView
   ============================================================================ */

export function SmorzaUseiView({ onBack }: SmorzaUseiViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sfxRef = useRef<SmorzaRunnerSfx | null>(null);

  const [phase, setPhase] = useState<GamePhase>('ready');
  const [localMuted, setLocalMuted] = useState(false);
  const [globalMuted, setGlobalMuted] = useState<boolean>(() => isGlobalAudioMuted());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPseudoFullscreen, setIsPseudoFullscreen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [duckPressedUi, setDuckPressedUi] = useState(false);

  const [gameOverQuote, setGameOverQuote] = useState<SmorzaQuoteItem>(
    () => SMORZA_GAMEOVER_QUOTES[0],
  );
  const [bypassSubtitle, setBypassSubtitle] = useState<string>(
    SMORZA_BYPASS_SUBTITLES[0].text,
  );

  const [hud, setHud] = useState<HudSnapshot>(() => ({
    score: 0,
    best: loadBestScore(),
    distance: 0,
    speedMult: 1,
    bypassRemaining: 0,
    collectiblesCount: 0,
    smashedCount: 0,
    isNewBest: false,
  }));

  const effectiveMuted = localMuted || globalMuted;
  const mutedRef = useRef(effectiveMuted);
  mutedRef.current = effectiveMuted;

  const reducedMotionRef = useRef(false);

  // Mutable 60fps simulation state inside ref (zero React re-renders per frame!)
  const simRef = useRef({
    phase: 'ready' as GamePhase,
    time: 0,
    scrollDist: 0,
    speed: BASE_SPEED,
    score: 0,
    best: loadBestScore(),
    distance: 0,
    collectiblesCount: 0,
    smashedCount: 0,
    isNewBest: false,
    gameOverAtMs: 0,

    // Bird physics
    birdY: GROUND_Y,
    birdVy: 0,
    onGround: true,
    jumpsUsed: 0,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    duckHeld: false,
    duckBlend: 0,
    runPhase: 0,
    wingFlap: 0,

    // CEO Bypass power-up
    bypassTimer: 0,
    bypassBlend: 0,
    bypassCooldown: 13.5,

    // Spawners & entities
    nextEntityId: 1,
    nextObstacleTimer: 1.05,
    lastObstacleKind: '' as string,
    sameObstacleStreak: 0,
    obstacles: [] as ObstacleEntity[],
    collectibles: [] as CollectibleEntity[],
    particles: [] as Particle[],
    floatingTexts: [] as FloatingText[],
    bokeh: Array.from({ length: 14 }, (_, i): BokehLight => ({
      x: (i * 78 + 30) % (WORLD_W + 100),
      y: 44 + ((i * 53) % 190),
      r: 18 + (i % 4) * 14,
      speed: 0.04 + (i % 3) * 0.025,
      alpha: 0.055 + (i % 3) * 0.025,
      hue: i % 3 === 0 ? 'cyan' : 'gold',
    })),

    // Screen shake & HUD throttle
    shakeTime: 0,
    shakeIntensity: 0,
    hudSyncTimer: 0,
  });

  // Subscribe to global mute & prefers-reduced-motion
  useEffect(() => {
    const unsub = subscribeGlobalAudioMuted((m) => setGlobalMuted(m));
    const sfx = new SmorzaRunnerSfx();
    sfxRef.current = sfx;

    if (typeof window !== 'undefined' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      reducedMotionRef.current = mq.matches;
      const onChange = (e: MediaQueryListEvent) => {
        reducedMotionRef.current = e.matches;
      };
      mq.addEventListener('change', onChange);
      return () => {
        unsub();
        mq.removeEventListener('change', onChange);
        sfx.dispose();
        sfxRef.current = null;
      };
    }

    return () => {
      unsub();
      sfx.dispose();
      sfxRef.current = null;
    };
  }, []);

  // Track native fullscreen changes
  useEffect(() => {
    const onFsChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (!active) setIsPseudoFullscreen(false);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const spawnBurst = useCallback(
    (
      x: number,
      y: number,
      count: number,
      colors: string[],
      shape: Particle['shape'] = 'circle',
      speedScale = 1,
    ) => {
      const s = simRef.current;
      const actualCount = reducedMotionRef.current ? Math.ceil(count * 0.4) : count;
      for (let i = 0; i < actualCount; i += 1) {
        const angle = (Math.PI * 2 * i) / actualCount + (Math.random() - 0.5) * 0.6;
        const spd = (70 + Math.random() * 190) * speedScale;
        const maxLife = 0.28 + Math.random() * 0.34;
        s.particles.push({
          x,
          y,
          vx: Math.cos(angle) * spd,
          vy: Math.sin(angle) * spd - 45,
          size: shape === 'feather' ? 5 + Math.random() * 4 : 2.5 + Math.random() * 3.5,
          life: maxLife,
          maxLife,
          color: colors[i % colors.length],
          shape,
          rotation: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 10,
        });
      }
    },
    [],
  );

  const pushFloatingText = useCallback(
    (x: number, y: number, text: string, color: string, scale = 1) => {
      simRef.current.floatingTexts.push({
        x,
        y,
        vy: -56,
        text,
        color,
        life: 0.95,
        maxLife: 0.95,
        scale,
      });
    },
    [],
  );

  const startNewRun = useCallback(() => {
    const s = simRef.current;
    s.phase = 'playing';
    s.speed = BASE_SPEED;
    s.score = 0;
    s.distance = 0;
    s.collectiblesCount = 0;
    s.smashedCount = 0;
    s.isNewBest = false;
    s.birdY = GROUND_Y;
    s.birdVy = 0;
    s.onGround = true;
    s.jumpsUsed = 0;
    s.coyoteTimer = COYOTE_TIME_SEC;
    s.jumpBufferTimer = 0;
    s.duckHeld = false;
    s.duckBlend = 0;
    s.bypassTimer = 0;
    s.bypassBlend = 0;
    s.bypassCooldown = 13 + Math.random() * 4;
    s.nextObstacleTimer = 0.95;
    s.lastObstacleKind = '';
    s.sameObstacleStreak = 0;
    s.obstacles = [];
    s.collectibles = [];
    s.particles = [];
    s.floatingTexts = [];
    s.shakeTime = 0;

    setDuckPressedUi(false);
    setPhase('playing');
    setHud({
      score: 0,
      best: s.best,
      distance: 0,
      speedMult: 1,
      bypassRemaining: 0,
      collectiblesCount: 0,
      smashedCount: 0,
      isNewBest: false,
    });
    sfxRef.current?.playJump(mutedRef.current);
  }, []);

  const executeJump = useCallback(() => {
    const s = simRef.current;
    if (s.phase === 'ready') {
      startNewRun();
      return;
    }
    if (s.phase === 'gameover') {
      if (performance.now() - s.gameOverAtMs > 340) {
        startNewRun();
      }
      return;
    }

    // First jump (on ground or within coyote window)
    if (s.onGround || s.coyoteTimer > 0) {
      s.birdVy = JUMP_VELOCITY;
      s.onGround = false;
      s.coyoteTimer = 0;
      s.jumpBufferTimer = 0;
      s.jumpsUsed = 1;
      s.wingFlap = 0;
      sfxRef.current?.playJump(mutedRef.current);
      spawnBurst(
        BIRD_X - 4,
        GROUND_Y - 4,
        8,
        ['#FDE68A', '#F5B324', '#00E6FF'],
        'feather',
        0.75,
      );
      return;
    }

    // Double jump in mid-air!
    if (s.jumpsUsed < 2) {
      s.birdVy = DOUBLE_JUMP_VELOCITY;
      s.jumpsUsed = 2;
      s.jumpBufferTimer = 0;
      s.wingFlap = 0;
      sfxRef.current?.playDoubleJump(mutedRef.current);
      spawnBurst(
        BIRD_X,
        s.birdY - 14,
        12,
        ['#FEF08A', '#F5B324', '#00E6FF', '#FFFFFF'],
        'feather',
        1.05,
      );
      s.particles.push({
        x: BIRD_X,
        y: s.birdY - 8,
        vx: 0,
        vy: 0,
        size: 14,
        life: 0.28,
        maxLife: 0.28,
        color: s.bypassTimer > 0 ? '#F6E29C' : '#00E6FF',
        shape: 'ring',
        rotation: 0,
        vRot: 0,
      });
      return;
    }

    // Buffer jump right before landing
    s.jumpBufferTimer = JUMP_BUFFER_SEC;
  }, [spawnBurst, startNewRun]);

  const setDuckState = useCallback((active: boolean) => {
    const s = simRef.current;
    if (s.phase !== 'playing') {
      s.duckHeld = false;
      setDuckPressedUi(false);
      return;
    }
    const wasHeld = s.duckHeld;
    s.duckHeld = active;
    setDuckPressedUi(active);

    if (active && !wasHeld) {
      sfxRef.current?.playDuck(mutedRef.current);
      if (!s.onGround && s.birdVy < FAST_FALL_VELOCITY) {
        s.birdVy = FAST_FALL_VELOCITY;
      }
    }
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;

    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {
        setIsPseudoFullscreen(false);
      });
      return;
    }

    if (isPseudoFullscreen) {
      setIsPseudoFullscreen(false);
      return;
    }

    if (typeof el.requestFullscreen === 'function') {
      void el.requestFullscreen().catch(() => {
        setIsPseudoFullscreen(true);
      });
    } else {
      // iOS Safari fallback: clean full-viewport theater mode
      setIsPseudoFullscreen(true);
    }
  }, [isPseudoFullscreen]);

  // Keyboard controls (Space / ArrowUp / W = Jump, ArrowDown / S = Duck, R = Restart)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        if (!e.repeat) {
          executeJump();
        }
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        e.preventDefault();
        setDuckState(true);
      } else if (e.code === 'KeyR' && !e.repeat && !e.metaKey && !e.ctrlKey) {
        if (simRef.current.phase !== 'ready') {
          e.preventDefault();
          startNewRun();
        }
      } else if (e.code === 'Escape' && isPseudoFullscreen) {
        setIsPseudoFullscreen(false);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        setDuckState(false);
      }
    };

    const onBlur = () => {
      setDuckState(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [executeJump, isPseudoFullscreen, setDuckState, startNewRun]);

  // Canvas swipe-down to duck + tap-anywhere to jump
  const pointerSwipeRef = useRef<{
    active: boolean;
    startY: number;
    didSwipeDuck: boolean;
  }>({ active: false, startY: 0, didSwipeDuck: false });

  const handleCanvasPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      e.preventDefault();
      pointerSwipeRef.current = {
        active: true,
        startY: e.clientY,
        didSwipeDuck: false,
      };
      // Immediate responsive jump on tap!
      executeJump();
    },
    [executeJump],
  );

  const handleCanvasPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      const p = pointerSwipeRef.current;
      if (!p.active) return;
      if (e.clientY - p.startY > 28 && !p.didSwipeDuck) {
        p.didSwipeDuck = true;
        setDuckState(true);
      }
    },
    [setDuckState],
  );

  const handleCanvasPointerEnd = useCallback(() => {
    const p = pointerSwipeRef.current;
    if (p.didSwipeDuck) {
      setDuckState(false);
    }
    p.active = false;
    p.didSwipeDuck = false;
  }, [setDuckState]);

  // Main 60fps requestAnimationFrame Loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const spawnObstacleAndCollectible = () => {
      const s = simRef.current;
      const eligible = SMORZA_OBSTACLE_BLUEPRINTS.filter(
        (bp) => s.score >= bp.minScore,
      );
      const pool = eligible.length > 0 ? eligible : [SMORZA_OBSTACLE_BLUEPRINTS[0]];

      let chosen = pool[0];
      const totalWeight = pool.reduce((acc, bp) => acc + bp.weight, 0);
      for (let attempt = 0; attempt < 4; attempt += 1) {
        let roll = Math.random() * totalWeight;
        for (const bp of pool) {
          roll -= bp.weight;
          if (roll <= 0) {
            chosen = bp;
            break;
          }
        }
        if (chosen.kind !== s.lastObstacleKind || s.sameObstacleStreak < 1) {
          break;
        }
      }

      if (chosen.kind === s.lastObstacleKind) {
        s.sameObstacleStreak += 1;
      } else {
        s.lastObstacleKind = chosen.kind;
        s.sameObstacleStreak = 0;
      }

      const spawnX = WORLD_W + 64;
      const y =
        chosen.lane === 'ground'
          ? GROUND_Y - chosen.height
          : GROUND_Y - FLYING_CLEARANCE_PX - chosen.height;

      s.obstacles.push({
        id: s.nextEntityId++,
        blueprint: chosen,
        x: spawnX,
        y,
        w: chosen.width,
        h: chosen.height,
        phase: Math.random() * Math.PI * 2,
        smashed: false,
      });

      // Spawn rare ANTONIO CEO BYPASS star/feather when off cooldown
      if (s.bypassTimer <= 0 && s.bypassCooldown <= 0) {
        const bp = SMORZA_COLLECTIBLES.ceo_bypass;
        s.collectibles.push({
          id: s.nextEntityId++,
          kind: 'ceo_bypass',
          x: spawnX + chosen.width + 135,
          baseY: GROUND_Y - 124,
          radius: bp.radius,
          phase: Math.random() * Math.PI * 2,
          collected: false,
        });
        s.bypassCooldown = 19 + Math.random() * 8;
        return;
      }

      // Spawn PoC or UN PASSO collectible along a fun rewarding path
      if (Math.random() < 0.62) {
        const kind: CollectibleKind = Math.random() < 0.56 ? 'poc' : 'un_passo';
        const bp = SMORZA_COLLECTIBLES[kind];
        let cx = spawnX + chosen.width / 2;
        let cy = GROUND_Y - 126;

        if (chosen.lane === 'air') {
          // Reward ducking cleanly under the flying obstacle!
          cy = GROUND_Y - 24;
        } else if (Math.random() < 0.45) {
          // Safe run-lane collectible slightly after obstacle
          cx = spawnX + chosen.width + 115;
          cy = GROUND_Y - 36;
        } else {
          // Jump-arc collectible above ground barrier
          cy = Math.min(GROUND_Y - 122, y - 48);
        }

        s.collectibles.push({
          id: s.nextEntityId++,
          kind,
          x: cx,
          baseY: cy,
          radius: bp.radius,
          phase: Math.random() * Math.PI * 2,
          collected: false,
        });
      }
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const s = simRef.current;
      s.time += dt;

      // Smooth CEO Bypass visual blend
      const bypassTarget = s.bypassTimer > 0 ? 1 : 0;
      s.bypassBlend += (bypassTarget - s.bypassBlend) * Math.min(1, dt * 7);

      if (s.phase === 'ready') {
        // Alive idle preview animation on start screen
        s.scrollDist += 110 * dt;
        s.runPhase += dt * 9.5;
      } else if (s.phase === 'playing') {
        // Progressive speed scaling
        s.speed = Math.min(MAX_SPEED, BASE_SPEED + s.distance * 0.44);
        const speedBoost = s.bypassTimer > 0 ? 1.12 : 1;
        const frameSpeed = s.speed * speedBoost;

        s.scrollDist += frameSpeed * dt;
        s.distance += frameSpeed * dt * 0.05;
        s.score += frameSpeed * dt * 0.045;

        // Timers
        if (s.bypassTimer > 0) {
          s.bypassTimer = Math.max(0, s.bypassTimer - dt);
          // Trail of golden sparkles while CEO Bypass is active!
          if (Math.random() < (reducedMotionRef.current ? 0.25 : 0.72)) {
            s.particles.push({
              x: BIRD_X - 18 + (Math.random() - 0.5) * 14,
              y: s.birdY - 26 + (Math.random() - 0.5) * 28,
              vx: -frameSpeed * 0.35 - Math.random() * 60,
              vy: (Math.random() - 0.5) * 55,
              size: 2.2 + Math.random() * 3,
              life: 0.42,
              maxLife: 0.42,
              color: Math.random() < 0.5 ? '#FEF08A' : '#D4AF37',
              shape: 'circle',
              rotation: 0,
              vRot: 0,
            });
          }
        } else {
          s.bypassCooldown = Math.max(0, s.bypassCooldown - dt);
        }

        if (s.coyoteTimer > 0) s.coyoteTimer = Math.max(0, s.coyoteTimer - dt);
        if (s.jumpBufferTimer > 0) {
          s.jumpBufferTimer = Math.max(0, s.jumpBufferTimer - dt);
        }

        // Duck blend spring
        const duckTarget = s.duckHeld && s.onGround ? 1 : 0;
        s.duckBlend += (duckTarget - s.duckBlend) * Math.min(1, dt * 18);

        // Bird vertical physics
        if (!s.onGround) {
          s.birdVy += GRAVITY * dt;
          s.birdY += s.birdVy * dt;
          s.wingFlap += dt;

          if (s.birdY >= GROUND_Y) {
            s.birdY = GROUND_Y;
            s.birdVy = 0;
            s.onGround = true;
            s.jumpsUsed = 0;
            s.coyoteTimer = COYOTE_TIME_SEC;

            // Execute buffered jump immediately on touchdown!
            if (s.jumpBufferTimer > 0) {
              s.birdVy = JUMP_VELOCITY;
              s.onGround = false;
              s.jumpsUsed = 1;
              s.coyoteTimer = 0;
              s.jumpBufferTimer = 0;
              sfxRef.current?.playJump(mutedRef.current);
              spawnBurst(
                BIRD_X - 4,
                GROUND_Y - 4,
                7,
                ['#FDE68A', '#F5B324'],
                'feather',
                0.7,
              );
            }
          }
        } else {
          s.coyoteTimer = COYOTE_TIME_SEC;
          s.runPhase += dt * (11 + (frameSpeed - BASE_SPEED) * 0.015);
        }

        // Obstacle spawner (fair minimum distance scaled to speed)
        s.nextObstacleTimer -= dt;
        if (s.nextObstacleTimer <= 0) {
          spawnObstacleAndCollectible();
          const minGapPx = Math.max(320, frameSpeed * 0.88);
          const extraGapPx = 95 + Math.random() * 210;
          s.nextObstacleTimer = (minGapPx + extraGapPx) / frameSpeed;
        }

        // Compute fair, slightly forgiving bird hitbox
        const birdH = BIRD_STAND_H - (BIRD_STAND_H - BIRD_DUCK_H) * s.duckBlend;
        const birdW = BIRD_STAND_W + (BIRD_DUCK_W - BIRD_STAND_W) * s.duckBlend;
        const hbLeft = BIRD_X - birdW * 0.36;
        const hbRight = BIRD_X + birdW * 0.38;
        const hbBottom = s.birdY - 4;
        const hbTop = s.birdY - birdH + 7;

        // Update obstacles & check collisions
        for (let i = s.obstacles.length - 1; i >= 0; i -= 1) {
          const obs = s.obstacles[i];
          obs.x -= frameSpeed * dt;
          if (obs.x + obs.w < -80 || obs.smashed) {
            s.obstacles.splice(i, 1);
            continue;
          }

          const ox1 = obs.x + 7;
          const ox2 = obs.x + obs.w - 7;
          const oy1 = obs.y + 6;
          const oy2 = obs.y + obs.h - 4;

          const overlaps =
            hbRight > ox1 && hbLeft < ox2 && hbBottom > oy1 && hbTop < oy2;

          if (overlaps) {
            if (s.bypassTimer > 0) {
              // ANTONIO CEO BYPASS: Smash right through obstacles for bonus points!
              obs.smashed = true;
              s.smashedCount += 1;
              s.score += CEO_BYPASS_SMASH_POINTS;
              sfxRef.current?.playSmash(mutedRef.current);
              spawnBurst(
                obs.x + obs.w / 2,
                obs.y + obs.h / 2,
                16,
                ['#FEF08A', '#F5B324', obs.blueprint.accentColor, '#FFFFFF'],
                'shard',
                1.35,
              );
              pushFloatingText(
                obs.x + obs.w / 2,
                obs.y - 8,
                `+${CEO_BYPASS_SMASH_POINTS} SMORZATO!`,
                '#FEF08A',
                1.12,
              );
              if (!reducedMotionRef.current) {
                s.shakeTime = 0.16;
                s.shakeIntensity = 5;
              }
            } else {
              // Collision -> Game Over
              s.phase = 'gameover';
              s.gameOverAtMs = performance.now();
              s.duckHeld = false;
              setDuckPressedUi(false);
              sfxRef.current?.playCollisionThud(mutedRef.current);

              const finalScore = Math.floor(s.score);
              let isNewBest = false;
              if (finalScore > s.best) {
                s.best = finalScore;
                isNewBest = true;
                s.isNewBest = true;
                saveBestScore(finalScore);
              }

              spawnBurst(
                BIRD_X + 8,
                s.birdY - birdH * 0.5,
                18,
                ['#FDE68A', '#F5B324', '#FB923C', '#EF4444'],
                'feather',
                1.15,
              );
              if (!reducedMotionRef.current) {
                s.shakeTime = 0.28;
                s.shakeIntensity = 8;
              }

              const pickedQuote =
                pickWithoutRecentRepeat(
                  SMORZA_GAMEOVER_QUOTES,
                  'smorza-gameover-quote',
                ) ?? SMORZA_GAMEOVER_QUOTES[0];
              setGameOverQuote(pickedQuote);
              setPhase('gameover');
              setHud({
                score: finalScore,
                best: s.best,
                distance: Math.floor(s.distance),
                speedMult: Number((s.speed / BASE_SPEED).toFixed(1)),
                bypassRemaining: 0,
                collectiblesCount: s.collectiblesCount,
                smashedCount: s.smashedCount,
                isNewBest,
              });
              break;
            }
          }
        }

        // Update collectibles & check pickup
        const birdCx = BIRD_X;
        const birdCy = s.birdY - birdH * 0.5;
        for (let i = s.collectibles.length - 1; i >= 0; i -= 1) {
          const c = s.collectibles[i];
          c.x -= frameSpeed * dt;
          if (c.x + c.radius < -60 || c.collected) {
            s.collectibles.splice(i, 1);
            continue;
          }

          const dx = c.x - birdCx;
          const dy = c.baseY - birdCy;
          const hitR = c.radius + 26;
          if (dx * dx + dy * dy <= hitR * hitR) {
            c.collected = true;
            const bp = SMORZA_COLLECTIBLES[c.kind];
            s.score += bp.points;
            s.collectiblesCount += 1;

            if (c.kind === 'ceo_bypass') {
              s.bypassTimer = CEO_BYPASS_DURATION_SEC;
              const sub =
                pickWithoutRecentRepeat(
                  SMORZA_BYPASS_SUBTITLES,
                  'smorza-bypass-sub',
                ) ?? SMORZA_BYPASS_SUBTITLES[0];
              setBypassSubtitle(sub.text);
              sfxRef.current?.playCeoBypassChord(mutedRef.current);
              spawnBurst(
                c.x,
                c.baseY,
                22,
                ['#FFFFFF', '#FEF08A', '#D4AF37', '#F59E0B'],
                'circle',
                1.4,
              );
              s.particles.push({
                x: c.x,
                y: c.baseY,
                vx: 0,
                vy: 0,
                size: 18,
                life: 0.45,
                maxLife: 0.45,
                color: '#F6E29C',
                shape: 'ring',
                rotation: 0,
                vRot: 0,
              });
              pushFloatingText(
                c.x,
                c.baseY - 18,
                `+${bp.points} CEO BYPASS!`,
                '#FEF08A',
                1.2,
              );
            } else {
              const isGold = c.kind === 'un_passo';
              sfxRef.current?.playCollect(mutedRef.current, isGold);
              spawnBurst(
                c.x,
                c.baseY,
                10,
                isGold
                  ? ['#FEF9C3', '#F5B82E', '#D4AF37']
                  : ['#CFFAFE', '#00E6FF', '#38BDF8'],
                'circle',
                0.9,
              );
              pushFloatingText(
                c.x,
                c.baseY - 14,
                `+${bp.points} ${bp.label}`,
                bp.accentColor,
                1.02,
              );
            }
          }
        }

        // Throttled HUD sync (~12Hz)
        s.hudSyncTimer += dt;
        if (s.hudSyncTimer >= 0.08) {
          s.hudSyncTimer = 0;
          const curScore = Math.floor(s.score);
          const liveBest = Math.max(s.best, curScore);
          setHud({
            score: curScore,
            best: liveBest,
            distance: Math.floor(s.distance),
            speedMult: Number((s.speed / BASE_SPEED).toFixed(1)),
            bypassRemaining: s.bypassTimer,
            collectiblesCount: s.collectiblesCount,
            smashedCount: s.smashedCount,
            isNewBest: curScore > s.best,
          });
        }
      }

      // Update particles & floating texts in all phases
      for (let i = s.particles.length - 1; i >= 0; i -= 1) {
        const p = s.particles[i];
        p.life -= dt;
        if (p.life <= 0) {
          s.particles.splice(i, 1);
          continue;
        }
        if (p.shape === 'ring') {
          p.size += dt * 165;
        } else {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vy += 420 * dt;
          p.rotation += p.vRot * dt;
        }
      }

      for (let i = s.floatingTexts.length - 1; i >= 0; i -= 1) {
        const ft = s.floatingTexts[i];
        ft.life -= dt;
        if (ft.life <= 0) {
          s.floatingTexts.splice(i, 1);
          continue;
        }
        ft.y += ft.vy * dt;
      }

      if (s.shakeTime > 0) {
        s.shakeTime = Math.max(0, s.shakeTime - dt);
      }

      // Render Frame
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetW = Math.round(WORLD_W * dpr);
        const targetH = Math.round(WORLD_H * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);

          if (s.shakeTime > 0 && !reducedMotionRef.current) {
            const mag = s.shakeIntensity * (s.shakeTime / 0.28);
            ctx.translate(
              (Math.random() - 0.5) * mag * 2,
              (Math.random() - 0.5) * mag * 2,
            );
          }

          drawBackground(
            ctx,
            s.time,
            s.scrollDist,
            s.bypassBlend,
            reducedMotionRef.current,
            s.bokeh,
          );

          // Collectibles
          for (const c of s.collectibles) {
            drawCollectible(ctx, c, s.time);
          }

          // Obstacles
          for (const obs of s.obstacles) {
            drawObstacle(ctx, obs, s.time, s.bypassTimer > 0);
          }

          // Hero Bird
          drawBirdHero(
            ctx,
            BIRD_X,
            s.birdY,
            s.birdVy,
            s.onGround,
            s.duckBlend,
            s.runPhase,
            s.wingFlap,
            s.bypassTimer > 0,
            s.phase === 'gameover',
            s.time,
          );

          // Particles
          for (const p of s.particles) {
            const alpha = Math.max(0, p.life / p.maxLife);
            ctx.save();
            ctx.globalAlpha = alpha;
            if (p.shape === 'ring') {
              ctx.strokeStyle = p.color;
              ctx.lineWidth = 2.5 * alpha;
              ctx.beginPath();
              ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
              ctx.stroke();
            } else if (p.shape === 'feather') {
              ctx.translate(p.x, p.y);
              ctx.rotate(p.rotation);
              ctx.fillStyle = p.color;
              ctx.beginPath();
              ctx.ellipse(0, 0, p.size, p.size * 0.45, 0, 0, Math.PI * 2);
              ctx.fill();
            } else if (p.shape === 'shard') {
              ctx.translate(p.x, p.y);
              ctx.rotate(p.rotation);
              ctx.fillStyle = p.color;
              ctx.fillRect(-p.size, -p.size * 0.6, p.size * 2, p.size * 1.2);
            } else {
              ctx.fillStyle = p.color;
              ctx.beginPath();
              ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.restore();
          }

          // Floating score popups
          for (const ft of s.floatingTexts) {
            const alpha = Math.min(1, (ft.life / ft.maxLife) * 1.4);
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.font = `900 ${Math.round(14 * ft.scale)}px 'JetBrains Mono', monospace`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.strokeStyle = 'rgba(6, 11, 21, 0.88)';
            ctx.lineWidth = 4;
            ctx.strokeText(ft.text, ft.x, ft.y);
            ctx.fillStyle = ft.color;
            ctx.fillText(ft.text, ft.x, ft.y);
            ctx.restore();
          }

          // Floating ANTONIO CEO BYPASS golden banner inside canvas
          if (s.bypassTimer > 0 && s.phase === 'playing') {
            const pct = Math.max(0, Math.min(1, s.bypassTimer / CEO_BYPASS_DURATION_SEC));
            const bannerW = 390;
            const bannerH = 44;
            const bx = (WORLD_W - bannerW) / 2;
            const by = 16;

            ctx.save();
            ctx.shadowColor = 'rgba(246, 226, 156, 0.48)';
            ctx.shadowBlur = 18;
            const bGrad = ctx.createLinearGradient(bx, by, bx + bannerW, by + bannerH);
            bGrad.addColorStop(0, 'rgba(120, 53, 15, 0.92)');
            bGrad.addColorStop(0.5, 'rgba(161, 98, 7, 0.94)');
            bGrad.addColorStop(1, 'rgba(120, 53, 15, 0.92)');
            ctx.fillStyle = bGrad;
            drawRoundedRect(ctx, bx, by, bannerW, bannerH, 12);
            ctx.fill();
            ctx.strokeStyle = '#F6E29C';
            ctx.lineWidth = 1.6;
            ctx.stroke();
            ctx.shadowBlur = 0;

            ctx.fillStyle = '#FEF9C3';
            ctx.font = "800 13px 'Inter', sans-serif";
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(`★ ${CEO_BYPASS_BANNER_TEXT} ★`, WORLD_W / 2, by + 16);

            // Progress bar
            const barX = bx + 18;
            const barY = by + 31;
            const barW = bannerW - 36;
            ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
            drawRoundedRect(ctx, barX, barY, barW, 5.5, 3);
            ctx.fill();
            ctx.fillStyle = '#FEF08A';
            drawRoundedRect(ctx, barX, barY, Math.max(4, barW * pct), 5.5, 3);
            ctx.fill();
            ctx.restore();
          }

          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [pushFloatingText, spawnBurst]);

  const avatarSrc = `${import.meta.env.BASE_URL}assets/home/card_smorza_usei.jpg`;
  const inAnyFullscreen = isFullscreen || isPseudoFullscreen;

  return (
    <div
      ref={containerRef}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        width: '100%',
        maxWidth: inAnyFullscreen ? '100%' : 980,
        margin: '0 auto',
        ...(isPseudoFullscreen
          ? {
              position: 'fixed',
              inset: 0,
              zIndex: 90,
              background: '#070D17',
              padding: '10px 12px max(12px, env(safe-area-inset-bottom))',
              overflowY: 'auto',
              justifyContent: 'center',
            }
          : isFullscreen
            ? {
                background: '#070D17',
                padding: '12px 16px',
                minHeight: '100dvh',
                justifyContent: 'center',
              }
            : {}),
      }}
    >
      {/* Top Studio Header Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
          padding: '10px 14px',
          borderRadius: 14,
          background:
            'linear-gradient(180deg, rgba(20, 32, 51, 0.94) 0%, rgba(11, 18, 32, 0.96) 100%)',
          border:
            hud.bypassRemaining > 0
              ? '1px solid rgba(246, 226, 156, 0.55)'
              : '1px solid rgba(212, 175, 55, 0.3)',
          boxShadow: '0 8px 24px rgba(2, 6, 14, 0.45)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <button
            type="button"
            onClick={() => {
              if (isPseudoFullscreen) setIsPseudoFullscreen(false);
              onBack();
            }}
            aria-label="Torna alla Home"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 36,
              height: 36,
              borderRadius: 10,
              background: 'rgba(15, 23, 42, 0.85)',
              border: '1px solid rgba(148, 163, 184, 0.25)',
              color: '#E2E8F0',
              flexShrink: 0,
            }}
          >
            <ArrowLeft size={18} />
          </button>

          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h1
                style={{
                  margin: 0,
                  fontSize: 'clamp(1.05rem, 2.5vw, 1.32rem)',
                  fontWeight: 900,
                  letterSpacing: '0.06em',
                  background: 'linear-gradient(90deg, #F6E29C 0%, #F5B82E 60%, #00E6FF 100%)',
                  WebkitBackgroundClip: 'text',
                  WebkitTextFillColor: 'transparent',
                }}
              >
                SMORZA USEI
              </h1>
              <span
                className="mono"
                style={{
                  fontSize: '0.66rem',
                  fontWeight: 700,
                  padding: '2px 7px',
                  borderRadius: 999,
                  background: 'rgba(212, 175, 55, 0.14)',
                  border: '1px solid rgba(212, 175, 55, 0.35)',
                  color: '#F6E29C',
                  letterSpacing: '0.07em',
                }}
              >
                PLUGIN 01
              </span>
            </div>
            <p
              style={{
                margin: '2px 0 0',
                fontSize: '0.76rem',
                color: '#94A3B8',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              Endless Reality-Check Runner · BdSound Edition
            </p>
          </div>
        </div>

        {/* Action Controls: Mute, Restart, Fullscreen */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            onClick={() => setLocalMuted((prev) => !prev)}
            aria-label={effectiveMuted ? 'Attiva audio' : 'Disattiva audio'}
            title={
              globalMuted
                ? 'Audio globale disattivato dalla barra superiore'
                : effectiveMuted
                  ? 'Attiva effetti sonori'
                  : 'Disattiva effetti sonori'
            }
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 36,
              height: 36,
              borderRadius: 10,
              background: effectiveMuted
                ? 'rgba(239, 68, 68, 0.14)'
                : 'rgba(15, 23, 42, 0.85)',
              border: effectiveMuted
                ? '1px solid rgba(239, 68, 68, 0.4)'
                : '1px solid rgba(148, 163, 184, 0.25)',
              color: effectiveMuted ? '#FCA5A5' : '#E2E8F0',
            }}
          >
            {effectiveMuted ? <VolumeX size={17} /> : <Volume2 size={17} />}
          </button>

          <button
            type="button"
            onClick={startNewRun}
            aria-label="Ricomincia partita"
            title="Ricomincia (R)"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 36,
              height: 36,
              borderRadius: 10,
              background: 'rgba(15, 23, 42, 0.85)',
              border: '1px solid rgba(148, 163, 184, 0.25)',
              color: '#E2E8F0',
            }}
          >
            <RotateCcw size={17} />
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={inAnyFullscreen ? 'Esci da schermo intero' : 'Schermo intero'}
            title={inAnyFullscreen ? 'Esci da schermo intero' : 'Schermo intero'}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 36,
              height: 36,
              borderRadius: 10,
              background: inAnyFullscreen
                ? 'rgba(0, 230, 255, 0.14)'
                : 'rgba(15, 23, 42, 0.85)',
              border: inAnyFullscreen
                ? '1px solid rgba(0, 230, 255, 0.45)'
                : '1px solid rgba(148, 163, 184, 0.25)',
              color: inAnyFullscreen ? '#67E8F9' : '#E2E8F0',
            }}
          >
            {inAnyFullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
          </button>
        </div>
      </div>

      {/* Live Telemetry HUD Strip */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
          gap: 8,
        }}
      >
        <div
          style={{
            padding: '8px 10px',
            borderRadius: 12,
            background: 'rgba(15, 23, 42, 0.84)',
            border: '1px solid rgba(0, 230, 255, 0.22)',
          }}
        >
          <div style={{ fontSize: '0.62rem', fontWeight: 700, color: '#94A3B8', letterSpacing: '0.08em' }}>
            SCORE
          </div>
          <div className="mono" style={{ fontSize: '1.08rem', fontWeight: 800, color: '#00E6FF' }}>
            {hud.score.toLocaleString('it-IT')}
          </div>
        </div>

        <div
          style={{
            padding: '8px 10px',
            borderRadius: 12,
            background: 'rgba(15, 23, 42, 0.84)',
            border: '1px solid rgba(212, 175, 55, 0.28)',
          }}
        >
          <div
            style={{
              fontSize: '0.62rem',
              fontWeight: 700,
              color: '#94A3B8',
              letterSpacing: '0.08em',
              display: 'flex',
              alignItems: 'center',
              gap: 4,
            }}
          >
            <Trophy size={11} color="#F6E29C" /> BEST
          </div>
          <div className="mono" style={{ fontSize: '1.08rem', fontWeight: 800, color: '#F6E29C' }}>
            {hud.best.toLocaleString('it-IT')}
          </div>
        </div>

        <div
          style={{
            padding: '8px 10px',
            borderRadius: 12,
            background: 'rgba(15, 23, 42, 0.84)',
            border: '1px solid rgba(148, 163, 184, 0.2)',
          }}
        >
          <div style={{ fontSize: '0.62rem', fontWeight: 700, color: '#94A3B8', letterSpacing: '0.08em' }}>
            DISTANZA
          </div>
          <div className="mono" style={{ fontSize: '1.08rem', fontWeight: 800, color: '#E2E8F0' }}>
            {hud.distance} m
          </div>
        </div>

        <div
          style={{
            padding: '8px 10px',
            borderRadius: 12,
            background:
              hud.bypassRemaining > 0
                ? 'rgba(161, 98, 7, 0.26)'
                : 'rgba(15, 23, 42, 0.84)',
            border:
              hud.bypassRemaining > 0
                ? '1px solid rgba(246, 226, 156, 0.6)'
                : '1px solid rgba(148, 163, 184, 0.2)',
          }}
        >
          <div
            style={{
              fontSize: '0.62rem',
              fontWeight: 700,
              color: hud.bypassRemaining > 0 ? '#FEF08A' : '#94A3B8',
              letterSpacing: '0.08em',
              display: 'flex',
              alignItems: 'center',
              gap: 4,
            }}
          >
            {hud.bypassRemaining > 0 ? (
              <>
                <Crown size={11} color="#FEF08A" /> BYPASS
              </>
            ) : (
              'VELOCITÀ'
            )}
          </div>
          <div
            className="mono"
            style={{
              fontSize: '1.08rem',
              fontWeight: 800,
              color: hud.bypassRemaining > 0 ? '#FEF08A' : '#CBD5E1',
            }}
          >
            {hud.bypassRemaining > 0
              ? `${hud.bypassRemaining.toFixed(1)}s`
              : `${hud.speedMult.toFixed(1)}x`}
          </div>
        </div>
      </div>

      {/* Main 60fps 2.5D Canvas Stage + Overlays */}
      <div
        style={{
          position: 'relative',
          width: '100%',
          aspectRatio: '2 / 1',
          minHeight: 230,
          borderRadius: 16,
          overflow: 'hidden',
          background: '#060B15',
          border:
            hud.bypassRemaining > 0
              ? '1.5px solid rgba(246, 226, 156, 0.72)'
              : '1px solid rgba(212, 175, 55, 0.34)',
          boxShadow:
            hud.bypassRemaining > 0
              ? '0 0 32px rgba(212, 175, 55, 0.28), inset 0 0 24px rgba(0, 0, 0, 0.6)'
              : '0 14px 36px rgba(2, 6, 14, 0.62)',
          userSelect: 'none',
          WebkitUserSelect: 'none',
        }}
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerEnd}
          onPointerCancel={handleCanvasPointerEnd}
          role="img"
          aria-label="Smorza Usei Endless Runner canvas"
          style={{
            display: 'block',
            width: '100%',
            height: '100%',
            touchAction: 'none',
            cursor: 'pointer',
          }}
        />

        {/* Subtle CEO Bypass Subtitle Toast */}
        {phase === 'playing' && hud.bypassRemaining > 0 && (
          <div
            style={{
              position: 'absolute',
              bottom: 10,
              left: '50%',
              transform: 'translateX(-50%)',
              pointerEvents: 'none',
              padding: '4px 12px',
              borderRadius: 999,
              background: 'rgba(11, 18, 32, 0.8)',
              border: '1px solid rgba(246, 226, 156, 0.45)',
              color: '#FEF3C7',
              fontSize: '0.72rem',
              fontWeight: 600,
              whiteSpace: 'nowrap',
              maxWidth: '92%',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {bypassSubtitle}
          </div>
        )}

        {/* START OVERLAY */}
        {phase === 'ready' && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '12px 14px',
              background:
                'radial-gradient(circle at 50% 45%, rgba(11, 18, 32, 0.72) 0%, rgba(6, 11, 21, 0.9) 100%)',
              backdropFilter: 'blur(4px)',
              WebkitBackdropFilter: 'blur(4px)',
            }}
          >
            <div
              style={{
                width: '100%',
                maxWidth: 520,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                textAlign: 'center',
                gap: 10,
              }}
            >
              {/* Avatar Badge from public/assets/home/card_smorza_usei.jpg */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  padding: '8px 14px 8px 8px',
                  borderRadius: 999,
                  background: 'rgba(15, 23, 42, 0.88)',
                  border: '1px solid rgba(246, 226, 156, 0.48)',
                  boxShadow: '0 6px 20px rgba(0, 0, 0, 0.45)',
                }}
              >
                {!avatarFailed ? (
                  <img
                    src={avatarSrc}
                    alt="Smorza Usei"
                    onError={() => setAvatarFailed(true)}
                    style={{
                      width: 52,
                      height: 52,
                      borderRadius: '50%',
                      objectFit: 'cover',
                      objectPosition: 'center 25%',
                      border: '2px solid #F6E29C',
                      flexShrink: 0,
                    }}
                  />
                ) : (
                  <div
                    style={{
                      width: 52,
                      height: 52,
                      borderRadius: '50%',
                      background: 'linear-gradient(135deg, #FDE68A, #D4AF37)',
                      display: 'grid',
                      placeItems: 'center',
                      color: '#0F172A',
                      fontWeight: 900,
                    }}
                  >
                    SU
                  </div>
                )}
                <div style={{ textAlign: 'left' }}>
                  <div
                    style={{
                      fontSize: '0.88rem',
                      fontWeight: 800,
                      color: '#F6E29C',
                      letterSpacing: '0.04em',
                    }}
                  >
                    SMORZA USEI · REALITY CHECK
                  </div>
                  <div style={{ fontSize: '0.72rem', color: '#CBD5E1', maxWidth: 320 }}>
                    Non servono mai &ldquo;5 minuti&rdquo;: schiva l&rsquo;hype, raccogli{' '}
                    <strong style={{ color: '#00E6FF' }}>PoC</strong> e{' '}
                    <strong style={{ color: '#F6E29C' }}>UN PASSO</strong>!
                  </div>
                </div>
              </div>

              {/* Compact Collectible Pills */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  flexWrap: 'wrap',
                  fontSize: '0.68rem',
                }}
              >
                <span
                  className="mono"
                  style={{
                    padding: '3px 8px',
                    borderRadius: 999,
                    background: 'rgba(0, 230, 255, 0.14)',
                    border: '1px solid rgba(0, 230, 255, 0.4)',
                    color: '#67E8F9',
                  }}
                >
                  PoC +100
                </span>
                <span
                  className="mono"
                  style={{
                    padding: '3px 8px',
                    borderRadius: 999,
                    background: 'rgba(245, 196, 81, 0.14)',
                    border: '1px solid rgba(245, 196, 81, 0.45)',
                    color: '#FDE68A',
                  }}
                >
                  UN PASSO +150
                </span>
                <span
                  className="mono"
                  style={{
                    padding: '3px 8px',
                    borderRadius: 999,
                    background: 'rgba(212, 175, 55, 0.2)',
                    border: '1px solid rgba(246, 226, 156, 0.58)',
                    color: '#FEF3C7',
                  }}
                >
                  ★ ANTONIO CEO BYPASS (6s)
                </span>
              </div>

              <button
                type="button"
                onClick={startNewRun}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '10px 26px',
                  borderRadius: 999,
                  border: '1px solid #FEF08A',
                  background: 'linear-gradient(135deg, #F6E29C 0%, #D4AF37 100%)',
                  color: '#0B1220',
                  fontWeight: 900,
                  fontSize: '0.92rem',
                  letterSpacing: '0.06em',
                  boxShadow: '0 8px 24px rgba(212, 175, 55, 0.4)',
                }}
              >
                <Play size={17} fill="#0B1220" />
                INIZIA CORSA
              </button>
            </div>
          </div>
        )}

        {/* GAME OVER OVERLAY */}
        {phase === 'gameover' && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '10px 14px',
              background:
                'radial-gradient(circle at 50% 45%, rgba(15, 23, 42, 0.84) 0%, rgba(6, 11, 21, 0.94) 100%)',
              backdropFilter: 'blur(5px)',
              WebkitBackdropFilter: 'blur(5px)',
            }}
          >
            <div
              style={{
                width: '100%',
                maxWidth: 500,
                padding: '14px 16px',
                borderRadius: 16,
                background: 'rgba(11, 18, 32, 0.92)',
                border: hud.isNewBest
                  ? '1.5px solid rgba(246, 226, 156, 0.72)'
                  : '1px solid rgba(212, 175, 55, 0.36)',
                boxShadow: '0 16px 40px rgba(0, 0, 0, 0.65)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 10,
                textAlign: 'center',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                {!avatarFailed && (
                  <img
                    src={avatarSrc}
                    alt="Smorza Usei"
                    onError={() => setAvatarFailed(true)}
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: '50%',
                      objectFit: 'cover',
                      objectPosition: 'center 25%',
                      border: '2px solid #F6E29C',
                      flexShrink: 0,
                    }}
                  />
                )}
                <div style={{ textAlign: 'left' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span
                      className="mono"
                      style={{
                        fontSize: '0.68rem',
                        fontWeight: 800,
                        letterSpacing: '0.09em',
                        color: '#F59E0B',
                      }}
                    >
                      {gameOverQuote.tag}
                    </span>
                    {hud.isNewBest && (
                      <span
                        className="mono"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 3,
                          fontSize: '0.64rem',
                          fontWeight: 800,
                          padding: '2px 7px',
                          borderRadius: 999,
                          background: 'rgba(246, 226, 156, 0.2)',
                          border: '1px solid #F6E29C',
                          color: '#FEF08A',
                        }}
                      >
                        <Sparkles size={10} /> NUOVO RECORD!
                      </span>
                    )}
                  </div>
                  <p
                    style={{
                      margin: '3px 0 0',
                      fontSize: 'clamp(0.86rem, 2.2vw, 0.98rem)',
                      fontWeight: 700,
                      color: '#F8FAFC',
                      lineHeight: 1.32,
                    }}
                  >
                    &ldquo;{gameOverQuote.text}&rdquo;
                  </p>
                </div>
              </div>

              {/* Compact Run Summary */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 14,
                  flexWrap: 'wrap',
                  fontSize: '0.76rem',
                  color: '#CBD5E1',
                }}
              >
                <span>
                  Score:{' '}
                  <strong className="mono" style={{ color: '#00E6FF' }}>
                    {hud.score.toLocaleString('it-IT')}
                  </strong>
                </span>
                <span>
                  Best:{' '}
                  <strong className="mono" style={{ color: '#F6E29C' }}>
                    {hud.best.toLocaleString('it-IT')}
                  </strong>
                </span>
                <span>
                  Distanza:{' '}
                  <strong className="mono" style={{ color: '#E2E8F0' }}>
                    {hud.distance} m
                  </strong>
                </span>
              </div>

              <button
                type="button"
                onClick={startNewRun}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '9px 26px',
                  borderRadius: 999,
                  border: '1px solid #FEF08A',
                  background: 'linear-gradient(135deg, #F6E29C 0%, #D4AF37 100%)',
                  color: '#0B1220',
                  fontWeight: 900,
                  fontSize: '0.88rem',
                  letterSpacing: '0.06em',
                  boxShadow: '0 8px 22px rgba(212, 175, 55, 0.36)',
                }}
              >
                <RotateCcw size={16} />
                RIPROVA
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Mobile-First Responsive Touch Controls Bar (SALTA + ABBASSATI) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: 10,
          userSelect: 'none',
          WebkitUserSelect: 'none',
        }}
      >
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            executeJump();
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            minHeight: 54,
            padding: '12px 14px',
            borderRadius: 14,
            background:
              'linear-gradient(180deg, rgba(0, 230, 255, 0.18) 0%, rgba(14, 116, 144, 0.24) 100%)',
            border: '1.5px solid rgba(0, 230, 255, 0.48)',
            color: '#E0F2FE',
            fontWeight: 800,
            fontSize: '0.92rem',
            letterSpacing: '0.07em',
            touchAction: 'none',
            boxShadow: '0 6px 18px rgba(0, 230, 255, 0.12)',
          }}
        >
          <ArrowUp size={20} color="#00E6FF" />
          <span>SALTA</span>
          <span
            className="mono"
            style={{
              fontSize: '0.64rem',
              opacity: 0.78,
              padding: '2px 5px',
              borderRadius: 6,
              background: 'rgba(6, 11, 21, 0.45)',
            }}
          >
            2×
          </span>
        </button>

        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            setDuckState(true);
          }}
          onPointerUp={() => setDuckState(false)}
          onPointerLeave={() => setDuckState(false)}
          onPointerCancel={() => setDuckState(false)}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            minHeight: 54,
            padding: '12px 14px',
            borderRadius: 14,
            background: duckPressedUi
              ? 'linear-gradient(180deg, rgba(245, 196, 81, 0.34) 0%, rgba(180, 83, 9, 0.38) 100%)'
              : 'linear-gradient(180deg, rgba(212, 175, 55, 0.16) 0%, rgba(120, 53, 15, 0.2) 100%)',
            border: duckPressedUi
              ? '1.5px solid #FEF08A'
              : '1.5px solid rgba(212, 175, 55, 0.46)',
            color: '#FEF3C7',
            fontWeight: 800,
            fontSize: '0.92rem',
            letterSpacing: '0.07em',
            touchAction: 'none',
            boxShadow: duckPressedUi
              ? '0 0 18px rgba(245, 196, 81, 0.28)'
              : '0 6px 18px rgba(0, 0, 0, 0.2)',
          }}
        >
          <ArrowDown size={20} color="#F6E29C" />
          <span>ABBASSATI</span>
        </button>
      </div>

      {/* Subtle Controls & BdSound Lore Footer */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
          padding: '8px 12px',
          borderRadius: 12,
          background: 'rgba(15, 23, 42, 0.62)',
          border: '1px solid rgba(148, 163, 184, 0.14)',
          fontSize: '0.73rem',
          color: '#94A3B8',
        }}
      >
        <span>
          <strong style={{ color: '#CBD5E1' }}>Comandi:</strong> Tap / Spazio / ↑ / W per
          saltare (doppio salto) · Tieni ↓ / S o swipe giù per abbassarti
        </span>
        <span style={{ color: '#F6E29C', fontWeight: 600 }}>
          BdSound · Un passo alla volta
        </span>
      </div>
    </div>
  );
}
