import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Music, Volume2, VolumeX } from 'lucide-react';
import { useFitBox } from './useFitBox';
import { ArcadeStage } from '../../components/ArcadeStage';
import { VirtualJoypad } from '../../components/VirtualJoypad';
import type { JoypadState } from '../../components/VirtualJoypad';
import { pollPrimaryGamepad } from '../../hooks/useGamepad';
import { isGlobalAudioMuted } from '../../utils/audioSettings';
import { ChiptuneSynth } from '../../utils/chiptune';

type BrickKind = 'Allucinazione' | 'Bias' | 'Over-Hype' | 'Token' | 'Halluc. Core';
type PowerUpKind = 'RAG' | 'MULTI-AGENT' | 'TEMP 0.1' | 'FINE-TUNE';
type GamePhase = 'playing' | 'won' | 'lost';

interface BrickItem {
  id: number;
  kind: BrickKind;
  x: number;
  y: number;
  w: number;
  h: number;
  hp: number;
  maxHp: number;
  color: string;
  hitFlash: number;
}

interface TruthBall {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  docked: boolean;
  trail: Array<{ x: number; y: number }>;
  piercedIds: Map<number, number>;
}

interface PaddleLaser {
  x: number;
  y: number;
  vy: number;
}

interface FallingCapsule {
  x: number;
  y: number;
  vy: number;
  kind: PowerUpKind;
}

interface BrickParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface ShardFragment {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vRot: number;
  w: number;
  h: number;
  life: number;
  maxLife: number;
  color: string;
  highlight: string;
}

class BrickAudioFx {
  private ctx: AudioContext | null = null;
  private disposed = false;

  private ensureCtx(): AudioContext | null {
    if (this.disposed || isGlobalAudioMuted() || typeof window === 'undefined') {
      return null;
    }
    if (!this.ctx) {
      const win = window as Window & { webkitAudioContext?: typeof AudioContext };
      const Ctor = window.AudioContext ?? win.webkitAudioContext;
      if (!Ctor) return null;
      try {
        this.ctx = new Ctor();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx.state === 'running' ? this.ctx : null;
  }

  private tone(
    freq: number,
    endFreq: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    delay = 0,
  ): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);
    }
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.015);
  }

  public playBrickImpact(kind: BrickKind, broken: boolean): void {
    if (kind === 'Token') {
      // Translucent Glass chime / shatter
      this.tone(1480, 1760, 0.08, 'sine', 0.055);
      if (broken) {
        this.tone(2217, 2637, 0.09, 'sine', 0.045, 0.03);
        this.tone(2960, 2400, 0.07, 'triangle', 0.03, 0.06);
      }
    } else if (kind === 'Over-Hype') {
      // Brushed Metal clang
      this.tone(410, 320, 0.11, 'triangle', 0.06);
      this.tone(635, 510, 0.09, 'square', 0.024, 0.005);
      if (broken) {
        this.tone(890, 520, 0.12, 'triangle', 0.045, 0.035);
      }
    } else if (kind === 'Bias') {
      // Amber Crystal resonant ping
      this.tone(987, 1174, 0.1, 'sine', 0.055);
      this.tone(1480, 1480, 0.08, 'triangle', 0.03, 0.02);
      if (broken) {
        this.tone(1975, 2349, 0.11, 'sine', 0.045, 0.04);
      }
    } else if (kind === 'Allucinazione') {
      // Ruby Prism crisp snap
      this.tone(740, 460, 0.085, 'triangle', 0.055);
      if (broken) {
        this.tone(1108, 1396, 0.09, 'sine', 0.045, 0.03);
      }
    } else {
      // Halluc. Core: Heavy Armored Core thud / detonation
      this.tone(155, 68, 0.14, 'sawtooth', 0.065);
      this.tone(230, 110, 0.11, 'square', 0.035);
      if (broken) {
        this.tone(310, 55, 0.25, 'sawtooth', 0.07, 0.03);
        this.tone(880, 440, 0.18, 'triangle', 0.045, 0.06);
      }
    }
  }

  public playPaddleHit(): void {
    this.tone(320, 540, 0.065, 'triangle', 0.05);
  }

  public playWallTick(): void {
    this.tone(460, 420, 0.04, 'sine', 0.03);
  }

  public dispose(): void {
    this.disposed = true;
    if (this.ctx) {
      const c = this.ctx;
      this.ctx = null;
      void c.close().catch(() => {});
    }
  }
}

const CANVAS_W = 380;
const CANVAS_H = 322;
const DPR = 3;
const PADDLE_Y = CANVAS_H - 24;
const BASE_PADDLE_W = 84;
const PADDLE_H = 13;
const BALL_R = 6;

const BRICK_COLORS: Record<BrickKind, string> = {
  Allucinazione: '#F43F5E',
  Bias: '#F59E0B',
  'Over-Hype': '#A855F7',
  Token: '#22D3EE',
  'Halluc. Core': '#FB7185',
};

const LEVEL_NAMES: Record<number, string> = {
  1: 'Lv.1 Context Wall',
  2: 'Lv.2 Bias Pyramid',
  3: 'Lv.3 Over-Hype Tunnel',
  4: 'Lv.4 Token Grid',
  5: 'Lv.5 Hallucination Core',
};

const POWERUP_STYLES: Record<
  PowerUpKind,
  { color: string; bg: string; text: string; banner: string }
> = {
  RAG: {
    color: '#22D3EE',
    bg: 'rgba(34, 211, 238, 0.24)',
    text: '#CFFAFE',
    banner: 'RAG · SYSTEM PROMPT ampliato!',
  },
  'MULTI-AGENT': {
    color: '#4ADE80',
    bg: 'rgba(74, 222, 128, 0.24)',
    text: '#DCFCE7',
    banner: 'MULTI-AGENT · Sfere TRUTH multiple!',
  },
  'TEMP 0.1': {
    color: '#F97316',
    bg: 'rgba(249, 115, 22, 0.24)',
    text: '#FFEDD5',
    banner: 'TEMP 0.1 · Laser automatici attivi (7s)!',
  },
  'FINE-TUNE': {
    color: '#FBBF24',
    bg: 'rgba(251, 191, 36, 0.26)',
    text: '#FEF3C7',
    banner: 'FINE-TUNE · Sfera dorata perforante (6s)!',
  },
};

function buildBricksForLevel(level: number): BrickItem[] {
  const bricks: BrickItem[] = [];
  let id = 1;

  const add = (
    x: number,
    y: number,
    w: number,
    h: number,
    kind: BrickKind,
    hp: number,
  ) => {
    bricks.push({
      id: id++,
      kind,
      x,
      y,
      w,
      h,
      hp,
      maxHp: hp,
      color: BRICK_COLORS[kind],
      hitFlash: 0,
    });
  };

  if (level === 1) {
    const kinds: BrickKind[] = ['Allucinazione', 'Bias', 'Over-Hype', 'Token'];
    const cols = 5;
    const rows = 4;
    const padX = 16;
    const gap = 7;
    const bw = (CANVAS_W - padX * 2 - gap * (cols - 1)) / cols;
    const bh = 19;
    for (let r = 0; r < rows; r += 1) {
      const kind = kinds[r % kinds.length];
      for (let c = 0; c < cols; c += 1) {
        add(padX + c * (bw + gap), 30 + r * (bh + 7), bw, bh, kind, 1);
      }
    }
  } else if (level === 2) {
    const colsMax = 7;
    const bw = 44;
    const bh = 18;
    const gap = 5;
    const rowCounts = [1, 3, 5, 7, 5];
    rowCounts.forEach((count, r) => {
      const totalW = count * bw + (count - 1) * gap;
      const startX = (CANVAS_W - totalW) / 2;
      for (let c = 0; c < count; c += 1) {
        const isEdge = c === 0 || c === count - 1 || r === 0;
        const kind: BrickKind = isEdge
          ? 'Bias'
          : r % 2 === 0
            ? 'Allucinazione'
            : 'Over-Hype';
        add(
          startX + c * (bw + gap),
          28 + r * (bh + 6),
          bw,
          bh,
          kind,
          isEdge && count <= colsMax ? 2 : 1,
        );
      }
    });
  } else if (level === 3) {
    const cols = 6;
    const padX = 16;
    const gap = 6;
    const bw = (CANVAS_W - padX * 2 - gap * (cols - 1)) / cols;
    const bh = 18;
    for (let r = 0; r < 5; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        if (r >= 2 && (c === 1 || c === 4)) continue;
        const armored =
          r === 0 || c === 0 || c === cols - 1 || (r === 2 && (c === 2 || c === 3));
        const kind: BrickKind =
          r === 0 ? 'Over-Hype' : c === 0 || c === cols - 1 ? 'Bias' : 'Allucinazione';
        add(
          padX + c * (bw + gap),
          28 + r * (bh + 7),
          bw,
          bh,
          kind,
          armored ? 2 : 1,
        );
      }
    }
  } else if (level === 4) {
    const cols = 7;
    const rows = 6;
    const padX = 14;
    const gap = 5;
    const bw = (CANVAS_W - padX * 2 - gap * (cols - 1)) / cols;
    const bh = 16;
    const kinds: BrickKind[] = ['Token', 'Over-Hype', 'Bias', 'Allucinazione'];
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        if ((r + c) % 2 === 1 && r > 0 && r < rows - 1) continue;
        const kind = kinds[(r + c) % kinds.length];
        const hp = r <= 1 || (r === 3 && c % 2 === 0) ? 2 : 1;
        add(padX + c * (bw + gap), 26 + r * (bh + 6), bw, bh, kind, hp);
      }
    }
  } else {
    const coreW = 86;
    const coreH = 26;
    const cx = (CANVAS_W - coreW) / 2;
    const cy = 78;
    add(cx, cy, coreW, coreH, 'Halluc. Core', 4);

    const ringSlots: Array<{
      x: number;
      y: number;
      w: number;
      h: number;
      kind: BrickKind;
      hp: number;
    }> = [
      { x: 54, y: 34, w: 62, h: 17, kind: 'Bias', hp: 2 },
      { x: 124, y: 28, w: 62, h: 17, kind: 'Over-Hype', hp: 2 },
      { x: 194, y: 28, w: 62, h: 17, kind: 'Over-Hype', hp: 2 },
      { x: 264, y: 34, w: 62, h: 17, kind: 'Bias', hp: 2 },
      { x: 26, y: 66, w: 54, h: 18, kind: 'Allucinazione', hp: 2 },
      { x: 90, y: 66, w: 48, h: 18, kind: 'Token', hp: 1 },
      { x: 242, y: 66, w: 48, h: 18, kind: 'Token', hp: 1 },
      { x: 300, y: 66, w: 54, h: 18, kind: 'Allucinazione', hp: 2 },
      { x: 26, y: 94, w: 54, h: 18, kind: 'Allucinazione', hp: 2 },
      { x: 90, y: 94, w: 48, h: 18, kind: 'Bias', hp: 1 },
      { x: 242, y: 94, w: 48, h: 18, kind: 'Bias', hp: 1 },
      { x: 300, y: 94, w: 54, h: 18, kind: 'Allucinazione', hp: 2 },
      { x: 54, y: 124, w: 62, h: 17, kind: 'Token', hp: 2 },
      { x: 124, y: 128, w: 62, h: 17, kind: 'Allucinazione', hp: 2 },
      { x: 194, y: 128, w: 62, h: 17, kind: 'Allucinazione', hp: 2 },
      { x: 264, y: 124, w: 62, h: 17, kind: 'Token', hp: 2 },
    ];
    for (const slot of ringSlots) {
      add(slot.x, slot.y, slot.w, slot.h, slot.kind, slot.hp);
    }
  }

  return bricks;
}

function createDockedBall(id: number, paddleX: number): TruthBall {
  return {
    id,
    x: paddleX,
    y: PADDLE_Y - PADDLE_H / 2 - BALL_R - 2,
    vx: 138,
    vy: -205,
    docked: true,
    trail: [],
    piercedIds: new Map<number, number>(),
  };
}

function randomPowerUpKind(): PowerUpKind {
  const kinds: PowerUpKind[] = ['RAG', 'MULTI-AGENT', 'TEMP 0.1', 'FINE-TUNE'];
  return kinds[Math.floor(Math.random() * kinds.length)];
}

function spawnBrickDebris(
  particles: BrickParticle[],
  shards: ShardFragment[],
  b: BrickItem,
  hitX: number,
  hitY: number,
  broken: boolean,
  overrideColor?: string,
): void {
  const mainColor = overrideColor ?? b.color;
  const palette = [mainColor, '#FFFFFF', '#67E8F9', '#FDE68A'];
  const pCount = broken ? 12 : 5;
  for (let i = 0; i < pCount; i += 1) {
    const angle = (Math.PI * 2 * i) / pCount + (Math.random() - 0.5) * 0.5;
    const spd = 45 + Math.random() * 115;
    const life = 0.25 + Math.random() * 0.35;
    particles.push({
      x: hitX,
      y: hitY,
      vx: Math.cos(angle) * spd,
      vy: Math.sin(angle) * spd,
      life,
      maxLife: life,
      size: 2 + Math.random() * 2.2,
      color: palette[i % palette.length],
    });
  }

  // Physical tumbling material fragments with gravity when brick shatters
  if (broken) {
    const fragCount = b.kind === 'Halluc. Core' ? 14 : 8;
    const cols = b.kind === 'Halluc. Core' ? 4 : 4;
    const rows = 2;
    const cellW = b.w / cols;
    const cellH = b.h / rows;
    for (let i = 0; i < fragCount; i += 1) {
      const c = i % cols;
      const r = Math.floor(i / cols) % rows;
      const sx = b.x + (c + 0.5) * cellW + (Math.random() - 0.5) * 3;
      const sy = b.y + (r + 0.5) * cellH + (Math.random() - 0.5) * 2;
      const life = 0.65 + Math.random() * 0.45;
      shards.push({
        x: sx,
        y: sy,
        vx: (sx - (b.x + b.w / 2)) * 3.4 + (Math.random() - 0.5) * 65,
        vy: -35 - Math.random() * 95,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 14,
        w: 4.5 + Math.random() * 4.5,
        h: 3.2 + Math.random() * 3.5,
        life,
        maxLife: life,
        color: mainColor,
        highlight: b.kind === 'Over-Hype' ? '#E2E8F0' : '#FFFFFF',
      });
    }
  }
}

/** Draws 3D material-specific bricks: Translucent Glass, Brushed Metal, Amber Crystal, Armored Core */
function drawMaterialBrick(ctx: CanvasRenderingContext2D, b: BrickItem, time: number): void {
  const flash = b.hitFlash > 0;
  ctx.save();

  // Soft 2.5D drop shadow under brick
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.beginPath();
  ctx.roundRect(b.x + 1.5, b.y + 2.2, b.w, b.h, 3.5);
  ctx.fill();

  if (b.kind === 'Token') {
    // 1. TRANSLUCENT FROSTED GLASS
    ctx.shadowColor = flash ? '#FFFFFF' : '#22D3EE';
    ctx.shadowBlur = flash ? 12 : 6;
    const glassGrad = ctx.createLinearGradient(b.x, b.y, b.x + b.w, b.y + b.h);
    glassGrad.addColorStop(0, flash ? 'rgba(255,255,255,0.9)' : 'rgba(103, 232, 249, 0.36)');
    glassGrad.addColorStop(0.5, 'rgba(14, 116, 144, 0.28)');
    glassGrad.addColorStop(1, 'rgba(8, 51, 68, 0.52)');
    ctx.fillStyle = glassGrad;
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, 3.5);
    ctx.fill();

    // Inner glass refraction sheen & caustic edge
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.26)';
    ctx.beginPath();
    ctx.moveTo(b.x + 3, b.y + 1.5);
    ctx.lineTo(b.x + b.w * 0.48, b.y + 1.5);
    ctx.lineTo(b.x + b.w * 0.24, b.y + b.h - 1.5);
    ctx.lineTo(b.x + 3, b.y + b.h - 1.5);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = flash ? '#FFFFFF' : 'rgba(165, 243, 252, 0.85)';
    ctx.lineWidth = b.hp > 1 ? 1.8 : 1.1;
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, 3.5);
    ctx.stroke();
  } else if (b.kind === 'Over-Hype') {
    // 2. BRUSHED TITANIUM METAL
    const metalGrad = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.h);
    metalGrad.addColorStop(0, flash ? '#FFFFFF' : '#94A3B8');
    metalGrad.addColorStop(0.25, '#4C1D95');
    metalGrad.addColorStop(0.75, '#2E1065');
    metalGrad.addColorStop(1, '#0F172A');
    ctx.fillStyle = metalGrad;
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, 2.5);
    ctx.fill();

    // Horizontal brushed metal grain streaks
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 0.7;
    for (let gy = b.y + 3.5; gy < b.y + b.h - 2.5; gy += 3) {
      ctx.beginPath();
      ctx.moveTo(b.x + 3, gy);
      ctx.lineTo(b.x + b.w - 3, gy);
      ctx.stroke();
    }

    // Corner metallic rivets
    ctx.fillStyle = '#E2E8F0';
    for (const rx of [b.x + 3.2, b.x + b.w - 3.2]) {
      for (const ry of [b.y + 3.2, b.y + b.h - 3.2]) {
        ctx.beginPath();
        ctx.arc(rx, ry, 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.strokeStyle = flash ? '#FFFFFF' : '#C084FC';
    ctx.lineWidth = b.hp > 1 ? 1.8 : 1.2;
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, 2.5);
    ctx.stroke();
  } else if (b.kind === 'Bias') {
    // 3. AMBER CRYSTAL PRISM
    ctx.shadowColor = flash ? '#FFFFFF' : '#F59E0B';
    ctx.shadowBlur = flash ? 13 : 8;
    const crysGrad = ctx.createLinearGradient(b.x, b.y, b.x + b.w, b.y + b.h);
    crysGrad.addColorStop(0, flash ? '#FFFFFF' : '#FEF3C7');
    crysGrad.addColorStop(0.38, '#F59E0B');
    crysGrad.addColorStop(1, '#78350F');
    ctx.fillStyle = crysGrad;
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, 3);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Internal crystal diamond facets
    ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.beginPath();
    ctx.moveTo(b.x + b.w * 0.5, b.y + 1.5);
    ctx.lineTo(b.x + b.w - 4, b.y + b.h * 0.5);
    ctx.lineTo(b.x + b.w * 0.5, b.y + b.h - 1.5);
    ctx.lineTo(b.x + 4, b.y + b.h * 0.5);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = flash ? '#FFFFFF' : '#FDE68A';
    ctx.lineWidth = b.hp > 1 ? 1.9 : 1.2;
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, 3);
    ctx.stroke();
  } else if (b.kind === 'Allucinazione') {
    // 4. RUBY ENAMEL / CERAMIC PRISM
    ctx.shadowColor = flash ? '#FFFFFF' : '#F43F5E';
    ctx.shadowBlur = flash ? 12 : 6;
    const rubyGrad = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.h);
    rubyGrad.addColorStop(0, flash ? '#FFFFFF' : '#FDA4AF');
    rubyGrad.addColorStop(0.4, '#E11D48');
    rubyGrad.addColorStop(1, '#4C0519');
    ctx.fillStyle = rubyGrad;
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, 3.5);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Top specular bevel
    ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.fillRect(b.x + 3, b.y + 1.5, b.w - 6, 2.2);

    ctx.strokeStyle = flash ? '#FFFFFF' : '#FB7185';
    ctx.lineWidth = b.hp > 1 ? 1.8 : 1.1;
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, 3.5);
    ctx.stroke();
  } else {
    // 5. ARMORED REACTOR CORE (Halluc. Core)
    const pulse = 0.65 + 0.35 * Math.sin(time * 7);
    ctx.shadowColor = flash ? '#FFFFFF' : '#F43F5E';
    ctx.shadowBlur = 14;
    const armorGrad = ctx.createLinearGradient(b.x, b.y, b.x + b.w, b.y + b.h);
    armorGrad.addColorStop(0, flash ? '#FFFFFF' : '#475569');
    armorGrad.addColorStop(0.5, '#1E293B');
    armorGrad.addColorStop(1, '#090D16');
    ctx.fillStyle = armorGrad;
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, 4);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Hazard side plates & glowing core window
    ctx.fillStyle = `rgba(244, 63, 94, ${0.45 + 0.4 * pulse})`;
    ctx.fillRect(b.x + 12, b.y + 4, b.w - 24, b.h - 8);
    ctx.strokeStyle = '#F6E29C';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, 4);
    ctx.stroke();
  }

  // Crisp 3D beveled glass-prism top specular highlight + bottom shade on every brick
  ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.fillRect(b.x + 2.5, b.y + 1.2, b.w - 5, 2.1);
  ctx.fillStyle = 'rgba(2, 6, 23, 0.36)';
  ctx.fillRect(b.x + 2.5, b.y + b.h - 2.6, b.w - 5, 1.8);

  // Damage cracks on damaged multi-HP bricks
  if (b.hp < b.maxHp) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(b.x + b.w * 0.25, b.y + 2);
    ctx.lineTo(b.x + b.w * 0.42, b.y + b.h * 0.55);
    ctx.lineTo(b.x + b.w * 0.33, b.y + b.h - 2);
    ctx.stroke();
  }

  ctx.font =
    b.kind === 'Halluc. Core'
      ? '800 8.5px JetBrains Mono, monospace'
      : '800 7px JetBrains Mono, monospace';
  ctx.fillStyle =
    flash || b.kind === 'Bias' ? '#0B1220' : '#F8FAFC';
  ctx.textAlign = 'center';
  const shortLabel =
    b.kind === 'Allucinazione' && b.w < 54
      ? 'Alluc.'
      : b.kind === 'Over-Hype' && b.w < 54
        ? 'Hype'
        : b.kind;
  ctx.fillText(shortLabel, b.x + b.w / 2, b.y + b.h / 2 + 2.6);

  if (b.hp > 1) {
    ctx.fillStyle = '#F6E29C';
    ctx.font = '800 6.5px JetBrains Mono, monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`×${b.hp}`, b.x + b.w - 3, b.y + 8);
  }
  ctx.restore();
}

export function PromptArkanoidGame() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const synthRef = useRef<ChiptuneSynth | null>(null);
  const fxRef = useRef<BrickAudioFx | null>(null);
  const draggingRef = useRef<boolean>(false);

  const [paused, setPaused] = useState<boolean>(false);
  const pausedRef = useRef<boolean>(false);
  pausedRef.current = paused;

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

  const prevPadRef = useRef({
    actionA: false,
    actionB: false,
    pausePressed: false,
  });

  const [musicOn, setMusicOn] = useState<boolean>(true);
  const [sfxOn, setSfxOn] = useState<boolean>(true);
  const sfxOnRef = useRef<boolean>(true);
  sfxOnRef.current = sfxOn;

  const simRef = useRef({
    level: 1,
    score: 0,
    lives: 3,
    phase: 'playing' as GamePhase,
    paddleX: CANVAS_W / 2,
    paddleRecoil: 0,
    paddleSquash: 0,
    ragTimer: 0,
    tempLaserTimer: 0,
    tempLaserFireCd: 0,
    manualLaserCd: 0,
    fineTuneTimer: 0,
    nextBallId: 2,
    balls: [createDockedBall(1, CANVAS_W / 2)],
    lasers: [] as PaddleLaser[],
    bricks: buildBricksForLevel(1),
    capsules: [] as FallingCapsule[],
    particles: [] as BrickParticle[],
    shards: [] as ShardFragment[],
    bannerText: LEVEL_NAMES[1],
    bannerTimer: 2.4,
    time: 0,
  });

  const [hud, setHud] = useState({
    level: 1,
    score: 0,
    lives: 3,
    phase: 'playing' as GamePhase,
    ballCount: 1,
    ballDocked: true,
    ragActive: false,
    tempLaserActive: false,
    fineTuneActive: false,
    laserReady: true,
  });

  useEffect(() => {
    const synth = new ChiptuneSynth();
    const fx = new BrickAudioFx();
    synthRef.current = synth;
    fxRef.current = fx;
    synth.startMusic('arcade-pulse');
    return () => {
      synth.dispose();
      fx.dispose();
      synthRef.current = null;
      fxRef.current = null;
    };
  }, []);

  useEffect(() => {
    synthRef.current?.setLocalMuted(paused || !musicOn);
  }, [paused, musicOn]);

  const toggleMusic = useCallback(() => {
    setMusicOn((prev) => !prev);
  }, []);

  const handleTogglePause = useCallback(() => {
    setPaused((prev) => !prev);
  }, []);

  const resetGame = useCallback(() => {
    const s = simRef.current;
    s.level = 1;
    s.score = 0;
    s.lives = 3;
    s.phase = 'playing';
    s.paddleX = CANVAS_W / 2;
    s.paddleRecoil = 0;
    s.paddleSquash = 0;
    s.ragTimer = 0;
    s.tempLaserTimer = 0;
    s.tempLaserFireCd = 0;
    s.manualLaserCd = 0;
    s.fineTuneTimer = 0;
    s.nextBallId = 2;
    s.balls = [createDockedBall(1, s.paddleX)];
    s.lasers = [];
    s.bricks = buildBricksForLevel(1);
    s.capsules = [];
    s.particles = [];
    s.shards = [];
    s.bannerText = LEVEL_NAMES[1];
    s.bannerTimer = 2.4;
    setPaused(false);
  }, []);

  const handleLaunch = useCallback(() => {
    if (pausedRef.current) return;
    const s = simRef.current;
    if (s.phase !== 'playing') return;
    let launched = false;
    const baseSpd = 215 + (s.level - 1) * 18;
    for (const ball of s.balls) {
      if (ball.docked) {
        ball.docked = false;
        const dir = Math.random() < 0.5 ? -1 : 1;
        ball.vx = dir * (baseSpd * 0.56);
        ball.vy = -baseSpd * 0.86;
        launched = true;
      }
    }
    if (launched) {
      s.paddleRecoil = 3.5;
      s.paddleSquash = 0.14;
      if (sfxOnRef.current) synthRef.current?.playBlip(true);
    }
  }, []);

  const handleLaser = useCallback(() => {
    if (pausedRef.current) return;
    const s = simRef.current;
    if (s.phase !== 'playing') return;
    if (s.manualLaserCd > 0) return;

    const paddleW = s.ragTimer > 0 ? BASE_PADDLE_W * 1.48 : BASE_PADDLE_W;
    s.lasers.push(
      { x: s.paddleX - paddleW / 2 + 6, y: PADDLE_Y - 10, vy: -360 },
      { x: s.paddleX + paddleW / 2 - 6, y: PADDLE_Y - 10, vy: -360 },
    );
    s.manualLaserCd = s.tempLaserTimer > 0 ? 0.25 : 1.35;
    s.paddleRecoil = 2.5;
    if (sfxOnRef.current) {
      synthRef.current?.playShoot();
    }
  }, []);

  const handleJoypadChange = useCallback((state: JoypadState) => {
    joypadRef.current = state;
  }, []);

  const movePaddleFromPointer = useCallback((clientX: number) => {
    if (pausedRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * CANVAS_W;
    const s = simRef.current;
    const pw = s.ragTimer > 0 ? BASE_PADDLE_W * 1.48 : BASE_PADDLE_W;
    s.paddleX = Math.max(pw / 2 + 6, Math.min(CANVAS_W - pw / 2 - 6, x));
    for (const ball of s.balls) {
      if (ball.docked) {
        ball.x = s.paddleX;
      }
    }
  }, []);

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let hudAccum = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.035, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const pad = pollPrimaryGamepad();
      const prevPad = prevPadRef.current;
      if (pad.connected) {
        if (pad.pausePressed && !prevPad.pausePressed) {
          setPaused((p) => !p);
        }
        if (!pausedRef.current) {
          if (pad.actionA && !prevPad.actionA) {
            if (simRef.current.phase !== 'playing') {
              resetGame();
            } else {
              handleLaunch();
            }
          }
          if (pad.actionB && !prevPad.actionB) {
            handleLaser();
          }
        }
      }
      prevPadRef.current = {
        actionA: pad.actionA,
        actionB: pad.actionB,
        pausePressed: pad.pausePressed,
      };

      const s = simRef.current;
      const joy = joypadRef.current;
      const moveX =
        Math.abs(joy.x) > 0.05 ? joy.x : pad.connected && Math.abs(pad.x) > 0.05 ? pad.x : 0;
      const paddleW = s.ragTimer > 0 ? BASE_PADDLE_W * 1.48 : BASE_PADDLE_W;

      if (!pausedRef.current) {
        s.time += dt;

        if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt);
        if (s.ragTimer > 0) s.ragTimer = Math.max(0, s.ragTimer - dt);
        if (s.tempLaserTimer > 0) s.tempLaserTimer = Math.max(0, s.tempLaserTimer - dt);
        if (s.tempLaserFireCd > 0) s.tempLaserFireCd = Math.max(0, s.tempLaserFireCd - dt);
        if (s.manualLaserCd > 0) s.manualLaserCd = Math.max(0, s.manualLaserCd - dt);
        if (s.fineTuneTimer > 0) s.fineTuneTimer = Math.max(0, s.fineTuneTimer - dt);

        // Spring-damped paddle recoil & squash recovery
        s.paddleRecoil *= Math.exp(-18 * dt);
        s.paddleSquash *= Math.exp(-18 * dt);
        if (s.paddleRecoil < 0.05) s.paddleRecoil = 0;
        if (s.paddleSquash < 0.005) s.paddleSquash = 0;

        for (const b of s.bricks) {
          if (b.hitFlash > 0) b.hitFlash = Math.max(0, b.hitFlash - dt);
        }

        const nextParticles: BrickParticle[] = [];
        for (const pt of s.particles) {
          pt.life -= dt;
          if (pt.life > 0) {
            pt.x += pt.vx * dt;
            pt.y += pt.vy * dt;
            pt.vx *= 0.96;
            pt.vy *= 0.96;
            nextParticles.push(pt);
          }
        }
        s.particles = nextParticles;

        const nextShards: ShardFragment[] = [];
        for (const sh of s.shards) {
          sh.life -= dt;
          if (sh.life > 0) {
            sh.vy += 390 * dt;
            sh.x += sh.vx * dt;
            sh.y += sh.vy * dt;
            sh.rot += sh.vRot * dt;
            nextShards.push(sh);
          }
        }
        s.shards = nextShards;

        if (s.phase === 'playing') {
          if (Math.abs(moveX) > 0.05) {
            s.paddleX = Math.max(
              paddleW / 2 + 6,
              Math.min(CANVAS_W - paddleW / 2 - 6, s.paddleX + moveX * 290 * dt),
            );
          }

          if (s.tempLaserTimer > 0 && s.tempLaserFireCd <= 0) {
            s.tempLaserFireCd = 0.28;
            s.lasers.push(
              { x: s.paddleX - paddleW / 2 + 6, y: PADDLE_Y - 10, vy: -360 },
              { x: s.paddleX + paddleW / 2 - 6, y: PADDLE_Y - 10, vy: -360 },
            );
          }

          const activeLasers: PaddleLaser[] = [];
          for (const lz of s.lasers) {
            lz.y += lz.vy * dt;
            if (lz.y < 6) continue;
            let hitBrick = false;
            for (const b of s.bricks) {
              if (b.hp <= 0) continue;
              if (lz.x >= b.x && lz.x <= b.x + b.w && lz.y >= b.y && lz.y <= b.y + b.h) {
                b.hp -= 1;
                b.hitFlash = 0.1;
                hitBrick = true;
                const broken = b.hp <= 0;
                s.score += broken ? 90 : 35;
                spawnBrickDebris(s.particles, s.shards, b, lz.x, lz.y, broken);
                if (sfxOnRef.current) {
                  fxRef.current?.playBrickImpact(b.kind, broken);
                }
                if (broken && Math.random() < 0.25) {
                  s.capsules.push({
                    x: b.x + b.w / 2,
                    y: b.y + b.h / 2,
                    vy: 90,
                    kind: randomPowerUpKind(),
                  });
                }
                break;
              }
            }
            if (!hitBrick) activeLasers.push(lz);
          }
          s.lasers = activeLasers;
          s.bricks = s.bricks.filter((b) => b.hp > 0);

          // Sub-stepped reliable TRUTH ball physics
          const fineTune = s.fineTuneTimer > 0;
          const survivingBalls: TruthBall[] = [];

          for (const ball of s.balls) {
            if (ball.docked) {
              ball.x = s.paddleX;
              ball.y = PADDLE_Y - PADDLE_H / 2 - BALL_R - 2;
              survivingBalls.push(ball);
              continue;
            }

            for (const [bid, cd] of ball.piercedIds.entries()) {
              if (cd - dt <= 0) ball.piercedIds.delete(bid);
              else ball.piercedIds.set(bid, cd - dt);
            }

            const totalStepDist = Math.hypot(ball.vx * dt, ball.vy * dt);
            const subSteps = Math.max(1, Math.ceil(totalStepDist / 3.4));
            const subDt = dt / subSteps;

            for (let step = 0; step < subSteps; step += 1) {
              ball.x += ball.vx * subDt;
              ball.y += ball.vy * subDt;

              // Wall bounces
              if (ball.x - BALL_R < 6) {
                ball.x = 6 + BALL_R;
                ball.vx = Math.abs(ball.vx);
                if (sfxOnRef.current) fxRef.current?.playWallTick();
              } else if (ball.x + BALL_R > CANVAS_W - 6) {
                ball.x = CANVAS_W - 6 - BALL_R;
                ball.vx = -Math.abs(ball.vx);
                if (sfxOnRef.current) fxRef.current?.playWallTick();
              }
              if (ball.y - BALL_R < 8) {
                ball.y = 8 + BALL_R;
                ball.vy = Math.abs(ball.vy);
                if (sfxOnRef.current) fxRef.current?.playWallTick();
              }

              // Paddle collision with proportional bounce & metallic recoil
              if (
                ball.vy > 0 &&
                ball.y + BALL_R >= PADDLE_Y - PADDLE_H / 2 &&
                ball.y - BALL_R <= PADDLE_Y + PADDLE_H / 2 &&
                Math.abs(ball.x - s.paddleX) <= paddleW / 2 + BALL_R
              ) {
                const hitOffset = Math.max(
                  -0.96,
                  Math.min(0.96, (ball.x - s.paddleX) / (paddleW / 2)),
                );
                const speed = Math.hypot(ball.vx, ball.vy);
                const bounceAngle = hitOffset * (Math.PI * 0.36);
                ball.vx = Math.sin(bounceAngle) * speed;
                ball.vy = -Math.max(70, Math.abs(Math.cos(bounceAngle) * speed));
                ball.y = PADDLE_Y - PADDLE_H / 2 - BALL_R - 1;
                s.paddleRecoil = 4.6;
                s.paddleSquash = 0.2;
                if (sfxOnRef.current) fxRef.current?.playPaddleHit();
              }

              // Sub-stepped Brick collisions
              for (const b of s.bricks) {
                if (b.hp <= 0) continue;
                if (fineTune && ball.piercedIds.has(b.id)) continue;

                const closestX = Math.max(b.x, Math.min(ball.x, b.x + b.w));
                const closestY = Math.max(b.y, Math.min(ball.y, b.y + b.h));
                const dx = ball.x - closestX;
                const dy = ball.y - closestY;

                if (dx * dx + dy * dy <= BALL_R * BALL_R) {
                  const dmg = fineTune ? 2 : 1;
                  b.hp -= dmg;
                  b.hitFlash = 0.1;
                  const broken = b.hp <= 0;
                  s.score += broken ? (b.kind === 'Halluc. Core' ? 400 : 100) : 45;

                  spawnBrickDebris(
                    s.particles,
                    s.shards,
                    b,
                    closestX,
                    closestY,
                    broken,
                    fineTune ? '#FBBF24' : undefined,
                  );

                  if (sfxOnRef.current) {
                    fxRef.current?.playBrickImpact(b.kind, broken);
                  }

                  if (broken && Math.random() < 0.3) {
                    s.capsules.push({
                      x: b.x + b.w / 2,
                      y: b.y + b.h / 2,
                      vy: 90,
                      kind: randomPowerUpKind(),
                    });
                  }

                  if (fineTune) {
                    ball.piercedIds.set(b.id, 0.22);
                  } else {
                    if (Math.abs(dx) > Math.abs(dy)) {
                      ball.vx *= -1;
                    } else {
                      ball.vy *= -1;
                    }
                    if (Math.abs(ball.vy) < 48) {
                      ball.vy = ball.vy >= 0 ? 55 : -55;
                    }
                    break;
                  }
                }
              }
              s.bricks = s.bricks.filter((b) => b.hp > 0);
            }

            ball.trail.push({ x: ball.x, y: ball.y });
            if (ball.trail.length > 16) ball.trail.shift();

            if (ball.y - BALL_R <= CANVAS_H + 10) {
              survivingBalls.push(ball);
            }
          }

          s.balls = survivingBalls;

          if (s.balls.length === 0) {
            s.lives -= 1;
            if (sfxOnRef.current) synthRef.current?.playFail();
            if (s.lives <= 0) {
              s.lives = 0;
              s.phase = 'lost';
            } else {
              s.balls = [createDockedBall(s.nextBallId++, s.paddleX)];
            }
          }

          const nextCaps: FallingCapsule[] = [];
          for (const c of s.capsules) {
            c.y += c.vy * dt;
            if (
              Math.abs(c.y - PADDLE_Y) <= 15 &&
              Math.abs(c.x - s.paddleX) <= paddleW / 2 + 18
            ) {
              s.score += 80;
              const style = POWERUP_STYLES[c.kind];
              if (c.kind === 'RAG') {
                s.ragTimer = 11.0;
              } else if (c.kind === 'TEMP 0.1') {
                s.tempLaserTimer = 7.0;
                s.tempLaserFireCd = 0;
              } else if (c.kind === 'FINE-TUNE') {
                s.fineTuneTimer = 6.0;
              } else if (c.kind === 'MULTI-AGENT') {
                const refBall = s.balls[0];
                if (refBall) {
                  if (refBall.docked) {
                    refBall.docked = false;
                    refBall.vx = 0;
                    refBall.vy = -225;
                  }
                  const speed = Math.max(210, Math.hypot(refBall.vx, refBall.vy));
                  while (s.balls.length < 3) {
                    const spread = s.balls.length === 1 ? -0.45 : 0.45;
                    const baseAngle = Math.atan2(refBall.vy, refBall.vx) + spread;
                    s.balls.push({
                      id: s.nextBallId++,
                      x: refBall.x,
                      y: refBall.y,
                      vx: Math.cos(baseAngle) * speed,
                      vy:
                        Math.abs(Math.sin(baseAngle) * speed) < 60
                          ? -speed * 0.75
                          : Math.sin(baseAngle) * speed,
                      docked: false,
                      trail: [],
                      piercedIds: new Map<number, number>(),
                    });
                  }
                }
              }

              s.bannerText = style.banner;
              s.bannerTimer = 2.0;
              s.paddleSquash = 0.16;
              for (let k = 0; k < 10; k += 1) {
                const ang = (Math.PI * 2 * k) / 10;
                s.particles.push({
                  x: s.paddleX,
                  y: PADDLE_Y - 6,
                  vx: Math.cos(ang) * 90,
                  vy: Math.sin(ang) * 90,
                  life: 0.35,
                  maxLife: 0.35,
                  size: 2.5,
                  color: style.color,
                });
              }
              if (sfxOnRef.current) synthRef.current?.playPowerup();
              continue;
            }
            if (c.y < CANVAS_H + 16) nextCaps.push(c);
          }
          s.capsules = nextCaps;

          if (s.bricks.length === 0 && s.phase === 'playing') {
            if (s.level < 5) {
              s.level += 1;
              s.score += 350;
              s.balls = [createDockedBall(s.nextBallId++, s.paddleX)];
              s.lasers = [];
              s.capsules = [];
              s.bricks = buildBricksForLevel(s.level);
              s.bannerText = LEVEL_NAMES[s.level] ?? `Lv.${s.level}`;
              s.bannerTimer = 2.5;
              if (sfxOnRef.current) synthRef.current?.playLevelUp();
            } else {
              s.score += 750;
              s.phase = 'won';
              if (sfxOnRef.current) synthRef.current?.playWin();
            }
          }
        }
      }

      // Render 3D Material Bricks, Shards & Energy Sphere Canvas
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

        const bg = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
        bg.addColorStop(0, '#050914');
        bg.addColorStop(0.6, '#091122');
        bg.addColorStop(1, '#0B172B');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

        ctx.strokeStyle = 'rgba(34, 211, 238, 0.045)';
        ctx.lineWidth = 1;
        for (let gx = 20; gx < CANVAS_W; gx += 28) {
          ctx.beginPath();
          ctx.moveTo(gx, 6);
          ctx.lineTo(gx, CANVAS_H - 6);
          ctx.stroke();
        }
        for (let gy = 20; gy < CANVAS_H; gy += 28) {
          ctx.beginPath();
          ctx.moveTo(6, gy);
          ctx.lineTo(CANVAS_W - 6, gy);
          ctx.stroke();
        }

        const borderGrad = ctx.createLinearGradient(0, 0, CANVAS_W, CANVAS_H);
        if (s.fineTuneTimer > 0) {
          borderGrad.addColorStop(0, '#FFF5C8');
          borderGrad.addColorStop(0.5, '#F59E0B');
          borderGrad.addColorStop(1, '#F5DC93');
        } else {
          borderGrad.addColorStop(0, '#FFF5C8');
          borderGrad.addColorStop(0.35, '#94A3B8');
          borderGrad.addColorStop(0.7, '#D4AF37');
          borderGrad.addColorStop(1, '#38BDF8');
        }
        ctx.strokeStyle = borderGrad;
        ctx.lineWidth = 2.2;
        ctx.strokeRect(3, 3, CANVAS_W - 6, CANVAS_H - 6);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.lineWidth = 0.8;
        ctx.strokeRect(5.5, 5.5, CANVAS_W - 11, CANVAS_H - 11);

        for (const b of s.bricks) {
          drawMaterialBrick(ctx, b, s.time);
        }

        // Physical tumbling fragments with gravity
        for (const sh of s.shards) {
          ctx.save();
          ctx.globalAlpha = Math.max(0, sh.life / sh.maxLife);
          ctx.translate(sh.x, sh.y);
          ctx.rotate(sh.rot);
          ctx.fillStyle = sh.color;
          ctx.beginPath();
          ctx.moveTo(-sh.w * 0.5, -sh.h * 0.4);
          ctx.lineTo(sh.w * 0.5, -sh.h * 0.2);
          ctx.lineTo(sh.w * 0.35, sh.h * 0.5);
          ctx.lineTo(-sh.w * 0.4, sh.h * 0.4);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = sh.highlight;
          ctx.lineWidth = 0.6;
          ctx.stroke();
          ctx.restore();
        }

        // Falling power-up capsules
        for (const c of s.capsules) {
          const st = POWERUP_STYLES[c.kind];
          ctx.save();
          ctx.shadowColor = st.color;
          ctx.shadowBlur = 9;
          ctx.fillStyle = st.bg;
          ctx.strokeStyle = st.color;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.roundRect(c.x - 32, c.y - 8.5, 64, 17, 6);
          ctx.fill();
          ctx.stroke();
          ctx.shadowBlur = 0;
          ctx.font = '800 7.2px JetBrains Mono, monospace';
          ctx.fillStyle = st.text;
          ctx.textAlign = 'center';
          ctx.fillText(c.kind, c.x, c.y + 3);
          ctx.restore();
        }

        // Paddle lasers
        for (const lz of s.lasers) {
          ctx.save();
          ctx.shadowColor = '#FB923C';
          ctx.shadowBlur = 8;
          ctx.fillStyle = '#FED7AA';
          ctx.fillRect(lz.x - 1.6, lz.y - 7, 3.2, 13);
          ctx.restore();
        }

        // Sparks
        for (const pt of s.particles) {
          ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
          ctx.fillStyle = pt.color;
          ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
        }
        ctx.globalAlpha = 1;

        // Energy Sphere TRUTH + Luminous Cyan/Gold Energy Ball Trail
        const isGolden = s.fineTuneTimer > 0;
        for (const ball of s.balls) {
          if (ball.trail.length > 1) {
            ctx.save();
            ctx.lineCap = 'round';
            for (let idx = 1; idx < ball.trail.length; idx += 1) {
              const frac = idx / ball.trail.length;
              const p0 = ball.trail[idx - 1];
              const p1 = ball.trail[idx];
              // Outer glowing energy wake
              ctx.beginPath();
              ctx.moveTo(p0.x, p0.y);
              ctx.lineTo(p1.x, p1.y);
              ctx.strokeStyle = isGolden
                ? `rgba(245, 220, 147, ${frac * 0.62})`
                : `rgba(0, 230, 255, ${frac * 0.58})`;
              ctx.lineWidth = BALL_R * (0.55 + frac * 1.25);
              ctx.stroke();

              // Inner hot white-gold / cyan plasma filament
              ctx.beginPath();
              ctx.moveTo(p0.x, p0.y);
              ctx.lineTo(p1.x, p1.y);
              ctx.strokeStyle = isGolden
                ? `rgba(255, 251, 235, ${frac * 0.85})`
                : `rgba(224, 249, 255, ${frac * 0.82})`;
              ctx.lineWidth = Math.max(1, BALL_R * frac * 0.48);
              ctx.stroke();
            }
            ctx.restore();
          }

          ctx.save();
          const ballGrad = ctx.createRadialGradient(
            ball.x - 2,
            ball.y - 2,
            0.8,
            ball.x,
            ball.y,
            BALL_R + 1,
          );
          if (isGolden) {
            ballGrad.addColorStop(0, '#FFFFFF');
            ballGrad.addColorStop(0.4, '#FFF2B8');
            ballGrad.addColorStop(0.75, '#D4AF37');
            ballGrad.addColorStop(1, '#785A12');
          } else {
            ballGrad.addColorStop(0, '#FFFFFF');
            ballGrad.addColorStop(0.38, '#A5F3FC');
            ballGrad.addColorStop(0.75, '#00E6FF');
            ballGrad.addColorStop(1, '#075985');
          }
          ctx.beginPath();
          ctx.arc(ball.x, ball.y, BALL_R, 0, Math.PI * 2);
          ctx.fillStyle = ballGrad;
          ctx.shadowColor = isGolden ? '#F5DC93' : '#00E6FF';
          ctx.shadowBlur = isGolden ? 16 : 14;
          ctx.fill();
          ctx.shadowBlur = 0;

          // Glossy glass-orb specular catchlight
          ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
          ctx.beginPath();
          ctx.ellipse(ball.x - 2, ball.y - 2.2, 2.0, 1.1, -0.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          ctx.font = '700 7px JetBrains Mono, monospace';
          ctx.fillStyle = isGolden ? '#F6E29C' : '#A5F3FC';
          ctx.textAlign = 'center';
          ctx.fillText('TRUTH', ball.x, ball.y - 9);
        }

        // Brushed Chrome & Champagne-Gold Metallic Paddle with Glowing Cyan Core Strip
        ctx.save();
        const scaleX = 1 + s.paddleSquash * 0.55;
        const scaleY = 1 - s.paddleSquash;
        ctx.translate(s.paddleX, PADDLE_Y + s.paddleRecoil);
        ctx.scale(scaleX, scaleY);

        const pLeft = -paddleW / 2;
        const pTop = -PADDLE_H / 2;
        const pGrad = ctx.createLinearGradient(pLeft, pTop, pLeft, pTop + PADDLE_H);
        pGrad.addColorStop(0, '#F8FAFC');
        pGrad.addColorStop(0.24, '#CBD5E1');
        pGrad.addColorStop(0.52, '#64748B');
        pGrad.addColorStop(0.82, '#334155');
        pGrad.addColorStop(1, '#0F172A');
        ctx.fillStyle = pGrad;
        ctx.strokeStyle =
          s.tempLaserTimer > 0 ? '#00E6FF' : s.ragTimer > 0 ? '#67E8F9' : '#F5DC93';
        ctx.shadowColor = s.tempLaserTimer > 0 ? '#00E6FF' : '#D4AF37';
        ctx.shadowBlur = 11;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(pLeft, pTop, paddleW, PADDLE_H, 5);
        ctx.fill();
        ctx.stroke();
        ctx.shadowBlur = 0;

        // Champagne-gold chamfered metallic end-caps
        const capW = 11;
        const capGrad = ctx.createLinearGradient(0, pTop, 0, pTop + PADDLE_H);
        capGrad.addColorStop(0, '#FFF7D6');
        capGrad.addColorStop(0.45, '#D4AF37');
        capGrad.addColorStop(1, '#6E5210');
        ctx.fillStyle = capGrad;
        ctx.beginPath();
        ctx.roundRect(pLeft + 0.6, pTop + 0.6, capW, PADDLE_H - 1.2, [4.5, 1, 1, 4.5]);
        ctx.roundRect(
          pLeft + paddleW - capW - 0.6,
          pTop + 0.6,
          capW,
          PADDLE_H - 1.2,
          [1, 4.5, 4.5, 1],
        );
        ctx.fill();

        // Top brushed chrome specular highlight strip
        ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.fillRect(pLeft + capW + 2, pTop + 1.2, paddleW - capW * 2 - 4, 1.6);

        // Glowing cyan core energy strip recessed along the paddle
        const coreColor = s.fineTuneTimer > 0 ? '#F5DC93' : '#00E6FF';
        ctx.fillStyle = '#06101F';
        ctx.fillRect(pLeft + capW + 2, pTop + PADDLE_H - 3.6, paddleW - capW * 2 - 4, 2.4);
        ctx.save();
        ctx.shadowColor = coreColor;
        ctx.shadowBlur = 8;
        ctx.fillStyle = coreColor;
        ctx.fillRect(pLeft + capW + 3, pTop + PADDLE_H - 3.1, paddleW - capW * 2 - 6, 1.4);
        ctx.restore();

        // Edge laser emitters
        ctx.fillStyle = s.tempLaserTimer > 0 ? '#00E6FF' : '#FFF5C8';
        ctx.fillRect(pLeft + 4, pTop - 3, 4, 4);
        ctx.fillRect(pLeft + paddleW - 8, pTop - 3, 4, 4);

        ctx.font = '800 7.4px JetBrains Mono, monospace';
        ctx.fillStyle = '#0B1220';
        ctx.textAlign = 'center';
        ctx.fillText('SYSTEM PROMPT', 0, 2.3);
        ctx.restore();

        // Banner overlay
        if (s.bannerTimer > 0 && s.phase === 'playing' && !pausedRef.current) {
          ctx.fillStyle = 'rgba(7, 11, 20, 0.88)';
          ctx.strokeStyle = 'rgba(34, 211, 238, 0.5)';
          ctx.lineWidth = 1;
          ctx.fillRect(20, CANVAS_H / 2 + 12, CANVAS_W - 40, 26);
          ctx.strokeRect(20, CANVAS_H / 2 + 12, CANVAS_W - 40, 26);
          ctx.font = '700 10px JetBrains Mono, monospace';
          ctx.fillStyle = '#FDE68A';
          ctx.textAlign = 'center';
          ctx.fillText(s.bannerText, CANVAS_W / 2, CANVAS_H / 2 + 29);
        }

        if (pausedRef.current) {
          ctx.fillStyle = 'rgba(5, 9, 20, 0.76)';
          ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
          ctx.textAlign = 'center';
          ctx.font = '800 18px JetBrains Mono, monospace';
          ctx.fillStyle = '#F6E29C';
          ctx.fillText('PAUSA', CANVAS_W / 2, CANVAS_H / 2 - 4);
          ctx.font = '700 10px JetBrains Mono, monospace';
          ctx.fillStyle = '#00E6FF';
          ctx.fillText('Premi P o Riprendi per continuare', CANVAS_W / 2, CANVAS_H / 2 + 18);
        } else if (s.phase === 'won' || s.phase === 'lost') {
          ctx.fillStyle = 'rgba(5, 9, 20, 0.86)';
          ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
          ctx.textAlign = 'center';
          ctx.font = '800 17px Inter, sans-serif';
          ctx.fillStyle = s.phase === 'won' ? '#4ADE80' : '#FCA5A5';
          ctx.fillText(
            s.phase === 'won' ? 'GROUND TRUTH VERIFIED ✓' : 'CONTEXT EXHAUSTED',
            CANVAS_W / 2,
            CANVAS_H / 2 - 12,
          );
          ctx.font = '700 13px JetBrains Mono, monospace';
          ctx.fillStyle = '#22D3EE';
          ctx.fillText(`SCORE: ${s.score} · LV ${s.level}/5`, CANVAS_W / 2, CANVAS_H / 2 + 16);
        }

        ctx.textAlign = 'left';
        ctx.restore();
      }

      hudAccum += dt;
      if (hudAccum >= 0.08) {
        hudAccum = 0;
        setHud({
          level: s.level,
          score: s.score,
          lives: s.lives,
          phase: s.phase,
          ballCount: s.balls.length,
          ballDocked: s.balls.some((b) => b.docked),
          ragActive: s.ragTimer > 0,
          tempLaserActive: s.tempLaserTimer > 0,
          fineTuneActive: s.fineTuneTimer > 0,
          laserReady: s.manualLaserCd <= 0,
        });
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [handleLaser, handleLaunch, resetGame]);

  const { boxRef, size: fit } = useFitBox(CANVAS_W / CANVAS_H);

  const hudStyle: CSSProperties = {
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
  };

  const hudTop = (
    <div className="mono" style={hudStyle} title={`Lv.${hud.level}/5 · ${LEVEL_NAMES[hud.level]}`}>
      <span style={{ color: '#A5F3FC' }}>LV{hud.level}/5</span>
      <span style={{ color: '#F6E29C' }}>{hud.score}</span>
      <span style={{ color: hud.lives > 1 ? '#4ADE80' : '#F43F5E' }}>{'♥'.repeat(hud.lives) || '0'}</span>
    </div>
  );

  const audioButtons = (
    <>
      <div
        className="mono"
        style={{ position: 'absolute', top: 6, left: 6, display: 'flex', gap: 4, zIndex: 2, pointerEvents: 'none', fontSize: '0.66rem', fontWeight: 800 }}
      >
        {hud.ragActive && <span className="badge badge-cyan mono">RAG</span>}
        {hud.tempLaserActive && <span className="badge badge-amber mono">TEMP 0.1</span>}
        {hud.fineTuneActive && <span className="badge badge-amber mono">FINE-TUNE</span>}
        {hud.ballCount > 1 && <span className="badge badge-success mono">x{hud.ballCount}</span>}
      </div>
    <div style={{ position: 'absolute', top: 6, right: 6, display: 'flex', gap: 6, zIndex: 2 }}>
      <button
        type="button"
        className={`btn ${musicOn ? 'btn-primary' : 'btn-secondary'}`}
        onClick={toggleMusic}
        aria-pressed={musicOn}
        aria-label="Attiva o disattiva musica"
        style={{ minHeight: 36, minWidth: 36, padding: 0, justifyContent: 'center', opacity: 0.88 }}
      >
        <Music size={15} />
      </button>
      <button
        type="button"
        className={`btn ${sfxOn ? 'btn-secondary' : 'btn-ghost'}`}
        onClick={() => setSfxOn((v) => !v)}
        aria-pressed={sfxOn}
        aria-label="Attiva o disattiva SFX"
        style={{ minHeight: 36, minWidth: 36, padding: 0, justifyContent: 'center', opacity: 0.88 }}
      >
        {sfxOn ? <Volume2 size={15} /> : <VolumeX size={15} />}
      </button>
    </div>
    </>
  );

  return (
    <ArcadeStage
      title="Prompt Arkanoid · Ground Truth"
      subtitle={LEVEL_NAMES[hud.level]}
      tutorialHint={
        hud.ballDocked
          ? 'Tocca o premi LAUNCH per lanciare TRUTH · Trascina sul campo per guidare il paddle'
          : 'Trascina il dito sul campo o usa ← → · Premi LASER per colpi ausiliari'
      }
      paused={paused}
      onTogglePause={handleTogglePause}
      onRestart={resetGame}
      preferLandscape
      hudTop={hudTop}
      overlayControls={
        <VirtualJoypad
          mode="2way"
          labelA="LAUNCH"
          toneA="cyan"
          labelB="LASER"
          toneB="amber"
          onChange={handleJoypadChange}
          onPressA={handleLaunch}
          onPressB={handleLaser}
        />
      }
    >
      <div
        ref={boxRef}
        style={{
          position: 'relative',
          flex: '1 1 0',
          minHeight: 0,
          width: '100%',
          overflow: 'hidden',
          background: '#050914',
        }}
      >
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <canvas
          ref={canvasRef}
          width={CANVAS_W * DPR}
          height={CANVAS_H * DPR}
          style={{
            width: fit.w || undefined,
            height: fit.h || undefined,
            display: 'block',
            borderRadius: 10,
            touchAction: 'none',
          }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            draggingRef.current = true;
            movePaddleFromPointer(e.clientX);
            if (simRef.current.balls.some((b) => b.docked)) {
              handleLaunch();
            }
          }}
          onPointerMove={(e) => {
            if (!draggingRef.current) return;
            movePaddleFromPointer(e.clientX);
          }}
          onPointerUp={() => {
            draggingRef.current = false;
          }}
          onPointerCancel={() => {
            draggingRef.current = false;
          }}
        />
        </div>
        {audioButtons}
      </div>
    </ArcadeStage>
  );
}
