import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { ChevronRight, RotateCcw, Sparkles, Star, Trophy } from 'lucide-react';
import { ArcadeStage } from '../../components/ArcadeStage';
import { pollPrimaryGamepad } from '../../hooks/useGamepad';
import { AdaptiveQualityMonitor } from '../../utils/adaptiveQuality';
import { safeGetJson, safeSetJson } from '../../utils/storage';
import { ChiptuneSynth } from '../../utils/chiptune';
import { mergeBest } from '../dsp/phaseLockLogic';
import type { BestRecord } from '../dsp/phaseLockLogic';
import { BrickAudioFx } from './arkanoid/arkanoidAudio';
import {
  BRICK_FX_COLOR,
  SPRITE_PADDING,
  SpriteCache,
  drawCore,
  makeBokehSprite,
  makeCapsuleSprite,
  makeLightSprite,
  makeBackground,
  makeBallSprite,
  makeBrickSprite,
  makePaddleSprite,
} from './arkanoid/arkanoidArt';
import {
  LEVEL_COUNT,
  LEVEL_NAMES,
  LASER_COOLDOWN,
  START_LIVES,
  WORLD_W,
  brickMotion,
  ballSpeedForLevel,
  buildLevel,
  circleCircleHit,
  circleRectHit,
  crackStage,
  dragPaddle,
  isTap,
  livesAfterClear,
  mergeBestScore,
  normalizeVelocity,
  paddleBounce,
  randomPowerUp,
  reflect,
  shouldDropCapsule,
  starsForLevel,
  stepDockTimer,
} from './arkanoid/arkanoidLogic';
import type { BrickKind, BrickMove, Hit, PowerUpKind } from './arkanoid/arkanoidLogic';

const BEST_KEY = 'arkanoid:best';
const BEST_SCORE_KEY = 'arkanoid:bestscore';
const BALL_R = 6;
const PADDLE_H = 16;
const BASE_PADDLE_W = 84;
const RAG_PADDLE_W = 124;
const MIN_H = 440;
const MAX_H = 820;

const POWER_STYLE: Record<PowerUpKind, { color: string; short: string; toast: string }> = {
  RAG: { color: '#22D3EE', short: 'RAG', toast: 'RAG · paddle esteso' },
  'MULTI-AGENT': { color: '#4ADE80', short: 'MULTI', toast: 'MULTI-AGENT · 3 sfere' },
  'TEMP 0.1': { color: '#F97316', short: 'T 0.1', toast: 'TEMP 0.1 · laser automatico' },
  'FINE-TUNE': { color: '#FBBF24', short: 'FINE', toast: 'FINE-TUNE · sfera perforante' },
};

interface Brick {
  id: number;
  kind: BrickKind;
  x: number;
  y: number;
  w: number;
  h: number;
  hp: number;
  maxHp: number;
  flash: number;
  ox: number;
  oy: number;
  move?: BrickMove;
}
interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  docked: boolean;
  trail: Array<{ x: number; y: number }>;
  pierced: Map<number, number>;
}
interface Laser {
  x: number;
  y: number;
}
interface Capsule {
  x: number;
  y: number;
  kind: PowerUpKind;
}
interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  color: string;
}
interface Shard {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  w: number;
  h: number;
  life: number;
  max: number;
  color: string;
}

const BOKEH = Array.from({ length: 16 }, (_, i) => {
  const f = (n: number) => ((Math.sin(i * 91.7 + n * 13.3) * 43758.5453) % 1 + 1) % 1;
  const depth = 0.25 + f(1) * 0.75;
  return {
    x: f(2) * WORLD_W,
    y: f(3) * 700,
    r: 6 + depth * 16,
    depth,
    speed: 2 + depth * 7,
    rgb: i % 3 === 0 ? '120,190,255' : i % 3 === 1 ? '90,230,230' : '190,140,255',
  };
});

type Phase = 'playing' | 'cleared' | 'lost';

interface Card {
  kind: 'clear' | 'lost';
  level: number;
  campaignWin: boolean;
  stars: number;
  timeSec: number;
  score: number;
  best: BestRecord | null;
  newBest: boolean;
  bestScore: number;
  newBestScore: boolean;
  lives: number;
}

function hexRgb(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
}

function makeBricks(level: number): Brick[] {
  return buildLevel(level).map((b, i) => ({ id: i + 1, ...b, maxHp: b.hp, flash: 0, ox: b.x, oy: b.y }));
}

function dockedBall(x: number, y: number): Ball {
  return { x, y, vx: 0, vy: 0, docked: true, trail: [], pierced: new Map() };
}

export function PromptArkanoidGame() {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const synthRef = useRef<ChiptuneSynth | null>(null);
  const fxRef = useRef<BrickAudioFx | null>(null);

  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  pausedRef.current = paused;
  const startedRef = useRef(false);
  const [card, setCard] = useState<Card | null>(null);
  const cardRef = useRef<Card | null>(null);
  cardRef.current = card;

  const layout = useRef({ w: 0, h: 0, scale: 1, ox: 0, oy: 0, dpr: 1, H: 640, bg: null as HTMLCanvasElement | null });
  const sprites = useRef(new SpriteCache());
  const keys = useRef({ left: false, right: false });
  const pad = useRef({ a: false, pause: false });

  const sim = useRef({
    level: 1,
    score: 0,
    levelStartScore: 0,
    lives: START_LIVES,
    livesLost: 0,
    phase: 'playing' as Phase,
    paddleX: WORLD_W / 2,
    paddleW: BASE_PADDLE_W,
    recoil: 0,
    rag: 0,
    laser: 0,
    laserCd: 0,
    fine: 0,
    dock: 0,
    levelTime: 0,
    time: 0,
    launchedOnce: false,
    bricks: makeBricks(1),
    balls: [dockedBall(WORLD_W / 2, 560)] as Ball[],
    lasers: [] as Laser[],
    caps: [] as Capsule[],
    sparks: [] as Spark[],
    shards: [] as Shard[],
    toast: LEVEL_NAMES[0],
    toastT: 2.2,
    toastColor: '#F6E29C',
    clearT: -1,
    pending: null as Card | null,
    pScale: 1,
    glow: true,
  });

  const [hud, setHud] = useState({ level: 1, score: 0, lives: START_LIVES, rag: false, laser: false, fine: false, balls: 1 });

  const paddleY = () => layout.current.H - 42;

  const startLevel = useCallback((level: number) => {
    const s = sim.current;
    s.level = level;
    s.phase = 'playing';
    s.bricks = makeBricks(level);
    s.balls = [dockedBall(s.paddleX, paddleY() - PADDLE_H / 2 - BALL_R - 1)];
    s.lasers = [];
    s.caps = [];
    s.sparks = [];
    s.shards = [];
    s.rag = 0;
    s.laser = 0;
    s.laserCd = 0;
    s.fine = 0;
    s.dock = 0;
    s.levelTime = 0;
    s.livesLost = 0;
    s.levelStartScore = s.score;
    s.clearT = -1;
    s.pending = null;
    s.toast = LEVEL_NAMES[level - 1];
    s.toastColor = '#F6E29C';
    s.toastT = 2.2;
    setCard(null);
  }, []);

  const resetAll = useCallback(() => {
    const s = sim.current;
    s.score = 0;
    s.lives = START_LIVES;
    s.paddleX = WORLD_W / 2;
    startLevel(1);
    setPaused(false);
  }, [startLevel]);

  const retryLevel = useCallback(() => {
    const s = sim.current;
    s.score = s.levelStartScore;
    s.lives = START_LIVES;
    startLevel(s.level);
  }, [startLevel]);

  const nextLevel = useCallback(() => {
    const c = cardRef.current;
    if (!c) return;
    if (c.campaignWin) {
      resetAll();
    } else {
      startLevel(sim.current.level + 1);
    }
  }, [resetAll, startLevel]);

  const launch = useCallback(() => {
    const s = sim.current;
    if (s.phase !== 'playing' || !startedRef.current) return;
    let did = false;
    const spd = ballSpeedForLevel(s.level);
    for (const b of s.balls) {
      if (b.docked) {
        b.docked = false;
        const v = paddleBounce((Math.random() - 0.5) * 0.7, spd);
        b.vx = v.vx;
        b.vy = v.vy;
        did = true;
      }
    }
    if (did) {
      s.launchedOnce = true;
      s.dock = 0;
      s.recoil = 3;
      synthRef.current?.playBlip(true);
    }
  }, []);

  // Audio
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
  }, [startLevel]);
  useEffect(() => {
    synthRef.current?.setLocalMuted(paused);
  }, [paused]);

  // Keyboard
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keys.current.left = true;
      else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keys.current.right = true;
      else if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'Enter') {
        if (cardRef.current) {
          if (cardRef.current.kind === 'lost') retryLevel();
          else nextLevel();
        } else if (!pausedRef.current) launch();
        e.preventDefault();
      } else if (e.key === 'p' || e.key === 'P') setPaused((v) => !v);
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keys.current.left = false;
      else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keys.current.right = false;
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, [launch, nextLevel, retryLevel]);

  // Layout: the canvas fills the box, the world is 360 wide and as tall as the box aspect allows.
  const quality = useRef<AdaptiveQualityMonitor | null>(null);
  const applyLayout = useCallback(() => {
    const box = boxRef.current;
    const canvas = canvasRef.current;
    if (!box || !canvas) return;
    const bw = box.clientWidth;
    const bh = box.clientHeight;
    if (bw <= 0 || bh <= 0) return;
    const profile = quality.current?.getProfile();
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1, profile?.dprCap ?? 2));
    const H = Math.max(MIN_H, Math.min(MAX_H, (WORLD_W * bh) / bw));
    const cssScale = Math.min(bw / WORLD_W, bh / H);
    const pw = Math.round(bw * dpr);
    const ph = Math.round(bh * dpr);
    const L = layout.current;
    if (canvas.width !== pw || canvas.height !== ph || L.dpr !== dpr || L.w !== bw || L.h !== bh) {
      canvas.width = pw;
      canvas.height = ph;
      L.bg = makeBackground(pw, ph);
    }
    L.w = bw;
    L.h = bh;
    L.dpr = dpr;
    L.H = H;
    L.scale = cssScale * dpr;
    L.ox = (pw - WORLD_W * L.scale) / 2;
    L.oy = (ph - H * L.scale) / 2;
    sprites.current.setScale(L.scale);
    const s = sim.current;
    const py = H - 42 - PADDLE_H / 2 - BALL_R - 1;
    for (const b of s.balls) if (b.docked) b.y = py;
  }, []);

  useEffect(() => {
    quality.current = new AdaptiveQualityMonitor();
    const box = boxRef.current;
    if (!box) return;
    applyLayout();
    const ro = new ResizeObserver(applyLayout);
    ro.observe(box);
    return () => ro.disconnect();
  }, [applyLayout]);

  // Pointer: relative drag in the lower part moves the paddle; tap without drag launches.
  const ptr = useRef<{ id: number; x: number; t: number; moved: number; lower: boolean } | null>(null);
  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const r = e.currentTarget.getBoundingClientRect();
    ptr.current = {
      id: e.pointerId,
      x: e.clientX,
      t: performance.now(),
      moved: 0,
      lower: (e.clientY - r.top) / r.height >= 0.4,
    };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = ptr.current;
    if (!p || p.id !== e.pointerId) return;
    const dx = e.clientX - p.x;
    p.x = e.clientX;
    p.moved += Math.abs(dx);
    if (!p.lower || pausedRef.current || cardRef.current) return;
    const s = sim.current;
    const cssScale = layout.current.scale / layout.current.dpr || 1;
    s.paddleX = dragPaddle(s.paddleX, (dx / cssScale) * 1.25, s.paddleW);
  };
  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = ptr.current;
    ptr.current = null;
    if (!p || e.type === 'pointercancel') return;
    if (isTap(p.moved, performance.now() - p.t) && !pausedRef.current && !cardRef.current) launch();
  };

  // Main loop
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let hudAcc = 0;
    let hudKey = '';

    const spawnDebris = (s: typeof sim.current, b: Brick, hx: number, hy: number, broken: boolean, tint?: string) => {
      const color = tint ?? BRICK_FX_COLOR[b.kind];
      const n = Math.round((broken ? 12 : 5) * s.pScale);
      for (let i = 0; i < n; i += 1) {
        const a = Math.random() * Math.PI * 2;
        const sp = 40 + Math.random() * 120;
        const life = 0.25 + Math.random() * 0.3;
        s.sparks.push({
          x: hx, y: hy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life, max: life,
          size: 1.4 + Math.random() * 1.8, color: i % 3 === 0 ? '#FFFFFF' : color,
        });
      }
      if (broken && s.shards.length < 140) {
        const cols = b.kind === 'Core' ? 5 : 4;
        const rows = b.kind === 'Core' ? 5 : 2;
        const cw = b.w / cols;
        const ch = b.h / rows;
        for (let c = 0; c < cols; c += 1) {
          for (let r = 0; r < rows; r += 1) {
            if (s.pScale < 0.5 && (c + r) % 2) continue;
            const sx = b.x + (c + 0.5) * cw;
            const sy = b.y + (r + 0.5) * ch;
            const life = 0.7 + Math.random() * 0.5;
            s.shards.push({
              x: sx, y: sy,
              vx: (sx - (b.x + b.w / 2)) * 3 + (Math.random() - 0.5) * 70,
              vy: -40 - Math.random() * 110,
              rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 16,
              w: cw * (0.6 + Math.random() * 0.5), h: ch * (0.5 + Math.random() * 0.5),
              life, max: life, color,
            });
          }
        }
      }
    };

    const damage = (s: typeof sim.current, b: Brick, dmg: number, hx: number, hy: number, tint?: string) => {
      b.hp -= dmg;
      b.flash = 0.12;
      const broken = b.hp <= 0;
      s.score += broken ? (b.kind === 'Core' ? 500 : 100) : 40;
      spawnDebris(s, b, hx, hy, broken, tint);
      fxRef.current?.playBrickImpact(b.kind, broken);
      if (broken && b.kind !== 'Core' && shouldDropCapsule(Math.random(), s.caps.length, (s.rag > 0 ? 1 : 0) + (s.laser > 0 ? 1 : 0) + (s.fine > 0 ? 1 : 0))) {
        s.caps.push({ x: b.x + b.w / 2, y: b.y + b.h / 2, kind: randomPowerUp(Math.random()) });
      }
    };

    const hitBrick = (b: Brick, x: number, y: number, r: number): Hit | null =>
      b.kind === 'Core'
        ? circleCircleHit(x, y, r, b.x + b.w / 2, b.y + b.h / 2, b.w / 2 - 1)
        : circleRectHit(x, y, r, b.x, b.y, b.w, b.h);

    const finishClear = (s: typeof sim.current) => {
      s.phase = 'cleared';
      const timeSec = s.levelTime;
      const stars = starsForLevel(s.level, timeSec, s.livesLost);
      const bestMap = safeGetJson<Record<string, BestRecord>>(BEST_KEY, {});
      const { record, newBest } = mergeBest(bestMap[String(s.level)], timeSec, stars);
      safeSetJson(BEST_KEY, { ...bestMap, [String(s.level)]: record });
      const sm = safeGetJson<Record<string, number>>(BEST_SCORE_KEY, {});
      const levelScore = s.score;
      const ms = mergeBestScore(sm[String(s.level)], levelScore);
      safeSetJson(BEST_SCORE_KEY, { ...sm, [String(s.level)]: ms.best });
      s.lives = livesAfterClear(s.lives);
      {
        if (s.level >= LEVEL_COUNT) synthRef.current?.playWin();
        else synthRef.current?.playLevelUp();
      }
      s.pending = {
        kind: 'clear', level: s.level, campaignWin: s.level >= LEVEL_COUNT, stars, timeSec,
        score: levelScore, best: record, newBest, bestScore: ms.best, newBestScore: ms.newBest, lives: s.lives,
      };
      s.clearT = 0;
      s.balls = [];
      s.toast = s.level >= LEVEL_COUNT ? 'Ground truth raggiunta' : 'Contesto verificato';
      s.toastColor = '#F6E29C';
      s.toastT = 1.2;
      const n = Math.round(46 * s.pScale);
      for (let i = 0; i < n; i += 1) {
        const a = Math.random() * Math.PI * 2;
        const sp = 60 + Math.random() * 200;
        const life = 0.7 + Math.random() * 0.7;
        s.sparks.push({
          x: WORLD_W / 2 + (Math.random() - 0.5) * 120, y: 150 + Math.random() * 90,
          vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30, life, max: life, size: 1.6 + Math.random() * 2.2,
          color: i % 3 === 0 ? '#FFFFFF' : i % 3 === 1 ? '#F6E29C' : '#7DD3FC',
        });
      }
    };

    const tick = (now: number) => {
      const dt = Math.min(0.033, Math.max(0.001, (now - last) / 1000));
      last = now;
      const s = sim.current;
      const L = layout.current;
      const q = quality.current;
      if (q) {
        const before = q.getProfile().tier;
        const prof = (q.sampleFrame(dt * 1000), q.getProfile());
        s.pScale = prof.particleScale;
        s.glow = prof.enablePostGlow;
        if (prof.tier !== before) applyLayout();
      }

      const gp = pollPrimaryGamepad();
      if (gp.connected) {
        if (gp.pausePressed && !pad.current.pause) setPaused((v) => !v);
        if (gp.actionA && !pad.current.a && !pausedRef.current) {
          const c = cardRef.current;
          if (c) (c.kind === 'lost' ? retryLevel : nextLevel)();
          else launch();
        }
      }
      pad.current = { a: gp.actionA, pause: gp.pausePressed };

      const PY = L.H - 42;
      if (!pausedRef.current && startedRef.current) {
        s.time += dt;
        const playing = s.phase === 'playing';
        if (playing) s.levelTime += dt;
        s.toastT = Math.max(0, s.toastT - dt);
        s.rag = Math.max(0, s.rag - dt);
        s.laser = Math.max(0, s.laser - dt);
        s.laserCd = Math.max(0, s.laserCd - dt);
        s.fine = Math.max(0, s.fine - dt);
        s.recoil *= Math.exp(-16 * dt);
        const targetW = s.rag > 0 ? RAG_PADDLE_W : BASE_PADDLE_W;
        s.paddleW += (targetW - s.paddleW) * Math.min(1, dt * 12);
        if (Math.abs(targetW - s.paddleW) < 0.3) s.paddleW = targetW;
        s.paddleX = dragPaddle(s.paddleX, 0, s.paddleW);
        for (const b of s.bricks) {
          b.flash = Math.max(0, b.flash - dt);
          if (b.move) {
            const m = brickMotion(b.move, s.levelTime);
            b.x = b.ox + m.dx;
            b.y = b.oy + m.dy;
          }
        }

        if (s.clearT >= 0) {
          s.clearT += dt;
          if (s.clearT >= 1.05 && s.pending) {
            setCard(s.pending);
            s.pending = null;
          }
        }
        for (let i = s.sparks.length - 1; i >= 0; i -= 1) {
          const p = s.sparks[i];
          p.life -= dt;
          if (p.life <= 0) {
            s.sparks.splice(i, 1);
            continue;
          }
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vx *= 0.96;
          p.vy *= 0.96;
        }
        for (let i = s.shards.length - 1; i >= 0; i -= 1) {
          const p = s.shards[i];
          p.life -= dt;
          if (p.life <= 0) {
            s.shards.splice(i, 1);
            continue;
          }
          p.vy += 420 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.rot += p.vr * dt;
        }

        if (playing) {
          const kx = (keys.current.right ? 1 : 0) - (keys.current.left ? 1 : 0);
          const mv = kx || (gp.connected && Math.abs(gp.x) > 0.05 ? gp.x : 0);
          if (mv) s.paddleX = dragPaddle(s.paddleX, mv * 340 * dt, s.paddleW);

          // auto launch
          const anyDocked = s.balls.some((b) => b.docked);
          const d = stepDockTimer(s.dock, anyDocked, dt);
          s.dock = d.timer;
          if (d.launch) launch();

          // laser
          if (s.laser > 0 && s.laserCd <= 0) {
            s.laserCd = LASER_COOLDOWN;
            s.lasers.push({ x: s.paddleX - s.paddleW / 2 + 7, y: PY - 8 }, { x: s.paddleX + s.paddleW / 2 - 7, y: PY - 8 });
            synthRef.current?.playShoot();
          }
          for (let i = s.lasers.length - 1; i >= 0; i -= 1) {
            const lz = s.lasers[i];
            lz.y -= 460 * dt;
            let gone = lz.y < 4;
            if (!gone) {
              for (const b of s.bricks) {
                if (b.hp <= 0) continue;
                const h = hitBrick(b, lz.x, lz.y, 2);
                if (h) {
                  damage(s, b, 1, lz.x, lz.y, '#FDBA74');
                  gone = true;
                  break;
                }
              }
            }
            if (gone) s.lasers.splice(i, 1);
          }

          // balls
          const fine = s.fine > 0;
          const spd = ballSpeedForLevel(s.level);
          const survivors: Ball[] = [];
          for (const ball of s.balls) {
            if (ball.docked) {
              ball.x = s.paddleX;
              ball.y = PY - PADDLE_H / 2 - BALL_R - 1 - s.recoil * 0.3;
              survivors.push(ball);
              continue;
            }
            for (const [id, cd] of ball.pierced) {
              if (cd - dt <= 0) ball.pierced.delete(id);
              else ball.pierced.set(id, cd - dt);
            }
            const steps = Math.max(1, Math.ceil((Math.hypot(ball.vx, ball.vy) * dt) / 3));
            const sdt = dt / steps;
            for (let st = 0; st < steps; st += 1) {
              ball.x += ball.vx * sdt;
              ball.y += ball.vy * sdt;
              if (ball.x - BALL_R < 4) {
                ball.x = 4 + BALL_R;
                ball.vx = Math.abs(ball.vx);
                fxRef.current?.playWallTick();
              } else if (ball.x + BALL_R > WORLD_W - 4) {
                ball.x = WORLD_W - 4 - BALL_R;
                ball.vx = -Math.abs(ball.vx);
                fxRef.current?.playWallTick();
              }
              if (ball.y - BALL_R < 6) {
                ball.y = 6 + BALL_R;
                ball.vy = Math.abs(ball.vy);
                fxRef.current?.playWallTick();
              }
              // paddle
              if (
                ball.vy > 0 &&
                ball.y + BALL_R >= PY - PADDLE_H / 2 &&
                ball.y - BALL_R <= PY + PADDLE_H / 2 &&
                Math.abs(ball.x - s.paddleX) <= s.paddleW / 2 + BALL_R * 0.6
              ) {
                const off = (ball.x - s.paddleX) / (s.paddleW / 2);
                const v = paddleBounce(off, spd);
                ball.vx = v.vx;
                ball.vy = v.vy;
                ball.y = PY - PADDLE_H / 2 - BALL_R - 0.5;
                s.recoil = 4;
                fxRef.current?.playPaddleHit();
              }
              // bricks
              for (const b of s.bricks) {
                if (b.hp <= 0) continue;
                if (fine && ball.pierced.has(b.id)) continue;
                const h = hitBrick(b, ball.x, ball.y, BALL_R);
                if (!h) continue;
                damage(s, b, fine ? 2 : 1, ball.x, ball.y, fine ? '#FBBF24' : undefined);
                if (fine) {
                  ball.pierced.set(b.id, 0.25);
                } else {
                  const r = reflect(ball.vx, ball.vy, h.nx, h.ny);
                  const n = normalizeVelocity(r.vx, r.vy, spd);
                  ball.vx = n.vx;
                  ball.vy = n.vy;
                  ball.x += h.nx * (h.depth + 0.1);
                  ball.y += h.ny * (h.depth + 0.1);
                  break;
                }
              }
              s.bricks = s.bricks.filter((b) => b.hp > 0);
            }
            ball.trail.push({ x: ball.x, y: ball.y });
            if (ball.trail.length > 12) ball.trail.shift();
            if (ball.y - BALL_R <= L.H + 10) survivors.push(ball);
          }
          s.balls = survivors;

          // capsules
          for (let i = s.caps.length - 1; i >= 0; i -= 1) {
            const c = s.caps[i];
            c.y += 175 * dt;
            if (Math.abs(c.y - PY) <= 14 && Math.abs(c.x - s.paddleX) <= s.paddleW / 2 + 20) {
              s.caps.splice(i, 1);
              s.score += 80;
              const st = POWER_STYLE[c.kind];
              s.toast = st.toast;
              s.toastColor = st.color;
              s.toastT = 1.4;
              synthRef.current?.playPowerup();
              if (c.kind === 'RAG') s.rag = 12;
              else if (c.kind === 'TEMP 0.1') s.laser = 7;
              else if (c.kind === 'FINE-TUNE') s.fine = 6;
              else {
                const ref = s.balls.find((b) => !b.docked) ?? s.balls[0];
                if (ref) {
                  if (ref.docked) {
                    ref.docked = false;
                    const v = paddleBounce(0.1, spd);
                    ref.vx = v.vx;
                    ref.vy = v.vy;
                  }
                  while (s.balls.length < 3) {
                    const k = s.balls.length === 1 ? -1 : 1;
                    const n = normalizeVelocity(ref.vx + k * 90, ref.vy, spd);
                    s.balls.push({ x: ref.x, y: ref.y, vx: n.vx, vy: n.vy, docked: false, trail: [], pierced: new Map() });
                  }
                }
              }
            } else if (c.y > L.H + 20) s.caps.splice(i, 1);
          }

          if (s.bricks.length === 0) finishClear(s);
          else if (s.balls.length === 0) {
            s.lives -= 1;
            s.livesLost += 1;
            synthRef.current?.playFail();
            if (s.lives <= 0) {
              s.lives = 0;
              s.phase = 'lost';
              setCard({
                kind: 'lost', level: s.level, campaignWin: false, stars: 0, timeSec: s.levelTime, score: s.score,
                best: null, newBest: false, bestScore: 0, newBestScore: false, lives: 0,
              });
            } else {
              s.balls = [dockedBall(s.paddleX, PY - PADDLE_H / 2 - BALL_R - 1)];
              s.dock = 0;
              s.rag = 0;
              s.laser = 0;
              s.fine = 0;
              s.toast = `Sfera persa · ${s.lives} ${s.lives === 1 ? 'vita' : 'vite'}`;
              s.toastColor = '#FCA5A5';
              s.toastT = 1.3;
            }
          }
        }
      }

      draw(s, L, PY);

      hudAcc += dt;
      if (hudAcc >= 0.1) {
        hudAcc = 0;
        const key = `${s.level}|${s.score}|${s.lives}|${s.rag > 0}|${s.laser > 0}|${s.fine > 0}|${s.balls.length}`;
        if (key !== hudKey) {
          hudKey = key;
          setHud({ level: s.level, score: s.score, lives: s.lives, rag: s.rag > 0, laser: s.laser > 0, fine: s.fine > 0, balls: s.balls.length });
        }
      }
      raf = requestAnimationFrame(tick);
    };

    const draw = (s: typeof sim.current, L: typeof layout.current, PY: number) => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx || canvas.width === 0) return;
      const cache = sprites.current;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (L.bg) ctx.drawImage(L.bg, 0, 0);
      else {
        ctx.fillStyle = '#050A18';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.setTransform(L.scale, 0, 0, L.scale, L.ox, L.oy);

      // parallax bokeh: far discs drift slowly, near discs move more with the paddle
      for (let i = 0; i < BOKEH.length; i += 1) {
        const k = BOKEH[i];
        const spr = cache.get(`bok|${i}`, () => makeBokehSprite(k.r, k.rgb, cache.scale));
        const yy = ((k.y + s.time * k.speed) % (L.H + 60)) - 30;
        const xx = k.x + (s.paddleX - WORLD_W / 2) * -0.08 * k.depth + Math.sin(s.time * 0.3 + i) * 4;
        ctx.globalAlpha = 0.5 + 0.5 * Math.sin(s.time * 0.7 + i * 1.7) * 0.5;
        ctx.drawImage(spr, xx - k.r, yy - k.r, k.r * 2 + 2, k.r * 2 + 2);
      }
      ctx.globalAlpha = 1;

      // blinking server LEDs for depth
      for (let i = 0; i < 10; i += 1) {
        const on = Math.sin(s.time * (1.3 + i * 0.37) + i * 2.1) > 0.3;
        if (!on) continue;
        const x = i % 2 ? WORLD_W - 6 - (i % 5) * 3 : 6 + (i % 5) * 3;
        ctx.fillStyle = i % 3 === 0 ? 'rgba(74,222,128,0.8)' : 'rgba(34,211,238,0.8)';
        ctx.fillRect(x, 80 + i * 44, 2, 2);
      }

      // play-field border (glass rail)
      ctx.strokeStyle = 'rgba(120,200,255,0.16)';
      ctx.lineWidth = 1;
      ctx.strokeRect(2.5, 4.5, WORLD_W - 5, L.H - 7);

      // bricks
      for (const b of s.bricks) {
        if (b.kind === 'Core') {
          drawCore(ctx, b.x + b.w / 2, b.y + b.h / 2, b.w / 2, s.time, b.hp / b.maxHp, b.flash, s.glow);
          continue;
        }
        const stage = crackStage(b.hp, b.maxHp);
        const kind = b.kind;
        const spr = cache.get(`${kind}|${b.w.toFixed(1)}|${b.h}|${stage}`, () =>
          makeBrickSprite(kind, b.w, b.h, stage, cache.scale),
        );
        ctx.drawImage(spr, b.x - SPRITE_PADDING, b.y - SPRITE_PADDING, b.w + SPRITE_PADDING * 2, b.h + SPRITE_PADDING * 2);
        if (b.flash > 0) {
          ctx.fillStyle = `rgba(255,255,255,${Math.min(0.6, b.flash * 5)})`;
          ctx.beginPath();
          ctx.roundRect(b.x, b.y, b.w, b.h, 3.5);
          ctx.fill();
        }
      }

      // capsules
      for (const c of s.caps) {
        const st = POWER_STYLE[c.kind];
        const spr = cache.get(`cap|${c.kind}`, () => makeCapsuleSprite(46, 18, st.color, st.short, cache.scale));
        const pulse = 0.85 + 0.15 * Math.sin(s.time * 9);
        if (s.glow) {
          const lg = cache.get(`caplight|${c.kind}`, () => makeLightSprite(90, 60, hexRgb(st.color), cache.scale));
          ctx.globalAlpha = pulse;
          ctx.drawImage(lg, c.x - 45, c.y - 30, 90, 60);
          ctx.globalAlpha = 1;
        }
        ctx.drawImage(spr, c.x - 23 - 8, c.y - 9 - 8, 62, 34);
      }

      // glass shards: triangles with a bright edge
      for (const p of s.shards) {
        const a = Math.min(1, (p.life / p.max) * 1.6);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = a * 0.85;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(-p.w / 2, p.h / 2);
        ctx.lineTo(p.w / 2, p.h / 3);
        ctx.lineTo(-p.w * 0.1, -p.h / 2);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = a;
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 0.7;
        ctx.stroke();
        ctx.restore();
      }
      ctx.globalAlpha = 1;

      // sparks
      if (s.glow) ctx.globalCompositeOperation = 'lighter';
      for (const p of s.sparks) {
        ctx.globalAlpha = Math.max(0, p.life / p.max);
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      }
      ctx.globalAlpha = 1;

      // lasers
      for (const lz of s.lasers) {
        const g = ctx.createLinearGradient(0, lz.y, 0, lz.y + 16);
        g.addColorStop(0, 'rgba(255,237,213,1)');
        g.addColorStop(1, 'rgba(249,115,22,0)');
        ctx.fillStyle = g;
        ctx.fillRect(lz.x - 1.5, lz.y, 3, 16);
      }
      ctx.globalCompositeOperation = 'source-over';

      // paddle
      const pw = Math.round(s.paddleW / 2) * 2;
      const label = pw >= 110 ? 'SYSTEM PROMPT' : 'PROMPT';
      const pspr = cache.get(`pad|${pw}`, () => makePaddleSprite(pw, PADDLE_H, cache.scale, label));
      const floorLight = cache.get('padlight', () => makeLightSprite(200, 46, '34,211,238', cache.scale));
      const lw = pw * 1.9;
      ctx.drawImage(floorLight, s.paddleX - lw / 2, PY - 10, lw, lw * 0.23);
      const pPad = 9;
      const yOff = s.recoil * 0.4;
      ctx.drawImage(pspr, s.paddleX - pw / 2 - pPad, PY - PADDLE_H / 2 - pPad + yOff, pw + pPad * 2, PADDLE_H + pPad * 2);
      if (s.laser > 0) {
        ctx.fillStyle = '#F97316';
        ctx.fillRect(s.paddleX - pw / 2 + 5, PY - PADDLE_H / 2 - 2 + yOff, 4, 3);
        ctx.fillRect(s.paddleX + pw / 2 - 9, PY - PADDLE_H / 2 - 2 + yOff, 4, 3);
      }

      // balls
      const gold = s.fine > 0;
      const bspr = cache.get(`ball|${gold ? 1 : 0}`, () => makeBallSprite(BALL_R, gold, cache.scale));
      const bs = BALL_R * 8;
      for (const b of s.balls) {
        if (s.glow && b.trail.length > 1) {
          ctx.globalCompositeOperation = 'lighter';
          for (let i = 0; i < b.trail.length - 1; i += 1) {
            const f = i / b.trail.length;
            const a = b.trail[i];
            const z = bs * (0.25 + 0.4 * f);
            ctx.globalAlpha = 0.28 * f;
            ctx.drawImage(bspr, a.x - z / 2, a.y - z / 2, z, z);
          }
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = 'source-over';
        }
        ctx.drawImage(bspr, b.x - bs / 2, b.y - bs / 2, bs, bs);
      }

      // level clear: flash and expanding shock rings
      if (s.clearT >= 0 && s.clearT < 1.4) {
        const t = s.clearT;
        if (t < 0.25) {
          ctx.fillStyle = `rgba(255,244,214,${0.28 * (1 - t / 0.25)})`;
          ctx.fillRect(0, 0, WORLD_W, L.H);
        }
        ctx.lineWidth = 2;
        for (let k = 0; k < 3; k += 1) {
          const rt = t - k * 0.14;
          if (rt <= 0) continue;
          ctx.strokeStyle = `rgba(${k === 1 ? '125,211,252' : '246,226,156'},${Math.max(0, 0.7 - rt * 0.55)})`;
          ctx.beginPath();
          ctx.arc(WORLD_W / 2, 190, rt * 300, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // toast
      if (s.toastT > 0) {
        const a = Math.min(1, s.toastT / 0.4);
        ctx.globalAlpha = a;
        ctx.font = '800 12px "JetBrains Mono", ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const tw = ctx.measureText(s.toast).width + 22;
        const ty = L.H * 0.56;
        ctx.fillStyle = 'rgba(5,10,24,0.78)';
        ctx.beginPath();
        ctx.roundRect(WORLD_W / 2 - tw / 2, ty - 13, tw, 26, 13);
        ctx.fill();
        ctx.strokeStyle = s.toastColor;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = s.toastColor;
        ctx.fillText(s.toast, WORLD_W / 2, ty + 0.5);
        ctx.globalAlpha = 1;
      }

      // one-line hint while the first ball waits
      if (!s.launchedOnce && s.phase === 'playing' && s.balls.some((b) => b.docked)) {
        ctx.font = '700 10px "JetBrains Mono", ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(203,213,225,0.82)';
        ctx.fillText('Trascina per muovere · tocca per lanciare', WORLD_W / 2, PY + 28);
      }
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [applyLayout, launch, nextLevel, retryLevel]);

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
    <div className="mono" style={hudStyle} title={LEVEL_NAMES[hud.level - 1]}>
      <span style={{ color: '#A5F3FC' }}>LV{hud.level}/5</span>
      <span style={{ color: '#F6E29C' }}>{hud.score}</span>
      <span style={{ color: hud.lives > 1 ? '#4ADE80' : '#F43F5E' }}>{'♥'.repeat(hud.lives) || '0'}</span>
    </div>
  );

  const tierTimes = card && card.kind === 'clear' ? card.best : null;

  return (
    <ArcadeStage
      title="Prompt Arkanoid · Ground Truth"
      subtitle={LEVEL_NAMES[hud.level - 1]}
      tutorialHint="Trascina il dito nella metà bassa per muovere il paddle · tocca per lanciare (parte da sola dopo 1,5 s)."
      paused={paused}
      onTogglePause={() => setPaused((v) => !v)}
      onRestart={resetAll}
      onStart={() => { startedRef.current = true; }}
      hudTop={hudTop}
    >
      <div
        ref={boxRef}
        style={{ position: 'relative', flex: '1 1 0', minHeight: 0, width: '100%', overflow: 'hidden', background: '#050914' }}
      >
        <canvas
          ref={canvasRef}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block', touchAction: 'none' }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        />
        <div
          className="mono"
          style={{ position: 'absolute', top: 6, left: 6, display: 'flex', gap: 4, pointerEvents: 'none', fontSize: '0.66rem', fontWeight: 800 }}
        >
          {hud.rag && <span className="badge badge-cyan mono">RAG</span>}
          {hud.laser && <span className="badge badge-amber mono">LASER</span>}
          {hud.fine && <span className="badge badge-amber mono">FINE-TUNE</span>}
          {hud.balls > 1 && <span className="badge badge-success mono">x{hud.balls}</span>}
        </div>

        {paused && !card && (
          <div
            style={{
              position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center',
              justifyContent: 'center', gap: 10, background: 'rgba(3, 7, 14, 0.7)', backdropFilter: 'blur(3px)',
            }}
          >
            <span className="mono" style={{ fontSize: '0.8rem', letterSpacing: '0.14em', color: '#F6E29C' }}>
              IN PAUSA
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

        {card && (
          <div
            style={{
              position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
              padding: 10, background: 'rgba(3, 7, 14, 0.66)', backdropFilter: 'blur(3px)',
            }}
          >
            <div className="card-frame-legendary" data-testid="level-card" style={{ width: 'min(100%, 280px)', maxHeight: '100%' }}>
              <div className="card-frame-inner" style={{ alignItems: 'center', textAlign: 'center', gap: 6, padding: '10px 12px 12px' }}>
                <span className="mono" style={{ fontSize: '0.66rem', letterSpacing: '0.14em', color: '#F6E29C' }}>
                  {card.campaignWin ? 'CAMPAGNA COMPLETATA' : `LIVELLO ${card.level}/${LEVEL_COUNT}`}
                </span>
                <h3 className="collector-title" style={{ fontSize: '1rem', display: 'flex', alignItems: 'center', gap: 6 }}>
                  {card.kind === 'lost' ? null : card.campaignWin ? <Trophy size={18} /> : <Sparkles size={16} />}
                  {card.kind === 'lost' ? 'CONTESTO ESAURITO' : LEVEL_NAMES[card.level - 1].replace(/^Lv\.\d /, '')}
                </h3>
                <hr className="collector-divider" />
                {card.kind === 'clear' && (
                  <div style={{ display: 'flex', gap: 6 }} aria-label={`${card.stars} stelle su 3`}>
                    {[1, 2, 3].map((n) => (
                      <Star
                        key={n}
                        size={30}
                        strokeWidth={1.6}
                        color={n <= card.stars ? '#F6E29C' : '#475569'}
                        fill={n <= card.stars ? '#D4AF37' : 'transparent'}
                        style={{ filter: n <= card.stars ? 'drop-shadow(0 0 6px rgba(212,175,55,0.7))' : 'none' }}
                      />
                    ))}
                  </div>
                )}
                <div className="mono" style={{ fontSize: '0.8rem', color: '#E2E8F0', lineHeight: 1.45 }}>
                  <div>
                    PUNTI {card.score} · TEMPO {card.timeSec.toFixed(1)}s
                  </div>
                  {card.kind === 'clear' && (
                    <>
                      <div style={{ color: card.newBestScore ? '#6EE7B7' : '#94A3B8' }}>
                        {card.newBestScore ? 'NUOVO RECORD ' : 'RECORD '}
                        {card.bestScore} pt
                      </div>
                      <div style={{ color: '#94A3B8' }}>
                        {tierTimes ? `MIGLIOR TEMPO ${tierTimes.time.toFixed(1)}s · ` : ''}
                        VITE {'♥'.repeat(card.lives)}
                      </div>
                    </>
                  )}
                </div>
                <p className="collector-tagline" style={{ fontSize: '0.72rem' }}>
                  {card.kind === 'lost'
                    ? 'Troppe allucinazioni. Si riparte dal livello, con 3 vite.'
                    : card.stars === 3
                      ? 'Ground truth verificata. Zero allucinazioni.'
                      : card.stars === 2
                        ? 'Buono. Qualche bias è sopravvissuto.'
                        : 'Passato, ma il modello suda ancora.'}
                </p>
                <div style={{ display: 'flex', gap: 8, marginTop: 2, width: '100%' }}>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={retryLevel}
                    style={{ flex: 1, minHeight: 44, padding: '6px 10px', fontWeight: 700, justifyContent: 'center' }}
                  >
                    <RotateCcw size={15} />
                    <span>Riprova</span>
                  </button>
                  {card.kind === 'clear' && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={nextLevel}
                      style={{ flex: 1.2, minHeight: 44, padding: '6px 10px', fontWeight: 700, justifyContent: 'center' }}
                    >
                      <span>{card.campaignWin ? 'Da capo' : 'Avanti'}</span>
                      <ChevronRight size={16} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </ArcadeStage>
  );
}
