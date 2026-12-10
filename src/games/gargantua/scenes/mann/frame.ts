import * as THREE from 'three';
import { GLSL_NOISE, type Part } from './glsl';

/* Cockpit canopy frame: one full screen quad (no matrices) drawing a dark metal bezel, an inner glow line,
 * corner frost and a vignette. The middle stays transparent, so touch aiming and the HUD are not covered. */

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;
const FRAG = /* glsl */ `
  uniform float uAspect; uniform float uTime; uniform float uAmount; uniform float uHit; uniform vec3 uGlow;
  varying vec2 vUv;
  ${GLSL_NOISE}
  float sdBox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
  void main() {
    vec2 p = vUv; p.x *= uAspect;
    vec2 hb = vec2(uAspect, 1.0);
    // canopy window: chamfered by a rounded box, thicker on the top
    vec2 c = vec2(0.0, -0.015);
    float d = sdBox(p - c, hb - vec2(0.045, 0.06), 0.16);
    float frame = smoothstep(0.0, 0.012, d);          // 1 on the metal
    float bevel = smoothstep(0.045, 0.0, d) * (1.0 - frame);
    float edge = smoothstep(0.016, 0.0, abs(d + 0.012)); // inner glow line
    vec3 metal = vec3(0.045, 0.06, 0.08) + 0.05 * fbm2(p * 6.0, 2.0) + vec3(0.04, 0.07, 0.1) * smoothstep(0.35, 0.0, abs(vUv.y - 0.9));
    float rivet = smoothstep(0.012, 0.006, length(fract(p * 9.0 + 0.5) - 0.5) * 0.11) * step(0.0, d) * step(d, 0.07);
    metal += vec3(0.18, 0.22, 0.27) * rivet;
    vec3 col = metal;
    float alpha = frame * 0.96;
    // inner glow line and bevel highlight
    col += uGlow * edge * 0.9;
    alpha = max(alpha, edge * 0.55);
    alpha = max(alpha, bevel * 0.28);
    col = mix(col, vec3(0.5, 0.75, 0.95), bevel * 0.25);
    // frost creeping from the corners + breath
    float fr = fbm2(p * 5.0 + 3.0, 3.0);
    float cd = length(abs(vUv) - 1.0);
    float frost = smoothstep(0.75, 0.0, cd) * smoothstep(0.35, 0.8, fr + 0.15) * (1.0 - frame);
    col = mix(col, vec3(0.8, 0.92, 1.0), frost * 0.5);
    alpha = max(alpha, frost * 0.4);
    // vignette
    float vg = smoothstep(0.55, 1.45, length(vUv * vec2(0.9, 1.0)));
    col = mix(col, vec3(0.01, 0.03, 0.06), vg * 0.5 * (1.0 - alpha));
    alpha = max(alpha, vg * 0.28);
    // hit flash on the glass
    col = mix(col, vec3(1.0, 0.3, 0.3), uHit * 0.5 * smoothstep(0.1, 0.5, vg + bevel));
    alpha = max(alpha, uHit * 0.25 * vg);
    gl_FragColor = vec4(col, alpha * uAmount);
  }
`;

export interface FramePart extends Part {
  setAspect(a: number): void;
  setAmount(a: number): void;
  setHit(h: number): void;
  setGlow(hex: number): void;
}

export function createFrame(): FramePart {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uAspect: { value: 0.6 },
      uTime: { value: 0 },
      uAmount: { value: 1 },
      uHit: { value: 0 },
      uGlow: { value: new THREE.Color(0x00c8e6) },
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 999;
  return {
    object: mesh,
    update(_dt, time) {
      mat.uniforms['uTime'].value = time;
    },
    setAspect(a) {
      mat.uniforms['uAspect'].value = a;
    },
    setAmount(a) {
      mat.uniforms['uAmount'].value = a;
    },
    setHit(h) {
      mat.uniforms['uHit'].value = h;
    },
    setGlow(hex) {
      (mat.uniforms['uGlow'].value as THREE.Color).setHex(hex);
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
