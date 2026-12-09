import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';

export interface RotaryKnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  defaultValue?: number;
  accent?: 'cyan' | 'gold' | 'emerald';
  size?: number;
  formatValue?: (v: number) => string;
  onChange: (next: number) => void;
}

type AccentPalette = {
  stroke: string;
  glow: string;
  text: string;
  tickActive: string;
};

const ACCENT_PALETTES: Record<'cyan' | 'gold' | 'emerald', AccentPalette> = {
  cyan: {
    stroke: '#00E6FF',
    glow: 'rgba(0, 230, 255, 0.42)',
    text: '#7DF5FF',
    tickActive: '#00E6FF',
  },
  gold: {
    stroke: '#F6E29C',
    glow: 'rgba(212, 175, 55, 0.46)',
    text: '#F6E29C',
    tickActive: '#D4AF37',
  },
  emerald: {
    stroke: '#10B981',
    glow: 'rgba(16, 185, 129, 0.44)',
    text: '#6EE7B7',
    tickActive: '#10B981',
  },
};

const MIN_ANGLE_DEG = -135;
const MAX_ANGLE_DEG = 135;
const SWEEP_DEG = MAX_ANGLE_DEG - MIN_ANGLE_DEG;
const TICK_COUNT = 11;

function clampNumber(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) {
    return min;
  }
  return Math.max(min, Math.min(max, val));
}

function getDecimalPlaces(stepValue: number): number {
  if (!Number.isFinite(stepValue) || stepValue <= 0) {
    return 2;
  }
  const str = stepValue.toString();
  if (str.includes('e-')) {
    const exp = Number(str.split('e-')[1]);
    return Number.isFinite(exp) ? exp : 2;
  }
  const dotIdx = str.indexOf('.');
  return dotIdx === -1 ? 0 : str.length - dotIdx - 1;
}

function quantizeValue(raw: number, min: number, max: number, step?: number): number {
  const clamped = clampNumber(raw, min, max);
  if (step === undefined || !Number.isFinite(step) || step <= 0) {
    return clamped;
  }
  const stepped = min + Math.round((clamped - min) / step) * step;
  const decimals = getDecimalPlaces(step);
  const rounded = Number(stepped.toFixed(decimals));
  return clampNumber(rounded, min, max);
}

function polarToCartesian(
  cx: number,
  cy: number,
  radius: number,
  angleFromTopDeg: number,
): { x: number; y: number } {
  const rad = ((angleFromTopDeg - 90) * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(rad),
    y: cy + radius * Math.sin(rad),
  };
}

function describeArc(
  cx: number,
  cy: number,
  radius: number,
  startAngleFromTopDeg: number,
  endAngleFromTopDeg: number,
): string {
  const start = polarToCartesian(cx, cy, radius, startAngleFromTopDeg);
  const end = polarToCartesian(cx, cy, radius, endAngleFromTopDeg);
  const span = Math.abs(endAngleFromTopDeg - startAngleFromTopDeg);
  const largeArcFlag = span > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${radius} ${radius} 0 ${largeArcFlag} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

export function RotaryKnob({
  label,
  value,
  min,
  max,
  step,
  unit,
  defaultValue,
  accent = 'cyan',
  size = 76,
  formatValue,
  onChange,
}: RotaryKnobProps) {
  const uid = useId().replace(/:/g, '');
  const knobRef = useRef<HTMLDivElement | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const safeMax = max > min ? max : min + 1;
  const safeValue = clampNumber(value, min, safeMax);
  const ratio = (safeValue - min) / (safeMax - min);
  const currentAngleDeg = MIN_ANGLE_DEG + ratio * SWEEP_DEG;

  const palette = ACCENT_PALETTES[accent];

  const dragStateRef = useRef<{
    pointerId: number;
    startY: number;
    startValue: number;
    movedPx: number;
    startedAt: number;
  } | null>(null);

  const lastTapAtRef = useRef<number>(0);
  const lastEmittedRef = useRef<number>(safeValue);
  lastEmittedRef.current = safeValue;

  const latestPropsRef = useRef({
    value: safeValue,
    min,
    max: safeMax,
    step,
    defaultValue,
    onChange,
  });
  latestPropsRef.current = {
    value: safeValue,
    min,
    max: safeMax,
    step,
    defaultValue,
    onChange,
  };

  const emitValue = useCallback((rawNext: number) => {
    const { min: lo, max: hi, step: s, onChange: cb } = latestPropsRef.current;
    const quantized = quantizeValue(rawNext, lo, hi, s);
    if (quantized !== lastEmittedRef.current) {
      lastEmittedRef.current = quantized;
      cb(quantized);
    }
  }, []);

  const resetToDefault = useCallback(() => {
    const { defaultValue: defVal } = latestPropsRef.current;
    if (defVal === undefined) {
      return;
    }
    emitValue(defVal);
  }, [emitValue]);

  // Attach non-passive wheel handler so scrolling over a knob adjusts value without scrolling the page
  useEffect(() => {
    const el = knobRef.current;
    if (!el) {
      return undefined;
    }
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();

      const { value: cur, min: lo, max: hi, step: s } = latestPropsRef.current;
      const effectiveStep = s !== undefined && s > 0 ? s : (hi - lo) / 60;
      const rawDelta = event.deltaY !== 0 ? -event.deltaY : event.deltaX;
      if (rawDelta === 0) {
        return;
      }
      const direction = rawDelta > 0 ? 1 : -1;
      const multiplier = event.shiftKey ? 0.5 : 1;
      emitValue(cur + direction * effectiveStep * multiplier);
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheel);
    };
  }, [emitValue]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.currentTarget.focus();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore pointer capture errors in restricted environments
    }

    dragStateRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startValue: safeValue,
      movedPx: 0,
      startedAt: performance.now(),
    };
    setIsDragging(true);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    const dy = drag.startY - event.clientY;
    drag.movedPx = Math.max(drag.movedPx, Math.abs(dy));

    const sensitivityPx = event.shiftKey ? 420 : 150;
    const span = safeMax - min;
    const nextRaw = drag.startValue + (dy / sensitivityPx) * span;
    emitValue(nextRaw);
  };

  const finishPointerInteraction = (event: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }

    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore release errors
    }

    const elapsedMs = performance.now() - drag.startedAt;
    const wasTap = !cancelled && drag.movedPx < 5 && elapsedMs < 260;

    dragStateRef.current = null;
    setIsDragging(false);

    if (wasTap && event.pointerType !== 'mouse') {
      const now = performance.now();
      if (now - lastTapAtRef.current < 300) {
        lastTapAtRef.current = 0;
        resetToDefault();
      } else {
        lastTapAtRef.current = now;
      }
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const baseStep = step !== undefined && step > 0 ? step : (safeMax - min) / 40;
    const coarseStep = Math.max(baseStep * 5, (safeMax - min) / 10);

    switch (event.key) {
      case 'ArrowUp':
      case 'ArrowRight':
        event.preventDefault();
        emitValue(safeValue + baseStep);
        break;
      case 'ArrowDown':
      case 'ArrowLeft':
        event.preventDefault();
        emitValue(safeValue - baseStep);
        break;
      case 'PageUp':
        event.preventDefault();
        emitValue(safeValue + coarseStep);
        break;
      case 'PageDown':
        event.preventDefault();
        emitValue(safeValue - coarseStep);
        break;
      case 'Home':
        event.preventDefault();
        emitValue(min);
        break;
      case 'End':
        event.preventDefault();
        emitValue(safeMax);
        break;
      default:
        break;
    }
  };

  const displayText = formatValue
    ? formatValue(safeValue)
    : step !== undefined && step >= 1
      ? Math.round(safeValue).toString()
      : safeValue.toFixed(1);

  const readoutText = unit ? `${displayText} ${unit}` : displayText;

  const trackArcPath = describeArc(50, 50, 38, MIN_ANGLE_DEG, MAX_ANGLE_DEG);
  const activeArcPath =
    ratio > 0.004 ? describeArc(50, 50, 38, MIN_ANGLE_DEG, currentAngleDeg) : null;

  const defaultRatio =
    defaultValue !== undefined
      ? (clampNumber(defaultValue, min, safeMax) - min) / (safeMax - min)
      : null;
  const defaultMarkerPos =
    defaultRatio !== null
      ? polarToCartesian(50, 50, 38, MIN_ANGLE_DEG + defaultRatio * SWEEP_DEG)
      : null;

  const knobBodyId = `rk-body-${uid}`;
  const knobFaceId = `rk-face-${uid}`;
  const goldRimId = `rk-gold-${uid}`;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 5,
        padding: '8px 6px',
        borderRadius: 12,
        background: 'linear-gradient(180deg, rgba(23, 36, 52, 0.72) 0%, rgba(11, 18, 32, 0.88) 100%)',
        border: isDragging
          ? `1px solid ${palette.stroke}`
          : '1px solid rgba(212, 175, 55, 0.22)',
        boxShadow: isDragging
          ? `0 0 16px ${palette.glow}, inset 0 1px 0 rgba(255, 255, 255, 0.08)`
          : 'inset 0 1px 0 rgba(255, 255, 255, 0.05)',
        transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        minWidth: 0,
      }}
    >
      <span
        style={{
          fontSize: '0.68rem',
          fontWeight: 700,
          letterSpacing: '0.07em',
          textTransform: 'uppercase',
          color: '#CBD5E1',
          textAlign: 'center',
          lineHeight: 1.2,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          maxWidth: '100%',
        }}
      >
        {label}
      </span>

      <div
        ref={knobRef}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={safeMax}
        aria-valuenow={safeValue}
        aria-valuetext={readoutText}
        title={
          defaultValue !== undefined
            ? `${label}: ${readoutText} (trascina su/giù, rotellina o doppio tap per reset)`
            : `${label}: ${readoutText} (trascina su/giù o usa rotellina)`
        }
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishPointerInteraction(e, false)}
        onPointerCancel={(e) => finishPointerInteraction(e, true)}
        onDoubleClick={resetToDefault}
        onKeyDown={handleKeyDown}
        style={{
          width: size,
          height: size,
          touchAction: 'none',
          cursor: isDragging ? 'grabbing' : 'ns-resize',
          borderRadius: '999px',
          display: 'grid',
          placeItems: 'center',
          outlineOffset: 3,
          flexShrink: 0,
        }}
      >
        <svg
          viewBox="0 0 100 100"
          width={size}
          height={size}
          style={{ display: 'block', overflow: 'visible' }}
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={goldRimId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#F6E29C" />
              <stop offset="48%" stopColor="#D4AF37" />
              <stop offset="100%" stopColor="#8B6F1C" />
            </linearGradient>

            <linearGradient id={knobBodyId} x1="20%" y1="0%" x2="80%" y2="100%">
              <stop offset="0%" stopColor="#2C3E50" />
              <stop offset="52%" stopColor="#1D2B3D" />
              <stop offset="100%" stopColor="#111A27" />
            </linearGradient>

            <radialGradient id={knobFaceId} cx="42%" cy="32%" r="72%">
              <stop offset="0%" stopColor="#2E4156" />
              <stop offset="58%" stopColor="#1B293A" />
              <stop offset="100%" stopColor="#121C2A" />
            </radialGradient>
          </defs>

          {/* Scale Ticks along 270 deg arc */}
          {Array.from({ length: TICK_COUNT }, (_, idx) => {
            const tickRatio = idx / (TICK_COUNT - 1);
            const deg = MIN_ANGLE_DEG + tickRatio * SWEEP_DEG;
            const isMajor = idx === 0 || idx === TICK_COUNT - 1 || idx === (TICK_COUNT - 1) / 2;
            const pOuter = polarToCartesian(50, 50, isMajor ? 47.5 : 46, deg);
            const pInner = polarToCartesian(50, 50, 42.8, deg);
            const isLit = tickRatio <= ratio + 0.005;
            return (
              <line
                key={idx}
                x1={pInner.x}
                y1={pInner.y}
                x2={pOuter.x}
                y2={pOuter.y}
                stroke={isLit ? palette.tickActive : '#475569'}
                strokeWidth={isMajor ? 1.8 : 1.15}
                strokeLinecap="round"
                opacity={isLit ? 0.95 : 0.65}
              />
            );
          })}

          {/* Track Background Arc */}
          <path
            d={trackArcPath}
            fill="none"
            stroke="#09101C"
            strokeWidth={4.5}
            strokeLinecap="round"
          />
          <path
            d={trackArcPath}
            fill="none"
            stroke="#1F2F42"
            strokeWidth={2.5}
            strokeLinecap="round"
          />

          {/* Active Luminous Arc */}
          {activeArcPath && (
            <>
              <path
                d={activeArcPath}
                fill="none"
                stroke={palette.stroke}
                strokeWidth={7}
                strokeLinecap="round"
                opacity={0.22}
              />
              <path
                d={activeArcPath}
                fill="none"
                stroke={palette.stroke}
                strokeWidth={3.1}
                strokeLinecap="round"
              />
            </>
          )}

          {/* Default Value Reference Dot */}
          {defaultMarkerPos && (
            <circle
              cx={defaultMarkerPos.x}
              cy={defaultMarkerPos.y}
              r={1.65}
              fill="#D4AF37"
              opacity={0.85}
            />
          )}

          {/* Knob 3D Shadow */}
          <circle cx={50} cy={52.4} r={27.5} fill="rgba(2, 6, 14, 0.72)" />

          {/* Satin Champagne Gold Outer Ring */}
          <circle
            cx={50}
            cy={50}
            r={28.5}
            fill="none"
            stroke={`url(#${goldRimId})`}
            strokeWidth={1.35}
            opacity={isDragging ? 0.98 : 0.82}
          />

          {/* Satin Anthracite Cylinder Bevel */}
          <circle cx={50} cy={50} r={27.2} fill={`url(#${knobBodyId})`} />
          <circle
            cx={50}
            cy={50}
            r={25.8}
            fill="none"
            stroke="rgba(226, 232, 240, 0.14)"
            strokeWidth={0.8}
          />

          {/* Brushed Top Cap */}
          <circle cx={50} cy={50} r={22.2} fill={`url(#${knobFaceId})`} />
          <circle
            cx={50}
            cy={50}
            r={16.5}
            fill="none"
            stroke="rgba(255, 255, 255, 0.05)"
            strokeWidth={0.75}
          />

          {/* Rotating Indicator Notch */}
          <g transform={`rotate(${currentAngleDeg.toFixed(2)} 50 50)`}>
            <line
              x1={50}
              y1={36.5}
              x2={50}
              y2={24.5}
              stroke="rgba(2, 6, 14, 0.75)"
              strokeWidth={4.2}
              strokeLinecap="round"
            />
            <line
              x1={50}
              y1={36}
              x2={50}
              y2={25.2}
              stroke={palette.stroke}
              strokeWidth={2.4}
              strokeLinecap="round"
            />
            <circle cx={50} cy={26} r={1.35} fill="#FFFFFF" opacity={0.9} />
          </g>
        </svg>
      </div>

      <span
        className="mono"
        style={{
          fontSize: '0.73rem',
          fontWeight: 700,
          color: palette.text,
          padding: '2px 7px',
          borderRadius: 999,
          background: 'rgba(8, 14, 26, 0.86)',
          border: '1px solid rgba(212, 175, 55, 0.24)',
          whiteSpace: 'nowrap',
          lineHeight: 1.35,
        }}
      >
        {readoutText}
      </span>
    </div>
  );
}
