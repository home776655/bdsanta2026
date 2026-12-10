import type { PersonaId } from './engine/ai';

const EYES: Record<PersonaId, string> = { ceo: '#F6C453', sales: '#5EEAB0', ai: '#00E6FF', pm: '#E2E8F0' };

/** Illustrated robot bust (inline SVG, offline). Each character has its own accessories. */
export function RobotBust({ kind, size = 44 }: { kind: PersonaId; size?: number }) {
  const eye = EYES[kind];
  const gid = `hd-rb-${kind}`;
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" className="hd-robot">
      <defs>
        <linearGradient id={`${gid}-head`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#E8EEF5" />
          <stop offset="0.55" stopColor="#AEB9C7" />
          <stop offset="1" stopColor="#7B8797" />
        </linearGradient>
        <linearGradient id={`${gid}-body`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2B3647" />
          <stop offset="1" stopColor="#10161F" />
        </linearGradient>
        <radialGradient id={`${gid}-eye`}>
          <stop offset="0" stopColor="#fff" />
          <stop offset="0.35" stopColor={eye} />
          <stop offset="1" stopColor={eye} stopOpacity="0.2" />
        </radialGradient>
      </defs>
      {/* suit body */}
      <path d="M6 64 C6 50 16 44 32 44 C48 44 58 50 58 64 Z" fill={`url(#${gid}-body)`} stroke="#3C4A5F" strokeWidth="1" />
      <path d="M25 44 L32 56 L39 44 Z" fill="#E9EEF4" />
      <rect x="27" y="38" width="10" height="7" rx="2" fill="#6B7788" />
      {/* head */}
      <rect x="15" y="9" width="34" height="30" rx="10" fill={`url(#${gid}-head)`} stroke="#5E6B7D" strokeWidth="1.2" />
      <rect x="19" y="17" width="26" height="13" rx="6" fill="#0A1018" stroke="#2A3646" strokeWidth="1" />
      <circle cx="26.5" cy="23.5" r="3.6" fill={`url(#${gid}-eye)`} />
      <circle cx="37.5" cy="23.5" r="3.6" fill={`url(#${gid}-eye)`} />
      <rect x="12" y="19" width="3" height="10" rx="1.5" fill="#5E6B7D" />
      <rect x="49" y="19" width="3" height="10" rx="1.5" fill="#5E6B7D" />
      {kind === 'ceo' && (
        <>
          <path d="M29 45 L35 45 L36.5 62 L32 64 L27.5 62 Z" fill="#D4AF37" stroke="#8F7220" strokeWidth="0.8" />
          <path d="M22 6 L26 11 L32 4 L38 11 L42 6 L41 12 H23 Z" fill="#D4AF37" stroke="#8F7220" strokeWidth="0.8" />
          <path d="M28 33 Q32 35.5 36 33" stroke="#F6E29C" strokeWidth="1.3" fill="none" strokeLinecap="round" />
        </>
      )}
      {kind === 'sales' && (
        <>
          <path d="M29 45 L35 45 L36.5 62 L32 64 L27.5 62 Z" fill="#B3261E" stroke="#6E1612" strokeWidth="0.8" />
          <path d="M13 21 C13 4 51 4 51 21" fill="none" stroke="#1B2330" strokeWidth="2.2" />
          <rect x="10" y="18" width="5" height="9" rx="2.5" fill="#1B2330" />
          <path d="M12 27 Q14 33 22 34" fill="none" stroke="#1B2330" strokeWidth="1.6" />
          <circle cx="23" cy="34" r="1.8" fill="#5EEAB0" />
          <path d="M24 32.5 Q32 38.5 40 32.5" stroke="#F8FAFC" strokeWidth="1.5" fill="none" strokeLinecap="round" />
        </>
      )}
      {kind === 'ai' && (
        <>
          <path d="M32 9 L32 3" stroke="#7B8797" strokeWidth="1.8" />
          <circle cx="32" cy="3" r="2.6" fill="#00E6FF" />
          <path d="M18 14 H26 M38 14 H46 M18 36 H24 L27 33" stroke="#00B8D4" strokeWidth="1" fill="none" opacity="0.8" />
          <path d="M29 50 l3 -3 l3 3 l-3 3 Z" fill="#00E6FF" opacity="0.9" />
          <path d="M26 33 H38" stroke="#00E6FF" strokeWidth="1.3" strokeLinecap="round" strokeDasharray="2 2" />
        </>
      )}
      {kind === 'pm' && (
        <>
          <path d="M29 45 L35 45 L35.5 62 L32 64 L28.5 62 Z" fill="#3B6FA8" stroke="#1F3F66" strokeWidth="0.8" />
          <circle cx="26.5" cy="23.5" r="6" fill="none" stroke="#F6E29C" strokeWidth="1.3" />
          <circle cx="37.5" cy="23.5" r="6" fill="none" stroke="#F6E29C" strokeWidth="1.3" />
          <path d="M32.5 23.5 H31.5" stroke="#F6E29C" strokeWidth="1.3" />
          <rect x="39" y="8.5" width="9" height="7" rx="1" fill="#F2D35B" transform="rotate(8 43 12)" />
          <path d="M41 11 H46 M41 13.2 H45" stroke="#8F7220" strokeWidth="0.7" transform="rotate(8 43 12)" />
          <path d="M28 33 H36" stroke="#E2E8F0" strokeWidth="1.3" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}
