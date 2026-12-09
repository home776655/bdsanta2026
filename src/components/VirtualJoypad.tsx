import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

export type DPadDirection = 'up' | 'down' | 'left' | 'right';

export interface JoypadState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  /** Normalized analog/directional vector X in [-1, 1] */
  x: number;
  /** Normalized analog/directional vector Y in [-1, 1] */
  y: number;
  actionA: boolean;
  actionB: boolean;
}

export interface VirtualJoypadProps {
  /** '4way' (full D-Pad/thumbstick), '2way' (left/right only), or '8way' (precision 8-sector dial) */
  mode?: '4way' | '2way' | '8way';
  labelA?: string;
  labelB?: string;
  toneA?: 'amber' | 'cyan' | 'green' | 'danger';
  toneB?: 'amber' | 'cyan' | 'green' | 'danger';
  showB?: boolean;
  onChange: (state: JoypadState) => void;
  onPressA?: () => void;
  onPressB?: () => void;
  onDirectionTap?: (dir: DPadDirection) => void;
}

type Sector8 = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';

const SECTOR_8_LABELS: ReadonlyArray<{
  sector: Sector8;
  label: string;
  angleDeg: number;
  posStyle: Record<string, string | number>;
}> = [
  {
    sector: 'N',
    label: '↑ AMP+',
    angleDeg: -90,
    posStyle: { top: 0, left: '50%', transform: 'translateX(-50%)' },
  },
  {
    sector: 'NE',
    label: '↗ FAS+',
    angleDeg: -45,
    posStyle: { top: 20, right: 0 },
  },
  {
    sector: 'E',
    label: '→ FRQ+',
    angleDeg: 0,
    posStyle: { right: 0, top: '50%', transform: 'translateY(-50%)' },
  },
  {
    sector: 'SE',
    label: '↘ HRM-',
    angleDeg: 45,
    posStyle: { bottom: 20, right: 0 },
  },
  {
    sector: 'S',
    label: '↓ AMP-',
    angleDeg: 90,
    posStyle: { bottom: 0, left: '50%', transform: 'translateX(-50%)' },
  },
  {
    sector: 'SW',
    label: '↙ FAS-',
    angleDeg: 135,
    posStyle: { bottom: 20, left: 0 },
  },
  {
    sector: 'W',
    label: '← FRQ-',
    angleDeg: 180,
    posStyle: { left: 0, top: '50%', transform: 'translateY(-50%)' },
  },
  {
    sector: 'NW',
    label: '↖ HRM+',
    angleDeg: -135,
    posStyle: { top: 20, left: 0 },
  },
];

function resolveActiveSector8(x: number, y: number): Sector8 | null {
  if (Math.hypot(x, y) < 0.16) {
    return null;
  }
  const deg = (Math.atan2(y, x) * 180) / Math.PI;
  const octant = Math.round(deg / 45);
  switch (octant) {
    case 0:
      return 'E';
    case -1:
      return 'NE';
    case -2:
      return 'N';
    case -3:
      return 'NW';
    case 1:
      return 'SE';
    case 2:
      return 'S';
    case 3:
      return 'SW';
    default:
      return 'W';
  }
}

const TONE_COLORS: Record<
  'amber' | 'cyan' | 'green' | 'danger',
  { border: string; glow: string; bg: string; text: string }
> = {
  amber: {
    border: 'rgba(212, 175, 55, 0.88)',
    glow: '0 0 16px rgba(212, 175, 55, 0.36)',
    bg: 'rgba(212, 175, 55, 0.16)',
    text: '#F6E29C',
  },
  cyan: {
    border: 'rgba(0, 230, 255, 0.88)',
    glow: '0 0 16px rgba(0, 230, 255, 0.38)',
    bg: 'rgba(0, 230, 255, 0.15)',
    text: '#D8FCFF',
  },
  green: {
    border: 'rgba(16, 185, 129, 0.88)',
    glow: '0 0 16px rgba(16, 185, 129, 0.38)',
    bg: 'rgba(16, 185, 129, 0.16)',
    text: '#A7F3D0',
  },
  danger: {
    border: 'rgba(239, 68, 68, 0.88)',
    glow: '0 0 16px rgba(239, 68, 68, 0.4)',
    bg: 'rgba(239, 68, 68, 0.16)',
    text: '#FEE2E2',
  },
};

export function VirtualJoypad({
  mode = '4way',
  labelA = 'A',
  labelB = 'B',
  toneA = 'amber',
  toneB = 'cyan',
  showB = true,
  onChange,
  onPressA,
  onPressB,
  onDirectionTap,
}: VirtualJoypadProps) {
  const stateRef = useRef<JoypadState>({
    up: false,
    down: false,
    left: false,
    right: false,
    x: 0,
    y: 0,
    actionA: false,
    actionB: false,
  });

  const [uiState, setUiState] = useState<JoypadState>(stateRef.current);
  const padRef = useRef<HTMLDivElement | null>(null);
  const activePadPointerRef = useRef<number | null>(null);
  const lastTapDirRef = useRef<DPadDirection | null>(null);

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onPressARef = useRef(onPressA);
  onPressARef.current = onPressA;
  const onPressBRef = useRef(onPressB);
  onPressBRef.current = onPressB;
  const onDirectionTapRef = useRef(onDirectionTap);
  onDirectionTapRef.current = onDirectionTap;

  const emit = useCallback((next: JoypadState) => {
    stateRef.current = next;
    setUiState(next);
    onChangeRef.current(next);
  }, []);

  const updateStickFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      const el = padRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const maxR = Math.max(16, rect.width * (mode === '8way' ? 0.44 : 0.38));

      let dx = (clientX - cx) / maxR;
      let dy = mode === '2way' ? 0 : (clientY - cy) / maxR;
      const mag = Math.hypot(dx, dy);
      if (mag > 1) {
        dx /= mag;
        dy /= mag;
      }

      const dead = mode === '8way' ? 0.16 : 0.22;
      let nx = 0;
      let ny = 0;
      if (mode === '8way') {
        if (mag >= dead) {
          nx = dx;
          ny = dy;
        }
      } else {
        nx = Math.abs(dx) < dead ? 0 : dx;
        ny = Math.abs(dy) < dead ? 0 : dy;
      }

      const verticalEnabled = mode !== '2way';
      const left = nx < -0.35;
      const right = nx > 0.35;
      const up = verticalEnabled && ny < -0.35;
      const down = verticalEnabled && ny > 0.35;

      let dominant: DPadDirection | null = null;
      if (Math.abs(nx) >= Math.abs(ny)) {
        if (left) dominant = 'left';
        else if (right) dominant = 'right';
      } else {
        if (up) dominant = 'up';
        else if (down) dominant = 'down';
      }

      if (dominant && dominant !== lastTapDirRef.current) {
        lastTapDirRef.current = dominant;
        onDirectionTapRef.current?.(dominant);
      } else if (!dominant) {
        lastTapDirRef.current = null;
      }

      emit({
        ...stateRef.current,
        up,
        down,
        left,
        right,
        x: Number(nx.toFixed(3)),
        y: Number(ny.toFixed(3)),
      });
    },
    [emit, mode],
  );

  const releaseStick = useCallback(() => {
    activePadPointerRef.current = null;
    lastTapDirRef.current = null;
    emit({
      ...stateRef.current,
      up: false,
      down: false,
      left: false,
      right: false,
      x: 0,
      y: 0,
    });
  }, [emit]);

  const setAction = useCallback(
    (which: 'A' | 'B', pressed: boolean) => {
      const prev = stateRef.current;
      if (which === 'A') {
        if (pressed && !prev.actionA) {
          onPressARef.current?.();
        }
        emit({ ...prev, actionA: pressed });
      } else {
        if (pressed && !prev.actionB) {
          onPressBRef.current?.();
        }
        emit({ ...prev, actionB: pressed });
      }
    },
    [emit],
  );

  useEffect(() => {
    const keys = new Set<string>();

    const syncKeys = (e: KeyboardEvent, isDown: boolean) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const handled =
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === ' ' ||
        e.key === 'a' ||
        e.key === 'A' ||
        e.key === 'd' ||
        e.key === 'D' ||
        e.key === 'w' ||
        e.key === 'W' ||
        e.key === 's' ||
        e.key === 'S' ||
        e.key === 'z' ||
        e.key === 'Z' ||
        e.key === 'x' ||
        e.key === 'X';

      if (!handled) return;
      e.preventDefault();

      const key = e.key.toLowerCase();
      const wasDown = keys.has(key);
      if (isDown) keys.add(key);
      else keys.delete(key);

      const verticalEnabled = mode !== '2way';
      const left = keys.has('arrowleft') || keys.has('a');
      const right = keys.has('arrowright') || keys.has('d');
      const up = verticalEnabled && (keys.has('arrowup') || keys.has('w'));
      const down = verticalEnabled && (keys.has('arrowdown') || keys.has('s'));
      const actionA = keys.has(' ') || keys.has('z');
      const actionB = keys.has('x');

      if (isDown && !wasDown) {
        if (key === 'arrowleft' || key === 'a') onDirectionTapRef.current?.('left');
        if (key === 'arrowright' || key === 'd') onDirectionTapRef.current?.('right');
        if (verticalEnabled && (key === 'arrowup' || key === 'w')) {
          onDirectionTapRef.current?.('up');
        }
        if (verticalEnabled && (key === 'arrowdown' || key === 's')) {
          onDirectionTapRef.current?.('down');
        }
        if (key === ' ' || key === 'z') onPressARef.current?.();
        if (key === 'x') onPressBRef.current?.();
      }

      emit({
        up,
        down,
        left,
        right,
        x: (right ? 1 : 0) - (left ? 1 : 0),
        y: (down ? 1 : 0) - (up ? 1 : 0),
        actionA,
        actionB,
      });
    };

    const handleDown = (e: KeyboardEvent) => syncKeys(e, true);
    const handleUp = (e: KeyboardEvent) => syncKeys(e, false);

    window.addEventListener('keydown', handleDown);
    window.addEventListener('keyup', handleUp);
    return () => {
      window.removeEventListener('keydown', handleDown);
      window.removeEventListener('keyup', handleUp);
    };
  }, [emit, mode]);

  const styleA = TONE_COLORS[toneA];
  const styleB = TONE_COLORS[toneB];
  const is8Way = mode === '8way';
  const activeSector = is8Way ? resolveActiveSector8(uiState.x, uiState.y) : null;
  const stickTravelPx = is8Way ? 20 : 25;
  const isStickActive = uiState.x !== 0 || uiState.y !== 0;
  const btnSize = is8Way ? 56 : 64;

  const stickHandlers = {
    onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      activePadPointerRef.current = e.pointerId;
      updateStickFromPointer(e.clientX, e.clientY);
    },
    onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => {
      if (activePadPointerRef.current !== e.pointerId) return;
      e.preventDefault();
      updateStickFromPointer(e.clientX, e.clientY);
    },
    onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => {
      if (activePadPointerRef.current !== e.pointerId) return;
      releaseStick();
    },
    onPointerCancel: (e: ReactPointerEvent<HTMLDivElement>) => {
      if (activePadPointerRef.current !== e.pointerId) return;
      releaseStick();
    },
  };

  return (
    <div
      className="virtual-joypad"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: is8Way ? 8 : 12,
        padding: is8Way ? '10px 10px' : '12px 14px',
        borderRadius: 16,
        background: 'linear-gradient(175deg, rgba(23, 36, 52, 0.96) 0%, rgba(11, 18, 32, 0.99) 100%)',
        border: '1px solid rgba(212, 175, 55, 0.34)',
        boxShadow:
          '0 10px 26px rgba(3, 7, 16, 0.45), inset 0 1px 0 rgba(246, 226, 156, 0.1)',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        touchAction: 'none',
        maxWidth: '100%',
      }}
    >
      {/* Left Thumbstick / Luxury Hardware Dial */}
      {is8Way ? (
        <div
          role="group"
          aria-label="Joypad direzionale 8 vie"
          {...stickHandlers}
          style={{
            position: 'relative',
            width: 162,
            height: 150,
            flexShrink: 0,
            touchAction: 'none',
          }}
        >
          {SECTOR_8_LABELS.map((item) => {
            const active = activeSector === item.sector;
            return (
              <span
                key={item.sector}
                className="mono"
                style={{
                  position: 'absolute',
                  ...item.posStyle,
                  fontSize: '0.57rem',
                  fontWeight: active ? 800 : 700,
                  letterSpacing: '0.01em',
                  lineHeight: 1,
                  padding: '2px 4px',
                  borderRadius: 4,
                  background: active ? 'rgba(0, 230, 255, 0.16)' : 'rgba(11, 18, 32, 0.72)',
                  border: active
                    ? '1px solid rgba(0, 230, 255, 0.55)'
                    : '1px solid rgba(212, 175, 55, 0.2)',
                  color: active ? '#00E6FF' : '#CBD5E1',
                  boxShadow: active ? '0 0 8px rgba(0, 230, 255, 0.25)' : 'none',
                  pointerEvents: 'none',
                  whiteSpace: 'nowrap',
                  transition: 'color 80ms ease, border-color 80ms ease',
                }}
              >
                {item.label}
              </span>
            );
          })}

          {/* Centered Champagne-Gold Bezel & Dark Glass Socket */}
          <div
            ref={padRef}
            style={{
              position: 'absolute',
              left: '50%',
              top: '50%',
              width: 82,
              height: 82,
              transform: 'translate(-50%, -50%)',
              borderRadius: '50%',
              background:
                'radial-gradient(circle at 50% 40%, rgba(0, 230, 255, 0.13), #172434 56%, #09101D 100%)',
              border: '2px solid rgba(212, 175, 55, 0.72)',
              boxShadow:
                '0 0 14px rgba(212, 175, 55, 0.14), inset 0 3px 12px rgba(0, 0, 0, 0.72)',
              pointerEvents: 'none',
            }}
          >
            {/* 8 radial notches around the gold ring */}
            {SECTOR_8_LABELS.map((item) => {
              const active = activeSector === item.sector;
              return (
                <span
                  key={`tick-${item.sector}`}
                  style={{
                    position: 'absolute',
                    left: '50%',
                    top: '50%',
                    width: 6,
                    height: 2,
                    borderRadius: 1,
                    background: active ? '#00E6FF' : 'rgba(212, 175, 55, 0.55)',
                    boxShadow: active ? '0 0 6px #00E6FF' : 'none',
                    transformOrigin: '0 50%',
                    transform: `rotate(${item.angleDeg}deg) translate(33px, -50%)`,
                  }}
                />
              );
            })}

            {/* Movable dark glass & #00E6FF illuminated knob */}
            <div
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                width: 36,
                height: 36,
                borderRadius: '50%',
                transform: `translate(calc(-50% + ${uiState.x * stickTravelPx}px), calc(-50% + ${uiState.y * stickTravelPx}px))`,
                background: isStickActive
                  ? 'radial-gradient(circle at 38% 32%, rgba(0, 230, 255, 0.65), rgba(23, 36, 52, 0.95) 68%)'
                  : 'radial-gradient(circle at 35% 30%, rgba(203, 213, 225, 0.25), #172434 65%, #0B1220 100%)',
                border: isStickActive
                  ? '1.5px solid #00E6FF'
                  : '1.5px solid rgba(212, 175, 55, 0.58)',
                boxShadow: isStickActive
                  ? '0 0 16px rgba(0, 230, 255, 0.52), inset 0 0 8px rgba(0, 230, 255, 0.35)'
                  : '0 0 8px rgba(0, 230, 255, 0.16), 0 3px 8px rgba(0, 0, 0, 0.6)',
                pointerEvents: 'none',
                transition:
                  activePadPointerRef.current === null ? 'transform 110ms ease-out' : 'none',
              }}
            >
              <span
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: '50%',
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  transform: 'translate(-50%, -50%)',
                  background: '#00E6FF',
                  opacity: isStickActive ? 1 : 0.55,
                  boxShadow: '0 0 8px #00E6FF',
                }}
              />
            </div>
          </div>
        </div>
      ) : (
        <div
          ref={padRef}
          role="group"
          aria-label="Joypad direzionale"
          {...stickHandlers}
          style={{
            position: 'relative',
            width: mode === '2way' ? 132 : 114,
            height: mode === '2way' ? 76 : 114,
            borderRadius: mode === '2way' ? 999 : '50%',
            background:
              'radial-gradient(circle at 50% 42%, rgba(0, 230, 255, 0.12), #172434 58%, #09101D 100%)',
            border: '2px solid rgba(212, 175, 55, 0.62)',
            boxShadow:
              '0 0 14px rgba(212, 175, 55, 0.12), inset 0 3px 12px rgba(0, 0, 0, 0.72)',
            touchAction: 'none',
            flexShrink: 0,
          }}
        >
          {mode === '4way' && (
            <>
              <span
                style={{
                  position: 'absolute',
                  top: 7,
                  left: '50%',
                  transform: 'translateX(-50%)',
                  fontSize: 11,
                  color: uiState.up ? '#00E6FF' : 'rgba(212, 175, 55, 0.62)',
                  pointerEvents: 'none',
                }}
              >
                ▲
              </span>
              <span
                style={{
                  position: 'absolute',
                  bottom: 7,
                  left: '50%',
                  transform: 'translateX(-50%)',
                  fontSize: 11,
                  color: uiState.down ? '#00E6FF' : 'rgba(212, 175, 55, 0.62)',
                  pointerEvents: 'none',
                }}
              >
                ▼
              </span>
            </>
          )}
          <span
            style={{
              position: 'absolute',
              left: 9,
              top: '50%',
              transform: 'translateY(-50%)',
              fontSize: 11,
              color: uiState.left ? '#00E6FF' : 'rgba(212, 175, 55, 0.62)',
              pointerEvents: 'none',
            }}
          >
            ◀
          </span>
          <span
            style={{
              position: 'absolute',
              right: 9,
              top: '50%',
              transform: 'translateY(-50%)',
              fontSize: 11,
              color: uiState.right ? '#00E6FF' : 'rgba(212, 175, 55, 0.62)',
              pointerEvents: 'none',
            }}
          >
            ▶
          </span>

          {/* Movable luxury smoked-glass thumb knob with #00E6FF pilot core */}
          <div
            style={{
              position: 'absolute',
              left: '50%',
              top: '50%',
              width: 44,
              height: 44,
              borderRadius: '50%',
              transform: `translate(calc(-50% + ${uiState.x * stickTravelPx}px), calc(-50% + ${uiState.y * stickTravelPx}px))`,
              background: isStickActive
                ? 'radial-gradient(circle at 38% 32%, rgba(0, 230, 255, 0.62), rgba(23, 36, 52, 0.96) 68%)'
                : 'radial-gradient(circle at 35% 30%, rgba(203, 213, 225, 0.25), #172434 65%, #0B1220 100%)',
              border: isStickActive
                ? '1.5px solid #00E6FF'
                : '1.5px solid rgba(212, 175, 55, 0.56)',
              boxShadow: isStickActive
                ? '0 0 16px rgba(0, 230, 255, 0.48)'
                : '0 0 8px rgba(0, 230, 255, 0.14), 0 3px 8px rgba(0, 0, 0, 0.55)',
              pointerEvents: 'none',
              transition:
                activePadPointerRef.current === null ? 'transform 110ms ease-out' : 'none',
            }}
          >
            <span
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                width: 9,
                height: 9,
                borderRadius: '50%',
                transform: 'translate(-50%, -50%)',
                background: '#00E6FF',
                opacity: isStickActive ? 1 : 0.52,
                boxShadow: '0 0 8px #00E6FF',
              }}
            />
          </div>
        </div>
      )}

      {/* Right Hardware Action Buttons */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: is8Way ? 8 : 11,
          flexShrink: 0,
        }}
      >
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            setAction('A', true);
          }}
          onPointerUp={() => setAction('A', false)}
          onPointerCancel={() => setAction('A', false)}
          style={{
            width: btnSize,
            height: btnSize,
            borderRadius: '50%',
            border: `2px solid ${styleA.border}`,
            background: uiState.actionA ? styleA.border : styleA.bg,
            color: uiState.actionA ? '#0B1220' : styleA.text,
            boxShadow: uiState.actionA
              ? `${styleA.glow}, inset 0 0 10px rgba(255,255,255,0.4)`
              : styleA.glow,
            fontWeight: 800,
            fontSize: is8Way ? '0.72rem' : '0.78rem',
            letterSpacing: '0.03em',
            cursor: 'pointer',
            touchAction: 'none',
            transform: uiState.actionA ? 'scale(0.94)' : 'scale(1)',
            transition: 'transform 70ms ease',
            marginTop: showB ? (is8Way ? 14 : 18) : 0,
          }}
        >
          {labelA}
        </button>

        {showB && (
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              e.currentTarget.setPointerCapture(e.pointerId);
              setAction('B', true);
            }}
            onPointerUp={() => setAction('B', false)}
            onPointerCancel={() => setAction('B', false)}
            style={{
              width: btnSize,
              height: btnSize,
              borderRadius: '50%',
              border: `2px solid ${styleB.border}`,
              background: uiState.actionB ? styleB.border : styleB.bg,
              color: uiState.actionB ? '#0B1220' : styleB.text,
              boxShadow: uiState.actionB
                ? `${styleB.glow}, inset 0 0 10px rgba(255,255,255,0.4)`
                : styleB.glow,
              fontWeight: 800,
              fontSize: is8Way ? '0.66rem' : '0.74rem',
              letterSpacing: '0.02em',
              cursor: 'pointer',
              touchAction: 'none',
              transform: uiState.actionB ? 'scale(0.94)' : 'scale(1)',
              transition: 'transform 70ms ease',
              marginBottom: is8Way ? 14 : 18,
            }}
          >
            {labelB}
          </button>
        )}
      </div>
    </div>
  );
}
