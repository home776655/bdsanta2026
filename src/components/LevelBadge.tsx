import type { EscalationLevel } from '../types';

export const LEVEL_META: Record<
  EscalationLevel,
  { label: string; shortLabel: string; dspTag: string; colorVar: string }
> = {
  1: {
    label: 'Nominal',
    shortLabel: 'L1',
    dspTag: 'Headroom OK',
    colorVar: 'var(--level-1)',
  },
  2: {
    label: 'Early Saturation',
    shortLabel: 'L2',
    dspTag: '+3 dB',
    colorVar: 'var(--level-2)',
  },
  3: {
    label: 'Compressor Engaged',
    shortLabel: 'L3',
    dspTag: 'Soglia',
    colorVar: 'var(--level-3)',
  },
  4: {
    label: 'Soft Clipping',
    shortLabel: 'L4',
    dspTag: 'De-escalate',
    colorVar: 'var(--level-4)',
  },
  5: {
    label: 'Hard Limiter',
    shortLabel: 'L5',
    dspTag: 'Stop & Pause',
    colorVar: 'var(--level-5)',
  },
};

export interface LevelBadgeProps {
  level: EscalationLevel;
  compact?: boolean;
}

export function LevelBadge({ level, compact = false }: LevelBadgeProps) {
  const meta = LEVEL_META[level];

  return (
    <span
      className={compact ? 'level-badge compact' : 'level-badge'}
      style={{
        borderColor: meta.colorVar,
        color: meta.colorVar,
      }}
      aria-label={`Livello ${level}: ${meta.label} (${meta.dspTag})`}
    >
      <span
        className="level-badge-dot"
        style={{
          backgroundColor: meta.colorVar,
          boxShadow: `0 0 8px ${meta.colorVar}`,
        }}
      />
      <span>{compact ? `${meta.shortLabel} · ${meta.label}` : `${meta.shortLabel} ${meta.label}`}</span>
      {!compact && (
        <span className="mono muted" style={{ fontSize: '0.72rem' }}>
          [{meta.dspTag}]
        </span>
      )}
    </span>
  );
}
