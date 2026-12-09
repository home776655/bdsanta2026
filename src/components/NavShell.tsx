import { useEffect, useState, type ReactNode } from 'react';
import { Activity, Gamepad2, Home, Volume2, VolumeX, Wind } from 'lucide-react';
import type { AppRoute, ViewId } from '../types';
import {
  isGlobalAudioMuted,
  subscribeGlobalAudioMuted,
  toggleGlobalAudioMuted,
} from '../utils/audioSettings';
import { setMusicMuted } from '../utils/musicPlayer';
import { BrandLogo } from './BrandLogo';

export interface NavShellProps {
  activeView: ViewId;
  onNavigate: (route: AppRoute) => void;
  children: ReactNode;
}

const TOP_TABS: ReadonlyArray<{
  view: ViewId;
  label: string;
  icon: typeof Activity;
}> = [
  { view: 'home', label: 'Home', icon: Home },
  { view: 'vu', label: 'VU Meter', icon: Activity },
  { view: 'zen', label: 'Zen', icon: Wind },
  { view: 'reset', label: 'Reset', icon: Gamepad2 },
];

export function NavShell({ activeView, onNavigate, children }: NavShellProps) {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [globalMuted, setGlobalMuted] = useState<boolean>(() => isGlobalAudioMuted());

  useEffect(() => subscribeGlobalAudioMuted(setGlobalMuted), []);

  const handleToggleGlobalMute = () => {
    const nextMuted = toggleGlobalAudioMuted();
    if (nextMuted) {
      setMusicMuted(true);
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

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
              <BrandLogo size={42} />
              <div className="top-brand-copy">
                <h1 className="top-brand-title">
                  <span>ANDREA DSP</span>
                  <span className="top-brand-tm">™</span>
                </h1>
                <span className="top-brand-sub">
                  Digital Serenity Processor · BdSanta 2026
                </span>
              </div>
            </button>

            <div className="top-actions">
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
                  <VolumeX size={14} aria-hidden="true" />
                ) : (
                  <Volume2 size={14} aria-hidden="true" />
                )}
                <span>{globalMuted ? 'Muto' : 'Audio'}</span>
              </button>

              <div
                className="top-status-pill"
                title="Elaborazione audio 100% locale sul dispositivo"
              >
                <span
                  className={isOnline ? 'status-pill-dot' : 'status-pill-dot offline'}
                  aria-hidden="true"
                />
                <span>{isOnline ? 'Locale' : 'Offline'}</span>
              </div>
            </div>
          </div>

          <nav className="top-tabs" aria-label="Navigazione principale">
            {TOP_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeView === tab.view;
              return (
                <button
                  key={tab.view}
                  type="button"
                  className={isActive ? 'top-tab active' : 'top-tab'}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => onNavigate({ view: tab.view })}
                >
                  <Icon size={16} aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="app-main">{children}</main>
    </div>
  );
}
