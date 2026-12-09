import type { CSSProperties } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Lightbulb,
  Lock,
  Music,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ArcadeStage } from '../../components/ArcadeStage';
import { ChiptuneSynth } from '../../utils/chiptune';
import type { ChiptuneTrack } from '../../utils/chiptune';

type WorldId = 1 | 2 | 3;
type ShiftAnimDir = 'left' | 'right' | 'rol';

interface WorldTheme {
  id: WorldId;
  name: string;
  track: ChiptuneTrack;
  trackLabel: string;
  primary: string;
  primarySoft: string;
  border: string;
  glow: string;
  ledBgOn: string;
  badgeText: string;
}

const WORLDS: Record<WorldId, WorldTheme> = {
  1: {
    id: 1,
    name: 'Mondo 1 · Emerald Precision',
    track: 'hex-calm',
    trackLabel: 'HEX-CALM',
    primary: '#10B981',
    primarySoft: 'rgba(16, 185, 129, 0.16)',
    border: 'rgba(212, 175, 55, 0.65)',
    glow: 'rgba(16, 185, 129, 0.34)',
    ledBgOn: 'linear-gradient(180deg, rgba(16, 185, 129, 0.22), rgba(11, 18, 32, 0.96))',
    badgeText: '#6EE7B7',
  },
  2: {
    id: 2,
    name: 'Mondo 2 · Optical Cyan',
    track: 'hex-groove',
    trackLabel: 'HEX-GROOVE',
    primary: '#00E6FF',
    primarySoft: 'rgba(0, 230, 255, 0.16)',
    border: 'rgba(0, 230, 255, 0.62)',
    glow: 'rgba(0, 230, 255, 0.34)',
    ledBgOn: 'linear-gradient(180deg, rgba(0, 230, 255, 0.22), rgba(11, 18, 32, 0.96))',
    badgeText: '#A5F3FC',
  },
  3: {
    id: 3,
    name: 'Mondo 3 · Champagne Gold',
    track: 'hex-boss',
    trackLabel: 'HEX-BOSS',
    primary: '#D4AF37',
    primarySoft: 'rgba(212, 175, 55, 0.2)',
    border: 'rgba(212, 175, 55, 0.78)',
    glow: 'rgba(212, 175, 55, 0.36)',
    ledBgOn: 'linear-gradient(180deg, rgba(212, 175, 55, 0.24), rgba(11, 18, 32, 0.96))',
    badgeText: '#F6E29C',
  },
};

interface HexLevel {
  id: string;
  lvNum: number;
  world: WorldId;
  target: number;
  initial: number;
  parMoves: number;
  lockedBit?: number;
  label: string;
  subtitle: string;
  hint: string;
}

const HEX_LEVELS: readonly HexLevel[] = [
  // Mondo 1 — Phosphor Green (hex-calm)
  {
    id: 'bd',
    lvNum: 1,
    world: 1,
    target: 0xbd,
    initial: 0x18,
    parMoves: 3,
    label: '0xBD · BDsound!',
    subtitle: 'Allinea il registro di boot sulla firma esadecimale storica',
    hint: 'Percorso Par (3): ~NOT -> XOR 0x0F -> XOR 0x55',
  },
  {
    id: 'ca',
    lvNum: 2,
    world: 1,
    target: 0xca,
    initial: 0x60,
    parMoves: 3,
    label: '0xCA · Calm',
    subtitle: 'Stabilizza la maschera di stato in modalità silenziosa',
    hint: 'Percorso Par (3): >> 1 -> XOR 0x55 -> ROL',
  },
  {
    id: '42',
    lvNum: 3,
    world: 1,
    target: 0x42,
    initial: 0x8b,
    parMoves: 3,
    label: '0x42 · Answer',
    subtitle: 'La risposta fondamentale a 8 bit',
    hint: 'Percorso Par (3): XOR 0x55 -> ROL -> ~NOT',
  },
  {
    id: 'a1',
    lvNum: 4,
    world: 1,
    target: 0xa1,
    initial: 0x7a,
    parMoves: 3,
    label: '0xA1 · AI',
    subtitle: 'Calibra il registro di inferenza senza forzature',
    hint: 'Percorso Par (3): XOR 0x55 -> << 1 -> ~NOT',
  },

  // Mondo 2 — Cyber Cyan (hex-groove) — Sfida Par Mosse ★
  {
    id: '5a',
    lvNum: 5,
    world: 2,
    target: 0x5a,
    initial: 0x77,
    parMoves: 3,
    label: '0x5A · Sync',
    subtitle: 'Sfida Par ★: allinea il byte alternato di clock in 3 mosse',
    hint: 'Percorso Par (3): XOR 0xF0 -> ROL -> XOR 0x55',
  },
  {
    id: 'f0',
    lvNum: 6,
    world: 2,
    target: 0xf0,
    initial: 0xd2,
    parMoves: 3,
    label: '0xF0 · MaskHi',
    subtitle: 'Sfida Par ★: isola il nibble superiore del registro',
    hint: 'Percorso Par (3): ~NOT -> XOR 0x55 -> << 1',
  },
  {
    id: '3c',
    lvNum: 7,
    world: 2,
    target: 0x3c,
    initial: 0x66,
    parMoves: 4,
    label: '0x3C · Window',
    subtitle: 'Sfida Par ★: centra i 4 bit interni con rotazione e XOR',
    hint: 'Percorso Par (4): << 1 -> XOR 0x55 -> ROL -> XOR 0x0F',
  },
  {
    id: '99',
    lvNum: 8,
    world: 2,
    target: 0x99,
    initial: 0x44,
    parMoves: 4,
    label: '0x99 · Mirror',
    subtitle: 'Sfida Par ★: simmetria speculare dei due nibble',
    hint: 'Percorso Par (4): XOR 0xF0 -> ROL -> XOR 0x0F -> ~NOT',
  },

  // Mondo 3 — Amber Gold (hex-boss) — 1 Bit Write-Protected!
  {
    id: 'de',
    lvNum: 9,
    world: 3,
    target: 0xde,
    initial: 0x35,
    parMoves: 4,
    lockedBit: 7,
    label: '0xDE · Guarded',
    subtitle: 'Bit b7 protetto in scrittura: aggiralo con shift/rotate/XOR!',
    hint: 'Percorso (4): XOR 0x0F -> << 1 -> XOR 0x55 -> ~NOT',
  },
  {
    id: 'ad',
    lvNum: 10,
    world: 3,
    target: 0xad,
    initial: 0x04,
    parMoves: 4,
    lockedBit: 3,
    label: '0xAD · FuseLock',
    subtitle: 'Bit b3 write-protected: usa operazioni bitwise per sbloccarlo!',
    hint: 'Percorso (4): ~NOT -> XOR 0x55 -> ROL -> XOR 0xF0',
  },
  {
    id: 'be',
    lvNum: 11,
    world: 3,
    target: 0xbe,
    initial: 0x05,
    parMoves: 4,
    lockedBit: 0,
    label: '0xBE · LSB-Lock',
    subtitle: 'Bit b0 protetto in scrittura: ruota e shifta per azzerarlo!',
    hint: 'Percorso (4): ~NOT -> XOR 0x55 -> ROL -> << 1',
  },
  {
    id: 'ef',
    lvNum: 12,
    world: 3,
    target: 0xef,
    initial: 0xbb,
    parMoves: 4,
    lockedBit: 4,
    label: '0xEF · FinalFuse',
    subtitle: 'Boss Finale! Bit b4 protetto: chiudi la sequenza 0xDEADBEEF!',
    hint: 'Percorso (4): >> 1 -> XOR 0x55 -> << 1 -> ~NOT',
  },
];

interface BitOp {
  id: string;
  label: string;
  detail: string;
  tone: 'cyan' | 'amber' | 'green';
  shiftDir?: ShiftAnimDir;
  apply: (value: number) => number;
}

const BIT_OPS: readonly BitOp[] = [
  {
    id: 'xor-0f',
    label: 'XOR 0x0F',
    detail: 'Nibble basso',
    tone: 'cyan',
    apply: (v) => (v ^ 0x0f) & 0xff,
  },
  {
    id: 'xor-55',
    label: 'XOR 0x55',
    detail: 'Bit alternati',
    tone: 'cyan',
    apply: (v) => (v ^ 0x55) & 0xff,
  },
  {
    id: 'xor-f0',
    label: 'XOR 0xF0',
    detail: 'Nibble alto',
    tone: 'cyan',
    apply: (v) => (v ^ 0xf0) & 0xff,
  },
  {
    id: 'lshift',
    label: '<< 1',
    detail: 'Shift sx',
    tone: 'amber',
    shiftDir: 'left',
    apply: (v) => (v << 1) & 0xff,
  },
  {
    id: 'rshift',
    label: '>> 1',
    detail: 'Shift dx',
    tone: 'amber',
    shiftDir: 'right',
    apply: (v) => (v >> 1) & 0xff,
  },
  {
    id: 'rol',
    label: 'ROL',
    detail: 'Ruota sx 1b',
    tone: 'green',
    shiftDir: 'rol',
    apply: (v) => ((v << 1) | (v >> 7)) & 0xff,
  },
  {
    id: 'not',
    label: '~NOT',
    detail: 'Inverti 8b',
    tone: 'green',
    apply: (v) => ~v & 0xff,
  },
];

const SEGMENT_MAP: Record<string, readonly [number, number, number, number, number, number, number]> = {
  '0': [1, 1, 1, 1, 1, 1, 0],
  '1': [0, 1, 1, 0, 0, 0, 0],
  '2': [1, 1, 0, 1, 1, 0, 1],
  '3': [1, 1, 1, 1, 0, 0, 1],
  '4': [0, 1, 1, 0, 0, 1, 1],
  '5': [1, 0, 1, 1, 0, 1, 1],
  '6': [1, 0, 1, 1, 1, 1, 1],
  '7': [1, 1, 1, 0, 0, 0, 0],
  '8': [1, 1, 1, 1, 1, 1, 1],
  '9': [1, 1, 1, 1, 0, 1, 1],
  A: [1, 1, 1, 0, 1, 1, 1],
  B: [0, 0, 1, 1, 1, 1, 1],
  C: [1, 0, 0, 1, 1, 1, 0],
  D: [0, 1, 1, 1, 1, 0, 1],
  E: [1, 0, 0, 1, 1, 1, 1],
  F: [1, 0, 0, 0, 1, 1, 1],
};

function SevenSegmentDigit({
  char,
  color,
  glowColor,
}: {
  char: string;
  color: string;
  glowColor: string;
}) {
  const segs = SEGMENT_MAP[char.toUpperCase()] ?? [0, 0, 0, 0, 0, 0, 0];
  const offFill = 'rgba(148, 163, 184, 0.08)';

  const segmentPaths = [
    // a (top)
    'M 5 3 L 19 3 L 16.5 6 L 7.5 6 Z',
    // b (top-right)
    'M 20 4 L 20 16.5 L 17 14.5 L 17 6.5 Z',
    // c (bottom-right)
    'M 20 18.5 L 20 31 L 17 28.5 L 17 20.5 Z',
    // d (bottom)
    'M 5 32 L 7.5 29 L 16.5 29 L 19 32 Z',
    // e (bottom-left)
    'M 4 18.5 L 7 20.5 L 7 28.5 L 4 31 Z',
    // f (top-left)
    'M 4 4 L 7 6.5 L 7 14.5 L 4 16.5 Z',
    // g (middle)
    'M 5.5 17.5 L 7.8 15.6 L 16.2 15.6 L 18.5 17.5 L 16.2 19.4 L 7.8 19.4 Z',
  ];

  return (
    <svg
      viewBox="0 0 24 35"
      width={16}
      height={24}
      aria-hidden="true"
      style={{ display: 'block', overflow: 'visible' }}
    >
      {segmentPaths.map((d, idx) => {
        const isLit = segs[idx] === 1;
        return (
          <path
            key={idx}
            d={d}
            fill={isLit ? color : offFill}
            style={
              isLit
                ? {
                    filter: `drop-shadow(0 0 3px ${color}) drop-shadow(0 0 7px ${glowColor})`,
                  }
                : undefined
            }
          />
        );
      })}
    </svg>
  );
}

function SevenSegmentHexDisplay({
  label,
  value,
  color,
  glowColor,
}: {
  label: string;
  value: number;
  color: string;
  glowColor: string;
}) {
  const hexDigits = (value & 0xff).toString(16).toUpperCase().padStart(2, '0');

  return (
    <div
      style={{
        position: 'relative',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 2,
        padding: '4px 7px',
        borderRadius: 10,
        background:
          'linear-gradient(155deg, rgba(255, 255, 255, 0.05) 0%, rgba(255, 255, 255, 0) 36%), linear-gradient(180deg, #02050B 0%, #070D19 100%)',
        border: '1.5px solid rgba(167, 139, 250, 0.4)',
        boxShadow: `inset 0 3px 12px rgba(0, 0, 0, 0.96), inset 0 1px 0 rgba(246, 226, 156, 0.16), 0 0 16px ${glowColor}`,
      }}
    >
      <span
        className="mono"
        style={{
          fontSize: '0.62rem',
          fontWeight: 800,
          letterSpacing: '0.1em',
          color: '#DDD6FE',
        }}
      >
        {label}
      </span>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4 }}>
        <span
          className="mono"
          style={{
            fontSize: '0.78rem',
            fontWeight: 800,
            color,
            opacity: 0.78,
            textShadow: `0 0 8px ${glowColor}`,
            marginBottom: 2,
          }}
        >
          0x
        </span>
        <SevenSegmentDigit char={hexDigits[0]} color={color} glowColor={glowColor} />
        <SevenSegmentDigit char={hexDigits[1]} color={color} glowColor={glowColor} />
      </div>
    </div>
  );
}

function formatHex(value: number): string {
  return `0x${(value & 0xff).toString(16).toUpperCase().padStart(2, '0')}`;
}

function formatBin(value: number): string {
  const bin = (value & 0xff).toString(2).padStart(8, '0');
  return `${bin.slice(0, 4)} ${bin.slice(4)}`;
}

function computeStars(moves: number, parMoves: number): number {
  if (moves <= parMoves) return 3;
  if (moves <= parMoves + 2) return 2;
  return 1;
}

const BIT_INDICES = [7, 6, 5, 4, 3, 2, 1, 0] as const;

const OP_TONE_BORDER: Record<BitOp['tone'], string> = {
  cyan: 'rgba(34, 211, 238, 0.5)',
  amber: 'rgba(245, 158, 11, 0.5)',
  green: 'rgba(34, 197, 94, 0.5)',
};

const OP_TONE_COLOR: Record<BitOp['tone'], string> = {
  cyan: '#22D3EE',
  amber: '#FBBF24',
  green: '#4ADE80',
};

export function HexCalmGame() {
  const [levelIdx, setLevelIdx] = useState<number>(0);
  const [hintStage, setHintStage] = useState<number>(0);
  const level = HEX_LEVELS[levelIdx];
  const world = WORLDS[level.world];

  const [history, setHistory] = useState<number[]>([level.initial]);
  const [paused, setPaused] = useState<boolean>(false);
  const [musicOn, setMusicOn] = useState<boolean>(true);
  const [sfxOn, setSfxOn] = useState<boolean>(true);
  const [streak, setStreak] = useState<number>(0);
  const [starsByLevel, setStarsByLevel] = useState<Record<string, number>>({});
  const [lockNotice, setLockNotice] = useState<string | null>(null);
  const [shiftAnim, setShiftAnim] = useState<{ dir: ShiftAnimDir; phase: 'start' | 'end' } | null>(
    null,
  );

  const synthRef = useRef<ChiptuneSynth | null>(null);
  const currentTrackRef = useRef<ChiptuneTrack | null>(null);
  const shiftTimerRef = useRef<number | null>(null);
  const shiftRafRef = useRef<number | null>(null);

  useEffect(() => {
    const synth = new ChiptuneSynth();
    synthRef.current = synth;
    synth.startMusic(WORLDS[1].track);
    currentTrackRef.current = WORLDS[1].track;
    return () => {
      if (shiftTimerRef.current !== null) window.clearTimeout(shiftTimerRef.current);
      if (shiftRafRef.current !== null) window.cancelAnimationFrame(shiftRafRef.current);
      synth.dispose();
      synthRef.current = null;
      currentTrackRef.current = null;
    };
  }, []);

  useEffect(() => {
    const synth = synthRef.current;
    if (!synth) return;
    synth.setLocalMuted(paused);
    if (!paused && musicOn && currentTrackRef.current !== world.track) {
      synth.startMusic(world.track);
      currentTrackRef.current = world.track;
    }
  }, [musicOn, paused, world.track]);

  const current = history[history.length - 1] ?? level.initial;
  const hintSteps = level.hint.replace(/^[^:]*:\s*/, '').split(' -> ');
  const moves = history.length - 1;
  const isMatched = current === level.target;

  const solvedCount = Object.keys(starsByLevel).length;
  const totalStars = useMemo(
    () => Object.values(starsByLevel).reduce((acc, s) => acc + s, 0),
    [starsByLevel],
  );

  const diffCount = useMemo(() => {
    let diff = (current ^ level.target) & 0xff;
    let count = 0;
    while (diff > 0) {
      count += diff & 1;
      diff >>= 1;
    }
    return count;
  }, [current, level.target]);

  const worldLevels = useMemo(
    () => HEX_LEVELS.filter((lv) => lv.world === level.world),
    [level.world],
  );

  const triggerShiftAnimation = useCallback((dir: ShiftAnimDir) => {
    if (shiftTimerRef.current !== null) window.clearTimeout(shiftTimerRef.current);
    if (shiftRafRef.current !== null) window.cancelAnimationFrame(shiftRafRef.current);

    setShiftAnim({ dir, phase: 'start' });
    shiftRafRef.current = window.requestAnimationFrame(() => {
      shiftRafRef.current = window.requestAnimationFrame(() => {
        setShiftAnim({ dir, phase: 'end' });
      });
    });

    shiftTimerRef.current = window.setTimeout(() => {
      shiftTimerRef.current = null;
      setShiftAnim(null);
    }, 260);
  }, []);

  const toggleMusic = () => {
    const synth = synthRef.current;
    if (!synth) return;
    if (musicOn) {
      synth.stopMusic();
      currentTrackRef.current = null;
      setMusicOn(false);
    } else {
      synth.startMusic(world.track);
      currentTrackRef.current = world.track;
      setMusicOn(true);
    }
  };

  const selectLevel = (idx: number) => {
    const next = HEX_LEVELS[idx];
    setLevelIdx(idx);
    setHintStage(0);
    setHistory([next.initial]);
    setLockNotice(null);
    setShiftAnim(null);
    if (sfxOn && !paused) {
      synthRef.current?.playBlip(false);
    }
  };

  const selectWorld = (wId: WorldId) => {
    const firstIdx = HEX_LEVELS.findIndex((lv) => lv.world === wId);
    if (firstIdx >= 0) {
      selectLevel(firstIdx);
    }
  };

  const applyValue = (nextValue: number, highBlip = false, shiftDir?: ShiftAnimDir) => {
    if (paused) return;
    const masked = nextValue & 0xff;
    const wasMatched = current === level.target;
    const nowMatched = masked === level.target;
    const nextMoves = history.length;

    setLockNotice(null);
    setHistory((prev) => [...prev, masked]);
    if (shiftDir) {
      triggerShiftAnimation(shiftDir);
    }

    if (!wasMatched && nowMatched) {
      const earnedStars = computeStars(nextMoves, level.parMoves);
      const isNewSolve = starsByLevel[level.id] === undefined;
      setStarsByLevel((prev) => ({
        ...prev,
        [level.id]: Math.max(prev[level.id] ?? 0, earnedStars),
      }));
      if (isNewSolve) {
        setStreak((prev) => prev + 1);
      }
      if (sfxOn) {
        if (level.lvNum === HEX_LEVELS.length || level.lvNum % 4 === 0) {
          synthRef.current?.playWin();
        } else {
          synthRef.current?.playLevelUp();
        }
      }
    } else if (sfxOn) {
      synthRef.current?.playBlip(highBlip);
    }
  };

  const handleToggleBit = (bitIndex: number) => {
    if (paused) return;
    if (level.lockedBit === bitIndex) {
      setLockNotice(`Bit b${bitIndex} WRITE-PROTECTED! Usa XOR / shift / ROL`);
      if (sfxOn) {
        synthRef.current?.playBlip(false);
      }
      return;
    }
    const nextVal = current ^ (1 << bitIndex);
    const bitTurnedOn = ((nextVal >> bitIndex) & 1) === 1;
    applyValue(nextVal, bitTurnedOn);
  };

  const handleUndo = () => {
    if (paused || history.length <= 1) return;
    setHistory((prev) => prev.slice(0, prev.length - 1));
    setLockNotice(null);
    if (sfxOn) {
      synthRef.current?.playBlip(false);
    }
  };

  const handleReset = useCallback(() => {
    setPaused(false);
    setHistory([level.initial]);
    setLockNotice(null);
    setShiftAnim(null);
    if (sfxOn) {
      synthRef.current?.playBlip(false);
    }
  }, [level.initial, sfxOn]);

  const handleNextLevel = () => {
    const nextIdx = (levelIdx + 1) % HEX_LEVELS.length;
    selectLevel(nextIdx);
  };

  const currentEarnedStars = isMatched ? computeStars(moves, level.parMoves) : 0;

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
        background: 'linear-gradient(180deg, rgba(30, 27, 54, 0.9) 0%, rgba(11, 17, 30, 0.95) 100%)',
        border: `1px solid ${world.border}`,
      }}
      title={`${totalStars}/${HEX_LEVELS.length * 3} stelle · LV ${level.lvNum}/${HEX_LEVELS.length} · ${solvedCount}/12 risolti · ${moves} mosse (PAR ${level.parMoves})`}
    >
      <span style={{ color: '#FCD34D' }}>★{totalStars}</span>
      <span style={{ color: '#6EE7B7' }}>L{level.lvNum}</span>
      <span style={{ color: isMatched ? '#6EE7B7' : '#A5F3FC' }}>
        {moves}/{level.parMoves}
      </span>
    </div>
  );

  const iconBtn = (): CSSProperties => ({
    minHeight: 28,
    minWidth: 32,
    padding: 0,
    justifyContent: 'center',
    flexShrink: 0,
  });

  return (
    <ArcadeStage
      title="HexCalm 8-Bit"
      subtitle={`Workbench Hardware · ${level.label} — ${level.subtitle}`}
      tutorialHint={`Aziona gli interruttori a levetta sotto gli 8 LED o usa gli operatori bitwise (XOR, << 1, >> 1, ROL, ~NOT) per allineare CURRENT a TARGET.`}
      paused={paused}
      onTogglePause={() => setPaused((p) => !p)}
      onRestart={handleReset}
      hudTop={hudTop}
    >
      <div
        style={{
          position: 'relative',
          width: '100%',
          flex: '1 1 0',
          minHeight: 0,
          overflow: 'hidden',
          borderRadius: 12,
          padding: 6,
          boxSizing: 'border-box',
          border: `1.5px solid ${isMatched ? '#10B981' : 'rgba(167, 139, 250, 0.52)'}`,
          background:
            'radial-gradient(circle at 18% 0%, rgba(167, 139, 250, 0.16) 0%, transparent 48%), linear-gradient(155deg, #2B2D47 0%, #1B2438 46%, #0C1220 100%)',
          boxShadow: isMatched
            ? '0 0 24px rgba(16, 185, 129, 0.36), inset 0 0 0 2px rgba(212, 175, 55, 0.28)'
            : 'inset 0 0 0 2px rgba(212, 175, 55, 0.22)',
          display: 'flex',
          flexDirection: 'column',
          gap: 5,
        }}
      >
        {/* World tabs + audio toggles */}
        <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
          {([1, 2, 3] as const).map((wId) => {
            const wt = WORLDS[wId];
            const active = level.world === wId;
            const worldSolved = HEX_LEVELS.filter(
              (lv) => lv.world === wId && starsByLevel[lv.id] !== undefined,
            ).length;
            return (
              <button
                key={wId}
                type="button"
                onClick={() => selectWorld(wId)}
                className="mono"
                style={{
                  flex: 1,
                  minWidth: 0,
                  height: 28,
                  padding: '0 4px',
                  borderRadius: 8,
                  fontSize: '0.68rem',
                  fontWeight: 800,
                  whiteSpace: 'nowrap',
                  cursor: 'pointer',
                  border: `1.5px solid ${active ? wt.border : 'rgba(148, 163, 184, 0.24)'}`,
                  background: active ? wt.primarySoft : 'rgba(15, 23, 34, 0.84)',
                  color: active ? wt.badgeText : '#94A3B8',
                  boxShadow: active ? `0 0 12px ${wt.glow}` : 'none',
                }}
              >
                W{wId} · {worldSolved}/4
              </button>
            );
          })}
          <button
            type="button"
            className={`btn mono ${musicOn ? 'btn-primary' : 'btn-ghost'}`}
            onClick={toggleMusic}
            aria-pressed={musicOn}
            aria-label={musicOn ? `Musica ${world.trackLabel} attiva` : 'Musica spenta'}
            title={musicOn ? world.trackLabel : 'MUSIC OFF'}
            style={iconBtn()}
          >
            <Music size={14} />
          </button>
          <button
            type="button"
            className={`btn ${sfxOn ? 'btn-secondary' : 'btn-ghost'}`}
            onClick={() => setSfxOn((prev) => !prev)}
            aria-pressed={sfxOn}
            aria-label="Attiva o disattiva SFX 8-bit"
            style={iconBtn()}
          >
            {sfxOn ? <Volume2 size={14} /> : <VolumeX size={14} />}
          </button>
        </div>

        {/* 4 level chips of the current world */}
        <div
          role="tablist"
          aria-label="Livelli registro esadecimale"
          style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 5 }}
        >
          {worldLevels.map((lv) => {
            const idx = HEX_LEVELS.findIndex((item) => item.id === lv.id);
            const stars = starsByLevel[lv.id] ?? 0;
            const active = idx === levelIdx;
            return (
              <button
                key={lv.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => selectLevel(idx)}
                className="mono"
                style={{
                  height: 28,
                  padding: '0 2px',
                  borderRadius: 8,
                  fontSize: '0.66rem',
                  fontWeight: 800,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  cursor: 'pointer',
                  border: `1.5px solid ${
                    active
                      ? world.primary
                      : stars > 0
                        ? 'rgba(34, 197, 94, 0.5)'
                        : 'rgba(148, 163, 184, 0.24)'
                  }`,
                  background: active ? world.primarySoft : 'rgba(10, 16, 25, 0.9)',
                  color: active ? '#F8FAFC' : stars > 0 ? '#86EFAC' : '#94A3B8',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 3,
                }}
              >
                <span>{formatHex(lv.target)}</span>
                <span style={{ fontSize: '0.56rem', color: stars > 0 ? '#FBBF24' : '#64748B' }}>
                  {stars > 0 ? '★'.repeat(stars) : ''}
                </span>
              </button>
            );
          })}
        </div>

        {/* 7-segment displays + binary telemetry */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'auto auto minmax(0, 1fr)',
            gap: 6,
            alignItems: 'center',
            padding: '5px 6px',
            borderRadius: 10,
            background: 'linear-gradient(180deg, #0D1420 0%, #060A11 100%)',
            border: `1.5px solid ${world.border}`,
            boxShadow: `inset 0 2px 10px rgba(0, 0, 0, 0.85), 0 0 10px ${world.glow}`,
          }}
        >
          <SevenSegmentHexDisplay
            label="CURRENT"
            value={current}
            color={isMatched ? '#34D399' : world.primary}
            glowColor={isMatched ? 'rgba(52, 211, 153, 0.55)' : world.glow}
          />
          <SevenSegmentHexDisplay
            label="TARGET"
            value={level.target}
            color="#FBBF24"
            glowColor="rgba(251, 191, 36, 0.45)"
          />
          <div
            className="mono"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
              minWidth: 0,
              whiteSpace: 'nowrap',
              fontSize: '0.62rem',
              color: '#94A3B8',
            }}
          >
            <div>
              BIN <strong style={{ color: '#E2E8F0' }}>{formatBin(current)}</strong>
            </div>
            <div>
              TGT <strong style={{ color: '#FDE68A' }}>{formatBin(level.target)}</strong>
            </div>
            <div>
              <strong style={{ color: '#FBBF24' }}>{streak}🔥</strong> D
              <strong style={{ color: '#E2E8F0' }}>{current}</strong>{' '}
              <span style={{ color: diffCount === 0 ? '#4ADE80' : '#CBD5E1' }}>
                Δ{diffCount}
              </span>
            </div>
          </div>
        </div>

        {/* 8-bit LED + toggle bank: fills the remaining height */}
        <div
          style={{
            position: 'relative',
            flex: '1 1 0',
            minHeight: 0,
            overflow: 'hidden',
            background:
              'radial-gradient(circle at 50% 0%, rgba(167, 139, 250, 0.14) 0%, transparent 56%), linear-gradient(180deg, #252B42 0%, #161F31 55%, #0D1424 100%)',
            border: `1.5px solid ${isMatched ? 'rgba(16, 185, 129, 0.9)' : 'rgba(212, 175, 55, 0.65)'}`,
            borderRadius: 10,
            padding: 4,
            boxSizing: 'border-box',
          }}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(8, minmax(0, 1fr))',
              gap: 3,
              height: '100%',
            }}
          >
            {BIT_INDICES.map((bit) => {
              const isOn = ((current >> bit) & 1) === 1;
              const targetOn = ((level.target >> bit) & 1) === 1;
              const matchesBit = isOn === targetOn;
              const isLocked = level.lockedBit === bit;

              const slideOffsetPx =
                shiftAnim && shiftAnim.phase === 'start'
                  ? shiftAnim.dir === 'right'
                    ? -14
                    : shiftAnim.dir === 'rol' && bit === 0
                      ? -24
                      : 14
                  : 0;

              return (
                <button
                  key={bit}
                  type="button"
                  onClick={() => handleToggleBit(bit)}
                  aria-label={`Interruttore bit ${bit}, valore ${isOn ? 1 : 0}${isLocked ? ', protetto in scrittura' : ''}`}
                  style={{
                    minHeight: 0,
                    height: '100%',
                    padding: '3px 1px',
                    borderRadius: 8,
                    cursor: isLocked ? 'not-allowed' : 'pointer',
                    border: `1.5px solid ${
                      isLocked
                        ? '#F59E0B'
                        : isMatched
                          ? '#22C55E'
                          : matchesBit
                            ? 'rgba(34, 197, 94, 0.5)'
                            : 'rgba(148, 163, 184, 0.28)'
                    }`,
                    background: isOn
                      ? isMatched
                        ? 'linear-gradient(180deg, rgba(34, 197, 94, 0.24), rgba(16, 40, 26, 0.92))'
                        : world.ledBgOn
                      : 'linear-gradient(180deg, #131D2D, #090E16)',
                    boxShadow: isOn
                      ? `0 0 11px ${isMatched ? 'rgba(34, 197, 94, 0.35)' : world.glow}`
                      : 'inset 0 2px 6px rgba(0, 0, 0, 0.7)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 2,
                    position: 'relative',
                    overflow: 'hidden',
                  }}
                >
                  {isLocked && (
                    <Lock
                      size={10}
                      style={{
                        position: 'absolute',
                        top: 3,
                        right: 3,
                        color: '#FBBF24',
                      }}
                    />
                  )}

                  {/* 3D Domed Glass LED with deeper lens reflections & sliding animation */}
                  <span
                    style={{
                      position: 'relative',
                      width: 20,
                      height: 20,
                      borderRadius: '50%',
                      padding: 2,
                      background:
                        'linear-gradient(145deg, #FFF2B8 0%, #D4AF37 48%, #5B420D 100%)',
                      boxShadow:
                        'inset 0 1px 2px rgba(0,0,0,0.82), 0 1px 3px rgba(0,0,0,0.72), 0 0 0 1px rgba(246, 226, 156, 0.22)',
                      display: 'grid',
                      placeItems: 'center',
                      transform: `translateX(${slideOffsetPx}px)`,
                      transition:
                        shiftAnim?.phase === 'end'
                          ? 'transform 210ms cubic-bezier(0.22, 1, 0.36, 1)'
                          : 'none',
                    }}
                  >
                    <span
                      style={{
                        position: 'relative',
                        width: 14,
                        height: 14,
                        borderRadius: '50%',
                        background: isOn
                          ? isMatched
                            ? 'radial-gradient(circle at 36% 32%, #FFFFFF 0%, #6EE7B7 34%, #10B981 68%, #064E3B 100%)'
                            : `radial-gradient(circle at 36% 32%, #FFFFFF 0%, ${world.primary} 46%, #0B1220 96%)`
                          : 'radial-gradient(circle at 36% 32%, #64748B 0%, #1E293B 46%, #060A12 100%)',
                        boxShadow: isOn
                          ? `0 0 14px ${isMatched ? '#10B981' : world.primary}, inset 0 -3px 4px rgba(0,0,0,0.55), inset 0 1px 2px rgba(255,255,255,0.65)`
                          : 'inset 0 2px 5px rgba(0,0,0,0.92), inset 0 -1px 2px rgba(148, 163, 184, 0.22)',
                        overflow: 'hidden',
                      }}
                    >
                      {/* Primary upper-left glass lens specular crescent */}
                      <span
                        aria-hidden="true"
                        style={{
                          position: 'absolute',
                          top: 1.5,
                          left: 2.5,
                          width: 7,
                          height: 4,
                          borderRadius: '50%',
                          background:
                            'linear-gradient(180deg, rgba(255, 255, 255, 0.92) 0%, rgba(255, 255, 255, 0.15) 100%)',
                          transform: 'rotate(-28deg)',
                        }}
                      />
                      {/* Lower-right internal caustic bounce reflection */}
                      <span
                        aria-hidden="true"
                        style={{
                          position: 'absolute',
                          bottom: 1.5,
                          right: 2,
                          width: 4.5,
                          height: 2.2,
                          borderRadius: '50%',
                          background: isOn
                            ? 'rgba(255, 255, 255, 0.55)'
                            : 'rgba(148, 163, 184, 0.24)',
                          transform: 'rotate(-28deg)',
                        }}
                      />
                    </span>
                  </span>

                  {/* Realistic 3D Mechanical Toggle Switch */}
                  <div
                    aria-hidden="true"
                    style={{
                      position: 'relative',
                      width: 22,
                      height: 30,
                      borderRadius: 6,
                      background: 'linear-gradient(180deg, #090E17 0%, #1E293B 100%)',
                      border: '1px solid rgba(148, 163, 184, 0.35)',
                      boxShadow: 'inset 0 2px 5px rgba(0, 0, 0, 0.9)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {/* Hex mounting nut bushing */}
                    <span
                      style={{
                        position: 'absolute',
                        width: 14,
                        height: 14,
                        borderRadius: 3,
                        background:
                          'linear-gradient(135deg, #CBD5E1 0%, #64748B 52%, #334155 100%)',
                        border: '1px solid #0F172A',
                        boxShadow: '0 1px 3px rgba(0, 0, 0, 0.8)',
                        transform: 'rotate(45deg)',
                      }}
                    />
                    <span
                      style={{
                        position: 'absolute',
                        width: 10,
                        height: 10,
                        borderRadius: '50%',
                        background: '#050810',
                      }}
                    />

                    {/* Pivoting chrome bat handle (UP = 1, DOWN = 0) */}
                    <span
                      style={{
                        position: 'absolute',
                        width: 7,
                        height: 16,
                        borderRadius: 999,
                        background: isLocked
                          ? 'linear-gradient(90deg, #92400E, #F59E0B, #78350F)'
                          : isOn
                            ? 'linear-gradient(90deg, #94A3B8, #FFFFFF 48%, #64748B)'
                            : 'linear-gradient(90deg, #475569, #CBD5E1 48%, #334155)',
                        border: '1px solid rgba(15, 23, 42, 0.65)',
                        boxShadow: isOn
                          ? '0 -3px 5px rgba(0, 0, 0, 0.65), 0 0 6px rgba(255, 255, 255, 0.25)'
                          : '0 3px 5px rgba(0, 0, 0, 0.75)',
                        transformOrigin: '50% 50%',
                        transform: isOn
                          ? 'translateY(-6px) scaleY(1.04)'
                          : 'translateY(6px) scaleY(0.96)',
                        transition: 'transform 115ms cubic-bezier(0.22, 1, 0.36, 1)',
                      }}
                    >
                      {/* Metallic tip ball */}
                      <span
                        style={{
                          position: 'absolute',
                          left: -1,
                          top: isOn ? -2 : undefined,
                          bottom: isOn ? undefined : -2,
                          width: 7,
                          height: 7,
                          borderRadius: '50%',
                          background:
                            'radial-gradient(circle at 35% 35%, #FFFFFF, #94A3B8 65%, #334155)',
                        }}
                      />
                    </span>
                  </div>

                  {/* Bit State & Index */}
                  <div
                    className="mono"
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      lineHeight: 1.05,
                    }}
                  >
                    <span
                      style={{
                        fontSize: '0.76rem',
                        fontWeight: 800,
                        color: isOn ? '#F8FAFC' : '#64748B',
                      }}
                    >
                      {isOn ? '1' : '0'}
                    </span>
                    <span
                      style={{
                        fontSize: '0.58rem',
                        color: isLocked ? '#FBBF24' : '#94A3B8',
                      }}
                    >
                      b{bit}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {shiftAnim && (
            <span
              className="mono"
              style={{
                position: 'absolute',
                top: 4,
                left: 0,
                right: 0,
                textAlign: 'center',
                fontSize: '0.64rem',
                fontWeight: 800,
                color: '#00E6FF',
                textShadow: '0 0 8px rgba(0, 230, 255, 0.65)',
                pointerEvents: 'none',
              }}
            >
              {shiftAnim.dir === 'left'
                ? '◀◀ SHIFT << 1'
                : shiftAnim.dir === 'right'
                  ? 'SHIFT >> 1 ▶▶'
                  : '⟲ ROTATE LEFT (ROL)'}
            </span>
          )}

          {lockNotice && (
            <div
              className="mono"
              style={{
                position: 'absolute',
                left: 6,
                right: 6,
                top: 6,
                padding: '4px 8px',
                borderRadius: 7,
                background: 'rgba(60, 40, 8, 0.94)',
                border: '1px solid rgba(245, 158, 11, 0.45)',
                color: '#FDE68A',
                fontSize: '0.68rem',
                textAlign: 'center',
              }}
            >
              {lockNotice}
            </div>
          )}

          {isMatched && (
            <div
              className="badge-success row-between"
              style={{
                position: 'absolute',
                left: 6,
                right: 6,
                bottom: 6,
                padding: '5px 8px',
                borderRadius: 10,
                fontWeight: 700,
                border: '1.5px solid rgba(34, 197, 94, 0.78)',
                background: 'rgba(6, 40, 26, 0.96)',
                gap: 6,
              }}
            >
              <span className="row" style={{ gap: 5, fontSize: '0.74rem', minWidth: 0 }}>
                <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
                <span style={{ whiteSpace: 'nowrap' }}>
                  {formatHex(level.target)} · {moves} mosse · {'★'.repeat(currentEarnedStars)}
                </span>
              </span>
              <button
                type="button"
                className="btn btn-primary mono"
                onClick={handleNextLevel}
                style={{ padding: '0 10px', minHeight: 32, fontSize: '0.72rem', flexShrink: 0 }}
              >
                <span>{levelIdx === HEX_LEVELS.length - 1 ? 'Lv.1' : `Lv.${level.lvNum + 1}`}</span>
                <ArrowRight size={14} />
              </button>
            </div>
          )}
        </div>

        {/* ALU operator keys + undo (reset is in the toolbar) */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 4 }}>
          {BIT_OPS.map((op) => (
            <button
              key={op.id}
              type="button"
              className="btn btn-secondary mono"
              title={op.detail}
              style={{
                padding: '0 2px',
                minHeight: 36,
                justifyContent: 'center',
                whiteSpace: 'nowrap',
                fontSize: '0.68rem',
                fontWeight: 800,
                color: OP_TONE_COLOR[op.tone],
                border: `1.5px solid ${OP_TONE_BORDER[op.tone]}`,
                background:
                  'linear-gradient(180deg, rgba(22, 34, 50, 0.96), rgba(11, 17, 26, 0.98))',
              }}
              onClick={() => applyValue(op.apply(current), op.tone !== 'amber', op.shiftDir)}
            >
              {op.label}
            </button>
          ))}
          <button
            type="button"
            className="btn btn-ghost"
            onClick={handleUndo}
            disabled={history.length <= 1 || paused}
            aria-label="Annulla ultima mossa"
            style={{ padding: 0, minHeight: 36, justifyContent: 'center', fontSize: '0.68rem' }}
          >
            <Undo2 size={15} />
            <span>Undo</span>
          </button>
          <button
            type="button"
            className="btn btn-ghost mono"
            onClick={() => setHintStage((h) => Math.min(h + 1, 2))}
            disabled={paused || isMatched}
            aria-label="Suggerimento"
            title="Suggerimento"
            style={{
              gridColumn: '1 / -1',
              padding: '0 6px',
              minHeight: 40,
              justifyContent: 'center',
              whiteSpace: 'nowrap',
              fontSize: '0.66rem',
              color: hintStage > 0 ? '#FDE68A' : '#94A3B8',
            }}
          >
            <Lightbulb size={18} style={{ flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {hintStage === 0
                ? 'Hint'
                : hintStage === 1
                  ? `1° passo: ${hintSteps[0]}`
                  : hintSteps.join(' → ')}
            </span>
          </button>
        </div>

        {paused && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 15,
              borderRadius: 12,
              background: 'rgba(5, 8, 17, 0.78)',
              backdropFilter: 'blur(4px)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
            }}
          >
            <span
              className="mono"
              style={{
                fontSize: '1.1rem',
                fontWeight: 900,
                color: world.primary,
                letterSpacing: '0.12em',
              }}
            >
              WORKBENCH IN PAUSA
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
      </div>
    </ArcadeStage>
  );
}
