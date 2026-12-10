/* Canvas rendering of PCB Dash: solder mask, silkscreen, real components, copper trace snake, FX. */
import type { Cell, GameState, Layout, Obstacle } from './pcbDashLogic';
import { ACTIVE_PARTS, mulberry32 } from './pcbDashLogic';

export interface BoardTheme {
  code: string;
  title: string;
  mask: [string, string, string]; // light, mid, dark
  trace: string; // hidden copper seen through the mask
  silk: string;
  accent: string;
}

export const THEMES: readonly BoardTheme[] = [
  { code: 'AUDIO_PRE', title: 'Rev.1 · FR4 verde', mask: ['#1d8a4f', '#0f6a3a', '#06331d'], trace: '#34b274', silk: '#f4f7f5', accent: '#34D399' },
  { code: 'DSP_CORE', title: 'Rev.2 · nero opaco', mask: ['#3a3f46', '#252a30', '#0e1013'], trace: '#59616b', silk: '#e9edf1', accent: '#94A3B8' },
  { code: 'CLK_TREE', title: 'Rev.3 · blu cobalto', mask: ['#2d6fc4', '#1b4f9c', '#0a2557'], trace: '#5a9be6', silk: '#f2f7ff', accent: '#60A5FA' },
  { code: 'DAC_OUT', title: 'Rev.4 · rosso', mask: ['#c8323a', '#a01c24', '#580c11'], trace: '#e0696e', silk: '#fff3f1', accent: '#F87171' },
  { code: 'EMI_LAB', title: 'Rev.5 · viola ENIG', mask: ['#6a3fa5', '#4b2a7a', '#220f3b'], trace: '#9068cc', silk: '#f6f0ff', accent: '#C4B5FD' },
];

export const PART_REFS = ['R7', 'C12', 'D3', 'L2', 'R14', 'C21'];
const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace';

type Ctx = CanvasRenderingContext2D;

export interface Metrics {
  W: number;
  H: number;
  sx: number;
  sy: number;
  u: number;
}

export function metrics(W: number, H: number, l: { cols: number; rows: number }): Metrics {
  const sx = W / l.cols;
  const sy = H / l.rows;
  return { W, H, sx, sy, u: Math.min(sx, sy) };
}

function rr(c: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  c.beginPath();
  c.moveTo(x + rad, y);
  c.arcTo(x + w, y, x + w, y + h, rad);
  c.arcTo(x + w, y + h, x, y + h, rad);
  c.arcTo(x, y + h, x, y, rad);
  c.arcTo(x, y, x + w, y, rad);
  c.closePath();
}

function lin(c: Ctx, x0: number, y0: number, x1: number, y1: number, stops: [number, string][]): CanvasGradient {
  const g = c.createLinearGradient(x0, y0, x1, y1);
  stops.forEach(([o, col]) => g.addColorStop(o, col));
  return g;
}

function goldGrad(c: Ctx, x: number, y: number, w: number, h: number): CanvasGradient {
  return lin(c, x, y, x + w, y + h, [
    [0, '#fff1b8'],
    [0.35, '#e6b94a'],
    [0.7, '#b8862a'],
    [1, '#f0cf6e'],
  ]);
}

function silverGrad(c: Ctx, x: number, y: number, w: number, h: number): CanvasGradient {
  return lin(c, x, y, x + w, y + h, [
    [0, '#f4f6f8'],
    [0.5, '#a9b2bc'],
    [1, '#dfe4e9'],
  ]);
}

function drawVia(c: Ctx, x: number, y: number, r: number): void {
  const ring = c.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
  ring.addColorStop(0, '#fff1b8');
  ring.addColorStop(0.6, '#d9a93f');
  ring.addColorStop(1, '#8a5d17');
  c.fillStyle = ring;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#05070a';
  c.beginPath();
  c.arc(x, y, r * 0.45, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = 'rgba(255,255,255,0.35)';
  c.lineWidth = 0.6;
  c.beginPath();
  c.arc(x, y, r * 0.45, Math.PI * 0.9, Math.PI * 1.7);
  c.stroke();
}

function drawHiddenTraces(c: Ctx, m: Metrics, l: Layout, theme: BoardTheme, rnd: () => number): void {
  const { sx, sy, u } = m;
  const dirs: [number, number][] = [
    [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1],
  ];
  const traces: { pts: [number, number][] }[] = [];
  const count = Math.round((l.cols * l.rows) / 11);
  for (let i = 0; i < count; i += 1) {
    let gx = 1 + Math.floor(rnd() * (l.cols - 2));
    let gy = 1 + Math.floor(rnd() * (l.rows - 2));
    let d = Math.floor(rnd() * 8);
    const pts: [number, number][] = [[(gx + 0.5) * sx, (gy + 0.5) * sy]];
    const segs = 2 + Math.floor(rnd() * 3);
    for (let s = 0; s < segs; s += 1) {
      const len = 1 + Math.floor(rnd() * 5);
      gx = Math.max(0, Math.min(l.cols - 1, gx + dirs[d][0] * len));
      gy = Math.max(0, Math.min(l.rows - 1, gy + dirs[d][1] * len));
      pts.push([(gx + 0.5) * sx, (gy + 0.5) * sy]);
      d = (d + (rnd() < 0.5 ? 1 : 7)) % 8;
    }
    traces.push({ pts });
  }
  const path = (pts: [number, number][], dx = 0, dy = 0) => {
    c.beginPath();
    pts.forEach(([x, y], i) => (i ? c.lineTo(x + dx, y + dy) : c.moveTo(x + dx, y + dy)));
  };
  c.lineJoin = 'round';
  c.lineCap = 'round';
  for (const t of traces) {
    path(t.pts, 0.8, 1);
    c.strokeStyle = 'rgba(0,0,0,0.28)';
    c.lineWidth = u * 0.2;
    c.stroke();
    path(t.pts);
    c.strokeStyle = theme.trace;
    c.globalAlpha = 0.3;
    c.lineWidth = u * 0.15;
    c.stroke();
    c.globalAlpha = 0.16;
    c.strokeStyle = '#ffffff';
    c.lineWidth = u * 0.05;
    path(t.pts, -0.5, -0.6);
    c.stroke();
    c.globalAlpha = 1;
    // end lands
    const e = t.pts[t.pts.length - 1];
    c.fillStyle = theme.trace;
    c.globalAlpha = 0.5;
    c.beginPath();
    c.arc(e[0], e[1], u * 0.17, 0, Math.PI * 2);
    c.fill();
    c.globalAlpha = 1;
  }
  // vias
  const vias = Math.round(count * 0.8);
  for (let i = 0; i < vias; i += 1) {
    const x = (1 + rnd() * (l.cols - 2)) * sx;
    const y = (1 + rnd() * (l.rows - 2)) * sy;
    drawVia(c, x, y, u * 0.15);
  }
}

function shadowBox(c: Ctx, x: number, y: number, w: number, h: number, r: number, blur = 6): void {
  c.save();
  c.shadowColor = 'rgba(0,0,0,0.55)';
  c.shadowBlur = blur;
  c.shadowOffsetX = 1.5;
  c.shadowOffsetY = 3;
  c.fillStyle = 'rgba(0,0,0,0.6)';
  rr(c, x, y, w, h, r);
  c.fill();
  c.restore();
}

function drawChip(c: Ctx, m: Metrics, o: Obstacle, theme: BoardTheme): void {
  const { sx, sy, u } = m;
  const X = o.x * sx;
  const Y = o.y * sy;
  const W = o.w * sx;
  const H = o.h * sy;
  const quad = o.kind === 'qfp';
  const leg = u * 0.26;
  const bx = X + (quad || W >= H ? leg : u * 0.1);
  const by = Y + (quad || H > W ? leg : u * 0.1);
  const bw = W - 2 * (quad || W >= H ? leg : u * 0.1);
  const bh = H - 2 * (quad || H > W ? leg : u * 0.1);
  const pinW = u * 0.13;
  const pitch = u * 0.3;
  // legs (tinned)
  const legRect = (x: number, y: number, w: number, h: number) => {
    c.fillStyle = silverGrad(c, x, y, w, h);
    c.fillRect(x, y, w, h);
    c.fillStyle = 'rgba(0,0,0,0.25)';
    c.fillRect(x + 0.5, y + h - 0.8, w - 1, 0.8);
  };
  const horiz = quad || W >= H; // legs on left/right edges
  const vert = quad || H > W; // legs on top/bottom edges
  if (horiz) {
    for (let y = by + pitch * 0.5; y < by + bh - pitch * 0.2; y += pitch) {
      legRect(X + u * 0.02, y, leg + u * 0.06, pinW);
      legRect(X + W - leg - u * 0.08, y, leg + u * 0.06, pinW);
    }
  }
  if (vert) {
    for (let x = bx + pitch * 0.5; x < bx + bw - pitch * 0.2; x += pitch) {
      legRect(x, Y + u * 0.02, pinW, leg + u * 0.06);
      legRect(x, Y + H - leg - u * 0.08, pinW, leg + u * 0.06);
    }
  }
  shadowBox(c, bx, by, bw, bh, u * 0.1);
  c.fillStyle = lin(c, bx, by, bx + bw, by + bh, [[0, '#3a3f48'], [0.45, '#1b1e24'], [1, '#0b0c10']]);
  rr(c, bx, by, bw, bh, u * 0.1);
  c.fill();
  c.strokeStyle = 'rgba(255,255,255,0.22)';
  c.lineWidth = 1;
  rr(c, bx + 0.5, by + 0.5, bw - 1, bh - 1, u * 0.1);
  c.stroke();
  // moulding sheen
  c.fillStyle = lin(c, bx, by, bx, by + bh * 0.6, [[0, 'rgba(255,255,255,0.14)'], [1, 'rgba(255,255,255,0)']]);
  rr(c, bx + 1, by + 1, bw - 2, bh * 0.55, u * 0.08);
  c.fill();
  // pin 1 dot + marking
  c.fillStyle = 'rgba(255,255,255,0.5)';
  c.beginPath();
  c.arc(bx + u * 0.3, by + u * 0.3, u * 0.08, 0, Math.PI * 2);
  c.fill();
  if (o.name) {
    c.fillStyle = 'rgba(235,240,245,0.78)';
    c.font = `700 10px ${MONO}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(o.name, bx + bw / 2, by + bh / 2 + 1);
  }
  void theme;
}

function drawElco(c: Ctx, m: Metrics, o: Obstacle): void {
  const { sx, sy, u } = m;
  const cx = (o.x + o.w / 2) * sx;
  const cy = (o.y + o.h / 2) * sy;
  const r = Math.min(o.w * sx, o.h * sy) * 0.46;
  c.save();
  c.shadowColor = 'rgba(0,0,0,0.55)';
  c.shadowBlur = 7;
  c.shadowOffsetY = 3;
  c.fillStyle = '#16181c';
  c.beginPath();
  c.arc(cx, cy, r, 0, Math.PI * 2);
  c.fill();
  c.restore();
  const body = c.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r);
  body.addColorStop(0, '#2e3a4a');
  body.addColorStop(0.7, '#171d27');
  body.addColorStop(1, '#0a0d12');
  c.fillStyle = body;
  c.beginPath();
  c.arc(cx, cy, r, 0, Math.PI * 2);
  c.fill();
  // aluminium top
  const top = c.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.05, cx, cy, r * 0.8);
  top.addColorStop(0, '#f2f4f7');
  top.addColorStop(0.55, '#aab3bd');
  top.addColorStop(1, '#6b7580');
  c.fillStyle = top;
  c.beginPath();
  c.arc(cx, cy, r * 0.8, 0, Math.PI * 2);
  c.fill();
  // vent score
  c.strokeStyle = 'rgba(40,48,58,0.65)';
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(cx - r * 0.5, cy - r * 0.2);
  c.lineTo(cx + r * 0.5, cy + r * 0.3);
  c.moveTo(cx - r * 0.5, cy + r * 0.3);
  c.lineTo(cx + r * 0.5, cy - r * 0.2);
  c.stroke();
  // polarity band
  c.fillStyle = 'rgba(15,20,28,0.85)';
  c.beginPath();
  c.arc(cx, cy, r * 0.97, Math.PI * 0.62, Math.PI * 1.0);
  c.arc(cx, cy, r * 0.8, Math.PI * 1.0, Math.PI * 0.62, true);
  c.fill();
  c.fillStyle = '#e5e7eb';
  c.font = `700 10px ${MONO}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('−', cx - r * 0.78, cy + r * 0.45);
  void u;
}

function drawXtal(c: Ctx, m: Metrics, o: Obstacle): void {
  const { sx, sy, u } = m;
  const X = o.x * sx + u * 0.12;
  const Y = o.y * sy + u * 0.16;
  const W = o.w * sx - u * 0.24;
  const H = o.h * sy - u * 0.32;
  shadowBox(c, X, Y, W, H, Math.min(W, H) * 0.45);
  const horiz = W >= H;
  c.fillStyle = horiz
    ? lin(c, X, Y, X, Y + H, [[0, '#ffffff'], [0.35, '#c9d0d8'], [0.7, '#8e98a4'], [1, '#d6dce2']])
    : lin(c, X, Y, X + W, Y, [[0, '#ffffff'], [0.35, '#c9d0d8'], [0.7, '#8e98a4'], [1, '#d6dce2']]);
  rr(c, X, Y, W, H, Math.min(W, H) * 0.45);
  c.fill();
  c.strokeStyle = 'rgba(30,38,48,0.6)';
  c.lineWidth = 1;
  rr(c, X + 0.5, Y + 0.5, W - 1, H - 1, Math.min(W, H) * 0.45);
  c.stroke();
  c.fillStyle = 'rgba(20,28,38,0.75)';
  c.font = `700 10px ${MONO}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('16M', X + W / 2, Y + H / 2 + 1);
}

function drawHeader(c: Ctx, m: Metrics, o: Obstacle): void {
  const { sx, sy, u } = m;
  const X = o.x * sx + u * 0.08;
  const Y = o.y * sy + u * 0.08;
  const W = o.w * sx - u * 0.16;
  const H = o.h * sy - u * 0.16;
  shadowBox(c, X, Y, W, H, u * 0.06);
  c.fillStyle = lin(c, X, Y, X + W, Y + H, [[0, '#2c2f36'], [1, '#0d0e12']]);
  rr(c, X, Y, W, H, u * 0.06);
  c.fill();
  c.strokeStyle = 'rgba(255,255,255,0.2)';
  c.lineWidth = 1;
  rr(c, X + 0.5, Y + 0.5, W - 1, H - 1, u * 0.06);
  c.stroke();
  const n = o.w >= o.h ? o.w : o.h;
  for (let i = 0; i < n; i += 1) {
    const cx = o.w >= o.h ? (o.x + i + 0.5) * sx : X + W / 2;
    const cy = o.w >= o.h ? Y + H / 2 : (o.y + i + 0.5) * sy;
    const s = u * 0.34;
    c.fillStyle = goldGrad(c, cx - s / 2, cy - s / 2, s, s);
    c.fillRect(cx - s / 2, cy - s / 2, s, s);
    c.fillStyle = '#07090c';
    c.fillRect(cx - s * 0.2, cy - s * 0.2, s * 0.4, s * 0.4);
    c.fillStyle = 'rgba(255,255,255,0.5)';
    c.fillRect(cx - s / 2, cy - s / 2, s, 1);
  }
}

function drawHole(c: Ctx, m: Metrics, o: Obstacle): void {
  const { sx, sy, u } = m;
  const cx = (o.x + 0.5) * sx;
  const cy = (o.y + 0.5) * sy;
  const r = u * 0.42;
  c.fillStyle = goldGrad(c, cx - r, cy - r, r * 2, r * 2);
  c.beginPath();
  c.arc(cx, cy, r, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = 'rgba(80,50,10,0.7)';
  c.lineWidth = 1;
  c.stroke();
  c.fillStyle = '#04060a';
  c.beginPath();
  c.arc(cx, cy, r * 0.55, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = 'rgba(255,255,255,0.3)';
  c.beginPath();
  c.arc(cx, cy, r * 0.55, Math.PI * 0.85, Math.PI * 1.65);
  c.stroke();
}

/** Static board layer: mask, hidden copper, silkscreen, components, lighting. Drawn once per level/size. */
export function drawBoard(c: Ctx, m: Metrics, l: Layout, theme: BoardTheme): void {
  const { W, H, sx, sy, u } = m;
  const rnd = mulberry32(l.level * 977 + l.cols * 13 + l.rows);
  // solder mask with light falling from top-left
  c.fillStyle = lin(c, 0, 0, W, H, [[0, theme.mask[0]], [0.5, theme.mask[1]], [1, theme.mask[2]]]);
  c.fillRect(0, 0, W, H);
  // micro texture (orange-peel)
  const dots = Math.min(9000, Math.round((W * H) / 22));
  for (let i = 0; i < dots; i += 1) {
    c.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.07)';
    c.fillRect(rnd() * W, rnd() * H, 1.2, 1.2);
  }
  drawHiddenTraces(c, m, l, theme, rnd);
  // silkscreen outlines first (under components)
  c.strokeStyle = theme.silk;
  c.globalAlpha = 0.8;
  c.lineWidth = 1.2;
  for (const o of l.obstacles) {
    if (o.kind === 'hole') continue;
    const p = u * 0.1;
    c.strokeRect(o.x * sx - p, o.y * sy - p, o.w * sx + 2 * p, o.h * sy + 2 * p);
  }
  c.globalAlpha = 1;
  for (const o of l.obstacles) {
    if (o.kind === 'qfp' || o.kind === 'soic') drawChip(c, m, o, theme);
    else if (o.kind === 'elco') drawElco(c, m, o);
    else if (o.kind === 'xtal') drawXtal(c, m, o);
    else if (o.kind === 'header') drawHeader(c, m, o);
    else drawHole(c, m, o);
  }
  // reference designators
  c.fillStyle = theme.silk;
  c.font = `700 10px ${MONO}`;
  c.textAlign = 'left';
  c.textBaseline = 'alphabetic';
  for (const o of l.obstacles) {
    if (o.kind === 'hole') continue;
    c.fillText(o.label, o.x * sx, o.y * sy - u * 0.2);
  }
  // board id
  c.globalAlpha = 0.7;
  c.textAlign = 'center';
  c.fillText(`BDSOUND · ${theme.code} · REV.${l.level}`, W / 2, H - u * 0.28);
  c.globalAlpha = 1;
  // lighting: key light top-left, falloff bottom-right, vignette
  c.fillStyle = lin(c, 0, 0, W * 0.9, H * 0.9, [[0, 'rgba(255,255,255,0.13)'], [0.5, 'rgba(255,255,255,0)'], [1, 'rgba(0,0,0,0.26)']]);
  c.fillRect(0, 0, W, H);
  const vg = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.38)');
  c.fillStyle = vg;
  c.fillRect(0, 0, W, H);
  // board edge depth: inner shadow, chamfer highlight, gold edge plating
  const eg = lin(c, 0, 0, 0, H, [[0, 'rgba(0,0,0,0.5)'], [0.04, 'rgba(0,0,0,0)'], [0.96, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.55)']]);
  c.fillStyle = eg;
  c.fillRect(0, 0, W, H);
  const eg2 = lin(c, 0, 0, W, 0, [[0, 'rgba(0,0,0,0.5)'], [0.04, 'rgba(0,0,0,0)'], [0.96, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.5)']]);
  c.fillStyle = eg2;
  c.fillRect(0, 0, W, H);
  c.strokeStyle = goldGrad(c, 0, 0, W, H);
  c.lineWidth = 2;
  c.strokeRect(1, 1, W - 2, H - 2);
  // board edge bevel
  c.strokeStyle = 'rgba(0,0,0,0.7)';
  c.lineWidth = 3;
  c.strokeRect(1.5, 1.5, W - 3, H - 3);
  c.strokeStyle = 'rgba(255,255,255,0.16)';
  c.lineWidth = 1;
  c.strokeRect(3.5, 3.5, W - 7, H - 7);
}

function partBody(c: Ctx, cx: number, cy: number, u: number, kind: number, t: number): void {
  const padW = u * 0.3;
  const padH = u * 0.62;
  const gap = u * 0.46;
  for (const s of [-1, 1]) {
    const x = cx + s * gap - padW / 2;
    const y = cy - padH / 2;
    c.save();
    c.shadowColor = 'rgba(0,0,0,0.5)';
    c.shadowBlur = 2;
    c.shadowOffsetY = 1;
    c.fillStyle = goldGrad(c, x, y, padW, padH);
    rr(c, x, y, padW, padH, 1.5);
    c.fill();
    c.restore();
  }
  const bw = u * 0.62;
  const bh = u * 0.42;
  const bx = cx - bw / 2;
  const by = cy - bh / 2;
  c.save();
  c.shadowColor = 'rgba(0,0,0,0.6)';
  c.shadowBlur = 3;
  c.shadowOffsetY = 2;
  const k = kind % 4;
  const col: [string, string] =
    k === 0 ? ['#4b4f58', '#15171b'] : k === 1 ? ['#e2b878', '#8f5f2c'] : k === 2 ? ['#7af7c1', '#14996a'] : ['#454a52', '#1c1e23'];
  c.fillStyle = lin(c, bx, by, bx, by + bh, [[0, col[0]], [1, col[1]]]);
  rr(c, bx, by, bw, bh, 2);
  c.fill();
  c.restore();
  // metal end caps
  c.fillStyle = silverGrad(c, bx, by, 3, bh);
  c.fillRect(bx, by, u * 0.1, bh);
  c.fillRect(bx + bw - u * 0.1, by, u * 0.1, bh);
  c.fillStyle = 'rgba(255,255,255,0.45)';
  c.fillRect(bx + u * 0.12, by + 1, bw - u * 0.24, 1.2);
  if (k === 0) {
    c.fillStyle = 'rgba(240,244,248,0.85)';
    c.font = `700 ${Math.max(8, Math.round(u * 0.3))}px ${MONO}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('103', cx, cy + 0.5);
  } else if (k === 2) {
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha = 0.35 + 0.25 * Math.sin(t * 4);
    const g = c.createRadialGradient(cx, cy, 0, cx, cy, u * 0.8);
    g.addColorStop(0, 'rgba(90,255,190,0.9)');
    g.addColorStop(1, 'rgba(90,255,190,0)');
    c.fillStyle = g;
    c.fillRect(cx - u, cy - u, u * 2, u * 2);
    c.restore();
  } else if (k === 3) {
    c.strokeStyle = 'rgba(200,205,215,0.4)';
    c.lineWidth = 1;
    for (let i = -1; i <= 1; i += 1) {
      c.beginPath();
      c.moveTo(cx + i * u * 0.12, by + 2);
      c.lineTo(cx + i * u * 0.12, by + bh - 2);
      c.stroke();
    }
  }
}

export function drawParts(c: Ctx, m: Metrics, s: GameState, theme: BoardTheme, t: number, glow: boolean): void {
  const l = s.layout;
  l.parts.forEach((p, i) => {
    if (s.taken[i] || i >= s.collected + ACTIVE_PARTS) return;
    const cx = (p.x + 0.5) * m.sx;
    const cy = (p.y + 0.5) * m.sy;
    if (glow) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      const a = 0.22 + 0.12 * Math.sin(t * 3 + i);
      const g = c.createRadialGradient(cx, cy, m.u * 0.2, cx, cy, m.u * 1.1);
      g.addColorStop(0, `rgba(0,230,255,${a})`);
      g.addColorStop(1, 'rgba(0,230,255,0)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(cx, cy, m.u * 1.1, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }
    c.save();
    c.strokeStyle = `rgba(120,240,255,${0.35 + 0.25 * Math.sin(t * 5)})`;
    c.lineWidth = 1.5;
    c.beginPath();
    c.arc(cx, cy, m.u * (0.75 + 0.12 * Math.sin(t * 5)), 0, Math.PI * 2);
    c.stroke();
    c.restore();
    partBody(c, cx, cy, m.u, i, t);
    c.fillStyle = theme.silk;
    c.globalAlpha = 0.85;
    c.font = `700 10px ${MONO}`;
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    c.fillText(PART_REFS[i % PART_REFS.length], cx, cy - m.u * 0.46);
    c.globalAlpha = 1;
  });
}

export function drawClk(c: Ctx, m: Metrics, s: GameState, theme: BoardTheme, t: number, glow: boolean): void {
  const l = s.layout;
  const open = s.collected >= s.layout.parts.length;
  const y = (l.clk.y + 0.5) * m.sy;
  const x = l.clk.x * m.sx + m.sx * 0.06;
  const w = m.W - x;
  const h = m.sy * 0.78;
  c.save();
  c.shadowColor = 'rgba(0,0,0,0.55)';
  c.shadowBlur = 4;
  c.shadowOffsetY = 2;
  c.fillStyle = goldGrad(c, x, y - h / 2, w, h);
  rr(c, x, y - h / 2, w + 4, h, 3);
  c.fill();
  c.restore();
  if (!open) {
    c.fillStyle = 'rgba(8,12,20,0.55)';
    rr(c, x, y - h / 2, w + 4, h, 3);
    c.fill();
    c.strokeStyle = 'rgba(255,90,80,0.9)';
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(x + w * 0.2, y - h * 0.25);
    c.lineTo(x + w * 0.7, y + h * 0.25);
    c.moveTo(x + w * 0.7, y - h * 0.25);
    c.lineTo(x + w * 0.2, y + h * 0.25);
    c.stroke();
  } else if (glow) {
    c.save();
    c.globalCompositeOperation = 'lighter';
    const a = 0.55 + 0.3 * Math.sin(t * 6);
    const g = c.createRadialGradient(x + w / 2, y, 0, x + w / 2, y, m.u * 2);
    g.addColorStop(0, `rgba(0,230,255,${a})`);
    g.addColorStop(1, 'rgba(0,230,255,0)');
    c.fillStyle = g;
    c.fillRect(x - m.u * 2, y - m.u * 2, m.u * 4 + w, m.u * 4);
    c.restore();
  }
  c.fillStyle = theme.silk;
  c.font = `800 10px ${MONO}`;
  c.textAlign = 'right';
  c.textBaseline = 'middle';
  c.globalAlpha = 0.92;
  c.fillText(open ? 'CLK_OUT ▶' : 'CLK_OUT', x - 3, y);
  c.globalAlpha = 1;
}

/* ---- snake (copper trace) ---- */

export interface Pt {
  x: number;
  y: number;
}

/** Visual points tail -> head, with interpolation and 45 degree corner chamfers. */
export function snakePath(m: Metrics, s: GameState, prevTail: Cell | null, a: number): Pt[] {
  const cen = (cl: Cell): Pt => ({ x: (cl.x + 0.5) * m.sx, y: (cl.y + 0.5) * m.sy });
  const lerp = (p: Pt, q: Pt, k: number): Pt => ({ x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k });
  const cells = s.cells;
  const n = cells.length;
  const eh = Math.min(1, a * 1.8);
  const head = lerp(cen(cells[1] ?? cells[0]), cen(cells[0]), 1 - (1 - eh) * (1 - eh));
  const pts: Pt[] = [head];
  for (let i = 1; i < n - 1; i += 1) pts.push(cen(cells[i]));
  if (n > 1) pts.push(prevTail ? lerp(cen(prevTail), cen(cells[n - 1]), a) : cen(cells[n - 1]));
  pts.reverse();
  // chamfer interior corners
  const out: Pt[] = [pts[0]];
  const ch = m.u * 0.34;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const p0 = pts[i - 1];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const d1x = p1.x - p0.x;
    const d1y = p1.y - p0.y;
    const d2x = p2.x - p1.x;
    const d2y = p2.y - p1.y;
    const l1 = Math.hypot(d1x, d1y);
    const l2 = Math.hypot(d2x, d2y);
    const straight = Math.abs(d1x * d2y - d1y * d2x) < 1e-3;
    if (straight || l1 < 0.5 || l2 < 0.5) {
      out.push(p1);
      continue;
    }
    const c1 = Math.min(ch, l1 * 0.5);
    const c2 = Math.min(ch, l2 * 0.5);
    out.push({ x: p1.x - (d1x / l1) * c1, y: p1.y - (d1y / l1) * c1 });
    out.push({ x: p1.x + (d2x / l2) * c2, y: p1.y + (d2y / l2) * c2 });
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function pathLen(pts: Pt[]): { cum: number[]; total: number } {
  const cum = [0];
  for (let i = 1; i < pts.length; i += 1) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  return { cum, total: cum[cum.length - 1] };
}

function strokePts(c: Ctx, pts: Pt[], dx = 0, dy = 0): void {
  c.beginPath();
  pts.forEach((p, i) => (i ? c.lineTo(p.x + dx, p.y + dy) : c.moveTo(p.x + dx, p.y + dy)));
}

function subPath(pts: Pt[], cum: number[], s0: number, s1: number): Pt[] {
  const res: Pt[] = [];
  const at = (s: number): Pt => {
    for (let i = 1; i < pts.length; i += 1) {
      if (s <= cum[i]) {
        const k = (s - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]);
        return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * k, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * k };
      }
    }
    return pts[pts.length - 1];
  };
  res.push(at(s0));
  for (let i = 0; i < pts.length; i += 1) if (cum[i] > s0 && cum[i] < s1) res.push(pts[i]);
  res.push(at(s1));
  return res;
}

export interface SnakeFx {
  t: number;
  glow: boolean;
  faultT: number; // seconds since short circuit (-1 none)
  winT: number; // seconds since win (-1 none)
}

export function drawSnake(c: Ctx, m: Metrics, s: GameState, pts: Pt[], fx: SnakeFx): void {
  const u = m.u;
  const w = u * 0.56;
  const { cum, total } = pathLen(pts);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  // cast shadow on the mask
  strokePts(c, pts, 1.5, 3);
  c.strokeStyle = 'rgba(0,0,0,0.5)';
  c.lineWidth = w + 3;
  c.stroke();
  // copper edge (dark), body (lit from top-left), tin finish, specular
  strokePts(c, pts);
  c.strokeStyle = '#5a2f10';
  c.lineWidth = w + 1.8;
  c.stroke();
  strokePts(c, pts);
  c.strokeStyle = lin(c, 0, 0, m.W, m.H, [[0, '#ffc98a'], [0.5, '#d98a3d'], [1, '#a65a22']]);
  c.lineWidth = w;
  c.stroke();
  strokePts(c, pts);
  c.strokeStyle = 'rgba(255,232,190,0.5)';
  c.lineWidth = w * 0.55;
  c.stroke();
  strokePts(c, pts, -w * 0.12, -w * 0.16);
  c.strokeStyle = 'rgba(255,255,255,0.62)';
  c.lineWidth = Math.max(1, w * 0.14);
  c.stroke();
  strokePts(c, pts, w * 0.14, w * 0.2);
  c.strokeStyle = 'rgba(70,30,5,0.45)';
  c.lineWidth = Math.max(1, w * 0.12);
  c.stroke();

  // energised current: bright at the head, fading toward the tail
  if (s.status !== 'fault' && total > 4) {
    const chunks = 10;
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (let k = 0; k < chunks; k += 1) {
      const s0 = (total * k) / chunks;
      const s1 = (total * (k + 1)) / chunks;
      const f = (k + 1) / chunks;
      const sp = subPath(pts, cum, s0, s1);
      if (fx.glow) {
        strokePts(c, sp);
        c.strokeStyle = `rgba(0,190,255,${0.08 + 0.3 * f * f})`;
        c.lineWidth = w * 1.8;
        c.stroke();
      }
      strokePts(c, sp);
      c.strokeStyle = `rgba(90,235,255,${0.1 + 0.5 * f * f})`;
      c.lineWidth = w * 0.62;
      c.stroke();
    }
    c.restore();
  }
  const dead = s.status === 'fault';
  const won = s.status === 'won';
  // signal pulses tail -> head
  if (!dead && total > 4) {
    const pulseLen = u * 2.4;
    const period = total + u * 3;
    const speed = u * 9;
    const n = Math.max(1, Math.round(total / (u * 7)));
    for (let k = 0; k < n; k += 1) {
      const head = (fx.t * speed + (k * period) / n) % period;
      const s1 = Math.min(total, head);
      const s0 = Math.max(0, head - pulseLen);
      if (s1 - s0 < 1) continue;
      const sp = subPath(pts, cum, s0, s1);
      if (fx.glow) {
        c.save();
        c.globalCompositeOperation = 'lighter';
        strokePts(c, sp);
        c.strokeStyle = 'rgba(0,200,255,0.35)';
        c.lineWidth = w * 1.9;
        c.stroke();
        c.restore();
      }
      strokePts(c, sp);
      c.strokeStyle = 'rgba(120,245,255,0.9)';
      c.lineWidth = w * 0.42;
      c.stroke();
      strokePts(c, sp);
      c.strokeStyle = 'rgba(255,255,255,0.9)';
      c.lineWidth = w * 0.16;
      c.stroke();
    }
  }
  // level complete: signal lights up the whole route
  if (won && fx.winT >= 0) {
    const front = Math.min(total, (fx.winT / 0.9) * total);
    const sp = subPath(pts, cum, 0, Math.max(0.5, front));
    c.save();
    c.globalCompositeOperation = 'lighter';
    strokePts(c, sp);
    c.strokeStyle = 'rgba(0,210,255,0.55)';
    c.lineWidth = w * 2.4;
    c.stroke();
    strokePts(c, sp);
    c.strokeStyle = 'rgba(160,250,255,0.95)';
    c.lineWidth = w * 0.7;
    c.stroke();
    c.restore();
    strokePts(c, sp);
    c.strokeStyle = '#ffffff';
    c.lineWidth = w * 0.22;
    c.stroke();
  }
  if (dead) {
    const f = Math.max(0, fx.faultT);
    c.save();
    c.globalCompositeOperation = 'lighter';
    strokePts(c, pts);
    c.strokeStyle = `rgba(255,90,40,${Math.max(0, 0.7 - f * 1.2)})`;
    c.lineWidth = w * 1.4;
    c.stroke();
    c.restore();
    strokePts(c, pts);
    c.strokeStyle = `rgba(10,6,4,${Math.min(0.55, f * 0.8)})`;
    c.lineWidth = w;
    c.stroke();
  }
  // head: glowing signal bead
  const h = pts[pts.length - 1];
  if (!dead) {
    const r = u * 0.42;
    if (fx.glow) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      const g = c.createRadialGradient(h.x, h.y, 0, h.x, h.y, r * 3.2);
      g.addColorStop(0, 'rgba(0,230,255,0.75)');
      g.addColorStop(1, 'rgba(0,230,255,0)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(h.x, h.y, r * 3.2, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }
    const bead = c.createRadialGradient(h.x - r * 0.3, h.y - r * 0.35, 0, h.x, h.y, r);
    bead.addColorStop(0, '#ffffff');
    bead.addColorStop(0.35, '#8ff6ff');
    bead.addColorStop(1, '#0aa7c9');
    c.fillStyle = bead;
    c.beginPath();
    c.arc(h.x, h.y, r, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = 'rgba(0,60,80,0.6)';
    c.lineWidth = 1;
    c.stroke();
  }
}

/* ---- particles ---- */

export type PKind = 'spark' | 'smoke' | 'ring' | 'gold';
export interface Particle {
  kind: PKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
}

export function updateParticles(ps: Particle[], dt: number): void {
  for (let i = ps.length - 1; i >= 0; i -= 1) {
    const p = ps[i];
    p.life -= dt;
    if (p.life <= 0) {
      ps.splice(i, 1);
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.kind === 'spark' || p.kind === 'gold') p.vy += 260 * dt;
    if (p.kind === 'smoke') {
      p.vx *= 0.98;
      p.vy *= 0.985;
    }
  }
}

export function spawnShort(ps: Particle[], x: number, y: number, scale: number, u: number): void {
  const rnd = Math.random;
  for (let i = 0; i < Math.round(26 * scale); i += 1) {
    const a = rnd() * Math.PI * 2;
    const sp = 60 + rnd() * 220;
    ps.push({ kind: 'spark', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60, life: 0.4 + rnd() * 0.5, max: 0.9, size: 1 + rnd() * 1.8 });
  }
  for (let i = 0; i < Math.max(4, Math.round(9 * scale)); i += 1) {
    ps.push({ kind: 'smoke', x: x + (rnd() - 0.5) * u * 0.5, y: y + (rnd() - 0.5) * u * 0.3, vx: (rnd() - 0.5) * 22, vy: -(20 + rnd() * 38), life: 1.1 + rnd() * 0.9, max: 2, size: u * (0.5 + rnd() * 0.5) });
  }
  ps.push({ kind: 'ring', x, y, vx: 0, vy: 0, life: 0.35, max: 0.35, size: u * 2.4 });
}

export function spawnCollect(ps: Particle[], x: number, y: number, scale: number, u: number): void {
  for (let i = 0; i < Math.round(14 * scale); i += 1) {
    const a = (i / 14) * Math.PI * 2 + Math.random() * 0.4;
    const sp = 50 + Math.random() * 90;
    ps.push({ kind: 'gold', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30, life: 0.45 + Math.random() * 0.3, max: 0.75, size: 1.2 + Math.random() * 1.4 });
  }
  ps.push({ kind: 'ring', x, y, vx: 0, vy: 0, life: 0.4, max: 0.4, size: u * 1.8 });
}

export function drawParticles(c: Ctx, ps: Particle[]): void {
  for (const p of ps) {
    const k = p.life / p.max;
    if (p.kind === 'smoke') {
      const r = p.size * (1.1 + (1 - k) * 1.5);
      const g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
      g.addColorStop(0, `rgba(190,190,195,${0.42 * k})`);
      g.addColorStop(0.6, `rgba(90,92,98,${0.26 * k})`);
      g.addColorStop(1, 'rgba(60,60,65,0)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(p.x, p.y, r, 0, Math.PI * 2);
      c.fill();
    } else if (p.kind === 'ring') {
      c.strokeStyle = `rgba(255,240,200,${k * 0.9})`;
      c.lineWidth = 2;
      c.beginPath();
      c.arc(p.x, p.y, p.size * (1 - k), 0, Math.PI * 2);
      c.stroke();
    } else {
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.fillStyle = p.kind === 'spark' ? `rgba(255,${Math.round(180 * k + 60)},60,${k})` : `rgba(255,215,110,${k})`;
      c.beginPath();
      c.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }
  }
}
