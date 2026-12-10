import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { ChevronRight, RotateCcw, Shield, Sparkles, Star, Trophy } from 'lucide-react';
import { ArcadeStage } from '../../components/ArcadeStage';
import { pollPrimaryGamepad } from '../../hooks/useGamepad';
import { ChiptuneSynth } from '../../utils/chiptune';
import { AdaptiveQualityMonitor } from '../../utils/adaptiveQuality';
import type { QualityTier } from '../../utils/adaptiveQuality';
import { safeGetJson, safeSetJson } from '../../utils/storage';
import {
  BOSS_VALUE, BUG_INFO, LEVELS, LIFE_BONUS, MINION_VALUE, POWERUP_SECONDS, POWERUP_TOAST, WORLD_W,
  applyDrag, clamp, comboMultiplier, enemyFireInterval, fireInterval, formationSlots, formationSpeed, levelDef,
  livesForLevel, mergeBestScore, parScore, pickPowerUp, shipBounds, shouldDropPowerUp, starsFromScore,
  stepFormation, worldHeightFor,
} from './buginvaders/bugLogic';
import type { BestRecord, BossKind, BugKind, PowerUpKind } from './buginvaders/bugLogic';
import { BOSS_H, BOSS_W, BUG_COLORS, bugIconUrls, buildSprites } from './buginvaders/sprites';
import type { SpriteSet } from './buginvaders/sprites';

type Phase = 'intro' | 'playing' | 'cleared' | 'lost' | 'won';
type Weapon = 'SINGLE' | 'DOUBLE' | 'TRIPLE' | 'BEAM';

interface Enemy {
  id: number; kind: BugKind; slotX: number; slotY: number; x: number; y: number; hp: number; maxHp: number;
  phase: number; mode: 'form' | 'dive' | 'ret'; minion: boolean; hit: number; oy: number; vx: number;
}
interface Bolt { x: number; y: number; vx: number; vy: number; w: Weapon; pierce: boolean; hit: Set<number> | null }
interface EBolt { x: number; y: number; vx: number; vy: number; kind: BugKind | 'boss' }
interface Cap { x: number; y: number; kind: PowerUpKind; t: number }
interface Slice { x: number; y: number; w: number; h: number; dx: number; life: number; max: number; color: string }
interface Part { px: boolean; gi: number; x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; rot: number; vr: number; color: string; debris: boolean }
interface Ring { x: number; y: number; life: number; max: number; r: number }
interface Boss { active: boolean; x: number; y: number; ty: number; hp: number; maxHp: number; dir: 1 | -1; fireT: number; minionT: number; capT: number; hit: number; kind: BossKind; alt: number }

const BEST_KEY = 'bug-invaders-best-v2';
const GUARD_MS = 700;
const COMBO_WINDOW = 1.5;

const POWER_LABEL: Record<PowerUpKind, string> = { DOUBLE: 'DOPPIO', TRIPLE: 'TRIPLO', BEAM: 'RAGGIO', SHIELD: 'SCUDO' };

const mono: CSSProperties = { fontFamily: 'JetBrains Mono, monospace' };

function newBoss(): Boss {
  return { active: false, x: WORLD_W / 2, y: -40, ty: 78, hp: 0, maxHp: 1, dir: 1, fireT: 1.2, minionT: 6, capT: 9, hit: 0, kind: 'monolith', alt: 0 };
}

export function BugInvadersGame() {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const synthRef = useRef<ChiptuneSynth | null>(null);
  const spritesRef = useRef<SpriteSet | null>(null);
  const qualityRef = useRef(new AdaptiveQualityMonitor());
  const keysRef = useRef<Set<string>>(new Set());
  const dragRef = useRef<{ id: number; x: number; y: number } | null>(null);
  const prevPadRef = useRef({ actionA: false, pausePressed: false });
  const endAtRef = useRef(0);
  const runTotalRef = useRef(0);
  const idRef = useRef(1);

  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  pausedRef.current = paused;
  const [begun, setBegun] = useState(false);
  const begunRef = useRef(false);
  const [tier, setTier] = useState<QualityTier>(() => qualityRef.current.getProfile().tier);
  const [dims, setDims] = useState({ cssW: 0, cssH: 0, worldH: 480, scale: 1 });
  const dimsRef = useRef(dims);
  dimsRef.current = dims;

  const [phase, setPhase] = useState<Phase>('intro');
  const phaseRef = useRef<Phase>('intro');
  const [level, setLevel] = useState(1);
  const [endInfo, setEndInfo] = useState<{ stars: number; score: number; par: number; best: BestRecord; newBest: boolean; lives: number; total: number } | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const [hud, setHud] = useState({ wave: 1, waves: 1, score: 0, lives: 3, weapon: 'SINGLE' as Weapon, wLeft: 0, shield: 0, bossHp: 0, bossMax: 1, mult: 1 });
  const icons = useMemo(() => bugIconUrls(), []);

  const sim = useRef({
    level: 1, score: 0, lives: 3, px: WORLD_W / 2, py: 440, pvx: 0, invuln: 0, shield: 0, weapon: 'SINGLE' as Weapon, wLeft: 0,
    fireCd: 0, time: 0, fx: 0, fy: 0, dir: 1 as 1 | -1, total: 1, enemyT: 1, diveT: 5, streak: 0, comboT: 0, sinceDrop: 0,
    endTimer: 0, killed: false, wave: 0, waveDelay: 0, bossPending: false, slices: [] as Slice[],
    enemies: [] as Enemy[], bolts: [] as Bolt[], ebolts: [] as EBolt[], caps: [] as Cap[], parts: [] as Part[], rings: [] as Ring[],
    boss: newBoss(), flashes: [] as Ring[],
  });

  const setPhaseBoth = useCallback((p: Phase) => { phaseRef.current = p; setPhase(p); }, []);

  const showToast = useCallback((text: string) => {
    const id = Date.now();
    setToast({ id, text });
    window.setTimeout(() => setToast((t) => (t && t.id === id ? null : t)), 1400);
  }, []);

  /** Puts the enemies of a wave on the field. Waves after the first fly in from the top. */
  const spawnWave = useCallback((lv: number, wi: number) => {
    const s = sim.current;
    const slots = formationSlots(lv, wi);
    s.total = Math.max(1, slots.length);
    s.fx = 0; s.fy = 0; s.dir = wi % 2 ? -1 : 1; s.enemyT = 1.4;
    const made = slots.map((sl, i) => ({
      id: idRef.current++, kind: sl.kind, slotX: sl.x, slotY: sl.y, x: sl.x, y: sl.y, hp: sl.hp, maxHp: sl.hp,
      phase: (sl.row * 0.9 + sl.col * 0.7 + i * 0.05) % (Math.PI * 2), mode: (wi > 0 ? 'ret' : 'form') as Enemy['mode'], minion: false, hit: 0,
      oy: wi > 0 ? -(sl.y + 40 + sl.row * 22) : 0, vx: 0,
    }));
    s.enemies = [...s.enemies.filter((e) => e.minion), ...made];
  }, []);

  const startLevel = useCallback((lv: number) => {
    const s = sim.current;
    const def = levelDef(lv);
    const slots = formationSlots(lv, 0);
    s.level = lv; s.score = 0; s.lives = livesForLevel(lv); s.invuln = 1; s.shield = 0; s.weapon = 'SINGLE'; s.wLeft = 0;
    s.fireCd = 0.3; s.time = 0; s.fx = 0; s.fy = 0; s.dir = 1; s.total = Math.max(1, slots.length); s.enemyT = 1.6; s.diveT = 5;
    s.streak = 0; s.comboT = 0; s.sinceDrop = 0; s.endTimer = 0; s.killed = false;
    s.wave = 0; s.waveDelay = 0; s.bossPending = !!def.boss; s.slices = []; s.enemies = [];
    spawnWave(lv, 0);
    s.bolts = []; s.ebolts = []; s.caps = []; s.parts = []; s.rings = []; s.flashes = [];
    s.boss = newBoss();
    const b = shipBounds(dimsRef.current.worldH);
    s.px = WORLD_W / 2; s.py = b.maxY - 10; s.pvx = 0;
    setLevel(lv);
    setEndInfo(null);
    setPhaseBoth('intro');
  }, [setPhaseBoth, spawnWave]);

  useEffect(() => { startLevel(1); }, [startLevel]);

  const begin = useCallback(() => {
    if (begunRef.current && phaseRef.current === 'intro') setPhaseBoth('playing');
  }, [setPhaseBoth]);

  const retry = useCallback(() => {
    if (performance.now() < endAtRef.current) return;
    startLevel(sim.current.level);
  }, [startLevel]);

  const next = useCallback(() => {
    if (performance.now() < endAtRef.current) return;
    if (phaseRef.current === 'won') { runTotalRef.current = 0; startLevel(1); } else startLevel(sim.current.level + 1);
  }, [startLevel]);

  const restartLevel = useCallback(() => { setPaused(false); startLevel(sim.current.level); }, [startLevel]);

  // audio
  useEffect(() => {
    const synth = new ChiptuneSynth();
    synthRef.current = synth;
    synth.startMusic('arcade-pulse');
    return () => { synth.dispose(); synthRef.current = null; };
  }, []);
  useEffect(() => { synthRef.current?.setLocalMuted(paused); }, [paused]);
  const sfx = useCallback((n: 'Hit' | 'Fail' | 'Win' | 'Powerup' | 'LevelUp') => {
    const sy = synthRef.current;
    if (!sy) return;
    if (n === 'Hit') sy.playHit(); else if (n === 'Fail') sy.playFail(); else if (n === 'Win') sy.playWin();
    else if (n === 'Powerup') sy.playPowerup(); else sy.playLevelUp();
  }, []);

  // keyboard
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'a', 'd', 'w', 's'].includes(k)) {
        keysRef.current.add(k);
        e.preventDefault();
      } else if (k === ' ' || k === 'enter') {
        const p = phaseRef.current;
        if (p === 'intro') { e.preventDefault(); begin(); }
        else if (p === 'cleared' || p === 'won') { e.preventDefault(); next(); }
        else if (p === 'lost') { e.preventDefault(); retry(); }
      } else if (k === 'p') setPaused((v) => !v);
    };
    const up = (e: KeyboardEvent) => keysRef.current.delete(e.key.toLowerCase());
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, [begin, next, retry]);

  // measure the box (observe the box, never the canvas)
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const update = () => {
      const bw = el.clientWidth, bh = el.clientHeight;
      if (bw <= 0 || bh <= 0) return;
      const worldH = worldHeightFor(bw, bh);
      const scale = Math.min(bw / WORLD_W, bh / worldH);
      const cssW = Math.floor(WORLD_W * scale), cssH = Math.floor(worldH * scale);
      setDims((p) => (p.cssW === cssW && p.cssH === cssH && p.worldH === worldH ? p : { cssW, cssH, worldH, scale: cssW / WORLD_W }));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // canvas backing store + sprites (pre-rendered once per size / quality tier)
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv || dims.cssW <= 0) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1, qualityRef.current.getProfile().dprCap);
    cv.width = Math.round(dims.cssW * dpr);
    cv.height = Math.round(dims.cssH * dpr);
    spritesRef.current = buildSprites(dims.scale * dpr, cv.width, cv.height);
    const b = shipBounds(dims.worldH);
    const s = sim.current;
    s.py = clamp(s.py, b.minY, b.maxY);
  }, [dims, tier]);

  // pointer: drag anywhere, relative movement
  const onPointerDown = (e: React.PointerEvent) => {
    if (phaseRef.current !== 'playing' || pausedRef.current) return;
    if ((e.target as HTMLElement).closest('button')) return;
    dragRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* ignore */ }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d || d.id !== e.pointerId || phaseRef.current !== 'playing' || pausedRef.current) return;
    const sc = dimsRef.current.scale || 1;
    const s = sim.current;
    const p = applyDrag({ x: s.px, y: s.py }, (e.clientX - d.x) / sc, (e.clientY - d.y) / sc, 1.4, shipBounds(dimsRef.current.worldH));
    s.pvx = (p.x - s.px) * 30;
    s.px = p.x; s.py = p.y;
    d.x = e.clientX; d.y = e.clientY;
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (dragRef.current?.id === e.pointerId) dragRef.current = null;
  };

  // main loop
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let hudAcc = 0;
    let bgT = 0;

    const explode = (x: number, y: number, color: string, big: boolean) => {
      const s = sim.current;
      const ps = qualityRef.current.getProfile().particleScale;
      const nSpark = Math.round((big ? 26 : 10) * ps), nDeb = Math.round((big ? 14 : 5) * ps);
      for (let i = 0; i < nSpark && s.parts.length < 160; i += 1) {
        const a = Math.random() * Math.PI * 2, v = (big ? 60 : 40) + Math.random() * (big ? 150 : 90);
        s.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.35 + Math.random() * 0.3, max: 0.65, size: 1, rot: 0, vr: 0, color: Math.random() < 0.4 ? '#FFE9A0' : color, debris: false, px: false, gi: 0 });
      }
      for (let i = 0; i < nDeb && s.parts.length < 160; i += 1) {
        const a = Math.random() * Math.PI * 2, v = 30 + Math.random() * 100;
        s.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30, life: 0.7 + Math.random() * 0.5, max: 1.2, size: (big ? 2.5 : 1.6) + Math.random() * 1.6, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 14, color, debris: true, px: false, gi: Math.floor(Math.random() * 7) });
      }
      // glitch shatter: square pixels and chromatic slices
      const nPix = Math.round((big ? 34 : 14) * ps);
      for (let i = 0; i < nPix && s.parts.length < 200; i += 1) {
        const a = Math.random() * Math.PI * 2, v = 30 + Math.random() * (big ? 170 : 110);
        s.parts.push({ x: x + (Math.random() - 0.5) * 10, y: y + (Math.random() - 0.5) * 8, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 20, life: 0.35 + Math.random() * 0.45, max: 0.8, size: (big ? 1.6 : 1.2) + Math.random() * 1.8, rot: 0, vr: 0, color: Math.random() < 0.25 ? '#FFFFFF' : color, debris: false, px: true, gi: 0 });
      }
      const nSl = big ? 6 : 3;
      for (let i = 0; i < nSl && s.slices.length < 30; i += 1) {
        s.slices.push({ x: x - 8 - Math.random() * 10, y: y + (Math.random() - 0.5) * (big ? 30 : 18), w: 14 + Math.random() * (big ? 34 : 18), h: 1 + Math.random() * 2.2, dx: (Math.random() - 0.5) * 22, life: 0.22, max: 0.22, color: i % 2 ? '0,230,255' : '255,60,140' });
      }
      s.rings.push({ x, y, life: 0.4, max: 0.4, r: big ? 56 : 24 });
      s.flashes.push({ x, y, life: 0.25, max: 0.25, r: big ? 70 : 34 });
    };

    const hurtPlayer = () => {
      const s = sim.current;
      if (s.invuln > 0 || s.endTimer > 0) return;
      s.streak = 0;
      if (s.shield > 0) {
        s.shield -= 1; s.invuln = 0.5; sfx('Hit');
        return;
      }
      s.lives -= 1; s.invuln = 1.8; s.weapon = 'SINGLE'; s.wLeft = 0;
      explode(s.px, s.py, '#00E6FF', false);
      s.ebolts = s.ebolts.filter((b) => Math.abs(b.x - s.px) > 40 || Math.abs(b.y - s.py) > 60);
      if (s.lives <= 0) {
        explode(s.px, s.py, '#FFB347', true);
        sfx('Fail');
        endAtRef.current = performance.now() + GUARD_MS;
        setPhaseBoth('lost');
      } else sfx('Hit');
    };

    const addScore = (base: number) => {
      const s = sim.current;
      s.streak += 1; s.comboT = COMBO_WINDOW;
      s.score += base * comboMultiplier(s.streak);
    };

    const maybeDrop = (x: number, y: number, force = false) => {
      const s = sim.current;
      s.sinceDrop += 1;
      if (force || shouldDropPowerUp(Math.random(), s.sinceDrop)) {
        s.sinceDrop = 0;
        s.caps.push({ x: clamp(x, 18, WORLD_W - 18), y, kind: pickPowerUp(Math.random()), t: 0 });
      }
    };

    const finish = () => {
      const s = sim.current;
      s.score += s.lives * LIFE_BONUS;
      const stars = starsFromScore(s.level, s.score);
      const map = safeGetJson<Record<string, BestRecord>>(BEST_KEY, {});
      const { record, newBest } = mergeBestScore(map[String(s.level)], s.score, stars);
      safeSetJson(BEST_KEY, { ...map, [String(s.level)]: record });
      runTotalRef.current += s.score;
      setEndInfo({ stars, score: s.score, par: parScore(s.level), best: record, newBest, lives: s.lives, total: runTotalRef.current });
      endAtRef.current = performance.now() + GUARD_MS;
      sfx(s.level >= LEVELS.length ? 'Win' : 'LevelUp');
      setPhaseBoth(s.level >= LEVELS.length ? 'won' : 'cleared');
    };

    const fireEnemy = (x: number, y: number, kind: BugKind | 'boss', aim: number, speed: number, spread = 0) => {
      const s = sim.current;
      if (s.ebolts.length > 18) return;
      const dx = s.px - x, dy = Math.max(30, s.py - y);
      const d = Math.hypot(dx, dy);
      s.ebolts.push({ x, y, vx: (dx / d) * speed * aim + spread * speed, vy: speed * (1 - 0.1 * aim) , kind });
    };

    const update = (dt: number) => {
      const s = sim.current;
      const H = dimsRef.current.worldH;
      const b = shipBounds(H);
      s.time += dt;
      // keyboard / gamepad movement
      let mx = 0, my = 0;
      const ks = keysRef.current;
      if (ks.has('arrowleft') || ks.has('a')) mx -= 1;
      if (ks.has('arrowright') || ks.has('d')) mx += 1;
      if (ks.has('arrowup') || ks.has('w')) my -= 1;
      if (ks.has('arrowdown') || ks.has('s')) my += 1;
      const pad = pollPrimaryGamepad();
      if (pad.connected) { mx += pad.x; my += pad.y; }
      if (mx || my) {
        const p = applyDrag({ x: s.px, y: s.py }, mx * 230 * dt, my * 200 * dt, 1, b);
        s.pvx = (p.x - s.px) / Math.max(dt, 0.001);
        s.px = p.x; s.py = p.y;
      } else s.pvx *= 0.85;
      s.invuln = Math.max(0, s.invuln - dt);
      s.comboT -= dt;
      if (s.comboT <= 0) s.streak = 0;
      if (s.wLeft > 0) { s.wLeft -= dt; if (s.wLeft <= 0) { s.weapon = 'SINGLE'; s.wLeft = 0; } }

      // auto fire
      s.fireCd -= dt;
      if (s.fireCd <= 0 && s.endTimer <= 0) {
        s.fireCd = fireInterval(s.weapon);
        const y = s.py - 22;
        const push = (dx: number, vx: number, w: Weapon, pierce = false) =>
          s.bolts.push({ x: s.px + dx, y, vx, vy: pierce ? -560 : -480, w, pierce, hit: pierce ? new Set() : null });
        if (s.weapon === 'DOUBLE') { push(-5, 0, 'DOUBLE'); push(5, 0, 'DOUBLE'); }
        else if (s.weapon === 'TRIPLE') { push(0, 0, 'TRIPLE'); push(-3, -85, 'TRIPLE'); push(3, 85, 'TRIPLE'); }
        else if (s.weapon === 'BEAM') push(0, 0, 'BEAM', true);
        else push(0, 0, 'SINGLE');
      }
      for (const bo of s.bolts) { bo.x += bo.vx * dt; bo.y += bo.vy * dt; }
      s.bolts = s.bolts.filter((bo) => bo.y > -30 && bo.x > -10 && bo.x < WORLD_W + 10);

      // formation
      const form = s.enemies.filter((e) => !e.minion && e.mode !== 'dive');
      if (form.length) {
        let mn = 1e9, mxb = -1e9;
        for (const e of form) { mn = Math.min(mn, e.slotX); mxb = Math.max(mxb, e.slotX); }
        const alive = s.enemies.filter((e) => !e.minion).length;
        const st = stepFormation({ fx: s.fx, fy: s.fy, dir: s.dir }, mn, mxb, formationSpeed(s.level, alive, s.total), dt, H * 0.12 + 12);
        s.fx = st.fx; s.fy = st.fy; s.dir = st.dir;
      }
      const t = s.time;
      for (const e of s.enemies) {
        e.hit = Math.max(0, e.hit - dt);
        if (e.mode === 'dive') {
          e.y += (e.minion ? 120 : 135 + s.level * 6) * dt;
          const tx = s.px + Math.sin(t * 3 + e.phase) * 26;
          e.vx += (clamp(tx - e.x, -60, 60) - e.vx) * Math.min(1, dt * 3);
          e.x += e.vx * dt;
          if (e.y > H + 24) {
            if (e.minion) e.hp = -99;
            else { e.mode = 'ret'; e.oy = -(e.slotY + s.fy + 44); }
          }
        } else {
          const wob = e.kind === 'RaceCond' ? 4 : e.kind === 'Heisenbug' ? 6 : 2.5;
          if (e.mode === 'ret') { e.oy = Math.min(0, e.oy + 150 * dt); if (e.oy >= 0) e.mode = 'form'; }
          e.x = e.slotX + s.fx + Math.sin(t * 2 + e.phase) * wob;
          e.y = e.slotY + s.fy + Math.sin(t * 1.6 + e.phase * 1.3) * 2 + e.oy;
        }
      }
      s.enemies = s.enemies.filter((e) => e.hp > -50);

      // enemy fire + dives
      if (s.endTimer <= 0) {
        s.enemyT -= dt;
        const formEn = s.enemies.filter((e) => e.mode === 'form' && !e.minion);
        if (s.enemyT <= 0 && formEn.length) {
          s.enemyT = enemyFireInterval(s.level) * (0.7 + Math.random() * 0.6);
          // lowest enemy of a random column shoots
          const e = formEn[Math.floor(Math.random() * formEn.length)];
          const low = formEn.filter((o) => Math.abs(o.slotX - e.slotX) < 1).sort((a, c) => c.y - a.y)[0] ?? e;
          fireEnemy(low.x, low.y + 10, low.kind, s.level >= 2 ? 0.35 : 0, low.kind === 'MemLeak' ? 105 : 135 + s.level * 6);
        }
        s.diveT -= dt;
        if (s.diveT <= 0 && formEn.length) {
          s.diveT = Math.max(2.2, 6 - s.level * 0.7) * (0.8 + Math.random() * 0.5);
          const cand = formEn.filter((e) => e.kind === 'RaceCond' || (s.level >= 2 && e.kind === 'Heisenbug'));
          if (cand.length) { const e = cand[Math.floor(Math.random() * cand.length)]; e.mode = 'dive'; e.vx = 0; }
        }
      }

      // waves and boss entrance
      let bs = s.boss;
      const ldef = levelDef(s.level);
      if (phaseRef.current === 'playing' && !s.killed) {
        const foes = s.enemies.filter((e) => !e.minion).length;
        if (s.waveDelay > 0) {
          s.waveDelay -= dt;
          if (s.waveDelay <= 0) { s.waveDelay = 0; spawnWave(s.level, s.wave); }
        } else if (foes === 0 && s.endTimer <= 0) {
          if (s.wave + 1 < ldef.waves.length) {
            maybeDrop(WORLD_W / 2, 40, s.wave % 2 === 0);
            s.wave += 1; s.waveDelay = 1.1; s.ebolts = [];
            showToast(`ONDA ${s.wave + 1}/${ldef.waves.length}`);
          } else if (s.bossPending && ldef.boss) {
            s.bossPending = false; s.ebolts = [];
            s.boss = { ...newBoss(), active: true, ty: ldef.boss.y, hp: ldef.boss.hp, maxHp: ldef.boss.hp, kind: ldef.boss.kind, fireT: 2 };
            bs = s.boss;
            maybeDrop(WORLD_W / 2, 40, true);
            showToast(ldef.boss.kind === 'siren' ? 'PRODUCTION INCIDENT!' : ldef.boss.kind === 'omega' ? 'MONOLITH OMEGA!' : 'LEGACY MONOLITH!');
          }
        }
      }
      // boss
      if (bs.active) {
        const bk = bs.kind;
        bs.hit = Math.max(0, bs.hit - dt);
        bs.y += clamp(bs.ty - bs.y, -60 * dt, 60 * dt);
        bs.x += bs.dir * ((bk === 'omega' ? 70 : bk === 'siren' ? 58 : 46) + (1 - bs.hp / bs.maxHp) * 36) * dt;
        if (bs.x > WORLD_W - 82) bs.dir = -1;
        if (bs.x < 82) bs.dir = 1;
        if (s.endTimer <= 0 && bs.y > bs.ty - 6) {
          bs.fireT -= dt;
          if (bs.fireT <= 0) {
            bs.fireT = bk === 'omega' ? 0.95 : bk === 'siren' ? 1.1 : 1.25;
            bs.alt += 1;
            if (bk === 'siren' && bs.alt % 3 === 0) {
              // alarm sweep: a wide fan of slow errors
              for (let i = 0; i < 7; i += 1) s.ebolts.push({ x: bs.x, y: bs.y + 22, vx: (i - 3) * 30, vy: 112, kind: 'boss' });
            } else {
              const n = bk === 'omega' ? 5 : bk === 'siren' ? 4 : 3;
              for (let i = 0; i < n; i += 1) fireEnemy(bs.x, bs.y + 24, 'boss', 0.25, 120, (i - (n - 1) / 2) * 0.3);
            }
          }
          bs.minionT -= dt;
          if (bs.minionT <= 0 && bk !== 'omega') {
            bs.minionT = bk === 'siren' ? 5.5 : 8;
            for (const dx of [-30, 30]) s.enemies.push({ id: idRef.current++, kind: bk === 'siren' ? 'RaceCond' : 'NullPtr', slotX: bs.x + dx, slotY: bs.y, x: bs.x + dx, y: bs.y + 20, hp: 1, maxHp: 1, phase: Math.random() * 6, mode: 'dive', minion: true, hit: 0, oy: 0, vx: dx });
          }
          bs.capT -= dt;
          if (bs.capT <= 0) { bs.capT = 14; maybeDrop(bs.x, bs.y + 30, true); }
        }
      }

      // player bolts vs enemies / boss
      for (const bo of s.bolts) {
        const half = bo.w === 'BEAM' ? 7 : 3;
        for (const e of s.enemies) {
          if (e.hp <= 0 || Math.abs(bo.x - e.x) > 12 + half || Math.abs(bo.y - e.y) > 12) continue;
          if (bo.hit) { if (bo.hit.has(e.id)) continue; bo.hit.add(e.id); } else bo.y = -100;
          e.hp -= 1; e.hit = 0.1;
          if (e.hp <= 0) {
            explode(e.x, e.y, BUG_COLORS[e.kind], false);
            addScore(e.minion ? MINION_VALUE : BUG_INFO[e.kind].value);
            maybeDrop(e.x, e.y);
            sfx('Hit');
          }
          if (!bo.hit) break;
        }
        if (bs.active && bo.y > -90 && Math.abs(bo.x - bs.x) < BOSS_W / 2 - 6 + half && Math.abs(bo.y - bs.y) < BOSS_H / 2 - 12) {
          if (bo.hit) { if (bo.hit.has(-1)) continue; bo.hit.add(-1); } else bo.y = -100;
          bs.hp -= 1; bs.hit = 0.05;
          if (bs.hp % 6 === 0) explode(bo.x, bs.y + 18, '#FFB347', false);
          if (bs.hp <= 0) {
            bs.active = false;
            explode(bs.x, bs.y, '#FFB347', true); explode(bs.x - 40, bs.y, '#00E6FF', true); explode(bs.x + 40, bs.y, '#D4AF37', true);
            s.score += BOSS_VALUE * comboMultiplier(s.streak + 1);
            s.ebolts = [];
            sfx('Win');
          }
        }
      }
      s.bolts = s.bolts.filter((bo) => bo.y > -50);
      s.enemies = s.enemies.filter((e) => e.hp > 0 || e.hp < -50);

      // enemy bolts and diving bugs vs player
      for (const eb of s.ebolts) { eb.x += eb.vx * dt; eb.y += eb.vy * dt; }
      s.ebolts = s.ebolts.filter((eb) => eb.y < H + 12 && eb.x > -12 && eb.x < WORLD_W + 12);
      for (const eb of s.ebolts) {
        if (Math.abs(eb.x - s.px) < 9 && Math.abs(eb.y - s.py) < 13 && s.invuln <= 0 && phaseRef.current === 'playing') { eb.y = H + 99; hurtPlayer(); }
      }
      for (const e of s.enemies) {
        if (e.mode === 'dive' && Math.abs(e.x - s.px) < 15 && Math.abs(e.y - s.py) < 15 && s.invuln <= 0 && phaseRef.current === 'playing') {
          e.hp = 0; explode(e.x, e.y, BUG_COLORS[e.kind], false); hurtPlayer();
        }
      }
      s.enemies = s.enemies.filter((e) => e.hp > 0);

      // power-ups, auto activated on touch
      for (const c of s.caps) {
        c.y += 76 * dt; c.t += dt;
        if (Math.abs(c.x - s.px) < 18 && Math.abs(c.y - s.py) < 22 && phaseRef.current === 'playing') {
          c.y = H + 99;
          if (c.kind === 'SHIELD') s.shield = 2; else { s.weapon = c.kind; s.wLeft = POWERUP_SECONDS; }
          showToast(POWERUP_TOAST[c.kind]);
          sfx('Powerup');
        }
      }
      s.caps = s.caps.filter((c) => c.y < H + 20);

      // particles
      for (const p of s.parts) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; if (p.debris) { p.vy += 140 * dt; p.rot += p.vr * dt; } else { p.vx *= 0.96; p.vy *= 0.96; } }
      s.parts = s.parts.filter((p) => p.life > 0);
      for (const r of s.rings) r.life -= dt;
      s.rings = s.rings.filter((r) => r.life > 0);
      for (const sl of s.slices) sl.life -= dt;
      s.slices = s.slices.filter((sl) => sl.life > 0);
      for (const r of s.flashes) r.life -= dt;
      s.flashes = s.flashes.filter((r) => r.life > 0);

      // level end
      if (phaseRef.current === 'playing') {
        if (!s.killed && s.enemies.every((e) => e.minion) && !bs.active && !s.bossPending && s.waveDelay <= 0 && s.wave + 1 >= ldef.waves.length) {
          s.killed = true; s.endTimer = 1.4; s.ebolts = [];
        }
        if (s.endTimer > 0) { s.endTimer -= dt; if (s.endTimer <= 0) finish(); }
      }
    };

    const draw = (dt: number) => {
      const cv = canvasRef.current, sp = spritesRef.current;
      if (!cv || !sp) return;
      const ctx = cv.getContext('2d');
      if (!ctx) return;
      const s = sim.current;
      const k = sp.k;
      const prof = qualityRef.current.getProfile();
      const moving = phaseRef.current === 'playing' && !pausedRef.current;
      if (moving) bgT += dt;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      const ph = cv.height;
      ctx.drawImage(sp.bgFar, 0, 0);
      for (const [img, sp2] of [[sp.bgBokeh, 8], [sp.bgCode, 15], [sp.bgRain, 24], [sp.bgNear, 70]] as const) {
        const off = (bgT * sp2 * k) % ph;
        ctx.drawImage(img, 0, off - ph);
        ctx.drawImage(img, 0, off);
      }
      ctx.setTransform(k, 0, 0, k, 0, 0);

      // boss
      const bs = s.boss;
      if (bs.active) {
        const bset = (bs.hit > 0 ? sp.bossHit : sp.boss)[bs.kind];
        const bimg = bset[bs.kind === 'siren' ? Math.floor(s.time * 3.5) % 2 : 0];
        const bw = bimg.width / k, bh = bimg.height / k;
        if (bs.kind === 'siren') {
          // siren light sweeping the field
          const red = Math.floor(s.time * 3.5) % 2 === 0;
          ctx.globalCompositeOperation = prof.enablePostGlow ? 'lighter' : 'source-over';
          ctx.globalAlpha = prof.enablePostGlow ? 0.5 : 0.18;
          ctx.fillStyle = red ? 'rgba(255,50,70,0.5)' : 'rgba(60,150,255,0.5)';
          ctx.beginPath(); ctx.moveTo(bs.x, bs.y - 30); ctx.lineTo(bs.x - 90 + Math.sin(s.time * 3.5) * 30, bs.y + 190); ctx.lineTo(bs.x + 90 + Math.sin(s.time * 3.5) * 30, bs.y + 190); ctx.closePath(); ctx.fill();
          ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
        }
        ctx.drawImage(bimg, bs.x - bw / 2, bs.y - bh / 2 + 0 * BOSS_H, bw, bh);
      }
      // enemies
      const frame = Math.floor(s.time * 8);
      for (const e of s.enemies) {
        const set = e.hit > 0 ? sp.bugHit : sp.bug;
        const frames = set[e.kind];
        let jx = 0;
        if (e.kind === 'Heisenbug') {
          // observer effect: nearly invisible while the ship is right below
          const seen = Math.abs(e.x - s.px) < 20 && e.y < s.py;
          const fl = Math.pow(Math.sin(s.time * 8 + e.phase), 2);
          ctx.globalAlpha = seen ? 0.12 + 0.12 * fl : 0.55 + 0.4 * fl;
        } else if (e.kind === 'RaceCond') jx = Math.sin(s.time * 41 + e.phase * 7) * 1.1 * (Math.sin(s.time * 3 + e.phase) > 0.2 ? 1 : 0.3);
        const img = frames[(frame + e.id) % frames.length];
        const bw = img.width / k, bh = img.height / k;
        const bank = e.mode === 'dive' ? clamp(e.vx / 120, -0.5, 0.5) : 0;
        if (bank) {
          ctx.save(); ctx.translate(e.x, e.y); ctx.rotate(bank); ctx.drawImage(img, -bw / 2 + jx, -bh / 2, bw, bh); ctx.restore();
        } else ctx.drawImage(img, e.x - bw / 2 + jx, e.y - bh / 2, bw, bh);
        ctx.globalAlpha = 1;
      }
      // light streaks
      ctx.globalCompositeOperation = prof.enablePostGlow ? 'lighter' : 'source-over';
      for (const b of s.bolts) {
        const img = sp.streak[b.w];
        const w = img.width / k, h = img.height / k;
        ctx.drawImage(img, b.x - w / 2, b.y - h / 2, w, h);
      }
      for (const eb of s.ebolts) {
        const img = sp.orb[eb.kind];
        const w = img.width / k, h = img.height / k;
        ctx.drawImage(img, eb.x - w / 2, eb.y - h / 2, w, h);
      }
      ctx.globalCompositeOperation = 'source-over';
      // power-up capsules
      for (const c of s.caps) {
        const bob = Math.sin(c.t * 5) * 1.5;
        const ci = sp.capsule[c.kind];
        const cw = ci.width / k, ch = ci.height / k;
        ctx.drawImage(ci, c.x - cw / 2, c.y - ch / 2 + bob, cw, ch);
      }
      // ship
      if (s.lives > 0) {
        const blink = s.invuln > 0 && Math.floor(s.time * 14) % 2 === 0;
        ctx.globalAlpha = blink ? 0.35 : 1;
        ctx.save();
        ctx.translate(s.px, s.py);
        ctx.rotate(clamp(s.pvx / 700, -0.22, 0.22));
        ctx.globalCompositeOperation = 'lighter';
        ctx.drawImage(sp.shipGlow, -22, -16, 44, 44);
        const fl = 0.75 + Math.random() * 0.5;
        for (const dx of [-2.7, 2.7]) ctx.drawImage(sp.flame, dx - 4, 23, 8, 24 * fl);
        ctx.globalCompositeOperation = 'source-over';
        ctx.drawImage(sp.ship, -sp.ship.width / k / 2, -sp.ship.height / k / 2, sp.ship.width / k, sp.ship.height / k);
        ctx.restore();
        ctx.globalAlpha = 1;
        if (s.shield > 0) {
          const pulse = 0.5 + 0.2 * Math.sin(s.time * 6);
          ctx.fillStyle = 'rgba(16,255,170,0.08)';
          ctx.strokeStyle = `rgba(110,255,200,${pulse})`;
          ctx.lineWidth = s.shield > 1 ? 1.8 : 1;
          ctx.beginPath(); ctx.arc(s.px, s.py, 27, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
      }
      // explosions
      ctx.globalCompositeOperation = prof.enablePostGlow ? 'lighter' : 'source-over';
      for (const f of s.flashes) {
        const a = f.life / f.max;
        ctx.globalAlpha = a * (prof.enablePostGlow ? 1 : 0.6);
        const r = f.r * (1.1 - a * 0.4);
        ctx.drawImage(sp.glow, f.x - r, f.y - r, r * 2, r * 2);
      }
      ctx.globalAlpha = 1;
      ctx.lineCap = 'round';
      for (const p of s.parts) {
        const a = Math.max(0, p.life / p.max);
        if (p.debris || p.px) continue;
        ctx.strokeStyle = p.color;
        ctx.globalAlpha = a;
        ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035); ctx.stroke();
      }
      // glitch pixels and chromatic slices
      for (const p of s.parts) {
        if (!p.px) continue;
        const a = Math.max(0, p.life / p.max);
        ctx.globalAlpha = a;
        ctx.fillStyle = p.color;
        const sz = p.size * (0.5 + a * 0.5);
        ctx.fillRect(Math.round(p.x), Math.round(p.y), sz, sz);
      }
      for (const sl of s.slices) {
        const a = sl.life / sl.max;
        ctx.globalAlpha = a * 0.75;
        ctx.fillStyle = `rgb(${sl.color})`;
        ctx.fillRect(sl.x + sl.dx * (1 - a), sl.y, sl.w, sl.h);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      for (const p of s.parts) {
        if (!p.debris) continue;
        ctx.globalAlpha = Math.max(0, Math.min(1, p.life / p.max * 1.6));
        const fr = sp.frag(p.color, p.gi);
        const fs = 0.55 + p.size / 5;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot * 0.25);
        ctx.drawImage(fr, -7 * fs, -5 * fs, 14 * fs, 10 * fs);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
      for (const r of s.rings) {
        const a = r.life / r.max;
        ctx.strokeStyle = `rgba(255,225,150,${a * 0.7})`;
        ctx.lineWidth = 1.5 * a + 0.4;
        ctx.beginPath(); ctx.arc(r.x, r.y, r.r * (1 - a) + 4, 0, Math.PI * 2); ctx.stroke();
      }
      // vignette
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(sp.vignette, 0, 0);
      ctx.setTransform(k, 0, 0, k, 0, 0);
      // pause dim
      if (pausedRef.current) { ctx.fillStyle = 'rgba(6,10,18,0.6)'; ctx.fillRect(0, 0, WORLD_W, dimsRef.current.worldH); }
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      const rawMs = now - last;
      last = now;
      const nt = qualityRef.current.sampleFrame(rawMs);
      setTier((p) => (p === nt ? p : nt));
      const ph = phaseRef.current;
      if (!pausedRef.current && (ph === 'playing' || ph === 'cleared' || ph === 'lost' || ph === 'won')) update(dt);
      else if (!pausedRef.current && ph === 'intro') sim.current.time += dt;
      const pad = pollPrimaryGamepad();
      const pp = prevPadRef.current;
      if (pad.connected) {
        if (pad.pausePressed && !pp.pausePressed) setPaused((v) => !v);
        if (pad.actionA && !pp.actionA && !pausedRef.current) {
          if (ph === 'intro') begin(); else if (ph === 'cleared' || ph === 'won') next(); else if (ph === 'lost') retry();
        }
      }
      prevPadRef.current = { actionA: pad.actionA, pausePressed: pad.pausePressed };
      draw(dt);
      hudAcc += dt;
      if (hudAcc > 0.1) {
        hudAcc = 0;
        const s = sim.current;
        setHud((h) => {
          const wave = Math.min(levelDef(s.level).waves.length, s.wave + 1), waves = levelDef(s.level).waves.length;
          const mult = comboMultiplier(s.streak);
          const bossHp = s.boss.active ? Math.max(0, s.boss.hp) : 0;
          if (h.wave === wave && h.waves === waves && h.score === s.score && h.lives === s.lives && h.weapon === s.weapon && Math.ceil(h.wLeft) === Math.ceil(s.wLeft) && h.shield === s.shield && h.bossHp === bossHp && h.mult === mult && h.bossMax === s.boss.maxHp) return h;
          return { wave, waves, score: s.score, lives: s.lives, weapon: s.weapon, wLeft: s.wLeft, shield: s.shield, bossHp, bossMax: s.boss.maxHp, mult };
        });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [begin, next, retry, sfx, showToast, setPhaseBoth, spawnWave]);

  const def = levelDef(level);
  const kinds = useMemo(() => Array.from(new Set(def.waves.flatMap((w) => w.rows))), [def]);

  const hudTop = (
    <div
      className="mono"
      style={{
        display: 'flex', alignItems: 'center', gap: 8, height: 40, padding: '0 8px', borderRadius: 12, whiteSpace: 'nowrap', overflow: 'hidden',
        fontSize: '0.72rem', fontWeight: 800, color: '#E2E8F0',
        background: 'linear-gradient(180deg, rgba(22,36,54,0.9) 0%, rgba(10,17,30,0.94) 100%)', border: '1px solid rgba(0,230,255,0.34)',
      }}
    >
      <span style={{ color: '#A5F3FC' }}>LV{level}/5</span>
      <span style={{ color: '#00E6FF' }}>{hud.score}</span>
      {hud.mult > 1 && <span style={{ color: '#FBBF24' }}>x{hud.mult}</span>}
      <span style={{ color: hud.lives > 1 ? '#10B981' : '#F43F5E' }}>{'♥'.repeat(Math.max(0, hud.lives)) || '0'}</span>
    </div>
  );

  const chip: CSSProperties = { ...mono, fontSize: '0.66rem', fontWeight: 800, padding: '3px 7px', borderRadius: 8, background: 'rgba(6,12,24,0.78)', border: '1px solid rgba(212,175,55,0.5)', color: '#F6E29C' };
  const best = safeGetJson<Record<string, BestRecord>>(BEST_KEY, {})[String(level)];

  const card = (children: React.ReactNode) => (
    <div style={{ position: 'absolute', inset: 0, zIndex: 5, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 10, background: 'rgba(3,7,14,0.66)', backdropFilter: 'blur(3px)', overflow: 'hidden' }}>
      <div className="card-frame-legendary" data-testid="level-card" style={{ width: 'min(100%, 290px)', maxHeight: '100%' }}>
        <div className="card-frame-inner" style={{ alignItems: 'center', textAlign: 'center', gap: 6, padding: '10px 12px 12px' }}>{children}</div>
      </div>
    </div>
  );
  const btnBase: CSSProperties = { minHeight: 44, padding: '6px 10px', fontWeight: 700, justifyContent: 'center' };

  return (
    <ArcadeStage
      title="Bug Invaders"
      subtitle={`Livello ${level}/5 · ${def.title}`}
      tutorialHint="Trascina per muovere la nave. Spara da sola e i bonus si attivano al volo."
      paused={paused}
      onTogglePause={() => setPaused((v) => !v)}
      onRestart={restartLevel}
      onStart={() => { begunRef.current = true; setBegun(true); begin(); }}
      hudTop={hudTop}
    >
      <div
        ref={boxRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        style={{ position: 'relative', flex: '1 1 0', minHeight: 0, width: '100%', overflow: 'hidden', background: '#050912', touchAction: 'none' }}
      >
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <canvas ref={canvasRef} style={{ width: dims.cssW || undefined, height: dims.cssH || undefined, display: 'block', touchAction: 'none' }} />
        </div>

        <div style={{ position: 'absolute', top: 6, left: 6, right: 6, display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 6, zIndex: 2, pointerEvents: 'none' }}>
          <div style={{ display: 'flex', gap: 4, minWidth: 70, flexWrap: 'wrap' }}>
            <span style={{ ...chip, color: '#A5F3FC', borderColor: 'rgba(0,230,255,0.45)' }}>ONDA {hud.wave}/{hud.waves}</span>
            {hud.weapon !== 'SINGLE' && <span style={chip}>{POWER_LABEL[hud.weapon]} {Math.ceil(hud.wLeft)}s</span>}
            {hud.shield > 0 && <span style={{ ...chip, display: 'inline-flex', alignItems: 'center', gap: 3, color: '#6EE7B7', borderColor: 'rgba(16,185,129,0.6)' }}><Shield size={11} />x{hud.shield}</span>}
          </div>
          {toast && (
            <span key={toast.id} style={{ ...chip, fontSize: '0.78rem', color: '#FFFFFF', background: 'rgba(11,18,32,0.85)', letterSpacing: '0.04em' }}>{toast.text}</span>
          )}
        </div>
        {hud.bossHp > 0 && (
          <div style={{ position: 'absolute', top: 46, left: 14, right: 14, height: 6, borderRadius: 4, background: 'rgba(0,0,0,0.5)', border: '1px solid rgba(212,175,55,0.5)', zIndex: 2, pointerEvents: 'none' }}>
            <div style={{ width: `${(100 * hud.bossHp) / hud.bossMax}%`, height: '100%', borderRadius: 3, background: 'linear-gradient(90deg,#F43F5E,#FBBF24)' }} />
          </div>
        )}

        {phase === 'intro' && begun &&
          card(
            <>
              <span className="mono" style={{ fontSize: '0.66rem', letterSpacing: '0.14em', color: '#F6E29C' }}>LIVELLO {level}/5</span>
              <h3 className="collector-title" style={{ fontSize: '1rem' }}>{def.title}</h3>
              <hr className="collector-divider" />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, width: '100%' }}>
                {kinds.map((kd) => (
                  <div key={kd} style={{ display: 'flex', alignItems: 'center', gap: 8, textAlign: 'left' }}>
                    <img src={icons[kd]} alt="" width={36} height={32} />
                    <span className="mono" style={{ fontSize: '0.72rem', color: '#E2E8F0' }}>
                      <b style={{ color: BUG_COLORS[kd] }}>{BUG_INFO[kd].label}</b> {BUG_INFO[kd].blurb}
                    </span>
                  </div>
                ))}
                {def.boss && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, textAlign: 'left' }}>
                    <img src={icons[def.boss.kind]} alt="" width={64} height={37} />
                    <span className="mono" style={{ fontSize: '0.72rem', color: '#FCA5A5' }}><b>BOSS</b> +1 vita · {def.waves.length} ondate</span>
                  </div>
                )}
              </div>
              <p className="collector-tagline" style={{ fontSize: '0.72rem' }}>Trascina per muovere. Il fuoco è automatico.</p>
              {best && <span className="mono" style={{ fontSize: '0.7rem', color: '#94A3B8' }}>RECORD {best.score} · {'★'.repeat(best.stars)}</span>}
              <button type="button" className="btn btn-primary" onClick={begin} style={{ ...btnBase, width: '100%' }}>
                <Sparkles size={15} /><span>Via</span>
              </button>
            </>,
          )}

        {(phase === 'cleared' || phase === 'won') && endInfo &&
          card(
            <>
              <span className="mono" style={{ fontSize: '0.66rem', letterSpacing: '0.14em', color: '#F6E29C' }}>
                {phase === 'won' ? 'CAMPAGNA COMPLETATA' : `LIVELLO ${level}/5`}
              </span>
              <h3 className="collector-title" style={{ fontSize: '1rem', display: 'flex', alignItems: 'center', gap: 6 }}>
                {phase === 'won' ? <Trophy size={18} /> : <Sparkles size={16} />}
                {def.title}
              </h3>
              <hr className="collector-divider" />
              <div style={{ display: 'flex', gap: 6 }} aria-label={`${endInfo.stars} stelle su 3`}>
                {[1, 2, 3].map((n) => (
                  <Star key={n} size={30} strokeWidth={1.6} color={n <= endInfo.stars ? '#F6E29C' : '#475569'} fill={n <= endInfo.stars ? '#D4AF37' : 'transparent'} style={{ filter: n <= endInfo.stars ? 'drop-shadow(0 0 6px rgba(212,175,55,0.7))' : 'none' }} />
                ))}
              </div>
              <div className="mono" style={{ fontSize: '0.8rem', color: '#E2E8F0', lineHeight: 1.45 }}>
                <div>PUNTI {endInfo.score} · VITE {endInfo.lives}</div>
                <div style={{ color: endInfo.newBest ? '#6EE7B7' : '#94A3B8' }}>
                  {endInfo.newBest ? 'NUOVO RECORD ' : 'RECORD '}{endInfo.best.score}
                </div>
                {phase === 'won' && <div style={{ color: '#F6E29C' }}>TOTALE {endInfo.total}</div>}
              </div>
              <p className="collector-tagline" style={{ fontSize: '0.72rem' }}>
                {endInfo.stars === 3 ? 'Zero regressioni. Il QA piange di gioia.' : endInfo.stars === 2 ? 'Build verde, qualche warning.' : 'Patch applicata. Con riserva.'}
              </p>
              <div style={{ display: 'flex', gap: 8, marginTop: 2, width: '100%' }}>
                <button type="button" className="btn btn-ghost" onClick={retry} style={{ ...btnBase, flex: 1 }}><RotateCcw size={15} /><span>Riprova</span></button>
                <button type="button" className="btn btn-primary" onClick={next} style={{ ...btnBase, flex: 1.2 }}>
                  <span>{phase === 'won' ? 'Da capo' : 'Avanti'}</span><ChevronRight size={16} />
                </button>
              </div>
            </>,
          )}

        {phase === 'lost' &&
          card(
            <>
              <span className="mono" style={{ fontSize: '0.66rem', letterSpacing: '0.14em', color: '#FCA5A5' }}>REGRESSIONE</span>
              <h3 className="collector-title" style={{ fontSize: '1rem' }}>{def.title}</h3>
              <hr className="collector-divider" />
              <div className="mono" style={{ fontSize: '0.8rem', color: '#E2E8F0' }}>PUNTI {hud.score}{best ? ` · RECORD ${best.score}` : ''}</div>
              <p className="collector-tagline" style={{ fontSize: '0.72rem' }}>Niente panico: riparti da questo livello.</p>
              <button type="button" className="btn btn-primary" onClick={retry} style={{ ...btnBase, width: '100%' }}><RotateCcw size={15} /><span>Riprova livello</span></button>
            </>,
          )}
      </div>
    </ArcadeStage>
  );
}
