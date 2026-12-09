/* Canvas rendering helpers of Beamformer Defender: cached static radar layer and source sprites. */

export type SourceIcon = 'voice' | 'phone' | 'siren' | 'keyboard' | 'coffee' | 'engine' | 'boss';

export const ICON_LABEL: Record<SourceIcon, string> = {
  voice: 'VOX',
  phone: 'PHONE',
  siren: 'SIREN',
  keyboard: 'KEYS',
  coffee: 'CAFFÈ',
  engine: 'ENG',
  boss: 'SIREN BOSS',
};

export const ICON_RIM: Record<SourceIcon, string> = {
  voice: '#22D3EE',
  phone: '#F87171',
  siren: '#EF4444',
  keyboard: '#FB7185',
  coffee: '#F87171',
  engine: '#FB923C',
  boss: '#FF3B4E',
};

export interface RadarGeom {
  cx: number;
  cy: number;
  /** outer bezel radius */
  R: number;
  /** radar disc radius (= MAX_DIST) */
  inner: number;
}

export function radarGeom(w: number, h: number): RadarGeom {
  const R = Math.max(60, Math.min(w, h) / 2 - 3);
  return { cx: w / 2, cy: h / 2, R, inner: R * 0.9 };
}

function metalRing(ctx: CanvasRenderingContext2D, g: RadarGeom): void {
  const { cx, cy, R, inner } = g;
  const lg = ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
  lg.addColorStop(0, '#DCE4EE');
  lg.addColorStop(0.22, '#8695AB');
  lg.addColorStop(0.5, '#2B3A50');
  lg.addColorStop(0.78, '#6E7F96');
  lg.addColorStop(1, '#161F2D');
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fillStyle = lg;
  ctx.fill();
  // brushed lines on the bezel
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.arc(cx, cy, inner, 0, Math.PI * 2, true);
  ctx.clip();
  ctx.lineWidth = 0.6;
  for (let r = inner; r < R; r += 1.3) {
    ctx.strokeStyle = r % 2.6 < 1.3 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.10)';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
  // outer edge highlight and inner gold ring
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = 'rgba(240,246,255,0.55)';
  ctx.beginPath();
  ctx.arc(cx, cy, R - 0.6, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#D4AF37';
  ctx.beginPath();
  ctx.arc(cx, cy, inner + 1, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(0,0,0,0.7)';
  ctx.beginPath();
  ctx.arc(cx, cy, inner - 0.5, 0, Math.PI * 2);
  ctx.stroke();
}

function bezelMarks(ctx: CanvasRenderingContext2D, g: RadarGeom): void {
  const { cx, cy, R, inner } = g;
  const mid = (R + inner) / 2;
  // degree ticks (screen angle: 0 deg = right, clockwise), skipped at the screws (45 deg multiples)
  for (let deg = 0; deg < 360; deg += 10) {
    if (deg % 45 === 0 && deg % 90 !== 0) continue;
    if (deg % 90 === 0) continue;
    const a = (deg * Math.PI) / 180;
    const major = deg % 30 === 0;
    const r0 = inner + (major ? 2.5 : 4);
    const r1 = inner + (major ? 8 : 7);
    ctx.strokeStyle = major ? 'rgba(10,18,30,0.95)' : 'rgba(10,18,30,0.65)';
    ctx.lineWidth = major ? 1.3 : 0.9;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }
  ctx.font = '700 10px ui-monospace, Menlo, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(246,226,156,0.8)';
  const labels: [number, string][] = [
    [0, '0°'],
    [90, '90°'],
    [180, '180°'],
    [270, '270°'],
  ];
  for (const [deg, t] of labels) {
    const a = (deg * Math.PI) / 180;
    ctx.fillText(t, cx + Math.cos(a) * (inner - 14), cy + Math.sin(a) * (inner - 14));
  }
  // slotted screws at the diagonals
  for (const deg of [45, 135, 225, 315]) {
    const a = (deg * Math.PI) / 180;
    const sx = cx + Math.cos(a) * mid;
    const sy = cy + Math.sin(a) * mid;
    const sg = ctx.createRadialGradient(sx - 1, sy - 1, 0.5, sx, sy, 4.6);
    sg.addColorStop(0, '#F1F5F9');
    sg.addColorStop(0.6, '#8A98AD');
    sg.addColorStop(1, '#3A485C');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(sx, sy, 4.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.75)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(sx - Math.cos(a + 0.7) * 3.2, sy - Math.sin(a + 0.7) * 3.2);
    ctx.lineTo(sx + Math.cos(a + 0.7) * 3.2, sy + Math.sin(a + 0.7) * 3.2);
    ctx.stroke();
  }
}

function discSurface(ctx: CanvasRenderingContext2D, g: RadarGeom): void {
  const { cx, cy, inner } = g;
  const rg = ctx.createRadialGradient(cx - inner * 0.25, cy - inner * 0.3, inner * 0.1, cx, cy, inner);
  rg.addColorStop(0, '#16304D');
  rg.addColorStop(0.65, '#0A1829');
  rg.addColorStop(1, '#050B15');
  ctx.beginPath();
  ctx.arc(cx, cy, inner, 0, Math.PI * 2);
  ctx.fillStyle = rg;
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, inner, 0, Math.PI * 2);
  ctx.clip();
  // brushed metal: fine concentric grain
  ctx.lineWidth = 0.7;
  for (let r = 3; r < inner; r += 2.1) {
    const v = (Math.sin(r * 12.9898) * 43758.5453) % 1;
    ctx.strokeStyle = v > 0 ? `rgba(160,190,230,${0.02 + 0.03 * v})` : `rgba(0,0,0,${0.05 + 0.08 * -v})`;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  // soft specular sweep
  const sg = ctx.createLinearGradient(cx - inner, cy - inner, cx + inner, cy + inner);
  sg.addColorStop(0, 'rgba(255,255,255,0.09)');
  sg.addColorStop(0.35, 'rgba(255,255,255,0)');
  sg.addColorStop(0.75, 'rgba(255,255,255,0)');
  sg.addColorStop(1, 'rgba(120,170,255,0.05)');
  ctx.fillStyle = sg;
  ctx.fillRect(cx - inner, cy - inner, inner * 2, inner * 2);
  // range rings + spokes
  ctx.strokeStyle = 'rgba(34,211,238,0.20)';
  ctx.lineWidth = 1;
  for (const f of [0.25, 0.5, 0.75]) {
    ctx.beginPath();
    ctx.arc(cx, cy, inner * f, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(34,211,238,0.10)';
  for (let i = 0; i < 12; i += 1) {
    const a = (i * Math.PI) / 6;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * inner * 0.1, cy + Math.sin(a) * inner * 0.1);
    ctx.lineTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    ctx.stroke();
  }
  // vignette
  const vg = ctx.createRadialGradient(cx, cy, inner * 0.7, cx, cy, inner);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.45)');
  ctx.fillStyle = vg;
  ctx.fillRect(cx - inner, cy - inner, inner * 2, inner * 2);
  ctx.restore();
}

/** Static layer: dark plate, steel bezel with ticks and screws, brushed radar disc. */
export function buildBaseLayer(w: number, h: number, dpr: number, hubR: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.scale(dpr, dpr);
  const g = radarGeom(w, h);
  const pg = ctx.createLinearGradient(0, 0, w, h);
  pg.addColorStop(0, '#0C1829');
  pg.addColorStop(1, '#040810');
  ctx.fillStyle = pg;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(255,255,255,0.018)';
  ctx.lineWidth = 1;
  for (let y = 0; y < h; y += 3) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(w, y + 0.5);
    ctx.stroke();
  }
  // drop shadow of the bezel
  const sh = ctx.createRadialGradient(g.cx, g.cy, g.R * 0.96, g.cx, g.cy, g.R * 1.06);
  sh.addColorStop(0, 'rgba(0,0,0,0.55)');
  sh.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.arc(g.cx, g.cy, g.R * 1.06, 0, Math.PI * 2);
  ctx.fill();
  metalRing(ctx, g);
  discSurface(ctx, g);
  bezelMarks(ctx, g);
  // hub plate
  const hg = ctx.createRadialGradient(g.cx - 2, g.cy - 2, 1, g.cx, g.cy, hubR);
  hg.addColorStop(0, '#E8D9A0');
  hg.addColorStop(0.5, '#8C7A3A');
  hg.addColorStop(1, '#2A2410');
  ctx.fillStyle = hg;
  ctx.beginPath();
  ctx.arc(g.cx, g.cy, hubR * 0.55, 0, Math.PI * 2);
  ctx.fill();
  return c;
}

function medallion(ctx: CanvasRenderingContext2D, r: number, rim: string): void {
  const bg = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r);
  bg.addColorStop(0, '#2A3C57');
  bg.addColorStop(1, '#0A1322');
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, r * 0.11);
  ctx.strokeStyle = rim;
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.9, Math.PI * 1.1, Math.PI * 1.7);
  ctx.stroke();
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

function metalFill(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c0: string, c1: string): CanvasGradient {
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, c0);
  g.addColorStop(1, c1);
  return g;
}

function drawIcon(ctx: CanvasRenderingContext2D, kind: SourceIcon, r: number): void {
  const u = r / 10;
  ctx.save();
  ctx.scale(u, u);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  switch (kind) {
    case 'voice': {
      const hs = [3, 6, 9, 5.5, 8, 4, 2.4];
      const cols = ['#7DF9FF', '#22D3EE'];
      hs.forEach((hh, i) => {
        const x = -6.6 + i * 2.2;
        ctx.fillStyle = cols[i % 2];
        rrect(ctx, x - 0.8, -hh / 2 - 0.2, 1.6, hh + 0.4, 0.8);
        ctx.fill();
      });
      break;
    }
    case 'phone': {
      ctx.fillStyle = metalFill(ctx, -4, -7, 8, 14, '#CBD5E1', '#475569');
      rrect(ctx, -4, -7, 8, 14, 1.8);
      ctx.fill();
      ctx.fillStyle = '#0B1220';
      rrect(ctx, -3, -5.6, 6, 9.6, 0.9);
      ctx.fill();
      ctx.fillStyle = '#F87171';
      ctx.fillRect(-2.2, -4.6, 4.4, 1.6);
      ctx.beginPath();
      ctx.arc(0, 5.4, 0.9, 0, Math.PI * 2);
      ctx.fillStyle = '#94A3B8';
      ctx.fill();
      ctx.strokeStyle = '#FCA5A5';
      ctx.lineWidth = 0.9;
      for (const k of [1, 2]) {
        ctx.beginPath();
        ctx.arc(5.2, -3, 1.6 * k, -0.9, 0.9);
        ctx.stroke();
      }
      break;
    }
    case 'siren':
    case 'boss': {
      ctx.fillStyle = metalFill(ctx, -6, 3, 12, 4, '#94A3B8', '#334155');
      rrect(ctx, -6.5, 3.2, 13, 3.8, 1);
      ctx.fill();
      const dg = ctx.createLinearGradient(-5, -6, 5, 3);
      dg.addColorStop(0, '#FFD1D1');
      dg.addColorStop(0.4, '#EF4444');
      dg.addColorStop(1, '#7F1D1D');
      ctx.fillStyle = dg;
      ctx.beginPath();
      ctx.moveTo(-5, 3.2);
      ctx.arc(0, 3.2, 5, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#FCA5A5';
      ctx.lineWidth = 1;
      for (const a of [-2.4, -1.57, -0.74]) {
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 6.8, 3.2 + Math.sin(a) * 6.8);
        ctx.lineTo(Math.cos(a) * 9, 3.2 + Math.sin(a) * 9);
        ctx.stroke();
      }
      break;
    }
    case 'keyboard': {
      ctx.fillStyle = metalFill(ctx, -8, -4.5, 16, 9, '#94A3B8', '#334155');
      rrect(ctx, -8, -4.5, 16, 9, 1.4);
      ctx.fill();
      ctx.fillStyle = '#E2E8F0';
      for (let row = 0; row < 3; row += 1) {
        for (let col = 0; col < 5; col += 1) {
          if (row === 2 && col > 0 && col < 4) continue;
          ctx.fillRect(-6.8 + col * 2.8, -3.4 + row * 2.8, 2.2, 2);
        }
      }
      ctx.fillRect(-3.8, 2.2, 7.4, 2);
      break;
    }
    case 'coffee': {
      ctx.fillStyle = metalFill(ctx, -7, -7, 14, 14, '#94A3B8', '#334155');
      rrect(ctx, -7, -7.5, 14, 14.5, 1.6);
      ctx.fill();
      ctx.fillStyle = '#0B1220';
      rrect(ctx, -5.2, -5.6, 10.4, 5, 1);
      ctx.fill();
      ctx.fillStyle = '#F87171';
      ctx.beginPath();
      ctx.arc(3.4, -3.1, 0.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#F1F5F9';
      rrect(ctx, -2.6, 1.2, 5.2, 4.2, 0.8);
      ctx.fill();
      ctx.strokeStyle = '#F1F5F9';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.arc(2.9, 3.2, 1.3, -1.4, 1.4);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(226,232,240,0.7)';
      ctx.beginPath();
      ctx.moveTo(-1, 0.6);
      ctx.bezierCurveTo(-2, -0.8, 0, -1.2, -1, -2.4);
      ctx.stroke();
      break;
    }
    case 'engine': {
      ctx.fillStyle = metalFill(ctx, -6, -6, 12, 12, '#FDBA74', '#9A3412');
      const teeth = 8;
      ctx.beginPath();
      for (let i = 0; i < teeth * 2; i += 1) {
        const a0 = (i / (teeth * 2)) * Math.PI * 2;
        const rr = i % 2 === 0 ? 7.6 : 5.6;
        const a1 = ((i + 1) / (teeth * 2)) * Math.PI * 2;
        ctx.lineTo(Math.cos(a0) * rr, Math.sin(a0) * rr);
        ctx.lineTo(Math.cos(a1) * rr, Math.sin(a1) * rr);
      }
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#0B1220';
      ctx.beginPath();
      ctx.arc(0, 0, 2.6, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }
  ctx.restore();
}

/** Cached medallion sprite (square canvas, side = 2*r*dpr + padding). Draw centred with drawSprite. */
export function buildSprite(kind: SourceIcon, r: number, dpr: number): HTMLCanvasElement {
  const pad = 3;
  const side = Math.ceil((r + pad) * 2);
  const c = document.createElement('canvas');
  c.width = Math.round(side * dpr);
  c.height = Math.round(side * dpr);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.scale(dpr, dpr);
  ctx.translate(side / 2, side / 2);
  medallion(ctx, r, ICON_RIM[kind]);
  drawIcon(ctx, kind, r * 0.78);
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
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, side, side);
  return c;
}
