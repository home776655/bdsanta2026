import { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Bird,
  Dices,
  Spade,
  Gamepad2,
  Sparkles,
  Wind,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import type { AppRoute } from '../types';
import { startHomeMusic, stopGameMusic, setGameMusicPaused } from '../utils/gameMusic';
import { TrailerOverlay, useTrailerExists } from '../components/TrailerOverlay';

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
  /** full-width banner tile (odd tile at the end of the grid) */
  wide?: boolean;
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
    subtitle: 'Vocal UNstability Meter',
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
  {
    id: 'holdem',
    title: 'Engineering Hold’em',
    badge: 'BDSOUND',
    badgeClass: 'cat-legendary',
    frameClass: 'card-frame-legendary',
    isLegendary: true,
    subtitle: 'Poker col management',
    route: { view: 'holdem' },
    accentHex: '#F6E29C',
    borderRgba: 'rgba(212, 175, 55, 0.5)',
    glowRgba: 'rgba(212, 175, 55, 0.28)',
    imagePath: 'assets/home/card_holdem.svg',
    wide: true,
    icon: Spade,
  },
];

const WAVE_BARS = [16, 28, 42, 62, 46, 84, 58, 96, 68, 86, 48, 66, 36, 24, 16];

export function HomeView({ onNavigate }: HomeViewProps) {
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
    startHomeMusic();
    return () => stopGameMusic();
  }, []);

  const markFailed = (key: string) => {
    setFailedImages((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  };

  return (
    <div className="stack home-stack" style={{ gap: 12 }}>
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
          <div className="home-hero-row" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="home-hero-logo"><BrandLogo size={38} /></span>
            <div style={{ textAlign: 'left' }}>
              <div className="home-hero-eyebrow">Digital Serenity Processor · BdSanta 2026</div>
              <h1 className="home-hero-title home-hero-title-compact">
                Bentornato, Andrea
              </h1>
            </div>
          </div>

          <p className="home-hero-subtitle home-hero-sub-compact">
            Un passo alla volta, un decibel alla volta.
          </p>

          <div className="home-hero-wave home-hero-wave-compact" style={{ height: 24, margin: '0' }} aria-hidden="true">
            {WAVE_BARS.map((heightPct, i) => (
              <span
                key={i}
                style={{
                  width: 3,
                  height: `${heightPct}%`,
                  borderRadius: 99,
                  background:
                    i >= 5 && i <= 9
                      ? 'linear-gradient(180deg, #F6E29C 0%, #00E6FF 55%, #D4AF37 100%)'
                      : 'linear-gradient(180deg, rgba(0, 230, 255, 0.72), rgba(212, 175, 55, 0.36))',
                  boxShadow:
                    i >= 5 && i <= 9 ? '0 0 8px rgba(0, 230, 255, 0.42)' : 'none',
                }}
              />
            ))}
          </div>

          {trailerAvailable && (
            <button type="button" className="trailer-btn home-trailer-btn" onClick={openTrailer}>
              ▶ Trailer
            </button>
          )}
        </div>
      </section>

      {/* Navigation Grid */}
      <section className="home-tiles-grid" aria-label="Moduli ANDREA DSP">
        {HOME_TILES.map((tile) => {
          const Icon = tile.icon;
          const imgFailed = Boolean(failedImages[tile.id]);

          return (
            <button
              key={tile.id}
              type="button"
              className={`home-tile-card ${tile.frameClass}${tile.wide ? ' home-tile-wide' : ''}`}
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
