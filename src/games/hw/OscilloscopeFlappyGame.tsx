import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, Music, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { ArcadeStage } from '../../components/ArcadeStage';
import { VirtualJoypad } from '../../components/VirtualJoypad';
import type { JoypadState } from '../../components/VirtualJoypad';
import { pollPrimaryGamepad } from '../../hooks/useGamepad';
import { isGlobalAudioMuted } from '../../utils/audioSettings';
import { ChiptuneSynth } from '../../utils/chiptune';

type GamePhase = 'ready' | 'playing' | 'clipped';
type ComponentKind = 'resistor' | 'capacitor' | 'inductor';

interface GainStage {
  stage: number;
  label: string;
  gainDb: string;
  minScore: number;
  phosphor: string;
  glow: string;
  bgTint: string;
  speed: number;
  gap: number;
}

const GAIN_STAGES: readonly GainStage[] = [
  {
    stage: 1,
    label: 'STAGE 1 · P31 CYAN',
    gainDb: '+6dB',
    minScore: 0,
    phosphor: '#00E6FF',
    glow: 'rgba(0, 230, 255, 0.85)',
    bgTint: 'rgba(0, 230, 255, 0.045)',
    speed: 112,
    gap: 114,
  },
  {
    stage: 2,
    label: 'STAGE 2 · P1 GREEN',
    gainDb: '+12dB',
    minScore: 5,
    phosphor: '#10B981',
    glow: 'rgba(16, 185, 129, 0.85)',
    bgTint: 'rgba(16, 185, 129, 0.055)',
    speed: 126,
    gap: 108,
  },
  {
    stage: 3,
    label: 'STAGE 3 · P7 AMBER',
    gainDb: '+18dB',
    minScore: 10,
    phosphor: '#F6E29C',
    glow: 'rgba(212, 175, 55, 0.88)',
    bgTint: 'rgba(212, 175, 55, 0.065)',
    speed: 140,
    gap: 102,
  },
  {
    stage: 4,
    label: 'STAGE 4 · OPTICAL',
    gainDb: '+24dB',
    minScore: 16,
    phosphor: '#38BDF8',
    glow: 'rgba(56, 189, 248, 0.88)',
    bgTint: 'rgba(56, 189, 248, 0.07)',
    speed: 152,
    gap: 97,
  },
  {
    stage: 5,
    label: 'STAGE 5 · MASTER',
    gainDb: 'MASTER',
    minScore: 23,
    phosphor: '#22D3EE',
    glow: 'rgba(34, 211, 238, 0.94)',
    bgTint: 'rgba(212, 175, 55, 0.08)',
    speed: 164,
    gap: 92,
  },
];

function getStageForScore(score: number): GainStage {
  let chosen = GAIN_STAGES[0];
  for (const st of GAIN_STAGES) {
    if (score >= st.minScore) chosen = st;
  }
  return chosen;
}

interface RailPair {
  x: number;
  w: number;
  gapCenterY: number;
  gapH: number;
  kind: ComponentKind;
  passed: boolean;
  coinY: number | null;
  coinCollected: boolean;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
}

class ScopeAudioFx {
  private ctx: AudioContext | null = null;
  private disposed = false;

  private ensureCtx(): AudioContext | null {
    if (this.disposed || isGlobalAudioMuted() || typeof window === 'undefined') {
      return null;
    }
    if (!this.ctx) {
      const win = window as Window & { webkitAudioContext?: typeof AudioContext };
      const Ctor = window.AudioContext ?? win.webkitAudioContext;
      if (!Ctor) return null;
      try {
        this.ctx = new Ctor();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx.state === 'running' ? this.ctx : null;
  }

  public playPulse(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(380, now);
    osc.frequency.exponentialRampToValueAtTime(920, now + 0.065);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public playDamp(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(145, now + 0.085);
    gain.gain.setValueAtTime(0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public playCoin(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    [880, 1318.5].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.045);
      gain.gain.setValueAtTime(0.055, now + idx * 0.045);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.045 + 0.11);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.045);
      osc.stop(now + idx * 0.045 + 0.12);
    });
  }

  public playClip(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(185, now);
    osc.frequency.exponentialRampToValueAtTime(62, now + 0.22);
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  public dispose(): void {
    this.disposed = true;
    if (this.ctx) {
      const c = this.ctx;
      this.ctx = null;
      void c.close().catch(() => {});
    }
  }
}

const CANVAS_W = 380;
const CANVAS_H = 300;
const DPR = 3;
const PLAYER_X = 116;
const PLAYER_R = 8;
const HIT_MARGIN = 2.5;
const TRAIL_LEN = 92;
const GRAVITY = 610;
const PULSE_IMPULSE = -238;
const RAIL_SPACING = 178;
const COMPONENT_CYCLE: readonly ComponentKind[] = ['resistor', 'capacitor', 'inductor'];

function drawElectronicComponent(
  ctx: CanvasRenderingContext2D,
  x: number,
  y0: number,
  y1: number,
  w: number,
  kind: ComponentKind,
  isTop: boolean,
): void {
  const h = y1 - y0;
  if (h <= 2) return;
  const cx = x + w / 2;

  ctx.save();

  // Metallic tinned copper axial lead spine
  const leadGrad = ctx.createLinearGradient(cx - 2.5, 0, cx + 2.5, 0);
  leadGrad.addColorStop(0, '#64748B');
  leadGrad.addColorStop(0.5, '#F1F5F9');
  leadGrad.addColorStop(1, '#475569');
  ctx.fillStyle = leadGrad;
  ctx.fillRect(cx - 2.2, y0, 4.4, h);

  const bodyPadTop = isTop ? 4 : 8;
  const bodyPadBot = isTop ? 8 : 4;
  const bodyY = y0 + bodyPadTop;
  const bodyH = Math.max(0, h - bodyPadTop - bodyPadBot);

  if (bodyH > 8) {
    if (kind === 'resistor') {
      // Ceramic Resistor Body with 4 Color Bands
      const bx = x + 4;
      const bw = w - 8;
      const resGrad = ctx.createLinearGradient(bx, 0, bx + bw, 0);
      resGrad.addColorStop(0, '#9A8268');
      resGrad.addColorStop(0.32, '#EFE2CC');
      resGrad.addColorStop(0.7, '#CBB596');
      resGrad.addColorStop(1, '#6E5A46');
      ctx.fillStyle = resGrad;
      ctx.beginPath();
      ctx.roundRect(bx, bodyY, bw, bodyH, 6);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.lineWidth = 0.8;
      ctx.stroke();

      // 4 Resistor Color Code Bands
      const bands = ['#78350F', '#0F172A', '#DC2626', '#D4AF37'];
      const bandGap = bodyH / 5.5;
      for (let i = 0; i < bands.length; i += 1) {
        const by = bodyY + bandGap * (i + 0.9);
        if (by + 3.5 < bodyY + bodyH - 2) {
          ctx.fillStyle = bands[i];
          ctx.fillRect(bx + 0.8, by, bw - 1.6, 3.6);
        }
      }
    } else if (kind === 'capacitor') {
      // Electrolytic Capacitor Cylindrical Can with Polarity Stripe
      const bx = x + 2;
      const bw = w - 4;
      const capGrad = ctx.createLinearGradient(bx, 0, bx + bw, 0);
      capGrad.addColorStop(0, '#0F172A');
      capGrad.addColorStop(0.3, '#3B82F6');
      capGrad.addColorStop(0.55, '#1D4ED8');
      capGrad.addColorStop(1, '#0B132B');
      ctx.fillStyle = capGrad;
      ctx.beginPath();
      ctx.roundRect(bx, bodyY, bw, bodyH, 4);
      ctx.fill();

      // White polarity stripe with '-' markings
      ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
      ctx.fillRect(bx + bw - 7.5, bodyY + 1, 5, bodyH - 2);
      ctx.fillStyle = '#0F172A';
      ctx.font = '800 6px JetBrains Mono, monospace';
      ctx.textAlign = 'center';
      if (bodyH > 20) {
        ctx.fillText('-', bx + bw - 5, bodyY + bodyH * 0.5);
      }

      // Metallic aluminum crimp rim near gap
      const rimY = isTop ? bodyY + bodyH - 5 : bodyY;
      ctx.fillStyle = '#CBD5E1';
      ctx.fillRect(bx, rimY, bw, 5);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(bx, bodyY, bw, bodyH);
    } else {
      // Toroidal Copper-Wound Inductor mounted along rail
      const bx = x + 3;
      const bw = w - 6;
      const coreGrad = ctx.createLinearGradient(bx, 0, bx + bw, 0);
      coreGrad.addColorStop(0, '#1E293B');
      coreGrad.addColorStop(0.45, '#475569');
      coreGrad.addColorStop(1, '#0F172A');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.roundRect(bx, bodyY, bw, bodyH, 8);
      ctx.fill();
      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Enamel copper wire windings across core
      const turns = Math.max(3, Math.floor(bodyH / 7));
      for (let t = 0; t < turns; t += 1) {
        const wy = bodyY + 4 + (t * (bodyH - 8)) / Math.max(1, turns - 1);
        const wireGrad = ctx.createLinearGradient(bx - 1, wy, bx + bw + 1, wy);
        wireGrad.addColorStop(0, '#9A3412');
        wireGrad.addColorStop(0.45, '#FDBA74');
        wireGrad.addColorStop(1, '#7C2D12');
        ctx.strokeStyle = wireGrad;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(bx - 1, wy - 1.5);
        ctx.lineTo(bx + bw + 1, wy + 1.5);
        ctx.stroke();
      }
    }
  }

  // Crisp gold contact cap at exact gap boundary so hitbox is 100% readable
  const capY = isTop ? y1 - 6 : y0;
  const capGrad = ctx.createLinearGradient(x - 2, 0, x + w + 2, 0);
  capGrad.addColorStop(0, '#8F6F1A');
  capGrad.addColorStop(0.5, '#F6E29C');
  capGrad.addColorStop(1, '#6D5210');
  ctx.fillStyle = capGrad;
  ctx.fillRect(x - 1, capY, w + 2, 6);
  ctx.strokeStyle = '#FFF2B8';
  ctx.lineWidth = 0.9;
  ctx.strokeRect(x - 1, capY, w + 2, 6);

  ctx.restore();
}

export function OscilloscopeFlappyGame() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const synthRef = useRef<ChiptuneSynth | null>(null);
  const fxRef = useRef<ScopeAudioFx | null>(null);

  const [paused, setPaused] = useState<boolean>(false);
  const pausedRef = useRef<boolean>(false);
  pausedRef.current = paused;

  const [musicOn, setMusicOn] = useState<boolean>(true);
  const [sfxOn, setSfxOn] = useState<boolean>(true);
  const sfxOnRef = useRef<boolean>(true);
  sfxOnRef.current = sfxOn;

  const dampHeldRef = useRef<boolean>(false);
  const dampKeyHeldRef = useRef<boolean>(false);
  const dampTapTimerRef = useRef<number>(0);

  const prevPadRef = useRef({
    actionA: false,
    actionB: false,
    up: false,
    pausePressed: false,
  });

  const simRef = useRef({
    phase: 'ready' as GamePhase,
    y: CANVAS_H / 2,
    vy: 0,
    score: 0,
    bestScore: 0,
    stage: 1,
    railCounter: 0,
    rails: [] as RailPair[],
    trail: [] as number[],
    sparks: [] as Spark[],
    scrollX: 0,
    time: 0,
    bannerText: '',
    bannerTimer: 0,
    clipFlash: 0,
  });

  const [hud, setHud] = useState({
    phase: 'ready' as GamePhase,
    score: 0,
    bestScore: 0,
    stage: 1,
    damping: false,
  });

  const syncHud = useCallback(() => {
    const s = simRef.current;
    setHud({
      phase: s.phase,
      score: s.score,
      bestScore: s.bestScore,
      stage: s.stage,
      damping: dampHeldRef.current || dampKeyHeldRef.current || dampTapTimerRef.current > 0,
    });
  }, []);

  const spawnRail = (xPos: number, gapH: number): RailPair => {
    const s = simRef.current;
    const kind = COMPONENT_CYCLE[s.railCounter % COMPONENT_CYCLE.length];
    s.railCounter += 1;
    const margin = 46 + gapH / 2;
    const gapCenterY = margin + Math.random() * (CANVAS_H - margin * 2);
    const hasCoin = Math.random() < 0.85;
    const coinOffset = (Math.random() - 0.5) * (gapH * 0.42);
    return {
      x: xPos,
      w: 34,
      gapCenterY,
      gapH,
      kind,
      passed: false,
      coinY: hasCoin ? gapCenterY + coinOffset : null,
      coinCollected: false,
    };
  };

  const resetScope = useCallback(() => {
    const s = simRef.current;
    s.phase = 'ready';
    s.y = CANVAS_H / 2;
    s.vy = 0;
    s.score = 0;
    s.stage = 1;
    s.railCounter = 0;
    s.rails = [
      spawnRail(CANVAS_W + 70, GAIN_STAGES[0].gap),
      spawnRail(CANVAS_W + 70 + RAIL_SPACING, GAIN_STAGES[0].gap),
      spawnRail(CANVAS_W + 70 + RAIL_SPACING * 2, GAIN_STAGES[0].gap),
    ];
    s.trail = Array<number>(TRAIL_LEN).fill(CANVAS_H / 2);
    s.sparks = [];
    s.bannerText = '';
    s.bannerTimer = 0;
    s.clipFlash = 0;
    dampTapTimerRef.current = 0;
    setPaused(false);
    syncHud();
  }, [syncHud]);

  useEffect(() => {
    const synth = new ChiptuneSynth();
    const fx = new ScopeAudioFx();
    synthRef.current = synth;
    fxRef.current = fx;
    synth.startMusic('arcade-pulse');
    resetScope();
    return () => {
      synth.dispose();
      fx.dispose();
      synthRef.current = null;
      fxRef.current = null;
    };
  }, [resetScope]);

  useEffect(() => {
    synthRef.current?.setLocalMuted(paused || !musicOn);
  }, [paused, musicOn]);

  const toggleMusic = useCallback(() => {
    setMusicOn((prev) => !prev);
  }, []);

  const handleTogglePause = useCallback(() => {
    setPaused((prev) => !prev);
  }, []);

  const triggerPulse = useCallback(() => {
    if (pausedRef.current) return;
    const s = simRef.current;
    if (s.phase === 'clipped') {
      resetScope();
      return;
    }
    if (s.phase === 'ready') {
      s.phase = 'playing';
      s.bannerText = 'TRIGGER LOCKED!';
      s.bannerTimer = 0.9;
    }
    s.vy = PULSE_IMPULSE;
    if (sfxOnRef.current) fxRef.current?.playPulse();
    syncHud();
  }, [resetScope, syncHud]);

  const triggerDamp = useCallback(() => {
    if (pausedRef.current) return;
    const s = simRef.current;
    if (s.phase !== 'playing') return;
    dampTapTimerRef.current = 0.34;
    if (s.vy > 0) {
      s.vy *= 0.45;
    }
    if (sfxOnRef.current) fxRef.current?.playDamp();
    syncHud();
  }, [syncHud]);

  const handleJoypadChange = useCallback(
    (state: JoypadState) => {
      const wasHeld = dampHeldRef.current;
      dampHeldRef.current = state.actionB;
      if (wasHeld !== state.actionB) {
        syncHud();
      }
    },
    [syncHud],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (pausedRef.current) return;
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        if (!e.repeat) triggerPulse();
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        if (!dampKeyHeldRef.current) {
          dampKeyHeldRef.current = true;
          triggerDamp();
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        dampKeyHeldRef.current = false;
        syncHud();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [syncHud, triggerDamp, triggerPulse]);

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const spawnBurst = (x: number, y: number, color: string, count = 12) => {
      const s = simRef.current;
      for (let i = 0; i < count; i += 1) {
        const ang = (Math.PI * 2 * i) / count + Math.random() * 0.35;
        const spd = 45 + Math.random() * 90;
        s.sparks.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          life: 0.45,
          maxLife: 0.45,
          color,
        });
      }
    };

    const tick = (now: number) => {
      const dt = Math.min(0.035, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const pad = pollPrimaryGamepad();
      const prevPad = prevPadRef.current;
      let padDampHeld = false;
      if (pad.connected) {
        if (pad.pausePressed && !prevPad.pausePressed) {
          setPaused((p) => !p);
        }
        if (!pausedRef.current) {
          if ((pad.actionA && !prevPad.actionA) || (pad.up && !prevPad.up)) {
            triggerPulse();
          }
          if (pad.actionB && !prevPad.actionB) {
            triggerDamp();
          }
          padDampHeld = pad.actionB || pad.down;
        }
      }
      prevPadRef.current = {
        actionA: pad.actionA,
        actionB: pad.actionB,
        up: pad.up,
        pausePressed: pad.pausePressed,
      };

      const s = simRef.current;
      const stageDef = getStageForScore(s.score);
      const isDamping =
        dampHeldRef.current ||
        dampKeyHeldRef.current ||
        padDampHeld ||
        dampTapTimerRef.current > 0;

      if (!pausedRef.current) {
        s.time += dt;
        if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt);
        if (s.clipFlash > 0) s.clipFlash = Math.max(0, s.clipFlash - dt);
        if (dampTapTimerRef.current > 0) {
          dampTapTimerRef.current = Math.max(0, dampTapTimerRef.current - dt);
        }

        if (s.sparks.length > 0) {
          s.sparks = s.sparks
            .map((sp) => ({
              ...sp,
              x: sp.x + sp.vx * dt,
              y: sp.y + sp.vy * dt,
              life: sp.life - dt,
            }))
            .filter((sp) => sp.life > 0);
        }

        if (s.phase === 'ready') {
          s.scrollX = (s.scrollX + 65 * dt) % 38;
          s.y = CANVAS_H / 2 + Math.sin(s.time * 3.2) * 18;
          s.trail.push(s.y);
          if (s.trail.length > TRAIL_LEN) s.trail.shift();
        } else if (s.phase === 'playing') {
          s.scrollX = (s.scrollX + stageDef.speed * dt) % 38;

          const effGravity = isDamping ? GRAVITY * 0.46 : GRAVITY;
          s.vy += effGravity * dt;
          if (isDamping && s.vy > 0) {
            s.vy = Math.min(s.vy * Math.exp(-7.5 * dt), 78);
          } else {
            s.vy = Math.min(s.vy, 340);
          }
          s.y += s.vy * dt;

          s.trail.push(s.y);
          if (s.trail.length > TRAIL_LEN) s.trail.shift();

          // Forgiving hitbox with -2.5px gentle margin
          let clipped =
            s.y - (PLAYER_R - HIT_MARGIN) < 8 || s.y + (PLAYER_R - HIT_MARGIN) > CANVAS_H - 8;

          for (const rail of s.rails) {
            rail.x -= stageDef.speed * dt;

            const topH = rail.gapCenterY - rail.gapH / 2;
            const botY = rail.gapCenterY + rail.gapH / 2;

            if (rail.coinY !== null && !rail.coinCollected) {
              const coinX = rail.x + rail.w / 2;
              if (Math.hypot(PLAYER_X - coinX, s.y - rail.coinY) <= PLAYER_R + 12) {
                rail.coinCollected = true;
                s.score += 2;
                s.bestScore = Math.max(s.bestScore, s.score);
                spawnBurst(coinX, rail.coinY, '#FBBF24', 10);
                if (sfxOnRef.current) fxRef.current?.playCoin();

                const nextSt = getStageForScore(s.score);
                if (nextSt.stage > s.stage) {
                  s.stage = nextSt.stage;
                  s.bannerText = `${nextSt.label} (${nextSt.gainDb})`;
                  s.bannerTimer = 1.4;
                  if (sfxOnRef.current) synthRef.current?.playLevelUp();
                }
                syncHud();
              }
            }

            const inX =
              PLAYER_X + PLAYER_R - HIT_MARGIN > rail.x &&
              PLAYER_X - PLAYER_R + HIT_MARGIN < rail.x + rail.w;
            if (
              inX &&
              (s.y - PLAYER_R + HIT_MARGIN < topH || s.y + PLAYER_R - HIT_MARGIN > botY)
            ) {
              clipped = true;
            }

            if (!rail.passed && rail.x + rail.w < PLAYER_X - PLAYER_R) {
              rail.passed = true;
              s.score += 1;
              s.bestScore = Math.max(s.bestScore, s.score);
              if (sfxOnRef.current) fxRef.current?.playCoin();

              const nextSt = getStageForScore(s.score);
              if (nextSt.stage > s.stage) {
                s.stage = nextSt.stage;
                s.bannerText = `${nextSt.label} (${nextSt.gainDb})`;
                s.bannerTimer = 1.4;
                if (sfxOnRef.current) synthRef.current?.playLevelUp();
              }
              syncHud();
            }
          }

          if (s.rails.length > 0 && s.rails[0].x + s.rails[0].w < -12) {
            s.rails.shift();
            const lastX = s.rails[s.rails.length - 1]?.x ?? CANVAS_W;
            const activeStage = getStageForScore(s.score);
            s.rails.push(spawnRail(lastX + RAIL_SPACING, activeStage.gap));
          }

          if (clipped) {
            s.phase = 'clipped';
            s.clipFlash = 0.45;
            s.bestScore = Math.max(s.bestScore, s.score);
            spawnBurst(PLAYER_X, Math.max(14, Math.min(CANVAS_H - 14, s.y)), '#EF4444', 18);
            if (sfxOnRef.current) fxRef.current?.playClip();
            syncHud();
          }
        }
      }

      // Render True Analog CRT Oscilloscope Canvas
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

        // Clip inside curved CRT phosphor screen perimeter
        ctx.beginPath();
        ctx.roundRect(0, 0, CANVAS_W, CANVAS_H, 18);
        ctx.clip();

        // Phosphor Glass Tube Deep Background
        const tubeGrad = ctx.createRadialGradient(
          CANVAS_W * 0.5,
          CANVAS_H * 0.5,
          24,
          CANVAS_W * 0.5,
          CANVAS_H * 0.5,
          CANVAS_W * 0.72,
        );
        tubeGrad.addColorStop(0, '#0D2129');
        tubeGrad.addColorStop(0.6, '#07131B');
        tubeGrad.addColorStop(1, '#02070B');
        ctx.fillStyle = tubeGrad;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        ctx.fillStyle = stageDef.bgTint;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

        // Etched CRT Graticule Grid + Sub-division Crosshairs
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
        ctx.lineWidth = 1;
        for (let x = -s.scrollX; x <= CANVAS_W; x += 38) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, CANVAS_H);
          ctx.stroke();
        }
        for (let y = 30; y < CANVAS_H; y += 30) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(CANVAS_W, y);
          ctx.stroke();
        }

        // Center 0V Reference Axis with Oscilloscope Sub-tick Marks
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
        ctx.beginPath();
        ctx.moveTo(0, CANVAS_H / 2);
        ctx.lineTo(CANVAS_W, CANVAS_H / 2);
        ctx.stroke();
        for (let tx = 8; tx < CANVAS_W; tx += 9.5) {
          ctx.beginPath();
          ctx.moveTo(tx, CANVAS_H / 2 - 2.5);
          ctx.lineTo(tx, CANVAS_H / 2 + 2.5);
          ctx.stroke();
        }
        for (let ty = 12; ty < CANVAS_H - 12; ty += 7.5) {
          ctx.beginPath();
          ctx.moveTo(CANVAS_W / 2 - 2.5, ty);
          ctx.lineTo(CANVAS_W / 2 + 2.5, ty);
          ctx.stroke();
        }

        // Gleaming Metallic +VDD / -VDD Electrode Boundary Rails
        const topRailGrad = ctx.createLinearGradient(0, 0, 0, 8);
        topRailGrad.addColorStop(0, '#475569');
        topRailGrad.addColorStop(0.35, '#CBD5E1');
        topRailGrad.addColorStop(0.65, '#991B1B');
        topRailGrad.addColorStop(1, '#EF4444');
        ctx.fillStyle = topRailGrad;
        ctx.fillRect(0, 0, CANVAS_W, 8);

        const botRailGrad = ctx.createLinearGradient(0, CANVAS_H - 8, 0, CANVAS_H);
        botRailGrad.addColorStop(0, '#EF4444');
        botRailGrad.addColorStop(0.35, '#991B1B');
        botRailGrad.addColorStop(0.7, '#CBD5E1');
        botRailGrad.addColorStop(1, '#334155');
        ctx.fillStyle = botRailGrad;
        ctx.fillRect(0, CANVAS_H - 8, CANVAS_W, 8);

        // Champagne-gold electrode contact ribs
        ctx.fillStyle = 'rgba(245, 220, 147, 0.55)';
        for (let rx = 24; rx < CANVAS_W - 24; rx += 32) {
          ctx.fillRect(rx, 1.5, 10, 2);
          ctx.fillRect(rx, CANVAS_H - 3.5, 10, 2);
        }

        // Specular energized rail rim
        ctx.strokeStyle = 'rgba(254, 202, 202, 0.82)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(0, 8);
        ctx.lineTo(CANVAS_W, 8);
        ctx.moveTo(0, CANVAS_H - 8);
        ctx.lineTo(CANVAS_W, CANVAS_H - 8);
        ctx.stroke();

        // Crisp +VDD / -VDD electrode labels
        ctx.font = '800 6.5px JetBrains Mono, monospace';
        ctx.fillStyle = '#FFF5C8';
        ctx.fillText('+VDD', 14, 6.5);
        ctx.fillText('-VDD', 14, CANVAS_H - 2);
        ctx.textAlign = 'right';
        ctx.fillText('+VDD', CANVAS_W - 14, 6.5);
        ctx.fillText('-VDD', CANVAS_W - 14, CANVAS_H - 2);
        ctx.textAlign = 'left';

        // Electronic Component Obstacles (Resistors, Electrolytic Caps, Toroidal Inductors)
        for (const rail of s.rails) {
          const topH = rail.gapCenterY - rail.gapH / 2;
          const botY = rail.gapCenterY + rail.gapH / 2;

          drawElectronicComponent(ctx, rail.x, 8, topH, rail.w, rail.kind, true);
          drawElectronicComponent(ctx, rail.x, botY, CANVAS_H - 8, rail.w, rail.kind, false);

          if (rail.coinY !== null && !rail.coinCollected) {
            const cx = rail.x + rail.w / 2;
            const cy = rail.coinY + Math.sin(s.time * 5 + rail.x * 0.03) * 3;
            ctx.save();
            ctx.shadowColor = '#F5DC93';
            ctx.shadowBlur = 12;
            const coinGrad = ctx.createRadialGradient(cx - 3, cy - 3, 1, cx, cy, 11);
            coinGrad.addColorStop(0, 'rgba(255, 248, 210, 0.55)');
            coinGrad.addColorStop(0.55, 'rgba(212, 175, 55, 0.34)');
            coinGrad.addColorStop(1, 'rgba(120, 85, 16, 0.55)');
            ctx.beginPath();
            ctx.arc(cx, cy, 10.5, 0, Math.PI * 2);
            ctx.fillStyle = coinGrad;
            ctx.fill();
            ctx.strokeStyle = '#FFF2B8';
            ctx.lineWidth = 1.8;
            ctx.stroke();
            ctx.shadowBlur = 0;
            ctx.font = '800 7.5px JetBrains Mono, monospace';
            ctx.fillStyle = '#FFFBEB';
            ctx.textAlign = 'center';
            ctx.fillText('6dB', cx, cy + 2.8);
            ctx.restore();
          }
        }

        // Long Phosphor Persistence Signal Trail (multi-pass warm CRT bloom + afterglow)
        if (s.trail.length > 1) {
          const stepX = 1.28;
          // Pass 0: Wide warm golden-phosphor ambient persistence halo
          ctx.save();
          ctx.beginPath();
          for (let i = 0; i < s.trail.length; i += 1) {
            const idxFromHead = s.trail.length - 1 - i;
            const tx = PLAYER_X - idxFromHead * stepX;
            const ty = s.trail[i] + Math.sin(s.time * 10 - i * 0.35) * 1.4;
            if (i === 0) ctx.moveTo(tx, ty);
            else ctx.lineTo(tx, ty);
          }
          ctx.strokeStyle = 'rgba(245, 220, 147, 0.14)';
          ctx.lineWidth = 13;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.stroke();

          // Pass 1: Lingering phosphor afterglow ghost
          ctx.strokeStyle = stageDef.phosphor;
          ctx.globalAlpha = 0.28;
          ctx.lineWidth = 7.5;
          ctx.stroke();
          ctx.restore();

          // Pass 2: Segmented fading phosphor bloom from tail to head
          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.shadowColor = stageDef.glow;
          ctx.shadowBlur = 12;
          for (let i = 1; i < s.trail.length; i += 1) {
            const frac = i / (s.trail.length - 1);
            const idx0 = s.trail.length - 1 - (i - 1);
            const idx1 = s.trail.length - 1 - i;
            const x0 = PLAYER_X - idx0 * stepX;
            const x1 = PLAYER_X - idx1 * stepX;
            const shimmer0 =
              Math.sin(s.time * 16 - (i - 1) * 0.45) * (s.phase === 'playing' ? 1.3 : 0.6);
            const shimmer1 =
              Math.sin(s.time * 16 - i * 0.45) * (s.phase === 'playing' ? 1.3 : 0.6);
            ctx.beginPath();
            ctx.moveTo(x0, s.trail[i - 1] + shimmer0);
            ctx.lineTo(x1, s.trail[i] + shimmer1);
            ctx.strokeStyle = stageDef.phosphor;
            ctx.globalAlpha = 0.12 + frac * 0.88;
            ctx.lineWidth = 1.4 + frac * 2.1;
            ctx.stroke();
          }
          ctx.restore();

          // Pass 3: Razor-sharp bright electron core on most recent 32 samples
          ctx.save();
          ctx.beginPath();
          const startCore = Math.max(0, s.trail.length - 32);
          for (let i = startCore; i < s.trail.length; i += 1) {
            const idxFromHead = s.trail.length - 1 - i;
            const tx = PLAYER_X - idxFromHead * stepX;
            const shimmer = Math.sin(s.time * 16 - i * 0.45) * (s.phase === 'playing' ? 1.3 : 0.6);
            const ty = s.trail[i] + shimmer;
            if (i === startCore) ctx.moveTo(tx, ty);
            else ctx.lineTo(tx, ty);
          }
          ctx.strokeStyle = '#F8FAFC';
          ctx.globalAlpha = 0.85;
          ctx.lineWidth = 1.4;
          ctx.stroke();
          ctx.restore();
        }

        // V_sig Electron Beam Spot + Damping Ring
        if (isDamping && s.phase === 'playing') {
          ctx.beginPath();
          ctx.arc(PLAYER_X, s.y, PLAYER_R + 6, 0, Math.PI * 2);
          ctx.strokeStyle = '#FBBF24';
          ctx.lineWidth = 1.8;
          ctx.setLineDash([4, 3]);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        ctx.save();
        ctx.shadowColor = s.phase === 'clipped' ? '#EF4444' : stageDef.glow;
        ctx.shadowBlur = 16;
        ctx.beginPath();
        ctx.arc(PLAYER_X, s.y, PLAYER_R, 0, Math.PI * 2);
        ctx.fillStyle = s.phase === 'clipped' ? '#EF4444' : '#FFFFFF';
        ctx.fill();
        ctx.strokeStyle = s.phase === 'clipped' ? '#FCA5A5' : stageDef.phosphor;
        ctx.lineWidth = 2.4;
        ctx.stroke();
        ctx.restore();

        ctx.font = '800 8px JetBrains Mono, monospace';
        ctx.fillStyle = stageDef.phosphor;
        ctx.fillText('V_sig', PLAYER_X - 14, Math.max(20, s.y - 13));

        // Sparks
        for (const sp of s.sparks) {
          ctx.globalAlpha = Math.max(0, sp.life / sp.maxLife);
          ctx.fillStyle = sp.color;
          ctx.fillRect(sp.x - 1.8, sp.y - 1.8, 3.6, 3.6);
        }
        ctx.globalAlpha = 1;

        // Scope HUD Telemetry Overlay
        ctx.font = '700 8.5px JetBrains Mono, monospace';
        ctx.fillStyle = stageDef.phosphor;
        ctx.fillText(`CH1: ${stageDef.gainDb} · 2V/div`, 12, 21);
        ctx.fillStyle = 'rgba(226, 232, 240, 0.74)';
        ctx.textAlign = 'right';
        ctx.fillText(`TRIG: AUTO · BEST ${s.bestScore}`, CANVAS_W - 12, 21);
        ctx.textAlign = 'left';

        // Stage Up Banner
        if (s.bannerTimer > 0 && s.phase === 'playing' && !pausedRef.current) {
          ctx.save();
          ctx.globalAlpha = Math.min(1, s.bannerTimer * 1.4);
          ctx.fillStyle = 'rgba(4, 10, 14, 0.88)';
          ctx.fillRect(CANVAS_W / 2 - 100, 32, 200, 22);
          ctx.strokeStyle = stageDef.phosphor;
          ctx.lineWidth = 1.2;
          ctx.strokeRect(CANVAS_W / 2 - 100, 32, 200, 22);
          ctx.font = '800 9.5px JetBrains Mono, monospace';
          ctx.fillStyle = stageDef.phosphor;
          ctx.textAlign = 'center';
          ctx.fillText(s.bannerText, CANVAS_W / 2, 46);
          ctx.restore();
        }

        if (pausedRef.current) {
          ctx.fillStyle = 'rgba(4, 10, 14, 0.76)';
          ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
          ctx.textAlign = 'center';
          ctx.font = '800 18px JetBrains Mono, monospace';
          ctx.fillStyle = '#F6E29C';
          ctx.fillText('PAUSA', CANVAS_W / 2, CANVAS_H / 2 - 4);
          ctx.font = '700 10px JetBrains Mono, monospace';
          ctx.fillStyle = stageDef.phosphor;
          ctx.fillText('Premi P o Riprendi per continuare', CANVAS_W / 2, CANVAS_H / 2 + 18);
          ctx.textAlign = 'left';
        } else if (s.phase === 'ready') {
          ctx.fillStyle = 'rgba(4, 10, 14, 0.78)';
          ctx.fillRect(CANVAS_W / 2 - 120, CANVAS_H / 2 + 28, 240, 44);
          ctx.strokeStyle = stageDef.phosphor;
          ctx.lineWidth = 1.4;
          ctx.strokeRect(CANVAS_W / 2 - 120, CANVAS_H / 2 + 28, 240, 44);
          ctx.textAlign = 'center';
          ctx.font = '800 11.5px JetBrains Mono, monospace';
          ctx.fillStyle = stageDef.phosphor;
          ctx.fillText('TAP / PULSE PER INIZIARE', CANVAS_W / 2, CANVAS_H / 2 + 47);
          ctx.font = '600 9.5px JetBrains Mono, monospace';
          ctx.fillStyle = '#CBD5E1';
          ctx.fillText('Evita i componenti · DAMP per planare', CANVAS_W / 2, CANVAS_H / 2 + 64);
          ctx.textAlign = 'left';
        } else if (s.phase === 'clipped') {
          if (s.clipFlash > 0) {
            ctx.fillStyle = `rgba(239, 68, 68, ${s.clipFlash * 0.45})`;
            ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
          }
          ctx.fillStyle = 'rgba(14, 6, 10, 0.84)';
          ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
          ctx.textAlign = 'center';
          ctx.font = '800 18px JetBrains Mono, monospace';
          ctx.fillStyle = '#EF4444';
          ctx.fillText('HARD CLIPPING!', CANVAS_W / 2, CANVAS_H / 2 - 16);
          ctx.font = '700 12px JetBrains Mono, monospace';
          ctx.fillStyle = '#FDE68A';
          ctx.fillText(
            `SCORE ${s.score} · ${stageDef.gainDb} · BEST ${s.bestScore}`,
            CANVAS_W / 2,
            CANVAS_H / 2 + 8,
          );
          ctx.fillStyle = '#67E8F9';
          ctx.fillText('Tocca schermo o PULSE per Riprovare', CANVAS_W / 2, CANVAS_H / 2 + 30);
          ctx.textAlign = 'left';
        }

        // Subtle CRT Scanlines
        ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
        for (let sy = 0; sy < CANVAS_H; sy += 3) {
          ctx.fillRect(0, sy, CANVAS_W, 1);
        }

        // Curvilinear CRT Barrel Vignette + Optical Glass Reflection + Gold Rim
        const vignette = ctx.createRadialGradient(
          CANVAS_W * 0.5,
          CANVAS_H * 0.5,
          CANVAS_W * 0.3,
          CANVAS_W * 0.5,
          CANVAS_H * 0.5,
          CANVAS_W * 0.68,
        );
        vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
        vignette.addColorStop(0.75, 'rgba(0, 0, 0, 0.16)');
        vignette.addColorStop(1, 'rgba(0, 0, 0, 0.62)');
        ctx.fillStyle = vignette;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

        const glassSheen = ctx.createLinearGradient(0, 0, CANVAS_W * 0.8, CANVAS_H);
        glassSheen.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
        glassSheen.addColorStop(0.28, 'rgba(255, 255, 255, 0.015)');
        glassSheen.addColorStop(0.35, 'rgba(255, 255, 255, 0)');
        glassSheen.addColorStop(1, 'rgba(0, 0, 0, 0.25)');
        ctx.fillStyle = glassSheen;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

        // Refined Brushed Dark-Metal CRT Bezel + Champagne-Gold Hardware Screws
        const outerBezelGrad = ctx.createLinearGradient(0, 0, CANVAS_W, CANVAS_H);
        outerBezelGrad.addColorStop(0, '#64748B');
        outerBezelGrad.addColorStop(0.25, '#1E293B');
        outerBezelGrad.addColorStop(0.5, '#334155');
        outerBezelGrad.addColorStop(0.78, '#0F172A');
        outerBezelGrad.addColorStop(1, '#475569');
        ctx.strokeStyle = outerBezelGrad;
        ctx.lineWidth = 6.5;
        ctx.beginPath();
        ctx.roundRect(1.5, 1.5, CANVAS_W - 3, CANVAS_H - 3, 18);
        ctx.stroke();

        // Inner champagne-gold & chrome chamfer ring
        const innerRimGrad = ctx.createLinearGradient(0, 0, CANVAS_W, CANVAS_H);
        innerRimGrad.addColorStop(0, '#FFF5C8');
        innerRimGrad.addColorStop(0.4, '#D4AF37');
        innerRimGrad.addColorStop(0.75, '#94A3B8');
        innerRimGrad.addColorStop(1, '#F5DC93');
        ctx.strokeStyle = innerRimGrad;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(4.5, 4.5, CANVAS_W - 9, CANVAS_H - 9, 15);
        ctx.stroke();

        // 4 Subtle Champagne-Gold Slotted Corner Screws
        for (const [scx, scy] of [
          [11, 11],
          [CANVAS_W - 11, 11],
          [11, CANVAS_H - 11],
          [CANVAS_W - 11, CANVAS_H - 11],
        ]) {
          const screwGrad = ctx.createRadialGradient(scx - 1, scy - 1, 0.3, scx, scy, 3.6);
          screwGrad.addColorStop(0, '#FFF7D6');
          screwGrad.addColorStop(0.55, '#D4AF37');
          screwGrad.addColorStop(1, '#5C440C');
          ctx.beginPath();
          ctx.arc(scx, scy, 3.2, 0, Math.PI * 2);
          ctx.fillStyle = screwGrad;
          ctx.fill();
          ctx.strokeStyle = 'rgba(15, 23, 42, 0.8)';
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(scx - 1.8, scy - 1.2);
          ctx.lineTo(scx + 1.8, scy + 1.2);
          ctx.stroke();
        }

        ctx.restore();
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [syncHud, triggerDamp, triggerPulse]);

  const activeStage = getStageForScore(hud.score);

  const hudTop = (
    <div className="row-between" style={{ gap: 6, flexWrap: 'wrap', width: '100%' }}>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        <span
          className="badge mono"
          style={{
            background: activeStage.bgTint,
            borderColor: activeStage.phosphor,
            color: activeStage.phosphor,
          }}
        >
          <Activity size={13} />
          <span>{activeStage.gainDb}</span>
        </span>
        <span className="badge mono" style={{ color: '#F8FAFC', background: 'rgba(11,18,32,0.78)' }}>
          SCORE <strong style={{ color: activeStage.phosphor, marginLeft: 4 }}>{hud.score}</strong>
        </span>
        <span className="badge mono" style={{ color: '#F6E29C', background: 'rgba(11,18,32,0.78)' }}>
          BEST {hud.bestScore}
        </span>
        {hud.damping && <span className="badge badge-amber mono">DAMP</span>}
      </div>

      <div className="row" style={{ gap: 5 }}>
        <button
          type="button"
          className={`btn mono ${musicOn ? 'btn-primary' : 'btn-secondary'}`}
          onClick={toggleMusic}
          aria-pressed={musicOn}
          style={{ minHeight: 30, padding: '3px 8px', fontSize: '0.68rem', fontWeight: 800 }}
        >
          <Music size={12} />
          <span>{musicOn ? 'ON' : 'OFF'}</span>
        </button>
        <button
          type="button"
          className={`btn ${sfxOn ? 'btn-secondary' : 'btn-ghost'}`}
          onClick={() => setSfxOn((p) => !p)}
          aria-pressed={sfxOn}
          aria-label="Attiva o disattiva SFX"
          style={{ minHeight: 30, padding: '3px 7px' }}
        >
          {sfxOn ? <Volume2 size={13} /> : <VolumeX size={13} />}
        </button>
        <button
          type="button"
          className={`btn ${hud.phase === 'clipped' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={resetScope}
          style={{ minHeight: 30, padding: '3px 9px', fontSize: '0.72rem' }}
        >
          <RotateCcw size={12} />
          <span>{hud.phase === 'clipped' ? 'Riprova' : 'Reset'}</span>
        </button>
      </div>
    </div>
  );

  return (
    <ArcadeStage
      title="Oscilloscope Flappy · Analog CRT"
      subtitle={activeStage.label}
      tutorialHint="Tap o PULSE per spinta verso l'alto · Tieni DAMP per planare tra resistori e condensatori"
      paused={paused}
      onTogglePause={handleTogglePause}
      onRestart={resetScope}
      preferLandscape
      hudTop={hudTop}
      overlayControls={
        <VirtualJoypad
          mode="2way"
          labelA="PULSE"
          toneA="cyan"
          labelB="DAMP"
          toneB="amber"
          onChange={handleJoypadChange}
          onPressA={triggerPulse}
          onPressB={triggerDamp}
        />
      }
    >
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#03070C',
          padding: 4,
          boxSizing: 'border-box',
        }}
      >
        <canvas
          ref={canvasRef}
          width={CANVAS_W * DPR}
          height={CANVAS_H * DPR}
          style={{
            width: 'auto',
            height: 'auto',
            maxWidth: '100%',
            maxHeight: '100%',
            aspectRatio: `${CANVAS_W} / ${CANVAS_H}`,
            display: 'block',
            borderRadius: 16,
            cursor: 'pointer',
            touchAction: 'none',
          }}
          onPointerDown={(e) => {
            e.preventDefault();
            triggerPulse();
          }}
        />
      </div>
    </ArcadeStage>
  );
}
