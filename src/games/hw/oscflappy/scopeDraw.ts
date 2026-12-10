/* Canvas drawing for Oscilloscope Flappy: CRT layers (static) and realistic through-hole components. */

export type PartKind = 'resistor' | 'electrolytic' | 'inductor' | 'ceramic';
export const PART_CYCLE: readonly PartKind[] = ['resistor', 'electrolytic', 'inductor', 'ceramic'];

export const RAIL_H = 7;

export interface Layers {
  w: number;
  h: number;
  dpr: number;
  bg: HTMLCanvasElement;
  overlay: HTMLCanvasElement;
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** Static layers per size: bg (glass, horizontal graticule + ticks, supply rails) and overlay (scanlines, vignette, glass, bezel). */
export function buildLayers(width: number, height: number, dpr: number): Layers {
  const pw = Math.round(width * dpr);
  const ph = Math.round(height * dpr);
  const bg = makeCanvas(pw, ph);
  const overlay = makeCanvas(pw, ph);
  const cx = width / 2;
  const cy = height / 2;

  const b = bg.getContext('2d');
  if (b) {
    b.scale(dpr, dpr);
    const g = b.createRadialGradient(cx, cy * 0.92, 20, cx, cy, Math.max(width, height) * 0.75);
    g.addColorStop(0, '#0C2236');
    g.addColorStop(0.55, '#06101C');
    g.addColorStop(1, '#02060C');
    b.fillStyle = g;
    b.fillRect(0, 0, width, height);
    b.lineWidth = 1;
    b.strokeStyle = 'rgba(56, 189, 248, 0.16)';
    b.beginPath();
    const div = height / 10;
    for (let i = 1; i < 10; i += 1) {
      const y = Math.round(i * div) + 0.5;
      b.moveTo(0, y);
      b.lineTo(width, y);
    }
    b.stroke();
    // 0 V axis with minor ticks
    b.strokeStyle = 'rgba(212, 175, 55, 0.4)';
    b.beginPath();
    b.moveTo(0, cy);
    b.lineTo(width, cy);
    for (let t = 1; t < 50; t += 1) {
      const tx = (t / 50) * width;
      const tick = t % 5 === 0 ? 5 : 2.5;
      b.moveTo(tx, cy - tick);
      b.lineTo(tx, cy + tick);
    }
    b.stroke();
    // trigger level arrow
    b.fillStyle = '#F6E29C';
    b.beginPath();
    b.moveTo(width - 2, cy - 5);
    b.lineTo(width - 10, cy);
    b.lineTo(width - 2, cy + 5);
    b.closePath();
    b.fill();
    // supply rails (brushed metal strips)
    const tg = b.createLinearGradient(0, 0, 0, RAIL_H);
    tg.addColorStop(0, '#475569');
    tg.addColorStop(0.4, '#CBD5E1');
    tg.addColorStop(1, '#64748B');
    b.fillStyle = tg;
    b.fillRect(0, 0, width, RAIL_H);
    const bgr = b.createLinearGradient(0, height - RAIL_H, 0, height);
    bgr.addColorStop(0, '#64748B');
    bgr.addColorStop(0.6, '#CBD5E1');
    bgr.addColorStop(1, '#334155');
    b.fillStyle = bgr;
    b.fillRect(0, height - RAIL_H, width, RAIL_H);
    b.fillStyle = 'rgba(245, 220, 147, 0.55)';
    for (let rx = 14; rx < width - 14; rx += 30) {
      b.fillRect(rx, 2.5, 9, 2);
      b.fillRect(rx, height - 4.5, 9, 2);
    }
  }

  const o = overlay.getContext('2d');
  if (o) {
    o.scale(dpr, dpr);
    o.fillStyle = 'rgba(0, 0, 0, 0.16)';
    for (let sy = 0; sy < height; sy += 3) o.fillRect(0, sy, width, 1);
    const v = o.createRadialGradient(cx, cy, Math.min(width, height) * 0.3, cx, cy, Math.max(width, height) * 0.75);
    v.addColorStop(0, 'rgba(0, 0, 0, 0)');
    v.addColorStop(1, 'rgba(0, 0, 0, 0.55)');
    o.fillStyle = v;
    o.fillRect(0, 0, width, height);
    const s = o.createLinearGradient(0, 0, width * 0.8, height * 0.7);
    s.addColorStop(0, 'rgba(255, 255, 255, 0.07)');
    s.addColorStop(0.3, 'rgba(255, 255, 255, 0.012)');
    s.addColorStop(0.36, 'rgba(255, 255, 255, 0)');
    s.addColorStop(1, 'rgba(0, 0, 0, 0.18)');
    o.fillStyle = s;
    o.fillRect(0, 0, width, height);
    // glass curvature: brighter rim highlight top-left, darker bottom-right corners
    const cr = o.createRadialGradient(cx, cy, Math.min(width, height) * 0.55, cx, cy, Math.max(width, height) * 0.85);
    cr.addColorStop(0, 'rgba(0, 0, 0, 0)');
    cr.addColorStop(1, 'rgba(0, 8, 14, 0.5)');
    o.fillStyle = cr;
    o.fillRect(0, 0, width, height);
    o.strokeStyle = 'rgba(190, 230, 255, 0.10)';
    o.lineWidth = 3;
    o.beginPath();
    o.roundRect(6, 6, width - 12, height - 12, 18);
    o.stroke();
    // inner glass edge
    o.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    o.lineWidth = 1.5;
    o.strokeRect(0.75, 0.75, width - 1.5, height - 1.5);
  }
  return { w: width, h: height, dpr, bg, overlay };
}

function cyl(ctx: CanvasRenderingContext2D, x: number, w: number, stops: [number, string][]): CanvasGradient {
  const g = ctx.createLinearGradient(x, 0, x + w, 0);
  for (const [o, c] of stops) g.addColorStop(o, c);
  return g;
}

const BAND_SETS: string[][] = [
  ['#7C3F0B', '#0F0F10', '#C2271D', '#D4AF37'], // 1 0 x100 5%
  ['#C2271D', '#C2271D', '#F59E0B', '#D4AF37'], // 22k
  ['#7C3F0B', '#16A34A', '#2563EB', '#C0C4CC'], // 15 x
  ['#F59E0B', '#7E22CE', '#7C3F0B', '#D4AF37'],
];

/** One body, vertical, centred on cx, from y to y+len. */
function drawBody(ctx: CanvasRenderingContext2D, kind: PartKind, cx: number, y: number, len: number, w: number, variant: number): void {
  const bw = w - 6;
  const x = cx - bw / 2;
  ctx.save();
  if (kind === 'resistor') {
    const endW = bw;
    const mid = bw * 0.78;
    // dog-bone ceramic: wider ends, slimmer middle
    const grad = cyl(ctx, x, bw, [[0, '#7B6650'], [0.28, '#F3E6CF'], [0.62, '#CDB594'], [1, '#6A5642']]);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(cx - mid / 2, y + 2, mid, len - 4, 3);
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(x, y, endW, 7, 3);
    ctx.roundRect(x, y + len - 7, endW, 7, 3);
    ctx.fill();
    const bands = BAND_SETS[variant % BAND_SETS.length];
    const span = len - 18;
    for (let i = 0; i < 4; i += 1) {
      const by = y + 9 + (span * (i < 3 ? i : 3.4)) / 3.6;
      ctx.fillStyle = bands[i];
      ctx.fillRect(cx - mid / 2 + 0.5, by, mid - 1, 3.6);
    }
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(cx - mid / 2 + 3, y + 3, 1.6, len - 6);
  } else if (kind === 'electrolytic') {
    const grad = cyl(ctx, x, bw, [[0, '#050A18'], [0.25, '#2F5FD0'], [0.5, '#1B3A9A'], [1, '#050A18']]);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(x, y, bw, len, 4);
    ctx.fill();
    // polarity stripe
    ctx.fillStyle = cyl(ctx, x + bw - 9, 7, [[0, '#9CA3AF'], [0.5, '#F1F5F9'], [1, '#9CA3AF']]);
    ctx.fillRect(x + bw - 9, y + 4, 7, len - 8);
    ctx.fillStyle = '#0F172A';
    for (let i = 0; i < Math.floor((len - 12) / 9); i += 1) ctx.fillRect(x + bw - 7, y + 8 + i * 9, 3, 1.4);
    // crimp rims and top sheen
    const rim = cyl(ctx, x, bw, [[0, '#6B7280'], [0.4, '#E5E7EB'], [1, '#4B5563']]);
    ctx.fillStyle = rim;
    ctx.fillRect(x, y, bw, 3);
    ctx.fillRect(x, y + len - 3, bw, 3);
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.fillRect(x + 4, y + 5, 1.6, len - 10);
  } else if (kind === 'inductor') {
    // axial ferrite choke: dark core, copper turns
    ctx.fillStyle = cyl(ctx, x, bw, [[0, '#0B1220'], [0.4, '#3B4658'], [1, '#0B1220']]);
    ctx.beginPath();
    ctx.roundRect(x, y, bw, len, 6);
    ctx.fill();
    const turns = Math.max(3, Math.floor((len - 8) / 5.2));
    for (let t = 0; t < turns; t += 1) {
      const ty = y + 4 + (t * (len - 8)) / turns;
      ctx.strokeStyle = cyl(ctx, x, bw, [[0, '#7C2D12'], [0.4, '#FDBA74'], [1, '#7C2D12']]);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x - 0.5, ty + 1.8);
      ctx.lineTo(x + bw + 0.5, ty - 1.2);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(x + 3, y + 3, 1.4, len - 6);
  } else {
    // ceramic disc / MLCC: tan body, dark marking
    const g = ctx.createRadialGradient(cx - bw * 0.2, y + len * 0.35, 2, cx, y + len / 2, bw * 0.8);
    g.addColorStop(0, '#F9C97C');
    g.addColorStop(0.55, '#D98E3A');
    g.addColorStop(1, '#8A4E16');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(x, y, bw, len, [bw / 2, bw / 2, 6, 6]);
    ctx.fill();
    ctx.fillStyle = 'rgba(60, 28, 6, 0.8)';
    ctx.font = '700 8px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('104', cx, y + len * 0.58);
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.beginPath();
    ctx.ellipse(cx - bw * 0.22, y + len * 0.3, 2.4, len * 0.2, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 0.8;
  ctx.restore();
}

/**
 * A column of series-mounted parts filling y0..y1 (the end touching the gap is always a body).
 * `fromTop` = hangs from the top rail, the gap edge is y1.
 */
export function drawPartColumn(
  ctx: CanvasRenderingContext2D,
  x: number,
  w: number,
  y0: number,
  y1: number,
  kind: PartKind,
  variant: number,
): void {
  const h = y1 - y0;
  if (h < 6) return;
  const cx = x + w / 2;
  const target = kind === 'ceramic' ? 34 : kind === 'resistor' ? 62 : 54;
  const lead = 7;
  const n = Math.max(1, Math.round((h + lead) / (target + lead)));
  const len = (h - lead * (n - 1)) / n;
  // soft shadow on the glass
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(x + 4, y0, w, h);
  ctx.restore();
  // lead wire through the whole column
  ctx.fillStyle = cyl(ctx, cx - 1.6, 3.2, [[0, '#64748B'], [0.5, '#F1F5F9'], [1, '#475569']]);
  ctx.fillRect(cx - 1.6, y0, 3.2, h);
  for (let i = 0; i < n; i += 1) {
    drawBody(ctx, kind, cx, y0 + i * (len + lead), len, w, variant + i);
  }
}

export interface PartGate {
  x: number;
  w: number;
  gapCenterY: number;
  gapH: number;
  kind: PartKind;
  variant: number;
  coinY: number;
  coinTaken: boolean;
  passed: boolean;
}

/** Far parallax: ghost waveforms and a coarse graticule that drift slower than the gates (depth). */
export function drawParallax(ctx: CanvasRenderingContext2D, w: number, h: number, scroll: number, time: number, col: string): void {
  ctx.save();
  ctx.lineWidth = 1;
  // far coarse vertical divisions
  const far = w / 5;
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.07)';
  ctx.beginPath();
  for (let x = -((scroll * 0.25) % far); x < w; x += far) {
    ctx.moveTo(Math.round(x) + 0.5, RAIL_H);
    ctx.lineTo(Math.round(x) + 0.5, h - RAIL_H);
  }
  ctx.stroke();
  // two ghost waveforms at different speeds
  for (let k = 0; k < 2; k += 1) {
    const sp = k === 0 ? 0.18 : 0.38;
    ctx.globalAlpha = k === 0 ? 0.1 : 0.16;
    ctx.strokeStyle = col;
    ctx.lineWidth = k === 0 ? 3 : 1.4;
    ctx.beginPath();
    const base = h * (k === 0 ? 0.34 : 0.7);
    const amp = h * (k === 0 ? 0.07 : 0.05);
    for (let x = 0; x <= w; x += 6) {
      const u = x + scroll * sp;
      const y = base + amp * Math.sin(u * 0.022 + k) + amp * 0.4 * Math.sin(u * 0.057 + time * 0.4);
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** Glowing clipping bars on both gap edges: soft light spilling into the gap, hot rims. */
export function drawGateGlow(
  ctx: CanvasRenderingContext2D,
  x: number,
  w: number,
  topEdge: number,
  botEdge: number,
  h: number,
  col: string,
  pulse: number,
): void {
  const cx = x + w / 2;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const spill = 26;
  for (const [edge, dir] of [[topEdge, 1], [botEdge, -1]] as const) {
    const g = ctx.createLinearGradient(0, edge, 0, edge + dir * spill);
    g.addColorStop(0, 'rgba(246, 226, 156, 0.30)');
    g.addColorStop(1, 'rgba(246, 226, 156, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - 6, dir > 0 ? edge : edge - spill, w + 12, spill);
    ctx.fillStyle = `rgba(255, 240, 190, ${0.55 + 0.25 * pulse})`;
    ctx.fillRect(x - 1, edge - (dir > 0 ? 1.5 : 0), w + 2, 1.5);
  }
  // faint beam of light across the gap (the trigger window)
  ctx.globalAlpha = 0.07 + 0.04 * pulse;
  ctx.fillStyle = col;
  ctx.fillRect(cx - 1, topEdge, 2, botEdge - topEdge);
  ctx.restore();
  void h;
}
