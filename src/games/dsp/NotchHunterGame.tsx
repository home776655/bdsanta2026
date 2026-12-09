import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bomb,
  ChevronRight,
  ShieldCheck,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { ArcadeStage } from '../../components/ArcadeStage';
import { RotaryKnob } from '../../components/RotaryKnob';
import { pollPrimaryGamepad } from '../../hooks/useGamepad';
import { ChiptuneSynth } from '../../utils/chiptune';
import { isGlobalAudioMuted, subscribeGlobalAudioMuted } from '../../utils/audioSettings';

interface LevelDef {
  level: number;
  title: string;
  subtitle: string;
  totalToClear: number;
  maxSimultaneous: number;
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

interface LaserBeamFx {
  x: number;
  life: number;
  maxLife: number;
  hit: boolean;
  isBomb?: boolean;
}

interface ImplosionFx {
  x: number;
  y: number;
  life: number;
  maxLife: number;
  color: string;
  maxRadius: number;
}

interface SparkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

const LEVELS: readonly LevelDef[] = [
  {
    level: 1,
    title: 'Fischi Fissi',
    subtitle: 'Trascina la maniglia oro sul picco pulsante e premi ZAP.',
    totalToClear: 3,
    maxSimultaneous: 1,
    sweepMode: false,
    harmonicCascade: false,
    roomStorm: false,
  },
  {
    level: 2,
    title: 'Doppio Feedback',
    subtitle: '2 picchi contemporanei in risonanza: gestisci l’headroom!',
    totalToClear: 4,
    maxSimultaneous: 2,
    sweepMode: false,
    harmonicCascade: false,
    roomStorm: false,
  },
  {
    level: 3,
    title: 'Sweep Mobili',
    subtitle: 'I fischi scivolano in frequenza: insegui i picchi mobili!',
    totalToClear: 5,
    maxSimultaneous: 2,
    sweepMode: true,
    harmonicCascade: false,
    roomStorm: false,
  },
  {
    level: 4,
    title: 'Cascata Armonica',
    subtitle: 'Abbatti la fondamentale in tempo prima che generi la 2ª armonica!',
    totalToClear: 5,
    maxSimultaneous: 2,
    sweepMode: true,
    harmonicCascade: true,
    roomStorm: false,
  },
  {
    level: 5,
    title: 'Room Storm',
    subtitle: 'Ondate veloci! Carica e attiva Q-BOMB per azzerare la banda.',
    totalToClear: 7,
    maxSimultaneous: 3,
    sweepMode: true,
    harmonicCascade: true,
    roomStorm: true,
  },
];

const FS_HZ = 48000;
const F_MIN_HZ = 200;
const F_MAX_HZ = 8000;
const DB_MIN = -54;
const DB_MAX = 6;
const CLIP_LIMIT_DB = 0;
const SUPPRESS_THRESHOLD_DB = -18;
const BIN_COUNT = 180;
const BAR_COUNT = 56;
const FREQ_TICKS = [200, 500, 1000, 2000, 4000, 8000] as const;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function normToFreqHz(u: number): number {
  const clamped = clamp(u, 0, 1);
  return F_MIN_HZ * Math.pow(F_MAX_HZ / F_MIN_HZ, clamped);
}

function freqHzToNorm(freqHz: number): number {
  const clamped = clamp(freqHz, F_MIN_HZ, F_MAX_HZ);
  return Math.log(clamped / F_MIN_HZ) / Math.log(F_MAX_HZ / F_MIN_HZ);
}

function formatHz(freqHz: number): string {
  if (freqHz >= 1000) {
    return `${(freqHz / 1000).toFixed(2)} kHz`;
  }
  return `${Math.round(freqHz)} Hz`;
}

function peakCenterAt(peak: DynamicPeak, elapsedSec: number): number {
  if (peak.sweepSpanHz <= 0 || peak.sweepRateRad <= 0) {
    return peak.baseFreqHz;
  }
  return clamp(
    peak.baseFreqHz + peak.sweepSpanHz * Math.sin(elapsedSec * peak.sweepRateRad + peak.phaseOffset),
    F_MIN_HZ + 45,
    F_MAX_HZ - 320,
  );
}

function computeNotchMagSq(freqHz: number, centerHz: number, q: number): number {
  const w0 = (2 * Math.PI * centerHz) / FS_HZ;
  const alpha = Math.sin(w0) / (2 * Math.max(0.5, q));
  const b0 = 1;
  const b1 = -2 * Math.cos(w0);
  const b2 = 1;
  const a0 = 1 + alpha;
  const a1 = b1;
  const a2 = 1 - alpha;

  const w = (2 * Math.PI * freqHz) / FS_HZ;
  const cosw = Math.cos(w);
  const sinw = Math.sin(w);
  const cos2w = Math.cos(2 * w);
  const sin2w = Math.sin(2 * w);

  const numRe = b0 + b1 * cosw + b2 * cos2w;
  const numIm = -b1 * sinw - b2 * sin2w;
  const denRe = a0 + a1 * cosw + a2 * cos2w;
  const denIm = -a1 * sinw - a2 * sin2w;

  return (numRe * numRe + numIm * numIm) / (denRe * denRe + denIm * denIm + 1e-18);
}

function createRandomPeak(
  id: number,
  lvl: LevelDef,
  existingPeaks: readonly DynamicPeak[],
  forcedFreqHz?: number,
  isHarmonicChild = false,
): DynamicPeak {
  let baseFreqHz = forcedFreqHz ?? 1000;
  if (forcedFreqHz === undefined) {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const u = 0.1 + Math.random() * 0.8;
      const candidate = Math.round(normToFreqHz(u));
      const tooClose = existingPeaks.some(
        (p) => Math.abs(freqHzToNorm(p.baseFreqHz) - u) < 0.13,
      );
      baseFreqHz = candidate;
      if (!tooClose) break;
    }
  }

  const canSweep = lvl.sweepMode && !isHarmonicChild;
  const sweepSpanHz = canSweep
    ? Math.round(baseFreqHz * (lvl.roomStorm ? 0.22 : 0.17))
    : 0;
  const sweepRateRad = canSweep ? (lvl.roomStorm ? 0.72 : 0.54) + Math.random() * 0.25 : 0;

  return {
    id,
    baseFreqHz,
    currentDb: isHarmonicChild ? -14 : -22 - Math.random() * 6,
    targetDb: 2.2 + lvl.level * 0.35,
    growthRateDbPerSec: (lvl.roomStorm ? 2.5 : 1.5 + lvl.level * 0.22) * (isHarmonicChild ? 1.15 : 1),
    resonanceQ: 10 + (id % 3) * 2.5,
    sweepSpanHz,
    sweepRateRad,
    phaseOffset: Math.random() * Math.PI * 2,
    isHarmonicChild,
    cascadeTimerSec: lvl.harmonicCascade && !isHarmonicChild ? (lvl.roomStorm ? 4.4 : 5.2) : 0,
    cascadeSpawned: !lvl.harmonicCascade || isHarmonicChild,
  };
}

function evalSpectrumPower(
  freqHz: number,
  peaks: readonly DynamicPeak[],
  elapsedSec: number,
): number {
  const pinkDb = -36 - 3.0 * Math.log2(freqHz / F_MIN_HZ);
  let totalPower = Math.pow(10, pinkDb / 10);

  for (const peak of peaks) {
    const center = peakCenterAt(peak, elapsedSec);
    const peakPower = Math.pow(10, peak.currentDb / 10);
    const halfBw = center / (2 * peak.resonanceQ);
    const detune = (freqHz - center) / Math.max(14, halfBw);
    totalPower += peakPower / (1 + detune * detune);
  }

  return totalPower;
}

function waterfallColorForDb(db: number): [number, number, number] {
  const t = clamp((db - DB_MIN) / (DB_MAX - DB_MIN), 0, 1);
  if (t < 0.28) {
    const k = t / 0.28;
    return [Math.round(5 + k * 7), Math.round(12 + k * 34), Math.round(28 + k * 62)];
  }
  if (t < 0.56) {
    const k = (t - 0.28) / 0.28;
    return [Math.round(12 + k * 20), Math.round(46 + k * 140), Math.round(90 + k * 105)];
  }
  if (t < 0.8) {
    const k = (t - 0.56) / 0.24;
    return [Math.round(32 + k * 213), Math.round(186 - k * 30), Math.round(195 - k * 165)];
  }
  const k = (t - 0.8) / 0.2;
  return [245, Math.round(156 - k * 100), Math.round(30 + k * 68)];
}

export function NotchHunterGame() {
  const [score, setScore] = useState<number>(0);
  const [levelNum, setLevelNum] = useState<number>(1);
  const [clearedInLevel, setClearedInLevel] = useState<number>(0);
  const [headroomPct, setHeadroomPct] = useState<number>(100);
  const [notchNorm, setNotchNorm] = useState<number>(0.44);
  const [qFactor, setQFactor] = useState<number>(7.5);
  const [paused, setPaused] = useState<boolean>(false);
  const [isDraggingFilter, setIsDraggingFilter] = useState<boolean>(false);
  const [localAudioOn, setLocalAudioOn] = useState<boolean>(true);
  const [globalMuted, setGlobalMuted] = useState<boolean>(() => isGlobalAudioMuted());
  const [activePeakCount, setActivePeakCount] = useState<number>(1);
  const [bombChargePct, setBombChargePct] = useState<number>(100);
  const [statusMsg, setStatusMsg] = useState<string>(
    'Trascina la maniglia dorata sul picco rosso e premi ZAP!',
  );
  const [levelBanner, setLevelBanner] = useState<{
    completedLevel: number;
    isVictory: boolean;
  } | null>(null);

  const levelDef = LEVELS[levelNum - 1];
  const notchHz = useMemo(() => normToFreqHz(notchNorm), [notchNorm]);
  const audioActive = localAudioOn && !globalMuted;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const waterfallCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef<{ width: number; height: number }>({ width: 520, height: 260 });

  const synthRef = useRef<ChiptuneSynth | null>(null);
  const keyNavRef = useRef<{ left: boolean; right: boolean }>({ left: false, right: false });
  const prevGamepadBtnRef = useRef<{ a: boolean; b: boolean; pause: boolean }>({
    a: false,
    b: false,
    pause: false,
  });

  const nextPeakIdRef = useRef<number>(2);
  const peaksRef = useRef<DynamicPeak[]>([createRandomPeak(1, LEVELS[0], [])]);
  const lasersRef = useRef<LaserBeamFx[]>([]);
  const implosionsRef = useRef<ImplosionFx[]>([]);
  const particlesRef = useRef<SparkParticle[]>([]);
  const dragPointerRef = useRef<number | null>(null);

  const simRef = useRef({
    score: 0,
    levelNum: 1,
    clearedInLevel: 0,
    spawnedInLevel: 1,
    headroomPct: 100,
    notchNorm: 0.44,
    qFactor: 7.5,
    elapsedSec: 0,
    softResetFlash: 0,
    bombCharge: 100,
    bombFlash: 0,
    pausedForLevelModal: false,
    paused: false,
    spawnCooldown: 0.4,
  });

  simRef.current.qFactor = qFactor;
  simRef.current.paused = paused;

  useEffect(() => {
    const synth = new ChiptuneSynth();
    synthRef.current = synth;
    synth.startMusic('dsp-chill');
    const unsub = subscribeGlobalAudioMuted((muted) => {
      setGlobalMuted(muted);
    });
    return () => {
      unsub();
      synth.dispose();
      synthRef.current = null;
    };
  }, []);

  useEffect(() => {
    synthRef.current?.setLocalMuted(!localAudioOn || paused);
  }, [localAudioOn, paused]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const width = Math.max(260, Math.floor(rect.width));
      const height = Math.max(200, Math.floor(rect.height));
      sizeRef.current = { width, height };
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

  const spawnImplosionParticles = useCallback((x: number, y: number, color: string, count = 22) => {
    for (let i = 0; i < count; i += 1) {
      const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const spd = 55 + Math.random() * 155;
      particlesRef.current.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0,
        maxLife: 0.42 + Math.random() * 0.28,
        color,
        size: 1.8 + Math.random() * 2.4,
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
    sim.clearedInLevel = 0;
    sim.headroomPct = 100;
    sim.pausedForLevelModal = false;
    sim.bombCharge = 100;
    sim.spawnCooldown = 0.25;

    const initialCount = Math.min(lvl.maxSimultaneous, lvl.totalToClear);
    const fresh: DynamicPeak[] = [];
    for (let i = 0; i < initialCount; i += 1) {
      fresh.push(createRandomPeak(nextPeakIdRef.current, lvl, fresh));
      nextPeakIdRef.current += 1;
    }
    sim.spawnedInLevel = initialCount;
    peaksRef.current = fresh;
    lasersRef.current = [];
    implosionsRef.current = [];
    particlesRef.current = [];

    setLevelNum(lvlNum);
    setClearedInLevel(0);
    setHeadroomPct(100);
    setBombChargePct(100);
    setActivePeakCount(fresh.length);
    setLevelBanner(null);
    setStatusMsg(`LV ${lvl.level} · ${lvl.title}: ${lvl.subtitle}`);
  }, []);

  const completeCurrentLevel = useCallback(() => {
    const sim = simRef.current;
    sim.pausedForLevelModal = true;
    const bonus = 150 + sim.levelNum * 80;
    sim.score += bonus;
    setScore(sim.score);
    synthRef.current?.playLevelUp();
    setLevelBanner({
      completedLevel: sim.levelNum,
      isVictory: sim.levelNum >= LEVELS.length,
    });
  }, []);

  const setNotchFromClientX = useCallback((clientX: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const padL = 10;
    const padR = 10;
    const plotW = Math.max(100, rect.width - padL - padR);
    const u = clamp((clientX - rect.left - padL) / plotW, 0, 1);
    simRef.current.notchNorm = u;
    setNotchNorm(u);
  }, []);

  const handleZap = useCallback(() => {
    const sim = simRef.current;
    if (sim.pausedForLevelModal || sim.paused) return;

    const { width, height } = sizeRef.current;
    const padL = 10;
    const padR = 10;
    const padT = 16;
    const padB = 24;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const crosshairX = padL + sim.notchNorm * plotW;
    const currentNotchHz = normToFreqHz(sim.notchNorm);
    const captureHalfWidthNorm = sim.qFactor <= 4.5 ? 0.115 : sim.qFactor <= 9 ? 0.08 : 0.058;

    let hitCount = 0;
    const remaining: DynamicPeak[] = [];

    for (const peak of peaksRef.current) {
      const centerHz = peakCenterAt(peak, sim.elapsedSec);
      const peakNorm = freqHzToNorm(centerHz);
      const distNorm = Math.abs(peakNorm - sim.notchNorm);
      const notchGain = computeNotchMagSq(centerHz, currentNotchHz, sim.qFactor);

      if (distNorm <= captureHalfWidthNorm || notchGain < 0.26) {
        hitCount += 1;
        const dbNorm = (clamp(peak.currentDb, DB_MIN, DB_MAX) - DB_MIN) / (DB_MAX - DB_MIN);
        const px = padL + peakNorm * plotW;
        const py = padT + plotH * (1 - dbNorm);
        implosionsRef.current.push({
          x: px,
          y: py,
          life: 0,
          maxLife: 0.52,
          color: peak.isHarmonicChild ? '#F472B6' : '#00E6FF',
          maxRadius: 42,
        });
        spawnImplosionParticles(px, py, peak.isHarmonicChild ? '#F472B6' : '#F6E29C', 24);
      } else {
        remaining.push(peak);
      }
    }

    lasersRef.current.push({
      x: crosshairX,
      life: 0,
      maxLife: 0.28,
      hit: hitCount > 0,
    });

    synthRef.current?.playShoot();

    if (hitCount > 0) {
      peaksRef.current = remaining;
      const lvl = LEVELS[sim.levelNum - 1];
      const points = hitCount * (120 + sim.levelNum * 25) + (hitCount > 1 ? 90 : 0);
      sim.score += points;
      sim.clearedInLevel += hitCount;
      sim.headroomPct = Math.min(100, sim.headroomPct + hitCount * 7);
      if (lvl.roomStorm) {
        sim.bombCharge = Math.min(100, sim.bombCharge + hitCount * 35);
      }

      setScore(sim.score);
      setClearedInLevel(Math.min(lvl.totalToClear, sim.clearedInLevel));
      setHeadroomPct(Math.round(sim.headroomPct));
      setBombChargePct(Math.round(sim.bombCharge));
      setActivePeakCount(remaining.length);
      synthRef.current?.playPoint();

      if (sim.clearedInLevel >= lvl.totalToClear) {
        peaksRef.current = [];
        completeCurrentLevel();
      } else {
        setStatusMsg(
          `ZAP! +${points} pt · ${Math.max(0, lvl.totalToClear - sim.clearedInLevel)} rimasti`,
        );
      }
    } else {
      setStatusMsg('Fuori bersaglio: trascina la maniglia oro sul picco rosso!');
    }
  }, [completeCurrentLevel, spawnImplosionParticles]);

  const handleTriggerQBomb = useCallback(() => {
    const sim = simRef.current;
    if (sim.pausedForLevelModal || sim.paused) return;
    if (sim.bombCharge < 100) {
      setStatusMsg(
        `Q-BOMB in carica (${Math.round(sim.bombCharge)}%) — elimina picchi per ricaricare!`,
      );
      synthRef.current?.playBlip(false);
      return;
    }

    const { width, height } = sizeRef.current;
    const padL = 10;
    const padR = 10;
    const padT = 16;
    const padB = 24;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const hitCount = peaksRef.current.length;
    for (const peak of peaksRef.current) {
      const centerHz = peakCenterAt(peak, sim.elapsedSec);
      const peakNorm = freqHzToNorm(centerHz);
      const dbNorm = (clamp(peak.currentDb, DB_MIN, DB_MAX) - DB_MIN) / (DB_MAX - DB_MIN);
      const px = padL + peakNorm * plotW;
      const py = padT + plotH * (1 - dbNorm);
      implosionsRef.current.push({
        x: px,
        y: py,
        life: 0,
        maxLife: 0.65,
        color: '#A855F7',
        maxRadius: 58,
      });
      spawnImplosionParticles(px, py, '#00E6FF', 26);
    }

    lasersRef.current.push({
      x: width * 0.5,
      life: 0,
      maxLife: 0.36,
      hit: true,
      isBomb: true,
    });

    sim.bombCharge = 0;
    sim.bombFlash = 1;
    peaksRef.current = [];
    const lvl = LEVELS[sim.levelNum - 1];
    const pts = Math.max(150, hitCount * 160);
    sim.score += pts;
    sim.clearedInLevel += hitCount;
    sim.headroomPct = 100;

    setScore(sim.score);
    setBombChargePct(0);
    setHeadroomPct(100);
    setClearedInLevel(Math.min(lvl.totalToClear, sim.clearedInLevel));
    setActivePeakCount(0);

    synthRef.current?.playPowerup();

    if (sim.clearedInLevel >= lvl.totalToClear) {
      completeCurrentLevel();
    } else {
      setStatusMsg(`Q-BOMB DETONATA! Banda azzerata (+${pts} pt)`);
    }
  }, [completeCurrentLevel, spawnImplosionParticles]);

  // Keyboard support for sweeping + ZAP + Q-BOMB
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (document.activeElement?.getAttribute('role') === 'slider') return;

      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        keyNavRef.current.left = true;
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        keyNavRef.current.right = true;
      } else if (e.key === ' ' || e.key === 'z' || e.key === 'Z') {
        e.preventDefault();
        handleZap();
      } else if (e.key === 'x' || e.key === 'X' || e.key === 'b' || e.key === 'B') {
        if (LEVELS[simRef.current.levelNum - 1].roomStorm) {
          e.preventDefault();
          handleTriggerQBomb();
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        keyNavRef.current.left = false;
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        keyNavRef.current.right = false;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [handleTriggerQBomb, handleZap]);

  const handleNextLevel = useCallback(() => {
    if (!levelBanner) return;
    if (levelBanner.isVictory) {
      initLevelState(1, true);
    } else {
      initLevelState(levelBanner.completedLevel + 1, false);
    }
    synthRef.current?.playBlip(true);
  }, [initLevelState, levelBanner]);

  const handleReset = useCallback(() => {
    setPaused(false);
    initLevelState(1, true);
    synthRef.current?.playBlip(false);
  }, [initLevelState]);

  useEffect(() => {
    let rafId = 0;
    let prevMs = performance.now();
    let lastHudSyncMs = 0;
    let lastWaterfallMs = 0;

    const renderFrame = (nowMs: number) => {
      const dtSec = Math.min(0.035, Math.max(0.001, (nowMs - prevMs) / 1000));
      prevMs = nowMs;

      const sim = simRef.current;
      const gp = pollPrimaryGamepad();

      if (gp.pausePressed && !prevGamepadBtnRef.current.pause) {
        setPaused((p) => !p);
      }
      prevGamepadBtnRef.current.pause = gp.pausePressed;

      if (!sim.paused) {
        if (gp.actionA && !prevGamepadBtnRef.current.a) {
          handleZap();
        }
        if (gp.actionB && !prevGamepadBtnRef.current.b && LEVELS[sim.levelNum - 1].roomStorm) {
          handleTriggerQBomb();
        }
      }
      prevGamepadBtnRef.current.a = gp.actionA;
      prevGamepadBtnRef.current.b = gp.actionB;

      const lvl = LEVELS[sim.levelNum - 1];
      let clippingOverflowDb = 0;

      if (!sim.paused) {
        sim.elapsedSec += dtSec;
        if (sim.softResetFlash > 0) sim.softResetFlash = Math.max(0, sim.softResetFlash - dtSec);
        if (sim.bombFlash > 0) sim.bombFlash = Math.max(0, sim.bombFlash - dtSec * 1.9);

        const keyAxis = (keyNavRef.current.right ? 1 : 0) - (keyNavRef.current.left ? 1 : 0);
        const moveX = keyAxis !== 0 ? keyAxis : gp.x;
        if (Math.abs(moveX) > 0.05 && !sim.pausedForLevelModal) {
          sim.notchNorm = clamp(sim.notchNorm + moveX * 0.58 * dtSec, 0, 1);
        }

        if (!sim.pausedForLevelModal) {
          if (lvl.roomStorm && sim.bombCharge < 100) {
            sim.bombCharge = Math.min(100, sim.bombCharge + 9.5 * dtSec);
          }

          const remainingNeeded = lvl.totalToClear - sim.clearedInLevel;
          if (peaksRef.current.length < Math.min(lvl.maxSimultaneous, remainingNeeded)) {
            sim.spawnCooldown -= dtSec;
            if (sim.spawnCooldown <= 0) {
              const np = createRandomPeak(nextPeakIdRef.current, lvl, peaksRef.current);
              nextPeakIdRef.current += 1;
              peaksRef.current = [...peaksRef.current, np];
              sim.spawnedInLevel += 1;
              sim.spawnCooldown = lvl.roomStorm ? 0.35 : 0.65;
            }
          }

          const currentNotchHz = normToFreqHz(sim.notchNorm);
          const nextPeaks: DynamicPeak[] = [];
          const newlySpawnedChildren: DynamicPeak[] = [];
          let suppressedAny = false;

          for (const peak of peaksRef.current) {
            const centerHz = peakCenterAt(peak, sim.elapsedSec);
            const notchGain = computeNotchMagSq(centerHz, currentNotchHz, sim.qFactor);
            const notchAttenDb = -10 * Math.log10(Math.max(1e-4, notchGain));

            if (notchAttenDb > 10) {
              peak.currentDb -= (3.2 + notchAttenDb * 0.22) * dtSec;
            } else {
              peak.currentDb = Math.min(
                peak.targetDb,
                peak.currentDb + peak.growthRateDbPerSec * dtSec,
              );
            }

            if (lvl.harmonicCascade && !peak.cascadeSpawned && peak.cascadeTimerSec > 0) {
              peak.cascadeTimerSec -= dtSec;
              if (peak.cascadeTimerSec <= 0) {
                peak.cascadeSpawned = true;
                const harmHz = clamp(centerHz * 2, F_MIN_HZ + 120, F_MAX_HZ - 240);
                const child = createRandomPeak(
                  nextPeakIdRef.current,
                  lvl,
                  peaksRef.current,
                  harmHz,
                  true,
                );
                nextPeakIdRef.current += 1;
                newlySpawnedChildren.push(child);
                synthRef.current?.playHit();
                setStatusMsg(`CASCATA ARMONICA! 2ª armonica generata a ${formatHz(harmHz)}`);
              }
            }

            const effectiveDb = peak.currentDb - notchAttenDb * 0.85;
            if (effectiveDb > CLIP_LIMIT_DB) {
              clippingOverflowDb += effectiveDb - CLIP_LIMIT_DB + 0.8;
            }

            if (peak.currentDb < -34) {
              suppressedAny = true;
              sim.score += 100 + sim.levelNum * 20;
              sim.clearedInLevel += 1;
              const peakNorm = freqHzToNorm(centerHz);
              const { width, height } = sizeRef.current;
              const px = 10 + peakNorm * (width - 20);
              const py = height * 0.55;
              implosionsRef.current.push({
                x: px,
                y: py,
                life: 0,
                maxLife: 0.48,
                color: '#10B981',
                maxRadius: 38,
              });
              spawnImplosionParticles(px, py, '#4ADE80', 18);
            } else {
              nextPeaks.push(peak);
            }
          }

          peaksRef.current =
            newlySpawnedChildren.length > 0 ? [...nextPeaks, ...newlySpawnedChildren] : nextPeaks;

          if (suppressedAny) {
            synthRef.current?.playPoint();
            if (sim.clearedInLevel >= lvl.totalToClear) {
              peaksRef.current = [];
              completeCurrentLevel();
            }
          }

          if (clippingOverflowDb > 0) {
            sim.headroomPct = Math.max(
              0,
              sim.headroomPct - (5.4 + clippingOverflowDb * 2.2) * dtSec,
            );
          } else {
            sim.headroomPct = Math.min(100, sim.headroomPct + 3.4 * dtSec);
          }

          if (sim.headroomPct <= 0) {
            sim.headroomPct = 100;
            sim.softResetFlash = 1.0;
            const resetPeak = createRandomPeak(nextPeakIdRef.current, lvl, []);
            nextPeakIdRef.current += 1;
            peaksRef.current = [resetPeak];
            setStatusMsg('PROTEZIONE CLIP — Ripartenza morbida anti-stress!');
            synthRef.current?.playHit();
          }
        }

        lasersRef.current = lasersRef.current.filter((l) => {
          l.life += dtSec;
          return l.life < l.maxLife;
        });
        implosionsRef.current = implosionsRef.current.filter((r) => {
          r.life += dtSec;
          return r.life < r.maxLife;
        });
        const aliveParticles: SparkParticle[] = [];
        for (const p of particlesRef.current) {
          p.life += dtSec;
          if (p.life < p.maxLife) {
            p.x += p.vx * dtSec;
            p.y += p.vy * dtSec;
            p.vx *= 0.93;
            p.vy *= 0.93;
            aliveParticles.push(p);
          }
        }
        particlesRef.current = aliveParticles;
      }

      const currentNotchHz = normToFreqHz(sim.notchNorm);

      if (nowMs - lastHudSyncMs >= 55) {
        lastHudSyncMs = nowMs;
        setNotchNorm(sim.notchNorm);
        setScore(sim.score);
        setClearedInLevel(Math.min(lvl.totalToClear, sim.clearedInLevel));
        setHeadroomPct(Math.round(sim.headroomPct));
        setActivePeakCount(peaksRef.current.length);
        setBombChargePct(Math.round(sim.bombCharge));
      }

      // Compute FFT Spectrum bins (post-notch)
      const binDbs: number[] = new Array(BIN_COUNT);
      let hottestDb = -90;
      for (let i = 0; i < BIN_COUNT; i += 1) {
        const u = i / (BIN_COUNT - 1);
        const f = normToFreqHz(u);
        const shimmer =
          0.6 * Math.sin(sim.elapsedSec * 7.8 + i * 0.45) +
          0.35 * Math.cos(sim.elapsedSec * 11.4 + i * 0.85);
        const basePwr = evalSpectrumPower(f, peaksRef.current, sim.elapsedSec);
        const g = computeNotchMagSq(f, currentNotchHz, sim.qFactor);
        const outDb = 10 * Math.log10(Math.max(1e-9, basePwr * g)) + shimmer;
        binDbs[i] = outDb;
        if (outDb > hottestDb) hottestDb = outDb;
      }

      if (!waterfallCanvasRef.current) {
        const wf = document.createElement('canvas');
        wf.width = BIN_COUNT;
        wf.height = 84;
        const wfCtx = wf.getContext('2d');
        if (wfCtx) {
          wfCtx.fillStyle = '#050b14';
          wfCtx.fillRect(0, 0, wf.width, wf.height);
        }
        waterfallCanvasRef.current = wf;
      }

      const wf = waterfallCanvasRef.current;
      if (wf && !sim.paused && nowMs - lastWaterfallMs >= 42) {
        lastWaterfallMs = nowMs;
        const wfCtx = wf.getContext('2d');
        if (wfCtx) {
          wfCtx.drawImage(wf, 0, 0, wf.width, wf.height - 2, 0, 2, wf.width, wf.height - 2);
          const rowImg = wfCtx.createImageData(BIN_COUNT, 2);
          for (let i = 0; i < BIN_COUNT; i += 1) {
            const [r, g, b] = waterfallColorForDb(binDbs[i]);
            for (let row = 0; row < 2; row += 1) {
              const idx = (row * BIN_COUNT + i) * 4;
              rowImg.data[idx] = r;
              rowImg.data[idx + 1] = g;
              rowImg.data[idx + 2] = b;
              rowImg.data[idx + 3] = 255;
            }
          }
          wfCtx.putImageData(rowImg, 0, 0);
        }
      }

      const canvas = canvasRef.current;
      if (canvas) {
        const { width, height } = sizeRef.current;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetW = Math.round(width * dpr);
        const targetH = Math.round(height * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
          canvas.style.width = `${width}px`;
          canvas.style.height = `${height}px`;
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);

          const padL = 10;
          const padR = 10;
          const padT = 16;
          const padB = 24;
          const plotW = width - padL - padR;
          const plotH = height - padT - padB;

          const dbToY = (db: number) => {
            const norm = (clamp(db, DB_MIN, DB_MAX) - DB_MIN) / (DB_MAX - DB_MIN);
            return padT + plotH * (1 - norm);
          };

          // FabFilter Pro-Q / Cubase Multi-Layer Studio Analyzer Backdrop
          const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
          bgGrad.addColorStop(0, '#0C1322');
          bgGrad.addColorStop(0.55, '#09101C');
          bgGrad.addColorStop(1, '#050811');
          ctx.fillStyle = bgGrad;
          ctx.fillRect(0, 0, width, height);

          // Depth Waterfall Undertone
          if (wf) {
            ctx.save();
            ctx.globalAlpha = 0.42;
            ctx.imageSmoothingEnabled = true;
            ctx.drawImage(wf, padL, padT, plotW, plotH);
            ctx.restore();
          }

          if (sim.softResetFlash > 0) {
            ctx.fillStyle = `rgba(245, 158, 11, ${sim.softResetFlash * 0.2})`;
            ctx.fillRect(0, 0, width, height);
          }
          if (sim.bombFlash > 0) {
            ctx.fillStyle = `rgba(168, 85, 247, ${sim.bombFlash * 0.3})`;
            ctx.fillRect(0, 0, width, height);
          }

          // Crisp dB & Hz Grid (Pro-Q style)
          ctx.lineWidth = 1;
          ctx.font = '600 9.5px JetBrains Mono, monospace';
          for (const dbTick of [0, -12, -24, -36, -48]) {
            const y = dbToY(dbTick);
            ctx.strokeStyle =
              dbTick === 0 ? 'rgba(248, 113, 113, 0.35)' : 'rgba(148, 163, 184, 0.14)';
            ctx.beginPath();
            ctx.moveTo(padL, y);
            ctx.lineTo(padL + plotW, y);
            ctx.stroke();
            ctx.fillStyle =
              dbTick === 0 ? 'rgba(248, 113, 113, 0.92)' : 'rgba(148, 163, 184, 0.72)';
            ctx.fillText(`${dbTick} dB`, padL + 3, y - 3);
          }

          for (const tickHz of FREQ_TICKS) {
            const u = freqHzToNorm(tickHz);
            const x = padL + u * plotW;
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
            ctx.beginPath();
            ctx.moveTo(x, padT);
            ctx.lineTo(x, padT + plotH);
            ctx.stroke();
            ctx.fillStyle = '#94A3B8';
            const label = tickHz >= 1000 ? `${tickHz / 1000}k` : `${tickHz}`;
            const offset = tickHz === 8000 ? -18 : tickHz === 200 ? 2 : -10;
            ctx.fillText(label, x + offset, height - 7);
          }

          // 0 dB Clip Warning Line
          const zeroY = dbToY(0);
          ctx.save();
          ctx.strokeStyle =
            clippingOverflowDb > 0 ? 'rgba(239, 68, 68, 0.95)' : 'rgba(245, 158, 11, 0.55)';
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(padL, zeroY);
          ctx.lineTo(padL + plotW, zeroY);
          ctx.stroke();
          ctx.restore();

          // Shaded Spectrum Fill Under FFT Curve (Pro-Q translucent fill)
          ctx.save();
          const fillGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
          fillGrad.addColorStop(0, 'rgba(244, 63, 94, 0.28)');
          fillGrad.addColorStop(0.45, 'rgba(212, 175, 55, 0.18)');
          fillGrad.addColorStop(1, 'rgba(0, 230, 255, 0.04)');
          ctx.fillStyle = fillGrad;
          ctx.beginPath();
          ctx.moveTo(padL, padT + plotH);
          for (let i = 0; i < BIN_COUNT; i += 1) {
            const x = padL + (i / (BIN_COUNT - 1)) * plotW;
            const y = dbToY(binDbs[i]);
            ctx.lineTo(x, y);
          }
          ctx.lineTo(padL + plotW, padT + plotH);
          ctx.closePath();
          ctx.fill();
          ctx.restore();

          // Volumetric Glowing Cyan / Amber / Crimson Studio Spectrum Columns
          const barSlotW = plotW / BAR_COUNT;
          const barW = Math.max(1.8, barSlotW - 2);
          for (let b = 0; b < BAR_COUNT; b += 1) {
            const binIdx = Math.min(
              BIN_COUNT - 1,
              Math.round((b / (BAR_COUNT - 1)) * (BIN_COUNT - 1)),
            );
            const db = binDbs[binIdx];
            const barTopY = dbToY(db);
            const barH = Math.max(2, padT + plotH - barTopY);
            const bx = padL + b * barSlotW + 1;

            ctx.save();
            const colGrad = ctx.createLinearGradient(0, barTopY, 0, padT + plotH);
            if (db > 0) {
              colGrad.addColorStop(0, 'rgba(253, 164, 175, 0.92)');
              colGrad.addColorStop(0.32, 'rgba(244, 63, 94, 0.72)');
              colGrad.addColorStop(1, 'rgba(136, 19, 55, 0.16)');
            } else if (db > SUPPRESS_THRESHOLD_DB) {
              colGrad.addColorStop(0, 'rgba(254, 240, 138, 0.9)');
              colGrad.addColorStop(0.38, 'rgba(245, 158, 11, 0.68)');
              colGrad.addColorStop(1, 'rgba(146, 64, 14, 0.14)');
            } else {
              colGrad.addColorStop(0, 'rgba(165, 243, 252, 0.85)');
              colGrad.addColorStop(0.4, 'rgba(0, 230, 255, 0.56)');
              colGrad.addColorStop(1, 'rgba(8, 51, 68, 0.12)');
            }

            if (db > SUPPRESS_THRESHOLD_DB - 6) {
              ctx.shadowColor = db > 0 ? '#F43F5E' : db > SUPPRESS_THRESHOLD_DB ? '#F59E0B' : '#00E6FF';
              ctx.shadowBlur = db > 0 ? 12 : 8;
            }
            ctx.fillStyle = colGrad;
            ctx.fillRect(bx, barTopY, barW, barH);

            // Specular chrome-white / champagne peak cap
            ctx.shadowBlur = 0;
            ctx.fillStyle =
              db > 0 ? '#FFE4E6' : db > SUPPRESS_THRESHOLD_DB ? '#FEF9C3' : '#E0F9FF';
            ctx.fillRect(bx, barTopY, barW, 2);
            ctx.restore();
          }

          // Glowing FFT Envelope Curve
          ctx.save();
          ctx.strokeStyle =
            hottestDb > 0 ? '#FB7185' : hottestDb > SUPPRESS_THRESHOLD_DB ? '#F6E29C' : '#34D399';
          ctx.shadowColor = hottestDb > 0 ? '#EF4444' : '#00E6FF';
          ctx.shadowBlur = 11;
          ctx.lineWidth = 2.1;
          ctx.beginPath();
          for (let i = 0; i < BIN_COUNT; i += 1) {
            const x = padL + (i / (BIN_COUNT - 1)) * plotW;
            const y = dbToY(binDbs[i]);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
          ctx.restore();

          // Pulsing Undesired Resonance Peaks with Aura & Frequency Callout
          for (const peak of peaksRef.current) {
            const centerHz = peakCenterAt(peak, sim.elapsedSec);
            const px = padL + freqHzToNorm(centerHz) * plotW;
            const py = dbToY(peak.currentDb);
            const isDanger = peak.currentDb >= -2;
            const pulseWave = 0.5 + 0.5 * Math.sin(sim.elapsedSec * 9.5 + peak.id);
            const ringR = 9 + pulseWave * 6;
            const peakColor = peak.isHarmonicChild
              ? '#E879F9'
              : isDanger
                ? '#EF4444'
                : '#F59E0B';

            ctx.save();
            // Outer pulsing aura
            const aura = ctx.createRadialGradient(px, py, 2, px, py, ringR * 2.1);
            aura.addColorStop(
              0,
              peak.isHarmonicChild
                ? 'rgba(232, 121, 249, 0.5)'
                : isDanger
                  ? 'rgba(239, 68, 68, 0.55)'
                  : 'rgba(245, 158, 11, 0.45)',
            );
            aura.addColorStop(1, 'rgba(11, 18, 32, 0)');
            ctx.fillStyle = aura;
            ctx.beginPath();
            ctx.arc(px, py, ringR * 2.1, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = peakColor;
            ctx.shadowColor = peakColor;
            ctx.shadowBlur = 12;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(px, py, ringR, 0, Math.PI * 2);
            ctx.stroke();

            // Cascade countdown warning arc for Lv 4 & 5 fundamentals
            if (!peak.cascadeSpawned && peak.cascadeTimerSec > 0) {
              const frac = clamp(peak.cascadeTimerSec / 5.2, 0, 1);
              ctx.strokeStyle = '#F43F5E';
              ctx.lineWidth = 2.6;
              ctx.beginPath();
              ctx.arc(px, py, ringR + 4.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
              ctx.stroke();
            }

            ctx.fillStyle = peakColor;
            ctx.beginPath();
            ctx.arc(px, py, 4, 0, Math.PI * 2);
            ctx.fill();

            // Peak frequency callout badge
            ctx.shadowBlur = 0;
            ctx.font = '700 8.5px JetBrains Mono, monospace';
            ctx.textAlign = 'center';
            ctx.fillStyle = '#FFF2B8';
            ctx.fillText(formatHz(centerHz), px, Math.max(padT + 10, py - ringR - 5));
            ctx.restore();
          }

          // Pro-Q Shaded Notch Attenuation Fill + Glowing Notch Curve
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(padL, zeroY);
          for (let i = 0; i < BIN_COUNT; i += 1) {
            const u = i / (BIN_COUNT - 1);
            const f = normToFreqHz(u);
            const g = computeNotchMagSq(f, currentNotchHz, sim.qFactor);
            const filterDb = 10 * Math.log10(Math.max(1e-5, g));
            const x = padL + u * plotW;
            const y = dbToY(filterDb);
            ctx.lineTo(x, y);
          }
          ctx.lineTo(padL + plotW, zeroY);
          ctx.closePath();
          ctx.fillStyle = 'rgba(212, 175, 55, 0.14)';
          ctx.fill();

          ctx.strokeStyle = 'rgba(212, 175, 55, 0.38)';
          ctx.shadowColor = '#D4AF37';
          ctx.shadowBlur = 12;
          ctx.lineWidth = 5;
          ctx.beginPath();
          for (let i = 0; i < BIN_COUNT; i += 1) {
            const u = i / (BIN_COUNT - 1);
            const f = normToFreqHz(u);
            const g = computeNotchMagSq(f, currentNotchHz, sim.qFactor);
            const filterDb = 10 * Math.log10(Math.max(1e-5, g));
            const x = padL + u * plotW;
            const y = dbToY(filterDb);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();

          ctx.strokeStyle = '#F6E29C';
          ctx.lineWidth = 2.2;
          ctx.stroke();
          ctx.restore();

          // FabFilter Pro-Q Golden Circular Draggable Notch Handle + Crosshair
          const crosshairX = padL + sim.notchNorm * plotW;
          const handleY = dbToY(-18);
          ctx.save();
          ctx.strokeStyle = 'rgba(0, 230, 255, 0.72)';
          ctx.lineWidth = 1.4;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(crosshairX, padT);
          ctx.lineTo(crosshairX, padT + plotH);
          ctx.stroke();
          ctx.setLineDash([]);

          // Outer golden handle halo
          const handleR = dragPointerRef.current !== null ? 14 : 11.5;
          ctx.fillStyle = 'rgba(212, 175, 55, 0.25)';
          ctx.beginPath();
          ctx.arc(crosshairX, handleY, handleR + 5, 0, Math.PI * 2);
          ctx.fill();

          // Golden metallic ring handle
          const knobGrad = ctx.createRadialGradient(
            crosshairX - 3,
            handleY - 3,
            1,
            crosshairX,
            handleY,
            handleR,
          );
          knobGrad.addColorStop(0, '#FFFBEB');
          knobGrad.addColorStop(0.45, '#F6E29C');
          knobGrad.addColorStop(1, '#B45309');
          ctx.fillStyle = knobGrad;
          ctx.shadowColor = '#D4AF37';
          ctx.shadowBlur = 14;
          ctx.beginPath();
          ctx.arc(crosshairX, handleY, handleR, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 1.4;
          ctx.stroke();
          ctx.shadowBlur = 0;

          // Inner cyan precision dot + frequency tag
          ctx.fillStyle = '#0B1220';
          ctx.beginPath();
          ctx.arc(crosshairX, handleY, 4.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#00E6FF';
          ctx.beginPath();
          ctx.arc(crosshairX, handleY, 2.2, 0, Math.PI * 2);
          ctx.fill();

          ctx.font = '800 9px JetBrains Mono, monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#F6E29C';
          ctx.fillText(
            `${formatHz(currentNotchHz)} · Q${sim.qFactor.toFixed(1)}`,
            clamp(crosshairX, padL + 46, padL + plotW - 46),
            padT + 10,
          );
          ctx.restore();

          // Laser Zap Beams
          for (const laser of lasersRef.current) {
            const alpha = Math.max(0, 1 - laser.life / laser.maxLife);
            ctx.save();
            ctx.globalAlpha = alpha;
            if (laser.isBomb) {
              ctx.fillStyle = 'rgba(168, 85, 247, 0.45)';
              ctx.fillRect(padL, padT, plotW, plotH);
            } else {
              ctx.strokeStyle = laser.hit ? '#F6E29C' : '#38BDF8';
              ctx.lineWidth = laser.hit ? 7 : 4;
              ctx.shadowColor = laser.hit ? '#D4AF37' : '#00E6FF';
              ctx.shadowBlur = 16;
              ctx.beginPath();
              ctx.moveTo(laser.x, padT);
              ctx.lineTo(laser.x, padT + plotH);
              ctx.stroke();
            }
            ctx.restore();
          }

          // Shimmering Dissolution Rings & Implosion FX on eliminated peaks
          for (const imp of implosionsRef.current) {
            const progress = clamp(imp.life / imp.maxLife, 0, 1);
            const alpha = 1 - progress;
            const implodingR = Math.max(2, imp.maxRadius * (1 - progress * 0.92));
            const shockR = 6 + progress * imp.maxRadius * 1.25;
            const outerShimmerR = 10 + progress * imp.maxRadius * 1.65;

            ctx.save();
            ctx.globalAlpha = alpha;

            // Contracting chrome-white implosion ring
            ctx.strokeStyle = '#F8FAFC';
            ctx.shadowColor = imp.color;
            ctx.shadowBlur = 18;
            ctx.lineWidth = 3.2 * (1 - progress * 0.55);
            ctx.beginPath();
            ctx.arc(imp.x, imp.y, implodingR, 0, Math.PI * 2);
            ctx.stroke();

            // Primary expanding shockwave ring
            ctx.strokeStyle = imp.color;
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.arc(imp.x, imp.y, shockR, 0, Math.PI * 2);
            ctx.stroke();

            // Shimmering segmented champagne-gold & cyan dissolution arcs
            const spin = progress * Math.PI * 1.6;
            ctx.lineWidth = 1.6;
            ctx.strokeStyle = '#F6E29C';
            ctx.shadowColor = '#D4AF37';
            ctx.shadowBlur = 12;
            for (let arcIdx = 0; arcIdx < 4; arcIdx += 1) {
              const startA = spin + (arcIdx * Math.PI) / 2;
              ctx.beginPath();
              ctx.arc(imp.x, imp.y, outerShimmerR, startA, startA + 0.52);
              ctx.stroke();
            }

            // Bright volumetric core flash + diamond glint cross
            if (progress < 0.42) {
              const coreScale = 1 - progress / 0.42;
              ctx.fillStyle = '#FFFFFF';
              ctx.shadowColor = '#00E6FF';
              ctx.shadowBlur = 18;
              ctx.beginPath();
              ctx.arc(imp.x, imp.y, coreScale * 12, 0, Math.PI * 2);
              ctx.fill();

              const rayLen = coreScale * 22;
              ctx.strokeStyle = 'rgba(246, 226, 156, 0.92)';
              ctx.lineWidth = 1.4;
              ctx.beginPath();
              ctx.moveTo(imp.x - rayLen, imp.y);
              ctx.lineTo(imp.x + rayLen, imp.y);
              ctx.moveTo(imp.x, imp.y - rayLen);
              ctx.lineTo(imp.x, imp.y + rayLen);
              ctx.stroke();
            }
            ctx.restore();
          }

          // Flash Spark Particles
          for (const p of particlesRef.current) {
            const alpha = Math.max(0, 1 - p.life / p.maxLife);
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.fillStyle = p.color;
            ctx.shadowColor = p.color;
            ctx.shadowBlur = 8;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          // Studio glass sheen + brushed chrome-cyan & gold inner double rim
          const sheen = ctx.createLinearGradient(0, 0, width * 0.85, height);
          sheen.addColorStop(0, 'rgba(226, 244, 255, 0.09)');
          sheen.addColorStop(0.28, 'rgba(255, 255, 255, 0.015)');
          sheen.addColorStop(0.32, 'rgba(255, 255, 255, 0)');
          sheen.addColorStop(1, 'rgba(0, 0, 0, 0.26)');
          ctx.fillStyle = sheen;
          ctx.fillRect(0, 0, width, height);

          ctx.strokeStyle = 'rgba(0, 230, 255, 0.42)';
          ctx.lineWidth = 2;
          ctx.strokeRect(1, 1, width - 2, height - 2);
          ctx.strokeStyle = 'rgba(226, 232, 240, 0.18)';
          ctx.lineWidth = 1;
          ctx.strokeRect(3.5, 3.5, width - 7, height - 7);

          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [completeCurrentLevel, handleTriggerQBomb, handleZap, spawnImplosionParticles]);

  const headroomTone =
    headroomPct > 55 ? 'var(--level-1)' : headroomPct > 25 ? 'var(--amber-bright)' : 'var(--danger)';
  const levelProgressPct = clamp((clearedInLevel / levelDef.totalToClear) * 100, 0, 100);

  const hudTop = (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        flexWrap: 'wrap',
        width: '100%',
        padding: '6px 10px',
        borderRadius: 12,
        background:
          'linear-gradient(180deg, rgba(24, 38, 56, 0.9) 0%, rgba(10, 17, 30, 0.94) 100%)',
        border: '1px solid rgba(203, 213, 225, 0.34)',
        boxShadow:
          '0 6px 18px rgba(2, 6, 14, 0.45), inset 0 1px 0 rgba(226, 244, 255, 0.2), inset 0 -1px 0 rgba(0, 230, 255, 0.16)',
        backdropFilter: 'blur(12px)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <span className="badge badge-cyan mono" style={{ fontSize: '0.72rem' }}>
          LV {levelNum}/{LEVELS.length} · {clearedInLevel}/{levelDef.totalToClear} FISCHI
        </span>
        <span className="badge badge-amber mono" style={{ fontSize: '0.72rem' }}>
          SCORE {score}
        </span>
        <span className="badge mono" style={{ fontSize: '0.72rem', color: headroomTone }}>
          HEADROOM {headroomPct}%
        </span>
        <span className="badge badge-cyan mono" style={{ fontSize: '0.72rem' }}>
          {formatHz(notchHz)} · {activePeakCount} ATTIVI
        </span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div
          style={{
            width: 52,
            height: 6,
            borderRadius: 999,
            background: 'rgba(15, 23, 42, 0.9)',
            overflow: 'hidden',
            border: '1px solid rgba(148, 163, 184, 0.25)',
          }}
          aria-hidden="true"
        >
          <div
            style={{
              width: `${levelProgressPct}%`,
              height: '100%',
              background: 'linear-gradient(90deg, #00E6FF, #D4AF37)',
            }}
          />
        </div>
        <button
          type="button"
          className={`btn ${audioActive ? 'btn-primary' : 'btn-ghost'}`}
          onClick={() => setLocalAudioOn((prev) => !prev)}
          aria-pressed={audioActive}
          aria-label="Attiva o disattiva musica e SFX"
          style={{ minHeight: 30, padding: '3px 9px', fontSize: '0.72rem' }}
        >
          {audioActive ? <Volume2 size={14} /> : <VolumeX size={14} />}
          <span>{globalMuted ? 'MUTO' : 'AUDIO'}</span>
        </button>
      </div>
    </div>
  );

  const proQControls = (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        padding: '10px 12px',
        borderRadius: 14,
        background:
          'repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.015) 0px, rgba(255, 255, 255, 0.015) 1px, transparent 1px, transparent 4px), linear-gradient(180deg, rgba(30, 44, 62, 0.96) 0%, rgba(11, 18, 32, 0.98) 100%)',
        border: '1.5px solid rgba(203, 213, 225, 0.38)',
        boxShadow:
          '0 12px 28px rgba(2, 6, 14, 0.62), inset 0 1px 0 rgba(248, 250, 252, 0.24), inset 0 0 0 2px rgba(0, 230, 255, 0.12)',
      }}
    >
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: levelDef.roomStorm
            ? 'auto minmax(0, 1fr) minmax(92px, auto)'
            : 'auto minmax(0, 1fr)',
          gap: 10,
          alignItems: 'center',
        }}
      >
        <RotaryKnob
          label="Q-FACTOR"
          value={qFactor}
          min={2}
          max={18}
          step={0.5}
          defaultValue={7.5}
          accent="gold"
          size={62}
          formatValue={(v) => `Q ${v.toFixed(1)}`}
          onChange={(next) => setQFactor(next)}
        />

        <button
          type="button"
          onClick={handleZap}
          disabled={paused || Boolean(levelBanner)}
          className="mono"
          style={{
            height: '100%',
            minHeight: 88,
            borderRadius: 12,
            border: '2px solid rgba(212, 175, 55, 0.85)',
            background:
              'linear-gradient(180deg, rgba(245, 158, 11, 0.34), rgba(180, 83, 9, 0.52))',
            color: '#FEF3C7',
            boxShadow:
              '0 0 22px rgba(245, 158, 11, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.22)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 4,
            fontWeight: 900,
            fontSize: '0.92rem',
            letterSpacing: '0.07em',
            cursor: 'pointer',
            touchAction: 'manipulation',
          }}
        >
          <Zap size={22} color="#FDE047" />
          <span>ZAP NOTCH</span>
          <span style={{ fontSize: '0.66rem', color: '#FDE68A' }}>
            {formatHz(notchHz)}
          </span>
        </button>

        {levelDef.roomStorm && (
          <button
            type="button"
            onClick={handleTriggerQBomb}
            disabled={paused || Boolean(levelBanner)}
            className="mono"
            style={{
              height: '100%',
              minHeight: 88,
              padding: '8px 12px',
              borderRadius: 12,
              border:
                bombChargePct >= 100
                  ? '2px solid #A855F7'
                  : '1.5px solid rgba(148, 163, 184, 0.36)',
              background:
                bombChargePct >= 100
                  ? 'linear-gradient(180deg, rgba(168, 85, 247, 0.55), rgba(88, 28, 135, 0.82))'
                  : 'rgba(15, 23, 42, 0.85)',
              color: bombChargePct >= 100 ? '#FAF5FF' : '#94A3B8',
              boxShadow:
                bombChargePct >= 100 ? '0 0 20px rgba(168, 85, 247, 0.48)' : 'none',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 4,
              fontWeight: 800,
              fontSize: '0.78rem',
              cursor: 'pointer',
              touchAction: 'manipulation',
            }}
          >
            <Bomb size={19} />
            <span>Q-BOMB</span>
            <span style={{ fontSize: '0.65rem' }}>{bombChargePct}%</span>
          </button>
        )}
      </div>

      <div
        className="mono"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          fontSize: '0.72rem',
          color: headroomPct > 35 ? '#86EFAC' : '#FDE68A',
        }}
      >
        <ShieldCheck size={14} style={{ flexShrink: 0 }} />
        <span>{statusMsg}</span>
      </div>
    </div>
  );

  return (
    <ArcadeStage
      title="Notch Hunter"
      subtitle={`Analizzatore Spettrale Pro-Q · ${levelDef.subtitle}`}
      tutorialHint="Tocca o trascina la maniglia oro sullo spettro per centrare i picchi rossi, regola Q-Factor e premi ZAP!"
      paused={paused}
      onTogglePause={() => setPaused((p) => !p)}
      onRestart={handleReset}
      hudTop={hudTop}
      overlayControls={proQControls}
    >
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          minHeight: 242,
          padding: 9,
          borderRadius: 14,
          background:
            'repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.02) 0px, rgba(255, 255, 255, 0.02) 1px, transparent 1px, transparent 3px), linear-gradient(150deg, #33465D 0%, #192638 48%, #0A111D 100%)',
          border: '1.5px solid rgba(203, 213, 225, 0.46)',
          boxShadow:
            'inset 0 1px 0 rgba(248, 250, 252, 0.3), inset 0 0 0 2px rgba(0, 230, 255, 0.18), 0 14px 32px rgba(0, 0, 0, 0.62)',
          display: 'flex',
          flexDirection: 'column',
          boxSizing: 'border-box',
        }}
      >
        <div
          className="mono"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '0.65rem',
            fontWeight: 800,
            letterSpacing: '0.07em',
            color: '#CBD5E1',
            padding: '0 6px 5px',
            borderBottom: '1px solid rgba(0, 230, 255, 0.22)',
            marginBottom: 6,
          }}
        >
          <span
            style={{
              fontFamily: "'Cinzel', 'Didot', Georgia, serif",
              color: '#E2E8F0',
              letterSpacing: '0.1em',
              textShadow: '0 0 10px rgba(0, 230, 255, 0.28)',
            }}
          >
            PRO-Q · NOISE SUPPRESSION
          </span>
          <span style={{ color: '#F6E29C' }}>
            200 Hz – 8 kHz · Q{qFactor.toFixed(1)}
          </span>
        </div>

        <div
          ref={containerRef}
          style={{
            position: 'relative',
            flex: '1 1 auto',
            width: '100%',
            minHeight: 208,
            borderRadius: 10,
            background: '#050811',
            border: '1.5px solid rgba(0, 230, 255, 0.34)',
            boxShadow:
              'inset 0 0 24px rgba(0, 0, 0, 0.92), 0 0 14px rgba(0, 230, 255, 0.12)',
            overflow: 'hidden',
          }}
        >
        <canvas
          ref={canvasRef}
          style={{
            display: 'block',
            width: '100%',
            height: '100%',
            touchAction: 'none',
            cursor: isDraggingFilter ? 'grabbing' : 'crosshair',
          }}
          onPointerDown={(e) => {
            if (simRef.current.pausedForLevelModal || simRef.current.paused) return;
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            dragPointerRef.current = e.pointerId;
            setIsDraggingFilter(true);
            setNotchFromClientX(e.clientX);
          }}
          onPointerMove={(e) => {
            if (dragPointerRef.current !== e.pointerId) return;
            e.preventDefault();
            setNotchFromClientX(e.clientX);
          }}
          onPointerUp={(e) => {
            if (dragPointerRef.current !== e.pointerId) return;
            dragPointerRef.current = null;
            setIsDraggingFilter(false);
          }}
          onPointerCancel={(e) => {
            if (dragPointerRef.current !== e.pointerId) return;
            dragPointerRef.current = null;
            setIsDraggingFilter(false);
          }}
        />

        {paused && !levelBanner && (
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
            <span
              className="mono"
              style={{
                fontSize: '1.08rem',
                fontWeight: 900,
                color: '#F6E29C',
                letterSpacing: '0.1em',
              }}
            >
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

        {levelBanner && (
          <div
            style={{
              position: 'absolute',
              inset: 10,
              borderRadius: 10,
              background: 'rgba(5, 10, 18, 0.92)',
              border: '1.5px solid rgba(0, 230, 255, 0.75)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              padding: 14,
              textAlign: 'center',
              backdropFilter: 'blur(5px)',
            }}
          >
            <div className="row" style={{ color: '#00E6FF', fontWeight: 800, fontSize: '1.05rem' }}>
              {levelBanner.isVictory ? <Trophy size={20} /> : <Sparkles size={20} />}
              <span>
                {levelBanner.isVictory
                  ? 'ROOM STORM DOMINATA!'
                  : `LIVELLO ${levelBanner.completedLevel}/5 COMPLETATO!`}
              </span>
            </div>
            <div className="mono" style={{ fontSize: '0.8rem', color: '#CBD5E1' }}>
              SCORE TOTALE {score} PT · HEADROOM {headroomPct}%
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleNextLevel}
              style={{ minHeight: 44, padding: '8px 18px', fontWeight: 700 }}
            >
              <span>
                {levelBanner.isVictory
                  ? 'NUOVA PARTITA'
                  : `LIVELLO ${levelBanner.completedLevel + 1}`}
              </span>
              <ChevronRight size={17} />
            </button>
          </div>
        )}
        </div>
      </div>
    </ArcadeStage>
  );
}
