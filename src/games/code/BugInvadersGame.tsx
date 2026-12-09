import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Music, Shield, Volume2, VolumeX } from 'lucide-react';
import { useFitBox } from './useFitBox';
import { ArcadeStage } from '../../components/ArcadeStage';
import { VirtualJoypad } from '../../components/VirtualJoypad';
import type { JoypadState } from '../../components/VirtualJoypad';
import { pollPrimaryGamepad } from '../../hooks/useGamepad';
import { ChiptuneSynth } from '../../utils/chiptune';

type BugKind = 'NullPtr' | 'RaceCond' | 'MemLeak' | 'Heisenbug';
type WeaponKind = 'SINGLE' | 'DOUBLE' | 'TRIPLE' | 'BEAM';
type PowerUpKind = 'DOUBLE' | 'TRIPLE' | 'BEAM' | 'SHIELD';
type GamePhase = 'ready' | 'playing' | 'won' | 'lost';

interface StarPoint {
  x: number;
  y: number;
  speed: number;
  size: number;
  layer: 0 | 1 | 2;
  alpha: number;
}

interface BugEnemy {
  id: number;
  kind: BugKind;
  x: number;
  y: number;
  baseX: number;
  w: number;
  h: number;
  hp: number;
  maxHp: number;
  scale: number;
  phase: number;
  hitFlash: number;
  color: string;
}

interface LaserBolt {
  x: number;
  y: number;
  vx: number;
  vy: number;
  fromEnemy: boolean;
  piercing: boolean;
  hitIds: Set<number>;
  label?: string;
  color: string;
}

interface PowerUpCapsule {
  x: number;
  y: number;
  vy: number;
  kind: PowerUpKind;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface ShockRing {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  color: string;
}

interface MonolithBoss {
  active: boolean;
  level: number;
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  hp: number;
  maxHp: number;
  fireTimer: number;
  salvoCount: number;
  hitFlash: number;
  dropTimer: number;
}

const CANVAS_W = 380;
const CANVAS_H = 312;
const DPR = 3;
const PLAYER_Y = CANVAS_H - 28;
const PLAYER_W = 38;
const INVULN_DURATION = 1.6;

const BUG_COLORS: Record<BugKind, string> = {
  NullPtr: '#00E6FF',
  RaceCond: '#D4AF37',
  MemLeak: '#A855F7',
  Heisenbug: '#10B981',
};

const WEAPON_COLORS: Record<WeaponKind, string> = {
  SINGLE: '#D4AF37',
  DOUBLE: '#00E6FF',
  TRIPLE: '#FBBF24',
  BEAM: '#F472B6',
};

const POWERUP_META: Record<
  PowerUpKind,
  { badge: string; short: string; color: string; bg: string; banner: string }
> = {
  DOUBLE: {
    badge: '⚡ DOUBLE PATCH',
    short: '⚡2x PATCH',
    color: '#00E6FF',
    bg: 'rgba(0, 230, 255, 0.22)',
    banner: '⚡ DOUBLE PATCH · Doppio laser parallelo!',
  },
  TRIPLE: {
    badge: '🔱 TRIPLE REFACTOR',
    short: '🔱3x FAN',
    color: '#D4AF37',
    bg: 'rgba(212, 175, 55, 0.24)',
    banner: '🔱 TRIPLE REFACTOR · Ventaglio 3 colpi!',
  },
  BEAM: {
    badge: '🚀 INCREMENTAL BEAM',
    short: '🚀 BEAM',
    color: '#F472B6',
    bg: 'rgba(244, 114, 182, 0.22)',
    banner: '🚀 INCREMENTAL BEAM · Raggio perforante!',
  },
  SHIELD: {
    badge: '🛡️ UNIT TEST SHIELD',
    short: '🛡️ SHIELD',
    color: '#10B981',
    bg: 'rgba(16, 185, 129, 0.22)',
    banner: '🛡️ UNIT TEST SHIELD · Scudo attivo (2 colpi)!',
  },
};

const LEVEL_TITLES: Record<number, string> = {
  1: 'LV.1 · NullPtr & RaceCond',
  2: 'LV.2 · MemLeak & Heisenbug',
  3: 'LV.3 · BOSS LEGACY MONOLITH',
  4: 'LV.4 · Production Incident',
  5: 'LV.5 · FINAL MONOLITH OMEGA',
};

function createStars(): StarPoint[] {
  const stars: StarPoint[] = [];
  for (let i = 0; i < 72; i += 1) {
    const layer = (i % 3) as 0 | 1 | 2;
    stars.push({
      x: Math.random() * CANVAS_W,
      y: Math.random() * CANVAS_H,
      speed: layer === 0 ? 14 : layer === 1 ? 28 : 54,
      size: layer === 0 ? 1.0 : layer === 1 ? 1.5 : 2.1,
      layer,
      alpha: layer === 0 ? 0.32 : layer === 1 ? 0.56 : 0.85,
    });
  }
  return stars;
}

function createLevelEnemies(level: number): BugEnemy[] {
  const list: BugEnemy[] = [];
  let id = 1;

  const pushGrid = (rows: BugKind[], cols: number, startY: number, rowGap: number) => {
    const span = CANVAS_W - 88;
    const stepX = cols > 1 ? span / (cols - 1) : 0;
    for (let r = 0; r < rows.length; r += 1) {
      const kind = rows[r];
      const hp = kind === 'MemLeak' ? 2 : kind === 'Heisenbug' && level >= 4 ? 2 : 1;
      for (let c = 0; c < cols; c += 1) {
        const x = 44 + c * stepX;
        const y = Math.min(118, Math.max(34, startY + r * rowGap));
        list.push({
          id: id++,
          kind,
          x,
          baseX: x,
          y,
          w: 34,
          h: 22,
          hp,
          maxHp: hp,
          scale: 1,
          phase: (r * 0.9 + c * 0.7) % (Math.PI * 2),
          hitFlash: 0,
          color: BUG_COLORS[kind],
        });
      }
    }
  };

  if (level === 1) {
    pushGrid(['RaceCond', 'NullPtr', 'NullPtr'], 6, 36, 30);
  } else if (level === 2) {
    pushGrid(['MemLeak', 'Heisenbug', 'RaceCond', 'NullPtr'], 6, 34, 27);
  } else if (level === 4) {
    pushGrid(['Heisenbug', 'MemLeak', 'RaceCond', 'NullPtr'], 7, 34, 27);
  } else if (level === 5) {
    pushGrid(['RaceCond'], 4, 106, 28);
  }

  return list;
}

function randomPowerUpKind(): PowerUpKind {
  const pool: PowerUpKind[] = ['DOUBLE', 'TRIPLE', 'BEAM', 'SHIELD'];
  return pool[Math.floor(Math.random() * pool.length)];
}

function spawnExplosion(
  particles: Particle[],
  rings: ShockRing[],
  x: number,
  y: number,
  color: string,
  count: number,
  speedScale = 1,
): void {
  const palette = [color, '#FFFFFF', '#D4AF37', '#00E6FF'];
  for (let i = 0; i < count; i += 1) {
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
    const spd = (38 + Math.random() * 120) * speedScale;
    const life = 0.28 + Math.random() * 0.36;
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * spd,
      vy: Math.sin(angle) * spd,
      life,
      maxLife: life,
      size: 1.8 + Math.random() * 2.5,
      color: palette[i % palette.length],
    });
  }
  if (count >= 10) {
    rings.push({
      x,
      y,
      radius: 4,
      maxRadius: 18 * speedScale,
      life: 0.28,
      maxLife: 0.28,
      color,
    });
  }
}

/** Draws animated eye with periodic blink + horizontal player tracking */
function drawAnimatedBugEye(
  ctx: CanvasRenderingContext2D,
  ex: number,
  ey: number,
  r: number,
  pupilColor: string,
  lookX: number,
  blinkWave: number,
): void {
  const isBlinking = blinkWave > 0.94;
  ctx.save();
  if (isBlinking) {
    ctx.strokeStyle = pupilColor;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(ex - r, ey);
    ctx.lineTo(ex + r, ey);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#070B14';
    ctx.beginPath();
    ctx.arc(ex, ey, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = pupilColor;
    ctx.beginPath();
    ctx.arc(ex + lookX * (r * 0.35), ey + 0.3, r * 0.65, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(ex - r * 0.25, ey - r * 0.3, Math.max(0.55, r * 0.24), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Detailed articulated cyber-insect sprites with animated eyes, legs & antennae */
function drawDetailedBugSprite(
  ctx: CanvasRenderingContext2D,
  e: BugEnemy,
  time: number,
  playerX: number,
): void {
  ctx.save();
  ctx.translate(e.x, e.y);
  ctx.scale(e.scale, e.scale);

  let alpha = 1;
  if (e.kind === 'Heisenbug') {
    alpha = 0.36 + 0.64 * (0.5 + 0.5 * Math.sin(time * 7.2 + e.phase));
  }
  ctx.globalAlpha = alpha;

  const isHit = e.hitFlash > 0;
  const primary = isHit ? '#FFFFFF' : e.color;
  const lookX = Math.max(-1, Math.min(1, (playerX - e.x) / 140));
  const blinkWave = Math.sin(time * 2.1 + e.phase * 1.9);
  const legCycle = time * 10 + e.phase;

  ctx.shadowColor = primary;
  ctx.shadowBlur = isHit ? 14 : 7;

  if (e.kind === 'NullPtr') {
    // Cyber-Scarab Beetle: 6 articulated legs + segmented carapace + tracking eyes
    ctx.strokeStyle = isHit ? '#FFFFFF' : '#38BDF8';
    ctx.lineWidth = 1.4;
    ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      for (let l = 0; l < 3; l += 1) {
        const yOff = -4 + l * 4.5;
        const step = Math.sin(legCycle + l * 1.4 + (side > 0 ? 0 : Math.PI)) * 2.4;
        ctx.beginPath();
        ctx.moveTo(side * 10, yOff);
        ctx.lineTo(side * 14.5, yOff - 1.5 + step * 0.5);
        ctx.lineTo(side * 16.5, yOff + 3 + step);
        ctx.stroke();
      }
      // Curved sensory antennae
      const ant = Math.sin(time * 8 + e.phase) * 1.4;
      ctx.beginPath();
      ctx.moveTo(side * 4, -9);
      ctx.quadraticCurveTo(side * 8, -14 + ant, side * 11, -13 + ant);
      ctx.stroke();
    }

    // 3D Shaded Armored Carapace with specular dome sheen
    const shellGrad = ctx.createRadialGradient(-3.5, -4.5, 1.5, 0, 0, 14);
    shellGrad.addColorStop(0, isHit ? '#FFFFFF' : '#7DD3FC');
    shellGrad.addColorStop(0.42, isHit ? '#E2E8F0' : '#0EA5E9');
    shellGrad.addColorStop(0.75, '#0C3B59');
    shellGrad.addColorStop(1, '#061522');
    ctx.fillStyle = shellGrad;
    ctx.strokeStyle = primary;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(0, 0, 11.5, 9.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Carapace seam + glossy top specular catchlight
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.38)';
    ctx.beginPath();
    ctx.ellipse(-3.5, -5.2, 4.2, 1.6, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.beginPath();
    ctx.moveTo(0, -8.5);
    ctx.lineTo(0, 8.5);
    ctx.stroke();

    // Expressive tracking eyes
    drawAnimatedBugEye(ctx, -4.4, -3.5, 2.7, '#F43F5E', lookX, blinkWave);
    drawAnimatedBugEye(ctx, 4.4, -3.5, 2.7, '#F43F5E', lookX, blinkWave);
  } else if (e.kind === 'RaceCond') {
    // Twin-Core Hornet: fluttering wings + pincers + darting eyes
    const tilt = Math.sin(time * 12 + e.phase) * 0.12;
    ctx.rotate(tilt);

    // Translucent vibrating wings
    const wingFlap = Math.sin(time * 34 + e.phase) * 3.2;
    ctx.fillStyle = 'rgba(0, 230, 255, 0.25)';
    ctx.strokeStyle = 'rgba(0, 230, 255, 0.72)';
    ctx.lineWidth = 0.9;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(side * 11, -3 + wingFlap * 0.4, 7, 3.6, side * -0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Articulated pincers & legs
    ctx.strokeStyle = '#F6E29C';
    ctx.lineWidth = 1.4;
    for (const side of [-1, 1]) {
      const pinch = Math.sin(time * 14 + e.phase) * 1.5;
      ctx.beginPath();
      ctx.moveTo(side * 3.5, 7);
      ctx.lineTo(side * (5.5 - pinch), 11.5);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(side * 8, 1);
      ctx.lineTo(side * 14, 5 + Math.sin(legCycle + side) * 2);
      ctx.stroke();
    }

    // Gold-Obsidian Hornet Thorax
    const bodyGrad = ctx.createLinearGradient(-10, -9, 10, 9);
    bodyGrad.addColorStop(0, isHit ? '#FFFFFF' : '#FFF2B8');
    bodyGrad.addColorStop(0.45, isHit ? '#F8FAFC' : '#D4AF37');
    bodyGrad.addColorStop(1, '#58410A');
    ctx.fillStyle = bodyGrad;
    ctx.strokeStyle = '#FFF2B8';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -10.5);
    ctx.lineTo(10, -2);
    ctx.lineTo(6.5, 8.5);
    ctx.lineTo(0, 5.5);
    ctx.lineTo(-6.5, 8.5);
    ctx.lineTo(-10, -2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.shadowBlur = 0;
    drawAnimatedBugEye(ctx, -4, -2, 2.5, '#00E6FF', lookX, blinkWave);
    drawAnimatedBugEye(ctx, 4, -2, 2.5, '#00E6FF', lookX, blinkWave);
  } else if (e.kind === 'MemLeak') {
    // Bio-Mechanical Kraken Parasite: pulsing dome + wriggling tentacles + 3 eyes
    const pulse = 1 + 0.05 * Math.sin(time * 5 + e.phase);
    ctx.scale(pulse, pulse);

    // 6 Wriggling Tentacles underneath
    ctx.strokeStyle = isHit ? '#FFFFFF' : '#C084FC';
    ctx.lineWidth = 1.7;
    ctx.lineCap = 'round';
    for (let t = 0; t < 6; t += 1) {
      const tx = -9 + t * 3.6;
      const sway = Math.sin(time * 7 + e.phase + t * 0.9) * 2.8;
      ctx.beginPath();
      ctx.moveTo(tx, 5);
      ctx.quadraticCurveTo(tx + sway * 0.6, 9.5, tx + sway, 13);
      ctx.stroke();
    }

    const domeGrad = ctx.createRadialGradient(-3.5, -4.5, 1.5, 0, -1, 14);
    domeGrad.addColorStop(0, isHit ? '#FFFFFF' : '#F0ABFC');
    domeGrad.addColorStop(0.45, isHit ? '#E2E8F0' : '#9333EA');
    domeGrad.addColorStop(1, '#2E1065');
    ctx.fillStyle = domeGrad;
    ctx.strokeStyle = primary;
    ctx.lineWidth = e.hp > 1 ? 1.8 : 1.3;
    ctx.beginPath();
    ctx.arc(0, 0, 11.5, Math.PI, 0);
    ctx.quadraticCurveTo(12, 7.5, 0, 7.5);
    ctx.quadraticCurveTo(-12, 7.5, -11.5, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.beginPath();
    ctx.ellipse(-4, -5.8, 3.8, 1.5, -0.4, 0, Math.PI * 2);
    ctx.fill();
    drawAnimatedBugEye(ctx, -5, 0, 2.3, '#FDE047', lookX, blinkWave);
    drawAnimatedBugEye(ctx, 0, -2.8, 2.7, '#F43F5E', lookX, Math.sin(time * 2.5 + e.phase));
    drawAnimatedBugEye(ctx, 5, 0, 2.3, '#FDE047', lookX, blinkWave);
  } else {
    // Heisenbug: Quantum Mantis / Glitch Moth with afterimage & scythe arms
    ctx.save();
    ctx.globalAlpha = alpha * 0.35;
    ctx.strokeStyle = '#00E6FF';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-2.5, -10);
    ctx.lineTo(12.5, 0);
    ctx.lineTo(-2.5, 10);
    ctx.lineTo(-16.5, 0);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();

    // Scythe forelimbs & antennae
    ctx.strokeStyle = primary;
    ctx.lineWidth = 1.5;
    for (const side of [-1, 1]) {
      const wave = Math.sin(legCycle + side) * 2.2;
      ctx.beginPath();
      ctx.moveTo(side * 7, 2);
      ctx.lineTo(side * 14, -2 + wave);
      ctx.lineTo(side * 12, 6 + wave);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(side * 3, -8);
      ctx.lineTo(side * 7, -14 - wave * 0.3);
      ctx.stroke();
    }

    const grad = ctx.createLinearGradient(-12, -9, 12, 9);
    grad.addColorStop(0, isHit ? '#FFFFFF' : '#34D399');
    grad.addColorStop(0.55, '#065F46');
    grad.addColorStop(1, '#022C22');
    ctx.fillStyle = grad;
    ctx.strokeStyle = primary;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(12, -2);
    ctx.lineTo(7, 8.5);
    ctx.lineTo(-7, 8.5);
    ctx.lineTo(-12, -2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.shadowBlur = 0;
    drawAnimatedBugEye(ctx, -4.2, -1.5, 2.6, '#A7F3D0', lookX, blinkWave);
    drawAnimatedBugEye(ctx, 4.2, -1.5, 2.6, '#A7F3D0', lookX, blinkWave);
  }

  ctx.shadowBlur = 0;
  ctx.globalAlpha = 1;
  ctx.font = '700 6.5px JetBrains Mono, monospace';
  ctx.fillStyle = 'rgba(226, 232, 240, 0.86)';
  ctx.textAlign = 'center';
  ctx.fillText(e.kind, 0, 19);
  ctx.restore();
}

export function BugInvadersGame() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const synthRef = useRef<ChiptuneSynth | null>(null);
  const lastTsRef = useRef<number>(performance.now());
  const endAtRef = useRef<number>(0);
  const bounceCooldownRef = useRef<number>(0);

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
  const [autoFire, setAutoFire] = useState<boolean>(false);

  const sfxOnRef = useRef<boolean>(true);
  sfxOnRef.current = sfxOn;
  const autoFireRef = useRef<boolean>(false);
  autoFireRef.current = autoFire;

  const simRef = useRef({
    level: 1,
    score: 0,
    hp: 3,
    shieldHits: 0,
    phase: 'ready' as GamePhase,
    playerX: CANVAS_W / 2,
    playerBank: 0,
    invulnTimer: 0,
    shieldFlash: 0,
    fireCooldown: 0,
    weapon: 'SINGLE' as WeaponKind,
    weaponTimer: 0,
    enemyDir: 1,
    enemyFireTimer: 1.25,
    time: 0,
    stars: createStars(),
    enemies: createLevelEnemies(1),
    boss: {
      active: false,
      level: 3,
      x: CANVAS_W / 2,
      y: 62,
      w: 150,
      h: 46,
      vx: 78,
      hp: 28,
      maxHp: 28,
      fireTimer: 0.9,
      salvoCount: 0,
      hitFlash: 0,
      dropTimer: 6.5,
    } as MonolithBoss,
    bolts: [] as LaserBolt[],
    powerUps: [] as PowerUpCapsule[],
    particles: [] as Particle[],
    rings: [] as ShockRing[],
    bannerText: LEVEL_TITLES[1],
    bannerTimer: 0,
  });

  const [hud, setHud] = useState({
    level: 1,
    score: 0,
    hp: 3,
    shieldHits: 0,
    phase: 'ready' as GamePhase,
    weapon: 'SINGLE' as WeaponKind,
    weaponTimer: 0,
    bossHp: 0,
    bossMaxHp: 28,
  });

  useEffect(() => {
    const synth = new ChiptuneSynth();
    synthRef.current = synth;
    synth.startMusic('arcade-pulse');
    return () => {
      synth.dispose();
      synthRef.current = null;
    };
  }, []);

  useEffect(() => {
    synthRef.current?.setLocalMuted(paused || !musicOn);
  }, [paused, musicOn]);

  const syncHudNow = useCallback(() => {
    const s = simRef.current;
    setHud({
      level: s.level,
      score: s.score,
      hp: s.hp,
      shieldHits: s.shieldHits,
      phase: s.phase,
      weapon: s.weaponTimer > 0 ? s.weapon : 'SINGLE',
      weaponTimer: s.weaponTimer,
      bossHp: s.boss.active ? s.boss.hp : 0,
      bossMaxHp: s.boss.maxHp,
    });
  }, []);

  const resetGame = useCallback(() => {
    const s = simRef.current;
    lastTsRef.current = performance.now();
    bounceCooldownRef.current = 0;
    s.level = 1;
    s.score = 0;
    s.hp = 3;
    s.shieldHits = 0;
    s.phase = 'ready';
    s.playerX = CANVAS_W / 2;
    s.playerBank = 0;
    s.invulnTimer = 0;
    s.shieldFlash = 0;
    s.fireCooldown = 0;
    s.weapon = 'SINGLE';
    s.weaponTimer = 0;
    s.enemyDir = 1;
    s.enemyFireTimer = 1.25;
    s.enemies = createLevelEnemies(1);
    s.boss = {
      active: false,
      level: 3,
      x: CANVAS_W / 2,
      y: 62,
      w: 150,
      h: 46,
      vx: 78,
      hp: 28,
      maxHp: 28,
      fireTimer: 0.9,
      salvoCount: 0,
      hitFlash: 0,
      dropTimer: 6.5,
    };
    s.bolts = [];
    s.powerUps = [];
    s.particles = [];
    s.rings = [];
    s.bannerText = LEVEL_TITLES[1];
    s.bannerTimer = 0;
    setPaused(false);
    syncHudNow();
  }, [syncHudNow]);

  const firePatch = useCallback(() => {
    if (pausedRef.current) return;
    const s = simRef.current;
    if (s.phase === 'won' || s.phase === 'lost') {
      if (performance.now() - endAtRef.current < 700) return;
      resetGame();
      return;
    }
    if (s.phase === 'ready') {
      lastTsRef.current = performance.now();
      s.phase = 'playing';
      s.invulnTimer = 0.65;
      s.bannerText = LEVEL_TITLES[s.level];
      s.bannerTimer = 2.0;
      syncHudNow();
    }
    if (s.phase !== 'playing' || s.fireCooldown > 0) return;

    const weapon = s.weaponTimer > 0 ? s.weapon : 'SINGLE';
    if (weapon === 'DOUBLE') {
      s.fireCooldown = 0.18;
      s.bolts.push(
        {
          x: s.playerX - 11,
          y: PLAYER_Y - 14,
          vx: 0,
          vy: -340,
          fromEnemy: false,
          piercing: false,
          hitIds: new Set<number>(),
          color: '#00E6FF',
        },
        {
          x: s.playerX + 11,
          y: PLAYER_Y - 14,
          vx: 0,
          vy: -340,
          fromEnemy: false,
          piercing: false,
          hitIds: new Set<number>(),
          color: '#00E6FF',
        },
      );
    } else if (weapon === 'TRIPLE') {
      s.fireCooldown = 0.21;
      s.bolts.push(
        {
          x: s.playerX - 8,
          y: PLAYER_Y - 13,
          vx: -72,
          vy: -322,
          fromEnemy: false,
          piercing: false,
          hitIds: new Set<number>(),
          color: '#D4AF37',
        },
        {
          x: s.playerX,
          y: PLAYER_Y - 16,
          vx: 0,
          vy: -338,
          fromEnemy: false,
          piercing: false,
          hitIds: new Set<number>(),
          color: '#F6E29C',
        },
        {
          x: s.playerX + 8,
          y: PLAYER_Y - 13,
          vx: 72,
          vy: -322,
          fromEnemy: false,
          piercing: false,
          hitIds: new Set<number>(),
          color: '#D4AF37',
        },
      );
    } else if (weapon === 'BEAM') {
      s.fireCooldown = 0.24;
      s.bolts.push({
        x: s.playerX,
        y: PLAYER_Y - 16,
        vx: 0,
        vy: -395,
        fromEnemy: false,
        piercing: true,
        hitIds: new Set<number>(),
        color: '#F472B6',
      });
    } else {
      s.fireCooldown = 0.19;
      s.bolts.push({
        x: s.playerX,
        y: PLAYER_Y - 15,
        vx: 0,
        vy: -328,
        fromEnemy: false,
        piercing: false,
        hitIds: new Set<number>(),
        color: '#D4AF37',
      });
    }

    if (sfxOnRef.current) {
      synthRef.current?.playShoot();
    }
  }, [resetGame, syncHudNow]);

  const toggleMusic = useCallback(() => {
    setMusicOn((prev) => !prev);
  }, []);

  const toggleAutoFire = useCallback(() => {
    setAutoFire((prev) => !prev);
  }, []);

  const handleTogglePause = useCallback(() => {
    setPaused((prev) => !prev);
  }, []);

  const handleJoypadChange = useCallback((state: JoypadState) => {
    joypadRef.current = state;
  }, []);

  useEffect(() => {
    let rafId = 0;
    lastTsRef.current = performance.now();
    let hudAccum = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.035, Math.max(0.001, (now - lastTsRef.current) / 1000));
      lastTsRef.current = now;

      const pad = pollPrimaryGamepad();
      const prevPad = prevPadRef.current;
      if (pad.connected) {
        if (pad.pausePressed && !prevPad.pausePressed) {
          setPaused((p) => !p);
        }
        if (!pausedRef.current) {
          if (pad.actionA && !prevPad.actionA) {
            firePatch();
          }
          if (pad.actionB && !prevPad.actionB) {
            setAutoFire((prev) => !prev);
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
      const fireHeld = joy.actionA || (pad.connected && pad.actionA);

      if (!pausedRef.current) {
        s.time += dt;
        s.playerBank += (moveX * 0.24 - s.playerBank) * Math.min(1, dt * 12);

        for (const star of s.stars) {
          star.y += star.speed * dt;
          if (star.y > CANVAS_H + 4) {
            star.y = -4;
            star.x = Math.random() * CANVAS_W;
          }
        }

        if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt);
        if (s.invulnTimer > 0) s.invulnTimer = Math.max(0, s.invulnTimer - dt);
        if (s.shieldFlash > 0) s.shieldFlash = Math.max(0, s.shieldFlash - dt);
        if (s.fireCooldown > 0) s.fireCooldown = Math.max(0, s.fireCooldown - dt);
        if (s.weaponTimer > 0) {
          s.weaponTimer = Math.max(0, s.weaponTimer - dt);
          if (s.weaponTimer === 0) {
            s.weapon = 'SINGLE';
          }
        }

        const aliveParticles: Particle[] = [];
        for (const pt of s.particles) {
          pt.life -= dt;
          if (pt.life > 0) {
            pt.x += pt.vx * dt;
            pt.y += pt.vy * dt;
            pt.vx *= 0.96;
            pt.vy *= 0.96;
            aliveParticles.push(pt);
          }
        }
        s.particles = aliveParticles;

        const aliveRings: ShockRing[] = [];
        for (const rg of s.rings) {
          rg.life -= dt;
          if (rg.life > 0) {
            const p = 1 - rg.life / rg.maxLife;
            rg.radius = 4 + (rg.maxRadius - 4) * p;
            aliveRings.push(rg);
          }
        }
        s.rings = aliveRings;

        // Stationary enemies in 'ready' state until PATCH / tap
        if (s.phase === 'ready') {
          s.playerX = Math.max(24, Math.min(CANVAS_W - 24, s.playerX + moveX * 230 * dt));
        } else if (s.phase === 'playing') {
          s.playerX = Math.max(24, Math.min(CANVAS_W - 24, s.playerX + moveX * 230 * dt));

          if ((fireHeld || autoFireRef.current) && s.fireCooldown <= 0) {
            firePatch();
          }

          if (bounceCooldownRef.current > 0) {
            bounceCooldownRef.current = Math.max(0, bounceCooldownRef.current - dt);
          }

          if (s.enemies.length > 0) {
            const speed = 20 + s.level * 5 + Math.max(0, 20 - s.enemies.length) * 0.85;
            let hitEdgeRight = false;
            let hitEdgeLeft = false;

            for (const e of s.enemies) {
              if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
              e.baseX += s.enemyDir * speed * dt;

              if (e.kind === 'RaceCond') {
                e.x = e.baseX + Math.sin(s.time * 5.8 + e.phase) * 14;
              } else {
                e.x = e.baseX;
              }

              if (e.kind === 'MemLeak') {
                e.scale = Math.min(1.42, e.scale + dt * 0.042);
              }

              const oscMargin = e.kind === 'RaceCond' ? 14 : 0;
              const halfW = (e.w * e.scale) / 2 + oscMargin;
              if (s.enemyDir > 0 && e.baseX + halfW >= CANVAS_W - 10) {
                hitEdgeRight = true;
              } else if (s.enemyDir < 0 && e.baseX - halfW <= 10) {
                hitEdgeLeft = true;
              }
            }

            if (hitEdgeRight || hitEdgeLeft) {
              s.enemyDir = hitEdgeRight ? -1 : 1;
              const canStepDown = bounceCooldownRef.current <= 0;
              const stepDownY = canStepDown ? (s.boss.active ? 4 : 6) : 0;
              if (canStepDown) {
                bounceCooldownRef.current = 0.9;
              }
              const nudgeX = hitEdgeRight ? -3 : 3;
              let reachedBottom = false;

              for (const e of s.enemies) {
                const oscMargin = e.kind === 'RaceCond' ? 14 : 0;
                const halfW = (e.w * e.scale) / 2 + oscMargin;
                e.baseX = Math.max(
                  10 + halfW,
                  Math.min(CANVAS_W - 10 - halfW, e.baseX + nudgeX),
                );
                e.x =
                  e.kind === 'RaceCond'
                    ? e.baseX + Math.sin(s.time * 5.8 + e.phase) * 14
                    : e.baseX;
                e.y += stepDownY;
                if (e.y + (e.h * e.scale) / 2 >= PLAYER_Y - 16) {
                  reachedBottom = true;
                }
              }

              if (reachedBottom) {
                if (s.invulnTimer <= 0) {
                  if (s.shieldHits > 0) {
                    s.shieldHits -= 1;
                    s.shieldFlash = 0.55;
                  } else {
                    s.hp -= 1;
                  }
                  s.invulnTimer = INVULN_DURATION;
                  spawnExplosion(s.particles, s.rings, s.playerX, PLAYER_Y, '#F43F5E', 16, 1.0);
                  if (sfxOnRef.current) {
                    if (s.hp <= 0) synthRef.current?.playFail();
                    else synthRef.current?.playHit();
                  }
                }

                if (s.hp <= 0) {
                  s.hp = 0;
                  s.phase = 'lost';
                  endAtRef.current = performance.now();
                } else {
                  const maxEnemyY = s.enemies.reduce((mx, en) => Math.max(mx, en.y), 0);
                  const pushUp = Math.max(68, maxEnemyY - 120);
                  for (const en of s.enemies) {
                    en.y = Math.max(36, en.y - pushUp);
                  }
                  s.bannerText = 'ONDATA RESPINTA! -1 SCUDO';
                  s.bannerTimer = 1.6;
                }
              }
            }

            s.enemyFireTimer -= dt;
            if (s.enemyFireTimer <= 0 && s.enemies.length > 0 && s.phase === 'playing') {
              s.enemyFireTimer = Math.max(0.55, 1.35 - s.level * 0.15);
              const shooter = s.enemies[Math.floor(Math.random() * s.enemies.length)];
              const aimVx =
                shooter.kind === 'RaceCond'
                  ? Math.max(-70, Math.min(70, (s.playerX - shooter.x) * 0.42))
                  : 0;
              s.bolts.push({
                x: shooter.x,
                y: shooter.y + 12,
                vx: aimVx,
                vy: 145 + s.level * 16,
                fromEnemy: true,
                piercing: false,
                hitIds: new Set<number>(),
                color: shooter.kind === 'Heisenbug' ? '#10B981' : '#F43F5E',
              });
            }
          }

          // Boss LEGACY MONOLITH logic (Lv.3 & Lv.5)
          if (s.boss.active) {
            const b = s.boss;
            if (b.hitFlash > 0) b.hitFlash = Math.max(0, b.hitFlash - dt);
            b.x += b.vx * dt;
            if (b.x + b.w / 2 > CANVAS_W - 12) {
              b.x = CANVAS_W - 12 - b.w / 2;
              b.vx = -Math.abs(b.vx);
            } else if (b.x - b.w / 2 < 12) {
              b.x = 12 + b.w / 2;
              b.vx = Math.abs(b.vx);
            }

            b.dropTimer -= dt;
            if (b.dropTimer <= 0) {
              b.dropTimer = 6.2;
              s.powerUps.push({
                x: Math.max(40, Math.min(CANVAS_W - 40, b.x)),
                y: b.y + b.h / 2 + 4,
                vy: 82,
                kind: randomPowerUpKind(),
              });
            }

            b.fireTimer -= dt;
            if (b.fireTimer <= 0) {
              b.salvoCount += 1;
              const isOmega = b.level >= 5;
              b.fireTimer = isOmega ? 0.72 : 0.92;
              const by = b.y + b.h / 2;

              if (b.salvoCount % 2 === 0) {
                const angles = isOmega ? [-95, -45, 0, 45, 95] : [-65, 0, 65];
                for (const vx of angles) {
                  s.bolts.push({
                    x: b.x + vx * 0.3,
                    y: by,
                    vx,
                    vy: isOmega ? 195 : 172,
                    fromEnemy: true,
                    piercing: false,
                    hitIds: new Set<number>(),
                    label: vx === 0 ? 'Deploy Ven 18' : undefined,
                    color: '#FB7185',
                  });
                }
              } else {
                const dx = s.playerX - b.x;
                const aimVx = Math.max(-110, Math.min(110, dx * 0.65));
                s.bolts.push(
                  {
                    x: b.x - 38,
                    y: by,
                    vx: aimVx * 0.7,
                    vy: isOmega ? 210 : 185,
                    fromEnemy: true,
                    piercing: false,
                    hitIds: new Set<number>(),
                    label: 'Deploy Ven 18',
                    color: '#F97316',
                  },
                  {
                    x: b.x + 38,
                    y: by,
                    vx: aimVx * 0.7,
                    vy: isOmega ? 210 : 185,
                    fromEnemy: true,
                    piercing: false,
                    hitIds: new Set<number>(),
                    color: '#F97316',
                  },
                );
              }
            }
          }

          const survivingBolts: LaserBolt[] = [];
          for (const bolt of s.bolts) {
            bolt.x += bolt.vx * dt;
            bolt.y += bolt.vy * dt;
            if (
              bolt.y < -18 ||
              bolt.y > CANVAS_H + 18 ||
              bolt.x < -20 ||
              bolt.x > CANVAS_W + 20
            ) {
              continue;
            }

            if (bolt.fromEnemy) {
              const hitRadiusX = s.shieldHits > 0 ? PLAYER_W / 2 + 6 : PLAYER_W / 2;
              if (
                s.invulnTimer <= 0 &&
                Math.abs(bolt.x - s.playerX) < hitRadiusX &&
                Math.abs(bolt.y - PLAYER_Y) < 14
              ) {
                if (s.shieldHits > 0) {
                  s.shieldHits -= 1;
                  s.shieldFlash = 0.45;
                  s.invulnTimer = 0.65;
                  spawnExplosion(s.particles, s.rings, bolt.x, PLAYER_Y - 8, '#10B981', 12, 0.9);
                  if (sfxOnRef.current) synthRef.current?.playHit();
                } else {
                  s.hp -= 1;
                  s.invulnTimer = INVULN_DURATION;
                  spawnExplosion(s.particles, s.rings, s.playerX, PLAYER_Y, '#F43F5E', 16, 1.0);
                  if (sfxOnRef.current) {
                    if (s.hp <= 0) synthRef.current?.playFail();
                    else synthRef.current?.playHit();
                  }
                  if (s.hp <= 0) {
                    s.hp = 0;
                    s.phase = 'lost';
                    endAtRef.current = performance.now();
                  }
                }
                continue;
              }
              survivingBolts.push(bolt);
            } else {
              let consumed = false;

              for (const e of s.enemies) {
                if (bolt.hitIds.has(e.id)) continue;
                const hw = (e.w * e.scale) / 2 + 3;
                const hh = (e.h * e.scale) / 2 + 4;
                if (Math.abs(bolt.x - e.x) <= hw && Math.abs(bolt.y - e.y) <= hh) {
                  bolt.hitIds.add(e.id);
                  e.hp -= bolt.piercing ? 2 : 1;
                  e.hitFlash = 0.1;
                  if (e.kind === 'MemLeak') {
                    e.scale = Math.max(0.95, e.scale - 0.16);
                  }

                  if (!bolt.piercing) {
                    consumed = true;
                  }

                  if (e.hp <= 0) {
                    const pts =
                      e.kind === 'MemLeak'
                        ? 160
                        : e.kind === 'Heisenbug'
                          ? 150
                          : e.kind === 'RaceCond'
                            ? 130
                            : 100;
                    s.score += pts;
                    spawnExplosion(s.particles, s.rings, e.x, e.y, e.color, 16, 1.1);
                    if (sfxOnRef.current) synthRef.current?.playHit();
                    if (Math.random() < 0.24) {
                      s.powerUps.push({
                        x: e.x,
                        y: e.y,
                        vy: 86,
                        kind: randomPowerUpKind(),
                      });
                    }
                  } else {
                    spawnExplosion(s.particles, s.rings, bolt.x, bolt.y, e.color, 6, 0.65);
                    if (sfxOnRef.current) synthRef.current?.playHit();
                  }

                  if (consumed) break;
                }
              }
              s.enemies = s.enemies.filter((e) => e.hp > 0);

              if (!consumed && s.boss.active && !bolt.hitIds.has(-99)) {
                const b = s.boss;
                if (Math.abs(bolt.x - b.x) <= b.w / 2 && Math.abs(bolt.y - b.y) <= b.h / 2) {
                  bolt.hitIds.add(-99);
                  b.hp -= bolt.piercing ? 2 : 1;
                  b.hitFlash = 0.08;
                  consumed = true;
                  s.score += 45;
                  spawnExplosion(s.particles, s.rings, bolt.x, bolt.y, '#FB7185', 8, 0.8);
                  if (sfxOnRef.current) synthRef.current?.playHit();

                  if (b.hp <= 0) {
                    b.hp = 0;
                    b.active = false;
                    s.score += b.level >= 5 ? 1000 : 600;
                    spawnExplosion(s.particles, s.rings, b.x, b.y, '#F43F5E', 34, 1.5);
                    spawnExplosion(s.particles, s.rings, b.x - 36, b.y, '#D4AF37', 18, 1.2);
                    spawnExplosion(s.particles, s.rings, b.x + 36, b.y, '#00E6FF', 18, 1.2);
                    if (b.level >= 5) {
                      s.enemies = [];
                      s.phase = 'won';
                      endAtRef.current = performance.now();
                      if (sfxOnRef.current) synthRef.current?.playWin();
                    }
                  }
                }
              }

              if (!consumed) survivingBolts.push(bolt);
            }
          }
          s.bolts = survivingBolts;

          const nextPups: PowerUpCapsule[] = [];
          for (const p of s.powerUps) {
            p.y += p.vy * dt;
            if (Math.abs(p.x - s.playerX) < 26 && Math.abs(p.y - PLAYER_Y) < 18) {
              s.score += 120;
              const meta = POWERUP_META[p.kind];
              if (p.kind === 'SHIELD') {
                s.shieldHits = 2;
                s.shieldFlash = 0.5;
              } else {
                s.weapon = p.kind;
                s.weaponTimer = p.kind === 'BEAM' ? 8.0 : 10.0;
              }
              s.bannerText = meta.banner;
              s.bannerTimer = 2.1;
              spawnExplosion(s.particles, s.rings, s.playerX, PLAYER_Y - 8, meta.color, 14, 0.95);
              if (sfxOnRef.current) synthRef.current?.playPowerup();
              continue;
            }
            if (p.y < CANVAS_H + 14) nextPups.push(p);
          }
          s.powerUps = nextPups;

          if (s.phase === 'playing' && s.enemies.length === 0 && !s.boss.active) {
            if (s.level < 5) {
              s.level += 1;
              s.score += 250;
              s.bolts = [];
              s.invulnTimer = 0.8;
              s.enemyDir = 1;
              bounceCooldownRef.current = 0;
              if (sfxOnRef.current) synthRef.current?.playLevelUp();

              if (s.level === 2 || s.level === 4) {
                s.enemies = createLevelEnemies(s.level);
              } else if (s.level === 3) {
                s.boss = {
                  active: true,
                  level: 3,
                  x: CANVAS_W / 2,
                  y: 62,
                  w: 146,
                  h: 44,
                  vx: 84,
                  hp: 28,
                  maxHp: 28,
                  fireTimer: 0.9,
                  salvoCount: 0,
                  hitFlash: 0,
                  dropTimer: 5.5,
                };
              } else if (s.level === 5) {
                s.enemies = createLevelEnemies(5);
                s.boss = {
                  active: true,
                  level: 5,
                  x: CANVAS_W / 2,
                  y: 58,
                  w: 158,
                  h: 48,
                  vx: 102,
                  hp: 44,
                  maxHp: 44,
                  fireTimer: 0.75,
                  salvoCount: 0,
                  hitFlash: 0,
                  dropTimer: 5.0,
                };
              }

              s.bannerText = LEVEL_TITLES[s.level] ?? `LV.${s.level}`;
              s.bannerTimer = 2.5;
            }
          }
        }
      }

      // Render Detailed Sprites & 3D Linter Starfighter Canvas
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

        const bgGrad = ctx.createRadialGradient(
          CANVAS_W * 0.5,
          CANVAS_H * 0.35,
          24,
          CANVAS_W * 0.5,
          CANVAS_H * 0.5,
          CANVAS_W * 0.8,
        );
        bgGrad.addColorStop(0, '#162234');
        bgGrad.addColorStop(0.55, '#0B1220');
        bgGrad.addColorStop(1, '#050912');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

        for (const star of s.stars) {
          ctx.fillStyle =
            star.layer === 2
              ? `rgba(0, 230, 255, ${star.alpha})`
              : star.layer === 1
                ? `rgba(212, 175, 55, ${star.alpha * 0.85})`
                : `rgba(226, 232, 240, ${star.alpha * 0.7})`;
          ctx.fillRect(star.x, star.y, star.size, star.size);
        }

        ctx.strokeStyle = 'rgba(0, 230, 255, 0.04)';
        ctx.lineWidth = 1;
        for (let y = 24; y < CANVAS_H; y += 36) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(CANVAS_W, y);
          ctx.stroke();
        }

        for (const e of s.enemies) {
          drawDetailedBugSprite(ctx, e, s.time, s.playerX);
        }

        // Boss LEGACY MONOLITH (Detailed 3D Dreadnought Server Chassis)
        if (s.boss.active) {
          const b = s.boss;
          ctx.save();
          ctx.translate(b.x, b.y);
          ctx.shadowColor = b.hitFlash > 0 ? '#FFFFFF' : '#F43F5E';
          ctx.shadowBlur = b.hitFlash > 0 ? 18 : 12;

          const bossGrad = ctx.createLinearGradient(-b.w / 2, -b.h / 2, b.w / 2, b.h / 2);
          bossGrad.addColorStop(0, b.hitFlash > 0 ? '#6D283E' : '#334155');
          bossGrad.addColorStop(0.5, '#1E293B');
          bossGrad.addColorStop(1, '#090F1B');

          ctx.fillStyle = bossGrad;
          ctx.strokeStyle = b.hitFlash > 0 ? '#FFFFFF' : '#D4AF37';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(-b.w / 2 + 14, -b.h / 2);
          ctx.lineTo(b.w / 2 - 14, -b.h / 2);
          ctx.lineTo(b.w / 2, -b.h / 2 + 12);
          ctx.lineTo(b.w / 2, b.h / 2 - 8);
          ctx.lineTo(b.w / 2 - 14, b.h / 2);
          ctx.lineTo(-b.w / 2 + 14, b.h / 2);
          ctx.lineTo(-b.w / 2, b.h / 2 - 8);
          ctx.lineTo(-b.w / 2, -b.h / 2 + 12);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          // Armored server vents & twin cannons
          ctx.shadowBlur = 0;
          ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
          ctx.fillRect(-b.w / 2 + 16, -b.h / 2 + 2, b.w - 32, 3);

          const eyeTrack = Math.max(-6, Math.min(6, (s.playerX - b.x) * 0.05));
          const corePulse = 0.65 + 0.35 * Math.sin(s.time * 8);
          ctx.fillStyle = '#0B1220';
          ctx.fillRect(-20, -b.h / 2 + 6, 40, 8);
          ctx.fillStyle = `rgba(244, 63, 94, ${corePulse})`;
          ctx.beginPath();
          ctx.arc(eyeTrack, -b.h / 2 + 10, 3.5, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#D4AF37';
          ctx.fillRect(-44, b.h / 2 - 6, 12, 8);
          ctx.fillRect(32, b.h / 2 - 6, 12, 8);

          ctx.font = '800 9px JetBrains Mono, monospace';
          ctx.fillStyle = '#F6E29C';
          ctx.textAlign = 'center';
          ctx.fillText(b.level >= 5 ? 'MONOLITH OMEGA' : 'LEGACY MONOLITH', 0, 5);
          ctx.restore();

          const barW = 210;
          const bx = (CANVAS_W - barW) / 2;
          ctx.fillStyle = 'rgba(11, 18, 32, 0.9)';
          ctx.fillRect(bx, 8, barW, 10);
          const hpGrad = ctx.createLinearGradient(bx, 0, bx + barW, 0);
          hpGrad.addColorStop(0, '#F43F5E');
          hpGrad.addColorStop(1, '#D4AF37');
          ctx.fillStyle = hpGrad;
          ctx.fillRect(bx + 1, 9, Math.max(0, (barW - 2) * (b.hp / b.maxHp)), 8);
          ctx.strokeStyle = '#D4AF37';
          ctx.lineWidth = 1.2;
          ctx.strokeRect(bx, 8, barW, 10);
          ctx.font = '700 7.5px JetBrains Mono, monospace';
          ctx.fillStyle = '#E2E8F0';
          ctx.textAlign = 'center';
          ctx.fillText(`HP ${b.hp}/${b.maxHp}`, CANVAS_W / 2, 15.5);
        }

        // Power-up capsules
        for (const p of s.powerUps) {
          const meta = POWERUP_META[p.kind];
          ctx.save();
          ctx.shadowColor = meta.color;
          ctx.shadowBlur = 8;
          ctx.fillStyle = meta.bg;
          ctx.strokeStyle = meta.color;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.roundRect(p.x - 30, p.y - 9, 60, 18, 5);
          ctx.fill();
          ctx.stroke();
          ctx.shadowBlur = 0;
          ctx.font = '800 7.5px JetBrains Mono, monospace';
          ctx.fillStyle = '#E2E8F0';
          ctx.textAlign = 'center';
          ctx.fillText(meta.short, p.x, p.y + 3);
          ctx.restore();
        }

        // Visually Distinct Player Lasers vs Enemy Projectiles
        for (const bolt of s.bolts) {
          ctx.save();
          ctx.translate(bolt.x, bolt.y);
          ctx.shadowColor = bolt.color;
          ctx.shadowBlur = bolt.piercing ? 14 : 8;

          if (bolt.fromEnemy) {
            // Enemy Projectile: spinning crimson/toxic glitch-orb with danger halo
            ctx.rotate(s.time * 10);
            ctx.fillStyle = bolt.color;
            ctx.beginPath();
            ctx.moveTo(0, -6.5);
            ctx.lineTo(4.5, 0);
            ctx.lineTo(0, 6.5);
            ctx.lineTo(-4.5, 0);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = '#FFF1F2';
            ctx.beginPath();
            ctx.arc(0, 0, 1.8, 0, Math.PI * 2);
            ctx.fill();

            if (bolt.label) {
              ctx.rotate(-s.time * 10);
              ctx.shadowBlur = 0;
              ctx.font = '800 6.5px JetBrains Mono, monospace';
              ctx.fillStyle = '#F6E29C';
              ctx.textAlign = 'center';
              ctx.fillText(bolt.label, 0, -9);
            }
          } else if (bolt.piercing) {
            // Piercing Incremental Beam: crackling rail-lance
            ctx.fillStyle = '#FDF2F8';
            ctx.fillRect(-2.4, -13, 4.8, 24);
            ctx.strokeStyle = '#F472B6';
            ctx.lineWidth = 1.6;
            ctx.strokeRect(-2.4, -13, 4.8, 24);
            ctx.fillStyle = '#F472B6';
            ctx.fillRect(-5, -5, 10, 2);
            ctx.fillRect(-5, 3, 10, 2);
          } else {
            // Player Laser: oriented plasma lance with bright core
            const ang = Math.atan2(bolt.vy, bolt.vx) + Math.PI / 2;
            ctx.rotate(ang);
            ctx.fillStyle = bolt.color;
            ctx.beginPath();
            ctx.roundRect(-2, -9, 4, 15, 2);
            ctx.fill();
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(-0.8, -8, 1.6, 10);
          }
          ctx.restore();
        }

        // Shockwave Explosion Rings & Luminous Specular Particles
        for (const rg of s.rings) {
          ctx.save();
          const ratio = Math.max(0, rg.life / rg.maxLife);
          ctx.globalAlpha = ratio;
          ctx.shadowColor = rg.color;
          ctx.shadowBlur = 10;
          ctx.strokeStyle = rg.color;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.arc(rg.x, rg.y, rg.radius, 0, Math.PI * 2);
          ctx.stroke();
          // Crisp inner white-gold specular ring
          ctx.strokeStyle = '#FFF7D6';
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.arc(rg.x, rg.y, Math.max(1, rg.radius * 0.78), 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        for (const pt of s.particles) {
          const alpha = Math.max(0, pt.life / pt.maxLife);
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.shadowColor = pt.color;
          ctx.shadowBlur = 8;
          ctx.fillStyle = pt.color;
          ctx.translate(pt.x, pt.y);
          ctx.rotate(Math.PI / 4);
          ctx.fillRect(-pt.size / 2, -pt.size / 2, pt.size, pt.size);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(-pt.size * 0.22, -pt.size * 0.22, pt.size * 0.44, pt.size * 0.44);
          ctx.restore();
        }
        ctx.globalAlpha = 1;

        // Glossy Chrome-and-Gold Mini-Robot/Drone "Linter" + Holographic Shield Ring
        if (s.invulnTimer <= 0 || Math.floor(s.invulnTimer * 14) % 2 === 0) {
          ctx.save();
          ctx.translate(s.playerX, PLAYER_Y);

          // Multi-layered Glossy Chrome-Cyan / Emerald Energy Shield Ring
          if (s.shieldHits > 0) {
            const shieldPulse = 0.5 + 0.35 * Math.sin(s.time * 7);
            const shieldR = 25;
            ctx.save();
            const shieldGrad = ctx.createRadialGradient(0, -6, 4, 0, 0, shieldR);
            shieldGrad.addColorStop(0, 'rgba(0, 230, 255, 0.03)');
            shieldGrad.addColorStop(
              0.72,
              s.shieldFlash > 0
                ? 'rgba(255, 255, 255, 0.32)'
                : `rgba(16, 185, 129, ${0.1 + shieldPulse * 0.08})`,
            );
            shieldGrad.addColorStop(
              1,
              s.shieldFlash > 0
                ? 'rgba(255, 255, 255, 0.45)'
                : `rgba(0, 230, 255, ${0.28 + shieldPulse * 0.14})`,
            );
            ctx.beginPath();
            ctx.arc(0, 0, shieldR, 0, Math.PI * 2);
            ctx.fillStyle = shieldGrad;
            ctx.fill();

            ctx.strokeStyle =
              s.shieldFlash > 0
                ? '#FFFFFF'
                : s.shieldHits >= 2
                  ? `rgba(16, 185, 129, ${0.78 + shieldPulse * 0.22})`
                  : `rgba(0, 230, 255, ${0.78 + shieldPulse * 0.22})`;
            ctx.lineWidth = s.shieldHits >= 2 ? 2.6 : 1.9;
            ctx.shadowColor = '#00E6FF';
            ctx.shadowBlur = 14;
            ctx.stroke();

            // Glossy curved specular dome reflection on shield top-left
            ctx.shadowBlur = 0;
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.arc(0, 0, shieldR - 2.2, -Math.PI * 0.82, -Math.PI * 0.32);
            ctx.stroke();

            // Orbiting chrome-cyan energy shield nodes
            for (let n = 0; n < 3; n += 1) {
              const a = s.time * 3.5 + (n * Math.PI * 2) / 3;
              const nx = Math.cos(a) * shieldR;
              const ny = Math.sin(a) * shieldR;
              ctx.fillStyle = '#00E6FF';
              ctx.shadowColor = '#00E6FF';
              ctx.shadowBlur = 8;
              ctx.beginPath();
              ctx.arc(nx, ny, 2.3, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = '#FFFFFF';
              ctx.beginPath();
              ctx.arc(nx, ny, 1.0, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.restore();
          }

          // Subtle banking tilt when strafing
          ctx.scale(1 - Math.abs(s.playerBank) * 0.22, 1);

          const activeWeapon = s.weaponTimer > 0 ? s.weapon : 'SINGLE';
          const emitterColor = WEAPON_COLORS[activeWeapon];

          // Dual Cyan Ion Hover Thrusters
          const flame = 5 + Math.sin(s.time * 32) * 2.5;
          for (const tx of [-6, 6]) {
            const jetGrad = ctx.createLinearGradient(tx, 7, tx, 11 + flame);
            jetGrad.addColorStop(0, '#FFFFFF');
            jetGrad.addColorStop(0.45, '#00E6FF');
            jetGrad.addColorStop(1, 'rgba(0, 230, 255, 0)');
            ctx.fillStyle = jetGrad;
            ctx.beginPath();
            ctx.moveTo(tx - 2.6, 8);
            ctx.lineTo(tx + 2.6, 8);
            ctx.lineTo(tx, 11 + flame);
            ctx.closePath();
            ctx.fill();
          }

          // Swept Champagne-Gold Stabilizer Wing-Fins & Emitter Pods
          const wingGrad = ctx.createLinearGradient(-19, -4, 19, 10);
          wingGrad.addColorStop(0, '#FFF7D6');
          wingGrad.addColorStop(0.35, '#F5DC93');
          wingGrad.addColorStop(0.65, '#D4AF37');
          wingGrad.addColorStop(1, '#785A12');
          ctx.shadowColor = '#D4AF37';
          ctx.shadowBlur = 8;
          ctx.fillStyle = wingGrad;
          ctx.strokeStyle = '#FFF7D6';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(-8, -5);
          ctx.lineTo(-18.5, 4);
          ctx.lineTo(-16.5, 10);
          ctx.lineTo(-7, 7);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(8, -5);
          ctx.lineTo(18.5, 4);
          ctx.lineTo(16.5, 10);
          ctx.lineTo(7, 7);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          // Wing-tip weapon emitter pods
          ctx.shadowBlur = 8;
          ctx.shadowColor = emitterColor;
          ctx.fillStyle = emitterColor;
          ctx.beginPath();
          ctx.roundRect(-15, -3, 3.2, 8, 1.5);
          ctx.roundRect(11.8, -3, 3.2, 8, 1.5);
          ctx.fill();
          ctx.shadowBlur = 0;

          // Glossy Chrome & Titanium Mini-Robot Domed Drone Chassis
          const bodyGrad = ctx.createLinearGradient(-10, -14, 10, 10);
          bodyGrad.addColorStop(0, '#F8FAFC');
          bodyGrad.addColorStop(0.28, '#CBD5E1');
          bodyGrad.addColorStop(0.6, '#64748B');
          bodyGrad.addColorStop(1, '#1E293B');
          ctx.fillStyle = bodyGrad;
          ctx.strokeStyle = '#F5DC93';
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.roundRect(-10.5, -13.5, 21, 21.5, [10, 10, 6, 6]);
          ctx.fill();
          ctx.stroke();

          // Top crown gold antenna & glowing cyan telemetry bead
          ctx.strokeStyle = '#F5DC93';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(0, -13.5);
          ctx.lineTo(0, -17.5);
          ctx.stroke();
          ctx.fillStyle = '#00E6FF';
          ctx.shadowColor = '#00E6FF';
          ctx.shadowBlur = 7;
          ctx.beginPath();
          ctx.arc(0, -18, 1.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowBlur = 0;

          // Glossy specular chrome highlight arc on robot dome
          ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
          ctx.beginPath();
          ctx.ellipse(-3.2, -9.8, 4.2, 1.6, -0.3, 0, Math.PI * 2);
          ctx.fill();

          // Obsidian Glass Visor Band
          ctx.fillStyle = '#050A14';
          ctx.strokeStyle = 'rgba(0, 230, 255, 0.55)';
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.roundRect(-8.2, -6.5, 16.4, 7.6, 3.6);
          ctx.fill();
          ctx.stroke();

          // Glowing Cyan Robot Visor Eyes (track strafing direction subtly)
          const eyeShift = Math.max(-1.6, Math.min(1.6, s.playerBank * 6));
          for (const ex of [-3.4, 3.4]) {
            ctx.fillStyle = '#00E6FF';
            ctx.shadowColor = '#00E6FF';
            ctx.shadowBlur = 9;
            ctx.beginPath();
            ctx.ellipse(ex + eyeShift, -2.7, 2.0, 2.3, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.shadowBlur = 0;

            ctx.fillStyle = '#FFFFFF';
            ctx.beginPath();
            ctx.arc(ex + eyeShift - 0.5, -3.5, 0.75, 0, Math.PI * 2);
            ctx.fill();
          }

          // Champagne-gold lower chest collar
          ctx.fillStyle = '#D4AF37';
          ctx.fillRect(-5.5, 3.2, 11, 2.4);

          ctx.font = '800 7.2px JetBrains Mono, monospace';
          ctx.fillStyle = '#F6E29C';
          ctx.textAlign = 'center';
          ctx.fillText('LINTER', 0, 21);
          ctx.restore();
        }

        // Level / Powerup Banner
        if (s.bannerTimer > 0 && s.phase === 'playing' && !pausedRef.current) {
          ctx.fillStyle = 'rgba(11, 18, 32, 0.88)';
          ctx.strokeStyle = 'rgba(212, 175, 55, 0.58)';
          ctx.lineWidth = 1;
          ctx.fillRect(18, CANVAS_H / 2 - 16, CANVAS_W - 36, 28);
          ctx.strokeRect(18, CANVAS_H / 2 - 16, CANVAS_W - 36, 28);
          ctx.font = '700 10px JetBrains Mono, monospace';
          ctx.fillStyle = '#F6E29C';
          ctx.textAlign = 'center';
          ctx.fillText(s.bannerText, CANVAS_W / 2, CANVAS_H / 2 + 2);
        }

        if (pausedRef.current) {
          ctx.fillStyle = 'rgba(6, 10, 18, 0.76)';
          ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
          ctx.textAlign = 'center';
          ctx.font = '800 18px JetBrains Mono, monospace';
          ctx.fillStyle = '#F6E29C';
          ctx.fillText('PAUSA', CANVAS_W / 2, CANVAS_H / 2 - 4);
          ctx.font = '700 10px JetBrains Mono, monospace';
          ctx.fillStyle = '#00E6FF';
          ctx.fillText('Premi P o Riprendi per continuare', CANVAS_W / 2, CANVAS_H / 2 + 18);
          ctx.textAlign = 'left';
        } else if (s.phase === 'ready') {
          ctx.fillStyle = 'rgba(11, 18, 32, 0.78)';
          ctx.fillRect(22, CANVAS_H / 2 - 28, CANVAS_W - 44, 62);
          ctx.strokeStyle = '#D4AF37';
          ctx.lineWidth = 1.6;
          ctx.strokeRect(22, CANVAS_H / 2 - 28, CANVAS_W - 44, 62);

          ctx.textAlign = 'center';
          ctx.font = '800 11px JetBrains Mono, monospace';
          ctx.fillStyle = '#00E6FF';
          ctx.fillText('DIFESA PRONTA — PREMI PATCH PER INIZIARE', CANVAS_W / 2, CANVAS_H / 2 - 3);
          ctx.font = '600 9.5px JetBrains Mono, monospace';
          ctx.fillStyle = '#F6E29C';
          ctx.fillText(
            'Tocca schermo o premi PATCH · 3 Vite + Scudi',
            CANVAS_W / 2,
            CANVAS_H / 2 + 18,
          );
          ctx.textAlign = 'left';
        } else if (s.phase === 'won' || s.phase === 'lost') {
          ctx.fillStyle = 'rgba(11, 18, 32, 0.88)';
          ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
          ctx.textAlign = 'center';
          ctx.font = '800 17px Inter, sans-serif';
          ctx.fillStyle = s.phase === 'won' ? '#10B981' : '#FCA5A5';
          ctx.fillText(
            s.phase === 'won' ? 'BUILD GREEN ✓ MONOLITH PATCHED!' : 'REGRESSION OVERLOAD',
            CANVAS_W / 2,
            CANVAS_H / 2 - 14,
          );
          ctx.font = '700 13px JetBrains Mono, monospace';
          ctx.fillStyle = '#E2E8F0';
          ctx.fillText(`SCORE: ${s.score} · LV ${s.level}/5`, CANVAS_W / 2, CANVAS_H / 2 + 12);
          ctx.font = '700 10px JetBrains Mono, monospace';
          ctx.fillStyle = '#00E6FF';
          ctx.fillText('Premi PATCH o Reset per ripartire', CANVAS_W / 2, CANVAS_H / 2 + 34);
        }

        const sheen = ctx.createLinearGradient(0, 0, CANVAS_W * 0.8, CANVAS_H);
        sheen.addColorStop(0, 'rgba(255, 255, 255, 0.06)');
        sheen.addColorStop(0.3, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = sheen;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

        const frameGrad = ctx.createLinearGradient(0, 0, CANVAS_W, CANVAS_H);
        frameGrad.addColorStop(0, '#FFF5C8');
        frameGrad.addColorStop(0.35, '#D4AF37');
        frameGrad.addColorStop(0.7, '#94A3B8');
        frameGrad.addColorStop(1, '#F5DC93');
        ctx.strokeStyle = frameGrad;
        ctx.lineWidth = 2.4;
        ctx.strokeRect(1.2, 1.2, CANVAS_W - 2.4, CANVAS_H - 2.4);

        ctx.textAlign = 'left';
        ctx.restore();
      }

      hudAccum += dt;
      if (hudAccum >= 0.08) {
        hudAccum = 0;
        syncHudNow();
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [firePatch, syncHudNow]);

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
    <div className="mono" style={hudStyle} title={`Lv.${hud.level}/5 · ${LEVEL_TITLES[hud.level]}`}>
      <span style={{ color: '#A5F3FC' }}>LV{hud.level}/5</span>
      <span style={{ color: '#00E6FF' }}>{hud.score}</span>
      <span style={{ color: hud.hp > 1 ? '#10B981' : '#F43F5E' }}>{'♥'.repeat(Math.max(0, hud.hp)) || '0'}</span>
    </div>
  );

  const audioButtons = (
    <>
      <div
        className="mono"
        style={{ position: 'absolute', top: 6, left: 6, display: 'flex', gap: 4, zIndex: 2, pointerEvents: 'none', fontSize: '0.66rem', fontWeight: 800 }}
      >
        {hud.weapon !== 'SINGLE' && (
          <span className="badge badge-amber mono">
            {POWERUP_META[hud.weapon].badge} {Math.ceil(hud.weaponTimer)}s
          </span>
        )}
        {hud.shieldHits > 0 && (
          <span className="badge badge-success mono">
            <Shield size={11} />x{hud.shieldHits}
          </span>
        )}
        {hud.bossHp > 0 && (
          <span className="badge badge-danger mono">
            BOSS {hud.bossHp}/{hud.bossMaxHp}
          </span>
        )}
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
      title="Bug Invaders · Linter Starfighter"
      subtitle={LEVEL_TITLES[hud.level]}
      tutorialHint="Muovi Linter con ← → o PAD · Premi PATCH (Spazio) per sparare · AUTO attiva fuoco continuo"
      paused={paused}
      onTogglePause={handleTogglePause}
      onRestart={resetGame}
      preferLandscape
      hudTop={hudTop}
      overlayControls={
        <VirtualJoypad
          mode="2way"
          labelA="PATCH"
          toneA="amber"
          labelB="AUTO"
          toneB="cyan"
          onChange={handleJoypadChange}
          onPressA={firePatch}
          onPressB={toggleAutoFire}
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
          background: '#050912',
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
            cursor: 'pointer',
            touchAction: 'none',
          }}
          onPointerDown={(e) => {
            e.preventDefault();
            firePatch();
          }}
        />
        </div>
        {audioButtons}
      </div>
    </ArcadeStage>
  );
}
