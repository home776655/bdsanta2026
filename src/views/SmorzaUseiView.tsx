import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { PointerEvent as ReactPointerEvent } from 'react';
import * as THREE from 'three';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import {
  CEO_BYPASS_SMASH_POINTS,
  SMORZA_BEST_STORAGE_KEY,
  SMORZA_BYPASS_SUBTITLES,
  SMORZA_COLLECTIBLES,
  SMORZA_GAMEOVER_QUOTES,
  SMORZA_LEVELS,
  SMORZA_OBSTACLE_BLUEPRINTS,
  getLevelForDistance,
} from '../data/smorzaData';
import type {
  CollectibleKind,
  ObstacleBlueprint,
  ObstacleCategory,
  SmorzaLevelConfig,
  SmorzaQuoteItem,
} from '../data/smorzaData';
import { pickWithoutRecentRepeat } from '../utils/antiRepeat';
import {
  isGlobalAudioMuted,
  subscribeGlobalAudioMuted,
  toggleGlobalAudioMuted,
} from '../utils/audioSettings';
import { setGameMusicPaused, startGameMusic, stopGameMusic } from '../utils/gameMusic';
import { AdaptiveQualityMonitor } from '../utils/adaptiveQuality';
import '../games/smorza/smorza.css';
import {
  BOSS_ROW_SPACING,
  POWER_DEFS,
  POWER_ORDER,
  activatePower,
  activeList,
  createBossState,
  createPowerState,
  magnetPull,
  nextPowerDistance,
  onBossRowCleared,
  resetBoss,
  resetPowerState,
  resolveHit,
  rollPickup,
  shouldStartBoss,
  startBoss,
  streakTier,
  tickPowers,
  totalMultiplier,
  worldSpeedFactor,
} from '../games/smorza/powerups';
import type { PickupKind, PowerKind } from '../games/smorza/powerups';
import { createSceneFx } from '../games/smorza/sceneFx';
import type { SceneFx } from '../games/smorza/sceneFx';
import { createPowerMesh } from '../games/smorza/powerMeshes';
import { BigToast, PowerChips, SmorzaIntro } from '../games/smorza/SmorzaOverlays';
import type { ActivePower, BigToastState } from '../games/smorza/SmorzaOverlays';


type GamePhase = 'ready' | 'playing' | 'paused' | 'gameover';
type LaneIndex = -1 | 0 | 1;

interface ObstacleEntity {
  id: number;
  blueprint: ObstacleBlueprint;
  lane: LaneIndex;
  laneX: number;
  z: number;
  mesh: THREE.Group;
  smashed: boolean;
}

interface CollectibleEntity {
  id: number;
  kind: CollectibleKind | PickupKind;
  lane: LaneIndex;
  laneX: number;
  baseY: number;
  z: number;
  phase: number;
  mesh: THREE.Group;
  collected: boolean;
}

interface Particle3D {
  mesh: THREE.Mesh;
  active: boolean;
  vx: number;
  vy: number;
  vz: number;
  vRotX: number;
  vRotY: number;
  life: number;
  maxLife: number;
  baseScale: number;
}

interface EqPillar {
  mesh: THREE.Mesh;
  cap: THREE.Mesh;
  baseX: number;
  phase: number;
  rowOffset: number;
}

interface FloatingToast {
  id: number;
  text: string;
  color: string;
}

interface LevelBannerState {
  level: number;
  name: string;
  subtitle: string;
  accent: string;
}

interface HudSnapshot {
  score: number;
  best: number;
  distance: number;
  level: number;
  levelName: string;
  levelAccent: string;
  levelProgress: number;
  scoreMultiplier: number;
  combo: number;
  bypassRemaining: number;
  smashedCount: number;
  isNewBest: boolean;
  powers: ActivePower[];
  streakMult: number;
  streakName: string;
  comboFrac: number;
  bossRow: number;
  bossTotal: number;
}

interface BirdRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  leftWing: THREE.Group;
  rightWing: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  tailGroup: THREE.Group;
  haloRing: THREE.Mesh;
  bypassLight: THREE.PointLight;
  shadowDisc: THREE.Mesh;
  bodyMat: THREE.MeshStandardMaterial;
  headphoneGlowMat: THREE.MeshStandardMaterial;
}

/* ============================================================================
   3D World & Physics Constants
   ============================================================================ */

const LANE_WIDTH = 2.6;
const LANE_XS: Record<LaneIndex, number> = {
  [-1]: -LANE_WIDTH,
  0: 0,
  1: LANE_WIDTH,
};

const SPAWN_Z = -112;
const DESPAWN_Z = 14;
const JUMP_VELOCITY = 14.2;
const GRAVITY = 39.5;
const FAST_FALL_VELOCITY = -24;
const SLIDE_DURATION_SEC = 0.68;
const COYOTE_TIME_SEC = 0.08;
const JUMP_BUFFER_SEC = 0.11;
const COMBO_WINDOW_SEC = 4.5;
const PARTICLE_POOL_SIZE = 110;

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
    // Ignore storage errors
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

  public playLaneSwitch(muted: boolean, dir: -1 | 1): void {
    if (muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const startFreq = dir < 0 ? 340 : 390;
    const endFreq = dir < 0 ? 480 : 540;
    osc.frequency.setValueAtTime(startFreq, t);
    osc.frequency.exponentialRampToValueAtTime(endFreq, t + 0.065);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(900, t);

    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.055, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.085);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.09);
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
    osc.frequency.exponentialRampToValueAtTime(610, t + 0.11);

    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.085, t + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.16);
  }

  public playSlide(muted: boolean): void {
    if (muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(230, t);
    osc.frequency.exponentialRampToValueAtTime(92, t + 0.11);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(520, t);
    filter.frequency.exponentialRampToValueAtTime(190, t + 0.12);

    gain.gain.setValueAtTime(0.048, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.14);
  }

  public playCollect(muted: boolean, isGold: boolean, combo = 1): void {
    if (muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const pitchBoost = Math.min(1.45, 1 + (combo - 1) * 0.05);

    const notes = isGold ? [659.25, 880, 1174.66] : [587.33, 880];
    notes.forEach((freq, idx) => {
      const start = t + idx * 0.045;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isGold ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq * pitchBoost, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.072, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.2);
    });
  }

  public playLevelUp(muted: boolean): void {
    if (muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const start = t + idx * 0.065;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx === notes.length - 1 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.08, start + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.36);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.38);
    });
  }

  public playCeoBypassChord(muted: boolean): void {
    if (muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const notes = [523.25, 659.25, 783.99, 987.77, 1174.66];
    notes.forEach((freq, idx) => {
      const start = t + idx * 0.042;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.068, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.58);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.62);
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
    osc.frequency.exponentialRampToValueAtTime(70, t + 0.12);
    gain.gain.setValueAtTime(0.075, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.15);

    const chime = ctx.createOscillator();
    const chimeGain = ctx.createGain();
    chime.type = 'sine';
    chime.frequency.setValueAtTime(1046.5, t + 0.01);
    chime.frequency.exponentialRampToValueAtTime(1396.9, t + 0.15);
    chimeGain.gain.setValueAtTime(0.05, t + 0.01);
    chimeGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    chime.connect(chimeGain);
    chimeGain.connect(ctx.destination);
    chime.start(t + 0.01);
    chime.stop(t + 0.19);
  }

  public playCrash(muted: boolean): void {
    if (muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(145, t);
    sub.frequency.exponentialRampToValueAtTime(40, t + 0.25);
    subGain.gain.setValueAtTime(0.14, t);
    subGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    sub.connect(subGain);
    subGain.connect(ctx.destination);
    sub.start(t);
    sub.stop(t + 0.3);

    const tone = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const toneGain = ctx.createGain();
    tone.type = 'sawtooth';
    tone.frequency.setValueAtTime(290, t + 0.02);
    tone.frequency.exponentialRampToValueAtTime(115, t + 0.28);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(860, t + 0.02);
    filter.frequency.exponentialRampToValueAtTime(210, t + 0.28);
    toneGain.gain.setValueAtTime(0.058, t + 0.02);
    toneGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);

    tone.connect(filter);
    filter.connect(toneGain);
    toneGain.connect(ctx.destination);
    tone.start(t + 0.02);
    tone.stop(t + 0.32);
  }

  private tone(
    ctx: AudioContext, type: OscillatorType, f0: number, f1: number, start: number, dur: number, vol: number,
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, start);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, start + dur);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.linearRampToValueAtTime(vol, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  /** Power-up pickup: a different short arpeggio per kind. */
  public playPower(muted: boolean, kind: PowerKind): void {
    if (muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const seqs: Record<PowerKind, number[]> = {
      bypass: [523.25, 659.25, 783.99, 1046.5],
      shield: [392, 587.33, 784],
      magnet: [440, 330, 494, 370],
      lowpass: [880, 660, 440, 330],
      gain: [440, 554.37, 659.25, 880],
      drop: [261.63, 392, 523.25, 784, 1046.5],
    };
    seqs[kind].forEach((f, i) => this.tone(ctx, kind === 'lowpass' ? 'sine' : 'triangle', f, f * 1.01, t + i * 0.055, 0.2, 0.07));
  }

  public playShieldBreak(muted: boolean): void {
    if (muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(ctx, 'square', 880, 180, t, 0.22, 0.06);
    this.tone(ctx, 'sawtooth', 320, 70, t, 0.2, 0.05);
  }

  /** Boss warning (low double pulse) or THE DROP (rising sweep + chord). */
  public playBoss(muted: boolean): void {
    if (muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(ctx, 'sawtooth', 110, 98, t, 0.22, 0.07);
    this.tone(ctx, 'sawtooth', 110, 82, t + 0.26, 0.3, 0.07);
  }

  public playDrop(muted: boolean): void {
    if (muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(ctx, 'sawtooth', 120, 900, t, 0.28, 0.05);
    [261.63, 329.63, 392, 523.25].forEach((f) => this.tone(ctx, 'triangle', f, f, t + 0.3, 0.7, 0.06));
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
  }
}

/* ============================================================================
   Procedural Canvas Textures for Three.js
   ============================================================================ */

function createTrackTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Dark brushed-metal studio highway deck
    const grad = ctx.createLinearGradient(0, 0, 512, 0);
    grad.addColorStop(0, '#0B1322');
    grad.addColorStop(0.16, '#131F33');
    grad.addColorStop(0.5, '#17253B');
    grad.addColorStop(0.84, '#131F33');
    grad.addColorStop(1, '#0B1322');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle brushed longitudinal streaks
    ctx.fillStyle = 'rgba(226, 232, 240, 0.028)';
    for (let x = 0; x < 512; x += 6) {
      ctx.fillRect(x, 0, 2, 512);
    }

    // Horizontal studio console calibration grooves
    for (let y = 0; y < 512; y += 64) {
      ctx.fillStyle = y % 128 === 0 ? 'rgba(0, 230, 255, 0.14)' : 'rgba(148, 163, 184, 0.07)';
      ctx.fillRect(16, y, 480, y % 128 === 0 ? 3 : 1.5);
    }

    // Center-lane subtle audio dB dashes
    ctx.fillStyle = 'rgba(246, 226, 156, 0.11)';
    const laneCenters = [92, 256, 420];
    for (const cx of laneCenters) {
      for (let y = 24; y < 512; y += 128) {
        ctx.fillRect(cx - 18, y, 36, 4);
      }
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1, 18);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createHazardStripeTexture(accentHex: string, darkHex = '#111827'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = darkHex;
    ctx.fillRect(0, 0, 256, 128);

    ctx.fillStyle = accentHex;
    const stripeW = 28;
    for (let x = -128; x < 384; x += stripeW * 2) {
      ctx.beginPath();
      ctx.moveTo(x, 128);
      ctx.lineTo(x + stripeW, 128);
      ctx.lineTo(x + stripeW + 72, 0);
      ctx.lineTo(x + 72, 0);
      ctx.closePath();
      ctx.fill();
    }

    // Top/bottom rim highlights
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.fillRect(0, 0, 256, 6);
    ctx.fillRect(0, 122, 256, 6);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createObstacleSignTexture(blueprint: ObstacleBlueprint): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 512, 192);

    const bgGrad = ctx.createLinearGradient(0, 0, 0, 192);
    bgGrad.addColorStop(0, 'rgba(11, 18, 32, 0.96)');
    bgGrad.addColorStop(1, 'rgba(7, 13, 23, 0.98)');

    // Rounded sign plate
    const r = 24;
    ctx.beginPath();
    ctx.moveTo(r + 8, 8);
    ctx.lineTo(504 - r, 8);
    ctx.quadraticCurveTo(504, 8, 504, 8 + r);
    ctx.lineTo(504, 184 - r);
    ctx.quadraticCurveTo(504, 184, 504 - r, 184);
    ctx.lineTo(r + 8, 184);
    ctx.quadraticCurveTo(8, 184, 8, 184 - r);
    ctx.lineTo(8, 8 + r);
    ctx.quadraticCurveTo(8, 8, r + 8, 8);
    ctx.closePath();

    ctx.fillStyle = bgGrad;
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = blueprint.accentColor;
    ctx.stroke();

    // Top accent bar
    ctx.fillStyle = blueprint.accentColor;
    ctx.fillRect(28, 20, 456, 6);

    // Main label
    ctx.fillStyle = '#F8FAFC';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const fontSize = blueprint.label.length > 13 ? 42 : 52;
    ctx.font = `900 ${fontSize}px 'JetBrains Mono', system-ui, sans-serif`;
    ctx.fillText(blueprint.label, 256, 86);

    // Action cue sublabel
    const cuePrefix =
      blueprint.category === 'low'
        ? '▲ '
        : blueprint.category === 'high'
          ? '▼ '
          : '◀ ▶ ';
    ctx.fillStyle = blueprint.secondaryColor;
    ctx.font = `800 28px 'JetBrains Mono', system-ui, sans-serif`;
    ctx.fillText(`${cuePrefix}${blueprint.sublabel}`, 256, 146);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/* ============================================================================
   3D Grumpy Golden Bird Builder (Behind / Three-Quarter Rear Hero)
   ============================================================================ */

function createBirdRig(): BirdRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // Materials
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xf4b425,
    emissive: 0x3b2200,
    emissiveIntensity: 0.18,
    roughness: 0.42,
    metalness: 0.08,
  });
  const bellyMat = new THREE.MeshStandardMaterial({
    color: 0xffe885,
    roughness: 0.5,
    metalness: 0.04,
  });
  const wingMat = new THREE.MeshStandardMaterial({
    color: 0xe39b18,
    roughness: 0.44,
    metalness: 0.08,
  });
  const crestMat = new THREE.MeshStandardMaterial({
    color: 0xffd54f,
    roughness: 0.36,
    metalness: 0.08,
  });
  const footMat = new THREE.MeshStandardMaterial({
    color: 0xea7a1e,
    roughness: 0.45,
    metalness: 0.05,
  });
  const headbandMat = new THREE.MeshStandardMaterial({
    color: 0xf6e29c,
    emissive: 0x6b5114,
    emissiveIntensity: 0.22,
    roughness: 0.22,
    metalness: 0.86,
  });
  const earcupMat = new THREE.MeshStandardMaterial({
    color: 0x162235,
    roughness: 0.32,
    metalness: 0.55,
  });
  const headphoneGlowMat = new THREE.MeshStandardMaterial({
    color: 0x00e6ff,
    emissive: 0x00e6ff,
    emissiveIntensity: 1.6,
    roughness: 0.2,
    metalness: 0.2,
  });
  const beakMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    roughness: 0.35,
    metalness: 0.1,
  });
  const browMat = new THREE.MeshStandardMaterial({
    color: 0x451a03,
    roughness: 0.6,
  });

  // 1. Plump golden feathered body
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.64, 22, 16), bodyMat);
  torso.scale.set(1.04, 1.06, 1.12);
  torso.position.set(0, 0.94, 0);
  torso.castShadow = true;
  bodyGroup.add(torso);

  // Warm cream belly/back highlight
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.48, 16, 12), bellyMat);
  belly.scale.set(0.95, 0.92, 0.9);
  belly.position.set(0, 0.84, -0.22);
  bodyGroup.add(belly);

  // 2. Head nestled cleanly atop torso
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.47, 20, 16), bodyMat);
  head.position.set(0, 1.62, -0.08);
  head.castShadow = true;
  bodyGroup.add(head);

  // Front beak & grumpy eyebrows (visible when banking left/right!)
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.34, 10), beakMat);
  beak.rotation.x = -Math.PI / 2;
  beak.position.set(0, 1.56, -0.62);
  bodyGroup.add(beak);

  const browL = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.055, 0.06), browMat);
  browL.position.set(-0.15, 1.74, -0.5);
  browL.rotation.z = -0.24;
  bodyGroup.add(browL);
  const browR = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.055, 0.06), browMat);
  browR.position.set(0.15, 1.74, -0.5);
  browR.rotation.z = 0.24;
  bodyGroup.add(browR);

  // 3. Spiky yellow head crest (iconic silhouette from behind!)
  const crestConfigs = [
    { x: 0, y: 2.14, z: -0.06, rx: 0.22, rz: 0, r: 0.11, h: 0.34 },
    { x: -0.14, y: 2.08, z: 0.02, rx: 0.32, rz: 0.32, r: 0.09, h: 0.28 },
    { x: 0.14, y: 2.08, z: 0.02, rx: 0.32, rz: -0.32, r: 0.09, h: 0.28 },
    { x: 0, y: 2.04, z: 0.14, rx: 0.55, rz: 0, r: 0.085, h: 0.25 },
  ];
  crestConfigs.forEach((c) => {
    const spike = new THREE.Mesh(new THREE.ConeGeometry(c.r, c.h, 8), crestMat);
    spike.position.set(c.x, c.y, c.z);
    spike.rotation.set(c.rx, 0, c.rz);
    bodyGroup.add(spike);
  });

  // 4. Oversized Champagne-Gold Studio Headphones (super recognizable from behind!)
  const headband = new THREE.Mesh(
    new THREE.TorusGeometry(0.57, 0.068, 12, 28, Math.PI * 1.06),
    headbandMat,
  );
  headband.position.set(0, 1.66, -0.05);
  headband.rotation.z = -0.09;
  bodyGroup.add(headband);

  const cupGeo = new THREE.CylinderGeometry(0.26, 0.29, 0.2, 20);
  const ringGeo = new THREE.TorusGeometry(0.22, 0.03, 10, 24);
  const padGeo = new THREE.TorusGeometry(0.24, 0.065, 10, 20);

  [-1, 1].forEach((side) => {
    const cupGroup = new THREE.Group();
    cupGroup.position.set(side * 0.56, 1.62, -0.05);

    const cup = new THREE.Mesh(cupGeo, earcupMat);
    cup.rotation.z = Math.PI / 2;
    cup.castShadow = true;
    cupGroup.add(cup);

    const pad = new THREE.Mesh(padGeo, browMat);
    pad.rotation.y = Math.PI / 2;
    pad.position.x = -side * 0.08;
    cupGroup.add(pad);

    const ledRing = new THREE.Mesh(ringGeo, headphoneGlowMat);
    ledRing.rotation.y = Math.PI / 2;
    ledRing.position.x = side * 0.105;
    cupGroup.add(ledRing);

    // Metallic champagne-gold cap button on outer cup
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.05, 16), headbandMat);
    cap.rotation.z = Math.PI / 2;
    cap.position.x = side * 0.11;
    cupGroup.add(cap);

    bodyGroup.add(cupGroup);
  });

  // 5. Fanned Tail Feathers (sticking out toward camera +Z, bobbing while running!)
  const tailGroup = new THREE.Group();
  tailGroup.position.set(0, 0.88, 0.64);
  const tailAngles = [-0.46, -0.23, 0, 0.23, 0.46];
  tailAngles.forEach((angle, idx) => {
    const feather = new THREE.Mesh(
      new THREE.ConeGeometry(0.13, 0.52 + (idx === 2 ? 0.1 : 0), 7),
      idx % 2 === 0 ? wingMat : crestMat,
    );
    feather.scale.set(1, 1, 0.42);
    feather.rotation.x = Math.PI * 0.38;
    feather.rotation.z = angle;
    feather.position.set(Math.sin(angle) * 0.18, 0.05, 0.16);
    tailGroup.add(feather);
  });
  bodyGroup.add(tailGroup);

  // 6. Sculpted Left & Right Wings (spread and flap when jumping!)
  const leftWing = new THREE.Group();
  leftWing.position.set(-0.62, 1.06, -0.02);
  const leftWingMesh = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 10), wingMat);
  leftWingMesh.scale.set(0.32, 0.88, 1.25);
  leftWingMesh.position.set(-0.12, -0.14, 0.04);
  leftWingMesh.castShadow = true;
  leftWing.add(leftWingMesh);
  bodyGroup.add(leftWing);

  const rightWing = new THREE.Group();
  rightWing.position.set(0.62, 1.06, -0.02);
  const rightWingMesh = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 10), wingMat);
  rightWingMesh.scale.set(0.32, 0.88, 1.25);
  rightWingMesh.position.set(0.12, -0.14, 0.04);
  rightWingMesh.castShadow = true;
  rightWing.add(rightWingMesh);
  bodyGroup.add(rightWing);

  // 7. Animated Orange Running Feet
  const buildLeg = (sideX: number): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(sideX, 0.42, 0.04);

    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.055, 0.38, 10), footMat);
    shin.position.y = -0.18;
    leg.add(shin);

    // 3-toe foot
    [-0.25, 0, 0.25].forEach((toeAngle) => {
      const toe = new THREE.Mesh(new THREE.ConeGeometry(0.052, 0.24, 7), footMat);
      toe.rotation.x = -Math.PI / 2;
      toe.rotation.z = toeAngle;
      toe.position.set(Math.sin(toeAngle) * 0.07, -0.37, -0.12);
      leg.add(toe);
    });

    return leg;
  };

  const leftLeg = buildLeg(-0.24);
  const rightLeg = buildLeg(0.24);
  root.add(leftLeg);
  root.add(rightLeg);

  // 8. Radiant Champagne-Gold CEO Bypass Halo Ring + Dynamic Light
  const haloRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.18, 0.055, 12, 36),
    new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xf6e29c,
      emissiveIntensity: 2.2,
      roughness: 0.15,
      metalness: 0.8,
      transparent: true,
      opacity: 0.9,
    }),
  );
  haloRing.position.set(0, 1.15, 0);
  haloRing.rotation.x = Math.PI / 2.2;
  haloRing.visible = false;
  root.add(haloRing);

  const bypassLight = new THREE.PointLight(0xf6e29c, 0, 14, 1.6);
  bypassLight.position.set(0, 1.6, 0.4);
  root.add(bypassLight);

  // 9. Soft Contact Shadow Disc on Track
  const shadowDisc = new THREE.Mesh(
    new THREE.CircleGeometry(0.86, 20),
    new THREE.MeshBasicMaterial({
      color: 0x020612,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    }),
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.set(0, 0.025, 0);

  return {
    root,
    bodyGroup,
    leftWing,
    rightWing,
    leftLeg,
    rightLeg,
    tailGroup,
    haloRing,
    bypassLight,
    shadowDisc,
    bodyMat,
    headphoneGlowMat,
  };
}

/* ============================================================================
   3D Obstacle & Collectible Builders
   ============================================================================ */

function createObstacleMesh(
  blueprint: ObstacleBlueprint,
  signCache: Map<string, THREE.CanvasTexture>,
  hazardCache: Map<string, THREE.CanvasTexture>,
): THREE.Group {
  const group = new THREE.Group();
  const accentColor = new THREE.Color(blueprint.accentColor);

  let signTex = signCache.get(blueprint.kind);
  if (!signTex) {
    signTex = createObstacleSignTexture(blueprint);
    signCache.set(blueprint.kind, signTex);
  }

  let hazardTex = hazardCache.get(blueprint.accentColor);
  if (!hazardTex) {
    hazardTex = createHazardStripeTexture(blueprint.accentColor);
    hazardCache.set(blueprint.accentColor, hazardTex);
  }

  const signMat = new THREE.MeshBasicMaterial({
    map: signTex,
    transparent: true,
  });

  if (blueprint.category === 'low') {
    // Low Jumpable Barrier (amber/orange roadblock)
    const barMat = new THREE.MeshStandardMaterial({
      map: hazardTex,
      roughness: 0.42,
      metalness: 0.25,
      emissive: accentColor,
      emissiveIntensity: 0.22,
    });
    const baseBlock = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.88, 0.68), barMat);
    baseBlock.position.y = 0.44;
    baseBlock.castShadow = true;
    baseBlock.receiveShadow = true;
    group.add(baseBlock);

    // Glowing top hazard rail
    const railMat = new THREE.MeshStandardMaterial({
      color: accentColor,
      emissive: accentColor,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(2.32, 0.1, 0.72), railMat);
    topRail.position.y = 0.93;
    group.add(topRail);

    // Readable floating sign right above the barrier
    const signPlane = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.82), signMat);
    signPlane.position.set(0, 1.46, 0.24);
    group.add(signPlane);
  } else if (blueprint.category === 'high') {
    // High Overhead Arch / Laser Beam (clear gap underneath to SLIDE UNDER!)
    const postMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.35,
      metalness: 0.72,
    });
    [-1.08, 1.08].forEach((px) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.85, 0.45), postMat);
      post.position.set(px, 1.425, 0);
      post.castShadow = true;
      group.add(post);
    });

    // Thick overhead holographic beam (y = 1.32 .. 2.75 -> clear 1.32m slide gap underneath!)
    const beamMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      emissive: accentColor,
      emissiveIntensity: 0.45,
      roughness: 0.28,
      metalness: 0.5,
    });
    const header = new THREE.Mesh(new THREE.BoxGeometry(2.38, 1.24, 0.56), beamMat);
    header.position.y = 2.1;
    header.castShadow = true;
    group.add(header);

    // Bright laser underside bar so clearance is unmistakable
    const laserMat = new THREE.MeshStandardMaterial({
      color: accentColor,
      emissive: accentColor,
      emissiveIntensity: 2.1,
      roughness: 0.15,
    });
    const laserBar = new THREE.Mesh(new THREE.BoxGeometry(2.32, 0.14, 0.34), laserMat);
    laserBar.position.y = 1.42;
    group.add(laserBar);

    const signPlane = new THREE.Mesh(new THREE.PlaneGeometry(2.32, 0.9), signMat);
    signPlane.position.set(0, 2.1, 0.31);
    group.add(signPlane);
  } else {
    // Tall Full-Lane Wall / Monolith (MUST CHANGE LANE!)
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x141b2d,
      roughness: 0.4,
      metalness: 0.55,
      emissive: accentColor,
      emissiveIntensity: 0.18,
    });
    const monolith = new THREE.Mesh(new THREE.BoxGeometry(2.26, 3.35, 1.05), wallMat);
    monolith.position.y = 1.675;
    monolith.castShadow = true;
    monolith.receiveShadow = true;
    group.add(monolith);

    // Hazard stripe base & crown bands
    const bandMat = new THREE.MeshStandardMaterial({
      map: hazardTex,
      emissive: accentColor,
      emissiveIntensity: 0.35,
      roughness: 0.35,
    });
    const baseBand = new THREE.Mesh(new THREE.BoxGeometry(2.32, 0.42, 1.09), bandMat);
    baseBand.position.y = 0.24;
    group.add(baseBand);

    const topBand = new THREE.Mesh(new THREE.BoxGeometry(2.32, 0.34, 1.09), bandMat);
    topBand.position.y = 3.2;
    group.add(topBand);

    // Glowing vertical edge beacons
    const edgeMat = new THREE.MeshStandardMaterial({
      color: accentColor,
      emissive: accentColor,
      emissiveIntensity: 1.7,
    });
    [-1.13, 1.13].forEach((ex) => {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 3.3, 0.14), edgeMat);
      strip.position.set(ex, 1.68, 0.5);
      group.add(strip);
    });

    const signPlane = new THREE.Mesh(new THREE.PlaneGeometry(2.24, 0.92), signMat);
    signPlane.position.set(0, 1.92, 0.56);
    group.add(signPlane);
  }

  return group;
}

function createCollectibleMesh(kind: CollectibleKind): THREE.Group {
  const group = new THREE.Group();

  if (kind === 'poc') {
    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.42, 0),
      new THREE.MeshStandardMaterial({
        color: 0x00e6ff,
        emissive: 0x00e6ff,
        emissiveIntensity: 1.3,
        roughness: 0.15,
        metalness: 0.35,
      }),
    );
    group.add(crystal);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.56, 0.032, 8, 22),
      new THREE.MeshBasicMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0.65,
      }),
    );
    ring.rotation.x = Math.PI / 3;
    group.add(ring);
  } else if (kind === 'un_passo') {
    const coin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.42, 0.12, 22),
      new THREE.MeshStandardMaterial({
        color: 0xf5c451,
        emissive: 0xd97706,
        emissiveIntensity: 0.65,
        roughness: 0.2,
        metalness: 0.85,
      }),
    );
    coin.rotation.x = Math.PI / 2;
    group.add(coin);

    const innerStar = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.22, 0),
      new THREE.MeshBasicMaterial({ color: 0xfef9c3 }),
    );
    group.add(innerStar);
  } else {
    // Rare glowing gold star "CEO BYPASS"
    const core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.48, 0),
      new THREE.MeshStandardMaterial({
        color: 0xfef08a,
        emissive: 0xf59e0b,
        emissiveIntensity: 1.85,
        roughness: 0.12,
        metalness: 0.9,
      }),
    );
    group.add(core);

    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xf6e29c,
      transparent: true,
      opacity: 0.88,
    });
    const ringA = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.045, 10, 28), haloMat);
    const ringB = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.045, 10, 28), haloMat);
    ringB.rotation.x = Math.PI / 2;
    group.add(ringA, ringB);

    // Subtle vertical golden beacon beam so players spot CEO Bypass early
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.36, 4.6, 12, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xf6e29c,
        transparent: true,
        opacity: 0.18,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    beam.position.y = 1.6;
    group.add(beam);
  }

  return group;
}

function disposeObject3D(root: THREE.Object3D, preserveTextures?: Set<THREE.Texture>): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
      obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((mat) => {
        if (!mat) return;
        const stdMat = mat as THREE.MeshStandardMaterial;
        if (stdMat.map && (!preserveTextures || !preserveTextures.has(stdMat.map))) {
          stdMat.map.dispose();
        }
        mat.dispose();
      });
    }
  });
}

/* ============================================================================
   Main Component: SmorzaUseiView (3D Behind-the-Bird 5-Level Endless Runner)
   ============================================================================ */

export function SmorzaUseiView() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const sfxRef = useRef<SmorzaRunnerSfx | null>(null);

  const [phase, setPhase] = useState<GamePhase>('ready');

  // Background MP3 (public/audio/games/smorza-usei.mp3): loop, paused with the game pause.
  useEffect(() => {
    startGameMusic('smorza-usei');
    return () => stopGameMusic();
  }, []);
  useEffect(() => {
    setGameMusicPaused(phase === 'paused');
  }, [phase]);
  const [globalMuted, setGlobalMuted] = useState<boolean>(() => isGlobalAudioMuted());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPseudoFullscreen, setIsPseudoFullscreen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [slidePressedUi, setSlidePressedUi] = useState(false);
  const [toasts, setToasts] = useState<FloatingToast[]>([]);
  const [levelBanner, setLevelBanner] = useState<LevelBannerState | null>(null);
  const [gameOverQuote, setGameOverQuote] = useState<SmorzaQuoteItem>(
    () => SMORZA_GAMEOVER_QUOTES[0],
  );

  const [hud, setHud] = useState<HudSnapshot>(() => ({
    score: 0,
    best: loadBestScore(),
    distance: 0,
    level: 1,
    levelName: SMORZA_LEVELS[0].name,
    levelAccent: SMORZA_LEVELS[0].accentHex,
    levelProgress: 0,
    scoreMultiplier: 1,
    combo: 0,
    bypassRemaining: 0,
    smashedCount: 0,
    isNewBest: false,
    powers: [],
    streakMult: 1,
    streakName: '',
    comboFrac: 0,
    bossRow: 0,
    bossTotal: 0,
  }));
  const [bigToast, setBigToast] = useState<BigToastState | null>(null);
  const flashRef = useRef<HTMLDivElement | null>(null);
  const bigToastTimerRef = useRef<number | null>(null);

  const mutedRef = useRef(globalMuted);
  mutedRef.current = globalMuted;

  const reducedMotionRef = useRef(false);
  const toastIdRef = useRef(1);
  const bannerTimeoutRef = useRef<number | null>(null);
  const pointerStartRef = useRef<{ x: number; y: number; time: number; handled: boolean } | null>(
    null,
  );

  // Three.js scene references
  const threeRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    fog: THREE.FogExp2;
    trackTexture: THREE.CanvasTexture;
    dividerMat: THREE.MeshStandardMaterial;
    railMat: THREE.MeshStandardMaterial;
    eqCapMat: THREE.MeshStandardMaterial;
    rimLight: THREE.DirectionalLight;
    bird: BirdRig;
    chevrons: THREE.Mesh[];
    eqPillars: EqPillar[];
    particles: Particle3D[];
    signCache: Map<string, THREE.CanvasTexture>;
    hazardCache: Map<string, THREE.CanvasTexture>;
    preservedTextures: Set<THREE.Texture>;
    qualityMonitor: AdaptiveQualityMonitor;
    fx: SceneFx;
  } | null>(null);

  // Mutable 60fps simulation state
  const simRef = useRef({
    phase: 'ready' as GamePhase,
    time: 0,
    speed: SMORZA_LEVELS[0].baseSpeed,
    score: 0,
    best: loadBestScore(),
    distance: 0,
    level: 1,
    combo: 0,
    comboTimer: 0,
    smashedCount: 0,
    isNewBest: false,
    gameOverAtMs: 0,

    // Bird physics
    targetLane: 0 as LaneIndex,
    birdX: 0,
    birdY: 0,
    birdVy: 0,
    onGround: true,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    slideHeld: false,
    slideTimer: 0,
    slideBlend: 0,
    runPhase: 0,
    wingFlapPhase: 0,
    bankAngle: 0,

    // Power-ups (CEO Bypass, PoC Shield, FIFO Magnet, Low-pass, +6 dB, THE DROP) + boss waves
    powers: createPowerState(),
    powerBlend: createPowerState(),
    boss: createBossState(),
    bossRows: [] as Array<{ z: number; done: boolean }>,
    bossPending: false,
    powerNextAt: 200,
    invuln: 0,
    hitstop: 0,
    lastTier: 0,
    dustAcc: 0,
    bypassBlend: 0,
    bypassCooldown: 12,
    bypassTrailAcc: 0,

    // Spawners & entities
    nextEntityId: 1,
    spawnTimer: 1.0,
    obstacles: [] as ObstacleEntity[],
    collectibles: [] as CollectibleEntity[],

    // Camera shake & HUD throttle
    shakeTime: 0,
    shakeIntensity: 0,
    hudSyncTimer: 0,
  });

  const pushToast = useCallback((text: string, color: string) => {
    const id = toastIdRef.current++;
    setToasts((prev) => [...prev.slice(-3), { id, text, color }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 950);
  }, []);

  const showBigToast = useCallback((text: string, sub: string, color: string) => {
    const id = toastIdRef.current++;
    setBigToast({ id, text, sub, color });
    if (bigToastTimerRef.current !== null) window.clearTimeout(bigToastTimerRef.current);
    bigToastTimerRef.current = window.setTimeout(() => {
      setBigToast(null);
      bigToastTimerRef.current = null;
    }, 1400);
  }, []);

  /** Full-screen colour flash (Web Animations API: no React re-render). */
  const screenFlash = useCallback((color: string, peak = 0.38, ms = 380) => {
    const el = flashRef.current;
    if (!el || reducedMotionRef.current || typeof el.animate !== 'function') return;
    el.style.background = `radial-gradient(circle at 50% 55%, transparent 25%, ${color} 130%)`;
    el.animate([{ opacity: peak }, { opacity: 0 }], { duration: ms, easing: 'ease-out' });
  }, []);

  const showLevelBanner = useCallback((cfg: SmorzaLevelConfig) => {
    if (bannerTimeoutRef.current !== null) {
      window.clearTimeout(bannerTimeoutRef.current);
    }
    setLevelBanner({
      level: cfg.level,
      name: cfg.name,
      subtitle: cfg.bannerSubtitle,
      accent: cfg.accentHex,
    });
    bannerTimeoutRef.current = window.setTimeout(() => {
      setLevelBanner(null);
      bannerTimeoutRef.current = null;
    }, 2700);
  }, []);

  const spawnParticles3D = useCallback(
    (
      x: number,
      y: number,
      z: number,
      count: number,
      colorHex: number,
      speedScale = 1,
      scale = 0.16,
    ) => {
      const ctx3d = threeRef.current;
      if (!ctx3d) return;
      const profile = ctx3d.qualityMonitor.getProfile();
      const motionMult = reducedMotionRef.current ? 0.35 : 1;
      const actualCount = Math.max(2, Math.round(count * profile.particleScale * motionMult));

      let spawned = 0;
      for (let i = 0; i < ctx3d.particles.length && spawned < actualCount; i += 1) {
        const p = ctx3d.particles[i];
        if (p.active) continue;

        p.active = true;
        p.mesh.visible = true;
        p.mesh.position.set(x, y, z);
        const mat = p.mesh.material as THREE.MeshBasicMaterial;
        mat.color.setHex(colorHex);
        mat.opacity = 1;

        const angle = Math.random() * Math.PI * 2;
        const spread = (2.2 + Math.random() * 5.2) * speedScale;
        p.vx = Math.cos(angle) * spread;
        p.vy = (2.4 + Math.random() * 5.6) * speedScale;
        p.vz = (Math.sin(angle) * spread) + 3.5;
        p.vRotX = (Math.random() - 0.5) * 12;
        p.vRotY = (Math.random() - 0.5) * 12;
        p.maxLife = 0.32 + Math.random() * 0.34;
        p.life = p.maxLife;
        p.baseScale = scale * (0.7 + Math.random() * 0.65);
        p.mesh.scale.setScalar(p.baseScale);
        spawned += 1;
      }
    },
    [],
  );

  const clearDynamicEntities = useCallback(() => {
    const ctx3d = threeRef.current;
    const s = simRef.current;
    if (ctx3d) {
      s.obstacles.forEach((o) => {
        ctx3d.scene.remove(o.mesh);
        disposeObject3D(o.mesh, ctx3d.preservedTextures);
      });
      s.collectibles.forEach((c) => {
        ctx3d.scene.remove(c.mesh);
        disposeObject3D(c.mesh, ctx3d.preservedTextures);
      });
      ctx3d.particles.forEach((p) => {
        p.active = false;
        p.mesh.visible = false;
      });
    }
    s.obstacles = [];
    s.collectibles = [];
  }, []);

  const syncHudNow = useCallback(() => {
    const s = simRef.current;
    const lvl = getLevelForDistance(s.distance);
    const levelProgress =
      lvl.nextDistance === null
        ? 1
        : Math.max(
            0,
            Math.min(1, (s.distance - lvl.startDistance) / (lvl.nextDistance - lvl.startDistance)),
          );
    setHud({
      score: Math.floor(s.score),
      best: Math.floor(s.best),
      distance: Math.floor(s.distance),
      level: lvl.level,
      levelName: lvl.name,
      levelAccent: lvl.accentHex,
      levelProgress,
      scoreMultiplier: lvl.scoreMultiplier,
      combo: s.combo,
      bypassRemaining: s.powers.bypass,
      smashedCount: s.smashedCount,
      isNewBest: s.isNewBest,
      powers: activeList(s.powers),
      streakMult: streakTier(s.combo).mult,
      streakName: streakTier(s.combo).name,
      comboFrac: s.combo > 0 ? Math.max(0, Math.min(1, s.comboTimer / COMBO_WINDOW_SEC)) : 0,
      bossRow: s.boss.rowsCleared,
      bossTotal: s.boss.active ? s.boss.rowsTotal : 0,
    });
  }, []);

  const startNewRun = useCallback(() => {
    clearDynamicEntities();
    const s = simRef.current;
    const firstLevel = SMORZA_LEVELS[0];

    s.phase = 'playing';
    s.speed = firstLevel.baseSpeed;
    s.score = 0;
    s.distance = 0;
    s.level = 1;
    s.combo = 0;
    s.comboTimer = 0;
    s.smashedCount = 0;
    s.isNewBest = false;
    s.targetLane = 0;
    s.birdX = 0;
    s.birdY = 0;
    s.birdVy = 0;
    s.onGround = true;
    s.coyoteTimer = COYOTE_TIME_SEC;
    s.jumpBufferTimer = 0;
    s.slideHeld = false;
    s.slideTimer = 0;
    s.slideBlend = 0;
    s.bankAngle = 0;
    resetPowerState(s.powers);
    resetPowerState(s.powerBlend);
    resetBoss(s.boss);
    s.bossRows = [];
    s.bossPending = false;
    s.powerNextAt = nextPowerDistance(0, Math.random) - 60;
    s.invuln = 0;
    s.hitstop = 0;
    s.lastTier = 0;
    s.bypassBlend = 0;
    s.bypassCooldown = 11 + Math.random() * 4;
    s.spawnTimer = 0.85;
    s.shakeTime = 0;

    setSlidePressedUi(false);
    setPhase('playing');
    syncHudNow();
    showLevelBanner(firstLevel);
    sfxRef.current?.playJump(mutedRef.current);
  }, [clearDynamicEntities, showLevelBanner, syncHudNow]);

  const togglePause = useCallback(() => {
    const s = simRef.current;
    if (s.phase === 'playing') {
      s.phase = 'paused';
      setPhase('paused');
    } else if (s.phase === 'paused') {
      s.phase = 'playing';
      setPhase('playing');
    }
  }, []);

  const moveLane = useCallback(
    (delta: -1 | 1) => {
      const s = simRef.current;
      if (s.phase !== 'playing') return;
      const next = Math.max(-1, Math.min(1, s.targetLane + delta)) as LaneIndex;
      if (next !== s.targetLane) {
        s.targetLane = next;
        sfxRef.current?.playLaneSwitch(mutedRef.current, delta);
        spawnParticles3D(s.birdX, s.birdY + 0.5, 0.2, 5, 0x00e6ff, 0.55, 0.11);
      }
    },
    [spawnParticles3D],
  );

  const triggerJump = useCallback(() => {
    const s = simRef.current;
    if (s.phase === 'ready') return; // the run starts only from the START button
    if (s.phase === 'gameover') {
      if (performance.now() - s.gameOverAtMs > 340) {
        startNewRun();
      }
      return;
    }
    if (s.phase !== 'playing') return;

    if (s.onGround || s.coyoteTimer > 0) {
      s.birdVy = JUMP_VELOCITY;
      s.onGround = false;
      s.coyoteTimer = 0;
      s.jumpBufferTimer = 0;
      s.slideTimer = 0;
      s.slideHeld = false;
      setSlidePressedUi(false);
      s.wingFlapPhase = 0;
      sfxRef.current?.playJump(mutedRef.current);
      spawnParticles3D(s.birdX, 0.2, 0.25, 9, 0xfde68a, 0.85, 0.14);
    } else {
      s.jumpBufferTimer = JUMP_BUFFER_SEC;
    }
  }, [spawnParticles3D, startNewRun]);

  const triggerSlide = useCallback(
    (held: boolean) => {
      const s = simRef.current;
      if (s.phase !== 'playing') {
        s.slideHeld = false;
        setSlidePressedUi(false);
        return;
      }
      s.slideHeld = held;
      setSlidePressedUi(held);
      if (held) {
        s.slideTimer = Math.max(s.slideTimer, SLIDE_DURATION_SEC);
        sfxRef.current?.playSlide(mutedRef.current);
        if (!s.onGround && s.birdVy > FAST_FALL_VELOCITY) {
          s.birdVy = FAST_FALL_VELOCITY;
        }
        spawnParticles3D(s.birdX, 0.22, 0.4, 7, 0xf6e29c, 0.7, 0.11);
      }
    },
    [spawnParticles3D],
  );

  const triggerTimedSlide = useCallback(() => {
    const s = simRef.current;
    if (s.phase !== 'playing') return;
    s.slideTimer = SLIDE_DURATION_SEC;
    sfxRef.current?.playSlide(mutedRef.current);
    if (!s.onGround && s.birdVy > FAST_FALL_VELOCITY) {
      s.birdVy = FAST_FALL_VELOCITY;
    }
    spawnParticles3D(s.birdX, 0.22, 0.4, 7, 0xf6e29c, 0.7, 0.11);
  }, [spawnParticles3D]);

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;

    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => setIsPseudoFullscreen(false));
      return;
    }
    if (isPseudoFullscreen) {
      setIsPseudoFullscreen(false);
      return;
    }
    if (typeof el.requestFullscreen === 'function') {
      void el.requestFullscreen().catch(() => setIsPseudoFullscreen(true));
    } else {
      setIsPseudoFullscreen(true);
    }
  }, [isPseudoFullscreen]);

  // Audio mute subscription, SFX lifecycle, reduced-motion listener, fullscreen listener
  useEffect(() => {
    const unsub = subscribeGlobalAudioMuted((m) => setGlobalMuted(m));
    const sfx = new SmorzaRunnerSfx();
    sfxRef.current = sfx;

    const onFsChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (!active) setIsPseudoFullscreen(false);
    };
    document.addEventListener('fullscreenchange', onFsChange);

    let cleanupMq: (() => void) | undefined;
    if (typeof window !== 'undefined' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      reducedMotionRef.current = mq.matches;
      const onChange = (e: MediaQueryListEvent) => {
        reducedMotionRef.current = e.matches;
      };
      mq.addEventListener('change', onChange);
      cleanupMq = () => mq.removeEventListener('change', onChange);
    }

    return () => {
      unsub();
      document.removeEventListener('fullscreenchange', onFsChange);
      cleanupMq?.();
      if (bannerTimeoutRef.current !== null) {
        window.clearTimeout(bannerTimeoutRef.current);
      }
      if (bigToastTimerRef.current !== null) {
        window.clearTimeout(bigToastTimerRef.current);
      }
      sfx.dispose();
      sfxRef.current = null;
    };
  }, []);

  // Keyboard controls
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (simRef.current.phase === 'ready') {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          startNewRun();
        }
        return;
      }
      if (e.repeat && (e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.code === 'KeyA' || e.code === 'KeyD')) {
        return;
      }
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        e.preventDefault();
        moveLane(-1);
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        e.preventDefault();
        moveLane(1);
      } else if (e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'Space') {
        e.preventDefault();
        triggerJump();
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        e.preventDefault();
        triggerSlide(true);
      } else if (e.code === 'KeyP' || e.code === 'Escape') {
        if (simRef.current.phase === 'playing' || simRef.current.phase === 'paused') {
          e.preventDefault();
          togglePause();
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        triggerSlide(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [moveLane, startNewRun, togglePause, triggerJump, triggerSlide]);

  // Three.js Scene Setup + 60fps Game Loop + Full Disposal
  useEffect(() => {
    const host = stageRef.current;
    if (!host) return;

    const qualityMonitor = new AdaptiveQualityMonitor();
    const initialProfile = qualityMonitor.getProfile();

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070d17);
    const fog = new THREE.FogExp2(0x070d17, 0.0138);
    scene.fog = fog;

    const width = Math.max(320, host.clientWidth);
    const height = Math.max(240, host.clientHeight);
    const camera = new THREE.PerspectiveCamera(58, width / height, 0.2, 165);
    camera.position.set(0, 3.85, 6.4);
    camera.lookAt(0, 1.35, -14);

    const renderer = new THREE.WebGLRenderer({
      antialias: initialProfile.tier !== 'low',
      powerPreference: 'high-performance',
      alpha: false,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, initialProfile.dprCap));
    renderer.setSize(width, height, false);
    renderer.shadowMap.enabled = initialProfile.tier !== 'low';
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.domElement.style.position = 'absolute';
    renderer.domElement.style.inset = '0';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    host.appendChild(renderer.domElement);

    // Studio Lighting (Hemisphere + Warm Key + Cyan/Gold Rim)
    const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x0b1220, 0.95);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4d6, 1.4);
    keyLight.position.set(7, 14, 9);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 48;
    keyLight.shadow.camera.left = -10;
    keyLight.shadow.camera.right = 10;
    keyLight.shadow.camera.top = 14;
    keyLight.shadow.camera.bottom = -14;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x00e6ff, 1.0);
    rimLight.position.set(-9, 6, -16);
    scene.add(rimLight);

    // 1. 3-Lane Brushed-Metal Audio Highway Deck
    const trackTexture = createTrackTexture();
    const trackMat = new THREE.MeshStandardMaterial({
      map: trackTexture,
      roughness: 0.55,
      metalness: 0.45,
    });
    const trackMesh = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 165), trackMat);
    trackMesh.rotation.x = -Math.PI / 2;
    trackMesh.position.set(0, 0, -68);
    trackMesh.receiveShadow = true;
    scene.add(trackMesh);

    // Sub-deck dark floor extending outward under equalizer monoliths
    const abyssFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(70, 165),
      new THREE.MeshBasicMaterial({ color: 0x050912 }),
    );
    abyssFloor.rotation.x = -Math.PI / 2;
    abyssFloor.position.set(0, -0.06, -68);
    scene.add(abyssFloor);

    // Glowing Lane Dividers (between lane -1, 0, +1)
    const dividerMat = new THREE.MeshStandardMaterial({
      color: 0x00e6ff,
      emissive: 0x00e6ff,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });
    [-LANE_WIDTH / 2, LANE_WIDTH / 2].forEach((dx) => {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.03, 165), dividerMat);
      strip.position.set(dx, 0.018, -68);
      scene.add(strip);
    });

    // Outer Studio Guardrails
    const railBaseMat = new THREE.MeshStandardMaterial({
      color: 0x162235,
      roughness: 0.4,
      metalness: 0.72,
    });
    const railMat = new THREE.MeshStandardMaterial({
      color: 0xf5c451,
      emissive: 0xf5c451,
      emissiveIntensity: 1.25,
      roughness: 0.22,
    });
    [-4.65, 4.65].forEach((rx) => {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.28, 165), railBaseMat);
      curb.position.set(rx, 0.14, -68);
      scene.add(curb);

      const glowStrip = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.07, 165), railMat);
      glowStrip.position.set(rx, 0.31, -68);
      scene.add(glowStrip);
    });

    // 2. Scrolling Distance Chevrons on Track
    const chevrons: THREE.Mesh[] = [];
    const chevronGeo = new THREE.BoxGeometry(1.15, 0.02, 0.24);
    const chevronMat = new THREE.MeshBasicMaterial({
      color: 0x00e6ff,
      transparent: true,
      opacity: 0.26,
    });
    for (let i = 0; i < 16; i += 1) {
      const chev = new THREE.Mesh(chevronGeo, chevronMat);
      chev.position.set(0, 0.02, -i * 8.5);
      scene.add(chev);
      chevrons.push(chev);
    }

    // 3. Animated 3D Audio Equalizer Monoliths along both sides of the highway
    const eqPillars: EqPillar[] = [];
    const eqBodyMat = new THREE.MeshStandardMaterial({
      color: 0x0f1a2d,
      roughness: 0.48,
      metalness: 0.52,
    });
    const eqCapMat = new THREE.MeshStandardMaterial({
      color: 0x00e6ff,
      emissive: 0x00e6ff,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });
    const eqBoxGeo = new THREE.BoxGeometry(1.35, 1, 1.35);
    const eqCapGeo = new THREE.BoxGeometry(1.42, 0.24, 1.42);

    for (let i = 0; i < 14; i += 1) {
      const zPos = -i * 9.5;
      [-1, 1].forEach((side) => {
        const xPos = side * (6.6 + (i % 2) * 1.9);
        const body = new THREE.Mesh(eqBoxGeo, eqBodyMat);
        body.position.set(xPos, 2.5, zPos);
        scene.add(body);

        const cap = new THREE.Mesh(eqCapGeo, eqCapMat);
        cap.position.set(xPos, 5.1, zPos);
        scene.add(cap);

        eqPillars.push({
          mesh: body,
          cap,
          baseX: xPos,
          phase: i * 0.65 + (side > 0 ? 1.7 : 0),
          rowOffset: i,
        });
      });
    }

    // 4. Ambient Studio Star / Bokeh Motes
    const starCount = 140;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i += 1) {
      starPositions[i * 3] = (Math.random() - 0.5) * 62;
      starPositions[i * 3 + 1] = 4 + Math.random() * 24;
      starPositions[i * 3 + 2] = -10 - Math.random() * 120;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const starPoints = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({
        color: 0xf6e29c,
        size: 0.24,
        transparent: true,
        opacity: 0.55,
      }),
    );
    scene.add(starPoints);

    // 5. 3D Grumpy Golden Bird Hero
    const bird = createBirdRig();
    scene.add(bird.root);
    scene.add(bird.shadowDisc);

    // 6. Pre-allocated 3D Particle Pool
    const particles: Particle3D[] = [];
    const particleGeo = new THREE.OctahedronGeometry(1, 0);
    for (let i = 0; i < PARTICLE_POOL_SIZE; i += 1) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xf6e29c,
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(particleGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      particles.push({
        mesh,
        active: false,
        vx: 0,
        vy: 0,
        vz: 0,
        vRotX: 0,
        vRotY: 0,
        life: 0,
        maxLife: 1,
        baseScale: 0.14,
      });
    }

    const signCache = new Map<string, THREE.CanvasTexture>();
    const hazardCache = new Map<string, THREE.CanvasTexture>();
    const preservedTextures = new Set<THREE.Texture>([trackTexture]);

    const fx = createSceneFx(scene, initialProfile.tier);

    // Test hook (only with localStorage smorzadebug=1): grant power-ups, god mode, force the boss.
    let debugOn = false;
    try {
      debugOn = window.localStorage.getItem('smorzadebug') === '1';
    } catch {
      debugOn = false;
    }
    if (debugOn) {
      (window as unknown as { __smorza?: unknown }).__smorza = {
        grant: (k: PowerKind) => activatePower(simRef.current.powers, k),
        god: (on: boolean) => { simRef.current.invuln = on ? 1e9 : 0; },
        boss: () => { simRef.current.boss.nextAt = 0; },
        jump: (m: number) => { simRef.current.distance += m; },
      };
    }

    threeRef.current = {
      scene,
      camera,
      renderer,
      fog,
      trackTexture,
      dividerMat,
      railMat,
      eqCapMat,
      rimLight,
      bird,
      chevrons,
      eqPillars,
      particles,
      signCache,
      hazardCache,
      preservedTextures,
      qualityMonitor,
      fx,
    };

    const addPickup = (
      kind: CollectibleKind | PickupKind, lane: LaneIndex, y: number, z: number, phase = 0,
    ) => {
      const s = simRef.current;
      const mesh =
        kind === 'poc' || kind === 'un_passo' || kind === 'ceo_bypass'
          ? createCollectibleMesh(kind)
          : createPowerMesh(kind);
      mesh.position.set(LANE_XS[lane], y, z);
      scene.add(mesh);
      s.collectibles.push({
        id: s.nextEntityId++, kind, lane, laneX: LANE_XS[lane], baseY: y, z, phase, mesh, collected: false,
      });
    };

    // Boss wave "SCOPE CREEP": rows of walls with one open lane that moves at most 1 lane per row.
    const spawnBossWave = (lvl: SmorzaLevelConfig) => {
      const s = simRef.current;
      const rows = startBoss(s.boss, Math.random);
      const bp =
        SMORZA_OBSTACLE_BLUEPRINTS.find((b) => b.kind === (lvl.level >= 4 ? 'big_bang' : 'zero_req')) ??
        SMORZA_OBSTACLE_BLUEPRINTS[0];
      rows.forEach((row) => {
        const z = SPAWN_Z - row.zOffset;
        ([-1, 0, 1] as LaneIndex[]).forEach((lane) => {
          if (lane === row.openLane) {
            addPickup(row.zOffset % 2 === 0 ? 'poc' : 'un_passo', lane, 1.0, z, row.zOffset * 0.1);
            return;
          }
          const mesh = createObstacleMesh(bp, signCache, hazardCache);
          const signTex = signCache.get(bp.kind);
          if (signTex) preservedTextures.add(signTex);
          const hazTex = hazardCache.get(bp.accentColor);
          if (hazTex) preservedTextures.add(hazTex);
          mesh.position.set(LANE_XS[lane], 0, z);
          scene.add(mesh);
          s.obstacles.push({
            id: s.nextEntityId++, blueprint: bp, lane, laneX: LANE_XS[lane], z, mesh, smashed: false,
          });
        });
        s.bossRows.push({ z, done: false });
      });
      s.spawnTimer = ((rows.length - 1) * BOSS_ROW_SPACING + 28) / Math.max(18, s.speed);
    };

    // THE DROP: reward after the boss (x3 score + coin snake + flash).
    const triggerDrop = () => {
      const s = simRef.current;
      activatePower(s.powers, 'drop');
      sfxRef.current?.playDrop(mutedRef.current);
      showBigToast(POWER_DEFS.drop.toast, POWER_DEFS.drop.sub, POWER_DEFS.drop.color);
      screenFlash('rgba(255,216,74,0.95)', 0.55, 650);
      s.shakeTime = 0.3;
      s.shakeIntensity = 0.3;
      fx.ring(s.birdX, 1.2, 0.5, 0xffd84a, 9);
      spawnParticles3D(s.birdX, s.birdY + 1.2, 0, 30, 0xffd84a, 1.6, 0.2);
      for (let i = 0; i < 16; i += 1) {
        const lane = Math.round(Math.sin(i * 0.9)) as LaneIndex;
        addPickup(i % 3 === 0 ? 'un_passo' : 'poc', lane, 1.0, SPAWN_Z - i * 4.2, i * 0.4);
      }
    };

    // Helper: Spawn Wave (always fair — guarantees at least 1 valid path!)
    const spawnWave = (lvl: SmorzaLevelConfig) => {
      const s = simRef.current;
      const eligible = SMORZA_OBSTACLE_BLUEPRINTS.filter((b) => b.minLevel <= lvl.level);
      const pickBlueprint = (allowedCategories?: ObstacleCategory[]): ObstacleBlueprint => {
        const pool = allowedCategories
          ? eligible.filter((b) => allowedCategories.includes(b.category))
          : eligible;
        const source = pool.length > 0 ? pool : eligible;
        const totalWeight = source.reduce((acc, b) => acc + b.weight, 0);
        let r = Math.random() * totalWeight;
        for (const item of source) {
          r -= item.weight;
          if (r <= 0) return item;
        }
        return source[0];
      };

      const lanes: LaneIndex[] = [-1, 0, 1];
      // Shuffle lanes
      for (let i = lanes.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = lanes[i];
        lanes[i] = lanes[j];
        lanes[j] = tmp;
      }

      const spawnTwo = Math.random() < lvl.doubleLaneChance;
      const obstacleCount = spawnTwo ? 2 : 1;
      const usedLanes = new Set<LaneIndex>();

      for (let i = 0; i < obstacleCount; i += 1) {
        const lane = lanes[i];
        usedLanes.add(lane);
        const bp = pickBlueprint();
        const mesh = createObstacleMesh(bp, signCache, hazardCache);
        const signTex = signCache.get(bp.kind);
        if (signTex) preservedTextures.add(signTex);
        const hazTex = hazardCache.get(bp.accentColor);
        if (hazTex) preservedTextures.add(hazTex);

        mesh.position.set(LANE_XS[lane], 0, SPAWN_Z);
        scene.add(mesh);

        s.obstacles.push({
          id: s.nextEntityId++,
          blueprint: bp,
          lane,
          laneX: LANE_XS[lane],
          z: SPAWN_Z,
          mesh,
          smashed: false,
        });

        // Occasionally place bonus collectibles OVER a low barrier or UNDER a high beam!
        if (bp.category === 'low' && Math.random() < 0.42) {
          const cKind: CollectibleKind = Math.random() < 0.55 ? 'poc' : 'un_passo';
          const cMesh = createCollectibleMesh(cKind);
          cMesh.position.set(LANE_XS[lane], 2.25, SPAWN_Z);
          scene.add(cMesh);
          s.collectibles.push({
            id: s.nextEntityId++,
            kind: cKind,
            lane,
            laneX: LANE_XS[lane],
            baseY: 2.25,
            z: SPAWN_Z,
            phase: Math.random() * Math.PI * 2,
            mesh: cMesh,
            collected: false,
          });
        } else if (bp.category === 'high' && Math.random() < 0.45) {
          const cKind: CollectibleKind = 'un_passo';
          const cMesh = createCollectibleMesh(cKind);
          cMesh.position.set(LANE_XS[lane], 0.58, SPAWN_Z);
          scene.add(cMesh);
          s.collectibles.push({
            id: s.nextEntityId++,
            kind: cKind,
            lane,
            laneX: LANE_XS[lane],
            baseY: 0.58,
            z: SPAWN_Z,
            phase: Math.random() * Math.PI * 2,
            mesh: cMesh,
            collected: false,
          });
        }
      }

      // Open lane collectibles (or rare CEO Bypass!)
      const openLane = lanes.find((l) => !usedLanes.has(l)) ?? 0;
      const shouldSpawnBypass =
        s.powers.bypass <= 0 && s.bypassCooldown <= 0 && Math.random() < lvl.bypassChance * 2.2;

      const pickupKind =
        !shouldSpawnBypass && s.distance >= s.powerNextAt ? rollPickup(s.powers, Math.random) : null;

      if (shouldSpawnBypass) {
        s.bypassCooldown = 18 + Math.random() * 6;
        const cMesh = createCollectibleMesh('ceo_bypass');
        cMesh.position.set(LANE_XS[openLane], 1.15, SPAWN_Z - 4);
        scene.add(cMesh);
        s.collectibles.push({
          id: s.nextEntityId++,
          kind: 'ceo_bypass',
          lane: openLane,
          laneX: LANE_XS[openLane],
          baseY: 1.15,
          z: SPAWN_Z - 4,
          phase: 0,
          mesh: cMesh,
          collected: false,
        });
      } else if (pickupKind) {
        s.powerNextAt = nextPowerDistance(s.distance, Math.random);
        addPickup(pickupKind, openLane, 1.15, SPAWN_Z - 4, 0);
      } else if (Math.random() < 0.72) {
        const trailCount = Math.random() < 0.5 ? 3 : 2;
        const cKind: CollectibleKind = Math.random() < 0.62 ? 'poc' : 'un_passo';
        for (let k = 0; k < trailCount; k += 1) {
          const cz = SPAWN_Z - k * 4.2;
          const cMesh = createCollectibleMesh(cKind);
          cMesh.position.set(LANE_XS[openLane], 1.0, cz);
          scene.add(cMesh);
          s.collectibles.push({
            id: s.nextEntityId++,
            kind: cKind,
            lane: openLane,
            laneX: LANE_XS[openLane],
            baseY: 1.0,
            z: cz,
            phase: k * 0.7,
            mesh: cMesh,
            collected: false,
          });
        }
      }
    };

    // ResizeObserver for crisp responsive viewport
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(280, Math.floor(entry.contentRect.width));
      const h = Math.max(220, Math.floor(entry.contentRect.height));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    });
    resizeObserver.observe(host);

    // Reusable colors for smooth level / bypass lighting interpolation
    const targetAccentColor = new THREE.Color();
    const targetSecondaryColor = new THREE.Color();
    const targetFogColor = new THREE.Color();
    const goldColor = new THREE.Color(0xf6e29c);
    const cyanColor = new THREE.Color(0x00e6ff);
    const auraTarget = new THREE.Color();
    const fxPowers = createPowerState();

    let lastTime = performance.now();
    let rafId = 0;
    let lastQualityTier = initialProfile.tier;

    const animate = (now: number) => {
      rafId = window.requestAnimationFrame(animate);
      const rawDtMs = now - lastTime;
      lastTime = now;
      const realDt = Math.min(0.05, Math.max(0.001, rawDtMs / 1000));

      // Adaptive quality sampling
      const nextTier = qualityMonitor.sampleFrame(rawDtMs);
      if (nextTier !== lastQualityTier) {
        lastQualityTier = nextTier;
        const prof = qualityMonitor.getProfile();
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, prof.dprCap));
        renderer.shadowMap.enabled = prof.tier !== 'low';
        fx.setTier(prof.tier);
      }

      const s = simRef.current;
      const dt = s.hitstop > 0 ? realDt * 0.12 : realDt;
      s.hitstop = Math.max(0, s.hitstop - realDt);
      const isPlaying = s.phase === 'playing';
      const isPaused = s.phase === 'paused';
      const motionScale = reducedMotionRef.current ? 0.35 : 1;

      if (!isPaused) {
        s.time += dt;
      }

      const activeLevel = getLevelForDistance(s.distance);

      // Update gameplay simulation
      if (isPlaying) {
        // Speed scales smoothly within current level
        const lvlProgress =
          activeLevel.nextDistance === null
            ? Math.min(1, (s.distance - activeLevel.startDistance) / 2500)
            : Math.min(
                1,
                (s.distance - activeLevel.startDistance) /
                  (activeLevel.nextDistance - activeLevel.startDistance),
              );
        const targetSpeed =
          activeLevel.baseSpeed + (activeLevel.maxSpeed - activeLevel.baseSpeed) * lvlProgress;
        const bypassBoost = s.powers.bypass > 0 ? 4.5 : 0;
        s.speed += (targetSpeed * worldSpeedFactor(s.powers) + bypassBoost - s.speed) * Math.min(1, dt * 4);

        // Distance & score progression
        const deltaMeters = s.speed * dt * 0.72;
        s.distance += deltaMeters;
        s.score += deltaMeters * 3.2 * activeLevel.scoreMultiplier * totalMultiplier(s.powers, s.combo);

        if (s.score > s.best) {
          s.best = s.score;
          s.isNewBest = true;
        }

        // Level-up check!
        const nextLevel = getLevelForDistance(s.distance);
        if (nextLevel.level > s.level) {
          s.level = nextLevel.level;
          showLevelBanner(nextLevel);
          sfxRef.current?.playLevelUp(mutedRef.current);
          spawnParticles3D(s.birdX, s.birdY + 1.4, 0, 18, 0xf6e29c, 1.3, 0.18);
          syncHudNow();
        }

        // Combo decay
        if (s.combo > 0) {
          s.comboTimer -= dt;
          if (s.comboTimer <= 0) {
            s.combo = 0;
            s.lastTier = 0;
          }
        }

        // Power-up timers use the real dt (hit-stop must not stretch them)
        tickPowers(s.powers, realDt);
        s.invuln = Math.max(0, s.invuln - realDt);
        if (s.powers.bypass > 0 || s.powers.drop > 0) {
          s.bypassTrailAcc += dt;
          if (s.bypassTrailAcc >= 0.055) {
            s.bypassTrailAcc = 0;
            spawnParticles3D(s.birdX, s.birdY + 0.95, 0.55, 2, s.powers.bypass > 0 ? 0xf6e29c : 0xffd84a, 0.45, 0.12);
          }
        }
        if (s.powers.bypass <= 0) {
          s.bypassCooldown = Math.max(0, s.bypassCooldown - dt);
        }
        if (s.onGround) {
          s.dustAcc += dt;
          if (s.dustAcc > 0.09) {
            s.dustAcc = 0;
            spawnParticles3D(s.birdX, 0.08, 0.5, 1, 0x93a8c4, 0.25, 0.07);
          }
        }

        // Lateral spring movement & banking
        const targetX = LANE_XS[s.targetLane];
        const prevX = s.birdX;
        s.birdX += (targetX - s.birdX) * (1 - Math.exp(-17 * dt));
        const lateralVel = (s.birdX - prevX) / dt;
        const desiredBank = Math.max(-0.42, Math.min(0.42, -lateralVel * 0.032));
        s.bankAngle += (desiredBank - s.bankAngle) * Math.min(1, dt * 16);

        // Jump & Gravity physics
        if (s.onGround) {
          s.coyoteTimer = COYOTE_TIME_SEC;
        } else {
          s.coyoteTimer = Math.max(0, s.coyoteTimer - dt);
          s.birdVy -= GRAVITY * dt;
          s.birdY += s.birdVy * dt;
          s.wingFlapPhase += dt * 18;
          if (s.birdY <= 0) {
            const landVy = s.birdVy;
            s.birdY = 0;
            s.birdVy = 0;
            if (landVy < -9) {
              spawnParticles3D(s.birdX, 0.1, 0.3, 8, 0xcbd5e1, 0.7, 0.09);
              fx.ring(s.birdX, 0.08, 0.2, 0x9fb6d4, 2.2);
            }
            s.onGround = true;
            if (s.jumpBufferTimer > 0) {
              s.birdVy = JUMP_VELOCITY;
              s.onGround = false;
              s.jumpBufferTimer = 0;
              sfxRef.current?.playJump(mutedRef.current);
            }
          }
        }
        s.jumpBufferTimer = Math.max(0, s.jumpBufferTimer - dt);

        // Slide timer & smooth blend
        if (s.slideTimer > 0 && !s.slideHeld) {
          s.slideTimer = Math.max(0, s.slideTimer - dt);
        }
        const slidingActive = s.onGround && (s.slideHeld || s.slideTimer > 0);
        const targetSlide = slidingActive ? 1 : 0;
        s.slideBlend += (targetSlide - s.slideBlend) * Math.min(1, dt * 18);

        // Spawn waves
        if (!s.bossPending && shouldStartBoss(s.boss, s.distance)) {
          s.bossPending = true;
          showBigToast('SCOPE CREEP!', 'il cliente ha un altro requisito', '#FCA5A5');
          screenFlash('rgba(239,68,68,0.9)', 0.4, 520);
          sfxRef.current?.playBoss(mutedRef.current);
          s.shakeTime = 0.22;
          s.shakeIntensity = 0.2;
        }
        s.spawnTimer -= dt;
        if (s.spawnTimer <= 0) {
          if (s.bossPending) {
            s.bossPending = false;
            spawnBossWave(nextLevel);
          } else {
            spawnWave(nextLevel);
            const jitter = 0.88 + Math.random() * 0.24;
            s.spawnTimer = nextLevel.spawnIntervalSec * jitter;
          }
        }

        // Move & check obstacles
        for (let i = s.obstacles.length - 1; i >= 0; i -= 1) {
          const obs = s.obstacles[i];
          obs.z += s.speed * dt;
          obs.mesh.position.z = obs.z;

          if (!obs.smashed && obs.z > -0.78 && obs.z < 0.78) {
            const laneHit = Math.abs(s.birdX - obs.laneX) < 0.92;
            if (laneHit) {
              let collided = false;
              if (obs.blueprint.category === 'low') {
                collided = s.birdY < 0.86;
              } else if (obs.blueprint.category === 'high') {
                collided = !(s.slideBlend > 0.42 && s.birdY < 0.35);
              } else {
                collided = true;
              }

              if (collided && s.invuln <= 0) {
                const hitRes = resolveHit(s.powers);
                if (hitRes === 'shield') {
                  // PoC Shield absorbs exactly one hit
                  obs.smashed = true;
                  obs.mesh.visible = false;
                  s.invuln = 0.8;
                  s.hitstop = 0.09;
                  s.shakeTime = 0.16;
                  s.shakeIntensity = 0.28;
                  sfxRef.current?.playShieldBreak(mutedRef.current);
                  spawnParticles3D(obs.laneX, 1.2, 0, 20, 0x38e8ff, 1.5, 0.18);
                  fx.ring(s.birdX, 1.1, 0.4, 0x38e8ff, 5);
                  screenFlash('rgba(56,232,255,0.9)', 0.4, 420);
                  showBigToast('PARATO!', 'il PoC ha retto', '#7DF3FF');
                } else if (hitRes === 'smash') {
                  // Smash right through in golden CEO Bypass mode!
                  obs.smashed = true;
                  obs.mesh.visible = false;
                  const smashPts = Math.round(
                    CEO_BYPASS_SMASH_POINTS * nextLevel.scoreMultiplier * totalMultiplier(s.powers, s.combo),
                  );
                  s.score += smashPts;
                  s.smashedCount += 1;
                  s.shakeTime = 0.16;
                  s.shakeIntensity = 0.26;
                  sfxRef.current?.playSmash(mutedRef.current);
                  spawnParticles3D(obs.laneX, 1.3, 0, 18, 0xf6e29c, 1.45, 0.2);
                  fx.ring(obs.laneX, 1.3, 0.2, 0xf6e29c, 4);
                  s.hitstop = 0.05;
                  pushToast(`SMASH +${smashPts}!`, '#FEF08A');
                } else {
                  // Game Over!
                  s.phase = 'gameover';
                  s.gameOverAtMs = performance.now();
                  s.shakeTime = 0.36;
                  s.shakeIntensity = 0.45;
                  if (s.score > s.best) {
                    s.best = s.score;
                    s.isNewBest = true;
                  }
                  saveBestScore(s.best);
                  sfxRef.current?.playCrash(mutedRef.current);
                  spawnParticles3D(s.birdX, s.birdY + 1.0, 0, 24, 0xf59e0b, 1.5, 0.22);
                  fx.ring(s.birdX, s.birdY + 1.0, 0.3, 0xef4444, 6);
                  screenFlash('rgba(239,68,68,0.95)', 0.5, 600);

                  const quote =
                    pickWithoutRecentRepeat(SMORZA_GAMEOVER_QUOTES, 'smorza-gameover') ??
                    SMORZA_GAMEOVER_QUOTES[0];
                  setGameOverQuote(quote);
                  setPhase('gameover');
                  syncHudNow();
                  break;
                }
              }
            }
          }

          if (obs.z > DESPAWN_Z) {
            scene.remove(obs.mesh);
            disposeObject3D(obs.mesh, preservedTextures);
            s.obstacles.splice(i, 1);
          }
        }

        // Boss rows: each cleared row counts; the last one triggers THE DROP
        for (let i = s.bossRows.length - 1; i >= 0; i -= 1) {
          const row = s.bossRows[i];
          row.z += s.speed * dt;
          if (!row.done && row.z > 1.6 && s.phase === 'playing') {
            row.done = true;
            if (onBossRowCleared(s.boss)) triggerDrop();
          }
          if (row.z > DESPAWN_Z) s.bossRows.splice(i, 1);
        }

        // Move & check collectibles
        for (let i = s.collectibles.length - 1; i >= 0; i -= 1) {
          const c = s.collectibles[i];
          if (s.powers.magnet > 0 && !c.collected && (c.kind === 'poc' || c.kind === 'un_passo')) {
            const pulled = magnetPull(c.laneX, c.baseY, c.z, s.birdX, s.birdY + 1.0, dt);
            c.laneX = pulled.x;
            c.baseY = pulled.y;
          }
          c.mesh.position.x = c.laneX;
          c.z += s.speed * dt;
          c.phase += dt * 4.2;
          c.mesh.position.z = c.z;
          c.mesh.position.y = c.baseY + Math.sin(c.phase) * 0.18;
          c.mesh.rotation.y += dt * (c.kind === 'ceo_bypass' ? 3.4 : 2.5);

          if (!c.collected && c.z > -1.05 && c.z < 1.05) {
            const dx = Math.abs(s.birdX - c.laneX);
            const birdCenterY = s.birdY + (s.slideBlend > 0.4 ? 0.55 : 1.05);
            const dy = Math.abs(birdCenterY - c.mesh.position.y);
            if (dx < 1.08 && dy < 1.15) {
              c.collected = true;
              c.mesh.visible = false;
              const isPower = c.kind !== 'poc' && c.kind !== 'un_passo' && c.kind !== 'ceo_bypass';
              const bp = SMORZA_COLLECTIBLES[isPower ? 'ceo_bypass' : (c.kind as CollectibleKind)];
              s.combo += 1;
              s.comboTimer = COMBO_WINDOW_SEC;
              const pts = Math.round(
                (isPower ? 200 : bp.points) * nextLevel.scoreMultiplier * totalMultiplier(s.powers, s.combo),
              );
              s.score += pts;
              const tierNow = streakTier(s.combo);
              if (tierNow.tier > s.lastTier) {
                showBigToast(`${tierNow.name} ×${tierNow.mult}`, 'combo!', '#FEF08A');
                fx.ring(s.birdX, 1.0, 0.3, 0xfef08a, 5);
              }
              s.lastTier = tierNow.tier;

              if (isPower) {
                const pk = c.kind as PickupKind;
                const def = POWER_DEFS[pk];
                activatePower(s.powers, pk);
                sfxRef.current?.playPower(mutedRef.current, pk);
                showBigToast(def.toast, def.sub, def.color);
                fx.ring(c.laneX, c.mesh.position.y, 0.3, def.hex, 6);
                spawnParticles3D(c.laneX, c.mesh.position.y, 0, 22, def.hex, 1.4, 0.18);
                screenFlash(def.color, 0.3, 380);
              } else if (c.kind === 'ceo_bypass') {
                activatePower(s.powers, 'bypass');
                const sub =
                  pickWithoutRecentRepeat(SMORZA_BYPASS_SUBTITLES, 'smorza-bypass') ??
                  SMORZA_BYPASS_SUBTITLES[0];
                showBigToast(POWER_DEFS.bypass.toast, sub.text.length > 40 ? POWER_DEFS.bypass.sub : sub.text, '#F6E29C');
                fx.ring(c.laneX, c.mesh.position.y, 0.3, 0xf6e29c, 6);
                screenFlash('rgba(246,226,156,0.95)', 0.45, 500);
                sfxRef.current?.playCeoBypassChord(mutedRef.current);
                spawnParticles3D(c.laneX, c.mesh.position.y, 0, 22, 0xf6e29c, 1.4, 0.18);
                pushToast(`★ CEO BYPASS +${pts}!`, '#FEF08A');
              } else {
                const isGold = c.kind === 'un_passo';
                sfxRef.current?.playCollect(mutedRef.current, isGold, s.combo);
                spawnParticles3D(
                  c.laneX,
                  c.mesh.position.y,
                  0,
                  10,
                  isGold ? 0xf5c451 : 0x00e6ff,
                  1.0,
                  0.14,
                );
                pushToast(`+${pts} ${bp.label}`, bp.accentColor);
              }
            }
          }

          if (c.z > DESPAWN_Z) {
            scene.remove(c.mesh);
            disposeObject3D(c.mesh, preservedTextures);
            s.collectibles.splice(i, 1);
          }
        }

        // Throttled HUD sync (~12Hz)
        s.hudSyncTimer += dt;
        if (s.hudSyncTimer >= 0.085) {
          s.hudSyncTimer = 0;
          syncHudNow();
        }
      }

      // Smooth CEO Bypass visual blend
      const bypassTarget = s.powers.bypass > 0 ? 1 : 0;
      s.bypassBlend += (bypassTarget - s.bypassBlend) * Math.min(1, realDt * 6);
      for (const k of POWER_ORDER) {
        s.powerBlend[k] += ((s.powers[k] > 0 ? 1 : 0) - s.powerBlend[k]) * Math.min(1, realDt * 9);
      }

      // Scroll Highway Environment (active while playing, gentle idle glide in ready)
      const envSpeed = isPlaying ? s.speed : s.phase === 'ready' ? 9.5 : 0;
      if (!isPaused && envSpeed > 0) {
        trackTexture.offset.y -= envSpeed * dt * 0.095;

        chevrons.forEach((chev) => {
          chev.position.z += envSpeed * dt;
          if (chev.position.z > 10) {
            chev.position.z -= 16 * 8.5;
          }
        });

        eqPillars.forEach((pillar) => {
          pillar.mesh.position.z += envSpeed * dt;
          if (pillar.mesh.position.z > 12) {
            pillar.mesh.position.z -= 14 * 9.5;
          }
          pillar.cap.position.z = pillar.mesh.position.z;
        });
      }

      // Animate 3D Audio Equalizer Monoliths (pulsing spectrum)
      if (!isPaused) {
        eqPillars.forEach((pillar) => {
          const w1 = Math.sin(s.time * 3.1 + pillar.phase);
          const w2 = Math.cos(s.time * 1.9 - pillar.phase * 1.4);
          const norm = 0.25 + 0.75 * ((w1 * 0.55 + w2 * 0.45 + 1) * 0.5);
          const h = 1.6 + norm * (5.8 + s.bypassBlend * 2.2) * (0.45 + 0.55 * motionScale);
          pillar.mesh.scale.y = h;
          pillar.mesh.position.y = h * 0.5;
          pillar.cap.position.y = h + 0.16;
        });
      }

      // Dynamic Level & CEO Bypass Color Grading
      const overdriveGold = activeLevel.isOverdrive || s.bypassBlend > 0.25;
      targetAccentColor.set(overdriveGold ? '#F6E29C' : activeLevel.accentHex);
      targetSecondaryColor.set(overdriveGold ? '#F59E0B' : activeLevel.secondaryHex);
      targetFogColor.setHex(s.bypassBlend > 0.25 ? 0x16120a : activeLevel.fogHex);

      dividerMat.color.lerp(targetAccentColor, dt * 3.5);
      dividerMat.emissive.lerp(targetAccentColor, dt * 3.5);
      railMat.color.lerp(targetSecondaryColor, dt * 3.5);
      railMat.emissive.lerp(targetSecondaryColor, dt * 3.5);
      eqCapMat.color.lerp(targetAccentColor, dt * 3.5);
      eqCapMat.emissive.lerp(targetAccentColor, dt * 3.5);
      rimLight.color.lerp(targetAccentColor, dt * 3.5);
      fog.color.lerp(targetFogColor, dt * 2.5);
      if (scene.background instanceof THREE.Color) {
        scene.background.lerp(targetFogColor, dt * 2.5);
      }

      // 120 BPM kick envelope drives the glow pulse of the whole set
      const beat = Math.exp(-((s.time * 2) % 1) * 5.5) * motionScale;
      dividerMat.emissiveIntensity = 1.25 + beat * 0.9 + s.powerBlend.drop * 0.6;
      eqCapMat.emissiveIntensity = 1.2 + beat * 1.1;
      railMat.emissiveIntensity = 1.1 + beat * 0.5;

      fxPowers.bypass = s.bypassBlend;
      fxPowers.shield = s.powerBlend.shield;
      fxPowers.magnet = s.powerBlend.magnet;
      fxPowers.lowpass = s.powerBlend.lowpass;
      fxPowers.gain = s.powerBlend.gain;
      fxPowers.drop = s.powerBlend.drop;
      fx.update({
        dt: isPaused ? 0 : dt,
        time: s.time,
        speed: isPaused ? 0 : s.phase === 'gameover' ? 0 : isPlaying ? s.speed : 9.5,
        birdX: s.birdX,
        birdY: s.birdY,
        beat,
        accent: targetAccentColor,
        secondary: targetSecondaryColor,
        powers: fxPowers,
        motion: motionScale,
      });

      // Animate 3D Bird Hero
      if (!isPaused) {
        s.runPhase += dt * (isPlaying ? 14 + s.speed * 0.16 : 6.5);
      }
      const runBounce =
        s.onGround && s.phase !== 'gameover'
          ? Math.abs(Math.sin(s.runPhase)) * 0.14 * (1 - s.slideBlend * 0.8) * motionScale
          : 0;

      bird.root.position.set(s.birdX, s.birdY + runBounce, 0);
      bird.root.rotation.z = s.bankAngle;
      bird.root.rotation.y = -s.bankAngle * 0.55;

      // Body squash/stretch for slide & jump
      const scaleY = 1 - s.slideBlend * 0.46;
      const scaleX = 1 + s.slideBlend * 0.16;
      const scaleZ = 1 + s.slideBlend * 0.22;
      bird.bodyGroup.scale.set(scaleX, scaleY, scaleZ);
      bird.bodyGroup.position.y = -s.slideBlend * 0.16;
      bird.bodyGroup.rotation.x = s.slideBlend * 0.22 + (s.onGround ? 0 : Math.max(-0.28, Math.min(0.28, -s.birdVy * 0.02)));

      // Wings: hug body while running, spread & flap when jumping!
      if (!s.onGround) {
        const flap = Math.sin(s.wingFlapPhase) * 0.52;
        bird.leftWing.rotation.z = -0.85 + flap;
        bird.rightWing.rotation.z = 0.85 - flap;
      } else if (s.slideBlend > 0.35) {
        bird.leftWing.rotation.z = -0.45;
        bird.rightWing.rotation.z = 0.45;
      } else {
        const jogFlap = Math.sin(s.runPhase) * 0.14;
        bird.leftWing.rotation.z = -0.14 + jogFlap;
        bird.rightWing.rotation.z = 0.14 - jogFlap;
      }

      // Running orange feet
      if (s.onGround && s.slideBlend < 0.4 && s.phase !== 'gameover') {
        const stride = Math.sin(s.runPhase) * 0.65;
        bird.leftLeg.rotation.x = stride;
        bird.rightLeg.rotation.x = -stride;
      } else {
        bird.leftLeg.rotation.x = 0.55;
        bird.rightLeg.rotation.x = 0.55;
      }

      // Fanned tail feathers bobbing
      bird.tailGroup.rotation.x = Math.sin(s.runPhase * 1.4) * 0.12 * motionScale;

      // CEO Bypass golden glow & spinning halo
      bird.haloRing.visible = s.bypassBlend > 0.04;
      if (bird.haloRing.visible) {
        bird.haloRing.rotation.z = s.time * 4.2;
        const pulse = 0.95 + Math.sin(s.time * 10) * 0.08;
        bird.haloRing.scale.setScalar(pulse * s.bypassBlend);
      }
      const otherGlow =
        s.powerBlend.shield + s.powerBlend.magnet + s.powerBlend.lowpass + s.powerBlend.gain + s.powerBlend.drop;
      bird.bypassLight.intensity =
        s.bypassBlend * 4.5 + otherGlow * 2.8 + (activeLevel.isOverdrive ? 1.2 : 0) + beat * 0.5;
      const dominant = POWER_ORDER.find((k) => s.powers[k] > 0);
      auraTarget.setHex(dominant ? POWER_DEFS[dominant].hex : 0xf6e29c);
      bird.bypassLight.color.lerp(auraTarget, Math.min(1, realDt * 6));
      bird.bodyMat.emissiveIntensity = 0.18 + s.bypassBlend * 0.72;
      bird.headphoneGlowMat.color.lerp(s.bypassBlend > 0.2 ? goldColor : cyanColor, dt * 8);
      bird.headphoneGlowMat.emissive.lerp(s.bypassBlend > 0.2 ? goldColor : cyanColor, dt * 8);

      // Ground contact shadow follows bird X & scales with height
      const shadowScale = Math.max(0.32, 1 - s.birdY * 0.24);
      bird.shadowDisc.position.x = s.birdX;
      bird.shadowDisc.scale.setScalar(shadowScale);

      // Update 3D Particle Pool
      if (!isPaused) {
        for (let i = 0; i < particles.length; i += 1) {
          const p = particles[i];
          if (!p.active) continue;
          p.life -= dt;
          if (p.life <= 0) {
            p.active = false;
            p.mesh.visible = false;
            continue;
          }
          p.vy -= 14 * dt;
          p.mesh.position.x += p.vx * dt;
          p.mesh.position.y += p.vy * dt;
          p.mesh.position.z += p.vz * dt;
          p.mesh.rotation.x += p.vRotX * dt;
          p.mesh.rotation.y += p.vRotY * dt;
          const ratio = p.life / p.maxLife;
          p.mesh.scale.setScalar(p.baseScale * ratio);
          (p.mesh.material as THREE.MeshBasicMaterial).opacity = ratio;
        }
      }

      // Third-person camera follow + subtle shake
      let shakeX = 0;
      let shakeY = 0;
      if (s.shakeTime > 0 && !reducedMotionRef.current) {
        s.shakeTime = Math.max(0, s.shakeTime - dt);
        const fade = Math.min(1, s.shakeTime / 0.16);
        shakeX = (Math.random() - 0.5) * s.shakeIntensity * fade;
        shakeY = (Math.random() - 0.5) * s.shakeIntensity * fade;
      }
      const targetCamX = s.birdX * 0.48 + shakeX;
      const targetCamY = 3.85 + s.birdY * 0.22 - s.slideBlend * 0.28 + shakeY;
      camera.position.x += (targetCamX - camera.position.x) * Math.min(1, dt * 8);
      camera.position.y += (targetCamY - camera.position.y) * Math.min(1, dt * 8);
      camera.lookAt(s.birdX * 0.34, 1.35 + s.birdY * 0.14, -15);
      camera.rotateZ(-s.bankAngle * 0.1);
      const fovTarget =
        58 +
        Math.min(1, Math.max(0, (s.speed - 22) / 30)) * 4 * motionScale +
        (s.bypassBlend * 6 + s.powerBlend.drop * 6 - s.powerBlend.lowpass * 3) * motionScale;
      if (Math.abs(camera.fov - fovTarget) > 0.04) {
        camera.fov += (fovTarget - camera.fov) * Math.min(1, realDt * 4);
        camera.updateProjectionMatrix();
      }

      renderer.render(scene, camera);
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      clearDynamicEntities();
      fx.dispose();
      if (debugOn) delete (window as unknown as { __smorza?: unknown }).__smorza;
      disposeObject3D(scene);
      signCache.forEach((t) => t.dispose());
      hazardCache.forEach((t) => t.dispose());
      trackTexture.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
      threeRef.current = null;
    };
  }, [clearDynamicEntities, pushToast, screenFlash, showBigToast, showLevelBanner, spawnParticles3D, syncHudNow]);

  // Touch / Pointer Swipe Controls on 3D Canvas
  const handleStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (phase !== 'playing') return;
    pointerStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      time: performance.now(),
      handled: false,
    };
  };

  const handleStagePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const start = pointerStartRef.current;
    if (!start || start.handled || phase !== 'playing') return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    const threshold = 26;

    if (Math.abs(dx) > threshold || Math.abs(dy) > threshold) {
      start.handled = true;
      if (Math.abs(dx) > Math.abs(dy)) {
        moveLane(dx < 0 ? -1 : 1);
      } else if (dy < 0) {
        triggerJump();
      } else {
        triggerTimedSlide();
      }
    }
  };

  const handleStagePointerUp = () => {
    const start = pointerStartRef.current;
    pointerStartRef.current = null;
    if (!start || start.handled || phase !== 'playing') return;
    if (performance.now() - start.time < 240) {
      triggerJump();
    }
  };

  const avatarSrc = `${import.meta.env.BASE_URL}assets/home/card_smorza_usei.jpg`;
  const isExpanded = isFullscreen || isPseudoFullscreen;
  const auraColor = hud.powers.length > 0 ? POWER_DEFS[hud.powers[0].kind].color : null;
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setHeaderSlot(document.getElementById('page-header-slot'));
  }, []);

  const actionButtons = (
    <>
      {(phase === 'playing' || phase === 'paused') && (
        <>
          <button
            type="button"
            className="smorza-act-btn"
            onClick={togglePause}
            aria-label={phase === 'paused' ? 'Riprendi' : 'Pausa'}
            style={{
              background:
                phase === 'paused' ? 'rgba(246, 226, 156, 0.22)' : 'rgba(15, 23, 42, 0.85)',
              border: '1px solid rgba(212, 175, 55, 0.38)',
              color: '#F6E29C',
            }}
          >
            {phase === 'paused' ? <Play size={16} /> : <Pause size={16} />}
          </button>
          <button
            type="button"
            className="smorza-act-btn"
            onClick={startNewRun}
            aria-label="Ricomincia"
            style={{
              background: 'rgba(15, 23, 42, 0.85)',
              border: '1px solid rgba(148, 163, 184, 0.28)',
              color: '#E2E8F0',
            }}
          >
            <RotateCcw size={16} />
          </button>
        </>
      )}
      <button
        type="button"
        className="smorza-act-btn"
        onClick={() => toggleGlobalAudioMuted()}
        aria-label={globalMuted ? 'Attiva audio' : 'Disattiva audio'}
        style={{
          background: 'rgba(15, 23, 42, 0.85)',
          border: globalMuted
            ? '1px solid rgba(239, 68, 68, 0.45)'
            : '1px solid rgba(0, 230, 255, 0.35)',
          color: globalMuted ? '#FCA5A5' : '#00E6FF',
        }}
      >
        {globalMuted ? <VolumeX size={17} /> : <Volume2 size={17} />}
      </button>
      <button
        type="button"
        className="smorza-act-btn"
        onClick={toggleFullscreen}
        aria-label={isExpanded ? 'Esci da schermo intero' : 'Schermo intero'}
        style={{
          background: 'rgba(15, 23, 42, 0.85)',
          border: '1px solid rgba(148, 163, 184, 0.28)',
          color: '#E2E8F0',
        }}
      >
        {isExpanded ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
      </button>
    </>
  );

  return (
    <div
      ref={containerRef}
      className={isExpanded ? 'smorza-root smorza-expanded' : 'smorza-root'}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        width: '100%',
        maxWidth: isExpanded ? 'none' : 980,
        margin: '0 auto',
        padding: isExpanded ? '10px 14px max(12px, env(safe-area-inset-bottom))' : '4px 0 12px',
        ...(isPseudoFullscreen
          ? {
              position: 'fixed',
              inset: 0,
              zIndex: 90,
              background: '#070D17',
              overflowY: 'auto',
            }
          : isFullscreen
            ? {
                position: 'relative' as const,
                background: '#070D17',
                minHeight: '100dvh',
              }
            : { position: 'relative' as const }),
      }}
    >
      {/* Action buttons: in the page header (portal) when not fullscreen, own slim bar otherwise */}
      {!isExpanded && headerSlot ? (
        createPortal(actionButtons, headerSlot)
      ) : (
        <div
          className="smorza-topbar"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: 7,
            padding: '4px 6px',
            borderRadius: 12,
            background:
              'linear-gradient(180deg, rgba(20, 32, 51, 0.94) 0%, rgba(11, 18, 32, 0.96) 100%)',
            border:
              hud.bypassRemaining > 0
                ? '1px solid rgba(246, 226, 156, 0.65)'
                : '1px solid rgba(212, 175, 55, 0.32)',
          }}
        >
          {actionButtons}
        </div>
      )}

      {/* 3D WebGL Stage Container */}
      <div
        className="smorza-stage"
        style={{
          position: 'relative',
          width: '100%',
          height: isExpanded ? 'clamp(360px, 68dvh, 720px)' : 'clamp(330px, 54dvh, 520px)',
          borderRadius: 16,
          overflow: 'hidden',
          background: '#070D17',
          border: auraColor ? `1.5px solid ${auraColor}c8` : '1px solid rgba(0, 230, 255, 0.24)',
          boxShadow: auraColor
            ? `0 0 32px ${auraColor}40, 0 18px 40px rgba(2, 6, 14, 0.6)`
            : '0 18px 42px rgba(2, 6, 14, 0.55)',
          touchAction: 'none',
          userSelect: 'none',
          WebkitUserSelect: 'none',
        }}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        onPointerCancel={() => {
          pointerStartRef.current = null;
        }}
      >
        {/* Three.js Canvas Mount */}
        <div
          ref={stageRef}
          style={{
            position: 'absolute',
            inset: 0,
          }}
        />

        {/* Live In-Game HUD Overlay */}
        <div
          style={{
            position: 'absolute',
            top: 10,
            left: 10,
            right: 10,
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 8,
            pointerEvents: 'none',
          }}
        >
          {/* Left: Level Badge + Progress Bar */}
          <div
            style={{
              padding: '7px 11px',
              borderRadius: 12,
              background: 'rgba(7, 13, 23, 0.78)',
              border: `1px solid ${hud.levelAccent}55`,
              backdropFilter: 'blur(6px)',
              WebkitBackdropFilter: 'blur(6px)',
              minWidth: 148,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span
                className="mono"
                style={{
                  fontSize: '0.68rem',
                  fontWeight: 900,
                  color: hud.levelAccent,
                  letterSpacing: '0.06em',
                }}
              >
                LV.{hud.level}
              </span>
              <span
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 800,
                  color: '#F8FAFC',
                }}
              >
                {hud.levelName}
              </span>
            </div>
            <div
              style={{
                marginTop: 5,
                height: 4,
                borderRadius: 999,
                background: 'rgba(148, 163, 184, 0.22)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${Math.round(hud.levelProgress * 100)}%`,
                  height: '100%',
                  background: hud.levelAccent,
                  transition: 'width 120ms linear',
                }}
              />
            </div>
            <div
              className="mono"
              style={{
                marginTop: 4,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: '0.64rem',
                color: '#94A3B8',
              }}
            >
              <span>{hud.distance} m</span>
              <span style={{ color: hud.scoreMultiplier >= 2 ? '#FEF08A' : '#CBD5E1' }}>
                {hud.scoreMultiplier.toFixed(1)}×
              </span>
            </div>
          </div>

          {/* Right: Score, Best & Combo */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-end',
              gap: 6,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                padding: '7px 12px',
                borderRadius: 12,
                background: 'rgba(7, 13, 23, 0.78)',
                border: '1px solid rgba(212, 175, 55, 0.34)',
                backdropFilter: 'blur(6px)',
                WebkitBackdropFilter: 'blur(6px)',
              }}
            >
              <div style={{ textAlign: 'right' }}>
                <div className="mono" style={{ fontSize: '0.58rem', color: '#94A3B8' }}>
                  SCORE
                </div>
                <div
                  className="mono"
                  style={{ fontSize: '0.96rem', fontWeight: 900, color: '#00E6FF', lineHeight: 1.1 }}
                >
                  {hud.score.toLocaleString('it-IT')}
                </div>
              </div>
              <div
                style={{
                  width: 1,
                  height: 24,
                  background: 'rgba(148, 163, 184, 0.22)',
                }}
              />
              <div style={{ textAlign: 'right' }}>
                <div
                  className="mono"
                  style={{
                    fontSize: '0.58rem',
                    color: '#F6E29C',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 3,
                  }}
                >
                  <Trophy size={10} /> BEST
                </div>
                <div
                  className="mono"
                  style={{ fontSize: '0.88rem', fontWeight: 800, color: '#F6E29C', lineHeight: 1.1 }}
                >
                  {hud.best.toLocaleString('it-IT')}
                </div>
              </div>
            </div>

            {hud.combo >= 2 && phase === 'playing' && (
              <div
                className="mono"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '3px 9px',
                  borderRadius: 999,
                  background: 'rgba(245, 196, 81, 0.2)',
                  border: '1px solid rgba(246, 226, 156, 0.65)',
                  color: '#FEF08A',
                  fontSize: '0.68rem',
                  fontWeight: 900,
                }}
              >
                <Zap size={11} /> COMBO {hud.combo} · ×{hud.streakMult}
                {hud.streakName ? ` ${hud.streakName}` : ''}
              </div>
            )}
          </div>
        </div>

        {/* Power-up chips (seconds left), boss progress, centre toast, colour flash */}
        {phase === 'playing' && (
          <PowerChips powers={hud.powers} bossRow={hud.bossRow} bossTotal={hud.bossTotal} />
        )}
        {phase === 'playing' && <BigToast toast={bigToast} />}
        {auraColor && phase === 'playing' && (
          <div
            aria-hidden
            style={{
              position: 'absolute', inset: 0, pointerEvents: 'none',
              background: `radial-gradient(ellipse at 50% 55%, transparent 52%, ${auraColor}30 128%)`,
            }}
          />
        )}
        <div ref={flashRef} className="smorza-fx-flash" aria-hidden />

        {/* Crisp Floating Level-Up Banner */}
        {levelBanner && phase === 'playing' && (
          <div
            style={{
              position: 'absolute',
              top: 152,
              left: '50%',
              transform: 'translateX(-50%)',
              width: 'min(90%, 420px)',
              padding: '9px 16px',
              borderRadius: 14,
              background: 'rgba(7, 13, 23, 0.88)',
              border: `1.5px solid ${levelBanner.accent}`,
              boxShadow: `0 0 28px ${levelBanner.accent}44`,
              textAlign: 'center',
              pointerEvents: 'none',
            }}
          >
            <div
              className="mono"
              style={{
                fontSize: '0.84rem',
                fontWeight: 900,
                letterSpacing: '0.07em',
                color: levelBanner.accent,
              }}
            >
              LIVELLO {levelBanner.level} · {levelBanner.name.toUpperCase()}!
            </div>
            <div style={{ fontSize: '0.72rem', color: '#E2E8F0', marginTop: 2 }}>
              {levelBanner.subtitle}
            </div>
          </div>
        )}

        {/* Floating Score / Smash Toasts */}
        {toasts.length > 0 && phase === 'playing' && (
          <div
            style={{
              position: 'absolute',
              bottom: 16,
              left: '50%',
              transform: 'translateX(-50%)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 4,
              pointerEvents: 'none',
            }}
          >
            {toasts.map((t) => (
              <span
                key={t.id}
                className="mono"
                style={{
                  padding: '3px 10px',
                  borderRadius: 999,
                  background: 'rgba(7, 13, 23, 0.82)',
                  border: `1px solid ${t.color}66`,
                  color: t.color,
                  fontSize: '0.74rem',
                  fontWeight: 900,
                  boxShadow: '0 4px 12px rgba(0,0,0,0.4)',
                }}
              >
                {t.text}
              </span>
            ))}
          </div>
        )}

        {/* PAUSE OVERLAY */}
        {phase === 'paused' && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'rgba(7, 13, 23, 0.78)',
              backdropFilter: 'blur(5px)',
              WebkitBackdropFilter: 'blur(5px)',
            }}
          >
            <div
              style={{
                padding: '18px 24px',
                borderRadius: 16,
                background: 'rgba(11, 18, 32, 0.94)',
                border: '1px solid rgba(212, 175, 55, 0.42)',
                textAlign: 'center',
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
                minWidth: 240,
              }}
            >
              <div
                className="mono"
                style={{ fontSize: '0.96rem', fontWeight: 900, color: '#F6E29C', letterSpacing: '0.08em' }}
              >
                PAUSA STUDIO
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
                <button
                  type="button"
                  onClick={togglePause}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '9px 20px',
                    borderRadius: 999,
                    border: '1px solid #FEF08A',
                    background: 'linear-gradient(135deg, #F6E29C 0%, #D4AF37 100%)',
                    color: '#0B1220',
                    fontWeight: 900,
                    fontSize: '0.84rem',
                    cursor: 'pointer',
                  }}
                >
                  <Play size={15} fill="#0B1220" /> RIPRENDI
                </button>
                <button
                  type="button"
                  onClick={startNewRun}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '9px 16px',
                    borderRadius: 999,
                    border: '1px solid rgba(148, 163, 184, 0.35)',
                    background: 'rgba(15, 23, 42, 0.9)',
                    color: '#E2E8F0',
                    fontWeight: 700,
                    fontSize: '0.82rem',
                    cursor: 'pointer',
                  }}
                >
                  <RotateCcw size={14} /> RESTART
                </button>
              </div>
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
                padding: '16px 18px',
                borderRadius: 16,
                background: 'rgba(11, 18, 32, 0.94)',
                border: hud.isNewBest
                  ? '1.5px solid rgba(246, 226, 156, 0.78)'
                  : '1px solid rgba(212, 175, 55, 0.38)',
                boxShadow: '0 18px 44px rgba(0, 0, 0, 0.68)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 11,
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
                      width: 50,
                      height: 50,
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

              {/* Run Summary */}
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
                  Livello:{' '}
                  <strong className="mono" style={{ color: hud.levelAccent }}>
                    LV.{hud.level} {hud.levelName}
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
                  padding: '9px 28px',
                  borderRadius: 999,
                  border: '1px solid #FEF08A',
                  background: 'linear-gradient(135deg, #F6E29C 0%, #D4AF37 100%)',
                  color: '#0B1220',
                  fontWeight: 900,
                  fontSize: '0.88rem',
                  letterSpacing: '0.06em',
                  boxShadow: '0 8px 22px rgba(212, 175, 55, 0.36)',
                  cursor: 'pointer',
                }}
              >
                <RotateCcw size={16} />
                RIPROVA
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Mobile-First Touch Controls Row: ◀ | SALTA | SCIVOLA | ▶ */}
      <div
        className="smorza-controls"
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(56px, 0.72fr) 1fr 1fr minmax(56px, 0.72fr)',
          gap: 8,
          userSelect: 'none',
          WebkitUserSelect: 'none',
        }}
      >
        <button
          type="button"
          aria-label="Corsia sinistra"
          onPointerDown={(e) => {
            e.preventDefault();
            moveLane(-1);
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: 54,
            borderRadius: 14,
            background:
              'linear-gradient(180deg, rgba(30, 41, 59, 0.85) 0%, rgba(15, 23, 42, 0.92) 100%)',
            border: '1.5px solid rgba(148, 163, 184, 0.35)',
            color: '#F8FAFC',
            touchAction: 'none',
            cursor: 'pointer',
          }}
        >
          <ChevronLeft size={24} />
        </button>

        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            triggerJump();
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            minHeight: 54,
            padding: '10px 10px',
            borderRadius: 14,
            background:
              'linear-gradient(180deg, rgba(0, 230, 255, 0.18) 0%, rgba(14, 116, 144, 0.26) 100%)',
            border: '1.5px solid rgba(0, 230, 255, 0.5)',
            color: '#E0F2FE',
            fontWeight: 800,
            fontSize: '0.86rem',
            letterSpacing: '0.06em',
            touchAction: 'none',
            cursor: 'pointer',
          }}
        >
          <ArrowUp size={19} color="#00E6FF" />
          <span>SALTA</span>
        </button>

        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            triggerSlide(true);
          }}
          onPointerUp={() => triggerSlide(false)}
          onPointerLeave={() => triggerSlide(false)}
          onPointerCancel={() => triggerSlide(false)}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            minHeight: 54,
            padding: '10px 10px',
            borderRadius: 14,
            background: slidePressedUi
              ? 'linear-gradient(180deg, rgba(245, 196, 81, 0.36) 0%, rgba(180, 83, 9, 0.42) 100%)'
              : 'linear-gradient(180deg, rgba(212, 175, 55, 0.16) 0%, rgba(120, 53, 15, 0.22) 100%)',
            border: slidePressedUi
              ? '1.5px solid #FEF08A'
              : '1.5px solid rgba(212, 175, 55, 0.48)',
            color: '#FEF3C7',
            fontWeight: 800,
            fontSize: '0.86rem',
            letterSpacing: '0.06em',
            touchAction: 'none',
            cursor: 'pointer',
          }}
        >
          <ArrowDown size={19} color="#F6E29C" />
          <span>SCIVOLA</span>
        </button>

        <button
          type="button"
          aria-label="Corsia destra"
          onPointerDown={(e) => {
            e.preventDefault();
            moveLane(1);
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: 54,
            borderRadius: 14,
            background:
              'linear-gradient(180deg, rgba(30, 41, 59, 0.85) 0%, rgba(15, 23, 42, 0.92) 100%)',
            border: '1.5px solid rgba(148, 163, 184, 0.35)',
            color: '#F8FAFC',
            touchAction: 'none',
            cursor: 'pointer',
          }}
        >
          <ChevronRight size={24} />
        </button>
      </div>

      {/* Subtle Controls & Lore Footer */}
      <div
        className="smorza-footer"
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
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
          <strong style={{ color: '#CBD5E1' }}>Comandi:</strong>
          <span>← / → o A / D (swipe) corsie</span>
          <span>·</span>
          <span>↑ / W / Spazio salta</span>
          <span>·</span>
          <span>↓ / S scivola</span>
          <ArrowRight size={12} style={{ opacity: 0.6 }} />
          <span>P pausa</span>
        </span>
        <span style={{ color: '#F6E29C', fontWeight: 600 }}>
          BdSound · Un passo alla volta
        </span>
      </div>

      {/* Full-bleed intro over the whole game area: the run starts only on START */}
      {phase === 'ready' && <SmorzaIntro avatarSrc={avatarSrc} best={hud.best} onStart={startNewRun} />}
    </div>
  );
}
