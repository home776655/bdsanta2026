/* Pure logic of PCB Dash: grid sizing, board layout, snake (copper trace) mechanics, speed, stars. */

export type Dir = 'up' | 'down' | 'left' | 'right';
export interface Cell {
  x: number;
  y: number;
}

export const DIR_VEC: Record<Dir, Cell> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

export const TARGET_PARTS = 6;
export const MAX_LEVELS = 5;
export const START_LEN = 5;
export const GROW_PER_PART = 3;
export const TARGET_CELL_PX = 24;

export function opposite(d: Dir): Dir {
  return d === 'up' ? 'down' : d === 'down' ? 'up' : d === 'left' ? 'right' : 'left';
}

/** Cols/rows so that the grid fills the whole box (cell ~ TARGET_CELL_PX, square within a few %). */
export function gridFor(w: number, h: number, target = TARGET_CELL_PX): { cols: number; rows: number } {
  const cols = Math.max(9, Math.min(18, Math.round(w / target)));
  const cell = w / cols;
  const rows = Math.max(11, Math.min(30, Math.round(h / cell)));
  return { cols, rows };
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type ObstacleKind = 'qfp' | 'soic' | 'elco' | 'xtal' | 'header' | 'hole';
export interface Obstacle {
  kind: ObstacleKind;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  name: string;
}

export interface Layout {
  level: number;
  cols: number;
  rows: number;
  obstacles: Obstacle[];
  blocked: Uint8Array; // 1 = keep-out (component, mounting hole)
  parts: Cell[];
  clk: Cell;
  start: Cell; // head cell
  startDir: Dir;
}

const COUNTS = [3, 4, 5, 6, 7];
const CHIP_NAMES = ['DSP', 'FPGA', 'MCU', 'CODEC', 'PLL', 'ADC'];

export const idx = (l: { cols: number }, x: number, y: number): number => y * l.cols + x;

function inBounds(l: { cols: number; rows: number }, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < l.cols && y < l.rows;
}

function reachable(l: Layout): Set<number> {
  const seen = new Set<number>();
  const stack: Cell[] = [l.start];
  seen.add(idx(l, l.start.x, l.start.y));
  while (stack.length) {
    const c = stack.pop() as Cell;
    for (const d of Object.values(DIR_VEC)) {
      const nx = c.x + d.x;
      const ny = c.y + d.y;
      if (!inBounds(l, nx, ny)) continue;
      const k = idx(l, nx, ny);
      if (seen.has(k) || l.blocked[k]) continue;
      seen.add(k);
      stack.push({ x: nx, y: ny });
    }
  }
  return seen;
}

function freeNeighbors(l: Layout, x: number, y: number): number {
  let n = 0;
  for (const d of Object.values(DIR_VEC)) {
    const nx = x + d.x;
    const ny = y + d.y;
    if (inBounds(l, nx, ny) && !l.blocked[idx(l, nx, ny)]) n += 1;
  }
  return n;
}

function attemptLayout(level: number, cols: number, rows: number, seed: number): Layout | null {
  const rnd = mulberry32(seed);
  const l: Layout = {
    level,
    cols,
    rows,
    obstacles: [],
    blocked: new Uint8Array(cols * rows),
    parts: [],
    clk: { x: cols - 1, y: 0 },
    start: { x: START_LEN, y: Math.floor(rows / 2) },
    startDir: 'right',
  };
  const runway = { x0: 0, x1: START_LEN + 4, y0: l.start.y - 2, y1: l.start.y + 2 };
  const put = (o: Obstacle) => {
    l.obstacles.push(o);
    for (let yy = o.y; yy < o.y + o.h; yy += 1) for (let xx = o.x; xx < o.x + o.w; xx += 1) l.blocked[idx(l, xx, yy)] = 1;
  };
  // Mounting holes in the 4 corners.
  [
    [0, 0],
    [cols - 1, 0],
    [0, rows - 1],
    [cols - 1, rows - 1],
  ].forEach(([x, y], i) => put({ kind: 'hole', x, y, w: 1, h: 1, label: `H${i + 1}`, name: '' }));

  const n = COUNTS[Math.min(COUNTS.length - 1, level - 1)] + (rows > 22 ? 1 : 0);
  const kinds: ObstacleKind[] = ['qfp', 'elco', 'soic', 'header', 'xtal', 'qfp', 'elco'];
  const sizeOf = (k: ObstacleKind): [number, number] => {
    switch (k) {
      case 'qfp':
        return rnd() < 0.5 ? [4, 4] : [3, 3];
      case 'soic':
        return rnd() < 0.5 ? [3, 2] : [2, 3];
      case 'elco':
        return [2, 2];
      case 'xtal':
        return rnd() < 0.5 ? [3, 1] : [1, 3];
      default:
        return rnd() < 0.5 ? [1, 4] : [4, 1];
    }
  };
  let uNum = 1;
  let cNum = 30 + Math.floor(rnd() * 20);
  for (let i = 0; i < n; i += 1) {
    const kind = kinds[i % kinds.length];
    let placed = false;
    for (let t = 0; t < 120 && !placed; t += 1) {
      const [w, h] = sizeOf(kind);
      const x = 1 + Math.floor(rnd() * (cols - 2 - w + 1));
      const y = 1 + Math.floor(rnd() * (rows - 2 - h + 1));
      if (x + w > cols - 1 || y + h > rows - 1) continue;
      if (x <= runway.x1 && x + w - 1 >= runway.x0 && y <= runway.y1 && y + h - 1 >= runway.y0) continue;
      let clash = false;
      for (const o of l.obstacles) {
        if (o.kind === 'hole') continue;
        if (x - 1 < o.x + o.w && x + w + 1 > o.x && y - 1 < o.y + o.h && y + h + 1 > o.y) clash = true;
      }
      if (clash) continue;
      const label =
        kind === 'qfp' || kind === 'soic' ? `U${uNum++}` : kind === 'elco' ? `C${cNum++}` : kind === 'xtal' ? 'Y1' : `J${i}`;
      put({ kind, x, y, w, h, label, name: kind === 'qfp' ? CHIP_NAMES[(uNum + level) % CHIP_NAMES.length] : '' });
      placed = true;
    }
    if (!placed && i < 2) return null;
  }

  const reach = reachable(l);
  // Parts: free, reachable, not in dead ends, spaced apart.
  for (let t = 0; t < 600 && l.parts.length < TARGET_PARTS; t += 1) {
    const x = 1 + Math.floor(rnd() * (cols - 2));
    const y = 1 + Math.floor(rnd() * (rows - 2));
    const k = idx(l, x, y);
    if (l.blocked[k] || !reach.has(k) || freeNeighbors(l, x, y) < 3) continue;
    if (x <= runway.x1 && y >= runway.y0 && y <= runway.y1) continue;
    if (l.parts.some((p) => Math.abs(p.x - x) + Math.abs(p.y - y) < 4)) continue;
    l.parts.push({ x, y });
  }
  if (l.parts.length < TARGET_PARTS) return null;
  // CLK_OUT on the right edge, entered from the left neighbour.
  const cand: number[] = [];
  for (let y = 2; y < rows - 2; y += 1) {
    if (!l.blocked[idx(l, cols - 2, y)] && reach.has(idx(l, cols - 2, y)) && !l.blocked[idx(l, cols - 1, y)]) cand.push(y);
  }
  if (!cand.length) return null;
  l.clk = { x: cols - 1, y: cand[Math.floor(rnd() * cand.length)] };
  // keep the CLK_OUT silkscreen label (to its left) free of parts
  if (l.parts.some((p) => p.y === l.clk.y && p.x >= cols - 5)) return null;
  return l;
}

export function buildLayout(level: number, cols: number, rows: number): Layout {
  for (let a = 0; a < 80; a += 1) {
    const l = attemptLayout(level, cols, rows, level * 7919 + cols * 131 + rows * 17 + a * 104729);
    if (l) return l;
  }
  // Fallback: empty board with a fixed set (always valid).
  const l: Layout = {
    level,
    cols,
    rows,
    obstacles: [],
    blocked: new Uint8Array(cols * rows),
    parts: [],
    clk: { x: cols - 1, y: Math.floor(rows / 2) },
    start: { x: START_LEN, y: Math.floor(rows / 2) },
    startDir: 'right',
  };
  for (let i = 0; i < TARGET_PARTS; i += 1) {
    l.parts.push({ x: 2 + ((i * 3) % (cols - 4)), y: 2 + ((i * 5) % (rows - 4)) });
  }
  return l;
}

export type GameStatus = 'ready' | 'running' | 'won' | 'fault';
export type FaultCause = 'edge' | 'keepout' | 'self' | 'gate';

export interface GameState {
  layout: Layout;
  cells: Cell[]; // head first
  dir: Dir;
  queued: Dir | null;
  grow: number;
  taken: boolean[];
  collected: number;
  status: GameStatus;
  cause: FaultCause | null;
  steps: number;
}

export function createGame(layout: Layout): GameState {
  const cells: Cell[] = [];
  for (let i = 0; i < START_LEN; i += 1) cells.push({ x: layout.start.x - i, y: layout.start.y });
  return {
    layout,
    cells,
    dir: layout.startDir,
    queued: null,
    grow: 0,
    taken: layout.parts.map(() => false),
    collected: 0,
    status: 'ready',
    cause: null,
    steps: 0,
  };
}

export const clkOpen = (s: GameState): boolean => s.collected >= TARGET_PARTS;

/**
 * Queue a turn (buffer of exactly 1). Returns true when accepted. In `ready` any non-reverse
 * direction starts the run. Same direction / reverse / buffer full are ignored: no double steps.
 */
export function queueTurn(s: GameState, d: Dir): boolean {
  if (s.status === 'ready') {
    if (d === opposite(s.dir)) return false;
    s.status = 'running';
    if (d !== s.dir) s.queued = d;
    return true;
  }
  if (s.status !== 'running' || s.queued !== null) return false;
  if (d === s.dir || d === opposite(s.dir)) return false;
  s.queued = d;
  return true;
}

export type StepEvent = 'none' | 'move' | 'eat' | 'win' | 'fault';

export function stepGame(s: GameState): StepEvent {
  if (s.status !== 'running') return 'none';
  const l = s.layout;
  if (s.queued && s.queued !== opposite(s.dir)) s.dir = s.queued;
  s.queued = null;
  const v = DIR_VEC[s.dir];
  const head = s.cells[0];
  const nx = head.x + v.x;
  const ny = head.y + v.y;
  const fault = (c: FaultCause): StepEvent => {
    s.status = 'fault';
    s.cause = c;
    return 'fault';
  };
  if (!inBounds(l, nx, ny)) return fault('edge');
  const isClk = nx === l.clk.x && ny === l.clk.y;
  if (isClk && !clkOpen(s)) return fault('gate');
  if (!isClk && l.blocked[idx(l, nx, ny)]) return fault('keepout');
  const limit = s.grow > 0 ? s.cells.length : s.cells.length - 1; // the tail leaves its cell when not growing
  for (let i = 0; i < limit; i += 1) if (s.cells[i].x === nx && s.cells[i].y === ny) return fault('self');
  s.cells.unshift({ x: nx, y: ny });
  if (s.grow > 0) s.grow -= 1;
  else s.cells.pop();
  s.steps += 1;
  if (isClk) {
    s.status = 'won';
    return 'win';
  }
  const pi = l.parts.findIndex((p, i) => !s.taken[i] && p.x === nx && p.y === ny);
  if (pi >= 0) {
    s.taken[pi] = true;
    s.collected += 1;
    s.grow += GROW_PER_PART;
    return 'eat';
  }
  return 'move';
}

/** Milliseconds per cell: slightly faster with length and level; boost is much faster. */
export function stepIntervalMs(len: number, level: number, boost: boolean): number {
  const base = Math.max(112, 190 - 2.6 * Math.max(0, len - START_LEN) - 6 * (level - 1));
  return boost ? base * 0.5 : base;
}

/** Seconds to finish: [3 stars if <=, 2 stars if <=], else 1 star. */
export const STAR_TIMES_SEC: readonly (readonly [number, number])[] = [
  [22, 40],
  [26, 46],
  [30, 54],
  [34, 62],
  [38, 70],
];

export function starsFromTime(level: number, seconds: number): 1 | 2 | 3 {
  const [t3, t2] = STAR_TIMES_SEC[Math.max(0, Math.min(STAR_TIMES_SEC.length - 1, level - 1))];
  return seconds <= t3 ? 3 : seconds <= t2 ? 2 : 1;
}

export function unlockedAfter(prev: number, completedLevel: number): number {
  return Math.max(1, Math.min(MAX_LEVELS, Math.max(prev, completedLevel + 1)));
}
