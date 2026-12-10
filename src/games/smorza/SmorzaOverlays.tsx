import { Crown, Flame, Magnet, Shield, Volume2, Waves, Zap } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { POWER_DEFS } from './powerups';
import type { PowerKind } from './powerups';

export interface ActivePower {
  kind: PowerKind;
  left: number;
  total: number;
}

const INTRO_POWERS: ReadonlyArray<{ kind: PowerKind; line: string }> = [
  { kind: 'bypass', line: 'schiaccia tutto 6 s' },
  { kind: 'shield', line: 'para 1 colpo' },
  { kind: 'magnet', line: 'attira i PoC' },
  { kind: 'lowpass', line: 'mondo più lento' },
  { kind: 'gain', line: 'punti ×2' },
  { kind: 'drop', line: 'dopo il boss: ×3' },
];

/** Full-bleed intro over the whole game area (stage + controls). The run starts only on START. */
export function SmorzaIntro({ avatarSrc, best, onStart }: { avatarSrc: string; best: number; onStart: () => void }) {
  return (
    <div className="smorza-intro" data-testid="smorza-intro" role="dialog" aria-label="Smorza Usei">
      <img
        src={avatarSrc}
        alt=""
        onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
        style={{
          width: 'clamp(44px, 9dvh, 62px)', height: 'clamp(44px, 9dvh, 62px)', borderRadius: '50%', objectFit: 'cover',
          objectPosition: 'center 25%', border: '2px solid #F6E29C', boxShadow: '0 0 20px rgba(246,226,156,0.4)',
        }}
      />
      <div className="kicker mono">3D REALITY-CHECK RUNNER · 5 LIVELLI</div>
      <h2>Smorza Usei</h2>
      <p className="story">
        Antonio vuole tutto in &ldquo;5 minuti&rdquo;. Tu sei Smorza Usei: scansa le scadenze, raccogli PoC e arriva al Release Friday.
      </p>
      <div className="ctrls mono">
        <span>⇄ SWIPE: CORSIA</span>
        <span>↑ SALTA</span>
        <span>↓ SCIVOLA</span>
      </div>
      <div className="pgrid" aria-label="Power-up">
        {INTRO_POWERS.map(({ kind, line }) => {
          const d = POWER_DEFS[kind];
          return (
            <div className="pitem" key={kind}>
              <i style={{ background: d.color, boxShadow: `0 0 7px ${d.color}` }} />
              <span style={{ minWidth: 0 }}>
                <b className="mono" style={{ color: d.color }}>{d.toast}</b>
                <small>{line}</small>
              </span>
            </div>
          );
        })}
      </div>
      <div className="mono" style={{ fontSize: '0.62rem', color: '#94A3B8' }}>
        Ogni 4 PoC di fila sale la combo (fino a ×3). Ogni ~900 m arriva lo SCOPE CREEP.
        {best > 0 ? ` Record: ${best.toLocaleString('it-IT')}` : ''}
      </div>
      <button type="button" className="smorza-start" onClick={onStart} aria-label="Start" data-testid="smorza-start">
        START
      </button>
    </div>
  );
}

const POWER_ICONS: Record<PowerKind, LucideIcon> = {
  bypass: Crown,
  shield: Shield,
  magnet: Magnet,
  lowpass: Waves,
  gain: Volume2,
  drop: Flame,
};

/** Short HUD names (always readable, even at 360 px). */
export const POWER_HUD_NAME: Record<PowerKind, string> = {
  bypass: 'CEO BYPASS',
  shield: 'PoC SHIELD',
  magnet: 'FIFO MAGNET',
  lowpass: 'LOW-PASS',
  gain: '+6 dB GAIN',
  drop: 'THE DROP',
};

const RING_R = 14;
const RING_C = 2 * Math.PI * RING_R;

/**
 * Persistent chips, stacked in the left HUD column (under the level card, never over the score):
 * radial countdown ring with the icon, name, seconds left and a bar.
 */
export function PowerChips({ powers, bossRow, bossTotal }: { powers: ActivePower[]; bossRow: number; bossTotal: number }) {
  if (powers.length === 0 && bossTotal === 0) return null;
  return (
    <div
      data-testid="power-chips"
      style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 5, pointerEvents: 'none' }}
    >
      {bossTotal > 0 && (
        <div
          className="mono"
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 9px', borderRadius: 10,
            background: 'rgba(60, 10, 14, 0.88)', border: '1px solid rgba(248,113,113,0.85)', color: '#FCA5A5',
            fontSize: '0.66rem', fontWeight: 900, animation: 'smorza-boss-pulse 0.9s ease-in-out infinite',
          }}
        >
          <Zap size={11} /> SCOPE CREEP {Math.min(bossRow, bossTotal)}/{bossTotal}
        </div>
      )}
      {powers.map((p) => {
        const d = POWER_DEFS[p.kind];
        const Icon = POWER_ICONS[p.kind];
        const frac = Math.max(0, Math.min(1, p.left / p.total));
        const warn = p.left < 2.5;
        return (
          <div
            key={p.kind}
            data-testid={`power-chip-${p.kind}`}
            style={{
              position: 'relative', overflow: 'hidden', display: 'flex', alignItems: 'center', gap: 7,
              minWidth: 126, padding: '4px 10px 6px 5px', borderRadius: 999,
              background: 'rgba(7, 13, 23, 0.9)', border: `1.5px solid ${d.color}`,
              boxShadow: `0 0 12px ${d.color}55, 0 3px 10px rgba(0,0,0,0.5)`,
              animation: `smorza-chip-in 220ms ease-out${warn ? ', smorza-chip-warn 0.5s ease-in-out infinite' : ''}`,
            }}
          >
            <span style={{ position: 'relative', width: 34, height: 34, flexShrink: 0, display: 'inline-block' }}>
              <svg width="34" height="34" viewBox="0 0 34 34" style={{ position: 'absolute', inset: 0, transform: 'rotate(-90deg)' }}>
                <circle cx="17" cy="17" r={RING_R} fill={`${d.color}22`} stroke="rgba(148,163,184,0.28)" strokeWidth="3.4" />
                <circle
                  cx="17" cy="17" r={RING_R} fill="none" stroke={d.color} strokeWidth="3.4" strokeLinecap="round"
                  strokeDasharray={RING_C} strokeDashoffset={RING_C * (1 - frac)}
                />
              </svg>
              <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: d.color }}>
                <Icon size={16} strokeWidth={2.6} />
              </span>
            </span>
            <span style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.1, minWidth: 0 }}>
              <span className="mono" style={{ fontSize: '0.6rem', fontWeight: 900, color: d.color, letterSpacing: '0.03em', whiteSpace: 'nowrap' }}>
                {POWER_HUD_NAME[p.kind]}
              </span>
              <span className="mono" style={{ fontSize: '0.92rem', fontWeight: 900, color: warn ? '#FCA5A5' : '#F8FAFC' }}>
                {p.left.toFixed(1)}s
              </span>
            </span>
            <span
              style={{
                position: 'absolute', left: 0, bottom: 0, height: 3, background: d.color,
                width: `${frac * 100}%`, transition: 'width 90ms linear',
              }}
            />
          </div>
        );
      })}
    </div>
  );
}

export interface BigToastState {
  id: number;
  text: string;
  sub: string;
  color: string;
}

/** Short center toast (2-3 words + a one-line joke). */
export function BigToast({ toast }: { toast: BigToastState | null }) {
  if (!toast) return null;
  return (
    <div
      key={toast.id}
      aria-live="polite"
      style={{
        position: 'absolute', left: '50%', top: '30%', textAlign: 'center', pointerEvents: 'none', whiteSpace: 'nowrap',
        animation: 'smorza-toast-pop 1.4s ease-out forwards', zIndex: 14,
      }}
    >
      <div
        style={{
          fontFamily: "'Cinzel', Georgia, serif", fontSize: 'clamp(1.15rem, 6vw, 1.55rem)', fontWeight: 900,
          letterSpacing: '0.1em', color: toast.color, textShadow: '0 2px 10px #000, 0 0 18px rgba(0,0,0,0.9)',
        }}
      >
        {toast.text}
      </div>
      {toast.sub && (
        <div className="mono" style={{ fontSize: '0.68rem', fontWeight: 700, color: '#E2E8F0', textShadow: '0 1px 6px #000' }}>
          {toast.sub}
        </div>
      )}
    </div>
  );
}
