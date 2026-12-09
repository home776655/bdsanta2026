import { useState, type ReactNode } from 'react';
import { Activity, ArrowRight, Calculator, Gamepad2, Sliders, Sparkles, Wind } from 'lucide-react';
import type { AppRoute } from '../types';
import { BrandLogo } from '../components/BrandLogo';

export interface HomeViewProps {
  onNavigate: (route: AppRoute) => void;
}

type PillarConfig = {
  id: 'vu' | 'zen' | 'reset';
  title: string;
  badgeClass: 'cat-signal' | 'cat-recovery' | 'cat-system';
  badgeLabel: string;
  description: string;
  imageFile: string;
  accentHex: string;
  iconBg: string;
  iconBorder: string;
  cardClass: string;
  route: AppRoute;
  icon: ReactNode;
};

const WAVE_BARS = [14, 24, 18, 38, 28, 52, 34, 64, 46, 56, 30, 44, 22, 32, 16];

const PILLARS: readonly PillarConfig[] = [
  {
    id: 'vu',
    title: 'VU Meter',
    badgeClass: 'cat-signal',
    badgeLabel: 'Signal Processing',
    description: 'Vocal Unstability Meter live con 60 interventi vocali italiani.',
    imageFile: 'assets/home/card_vu_meter.jpg',
    accentHex: '#00E6FF',
    iconBg: 'rgba(0, 230, 255, 0.14)',
    iconBorder: 'rgba(0, 230, 255, 0.42)',
    cardClass: 'home-pillar-card pillar-vu',
    route: { view: 'vu' },
    icon: <Activity size={18} aria-hidden="true" />,
  },
  {
    id: 'zen',
    title: 'Zen',
    badgeClass: 'cat-recovery',
    badgeLabel: 'Recovery Protocol',
    description: '5 modalità guidate con loto organico, 55 frasi e musica ambient.',
    imageFile: 'assets/home/card_zen.jpg',
    accentHex: '#10B981',
    iconBg: 'rgba(16, 185, 129, 0.14)',
    iconBorder: 'rgba(16, 185, 129, 0.42)',
    cardClass: 'home-pillar-card pillar-zen',
    route: { view: 'zen' },
    icon: <Wind size={18} aria-hidden="true" />,
  },
  {
    id: 'reset',
    title: 'Brain Reset',
    badgeClass: 'cat-system',
    badgeLabel: 'System Control',
    description: '11 giochi interattivi DSP, FPGA, Embedded, Codice, AI e Sci-Fi.',
    imageFile: 'assets/home/card_reset.jpg',
    accentHex: '#A78BFA',
    iconBg: 'rgba(167, 139, 250, 0.15)',
    iconBorder: 'rgba(167, 139, 250, 0.44)',
    cardClass: 'home-pillar-card pillar-reset',
    route: { view: 'reset' },
    icon: <Gamepad2 size={18} aria-hidden="true" />,
  },
];

function PillarFallbackArt({
  id,
  accentHex,
}: {
  id: PillarConfig['id'];
  accentHex: string;
}) {
  return (
    <div
      aria-hidden="true"
      style={{
        width: '100%',
        height: '100%',
        background: `radial-gradient(circle at 50% 26%, ${accentHex}29, transparent 60%), linear-gradient(165deg, #172434 0%, #0B1220 100%)`,
      }}
    >
      <svg
        viewBox="0 0 320 220"
        width="100%"
        height="100%"
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <linearGradient id={`fb-grad-${id}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={accentHex} stopOpacity="0.45" />
            <stop offset="100%" stopColor="#D4AF37" stopOpacity="0.25" />
          </linearGradient>
        </defs>
        <circle
          cx="160"
          cy="76"
          r="56"
          fill="none"
          stroke={`url(#fb-grad-${id})`}
          strokeWidth="1.2"
        />
        <circle
          cx="160"
          cy="76"
          r="38"
          fill="none"
          stroke="#D4AF37"
          strokeOpacity="0.28"
          strokeWidth="1"
          strokeDasharray="3 4"
        />
        {id === 'vu' && (
          <path
            d="M 48 84 Q 88 42 120 84 T 192 78 T 272 84"
            fill="none"
            stroke={accentHex}
            strokeOpacity="0.65"
            strokeWidth="2"
          />
        )}
        {id === 'zen' && (
          <>
            <ellipse
              cx="160"
              cy="76"
              rx="22"
              ry="44"
              fill="none"
              stroke={accentHex}
              strokeOpacity="0.52"
              strokeWidth="1.4"
            />
            <ellipse
              cx="160"
              cy="76"
              rx="44"
              ry="22"
              fill="none"
              stroke="#D4AF37"
              strokeOpacity="0.38"
              strokeWidth="1.1"
            />
          </>
        )}
        {id === 'reset' && (
          <polygon
            points="160,34 196,55 196,97 160,118 124,97 124,55"
            fill="none"
            stroke={accentHex}
            strokeOpacity="0.58"
            strokeWidth="1.5"
          />
        )}
      </svg>
    </div>
  );
}

export function HomeView({ onNavigate }: HomeViewProps) {
  const baseUrl = import.meta.env.BASE_URL;
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const markFailed = (key: string) => {
    setFailedImages((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  };

  return (
    <div className="stack" style={{ gap: 14 }}>
      {/* Cinematic Hero Section — ANDREA DSP™ Welcome */}
      <section className="home-hero">
        <div className="home-hero-bg" aria-hidden="true">
          {!failedImages.hero && (
            <img
              src={`${baseUrl}assets/home/hero_dsp_bg.jpg`}
              alt=""
              className="home-hero-img"
              onError={() => markFailed('hero')}
            />
          )}
        </div>
        <div className="home-hero-scrim" aria-hidden="true" />

        <div className="home-hero-content">
          <BrandLogo size={64} />

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span className="home-hero-eyebrow">
              Digital Serenity Processor · BdSanta 2026
            </span>
            <h2 className="home-hero-title">Bentornato, Andrea</h2>
            <p className="home-hero-subtitle">
              Pronto a processare il segnale? Un passo alla volta, un decibel alla volta.
            </p>
          </div>

          {/* Discreet illuminated waveform signature */}
          <div className="home-hero-wave" aria-hidden="true">
            {WAVE_BARS.map((h, i) => (
              <span
                key={i}
                style={{
                  width: 3,
                  height: Math.round(h * 0.62),
                  borderRadius: 999,
                  background:
                    i === 7
                      ? 'linear-gradient(180deg, #E2E8F0, #00E6FF)'
                      : i % 3 === 0
                        ? 'linear-gradient(180deg, #D4AF37, rgba(212, 175, 55, 0.25))'
                        : 'linear-gradient(180deg, #00E6FF, rgba(0, 230, 255, 0.2))',
                  boxShadow:
                    i >= 5 && i <= 9 ? '0 0 10px rgba(0, 230, 255, 0.45)' : 'none',
                  opacity: 0.9,
                }}
              />
            ))}
          </div>

          {/* Primary CTA Pills */}
          <div className="home-hero-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onNavigate({ view: 'vu' })}
            >
              <Activity size={17} aria-hidden="true" />
              <span>Avvia VU Meter</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => onNavigate({ view: 'zen', session: 'emergency-cooling' })}
            >
              <Wind size={17} aria-hidden="true" />
              <span>Cooling 90s</span>
            </button>
          </div>
        </div>
      </section>

      {/* 3 Core Illustrated Pillars (3 columns on desktop, vertical on mobile) */}
      <section className="home-pillars-grid" aria-label="Moduli principali">
        {PILLARS.map((pillar) => {
          const isFailed = Boolean(failedImages[pillar.id]);
          return (
            <button
              key={pillar.id}
              type="button"
              className={pillar.cardClass}
              onClick={() => onNavigate(pillar.route)}
            >
              <div className="home-pillar-media">
                {!isFailed ? (
                  <img
                    src={`${baseUrl}${pillar.imageFile}`}
                    alt={pillar.title}
                    loading="lazy"
                    onError={() => markFailed(pillar.id)}
                  />
                ) : (
                  <PillarFallbackArt id={pillar.id} accentHex={pillar.accentHex} />
                )}
              </div>

              <div className="home-pillar-scrim" aria-hidden="true" />

              <div className="home-pillar-body">
                <div className="home-pillar-top">
                  <span className={pillar.badgeClass}>{pillar.badgeLabel}</span>
                  <div
                    className="home-pillar-icon"
                    style={{
                      background: pillar.iconBg,
                      border: `1px solid ${pillar.iconBorder}`,
                      color: pillar.accentHex,
                    }}
                  >
                    {pillar.icon}
                  </div>
                </div>

                <div className="home-pillar-bottom">
                  <div className="home-pillar-head">
                    <h3 className="home-pillar-title">{pillar.title}</h3>
                    <ArrowRight
                      size={18}
                      color={pillar.accentHex}
                      style={{ flexShrink: 0 }}
                      aria-hidden="true"
                    />
                  </div>
                  <p className="home-pillar-desc">{pillar.description}</p>
                </div>
              </div>
            </button>
          );
        })}
      </section>

      {/* Legendary Flagship Shortcut — Double Champagne Gold Frame */}
      <button
        type="button"
        className="home-legendary-card"
        onClick={() => onNavigate({ view: 'reset', game: 'gargantua' })}
      >
        <div className="home-legendary-inner">
          {!failedImages.gargantua && (
            <img
              src={`${baseUrl}assets/games/gargantua.jpg`}
              alt="Gargantua: No Time for Hollywood"
              loading="lazy"
              onError={() => markFailed('gargantua')}
            />
          )}
          <div className="home-legendary-glow" aria-hidden="true" />
          <div className="home-legendary-content">
            <div style={{ minWidth: 0 }}>
              <span
                className="badge cat-legendary"
                style={{ marginBottom: 6, display: 'inline-flex', alignItems: 'center', gap: 4 }}
              >
                <Sparkles size={11} aria-hidden="true" />
                <span>LEGENDARY · IN EVIDENZA</span>
              </span>
              <div
                style={{
                  color: '#F8FAFC',
                  fontWeight: 800,
                  fontSize: '1.02rem',
                  letterSpacing: '0.01em',
                  textShadow: '0 2px 10px rgba(2, 6, 14, 0.9)',
                }}
              >
                Gargantua: No Time for Hollywood
              </div>
              <div
                style={{
                  marginTop: 2,
                  color: '#CBD5E1',
                  fontSize: '0.78rem',
                  textShadow: '0 1px 8px rgba(2, 6, 14, 0.9)',
                }}
              >
                Simulatore di docking orbitale attorno all&apos;orizzonte degli eventi
              </div>
            </div>
            <ArrowRight size={19} color="#F6E29C" style={{ flexShrink: 0 }} aria-hidden="true" />
          </div>
        </div>
      </button>

      {/* BDSOUND SIGNATURE PLUGINS */}
      <section aria-label="BDsound Signature Plugins" style={{ display: 'grid', gap: 12 }}>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 3,
            padding: '4px 2px 0',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span
              className="mono"
              style={{
                fontSize: '0.7rem',
                fontWeight: 800,
                letterSpacing: '0.16em',
                textTransform: 'uppercase',
                color: '#D4AF37',
              }}
            >
              BDSOUND SIGNATURE PLUGINS
            </span>
            <span
              aria-hidden="true"
              style={{
                flex: 1,
                height: 1,
                background:
                  'linear-gradient(90deg, rgba(212, 175, 55, 0.45), rgba(0, 230, 255, 0.14), transparent)',
              }}
            />
          </div>
          <p
            style={{
              margin: 0,
              fontSize: '0.78rem',
              color: '#94A3B8',
              fontStyle: 'italic',
            }}
          >
            Proprietary engineering technologies. Internally validated. Occasionally useful.
          </p>
        </div>

        <div className="home-signature-grid">
          {/* Plugin 01 — Smorza Usei Compressor */}
          <button
            type="button"
            className="home-pillar-card"
            onClick={() => onNavigate({ view: 'smorza' })}
            style={{
              borderColor: 'rgba(212, 175, 55, 0.36)',
              boxShadow:
                '0 14px 32px rgba(2, 6, 14, 0.56), inset 0 1px 0 rgba(246, 226, 156, 0.14)',
            }}
          >
            <div className="home-pillar-inner" style={{ minHeight: 196 }}>
              <div className="home-pillar-bg" aria-hidden="true">
                {!failedImages['sig-smorza'] && (
                  <img
                    src={`${baseUrl}assets/home/card_smorza_usei.jpg`}
                    alt=""
                    loading="lazy"
                    onError={() => markFailed('sig-smorza')}
                  />
                )}
              </div>
              <div
                className="home-pillar-overlay"
                aria-hidden="true"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(11,18,32,0.22) 0%, rgba(11,18,32,0.58) 52%, rgba(11,18,32,0.94) 100%)',
                }}
              />
              <div
                className="home-pillar-rim"
                aria-hidden="true"
                style={{ boxShadow: 'inset 0 0 0 1px rgba(212, 175, 55, 0.28)' }}
              />
              <div className="home-pillar-content">
                <div className="home-pillar-top">
                  <span
                    className="home-pillar-icon"
                    style={{
                      background: 'rgba(212, 175, 55, 0.16)',
                      border: '1px solid rgba(212, 175, 55, 0.45)',
                      color: '#F6E29C',
                      boxShadow: '0 0 18px rgba(212, 175, 55, 0.24)',
                    }}
                  >
                    <Sliders size={18} strokeWidth={2} aria-hidden="true" />
                  </span>
                  <span className="badge cat-legendary">PLUGIN 01 · VST</span>
                </div>
                <div className="home-pillar-bottom">
                  <div className="home-pillar-title-row">
                    <h3 className="home-pillar-title">Smorza Usei Compressor™</h3>
                    <ArrowRight size={18} color="#F6E29C" style={{ flexShrink: 0 }} aria-hidden="true" />
                  </div>
                  <p className="home-pillar-desc">
                    Advanced Enthusiasm Dynamics Processor · Because every great idea needs a reality check.
                  </p>
                </div>
              </div>
            </div>
          </button>

          {/* Plugin 02 — BDsound Time Estimator */}
          <button
            type="button"
            className="home-pillar-card"
            onClick={() => onNavigate({ view: 'estimator' })}
            style={{
              borderColor: 'rgba(0, 230, 255, 0.34)',
              boxShadow:
                '0 14px 32px rgba(2, 6, 14, 0.56), inset 0 1px 0 rgba(0, 230, 255, 0.14)',
            }}
          >
            <div className="home-pillar-inner" style={{ minHeight: 196 }}>
              <div className="home-pillar-bg" aria-hidden="true">
                {!failedImages['sig-estimator'] && (
                  <img
                    src={`${baseUrl}assets/home/card_time_estimator.jpg`}
                    alt=""
                    loading="lazy"
                    onError={() => markFailed('sig-estimator')}
                  />
                )}
              </div>
              <div
                className="home-pillar-overlay"
                aria-hidden="true"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(11,18,32,0.22) 0%, rgba(11,18,32,0.58) 52%, rgba(11,18,32,0.94) 100%)',
                }}
              />
              <div
                className="home-pillar-rim"
                aria-hidden="true"
                style={{ boxShadow: 'inset 0 0 0 1px rgba(0, 230, 255, 0.28)' }}
              />
              <div className="home-pillar-content">
                <div className="home-pillar-top">
                  <span
                    className="home-pillar-icon"
                    style={{
                      background: 'rgba(0, 230, 255, 0.14)',
                      border: '1px solid rgba(0, 230, 255, 0.42)',
                      color: '#00E6FF',
                      boxShadow: '0 0 18px rgba(0, 230, 255, 0.24)',
                    }}
                  >
                    <Calculator size={18} strokeWidth={2} aria-hidden="true" />
                  </span>
                  <span className="badge cat-signal">PLUGIN 02 · ENGINE</span>
                </div>
                <div className="home-pillar-bottom">
                  <div className="home-pillar-title-row">
                    <h3 className="home-pillar-title">BDsound Time Estimator™</h3>
                    <ArrowRight size={18} color="#00E6FF" style={{ flexShrink: 0 }} aria-hidden="true" />
                  </div>
                  <p className="home-pillar-desc">
                    Universal Engineering Estimation Engine · 5 minuti o 2 settimane. Confidence: 100%.
                  </p>
                </div>
              </div>
            </div>
          </button>
        </div>
      </section>

      <p
        className="mono"
        style={{
          margin: '2px 0 6px',
          textAlign: 'center',
          fontSize: '0.7rem',
          color: '#64748B',
        }}
      >
        100% locale · Zero server · Offline PWA · ANDREA DSP™ BdSanta 2026
      </p>
    </div>
  );
}
