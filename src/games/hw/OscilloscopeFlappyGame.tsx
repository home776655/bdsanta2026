import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronRight, RotateCcw, Sparkles, Star, Trophy } from 'lucide-react';
import { ArcadeStage } from '../../components/ArcadeStage';
import { pollPrimaryGamepad } from '../../hooks/useGamepad';
import { safeGetJson, safeSetJson } from '../../utils/storage';
import { ChiptuneSynth } from '../../utils/chiptune';
import { ScopeAudioFx } from './oscflappy/scopeAudio';
import {
  COIN_POINTS,
  FIRST_GATE_X,
  GATE_POINTS,
  GATE_W,
  GLIDE_HOLD_SEC,
  HIT_MARGIN,
  PLAYER_R,
  STAGES,
  mergeBest,
  nextGapCenter,
  pulse,
  stageDef,
  starsFromCoins,
  stepPlayer,
  type BestRecord,
} from './oscflappy/oscFlappyLogic';
import { PART_CYCLE, RAIL_H, buildLayers, drawGateGlow, drawParallax, drawPartColumn, type Layers, type PartGate } from './oscflappy/scopeDraw';

/*
 * Oscilloscope Flappy. One control for the whole screen: tap = PULSE (instant), hold > 180 ms = DAMP (glide).
 * Each stage = 33..70 gates (60-120 s) ("Stadio dB"); stars from coins collected; best score saved.
 */

type Phase = 'ready' | 'playing' | 'clipped' | 'done';

const BEST_KEY = 'oscflappy:best';
const PHOSPHOR = ['#00E6FF', '#34D399', '#F6E29C', '#38BDF8', '#22D3EE'];
const FONT = 'JetBrains Mono, monospace';

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}
interface Flash {
  x: number;
  t: number;
}
interface TrailPt {
  s: number;
  y: number;
}

interface Card {
  kind: 'stage' | 'crash';
  stage: number;
  stars: number;
  score: number;
  coins: number;
  best: number;
  newBest: boolean;
  campaignWin: boolean;
}

function makeSim() {
  return {
    phase: 'ready' as Phase,
    y: 200,
    vy: 0,
    stageIdx: 0,
    score: 0,
    stageStartScore: 0,
    gates: [] as PartGate[],
    spawned: 0,
    passed: 0,
    coins: 0,
    lastGapY: 0,
    gateCounter: 0,
    trail: [] as TrailPt[],
    scroll: 0,
    time: 0,
    sparks: [] as Spark[],
    flashes: [] as Flash[],
    clip: { x: 0, y: 0, t: 0 },
    cardTimer: 0,
    redFlash: 0,
    doneAt: 0,
  };
}

export function OscilloscopeFlappyGame() {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const synthRef = useRef<ChiptuneSynth | null>(null);
  const fxRef = useRef<ScopeAudioFx | null>(null);
  const sizeRef = useRef({ w: 360, h: 420, dpr: 1 });
  const layersRef = useRef<Layers | null>(null);
  const simRef = useRef(makeSim());
  const bestRef = useRef<BestRecord>({ score: 0, stars: {} });

  const [paused, setPaused] = useState(true); // held until the intro START
  const pausedRef = useRef(false);
  pausedRef.current = paused;
  const [card, setCard] = useState<Card | null>(null);
  const cardRef = useRef<Card | null>(null);
  cardRef.current = card;

  const pendingCardRef = useRef<Card | null>(null);
  const inputRef = useRef({ downAt: -1, hardGlide: false });
  const prevPadRef = useRef({ a: false, b: false, up: false, pause: false });
  const [hud, setHud] = useState({ score: 0, best: 0, stageIdx: 0, phase: 'ready' as Phase });

  const syncHud = useCallback(() => {
    const s = simRef.current;
    setHud({ score: s.score, best: Math.max(bestRef.current.score, s.score), stageIdx: s.stageIdx, phase: s.phase });
  }, []);

  const spawnGate = useCallback(() => {
    const s = simRef.current;
    const { h, w } = sizeRef.current;
    const st = stageDef(s.stageIdx);
    const last = s.gates[s.gates.length - 1];
    const x = last ? last.x + st.spacing : Math.max(w * 0.92, FIRST_GATE_X);
    const cy = nextGapCenter(s.lastGapY || h / 2, Math.random, { top: RAIL_H, bottom: h - RAIL_H }, st);
    s.lastGapY = cy;
    const coinY = cy + (Math.random() - 0.5) * st.gap * 0.5;
    s.gates.push({
      x,
      w: GATE_W,
      gapCenterY: cy,
      gapH: st.gap,
      kind: PART_CYCLE[s.gateCounter % PART_CYCLE.length],
      variant: s.gateCounter,
      coinY,
      coinTaken: false,
      passed: false,
    });
    s.gateCounter += 1;
    s.spawned += 1;
  }, []);

  const startStage = useCallback(
    (stageIdx: number, score: number) => {
      const s = simRef.current;
      const { h } = sizeRef.current;
      s.phase = 'ready';
      s.stageIdx = stageIdx;
      s.score = score;
      s.stageStartScore = score;
      s.gates = [];
      s.spawned = 0;
      s.passed = 0;
      s.coins = 0;
      s.lastGapY = h / 2;
      s.y = h / 2;
      s.vy = 0;
      s.trail = [];
      s.sparks = [];
      s.flashes = [];
      s.cardTimer = 0;
      s.redFlash = 0;
      s.clip.t = 0;
      inputRef.current.downAt = -1;
      for (let i = 0; i < 3; i += 1) spawnGate();
      setCard(null);
      setPaused(false);
      syncHud();
    },
    [spawnGate, syncHud],
  );

  const fullRestart = useCallback(() => {
    startStage(0, 0);
  }, [startStage]);

  useEffect(() => {
    const stored = safeGetJson<BestRecord>(BEST_KEY, { score: 0, stars: {} });
    bestRef.current = { score: stored.score ?? 0, stars: stored.stars ?? {} };
    const synth = new ChiptuneSynth();
    const fx = new ScopeAudioFx();
    synthRef.current = synth;
    fxRef.current = fx;
    synth.startMusic('arcade-pulse');
    startStage(0, 0);
    return () => {
      synth.dispose();
      fx.dispose();
      synthRef.current = null;
      fxRef.current = null;
    };
  }, [startStage]);

  useEffect(() => {
    synthRef.current?.setLocalMuted(paused);
  }, [paused]);

  const triggerPulse = useCallback(() => {
    if (pausedRef.current || cardRef.current) return;
    const s = simRef.current;
    if (s.phase === 'clipped' || s.phase === 'done') return;
    if (s.phase === 'ready') {
      s.phase = 'playing';
      syncHud();
    }
    const p = pulse({ y: s.y, vy: s.vy });
    s.vy = p.vy;
    fxRef.current?.playPulse();
  }, [syncHud]);

  const pressStart = useCallback(() => {
    if (pausedRef.current || cardRef.current) return;
    inputRef.current.downAt = performance.now();
    triggerPulse();
  }, [triggerPulse]);
  const pressEnd = useCallback(() => {
    inputRef.current.downAt = -1;
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W' || e.key === ' ') {
        e.preventDefault();
        if (!e.repeat) pressStart();
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        inputRef.current.hardGlide = true;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') inputRef.current.hardGlide = false;
      else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W' || e.key === ' ') pressEnd();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [pressStart, pressEnd]);

  // size from the container box (ArcadeStage contract)
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const update = () => {
      const w = Math.max(200, Math.floor(el.clientWidth));
      const h = Math.max(160, Math.floor(el.clientHeight));
      sizeRef.current = { w, h, dpr: Math.min(2, window.devicePixelRatio || 1) };
    };
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();

    const burst = (x: number, y: number, color: string, n: number, spd = 120) => {
      const s = simRef.current;
      for (let i = 0; i < n; i += 1) {
        const a = (Math.PI * 2 * i) / n + Math.random() * 0.4;
        const v = spd * (0.35 + Math.random() * 0.8);
        s.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5, color });
      }
    };

    const finishStage = () => {
      const s = simRef.current;
      s.phase = 'done';
      s.doneAt = s.time;
      const stars = starsFromCoins(s.coins, stageDef(s.stageIdx).gates);
      const { record, newBest } = mergeBest(bestRef.current, s.score, s.stageIdx + 1, stars);
      bestRef.current = record;
      safeSetJson(BEST_KEY, record);
      s.cardTimer = 1.1;
      setHud((h) => ({ ...h, phase: 'done' }));
      s.sparks.length = 0;
      burst(sizeRef.current.w * 0.3, s.y, '#F6E29C', 28, 160);
      synthRef.current?.playLevelUp();
      pendingCardRef.current = {
        kind: 'stage',
        stage: s.stageIdx,
        stars,
        score: s.score,
        coins: s.coins,
        best: record.score,
        newBest,
        campaignWin: s.stageIdx === STAGES.length - 1,
      };
    };

    const crash = (px: number) => {
      const s = simRef.current;
      s.phase = 'clipped';
      s.redFlash = 0.5;
      s.cardTimer = 0.8;
      s.clip = { x: px, y: s.y, t: 0.8 };
      burst(px, s.y, '#EF4444', 22, 150);
      burst(px, s.y, '#FCA5A5', 10, 70);
      const { record, newBest } = mergeBest(bestRef.current, s.score, s.stageIdx + 1, 0);
      bestRef.current = record;
      safeSetJson(BEST_KEY, record);
      fxRef.current?.playClip();
      pendingCardRef.current = {
        kind: 'crash',
        stage: s.stageIdx,
        stars: 0,
        score: s.score,
        coins: s.coins,
        best: record.score,
        newBest,
        campaignWin: false,
      };
      syncHud();
    };

    const tick = (now: number) => {
      const dt = Math.min(0.035, Math.max(0.001, (now - last) / 1000));
      last = now;
      const { w: W, h: H, dpr } = sizeRef.current;
      const s = simRef.current;
      const inp = inputRef.current;
      const px = Math.max(76, Math.min(130, W * 0.3));

      // gamepad
      const pad = pollPrimaryGamepad();
      const pp = prevPadRef.current;
      let padGlide = false;
      if (pad.connected) {
        if (pad.pausePressed && !pp.pause) setPaused((p) => !p);
        if ((pad.actionA && !pp.a) || (pad.up && !pp.up)) pressStart();
        if (!pad.actionA && pp.a) pressEnd();
        padGlide = pad.actionB || pad.down;
      }
      prevPadRef.current = { a: pad.actionA, b: pad.actionB, up: pad.up, pause: pad.pausePressed };

      const glide =
        s.phase === 'playing' &&
        (padGlide || inp.hardGlide || (inp.downAt >= 0 && (now - inp.downAt) / 1000 > GLIDE_HOLD_SEC));

      if (!pausedRef.current) {
        s.time += dt;
        if (s.redFlash > 0) s.redFlash = Math.max(0, s.redFlash - dt);
        if (s.clip.t > 0) s.clip.t = Math.max(0, s.clip.t - dt);
        for (const f of s.flashes) f.t -= dt;
        s.flashes = s.flashes.filter((f) => f.t > 0);
        for (const sp of s.sparks) {
          sp.x += sp.vx * dt;
          sp.y += sp.vy * dt;
          sp.life -= dt;
        }
        s.sparks = s.sparks.filter((sp) => sp.life > 0);
        if (s.cardTimer > 0) {
          s.cardTimer -= dt;
          if (s.cardTimer <= 0 && pendingCardRef.current) {
            setCard(pendingCardRef.current);
            pendingCardRef.current = null;
          }
        }

        const st = stageDef(s.stageIdx);
        if (s.phase === 'ready') {
          s.scroll += 40 * dt;
          s.y = H / 2 + Math.sin(s.time * 3) * 14;
          s.trail.push({ s: s.scroll, y: s.y });
        } else if (s.phase === 'playing') {
          s.scroll += st.speed * dt;
          const p = stepPlayer({ y: s.y, vy: s.vy }, dt, glide);
          s.y = p.y;
          s.vy = p.vy;
          s.trail.push({ s: s.scroll, y: s.y });

          const r = PLAYER_R - HIT_MARGIN;
          let clipped = s.y - r < RAIL_H || s.y + r > H - RAIL_H;
          for (const g of s.gates) {
            g.x -= st.speed * dt;
            const topEdge = g.gapCenterY - g.gapH / 2;
            const botEdge = g.gapCenterY + g.gapH / 2;
            if (!g.coinTaken && Math.hypot(px - (g.x + g.w / 2), s.y - g.coinY) <= PLAYER_R + 12) {
              g.coinTaken = true;
              s.coins += 1;
              s.score += COIN_POINTS;
              burst(g.x + g.w / 2, g.coinY, '#FBBF24', 10, 90);
              fxRef.current?.playCoin();
              syncHud();
            }
            const inX = px + r > g.x + 3 && px - r < g.x + g.w - 3;
            if (inX && (s.y - r < topEdge || s.y + r > botEdge)) clipped = true;
            if (!g.passed && g.x + g.w < px - PLAYER_R) {
              g.passed = true;
              s.passed += 1;
              s.score += GATE_POINTS;
              s.flashes.push({ x: g.x + g.w / 2, t: 0.3 });
              fxRef.current?.playCoin();
              syncHud();
            }
          }
          const lastG = s.gates[s.gates.length - 1];
          if (s.spawned < st.gates && lastG && lastG.x + st.spacing < W + 40) spawnGate();
          while (s.gates.length > 0 && s.gates[0].x + s.gates[0].w < -20) s.gates.shift();

          if (clipped) crash(px);
          else if (s.passed >= st.gates) finishStage();
        }
        const cut = s.scroll - (px + 20);
        while (s.trail.length > 2 && s.trail[1].s < cut) s.trail.shift();
      }

      // ---------- render ----------
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
          canvas.width = Math.round(W * dpr);
          canvas.height = Math.round(H * dpr);
        }
        let layers = layersRef.current;
        if (!layers || layers.w !== W || layers.h !== H || layers.dpr !== dpr) {
          layers = buildLayers(W, H, dpr);
          layersRef.current = layers;
        }
        const col = PHOSPHOR[Math.min(PHOSPHOR.length - 1, s.stageIdx)];
        const st = stageDef(s.stageIdx);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, W, H);
        ctx.drawImage(layers.bg, 0, 0, W, H);
        drawParallax(ctx, W, H, s.scroll, s.time, col);

        // scrolling vertical graticule
        const div = W / 10;
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = -(s.scroll % div); x < W; x += div) {
          const xx = Math.round(x) + 0.5;
          ctx.moveTo(xx, RAIL_H);
          ctx.lineTo(xx, H - RAIL_H);
        }
        ctx.stroke();

        // components and coins
        for (const g of s.gates) {
          if (g.x > W + 40) continue;
          const topEdge = g.gapCenterY - g.gapH / 2;
          const botEdge = g.gapCenterY + g.gapH / 2;
          drawPartColumn(ctx, g.x, g.w, RAIL_H, topEdge, g.kind, g.variant);
          drawPartColumn(ctx, g.x, g.w, botEdge, H - RAIL_H, g.kind, g.variant + 2);
          drawGateGlow(ctx, g.x, g.w, topEdge, botEdge, H, col, 0.5 + 0.5 * Math.sin(s.time * 4 + g.variant));
          if (!g.coinTaken) {
            const cx = g.x + g.w / 2;
            const cy = g.coinY + Math.sin(s.time * 5 + g.x * 0.03) * 2.5;
            const cg = ctx.createRadialGradient(cx - 3, cy - 3, 1, cx, cy, 13);
            cg.addColorStop(0, '#FFF8D2');
            cg.addColorStop(0.5, '#D4AF37');
            cg.addColorStop(1, '#7A5510');
            ctx.fillStyle = 'rgba(245, 220, 147, 0.18)';
            ctx.beginPath();
            ctx.arc(cx, cy, 18, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = cg;
            ctx.beginPath();
            ctx.arc(cx, cy, 12, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#FFF2B8';
            ctx.lineWidth = 1.4;
            ctx.stroke();
            ctx.fillStyle = '#3B2A06';
            ctx.font = `800 10px ${FONT}`;
            ctx.textAlign = 'center';
            ctx.fillText('dB', cx, cy + 3.5);
          }
        }

        // phosphor trace with persistence (alpha ramps with age)
        const tr = s.trail;
        if (tr.length > 1) {
          const xAt = (p: TrailPt) => px - (s.scroll - p.s);
          const x0 = Math.max(0, xAt(tr[0]));
          const grad = ctx.createLinearGradient(x0, 0, px, 0);
          const rgb = col;
          grad.addColorStop(0, 'rgba(0,0,0,0)');
          grad.addColorStop(1, rgb);
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          const path = () => {
            ctx.beginPath();
            tr.forEach((p, i) => {
              const sh = Math.sin(s.time * 14 - i * 0.5) * 0.8;
              if (i === 0) ctx.moveTo(xAt(p), p.y + sh);
              else ctx.lineTo(xAt(p), p.y + sh);
            });
          };
          ctx.globalAlpha = 0.16;
          ctx.strokeStyle = grad;
          ctx.lineWidth = 11;
          path();
          ctx.stroke();
          ctx.globalAlpha = 0.4;
          ctx.lineWidth = 5;
          path();
          ctx.stroke();
          ctx.globalAlpha = 0.95;
          ctx.lineWidth = 1.8;
          path();
          ctx.stroke();
          ctx.globalAlpha = 1;
        }

        // gate trigger flash
        for (const f of s.flashes) {
          const a = Math.max(0, f.t / 0.3);
          ctx.fillStyle = `rgba(246, 226, 156, ${0.5 * a})`;
          ctx.fillRect(f.x - 1, RAIL_H, 2, H - RAIL_H * 2);
          ctx.fillStyle = `rgba(246, 226, 156, ${0.9 * a})`;
          ctx.font = `800 10px ${FONT}`;
          ctx.textAlign = 'center';
          ctx.fillText('TRIG', f.x, RAIL_H + 30);
        }

        // signal dot
        if (s.phase !== 'clipped') {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const hg = ctx.createRadialGradient(px, s.y, 1, px, s.y, 38);
          hg.addColorStop(0, col);
          hg.addColorStop(0.35, 'rgba(0,230,255,0.25)');
          hg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.globalAlpha = 0.75;
          ctx.fillStyle = hg;
          ctx.beginPath();
          ctx.arc(px, s.y, 38, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          ctx.globalAlpha = 1;
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(px, s.y, PLAYER_R - 2, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = col;
          ctx.lineWidth = 2;
          ctx.stroke();
          if (glide) {
            ctx.setLineDash([4, 3]);
            ctx.strokeStyle = '#FBBF24';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.arc(px, s.y, PLAYER_R + 6, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }

        // clipping burst: a sine hard-clipped flat on the crash point
        if (s.clip.t > 0) {
          const a = s.clip.t / 0.8;
          ctx.strokeStyle = `rgba(239, 68, 68, ${a})`;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          const amp = 26;
          const lim = 15;
          for (let i = -50; i <= 50; i += 2) {
            const v = Math.max(-lim, Math.min(lim, amp * Math.sin(i * 0.16)));
            if (i === -50) ctx.moveTo(s.clip.x + i, s.clip.y + v);
            else ctx.lineTo(s.clip.x + i, s.clip.y + v);
          }
          ctx.stroke();
        }
        if (s.phase === 'done') {
          const k = Math.min(1, s.time - s.doneAt);
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = `rgba(246, 226, 156, ${0.7 * (1 - k)})`;
          ctx.lineWidth = 3 + 6 * (1 - k);
          ctx.beginPath();
          ctx.arc(px, s.y, 20 + k * Math.max(W, H) * 0.7, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = `rgba(246, 226, 156, ${0.18 * (1 - k)})`;
          ctx.fillRect(0, 0, W, H);
          ctx.restore();
        }
        ctx.globalCompositeOperation = 'lighter';
        for (const sp of s.sparks) {
          ctx.globalAlpha = Math.max(0, sp.life / 0.5);
          ctx.fillStyle = sp.color;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;

        // readouts
        ctx.font = `700 10px ${FONT}`;
        ctx.textAlign = 'left';
        ctx.fillStyle = col;
        ctx.fillText(`CH1 ${st.gainDb} · 2V/div`, 10, RAIL_H + 14);
        ctx.fillStyle = 'rgba(226, 232, 240, 0.75)';
        ctx.fillText(`GATE ${Math.min(s.passed + (s.phase === 'done' ? 0 : 1), st.gates)}/${st.gates}`, 10, H - RAIL_H - 8);

        // messages
        if (pausedRef.current) {
          ctx.fillStyle = 'rgba(4, 10, 14, 0.7)';
          ctx.fillRect(0, 0, W, H);
          ctx.textAlign = 'center';
          ctx.font = `800 18px ${FONT}`;
          ctx.fillStyle = '#F6E29C';
          ctx.fillText('PAUSA', W / 2, H / 2);
        } else if (s.phase === 'ready' && !cardRef.current) {
          const bw = Math.min(W - 24, 270);
          const by = H * 0.62;
          ctx.fillStyle = 'rgba(4, 10, 14, 0.78)';
          ctx.fillRect(W / 2 - bw / 2, by, bw, 62);
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.2;
          ctx.strokeRect(W / 2 - bw / 2, by, bw, 62);
          ctx.textAlign = 'center';
          ctx.font = `800 12px ${FONT}`;
          ctx.fillStyle = col;
          ctx.fillText(`STADIO ${st.stage} · ${st.gainDb}`, W / 2, by + 20);
          ctx.font = `700 11px ${FONT}`;
          ctx.fillStyle = '#E2E8F0';
          ctx.fillText('Tocca per iniziare', W / 2, by + 38);
          ctx.font = `600 10px ${FONT}`;
          ctx.fillStyle = '#94A3B8';
          ctx.fillText('tocca = impulso · tieni = plana', W / 2, by + 54);
        }

        ctx.drawImage(layers.overlay, 0, 0, W, H);
        if (s.redFlash > 0) {
          ctx.fillStyle = `rgba(239, 68, 68, ${s.redFlash * 0.5})`;
          ctx.fillRect(0, 0, W, H);
        }
      }
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [pressEnd, pressStart, spawnGate, syncHud]);

  const handleRetry = useCallback(() => {
    const s = simRef.current;
    startStage(s.stageIdx, s.stageStartScore);
  }, [startStage]);

  const handleNext = useCallback(() => {
    const s = simRef.current;
    if (cardRef.current?.campaignWin) startStage(0, 0);
    else startStage(s.stageIdx + 1, s.score);
  }, [startStage]);

  const st = stageDef(hud.stageIdx);
  const chip = (label: string, value: string, color: string) => (
    <span style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.15, minWidth: 0 }}>
      <span style={{ fontSize: 10, fontWeight: 600, color: '#94A3B8' }}>{label}</span>
      <span style={{ fontSize: 12, fontWeight: 800, color }}>{value}</span>
    </span>
  );
  const hudTop = (
    <div
      className="mono"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        height: 40,
        padding: '0 10px',
        borderRadius: 12,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        border: `1px solid ${PHOSPHOR[hud.stageIdx]}`,
        background: 'rgba(4, 10, 14, 0.6)',
      }}
    >
      {chip('Punti', String(hud.score), PHOSPHOR[hud.stageIdx])}
      {chip('Best', String(hud.best), '#F6E29C')}
      {chip('Stadio', st.gainDb, '#E2E8F0')}
    </div>
  );

  const taglines = [
    'Cristallino. Il tuo oscilloscopio è commosso.',
    'Buono. Il rumore di fondo ha ancora qualcosa da dire.',
    'Passato. Con un po’ di terapia di gruppo.',
  ];

  return (
    <ArcadeStage
      title="Oscilloscope Flappy · Analog CRT"
      subtitle="Tocca = impulso · tieni premuto = plana"
      tutorialHint="Tocca lo schermo per dare un impulso al segnale, tieni premuto per planare. Passa tra i componenti e raccogli i dB."
      paused={paused}
      onTogglePause={() => setPaused((p) => !p)}
      onStart={() => {
        setPaused(false);
        const s = simRef.current;
        if (s.phase === 'ready') {
          s.phase = 'playing';
          syncHud();
          const p = pulse({ y: s.y, vy: s.vy });
          s.vy = p.vy;
        }
      }}
      onRestart={fullRestart}
      hudTop={hudTop}
    >
      <div
        ref={boxRef}
        style={{
          position: 'relative',
          width: '100%',
          flex: '1 1 0',
          minHeight: 0,
          overflow: 'hidden',
          background: '#03070C',
          borderRadius: 12,
          touchAction: 'none',
          userSelect: 'none',
          WebkitUserSelect: 'none',
          cursor: 'pointer',
        }}
        onPointerDown={(e) => {
          e.preventDefault();
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            /* ignore */
          }
          pressStart();
        }}
        onPointerUp={pressEnd}
        onPointerCancel={pressEnd}
        onContextMenu={(e) => e.preventDefault()}
        data-testid="osc-field"
      >
        <canvas
          ref={canvasRef}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block', touchAction: 'none' }}
        />

        {card && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 10,
              background: 'rgba(3, 7, 14, 0.66)',
              backdropFilter: 'blur(3px)',
            }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="card-frame-legendary" data-testid="level-card" style={{ width: 'min(100%, 280px)', maxHeight: '100%' }}>
              <div className="card-frame-inner" style={{ alignItems: 'center', textAlign: 'center', gap: 6, padding: '10px 12px 12px' }}>
                <span className="mono" style={{ fontSize: '0.66rem', letterSpacing: '0.14em', color: card.kind === 'crash' ? '#FCA5A5' : '#F6E29C' }}>
                  {card.kind === 'crash'
                    ? 'CLIPPING'
                    : card.campaignWin
                      ? 'CAMPAGNA COMPLETATA'
                      : `STADIO ${card.stage + 1}/${STAGES.length}`}
                </span>
                <h3 className="collector-title" style={{ fontSize: '1rem', display: 'flex', alignItems: 'center', gap: 6 }}>
                  {card.kind === 'crash' ? null : card.campaignWin ? <Trophy size={18} /> : <Sparkles size={16} />}
                  {card.kind === 'crash' ? 'Segnale saturato' : `${STAGES[card.stage].gainDb} agganciato`}
                </h3>
                <hr className="collector-divider" />
                {card.kind === 'stage' && (
                  <div style={{ display: 'flex', gap: 6 }} aria-label={`${card.stars} stelle su 3`}>
                    {[1, 2, 3].map((n) => (
                      <Star
                        key={n}
                        size={30}
                        strokeWidth={1.6}
                        color={n <= card.stars ? '#F6E29C' : '#475569'}
                        fill={n <= card.stars ? '#D4AF37' : 'transparent'}
                        style={{ filter: n <= card.stars ? 'drop-shadow(0 0 6px rgba(212,175,55,0.7))' : 'none' }}
                      />
                    ))}
                  </div>
                )}
                <div className="mono" style={{ fontSize: '0.8rem', color: '#E2E8F0', lineHeight: 1.45 }}>
                  <div>
                    PUNTI {card.score} · dB {card.coins}/{STAGES[card.stage].gates}
                  </div>
                  <div style={{ color: card.newBest ? '#6EE7B7' : '#94A3B8' }}>
                    {card.newBest ? 'NUOVO RECORD ' : 'RECORD '}
                    {card.best}
                  </div>
                </div>
                <p className="collector-tagline" style={{ fontSize: '0.72rem' }}>
                  {card.kind === 'crash'
                    ? 'Il picco è finito sul componente. Ritenta lo stadio.'
                    : taglines[3 - card.stars]}
                </p>
                <div style={{ display: 'flex', gap: 8, marginTop: 2, width: '100%' }}>
                  <button
                    type="button"
                    className={`btn ${card.kind === 'crash' ? 'btn-primary' : 'btn-ghost'}`}
                    onClick={handleRetry}
                    style={{ flex: 1, minHeight: 44, padding: '6px 10px', fontWeight: 700, justifyContent: 'center' }}
                  >
                    <RotateCcw size={15} />
                    <span>Riprova</span>
                  </button>
                  {card.kind === 'stage' && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={handleNext}
                      style={{ flex: 1.2, minHeight: 44, padding: '6px 10px', fontWeight: 700, justifyContent: 'center' }}
                    >
                      <span>{card.campaignWin ? 'Da capo' : 'Avanti'}</span>
                      <ChevronRight size={16} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </ArcadeStage>
  );
}
