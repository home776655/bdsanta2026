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
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  Quaternion,
  RepeatWrapping,
  TorusGeometry,
  Vector2,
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
import type { PowerKind, SimObj } from '../asrcSurferLogic';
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
  pll: number; // 0..1 remaining fraction of each timed power-up (0 = off)
  os2: number;
  magnet: number;
  shield: boolean;
  pocketLo: number; // pocket range in f units (widens with PLL BOOST)
  pocketHi: number;
}

export type SceneEvent = 'orb' | 'spike' | 'wipeout' | 'lock' | 'power' | 'shield';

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
const POWER_POOL = 2; // per kind
const POWER_COLORS: Record<PowerKind, number> = { pll: 0xffc83a, shield: 0x38e8ff, os2: 0xb37bff, magnet: 0x34f5a0 };
const POWER_RGB: Record<PowerKind, string> = { pll: '255,200,58', shield: '56,232,255', os2: '179,123,255', magnet: '52,245,160' };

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

function suitTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0, '#1a3a6e');
  gr.addColorStop(1, '#0f2447');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 128);
  // gold chest/back stripes and a collar
  g.fillStyle = '#D4AF37';
  g.fillRect(0, 70, 64, 5);
  g.fillRect(0, 80, 64, 2);
  g.fillStyle = '#0a1a36';
  g.fillRect(0, 0, 64, 12);
  const t = new CanvasTexture(c);
  t.wrapS = RepeatWrapping;
  return t;
}

function waxTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 128, 128);
  for (let i = 0; i < 260; i += 1) {
    g.fillStyle = `rgba(255,255,255,${0.05 + Math.random() * 0.1})`;
    g.beginPath();
    g.arc(Math.random() * 128, Math.random() * 128, 3 + Math.random() * 7, 0, Math.PI * 2);
    g.fill();
  }
  const t = new CanvasTexture(c);
  return t;
}

/** Unit-height lathe, thick at +y and slim at -y, rounded ends: thigh, shin, arm. */
function taperedGeometry(): LatheGeometry {
  const pts: Vector2[] = [];
  const N = 12;
  for (let i = 0; i <= N; i += 1) {
    const t = i / N;
    const r = (0.62 + 0.38 * t) * Math.pow(Math.sin(Math.PI * (0.04 + 0.92 * t)), 0.32);
    pts.push(new Vector2(Math.max(0.001, r), t - 0.5));
  }
  return new LatheGeometry(pts, 14);
}

/** Unit-height torso: hips -> waist -> chest -> shoulders (y from -0.5 hip to +0.5 shoulder). */
function torsoGeometry(): LatheGeometry {
  const prof: [number, number][] = [
    [0.001, -0.5],
    [0.15, -0.49],
    [0.19, -0.42],
    [0.17, -0.2],
    [0.155, 0.0],
    [0.18, 0.2],
    [0.215, 0.36],
    [0.2, 0.46],
    [0.13, 0.52],
    [0.001, 0.54],
  ];
  return new LatheGeometry(prof.map(([r, y]) => new Vector2(r, y)), 18);
}

/** Adds a sunset fresnel rim light to a standard material (the surfer is back-lit by the sun). */
function addRim(mat: MeshStandardMaterial, strength: number): void {
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float rimF = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 2.4);
       outgoingLight += vec3(1.0, 0.62, 0.26) * rimF * ${strength.toFixed(2)} * 1.15 + vec3(0.25, 0.7, 0.9) * rimF * rimF * 0.25 * ${strength.toFixed(2)};
       #include <opaque_fragment>`,
    );
  };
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
    uPocket: { value: new Vector3(0, 0, 0) },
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
  scene.add(new HemisphereLight(0xffc890, 0x16345a, 1.15));
  const sun = new DirectionalLight(0xffc880, 2.2);
  sun.position.set(2, 3, 30);
  scene.add(sun);
  const fill = new DirectionalLight(0xffe2c4, 1.6);
  fill.position.set(-3, 5, -10);
  scene.add(fill);

  // surfer
  const surfer = new Group();
  surfer.scale.setScalar(1.18); // a bit larger so the pose reads on a phone
  scene.add(surfer);
  const tilt = new Group();
  surfer.add(tilt);
  const wet = new MeshStandardMaterial({ color: 0x16407a, roughness: 0.42, metalness: 0.05, emissive: 0x071428 });
  const wetDark = new MeshStandardMaterial({ color: 0x0b1a36, roughness: 0.5, metalness: 0.05, emissive: 0x060f22 });
  const skin = new MeshStandardMaterial({ color: 0xd69a74, roughness: 0.65, metalness: 0, emissive: 0x2a140a });
  const hairMat = new MeshStandardMaterial({ color: 0x2a1a10, roughness: 0.55, metalness: 0.1, emissive: 0x120a05 });
  const suitTex = suitTexture();
  const torsoMat = new MeshStandardMaterial({ map: suitTex, color: 0x9aa6c0, roughness: 0.45, metalness: 0.05, emissive: 0x050c1c });
  for (const m of [wet, wetDark, torsoMat, skin, hairMat]) addRim(m, m === skin ? 0.55 : 1.0);

  // board: two-tone (deck + dark underside gives the rail), glossy, wax, fins, BdSound decal
  const boardMat = new MeshPhysicalMaterial({ color: 0xf1e6bd, roughness: 0.28, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.12, emissive: 0x1a1608 });
  addRim(boardMat, 0.8);
  const underMat = new MeshStandardMaterial({ color: 0x0f2a52, roughness: 0.3, metalness: 0.1, emissive: 0x08162c });
  const bgeo = boardGeometry();
  const board = new Mesh(bgeo, boardMat);
  board.scale.set(1, 1, 1.15);
  tilt.add(board);
  const under = new Mesh(bgeo, underMat);
  under.scale.set(1.02, 0.55, 1.14);
  under.position.y = -0.045;
  tilt.add(under);
  const stripe = new Mesh(new CylinderGeometry(0.012, 0.012, 2.3, 6), new MeshStandardMaterial({ color: 0xd4af37, emissive: 0x6b5410, roughness: 0.3, metalness: 0.7 }));
  stripe.rotation.x = Math.PI / 2;
  stripe.position.set(0, 0.085, 0.0);
  tilt.add(stripe);
  const waxTex = waxTexture();
  const wax = new Mesh(new PlaneGeometry(0.4, 1.0), new MeshStandardMaterial({ map: waxTex, transparent: true, roughness: 0.95, metalness: 0, emissive: 0x201c10 }));
  wax.rotation.x = -Math.PI / 2;
  wax.position.set(0, 0.088, 0.05);
  tilt.add(wax);
  const markTex = markTexture();
  const mark = new Mesh(new PlaneGeometry(0.46, 0.46), new MeshStandardMaterial({ map: markTex, transparent: true, roughness: 0.35, emissive: 0x333333 }));
  mark.rotation.x = -Math.PI / 2;
  mark.rotation.z = Math.PI;
  mark.position.set(0, 0.092, -0.74);
  tilt.add(mark);
  const finShape = new Shape();
  finShape.moveTo(0, 0);
  finShape.quadraticCurveTo(0.02, -0.2, 0.16, -0.26);
  finShape.lineTo(0.16, 0);
  finShape.lineTo(0, 0);
  const finGeo = new ExtrudeGeometry(finShape, { depth: 0.014, bevelEnabled: false });
  const finMat = new MeshStandardMaterial({ color: 0x0f2a52, roughness: 0.3, metalness: 0.2 });
  const fins: Mesh[] = [];
  for (const [fx, fz, ry] of [[0, -0.92, 0], [0.16, -0.72, -0.1], [-0.16, -0.72, 0.1]] as const) {
    const m = new Mesh(finGeo, finMat);
    m.rotation.y = -Math.PI / 2 + ry;
    m.position.set(fx, -0.02, fz + 0.07);
    m.scale.set(1, 1, 1);
    tilt.add(m);
    fins.push(m);
  }

  const rider = new Group();
  tilt.add(rider);
  rider.position.set(0, 0.085, 0);
  const jointGeo = new SphereGeometry(1, 14, 10);
  const limbGeo = taperedGeometry();
  const torsoGeo = torsoGeometry();
  const up = new Vector3(0, 1, 0);
  const tmpQ = new Quaternion();
  const tmpD = new Vector3();
  function limb(r: number, mat: MeshStandardMaterial = wet): Mesh {
    const m = new Mesh(limbGeo, mat);
    m.scale.set(r, 1, r);
    m.userData.r = r;
    rider.add(m);
    return m;
  }
  function joint(r: number, mat: MeshStandardMaterial = wet): Mesh {
    const m = new Mesh(jointGeo, mat);
    m.scale.setScalar(r);
    rider.add(m);
    return m;
  }
  function place(m: Mesh, a: Vector3, b: Vector3): void {
    tmpD.subVectors(b, a);
    const len = tmpD.length();
    m.position.copy(a).addScaledVector(tmpD, 0.5);
    m.scale.y = len;
    m.quaternion.copy(tmpQ.setFromUnitVectors(up, tmpD.normalize()));
  }
  // legs
  const thighF = limb(0.105), shinF = limb(0.078), thighB = limb(0.105), shinB = limb(0.078);
  const kneeF = joint(0.085), kneeB = joint(0.085), hipJ = joint(0.17, wetDark);
  const footFm = joint(1, skin), footBm = joint(1, skin);
  footFm.scale.set(0.15, 0.04, 0.07);
  footBm.scale.set(0.15, 0.04, 0.07);
  // torso (lathe, wider chest) + neck + head
  const torso = new Mesh(torsoGeo, torsoMat);
  rider.add(torso);
  const neck = limb(0.055, skin);
  const headJ = joint(1, skin);
  headJ.scale.set(0.125, 0.145, 0.135);
  const hair = new Mesh(new SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), hairMat);
  hair.scale.set(0.14, 0.158, 0.148);
  rider.add(hair);
  const hairTail = joint(0.06, hairMat);
  hairTail.scale.set(0.07, 0.08, 0.11);
  // shoulders, arms (upper arm + forearm), hands
  const shA = joint(0.085), shB = joint(0.085);
  const upA = limb(0.062), foreA = limb(0.05), upB = limb(0.062), foreB = limb(0.05);
  const elA = joint(0.054), elB = joint(0.054);
  const handA = joint(0.055, skin), handB = joint(0.055, skin);
  const V = Array.from({ length: 10 }, () => new Vector3());
  const AX = new Vector3(0.8, 0, 0.6); // shoulder axis: chest turned toward the wave face
  const FWD = new Vector3(-0.6, 0, 0.8); // chest direction
  const ankleF = new Vector3(), ankleB = new Vector3();
  function pose(cr: number, lean: number, wob: number, t: number): void {
    const [hip, kF, kB, sh, hd, sA, sB, hA, hB, tmp] = V;
    const breathe = Math.sin(t * 2.2) * 0.008;
    hip.set(0.0, 0.88 - 0.36 * cr + breathe, 0.0 - 0.04 * cr);
    ankleF.set(0.0, 0.05, 0.5);
    ankleB.set(0.0, 0.05, -0.42);
    kF.set(-0.1 - 0.2 * cr, 0.5 - 0.1 * cr, 0.38 + 0.1 * cr);
    kB.set(-0.05 - 0.14 * cr, 0.5 - 0.12 * cr, -0.18 - 0.02 * cr);
    const hipF = tmp.set(hip.x, hip.y, hip.z + 0.12);
    place(thighF, hipF, kF);
    place(shinF, kF, ankleF);
    place(thighB, hip.clone().setZ(hip.z - 0.12), kB);
    place(shinB, kB, ankleB);
    kneeF.position.copy(kF);
    kneeB.position.copy(kB);
    hipJ.position.copy(hip);
    hipJ.scale.set(0.2, 0.15, 0.17);
    footFm.position.set(-0.05, 0.07, 0.5);
    footBm.position.set(-0.05, 0.07, -0.42);
    // torso: leans into the carve, pitches forward when crouching
    const pitch = 0.1 + 0.3 * cr;
    sh.set(-0.04 - 0.06 * cr + lean * 0.12, hip.y + 0.58 - 0.16 * cr, hip.z + 0.03 + pitch * 0.55);
    place(torso, hip, sh);
    torso.scale.set(1.18, torso.scale.y, 0.82);
    torso.rotateY(-0.6435);
    hd.set(sh.x + FWD.x * 0.04, sh.y + 0.27, sh.z + FWD.z * 0.06 + 0.04 * cr);
    neck.scale.set(0.055, sh.distanceTo(hd), 0.055);
    place(neck, sh.clone().setY(sh.y + 0.02), hd);
    headJ.position.copy(hd);
    hair.position.set(hd.x, hd.y + 0.012, hd.z - 0.012);
    hairTail.position.set(hd.x - FWD.x * 0.12, hd.y - 0.01, hd.z - FWD.z * 0.12);
    sA.copy(sh).addScaledVector(AX, 0.22).setY(sh.y - 0.02);
    sB.copy(sh).addScaledVector(AX, -0.22).setY(sh.y - 0.02);
    shA.position.copy(sA);
    shB.position.copy(sB);
    // arms: balance spread, wobbling with the carve, pumping forward-down on crouch
    const spread = 0.62 - 0.22 * cr;
    hA.copy(sA).addScaledVector(AX, spread).setY(sA.y - 0.2 + 0.12 * cr + wob * 0.2 + lean * 0.3);
    hB.copy(sB).addScaledVector(AX, -spread).setY(sB.y - 0.2 + 0.12 * cr - wob * 0.2 - lean * 0.3);
    hA.z += 0.06 + 0.16 * cr;
    hB.z += 0.06 + 0.16 * cr;
    const eA = tmp.copy(sA).lerp(hA, 0.5);
    eA.y -= 0.07;
    eA.z += 0.05;
    place(upA, sA, eA);
    place(foreA, eA, hA);
    elA.position.copy(eA);
    handA.position.copy(hA);
    const eB = tmp.copy(sB).lerp(hB, 0.5);
    eB.y -= 0.07;
    eB.z += 0.05;
    place(upB, sB, eB);
    place(foreB, eB, hB);
    elB.position.copy(eB);
    handB.position.copy(hB);
  }
  void fins;

  // power-up auras around the surfer
  const auraGlow = glowTexture('255,255,255');
  function auraRing(color: number, r: number, tube: number): Mesh {
    const m = new Mesh(new TorusGeometry(r, tube, 8, 48), new MeshBasicMaterial({ color, transparent: true, opacity: 0.8, blending: AdditiveBlending, depthWrite: false }));
    m.visible = false;
    surfer.add(m);
    return m;
  }
  const shieldMat = new MeshBasicMaterial({ color: 0x38e8ff, transparent: true, opacity: 0.16, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });
  const shieldBubble = new Mesh(new SphereGeometry(1, 28, 18), shieldMat);
  shieldBubble.scale.set(1.25, 1.35, 1.9);
  shieldBubble.position.y = 0.95;
  shieldBubble.visible = false;
  surfer.add(shieldBubble);
  const shieldRing = auraRing(0x7df3ff, 1.1, 0.025);
  shieldRing.rotation.x = Math.PI / 2;
  const pllRing = auraRing(0xffd24a, 1.0, 0.04);
  pllRing.rotation.x = Math.PI / 2;
  const pllGlow = new Sprite(new SpriteMaterial({ map: auraGlow, color: 0xffc83a, blending: AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55 }));
  pllGlow.scale.setScalar(4.2);
  pllGlow.position.y = 1.0;
  pllGlow.visible = false;
  surfer.add(pllGlow);
  const osRing = auraRing(0xb37bff, 0.9, 0.03);
  const osRing2 = auraRing(0xd8b8ff, 0.7, 0.02);
  const magRing = auraRing(0x34f5a0, 1.0, 0.035);
  magRing.rotation.x = Math.PI / 2;
  const magRing2 = auraRing(0x34f5a0, 1.0, 0.025);
  magRing2.rotation.x = Math.PI / 2;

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

  // power-up pickups: one pool per kind, each a distinct glowing shape
  interface PowerItem { kind: PowerKind; g: Group; core: Group; glow: Sprite }
  const powerItems: PowerItem[] = [];
  const powerTex: Record<PowerKind, CanvasTexture> = {
    pll: glowTexture(POWER_RGB.pll),
    shield: glowTexture(POWER_RGB.shield),
    os2: glowTexture(POWER_RGB.os2),
    magnet: glowTexture(POWER_RGB.magnet),
  };
  for (const kind of ['pll', 'shield', 'os2', 'magnet'] as const) {
    for (let i = 0; i < POWER_POOL; i += 1) {
      const col = POWER_COLORS[kind];
      const m = new MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.9, roughness: 0.25, metalness: 0.6 });
      const core = new Group();
      if (kind === 'pll') {
        const d = new Mesh(new OctahedronGeometry(0.5, 0), m);
        d.scale.set(0.85, 1.25, 0.85);
        core.add(d);
      } else if (kind === 'shield') {
        core.add(new Mesh(new IcosahedronGeometry(0.46, 0), new MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.6, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.7, flatShading: true })));
        core.add(new Mesh(new TorusGeometry(0.66, 0.045, 8, 32), m));
      } else if (kind === 'os2') {
        core.add(new Mesh(new TorusGeometry(0.42, 0.075, 10, 32), m));
        const t2 = new Mesh(new TorusGeometry(0.42, 0.075, 10, 32), m);
        t2.rotation.y = Math.PI / 2;
        core.add(t2);
      } else {
        const hs = new Mesh(new TorusGeometry(0.4, 0.12, 10, 24, Math.PI * 1.5), m);
        hs.rotation.z = Math.PI * 0.25 + Math.PI / 2;
        core.add(hs);
      }
      const g = new Group();
      g.add(core);
      const badge = new Mesh(new TorusGeometry(0.88, 0.05, 8, 40), new MeshStandardMaterial({ color: 0xf3d36b, emissive: 0x8a6a10, roughness: 0.25, metalness: 0.85 }));
      g.add(badge);
      const glow = new Sprite(new SpriteMaterial({ map: powerTex[kind], blending: AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.95 }));
      glow.scale.setScalar(3.4);
      g.add(glow);
      g.visible = false;
      scene.add(g);
      powerItems.push({ kind, g, core, glow });
    }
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
  let sprayAcc = 0;
  let lastSteer = 0;
  let camRoll = 0;
  let fovNow = 70;

  function render(fr: FrameState): void {
    const dt = Math.min(0.05, Math.max(0.001, fr.dt));
    U.uHeight.value = fr.height;
    U.uChop.value = fr.jitter;
    U.uTime.value = fr.time;
    U.uScroll.value = fr.scroll;
    U.uCurl.value = 0.62 + fr.lock * 1.25 + fr.lockProgress * 0.12;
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
    // board banks into the carve (roll), yaws a little, noses down when crouching
    tilt.rotation.z = Math.atan(slope) * 0.9 - lastSteer * 0.07 + fr.tumble * 5.5;
    tilt.rotation.y = -lastSteer * 0.06 + fr.tumble * 2;
    tilt.rotation.x = -0.03 - cr * 0.07;
    const lean = Math.max(-1, Math.min(1, lastSteer * 0.18));
    pose(cr, lean, Math.sin(fr.time * 3.1) * 0.25 + lean * 0.9, fr.time);
    surfer.visible = true;

    // auras: only the active power-ups, blinking in their last moments
    const blink = (frac: number): number => (frac > 0.22 ? 1 : 0.35 + 0.65 * (Math.sin(fr.time * 22) * 0.5 + 0.5));
    const pulse = Math.sin(fr.time * 5) * 0.5 + 0.5;
    shieldBubble.visible = fr.shield;
    shieldRing.visible = fr.shield;
    if (fr.shield) {
      shieldMat.opacity = 0.12 + 0.1 * pulse;
      shieldBubble.rotation.y = fr.time * 0.4;
      shieldRing.position.y = 0.5 + pulse * 0.9;
      shieldRing.scale.setScalar(1.0 + 0.1 * pulse);
    }
    pllRing.visible = fr.pll > 0;
    pllGlow.visible = fr.pll > 0;
    if (fr.pll > 0) {
      const b = blink(fr.pll);
      pllRing.position.y = 0.12;
      pllRing.scale.setScalar(0.9 + 0.25 * pulse);
      (pllRing.material as MeshBasicMaterial).opacity = 0.85 * b;
      (pllGlow.material as SpriteMaterial).opacity = (0.32 + 0.25 * pulse) * b;
    }
    osRing.visible = fr.os2 > 0;
    osRing2.visible = fr.os2 > 0;
    if (fr.os2 > 0) {
      const b = blink(fr.os2);
      osRing.position.y = 1.0;
      osRing2.position.y = 1.0;
      osRing.rotation.set(fr.time * 1.7, fr.time * 1.1, 0);
      osRing2.rotation.set(fr.time * -1.3, fr.time * 1.9, 0.6);
      (osRing.material as MeshBasicMaterial).opacity = 0.8 * b;
      (osRing2.material as MeshBasicMaterial).opacity = 0.7 * b;
    }
    magRing.visible = fr.magnet > 0;
    magRing2.visible = fr.magnet > 0;
    if (fr.magnet > 0) {
      const b = blink(fr.magnet);
      const ph = (fr.time * 0.9) % 1;
      magRing.position.y = 0.2;
      magRing2.position.y = 0.2;
      magRing.scale.setScalar(2.6 - ph * 1.8);
      magRing2.scale.setScalar(2.6 - ((ph + 0.5) % 1) * 1.8);
      (magRing.material as MeshBasicMaterial).opacity = 0.9 * ph * b;
      (magRing2.material as MeshBasicMaterial).opacity = 0.9 * ((ph + 0.5) % 1) * b;
    }
    // pocket glow on the water: wide and bright with PLL BOOST, hidden otherwise
    U.uPocket.value.set(fToX(fr.pocketHi), fToX(fr.pocketLo), fr.pll > 0 ? blink(fr.pll) : 0);

    // objects
    let oi = 0;
    let si = 0;
    for (const it of powerItems) it.g.visible = false;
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
      } else if (o.kind === 'power' && o.power) {
        const it = powerItems.find((p) => p.kind === o.power && !p.g.visible);
        if (it) {
          it.g.visible = true;
          it.g.position.set(x, y + 0.25 + Math.sin(fr.time * 2.4 + o.id) * 0.18, o.d);
          it.core.rotation.y = fr.time * 1.8 + o.id;
          it.core.rotation.x = Math.sin(fr.time * 1.3 + o.id) * 0.4;
          const near = Math.max(0, 1 - o.d / 70);
          it.g.scale.setScalar(0.95 + near * 0.7);
          it.glow.scale.setScalar(3.2 + Math.sin(fr.time * 6 + o.id) * 0.5);
        }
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
    // rail spray while carving: from the outside rail, proportional to the lateral speed
    const carve = Math.min(1, Math.abs(lastSteer) / 3);
    sprayAcc += dt * carve * (60 + fr.v * 30) * rate;
    const side = lastSteer > 0 ? 1 : -1;
    while (sprayAcc >= 1) {
      sprayAcc -= 1;
      emit(sx - side * 0.28 + rand(-0.1, 0.1), sy + 0.12, rand(-0.5, 0.7), -side * rand(1.5, 4.2), rand(1.8, 4.4), rand(-1.5, 2) - fr.v * 1.5, rand(0.45, 0.9), rand(0.08, 0.17), 1, 1, 1, 0.85);
    }
    // gold shimmer around the board while PLL BOOST is on
    if (fr.pll > 0 && Math.random() < 0.5 * rate) emit(sx + rand(-0.9, 0.9), sy + 0.1, rand(-0.8, 0.8), 0, rand(0.5, 1.4), -fr.v * 3, 0.7, 0.09, 1, 0.8, 0.25, 0.8);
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
    } else if (kind === 'power') {
      for (let i = 0; i < 26 * profile.particleScale + 8; i += 1) {
        emit(x, y + 0.2, d, rand(-3.5, 3.5), rand(0.5, 5), rand(-2, 2) - 3, rand(0.6, 1.2), rand(0.13, 0.28), 1, 0.95, 0.6, 1);
      }
    } else if (kind === 'shield') {
      shakeBoost = 0.7;
      for (let i = 0; i < 36 * profile.particleScale + 8; i += 1) {
        emit(curSx + rand(-0.6, 0.6), curSy + rand(0.3, 1.8), rand(-1, 1.5), rand(-5, 5), rand(0.5, 5), rand(-3, 3), rand(0.5, 1.0), rand(0.12, 0.26), 0.3, 0.95, 1, 1);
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
    suitTex.dispose();
    waxTex.dispose();
    auraGlow.dispose();
    for (const k of Object.keys(powerTex) as PowerKind[]) powerTex[k].dispose();
    orbGlowTex.dispose();
    spikeGlowTex.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }

  void Color;
  return { render, resize, setQuality, event, dispose };
}
