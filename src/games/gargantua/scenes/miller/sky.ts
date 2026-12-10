import * as THREE from 'three';
import { NOISE_GLSL, SKY_GLSL } from './glsl';

const DOME_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const DOME_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uSpace;
  uniform float uDim;
  varying vec3 vDir;
  ${NOISE_GLSL}
  ${SKY_GLSL}
  void main() {
    vec3 atmo = millerSky(vDir, uTime) * uDim;
    float h = clamp(normalize(vDir).y * 0.5 + 0.5, 0.0, 1.0);
    vec3 space = mix(vec3(0.04, 0.08, 0.15), vec3(0.015, 0.03, 0.07), smoothstep(0.35, 0.85, h));
    gl_FragColor = vec4(mix(atmo, space, uSpace), 1.0);
  }
`;

/** Sky dome (centered on the camera each frame by the scene): moving clouds, faint Gargantua, space blend. */
export function createSkyDome(octaves: number): { mesh: THREE.Mesh; mat: THREE.ShaderMaterial } {
  const mat = new THREE.ShaderMaterial({
    vertexShader: DOME_VERT,
    fragmentShader: DOME_FRAG,
    defines: { FBM_OCT: octaves },
    uniforms: { uTime: { value: 0 }, uSpace: { value: 0 }, uDim: { value: 1 } },
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(150, 32, 20), mat);
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return { mesh, mat };
}

const RAIN_VERT = /* glsl */ `
  attribute vec3 aSeed;
  attribute float aEnd;
  uniform float uTime;
  uniform vec3 uCam;
  uniform float uSpeed;
  varying float vA;
  void main() {
    float fall = mod(aSeed.y * 26.0 - uTime * 24.0, 26.0);
    vec3 p = vec3(
      uCam.x + (aSeed.x - 0.5) * 34.0,
      uCam.y - 10.0 + fall,
      uCam.z - 1.0 - aSeed.z * 44.0);
    p.x += fall * 0.18;
    vec3 dir = normalize(vec3(-0.18, -1.0, 0.0));
    p -= dir * aEnd * (0.7 + uSpeed * 0.8);
    vec4 mv = viewMatrix * vec4(p, 1.0);
    vA = (1.0 - aEnd) * smoothstep(-48.0, -6.0, mv.z) * (0.25 + 0.3 * aSeed.x);
    gl_Position = projectionMatrix * mv;
  }
`;

const RAIN_FRAG = /* glsl */ `
  uniform float uStrength;
  varying float vA;
  void main() {
    gl_FragColor = vec4(0.72, 0.8, 0.86, vA * uStrength);
  }
`;

/** Light rain as vertex-shader driven streaks around the camera. */
export function createRain(count: number): { lines: THREE.LineSegments; mat: THREE.ShaderMaterial } {
  const seed = new Float32Array(count * 2 * 3);
  const end = new Float32Array(count * 2);
  const pos = new Float32Array(count * 2 * 3);
  for (let i = 0; i < count; i += 1) {
    const sx = Math.random();
    const sy = Math.random();
    const sz = Math.random();
    for (let k = 0; k < 2; k += 1) {
      const o = (i * 2 + k) * 3;
      seed[o] = sx;
      seed[o + 1] = sy;
      seed[o + 2] = sz;
      end[i * 2 + k] = k;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  geo.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
  const mat = new THREE.ShaderMaterial({
    vertexShader: RAIN_VERT,
    fragmentShader: RAIN_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uCam: { value: new THREE.Vector3() },
      uSpeed: { value: 0 },
      uStrength: { value: 1 },
    },
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false;
  lines.renderOrder = 5;
  return { lines, mat };
}
