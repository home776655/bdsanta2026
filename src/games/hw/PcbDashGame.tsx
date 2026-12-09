import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Music,
  RotateCcw,
  Shield,
  Timer,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ArcadeStage } from '../../components/ArcadeStage';
import { VirtualJoypad } from '../../components/VirtualJoypad';
import type { DPadDirection, JoypadState } from '../../components/VirtualJoypad';
import { pollPrimaryGamepad } from '../../hooks/useGamepad';
import { ChiptuneSynth } from '../../utils/chiptune';

interface GridPt {
  x: number;
  y: number;
}

type ComponentKind = 'R_s' | 'C_dec';
type PowerUpKind = 'slow' | 'shield';

interface PickupItem {
  x: number;
  y: number;
  kind: ComponentKind;
}

interface PowerUpItem {
  x: number;
  y: number;
  kind: PowerUpKind;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface ElectricArc {
  points: GridPt[];
  life: number;
  maxLife: number;
  color: string;
}

interface BoardTheme {
  name: string;
  maskLight: string;
  maskMid: string;
  maskDark: string;
  copperTrace: string;
  padGold: string;
  silkscreen: string;
  gridLine: string;
  signalColor: string;
  signalGlow: string;
  accentBadge: string;
}

interface DecorativeDecal {
  kind: 'smdR' | 'smdC' | 'capCan' | 'via';
  x: number;
  y: number;
  angle: number;
  label?: string;
}

interface BoardConfig {
  level: number;
  code: string;
  title: string;
  theme: BoardTheme;
  emi: GridPt[];
  ics: Array<{ label: string; sub: string; gx: number; gy: number; gw: number; gh: number }>;
  decals: DecorativeDecal[];
}

type BoardStatus = 'playing' | 'won' | 'fault';

const COLS = 19;
const ROWS = 15;
const CELL = 20;
const CANVAS_W = COLS * CELL; // 380
const CANVAS_H = ROWS * CELL; // 300
const DPR = 3;
const TARGET_COMPONENTS = 6;
const MAX_LEVELS = 5;

const BOARDS: readonly BoardConfig[] = [
  {
    level: 1,
    code: 'AUDIO_PRE',
    title: 'Rev.1 · Verde Smeraldo',
    theme: {
      name: 'Emerald Classic',
      maskLight: '#0D5C38',
      maskMid: '#073A23',
      maskDark: '#031C11',
      copperTrace: 'rgba(245, 220, 147, 0.22)',
      padGold: '#F5DC93',
      silkscreen: 'rgba(236, 253, 245, 0.82)',
      gridLine: 'rgba(110, 231, 183, 0.075)',
      signalColor: '#00E6FF',
      signalGlow: 'rgba(0, 230, 255, 0.9)',
      accentBadge: '#34D399',
    },
    emi: [
      { x: 6, y: 3 },
      { x: 6, y: 4 },
      { x: 12, y: 10 },
      { x: 12, y: 11 },
    ],
    ics: [
      { label: 'DSP', sub: 'AD19', gx: 2, gy: 2, gw: 2, gh: 2 },
      { label: 'FPGA', sub: 'XC7A', gx: 14, gy: 2, gw: 3, gh: 2 },
      { label: 'PLL', sub: 'SI53', gx: 8, gy: 11, gw: 2, gh: 2 },
    ],
    decals: [
      { kind: 'capCan', x: 120, y: 274, angle: 0 },
      { kind: 'capCan', x: 254, y: 24, angle: 0 },
      { kind: 'smdR', x: 106, y: 24, angle: 0, label: '472' },
      { kind: 'smdC', x: 268, y: 276, angle: 0 },
      { kind: 'via', x: 46, y: 148, angle: 0 },
      { kind: 'via', x: 334, y: 148, angle: 0 },
    ],
  },
  {
    level: 2,
    code: 'DSP_CORE',
    title: 'Rev.2 · Blu-Notte',
    theme: {
      name: 'Midnight Cobalt',
      maskLight: '#102D5E',
      maskMid: '#081B3B',
      maskDark: '#030B1A',
      copperTrace: 'rgba(245, 220, 147, 0.26)',
      padGold: '#F5DC93',
      silkscreen: 'rgba(224, 242, 254, 0.84)',
      gridLine: 'rgba(56, 189, 248, 0.08)',
      signalColor: '#00E6FF',
      signalGlow: 'rgba(0, 230, 255, 0.92)',
      accentBadge: '#38BDF8',
    },
    emi: [
      { x: 7, y: 3 },
      { x: 8, y: 3 },
      { x: 11, y: 3 },
      { x: 12, y: 3 },
      { x: 7, y: 11 },
      { x: 8, y: 11 },
      { x: 11, y: 11 },
      { x: 12, y: 11 },
    ],
    ics: [
      { label: 'DSP', sub: 'C674', gx: 9, gy: 6, gw: 2, gh: 2 },
      { label: 'FPGA', sub: 'LFE5', gx: 2, gy: 10, gw: 3, gh: 2 },
      { label: 'PLL', sub: 'LMX2', gx: 14, gy: 2, gw: 2, gh: 2 },
    ],
    decals: [
      { kind: 'capCan', x: 118, y: 26, angle: 0 },
      { kind: 'capCan', x: 244, y: 274, angle: 0 },
      { kind: 'smdR', x: 244, y: 24, angle: 0, label: '103' },
      { kind: 'smdC', x: 126, y: 274, angle: 0 },
      { kind: 'via', x: 34, y: 110, angle: 0 },
      { kind: 'via', x: 346, y: 190, angle: 0 },
    ],
  },
  {
    level: 3,
    code: 'FPGA_FABRIC',
    title: 'Rev.3 · Rosso-Rubino',
    theme: {
      name: 'Ruby Crimson',
      maskLight: '#6F1426',
      maskMid: '#4A0C18',
      maskDark: '#26050B',
      copperTrace: 'rgba(251, 113, 133, 0.24)',
      padGold: '#F6E29C',
      silkscreen: 'rgba(255, 241, 242, 0.82)',
      gridLine: 'rgba(253, 164, 175, 0.08)',
      signalColor: '#FBBF24',
      signalGlow: 'rgba(251, 191, 36, 0.88)',
      accentBadge: '#FB7185',
    },
    emi: [
      { x: 5, y: 2 },
      { x: 5, y: 3 },
      { x: 9, y: 4 },
      { x: 9, y: 5 },
      { x: 9, y: 9 },
      { x: 9, y: 10 },
      { x: 13, y: 11 },
      { x: 13, y: 12 },
      { x: 14, y: 6 },
      { x: 15, y: 6 },
    ],
    ics: [
      { label: 'FPGA', sub: 'VU9P', gx: 11, gy: 2, gw: 3, gh: 2 },
      { label: 'DSP', sub: 'SHARC', gx: 2, gy: 11, gw: 2, gh: 2 },
      { label: 'PLL', sub: '9516', gx: 15, gy: 9, gw: 2, gh: 2 },
    ],
    decals: [
      { kind: 'capCan', x: 64, y: 26, angle: 0 },
      { kind: 'capCan', x: 316, y: 274, angle: 0 },
      { kind: 'smdR', x: 174, y: 24, angle: 0, label: '220' },
      { kind: 'smdC', x: 204, y: 276, angle: 0 },
      { kind: 'via', x: 54, y: 186, angle: 0 },
      { kind: 'via', x: 326, y: 108, angle: 0 },
    ],
  },
  {
    level: 4,
    code: 'PLL_CLOCK',
    title: 'Rev.4 · Nero Matte Oro',
    theme: {
      name: 'Matte Black ENIG',
      maskLight: '#1E2128',
      maskMid: '#121419',
      maskDark: '#07080B',
      copperTrace: 'rgba(212, 175, 55, 0.24)',
      padGold: '#F6E29C',
      silkscreen: 'rgba(246, 226, 156, 0.84)',
      gridLine: 'rgba(212, 175, 55, 0.08)',
      signalColor: '#F6E29C',
      signalGlow: 'rgba(212, 175, 55, 0.9)',
      accentBadge: '#D4AF37',
    },
    emi: [
      { x: 6, y: 2 },
      { x: 6, y: 3 },
      { x: 6, y: 11 },
      { x: 6, y: 12 },
      { x: 12, y: 2 },
      { x: 12, y: 3 },
      { x: 12, y: 11 },
      { x: 12, y: 12 },
      { x: 9, y: 5 },
      { x: 9, y: 9 },
      { x: 15, y: 7 },
      { x: 15, y: 8 },
    ],
    ics: [
      { label: 'PLL', sub: 'OCXO', gx: 8, gy: 6, gw: 3, gh: 2 },
      { label: 'DSP', sub: 'A55', gx: 2, gy: 2, gw: 2, gh: 2 },
      { label: 'FPGA', sub: 'K7', gx: 14, gy: 10, gw: 3, gh: 2 },
    ],
    decals: [
      { kind: 'capCan', x: 170, y: 24, angle: 0 },
      { kind: 'capCan', x: 196, y: 274, angle: 0 },
      { kind: 'smdR', x: 94, y: 24, angle: 0, label: '49R9' },
      { kind: 'smdC', x: 274, y: 24, angle: 0 },
      { kind: 'via', x: 40, y: 150, angle: 0 },
      { kind: 'via', x: 340, y: 150, angle: 0 },
    ],
  },
  {
    level: 5,
    code: 'MASTER_BUS',
    title: 'Rev.5 · Titanio',
    theme: {
      name: 'Brushed Titanium',
      maskLight: '#3B4859',
      maskMid: '#26303D',
      maskDark: '#121821',
      copperTrace: 'rgba(0, 230, 255, 0.22)',
      padGold: '#F6E29C',
      silkscreen: 'rgba(241, 245, 249, 0.85)',
      gridLine: 'rgba(203, 213, 225, 0.09)',
      signalColor: '#00E6FF',
      signalGlow: 'rgba(0, 230, 255, 0.92)',
      accentBadge: '#94A3B8',
    },
    emi: [
      { x: 5, y: 3 },
      { x: 6, y: 3 },
      { x: 12, y: 3 },
      { x: 13, y: 3 },
      { x: 5, y: 11 },
      { x: 6, y: 11 },
      { x: 12, y: 11 },
      { x: 13, y: 11 },
      { x: 9, y: 2 },
      { x: 9, y: 5 },
      { x: 9, y: 9 },
      { x: 9, y: 12 },
      { x: 15, y: 5 },
      { x: 15, y: 9 },
    ],
    ics: [
      { label: 'FPGA', sub: 'XCVU', gx: 7, gy: 6, gw: 2, gh: 2 },
      { label: 'DSP', sub: 'M8', gx: 11, gy: 6, gw: 2, gh: 2 },
      { label: 'PLL', sub: 'TCXO', gx: 2, gy: 11, gw: 2, gh: 2 },
    ],
    decals: [
      { kind: 'capCan', x: 96, y: 24, angle: 0 },
      { kind: 'capCan', x: 286, y: 274, angle: 0 },
      { kind: 'smdR', x: 266, y: 24, angle: 0, label: '100' },
      { kind: 'smdC', x: 114, y: 276, angle: 0 },
      { kind: 'via', x: 30, y: 80, angle: 0 },
      { kind: 'via', x: 350, y: 210, angle: 0 },
    ],
  },
];

const DIR_VECTORS: Record<DPadDirection, GridPt> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

function isOpposite(a: DPadDirection, b: DPadDirection): boolean {
  return (
    (a === 'up' && b === 'down') ||
    (a === 'down' && b === 'up') ||
    (a === 'left' && b === 'right') ||
    (a === 'right' && b === 'left')
  );
}

function findFreeCell(occupied: GridPt[]): GridPt {
  const blocked = new Set(occupied.map((p) => `${p.x},${p.y}`));
  const candidates: GridPt[] = [];
  for (let y = 1; y < ROWS - 1; y += 1) {
    for (let x = 1; x < COLS - 1; x += 1) {
      if (!blocked.has(`${x},${y}`)) {
        candidates.push({ x, y });
      }
    }
  }
  if (candidates.length === 0) {
    return { x: 1, y: 1 };
  }
  return candidates[Math.floor(Math.random() * candidates.length)];
}

export function PcbDashGame() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const synthRef = useRef<ChiptuneSynth | null>(null);
  const boostHeldRef = useRef<boolean>(false);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);

  const [paused, setPaused] = useState<boolean>(false);
  const pausedRef = useRef<boolean>(false);
  pausedRef.current = paused;

  const [musicOn, setMusicOn] = useState<boolean>(true);
  const [sfxOn, setSfxOn] = useState<boolean>(true);
  const sfxOnRef = useRef<boolean>(true);
  sfxOnRef.current = sfxOn;

  const prevPadRef = useRef({
    up: false,
    down: false,
    left: false,
    right: false,
    actionB: false,
    pausePressed: false,
  });

  const simRef = useRef({
    level: 1,
    score: 0,
    collected: 0,
    status: 'playing' as BoardStatus,
    waitingStart: true,
    dir: 'right' as DPadDirection,
    dirQueue: [] as DPadDirection[],
    trail: [
      { x: 4, y: 7 },
      { x: 3, y: 7 },
      { x: 2, y: 7 },
    ] as GridPt[],
    traceEnergy: new Float32Array(COLS * ROWS),
    emi: BOARDS[0].emi.map((p) => ({ ...p })),
    pickup: { x: 10, y: 7, kind: 'R_s' as ComponentKind } as PickupItem,
    powerUp: { x: 8, y: 4, kind: 'shield' as PowerUpKind } as PowerUpItem | null,
    clkOut: null as GridPt | null,
    slowTimer: 0,
    hasShield: false,
    sparks: [] as Spark[],
    arcs: [] as ElectricArc[],
    stepAccum: 0,
    pulseTime: 0,
    boostFlash: 0,
    bannerText: '',
    bannerTimer: 0,
  });

  const [hud, setHud] = useState({
    level: 1,
    score: 0,
    collected: 0,
    status: 'playing' as BoardStatus,
    clkOutOpen: false,
    nextKind: 'R_s' as ComponentKind,
    slowLeft: 0,
    hasShield: false,
  });

  useEffect(() => {
    const synth = new ChiptuneSynth();
    synthRef.current = synth;
    synth.startMusic('hex-groove');
    return () => {
      synth.dispose();
      synthRef.current = null;
    };
  }, []);

  useEffect(() => {
    synthRef.current?.setLocalMuted(paused || !musicOn);
  }, [paused, musicOn]);

  const syncHudFromSim = useCallback(() => {
    const s = simRef.current;
    setHud({
      level: s.level,
      score: s.score,
      collected: s.collected,
      status: s.status,
      clkOutOpen: s.clkOut !== null,
      nextKind: s.pickup.kind,
      slowLeft: Math.ceil(s.slowTimer),
      hasShield: s.hasShield,
    });
  }, []);

  const spawnElectricExplosion = useCallback(
    (gx: number, gy: number, color: string, count = 14, withArcs = false) => {
      const s = simRef.current;
      const cx = gx * CELL + CELL / 2;
      const cy = gy * CELL + CELL / 2;
      for (let i = 0; i < count; i += 1) {
        const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
        const spd = 48 + Math.random() * 98;
        const life = 0.32 + Math.random() * 0.3;
        s.sparks.push({
          x: cx,
          y: cy,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          life,
          maxLife: life,
          size: 1.6 + Math.random() * 2.2,
          color: i % 3 === 0 ? '#FFFFFF' : color,
        });
      }
      if (withArcs) {
        for (let a = 0; a < 4; a += 1) {
          const baseAng = (Math.PI * 2 * a) / 4 + Math.random() * 0.7;
          const pts: GridPt[] = [{ x: cx, y: cy }];
          let px = cx;
          let py = cy;
          for (let seg = 1; seg <= 4; seg += 1) {
            const dist = 5 + Math.random() * 5;
            const jitter = (Math.random() - 0.5) * 0.9;
            px += Math.cos(baseAng + jitter) * dist;
            py += Math.sin(baseAng + jitter) * dist;
            pts.push({ x: px, y: py });
          }
          s.arcs.push({
            points: pts,
            life: 0.34,
            maxLife: 0.34,
            color,
          });
        }
      }
    },
    [],
  );

  const initBoard = useCallback(
    (level: number, keepScore: boolean) => {
      const clampedLv = Math.max(1, Math.min(MAX_LEVELS, level));
      const cfg = BOARDS[clampedLv - 1];
      const s = simRef.current;
      s.level = clampedLv;
      if (!keepScore) {
        s.score = 0;
      }
      s.collected = 0;
      s.status = 'playing';
      s.waitingStart = true;
      s.dir = 'right';
      s.dirQueue = [];
      s.trail = [
        { x: 4, y: 7 },
        { x: 3, y: 7 },
        { x: 2, y: 7 },
      ];
      s.traceEnergy.fill(0);
      for (const seg of s.trail) {
        s.traceEnergy[seg.y * COLS + seg.x] = 0.85;
      }
      s.emi = cfg.emi.map((p) => ({ ...p }));
      const firstSpot = findFreeCell([...s.trail, ...s.emi]);
      s.pickup = { x: firstSpot.x, y: firstSpot.y, kind: 'R_s' };
      const pwrSpot = findFreeCell([...s.trail, ...s.emi, firstSpot]);
      s.powerUp = {
        x: pwrSpot.x,
        y: pwrSpot.y,
        kind: clampedLv % 2 === 1 ? 'shield' : 'slow',
      };
      s.clkOut = null;
      s.slowTimer = 0;
      s.hasShield = false;
      s.sparks = [];
      s.arcs = [];
      s.stepAccum = 0;
      s.boostFlash = 0;
      s.bannerText = cfg.title;
      s.bannerTimer = 1.7;
      setPaused(false);
      syncHudFromSim();
    },
    [syncHudFromSim],
  );

  useEffect(() => {
    initBoard(1, false);
  }, [initBoard]);

  const toggleMusic = useCallback(() => {
    setMusicOn((prev) => !prev);
  }, []);

  const handleTogglePause = useCallback(() => {
    setPaused((prev) => !prev);
  }, []);

  const handleDirectionTap = useCallback((dir: DPadDirection) => {
    if (pausedRef.current) return;
    const s = simRef.current;
    if (s.status !== 'playing') return;
    if (s.waitingStart) {
      if (!isOpposite(dir, s.dir)) {
        s.dir = dir;
        s.waitingStart = false;
        s.stepAccum = 0;
      }
      return;
    }
    const lastPlanned = s.dirQueue.length > 0 ? s.dirQueue[s.dirQueue.length - 1] : s.dir;
    if (dir !== lastPlanned && !isOpposite(dir, lastPlanned) && s.dirQueue.length < 2) {
      s.dirQueue.push(dir);
    }
  }, []);

  const handleJoypadChange = useCallback(
    (state: JoypadState) => {
      boostHeldRef.current = state.actionA;
      const s = simRef.current;
      if (!pausedRef.current && s.status === 'playing' && s.waitingStart) {
        if (state.up) handleDirectionTap('up');
        else if (state.down) handleDirectionTap('down');
        else if (state.right) handleDirectionTap('right');
        else if (state.left) handleDirectionTap('left');
      }
    },
    [handleDirectionTap],
  );

  const handlePressBoost = useCallback(() => {
    if (pausedRef.current) return;
    const s = simRef.current;
    if (s.status === 'playing' && s.waitingStart) {
      s.waitingStart = false;
      s.stepAccum = 0;
    }
    s.boostFlash = 0.35;
  }, []);

  const handlePressReset = useCallback(() => {
    const s = simRef.current;
    if (s.status === 'won') {
      const nextLv = s.level >= MAX_LEVELS ? 1 : s.level + 1;
      initBoard(nextLv, s.level < MAX_LEVELS);
    } else {
      initBoard(s.level, false);
    }
  }, [initBoard]);

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let lastSlowSec = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.035, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      // Poll hardware Gamepad
      const pad = pollPrimaryGamepad();
      const prevPad = prevPadRef.current;
      if (pad.connected) {
        if (pad.pausePressed && !prevPad.pausePressed) {
          setPaused((p) => !p);
        }
        if (!pausedRef.current) {
          if (pad.up && !prevPad.up) handleDirectionTap('up');
          else if (pad.down && !prevPad.down) handleDirectionTap('down');
          else if (pad.left && !prevPad.left) handleDirectionTap('left');
          else if (pad.right && !prevPad.right) handleDirectionTap('right');
          if (pad.actionB && !prevPad.actionB) {
            handlePressReset();
          }
        }
      }
      prevPadRef.current = {
        up: pad.up,
        down: pad.down,
        left: pad.left,
        right: pad.right,
        actionB: pad.actionB,
        pausePressed: pad.pausePressed,
      };

      const s = simRef.current;
      const isBoostActive = boostHeldRef.current || (pad.connected && pad.actionA);

      if (!pausedRef.current) {
        s.pulseTime += dt;
        if (s.boostFlash > 0) s.boostFlash = Math.max(0, s.boostFlash - dt);
        if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt);

        if (s.slowTimer > 0) {
          s.slowTimer = Math.max(0, s.slowTimer - dt);
          const ceilSec = Math.ceil(s.slowTimer);
          if (ceilSec !== lastSlowSec) {
            lastSlowSec = ceilSec;
            syncHudFromSim();
          }
        }

        // Decay illuminated trace propagation energy
        for (let i = 0; i < s.traceEnergy.length; i += 1) {
          if (s.traceEnergy[i] > 0) {
            s.traceEnergy[i] = Math.max(0, s.traceEnergy[i] - dt * 0.42);
          }
        }
        for (const seg of s.trail) {
          s.traceEnergy[seg.y * COLS + seg.x] = 1.0;
        }

        // Update spark particles
        if (s.sparks.length > 0) {
          s.sparks = s.sparks
            .map((sp) => ({
              ...sp,
              x: sp.x + sp.vx * dt,
              y: sp.y + sp.vy * dt,
              vx: sp.vx * 0.94,
              vy: sp.vy * 0.94,
              life: sp.life - dt,
            }))
            .filter((sp) => sp.life > 0);
        }
        if (s.arcs.length > 0) {
          s.arcs = s.arcs
            .map((arc) => ({ ...arc, life: arc.life - dt }))
            .filter((arc) => arc.life > 0);
        }

        if (s.status === 'playing' && !s.waitingStart) {
          const baseStepInterval = Math.max(0.11, 0.205 - (s.level - 1) * 0.018);
          let stepInterval = baseStepInterval;
          if (s.slowTimer > 0) stepInterval *= 1.65;
          if (isBoostActive) stepInterval *= 0.56;

          s.stepAccum += dt;

          while (s.stepAccum >= stepInterval && s.status === 'playing') {
            s.stepAccum -= stepInterval;

            if (s.dirQueue.length > 0) {
              const nextDir = s.dirQueue.shift();
              if (nextDir && !isOpposite(nextDir, s.dir)) {
                s.dir = nextDir;
              }
            }

            const head = s.trail[0];
            const vec = DIR_VECTORS[s.dir];
            const nx = head.x + vec.x;
            const ny = head.y + vec.y;

            const hitWall = nx < 0 || nx >= COLS || ny < 0 || ny >= ROWS;
            const emiIdx = s.emi.findIndex((e) => e.x === nx && e.y === ny);
            const willGrow =
              nx === s.pickup.x && ny === s.pickup.y && s.collected < TARGET_COMPONENTS;
            const bodyToCheck = willGrow ? s.trail : s.trail.slice(0, -1);
            const hitSelf = bodyToCheck.some((seg) => seg.x === nx && seg.y === ny);

            let lethalEmi = false;
            if (emiIdx >= 0) {
              if (s.hasShield) {
                s.hasShield = false;
                s.emi.splice(emiIdx, 1);
                s.score += 150;
                s.bannerText = 'EMI SHIELD ABSORBED!';
                s.bannerTimer = 1.2;
                spawnElectricExplosion(nx, ny, '#38BDF8', 18, true);
                if (sfxOnRef.current) synthRef.current?.playPowerup();
                syncHudFromSim();
              } else {
                lethalEmi = true;
              }
            }

            if (hitWall || lethalEmi || hitSelf) {
              s.status = 'fault';
              spawnElectricExplosion(head.x, head.y, '#EF4444', 24, true);
              if (sfxOnRef.current) synthRef.current?.playFail();
              syncHudFromSim();
              break;
            }

            const nextTrail = [{ x: nx, y: ny }, ...s.trail];
            s.traceEnergy[ny * COLS + nx] = 1.0;

            if (s.powerUp && nx === s.powerUp.x && ny === s.powerUp.y) {
              if (s.powerUp.kind === 'slow') {
                s.slowTimer = 5.0;
                lastSlowSec = 5;
                s.bannerText = 'SLOW CLOCK · 5.0s';
                spawnElectricExplosion(nx, ny, '#FBBF24', 14, false);
              } else {
                s.hasShield = true;
                s.bannerText = 'EMI SHIELD ARMED';
                spawnElectricExplosion(nx, ny, '#38BDF8', 14, false);
              }
              s.bannerTimer = 1.3;
              s.score += 75;
              s.powerUp = null;
              if (sfxOnRef.current) synthRef.current?.playPowerup();
              syncHudFromSim();
            }

            if (s.clkOut && nx === s.clkOut.x && ny === s.clkOut.y) {
              s.trail = nextTrail;
              s.score += 350 + s.level * 120;
              s.status = 'won';
              spawnElectricExplosion(nx, ny, '#FBBF24', 24, true);
              if (sfxOnRef.current) synthRef.current?.playLevelUp();
              syncHudFromSim();
              break;
            }

            if (willGrow) {
              s.trail = nextTrail;
              s.collected += 1;
              s.score += isBoostActive ? 160 : 100;
              spawnElectricExplosion(nx, ny, '#4ADE80', 12, false);
              if (sfxOnRef.current) synthRef.current?.playPoint();

              if (s.collected >= TARGET_COMPONENTS) {
                s.clkOut = findFreeCell([
                  ...s.trail,
                  ...s.emi,
                  ...(s.powerUp ? [{ x: s.powerUp.x, y: s.powerUp.y }] : []),
                ]);
              } else {
                const nextKind: ComponentKind = s.pickup.kind === 'R_s' ? 'C_dec' : 'R_s';
                const occupied = [
                  ...s.trail,
                  ...s.emi,
                  ...(s.powerUp ? [{ x: s.powerUp.x, y: s.powerUp.y }] : []),
                ];
                const nextPos = findFreeCell(occupied);
                s.pickup = { x: nextPos.x, y: nextPos.y, kind: nextKind };

                if (!s.powerUp && (s.collected === 2 || s.collected === 4)) {
                  const pPos = findFreeCell([...occupied, nextPos]);
                  const pKind: PowerUpKind = s.hasShield
                    ? 'slow'
                    : s.collected === 4
                      ? 'slow'
                      : 'shield';
                  s.powerUp = { x: pPos.x, y: pPos.y, kind: pKind };
                }
              }
              syncHudFromSim();
            } else {
              nextTrail.pop();
              s.trail = nextTrail;
            }
          }
        }
      }

      // Render Photorealistic Top-Down PCB Canvas
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (ctx) {
        const cfg = BOARDS[s.level - 1];
        const th = cfg.theme;
        ctx.save();
        ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

        // 1. Soldermask PCB Substrate with subtle fiberglass gradient
        const bgGrad = ctx.createRadialGradient(
          CANVAS_W * 0.45,
          CANVAS_H * 0.42,
          24,
          CANVAS_W * 0.5,
          CANVAS_H * 0.5,
          CANVAS_W * 0.78,
        );
        bgGrad.addColorStop(0, th.maskLight);
        bgGrad.addColorStop(0.55, th.maskMid);
        bgGrad.addColorStop(1, th.maskDark);
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

        // Subtle FR4 fiberglass crosshatch & routing grid
        ctx.strokeStyle = th.gridLine;
        ctx.lineWidth = 0.8;
        for (let c = 0; c <= COLS; c += 1) {
          ctx.beginPath();
          ctx.moveTo(c * CELL, 0);
          ctx.lineTo(c * CELL, CANVAS_H);
          ctx.stroke();
        }
        for (let r = 0; r <= ROWS; r += 1) {
          ctx.beginPath();
          ctx.moveTo(0, r * CELL);
          ctx.lineTo(CANVAS_W, r * CELL);
          ctx.stroke();
        }

        // Background etched differential ENIG copper traces under soldermask
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let b = 0; b < 5; b += 1) {
          const y0 = 30 + b * 60;
          // Primary trace
          ctx.strokeStyle = th.copperTrace;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(12, y0);
          ctx.lineTo(90 + b * 14, y0);
          ctx.lineTo(110 + b * 14, y0 + 18);
          ctx.lineTo(270 - b * 10, y0 + 18);
          ctx.lineTo(290 - b * 10, y0);
          ctx.lineTo(CANVAS_W - 14, y0);
          ctx.stroke();

          // Paired differential companion trace
          ctx.strokeStyle = 'rgba(245, 220, 147, 0.14)';
          ctx.lineWidth = 1.0;
          ctx.beginPath();
          ctx.moveTo(12, y0 + 4.5);
          ctx.lineTo(88 + b * 14, y0 + 4.5);
          ctx.lineTo(108 + b * 14, y0 + 22.5);
          ctx.lineTo(272 - b * 10, y0 + 22.5);
          ctx.lineTo(292 - b * 10, y0 + 4.5);
          ctx.lineTo(CANVAS_W - 14, y0 + 4.5);
          ctx.stroke();

          // Champagne-gold ENIG micro-vias at trace bends
          for (const [vx, vy] of [
            [90 + b * 14, y0],
            [270 - b * 10, y0 + 18],
          ]) {
            ctx.beginPath();
            ctx.arc(vx, vy, 2.2, 0, Math.PI * 2);
            ctx.fillStyle = th.padGold;
            ctx.globalAlpha = 0.45;
            ctx.fill();
            ctx.beginPath();
            ctx.arc(vx, vy, 0.9, 0, Math.PI * 2);
            ctx.fillStyle = '#040812';
            ctx.fill();
            ctx.globalAlpha = 1;
          }
        }
        ctx.restore();

        // Subtle collector-card diagonal brushed metallic sheen over soldermask
        const boardSheen = ctx.createLinearGradient(0, 0, CANVAS_W, CANVAS_H);
        boardSheen.addColorStop(0, 'rgba(255, 255, 255, 0.065)');
        boardSheen.addColorStop(0.32, 'rgba(245, 220, 147, 0.025)');
        boardSheen.addColorStop(0.55, 'rgba(0, 0, 0, 0)');
        boardSheen.addColorStop(1, 'rgba(0, 230, 255, 0.04)');
        ctx.fillStyle = boardSheen;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

        // Energized trace propagation glow across cells visited by signal snake
        ctx.save();
        for (let gy = 0; gy < ROWS; gy += 1) {
          for (let gx = 0; gx < COLS; gx += 1) {
            const energy = s.traceEnergy[gy * COLS + gx];
            if (energy <= 0.02) continue;
            const cx = gx * CELL + CELL / 2;
            const cy = gy * CELL + CELL / 2;
            const rg = ctx.createRadialGradient(cx, cy, 1, cx, cy, CELL * 0.72);
            rg.addColorStop(0, `rgba(0, 230, 255, ${0.32 * energy})`);
            rg.addColorStop(1, 'rgba(0, 230, 255, 0)');
            ctx.fillStyle = rg;
            ctx.fillRect(gx * CELL - 4, gy * CELL - 4, CELL + 8, CELL + 8);

            // Micro via pad illumination on trace
            ctx.strokeStyle = th.signalColor;
            ctx.globalAlpha = energy * 0.42;
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.arc(cx, cy, 2.4, 0, Math.PI * 2);
            ctx.stroke();
            ctx.globalAlpha = 1;
          }
        }
        ctx.restore();

        // Gold Edge-Connector Fingers along bottom-right PCB edge
        for (let i = 0; i < 12; i += 1) {
          const fx = CANVAS_W - 118 + i * 7.5;
          const fy = CANVAS_H - 7;
          const fingerGrad = ctx.createLinearGradient(fx, fy, fx, fy + 6);
          fingerGrad.addColorStop(0, '#FFF2B8');
          fingerGrad.addColorStop(0.5, th.padGold);
          fingerGrad.addColorStop(1, '#785A14');
          ctx.fillStyle = fingerGrad;
          ctx.fillRect(fx, fy, 4.5, 6.5);
        }

        // ENIG Gold 24k Corner Fiducials & Mounting Holes
        const fiducials: GridPt[] = [
          { x: 10, y: 10 },
          { x: CANVAS_W - 10, y: 10 },
          { x: 10, y: CANVAS_H - 10 },
          { x: CANVAS_W - 10, y: CANVAS_H - 10 },
        ];
        for (const f of fiducials) {
          const fg = ctx.createRadialGradient(f.x - 1.5, f.y - 1.5, 0.5, f.x, f.y, 6);
          fg.addColorStop(0, '#FFF5C4');
          fg.addColorStop(0.6, th.padGold);
          fg.addColorStop(1, '#7A5B12');
          ctx.beginPath();
          ctx.arc(f.x, f.y, 5.4, 0, Math.PI * 2);
          ctx.fillStyle = fg;
          ctx.fill();
          ctx.beginPath();
          ctx.arc(f.x, f.y, 2.2, 0, Math.PI * 2);
          ctx.fillStyle = '#05080E';
          ctx.fill();
        }

        // Decorative 3D PCB Components (Electrolytic Caps, SMD Resistors, MLCCs, Vias)
        for (const d of cfg.decals) {
          ctx.save();
          ctx.translate(d.x, d.y);
          ctx.rotate(d.angle);
          if (d.kind === 'capCan') {
            // 3D Cylindrical Electrolytic Capacitor top-down view
            ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
            ctx.beginPath();
            ctx.arc(1.5, 2, 7.2, 0, Math.PI * 2);
            ctx.fill();

            const canGrad = ctx.createRadialGradient(-2, -2, 1, 0, 0, 7.2);
            canGrad.addColorStop(0, '#E2E8F0');
            canGrad.addColorStop(0.55, '#94A3B8');
            canGrad.addColorStop(1, '#334155');
            ctx.fillStyle = canGrad;
            ctx.beginPath();
            ctx.arc(0, 0, 6.8, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#1E293B';
            ctx.lineWidth = 1;
            ctx.stroke();

            // Polarity crescent & stamped vent cross
            ctx.fillStyle = '#0F172A';
            ctx.beginPath();
            ctx.arc(0, 0, 6.4, -Math.PI * 0.35, Math.PI * 0.35);
            ctx.fill();
            ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.moveTo(-3.5, 0);
            ctx.lineTo(2, 0);
            ctx.moveTo(-1, -3.5);
            ctx.lineTo(-1, 3.5);
            ctx.stroke();
          } else if (d.kind === 'smdR') {
            // 0805 SMD Resistor with gold/silver terminations
            ctx.fillStyle = th.padGold;
            ctx.fillRect(-8, -3.5, 3, 7);
            ctx.fillRect(5, -3.5, 3, 7);
            ctx.fillStyle = '#1E293B';
            ctx.fillRect(-5, -3.2, 10, 6.4);
            ctx.font = '700 4.8px JetBrains Mono, monospace';
            ctx.fillStyle = '#E2E8F0';
            ctx.textAlign = 'center';
            ctx.fillText(d.label ?? '472', 0, 1.8);
          } else if (d.kind === 'smdC') {
            // MLCC tan ceramic capacitor
            ctx.fillStyle = '#CBD5E1';
            ctx.fillRect(-7, -3.2, 2.6, 6.4);
            ctx.fillRect(4.4, -3.2, 2.6, 6.4);
            const mlcc = ctx.createLinearGradient(-4, -3, 4, 3);
            mlcc.addColorStop(0, '#D9A066');
            mlcc.addColorStop(1, '#9A632E');
            ctx.fillStyle = mlcc;
            ctx.fillRect(-4.4, -3.2, 8.8, 6.4);
          } else {
            // Gold plated via
            ctx.beginPath();
            ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
            ctx.fillStyle = th.padGold;
            ctx.fill();
            ctx.beginPath();
            ctx.arc(0, 0, 1.3, 0, Math.PI * 2);
            ctx.fillStyle = '#05080E';
            ctx.fill();
          }
          ctx.restore();
        }

        // 3D QFP IC Packages (DSP, FPGA, PLL) with 4-sided gold gull-wing pins & beveled epoxy
        for (const ic of cfg.ics) {
          const ix = ic.gx * CELL + 2.5;
          const iy = ic.gy * CELL + 2.5;
          const iw = ic.gw * CELL - 5;
          const ih = ic.gh * CELL - 5;

          // Drop shadow under QFP package
          ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
          ctx.fillRect(ix + 2, iy + 2.5, iw, ih);

          // 4-sided ENIG Gold gull-wing leads
          ctx.fillStyle = th.padGold;
          const pinCountX = Math.max(4, ic.gw * 3);
          for (let i = 0; i < pinCountX; i += 1) {
            const px = ix + 3.5 + (i * (iw - 7)) / Math.max(1, pinCountX - 1);
            ctx.fillRect(px - 1, iy - 3.2, 2, 3.4);
            ctx.fillRect(px - 1, iy + ih - 0.2, 2, 3.4);
          }
          const pinCountY = Math.max(4, ic.gh * 3);
          for (let i = 0; i < pinCountY; i += 1) {
            const py = iy + 3.5 + (i * (ih - 7)) / Math.max(1, pinCountY - 1);
            ctx.fillRect(ix - 3.2, py - 1, 3.4, 2);
            ctx.fillRect(ix + iw - 0.2, py - 1, 3.4, 2);
          }

          // Beveled epoxy mold package
          const icGrad = ctx.createLinearGradient(ix, iy, ix + iw, iy + ih);
          icGrad.addColorStop(0, '#334155');
          icGrad.addColorStop(0.35, '#1E293B');
          icGrad.addColorStop(1, '#0B111D');
          ctx.fillStyle = icGrad;
          ctx.beginPath();
          ctx.roundRect(ix, iy, iw, ih, 2);
          ctx.fill();

          ctx.strokeStyle = 'rgba(212, 175, 55, 0.65)';
          ctx.lineWidth = 0.9;
          ctx.stroke();

          // Top chamfer specular edge
          ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
          ctx.fillRect(ix + 1.5, iy + 1.2, iw - 3, 2);

          // Pin-1 recessed dimple + gold laser mark
          ctx.beginPath();
          ctx.arc(ix + 5, iy + 5, 1.6, 0, Math.PI * 2);
          ctx.fillStyle = th.padGold;
          ctx.fill();

          ctx.font = '800 7.8px JetBrains Mono, monospace';
          ctx.fillStyle = '#F1F5F9';
          ctx.textAlign = 'center';
          ctx.fillText(ic.label, ix + iw / 2, iy + ih / 2 + 1);
          ctx.font = '600 5.4px JetBrains Mono, monospace';
          ctx.fillStyle = 'rgba(203, 213, 225, 0.68)';
          ctx.fillText(ic.sub, ix + iw / 2, iy + ih / 2 + 8);
          ctx.textAlign = 'left';
        }

        // Crisp Silkscreen Legend
        ctx.font = '700 8px JetBrains Mono, monospace';
        ctx.fillStyle = th.silkscreen;
        ctx.fillText(`PCB:${cfg.code}`, 20, 13);
        ctx.fillText('50Ω · ENIG 24K', CANVAS_W - 92, 13);
        ctx.fillText(`REV_${s.level}.0 · ${th.name.toUpperCase()}`, 20, CANVAS_H - 6);

        // Champagne-Gold ENIG Brushed Metallic Board Edge Bezel
        const bezelGrad = ctx.createLinearGradient(0, 0, CANVAS_W, CANVAS_H);
        bezelGrad.addColorStop(0, '#FFF5C8');
        bezelGrad.addColorStop(0.3, '#D4AF37');
        bezelGrad.addColorStop(0.65, '#F5DC93');
        bezelGrad.addColorStop(1, '#9A7818');
        ctx.strokeStyle = bezelGrad;
        ctx.lineWidth = 2.4;
        ctx.strokeRect(1.2, 1.2, CANVAS_W - 2.4, CANVAS_H - 2.4);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.lineWidth = 0.7;
        ctx.strokeRect(3.2, 3.2, CANVAS_W - 6.4, CANVAS_H - 6.4);

        // EMI Interference Choke/Hazard Modules (3D Ferrite Inductor Coils)
        for (const e of s.emi) {
          const px = e.x * CELL;
          const py = e.y * CELL;
          const pulse = 0.68 + 0.32 * Math.sin(s.pulseTime * 5.5 + e.x + e.y);

          ctx.fillStyle = `rgba(239, 68, 68, ${0.28 * pulse})`;
          ctx.fillRect(px + 1, py + 1, CELL - 2, CELL - 2);

          // 3D Ferrite EMI Core + Copper Windings
          ctx.fillStyle = '#1E293B';
          ctx.fillRect(px + 2.5, py + 2.5, CELL - 5, CELL - 5);
          ctx.strokeStyle = '#EF4444';
          ctx.lineWidth = 1.4;
          ctx.strokeRect(px + 2.5, py + 2.5, CELL - 5, CELL - 5);

          ctx.strokeStyle = `rgba(249, 115, 22, ${0.65 + 0.35 * pulse})`;
          ctx.lineWidth = 1.3;
          for (let w = 0; w < 3; w += 1) {
            const wx = px + 5 + w * 4.5;
            ctx.beginPath();
            ctx.moveTo(wx, py + 3);
            ctx.lineTo(wx + 2, py + CELL - 3);
            ctx.stroke();
          }

          ctx.font = '800 6.5px JetBrains Mono, monospace';
          ctx.fillStyle = '#FECACA';
          ctx.textAlign = 'center';
          ctx.fillText('EMI', px + CELL / 2, py + 12.5);
          ctx.textAlign = 'left';
        }

        // Power-Up Pad (SLOW CLOCK or EMI SHIELD)
        if (s.powerUp) {
          const px = s.powerUp.x * CELL + CELL / 2;
          const py = s.powerUp.y * CELL + CELL / 2;
          const isSlow = s.powerUp.kind === 'slow';
          const pColor = isSlow ? '#FBBF24' : '#38BDF8';
          const halo = 8.5 + Math.sin(s.pulseTime * 6) * 2;

          ctx.beginPath();
          ctx.arc(px, py, halo, 0, Math.PI * 2);
          ctx.strokeStyle = pColor;
          ctx.lineWidth = 1.6;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(px, py, 6.5, 0, Math.PI * 2);
          ctx.fillStyle = isSlow ? 'rgba(245, 158, 11, 0.38)' : 'rgba(56, 189, 248, 0.38)';
          ctx.fill();

          ctx.font = '800 7.5px JetBrains Mono, monospace';
          ctx.fillStyle = '#F8FAFC';
          ctx.textAlign = 'center';
          ctx.fillText(isSlow ? 'CLK' : 'SHD', px, py + 2.6);
          ctx.textAlign = 'left';
        }

        // Collectible 3D SMD Component (R_s Resistor or C_dec Capacitor)
        if (s.collected < TARGET_COMPONENTS) {
          const px = s.pickup.x * CELL;
          const py = s.pickup.y * CELL;
          const isRes = s.pickup.kind === 'R_s';

          ctx.save();
          ctx.shadowColor = '#FBBF24';
          ctx.shadowBlur = 8;
          ctx.fillStyle = th.padGold;
          ctx.fillRect(px + 2, py + 4.5, 4.5, 11);
          ctx.fillRect(px + CELL - 6.5, py + 4.5, 4.5, 11);
          ctx.shadowBlur = 0;

          const bodyGrad = ctx.createLinearGradient(px + 6, py + 4, px + 6, py + 15);
          if (isRes) {
            bodyGrad.addColorStop(0, '#475569');
            bodyGrad.addColorStop(0.5, '#1E293B');
            bodyGrad.addColorStop(1, '#0F172A');
          } else {
            bodyGrad.addColorStop(0, '#FDBA74');
            bodyGrad.addColorStop(0.5, '#C2410C');
            bodyGrad.addColorStop(1, '#7C2D12');
          }
          ctx.fillStyle = bodyGrad;
          ctx.fillRect(px + 6, py + 4.8, CELL - 12, 10.4);
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
          ctx.lineWidth = 0.7;
          ctx.strokeRect(px + 6, py + 4.8, CELL - 12, 10.4);

          ctx.font = '800 7.5px JetBrains Mono, monospace';
          ctx.fillStyle = '#FEF3C7';
          ctx.textAlign = 'center';
          ctx.fillText(isRes ? 'R' : 'C', px + CELL / 2, py + 12.6);
          ctx.restore();
        }

        // Golden ENIG CLK_OUT Victory Pad
        if (s.clkOut) {
          const cx = s.clkOut.x * CELL + CELL / 2;
          const cy = s.clkOut.y * CELL + CELL / 2;
          const ringR = 10 + Math.sin(s.pulseTime * 7) * 2.5;
          ctx.beginPath();
          ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
          ctx.strokeStyle = '#FBBF24';
          ctx.lineWidth = 2;
          ctx.stroke();

          ctx.shadowColor = '#F59E0B';
          ctx.shadowBlur = 12;
          ctx.fillStyle = '#F59E0B';
          ctx.fillRect(s.clkOut.x * CELL + 2, s.clkOut.y * CELL + 2, CELL - 4, CELL - 4);
          ctx.shadowBlur = 0;
          ctx.font = '800 7px JetBrains Mono, monospace';
          ctx.fillStyle = '#041610';
          ctx.textAlign = 'center';
          ctx.fillText('OUT', cx, cy + 2.5);
          ctx.textAlign = 'left';
        }

        // Luminous Signal Propagation Wave along Snake Copper Path
        if (s.trail.length > 1) {
          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';

          // Wide luminous PCB copper trace aura
          ctx.beginPath();
          ctx.moveTo(s.trail[0].x * CELL + CELL / 2, s.trail[0].y * CELL + CELL / 2);
          for (let i = 1; i < s.trail.length; i += 1) {
            ctx.lineTo(s.trail[i].x * CELL + CELL / 2, s.trail[i].y * CELL + CELL / 2);
          }
          ctx.strokeStyle =
            s.status === 'fault'
              ? 'rgba(239, 68, 68, 0.35)'
              : isBoostActive
                ? 'rgba(251, 191, 36, 0.42)'
                : th.signalGlow.replace(/[\d.]+\)$/, '0.32)');
          ctx.lineWidth = 14;
          ctx.stroke();

          // Smooth specular cyan/white core ribbon along the signal path
          ctx.strokeStyle =
            s.status === 'fault'
              ? 'rgba(254, 202, 202, 0.7)'
              : isBoostActive
                ? 'rgba(255, 245, 200, 0.85)'
                : 'rgba(186, 248, 255, 0.72)';
          ctx.lineWidth = 3.2;
          ctx.shadowColor = s.status === 'fault' ? '#EF4444' : th.signalColor;
          ctx.shadowBlur = 10;
          ctx.stroke();
          ctx.shadowBlur = 0;

          // Traveling current pulse packet along the snake trace from tail to head
          const wavePos = ((s.pulseTime * 4.5) % 1) * (s.trail.length - 1);
          const waveIdx = Math.floor(wavePos);
          const waveFrac = wavePos - waveIdx;
          const pA = s.trail[s.trail.length - 1 - waveIdx];
          const pB = s.trail[Math.max(0, s.trail.length - 2 - waveIdx)];
          if (pA && pB) {
            const wx = (pA.x + (pB.x - pA.x) * waveFrac) * CELL + CELL / 2;
            const wy = (pA.y + (pB.y - pA.y) * waveFrac) * CELL + CELL / 2;
            const wg = ctx.createRadialGradient(wx, wy, 1, wx, wy, 12);
            wg.addColorStop(0, '#FFFFFF');
            wg.addColorStop(0.35, th.signalColor);
            wg.addColorStop(1, 'rgba(0, 230, 255, 0)');
            ctx.fillStyle = wg;
            ctx.beginPath();
            ctx.arc(wx, wy, 12, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }

        // Articulated Signal-Snake Segments (Gold/Titanium modules + glowing cyan joints)
        const segCount = s.trail.length;
        for (let idx = segCount - 1; idx >= 1; idx -= 1) {
          const seg = s.trail[idx];
          const prev = s.trail[idx - 1];
          const sx = seg.x * CELL + CELL / 2;
          const sy = seg.y * CELL + CELL / 2;
          const px = prev.x * CELL + CELL / 2;
          const py = prev.y * CELL + CELL / 2;

          const t = idx / Math.max(1, segCount - 1);
          const segRadius = 7.2 - t * 3.6;
          const jointX = (sx + px) * 0.5;
          const jointY = (sy + py) * 0.5;

          ctx.save();
          const jointPulse = 0.72 + 0.28 * Math.sin(s.pulseTime * 10 - idx * 0.8);
          ctx.strokeStyle = s.status === 'fault' ? '#EF4444' : th.signalColor;
          ctx.lineWidth = Math.max(1.8, (1 - t * 0.5) * 3.4);
          ctx.globalAlpha = 0.8 * jointPulse;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(px, py);
          ctx.stroke();

          ctx.globalAlpha = 1;
          ctx.fillStyle = s.status === 'fault' ? '#FCA5A5' : th.signalColor;
          ctx.shadowColor = s.status === 'fault' ? '#EF4444' : th.signalColor;
          ctx.shadowBlur = 7;
          ctx.beginPath();
          ctx.arc(jointX, jointY, Math.max(1.7, segRadius * 0.35), 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          const segAngle = Math.atan2(py - sy, px - sx);
          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(segAngle);

          const bodyGrad = ctx.createLinearGradient(0, -segRadius, 0, segRadius);
          if (s.status === 'fault') {
            bodyGrad.addColorStop(0, '#FCA5A5');
            bodyGrad.addColorStop(0.5, '#DC2626');
            bodyGrad.addColorStop(1, '#450A0A');
          } else if (s.slowTimer > 0) {
            bodyGrad.addColorStop(0, '#E0F2FE');
            bodyGrad.addColorStop(0.45, '#00E6FF');
            bodyGrad.addColorStop(1, '#172434');
          } else {
            bodyGrad.addColorStop(0, '#FFF2B8');
            bodyGrad.addColorStop(0.42, '#D4AF37');
            bodyGrad.addColorStop(1, '#172434');
          }

          ctx.fillStyle = bodyGrad;
          ctx.strokeStyle = isBoostActive ? '#FFF2B8' : 'rgba(246, 226, 156, 0.8)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(
            -segRadius * 1.1,
            -segRadius * 0.88,
            segRadius * 2.2,
            segRadius * 1.76,
            segRadius * 0.85,
          );
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#172434';
          ctx.beginPath();
          ctx.roundRect(
            -segRadius * 0.55,
            -segRadius * 0.44,
            segRadius * 1.1,
            segRadius * 0.88,
            segRadius * 0.4,
          );
          ctx.fill();

          ctx.fillStyle =
            s.status === 'fault' ? '#EF4444' : isBoostActive ? '#FFF2B8' : th.signalColor;
          ctx.beginPath();
          ctx.arc(0, 0, Math.max(1.1, segRadius * 0.25), 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Micro-Probe Head
        const head = s.trail[0];
        const hx = head.x * CELL + CELL / 2;
        const hy = head.y * CELL + CELL / 2;
        const headAngle =
          s.dir === 'right'
            ? 0
            : s.dir === 'down'
              ? Math.PI / 2
              : s.dir === 'left'
                ? Math.PI
                : -Math.PI / 2;

        if (s.hasShield) {
          ctx.beginPath();
          ctx.arc(hx, hy, 12.5 + Math.sin(s.pulseTime * 8) * 1.2, 0, Math.PI * 2);
          ctx.strokeStyle = '#00E6FF';
          ctx.lineWidth = 2;
          ctx.stroke();
        }

        ctx.save();
        ctx.translate(hx, hy);
        ctx.rotate(headAngle);

        const antWave = Math.sin(s.pulseTime * 10) * 0.9;
        ctx.strokeStyle = '#D4AF37';
        ctx.lineWidth = 1.2;
        ctx.lineCap = 'round';
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(4, side * 4.5);
          ctx.quadraticCurveTo(9, side * (6.8 + antWave * 0.4), 12, side * (6.2 + antWave));
          ctx.stroke();

          ctx.fillStyle = s.status === 'fault' ? '#EF4444' : th.signalColor;
          ctx.shadowColor = s.status === 'fault' ? '#EF4444' : th.signalColor;
          ctx.shadowBlur = 7;
          ctx.beginPath();
          ctx.arc(12, side * (6.2 + antWave), 1.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowBlur = 0;
        }

        const headGrad = ctx.createLinearGradient(-8, -8, 9, 8);
        if (s.status === 'fault') {
          headGrad.addColorStop(0, '#FCA5A5');
          headGrad.addColorStop(0.5, '#DC2626');
          headGrad.addColorStop(1, '#450A0A');
        } else {
          headGrad.addColorStop(0, '#FFFFFF');
          headGrad.addColorStop(0.28, '#FFF5C8');
          headGrad.addColorStop(0.62, '#D4AF37');
          headGrad.addColorStop(1, '#6E5210');
        }

        // Subtle forward cyan signal scanner cone
        if (s.status !== 'fault') {
          const coneGrad = ctx.createRadialGradient(8, 0, 1, 14, 0, 18);
          coneGrad.addColorStop(0, 'rgba(0, 230, 255, 0.42)');
          coneGrad.addColorStop(1, 'rgba(0, 230, 255, 0)');
          ctx.fillStyle = coneGrad;
          ctx.beginPath();
          ctx.moveTo(6, -3);
          ctx.lineTo(24, -10);
          ctx.lineTo(24, 10);
          ctx.lineTo(6, 3);
          ctx.closePath();
          ctx.fill();
        }

        ctx.shadowColor = s.status === 'fault' ? '#EF4444' : isBoostActive ? '#FFF5C8' : '#00E6FF';
        ctx.shadowBlur = 13;
        ctx.fillStyle = headGrad;
        ctx.strokeStyle = '#FFF7D6';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(-7.5, -6.5);
        ctx.quadraticCurveTo(2, -8.5, 8.8, -4.2);
        ctx.quadraticCurveTo(10.8, 0, 8.8, 4.2);
        ctx.quadraticCurveTo(2, 8.5, -7.5, 6.5);
        ctx.quadraticCurveTo(-9.5, 0, -7.5, -6.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.shadowBlur = 0;

        // Top glossy chrome/gold specular highlight arc on head
        ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.beginPath();
        ctx.ellipse(-1, -4.6, 5.2, 1.4, -0.15, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#172434';
        ctx.beginPath();
        ctx.roundRect(-6.2, -4.2, 8.2, 8.4, 3.2);
        ctx.fill();

        const visorColor =
          s.status === 'fault' ? '#EF4444' : isBoostActive ? '#FFF2B8' : th.signalColor;
        ctx.fillStyle = '#0B1220';
        ctx.beginPath();
        ctx.roundRect(1.2, -5.0, 5.4, 10.0, 2.6);
        ctx.fill();

        for (const eyeY of [-2.4, 2.4]) {
          ctx.fillStyle = visorColor;
          ctx.shadowColor = visorColor;
          ctx.shadowBlur = 7;
          ctx.beginPath();
          ctx.arc(4.0, eyeY, 1.85, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowBlur = 0;

          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(4.5, eyeY - 0.55, 0.65, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // Electric Arc Bolts & Sparks
        for (const arc of s.arcs) {
          ctx.save();
          ctx.globalAlpha = Math.max(0, arc.life / arc.maxLife);
          ctx.strokeStyle = '#FFFFFF';
          ctx.shadowColor = arc.color;
          ctx.shadowBlur = 10;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          arc.points.forEach((pt, idx) => {
            if (idx === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
          });
          ctx.stroke();
          ctx.restore();
        }

        for (const sp of s.sparks) {
          ctx.save();
          const ratio = Math.max(0, sp.life / sp.maxLife);
          ctx.globalAlpha = ratio;
          ctx.translate(sp.x, sp.y);
          ctx.rotate(Math.atan2(sp.vy, sp.vx));
          ctx.fillStyle = sp.color;
          ctx.shadowColor = sp.color;
          ctx.shadowBlur = 8;
          // Luminous elongated specular spark diamond
          const len = sp.size * (1.4 + ratio * 1.1);
          const wid = sp.size * 0.55;
          ctx.beginPath();
          ctx.moveTo(len, 0);
          ctx.lineTo(0, wid);
          ctx.lineTo(-len * 0.7, 0);
          ctx.lineTo(0, -wid);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(0, 0, Math.max(0.6, wid * 0.55), 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Transient in-board banner
        if (s.bannerTimer > 0 && s.status === 'playing') {
          ctx.save();
          ctx.globalAlpha = Math.min(1, s.bannerTimer * 1.2);
          ctx.fillStyle = 'rgba(6, 12, 20, 0.88)';
          ctx.fillRect(CANVAS_W / 2 - 102, 20, 204, 22);
          ctx.strokeStyle = th.signalColor;
          ctx.lineWidth = 1;
          ctx.strokeRect(CANVAS_W / 2 - 102, 20, 204, 22);
          ctx.font = '800 9.5px JetBrains Mono, monospace';
          ctx.fillStyle = '#E2E8F0';
          ctx.textAlign = 'center';
          ctx.fillText(s.bannerText, CANVAS_W / 2, 34);
          ctx.restore();
        }

        // Safe Start Prompt
        if (s.status === 'playing' && s.waitingStart && !pausedRef.current) {
          ctx.fillStyle = 'rgba(11, 18, 32, 0.86)';
          ctx.fillRect(CANVAS_W / 2 - 134, CANVAS_H - 52, 268, 34);
          ctx.strokeStyle = '#D4AF37';
          ctx.lineWidth = 1.4;
          ctx.strokeRect(CANVAS_W / 2 - 134, CANVAS_H - 52, 268, 34);
          ctx.font = '800 9.5px JetBrains Mono, monospace';
          ctx.fillStyle = '#00E6FF';
          ctx.textAlign = 'center';
          ctx.fillText('SWIPE O FRECCE PER AVVIARE IL CLOCK', CANVAS_W / 2, CANVAS_H - 31);
          ctx.textAlign = 'left';
        }

        if (pausedRef.current) {
          ctx.fillStyle = 'rgba(6, 10, 18, 0.72)';
          ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
          ctx.textAlign = 'center';
          ctx.font = '800 18px JetBrains Mono, monospace';
          ctx.fillStyle = '#F6E29C';
          ctx.fillText('PAUSA', CANVAS_W / 2, CANVAS_H / 2 - 4);
          ctx.font = '700 10px JetBrains Mono, monospace';
          ctx.fillStyle = '#00E6FF';
          ctx.fillText('Premi P o Riprendi per continuare', CANVAS_W / 2, CANVAS_H / 2 + 18);
          ctx.textAlign = 'left';
        } else if (s.status === 'won') {
          ctx.fillStyle = 'rgba(4, 22, 16, 0.84)';
          ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
          ctx.font = '800 18px Inter, sans-serif';
          ctx.fillStyle = '#4ADE80';
          ctx.textAlign = 'center';
          ctx.fillText(
            s.level >= MAX_LEVELS ? 'ALL 5 PCBS ROUTED ✓' : `PCB REV.${s.level} CLOSED ✓`,
            CANVAS_W / 2,
            CANVAS_H / 2 - 8,
          );
          ctx.font = '600 11px JetBrains Mono, monospace';
          ctx.fillStyle = '#FDE68A';
          ctx.fillText(
            s.level >= MAX_LEVELS
              ? 'Premi Rev.1 o RESET per rigiocare'
              : `Premi Scheda ${s.level + 1} o RESET per continuare`,
            CANVAS_W / 2,
            CANVAS_H / 2 + 18,
          );
          ctx.textAlign = 'left';
        } else if (s.status === 'fault') {
          ctx.fillStyle = 'rgba(20, 8, 12, 0.8)';
          ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
          ctx.font = '800 17px Inter, sans-serif';
          ctx.fillStyle = '#FCA5A5';
          ctx.textAlign = 'center';
          ctx.fillText('DRC VIOLATION · EMI / SHORT', CANVAS_W / 2, CANVAS_H / 2 - 8);
          ctx.font = '600 11px JetBrains Mono, monospace';
          ctx.fillStyle = '#CBD5E1';
          ctx.fillText('Premi RESET o Riavvia per riprovare', CANVAS_W / 2, CANVAS_H / 2 + 18);
          ctx.textAlign = 'left';
        }

        ctx.restore();
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [handleDirectionTap, handlePressReset, spawnElectricExplosion, syncHudFromSim]);

  const activeBoard = BOARDS[hud.level - 1];

  const hudTop = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%' }}>
      <div className="row-between" style={{ gap: 6, flexWrap: 'wrap' }}>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <span
            className="badge mono"
            style={{
              borderColor: activeBoard.theme.accentBadge,
              color: activeBoard.theme.accentBadge,
              background: 'rgba(11, 18, 32, 0.78)',
            }}
          >
            <Cpu size={13} />
            <span>
              PCB {hud.level}/{MAX_LEVELS}
            </span>
          </span>
          {hud.clkOutOpen ? (
            <span className="badge badge-amber mono">CLK_OUT!</span>
          ) : (
            <span className="badge badge-cyan mono">
              {hud.nextKind} ({hud.collected}/{TARGET_COMPONENTS})
            </span>
          )}
          <span className="badge mono" style={{ color: '#F6E29C', background: 'rgba(11,18,32,0.75)' }}>
            SCORE {hud.score}
          </span>
          {hud.slowLeft > 0 && (
            <span className="badge badge-amber mono">
              <Timer size={12} />
              <span>SLOW {hud.slowLeft}s</span>
            </span>
          )}
          {hud.hasShield && (
            <span className="badge badge-cyan mono">
              <Shield size={12} />
              <span>SHIELD</span>
            </span>
          )}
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
          {hud.status === 'won' ? (
            <button
              type="button"
              className="btn btn-primary"
              style={{ minHeight: 30, padding: '3px 9px', fontSize: '0.72rem' }}
              onClick={() =>
                initBoard(hud.level >= MAX_LEVELS ? 1 : hud.level + 1, hud.level < MAX_LEVELS)
              }
            >
              <CheckCircle2 size={13} />
              <span>{hud.level >= MAX_LEVELS ? 'Rev.1' : `Scheda ${hud.level + 1}`}</span>
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-secondary"
              style={{ minHeight: 30, padding: '3px 8px', fontSize: '0.72rem' }}
              onClick={() => initBoard(hud.level, false)}
            >
              <RotateCcw size={12} />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* 5-Board Chromatic PCB Selector */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
          gap: 4,
        }}
      >
        {BOARDS.map((b) => {
          const active = hud.level === b.level;
          return (
            <button
              key={b.level}
              type="button"
              onClick={() => initBoard(b.level, false)}
              className="mono"
              style={{
                padding: '4px 2px',
                borderRadius: 7,
                fontSize: '0.66rem',
                fontWeight: 800,
                border: `1.5px solid ${active ? b.theme.accentBadge : 'rgba(148,163,184,0.22)'}`,
                background: active ? 'rgba(15, 23, 42, 0.9)' : 'rgba(11, 18, 32, 0.65)',
                color: active ? b.theme.accentBadge : '#94A3B8',
                cursor: 'pointer',
              }}
            >
              PCB.{b.level}
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <ArcadeStage
      title="PCB Dash · High-Speed Router"
      subtitle={activeBoard.title}
      tutorialHint="Swipe sul PCB, frecce o PAD per instradare il segnale · Raccogli 6 SMD poi raggiungi OUT"
      paused={paused}
      onTogglePause={handleTogglePause}
      onRestart={() => initBoard(hud.level, false)}
      preferLandscape
      hudTop={hudTop}
      overlayControls={
        <VirtualJoypad
          mode="4way"
          labelA="BOOST"
          toneA="amber"
          labelB="RESET"
          toneB="cyan"
          onChange={handleJoypadChange}
          onDirectionTap={handleDirectionTap}
          onPressA={handlePressBoost}
          onPressB={handlePressReset}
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
          background: '#05080F',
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
            borderRadius: 10,
            touchAction: 'none',
          }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            swipeStartRef.current = { x: e.clientX, y: e.clientY };
          }}
          onPointerMove={(e) => {
            const start = swipeStartRef.current;
            if (!start) return;
            const dx = e.clientX - start.x;
            const dy = e.clientY - start.y;
            if (Math.hypot(dx, dy) < 18) return;
            if (Math.abs(dx) > Math.abs(dy)) {
              handleDirectionTap(dx > 0 ? 'right' : 'left');
            } else {
              handleDirectionTap(dy > 0 ? 'down' : 'up');
            }
            swipeStartRef.current = { x: e.clientX, y: e.clientY };
          }}
          onPointerUp={() => {
            swipeStartRef.current = null;
          }}
          onPointerCancel={() => {
            swipeStartRef.current = null;
          }}
        />
      </div>
    </ArcadeStage>
  );
}
