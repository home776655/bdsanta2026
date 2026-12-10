import * as THREE from 'three';
import type { Part } from './glsl';

/* CPU particle pool drawn as soft round sprites: snow dust puffs (normal blend) and glow sparks (additive). */

const VERT = /* glsl */ `
  attribute float aSize; attribute float aAge; attribute vec3 aCol;
  uniform float uScale;
  varying float vAge; varying vec3 vCol;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vAge = aAge; vCol = aCol;
    gl_PointSize = clamp(aSize * uScale / max(-mv.z, 0.3), 0.0, 160.0) * step(aAge, 0.999);
    gl_Position = projectionMatrix * mv;
  }
`;
const FRAG = /* glsl */ `
  uniform float uOpacity; varying float vAge; varying vec3 vCol;
  void main() {
    float r = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.05, r) * (1.0 - vAge) * uOpacity;
    if (a < 0.005) discard;
    gl_FragColor = vec4(vCol, a);
  }
`;

export interface SoftOptions {
  max: number;
  additive: boolean;
  opacity: number;
  gravity: number;
  drag: number;
  grow: number;
}

export interface SoftPoints extends Part {
  spawn(
    x: number, y: number, z: number,
    count: number, speed: number, size: number, life: number, color: number, up?: number,
  ): void;
  setScale(s: number): void;
}

export function createSoftPoints(o: SoftOptions): SoftPoints {
  const n = o.max;
  const pos = new Float32Array(n * 3);
  const vel = new Float32Array(n * 3);
  const size = new Float32Array(n);
  const base = new Float32Array(n);
  const age = new Float32Array(n).fill(1);
  const life = new Float32Array(n).fill(1);
  const col = new Float32Array(n * 3);
  const geo = new THREE.BufferGeometry();
  const pA = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  const sA = new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage);
  const aA = new THREE.BufferAttribute(age, 1).setUsage(THREE.DynamicDrawUsage);
  const cA = new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', pA);
  geo.setAttribute('aSize', sA);
  geo.setAttribute('aAge', aA);
  geo.setAttribute('aCol', cA);
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: { uScale: { value: 600 }, uOpacity: { value: o.opacity } },
    transparent: true,
    depthWrite: false,
    blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = o.additive ? 8 : 6;
  let cursor = 0;
  const c = new THREE.Color();
  return {
    object: pts,
    spawn(x, y, z, count, speed, sz, lf, color, up = 0.4) {
      c.setHex(color);
      for (let k = 0; k < count; k += 1) {
        const i = cursor;
        cursor = (cursor + 1) % n;
        const a = Math.random() * Math.PI * 2;
        const e = (Math.random() - 0.35) * 1.6;
        const sp = speed * (0.35 + Math.random() * 0.75);
        pos[i * 3] = x + (Math.random() - 0.5) * 0.2;
        pos[i * 3 + 1] = y + (Math.random() - 0.5) * 0.2;
        pos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.2;
        vel[i * 3] = Math.cos(a) * sp;
        vel[i * 3 + 1] = e * sp * 0.6 + up * speed;
        vel[i * 3 + 2] = Math.sin(a) * sp;
        base[i] = sz * (0.6 + Math.random() * 0.8);
        size[i] = base[i] ?? sz;
        life[i] = lf * (0.7 + Math.random() * 0.6);
        age[i] = 0;
        col[i * 3] = c.r;
        col[i * 3 + 1] = c.g;
        col[i * 3 + 2] = c.b;
      }
    },
    setScale(s) {
      mat.uniforms['uScale'].value = s;
    },
    update(dt) {
      const k = Math.exp(-o.drag * dt);
      for (let i = 0; i < n; i += 1) {
        const a = age[i] ?? 1;
        if (a >= 1) continue;
        const na = a + dt / (life[i] ?? 1);
        age[i] = na;
        vel[i * 3 + 1] = (vel[i * 3 + 1] ?? 0) - o.gravity * dt;
        vel[i * 3] = (vel[i * 3] ?? 0) * k;
        vel[i * 3 + 1] = (vel[i * 3 + 1] ?? 0) * k;
        vel[i * 3 + 2] = (vel[i * 3 + 2] ?? 0) * k;
        pos[i * 3] = (pos[i * 3] ?? 0) + (vel[i * 3] ?? 0) * dt;
        pos[i * 3 + 1] = (pos[i * 3 + 1] ?? 0) + (vel[i * 3 + 1] ?? 0) * dt;
        pos[i * 3 + 2] = (pos[i * 3 + 2] ?? 0) + (vel[i * 3 + 2] ?? 0) * dt;
        size[i] = (base[i] ?? 0) * (1 + o.grow * na);
      }
      pA.needsUpdate = true;
      sA.needsUpdate = true;
      aA.needsUpdate = true;
      cA.needsUpdate = true;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
