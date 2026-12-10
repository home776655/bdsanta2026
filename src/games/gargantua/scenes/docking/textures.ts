/* Procedural canvas textures for the docking cockpit and the station (no external assets). */
import * as THREE from 'three';

export function makeCanvas(w: number, h: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) throw new Error('2d canvas unavailable');
  return { c, g };
}

export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function toTex(c: HTMLCanvasElement, srgb: boolean, repeat = false): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  }
  t.anisotropy = 4;
  return t;
}

/** Metal panel plating: panel seams, rivets, scuffs. Returns colour map + roughness map. */
export function panelTextures(
  size: number,
  base: string,
  seed: number,
  cells: number,
): { map: THREE.CanvasTexture; rough: THREE.CanvasTexture } {
  const { c, g } = makeCanvas(size, size);
  const r = makeCanvas(size, size);
  const rand = rng(seed);
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);
  r.g.fillStyle = '#9a9a9a';
  r.g.fillRect(0, 0, size, size);
  const step = size / cells;
  for (let i = 0; i < cells; i += 1) {
    for (let j = 0; j < cells; j += 1) {
      const v = (rand() - 0.5) * 22;
      g.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${Math.abs(v) / 120})`;
      g.fillRect(i * step, j * step, step, step);
      const rv = 110 + rand() * 90;
      r.g.fillStyle = `rgb(${rv},${rv},${rv})`;
      r.g.fillRect(i * step, j * step, step, step);
    }
  }
  g.strokeStyle = 'rgba(0,0,0,0.55)';
  g.lineWidth = Math.max(1, size / 256);
  for (let i = 0; i <= cells; i += 1) {
    g.beginPath();
    g.moveTo(i * step, 0);
    g.lineTo(i * step, size);
    g.moveTo(0, i * step);
    g.lineTo(size, i * step);
    g.stroke();
  }
  g.strokeStyle = 'rgba(255,255,255,0.12)';
  for (let i = 0; i <= cells; i += 1) {
    g.beginPath();
    g.moveTo(i * step + 2, 0);
    g.lineTo(i * step + 2, size);
    g.moveTo(0, i * step + 2);
    g.lineTo(size, i * step + 2);
    g.stroke();
  }
  g.fillStyle = 'rgba(0,0,0,0.5)';
  for (let i = 0; i < cells; i += 1) {
    for (let j = 0; j < cells; j += 1) {
      for (const [dx, dy] of [[0.12, 0.12], [0.88, 0.12], [0.12, 0.88], [0.88, 0.88]] as const) {
        g.beginPath();
        g.arc(i * step + dx * step, j * step + dy * step, size / 170, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  // scuffs
  for (let i = 0; i < size / 6; i += 1) {
    g.strokeStyle = `rgba(255,255,255,${0.03 + rand() * 0.07})`;
    const x = rand() * size;
    const y = rand() * size;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (rand() - 0.5) * 30, y + (rand() - 0.5) * 8);
    g.stroke();
  }
  return { map: toTex(c, true, true), rough: toTex(r.c, false, true) };
}

/** Radial glow used for fake bloom sprites. */
export function glowTexture(): THREE.CanvasTexture {
  const { c, g } = makeCanvas(64, 64);
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.22, 'rgba(255,255,255,0.55)');
  gr.addColorStop(0.55, 'rgba(255,255,255,0.12)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return toTex(c, true);
}

/** Window glass: dark corner vignette, a soft reflection streak, micro scratches and dust. */
export function glassTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const { c, g } = makeCanvas(w, h);
  const rand = rng(77);
  const vg = g.createRadialGradient(w / 2, h * 0.42, h * 0.25, w / 2, h / 2, h * 0.78);
  vg.addColorStop(0, 'rgba(10,30,50,0)');
  vg.addColorStop(1, 'rgba(2,8,16,0.55)');
  g.fillStyle = vg;
  g.fillRect(0, 0, w, h);
  g.save();
  g.translate(w * 0.5, h * 0.4);
  g.rotate(-0.55);
  const sg = g.createLinearGradient(-w, 0, w, 0);
  sg.addColorStop(0.35, 'rgba(160,210,255,0)');
  sg.addColorStop(0.45, 'rgba(160,210,255,0.10)');
  sg.addColorStop(0.5, 'rgba(255,240,220,0.05)');
  sg.addColorStop(0.58, 'rgba(160,210,255,0.08)');
  sg.addColorStop(0.65, 'rgba(160,210,255,0)');
  g.fillStyle = sg;
  g.fillRect(-w, -h, w * 2, h * 2);
  g.restore();
  for (let i = 0; i < 46; i += 1) {
    const x = rand() * w;
    const y = rand() * h;
    const l = 6 + rand() * 40;
    const a = rand() * Math.PI;
    g.strokeStyle = `rgba(220,235,255,${0.05 + rand() * 0.14})`;
    g.lineWidth = 0.6;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
  for (let i = 0; i < 70; i += 1) {
    g.fillStyle = `rgba(200,220,255,${0.04 + rand() * 0.1})`;
    g.beginPath();
    g.arc(rand() * w, rand() * h, 0.6 + rand() * 1.6, 0, Math.PI * 2);
    g.fill();
  }
  return toTex(c, true);
}

/** Glass HUD reticle (fixed, drawn white and tinted by the material colour). */
export function reticleTexture(): THREE.CanvasTexture {
  const s = 256;
  const { c, g } = makeCanvas(s, s);
  g.strokeStyle = '#fff';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(s / 2, s / 2, 58, 0, Math.PI * 2);
  g.stroke();
  g.lineWidth = 2;
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 2;
    g.beginPath();
    g.moveTo(s / 2 + Math.cos(a) * 66, s / 2 + Math.sin(a) * 66);
    g.lineTo(s / 2 + Math.cos(a) * 100, s / 2 + Math.sin(a) * 100);
    g.stroke();
  }
  g.lineWidth = 1.5;
  for (let i = 0; i < 24; i += 1) {
    const a = (i / 24) * Math.PI * 2;
    g.beginPath();
    g.moveTo(s / 2 + Math.cos(a) * 58, s / 2 + Math.sin(a) * 58);
    g.lineTo(s / 2 + Math.cos(a) * 64, s / 2 + Math.sin(a) * 64);
    g.stroke();
  }
  g.beginPath();
  g.arc(s / 2, s / 2, 3, 0, Math.PI * 2);
  g.fill();
  return toTex(c, true);
}

/** Target bracket drawn around the docking port (white, tinted by material colour). */
export function bracketTexture(): THREE.CanvasTexture {
  const s = 256;
  const { c, g } = makeCanvas(s, s);
  g.strokeStyle = '#fff';
  g.lineWidth = 7;
  const m = 20;
  const l = 52;
  for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
    const cx = s / 2 + sx * (s / 2 - m);
    const cy = s / 2 + sy * (s / 2 - m);
    g.beginPath();
    g.moveTo(cx - sx * l, cy);
    g.lineTo(cx, cy);
    g.lineTo(cx, cy - sy * l);
    g.stroke();
  }
  g.lineWidth = 3;
  g.beginPath();
  g.arc(s / 2, s / 2, 34, 0, Math.PI * 2);
  g.stroke();
  return toTex(c, true);
}

/** Solar panel cell grid. */
export function solarTexture(): THREE.CanvasTexture {
  const { c, g } = makeCanvas(128, 128);
  g.fillStyle = '#10265a';
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(120,170,255,0.55)';
  g.lineWidth = 1;
  for (let i = 0; i <= 8; i += 1) {
    g.beginPath();
    g.moveTo(i * 16, 0);
    g.lineTo(i * 16, 128);
    g.moveTo(0, i * 16);
    g.lineTo(128, i * 16);
    g.stroke();
  }
  const gr = g.createLinearGradient(0, 0, 128, 128);
  gr.addColorStop(0, 'rgba(255,255,255,0.16)');
  gr.addColorStop(0.5, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  return toTex(c, true);
}

/* ---------------- MFD screen drawing ---------------- */

const MONO = '"Courier New", ui-monospace, monospace';

export function mfdBase(g: CanvasRenderingContext2D, title: string, color: string, t: number): void {
  const s = 256;
  g.fillStyle = '#031017';
  g.fillRect(0, 0, s, s);
  const gr = g.createRadialGradient(s / 2, s / 2, 20, s / 2, s / 2, s * 0.75);
  gr.addColorStop(0, 'rgba(20,90,110,0.35)');
  gr.addColorStop(1, 'rgba(0,0,0,0.0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, s, s);
  g.strokeStyle = color;
  g.globalAlpha = 0.55;
  g.lineWidth = 3;
  g.strokeRect(5, 5, s - 10, s - 10);
  g.globalAlpha = 1;
  g.fillStyle = color;
  g.font = `bold 21px ${MONO}`;
  g.textAlign = 'left';
  g.fillText(title, 14, 30);
  g.globalAlpha = 0.6 + 0.4 * Math.sin(t * 5);
  g.fillRect(s - 26, 17, 10, 10);
  g.globalAlpha = 1;
  g.fillStyle = 'rgba(0,0,0,0.22)';
  for (let y = 0; y < s; y += 4) g.fillRect(0, y, s, 1);
}

export interface SpinData {
  rpm: number;
  target: number;
  tol: number;
  ok: boolean;
  t: number;
}

export function drawSpin(g: CanvasRenderingContext2D, d: SpinData): void {
  mfdBase(g, 'SPIN RPM', '#fbbf24', d.t);
  const cx = 128;
  const cy = 148;
  const R = 90;
  const a0 = Math.PI * 0.75;
  const sweep = Math.PI * 1.5;
  const ang = (v: number): number => a0 + (Math.min(96, Math.max(0, v)) / 96) * sweep;
  g.lineCap = 'butt';
  g.lineWidth = 14;
  g.strokeStyle = 'rgba(251,191,36,0.22)';
  g.beginPath();
  g.arc(cx, cy, R, a0, a0 + sweep);
  g.stroke();
  g.strokeStyle = '#22c55e';
  g.beginPath();
  g.arc(cx, cy, R, ang(d.target - d.tol), ang(d.target + d.tol));
  g.stroke();
  g.lineWidth = 2;
  g.strokeStyle = '#fde68a';
  for (let i = 0; i <= 12; i += 1) {
    const a = a0 + (i / 12) * sweep;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * (R - 12), cy + Math.sin(a) * (R - 12));
    g.lineTo(cx + Math.cos(a) * (R - 20), cy + Math.sin(a) * (R - 20));
    g.stroke();
  }
  const na = ang(d.rpm);
  g.strokeStyle = d.ok ? '#4ade80' : '#fb923c';
  g.lineWidth = 5;
  g.beginPath();
  g.moveTo(cx, cy);
  g.lineTo(cx + Math.cos(na) * (R - 6), cy + Math.sin(na) * (R - 6));
  g.stroke();
  g.fillStyle = '#fde68a';
  g.beginPath();
  g.arc(cx, cy, 6, 0, Math.PI * 2);
  g.fill();
  g.textAlign = 'center';
  g.font = `bold 42px ${MONO}`;
  g.fillStyle = d.ok ? '#4ade80' : '#fbbf24';
  g.fillText(d.rpm.toFixed(1), cx, cy + 56);
  g.font = `bold 18px ${MONO}`;
  g.fillStyle = '#a7f3d0';
  g.fillText(`TGT ${d.target.toFixed(0)}  ±${d.tol.toFixed(1)}`, cx, 244);
  g.textAlign = 'left';
}

export interface ScopeData {
  px: number; // port position in view, -1..1
  py: number;
  tol: number;
  ok: boolean;
  locked: boolean;
  off: number;
  trail: Array<[number, number]>;
  t: number;
}

export function drawScope(g: CanvasRenderingContext2D, d: ScopeData): void {
  mfdBase(g, 'AXIS ALIGN', '#22d3ee', d.t);
  const cx = 128;
  const cy = 142;
  const R = 100;
  g.strokeStyle = 'rgba(34,211,238,0.35)';
  g.lineWidth = 1.5;
  for (const k of [0.33, 0.66, 1]) {
    g.beginPath();
    g.arc(cx, cy, R * k, 0, Math.PI * 2);
    g.stroke();
  }
  g.beginPath();
  g.moveTo(cx - R, cy);
  g.lineTo(cx + R, cy);
  g.moveTo(cx, cy - R);
  g.lineTo(cx, cy + R);
  g.stroke();
  g.strokeStyle = d.locked ? '#22c55e' : '#fde68a';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(cx, cy, Math.max(8, d.tol * R), 0, Math.PI * 2);
  g.stroke();
  for (let i = 0; i < d.trail.length; i += 1) {
    const p = d.trail[i];
    if (!p) continue;
    g.fillStyle = `rgba(103,232,249,${(i / d.trail.length) * 0.5})`;
    g.fillRect(cx + p[0] * R - 2, cy - p[1] * R - 2, 4, 4);
  }
  const mx = cx + Math.max(-1.1, Math.min(1.1, d.px)) * R;
  const my = cy - Math.max(-1.1, Math.min(1.1, d.py)) * R;
  g.strokeStyle = d.locked ? '#22c55e' : d.ok ? '#fde68a' : '#f43f5e';
  g.lineWidth = 4;
  g.strokeRect(mx - 10, my - 10, 20, 20);
  g.fillStyle = g.strokeStyle;
  g.beginPath();
  g.arc(mx, my, 3, 0, Math.PI * 2);
  g.fill();
  g.textAlign = 'center';
  g.font = `bold 18px ${MONO}`;
  g.fillStyle = d.ok ? '#4ade80' : '#fb923c';
  g.fillText(`OFFSET ${d.off.toFixed(2)}`, cx, 250);
  g.textAlign = 'left';
}

export interface StatusData {
  lock: number;
  dist: number;
  gf: number;
  hull: number;
  locked: boolean;
  t: number;
}

export function drawStatus(g: CanvasRenderingContext2D, d: StatusData): void {
  mfdBase(g, 'DOCK STATUS', '#34d399', d.t);
  g.font = `bold 15px ${MONO}`;
  g.fillStyle = '#6ee7b7';
  g.fillText('LOCK', 14, 62);
  g.strokeStyle = '#34d399';
  g.lineWidth = 2;
  g.strokeRect(14, 70, 228, 20);
  g.fillStyle = d.locked ? '#22c55e' : '#22d3ee';
  g.fillRect(16, 72, 224 * Math.min(1, d.lock), 16);
  g.fillStyle = '#a7f3d0';
  g.font = `bold 34px ${MONO}`;
  g.fillText(`${d.dist.toFixed(0)}`, 14, 138);
  g.font = `bold 15px ${MONO}`;
  g.fillText('M TO PORT', 100, 136);
  g.font = `bold 34px ${MONO}`;
  g.fillStyle = d.gf > 1.1 ? '#fb923c' : '#a7f3d0';
  g.fillText(d.gf.toFixed(2), 14, 184);
  g.font = `bold 15px ${MONO}`;
  g.fillStyle = '#a7f3d0';
  g.fillText('G  FORCE', 100, 182);
  g.fillText('HULL', 14, 226);
  for (let i = 0; i < 3; i += 1) {
    g.fillStyle = i < d.hull ? (d.hull <= 1 ? '#f43f5e' : '#22c55e') : 'rgba(255,255,255,0.12)';
    g.fillRect(70 + i * 54, 208, 46, 22);
  }
  if (d.locked) {
    g.fillStyle = '#22c55e';
    g.textAlign = 'right';
    g.font = `bold 18px ${MONO}`;
    g.fillText(d.t % 0.8 < 0.5 ? 'DOCK!' : '', 244, 110);
    g.textAlign = 'left';
  }
}
