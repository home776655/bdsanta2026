import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Lightbulb, Lock, RotateCcw, Sparkles, Star, Trophy, Undo2 } from 'lucide-react';
import { ArcadeStage } from '../../components/ArcadeStage';
import { ChiptuneSynth } from '../../utils/chiptune';
import type { ChiptuneTrack } from '../../utils/chiptune';
import { safeGetJson, safeSetJson } from '../../utils/storage';
import {
  HEX_LEVELS,
  bitDiff,
  buildRounds,
  computeLevelStars,
  roundLimitSeconds,
  solve,
  mergeBestMoves,
  opsForWorld,
} from './hexcalm/hexCalmLogic';
import type { BestMoves, BitOp, ShiftDir, WorldId } from './hexcalm/hexCalmLogic';
import { Led5mm, SevenSegDisplay, TargetPip, ToggleSwitch } from './hexcalm/HexCalmParts';

const BEST_KEY = 'hexcalm:best';

interface WorldTheme {
  name: string;
  track: ChiptuneTrack;
  primary: string;
  soft: string;
  border: string;
  badge: string;
  led: string;
}

const WORLDS: Record<WorldId, WorldTheme> = {
  1: { name: 'Mondo 1', track: 'hex-calm', primary: '#10B981', soft: 'rgba(16,185,129,0.16)', border: 'rgba(212,175,55,0.65)', badge: '#6EE7B7', led: '#22e08a' },
  2: { name: 'Mondo 2', track: 'hex-groove', primary: '#00E6FF', soft: 'rgba(0,230,255,0.16)', border: 'rgba(0,230,255,0.62)', badge: '#A5F3FC', led: '#1fd8ff' },
  3: { name: 'Mondo 3', track: 'hex-boss', primary: '#D4AF37', soft: 'rgba(212,175,55,0.2)', border: 'rgba(212,175,55,0.78)', badge: '#F6E29C', led: '#ffb52e' },
};

const BIT_INDICES = [7, 6, 5, 4, 3, 2, 1, 0] as const;
const OP_COLOR: Record<BitOp['tone'], string> = { cyan: '#5eead4', amber: '#FBBF24', green: '#86EFAC' };

const CSS = `
.hxk{appearance:none;cursor:pointer;font-weight:800;font-size:0.72rem;color:#dbe7f5;min-height:38px;padding:0 2px;border-radius:7px;
 background:linear-gradient(180deg,#34415a 0%,#1d2740 55%,#141c2f 100%);border:1px solid #0a0f1b;
 box-shadow:0 3px 0 #05080f,0 4px 6px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.22),inset 0 0 0 1px rgba(212,175,55,.18);
 display:flex;align-items:center;justify-content:center;gap:4px;white-space:nowrap;transition:transform 60ms,box-shadow 60ms}
.hxk:active:not(:disabled){transform:translateY(3px);box-shadow:0 0 0 #05080f,0 1px 2px rgba(0,0,0,.6),inset 0 1px 3px rgba(0,0,0,.5)}
.hxk:disabled{opacity:.45;cursor:default}
.hxcol{position:relative;isolation:isolate;appearance:none;border:0;background:transparent;padding:0;margin:0;cursor:pointer;display:flex;flex-direction:column;align-items:center;justify-content:space-evenly;min-width:0;min-height:0;height:100%;-webkit-tap-highlight-color:transparent}
.hxcol:active .hxtg{transform:translateY(1px) scale(.97)}
@keyframes hxdrain{from{transform:scaleX(1)}to{transform:scaleX(0)}}
@keyframes hxspark{0%{transform:translate(-50%,-50%) scale(.4);opacity:1}100%{transform:translate(calc(-50% + var(--dx)),calc(-50% + var(--dy))) scale(1);opacity:0}}
@keyframes hxflash{0%{opacity:.75}100%{opacity:0}}
@keyframes hxtrace{0%,100%{opacity:.85}50%{opacity:1}}
@keyframes hxpop{0%{transform:scale(.8);opacity:0}100%{transform:scale(1);opacity:1}}
`;

function vibrate(p: number | number[]): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(p);
  } catch {
    /* ignore */
  }
}

interface EndCard {
  levelIdx: number;
  moves: number;
  par: number;
  stars: number;
  best: BestMoves;
  newBest: boolean;
}

export function HexCalmGame() {
  const [bestMap, setBestMap] = useState<Record<string, BestMoves>>(() => safeGetJson<Record<string, BestMoves>>(BEST_KEY, {}));
  const [levelIdx, setLevelIdx] = useState<number>(() => {
    const saved = safeGetJson<Record<string, BestMoves>>(BEST_KEY, {});
    const first = HEX_LEVELS.findIndex((l) => !saved[l.id]);
    return first < 0 ? 0 : first;
  });
  const level = HEX_LEVELS[levelIdx];
  const world = WORLDS[level.world];
  const ops = useMemo(() => opsForWorld(level.world), [level.world]);

  const plan = useMemo(() => buildRounds(level), [level]);
  const [round, setRound] = useState(0);
  const [runKey, setRunKey] = useState(0);
  const [burst, setBurst] = useState(0);
  const [accMoves, setAccMoves] = useState(0);
  const slowRef = useRef(0);
  const slowMarked = useRef(-1);
  const [history, setHistory] = useState<number[]>(() => [HEX_LEVELS[levelIdx].initial]);
  const [hintStage, setHintStage] = useState(0);
  const [paused, setPaused] = useState(true); // held until the intro START
  const [lockNotice, setLockNotice] = useState(false);
  const [shiftDir, setShiftDir] = useState<{ dir: ShiftDir; phase: 'start' | 'end' } | null>(null);
  const [chase, setChase] = useState<number | null>(null);
  const [card, setCard] = useState<EndCard | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  const boardRef = useRef<HTMLDivElement | null>(null);
  const synthRef = useRef<ChiptuneSynth | null>(null);
  const trackRef = useRef<ChiptuneTrack | null>(null);
  const timers = useRef<number[]>([]);

  const addTimer = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  };
  const clearTimers = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };

  useEffect(() => {
    const synth = new ChiptuneSynth();
    synthRef.current = synth;
    synth.startMusic(WORLDS[1].track);
    trackRef.current = WORLDS[1].track;
    return () => {
      clearTimers();
      synth.dispose();
      synthRef.current = null;
      trackRef.current = null;
    };
  }, []);

  useEffect(() => {
    const synth = synthRef.current;
    if (!synth) return;
    synth.setLocalMuted(paused);
    if (!paused && trackRef.current !== world.track) {
      synth.startMusic(world.track);
      trackRef.current = world.track;
    }
  }, [paused, world.track]);

  // Measure the board BOX (never write back to it).
  useEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const cur = plan[Math.min(round, plan.length - 1)];
  const target = cur.target;
  const totalPar = plan.reduce((a, r) => a + r.par, 0);
  const parDone = plan.slice(0, round + 1).reduce((a, r) => a + r.par, 0);
  const current = history[history.length - 1] ?? level.initial;
  const moves = history.length - 1;
  const isMatched = current === target;
  const diff = bitDiff(current, target);
  const previewStars = computeLevelStars(accMoves + moves, parDone);
  const limitS = roundLimitSeconds(level, cur.par);

  const totalStars = useMemo(() => Object.values(bestMap).reduce((a, b) => a + b.stars, 0), [bestMap]);
  const solvedInWorld = (w: WorldId) => HEX_LEVELS.filter((l) => l.world === w && bestMap[l.id]).length;

  const hintPath = useMemo(() => (hintStage > 0 && !isMatched ? solve(current, target, level.world, level.lockedBit) : null), [hintStage, isMatched, level, current, target]);

  const startLevel = useCallback((idx: number) => {
    clearTimers();
    setLevelIdx(idx);
    setHistory([HEX_LEVELS[idx].initial]);
    setRound(0);
    setAccMoves(0);
    slowRef.current = 0;
    slowMarked.current = -1;
    setRunKey((k) => k + 1);
    setHintStage(0);
    setLockNotice(false);
    setShiftDir(null);
    setChase(null);
    setCard(null);
    setPaused(false);
  }, []);

  const nextRound = (roundMoves: number) => {
    const total = accMoves + roundMoves;
    setBurst((b) => b + 1);
    vibrate(18);
    synthRef.current?.playLevelUp();
    addTimer(() => {
      setAccMoves(total);
      setRound((r) => r + 1);
      setHistory([target]);
      setHintStage(0);
      setRunKey((k) => k + 1);
    }, 780);
  };

  const celebrate = (finalMoves: number) => {
    setBurst((b) => b + 1);
    const slowPenalty = slowRef.current > plan.length / 2 ? 1 : 0;
    finalMoves += accMoves;
    const stars = Math.max(1, computeLevelStars(finalMoves, totalPar) - slowPenalty) as 1 | 2 | 3;
    const { record, newBest } = mergeBestMoves(bestMap[level.id], finalMoves, stars);
    const next = { ...bestMap, [level.id]: record };
    setBestMap(next);
    safeSetJson(BEST_KEY, next);
    vibrate([40, 50, 40, 50, 120]);
    const synth = synthRef.current;
    if (level.lvNum % 4 === 0) synth?.playWin();
    else synth?.playLevelUp();
    // LED chase: sweep b7..b0 twice
    let step = 0;
    setChase(0);
    const tick = () => {
      step += 1;
      if (step >= 16) {
        setChase(null);
        return;
      }
      setChase(step);
      addTimer(tick, 60);
    };
    addTimer(tick, 60);
    addTimer(() => setCard({ levelIdx, moves: finalMoves, par: totalPar, stars, best: record, newBest }), 1100);
  };

  const applyValue = (value: number, high: boolean, dir?: ShiftDir) => {
    if (paused || card || isMatched) return;
    const masked = value & 0xff;
    setLockNotice(false);
    setHistory((h) => [...h, masked]);
    if (dir) {
      setShiftDir({ dir, phase: 'start' });
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => setShiftDir({ dir, phase: 'end' })));
      addTimer(() => setShiftDir(null), 260);
    }
    if (masked === target) {
      if (round >= plan.length - 1) celebrate(history.length);
      else nextRound(history.length);
    } else {
      synthRef.current?.playBlip(high);
      vibrate(8);
    }
  };

  const toggleBit = (bit: number) => {
    if (paused || card || isMatched) return;
    if (level.lockedBit === bit) {
      setLockNotice(true);
      synthRef.current?.playBlip(false);
      vibrate([20, 30, 20]);
      addTimer(() => setLockNotice(false), 1800);
      return;
    }
    const nv = current ^ (1 << bit);
    applyValue(nv, ((nv >> bit) & 1) === 1);
  };

  const undo = () => {
    if (paused || card || isMatched || history.length <= 1) return;
    setHistory((h) => h.slice(0, -1));
    setLockNotice(false);
    synthRef.current?.playBlip(false);
  };

  const restart = useCallback(() => startLevel(levelIdx), [startLevel, levelIdx]);
  const nextLevel = () => startLevel((levelIdx + 1) % HEX_LEVELS.length);

  // layout of the bit columns from the measured board box
  const innerW = Math.max(0, size.w - 16);
  const innerH = Math.max(0, size.h - 34);
  const colW = innerW / 8;
  const pipD = Math.max(7, Math.min(11, colW * 0.24));
  const ledD = Math.max(16, Math.min(colW * 0.62, innerH * 0.18, 34));
  const togH = Math.max(34, Math.min(innerH * 0.4, colW * 1.5, 92));
  const togW = Math.max(24, Math.min(colW * 0.86, togH * 0.8));

  const hudTop = (
    <div
      className="mono"
      title={`${totalStars}/${HEX_LEVELS.length * 3} stelle`}
      style={{
        display: 'flex', alignItems: 'center', gap: 8, height: 40, padding: '0 8px', borderRadius: 12,
        whiteSpace: 'nowrap', overflow: 'hidden', fontSize: '0.72rem', fontWeight: 800, color: '#E2E8F0',
        background: 'linear-gradient(180deg, rgba(30,27,54,0.9), rgba(11,17,30,0.95))', border: `1px solid ${world.border}`,
      }}
    >
      <span style={{ color: '#FCD34D' }}>★{totalStars}</span>
      <span style={{ color: world.badge }}>L{level.lvNum}</span>
      <span style={{ color: isMatched ? '#6EE7B7' : moves > cur.par ? '#FCA5A5' : '#A5F3FC' }}>
        R{round + 1}/{plan.length}
      </span>
    </div>
  );

  const keyCount = ops.length + 2;
  const keyCols = keyCount <= 5 ? keyCount : keyCount <= 8 ? 4 : 5;
  const hintText =
    hintStage === 0 || !hintPath
      ? null
      : hintStage === 1
        ? `Prova: ${hintPath[0]?.label}`
        : hintPath.map((s) => s.label).join(' → ');

  const slide = (bit: number): number => {
    if (!shiftDir || shiftDir.phase !== 'start') return 0;
    if (shiftDir.dir === 'right') return -colW * 0.5;
    if (shiftDir.dir === 'rol' && bit === 0) return -colW * 1.5;
    return colW * 0.5;
  };

  return (
    <ArcadeStage
      title="HexCalm 8-Bit"
      subtitle={`${level.label} — ${level.subtitle}`}
      tutorialHint="Porta CURRENT uguale a TARGET con meno mosse possibile: tocca una colonna per girare il suo interruttore, oppure usa i tasti XOR, NOT, shift e ROL. 3 stelle se arrivi al par."
      paused={paused}
      onTogglePause={() => setPaused((p) => !p)}
      onStart={() => setPaused(false)}
      onRestart={restart}
      hudTop={hudTop}
    >
      <style>{CSS}</style>
      <div
        style={{
          position: 'relative', width: '100%', flex: '1 1 0', minHeight: 0, overflow: 'hidden', borderRadius: 12,
          padding: 6, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 5,
          border: `1.5px solid ${isMatched ? '#3dff94' : 'rgba(212,175,55,0.5)'}`,
          background: 'radial-gradient(circle at 20% 0%, rgba(56,80,140,0.3), transparent 50%), linear-gradient(160deg, #1b2540 0%, #0f1627 55%, #080d18 100%)',
          boxShadow: isMatched ? '0 0 22px rgba(61,255,148,0.4)' : 'inset 0 0 0 1px rgba(255,255,255,0.04)',
        }}
      >
        {/* world tabs */}
        <div style={{ display: 'flex', gap: 5 }}>
          {([1, 2, 3] as const).map((w) => {
            const wt = WORLDS[w];
            const active = level.world === w;
            return (
              <button
                key={w}
                type="button"
                className="mono"
                onClick={() => startLevel(HEX_LEVELS.findIndex((l) => l.world === w))}
                style={{
                  flex: 1, minWidth: 0, height: 26, padding: '0 4px', borderRadius: 8, fontSize: '0.68rem', fontWeight: 800,
                  whiteSpace: 'nowrap', cursor: 'pointer',
                  border: `1.5px solid ${active ? wt.border : 'rgba(148,163,184,0.24)'}`,
                  background: active ? wt.soft : 'rgba(15,23,34,0.84)', color: active ? wt.badge : '#94A3B8',
                }}
              >
                W{w} · {solvedInWorld(w)}/4
              </button>
            );
          })}
        </div>
        {/* level chips */}
        <div role="tablist" aria-label="Livelli" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', gap: 5 }}>
          {HEX_LEVELS.filter((l) => l.world === level.world).map((lv) => {
            const idx = HEX_LEVELS.indexOf(lv);
            const st = bestMap[lv.id]?.stars ?? 0;
            const active = idx === levelIdx;
            return (
              <button
                key={lv.id}
                type="button"
                role="tab"
                aria-selected={active}
                className="mono"
                onClick={() => startLevel(idx)}
                style={{
                  height: 26, padding: '0 2px', borderRadius: 8, fontSize: '0.68rem', fontWeight: 800, whiteSpace: 'nowrap',
                  overflow: 'hidden', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 3,
                  border: `1.5px solid ${active ? world.primary : st ? 'rgba(212,175,55,0.55)' : 'rgba(148,163,184,0.24)'}`,
                  background: active ? world.soft : 'rgba(10,16,25,0.9)', color: active ? '#F8FAFC' : st ? '#F6E29C' : '#94A3B8',
                }}
              >
                {(lv.target & 0xff).toString(16).toUpperCase().padStart(2, '0')}
                {st > 0 && <span style={{ fontSize: '0.62rem', color: '#FBBF24' }}>{'★'.repeat(st)}</span>}
              </button>
            );
          })}
        </div>

        {/* displays + HUD */}
        <div
          style={{
            display: 'grid', gridTemplateColumns: 'auto auto minmax(0,1fr)', gap: 8, alignItems: 'center', padding: '5px 8px',
            borderRadius: 10, background: 'linear-gradient(180deg, #0c1220, #060910)', border: '1px solid rgba(212,175,55,0.4)',
            boxShadow: 'inset 0 2px 8px rgba(0,0,0,0.8)',
          }}
        >
          <SevenSegDisplay label="TARGET" value={target} />
          <SevenSegDisplay label="CURRENT" value={current} matched={isMatched} />
          <div className="mono" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1, minWidth: 0, whiteSpace: 'nowrap' }}>
            <span style={{ fontSize: '0.64rem', letterSpacing: '0.1em', color: '#94A3B8' }}>ROUND {round + 1}/{plan.length}</span>
            <span style={{ fontSize: '1.05rem', fontWeight: 900, color: moves > cur.par ? '#FCA5A5' : '#F8FAFC' }}>
              {moves}<span style={{ color: '#64748B' }}> / </span><span style={{ color: '#F6E29C' }}>{cur.par}</span>
            </span>
            <span aria-label={`${previewStars} stelle`} style={{ display: 'flex', gap: 2 }}>
              {[1, 2, 3].map((n) => (
                <Star
                  key={n} size={14} strokeWidth={1.6}
                  color={n <= previewStars ? '#F6E29C' : '#475569'}
                  fill={n <= previewStars ? '#D4AF37' : 'transparent'}
                  style={{ filter: n <= previewStars ? 'drop-shadow(0 0 4px rgba(212,175,55,0.7))' : 'none' }}
                />
              ))}
            </span>
            <span style={{ fontSize: '0.64rem', color: diff === 0 ? '#4ADE80' : '#94A3B8' }}>
              {bestMap[level.id] ? `BEST ${bestMap[level.id].moves} · ` : ''}Δ{diff}
            </span>
          </div>
        </div>

        {/* PCB panel */}
        <div
          ref={boardRef}
          style={{
            position: 'relative', flex: '1 1 0', minHeight: 0, overflow: 'hidden', borderRadius: 8, padding: '6px 8px 4px',
            boxSizing: 'border-box', display: 'flex', flexDirection: 'column',
            background:
              'repeating-linear-gradient(0deg, rgba(255,255,255,0.018) 0 1px, transparent 1px 3px), radial-gradient(ellipse at 50% 0%, #1d6b48 0%, #0e3b2a 55%, #082619 100%)',
            border: '2px solid #04140d',
            boxShadow: `0 0 0 1px rgba(212,175,55,0.55), inset 0 0 22px rgba(0,0,0,0.65)${isMatched ? ', 0 0 20px rgba(61,255,148,0.35)' : ''}`,
          }}
        >
          {/* mounting holes */}
          {[{ left: 4, top: 4 }, { right: 4, top: 4 }, { left: 4, bottom: 4 }, { right: 4, bottom: 4 }].map((p, i) => (
            <span key={i} aria-hidden="true" style={{ position: 'absolute', width: 9, height: 9, borderRadius: '50%', ...p,
              background: 'radial-gradient(circle, #02080a 40%, #d9ae3a 45%, #8a6212 70%, #0b2a1d 75%)' }} />
          ))}
          {/* round timer: drains in the round time limit (slow rounds cost a star) */}
          <span aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 3, background: 'rgba(0,0,0,0.45)' }}>
            <span
              key={runKey}
              onAnimationEnd={() => {
                if (slowMarked.current !== runKey) {
                  slowMarked.current = runKey;
                  slowRef.current += 1;
                }
              }}
              style={{
                display: 'block', height: '100%', transformOrigin: '0 50%', background: 'linear-gradient(90deg, #f59e0b, #fde68a)',
                boxShadow: '0 0 6px rgba(253,224,71,0.7)', animation: `hxdrain ${limitS}s linear forwards`,
                animationPlayState: paused || card || isMatched ? 'paused' : 'running',
              }}
            />
          </span>
          <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', padding: '0 14px', fontSize: '0.62rem', letterSpacing: '0.08em', color: 'rgba(240,240,225,0.78)', height: 14, lineHeight: '14px' }}>
            <span>BD-HEX8 REV.C</span>
            <span>◉ = TARGET</span>
          </div>
          {/* copper bus */}
          <span aria-hidden="true" style={{ position: 'absolute', left: 14, right: 14, top: 22, height: 2, background: 'linear-gradient(90deg, rgba(217,174,58,0.0), rgba(217,174,58,0.45), rgba(217,174,58,0.0))' }} />
          <div style={{ flex: '1 1 0', minHeight: 0, display: 'grid', gridTemplateColumns: 'repeat(8, minmax(0,1fr))', position: 'relative' }}>
            {/* nibble separator */}
            <span aria-hidden="true" style={{ position: 'absolute', left: '50%', top: 2, bottom: 2, borderLeft: '1.5px dashed rgba(240,240,225,0.3)' }} />
            {BIT_INDICES.map((bit, order) => {
              const on = ((current >> bit) & 1) === 1;
              const tOn = ((target >> bit) & 1) === 1;
              const locked = level.lockedBit === bit;
              const lit = chase !== null && order === chase % 8;
              return (
                <button
                  key={bit}
                  type="button"
                  className="hxcol"
                  onClick={() => toggleBit(bit)}
                  aria-label={`Bit ${bit}, valore ${on ? 1 : 0}${locked ? ', bloccato' : ''}`}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      position: 'absolute', left: '50%', top: 0, bottom: 0, width: 3, marginLeft: -1.5, zIndex: -1, borderRadius: 2,
                      background: on === tOn ? '#5dffb0' : 'rgba(217,174,58,0.32)',
                      boxShadow: on === tOn ? '0 0 8px #3dff94, 0 0 16px rgba(61,255,148,0.45)' : 'none',
                      transition: 'background 160ms, box-shadow 160ms',
                      animation: on === tOn ? 'hxtrace 1.4s ease-in-out infinite' : 'none',
                    }}
                  />
                  <TargetPip size={pipD} targetOn={tOn} match={on === tOn} />
                  <span
                    style={{
                      transform: `translateX(${slide(bit)}px)`,
                      transition: shiftDir?.phase === 'end' ? 'transform 210ms cubic-bezier(0.22,1,0.36,1)' : 'none',
                      display: 'block',
                    }}
                  >
                    <Led5mm size={ledD} color={world.led} on={on} flash={lit || (isMatched && chase === null && on)} />
                  </span>
                  <span className="hxtg" style={{ position: 'relative', display: 'block', transition: 'transform 80ms' }}>
                    <ToggleSwitch w={togW} h={togH} on={on} locked={locked} />
                    {locked && <Lock size={11} style={{ position: 'absolute', right: -2, top: 0, color: '#FBBF24' }} />}
                  </span>
                  <span className="mono" style={{ fontSize: '0.66rem', fontWeight: 700, color: locked ? '#FBBF24' : 'rgba(240,240,225,0.85)', lineHeight: 1 }}>
                    b{bit}
                  </span>
                </button>
              );
            })}
          </div>
          {/* success: flash + spark burst on each solved round */}
          {burst > 0 && (
            <div key={burst} aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 4 }}>
              <span style={{ position: 'absolute', inset: 0, background: 'radial-gradient(circle at 50% 55%, rgba(120,255,190,0.55), transparent 65%)', animation: 'hxflash 700ms ease-out forwards' }} />
              {Array.from({ length: 14 }, (_, i) => {
                const a = (i / 14) * Math.PI * 2 + (i % 2) * 0.2;
                const r = 50 + (i % 3) * 22;
                return (
                  <span
                    key={i}
                    style={{
                      position: 'absolute', left: '50%', top: '55%', width: 5, height: 5, borderRadius: '50%',
                      background: i % 3 === 0 ? '#fde68a' : '#7dffc0', boxShadow: '0 0 6px #7dffc0',
                      ['--dx' as string]: `${Math.cos(a) * r * 1.6}px`, ['--dy' as string]: `${Math.sin(a) * r}px`,
                      animation: `hxspark ${620 + (i % 4) * 90}ms ease-out forwards`,
                    }}
                  />
                );
              })}
            </div>
          )}
          {lockNotice && (
            <div className="mono" style={{ position: 'absolute', left: 8, right: 8, top: 22, padding: '4px 8px', borderRadius: 7, background: 'rgba(60,40,8,0.95)', border: '1px solid rgba(245,158,11,0.55)', color: '#FDE68A', fontSize: '0.68rem', textAlign: 'center', animation: 'hxpop 120ms' }}>
              Bit b{level.lockedBit} protetto: usa XOR / shift / ROL
            </div>
          )}
        </div>

        {hintText && (
          <div className="mono" style={{ textAlign: 'center', fontSize: '0.7rem', fontWeight: 700, color: '#FDE68A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            <Lightbulb size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />
            {hintText}
          </div>
        )}

        {/* keycaps */}
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${keyCols}, minmax(0,1fr))`, gap: 6, paddingBottom: 3 }}>
          {ops.map((op) => (
            <button
              key={op.id}
              type="button"
              className="hxk mono"
              title={op.detail}
              style={{ color: OP_COLOR[op.tone] }}
              onClick={() => applyValue(op.apply(current), op.tone !== 'amber', op.shiftDir)}
            >
              {op.label}
            </button>
          ))}
          <button type="button" className="hxk mono" onClick={undo} disabled={history.length <= 1 || paused || isMatched} aria-label="Annulla" style={{ color: '#CBD5E1' }}>
            <Undo2 size={14} /> Undo
          </button>
          <button
            type="button"
            className="hxk mono"
            onClick={() => setHintStage((h) => Math.min(h + 1, 2))}
            disabled={paused || isMatched}
            aria-label="Suggerimento"
            style={{ color: hintStage > 0 ? '#FDE68A' : '#CBD5E1' }}
          >
            <Lightbulb size={14} /> Hint
          </button>
        </div>

        {paused && (
          <div style={{ position: 'absolute', inset: 0, zIndex: 15, borderRadius: 12, background: 'rgba(5,8,17,0.78)', backdropFilter: 'blur(4px)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
            <span className="mono" style={{ fontSize: '1.1rem', fontWeight: 900, color: world.primary, letterSpacing: '0.12em' }}>WORKBENCH IN PAUSA</span>
            <button type="button" className="btn btn-primary" onClick={() => setPaused(false)} style={{ minHeight: 40, padding: '6px 16px', fontWeight: 700 }}>Riprendi</button>
          </div>
        )}

        {card && (
          <div style={{ position: 'absolute', inset: 0, zIndex: 20, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 10, background: 'rgba(3,7,14,0.7)', backdropFilter: 'blur(3px)' }}>
            <div className="card-frame-legendary" data-testid="level-card" style={{ width: 'min(100%, 280px)', maxHeight: '100%' }}>
              <div className="card-frame-inner" style={{ alignItems: 'center', textAlign: 'center', gap: 6, padding: '10px 12px 12px' }}>
                <span className="mono" style={{ fontSize: '0.66rem', letterSpacing: '0.14em', color: '#F6E29C' }}>
                  {card.levelIdx === HEX_LEVELS.length - 1 ? 'CAMPAGNA COMPLETATA' : `LIVELLO ${HEX_LEVELS[card.levelIdx].lvNum}/${HEX_LEVELS.length}`}
                </span>
                <h3 className="collector-title" style={{ fontSize: '1rem', display: 'flex', alignItems: 'center', gap: 6 }}>
                  {card.levelIdx === HEX_LEVELS.length - 1 ? <Trophy size={18} /> : <Sparkles size={16} />}
                  {HEX_LEVELS[card.levelIdx].label}
                </h3>
                <hr className="collector-divider" />
                <div style={{ display: 'flex', gap: 6 }} aria-label={`${card.stars} stelle su 3`}>
                  {[1, 2, 3].map((n) => (
                    <Star key={n} size={30} strokeWidth={1.6} color={n <= card.stars ? '#F6E29C' : '#475569'} fill={n <= card.stars ? '#D4AF37' : 'transparent'}
                      style={{ filter: n <= card.stars ? 'drop-shadow(0 0 6px rgba(212,175,55,0.7))' : 'none' }} />
                  ))}
                </div>
                <div className="mono" style={{ fontSize: '0.8rem', color: '#E2E8F0', lineHeight: 1.45 }}>
                  <div>MOSSE {card.moves} · PAR {card.par}</div>
                  <div style={{ color: card.newBest ? '#6EE7B7' : '#94A3B8' }}>
                    {card.newBest ? 'NUOVO RECORD ' : 'RECORD '}
                    {card.best.moves} mosse
                  </div>
                </div>
                <p className="collector-tagline" style={{ fontSize: '0.72rem' }}>
                  {card.stars === 3 ? 'Perfetto: il registro è allineato bit per bit.' : card.stars === 2 ? 'Buono. Il par è a un paio di mosse.' : 'Allineato. Con qualche XOR di troppo.'}
                </p>
                <div style={{ display: 'flex', gap: 8, marginTop: 2, width: '100%' }}>
                  <button type="button" className="btn btn-ghost" onClick={restart} style={{ flex: 1, minHeight: 44, padding: '6px 10px', fontWeight: 700, justifyContent: 'center' }}>
                    <RotateCcw size={15} /><span>Riprova</span>
                  </button>
                  <button type="button" className="btn btn-primary" onClick={nextLevel} style={{ flex: 1.2, minHeight: 44, padding: '6px 10px', fontWeight: 700, justifyContent: 'center' }}>
                    <span>{card.levelIdx === HEX_LEVELS.length - 1 ? 'Da capo' : 'Avanti'}</span><ChevronRight size={16} />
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
