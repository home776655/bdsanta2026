import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Bird,
  Dices,
  Gamepad2,
  Sparkles,
  Wind,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import type { AppRoute } from '../types';
import { startHomeMusic, stopGameMusic, setGameMusicPaused, playHomeMusicNow, getHomeMusicElement } from '../utils/gameMusic';
import { TrailerOverlay, useTrailerExists } from '../components/TrailerOverlay';
import { HomeWave } from '../home/HomeWave';
import { Karaoke } from '../home/Karaoke';
import { SongProgress } from '../home/SongProgress';
import { KaraokeEditor } from '../home/KaraokeEditor';
import { WelcomePopup, welcomePending, returningVisitPending, consumeFreshHomeLoad } from '../home/WelcomePopup';
import { primeAnalyserContext } from '../home/audioAnalyser';

// Read at import time: the router rewrites the URL right after the first render.
const KARAOKE_EDIT =
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('karaoke') === 'edit';

export interface HomeViewProps {
  onNavigate: (route: AppRoute) => void;
}

type HomeTile = {
  id: string;
  title: string;
  badge: string;
  badgeClass: string;
  frameClass:
    | 'card-frame-signal'
    | 'card-frame-recovery'
    | 'card-frame-system'
    | 'card-frame-legendary';
  isLegendary?: boolean;
  subtitle: string;
  route: AppRoute;
  accentHex: string;
  borderRgba: string;
  glowRgba: string;
  imagePath: string;
  objectPosition?: string;
  icon: typeof Activity;
};

const HOME_TILES: readonly HomeTile[] = [
  {
    id: 'vu',
    title: 'VU Meter',
    badge: 'SIGNAL',
    badgeClass: 'cat-signal',
    frameClass: 'card-frame-signal',
    subtitle: 'Vocal Unstability Meter',
    route: { view: 'vu' },
    accentHex: '#00E6FF',
    borderRgba: 'rgba(0, 230, 255, 0.38)',
    glowRgba: 'rgba(0, 230, 255, 0.24)',
    imagePath: 'assets/home/card_vu_meter.jpg',
    icon: Activity,
  },
  {
    id: 'zen',
    title: 'Zen',
    badge: 'RECOVERY',
    badgeClass: 'cat-recovery',
    frameClass: 'card-frame-recovery',
    subtitle: 'Rilassamento Zen · 5 modalità',
    route: { view: 'zen' },
    accentHex: '#10B981',
    borderRgba: 'rgba(16, 185, 129, 0.38)',
    glowRgba: 'rgba(16, 185, 129, 0.24)',
    imagePath: 'assets/home/card_zen.jpg',
    icon: Wind,
  },
  {
    id: 'reset',
    title: 'Brain Reset',
    badge: 'SYSTEM',
    badgeClass: 'cat-system',
    frameClass: 'card-frame-system',
    subtitle: '10 giochi DSP, HW & AI',
    route: { view: 'reset' },
    accentHex: '#A78BFA',
    borderRgba: 'rgba(167, 139, 250, 0.38)',
    glowRgba: 'rgba(167, 139, 250, 0.24)',
    imagePath: 'assets/home/card_reset.jpg',
    icon: Gamepad2,
  },
  {
    id: 'gargantua',
    title: 'Gargantua 3D',
    badge: 'LEGENDARY',
    badgeClass: 'cat-legendary',
    frameClass: 'card-frame-legendary',
    isLegendary: true,
    subtitle: '4 missioni Interstellar 3D',
    route: { view: 'reset', game: 'gargantua' },
    accentHex: '#F6E29C',
    borderRgba: 'rgba(212, 175, 55, 0.5)',
    glowRgba: 'rgba(212, 175, 55, 0.28)',
    imagePath: 'assets/games/gargantua.jpg',
    icon: Sparkles,
  },
  {
    id: 'smorza',
    title: 'Smorza Usei',
    badge: 'BDSOUND',
    badgeClass: 'cat-legendary',
    frameClass: 'card-frame-legendary',
    isLegendary: true,
    subtitle: 'Runner anti-hype',
    route: { view: 'smorza' },
    accentHex: '#F6E29C',
    borderRgba: 'rgba(212, 175, 55, 0.5)',
    glowRgba: 'rgba(212, 175, 55, 0.28)',
    imagePath: 'assets/home/card_smorza_usei.jpg',
    objectPosition: 'center 25%',
    icon: Bird,
  },
  {
    id: 'estimator',
    title: 'BdSound Estimator',
    badge: 'BDSOUND',
    badgeClass: 'cat-legendary',
    frameClass: 'card-frame-legendary',
    isLegendary: true,
    subtitle: 'Slot estimator',
    route: { view: 'estimator' },
    accentHex: '#F6E29C',
    borderRgba: 'rgba(212, 175, 55, 0.5)',
    glowRgba: 'rgba(212, 175, 55, 0.28)',
    imagePath: 'assets/home/card_time_estimator.jpg',
    icon: Dices,
  },
];

export function HomeView({ onNavigate }: HomeViewProps) {
  if (KARAOKE_EDIT) return <KaraokeEditor />;
  return <HomeMain onNavigate={onNavigate} />;
}

function HomeMain({ onNavigate }: HomeViewProps) {
  const [welcomeOpen, setWelcomeOpen] = useState(welcomePending);
  const [probing] = useState(returningVisitPending);
  const [returningOpen, setReturningOpen] = useState(false);
  const musicStarted = useRef(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const baseUrl = import.meta.env.BASE_URL;
  const trailerAvailable = useTrailerExists();
  const [trailerOpen, setTrailerOpen] = useState(false);
  const openTrailer = () => {
    setGameMusicPaused(true);
    setTrailerOpen(true);
  };
  const closeTrailer = () => {
    setTrailerOpen(false);
    setGameMusicPaused(false);
  };

  useEffect(() => {
    consumeFreshHomeLoad();
    return () => stopGameMusic();
  }, []);
  useEffect(() => {
    if (welcomeOpen) return undefined;
    if (probing) {
      // Fresh page load, welcome already seen: try to autoplay, else ask for a tap.
      musicStarted.current = true;
      startHomeMusic({ tryAutoplay: true });
      // Only "really playing" counts: currentTime must advance. `paused` alone is not enough, because it
      // turns false as soon as play() is called, even when the browser later rejects it (slow phones).
      const t0 = Date.now();
      let startTime: number | null = null;
      let advanced = 0;
      const timer = setInterval(() => {
        const a = getHomeMusicElement();
        const elapsed = Date.now() - t0;
        if (a && !a.paused && a.readyState >= 2) {
          if (startTime === null) startTime = a.currentTime;
          else if (a.currentTime - startTime > 0.15) advanced += 1;
        }
        if (advanced >= 2) {
          clearInterval(timer); // autoplay allowed: no pop-up
        } else if (elapsed >= 1500 && (a || elapsed >= 4000)) {
          clearInterval(timer);
          setReturningOpen(true);
        }
      }, 150);
      return () => clearInterval(timer);
    }
    if (!musicStarted.current) {
      musicStarted.current = true;
      startHomeMusic();
    }
    return undefined;
  }, [welcomeOpen, probing]);

  // Click handler of START / OK in the returning pop-up: play() runs synchronously in the tap.
  const finishReturning = () => {
    primeAnalyserContext();
    playHomeMusicNow();
    setReturningOpen(false);
  };

  const markFailed = (key: string) => {
    setFailedImages((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  };

  return (
    <div className="stack home-stack" style={{ gap: 12 }}>
      {welcomeOpen && <WelcomePopup onDone={() => setWelcomeOpen(false)} />}
      {returningOpen && (
        <WelcomePopup returning onTrailer={() => setGameMusicPaused(true)} onDone={finishReturning} />
      )}
      {trailerOpen && <TrailerOverlay onClose={closeTrailer} />}
      {/* Compact Hero Header (No top CTA buttons) */}
      <section className="home-hero home-hero-compact">
        <div className="home-hero-bg" aria-hidden="true">
          {!failedImages.hero && (
            <img
              src={`${baseUrl}assets/home/hero_dsp_bg.jpg`}
              alt=""
              className="home-hero-img"
              loading="eager"
              onError={() => markFailed('hero')}
            />
          )}
        </div>
        <div className="home-hero-scrim" aria-hidden="true" />

        <div className="home-hero-content home-hero-content-compact">
          <div className="home-hero-eyebrow">Digital Serenity Processor · BdSanta 2026</div>
          <div className="home-hero-row" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
            <span className="home-hero-logo"><BrandLogo size={34} /></span>
            <h1 className="home-hero-title home-hero-title-compact" style={{ margin: 0 }}>
              Bentornato, Andrea
            </h1>
          </div>

          <p className="home-hero-subtitle home-hero-sub-compact">
            Un passo alla volta, un decibel alla volta.
          </p>

          <HomeWave />

          <Karaoke />
          <SongProgress />
        </div>
      </section>

      {trailerAvailable && (
        <button type="button" className="trailer-btn home-trailer-btn home-trailer-wide" onClick={openTrailer}>
          ▶ Trailer
        </button>
      )}

      {/* Uniform 6-Tile Navigation Grid */}
      <section className="home-tiles-grid" aria-label="Moduli ANDREA DSP">
        {HOME_TILES.map((tile) => {
          const Icon = tile.icon;
          const imgFailed = Boolean(failedImages[tile.id]);

          return (
            <button
              key={tile.id}
              type="button"
              className={`home-tile-card ${tile.frameClass}`}
              onClick={() => onNavigate(tile.route)}
            >
              <div className="home-tile-inner">
                <div className="home-tile-bg" aria-hidden="true">
                  {!imgFailed && (
                    <img
                      src={`${baseUrl}${tile.imagePath}`}
                      alt=""
                      loading="lazy"
                      style={
                        tile.objectPosition
                          ? { objectPosition: tile.objectPosition }
                          : undefined
                      }
                      onError={() => markFailed(tile.id)}
                    />
                  )}
                </div>

                <div className="home-tile-scrim" aria-hidden="true" />

                <div className="home-tile-content">
                  <div className="home-tile-top">
                    <span
                      className="home-tile-icon"
                      style={{
                        background: `color-mix(in srgb, ${tile.accentHex} 16%, rgba(11, 18, 32, 0.78))`,
                        border: `1px solid ${tile.borderRgba}`,
                        color: tile.accentHex,
                        boxShadow: `0 0 14px ${tile.glowRgba}`,
                      }}
                    >
                      <Icon size={15} strokeWidth={2} aria-hidden="true" />
                    </span>
                    <span
                      className={`badge ${tile.badgeClass}`}
                      style={{ fontSize: '0.56rem', padding: '2px 7px', gap: 4 }}
                    >
                      <span>{tile.badge}</span>
                    </span>
                  </div>

                  <div className="home-tile-bottom">
                    <div className="home-tile-title-row">
                      <h2 className="home-tile-title">{tile.title}</h2>
                      <ArrowRight
                        size={15}
                        color={tile.accentHex}
                        style={{ flexShrink: 0 }}
                        aria-hidden="true"
                      />
                    </div>
                    <hr className="collector-divider" style={{ margin: '2px 0' }} />
                    <p className="home-tile-sub">{tile.subtitle}</p>
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </section>

      <p
        className="mono home-footnote"
        style={{
          margin: '2px 0 4px',
          textAlign: 'center',
          fontSize: '0.68rem',
          color: '#64748B',
        }}
      >
        100% locale · Zero server · Offline PWA · ANDREA DSP™ BdSanta 2026
      </p>
    </div>
  );
}
