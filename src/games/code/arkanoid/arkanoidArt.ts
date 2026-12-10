/* Pre-rendered sprites and the dynamic boss core of Prompt Arkanoid (canvas 2D, no assets). */
import type { BrickKind } from './arkanoidLogic';

const SPRITE_PAD = 5;

interface Palette {
  hi: string;
  mid: string;
  lo: string;
  edge: string;
  glass: boolean;
  label: string;
}

export const BRICK_PALETTE: Record<Exclude<BrickKind, 'Core'>, Palette> = {
  Allucinazione: { hi: '#FF8FA3', mid: '#E11D48', lo: '#6B0F2A', edge: '#FFD6DE', glass: true, label: 'ALLUC.' },
  Bias: { hi: '#FDE68A', mid: '#F59E0B', lo: '#7C3A06', edge: '#FFF3C4', glass: true, label: 'BIAS' },
  'Over-Hype': { hi: '#E4D8FA', mid: '#8A6CC8', lo: '#2F2260', edge: '#F3ECFF', glass: false, label: 'HYPE' },
  Token: { hi: '#B5F5FF', mid: '#22C7E8', lo: '#0B4A66', edge: '#E0FBFF', glass: true, label: 'TOKEN' },
};

export const BRICK_FX_COLOR: Record<BrickKind, string> = {
  Allucinazione: '#FB7185',
  Bias: '#FBBF24',
  'Over-Hype': '#B79CF0',
  Token: '#5EEAD4',
  Core: '#F0ABFC',
};

function mkCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}

function seeded(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function hashStr(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

export class SpriteCache {
  private map = new Map<string, HTMLCanvasElement>();
  scale = 1;
  setScale(s: number): void {
    if (Math.abs(s - this.scale) > 0.001) {
      this.scale = s;
      this.map.clear();
    }
  }
  clear(): void {
    this.map.clear();
  }
  get(key: string, make: () => HTMLCanvasElement): HTMLCanvasElement {
    let c = this.map.get(key);
    if (!c) {
      c = make();
      this.map.set(key, c);
    }
    return c;
  }
}

export const SPRITE_PADDING = SPRITE_PAD;

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** Brick tile: glass / metal body, bevel, specular, engraved label, cracks by stage (0..2). */
export function makeBrickSprite(
  kind: Exclude<BrickKind, 'Core'>,
  w: number,
  h: number,
  stage: number,
  scale: number,
): HTMLCanvasElement {
  const p = BRICK_PALETTE[kind];
  const c = mkCanvas((w + SPRITE_PAD * 2) * scale, (h + SPRITE_PAD * 2) * scale);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.scale(scale, scale);
  ctx.translate(SPRITE_PAD, SPRITE_PAD);
  const r = 3.5;

  // drop shadow
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = p.lo;
  rr(ctx, 0, 0, w, h, r);
  ctx.fill();
  ctx.restore();

  // body
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, p.hi);
  g.addColorStop(0.45, p.mid);
  g.addColorStop(1, p.lo);
  ctx.fillStyle = g;
  rr(ctx, 0, 0, w, h, r);
  ctx.fill();

  ctx.save();
  rr(ctx, 0, 0, w, h, r);
  ctx.clip();

  if (p.glass) {
    // inner refraction: darker core with a light rim, diagonal streak
    const ig = ctx.createRadialGradient(w * 0.5, h * 0.62, 1, w * 0.5, h * 0.62, w * 0.6);
    ig.addColorStop(0, 'rgba(255,255,255,0.20)');
    ig.addColorStop(1, 'rgba(0,0,0,0.18)');
    ctx.fillStyle = ig;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.moveTo(w * 0.18, h);
    ctx.lineTo(w * 0.34, 0);
    ctx.lineTo(w * 0.46, 0);
    ctx.lineTo(w * 0.30, h);
    ctx.closePath();
    ctx.fill();
  } else {
    // brushed metal
    const rnd = seeded(hashStr(`${kind}${w}${h}`));
    for (let y = 0.5; y < h; y += 0.8) {
      ctx.fillStyle = rnd() > 0.5 ? `rgba(255,255,255,${0.04 + rnd() * 0.10})` : `rgba(0,0,0,${0.05 + rnd() * 0.12})`;
      ctx.fillRect(0, y, w, 0.6);
    }
    // rivets
    for (const rx of [4, w - 4]) {
      const rg = ctx.createRadialGradient(rx - 0.6, h / 2 - 0.6, 0.2, rx, h / 2, 2.2);
      rg.addColorStop(0, '#FFFFFF');
      rg.addColorStop(1, '#3B2A66');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(rx, h / 2, 1.9, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // specular highlight on the upper half
  const sg = ctx.createLinearGradient(0, 0, 0, h * 0.5);
  sg.addColorStop(0, p.glass ? 'rgba(255,255,255,0.62)' : 'rgba(255,255,255,0.34)');
  sg.addColorStop(1, 'rgba(255,255,255,0.02)');
  ctx.fillStyle = sg;
  rr(ctx, 1.2, 1.0, w - 2.4, h * 0.46, r - 1);
  ctx.fill();
  ctx.restore();

  // bevel: light top-left edge, dark bottom-right edge
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, p.edge);
  bg.addColorStop(0.5, 'rgba(255,255,255,0.12)');
  bg.addColorStop(1, 'rgba(0,0,0,0.65)');
  ctx.strokeStyle = bg;
  ctx.lineWidth = 1;
  rr(ctx, 0.5, 0.5, w - 1, h - 1, r);
  ctx.stroke();

  // engraved label
  if (w >= 30) {
    ctx.font = '800 10px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const ty = h / 2 + 0.5;
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    ctx.fillText(p.label, w / 2, ty + 0.8);
    ctx.fillStyle = 'rgba(8,10,24,0.72)';
    ctx.fillText(p.label, w / 2, ty);
  }

  // cracks
  if (stage > 0) {
    const rnd = seeded(hashStr(`crack${kind}${w}${h}`));
    const drawCrack = (sx: number, sy: number, len: number, segs: number) => {
      const pts: Array<[number, number]> = [[sx, sy]];
      let x = sx;
      let y = sy;
      let ang = rnd() * Math.PI * 2;
      for (let i = 0; i < segs; i += 1) {
        ang += (rnd() - 0.5) * 1.6;
        x += Math.cos(ang) * len;
        y += Math.sin(ang) * len * 0.7;
        pts.push([Math.max(0, Math.min(w, x)), Math.max(0, Math.min(h, y))]);
      }
      for (const [off, col] of [
        [0.7, 'rgba(255,255,255,0.55)'],
        [0, 'rgba(5,5,15,0.9)'],
      ] as const) {
        ctx.strokeStyle = col;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py + off) : ctx.lineTo(px, py + off)));
        ctx.stroke();
      }
    };
    drawCrack(w * 0.5, h * 0.1, w * 0.1, 4);
    drawCrack(w * 0.5, h * 0.55, w * 0.09, 4);
    if (stage > 1) {
      drawCrack(w * 0.25, h * 0.4, w * 0.08, 3);
      drawCrack(w * 0.75, h * 0.35, w * 0.08, 3);
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      rr(ctx, 0, 0, w, h, r);
      ctx.fill();
    }
  }
  return c;
}

/** Brushed-metal bar with cyan edge light. */
export function makePaddleSprite(w: number, h: number, scale: number, label: string): HTMLCanvasElement {
  const pad = 9;
  const c = mkCanvas((w + pad * 2) * scale, (h + pad * 2) * scale);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.scale(scale, scale);
  ctx.translate(pad, pad);
  const r = h / 2.2;

  ctx.save();
  ctx.shadowColor = 'rgba(0,230,255,0.75)';
  ctx.shadowBlur = 9;
  ctx.fillStyle = '#22D3EE';
  rr(ctx, 0, h * 0.55, w, h * 0.45, r);
  ctx.fill();
  ctx.restore();

  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#E5EBF3');
  g.addColorStop(0.35, '#9AA8BC');
  g.addColorStop(0.7, '#475569');
  g.addColorStop(1, '#1B2536');
  ctx.fillStyle = g;
  rr(ctx, 0, 0, w, h - 1.5, r);
  ctx.fill();

  ctx.save();
  rr(ctx, 0, 0, w, h - 1.5, r);
  ctx.clip();
  const rnd = seeded(77);
  for (let y = 0.4; y < h; y += 0.7) {
    ctx.fillStyle = rnd() > 0.5 ? `rgba(255,255,255,${0.05 + rnd() * 0.12})` : `rgba(0,0,0,${0.05 + rnd() * 0.12})`;
    ctx.fillRect(0, y, w, 0.5);
  }
  const sg = ctx.createLinearGradient(0, 0, 0, h * 0.5);
  sg.addColorStop(0, 'rgba(255,255,255,0.65)');
  sg.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sg;
  ctx.fillRect(0, 0, w, h * 0.5);
  ctx.restore();

  // cyan edge light line + end lamps
  ctx.fillStyle = '#A5F3FC';
  rr(ctx, r * 0.8, h - 3, w - r * 1.6, 1.6, 0.8);
  ctx.fill();
  for (const x of [w * 0.1, w * 0.9]) {
    ctx.save();
    ctx.shadowColor = '#22D3EE';
    ctx.shadowBlur = 6;
    ctx.fillStyle = '#E0FBFF';
    ctx.beginPath();
    ctx.arc(x, h * 0.5, 1.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.font = '800 10px "JetBrains Mono", ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.fillText(label, w / 2, h * 0.48 + 0.8);
  ctx.fillStyle = 'rgba(10,16,30,0.82)';
  ctx.fillText(label, w / 2, h * 0.48);
  return c;
}

/** Glowing energy orb: soft halo, hot white core, tinted body, specular dot and a thin rim light. */
export function makeBallSprite(r: number, golden: boolean, scale: number): HTMLCanvasElement {
  const size = r * 8;
  const c = mkCanvas(size * scale, size * scale);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.scale(scale, scale);
  const m = size / 2;
  const tint = golden ? '255,176,40' : '90,210,255';
  const halo = ctx.createRadialGradient(m, m, r * 0.4, m, m, m);
  halo.addColorStop(0, `rgba(${tint},0.75)`);
  halo.addColorStop(0.3, `rgba(${tint},0.28)`);
  halo.addColorStop(1, `rgba(${tint},0)`);
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);
  const body = ctx.createRadialGradient(m - r * 0.3, m - r * 0.35, r * 0.05, m, m, r);
  body.addColorStop(0, '#FFFFFF');
  body.addColorStop(0.4, golden ? '#FFF0B8' : '#E6FAFF');
  body.addColorStop(0.8, golden ? '#F3A81C' : '#4CC9F0');
  body.addColorStop(1, golden ? '#B86A06' : '#1D6FB8');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(m, m, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = golden ? 'rgba(255,230,150,0.8)' : 'rgba(190,240,255,0.8)';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.arc(m, m, r - 0.4, Math.PI * 0.1, Math.PI * 0.9);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath();
  ctx.ellipse(m - r * 0.35, m - r * 0.42, r * 0.28, r * 0.17, -0.6, 0, Math.PI * 2);
  ctx.fill();
  return c;
}

/** Soft round bokeh disc with a bright rim, for the parallax layer. */
export function makeBokehSprite(r: number, rgb: string, scale: number): HTMLCanvasElement {
  const size = r * 2 + 2;
  const c = mkCanvas(size * scale, size * scale);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.scale(scale, scale);
  const m = size / 2;
  const g = ctx.createRadialGradient(m, m, r * 0.1, m, m, r);
  g.addColorStop(0, `rgba(${rgb},0.10)`);
  g.addColorStop(0.78, `rgba(${rgb},0.16)`);
  g.addColorStop(0.92, `rgba(${rgb},0.34)`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(m, m, r, 0, Math.PI * 2);
  ctx.fill();
  return c;
}

/** Wide soft light pool (paddle glow on the floor, impact flares). */
export function makeLightSprite(w: number, h: number, rgb: string, scale: number): HTMLCanvasElement {
  const c = mkCanvas(w * scale, h * scale);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.scale(scale, scale);
  ctx.translate(w / 2, h / 2);
  ctx.scale(1, h / w);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, w / 2);
  g.addColorStop(0, `rgba(${rgb},0.55)`);
  g.addColorStop(0.5, `rgba(${rgb},0.16)`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(-w / 2, -w / 2, w, w);
  return c;
}

/** Power-up capsule: glossy glass pill with a glowing core and the engraved label. */
export function makeCapsuleSprite(w: number, h: number, color: string, label: string, scale: number): HTMLCanvasElement {
  const pad = 8;
  const c = mkCanvas((w + pad * 2) * scale, (h + pad * 2) * scale);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.scale(scale, scale);
  ctx.translate(pad, pad);
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  ctx.fillStyle = color;
  rr(ctx, 0, 0, w, h, h / 2);
  ctx.fill();
  ctx.restore();
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#FFFFFF');
  g.addColorStop(0.22, color);
  g.addColorStop(0.8, color);
  g.addColorStop(1, '#0B1226');
  ctx.fillStyle = g;
  rr(ctx, 0.5, 0.5, w - 1, h - 1, h / 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(6,14,30,0.62)';
  rr(ctx, 3, 3.2, w - 6, h - 6.4, (h - 6.4) / 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  rr(ctx, h * 0.45, 1.6, w - h * 0.9, 2.2, 1.1);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.8)';
  ctx.lineWidth = 0.8;
  rr(ctx, 0.5, 0.5, w - 1, h - 1, h / 2);
  ctx.stroke();
  ctx.font = '800 9.5px "JetBrains Mono", ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#F8FDFF';
  ctx.fillText(label, w / 2, h / 2 + 0.6);
  return c;
}

/** Dim data-centre: perspective rack corridor with LEDs, floor grid, vignette. */
export function makeBackground(pw: number, ph: number): HTMLCanvasElement {
  const c = mkCanvas(pw, ph);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  const vx = pw / 2;
  const vy = ph * 0.3;
  const bg = ctx.createLinearGradient(0, 0, 0, ph);
  bg.addColorStop(0, '#050A18');
  bg.addColorStop(0.4, '#0A1530');
  bg.addColorStop(1, '#03060F');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, pw, ph);

  const depths = [0, 0.26, 0.46, 0.62, 0.74, 0.83, 0.9, 0.95];
  const rnd = seeded(2026);
  for (const side of [0, 1]) {
    const ex = (d: number) => (side === 0 ? vx * d : pw - (pw - vx) * d);
    // wall edge of the corridor is inset: racks cover 0..30% of the width at depth 0
    const inset = pw * 0.26;
    const xAt = (d: number) => (side === 0 ? inset * (1 - d) + ex(d) * d : pw - inset * (1 - d) - (pw - ex(d)) * d);
    for (let k = 0; k < depths.length - 1; k += 1) {
      const d0 = depths[k];
      const d1 = depths[k + 1];
      const x0 = xAt(d0);
      const x1 = xAt(d1);
      const t0 = vy * d0;
      const b0 = ph - (ph - vy) * d0;
      const t1 = vy * d1;
      const b1 = ph - (ph - vy) * d1;
      const shade = k % 2 === 0 ? 0.85 : 0.6;
      const gx = ctx.createLinearGradient(x0, 0, x1, 0);
      gx.addColorStop(0, `rgba(30,52,96,${shade})`);
      gx.addColorStop(1, `rgba(12,24,50,${shade})`);
      ctx.fillStyle = gx;
      ctx.beginPath();
      ctx.moveTo(x0, t0);
      ctx.lineTo(x1, t1);
      ctx.lineTo(x1, b1);
      ctx.lineTo(x0, b0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(110,160,230,0.30)';
      ctx.lineWidth = 1;
      ctx.stroke();
      // rack slots + LEDs
      const slots = 14;
      for (let s = 1; s < slots; s += 1) {
        const v = s / slots;
        const ya = t0 + (b0 - t0) * v;
        const yb = t1 + (b1 - t1) * v;
        ctx.strokeStyle = 'rgba(120,170,240,0.16)';
        ctx.beginPath();
        ctx.moveTo(x0, ya);
        ctx.lineTo(x1, yb);
        ctx.stroke();
        for (let l = 0; l < 3; l += 1) {
          if (rnd() < 0.45) continue;
          const u = 0.15 + rnd() * 0.7;
          const lx = x0 + (x1 - x0) * u;
          const ly = ya + (yb - ya) * u - 0.5;
          const col = rnd() < 0.6 ? '34,211,238' : rnd() < 0.5 ? '74,222,128' : '251,191,36';
          const sz = Math.max(1.5, (5 - k * 0.5) * (pw / 360) * 0.7);
          ctx.fillStyle = `rgba(${col},${0.35 + rnd() * 0.4})`;
          ctx.fillRect(lx, ly, sz, sz);
        }
      }
    }
  }

  // floor grid toward the vanishing point
  ctx.strokeStyle = 'rgba(34,211,238,0.07)';
  ctx.lineWidth = 1;
  for (let i = -8; i <= 8; i += 1) {
    ctx.beginPath();
    ctx.moveTo(vx + i * pw * 0.05, vy + (ph - vy) * 0.2);
    ctx.lineTo(vx + i * pw * 0.28, ph);
    ctx.stroke();
  }
  for (let j = 1; j < 9; j += 1) {
    const y = vy + (ph - vy) * (0.2 + 0.8 * (j / 9) ** 1.8);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(pw, y);
    ctx.stroke();
  }

  // soft volumetric light shafts from the far end (depth haze)
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const [dx, wd, al] of [[-0.18, 0.1, 0.05], [0.04, 0.16, 0.06], [0.2, 0.08, 0.04]] as const) {
    const sg = ctx.createLinearGradient(0, vy, 0, ph);
    sg.addColorStop(0, `rgba(120,200,255,${al})`);
    sg.addColorStop(1, 'rgba(120,200,255,0)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.moveTo(vx + dx * pw * 0.1 - pw * 0.01, vy);
    ctx.lineTo(vx + dx * pw * 0.1 + pw * 0.01, vy);
    ctx.lineTo(vx + dx * pw + pw * wd, ph);
    ctx.lineTo(vx + dx * pw - pw * wd, ph);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // far glow and vignette
  const glow = ctx.createRadialGradient(vx, vy, 4, vx, vy, pw * 0.7);
  glow.addColorStop(0, 'rgba(40,120,200,0.20)');
  glow.addColorStop(1, 'rgba(40,120,200,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, pw, ph);
  const vg = ctx.createRadialGradient(vx, ph * 0.5, pw * 0.25, vx, ph * 0.5, ph * 0.75);
  vg.addColorStop(0, 'rgba(2,4,10,0.30)');
  vg.addColorStop(1, 'rgba(2,4,10,0.60)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, pw, ph);
  return c;
}

/** Boss: pulsing neural sphere. hpFrac 1..0 (more red and agitated when low). */
export function drawCore(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  t: number,
  hpFrac: number,
  flash: number,
  glow: boolean,
): void {
  const pulse = 1 + Math.sin(t * (3 + (1 - hpFrac) * 5)) * 0.05;
  const R = r * pulse;
  const hue = 285 + (1 - hpFrac) * 60; // violet to red
  if (glow) {
    const halo = ctx.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 1.9);
    halo.addColorStop(0, `hsla(${hue},95%,62%,0.55)`);
    halo.addColorStop(1, `hsla(${hue},95%,62%,0)`);
    ctx.fillStyle = halo;
    ctx.fillRect(cx - R * 2, cy - R * 2, R * 4, R * 4);
  }
  const body = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R);
  body.addColorStop(0, `hsl(${hue - 20},100%,86%)`);
  body.addColorStop(0.35, `hsl(${hue},85%,52%)`);
  body.addColorStop(1, `hsl(${hue + 10},80%,14%)`);
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fill();

  // neural mesh on the sphere
  const N = 11;
  const pts: Array<{ x: number; y: number; z: number }> = [];
  for (let i = 0; i < N; i += 1) {
    const phi = Math.acos(1 - (2 * (i + 0.5)) / N);
    const th = Math.PI * (1 + Math.sqrt(5)) * i + t * 0.7;
    const sx = Math.sin(phi) * Math.cos(th);
    const sy = Math.cos(phi);
    const sz = Math.sin(phi) * Math.sin(th);
    pts.push({ x: cx + sx * R * 0.86, y: cy + sy * R * 0.86, z: sz });
  }
  ctx.lineWidth = 0.8;
  for (let i = 0; i < N; i += 1) {
    for (let j = i + 1; j < N; j += 1) {
      const a = pts[i];
      const b = pts[j];
      if (a.z < -0.2 || b.z < -0.2) continue;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < R * 0.95) {
        ctx.strokeStyle = `rgba(255,255,255,${0.28 * (1 - d / (R * 0.95))})`;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
  }
  for (const p of pts) {
    if (p.z < -0.2) continue;
    ctx.fillStyle = `rgba(255,255,255,${0.45 + 0.4 * p.z})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 1.4 + p.z, 0, Math.PI * 2);
    ctx.fill();
  }
  // specular
  const sp = ctx.createRadialGradient(cx - R * 0.4, cy - R * 0.45, 0, cx - R * 0.4, cy - R * 0.45, R * 0.5);
  sp.addColorStop(0, 'rgba(255,255,255,0.7)');
  sp.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sp;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = `hsla(${hue},100%,80%,0.8)`;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.stroke();
  if (flash > 0) {
    ctx.fillStyle = `rgba(255,255,255,${Math.min(0.7, flash * 7)})`;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fill();
  }
}
