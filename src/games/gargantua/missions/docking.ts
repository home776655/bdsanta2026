import {
  clamp,
  lerp,
  getDockingTargetSpec,
  type SimState,
  type SimInput,
  type SimEvent,
} from '../gargantuaSim';
import { spawnParticleBurst, enterWinningCinematic } from './common';

export function updateDocking(
  sim: SimState,
  input: SimInput,
  dt: number,
  events: SimEvent[],
): void {
  const spec = getDockingTargetSpec(sim.level);
  sim.m1Invuln = Math.max(0, sim.m1Invuln - dt);
  sim.m1GraceTimer = Math.max(0, sim.m1GraceTimer - dt);

  sim.m1RcsYawThrust = Math.abs(input.x) > 0.08 ? Math.sign(input.x) : 0;
  sim.m1RcsPitchThrust = Math.abs(input.y) > 0.08 ? Math.sign(input.y) : 0;
  sim.m1RcsBrake = input.actionB;

  if (Math.abs(input.x) > 0.04) {
    const rpmErr = Math.abs(spec.targetRpm - sim.m1RangerRpm);
    const gain = rpmErr < 5 ? 36 : 58;
    sim.m1RpmVel += input.x * gain * dt;
  } else {
    sim.m1RpmVel *= Math.exp(-3.8 * dt);
  }

  if (input.actionB) {
    sim.m1RpmVel *= Math.exp(-9.5 * dt);
    sim.m1AlignVy *= Math.exp(-8.5 * dt);
  }

  sim.m1RangerRpm = clamp(sim.m1RangerRpm + sim.m1RpmVel * dt, 0, 96);
  sim.m1RpmVel = clamp(sim.m1RpmVel, -38, 38);

  if (Math.abs(input.y) > 0.04) {
    sim.m1AlignVy += input.y * 4.5 * dt;
  }
  if (sim.m1GraceTimer <= 0 && Math.abs(sim.m1AlignY) > 0.07) {
    const centrif =
      Math.sign(sim.m1AlignY) *
      Math.min(1.0 * spec.centrifMult, Math.abs(sim.m1AlignY) * 1.05 * spec.centrifMult);
    sim.m1AlignVy += centrif * dt;
  }
  sim.m1AlignVy *= Math.exp(-3.6 * dt);
  sim.m1AlignY += sim.m1AlignVy * dt;

  const rpmErr = Math.abs(spec.targetRpm - sim.m1RangerRpm);
  const swayAmp = Math.min(0.35, rpmErr * 0.0125) * (input.actionB ? 0.35 : 1) * spec.centrifMult;
  const targetX = Math.sin(sim.time * 2.6) * swayAmp;
  sim.m1AlignX = lerp(sim.m1AlignX, targetX, Math.min(1, dt * 6));

  if (Math.abs(sim.m1AlignY) > 1.0) {
    const sgn = Math.sign(sim.m1AlignY);
    sim.m1AlignY = sgn * 0.76;
    sim.m1AlignVy = -sgn * 0.38;
    if (sim.m1Invuln <= 0 && sim.m1GraceTimer <= 0) {
      sim.m1Hull -= 1;
      sim.m1Invuln = 1.2;
      sim.shake = 1.0;
      events.push({ type: 'hit', text: 'FORZA CENTRIFUGA! -1', color: '#EF4444' });
      if (sim.m1Hull <= 0) {
        sim.phase = 'lost';
        events.push({ type: 'fail' });
        return;
      }
    }
  }

  const relRadPerSec = ((spec.targetRpm - sim.m1RangerRpm) / 60) * Math.PI * 2 * 0.55;
  sim.m1EnduranceAngle += relRadPerSec * dt;
  sim.m1HorizonRoll += relRadPerSec * 0.72 * dt;

  const distErr = Math.hypot(sim.m1AlignX, sim.m1AlignY);
  const inSync = rpmErr <= spec.rpmTol && distErr <= spec.distTol;
  if (inSync) {
    sim.m1LockProgress = clamp(sim.m1LockProgress + dt * spec.lockRate, 0, 1);
  } else {
    sim.m1LockProgress = clamp(sim.m1LockProgress - dt * 0.25, 0, 1);
  }

  const approachSpeed = 0.024 + (inSync ? 0.085 : 0.015) + sim.m1LockProgress * 0.09;
  sim.m1Approach = clamp(sim.m1Approach + dt * approachSpeed, 0, 1);

  if (sim.m1LockProgress >= 0.72 && !sim.m1LockReadyChimed) {
    sim.m1LockReadyChimed = true;
    events.push({ type: 'lockReady' });
  } else if (sim.m1LockProgress < 0.65) {
    sim.m1LockReadyChimed = false;
  }

  if (input.justPressedA) {
    if (sim.m1LockProgress >= 0.72) {
      spawnParticleBurst(sim, 0, 0, -6, 0x10b981, 28, 7);
      enterWinningCinematic(sim, 2.0, events);
    } else if (sim.m1Invuln <= 0) {
      sim.m1Hull -= 1;
      sim.m1Invuln = 1.05;
      sim.shake = 0.9;
      sim.m1AlignVy += (sim.m1AlignY >= 0 ? 1 : -1) * 0.7;
      events.push({ type: 'hit', text: 'NO SYNC! -1 HULL', color: '#EF4444' });
      if (sim.m1Hull <= 0) {
        sim.phase = 'lost';
        sim.loseReasonOverride =
          'Hai premuto DOCK fuori sincronia tre volte: collare del Ranger sbriciolato contro la giuntura dell’Endurance!';
        events.push({ type: 'fail' });
      }
    }
  }
}

