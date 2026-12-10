import { useEffect, useRef } from 'react';
import { getHomeMusicElement, getHomeMusicTime } from '../utils/gameMusic';
import { attachAnalyser, primeAnalyserContext, resumeAnalyserContext } from './audioAnalyser';

const BARS = 33;
const HALF = (BARS - 1) / 2;
/** Distance of bar i from the centre, 0 (centre) .. 1 (edge). */
const dist = (i: number) => Math.abs(i - HALF) / HALF;
/** Bell envelope: full height in the centre, low at the edges. */
const env = (d: number) => 0.18 + 0.82 * Math.pow(Math.cos((d * Math.PI) / 2), 1.6);

function isLowEnd(): boolean {
  const n = navigator as Navigator & { deviceMemory?: number };
  return (n.hardwareConcurrency ?? 8) <= 4 || (n.deviceMemory ?? 8) <= 4;
}

/** Small canvas wave above the Trailer button: follows the Home music, gentle idle motion otherwise. */
export function HomeWave() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    const g = canvas.getContext('2d');
    if (!g) return undefined;
    const minDt = 1000 / (isLowEnd() ? 30 : 60) - 2;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const vals = new Float32Array(BARS);
    const peak = new Float32Array(BARS).fill(0.3); // slow adaptive peak per bar (fast attack, ~2 s release)
    const slow = new Float32Array(BARS); // slow average of the normalised level (transient reference)
    let data: Uint8Array<ArrayBuffer> | null = null;
    let raf = 0;
    let last = 0;
    let w = 0;
    let h = 0;
    let analyserEl: HTMLMediaElement | null = null;
    let analyser: AnalyserNode | null = null;
    let lastTry = 0;
    let lastLive = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);

    const onGesture = () => {
      primeAnalyserContext();
      resumeAnalyserContext();
    };
    document.addEventListener('pointerdown', onGesture, true);

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (document.visibilityState === 'hidden' || now - last < minDt) return;
      last = now;
      const el = getHomeMusicElement();
      const playing = getHomeMusicTime() !== null;
      if (el !== analyserEl) {
        analyserEl = el;
        analyser = null;
        lastTry = 0;
      }
      if (el && !analyser && playing && now - lastTry > 700) {
        lastTry = now;
        analyser = attachAnalyser(el);
      }
      const t = now / 1000;
      let live = false;
      if (analyser && playing) {
        if (!data || data.length !== analyser.frequencyBinCount) data = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(data);
        let sum = 0;
        const maxBin = Math.floor(data.length * 0.75);
        const dt = Math.min(100, now - (lastLive || now - 16));
        lastLive = now;
        const decay = Math.exp(-dt / 2000);
        const slowK = 1 - Math.exp(-dt / 500);
        const up = 1 - Math.exp(-dt / 25);
        const down = 1 - Math.exp(-dt / 130);
        // Mirror the spectrum: bass in the centre, highs towards both edges. Each bar averages its bin band.
        const binAt = (d: number) => 1 + (maxBin - 1) * Math.pow(Math.min(1, d), 2);
        for (let i = 0; i < BARS; i += 1) {
          const d = dist(i);
          const lo = Math.floor(binAt(d));
          const hi = Math.max(lo + 1, Math.floor(binAt(d + 1 / HALF)));
          let acc = 0;
          for (let k = lo; k < hi && k < data.length; k += 1) acc += data[k];
          const level = acc / (hi - lo) / 255;
          sum += level;
          peak[i] = Math.max(level, peak[i] * decay, 0.2);
          const n = level / peak[i];
          slow[i] += (n - slow[i]) * slowK;
          const raw = 0.55 * n + 0.9 * Math.max(0, n - slow[i]);
          const curved = Math.pow(Math.min(1, raw), 1.6);
          const target = Math.min(1, curved * env(d) * 1.05);
          vals[i] += (target - vals[i]) * (target > vals[i] ? up : down);
        }
        live = sum > 0.05;
      }
      if (!live) {
        for (let i = 0; i < BARS; i += 1) {
          const d = dist(i);
          const amp = env(d) * (reduced ? 0.35 : 0.35 + 0.22 * Math.sin(t * 1.6 - d * 3) + 0.1 * Math.sin(t * 2.7 - d * 5.5));
          vals[i] += (amp - vals[i]) * 0.12;
        }
      }
      g.clearRect(0, 0, w, h);
      const grad = g.createLinearGradient(0, h, 0, 0);
      grad.addColorStop(0, 'rgba(0, 230, 255, 0.85)');
      grad.addColorStop(0.55, 'rgba(246, 226, 156, 0.95)');
      grad.addColorStop(1, 'rgba(212, 175, 55, 0.95)');
      g.fillStyle = grad;
      const slot = w / BARS;
      const bw = Math.max(2, slot * 0.55);
      for (let i = 0; i < BARS; i += 1) {
        const bh = Math.max(3, vals[i] * h);
        const x = i * slot + (slot - bw) / 2;
        g.beginPath();
        g.roundRect?.(x, (h - bh) / 2, bw, bh, bw / 2);
        if (!g.roundRect) g.rect(x, (h - bh) / 2, bw, bh);
        g.fill();
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      document.removeEventListener('pointerdown', onGesture, true);
    };
  }, []);

  return <canvas ref={ref} className="home-wave" aria-hidden="true" />;
}
