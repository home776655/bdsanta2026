import { useState } from 'react';
import type { CSSProperties } from 'react';
import { GARGANTUA_LEVELS, MISSION_CATALOG, readMissionStars, type GargantuaMissionId } from './missionCatalog';

export interface GargantuaMenuProps {
  onSelect: (mission: GargantuaMissionId) => void;
}

/** Generated cover for Cockpit Docking: station ring and docking corridor on deep space. */
function DockingCover() {
  const stars: Array<[number, number, number]> = [
    [12, 18, 0.9], [34, 8, 0.6], [58, 22, 0.8], [82, 12, 0.7], [90, 40, 0.5], [8, 52, 0.6],
    [22, 78, 0.8], [66, 84, 0.6], [92, 76, 0.9], [48, 6, 0.5], [74, 56, 0.4], [30, 44, 0.4],
  ];
  return (
    <svg viewBox="0 0 100 56" preserveAspectRatio="xMidYMid slice" width="100%" height="100%" aria-hidden="true">
      <defs>
        <radialGradient id="gm-dock-bg" cx="50%" cy="48%" r="70%">
          <stop offset="0%" stopColor="#12304A" />
          <stop offset="60%" stopColor="#081425" />
          <stop offset="100%" stopColor="#03060E" />
        </radialGradient>
        <radialGradient id="gm-dock-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#00E6FF" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#00E6FF" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="100" height="56" fill="url(#gm-dock-bg)" />
      {stars.map(([x, y, o], i) => (
        <circle key={i} cx={x} cy={y * 0.56} r={0.38} fill="#E2E8F0" opacity={o} />
      ))}
      <circle cx="50" cy="29" r="26" fill="url(#gm-dock-glow)" />
      {[24, 18, 12.5, 8].map((r, i) => (
        <circle key={r} cx="50" cy="29" r={r} fill="none" stroke="#00E6FF" strokeOpacity={0.22 + i * 0.16} strokeWidth={0.7} />
      ))}
      <g stroke="#D4AF37" strokeWidth="1.1" strokeOpacity="0.9">
        {Array.from({ length: 8 }, (_, i) => {
          const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
          return (
            <line key={i} x1={50 + Math.cos(a) * 17} y1={29 + Math.sin(a) * 17} x2={50 + Math.cos(a) * 25} y2={29 + Math.sin(a) * 25} />
          );
        })}
      </g>
      <circle cx="50" cy="29" r="3.2" fill="none" stroke="#10B981" strokeWidth="0.9" />
      <path d="M50 22v4M50 32v4M43 29h4M53 29h4" stroke="#10B981" strokeWidth="0.8" />
    </svg>
  );
}

const TILE_STYLE: CSSProperties = {
  position: 'relative',
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  padding: 0,
  overflow: 'hidden',
  textAlign: 'left',
  cursor: 'pointer',
  color: '#E2E8F0',
  font: 'inherit',
  borderRadius: 16,
  background: 'linear-gradient(180deg, #162436, #0A111E)',
};

export function GargantuaMenu({ onSelect }: GargantuaMenuProps) {
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const base = import.meta.env.BASE_URL;

  return (
    <div
      data-testid="gargantua-menu"
      style={{
        display: 'grid',
        gridTemplateColumns: '1fr 1fr',
        gridTemplateRows: '1fr 1fr',
        gap: 10,
        height: 'calc(100dvh - var(--top-header-h, 0px) - var(--page-header-h, 0px) - 40px)',
        minHeight: 300,
        maxHeight: 640,
      }}
    >
      {MISSION_CATALOG.map((m) => {
        const stars = readMissionStars(m.id);
        const total = stars.reduce((a, b) => a + b, 0);
        const showImg = m.cover && !failed[m.id];
        return (
          <button
            key={m.id}
            type="button"
            className="card-frame-legendary"
            data-testid={`gargantua-tile-${m.id}`}
            aria-label={`${m.title}: ${m.blurb}`}
            onClick={() => onSelect(m.id)}
            style={TILE_STYLE}
          >
            <div className="card-frame-inner" style={{ padding: 0, flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
              <div style={{ position: 'relative', flex: 1, minHeight: 0, overflow: 'hidden', background: '#050914' }}>
                {showImg ? (
                  <img
                    src={`${base}${m.cover}`}
                    alt=""
                    loading="lazy"
                    onError={() => setFailed((p) => ({ ...p, [m.id]: true }))}
                    style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                  />
                ) : (
                  <DockingCover />
                )}
                <div
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    inset: 0,
                    background: 'linear-gradient(180deg, rgba(5,9,20,0.05) 35%, rgba(5,9,20,0.82) 100%)',
                  }}
                />
                <span
                  className="mono"
                  style={{
                    position: 'absolute',
                    top: 6,
                    left: 6,
                    padding: '1px 7px',
                    borderRadius: 999,
                    fontSize: '0.62rem',
                    fontWeight: 800,
                    color: m.accent,
                    background: 'rgba(5,9,20,0.72)',
                    border: `1px solid ${m.accent}66`,
                  }}
                >
                  {m.tag}
                </span>
              </div>
              <div style={{ padding: '7px 9px 8px', display: 'flex', flexDirection: 'column', gap: 3, height: 92, flexShrink: 0, boxSizing: 'border-box' }}>
                <div className="collector-title" style={{ fontSize: '0.86rem', lineHeight: 1.15 }}>
                  {m.title}
                </div>
                <div style={{ fontSize: '0.64rem', color: '#94A3B8', lineHeight: 1.25 }}>{m.blurb}</div>
                <div
                  className="mono"
                  aria-label={`${total} stelle su ${GARGANTUA_LEVELS * 3}`}
                  style={{ marginTop: 'auto', fontSize: '0.7rem', fontWeight: 800, color: total > 0 ? '#F6E29C' : '#64748B', letterSpacing: '0.04em' }}
                >
                  {stars.map((s) => '★'.repeat(s) + '☆'.repeat(3 - s)).join(' ')}
                </div>
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
