import {
  clamp,
  lerp,
  getMillerTargetSpec,
  type MillerItem3D,
  type SimState,
  type SimInput,
  type SimEvent,
} from '../gargantuaSim';
import { spawnParticleBurst, enterWinningCinematic } from './common';

/** Global pace of the climb: L1 lasts 60-80 s for a normal player (burning about half of the time), L2/L3 longer. */
export const MILLER_PACE = 0.22;
/** Share of fuel cells among spawned items: fewer cells (more debris) as the level rises. */
const FUEL_SHARE = [0.52, 0.46, 0.4] as const;

export function updateMiller(
  sim: SimState,
  input: SimInput,
  dt: number,
  events: SimEvent[],
): void {
  const spec = getMillerTargetSpec(sim.level);
  sim.m2GraceTimer = Math.max(0, sim.m2GraceTimer - dt);
  sim.m2Invuln = Math.max(0, sim.m2Invuln - dt);
  sim.m2EarthYears += dt * 3.1;
  sim.m2Burning = input.actionA;

  const pace = MILLER_PACE;
  const gravity = sim.m2GraceTimer > 0 ? 5.2 : spec.gravity;

  if (input.actionA) {
    const burnRate = sim.m2Staged ? 6.4 : 10.6;
    const hasFuel = sim.m2Fuel > 0;
    sim.m2Fuel = Math.max(0, sim.m2Fuel - burnRate * dt);
    const upPower = hasFuel ? (sim.m2Staged ? 30.5 : 22.8) : 14.5;
    sim.m2Vy += upPower * dt;
    sim.m2Progress += (sim.m2Staged ? 9.6 : 5.4) * spec.progressMult * pace * dt;
    sim.m2WaveDistance = clamp(sim.m2WaveDistance + (sim.m2Staged ? 3.8 : 2.1) * dt, 0, 26);

    if (Math.random() < 0.78) {
      sim.particles.push({
        x: sim.m2X + (Math.random() - 0.5) * 0.45,
        y: sim.m2Y - 0.15,
        z: 1.5,
        vx: (Math.random() - 0.5) * 1.4,
        vy: -1.4 + (Math.random() - 0.5) * 0.8,
        vz: 7.5 + Math.random() * 4.5,
        life: 0.34 + Math.random() * 0.2,
        maxLife: 0.54,
        size: sim.m2Staged ? 0.24 : 0.3,
        color: sim.m2Staged || sim.m2Progress > 60 ? 0x00e6ff : 0xe2e8f0,
      });
    }
  } else {
    sim.m2Progress += (sim.m2Staged ? 2.4 : 1.35) * spec.progressMult * pace * dt;
    if (sim.m2GraceTimer <= 0) {
      sim.m2WaveDistance = clamp(
        sim.m2WaveDistance - (2.6 - spec.wavePushBias * 0.4) * dt,
        0,
        26,
      );
    }
  }

  if (input.justPressedB && !sim.m2Staged) {
    if (sim.m2Fuel > 50) {
      events.push({ type: 'point', text: 'FUEL > 50% · ATTENDI', color: '#F6E29C' });
    } else {
      sim.m2Staged = true;
      sim.m2Fuel = Math.min(100, sim.m2Fuel + 26);
      sim.m2Vy += 5.4;
      sim.m2Progress += 7 * pace;
      sim.m2WaveDistance = clamp(sim.m2WaveDistance + 5.2, 0, 26);
      sim.m2StageDrop = {
        x: sim.m2X,
        y: sim.m2Y - 0.35,
        z: 1.1,
        vx: (Math.random() - 0.5) * 1.5,
        vy: -2.0,
        vz: 5.5,
        rx: 0,
        rz: 0,
        active: true,
      };
      spawnParticleBurst(sim, sim.m2X, sim.m2Y, 1.2, 0x00e6ff, 18, 6);
      events.push({ type: 'powerup', text: 'STAGE 1 SGANCIATO! Δv ×2', color: '#00E6FF' });
    }
  }

  const latAcc = sim.m2Staged ? 34 : 27;
  sim.m2Vx += input.x * latAcc * dt;
  sim.m2Vy -= input.y * 10.5 * dt;
  sim.m2Vy -= gravity * dt;

  sim.m2Vx *= Math.exp(-3.2 * dt);
  sim.m2Vy *= Math.exp(-1.55 * dt);

  sim.m2X = clamp(sim.m2X + sim.m2Vx * dt, -8.2, 8.2);
  sim.m2Y += sim.m2Vy * dt;

  sim.m2Roll = lerp(sim.m2Roll, clamp(-sim.m2Vx * 0.065, -0.62, 0.62), Math.min(1, dt * 10));
  sim.m2Pitch = lerp(sim.m2Pitch, clamp(sim.m2Vy * 0.05, -0.45, 0.58), Math.min(1, dt * 8));

  if (sim.m2Y < 1.05) {
    sim.m2Y = 1.05;
    sim.m2Vy = Math.max(sim.m2Vy, 2.8);
    if (sim.m2Progress < 35 && Math.random() < 0.65) {
      spawnParticleBurst(sim, sim.m2X, 0.25, 0.5, 0xbae6fd, 3, 3.5);
    }
  }
  if (sim.m2Y > 8.4) {
    sim.m2Y = 8.4;
    sim.m2Vy = Math.min(0, sim.m2Vy);
  }

  if (sim.m2StageDrop && sim.m2StageDrop.active) {
    sim.m2StageDrop.vy -= 9.8 * dt;
    sim.m2StageDrop.x += sim.m2StageDrop.vx * dt;
    sim.m2StageDrop.y += sim.m2StageDrop.vy * dt;
    sim.m2StageDrop.z += sim.m2StageDrop.vz * dt;
    sim.m2StageDrop.rx += 3.2 * dt;
    sim.m2StageDrop.rz += 2.4 * dt;
    if (sim.m2StageDrop.y < -1 || sim.m2StageDrop.z > 14) {
      sim.m2StageDrop.active = false;
    }
  }

  if (sim.m2WaveDistance <= 1.25 && sim.m2GraceTimer <= 0) {
    if (sim.m2Invuln <= 0) {
      sim.m2Hull -= 1;
      sim.m2Invuln = 1.35;
      sim.shake = 1.1;
      sim.m2Vy = 6.2;
      sim.m2WaveDistance = 9.0;
      spawnParticleBurst(sim, sim.m2X, sim.m2Y, 1.0, 0xe0f2fe, 18, 6.5);
      events.push({
        type: 'hit',
        text: sim.m2Progress > 55 ? 'TURBOLENZA! -1 SCUDO' : 'CRESTA ONDA! -1 SCUDO',
        color: '#EF4444',
      });
      if (sim.m2Hull <= 0) {
        sim.phase = 'lost';
        events.push({ type: 'fail' });
        return;
      }
    } else {
      sim.m2WaveDistance = 4.5;
    }
  }

  sim.m2SpawnTimer -= dt;
  if (sim.m2SpawnTimer <= 0) {
    sim.m2SpawnTimer = (0.68 + Math.random() * 0.42) / spec.itemSpeedMult;
    const base = FUEL_SHARE[Math.min(2, Math.max(0, sim.level - 1))] ?? 0.44;
    const fuelBias = sim.m2Fuel < 45 ? base + 0.14 : base;
    const kind: 'fuel' | 'debris' = Math.random() < fuelBias ? 'fuel' : 'debris';
    sim.nextEntityId += 1;
    sim.m2Items.push({
      id: sim.nextEntityId,
      x: (Math.random() - 0.5) * 14.5,
      y: 1.5 + Math.random() * 5.8,
      z: -56,
      vx: (Math.random() - 0.5) * 1.4,
      vy: (Math.random() - 0.5) * 0.5,
      vz: (20 + Math.random() * 8 + (sim.m2Staged ? 6 : 0)) * spec.itemSpeedMult,
      r: kind === 'fuel' ? 0.92 : 0.85 + Math.random() * 0.25,
      rx: Math.random() * Math.PI,
      ry: Math.random() * Math.PI,
      rz: Math.random() * Math.PI,
      vRot: (Math.random() - 0.5) * 4.2,
      kind,
    });
  }

  const remaining: MillerItem3D[] = [];
  for (let i = 0; i < sim.m2Items.length; i += 1) {
    const item = sim.m2Items[i];
    if (!item) continue;
    item.x += item.vx * dt;
    item.y = clamp(item.y + item.vy * dt, 1.1, 7.6);
    item.z += item.vz * dt;
    item.rx += item.vRot * dt;
    item.ry += item.vRot * 0.7 * dt;

    if (Math.abs(item.z) < 1.55) {
      const d = Math.hypot(item.x - sim.m2X, item.y - sim.m2Y);
      if (d < item.r + 1.18) {
        if (item.kind === 'fuel') {
          sim.m2Fuel = Math.min(100, sim.m2Fuel + 20);
          sim.m2Progress += 3.5 * spec.progressMult * pace;
          spawnParticleBurst(sim, item.x, item.y, item.z, 0x00e6ff, 14, 5.2);
          events.push({ type: 'point', text: 'Δv +20%', color: '#00E6FF' });
        } else if (sim.m2Invuln <= 0) {
          sim.m2Hull -= 1;
          sim.m2Invuln = 1.2;
          sim.shake = 0.95;
          spawnParticleBurst(sim, item.x, item.y, item.z, 0xd4af37, 16, 6);
          events.push({ type: 'hit', text: 'DETRITO! -1 SCUDO', color: '#EF4444' });
          if (sim.m2Hull <= 0) {
            sim.phase = 'lost';
            events.push({ type: 'fail' });
            return;
          }
        }
        continue;
      }
    }

    if (item.z < 12) {
      remaining.push(item);
    }
  }
  sim.m2Items = remaining;

  if (sim.m2Progress >= 100) {
    sim.m2Progress = 100;
    spawnParticleBurst(sim, sim.m2X, sim.m2Y, 0, 0x10b981, 26, 7.5);
    enterWinningCinematic(sim, 2.1, events);
  }
}

