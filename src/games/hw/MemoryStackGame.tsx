import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronRight, RotateCcw, Sparkles, Star, Trophy, Volume2, VolumeX } from 'lucide-react';
import { ArcadeStage } from '../../components/ArcadeStage';
import { pollPrimaryGamepad } from '../../hooks/useGamepad';
import { ChiptuneSynth } from '../../utils/chiptune';
import { isGlobalAudioMuted, subscribeGlobalAudioMuted } from '../../utils/audioSettings';
import { safeGetJson, safeSetJson } from '../../utils/storage';
import {
  COLS,
  cumulativeLines,
  holesUnder,
  linesForLevel,
  linesInLevel,
  MAX_LEVEL,
  ROWS,
  collides,
  createEmptyGrid,
  fallInterval,
  findFullRows,
  isDownFlick,
  landingY,
  lineScore,
  mergeBest,
  removeRows,
  rotateMatrixCW,
  shuffledBag,
  spawnPiece,
  starsFromLevelScore,
  STAR_NORM,
} from './memstack/memoryStackLogic';
import type { ActivePiece, BestRecord, BlockId, Grid } from './memstack/memoryStackLogic';

/*
 * Memory Stack: Tetris-like. Pieces are glossy DDR memory modules, the well is a DIMM bay.
 * Controls (one thumb, on the board only): tap = rotate, drag left/right = move by cells,
 * slow drag down = soft drop, fast flick down = hard drop (ends the gesture).
 * Keyboard: arrows / WASD / space. Gamepad: d-pad, A rotate, B hard drop.
 * No on-screen buttons: the gestures cover every action, so the whole height is the board.
 */

const BEST_LEVELS_KEY = 'memory-stack:best-levels';
const BEST_SCORE_KEY = 'memory-stack:best-score';

const COLORS: Record<BlockId, string> = {
  INT8: '#00E6FF',
  FLOAT32: '#F5DC93',
  DMA: '#B47AFF',
  STRUCT: '#10B981',
  FIFO: '#38BDF8',
  HEAP: '#F59E0B',
  STACK: '#FB7185',
};

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  shape?: 'chip' | 'star';
  rot?: number;
  vr?: number;
  g?: number;
}
interface Eject {
  row: number;
  ids: Array<BlockId | null>;
  t: number;
  max: number;
}
interface Layout {
  w: number;
  h: number;
  dpr: number;
  cell: number;
  wx: number;
  wy: number;
  ww: number;
  wh: number;
  rail: number;
}

type CardState =
  | { kind: 'level'; level: number; stars: number; gained: number; best: BestRecord; newBest: boolean }
  | { kind: 'over'; score: number; lines: number; level: number; best: number; newBest: boolean }
  | { kind: 'win'; score: number; best: number; newBest: boolean };

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function shade(hex: string, amt: number): string {
  const [r, g, b] = hexToRgb(hex);
  const f = (v: number) => Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

const spriteCache = new Map<string, HTMLCanvasElement>();

/** One cell of a DDR stick: green PCB, anodised heat spreader with bevel, two black chips with legs, gold fingers. */
function getSprite(id: BlockId, size: number): HTMLCanvasElement {
  const key = `${id}:${size}`;
  const hit = spriteCache.get(key);
  if (hit) return hit;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const c = cv.getContext('2d');
  if (!c) return cv;
  const col = COLORS[id];
  const p = Math.max(1, size * 0.05);
  const x = p;
  const y = p;
  const s = size - p * 2;
  const rr = s * 0.14;
  const lw = Math.max(0.6, size * 0.014);
  // PCB body (soft green, darker at the bottom)
  const pcb = c.createLinearGradient(0, y, 0, y + s);
  pcb.addColorStop(0, '#1e6b52');
  pcb.addColorStop(1, '#0a3226');
  c.fillStyle = pcb;
  c.beginPath();
  c.roundRect(x, y, s, s, rr);
  c.fill();
  // heat spreader: rounded plate with bevel, highlight and brushed texture
  const px = x + s * 0.07;
  const py = y + s * 0.07;
  const pw = s * 0.86;
  const ph = s * 0.52;
  const plate = c.createLinearGradient(0, py, 0, py + ph);
  plate.addColorStop(0, shade(col, 0.55));
  plate.addColorStop(0.3, shade(col, 0.1));
  plate.addColorStop(0.7, col);
  plate.addColorStop(1, shade(col, -0.5));
  c.fillStyle = plate;
  c.beginPath();
  c.roundRect(px, py, pw, ph, s * 0.09);
  c.fill();
  c.strokeStyle = 'rgba(255,255,255,0.14)';
  c.lineWidth = lw;
  for (let i = 1; i < 5; i += 1) {
    c.beginPath();
    c.moveTo(px + pw * 0.07, py + (ph * i) / 5);
    c.lineTo(px + pw * 0.93, py + (ph * i) / 5);
    c.stroke();
  }
  c.strokeStyle = 'rgba(255,255,255,0.55)';
  c.beginPath();
  c.moveTo(px + s * 0.08, py + lw);
  c.lineTo(px + pw - s * 0.08, py + lw);
  c.stroke();
  c.strokeStyle = 'rgba(0,0,0,0.4)';
  c.beginPath();
  c.moveTo(px + s * 0.06, py + ph - lw);
  c.lineTo(px + pw - s * 0.06, py + ph - lw);
  c.stroke();
  // status LED
  c.fillStyle = 'rgba(255,255,255,0.85)';
  c.beginPath();
  c.arc(px + pw - s * 0.1, py + ph * 0.5, Math.max(0.8, s * 0.035), 0, Math.PI * 2);
  c.fill();
  // two black memory chips with legs and specular edge
  for (let i = 0; i < 2; i += 1) {
    const cx = x + s * (0.12 + i * 0.45);
    const cy = y + s * 0.64;
    const cw = s * 0.34;
    const ch = s * 0.17;
    c.fillStyle = 'rgba(0,0,0,0.5)';
    c.fillRect(cx + 0.5, cy + 1, cw, ch);
    const g = c.createLinearGradient(0, cy, 0, cy + ch);
    g.addColorStop(0, '#323a4a');
    g.addColorStop(0.4, '#10141c');
    g.addColorStop(1, '#030507');
    c.fillStyle = g;
    c.beginPath();
    c.roundRect(cx, cy, cw, ch, s * 0.025);
    c.fill();
    c.fillStyle = 'rgba(255,255,255,0.4)';
    c.fillRect(cx + cw * 0.06, cy, cw * 0.88, Math.max(0.6, size * 0.014));
    c.fillStyle = 'rgba(255,255,255,0.45)';
    c.fillRect(cx + cw * 0.1, cy + ch * 0.25, cw * 0.09, cw * 0.09);
    c.fillStyle = '#b8bcc6';
    for (let k = 0; k < 4; k += 1) c.fillRect(cx + cw * (0.1 + k * 0.24), cy + ch, cw * 0.1, Math.max(0.7, s * 0.03));
  }
  // gold fingers with specular
  const fy = y + s * 0.87;
  const gold = c.createLinearGradient(0, fy, 0, fy + s * 0.11);
  gold.addColorStop(0, '#FFF6C4');
  gold.addColorStop(0.45, '#E2B93B');
  gold.addColorStop(1, '#7d5c10');
  c.fillStyle = gold;
  for (let i = 0; i < 5; i += 1) c.fillRect(x + s * (0.09 + i * 0.172), fy, s * 0.12, s * 0.1);
  // gloss and outline
  c.save();
  c.beginPath();
  c.roundRect(x, y, s, s, rr);
  c.clip();
  const gl = c.createLinearGradient(x, y, x + s * 0.8, y + s * 0.9);
  gl.addColorStop(0, 'rgba(255,255,255,0.38)');
  gl.addColorStop(0.4, 'rgba(255,255,255,0.04)');
  gl.addColorStop(1, 'rgba(0,0,0,0.18)');
  c.fillStyle = gl;
  c.fillRect(x, y, s, s);
  c.restore();
  c.strokeStyle = 'rgba(255,255,255,0.32)';
  c.lineWidth = Math.max(0.7, size * 0.02);
  c.beginPath();
  c.roundRect(x + 0.5, y + 0.5, s - 1, s - 1, rr);
  c.stroke();
  c.strokeStyle = 'rgba(0,0,0,0.6)';
  c.beginPath();
  c.roundRect(x, y, s, s, rr);
  c.stroke();
  spriteCache.set(key, cv);
  return cv;
}

function computeLayout(w: number, h: number, dpr: number): Layout {
  const rail = 8;
  const capV = 14;
  const cell = Math.max(8, Math.floor(Math.min((h - capV * 2) / ROWS, (w - 2 * 46 - 2 * rail) / COLS)));
  const ww = cell * COLS;
  const wh = cell * ROWS;
  return { w, h, dpr, cell, wx: Math.round((w - ww) / 2), wy: Math.round((h - wh) / 2), ww, wh, rail };
}

/** Motherboard backdrop (static, cached per size): green PCB, VRM, capacitors, heatsink, DIMM socket housing. */
function buildBackdrop(L: Layout): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = Math.round((L.w + 8) * L.dpr);
  cv.height = Math.round((L.h + 8) * L.dpr);
  const c = cv.getContext('2d');
  if (!c) return cv;
  c.scale(L.dpr, L.dpr);
  c.translate(4, 4); // 4 px bleed on each side for the parallax sway
  const bg = c.createLinearGradient(0, 0, L.w, L.h);
  bg.addColorStop(0, '#12402f');
  bg.addColorStop(0.5, '#0b2e23');
  bg.addColorStop(1, '#061a14');
  c.fillStyle = bg;
  c.fillRect(-4, -4, L.w + 8, L.h + 8);
  // soft warm key light from the top left
  const key = c.createRadialGradient(L.w * 0.2, L.h * 0.05, 4, L.w * 0.2, L.h * 0.05, L.h * 0.9);
  key.addColorStop(0, 'rgba(255,236,190,0.20)');
  key.addColorStop(1, 'rgba(255,236,190,0)');
  c.fillStyle = key;
  c.fillRect(-4, -4, L.w + 8, L.h + 8);
  let seed = 11;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  // fine PCB traces in pairs, with a thin highlight under each
  c.lineWidth = 1.3;
  for (let i = 0; i < 26; i += 1) {
    const side = i % 2;
    const y = rnd() * L.h;
    const len = 14 + rnd() * Math.max(6, L.wx - 18);
    const x0 = side === 0 ? 2 : L.w - 2;
    const dir = side === 0 ? 1 : -1;
    const jog = rnd() > 0.5 ? 6 : -6;
    for (const o of [0, 3.2]) {
      c.strokeStyle = i % 5 === 0 ? 'rgba(120,235,225,0.20)' : 'rgba(230,190,90,0.22)';
      c.beginPath();
      c.moveTo(x0, y + o);
      c.lineTo(x0 + dir * len * 0.6, y + o);
      c.lineTo(x0 + dir * len * 0.6 + dir * 6, y + o + jog);
      c.lineTo(x0 + dir * len, y + o + jog);
      c.stroke();
    }
    const pg = c.createRadialGradient(x0 + dir * len - 0.5, y + jog - 0.5, 0.2, x0 + dir * len, y + jog, 2.4);
    pg.addColorStop(0, '#FFF1B0');
    pg.addColorStop(1, '#8a6a14');
    c.fillStyle = pg;
    c.beginPath();
    c.arc(x0 + dir * len, y + jog, 2.2, 0, Math.PI * 2);
    c.fill();
  }
  // side components: electrolytic capacitors (cylinders), chokes, heatsink fins
  const colW = Math.max(0, L.wx - L.rail - 6);
  for (let i = 0; i < 9; i += 1) {
    const side = i % 2;
    const cx = side === 0 ? 3 + rnd() * Math.max(2, colW - 16) : L.wx + L.ww + L.rail + 6 + rnd() * Math.max(2, colW - 16);
    const cy = 24 + rnd() * (L.h - 60);
    const kind = i % 3;
    if (kind === 0) {
      const g = c.createLinearGradient(cx, 0, cx + 11, 0);
      g.addColorStop(0, '#0d1520');
      g.addColorStop(0.35, '#8696b0');
      g.addColorStop(1, '#0f1824');
      c.fillStyle = 'rgba(0,0,0,0.4)';
      c.beginPath();
      c.ellipse(cx + 6.5, cy + 15, 7, 2.6, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = g;
      c.beginPath();
      c.roundRect(cx, cy, 11, 14, 2);
      c.fill();
      c.fillStyle = '#c9d3e4';
      c.beginPath();
      c.ellipse(cx + 5.5, cy, 5.5, 2, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#e8c35a';
      c.fillRect(cx + 1, cy + 5, 9, 1.4);
    } else if (kind === 1) {
      c.fillStyle = 'rgba(0,0,0,0.4)';
      c.fillRect(cx + 1.5, cy + 2.5, 13, 11);
      const g = c.createLinearGradient(cx, cy, cx + 13, cy + 11);
      g.addColorStop(0, '#3a4252');
      g.addColorStop(1, '#0c1018');
      c.fillStyle = g;
      c.beginPath();
      c.roundRect(cx, cy, 13, 11, 2);
      c.fill();
      c.fillStyle = 'rgba(255,255,255,0.3)';
      c.fillRect(cx + 1, cy + 0.5, 11, 1);
    } else {
      for (let f = 0; f < 4; f += 1) {
        const g = c.createLinearGradient(cx, 0, cx + 4, 0);
        g.addColorStop(0, '#dfe7f2');
        g.addColorStop(1, '#5c6b82');
        c.fillStyle = g;
        c.fillRect(cx + f * 5, cy, 3.4, 14);
      }
    }
  }
  // mounting holes with gold ring
  for (const [mx, my] of [[10, 10], [L.w - 10, 10], [10, L.h - 10], [L.w - 10, L.h - 10]]) {
    const g = c.createRadialGradient(mx, my, 1, mx, my, 6);
    g.addColorStop(0, '#02080a');
    g.addColorStop(0.55, '#02080a');
    g.addColorStop(0.62, '#E2B93B');
    g.addColorStop(1, '#6a4f10');
    c.fillStyle = g;
    c.beginPath();
    c.arc(mx, my, 6, 0, Math.PI * 2);
    c.fill();
  }
  // silkscreen
  c.fillStyle = 'rgba(255,255,255,0.22)';
  c.font = '700 8px ui-monospace, monospace';
  c.textAlign = 'center';
  c.fillText('DDR5  CH-A', L.w / 2, 11);
  c.fillText('BDSOUND  REV.A', L.w / 2, L.h - 4);
  // DIMM socket housing around the well: black plastic with bevel and a soft cast shadow
  const hx = L.wx - L.rail - 7;
  const hy = L.wy - 17;
  const hw = L.ww + L.rail * 2 + 14;
  const hh = L.wh + 34;
  c.save();
  c.shadowColor = 'rgba(0,0,0,0.75)';
  c.shadowBlur = 18;
  c.shadowOffsetY = 7;
  const hg = c.createLinearGradient(0, hy, 0, hy + hh);
  hg.addColorStop(0, '#2b3342');
  hg.addColorStop(0.15, '#161b25');
  hg.addColorStop(1, '#090c12');
  c.fillStyle = hg;
  c.beginPath();
  c.roundRect(hx, hy, hw, hh, 9);
  c.fill();
  c.restore();
  c.strokeStyle = 'rgba(255,255,255,0.16)';
  c.lineWidth = 1;
  c.beginPath();
  c.roundRect(hx + 0.5, hy + 0.5, hw - 1, hh - 1, 9);
  c.stroke();
  // vignette
  const vg = c.createRadialGradient(L.w / 2, L.h / 2, L.h * 0.3, L.w / 2, L.h / 2, L.h * 0.85);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.5)');
  c.fillStyle = vg;
  c.fillRect(-4, -4, L.w + 8, L.h + 8);
  return cv;
}

export function MemoryStackGame() {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const synthRef = useRef<ChiptuneSynth | null>(null);
  const layoutRef = useRef<Layout>(computeLayout(372, 440, 1));
  const backdropRef = useRef<HTMLCanvasElement | null>(null);

  const [paused, setPaused] = useState<boolean>(true); // held until the intro START
  const pausedRef = useRef<boolean>(false);
  pausedRef.current = paused;

  const [localAudioOn, setLocalAudioOn] = useState<boolean>(true);
  const [globalMuted, setGlobalMuted] = useState<boolean>(() => isGlobalAudioMuted());
  const audioActive = localAudioOn && !globalMuted;
  const sfxOnRef = useRef<boolean>(true);
  sfxOnRef.current = audioActive;

  const [card, setCard] = useState<CardState | null>(null);

  const prevPadRef = useRef({ left: false, right: false, up: false, actionA: false, actionB: false, pausePressed: false });

  const gestureRef = useRef<{
    startX: number;
    startY: number;
    startT: number;
    lastStepX: number;
    mode: '' | 'h' | 'v';
    ended: boolean;
    moved: boolean;
    samples: Array<{ t: number; x: number; y: number }>;
  } | null>(null);

  const simRef = useRef({
    grid: createEmptyGrid() as Grid,
    bag: [] as BlockId[],
    current: spawnPiece('INT8') as ActivePiece,
    nextId: 'DMA' as BlockId,
    score: 0,
    lines: 0,
    level: 1,
    levelStartScore: 0,
    gameOver: false,
    frozen: false,
    cardTimer: 0,
    pendingCard: null as CardState | null,
    fallAccum: 0,
    dasDir: 0 as -1 | 0 | 1,
    dasTimer: 0,
    softDrop: false,
    ejects: [] as Eject[],
    bannerText: '',
    bannerTimer: 0,
    levelFlash: 0,
    levelFlashText: '',
    particles: [] as Particle[],
    time: 0,
    shake: 0,
    stackH: 0,
    bestScore: 0,
  });

  const [hud, setHud] = useState({ score: 0, lines: 0, level: 1, best: 0, nextId: 'DMA' as BlockId });

  const syncHud = useCallback(() => {
    const s = simRef.current;
    setHud({ score: s.score, lines: s.lines, level: s.level, best: s.bestScore, nextId: s.nextId });
  }, []);

  const drawFromBag = (s: typeof simRef.current): BlockId => {
    if (s.bag.length === 0) s.bag = shuffledBag();
    return s.bag.pop() ?? 'INT8';
  };

  const resetGame = useCallback(() => {
    const s = simRef.current;
    s.grid = createEmptyGrid();
    s.bag = shuffledBag();
    const first = drawFromBag(s);
    s.nextId = drawFromBag(s);
    s.current = spawnPiece(first);
    s.score = 0;
    s.lines = 0;
    s.level = 1;
    s.levelStartScore = 0;
    s.gameOver = false;
    s.frozen = false;
    s.cardTimer = 0;
    s.pendingCard = null;
    s.fallAccum = 0;
    s.dasDir = 0;
    s.dasTimer = 0;
    s.softDrop = false;
    s.ejects = [];
    s.bannerTimer = 0;
    s.levelFlash = 0;
    s.particles = [];
    s.shake = 0;
    s.stackH = 0;
    s.bestScore = safeGetJson<number>(BEST_SCORE_KEY, 0);
    gestureRef.current = null;
    setCard(null);
    setPaused(false);
    syncHud();
  }, [syncHud]);

  useEffect(() => {
    const synth = new ChiptuneSynth();
    synthRef.current = synth;
    synth.startMusic('hex-calm');
    const unsub = subscribeGlobalAudioMuted((m) => setGlobalMuted(m));
    resetGame();
    return () => {
      unsub();
      synth.dispose();
      synthRef.current = null;
    };
  }, [resetGame]);

  useEffect(() => {
    synthRef.current?.setLocalMuted(paused || !audioActive);
  }, [paused, audioActive]);

  const canAct = () => !pausedRef.current && !simRef.current.gameOver && !simRef.current.frozen;

  const tryMove = useCallback((dx: number, dy: number): boolean => {
    if (!canAct()) return false;
    const s = simRef.current;
    if (!collides(s.grid, s.current.matrix, s.current.x + dx, s.current.y + dy)) {
      s.current.x += dx;
      s.current.y += dy;
      return true;
    }
    return false;
  }, []);

  const tryRotate = useCallback(() => {
    if (!canAct()) return;
    const s = simRef.current;
    if (s.current.id === 'FLOAT32') return;
    const rotated = rotateMatrixCW(s.current.matrix);
    for (const [dx, dy] of [[0, 0], [-1, 0], [1, 0], [-2, 0], [2, 0], [0, -1]]) {
      if (!collides(s.grid, rotated, s.current.x + dx, s.current.y + dy)) {
        s.current.matrix = rotated;
        s.current.x += dx;
        s.current.y += dy;
        if (sfxOnRef.current) synthRef.current?.playBlip(true);
        return;
      }
    }
  }, []);

  const endRun = useCallback((kind: 'over' | 'win') => {
    const s = simRef.current;
    const prevBest = safeGetJson<number>(BEST_SCORE_KEY, 0);
    const newBest = s.score > prevBest;
    if (newBest) safeSetJson(BEST_SCORE_KEY, s.score);
    s.bestScore = Math.max(prevBest, s.score);
    s.frozen = true;
    s.cardTimer = kind === 'over' ? 0.7 : 1.0;
    s.pendingCard =
      kind === 'over'
        ? { kind: 'over', score: s.score, lines: s.lines, level: s.level, best: s.bestScore, newBest }
        : { kind: 'win', score: s.score, best: s.bestScore, newBest };
  }, []);

  const lockCurrentPiece = useCallback(() => {
    const s = simRef.current;
    const { matrix, x, y, id } = s.current;
    const L = layoutRef.current;
    let overflowed = false;
    const holes = holesUnder(s.grid, s.current);
    for (let r = 0; r < matrix.length; r += 1) {
      for (let c = 0; c < matrix[r].length; c += 1) {
        if (!matrix[r][c]) continue;
        if (y + r < 0) overflowed = true;
        else if (y + r < ROWS && x + c >= 0 && x + c < COLS) s.grid[y + r][x + c] = id;
      }
    }
    s.softDrop = false;
    const g = gestureRef.current;
    if (g) g.ended = true; // a finger that kept pushing must not steer the next piece
    if (overflowed) {
      s.gameOver = true;
      if (sfxOnRef.current) synthRef.current?.playFail();
      endRun('over');
      syncHud();
      return;
    }

    // lock feedback: flush placement sparkles and clicks, a placement with gaps sheds chip debris
    const cells: Array<[number, number]> = [];
    for (let r = 0; r < matrix.length; r += 1) for (let c = 0; c < matrix[r].length; c += 1) if (matrix[r][c]) cells.push([x + c, y + r]);
    const lockCol = COLORS[id];
    const px0 = (gx: number) => L.wx + gx * L.cell + L.cell / 2;
    const py0 = (gy: number) => L.wy + gy * L.cell + L.cell / 2;
    const room = Math.max(0, 150 - s.particles.length);
    if (holes === 0) {
      for (let k = 0; k < Math.min(room, 14); k += 1) {
        const [gx, gy] = cells[k % cells.length];
        const a = Math.random() * Math.PI * 2;
        s.particles.push({
          x: px0(gx) + (Math.random() - 0.5) * L.cell,
          y: py0(gy) + (Math.random() - 0.5) * L.cell,
          vx: Math.cos(a) * 40,
          vy: Math.sin(a) * 40 - 30,
          life: 0.55 + Math.random() * 0.3,
          maxLife: 0.85,
          size: L.cell * (0.22 + Math.random() * 0.22),
          color: k % 3 === 0 ? '#FFFFFF' : '#FFE9A0',
          shape: 'star',
          rot: Math.random() * 3,
          vr: 3,
          g: -20,
        });
      }
      s.shake = Math.max(s.shake, 0.35);
      if (sfxOnRef.current) synthRef.current?.playBlip(true);
    } else {
      for (let k = 0; k < Math.min(room, 5 + holes * 3); k += 1) {
        const [gx, gy] = cells[(k * 3) % cells.length];
        s.particles.push({
          x: px0(gx),
          y: py0(gy),
          vx: (Math.random() - 0.5) * 120,
          vy: -30 - Math.random() * 70,
          life: 1.4,
          maxLife: 1.4,
          size: L.cell * (0.3 + Math.random() * 0.2),
          color: k % 2 ? '#10141c' : lockCol,
          shape: 'chip',
          rot: Math.random() * 6,
          vr: (Math.random() - 0.5) * 12,
          g: 620,
        });
      }
      s.shake = Math.max(s.shake, 0.8);
    }

    const full = findFullRows(s.grid);
    if (full.length > 0) {
      for (const r of full) {
        s.ejects.push({ row: r, ids: [...s.grid[r]], t: 0.55, max: 0.55 });
        for (let c = 0; c < COLS; c += 1) {
          const cid = s.grid[r][c];
          const colr = cid ? COLORS[cid] : '#22D3EE';
          for (let k = 0; k < 3; k += 1) {
            s.particles.push({
              x: L.wx + c * L.cell + L.cell / 2,
              y: L.wy + r * L.cell + L.cell / 2,
              vx: (Math.random() - 0.5) * 120,
              vy: -50 - Math.random() * 110,
              life: 0.5 + Math.random() * 0.25,
              maxLife: 0.75,
              size: 1.5 + Math.random() * 2,
              color: k === 0 ? '#FFF1B0' : colr,
            });
          }
        }
      }
      s.grid = removeRows(s.grid, full);
      const gain = lineScore(full.length, s.level);
      s.lines += full.length;
      s.score += gain;
      s.bannerText = full.length === 1 ? `FREE()  +${gain}` : `FREE() x${full.length}  +${gain}`;
      s.bannerTimer = 1.1;
      if (sfxOnRef.current) {
        if (full.length === 4) synthRef.current?.playLevelUp();
        else synthRef.current?.playPoint();
      }
      if (s.lines >= cumulativeLines(s.level)) {
        const gained = s.score - s.levelStartScore;
        const stars = starsFromLevelScore(s.level, gained);
        if (s.level >= MAX_LEVEL) {
          endRun('win');
        } else {
          const map = safeGetJson<Record<string, BestRecord>>(BEST_LEVELS_KEY, {});
          const { record, newBest } = mergeBest(map[String(s.level)], gained, stars);
          safeSetJson(BEST_LEVELS_KEY, { ...map, [String(s.level)]: record });
          s.frozen = true;
          s.cardTimer = 0.9;
          s.pendingCard = { kind: 'level', level: s.level, stars, gained, best: record, newBest };
          if (sfxOnRef.current) synthRef.current?.playLevelUp();
        }
      }
    } else {
      s.score += 10;
      if (sfxOnRef.current && holes > 0) synthRef.current?.playBlip(false);
    }
    s.bestScore = Math.max(s.bestScore, s.score);

    const next = spawnPiece(s.nextId);
    s.nextId = drawFromBag(s);
    s.current = next;
    if (collides(s.grid, next.matrix, next.x, next.y + 1) && collides(s.grid, next.matrix, next.x, next.y)) {
      s.gameOver = true;
      if (sfxOnRef.current) synthRef.current?.playFail();
      endRun('over');
    }
    s.fallAccum = 0;
    syncHud();
  }, [endRun, syncHud]);

  const hardDrop = useCallback(() => {
    if (!canAct()) return;
    const s = simRef.current;
    const ly = landingY(s.grid, s.current);
    s.score += (ly - s.current.y) * 2;
    s.current.y = ly;
    lockCurrentPiece();
  }, [lockCurrentPiece]);

  const nextLevel = useCallback(() => {
    const s = simRef.current;
    const c = card;
    setCard(null);
    if (!c) return;
    if (c.kind !== 'level') {
      resetGame();
      return;
    }
    s.level = Math.min(MAX_LEVEL, c.level + 1);
    s.levelStartScore = s.score;
    s.frozen = false;
    s.fallAccum = 0;
    s.levelFlash = 1.3;
    s.levelFlashText = `LIVELLO ${s.level}`;
    gestureRef.current = null;
    syncHud();
  }, [card, resetGame, syncHud]);

  // keyboard
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const k = e.key;
      if (k === 'ArrowLeft' || k === 'a' || k === 'A') {
        e.preventDefault();
        if (tryMove(-1, 0) && sfxOnRef.current) synthRef.current?.playBlip(false);
      } else if (k === 'ArrowRight' || k === 'd' || k === 'D') {
        e.preventDefault();
        if (tryMove(1, 0) && sfxOnRef.current) synthRef.current?.playBlip(false);
      } else if (k === 'ArrowUp' || k === 'w' || k === 'W') {
        e.preventDefault();
        if (!e.repeat) tryRotate();
      } else if (k === 'ArrowDown' || k === 's' || k === 'S') {
        e.preventDefault();
        simRef.current.softDrop = true;
      } else if (k === ' ') {
        e.preventDefault();
        if (!e.repeat) hardDrop();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') simRef.current.softDrop = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [tryMove, tryRotate, hardDrop]);

  // size from the box (ResizeObserver on the box, never on the canvas)
  useEffect(() => {
    const box = boxRef.current;
    const canvas = canvasRef.current;
    if (!box || !canvas) return;
    const apply = () => {
      const w = box.clientWidth;
      const h = box.clientHeight;
      if (w < 10 || h < 10) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      layoutRef.current = computeLayout(w, h, dpr);
      backdropRef.current = null;
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(box);
    return () => ro.disconnect();
  }, []);

  // game loop + render
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const FONT = '"JetBrains Mono", ui-monospace, monospace';

    const drawCell = (ctx: CanvasRenderingContext2D, id: BlockId, x: number, y: number, size: number, dpr: number) => {
      const px = Math.max(8, Math.round(size * dpr));
      ctx.drawImage(getSprite(id, px), x, y, size, size);
    };

    const tick = (now: number) => {
      const dt = Math.min(0.035, Math.max(0.001, (now - last) / 1000));
      last = now;
      const s = simRef.current;
      const L = layoutRef.current;

      const pad = pollPrimaryGamepad();
      const pp = prevPadRef.current;
      let padDown = false;
      if (pad.connected) {
        if (pad.pausePressed && !pp.pausePressed) setPaused((p) => !p);
        if (!pausedRef.current) {
          if (pad.left && !pp.left) {
            tryMove(-1, 0);
            s.dasDir = -1;
            s.dasTimer = 0.16;
          } else if (pad.right && !pp.right) {
            tryMove(1, 0);
            s.dasDir = 1;
            s.dasTimer = 0.16;
          } else if (!pad.left && !pad.right) s.dasDir = 0;
          if ((pad.up && !pp.up) || (pad.actionA && !pp.actionA)) tryRotate();
          if (pad.actionB && !pp.actionB) hardDrop();
          padDown = pad.down;
          if (s.dasDir !== 0 && (pad.left || pad.right)) {
            s.dasTimer -= dt;
            if (s.dasTimer <= 0) {
              s.dasTimer = 0.055;
              tryMove(s.dasDir, 0);
            }
          }
        }
      }
      prevPadRef.current = { left: pad.left, right: pad.right, up: pad.up, actionA: pad.actionA, actionB: pad.actionB, pausePressed: pad.pausePressed };

      if (!pausedRef.current) {
        s.time += dt;
        if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt);
        if (s.levelFlash > 0) s.levelFlash = Math.max(0, s.levelFlash - dt);
        s.ejects = s.ejects.map((e) => ({ ...e, t: e.t - dt })).filter((e) => e.t > 0);
        if (s.shake > 0) s.shake = Math.max(0, s.shake - dt * 3.2);
        {
          const ps = s.particles;
          let n = 0;
          for (let i = 0; i < ps.length; i += 1) {
            const p = ps[i];
            p.life -= dt;
            if (p.life <= 0) continue;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.vy += (p.g ?? 260) * dt;
            if (p.rot !== undefined) p.rot += (p.vr ?? 0) * dt;
            ps[n] = p;
            n += 1;
          }
          ps.length = n;
        }
        // heap gauge follows the real stack height smoothly
        let top = ROWS;
        for (let r = 0; r < ROWS && top === ROWS; r += 1) if (s.grid[r].some((v) => v !== null)) top = r;
        s.stackH += ((ROWS - top) / ROWS - s.stackH) * Math.min(1, dt * 6);

        if (s.cardTimer > 0) {
          s.cardTimer -= dt;
          if (s.cardTimer <= 0 && s.pendingCard) {
            setCard(s.pendingCard);
            s.pendingCard = null;
          }
        }
        if (!s.gameOver && !s.frozen) {
          const base = fallInterval(s.level);
          const interval = s.softDrop || padDown ? Math.min(0.05, base * 0.18) : base;
          s.fallAccum += dt;
          while (s.fallAccum >= interval && !s.gameOver && !s.frozen) {
            s.fallAccum -= interval;
            if (!tryMove(0, 1)) lockCurrentPiece();
          }
        }
      }

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (ctx && canvas && canvas.width > 0) {
        ctx.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
        if (!backdropRef.current) backdropRef.current = buildBackdrop(L);
        const swayX = Math.sin(s.time * 0.7) * 0.9 + (s.shake > 0 ? Math.sin(s.time * 70) * s.shake * 1.6 : 0);
        const swayY = Math.sin(s.time * 0.5 + 1) * 0.7 + (s.shake > 0 ? Math.cos(s.time * 83) * s.shake * 1.6 : 0);
        ctx.drawImage(backdropRef.current, -4 - swayX * 0.5, -4 - swayY * 0.5, L.w + 8, L.h + 8);
        const { cell, wx, wy, ww, wh, rail } = L;
        ctx.save();
        ctx.translate(swayX, swayY);
        ctx.translate(L.w / 2, L.h / 2);
        ctx.rotate(Math.sin(s.time * 0.4) * 0.0025);
        ctx.translate(-L.w / 2, -L.h / 2);
        // ambient dust motes in the light
        ctx.fillStyle = '#FFF3CF';
        for (let i = 0; i < 12; i += 1) {
          const f = (s.time * (0.012 + (i % 4) * 0.004) + i * 0.173) % 1;
          ctx.globalAlpha = 0.18 * Math.sin(f * Math.PI);
          ctx.fillRect(((i * 97.3) % 100) / 100 * L.w + Math.sin(s.time * 0.6 + i) * 6, L.h * (1 - f), 1.6, 1.6);
        }
        ctx.globalAlpha = 1;
        const lvFlash = s.levelFlash > 0 ? Math.min(1, s.levelFlash / 0.5) : 0;

        // DIMM bay: rails
        for (const side of [0, 1]) {
          const rx = side === 0 ? wx - rail : wx + ww;
          const g = ctx.createLinearGradient(rx, 0, rx + rail, 0);
          g.addColorStop(0, '#2a374d');
          g.addColorStop(0.35, '#b6c4da');
          g.addColorStop(0.6, '#6c7c96');
          g.addColorStop(1, '#2a374d');
          ctx.fillStyle = g;
          ctx.fillRect(rx, wy - 6, rail, wh + 12);
          ctx.fillStyle = 'rgba(0,0,0,0.35)';
          ctx.fillRect(rx + (side === 0 ? 0 : rail - 1), wy - 6, 1, wh + 12);
          // rail screws
          for (const sy of [wy - 3, wy + wh + 3]) {
            ctx.fillStyle = '#E5C66F';
            ctx.beginPath();
            ctx.arc(rx + rail / 2, sy, 1.8, 0, Math.PI * 2);
            ctx.fill();
          }
          // latch ears (top and bottom)
          const lg = ctx.createLinearGradient(0, 0, 0, 10);
          lg.addColorStop(0, lvFlash > 0 ? '#9ff6ff' : '#F6E29C');
          lg.addColorStop(1, '#a8841f');
          ctx.fillStyle = lg;
          const lx = side === 0 ? rx - 5 : rx + rail;
          ctx.beginPath();
          ctx.roundRect(lx, wy - 12, 5, 9, 2);
          ctx.roundRect(lx, wy + wh + 3, 5, 9, 2);
          ctx.fill();
        }

        // well interior
        const wg = ctx.createLinearGradient(0, wy, 0, wy + wh);
        wg.addColorStop(0, '#0a1424');
        wg.addColorStop(1, '#050a14');
        ctx.fillStyle = wg;
        ctx.fillRect(wx, wy, ww, wh);
        ctx.strokeStyle = 'rgba(103,232,249,0.06)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let c = 1; c < COLS; c += 1) {
          ctx.moveTo(wx + c * cell + 0.5, wy);
          ctx.lineTo(wx + c * cell + 0.5, wy + wh);
        }
        for (let r = 1; r < ROWS; r += 1) {
          ctx.moveTo(wx, wy + r * cell + 0.5);
          ctx.lineTo(wx + ww, wy + r * cell + 0.5);
        }
        ctx.stroke();
        // gold pin strip under the well (DIMM slot contacts)
        const pinG = ctx.createLinearGradient(0, wy + wh, 0, wy + wh + 6);
        pinG.addColorStop(0, '#FFF1B0');
        pinG.addColorStop(1, '#8a6a14');
        ctx.fillStyle = pinG;
        for (let i = 0; i < COLS * 2; i += 1) ctx.fillRect(wx + (i + 0.2) * (cell / 2), wy + wh + 1, cell / 2 - 1.2, 5);
        // top slot lip
        ctx.fillStyle = '#1c2a42';
        ctx.fillRect(wx, wy - 4, ww, 4);

        // contact shadows of the placed modules
        ctx.fillStyle = 'rgba(0,0,0,0.38)';
        for (let r = 0; r < ROWS; r += 1) {
          for (let c = 0; c < COLS; c += 1) if (s.grid[r][c]) ctx.fillRect(wx + c * cell + 1.5, wy + r * cell + 2.5, cell, cell);
        }
        // placed modules
        for (let r = 0; r < ROWS; r += 1) {
          for (let c = 0; c < COLS; c += 1) {
            const id = s.grid[r][c];
            if (id) drawCell(ctx, id, wx + c * cell, wy + r * cell, cell, L.dpr);
          }
        }

        if (!s.gameOver || s.frozen) {
          // ghost and active
          const cur = s.current;
          const ly = landingY(s.grid, cur);
          const col = COLORS[cur.id];
          if (ly !== cur.y) {
            for (let r = 0; r < cur.matrix.length; r += 1) {
              for (let c = 0; c < cur.matrix[r].length; c += 1) {
                if (!cur.matrix[r][c] || ly + r < 0) continue;
                const gx = wx + (cur.x + c) * cell + 1.5;
                const gy = wy + (ly + r) * cell + 1.5;
                ctx.fillStyle = col;
                ctx.globalAlpha = 0.14;
                ctx.fillRect(gx, gy, cell - 3, cell - 3);
                ctx.globalAlpha = 0.75;
                ctx.strokeStyle = col;
                ctx.lineWidth = 1.2;
                ctx.strokeRect(gx, gy, cell - 3, cell - 3);
                ctx.globalAlpha = 1;
              }
            }
          }
          for (let r = 0; r < cur.matrix.length; r += 1) {
            for (let c = 0; c < cur.matrix[r].length; c += 1) {
              if (!cur.matrix[r][c] || cur.y + r < 0) continue;
              ctx.save();
              ctx.shadowColor = col;
              ctx.shadowBlur = 8;
              drawCell(ctx, cur.id, wx + (cur.x + c) * cell, wy + (cur.y + r) * cell, cell, L.dpr);
              ctx.restore();
            }
          }
        }

        // FREE(): modules eject upward, latches open, light sweep
        for (const e of s.ejects) {
          const pr = 1 - e.t / e.max;
          const ease = pr * pr;
          const ry = wy + e.row * cell;
          for (let c = 0; c < COLS; c += 1) {
            const id = e.ids[c];
            if (!id) continue;
            ctx.save();
            ctx.globalAlpha = Math.max(0, 1 - pr * 1.1);
            const sc = 1 + pr * 0.25;
            const cx = wx + c * cell + cell / 2;
            const cy = ry + cell / 2 - ease * cell * 1.6;
            ctx.translate(cx, cy);
            ctx.scale(sc, sc);
            drawCell(ctx, id, -cell / 2, -cell / 2, cell, L.dpr);
            ctx.restore();
          }
          const sweepX = wx - cell + pr * (ww + cell * 2);
          const sg = ctx.createLinearGradient(sweepX - cell * 2, 0, sweepX + cell * 0.5, 0);
          sg.addColorStop(0, 'rgba(0,230,255,0)');
          sg.addColorStop(0.8, `rgba(160,245,255,${0.55 * (1 - pr)})`);
          sg.addColorStop(1, `rgba(255,255,255,${0.95 * (1 - pr)})`);
          ctx.save();
          ctx.beginPath();
          ctx.rect(wx, ry, ww, cell);
          ctx.clip();
          ctx.fillStyle = sg;
          ctx.fillRect(wx, ry, ww, cell);
          ctx.restore();
          // latches open at both rails
          const open = Math.sin(Math.min(1, pr * 1.6) * Math.PI);
          for (const side of [0, 1]) {
            const px0 = side === 0 ? wx - rail : wx + ww + rail;
            ctx.save();
            ctx.translate(px0, ry + cell / 2);
            ctx.rotate((side === 0 ? -1 : 1) * open * 0.9);
            ctx.fillStyle = '#F6E29C';
            ctx.shadowColor = '#00E6FF';
            ctx.shadowBlur = 6 * open;
            ctx.beginPath();
            ctx.roundRect(side === 0 ? -9 : 0, -2, 9, 4, 2);
            ctx.fill();
            ctx.restore();
          }
        }

        // sparks
        for (const p of s.particles) {
          ctx.globalAlpha = Math.max(0, Math.min(1, p.life / p.maxLife * (p.shape === 'chip' ? 2 : 1)));
          if (p.shape === 'star') {
            const r = p.size * (0.6 + 0.4 * Math.sin((p.rot ?? 0) * 3));
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rot ?? 0);
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.moveTo(0, -r);
            ctx.lineTo(r * 0.22, -r * 0.22);
            ctx.lineTo(r, 0);
            ctx.lineTo(r * 0.22, r * 0.22);
            ctx.lineTo(0, r);
            ctx.lineTo(-r * 0.22, r * 0.22);
            ctx.lineTo(-r, 0);
            ctx.lineTo(-r * 0.22, -r * 0.22);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          } else if (p.shape === 'chip') {
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rot ?? 0);
            ctx.fillStyle = p.color;
            ctx.fillRect(-p.size / 2, -p.size * 0.3, p.size, p.size * 0.6);
            ctx.fillStyle = '#d9b84a';
            ctx.fillRect(-p.size / 2, p.size * 0.3, p.size, Math.max(1, p.size * 0.12));
            ctx.fillStyle = 'rgba(255,255,255,0.4)';
            ctx.fillRect(-p.size / 2, -p.size * 0.3, p.size, 1);
            ctx.restore();
          } else {
            ctx.fillStyle = p.color;
            ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
          }
        }
        ctx.globalAlpha = 1;

        // glass reflection over the bay
        const gr = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh * 0.5);
        gr.addColorStop(0, 'rgba(255,255,255,0.07)');
        gr.addColorStop(0.5, 'rgba(255,255,255,0)');
        ctx.fillStyle = gr;
        ctx.fillRect(wx, wy, ww, wh * 0.5);

        // level-up: light sweep + title
        if (s.levelFlash > 0) {
          const pr = 1 - s.levelFlash / 1.3;
          const sy = wy + wh - pr * (wh + cell * 3);
          const lg = ctx.createLinearGradient(0, sy - cell * 2, 0, sy + cell);
          lg.addColorStop(0, 'rgba(246,226,156,0)');
          lg.addColorStop(0.7, 'rgba(246,226,156,0.35)');
          lg.addColorStop(1, 'rgba(255,255,255,0.8)');
          ctx.save();
          ctx.beginPath();
          ctx.rect(wx, wy, ww, wh);
          ctx.clip();
          ctx.fillStyle = lg;
          ctx.fillRect(wx, sy - cell * 2, ww, cell * 3);
          ctx.restore();
          ctx.save();
          ctx.globalAlpha = Math.min(1, s.levelFlash * 2.2, (1.3 - s.levelFlash) * 5);
          ctx.textAlign = 'center';
          ctx.font = `800 ${Math.max(14, Math.round(cell * 0.95))}px ${FONT}`;
          ctx.shadowColor = '#D4AF37';
          ctx.shadowBlur = 14;
          ctx.fillStyle = '#F6E29C';
          ctx.fillText(s.levelFlashText, wx + ww / 2, wy + wh * 0.4);
          ctx.restore();
        }

        // banner
        if (s.bannerTimer > 0 && !s.frozen) {
          ctx.save();
          ctx.globalAlpha = Math.min(1, s.bannerTimer * 2);
          ctx.textAlign = 'center';
          ctx.font = `800 12px ${FONT}`;
          const label = s.bannerText;
          const tw = ctx.measureText(label).width + 16;
          ctx.fillStyle = 'rgba(6,12,24,0.82)';
          ctx.beginPath();
          ctx.roundRect(wx + ww / 2 - tw / 2, wy + 8, tw, 22, 6);
          ctx.fill();
          ctx.strokeStyle = 'rgba(0,230,255,0.6)';
          ctx.stroke();
          ctx.fillStyle = '#6EE7B7';
          ctx.fillText(label, wx + ww / 2, wy + 23);
          ctx.restore();
        }

        // side panels: NEXT (right) and level progress (left)
        const sideR = wx + ww + rail + 8;
        const sideW = Math.min(64, L.w - sideR - 4);
        if (sideW >= 40) {
          const nx = sideR;
          const ny = wy;
          const pc = Math.min(16, Math.floor((sideW - 10) / 4));
          ctx.fillStyle = 'rgba(8,16,30,0.85)';
          ctx.strokeStyle = 'rgba(212,175,55,0.45)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(nx, ny, sideW, pc * 3 + 26, 8);
          ctx.fill();
          ctx.stroke();
          ctx.font = `700 10px ${FONT}`;
          ctx.textAlign = 'center';
          ctx.fillStyle = '#9FB4CC';
          ctx.fillText('NEXT', nx + sideW / 2, ny + 14);
          const m = spawnPiece(s.nextId).matrix;
          const used = m.map((row, r) => (row.some((v) => v) ? r : -1)).filter((r) => r >= 0);
          const cols = m[0].map((_, c) => (m.some((row) => row[c]) ? c : -1)).filter((c) => c >= 0);
          const pw = (cols[cols.length - 1] - cols[0] + 1) * pc;
          const ph = (used[used.length - 1] - used[0] + 1) * pc;
          for (let r = used[0]; r <= used[used.length - 1]; r += 1) {
            for (let c = cols[0]; c <= cols[cols.length - 1]; c += 1) {
              if (m[r][c]) {
                drawCell(ctx, s.nextId, nx + (sideW - pw) / 2 + (c - cols[0]) * pc, ny + 20 + (pc * 3 - ph) / 2 + (r - used[0]) * pc, pc, L.dpr);
              }
            }
          }
        }
        const leftW = Math.min(64, wx - rail - 8 - 4);
        if (leftW >= 36) {
          const lx = wx - rail - 8 - leftW;
          const need = linesForLevel(s.level);
          const inLevel = linesInLevel(s.level, s.lines);
          ctx.fillStyle = 'rgba(8,16,30,0.85)';
          ctx.strokeStyle = 'rgba(212,175,55,0.45)';
          ctx.beginPath();
          ctx.roundRect(lx, wy, leftW, 62, 8);
          ctx.fill();
          ctx.stroke();
          ctx.font = `700 10px ${FONT}`;
          ctx.textAlign = 'center';
          ctx.fillStyle = '#9FB4CC';
          ctx.fillText(`LV ${s.level}/${MAX_LEVEL}`, lx + leftW / 2, wy + 15);
          const bw = (leftW - 16) / need;
          for (let i = 0; i < need; i += 1) {
            ctx.fillStyle = i < inLevel ? '#6EE7B7' : 'rgba(148,163,184,0.25)';
            if (i < inLevel) {
              ctx.shadowColor = '#6EE7B7';
              ctx.shadowBlur = 5;
            }
            ctx.fillRect(lx + 8 + i * bw, wy + 24, Math.max(1, bw - 1.2), 8);
            ctx.shadowBlur = 0;
          }
          ctx.font = `700 10px ${FONT}`;
          ctx.fillStyle = '#E2E8F0';
          ctx.fillText(`${inLevel}/${need}`, lx + leftW / 2, wy + 50);
          // MEM gauge: height of the stack, green to amber to red
          const gy0 = wy + 70;
          const gh = wh - 70;
          if (gh > 40) {
            const tw = Math.min(14, leftW - 14);
            const tx = lx + (leftW - tw) / 2;
            ctx.fillStyle = 'rgba(8,16,30,0.85)';
            ctx.beginPath();
            ctx.roundRect(lx, gy0, leftW, gh, 8);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = 'rgba(148,163,184,0.18)';
            ctx.beginPath();
            ctx.roundRect(tx, gy0 + 16, tw, gh - 24, tw / 2);
            ctx.fill();
            const fh = (gh - 24) * Math.min(1, s.stackH);
            const hot = s.stackH > 0.75 ? '#FB7185' : s.stackH > 0.5 ? '#F59E0B' : '#6EE7B7';
            ctx.save();
            ctx.beginPath();
            ctx.roundRect(tx, gy0 + 16, tw, gh - 24, tw / 2);
            ctx.clip();
            const fg = ctx.createLinearGradient(tx, 0, tx + tw, 0);
            fg.addColorStop(0, hot);
            fg.addColorStop(0.5, '#ffffff');
            fg.addColorStop(1, hot);
            ctx.globalAlpha = 0.9;
            ctx.fillStyle = hot;
            ctx.fillRect(tx, gy0 + 16 + (gh - 24) - fh, tw, fh);
            ctx.globalAlpha = 0.35;
            ctx.fillStyle = fg;
            ctx.fillRect(tx, gy0 + 16 + (gh - 24) - fh, tw, fh);
            ctx.restore();
            ctx.globalAlpha = 1;
            ctx.font = `700 9px ${FONT}`;
            ctx.fillStyle = '#9FB4CC';
            ctx.fillText('MEM', lx + leftW / 2, gy0 + 11);
          }
        }

        if (pausedRef.current) {
          ctx.fillStyle = 'rgba(4,8,16,0.72)';
          ctx.fillRect(wx, wy, ww, wh);
          ctx.textAlign = 'center';
          ctx.font = `800 18px ${FONT}`;
          ctx.fillStyle = '#F6E29C';
          ctx.fillText('PAUSA', wx + ww / 2, wy + wh / 2);
        }
        ctx.textAlign = 'left';
        ctx.restore();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [hardDrop, lockCurrentPiece, tryMove, tryRotate]);

  // gestures (on the board only)
  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const t = performance.now();
    gestureRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startT: t,
      lastStepX: e.clientX,
      mode: '',
      ended: false,
      moved: false,
      samples: [{ t, x: e.clientX, y: e.clientY }],
    };
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const g = gestureRef.current;
    if (!g || g.ended || !canAct()) return;
    const t = performance.now();
    g.samples.push({ t, x: e.clientX, y: e.clientY });
    if (g.samples.length > 12) g.samples.shift();
    const cellPx = Math.max(14, layoutRef.current.cell * 0.9);
    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    if (isDownFlick(g.samples)) {
      g.ended = true;
      g.moved = true;
      simRef.current.softDrop = false;
      hardDrop();
      return;
    }
    if (!g.mode) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) g.mode = 'h';
      else if (dy > 14 && dy > Math.abs(dx)) g.mode = 'v';
    }
    if (g.mode === 'h') {
      g.moved = true;
      let guard = 0;
      while (Math.abs(e.clientX - g.lastStepX) >= cellPx && guard < 6) {
        const dir = e.clientX > g.lastStepX ? 1 : -1;
        if (tryMove(dir, 0) && sfxOnRef.current) synthRef.current?.playBlip(false);
        g.lastStepX += dir * cellPx;
        guard += 1;
      }
    } else if (g.mode === 'v') {
      g.moved = true;
      simRef.current.softDrop = true;
    }
  };
  const onUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const g = gestureRef.current;
    gestureRef.current = null;
    simRef.current.softDrop = false;
    if (!g || g.ended || !canAct()) return;
    if (!g.moved && Math.hypot(e.clientX - g.startX, e.clientY - g.startY) < 12 && performance.now() - g.startT < 400) {
      tryRotate();
    }
  };

  const labelStyle = { fontSize: 10, lineHeight: 1, color: '#9FB4CC', letterSpacing: '0.04em' } as const;
  const valStyle = { fontSize: 13, lineHeight: 1.1, fontWeight: 800 } as const;
  const hudTop = (
    <div
      className="mono"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        height: 40,
        padding: '0 10px',
        borderRadius: 12,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        background: 'rgba(11, 18, 32, 0.85)',
        border: '1px solid rgba(0, 230, 255, 0.34)',
      }}
      aria-label={`Livello ${hud.level}, punti ${hud.score}, righe ${hud.lines}`}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        <span style={labelStyle}>Lv</span>
        <span style={{ ...valStyle, color: '#A5F3FC' }}>{hud.level}</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        <span style={labelStyle}>Pt</span>
        <span style={{ ...valStyle, color: '#F6E29C' }}>{hud.score}</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        <span style={labelStyle}>Righe</span>
        <span style={{ ...valStyle, color: '#6EE7B7' }}>{hud.lines}</span>
      </div>
    </div>
  );

  const stars = card?.kind === 'level' ? card.stars : card?.kind === 'win' ? 3 : 0;
  const cardTitle =
    card?.kind === 'win' ? 'MEMORIA LIBERATA' : card?.kind === 'over' ? 'OUT OF MEMORY' : card ? `LIVELLO ${card.level} COMPLETO` : '';

  return (
    <ArcadeStage
      title="Memory Stack · CPU Die Allocator"
      subtitle="Incastra i moduli RAM nel bay e libera le righe con FREE()."
      tutorialHint="Tocca per ruotare · trascina per spostare · scorri giù per scendere, scatto veloce per far cadere."
      paused={paused}
      onTogglePause={() => setPaused((p) => !p)}
      onStart={() => setPaused(false)}
      onRestart={resetGame}
      hudTop={hudTop}
    >
      <div
        ref={boxRef}
        style={{
          position: 'relative',
          width: '100%',
          flex: '1 1 0',
          minHeight: 0,
          overflow: 'hidden',
          background: '#050914',
          borderRadius: 10,
        }}
      >
        <canvas
          ref={canvasRef}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block', touchAction: 'none' }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={() => {
            gestureRef.current = null;
            simRef.current.softDrop = false;
          }}
        />
        <button
          type="button"
          className={`btn ${audioActive ? 'btn-primary' : 'btn-ghost'}`}
          onClick={() => setLocalAudioOn((p) => !p)}
          aria-pressed={audioActive}
          aria-label="Attiva o disattiva audio"
          style={{ position: 'absolute', left: 6, bottom: 6, width: 36, height: 36, minHeight: 36, padding: 0, justifyContent: 'center', borderRadius: 18 }}
        >
          {audioActive ? <Volume2 size={16} /> : <VolumeX size={16} />}
        </button>
        {card && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 10,
              background: 'rgba(3, 7, 14, 0.66)',
              backdropFilter: 'blur(3px)',
            }}
          >
            <div className="card-frame-legendary" data-testid="level-card" style={{ width: 'min(100%, 280px)', maxHeight: '100%' }}>
              <div className="card-frame-inner" style={{ alignItems: 'center', textAlign: 'center', gap: 6, padding: '10px 12px 12px' }}>
                <span className="mono" style={{ fontSize: '0.66rem', letterSpacing: '0.14em', color: card.kind === 'over' ? '#FB7185' : '#F6E29C' }}>
                  {card.kind === 'level' ? `LIVELLO ${card.level}/${MAX_LEVEL}` : card.kind === 'win' ? 'CAMPAGNA COMPLETATA' : 'GAME OVER'}
                </span>
                <h3 className="collector-title" style={{ fontSize: '1rem', display: 'flex', alignItems: 'center', gap: 6 }}>
                  {card.kind === 'win' ? <Trophy size={18} /> : <Sparkles size={16} />}
                  {cardTitle}
                </h3>
                <hr className="collector-divider" />
                {card.kind !== 'over' && (
                  <div style={{ display: 'flex', gap: 6 }} aria-label={`${stars} stelle su 3`}>
                    {[1, 2, 3].map((n) => (
                      <Star
                        key={n}
                        size={30}
                        strokeWidth={1.6}
                        color={n <= stars ? '#F6E29C' : '#475569'}
                        fill={n <= stars ? '#D4AF37' : 'transparent'}
                        style={{ filter: n <= stars ? 'drop-shadow(0 0 6px rgba(212,175,55,0.7))' : 'none' }}
                      />
                    ))}
                  </div>
                )}
                <div className="mono" style={{ fontSize: '0.8rem', color: '#E2E8F0', lineHeight: 1.45 }}>
                  {card.kind === 'level' && (
                    <>
                      <div>+{card.gained} pt · ★★★ ≥{STAR_NORM[1] * card.level}</div>
                      <div style={{ color: card.newBest ? '#6EE7B7' : '#94A3B8' }}>
                        {card.newBest ? 'NUOVO RECORD ' : 'RECORD '}
                        {card.best.score}
                      </div>
                    </>
                  )}
                  {card.kind === 'over' && (
                    <>
                      <div>
                        {card.score} pt · {card.lines} righe · Lv {card.level}
                      </div>
                      <div style={{ color: card.newBest ? '#6EE7B7' : '#94A3B8' }}>
                        {card.newBest ? 'NUOVO RECORD ' : 'RECORD '}
                        {card.best}
                      </div>
                    </>
                  )}
                  {card.kind === 'win' && (
                    <>
                      <div>{card.score} pt</div>
                      <div style={{ color: card.newBest ? '#6EE7B7' : '#94A3B8' }}>
                        {card.newBest ? 'NUOVO RECORD ' : 'RECORD '}
                        {card.best}
                      </div>
                    </>
                  )}
                </div>
                <p className="collector-tagline" style={{ fontSize: '0.72rem' }}>
                  {card.kind === 'over'
                    ? 'Heap esaurito. Nessun garbage collector ti salverà.'
                    : card.kind === 'win'
                      ? 'Tutta la RAM è libera. Il kernel ti ringrazia.'
                      : stars === 3
                        ? 'Allocazione perfetta, zero frammentazione.'
                        : stars === 2
                          ? 'Buono. Un po’ di frammentazione, niente di grave.'
                          : 'Liberato. Con qualche leak di troppo.'}
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={nextLevel}
                  style={{ width: '100%', minHeight: 44, padding: '6px 10px', fontWeight: 700, justifyContent: 'center', marginTop: 2 }}
                >
                  {card.kind === 'level' ? (
                    <>
                      <span>Avanti</span>
                      <ChevronRight size={16} />
                    </>
                  ) : (
                    <>
                      <RotateCcw size={15} />
                      <span>{card.kind === 'win' ? 'Da capo' : 'Riprova'}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </ArcadeStage>
  );
}
