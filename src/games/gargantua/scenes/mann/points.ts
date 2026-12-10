import * as THREE from 'three';
import { makeRng, type Part } from './glsl';

/* GPU snow and falling ice crystals (positions wrap in the vertex shader, zero CPU per frame). */

const VERT = /* glsl */ `
  attribute vec4 aRand;
  uniform float uTime; uniform float uScale; uniform vec3 uBox; uniform vec3 uCenter; uniform vec3 uWind;
  uniform float uSize; uniform float uFall;
  varying float vA; varying float vTw;
  void main() {
    vec3 p = position;
    float t = uTime;
    p.y = mod(p.y - t * uFall * (0.55 + aRand.x), uBox.y);
    p.x = mod(p.x + t * uWind.x * (0.6 + aRand.y) + sin(t * (0.6 + aRand.z) + aRand.w * 40.0) * 0.35 + uBox.x * 0.5, uBox.x) - uBox.x * 0.5;
    p.z = mod(p.z + t * uWind.z * (0.6 + aRand.y) + uBox.z * 0.5, uBox.z) - uBox.z * 0.5;
    p += uCenter;
    vec4 mv = viewMatrix * vec4(p, 1.0);
    float d = max(-mv.z, 0.5);
    gl_PointSize = clamp(uSize * (0.4 + aRand.z) * uScale / d, 1.0, 26.0);
    vA = (1.0 - smoothstep(30.0, 70.0, d)) * smoothstep(0.4, 1.5, d);
    vTw = 0.5 + 0.5 * sin(t * (2.0 + aRand.x * 4.0) + aRand.w * 60.0);
    gl_Position = projectionMatrix * mv;
  }
`;
const FRAG = /* glsl */ `
  uniform vec3 uColor; uniform float uOpacity; uniform float uSparkle;
  varying float vA; varying float vTw;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float r = length(c);
    float soft = smoothstep(0.5, 0.0, r);
    float star = uSparkle * (smoothstep(0.08, 0.0, abs(c.x)) + smoothstep(0.08, 0.0, abs(c.y))) * smoothstep(0.5, 0.1, r);
    float a = (soft * soft + star * vTw) * vA * uOpacity;
    if (a < 0.01) discard;
    gl_FragColor = vec4(uColor * (1.0 + star * 2.0), a);
  }
`;

export interface FallingOptions {
  count: number;
  box: THREE.Vector3;
  center: THREE.Vector3;
  wind: THREE.Vector3;
  fall: number;
  size: number;
  color: number;
  opacity: number;
  sparkle: number;
  additive?: boolean;
  seed?: number;
}

export interface FallingPart extends Part {
  setScale(s: number): void;
  setCenterX(x: number): void;
}

export function createFallingPoints(o: FallingOptions): FallingPart {
  const rng = makeRng(o.seed ?? 4242);
  const pos = new Float32Array(o.count * 3);
  const rnd = new Float32Array(o.count * 4);
  for (let i = 0; i < o.count; i += 1) {
    pos[i * 3] = rng() * o.box.x;
    pos[i * 3 + 1] = rng() * o.box.y;
    pos[i * 3 + 2] = rng() * o.box.z;
    for (let k = 0; k < 4; k += 1) rnd[i * 4 + k] = rng();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aRand', new THREE.BufferAttribute(rnd, 4));
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uTime: { value: 0 },
      uScale: { value: 600 },
      uBox: { value: o.box.clone() },
      uCenter: { value: o.center.clone() },
      uWind: { value: o.wind.clone() },
      uSize: { value: o.size },
      uFall: { value: o.fall },
      uColor: { value: new THREE.Color(o.color) },
      uOpacity: { value: o.opacity },
      uSparkle: { value: o.sparkle },
    },
    transparent: true,
    depthWrite: false,
    blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 5;
  const baseCx = o.center.x;
  return {
    object: pts,
    update(_dt, time) {
      mat.uniforms['uTime'].value = time;
    },
    setScale(s) {
      mat.uniforms['uScale'].value = s;
    },
    setCenterX(x) {
      (mat.uniforms['uCenter'].value as THREE.Vector3).x = baseCx + x;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
