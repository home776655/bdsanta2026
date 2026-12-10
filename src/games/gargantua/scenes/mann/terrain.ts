import * as THREE from 'three';
import { GLSL_NOISE, SUN_DIR, HAZE_COLOR, SUN_COLOR, type Part } from './glsl';

/* CPU value noise for the heightfield (build once). */
function h21(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function vnoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = h21(ix, iy);
  const b = h21(ix + 1, iy);
  const c = h21(ix, iy + 1);
  const d = h21(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
function ridged(x: number, y: number): number {
  let a = 0.55;
  let s = 0;
  let w = 1;
  for (let i = 0; i < 5; i += 1) {
    const n = 1 - Math.abs(vnoise(x, y) * 2 - 1);
    const r = n * n;
    s += r * a * w;
    w = Math.min(1, r * 1.6);
    x = x * 2.1 + 3.7;
    y = y * 2.1 + 1.3;
    a *= 0.5;
  }
  return s;
}
const sm = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Height and mountain mask (0 = flat ice plain where the game happens). */
export function mannHeight(x: number, z: number): { h: number; mask: number } {
  const d = Math.hypot(x * 0.85, z + 6);
  const mask = sm(36, 92, d);
  if (mask <= 0) return { h: 0, mask: 0 };
  const base = ridged(x * 0.017 + 4.1, z * 0.017 - 2.3);
  let h = Math.pow(base, 1.5) * 62 + vnoise(x * 0.09, z * 0.09) * 5;
  // glacier terraces in the mid distance
  const terr = Math.floor(h / 4.5) * 4.5;
  h = h + (terr - h) * 0.55 * (1 - sm(14, 26, h));
  return { h: h * mask * mask * (3 - 2 * mask) * 0.9 + mask * 0.6, mask };
}

const VERT = /* glsl */ `
  attribute float aMask;
  varying vec3 vW; varying vec3 vN; varying float vH; varying float vMask;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vW = wp.xyz; vN = normalize(mat3(modelMatrix) * normal); vH = wp.y; vMask = aMask;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FRAG = /* glsl */ `
  uniform float uTime; uniform float uOct; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uHaze; uniform float uFlash;
  varying vec3 vW; varying vec3 vN; varying float vH; varying float vMask;
  ${GLSL_NOISE}
  void main() {
    vec3 toCam = cameraPosition - vW;
    float dist = length(toCam);
    vec3 V = toCam / dist;
    vec3 N = normalize(vN);
    float near = 1.0 - smoothstep(25.0, 130.0, dist);
    vec2 q = vW.xz * 0.45;
    float n0 = vnoise(q); float nx = vnoise(q + vec2(0.2, 0.0)); float nz = vnoise(q + vec2(0.0, 0.2));
    N = normalize(N + near * 0.9 * vec3(n0 - nx, 0.0, n0 - nz));
    float mask = smoothstep(0.02, 0.5, vMask);
    float slope = 1.0 - N.y;
    float broad = fbm2(vW.xz * 0.11 + vH * 0.04, 3.0);

    vec3 snow = vec3(0.84, 0.92, 1.0);
    vec3 rock = vec3(0.05, 0.065, 0.1) * (0.6 + 0.9 * broad);
    float rockAmt = smoothstep(0.32, 0.62, slope + (broad - 0.5) * 0.55 - (1.0 - mask) * 2.0);
    vec3 col = mix(snow * (0.8 + 0.2 * broad), rock, rockAmt);

    // glacial blue ice on the lower steep faces
    float iceAmt = (1.0 - smoothstep(6.0, 24.0, vH)) * mask * smoothstep(0.1, 0.4, slope) * (1.0 - rockAmt * 0.7);
    vec3 iceBlue = vec3(0.22, 0.58, 0.9);
    col = mix(col, iceBlue, iceAmt * 0.85);
    float emis = iceAmt * smoothstep(0.55, 0.9, vnoise(vW.xz * 0.35 + vH * 0.3)) * 0.8;

    // the ice plain: sheet ice, drifting snow streaks and crevasses
    float plain = 1.0 - mask;
    float streak = fbm2(vec2(vW.x * 0.12 - uTime * 0.55, vW.z * 0.8), 3.0);
    vec3 sheet = mix(vec3(0.5, 0.7, 0.88), snow, smoothstep(0.35, 0.7, streak));
    sheet *= 0.85 + 0.25 * fbm2(vW.xz * 0.9, uOct - 1.0);
    vec2 vor = voronoi2(vW.xz * 0.16 + 3.0);
    float crack = 1.0 - smoothstep(0.0, 0.05, vor.y);
    float fine = 1.0 - smoothstep(0.0, 0.025, voronoi2(vW.xz * 0.9).y);
    sheet = mix(sheet, vec3(0.04, 0.12, 0.22), crack * 0.85 * near);
    sheet += vec3(0.1, 0.35, 0.5) * fine * 0.18 * near;
    emis += crack * 0.35 * near * plain + (1.0 - smoothstep(0.05, 0.12, vor.y)) * crack * 0.0;
    col = mix(col, sheet, plain);

    // light: pale low sun + cold sky ambient + rim from the ice
    float diff = max(dot(N, uSunDir), 0.0);
    vec3 amb = mix(vec3(0.07, 0.11, 0.18), vec3(0.22, 0.34, 0.5), N.y * 0.5 + 0.5);
    vec3 light = amb + uSunCol * diff * 1.15 + vec3(0.1, 0.2, 0.32) * max(dot(N, -uSunDir), 0.0) * 0.5;
    col *= light;
    vec3 refl = reflect(-uSunDir, N);
    float spec = pow(max(dot(refl, V), 0.0), 38.0);
    col += uSunCol * spec * (0.25 + iceAmt * 0.9 + plain * 0.6) * (1.0 - rockAmt);
    col += vec3(0.1, 0.8, 0.95) * emis;

    // snow glitter (only near the camera)
    float gl = step(0.9955, hash21(floor(vW.xz * 22.0))) * (0.5 + 0.5 * sin(uTime * 3.0 + hash21(floor(vW.xz * 22.0)) * 80.0));
    col += vec3(0.9, 0.97, 1.0) * gl * near * (1.0 - rockAmt) * 0.9;

    col += vec3(0.3, 0.55, 0.8) * uFlash * 0.18;

    // atmospheric haze: distance plus valley mist
    float f = 1.0 - exp(-dist * 0.0062);
    f = clamp(max(f, exp(-vH * 0.06) * 0.12 * mask), 0.0, 1.0);
    vec3 dir = -V;
    float sg = pow(max(dot(dir, uSunDir), 0.0), 5.0);
    vec3 hz = uHaze + uSunCol * sg * 0.45;
    col = mix(col, hz, f);
    gl_FragColor = vec4(col, 1.0);
  }
`;

export interface TerrainPart extends Part {
  setQuality(octaves: number): void;
  setFlash(f: number): void;
}

export function createTerrain(tier: 'high' | 'med' | 'low'): TerrainPart {
  const segX = tier === 'high' ? 190 : tier === 'med' ? 140 : 100;
  const segZ = tier === 'high' ? 110 : tier === 'med' ? 80 : 56;
  const geo = new THREE.PlaneGeometry(320, 200, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const mask = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const z = pos.getZ(i) - 80; // world z from +20 to -180
    const r = mannHeight(x, z);
    pos.setXYZ(i, x, r.h, z);
    mask[i] = r.mask;
  }
  geo.setAttribute('aMask', new THREE.BufferAttribute(mask, 1));
  geo.computeVertexNormals();
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uTime: { value: 0 },
      uOct: { value: 4 },
      uFlash: { value: 0 },
      uSunDir: { value: SUN_DIR.clone() },
      uSunCol: { value: SUN_COLOR.clone() },
      uHaze: { value: HAZE_COLOR.clone() },
    },
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return {
    object: mesh,
    update(_dt, time) {
      mat.uniforms['uTime'].value = time;
    },
    setQuality(o) {
      mat.uniforms['uOct'].value = o;
    },
    setFlash(f) {
      mat.uniforms['uFlash'].value = f;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}

/* Low drifting snow mist banks over the plain. */
const MIST_FRAG = /* glsl */ `
  uniform float uTime; uniform float uLayer; uniform float uAlpha; uniform vec3 uHaze;
  varying vec3 vW;
  ${GLSL_NOISE}
  void main() {
    vec2 p = vW.xz * 0.045;
    vec2 wind = vec2(uTime * (0.03 + uLayer * 0.015), uTime * 0.006);
    float n = fbm2(p * vec2(1.0, 1.8) + wind + uLayer * 9.0, 4.0);
    float a = smoothstep(0.42, 0.78, n);
    float d = length(vW.xz - cameraPosition.xz);
    a *= smoothstep(4.0, 16.0, d) * (1.0 - smoothstep(60.0, 120.0, d));
    vec3 col = mix(vec3(0.55, 0.72, 0.9), vec3(0.9, 0.96, 1.0), n);
    gl_FragColor = vec4(col, a * uAlpha);
  }
`;
const MIST_VERT = /* glsl */ `
  varying vec3 vW;
  void main() { vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }
`;

export function createMist(layers: number): Part {
  const group = new THREE.Group();
  const mats: THREE.ShaderMaterial[] = [];
  const geo = new THREE.PlaneGeometry(260, 200, 1, 1);
  geo.rotateX(-Math.PI / 2);
  for (let i = 0; i < layers; i += 1) {
    const m = new THREE.ShaderMaterial({
      vertexShader: MIST_VERT,
      fragmentShader: MIST_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uLayer: { value: i },
        uAlpha: { value: i === 0 ? 0.5 : 0.32 },
        uHaze: { value: HAZE_COLOR.clone() },
      },
      transparent: true,
      depthWrite: false,
    });
    mats.push(m);
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(0, 0.9 + i * 1.7, -70);
    mesh.renderOrder = 2;
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  return {
    object: group,
    update(_dt, time) {
      for (const m of mats) m.uniforms['uTime'].value = time;
    },
    dispose() {
      geo.dispose();
      for (const m of mats) m.dispose();
    },
  };
}
