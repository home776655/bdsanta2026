/* Bug Invaders sprites: everything is drawn ONCE into offscreen canvases (no shadowBlur per frame). */
import type { BugKind, PowerUpKind } from './bugLogic';

export const BUG_W = 36;
export const BUG_H = 32;
export const SHIP_W = 44;
export const SHIP_H = 56;
export const BOSS_W = 156;
export const BOSS_H = 70;
export const CAPSULE = 26;

export const BUG_COLORS: Record<BugKind, string> = {
  NullPtr: '#00E6FF',
  RaceCond: '#D4AF37',
  MemLeak: '#A855F7',
  Heisenbug: '#10B981',
};

type Ctx = CanvasRenderingContext2D;

function mk(wWorld: number, hWorld: number, k: number): { c: HTMLCanvasElement; g: Ctx } {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(wWorld * k));
  c.height = Math.max(1, Math.ceil(hWorld * k));
  const g = c.getContext('2d') as Ctx;
  g.scale(k, k);
  g.translate(wWorld / 2, hWorld / 2);
  return { c, g };
}

function glossy(g: Ctx, x: number, y: number, rx: number, ry: number, c0: string, c1: string, c2: string, rot = 0) {
  const gr = g.createRadialGradient(x - rx * 0.35, y - ry * 0.45, 0.4, x, y, Math.max(rx, ry) * 1.15);
  gr.addColorStop(0, c0);
  gr.addColorStop(0.42, c1);
  gr.addColorStop(1, c2);
  g.fillStyle = gr;
  g.beginPath();
  g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.16)';
  g.lineWidth = 0.5;
  g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.6)';
  g.beginPath();
  g.ellipse(x - rx * 0.3, y - ry * 0.52, rx * 0.34, ry * 0.15, -0.45, 0, Math.PI * 2);
  g.fill();
}

function eye(g: Ctx, x: number, y: number, r: number, color: string) {
  const gr = g.createRadialGradient(x, y, 0, x, y, r * 2.2);
  gr.addColorStop(0, '#FFFFFF');
  gr.addColorStop(0.3, color);
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.beginPath();
  g.arc(x, y, r * 2.2, 0, Math.PI * 2);
  g.fill();
}

/** Articulated leg: hip -> knee -> foot, dark chitin with a light edge. */
function leg(g: Ctx, hx: number, hy: number, kx: number, ky: number, fx: number, fy: number, col: string) {
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = '#05080F';
  g.lineWidth = 1.7;
  g.beginPath();
  g.moveTo(hx, hy);
  g.lineTo(kx, ky);
  g.lineTo(fx, fy);
  g.stroke();
  g.strokeStyle = col;
  g.lineWidth = 0.8;
  g.stroke();
}

function wing(g: Ctx, x: number, y: number, len: number, wid: number, rot: number, tint: string) {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  const gr = g.createLinearGradient(0, 0, len, 0);
  gr.addColorStop(0, tint);
  gr.addColorStop(0.5, 'rgba(255,255,255,0.22)');
  gr.addColorStop(1, 'rgba(180,240,255,0.06)');
  g.fillStyle = gr;
  g.beginPath();
  g.ellipse(len / 2, 0, len / 2, wid / 2, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.35)';
  g.lineWidth = 0.4;
  g.stroke();
  g.beginPath();
  g.moveTo(1, 0);
  g.lineTo(len * 0.9, 0);
  g.stroke();
  g.restore();
}

function drawBug(g: Ctx, kind: BugKind, f: number) {
  const s = f === 0 ? 1 : -1;
  const col = BUG_COLORS[kind];
  if (kind === 'NullPtr') {
    for (const side of [-1, 1]) for (let i = 0; i < 3; i += 1) {
      const y = -2 + i * 5;
      leg(g, side * 6, y, side * (11 + s * 1.2), y + (i - 1) * 2 - 1, side * (14 + s * 1.5), y + (i - 1) * 3 + 3 * s, col);
    }
    glossy(g, 0, -9, 5, 4.2, '#E8FBFF', '#2BC8E8', '#06323F');
    // mandibles
    g.strokeStyle = '#BDEBF5';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(-2, -13); g.lineTo(-3.5, -17); g.moveTo(2, -13); g.lineTo(3.5, -17);
    g.stroke();
    glossy(g, 0, 3, 11, 12, '#BFF6FF', '#0FA9CC', '#04202B');
    g.strokeStyle = 'rgba(2,20,28,0.9)';
    g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(0, -8); g.lineTo(0, 14); g.stroke();
    g.fillStyle = 'rgba(2,20,28,0.55)';
    g.beginPath(); g.ellipse(0, -3, 7, 2, 0, Math.PI, 0); g.fill();
    eye(g, -2.4, -9.5, 1.1, '#FF4D6D'); eye(g, 2.4, -9.5, 1.1, '#FF4D6D');
  } else if (kind === 'RaceCond') {
    wing(g, -2, -1, 17, 7, Math.PI - 0.5 - s * 0.35, 'rgba(255,225,140,0.55)');
    wing(g, 2, -1, 17, 7, 0.5 + s * 0.35, 'rgba(255,225,140,0.55)');
    wing(g, -2, 1, 12, 5, Math.PI - 0.15 - s * 0.3, 'rgba(255,225,140,0.4)');
    wing(g, 2, 1, 12, 5, 0.15 + s * 0.3, 'rgba(255,225,140,0.4)');
    for (const side of [-1, 1]) for (let i = 0; i < 3; i += 1) {
      leg(g, side * 2, -4 + i * 3, side * (6 + s), -2 + i * 3.5, side * (8 + s), 2 + i * 4 + s, '#F6E29C');
    }
    glossy(g, 0, 9, 5.2, 9, '#FFF1B8', '#D4AF37', '#4B3508');
    g.fillStyle = 'rgba(20,12,0,0.8)';
    for (const y of [6, 10, 14]) { g.beginPath(); g.ellipse(0, y, 5, 1.1, 0, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = '#E8E8F0';
    g.beginPath(); g.moveTo(-0.8, 17.5); g.lineTo(0.8, 17.5); g.lineTo(0, 21); g.fill();
    glossy(g, 0, -1, 4.6, 4.2, '#FFE9A0', '#C69A22', '#3A2A04');
    glossy(g, 0, -8, 4.4, 3.8, '#FFF1B8', '#B88A1C', '#33260A');
    eye(g, -2.4, -8.6, 1.3, '#FF3B30'); eye(g, 2.4, -8.6, 1.3, '#FF3B30');
    g.strokeStyle = '#F6E29C'; g.lineWidth = 0.6;
    g.beginPath(); g.moveTo(-1.5, -11); g.quadraticCurveTo(-5, -15, -7, -14); g.moveTo(1.5, -11); g.quadraticCurveTo(5, -15, 7, -14); g.stroke();
  } else if (kind === 'MemLeak') {
    for (const side of [-1, 1]) for (let i = 0; i < 4; i += 1) {
      const y = -6 + i * 5;
      leg(g, side * 9, y, side * (14 + s), y + (i < 2 ? -3 : 3), side * (16.5 + s * 0.8), y + (i < 2 ? -1 : 6) + s, '#D8B4FE');
    }
    glossy(g, 0, 2, 13.5, 13, '#F1DCFF', '#9B3FE0', '#2A0B45');
    // swollen abdomen plates
    g.strokeStyle = 'rgba(30,6,50,0.6)'; g.lineWidth = 0.7;
    for (const r of [4, 8, 11.5]) { g.beginPath(); g.ellipse(0, 2, r, r * 0.95, 0, Math.PI * 0.12, Math.PI * 0.88); g.stroke(); }
    g.fillStyle = 'rgba(190,255,120,0.55)';
    for (const [x, y, r] of [[-5, 7, 1.6], [4, 9, 1.2], [6, 3, 1]] as const) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
    glossy(g, 0, -12, 4.6, 3.6, '#F1DCFF', '#8B33D0', '#2A0B45');
    eye(g, -2.3, -12.6, 1.1, '#B6FF3B'); eye(g, 2.3, -12.6, 1.1, '#B6FF3B');
  } else {
    // Heisenbug: moth with big iridescent wings
    const wv = 1 + s * 0.08;
    for (const side of [-1, 1]) {
      g.save();
      g.scale(side, 1);
      const gr = g.createLinearGradient(2, 0, 17, 4);
      gr.addColorStop(0, 'rgba(120,255,200,0.75)');
      gr.addColorStop(0.55, 'rgba(16,185,129,0.45)');
      gr.addColorStop(1, 'rgba(0,230,255,0.15)');
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(2, -3);
      g.quadraticCurveTo(14 * wv, -16, 17 * wv, -5);
      g.quadraticCurveTo(16 * wv, 3, 8, 6);
      g.quadraticCurveTo(15 * wv, 12, 9, 15);
      g.quadraticCurveTo(3, 11, 2, 4);
      g.closePath();
      g.fill();
      g.strokeStyle = 'rgba(210,255,240,0.5)'; g.lineWidth = 0.5; g.stroke();
      g.beginPath(); g.moveTo(3, -2); g.lineTo(14, -8); g.moveTo(3, 1); g.lineTo(13, 2); g.moveTo(3, 4); g.lineTo(9, 11); g.stroke();
      g.fillStyle = 'rgba(240,255,250,0.45)';
      g.beginPath(); g.arc(11, -4, 2.1, 0, Math.PI * 2); g.fill();
      g.restore();
    }
    glossy(g, 0, 3, 3.4, 10, '#C8FFE9', '#12A06E', '#052A1C');
    glossy(g, 0, -8, 3.6, 3.2, '#C8FFE9', '#0E8A5E', '#052A1C');
    eye(g, -1.7, -8.6, 1, '#00E6FF'); eye(g, 1.7, -8.6, 1, '#00E6FF');
    g.strokeStyle = '#7CF7C4'; g.lineWidth = 0.6;
    g.beginPath(); g.moveTo(-1, -11); g.quadraticCurveTo(-4, -16, -8, -15); g.moveTo(1, -11); g.quadraticCurveTo(4, -16, 8, -15); g.stroke();
  }
}

function flashed(src: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  const g = c.getContext('2d') as Ctx;
  g.drawImage(src, 0, 0);
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = 'rgba(255,255,255,0.42)';
  g.fillRect(0, 0, c.width, c.height);
  return c;
}

function drawShip(g: Ctx) {
  // wing blades
  for (const side of [-1, 1]) {
    g.save();
    g.scale(side, 1);
    const gr = g.createLinearGradient(2, -4, 20, 18);
    gr.addColorStop(0, '#2C4268');
    gr.addColorStop(0.5, '#16233D');
    gr.addColorStop(1, '#070D1A');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(3, -6); g.lineTo(20, 14); g.lineTo(19, 21); g.lineTo(9, 17); g.lineTo(3, 20); g.closePath();
    g.fill();
    g.strokeStyle = '#D4AF37'; g.lineWidth = 0.9;
    g.beginPath(); g.moveTo(3.5, -5); g.lineTo(19.8, 14); g.stroke();
    g.strokeStyle = 'rgba(160,200,255,0.35)'; g.lineWidth = 0.5;
    g.beginPath(); g.moveTo(5, 4); g.lineTo(16, 16); g.stroke();
    g.fillStyle = '#00E6FF';
    g.fillRect(17, 15.5, 2, 1.4);
    g.restore();
  }
  // fuselage
  const fg = g.createLinearGradient(-6, 0, 6, 0);
  fg.addColorStop(0, '#0A1224');
  fg.addColorStop(0.35, '#3B5A8C');
  fg.addColorStop(0.55, '#1A2B4A');
  fg.addColorStop(1, '#070D1A');
  g.fillStyle = fg;
  g.beginPath();
  g.moveTo(0, -26); g.quadraticCurveTo(6.5, -10, 6.5, 8); g.lineTo(4.5, 21); g.lineTo(-4.5, 21); g.lineTo(-6.5, 8); g.quadraticCurveTo(-6.5, -10, 0, -26);
  g.fill();
  g.strokeStyle = 'rgba(212,175,55,0.9)'; g.lineWidth = 0.7; g.stroke();
  // gold chevron
  g.strokeStyle = '#F6E29C'; g.lineWidth = 1.1;
  g.beginPath(); g.moveTo(-4, 9); g.lineTo(0, 5); g.lineTo(4, 9); g.stroke();
  // canopy
  const cg = g.createLinearGradient(-3, -16, 3, -2);
  cg.addColorStop(0, '#E6FCFF'); cg.addColorStop(0.35, '#2BD0F0'); cg.addColorStop(1, '#06304A');
  g.fillStyle = cg;
  g.beginPath(); g.ellipse(0, -8, 3.4, 8, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.7)';
  g.beginPath(); g.ellipse(-1.1, -11, 0.9, 3.4, 0.1, 0, Math.PI * 2); g.fill();
  // nozzles
  g.fillStyle = '#05080F';
  g.fillRect(-4.3, 19.5, 3.2, 3);
  g.fillRect(1.1, 19.5, 3.2, 3);
  g.fillStyle = '#7A8CB0';
  g.fillRect(-4.3, 19.5, 3.2, 0.7);
  g.fillRect(1.1, 19.5, 3.2, 0.7);
}

function drawBoss(g: Ctx, omega: boolean) {
  const hi = omega ? '#7A3A2A' : '#4A5F86';
  const mid = omega ? '#33161A' : '#1B2A47';
  const lo = omega ? '#120508' : '#070D1A';
  const accent = omega ? '#FF4D4D' : '#00E6FF';
  // cables
  g.strokeStyle = '#05080F'; g.lineWidth = 2.4; g.lineCap = 'round';
  for (const x of [-52, -26, 0, 26, 52]) {
    g.beginPath(); g.moveTo(x, 20); g.quadraticCurveTo(x + (x % 2 ? 9 : -9), 30, x * 1.1, 34); g.stroke();
  }
  g.strokeStyle = accent; g.lineWidth = 0.6;
  for (const x of [-52, -26, 0, 26, 52]) {
    g.beginPath(); g.moveTo(x, 20); g.quadraticCurveTo(x + (x % 2 ? 9 : -9), 30, x * 1.1, 34); g.stroke();
  }
  const bg = g.createLinearGradient(0, -28, 0, 24);
  bg.addColorStop(0, hi); bg.addColorStop(0.18, mid); bg.addColorStop(1, lo);
  g.fillStyle = bg;
  g.beginPath(); g.roundRect(-72, -28, 144, 50, 7); g.fill();
  g.strokeStyle = '#D4AF37'; g.lineWidth = 1.3; g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 0.6;
  g.beginPath(); g.moveTo(-68, -26.5); g.lineTo(68, -26.5); g.stroke();
  // panel seams + rivets
  g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 0.8;
  for (const x of [-36, 0, 36]) { g.beginPath(); g.moveTo(x, -26); g.lineTo(x, 20); g.stroke(); }
  g.fillStyle = '#9FB0CF';
  for (const x of [-68, 68]) for (const y of [-24, 18]) { g.beginPath(); g.arc(x, y, 1.1, 0, Math.PI * 2); g.fill(); }
  // vents with glow
  for (const x of [-54, -18, 18, 54]) {
    const vg = g.createLinearGradient(0, -14, 0, 4);
    vg.addColorStop(0, '#05080F'); vg.addColorStop(1, omega ? '#7F1D1D' : '#064E5C');
    g.fillStyle = vg;
    g.fillRect(x - 11, -14, 22, 18);
    g.strokeStyle = accent; g.lineWidth = 0.5;
    for (let i = 0; i < 4; i += 1) { g.beginPath(); g.moveTo(x - 10, -12 + i * 4.5); g.lineTo(x + 10, -12 + i * 4.5); g.stroke(); }
  }
  // central eye
  eye(g, 0, -4, 7, omega ? '#FF2D2D' : '#00E6FF');
  g.fillStyle = '#05080F'; g.beginPath(); g.ellipse(0, -4, 2, 5.5, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = omega ? '#FFD0D0' : '#E6FCFF'; g.beginPath(); g.ellipse(-0.6, -5.5, 0.7, 2, 0, 0, Math.PI * 2); g.fill();
  // gun pods
  for (const x of [-64, 64]) {
    g.fillStyle = '#0B1220'; g.fillRect(x - 3, 20, 6, 10);
    g.fillStyle = accent; g.fillRect(x - 1.5, 28, 3, 2);
  }
}

function streak(wWorld: number, hWorld: number, k: number, rgb: string): HTMLCanvasElement {
  const { c, g } = mk(wWorld, hWorld, k);
  const hw = wWorld / 2;
  const hh = hWorld / 2;
  const gr = g.createLinearGradient(0, -hh, 0, hh);
  gr.addColorStop(0, `rgba(${rgb},0)`);
  gr.addColorStop(0.55, `rgba(${rgb},0.55)`);
  gr.addColorStop(1, `rgba(${rgb},0.95)`);
  g.fillStyle = gr;
  g.beginPath(); g.ellipse(0, 0, hw, hh, 0, 0, Math.PI * 2); g.fill();
  const core = g.createLinearGradient(0, -hh, 0, hh);
  core.addColorStop(0, 'rgba(255,255,255,0)');
  core.addColorStop(0.6, 'rgba(255,255,255,0.9)');
  core.addColorStop(1, 'rgba(255,255,255,1)');
  g.fillStyle = core;
  g.beginPath(); g.ellipse(0, hh * 0.15, hw * 0.35, hh * 0.85, 0, 0, Math.PI * 2); g.fill();
  return c;
}

function orb(r: number, k: number, rgb: string): HTMLCanvasElement {
  const { c, g } = mk(r * 2, r * 2, k);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, r);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.3, `rgba(${rgb},0.95)`);
  gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr;
  g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
  return c;
}

function capsule(kind: PowerUpKind, k: number): HTMLCanvasElement {
  const { c, g } = mk(CAPSULE, CAPSULE, k);
  const col = { DOUBLE: '#00E6FF', TRIPLE: '#FBBF24', BEAM: '#F472B6', SHIELD: '#10B981' }[kind];
  const halo = g.createRadialGradient(0, 0, 3, 0, 0, 13);
  halo.addColorStop(0, 'rgba(255,255,255,0.35)'); halo.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = halo; g.beginPath(); g.arc(0, 0, 13, 0, Math.PI * 2); g.fill();
  glossy(g, 0, 0, 9, 9, '#FFFFFF', col, '#0A1224');
  g.strokeStyle = '#F6E29C'; g.lineWidth = 1; g.beginPath(); g.arc(0, 0, 9.5, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = '#06101E'; g.fillStyle = '#06101E'; g.lineWidth = 1.5; g.lineCap = 'round';
  if (kind === 'DOUBLE') { g.beginPath(); g.moveTo(-2.6, 4); g.lineTo(-2.6, -4); g.moveTo(2.6, 4); g.lineTo(2.6, -4); g.stroke(); }
  else if (kind === 'TRIPLE') { g.beginPath(); g.moveTo(0, 4); g.lineTo(0, -4.5); g.moveTo(-1, 4); g.lineTo(-4.5, -3); g.moveTo(1, 4); g.lineTo(4.5, -3); g.stroke(); }
  else if (kind === 'BEAM') { g.lineWidth = 2.6; g.beginPath(); g.moveTo(0, 5); g.lineTo(0, -4); g.stroke(); g.beginPath(); g.moveTo(-3, -2); g.lineTo(0, -5.5); g.lineTo(3, -2); g.closePath(); g.fill(); }
  else { g.beginPath(); g.moveTo(0, -5); g.lineTo(4.5, -3); g.lineTo(3.5, 2.5); g.lineTo(0, 5.5); g.lineTo(-3.5, 2.5); g.lineTo(-4.5, -3); g.closePath(); g.stroke(); }
  return c;
}

const GLYPHS = '01{}<>/;=()[]$#&*+-';

function backgrounds(pw: number, ph: number, k: number) {
  const mkTile = () => {
    const c = document.createElement('canvas');
    c.width = pw; c.height = ph;
    return { c, g: c.getContext('2d') as Ctx };
  };
  let seed = 1337;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const far = mkTile();
  const sky = far.g.createLinearGradient(0, 0, 0, ph);
  sky.addColorStop(0, '#040810'); sky.addColorStop(0.55, '#08122A'); sky.addColorStop(1, '#0B1D3A');
  far.g.fillStyle = sky; far.g.fillRect(0, 0, pw, ph);
  for (const [fx, fy, rr, col] of [[0.2, 0.25, 0.5, '0,230,255'], [0.85, 0.6, 0.55, '168,85,247'], [0.4, 0.95, 0.45, '212,175,55']] as const) {
    const gr = far.g.createRadialGradient(fx * pw, fy * ph, 0, fx * pw, fy * ph, rr * pw);
    gr.addColorStop(0, `rgba(${col},0.10)`); gr.addColorStop(1, `rgba(${col},0)`);
    far.g.fillStyle = gr; far.g.fillRect(0, 0, pw, ph);
  }
  for (let i = 0; i < 70; i += 1) {
    far.g.fillStyle = `rgba(200,225,255,${0.2 + rnd() * 0.35})`;
    const s = (0.5 + rnd() * 0.7) * k;
    far.g.fillRect(rnd() * pw, rnd() * ph, s, s);
  }
  const rain = mkTile();
  rain.g.font = `${Math.round(9 * k)}px "JetBrains Mono", monospace`;
  rain.g.textAlign = 'center';
  const colW = 17 * k;
  for (let x = colW / 2; x < pw; x += colW) {
    if (rnd() < 0.35) continue;
    const len = 5 + Math.floor(rnd() * 9);
    const y0 = rnd() * (ph - len * 11 * k - 20 * k) + 10 * k;
    for (let i = 0; i < len; i += 1) {
      const a = (i / len) * 0.22 + (i === len - 1 ? 0.18 : 0);
      rain.g.fillStyle = i === len - 1 ? `rgba(160,255,230,${a})` : `rgba(0,230,255,${a})`;
      rain.g.fillText(GLYPHS[Math.floor(rnd() * GLYPHS.length)], x, y0 + i * 11 * k);
    }
  }
  const near = mkTile();
  for (let i = 0; i < 26; i += 1) {
    const s = (0.9 + rnd() * 1.1) * k;
    near.g.fillStyle = `rgba(235,245,255,${0.5 + rnd() * 0.4})`;
    near.g.fillRect(rnd() * pw, rnd() * ph, s, s * (2 + rnd() * 3));
  }
  return { far: far.c, rain: rain.c, near: near.c };
}

export interface SpriteSet {
  k: number;
  bug: Record<BugKind, HTMLCanvasElement[]>;
  bugHit: Record<BugKind, HTMLCanvasElement[]>;
  boss: HTMLCanvasElement[];
  bossHit: HTMLCanvasElement[];
  ship: HTMLCanvasElement;
  flame: HTMLCanvasElement;
  streak: Record<'SINGLE' | 'DOUBLE' | 'TRIPLE' | 'BEAM', HTMLCanvasElement>;
  orb: Record<BugKind | 'boss', HTMLCanvasElement>;
  capsule: Record<PowerUpKind, HTMLCanvasElement>;
  glow: HTMLCanvasElement;
  bgFar: HTMLCanvasElement;
  bgRain: HTMLCanvasElement;
  bgNear: HTMLCanvasElement;
}

export function buildSprites(k: number, pw: number, ph: number): SpriteSet {
  const kinds: BugKind[] = ['NullPtr', 'RaceCond', 'MemLeak', 'Heisenbug'];
  const bug = {} as Record<BugKind, HTMLCanvasElement[]>;
  const bugHit = {} as Record<BugKind, HTMLCanvasElement[]>;
  for (const kind of kinds) {
    bug[kind] = [0, 1].map((f) => { const { c, g } = mk(BUG_W, BUG_H, k); drawBug(g, kind, f); return c; });
    bugHit[kind] = bug[kind].map(flashed);
  }
  const boss = [false, true].map((om) => { const { c, g } = mk(BOSS_W, BOSS_H, k); drawBoss(g, om); return c; });
  const ship = (() => { const { c, g } = mk(SHIP_W, SHIP_H, k); drawShip(g); return c; })();
  const flame = (() => {
    const { c, g } = mk(8, 24, k);
    const gr = g.createLinearGradient(0, -12, 0, 12);
    gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.3, 'rgba(120,235,255,0.85)'); gr.addColorStop(1, 'rgba(0,150,255,0)');
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(-3, -12); g.quadraticCurveTo(-4, 4, 0, 12); g.quadraticCurveTo(4, 4, 3, -12); g.closePath(); g.fill();
    return c;
  })();
  const glow = (() => {
    const { c, g } = mk(64, 64, k);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 32);
    gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.25, 'rgba(255,200,90,0.6)'); gr.addColorStop(1, 'rgba(255,120,30,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 32, 0, Math.PI * 2); g.fill();
    return c;
  })();
  const bgs = backgrounds(pw, ph, k);
  return {
    k, bug, bugHit, boss, bossHit: boss.map(flashed), ship, flame, glow,
    streak: {
      SINGLE: streak(4, 22, k, '246,200,70'),
      DOUBLE: streak(4, 22, k, '0,230,255'),
      TRIPLE: streak(4.5, 20, k, '251,191,36'),
      BEAM: streak(10, 46, k, '244,114,182'),
    },
    orb: {
      NullPtr: orb(7, k, '0,230,255'), RaceCond: orb(7, k, '255,190,60'), MemLeak: orb(9, k, '190,90,255'),
      Heisenbug: orb(7, k, '60,255,170'), boss: orb(9, k, '255,70,70'),
    },
    capsule: { DOUBLE: capsule('DOUBLE', k), TRIPLE: capsule('TRIPLE', k), BEAM: capsule('BEAM', k), SHIELD: capsule('SHIELD', k) },
    bgFar: bgs.far, bgRain: bgs.rain, bgNear: bgs.near,
  };
}

/** Small data URLs of the bugs for the level intro card. */
export function bugIconUrls(): Record<BugKind | 'boss', string> {
  const out = {} as Record<BugKind | 'boss', string>;
  for (const kind of ['NullPtr', 'RaceCond', 'MemLeak', 'Heisenbug'] as BugKind[]) {
    const { c, g } = mk(BUG_W, BUG_H, 2);
    drawBug(g, kind, 0);
    out[kind] = c.toDataURL();
  }
  const { c, g } = mk(BOSS_W, BOSS_H, 1);
  drawBoss(g, false);
  out.boss = c.toDataURL();
  return out;
}

