import * as THREE from 'three';

/** Moving sky for the slingshot scene: nebula dome, twinkling star shell and drifting dust. All additive, cheap. */

const NEB_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww;
  }
`;
const NEB_FRAG = /* glsl */ `
  uniform float uTime;
  uniform int uOct;
  varying vec3 vDir;
  float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float noise(vec3 p) {
    vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  void main() {
    vec3 d = normalize(vDir);
    float a = uTime * 0.006;
    d = vec3(cos(a) * d.x - sin(a) * d.z, d.y, sin(a) * d.x + cos(a) * d.z);
    float n = 0.0; float amp = 0.55; vec3 q = d * 2.2;
    for (int i = 0; i < 4; i++) { if (i >= uOct) break; n += amp * noise(q); q = q * 2.1 + 3.7; amp *= 0.5; }
    float band = exp(-pow(d.y * 2.6 + 0.15 * sin(d.x * 3.0), 2.0));
    float cloud = smoothstep(0.38, 0.95, n) * (0.35 + 0.9 * band);
    vec3 warm = vec3(0.34, 0.15, 0.06);
    vec3 cool = vec3(0.05, 0.12, 0.26);
    vec3 col = mix(cool, warm, smoothstep(-0.4, 0.5, d.x + 0.3 * n));
    vec3 base = vec3(0.004, 0.006, 0.014) + vec3(0.01, 0.014, 0.03) * band;
    gl_FragColor = vec4(base + col * cloud * 0.6, 1.0);
  }
`;

const STAR_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute vec3 aCol;
  uniform float uTime;
  uniform float uPx;
  varying vec3 vCol;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float tw = 0.72 + 0.28 * sin(uTime * (0.8 + aPhase) + aPhase * 40.0);
    vCol = aCol * tw;
    gl_PointSize = aSize * uPx * (0.85 + 0.3 * tw);
  }
`;
const STAR_FRAG = /* glsl */ `
  varying vec3 vCol;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    float a = smoothstep(0.5, 0.0, d);
    a = a * a;
    gl_FragColor = vec4(vCol * a, a);
  }
`;

export interface Sky {
  group: THREE.Group;
  update(time: number, dt: number, camPos: THREE.Vector3, pixelRatio: number, driftX: number, driftZ: number): void;
  setTier(tier: 'high' | 'med' | 'low'): void;
  dispose(): void;
}

function rng(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function createSky(): Sky {
  const group = new THREE.Group();

  const nebMat = new THREE.ShaderMaterial({
    vertexShader: NEB_VERT,
    fragmentShader: NEB_FRAG,
    uniforms: { uTime: { value: 0 }, uOct: { value: 4 } },
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(100, 24, 14), nebMat);
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  group.add(dome);

  // star shell
  const N = 900;
  const pos = new Float32Array(N * 3);
  const size = new Float32Array(N);
  const phase = new Float32Array(N);
  const col = new Float32Array(N * 3);
  const r = rng(4242);
  const pal = [new THREE.Color(0xe8f0ff), new THREE.Color(0xbfdcff), new THREE.Color(0xffe2b0), new THREE.Color(0xfff6e6)];
  for (let i = 0; i < N; i += 1) {
    const th = r() * Math.PI * 2;
    const ph = Math.acos(2 * r() - 1);
    const rad = 70 + r() * 20;
    pos[i * 3] = rad * Math.sin(ph) * Math.cos(th);
    pos[i * 3 + 1] = rad * Math.sin(ph) * Math.sin(th);
    pos[i * 3 + 2] = rad * Math.cos(ph);
    const big = r() > 0.93;
    size[i] = big ? 5 + r() * 3 : 2 + r() * 2.2;
    phase[i] = r();
    const c = pal[Math.floor(r() * pal.length)] ?? pal[0]!;
    const b = big ? 1 : 0.5 + r() * 0.5;
    col[i * 3] = c.r * b;
    col[i * 3 + 1] = c.g * b;
    col[i * 3 + 2] = c.b * b;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  starGeo.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
  const starMat = new THREE.ShaderMaterial({
    vertexShader: STAR_VERT,
    fragmentShader: STAR_FRAG,
    uniforms: { uTime: { value: 0 }, uPx: { value: 1 } },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const stars = new THREE.Points(starGeo, starMat);
  stars.frustumCulled = false;
  group.add(stars);

  // dust: near parallax motes that drift and wrap, give a sense of motion
  const D = 70;
  const dpos = new Float32Array(D * 3);
  const dsize = new Float32Array(D);
  const dphase = new Float32Array(D);
  const dcol = new Float32Array(D * 3);
  for (let i = 0; i < D; i += 1) {
    dpos[i * 3] = (r() - 0.5) * 50;
    dpos[i * 3 + 1] = (r() - 0.5) * 16;
    dpos[i * 3 + 2] = (r() - 0.5) * 40;
    dsize[i] = 1.4 + r() * 2.2;
    dphase[i] = r();
    dcol[i * 3] = 0.5;
    dcol[i * 3 + 1] = 0.4;
    dcol[i * 3 + 2] = 0.3;
  }
  const dbase = dpos.slice();
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dpos, 3));
  dustGeo.setAttribute('aSize', new THREE.BufferAttribute(dsize, 1));
  dustGeo.setAttribute('aPhase', new THREE.BufferAttribute(dphase, 1));
  dustGeo.setAttribute('aCol', new THREE.BufferAttribute(dcol, 3));
  const dustMat = starMat.clone();
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  group.add(dust);

  return {
    group,
    update(time, _dt, camPos, pixelRatio, driftX, driftZ) {
      (nebMat.uniforms['uTime'] as { value: number }).value = time;
      for (const m of [starMat, dustMat]) {
        (m.uniforms['uTime'] as { value: number }).value = time;
        (m.uniforms['uPx'] as { value: number }).value = pixelRatio;
      }
      dome.position.copy(camPos);
      stars.position.copy(camPos);
      stars.rotation.y = time * 0.004;
      stars.rotation.x = time * 0.0015;
      // dust drifts and wraps inside a box; the wrap uses the scene clock so it is stateless
      const a = dbase;
      const arr = dustGeo.getAttribute('position') as THREE.BufferAttribute;
      const out = arr.array as Float32Array;
      for (let i = 0; i < D; i += 1) {
        const sp = 0.25 + dphase[i]! * 0.5;
        const wrap = (v: number, w: number): number => ((v % w) + w) % w - w / 2;
        out[i * 3] = wrap(a[i * 3]! - time * sp * 0.6 - driftX, 50);
        out[i * 3 + 1] = a[i * 3 + 1]! + Math.sin(time * 0.3 + dphase[i]! * 9) * 0.4;
        out[i * 3 + 2] = wrap(a[i * 3 + 2]! + time * sp * 0.25 - driftZ, 40);
      }
      arr.needsUpdate = true;
    },
    setTier(tier) {
      (nebMat.uniforms['uOct'] as { value: number }).value = tier === 'high' ? 4 : tier === 'med' ? 3 : 2;
      dust.visible = tier !== 'low';
    },
    dispose() {
      nebMat.dispose();
      dome.geometry.dispose();
      starGeo.dispose();
      starMat.dispose();
      dustGeo.dispose();
      dustMat.dispose();
    },
  };
}
