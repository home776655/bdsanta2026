import type { ReactNode } from 'react';
import { ChevronRight, RotateCcw, Sparkles, Star, Trophy } from 'lucide-react';

export interface EndCardProps {
  /** Small caption above the title, e.g. "LIVELLO 2/5". */
  caption: string;
  title: string;
  stars: number;
  /** Detail lines (time, accuracy...). */
  lines: ReactNode;
  /** Best time line, already formatted; omit for a failed run. */
  bestLine?: string;
  newBest?: boolean;
  tagline?: string;
  victory?: boolean;
  onRetry: () => void;
  /** Omit to show only the retry button (failed level). */
  onNext?: () => void;
  nextLabel?: string;
}

/** Collector-style end-of-level card, absolutely positioned over its (position: relative) parent. */
export function EndCard(p: EndCardProps) {
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 10,
        background: 'rgba(3, 7, 14, 0.66)',
        backdropFilter: 'blur(3px)',
      }}
    >
      <div
        className="card-frame-legendary"
        data-testid="level-card"
        style={{ width: 'min(100%, 280px)', maxHeight: '100%' }}
      >
        <div
          className="card-frame-inner"
          style={{ alignItems: 'center', textAlign: 'center', gap: 6, padding: '10px 12px 12px' }}
        >
          <span className="mono" style={{ fontSize: '0.66rem', letterSpacing: '0.14em', color: '#F6E29C' }}>
            {p.caption}
          </span>
          <h3 className="collector-title" style={{ fontSize: '1rem', display: 'flex', alignItems: 'center', gap: 6 }}>
            {p.victory ? <Trophy size={18} /> : <Sparkles size={16} />}
            {p.title}
          </h3>
          <hr className="collector-divider" />
          <div style={{ display: 'flex', gap: 6 }} aria-label={`${p.stars} stelle su 3`}>
            {[1, 2, 3].map((n) => (
              <Star
                key={n}
                size={30}
                strokeWidth={1.6}
                color={n <= p.stars ? '#F6E29C' : '#475569'}
                fill={n <= p.stars ? '#D4AF37' : 'transparent'}
                style={{ filter: n <= p.stars ? 'drop-shadow(0 0 6px rgba(212,175,55,0.7))' : 'none' }}
              />
            ))}
          </div>
          <div className="mono" style={{ fontSize: '0.8rem', color: '#E2E8F0', lineHeight: 1.45 }}>
            <div>{p.lines}</div>
            {p.bestLine && (
              <div style={{ color: p.newBest ? '#6EE7B7' : '#94A3B8' }}>
                {p.newBest ? 'NUOVO RECORD ' : 'RECORD '}
                {p.bestLine}
              </div>
            )}
          </div>
          {p.tagline && (
            <p className="collector-tagline" style={{ fontSize: '0.72rem' }}>
              {p.tagline}
            </p>
          )}
          <div style={{ display: 'flex', gap: 8, marginTop: 2, width: '100%' }}>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={p.onRetry}
              style={{ flex: 1, minHeight: 44, padding: '6px 10px', fontWeight: 700, justifyContent: 'center' }}
            >
              <RotateCcw size={15} />
              <span>Riprova</span>
            </button>
            {p.onNext && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={p.onNext}
                style={{ flex: 1.2, minHeight: 44, padding: '6px 10px', fontWeight: 700, justifyContent: 'center' }}
              >
                <span>{p.nextLabel ?? 'Avanti'}</span>
                <ChevronRight size={16} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
