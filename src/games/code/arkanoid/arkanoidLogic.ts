/* Pure logic of Prompt Arkanoid: levels, collisions, paddle bounce, auto-launch, stars, lives. */

export type BrickKind = 'Allucinazione' | 'Bias' | 'Over-Hype' | 'Token' | 'Core';
export type PowerUpKind = 'RAG' | 'MULTI-AGENT' | 'TEMP 0.1' | 'FINE-TUNE';

export const WORLD_W = 360;
export const LEVEL_COUNT = 5;
export const START_LIVES = 3;
export const MAX_LIVES = 5;
export const AUTO_LAUNCH_SEC = 1.5;
export const TAP_MAX_MOVE_PX = 8;
export const TAP_MAX_MS = 500;

export interface BrickSpec {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: BrickKind;
  hp: number;
  /** Optional sinusoidal motion: amplitude (world px), period (s), phase (rad). */
  move?: BrickMove;
}

export interface BrickMove {
  ax: number;
  ay?: number;
  period: number;
  phase?: number;
}

/** Offset of a moving brick at time t (0 when it does not move). */
export function brickMotion(move: BrickMove | undefined, t: number): { dx: number; dy: number } {
  if (!move) return { dx: 0, dy: 0 };
  const a = (t / move.period) * Math.PI * 2 + (move.phase ?? 0);
  return { dx: Math.sin(a) * move.ax, dy: Math.cos(a) * (move.ay ?? 0) };
}

export const LEVEL_NAMES: readonly string[] = [
  'Lv.1 Context Wall',
  'Lv.2 Bias Pyramid',
  'Lv.3 Over-Hype Tunnel',
  'Lv.4 Token Grid',
  'Lv.5 Hallucination Core',
];

/** Seconds to clear a level: [3 stars if <=, 2 stars if <=]. Else 1 star. */
export const STAR_TIMES_SEC: readonly (readonly [number, number])[] = [
  [75, 120],
  [100, 150],
  [115, 165],
  [125, 180],
  [140, 200],
];

export function starsForLevel(level: number, seconds: number, livesLost: number): 1 | 2 | 3 {
  const i = Math.max(0, Math.min(STAR_TIMES_SEC.length - 1, level - 1));
  const [t3, t2] = STAR_TIMES_SEC[i];
  let stars: 1 | 2 | 3 = seconds <= t3 ? 3 : seconds <= t2 ? 2 : 1;
  if (livesLost >= 2 && stars === 3) stars = 2;
  return stars;
}

export function livesAfterClear(lives: number): number {
  return Math.min(MAX_LIVES, lives + 1);
}

export function buildLevel(level: number): BrickSpec[] {
  const out: BrickSpec[] = [];
  const W = WORLD_W;
  const add = (x: number, y: number, w: number, h: number, kind: BrickKind, hp: number, move?: BrickMove) =>
    out.push(move ? { x, y, w, h, kind, hp, move } : { x, y, w, h, kind, hp });
  const Y0 = 62;

  if (level <= 1) {
    // 7 rows of single-hit tiles: a gentle first wall that still lasts about a minute.
    const kinds: BrickKind[] = ['Bias', 'Allucinazione', 'Over-Hype', 'Token', 'Allucinazione', 'Over-Hype', 'Bias'];
    const cols = 6;
    const padX = 14;
    const gap = 6;
    const bw = (W - padX * 2 - gap * (cols - 1)) / cols;
    for (let r = 0; r < kinds.length; r += 1) {
      for (let c = 0; c < cols; c += 1) add(padX + c * (bw + gap), Y0 + r * 28, bw, 22, kinds[r], 1);
    }
  } else if (level === 2) {
    const counts = [1, 3, 5, 7, 7, 7, 5, 3];
    const bw = 40;
    const gap = 6;
    counts.forEach((count, r) => {
      const totalW = count * bw + (count - 1) * gap;
      const sx = (W - totalW) / 2;
      for (let c = 0; c < count; c += 1) {
        const edge = c === 0 || c === count - 1 || r === 0;
        const kind: BrickKind = edge ? 'Bias' : r % 2 === 0 ? 'Allucinazione' : 'Over-Hype';
        add(sx + c * (bw + gap), Y0 + r * 28, bw, 22, kind, edge || r === 3 || r === 4 ? 2 : 1);
      }
    });
  } else if (level === 3) {
    const cols = 6;
    const padX = 14;
    const gap = 6;
    const bw = (W - padX * 2 - gap * (cols - 1)) / cols;
    for (let r = 0; r < 8; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        if (r >= 2 && r <= 5 && (c === 2 || c === 3)) continue;
        const armored = r === 0 || r === 7 || c === 0 || c === cols - 1;
        const kind: BrickKind = r === 0 || r === 7 ? 'Over-Hype' : c === 0 || c === cols - 1 ? 'Bias' : 'Allucinazione';
        add(padX + c * (bw + gap), Y0 + r * 28, bw, 22, kind, armored ? 2 : 1);
      }
    }
  } else if (level === 4) {
    // Token grid: checkerboard, tougher rows, and two lanes that slide sideways (all bricks of a lane move together).
    const cols = 7;
    const rows = 9;
    const padX = 16;
    const gap = 5;
    const bw = (W - padX * 2 - gap * (cols - 1)) / cols;
    const kinds: BrickKind[] = ['Token', 'Over-Hype', 'Bias', 'Allucinazione'];
    for (let r = 0; r < rows; r += 1) {
      const lane = r === 3 || r === 6;
      for (let c = 0; c < cols; c += 1) {
        if (!lane && (r + c) % 2 === 1 && r > 0 && r < rows - 1) continue;
        const hp = lane ? 2 : r <= 2 || r >= rows - 4 || (r === 4 && c % 2 === 0) ? 2 : 1;
        add(padX + c * (bw + gap), Y0 + r * 26, bw, 20, lane ? 'Token' : kinds[(r + c) % kinds.length], hp,
          lane ? { ax: 11, period: 5.2, phase: r === 3 ? 0 : Math.PI } : undefined);
      }
    }
  } else {
    add(W / 2 - 34, Y0 + 82, 68, 68, 'Core', 16);
    for (let i = 0; i < 5; i += 1) add(9 + i * 70, Y0, 62, 22, i % 2 ? 'Over-Hype' : 'Bias', 3);
    const sideY = [Y0 + 38, Y0 + 66, Y0 + 94, Y0 + 122];
    sideY.forEach((y, i) => {
      const kind: BrickKind = i % 2 ? 'Token' : 'Allucinazione';
      add(14, y, 52, 22, kind, 3);
      add(W - 14 - 52, y, 52, 22, kind, 3);
    });
    add(80, Y0 + 90, 48, 22, 'Bias', 2);
    add(W - 80 - 48, Y0 + 90, 48, 22, 'Bias', 2);
    for (let i = 0; i < 5; i += 1) add(9 + i * 70, Y0 + 166, 62, 22, i % 2 ? 'Token' : 'Allucinazione', 3);
    for (let i = 0; i < 5; i += 1) add(9 + i * 70, Y0 + 194, 62, 22, i % 2 ? 'Bias' : 'Over-Hype', 2, { ax: 5, period: 4.2, phase: i * 0.0 });
  }
  return out;
}

export function ballSpeedForLevel(level: number): number {
  return 300 + (level - 1) * 18;
}

export interface Hit {
  nx: number;
  ny: number;
  depth: number;
}

/** Circle vs axis-aligned rect. Returns the outward normal and penetration, or null. */
export function circleRectHit(
  cx: number,
  cy: number,
  r: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
): Hit | null {
  const px = Math.max(rx, Math.min(cx, rx + rw));
  const py = Math.max(ry, Math.min(cy, ry + rh));
  const dx = cx - px;
  const dy = cy - py;
  const d2 = dx * dx + dy * dy;
  if (d2 > r * r) return null;
  if (d2 > 1e-9) {
    const d = Math.sqrt(d2);
    // Use the dominant axis so flat faces give clean reflections.
    if (Math.abs(dx) > Math.abs(dy)) return { nx: Math.sign(dx), ny: 0, depth: r - d };
    return { nx: 0, ny: Math.sign(dy), depth: r - d };
  }
  // Center inside the rect: push out along the shortest side.
  const left = cx - rx;
  const right = rx + rw - cx;
  const top = cy - ry;
  const bottom = ry + rh - cy;
  const m = Math.min(left, right, top, bottom);
  if (m === top) return { nx: 0, ny: -1, depth: r + top };
  if (m === bottom) return { nx: 0, ny: 1, depth: r + bottom };
  if (m === left) return { nx: -1, ny: 0, depth: r + left };
  return { nx: 1, ny: 0, depth: r + right };
}

/** Circle vs circle (boss core). Normal points from the core to the ball. */
export function circleCircleHit(
  cx: number,
  cy: number,
  r: number,
  ox: number,
  oy: number,
  or: number,
): Hit | null {
  const dx = cx - ox;
  const dy = cy - oy;
  const d = Math.hypot(dx, dy);
  if (d > r + or) return null;
  if (d < 1e-6) return { nx: 0, ny: -1, depth: r + or };
  return { nx: dx / d, ny: dy / d, depth: r + or - d };
}

/** Reflect velocity on a normal, only when moving into the surface. */
export function reflect(vx: number, vy: number, nx: number, ny: number): { vx: number; vy: number } {
  const dot = vx * nx + vy * ny;
  if (dot >= 0) return { vx, vy };
  return { vx: vx - 2 * dot * nx, vy: vy - 2 * dot * ny };
}

/** Keeps the speed constant and the ball away from near-horizontal travel. */
export function normalizeVelocity(
  vx: number,
  vy: number,
  speed: number,
  minVertical = 0.32,
): { vx: number; vy: number } {
  const len = Math.hypot(vx, vy) || 1;
  let ux = vx / len;
  let uy = vy / len;
  if (Math.abs(uy) < minVertical) {
    uy = (uy >= 0 ? 1 : -1) * minVertical;
    ux = (ux >= 0 ? 1 : -1) * Math.sqrt(1 - uy * uy);
  }
  return { vx: ux * speed, vy: uy * speed };
}

/** Outgoing velocity after a paddle hit: offset -1..1 along the paddle, max 58 degrees. */
export function paddleBounce(offset: number, speed: number): { vx: number; vy: number } {
  const o = Math.max(-1, Math.min(1, offset));
  const a = o * (Math.PI * 0.32);
  return { vx: Math.sin(a) * speed, vy: -Math.cos(a) * speed };
}

/** Relative drag: moves the paddle by the finger delta, clamped inside the field. */
export function dragPaddle(paddleX: number, dxWorld: number, paddleW: number, worldW = WORLD_W): number {
  const half = paddleW / 2 + 4;
  return Math.max(half, Math.min(worldW - half, paddleX + dxWorld));
}

export function stepDockTimer(
  timer: number,
  docked: boolean,
  dt: number,
  limit = AUTO_LAUNCH_SEC,
): { timer: number; launch: boolean } {
  if (!docked) return { timer: 0, launch: false };
  const t = timer + dt;
  if (t >= limit) return { timer: 0, launch: true };
  return { timer: t, launch: false };
}

/** A pointer gesture is a tap (launch) when it barely moved and was short. */
export function isTap(movedPx: number, durationMs: number): boolean {
  return movedPx <= TAP_MAX_MOVE_PX && durationMs <= TAP_MAX_MS;
}

/** Crack stage of a brick: 0 intact, 1 cracked, 2 heavily cracked. */
export function crackStage(hp: number, maxHp: number): number {
  if (maxHp <= 1 || hp >= maxHp) return 0;
  const lost = (maxHp - hp) / maxHp;
  return lost >= 0.6 ? 2 : 1;
}

export const POWERUP_DROP = 0.12;
export const LASER_COOLDOWN = 0.34;

/** A broken brick drops a capsule rarely, never while another capsule falls or a power-up is active. */
export function shouldDropCapsule(rand: number, capsOnScreen: number, activeBoosts: number): boolean {
  return capsOnScreen === 0 && activeBoosts === 0 && rand < POWERUP_DROP;
}

export function randomPowerUp(rand: number): PowerUpKind {
  const kinds: PowerUpKind[] = ['RAG', 'MULTI-AGENT', 'TEMP 0.1', 'FINE-TUNE'];
  return kinds[Math.min(kinds.length - 1, Math.floor(rand * kinds.length))];
}

export interface BestScore {
  score: number;
}

export function mergeBestScore(prev: number | undefined, score: number): { best: number; newBest: boolean } {
  if (prev === undefined || score > prev) return { best: score, newBest: true };
  return { best: prev, newBest: false };
}
