import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { applyJog, smoothSpeed, ticksCrossed } from './jogMath';

/*
 * JogWheel: a full-width horizontal ridged encoder strip. Relative drag with velocity based acceleration
 * (slow = fine, fast = coarse), value bubble above the finger, haptic tick, keyboard arrows.
 * Reusable: value/min/max/onChange + format. `wrap` for angles. The wheel keeps the unrounded value
 * internally while dragging, so the parent may round for display only.
 */
export interface JogWheelProps {
  value: number;
  min: number;
  max: number;
  onChange: (next: number) => void;
  label?: string;
  format?: (v: number) => string;
  wrap?: boolean;
  disabled?: boolean;
  /** Haptic tick every this many value units (default span / 100). */
  tickSize?: number;
  /** Keyboard step (default span / 100); Shift = x10. */
  keyStep?: number;
  accent?: string;
  height?: number;
  onDragChange?: (dragging: boolean) => void;
}

const RIDGE_PX = 7;
const WHEEL_PX_PER_SPAN = 1400;

export function JogWheel({
  value,
  min,
  max,
  onChange,
  label,
  format,
  wrap = false,
  disabled = false,
  tickSize,
  keyStep,
  accent = '#D4AF37',
  height = 46,
  onDragChange,
}: JogWheelProps) {
  const span = max - min;
  const valueRef = useRef(value);
  const dragRef = useRef<{ id: number; x: number; t: number; speed: number } | null>(null);
  const [drag, setDrag] = useState<{ x: number; w: number } | null>(null);
  const elRef = useRef<HTMLDivElement | null>(null);
  if (!dragRef.current) valueRef.current = value;

  useEffect(() => {
    return () => {
      onDragChange?.(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const emit = (next: number) => {
    const prev = valueRef.current;
    valueRef.current = next;
    const ts = tickSize ?? span / 100;
    if (ticksCrossed(prev, next, ts) > 0 && typeof navigator !== 'undefined' && navigator.vibrate) {
      try {
        navigator.vibrate(5);
      } catch {
        // ignore
      }
    }
    onChange(next);
  };

  const end = (e: React.PointerEvent) => {
    if (dragRef.current?.id !== e.pointerId) return;
    dragRef.current = null;
    setDrag(null);
    onDragChange?.(false);
  };

  const norm = (value - min) / span;
  const bgOffset = -norm * WHEEL_PX_PER_SPAN;
  const fmt = format ?? ((v: number) => v.toFixed(2));

  const wheelStyle: CSSProperties = {
    position: 'relative',
    height,
    borderRadius: 10,
    touchAction: 'none',
    userSelect: 'none',
    WebkitUserSelect: 'none',
    cursor: disabled ? 'default' : 'ew-resize',
    opacity: disabled ? 0.5 : 1,
    border: '1.5px solid rgba(203, 213, 225, 0.4)',
    backgroundColor: '#2A3A50',
    backgroundImage: [
      // cylinder shading
      'linear-gradient(90deg, rgba(0,0,0,0.78) 0%, rgba(0,0,0,0.12) 18%, rgba(255,255,255,0.2) 50%, rgba(0,0,0,0.12) 82%, rgba(0,0,0,0.78) 100%)',
      // ridges
      `repeating-linear-gradient(90deg, rgba(255,255,255,0.34) 0px, rgba(255,255,255,0.34) 1px, rgba(10,16,26,0.7) 2px, rgba(10,16,26,0.7) 3px, rgba(148,163,184,0.2) 4px, rgba(148,163,184,0.2) ${RIDGE_PX}px)`,
    ].join(', '),
    backgroundSize: `100% 100%, ${RIDGE_PX}px 100%`,
    backgroundPosition: `0 0, ${bgOffset}px 0`,
    boxShadow:
      'inset 0 2px 5px rgba(0,0,0,0.6), inset 0 -1px 0 rgba(255,255,255,0.18), 0 1px 0 rgba(0,0,0,0.5)',
    boxSizing: 'border-box',
  };

  return (
    <div
      ref={elRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={label ?? 'Jog wheel'}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Number(value.toFixed(3))}
      aria-valuetext={fmt(value)}
      aria-disabled={disabled}
      data-jogwheel
      style={wheelStyle}
      onPointerDown={(e) => {
        if (disabled) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = { id: e.pointerId, x: e.clientX, t: performance.now(), speed: 0 };
        const w = e.currentTarget.clientWidth;
        const rect = e.currentTarget.getBoundingClientRect();
        setDrag({ x: e.clientX - rect.left, w });
        onDragChange?.(true);
      }}
      onPointerMove={(e) => {
        const d = dragRef.current;
        if (!d || d.id !== e.pointerId) return;
        e.preventDefault();
        const now = performance.now();
        const dx = e.clientX - d.x;
        const dt = Math.max(1, now - d.t);
        d.speed = smoothSpeed(d.speed, (Math.abs(dx) / dt) * 1000);
        d.x = e.clientX;
        d.t = now;
        const rect = e.currentTarget.getBoundingClientRect();
        setDrag({ x: e.clientX - rect.left, w: rect.width });
        if (dx !== 0) emit(applyJog(valueRef.current, dx, d.speed, min, max, wrap));
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={(e) => {
        if (disabled) return;
        const step = (keyStep ?? span / 100) * (e.shiftKey ? 10 : 1);
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
          e.preventDefault();
          emit(applyStep(valueRef.current, step, min, max, wrap));
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
          e.preventDefault();
          emit(applyStep(valueRef.current, -step, min, max, wrap));
        }
      }}
    >
      {/* centre index mark */}
      <div
        aria-hidden
        style={{
          position: 'absolute',
          left: '50%',
          top: 3,
          bottom: 3,
          width: 2,
          marginLeft: -1,
          background: accent,
          opacity: 0.9,
          boxShadow: `0 0 8px ${accent}`,
          borderRadius: 1,
        }}
      />
      {drag && (
        <div
          className="mono"
          aria-hidden
          style={{
            position: 'absolute',
            bottom: height + 8,
            left: Math.max(36, Math.min(drag.w - 36, drag.x)),
            transform: 'translateX(-50%)',
            padding: '4px 10px',
            borderRadius: 10,
            background: 'rgba(8, 14, 26, 0.95)',
            border: `1.5px solid ${accent}`,
            boxShadow: `0 4px 14px rgba(0,0,0,0.6), 0 0 12px ${accent}55`,
            color: '#F8FAFC',
            fontSize: '0.85rem',
            fontWeight: 800,
            whiteSpace: 'nowrap',
            pointerEvents: 'none',
            zIndex: 5,
          }}
        >
          {label ? <span style={{ color: accent, marginRight: 6 }}>{label}</span> : null}
          {fmt(value)}
        </div>
      )}
    </div>
  );
}

function applyStep(v: number, step: number, min: number, max: number, wrap: boolean): number {
  const span = max - min;
  const n = v + step;
  if (wrap) return min + ((((n - min) % span) + span) % span);
  return Math.max(min, Math.min(max, n));
}
