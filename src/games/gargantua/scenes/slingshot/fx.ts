import * as THREE from 'three';
import { SLINGSHOT_HORIZON_R, clamp, evalGravityWellY, type TrailPoint3D } from '../../gargantuaSim';

/* ---------- predicted aim path: marching soft dots + faint guide line ---------- */

const MAX_DOTS = 150;
const MAX_LINE = 260;

const DOT_VERT = /* glsl */ `
  attribute float aAlpha;
  attribute float aSize;
  uniform float uPx;
  varying float vA;
  void main() {
    vA = aAlpha;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uPx;
  }
`;
const DOT_FRAG = /* glsl */ `
  uniform vec3 uColor;
  varying float vA;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float core = smoothstep(0.5, 0.18, d);
    float glow = smoothstep(0.5, 0.0, d) * 0.5;
    float a = (core + glow) * vA;
    gl_FragColor = vec4(mix(uColor, vec3(1.0), core * 0.55) * a, a);
  }
`;

export class AimPreview {
  public readonly group = new THREE.Group();
  private readonly dotGeo = new THREE.BufferGeometry();
  private readonly dotPos = new Float32Array(MAX_DOTS * 3);
  private readonly dotAlpha = new Float32Array(MAX_DOTS);
  private readonly dotSize = new Float32Array(MAX_DOTS);
  private readonly dotMat: THREE.ShaderMaterial;
  private readonly lineGeo = new THREE.BufferGeometry();
  private readonly linePos = new Float32Array(MAX_LINE * 3);
  private readonly lineMat: THREE.LineBasicMaterial;
  private readonly points: THREE.Points;
  private readonly line: THREE.Line;
  private readonly col = new THREE.Color();

  constructor() {
    this.dotGeo.setAttribute('position', new THREE.BufferAttribute(this.dotPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.dotGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.dotAlpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.dotGeo.setAttribute('aSize', new THREE.BufferAttribute(this.dotSize, 1).setUsage(THREE.DynamicDrawUsage));
    this.dotMat = new THREE.ShaderMaterial({
      vertexShader: DOT_VERT,
      fragmentShader: DOT_FRAG,
      uniforms: { uPx: { value: 1 }, uColor: { value: new THREE.Color(0x7ff0ff) } },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    });
    this.points = new THREE.Points(this.dotGeo, this.dotMat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 20;
    this.lineGeo.setAttribute('position', new THREE.BufferAttribute(this.linePos, 3).setUsage(THREE.DynamicDrawUsage));
    this.lineMat = new THREE.LineBasicMaterial({
      color: 0x7ff0ff,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    });
    this.line = new THREE.Line(this.lineGeo, this.lineMat);
    this.line.frustumCulled = false;
    this.line.renderOrder = 19;
    this.group.add(this.line, this.points);
    this.group.visible = false;
  }

  public hide(): void {
    this.group.visible = false;
  }

  public update(pts: readonly TrailPoint3D[], hitsHorizon: boolean, time: number, pixelRatio: number): void {
    if (pts.length < 2) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;
    this.col.setHex(hitsHorizon ? 0xff5a4a : 0x7ff0ff);
    (this.dotMat.uniforms['uColor'] as { value: THREE.Color }).value.copy(this.col);
    (this.dotMat.uniforms['uPx'] as { value: number }).value = pixelRatio;
    this.lineMat.color.copy(this.col);

    // guide line
    const ls = Math.max(1, Math.ceil(pts.length / MAX_LINE));
    let ln = 0;
    for (let i = 0; i < pts.length && ln < MAX_LINE; i += ls) {
      const p = pts[i]!;
      this.linePos[ln * 3] = p.x;
      this.linePos[ln * 3 + 1] = p.y;
      this.linePos[ln * 3 + 2] = p.z;
      ln += 1;
    }
    this.lineGeo.setDrawRange(0, ln);
    (this.lineGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;

    // total length
    let total = 0;
    for (let i = 1; i < pts.length; i += 1) {
      total += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y, pts[i]!.z - pts[i - 1]!.z);
    }
    const spacing = Math.max(0.5, total / (MAX_DOTS - 2));
    let nextAt = (time * 1.6) % spacing; // marching phase
    let acc = 0;
    let n = 0;
    for (let i = 1; i < pts.length && n < MAX_DOTS; i += 1) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      const seg = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      while (nextAt <= acc + seg && n < MAX_DOTS) {
        const f = seg > 1e-6 ? (nextAt - acc) / seg : 0;
        const prog = total > 0 ? nextAt / total : 0;
        this.dotPos[n * 3] = a.x + (b.x - a.x) * f;
        this.dotPos[n * 3 + 1] = a.y + (b.y - a.y) * f;
        this.dotPos[n * 3 + 2] = a.z + (b.z - a.z) * f;
        this.dotAlpha[n] = clamp(1 - prog * 0.65, 0.25, 1) * clamp(prog * 14 + 0.15, 0, 1);
        this.dotSize[n] = 9 - prog * 4;
        n += 1;
        nextAt += spacing;
      }
      acc += seg;
    }
    this.dotGeo.setDrawRange(0, n);
    for (const k of ['position', 'aAlpha', 'aSize']) {
      (this.dotGeo.getAttribute(k) as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  public dispose(): void {
    this.dotGeo.dispose();
    this.dotMat.dispose();
    this.lineGeo.dispose();
    this.lineMat.dispose();
  }
}

/* ---------- light trail: camera facing soft ribbon, hot at the head, fading to the tail ---------- */

const MAX_TRAIL = 200;
const TRAIL_VERT = /* glsl */ `
  attribute vec4 aCol;
  attribute float aSide;
  varying vec4 vCol;
  varying float vSide;
  void main() {
    vCol = aCol;
    vSide = aSide;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const TRAIL_FRAG = /* glsl */ `
  varying vec4 vCol;
  varying float vSide;
  void main() {
    float e = 1.0 - abs(vSide);
    float a = e * e * (0.35 + 0.65 * e) * vCol.a;
    gl_FragColor = vec4(vCol.rgb * a * 1.6, a);
  }
`;

export class LightTrail {
  public readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.BufferGeometry();
  private readonly pos = new Float32Array(MAX_TRAIL * 2 * 3);
  private readonly col = new Float32Array(MAX_TRAIL * 2 * 4);
  private readonly side = new Float32Array(MAX_TRAIL * 2);
  private readonly mat: THREE.ShaderMaterial;
  private readonly cGold = new THREE.Color(0xffd9a0);
  private readonly cBlue = new THREE.Color(0x66d8ff);
  private readonly tmp = new THREE.Color();
  private readonly t = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();

  constructor() {
    const idx: number[] = [];
    for (let i = 0; i < MAX_TRAIL - 1; i += 1) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    for (let i = 0; i < MAX_TRAIL; i += 1) {
      this.side[i * 2] = -1;
      this.side[i * 2 + 1] = 1;
    }
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aCol', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSide', new THREE.BufferAttribute(this.side, 1));
    this.geo.setIndex(idx);
    this.geo.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: TRAIL_VERT,
      fragmentShader: TRAIL_FRAG,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 12;
  }

  public update(trail: readonly TrailPoint3D[], camPos: THREE.Vector3, glow: number): void {
    const n = Math.min(MAX_TRAIL, trail.length);
    if (n < 2) {
      this.mesh.visible = false;
      return;
    }
    // use the newest n points
    const off = trail.length - n;
    for (let i = 0; i < n; i += 1) {
      const c = trail[off + i]!;
      const nx = trail[off + Math.min(n - 1, i + 1)]!;
      const pv = trail[off + Math.max(0, i - 1)]!;
      this.t.set(nx.x - pv.x, nx.y - pv.y, nx.z - pv.z);
      this.v.set(camPos.x - c.x, camPos.y - c.y, camPos.z - c.z);
      this.s.crossVectors(this.t, this.v);
      const l = this.s.length();
      if (l < 1e-6) this.s.set(0, 1, 0);
      else this.s.multiplyScalar(1 / l);
      const prog = i / (n - 1);
      const half = (0.03 + prog * prog * 0.2) * (0.8 + 0.4 * glow);
      const b = i * 6;
      this.pos[b] = c.x + this.s.x * half;
      this.pos[b + 1] = c.y + this.s.y * half;
      this.pos[b + 2] = c.z + this.s.z * half;
      this.pos[b + 3] = c.x - this.s.x * half;
      this.pos[b + 4] = c.y - this.s.y * half;
      this.pos[b + 5] = c.z - this.s.z * half;
      const r = Math.hypot(c.x, c.z);
      const blue = clamp(1 - (r - SLINGSHOT_HORIZON_R) / (SLINGSHOT_HORIZON_R * 2.6), 0, 1);
      this.tmp.copy(this.cGold).lerp(this.cBlue, blue);
      const a = Math.pow(prog, 1.4) * (0.55 + 0.45 * glow);
      const cb = i * 8;
      for (let k = 0; k < 2; k += 1) {
        this.col[cb + k * 4] = this.tmp.r;
        this.col[cb + k * 4 + 1] = this.tmp.g;
        this.col[cb + k * 4 + 2] = this.tmp.b;
        this.col[cb + k * 4 + 3] = a;
      }
    }
    (this.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('aCol') as THREE.BufferAttribute).needsUpdate = true;
    this.geo.setDrawRange(0, (n - 1) * 6);
    this.mesh.visible = true;
  }

  public dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}

/* ---------- spacetime curvature: faint polar lines that fade out ---------- */

export function createCurvatureGrid(): { lines: THREE.LineSegments; dispose(): void } {
  const pos: number[] = [];
  const col: number[] = [];
  const rmax = 19;
  const fadeAt = (r: number): number => clamp(1 - (r - 3) / (rmax - 3), 0, 1) ** 1.6;
  const push = (x: number, z: number, x2: number, z2: number): void => {
    const f0 = fadeAt(Math.hypot(x, z));
    const f1 = fadeAt(Math.hypot(x2, z2));
    pos.push(x, evalGravityWellY(x, z) - 0.2, z, x2, evalGravityWellY(x2, z2) - 0.2, z2);
    col.push(0.35 * f0, 0.6 * f0, 0.9 * f0, 0.35 * f1, 0.6 * f1, 0.9 * f1);
  };
  for (const r of [3.2, 4.6, 6.4, 8.6, 11.2, 14.2, 17.6]) {
    const seg = 72;
    for (let i = 0; i < seg; i += 1) {
      const a0 = (i / seg) * Math.PI * 2;
      const a1 = ((i + 1) / seg) * Math.PI * 2;
      push(Math.cos(a0) * r, Math.sin(a0) * r, Math.cos(a1) * r, Math.sin(a1) * r);
    }
  }
  for (let s = 0; s < 16; s += 1) {
    const a = (s / 16) * Math.PI * 2;
    for (let k = 0; k < 14; k += 1) {
      const r0 = SLINGSHOT_HORIZON_R * 1.3 + (k / 14) * (rmax - 2.7);
      const r1 = SLINGSHOT_HORIZON_R * 1.3 + ((k + 1) / 14) * (rmax - 2.7);
      push(Math.cos(a) * r0, Math.sin(a) * r0, Math.cos(a) * r1, Math.sin(a) * r1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.2,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const lines = new THREE.LineSegments(geo, mat);
  return {
    lines,
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
