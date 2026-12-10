/* Shared GLSL snippets and tiny helpers for the Mann scene (own copy, no core changes). */
import * as THREE from 'three';

export const GLSL_NOISE = /* glsl */ `
  float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float hash31(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  vec2 hash22(vec2 p) { return vec2(hash21(p), hash21(p + 17.31)); }
  float vnoise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
               mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float vnoise3(vec3 p) {
    vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    float a = mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x), mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y);
    float b = mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x), mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y);
    return mix(a, b, f.z);
  }
  float fbm2(vec2 p, float oct) {
    float a = 0.5; float s = 0.0;
    for (int i = 0; i < 6; i++) { if (float(i) >= oct) break; s += a * vnoise(p); p = p * 2.03 + 11.7; a *= 0.5; }
    return s;
  }
  float fbm3(vec3 p, float oct) {
    float a = 0.5; float s = 0.0;
    for (int i = 0; i < 4; i++) { if (float(i) >= oct) break; s += a * vnoise3(p); p = p * 2.07 + 5.3; a *= 0.5; }
    return s;
  }
  // x: distance to nearest cell point, y: distance to the nearest cell border (crack lines)
  vec2 voronoi2(vec2 p) {
    vec2 g = floor(p); vec2 f = fract(p);
    float d1 = 8.0; float d2 = 8.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 o = vec2(float(i), float(j));
      vec2 r = o + hash22(g + o) - f;
      float d = dot(r, r);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
    return vec2(sqrt(d1), sqrt(d2) - sqrt(d1));
  }
  vec2 voronoi3(vec3 p) {
    vec3 g = floor(p); vec3 f = fract(p);
    float d1 = 8.0; float d2 = 8.0;
    for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec3 o = vec3(float(i), float(j), float(k));
      vec3 h = vec3(hash31(g + o), hash31(g + o + 7.7), hash31(g + o + 13.1));
      vec3 r = o + h - f;
      float d = dot(r, r);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
    return vec2(sqrt(d1), sqrt(d2) - sqrt(d1));
  }
`;

/** Common scene look: cold night sky with a low pale sun glow on the left horizon. */
export const SUN_DIR = new THREE.Vector3(-0.55, 0.07, -0.83).normalize();
export const HAZE_COLOR = new THREE.Color(0.36, 0.5, 0.64);
export const SUN_COLOR = new THREE.Color(1.0, 0.78, 0.58);

/** Noise octaves for the quality tier. */
export function octavesForTier(tier: 'high' | 'med' | 'low'): number {
  return tier === 'high' ? 5 : tier === 'med' ? 4 : 3;
}

/** Anything the scene owns: an object plus a per-frame update and a dispose. */
export interface Part {
  readonly object: THREE.Object3D;
  update(dt: number, time: number): void;
  dispose(): void;
}

/** Deterministic random generator (stable look between runs). */
export function makeRng(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}
