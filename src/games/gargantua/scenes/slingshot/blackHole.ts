import * as THREE from 'three';
import type { QualityProfile } from '../../../../utils/adaptiveQuality';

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
  uniform float uWarp;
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
    float temp = pow(uRin / max(R, 0.01), 0.55);
    float omega = 2.4 / pow(max(R, 0.5), 1.5);
    float aa = a + uTime * omega;
    vec2 q = vec2(cos(aa), sin(aa)) * (R * 1.9) + vec2(R * 0.6, 0.0);
    float n = fbm(q);
    float rings = 0.5 + 0.5 * sin(R * 31.0 + n * 7.0 - uTime * 0.8);
    float streak = noise(vec2(R * 70.0, cos(aa) * 1.3 + sin(aa) * 2.1 + R * 3.0));
    float streak2 = noise(vec2(R * 150.0 + 11.0, cos(aa * 2.0) * 1.7 - sin(aa) * 1.1));
    float fine = 0.35 + 1.05 * streak * (0.55 + 0.9 * streak2);
    float dens = (0.16 + 1.25 * n * n * (0.45 + 0.55 * rings)) * fine * 1.25;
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
    float e = temp * 1.9 * dens * edgeIn * edgeOut * beam * grav;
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
      float sa = uTime * 0.012;
      ps = vec2(cos(sa) * ps.x - sin(sa) * ps.y, sin(sa) * ps.x + cos(sa) * ps.y) + vec2(uTime * 0.02, 0.0);
      float st = starLayer(ps + vec2(3.1, 1.7), 2.6, 0.9) + 0.7 * starLayer(ps * 1.7 + vec2(8.3, 4.1), 3.3, 0.93);
      float fade = 1.0 - smoothstep(uExt * 0.45, uExt * 0.92, r);
      float mag = 1.0 + 2.2 * exp(-(r - 1.0) * 2.2);
      light += vec3(0.85, 0.92, 1.0) * st * fade * mag * 0.9;
    }

    // far side of the disk lensed over (and under) the shadow
    {
      float rl = 1.0 + (r - 1.0) * 3.2;
      if (r > 1.0 && rl >= uRin && rl <= uRout) {
        float up = p.y / r;
        float w = mix(0.45, 1.0, smoothstep(-0.35, 0.85, up)) * mix(1.0, 0.7, s);
        float dop = (-p.x / r) * (1.0 - 0.35 * s);
        float a = atan(p.y, p.x);
        light += diskLight(rl, a, dop) * w * 1.5;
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
    light += vec3(1.0, 0.93, 0.8) * ring * ringBeam * outside * (1.0 + 0.6 * uWarp);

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
    rgb *= 1.0 + 0.35 * uWarp;
    rgb = rgb / (1.0 + 0.35 * rgb);
    gl_FragColor = vec4(rgb, clamp(aOut, 0.0, 1.0));
  }
`;

export class BlackHoleBillboard {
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
        uWarp: { value: 0 },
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
  public update(camera: THREE.Camera, time: number, tilt: number, tier: QualityProfile['tier'], warp = 0): void {
    this.mesh.quaternion.copy(camera.quaternion);
    const u = this.mat.uniforms;
    (u['uTime'] as { value: number }).value = time;
    (u['uTilt'] as { value: number }).value = tilt;
    (u['uOct'] as { value: number }).value = tier === 'high' ? 4 : tier === 'med' ? 3 : 2;
    (u['uStars'] as { value: number }).value = tier === 'low' ? 0 : 1;
    (u['uWarp'] as { value: number }).value = warp;
  }
}
