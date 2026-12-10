/* Pure logic of HexCalm: ops unlocked per world, levels, BFS solver, stars, best moves. */

export type WorldId = 1 | 2 | 3;
export type ShiftDir = 'left' | 'right' | 'rol';

export interface BitOp {
  id: string;
  label: string;
  detail: string;
  tone: 'cyan' | 'amber' | 'green';
  /** First world in which the op is available. */
  world: WorldId;
  shiftDir?: ShiftDir;
  apply: (value: number) => number;
}

export const BIT_OPS: readonly BitOp[] = [
  { id: 'xor-0f', label: 'XOR 0F', detail: 'Nibble basso', tone: 'cyan', world: 1, apply: (v) => (v ^ 0x0f) & 0xff },
  { id: 'xor-55', label: 'XOR 55', detail: 'Bit alternati', tone: 'cyan', world: 1, apply: (v) => (v ^ 0x55) & 0xff },
  { id: 'not', label: 'NOT', detail: 'Inverti 8 bit', tone: 'green', world: 1, apply: (v) => ~v & 0xff },
  { id: 'xor-f0', label: 'XOR F0', detail: 'Nibble alto', tone: 'cyan', world: 2, apply: (v) => (v ^ 0xf0) & 0xff },
  { id: 'lshift', label: '<< 1', detail: 'Shift sx', tone: 'amber', world: 2, shiftDir: 'left', apply: (v) => (v << 1) & 0xff },
  { id: 'rshift', label: '>> 1', detail: 'Shift dx', tone: 'amber', world: 2, shiftDir: 'right', apply: (v) => (v >> 1) & 0xff },
  { id: 'rol', label: 'ROL', detail: 'Ruota sx', tone: 'green', world: 3, shiftDir: 'rol', apply: (v) => ((v << 1) | (v >> 7)) & 0xff },
];

export function opsForWorld(world: WorldId): readonly BitOp[] {
  return BIT_OPS.filter((o) => o.world <= world);
}

export interface HexLevel {
  id: string;
  lvNum: number;
  world: WorldId;
  target: number;
  initial: number;
  parMoves: number;
  lockedBit?: number;
  /** Number of chained rounds (targets) in the level. */
  rounds: number;
  label: string;
  subtitle: string;
}

export const HEX_LEVELS: readonly HexLevel[] = [
  { id: 'bd', lvNum: 1, world: 1, target: 0xbd, initial: 0x17, parMoves: 2, rounds: 9, label: '0xBD · BDsound!', subtitle: 'Solo toggle, XOR e NOT' },
  { id: 'ca', lvNum: 2, world: 1, target: 0xca, initial: 0x1f, parMoves: 2, rounds: 10, label: '0xCA · Calm', subtitle: 'Una maschera e un bit' },
  { id: '42', lvNum: 3, world: 1, target: 0x42, initial: 0x05, parMoves: 3, rounds: 10, label: '0x42 · Answer', subtitle: 'La risposta a 8 bit' },
  { id: 'a1', lvNum: 4, world: 1, target: 0xa1, initial: 0x04, parMoves: 3, rounds: 11, label: '0xA1 · AI', subtitle: 'XOR e NOT in squadra' },
  { id: '5a', lvNum: 5, world: 2, target: 0x5a, initial: 0x09, parMoves: 3, rounds: 11, label: '0x5A · Pattern', subtitle: 'Arrivano gli shift' },
  { id: 'f0', lvNum: 6, world: 2, target: 0xf0, initial: 0x0a, parMoves: 3, rounds: 12, label: '0xF0 · Nibble', subtitle: 'Nibble alto acceso' },
  { id: '3c', lvNum: 7, world: 2, target: 0x3c, initial: 0x05, parMoves: 4, rounds: 12, label: '0x3C · Mask', subtitle: 'Shift e maschere' },
  { id: '99', lvNum: 8, world: 2, target: 0x99, initial: 0x70, parMoves: 4, rounds: 12, label: '0x99 · Mirror', subtitle: 'Simmetria a specchio' },
  { id: 'de', lvNum: 9, world: 3, target: 0xde, initial: 0xa5, parMoves: 4, lockedBit: 7, rounds: 12, label: '0xDE · Dead', subtitle: 'b7 è in sola lettura: ruota!' },
  { id: 'ad', lvNum: 10, world: 3, target: 0xad, initial: 0x1e, parMoves: 4, lockedBit: 3, rounds: 13, label: '0xAD · Dad', subtitle: 'b3 è bloccato' },
  { id: 'be', lvNum: 11, world: 3, target: 0xbe, initial: 0x18, parMoves: 4, lockedBit: 0, rounds: 13, label: '0xBE · Beef', subtitle: 'b0 è bloccato, usa ROL' },
  { id: 'ef', lvNum: 12, world: 3, target: 0xef, initial: 0x86, parMoves: 4, lockedBit: 4, rounds: 13, label: '0xEF · Final', subtitle: 'Boss: tutto insieme' },
];

export interface SolveStep {
  /** 'bN' toggles bit N, otherwise an op id. */
  move: string;
  label: string;
  value: number;
}

/** Legal moves from `value`: single bit toggles (except locked) and the ops of the world. */
function neighbours(value: number, world: WorldId, lockedBit?: number): SolveStep[] {
  const out: SolveStep[] = [];
  for (let b = 7; b >= 0; b--) {
    if (b === lockedBit) continue;
    out.push({ move: `b${b}`, label: `b${b}`, value: value ^ (1 << b) });
  }
  for (const op of opsForWorld(world)) {
    out.push({ move: op.id, label: op.label, value: op.apply(value) });
  }
  return out;
}

/** Shortest move sequence (BFS) from `from` to `to`; null if unreachable. */
export function solve(from: number, to: number, world: WorldId, lockedBit?: number): SolveStep[] | null {
  if (from === to) return [];
  const prev = new Map<number, { from: number; step: SolveStep }>();
  const seen = new Set<number>([from]);
  let frontier = [from];
  while (frontier.length > 0) {
    const next: number[] = [];
    for (const v of frontier) {
      for (const step of neighbours(v, world, lockedBit)) {
        if (seen.has(step.value)) continue;
        seen.add(step.value);
        prev.set(step.value, { from: v, step });
        if (step.value === to) {
          const path: SolveStep[] = [];
          let cur = to;
          while (cur !== from) {
            const p = prev.get(cur)!;
            path.push(p.step);
            cur = p.from;
          }
          return path.reverse();
        }
        next.push(step.value);
      }
    }
    frontier = next;
  }
  return null;
}

export function solveLevel(level: HexLevel, from: number = level.initial): SolveStep[] | null {
  return solve(from, level.target, level.world, level.lockedBit);
}

export function computeStars(moves: number, parMoves: number): 1 | 2 | 3 {
  if (moves <= parMoves) return 3;
  if (moves <= parMoves + 2) return 2;
  return 1;
}

/** Stars over a whole multi-round level: 3 within 15% of the total par, 2 within 50%. */
export function computeLevelStars(moves: number, totalPar: number): 1 | 2 | 3 {
  if (moves <= Math.ceil(totalPar * 1.15)) return 3;
  if (moves <= Math.ceil(totalPar * 1.5)) return 2;
  return 1;
}

export function bitDiff(a: number, b: number): number {
  let d = (a ^ b) & 0xff;
  let n = 0;
  while (d) {
    n += d & 1;
    d >>= 1;
  }
  return n;
}

export interface BestMoves {
  moves: number;
  stars: number;
}

export function mergeBestMoves(
  prev: BestMoves | undefined,
  moves: number,
  stars: number,
): { record: BestMoves; newBest: boolean } {
  if (!prev || moves < prev.moves) {
    return { record: { moves, stars: Math.max(stars, prev?.stars ?? 0) }, newBest: true };
  }
  return { record: { moves: prev.moves, stars: Math.max(stars, prev.stars) }, newBest: false };
}

export interface HexRound {
  start: number;
  target: number;
  par: number;
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PAR_RANGE: Record<WorldId, [number, number]> = { 1: [2, 3], 2: [3, 4], 3: [3, 5] };

/**
 * Chained rounds of a level: round 0 is the level target from `initial`; each next round starts from the
 * previous target. Deterministic (seeded by the level number) and always solvable (BFS-checked).
 */
export function buildRounds(level: HexLevel): HexRound[] {
  const out: HexRound[] = [];
  const first = solveLevel(level)!;
  out.push({ start: level.initial, target: level.target, par: first.length });
  const rand = rng(level.lvNum * 7919 + 13);
  const [lo, hi] = PAR_RANGE[level.world];
  const recent = [level.initial, level.target];
  while (out.length < level.rounds) {
    const prev = out[out.length - 1].target;
    let pick: HexRound | null = null;
    for (let tries = 0; tries < 600 && !pick; tries++) {
      const cand = Math.floor(rand() * 256);
      if (recent.slice(-4).includes(cand) || bitDiff(prev, cand) < 2) continue;
      const path = solve(prev, cand, level.world, level.lockedBit);
      if (!path) continue;
      const ok = tries < 300 ? path.length >= lo && path.length <= hi : path.length >= 2;
      if (ok) pick = { start: prev, target: cand, par: path.length };
    }
    if (!pick) break;
    recent.push(pick.target);
    out.push(pick);
  }
  return out;
}

/** Seconds a good player needs for a round (read + taps) and the pause between rounds. */
export function estimateRoundSeconds(par: number): number {
  return 2.5 + 1.4 * par + 1.8;
}

export function estimateLevelSeconds(level: HexLevel): number {
  return buildRounds(level).reduce((a, r) => a + estimateRoundSeconds(r.par), 0);
}

/** Soft time limit of a round (s): generous in L1, tighter later. Slow rounds cost a star at the end. */
export function roundLimitSeconds(level: HexLevel, par: number): number {
  const factor = 2.6 - (level.lvNum - 1) * 0.09;
  return Math.round(estimateRoundSeconds(par) * factor);
}
