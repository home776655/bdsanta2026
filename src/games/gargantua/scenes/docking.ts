import * as THREE from 'three';
import { getDockingTargetSpec, lerp, smoothstep, type SimState } from '../gargantuaSim';
import { BlackHoleBillboard } from '../core/blackHole';
import { createStarfield } from '../core/starfield';
import { createParticlePool, syncParticlePool, MAX_SHARED_PARTICLES, type ParticlePool } from '../core/particles';
import { setupStandardLights, disposeObject3D } from '../core/environment';
import type { GargantuaScene, SceneContext } from '../core';
import { Cockpit, REST_Y } from './docking/cockpit';
import { createDockStation, type DockStation } from './docking/station';
import { bracketTexture, glowTexture } from './docking/textures';

const STATION_Z = -18;
const PORTRAIT_FOV = 66;
const LANDSCAPE_FOV = 52;

export class DockingScene implements GargantuaScene {
  public readonly scene = new THREE.Scene();
  public readonly camera = new THREE.PerspectiveCamera(PORTRAIT_FOV, 1, 0.1, 260);

  private readonly station: DockStation;
  private readonly cockpit: Cockpit;
  private readonly bracket: THREE.Mesh;
  private readonly bracketMat: THREE.MeshBasicMaterial;
  private readonly corridorRings: THREE.Mesh[] = [];
  private readonly bh: BlackHoleBillboard;
  private readonly stars: THREE.Points;
  private readonly dust: THREE.Points;
  private readonly dustPos: Float32Array;
  private readonly dustSpeed: Float32Array;
  private readonly particles: ParticlePool;
  private readonly extraTextures: THREE.Texture[] = [];
  private readonly spriteMats: THREE.Material[] = [];
  private pitchBase = 0;

  constructor(private readonly ctx: SceneContext) {
    const tier = ctx.getProfile().tier;
    this.scene.background = new THREE.Color(0x02040a);
    this.scene.environment = ctx.envMap;
    setupStandardLights(this.scene);
    // warm light coming from the black hole side
    const warm = new THREE.DirectionalLight(0xffb067, 1.6);
    warm.position.set(-14, 8, -20);
    this.scene.add(warm);

    this.stars = createStarfield(tier === 'low' ? 380 : 700, 60, 150);
    this.scene.add(this.stars);

    // near dust: gives speed and parallax
    const nDust = tier === 'high' ? 110 : tier === 'med' ? 70 : 36;
    this.dustPos = new Float32Array(nDust * 3);
    this.dustSpeed = new Float32Array(nDust);
    for (let i = 0; i < nDust; i += 1) {
      this.dustPos[i * 3] = (Math.random() - 0.5) * 30;
      this.dustPos[i * 3 + 1] = (Math.random() - 0.5) * 20;
      this.dustPos[i * 3 + 2] = -Math.random() * 40;
      this.dustSpeed[i] = 0.6 + Math.random() * 1.4;
    }
    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.BufferAttribute(this.dustPos, 3));
    const dMat = new THREE.PointsMaterial({
      size: 0.09, color: 0xbfd8ff, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.dust = new THREE.Points(dGeo, dMat);
    this.dust.frustumCulled = false;
    this.scene.add(this.dust);

    const bhGroup = new THREE.Group();
    bhGroup.position.set(-15, 5, -50);
    bhGroup.scale.setScalar(1.7);
    this.bh = new BlackHoleBillboard(4.6, 1.5, 4.6, 5.6, -0.2);
    bhGroup.add(this.bh.mesh);
    this.scene.add(bhGroup);

    const glow = glowTexture();
    this.extraTextures.push(glow);
    this.station = createDockStation(tier, glow);
    this.station.root.position.set(0, 0, STATION_Z);
    this.scene.add(this.station.root);

    for (let i = 0; i < 4; i += 1) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x00e6ff, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.15 + i * 0.32, 1.2 + i * 0.32, 48), mat);
      ring.position.set(0, 0, -4 - i * 3.1);
      this.scene.add(ring);
      this.corridorRings.push(ring);
    }

    const bt = bracketTexture();
    this.extraTextures.push(bt);
    this.bracketMat = new THREE.MeshBasicMaterial({
      map: bt, color: 0x00e6ff, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false,
      blending: THREE.AdditiveBlending,
    });
    this.bracket = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.bracketMat);
    this.bracket.renderOrder = 8;
    this.scene.add(this.bracket);

    this.cockpit = new Cockpit(tier, glow);
    this.scene.add(this.camera);
    this.camera.add(this.cockpit.group);
    this.cockpit.group.traverse((o) => {
      if (o instanceof THREE.Sprite) this.spriteMats.push(o.material);
    });

    this.particles = createParticlePool(MAX_SHARED_PARTICLES);
    this.scene.add(this.particles.mesh);
    this.setAspect(1);
  }

  public setAspect(aspect: number): void {
    const fov = aspect < 1.1 ? PORTRAIT_FOV : LANDSCAPE_FOV;
    this.camera.fov = fov;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.cockpit.layout(aspect, fov);
    // pitch the view down so the port sits above the dashboard
    this.pitchBase = Math.atan(REST_Y * Math.tan((fov * Math.PI) / 360));
  }

  public update(dt: number, sim: SimState): void {
    const profile = this.ctx.getProfile();
    const spec = getDockingTargetSpec(sim.level);
    const cineT =
      sim.phase === 'winning' ? smoothstep(0, 1, sim.cinematicTimer / Math.max(0.1, sim.cinematicDuration)) : 0;

    const gForce = Math.pow(sim.m1RangerRpm / 67, 2);
    const rumble = (sim.phase === 'playing' ? gForce * 0.015 : 0) + sim.shake * 0.045;
    const shakeX = (Math.sin(sim.time * 47) + Math.cos(sim.time * 31)) * rumble * 0.5;
    const shakeY = (Math.cos(sim.time * 43) - Math.sin(sim.time * 29)) * rumble * 0.5;
    // slow idle sway so the view is never frozen
    const swayX = Math.sin(sim.time * 0.7) * 0.03;
    const swayY = Math.cos(sim.time * 0.53) * 0.02;

    const camZ = lerp(0, -10.5, sim.m1Approach * 0.48 + cineT * 0.52);
    this.camera.position.set(sim.m1AlignX * 1.85 + shakeX + swayX, sim.m1AlignY * 1.45 + shakeY + swayY, camZ);
    this.camera.rotation.set(
      -this.pitchBase - sim.m1AlignY * 0.08 + swayY * 0.02,
      -sim.m1AlignX * 0.08 + swayX * 0.02,
      sim.m1HorizonRoll * 0.14 + (spec.targetRpm - sim.m1RangerRpm) * 0.0028,
    );

    const locked = sim.m1LockProgress >= 0.72 || sim.phase === 'winning';
    const rpmOk = Math.abs(spec.targetRpm - sim.m1RangerRpm) <= spec.rpmTol;
    const off = Math.hypot(sim.m1AlignX, sim.m1AlignY);
    const distOk = off <= spec.distTol;
    const reticleHex = locked ? 0x10e08a : rpmOk && distOk ? 0xffd25a : 0x00e6ff;

    this.station.root.rotation.z = sim.m1EnduranceAngle;
    this.station.update(sim.time, locked, rpmOk && distOk);

    this.bh.update(this.camera, sim.time, 0.26 + 0.02 * Math.sin(sim.time * 0.3), profile.tier);

    // background motion: the stars wheel with the spin and slowly drift
    this.stars.rotation.z = sim.m1HorizonRoll * 0.35 + sim.time * 0.025;
    this.stars.rotation.y = sim.time * 0.006;

    // dust streams towards and past the camera
    const speed = 0.8 + sim.m1Approach * 2.4;
    const p = this.dustPos;
    for (let i = 0; i < this.dustSpeed.length; i += 1) {
      const k = i * 3;
      p[k + 2] = (p[k + 2] ?? 0) + (this.dustSpeed[i] ?? 1) * speed * dt;
      if ((p[k + 2] ?? 0) > camZ + 3) {
        p[k + 2] = camZ - 38 - Math.random() * 6;
        p[k] = this.camera.position.x + (Math.random() - 0.5) * 26;
        p[k + 1] = this.camera.position.y + (Math.random() - 0.5) * 18;
      }
    }
    this.dust.geometry.attributes['position']!.needsUpdate = true;

    for (let i = 0; i < this.corridorRings.length; i += 1) {
      const ring = this.corridorRings[i];
      if (!ring) continue;
      const phase = (sim.time * 0.45 + i / this.corridorRings.length) % 1;
      ring.position.z = lerp(camZ - 4, STATION_Z + 3, 1 - phase);
      const sc = lerp(1.35, 0.85, 1 - phase);
      ring.scale.set(sc, sc, 1);
      const m = ring.material as THREE.MeshBasicMaterial;
      m.color.setHex(locked ? 0x10e08a : 0x00e6ff);
      m.opacity = (1 - phase) * 0.3;
    }

    // target bracket around the port: constant visual size, colour = status
    const bz = STATION_Z + 1.2;
    this.bracket.position.set(0, 0, bz);
    this.bracket.quaternion.copy(this.camera.quaternion);
    const dB = Math.abs(bz - camZ);
    this.bracket.scale.setScalar(Math.max(2.4, dB * 0.2));
    this.bracketMat.color.setHex(reticleHex);
    this.bracketMat.opacity = 0.65 + 0.3 * Math.sin(sim.time * 6);

    this.cockpit.update(dt, {
      time: sim.time,
      rpm: sim.m1RangerRpm,
      targetRpm: spec.targetRpm,
      rpmTol: spec.rpmTol,
      rpmOk,
      distOk,
      distTol: spec.distTol,
      alignX: sim.m1AlignX,
      alignY: sim.m1AlignY,
      lock: sim.m1LockProgress,
      locked,
      distM: Math.max(0, (camZ - STATION_Z - 6) * 12),
      gForce,
      hull: sim.m1Hull,
      rcsL: sim.m1RcsYawThrust < 0 || sim.m1RcsBrake,
      rcsR: sim.m1RcsYawThrust > 0 || sim.m1RcsBrake,
      rcsPitch: sim.m1RcsPitchThrust,
      rumble: rumble * 40,
      reticleHex,
    });

    syncParticlePool(this.particles, sim.particles, profile.particleScale);
  }

  public dispose(): void {
    disposeObject3D(this.scene);
    for (const m of this.spriteMats) m.dispose();
    this.station.root.traverse((o) => {
      if (o instanceof THREE.Sprite) o.material.dispose();
    });
    for (const t of this.station.textures) t.dispose();
    for (const t of this.extraTextures) t.dispose();
    this.cockpit.dispose();
  }
}

export function createDockingScene(ctx: SceneContext): DockingScene {
  return new DockingScene(ctx);
}
