import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronRight,
  Radio,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ArcadeStage } from '../../components/ArcadeStage';
import { VirtualJoypad, type JoypadState } from '../../components/VirtualJoypad';
import { pollPrimaryGamepad } from '../../hooks/useGamepad';
import { ChiptuneSynth } from '../../utils/chiptune';
import { isGlobalAudioMuted, subscribeGlobalAudioMuted } from '../../utils/audioSettings';

type WaveSourceKind = 'voice' | 'noise' | 'engine' | 'boss';
type EverydayNoiseKind = 'traffic' | 'keyboard' | 'paper' | 'coffee' | 'siren';

const NOISE_KINDS: readonly EverydayNoiseKind[] = [
  'traffic',
  'keyboard',
  'paper',
  'coffee',
  'siren',
];

function randomNoiseKind(): EverydayNoiseKind {
  return NOISE_KINDS[Math.floor(Math.random() * NOISE_KINDS.length)];
}

interface LevelDef {
  level: number;
  title: string;
  subtitle: string;
  targetResolved: number;
  spawnIntervalSec: number;
  baseSpeed: number;
  oppositePairs: boolean;
  orbiting: boolean;
  carCabinNoise: boolean;
  isBoss: boolean;
}

interface IncomingWave {
  id: number;
  kind: WaveSourceKind;
  noiseKind?: EverydayNoiseKind;
  angle: number;
  angVel: number;
  dist: number;
  speed: number;
  hp: number;
  maxHp: number;
  resolved: boolean;
}

interface NullPulse {
  angle: number;
  dist: number;
  life: number;
  maxLife: number;
}

interface ShockRing {
  angle: number;
  dist: number;
  life: number;
  maxLife: number;
  color: string;
}

interface CancelParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

interface FloatingTag {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
}

const LEVELS: readonly LevelDef[] = [
  {
    level: 1,
    title: 'Studio',
    subtitle: 'Cattura VOX (cyan) nel lobo e cancella EMI (rosso) con NULL.',
    targetResolved: 6,
    spawnIntervalSec: 1.55,
    baseSpeed: 36,
    oppositePairs: false,
    orbiting: false,
    carCabinNoise: false,
    isBoss: false,
  },
  {
    level: 2,
    title: 'Disturbi Opposti',
    subtitle: 'Coppie EMI contrapposte a 180°: ruota rapido e colpisci!',
    targetResolved: 8,
    spawnIntervalSec: 1.8,
    baseSpeed: 38,
    oppositePairs: true,
    orbiting: false,
    carCabinNoise: false,
    isBoss: false,
  },
  {
    level: 3,
    title: 'Sorgenti Orbitanti',
    subtitle: 'Le onde orbitano mentre avanzano: anticipa la traiettoria!',
    targetResolved: 9,
    spawnIntervalSec: 1.4,
    baseSpeed: 35,
    oppositePairs: false,
    orbiting: true,
    carCabinNoise: false,
    isBoss: false,
  },
  {
    level: 4,
    title: 'Abitacolo Auto',
    subtitle: 'Rumore motore costante (ENG) + interferenze stradali!',
    targetResolved: 10,
    spawnIntervalSec: 1.35,
    baseSpeed: 42,
    oppositePairs: false,
    orbiting: true,
    carCabinNoise: true,
    isBoss: false,
  },
  {
    level: 5,
    title: 'Siren Boss',
    subtitle: 'Onda rossa gigante multi-colpo: colpiscila ripetutamente con NULL!',
    targetResolved: 1,
    spawnIntervalSec: 2.1,
    baseSpeed: 40,
    oppositePairs: false,
    orbiting: true,
    carCabinNoise: false,
    isBoss: true,
  },
];

const ARRAY_RADIUS = 23;
const MAX_DIST = 158;
const BOSS_MAX_HP = 7;
const TILT_Y = 0.68;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function normalizeAngleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function getRadarGeometry(width: number, height: number): {
  cx: number;
  cy: number;
  scale: number;
} {
  const cx = width * 0.5;
  const cy = height * 0.52;
  const scaleX = (width - 28) / (MAX_DIST * 2);
  const scaleY = (height - 34) / (MAX_DIST * 2 * TILT_Y);
  const scale = Math.max(0.62, Math.min(scaleX, scaleY));
  return { cx, cy, scale };
}

function radarToScreen(
  angle: number,
  dist: number,
  cx: number,
  cy: number,
  scale: number,
): { x: number; y: number } {
  return {
    x: cx + Math.cos(angle) * dist * scale,
    y: cy + Math.sin(angle) * dist * scale * TILT_Y,
  };
}

/** Expressive speaking profile face in cyan/silver with animated mouth & 3 sound arcs. */
function drawVoiceProfileIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  time: number,
  seed: number,
): void {
  ctx.save();
  ctx.translate(x, y);

  const medGrad = ctx.createRadialGradient(-2, -3, 1.5, 0, 0, 12);
  medGrad.addColorStop(0, '#172434');
  medGrad.addColorStop(0.7, '#0B1220');
  medGrad.addColorStop(1, '#083344');
  ctx.beginPath();
  ctx.arc(0, 0, 11.5, 0, Math.PI * 2);
  ctx.fillStyle = medGrad;
  ctx.shadowColor = '#00E6FF';
  ctx.shadowBlur = 11;
  ctx.fill();
  ctx.strokeStyle = '#00E6FF';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.shadowBlur = 0;

  const talkPhase = 0.5 + 0.5 * Math.sin(time * 12 + seed * 1.7);
  const mouthOpen = 0.8 + talkPhase * 2.1;

  const skinGrad = ctx.createLinearGradient(-7, -7, 3, 7);
  skinGrad.addColorStop(0, '#E2E8F0');
  skinGrad.addColorStop(0.6, '#7DD3FC');
  skinGrad.addColorStop(1, '#0891B2');
  ctx.fillStyle = skinGrad;
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 0.8;

  ctx.beginPath();
  ctx.moveTo(-6.2, 7.2);
  ctx.lineTo(-6.8, 1.5);
  ctx.quadraticCurveTo(-7.6, -5.5, -2.5, -7.2);
  ctx.quadraticCurveTo(1.8, -7.6, 2.6, -3.6);
  ctx.lineTo(4.4, -0.8);
  ctx.lineTo(2.5, -0.2);
  ctx.lineTo(2.7, 1.2 - mouthOpen * 0.45);
  ctx.lineTo(0.8, 1.4);
  ctx.lineTo(2.6, 1.8 + mouthOpen * 0.55);
  ctx.lineTo(2.2, 4.1);
  ctx.lineTo(0.2, 4.8);
  ctx.lineTo(-0.4, 7.2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#0B1220';
  ctx.beginPath();
  ctx.arc(0.4, -3.2, 0.85, 0, Math.PI * 2);
  ctx.fill();

  for (let i = 0; i < 3; i += 1) {
    const r = 3.2 + i * 2.3;
    const pulse = 0.45 + 0.55 * Math.sin(time * 10 - i * 0.9 + seed);
    ctx.strokeStyle = `rgba(0, 230, 255, ${0.45 + pulse * 0.55})`;
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.arc(2.5, 1.4, r, -0.52, 0.52);
    ctx.stroke();
  }

  ctx.restore();
}

/** Realistic everyday noise source icon inside a luminous red/amber medallion. */
function drawNoiseMedallionIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  noiseKind: EverydayNoiseKind,
  isEngine: boolean,
  time: number,
  seed: number,
): void {
  ctx.save();
  ctx.translate(x, y);

  const medGrad = ctx.createRadialGradient(-2, -3, 1.5, 0, 0, 12);
  medGrad.addColorStop(0, isEngine ? '#431407' : '#3B0A14');
  medGrad.addColorStop(0.65, '#172434');
  medGrad.addColorStop(1, '#0B1220');
  ctx.beginPath();
  ctx.arc(0, 0, 11.5, 0, Math.PI * 2);
  ctx.fillStyle = medGrad;
  ctx.shadowColor = isEngine ? '#F59E0B' : '#EF4444';
  ctx.shadowBlur = 11;
  ctx.fill();
  ctx.strokeStyle = isEngine ? '#F59E0B' : '#F43F5E';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.shadowBlur = 0;

  if (noiseKind === 'traffic') {
    const vib = Math.sin(time * 24 + seed) * 0.4;
    ctx.translate(0, vib);
    ctx.fillStyle = '#E2E8F0';
    ctx.beginPath();
    ctx.roundRect(-6.5, -1.5, 13, 5.2, 1.6);
    ctx.fill();
    ctx.fillStyle = '#94A3B8';
    ctx.beginPath();
    ctx.moveTo(-4.4, -1.5);
    ctx.lineTo(-2.8, -5.0);
    ctx.lineTo(2.8, -5.0);
    ctx.lineTo(4.4, -1.5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#0B1220';
    ctx.fillRect(-2.4, -4.1, 4.8, 2.1);
    ctx.fillRect(-5.4, 3.3, 2.6, 2.2);
    ctx.fillRect(2.8, 3.3, 2.6, 2.2);
    ctx.fillStyle = '#FDE047';
    ctx.beginPath();
    ctx.arc(-4.6, 1.1, 1.25, 0, Math.PI * 2);
    ctx.arc(4.6, 1.1, 1.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#FB7185';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, -5.2, 2.6, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, -5.2, 4.5, Math.PI * 1.18, Math.PI * 1.82);
    ctx.stroke();
  } else if (noiseKind === 'keyboard') {
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(-7.5, -4.5, 15, 9, 1.6);
    ctx.fill();
    ctx.stroke();

    for (let row = 0; row < 2; row += 1) {
      for (let col = 0; col < 4; col += 1) {
        const bounce =
          Math.max(0, Math.sin(time * 16 + col * 1.9 + row * 2.4 + seed)) * 1.4;
        ctx.fillStyle = (row + col) % 2 === 0 ? '#E2E8F0' : '#FDE68A';
        ctx.fillRect(-5.8 + col * 3.1, -2.8 + row * 3.1 - bounce, 2.3, 2.1);
      }
    }
    ctx.fillStyle = '#F59E0B';
    ctx.fillRect(-4.2, 2.7, 8.4, 1.2);
  } else if (noiseKind === 'paper') {
    ctx.fillStyle = '#E2E8F0';
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-5.5, -5.8);
    ctx.lineTo(0.8, -6.8);
    ctx.lineTo(6.4, -3.4);
    ctx.lineTo(4.6, 1.5);
    ctx.lineTo(6.0, 5.4);
    ctx.lineTo(-0.5, 6.6);
    ctx.lineTo(-6.2, 4.2);
    ctx.lineTo(-4.4, -0.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(100, 116, 139, 0.45)';
    ctx.beginPath();
    ctx.moveTo(-5.5, -5.8);
    ctx.lineTo(0.2, -0.5);
    ctx.lineTo(-4.4, -0.8);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = 'rgba(51, 65, 85, 0.38)';
    ctx.beginPath();
    ctx.moveTo(0.2, -0.5);
    ctx.lineTo(6.4, -3.4);
    ctx.lineTo(4.6, 1.5);
    ctx.lineTo(-0.5, 6.6);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(-5.5, -5.8);
    ctx.lineTo(0.2, -0.5);
    ctx.lineTo(6.0, 5.4);
    ctx.moveTo(0.8, -6.8);
    ctx.lineTo(0.2, -0.5);
    ctx.lineTo(-6.2, 4.2);
    ctx.stroke();
  } else if (noiseKind === 'coffee') {
    const vibX = Math.sin(time * 32 + seed) * 0.6;
    ctx.translate(vibX, 0);
    ctx.fillStyle = '#94A3B8';
    ctx.fillRect(-6.2, 5.2, 12.4, 1.6);
    ctx.fillStyle = '#E2E8F0';
    ctx.beginPath();
    ctx.moveTo(-5, -0.8);
    ctx.lineTo(3.8, -0.8);
    ctx.lineTo(2.8, 5.0);
    ctx.lineTo(-4.0, 5.0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#92400E';
    ctx.fillRect(-4.6, -0.8, 8, 1.5);
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(4.0, 1.8, 2.2, -Math.PI / 2, Math.PI / 2);
    ctx.stroke();
    ctx.strokeStyle = '#FDE68A';
    ctx.lineWidth = 1.05;
    for (const sx of [-2.4, 0.8]) {
      const sway = Math.sin(time * 7 + sx + seed) * 1.1;
      ctx.beginPath();
      ctx.moveTo(sx, -2.2);
      ctx.quadraticCurveTo(sx + sway, -4.3, sx - sway * 0.7, -6.8);
      ctx.stroke();
    }
  } else {
    const swing = Math.sin(time * 22 + seed) * 0.22;
    ctx.save();
    ctx.rotate(swing);
    ctx.fillStyle = '#FDE047';
    ctx.beginPath();
    ctx.arc(0, -5.6, 1.2, 0, Math.PI * 2);
    ctx.fill();
    const bellGrad = ctx.createLinearGradient(-5, -5, 5, 4);
    bellGrad.addColorStop(0, '#FEF08A');
    bellGrad.addColorStop(0.55, '#F59E0B');
    bellGrad.addColorStop(1, '#B45309');
    ctx.fillStyle = bellGrad;
    ctx.beginPath();
    ctx.moveTo(0, -5.2);
    ctx.quadraticCurveTo(4.2, -4.6, 4.5, 1.2);
    ctx.lineTo(6.0, 3.6);
    ctx.lineTo(-6.0, 3.6);
    ctx.lineTo(-4.5, 1.2);
    ctx.quadraticCurveTo(-4.2, -4.6, 0, -5.2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#FEF9C3';
    ctx.lineWidth = 0.75;
    ctx.stroke();
    ctx.fillStyle = '#EF4444';
    ctx.beginPath();
    ctx.arc(0, 4.8, 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = '#FCA5A5';
    ctx.lineWidth = 1.1;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(
        dir * 4.8,
        -0.5,
        3.4,
        dir > 0 ? -0.65 : Math.PI - 0.65,
        dir > 0 ? 0.65 : Math.PI + 0.65,
      );
      ctx.stroke();
    }
  }

  ctx.restore();
}

export function BeamformerDefenderGame() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef<{ width: number; height: number }>({ width: 520, height: 312 });
  const synthRef = useRef<ChiptuneSynth | null>(null);

  const dragStateRef = useRef<{
    pointerId: number | null;
    startX: number;
    startY: number;
    movedPx: number;
    startedAt: number;
  }>({
    pointerId: null,
    startX: 0,
    startY: 0,
    movedPx: 0,
    startedAt: 0,
  });

  const joypadRef = useRef<JoypadState>({
    up: false,
    down: false,
    left: false,
    right: false,
    x: 0,
    y: 0,
    actionA: false,
    actionB: false,
  });

  const prevGamepadBtnRef = useRef<{ a: boolean; b: boolean; pause: boolean }>({
    a: false,
    b: false,
    pause: false,
  });

  const [paused, setPaused] = useState<boolean>(false);
  const [localAudioOn, setLocalAudioOn] = useState<boolean>(true);
  const [globalMuted, setGlobalMuted] = useState<boolean>(() => isGlobalAudioMuted());
  const audioActive = localAudioOn && !globalMuted;

  const simRef = useRef({
    score: 0,
    levelIdx: 0,
    levelProgress: 0,
    integrity: 5,
    voicesCaptured: 0,
    noisesNulled: 0,
    beamAngle: -Math.PI / 2,
    sweepAngle: 0,
    wideMode: false,
    gameOver: false,
    paused: false,
    pausedForModal: false,
    spawnTimer: 0.7,
    engineTimer: 2.2,
    nextId: 1,
    waves: [] as IncomingWave[],
    pulses: [] as NullPulse[],
    shockRings: [] as ShockRing[],
    particles: [] as CancelParticle[],
    tags: [] as FloatingTag[],
    totalTime: 0,
    bossHp: BOSS_MAX_HP,
  });

  simRef.current.paused = paused;

  const [hud, setHud] = useState({
    score: 0,
    levelIdx: 0,
    levelProgress: 0,
    integrity: 5,
    voicesCaptured: 0,
    noisesNulled: 0,
    wideMode: false,
    angleDeg: 270,
    gameOver: false,
    bossHp: BOSS_MAX_HP,
  });

  const [levelModal, setLevelModal] = useState<{
    completedLevel: number;
    isVictory: boolean;
  } | null>(null);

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
      const width = Math.max(280, Math.floor(rect.width));
      const height = Math.max(240, Math.floor(rect.height));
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

  const spawnCancelExplosion = useCallback((x: number, y: number, color: string, count = 20) => {
    const s = simRef.current;
    for (let i = 0; i < count; i += 1) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.3;
      const spd = 55 + Math.random() * 130;
      s.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0,
        maxLife: 0.48 + Math.random() * 0.22,
        color,
        size: 2 + Math.random() * 2.4,
      });
    }
  }, []);

  const startLevel = useCallback((lvlIdx: number, resetAll: boolean) => {
    const s = simRef.current;
    const lvl = LEVELS[lvlIdx];
    if (resetAll) {
      s.score = 0;
      s.integrity = 5;
      s.voicesCaptured = 0;
      s.noisesNulled = 0;
      s.beamAngle = -Math.PI / 2;
      s.wideMode = false;
    } else {
      s.integrity = Math.min(5, s.integrity + 1);
    }

    s.levelIdx = lvlIdx;
    s.levelProgress = 0;
    s.gameOver = false;
    s.pausedForModal = false;
    s.spawnTimer = 0.65;
    s.engineTimer = 1.6;
    s.waves = [];
    s.pulses = [];
    s.shockRings = [];
    s.particles = [];
    s.tags = [];
    s.bossHp = BOSS_MAX_HP;

    if (lvl.isBoss) {
      s.waves.push({
        id: s.nextId,
        kind: 'boss',
        angle: -Math.PI / 2,
        angVel: 0.48,
        dist: 132,
        speed: 8.5,
        hp: BOSS_MAX_HP,
        maxHp: BOSS_MAX_HP,
        resolved: false,
      });
      s.nextId += 1;
    }

    setLevelModal(null);
  }, []);

  const resetGame = useCallback(() => {
    setPaused(false);
    startLevel(0, true);
    synthRef.current?.playBlip(false);
  }, [startLevel]);

  const handleNextLevel = useCallback(() => {
    if (!levelModal) return;
    if (levelModal.isVictory) {
      startLevel(0, true);
    } else {
      startLevel(levelModal.completedLevel, false);
    }
    synthRef.current?.playBlip(true);
  }, [levelModal, startLevel]);

  const completeCurrentLevel = useCallback(() => {
    const s = simRef.current;
    s.pausedForModal = true;
    s.waves = [];
    s.score += 200 + s.levelIdx * 80;
    synthRef.current?.playLevelUp();
    setLevelModal({
      completedLevel: s.levelIdx + 1,
      isVictory: s.levelIdx + 1 >= LEVELS.length,
    });
  }, []);

  const handlePressNull = useCallback(() => {
    const s = simRef.current;
    if (s.gameOver || s.pausedForModal || s.paused) return;
    s.pulses.push({ angle: s.beamAngle, dist: 26, life: 0.42, maxLife: 0.42 });
    synthRef.current?.playShoot();

    const { width, height } = sizeRef.current;
    const { cx, cy, scale } = getRadarGeometry(width, height);
    const halfCone = s.wideMode ? 0.56 : 0.38;
    let hitAny = false;

    for (const w of s.waves) {
      if (w.resolved || w.kind === 'voice') continue;
      const diff = Math.abs(normalizeAngleDiff(w.angle, s.beamAngle));
      const hitThreshold = w.kind === 'boss' ? halfCone + 0.14 : halfCone;

      if (diff <= hitThreshold) {
        hitAny = true;
        const pos = radarToScreen(w.angle, w.dist, cx, cy, scale);

        if (w.kind === 'boss') {
          w.hp -= 1;
          s.bossHp = Math.max(0, w.hp);
          w.dist = Math.min(MAX_DIST - 16, w.dist + 18);
          w.angVel = (Math.random() < 0.5 ? -1 : 1) * (0.45 + Math.random() * 0.35);
          s.score += 180;
          s.noisesNulled += 1;
          s.shockRings.push({
            angle: w.angle,
            dist: w.dist,
            life: 0,
            maxLife: 0.52,
            color: '#FB7185',
          });
          spawnCancelExplosion(pos.x, pos.y, '#FB7185', 24);
          s.tags.push({ x: pos.x, y: pos.y - 14, text: 'SIREN HIT -1 HP', color: '#FBBF24', life: 0.85 });
          synthRef.current?.playPoint();

          if (w.hp <= 0) {
            w.resolved = true;
            s.levelProgress = 1;
            spawnCancelExplosion(pos.x, pos.y, '#00E6FF', 40);
            completeCurrentLevel();
            return;
          }
        } else {
          w.resolved = true;
          s.noisesNulled += 1;
          s.levelProgress += 1;
          const pts = w.kind === 'engine' ? 180 : 150;
          s.score += pts;
          s.shockRings.push({
            angle: w.angle,
            dist: w.dist,
            life: 0,
            maxLife: 0.45,
            color: w.kind === 'engine' ? '#FB923C' : '#F6E29C',
          });
          spawnCancelExplosion(pos.x, pos.y, w.kind === 'engine' ? '#FB923C' : '#F6E29C', 18);
          s.tags.push({
            x: pos.x,
            y: pos.y - 8,
            text: w.kind === 'engine' ? 'ENG NULL +180' : 'NULL +150',
            color: '#F6E29C',
            life: 0.9,
          });
          synthRef.current?.playPoint();
        }
      }
    }

    if (!hitAny) {
      const tip = radarToScreen(s.beamAngle, 82, cx, cy, scale);
      s.tags.push({
        x: tip.x,
        y: tip.y,
        text: 'NULL STEER',
        color: '#94A3B8',
        life: 0.45,
      });
    } else {
      const lvl = LEVELS[s.levelIdx];
      if (!lvl.isBoss && s.levelProgress >= lvl.targetResolved) {
        completeCurrentLevel();
      }
    }
  }, [completeCurrentLevel, spawnCancelExplosion]);

  const handlePressWide = useCallback(() => {
    const s = simRef.current;
    if (s.gameOver || s.pausedForModal || s.paused) return;
    s.wideMode = !s.wideMode;
    synthRef.current?.playBlip(s.wideMode);
  }, []);

  const handleJoypadChange = useCallback((state: JoypadState) => {
    joypadRef.current = state;
  }, []);

  const aimFromPointer = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const { width, height } = sizeRef.current;
    const { cx, cy } = getRadarGeometry(width, height);
    const sx = ((clientX - rect.left) / Math.max(1, rect.width)) * width;
    const sy = ((clientY - rect.top) / Math.max(1, rect.height)) * height;
    simRef.current.beamAngle = Math.atan2((sy - cy) / TILT_Y, sx - cx);
  }, []);

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let hudAccum = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.035, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const s = simRef.current;
      const gp = pollPrimaryGamepad();

      if (gp.pausePressed && !prevGamepadBtnRef.current.pause) {
        setPaused((p) => !p);
      }
      prevGamepadBtnRef.current.pause = gp.pausePressed;

      if (!s.paused) {
        if (gp.actionA && !prevGamepadBtnRef.current.a) {
          handlePressNull();
        }
        if (gp.actionB && !prevGamepadBtnRef.current.b) {
          handlePressWide();
        }
      }
      prevGamepadBtnRef.current.a = gp.actionA;
      prevGamepadBtnRef.current.b = gp.actionB;

      const joy = joypadRef.current;
      const steerX = Math.abs(joy.x) > 0.05 ? joy.x : gp.x;
      const lvl = LEVELS[s.levelIdx];
      const { width, height } = sizeRef.current;
      const { cx, cy, scale } = getRadarGeometry(width, height);

      if (!s.paused) {
        s.totalTime += dt;
        s.sweepAngle = (s.sweepAngle + dt * 1.45) % (Math.PI * 2);

        if (!s.gameOver && !s.pausedForModal) {
          const rotSpeed = s.wideMode ? 2.75 : 3.65;
          if (Math.abs(steerX) > 0.05) {
            s.beamAngle += steerX * rotSpeed * dt;
          }

          s.spawnTimer -= dt;
          if (s.spawnTimer <= 0) {
            s.spawnTimer = lvl.spawnIntervalSec * (0.85 + Math.random() * 0.3);

            if (lvl.oppositePairs && Math.random() < 0.6) {
              const ang = Math.random() * Math.PI * 2;
              s.waves.push(
                {
                  id: s.nextId,
                  kind: 'noise',
                  noiseKind: randomNoiseKind(),
                  angle: ang,
                  angVel: 0,
                  dist: MAX_DIST,
                  speed: lvl.baseSpeed + Math.random() * 10,
                  hp: 1,
                  maxHp: 1,
                  resolved: false,
                },
                {
                  id: s.nextId + 1,
                  kind: 'noise',
                  noiseKind: randomNoiseKind(),
                  angle: ang + Math.PI,
                  angVel: 0,
                  dist: MAX_DIST,
                  speed: lvl.baseSpeed + Math.random() * 10,
                  hp: 1,
                  maxHp: 1,
                  resolved: false,
                },
              );
              s.nextId += 2;
            } else {
              const kind: WaveSourceKind = Math.random() < 0.46 ? 'voice' : 'noise';
              const angVel =
                lvl.orbiting && kind !== 'voice'
                  ? (Math.random() < 0.5 ? -1 : 1) * (0.42 + Math.random() * 0.35)
                  : 0;
              s.waves.push({
                id: s.nextId,
                kind,
                noiseKind: kind === 'noise' ? randomNoiseKind() : undefined,
                angle: Math.random() * Math.PI * 2,
                angVel,
                dist: MAX_DIST,
                speed: lvl.baseSpeed + Math.random() * 12,
                hp: 1,
                maxHp: 1,
                resolved: false,
              });
              s.nextId += 1;
            }
          }

          if (lvl.carCabinNoise) {
            s.engineTimer -= dt;
            if (s.engineTimer <= 0) {
              s.engineTimer = 2.6;
              const engineAngle = Math.random() < 0.5 ? -Math.PI / 2 : Math.PI / 2;
              s.waves.push({
                id: s.nextId,
                kind: 'engine',
                angle: engineAngle + (Math.random() - 0.5) * 0.35,
                angVel: 0,
                dist: MAX_DIST,
                speed: 44,
                hp: 1,
                maxHp: 1,
                resolved: false,
              });
              s.nextId += 1;
            }
          }

          const captureHalfAngle = s.wideMode ? 0.6 : 0.38;
          for (const w of s.waves) {
            if (w.resolved) continue;
            w.angle += w.angVel * dt;
            w.dist -= w.speed * dt;

            if (w.dist <= ARRAY_RADIUS + (w.kind === 'boss' ? 16 : 8)) {
              if (w.kind === 'boss') {
                w.dist = 112;
                s.integrity -= 1;
                const pos = radarToScreen(w.angle, ARRAY_RADIUS + 18, cx, cy, scale);
                s.tags.push({ x: pos.x, y: pos.y, text: 'SIREN IMPACT!', color: '#EF4444', life: 1.0 });
                synthRef.current?.playHit();
                if (s.integrity <= 0) {
                  s.integrity = 0;
                  s.gameOver = true;
                }
                continue;
              }

              w.resolved = true;
              const diff = Math.abs(normalizeAngleDiff(w.angle, s.beamAngle));
              const pos = radarToScreen(w.angle, ARRAY_RADIUS + 16, cx, cy, scale);

              if (w.kind === 'voice') {
                if (diff <= captureHalfAngle) {
                  s.voicesCaptured += 1;
                  s.levelProgress += 1;
                  s.score += 110;
                  s.tags.push({ x: pos.x, y: pos.y, text: 'VOX +110', color: '#00E6FF', life: 0.9 });
                  spawnCancelExplosion(pos.x, pos.y, '#00E6FF', 12);
                  synthRef.current?.playPoint();

                  if (!lvl.isBoss && s.levelProgress >= lvl.targetResolved) {
                    completeCurrentLevel();
                    break;
                  }
                } else {
                  s.tags.push({ x: pos.x, y: pos.y, text: 'OFF-AXIS', color: '#64748B', life: 0.65 });
                }
              } else {
                s.integrity -= 1;
                s.tags.push({
                  x: pos.x,
                  y: pos.y,
                  text: w.kind === 'engine' ? 'ENGINE NOISE!' : 'EMI HIT!',
                  color: '#EF4444',
                  life: 1.0,
                });
                spawnCancelExplosion(pos.x, pos.y, '#EF4444', 16);
                synthRef.current?.playHit();
                if (s.integrity <= 0) {
                  s.integrity = 0;
                  s.gameOver = true;
                }
              }
            }
          }
          s.waves = s.waves.filter((w) => !w.resolved);
        }

        for (const p of s.pulses) {
          p.dist += 330 * dt;
          p.life -= dt;
        }
        s.pulses = s.pulses.filter((p) => p.life > 0);

        for (const sr of s.shockRings) {
          sr.life += dt;
        }
        s.shockRings = s.shockRings.filter((sr) => sr.life < sr.maxLife);

        for (const pt of s.particles) {
          pt.x += pt.vx * dt;
          pt.y += pt.vy * dt;
          pt.vx *= 0.94;
          pt.vy *= 0.94;
          pt.life += dt;
        }
        s.particles = s.particles.filter((pt) => pt.life < pt.maxLife);

        for (const t of s.tags) {
          t.y -= 18 * dt;
          t.life -= dt;
        }
        s.tags = s.tags.filter((t) => t.life > 0);
      }

      // Render 3D Holographic SIGINT Radar
      const canvas = canvasRef.current;
      if (canvas) {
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

          // Deep SIGINT Holographic Chamber Backdrop
          const bgGrad = ctx.createRadialGradient(cx, cy, 18, cx, cy, Math.max(width, height) * 0.72);
          bgGrad.addColorStop(0, '#0C2438');
          bgGrad.addColorStop(0.55, '#07111F');
          bgGrad.addColorStop(1, '#03060D');
          ctx.fillStyle = bgGrad;
          ctx.fillRect(0, 0, width, height);

          // Subtle background holographic grid lines
          ctx.save();
          ctx.strokeStyle = 'rgba(0, 230, 255, 0.05)';
          ctx.lineWidth = 1;
          for (let gx = 0; gx < width; gx += 28) {
            ctx.beginPath();
            ctx.moveTo(gx, 0);
            ctx.lineTo(gx, height);
            ctx.stroke();
          }
          for (let gy = 0; gy < height; gy += 28) {
            ctx.beginPath();
            ctx.moveTo(0, gy);
            ctx.lineTo(width, gy);
            ctx.stroke();
          }
          ctx.restore();

          const outerR = 152 * scale;

          // Glossy Glowing Cyan Acoustic Dome Shield around outer radar perimeter
          ctx.save();
          const domeShieldGrad = ctx.createRadialGradient(
            cx - outerR * 0.25,
            cy - outerR * 0.35,
            outerR * 0.12,
            cx,
            cy,
            outerR * 1.04,
          );
          domeShieldGrad.addColorStop(0, 'rgba(165, 243, 252, 0.12)');
          domeShieldGrad.addColorStop(0.55, 'rgba(0, 230, 255, 0.05)');
          domeShieldGrad.addColorStop(0.88, 'rgba(0, 230, 255, 0.14)');
          domeShieldGrad.addColorStop(1, 'rgba(0, 230, 255, 0.02)');
          ctx.fillStyle = domeShieldGrad;
          ctx.beginPath();
          ctx.ellipse(cx, cy, outerR * 1.02, outerR * 1.02 * TILT_Y, 0, 0, Math.PI * 2);
          ctx.fill();

          // Glossy upper-left glass dome specular arc
          ctx.strokeStyle = 'rgba(224, 249, 255, 0.42)';
          ctx.shadowColor = '#00E6FF';
          ctx.shadowBlur = 12;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.ellipse(
            cx,
            cy - 4,
            outerR * 0.94,
            outerR * 0.94 * TILT_Y,
            0,
            Math.PI * 1.08,
            Math.PI * 1.56,
          );
          ctx.stroke();
          ctx.restore();

          // 3D Outer Holographic Table Pedestal Rim (depth extrusion beneath radar plane)
          ctx.save();
          ctx.beginPath();
          ctx.ellipse(cx, cy + 8, outerR, outerR * TILT_Y, 0, 0, Math.PI);
          ctx.strokeStyle = 'rgba(212, 175, 55, 0.35)';
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();

          // Perspective-Tilted Elliptical Distance Rings
          for (const [idx, r] of [42, 78, 114, 150].entries()) {
            const sr = r * scale;
            ctx.strokeStyle =
              idx === 3 ? 'rgba(0, 230, 255, 0.42)' : 'rgba(16, 185, 129, 0.22)';
            ctx.lineWidth = idx === 3 ? 1.5 : 1;
            ctx.beginPath();
            ctx.ellipse(cx, cy, sr, sr * TILT_Y, 0, 0, Math.PI * 2);
            ctx.stroke();
          }

          // Floating upper holographic azimuth ring
          ctx.save();
          ctx.strokeStyle = 'rgba(0, 230, 255, 0.16)';
          ctx.setLineDash([4, 6]);
          ctx.beginPath();
          ctx.ellipse(cx, cy - 16, outerR * 0.96, outerR * 0.96 * TILT_Y, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();

          // Perspective Degree Ticks & Azimuth Labels
          ctx.save();
          ctx.font = '700 8px JetBrains Mono, monospace';
          ctx.textAlign = 'center';
          for (let d = 0; d < 12; d += 1) {
            const ang = (d * Math.PI) / 6;
            const pIn = radarToScreen(ang, d % 3 === 0 ? 138 : 144, cx, cy, scale);
            const pOut = radarToScreen(ang, 153, cx, cy, scale);
            ctx.strokeStyle = d % 3 === 0 ? 'rgba(212, 175, 55, 0.55)' : 'rgba(0, 230, 255, 0.28)';
            ctx.lineWidth = d % 3 === 0 ? 1.4 : 1;
            ctx.beginPath();
            ctx.moveTo(pIn.x, pIn.y);
            ctx.lineTo(pOut.x, pOut.y);
            ctx.stroke();
          }
          ctx.strokeStyle = 'rgba(16, 185, 129, 0.18)';
          ctx.beginPath();
          ctx.moveTo(cx - outerR, cy);
          ctx.lineTo(cx + outerR, cy);
          ctx.moveTo(cx, cy - outerR * TILT_Y);
          ctx.lineTo(cx, cy + outerR * TILT_Y);
          ctx.stroke();
          ctx.restore();

          // Volumetric Tilted Radar Sweep Wedge
          ctx.save();
          for (let seg = 0; seg < 10; seg += 1) {
            const a0 = s.sweepAngle - seg * 0.06;
            const a1 = a0 - 0.065;
            const p0 = radarToScreen(a0, 150, cx, cy, scale);
            const p1 = radarToScreen(a1, 150, cx, cy, scale);
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.closePath();
            ctx.fillStyle = `rgba(16, 185, 129, ${0.14 * (1 - seg / 10)})`;
            ctx.fill();
          }
          const sweepEnd = radarToScreen(s.sweepAngle, 150, cx, cy, scale);
          ctx.strokeStyle = 'rgba(52, 211, 153, 0.65)';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(sweepEnd.x, sweepEnd.y);
          ctx.stroke();
          ctx.restore();

          if (lvl.carCabinNoise) {
            ctx.save();
            ctx.font = '700 8.5px JetBrains Mono, monospace';
            ctx.fillStyle = 'rgba(251, 146, 60, 0.72)';
            ctx.textAlign = 'center';
            ctx.fillText('SIGINT CABIN ENGINE RUMBLE ZONE', cx, 16);
            ctx.restore();
          }

          // Volumetric 3D Holographic Beamforming Lobe (Ground Plane + Elevated Hologram Cone)
          const lobeLen = s.wideMode ? 118 : 144;
          const lobeSpread = s.wideMode ? 0.58 : 0.36;
          const lobePts: Array<{ x: number; y: number }> = [];
          for (let a = -Math.PI; a <= Math.PI; a += 0.08) {
            const worldA = s.beamAngle + a;
            const cosDiff = Math.max(0, Math.cos(a));
            const power = Math.pow(cosDiff, s.wideMode ? 1.6 : 3.5);
            const rad = 16 + lobeLen * power;
            lobePts.push(radarToScreen(worldA, rad, cx, cy, scale));
          }

          ctx.save();
          // Ground polar lobe
          ctx.beginPath();
          lobePts.forEach((pt, idx) => {
            if (idx === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
          });
          ctx.closePath();
          const lobeGrad = ctx.createRadialGradient(cx, cy, 8, cx, cy, lobeLen * scale);
          lobeGrad.addColorStop(0, 'rgba(0, 230, 255, 0.48)');
          lobeGrad.addColorStop(0.55, 'rgba(0, 230, 255, 0.18)');
          lobeGrad.addColorStop(1, 'rgba(0, 230, 255, 0.03)');
          ctx.fillStyle = lobeGrad;
          ctx.fill();
          ctx.shadowColor = '#00E6FF';
          ctx.shadowBlur = 14;
          ctx.strokeStyle = 'rgba(0, 230, 255, 0.92)';
          ctx.lineWidth = 1.8;
          ctx.stroke();

          // Elevated holographic volumetric beam layer (lifted -14px in Z)
          ctx.shadowBlur = 0;
          ctx.beginPath();
          lobePts.forEach((pt, idx) => {
            if (idx === 0) ctx.moveTo(pt.x, pt.y - 14);
            else ctx.lineTo(pt.x, pt.y - 14);
          });
          ctx.closePath();
          ctx.strokeStyle = 'rgba(125, 211, 252, 0.38)';
          ctx.lineWidth = 1.1;
          ctx.stroke();

          // Aim guide rays & outer gold crest
          const edgeL = radarToScreen(s.beamAngle - lobeSpread, 150, cx, cy, scale);
          const edgeR = radarToScreen(s.beamAngle + lobeSpread, 150, cx, cy, scale);
          const tipMain = radarToScreen(s.beamAngle, lobeLen * 0.94, cx, cy, scale);
          ctx.strokeStyle = 'rgba(0, 230, 255, 0.34)';
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(edgeL.x, edgeL.y);
          ctx.moveTo(cx, cy);
          ctx.lineTo(edgeR.x, edgeR.y);
          ctx.stroke();
          ctx.setLineDash([]);

          // Vertical holographic tip beacon
          ctx.strokeStyle = 'rgba(212, 175, 55, 0.78)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(tipMain.x, tipMain.y);
          ctx.lineTo(tipMain.x, tipMain.y - 14);
          ctx.stroke();
          ctx.restore();

          // Null Steering Anti-Phase Pulses (crisp chrome-white leading arc + dual gold/cyan beams)
          for (const p of s.pulses) {
            const alpha = clamp(p.life / p.maxLife, 0, 1);
            const arcSpan = s.wideMode ? 0.54 : 0.36;
            ctx.save();
            ctx.beginPath();
            for (let k = -10; k <= 10; k += 1) {
              const a = p.angle + (k / 10) * arcSpan;
              const pt = radarToScreen(a, p.dist, cx, cy, scale);
              if (k === -10) ctx.moveTo(pt.x, pt.y);
              else ctx.lineTo(pt.x, pt.y);
            }
            ctx.strokeStyle = `rgba(246, 226, 156, ${alpha})`;
            ctx.shadowColor = '#D4AF37';
            ctx.shadowBlur = 16;
            ctx.lineWidth = 5;
            ctx.stroke();

            // Razor-sharp chrome-white anti-phase leading crest
            ctx.shadowColor = '#00E6FF';
            ctx.shadowBlur = 10;
            ctx.strokeStyle = `rgba(255, 255, 255, ${alpha * 0.95})`;
            ctx.lineWidth = 1.6;
            ctx.stroke();

            // Elevated null-steering hologram wave
            ctx.beginPath();
            for (let k = -10; k <= 10; k += 1) {
              const a = p.angle + (k / 10) * arcSpan;
              const pt = radarToScreen(a, p.dist, cx, cy, scale);
              if (k === -10) ctx.moveTo(pt.x, pt.y - 10 * alpha);
              else ctx.lineTo(pt.x, pt.y - 10 * alpha);
            }
            ctx.strokeStyle = `rgba(0, 230, 255, ${alpha * 0.85})`;
            ctx.lineWidth = 2.2;
            ctx.stroke();
            ctx.restore();
          }

          // Crisp Dual-Ring Null Shockwave Pulse on Cancelled Interference
          for (const sr of s.shockRings) {
            const prog = clamp(sr.life / sr.maxLife, 0, 1);
            const pos = radarToScreen(sr.angle, sr.dist, cx, cy, scale);
            const r = (8 + prog * 38) * scale;
            ctx.save();
            ctx.globalAlpha = 1 - prog;
            ctx.strokeStyle = sr.color;
            ctx.shadowColor = sr.color;
            ctx.shadowBlur = 16;
            ctx.lineWidth = 2.8;
            ctx.beginPath();
            ctx.ellipse(pos.x, pos.y, r, r * TILT_Y, 0, 0, Math.PI * 2);
            ctx.stroke();

            // Secondary crisp chrome-cyan inner echo cancellation ring
            ctx.strokeStyle = '#E0F9FF';
            ctx.shadowColor = '#00E6FF';
            ctx.shadowBlur = 10;
            ctx.lineWidth = 1.3;
            ctx.beginPath();
            ctx.ellipse(pos.x, pos.y, r * 0.66, r * 0.66 * TILT_Y, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }

          // Incoming Waves (VOX, EMI, ENG, BOSS) projected onto tilted 3D radar
          for (const w of s.waves) {
            const pos = radarToScreen(w.angle, w.dist, cx, cy, scale);
            const floatY = pos.y - 6;

            // Holographic projection drop-line to ground plane
            ctx.save();
            ctx.strokeStyle =
              w.kind === 'voice'
                ? 'rgba(0, 230, 255, 0.4)'
                : w.kind === 'engine'
                  ? 'rgba(245, 158, 11, 0.45)'
                  : 'rgba(239, 68, 68, 0.45)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(pos.x, pos.y);
            ctx.lineTo(pos.x, floatY);
            ctx.stroke();
            ctx.restore();

            if (w.kind === 'boss') {
              const pulse = 1 + Math.sin(s.totalTime * 8) * 0.12;
              ctx.save();
              ctx.beginPath();
              for (let k = -8; k <= 8; k += 1) {
                const a = w.angle + (k / 8) * 0.38;
                const arcPt = radarToScreen(a, w.dist, cx, cy, scale);
                if (k === -8) ctx.moveTo(arcPt.x, arcPt.y);
                else ctx.lineTo(arcPt.x, arcPt.y);
              }
              ctx.strokeStyle = 'rgba(244, 63, 94, 0.92)';
              ctx.shadowColor = '#EF4444';
              ctx.shadowBlur = 18;
              ctx.lineWidth = 5.5 * pulse;
              ctx.stroke();

              ctx.beginPath();
              ctx.arc(pos.x, floatY, 14 * pulse, 0, Math.PI * 2);
              ctx.fillStyle = '#DC2626';
              ctx.fill();
              ctx.strokeStyle = '#FECDD3';
              ctx.lineWidth = 2;
              ctx.stroke();

              ctx.font = '800 8px JetBrains Mono, monospace';
              ctx.fillStyle = '#FFFFFF';
              ctx.textAlign = 'center';
              ctx.fillText('SIREN', pos.x, floatY + 3);

              const bw = 38;
              const bh = 5;
              ctx.fillStyle = '#090D16';
              ctx.fillRect(pos.x - bw / 2, floatY - 23, bw, bh);
              ctx.fillStyle = '#F43F5E';
              ctx.fillRect(pos.x - bw / 2, floatY - 23, (w.hp / w.maxHp) * bw, bh);
              ctx.strokeStyle = '#FECDD3';
              ctx.lineWidth = 1;
              ctx.strokeRect(pos.x - bw / 2, floatY - 23, bw, bh);
              ctx.restore();
              continue;
            }

            const isVoice = w.kind === 'voice';
            const isEngine = w.kind === 'engine';

            ctx.save();
            ctx.beginPath();
            for (let k = -4; k <= 4; k += 1) {
              const a = w.angle + (k / 4) * 0.16;
              const arcPt = radarToScreen(a, w.dist, cx, cy, scale);
              if (k === -4) ctx.moveTo(arcPt.x, arcPt.y);
              else ctx.lineTo(arcPt.x, arcPt.y);
            }
            ctx.strokeStyle = isVoice
              ? 'rgba(0, 230, 255, 0.85)'
              : isEngine
                ? 'rgba(245, 158, 11, 0.92)'
                : 'rgba(239, 68, 68, 0.88)';
            ctx.lineWidth = 2.8;
            ctx.stroke();
            ctx.restore();

            if (isVoice) {
              drawVoiceProfileIcon(ctx, pos.x, floatY, s.totalTime, w.id);
            } else {
              drawNoiseMedallionIcon(
                ctx,
                pos.x,
                floatY,
                isEngine ? 'traffic' : w.noiseKind ?? 'siren',
                isEngine,
                s.totalTime,
                w.id,
              );
            }
          }

          // Particles
          for (const pt of s.particles) {
            const alpha = Math.max(0, 1 - pt.life / pt.maxLife);
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.fillStyle = pt.color;
            ctx.shadowColor = pt.color;
            ctx.shadowBlur = 9;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          // Central 3D Chrome-and-Gold Microphone Array Emblem + Glossy Cyan Dome
          ctx.save();
          const ar = ARRAY_RADIUS * scale;
          const domeGrad = ctx.createRadialGradient(cx - 5, cy - 8, 3, cx, cy, ar + 18);
          domeGrad.addColorStop(0, 'rgba(165, 243, 252, 0.46)');
          domeGrad.addColorStop(0.45, 'rgba(0, 230, 255, 0.22)');
          domeGrad.addColorStop(0.75, 'rgba(212, 175, 55, 0.08)');
          domeGrad.addColorStop(1, 'rgba(0, 230, 255, 0)');
          ctx.fillStyle = domeGrad;
          ctx.beginPath();
          ctx.ellipse(cx, cy, ar + 18, (ar + 18) * TILT_Y, 0, 0, Math.PI * 2);
          ctx.fill();

          // 3D cylindrical base skirt with champagne-gold collar
          ctx.fillStyle = '#09101D';
          ctx.beginPath();
          ctx.ellipse(cx, cy + 5.5, ar + 1.5, (ar + 1.5) * TILT_Y, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(212, 175, 55, 0.72)';
          ctx.lineWidth = 1.6;
          ctx.stroke();

          // Top brushed chrome-titanium array emblem disk
          const plateGrad = ctx.createLinearGradient(cx - ar, cy - ar, cx + ar, cy + ar);
          plateGrad.addColorStop(0, '#94A3B8');
          plateGrad.addColorStop(0.32, '#475569');
          plateGrad.addColorStop(0.65, '#1E293B');
          plateGrad.addColorStop(1, '#0F172A');
          ctx.beginPath();
          ctx.ellipse(cx, cy, ar, ar * TILT_Y, 0, 0, Math.PI * 2);
          ctx.fillStyle = plateGrad;
          ctx.fill();
          ctx.strokeStyle = '#E2E8F0';
          ctx.shadowColor = '#00E6FF';
          ctx.shadowBlur = 12;
          ctx.lineWidth = 1.8;
          ctx.stroke();
          ctx.shadowBlur = 0;

          // Engraved champagne-gold inner emblem ring
          ctx.beginPath();
          ctx.ellipse(cx, cy, ar * 0.72, ar * 0.72 * TILT_Y, 0, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(246, 226, 156, 0.65)';
          ctx.lineWidth = 1.1;
          ctx.stroke();

          // 4 Elevated 3D Chrome-and-Gold Microphone Stalks & Capsules
          for (let m = 0; m < 4; m += 1) {
            const ma = (m * Math.PI) / 2 + Math.PI / 4;
            const base = radarToScreen(ma, 12, cx, cy, scale);
            const capY = base.y - 6.5;

            // Brushed chrome stalk
            ctx.strokeStyle = '#CBD5E1';
            ctx.lineWidth = 2.3;
            ctx.beginPath();
            ctx.moveTo(base.x, base.y);
            ctx.lineTo(base.x, capY);
            ctx.stroke();

            // Champagne-gold capsule head
            const micGrad = ctx.createRadialGradient(base.x - 1.5, capY - 1.5, 0.5, base.x, capY, 5.2);
            micGrad.addColorStop(0, '#FFFBEB');
            micGrad.addColorStop(0.45, '#F6E29C');
            micGrad.addColorStop(0.78, '#D4AF37');
            micGrad.addColorStop(1, '#6D5210');
            ctx.fillStyle = micGrad;
            ctx.beginPath();
            ctx.arc(base.x, capY, 4.8, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#FFFFFF';
            ctx.lineWidth = 0.85;
            ctx.stroke();
          }

          // Central glowing cyan acoustic jewel core + glossy dome reflection arc
          const coreGrad = ctx.createRadialGradient(cx - 1.5, cy - 5.5, 0.6, cx, cy - 4, 5.2);
          coreGrad.addColorStop(0, '#FFFFFF');
          coreGrad.addColorStop(0.42, '#67E8F9');
          coreGrad.addColorStop(1, '#0284C7');
          ctx.beginPath();
          ctx.arc(cx, cy - 4, 4.8, 0, Math.PI * 2);
          ctx.fillStyle = coreGrad;
          ctx.shadowColor = '#00E6FF';
          ctx.shadowBlur = 14;
          ctx.fill();
          ctx.shadowBlur = 0;

          // Glossy cyan glass dome cap over central array
          ctx.beginPath();
          ctx.arc(cx, cy - 2, ar * 0.86, Math.PI * 1.12, Math.PI * 1.88);
          ctx.strokeStyle = 'rgba(224, 249, 255, 0.45)';
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.restore();

          // Floating tags
          for (const t of s.tags) {
            ctx.save();
            ctx.globalAlpha = Math.min(1, t.life * 1.4);
            ctx.font = '700 10px JetBrains Mono, monospace';
            ctx.fillStyle = t.color;
            ctx.textAlign = 'center';
            ctx.fillText(t.text, t.x, t.y);
            ctx.restore();
          }

          if (s.gameOver) {
            ctx.fillStyle = 'rgba(4, 8, 16, 0.86)';
            ctx.fillRect(0, 0, width, height);
            ctx.textAlign = 'center';
            ctx.font = '800 18px Inter, sans-serif';
            ctx.fillStyle = '#FCA5A5';
            ctx.fillText('ARRAY SATURATED', cx, cy - 12);
            ctx.font = '700 13px JetBrains Mono, monospace';
            ctx.fillStyle = '#22D3EE';
            ctx.fillText(`SCORE: ${s.score} · LV ${s.levelIdx + 1}/5`, cx, cy + 14);
          }

          ctx.restore();
        }
      }

      hudAccum += dt;
      if (hudAccum >= 0.08) {
        hudAccum = 0;
        const deg = Math.round((((s.beamAngle * 180) / Math.PI) % 360 + 360) % 360);
        setHud({
          score: s.score,
          levelIdx: s.levelIdx,
          levelProgress: s.levelProgress,
          integrity: s.integrity,
          voicesCaptured: s.voicesCaptured,
          noisesNulled: s.noisesNulled,
          wideMode: s.wideMode,
          angleDeg: deg,
          gameOver: s.gameOver,
          bossHp: s.bossHp,
        });
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [completeCurrentLevel, handlePressNull, handlePressWide, spawnCancelExplosion]);

  const currentLvl = LEVELS[hud.levelIdx];
  const progressPct = currentLvl.isBoss
    ? clamp(((BOSS_MAX_HP - hud.bossHp) / BOSS_MAX_HP) * 100, 0, 100)
    : clamp((hud.levelProgress / currentLvl.targetResolved) * 100, 0, 100);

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
          'linear-gradient(180deg, rgba(22, 36, 54, 0.9) 0%, rgba(10, 17, 30, 0.94) 100%)',
        border: '1px solid rgba(0, 230, 255, 0.38)',
        boxShadow:
          '0 6px 18px rgba(2, 6, 14, 0.45), inset 0 1px 0 rgba(226, 244, 255, 0.2), inset 0 -1px 0 rgba(212, 175, 55, 0.16)',
        backdropFilter: 'blur(12px)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <span className="badge badge-cyan mono" style={{ fontSize: '0.72rem' }}>
          <Radio size={12} />
          <span>
            LV {currentLvl.level}/{LEVELS.length} ·{' '}
            {currentLvl.isBoss
              ? `BOSS ${hud.bossHp}/${BOSS_MAX_HP}`
              : `${hud.levelProgress}/${currentLvl.targetResolved}`}
          </span>
        </span>
        <span className="badge badge-amber mono" style={{ fontSize: '0.72rem' }}>
          SCORE {hud.score}
        </span>
        <span className="badge badge-cyan mono" style={{ fontSize: '0.72rem' }}>
          {hud.angleDeg}° · {hud.wideMode ? 'WIDE' : 'NARROW'}
        </span>
        <span
          className={`badge mono ${hud.integrity > 2 ? 'badge-success' : 'badge-danger'}`}
          style={{ fontSize: '0.72rem' }}
        >
          {'●'.repeat(hud.integrity)}
          {'○'.repeat(5 - hud.integrity)}
        </span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div
          style={{
            width: 50,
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
              width: `${currentLvl.isBoss ? (hud.bossHp / BOSS_MAX_HP) * 100 : progressPct}%`,
              height: '100%',
              background: currentLvl.isBoss
                ? 'linear-gradient(90deg, #EF4444, #F43F5E)'
                : 'linear-gradient(90deg, #00E6FF, #10B981)',
            }}
          />
        </div>
        <button
          type="button"
          className={`btn ${audioActive ? 'btn-primary' : 'btn-ghost'}`}
          onClick={() => setLocalAudioOn((prev) => !prev)}
          aria-pressed={audioActive}
          aria-label="Attiva o disattiva audio"
          style={{ minHeight: 30, padding: '3px 9px', fontSize: '0.72rem' }}
        >
          {audioActive ? <Volume2 size={14} /> : <VolumeX size={14} />}
          <span>{globalMuted ? 'MUTO' : 'AUDIO'}</span>
        </button>
      </div>
    </div>
  );

  const overlayControls = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div
        className="mono"
        style={{
          padding: '5px 10px',
          borderRadius: 10,
          background: 'rgba(11, 18, 32, 0.86)',
          border: '1px solid rgba(0, 230, 255, 0.3)',
          fontSize: '0.72rem',
          color: '#CBD5E1',
          textAlign: 'center',
        }}
      >
        Trascina sul radar per puntare il lobo · Tap o premi <strong style={{ color: '#F6E29C' }}>NULL</strong> per cancellare EMI/SIREN!
      </div>

      <VirtualJoypad
        mode="2way"
        labelA="NULL"
        toneA="amber"
        labelB="WIDE"
        toneB="cyan"
        onChange={handleJoypadChange}
        onPressA={handlePressNull}
        onPressB={handlePressWide}
      />
    </div>
  );

  return (
    <ArcadeStage
      title="Beamformer Defender"
      subtitle={`Radar Olografico 3D SIGINT · ${currentLvl.subtitle}`}
      tutorialHint="Trascina sul radar 3D per ruotare il lobo, tocca o premi NULL sulle interferenze rosse e cattura VOX cyan!"
      paused={paused}
      onTogglePause={() => setPaused((p) => !p)}
      onRestart={resetGame}
      hudTop={hudTop}
      overlayControls={overlayControls}
    >
      <div
        ref={containerRef}
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          minHeight: 260,
          borderRadius: 14,
          border: '1.5px solid rgba(0, 230, 255, 0.46)',
          background: '#03060D',
          overflow: 'hidden',
          boxShadow:
            'inset 0 0 30px rgba(0, 0, 0, 0.88), inset 0 0 0 2px rgba(212, 175, 55, 0.24), 0 12px 30px rgba(2, 6, 14, 0.62)',
        }}
      >
        <canvas
          ref={canvasRef}
          style={{
            display: 'block',
            width: '100%',
            height: '100%',
            touchAction: 'none',
            cursor: 'crosshair',
          }}
          onPointerDown={(e) => {
            if (simRef.current.gameOver || simRef.current.pausedForModal || simRef.current.paused) {
              return;
            }
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            dragStateRef.current = {
              pointerId: e.pointerId,
              startX: e.clientX,
              startY: e.clientY,
              movedPx: 0,
              startedAt: performance.now(),
            };
            aimFromPointer(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            const drag = dragStateRef.current;
            if (drag.pointerId !== e.pointerId) return;
            e.preventDefault();
            drag.movedPx = Math.max(
              drag.movedPx,
              Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY),
            );
            aimFromPointer(e.clientX, e.clientY);
          }}
          onPointerUp={(e) => {
            const drag = dragStateRef.current;
            if (drag.pointerId !== e.pointerId) return;
            const elapsed = performance.now() - drag.startedAt;
            const wasQuickTap = drag.movedPx < 8 && elapsed < 240;
            dragStateRef.current.pointerId = null;
            if (wasQuickTap) {
              handlePressNull();
            }
          }}
          onPointerCancel={(e) => {
            if (dragStateRef.current.pointerId !== e.pointerId) return;
            dragStateRef.current.pointerId = null;
          }}
        />

        {paused && !hud.gameOver && !levelModal && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'rgba(3, 6, 13, 0.72)',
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
                color: '#00E6FF',
                letterSpacing: '0.12em',
              }}
            >
              RADAR IN PAUSA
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

        {hud.gameOver && (
          <div
            style={{
              position: 'absolute',
              inset: 10,
              borderRadius: 10,
              background: 'rgba(4, 8, 16, 0.9)',
              border: '1.5px solid rgba(239, 68, 68, 0.72)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              padding: 14,
              textAlign: 'center',
            }}
          >
            <div className="row" style={{ color: '#FCA5A5', fontWeight: 800, fontSize: '1.05rem' }}>
              <ShieldAlert size={20} />
              <span>ARRAY SATURATO!</span>
            </div>
            <div className="mono" style={{ fontSize: '0.82rem', color: '#CBD5E1' }}>
              SCORE {hud.score} PT · LIVELLO {currentLvl.level}/5
            </div>
            <button
              type="button"
              className="btn btn-danger"
              onClick={resetGame}
              style={{ minHeight: 44, padding: '8px 18px', fontWeight: 700 }}
            >
              <RotateCcw size={16} />
              <span>RIPROVA</span>
            </button>
          </div>
        )}

        {levelModal && (
          <div
            style={{
              position: 'absolute',
              inset: 10,
              borderRadius: 10,
              background: 'rgba(4, 9, 20, 0.92)',
              border: '1.5px solid rgba(34, 211, 238, 0.72)',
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
            <div className="row" style={{ color: '#4ADE80', fontWeight: 800, fontSize: '1.05rem' }}>
              {levelModal.isVictory ? <Trophy size={20} /> : <Sparkles size={20} />}
              <span>
                {levelModal.isVictory
                  ? 'SIREN BOSS ANNULLATA!'
                  : `LIVELLO ${levelModal.completedLevel}/5 COMPLETATO!`}
              </span>
            </div>
            <div className="mono" style={{ fontSize: '0.8rem', color: '#CBD5E1' }}>
              SCORE {hud.score} PT · VOX {hud.voicesCaptured} · NULL {hud.noisesNulled}
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleNextLevel}
              style={{ minHeight: 44, padding: '8px 18px', fontWeight: 700 }}
            >
              <span>
                {levelModal.isVictory
                  ? 'NUOVA DIFESA'
                  : `LIVELLO ${levelModal.completedLevel + 1}`}
              </span>
              <ChevronRight size={17} />
            </button>
          </div>
        )}
      </div>
    </ArcadeStage>
  );
}
