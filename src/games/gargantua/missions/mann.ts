import {
  clamp,
  getMannTargetSpec,
  type IceBlock3D,
  type IceShard3D,
  type LaserBolt3D,
  type SimState,
  type SimInput,
  type SimEvent,
} from '../gargantuaSim';
import { spawnParticleBurst, enterWinningCinematic } from './common';

export const ICE_LABELS: readonly string[] = [
  '917 kg/m³',
  'ARCHIMEDE!',
  'BUOYANCY FAIL',
  'NO AEROGEL',
  'ρ = 0.92',
  'GRAVITÀ!',
];

/**
 * Pacing of the ice storm per level (third-person view: blocks fly slowly enough to be followed from the front arc).
 * Level 1 is calm (60-85 s for a perfect player, 16 blocks); later levels add blocks, dual spawns and fall speed.
 */
export interface MannPacing {
  spawnBase: number;
  spawnMin: number;
  speed: number;
  dualChance: number;
  maxConcurrent: number;
  blockR: number;
  heavyR: number;
}

const MANN_PACING: readonly [MannPacing, MannPacing, MannPacing] = [
  { spawnBase: 5.0, spawnMin: 4.2, speed: 2.3, dualChance: 0, maxConcurrent: 3, blockR: 1.05, heavyR: 1.35 },
  { spawnBase: 4.7, spawnMin: 4.0, speed: 3.4, dualChance: 0.18, maxConcurrent: 4, blockR: 1.0, heavyR: 1.3 },
  { spawnBase: 4.4, spawnMin: 3.9, speed: 4.3, dualChance: 0.22, maxConcurrent: 5, blockR: 0.95, heavyR: 1.25 },
];

export function getMannPacing(level: number): MannPacing {
  return MANN_PACING[Math.min(3, Math.max(1, level)) - 1] ?? MANN_PACING[0];
}

/** Spawn point on a frontal arc (+-33 deg) around the dome, so every block comes from where the camera looks. */
export function pickMannSpawn(rand: () => number): { x: number; y: number; z: number; targetX: number } {
  const a = (rand() - 0.5) * 1.15;
  const R = 17 + rand() * 3;
  return { x: Math.sin(a) * R, y: 8.5 + rand() * 2.2, z: -Math.cos(a) * R, targetX: (rand() - 0.5) * 2.4 };
}

export function spawnIceShards3D(sim: SimState, x: number, y: number, z: number, count: number): void {
  const tints = [0xe0f2fe, 0xbae6fd, 0x7dd3fc, 0x38bdf8];
  for (let i = 0; i < count; i += 1) {
    const a = Math.random() * Math.PI * 2;
    const spd = 2.8 + Math.random() * 6.5;
    sim.m3Shards.push({
      x,
      y,
      z,
      vx: Math.cos(a) * spd,
      vy: 1.5 + Math.random() * 4.5,
      vz: Math.sin(a) * spd,
      rx: Math.random() * Math.PI,
      ry: Math.random() * Math.PI,
      rz: Math.random() * Math.PI,
      vRx: (Math.random() - 0.5) * 14,
      vRy: (Math.random() - 0.5) * 14,
      size: 0.22 + Math.random() * 0.3,
      life: 0.65 + Math.random() * 0.45,
      maxLife: 1.1,
      color: tints[i % tints.length] ?? 0xbae6fd,
    });
  }
}

export function setMannTurretAim(sim: SimState, yaw: number, pitch: number): void {
  sim.m3TurretYaw = clamp(yaw, -0.95, 0.95);
  sim.m3TurretPitch = clamp(pitch, 0.12, 1.12);
}

export function fireMannBolt(sim: SimState, events: SimEvent[]): void {
  const overdrive = sim.m3OverdriveTimer > 0;
  const speed = overdrive ? 36 : 27;
  const pivotY = 1.45;
  const barrelLen = 1.55;
  const offsets = overdrive ? [-0.055, 0.055] : [-0.018, 0.018];

  for (let i = 0; i < offsets.length; i += 1) {
    const yaw = sim.m3TurretYaw + (offsets[i] ?? 0);
    const pitch = sim.m3TurretPitch;
    const dirX = Math.sin(yaw) * Math.cos(pitch);
    const dirY = Math.sin(pitch);
    const dirZ = -Math.cos(yaw) * Math.cos(pitch);
    const mx = dirX * barrelLen;
    const my = pivotY + dirY * barrelLen;
    const mz = dirZ * barrelLen;

    sim.m3Bolts.push({
      x: mx,
      y: my,
      z: mz,
      prevX: mx,
      prevY: my,
      prevZ: mz,
      vx: dirX * speed,
      vy: dirY * speed,
      vz: dirZ * speed,
      overdrive,
    });
  }

  sim.m3MuzzleFlash = 0.12;
  sim.m3FireCooldown = overdrive ? 0.095 : 0.21;
  events.push({ type: 'shoot' });
}

export function triggerMannShot(sim: SimState): SimEvent[] {
  const events: SimEvent[] = [];
  if (sim.phase === 'playing' && sim.mission === 'mann' && sim.m3FireCooldown <= 0) {
    fireMannBolt(sim, events);
  }
  return events;
}

export function updateMann(
  sim: SimState,
  input: SimInput,
  dt: number,
  events: SimEvent[],
): void {
  const spec = getMannTargetSpec(sim.level);
  const pace = getMannPacing(sim.level);

  sim.m3Invuln = Math.max(0, sim.m3Invuln - dt);
  sim.m3FireCooldown = Math.max(0, sim.m3FireCooldown - dt);
  sim.m3MuzzleFlash = Math.max(0, sim.m3MuzzleFlash - dt);
  sim.m3SkyFlash = Math.max(0, sim.m3SkyFlash - dt * 3.4);
  sim.m3ShieldHitFlash = Math.max(0, sim.m3ShieldHitFlash - dt * 3.2);

  if (sim.m3OverdriveTimer > 0) {
    sim.m3OverdriveTimer = Math.max(0, sim.m3OverdriveTimer - dt);
  } else {
    sim.m3OverdriveCharge = Math.min(100, sim.m3OverdriveCharge + dt * 20);
  }

  if (input.justPressedB && sim.m3OverdriveCharge >= 100 && sim.m3OverdriveTimer <= 0) {
    sim.m3OverdriveTimer = 3.6;
    sim.m3OverdriveCharge = 0;
    events.push({ type: 'powerup', text: 'OVERDRIVE 3×!', color: '#F6E29C' });
  }

  if (Math.abs(input.x) > 0.04) {
    sim.m3TurretYaw = clamp(sim.m3TurretYaw + input.x * 2.15 * dt, -0.95, 0.95);
  }
  if (Math.abs(input.y) > 0.04) {
    sim.m3TurretPitch = clamp(sim.m3TurretPitch - input.y * 1.55 * dt, 0.12, 1.12);
  }

  if (input.actionA && sim.m3FireCooldown <= 0) {
    fireMannBolt(sim, events);
  }

  const nextShards: IceShard3D[] = [];
  for (let i = 0; i < sim.m3Shards.length; i += 1) {
    const s = sim.m3Shards[i];
    if (!s) continue;
    s.life -= dt;
    if (s.life > 0) {
      s.vy -= 9.5 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.rx += s.vRx * dt;
      s.ry += s.vRy * dt;
      nextShards.push(s);
    }
  }
  sim.m3Shards = nextShards;

  sim.m3SpawnTimer -= dt;
  if (
    sim.m3SpawnTimer <= 0 &&
    sim.m3Destroyed + sim.m3Blocks.length < spec.targetBlocks &&
    sim.m3Blocks.length < pace.maxConcurrent
  ) {
    const progressRatio = sim.m3Destroyed / spec.targetBlocks;
    sim.m3SpawnTimer = pace.spawnBase - (pace.spawnBase - pace.spawnMin) * progressRatio;

    const spawnCount =
      sim.m3Destroyed + sim.m3Blocks.length + 1 < spec.targetBlocks &&
      sim.m3Blocks.length + 1 < pace.maxConcurrent &&
      Math.random() < pace.dualChance
        ? 2
        : 1;

    for (let sc = 0; sc < spawnCount; sc += 1) {
      const sp = pickMannSpawn(Math.random);
      const spawnX = sp.x;
      const spawnY = sp.y;
      const spawnZ = sp.z;
      const targetX = sp.targetX;
      const targetZ = 0.0;
      const targetY = 0.85;
      const dx = targetX - spawnX;
      const dy = targetY - spawnY;
      const dz = targetZ - spawnZ;
      const dist = Math.max(1, Math.hypot(dx, dy, dz));

      const heavy = sim.m3LabelCursor % spec.heavyMod === spec.heavyMod - 1;
      const r = heavy ? pace.heavyR : pace.blockR;
      const label = ICE_LABELS[sim.m3LabelCursor % ICE_LABELS.length] ?? '917 kg/m³';
      sim.m3LabelCursor += 1;
      sim.nextEntityId += 1;

      const fallSpd = pace.speed + progressRatio * 0.8 + Math.random() * 0.5;
      sim.m3SkyFlash = 0.9;
      spawnParticleBurst(sim, spawnX, spawnY, spawnZ, 0x00e6ff, 8, 4.5);

      sim.m3Blocks.push({
        id: sim.nextEntityId,
        x: spawnX,
        y: spawnY,
        z: spawnZ,
        vx: (dx / dist) * fallSpd,
        vy: (dy / dist) * fallSpd * 0.72,
        vz: (dz / dist) * fallSpd,
        r,
        hp: heavy ? (sim.level === 3 ? 3 : 2) : 1,
        maxHp: heavy ? (sim.level === 3 ? 3 : 2) : 1,
        rx: Math.random() * Math.PI,
        ry: Math.random() * Math.PI,
        rz: Math.random() * Math.PI,
        vRx: (Math.random() - 0.5) * 2.1,
        vRy: (Math.random() - 0.5) * 2.1,
        label,
        seed: sim.m3LabelCursor,
      });
    }
  }

  const activeBolts: LaserBolt3D[] = [];
  for (let i = 0; i < sim.m3Bolts.length; i += 1) {
    const b = sim.m3Bolts[i];
    if (!b) continue;
    b.prevX = b.x;
    b.prevY = b.y;
    b.prevZ = b.z;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    if (Math.abs(b.x) < 28 && b.y > -2 && b.y < 24 && b.z > -32 && b.z < 8) {
      activeBolts.push(b);
    }
  }
  sim.m3Bolts = activeBolts;

  const survivedBlocks: IceBlock3D[] = [];
  for (let i = 0; i < sim.m3Blocks.length; i += 1) {
    const blk = sim.m3Blocks[i];
    if (!blk) continue;
    blk.vy -= spec.iceGravity * dt;
    blk.x += blk.vx * dt;
    blk.y += blk.vy * dt;
    blk.z += blk.vz * dt;
    blk.rx += blk.vRx * dt;
    blk.ry += blk.vRy * dt;

    let blockDestroyed = false;
    for (let j = sim.m3Bolts.length - 1; j >= 0; j -= 1) {
      const b = sim.m3Bolts[j];
      if (!b) continue;
      const sx = b.x - b.prevX;
      const sy = b.y - b.prevY;
      const sz = b.z - b.prevZ;
      const len2 = sx * sx + sy * sy + sz * sz;
      const tProj =
        len2 > 0.0001
          ? clamp(
              ((blk.x - b.prevX) * sx + (blk.y - b.prevY) * sy + (blk.z - b.prevZ) * sz) / len2,
              0,
              1,
            )
          : 0;
      const cx = b.prevX + sx * tProj;
      const cy = b.prevY + sy * tProj;
      const cz = b.prevZ + sz * tProj;
      const dist = Math.hypot(blk.x - cx, blk.y - cy, blk.z - cz);
      if (dist <= blk.r + 0.55) {
        sim.m3Bolts.splice(j, 1);
        blk.hp -= 1;
        spawnParticleBurst(sim, cx, cy, cz, 0xbae6fd, 7, 4.5);
        spawnIceShards3D(sim, cx, cy, cz, 4);
        if (blk.hp <= 0) {
          blockDestroyed = true;
          sim.m3Destroyed += 1;
          sim.m3OverdriveCharge = Math.min(100, sim.m3OverdriveCharge + 11);
          spawnParticleBurst(sim, blk.x, blk.y, blk.z, 0x00e6ff, 14, 6);
          spawnIceShards3D(sim, blk.x, blk.y, blk.z, 10);
          events.push({
            type: 'point',
            text: `${sim.m3Destroyed}/${spec.targetBlocks}`,
            color: '#00E6FF',
          });
          break;
        } else {
          events.push({ type: 'point', text: 'CRACK!', color: '#F6E29C' });
        }
      }
    }

    if (blockDestroyed) {
      continue;
    }

    const distToRanger = Math.hypot(blk.x, blk.y - 0.85, blk.z);
    if (blk.y <= 0.65 || distToRanger <= blk.r + 2.35) {
      spawnParticleBurst(sim, blk.x, Math.max(0.6, blk.y), blk.z, 0xef4444, 16, 6);
      spawnIceShards3D(sim, blk.x, Math.max(0.6, blk.y), blk.z, 8);
      if (sim.m3Invuln <= 0) {
        sim.m3Hull -= 1;
        sim.m3Invuln = 0.55;
        sim.m3ShieldHitFlash = 1.0;
        sim.shake = 1.0;
        events.push({ type: 'hit', text: 'ARCHIMEDE! -1 SCUDO', color: '#EF4444' });
        if (sim.m3Hull <= 0) {
          sim.phase = 'lost';
          events.push({ type: 'fail' });
          return;
        }
      }
      continue;
    }

    survivedBlocks.push(blk);
  }
  sim.m3Blocks = survivedBlocks;

  if (sim.m3Destroyed >= spec.targetBlocks) {
    sim.m3Blocks = [];
    spawnParticleBurst(sim, 0, 2.2, 0, 0x10b981, 26, 7.5);
    enterWinningCinematic(sim, 1.9, events);
  }
}

