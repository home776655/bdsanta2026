/* Pure logic of Bug Invaders: levels, scoring, stars, drag movement, formation. No DOM, no canvas. */

export type BugKind = 'NullPtr' | 'RaceCond' | 'MemLeak' | 'Heisenbug';
export type PowerUpKind = 'DOUBLE' | 'TRIPLE' | 'BEAM' | 'SHIELD';

export const WORLD_W = 320;

export type BossKind = 'monolith' | 'siren' | 'omega';

export interface BossDef {
  hp: number;
  kind: BossKind;
  y: number;
}

/** Shape of a wave: which cells of the rows x cols grid hold a bug. */
export type Pattern = 'grid' | 'vee' | 'diamond' | 'checker' | 'columns';

export interface WaveDef {
  pattern: Pattern;
  cols: number;
  /** Rows of the wave, top to bottom. */
  rows: readonly BugKind[];
}

export interface LevelDef {
  level: number;
  title: string;
  waves: readonly WaveDef[];
  gridY: number;
  /** The boss (or mini-boss) comes in after the last wave. */
  boss: BossDef | null;
}

const wv = (pattern: Pattern, cols: number, ...rows: BugKind[]): WaveDef => ({ pattern, cols, rows });

export const LEVELS: readonly LevelDef[] = [
  {
    level: 1, title: 'Primi bug', gridY: 62, boss: null,
    waves: [
      wv('grid', 6, 'NullPtr', 'NullPtr', 'NullPtr'),
      wv('vee', 7, 'RaceCond', 'NullPtr', 'NullPtr', 'NullPtr'),
      wv('grid', 7, 'RaceCond', 'NullPtr', 'NullPtr', 'NullPtr'),
      wv('diamond', 7, 'NullPtr', 'RaceCond', 'RaceCond', 'NullPtr'),
      wv('grid', 7, 'RaceCond', 'NullPtr', 'NullPtr', 'NullPtr'),
      wv('grid', 7, 'RaceCond', 'RaceCond', 'NullPtr', 'NullPtr'),
    ],
  },
  {
    level: 2, title: 'Memoria e fantasmi', gridY: 60, boss: null,
    waves: [
      wv('grid', 6, 'MemLeak', 'Heisenbug', 'RaceCond', 'NullPtr'),
      wv('vee', 7, 'Heisenbug', 'RaceCond', 'MemLeak', 'NullPtr'),
      wv('diamond', 7, 'RaceCond', 'MemLeak', 'Heisenbug', 'NullPtr'),
      wv('grid', 7, 'MemLeak', 'Heisenbug', 'RaceCond', 'NullPtr'),
    ],
  },
  {
    level: 3, title: 'Boss: Legacy Monolith', gridY: 60, boss: { hp: 130, kind: 'monolith', y: 78 },
    waves: [
      wv('grid', 6, 'RaceCond', 'MemLeak', 'NullPtr'),
      wv('vee', 7, 'MemLeak', 'RaceCond', 'Heisenbug', 'NullPtr'),
      wv('diamond', 7, 'Heisenbug', 'MemLeak', 'RaceCond', 'NullPtr'),
    ],
  },
  {
    level: 4, title: 'Incidente in produzione', gridY: 60, boss: { hp: 120, kind: 'siren', y: 80 },
    waves: [
      wv('grid', 7, 'Heisenbug', 'MemLeak', 'RaceCond', 'NullPtr'),
      wv('checker', 7, 'Heisenbug', 'MemLeak', 'RaceCond', 'NullPtr'),
      wv('diamond', 7, 'MemLeak', 'Heisenbug', 'RaceCond', 'NullPtr'),
    ],
  },
  {
    level: 5, title: 'Monolith Omega', gridY: 60, boss: { hp: 240, kind: 'omega', y: 80 },
    waves: [
      wv('grid', 7, 'Heisenbug', 'MemLeak', 'RaceCond', 'RaceCond'),
      wv('vee', 7, 'MemLeak', 'Heisenbug', 'RaceCond', 'RaceCond'),
    ],
  },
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

/** True when the cell (r, c) of a wave holds a bug. */
export function patternCell(p: Pattern, r: number, c: number, rows: number, cols: number): boolean {
  const mid = (cols - 1) / 2;
  const d = Math.abs(c - mid);
  switch (p) {
    case 'vee': return d >= rows - 2 - r - 0.01 && d <= rows - 1 - r + 0.01 + (cols > 2 * rows ? 1 : 0);
    case 'diamond': return d <= 1 + 2 * Math.min(r, rows - 1 - r) + 0.01;
    case 'checker': return (r + c) % 2 === 0;
    case 'columns': return c % 2 === 0;
    default: return true;
  }
}

/** Formation slots of one wave of a level (world coordinates). */
export function formationSlots(level: number, wave = 0, rowGap = 29): Slot[] {
  const def = levelDef(level);
  const w = def.waves[wave];
  const slots: Slot[] = [];
  if (!w) return slots;
  const span = WORLD_W - 2 * GRID_MARGIN;
  const step = w.cols > 1 ? span / (w.cols - 1) : 0;
  w.rows.forEach((kind, r) => {
    for (let c = 0; c < w.cols; c += 1) {
      if (!patternCell(w.pattern, r, c, w.rows.length, w.cols)) continue;
      slots.push({ kind, x: GRID_MARGIN + c * step, y: def.gridY + r * rowGap, hp: bugHp(kind, level), row: r, col: c });
    }
  });
  return slots;
}

/** Every bug of every wave of a level. */
export function allSlots(level: number): Slot[] {
  return levelDef(level).waves.flatMap((_, i) => formationSlots(level, i));
}

/** Good player model: effective hits per second on bugs and on the boss, and the dead time around a wave. */
export const GOOD_PLAYER = { bugHits: 2.6, bossHits: 3.6, waveGap: 2.4, bossEntry: 2.5, endDelay: 1.4 };

/** Estimated seconds of a level for a good player (hp to chew through / hit rate + fixed dead time). */
export function estimateLevelSeconds(level: number): number {
  const def = levelDef(level);
  let t = GOOD_PLAYER.endDelay;
  for (let i = 0; i < def.waves.length; i += 1) {
    const hp = formationSlots(level, i).reduce((n, s) => n + s.hp, 0);
    t += hp / GOOD_PLAYER.bugHits + GOOD_PLAYER.waveGap;
  }
  if (def.boss) t += GOOD_PLAYER.bossEntry + def.boss.hp / GOOD_PLAYER.bossHits;
  return t;
}

/** Score of a level if every bug and the boss are destroyed, without combo. */
export function parScore(level: number): number {
  const def = levelDef(level);
  let total = allSlots(level).reduce((sum, s) => sum + BUG_INFO[s.kind].value, 0);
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
