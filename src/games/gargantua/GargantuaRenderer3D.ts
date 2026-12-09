import * as THREE from 'three';
import { AdaptiveQualityMonitor, type QualityProfile } from '../../utils/adaptiveQuality';
import {
  SLINGSHOT_HORIZON_R,
  SLINGSHOT_UNIT,
  clamp,
  computeSlingshotPreview,
  evalGravityWellY,
  getDockingTargetSpec,
  getMillerTargetSpec,
  getSlingshotLaunchPoint,
  lerp,
  smoothstep,
  type SimState,
} from './gargantuaSim';

const MAX_SHARED_PARTICLES = 140;
const MAX_ICE_SHARDS = 110;
const MAX_PREVIEW_SEGMENTS = 84;
const MAX_TRAIL_POINTS = 180;

interface MillerItemVisual {
  group: THREE.Group;
  kind: 'fuel' | 'debris';
}

interface IceBlockVisual {
  group: THREE.Group;
  coreMat: THREE.MeshPhysicalMaterial;
  edgeMat: THREE.LineBasicMaterial;
  lastHp: number;
}

interface BuoyVisual {
  group: THREE.Group;
  outerRing: THREE.Mesh;
  innerRing: THREE.Mesh;
  coreMesh: THREE.Mesh;
  outerMat: THREE.MeshBasicMaterial;
  innerMat: THREE.MeshBasicMaterial;
  coreMat: THREE.MeshStandardMaterial;
}

interface ParticlePool {
  mesh: THREE.InstancedMesh;
  dummy: THREE.Object3D;
  color: THREE.Color;
}

const BH_VERT = /* glsl */ `
  uniform float uHalf;
  varying vec2 vP;
  void main() {
    vP = position.xy / max(0.0001, uHalf);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/*
 * Screen-space black hole (billboard facing the camera). p is in shadow radii (r = 1 is the shadow edge).
 * Analytic look of a lensed thin disk: direct disk (ellipse by tilt), lensed far side arching over the
 * shadow, photon ring, Doppler beaming (approaching side left: brighter and bluer), gravitational
 * redshift/dimming near the inner edge, turbulent differential rotation, lensed starfield, soft glow.
 * Output is premultiplied: rgb = light, a = how much of the background is hidden.
 */
const BH_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uTilt;
  uniform float uRoll;
  uniform float uRin;
  uniform float uRout;
  uniform float uExt;
  uniform int uOct;
  uniform float uStars;
  varying vec2 vP;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      if (i >= uOct) break;
      v += a * noise(p);
      p = p * 2.03 + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return v;
  }

  // Emission colour (rgb, premultiplied by intensity) of the disk at radius R, azimuth a (0 = right), dop in [-1, 1]
  vec3 diskLight(float R, float a, float dop) {
    float rn = clamp((R - uRin) / max(0.01, uRout - uRin), 0.0, 1.0);
    float temp = pow(uRin / max(R, 0.01), 0.8);
    float omega = 2.4 / pow(max(R, 0.5), 1.5);
    float aa = a + uTime * omega;
    vec2 q = vec2(cos(aa), sin(aa)) * (R * 1.9) + vec2(R * 0.6, 0.0);
    float n = fbm(q);
    float rings = 0.5 + 0.5 * sin(R * 31.0 + n * 7.0 - uTime * 0.8);
    float dens = 0.18 + 1.35 * n * n * (0.45 + 0.55 * rings);
    float edgeIn = smoothstep(uRin, uRin + 0.16, R);
    float edgeOut = 1.0 - smoothstep(uRin + (uRout - uRin) * 0.35, uRout, R);
    // Doppler beaming (intensity ~ D^3) and colour shift
    float beam = pow(clamp(1.0 + 0.55 * dop, 0.3, 1.7), 3.0);
    // gravitational redshift dims the innermost radii a little
    float grav = mix(0.55, 1.0, smoothstep(uRin, uRin + 0.7, R));
    vec3 cold = vec3(1.0, 0.30, 0.06);
    vec3 warm = vec3(1.0, 0.68, 0.26);
    vec3 hot = vec3(1.0, 0.95, 0.84);
    vec3 col = mix(cold, warm, smoothstep(0.1, 0.55, temp));
    col = mix(col, hot, smoothstep(0.5, 1.0, temp));
    col = mix(col, vec3(0.72, 0.86, 1.0), 0.38 * max(dop, 0.0));
    col *= mix(vec3(1.0), vec3(1.0, 0.62, 0.42), 0.55 * max(-dop, 0.0));
    float e = temp * 1.25 * dens * edgeIn * edgeOut * beam * grav;
    return col * e;
  }

  float starLayer(vec2 q, float scale, float thr) {
    vec2 g = q * scale;
    vec2 id = floor(g);
    vec2 f = fract(g) - 0.5;
    float h = hash(id);
    if (h < thr) return 0.0;
    vec2 o = vec2(hash(id + 7.3), hash(id + 1.9)) - 0.5;
    float d = length(f - o * 0.6);
    return smoothstep(0.11, 0.0, d) * (0.45 + 0.55 * hash(id + 3.1));
  }

  void main() {
    float cr = cos(uRoll);
    float sr = sin(uRoll);
    vec2 p = vec2(cr * vP.x + sr * vP.y, -sr * vP.x + cr * vP.y) * uExt;
    float r = length(p);
    if (r > uExt) discard;

    float s = max(0.08, uTilt);
    vec3 light = vec3(0.0);

    // soft glow hugging the hole + wide faint bloom
    float outside = smoothstep(0.96, 1.04, r);
    light += vec3(1.0, 0.62, 0.28) * (0.09 * exp(-(r - 1.0) * 1.3) + 0.018 * exp(-(r - 1.0) * 0.4)) * outside;

    // lensed starfield (point-lens deflection: source = p * (1 - thetaE^2 / r^2))
    if (uStars > 0.5 && r > 0.98) {
      float k = 2.4 / (r * r);
      vec2 ps = p * (1.0 - k);
      float st = starLayer(ps + vec2(3.1, 1.7), 2.6, 0.9) + 0.7 * starLayer(ps * 1.7 + vec2(8.3, 4.1), 3.3, 0.93);
      float fade = 1.0 - smoothstep(uExt * 0.45, uExt * 0.92, r);
      float mag = 1.0 + 2.2 * exp(-(r - 1.0) * 2.2);
      light += vec3(0.85, 0.92, 1.0) * st * fade * mag * 0.9;
    }

    // far side of the disk lensed over (and under) the shadow
    {
      float rl = 1.0 + (r - 1.0) * 2.1;
      if (r > 1.0 && rl >= uRin && rl <= uRout) {
        float up = p.y / r;
        float w = mix(0.3, 1.0, smoothstep(-0.35, 0.85, up)) * mix(1.0, 0.5, s);
        float dop = (-p.x / r) * (1.0 - 0.35 * s);
        float a = atan(p.y, p.x);
        light += diskLight(rl, a, dop) * w * 0.85;
      }
    }

    // direct image of the disk (ellipse): back half behind the shadow, front half in front of it
    float ay = p.y / s;
    float R1 = length(vec2(p.x, ay));
    float aD = atan(ay, p.x);
    bool front = p.y < 0.0;
    vec3 dl = vec3(0.0);
    float dopD = (-p.x / max(R1, 0.001)) * (1.0 - 0.35 * s);
    if (R1 > uRin && R1 < uRout) {
      dl = diskLight(R1, aD, dopD);
    }

    // photon ring: thin and bright at the shadow edge, brighter on the approaching side
    float ringBeam = 0.8 + 0.5 * clamp(-p.x / max(r, 0.001), -1.0, 1.0);
    float ring = exp(-pow((r - 1.035) / 0.03, 2.0)) * 2.2 + exp(-(r - 1.0) * 7.0) * 0.55;
    light += vec3(1.0, 0.93, 0.8) * ring * ringBeam * outside;

    // shadow
    float shadow = 1.0 - smoothstep(0.985, 1.0, r);
    float aOut = shadow;
    vec3 rgb = light;

    if (!front) {
      // back half only where it is not behind the shadow
      rgb += dl * outside;
    } else {
      float aF = clamp(dot(dl, vec3(0.5, 0.4, 0.3)) * 1.4, 0.0, 0.94);
      rgb = rgb * (1.0 - aF) + dl;
      aOut = aOut * (1.0 - aF) + aF;
    }

    // gentle soft clip to keep highlights warm instead of clipping to flat white
    rgb = rgb / (1.0 + 0.35 * rgb);
    gl_FragColor = vec4(rgb, clamp(aOut, 0.0, 1.0));
  }
`;

class BlackHoleBillboard {
  public readonly mesh: THREE.Mesh;
  private readonly mat: THREE.ShaderMaterial;

  constructor(unit: number, rin: number, rout: number, ext: number, roll: number) {
    this.mat = new THREE.ShaderMaterial({
      vertexShader: BH_VERT,
      fragmentShader: BH_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uTilt: { value: 0.3 },
        uRoll: { value: roll },
        uRin: { value: rin },
        uRout: { value: rout },
        uExt: { value: ext },
        uHalf: { value: ext * unit },
        uOct: { value: 4 },
        uStars: { value: 1 },
      },
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const size = ext * unit;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(size * 2, size * 2), this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  /** Face the camera (copy its orientation so camera roll applies) and update the animated uniforms. */
  public update(camera: THREE.Camera, time: number, tilt: number, tier: QualityProfile['tier']): void {
    this.mesh.quaternion.copy(camera.quaternion);
    const u = this.mat.uniforms;
    (u['uTime'] as { value: number }).value = time;
    (u['uTilt'] as { value: number }).value = tilt;
    (u['uOct'] as { value: number }).value = tier === 'high' ? 4 : tier === 'med' ? 3 : 2;
    (u['uStars'] as { value: number }).value = tier === 'low' ? 0 : 1;
  }
}

const OCEAN_VERT = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vCrest;

  void main() {
    vec3 p = position;
    float t = uTime * 3.2;

    float w1 = sin(p.x * 0.28 + p.z * 0.22 + t * 1.35) * 0.36;
    float w2 = cos(p.x * 0.45 - p.z * 0.36 + t * 1.8) * 0.22;
    float w3 = sin(p.z * 0.62 + t * 2.6 + p.x * 0.15) * 0.14;
    float h = w1 + w2 + w3;
    p.y += h;

    float dHx = 0.28 * 0.36 * cos(p.x * 0.28 + p.z * 0.22 + t * 1.35) -
                0.45 * 0.22 * sin(p.x * 0.45 - p.z * 0.36 + t * 1.8) +
                0.15 * 0.14 * cos(p.z * 0.62 + t * 2.6 + p.x * 0.15);
    float dHz = 0.22 * 0.36 * cos(p.x * 0.28 + p.z * 0.22 + t * 1.35) +
                0.36 * 0.22 * sin(p.x * 0.45 - p.z * 0.36 + t * 1.8) +
                0.62 * 0.14 * cos(p.z * 0.62 + t * 2.6 + p.x * 0.15);

    vec3 n = normalize(vec3(-dHx, 1.0, -dHz));
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vWorldPos = wp.xyz;
    vNormal = normalize(mat3(modelMatrix) * n);
    vCrest = clamp((h + 0.55) * 0.85, 0.0, 1.0);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const OCEAN_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uSkyHorizon;
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vCrest;

  void main() {
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 N = normalize(vNormal);
    vec3 L = normalize(vec3(-0.35, 0.55, -0.75));

    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.6);
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 64.0) * 0.95;

    vec3 deepWater = vec3(0.025, 0.09, 0.17);
    vec3 midWater = vec3(0.06, 0.24, 0.37);
    vec3 foamCol = vec3(0.78, 0.93, 0.98);

    vec3 waterCol = mix(deepWater, midWater, vCrest * 0.72);
    waterCol = mix(waterCol, uSkyHorizon, clamp(fresnel * 0.68, 0.0, 0.72));

    // Silver-blue moving foam ribbons along wave flow
    float flow = sin(vWorldPos.x * 0.7 + vWorldPos.z * 1.1 + uTime * 9.0);
    float foamMask = smoothstep(0.68, 0.96, vCrest) * (0.55 + 0.45 * flow);
    waterCol = mix(waterCol, foamCol, clamp(foamMask * 0.62, 0.0, 0.78));
    waterCol += vec3(0.75, 0.9, 1.0) * spec;

    float distFade = 1.0 - smoothstep(28.0, 68.0, length(vWorldPos.xz));
    gl_FragColor = vec4(waterCol, uOpacity * clamp(distFade + 0.2, 0.0, 1.0));
  }
`;

const TIDAL_WAVE_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uWaveScale;
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vWorldPos;

  void main() {
    vUv = uv;
    vec3 p = position;
    float curl = sin(uv.x * 10.0 + uTime * 3.4) * 0.32 * uv.y;
    float ripple = cos(uv.y * 14.0 - uTime * 4.8 + uv.x * 5.0) * 0.16;
    p.y *= uWaveScale;
    p.z += curl + ripple * (0.4 + uv.y * 0.6);

    vec4 wp = modelMatrix * vec4(p, 1.0);
    vWorldPos = wp.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const TIDAL_WAVE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vWorldPos;

  void main() {
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 N = normalize(vNormalW);
    float fresnel = pow(1.0 - abs(dot(N, V)), 2.4);

    vec3 abyss = vec3(0.02, 0.08, 0.15);
    vec3 body = vec3(0.05, 0.25, 0.39);
    vec3 backlitCrest = vec3(0.22, 0.64, 0.78);
    vec3 foam = vec3(0.92, 0.97, 1.0);

    vec3 col = mix(abyss, body, smoothstep(0.0, 0.65, vUv.y));
    col = mix(col, backlitCrest, smoothstep(0.62, 0.95, vUv.y));

    // Upward water flow striations along the wave wall
    float streakA = sin(vUv.x * 38.0 + sin(vUv.y * 10.0 - uTime * 2.5) * 1.4);
    float streakB = cos(vUv.x * 74.0 - uTime * 1.2 + vUv.y * 16.0);
    float striation = smoothstep(0.35, 0.95, streakA * 0.55 + streakB * 0.45);
    col += vec3(0.45, 0.78, 0.92) * striation * (0.14 + 0.25 * vUv.y);

    // Churning foaming lip at top crest
    float lipFoam = smoothstep(0.84, 0.99, vUv.y) * (0.62 + 0.38 * sin(vUv.x * 26.0 + uTime * 6.5));
    col = mix(col, foam, clamp(lipFoam + fresnel * 0.28, 0.0, 0.96));

    gl_FragColor = vec4(col, uOpacity);
  }
`;

const SHIELD_VERT = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vWorldPos;
  varying vec3 vLocal;
  void main() {
    vLocal = position;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SHIELD_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uHitFlash;
  uniform vec3 uColor;
  varying vec3 vNormalW;
  varying vec3 vWorldPos;
  varying vec3 vLocal;

  void main() {
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 N = normalize(vNormalW);
    float rim = pow(1.0 - abs(dot(N, V)), 2.2);

    float lat = sin(vLocal.y * 14.0 - uTime * 4.2);
    float lon = sin(atan(vLocal.z, vLocal.x) * 12.0 + uTime * 1.6);
    float grid = smoothstep(0.68, 0.98, abs(lat * lon));

    float pulse = 0.78 + 0.22 * sin(uTime * 3.8 + vLocal.y * 4.0);
    float alpha = clamp(rim * 0.62 + grid * 0.16 + uHitFlash * 0.42, 0.03, 0.85) * pulse;
    vec3 col = mix(uColor, vec3(1.0, 0.95, 0.95), uHitFlash * 0.65);
    gl_FragColor = vec4(col, alpha);
  }
`;

const SKY_DOME_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_DOME_FRAG = /* glsl */ `
  uniform float uAltitude;
  varying vec3 vDir;

  void main() {
    float h = clamp(vDir.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 millerZenith = vec3(0.08, 0.14, 0.24);
    vec3 millerHorizon = vec3(0.42, 0.46, 0.49);
    vec3 atmoSky = mix(millerHorizon, millerZenith, smoothstep(0.38, 0.85, h));

    vec3 spaceZenith = vec3(0.015, 0.03, 0.07);
    vec3 spaceHorizon = vec3(0.04, 0.08, 0.15);
    vec3 spaceSky = mix(spaceHorizon, spaceZenith, smoothstep(0.35, 0.85, h));

    float blend = smoothstep(0.22, 0.88, uAltitude);
    vec3 finalCol = mix(atmoSky, spaceSky, blend);
    gl_FragColor = vec4(finalCol, 1.0);
  }
`;

function createSnowPoints(count: number): THREE.Points {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  let seed = 77177;
  const rand = (): number => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < count; i += 1) {
    positions[i * 3] = (rand() - 0.5) * 32;
    positions[i * 3 + 1] = rand() * 15;
    positions[i * 3 + 2] = -20 + rand() * 24;
    const b = 0.65 + rand() * 0.35;
    colors[i * 3] = b * 0.85;
    colors[i * 3 + 1] = b * 0.95;
    colors[i * 3 + 2] = b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.PointsMaterial({
    size: 0.16,
    vertexColors: true,
    transparent: true,
    opacity: 0.72,
    sizeAttenuation: true,
    depthWrite: false,
  });
  return new THREE.Points(geo, mat);
}

function createStarfield(count: number, radiusMin: number, radiusMax: number): THREE.Points {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const palette = [
    new THREE.Color(0xe2e8f0),
    new THREE.Color(0xbae6fd),
    new THREE.Color(0xf6e29c),
    new THREE.Color(0xcbd5e1),
  ];

  let seed = 13379;
  const rand = (): number => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < count; i += 1) {
    const u = rand();
    const v = rand();
    const theta = u * Math.PI * 2;
    const phi = Math.acos(2 * v - 1);
    const r = radiusMin + rand() * (radiusMax - radiusMin);

    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
    positions[i * 3 + 2] = r * Math.cos(phi);

    const col = palette[Math.floor(rand() * palette.length)] ?? palette[0];
    if (col) {
      const bright = 0.55 + rand() * 0.45;
      colors[i * 3] = col.r * bright;
      colors[i * 3 + 1] = col.g * bright;
      colors[i * 3 + 2] = col.b * bright;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.PointsMaterial({
    size: 0.42,
    vertexColors: true,
    transparent: true,
    opacity: 0.9,
    sizeAttenuation: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  return new THREE.Points(geo, mat);
}

function createRangerWedgeMesh(withLandingGear: boolean): {
  root: THREE.Group;
  leftFlame: THREE.Mesh;
  rightFlame: THREE.Mesh;
  stageOneGroup: THREE.Group;
} {
  const root = new THREE.Group();

  const hullShape = new THREE.Shape();
  hullShape.moveTo(0, 1.75);
  hullShape.lineTo(1.22, -0.55);
  hullShape.lineTo(0.95, -1.35);
  hullShape.lineTo(-0.95, -1.35);
  hullShape.lineTo(-1.22, -0.55);
  hullShape.closePath();

  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 0.38,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.09,
    bevelSegments: 2,
  });
  hullGeo.rotateX(Math.PI * 0.5);
  hullGeo.translate(0, 0.22, 0);

  const ceramicMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.36,
    metalness: 0.35,
  });
  const hullMesh = new THREE.Mesh(hullGeo, ceramicMat);
  root.add(hullMesh);

  // Dark heat-shield underbelly
  const bellyGeo = new THREE.BoxGeometry(1.72, 0.16, 2.65);
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.72,
    metalness: 0.45,
  });
  const belly = new THREE.Mesh(bellyGeo, carbonMat);
  belly.position.set(0, -0.14, 0.1);
  root.add(belly);

  // Dorsal spine ridge + gold thermal trim
  const spineGeo = new THREE.BoxGeometry(0.62, 0.26, 2.05);
  const titaniumMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.32,
    metalness: 0.65,
  });
  const spine = new THREE.Mesh(spineGeo, titaniumMat);
  spine.position.set(0, 0.28, 0.25);
  root.add(spine);

  const goldTrimGeo = new THREE.BoxGeometry(1.85, 0.07, 0.22);
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xd4af37,
    roughness: 0.24,
    metalness: 0.88,
  });
  const trim = new THREE.Mesh(goldTrimGeo, goldMat);
  trim.position.set(0, 0.19, 0.35);
  root.add(trim);

  // Tinted armored cockpit glass canopy
  const canopyGeo = new THREE.BoxGeometry(0.68, 0.22, 0.82);
  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: 0x082f49,
    emissive: 0x00e6ff,
    emissiveIntensity: 0.32,
    roughness: 0.12,
    metalness: 0.2,
    clearcoat: 1.0,
  });
  const canopy = new THREE.Mesh(canopyGeo, canopyMat);
  canopy.position.set(0, 0.36, -0.52);
  canopy.rotation.x = 0.28;
  root.add(canopy);

  // Twin rear engine thruster bells + plasma cones
  const bellGeo = new THREE.CylinderGeometry(0.18, 0.24, 0.36, 12);
  bellGeo.rotateX(Math.PI * 0.5);
  const flameGeo = new THREE.ConeGeometry(0.22, 1.45, 12);
  flameGeo.rotateX(Math.PI * 0.5);
  flameGeo.translate(0, 0, 0.72);

  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const leftBell = new THREE.Mesh(bellGeo, carbonMat);
  leftBell.position.set(-0.46, 0.04, 1.42);
  root.add(leftBell);

  const rightBell = new THREE.Mesh(bellGeo, carbonMat);
  rightBell.position.set(0.46, 0.04, 1.42);
  root.add(rightBell);

  const leftFlame = new THREE.Mesh(flameGeo, flameMat);
  leftFlame.position.set(-0.46, 0.04, 1.54);
  root.add(leftFlame);

  const rightFlame = new THREE.Mesh(flameGeo, flameMat);
  rightFlame.position.set(0.46, 0.04, 1.54);
  root.add(rightFlame);

  // Detachable Stage-1 booster pod underneath (for M2)
  const stageOneGroup = new THREE.Group();
  const tankGeo = new THREE.CylinderGeometry(0.26, 0.3, 1.75, 12);
  tankGeo.rotateX(Math.PI * 0.5);
  const tankMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.42,
    metalness: 0.65,
  });
  const tank = new THREE.Mesh(tankGeo, tankMat);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.28, 12), goldMat);
  band.rotation.x = Math.PI * 0.5;
  stageOneGroup.add(tank, band);
  stageOneGroup.position.set(0, -0.34, 0.35);
  root.add(stageOneGroup);

  if (withLandingGear) {
    stageOneGroup.visible = false;
    const strutGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.68, 8);
    const skidGeo = new THREE.BoxGeometry(0.24, 0.08, 0.65);
    const legOffsets: ReadonlyArray<[number, number]> = [
      [-0.78, -0.65],
      [0.78, -0.65],
      [-0.82, 0.82],
      [0.82, 0.82],
    ];
    for (const [lx, lz] of legOffsets) {
      const strut = new THREE.Mesh(strutGeo, titaniumMat);
      strut.position.set(lx * 0.92, -0.38, lz);
      strut.rotation.z = lx < 0 ? 0.22 : -0.22;
      root.add(strut);

      const skid = new THREE.Mesh(skidGeo, carbonMat);
      skid.position.set(lx, -0.66, lz);
      root.add(skid);
    }
  }

  return { root, leftFlame, rightFlame, stageOneGroup };
}

function createEnduranceStation(): {
  root: THREE.Group;
  clampMeshes: THREE.Mesh[];
  clampMat: THREE.MeshStandardMaterial;
} {
  const root = new THREE.Group();

  const whiteHullMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.34,
    metalness: 0.45,
  });
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.5,
    metalness: 0.68,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xd4af37,
    roughness: 0.26,
    metalness: 0.85,
  });
  const windowMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.75,
    roughness: 0.2,
  });

  // Main connecting outer ring torus
  const outerRing = new THREE.Mesh(new THREE.TorusGeometry(5.6, 0.18, 12, 48), darkTrimMat);
  root.add(outerRing);

  const innerRing = new THREE.Mesh(new THREE.TorusGeometry(4.45, 0.1, 8, 40), goldMat);
  root.add(innerRing);

  // 12 radial Endurance modules
  const modGeo = new THREE.BoxGeometry(1.48, 0.96, 1.25);
  const winGeo = new THREE.BoxGeometry(0.9, 0.24, 0.08);
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * Math.PI * 2;
    const modGroup = new THREE.Group();
    modGroup.position.set(Math.cos(a) * 5.6, Math.sin(a) * 5.6, 0);
    modGroup.rotation.z = a + Math.PI * 0.5;

    const mod = new THREE.Mesh(modGeo, whiteHullMat);
    const win = new THREE.Mesh(winGeo, windowMat);
    win.position.set(0, 0, 0.64);
    modGroup.add(mod, win);

    if (i % 3 === 0) {
      const collar = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.22, 1.32), goldMat);
      modGroup.add(collar);
    }

    root.add(modGroup);
  }

  // 4 structural radial spokes linking ring to docking hub
  const spokeGeo = new THREE.BoxGeometry(0.32, 4.1, 0.36);
  for (let s = 0; s < 4; s += 1) {
    const a = (s * Math.PI) / 2;
    const spoke = new THREE.Mesh(spokeGeo, darkTrimMat);
    spoke.position.set(Math.cos(a) * 2.55, Math.sin(a) * 2.55, 0);
    spoke.rotation.z = a + Math.PI * 0.5;
    root.add(spoke);
  }

  // Central illuminated docking hub
  const hubCyl = new THREE.Mesh(new THREE.CylinderGeometry(1.32, 1.48, 1.3, 24), whiteHullMat);
  hubCyl.rotation.x = Math.PI * 0.5;
  root.add(hubCyl);

  const hubCore = new THREE.Mesh(
    new THREE.TorusGeometry(0.86, 0.1, 10, 28),
    new THREE.MeshStandardMaterial({
      color: 0x00e6ff,
      emissive: 0x00e6ff,
      emissiveIntensity: 0.9,
    }),
  );
  hubCore.position.z = 0.66;
  root.add(hubCore);

  const clampMat = new THREE.MeshStandardMaterial({
    color: 0x00e6ff,
    emissive: 0x00e6ff,
    emissiveIntensity: 0.75,
    roughness: 0.25,
    metalness: 0.6,
  });
  const clampMeshes: THREE.Mesh[] = [];
  const clampGeo = new THREE.BoxGeometry(0.18, 0.36, 0.28);
  for (let c = 0; c < 4; c += 1) {
    const a = (c * Math.PI) / 2 + Math.PI * 0.25;
    const clampMesh = new THREE.Mesh(clampGeo, clampMat);
    clampMesh.position.set(Math.cos(a) * 0.98, Math.sin(a) * 0.98, 0.7);
    clampMesh.rotation.z = a;
    root.add(clampMesh);
    clampMeshes.push(clampMesh);
  }

  return { root, clampMeshes, clampMat };
}

function createDockingCockpit(): {
  group: THREE.Group;
  rpmBar: THREE.Mesh;
  lockBar: THREE.Mesh;
  reticleIndicator: THREE.Mesh;
  rcsLeftGlow: THREE.Mesh;
  rcsRightGlow: THREE.Mesh;
} {
  const group = new THREE.Group();

  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.45,
    metalness: 0.78,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.38,
    metalness: 0.7,
  });
  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: 0xd4af37,
    roughness: 0.3,
    metalness: 0.85,
  });

  // Left & Right angled canopy struts (as in Elite/Interstellar cockpit reference)
  const strutGeo = new THREE.BoxGeometry(0.15, 2.8, 0.2);
  const leftStrut = new THREE.Mesh(strutGeo, frameMat);
  leftStrut.position.set(-1.1, 0.08, -1.74);
  leftStrut.rotation.z = -0.52;
  leftStrut.rotation.y = 0.2;
  group.add(leftStrut);

  const rightStrut = new THREE.Mesh(strutGeo, frameMat);
  rightStrut.position.set(1.1, 0.08, -1.74);
  rightStrut.rotation.z = 0.52;
  rightStrut.rotation.y = -0.2;
  group.add(rightStrut);

  // Upper cockpit brow
  const brow = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.24, 0.28), frameMat);
  brow.position.set(0, 0.88, -1.72);
  group.add(brow);

  // Lower sloped dashboard console
  const dash = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.48, 0.6), trimMat);
  dash.position.set(0, -0.78, -1.68);
  dash.rotation.x = -0.45;
  group.add(dash);

  const dashRim = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.035, 0.06), goldTrimMat);
  dashRim.position.set(0, -0.56, -1.52);
  group.add(dashRim);

  // Holographic console RPM & Lock bars
  const rpmBar = new THREE.Mesh(
    new THREE.BoxGeometry(0.68, 0.055, 0.04),
    new THREE.MeshBasicMaterial({ color: 0xf59e0b }),
  );
  rpmBar.position.set(-0.5, -0.61, -1.48);
  group.add(rpmBar);

  const lockBar = new THREE.Mesh(
    new THREE.BoxGeometry(0.68, 0.055, 0.04),
    new THREE.MeshBasicMaterial({ color: 0x00e6ff }),
  );
  lockBar.position.set(0.5, -0.61, -1.48);
  group.add(lockBar);

  // Static center cockpit reticle crosshair
  const centerRing = new THREE.Mesh(
    new THREE.RingGeometry(0.035, 0.048, 20),
    new THREE.MeshBasicMaterial({
      color: 0xd4af37,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
    }),
  );
  centerRing.position.set(0, 0, -1.64);
  group.add(centerRing);

  // Dynamic holographic alignment ring
  const reticleIndicator = new THREE.Mesh(
    new THREE.RingGeometry(0.085, 0.11, 24),
    new THREE.MeshBasicMaterial({
      color: 0x00e6ff,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    }),
  );
  reticleIndicator.position.set(0, 0, -1.65);
  group.add(reticleIndicator);

  // Left & right RCS thruster corner vents
  const rcsGeo = new THREE.ConeGeometry(0.11, 0.55, 10);
  const rcsMatL = new THREE.MeshBasicMaterial({
    color: 0x00e6ff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const rcsMatR = rcsMatL.clone();

  const rcsLeftGlow = new THREE.Mesh(rcsGeo, rcsMatL);
  rcsLeftGlow.position.set(-1.35, -0.25, -1.8);
  rcsLeftGlow.rotation.z = -Math.PI * 0.4;
  group.add(rcsLeftGlow);

  const rcsRightGlow = new THREE.Mesh(rcsGeo, rcsMatR);
  rcsRightGlow.position.set(1.35, -0.25, -1.8);
  rcsRightGlow.rotation.z = Math.PI * 0.4;
  group.add(rcsRightGlow);

  return { group, rpmBar, lockBar, reticleIndicator, rcsLeftGlow, rcsRightGlow };
}

function createDeepSpaceProbe(): {
  root: THREE.Group;
  plume: THREE.Mesh;
} {
  const root = new THREE.Group();

  const busMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.32,
    metalness: 0.72,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xd4af37,
    roughness: 0.24,
    metalness: 0.88,
  });
  const dishMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.35,
    metalness: 0.4,
    side: THREE.DoubleSide,
  });

  // Central octagonal probe body oriented along +X
  const bus = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.65, 8), busMat);
  bus.rotation.z = Math.PI * 0.5;
  root.add(bus);

  const foil = new THREE.Mesh(new THREE.CylinderGeometry(0.255, 0.255, 0.22, 8), goldMat);
  foil.rotation.z = Math.PI * 0.5;
  root.add(foil);

  // Twin gold solar panel wings along +/- Z
  const wingGeo = new THREE.BoxGeometry(0.45, 0.04, 0.75);
  const wingL = new THREE.Mesh(wingGeo, goldMat);
  wingL.position.set(0, 0, -0.62);
  const wingR = new THREE.Mesh(wingGeo, goldMat);
  wingR.position.set(0, 0, 0.62);
  root.add(wingL, wingR);

  // Forward parabolic dish
  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 10, 0, Math.PI * 2, 0, 1.05), dishMat);
  dish.rotation.z = -Math.PI * 0.5;
  dish.position.set(0.36, 0, 0);
  root.add(dish);

  const feedHorn = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.025, 0.28, 6),
    new THREE.MeshBasicMaterial({ color: 0x00e6ff }),
  );
  feedHorn.rotation.z = Math.PI * 0.5;
  feedHorn.position.set(0.48, 0, 0);
  root.add(feedHorn);

  // Rear cyan ion drive plume
  const plumeGeo = new THREE.ConeGeometry(0.18, 1.15, 10);
  plumeGeo.rotateZ(-Math.PI * 0.5);
  plumeGeo.translate(-0.58, 0, 0);
  const plume = new THREE.Mesh(
    plumeGeo,
    new THREE.MeshBasicMaterial({
      color: 0x00e6ff,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  plume.position.set(-0.34, 0, 0);
  root.add(plume);

  return { root, plume };
}

function createTidalWaveGeometry(): THREE.BufferGeometry {
  const segX = 64;
  const segY = 34;
  const width = 46;
  const height = 14;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= segY; iy += 1) {
    const v = iy / segY;
    // Concave curling barrel cross section: sweeps forward & curls over at top
    const barrelZ = Math.pow(v, 1.65) * 4.2 - Math.sin(v * Math.PI) * 2.2;
    const y = Math.pow(v, 0.88) * height;

    for (let ix = 0; ix <= segX; ix += 1) {
      const u = ix / segX;
      const x = (u - 0.5) * width;
      // Gentle parabolic arch along horizontal span
      const archY = (1 - Math.pow((u - 0.5) * 1.8, 2)) * 1.4 * v;
      positions.push(x, y + archY, barrelZ);
      uvs.push(u, v);
    }
  }

  for (let iy = 0; iy < segY; iy += 1) {
    for (let ix = 0; ix < segX; ix += 1) {
      const a = iy * (segX + 1) + ix;
      const b = a + 1;
      const c = a + (segX + 1);
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createParticlePool(maxCount: number): ParticlePool {
  const geo = new THREE.IcosahedronGeometry(1, 0);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, maxCount);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  return {
    mesh,
    dummy: new THREE.Object3D(),
    color: new THREE.Color(),
  };
}

function syncParticlePool(
  pool: ParticlePool,
  particles: SimState['particles'],
  particleScale: number,
): void {
  const maxRender = Math.min(
    MAX_SHARED_PARTICLES,
    Math.floor(particles.length * clamp(particleScale, 0.3, 1.0)),
  );
  let active = 0;
  const step = particles.length > maxRender && maxRender > 0 ? particles.length / maxRender : 1;

  for (let i = 0; i < particles.length && active < MAX_SHARED_PARTICLES; i += step) {
    const p = particles[Math.floor(i)];
    if (!p) continue;
    const t = clamp(p.life / p.maxLife, 0, 1);
    const s = p.size * t;
    pool.dummy.position.set(p.x, p.y, p.z);
    pool.dummy.scale.set(s, s, s);
    pool.dummy.updateMatrix();
    pool.mesh.setMatrixAt(active, pool.dummy.matrix);
    pool.color.setHex(p.color).multiplyScalar(0.5 + 0.5 * t);
    pool.mesh.setColorAt(active, pool.color);
    active += 1;
  }

  pool.mesh.count = active;
  pool.mesh.instanceMatrix.needsUpdate = true;
  if (pool.mesh.instanceColor) {
    pool.mesh.instanceColor.needsUpdate = true;
  }
}

export class GargantuaRenderer3D {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly qualityMonitor: AdaptiveQualityMonitor;
  private readonly envRt: THREE.WebGLRenderTarget;
  private disposed = false;

  private width = 360;
  private height = 320;
  private lastDprCap = 0;

  // M1: Docking Scene
  private readonly sceneDocking = new THREE.Scene();
  private readonly camDocking = new THREE.PerspectiveCamera(56, 1, 0.1, 220);
  private readonly dockEndurance: ReturnType<typeof createEnduranceStation>;
  private readonly dockCockpit: ReturnType<typeof createDockingCockpit>;
  private readonly dockTargetReticle: THREE.Mesh;
  private readonly dockReticleMat: THREE.MeshBasicMaterial;
  private readonly dockCorridorRings: THREE.Mesh[] = [];
  private readonly dockBh: BlackHoleBillboard;
  private readonly dockStars: THREE.Points;
  private readonly dockParticles: ParticlePool;

  // M2: Miller Scene
  private readonly sceneMiller = new THREE.Scene();
  private readonly camMiller = new THREE.PerspectiveCamera(54, 1, 0.1, 240);
  private readonly millerSkyMat: THREE.ShaderMaterial;
  private readonly millerOceanMesh: THREE.Mesh;
  private readonly millerOceanMat: THREE.ShaderMaterial;
  private readonly millerWaveMesh: THREE.Mesh;
  private readonly millerWaveMat: THREE.ShaderMaterial;
  private readonly millerRanger: ReturnType<typeof createRangerWedgeMesh>;
  private readonly millerPointLight: THREE.PointLight;
  private readonly millerStageDropMesh: THREE.Mesh;
  private readonly millerStars: THREE.Points;
  private readonly millerEndurance: ReturnType<typeof createEnduranceStation>;
  private readonly millerItemsGroup = new THREE.Group();
  private readonly millerItemMap = new Map<number, MillerItemVisual>();
  private readonly millerParticles: ParticlePool;

  // M3: Mann Scene
  private readonly sceneMann = new THREE.Scene();
  private readonly camMann = new THREE.PerspectiveCamera(54, 1, 0.1, 180);
  private readonly mannRanger: ReturnType<typeof createRangerWedgeMesh>;
  private readonly mannTurretYawGroup = new THREE.Group();
  private readonly mannTurretPitchGroup = new THREE.Group();
  private readonly mannBarrelLeftMat: THREE.MeshStandardMaterial;
  private readonly mannBarrelRightMat: THREE.MeshStandardMaterial;
  private readonly mannMuzzleLight: THREE.PointLight;
  private readonly mannAimRayMesh: THREE.Mesh;
  private readonly mannAimRayMat: THREE.MeshBasicMaterial;
  private readonly mannShieldMat: THREE.ShaderMaterial;
  private readonly mannShelfMat: THREE.MeshStandardMaterial;
  private readonly mannSnowPoints: THREE.Points;
  private readonly mannBlocksGroup = new THREE.Group();
  private readonly mannBlockMap = new Map<number, IceBlockVisual>();
  private readonly mannBoltsGroup = new THREE.Group();
  private readonly mannBoltPool: THREE.Mesh[] = [];
  private readonly mannShardInstanced: THREE.InstancedMesh;
  private readonly mannShardDummy = new THREE.Object3D();
  private readonly mannShardColor = new THREE.Color();
  private readonly mannParticles: ParticlePool;

  // M4: Slingshot Scene
  private readonly sceneSlingshot = new THREE.Scene();
  private readonly camSlingshot = new THREE.PerspectiveCamera(50, 1, 0.1, 260);
  private readonly slingBh: BlackHoleBillboard;
  private readonly slingProbe: ReturnType<typeof createDeepSpaceProbe>;
  private readonly slingProbeLight: THREE.PointLight;
  private readonly slingLaunchRing: THREE.Mesh;
  private readonly slingPreviewMesh: THREE.InstancedMesh;
  private readonly slingPreviewDummy = new THREE.Object3D();
  private readonly slingPreviewMat: THREE.MeshBasicMaterial;
  private readonly slingTrailGeo: THREE.BufferGeometry;
  private readonly slingTrailPosAttr: THREE.BufferAttribute;
  private readonly slingTrailColAttr: THREE.BufferAttribute;
  private readonly slingTrailMesh: THREE.Mesh;
  private readonly slingBuoysGroup = new THREE.Group();
  private readonly slingBuoys: BuoyVisual[] = [];
  private readonly slingParticles: ParticlePool;

  // Helpers for pointer raycasting
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndcVec = new THREE.Vector2();
  private readonly orbitalPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly planeHit = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement, initialWidth: number, initialHeight: number) {
    this.qualityMonitor = new AdaptiveQualityMonitor();
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.envRt = this.buildEnvironmentMap();

    // Initialize M1: Docking
    this.sceneDocking.background = new THREE.Color(0x050914);
    this.sceneDocking.environment = this.envRt.texture;
    this.setupStandardLights(this.sceneDocking);

    this.dockStars = createStarfield(480, 48, 120);
    this.sceneDocking.add(this.dockStars);

    const dockBhGroup = new THREE.Group();
    dockBhGroup.position.set(15, 10, -52);
    this.dockBh = new BlackHoleBillboard(4.6, 1.5, 4.6, 5.6, -0.2);
    dockBhGroup.add(this.dockBh.mesh);
    this.sceneDocking.add(dockBhGroup);

    this.dockEndurance = createEnduranceStation();
    this.dockEndurance.root.position.set(0, 0, -18);
    this.sceneDocking.add(this.dockEndurance.root);

    for (let i = 0; i < 4; i += 1) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(1.15 + i * 0.32, 1.2 + i * 0.32, 48),
        new THREE.MeshBasicMaterial({
          color: 0x00e6ff,
          transparent: true,
          opacity: 0.25,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      ring.position.set(0, 0, -4 - i * 3.1);
      this.sceneDocking.add(ring);
      this.dockCorridorRings.push(ring);
    }

    this.dockReticleMat = new THREE.MeshBasicMaterial({
      color: 0x00e6ff,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    });
    this.dockTargetReticle = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.38, 32), this.dockReticleMat);
    this.dockTargetReticle.position.set(0, 0, -5);
    this.sceneDocking.add(this.dockTargetReticle);

    this.dockCockpit = createDockingCockpit();
    this.sceneDocking.add(this.camDocking);
    this.camDocking.add(this.dockCockpit.group);

    this.dockParticles = createParticlePool(MAX_SHARED_PARTICLES);
    this.sceneDocking.add(this.dockParticles.mesh);

    // Initialize M2: Miller
    this.sceneMiller.background = new THREE.Color(0x0c192a);
    this.sceneMiller.environment = this.envRt.texture;
    this.sceneMiller.fog = new THREE.FogExp2(0x162638, 0.014);
    this.setupStandardLights(this.sceneMiller);

    this.millerSkyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_DOME_VERT,
      fragmentShader: SKY_DOME_FRAG,
      uniforms: { uAltitude: { value: 0 } },
      side: THREE.BackSide,
      depthWrite: false,
    });
    this.sceneMiller.add(new THREE.Mesh(new THREE.SphereGeometry(120, 24, 16), this.millerSkyMat));

    this.millerStars = createStarfield(420, 65, 110);
    this.sceneMiller.add(this.millerStars);

    this.millerEndurance = createEnduranceStation();
    this.millerEndurance.root.scale.setScalar(0.36);
    this.millerEndurance.root.position.set(7, 16, -42);
    this.sceneMiller.add(this.millerEndurance.root);

    this.millerOceanMat = new THREE.ShaderMaterial({
      vertexShader: OCEAN_VERT,
      fragmentShader: OCEAN_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 1 },
        uSkyHorizon: { value: new THREE.Color(0x2a455d) },
      },
      transparent: true,
    });
    const oceanGeo = new THREE.PlaneGeometry(140, 140, 88, 88);
    oceanGeo.rotateX(-Math.PI * 0.5);
    this.millerOceanMesh = new THREE.Mesh(oceanGeo, this.millerOceanMat);
    this.millerOceanMesh.position.set(0, 0, -25);
    this.sceneMiller.add(this.millerOceanMesh);

    this.millerWaveMat = new THREE.ShaderMaterial({
      vertexShader: TIDAL_WAVE_VERT,
      fragmentShader: TIDAL_WAVE_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uWaveScale: { value: 0.8 },
        uOpacity: { value: 0.96 },
      },
      transparent: true,
      side: THREE.DoubleSide,
    });
    this.millerWaveMesh = new THREE.Mesh(createTidalWaveGeometry(), this.millerWaveMat);
    this.millerWaveMesh.position.set(-14, -0.2, -12);
    this.millerWaveMesh.rotation.y = Math.PI * 0.42;
    this.sceneMiller.add(this.millerWaveMesh);

    this.millerRanger = createRangerWedgeMesh(false);
    this.sceneMiller.add(this.millerRanger.root);

    this.millerPointLight = new THREE.PointLight(0x00e6ff, 4.5, 14);
    this.sceneMiller.add(this.millerPointLight);

    this.millerStageDropMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.34, 1.8, 10),
      new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.35 }),
    );
    this.millerStageDropMesh.rotation.x = Math.PI * 0.5;
    this.millerStageDropMesh.visible = false;
    this.sceneMiller.add(this.millerStageDropMesh);

    this.sceneMiller.add(this.millerItemsGroup);
    this.millerParticles = createParticlePool(MAX_SHARED_PARTICLES);
    this.sceneMiller.add(this.millerParticles.mesh);

    // Initialize M3: Mann
    this.sceneMann.background = new THREE.Color(0x091322);
    this.sceneMann.environment = this.envRt.texture;
    this.sceneMann.fog = new THREE.FogExp2(0x102236, 0.018);
    this.setupStandardLights(this.sceneMann);

    const glacierFloor = new THREE.Mesh(
      new THREE.CylinderGeometry(24, 26, 1.2, 32),
      new THREE.MeshStandardMaterial({ color: 0x1e3a52, roughness: 0.58, metalness: 0.15 }),
    );
    glacierFloor.position.set(0, -0.6, -4);
    this.sceneMann.add(glacierFloor);

    // Parallax glacial ice mountain ridges
    const ridgeMat = new THREE.MeshStandardMaterial({
      color: 0x477796,
      roughness: 0.28,
      metalness: 0.12,
      flatShading: true,
    });
    const peakConfigs: ReadonlyArray<[number, number, number, number]> = [
      [-14, -22, 6.5, 11],
      [-7, -25, 8.2, 14],
      [2, -26, 7.5, 13],
      [10, -23, 8.8, 15],
      [16, -20, 6.2, 10.5],
    ];
    for (const [px, pz, r, h] of peakConfigs) {
      const peak = new THREE.Mesh(new THREE.ConeGeometry(r, h, 5), ridgeMat);
      peak.position.set(px, h * 0.42, pz);
      peak.rotation.y = px * 0.37;
      this.sceneMann.add(peak);
    }

    // Overhanging solid-ice cloud shelf
    this.mannShelfMat = new THREE.MeshStandardMaterial({
      color: 0x1e3850,
      emissive: 0x00e6ff,
      emissiveIntensity: 0.08,
      roughness: 0.4,
      flatShading: true,
    });
    const cloudShelf = new THREE.Mesh(new THREE.IcosahedronGeometry(18, 1), this.mannShelfMat);
    cloudShelf.scale.set(1.6, 0.22, 0.55);
    cloudShelf.position.set(0, 12.8, -14.5);
    this.sceneMann.add(cloudShelf);

    this.mannRanger = createRangerWedgeMesh(true);
    this.mannRanger.root.position.set(0, 0.68, 0);
    this.sceneMann.add(this.mannRanger.root);

    // Dorsal Twin-Barrel Laser Turret
    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.5, 0.24, 14),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.75, roughness: 0.3 }),
    );
    pedestal.position.set(0, 1.15, 0.1);
    this.sceneMann.add(pedestal);

    this.mannTurretYawGroup.position.set(0, 1.38, 0.1);
    this.sceneMann.add(this.mannTurretYawGroup);
    this.mannTurretYawGroup.add(this.mannTurretPitchGroup);

    const breech = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.34, 0.75),
      new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.78, roughness: 0.28 }),
    );
    this.mannTurretPitchGroup.add(breech);

    const barrelGeo = new THREE.CylinderGeometry(0.085, 0.11, 1.48, 10);
    barrelGeo.rotateX(Math.PI * 0.5);
    barrelGeo.translate(0, 0, -0.78);

    this.mannBarrelLeftMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      emissive: 0x00e6ff,
      emissiveIntensity: 0.45,
      metalness: 0.78,
      roughness: 0.22,
    });
    this.mannBarrelRightMat = this.mannBarrelLeftMat.clone();

    const barrelL = new THREE.Mesh(barrelGeo, this.mannBarrelLeftMat);
    barrelL.position.set(-0.22, 0.04, 0);
    const barrelR = new THREE.Mesh(barrelGeo, this.mannBarrelRightMat);
    barrelR.position.set(0.22, 0.04, 0);
    this.mannTurretPitchGroup.add(barrelL, barrelR);

    this.mannAimRayMat = new THREE.MeshBasicMaterial({
      color: 0x00e6ff,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const rayGeo = new THREE.CylinderGeometry(0.025, 0.025, 16, 6);
    rayGeo.rotateX(Math.PI * 0.5);
    rayGeo.translate(0, 0, -8.8);
    this.mannAimRayMesh = new THREE.Mesh(rayGeo, this.mannAimRayMat);
    this.mannTurretPitchGroup.add(this.mannAimRayMesh);

    this.mannMuzzleLight = new THREE.PointLight(0x00e6ff, 0, 12);
    this.mannMuzzleLight.position.set(0, 0.1, -1.65);
    this.mannTurretPitchGroup.add(this.mannMuzzleLight);

    // Animated protective spherical shield dome
    this.mannShieldMat = new THREE.ShaderMaterial({
      vertexShader: SHIELD_VERT,
      fragmentShader: SHIELD_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uHitFlash: { value: 0 },
        uColor: { value: new THREE.Color(0x00e6ff) },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const shieldDome = new THREE.Mesh(
      new THREE.SphereGeometry(2.55, 34, 18, 0, Math.PI * 2, 0, Math.PI * 0.56),
      this.mannShieldMat,
    );
    shieldDome.position.set(0, 0.05, 0);
    this.sceneMann.add(shieldDome);

    this.mannSnowPoints = createSnowPoints(240);
    this.sceneMann.add(this.mannSnowPoints);

    this.sceneMann.add(this.mannBlocksGroup);
    this.sceneMann.add(this.mannBoltsGroup);

    const shardGeo = new THREE.TetrahedronGeometry(1, 0);
    const shardMat = new THREE.MeshPhysicalMaterial({
      color: 0xe0f2fe,
      emissive: 0x0284c7,
      emissiveIntensity: 0.35,
      roughness: 0.14,
      transparent: true,
      opacity: 0.85,
      flatShading: true,
    });
    this.mannShardInstanced = new THREE.InstancedMesh(shardGeo, shardMat, MAX_ICE_SHARDS);
    this.mannShardInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mannShardInstanced.frustumCulled = false;
    this.mannShardInstanced.count = 0;
    this.sceneMann.add(this.mannShardInstanced);

    this.mannParticles = createParticlePool(MAX_SHARED_PARTICLES);
    this.sceneMann.add(this.mannParticles.mesh);

    // Initialize M4: Slingshot
    this.sceneSlingshot.background = new THREE.Color(0x040812);
    this.sceneSlingshot.environment = this.envRt.texture;
    this.setupStandardLights(this.sceneSlingshot);

    this.sceneSlingshot.add(createStarfield(560, 42, 130));

    // Gargantua Event Horizon & Accretion Disk
    this.slingBh = new BlackHoleBillboard(SLINGSHOT_HORIZON_R, 1.5, 4.0, 5.2, 0);
    this.sceneSlingshot.add(this.slingBh.mesh);

    // Spacetime Gravity-Well Polar Grid dipping into Gargantua
    this.sceneSlingshot.add(this.buildGravityWellGrid());

    // Launch Ring Pad
    this.slingLaunchRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.65, 0.045, 8, 28),
      new THREE.MeshBasicMaterial({ color: 0xd4af37, transparent: true, opacity: 0.72 }),
    );
    this.slingLaunchRing.rotation.x = Math.PI * 0.5;
    this.sceneSlingshot.add(this.slingLaunchRing);

    // Predicted trajectory instanced dashed dots
    this.slingPreviewMat = new THREE.MeshBasicMaterial({
      color: 0x00e6ff,
      transparent: true,
      opacity: 0.85,
    });
    this.slingPreviewMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.11, 8, 6),
      this.slingPreviewMat,
      MAX_PREVIEW_SEGMENTS,
    );
    this.slingPreviewMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.slingPreviewMesh.frustumCulled = false;
    this.slingPreviewMesh.count = 0;
    this.sceneSlingshot.add(this.slingPreviewMesh);

    // Glowing Ribbon Trail
    const trailPositions = new Float32Array(MAX_TRAIL_POINTS * 2 * 3);
    const trailColors = new Float32Array(MAX_TRAIL_POINTS * 2 * 3);
    const trailIndices: number[] = [];
    for (let i = 0; i < MAX_TRAIL_POINTS - 1; i += 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      trailIndices.push(a, b, c, b, d, c);
    }
    this.slingTrailGeo = new THREE.BufferGeometry();
    this.slingTrailPosAttr = new THREE.BufferAttribute(trailPositions, 3);
    this.slingTrailPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.slingTrailColAttr = new THREE.BufferAttribute(trailColors, 3);
    this.slingTrailColAttr.setUsage(THREE.DynamicDrawUsage);
    this.slingTrailGeo.setAttribute('position', this.slingTrailPosAttr);
    this.slingTrailGeo.setAttribute('color', this.slingTrailColAttr);
    this.slingTrailGeo.setIndex(trailIndices);
    this.slingTrailGeo.setDrawRange(0, 0);

    this.slingTrailMesh = new THREE.Mesh(
      this.slingTrailGeo,
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.slingTrailMesh.frustumCulled = false;
    this.sceneSlingshot.add(this.slingTrailMesh);

    this.sceneSlingshot.add(this.slingBuoysGroup);

    this.slingProbe = createDeepSpaceProbe();
    this.sceneSlingshot.add(this.slingProbe.root);
    this.slingProbeLight = new THREE.PointLight(0x00e6ff, 3.2, 10);
    this.sceneSlingshot.add(this.slingProbeLight);

    this.slingParticles = createParticlePool(MAX_SHARED_PARTICLES);
    this.sceneSlingshot.add(this.slingParticles.mesh);

    this.resize(initialWidth, initialHeight);
  }

  private buildEnvironmentMap(): THREE.WebGLRenderTarget {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x091322);

    const warmPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 14),
      new THREE.MeshBasicMaterial({ color: 0xf6b85c, side: THREE.DoubleSide }),
    );
    warmPanel.position.set(10, 6, -12);
    warmPanel.lookAt(0, 0, 0);

    const coolPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 12),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide }),
    );
    coolPanel.position.set(-12, 10, 8);
    coolPanel.lookAt(0, 0, 0);

    envScene.add(warmPanel, coolPanel);
    const rt = pmrem.fromScene(envScene, 0.04);

    warmPanel.geometry.dispose();
    (warmPanel.material as THREE.Material).dispose();
    coolPanel.geometry.dispose();
    (coolPanel.material as THREE.Material).dispose();
    pmrem.dispose();

    return rt;
  }

  private setupStandardLights(scene: THREE.Scene): void {
    const hemi = new THREE.HemisphereLight(0x7dd3fc, 0x0f172a, 0.85);
    const key = new THREE.DirectionalLight(0xfff1d6, 2.2);
    key.position.set(12, 16, 10);
    const rim = new THREE.DirectionalLight(0x38bdf8, 1.15);
    rim.position.set(-14, 8, -12);
    scene.add(hemi, key, rim);
  }

  private buildGravityWellGrid(): THREE.LineSegments {
    const points: number[] = [];
    const ringRadii = [3.0, 4.8, 7.2, 10.0, 13.4, 17.0];
    const radialSegs = 56;

    for (const r of ringRadii) {
      for (let i = 0; i < radialSegs; i += 1) {
        const a0 = (i / radialSegs) * Math.PI * 2;
        const a1 = ((i + 1) / radialSegs) * Math.PI * 2;
        const x0 = Math.cos(a0) * r;
        const z0 = Math.sin(a0) * r;
        const x1 = Math.cos(a1) * r;
        const z1 = Math.sin(a1) * r;
        points.push(
          x0,
          evalGravityWellY(x0, z0) - 0.15,
          z0,
          x1,
          evalGravityWellY(x1, z1) - 0.15,
          z1,
        );
      }
    }

    for (let s = 0; s < 16; s += 1) {
      const a = (s / 16) * Math.PI * 2;
      for (let step = 0; step < 12; step += 1) {
        const r0 = lerp(SLINGSHOT_HORIZON_R * 1.12, 17.2, step / 12);
        const r1 = lerp(SLINGSHOT_HORIZON_R * 1.12, 17.2, (step + 1) / 12);
        const x0 = Math.cos(a) * r0;
        const z0 = Math.sin(a) * r0;
        const x1 = Math.cos(a) * r1;
        const z1 = Math.sin(a) * r1;
        points.push(
          x0,
          evalGravityWellY(x0, z0) - 0.15,
          z0,
          x1,
          evalGravityWellY(x1, z1) - 0.15,
          z1,
        );
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    return new THREE.LineSegments(
      geo,
      new THREE.LineBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.18,
      }),
    );
  }

  public resize(width: number, height: number): void {
    if (this.disposed) return;
    const w = Math.max(240, Math.round(width));
    const h = Math.max(200, Math.round(height));
    const profile = this.qualityMonitor.getProfile();

    if (w === this.width && h === this.height && this.lastDprCap === profile.dprCap) {
      return;
    }
    this.width = w;
    this.height = h;
    this.lastDprCap = profile.dprCap;

    const dpr = Math.min(window.devicePixelRatio || 1, profile.dprCap);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);

    const aspect = w / h;
    this.camDocking.aspect = aspect;
    this.camDocking.updateProjectionMatrix();
    this.camMiller.aspect = aspect;
    this.camMiller.updateProjectionMatrix();
    this.camMann.aspect = aspect;
    this.camMann.updateProjectionMatrix();
    this.camSlingshot.aspect = aspect;
    this.camSlingshot.updateProjectionMatrix();
  }

  public getQualityTier(): QualityProfile['tier'] {
    return this.qualityMonitor.getProfile().tier;
  }

  public aimMannFromNdc(ndcX: number, ndcY: number): { yaw: number; pitch: number } {
    this.ndcVec.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.ndcVec, this.camMann);

    // Check if ray intersects near any active ice block first for pinpoint 3D accuracy
    let bestTarget: THREE.Vector3 | null = null;
    let bestScreenDist = 2.6;
    const tmp = new THREE.Vector3();

    this.mannBlocksGroup.children.forEach((child) => {
      tmp.copy(child.position);
      const distToRay = this.raycaster.ray.distanceToPoint(tmp);
      if (distToRay < bestScreenDist) {
        bestScreenDist = distToRay;
        bestTarget = tmp.clone();
      }
    });

    if (!bestTarget) {
      // Intersect with forward glacial air column z = -9.5
      const planeZ = new THREE.Plane(new THREE.Vector3(0, 0, 1), 9.5);
      const hit = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(planeZ, hit)) {
        bestTarget = hit;
      } else {
        bestTarget = this.raycaster.ray.origin
          .clone()
          .addScaledVector(this.raycaster.ray.direction, 16);
      }
    }

    const pivot = new THREE.Vector3(0, 1.38, 0.1);
    const dir = bestTarget.sub(pivot).normalize();
    const pitch = clamp(Math.asin(clamp(dir.y, -0.95, 0.95)), 0.12, 1.12);
    const yaw = clamp(Math.atan2(dir.x, -dir.z), -0.95, 0.95);
    return { yaw, pitch };
  }

  public aimSlingshotFromNdc(
    ndcX: number,
    ndcY: number,
    sim: SimState,
  ): { angleDeg: number; power: number } | null {
    this.ndcVec.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.ndcVec, this.camSlingshot);
    if (!this.raycaster.ray.intersectPlane(this.orbitalPlane, this.planeHit)) {
      return null;
    }

    const launch = getSlingshotLaunchPoint(sim.level);
    const dx = this.planeHit.x - launch.x;
    const dz = this.planeHit.z - launch.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.35) return null;

    const deg = (Math.atan2(dz, dx) * 180) / Math.PI;
    const power = (dist / (SLINGSHOT_UNIT * 0.56)) * 100;
    return {
      angleDeg: clamp(deg, -82, 82),
      power: clamp(power, 22, 100),
    };
  }

  public render(sim: SimState, dtMs: number): void {
    if (this.disposed) return;

    const prevTier = this.qualityMonitor.getProfile().tier;
    const nextTier = this.qualityMonitor.sampleFrame(dtMs);
    if (prevTier !== nextTier) {
      this.resize(this.width, this.height);
    }
    const profile = this.qualityMonitor.getProfile();

    switch (sim.mission) {
      case 'docking':
        this.renderDocking(sim, profile);
        this.renderer.render(this.sceneDocking, this.camDocking);
        break;
      case 'miller':
        this.renderMiller(sim, profile);
        this.renderer.render(this.sceneMiller, this.camMiller);
        break;
      case 'mann':
        this.renderMann(sim, profile);
        this.renderer.render(this.sceneMann, this.camMann);
        break;
      case 'slingshot':
        this.renderSlingshot(sim, profile);
        this.renderer.render(this.sceneSlingshot, this.camSlingshot);
        break;
    }
  }

  private renderDocking(sim: SimState, profile: QualityProfile): void {
    const spec = getDockingTargetSpec(sim.level);
    const cineT =
      sim.phase === 'winning'
        ? smoothstep(0, 1, sim.cinematicTimer / Math.max(0.1, sim.cinematicDuration))
        : 0;

    // Camera micro-shake from g-force rumble + damage shake
    const gForce = Math.pow(sim.m1RangerRpm / 67, 2);
    const rumble = (sim.phase === 'playing' ? gForce * 0.015 : 0) + sim.shake * 0.045;
    const shakeX = (Math.sin(sim.time * 47) + Math.cos(sim.time * 31)) * rumble * 0.5;
    const shakeY = (Math.cos(sim.time * 43) - Math.sin(sim.time * 29)) * rumble * 0.5;

    const camZ = lerp(0, -10.5, sim.m1Approach * 0.48 + cineT * 0.52);
    this.camDocking.position.set(sim.m1AlignX * 1.85 + shakeX, sim.m1AlignY * 1.45 + shakeY, camZ);
    this.camDocking.rotation.set(
      -sim.m1AlignY * 0.08,
      -sim.m1AlignX * 0.08,
      sim.m1HorizonRoll * 0.14 + (spec.targetRpm - sim.m1RangerRpm) * 0.0028,
    );

    this.dockEndurance.root.rotation.z = sim.m1EnduranceAngle;
    const locked = sim.m1LockProgress >= 0.72 || sim.phase === 'winning';
    this.dockEndurance.clampMat.color.setHex(locked ? 0x10b981 : 0x00e6ff);
    this.dockEndurance.clampMat.emissive.setHex(locked ? 0x10b981 : 0x00e6ff);
    this.dockEndurance.clampMat.emissiveIntensity = locked ? 1.4 : 0.75;

    this.dockBh.update(this.camDocking, sim.time, 0.26 + 0.02 * Math.sin(sim.time * 0.3), profile.tier);

    this.dockStars.rotation.z = sim.m1HorizonRoll * 0.35;

    for (let i = 0; i < this.dockCorridorRings.length; i += 1) {
      const ring = this.dockCorridorRings[i];
      if (!ring) continue;
      const phase = (sim.time * 0.45 + i / this.dockCorridorRings.length) % 1;
      ring.position.z = lerp(-15.5, -2.5, phase);
      const sc = lerp(0.85, 1.35, phase);
      ring.scale.set(sc, sc, 1);
      (ring.material as THREE.MeshBasicMaterial).color.setHex(locked ? 0x10b981 : 0x00e6ff);
      (ring.material as THREE.MeshBasicMaterial).opacity = (1 - phase) * 0.32;
    }

    const rpmOk = Math.abs(spec.targetRpm - sim.m1RangerRpm) <= spec.rpmTol;
    const distOk = Math.hypot(sim.m1AlignX, sim.m1AlignY) <= spec.distTol;
    const reticleHex = locked ? 0x10b981 : rpmOk && distOk ? 0xd4af37 : 0x00e6ff;
    this.dockReticleMat.color.setHex(reticleHex);
    this.dockTargetReticle.position.set(0, 0, camZ - 5.5);

    // Live cockpit HUD bars & RCS thruster jets
    const rpmNorm = clamp(1 - Math.abs(spec.targetRpm - sim.m1RangerRpm) / 30, 0.15, 1);
    this.dockCockpit.rpmBar.scale.x = rpmNorm;
    (this.dockCockpit.rpmBar.material as THREE.MeshBasicMaterial).color.setHex(
      rpmOk ? 0x10b981 : 0xf59e0b,
    );
    this.dockCockpit.lockBar.scale.x = clamp(sim.m1LockProgress, 0.08, 1);
    (this.dockCockpit.lockBar.material as THREE.MeshBasicMaterial).color.setHex(
      locked ? 0x10b981 : 0x00e6ff,
    );
    this.dockCockpit.reticleIndicator.position.set(-sim.m1AlignX * 0.42, -sim.m1AlignY * 0.36, -1.65);
    (this.dockCockpit.reticleIndicator.material as THREE.MeshBasicMaterial).color.setHex(reticleHex);

    const leftActive = sim.m1RcsYawThrust < 0 || sim.m1RcsBrake;
    const rightActive = sim.m1RcsYawThrust > 0 || sim.m1RcsBrake;
    (this.dockCockpit.rcsLeftGlow.material as THREE.MeshBasicMaterial).opacity = leftActive
      ? 0.65 + 0.25 * Math.sin(sim.time * 40)
      : 0;
    (this.dockCockpit.rcsRightGlow.material as THREE.MeshBasicMaterial).opacity = rightActive
      ? 0.65 + 0.25 * Math.sin(sim.time * 40)
      : 0;

    syncParticlePool(this.dockParticles, sim.particles, profile.particleScale);
  }

  private renderMiller(sim: SimState, profile: QualityProfile): void {
    const spec = getMillerTargetSpec(sim.level);
    const altitude = clamp(sim.m2Progress / 100, 0, 1);
    const cineT =
      sim.phase === 'winning'
        ? smoothstep(0, 1, sim.cinematicTimer / Math.max(0.1, sim.cinematicDuration))
        : 0;

    const effAlt = clamp(altitude + cineT * 0.35, 0, 1);
    const skyAltU = this.millerSkyMat.uniforms['uAltitude'];
    if (skyAltU) skyAltU.value = effAlt;
    this.millerStars.visible = effAlt > 0.22;
    (this.millerStars.material as THREE.PointsMaterial).opacity = smoothstep(0.22, 0.85, effAlt);

    const enduVis = smoothstep(0.32, 0.96, effAlt);
    this.millerEndurance.root.visible = enduVis > 0.02;
    this.millerEndurance.root.position.set(6.5, lerp(24, 10.5, enduVis), -36);
    this.millerEndurance.root.rotation.z = sim.time * 0.7;

    // 3rd-person Ranger placement & banking
    this.millerRanger.root.position.set(sim.m2X, sim.m2Y, 0);
    this.millerRanger.root.rotation.set(sim.m2Pitch, -sim.m2Roll * 0.25, sim.m2Roll);
    this.millerRanger.stageOneGroup.visible = !sim.m2Staged;

    const thrustScale = sim.m2Burning ? (sim.m2Staged ? 1.65 : 1.15) : 0.35;
    const flick = 0.88 + 0.24 * Math.sin(sim.time * 46);
    this.millerRanger.leftFlame.scale.set(1, 1, thrustScale * flick);
    this.millerRanger.rightFlame.scale.set(1, 1, thrustScale * flick);
    (this.millerRanger.leftFlame.material as THREE.MeshBasicMaterial).color.setHex(
      sim.m2Staged ? 0x00e6ff : 0xfbbf24,
    );
    this.millerPointLight.position.set(sim.m2X, sim.m2Y + 0.2, 2.2);
    this.millerPointLight.intensity = profile.enablePostGlow
      ? (sim.m2Burning ? 5.2 : 1.5)
      : 0;

    const flashHide = sim.m2Invuln > 0 && Math.floor(sim.time * 16) % 2 === 0;
    this.millerRanger.root.visible = !flashHide;

    // Detached tumbling Stage 1
    if (sim.m2StageDrop && sim.m2StageDrop.active) {
      this.millerStageDropMesh.visible = true;
      this.millerStageDropMesh.position.set(
        sim.m2StageDrop.x,
        sim.m2StageDrop.y,
        sim.m2StageDrop.z,
      );
      this.millerStageDropMesh.rotation.set(sim.m2StageDrop.rx, 0, sim.m2StageDrop.rz);
    } else {
      this.millerStageDropMesh.visible = false;
    }

    // Shader Ocean & Towering 3D Tidal Wave sweeping along left-rear flank
    const oceanTimeU = this.millerOceanMat.uniforms['uTime'];
    if (oceanTimeU) oceanTimeU.value = sim.time;
    const oceanFade = clamp(1 - smoothstep(0.58, 0.96, effAlt), 0, 1);
    const oceanOpU = this.millerOceanMat.uniforms['uOpacity'];
    if (oceanOpU) oceanOpU.value = oceanFade;
    this.millerOceanMesh.position.y = -smoothstep(0.28, 0.98, effAlt) * 12;

    const waveTimeU = this.millerWaveMat.uniforms['uTime'];
    if (waveTimeU) waveTimeU.value = sim.time;
    const waveScaleU = this.millerWaveMat.uniforms['uWaveScale'];
    if (waveScaleU) {
      waveScaleU.value = spec.waveHeightFactor * (1 - smoothstep(0.38, 0.96, effAlt) * 0.72);
    }
    const waveOpU = this.millerWaveMat.uniforms['uOpacity'];
    if (waveOpU) waveOpU.value = oceanFade * 0.95;
    this.millerWaveMesh.visible = oceanFade > 0.03;
    this.millerWaveMesh.position.set(
      -5.8 - sim.m2WaveDistance * 0.78,
      -0.3 - smoothstep(0.35, 0.96, effAlt) * 11.5,
      -12.0 + clamp(14 - sim.m2WaveDistance, 0, 12) * 0.35,
    );

    // Sync 3D Δv fuel cells & debris obstacles
    const seenIds = new Set<number>();
    for (let i = 0; i < sim.m2Items.length; i += 1) {
      const item = sim.m2Items[i];
      if (!item) continue;
      seenIds.add(item.id);
      let vis = this.millerItemMap.get(item.id);
      if (!vis) {
        const group = new THREE.Group();
        if (item.kind === 'fuel') {
          const core = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.58, 0),
            new THREE.MeshStandardMaterial({
              color: 0x00e6ff,
              emissive: 0x00e6ff,
              emissiveIntensity: 0.95,
              roughness: 0.15,
              metalness: 0.3,
              transparent: true,
              opacity: 0.88,
            }),
          );
          const ring = new THREE.Mesh(
            new THREE.TorusGeometry(0.82, 0.055, 8, 22),
            new THREE.MeshStandardMaterial({
              color: 0xd4af37,
              emissive: 0xd4af37,
              emissiveIntensity: 0.4,
              metalness: 0.85,
              roughness: 0.25,
            }),
          );
          group.add(core, ring);
        } else {
          const rock = new THREE.Mesh(
            new THREE.DodecahedronGeometry(0.75, 0),
            new THREE.MeshStandardMaterial({
              color: 0x334155,
              emissive: 0xef4444,
              emissiveIntensity: 0.24,
              roughness: 0.68,
              metalness: 0.45,
              flatShading: true,
            }),
          );
          group.add(rock);
        }
        this.millerItemsGroup.add(group);
        vis = { group, kind: item.kind };
        this.millerItemMap.set(item.id, vis);
      }
      vis.group.position.set(item.x, item.y, item.z);
      vis.group.rotation.set(item.rx, item.ry, item.rz);
    }

    for (const [id, vis] of this.millerItemMap.entries()) {
      if (!seenIds.has(id)) {
        this.millerItemsGroup.remove(vis.group);
        this.disposeObject3D(vis.group);
        this.millerItemMap.delete(id);
      }
    }

    // 3rd-person chase camera framing Ranger + diagonal looming wave + ocean horizon
    const shakeAmt = sim.shake * 0.18;
    const chaseCamX = lerp(sim.m2X * 0.45 + 3.6, sim.m2X * 0.35 + 2.2, cineT);
    const chaseCamY = lerp(sim.m2Y + 2.1, sim.m2Y + 3.8, cineT);
    const chaseCamZ = lerp(8.8, 11.4, cineT);

    this.camMiller.position.set(
      chaseCamX + Math.sin(sim.time * 41) * shakeAmt,
      chaseCamY + Math.cos(sim.time * 37) * shakeAmt,
      chaseCamZ,
    );
    this.camMiller.lookAt(sim.m2X * 0.4 - 1.4, lerp(sim.m2Y + 0.7, sim.m2Y + 2.2, cineT), -10.0);

    syncParticlePool(this.millerParticles, sim.particles, profile.particleScale);
  }

  private renderMann(sim: SimState, profile: QualityProfile): void {
    const cineT =
      sim.phase === 'winning'
        ? smoothstep(0, 1, sim.cinematicTimer / Math.max(0.1, sim.cinematicDuration))
        : 0;

    // Turret orientation + overdrive color
    this.mannTurretYawGroup.rotation.y = -sim.m3TurretYaw;
    this.mannTurretPitchGroup.rotation.x = sim.m3TurretPitch;

    const overdrive = sim.m3OverdriveTimer > 0;
    const coilHex = overdrive ? 0xf6e29c : 0x00e6ff;
    this.mannBarrelLeftMat.emissive.setHex(coilHex);
    this.mannBarrelRightMat.emissive.setHex(coilHex);
    this.mannAimRayMat.color.setHex(coilHex);
    this.mannAimRayMesh.visible = sim.phase === 'playing';

    const flashNorm = clamp(sim.m3MuzzleFlash / 0.12, 0, 1);
    this.mannMuzzleLight.color.setHex(coilHex);
    this.mannMuzzleLight.intensity = profile.enablePostGlow ? flashNorm * 8.5 : 0;

    // Protective energy shield dome
    const shieldTimeU = this.mannShieldMat.uniforms['uTime'];
    if (shieldTimeU) shieldTimeU.value = sim.time;
    const shieldHitU = this.mannShieldMat.uniforms['uHitFlash'];
    if (shieldHitU) shieldHitU.value = sim.m3ShieldHitFlash;
    const shieldColor =
      sim.phase === 'winning'
        ? 0x10b981
        : sim.m3Hull >= 3
          ? 0x00e6ff
          : sim.m3Hull === 2
            ? 0xd4af37
            : 0xef4444;
    const shieldColU = this.mannShieldMat.uniforms['uColor'];
    if (shieldColU) (shieldColU.value as THREE.Color).setHex(shieldColor);

    this.mannShelfMat.emissiveIntensity = 0.08 + sim.m3SkyFlash * 0.95;

    // Animate 3D snow particles falling & drifting
    const snowPos = this.mannSnowPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = snowPos.array as Float32Array;
    for (let i = 0; i < arr.length; i += 3) {
      let y = (arr[i + 1] ?? 0) - 0.045;
      if (y < 0) y = 16;
      arr[i + 1] = y;
    }
    snowPos.needsUpdate = true;

    // Sync falling 3D translucent ice blocks
    const seenBlocks = new Set<number>();
    for (let i = 0; i < sim.m3Blocks.length; i += 1) {
      const blk = sim.m3Blocks[i];
      if (!blk) continue;
      seenBlocks.add(blk.id);
      let vis = this.mannBlockMap.get(blk.id);
      if (!vis) {
        const group = new THREE.Group();
        const geo = new THREE.IcosahedronGeometry(blk.r, 1);
        const pAttr = geo.getAttribute('position') as THREE.BufferAttribute;
        for (let vi = 0; vi < pAttr.count; vi += 1) {
          const vx = pAttr.getX(vi);
          const vy = pAttr.getY(vi);
          const vz = pAttr.getZ(vi);
          const jitter = 0.84 + 0.3 * Math.abs(Math.sin(blk.seed * 2.1 + vx * 3.1 + vy * 2.3));
          pAttr.setXYZ(vi, vx * jitter, vy * jitter * 0.9, vz * jitter);
        }
        geo.computeVertexNormals();

        const coreMat = new THREE.MeshPhysicalMaterial({
          color: 0xa5f3fc,
          emissive: 0x0e7490,
          emissiveIntensity: 0.25,
          roughness: 0.14,
          metalness: 0.08,
          clearcoat: 1.0,
          clearcoatRoughness: 0.1,
          transparent: true,
          opacity: 0.78,
          flatShading: true,
        });
        const core = new THREE.Mesh(geo, coreMat);
        const edgeMat = new THREE.LineBasicMaterial({
          color: 0xe0f2fe,
          transparent: true,
          opacity: 0.55,
        });
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 18), edgeMat);
        group.add(core, edges);
        this.mannBlocksGroup.add(group);
        vis = { group, coreMat, edgeMat, lastHp: blk.hp };
        this.mannBlockMap.set(blk.id, vis);
      }

      if (vis.lastHp !== blk.hp) {
        vis.lastHp = blk.hp;
        vis.coreMat.emissive.setHex(blk.hp === 1 && blk.maxHp > 1 ? 0x38bdf8 : 0x0e7490);
        vis.coreMat.emissiveIntensity = blk.hp < blk.maxHp ? 0.55 : 0.25;
      }
      vis.group.position.set(blk.x, blk.y, blk.z);
      vis.group.rotation.set(blk.rx, blk.ry, blk.rz);
    }

    for (const [id, vis] of this.mannBlockMap.entries()) {
      if (!seenBlocks.has(id)) {
        this.mannBlocksGroup.remove(vis.group);
        this.disposeObject3D(vis.group);
        this.mannBlockMap.delete(id);
      }
    }

    // Sync volumetric laser bolts pool
    while (this.mannBoltPool.length < sim.m3Bolts.length) {
      const boltGeo = new THREE.CylinderGeometry(0.06, 0.06, 1.45, 6);
      boltGeo.rotateX(Math.PI * 0.5);
      const boltMesh = new THREE.Mesh(
        boltGeo,
        new THREE.MeshBasicMaterial({
          color: 0x00e6ff,
          transparent: true,
          opacity: 0.95,
          blending: THREE.AdditiveBlending,
        }),
      );
      this.mannBoltsGroup.add(boltMesh);
      this.mannBoltPool.push(boltMesh);
    }
    for (let i = 0; i < this.mannBoltPool.length; i += 1) {
      const mesh = this.mannBoltPool[i];
      if (!mesh) continue;
      const b = sim.m3Bolts[i];
      if (!b) {
        mesh.visible = false;
        continue;
      }
      mesh.visible = true;
      mesh.position.set(b.x, b.y, b.z);
      mesh.lookAt(b.x + b.vx, b.y + b.vy, b.z + b.vz);
      (mesh.material as THREE.MeshBasicMaterial).color.setHex(
        b.overdrive ? 0xf6e29c : 0x00e6ff,
      );
    }

    // Sync instanced 3D ice shards
    const shardCount = Math.min(MAX_ICE_SHARDS, sim.m3Shards.length);
    for (let i = 0; i < shardCount; i += 1) {
      const s = sim.m3Shards[i];
      if (!s) continue;
      const t = clamp(s.life / s.maxLife, 0, 1);
      const sc = s.size * (0.45 + 0.55 * t);
      this.mannShardDummy.position.set(s.x, s.y, s.z);
      this.mannShardDummy.rotation.set(s.rx, s.ry, s.rz);
      this.mannShardDummy.scale.set(sc, sc, sc);
      this.mannShardDummy.updateMatrix();
      this.mannShardInstanced.setMatrixAt(i, this.mannShardDummy.matrix);
      this.mannShardColor.setHex(s.color);
      this.mannShardInstanced.setColorAt(i, this.mannShardColor);
    }
    this.mannShardInstanced.count = shardCount;
    this.mannShardInstanced.instanceMatrix.needsUpdate = true;
    if (this.mannShardInstanced.instanceColor) {
      this.mannShardInstanced.instanceColor.needsUpdate = true;
    }

    // Camera behind dorsal turret + cinematic sweep on win
    const shake = sim.shake * 0.16;
    const sweepAngle = cineT * 0.95;
    const camX = Math.sin(sweepAngle) * 6.5 + Math.sin(sim.time * 43) * shake;
    const camY = lerp(3.45, 4.4, cineT) + Math.cos(sim.time * 39) * shake;
    const camZ = Math.cos(sweepAngle) * 6.4;
    this.camMann.position.set(camX, camY, camZ);
    this.camMann.lookAt(sim.m3TurretYaw * 2.2 * (1 - cineT), lerp(4.1, 2.0, cineT), lerp(-9.5, 0, cineT));

    syncParticlePool(this.mannParticles, sim.particles, profile.particleScale);
  }

  private renderSlingshot(sim: SimState, profile: QualityProfile): void {
    const cineT =
      sim.phase === 'winning'
        ? smoothstep(0, 1, sim.cinematicTimer / Math.max(0.1, sim.cinematicDuration))
        : 0;

    {
      const cp = this.camSlingshot.position;
      const elev = Math.asin(clamp(cp.y / Math.max(0.01, cp.length()), 0.1, 0.99));
      this.slingBh.update(this.camSlingshot, sim.time, Math.sin(elev), profile.tier);
    }

    const launch = getSlingshotLaunchPoint(sim.level);
    this.slingLaunchRing.position.set(launch.x, evalGravityWellY(launch.x, launch.z) + 0.08, launch.z);

    // Trajectory prediction preview when aiming
    if (sim.m4SubState === 'aiming' && sim.phase !== 'winning') {
      const preview = computeSlingshotPreview(sim.level, sim.m4AngleDeg, sim.m4Power);
      this.slingPreviewMat.color.setHex(preview.hitsHorizon ? 0xef4444 : 0x00e6ff);
      const pts = preview.points;
      const step = Math.max(1, Math.floor(pts.length / MAX_PREVIEW_SEGMENTS));
      let count = 0;
      for (let i = 0; i < pts.length && count < MAX_PREVIEW_SEGMENTS; i += step) {
        const pt = pts[i];
        if (!pt) continue;
        const fade = 1 - (i / Math.max(1, pts.length)) * 0.55;
        this.slingPreviewDummy.position.set(pt.x, pt.y, pt.z);
        this.slingPreviewDummy.scale.setScalar(fade);
        this.slingPreviewDummy.updateMatrix();
        this.slingPreviewMesh.setMatrixAt(count, this.slingPreviewDummy.matrix);
        count += 1;
      }
      this.slingPreviewMesh.count = count;
      this.slingPreviewMesh.instanceMatrix.needsUpdate = true;
      this.slingPreviewMesh.visible = true;
    } else {
      this.slingPreviewMesh.visible = false;
    }

    // Update glowing 3D ribbon trail (Doppler gold -> cyan near horizon)
    const trailLen = Math.min(MAX_TRAIL_POINTS, sim.m4Trail.length);
    if (trailLen >= 2) {
      const posArr = this.slingTrailPosAttr.array as Float32Array;
      const colArr = this.slingTrailColAttr.array as Float32Array;
      const colGold = new THREE.Color(0xf6e29c);
      const colCyan = new THREE.Color(0x00e6ff);
      const colTmp = new THREE.Color();

      for (let i = 0; i < trailLen; i += 1) {
        const curr = sim.m4Trail[i];
        if (!curr) continue;
        const next = sim.m4Trail[Math.min(trailLen - 1, i + 1)] ?? curr;
        const prev = sim.m4Trail[Math.max(0, i - 1)] ?? curr;
        const tx = next.x - prev.x;
        const tz = next.z - prev.z;
        const len = Math.max(0.0001, Math.hypot(tx, tz));
        const nx = -tz / len;
        const nz = tx / len;

        const prog = i / Math.max(1, trailLen - 1);
        const halfW = 0.04 + prog * 0.14;
        const baseIdx = i * 6;
        posArr[baseIdx] = curr.x + nx * halfW;
        posArr[baseIdx + 1] = curr.y;
        posArr[baseIdx + 2] = curr.z + nz * halfW;
        posArr[baseIdx + 3] = curr.x - nx * halfW;
        posArr[baseIdx + 4] = curr.y;
        posArr[baseIdx + 5] = curr.z - nz * halfW;

        const rDist = Math.hypot(curr.x, curr.z);
        const blueShift = clamp(1 - (rDist - SLINGSHOT_HORIZON_R) / (SLINGSHOT_HORIZON_R * 2.2), 0, 1);
        colTmp.copy(colGold).lerp(colCyan, blueShift).multiplyScalar(0.25 + 0.75 * prog);

        colArr[baseIdx] = colTmp.r;
        colArr[baseIdx + 1] = colTmp.g;
        colArr[baseIdx + 2] = colTmp.b;
        colArr[baseIdx + 3] = colTmp.r;
        colArr[baseIdx + 4] = colTmp.g;
        colArr[baseIdx + 5] = colTmp.b;
      }
      this.slingTrailPosAttr.needsUpdate = true;
      this.slingTrailColAttr.needsUpdate = true;
      this.slingTrailGeo.setDrawRange(0, (trailLen - 1) * 6);
      this.slingTrailMesh.visible = true;
    } else {
      this.slingTrailMesh.visible = false;
    }

    // Sync 3D scientific buoys
    while (this.slingBuoys.length < sim.m4Buoys.length) {
      const bGroup = new THREE.Group();
      const outerMat = new THREE.MeshBasicMaterial({ color: 0x00e6ff });
      const innerMat = new THREE.MeshBasicMaterial({ color: 0xf6e29c });
      const coreMat = new THREE.MeshStandardMaterial({
        color: 0x00e6ff,
        emissive: 0x00e6ff,
        emissiveIntensity: 0.75,
        metalness: 0.6,
        roughness: 0.25,
      });

      const outerRing = new THREE.Mesh(new THREE.TorusGeometry(0.65, 0.045, 8, 24), outerMat);
      const innerRing = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.035, 8, 20), innerMat);
      const coreMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), coreMat);
      bGroup.add(outerRing, innerRing, coreMesh);
      this.slingBuoysGroup.add(bGroup);
      this.slingBuoys.push({ group: bGroup, outerRing, innerRing, coreMesh, outerMat, innerMat, coreMat });
    }
    for (let i = 0; i < this.slingBuoys.length; i += 1) {
      const bv = this.slingBuoys[i];
      const bData = sim.m4Buoys[i];
      if (!bv) continue;
      if (!bData) {
        bv.group.visible = false;
        continue;
      }
      bv.group.visible = true;
      const by = evalGravityWellY(bData.rx, bData.rz) + 0.35 + Math.sin(sim.time * 3.2 + i) * 0.14;
      bv.group.position.set(bData.rx, by, bData.rz);
      bv.outerRing.rotation.x = sim.time * 1.4 + i;
      bv.outerRing.rotation.y = sim.time * 1.1;
      bv.innerRing.rotation.y = -sim.time * 1.9;
      bv.coreMesh.rotation.y = sim.time * 2.2;

      if (bData.collected) {
        bv.outerMat.color.setHex(0x10b981);
        bv.innerMat.color.setHex(0xa7f3d0);
        bv.coreMat.color.setHex(0x10b981);
        bv.coreMat.emissive.setHex(0x10b981);
        bv.group.scale.setScalar(0.76);
      } else {
        bv.outerMat.color.setHex(0x00e6ff);
        bv.innerMat.color.setHex(0xf6e29c);
        bv.coreMat.color.setHex(0xf6e29c);
        bv.coreMat.emissive.setHex(0x00e6ff);
        bv.group.scale.setScalar(1.0);
      }
    }

    // Position & orient Deep Space Probe
    this.slingProbe.root.position.set(sim.m4ProbeX, sim.m4ProbeY, sim.m4ProbeZ);
    const yawAng =
      sim.m4SubState === 'aiming'
        ? -(sim.m4AngleDeg * Math.PI) / 180
        : -Math.atan2(sim.m4ProbeVz, sim.m4ProbeVx);
    this.slingProbe.root.rotation.set(0, yawAng, 0);
    const thrusting = sim.m4SubState === 'flying' || sim.phase === 'winning';
    this.slingProbe.plume.visible = thrusting;
    if (thrusting) {
      this.slingProbe.plume.scale.set(0.9 + 0.25 * Math.sin(sim.time * 42), 1, 1);
    }
    this.slingProbeLight.position.set(sim.m4ProbeX, sim.m4ProbeY + 0.5, sim.m4ProbeZ);
    this.slingProbeLight.intensity = profile.enablePostGlow && thrusting ? 3.5 : 0;

    // Angled 3D camera overlooking Gargantua + orbital gravity well + winning chase orbit
    const aspectPullback = clamp(1.32 / Math.max(0.75, this.camSlingshot.aspect), 1.0, 1.38);
    const shake = sim.shake * 0.2;
    const camX = lerp(0.2, sim.m4ProbeX * 0.35 + 4.5, cineT) + Math.sin(sim.time * 38) * shake;
    const camY = lerp(17.2 * aspectPullback, 8.2, cineT) + Math.cos(sim.time * 34) * shake;
    const camZ = lerp(16.0 * aspectPullback, 13.8, cineT);
    this.camSlingshot.position.set(camX, camY, camZ);
    this.camSlingshot.lookAt(lerp(0.4, sim.m4ProbeX * 0.25, cineT), -0.3, 0);

    syncParticlePool(this.slingParticles, sim.particles, profile.particleScale);
  }

  private disposeObject3D(obj: THREE.Object3D): void {
    obj.traverse((node) => {
      if (node instanceof THREE.Mesh || node instanceof THREE.Points || node instanceof THREE.LineSegments) {
        node.geometry.dispose();
        const mat = node.material;
        if (Array.isArray(mat)) {
          for (const m of mat) {
            m.dispose();
          }
        } else {
          mat.dispose();
        }
      }
    });
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.disposeObject3D(this.sceneDocking);
    this.disposeObject3D(this.sceneMiller);
    this.disposeObject3D(this.sceneMann);
    this.disposeObject3D(this.sceneSlingshot);
    this.millerItemMap.clear();
    this.mannBlockMap.clear();
    this.envRt.dispose();
    this.renderer.dispose();
  }
}
