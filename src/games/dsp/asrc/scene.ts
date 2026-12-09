/* Three.js scene of ASRC Buffer Surfer. Loaded with a dynamic import() so `three` stays in its lazy chunk. */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  Mesh,
  MeshStandardMaterial,
  OctahedronGeometry,
  PerspectiveCamera,
  Points,
  Quaternion,
  Scene,
  ShaderMaterial,
  Shape,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { QualityProfile } from '../../../utils/adaptiveQuality';
import { faceHeight, fToX, X_CREST } from '../asrcSurferLogic';
import type { SimObj } from '../asrcSurferLogic';
import {
  DOTS_FRAG,
  DOTS_VERT,
  LIP_FRAG,
  LIP_VERT,
  OCEAN_FRAG,
  OCEAN_VERT,
  PART_FRAG,
  PART_VERT,
  SKY_FRAG,
  SKY_VERT,
} from './shaders';

export interface FrameState {
  time: number;
  dt: number;
  scroll: number;
  dist: number; // distance travelled this frame
  v: number;
  f: number;
  hold: boolean;
  lock: number; // 0..1 smoothed, tube ride
  lockProgress: number;
  height: number;
  jitter: number;
  objs: readonly SimObj[];
  tumble: number; // 0..1 wipeout animation
  steerVel: number; // lateral velocity of the surfer
}

export type SceneEvent = 'orb' | 'spike' | 'wipeout' | 'lock';

export interface SceneHandle {
  render(fr: FrameState): void;
  resize(w: number, h: number): void;
  setQuality(p: QualityProfile): void;
  event(kind: SceneEvent, f: number, d: number): void;
  dispose(): void;
}

const MAX_PARTS = 420;
const ORB_POOL = 14;
const SPIKE_POOL = 10;

function rand(a: number, b: number): number {
  return a + Math.random() * (b - a);
}

function glowTexture(rgb: string): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, `rgba(${rgb},1)`);
  gr.addColorStop(0.25, `rgba(${rgb},0.45)`);
  gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}

function markTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0B1A33';
  g.beginPath();
  g.arc(64, 64, 60, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#D4AF37';
  g.lineWidth = 7;
  g.stroke();
  g.fillStyle = '#F6E29C';
  g.font = '900 54px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('BD', 64, 68);
  return new CanvasTexture(c);
}

function buildGrid(nx: number, nz: number, x0: number, x1: number, z0: number, z1: number, zPow: number): BufferGeometry {
  const pos = new Float32Array((nx + 1) * (nz + 1) * 3);
  let k = 0;
  for (let j = 0; j <= nz; j += 1) {
    const u = Math.pow(j / nz, zPow);
    const z = z0 + (z1 - z0) * u;
    for (let i = 0; i <= nx; i += 1) {
      pos[k++] = x0 + ((x1 - x0) * i) / nx;
      pos[k++] = 0;
      pos[k++] = z;
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < nz; j += 1) {
    for (let i = 0; i < nx; i += 1) {
      const a = j * (nx + 1) + i;
      const b = a + 1;
      const c = a + nx + 1;
      idx.push(a, c, b, b, c, a + nx + 2);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

function boardGeometry(): ExtrudeGeometry {
  const s = new Shape();
  // outline in (x = width, y = length); nose at +y
  s.moveTo(0, 1.15);
  s.bezierCurveTo(0.2, 0.85, 0.3, 0.3, 0.29, -0.1);
  s.bezierCurveTo(0.28, -0.6, 0.22, -0.95, 0.12, -1.0);
  s.lineTo(-0.12, -1.0);
  s.bezierCurveTo(-0.22, -0.95, -0.28, -0.6, -0.29, -0.1);
  s.bezierCurveTo(-0.3, 0.3, -0.2, 0.85, 0, 1.15);
  const g = new ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: true, bevelSize: 0.035, bevelThickness: 0.03, bevelSegments: 3, curveSegments: 18 });
  g.rotateX(-Math.PI / 2); // y(length) -> -z ; flip so the nose points +z
  g.rotateY(Math.PI);
  return g;
}

export function createScene(canvas: HTMLCanvasElement, quality: QualityProfile): SceneHandle {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setClearColor(0x050a14, 1);
  let profile = quality;
  let pxRatio = Math.min(2, window.devicePixelRatio || 1, profile.dprCap);
  renderer.setPixelRatio(pxRatio);

  const scene = new Scene();
  const camera = new PerspectiveCamera(70, 0.6, 0.3, 420);
  const camPos = new Vector3(0, 4, -8);
  const camLook = new Vector3(0, 1.5, 16);

  const oct = { v: profile.shaderSteps >= 64 ? 4 : profile.shaderSteps >= 32 ? 3 : 1 };
  const U = {
    uHeight: { value: 4.2 },
    uChop: { value: 0 },
    uTime: { value: 0 },
    uScroll: { value: 0 },
    uCurl: { value: 0.62 },
    uOct: { value: oct.v },
    uSurf: { value: new Vector3() },
    uLock: { value: 0 },
    uWake: { value: 1 },
    uPx: { value: 1 },
  };

  // sky
  const sky = new Mesh(
    new SphereGeometry(200, 32, 16),
    new ShaderMaterial({ vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, uniforms: U, side: DoubleSide, depthWrite: false, depthTest: false }),
  );
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);

  // ocean face + lip
  const nz = profile.tier === 'low' ? 90 : profile.tier === 'med' ? 130 : 170;
  const nx = profile.tier === 'low' ? 44 : profile.tier === 'med' ? 60 : 80;
  const oceanGeo = buildGrid(nx, nz, -22, 24, -14, 150, 1.5);
  const ocean = new Mesh(oceanGeo, new ShaderMaterial({ vertexShader: OCEAN_VERT, fragmentShader: OCEAN_FRAG, uniforms: U }));
  ocean.frustumCulled = false;
  scene.add(ocean);

  const lipGeo = buildGrid(28, nz, 0, 1, -14, 150, 1.5);
  const lip = new Mesh(lipGeo, new ShaderMaterial({ vertexShader: LIP_VERT, fragmentShader: LIP_FRAG, uniforms: U, side: DoubleSide }));
  lip.frustumCulled = false;
  scene.add(lip);

  // cyan sample dots along the crest
  const DOTS = 150;
  const dotsGeo = new BufferGeometry();
  dotsGeo.setAttribute('position', new BufferAttribute(new Float32Array(DOTS * 3), 3));
  const idxArr = new Float32Array(DOTS);
  for (let i = 0; i < DOTS; i += 1) idxArr[i] = i;
  dotsGeo.setAttribute('aIdx', new BufferAttribute(idxArr, 1));
  const dots = new Points(
    dotsGeo,
    new ShaderMaterial({ vertexShader: DOTS_VERT, fragmentShader: DOTS_FRAG, uniforms: U, transparent: true, depthWrite: false, blending: AdditiveBlending }),
  );
  dots.frustumCulled = false;
  scene.add(dots);

  // lights for the standard materials
  scene.add(new HemisphereLight(0xffb070, 0x0a1a33, 0.9));
  const sun = new DirectionalLight(0xffc880, 2.2);
  sun.position.set(2, 3, 30);
  scene.add(sun);
  const fill = new DirectionalLight(0x6fb9ff, 0.7);
  fill.position.set(-3, 5, -10);
  scene.add(fill);

  // surfer
  const surfer = new Group();
  scene.add(surfer);
  const tilt = new Group();
  surfer.add(tilt);
  const wet = new MeshStandardMaterial({ color: 0x0b1a33, roughness: 0.42, metalness: 0.15, emissive: 0x081226 });
  const boardMat = new MeshStandardMaterial({ color: 0xe8dcae, roughness: 0.25, metalness: 0.25, emissive: 0x1a1608 });
  const board = new Mesh(boardGeometry(), boardMat);
  board.scale.set(1, 1, 1.15);
  tilt.add(board);
  const stripe = new Mesh(new CylinderGeometry(0.012, 0.012, 2.35, 6), new MeshStandardMaterial({ color: 0xd4af37, emissive: 0x6b5410, roughness: 0.3, metalness: 0.7 }));
  stripe.rotation.x = Math.PI / 2;
  stripe.position.set(0, 0.1, 0.03);
  tilt.add(stripe);
  const markTex = markTexture();
  const mark = new Mesh(new SphereGeometry(0.16, 20, 8, 0, Math.PI * 2, 0, 0.5), new MeshStandardMaterial({ map: markTex, roughness: 0.4, emissive: 0x222222 }));
  mark.scale.set(1, 0.18, 1);
  mark.position.set(0, 0.11, -0.78);
  tilt.add(mark);

  const rider = new Group();
  tilt.add(rider);
  rider.position.set(0, 0.1, 0);
  const jointGeo = new SphereGeometry(1, 12, 10);
  const limbGeo = new CylinderGeometry(1, 1, 1, 10);
  function joint(r: number): Mesh {
    const m = new Mesh(jointGeo, wet);
    m.scale.setScalar(r);
    rider.add(m);
    return m;
  }
  function limb(r: number): Mesh {
    const m = new Mesh(limbGeo, wet);
    m.scale.set(r, 1, r);
    rider.add(m);
    return m;
  }
  const up = new Vector3(0, 1, 0);
  const tmpQ = new Quaternion();
  const tmpD = new Vector3();
  function place(m: Mesh, a: Vector3, b: Vector3): void {
    tmpD.subVectors(b, a);
    const len = tmpD.length();
    m.position.copy(a).addScaledVector(tmpD, 0.5);
    m.scale.y = len;
    m.quaternion.copy(tmpQ.setFromUnitVectors(up, tmpD.normalize()));
  }
  const thighF = limb(0.095), shinF = limb(0.075), thighB = limb(0.095), shinB = limb(0.075);
  const kneeF = joint(0.1), kneeB = joint(0.1), hipJ = joint(0.17), shoulderJ = joint(0.17), headJ = joint(0.125);
  const torso = limb(0.17), armL = limb(0.06), armR = limb(0.06), neck = limb(0.06);
  const handL = joint(0.06), handR = joint(0.06);
  const hair = new Mesh(jointGeo, new MeshStandardMaterial({ color: 0x1a120c, roughness: 0.8 }));
  hair.scale.set(0.13, 0.1, 0.13);
  rider.add(hair);
  const footF = new Vector3(0.0, 0.0, 0.5);
  const footB = new Vector3(0.0, 0.0, -0.45);
  const v3a = new Vector3(), v3b = new Vector3(), v3c = new Vector3(), v3d = new Vector3(), v3e = new Vector3();
  function pose(crouch: number, lean: number, wob: number): void {
    const hipY = 1.0 - 0.34 * crouch;
    const hip = v3a.set(0.05, hipY, 0.02 - 0.05 * crouch);
    const kF = v3b.set(0.12 + 0.12 * crouch, 0.5 - 0.1 * crouch, 0.33 + 0.1 * crouch);
    const kB = v3c.set(0.1 + 0.1 * crouch, 0.5 - 0.1 * crouch, -0.2 - 0.06 * crouch);
    place(thighF, hip, kF);
    place(shinF, kF, footF);
    place(thighB, hip, kB);
    place(shinB, kB, footB);
    kneeF.position.copy(kF);
    kneeB.position.copy(kB);
    hipJ.position.copy(hip);
    const sh = v3d.set(0.0, hipY + 0.62 - 0.2 * crouch, 0.1 + 0.16 * crouch + lean * 0.1);
    place(torso, hip, sh);
    shoulderJ.position.copy(sh);
    const hd = v3e.set(0.0, sh.y + 0.27, sh.z + 0.06 + 0.06 * crouch);
    place(neck, sh, hd);
    headJ.position.copy(hd);
    hair.position.set(hd.x, hd.y + 0.04, hd.z - 0.03);
    // arms spread for balance, moving with the carve
    const aL = new Vector3(-0.62, sh.y - 0.12 + wob * 0.18, sh.z + 0.05);
    const aR = new Vector3(0.62, sh.y - 0.12 - wob * 0.18, sh.z + 0.05);
    place(armL, sh, aL);
    place(armR, sh, aR);
    handL.position.copy(aL);
    handR.position.copy(aR);
  }

  // orbs and spikes
  const orbGlowTex = glowTexture('255,205,90');
  const spikeGlowTex = glowTexture('255,60,60');
  const orbGeo = new IcosahedronGeometry(0.36, 1);
  const orbMat = new MeshStandardMaterial({ color: 0xf3d36b, emissive: 0xd4af37, emissiveIntensity: 1.1, roughness: 0.2, metalness: 0.85 });
  const orbs: Group[] = [];
  for (let i = 0; i < ORB_POOL; i += 1) {
    const g = new Group();
    g.add(new Mesh(orbGeo, orbMat));
    const sp = new Sprite(new SpriteMaterial({ map: orbGlowTex, blending: AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.9 }));
    sp.scale.setScalar(2.4);
    g.add(sp);
    g.visible = false;
    scene.add(g);
    orbs.push(g);
  }
  const spikeGeo = new OctahedronGeometry(0.5, 0);
  const spikeMat = new MeshStandardMaterial({ color: 0xff3b3b, emissive: 0xc01020, emissiveIntensity: 1.0, roughness: 0.35, metalness: 0.3, flatShading: true });
  const spikes: Group[] = [];
  for (let i = 0; i < SPIKE_POOL; i += 1) {
    const g = new Group();
    const m = new Mesh(spikeGeo, spikeMat);
    m.scale.set(0.5, 1.5, 0.5);
    g.add(m);
    const m2 = new Mesh(spikeGeo, spikeMat);
    m2.scale.set(0.5, 1.5, 0.5);
    m2.rotation.z = Math.PI / 2;
    g.add(m2);
    const sp = new Sprite(new SpriteMaterial({ map: spikeGlowTex, blending: AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.85 }));
    sp.scale.setScalar(2.6);
    g.add(sp);
    g.visible = false;
    scene.add(g);
    spikes.push(g);
  }

  // particles
  const P = {
    pos: new Float32Array(MAX_PARTS * 3),
    vel: new Float32Array(MAX_PARTS * 3),
    col: new Float32Array(MAX_PARTS * 4),
    size: new Float32Array(MAX_PARTS),
    life: new Float32Array(MAX_PARTS),
    max: new Float32Array(MAX_PARTS),
    base: new Float32Array(MAX_PARTS * 3),
    next: 0,
  };
  const partGeo = new BufferGeometry();
  partGeo.setAttribute('position', new BufferAttribute(P.pos, 3).setUsage(35048));
  partGeo.setAttribute('aCol', new BufferAttribute(P.col, 4).setUsage(35048));
  partGeo.setAttribute('aSize', new BufferAttribute(P.size, 1).setUsage(35048));
  const parts = new Points(
    partGeo,
    new ShaderMaterial({ vertexShader: PART_VERT, fragmentShader: PART_FRAG, uniforms: U, transparent: true, depthWrite: false, blending: AdditiveBlending }),
  );
  parts.frustumCulled = false;
  scene.add(parts);
  function emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, r: number, g: number, b: number, a: number): void {
    const cap = Math.max(40, Math.floor(MAX_PARTS * profile.particleScale));
    const i = P.next % cap;
    P.next = (P.next + 1) % cap;
    P.pos[i * 3] = x; P.pos[i * 3 + 1] = y; P.pos[i * 3 + 2] = z;
    P.vel[i * 3] = vx; P.vel[i * 3 + 1] = vy; P.vel[i * 3 + 2] = vz;
    P.life[i] = life; P.max[i] = life; P.size[i] = size;
    P.base[i * 3] = r; P.base[i * 3 + 1] = g; P.base[i * 3 + 2] = b;
    P.col[i * 4] = r; P.col[i * 4 + 1] = g; P.col[i * 4 + 2] = b; P.col[i * 4 + 3] = a;
  }
  function updateParts(dt: number, dist: number): void {
    for (let i = 0; i < MAX_PARTS; i += 1) {
      if (P.life[i] <= 0) {
        P.col[i * 4 + 3] = 0;
        continue;
      }
      P.life[i] -= dt;
      P.vel[i * 3 + 1] -= 6.5 * dt;
      P.pos[i * 3] += P.vel[i * 3] * dt;
      P.pos[i * 3 + 1] += P.vel[i * 3 + 1] * dt;
      P.pos[i * 3 + 2] += P.vel[i * 3 + 2] * dt - dist;
      P.col[i * 4 + 3] = Math.max(0, P.life[i] / P.max[i]) * 0.9;
    }
    partGeo.attributes.position.needsUpdate = true;
    partGeo.attributes.aCol.needsUpdate = true;
    partGeo.attributes.aSize.needsUpdate = true;
  }

  let curSx = 0;
  let curSy = 0;
  let shakeBoost = 0;
  let lipAcc = 0;
  let wakeAcc = 0;
  let lastSteer = 0;
  let camRoll = 0;
  let fovNow = 70;

  function render(fr: FrameState): void {
    const dt = Math.min(0.05, Math.max(0.001, fr.dt));
    U.uHeight.value = fr.height;
    U.uChop.value = fr.jitter;
    U.uTime.value = fr.time;
    U.uScroll.value = fr.scroll;
    U.uCurl.value = 0.62 + fr.lock * 0.8 + fr.lockProgress * 0.1;
    U.uLock.value = fr.lock;
    U.uOct.value = oct.v;
    U.uWake.value = fr.tumble > 0 ? 0.5 : 1;

    // surfer placement on the face
    const sx = fToX(fr.f);
    const rip = 0;
    const sy = faceHeight(sx, fr.height) * (1 + 0.0) + rip + 0.05;
    curSx = sx;
    curSy = sy;
    U.uSurf.value.set(sx, sy, fr.steerVel);
    const slope = (faceHeight(sx + 0.3, fr.height) - faceHeight(sx - 0.3, fr.height)) / 0.6;
    const crouch = fr.hold ? 1 : 0.12;
    const prevCrouch = (surfer.userData.crouch as number | undefined) ?? 0.12;
    const cr = prevCrouch + (crouch - prevCrouch) * Math.min(1, dt * 9);
    surfer.userData.crouch = cr;
    const lateral = (sx - ((surfer.userData.px as number | undefined) ?? sx)) / dt;
    surfer.userData.px = sx;
    lastSteer += (Math.max(-6, Math.min(6, lateral)) - lastSteer) * Math.min(1, dt * 6);
    surfer.position.set(sx, sy + 0.0 - fr.tumble * 0.9, 0);
    tilt.rotation.z = Math.atan(slope) * 0.9 - lastSteer * 0.04 + fr.tumble * 5.5;
    tilt.rotation.y = -lastSteer * 0.05 + fr.tumble * 2;
    tilt.rotation.x = -0.04 - cr * 0.05;
    pose(cr, lastSteer * 0.05, Math.sin(fr.time * 4) * 0.3 + lastSteer * 0.1);
    surfer.visible = true;

    // objects
    let oi = 0;
    let si = 0;
    for (const o of fr.objs) {
      if (o.taken) continue;
      const x = fToX(o.f);
      const y = faceHeight(x, fr.height) + 0.95;
      if (o.kind === 'orb' && oi < ORB_POOL) {
        const g = orbs[oi++];
        g.visible = true;
        g.position.set(x, y + Math.sin(fr.time * 3 + o.id) * 0.12, o.d);
        g.rotation.y = fr.time * 2 + o.id;
        g.rotation.x = fr.time * 1.3;
        const near = Math.max(0, 1 - o.d / 70);
        g.scale.setScalar(0.7 + near * 0.55);
      } else if (o.kind === 'spike' && si < SPIKE_POOL) {
        const g = spikes[si++];
        g.visible = true;
        g.position.set(x, y + 0.1, o.d);
        g.rotation.y = fr.time * 3 + o.id;
        g.children[2].scale.setScalar(2.4 + Math.sin(fr.time * 14 + o.id) * 0.45);
        const near = Math.max(0, 1 - o.d / 70);
        g.scale.setScalar(0.8 + near * 0.5);
      }
    }
    for (; oi < ORB_POOL; oi += 1) orbs[oi].visible = false;
    for (; si < SPIKE_POOL; si += 1) spikes[si].visible = false;

    // particles: wake and lip spray
    const rate = profile.particleScale;
    wakeAcc += dt * (26 + fr.v * 40) * rate;
    while (wakeAcc >= 1) {
      wakeAcc -= 1;
      emit(sx + rand(-0.3, 0.3), sy + 0.15, -0.95, rand(-1.4, 1.4) - lastSteer * 0.3, rand(1.5, 3.4), -fr.v * 5 + rand(-1, 1), rand(0.5, 1.0), rand(0.07, 0.16), 0.9, 0.97, 1, 0.8);
    }
    lipAcc += dt * (10 + fr.lock * 20 + fr.jitter * 10) * rate;
    while (lipAcc >= 1) {
      lipAcc -= 1;
      const z = rand(-4, 34);
      const hh = fr.height * (0.95 + fr.lock * 0.15);
      const lx = X_CREST + rand(-0.3, 4.0 + fr.lock * 3);
      emit(lx, hh + rand(0.1, 0.9) + fr.lock * fr.height * 0.35, z, rand(1, 3.5), rand(0.5, 2.2), rand(-0.5, 0.5), rand(0.7, 1.4), rand(0.08, 0.18), 1, 0.9, 0.78, 0.7);
    }
    updateParts(dt, fr.dist);

    // camera behind the surfer
    const lockZ = fr.lock;
    shakeBoost = Math.max(0, shakeBoost - dt * 2.2);
    const shk = 0.012 + 0.02 * fr.v * 0.5 + 0.03 * lockZ + shakeBoost * 0.2;
    const tx = sx * 0.85 - 1.0 + Math.sin(fr.time * 17.1) * shk;
    const ty = sy + 2.5 - lockZ * 0.9 + Math.sin(fr.time * 13.3) * shk + (fr.hold ? -0.15 : 0);
    const tz = -6.6 + lockZ * 2.2 + fr.tumble * 1.0;
    camPos.x += (tx - camPos.x) * Math.min(1, dt * 5);
    camPos.y += (ty - camPos.y) * Math.min(1, dt * 5);
    camPos.z += (tz - camPos.z) * Math.min(1, dt * 4);
    camera.position.copy(camPos);
    camLook.set(sx * 0.75 - 3.4 - lockZ * 0.4, sy + 1.0 + lockZ * 1.2, 17);
    camera.lookAt(camLook);
    camRoll += ((lastSteer * 0.012 + Math.sin(fr.time * 0.8) * 0.012 * lockZ) - camRoll) * Math.min(1, dt * 4);
    camera.rotation.z += camRoll;
    const fovT = 74 + fr.v * 3.5 + lockZ * 7 + shakeBoost * 6;
    fovNow += (fovT - fovNow) * Math.min(1, dt * 4);
    camera.fov = fovNow;
    camera.updateProjectionMatrix();
    sky.position.copy(camera.position);
    renderer.render(scene, camera);
  }

  function resize(w: number, h: number): void {
    renderer.setPixelRatio(pxRatio);
    renderer.setSize(Math.max(2, w), Math.max(2, h), false);
    camera.aspect = Math.max(2, w) / Math.max(2, h);
    camera.updateProjectionMatrix();
    U.uPx.value = pxRatio * Math.min(1.2, Math.max(0.6, h / 560));
  }

  function event(kind: SceneEvent, f: number, d: number): void {
    const x = fToX(f);
    const y = faceHeight(x, U.uHeight.value) + 0.9;
    if (kind === 'orb') {
      for (let i = 0; i < 22 * profile.particleScale + 6; i += 1) {
        emit(x, y, d, rand(-3, 3), rand(0.5, 4), rand(-2, 2) - 4, rand(0.5, 1.0), rand(0.12, 0.26), 1, 0.82, 0.3, 1);
      }
    } else if (kind === 'spike') {
      shakeBoost = 1;
      for (let i = 0; i < 24 * profile.particleScale + 6; i += 1) {
        emit(x, y, d, rand(-4, 4), rand(0.5, 5), rand(-3, 1) - 4, rand(0.4, 0.9), rand(0.12, 0.26), 1, 0.2, 0.2, 1);
      }
    } else if (kind === 'wipeout') {
      shakeBoost = 1.6;
      for (let i = 0; i < 60 * profile.particleScale + 12; i += 1) {
        emit(curSx + rand(-0.5, 0.5), curSy + 0.3, rand(-0.5, 0.5), rand(-5, 5), rand(2, 8), rand(-4, 4), rand(0.7, 1.5), rand(0.15, 0.34), 0.95, 0.98, 1, 0.9);
      }
    } else {
      shakeBoost = 0.5;
      for (let i = 0; i < 30 * profile.particleScale + 8; i += 1) {
        emit(curSx + rand(-1.5, 1.5), curSy + rand(0.5, 2), rand(0, 10), rand(-1, 1), rand(0.5, 3), rand(-3, 0), rand(0.7, 1.2), rand(0.1, 0.2), 0, 0.9, 1, 1);
      }
    }
  }

  function setQuality(p: QualityProfile): void {
    profile = p;
    pxRatio = Math.min(2, window.devicePixelRatio || 1, p.dprCap);
    oct.v = p.shaderSteps >= 64 ? 4 : p.shaderSteps >= 32 ? 3 : 1;
    const c = renderer.domElement;
    renderer.setPixelRatio(pxRatio);
    renderer.setSize(c.clientWidth || c.width, c.clientHeight || c.height, false);
  }

  function dispose(): void {
    scene.traverse((o) => {
      const m = o as Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as { dispose?: () => void } | undefined;
      if (mat && mat.dispose) mat.dispose();
    });
    markTex.dispose();
    orbGlowTex.dispose();
    spikeGlowTex.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }

  void Color;
  return { render, resize, setQuality, event, dispose };
}
