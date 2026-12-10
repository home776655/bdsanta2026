import {
  clamp,
  getHoleSpec,
  SLINGSHOT_UNIT,
  SLINGSHOT_HORIZON_R,
  evalGravityWellY,
  getSlingshotLaunchPoint,
  stepPaczynskiWiita,
  type SimState,
  type SimInput,
  type SimEvent,
} from '../gargantuaSim';
import { spawnParticleBurst, enterWinningCinematic } from './common';

/** Buoy pickup radius, as a fraction of SLINGSHOT_UNIT (evaluated lazily: circular import). */
export const SLINGSHOT_BUOY_HIT_FRAC = 0.072;

export function setSlingshotAim(sim: SimState, angleDeg: number, power: number): void {
  if (sim.m4SubState !== 'aiming') return;
  sim.m4AngleDeg = clamp(angleDeg, -82, 82);
  sim.m4Power = clamp(power, 22, 100);
}

export function updateSlingshot(
  sim: SimState,
  input: SimInput,
  dt: number,
  events: SimEvent[],
): void {
  const hole = getHoleSpec(sim.level);

  if (input.justPressedB) {
    const launch = getSlingshotLaunchPoint(sim.level);
    if (sim.m4SubState === 'flying') {
      sim.m4SubState = 'aiming';
      sim.m4ProbeX = launch.x;
      sim.m4ProbeZ = launch.z;
      sim.m4ProbeY = evalGravityWellY(launch.x, launch.z) + 0.25;
      sim.m4ProbeVx = 0;
      sim.m4ProbeVz = 0;
      sim.m4Trail = [];
      if (sim.m4ShotsUsed >= sim.m4MaxShots) {
        sim.phase = 'lost';
        sim.loseReasonOverride =
          'Hai esaurito i 5 lanci orbitali senza raccogliere tutte le boe scientifiche!';
        events.push({ type: 'fail' });
      }
      return;
    }
    sim.m4AngleDeg = hole.defaultAngle;
    sim.m4Power = hole.defaultPower;
    return;
  }

  if (sim.m4SubState === 'aiming') {
    if (Math.abs(input.x) > 0.04) {
      sim.m4AngleDeg = clamp(sim.m4AngleDeg + input.x * 58 * dt, -82, 82);
    }
    if (Math.abs(input.y) > 0.04) {
      sim.m4Power = clamp(sim.m4Power - input.y * 46 * dt, 22, 100);
    }
    if (input.justPressedA) {
      const launch = getSlingshotLaunchPoint(sim.level);
      const rad = (sim.m4AngleDeg * Math.PI) / 180;
      const speed = SLINGSHOT_UNIT * (0.34 + (sim.m4Power / 100) * 0.62);
      sim.m4ProbeX = launch.x;
      sim.m4ProbeZ = launch.z;
      sim.m4ProbeY = evalGravityWellY(launch.x, launch.z) + 0.25;
      sim.m4ProbeVx = Math.cos(rad) * speed;
      sim.m4ProbeVz = Math.sin(rad) * speed;
      sim.m4Trail = [{ x: sim.m4ProbeX, y: sim.m4ProbeY, z: sim.m4ProbeZ }];
      sim.m4FlightTime = 0;
      sim.m4ShotsUsed += 1;
      sim.m4TotalShots += 1;
      sim.m4SubState = 'flying';
      spawnParticleBurst(sim, sim.m4ProbeX, sim.m4ProbeY, sim.m4ProbeZ, 0xd4af37, 12, 4.5);
      events.push({ type: 'shoot' });
    }
    return;
  }

  sim.m4FlightTime += dt;
  const steps = dt > 0.022 ? 2 : 1;
  const subDt = 0.016;
  const maxX = SLINGSHOT_UNIT * 0.92;
  const maxZ = SLINGSHOT_UNIT * 0.68;

  for (let s = 0; s < steps; s += 1) {
    const res = stepPaczynskiWiita(
      sim.m4ProbeX,
      sim.m4ProbeZ,
      sim.m4ProbeVx,
      sim.m4ProbeVz,
      subDt,
      hole.gmScale,
    );
    sim.m4ProbeX = res.x;
    sim.m4ProbeZ = res.z;
    sim.m4ProbeY = evalGravityWellY(res.x, res.z) + 0.25;
    sim.m4ProbeVx = res.vx;
    sim.m4ProbeVz = res.vz;

    sim.m4Trail.push({ x: sim.m4ProbeX, y: sim.m4ProbeY, z: sim.m4ProbeZ });
    if (sim.m4Trail.length > 170) {
      sim.m4Trail.shift();
    }

    if (res.r <= SLINGSHOT_HORIZON_R) {
      spawnParticleBurst(sim, sim.m4ProbeX, sim.m4ProbeY, sim.m4ProbeZ, 0xef4444, 28, 7);
      sim.shake = 1.2;
      sim.phase = 'lost';
      sim.loseReasonOverride = 'Nessuna libreria 5D trovata: solo spaghettificazione!';
      events.push({ type: 'fail' });
      return;
    }

    const hitR = SLINGSHOT_UNIT * (hole.hitFrac ?? SLINGSHOT_BUOY_HIT_FRAC);
    for (let b = 0; b < sim.m4Buoys.length; b += 1) {
      const buoy = sim.m4Buoys[b];
      if (!buoy || buoy.collected) continue;
      if (Math.hypot(res.x - buoy.rx, res.z - buoy.rz) <= hitR) {
        buoy.collected = true;
        spawnParticleBurst(
          sim,
          buoy.rx,
          evalGravityWellY(buoy.rx, buoy.rz) + 0.35,
          buoy.rz,
          0x10b981,
          18,
          6,
        );
        events.push({ type: 'point', text: `${buoy.label} OK!`, color: '#A7F3D0' });
      }
    }

    if (sim.m4Buoys.every((b) => b.collected)) {
      spawnParticleBurst(sim, sim.m4ProbeX, sim.m4ProbeY, sim.m4ProbeZ, 0x10b981, 24, 6.5);
      enterWinningCinematic(sim, 2.1, events);
      return;
    }

    if (
      Math.abs(res.x) > maxX ||
      Math.abs(res.z) > maxZ ||
      sim.m4FlightTime > 7.2
    ) {
      if (sim.m4ShotsUsed >= sim.m4MaxShots) {
        sim.phase = 'lost';
        sim.loseReasonOverride =
          'Hai terminato tutti i 5 lanci della sonda su questa orbita senza prendere tutte le boe!';
        events.push({ type: 'fail' });
        return;
      }
      const launch = getSlingshotLaunchPoint(sim.level);
      sim.m4SubState = 'aiming';
      sim.m4ProbeX = launch.x;
      sim.m4ProbeZ = launch.z;
      sim.m4ProbeY = evalGravityWellY(launch.x, launch.z) + 0.25;
      sim.m4ProbeVx = 0;
      sim.m4ProbeVz = 0;
      sim.m4Trail = [];
      events.push({
        type: 'point',
        text: `RIPROVA (${sim.m4MaxShots - sim.m4ShotsUsed} rim.)`,
        color: '#F6E29C',
      });
      return;
    }
  }
}

