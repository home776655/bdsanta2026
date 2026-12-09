/**
 * Zen scene atmosphere: pooled particles with depth, breath halo, god-rays, caustics,
 * phase-start cues. Screen-space; one instance per mounted orb. No per-frame allocations
 * (typed arrays, cached sprites). Positions persist across phases: only the target field changes.
 */
import type { BreathPhase } from './breathSignal';

export type Rgb3 = readonly [number, number, number];

export type ZenSprites = {
  glow: HTMLCanvasElement;
  ring: HTMLCanvasElement;
  beam: HTMLCanvasElement;
  caustic: HTMLCanvasElement;
  spark: HTMLCanvasElement;
  vignette: HTMLCanvasElement;
};

export type ZenFrame = {
  w: number;
  h: number;
  /** Halo / focal point in screen px. */
  hx: number;
  hy: number;
  /** Halo radius in screen px. */
  hr: number;
  phase: BreathPhase;
  progress: number;
  /** Breath level 0..1. */
  b: number;
  time: number;
  dt: number;
  /** Parallax camera shift in px (applied with a per-layer factor). */
  camX: number;
  camY: number;
  reduced: boolean;
};

const TAU = Math.PI * 2;
const LAYERS = 3;
const LAYER_ALPHA = [0.5, 0.75, 1];
const LAYER_SIZE = [1.1, 1.7, 2.6];
const LAYER_SPEED = [0.55, 0.8, 1.1];
const LAYER_PAR = [0.3, 0.7, 1.25];

function mk(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D | null] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

const col = (rgb: Rgb3, a: number) => `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a})`;

export function buildZenSprites(rgb: Rgb3): ZenSprites {
  const white: Rgb3 = [255, 250, 240];
  // glow: bright core fading out
  const [glow, gc] = mk(64, 64);
  if (gc) {
    const g = gc.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, col(white, 1));
    g.addColorStop(0.25, col(rgb, 0.55));
    g.addColorStop(1, col(rgb, 0));
    gc.fillStyle = g;
    gc.fillRect(0, 0, 64, 64);
  }
  // ring: transparent core, soft peak at 0.8 of the radius
  const [ring, rc] = mk(192, 192);
  if (rc) {
    const g = rc.createRadialGradient(96, 96, 0, 96, 96, 96);
    g.addColorStop(0, col(rgb, 0));
    g.addColorStop(0.5, col(rgb, 0.05));
    g.addColorStop(0.74, col(rgb, 0.35));
    g.addColorStop(0.8, col(white, 0.75));
    g.addColorStop(0.86, col(rgb, 0.3));
    g.addColorStop(1, col(rgb, 0));
    rc.fillStyle = g;
    rc.fillRect(0, 0, 192, 192);
  }
  // beam: soft shaft, bright at the top, fading along its length
  const [beam, bc] = mk(64, 256);
  if (bc) {
    const g = bc.createLinearGradient(0, 0, 64, 0);
    g.addColorStop(0, col(rgb, 0));
    g.addColorStop(0.5, col(white, 0.9));
    g.addColorStop(1, col(rgb, 0));
    bc.fillStyle = g;
    bc.fillRect(0, 0, 64, 256);
    bc.globalCompositeOperation = 'destination-in';
    const v = bc.createLinearGradient(0, 0, 0, 256);
    v.addColorStop(0, 'rgba(0,0,0,1)');
    v.addColorStop(0.6, 'rgba(0,0,0,0.4)');
    v.addColorStop(1, 'rgba(0,0,0,0)');
    bc.fillStyle = v;
    bc.fillRect(0, 0, 64, 256);
  }
  // caustic: network of bright curves, masked radially
  const [caustic, cc] = mk(128, 128);
  if (cc) {
    const id = cc.createImageData(128, 128);
    for (let y = 0; y < 128; y += 1) {
      for (let x = 0; x < 128; x += 1) {
        const u = (x / 128) * TAU;
        const v = (y / 128) * TAU;
        const a = Math.sin(u * 2 + Math.sin(v * 3) * 1.3) + Math.sin(v * 2 + Math.sin(u * 3 + 1) * 1.3);
        const k = Math.pow(Math.max(0, 1 - Math.abs(a) * 0.9), 5);
        const dx = x / 64 - 1;
        const dy = y / 64 - 1;
        const m = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy));
        const o = (y * 128 + x) * 4;
        id.data[o] = rgb[0];
        id.data[o + 1] = Math.min(255, rgb[1] + 30);
        id.data[o + 2] = Math.min(255, rgb[2] + 40);
        id.data[o + 3] = Math.round(255 * k * Math.min(1, m * 1.8));
      }
    }
    cc.putImageData(id, 0, 0);
  }
  // spark: 4-point glint
  const [spark, sc] = mk(48, 48);
  if (sc) {
    sc.globalCompositeOperation = 'lighter';
    for (const [sx, sy] of [
      [1, 0.14],
      [0.14, 1],
    ] as const) {
      sc.save();
      sc.translate(24, 24);
      sc.scale(sx, sy);
      const g = sc.createRadialGradient(0, 0, 0, 0, 0, 24);
      g.addColorStop(0, col(white, 1));
      g.addColorStop(0.3, col(rgb, 0.4));
      g.addColorStop(1, col(rgb, 0));
      sc.fillStyle = g;
      sc.fillRect(-24, -24, 48, 48);
      sc.restore();
    }
  }
  // vignette: transparent centre, dark edges
  const [vignette, vc] = mk(96, 96);
  if (vc) {
    const g = vc.createRadialGradient(48, 46, 18, 48, 46, 70);
    g.addColorStop(0, 'rgba(3,6,14,0)');
    g.addColorStop(1, 'rgba(3,6,14,1)');
    vc.fillStyle = g;
    vc.fillRect(0, 0, 96, 96);
  }
  return { glow, ring, beam, caustic, spark, vignette };
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const PHASE_IDX: Record<BreathPhase, number> = { inhale: 0, hold: 1, exhale: 2, rest: 3 };

export class ZenAtmosphere {
  readonly max: number;
  /** Active particle count (adaptive, <= max). */
  active: number;
  private x: Float32Array;
  private y: Float32Array;
  private vx: Float32Array;
  private vy: Float32Array;
  private age: Float32Array;
  private life: Float32Array;
  private seed: Float32Array;
  private w = new Float32Array(4); // smoothed phase weights: inhale, hold, exhale, rest
  private seeded = false;
  private rnd = 0.37;
  /** Phase seen last frame, to arm the start-of-phase cues. */
  private lastPhase: BreathPhase = 'rest';

  constructor(max: number, active: number) {
    this.max = max;
    this.active = Math.min(max, active);
    this.x = new Float32Array(max);
    this.y = new Float32Array(max);
    this.vx = new Float32Array(max);
    this.vy = new Float32Array(max);
    this.age = new Float32Array(max);
    this.life = new Float32Array(max);
    this.seed = new Float32Array(max);
    this.w[3] = 1;
    for (let i = 0; i < max; i += 1) this.seed[i] = (i * 0.6180339) % 1;
  }

  /** Deterministic cheap random in [0,1). */
  private rand(): number {
    this.rnd = (this.rnd * 9301 + 49297) % 233280;
    return this.rnd / 233280;
  }

  weights(): Float32Array {
    return this.w;
  }

  private spawn(i: number, f: ZenFrame, U: number, scatter: boolean): void {
    const wi = this.w[0];
    const wh = this.w[1];
    const wo = this.w[2];
    const wr = this.w[3];
    const a = this.rand() * TAU;
    let r: number;
    const q = this.rand();
    if (scatter) {
      r = U * (0.15 + 1.6 * q);
    } else {
      r = wi * U * (1.1 + 0.9 * q) + wh * U * (0.5 + 0.8 * q) + wo * U * (0.12 + 0.3 * q) + wr * U * (0.3 + 1.6 * q);
    }
    const lyr = i % LAYERS;
    this.x[i] = f.hx + Math.cos(a) * r * (1 + 0.15 * lyr);
    this.y[i] = f.hy + Math.sin(a) * r * 0.85 * (1 + 0.15 * lyr);
    this.vx[i] = 0;
    this.vy[i] = 0;
    this.age[i] = scatter ? this.rand() * 3 : 0;
    this.life[i] = 5 + this.rand() * 5;
    this.seed[i] = this.rand();
  }

  /** Advance the simulation and draw particles, halo, rays, cues. ctx is in CSS px. */
  draw(ctx: CanvasRenderingContext2D, s: ZenSprites, f: ZenFrame): void {
    const { w: W, h: H, hx, hy, hr, dt, time, b } = f;
    const U = Math.min(W, H) * 0.5;
    const dts = Math.min(0.05, dt);
    const pi = PHASE_IDX[f.phase];
    const kk = 1 - Math.exp(-dts / 0.55);
    for (let k = 0; k < 4; k += 1) this.w[k] += ((k === pi ? 1 : 0) - this.w[k]) * kk;
    const wi = this.w[0];
    const wh = this.w[1];
    const wo = this.w[2];
    const wr = this.w[3];
    const justStarted = f.phase !== this.lastPhase;
    this.lastPhase = f.phase;
    void justStarted;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // --- vignette breathing (dark and calm on rest/exhale, open on inhale/hold)
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.16 + 0.22 * (1 - b) + 0.07 * wr * Math.sin(time * 0.5);
    ctx.drawImage(s.vignette, 0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';

    // --- god-rays: slow sweep, intensify on inhale, steady on hold, fade on exhale
    const rayGain = 0.02 + 0.07 * (wi * (0.5 + 0.9 * b) + wh * 0.6 + wo * 0.3 * b + wr * 0.1);
    const sweep = 0.12 * Math.sin(time * 0.17) + (b - 0.5) * 0.18;
    for (let i = 0; i < 5; i += 1) {
      const flick = 0.78 + 0.22 * Math.sin(time * (0.6 + i * 0.13) + i * 2.1);
      ctx.globalAlpha = Math.min(0.2, rayGain * flick * (i === 2 ? 1.3 : 1));
      ctx.save();
      ctx.translate(W * (0.72 + 0.04 * Math.sin(time * 0.1)), -H * 0.08);
      ctx.rotate(0.38 + (i - 2) * 0.16 + sweep + 0.04 * Math.sin(time * 0.23 + i));
      const bw = H * (0.1 + 0.05 * (i % 2));
      ctx.drawImage(s.beam, -bw / 2, 0, bw, H * 1.5);
      ctx.restore();
    }

    // --- caustic ripples around the focal point (always faint, bright on hold)
    const cAlpha = 0.03 + 0.1 * wh + 0.03 * wi;
    if (!f.reduced || wh > 0.2) {
      const cr = hr * 1.7;
      ctx.globalAlpha = cAlpha;
      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(time * 0.11);
      ctx.drawImage(s.caustic, -cr, -cr * 0.85, cr * 2, cr * 1.7);
      ctx.rotate(-time * 0.23 - 0.8);
      ctx.globalAlpha = cAlpha * 0.8;
      ctx.drawImage(s.caustic, -cr * 0.75, -cr * 0.65, cr * 1.5, cr * 1.3);
      ctx.restore();
    }

    // --- bloom building on inhale, held on hold, dissipating on exhale
    ctx.globalAlpha = Math.min(0.4, 0.04 + 0.13 * b * (wi + wh) + 0.04 * b);
    const br = hr * (2.2 + 1.0 * b);
    ctx.drawImage(s.glow, hx - br, hy - br, br * 2, br * 2);

    // --- breath halo: expands on inhale, shimmers on hold, contracts on exhale
    const shimmer = 1 + 0.2 * wh * Math.sin(time * TAU * 1.0);
    const R = hr * (0.78 + 0.5 * b) * (1 + 0.012 * Math.sin(time * 1.3));
    ctx.globalAlpha = Math.min(1, (0.26 + 0.24 * b) * shimmer);
    const Rs = R / 0.8;
    ctx.drawImage(s.ring, hx - Rs, hy - Rs, Rs * 2, Rs * 2);
    ctx.globalAlpha = 0.06 + 0.12 * b * shimmer;
    ctx.drawImage(s.glow, hx - R * 0.9, hy - R * 0.9, R * 1.8, R * 1.8);

    // --- phase cues
    const p = f.progress;
    if (f.phase === 'exhale' && p < 0.5) {
      const u = p / 0.5;
      const e = 1 - (1 - u) * (1 - u);
      const rr = (hr * (0.9 + 2.4 * e)) / 0.8;
      ctx.globalAlpha = 0.55 * Math.pow(1 - u, 1.4);
      ctx.drawImage(s.ring, hx - rr, hy - rr, rr * 2, rr * 2);
    } else if (f.phase === 'inhale' && p < 0.35) {
      const u = p / 0.35;
      const rr = (hr * (2.4 - 1.5 * u)) / 0.8;
      ctx.globalAlpha = 0.28 * Math.sin(Math.PI * u);
      ctx.drawImage(s.ring, hx - rr, hy - rr, rr * 2, rr * 2);
    } else if ((f.phase === 'hold' || f.phase === 'rest') && p < 0.3) {
      const u = p / 0.3;
      const rr = (hr * (1.1 + 0.5 * u)) / 0.8;
      ctx.globalAlpha = 0.22 * Math.sin(Math.PI * u);
      ctx.drawImage(s.ring, hx - rr, hy - rr, rr * 2, rr * 2);
    }
    if (p < 0.3) {
      const u = p / 0.3;
      ctx.globalAlpha = 0.16 * Math.sin(Math.PI * u);
      ctx.save();
      ctx.translate(W * (-0.2 + 1.4 * u), H * 0.5);
      ctx.rotate(0.35);
      ctx.drawImage(s.beam, -W * 0.16, -H * 0.9, W * 0.32, H * 1.8);
      ctx.restore();
    }

    // --- glints around the halo (metal / gold): bright on hold, faint always
    const nSpark = 7;
    for (let i = 0; i < nSpark; i += 1) {
      const ang = (i / nSpark) * TAU + time * 0.12;
      const tw = Math.max(0, Math.sin(time * 2.1 + i * 1.9));
      const a = 0.06 + 0.6 * wh * tw * tw * tw + 0.12 * wo * tw;
      if (a < 0.02) continue;
      const sz = hr * (0.12 + 0.08 * tw);
      const sxp = hx + Math.cos(ang) * R * 0.98;
      const syp = hy + Math.sin(ang) * R * 0.98;
      ctx.globalAlpha = Math.min(1, a);
      ctx.drawImage(s.spark, sxp - sz, syp - sz, sz * 2, sz * 2);
    }

    // --- particles
    if (!f.reduced) {
      if (!this.seeded) {
        this.seeded = true;
        for (let i = 0; i < this.max; i += 1) this.spawn(i, f, U, true);
      }
      const n = this.active;
      const ringR = hr * 1.25;
      const swirl = 0.35;
      const tgtK = 1 - Math.exp(-dts * 2.6);
      const rMinSq = (0.09 * U) * (0.09 * U);
      const rMaxSq = (U * 2.8) * (U * 2.8);
      for (let i = 0; i < n; i += 1) {
        const lyr = i % LAYERS;
        const sp = LAYER_SPEED[lyr];
        const sd = this.seed[i];
        const dir = sd > 0.5 ? 1 : -1;
        let dx = this.x[i] - hx;
        let dy = this.y[i] - hy;
        let r2 = dx * dx + dy * dy;
        if (r2 < 1) {
          dx = 1;
          r2 = 1;
        }
        const r = Math.sqrt(r2);
        const ux = dx / r;
        const uy = dy / r;
        const tx = -uy * dir;
        const ty = ux * dir;
        // targets per phase (px/s)
        let tvx = 0;
        let tvy = 0;
        if (wi > 0.01) {
          const vr = -(Math.max(r * 0.8, U * 0.18)) * sp;
          const vt = Math.abs(vr) * swirl;
          tvx += wi * (ux * vr + tx * vt);
          tvy += wi * (uy * vr + ty * vt);
        }
        if (wh > 0.01) {
          const rt = ringR * (0.8 + 0.22 * lyr + 0.2 * sd);
          const vr = (rt - r) * 1.6;
          const vt = 0.55 * r * (0.7 + 0.3 * sp);
          tvx += wh * (ux * vr + tx * vt);
          tvy += wh * (uy * vr + ty * vt);
        }
        if (wo > 0.01) {
          const vr = (U * 0.22 + r * 0.75) * sp;
          tvx += wo * (ux * vr + tx * vr * 0.18);
          tvy += wo * (uy * vr + ty * vr * 0.18 - U * 0.16 * sp);
        }
        if (wr > 0.01) {
          tvx += wr * Math.sin(time * 0.31 + sd * 40) * U * 0.05 * sp;
          tvy += wr * (Math.cos(time * 0.27 + sd * 31) * U * 0.04 - U * 0.025) * sp;
        }
        // always-on ambient drift (never zero)
        tvx += Math.sin(time * 0.23 + sd * 17) * U * 0.035 * sp;
        tvy += Math.cos(time * 0.19 + sd * 23) * U * 0.03 * sp - U * 0.012;
        this.vx[i] += (tvx - this.vx[i]) * tgtK;
        this.vy[i] += (tvy - this.vy[i]) * tgtK;
        this.x[i] += this.vx[i] * dts;
        this.y[i] += this.vy[i] * dts;
        this.age[i] += dts;

        const ag = this.age[i] / this.life[i];
        const offscreen = this.x[i] < -30 || this.x[i] > W + 30 || this.y[i] < -30 || this.y[i] > H + 30;
        if (ag >= 1 || r2 > rMaxSq || offscreen || (wi > 0.3 && r2 < rMinSq)) {
          this.spawn(i, f, U, false);
          continue;
        }
        // alpha envelope: fades in on spawn, out on age / near the focal sink / far away
        const env =
          smooth(0, 0.5, this.age[i]) *
          (1 - smooth(0.78, 1, ag)) *
          smooth(0.07 * U, 0.3 * U, r) *
          (1 - smooth(U * 1.5, U * 2.6, r));
        if (env < 0.01) continue;
        const bright = 0.35 + 0.5 * b + 0.25 * wh;
        const a = Math.min(1, env * LAYER_ALPHA[lyr] * bright * 0.7);
        const par = LAYER_PAR[lyr];
        const px = this.x[i] + f.camX * par;
        const py = this.y[i] + f.camY * par;
        const size = LAYER_SIZE[lyr] * (1 + 0.5 * sd) * (U / 190 + 0.6);
        // trail
        const tl = 0.1 + 0.12 * (wi + wo);
        const speed = Math.abs(this.vx[i]) + Math.abs(this.vy[i]);
        if (speed > 4) {
          ctx.globalAlpha = a * 0.2;
          ctx.strokeStyle = 'rgba(255,240,215,1)';
          ctx.lineWidth = size * 0.45;
          ctx.beginPath();
          ctx.moveTo(px - this.vx[i] * tl, py - this.vy[i] * tl);
          ctx.lineTo(px, py);
          ctx.stroke();
        }
        ctx.globalAlpha = a;
        const hs = size * 1.9;
        ctx.drawImage(s.glow, px - hs, py - hs, hs * 2, hs * 2);
      }
    }
    ctx.restore();
  }
}

/** Particle budget by device: 60-140, adapted down at runtime from the measured frame time. */
export function initialParticleBudget(dpr: number): { max: number; start: number } {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const cores = nav?.hardwareConcurrency ?? 4;
  const coarse =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  let start = 140;
  if (coarse || cores <= 4) start = 100;
  if (dpr > 1.75 && coarse) start = 80;
  return { max: 140, start };
}
