import { useState } from 'react';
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

export interface HomeViewProps {
  onNavigate: (route: AppRoute) => void;
}

type HomeTile = {
  id: string;
  title: string;
  badge: string;
  badgeClass: string;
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
    subtitle: 'Vocal meter live · 60 voci',
    route: { view: 'vu' },
    accentHex: '#00E6FF',
    borderRgba: 'rgba(0, 230, 255, 0.34)',
    glowRgba: 'rgba(0, 230, 255, 0.22)',
    imagePath: 'assets/home/card_vu_meter.jpg',
    icon: Activity,
  },
  {
    id: 'zen',
    title: 'Zen',
    badge: 'RECOVERY',
    badgeClass: 'cat-recovery',
    subtitle: '5 modalità · musica & voci',
    route: { view: 'zen' },
    accentHex: '#10B981',
    borderRgba: 'rgba(16, 185, 129, 0.34)',
    glowRgba: 'rgba(16, 185, 129, 0.22)',
    imagePath: 'assets/home/card_zen.jpg',
    icon: Wind,
  },
  {
    id: 'reset',
    title: 'Brain Reset',
    badge: 'SYSTEM',
    badgeClass: 'cat-system',
    subtitle: '11 giochi DSP, HW & AI',
    route: { view: 'reset' },
    accentHex: '#A78BFA',
    borderRgba: 'rgba(167, 139, 250, 0.34)',
    glowRgba: 'rgba(167, 139, 250, 0.22)',
    imagePath: 'assets/home/card_reset.jpg',
    icon: Gamepad2,
  },
  {
    id: 'gargantua',
    title: 'Gargantua 3D',
    badge: 'LEGENDARY',
    badgeClass: 'cat-legendary',
    subtitle: '4 missioni Interstellar 3D',
    route: { view: 'reset', game: 'gargantua' },
    accentHex: '#F6E29C',
    borderRgba: 'rgba(212, 175, 55, 0.48)',
    glowRgba: 'rgba(212, 175, 55, 0.26)',
    imagePath: 'assets/games/gargantua.jpg',
    icon: Sparkles,
  },
  {
    id: 'smorza',
    title: 'Smorza Usei',
    badge: 'BDSOUND',
    badgeClass: 'cat-legendary',
    subtitle: 'Runner anti-hype · CEO Bypass',
    route: { view: 'smorza' },
    accentHex: '#F59E0B',
    borderRgba: 'rgba(245, 158, 11, 0.42)',
    glowRgba: 'rgba(245, 158, 11, 0.24)',
    imagePath: 'assets/home/card_smorza_usei.jpg',
    objectPosition: 'center 25%',
    icon: Bird,
  },
  {
    id: 'estimator',
    title: 'BdSound Estimator',
    badge: 'BDSOUND',
    badgeClass: 'cat-signal',
    subtitle: 'Dadi 3D · sempre 2 settimane',
    route: { view: 'estimator' },
    accentHex: '#00E6FF',
    borderRgba: 'rgba(0, 230, 255, 0.38)',
    glowRgba: 'rgba(0, 230, 255, 0.24)',
    imagePath: 'assets/home/card_time_estimator.jpg',
    icon: Dices,
  },
];

const WAVE_BARS = [16, 28, 42, 62, 46, 84, 58, 96, 68, 86, 48, 66, 36, 24, 16];

export function HomeView({ onNavigate }: HomeViewProps) {
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const baseUrl = import.meta.env.BASE_URL;

  const markFailed = (key: string) => {
    setFailedImages((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  };

  return (
    <div className="stack" style={{ gap: 12 }}>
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
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <BrandLogo size={38} />
            <div style={{ textAlign: 'left' }}>
              <div className="home-hero-eyebrow">Digital Serenity Processor · BdSanta 2026</div>
              <h1 className="home-hero-title" style={{ fontSize: '1.26rem', marginTop: 1 }}>
                Bentornato, Andrea
              </h1>
            </div>
          </div>

          <p className="home-hero-subtitle" style={{ fontSize: '0.8rem' }}>
            Un passo alla volta, un decibel alla volta.
          </p>

          <div className="home-hero-wave" style={{ height: 24, margin: '0' }} aria-hidden="true">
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
        </div>
      </section>

      {/* Uniform 6-Tile Navigation Grid */}
      <section className="home-tiles-grid" aria-label="Moduli ANDREA DSP">
        {HOME_TILES.map((tile) => {
          const Icon = tile.icon;
          const imgFailed = Boolean(failedImages[tile.id]);

          return (
            <button
              key={tile.id}
              type="button"
              className="home-tile-card"
              onClick={() => onNavigate(tile.route)}
              style={{
                borderColor: tile.borderRgba,
                boxShadow: `0 10px 26px rgba(2, 6, 14, 0.54), inset 0 1px 0 rgba(226, 232, 240, 0.1)`,
              }}
            >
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
                      background: `color-mix(in srgb, ${tile.accentHex} 16%, rgba(11, 18, 32, 0.72))`,
                      border: `1px solid ${tile.borderRgba}`,
                      color: tile.accentHex,
                      boxShadow: `0 0 14px ${tile.glowRgba}`,
                    }}
                  >
                    <Icon size={15} strokeWidth={2} aria-hidden="true" />
                  </span>
                  <span className={`badge ${tile.badgeClass}`} style={{ fontSize: '0.58rem', padding: '2px 7px' }}>
                    {tile.badge}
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
                  <p className="home-tile-sub">{tile.subtitle}</p>
                </div>
              </div>
            </button>
          );
        })}
      </section>

      <p
        className="mono"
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
