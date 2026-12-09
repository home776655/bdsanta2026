import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, Music, RotateCw, Volume2, VolumeX } from 'lucide-react';
import { ArcadeStage } from '../../components/ArcadeStage';
import type { DPadDirection, JoypadState } from '../../components/VirtualJoypad';
import { pollPrimaryGamepad } from '../../hooks/useGamepad';
import { ChiptuneSynth } from '../../utils/chiptune';

type BlockId = 'INT8' | 'FLOAT32' | 'DMA' | 'STRUCT' | 'FIFO' | 'HEAP' | 'STACK';

interface BlockDef {
  id: BlockId;
  shortTag: string;
  color: string;
  glow: string;
  matrix: number[][];
}

const BLOCK_DEFS: Record<BlockId, BlockDef> = {
  INT8: {
    id: 'INT8',
    shortTag: 'I8',
    color: '#00E6FF',
    glow: 'rgba(0, 230, 255, 0.85)',
    matrix: [
      [0, 0, 0, 0],
      [1, 1, 1, 1],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ],
  },
  FLOAT32: {
    id: 'FLOAT32',
    shortTag: 'F32',
    color: '#F5DC93',
    glow: 'rgba(245, 220, 147, 0.85)',
    matrix: [
      [1, 1],
      [1, 1],
    ],
  },
  DMA: {
    id: 'DMA',
    shortTag: 'DMA',
    color: '#B47AFF',
    glow: 'rgba(180, 122, 255, 0.85)',
    matrix: [
      [0, 1, 0],
      [1, 1, 1],
      [0, 0, 0],
    ],
  },
  STRUCT: {
    id: 'STRUCT',
    shortTag: 'STR',
    color: '#10B981',
    glow: 'rgba(16, 185, 129, 0.85)',
    matrix: [
      [0, 1, 1],
      [1, 1, 0],
      [0, 0, 0],
    ],
  },
  FIFO: {
    id: 'FIFO',
    shortTag: 'FIF',
    color: '#38BDF8',
    glow: 'rgba(56, 189, 248, 0.85)',
    matrix: [
      [1, 0, 0],
      [1, 1, 1],
      [0, 0, 0],
    ],
  },
  HEAP: {
    id: 'HEAP',
    shortTag: 'HEP',
    color: '#F59E0B',
    glow: 'rgba(245, 158, 11, 0.85)',
    matrix: [
      [1, 1, 0],
      [0, 1, 1],
      [0, 0, 0],
    ],
  },
  STACK: {
    id: 'STACK',
    shortTag: 'STK',
    color: '#FDE68A',
    glow: 'rgba(253, 230, 138, 0.82)',
    matrix: [
      [0, 0, 1],
      [1, 1, 1],
      [0, 0, 0],
    ],
  },
};

const ALL_BLOCK_IDS: readonly BlockId[] = [
  'INT8',
  'FLOAT32',
  'DMA',
  'STRUCT',
  'FIFO',
  'HEAP',
  'STACK',
];

const COLS = 10;
const ROWS = 16;
const CELL = 20;
const GRID_X = 48;
const GRID_Y = 8;
const GRID_W = COLS * CELL; // 200
const GRID_H = ROWS * CELL; // 320
const SIDE_X = GRID_X + GRID_W + 10;
const CANVAS_W = 372;
const CANVAS_H = 336;
const DPR = 3;

interface ActivePiece {
  id: BlockId;
  matrix: number[][];
  x: number;
  y: number;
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

interface WipeWave {
  row: number;
  timer: number;
  maxTimer: number;
}

function createEmptyGrid(): Array<Array<BlockId | null>> {
  return Array.from({ length: ROWS }, () => Array<BlockId | null>(COLS).fill(null));
}

function rotateMatrixCW(mat: number[][]): number[][] {
  const n = mat.length;
  const res: number[][] = Array.from({ length: n }, () => Array<number>(n).fill(0));
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      res[c][n - 1 - r] = mat[r][c];
    }
  }
  return res;
}

function shuffledBag(): BlockId[] {
  const bag = [...ALL_BLOCK_IDS];
  for (let i = bag.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = bag[i];
    bag[i] = bag[j];
    bag[j] = tmp;
  }
  return bag;
}

function collides(
  grid: Array<Array<BlockId | null>>,
  matrix: number[][],
  px: number,
  py: number,
): boolean {
  for (let r = 0; r < matrix.length; r += 1) {
    for (let c = 0; c < matrix[r].length; c += 1) {
      if (!matrix[r][c]) continue;
      const gx = px + c;
      const gy = py + r;
      if (gx < 0 || gx >= COLS || gy >= ROWS) return true;
      if (gy >= 0 && grid[gy][gx] !== null) return true;
    }
  }
  return false;
}

function spawnPiece(id: BlockId): ActivePiece {
  const def = BLOCK_DEFS[id];
  const matrix = def.matrix.map((row) => [...row]);
  const x = Math.floor((COLS - matrix[0].length) / 2);
  return { id, matrix, x, y: -1 };
}

export function MemoryStackGame() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const synthRef = useRef<ChiptuneSynth | null>(null);

  const [paused, setPaused] = useState<boolean>(false);
  const pausedRef = useRef<boolean>(false);
  pausedRef.current = paused;

  const [musicOn, setMusicOn] = useState<boolean>(true);
  const [sfxOn, setSfxOn] = useState<boolean>(true);
  const sfxOnRef = useRef<boolean>(true);
  sfxOnRef.current = sfxOn;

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
    left: false,
    right: false,
    up: false,
    down: false,
    actionA: false,
    actionB: false,
    pausePressed: false,
  });

  const gestureRef = useRef<{
    startX: number;
    startY: number;
    lastStepX: number;
    moved: boolean;
    dropped: boolean;
    overAtStart: boolean;
  } | null>(null);
  const overAtRef = useRef<number>(0);

  const simRef = useRef({
    grid: createEmptyGrid(),
    bag: [] as BlockId[],
    current: spawnPiece('INT8'),
    nextId: 'DMA' as BlockId,
    score: 0,
    bestScore: 0,
    lines: 0,
    level: 1,
    gameOver: false,
    fallAccum: 0,
    dasDir: 0 as -1 | 0 | 1,
    dasTimer: 0,
    arrTimer: 0,
    softDropHeld: false,
    wipeWaves: [] as WipeWave[],
    bannerText: '',
    bannerTimer: 0,
    particles: [] as Particle[],
    pulseTime: 0,
  });

  const [hud, setHud] = useState({
    score: 0,
    bestScore: 0,
    lines: 0,
    level: 1,
    nextId: 'DMA' as BlockId,
    currentId: 'INT8' as BlockId,
    gameOver: false,
  });

  const syncHud = useCallback(() => {
    const s = simRef.current;
    setHud({
      score: s.score,
      bestScore: s.bestScore,
      lines: s.lines,
      level: s.level,
      nextId: s.nextId,
      currentId: s.current.id,
      gameOver: s.gameOver,
    });
  }, []);

  const drawNextFromBag = (s: typeof simRef.current): BlockId => {
    if (s.bag.length === 0) {
      s.bag = shuffledBag();
    }
    return s.bag.pop() ?? 'INT8';
  };

  const resetGame = useCallback(() => {
    const s = simRef.current;
    s.grid = createEmptyGrid();
    s.bag = shuffledBag();
    const firstId = drawNextFromBag(s);
    const nextId = drawNextFromBag(s);
    s.current = spawnPiece(firstId);
    s.nextId = nextId;
    s.score = 0;
    s.lines = 0;
    s.level = 1;
    s.gameOver = false;
    overAtRef.current = 0;
    s.fallAccum = 0;
    s.dasDir = 0;
    s.dasTimer = 0;
    s.arrTimer = 0;
    s.softDropHeld = false;
    s.wipeWaves = [];
    s.bannerText = '';
    s.bannerTimer = 0;
    s.particles = [];
    setPaused(false);
    syncHud();
  }, [syncHud]);

  useEffect(() => {
    const synth = new ChiptuneSynth();
    synthRef.current = synth;
    synth.startMusic('hex-calm');
    resetGame();
    return () => {
      synth.dispose();
      synthRef.current = null;
    };
  }, [resetGame]);

  useEffect(() => {
    synthRef.current?.setLocalMuted(paused || !musicOn);
  }, [paused, musicOn]);

  const toggleMusic = useCallback(() => {
    setMusicOn((prev) => !prev);
  }, []);

  const handleTogglePause = useCallback(() => {
    setPaused((prev) => !prev);
  }, []);

  const tryMove = useCallback((dx: number, dy: number): boolean => {
    if (pausedRef.current) return false;
    const s = simRef.current;
    if (s.gameOver) return false;
    if (!collides(s.grid, s.current.matrix, s.current.x + dx, s.current.y + dy)) {
      s.current.x += dx;
      s.current.y += dy;
      return true;
    }
    return false;
  }, []);

  const tryRotate = useCallback(() => {
    if (pausedRef.current) return;
    const s = simRef.current;
    if (s.gameOver) return;
    if (s.current.id === 'FLOAT32') return;
    const rotated = rotateMatrixCW(s.current.matrix);
    const kicks = [
      { dx: 0, dy: 0 },
      { dx: -1, dy: 0 },
      { dx: 1, dy: 0 },
      { dx: -2, dy: 0 },
      { dx: 2, dy: 0 },
      { dx: 0, dy: -1 },
    ];
    for (const k of kicks) {
      if (!collides(s.grid, rotated, s.current.x + k.dx, s.current.y + k.dy)) {
        s.current.matrix = rotated;
        s.current.x += k.dx;
        s.current.y += k.dy;
        if (sfxOnRef.current) synthRef.current?.playBlip(true);
        return;
      }
    }
  }, []);

  const lockCurrentPiece = useCallback(() => {
    const s = simRef.current;
    const { matrix, x, y, id } = s.current;
    let overflowed = false;

    for (let r = 0; r < matrix.length; r += 1) {
      for (let c = 0; c < matrix[r].length; c += 1) {
        if (!matrix[r][c]) continue;
        const gx = x + c;
        const gy = y + r;
        if (gy < 0) {
          overflowed = true;
        } else if (gy < ROWS && gx >= 0 && gx < COLS) {
          s.grid[gy][gx] = id;
        }
      }
    }

    if (overflowed) {
      s.gameOver = true;
      s.bestScore = Math.max(s.bestScore, s.score);
      if (sfxOnRef.current) synthRef.current?.playFail();
      syncHud();
      return;
    }

    const fullRows: number[] = [];
    for (let r = 0; r < ROWS; r += 1) {
      if (s.grid[r].every((cell) => cell !== null)) {
        fullRows.push(r);
      }
    }

    if (fullRows.length > 0) {
      const clearSet = new Set(fullRows);
      for (const r of fullRows) {
        s.wipeWaves.push({ row: r, timer: 0.45, maxTimer: 0.45 });
        for (let c = 0; c < COLS; c += 1) {
          const cellId = s.grid[r][c];
          const color = cellId ? BLOCK_DEFS[cellId].color : '#22D3EE';
          const px = GRID_X + c * CELL + CELL / 2;
          const py = GRID_Y + r * CELL + CELL / 2;
          for (let p = 0; p < 4; p += 1) {
            s.particles.push({
              x: px,
              y: py,
              vx: (Math.random() - 0.5) * 165,
              vy: -40 - Math.random() * 110,
              life: 0.52 + Math.random() * 0.2,
              maxLife: 0.72,
              size: 2 + Math.random() * 2.2,
              color: p === 0 ? '#F6E29C' : color,
            });
          }
        }
      }

      const remaining = s.grid.filter((_, idx) => !clearSet.has(idx));
      while (remaining.length < ROWS) {
        remaining.unshift(Array<BlockId | null>(COLS).fill(null));
      }
      s.grid = remaining;

      const lineScores = [0, 100, 300, 500, 800];
      const cleared = fullRows.length;
      const prevLevel = s.level;
      s.lines += cleared;
      s.score += (lineScores[cleared] ?? 800) * s.level;
      s.level = Math.min(8, 1 + Math.floor(s.lines / 6));
      s.bestScore = Math.max(s.bestScore, s.score);

      s.bannerText =
        cleared === 4
          ? 'FREE(4) · DATA WIPE QUAD!'
          : cleared >= 2
            ? `FREE(x${cleared}) · DEFRAG WIPE`
            : 'FREE() · 16B DEALLOCATED';
      s.bannerTimer = 1.3;

      if (sfxOnRef.current) {
        if (s.level > prevLevel || cleared === 4) {
          synthRef.current?.playLevelUp();
        } else {
          synthRef.current?.playPoint();
        }
      }
    } else {
      s.score += 10;
      s.bestScore = Math.max(s.bestScore, s.score);
      if (sfxOnRef.current) synthRef.current?.playBlip(false);
    }

    const nextSpawn = spawnPiece(s.nextId);
    s.nextId = drawNextFromBag(s);
    if (
      collides(s.grid, nextSpawn.matrix, nextSpawn.x, nextSpawn.y + 1) &&
      collides(s.grid, nextSpawn.matrix, nextSpawn.x, nextSpawn.y)
    ) {
      s.current = nextSpawn;
      s.gameOver = true;
      if (sfxOnRef.current) synthRef.current?.playFail();
    } else {
      s.current = nextSpawn;
    }
    s.fallAccum = 0;
    syncHud();
  }, [syncHud]);

  const hardDrop = useCallback(() => {
    if (pausedRef.current) return;
    const s = simRef.current;
    if (s.gameOver) return;
    let droppedRows = 0;
    while (!collides(s.grid, s.current.matrix, s.current.x, s.current.y + 1)) {
      s.current.y += 1;
      droppedRows += 1;
    }
    s.score += droppedRows * 2;
    s.bestScore = Math.max(s.bestScore, s.score);
    lockCurrentPiece();
  }, [lockCurrentPiece]);

  const handleDirectionTap = useCallback(
    (dir: DPadDirection) => {
      if (pausedRef.current) return;
      const s = simRef.current;
      if (s.gameOver) return;
      if (dir === 'left') {
        if (tryMove(-1, 0) && sfxOnRef.current) synthRef.current?.playBlip(false);
        s.dasDir = -1;
        s.dasTimer = 0.155;
        s.arrTimer = 0;
      } else if (dir === 'right') {
        if (tryMove(1, 0) && sfxOnRef.current) synthRef.current?.playBlip(false);
        s.dasDir = 1;
        s.dasTimer = 0.155;
        s.arrTimer = 0;
      }
    },
    [tryMove],
  );

  const handleJoypadChange = useCallback((state: JoypadState) => {
    joypadRef.current = state;
    const s = simRef.current;
    if (!state.left && !state.right) {
      s.dasDir = 0;
    } else if (state.left && !state.right && s.dasDir !== -1) {
      s.dasDir = -1;
      s.dasTimer = 0.155;
      s.arrTimer = 0;
    } else if (state.right && !state.left && s.dasDir !== 1) {
      s.dasDir = 1;
      s.dasTimer = 0.155;
      s.arrTimer = 0;
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (pausedRef.current) return;
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        tryRotate();
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        simRef.current.softDropHeld = true;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        simRef.current.softDropHeld = false;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [tryRotate]);

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const drawRamModuleCell = (
      ctx: CanvasRenderingContext2D,
      px: number,
      py: number,
      def: BlockDef,
      size = CELL,
    ) => {
      const pad = 1.0;
      const x = px + pad;
      const y = py + pad;
      const s = size - pad * 2;
      const bevel = Math.max(2.2, s * 0.16);
      ctx.save();

      // Subtle ENIG champagne-gold micro-contact pins at top & bottom
      ctx.fillStyle = '#E5C66F';
      const pinStep = s / 4;
      for (let i = 0; i < 3; i += 1) {
        const pinX = x + pinStep * (i + 0.65);
        ctx.fillRect(pinX, y - 1.0, 2.0, 1.4);
        ctx.fillRect(pinX, y + s - 0.4, 2.0, 1.4);
      }

      // Luminous translucent beveled glass/metal energy cube body
      ctx.shadowColor = def.glow;
      ctx.shadowBlur = 9;
      const glassGrad = ctx.createLinearGradient(x, y, x + s, y + s);
      glassGrad.addColorStop(0, 'rgba(30, 41, 59, 0.88)');
      glassGrad.addColorStop(0.45, 'rgba(15, 23, 42, 0.82)');
      glassGrad.addColorStop(1, 'rgba(6, 11, 22, 0.94)');
      ctx.fillStyle = glassGrad;
      ctx.beginPath();
      ctx.roundRect(x, y, s, s, 2.8);
      ctx.fill();
      ctx.shadowBlur = 0;

      // Translucent tinted glass fill
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x + 0.5, y + 0.5, s - 1, s - 1, 2.4);
      ctx.clip();

      ctx.fillStyle = def.color;
      ctx.globalAlpha = 0.26;
      ctx.fillRect(x, y, s, s);

      // Internal glowing energy core
      const coreGrad = ctx.createRadialGradient(
        x + s * 0.46,
        y + s * 0.44,
        0.5,
        x + s * 0.5,
        y + s * 0.5,
        s * 0.58,
      );
      coreGrad.addColorStop(0, 'rgba(255, 255, 255, 0.85)');
      coreGrad.addColorStop(0.38, def.color);
      coreGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.globalAlpha = 0.62;
      ctx.fillStyle = coreGrad;
      ctx.fillRect(x, y, s, s);

      // 3D Chamfered Glass Bevel Facets (Top & Left bright, Bottom & Right deep)
      ctx.globalAlpha = 0.42;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + s, y);
      ctx.lineTo(x + s - bevel, y + bevel);
      ctx.lineTo(x + bevel, y + bevel);
      ctx.closePath();
      ctx.fill();

      ctx.globalAlpha = 0.22;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + bevel, y + bevel);
      ctx.lineTo(x + bevel, y + s - bevel);
      ctx.lineTo(x, y + s);
      ctx.closePath();
      ctx.fill();

      ctx.globalAlpha = 0.42;
      ctx.fillStyle = '#020617';
      ctx.beginPath();
      ctx.moveTo(x, y + s);
      ctx.lineTo(x + bevel, y + s - bevel);
      ctx.lineTo(x + s - bevel, y + s - bevel);
      ctx.lineTo(x + s, y + s);
      ctx.closePath();
      ctx.fill();

      ctx.globalAlpha = 0.3;
      ctx.beginPath();
      ctx.moveTo(x + s, y);
      ctx.lineTo(x + s, y + s);
      ctx.lineTo(x + s - bevel, y + s - bevel);
      ctx.lineTo(x + s - bevel, y + bevel);
      ctx.closePath();
      ctx.fill();

      // Diagonal specular glass glint across top-left
      ctx.globalAlpha = 0.34;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.moveTo(x + 1.5, y + 1);
      ctx.lineTo(x + s * 0.58, y + 1);
      ctx.lineTo(x + 1.5, y + s * 0.56);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Luminous inner energy cube frame
      ctx.strokeStyle = def.color;
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 0.9;
      ctx.strokeRect(x + bevel, y + bevel, s - bevel * 2, s - bevel * 2);
      ctx.globalAlpha = 1;

      // Etched micro chip label with subtle dark backing for contrast
      if (size >= 18) {
        ctx.font = '800 5.6px JetBrains Mono, monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
        ctx.fillText(def.shortTag, x + s / 2 + 0.5, y + s / 2 + 2.5);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(def.shortTag, x + s / 2, y + s / 2 + 2);
      }

      // Crisp metallic specular outer edge
      const edgeGrad = ctx.createLinearGradient(x, y, x + s, y + s);
      edgeGrad.addColorStop(0, 'rgba(255, 255, 255, 0.78)');
      edgeGrad.addColorStop(0.5, def.color);
      edgeGrad.addColorStop(1, 'rgba(245, 220, 147, 0.45)');
      ctx.strokeStyle = edgeGrad;
      ctx.lineWidth = 0.95;
      ctx.beginPath();
      ctx.roundRect(x, y, s, s, 2.8);
      ctx.stroke();
      ctx.restore();
    };

    const tick = (now: number) => {
      const dt = Math.min(0.035, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      const s = simRef.current;

      // Poll hardware Gamepad
      const pad = pollPrimaryGamepad();
      const prevPad = prevPadRef.current;
      let padLeftHeld = false;
      let padRightHeld = false;
      let padDownHeld = false;
      if (pad.connected) {
        if (pad.pausePressed && !prevPad.pausePressed) {
          setPaused((p) => !p);
        }
        if (!pausedRef.current) {
          if (pad.left && !prevPad.left) handleDirectionTap('left');
          if (pad.right && !prevPad.right) handleDirectionTap('right');
          if ((pad.up && !prevPad.up) || (pad.actionA && !prevPad.actionA)) {
            tryRotate();
          }
          if (pad.actionB && !prevPad.actionB) {
            hardDrop();
          }
          padLeftHeld = pad.left;
          padRightHeld = pad.right;
          padDownHeld = pad.down;

          if (padLeftHeld && !padRightHeld && s.dasDir !== -1) {
            s.dasDir = -1;
            s.dasTimer = 0.155;
            s.arrTimer = 0;
          } else if (padRightHeld && !padLeftHeld && s.dasDir !== 1) {
            s.dasDir = 1;
            s.dasTimer = 0.155;
            s.arrTimer = 0;
          } else if (
            !padLeftHeld &&
            !padRightHeld &&
            !joypadRef.current.left &&
            !joypadRef.current.right
          ) {
            s.dasDir = 0;
          }
        }
      }
      prevPadRef.current = {
        left: pad.left,
        right: pad.right,
        up: pad.up,
        down: pad.down,
        actionA: pad.actionA,
        actionB: pad.actionB,
        pausePressed: pad.pausePressed,
      };

      if (!pausedRef.current) {
        s.pulseTime += dt;

        if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt);

        if (s.wipeWaves.length > 0) {
          s.wipeWaves = s.wipeWaves
            .map((ww) => ({ ...ww, timer: ww.timer - dt }))
            .filter((ww) => ww.timer > 0);
        }

        if (s.particles.length > 0) {
          s.particles = s.particles
            .map((p) => ({
              ...p,
              x: p.x + p.vx * dt,
              y: p.y + p.vy * dt,
              vy: p.vy + 240 * dt,
              life: p.life - dt,
            }))
            .filter((p) => p.life > 0);
        }

        if (!s.gameOver) {
          const leftHeld = joypadRef.current.left || padLeftHeld;
          const rightHeld = joypadRef.current.right || padRightHeld;

          if (s.dasDir !== 0 && (leftHeld || rightHeld)) {
            if (s.dasTimer > 0) {
              s.dasTimer -= dt;
            } else {
              s.arrTimer -= dt;
              if (s.arrTimer <= 0) {
                s.arrTimer = 0.055;
                tryMove(s.dasDir, 0);
              }
            }
          }

          const baseInterval = Math.max(0.22, 0.72 - (s.level - 1) * 0.07);
          const isSoftDrop = s.softDropHeld || padDownHeld;
          const interval = isSoftDrop ? Math.min(0.075, baseInterval * 0.2) : baseInterval;
          s.fallAccum += dt;

          while (s.fallAccum >= interval && !s.gameOver) {
            s.fallAccum -= interval;
            if (!tryMove(0, 1)) {
              lockCurrentPiece();
            }
          }
        }
      }

      // Render CPU Die & 3D RAM Chamber
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

        // Silicon Die Substrate Backdrop
        const dieGrad = ctx.createRadialGradient(
          CANVAS_W * 0.4,
          CANVAS_H * 0.45,
          20,
          CANVAS_W * 0.5,
          CANVAS_H * 0.5,
          CANVAS_W * 0.8,
        );
        dieGrad.addColorStop(0, '#132036');
        dieGrad.addColorStop(0.65, '#09101D');
        dieGrad.addColorStop(1, '#040811');
        ctx.fillStyle = dieGrad;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

        // Background CPU Die Architecture: ALU / Register traces & metallic buses
        ctx.strokeStyle = 'rgba(212, 175, 55, 0.12)';
        ctx.lineWidth = 1;
        for (let b = 0; b < 8; b += 1) {
          const y = 18 + b * 40;
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(GRID_X - 4, y);
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(GRID_X + GRID_W + 4, y);
          ctx.lineTo(CANVAS_W, y);
          ctx.stroke();
        }

        // Animated clock pulse traveling along CPU data bus lines
        const busPulseX = ((s.pulseTime * 90) % 44);
        ctx.fillStyle = 'rgba(0, 230, 255, 0.45)';
        for (let b = 0; b < 8; b += 1) {
          const y = 18 + b * 40;
          ctx.fillRect(busPulseX % Math.max(10, GRID_X - 6), y - 1, 5, 2);
        }

        // Left Register Bank & Bond-Wire Gold Pads
        ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
        ctx.fillRect(4, GRID_Y, 18, GRID_H);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
        ctx.strokeRect(4, GRID_Y, 18, GRID_H);
        for (let r = 0; r < ROWS; r += 1) {
          const py = GRID_Y + r * CELL + 8;
          ctx.fillStyle = '#D4AF37';
          ctx.fillRect(19, py, 3, 4);
          // Gold bond wire to RAM chamber
          ctx.strokeStyle = 'rgba(212, 175, 55, 0.35)';
          ctx.beginPath();
          ctx.moveTo(22, py + 2);
          ctx.lineTo(GRID_X - 1, py + 2);
          ctx.stroke();
        }

        // Recessed Silicon Memory Chamber
        const chamberGrad = ctx.createLinearGradient(GRID_X, GRID_Y, GRID_X, GRID_Y + GRID_H);
        chamberGrad.addColorStop(0, '#0F1A2C');
        chamberGrad.addColorStop(0.5, '#0A1220');
        chamberGrad.addColorStop(1, '#060B15');
        ctx.fillStyle = chamberGrad;
        ctx.fillRect(GRID_X, GRID_Y, GRID_W, GRID_H);

        // Etched silicon cell grid
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
        ctx.lineWidth = 1;
        for (let c = 0; c <= COLS; c += 1) {
          ctx.beginPath();
          ctx.moveTo(GRID_X + c * CELL, GRID_Y);
          ctx.lineTo(GRID_X + c * CELL, GRID_Y + GRID_H);
          ctx.stroke();
        }
        for (let r = 0; r <= ROWS; r += 1) {
          ctx.beginPath();
          ctx.moveTo(GRID_X, GRID_Y + r * CELL);
          ctx.lineTo(GRID_X + GRID_W, GRID_Y + r * CELL);
          ctx.stroke();
        }

        // Hex Memory Addresses 0x00..0xF0
        ctx.font = '700 8.5px JetBrains Mono, monospace';
        ctx.textAlign = 'right';
        for (let r = 0; r < ROWS; r += 1) {
          const addr = `0x${(r * 16).toString(16).toUpperCase().padStart(2, '0')}`;
          const rowOccupied = s.grid[r].some((cell) => cell !== null);
          ctx.fillStyle = rowOccupied ? '#67E8F9' : 'rgba(148, 163, 184, 0.52)';
          ctx.fillText(addr, GRID_X - 4, GRID_Y + r * CELL + 13);
        }
        ctx.textAlign = 'left';

        // Brushed Champagne-Gold & Chrome Chamber Frame
        const chamberFrameGrad = ctx.createLinearGradient(
          GRID_X,
          GRID_Y,
          GRID_X + GRID_W,
          GRID_Y + GRID_H,
        );
        chamberFrameGrad.addColorStop(0, '#FFF5C8');
        chamberFrameGrad.addColorStop(0.3, '#D4AF37');
        chamberFrameGrad.addColorStop(0.65, '#94A3B8');
        chamberFrameGrad.addColorStop(1, '#F5DC93');
        ctx.strokeStyle = chamberFrameGrad;
        ctx.lineWidth = 2.2;
        ctx.strokeRect(GRID_X, GRID_Y, GRID_W, GRID_H);
        ctx.strokeStyle = 'rgba(0, 230, 255, 0.28)';
        ctx.lineWidth = 0.8;
        ctx.strokeRect(GRID_X + 2, GRID_Y + 2, GRID_W - 4, GRID_H - 4);

        // Corner hardware screws on chamber bezel
        for (const [sx, sy] of [
          [GRID_X, GRID_Y],
          [GRID_X + GRID_W, GRID_Y],
          [GRID_X, GRID_Y + GRID_H],
          [GRID_X + GRID_W, GRID_Y + GRID_H],
        ]) {
          ctx.beginPath();
          ctx.arc(sx, sy, 2.6, 0, Math.PI * 2);
          ctx.fillStyle = '#F5DC93';
          ctx.fill();
          ctx.beginPath();
          ctx.arc(sx, sy, 1.1, 0, Math.PI * 2);
          ctx.fillStyle = '#0F172A';
          ctx.fill();
        }

        // Placed 3D RAM Modules
        for (let r = 0; r < ROWS; r += 1) {
          for (let c = 0; c < COLS; c += 1) {
            const cellId = s.grid[r][c];
            if (!cellId) continue;
            drawRamModuleCell(
              ctx,
              GRID_X + c * CELL,
              GRID_Y + r * CELL,
              BLOCK_DEFS[cellId],
            );
          }
        }

        // Crisp Holographic Ghost Piece
        if (!s.gameOver) {
          let ghostY = s.current.y;
          while (!collides(s.grid, s.current.matrix, s.current.x, ghostY + 1)) {
            ghostY += 1;
          }
          const def = BLOCK_DEFS[s.current.id];
          ctx.save();
          for (let r = 0; r < s.current.matrix.length; r += 1) {
            for (let c = 0; c < s.current.matrix[r].length; c += 1) {
              if (!s.current.matrix[r][c]) continue;
              const gy = ghostY + r;
              if (gy < 0) continue;
              const px = GRID_X + (s.current.x + c) * CELL + 1.5;
              const py = GRID_Y + gy * CELL + 1.5;
              const gs = CELL - 3;

              ctx.fillStyle = def.color;
              ctx.globalAlpha = 0.14;
              ctx.fillRect(px, py, gs, gs);

              ctx.globalAlpha = 0.72;
              ctx.strokeStyle = def.color;
              ctx.lineWidth = 1.3;
              const br = 4.5;
              // Crisp corner brackets
              ctx.beginPath();
              ctx.moveTo(px, py + br);
              ctx.lineTo(px, py);
              ctx.lineTo(px + br, py);
              ctx.moveTo(px + gs - br, py);
              ctx.lineTo(px + gs, py);
              ctx.lineTo(px + gs, py + br);
              ctx.moveTo(px + gs, py + gs - br);
              ctx.lineTo(px + gs, py + gs);
              ctx.lineTo(px + gs - br, py + gs);
              ctx.moveTo(px + br, py + gs);
              ctx.lineTo(px, py + gs);
              ctx.lineTo(px, py + gs - br);
              ctx.stroke();
            }
          }
          ctx.restore();

          // Active falling RAM module
          for (let r = 0; r < s.current.matrix.length; r += 1) {
            for (let c = 0; c < s.current.matrix[r].length; c += 1) {
              if (!s.current.matrix[r][c]) continue;
              const gy = s.current.y + r;
              if (gy < 0) continue;
              drawRamModuleCell(
                ctx,
                GRID_X + (s.current.x + c) * CELL,
                GRID_Y + gy * CELL,
                def,
              );
            }
          }
        }

        // Satisfying FREE() Data-Wipe Horizontal Wave Animation
        for (const ww of s.wipeWaves) {
          const progress = 1 - ww.timer / ww.maxTimer;
          const alpha = Math.max(0, 1 - progress * 0.9);
          const wy = GRID_Y + ww.row * CELL;
          const beamX = GRID_X + progress * GRID_W;

          ctx.save();
          // Sweeping horizontal phosphor wipe ribbon
          const wipeGrad = ctx.createLinearGradient(GRID_X, wy, beamX, wy);
          wipeGrad.addColorStop(0, 'rgba(0, 230, 255, 0)');
          wipeGrad.addColorStop(0.7, `rgba(0, 230, 255, ${0.42 * alpha})`);
          wipeGrad.addColorStop(1, `rgba(255, 255, 255, ${0.9 * alpha})`);
          ctx.fillStyle = wipeGrad;
          ctx.fillRect(GRID_X + 1, wy + 1, Math.max(2, beamX - GRID_X), CELL - 2);

          // Expanding bright laser scan head
          ctx.fillStyle = '#FFFFFF';
          ctx.shadowColor = '#00E6FF';
          ctx.shadowBlur = 12;
          ctx.fillRect(Math.min(GRID_X + GRID_W - 4, beamX - 2), wy - 2, 4, CELL + 4);

          // Crisp horizontal wipe shockline
          ctx.strokeStyle = `rgba(246, 226, 156, ${alpha})`;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(GRID_X, wy + CELL / 2);
          ctx.lineTo(GRID_X + GRID_W, wy + CELL / 2);
          ctx.stroke();
          ctx.restore();
        }

        // Glowing energy shard particles
        for (const p of s.particles) {
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
          ctx.shadowColor = p.color;
          ctx.shadowBlur = 7;
          ctx.fillStyle = p.color;
          ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(p.x - p.size * 0.22, p.y - p.size * 0.22, p.size * 0.44, p.size * 0.44);
          ctx.restore();
        }

        // Right Die Register Sidebar: NEXT + ALLOCATING + CLK
        const sideW = CANVAS_W - SIDE_X - 8;
        ctx.fillStyle = 'rgba(12, 22, 36, 0.92)';
        ctx.fillRect(SIDE_X, GRID_Y, sideW, 108);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(SIDE_X, GRID_Y, sideW, 108);

        ctx.font = '800 8.5px JetBrains Mono, monospace';
        ctx.fillStyle = '#67E8F9';
        ctx.fillText('NEXT MODULE', SIDE_X + 8, GRID_Y + 15);

        const nextDef = BLOCK_DEFS[s.nextId];
        ctx.font = '800 10px JetBrains Mono, monospace';
        ctx.fillStyle = nextDef.color;
        ctx.fillText(nextDef.id, SIDE_X + 8, GRID_Y + 30);

        const previewCell = 15;
        const pMat = nextDef.matrix;
        const pCols = pMat[0].length;
        const pRows = pMat.length;
        const pOffX = SIDE_X + (sideW - pCols * previewCell) / 2;
        const pOffY = GRID_Y + 42 + ((4 - pRows) * previewCell) / 2;
        for (let r = 0; r < pRows; r += 1) {
          for (let c = 0; c < pCols; c += 1) {
            if (!pMat[r][c]) continue;
            drawRamModuleCell(
              ctx,
              pOffX + c * previewCell,
              pOffY + r * previewCell,
              nextDef,
              previewCell,
            );
          }
        }

        const curDef = BLOCK_DEFS[s.current.id];
        ctx.fillStyle = 'rgba(12, 22, 36, 0.92)';
        ctx.fillRect(SIDE_X, GRID_Y + 118, sideW, 56);
        ctx.strokeStyle = 'rgba(212, 175, 55, 0.3)';
        ctx.strokeRect(SIDE_X, GRID_Y + 118, sideW, 56);
        ctx.font = '700 8px JetBrains Mono, monospace';
        ctx.fillStyle = '#94A3B8';
        ctx.fillText('ALLOCATING', SIDE_X + 8, GRID_Y + 134);
        ctx.font = '800 11.5px JetBrains Mono, monospace';
        ctx.fillStyle = curDef.color;
        ctx.fillText(curDef.id, SIDE_X + 8, GRID_Y + 154);

        ctx.fillStyle = 'rgba(12, 22, 36, 0.92)';
        ctx.fillRect(SIDE_X, GRID_Y + 184, sideW, 136);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
        ctx.strokeRect(SIDE_X, GRID_Y + 184, sideW, 136);

        ctx.font = '700 8px JetBrains Mono, monospace';
        ctx.fillStyle = '#94A3B8';
        ctx.fillText('RAM CLK', SIDE_X + 8, GRID_Y + 202);
        ctx.font = '800 13px JetBrains Mono, monospace';
        ctx.fillStyle = '#4ADE80';
        ctx.fillText(`Lv.${s.level}/8`, SIDE_X + 8, GRID_Y + 220);

        ctx.font = '700 8px JetBrains Mono, monospace';
        ctx.fillStyle = '#94A3B8';
        ctx.fillText('FREED ROWS', SIDE_X + 8, GRID_Y + 244);
        ctx.font = '800 13px JetBrains Mono, monospace';
        ctx.fillStyle = '#FBBF24';
        ctx.fillText(`${s.lines}`, SIDE_X + 8, GRID_Y + 262);

        ctx.font = '700 8px JetBrains Mono, monospace';
        ctx.fillStyle = '#94A3B8';
        ctx.fillText('BEST', SIDE_X + 8, GRID_Y + 286);
        ctx.font = '800 12px JetBrains Mono, monospace';
        ctx.fillStyle = '#E8F0F8';
        ctx.fillText(`${s.bestScore}`, SIDE_X + 8, GRID_Y + 304);

        // FREE() Banner
        if (s.bannerTimer > 0 && !s.gameOver && !pausedRef.current) {
          ctx.save();
          ctx.globalAlpha = Math.min(1, s.bannerTimer * 1.4);
          ctx.fillStyle = 'rgba(6, 12, 20, 0.9)';
          ctx.fillRect(GRID_X + 8, GRID_Y + 24, GRID_W - 16, 26);
          ctx.strokeStyle = '#00E6FF';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(GRID_X + 8, GRID_Y + 24, GRID_W - 16, 26);
          ctx.font = '800 10px JetBrains Mono, monospace';
          ctx.fillStyle = '#4ADE80';
          ctx.textAlign = 'center';
          ctx.fillText(s.bannerText, GRID_X + GRID_W / 2, GRID_Y + 41);
          ctx.restore();
        }

        if (pausedRef.current) {
          ctx.fillStyle = 'rgba(6, 10, 18, 0.76)';
          ctx.fillRect(GRID_X, GRID_Y, GRID_W, GRID_H);
          ctx.textAlign = 'center';
          ctx.font = '800 16px JetBrains Mono, monospace';
          ctx.fillStyle = '#F6E29C';
          ctx.fillText('PAUSA', GRID_X + GRID_W / 2, GRID_Y + GRID_H / 2 - 4);
          ctx.font = '700 9.5px JetBrains Mono, monospace';
          ctx.fillStyle = '#00E6FF';
          ctx.fillText('Premi P o Riprendi', GRID_X + GRID_W / 2, GRID_Y + GRID_H / 2 + 16);
          ctx.textAlign = 'left';
        } else if (s.gameOver) {
          if (!overAtRef.current) overAtRef.current = performance.now();
          ctx.fillStyle = 'rgba(8, 12, 20, 0.86)';
          ctx.fillRect(GRID_X, GRID_Y, GRID_W, GRID_H);
          ctx.textAlign = 'center';
          ctx.font = '800 15px JetBrains Mono, monospace';
          ctx.fillStyle = '#FB7185';
          ctx.fillText('OUT OF MEMORY', GRID_X + GRID_W / 2, GRID_Y + GRID_H / 2 - 18);
          ctx.font = '700 11px JetBrains Mono, monospace';
          ctx.fillStyle = '#FDE68A';
          ctx.fillText(
            `SCORE ${s.score} · ${s.lines} ROWS`,
            GRID_X + GRID_W / 2,
            GRID_Y + GRID_H / 2 + 4,
          );
          ctx.fillStyle = '#67E8F9';
          ctx.fillText('Tocca schermo per Riprovare', GRID_X + GRID_W / 2, GRID_Y + GRID_H / 2 + 26);
          ctx.textAlign = 'left';
        }

        ctx.restore();
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [handleDirectionTap, hardDrop, lockCurrentPiece, tryMove, tryRotate]);

  const hudTop = (
    <div
      className="mono"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 7,
        height: 40,
        padding: '0 8px',
        borderRadius: 12,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        fontSize: '0.7rem',
        fontWeight: 800,
        color: '#E2E8F0',
        background: 'rgba(11, 18, 32, 0.85)',
        border: '1px solid rgba(0, 230, 255, 0.34)',
      }}
      title={`CLK Lv.${hud.level} · SCORE ${hud.score} · FREE ${hud.lines} · NEXT ${hud.nextId}`}
    >
      <span style={{ color: '#A5F3FC' }}>L{hud.level}</span>
      <span style={{ color: '#F6E29C' }}>{hud.score}</span>
      <span style={{ color: '#6EE7B7' }}>F{hud.lines}</span>
    </div>
  );

  const holdDir = (dir: 'left' | 'right', down: boolean) => {
    const cur = joypadRef.current;
    const next: JoypadState = {
      ...cur,
      left: dir === 'left' ? down : cur.left,
      right: dir === 'right' ? down : cur.right,
    };
    next.x = (next.right ? 1 : 0) - (next.left ? 1 : 0);
    handleJoypadChange(next);
    if (down) handleDirectionTap(dir);
  };

  const ctlBtn: CSSProperties = {
    minHeight: 46,
    padding: 0,
    justifyContent: 'center',
    fontWeight: 800,
    touchAction: 'none',
  };
  const holdProps = (dir: 'left' | 'right') => ({
    onPointerDown: () => holdDir(dir, true),
    onPointerUp: () => holdDir(dir, false),
    onPointerLeave: () => holdDir(dir, false),
    onPointerCancel: () => holdDir(dir, false),
  });
  const softProps = {
    onPointerDown: () => {
      simRef.current.softDropHeld = true;
    },
    onPointerUp: () => {
      simRef.current.softDropHeld = false;
    },
    onPointerLeave: () => {
      simRef.current.softDropHeld = false;
    },
    onPointerCancel: () => {
      simRef.current.softDropHeld = false;
    },
  };

  const overlayControls = (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: '1fr 1fr 1fr 1.3fr 1.3fr 0.8fr 0.8fr',
        gap: 4,
        padding: '4px 0 0',
      }}
    >
      <button type="button" className="btn btn-secondary" aria-label="Sinistra" style={ctlBtn} {...holdProps('left')}>
        <ArrowLeft size={20} />
      </button>
      <button type="button" className="btn btn-secondary" aria-label="Soft drop" style={ctlBtn} {...softProps}>
        <ArrowDown size={20} />
      </button>
      <button type="button" className="btn btn-secondary" aria-label="Destra" style={ctlBtn} {...holdProps('right')}>
        <ArrowRight size={20} />
      </button>
      <button
        type="button"
        className="btn btn-secondary mono"
        aria-label="Ruota"
        style={{ ...ctlBtn, fontSize: '0.72rem' }}
        onPointerDown={() => tryRotate()}
      >
        <RotateCw size={16} />
        <span>ROT</span>
      </button>
      <button
        type="button"
        className="btn btn-primary mono"
        style={{ ...ctlBtn, fontSize: '0.72rem' }}
        onPointerDown={() => hardDrop()}
      >
        DROP
      </button>
      <button
        type="button"
        className={`btn ${musicOn ? 'btn-primary' : 'btn-secondary'}`}
        onClick={toggleMusic}
        aria-pressed={musicOn}
        aria-label="Attiva o disattiva musica"
        style={ctlBtn}
      >
        <Music size={15} />
      </button>
      <button
        type="button"
        className={`btn ${sfxOn ? 'btn-secondary' : 'btn-ghost'}`}
        onClick={() => setSfxOn((p) => !p)}
        aria-pressed={sfxOn}
        aria-label="Attiva o disattiva SFX"
        style={ctlBtn}
      >
        {sfxOn ? <Volume2 size={15} /> : <VolumeX size={15} />}
      </button>
    </div>
  );

  return (
    <ArcadeStage
      title="Memory Stack · CPU Die Allocator"
      subtitle={`Alloca moduli RAM · Attivo: ${hud.currentId} · Next: ${hud.nextId}`}
      tutorialHint="Tap per ruotare · Swipe ← → per muovere, swipe ↓ o DROP per allocare!"
      paused={paused}
      onTogglePause={handleTogglePause}
      onRestart={resetGame}
      hudTop={hudTop}
      overlayControls={overlayControls}
    >
      <div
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
          width={CANVAS_W * DPR}
          height={CANVAS_H * DPR}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            display: 'block',
            touchAction: 'none',
          }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            gestureRef.current = {
              startX: e.clientX,
              startY: e.clientY,
              lastStepX: e.clientX,
              moved: false,
              dropped: false,
              overAtStart:
                simRef.current.gameOver && overAtRef.current > 0 && performance.now() - overAtRef.current > 700,
            };
          }}
          onPointerMove={(e) => {
            const g = gestureRef.current;
            if (!g || simRef.current.gameOver || pausedRef.current) return;
            const dxStep = e.clientX - g.lastStepX;
            const dyTotal = e.clientY - g.startY;
            if (Math.abs(dxStep) >= 20) {
              const dir = dxStep > 0 ? 1 : -1;
              if (tryMove(dir, 0) && sfxOnRef.current) synthRef.current?.playBlip(false);
              g.lastStepX = e.clientX;
              g.moved = true;
            } else if (!g.dropped && dyTotal >= 44 && Math.abs(e.clientX - g.startX) < 32) {
              g.dropped = true;
              g.moved = true;
              hardDrop();
            }
          }}
          onPointerUp={(e) => {
            const g = gestureRef.current;
            gestureRef.current = null;
            if (!g) return;
            if (simRef.current.gameOver) {
              if (g.overAtStart) resetGame();
              return;
            }
            if (!g.moved && Math.hypot(e.clientX - g.startX, e.clientY - g.startY) < 12) {
              tryRotate();
            }
          }}
          onPointerCancel={() => {
            gestureRef.current = null;
          }}
        />
      </div>
    </ArcadeStage>
  );
}
