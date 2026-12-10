import { useState } from 'react';
import { Volume2 } from 'lucide-react';
import { TrailerOverlay, useTrailerExists } from '../components/TrailerOverlay';

export const WELCOME_STORAGE_KEY = 'bdsanta.welcomeSeen';

export function welcomePending(): boolean {
  try {
    return globalThis.localStorage?.getItem(WELCOME_STORAGE_KEY) !== '1';
  } catch {
    return false;
  }
}

function markSeen(): void {
  try {
    globalThis.localStorage?.setItem(WELCOME_STORAGE_KEY, '1');
  } catch {
    // storage blocked
  }
}

/** First visit: sound reminder, START plays the trailer with sound, then "Rivedi" / "OK". */
export function WelcomePopup({ onDone }: { onDone: () => void }) {
  const trailerAvailable = useTrailerExists();
  const [phase, setPhase] = useState<'intro' | 'video' | 'ended'>('intro');
  const [run, setRun] = useState(0);

  const start = () => {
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
          <p className="welcome-sub">Si parte con il trailer di BdSanta 2026.</p>
          <button type="button" className="welcome-start" onClick={start}>START</button>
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
