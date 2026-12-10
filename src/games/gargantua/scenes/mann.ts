/*
 * Mann's frozen planet: cinematic ice scene. Parts live in ./mann/ (sky with frozen cloud layers, terrain with
 * haze and parallax, floating slabs, ice shader, GPU snow, dust/glow FX, turret rig, cockpit frame).
 * Gameplay geometry (turret pivot, camera, block/bolt coordinates) is unchanged from the sim.
 */
import * as THREE from 'three';
import { clamp, lerp, smoothstep, type SimState } from '../gargantuaSim';
import { createParticlePool, syncParticlePool, MAX_SHARED_PARTICLES, type ParticlePool } from '../core/particles';
import { createRangerWedgeMesh } from '../core/props';
import { disposeObject3D } from '../core/environment';
import type { GargantuaScene, SceneContext } from '../core';
import { octavesForTier, type Part } from './mann/glsl';
import { createSky } from './mann/sky';
import { createTerrain, createMist } from './mann/terrain';
import { createSlabs } from './mann/slabs';
import { createIceMaterial, createIceChunkGeometry, createShardGeometry } from './mann/ice';
import { createFallingPoints } from './mann/points';
import { createSoftPoints } from './mann/fx';
import { createTurret } from './mann/turret';
import { createFrame } from './mann/frame';

const MAX_ICE_SHARDS = 110;

interface IceBlockVisual {
  group: THREE.Group;
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  lastHp: number;
  hit: number;
  r: number;
  x: number;
  y: number;
  z: number;
}

const SHIELD_VERT = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vWorldPos;
  varying vec3 vLocal;
  void main() {
    vLocal = position;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SHIELD_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uHitFlash;
  uniform vec3 uColor;
  varying vec3 vNormalW;
  varying vec3 vWorldPos;
  varying vec3 vLocal;

  void main() {
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 N = normalize(vNormalW);
    float rim = pow(1.0 - abs(dot(N, V)), 2.2);

    float lat = sin(vLocal.y * 14.0 - uTime * 4.2);
    float lon = sin(atan(vLocal.z, vLocal.x) * 12.0 + uTime * 1.6);
    float grid = smoothstep(0.68, 0.98, abs(lat * lon));

    float pulse = 0.78 + 0.22 * sin(uTime * 3.8 + vLocal.y * 4.0);
    float alpha = clamp(rim * 0.5 + grid * 0.16 + uHitFlash * 0.42, 0.03, 0.85) * pulse;
    vec3 col = mix(uColor, vec3(1.0, 0.95, 0.95), uHitFlash * 0.65);
    gl_FragColor = vec4(col, alpha);
  }
`;


export class MannScene implements GargantuaScene {
  public readonly scene = new THREE.Scene();
  public readonly camera = new THREE.PerspectiveCamera(54, 1, 0.1, 700);

  private readonly parts: Part[] = [];
  private readonly sky = createSky();
  private readonly terrain;
  private readonly frame = createFrame();
  private readonly turret = createTurret();
  private readonly snow;
  private readonly crystals;
  private readonly dust = createSoftPoints({ max: 220, additive: false, opacity: 0.55, gravity: 1.2, drag: 1.6, grow: 2.2 });
  private readonly glow = createSoftPoints({ max: 90, additive: true, opacity: 0.9, gravity: 0.0, drag: 3.0, grow: -0.6 });
  private readonly mannRanger: ReturnType<typeof createRangerWedgeMesh>;
  private readonly mannMuzzleLight = new THREE.PointLight(0x00e6ff, 0, 12);
  private readonly mannShieldMat: THREE.ShaderMaterial;
  private readonly mannBlocksGroup = new THREE.Group();
  private readonly mannBlockMap = new Map<number, IceBlockVisual>();
  private readonly mannBoltsGroup = new THREE.Group();
  private readonly mannBoltPool: THREE.Group[] = [];
  private readonly boltCoreGeo: THREE.CylinderGeometry;
  private readonly boltGlowGeo: THREE.CylinderGeometry;
  private readonly boltMats: Record<'n' | 'o', { core: THREE.MeshBasicMaterial; glow: THREE.MeshBasicMaterial }>;
  private readonly mannShardInstanced: THREE.InstancedMesh;
  private readonly shardMat: THREE.ShaderMaterial;
  private readonly mannShardDummy = new THREE.Object3D();
  private readonly mannShardColor = new THREE.Color();
  private readonly mannParticles: ParticlePool;
  private readonly iceMats = new Set<THREE.ShaderMaterial>();
  private readonly slabs;
  private readonly mist;

  private prevFlash = 0;
  private readonly sizeVec = new THREE.Vector2();
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndcVec = new THREE.Vector2();

  constructor(private readonly ctx: SceneContext) {
    const tier = ctx.getProfile().tier;
    this.scene.background = new THREE.Color(0x5a7a99);
    this.scene.environment = ctx.envMap;

    // lights: cold sky, pale low sun, cyan rim from the ice
    this.scene.add(new THREE.HemisphereLight(0x8fc4ff, 0x1a2a3c, 0.9));
    const sun = new THREE.DirectionalLight(0xffd2a0, 2.0);
    sun.position.set(-14, 5, -22);
    this.scene.add(sun);
    const rim = new THREE.DirectionalLight(0x4cc9ff, 1.0);
    rim.position.set(12, 8, 14);
    this.scene.add(rim);

    this.scene.add(this.sky.object);
    this.terrain = createTerrain(tier);
    this.scene.add(this.terrain.object);
    this.mist = createMist(tier === 'high' ? 2 : 1);
    this.scene.add(this.mist.object);
    this.slabs = createSlabs(tier === 'high' ? 4 : tier === 'med' ? 3 : 2);
    this.scene.add(this.slabs.object);

    this.mannRanger = createRangerWedgeMesh(true);
    this.mannRanger.root.position.set(0, 0.68, 0);
    this.scene.add(this.mannRanger.root);
    this.scene.add(this.turret.root);
    this.turret.pitch.add(this.mannMuzzleLight);
    this.mannMuzzleLight.position.set(0, 0.1, -1.9);

    // shield dome (hull indicator)
    this.mannShieldMat = new THREE.ShaderMaterial({
      vertexShader: SHIELD_VERT,
      fragmentShader: SHIELD_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uHitFlash: { value: 0 },
        uColor: { value: new THREE.Color(0x00e6ff) },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const shieldDome = new THREE.Mesh(
      new THREE.SphereGeometry(2.55, 34, 18, 0, Math.PI * 2, 0, Math.PI * 0.56),
      this.mannShieldMat,
    );
    shieldDome.position.set(0, 0.05, 0);
    this.scene.add(shieldDome);

    // blowing snow (a wide box around the play area) and glittering ice crystals under the slabs
    const nSnow = tier === 'high' ? 700 : tier === 'med' ? 420 : 220;
    this.snow = createFallingPoints({
      count: nSnow, box: new THREE.Vector3(46, 18, 40), center: new THREE.Vector3(0, 0, -12),
      wind: new THREE.Vector3(2.4, 0, 0.5), fall: 0.9, size: 0.11, color: 0xe8f4ff, opacity: 0.85, sparkle: 0, seed: 77177,
    });
    this.scene.add(this.snow.object);
    this.crystals = createFallingPoints({
      count: tier === 'high' ? 110 : tier === 'med' ? 70 : 36,
      box: new THREE.Vector3(70, 22, 40), center: new THREE.Vector3(0, 0, -30),
      wind: new THREE.Vector3(0.4, 0, 0), fall: 1.5, size: 0.22, color: 0xbfeaff, opacity: 1.0, sparkle: 1.0, additive: true, seed: 991,
    });
    this.scene.add(this.crystals.object);

    this.parts.push(
      this.sky, this.terrain, this.mist, this.slabs, this.snow, this.crystals, this.dust, this.glow, this.frame,
    );
    this.scene.add(this.dust.object, this.glow.object);

    this.scene.add(this.mannBlocksGroup);
    this.scene.add(this.mannBoltsGroup);

    // bolts: white-hot core + additive glow, shared geometry and materials
    this.boltCoreGeo = new THREE.CylinderGeometry(0.035, 0.035, 1.7, 6);
    this.boltCoreGeo.rotateX(Math.PI * 0.5);
    this.boltGlowGeo = new THREE.CylinderGeometry(0.14, 0.14, 2.1, 8);
    this.boltGlowGeo.rotateX(Math.PI * 0.5);
    const mk = (hex: number, op: number): THREE.MeshBasicMaterial =>
      new THREE.MeshBasicMaterial({
        color: hex, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false,
      });
    this.boltMats = {
      n: { core: mk(0xeaffff, 1), glow: mk(0x00c8ff, 0.42) },
      o: { core: mk(0xfffbe8, 1), glow: mk(0xffc84a, 0.5) },
    };

    // shards
    this.shardMat = createIceMaterial({ seed: 5.5, alpha: 0.88, detail: 0 });
    this.iceMats.add(this.shardMat);
    this.mannShardInstanced = new THREE.InstancedMesh(createShardGeometry(), this.shardMat, MAX_ICE_SHARDS);
    this.mannShardInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mannShardInstanced.frustumCulled = false;
    this.mannShardInstanced.count = 0;
    this.mannShardInstanced.setColorAt(0, this.mannShardColor.setHex(0xffffff));
    this.scene.add(this.mannShardInstanced);

    this.mannParticles = createParticlePool(MAX_SHARED_PARTICLES);
    this.scene.add(this.mannParticles.mesh);

    this.scene.add(this.frame.object);
  }

  public setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.frame.setAspect(aspect);
  }

  private newBoltGroup(): THREE.Group {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(this.boltGlowGeo, this.boltMats.n.glow), new THREE.Mesh(this.boltCoreGeo, this.boltMats.n.core));
    return g;
  }

  public update(dt: number, sim: SimState): void {
    const profile = this.ctx.getProfile();
    const step = clamp(dt, 0, 0.1);
    const t = sim.time;
    const cineT =
      sim.phase === 'winning'
        ? smoothstep(0, 1, sim.cinematicTimer / Math.max(0.1, sim.cinematicDuration))
        : 0;

    // environment
    const oct = octavesForTier(profile.tier);
    this.sky.setQuality(oct);
    this.terrain.setQuality(oct);
    const flash = clamp(sim.m3SkyFlash, 0, 1);
    this.sky.setFlash(flash);
    this.terrain.setFlash(flash);
    this.sky.follow(this.camera.position);
    for (const p of this.parts) p.update(step, t);
    this.scene.environment = this.ctx.envMap;
    this.renderer_scale();
    this.snow.setCenterX(this.camera.position.x);

    // turret
    const overdrive = sim.m3OverdriveTimer > 0;
    const flashNorm = clamp(sim.m3MuzzleFlash / 0.12, 0, 1);
    const shot = sim.m3MuzzleFlash > this.prevFlash + 0.005;
    this.prevFlash = sim.m3MuzzleFlash;
    this.turret.setAim(sim.m3TurretYaw, sim.m3TurretPitch);
    this.turret.update(step, shot, profile.enablePostGlow ? flashNorm : 0, clamp(sim.m3OverdriveCharge / 100, 0, 1), overdrive, sim.phase === 'playing');
    if (shot) {
      // muzzle glow + a little frost kicked up in front of the barrels
      const yaw = sim.m3TurretYaw;
      const pit = sim.m3TurretPitch;
      const mx = Math.sin(yaw) * Math.cos(pit) * 1.8;
      const my = 1.45 + Math.sin(pit) * 1.8;
      const mz = -Math.cos(yaw) * Math.cos(pit) * 1.8;
      this.glow.spawn(mx, my, mz, 2, 0.4, 0.55, 0.1, overdrive ? 0xffd27a : 0x66f0ff, 0);
      this.dust.spawn(mx, my, mz, 3, 0.8, 0.12, 0.6, 0xcfe6ff, 0.2);
    }
    this.frame.setGlow(overdrive ? 0xf6e29c : sim.m3Hull >= 3 ? 0x00c8e6 : sim.m3Hull === 2 ? 0xd4af37 : 0xef4444);
    this.frame.setAmount(1 - cineT);
    this.frame.setHit(clamp(sim.m3ShieldHitFlash, 0, 1));

    // shield
    this.mannShieldMat.uniforms['uTime']!.value = t;
    this.mannShieldMat.uniforms['uHitFlash']!.value = sim.m3ShieldHitFlash;
    const shieldColor =
      sim.phase === 'winning'
        ? 0x10b981
        : sim.m3Hull >= 3 ? 0x00e6ff : sim.m3Hull === 2 ? 0xd4af37 : 0xef4444;
    (this.mannShieldMat.uniforms['uColor']!.value as THREE.Color).setHex(shieldColor);

    // ice blocks
    const seenBlocks = new Set<number>();
    for (let i = 0; i < sim.m3Blocks.length; i += 1) {
      const blk = sim.m3Blocks[i];
      if (!blk) continue;
      seenBlocks.add(blk.id);
      let vis = this.mannBlockMap.get(blk.id);
      if (!vis) {
        const group = new THREE.Group();
        const geo = createIceChunkGeometry(blk.r, blk.seed);
        const mat = createIceMaterial({ seed: blk.seed * 1.7, alpha: 0.74, detail: profile.tier === 'low' ? 0 : 1 });
        const mesh = new THREE.Mesh(geo, mat);
        group.add(mesh);
        this.mannBlocksGroup.add(group);
        this.iceMats.add(mat);
        vis = { group, mesh, mat, lastHp: blk.hp, hit: 0, r: blk.r, x: blk.x, y: blk.y, z: blk.z };
        this.mannBlockMap.set(blk.id, vis);
      }
      if (vis.lastHp !== blk.hp) {
        if (blk.hp < vis.lastHp) {
          vis.hit = 1;
          this.impact(blk.x, blk.y, blk.z, blk.r, false);
        }
        vis.lastHp = blk.hp;
        vis.mat.uniforms['uCrack']!.value = 1 - blk.hp / Math.max(1, blk.maxHp);
      }
      vis.hit = Math.max(0, vis.hit - step * 6);
      vis.mat.uniforms['uHit']!.value = vis.hit;
      vis.x = blk.x;
      vis.y = blk.y;
      vis.z = blk.z;
      vis.group.position.set(blk.x, blk.y, blk.z);
      vis.group.rotation.set(blk.rx, blk.ry, blk.rz);
    }
    for (const [id, vis] of this.mannBlockMap.entries()) {
      if (!seenBlocks.has(id)) {
        this.impact(vis.x, vis.y, vis.z, vis.r, true);
        this.mannBlocksGroup.remove(vis.group);
        this.iceMats.delete(vis.mat);
        disposeObject3D(vis.group);
        this.mannBlockMap.delete(id);
      }
    }
    for (const m of this.iceMats) m.uniforms['uTime']!.value = t;

    // laser bolts
    while (this.mannBoltPool.length < sim.m3Bolts.length) {
      const g = this.newBoltGroup();
      this.mannBoltsGroup.add(g);
      this.mannBoltPool.push(g);
    }
    for (let i = 0; i < this.mannBoltPool.length; i += 1) {
      const g = this.mannBoltPool[i];
      if (!g) continue;
      const b = sim.m3Bolts[i];
      if (!b) {
        g.visible = false;
        continue;
      }
      g.visible = true;
      g.position.set(b.x, b.y, b.z);
      g.lookAt(b.x + b.vx, b.y + b.vy, b.z + b.vz);
      const set = this.boltMats[b.overdrive ? 'o' : 'n'];
      const glowM = g.children[0] as THREE.Mesh;
      const coreM = g.children[1] as THREE.Mesh;
      glowM.material = set.glow;
      coreM.material = set.core;
      const f = 0.9 + 0.2 * Math.sin(t * 60 + i * 2);
      g.scale.set(f, f, 1);
    }

    // shards
    const shardCount = Math.min(MAX_ICE_SHARDS, sim.m3Shards.length);
    for (let i = 0; i < shardCount; i += 1) {
      const s = sim.m3Shards[i];
      if (!s) continue;
      const tt = clamp(s.life / s.maxLife, 0, 1);
      const sc = s.size * (0.45 + 0.55 * tt);
      this.mannShardDummy.position.set(s.x, s.y, s.z);
      this.mannShardDummy.rotation.set(s.rx, s.ry, 0);
      this.mannShardDummy.scale.set(sc, sc, sc);
      this.mannShardDummy.updateMatrix();
      this.mannShardInstanced.setMatrixAt(i, this.mannShardDummy.matrix);
      this.mannShardColor.setHex(s.color);
      this.mannShardInstanced.setColorAt(i, this.mannShardColor);
    }
    this.mannShardInstanced.count = shardCount;
    this.mannShardInstanced.instanceMatrix.needsUpdate = true;
    if (this.mannShardInstanced.instanceColor) this.mannShardInstanced.instanceColor.needsUpdate = true;

    // camera: behind the turret, slow breathing sway (parallax on the mountains), cinematic sweep on win
    const shake = sim.shake * 0.16;
    const sweepAngle = cineT * 0.95;
    const sway = 1 - cineT;
    const camX = Math.sin(sweepAngle) * 6.5 + Math.sin(t * 43) * shake + Math.sin(t * 0.23) * 0.22 * sway + sim.m3TurretYaw * 0.35 * sway;
    const camY = lerp(3.45, 4.4, cineT) + Math.cos(t * 39) * shake + Math.sin(t * 0.31) * 0.06 * sway;
    const camZ = Math.cos(sweepAngle) * 6.4;
    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(sim.m3TurretYaw * 2.2 * (1 - cineT), lerp(4.1, 2.0, cineT), lerp(-9.5, 0, cineT));

    syncParticlePool(this.mannParticles, sim.particles, profile.particleScale);
  }

  /** Hit or break of a block: dust puff, glow sparks, flash. */
  private impact(x: number, y: number, z: number, r: number, broken: boolean): void {
    const q = this.ctx.getProfile().particleScale;
    const nd = Math.max(2, Math.round((broken ? 22 : 7) * q));
    this.dust.spawn(x, y, z, nd, broken ? 3.2 : 1.8, r * (broken ? 0.9 : 0.5), broken ? 1.5 : 0.8, 0xdcecff, 0.25);
    this.glow.spawn(x, y, z, Math.max(1, Math.round((broken ? 8 : 3) * q)), broken ? 4.5 : 2.5, 0.35, 0.35, 0x7af2ff, 0.1);
    this.glow.spawn(x, y, z, 1, 0.1, r * (broken ? 4.2 : 2.4), 0.16, broken ? 0xffffff : 0x9af4ff, 0);
  }

  private renderer_scale(): void {
    this.ctx.renderer.getDrawingBufferSize(this.sizeVec);
    const s = this.sizeVec.y / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    this.snow.setScale(s);
    this.crystals.setScale(s);
    this.dust.setScale(s);
    this.glow.setScale(s);
  }

  public aimFromNdc(ndcX: number, ndcY: number): { yaw: number; pitch: number } {
    this.ndcVec.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.ndcVec, this.camera);

    // Check if ray intersects near any active ice block first for pinpoint 3D accuracy
    let bestTarget: THREE.Vector3 | null = null;
    let bestScreenDist = 2.6;
    const tmp = new THREE.Vector3();

    this.mannBlocksGroup.children.forEach((child) => {
      tmp.copy(child.position);
      const distToRay = this.raycaster.ray.distanceToPoint(tmp);
      if (distToRay < bestScreenDist) {
        bestScreenDist = distToRay;
        bestTarget = tmp.clone();
      }
    });

    if (!bestTarget) {
      // Intersect with forward glacial air column z = -9.5
      const planeZ = new THREE.Plane(new THREE.Vector3(0, 0, 1), 9.5);
      const hit = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(planeZ, hit)) {
        bestTarget = hit;
      } else {
        bestTarget = this.raycaster.ray.origin
          .clone()
          .addScaledVector(this.raycaster.ray.direction, 16);
      }
    }

    const pivot = new THREE.Vector3(0, 1.38, 0.1);
    const dir = bestTarget.sub(pivot).normalize();
    const pitch = clamp(Math.asin(clamp(dir.y, -0.95, 0.95)), 0.12, 1.12);
    const yaw = clamp(Math.atan2(dir.x, -dir.z), -0.95, 0.95);
    return { yaw, pitch };
  }

  public dispose(): void {
    for (const p of this.parts) p.dispose();
    this.turret.dispose();
    this.boltCoreGeo.dispose();
    this.boltGlowGeo.dispose();
    for (const k of ['n', 'o'] as const) {
      this.boltMats[k].core.dispose();
      this.boltMats[k].glow.dispose();
    }
    this.mannShardInstanced.geometry.dispose();
    this.shardMat.dispose();
    disposeObject3D(this.scene);
    this.mannBlockMap.clear();
  }
}

export function createMannScene(ctx: SceneContext): MannScene {
  return new MannScene(ctx);
}
