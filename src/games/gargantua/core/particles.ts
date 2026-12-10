import * as THREE from 'three';
import { clamp, type SimState } from '../gargantuaSim';

export const MAX_SHARED_PARTICLES = 140;

export interface ParticlePool {
  mesh: THREE.InstancedMesh;
  dummy: THREE.Object3D;
  color: THREE.Color;
}

export function createParticlePool(maxCount: number): ParticlePool {
  const geo = new THREE.IcosahedronGeometry(1, 0);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, maxCount);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  return {
    mesh,
    dummy: new THREE.Object3D(),
    color: new THREE.Color(),
  };
}

export function syncParticlePool(
  pool: ParticlePool,
  particles: SimState['particles'],
  particleScale: number,
): void {
  const maxRender = Math.min(
    MAX_SHARED_PARTICLES,
    Math.floor(particles.length * clamp(particleScale, 0.3, 1.0)),
  );
  let active = 0;
  const step = particles.length > maxRender && maxRender > 0 ? particles.length / maxRender : 1;

  for (let i = 0; i < particles.length && active < MAX_SHARED_PARTICLES; i += step) {
    const p = particles[Math.floor(i)];
    if (!p) continue;
    const t = clamp(p.life / p.maxLife, 0, 1);
    const s = p.size * t;
    pool.dummy.position.set(p.x, p.y, p.z);
    pool.dummy.scale.set(s, s, s);
    pool.dummy.updateMatrix();
    pool.mesh.setMatrixAt(active, pool.dummy.matrix);
    pool.color.setHex(p.color).multiplyScalar(0.5 + 0.5 * t);
    pool.mesh.setColorAt(active, pool.color);
    active += 1;
  }

  pool.mesh.count = active;
  pool.mesh.instanceMatrix.needsUpdate = true;
  if (pool.mesh.instanceColor) {
    pool.mesh.instanceColor.needsUpdate = true;
  }
}
