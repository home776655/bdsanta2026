import type { SimEvent, SimState } from '../gargantuaSim';

export function spawnParticleBurst(
  sim: SimState,
  x: number,
  y: number,
  z: number,
  color: number,
  count: number,
  speed: number,
): void {
  for (let i = 0; i < count; i += 1) {
    const theta = (i / Math.max(1, count)) * Math.PI * 2 + Math.random() * 0.5;
    const phi = (Math.random() - 0.5) * Math.PI * 0.85;
    const spd = speed * (0.4 + Math.random() * 0.75);
    sim.particles.push({
      x,
      y,
      z,
      vx: Math.cos(theta) * Math.cos(phi) * spd,
      vy: Math.sin(phi) * spd + speed * 0.15,
      vz: Math.sin(theta) * Math.cos(phi) * spd,
      life: 0.35 + Math.random() * 0.35,
      maxLife: 0.7,
      size: 0.14 + Math.random() * 0.22,
      color,
    });
  }
}

export function enterWinningCinematic(sim: SimState, duration: number, events: SimEvent[]): void {
  sim.phase = 'winning';
  sim.cinematicTimer = 0;
  sim.cinematicDuration = duration;
  events.push({ type: sim.level < 3 ? 'levelUp' : 'win' });
}
