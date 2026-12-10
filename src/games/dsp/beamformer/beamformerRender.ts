/*
 * Canvas rendering of Beamformer Defender, "realistic cartoon" look: a conference-room table seen from above
 * (warm wood, soft window light, haze, contact shadows), a detailed mic-array puck in the middle, a volumetric
 * beam lobe (additive light layers, god rays, dust motes) and noise sources drawn as characterful objects.
 * Static things live in cached canvases (base layer, sprites, glows); per frame code only draws cheap layers.
 */

export type SourceIcon = 'voice' | 'phone' | 'siren' | 'keyboard' | 'coffee' | 'drill' | 'engine' | 'boss';

export const ICON_LABEL: Record<SourceIcon, string> = {
  voice: 'VOX',
  phone: 'PHONE',
  siren: 'SIREN',
  keyboard: 'KEYS',
  coffee: 'CAFFÈ',
  drill: 'TRAPANO',
  engine: 'ENG',
  boss: 'SIREN BOSS',
};

export const ICON_RIM: Record<SourceIcon, string> = {
  voice: '#22D3EE',
  phone: '#FF6B6B',
  siren: '#FF4D5E',
  keyboard: '#FB7185',
  coffee: '#FF8A5B',
  drill: '#FFB020',
  engine: '#FB923C',
  boss: '#FF3B4E',
};

export interface RadarGeom {
  cx: number;
  cy: number;
  /** outer table radius */
  R: number;
  /** playfield radius (= MAX_DIST) */
  inner: number;
}

export function radarGeom(w: number, h: number): RadarGeom {
  const R = Math.max(60, Math.min(w, h) / 2 - 3);
  return { cx: w / 2, cy: h / 2, R, inner: R * 0.9 };
}

const TAU = Math.PI * 2;

/** Deterministic pseudo random in [0,1) from an integer seed. */
function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function rrect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function lin(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, stops: [number, string][]): CanvasGradient {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [o, c] of stops) g.addColorStop(o, c);
  return g;
}

/* ------------------------------------------------------------------ static base layer */

function drawFloor(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = lin(ctx, 0, 0, w * 0.6, h, [
    [0, '#26394B'],
    [0.5, '#17232F'],
    [1, '#0C141D'],
  ]);
  ctx.fillRect(0, 0, w, h);
  // carpet weave
  ctx.lineWidth = 1;
  for (let y = 0; y < h; y += 4) {
    ctx.strokeStyle = y % 8 === 0 ? 'rgba(255,255,255,0.022)' : 'rgba(0,0,0,0.05)';
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(w, y + 0.5);
    ctx.stroke();
  }
  const specks = Math.min(5000, Math.floor((w * h) / 36));
  for (let i = 0; i < specks; i += 1) {
    const x = hash(i * 3 + 1) * w;
    const y = hash(i * 3 + 2) * h;
    ctx.fillStyle = hash(i * 3 + 3) > 0.5 ? 'rgba(180,210,235,0.05)' : 'rgba(0,0,0,0.09)';
    ctx.fillRect(x, y, 1.3, 1.3);
  }
}

function drawChairs(ctx: CanvasRenderingContext2D, g: RadarGeom): void {
  const { cx, cy, R } = g;
  const n = 8;
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * TAU + 0.2;
    const rr = R * 1.2;
    const x = cx + Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr;
    const s = R * 0.2;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.beginPath();
    ctx.ellipse(4, 6, s * 1.15, s * 1.05, 0, 0, TAU);
    ctx.fill();
    // seat
    const sg = ctx.createRadialGradient(-s * 0.3, -s * 0.3, s * 0.1, 0, 0, s * 1.1);
    sg.addColorStop(0, '#5B6F86');
    sg.addColorStop(1, '#222D3B');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(0, 0, s, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    // backrest on the outer side
    ctx.fillStyle = lin(ctx, s * 0.5, 0, s * 1.2, 0, [
      [0, '#3A4A5F'],
      [1, '#161E2A'],
    ]);
    rrect(ctx, s * 0.55, -s * 0.9, s * 0.55, s * 1.8, s * 0.25);
    ctx.fill();
    ctx.restore();
  }
}

function drawTable(ctx: CanvasRenderingContext2D, g: RadarGeom): void {
  const { cx, cy, R, inner } = g;
  // soft drop shadow of the table (light from the upper left)
  const sh = ctx.createRadialGradient(cx + R * 0.05, cy + R * 0.09, R * 0.9, cx + R * 0.05, cy + R * 0.09, R * 1.16);
  sh.addColorStop(0, 'rgba(0,0,0,0.62)');
  sh.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.arc(cx + R * 0.05, cy + R * 0.09, R * 1.16, 0, TAU);
  ctx.fill();
  // lip (rounded edge catching the light)
  ctx.fillStyle = lin(ctx, cx - R, cy - R, cx + R, cy + R, [
    [0, '#E7B98A'],
    [0.3, '#B9804F'],
    [0.7, '#5E3A22'],
    [1, '#2B190E'],
  ]);
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, TAU);
  ctx.fill();
  // wood top
  const top = R * 0.955;
  const wg = ctx.createRadialGradient(cx - top * 0.35, cy - top * 0.4, top * 0.05, cx, cy, top * 1.05);
  wg.addColorStop(0, '#C58B5C');
  wg.addColorStop(0.5, '#9A6341');
  wg.addColorStop(1, '#5D3822');
  ctx.fillStyle = wg;
  ctx.beginPath();
  ctx.arc(cx, cy, top, 0, TAU);
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, top, 0, TAU);
  ctx.clip();
  // planks seams and grain (curved lines, deterministic)
  for (let i = -14; i <= 14; i += 1) {
    const y0 = cy + i * (top / 7);
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = 'rgba(30,14,6,0.22)';
    ctx.beginPath();
    ctx.moveTo(cx - top, y0);
    ctx.lineTo(cx + top, y0);
    ctx.stroke();
    for (let k = 0; k < 4; k += 1) {
      const yy = y0 + (k + 0.5) * (top / 28) + (hash(i * 7 + k) - 0.5) * 3;
      const amp = 1 + hash(i * 11 + k) * 2.6;
      const ph = hash(i * 13 + k) * 6;
      ctx.strokeStyle = hash(i * 5 + k) > 0.45 ? 'rgba(255,225,185,0.07)' : 'rgba(40,18,8,0.14)';
      ctx.lineWidth = 0.7 + hash(i + k * 3) * 0.7;
      ctx.beginPath();
      for (let x = -top; x <= top; x += 8) {
        const yv = yy + Math.sin(x * 0.045 + ph) * amp;
        if (x === -top) ctx.moveTo(cx + x, yv);
        else ctx.lineTo(cx + x, yv);
      }
      ctx.stroke();
    }
  }
  // desk pad under the array (dark leather) with stitching
  const padR = top * 0.3;
  const pg = ctx.createRadialGradient(cx - padR * 0.3, cy - padR * 0.35, padR * 0.1, cx, cy, padR);
  pg.addColorStop(0, '#34404F');
  pg.addColorStop(1, '#171E29');
  ctx.fillStyle = pg;
  ctx.beginPath();
  ctx.arc(cx + 1.5, cy + 3, padR + 1, 0, TAU);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fill();
  ctx.fillStyle = pg;
  ctx.beginPath();
  ctx.arc(cx, cy, padR, 0, TAU);
  ctx.fill();
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = 'rgba(230,200,150,0.32)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, padR - 4, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
  // brass inlay: range rings and ticks (readable distance cue)
  for (const f of [0.34, 0.56, 0.78, 1]) {
    ctx.strokeStyle = 'rgba(40,20,8,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy + 0.8, inner * f, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = f === 1 ? 'rgba(244,208,130,0.62)' : 'rgba(244,208,130,0.30)';
    ctx.lineWidth = f === 1 ? 1.6 : 1;
    ctx.beginPath();
    ctx.arc(cx, cy, inner * f, 0, TAU);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(244,208,130,0.34)';
  ctx.lineWidth = 1.2;
  for (let deg = 0; deg < 360; deg += 15) {
    const a = (deg * Math.PI) / 180;
    const major = deg % 45 === 0;
    const r0 = inner - (major ? 9 : 5);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    ctx.stroke();
  }
  // glossy specular sheen
  const sp = ctx.createRadialGradient(cx - top * 0.42, cy - top * 0.5, 0, cx - top * 0.42, cy - top * 0.5, top * 0.95);
  sp.addColorStop(0, 'rgba(255,244,225,0.26)');
  sp.addColorStop(0.5, 'rgba(255,244,225,0.07)');
  sp.addColorStop(1, 'rgba(255,244,225,0)');
  ctx.fillStyle = sp;
  ctx.fillRect(cx - top, cy - top, top * 2, top * 2);
  // coffee ring stain: tiny story detail
  ctx.strokeStyle = 'rgba(60,28,10,0.22)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(cx + top * 0.5, cy + top * 0.52, top * 0.07, 0.3, 5.9);
  ctx.stroke();
  ctx.restore();
  // rim light and edge shade
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = 'rgba(255,238,210,0.55)';
  ctx.beginPath();
  ctx.arc(cx, cy, R - 0.8, Math.PI * 0.95, Math.PI * 1.65);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.beginPath();
  ctx.arc(cx, cy, top, 0, TAU);
  ctx.stroke();
}

/** The static body of the mic array puck (aluminium ring, fabric top). Mics and LEDs are drawn per frame. */
function drawPuckBody(ctx: CanvasRenderingContext2D, cx: number, cy: number, hubR: number): void {
  const r = hubR * 1.32;
  // contact shadow
  const sh = ctx.createRadialGradient(cx + 2, cy + 4, r * 0.7, cx + 2, cy + 4, r * 1.35);
  sh.addColorStop(0, 'rgba(0,0,0,0.6)');
  sh.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.arc(cx + 2, cy + 4, r * 1.35, 0, TAU);
  ctx.fill();
  // aluminium ring
  ctx.fillStyle = lin(ctx, cx - r, cy - r, cx + r, cy + r, [
    [0, '#F4F8FC'],
    [0.28, '#9AA8BA'],
    [0.55, '#4A586B'],
    [0.8, '#B4C0CF'],
    [1, '#2A3544'],
  ]);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.65)';
  ctx.lineWidth = 1;
  ctx.stroke();
  // fabric top
  const fr = r * 0.86;
  const fg = ctx.createRadialGradient(cx - fr * 0.35, cy - fr * 0.4, fr * 0.1, cx, cy, fr);
  fg.addColorStop(0, '#3C4A5E');
  fg.addColorStop(1, '#0F1722');
  ctx.fillStyle = fg;
  ctx.beginPath();
  ctx.arc(cx, cy, fr, 0, TAU);
  ctx.fill();
  ctx.lineWidth = 0.5;
  for (let q = fr * 0.2; q < fr; q += 1.8) {
    ctx.strokeStyle = 'rgba(160,190,225,0.05)';
    ctx.beginPath();
    ctx.arc(cx, cy, q, 0, TAU);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.38)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, fr, Math.PI * 1.05, Math.PI * 1.6);
  ctx.stroke();
}

function drawLightAndHaze(ctx: CanvasRenderingContext2D, w: number, h: number, g: RadarGeom): void {
  // window light: two soft diagonal bands from the upper left
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const [off, wd, al] of [[-0.05, 0.2, 0.075], [0.3, 0.16, 0.055]] as const) {
    const x0 = w * off;
    const gr = lin(ctx, x0, 0, x0 + w * wd, h * 0.4, [
      [0, 'rgba(255,226,170,0)'],
      [0.5, `rgba(255,226,170,${al})`],
      [1, 'rgba(255,226,170,0)'],
    ]);
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.moveTo(x0, 0);
    ctx.lineTo(x0 + w * (wd + 0.3), 0);
    ctx.lineTo(x0 + w * (wd + 0.3) + w * 0.9, h);
    ctx.lineTo(x0 + w * 0.9, h);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  // depth haze at top and bottom, vignette in the corners
  const hz = lin(ctx, 0, 0, 0, h, [
    [0, 'rgba(120,150,190,0.16)'],
    [0.22, 'rgba(120,150,190,0)'],
    [0.8, 'rgba(8,12,20,0)'],
    [1, 'rgba(8,12,20,0.42)'],
  ]);
  ctx.fillStyle = hz;
  ctx.fillRect(0, 0, w, h);
  const vg = ctx.createRadialGradient(g.cx, g.cy, g.R * 0.8, g.cx, g.cy, Math.hypot(w, h) * 0.62);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(2,5,10,0.55)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, w, h);
}

/** Static layer: carpet floor, chairs, wooden table, desk pad, puck body, window light and haze. */
export function buildBaseLayer(w: number, h: number, dpr: number, hubR: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.scale(dpr, dpr);
  const g = radarGeom(w, h);
  drawFloor(ctx, w, h);
  drawChairs(ctx, g);
  drawTable(ctx, g);
  drawPuckBody(ctx, g.cx, g.cy, hubR);
  drawLightAndHaze(ctx, w, h, g);
  return c;
}

/* ------------------------------------------------------------------ source sprites */

function outline(ctx: CanvasRenderingContext2D, w = 1.1): void {
  ctx.strokeStyle = '#1B1210';
  ctx.lineWidth = w;
  ctx.lineJoin = 'round';
  ctx.stroke();
}

function eyes(ctx: CanvasRenderingContext2D, x: number, y: number, spread: number, size: number): void {
  for (const sgn of [-1, 1]) {
    const ex = x + sgn * spread;
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.ellipse(ex, y, size, size * 1.15, 0, 0, TAU);
    ctx.fill();
    outline(ctx, 0.7);
    ctx.fillStyle = '#1B1210';
    ctx.beginPath();
    ctx.arc(ex - sgn * size * 0.1, y + size * 0.2, size * 0.5, 0, TAU);
    ctx.fill();
    // angry brow
    ctx.strokeStyle = '#1B1210';
    ctx.lineWidth = 1;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ex - sgn * size * 1.2, y - size * 1.9);
    ctx.lineTo(ex + sgn * size * 1.1, y - size * 1.0);
    ctx.stroke();
  }
}

function drawIcon(ctx: CanvasRenderingContext2D, kind: SourceIcon, r: number): void {
  const u = r / 10;
  ctx.save();
  ctx.scale(u, u);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  switch (kind) {
    case 'voice': {
      // glassy cyan speech bubble with a waveform
      ctx.beginPath();
      ctx.moveTo(-8, -4.5);
      ctx.arcTo(-8, -8, 0, -8, 3.5);
      ctx.arcTo(8, -8, 8, 0, 3.5);
      ctx.arcTo(8, 4.5, 0, 4.5, 3.5);
      ctx.lineTo(-1, 4.5);
      ctx.lineTo(-4.2, 8.2);
      ctx.lineTo(-4, 4.2);
      ctx.arcTo(-8, 4.2, -8, 0, 3.5);
      ctx.closePath();
      ctx.fillStyle = lin(ctx, -8, -8, 8, 8, [
        [0, '#C9FBFF'],
        [0.45, '#3BD8EE'],
        [1, '#0C7DA0'],
      ]);
      ctx.fill();
      outline(ctx);
      ctx.fillStyle = '#073B52';
      const hs = [2.6, 5, 8, 5.6, 3.2];
      hs.forEach((hh, i) => {
        rrect(ctx, -5.2 + i * 2.4, -2 - hh / 2, 1.4, hh, 0.7);
        ctx.fill();
      });
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath();
      ctx.ellipse(-3.6, -6, 3, 1.1, -0.35, 0, TAU);
      ctx.fill();
      break;
    }
    case 'phone': {
      ctx.rotate(-0.2);
      ctx.fillStyle = lin(ctx, -4.6, -8, 4.6, 8, [
        [0, '#8B97A8'],
        [0.5, '#2D3644'],
        [1, '#10151D'],
      ]);
      rrect(ctx, -4.8, -8.2, 9.6, 16.4, 2.2);
      ctx.fill();
      outline(ctx);
      ctx.fillStyle = lin(ctx, 0, -7, 0, 7, [
        [0, '#FF9B8A'],
        [1, '#E5303B'],
      ]);
      rrect(ctx, -3.8, -7, 7.6, 13.2, 1.3);
      ctx.fill();
      eyes(ctx, 0, -1.6, 1.8, 1.25);
      ctx.fillStyle = '#4A0E14';
      ctx.beginPath();
      ctx.ellipse(0, 2.6, 1.7, 1.1, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath();
      ctx.moveTo(-3.8, -7);
      ctx.lineTo(1, -7);
      ctx.lineTo(-3.8, 0);
      ctx.fill();
      ctx.strokeStyle = '#FFD0C8';
      ctx.lineWidth = 0.9;
      for (const k of [1, 2]) {
        ctx.beginPath();
        ctx.arc(5.4, -4, 1.6 * k, -0.9, 0.9);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(-5.4, -4, 1.6 * k, Math.PI - 0.9, Math.PI + 0.9);
        ctx.stroke();
      }
      break;
    }
    case 'siren':
    case 'boss': {
      ctx.fillStyle = lin(ctx, -7, 3, 7, 8, [
        [0, '#C3CCD8'],
        [1, '#4A5565'],
      ]);
      rrect(ctx, -7.5, 3.2, 15, 4.6, 1.4);
      ctx.fill();
      outline(ctx);
      const dg = ctx.createRadialGradient(-2, -2, 0.5, 0, 3, 7);
      dg.addColorStop(0, '#FFE0DC');
      dg.addColorStop(0.35, '#FF4B58');
      dg.addColorStop(1, '#8E1422');
      ctx.fillStyle = dg;
      ctx.beginPath();
      ctx.moveTo(-5.6, 3.4);
      ctx.arc(0, 3.4, 5.6, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      outline(ctx);
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.beginPath();
      ctx.ellipse(-2.4, -0.8, 1.8, 0.9, -0.7, 0, TAU);
      ctx.fill();
      if (kind === 'boss') eyes(ctx, 0, 0.8, 2, 1.3);
      ctx.strokeStyle = '#FFB3B8';
      ctx.lineWidth = 1;
      for (const a of [-2.5, -1.57, -0.64]) {
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 7.4, 3.4 + Math.sin(a) * 7.4);
        ctx.lineTo(Math.cos(a) * 9.6, 3.4 + Math.sin(a) * 9.6);
        ctx.stroke();
      }
      break;
    }
    case 'keyboard': {
      ctx.rotate(-0.12);
      ctx.fillStyle = lin(ctx, -9, -5, 9, 5, [
        [0, '#B9C3D1'],
        [1, '#4B576A'],
      ]);
      rrect(ctx, -9, -5, 18, 10, 1.8);
      ctx.fill();
      outline(ctx);
      for (let row = 0; row < 3; row += 1) {
        for (let col = 0; col < 6; col += 1) {
          if (row === 2 && col > 0 && col < 5) continue;
          ctx.fillStyle = '#F3F6FA';
          rrect(ctx, -7.8 + col * 2.7, -3.8 + row * 2.8, 2.2, 2.1, 0.5);
          ctx.fill();
          ctx.fillStyle = 'rgba(0,0,0,0.18)';
          ctx.fillRect(-7.8 + col * 2.7, -3.8 + row * 2.8 + 1.6, 2.2, 0.5);
        }
      }
      ctx.fillStyle = '#F3F6FA';
      rrect(ctx, -4.4, 2.2, 8.8, 2, 0.6);
      ctx.fill();
      break;
    }
    case 'coffee': {
      // espresso machine: red body, chrome head, cup on the drip tray
      ctx.fillStyle = lin(ctx, -8, -8, 8, 8, [
        [0, '#FF8A7A'],
        [0.5, '#D6372F'],
        [1, '#7D1A1C'],
      ]);
      rrect(ctx, -8, -8.6, 16, 14.4, 2.4);
      ctx.fill();
      outline(ctx);
      ctx.fillStyle = lin(ctx, -6, -6, 6, -1, [
        [0, '#EEF2F7'],
        [1, '#7B8798'],
      ]);
      rrect(ctx, -6.2, -7, 12.4, 4.4, 1);
      ctx.fill();
      outline(ctx, 0.8);
      eyes(ctx, 0, -4.4, 2.6, 1.1);
      ctx.fillStyle = '#3B424E';
      ctx.fillRect(-1.2, -2.4, 2.4, 2.6);
      ctx.fillStyle = '#FFFFFF';
      rrect(ctx, -2.8, 1.2, 5.6, 4.4, 0.9);
      ctx.fill();
      outline(ctx, 0.8);
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(3.2, 3.4, 1.5, -1.4, 1.4);
      ctx.stroke();
      ctx.fillStyle = '#6B3E22';
      ctx.fillRect(-2.2, 1.7, 4.4, 1);
      ctx.fillStyle = '#2C333E';
      rrect(ctx, -8.4, 5.8, 16.8, 2.6, 1);
      ctx.fill();
      outline(ctx, 0.8);
      break;
    }
    case 'drill': {
      ctx.rotate(-0.55);
      // chuck and bit
      ctx.fillStyle = lin(ctx, -10, -1.4, -6, 1.4, [
        [0, '#EEF2F7'],
        [1, '#6B7686'],
      ]);
      rrect(ctx, -7.4, -2.2, 3.6, 4.4, 0.8);
      ctx.fill();
      outline(ctx, 0.9);
      ctx.strokeStyle = '#B7C1CE';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-7.4, 0);
      ctx.lineTo(-10.2, 0);
      ctx.stroke();
      // body (yellow) and motor housing
      ctx.fillStyle = lin(ctx, -4, -5, 6, 4, [
        [0, '#FFE57A'],
        [0.5, '#F5B400'],
        [1, '#B87400'],
      ]);
      rrect(ctx, -4, -4.2, 10.4, 6.8, 2.4);
      ctx.fill();
      outline(ctx);
      // grip and battery
      ctx.fillStyle = lin(ctx, 0, 2, 3, 9, [
        [0, '#4A5160'],
        [1, '#171B22'],
      ]);
      ctx.beginPath();
      ctx.moveTo(1, 2.4);
      ctx.lineTo(4.4, 2.4);
      ctx.lineTo(5, 8.6);
      ctx.lineTo(0.2, 8.6);
      ctx.closePath();
      ctx.fill();
      outline(ctx);
      ctx.fillStyle = '#2A303B';
      rrect(ctx, -1.2, 8.4, 7.2, 2.4, 0.8);
      ctx.fill();
      outline(ctx, 0.8);
      eyes(ctx, 2, -1.8, 1.8, 0.95);
      break;
    }
    case 'engine': {
      ctx.fillStyle = lin(ctx, -7, -7, 7, 7, [
        [0, '#FFD39C'],
        [0.5, '#F28A2E'],
        [1, '#8B3A0E'],
      ]);
      const teeth = 8;
      ctx.beginPath();
      for (let i = 0; i < teeth * 2; i += 1) {
        const a0 = (i / (teeth * 2)) * TAU;
        const a1 = ((i + 1) / (teeth * 2)) * TAU;
        const rr = i % 2 === 0 ? 8.2 : 6;
        ctx.lineTo(Math.cos(a0) * rr, Math.sin(a0) * rr);
        ctx.lineTo(Math.cos(a1) * rr, Math.sin(a1) * rr);
      }
      ctx.closePath();
      ctx.fill();
      outline(ctx);
      ctx.fillStyle = '#3A2012';
      ctx.beginPath();
      ctx.arc(0, 0, 3.2, 0, TAU);
      ctx.fill();
      outline(ctx, 0.8);
      ctx.fillStyle = '#C9CFD8';
      ctx.beginPath();
      ctx.arc(0, 0, 1.3, 0, TAU);
      ctx.fill();
      break;
    }
  }
  ctx.restore();
}

/** Cached sprite (object with outline, no backing disc). Draw centred. */
export function buildSprite(kind: SourceIcon, r: number, dpr: number): HTMLCanvasElement {
  const pad = 3;
  const side = Math.ceil((r + pad) * 2);
  const q = dpr * 1.5;
  const c = document.createElement('canvas');
  c.width = Math.round(side * q);
  c.height = Math.round(side * q);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.scale(q, q);
  ctx.translate(side / 2, side / 2);
  drawIcon(ctx, kind, r * 1.02);
  return c;
}

/** Cached soft radial glow, used instead of shadowBlur. */
export function buildGlow(color: string, r: number, dpr: number): HTMLCanvasElement {
  const side = Math.ceil(r * 2);
  const c = document.createElement('canvas');
  c.width = Math.round(side * dpr);
  c.height = Math.round(side * dpr);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.scale(dpr, dpr);
  const g = ctx.createRadialGradient(side / 2, side / 2, 0, side / 2, side / 2, r);
  g.addColorStop(0, color);
  g.addColorStop(0.45, color.replace(/[\d.]+\)$/, (m) => `${(parseFloat(m) * 0.4).toFixed(3)})`));
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, side, side);
  return c;
}

/** Per-kind animation of a source: little rotation, offset and scale (phone buzzes, drill shakes, boss pulses). */
export function sourceWobble(kind: SourceIcon, phase: number): { rot: number; dx: number; dy: number; sc: number } {
  switch (kind) {
    case 'phone':
      return { rot: Math.sin(phase * 38) * 0.16, dx: Math.sin(phase * 53) * 0.7, dy: 0, sc: 1 };
    case 'drill':
      return { rot: Math.sin(phase * 47) * 0.07, dx: Math.sin(phase * 61) * 0.9, dy: Math.cos(phase * 57) * 0.6, sc: 1 };
    case 'keyboard':
      return { rot: Math.sin(phase * 9) * 0.05, dx: 0, dy: Math.abs(Math.sin(phase * 12)) * -0.8, sc: 1 };
    case 'coffee':
      return { rot: 0, dx: 0, dy: Math.sin(phase * 5) * 0.5, sc: 1 + Math.sin(phase * 5) * 0.025 };
    case 'engine':
      return { rot: phase * 3, dx: Math.sin(phase * 30) * 0.4, dy: 0, sc: 1 };
    case 'boss':
      return { rot: Math.sin(phase * 3) * 0.04, dx: 0, dy: 0, sc: 1 + Math.sin(phase * 4) * 0.045 };
    case 'siren':
      return { rot: 0, dx: 0, dy: 0, sc: 1 + Math.sin(phase * 8) * 0.04 };
    default:
      return { rot: 0, dx: 0, dy: Math.sin(phase * 3) * 0.8, sc: 1 };
  }
}

/** Extras drawn on top of a source: coffee steam, siren light flashes, sound-wave rings. */
export function drawSourceExtras(ctx: CanvasRenderingContext2D, kind: SourceIcon, x: number, y: number, r: number, phase: number): void {
  ctx.save();
  ctx.lineCap = 'round';
  if (kind === 'coffee') {
    for (let k = 0; k < 3; k += 1) {
      const t = (phase * 0.8 + k / 3) % 1;
      ctx.globalAlpha = (1 - t) * 0.6;
      ctx.strokeStyle = '#F4F7FB';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      const sx = x - r * 0.2 + (k - 1) * r * 0.3;
      const sy = y - r * 0.4 - t * r * 1.1;
      ctx.moveTo(sx, sy + 3);
      ctx.bezierCurveTo(sx - 3, sy, sx + 3, sy - 2, sx, sy - 5);
      ctx.stroke();
    }
  } else if (kind === 'siren' || kind === 'boss') {
    const on = Math.sin(phase * 9) > 0;
    ctx.globalAlpha = on ? 0.9 : 0.25;
    ctx.strokeStyle = '#FFE0E3';
    ctx.lineWidth = 1.6;
    for (const a of [-2.5, -1.57, -0.64]) {
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * r * 0.82, y + Math.sin(a) * r * 0.82 + r * 0.1);
      ctx.lineTo(x + Math.cos(a) * r * 1.12, y + Math.sin(a) * r * 1.12 + r * 0.1);
      ctx.stroke();
    }
  } else if (kind === 'phone') {
    ctx.globalAlpha = 0.5 + 0.5 * Math.sin(phase * 19);
    ctx.fillStyle = '#FFF1CC';
    ctx.font = '700 9px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('♪', x + r * 0.95, y - r * 0.7);
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ dynamic light: beam lobe and array */

export interface BeamDrawOpts {
  cx: number;
  cy: number;
  inner: number;
  hubR: number;
  patR: number;
  beam: number;
  wide: boolean;
  glow: boolean;
  time: number;
  unit: number;
  capHalf: number;
  nullHalf: number;
  nullRange: number;
  patternGain: (offset: number, wide: boolean) => number;
}

/** Warm amber caution wedge where the automatic null can lock an EMI. */
export function drawNullZone(ctx: CanvasRenderingContext2D, o: BeamDrawOpts): void {
  const { cx, cy, hubR, beam, nullHalf, unit, nullRange } = o;
  const rr = nullRange * unit;
  const nz = ctx.createRadialGradient(cx, cy, hubR, cx, cy, rr);
  nz.addColorStop(0, 'rgba(255,190,70,0)');
  nz.addColorStop(1, 'rgba(255,190,70,0.20)');
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, rr, beam - nullHalf, beam + nullHalf);
  ctx.closePath();
  ctx.fillStyle = nz;
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,214,120,0.45)';
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 4]);
  for (const sgn of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(beam + sgn * nullHalf) * hubR, cy + Math.sin(beam + sgn * nullHalf) * hubR);
    ctx.lineTo(cx + Math.cos(beam + sgn * nullHalf) * rr, cy + Math.sin(beam + sgn * nullHalf) * rr);
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

function lobePath(ctx: CanvasRenderingContext2D, o: BeamDrawOpts, scale: number): void {
  const { cx, cy, hubR, patR, beam, wide, patternGain: pg } = o;
  const steps = 160;
  ctx.beginPath();
  for (let i = 0; i <= steps; i += 1) {
    const th = (i / steps) * TAU - Math.PI;
    const r = hubR + pg(th, wide) * (patR * scale - hubR);
    const a = beam + th;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

/** Volumetric lobe: stacked additive layers, god rays, rim light and drifting dust motes. */
export function drawBeamLobe(ctx: CanvasRenderingContext2D, o: BeamDrawOpts): void {
  const { cx, cy, hubR, patR, beam, wide, glow, time, capHalf } = o;
  const tint = wide ? '150,240,255' : '70,215,250';
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const layers = glow ? [1, 0.74, 0.5, 0.28] : [1, 0.55];
  for (const sc of layers) {
    lobePath(ctx, o, sc);
    const gr = ctx.createRadialGradient(cx, cy, hubR, cx, cy, patR * sc);
    gr.addColorStop(0, `rgba(${tint},0.28)`);
    gr.addColorStop(0.6, `rgba(${tint},${0.14 + (1 - sc) * 0.10})`);
    gr.addColorStop(1, `rgba(${tint},0.02)`);
    ctx.fillStyle = gr;
    ctx.fill();
  }
  if (glow) {
    // god rays inside the main lobe, flickering
    for (let k = -2; k <= 2; k += 1) {
      const a = beam + k * capHalf * 0.36;
      const len = patR * (0.82 + 0.14 * Math.sin(time * 2.1 + k * 1.7));
      const half = 0.03 + 0.012 * Math.sin(time * 3 + k);
      const rg = ctx.createRadialGradient(cx, cy, hubR, cx, cy, len);
      rg.addColorStop(0, 'rgba(210,250,255,0.20)');
      rg.addColorStop(1, 'rgba(210,250,255,0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * hubR, cy + Math.sin(a) * hubR);
      ctx.lineTo(cx + Math.cos(a - half) * len, cy + Math.sin(a - half) * len);
      ctx.lineTo(cx + Math.cos(a + half) * len, cy + Math.sin(a + half) * len);
      ctx.closePath();
      ctx.fill();
    }
  }
  // soft outer bloom on the edge
  lobePath(ctx, o, 1);
  ctx.lineJoin = 'round';
  if (glow) {
    ctx.lineWidth = 7;
    ctx.strokeStyle = `rgba(${tint},0.10)`;
    ctx.stroke();
  }
  ctx.lineWidth = 3;
  ctx.strokeStyle = `rgba(${tint},0.18)`;
  ctx.stroke();
  // dust motes drifting out along the lobe
  const motes = glow ? 22 : 9;
  for (let i = 0; i < motes; i += 1) {
    const u = hash(i + 91) * 2 - 1;
    const speed = 0.06 + hash(i + 17) * 0.1;
    const t = (hash(i + 5) + time * speed) % 1;
    const r = hubR * 1.4 + t * (patR * 0.95 - hubR * 1.4);
    const a = beam + u * capHalf * 0.8 * (0.4 + t * 0.6);
    const al = Math.sin(t * Math.PI) * (0.35 + 0.3 * Math.sin(time * 4 + i));
    ctx.fillStyle = `rgba(235,252,255,${Math.max(0, al).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0.9 + hash(i + 3) * 1.1, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
  // crisp rim and -6 dB capture edges
  lobePath(ctx, o, 1);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(205,250,255,0.85)';
  ctx.stroke();
  ctx.strokeStyle = 'rgba(235,252,255,0.45)';
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 3]);
  for (const sgn of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(beam + sgn * capHalf) * hubR, cy + Math.sin(beam + sgn * capHalf) * hubR);
    ctx.lineTo(cx + Math.cos(beam + sgn * capHalf) * patR, cy + Math.sin(beam + sgn * capHalf) * patR);
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

/** Periodic sound pulse leaving the array (soft ring). */
export function drawArrayPulse(ctx: CanvasRenderingContext2D, o: BeamDrawOpts): void {
  const { cx, cy, hubR, patR, time } = o;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let k = 0; k < 2; k += 1) {
    const t = (time * 0.42 + k * 0.5) % 1;
    ctx.strokeStyle = `rgba(120,225,255,${((1 - t) * 0.16).toFixed(3)})`;
    ctx.lineWidth = 2.2 * (1 - t) + 0.6;
    ctx.beginPath();
    ctx.arc(cx, cy, hubR * 1.4 + t * (patR - hubR * 1.4), 0, TAU);
    ctx.stroke();
  }
  ctx.restore();
}

export interface HubDrawOpts {
  cx: number;
  cy: number;
  hubR: number;
  beam: number;
  wide: boolean;
  cdFrac: number;
  time: number;
}

/** Mic array on the puck: capsules with LEDs (WIDE lights half), null recharge LED ring, direction marker. */
export function drawArrayHub(ctx: CanvasRenderingContext2D, o: HubDrawOpts): void {
  const { cx, cy, hubR, beam, wide, cdFrac, time } = o;
  const mics = 8;
  const mr = hubR * 0.95;
  for (let i = 0; i < mics; i += 1) {
    const a = beam + (i / mics) * TAU;
    const active = !wide || i % 2 === 0;
    const x = cx + Math.cos(a) * mr;
    const y = cy + Math.sin(a) * mr;
    const cg = ctx.createRadialGradient(x - 0.8, y - 0.8, 0.2, x, y, hubR * 0.2);
    cg.addColorStop(0, active ? '#E8FDFF' : '#8794A6');
    cg.addColorStop(0.5, active ? '#34D3EE' : '#4A5668');
    cg.addColorStop(1, '#0B1624');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(x, y, hubR * 0.19, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.lineWidth = 0.9;
    ctx.stroke();
  }
  // null recharge: LED ring
  ctx.lineCap = 'round';
  const lr = hubR * 0.6;
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = 'rgba(255,190,70,0.20)';
  ctx.beginPath();
  ctx.arc(cx, cy, lr, 0, TAU);
  ctx.stroke();
  const ready = cdFrac >= 1;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = ready ? 'rgba(255,230,140,0.55)' : 'rgba(255,160,40,0.4)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, lr, -Math.PI / 2, -Math.PI / 2 + cdFrac * TAU);
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = ready ? '#FFE9A0' : '#FFAE2E';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(cx, cy, lr, -Math.PI / 2, -Math.PI / 2 + cdFrac * TAU);
  ctx.stroke();
  // centre cap with a heartbeat light
  const cap = ctx.createRadialGradient(cx - 1, cy - 1.2, 0.3, cx, cy, hubR * 0.4);
  cap.addColorStop(0, '#F6FAFF');
  cap.addColorStop(1, '#5D6B7E');
  ctx.fillStyle = cap;
  ctx.beginPath();
  ctx.arc(cx, cy, hubR * 0.36, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  ctx.fillStyle = `rgba(34,211,238,${(0.6 + 0.4 * Math.sin(time * 4)).toFixed(3)})`;
  ctx.beginPath();
  ctx.arc(cx, cy, hubR * 0.1, 0, TAU);
  ctx.fill();
  // direction marker on the rim
  const rim = hubR * 1.3;
  ctx.fillStyle = '#7DF9FF';
  ctx.beginPath();
  ctx.moveTo(cx + Math.cos(beam) * (rim + 4), cy + Math.sin(beam) * (rim + 4));
  ctx.lineTo(cx + Math.cos(beam + 0.22) * (rim - 1), cy + Math.sin(beam + 0.22) * (rim - 1));
  ctx.lineTo(cx + Math.cos(beam - 0.22) * (rim - 1), cy + Math.sin(beam - 0.22) * (rim - 1));
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,30,45,0.8)';
  ctx.lineWidth = 0.8;
  ctx.stroke();
}
