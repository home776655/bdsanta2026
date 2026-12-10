// Pure logic of Memory Stack (Tetris-like). No React, no canvas.
export type BlockId = 'INT8' | 'FLOAT32' | 'DMA' | 'STRUCT' | 'FIFO' | 'HEAP' | 'STACK';
export type Grid = Array<Array<BlockId | null>>;

export const COLS = 10;
export const ROWS = 20;
export const MAX_LEVEL = 8;
/** Lines to clear inside each level (index = level - 1). Taller targets keep a level alive for 60-120 s. */
export const LEVEL_LINES: readonly number[] = [7, 9, 10, 12, 13, 15, 17, 18];
/** Kept for the legacy 5 lines baseline (star thresholds are normalised against it). */
export const LINES_PER_LEVEL = 5;
export function linesForLevel(level: number): number {
  return LEVEL_LINES[Math.max(0, Math.min(MAX_LEVEL, level) - 1)];
}
/** Total lines cleared at the end of `level`. */
export function cumulativeLines(level: number): number {
  let t = 0;
  for (let l = 1; l <= Math.min(MAX_LEVEL, level); l += 1) t += linesForLevel(l);
  return t;
}
/** Lines already cleared inside `level` (clamped to the level target) given total `lines`. */
export function linesInLevel(level: number, lines: number): number {
  return Math.max(0, Math.min(linesForLevel(level), lines - cumulativeLines(level - 1)));
}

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

/** Number of empty cells left directly under the piece when it rests at (x, y): 0 means a perfect, flush placement. */
export function holesUnder(grid: Grid, p: ActivePiece): number {
  let holes = 0;
  for (let c = 0; c < p.matrix[0].length; c += 1) {
    let low = -1;
    for (let r = 0; r < p.matrix.length; r += 1) if (p.matrix[r][c]) low = r;
    if (low < 0) continue;
    const gy = p.y + low + 1;
    const gx = p.x + c;
    if (gy >= 0 && gy < ROWS && grid[gy][gx] === null) holes += 1;
  }
  return holes;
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
export const FALL_INTERVALS: readonly number[] = [0.8, 0.72, 0.64, 0.57, 0.5, 0.44, 0.38, 0.33];
export function fallInterval(level: number): number {
  return FALL_INTERVALS[Math.max(0, Math.min(MAX_LEVEL, level) - 1)];
}

/** Stars from the score earned inside one level (normalised by the level multiplier). */
export const STAR_NORM: readonly [number, number] = [650, 950];
export function starsFromLevelScore(level: number, gained: number): 1 | 2 | 3 {
  const norm = (gained / Math.max(1, level)) * (LINES_PER_LEVEL / linesForLevel(level));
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
  let l = 1;
  while (l < MAX_LEVEL && lines >= cumulativeLines(l)) l += 1;
  return l;
}

/**
 * Estimated seconds a good touch player needs to clear a level: pieces = lines * 10 cells / 4 (+10% for
 * leftovers), each piece costs aiming time plus part of the natural fall, each line clear costs the eject animation.
 */
export function estimateLevelSeconds(level: number): number {
  const lines = linesForLevel(level);
  const pieces = lines * (COLS / 4) * 1.1;
  const perPiece = 1.1 + 13 * fallInterval(level) * 0.2;
  return pieces * perPiece + lines * 0.55;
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
