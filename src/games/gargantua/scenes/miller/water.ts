import * as THREE from 'three';
import { NOISE_GLSL, SKY_GLSL } from './glsl';

/* Wave frame: the wall runs along world Z, its front (base) is at x = group.x, it faces +x (the player),
 * and the group is yawed WAVE_YAW so the wall recedes diagonally toward the horizon. */
export const WAVE_YAW = -0.04;
export const WAVE_REF_H = 24;
const WAVE_Z_NEAR = 16;
const WAVE_Z_FAR = -170;

/* ------------------------------------------------------------------ ocean */
const OCEAN_VERT = /* glsl */ `
  uniform float uTime;
  varying vec3 vW;
  void main() {
    vec3 p = position;
    vec4 w = modelMatrix * vec4(p, 1.0);
    float a = sin(w.x * 0.5 + w.z * 0.3 - uTime * 1.1) * 0.05 + sin(w.z * 0.9 - uTime * 2.0 + w.x * 0.2) * 0.03;
    w.y += a;
    vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const OCEAN_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uDim;
  uniform float uFront;
  uniform vec3 uRanger;
  uniform float uThrust;
  uniform float uTension;
  varying vec3 vW;
  ${NOISE_GLSL}
  ${SKY_GLSL}

  void main() {
    vec3 toCam = cameraPosition - vW;
    float dist = length(toCam);
    vec3 V = toCam / dist;
    float t = uTime;
    vec2 p = vW.xz + vec2(0.0, -t * 2.4);
    float far = 1.0 / (1.0 + dist * 0.045);

    // Shallow water ripples: analytic sine slopes + one noise layer.
    vec2 g = vec2(0.0);
    g += vec2(0.9, 0.35) * cos(dot(p, vec2(0.9, 0.35)) * 1.0 - t * 0.9) * 0.05;
    g += vec2(-0.5, 1.1) * cos(dot(p, vec2(-0.5, 1.1)) * 1.7 + t * 1.3) * 0.04;
    g += vec2(1.7, -0.6) * cos(dot(p, vec2(1.7, -0.6)) * 2.3 - t * 1.9) * 0.025;
    vec2 q = p * 1.7;
    float n0 = vnoise(q);
    g += vec2(vnoise(q + vec2(0.17, 0.0)) - n0, vnoise(q + vec2(0.0, 0.17)) - n0) * 0.9;

    // Wake behind the Ranger: thrust blast, V wake lines and a pool of light.
    vec2 rel = vW.xz - uRanger.xz;
    float behind = max(rel.y, 0.0);
    float hk = exp(-max(uRanger.y, 0.0) * 0.1) * (0.35 + 0.65 * uThrust);
    float core = exp(-pow(rel.x / (1.3 + 0.14 * behind), 2.0)) * smoothstep(-2.5, 2.0, rel.y) * exp(-behind / 15.0);
    float kel = exp(-pow((abs(rel.x) - 0.3 * behind - 0.4) / 0.55, 2.0)) * smoothstep(0.0, 3.0, rel.y) * exp(-behind / 26.0);
    float wake = clamp((core + kel * 0.8) * hk, 0.0, 1.0);
    g += vec2(sin(rel.y * 3.2 - t * 11.0), cos(rel.x * 2.7 + t * 6.0)) * wake * 0.12;
    g *= far * 1.6 + 0.15;

    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
    vec3 R = reflect(-V, N);
    R.y = max(R.y, 0.015);
    float fr = pow(1.0 - max(dot(N, V), 0.0), 5.0);
    float F = clamp(0.03 + 0.97 * fr, 0.0, 1.0);
    F = clamp(F * 1.15 + 0.1 * far, 0.0, 1.0);

    vec3 sky = millerSky(R, t);
    vec3 body = vec3(0.025, 0.055, 0.07) * (0.7 + 0.6 * n0);
    body += vec3(0.02, 0.05, 0.05) * (1.0 - far);
    vec3 col = mix(body, sky, F);

    // The giant wave: dark mirror reflection on the water in front of it, foam at its feet.
    float wx = uFront - vW.z * ${(WAVE_YAW).toFixed(3)};
    float dx = vW.x - wx;
    float reflW = exp(-max(dx, 0.0) * (0.07 - uTension * 0.03)) * smoothstep(-6.0, 1.0, dx);
    col = mix(col, vec3(0.025, 0.06, 0.075) + sky * 0.12, reflW * 0.62 * (1.0 - 0.3 * far));
    float lace = fbm(vW.xz * 0.55 + vec2(t * 0.4, -t * 0.7));
    float footFoam = smoothstep(9.0, 0.0, dx) * smoothstep(0.38, 0.72, lace) + smoothstep(0.5, -2.0, dx);
    float wakeFoam = wake * smoothstep(0.30, 0.65, lace + wake * 0.4);
    float foam = clamp(footFoam * 0.9 + wakeFoam, 0.0, 1.0);
    col = mix(col, vec3(0.78, 0.84, 0.86), foam * 0.82);

    // Thruster glow on the water.
    float pool = exp(-dot(rel, rel) / (3.0 + uRanger.y * 1.4)) * uThrust;
    col += vec3(0.2, 0.55, 0.7) * pool * 0.5;

    float ff = 1.0 - exp(-dist * 0.0095);
    col = mix(col, HORIZON_COL, clamp(ff, 0.0, 1.0));
    gl_FragColor = vec4(col * uDim, uOpacity);
  }
`;

export interface OceanHandle {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
}

export function createOcean(octaves: number, segments: number): OceanHandle {
  const mat = new THREE.ShaderMaterial({
    vertexShader: OCEAN_VERT,
    fragmentShader: OCEAN_FRAG,
    defines: { FBM_OCT: octaves },
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uDim: { value: 1 },
      uFront: { value: -10 },
      uRanger: { value: new THREE.Vector3() },
      uThrust: { value: 0 },
      uTension: { value: 0 },
    },
    transparent: true,
    depthWrite: true,
    fog: false,
  });
  const geo = new THREE.PlaneGeometry(420, 420, segments, segments);
  geo.rotateX(-Math.PI * 0.5);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return { mesh, mat };
}

/* ------------------------------------------------------------------ giant wave */
/** Wall cross section in "H units": x toward the player (+), y up. Lip curls over toward the player. */
const PROFILE: ReadonlyArray<readonly [number, number]> = [
  [0.22, 0.0],
  [0.1, 0.03],
  [-0.04, 0.12],
  [-0.2, 0.32],
  [-0.32, 0.54],
  [-0.37, 0.74],
  [-0.33, 0.9],
  [-0.2, 1.0],
  [0.0, 1.0],
  [0.12, 0.93],
  [0.17, 0.82],
  [0.12, 0.74],
];

function sampleProfile(s: number): [number, number] {
  const n = PROFILE.length - 1;
  const f = Math.min(s, 0.99999) * n;
  const i = Math.floor(f);
  const a = PROFILE[i];
  const b = PROFILE[i + 1];
  const c = PROFILE[Math.max(0, i - 1)];
  const d = PROFILE[Math.min(n, i + 2)];
  if (!a || !b || !c || !d) return [0, 0];
  const u = f - i;
  const u2 = u * u;
  const u3 = u2 * u;
  const cr = (p0: number, p1: number, p2: number, p3: number) =>
    0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3);
  return [cr(c[0], a[0], b[0], d[0]), cr(c[1], a[1], b[1], d[1])];
}

function createWaveGeometry(segZ: number, segV: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let iz = 0; iz <= segZ; iz += 1) {
    const u = iz / segZ;
    const z = WAVE_Z_NEAR + (WAVE_Z_FAR - WAVE_Z_NEAR) * u;
    for (let iv = 0; iv <= segV; iv += 1) {
      const v = iv / segV;
      const [px, py] = sampleProfile(v);
      positions.push(px * WAVE_REF_H, py * WAVE_REF_H, z);
      uvs.push(u, v);
    }
  }
  for (let iz = 0; iz < segZ; iz += 1) {
    for (let iv = 0; iv < segV; iv += 1) {
      const a = iz * (segV + 1) + iv;
      const b = a + 1;
      const c = a + (segV + 1);
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

const WAVE_COMMON_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uH;
  ${NOISE_GLSL}
  float waveTaper(float z) {
    return mix(1.0, 0.3, smoothstep(-55.0, -165.0, z)) * (1.0 + 0.13 * sin(z * 0.045 + uTime * 0.3));
  }
`;

const WAVE_VERT = /* glsl */ `
  varying vec3 vW;
  varying vec3 vN;
  varying float vHf;
  varying float vZ;
  ${WAVE_COMMON_VERT}
  void main() {
    vec3 p = position;
    float hs = uH * waveTaper(p.z);
    float hf = clamp(p.y / ${WAVE_REF_H.toFixed(1)}, 0.0, 1.0);
    // Wobbling lip and surging face.
    float n = vnoise(vec2(p.z * 0.12 + uTime * 0.35, hf * 4.0 - uTime * 0.5));
    p.x += (n - 0.5) * 0.07 * ${WAVE_REF_H.toFixed(1)} * hf + sin(p.z * 0.07 - uTime * 0.6) * 0.05 * ${WAVE_REF_H.toFixed(1)} * smoothstep(0.6, 1.0, hf);
    p.xy *= hs;
    vec4 w = modelMatrix * vec4(p, 1.0);
    vW = w.xyz;
    vN = normalize(mat3(modelMatrix) * vec3(normal.x / max(hs, 0.2), normal.y / max(hs, 0.2), normal.z));
    vHf = hf;
    vZ = position.z;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const WAVE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uDim;
  uniform float uTension;
  varying vec3 vW;
  varying vec3 vN;
  varying float vHf;
  varying float vZ;
  ${NOISE_GLSL}
  ${SKY_GLSL}
  void main() {
    vec3 toCam = cameraPosition - vW;
    float dist = length(toCam);
    vec3 V = toCam / dist;
    float t = uTime;
    vec3 N = normalize(vN);
    if (dot(N, V) < 0.0) N = -N;

    // Water streams up the face: noise stretched vertically, scrolling upward.
    vec2 c = vec2(vZ * 0.32, vW.y * 0.07 - t * 0.9);
    float n0 = vnoise(c * 1.6);
    vec2 gr = vec2(vnoise(c * 1.6 + vec2(0.2, 0.0)) - n0, vnoise(c * 1.6 + vec2(0.0, 0.2)) - n0);
    N = normalize(N + vec3(0.0, gr.y * 0.9, gr.x * 0.9) * (0.5 + 0.8 * vHf));

    vec3 R = reflect(-V, N);
    R.y = max(R.y, 0.02);
    float F = clamp(0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 4.0), 0.0, 1.0);
    vec3 sky = millerSky(R, t);

    vec3 deep = vec3(0.012, 0.035, 0.05);
    vec3 mid = vec3(0.05, 0.13, 0.15);
    vec3 col = mix(deep, mid, pow(vHf, 0.8) * (0.7 + 0.5 * n0));
    // Translucent backlit lip.
    float lip = smoothstep(0.7, 0.97, vHf);
    col += vec3(0.12, 0.3, 0.29) * lip * (0.55 + 0.6 * fbm(vec2(vZ * 0.4, t * 0.5 + vHf * 6.0)));
    col = mix(col, sky * 0.9, F * 0.7);

    // Foam: lacy streaks high up, thick at the base and on the lip.
    float lace = fbm(vec2(vZ * 0.28, vW.y * 0.1 - t * 1.4));
    float foamAmt = smoothstep(0.5, 0.8, lace + vHf * 0.2) * (0.12 + 0.55 * smoothstep(0.55, 1.0, vHf) + 0.5 * (1.0 - smoothstep(0.0, 0.22, vHf)));
    foamAmt += smoothstep(0.9, 1.0, vHf) * 0.5 + (1.0 - smoothstep(0.0, 0.07, vHf)) * 0.8;
    col = mix(col, vec3(0.88, 0.93, 0.94), clamp(foamAmt, 0.0, 1.0) * 0.88);
    col = mix(col, HORIZON_COL * 1.05, smoothstep(0.9, 1.0, vHf) * 0.25);

    float ff = 1.0 - exp(-dist * 0.0085);
    col = mix(col, HORIZON_COL, clamp(ff * 0.9, 0.0, 1.0));
    gl_FragColor = vec4(col * uDim, uOpacity);
  }
`;

const MIST_VERT = /* glsl */ `
  uniform float uHeightFrac;
  varying vec2 vUv;
  varying vec3 vW;
  ${WAVE_COMMON_VERT}
  void main() {
    vec3 p = position;
    vUv = vec2(p.z, p.y);
    p.y *= uH * ${WAVE_REF_H.toFixed(1)} * uHeightFrac * waveTaper(p.z);
    vec4 w = modelMatrix * vec4(p, 1.0);
    vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const MIST_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uStrength;
  uniform float uDim;
  varying vec2 vUv;
  varying vec3 vW;
  ${NOISE_GLSL}
  ${SKY_GLSL}
  void main() {
    float t = uTime;
    vec2 c = vec2(vUv.x * 0.05 - t * 0.12, vUv.y * 1.6 + t * 0.12);
    float m = fbm(c * 2.0) * 0.8 + fbm(c * 4.5 + 3.0) * 0.4;
    float prof = (1.0 - smoothstep(0.0, 0.5, vUv.y)) * 0.9 + smoothstep(0.55, 0.95, vUv.y) * 0.45;
    float a = smoothstep(0.35, 0.85, m) * prof * uStrength;
    float dist = length(cameraPosition - vW);
    a *= smoothstep(7.0, 26.0, dist);
    gl_FragColor = vec4(HORIZON_COL * 1.15 * uDim, a);
  }
`;

const SPRAY_VERT = /* glsl */ `
  attribute vec4 aSeed;
  uniform float uPx;
  varying float vA;
  ${WAVE_COMMON_VERT}
  void main() {
    float life = 1.0 + aSeed.w * 1.6;
    float age = fract(uTime / life * 0.9 + aSeed.y) * life;
    float k = age / life;
    float z = ${WAVE_Z_NEAR.toFixed(1)} + (${WAVE_Z_FAR.toFixed(1)} - ${WAVE_Z_NEAR.toFixed(1)}) * aSeed.x * 0.85;
    float hs = uH * waveTaper(z);
    float H = ${WAVE_REF_H.toFixed(1)} * hs;
    // Born on the crest, blown toward the player by the wind, then falling.
    vec3 p = vec3(0.04 * H + (aSeed.z - 0.5) * 0.1 * H, 0.97 * H, z);
    p.x += age * (4.0 + 7.0 * aSeed.z) + sin(age * 3.0 + aSeed.x * 40.0) * 0.5;
    p.y += age * (3.0 + 5.0 * aSeed.w) - age * age * 4.5 + (aSeed.z - 0.5) * 2.0;
    p.z += (aSeed.w - 0.5) * age * 3.0;
    vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float s = (1.6 + aSeed.z * 3.2) * (0.5 + k * 1.6);
    gl_PointSize = clamp(s * uPx / max(-mv.z, 1.0), 1.0, 64.0);
    vA = sin(k * 3.14159) * 0.55 * smoothstep(-130.0, -20.0, mv.z) * smoothstep(0.0, 6.0, -mv.z);
  }
`;

const SPRAY_FRAG = /* glsl */ `
  uniform float uDim;
  varying float vA;
  void main() {
    vec2 d = gl_PointCoord - 0.5;
    float a = smoothstep(0.5, 0.05, length(d)) * vA;
    gl_FragColor = vec4(vec3(0.82, 0.88, 0.9) * uDim, a);
  }
`;

export interface WaveHandle {
  group: THREE.Group;
  mats: THREE.ShaderMaterial[];
  /** set per frame by the scene */
  set(time: number, height: number, opacity: number, dim: number, tension: number, px: number): void;
  setSprayCount(n: number): void;
}

export function createGiantWave(octaves: number, spray: number, segZ: number): WaveHandle {
  const group = new THREE.Group();
  group.rotation.y = WAVE_YAW;
  const shared = {
    uTime: { value: 0 },
    uH: { value: 1 },
    uDim: { value: 1 },
  };

  const wallMat = new THREE.ShaderMaterial({
    vertexShader: WAVE_VERT,
    fragmentShader: WAVE_FRAG,
    defines: { FBM_OCT: octaves },
    uniforms: { ...shared, uOpacity: { value: 1 }, uTension: { value: 0 } },
    side: THREE.DoubleSide,
    transparent: true,
    fog: false,
  });
  const wall = new THREE.Mesh(createWaveGeometry(segZ, 36), wallMat);
  wall.frustumCulled = false;
  group.add(wall);

  const mats: THREE.ShaderMaterial[] = [wallMat];
  const mistSheets: Array<{ x: number; hf: number; str: number }> = [
    { x: 2.5, hf: 1.15, str: 0.32 },
    { x: 8, hf: 0.42, str: 0.4 },
  ];
  for (let i = 0; i < (octaves > 2 ? 2 : 1); i += 1) {
    const cfg = mistSheets[i];
    if (!cfg) continue;
    const g = new THREE.BufferGeometry();
    const zs = [WAVE_Z_NEAR, WAVE_Z_FAR];
    g.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [cfg.x, 0, zs[0] ?? 0, cfg.x, 1, zs[0] ?? 0, cfg.x, 0, zs[1] ?? 0, cfg.x, 1, zs[1] ?? 0],
        3,
      ),
    );
    g.setIndex([0, 2, 1, 1, 2, 3]);
    const m = new THREE.ShaderMaterial({
      vertexShader: MIST_VERT,
      fragmentShader: MIST_FRAG,
      defines: { FBM_OCT: octaves },
      uniforms: { ...shared, uHeightFrac: { value: cfg.hf }, uStrength: { value: cfg.str } },
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    group.add(mesh);
    mats.push(m);
  }

  const seeds = new Float32Array(spray * 4);
  for (let i = 0; i < seeds.length; i += 1) seeds[i] = Math.random();
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(spray * 3), 3));
  sg.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  const sprayMat = new THREE.ShaderMaterial({
    vertexShader: SPRAY_VERT,
    fragmentShader: SPRAY_FRAG,
    defines: { FBM_OCT: 1 },
    uniforms: { ...shared, uPx: { value: 600 } },
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const points = new THREE.Points(sg, sprayMat);
  points.frustumCulled = false;
  points.renderOrder = 4;
  group.add(points);
  mats.push(sprayMat);

  return {
    group,
    mats,
    set(time, height, opacity, dim, tension, px) {
      shared.uTime.value = time;
      shared.uH.value = height / WAVE_REF_H;
      shared.uDim.value = dim;
      wallMat.uniforms['uOpacity']!.value = opacity;
      wallMat.uniforms['uTension']!.value = tension;
      sprayMat.uniforms['uPx']!.value = px;
      group.visible = opacity > 0.03;
    },
    setSprayCount(n) {
      sg.setDrawRange(0, Math.max(0, Math.min(spray, Math.floor(n))));
    },
  };
}
