import * as THREE from 'three';
import { DISTRICT_IDS, districtAt } from './world';
import type { DistrictId } from './world';

/*
 * Smorza Usei: themed side districts that cross-fade every ~35 s (office city at night, server farm,
 * recording studio, sunset harbour, neon audio lab) with two parallax depths. Only the districts that are
 * visible (one, or two while fading) are updated. Pure rendering: the game loop calls `update` every frame.
 */

export type DTier = 'high' | 'med' | 'low';

export interface DistrictPalette {
  id: DistrictId;
  name: string;
  sky: [string, string, string, string, string];
  fog: number;
  ground: number;
  hemi: [number, number];
  horizon: number;
  sun: number;
  sunY: number;
  sunScale: number;
}

export const DISTRICT_PALETTES: Record<DistrictId, DistrictPalette> = {
  office: {
    id: 'office', name: 'Ufficio di notte',
    sky: ['#02040a', '#0a1228', '#16204a', '#2c3463', '#5a4a78'],
    fog: 0x0b1226, ground: 0x070b16, hemi: [0x8fb4ff, 0x0b1220], horizon: 0x7a6ad0, sun: 0xcfdcff, sunY: 24, sunScale: 22,
  },
  servers: {
    id: 'servers', name: 'Server farm',
    sky: ['#02080a', '#061a20', '#0a2c35', '#0d4450', '#14707a'],
    fog: 0x07222a, ground: 0x04100f, hemi: [0x7fffe0, 0x04161a], horizon: 0x18d8b0, sun: 0x38f0c8, sunY: 10, sunScale: 36,
  },
  studio: {
    id: 'studio', name: 'Studio di registrazione',
    sky: ['#0e0604', '#22100a', '#3e1c0e', '#74360f', '#c0661c'],
    fog: 0x20110a, ground: 0x0e0805, hemi: [0xffc78a, 0x1a0e08], horizon: 0xff9a3c, sun: 0xffb45a, sunY: 12, sunScale: 40,
  },
  harbour: {
    id: 'harbour', name: 'Porto al tramonto',
    sky: ['#26184a', '#6e3470', '#d9607e', '#ff9a5c', '#ffd58c'],
    fog: 0x7e4660, ground: 0x1a2640, hemi: [0xffc09a, 0x2a2a52], horizon: 0xffa060, sun: 0xffc27a, sunY: 7, sunScale: 78,
  },
  lab: {
    id: 'lab', name: 'Laboratorio neon',
    sky: ['#05010e', '#14052a', '#2c0b4c', '#5e1274', '#b0268a'],
    fog: 0x15062a, ground: 0x08030f, hemi: [0xd08aff, 0x12061e], horizon: 0xff3cc8, sun: 0x38e8ff, sunY: 14, sunScale: 44,
  },
};

export interface DistrictFrame {
  dt: number;
  time: number;
  speed: number;
  distance: number;
  beat: number;
  motion: number;
}

export interface DistrictState {
  a: number;
  b: number;
  t: number;
  name: string;
  /** Blended 5-stop sky gradient, horizon and sun colours. */
  sky: THREE.Color[];
  horizon: THREE.Color;
  sun: THREE.Color;
  sunY: number;
  sunScale: number;
  fog: THREE.Color;
  ground: THREE.Color;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
}

export interface Districts {
  update(f: DistrictFrame): DistrictState;
  setTier(t: DTier): void;
  dispose(): void;
}

/* ---------------- helpers ---------------- */

interface Scatter {
  mesh: THREE.InstancedMesh;
  n: number;
  x: number[];
  z: number[];
  sx: number[];
  sy: number[];
  sz: number[];
  y: number;
  mul: number;
  span: number;
  far: boolean;
  anim?: (i: number, time: number, beat: number) => number;
}

interface ScatterSpec {
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
  n: number;
  xMin: number;
  xMax: number;
  sx: [number, number];
  sy: [number, number];
  sz: [number, number];
  /** y of the centre = sy * yK + y0. yK 0.5 = standing on the ground. */
  yK?: number;
  y0?: number;
  mul: number;
  span?: number;
  colors?: number[];
  far?: boolean;
  from?: Scatter;
  anim?: Scatter['anim'];
  seed?: number;
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat?: [number, number]): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (g) draw(g);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  return t;
}

class District {
  readonly group = new THREE.Group();
  readonly mats: THREE.Material[] = [];
  readonly scatters: Scatter[] = [];
  readonly textures: THREE.Texture[] = [];
  readonly geos: THREE.BufferGeometry[] = [];
  extra?: (time: number, beat: number, w: number) => void;
  weight = -1;
  private readonly tmp = new THREE.Object3D();

  constructor() {
    this.group.visible = false;
  }

  mat<T extends THREE.Material>(m: T): T {
    m.transparent = true;
    this.mats.push(m);
    return m;
  }

  tex<T extends THREE.Texture>(t: T): T {
    this.textures.push(t);
    return t;
  }

  geo<T extends THREE.BufferGeometry>(g: T): T {
    this.geos.push(g);
    return g;
  }

  add(spec: ScatterSpec): Scatter {
    const span = spec.span ?? 150;
    const mesh = new THREE.InstancedMesh(spec.geo, spec.mat, spec.n);
    mesh.frustumCulled = false;
    const sc: Scatter = {
      mesh, n: spec.n, x: [], z: [], sx: [], sy: [], sz: [], y: 0, mul: spec.mul, span, far: !!spec.far, anim: spec.anim,
    };
    const col = new THREE.Color();
    for (let i = 0; i < spec.n; i += 1) {
      if (spec.from) {
        sc.x.push(spec.from.x[i]);
        sc.z.push(spec.from.z[i]);
      } else {
        const side = i % 2 === 0 ? -1 : 1;
        sc.x.push(side * rnd(spec.xMin, spec.xMax));
        sc.z.push(-(i / spec.n) * span - Math.random() * 4);
      }
      sc.sx.push(rnd(spec.sx[0], spec.sx[1]));
      sc.sy.push(rnd(spec.sy[0], spec.sy[1]));
      sc.sz.push(rnd(spec.sz[0], spec.sz[1]));
      if (spec.colors) {
        col.setHex(spec.colors[Math.floor(Math.random() * spec.colors.length)]);
        mesh.setColorAt(i, col);
      }
    }
    sc.y = spec.y0 ?? 0;
    (sc as Scatter & { yK: number }).yK = spec.yK ?? 0.5;
    this.group.add(mesh);
    this.scatters.push(sc);
    return sc;
  }

  step(dt: number, speed: number, time: number, beat: number, countK: number, hideFar: boolean): void {
    const o = this.tmp;
    for (const s of this.scatters) {
      const vis = !(hideFar && s.far);
      s.mesh.visible = vis;
      if (!vis) continue;
      const yK = (s as Scatter & { yK: number }).yK;
      const cnt = Math.max(1, Math.ceil(s.n * countK));
      s.mesh.count = cnt;
      for (let i = 0; i < cnt; i += 1) {
        s.z[i] += speed * dt * s.mul;
        if (s.z[i] > 14) s.z[i] -= s.span;
        const k = s.anim ? s.anim(i, time, beat) : 1;
        const h = s.sy[i] * k;
        o.position.set(s.x[i], h * yK + s.y, s.z[i]);
        o.scale.set(s.sx[i], h, s.sz[i]);
        o.updateMatrix();
        s.mesh.setMatrixAt(i, o.matrix);
      }
      s.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  setWeight(w: number): void {
    if (Math.abs(w - this.weight) < 0.004) return;
    this.weight = w;
    this.group.visible = w > 0.01;
    for (const m of this.mats) {
      m.opacity = w;
      m.depthWrite = w > 0.97;
    }
  }

  dispose(): void {
    this.scatters.forEach((s) => s.mesh.dispose());
    this.mats.forEach((m) => m.dispose());
    this.textures.forEach((t) => t.dispose());
    this.geos.forEach((g) => g.dispose());
  }
}

/* ---------------- the five districts ---------------- */

function buildOffice(): District {
  const d = new District();
  const box = d.geo(new THREE.BoxGeometry(1, 1, 1));
  const win = d.tex(canvasTex(64, 128, (g) => {
    g.fillStyle = '#10182c';
    g.fillRect(0, 0, 64, 128);
    for (let y = 6; y < 124; y += 12) {
      for (let x = 6; x < 60; x += 11) {
        const r = Math.random();
        g.fillStyle = r < 0.45 ? '#ffd88a' : r < 0.6 ? '#9fd4ff' : '#1a2440';
        g.fillRect(x, y, 6, 7);
      }
    }
  }));
  const mkMat = () => d.mat(new THREE.MeshStandardMaterial({
    map: win, emissiveMap: win, emissive: 0xffffff, emissiveIntensity: 0.85, roughness: 0.6, metalness: 0.2, color: 0xffffff,
  }));
  d.add({ geo: box, mat: mkMat(), n: 22, xMin: 14, xMax: 26, sx: [4, 7], sy: [8, 26], sz: [4, 7], mul: 0.95, colors: [0x7a8aa8, 0x8f9bb8, 0x6a7890, 0xa0aac4] });
  d.add({ geo: box, mat: mkMat(), n: 24, xMin: 30, xMax: 58, sx: [6, 11], sy: [22, 56], sz: [6, 10], mul: 0.55, far: true, colors: [0x66728e, 0x7a86a4, 0x58647e] });
  // soft street lamps along the road
  const lampMat = d.mat(new THREE.MeshBasicMaterial({ color: 0xffd9a0 }));
  const lamp = d.add({ geo: box, mat: lampMat, n: 16, xMin: 5.7, xMax: 5.9, sx: [0.16, 0.16], sy: [0.16, 0.16], sz: [0.16, 0.16], yK: 0, y0: 3.4, mul: 1, span: 140 });
  void lamp;
  const poleMat = d.mat(new THREE.MeshStandardMaterial({ color: 0x1b2438, roughness: 0.5, metalness: 0.5 }));
  d.add({ geo: box, mat: poleMat, n: 16, xMin: 0, xMax: 0, sx: [0.1, 0.1], sy: [3.5, 3.5], sz: [0.1, 0.1], mul: 1, span: 140, from: lamp });
  return d;
}

function buildServers(): District {
  const d = new District();
  const box = d.geo(new THREE.BoxGeometry(1, 1, 1));
  const rack = d.tex(canvasTex(64, 128, (g) => {
    g.fillStyle = '#0b1418';
    g.fillRect(0, 0, 64, 128);
    for (let y = 4; y < 124; y += 8) {
      g.fillStyle = '#16232a';
      g.fillRect(3, y, 58, 6);
      for (let x = 8; x < 56; x += 6) {
        const r = Math.random();
        g.fillStyle = r < 0.5 ? '#2cffb0' : r < 0.7 ? '#38b8ff' : r < 0.78 ? '#ffb23c' : '#1b2c33';
        g.fillRect(x, y + 2, 3, 2);
      }
    }
  }));
  const rackMat = d.mat(new THREE.MeshStandardMaterial({ map: rack, emissiveMap: rack, emissive: 0xffffff, emissiveIntensity: 1.0, roughness: 0.5, metalness: 0.5 }));
  d.add({ geo: box, mat: rackMat, n: 24, xMin: 12.5, xMax: 22, sx: [2.2, 2.6], sy: [4, 10], sz: [2.6, 3.4], mul: 0.95 });
  d.add({ geo: box, mat: rackMat, n: 22, xMin: 28, xMax: 52, sx: [3.5, 5], sy: [14, 34], sz: [4, 6], mul: 0.55, far: true });
  const cable = d.mat(new THREE.MeshBasicMaterial({ color: 0x2cffb0 }));
  d.add({ geo: box, mat: cable, n: 22, xMin: 10.4, xMax: 10.6, sx: [0.08, 0.08], sy: [0.08, 0.08], sz: [5, 5], yK: 0, y0: 0.12, mul: 1, span: 132 });
  const cable2 = d.mat(new THREE.MeshBasicMaterial({ color: 0x38b8ff }));
  d.add({ geo: box, mat: cable2, n: 22, xMin: 11.1, xMax: 11.3, sx: [0.08, 0.08], sy: [0.08, 0.08], sz: [3, 3], yK: 0, y0: 0.4, mul: 1, span: 132 });
  d.extra = (time) => {
    rackMat.emissiveIntensity = 0.85 + Math.sin(time * 9) * 0.1 + Math.sin(time * 23) * 0.05;
  };
  return d;
}

function buildStudio(): District {
  const d = new District();
  const box = d.geo(new THREE.BoxGeometry(1, 1, 1));
  const wave = d.tex(canvasTex(64, 64, (g) => {
    g.fillStyle = '#3a2418';
    g.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 8; i += 1) {
      g.fillStyle = i % 2 ? '#6a4328' : '#2a1810';
      g.beginPath();
      g.moveTo(0, i * 8);
      g.quadraticCurveTo(32, i * 8 + 8, 64, i * 8);
      g.lineTo(64, i * 8 + 8);
      g.quadraticCurveTo(32, i * 8 + 16, 0, i * 8 + 8);
      g.closePath();
      g.fill();
    }
  }));
  const panelMat = d.mat(new THREE.MeshStandardMaterial({ map: wave, emissiveMap: wave, emissive: 0xffa860, emissiveIntensity: 0.32, roughness: 0.85 }));
  d.add({ geo: box, mat: panelMat, n: 26, xMin: 12.5, xMax: 14, sx: [0.8, 1.2], sy: [5, 8], sz: [5.5, 5.5], mul: 1, span: 143, colors: [0xffffff, 0xe8d0c0, 0xd8b8a0] });
  d.add({ geo: box, mat: panelMat, n: 20, xMin: 30, xMax: 52, sx: [5, 8], sy: [12, 26], sz: [5, 8], mul: 0.55, far: true, colors: [0xb89880, 0xa08068] });
  const spk = d.tex(canvasTex(64, 96, (g) => {
    g.fillStyle = '#17110e';
    g.fillRect(0, 0, 64, 96);
    for (const [cy, r] of [[28, 20], [70, 13]] as const) {
      g.fillStyle = '#2b211b';
      g.beginPath(); g.arc(32, cy, r + 4, 0, 7); g.fill();
      g.fillStyle = '#0a0706';
      g.beginPath(); g.arc(32, cy, r, 0, 7); g.fill();
      g.fillStyle = '#4a3a30';
      g.beginPath(); g.arc(32, cy, r * 0.35, 0, 7); g.fill();
    }
  }));
  const spkMat = d.mat(new THREE.MeshStandardMaterial({ map: spk, roughness: 0.6, metalness: 0.2 }));
  d.add({
    geo: box, mat: spkMat, n: 12, xMin: 16, xMax: 21, sx: [2.2, 2.6], sy: [4.2, 6], sz: [2.2, 2.6], mul: 0.95, span: 140,
    anim: (i, t, b) => 1 + b * 0.04 * (i % 2 ? 1 : -1) + Math.sin(t * 2 + i) * 0.01,
  });
  const onair = d.mat(new THREE.MeshBasicMaterial({ color: 0xff2a2a }));
  const sign = d.add({ geo: box, mat: onair, n: 8, xMin: 11.8, xMax: 12.2, sx: [0.3, 0.3], sy: [1.2, 1.2], sz: [3, 3], yK: 0, y0: 6.4, mul: 1, span: 120 });
  void sign;
  d.extra = (time, beat) => {
    onair.color.setHex(0xff2a2a).multiplyScalar(0.7 + 0.3 * Math.max(beat, 0.5 + 0.5 * Math.sin(time * 3)));
  };
  return d;
}

function buildHarbour(): District {
  const d = new District();
  const box = d.geo(new THREE.BoxGeometry(1, 1, 1));
  const water = d.mat(new THREE.MeshStandardMaterial({ color: 0x2c4a82, roughness: 0.25, metalness: 0.35, emissive: 0xc0607a, emissiveIntensity: 0.18 }));
  const wMesh = new THREE.Mesh(d.geo(new THREE.PlaneGeometry(52, 170)), water);
  wMesh.rotation.x = -Math.PI / 2;
  const wMesh2 = wMesh.clone();
  wMesh.position.set(-39, -0.35, -68);
  wMesh2.position.set(39, -0.35, -68);
  d.group.add(wMesh, wMesh2);
  const stripe = d.tex(canvasTex(32, 64, (g) => {
    const gr = g.createLinearGradient(0, 0, 32, 0);
    gr.addColorStop(0, 'rgba(255,200,130,0)');
    gr.addColorStop(0.5, 'rgba(255,220,160,1)');
    gr.addColorStop(1, 'rgba(255,200,130,0)');
    g.fillStyle = gr;
    g.fillRect(0, 28, 32, 6);
  }));
  const glint = d.mat(new THREE.MeshBasicMaterial({ map: stripe, color: 0xffc890, blending: THREE.AdditiveBlending, depthWrite: false }));
  d.add({
    geo: d.geo(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), mat: glint, n: 40, xMin: 14, xMax: 50, sx: [4, 9], sy: [1, 1], sz: [2, 4],
    yK: 0, y0: -0.3, mul: 0.9, span: 150,
  });
  d.extra = (time) => {
    glint.color.setHex(0xffc890).multiplyScalar(0.75 + 0.25 * Math.sin(time * 2.4));
  };
  const cont = d.tex(canvasTex(64, 64, (g) => {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 64, 64);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    for (let x = 4; x < 64; x += 8) g.fillRect(x, 4, 3, 56);
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(0, 0, 64, 3);
    g.fillRect(0, 61, 64, 3);
  }));
  const contMat = d.mat(new THREE.MeshStandardMaterial({ map: cont, roughness: 0.55, metalness: 0.3, emissive: 0x401818, emissiveIntensity: 0.25 }));
  d.add({ geo: box, mat: contMat, n: 26, xMin: 12, xMax: 20, sx: [2.4, 2.6], sy: [2.5, 5.2], sz: [5.8, 6.4], mul: 0.95, colors: [0xd8503c, 0x3c78d8, 0xe89a2c, 0x2ca8a0, 0xe8c83c, 0x8a4ad0] });
  const steel = d.mat(new THREE.MeshStandardMaterial({ color: 0xff8a3c, roughness: 0.5, metalness: 0.4, emissive: 0xff7a30, emissiveIntensity: 0.18 }));
  const legs = d.add({ geo: box, mat: steel, n: 8, xMin: 24, xMax: 30, sx: [0.7, 0.7], sy: [17, 21], sz: [0.7, 0.7], mul: 0.8, span: 144 });
  d.add({ geo: box, mat: steel, n: 8, xMin: 0, xMax: 0, sx: [0.5, 0.5], sy: [0.5, 0.5], sz: [11, 11], yK: 0, y0: 19.5, mul: 0.8, span: 144, from: legs });
  d.add({ geo: box, mat: steel, n: 14, xMin: 34, xMax: 60, sx: [8, 14], sy: [1.2, 3], sz: [20, 34], mul: 0.5, far: true, y0: 0, yK: 0.5, colors: [0x2a3a5a, 0x3a4a6a] });
  return d;
}

function buildLab(): District {
  const d = new District();
  const box = d.geo(new THREE.BoxGeometry(1, 1, 1));
  const win = d.tex(canvasTex(64, 128, (g) => {
    g.fillStyle = '#0c0818';
    g.fillRect(0, 0, 64, 128);
    for (let y = 6; y < 124; y += 14) {
      for (let x = 5; x < 60; x += 13) {
        const r = Math.random();
        g.fillStyle = r < 0.35 ? '#ff4ad0' : r < 0.6 ? '#38e8ff' : '#1a1030';
        g.fillRect(x, y, 8, 8);
      }
    }
  }));
  const glass = d.mat(new THREE.MeshStandardMaterial({ map: win, emissiveMap: win, emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.2, metalness: 0.6 }));
  d.add({ geo: box, mat: glass, n: 22, xMin: 28, xMax: 56, sx: [6, 10], sy: [20, 50], sz: [6, 10], mul: 0.55, far: true, colors: [0x8a7ab0, 0xa890c8, 0x7a68a0] });
  const bars = d.mat(new THREE.MeshBasicMaterial({ color: 0x38e8ff }));
  d.add({
    geo: box, mat: bars, n: 26, xMin: 12, xMax: 27, sx: [0.9, 1.3], sy: [3, 9], sz: [0.9, 1.3], mul: 0.9, span: 143,
    colors: [0x38e8ff, 0xff4ad0, 0x9a6bff],
    anim: (i, t, b) => 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 3 + i * 0.9)) + b * 0.15,
  });
  const ringGeo = d.geo(new THREE.TorusGeometry(3.2, 0.14, 8, 36).rotateY(Math.PI / 2));
  const ringMat = d.mat(new THREE.MeshBasicMaterial({ color: 0xff4ad0 }));
  const rings = d.add({ geo: ringGeo, mat: ringMat, n: 10, xMin: 15, xMax: 18, sx: [1, 1.5], sy: [1, 1.5], sz: [1, 1.5], yK: 0, y0: 5.2, mul: 1, span: 140, colors: [0xff4ad0, 0x38e8ff] });
  const padMat = d.mat(new THREE.MeshStandardMaterial({ color: 0x1a1030, roughness: 0.3, metalness: 0.6, emissive: 0x6a2aff, emissiveIntensity: 0.25 }));
  d.add({ geo: box, mat: padMat, n: 10, xMin: 15, xMax: 18, sx: [1.2, 1.2], sy: [2.2, 2.2], sz: [1.2, 1.2], mul: 1, span: 140, from: rings });
  d.extra = (_t, beat) => {
    ringMat.color.setHex(0xff4ad0).multiplyScalar(0.8 + beat * 0.5);
  };
  return d;
}

/* ---------------- manager ---------------- */

const BUILDERS: Record<DistrictId, () => District> = {
  office: buildOffice, servers: buildServers, studio: buildStudio, harbour: buildHarbour, lab: buildLab,
};

export function createDistricts(scene: THREE.Scene, initialTier: DTier): Districts {
  const root = new THREE.Group();
  scene.add(root);
  const list: District[] = DISTRICT_IDS.map((id) => {
    const d = BUILDERS[id]();
    root.add(d.group);
    return d;
  });
  let tier = initialTier;

  const pal = DISTRICT_IDS.map((id) => DISTRICT_PALETTES[id]);
  const skyA = pal.map((p) => p.sky.map((s) => new THREE.Color(s)));
  const hex = (n: number) => new THREE.Color(n);
  const state: DistrictState = {
    a: 0, b: 0, t: 0, name: pal[0].name,
    sky: [0, 1, 2, 3, 4].map(() => new THREE.Color()),
    horizon: new THREE.Color(), sun: new THREE.Color(), sunY: 20, sunScale: 30,
    fog: new THREE.Color(), ground: new THREE.Color(), hemiSky: new THREE.Color(), hemiGround: new THREE.Color(),
  };

  return {
    setTier(t) {
      tier = t;
    },
    update(f) {
      const bl = districtAt(f.distance);
      const pa = pal[bl.a];
      const pb = pal[bl.b];
      state.a = bl.a;
      state.b = bl.b;
      state.t = bl.t;
      state.name = (bl.t > 0.5 ? pb : pa).name;
      for (let i = 0; i < 5; i += 1) state.sky[i].lerpColors(skyA[bl.a][i], skyA[bl.b][i], bl.t);
      state.horizon.lerpColors(hex(pa.horizon), hex(pb.horizon), bl.t);
      state.sun.lerpColors(hex(pa.sun), hex(pb.sun), bl.t);
      state.sunY = pa.sunY + (pb.sunY - pa.sunY) * bl.t;
      state.sunScale = pa.sunScale + (pb.sunScale - pa.sunScale) * bl.t;
      state.fog.lerpColors(hex(pa.fog), hex(pb.fog), bl.t);
      state.ground.lerpColors(hex(pa.ground), hex(pb.ground), bl.t);
      state.hemiSky.lerpColors(hex(pa.hemi[0]), hex(pb.hemi[0]), bl.t);
      state.hemiGround.lerpColors(hex(pa.hemi[1]), hex(pb.hemi[1]), bl.t);

      const countK = tier === 'high' ? 1 : tier === 'med' ? 0.8 : 0.55;
      for (let i = 0; i < list.length; i += 1) {
        const w = bl.a === bl.b ? (i === bl.a ? 1 : 0) : i === bl.a ? 1 - bl.t : i === bl.b ? bl.t : 0;
        const d = list[i];
        d.setWeight(w);
        if (w > 0.01) {
          d.step(f.dt, f.speed, f.time, f.beat * f.motion, countK, tier === 'low');
          d.extra?.(f.time, f.beat, w);
        }
      }
      return state;
    },
    dispose() {
      scene.remove(root);
      list.forEach((d) => d.dispose());
    },
  };
}
