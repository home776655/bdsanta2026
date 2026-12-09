import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import {
  ArrowLeft,
  Crown,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { RotaryKnob } from '../components/RotaryKnob';
import {
  CEO_BYPASS_MESSAGES,
  CONSTRUCTIVE_MESSAGES,
  RATIO_LABELS,
  SMORZA_IDEAS,
  SMORZA_RESPONSES,
} from '../data/smorzaData';
import type { SmorzaIdeaItem, SmorzaMessageItem } from '../data/smorzaData';
import {
  SMORZA_DEFAULTS,
  SMORZA_PRESETS,
  SMORZA_RATIOS,
  attackMsToNorm,
  clamp,
  computeMeterSnapshot,
  computeStaticCompression,
  formatAttackMs,
  formatReleaseMs,
  normToAttackMs,
  normToReleaseMs,
  releaseMsToNorm,
  stepCompressionEnvelope,
} from '../dsp/smorzaEngine';
import type { SmorzaParams, SmorzaPreset, SmorzaRatio } from '../dsp/smorzaEngine';
import { pickWithoutRecentRepeat } from '../utils/antiRepeat';
import { isGlobalAudioMuted, subscribeGlobalAudioMuted } from '../utils/audioSettings';

export interface SmorzaUseiViewProps {
  onBack: () => void;
}

interface BurstParticle {
  id: number;
  angleDeg: number;
  distancePx: number;
  sizePx: number;
  delayMs: number;
}

/* ============================================================================
   Local Web Audio API Hardware SFX Engine
   ============================================================================ */

class SmorzaSfxEngine {
  private ctx: AudioContext | null = null;
  private lastTickAt = 0;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  public playKnobTick(muted: boolean): void {
    if (muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastTickAt < 45) return;
    this.lastTickAt = nowMs;

    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1180, t);
    osc.frequency.exponentialRampToValueAtTime(420, t + 0.018);

    gain.gain.setValueAtTime(0.032, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.02);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.024);
  }

  public playSwitchClick(muted: boolean, heavy = false): void {
    if (muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(heavy ? 320 : 640, t);
    osc.frequency.exponentialRampToValueAtTime(heavy ? 95 : 190, t + 0.035);

    gain.gain.setValueAtTime(heavy ? 0.065 : 0.04, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.045);
  }

  public playClampWhoosh(muted: boolean, intensity01: number): void {
    if (muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const strength = clamp(intensity01, 0.15, 1);

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(280 + strength * 220, t);
    osc.frequency.exponentialRampToValueAtTime(68, t + 0.24);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1600, t);
    filter.frequency.exponentialRampToValueAtTime(180, t + 0.24);

    gain.gain.setValueAtTime(0.055 * strength, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.28);
  }

  public playGoldenTriad(muted: boolean): void {
    if (muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    // Warm champagne-gold C5 - E5 - G5 - C6 arpeggiated chord
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const start = t + idx * 0.045;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.048, start + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.55);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.58);
    });
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
  }
}

/* ============================================================================
   Hardware Decorative Subcomponents
   ============================================================================ */

function RackHexScrew({ position }: { position: 'tl' | 'tr' | 'bl' | 'br' }) {
  const posStyle: Record<'tl' | 'tr' | 'bl' | 'br', CSSProperties> = {
    tl: { top: 10, left: 10 },
    tr: { top: 10, right: 10 },
    bl: { bottom: 10, left: 10 },
    br: { bottom: 10, right: 10 },
  };
  return (
    <svg
      width={14}
      height={14}
      viewBox="0 0 16 16"
      aria-hidden="true"
      style={{
        position: 'absolute',
        ...posStyle[position],
        opacity: 0.78,
        pointerEvents: 'none',
      }}
    >
      <circle cx={8} cy={8} r={7} fill="#0F172A" stroke="rgba(212, 175, 55, 0.42)" strokeWidth={1} />
      <circle cx={8} cy={8} r={5.4} fill="#1E293B" />
      <polygon
        points="8,4.2 11.2,6.1 11.2,9.9 8,11.8 4.8,9.9 4.8,6.1"
        fill="#0B1220"
        stroke="rgba(226, 232, 240, 0.22)"
        strokeWidth={0.7}
      />
    </svg>
  );
}

function BirdEmblemSvg({ glowing }: { glowing: boolean }) {
  const uid = useId().replace(/:/g, '');
  return (
    <svg
      width={36}
      height={36}
      viewBox="0 0 48 48"
      aria-hidden="true"
      style={{
        flexShrink: 0,
        filter: glowing
          ? 'drop-shadow(0 0 10px rgba(246, 226, 156, 0.65))'
          : 'drop-shadow(0 0 6px rgba(212, 175, 55, 0.35))',
        transition: 'filter 0.3s ease',
      }}
    >
      <defs>
        <linearGradient id={`bird-gold-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#F6E29C" />
          <stop offset="52%" stopColor="#D4AF37" />
          <stop offset="100%" stopColor="#8F6E1B" />
        </linearGradient>
      </defs>
      {/* Engraved medallion ring */}
      <circle
        cx={24}
        cy={24}
        r={21.5}
        fill="rgba(11, 18, 32, 0.85)"
        stroke={`url(#bird-gold-${uid})`}
        strokeWidth={1.35}
      />
      <circle
        cx={24}
        cy={24}
        r={18}
        fill="none"
        stroke="rgba(212, 175, 55, 0.25)"
        strokeWidth={0.7}
        strokeDasharray="2 2.5"
      />
      {/* Minimalist stylized geometric bird ("Usei") */}
      <path
        d="M11 28.5 C15.5 27.8, 19 24.5, 22.8 19.6 C25.6 16, 29.2 14.8, 33.4 15.8 L37.2 14.4 L34.8 18.2 C34.5 23.4, 30.2 29.2, 22.2 31.2 C17.8 32.3, 14 31.4, 11 28.5 Z"
        fill={`url(#bird-gold-${uid})`}
      />
      {/* Swept wing accent */}
      <path
        d="M15.5 23.5 C18.8 18.2, 23.5 14.5, 29 12.8 C25.8 16.6, 23.8 19.8, 22.4 23.2"
        fill="none"
        stroke="#F6E29C"
        strokeWidth={1.6}
        strokeLinecap="round"
      />
      {/* Eye */}
      <circle cx={31.2} cy={17.8} r={1.05} fill="#0B1220" />
    </svg>
  );
}

/* ============================================================================
   Warm-Lit Analog VU Meter (SVG with damped needle)
   ============================================================================ */

interface AnalogVuMeterProps {
  title: string;
  subtitle: string;
  value: number; // 0..100
  goldMode: boolean;
  accentColor: string;
}

function AnalogVuMeter({
  title,
  subtitle,
  value,
  goldMode,
  accentColor,
}: AnalogVuMeterProps) {
  const uid = useId().replace(/:/g, '');
  const clamped = clamp(value, 0, 100);
  // Needle sweep from -48 deg (0%) to +48 deg (100%)
  const angleDeg = -48 + (clamped / 100) * 96;

  const scaleTicks = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

  return (
    <div
      style={{
        borderRadius: 12,
        padding: '10px 10px 8px',
        background: 'linear-gradient(180deg, #101928 0%, #0A111D 100%)',
        border: goldMode
          ? '1px solid rgba(246, 226, 156, 0.45)'
          : '1px solid rgba(212, 175, 55, 0.24)',
        boxShadow: goldMode
          ? 'inset 0 2px 10px rgba(0, 0, 0, 0.7), 0 0 18px rgba(212, 175, 55, 0.16)'
          : 'inset 0 2px 10px rgba(0, 0, 0, 0.7)',
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          gap: 6,
        }}
      >
        <span
          style={{
            fontSize: '0.66rem',
            fontWeight: 700,
            letterSpacing: '0.09em',
            textTransform: 'uppercase',
            color: goldMode ? '#F6E29C' : '#CBD5E1',
          }}
        >
          {title}
        </span>
        <span
          className="mono"
          style={{
            fontSize: '0.78rem',
            fontWeight: 700,
            color: goldMode ? '#F6E29C' : accentColor,
          }}
        >
          {Math.round(clamped)}%
        </span>
      </div>

      {/* Warm backlit VU window */}
      <div
        style={{
          borderRadius: 8,
          overflow: 'hidden',
          border: '1px solid rgba(212, 175, 55, 0.35)',
          boxShadow: 'inset 0 3px 12px rgba(0, 0, 0, 0.72)',
        }}
      >
        <svg
          viewBox="0 0 220 118"
          width="100%"
          style={{ display: 'block' }}
          role="img"
          aria-label={`${title}: ${Math.round(clamped)} percento`}
        >
          <defs>
            <radialGradient id={`vu-glow-${uid}`} cx="50%" cy="18%" r="86%">
              <stop offset="0%" stopColor={goldMode ? '#FFE9A8' : '#FDE2A3'} />
              <stop offset="52%" stopColor={goldMode ? '#E9B949' : '#DF9E38'} />
              <stop offset="100%" stopColor="#6D4310" />
            </radialGradient>
            <linearGradient id={`vu-glass-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="rgba(255,255,255,0.28)" />
              <stop offset="35%" stopColor="rgba(255,255,255,0.04)" />
              <stop offset="100%" stopColor="rgba(0,0,0,0.22)" />
            </linearGradient>
          </defs>

          {/* Backlit amber parchment face */}
          <rect x={0} y={0} width={220} height={118} fill={`url(#vu-glow-${uid})`} />

          {/* Main scale arc */}
          <path
            d="M 32 82 A 96 96 0 0 1 188 82"
            fill="none"
            stroke="#1F160A"
            strokeWidth={1.6}
            opacity={0.75}
          />
          {/* Red overload zone (75% - 100%) */}
          <path
            d="M 150.5 47.6 A 96 96 0 0 1 188 82"
            fill="none"
            stroke="#B91C1C"
            strokeWidth={4.2}
            opacity={0.85}
          />

          {/* Scale ticks & labels */}
          {scaleTicks.map((tick) => {
            const deg = -48 + (tick / 100) * 96;
            const rad = ((deg - 90) * Math.PI) / 180;
            const cx = 110;
            const cy = 132;
            const isMajor = tick % 20 === 0;
            const rInner = isMajor ? 83 : 88;
            const rOuter = 96;
            const rLabel = 72;

            const x1 = cx + rInner * Math.cos(rad);
            const y1 = cy + rInner * Math.sin(rad);
            const x2 = cx + rOuter * Math.cos(rad);
            const y2 = cy + rOuter * Math.sin(rad);
            const lx = cx + rLabel * Math.cos(rad);
            const ly = cy + rLabel * Math.sin(rad);
            const isRed = tick >= 80;

            return (
              <g key={tick}>
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={isRed ? '#B91C1C' : '#1F160A'}
                  strokeWidth={isMajor ? 1.8 : 1}
                />
                {isMajor && (
                  <text
                    x={lx}
                    y={ly}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fill={isRed ? '#991B1B' : '#26190B'}
                    fontSize={8.5}
                    fontWeight={700}
                    fontFamily="var(--font-mono)"
                  >
                    {tick}
                  </text>
                )}
              </g>
            );
          })}

          {/* VU badge */}
          <text
            x={110}
            y={82}
            textAnchor="middle"
            fill="#2B1C0B"
            fontSize={10}
            fontWeight={800}
            letterSpacing="0.14em"
          >
            VU · {subtitle}
          </text>

          {/* Animated Needle */}
          <g transform={`rotate(${angleDeg.toFixed(2)} 110 132)`}>
            <line
              x1={110}
              y1={132}
              x2={110}
              y2={30}
              stroke="rgba(0,0,0,0.28)"
              strokeWidth={3.2}
              transform="translate(1.5, 1.5)"
            />
            <line
              x1={110}
              y1={132}
              x2={110}
              y2={29}
              stroke="#1A1108"
              strokeWidth={2.1}
              strokeLinecap="round"
            />
            <line
              x1={110}
              y1={42}
              x2={110}
              y2={29}
              stroke="#DC2626"
              strokeWidth={2.1}
              strokeLinecap="round"
            />
          </g>

          {/* Pivot cap */}
          <circle cx={110} cy={118} r={14} fill="#141C2B" stroke="#D4AF37" strokeWidth={1.2} />
          <circle cx={110} cy={118} r={5} fill="#334155" />

          {/* Glass glare */}
          <rect x={0} y={0} width={220} height={118} fill={`url(#vu-glass-${uid})`} />
        </svg>
      </div>
    </div>
  );
}

/* ============================================================================
   Enthusiasm Reduction (GR) LED + Analog Bar Meter
   ============================================================================ */

function GainReductionMeter({
  reduction,
  attenuationPct,
  ceoBypass,
}: {
  reduction: number;
  attenuationPct: number;
  ceoBypass: boolean;
}) {
  const segments = 16;
  const activeSegments = ceoBypass
    ? 0
    : Math.round((clamp(reduction, 0, 100) / 100) * segments);

  return (
    <div
      style={{
        borderRadius: 12,
        padding: '10px 12px',
        background: 'linear-gradient(180deg, #101928 0%, #0A111D 100%)',
        border: ceoBypass
          ? '1px solid rgba(246, 226, 156, 0.45)'
          : '1px solid rgba(249, 115, 22, 0.34)',
        boxShadow: 'inset 0 2px 10px rgba(0, 0, 0, 0.7)',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        gap: 8,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 6 }}>
        <span
          style={{
            fontSize: '0.66rem',
            fontWeight: 700,
            letterSpacing: '0.09em',
            textTransform: 'uppercase',
            color: ceoBypass ? '#F6E29C' : '#FDBA74',
          }}
        >
          ENTHUSIASM REDUCTION (GR)
        </span>
        <span
          className="mono"
          style={{
            fontSize: '0.84rem',
            fontWeight: 800,
            color: ceoBypass ? '#F6E29C' : reduction > 0.5 ? '#F97316' : '#10B981',
          }}
        >
          {ceoBypass ? '0% BYPASS' : `-${Math.round(reduction)} pts`}
        </span>
      </div>

      {/* 16-segment hardware LED ladder (fills right-to-left like classic GR meters) */}
      <div
        role="meter"
        aria-label="Enthusiasm Reduction"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(reduction)}
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${segments}, 1fr)`,
          gap: 3,
          padding: '8px 6px',
          borderRadius: 8,
          background: '#060B14',
          border: '1px solid rgba(148, 163, 184, 0.16)',
        }}
      >
        {Array.from({ length: segments }, (_, i) => {
          // Right-to-left fill: index segments-1 is 0 GR, index 0 is max GR
          const distFromRight = segments - 1 - i;
          const isLit = distFromRight < activeSegments;
          const isHeavy = distFromRight >= 10;
          const isMid = distFromRight >= 5 && distFromRight < 10;
          const ledColor = isHeavy ? '#EF4444' : isMid ? '#F97316' : '#F59E0B';

          return (
            <div
              key={i}
              style={{
                height: 22,
                borderRadius: 3,
                background: isLit ? ledColor : 'rgba(51, 65, 85, 0.35)',
                boxShadow: isLit ? `0 0 8px ${ledColor}` : 'none',
                transition: 'background 0.08s linear, box-shadow 0.08s linear',
              }}
            />
          );
        })}
      </div>

      <div
        className="mono"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: '0.64rem',
          color: '#94A3B8',
        }}
      >
        <span>-100%</span>
        <span>-50%</span>
        <span>Attenuazione: {Math.round(attenuationPct)}%</span>
        <span>0 dB</span>
      </div>
    </div>
  );
}

/* ============================================================================
   Interactive Compression Transfer Curve (SVG)
   ============================================================================ */

interface TransferCurveProps {
  params: SmorzaParams;
  liveInput: number;
  liveOutput: number;
  onScrubInput: (nextInput: number) => void;
}

function CompressionTransferCurve({
  params,
  liveInput,
  liveOutput,
  onScrubInput,
}: TransferCurveProps) {
  const uid = useId().replace(/:/g, '');
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);

  const padL = 36;
  const padR = 14;
  const padT = 14;
  const padB = 30;
  const w = 320;
  const h = 216;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const toX = (val: number) => padL + (clamp(val, 0, 100) / 100) * plotW;
  const toY = (val: number) => padT + plotH - (clamp(val, 0, 100) / 100) * plotH;

  // Build transfer curve polyline points
  const { curvePath, reductionZonePath } = useMemo(() => {
    const pts: Array<{ x: number; y: number }> = [];
    const zonePts: Array<{ x: number; y: number }> = [];
    for (let xVal = 0; xVal <= 100; xVal += 2) {
      const res = computeStaticCompression(
        xVal,
        params.threshold,
        params.ratio,
        params.makeupGain,
        params.ceoBypass,
      );
      pts.push({ x: toX(xVal), y: toY(res.output) });
      if (!params.ceoBypass && xVal >= params.threshold) {
        zonePts.push({ x: toX(xVal), y: toY(res.output) });
      }
    }

    const pathD = pts
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');

    let zoneD = '';
    if (!params.ceoBypass && zonePts.length > 1) {
      const topRightX = toX(100);
      const topRightY = toY(100);
      const kneeX = toX(params.threshold);
      const kneeY = toY(params.threshold);
      const curveForward = zonePts
        .map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
        .join(' ');
      zoneD = `M ${kneeX.toFixed(1)} ${kneeY.toFixed(1)} ${curveForward} L ${topRightX.toFixed(1)} ${topRightY.toFixed(1)} Z`;
    }

    return { curvePath: pathD, reductionZonePath: zoneD };
  }, [params.threshold, params.ratio, params.makeupGain, params.ceoBypass]);

  const updateFromClientX = useCallback(
    (clientX: number) => {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0) return;
      const svgX = ((clientX - rect.left) / rect.width) * w;
      const pct = clamp(((svgX - padL) / plotW) * 100, 0, 100);
      onScrubInput(Math.round(pct));
    },
    [onScrubInput, plotW],
  );

  const opX = toX(liveInput);
  const opY = toY(liveOutput);
  const thrX = toX(params.threshold);
  const thrY = toY(params.threshold);

  const curveStroke = params.ceoBypass ? '#F6E29C' : '#00E6FF';

  return (
    <div
      style={{
        borderRadius: 12,
        padding: '10px 12px 8px',
        background: 'linear-gradient(180deg, #0D1625 0%, #080F1B 100%)',
        border: params.ceoBypass
          ? '1px solid rgba(246, 226, 156, 0.45)'
          : '1px solid rgba(0, 230, 255, 0.22)',
        boxShadow: 'inset 0 2px 12px rgba(0, 0, 0, 0.65)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 4,
          gap: 8,
        }}
      >
        <span
          style={{
            fontSize: '0.66rem',
            fontWeight: 700,
            letterSpacing: '0.09em',
            textTransform: 'uppercase',
            color: params.ceoBypass ? '#F6E29C' : '#7DF5FF',
          }}
        >
          TRANSFER CURVE · IN → OUT
        </span>
        <span className="mono" style={{ fontSize: '0.64rem', color: '#94A3B8' }}>
          {params.ceoBypass
            ? '1:1 LINEAR BYPASS'
            : `THR ${Math.round(params.threshold)}% · ${RATIO_LABELS[params.ratio].code}`}
        </span>
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${w} ${h}`}
        width="100%"
        style={{ display: 'block', cursor: 'ew-resize', touchAction: 'none' }}
        role="img"
        aria-label="Curva di trasferimento compressione entusiasmo"
        onPointerDown={(e) => {
          draggingRef.current = true;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // ignore
          }
          updateFromClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          updateFromClientX(e.clientX);
        }}
        onPointerUp={(e) => {
          draggingRef.current = false;
          try {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
          } catch {
            // ignore
          }
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
        }}
      >
        <defs>
          <linearGradient id={`zone-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#F97316" stopOpacity={0.34} />
            <stop offset="100%" stopColor="#F59E0B" stopOpacity={0.05} />
          </linearGradient>
        </defs>

        {/* Plot background */}
        <rect
          x={padL}
          y={padT}
          width={plotW}
          height={plotH}
          rx={4}
          fill="#060B14"
          stroke="rgba(148, 163, 184, 0.2)"
          strokeWidth={1}
        />

        {/* Grid lines 25/50/75 */}
        {[25, 50, 75].map((g) => (
          <g key={g}>
            <line
              x1={toX(g)}
              y1={padT}
              x2={toX(g)}
              y2={padT + plotH}
              stroke="rgba(148, 163, 184, 0.12)"
              strokeDasharray="2 3"
            />
            <line
              x1={padL}
              y1={toY(g)}
              x2={padL + plotW}
              y2={toY(g)}
              stroke="rgba(148, 163, 184, 0.12)"
              strokeDasharray="2 3"
            />
          </g>
        ))}

        {/* Unity 1:1 Reference diagonal */}
        <line
          x1={toX(0)}
          y1={toY(0)}
          x2={toX(100)}
          y2={toY(100)}
          stroke="rgba(148, 163, 184, 0.35)"
          strokeWidth={1.2}
          strokeDasharray="4 4"
        />

        {/* Shaded reduction zone */}
        {reductionZonePath && <path d={reductionZonePath} fill={`url(#zone-${uid})`} />}

        {/* Threshold crosshairs */}
        {!params.ceoBypass && (
          <g opacity={0.75}>
            <line
              x1={thrX}
              y1={padT}
              x2={thrX}
              y2={padT + plotH}
              stroke="#D4AF37"
              strokeWidth={1}
              strokeDasharray="3 3"
            />
            <line
              x1={padL}
              y1={thrY}
              x2={padL + plotW}
              y2={thrY}
              stroke="#D4AF37"
              strokeWidth={1}
              strokeDasharray="3 3"
            />
          </g>
        )}

        {/* Active compression curve glow + stroke */}
        <path
          d={curvePath}
          fill="none"
          stroke={curveStroke}
          strokeWidth={6}
          opacity={0.22}
          strokeLinecap="round"
        />
        <path
          d={curvePath}
          fill="none"
          stroke={curveStroke}
          strokeWidth={2.5}
          strokeLinecap="round"
        />

        {/* Operating point guide lines */}
        <line
          x1={opX}
          y1={padT + plotH}
          x2={opX}
          y2={opY}
          stroke={params.ceoBypass ? 'rgba(246, 226, 156, 0.45)' : 'rgba(0, 230, 255, 0.38)'}
          strokeWidth={1}
        />
        <line
          x1={padL}
          y1={opY}
          x2={opX}
          y2={opY}
          stroke={params.ceoBypass ? 'rgba(246, 226, 156, 0.45)' : 'rgba(249, 115, 22, 0.42)'}
          strokeWidth={1}
        />

        {/* Live animated operating point */}
        <circle
          cx={opX}
          cy={opY}
          r={9}
          fill={params.ceoBypass ? 'rgba(246, 226, 156, 0.25)' : 'rgba(0, 230, 255, 0.24)'}
        />
        <circle
          cx={opX}
          cy={opY}
          r={4.5}
          fill={params.ceoBypass ? '#F6E29C' : '#00E6FF'}
          stroke="#0B1220"
          strokeWidth={1.6}
        />

        {/* Axis labels */}
        {[0, 50, 100].map((v) => (
          <g key={`lbl-${v}`}>
            <text
              x={toX(v)}
              y={padT + plotH + 13}
              textAnchor="middle"
              fill="#94A3B8"
              fontSize={8.5}
              fontFamily="var(--font-mono)"
            >
              {v}%
            </text>
            <text
              x={padL - 6}
              y={toY(v) + 3}
              textAnchor="end"
              fill="#94A3B8"
              fontSize={8.5}
              fontFamily="var(--font-mono)"
            >
              {v}
            </text>
          </g>
        ))}

        <text
          x={padL + plotW / 2}
          y={h - 4}
          textAnchor="middle"
          fill="#64748B"
          fontSize={8}
          letterSpacing="0.08em"
        >
          INPUT ENTHUSIASM (TRASCINA SUL GRAFICO)
        </text>
      </svg>
    </div>
  );
}

/* ============================================================================
   Main View: SMORZA USEI COMPRESSOR™
   ============================================================================ */

export function SmorzaUseiView({ onBack }: SmorzaUseiViewProps) {
  const [params, setParams] = useState<SmorzaParams>(SMORZA_DEFAULTS);
  const [activePresetId, setActivePresetId] = useState<string | null>('classic-andrea');

  // Dynamic envelope & meter needle state
  const [liveReduction, setLiveReduction] = useState<number>(() => {
    const init = computeStaticCompression(
      SMORZA_DEFAULTS.inputEnthusiasm,
      SMORZA_DEFAULTS.threshold,
      SMORZA_DEFAULTS.ratio,
      SMORZA_DEFAULTS.makeupGain,
      SMORZA_DEFAULTS.ceoBypass,
    );
    return init.reduction;
  });
  const [needleInput, setNeedleInput] = useState<number>(SMORZA_DEFAULTS.inputEnthusiasm);
  const [needleOutput, setNeedleOutput] = useState<number>(() => {
    const init = computeStaticCompression(
      SMORZA_DEFAULTS.inputEnthusiasm,
      SMORZA_DEFAULTS.threshold,
      SMORZA_DEFAULTS.ratio,
      SMORZA_DEFAULTS.makeupGain,
      SMORZA_DEFAULTS.ceoBypass,
    );
    return init.output;
  });

  // Idea & satire deck state
  const [currentIdea, setCurrentIdea] = useState<SmorzaIdeaItem>(() => SMORZA_IDEAS[0]);
  const [currentResponse, setCurrentResponse] = useState<SmorzaMessageItem>(() => SMORZA_RESPONSES[0]);
  const [currentConstructive, setCurrentConstructive] = useState<SmorzaMessageItem>(
    () => CONSTRUCTIVE_MESSAGES[0],
  );
  const [currentCeoMessage, setCurrentCeoMessage] = useState<SmorzaMessageItem | null>(null);
  const [ideaPulseKey, setIdeaPulseKey] = useState<number>(0);

  // Audio mute state (local + global sync)
  const [localMuted, setLocalMuted] = useState<boolean>(false);
  const [globalMuted, setGlobalMuted] = useState<boolean>(() => isGlobalAudioMuted());
  const effectiveMuted = localMuted || globalMuted;

  // Golden celebration particles for CEO Bypass
  const [burstParticles, setBurstParticles] = useState<BurstParticle[]>([]);
  const burstCounterRef = useRef<number>(0);

  // Refs for RAF envelope loop
  const paramsRef = useRef<SmorzaParams>(params);
  paramsRef.current = params;
  const liveReductionRef = useRef<number>(liveReduction);
  const needleInputRef = useRef<number>(needleInput);
  const needleOutputRef = useRef<number>(needleOutput);
  const sfxRef = useRef<SmorzaSfxEngine | null>(null);

  if (!sfxRef.current) {
    sfxRef.current = new SmorzaSfxEngine();
  }

  useEffect(() => {
    const unsub = subscribeGlobalAudioMuted(setGlobalMuted);
    return () => {
      unsub();
      sfxRef.current?.dispose();
    };
  }, []);

  // Real-time 1-pole envelope + analog VU needle damping loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dtMs = Math.min(64, Math.max(1, now - lastTime));
      lastTime = now;

      const p = paramsRef.current;
      const targetStatic = computeStaticCompression(
        p.inputEnthusiasm,
        p.threshold,
        p.ratio,
        p.makeupGain,
        p.ceoBypass,
      );

      const nextRed = p.ceoBypass
        ? stepCompressionEnvelope(liveReductionRef.current, 0, 20, 120, dtMs)
        : stepCompressionEnvelope(
            liveReductionRef.current,
            targetStatic.reduction,
            p.attackMs,
            p.releaseMs,
            dtMs,
          );

      const dynSnap = computeMeterSnapshot(p, nextRed);

      // Realistic VU meter ballistic damping (~75ms time constant)
      const vuAlpha = 1 - Math.exp(-dtMs / 75);
      const nextNeedleIn =
        needleInputRef.current + (p.inputEnthusiasm - needleInputRef.current) * vuAlpha;
      const nextNeedleOut =
        needleOutputRef.current + (dynSnap.output - needleOutputRef.current) * vuAlpha;

      const changed =
        Math.abs(nextRed - liveReductionRef.current) > 0.02 ||
        Math.abs(nextNeedleIn - needleInputRef.current) > 0.02 ||
        Math.abs(nextNeedleOut - needleOutputRef.current) > 0.02;

      liveReductionRef.current = nextRed;
      needleInputRef.current = nextNeedleIn;
      needleOutputRef.current = nextNeedleOut;

      if (changed) {
        setLiveReduction(nextRed);
        setNeedleInput(nextNeedleIn);
        setNeedleOutput(nextNeedleOut);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const snapshot = useMemo(
    () => computeMeterSnapshot(params, liveReduction),
    [params, liveReduction],
  );

  const updateParam = useCallback(
    <K extends keyof SmorzaParams>(key: K, value: SmorzaParams[K], playTick = true) => {
      if (playTick) {
        sfxRef.current?.playKnobTick(effectiveMuted);
      }
      setParams((prev) => ({ ...prev, [key]: value }));
      if (key !== 'inputEnthusiasm' && key !== 'ceoBypass') {
        setActivePresetId(null);
      }
    },
    [effectiveMuted],
  );

  const applyPreset = useCallback(
    (preset: SmorzaPreset) => {
      sfxRef.current?.playSwitchClick(effectiveMuted, false);
      setActivePresetId(preset.id);
      setParams((prev) => ({
        ...prev,
        ...preset.params,
        ceoBypass: false,
      }));
    },
    [effectiveMuted],
  );

  const handleSelectRatio = useCallback(
    (ratio: SmorzaRatio) => {
      sfxRef.current?.playSwitchClick(effectiveMuted, false);
      setActivePresetId(null);
      setParams((prev) => ({ ...prev, ratio }));
    },
    [effectiveMuted],
  );

  const handleResetDefaults = useCallback(() => {
    sfxRef.current?.playSwitchClick(effectiveMuted, true);
    setParams(SMORZA_DEFAULTS);
    setActivePresetId('classic-andrea');
    setCurrentCeoMessage(null);
  }, [effectiveMuted]);

  const handleGenerateIdea = useCallback(() => {
    const nextIdea = pickWithoutRecentRepeat(SMORZA_IDEAS, 'smorza-ideas', 0.55) ?? SMORZA_IDEAS[0];
    const nextResp =
      pickWithoutRecentRepeat(SMORZA_RESPONSES, 'smorza-responses', 0.55) ?? SMORZA_RESPONSES[0];
    const nextConstructive =
      pickWithoutRecentRepeat(CONSTRUCTIVE_MESSAGES, 'smorza-constructive', 0.55) ??
      CONSTRUCTIVE_MESSAGES[0];

    // Spike enthusiasm to 82–98%
    const spike = Math.round(82 + Math.random() * 16);

    // Briefly drop current reduction so the attack envelope visibly clamps down
    liveReductionRef.current = Math.min(liveReductionRef.current, 6);
    setLiveReduction(liveReductionRef.current);

    setParams((prev) => ({ ...prev, inputEnthusiasm: spike }));
    setCurrentIdea(nextIdea);
    setCurrentResponse(nextResp);
    setCurrentConstructive(nextConstructive);
    setIdeaPulseKey((k) => k + 1);

    if (paramsRef.current.ceoBypass) {
      const nextCeo =
        pickWithoutRecentRepeat(CEO_BYPASS_MESSAGES, 'smorza-ceo', 0.55) ??
        CEO_BYPASS_MESSAGES[0];
      setCurrentCeoMessage(nextCeo);
      sfxRef.current?.playGoldenTriad(effectiveMuted);
    } else {
      const est = computeStaticCompression(
        spike,
        paramsRef.current.threshold,
        paramsRef.current.ratio,
        paramsRef.current.makeupGain,
        false,
      );
      sfxRef.current?.playClampWhoosh(effectiveMuted, est.reduction / 90);
    }
  }, [effectiveMuted]);

  const triggerGoldenBurst = useCallback(() => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const baseId = ++burstCounterRef.current * 100;
    const particles: BurstParticle[] = Array.from({ length: 18 }, (_, idx) => ({
      id: baseId + idx,
      angleDeg: (idx / 18) * 360 + (Math.random() * 14 - 7),
      distancePx: 46 + Math.random() * 64,
      sizePx: 4 + Math.random() * 5,
      delayMs: Math.round(Math.random() * 60),
    }));
    setBurstParticles(particles);
    window.setTimeout(() => {
      setBurstParticles((curr) => (curr.length > 0 && curr[0].id === baseId ? [] : curr));
    }, 850);
  }, []);

  const handleToggleCeoBypass = useCallback(() => {
    const nextBypass = !paramsRef.current.ceoBypass;
    setParams((prev) => ({ ...prev, ceoBypass: nextBypass }));
    if (nextBypass) {
      const msg =
        pickWithoutRecentRepeat(CEO_BYPASS_MESSAGES, 'smorza-ceo', 0.55) ??
        CEO_BYPASS_MESSAGES[0];
      setCurrentCeoMessage(msg);
      sfxRef.current?.playGoldenTriad(effectiveMuted);
      triggerGoldenBurst();
    } else {
      sfxRef.current?.playSwitchClick(effectiveMuted, true);
    }
  }, [effectiveMuted, triggerGoldenBurst]);

  const attackNorm = attackMsToNorm(params.attackMs);
  const releaseNorm = releaseMsToNorm(params.releaseMs);
  const isInstantAttack = params.attackMs <= 1;

  const statusBadgeColor = params.ceoBypass
    ? { bg: 'rgba(212, 175, 55, 0.22)', border: '#F6E29C', text: '#F6E29C' }
    : snapshot.isLimiting
      ? { bg: 'rgba(239, 68, 68, 0.18)', border: '#F97316', text: '#FDBA74' }
      : snapshot.isCompressing
        ? { bg: 'rgba(0, 230, 255, 0.14)', border: '#00E6FF', text: '#7DF5FF' }
        : { bg: 'rgba(16, 185, 129, 0.15)', border: '#10B981', text: '#6EE7B7' };

  return (
    <div className="smorza-page">
      <style>{`
        .smorza-page {
          width: 100%;
          max-width: 1080px;
          margin: 0 auto;
          padding: 12px 12px 32px;
        }
        .smorza-chassis {
          position: relative;
          border-radius: 18px;
          padding: 18px 14px 18px;
          background:
            repeating-linear-gradient(
              180deg,
              rgba(255, 255, 255, 0.016) 0px,
              rgba(255, 255, 255, 0.016) 1px,
              transparent 1px,
              transparent 3px
            ),
            linear-gradient(165deg, #172434 0%, #0E1726 48%, #0B1220 100%);
          transition: border-color 0.35s ease, box-shadow 0.35s ease;
        }
        .smorza-chassis--normal {
          border: 1.5px solid rgba(212, 175, 55, 0.42);
          box-shadow:
            0 24px 60px rgba(2, 6, 14, 0.72),
            inset 0 1px 0 rgba(246, 226, 156, 0.18),
            inset 0 -1px 0 rgba(0, 230, 255, 0.1);
        }
        .smorza-chassis--gold {
          border: 1.5px solid #F6E29C;
          box-shadow:
            0 24px 64px rgba(2, 6, 14, 0.76),
            0 0 36px rgba(212, 175, 55, 0.32),
            inset 0 0 28px rgba(212, 175, 55, 0.12);
        }
        .smorza-engraved-rule {
          height: 1px;
          width: 100%;
          background: linear-gradient(
            90deg,
            transparent 0%,
            rgba(212, 175, 55, 0.55) 18%,
            rgba(246, 226, 156, 0.7) 50%,
            rgba(212, 175, 55, 0.55) 82%,
            transparent 100%
          );
          margin: 14px 0;
        }
        .smorza-topbar {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 4px 12px 0;
        }
        .smorza-meters-grid {
          display: grid;
          grid-template-columns: 1fr;
          gap: 12px;
        }
        .smorza-vu-pair {
          display: grid;
          grid-template-columns: 1fr;
          gap: 10px;
        }
        .smorza-telemetry-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 8px;
        }
        .smorza-presets-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 8px;
        }
        .smorza-knobs-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
        }
        .smorza-ratio-row {
          display: grid;
          grid-template-columns: repeat(5, minmax(0, 1fr));
          gap: 6px;
        }
        .smorza-action-grid {
          display: grid;
          grid-template-columns: 1fr;
          gap: 12px;
        }
        @keyframes smorzaParticleFly {
          0% {
            opacity: 1;
            transform: translate(-50%, -50%) scale(1);
          }
          100% {
            opacity: 0;
            transform: translate(
              calc(-50% + var(--tx)),
              calc(-50% + var(--ty))
            ) scale(0.2);
          }
        }
        .smorza-particle {
          position: absolute;
          left: 50%;
          top: 50%;
          border-radius: 999px;
          background: radial-gradient(circle, #FFF7D6 0%, #F6E29C 45%, #D4AF37 100%);
          box-shadow: 0 0 10px rgba(246, 226, 156, 0.9);
          pointer-events: none;
          animation: smorzaParticleFly 760ms cubic-bezier(0.12, 0.85, 0.25, 1) forwards;
        }
        @keyframes smorzaIdeaPop {
          0% { opacity: 0.35; transform: translateY(4px); }
          100% { opacity: 1; transform: translateY(0); }
        }
        .smorza-idea-pop {
          animation: smorzaIdeaPop 240ms ease-out;
        }
        @media (prefers-reduced-motion: reduce) {
          .smorza-particle,
          .smorza-idea-pop {
            animation: none !important;
          }
        }
        @media (min-width: 560px) {
          .smorza-chassis {
            padding: 22px 22px 22px;
          }
          .smorza-vu-pair {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
          .smorza-presets-grid {
            grid-template-columns: repeat(3, minmax(0, 1fr));
          }
          .smorza-knobs-grid {
            grid-template-columns: repeat(3, minmax(0, 1fr));
          }
          .smorza-telemetry-grid {
            grid-template-columns: repeat(4, minmax(0, 1fr));
          }
        }
        @media (min-width: 860px) {
          .smorza-meters-grid {
            grid-template-columns: 1.35fr 1fr;
            align-items: stretch;
          }
          .smorza-presets-grid {
            grid-template-columns: repeat(6, minmax(0, 1fr));
          }
          .smorza-knobs-grid {
            grid-template-columns: repeat(5, minmax(0, 1fr));
          }
          .smorza-action-grid {
            grid-template-columns: 1.45fr 1fr;
            align-items: stretch;
          }
        }
      `}</style>

      <div
        className={`smorza-chassis ${
          params.ceoBypass ? 'smorza-chassis--gold' : 'smorza-chassis--normal'
        }`}
      >
        <RackHexScrew position="tl" />
        <RackHexScrew position="tr" />
        <RackHexScrew position="bl" />
        <RackHexScrew position="br" />

        {/* TOP BAR */}
        <header className="smorza-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <button
              type="button"
              onClick={onBack}
              aria-label="Torna alla Home"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '7px 12px',
                borderRadius: 10,
                background: 'rgba(11, 18, 32, 0.85)',
                border: '1px solid rgba(212, 175, 55, 0.34)',
                color: '#E2E8F0',
                fontSize: '0.78rem',
                fontWeight: 600,
                flexShrink: 0,
              }}
            >
              <ArrowLeft size={15} />
              <span>Home</span>
            </button>

            <BirdEmblemSvg glowing={params.ceoBypass} />

            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: 'clamp(0.92rem, 2.5vw, 1.24rem)',
                  fontWeight: 800,
                  letterSpacing: '0.07em',
                  color: params.ceoBypass ? '#F6E29C' : '#F8FAFC',
                  lineHeight: 1.15,
                }}
              >
                SMORZA USEI COMPRESSOR™
              </div>
              <div
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 600,
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                  color: '#D4AF37',
                  marginTop: 2,
                }}
              >
                Advanced Enthusiasm Dynamics Processor
              </div>
              <div
                style={{
                  fontSize: '0.74rem',
                  fontStyle: 'italic',
                  color: '#94A3B8',
                  marginTop: 1,
                }}
              >
                Because every great idea needs a reality check.
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <button
              type="button"
              onClick={() => setLocalMuted((m) => !m)}
              aria-label={effectiveMuted ? 'Riattiva effetti audio' : 'Silenzia effetti audio'}
              title={
                globalMuted
                  ? 'Audio globale disattivato'
                  : localMuted
                    ? 'Riattiva SFX plugin'
                    : 'Silenzia SFX plugin'
              }
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '7px 11px',
                borderRadius: 10,
                background: effectiveMuted
                  ? 'rgba(239, 68, 68, 0.14)'
                  : 'rgba(11, 18, 32, 0.85)',
                border: effectiveMuted
                  ? '1px solid rgba(239, 68, 68, 0.45)'
                  : '1px solid rgba(148, 163, 184, 0.28)',
                color: effectiveMuted ? '#FCA5A5' : '#CBD5E1',
                fontSize: '0.76rem',
                fontWeight: 600,
              }}
            >
              {effectiveMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
              <span>{effectiveMuted ? 'Muted' : 'SFX'}</span>
            </button>

            <button
              type="button"
              onClick={handleResetDefaults}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '7px 11px',
                borderRadius: 10,
                background: 'rgba(11, 18, 32, 0.85)',
                border: '1px solid rgba(212, 175, 55, 0.34)',
                color: '#F6E29C',
                fontSize: '0.76rem',
                fontWeight: 600,
              }}
            >
              <RotateCcw size={14} />
              <span>Reset</span>
            </button>
          </div>
        </header>

        <div className="smorza-engraved-rule" />

        {/* METERING + TRANSFER CURVE SECTION */}
        <section className="smorza-meters-grid" aria-label="Metering e curva di compressione">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="smorza-vu-pair">
              <AnalogVuMeter
                title="INPUT ENTHUSIASM"
                subtitle="IN"
                value={needleInput}
                goldMode={params.ceoBypass}
                accentColor="#00E6FF"
              />
              <AnalogVuMeter
                title="OUTPUT ENTHUSIASM"
                subtitle="OUT"
                value={needleOutput}
                goldMode={params.ceoBypass}
                accentColor="#10B981"
              />
            </div>

            <GainReductionMeter
              reduction={snapshot.reduction}
              attenuationPct={snapshot.attenuationPct}
              ceoBypass={params.ceoBypass}
            />
          </div>

          <CompressionTransferCurve
            params={params}
            liveInput={needleInput}
            liveOutput={needleOutput}
            onScrubInput={(next) => updateParam('inputEnthusiasm', next, false)}
          />
        </section>

        {/* DIGITAL TELEMETRY STRIP */}
        <section
          className="smorza-telemetry-grid"
          aria-label="Telemetria digitale compressore"
          style={{ marginTop: 12 }}
        >
          <div
            style={{
              padding: '8px 10px',
              borderRadius: 10,
              background: 'rgba(6, 11, 20, 0.88)',
              border: '1px solid rgba(148, 163, 184, 0.2)',
            }}
          >
            <div style={{ fontSize: '0.62rem', color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.07em' }}>
              Entusiasmo iniziale
            </div>
            <div className="mono" style={{ fontSize: '1.02rem', fontWeight: 800, color: '#7DF5FF', marginTop: 2 }}>
              {Math.round(snapshot.input)}%
            </div>
          </div>

          <div
            style={{
              padding: '8px 10px',
              borderRadius: 10,
              background: 'rgba(6, 11, 20, 0.88)',
              border: '1px solid rgba(148, 163, 184, 0.2)',
            }}
          >
            <div style={{ fontSize: '0.62rem', color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.07em' }}>
              Entusiasmo residuo
            </div>
            <div
              className="mono"
              style={{
                fontSize: '1.02rem',
                fontWeight: 800,
                color: params.ceoBypass ? '#F6E29C' : '#6EE7B7',
                marginTop: 2,
              }}
            >
              {Math.round(snapshot.output)}%
            </div>
          </div>

          <div
            style={{
              padding: '8px 10px',
              borderRadius: 10,
              background: 'rgba(6, 11, 20, 0.88)',
              border: '1px solid rgba(148, 163, 184, 0.2)',
            }}
          >
            <div style={{ fontSize: '0.62rem', color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.07em' }}>
              Attenuazione
            </div>
            <div
              className="mono"
              style={{
                fontSize: '1.02rem',
                fontWeight: 800,
                color: params.ceoBypass ? '#F6E29C' : snapshot.attenuationPct > 0.5 ? '#F97316' : '#10B981',
                marginTop: 2,
              }}
            >
              {Math.round(snapshot.attenuationPct)}%
            </div>
          </div>

          <div
            style={{
              padding: '8px 10px',
              borderRadius: 10,
              background: statusBadgeColor.bg,
              border: `1px solid ${statusBadgeColor.border}`,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
            }}
          >
            <div style={{ fontSize: '0.6rem', color: '#CBD5E1', textTransform: 'uppercase', letterSpacing: '0.07em' }}>
              Stato operativo
            </div>
            <div
              className="mono"
              style={{
                fontSize: '0.72rem',
                fontWeight: 800,
                color: statusBadgeColor.text,
                marginTop: 3,
                letterSpacing: '0.04em',
              }}
            >
              {snapshot.statusLabel}
            </div>
          </div>
        </section>

        <div className="smorza-engraved-rule" />

        {/* PRESET SELECTOR BAR */}
        <section aria-label="Preset hardware">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 8,
            }}
          >
            <span
              style={{
                fontSize: '0.68rem',
                fontWeight: 700,
                letterSpacing: '0.09em',
                textTransform: 'uppercase',
                color: '#D4AF37',
              }}
            >
              FACTORY PRESETS
            </span>
            <span style={{ fontSize: '0.68rem', color: '#94A3B8' }}>
              {activePresetId
                ? SMORZA_PRESETS.find((p) => p.id === activePresetId)?.description
                : 'Custom rack configuration'}
            </span>
          </div>

          <div className="smorza-presets-grid">
            {SMORZA_PRESETS.map((preset) => {
              const isActive = activePresetId === preset.id && !params.ceoBypass;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  title={preset.description}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 7,
                    padding: '9px 10px',
                    borderRadius: 10,
                    textAlign: 'left',
                    background: isActive
                      ? 'linear-gradient(180deg, rgba(212, 175, 55, 0.22) 0%, rgba(17, 28, 45, 0.95) 100%)'
                      : 'linear-gradient(180deg, #162233 0%, #0D1624 100%)',
                    border: isActive
                      ? '1px solid #F6E29C'
                      : '1px solid rgba(148, 163, 184, 0.22)',
                    boxShadow: isActive
                      ? '0 0 14px rgba(212, 175, 55, 0.22), inset 0 1px 0 rgba(255,255,255,0.12)'
                      : 'inset 0 1px 0 rgba(255,255,255,0.05)',
                    color: isActive ? '#F6E29C' : '#CBD5E1',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    lineHeight: 1.2,
                  }}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: '999px',
                      flexShrink: 0,
                      background: isActive ? '#00E6FF' : '#334155',
                      boxShadow: isActive ? '0 0 8px #00E6FF' : 'none',
                    }}
                  />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{preset.name}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* CONTROLS RACK: 5 ROTARY KNOBS + 5-STEP RATIO SELECTOR */}
        <section aria-label="Controlli dinamica" style={{ marginTop: 14 }}>
          <div className="smorza-knobs-grid">
            <RotaryKnob
              label="Input Enthusiasm"
              value={params.inputEnthusiasm}
              min={0}
              max={100}
              step={1}
              unit="%"
              defaultValue={SMORZA_DEFAULTS.inputEnthusiasm}
              accent="cyan"
              size={78}
              onChange={(v) => updateParam('inputEnthusiasm', v)}
            />

            <RotaryKnob
              label="Threshold"
              value={params.threshold}
              min={0}
              max={100}
              step={1}
              unit="%"
              defaultValue={SMORZA_DEFAULTS.threshold}
              accent="gold"
              size={78}
              onChange={(v) => updateParam('threshold', v)}
            />

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <RotaryKnob
                label="Attack"
                value={attackNorm}
                min={0}
                max={1}
                step={0.01}
                defaultValue={attackMsToNorm(SMORZA_DEFAULTS.attackMs)}
                accent="cyan"
                size={78}
                formatValue={(n) => formatAttackMs(normToAttackMs(n))}
                onChange={(n) => updateParam('attackMs', normToAttackMs(n))}
              />
              {isInstantAttack && (
                <div
                  style={{
                    fontSize: '0.63rem',
                    lineHeight: 1.25,
                    color: '#FDBA74',
                    textAlign: 'center',
                    padding: '3px 6px',
                    borderRadius: 8,
                    background: 'rgba(249, 115, 22, 0.12)',
                    border: '1px solid rgba(249, 115, 22, 0.3)',
                  }}
                >
                  Criticità individuata prima della fine della presentazione
                </div>
              )}
            </div>

            <RotaryKnob
              label="Release"
              value={releaseNorm}
              min={0}
              max={1}
              step={0.01}
              defaultValue={releaseMsToNorm(SMORZA_DEFAULTS.releaseMs)}
              accent="gold"
              size={78}
              formatValue={(n) => formatReleaseMs(normToReleaseMs(n))}
              onChange={(n) => updateParam('releaseMs', normToReleaseMs(n))}
            />

            <RotaryKnob
              label="Makeup Gain"
              value={params.makeupGain}
              min={0}
              max={100}
              step={1}
              unit="%"
              defaultValue={SMORZA_DEFAULTS.makeupGain}
              accent="emerald"
              size={78}
              onChange={(v) => updateParam('makeupGain', v)}
            />
          </div>

          {/* 5-step tactile Ratio Selector */}
          <div
            style={{
              marginTop: 12,
              padding: '10px 12px',
              borderRadius: 12,
              background: 'rgba(9, 15, 26, 0.85)',
              border: '1px solid rgba(212, 175, 55, 0.24)',
            }}
          >
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'baseline',
                gap: 6,
                marginBottom: 8,
              }}
            >
              <span
                style={{
                  fontSize: '0.68rem',
                  fontWeight: 700,
                  letterSpacing: '0.09em',
                  textTransform: 'uppercase',
                  color: '#CBD5E1',
                }}
              >
                COMPRESSION RATIO
              </span>
              <span
                className="mono"
                style={{
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  color: params.ratio === 'inf' ? '#F97316' : '#F6E29C',
                }}
              >
                {RATIO_LABELS[params.ratio].full}
              </span>
            </div>

            <div className="smorza-ratio-row" role="radiogroup" aria-label="Ratio compressore">
              {SMORZA_RATIOS.map((r) => {
                const info = RATIO_LABELS[r];
                const isSelected = params.ratio === r;
                const isInf = r === 'inf';
                return (
                  <button
                    key={String(r)}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => handleSelectRatio(r)}
                    style={{
                      padding: '9px 6px',
                      borderRadius: 9,
                      fontWeight: 800,
                      fontSize: '0.84rem',
                      fontFamily: 'var(--font-mono)',
                      background: isSelected
                        ? isInf
                          ? 'linear-gradient(180deg, rgba(239, 68, 68, 0.34) 0%, rgba(124, 45, 18, 0.65) 100%)'
                          : 'linear-gradient(180deg, rgba(0, 230, 255, 0.24) 0%, rgba(15, 34, 52, 0.92) 100%)'
                        : 'linear-gradient(180deg, #172434 0%, #0D1624 100%)',
                      border: isSelected
                        ? isInf
                          ? '1px solid #F97316'
                          : '1px solid #00E6FF'
                        : '1px solid rgba(148, 163, 184, 0.22)',
                      color: isSelected ? (isInf ? '#FED7AA' : '#7DF5FF') : '#94A3B8',
                      boxShadow: isSelected
                        ? isInf
                          ? '0 0 12px rgba(249, 115, 22, 0.3)'
                          : '0 0 12px rgba(0, 230, 255, 0.25)'
                        : 'none',
                    }}
                  >
                    {info.code}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        <div className="smorza-engraved-rule" />

        {/* ACTION DECK: GENERATE NEW IDEA + CEO BYPASS SWITCH */}
        <section className="smorza-action-grid" aria-label="Generatore idee e CEO Bypass">
          {/* Idea & Satirical Reality Check Card */}
          <div
            style={{
              borderRadius: 14,
              padding: '14px',
              background: 'linear-gradient(180deg, rgba(16, 26, 42, 0.94) 0%, rgba(9, 15, 26, 0.96) 100%)',
              border: params.ceoBypass
                ? '1px solid rgba(246, 226, 156, 0.45)'
                : '1px solid rgba(0, 230, 255, 0.25)',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            <div key={ideaPulseKey} className="smorza-idea-pop" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span
                  className="mono"
                  style={{
                    fontSize: '0.66rem',
                    fontWeight: 700,
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                    padding: '2px 8px',
                    borderRadius: 999,
                    background: 'rgba(0, 230, 255, 0.14)',
                    border: '1px solid rgba(0, 230, 255, 0.35)',
                    color: '#7DF5FF',
                  }}
                >
                  IDEA · {currentIdea.category}
                </span>
                <span className="mono" style={{ fontSize: '0.7rem', color: '#94A3B8' }}>
                  Residuo: <strong style={{ color: params.ceoBypass ? '#F6E29C' : '#6EE7B7' }}>{Math.round(snapshot.output)}%</strong>
                </span>
              </div>

              <div
                style={{
                  fontSize: '0.96rem',
                  fontWeight: 700,
                  color: '#F8FAFC',
                  lineHeight: 1.38,
                }}
              >
                “{currentIdea.text}”
              </div>

              {/* Satirical response or CEO Bypass banner */}
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: params.ceoBypass
                    ? 'rgba(212, 175, 55, 0.16)'
                    : 'rgba(249, 115, 22, 0.1)',
                  border: params.ceoBypass
                    ? '1px solid rgba(246, 226, 156, 0.5)'
                    : '1px solid rgba(249, 115, 22, 0.34)',
                  color: params.ceoBypass ? '#FEF3C7' : '#FED7AA',
                  fontSize: '0.84rem',
                  lineHeight: 1.42,
                }}
              >
                <div
                  style={{
                    fontSize: '0.64rem',
                    fontWeight: 800,
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                    color: params.ceoBypass ? '#F6E29C' : '#FB923C',
                    marginBottom: 4,
                  }}
                >
                  {params.ceoBypass
                    ? 'CEO BYPASS · VISION OVERRIDE'
                    : 'REALITY CHECK OUTPUT (SATIRA FITTIZIA)'}
                </div>
                {params.ceoBypass && currentCeoMessage
                  ? currentCeoMessage.text
                  : currentResponse.text}
              </div>

              {/* Rotating constructive engineering note */}
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 9,
                  background: 'rgba(16, 185, 129, 0.08)',
                  border: '1px solid rgba(16, 185, 129, 0.28)',
                  color: '#A7F3D0',
                  fontSize: '0.75rem',
                  lineHeight: 1.38,
                }}
              >
                {currentConstructive.text}
              </div>
            </div>

            <button
              type="button"
              onClick={handleGenerateIdea}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                width: '100%',
                padding: '12px 16px',
                borderRadius: 11,
                fontWeight: 800,
                fontSize: '0.84rem',
                letterSpacing: '0.07em',
                textTransform: 'uppercase',
                background: 'linear-gradient(180deg, #00E6FF 0%, #00B8D4 100%)',
                color: '#06121F',
                border: '1px solid #7DF5FF',
                boxShadow: '0 8px 22px rgba(0, 230, 255, 0.28)',
              }}
            >
              <Zap size={16} />
              <span>GENERATE NEW IDEA</span>
            </button>
          </div>

          {/* Big Premium CEO BYPASS Hardware Illuminated Switch */}
          <div
            style={{
              position: 'relative',
              borderRadius: 14,
              padding: '16px 14px',
              background: params.ceoBypass
                ? 'linear-gradient(180deg, rgba(212, 175, 55, 0.24) 0%, rgba(28, 22, 8, 0.92) 100%)'
                : 'linear-gradient(180deg, rgba(20, 30, 46, 0.95) 0%, rgba(10, 16, 28, 0.98) 100%)',
              border: params.ceoBypass
                ? '1.5px solid #F6E29C'
                : '1.5px solid rgba(212, 175, 55, 0.34)',
              boxShadow: params.ceoBypass
                ? '0 0 30px rgba(212, 175, 55, 0.32), inset 0 0 20px rgba(246, 226, 156, 0.14)'
                : 'inset 0 2px 12px rgba(0, 0, 0, 0.55)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              overflow: 'hidden',
            }}
          >
            {/* Golden particle burst overlay */}
            {burstParticles.map((p) => {
              const rad = (p.angleDeg * Math.PI) / 180;
              const tx = `${(Math.cos(rad) * p.distancePx).toFixed(1)}px`;
              const ty = `${(Math.sin(rad) * p.distancePx).toFixed(1)}px`;
              return (
                <span
                  key={p.id}
                  className="smorza-particle"
                  style={
                    {
                      width: p.sizePx,
                      height: p.sizePx,
                      animationDelay: `${p.delayMs}ms`,
                      '--tx': tx,
                      '--ty': ty,
                    } as CSSProperties
                  }
                />
              );
            })}

            <div style={{ textAlign: 'center' }}>
              <div
                style={{
                  fontSize: '0.68rem',
                  fontWeight: 800,
                  letterSpacing: '0.12em',
                  textTransform: 'uppercase',
                  color: params.ceoBypass ? '#F6E29C' : '#D4AF37',
                }}
              >
                HARDWIRE RELAY OVERRIDE
              </div>
              <div style={{ fontSize: '0.75rem', color: '#CBD5E1', marginTop: 4 }}>
                {params.ceoBypass
                  ? 'Compressione scollegata: curva 1:1 dorata attiva.'
                  : 'Escludi il compressore e lascia passare il 100% della visione.'}
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={params.ceoBypass}
              onClick={handleToggleCeoBypass}
              style={{
                position: 'relative',
                width: '100%',
                maxWidth: 240,
                padding: '18px 16px',
                borderRadius: 14,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 6,
                background: params.ceoBypass
                  ? 'linear-gradient(180deg, #FFF0B3 0%, #D4AF37 55%, #9B7718 100%)'
                  : 'linear-gradient(180deg, #243347 0%, #152030 60%, #0D1522 100%)',
                border: params.ceoBypass
                  ? '2px solid #FFF7D6'
                  : '2px solid rgba(212, 175, 55, 0.45)',
                boxShadow: params.ceoBypass
                  ? '0 0 28px rgba(246, 226, 156, 0.55), inset 0 2px 2px rgba(255, 255, 255, 0.65)'
                  : '0 8px 18px rgba(0, 0, 0, 0.55), inset 0 1px 1px rgba(255, 255, 255, 0.14)',
                color: params.ceoBypass ? '#1B1404' : '#F6E29C',
                transition: 'all 0.2s ease',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {params.ceoBypass ? <Sparkles size={19} /> : <Crown size={19} />}
                <span
                  style={{
                    fontSize: '0.98rem',
                    fontWeight: 900,
                    letterSpacing: '0.1em',
                  }}
                >
                  CEO BYPASS
                </span>
              </div>
              <span
                className="mono"
                style={{
                  fontSize: '0.68rem',
                  fontWeight: 800,
                  letterSpacing: '0.09em',
                  padding: '2px 9px',
                  borderRadius: 999,
                  background: params.ceoBypass
                    ? 'rgba(27, 20, 4, 0.18)'
                    : 'rgba(11, 18, 32, 0.8)',
                  color: params.ceoBypass ? '#1B1404' : '#94A3B8',
                }}
              >
                {params.ceoBypass ? 'ENGAGED · 0% GR' : 'STANDBY · CLICK TO ENGAGE'}
              </span>
            </button>

            <div
              className="mono"
              style={{
                fontSize: '0.66rem',
                color: params.ceoBypass ? '#F6E29C' : '#64748B',
                textAlign: 'center',
              }}
            >
              {params.ceoBypass
                ? 'ANTONIO MODE: FULL HEADROOM UNLOCKED'
                : 'REVERSIBLE HARDWARE SWITCH'}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
