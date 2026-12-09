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
  label: string;
  subtitle: string;
}

export const HEX_LEVELS: readonly HexLevel[] = [
  { id: 'bd', lvNum: 1, world: 1, target: 0xbd, initial: 0x17, parMoves: 2, label: '0xBD · BDsound!', subtitle: 'Solo toggle, XOR e NOT' },
  { id: 'ca', lvNum: 2, world: 1, target: 0xca, initial: 0x1f, parMoves: 2, label: '0xCA · Calm', subtitle: 'Una maschera e un bit' },
  { id: '42', lvNum: 3, world: 1, target: 0x42, initial: 0x05, parMoves: 3, label: '0x42 · Answer', subtitle: 'La risposta a 8 bit' },
  { id: 'a1', lvNum: 4, world: 1, target: 0xa1, initial: 0x04, parMoves: 3, label: '0xA1 · AI', subtitle: 'XOR e NOT in squadra' },
  { id: '5a', lvNum: 5, world: 2, target: 0x5a, initial: 0x09, parMoves: 3, label: '0x5A · Pattern', subtitle: 'Arrivano gli shift' },
  { id: 'f0', lvNum: 6, world: 2, target: 0xf0, initial: 0x0a, parMoves: 3, label: '0xF0 · Nibble', subtitle: 'Nibble alto acceso' },
  { id: '3c', lvNum: 7, world: 2, target: 0x3c, initial: 0x05, parMoves: 4, label: '0x3C · Mask', subtitle: 'Shift e maschere' },
  { id: '99', lvNum: 8, world: 2, target: 0x99, initial: 0x70, parMoves: 4, label: '0x99 · Mirror', subtitle: 'Simmetria a specchio' },
  { id: 'de', lvNum: 9, world: 3, target: 0xde, initial: 0xa5, parMoves: 4, lockedBit: 7, label: '0xDE · Dead', subtitle: 'b7 è in sola lettura: ruota!' },
  { id: 'ad', lvNum: 10, world: 3, target: 0xad, initial: 0x1e, parMoves: 4, lockedBit: 3, label: '0xAD · Dad', subtitle: 'b3 è bloccato' },
  { id: 'be', lvNum: 11, world: 3, target: 0xbe, initial: 0x18, parMoves: 4, lockedBit: 0, label: '0xBE · Beef', subtitle: 'b0 è bloccato, usa ROL' },
  { id: 'ef', lvNum: 12, world: 3, target: 0xef, initial: 0x86, parMoves: 4, lockedBit: 4, label: '0xEF · Final', subtitle: 'Boss: tutto insieme' },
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
