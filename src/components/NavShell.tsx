import { useEffect, useState, type ReactNode } from 'react';
import { Home, Volume2, VolumeX } from 'lucide-react';
import type { AppRoute } from '../types';
import {
  isGlobalAudioMuted,
  subscribeGlobalAudioMuted,
  toggleGlobalAudioMuted,
} from '../utils/audioSettings';
import { setMusicMuted } from '../utils/musicPlayer';
import { BrandLogo } from './BrandLogo';

export interface NavShellProps {
  route: AppRoute;
  onNavigate: (route: AppRoute) => void;
  children: ReactNode;
}

export function NavShell({ route, onNavigate, children }: NavShellProps) {
  const [globalMuted, setGlobalMuted] = useState<boolean>(() => isGlobalAudioMuted());

  useEffect(() => subscribeGlobalAudioMuted(setGlobalMuted), []);

  const handleToggleGlobalMute = () => {
    const nextMuted = toggleGlobalAudioMuted();
    if (nextMuted) {
      setMusicMuted(true);
    }
  };

  return (
    <div className="app-shell">
      <header className="top-header">
        <div className="top-header-inner">
          <div className="top-brand-row">
            <button
              type="button"
              className="top-brand-left"
              onClick={() => onNavigate({ view: 'home' })}
              aria-label="Torna alla Home di ANDREA DSP"
            >
              <BrandLogo size={32} />
              <div className="top-brand-copy">
                <h1 className="top-brand-title">
                  <span>ANDREA DSP</span>
                  <span className="top-brand-tm">™</span>
                </h1>
              </div>
            </button>

            <div className="top-actions">
              {route.view !== 'home' && (
                <button
                  type="button"
                  className="top-audio-pill top-home-pill"
                  onClick={() => onNavigate({ view: 'home' })}
                  aria-label="Torna alla Home"
                  title="Home"
                >
                  <Home size={18} aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                className={globalMuted ? 'top-audio-pill muted-state' : 'top-audio-pill'}
                onClick={handleToggleGlobalMute}
                aria-label={globalMuted ? 'Attiva audio globale' : 'Silenzia audio globale'}
                title={
                  globalMuted
                    ? 'Audio silenziato (tocca per attivare)'
                    : 'Audio attivo (tocca per mutare)'
                }
              >
                {globalMuted ? (
                  <VolumeX size={18} aria-hidden="true" />
                ) : (
                  <Volume2 size={18} aria-hidden="true" />
                )}
              </button>

            </div>
          </div>
        </div>
      </header>

      <main className="app-main">{children}</main>
    </div>
  );
}
