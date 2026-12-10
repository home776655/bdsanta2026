/* Headless simulation of one Arkanoid level with a good player, to measure level durations. */
import {
  WORLD_W,
  ballSpeedForLevel,
  brickMotion,
  buildLevel,
  circleCircleHit,
  circleRectHit,
  normalizeVelocity,
  paddleBounce,
  LASER_COOLDOWN,
  randomPowerUp,
  shouldDropCapsule,
  reflect,
} from './arkanoidLogic';

export interface SimResult {
  seconds: number;
  cleared: boolean;
  hits: number;
}

export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

interface SBall {
  x: number;
  y: number;
  vx: number;
  vy: number;
  pierced: Map<number, number>;
}

/**
 * Plays a level like a good player: the paddle always catches the ball and aims at a random offset
 * (|offset| <= aim), catches every capsule, and loses extra balls 20% of the time. Power-ups use the game
 * rules (12% drop, one at a time, multi-ball, laser 7 s, pierce 6 s). Returns the time to clear, capped at maxSec.
 */
export function simulateLevel(level: number, seed = 1, aim = 0.75, powerUps = true, H = 640, maxSec = 600): SimResult {
  const rand = rng(seed);
  const bricks = buildLevel(level).map((b, i) => ({ ...b, id: i + 1, ox: b.x, oy: b.y, maxHp: b.hp }));
  const R = 6;
  const PY = H - 42;
  const spd = ballSpeedForLevel(level);
  const v0 = paddleBounce((rand() - 0.5) * 0.7, spd);
  let balls: SBall[] = [{ x: WORLD_W / 2, y: PY - 20, vx: v0.vx, vy: v0.vy, pierced: new Map() }];
  const caps: number[] = [];
  const dt = 1 / 120;
  let t = 1.5;
  let hits = 0;
  let fine = 0;
  let laser = 0;
  let laserCd = 0;
  const alive = () => bricks.filter((b) => b.hp > 0);
  const pos = (b: (typeof bricks)[number]) => {
    const m = brickMotion(b.move, t);
    return { bx: b.ox + m.dx, by: b.oy + m.dy };
  };
  const damage = (b: (typeof bricks)[number], d: number) => {
    b.hp -= d;
    hits += 1;
    if (b.hp <= 0 && b.kind !== 'Core' && powerUps && shouldDropCapsule(rand(), caps.length, (fine > 0 ? 1 : 0) + (laser > 0 ? 1 : 0))) caps.push(PY - (b.oy + b.h / 2));
  };
  while (t < maxSec) {
    t += dt;
    fine = Math.max(0, fine - dt);
    laser = Math.max(0, laser - dt);
    laserCd = Math.max(0, laserCd - dt);
    for (let i = caps.length - 1; i >= 0; i -= 1) {
      caps[i] -= 175 * dt;
      if (caps[i] <= 0) {
        caps.splice(i, 1);
        const k = randomPowerUp(rand());
        if (k === 'TEMP 0.1') laser = 7;
        else if (k === 'FINE-TUNE') fine = 6;
        else if (k === 'MULTI-AGENT') {
          const ref = balls[0];
          while (balls.length < 3) {
            const d = balls.length === 1 ? -1 : 1;
            const n = normalizeVelocity(ref.vx + d * 90, ref.vy, spd);
            balls.push({ x: ref.x, y: ref.y, vx: n.vx, vy: n.vy, pierced: new Map() });
          }
        }
      }
    }
    if (laser > 0 && laserCd <= 0) {
      laserCd = LASER_COOLDOWN;
      for (let k = 0; k < 2; k += 1) {
        const lx = 20 + rand() * (WORLD_W - 40);
        let best: (typeof bricks)[number] | null = null;
        let by = -1;
        for (const b of alive()) {
          const p = pos(b);
          if (lx >= p.bx && lx <= p.bx + b.w && p.by + b.h > by) {
            best = b;
            by = p.by + b.h;
          }
        }
        if (best) damage(best, 1);
      }
    }
    const next: SBall[] = [];
    for (const ball of balls) {
      for (const [id, cd] of ball.pierced) {
        if (cd - dt <= 0) ball.pierced.delete(id);
        else ball.pierced.set(id, cd - dt);
      }
      let lost = false;
      const steps = Math.max(1, Math.ceil((Math.hypot(ball.vx, ball.vy) * dt) / 3));
      const sdt = dt / steps;
      for (let st = 0; st < steps; st += 1) {
        ball.x += ball.vx * sdt;
        ball.y += ball.vy * sdt;
        if (ball.x - R < 4) { ball.x = 4 + R; ball.vx = Math.abs(ball.vx); }
        else if (ball.x + R > WORLD_W - 4) { ball.x = WORLD_W - 4 - R; ball.vx = -Math.abs(ball.vx); }
        if (ball.y - R < 6) { ball.y = 6 + R; ball.vy = Math.abs(ball.vy); }
        if (ball.vy > 0 && ball.y + R >= PY - 8) {
          if (balls.length > 1 && rand() < 0.2) {
            lost = true;
            break;
          }
          const v = paddleBounce((rand() * 2 - 1) * aim, spd);
          ball.vx = v.vx;
          ball.vy = v.vy;
          ball.y = PY - 8 - R - 0.5;
        }
        for (const b of bricks) {
          if (b.hp <= 0) continue;
          if (fine > 0 && ball.pierced.has(b.id)) continue;
          const { bx, by } = pos(b);
          const h =
            b.kind === 'Core'
              ? circleCircleHit(ball.x, ball.y, R, bx + b.w / 2, by + b.h / 2, b.w / 2 - 1)
              : circleRectHit(ball.x, ball.y, R, bx, by, b.w, b.h);
          if (!h) continue;
          damage(b, fine > 0 ? 2 : 1);
          if (fine > 0) ball.pierced.set(b.id, 0.25);
          else {
            const r = reflect(ball.vx, ball.vy, h.nx, h.ny);
            const n = normalizeVelocity(r.vx, r.vy, spd);
            ball.vx = n.vx;
            ball.vy = n.vy;
            ball.x += h.nx * (h.depth + 0.1);
            ball.y += h.ny * (h.depth + 0.1);
            break;
          }
        }
      }
      if (!lost) next.push(ball);
    }
    balls = next;
    if (balls.length === 0) balls = [{ x: WORLD_W / 2, y: PY - 20, vx: 0, vy: -spd, pierced: new Map() }];
    if (bricks.every((b) => b.hp <= 0)) return { seconds: t, cleared: true, hits };
  }
  return { seconds: t, cleared: false, hits };
}

export function medianDuration(level: number, runs = 9, aim = 0.75, powerUps = true): number {
  const xs: number[] = [];
  for (let i = 0; i < runs; i += 1) xs.push(simulateLevel(level, 11 + i * 7, aim, powerUps).seconds);
  xs.sort((a, b) => a - b);
  return xs[Math.floor(xs.length / 2)];
}
