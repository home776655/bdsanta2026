/* GLSL for ASRC Buffer Surfer: sky, ocean (face + lip), cyan crest dots, particles. */

const COMMON = /* glsl */ `
#define PI 3.14159265
const float XC = -6.0;
const float FACE_END = 7.5;
const float LIP_RX = 5.5;
uniform float uHeight;
uniform float uChop;
uniform float uTime;
uniform float uScroll;
uniform float uCurl;
uniform float uOct;
const vec3 SUN = vec3(0.0985, 0.0739, 0.9924);

float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i), b = hash21(i + vec2(1.0, 0.0)), c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p){
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) {
    if (float(i) >= uOct) break;
    s += a * vnoise(p); p = p * 2.03 + 7.1; a *= 0.5;
  }
  return s;
}
float lenMod(float z){ return 1.0 + 0.07 * sin(z * 0.09 + 1.0) + 0.04 * sin(z * 0.23); }
float faceH(float x, float z){
  float h;
  if (x >= FACE_END) h = 0.0;
  else if (x <= XC) { float b = clamp((XC - x) / 14.0, 0.0, 1.0); h = 1.0 - b * b * (3.0 - 2.0 * b); }
  else { float t = (x - XC) / (FACE_END - XC); h = pow(1.0 - t, 1.55); }
  return h * uHeight * lenMod(z);
}
float ripple(vec2 p, float t){
  float h = 0.0;
  h += 0.10 * sin(dot(p, vec2(0.90, 0.42)) * 2.0 + t * 1.3);
  h += 0.07 * sin(dot(p, vec2(0.55, -0.83)) * 3.1 + t * 1.9 + 1.7);
  h += 0.05 * sin(dot(p, vec2(-0.28, 0.96)) * 4.6 + t * 2.3 + 0.4);
  h += 0.03 * sin(dot(p, vec2(0.10, 0.99)) * 7.3 + t * 3.1);
  return h;
}
float oceanH(vec2 xz){
  float z = xz.y + uScroll;
  float base = faceH(xz.x, z);
  float k = base / max(uHeight, 0.001);
  float mask = 1.0 - 0.5 * smoothstep(0.55, 1.0, k);
  return base + ripple(vec2(xz.x, z), uTime) * (0.55 + 1.5 * uChop) * mask;
}
vec3 skyCol(vec3 d){
  float h = clamp(d.y, -0.2, 1.0);
  vec3 horizon = vec3(1.0, 0.56, 0.20);
  vec3 mid = vec3(0.50, 0.27, 0.40);
  vec3 top = vec3(0.025, 0.055, 0.15);
  vec3 c = mix(horizon, mid, smoothstep(0.0, 0.20, h));
  c = mix(c, top, smoothstep(0.14, 0.75, h));
  float sd = dot(d, SUN);
  c = mix(c, vec3(1.0, 0.78, 0.52), exp(-max(d.y, 0.0) * 14.0) * 0.38); // horizon haze
  c += vec3(1.0, 0.62, 0.22) * pow(max(sd, 0.0), 18.0) * 0.55;
  c += vec3(1.0, 0.80, 0.40) * pow(max(sd, 0.0), 220.0) * 1.1;
  c = mix(c, vec3(1.0, 0.86, 0.50), smoothstep(0.99935, 0.99975, sd));
  // god rays: sun streaks fanning out through the haze
  {
    vec3 tq = d - SUN * sd;
    float ang = atan(tq.y, tq.x);
    float ray = vnoise(vec2(ang * 9.0, uTime * 0.04)) * 0.65 + vnoise(vec2(ang * 23.0 + 4.0, -uTime * 0.03)) * 0.35;
    c += vec3(1.0, 0.72, 0.38) * smoothstep(0.2, 1.0, ray) * pow(max(sd, 0.0), 9.0) * 0.14 * (0.5 + 0.5 * smoothstep(-0.05, 0.25, d.y));
  }
  if (uOct > 1.5 && d.y > 0.01) {
    vec2 q = vec2(d.x / (d.y + 0.16) * 1.6, d.y * 7.0 + uTime * 0.012);
    float cl = fbm(q * vec2(1.0, 2.4));
    cl = smoothstep(0.42, 0.95, cl) * smoothstep(0.0, 0.10, d.y) * (1.0 - smoothstep(0.30, 0.55, d.y));
    vec3 clc = mix(vec3(0.95, 0.48, 0.28), vec3(0.28, 0.18, 0.36), smoothstep(0.02, 0.25, d.y));
    c = mix(c, clc, cl * 0.6);
    c += vec3(1.0, 0.7, 0.35) * cl * pow(max(sd, 0.0), 6.0) * 0.45; // sun-lit cloud edges
  }
  if (d.y > 0.22) {
    vec2 g = d.xz / (d.y + 0.3) * 38.0;
    vec2 gi = floor(g);
    vec2 gf = fract(g) - 0.5 - (vec2(hash21(gi + 3.1), hash21(gi + 9.7)) - 0.5) * 0.6;
    float s = step(0.975, hash21(gi)) * (1.0 - smoothstep(0.02, 0.09, length(gf)));
    c += vec3(0.8, 0.9, 1.0) * s * smoothstep(0.22, 0.6, d.y) * 0.6;
  }
  return c;
}
`;

export const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main(){
  vDir = position;
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * p;
  gl_Position.z = gl_Position.w * 0.9999;
}
`;

export const SKY_FRAG = /* glsl */ `
${COMMON}
varying vec3 vDir;
float ridge(float a, float seed, float amp){
  float h = vnoise(vec2(a * 3.0 + seed, seed)) * 0.6 + vnoise(vec2(a * 9.0 + seed * 2.0, 1.0)) * 0.3 + vnoise(vec2(a * 27.0, seed)) * 0.1;
  return smoothstep(0.50, 0.78, h) * amp;
}
void main(){
  vec3 d = normalize(vDir);
  vec3 c = skyCol(d);
  // distant coastline and islands (two hazy layers, slow parallax with the scroll), seen against the sun
  if (d.y > -0.002 && d.y < 0.20) {
    float az = atan(d.x, d.z);
    float far = ridge(az * 1.7 + uScroll * 0.00006, 3.0, 0.050);
    float near = ridge(az * 1.2 + 2.0 + uScroll * 0.00012, 8.0, 0.034);
    vec3 hz = skyCol(normalize(vec3(d.x, 0.02, d.z)));
    float mf = smoothstep(0.0, 0.5, d.x + 0.9); // keep the sun gap clear
    if (d.y < far * mf) c = mix(c, mix(vec3(0.30, 0.24, 0.36), hz, 0.55), 0.9);
    if (d.y < near * mf) c = mix(c, mix(vec3(0.10, 0.12, 0.20), hz, 0.35), 0.95);
  }
  gl_FragColor = vec4(c, 1.0);
}
`;

const OCEAN_FRAG_BODY = /* glsl */ `
uniform vec3 uSurf; // surfer x, y, lateral velocity
uniform float uLock;
uniform float uWake;
uniform vec3 uPocket; // x-min, x-max of the green pocket, glow amount
varying vec3 vWP;
varying vec3 vN;
varying vec2 vP;
varying float vK;
varying float vLip;

vec3 shade(vec3 N, vec3 wp, float k, vec2 P, float lip, bool front){
  vec3 V = normalize(cameraPosition - wp);
  vec2 mp = P * vec2(2.6, 1.4) + vec2(uTime * 0.25, 0.0);
  float n1 = vnoise(mp) - 0.5, n2 = vnoise(mp * 2.3 + 11.0) - 0.5;
  N = normalize(N + vec3(n1, 0.0, n2) * 0.09 * (0.5 + uChop));
  N = normalize(mix(N, vec3(0.0, 1.0, 0.0), smoothstep(22.0, 75.0, length(cameraPosition - wp)) * 0.85 * (1.0 - smoothstep(0.3, 0.8, k)))); // calm the far ripples (no aliasing)
  if (dot(N, V) < 0.0) N = -N;
  float ndv = max(dot(N, V), 0.0);
  float fres = 0.03 + 0.97 * pow(1.0 - ndv, 4.0);
  vec3 R = reflect(-V, N);
  R.y = abs(R.y);
  vec3 refl = skyCol(normalize(R));
  vec3 deep = vec3(0.012, 0.055, 0.12);
  vec3 teal = vec3(0.04, 0.36, 0.44);
  deep = mix(deep, vec3(0.03, 0.12, 0.17), smoothstep(0.0, 0.5, k) * 0.6); // colour depth: greener where the face thins
  float thin = smoothstep(0.30, 1.0, k);
  float back = pow(max(dot(-V, SUN), 0.0), 2.0);
  vec3 body = mix(deep, teal, clamp(thin * 0.75 + 0.06 + lip * 0.55, 0.0, 1.0));
  body += vec3(0.30, 0.78, 0.55) * thin * back * 0.38; // sunlight through the thin water
  body += vec3(1.0, 0.62, 0.20) * thin * back * 0.10;
  body = mix(body, body * vec3(1.15, 1.05, 0.9) + vec3(0.12, 0.10, 0.03), uLock * 0.35 * thin);
  vec3 col = mix(body, refl, clamp(fres, 0.0, 1.0));
  vec3 Hh = normalize(SUN + V);
  float nh = max(dot(N, Hh), 0.0);
  // soft sun path instead of noisy glitter: broad warm lobe + a gentle, smooth sparkle
  float glint = pow(nh, 220.0) * 1.6 + pow(nh, 30.0) * 0.17;
  float spark = 0.75 + 0.35 * vnoise(P * 1.6 + uTime * 0.3);
  col += vec3(1.0, 0.76, 0.38) * glint * spark * (1.0 - 0.6 * step(k, 0.04));
  // foam: crest, ripple tops, surfer wake
  float fn = fbm(P * vec2(1.7, 1.1) + vec2(0.0, -uTime * 0.2));
  float crest = smoothstep(0.80, 0.97, k) * smoothstep(0.30, 0.72, fn + 0.18);
  float streak = smoothstep(0.55, 0.9, k) * smoothstep(0.62, 0.86, fbm(vec2(P.x * 1.4, P.y * 0.12))) * 0.55;
  float foam = max(crest, streak);
  foam = max(foam, lip * smoothstep(0.50, 1.0, fn + 0.45) * 0.95);
  // whitewater where the lip lands on the face: streaky, flowing down the wave
  float ww = smoothstep(0.52, 0.74, k) * (1.0 - smoothstep(0.84, 0.97, k));
  float wf = fbm(vec2(P.x * 0.8 - uTime * 1.1, P.y * 0.55 + P.x * 0.2));
  foam = max(foam, ww * smoothstep(0.50, 0.78, wf) * (0.55 + 0.35 * uLock));
  // thick foam line on the very crest
  foam = max(foam, smoothstep(0.93, 0.995, k) * (0.6 + 0.4 * fn));
  foam = max(foam, smoothstep(0.55, 0.9, fn) * uChop * (1.0 - smoothstep(0.0, 0.35, k)) * 0.28);
  float dz = wp.z; // surfer is at z = 0
  if (dz < 0.6 && dz > -16.0) {
    float cx = uSurf.x + uSurf.z * (-dz) * 0.10;
    float wdt = 0.16 + 0.04 * (-dz);
    float tr = (1.0 - smoothstep(wdt * 0.25, wdt, abs(wp.x - cx))) * smoothstep(-16.0, -1.0, dz) * (1.0 - smoothstep(-0.4, 0.6, dz));
    float breakup = smoothstep(0.30, 0.65, fbm(vec2(wp.x * 3.0, (wp.z + uScroll) * 1.6)) + 0.1);
    foam = max(foam, tr * breakup * uWake);
  }
  // subsurface-like turquoise glow of the thin curl when the sun is behind it
  float sss = lip * pow(max(dot(-V, SUN), 0.0), 1.5) * (1.0 - foam) * (0.55 + 0.7 * uLock);
  col += vec3(0.10, 0.72, 0.62) * sss * (0.55 + 0.4 * (1.0 - smoothstep(0.0, 0.7, lip)));
  col += vec3(0.02, 0.35, 0.32) * lip * (1.0 - foam) * 0.3;
  vec3 foamCol = vec3(0.94, 0.97, 1.0) * (0.62 + 0.38 * nh) + vec3(0.12, 0.07, 0.0) * back;
  col = mix(col, foamCol, clamp(foam, 0.0, 1.0));
  float dist = length(cameraPosition - wp);
  // distant swell lines: long soft bands, only far away where the small ripples vanish
  float sw = sin(P.y * 0.16 + P.x * 0.03 + uTime * 0.5) * 0.5 + 0.5;
  sw *= 0.5 + 0.5 * sin(P.y * 0.047 + 1.3 + P.x * 0.05);
  float swF = smoothstep(30.0, 75.0, dist) * (1.0 - smoothstep(0.0, 0.35, k));
  col = mix(col, col * vec3(0.7, 0.8, 0.95), (1.0 - sw) * swF * 0.45);
  col += vec3(1.0, 0.7, 0.4) * pow(sw, 4.0) * swF * 0.10;
  // PLL BOOST pocket: glowing lane on the water + bright edge lines
  if (uPocket.z > 0.001 && lip < 0.01 && k > 0.02) {
    float lane = smoothstep(uPocket.x - 0.35, uPocket.x + 0.15, wp.x) * (1.0 - smoothstep(uPocket.y - 0.15, uPocket.y + 0.35, wp.x));
    float edgeL = exp(-pow((wp.x - uPocket.x) * 3.2, 2.0)) + exp(-pow((wp.x - uPocket.y) * 3.2, 2.0));
    float zf = (1.0 - smoothstep(6.0, 70.0, wp.z)) * smoothstep(-6.0, 0.0, wp.z);
    float pulse = 0.75 + 0.25 * sin(uTime * 4.0 - wp.z * 0.25);
    col += (vec3(1.0, 0.78, 0.22) * lane * 0.30 + vec3(1.0, 0.92, 0.5) * edgeL * 0.35) * uPocket.z * zf * pulse;
  }
  float fog = 1.0 - exp(-pow(dist * 0.0150, 1.45)); // soft cinematic haze
  vec3 hz = skyCol(normalize(vec3(-V.x, 0.03, -V.z)));
  col = mix(col, hz, clamp(fog, 0.0, 1.0));
  return col;
}
`;

export const OCEAN_VERT = /* glsl */ `
${COMMON}
varying vec3 vWP;
varying vec3 vN;
varying vec2 vP;
varying float vK;
varying float vLip;
void main(){
  vec2 xz = position.xz;
  float e = 0.14;
  float h = oceanH(xz);
  float hx = oceanH(xz + vec2(e, 0.0));
  float hz = oceanH(xz + vec2(0.0, e));
  vec3 p = vec3(xz.x, h, xz.y);
  vN = normalize(vec3(-(hx - h) / e, 1.0, -(hz - h) / e));
  vWP = p;
  vP = vec2(xz.x, xz.y + uScroll);
  vK = clamp(faceH(xz.x, xz.y + uScroll) / max(uHeight, 0.001), 0.0, 1.0);
  vLip = 0.0;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

export const OCEAN_FRAG = /* glsl */ `
${COMMON}
${OCEAN_FRAG_BODY}
void main(){
  gl_FragColor = vec4(shade(normalize(vN), vWP, vK, vP, 0.0, true), 1.0);
}
`;

export const LIP_VERT = /* glsl */ `
${COMMON}
varying vec3 vWP;
varying vec3 vN;
varying vec2 vP;
varying float vK;
varying float vLip;
void main(){
  float s = position.x;
  float z = position.z;
  float zs = z + uScroll;
  float wob = 1.0 + 0.10 * sin(zs * 0.31 + 0.7) + 0.06 * sin(zs * 0.77);
  float curl = uCurl * wob;
  float Hh = uHeight * lenMod(zs);
  float Ry = 0.50 * Hh;
  float th = PI - s * curl;
  float rx = LIP_RX * (0.9 + 0.1 * wob);
  vec3 p = vec3(XC + rx * (1.0 + cos(th)), Hh + Ry * sin(th) + 0.2 * (1.0 - s) * sin(zs * 0.6), z);
  vec3 n = normalize(vec3(cos(th) * Ry, sin(th) * rx, 0.0));
  vN = n;
  vWP = p;
  vP = vec2(p.x + s * 3.0, zs);
  vK = 1.0;
  vLip = s;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

export const LIP_FRAG = /* glsl */ `
${COMMON}
${OCEAN_FRAG_BODY}
void main(){
  float tip = smoothstep(0.70, 1.0, vLip);
  float root = 1.0 - smoothstep(0.0, 0.10, vLip);
  vec3 c = shade(normalize(vN), vWP, 0.9, vP, max(tip, root), true);
  gl_FragColor = vec4(c, 1.0);
}
`;

export const DOTS_VERT = /* glsl */ `
${COMMON}
attribute float aIdx;
varying float vTw;
uniform float uPx;
void main(){
  float LEN = 130.0;
  float z0 = aIdx * 0.8;
  float z = mod(z0 - uScroll, LEN) - 8.0;
  float zs = z + uScroll;
  float s = fract(aIdx * 0.61803);
  float curl = uCurl * (1.0 + 0.10 * sin(zs * 0.31 + 0.7) + 0.06 * sin(zs * 0.77));
  float Hh = uHeight * lenMod(zs);
  float th = PI - s * curl;
  float Ry = 0.50 * Hh;
  vec3 p = vec3(XC + LIP_RX * (1.0 + cos(th)), Hh + Ry * sin(th) + 0.08, z);
  vec3 q = (viewMatrix * vec4(p, 1.0)).xyz;
  float tw = 0.5 + 0.5 * sin(uTime * 3.0 + aIdx * 1.7);
  vTw = 0.35 + 0.65 * tw;
  gl_Position = projectionMatrix * vec4(q, 1.0);
  gl_PointSize = clamp(uPx * (0.55 + 0.9 * tw) * 7.0 / max(-q.z, 1.0) * 6.0, 1.5, 12.0);
}
`;

export const DOTS_FRAG = /* glsl */ `
varying float vTw;
void main(){
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  float a = 1.0 - smoothstep(0.0, 0.5, d);
  gl_FragColor = vec4(vec3(0.0, 0.9, 1.0) * (0.6 + vTw), a * vTw);
}
`;

export const PART_VERT = /* glsl */ `
attribute float aSize;
attribute vec4 aCol;
uniform float uPx;
varying vec4 vCol;
void main(){
  vCol = aCol;
  vec4 q = viewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * q;
  gl_PointSize = clamp(aSize * uPx * 18.0 / max(-q.z, 1.0), 0.0, 40.0);
}
`;

export const PART_FRAG = /* glsl */ `
varying vec4 vCol;
void main(){
  float d = length(gl_PointCoord - 0.5);
  float a = 1.0 - smoothstep(0.05, 0.5, d);
  gl_FragColor = vec4(vCol.rgb, vCol.a * a);
}
`;
