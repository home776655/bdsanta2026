/*
 * Phase Lock: canvas 2D rendering helpers of the bench oscilloscope ("realistic cartoon" art direction:
 * glass, phosphor glow, engraved graticule, soft lighting, vignette, subtle dust).
 * No shadowBlur in the per-frame path (slow on mid phones): glow = wide low-alpha strokes with 'lighter'.
 */

export interface Layers {
  key: string;
  bg: HTMLCanvasElement;
  overlay: HTMLCanvasElement;
  phos: HTMLCanvasElement;
}

export interface Mote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  a: number;
  ph: number;
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** Static layers, drawn once per size: bg (CRT glass, engraved graticule) and overlay (scanlines, vignette, reflections). */
export function buildLayers(width: number, height: number, dpr: number): Layers {
  const pw = Math.round(width * dpr);
  const ph = Math.round(height * dpr);
  const bg = makeCanvas(pw, ph);
  const overlay = makeCanvas(pw, ph);
  const phos = makeCanvas(pw, ph);
  const cx = width * 0.5;
  const cy = height * 0.5;

  const b = bg.getContext('2d');
  if (b) {
    b.scale(dpr, dpr);
    const g = b.createRadialGradient(cx, cy * 0.9, 10, cx, cy, Math.max(width, height) * 0.72);
    g.addColorStop(0, '#0E3340');
    g.addColorStop(0.45, '#08202C');
    g.addColorStop(0.8, '#041019');
    g.addColorStop(1, '#02070C');
    b.fillStyle = g;
    b.fillRect(0, 0, width, height);

    const gridPath = (dx: number, dy: number): void => {
      b.beginPath();
      for (let gx = 1; gx < 10; gx += 1) {
        const x = Math.round((gx / 10) * width) + 0.5 + dx;
        b.moveTo(x, 0);
        b.lineTo(x, height);
      }
      for (let gy = 1; gy < 8; gy += 1) {
        const y = Math.round((gy / 8) * height) + 0.5 + dy;
        b.moveTo(0, y);
        b.lineTo(width, y);
      }
    };
    // engraved graticule: dark groove, soft glow, thin lit edge
    b.lineWidth = 1;
    b.strokeStyle = 'rgba(0, 0, 0, 0.55)';
    gridPath(1, 1);
    b.stroke();
    b.lineWidth = 3;
    b.strokeStyle = 'rgba(80, 200, 230, 0.05)';
    gridPath(0, 0);
    b.stroke();
    b.lineWidth = 1;
    b.strokeStyle = 'rgba(120, 214, 240, 0.2)';
    gridPath(0, 0);
    b.stroke();

    // inner frame
    b.strokeStyle = 'rgba(120, 214, 240, 0.24)';
    b.strokeRect(5.5, 5.5, width - 11, height - 11);

    // centre axes + minor ticks (5 per division)
    b.strokeStyle = 'rgba(246, 214, 120, 0.42)';
    b.beginPath();
    b.moveTo(0, cy);
    b.lineTo(width, cy);
    b.moveTo(cx, 0);
    b.lineTo(cx, height);
    for (let t = 1; t < 50; t += 1) {
      const tx = (t / 50) * width;
      const tick = t % 5 === 0 ? 5 : 2.5;
      b.moveTo(tx, cy - tick);
      b.lineTo(tx, cy + tick);
    }
    for (let t = 1; t < 40; t += 1) {
      const ty = (t / 40) * height;
      const tick = t % 5 === 0 ? 5 : 2.5;
      b.moveTo(cx - tick, ty);
      b.lineTo(cx + tick, ty);
    }
    b.stroke();

    // trigger level arrow
    b.fillStyle = '#F6E29C';
    b.beginPath();
    b.moveTo(width - 3, cy - 5);
    b.lineTo(width - 11, cy);
    b.lineTo(width - 3, cy + 5);
    b.closePath();
    b.fill();
  }

  const o = overlay.getContext('2d');
  if (o) {
    o.scale(dpr, dpr);
    o.fillStyle = 'rgba(0, 0, 0, 0.15)';
    for (let sy = 0; sy < height; sy += 3) o.fillRect(0, sy, width, 1);
    // vignette (CRT falloff)
    const v = o.createRadialGradient(cx, cy, Math.min(width, height) * 0.28, cx, cy, Math.max(width, height) * 0.82);
    v.addColorStop(0, 'rgba(0, 0, 0, 0)');
    v.addColorStop(1, 'rgba(0, 0, 0, 0.62)');
    o.fillStyle = v;
    o.fillRect(0, 0, width, height);
    // inner glass rim shadow (depth of the tube opening)
    const rim = 14;
    const eg = (x0: number, y0: number, x1: number, y1: number): CanvasGradient => {
      const l = o.createLinearGradient(x0, y0, x1, y1);
      l.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
      l.addColorStop(1, 'rgba(0, 0, 0, 0)');
      return l;
    };
    o.fillStyle = eg(0, 0, 0, rim);
    o.fillRect(0, 0, width, rim);
    o.fillStyle = eg(0, height, 0, height - rim);
    o.fillRect(0, height - rim, width, rim);
    o.fillStyle = eg(0, 0, rim, 0);
    o.fillRect(0, 0, rim, height);
    o.fillStyle = eg(width, 0, width - rim, 0);
    o.fillRect(width - rim, 0, rim, height);
    // glass reflection band
    const s = o.createLinearGradient(0, 0, width * 0.7, height * 0.8);
    s.addColorStop(0, 'rgba(226, 244, 255, 0.14)');
    s.addColorStop(0.22, 'rgba(255, 255, 255, 0.03)');
    s.addColorStop(0.3, 'rgba(255, 255, 255, 0)');
    o.fillStyle = s;
    o.beginPath();
    o.moveTo(0, 0);
    o.lineTo(width * 0.85, 0);
    o.quadraticCurveTo(width * 0.35, height * 0.18, 0, height * 0.55);
    o.closePath();
    o.fill();
    // soft specular highlight
    const sp = o.createRadialGradient(width * 0.14, height * 0.1, 0, width * 0.14, height * 0.1, width * 0.2);
    sp.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
    sp.addColorStop(1, 'rgba(255, 255, 255, 0)');
    o.fillStyle = sp;
    o.fillRect(0, 0, width * 0.4, height * 0.3);
    o.strokeStyle = 'rgba(200, 230, 245, 0.14)';
    o.lineWidth = 1;
    o.strokeRect(2.5, 2.5, width - 5, height - 5);
  }

  return { key: `${pw}x${ph}`, bg, overlay, phos };
}

export function wavePath(ys: number[], width: number): Path2D {
  const p = new Path2D();
  for (let i = 0; i < ys.length; i += 1) {
    const x = (i / (ys.length - 1)) * width;
    if (i === 0) p.moveTo(x, ys[i]);
    else p.lineTo(x, ys[i]);
  }
  return p;
}

/** Glowing beam: two wide additive passes (bloom) and a bright core. rgb is "r,g,b". */
export function strokeBeam(
  ctx: CanvasRenderingContext2D,
  path: Path2D,
  rgb: string,
  core: string,
  intensity = 1,
): void {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineWidth = 11;
  ctx.strokeStyle = `rgba(${rgb}, ${0.07 * intensity})`;
  ctx.stroke(path);
  ctx.lineWidth = 5.5;
  ctx.strokeStyle = `rgba(${rgb}, ${0.17 * intensity})`;
  ctx.stroke(path);
  ctx.globalCompositeOperation = 'source-over';
  ctx.lineWidth = 1.9;
  ctx.strokeStyle = core;
  ctx.stroke(path);
  ctx.restore();
}

export function makeMotes(width: number, height: number): Mote[] {
  const n = 20;
  const out: Mote[] = [];
  for (let i = 0; i < n; i += 1) {
    out.push({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 6,
      vy: -2 - Math.random() * 5,
      r: 0.7 + Math.random() * 1.3,
      a: 0.1 + Math.random() * 0.2,
      ph: Math.random() * 6.28,
    });
  }
  return out;
}

export function drawMotes(
  ctx: CanvasRenderingContext2D,
  motes: Mote[],
  width: number,
  height: number,
  dt: number,
  t: number,
): void {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const m of motes) {
    m.x += m.vx * dt;
    m.y += m.vy * dt;
    if (m.y < -4) m.y = height + 4;
    if (m.x < -4) m.x = width + 4;
    if (m.x > width + 4) m.x = -4;
    const tw = 0.6 + 0.4 * Math.sin(t * 1.3 + m.ph);
    ctx.fillStyle = `rgba(150, 225, 245, ${m.a * tw})`;
    ctx.beginPath();
    ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Metal-rimmed gauge: LOCK progress ring (top right of the screen). */
export function drawLockGauge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  prog: number,
  hot: boolean,
  value: string,
): void {
  const rim = ctx.createLinearGradient(x - 18, y - 18, x + 18, y + 18);
  rim.addColorStop(0, '#E2E8F0');
  rim.addColorStop(0.5, '#64748B');
  rim.addColorStop(1, '#1E293B');
  ctx.fillStyle = rim;
  ctx.beginPath();
  ctx.arc(x, y, 18, 0, Math.PI * 2);
  ctx.fill();
  const well = ctx.createRadialGradient(x - 3, y - 4, 1, x, y, 15);
  well.addColorStop(0, '#16222F');
  well.addColorStop(1, '#04080E');
  ctx.fillStyle = well;
  ctx.beginPath();
  ctx.arc(x, y, 15.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
  ctx.beginPath();
  ctx.arc(x, y, 12, 0, Math.PI * 2);
  ctx.stroke();
  if (prog > 0) {
    const col = prog >= 1 ? '16, 185, 129' : '250, 204, 21';
    ctx.save();
    ctx.lineCap = 'round';
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineWidth = 7;
    ctx.strokeStyle = `rgba(${col}, 0.25)`;
    ctx.beginPath();
    ctx.arc(x, y, 12, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    ctx.lineCap = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = prog >= 1 ? '#6EE7B7' : `hsl(${Math.round(45 + prog * 85)}, 90%, 58%)`;
    ctx.beginPath();
    ctx.arc(x, y, 12, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
    ctx.stroke();
    ctx.lineCap = 'butt';
  }
  ctx.font = '800 10px JetBrains Mono, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = hot ? '#A7F3D0' : '#F1F5F9';
  ctx.fillText(value, x, y + 3.5);
  ctx.textAlign = 'left';
}

/** Satisfying lock sequence: green bloom, scan sweep, shock rings, metal stamp. t = seconds since the lock. */
export function drawLockFx(
  ctx: CanvasRenderingContext2D,
  t: number,
  width: number,
  height: number,
  label: string,
): void {
  const cx = width / 2;
  const cy = height / 2;
  ctx.save();
  const flash = Math.max(0, 1 - t / 0.7);
  if (flash > 0) {
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, Math.max(width, height) * 0.7);
    g.addColorStop(0, `rgba(110, 255, 200, ${flash * 0.5})`);
    g.addColorStop(1, `rgba(16, 185, 129, ${flash * 0.08})`);
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'source-over';
  }
  // vertical scan sweep with trailing glow
  const sw = t / 0.75;
  if (sw < 1) {
    const x = sw * (width + 60) - 30;
    const g = ctx.createLinearGradient(x - 70, 0, x, 0);
    g.addColorStop(0, 'rgba(110, 255, 200, 0)');
    g.addColorStop(1, 'rgba(190, 255, 230, 0.4)');
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = g;
    ctx.fillRect(x - 70, 0, 70, height);
    ctx.fillStyle = 'rgba(220, 255, 240, 0.8)';
    ctx.fillRect(x - 1, 0, 2, height);
    ctx.globalCompositeOperation = 'source-over';
  }
  // two shock rings
  for (let i = 0; i < 2; i += 1) {
    const p = Math.max(0, Math.min(1, (t - i * 0.18) / 0.9));
    if (p <= 0 || p >= 1) continue;
    ctx.globalAlpha = (1 - p) * 0.9;
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineWidth = 6 * (1 - p) + 1;
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.35)';
    ctx.beginPath();
    ctx.ellipse(cx, cy, 20 + p * width * 0.52, 14 + p * height * 0.44, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = '#A7F3D0';
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  }
  ctx.globalAlpha = 1;
  // metal stamp plate
  if (t > 0.12) {
    const sp = Math.max(0, Math.min(1, (t - 0.12) / 0.22));
    const sc = 1.7 - 0.7 * sp;
    ctx.translate(cx, cy);
    ctx.rotate(-0.1);
    ctx.scale(sc, sc);
    ctx.globalAlpha = sp;
    ctx.font = '900 27px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = Math.max(ctx.measureText(label).width, 100);
    const w = tw + 30;
    const h = 50;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.7)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 5;
    const plate = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    plate.addColorStop(0, '#2B3A4E');
    plate.addColorStop(0.5, '#141E2C');
    plate.addColorStop(1, '#0A111B');
    ctx.fillStyle = plate;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, 8);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#34D399';
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.beginPath();
    ctx.roundRect(-w / 2 + 3, -h / 2 + 3, w - 6, h - 6, 6);
    ctx.stroke();
    ctx.shadowColor = '#10B981';
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#ECFDF5';
    ctx.fillText(label, 0, 2);
  }
  ctx.restore();
}
