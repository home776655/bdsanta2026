import * as THREE from 'three';
import { GLSL_NOISE, SUN_DIR, HAZE_COLOR, SUN_COLOR, type Part } from './glsl';

const VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww; // always at the far plane
  }
`;

const FRAG = /* glsl */ `
  uniform float uTime; uniform float uOct; uniform float uFlash;
  uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uHaze;
  varying vec3 vDir;
  ${GLSL_NOISE}

  vec4 cloudLayer(vec3 d, float height, float scale, vec2 drift, float cover, float oct) {
    vec2 uv = d.xz / (d.y + height) * scale;
    // frozen clouds: stretched streaks with hard edges
    vec2 q = uv * vec2(0.9, 1.7) + drift;
    float n = fbm2(q, oct);
    float n2 = fbm2(q + uSunDir.xz * 0.25, oct);
    float dens = smoothstep(cover, cover + 0.16, n + 0.08 * vnoise(uv * 9.0 + drift));
    float lit = clamp((n - n2) * 5.0 + 0.5, 0.0, 1.0);
    vec3 shade = vec3(0.07, 0.12, 0.2);
    vec3 icy = vec3(0.62, 0.8, 0.96);
    vec3 col = mix(shade, icy, lit);
    col += uSunCol * 0.35 * pow(max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(uSunDir.x, 0.0, uSunDir.z))), 0.0), 5.0) * lit;
    col += vec3(0.0, 0.25, 0.35) * (1.0 - lit) * 0.35; // cyan glow under the ice
    float fade = smoothstep(0.02, 0.28, d.y);
    return vec4(col, dens * fade);
  }

  void main() {
    vec3 d = normalize(vDir);
    float y = d.y;
    float sunAmt = max(dot(d, uSunDir), 0.0);
    // gradient: deep navy zenith to a pale cold horizon
    vec3 zenith = vec3(0.012, 0.03, 0.075);
    vec3 mid = vec3(0.05, 0.11, 0.2);
    float yy = clamp(y, 0.0, 1.0);
    vec3 col = mix(uHaze, mid, smoothstep(0.0, 0.22, yy));
    col = mix(col, zenith, smoothstep(0.18, 0.75, yy));
    col += uSunCol * (pow(sunAmt, 9.0) * 0.8 + pow(sunAmt, 90.0) * 1.6);
    col += vec3(0.25, 0.4, 0.6) * pow(sunAmt, 3.0) * 0.12;
    if (y < 0.0) col = mix(uHaze, uHaze * 0.7, smoothstep(0.0, -0.3, y));

    // stars (hidden by clouds and the glow)
    vec3 sd = d * 160.0;
    vec3 cell = floor(sd);
    float h = hash31(cell);
    float star = step(0.985, h) * smoothstep(0.1, 0.4, y);
    float tw = 0.6 + 0.4 * sin(uTime * (1.0 + h * 3.0) + h * 60.0);
    float starShape = smoothstep(0.55, 0.0, length(fract(sd) - 0.5));
    col += vec3(0.8, 0.9, 1.0) * star * tw * starShape * (1.0 - smoothstep(0.0, 0.5, sunAmt));

    float oct = uOct;
    if (y > 0.0) {
      vec4 hi = cloudLayer(d, 0.10, 1.25, vec2(uTime * 0.0035, uTime * 0.0012), 0.5, oct);
      col = mix(col, hi.rgb, hi.a * 0.92);
      vec4 lo = cloudLayer(d, 0.30, 2.1, vec2(uTime * 0.0075 + 7.0, uTime * 0.002), 0.56, max(oct - 1.0, 2.0));
      col = mix(col, lo.rgb * 0.9, lo.a * 0.8);
    }
    // lightning-like sky flash from the sim
    col += vec3(0.35, 0.65, 0.9) * uFlash * (0.25 + 0.75 * smoothstep(0.0, 0.5, y));
    gl_FragColor = vec4(col, 1.0);
  }
`;

export interface SkyPart extends Part {
  setQuality(octaves: number): void;
  setFlash(f: number): void;
  follow(pos: THREE.Vector3): void;
}

export function createSky(): SkyPart {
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
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 20), mat);
  mesh.renderOrder = -100;
  mesh.frustumCulled = false;
  return {
    object: mesh,
    update(_dt, time) {
      mat.uniforms['uTime']!.value = time;
    },
    setQuality(o) {
      mat.uniforms['uOct']!.value = o;
    },
    setFlash(f) {
      mat.uniforms['uFlash']!.value = f;
    },
    follow(pos) {
      mesh.position.copy(pos);
    },
    dispose() {
      mesh.geometry.dispose();
      mat.dispose();
    },
  };
}
