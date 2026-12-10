import { useState } from 'react';
import { Volume2 } from 'lucide-react';
import { parseRoute } from '../utils/deepLink';
import { TrailerOverlay, useTrailerExists } from '../components/TrailerOverlay';

export const WELCOME_STORAGE_KEY = 'bdsanta.welcomeSeen';

export function welcomePending(): boolean {
  try {
    return globalThis.localStorage?.getItem(WELCOME_STORAGE_KEY) !== '1';
  } catch {
    return false;
  }
}

function initialFreshHome(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('karaoke') === 'edit') return false;
    return parseRoute(window.location.search).view === 'home';
  } catch {
    return false;
  }
}

// Evaluated once per page load, at import time (before the router rewrites the URL).
let freshHomeLoad = initialFreshHome();

/** True when this page load landed on Home and the welcome was already seen (autoplay probe needed). */
export function returningVisitPending(): boolean {
  return freshHomeLoad && !welcomePending();
}

/** Call once Home has handled the fresh load: in-app navigation back to Home never shows the pop-up. */
export function consumeFreshHomeLoad(): void {
  freshHomeLoad = false;
}

function markSeen(): void {
  try {
    globalThis.localStorage?.setItem(WELCOME_STORAGE_KEY, '1');
  } catch {
    // storage blocked
  }
}

/** First visit: sound reminder, START plays the trailer with sound, then "Rivedi" / "OK". */
export function WelcomePopup({
  onDone,
  returning = false,
  onTrailer,
}: {
  onDone: () => void;
  /** Later visit: START only closes the pop-up (onDone plays the music), trailer is a secondary button. */
  returning?: boolean;
  onTrailer?: () => void;
}) {
  const trailerAvailable = useTrailerExists();
  const [phase, setPhase] = useState<'intro' | 'video' | 'ended'>('intro');
  const [run, setRun] = useState(0);

  const start = () => {
    if (returning) {
      onDone();
      return;
    }
    markSeen();
    if (!trailerAvailable) {
      onDone();
      return;
    }
    setPhase('video');
  };

  if (phase === 'intro') {
    return (
      <div className="welcome-pop" role="dialog" aria-modal="true" aria-label="Benvenuto">
        <div className="welcome-card">
          <div className="welcome-icon" aria-hidden="true"><Volume2 size={46} strokeWidth={1.6} /></div>
          <h2 className="welcome-title">Accendi l&apos;audio<br />e alza il volume 🔊</h2>
          <p className="welcome-sub">
            {returning ? 'Tocca START per far partire la musica.' : 'Si parte con il trailer di BdSanta 2026.'}
          </p>
          <button type="button" className="welcome-start" onClick={start}>START</button>
          {returning && trailerAvailable && (
            <button
              type="button"
              className="welcome-btn welcome-btn-alt welcome-trailer"
              onClick={() => {
                onTrailer?.();
                setPhase('video');
              }}
            >
              ▶ Guarda il trailer
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      <TrailerOverlay key={run} onClose={onDone} onEnded={() => setPhase('ended')} />
      {phase === 'ended' && (
        <div className="welcome-end">
          <button
            type="button"
            className="welcome-btn welcome-btn-alt"
            onClick={() => {
              setPhase('video');
              setRun((r) => r + 1);
            }}
          >
            Rivedi il trailer
          </button>
          <button type="button" className="welcome-btn" onClick={onDone}>OK</button>
        </div>
      )}
    </>
  );
}
