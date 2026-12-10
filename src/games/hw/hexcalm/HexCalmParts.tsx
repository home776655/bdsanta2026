import type { CSSProperties } from 'react';

/* Hardware-looking parts for HexCalm: red 7-segment displays, 5 mm LED, miniature toggle switch. */

const SEGMENT_MAP: Record<string, readonly number[]> = {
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

const SEG_PATHS = [
  'M 5 3 L 19 3 L 16.5 6 L 7.5 6 Z',
  'M 20 4 L 20 16.5 L 17 14.5 L 17 6.5 Z',
  'M 20 18.5 L 20 31 L 17 28.5 L 17 20.5 Z',
  'M 5 32 L 7.5 29 L 16.5 29 L 19 32 Z',
  'M 4 18.5 L 7 20.5 L 7 28.5 L 4 31 Z',
  'M 4 4 L 7 6.5 L 7 14.5 L 4 16.5 Z',
  'M 5.5 17.5 L 7.8 15.6 L 16.2 15.6 L 18.5 17.5 L 16.2 19.4 L 7.8 19.4 Z',
];

function SegDigit({ char, color, glow }: { char: string; color: string; glow: string }) {
  const segs = SEGMENT_MAP[char] ?? [0, 0, 0, 0, 0, 0, 0];
  return (
    <svg viewBox="0 0 24 35" width={17} height={25} aria-hidden="true" style={{ display: 'block', overflow: 'visible', transform: 'skewX(-5deg)' }}>
      {SEG_PATHS.map((d, i) => (
        <path
          key={i}
          d={d}
          fill={segs[i] ? color : 'rgba(255, 70, 50, 0.085)'}
          style={segs[i] ? { filter: `drop-shadow(0 0 2px ${color}) drop-shadow(0 0 6px ${glow})` } : undefined}
        />
      ))}
    </svg>
  );
}

export function SevenSegDisplay({ label, value, matched }: { label: string; value: number; matched?: boolean }) {
  const hex = (value & 0xff).toString(16).toUpperCase().padStart(2, '0');
  const color = matched ? '#ff6a4d' : '#ff3d2b';
  const glow = matched ? 'rgba(255, 140, 90, 0.9)' : 'rgba(255, 50, 30, 0.8)';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
      <span className="mono" style={{ fontSize: '0.64rem', letterSpacing: '0.12em', fontWeight: 800, color: '#F6E29C' }}>
        {label}
      </span>
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-end',
          gap: 5,
          padding: '4px 8px 4px 6px',
          borderRadius: 5,
          background: 'linear-gradient(180deg, #1a0405 0%, #080102 100%)',
          border: '2px solid #05070b',
          boxShadow:
            '0 0 0 1px rgba(212,175,55,0.5), inset 0 3px 8px rgba(0,0,0,0.95), inset 0 -1px 0 rgba(255,80,60,0.12), 0 0 14px rgba(255, 40, 20, 0.14)',
          position: 'relative',
        }}
      >
        <span className="mono" style={{ fontSize: '0.7rem', fontWeight: 800, color, opacity: 0.55, marginBottom: 1 }}>
          0x
        </span>
        <SegDigit char={hex[0]} color={color} glow={glow} />
        <SegDigit char={hex[1]} color={color} glow={glow} />
        {/* red filter glare */}
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: 4,
            pointerEvents: 'none',
            background:
              'linear-gradient(165deg, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.05) 34%, rgba(255,255,255,0) 36%), radial-gradient(ellipse at 50% 120%, rgba(255,90,60,0.18), transparent 60%)',
            boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.08), inset 0 -6px 10px rgba(0,0,0,0.35)',
          }}
        />
      </div>
    </div>
  );
}

export function Led5mm({ size, color, on, flash }: { size: number; color: string; on: boolean; flash?: boolean }) {
  const body = size * 0.78;
  const lit = on || flash;
  const c = flash ? '#5dffa4' : color;
  const wrap: CSSProperties = {
    position: 'relative',
    width: size,
    height: size,
    borderRadius: '50%',
    display: 'grid',
    placeItems: 'center',
    background: 'radial-gradient(circle at 35% 30%, #9aa6b8 0%, #3b4455 55%, #11151d 100%)',
    boxShadow: '0 1px 2px rgba(0,0,0,0.85), inset 0 0 0 1px rgba(255,255,255,0.12)',
  };
  return (
    <span style={wrap}>
      <span
        aria-hidden="true"
        style={{
          position: 'absolute', left: '50%', top: '50%', width: size * 2.6, height: size * 2.6, marginLeft: -size * 1.3, marginTop: -size * 1.3,
          borderRadius: '50%', pointerEvents: 'none', zIndex: 0, mixBlendMode: 'screen',
          background: `radial-gradient(circle, ${c}aa 0%, ${c}44 32%, transparent 68%)`,
          opacity: lit ? 1 : 0, transition: 'opacity 140ms',
        }}
      />
      <span
        style={{
          position: 'relative',
          width: body,
          height: body,
          borderRadius: '50%',
          overflow: 'hidden',
          background: lit
            ? `radial-gradient(circle at 38% 32%, #ffffff 0%, ${c} 34%, ${c} 62%, #05140c 130%)`
            : `radial-gradient(circle at 38% 32%, rgba(255,255,255,0.3) 0%, ${c}33 30%, #0a0f14 78%, #02040a 100%)`,
          boxShadow: lit
            ? `0 0 ${size * 0.55}px ${c}, 0 0 ${size * 1.3}px ${c}88, inset 0 -${size * 0.12}px ${size * 0.2}px rgba(0,0,0,0.35)`
            : 'inset 0 2px 4px rgba(0,0,0,0.9)',
          transition: 'box-shadow 120ms, background 120ms',
        }}
      >
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: body * 0.12,
            left: body * 0.2,
            width: body * 0.42,
            height: body * 0.22,
            borderRadius: '50%',
            background: `linear-gradient(180deg, rgba(255,255,255,${lit ? 0.95 : 0.55}), rgba(255,255,255,0.05))`,
            transform: 'rotate(-30deg)',
          }}
        />
      </span>
    </span>
  );
}

/** Mini target LED (3 mm): amber when the target bit is 1; ring green when current matches. */
export function TargetPip({ size, targetOn, match }: { size: number; targetOn: boolean; match: boolean }) {
  return (
    <span
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        background: targetOn
          ? 'radial-gradient(circle at 36% 30%, #fff6d0 0%, #ffbf3a 45%, #a86a08 100%)'
          : 'radial-gradient(circle at 36% 30%, #4a4f57 0%, #14171c 100%)',
        boxShadow: `0 0 0 1.5px ${match ? '#3dff94' : '#ff5a4a'}, ${targetOn ? '0 0 6px rgba(255,191,58,0.8)' : 'none'}`,
      }}
    />
  );
}

export function ToggleSwitch({
  w,
  h,
  on,
  locked,
}: {
  w: number;
  h: number;
  on: boolean;
  locked?: boolean;
}) {
  const pad = Math.min(w, h * 0.78);
  const nut = pad * 0.68;
  const lw = Math.max(6, pad * 0.26);
  const len = Math.min(h * 0.46, pad * 0.95);
  const lever = locked
    ? 'linear-gradient(90deg, #5a3a10, #f2b441 40%, #b97a1c 60%, #4a2c08)'
    : 'linear-gradient(90deg, #4a5465 0%, #f6f9ff 34%, #c3cddb 58%, #3d4656 100%)';
  return (
    <span aria-hidden="true" style={{ position: 'relative', width: w, height: h, display: 'block' }}>
      {/* soft contact shadow on the PCB */}
      <span
        style={{
          position: 'absolute', left: '50%', top: '50%', width: pad * 1.25, height: pad * 1.25, marginLeft: -pad * 0.625, marginTop: -pad * 0.5,
          borderRadius: '50%', background: 'radial-gradient(circle, rgba(0,0,0,0.6), transparent 70%)',
        }}
      />
      {/* ENIG gold pad */}
      <span
        style={{
          position: 'absolute',
          left: '50%',
          top: '50%',
          width: pad,
          height: pad,
          marginLeft: -pad / 2,
          marginTop: -pad / 2,
          borderRadius: '50%',
          background: 'radial-gradient(circle at 34% 28%, #fff0a8 0%, #d9ae3a 42%, #8a6212 100%)',
          boxShadow: '0 1px 3px rgba(0,0,0,0.7), inset 0 0 0 1px rgba(255,235,160,0.35)',
        }}
      />
      {/* hex nut */}
      <span
        style={{
          position: 'absolute',
          left: '50%',
          top: '50%',
          width: nut,
          height: nut,
          marginLeft: -nut / 2,
          marginTop: -nut / 2,
          clipPath: 'polygon(25% 4%, 75% 4%, 100% 50%, 75% 96%, 25% 96%, 0 50%)',
          background: 'conic-gradient(from 20deg, #e9eff7, #7c8798, #f4f8fd, #5d6778, #dfe6f0, #7c8798, #e9eff7)',
        }}
      />
      <span
        style={{
          position: 'absolute',
          left: '50%',
          top: '50%',
          width: nut * 0.55,
          height: nut * 0.55,
          marginLeft: -nut * 0.275,
          marginTop: -nut * 0.275,
          borderRadius: '50%',
          background: 'radial-gradient(circle at 40% 35%, #2a313d, #05070b)',
        }}
      />
      {/* lever: up = 1, down = 0; flips through the horizontal (foreshortening) with a snap */}
      <span
        style={{
          position: 'absolute',
          left: '50%',
          top: `calc(50% - ${len}px)`,
          width: lw,
          height: len,
          marginLeft: -lw / 2,
          transformOrigin: '50% 100%',
          transform: on ? 'scaleY(1)' : 'scaleY(-1)',
          transition: 'transform 150ms cubic-bezier(0.3, 1.5, 0.5, 1)',
          borderRadius: `${lw}px ${lw}px 2px 2px`,
          background: lever,
          boxShadow: `${on ? 4 : 3}px ${on ? 3 : 4}px 4px rgba(0,0,0,0.55), inset -1px 0 0 rgba(0,0,0,0.25)`,
        }}
      >
        <span
          style={{
            position: 'absolute',
            left: -lw * 0.35,
            top: -lw * 0.55,
            width: lw * 1.7,
            height: lw * 1.7,
            borderRadius: '50%',
            background: locked
              ? 'radial-gradient(circle at 34% 30%, #fff1c9, #e7a62c 55%, #5a3a10)'
              : 'radial-gradient(circle at 34% 30%, #ffffff, #b8c3d3 55%, #3d4656)',
            boxShadow: '0 1px 2px rgba(0,0,0,0.6)',
          }}
        />
      </span>
    </span>
  );
}
