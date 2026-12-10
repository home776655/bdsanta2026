import * as THREE from 'three';
import {
  SLINGSHOT_HORIZON_R,
  SLINGSHOT_UNIT,
  clamp,
  computeSlingshotPreview,
  evalGravityWellY,
  getSlingshotLaunchPoint,
  lerp,
  smoothstep,
  type SimState,
} from '../gargantuaSim';
import { createParticlePool, syncParticlePool, MAX_SHARED_PARTICLES, type ParticlePool } from '../core/particles';
import { disposeObject3D } from '../core/environment';
import type { GargantuaScene, SceneContext } from '../core';
import { BlackHoleBillboard } from './slingshot/blackHole';
import { createSky, type Sky } from './slingshot/sky';
import { createProbe, makeGlowSprite, makeGlowTexture, type ProbeVisual } from './slingshot/probe';
import { AimPreview, LightTrail, createCurvatureGrid } from './slingshot/fx';

const DEG = Math.PI / 180;

interface BuoyVisual {
  group: THREE.Group;
  outerRing: THREE.Mesh;
  innerRing: THREE.Mesh;
  coreMesh: THREE.Mesh;
  beam: THREE.Mesh;
  glow: THREE.Sprite;
  outerMat: THREE.MeshBasicMaterial;
  innerMat: THREE.MeshBasicMaterial;
  coreMat: THREE.MeshStandardMaterial;
  beamMat: THREE.MeshBasicMaterial;
}

export class SlingshotScene implements GargantuaScene {
  public readonly scene = new THREE.Scene();
  public readonly camera = new THREE.PerspectiveCamera(50, 1, 0.1, 300);

  private readonly bh: BlackHoleBillboard;
  private readonly sky: Sky;
  private readonly glowTex = makeGlowTexture();
  private readonly probe: ProbeVisual;
  private readonly probeLight: THREE.PointLight;
  private readonly launchRing: THREE.Mesh;
  private readonly launchGlow: THREE.Sprite;
  private readonly preview = new AimPreview();
  private readonly trail = new LightTrail();
  private readonly grid = createCurvatureGrid();
  private readonly buoysGroup = new THREE.Group();
  private readonly buoys: BuoyVisual[] = [];
  private readonly particles: ParticlePool;
  private readonly buoyBeamGeo = new THREE.CylinderGeometry(0.05, 0.16, 3.2, 8, 1, true);
  private readonly buoyRingGeoA = new THREE.TorusGeometry(0.65, 0.045, 8, 28);
  private readonly buoyRingGeoB = new THREE.TorusGeometry(0.42, 0.035, 8, 22);
  private readonly buoyCoreGeo = new THREE.OctahedronGeometry(0.24, 0);

  // scene clock (slowed near the horizon: time dilation) and smoothed camera state
  private localTime = 0;
  private dilation = 0;
  private follow = 0;
  private readonly camTarget = new THREE.Vector3(0.4, -0.3, 0);
  private readonly tmpV = new THREE.Vector3();
  private readonly tmpV2 = new THREE.Vector3();
  private lastAimKey = '';
  private lastPreviewHit = false;
  private lastPreview: ReturnType<typeof computeSlingshotPreview> | null = null;

  private readonly raycaster = new THREE.Raycaster();
  private readonly ndcVec = new THREE.Vector2();
  private readonly orbitalPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly planeHit = new THREE.Vector3();

  constructor(private readonly ctx: SceneContext) {
    this.scene.background = new THREE.Color(0x02040a);
    this.scene.environment = ctx.envMap;

    // soft key from the accretion disk side, cool fill: the probe is lit like in the film
    const hemi = new THREE.HemisphereLight(0x8fb4ff, 0x20140a, 0.5);
    const key = new THREE.DirectionalLight(0xffd9aa, 2.4);
    key.position.set(-10, 6, 8);
    const rim = new THREE.DirectionalLight(0x6ab8ff, 1.2);
    rim.position.set(12, 5, -10);
    this.scene.add(hemi, key, rim);

    this.sky = createSky();
    this.scene.add(this.sky.group);

    this.bh = new BlackHoleBillboard(SLINGSHOT_HORIZON_R, 1.5, 5.2, 6.4, 0);
    this.scene.add(this.bh.mesh);

    this.scene.add(this.grid.lines);

    this.launchRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.8, 0.04, 8, 36),
      new THREE.MeshBasicMaterial({
        color: 0xffd9a0,
        transparent: true,
        opacity: 0.7,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.launchRing.rotation.x = Math.PI * 0.5;
    this.scene.add(this.launchRing);
    this.launchGlow = makeGlowSprite(this.glowTex, 0xffc070, 2.6, 0.5);
    this.scene.add(this.launchGlow);

    this.scene.add(this.preview.group);
    this.scene.add(this.trail.mesh);
    this.scene.add(this.buoysGroup);

    this.probe = createProbe(this.glowTex);
    this.scene.add(this.probe.root);
    this.probeLight = new THREE.PointLight(0x7fe6ff, 0, 12);
    this.scene.add(this.probeLight);

    this.particles = createParticlePool(MAX_SHARED_PARTICLES);
    this.scene.add(this.particles.mesh);
  }

  public setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  private makeBuoy(): BuoyVisual {
    const group = new THREE.Group();
    const outerMat = new THREE.MeshBasicMaterial({
      color: 0x00e6ff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const innerMat = new THREE.MeshBasicMaterial({
      color: 0xf6e29c,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0xf6e29c,
      emissive: 0x00e6ff,
      emissiveIntensity: 1.1,
      metalness: 0.5,
      roughness: 0.25,
    });
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x00e6ff,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const outerRing = new THREE.Mesh(this.buoyRingGeoA, outerMat);
    const innerRing = new THREE.Mesh(this.buoyRingGeoB, innerMat);
    const coreMesh = new THREE.Mesh(this.buoyCoreGeo, coreMat);
    const beam = new THREE.Mesh(this.buoyBeamGeo, beamMat);
    beam.position.y = 1.6;
    const glow = makeGlowSprite(this.glowTex, 0x40f0ff, 2.8, 0.75);
    group.add(outerRing, innerRing, coreMesh, beam, glow);
    this.buoysGroup.add(group);
    return { group, outerRing, innerRing, coreMesh, beam, glow, outerMat, innerMat, coreMat, beamMat };
  }

  public update(dt: number, sim: SimState): void {
    const profile = this.ctx.getProfile();
    const tier = profile.tier;
    const cdt = Math.min(0.1, Math.max(0, dt));
    const flying = sim.m4SubState === 'flying';
    const winning = sim.phase === 'winning';
    const cineT = winning ? smoothstep(0, 1, sim.cinematicTimer / Math.max(0.1, sim.cinematicDuration)) : 0;

    // ---- time dilation: slows the scene clock and adds light warp near the horizon
    const probeR = Math.hypot(sim.m4ProbeX, sim.m4ProbeZ);
    const prox = flying || winning ? clamp(1 - (probeR - SLINGSHOT_HORIZON_R) / (SLINGSHOT_HORIZON_R * 2.6), 0, 1) : 0;
    this.dilation += (prox - this.dilation) * (1 - Math.exp(-cdt * 4));
    const dil = this.dilation * this.dilation * (3 - 2 * this.dilation);
    this.localTime += cdt * (1 - 0.7 * dil);
    const T = this.localTime;

    // ---- camera: cinematic 3/4 view, slow orbit drift, follow on launch, return when aiming again
    const followTarget = flying || winning ? 1 : 0;
    this.follow += (followTarget - this.follow) * (1 - Math.exp(-cdt * (followTarget > this.follow ? 1.8 : 1.2)));
    const f = this.follow * this.follow * (3 - 2 * this.follow);

    const aspect = Math.max(0.5, this.camera.aspect);
    const pull = clamp(1.32 / Math.max(0.75, aspect), 1.0, 1.38);
    const portrait = clamp((1.0 - aspect) / 0.45, 0, 1);
    const baseElev = lerp(19, 27, portrait) * DEG;
    const elev = baseElev + (4 * Math.sin(T * 0.13) - 6 * f - 3 * cineT) * DEG;
    const az = (10 * Math.sin(T * 0.085) + 4 * Math.sin(T * 0.23) + f * 18 * Math.sign(sim.m4ProbeX + 0.001) * -0.3) * DEG;
    const dist = lerp(25 * pull, 17, f) * (1 - 0.1 * dil) * lerp(1, 0.85, cineT);

    // look target: slightly above the hole so it sits in the upper half and the HUD stays clear
    const baseTargetY = lerp(0.6, 1.2, portrait);
    this.tmpV.set(lerp(0.2, sim.m4ProbeX * 0.6, f), lerp(baseTargetY, sim.m4ProbeY, f * 0.6), lerp(0.4, sim.m4ProbeZ * 0.5, f));
    if (winning) this.tmpV.set(lerp(0.2, sim.m4ProbeX * 0.3, cineT), baseTargetY, 0);
    this.camTarget.lerp(this.tmpV, 1 - Math.exp(-cdt * 3.5));

    const shake = sim.shake * 0.12;
    this.camera.position.set(
      this.camTarget.x + dist * Math.cos(elev) * Math.sin(az) + Math.sin(sim.time * 38) * shake,
      this.camTarget.y + dist * Math.sin(elev) + Math.cos(sim.time * 34) * shake,
      this.camTarget.z + dist * Math.cos(elev) * Math.cos(az),
    );
    this.camera.lookAt(this.camTarget);
    const fov = 50 - 6 * dil;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();

    // ---- black hole + sky
    const toCam = this.tmpV2.copy(this.camera.position);
    const sinElev = clamp(toCam.y / Math.max(0.01, toCam.length()), 0.12, 0.95);
    this.bh.update(this.camera, T, sinElev * 0.85, tier, dil);
    const pr = this.ctx.renderer.getPixelRatio();
    this.sky.setTier(tier);
    this.sky.update(T, cdt, this.camera.position, pr, this.camera.position.x * 0.5, this.camera.position.z * 0.5);

    // ---- launch pad
    const launch = getSlingshotLaunchPoint(sim.level);
    const ly = evalGravityWellY(launch.x, launch.z) + 0.08;
    this.launchRing.position.set(launch.x, ly, launch.z);
    this.launchRing.scale.setScalar(1 + 0.06 * Math.sin(T * 3));
    this.launchGlow.position.set(launch.x, ly + 0.1, launch.z);
    this.launchRing.visible = this.launchGlow.visible = sim.m4SubState === 'aiming';

    // ---- predicted path (recomputed only when the aim changes)
    if (sim.m4SubState === 'aiming' && !winning) {
      const key = `${sim.level}:${sim.m4AngleDeg.toFixed(2)}:${sim.m4Power.toFixed(2)}`;
      if (key !== this.lastAimKey || !this.lastPreview) {
        this.lastAimKey = key;
        this.lastPreview = computeSlingshotPreview(sim.level, sim.m4AngleDeg, sim.m4Power);
        this.lastPreviewHit = this.lastPreview.hitsHorizon;
      }
      this.preview.update(this.lastPreview.points, this.lastPreviewHit, T, pr);
    } else {
      this.preview.hide();
    }

    // ---- light trail
    this.trail.update(sim.m4Trail, this.camera.position, profile.enablePostGlow ? 1 : 0.6);
    if (!flying && !winning) this.trail.mesh.visible = sim.m4Trail.length >= 2;

    // ---- beacons
    while (this.buoys.length < sim.m4Buoys.length) this.buoys.push(this.makeBuoy());
    for (let i = 0; i < this.buoys.length; i += 1) {
      const bv = this.buoys[i]!;
      const bd = sim.m4Buoys[i];
      if (!bd) {
        bv.group.visible = false;
        continue;
      }
      bv.group.visible = true;
      const by = evalGravityWellY(bd.rx, bd.rz) + 0.5 + Math.sin(T * 2.4 + i * 1.7) * 0.14;
      bv.group.position.set(bd.rx, by, bd.rz);
      bv.outerRing.rotation.x = T * 1.4 + i;
      bv.outerRing.rotation.y = T * 1.1;
      bv.innerRing.rotation.y = -T * 1.9;
      bv.coreMesh.rotation.y = T * 2.2;
      const pulse = 0.8 + 0.2 * Math.sin(T * 4 + i);
      bv.glow.visible = profile.enablePostGlow;
      (bv.glow.material as THREE.SpriteMaterial).opacity = (bd.collected ? 0.35 : 0.75) * pulse;
      bv.beam.visible = false;
      bv.beamMat.opacity = 0.12 + 0.06 * pulse;
      if (bd.collected) {
        bv.outerMat.color.setHex(0x10b981);
        bv.innerMat.color.setHex(0xa7f3d0);
        bv.coreMat.color.setHex(0x10b981);
        bv.coreMat.emissive.setHex(0x10b981);
        (bv.glow.material as THREE.SpriteMaterial).color.setHex(0x34d399);
        bv.group.scale.setScalar(0.72);
      } else {
        bv.outerMat.color.setHex(0x00e6ff);
        bv.innerMat.color.setHex(0xf6e29c);
        bv.coreMat.color.setHex(0xf6e29c);
        bv.coreMat.emissive.setHex(0x00e6ff);
        (bv.glow.material as THREE.SpriteMaterial).color.setHex(0x40f0ff);
        bv.group.scale.setScalar(1.0);
      }
    }

    // ---- probe
    this.probe.root.position.set(sim.m4ProbeX, sim.m4ProbeY, sim.m4ProbeZ);
    const yawAng =
      sim.m4SubState === 'aiming' ? -(sim.m4AngleDeg * Math.PI) / 180 : -Math.atan2(sim.m4ProbeVz, sim.m4ProbeVx);
    this.probe.root.rotation.set(0, yawAng, 0);
    const thrusting = flying || winning;
    // gentle roll and bob while aiming gives life
    this.probe.root.rotation.x = Math.sin(T * 1.3) * 0.05 + (thrusting ? 0 : 0.03);
    this.probe.update(T, thrusting ? 1 : 0.12);
    this.probeLight.position.set(sim.m4ProbeX, sim.m4ProbeY + 0.6, sim.m4ProbeZ);
    this.probeLight.intensity = profile.enablePostGlow && thrusting ? 4 : 0;

    syncParticlePool(this.particles, sim.particles, profile.particleScale);
  }

  public aimFromNdc(ndcX: number, ndcY: number, sim: SimState): { angleDeg: number; power: number } | null {
    this.camera.updateMatrixWorld();
    this.ndcVec.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.ndcVec, this.camera);
    if (!this.raycaster.ray.intersectPlane(this.orbitalPlane, this.planeHit)) return null;

    const launch = getSlingshotLaunchPoint(sim.level);
    const dx = this.planeHit.x - launch.x;
    const dz = this.planeHit.z - launch.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.35) return null;

    const deg = (Math.atan2(dz, dx) * 180) / Math.PI;
    const power = (dist / (SLINGSHOT_UNIT * 0.56)) * 100;
    return { angleDeg: clamp(deg, -82, 82), power: clamp(power, 22, 100) };
  }

  public dispose(): void {
    this.sky.dispose();
    this.probe.dispose();
    this.preview.dispose();
    this.trail.dispose();
    this.grid.dispose();
    this.buoyBeamGeo.dispose();
    this.buoyRingGeoA.dispose();
    this.buoyRingGeoB.dispose();
    this.buoyCoreGeo.dispose();
    this.glowTex.dispose();
    this.scene.traverse((n) => {
      if (n instanceof THREE.Sprite) n.material.dispose();
    });
    disposeObject3D(this.scene);
  }
}

export function createSlingshotScene(ctx: SceneContext): SlingshotScene {
  return new SlingshotScene(ctx);
}
