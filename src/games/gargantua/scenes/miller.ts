import * as THREE from 'three';
import { clamp, getMillerTargetSpec, lerp, smoothstep, type SimState } from '../gargantuaSim';
import { createStarfield } from '../core/starfield';
import { createParticlePool, syncParticlePool, MAX_SHARED_PARTICLES, type ParticlePool } from '../core/particles';
import { createEnduranceStation } from '../core/props';
import { setupStandardLights, disposeObject3D } from '../core/environment';
import type { GargantuaScene, SceneContext } from '../core';
import { createSkyDome, createRain } from './miller/sky';
import { createOcean, createGiantWave, type WaveHandle } from './miller/water';
import { createDetailedRanger, disposeRangerTextures, getGlowTexture, type RangerRig } from './miller/ranger';

/*
 * Miller's planet: shallow endless ocean (reflective shader with a wake), overcast moving sky with faint
 * Gargantua, a giant deforming tidal wave with foam, mist and spray, rain, and a detailed Ranger seen from a
 * chase camera that shakes as the wave closes. Quality comes from ctx.getProfile().
 */

interface MillerItemVisual {
  group: THREE.Group;
  kind: 'fuel' | 'debris';
  glow: THREE.Sprite;
  ring: THREE.Mesh;
  shadow: THREE.Mesh;
}

interface TierCfg {
  skyOct: number;
  waterOct: number;
  oceanSeg: number;
  waveSegZ: number;
  spray: number;
  rain: number;
}

const TIERS: Record<string, TierCfg> = {
  high: { skyOct: 5, waterOct: 4, oceanSeg: 72, waveSegZ: 110, spray: 520, rain: 360 },
  med: { skyOct: 4, waterOct: 3, oceanSeg: 48, waveSegZ: 80, spray: 300, rain: 200 },
  low: { skyOct: 3, waterOct: 2, oceanSeg: 32, waveSegZ: 56, spray: 140, rain: 90 },
};

export class MillerScene implements GargantuaScene {
  public readonly scene = new THREE.Scene();
  public readonly camera = new THREE.PerspectiveCamera(54, 1, 0.1, 400);

  private readonly cfg: TierCfg;
  private readonly sky: ReturnType<typeof createSkyDome>;
  private readonly ocean: ReturnType<typeof createOcean>;
  private readonly wave: WaveHandle;
  private readonly rain: ReturnType<typeof createRain>;
  private readonly ranger: RangerRig;
  private readonly pointLight: THREE.PointLight;
  private readonly stageDropMesh: THREE.Mesh;
  private readonly stars: THREE.Points;
  private readonly endurance: ReturnType<typeof createEnduranceStation>;
  private readonly itemsGroup = new THREE.Group();
  private readonly itemMap = new Map<number, MillerItemVisual>();
  private readonly particles: ParticlePool;
  private readonly lights: Array<{ l: THREE.Light; base: number }> = [];
  private readonly fog: THREE.FogExp2;
  private readonly cue: THREE.Mesh;
  private readonly cueMat: THREE.MeshBasicMaterial;
  private waveDist = 12;
  private thrust = 0;
  private visRoll = 0;
  private lastTime = 0;

  constructor(private readonly ctx: SceneContext) {
    const tier = ctx.getProfile().tier;
    this.cfg = TIERS[tier] ?? (TIERS['med'] as TierCfg);
    this.scene.background = new THREE.Color(0x45515a);
    this.scene.environment = ctx.envMap;
    this.scene.environmentIntensity = 0.55;
    this.fog = new THREE.FogExp2(0x77878f, 0.012);
    this.scene.fog = this.fog;
    setupStandardLights(this.scene);
    for (const ch of this.scene.children) {
      if (ch instanceof THREE.Light) this.lights.push({ l: ch, base: ch.intensity });
    }

    this.sky = createSkyDome(this.cfg.skyOct);
    this.scene.add(this.sky.mesh);

    this.stars = createStarfield(420, 65, 110);
    this.scene.add(this.stars);

    this.endurance = createEnduranceStation();
    this.endurance.root.scale.setScalar(0.36);
    this.endurance.root.position.set(7, 16, -42);
    this.scene.add(this.endurance.root);

    this.ocean = createOcean(this.cfg.waterOct, this.cfg.oceanSeg);
    this.scene.add(this.ocean.mesh);

    this.wave = createGiantWave(this.cfg.waterOct, this.cfg.spray, this.cfg.waveSegZ);
    this.scene.add(this.wave.group);

    this.rain = createRain(this.cfg.rain);
    this.scene.add(this.rain.lines);

    this.ranger = createDetailedRanger();
    this.scene.add(this.ranger.root);

    this.pointLight = new THREE.PointLight(0x00e6ff, 4.5, 14);
    this.scene.add(this.pointLight);

    this.stageDropMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.34, 1.8, 10),
      new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.35 }),
    );
    this.stageDropMesh.rotation.x = Math.PI * 0.5;
    this.stageDropMesh.visible = false;
    this.scene.add(this.stageDropMesh);

    this.scene.add(this.itemsGroup);

    // Rear-view cue: the wave chases from the left side, outside the straight play view, so a red edge glow
    // on the left of the screen (strength = wave closeness) tells the player how near it is.
    const cc = document.createElement('canvas');
    cc.width = 64;
    cc.height = 4;
    const cg = cc.getContext('2d');
    if (cg) {
      const gr = cg.createLinearGradient(0, 0, 64, 0);
      gr.addColorStop(0, 'rgba(255,70,50,1)');
      gr.addColorStop(0.35, 'rgba(255,70,50,0.35)');
      gr.addColorStop(1, 'rgba(255,70,50,0)');
      cg.fillStyle = gr;
      cg.fillRect(0, 0, 64, 4);
    }
    this.cueMat = new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(cc),
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
      fog: false,
    });
    this.cue = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.cueMat);
    this.cue.renderOrder = 999;
    this.cue.frustumCulled = false;
    this.camera.add(this.cue);
    this.scene.add(this.camera);
    this.particles = createParticlePool(MAX_SHARED_PARTICLES);
    this.scene.add(this.particles.mesh);
  }

  public setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  private makeItem(kind: 'fuel' | 'debris'): MillerItemVisual {
    const group = new THREE.Group();
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: getGlowTexture(),
        color: kind === 'fuel' ? 0x38e8ff : 0xff5a3c,
        transparent: true,
        opacity: kind === 'fuel' ? 0.85 : 0.35,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    glow.scale.setScalar(kind === 'fuel' ? 3.4 : 2.6);
    if (kind === 'fuel') {
      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.58, 0),
        new THREE.MeshStandardMaterial({
          color: 0x00e6ff,
          emissive: 0x00e6ff,
          emissiveIntensity: 1.1,
          roughness: 0.15,
          metalness: 0.3,
          transparent: true,
          opacity: 0.9,
        }),
      );
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.82, 0.055, 8, 22),
        new THREE.MeshStandardMaterial({ color: 0xd4af37, emissive: 0xd4af37, emissiveIntensity: 0.5, metalness: 0.85, roughness: 0.25 }),
      );
      group.add(core, ring);
    } else {
      const rock = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.75, 0),
        new THREE.MeshStandardMaterial({ color: 0x3a4655, emissive: 0xef4444, emissiveIntensity: 0.3, roughness: 0.68, metalness: 0.45, flatShading: true }),
      );
      const shard = new THREE.Mesh(
        new THREE.ConeGeometry(0.28, 1.1, 5),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, emissive: 0xef4444, emissiveIntensity: 0.2, roughness: 0.5, metalness: 0.6, flatShading: true }),
      );
      shard.position.set(0.5, 0.45, 0);
      shard.rotation.z = -0.7;
      group.add(rock, shard);
    }
    group.add(glow);
    // Outline ring (faces the straight camera) and a glow patch on the water under the item.
    const col = kind === 'fuel' ? 0x38e8ff : 0xff3a2a;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(kind === 'fuel' ? 1.05 : 1.15, kind === 'fuel' ? 1.22 : 1.36, 28),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.95, fog: false, side: THREE.DoubleSide }),
    );
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(1.5, 24),
      new THREE.MeshBasicMaterial({
        map: getGlowTexture(),
        color: col,
        transparent: true,
        opacity: 0.7,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    shadow.rotation.x = -Math.PI / 2;
    return { group, kind, glow, ring, shadow };
  }

  public update(dt: number, sim: SimState): void {
    const profile = this.ctx.getProfile();
    const spec = getMillerTargetSpec(sim.level);
    const altitude = clamp(sim.m2Progress / 100, 0, 1);
    const cineT =
      sim.phase === 'winning' ? smoothstep(0, 1, sim.cinematicTimer / Math.max(0.1, sim.cinematicDuration)) : 0;
    const effAlt = clamp(altitude + cineT * 0.35, 0, 1);
    const time = sim.time;
    const frameDt = clamp(dt || time - this.lastTime, 0, 0.1);
    this.lastTime = time;

    // Smoothed wave distance (a collapse jumps the sim value; the visual wave pulls back quickly but smoothly).
    const target = sim.m2WaveDistance;
    this.waveDist += (target - this.waveDist) * Math.min(1, frameDt * (target < this.waveDist ? 6 : 3));
    const tension = clamp(1 - this.waveDist / 17, 0, 1);
    const dim = 1 - 0.42 * tension * (1 - effAlt);
    const surfaceVis = clamp(1 - smoothstep(0.58, 0.96, effAlt), 0, 1);

    // Sky and background follow the camera.
    this.sky.mesh.position.copy(this.camera.position);
    this.sky.mat.uniforms['uTime']!.value = time;
    this.sky.mat.uniforms['uSpace']!.value = smoothstep(0.22, 0.88, effAlt);
    this.sky.mat.uniforms['uDim']!.value = dim;
    this.stars.visible = effAlt > 0.22;
    (this.stars.material as THREE.PointsMaterial).opacity = smoothstep(0.22, 0.85, effAlt);
    this.fog.color.setRGB(0.47 * dim, 0.53 * dim, 0.58 * dim).lerp(new THREE.Color(0x0a1424), smoothstep(0.3, 0.9, effAlt));
    this.fog.density = 0.011 * (1 - smoothstep(0.3, 0.9, effAlt)) + 0.002;
    for (const { l, base } of this.lights) l.intensity = base * (0.45 + 0.55 * dim);

    const enduVis = smoothstep(0.32, 0.96, effAlt);
    this.endurance.root.visible = enduVis > 0.02;
    this.endurance.root.position.set(6.5, lerp(24, 10.5, enduVis), -36);
    this.endurance.root.rotation.z = time * 0.7;

    // Ranger: placement, banking, hover bob, thrusters
    const bob = Math.sin(time * 2.1) * 0.05;
    this.ranger.root.position.set(sim.m2X, sim.m2Y + bob, 0);
    this.visRoll += (clamp(sim.m2Roll * 0.3, -0.2, 0.2) - this.visRoll) * Math.min(1, frameDt * 6);
    this.ranger.root.rotation.set(clamp(sim.m2Pitch, -0.3, 0.3), -this.visRoll * 0.2, this.visRoll);
    this.ranger.stageOneGroup.visible = !sim.m2Staged;
    this.thrust += ((sim.m2Burning ? 1 : 0.25) - this.thrust) * Math.min(1, frameDt * 9);
    const thrustScale = sim.m2Burning ? (sim.m2Staged ? 1.65 : 1.2) : 0.35;
    const flick = 0.88 + 0.24 * Math.sin(time * 46) + 0.08 * Math.sin(time * 91);
    this.ranger.leftFlame.scale.set(1, 1, thrustScale * flick);
    this.ranger.rightFlame.scale.set(1, 1, thrustScale * (flick * 0.96 + 0.04));
    const flameHex = sim.m2Staged ? 0x00e6ff : 0xfbbf24;
    (this.ranger.leftFlame.material as THREE.MeshBasicMaterial).color.setHex(flameHex);
    (this.ranger.rightFlame.material as THREE.MeshBasicMaterial).color.setHex(flameHex);
    for (const g of this.ranger.glows) g.material.opacity = 0.25 + 0.6 * this.thrust;
    for (const m of this.ranger.coreMats) m.opacity = 0.4 + 0.6 * this.thrust;
    this.pointLight.position.set(sim.m2X, sim.m2Y + 0.2, 2.4);
    this.pointLight.color.setHex(sim.m2Staged ? 0x00e6ff : 0xffb040);
    this.pointLight.intensity = profile.enablePostGlow ? (sim.m2Burning ? 5.2 : 1.5) : 0;
    this.ranger.root.visible = !(sim.m2Invuln > 0 && Math.floor(time * 16) % 2 === 0);

    if (sim.m2StageDrop && sim.m2StageDrop.active) {
      this.stageDropMesh.visible = true;
      this.stageDropMesh.position.set(sim.m2StageDrop.x, sim.m2StageDrop.y, sim.m2StageDrop.z);
      this.stageDropMesh.rotation.set(sim.m2StageDrop.rx, 0, sim.m2StageDrop.rz);
    } else {
      this.stageDropMesh.visible = false;
    }

    // Ocean and giant wave
    const sink = smoothstep(0.35, 0.96, effAlt) * 12;
    this.ocean.mesh.position.set(this.camera.position.x, -sink, this.camera.position.z - 40);
    const ou = this.ocean.mat.uniforms;
    ou['uTime']!.value = time;
    ou['uOpacity']!.value = surfaceVis;
    ou['uDim']!.value = dim;
    const front = -4.5 - this.waveDist * 0.95;
    ou['uFront']!.value = front;
    (ou['uRanger']!.value as THREE.Vector3).set(sim.m2X, sim.m2Y - sink, 0);
    ou['uThrust']!.value = this.thrust * (1 - smoothstep(0.3, 0.7, effAlt));
    ou['uTension']!.value = tension;
    this.ocean.mesh.visible = surfaceVis > 0.02;

    const waveH = (17 + 15 * tension) * (0.55 + 0.6 * spec.waveHeightFactor) * (1 - smoothstep(0.38, 0.96, effAlt) * 0.7);
    const size = this.ctx.renderer.getDrawingBufferSize(new THREE.Vector2());
    const px = size.y / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    this.wave.group.position.set(front, -sink, 0);
    this.wave.set(time, waveH, surfaceVis * 0.97, dim, tension, px);
    this.wave.setSprayCount(this.cfg.spray * clamp(profile.particleScale, 0.3, 1));

    const ru = this.rain.mat.uniforms;
    ru['uTime']!.value = time;
    (ru['uCam']!.value as THREE.Vector3).copy(this.camera.position);
    ru['uSpeed']!.value = sim.m2Burning ? 1 : 0.4;
    ru['uStrength']!.value = (0.7 + 0.5 * tension) * (1 - smoothstep(0.2, 0.55, effAlt));
    this.rain.lines.visible = effAlt < 0.6;

    // Fuel cells and debris
    const seenIds = new Set<number>();
    for (const item of sim.m2Items) {
      seenIds.add(item.id);
      let vis = this.itemMap.get(item.id);
      if (!vis) {
        vis = this.makeItem(item.kind);
        this.itemsGroup.add(vis.group, vis.ring, vis.shadow);
        this.itemMap.set(item.id, vis);
      }
      vis.group.position.set(item.x, item.y, item.z);
      vis.group.rotation.set(item.rx, item.ry, item.rz);
      vis.ring.position.set(item.x, item.y, item.z);
      vis.ring.scale.setScalar(1 + 0.08 * Math.sin(time * 6 + item.id));
      vis.shadow.position.set(item.x, 0.12 - sink, item.z);
      const hs = clamp(1.6 - item.y * 0.12, 0.5, 1.4);
      vis.shadow.scale.setScalar(hs);
      (vis.shadow.material as THREE.MeshBasicMaterial).opacity = 0.75 * surfaceVis;
      const pulse = 1 + 0.12 * Math.sin(time * 5 + item.id);
      vis.glow.scale.setScalar((vis.kind === 'fuel' ? 3.4 : 2.6) * pulse);
    }
    for (const [id, vis] of this.itemMap.entries()) {
      if (!seenIds.has(id)) {
        this.itemsGroup.remove(vis.group, vis.ring, vis.shadow);
        disposeObject3D(vis.group);
        vis.glow.material.dispose();
        vis.ring.geometry.dispose();
        (vis.ring.material as THREE.Material).dispose();
        vis.shadow.geometry.dispose();
        (vis.shadow.material as THREE.Material).dispose();
        this.itemMap.delete(id);
      }
    }

    // Straight chase camera: directly behind the Ranger on the travel axis (-z), slightly above, looking
    // forward with no yaw, so screen left/right = world -x/+x. Tension only adds rumble and a small FOV widening.
    const rumble = sim.shake * 0.18 + tension * tension * 0.12;
    const camX = sim.m2X * 0.95;
    const chaseY = lerp(sim.m2Y * 0.7 + 2.6, sim.m2Y + 3.8, cineT);
    const chaseZ = lerp(9.5, 11.4, cineT);
    this.camera.position.set(
      lerp(camX, sim.m2X * 0.35 + 2.2, cineT) + Math.sin(time * 41) * rumble,
      chaseY + Math.cos(time * 37) * rumble + Math.sin(time * 1.7) * 0.04,
      chaseZ,
    );
    this.camera.lookAt(
      this.camera.position.x,
      lerp(sim.m2Y * 0.7 + 1.6, sim.m2Y + 2.2, cineT),
      -30,
    );
    const aspect = this.camera.aspect;
    const fov = (aspect < 0.8 ? 62 : 54) + tension * 5;
    if (Math.abs(this.camera.fov - fov) > 0.05) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    // Rear cue strip on the left screen edge (1 unit at distance 1 plane scaled to the view).
    const vh = 2 * Math.tan((this.camera.fov * Math.PI) / 360);
    const vw = vh * aspect;
    const cueW = vw * 0.3;
    this.cue.scale.set(cueW, vh, 1);
    this.cue.position.set(-vw / 2 + cueW / 2, 0, -1);
    this.cueMat.opacity = surfaceVis * clamp(tension * 1.1, 0, 0.85) * (0.8 + 0.2 * Math.sin(time * (4 + 8 * tension)));

    syncParticlePool(this.particles, sim.particles, profile.particleScale);
  }

  public dispose(): void {
    disposeRangerTextures(this.ranger.root);
    this.scene.traverse((n) => {
      if (n instanceof THREE.Sprite) n.material.dispose();
    });
    this.cueMat.map?.dispose();
    this.cueMat.dispose();
    this.cue.geometry.dispose();
    disposeObject3D(this.scene);
    this.itemMap.clear();
  }
}

export function createMillerScene(ctx: SceneContext): MillerScene {
  return new MillerScene(ctx);
}
