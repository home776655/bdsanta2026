// Pure logic of Memory Stack (Tetris-like). No React, no canvas.
export type BlockId = 'INT8' | 'FLOAT32' | 'DMA' | 'STRUCT' | 'FIFO' | 'HEAP' | 'STACK';
export type Grid = Array<Array<BlockId | null>>;

export const COLS = 10;
export const ROWS = 20;
export const MAX_LEVEL = 8;
export const LINES_PER_LEVEL = 5;

export const BLOCK_MATRIX: Record<BlockId, number[][]> = {
  INT8: [[0, 0, 0, 0], [1, 1, 1, 1], [0, 0, 0, 0], [0, 0, 0, 0]],
  FLOAT32: [[1, 1], [1, 1]],
  DMA: [[0, 1, 0], [1, 1, 1], [0, 0, 0]],
  STRUCT: [[0, 1, 1], [1, 1, 0], [0, 0, 0]],
  FIFO: [[1, 0, 0], [1, 1, 1], [0, 0, 0]],
  HEAP: [[1, 1, 0], [0, 1, 1], [0, 0, 0]],
  STACK: [[0, 0, 1], [1, 1, 1], [0, 0, 0]],
};
export const ALL_BLOCK_IDS: readonly BlockId[] = ['INT8', 'FLOAT32', 'DMA', 'STRUCT', 'FIFO', 'HEAP', 'STACK'];

export interface ActivePiece {
  id: BlockId;
  matrix: number[][];
  x: number;
  y: number;
}

export function createEmptyGrid(): Grid {
  return Array.from({ length: ROWS }, () => Array<BlockId | null>(COLS).fill(null));
}

export function rotateMatrixCW(mat: number[][]): number[][] {
  const n = mat.length;
  const res: number[][] = Array.from({ length: n }, () => Array<number>(n).fill(0));
  for (let r = 0; r < n; r += 1) for (let c = 0; c < n; c += 1) res[c][n - 1 - r] = mat[r][c];
  return res;
}

export function shuffledBag(rand: () => number = Math.random): BlockId[] {
  const bag = [...ALL_BLOCK_IDS];
  for (let i = bag.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag;
}

export function collides(grid: Grid, matrix: number[][], px: number, py: number): boolean {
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

export function spawnPiece(id: BlockId): ActivePiece {
  const matrix = BLOCK_MATRIX[id].map((row) => [...row]);
  return { id, matrix, x: Math.floor((COLS - matrix[0].length) / 2), y: -1 };
}

export function landingY(grid: Grid, p: ActivePiece): number {
  let y = p.y;
  while (!collides(grid, p.matrix, p.x, y + 1)) y += 1;
  return y;
}

export function findFullRows(grid: Grid): number[] {
  const rows: number[] = [];
  for (let r = 0; r < ROWS; r += 1) if (grid[r].every((c) => c !== null)) rows.push(r);
  return rows;
}

export function removeRows(grid: Grid, rows: number[]): Grid {
  const set = new Set(rows);
  const rest = grid.filter((_, i) => !set.has(i));
  while (rest.length < ROWS) rest.unshift(Array<BlockId | null>(COLS).fill(null));
  return rest;
}

const LINE_SCORES = [0, 100, 300, 500, 800];
export function lineScore(cleared: number, level: number): number {
  return (LINE_SCORES[Math.min(4, cleared)] ?? 800) * level;
}

/** Seconds per gravity step, 8 levels from relaxed to frantic. */
export const FALL_INTERVALS: readonly number[] = [0.8, 0.66, 0.54, 0.44, 0.35, 0.27, 0.2, 0.14];
export function fallInterval(level: number): number {
  return FALL_INTERVALS[Math.max(0, Math.min(MAX_LEVEL, level) - 1)];
}

/** Stars from the score earned inside one level (normalised by the level multiplier). */
export const STAR_NORM: readonly [number, number] = [650, 950];
export function starsFromLevelScore(level: number, gained: number): 1 | 2 | 3 {
  const norm = gained / Math.max(1, level);
  if (norm >= STAR_NORM[1]) return 3;
  if (norm >= STAR_NORM[0]) return 2;
  return 1;
}

export interface BestRecord {
  score: number;
  stars: number;
}
export function mergeBest(
  prev: BestRecord | undefined,
  score: number,
  stars: number,
): { record: BestRecord; newBest: boolean } {
  if (!prev || score > prev.score) {
    return { record: { score, stars: Math.max(stars, prev?.stars ?? 0) }, newBest: true };
  }
  return { record: { score: prev.score, stars: Math.max(stars, prev.stars) }, newBest: false };
}

/** Level reached after `lines` cleared (1..8). */
export function levelForLines(lines: number): number {
  return Math.min(MAX_LEVEL, 1 + Math.floor(lines / LINES_PER_LEVEL));
}

/** Detects a flick: samples [{t ms, y px}] -> true when fast and long enough downward. */
export function isDownFlick(
  samples: ReadonlyArray<{ t: number; x: number; y: number }>,
  minDist = 36,
  minSpeed = 0.9,
): boolean {
  if (samples.length < 2) return false;
  const last = samples[samples.length - 1];
  let first = last;
  for (let i = samples.length - 2; i >= 0; i -= 1) {
    if (last.t - samples[i].t > 120) break;
    first = samples[i];
  }
  const dy = last.y - first.y;
  const dx = last.x - first.x;
  const dt = Math.max(1, last.t - first.t);
  return dy >= minDist && dy / dt >= minSpeed && dy > Math.abs(dx) * 1.5;
}
