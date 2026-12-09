import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { ChevronRight, RotateCcw, ShieldAlert, Sparkles, Star, Trophy, Volume2, VolumeX } from 'lucide-react';
import { ArcadeStage } from '../../components/ArcadeStage';
import { pollPrimaryGamepad } from '../../hooks/useGamepad';
import { ChiptuneSynth } from '../../utils/chiptune';
import { isGlobalAudioMuted, subscribeGlobalAudioMuted } from '../../utils/audioSettings';
import { AdaptiveQualityMonitor, QUALITY_PROFILES } from '../../utils/adaptiveQuality';
import { safeGetJson, safeSetJson } from '../../utils/storage';
import {
  TWO_PI,
  captureHalfAngle,
  dragAngleDelta,
  isCaptured,
  mergeBestScore,
  normAngle,
  nullCooldown,
  nullHalfAngle,
  patternGain,
  pickNullTarget,
  smoothAngle,
  starsFromHits,
  type BestScore,
} from './beamformer/beamformerLogic';
import {
  ICON_LABEL,
  ICON_RIM,
  buildBaseLayer,
  buildGlow,
  buildSprite,
  radarGeom,
  type SourceIcon,
} from './beamformer/beamformerRender';

type WaveKind = 'voice' | 'noise' | 'engine' | 'boss';
type NoiseIcon = 'phone' | 'siren' | 'keyboard' | 'coffee';
const NOISE_ICONS: readonly NoiseIcon[] = ['phone', 'siren', 'keyboard', 'coffee'];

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
  kind: WaveKind;
  icon: SourceIcon;
  isNoise: boolean;
  angle: number;
  angVel: number;
  dist: number;
  speed: number;
  hp: number;
  resolved: boolean;
  phase: number;
}

interface Ripple {
  x: number;
  y: number;
  life: number;
  maxLife: number;
  maxR: number;
  color: string;
}
interface Zap {
  angle: number;
  dist: number;
  life: number;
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
interface FloatingTag {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
}

const LEVELS: readonly LevelDef[] = [
  { level: 1, title: 'Studio', subtitle: 'VOX dentro il lobo, EMI annullate da sole.', targetResolved: 6, spawnIntervalSec: 1.6, baseSpeed: 34, oppositePairs: false, orbiting: false, carCabinNoise: false, isBoss: false },
  { level: 2, title: 'Disturbi Opposti', subtitle: 'Coppie EMI a 180°: ruota in fretta.', targetResolved: 8, spawnIntervalSec: 1.85, baseSpeed: 36, oppositePairs: true, orbiting: false, carCabinNoise: false, isBoss: false },
  { level: 3, title: 'Sorgenti Orbitanti', subtitle: 'Le onde orbitano: anticipa la traiettoria.', targetResolved: 9, spawnIntervalSec: 1.45, baseSpeed: 34, oppositePairs: false, orbiting: true, carCabinNoise: false, isBoss: false },
  { level: 4, title: 'Abitacolo Auto', subtitle: 'Motore costante (ENG) più disturbi stradali.', targetResolved: 10, spawnIntervalSec: 1.4, baseSpeed: 40, oppositePairs: false, orbiting: true, carCabinNoise: true, isBoss: false },
  { level: 5, title: 'Siren Boss', subtitle: 'Sirena gigante: tienila nel lobo per colpirla.', targetResolved: 1, spawnIntervalSec: 2.2, baseSpeed: 38, oppositePairs: false, orbiting: true, carCabinNoise: false, isBoss: true },
];

const ARRAY_RADIUS = 23;
const MAX_DIST = 158;
const BOSS_MAX_HP = 7;
const BEST_KEY = 'beamformer:best';
const SPRITE_R = 15;
const BOSS_R = 26;
const BEAM_FOLLOW_RATE = 22;
const KEY_TURN_SPEED = 2.8;
const GAMEPAD_TURN_SPEED = 3.2;

interface LevelModalState {
  completedLevel: number;
  isVictory: boolean;
  stars: 1 | 2 | 3;
  levelScore: number;
  hits: number;
  best: BestScore;
  newBest: boolean;
}

interface Layers {
  key: string;
  base: HTMLCanvasElement;
  sprites: Record<SourceIcon, HTMLCanvasElement>;
  glowCyan: HTMLCanvasElement;
  glowRed: HTMLCanvasElement;
  glowGold: HTMLCanvasElement;
}

const ALL_ICONS: readonly SourceIcon[] = ['voice', 'phone', 'siren', 'keyboard', 'coffee', 'engine', 'boss'];

function buildLayers(w: number, h: number, dpr: number): Layers {
  const g = radarGeom(w, h);
  const u = g.inner / MAX_DIST;
  const sprites = {} as Record<SourceIcon, HTMLCanvasElement>;
  for (const k of ALL_ICONS) sprites[k] = buildSprite(k, k === 'boss' ? BOSS_R : SPRITE_R, dpr);
  return {
    key: `${w}x${h}@${dpr}`,
    base: buildBaseLayer(w, h, dpr, ARRAY_RADIUS * u),
    sprites,
    glowCyan: buildGlow('rgba(34,211,238,0.55)', 30, dpr),
    glowRed: buildGlow('rgba(239,68,68,0.55)', 30, dpr),
    glowGold: buildGlow('rgba(250,204,21,0.5)', 30, dpr),
  };
}

export function BeamformerDefenderGame() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef<{ width: number; height: number }>({ width: 360, height: 360 });
  const synthRef = useRef<ChiptuneSynth | null>(null);
  const layersRef = useRef<Layers | null>(null);
  const qualityRef = useRef(new AdaptiveQualityMonitor());
  const dragRef = useRef<{ id: number; x: number; y: number } | null>(null);
  const keysRef = useRef({ left: false, right: false, wide: false });
  const wideHeldRef = useRef(false);
  const prevPadRef = useRef({ pause: false });

  const [paused, setPaused] = useState<boolean>(true); // held until the intro START
  const [localAudioOn, setLocalAudioOn] = useState<boolean>(true);
  const [globalMuted, setGlobalMuted] = useState<boolean>(() => isGlobalAudioMuted());
  const audioActive = localAudioOn && !globalMuted;

  const simRef = useRef({
    score: 0,
    levelScore: 0,
    levelStartScore: 0,
    levelStartIntegrity: 5,
    levelHits: 0,
    levelIdx: 0,
    levelProgress: 0,
    integrity: 5,
    voicesCaptured: 0,
    noisesNulled: 0,
    beamAngle: -Math.PI / 2,
    beamTarget: -Math.PI / 2,
    sweepAngle: 0,
    wideMode: false,
    nullCd: 0,
    nullCdMax: 0.85,
    gameOver: false,
    paused: false,
    pausedForModal: false,
    spawnTimer: 0.7,
    engineTimer: 2.2,
    nextId: 1,
    waves: [] as IncomingWave[],
    ripples: [] as Ripple[],
    zaps: [] as Zap[],
    particles: [] as Particle[],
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
    wideMode: false,
    gameOver: false,
    bossHp: BOSS_MAX_HP,
  });
  const [levelModal, setLevelModal] = useState<LevelModalState | null>(null);

  useEffect(() => {
    const synth = new ChiptuneSynth();
    synthRef.current = synth;
    synth.startMusic('dsp-chill');
    const unsub = subscribeGlobalAudioMuted((muted) => setGlobalMuted(muted));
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
      sizeRef.current = {
        width: Math.max(200, Math.floor(el.clientWidth)),
        height: Math.max(100, Math.floor(el.clientHeight)),
      };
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

  // Keyboard: arrows / A D turn the beam, Space / Shift / Up hold WIDE.
  useEffect(() => {
    const set = (e: KeyboardEvent, down: boolean) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const k = e.key.toLowerCase();
      if (k === 'arrowleft' || k === 'a') keysRef.current.left = down;
      else if (k === 'arrowright' || k === 'd') keysRef.current.right = down;
      else if (k === ' ' || k === 'shift' || k === 'arrowup' || k === 'w') keysRef.current.wide = down;
      else return;
      if (k === ' ' || k.startsWith('arrow')) e.preventDefault();
    };
    const kd = (e: KeyboardEvent) => set(e, true);
    const ku = (e: KeyboardEvent) => set(e, false);
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    return () => {
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
    };
  }, []);

  const burst = useCallback((x: number, y: number, color: string, count: number) => {
    const s = simRef.current;
    const scale = QUALITY_PROFILES[qualityRef.current.sampleFrame(0)].particleScale;
    const n = Math.max(3, Math.round(count * scale));
    for (let i = 0; i < n; i += 1) {
      const ang = (i / n) * TWO_PI + Math.random() * 0.4;
      const spd = 45 + Math.random() * 110;
      s.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0,
        maxLife: 0.45 + Math.random() * 0.25,
        color,
        size: 1.6 + Math.random() * 1.8,
      });
    }
  }, []);

  const startLevel = useCallback((lvlIdx: number, mode: 'all' | 'next' | 'retry') => {
    const s = simRef.current;
    const lvl = LEVELS[lvlIdx];
    if (mode === 'all') {
      s.score = 0;
      s.integrity = 5;
      s.voicesCaptured = 0;
      s.noisesNulled = 0;
      s.beamAngle = -Math.PI / 2;
      s.beamTarget = -Math.PI / 2;
      s.totalTime = 0;
    } else if (mode === 'next') {
      s.integrity = Math.min(5, s.integrity + 1);
    } else {
      s.score = s.levelStartScore;
      s.integrity = Math.max(3, s.levelStartIntegrity);
    }
    s.levelStartScore = s.score;
    s.levelStartIntegrity = s.integrity;
    s.levelScore = 0;
    s.levelHits = 0;
    s.levelIdx = lvlIdx;
    s.levelProgress = 0;
    s.gameOver = false;
    s.pausedForModal = false;
    s.spawnTimer = 0.65;
    s.engineTimer = 1.6;
    s.nullCd = 0.4;
    s.waves = [];
    s.ripples = [];
    s.zaps = [];
    s.particles = [];
    s.tags = [];
    s.bossHp = BOSS_MAX_HP;
    if (lvl.isBoss) {
      s.waves.push({
        id: s.nextId,
        kind: 'boss',
        icon: 'boss',
        isNoise: true,
        angle: -Math.PI / 2,
        angVel: 0.48,
        dist: 132,
        speed: 8.5,
        hp: BOSS_MAX_HP,
        resolved: false,
        phase: 0,
      });
      s.nextId += 1;
    }
    setLevelModal(null);
    setHud((h) => ({ ...h, gameOver: false }));
  }, []);

  const resetGame = useCallback(() => {
    setPaused(false);
    startLevel(0, 'all');
    synthRef.current?.playBlip(false);
  }, [startLevel]);

  const handleNextLevel = useCallback(() => {
    if (!levelModal) return;
    if (levelModal.isVictory) startLevel(0, 'all');
    else startLevel(levelModal.completedLevel, 'next');
    synthRef.current?.playBlip(true);
  }, [levelModal, startLevel]);

  const handleRetry = useCallback(() => {
    startLevel(simRef.current.levelIdx, 'retry');
    synthRef.current?.playBlip(false);
  }, [startLevel]);

  const completeCurrentLevel = useCallback(() => {
    const s = simRef.current;
    s.pausedForModal = true;
    s.waves = [];
    s.score += 200 + s.levelIdx * 80;
    s.levelScore = s.score - s.levelStartScore;
    const stars = starsFromHits(s.levelHits);
    const lvlNo = s.levelIdx + 1;
    const bestMap = safeGetJson<Record<string, BestScore>>(BEST_KEY, {});
    const { record, newBest } = mergeBestScore(bestMap[String(lvlNo)], s.levelScore, stars);
    safeSetJson(BEST_KEY, { ...bestMap, [String(lvlNo)]: record });
    synthRef.current?.playLevelUp();
    setLevelModal({
      completedLevel: lvlNo,
      isVictory: lvlNo >= LEVELS.length,
      stars,
      levelScore: s.levelScore,
      hits: s.levelHits,
      best: record,
      newBest,
    });
  }, []);

  const hurt = useCallback((x: number, y: number, text: string) => {
    const s = simRef.current;
    s.integrity -= 1;
    s.levelHits += 1;
    s.tags.push({ x, y, text, color: '#FCA5A5', life: 1 });
    s.ripples.push({ x, y, life: 0, maxLife: 0.6, maxR: 34, color: '#EF4444' });
    burst(x, y, '#EF4444', 14);
    synthRef.current?.playHit();
    if (s.integrity <= 0) {
      s.integrity = 0;
      s.gameOver = true;
      setHud((h) => ({ ...h, gameOver: true, integrity: 0 }));
    }
  }, [burst]);

  /** Automatic null: locks the strongest EMI inside the null zone. Returns true when it fired. */
  const fireNull = useCallback((cx: number, cy: number, unit: number): boolean => {
    const s = simRef.current;
    const idx = pickNullTarget(s.waves, s.beamAngle, s.wideMode);
    if (idx < 0) return false;
    const w = s.waves[idx];
    const x = cx + Math.cos(w.angle) * w.dist * unit;
    const y = cy + Math.sin(w.angle) * w.dist * unit;
    s.zaps.push({ angle: w.angle, dist: w.dist, life: 0.28 });
    s.nullCd = s.nullCdMax = nullCooldown(s.wideMode);
    synthRef.current?.playShoot();
    if (w.kind === 'boss') {
      w.hp -= 1;
      s.bossHp = Math.max(0, w.hp);
      w.dist = Math.min(MAX_DIST - 16, w.dist + 18);
      w.angVel = (Math.random() < 0.5 ? -1 : 1) * (0.45 + Math.random() * 0.35);
      s.score += 180;
      s.noisesNulled += 1;
      s.ripples.push({ x, y, life: 0, maxLife: 0.6, maxR: 58, color: '#FBBF24' });
      burst(x, y, '#FB7185', 22);
      s.tags.push({ x, y: y - 22, text: `SIREN -1 HP · ${w.hp}`, color: '#FBBF24', life: 0.9 });
      synthRef.current?.playPoint();
      if (w.hp <= 0) {
        w.resolved = true;
        s.levelProgress = 1;
        burst(x, y, '#22D3EE', 36);
        completeCurrentLevel();
      }
      return true;
    }
    w.resolved = true;
    s.noisesNulled += 1;
    s.levelProgress += 1;
    s.score += w.kind === 'engine' ? 180 : 150;
    s.ripples.push({ x, y, life: 0, maxLife: 0.55, maxR: 44, color: '#FBBF24' });
    burst(x, y, '#F6E29C', 14);
    s.tags.push({ x, y: y - 16, text: w.kind === 'engine' ? 'NULL ENG +180' : 'NULL +150', color: '#F6E29C', life: 0.9 });
    synthRef.current?.playPoint();
    const lvl = LEVELS[s.levelIdx];
    if (!lvl.isBoss && s.levelProgress >= lvl.targetResolved) completeCurrentLevel();
    return true;
  }, [burst, completeCurrentLevel]);

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let hudAccum = 0;

    const spawnWave = (lvl: LevelDef) => {
      const s = simRef.current;
      const base = { dist: MAX_DIST, hp: 1, resolved: false, phase: Math.random() * 6 };
      const noiseIcon = () => NOISE_ICONS[Math.floor(Math.random() * NOISE_ICONS.length)];
      if (lvl.oppositePairs && Math.random() < 0.6) {
        const ang = Math.random() * TWO_PI;
        for (let i = 0; i < 2; i += 1) {
          s.waves.push({
            ...base,
            id: s.nextId + i,
            kind: 'noise',
            icon: noiseIcon(),
            isNoise: true,
            angle: ang + i * Math.PI,
            angVel: 0,
            speed: lvl.baseSpeed + Math.random() * 10,
          });
        }
        s.nextId += 2;
        return;
      }
      const voice = Math.random() < 0.46;
      s.waves.push({
        ...base,
        id: s.nextId,
        kind: voice ? 'voice' : 'noise',
        icon: voice ? 'voice' : noiseIcon(),
        isNoise: !voice,
        angle: Math.random() * TWO_PI,
        angVel: lvl.orbiting && !voice ? (Math.random() < 0.5 ? -1 : 1) * (0.42 + Math.random() * 0.35) : 0,
        speed: lvl.baseSpeed + Math.random() * 12,
      });
      s.nextId += 1;
    };

    const tick = (now: number) => {
      const rawDt = (now - lastTs) / 1000;
      const dt = Math.min(0.035, Math.max(0.001, rawDt));
      lastTs = now;
      const tier = qualityRef.current.sampleFrame(rawDt * 1000);
      const prof = QUALITY_PROFILES[tier];

      const s = simRef.current;
      const gp = pollPrimaryGamepad();
      if (gp.pausePressed && !prevPadRef.current.pause) setPaused((p) => !p);
      prevPadRef.current.pause = gp.pausePressed;

      const lvl = LEVELS[s.levelIdx];
      const { width, height } = sizeRef.current;
      const geom = radarGeom(width, height);
      const { cx, cy } = geom;
      const unit = geom.inner / MAX_DIST;
      s.wideMode = wideHeldRef.current || keysRef.current.wide || gp.actionA || gp.actionB;

      if (!s.paused) {
        s.totalTime += dt;
        s.sweepAngle = (s.sweepAngle + dt * 1.45) % TWO_PI;

        if (!s.gameOver && !s.pausedForModal) {
          const keyAxis = (keysRef.current.right ? 1 : 0) - (keysRef.current.left ? 1 : 0);
          if (keyAxis !== 0) s.beamTarget += keyAxis * KEY_TURN_SPEED * dt;
          if (Math.abs(gp.x) > 0.05) s.beamTarget += gp.x * GAMEPAD_TURN_SPEED * dt;
          s.beamTarget = normAngle(s.beamTarget);
          s.beamAngle = normAngle(smoothAngle(s.beamAngle, s.beamTarget, BEAM_FOLLOW_RATE * (s.wideMode ? 0.8 : 1), dt));

          s.spawnTimer -= dt;
          if (s.spawnTimer <= 0) {
            s.spawnTimer = lvl.spawnIntervalSec * (0.85 + Math.random() * 0.3);
            spawnWave(lvl);
          }
          if (lvl.carCabinNoise) {
            s.engineTimer -= dt;
            if (s.engineTimer <= 0) {
              s.engineTimer = 2.6;
              s.waves.push({
                id: s.nextId,
                kind: 'engine',
                icon: 'engine',
                isNoise: true,
                angle: (Math.random() < 0.5 ? -Math.PI / 2 : Math.PI / 2) + (Math.random() - 0.5) * 0.35,
                angVel: 0,
                dist: MAX_DIST,
                speed: 44,
                hp: 1,
                resolved: false,
                phase: 0,
              });
              s.nextId += 1;
            }
          }

          s.nullCd = Math.max(0, s.nullCd - dt);
          if (s.nullCd <= 0) fireNull(cx, cy, unit);

          for (const w of s.waves) {
            if (w.resolved || s.pausedForModal) continue;
            w.angle = normAngle(w.angle + w.angVel * dt);
            w.dist -= w.speed * dt;
            w.phase += dt;
            const arrive = ARRAY_RADIUS + (w.kind === 'boss' ? 16 : 8);
            if (w.dist > arrive) continue;
            const hx = cx + Math.cos(w.angle) * (ARRAY_RADIUS + 14) * unit;
            const hy = cy + Math.sin(w.angle) * (ARRAY_RADIUS + 14) * unit;
            if (w.kind === 'boss') {
              w.dist = 112;
              hurt(hx, hy, 'SIREN IMPACT!');
              continue;
            }
            w.resolved = true;
            if (w.kind === 'voice') {
              if (isCaptured(w.angle, s.beamAngle, s.wideMode)) {
                s.voicesCaptured += 1;
                s.levelProgress += 1;
                s.score += 110;
                s.tags.push({ x: hx, y: hy, text: 'VOX +110', color: '#7DF9FF', life: 0.9 });
                s.ripples.push({ x: cx, y: cy, life: 0, maxLife: 0.6, maxR: 46 * unit * 1.6, color: '#22D3EE' });
                burst(hx, hy, '#22D3EE', 12);
                synthRef.current?.playPoint();
                if (!lvl.isBoss && s.levelProgress >= lvl.targetResolved) {
                  completeCurrentLevel();
                  break;
                }
              } else {
                s.tags.push({ x: hx, y: hy, text: 'FUORI LOBO', color: '#94A3B8', life: 0.7 });
              }
            } else {
              hurt(hx, hy, w.kind === 'engine' ? 'ENG IN ARRAY!' : 'EMI IN ARRAY!');
            }
          }
          s.waves = s.waves.filter((w) => !w.resolved);
        }

        for (const r of s.ripples) r.life += dt;
        s.ripples = s.ripples.filter((r) => r.life < r.maxLife);
        for (const z of s.zaps) z.life -= dt;
        s.zaps = s.zaps.filter((z) => z.life > 0);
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

      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2, prof.dprCap);
        const tw = Math.round(width * dpr);
        const th = Math.round(height * dpr);
        if (canvas.width !== tw || canvas.height !== th) {
          canvas.width = tw;
          canvas.height = th;
        }
        const key = `${width}x${height}@${dpr}`;
        if (!layersRef.current || layersRef.current.key !== key) layersRef.current = buildLayers(width, height, dpr);
        const L = layersRef.current;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.drawImage(L.base, 0, 0);
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          drawFrame(ctx, L, s, geom, unit, prof.enablePostGlow, width, height);
        }
      }

      hudAccum += dt;
      if (hudAccum >= 0.1) {
        hudAccum = 0;
        setHud((h) => {
          if (
            h.score === s.score && h.levelIdx === s.levelIdx && h.levelProgress === s.levelProgress &&
            h.integrity === s.integrity && h.wideMode === s.wideMode && h.gameOver === s.gameOver && h.bossHp === s.bossHp
          ) return h;
          return {
            score: s.score,
            levelIdx: s.levelIdx,
            levelProgress: s.levelProgress,
            integrity: s.integrity,
            wideMode: s.wideMode,
            gameOver: s.gameOver,
            bossHp: s.bossHp,
          };
        });
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [burst, completeCurrentLevel, fireNull, hurt]);

  const currentLvl = LEVELS[hud.levelIdx];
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
        background: 'linear-gradient(180deg, rgba(22, 36, 54, 0.9) 0%, rgba(10, 17, 30, 0.94) 100%)',
        border: '1px solid rgba(0, 230, 255, 0.36)',
      }}
      title={`LV ${currentLvl.level}/${LEVELS.length}`}
    >
      <span style={{ color: '#A5F3FC' }}>
        LV{currentLvl.level}/{LEVELS.length} {currentLvl.isBoss ? `HP${hud.bossHp}` : `${hud.levelProgress}/${currentLvl.targetResolved}`}
      </span>
      <span style={{ color: '#FCD34D' }}>{hud.score}</span>
      <span style={{ color: hud.integrity > 2 ? '#6EE7B7' : '#FCA5A5', letterSpacing: '-0.05em' }}>
        {'●'.repeat(hud.integrity)}
        {'○'.repeat(Math.max(0, 5 - hud.integrity))}
      </span>
    </div>
  );

  const setWide = (v: boolean) => {
    wideHeldRef.current = v;
  };
  const overlayControls = (
    <button
      type="button"
      aria-label="WIDE: tieni premuto per allargare il lobo"
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        setWide(true);
      }}
      onPointerUp={() => setWide(false)}
      onPointerCancel={() => setWide(false)}
      onLostPointerCapture={() => setWide(false)}
      onContextMenu={(e) => e.preventDefault()}
      className="mono"
      style={{
        width: '100%',
        minHeight: 48,
        borderRadius: 12,
        touchAction: 'none',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        fontSize: '0.85rem',
        fontWeight: 900,
        letterSpacing: '0.08em',
        color: hud.wideMode ? '#06202A' : '#A5F3FC',
        background: hud.wideMode
          ? 'linear-gradient(180deg, #7DF9FF 0%, #22D3EE 100%)'
          : 'linear-gradient(180deg, rgba(30, 48, 70, 0.95) 0%, rgba(12, 20, 34, 0.98) 100%)',
        border: '1.5px solid rgba(34, 211, 238, 0.55)',
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.2), 0 4px 12px rgba(0,0,0,0.5)',
        cursor: 'pointer',
      }}
    >
      WIDE · tieni premuto
    </button>
  );

  const overlayBox = (borderColor: string): CSSProperties => ({
    position: 'absolute',
    inset: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 10,
    background: 'rgba(3, 7, 14, 0.7)',
    backdropFilter: 'blur(3px)',
    border: `1.5px solid ${borderColor}`,
  });

  return (
    <ArcadeStage
      title="Beamformer Defender"
      subtitle={`Radar ad array di microfoni · ${currentLvl.subtitle}`}
      tutorialHint="Trascina sul radar per ruotare il lobo: i VOX cyan dentro il lobo si catturano, le EMI rosse vicine al lobo vengono annullate da sole. Tieni WIDE per allargarlo."
      paused={paused}
      onTogglePause={() => setPaused((p) => !p)}
      onStart={() => setPaused(false)}
      onRestart={resetGame}
      hudTop={hudTop}
      overlayControls={overlayControls}
    >
      <div
        ref={containerRef}
        style={{
          position: 'relative',
          width: '100%',
          flex: '1 1 0',
          minHeight: 0,
          borderRadius: 14,
          border: '1.5px solid rgba(212, 175, 55, 0.4)',
          background: '#03060D',
          overflow: 'hidden',
          boxShadow: 'inset 0 0 30px rgba(0, 0, 0, 0.88), 0 12px 30px rgba(2, 6, 14, 0.62)',
        }}
      >
        <button
          type="button"
          className={`btn ${audioActive ? 'btn-primary' : 'btn-ghost'}`}
          onClick={() => setLocalAudioOn((prev) => !prev)}
          aria-pressed={audioActive}
          aria-label="Attiva o disattiva audio"
          style={{ position: 'absolute', top: 4, right: 4, zIndex: 2, minHeight: 40, minWidth: 40, padding: 0, justifyContent: 'center', opacity: 0.8 }}
        >
          {audioActive ? <Volume2 size={16} /> : <VolumeX size={16} />}
        </button>
        <canvas
          ref={canvasRef}
          style={{ position: 'absolute', inset: 0, display: 'block', width: '100%', height: '100%', touchAction: 'none', cursor: 'grab' }}
          onPointerDown={(e) => {
            const s = simRef.current;
            if (s.gameOver || s.pausedForModal || s.paused) return;
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            dragRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
          }}
          onPointerMove={(e) => {
            const d = dragRef.current;
            if (!d || d.id !== e.pointerId) return;
            e.preventDefault();
            const rect = e.currentTarget.getBoundingClientRect();
            const { cx, cy, inner } = radarGeom(sizeRef.current.width, sizeRef.current.height);
            const sx = sizeRef.current.width / Math.max(1, rect.width);
            const sy = sizeRef.current.height / Math.max(1, rect.height);
            const delta = dragAngleDelta(
              (d.x - rect.left) * sx, (d.y - rect.top) * sy,
              (e.clientX - rect.left) * sx, (e.clientY - rect.top) * sy,
              cx, cy, inner * 0.45,
            );
            simRef.current.beamTarget = normAngle(simRef.current.beamTarget + delta);
            d.x = e.clientX;
            d.y = e.clientY;
          }}
          onPointerUp={(e) => {
            if (dragRef.current?.id === e.pointerId) dragRef.current = null;
          }}
          onPointerCancel={(e) => {
            if (dragRef.current?.id === e.pointerId) dragRef.current = null;
          }}
        />

        {paused && !hud.gameOver && !levelModal && (
          <div style={{ ...overlayBox('transparent'), flexDirection: 'column', gap: 8 }}>
            <span className="mono" style={{ fontSize: '1.08rem', fontWeight: 900, color: '#00E6FF', letterSpacing: '0.12em' }}>
              RADAR IN PAUSA
            </span>
            <button type="button" className="btn btn-primary" onClick={() => setPaused(false)} style={{ minHeight: 40, padding: '6px 16px', fontWeight: 700 }}>
              Riprendi
            </button>
          </div>
        )}

        {hud.gameOver && !levelModal && (
          <div style={{ ...overlayBox('transparent'), flexDirection: 'column', gap: 8, textAlign: 'center' }}>
            <div className="row" style={{ color: '#FCA5A5', fontWeight: 800, fontSize: '1.05rem' }}>
              <ShieldAlert size={20} />
              <span>ARRAY SATURATO</span>
            </div>
            <div className="mono" style={{ fontSize: '0.82rem', color: '#CBD5E1' }}>
              SCORE {hud.score} · LIVELLO {currentLvl.level}/{LEVELS.length}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-danger" onClick={handleRetry} style={{ minHeight: 44, padding: '8px 16px', fontWeight: 700 }}>
                <RotateCcw size={16} />
                <span>Riprova livello</span>
              </button>
            </div>
          </div>
        )}

        {levelModal && (
          <div style={overlayBox('transparent')}>
            <div className="card-frame-legendary" data-testid="level-card" style={{ width: 'min(100%, 280px)', maxHeight: '100%' }}>
              <div className="card-frame-inner" style={{ alignItems: 'center', textAlign: 'center', gap: 6, padding: '10px 12px 12px' }}>
                <span className="mono" style={{ fontSize: '0.66rem', letterSpacing: '0.14em', color: '#F6E29C' }}>
                  {levelModal.isVictory ? 'CAMPAGNA COMPLETATA' : `LIVELLO ${levelModal.completedLevel}/${LEVELS.length}`}
                </span>
                <h3 className="collector-title" style={{ fontSize: '1rem', display: 'flex', alignItems: 'center', gap: 6 }}>
                  {levelModal.isVictory ? <Trophy size={18} /> : <Sparkles size={16} />}
                  {LEVELS[levelModal.completedLevel - 1].title}
                </h3>
                <hr className="collector-divider" />
                <div style={{ display: 'flex', gap: 6 }} aria-label={`${levelModal.stars} stelle su 3`}>
                  {[1, 2, 3].map((n) => (
                    <Star
                      key={n}
                      size={30}
                      strokeWidth={1.6}
                      color={n <= levelModal.stars ? '#F6E29C' : '#475569'}
                      fill={n <= levelModal.stars ? '#D4AF37' : 'transparent'}
                      style={{ filter: n <= levelModal.stars ? 'drop-shadow(0 0 6px rgba(212,175,55,0.7))' : 'none' }}
                    />
                  ))}
                </div>
                <div className="mono" style={{ fontSize: '0.8rem', color: '#E2E8F0', lineHeight: 1.45 }}>
                  <div>PUNTI {levelModal.levelScore} · COLPI {levelModal.hits}</div>
                  <div style={{ color: levelModal.newBest ? '#6EE7B7' : '#94A3B8' }}>
                    {levelModal.newBest ? 'NUOVO RECORD ' : 'RECORD '}
                    {levelModal.best.score} · ★★★ senza colpi
                  </div>
                </div>
                <p className="collector-tagline" style={{ fontSize: '0.72rem' }}>
                  {levelModal.stars === 3
                    ? 'Lobo chirurgico. Nessuna EMI è sfuggita.'
                    : levelModal.stars === 2
                      ? 'Buono. Qualche disturbo ha bussato.'
                      : 'Ce l’hai fatta, con qualche ammaccatura.'}
                </p>
                <div style={{ display: 'flex', gap: 8, marginTop: 2, width: '100%' }}>
                  <button type="button" className="btn btn-ghost" onClick={handleRetry} style={{ flex: 1, minHeight: 44, padding: '6px 10px', fontWeight: 700, justifyContent: 'center' }}>
                    <RotateCcw size={15} />
                    <span>Riprova</span>
                  </button>
                  <button type="button" className="btn btn-primary" onClick={handleNextLevel} style={{ flex: 1.2, minHeight: 44, padding: '6px 10px', fontWeight: 700, justifyContent: 'center' }}>
                    <span>{levelModal.isVictory ? 'Da capo' : 'Avanti'}</span>
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </ArcadeStage>
  );
}

interface DrawSim {
  levelIdx: number;
  beamAngle: number;
  sweepAngle: number;
  wideMode: boolean;
  nullCd: number;
  nullCdMax: number;
  gameOver: boolean;
  totalTime: number;
  waves: IncomingWave[];
  ripples: Ripple[];
  zaps: Zap[];
  particles: Particle[];
  tags: FloatingTag[];
}

function drawTagText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, alpha: number): void {
  ctx.globalAlpha = alpha;
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(3,7,14,0.92)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.globalAlpha = 1;
}

function drawFrame(
  ctx: CanvasRenderingContext2D,
  L: Layers,
  s: DrawSim,
  geom: ReturnType<typeof radarGeom>,
  unit: number,
  glow: boolean,
  width: number,
  height: number,
): void {
  const { cx, cy, inner } = geom;
  const wide = s.wideMode;
  const hubR = ARRAY_RADIUS * unit;
  const patR = inner * 0.8;
  const beam = s.beamAngle;
  const capHalf = captureHalfAngle(wide);
  const nullHalf = nullHalfAngle(wide);

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, inner - 1, 0, TWO_PI);
  ctx.clip();

  // sweep trail
  if (glow) {
    for (let i = 0; i < 8; i += 1) {
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, inner, s.sweepAngle - (i + 1) * 0.07, s.sweepAngle - i * 0.07);
      ctx.closePath();
      ctx.fillStyle = `rgba(34,211,238,${0.075 - i * 0.009})`;
      ctx.fill();
    }
  }

  // null zone: faint amber wedge
  const nz = ctx.createRadialGradient(cx, cy, hubR, cx, cy, 124 * unit);
  nz.addColorStop(0, 'rgba(251,191,36,0.0)');
  nz.addColorStop(1, 'rgba(251,191,36,0.13)');
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, 124 * unit, beam - nullHalf, beam + nullHalf);
  ctx.closePath();
  ctx.fillStyle = nz;
  ctx.fill();
  ctx.strokeStyle = 'rgba(251,191,36,0.35)';
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 4]);
  for (const sgn of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(beam + sgn * nullHalf) * hubR, cy + Math.sin(beam + sgn * nullHalf) * hubR);
    ctx.lineTo(cx + Math.cos(beam + sgn * nullHalf) * 124 * unit, cy + Math.sin(beam + sgn * nullHalf) * 124 * unit);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // polar beam pattern: array factor with main lobe and side lobes
  const steps = 200;
  ctx.beginPath();
  for (let i = 0; i <= steps; i += 1) {
    const th = (i / steps) * TWO_PI - Math.PI;
    const r = hubR + patternGain(th, wide) * (patR - hubR);
    const a = beam + th;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  const pg = ctx.createRadialGradient(cx, cy, hubR, cx, cy, patR);
  pg.addColorStop(0, 'rgba(34,211,238,0.06)');
  pg.addColorStop(1, wide ? 'rgba(125,249,255,0.42)' : 'rgba(34,211,238,0.36)');
  ctx.fillStyle = pg;
  ctx.fill();
  if (glow) {
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(34,211,238,0.16)';
    ctx.stroke();
  }
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = '#8CF6FF';
  ctx.lineJoin = 'round';
  ctx.stroke();
  // -6 dB capture edges
  ctx.strokeStyle = 'rgba(224,250,255,0.5)';
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 3]);
  for (const sgn of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(beam + sgn * capHalf) * hubR, cy + Math.sin(beam + sgn * capHalf) * hubR);
    ctx.lineTo(cx + Math.cos(beam + sgn * capHalf) * patR, cy + Math.sin(beam + sgn * capHalf) * patR);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // null zaps (hub to target)
  for (const z of s.zaps) {
    const a = z.life / 0.28;
    ctx.strokeStyle = `rgba(253,230,138,${a})`;
    ctx.lineWidth = 2.5 * a + 0.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(z.angle) * hubR, cy + Math.sin(z.angle) * hubR);
    ctx.lineTo(cx + Math.cos(z.angle) * z.dist * unit, cy + Math.sin(z.angle) * z.dist * unit);
    ctx.stroke();
  }
  ctx.restore();

  // array hub: mics (WIDE lights only half of them) and null recharge ring
  const mics = 8;
  for (let i = 0; i < mics; i += 1) {
    const a = beam + (i / mics) * TWO_PI;
    const active = !wide || i % 2 === 0;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * hubR, cy + Math.sin(a) * hubR, 2.6, 0, TWO_PI);
    ctx.fillStyle = active ? '#F6E29C' : '#4B5563';
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  const cdFrac = s.nullCdMax > 0 ? 1 - Math.min(1, s.nullCd / s.nullCdMax) : 1;
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = 'rgba(251,191,36,0.22)';
  ctx.beginPath();
  ctx.arc(cx, cy, hubR * 0.78, 0, TWO_PI);
  ctx.stroke();
  ctx.strokeStyle = cdFrac >= 1 ? '#FDE68A' : '#F59E0B';
  ctx.beginPath();
  ctx.arc(cx, cy, hubR * 0.78, -Math.PI / 2, -Math.PI / 2 + cdFrac * TWO_PI);
  ctx.stroke();
  // beam direction pointer on the hub
  ctx.beginPath();
  ctx.moveTo(cx + Math.cos(beam) * (hubR + 4), cy + Math.sin(beam) * (hubR + 4));
  ctx.lineTo(cx + Math.cos(beam + 0.35) * (hubR - 1), cy + Math.sin(beam + 0.35) * (hubR - 1));
  ctx.lineTo(cx + Math.cos(beam - 0.35) * (hubR - 1), cy + Math.sin(beam - 0.35) * (hubR - 1));
  ctx.closePath();
  ctx.fillStyle = '#7DF9FF';
  ctx.fill();

  // sources
  ctx.font = '800 10px ui-monospace, Menlo, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const w of s.waves) {
    const x = cx + Math.cos(w.angle) * w.dist * unit;
    const y = cy + Math.sin(w.angle) * w.dist * unit;
    const isBoss = w.kind === 'boss';
    const r = isBoss ? BOSS_R : SPRITE_R;
    const col = ICON_RIM[w.icon];
    const g = w.kind === 'voice' ? L.glowCyan : L.glowRed;
    const gs = r * 2.4;
    ctx.globalAlpha = 0.7 + 0.3 * Math.sin(w.phase * 6);
    ctx.drawImage(g, x - gs / 2, y - gs / 2, gs, gs);
    ctx.globalAlpha = 1;
    // radiating wave rings
    for (let k = 0; k < 2; k += 1) {
      const ph = (w.phase * 0.9 + k * 0.5) % 1;
      ctx.globalAlpha = (1 - ph) * 0.5;
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(x, y, r + 2 + ph * 12, 0, TWO_PI);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    const sp = L.sprites[w.icon];
    const side = (r + 3) * 2;
    ctx.drawImage(sp, x - side / 2, y - side / 2, side, side);
    drawTagText(ctx, isBoss ? ICON_LABEL.boss : ICON_LABEL[w.icon], x, y + r + 9, w.kind === 'voice' ? '#9BF3FF' : '#FDBA9B', 1);
    if (isBoss) {
      const bw = 56;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(x - bw / 2, y - r - 10, bw, 5);
      ctx.fillStyle = '#EF4444';
      ctx.fillRect(x - bw / 2 + 0.5, y - r - 9.5, (bw - 1) * (w.hp / BOSS_MAX_HP), 4);
    }
  }

  // ripples, particles
  for (const rp of s.ripples) {
    const t = rp.life / rp.maxLife;
    ctx.globalAlpha = (1 - t) * 0.85;
    ctx.strokeStyle = rp.color;
    ctx.lineWidth = 2.4 * (1 - t) + 0.6;
    ctx.beginPath();
    ctx.arc(rp.x, rp.y, 6 + (rp.maxR - 6) * (1 - (1 - t) * (1 - t)), 0, TWO_PI);
    ctx.stroke();
    ctx.globalAlpha = (1 - t) * 0.4;
    ctx.beginPath();
    ctx.arc(rp.x, rp.y, 3 + (rp.maxR * 0.6) * t, 0, TWO_PI);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  for (const pt of s.particles) {
    ctx.globalAlpha = 1 - pt.life / pt.maxLife;
    ctx.fillStyle = pt.color;
    ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
  }
  ctx.globalAlpha = 1;
  ctx.font = '800 11px ui-monospace, Menlo, Consolas, monospace';
  for (const t of s.tags) drawTagText(ctx, t.text, t.x, t.y, t.color, Math.min(1, t.life * 2));

  if (s.totalTime < 7 && s.levelIdx === 0 && !s.gameOver) {
    ctx.font = '700 11px ui-sans-serif, system-ui, sans-serif';
    drawTagText(ctx, 'Trascina per ruotare il lobo', width / 2, height - 12, '#CFFAFE', Math.min(1, (7 - s.totalTime) / 2));
  }
}
