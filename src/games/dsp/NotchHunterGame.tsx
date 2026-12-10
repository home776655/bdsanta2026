import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Bomb, Volume2, VolumeX, Zap } from 'lucide-react';
import { ArcadeStage } from '../../components/ArcadeStage';
import { pollPrimaryGamepad } from '../../hooks/useGamepad';
import { ChiptuneSynth } from '../../utils/chiptune';
import { isGlobalAudioMuted, subscribeGlobalAudioMuted } from '../../utils/audioSettings';
import { safeGetJson, safeSetJson } from '../../utils/storage';
import { EndCard } from '../shared/EndCard';
import { mergeBest, starsFromTable, stepHoldTimer } from '../shared/gameProgress';
import type { BestRecord, HoldTimerState } from '../shared/gameProgress';
import {
  F_MAX_HZ,
  F_MIN_HZ,
  STAR_TIMES_SEC,
  ZAP_HOLD_SEC,
  attenuationDb,
  clamp,
  comboPips,
  consumeBomb,
  formatHz,
  freqHzToNorm,
  normToFreqHz,
  notchMagSq,
  pickArmedPeak,
  qFromNorm,
  qToNorm,
  registerKills,
  registerMiss,
  whistleAmp,
  LEVEL_PLANS,
} from './notchHunterLogic';
import type { ComboState } from './notchHunterLogic';

interface LevelDef {
  level: number;
  title: string;
  hint: string;
  totalToClear: number;
  maxSimultaneous: number;
  spawnGapSec: number;
  sweepMode: boolean;
  harmonicCascade: boolean;
  roomStorm: boolean;
}

interface DynamicPeak {
  id: number;
  baseFreqHz: number;
  currentDb: number;
  targetDb: number;
  growthRateDbPerSec: number;
  resonanceQ: number;
  sweepSpanHz: number;
  sweepRateRad: number;
  phaseOffset: number;
  isHarmonicChild: boolean;
  cascadeTimerSec: number;
  cascadeSpawned: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}
interface Ring {
  x: number;
  y: number;
  life: number;
  maxLife: number;
  color: string;
  maxRadius: number;
}
interface Floater {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}
interface Collapse {
  x: number;
  y: number;
  life: number;
  maxLife: number;
}

interface EndCardData {
  failed: boolean;
  level: number;
  stars: number;
  timeSec: number;
  score: number;
  best?: BestRecord;
  newBest?: boolean;
  victory: boolean;
}

const LEVELS: readonly LevelDef[] = [
  { level: 1, title: 'Fischi Fissi', hint: 'Centra il picco rosso: resta fermo 0,5 s', totalToClear: LEVEL_PLANS[0].totalToClear, maxSimultaneous: LEVEL_PLANS[0].maxSimultaneous, spawnGapSec: LEVEL_PLANS[0].spawnGapSec, sweepMode: false, harmonicCascade: false, roomStorm: false },
  { level: 2, title: 'Doppio Feedback', hint: 'Due fischi: tieni d’occhio l’headroom', totalToClear: LEVEL_PLANS[1].totalToClear, maxSimultaneous: LEVEL_PLANS[1].maxSimultaneous, spawnGapSec: LEVEL_PLANS[1].spawnGapSec, sweepMode: false, harmonicCascade: false, roomStorm: false },
  { level: 3, title: 'Sweep Mobili', hint: 'Fischi mobili: Q più largo per inseguirli', totalToClear: LEVEL_PLANS[2].totalToClear, maxSimultaneous: LEVEL_PLANS[2].maxSimultaneous, spawnGapSec: LEVEL_PLANS[2].spawnGapSec, sweepMode: true, harmonicCascade: false, roomStorm: false },
  { level: 4, title: 'Cascata Armonica', hint: 'Abbatti la fondamentale prima dell’armonica', totalToClear: LEVEL_PLANS[3].totalToClear, maxSimultaneous: LEVEL_PLANS[3].maxSimultaneous, spawnGapSec: LEVEL_PLANS[3].spawnGapSec, sweepMode: true, harmonicCascade: true, roomStorm: false },
  { level: 5, title: 'Room Storm', hint: '3 kill di fila caricano la Q-BOMB', totalToClear: LEVEL_PLANS[4].totalToClear, maxSimultaneous: LEVEL_PLANS[4].maxSimultaneous, spawnGapSec: LEVEL_PLANS[4].spawnGapSec, sweepMode: true, harmonicCascade: true, roomStorm: true },
];

const BEST_KEY = 'notchhunter:best';
const DB_MIN = -54;
const DB_MAX = 6;
const BIN_COUNT = 120;
const MAX_LIVES = 3;
const TOUCH_CURSOR_OFFSET = 40;
const DB_TICKS = [0, -12, -24, -36, -48] as const;
const FREQ_LABELS = [200, 500, 1000, 2000, 4000, 8000] as const;
const FREQ_MINOR = [300, 400, 700, 1500, 3000, 6000] as const;
const GOLD = '#F6E29C';
const GREEN = '#4ADE80';

const SCREW_STYLE: CSSProperties = {
  width: 6,
  height: 6,
  borderRadius: '50%',
  background: 'radial-gradient(circle at 35% 30%, #E2E8F0 0%, #8A97A8 45%, #3A4452 100%)',
  boxShadow: '0 0 0 0.5px rgba(0,0,0,0.8), 0 1px 1px rgba(0,0,0,0.6)',
  pointerEvents: 'none',
};

interface Geom {
  width: number;
  height: number;
  fs: number;
  padL: number;
  padR: number;
  padT: number;
  padB: number;
  plotW: number;
  plotH: number;
}

function computeGeom(width: number, height: number): Geom {
  const fs = clamp(Math.round(Math.min(width, height * 1.5) / 30), 10, 13);
  const padL = 6;
  const padR = 6;
  const padT = 8;
  const padB = fs + 10;
  return { width, height, fs, padL, padR, padT, padB, plotW: width - padL - padR, plotH: height - padT - padB };
}

function dbToY(g: Geom, db: number): number {
  const norm = (clamp(db, DB_MIN, DB_MAX) - DB_MIN) / (DB_MAX - DB_MIN);
  return g.padT + g.plotH * (1 - norm);
}

function peakCenterAt(peak: DynamicPeak, elapsedSec: number): number {
  if (peak.sweepSpanHz <= 0 || peak.sweepRateRad <= 0) return peak.baseFreqHz;
  return clamp(
    peak.baseFreqHz + peak.sweepSpanHz * Math.sin(elapsedSec * peak.sweepRateRad + peak.phaseOffset),
    F_MIN_HZ + 45,
    F_MAX_HZ - 320,
  );
}

function createRandomPeak(
  id: number,
  lvl: LevelDef,
  existing: readonly DynamicPeak[],
  forcedFreqHz?: number,
  isHarmonicChild = false,
): DynamicPeak {
  let baseFreqHz = forcedFreqHz ?? 1000;
  if (forcedFreqHz === undefined) {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const u = 0.1 + Math.random() * 0.8;
      baseFreqHz = Math.round(normToFreqHz(u));
      if (!existing.some((p) => Math.abs(freqHzToNorm(p.baseFreqHz) - u) < 0.13)) break;
    }
  }
  const canSweep = lvl.sweepMode && !isHarmonicChild;
  return {
    id,
    baseFreqHz,
    currentDb: isHarmonicChild ? -14 : -25 - Math.random() * 6,
    targetDb: 2.2 + lvl.level * 0.35,
    growthRateDbPerSec: (lvl.roomStorm ? 2.5 : 1.5 + lvl.level * 0.22) * (isHarmonicChild ? 1.15 : 1),
    resonanceQ: 10 + (id % 3) * 2.5,
    sweepSpanHz: canSweep ? Math.round(baseFreqHz * (lvl.roomStorm ? 0.22 : 0.17)) : 0,
    sweepRateRad: canSweep ? (lvl.roomStorm ? 0.72 : 0.54) + Math.random() * 0.25 : 0,
    phaseOffset: Math.random() * Math.PI * 2,
    isHarmonicChild,
    cascadeTimerSec: lvl.harmonicCascade && !isHarmonicChild ? (lvl.roomStorm ? 4.4 : 5.2) : 0,
    cascadeSpawned: !lvl.harmonicCascade || isHarmonicChild,
  };
}

function evalSpectrumPower(freqHz: number, peaks: readonly DynamicPeak[], elapsedSec: number): number {
  let total = Math.pow(10, (-36 - 3.0 * Math.log2(freqHz / F_MIN_HZ)) / 10);
  for (const peak of peaks) {
    const center = peakCenterAt(peak, elapsedSec);
    const halfBw = center / (2 * peak.resonanceQ);
    const detune = (freqHz - center) / Math.max(14, halfBw);
    total += Math.pow(10, peak.currentDb / 10) / (1 + detune * detune);
  }
  return total;
}

interface AudioBits {
  ctx: AudioContext;
  master: GainNode;
  voices: Map<number, { osc: OscillatorNode; gain: GainNode }>;
}

export function NotchHunterGame() {
  const [score, setScore] = useState<number>(0);
  const [levelNum, setLevelNum] = useState<number>(1);
  const [cleared, setCleared] = useState<number>(0);
  const [lives, setLives] = useState<number>(MAX_LIVES);
  const [headroomPct, setHeadroomPct] = useState<number>(100);
  const [pips, setPips] = useState<number>(0);
  const [bombReady, setBombReady] = useState<boolean>(false);
  const [timeSec, setTimeSec] = useState<number>(0);
  const [hintVisible, setHintVisible] = useState<boolean>(true);
  const [paused, setPaused] = useState<boolean>(true); // held until the intro START
  const [localAudioOn, setLocalAudioOn] = useState<boolean>(true);
  const [globalMuted, setGlobalMuted] = useState<boolean>(() => isGlobalAudioMuted());
  const [endCard, setEndCard] = useState<EndCardData | null>(null);

  const levelDef = LEVELS[levelNum - 1];
  const audioActive = localAudioOn && !globalMuted;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticRef = useRef<HTMLCanvasElement | null>(null);
  const staticDirtyRef = useRef<boolean>(true);
  const sizeRef = useRef<{ width: number; height: number; dpr: number }>({ width: 360, height: 300, dpr: 1 });
  const synthRef = useRef<ChiptuneSynth | null>(null);
  const audioRef = useRef<AudioBits | null>(null);
  const audioOnRef = useRef<boolean>(true);
  const keyRef = useRef({ left: false, right: false, up: false, down: false });
  const prevPadRef = useRef({ a: false, b: false, pause: false });

  const nextPeakIdRef = useRef<number>(2);
  const peaksRef = useRef<DynamicPeak[]>([createRandomPeak(1, LEVELS[0], [])]);
  const particlesRef = useRef<Particle[]>([]);
  const ringsRef = useRef<Ring[]>([]);
  const floatersRef = useRef<Floater[]>([]);
  const collapsesRef = useRef<Collapse[]>([]);
  const dragIdRef = useRef<number | null>(null);
  const [dragging, setDragging] = useState<boolean>(false);

  const simRef = useRef({
    score: 0,
    levelNum: 1,
    cleared: 0,
    spawnCooldown: 0.4,
    notchNorm: 0.44,
    qNorm: qToNorm(6.5),
    fingerX: -1,
    fingerY: -1,
    elapsed: 0,
    levelTime: 0,
    headroom: 100,
    lives: MAX_LIVES,
    combo: { combo: 0, bombReady: false } as ComboState,
    zap: { progress: 0, done: false } as HoldTimerState,
    zapTargetId: -1,
    armed: false,
    clipping: false,
    ended: false,
    endDelay: 0,
    pendingCard: null as EndCardData | null,
    flashRed: 0,
    flashBomb: 0,
    paused: false,
  });
  simRef.current.paused = paused;
  audioOnRef.current = audioActive && !paused && !endCard;

  // ---- audio -------------------------------------------------------------------------------
  const ensureAudio = useCallback((): AudioBits | null => {
    if (audioRef.current) {
      if (audioRef.current.ctx.state === 'suspended') void audioRef.current.ctx.resume().catch(() => {});
      return audioRef.current;
    }
    try {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      const ctx = new Ctor();
      const master = ctx.createGain();
      master.gain.value = 0;
      master.connect(ctx.destination);
      audioRef.current = { ctx, master, voices: new Map() };
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
      return audioRef.current;
    } catch {
      return null;
    }
  }, []);

  const playZapSound = useCallback((hz: number) => {
    const a = audioRef.current;
    if (!a || !audioOnRef.current || a.ctx.state !== 'running') return;
    const now = a.ctx.currentTime;
    const osc = a.ctx.createOscillator();
    const g = a.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(clamp(hz, 200, 4000), now);
    osc.frequency.exponentialRampToValueAtTime(70, now + 0.28);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.16, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
    osc.connect(g);
    g.connect(a.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.33);
  }, []);

  const updateWhistles = useCallback((peaks: readonly DynamicPeak[], elapsed: number, notchHz: number, q: number) => {
    const a = audioRef.current;
    if (!a) return;
    const now = a.ctx.currentTime;
    const live = audioOnRef.current && a.ctx.state === 'running';
    a.master.gain.setTargetAtTime(live ? 1 : 0, now, 0.04);
    const alive = new Set<number>();
    if (live) {
      for (const p of peaks) {
        alive.add(p.id);
        const hz = peakCenterAt(p, elapsed);
        const amp = whistleAmp(p.currentDb, attenuationDb(hz, notchHz, q));
        let v = a.voices.get(p.id);
        if (!v) {
          const osc = a.ctx.createOscillator();
          const gain = a.ctx.createGain();
          osc.type = 'sine';
          osc.frequency.value = hz;
          gain.gain.value = 0;
          osc.connect(gain);
          gain.connect(a.master);
          osc.start();
          v = { osc, gain };
          a.voices.set(p.id, v);
        }
        v.osc.frequency.setTargetAtTime(hz, now, 0.03);
        v.gain.gain.setTargetAtTime(amp, now, 0.06);
      }
    }
    for (const [id, v] of a.voices) {
      if (alive.has(id)) continue;
      v.gain.gain.setTargetAtTime(0, now, 0.03);
      v.osc.stop(now + 0.2);
      a.voices.delete(id);
    }
  }, []);

  useEffect(() => {
    const synth = new ChiptuneSynth();
    synthRef.current = synth;
    synth.startMusic('dsp-chill');
    const unsub = subscribeGlobalAudioMuted((muted) => setGlobalMuted(muted));
    return () => {
      unsub();
      synth.dispose();
      synthRef.current = null;
      const a = audioRef.current;
      if (a) {
        for (const v of a.voices.values()) v.osc.stop();
        a.voices.clear();
        void a.ctx.close().catch(() => {});
        audioRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    synthRef.current?.setLocalMuted(!localAudioOn || paused);
  }, [localAudioOn, paused]);

  // ---- size: only the canvas backing store is written ---------------------------------------
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const width = Math.max(100, Math.floor(el.clientWidth));
      const height = Math.max(100, Math.floor(el.clientHeight));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      sizeRef.current = { width, height, dpr };
      const canvas = canvasRef.current;
      if (canvas) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      staticDirtyRef.current = true;
    };
    updateSize();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateSize);
      return () => window.removeEventListener('resize', updateSize);
    }
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // ---- game actions -------------------------------------------------------------------------
  const spawnBurst = useCallback((x: number, y: number, color: string, count: number) => {
    for (let i = 0; i < count; i += 1) {
      const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const spd = 50 + Math.random() * 150;
      particlesRef.current.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 30,
        life: 0,
        maxLife: 0.45 + Math.random() * 0.3,
        color,
        size: 1.8 + Math.random() * 2.2,
      });
    }
  }, []);

  const initLevelState = useCallback((lvlNum: number, resetScore: boolean) => {
    const sim = simRef.current;
    const lvl = LEVELS[lvlNum - 1];
    if (resetScore) {
      sim.score = 0;
      setScore(0);
    }
    sim.levelNum = lvlNum;
    sim.cleared = 0;
    sim.headroom = 100;
    sim.lives = MAX_LIVES;
    sim.combo = { combo: 0, bombReady: false };
    sim.zap = { progress: 0, done: false };
    sim.zapTargetId = -1;
    sim.levelTime = 0;
    sim.ended = false;
    sim.endDelay = 0;
    sim.pendingCard = null;
    sim.spawnCooldown = 0.25;
    const fresh: DynamicPeak[] = [];
    const initialCount = Math.min(lvl.maxSimultaneous, lvl.totalToClear);
    for (let i = 0; i < initialCount; i += 1) {
      fresh.push(createRandomPeak(nextPeakIdRef.current, lvl, fresh));
      nextPeakIdRef.current += 1;
    }
    peaksRef.current = fresh;
    particlesRef.current = [];
    ringsRef.current = [];
    floatersRef.current = [];
    collapsesRef.current = [];
    setLevelNum(lvlNum);
    setCleared(0);
    setLives(MAX_LIVES);
    setHeadroomPct(100);
    setPips(0);
    setBombReady(false);
    setTimeSec(0);
    setHintVisible(true);
    setEndCard(null);
  }, []);

  const finishLevel = useCallback(() => {
    const sim = simRef.current;
    sim.ended = true;
    sim.endDelay = 0.9;
    peaksRef.current = [];
    const t = sim.levelTime;
    const stars = starsFromTable(STAR_TIMES_SEC, sim.levelNum, t);
    const bestMap = safeGetJson<Record<string, BestRecord>>(BEST_KEY, {});
    const { record, newBest } = mergeBest(bestMap[String(sim.levelNum)], t, stars);
    safeSetJson(BEST_KEY, { ...bestMap, [String(sim.levelNum)]: record });
    sim.score += 150 + sim.levelNum * 80 + stars * 40;
    setScore(sim.score);
    synthRef.current?.playLevelUp();
    sim.pendingCard = {
      failed: false,
      level: sim.levelNum,
      stars,
      timeSec: t,
      score: sim.score,
      best: record,
      newBest,
      victory: sim.levelNum >= LEVELS.length,
    };
  }, []);

  const addKillFx = useCallback(
    (peak: DynamicPeak, color: string, big: boolean) => {
      const sim = simRef.current;
      const g = computeGeom(sizeRef.current.width, sizeRef.current.height);
      const hz = peakCenterAt(peak, sim.elapsed);
      const px = g.padL + freqHzToNorm(hz) * g.plotW;
      const py = dbToY(g, peak.currentDb);
      collapsesRef.current.push({ x: px, y: py, life: 0, maxLife: 0.38 });
      ringsRef.current.push({ x: px, y: py, life: 0, maxLife: big ? 0.7 : 0.55, color, maxRadius: big ? 70 : 52 });
      spawnBurst(px, py, color, big ? 26 : 22);
      spawnBurst(px, py, '#FFFFFF', 8);
      floatersRef.current.push({
        x: px,
        y: py,
        text: `−${Math.round(peak.currentDb + 50)} dB`,
        color: '#6EE7B7',
        life: 0,
        maxLife: 1.0,
      });
      playZapSound(hz);
    },
    [playZapSound, spawnBurst],
  );

  const killPeaks = useCallback(
    (victims: DynamicPeak[], bomb: boolean) => {
      const sim = simRef.current;
      if (victims.length === 0) return;
      const ids = new Set(victims.map((v) => v.id));
      for (const v of victims) addKillFx(v, bomb ? '#C084FC' : '#4ADE80', bomb);
      peaksRef.current = peaksRef.current.filter((p) => !ids.has(p.id));
      const wasReady = sim.combo.bombReady;
      if (bomb) {
        sim.combo = consumeBomb(sim.combo);
        sim.flashBomb = 1;
        sim.score += Math.max(150, victims.length * 160);
        synthRef.current?.playPowerup();
      } else {
        sim.combo = registerKills(sim.combo, victims.length);
        sim.score += (100 + sim.levelNum * 25 + 15 * Math.min(8, sim.combo.combo)) * victims.length;
        synthRef.current?.playPoint();
        if (sim.combo.bombReady && !wasReady) {
          const g = computeGeom(sizeRef.current.width, sizeRef.current.height);
          floatersRef.current.push({
            x: g.width / 2,
            y: g.padT + g.plotH * 0.35,
            text: 'Q-BOMB PRONTA!',
            color: '#E9D5FF',
            life: 0,
            maxLife: 1.3,
          });
          synthRef.current?.playPowerup();
        }
      }
      sim.cleared += victims.length;
      sim.headroom = Math.min(100, sim.headroom + 8 * victims.length);
      setScore(sim.score);
      if (sim.cleared >= LEVELS[sim.levelNum - 1].totalToClear) finishLevel();
    },
    [addKillFx, finishLevel],
  );

  const handleZap = useCallback(() => {
    const sim = simRef.current;
    if (sim.ended || sim.paused) return;
    ensureAudio();
    const notchHz = normToFreqHz(sim.notchNorm);
    const q = qFromNorm(sim.qNorm);
    const list = peaksRef.current;
    const idx = pickArmedPeak(
      list.map((p) => ({ hz: peakCenterAt(p, sim.elapsed), q: p.resonanceQ })),
      notchHz,
      q,
    );
    if (idx >= 0) {
      killPeaks([list[idx]], false);
      sim.zap = { progress: 0, done: false };
    } else {
      sim.combo = registerMiss(sim.combo);
      const g = computeGeom(sizeRef.current.width, sizeRef.current.height);
      floatersRef.current.push({
        x: g.padL + sim.notchNorm * g.plotW,
        y: g.padT + g.plotH * (1 - sim.qNorm) - 22,
        text: 'MISS',
        color: '#FCA5A5',
        life: 0,
        maxLife: 0.8,
      });
      synthRef.current?.playBlip(false);
    }
  }, [ensureAudio, killPeaks]);

  const handleBomb = useCallback(() => {
    const sim = simRef.current;
    if (sim.ended || sim.paused || !sim.combo.bombReady) return;
    ensureAudio();
    killPeaks([...peaksRef.current], true);
  }, [ensureAudio, killPeaks]);

  const handleNext = useCallback(() => {
    if (!endCard) return;
    if (endCard.victory) initLevelState(1, true);
    else initLevelState(endCard.level + 1, false);
    synthRef.current?.playBlip(true);
  }, [endCard, initLevelState]);

  const handleRetry = useCallback(() => {
    initLevelState(endCard ? endCard.level : simRef.current.levelNum, false);
    synthRef.current?.playBlip(false);
  }, [endCard, initLevelState]);

  const handleReset = useCallback(() => {
    setPaused(false);
    initLevelState(1, true);
    synthRef.current?.playBlip(false);
  }, [initLevelState]);

  // ---- keyboard -----------------------------------------------------------------------------
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const k = e.key;
      if (k === 'ArrowLeft' || k === 'a' || k === 'A') {
        e.preventDefault();
        keyRef.current.left = true;
      } else if (k === 'ArrowRight' || k === 'd' || k === 'D') {
        e.preventDefault();
        keyRef.current.right = true;
      } else if (k === 'ArrowUp' || k === 'w' || k === 'W') {
        e.preventDefault();
        keyRef.current.up = true;
      } else if (k === 'ArrowDown' || k === 's' || k === 'S') {
        e.preventDefault();
        keyRef.current.down = true;
      } else if (k === ' ' || k === 'z' || k === 'Z') {
        e.preventDefault();
        handleZap();
      } else if (k === 'x' || k === 'X' || k === 'b' || k === 'B') {
        e.preventDefault();
        handleBomb();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const k = e.key;
      if (k === 'ArrowLeft' || k === 'a' || k === 'A') keyRef.current.left = false;
      else if (k === 'ArrowRight' || k === 'd' || k === 'D') keyRef.current.right = false;
      else if (k === 'ArrowUp' || k === 'w' || k === 'W') keyRef.current.up = false;
      else if (k === 'ArrowDown' || k === 's' || k === 'S') keyRef.current.down = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [handleBomb, handleZap]);

  // ---- pointer: x = frequency, y = Q, cursor above the finger -------------------------------
  const applyPointer = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const g = computeGeom(sizeRef.current.width, sizeRef.current.height);
    const fx = e.clientX - rect.left;
    const fy = e.clientY - rect.top;
    const off = e.pointerType === 'mouse' ? 0 : TOUCH_CURSOR_OFFSET;
    const sim = simRef.current;
    sim.notchNorm = clamp((fx - g.padL) / g.plotW, 0, 1);
    sim.qNorm = clamp(1 - (fy - off - g.padT) / g.plotH, 0, 1);
    sim.fingerX = fx;
    sim.fingerY = fy;
  }, []);

  // ---- main loop ----------------------------------------------------------------------------
  useEffect(() => {
    let rafId = 0;
    let prevMs = performance.now();
    let lastHudMs = 0;
    const binDb = new Float32Array(BIN_COUNT);
    const hold = new Float32Array(BIN_COUNT).fill(DB_MIN);
    const holdAge = new Float32Array(BIN_COUNT);
    const smooth = new Float32Array(BIN_COUNT).fill(DB_MIN);
    const binF = new Float32Array(BIN_COUNT);
    for (let i = 0; i < BIN_COUNT; i += 1) binF[i] = normToFreqHz(i / (BIN_COUNT - 1));

    const buildStatic = (g: Geom, dpr: number) => {
      let c = staticRef.current;
      if (!c) {
        c = document.createElement('canvas');
        staticRef.current = c;
      }
      c.width = Math.round(g.width * dpr);
      c.height = Math.round(g.height * dpr);
      const x = c.getContext('2d');
      if (!x) return;
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      const bg = x.createRadialGradient(g.width / 2, g.height * 0.3, 8, g.width / 2, g.height * 0.55, Math.max(g.width, g.height) * 0.85);
      bg.addColorStop(0, '#16405C');
      bg.addColorStop(0.5, '#0A1F36');
      bg.addColorStop(1, '#030710');
      x.fillStyle = bg;
      x.fillRect(0, 0, g.width, g.height);
      // soft horizontal scan-line texture
      x.fillStyle = 'rgba(0, 0, 0, 0.1)';
      for (let yy = 1; yy < g.height; yy += 3) x.fillRect(0, yy, g.width, 1);
      // clip zone above 0 dB
      const zeroY = dbToY(g, 0);
      const zone = x.createLinearGradient(0, g.padT, 0, zeroY);
      zone.addColorStop(0, 'rgba(239, 68, 68, 0.2)');
      zone.addColorStop(1, 'rgba(239, 68, 68, 0.03)');
      x.fillStyle = zone;
      x.fillRect(g.padL, g.padT, g.plotW, zeroY - g.padT);
      x.font = `600 ${g.fs}px JetBrains Mono, monospace`;
      x.lineWidth = 1;
      x.textBaseline = 'alphabetic';
      for (const hz of FREQ_MINOR) {
        const xx = Math.round(g.padL + freqHzToNorm(hz) * g.plotW) + 0.5;
        x.strokeStyle = 'rgba(148, 163, 184, 0.07)';
        x.beginPath();
        x.moveTo(xx, g.padT);
        x.lineTo(xx, g.padT + g.plotH);
        x.stroke();
      }
      for (const hz of FREQ_LABELS) {
        const xx = Math.round(g.padL + freqHzToNorm(hz) * g.plotW) + 0.5;
        x.strokeStyle = 'rgba(148, 163, 184, 0.18)';
        x.beginPath();
        x.moveTo(xx, g.padT);
        x.lineTo(xx, g.padT + g.plotH);
        x.stroke();
        x.fillStyle = '#94A3B8';
        const label = hz >= 1000 ? `${hz / 1000}k` : `${hz}`;
        x.textAlign = hz === F_MIN_HZ ? 'left' : hz === F_MAX_HZ ? 'right' : 'center';
        x.fillText(label, hz === F_MIN_HZ ? xx + 1 : hz === F_MAX_HZ ? xx - 1 : xx, g.height - 5);
      }
      x.textAlign = 'left';
      for (const db of DB_TICKS) {
        const y = Math.round(dbToY(g, db)) + 0.5;
        x.strokeStyle = db === 0 ? 'rgba(248, 113, 113, 0.55)' : 'rgba(148, 163, 184, 0.13)';
        if (db === 0) x.setLineDash([5, 4]);
        x.beginPath();
        x.moveTo(g.padL, y);
        x.lineTo(g.padL + g.plotW, y);
        x.stroke();
        x.setLineDash([]);
        x.fillStyle = db === 0 ? 'rgba(252, 165, 165, 0.95)' : 'rgba(148, 163, 184, 0.7)';
        x.fillText(`${db}`, g.padL + 3, y - 3);
      }
      // glass depth: dark vignette in the corners + inner edge
      const vg = x.createRadialGradient(g.width / 2, g.height / 2, Math.min(g.width, g.height) * 0.35, g.width / 2, g.height / 2, Math.max(g.width, g.height) * 0.78);
      vg.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vg.addColorStop(1, 'rgba(0, 0, 0, 0.55)');
      x.fillStyle = vg;
      x.fillRect(0, 0, g.width, g.height);
      x.strokeStyle = 'rgba(0, 0, 0, 0.7)';
      x.lineWidth = 3;
      x.strokeRect(1.5, 1.5, g.width - 3, g.height - 3);
      x.strokeStyle = 'rgba(125, 211, 252, 0.22)';
      x.lineWidth = 1;
      x.strokeRect(0.5, 0.5, g.width - 1, g.height - 1);
      staticDirtyRef.current = false;
    };

    const frame = (nowMs: number) => {
      const dt = Math.min(0.035, Math.max(0.001, (nowMs - prevMs) / 1000));
      prevMs = nowMs;
      const sim = simRef.current;
      const gp = pollPrimaryGamepad();

      if (gp.pausePressed && !prevPadRef.current.pause) setPaused((p) => !p);
      prevPadRef.current.pause = gp.pausePressed;
      if (!sim.paused) {
        if (gp.actionA && !prevPadRef.current.a) handleZap();
        if (gp.actionB && !prevPadRef.current.b) handleBomb();
      }
      prevPadRef.current.a = gp.actionA;
      prevPadRef.current.b = gp.actionB;

      const lvl = LEVELS[sim.levelNum - 1];

      if (!sim.paused) {
        sim.elapsed += dt;
        sim.flashRed = Math.max(0, sim.flashRed - dt * 2);
        sim.flashBomb = Math.max(0, sim.flashBomb - dt * 1.9);

        if (!sim.ended) {
          sim.levelTime += dt;
          const kx = (keyRef.current.right ? 1 : 0) - (keyRef.current.left ? 1 : 0);
          const ky = (keyRef.current.up ? 1 : 0) - (keyRef.current.down ? 1 : 0);
          const mx = kx !== 0 ? kx : gp.x;
          const my = ky !== 0 ? ky : -gp.y;
          if (Math.abs(mx) > 0.05) sim.notchNorm = clamp(sim.notchNorm + mx * 0.5 * dt, 0, 1);
          if (Math.abs(my) > 0.05) sim.qNorm = clamp(sim.qNorm + my * 0.6 * dt, 0, 1);

          const notchHz = normToFreqHz(sim.notchNorm);
          const q = qFromNorm(sim.qNorm);

          const remaining = lvl.totalToClear - sim.cleared;
          if (peaksRef.current.length < Math.min(lvl.maxSimultaneous, remaining)) {
            sim.spawnCooldown -= dt;
            if (sim.spawnCooldown <= 0) {
              peaksRef.current = [...peaksRef.current, createRandomPeak(nextPeakIdRef.current, lvl, peaksRef.current)];
              nextPeakIdRef.current += 1;
              sim.spawnCooldown = lvl.spawnGapSec;
            }
          }

          let overflow = 0;
          const children: DynamicPeak[] = [];
          for (const peak of peaksRef.current) {
            const hz = peakCenterAt(peak, sim.elapsed);
            const att = attenuationDb(hz, notchHz, q);
            if (att > 10) peak.currentDb = Math.max(-34, peak.currentDb - (3.2 + att * 0.22) * dt);
            else peak.currentDb = Math.min(peak.targetDb, peak.currentDb + peak.growthRateDbPerSec * dt);
            if (!peak.cascadeSpawned && peak.cascadeTimerSec > 0) {
              peak.cascadeTimerSec -= dt;
              if (peak.cascadeTimerSec <= 0) {
                peak.cascadeSpawned = true;
                const harmHz = clamp(hz * 2, F_MIN_HZ + 120, F_MAX_HZ - 240);
                children.push(createRandomPeak(nextPeakIdRef.current, lvl, peaksRef.current, harmHz, true));
                nextPeakIdRef.current += 1;
                synthRef.current?.playHit();
              }
            }
            const eff = peak.currentDb - att * 0.85;
            if (eff > 0) overflow += eff + 0.8;
          }
          if (children.length > 0) peaksRef.current = [...peaksRef.current, ...children];

          sim.clipping = overflow > 0;
          if (overflow > 0) sim.headroom = Math.max(0, sim.headroom - (5.4 + overflow * 2.2) * dt);
          else sim.headroom = Math.min(100, sim.headroom + 3.4 * dt);

          if (sim.headroom <= 0) {
            sim.lives -= 1;
            sim.combo = registerMiss(sim.combo);
            sim.flashRed = 1;
            synthRef.current?.playFail();
            setLives(sim.lives);
            if (sim.lives <= 0) {
              sim.ended = true;
              sim.endDelay = 0.7;
              sim.pendingCard = {
                failed: true,
                level: sim.levelNum,
                stars: 0,
                timeSec: sim.levelTime,
                score: sim.score,
                victory: false,
              };
            } else {
              sim.headroom = 70;
              for (const p of peaksRef.current) p.currentDb = Math.min(p.currentDb, -12);
              floatersRef.current.push({ x: 60, y: 60, text: 'CLIP! −1 vita', color: '#FCA5A5', life: 0, maxLife: 1.2 });
            }
          }

          // auto-zap: notch centred on a peak with an adequate Q
          const list = peaksRef.current;
          const idx = pickArmedPeak(
            list.map((p) => ({ hz: peakCenterAt(p, sim.elapsed), q: p.resonanceQ })),
            notchHz,
            q,
          );
          if (idx >= 0) {
            const target = list[idx];
            if (sim.zapTargetId !== target.id) sim.zap = { progress: 0, done: false };
            sim.zapTargetId = target.id;
            sim.armed = true;
            sim.zap = stepHoldTimer(sim.zap, true, dt, ZAP_HOLD_SEC);
            if (sim.zap.done) {
              sim.zap = { progress: 0, done: false };
              sim.zapTargetId = -1;
              killPeaks([target], false);
            }
          } else {
            sim.armed = false;
            sim.zapTargetId = -1;
            sim.zap = stepHoldTimer(sim.zap, false, dt, ZAP_HOLD_SEC);
          }
        } else if (sim.endDelay > 0) {
          sim.endDelay -= dt;
          if (sim.endDelay <= 0 && sim.pendingCard) {
            setEndCard(sim.pendingCard);
            sim.pendingCard = null;
          }
        }

        const ps: Particle[] = [];
        for (const p of particlesRef.current) {
          p.life += dt;
          if (p.life < p.maxLife) {
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.vx *= 0.93;
            p.vy = p.vy * 0.93 + 90 * dt;
            ps.push(p);
          }
        }
        particlesRef.current = ps;
        ringsRef.current = ringsRef.current.filter((r) => (r.life += dt) < r.maxLife);
        floatersRef.current = floatersRef.current.filter((f) => (f.life += dt) < f.maxLife);
        collapsesRef.current = collapsesRef.current.filter((c) => (c.life += dt) < c.maxLife);
      }

      const notchHz = normToFreqHz(sim.notchNorm);
      const q = qFromNorm(sim.qNorm);
      updateWhistles(peaksRef.current, sim.elapsed, notchHz, q);

      if (nowMs - lastHudMs >= 80) {
        lastHudMs = nowMs;
        setCleared(sim.cleared);
        setHeadroomPct(Math.round(sim.headroom));
        setPips(comboPips(sim.combo));
        setBombReady(sim.combo.bombReady);
        setTimeSec(Math.floor(sim.levelTime));
        setHintVisible(sim.levelTime < 6);
      }

      // ---- draw ----
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        const { width, height, dpr } = sizeRef.current;
        const g = computeGeom(width, height);
        if (staticDirtyRef.current || !staticRef.current) buildStatic(g, dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (staticRef.current) ctx.drawImage(staticRef.current, 0, 0, width, height);
        const bottomY = g.padT + g.plotH;
        const zeroY = dbToY(g, 0);

        // spectrum bins (post-notch), smoothed + peak hold
        for (let i = 0; i < BIN_COUNT; i += 1) {
          const f = binF[i];
          const shimmer = 0.5 * Math.sin(sim.elapsed * 7.8 + i * 0.45) + 0.3 * Math.cos(sim.elapsed * 11.4 + i * 0.85);
          const base = evalSpectrumPower(f, peaksRef.current, sim.elapsed);
          const out = 10 * Math.log10(Math.max(1e-9, base * notchMagSq(f, notchHz, q))) + shimmer;
          binDb[i] = out;
          if (!sim.paused) {
            const rate = out > smooth[i] ? 24 : 7;
            smooth[i] += (out - smooth[i]) * Math.min(1, dt * rate);
            if (smooth[i] >= hold[i]) {
              hold[i] = smooth[i];
              holdAge[i] = 0;
            } else {
              holdAge[i] += dt;
              if (holdAge[i] > 0.6) hold[i] = Math.max(smooth[i], hold[i] - 16 * dt);
            }
          }
        }
        const xs = (i: number) => g.padL + (i / (BIN_COUNT - 1)) * g.plotW;
        const line = new Path2D();
        line.moveTo(xs(0), dbToY(g, smooth[0]));
        for (let i = 1; i < BIN_COUNT - 1; i += 1) {
          const mx = (xs(i) + xs(i + 1)) / 2;
          const my = (dbToY(g, smooth[i]) + dbToY(g, smooth[i + 1])) / 2;
          line.quadraticCurveTo(xs(i), dbToY(g, smooth[i]), mx, my);
        }
        line.lineTo(xs(BIN_COUNT - 1), dbToY(g, smooth[BIN_COUNT - 1]));
        const area = new Path2D(line);
        area.lineTo(xs(BIN_COUNT - 1), bottomY);
        area.lineTo(xs(0), bottomY);
        area.closePath();
        const fillG = ctx.createLinearGradient(0, g.padT, 0, bottomY);
        fillG.addColorStop(0, 'rgba(255, 90, 110, 0.72)');
        fillG.addColorStop(0.3, 'rgba(255, 176, 52, 0.5)');
        fillG.addColorStop(0.65, 'rgba(45, 212, 191, 0.3)');
        fillG.addColorStop(1, 'rgba(14, 116, 144, 0.08)');
        ctx.fillStyle = fillG;
        ctx.fill(area);
        // reflection of the spectrum on the glass floor (flipped, faded)
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, bottomY, width, height - bottomY);
        ctx.clip();
        ctx.translate(0, bottomY * 2);
        ctx.scale(1, -1);
        ctx.globalAlpha = 0.16;
        ctx.fill(area);
        ctx.restore();
        ctx.globalAlpha = 1;

        // peak hold
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.32)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = 0; i < BIN_COUNT; i += 1) {
          const y = dbToY(g, hold[i]);
          if (i === 0) ctx.moveTo(xs(i), y);
          else ctx.lineTo(xs(i), y);
        }
        ctx.stroke();

        // howling peaks: hot glowing columns, heat orb, sound-wave rings
        ctx.font = `700 ${g.fs}px JetBrains Mono, monospace`;
        ctx.textAlign = 'center';
        const labelRects: { x0: number; x1: number; y0: number; y1: number }[] = [];
        const peakLabels: { text: string; lx: number; ly: number }[] = [];
        for (const peak of peaksRef.current) {
          const hz = peakCenterAt(peak, sim.elapsed);
          const px = g.padL + freqHzToNorm(hz) * g.plotW;
          const py = dbToY(g, peak.currentDb);
          const col = peak.isHarmonicChild ? '232, 121, 249' : '255, 70, 60';
          const heat = clamp((peak.currentDb + 30) / 34, 0, 1);
          const ph = 0.5 + 0.5 * Math.sin(sim.elapsed * (peak.currentDb > -6 ? 14 : 9) + peak.id);
          ctx.globalCompositeOperation = 'lighter';
          const col2 = ctx.createLinearGradient(0, py, 0, bottomY);
          col2.addColorStop(0, `rgba(${col}, ${0.3 + 0.35 * ph})`);
          col2.addColorStop(1, `rgba(${col}, 0)`);
          ctx.fillStyle = col2;
          const colW = 9 + heat * 6;
          ctx.fillRect(px - colW / 2, py, colW, bottomY - py);
          const glowR = 20 + heat * 14 + ph * 5;
          const orb = ctx.createRadialGradient(px, py, 1, px, py, glowR);
          orb.addColorStop(0, `rgba(255, 235, 200, ${0.55 + 0.3 * heat})`);
          orb.addColorStop(0.3, `rgba(${col}, ${0.45 + 0.3 * heat})`);
          orb.addColorStop(1, `rgba(${col}, 0)`);
          ctx.fillStyle = orb;
          ctx.beginPath();
          ctx.arc(px, py, glowR, 0, Math.PI * 2);
          ctx.fill();
          // two expanding sound-wave rings
          for (let k = 0; k < 2; k += 1) {
            const wph = (sim.elapsed * (0.9 + heat * 1.1) + k * 0.5 + peak.id * 0.17) % 1;
            ctx.strokeStyle = `rgba(${col}, ${(1 - wph) * 0.55})`;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.arc(px, py, 7 + wph * (16 + heat * 10), 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.globalCompositeOperation = 'source-over';
          const ringR = 7 + ph * 3;
          ctx.strokeStyle = `rgba(255, 225, 215, ${0.7 + 0.3 * ph})`;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(px, py, ringR, 0, Math.PI * 2);
          ctx.stroke();
          const core = ctx.createRadialGradient(px - 1, py - 1.5, 0.5, px, py, 5);
          core.addColorStop(0, '#FFFFFF');
          core.addColorStop(0.5, `rgb(${col})`);
          core.addColorStop(1, `rgba(${col}, 0.7)`);
          ctx.fillStyle = core;
          ctx.beginPath();
          ctx.arc(px, py, 4.5, 0, Math.PI * 2);
          ctx.fill();
          if (!peak.cascadeSpawned && peak.cascadeTimerSec > 0) {
            const frac = clamp(peak.cascadeTimerSec / (lvl.roomStorm ? 4.4 : 5.2), 0, 1);
            ctx.strokeStyle = '#F472B6';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.arc(px, py, ringR + 4.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
            ctx.stroke();
          }
          if (sim.zapTargetId === peak.id) {
            ctx.strokeStyle = GREEN;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(px, py, ringR + 8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * sim.zap.progress);
            ctx.stroke();
          }
          const text = formatHz(hz);
          const tw = ctx.measureText(text).width;
          const lx = clamp(px, g.padL + tw / 2 + 2, g.padL + g.plotW - tw / 2 - 2);
          let ly = Math.max(g.padT + g.fs + 2, py - ringR - 8);
          // stack labels that would collide with an earlier peak label
          for (let tries = 0; tries < 3; tries += 1) {
            const hit = labelRects.some((r) => lx - tw / 2 < r.x1 + 2 && lx + tw / 2 > r.x0 - 2 && ly - g.fs < r.y1 && ly > r.y0);
            if (!hit) break;
            ly += py - ringR - 8 < g.padT + g.fs + 8 ? g.fs + 4 : -(g.fs + 4);
          }
          labelRects.push({ x0: lx - tw / 2, x1: lx + tw / 2, y0: ly - g.fs, y1: ly + 2 });
          peakLabels.push({ text, lx, ly });
        }

        // spectrum line on top of the peaks
        const hot = Math.max(...Array.from(smooth));
        const lineCol = hot > 0 ? '#FB7185' : hot > -18 ? GOLD : '#5EEAD4';
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = hot > 0 ? 'rgba(251, 113, 133, 0.22)' : 'rgba(94, 234, 212, 0.2)';
        ctx.lineWidth = 7;
        ctx.lineJoin = 'round';
        ctx.stroke(line);
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = lineCol;
        ctx.lineWidth = 2.2;
        ctx.stroke(line);
        ctx.save();
        ctx.translate(0, -1);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.lineWidth = 0.9;
        ctx.stroke(line);
        ctx.restore();

        // notch as an EQ curve with band + node
        const cx = g.padL + sim.notchNorm * g.plotW;
        const cy = g.padT + g.plotH * (1 - sim.qNorm);
        const bandCol = sim.armed ? GREEN : GOLD;
        const halfBw = notchHz / (2 * q);
        const bx0 = g.padL + freqHzToNorm(Math.max(F_MIN_HZ, notchHz - halfBw)) * g.plotW;
        const bx1 = g.padL + freqHzToNorm(Math.min(F_MAX_HZ, notchHz + halfBw)) * g.plotW;
        ctx.fillStyle = sim.armed ? 'rgba(74, 222, 128, 0.12)' : 'rgba(246, 226, 156, 0.08)';
        ctx.fillRect(bx0, g.padT, Math.max(2, bx1 - bx0), g.plotH);
        ctx.strokeStyle = sim.armed ? 'rgba(74, 222, 128, 0.55)' : 'rgba(246, 226, 156, 0.4)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(bx0, g.padT);
        ctx.lineTo(bx0, bottomY);
        ctx.moveTo(bx1, g.padT);
        ctx.lineTo(bx1, bottomY);
        ctx.stroke();
        ctx.setLineDash([]);

        const curve = new Path2D();
        for (let i = 0; i < BIN_COUNT; i += 1) {
          const fdb = 10 * Math.log10(Math.max(1e-5, notchMagSq(binF[i], notchHz, q)));
          const y = dbToY(g, fdb);
          if (i === 0) curve.moveTo(xs(i), y);
          else curve.lineTo(xs(i), y);
        }
        const curveFill = new Path2D(curve);
        curveFill.lineTo(xs(BIN_COUNT - 1), zeroY);
        curveFill.lineTo(xs(0), zeroY);
        curveFill.closePath();
        ctx.fillStyle = sim.armed ? 'rgba(74, 222, 128, 0.2)' : 'rgba(246, 226, 156, 0.16)';
        ctx.fill(curveFill);
        ctx.strokeStyle = bandCol;
        ctx.lineWidth = 2.4;
        ctx.stroke(curve);

        // guide rail (laser line) + finger + physical knob
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = sim.armed ? 'rgba(74, 222, 128, 0.18)' : 'rgba(165, 243, 252, 0.14)';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(cx, g.padT);
        ctx.lineTo(cx, bottomY);
        ctx.stroke();
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = 'rgba(200, 240, 255, 0.65)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(cx, g.padT);
        ctx.lineTo(cx, bottomY);
        ctx.stroke();
        ctx.setLineDash([]);
        if (dragIdRef.current !== null && sim.fingerY >= 0 && sim.fingerY - cy > 12) {
          ctx.strokeStyle = 'rgba(226, 232, 240, 0.4)';
          ctx.fillStyle = 'rgba(226, 232, 240, 0.12)';
          ctx.beginPath();
          ctx.arc(sim.fingerX, sim.fingerY, 18, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        const nr = dragIdRef.current !== null ? 13 : 11;
        // drop shadow on the glass
        ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
        ctx.beginPath();
        ctx.ellipse(cx + 2, cy + nr * 0.8, nr * 1.05, nr * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
        // coloured halo
        ctx.globalCompositeOperation = 'lighter';
        const halo = ctx.createRadialGradient(cx, cy, nr * 0.6, cx, cy, nr * 2.4);
        halo.addColorStop(0, sim.armed ? 'rgba(74, 222, 128, 0.5)' : 'rgba(246, 226, 156, 0.35)');
        halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(cx, cy, nr * 2.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        // brushed steel body
        const body = ctx.createLinearGradient(cx - nr, cy - nr, cx + nr, cy + nr);
        body.addColorStop(0, '#F1F5F9');
        body.addColorStop(0.35, '#94A3B8');
        body.addColorStop(0.7, '#475569');
        body.addColorStop(1, '#CBD5E1');
        ctx.fillStyle = body;
        ctx.beginPath();
        ctx.arc(cx, cy, nr, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.8)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        // knurled edge ticks
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let k = 0; k < 14; k += 1) {
          const a2 = (k / 14) * Math.PI * 2 + 0.2;
          ctx.moveTo(cx + Math.cos(a2) * (nr - 2.2), cy + Math.sin(a2) * (nr - 2.2));
          ctx.lineTo(cx + Math.cos(a2) * (nr - 0.4), cy + Math.sin(a2) * (nr - 0.4));
        }
        ctx.stroke();
        // LED lens
        const lens = ctx.createRadialGradient(cx - 1.5, cy - 2, 0.5, cx, cy, nr * 0.55);
        lens.addColorStop(0, '#FFFFFF');
        lens.addColorStop(0.35, bandCol);
        lens.addColorStop(1, sim.armed ? '#166534' : '#7C5E10');
        ctx.fillStyle = lens;
        ctx.beginPath();
        ctx.arc(cx, cy, nr * 0.55, 0, Math.PI * 2);
        ctx.fill();
        if (sim.armed || sim.zap.progress > 0) {
          ctx.strokeStyle = GREEN;
          ctx.lineWidth = 3.5;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(cx, cy, nr + 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * sim.zap.progress);
          ctx.stroke();
          ctx.lineCap = 'butt';
        }
        ctx.font = `800 ${g.fs}px JetBrains Mono, monospace`;
        ctx.textAlign = 'center';
        const tag = `${formatHz(notchHz)} · Q${q.toFixed(1)}`;
        const tagW = ctx.measureText(tag).width;
        const tagX = clamp(cx, g.padL + tagW / 2 + 2, g.padL + g.plotW - tagW / 2 - 2);
        // cursor label: try above, below, then beside the knob; take the first spot free of peak labels/markers
        const overlapsPeak = (ty: number, tx: number) => {
          const r = { x0: tx - tagW / 2, x1: tx + tagW / 2, y0: ty - g.fs, y1: ty + 3 };
          if (labelRects.some((l) => r.x0 < l.x1 + 3 && r.x1 > l.x0 - 3 && r.y0 < l.y1 + 2 && r.y1 > l.y0 - 2)) return true;
          return peaksRef.current.some((pk) => {
            const mx = g.padL + freqHzToNorm(peakCenterAt(pk, sim.elapsed)) * g.plotW;
            const my = dbToY(g, pk.currentDb);
            return mx > r.x0 - 16 && mx < r.x1 + 16 && my > r.y0 - 16 && my < r.y1 + 16;
          });
        };
        const lowY = cy + nr + g.fs + 8;
        const highY = cy - nr - 10;
        const cand: [number, number][] = [];
        if (highY > g.padT + g.fs + 2) cand.push([tagX, highY]);
        if (lowY < bottomY - 2) cand.push([tagX, lowY]);
        const sideY = clamp(cy + g.fs / 2 - 2, g.padT + g.fs + 2, bottomY - 3);
        cand.push([clamp(cx + nr + 8 + tagW / 2, g.padL + tagW / 2, g.padL + g.plotW - tagW / 2), sideY]);
        cand.push([clamp(cx - nr - 8 - tagW / 2, g.padL + tagW / 2, g.padL + g.plotW - tagW / 2), sideY]);
        cand.push([tagX, g.padT + g.fs + 2], [tagX, bottomY - 4]);
        let [tagPx, tagPy] = cand.find(([tx, ty]) => !overlapsPeak(ty, tx)) ?? cand[0];
        tagPx = clamp(tagPx, g.padL + tagW / 2, g.padL + g.plotW - tagW / 2);
        tagPy = Math.max(tagPy, g.padT + g.fs);
        ctx.strokeStyle = 'rgba(5, 8, 17, 0.9)';
        ctx.lineWidth = 3;
        ctx.strokeText(tag, tagPx, tagPy);
        ctx.fillStyle = bandCol;
        ctx.fillText(tag, tagPx, tagPy);
        // peak labels last, so they stay readable (and never sit under the cursor label)
        ctx.font = `700 ${g.fs}px JetBrains Mono, monospace`;
        ctx.fillStyle = '#FFE4E0';
        for (const pl of peakLabels) {
          ctx.strokeStyle = 'rgba(5, 8, 17, 0.9)';
          ctx.lineWidth = 3;
          ctx.strokeText(pl.text, pl.lx, pl.ly);
          ctx.fillText(pl.text, pl.lx, pl.ly);
        }

        // collapses, rings, particles, floaters
        ctx.globalCompositeOperation = 'lighter';
        for (const c of collapsesRef.current) {
          const p = c.life / c.maxLife;
          const top = c.y + (bottomY - c.y) * p * p;
          ctx.fillStyle = `rgba(210, 255, 230, ${0.75 * (1 - p)})`;
          const w = 10 * (1 - p) + 1;
          ctx.fillRect(c.x - w / 2, top, w, bottomY - top);
          // flash bloom at the kill point
          const fr = 14 + (1 - p) * 26;
          const fl = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, fr);
          fl.addColorStop(0, `rgba(255, 255, 255, ${0.9 * (1 - p)})`);
          fl.addColorStop(0.4, `rgba(110, 255, 180, ${0.5 * (1 - p)})`);
          fl.addColorStop(1, 'rgba(110, 255, 180, 0)');
          ctx.fillStyle = fl;
          ctx.beginPath();
          ctx.arc(c.x, c.y, fr, 0, Math.PI * 2);
          ctx.fill();
        }
        for (const r of ringsRef.current) {
          const p = clamp(r.life / r.maxLife, 0, 1);
          ctx.strokeStyle = r.color;
          ctx.globalAlpha = (1 - p) * 0.9;
          ctx.lineWidth = 3.5 * (1 - p) + 0.8;
          ctx.beginPath();
          ctx.arc(r.x, r.y, 6 + p * r.maxRadius, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
        for (const p of particlesRef.current) {
          const k = Math.max(0, 1 - p.life / p.maxLife);
          ctx.globalAlpha = k;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, (p.size / 2) * (0.5 + k), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        ctx.font = `800 ${g.fs + 3}px JetBrains Mono, monospace`;
        ctx.textAlign = 'center';
        for (const f of floatersRef.current) {
          const p = f.life / f.maxLife;
          ctx.globalAlpha = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3;
          const fy = f.y - 14 - p * 34;
          const fx = clamp(f.x, g.padL + 50, g.padL + g.plotW - 50);
          ctx.strokeStyle = 'rgba(5, 8, 17, 0.9)';
          ctx.lineWidth = 3.5;
          ctx.strokeText(f.text, fx, fy);
          ctx.fillStyle = f.color;
          ctx.fillText(f.text, fx, fy);
        }
        ctx.globalAlpha = 1;

        // glass glare
        const glare = ctx.createLinearGradient(0, 0, width * 0.7, height * 0.5);
        glare.addColorStop(0, 'rgba(255, 255, 255, 0.09)');
        glare.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = glare;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(width * 0.62, 0);
        ctx.lineTo(0, height * 0.4);
        ctx.closePath();
        ctx.fill();

        if (sim.flashRed > 0) {
          ctx.fillStyle = `rgba(239, 68, 68, ${sim.flashRed * 0.3})`;
          ctx.fillRect(0, 0, width, height);
        }
        if (sim.flashBomb > 0) {
          ctx.fillStyle = `rgba(168, 85, 247, ${sim.flashBomb * 0.35})`;
          ctx.fillRect(0, 0, width, height);
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [handleBomb, handleZap, killPeaks, updateWhistles]);

  // ---- UI -----------------------------------------------------------------------------------
  const tone = headroomPct > 55 ? '#4ADE80' : headroomPct > 25 ? '#FBBF24' : '#F87171';
  const hudTop = (
    <div
      className="mono"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        height: 40,
        padding: '0 8px',
        borderRadius: 12,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        fontSize: '0.72rem',
        fontWeight: 800,
        color: '#E2E8F0',
        background: 'linear-gradient(180deg, rgba(24, 38, 56, 0.9) 0%, rgba(10, 17, 30, 0.94) 100%)',
        border: '1px solid rgba(203, 213, 225, 0.34)',
      }}
      title={`LV ${levelNum}/${LEVELS.length} · ${cleared}/${levelDef.totalToClear} fischi · score ${score}`}
    >
      <span style={{ color: '#A5F3FC' }}>
        LV{levelNum} {cleared}/{levelDef.totalToClear}
      </span>
      <span style={{ color: '#FCA5A5' }}>♥{lives}</span>
      <span style={{ color: '#FCD34D' }}>{timeSec}s</span>
    </div>
  );

  const btnBase = {
    height: 44,
    borderRadius: 12,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    fontWeight: 900,
    letterSpacing: '0.06em',
    cursor: 'pointer',
    touchAction: 'manipulation',
  } as const;
  const locked = paused || Boolean(endCard);
  const controls = (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        padding: '6px 8px',
        borderRadius: 12,
        background: 'linear-gradient(180deg, rgba(30, 44, 62, 0.96) 0%, rgba(11, 18, 32, 0.98) 100%)',
        border: '1.5px solid rgba(203, 213, 225, 0.38)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div
          role="progressbar"
          aria-label="Headroom"
          aria-valuenow={headroomPct}
          aria-valuemin={0}
          aria-valuemax={100}
          style={{
            position: 'relative',
            flex: 1,
            minWidth: 0,
            height: 22,
            borderRadius: 8,
            background: 'rgba(2, 6, 14, 0.8)',
            border: '1px solid rgba(148, 163, 184, 0.4)',
            overflow: 'hidden',
          }}
        >
          <div style={{ width: `${headroomPct}%`, height: '100%', background: tone, opacity: 0.75, transition: 'width 80ms linear' }} />
          <span
            className="mono"
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '0.68rem',
              fontWeight: 800,
              color: '#F8FAFC',
              textShadow: '0 1px 2px #000',
            }}
          >
            HEADROOM {headroomPct}%
          </span>
        </div>
        <button
          type="button"
          className={`btn ${audioActive ? 'btn-primary' : 'btn-ghost'}`}
          onClick={() => {
            ensureAudio();
            setLocalAudioOn((prev) => !prev);
          }}
          aria-pressed={audioActive}
          aria-label="Attiva o disattiva musica e SFX"
          style={{ minHeight: 40, minWidth: 40, padding: 0, justifyContent: 'center', flexShrink: 0 }}
        >
          {audioActive ? <Volume2 size={16} /> : <VolumeX size={16} />}
        </button>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button
          type="button"
          onClick={handleZap}
          disabled={locked}
          className="mono"
          style={{
            ...btnBase,
            flex: 1,
            fontSize: '0.8rem',
            border: '2px solid rgba(212, 175, 55, 0.85)',
            background: 'linear-gradient(180deg, rgba(245, 158, 11, 0.3), rgba(180, 83, 9, 0.5))',
            color: '#FEF3C7',
          }}
        >
          <Zap size={18} color="#FDE047" />
          <span>ZAP</span>
        </button>
        <button
          type="button"
          onClick={handleBomb}
          disabled={locked || !bombReady}
          className="mono"
          aria-label="Q-BOMB"
          style={{
            ...btnBase,
            flex: 1.3,
            fontSize: '0.78rem',
            border: bombReady ? '2px solid #A855F7' : '1.5px solid rgba(148, 163, 184, 0.36)',
            background: bombReady
              ? 'linear-gradient(180deg, rgba(168, 85, 247, 0.55), rgba(88, 28, 135, 0.82))'
              : 'rgba(15, 23, 42, 0.85)',
            color: bombReady ? '#FAF5FF' : '#94A3B8',
            boxShadow: bombReady ? '0 0 16px rgba(168, 85, 247, 0.5)' : 'none',
          }}
        >
          <Bomb size={17} />
          <span>Q-BOMB</span>
          <span style={{ display: 'flex', gap: 3 }} aria-label={`${pips} su 3`}>
            {[0, 1, 2].map((n) => (
              <span
                key={n}
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 4,
                  background: n < pips ? '#C084FC' : 'rgba(148, 163, 184, 0.3)',
                }}
              />
            ))}
          </span>
        </button>
      </div>
    </div>
  );

  const endTitle = endCard
    ? endCard.failed
      ? 'CLIP! Segnale saturato'
      : endCard.victory
        ? 'ROOM STORM DOMINATA!'
        : LEVELS[endCard.level - 1].title
    : '';
  const tier = endCard ? STAR_TIMES_SEC[endCard.level - 1] : null;

  return (
    <ArcadeStage
      title="Notch Hunter"
      subtitle={`Pro-Q · Noise suppression 200 Hz–8 kHz · ${levelDef.title}`}
      tutorialHint="Trascina sullo spettro: sinistra/destra = frequenza, su/giù = Q (stretto/largo). Il cursore sta sopra il dito. Resta centrato su un picco rosso per 0,5 s e viene eliminato da solo. 3 kill di fila caricano la Q-BOMB."
      paused={paused}
      onTogglePause={() => setPaused((p) => !p)}
      onStart={() => setPaused(false)}
      onRestart={handleReset}
      hudTop={hudTop}
      overlayControls={controls}
    >
      <div
        style={{
          position: 'relative',
          width: '100%',
          flex: '1 1 0',
          minHeight: 0,
          padding: '9px 10px',
          borderRadius: 14,
          background:
            'repeating-linear-gradient(90deg, rgba(255,255,255,0.045) 0px, rgba(255,255,255,0.045) 1px, rgba(0,0,0,0.05) 1px, rgba(0,0,0,0.05) 3px), linear-gradient(160deg, #6B7A8E 0%, #3B4757 30%, #232C39 62%, #424E5F 100%)',
          border: '1px solid rgba(15, 23, 42, 0.9)',
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.4), inset 0 -2px 3px rgba(0,0,0,0.5), 0 4px 12px rgba(0,0,0,0.55)',
          display: 'flex',
          flexDirection: 'column',
          boxSizing: 'border-box',
        }}
      >
        <span aria-hidden style={{ position: 'absolute', top: 2, left: 2, ...SCREW_STYLE }} />
        <span aria-hidden style={{ position: 'absolute', top: 2, right: 2, ...SCREW_STYLE }} />
        <span aria-hidden style={{ position: 'absolute', bottom: 2, left: 2, ...SCREW_STYLE }} />
        <span aria-hidden style={{ position: 'absolute', bottom: 2, right: 2, ...SCREW_STYLE }} />
        <div
          ref={containerRef}
          style={{
            position: 'relative',
            flex: '1 1 0',
            width: '100%',
            minHeight: 0,
            borderRadius: 8,
            background: '#050811',
            overflow: 'hidden',
            boxShadow: '0 0 0 1px rgba(0,0,0,0.85), 0 1px 0 1px rgba(255,255,255,0.18), inset 0 0 14px rgba(0,0,0,0.7)',
          }}
        >
          <canvas
            ref={canvasRef}
            data-testid="nh-canvas"
            style={{
              position: 'absolute',
              inset: 0,
              display: 'block',
              width: '100%',
              height: '100%',
              touchAction: 'none',
              cursor: dragging ? 'grabbing' : 'crosshair',
            }}
            onPointerDown={(e) => {
              if (simRef.current.ended || simRef.current.paused) return;
              e.preventDefault();
              e.currentTarget.setPointerCapture(e.pointerId);
              dragIdRef.current = e.pointerId;
              setDragging(true);
              ensureAudio();
              applyPointer(e);
            }}
            onPointerMove={(e) => {
              if (dragIdRef.current !== e.pointerId) return;
              e.preventDefault();
              applyPointer(e);
            }}
            onPointerUp={(e) => {
              if (dragIdRef.current !== e.pointerId) return;
              dragIdRef.current = null;
              simRef.current.fingerY = -1;
              setDragging(false);
            }}
            onPointerCancel={(e) => {
              if (dragIdRef.current !== e.pointerId) return;
              dragIdRef.current = null;
              simRef.current.fingerY = -1;
              setDragging(false);
            }}
          />

          {hintVisible && !paused && !endCard && (
            <div
              className="mono"
              style={{
                position: 'absolute',
                left: 8,
                right: 8,
                top: 8,
                textAlign: 'center',
                pointerEvents: 'none',
                fontSize: '0.7rem',
                fontWeight: 700,
                color: '#E2E8F0',
                textShadow: '0 1px 3px #000',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {levelDef.hint}
            </div>
          )}

          {paused && !endCard && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background: 'rgba(5, 8, 17, 0.72)',
                backdropFilter: 'blur(4px)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
              }}
            >
              <span className="mono" style={{ fontSize: '1.08rem', fontWeight: 900, color: GOLD, letterSpacing: '0.1em' }}>
                ANALIZZATORE IN PAUSA
              </span>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setPaused(false)}
                style={{ minHeight: 40, padding: '6px 16px', fontWeight: 700 }}
              >
                Riprendi
              </button>
            </div>
          )}

          {endCard && (
            <EndCard
              caption={endCard.victory && !endCard.failed ? 'CAMPAGNA COMPLETATA' : `LIVELLO ${endCard.level}/${LEVELS.length}`}
              title={endTitle}
              stars={endCard.stars}
              victory={endCard.victory && !endCard.failed}
              lines={`TEMPO ${endCard.timeSec.toFixed(1)}s · ${endCard.score} PT`}
              bestLine={
                endCard.best
                  ? `${endCard.best.time.toFixed(1)}s${tier ? ` · ★★★ ≤${tier[0]}s` : ''}`
                  : undefined
              }
              newBest={endCard.newBest}
              tagline={
                endCard.failed
                  ? 'Il feedback ha vinto. Abbassa il fader e riprova.'
                  : endCard.stars === 3
                    ? 'Silenzio da studio. I vicini ringraziano.'
                    : endCard.stars === 2
                      ? 'Pulito, ma un fischio sussurra ancora.'
                      : 'Domato. Con un po’ di terapia di gruppo.'
              }
              onRetry={handleRetry}
              onNext={endCard.failed ? undefined : handleNext}
              nextLabel={endCard.victory ? 'Da capo' : 'Avanti'}
            />
          )}
        </div>
      </div>
    </ArcadeStage>
  );
}
