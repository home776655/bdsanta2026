/* Pure logic of Bug Invaders: levels, scoring, stars, drag movement, formation. No DOM, no canvas. */

export type BugKind = 'NullPtr' | 'RaceCond' | 'MemLeak' | 'Heisenbug';
export type PowerUpKind = 'DOUBLE' | 'TRIPLE' | 'BEAM' | 'SHIELD';

export const WORLD_W = 320;

export interface BossDef {
  hp: number;
  omega: boolean;
  y: number;
}

export interface LevelDef {
  level: number;
  title: string;
  /** Rows of the enemy grid, top to bottom. */
  rows: readonly BugKind[];
  cols: number;
  gridY: number;
  boss: BossDef | null;
}

export const LEVELS: readonly LevelDef[] = [
  { level: 1, title: 'Primi bug', rows: ['RaceCond', 'NullPtr', 'NullPtr'], cols: 6, gridY: 62, boss: null },
  { level: 2, title: 'Memoria e fantasmi', rows: ['MemLeak', 'Heisenbug', 'RaceCond', 'NullPtr'], cols: 6, gridY: 60, boss: null },
  { level: 3, title: 'Boss: Legacy Monolith', rows: [], cols: 0, gridY: 0, boss: { hp: 90, omega: false, y: 78 } },
  { level: 4, title: 'Incidente in produzione', rows: ['Heisenbug', 'MemLeak', 'RaceCond', 'NullPtr'], cols: 7, gridY: 60, boss: null },
  { level: 5, title: 'Monolith Omega', rows: ['RaceCond'], cols: 5, gridY: 150, boss: { hp: 150, omega: true, y: 80 } },
];

export const BUG_INFO: Record<BugKind, { label: string; value: number; blurb: string }> = {
  NullPtr: { label: 'NullPtr', value: 10, blurb: 'puntatore nel vuoto: 0x0 e arrivederci' },
  RaceCond: { label: 'RaceCond', value: 15, blurb: 'due thread, un lucchetto, zero ordine' },
  MemLeak: { label: 'MemLeak', value: 25, blurb: 'perde byte ovunque e ingrassa col tempo' },
  Heisenbug: { label: 'Heisenbug', value: 20, blurb: 'sparisce appena lo guardi' },
};

export const BOSS_VALUE = 500;
export const MINION_VALUE = 10;
export const LIFE_BONUS = 50;

export function levelDef(level: number): LevelDef {
  return LEVELS[Math.max(0, Math.min(LEVELS.length - 1, level - 1))];
}

export function bugHp(kind: BugKind, level: number): number {
  const base = level >= 2 ? 2 : 1;
  if (kind === 'MemLeak') return base + 1;
  if (kind === 'Heisenbug' && level >= 4) return base + 1;
  return base;
}

export interface Slot {
  kind: BugKind;
  x: number;
  y: number;
  hp: number;
  row: number;
  col: number;
}

export const GRID_MARGIN = 26;

/** Formation slots of a level (world coordinates). */
export function formationSlots(level: number, rowGap = 29): Slot[] {
  const def = levelDef(level);
  const slots: Slot[] = [];
  if (def.cols <= 0) return slots;
  const span = WORLD_W - 2 * GRID_MARGIN;
  const step = def.cols > 1 ? span / (def.cols - 1) : 0;
  def.rows.forEach((kind, r) => {
    for (let c = 0; c < def.cols; c += 1) {
      slots.push({ kind, x: GRID_MARGIN + c * step, y: def.gridY + r * rowGap, hp: bugHp(kind, level), row: r, col: c });
    }
  });
  return slots;
}

/** Score of a level if every bug and the boss are destroyed, without combo. */
export function parScore(level: number): number {
  const def = levelDef(level);
  let total = formationSlots(level).reduce((sum, s) => sum + BUG_INFO[s.kind].value, 0);
  if (def.boss) total += BOSS_VALUE;
  return total;
}

export function livesForLevel(level: number): number {
  return levelDef(level).boss ? 4 : 3;
}

/** Combo multiplier from the kill streak: x1, x2 from 4 kills, x3 from 9. */
export function comboMultiplier(streak: number): number {
  if (streak >= 9) return 3;
  if (streak >= 4) return 2;
  return 1;
}

export const STAR_FACTORS: readonly [number, number] = [2.5, 1.9];

/** 3 stars at 2.5x the par score (combos make it reachable), 2 stars at 1.9x, else 1. The score includes the life bonus. */
export function starsFromScore(level: number, score: number): 1 | 2 | 3 {
  const par = parScore(level);
  if (score >= par * STAR_FACTORS[0]) return 3;
  if (score >= par * STAR_FACTORS[1]) return 2;
  return 1;
}

export interface BestRecord {
  score: number;
  stars: number;
}

/** Higher score is better. */
export function mergeBestScore(
  prev: BestRecord | undefined,
  score: number,
  stars: number,
): { record: BestRecord; newBest: boolean } {
  if (!prev || score > prev.score) {
    return { record: { score, stars: Math.max(stars, prev?.stars ?? 0) }, newBest: true };
  }
  return { record: { score: prev.score, stars: Math.max(stars, prev.stars) }, newBest: false };
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** Relative drag: the ship moves by the finger delta times `gain`, clamped to the bounds. */
export function applyDrag(
  pos: { x: number; y: number },
  dxWorld: number,
  dyWorld: number,
  gain: number,
  b: Bounds,
): { x: number; y: number } {
  return { x: clamp(pos.x + dxWorld * gain, b.minX, b.maxX), y: clamp(pos.y + dyWorld * gain, b.minY, b.maxY) };
}

/** Ship zone: lower part of the field, with room for the thumb. */
export function shipBounds(worldH: number): Bounds {
  return { minX: 16, maxX: WORLD_W - 16, minY: Math.round(worldH * 0.58), maxY: worldH - 40 };
}

export interface FormationState {
  fx: number;
  fy: number;
  dir: 1 | -1;
}

/** One step of the marching formation: bounce on the walls, step down, cap the descent. */
export function stepFormation(
  st: FormationState,
  minBase: number,
  maxBase: number,
  speed: number,
  dt: number,
  maxFy: number,
  margin = 18,
): FormationState {
  let { fx, fy, dir } = st;
  fx += dir * speed * dt;
  if (dir > 0 && maxBase + fx > WORLD_W - margin) {
    fx = WORLD_W - margin - maxBase;
    dir = -1;
    fy = Math.min(maxFy, fy + 8);
  } else if (dir < 0 && minBase + fx < margin) {
    fx = margin - minBase;
    dir = 1;
    fy = Math.min(maxFy, fy + 8);
  }
  return { fx, fy, dir };
}

/** Marching speed grows as the formation thins out. */
export function formationSpeed(level: number, alive: number, total: number): number {
  const base = 20 + level * 4;
  const thin = total > 0 ? 1 - alive / total : 0;
  return base * (1 + thin * 1.1);
}

/** Seconds between enemy shots. */
export function enemyFireInterval(level: number): number {
  return Math.max(0.5, 1.35 - level * 0.14);
}

/** Power-up drop: 7% per kill, guaranteed after 14 kills without a drop. */
export function shouldDropPowerUp(rnd: number, killsSinceDrop: number): boolean {
  return killsSinceDrop >= 14 || rnd < 0.07;
}

export const POWERUP_TOAST: Record<PowerUpKind, string> = {
  DOUBLE: 'DOPPIO PATCH',
  TRIPLE: 'TRIPLO FAN',
  BEAM: 'RAGGIO!',
  SHIELD: 'SCUDO x2',
};

export const POWERUP_SECONDS = 10;
export const POWERUP_KINDS: readonly PowerUpKind[] = ['DOUBLE', 'TRIPLE', 'BEAM', 'SHIELD'];

export function pickPowerUp(rnd: number): PowerUpKind {
  return POWERUP_KINDS[Math.min(POWERUP_KINDS.length - 1, Math.floor(rnd * POWERUP_KINDS.length))];
}

/** Seconds between player shots by weapon. */
export function fireInterval(weapon: 'SINGLE' | PowerUpKind): number {
  if (weapon === 'TRIPLE') return 0.22;
  if (weapon === 'BEAM') return 0.3;
  return 0.21;
}

/** World height from the box aspect, clamped so the field is never too stubby or too tall. */
export function worldHeightFor(boxW: number, boxH: number): number {
  if (boxW <= 0 || boxH <= 0) return 480;
  return clamp(Math.round((WORLD_W * boxH) / boxW), 380, 640);
}
