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

const MONO = '"JetBrains Mono", ui-monospace, monospace';

function txt(g: Ctx, s: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'center', bold = true) {
  g.font = `${bold ? '700 ' : ''}${size}px ${MONO}`;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillStyle = color;
  g.fillText(s, x, y);
}

export const BUG_FRAMES = 4;

/** NullPtr: a pointer arrow diving into a cracked 0x0 void ring. */
function drawNullPtr(g: Ctx, f: number) {
  const cy = 3, R = 11.5;
  const rg = g.createRadialGradient(0, cy, 0, 0, cy, R);
  rg.addColorStop(0, '#000000'); rg.addColorStop(0.68, '#03101B'); rg.addColorStop(0.86, '#0C7E9C'); rg.addColorStop(0.95, '#7FEFFF'); rg.addColorStop(1, '#E6FCFF');
  g.fillStyle = rg;
  g.beginPath(); g.arc(0, cy, R, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(0,230,255,0.75)'; g.lineWidth = 1; g.setLineDash([3, 2.2]); g.lineDashOffset = f * 1.6;
  g.beginPath(); g.arc(0, cy, R - 3, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
  g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 0.8;
  g.beginPath(); g.arc(0, cy, R - 1.2, Math.PI * 1.1, Math.PI * 1.5); g.stroke();
  txt(g, '0x0', 0, cy + 0.5, 6.2, f % 2 ? '#7FEFFF' : '#00E6FF');
  // cracks
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.strokeStyle = '#FF4D6D'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(7, cy - 10); g.lineTo(4.5, cy - 6); g.lineTo(6.5, cy - 3); g.lineTo(3.5, cy + 1); g.stroke();
  g.beginPath(); g.moveTo(-8, cy + 10); g.lineTo(-5, cy + 6); g.lineTo(-7, cy + 3); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 0.35;
  g.beginPath(); g.moveTo(7, cy - 10); g.lineTo(4.5, cy - 6); g.lineTo(6.5, cy - 3); g.stroke();
  // arrow pointing into the void
  const pul = Math.sin(f * Math.PI / 2) * 1.1;
  g.save(); g.translate(-12 + pul * 0.7, -10 + pul * 0.7); g.rotate(Math.PI / 4);
  g.strokeStyle = '#03101B'; g.lineWidth = 3.8; g.beginPath(); g.moveTo(-6, 0); g.lineTo(8, 0); g.stroke();
  g.beginPath(); g.moveTo(5, -4.6); g.lineTo(11.5, 0); g.lineTo(5, 4.6); g.closePath(); g.fillStyle = '#03101B'; g.fill(); g.stroke();
  const ag = g.createLinearGradient(-6, -2, 8, 2); ag.addColorStop(0, '#2BC8E8'); ag.addColorStop(1, '#F2FEFF');
  g.strokeStyle = ag; g.lineWidth = 2; g.beginPath(); g.moveTo(-6, 0); g.lineTo(8, 0); g.stroke();
  g.fillStyle = '#E6FCFF'; g.beginPath(); g.moveTo(5.2, -3.6); g.lineTo(10.4, 0); g.lineTo(5.2, 3.6); g.closePath(); g.fill();
  g.restore();
}

/** NullPtr hit: the ring shatters into the word "null". */
function drawNullHit(g: Ctx, f: number) {
  const cy = 3;
  g.lineCap = 'round';
  for (let i = 0; i < 5; i += 1) {
    const a0 = i * 1.2566 + 0.2, d = 2 + f * 0.8;
    g.save(); g.translate(Math.cos(a0 + 0.6) * d, cy + Math.sin(a0 + 0.6) * d);
    g.strokeStyle = i % 2 ? '#7FEFFF' : '#00E6FF'; g.lineWidth = 2;
    g.beginPath(); g.arc(0, 0, 11, a0, a0 + 0.9); g.stroke();
    g.restore();
  }
  g.fillStyle = 'rgba(0,0,0,0.78)'; g.beginPath(); g.roundRect(-13, cy - 5.5, 26, 11, 2); g.fill();
  txt(g, 'null', f % 2 ? 0.8 : 0, cy + 0.4, 9.5, '#FF4D6D');
  txt(g, 'null', f % 2 ? -0.8 : 0.9, cy + 0.4, 9.5, 'rgba(0,230,255,0.6)');
}

function clockIcon(g: Ctx, x: number, y: number, f: number) {
  g.strokeStyle = '#F6E29C'; g.lineWidth = 1.1;
  g.beginPath(); g.arc(x, y, 4.2, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 1; g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - 3); g.moveTo(x, y); const a = f * 1.1; g.lineTo(x + Math.cos(a) * 2.4, y + Math.sin(a) * 2.4); g.stroke();
}
function lockIcon(g: Ctx, x: number, y: number) {
  g.strokeStyle = '#00E6FF'; g.lineWidth = 1.1;
  g.beginPath(); g.arc(x, y - 1.2, 2.2, Math.PI, 0); g.lineTo(x + 2.2, y + 0.4); g.moveTo(x - 2.2, y - 1.2); g.lineTo(x - 2.2, y + 0.4); g.stroke();
  g.fillStyle = '#00E6FF'; g.beginPath(); g.roundRect(x - 3.4, y + 0.2, 6.8, 4.6, 0.9); g.fill();
  g.fillStyle = '#03101B'; g.fillRect(x - 0.5, y + 1.5, 1, 2);
}

/** RaceCond: two braided thread strands with a clock / lock flickering between them. */
function drawRaceCond(g: Ctx, f: number) {
  const ph = f * 0.9;
  const col = ['#F6C94A', '#00E6FF'];
  const pt = (t: number, s: number) => ({ x: (s ? -1 : 1) * 7 * Math.sin(t / 4.1 + ph), y: t });
  g.lineCap = 'round';
  for (let pass = 0; pass < 2; pass += 1) {
    for (let t = -15; t < 15; t += 1) {
      const front0 = Math.cos((t + 0.5) / 4.1 + ph) > 0;
      for (let s = 0; s < 2; s += 1) {
        const isFront = (s === 0) === front0;
        if (isFront !== (pass === 1)) continue;
        const a = pt(t, s), b = pt(t + 1.2, s);
        g.strokeStyle = '#03101B'; g.lineWidth = 4; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
        g.strokeStyle = col[s]; g.lineWidth = 2.3; g.stroke();
        g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(a.x - 0.5, a.y); g.lineTo(b.x - 0.5, b.y); g.stroke();
      }
    }
  }
  for (const s of [0, 1]) for (const t of [-15, 15]) { const p = pt(t, s); g.fillStyle = col[s]; g.beginPath(); g.arc(p.x, p.y, 1.7, 0, Math.PI * 2); g.fill(); }
  g.globalAlpha = f === 1 || f === 2 ? 1 : 0.55;
  const bg = g.createRadialGradient(-1.5, -1.5, 0.5, 0, 0, 7.5);
  bg.addColorStop(0, '#2A3C66'); bg.addColorStop(1, '#070D1A');
  g.fillStyle = bg; g.beginPath(); g.arc(0, 0, 7, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#D4AF37'; g.lineWidth = 0.9; g.stroke();
  if (f % 2 === 0) clockIcon(g, 0, 0, f); else lockIcon(g, 0, 0);
  g.globalAlpha = 1;
}

/** MemLeak: a RAM module with a 0xDEAD tag, dripping glowing bytes. */
function drawMemLeak(g: Ctx, f: number) {
  const tg = g.createLinearGradient(0, -13, 0, 4);
  tg.addColorStop(0, '#D8A6FF'); tg.addColorStop(0.35, '#8B33D0'); tg.addColorStop(1, '#2A0B45');
  g.fillStyle = tg; g.beginPath(); g.roundRect(-15, -13, 30, 17, 2.5); g.fill();
  g.strokeStyle = 'rgba(240,220,255,0.7)'; g.lineWidth = 0.7; g.stroke();
  g.fillStyle = '#D4AF37';
  for (let i = 0; i < 8; i += 1) g.fillRect(-13.5 + i * 3.8, 4, 2.4, 2.8);
  g.fillStyle = '#2A0B45'; g.fillRect(-1.6, 4, 3.2, 3);
  for (const x of [-12, -3.5, 5]) {
    g.fillStyle = '#0B0414'; g.fillRect(x, -11, 7.5, 5.5);
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(x, -11, 7.5, 0.8);
    g.fillStyle = '#7A3EC0'; g.fillRect(x + 1.2, -9, 1.2, 1.2); g.fillRect(x + 3, -9, 1.2, 1.2);
  }
  txt(g, '0xDEAD', 0, -2.2, 5.4, f % 2 ? '#B6FF3B' : '#E5FFA0');
  g.fillStyle = 'rgba(255,255,255,0.4)'; g.beginPath(); g.ellipse(-8, -12, 5, 0.9, 0, 0, Math.PI * 2); g.fill();
  // leaking bytes
  for (const [x, o, glyph] of [[-9.5, 0, '1'], [0, 5, '0'], [9, 10, '1']] as const) {
    const t = ((f * 4 + o) % 16) / 16;
    const y = 7.5 + t * 8;
    const a = 1 - t * 0.65;
    g.fillStyle = `rgba(182,255,59,${0.35 * a})`; g.fillRect(x - 0.45, 7, 0.9, Math.max(0, y - 7));
    const dg = g.createRadialGradient(x, y, 0, x, y, 3);
    dg.addColorStop(0, `rgba(255,255,255,${a})`); dg.addColorStop(0.35, `rgba(182,255,59,${a * 0.9})`); dg.addColorStop(1, 'rgba(182,255,59,0)');
    g.fillStyle = dg; g.beginPath(); g.arc(x, y, 3, 0, Math.PI * 2); g.fill();
    if (t > 0.45) txt(g, glyph, x + 3.8, y + 0.5, 4.6, `rgba(190,255,90,${a})`);
  }
}

/** Heisenbug: glitching translucent block, chromatic aberration and scanlines. */
function drawHeisenbug(g: Ctx, f: number) {
  const ox = [-2.6, 1.6, 2.8, -1.2][f];
  const block = (dx: number, fill: string) => { g.fillStyle = fill; g.beginPath(); g.roundRect(-11 + dx, -10, 22, 20, 3); g.fill(); };
  g.globalCompositeOperation = 'lighter';
  block(ox, 'rgba(255,40,90,0.5)');
  block(-ox, 'rgba(0,230,255,0.5)');
  block(0, 'rgba(16,185,129,0.55)');
  g.strokeStyle = 'rgba(190,255,230,0.65)'; g.lineWidth = 0.8;
  g.beginPath(); g.roundRect(-11, -10, 22, 20, 3); g.stroke();
  g.strokeStyle = 'rgba(255,70,110,0.55)'; g.beginPath(); g.roundRect(-11 + ox, -10, 22, 20, 3); g.stroke();
  txt(g, '?', ox * 0.5, 0.5, 15, 'rgba(255,255,255,0.9)');
  txt(g, '?', -ox, 0.5, 15, 'rgba(0,230,255,0.5)');
  // glitch slices
  const sl = [[-6, 2.2], [3, 1.6]];
  g.fillStyle = 'rgba(160,255,240,0.65)';
  for (const [y, h] of sl) g.fillRect(-13 + ((f * 5 + y * 3) % 7) - 3, y + (f % 2) * 2, 26, h);
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = 'rgba(0,0,0,0.42)';
  for (let y = -12 + (f % 2); y < 12; y += 3) g.fillRect(-14, y, 28, 1);
  g.globalCompositeOperation = 'source-over';
}

function drawBug(g: Ctx, kind: BugKind, f: number) {
  if (kind === 'NullPtr') drawNullPtr(g, f);
  else if (kind === 'RaceCond') drawRaceCond(g, f);
  else if (kind === 'MemLeak') drawMemLeak(g, f);
  else drawHeisenbug(g, f);
}

function drawBugHit(g: Ctx, kind: BugKind, f: number): boolean {
  if (kind !== 'NullPtr') return false;
  drawNullHit(g, f);
  return true;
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

function crack(g: Ctx, pts: number[][], col: string) {
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.strokeStyle = '#05080F'; g.lineWidth = 2.2;
  g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
  g.strokeStyle = col; g.lineWidth = 0.9; g.stroke();
}

function drawBoss(g: Ctx, omega: boolean) {
  if (omega) {
    // spiky glitch silhouette
    g.fillStyle = '#1A0509';
    g.beginPath(); g.moveTo(-74, -10);
    for (let i = 0; i <= 14; i += 1) g.lineTo(-74 + i * 10.6, i % 2 ? -34 : -26);
    g.lineTo(74, 18);
    for (let i = 14; i >= 0; i -= 1) g.lineTo(-74 + i * 10.6, i % 2 ? 29 : 23);
    g.closePath(); g.fill();
    const bg = g.createLinearGradient(0, -28, 0, 24);
    bg.addColorStop(0, '#7A1F2B'); bg.addColorStop(0.3, '#3A0B14'); bg.addColorStop(1, '#12040A');
    g.fillStyle = bg; g.beginPath(); g.roundRect(-70, -27, 140, 50, 4); g.fill();
    g.strokeStyle = '#FF4D4D'; g.lineWidth = 1.3; g.stroke();
    // scanlines
    g.fillStyle = 'rgba(255,90,90,0.10)';
    for (let y = -26; y < 22; y += 3) g.fillRect(-69, y, 138, 1);
    // error glyphs
    const gl: [string, number, number, number][] = [['0xDEAD', -50, -19, 6], ['kernel panic', 44, -21, 5], ['SIGSEGV', -52, 4, 5.5], ['0x0', 50, 3, 7], ['!', -64, -8, 10], ['!', 64, -8, 10]];
    for (const [s, x, y, sz] of gl) txt(g, s, x, y, sz, 'rgba(255,120,120,0.8)');
    // core
    const cg = g.createRadialGradient(0, -6, 1, 0, -6, 21);
    cg.addColorStop(0, '#FFFFFF'); cg.addColorStop(0.22, '#FF7A7A'); cg.addColorStop(0.6, '#D91A2A'); cg.addColorStop(1, 'rgba(120,0,10,0)');
    g.fillStyle = cg; g.beginPath(); g.arc(0, -6, 21, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#FFD0D0'; g.lineWidth = 1; g.beginPath(); g.arc(0, -6, 12, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#4A0008'; g.beginPath(); g.moveTo(0, -14); g.lineTo(9, 3); g.lineTo(-9, 3); g.closePath(); g.fill();
    txt(g, '!', 0, -3.5, 13, '#FFFFFF');
    // banner
    g.fillStyle = 'rgba(0,0,0,0.78)'; g.fillRect(-52, 9, 104, 11);
    g.strokeStyle = '#FF4D4D'; g.lineWidth = 0.6; g.strokeRect(-52, 9, 104, 11);
    txt(g, 'Segmentation fault', 0, 14.7, 7.4, '#FF6B6B');
    txt(g, 'Segmentation fault', 0.7, 14.7, 7.4, 'rgba(0,230,255,0.45)');
    crack(g, [[-40, -27], [-36, -18], [-42, -10]], '#FFB0B0');
    crack(g, [[34, 23], [38, 16], [33, 11]], '#FFB0B0');
  } else {
    // spaghetti cables behind
    g.lineCap = 'round';
    const loops: number[][] = [[-60, 22, -74, 38, -40, 33], [-30, 22, -22, 40, 8, 33], [20, 22, 46, 40, 58, 30], [58, 22, 80, 36, 66, 33], [-68, -12, -80, -30, -56, -33], [68, -10, 82, -26, 56, -33]];
    for (const [x0, y0, cx, cy, x1, y1] of loops) {
      g.strokeStyle = '#05080F'; g.lineWidth = 3; g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(cx, cy, x1, y1); g.stroke();
      g.strokeStyle = x0 % 3 ? '#8E97AB' : '#D4AF37'; g.lineWidth = 1.2; g.stroke();
    }
    const bg = g.createLinearGradient(-70, 0, 70, 0);
    bg.addColorStop(0, '#1C212C'); bg.addColorStop(0.35, '#4A5367'); bg.addColorStop(0.55, '#343C4E'); bg.addColorStop(1, '#171B25');
    g.fillStyle = bg; g.beginPath(); g.roundRect(-68, -30, 136, 54, 3); g.fill();
    g.strokeStyle = '#D4AF37'; g.lineWidth = 1.2; g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(-67, -29, 134, 1.5);
    // stack trace text
    const lines: [string, string][] = [
      ['Exception in thread "main"', '#FF7A7A'], ['  at Legacy.run(Legacy.java:9001)', '#EEF2FA'], ['  at Util.doStuff(Util.java:42)', '#DCE3F2'],
      ['  at goto_spaghetti(old.c:1998)', '#EEF2FA'], ['// TODO: fix before release', '#7FEFFF'], ['  ... 1337 more', '#9AA3B5'],
    ];
    lines.forEach(([s, c], i) => txt(g, s, -63, -24 + i * 7.2, 5.6, c, 'left', true));
    crack(g, [[-20, -30], [-14, -20], [-22, -10], [-12, 0], [-18, 12], [-10, 24]], '#FF5A5A');
    crack(g, [[44, -30], [38, -18], [48, -8], [40, 6]], '#FF5A5A');
    for (const x of [-64, 64]) { g.fillStyle = '#0B1220'; g.fillRect(x - 3, 22, 6, 9); g.fillStyle = '#00E6FF'; g.fillRect(x - 1.5, 29, 3, 2); }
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

function token(w: number, h: number, k: number, glyph: string, size: number, shard: boolean): HTMLCanvasElement {
  const { c, g } = mk(w, h, k);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, Math.max(w, h) / 2);
  gr.addColorStop(0, 'rgba(255,70,90,0.55)'); gr.addColorStop(1, 'rgba(255,40,60,0)');
  g.fillStyle = gr; g.fillRect(-w / 2, -h / 2, w, h);
  if (shard) {
    g.fillStyle = 'rgba(255,70,90,0.85)';
    g.beginPath(); g.moveTo(0, -h / 2 + 1); g.lineTo(w / 2 - 2, -1); g.lineTo(2, h / 2 - 1); g.lineTo(-w / 2 + 2, 1); g.closePath(); g.fill();
    g.strokeStyle = '#FFD0D0'; g.lineWidth = 0.7; g.stroke();
  }
  txt(g, glyph, 0, 0.5, size, '#FFE6E6');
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

export const FRAGS = [';', '{}', '0x', '}', '<>', '/*', '();'];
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
  const LINES = ['$ ./run --prod', 'Segmentation fault', 'null is not a function', 'ERROR 0x0000007B', 'git push --force', 'TODO: fix later', 'Traceback (most recent call last)', 'undefined is not an object'];
  rain.g.textAlign = 'left';
  rain.g.font = `${Math.round(7.5 * k)}px "JetBrains Mono", monospace`;
  for (let i = 0; i < 9; i += 1) {
    const ln = LINES[Math.floor(rnd() * LINES.length)];
    rain.g.fillStyle = ln.startsWith('Seg') || ln.startsWith('ERR') ? 'rgba(255,90,110,0.16)' : 'rgba(0,230,255,0.13)';
    rain.g.fillText(ln, rnd() * pw * 0.45, (i + rnd() * 0.8) * (ph / 9));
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
  /** Code fragment (`;` `{}` `0x`...) for explosion debris, cached per colour. */
  frag: (color: string, i: number) => HTMLCanvasElement;
  bgFar: HTMLCanvasElement;
  bgRain: HTMLCanvasElement;
  bgNear: HTMLCanvasElement;
}

export function buildSprites(k: number, pw: number, ph: number): SpriteSet {
  const kinds: BugKind[] = ['NullPtr', 'RaceCond', 'MemLeak', 'Heisenbug'];
  const bug = {} as Record<BugKind, HTMLCanvasElement[]>;
  const bugHit = {} as Record<BugKind, HTMLCanvasElement[]>;
  for (const kind of kinds) {
    bug[kind] = Array.from({ length: BUG_FRAMES }, (_, f) => { const { c, g } = mk(BUG_W, BUG_H, k); drawBug(g, kind, f); return c; });
    bugHit[kind] = bug[kind].map((src, f) => {
      const { c, g } = mk(BUG_W, BUG_H, k);
      return drawBugHit(g, kind, f) ? c : flashed(src);
    });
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
  const fragCache = new Map<string, HTMLCanvasElement>();
  const frag = (color: string, i: number) => {
    const key = `${color}|${i % FRAGS.length}`;
    let c = fragCache.get(key);
    if (!c) {
      const m = mk(14, 10, k);
      txt(m.g, FRAGS[i % FRAGS.length], 0, 0.5, 9, color);
      c = m.c;
      fragCache.set(key, c);
    }
    return c;
  };
  const bgs = backgrounds(pw, ph, k);
  return {
    k, bug, bugHit, boss, bossHit: boss.map(flashed), ship, flame, glow, frag,
    streak: {
      SINGLE: streak(4, 22, k, '246,200,70'),
      DOUBLE: streak(4, 22, k, '0,230,255'),
      TRIPLE: streak(4.5, 20, k, '251,191,36'),
      BEAM: streak(10, 46, k, '244,114,182'),
    },
    orb: {
      NullPtr: token(16, 16, k, '!', 13, false), RaceCond: token(22, 12, k, 'Err', 7.5, false), MemLeak: token(22, 12, k, 'OOM', 7, false),
      Heisenbug: token(16, 16, k, '??', 8, false), boss: token(20, 20, k, '!!', 9, true),
    },
    capsule: { DOUBLE: capsule('DOUBLE', k), TRIPLE: capsule('TRIPLE', k), BEAM: capsule('BEAM', k), SHIELD: capsule('SHIELD', k) },
    bgFar: bgs.far, bgRain: bgs.rain, bgNear: bgs.near,
  };
}

/** Small data URLs of the bugs for the level intro card. */
export function bugIconUrls(): Record<BugKind | 'boss' | 'omega', string> {
  const out = {} as Record<BugKind | 'boss' | 'omega', string>;
  for (const kind of ['NullPtr', 'RaceCond', 'MemLeak', 'Heisenbug'] as BugKind[]) {
    const { c, g } = mk(BUG_W, BUG_H, 2);
    drawBug(g, kind, 0);
    out[kind] = c.toDataURL();
  }
  const { c, g } = mk(BOSS_W, BOSS_H, 1);
  drawBoss(g, false);
  out.boss = c.toDataURL();
  const o = mk(BOSS_W, BOSS_H, 1);
  drawBoss(o.g, true);
  out.omega = o.c.toDataURL();
  return out;
}

