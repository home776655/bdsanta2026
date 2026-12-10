/* Shared GLSL for Miller's planet: noise, and the overcast sky with moving clouds and a faint Gargantua.
 * The material that uses it must define FBM_OCT (octaves of cloud noise). */
export const NOISE_GLSL = /* glsl */ `
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float fbm(vec2 p) {
    float s = 0.0;
    float a = 0.5;
    for (int i = 0; i < FBM_OCT; i++) {
      s += a * vnoise(p);
      p = p * 2.03 + vec2(17.1, 9.7);
      a *= 0.5;
    }
    return s;
  }
`;

export const SKY_GLSL = /* glsl */ `
  const vec3 HORIZON_COL = vec3(0.47, 0.53, 0.58);
  const vec3 G_DIR = vec3(0.2, 0.26, -0.945);

  // Overcast sky of Miller: horizon haze, drifting cloud banks, Gargantua faint behind them.
  vec3 millerSky(vec3 d, float t) {
    d = normalize(d);
    float h = clamp(d.y, 0.0, 1.0);
    vec3 col = mix(HORIZON_COL, vec3(0.11, 0.16, 0.23), pow(h, 0.5));

    vec3 g = normalize(G_DIR);
    vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), g));
    vec3 u = cross(g, r);
    float dd = dot(d, g);
    vec2 q = vec2(dot(d, r), dot(d, u));
    float ang = length(q);
    float gMask = step(0.5, dd);
    float cs = cos(0.28);
    float sn = sin(0.28);
    vec2 qr = vec2(q.x * cs - q.y * sn, q.x * sn + q.y * cs);
    float ring = exp(-pow((ang - 0.07) / 0.009, 2.0));
    float disk = exp(-(pow(qr.x / 0.2, 2.0) + pow(qr.y / 0.010, 2.0)));
    float glow = exp(-ang * ang / 0.03);
    vec3 gCol = vec3(1.0, 0.86, 0.72);
    float shadow = smoothstep(0.07, 0.045, ang);

    vec2 cuv = d.xz / (h + 0.2) * 0.55 + vec2(t * 0.045, t * 0.02);
    float c1 = fbm(cuv * 1.3);
    float c2 = fbm(cuv * 2.6 + vec2(4.0 - t * 0.03, 1.3));
    float dens = c1 * 0.75 + c2 * 0.35;
    float cov = smoothstep(0.38, 0.78, dens) * smoothstep(-0.02, 0.18, h);
    vec3 cloudDark = vec3(0.19, 0.24, 0.29);
    vec3 cloudLight = vec3(0.66, 0.72, 0.75);
    vec3 cloudCol = mix(cloudDark, cloudLight, smoothstep(0.3, 0.8, c2 + h * 0.25 + glow * 0.8));

    col *= 1.0 - shadow * gMask * 0.7;
    col += gCol * (ring * 1.1 + disk * 0.85 + glow * 0.16) * gMask * (1.0 - cov * 0.7);
    col = mix(col, cloudCol, cov * 0.88);
    col = mix(col, HORIZON_COL, 1.0 - smoothstep(0.0, 0.1, h));
    return col;
  }
`;
