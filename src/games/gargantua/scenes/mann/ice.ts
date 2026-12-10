import * as THREE from 'three';
import { GLSL_NOISE, SUN_DIR, SUN_COLOR, HAZE_COLOR } from './glsl';

/* Ice material: fresnel, fake refraction parallax, subsurface blue, cracks, sparkle. One shader for the
 * falling blocks, the shards and the floating slabs (flat facets from screen derivatives). */

const VERT = /* glsl */ `
  varying vec3 vWorld; varying vec3 vLocal; varying vec3 vObjN;
  #ifdef USE_INSTANCING_COLOR
    varying vec3 vInst;
  #endif
  void main() {
    vec4 lp = vec4(position, 1.0);
    vec3 nrm = normal;
    #ifdef USE_INSTANCING
      lp = instanceMatrix * lp;
      nrm = mat3(instanceMatrix) * nrm;
    #endif
    #ifdef USE_INSTANCING_COLOR
      vInst = instanceColor;
    #endif
    vLocal = position; vObjN = nrm;
    vec4 wp = modelMatrix * lp;
    vWorld = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FRAG = /* glsl */ `
  uniform float uTime; uniform float uSeed; uniform float uCrack; uniform float uHit; uniform float uAlpha;
  uniform float uDetail; uniform float uFrost; uniform vec3 uTint; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uHaze;
  varying vec3 vWorld; varying vec3 vLocal; varying vec3 vObjN;
  #ifdef USE_INSTANCING_COLOR
    varying vec3 vInst;
  #endif
  ${GLSL_NOISE}
  void main() {
    vec3 V = normalize(cameraPosition - vWorld);
    vec3 N = normalize(cross(dFdx(vWorld), dFdy(vWorld))); // flat facets
    if (dot(N, V) < 0.0) N = -N;
    float ndv = clamp(dot(N, V), 0.0, 1.0);
    float fres = pow(1.0 - ndv, 3.0);

    // fake refraction: look through the volume with a bent ray
    vec3 rd = refract(-V, N, 0.76);
    vec3 p = vLocal * mix(1.6, 0.28, uFrost) + rd * 0.55 + uSeed;
    float cloud = fbm3(p * 1.4, 2.0 + uDetail);
    vec2 cr = voronoi3(p * 1.15 + vec3(0.0, uTime * 0.01, 0.0));
    float crackW = 0.035 + uCrack * 0.07;
    float crackLine = 1.0 - smoothstep(0.0, crackW, cr.y);
    float crackDeep = 1.0 - smoothstep(0.0, crackW * 3.5, cr.y);

    // subsurface-ish colour: deep blue core, cyan toward the thin edges
    vec3 deep = vec3(0.02, 0.22, 0.52);
    vec3 shallow = vec3(0.5, 0.88, 1.0);
    vec3 body = mix(deep, shallow, pow(1.0 - ndv, 0.9) * 0.8 + cloud * 0.35);
    body = mix(body, vec3(0.85, 0.96, 1.0), smoothstep(0.62, 0.9, cloud) * 0.55); // white frosted bubbles
    body = mix(body, vec3(0.62, 0.74, 0.86) * (0.6 + 0.5 * cloud), uFrost);
    body *= uTint;

    // reflection of the sky and the low sun
    vec3 R = reflect(-V, N);
    vec3 sky = mix(uHaze, vec3(0.03, 0.07, 0.15), clamp(R.y * 1.6, 0.0, 1.0));
    sky += uSunCol * pow(max(dot(R, uSunDir), 0.0), 14.0) * 0.9;
    vec3 col = body + sky * (0.12 + fres * 0.9);

    // key light on the facets
    col += uSunCol * max(dot(N, uSunDir), 0.0) * 0.28;
    col += vec3(0.1, 0.9, 1.0) * crackDeep * 0.22 + vec3(0.7, 1.0, 1.0) * crackLine * (0.5 + uCrack * 1.2);

    // sparkle
    float h = hash31(floor(vLocal * (3.0 + uFrost * 0.0) + 3.0 + uSeed));
    float tw = pow(max(0.0, sin(uTime * 4.0 + h * 90.0 + dot(V, N) * 12.0)), 12.0);
    col += vec3(1.0) * step(0.985, h) * tw * 1.1;

    // bright cyan rim keeps the target readable against the sky
    col += vec3(0.25, 0.95, 1.0) * fres * 0.7;
    col = mix(col, vec3(1.0, 0.97, 0.9), uHit * 0.6);

    float a = clamp(uAlpha + fres * 0.3 + crackLine * 0.2, 0.0, 1.0);
    #ifdef USE_INSTANCING_COLOR
      col *= 0.6 + 0.7 * vInst;
    #endif
    gl_FragColor = vec4(col, a);
  }
`;

export interface IceOptions {
  seed?: number;
  alpha?: number;
  tint?: THREE.ColorRepresentation;
  detail?: number;
  frost?: number;
  transparent?: boolean;
}

export function createIceMaterial(opts: IceOptions = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uTime: { value: 0 },
      uSeed: { value: opts.seed ?? 0 },
      uCrack: { value: 0 },
      uHit: { value: 0 },
      uAlpha: { value: opts.alpha ?? 0.8 },
      uDetail: { value: opts.detail ?? 1 },
      uFrost: { value: opts.frost ?? 0 },
      uTint: { value: new THREE.Color(opts.tint ?? 0xffffff) },
      uSunDir: { value: SUN_DIR.clone() },
      uSunCol: { value: SUN_COLOR.clone() },
      uHaze: { value: HAZE_COLOR.clone() },
    },
    transparent: opts.transparent ?? true,
    depthWrite: !(opts.transparent ?? true),
    side: THREE.FrontSide,
  });
}

/** Jagged crystal block geometry: low-poly sphere pushed into angular chunks. */
export function createIceChunkGeometry(r: number, seed: number): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(r, 1);
  const p = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i += 1) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const j = 0.78 + 0.42 * Math.abs(Math.sin(seed * 2.1 + x * 3.7 + y * 2.9 + z * 4.3));
    const spike = 1 + 0.18 * Math.sin(seed + x * 9.0) * Math.cos(z * 7.0 + seed);
    p.setXYZ(i, x * j * spike, y * j * 0.88, z * j);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Elongated shard (a stretched octahedron). */
export function createShardGeometry(): THREE.BufferGeometry {
  const g = new THREE.OctahedronGeometry(1, 0);
  g.scale(0.55, 1.35, 0.4);
  return g;
}
