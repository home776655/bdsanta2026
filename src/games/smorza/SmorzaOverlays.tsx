import { Zap } from 'lucide-react';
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

/** One chip per active power-up: dot, label, seconds and a progress underline. */
export function PowerChips({ powers, bossRow, bossTotal }: { powers: ActivePower[]; bossRow: number; bossTotal: number }) {
  if (powers.length === 0 && bossTotal === 0) return null;
  return (
    <div
      aria-hidden
      style={{ position: 'absolute', top: 104, left: 10, right: 10, display: 'flex', flexWrap: 'wrap', gap: 5, pointerEvents: 'none' }}
    >
      {bossTotal > 0 && (
        <div
          className="mono"
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 8px', borderRadius: 9,
            background: 'rgba(60, 10, 14, 0.82)', border: '1px solid rgba(248,113,113,0.8)', color: '#FCA5A5',
            fontSize: '0.64rem', fontWeight: 900, animation: 'smorza-boss-pulse 0.9s ease-in-out infinite',
          }}
        >
          <Zap size={10} /> SCOPE CREEP {Math.min(bossRow, bossTotal)}/{bossTotal}
        </div>
      )}
      {powers.map((p) => {
        const d = POWER_DEFS[p.kind];
        const warn = p.left < 2 && p.kind !== 'shield';
        return (
          <div
            key={p.kind}
            className="mono"
            style={{
              position: 'relative', overflow: 'hidden', display: 'inline-flex', alignItems: 'center', gap: 5,
              padding: '3px 8px 5px', borderRadius: 9, background: 'rgba(7, 13, 23, 0.84)',
              border: `1px solid ${d.color}aa`, boxShadow: `0 0 10px ${d.color}44`,
              fontSize: '0.64rem', fontWeight: 900, color: '#F8FAFC',
              animation: `smorza-chip-in 220ms ease-out${warn ? ', smorza-chip-warn 0.5s ease-in-out infinite' : ''}`,
            }}
          >
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: d.color, boxShadow: `0 0 6px ${d.color}` }} />
            <span style={{ color: d.color, letterSpacing: '0.04em' }}>{d.chip}</span>
            <span>{p.left.toFixed(1)}s</span>
            <span
              style={{
                position: 'absolute', left: 0, bottom: 0, height: 2.5, background: d.color,
                width: `${Math.max(0, Math.min(1, p.left / p.total)) * 100}%`,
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
