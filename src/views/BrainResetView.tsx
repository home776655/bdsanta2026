import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowLeft, ChevronRight, Cpu, Orbit, Radio, Sparkles, Terminal } from 'lucide-react';
import { BugInvadersGame } from '../games/code/BugInvadersGame';
import { PromptArkanoidGame } from '../games/code/PromptArkanoidGame';
import { AsrcSurferGame } from '../games/dsp/AsrcSurferGame';
import { BeamformerDefenderGame } from '../games/dsp/BeamformerDefenderGame';
import { NotchHunterGame } from '../games/dsp/NotchHunterGame';
import { PhaseLockGame } from '../games/dsp/PhaseLockGame';
import { HexCalmGame } from '../games/hw/HexCalmGame';
import { MemoryStackGame } from '../games/hw/MemoryStackGame';
import { OscilloscopeFlappyGame } from '../games/hw/OscilloscopeFlappyGame';
import { PcbDashGame } from '../games/hw/PcbDashGame';

const GargantuaLabGame = lazy(() => import('../games/GargantuaLabGame'));

export interface BrainResetViewProps {
  initialGameId?: string;
  onGameChange?: (gameId?: string) => void;
}

type CategoryFilter = 'all' | 'dsp' | 'hw' | 'code';
type GameCategory = 'dsp' | 'hw' | 'code' | 'flagship';

type GameId =
  | 'gargantua'
  | 'phase-lock'
  | 'notch-hunter'
  | 'asrc-surfer'
  | 'beamformer-defender'
  | 'hex-calm'
  | 'pcb-dash'
  | 'memory-stack'
  | 'osc-flappy'
  | 'bug-invaders'
  | 'prompt-arkanoid';

interface GameCatalogItem {
  id: Exclude<GameId, 'gargantua'>;
  title: string;
  category: Exclude<GameCategory, 'flagship'>;
  categoryLabel: string;
  description: string;
}

const ARCADE_GAMES: readonly GameCatalogItem[] = [
  {
    id: 'phase-lock',
    title: 'Phase Lock',
    category: 'dsp',
    categoryLabel: 'Signal Processing',
    description: 'Riallinea fase, ampiezza, frequenza e armoniche con joypad 8-way',
  },
  {
    id: 'notch-hunter',
    title: 'Notch Hunter',
    category: 'dsp',
    categoryLabel: 'Signal Processing',
    description: 'Trova ed elimina i picchi risonanti su spettro FFT ottico',
  },
  {
    id: 'asrc-surfer',
    title: 'ASRC Buffer Surfer',
    category: 'dsp',
    categoryLabel: 'Signal Processing',
    description: 'Pilota l’hydrofoil sul FIFO con Stimatore Drift e LOCK',
  },
  {
    id: 'beamformer-defender',
    title: 'Beamformer Defender',
    category: 'dsp',
    categoryLabel: 'Signal Processing',
    description: 'Ruota il lobo polare a 360°: cattura VOX e annulla EMI',
  },
  {
    id: 'hex-calm',
    title: 'HexCalm 8-Bit',
    category: 'hw',
    categoryLabel: 'System Control',
    description: 'Raggiungi 0xBD, 0xCA, 0xA1, 0x42 su registro ottico a 8 LED',
  },
  {
    id: 'pcb-dash',
    title: 'PCB Trace Dash',
    category: 'hw',
    categoryLabel: 'System Control',
    description: 'Guida l’impulso clock su PCB ENIG 24k tra R_s, C_dec ed EMI',
  },
  {
    id: 'memory-stack',
    title: 'Memory Stack',
    category: 'hw',
    categoryLabel: 'System Control',
    description: 'Allinea moduli SRAM/DMA 3D su wafer chamber senza overflow',
  },
  {
    id: 'osc-flappy',
    title: 'Oscilloscope Flappy',
    category: 'hw',
    categoryLabel: 'System Control',
    description: 'Pilota il fascio cyan tra elettrodi +VDD / -VDD su CRT',
  },
  {
    id: 'bug-invaders',
    title: 'Bug Invaders',
    category: 'code',
    categoryLabel: 'Recovery Protocol',
    description: '5 livelli: NullPtr, RaceCond, MemLeak, Heisenbug & Monolith',
  },
  {
    id: 'prompt-arkanoid',
    title: 'Prompt Arkanoid',
    category: 'code',
    categoryLabel: 'Recovery Protocol',
    description: '5 schemi prismatici con RAG, Multi-Agent, Laser & Fine-Tune',
  },
];

const VALID_GAME_IDS = new Set<string>(['gargantua', ...ARCADE_GAMES.map((g) => g.id)]);

function resolveGameId(raw?: string): GameId | null {
  if (!raw) {
    return null;
  }
  const normalized = raw.trim().toLowerCase();
  if (VALID_GAME_IDS.has(normalized)) {
    return normalized as GameId;
  }
  return null;
}

function getCategoryBadgeClass(cat: GameCategory): string {
  switch (cat) {
    case 'flagship':
      return 'cat-legendary';
    case 'dsp':
      return 'cat-signal';
    case 'hw':
      return 'cat-system';
    case 'code':
      return 'cat-recovery';
  }
}

function getCategoryFrameClass(cat: GameCategory): string {
  switch (cat) {
    case 'flagship':
      return 'card-frame-legendary';
    case 'dsp':
      return 'card-frame-signal';
    case 'hw':
      return 'card-frame-system';
    case 'code':
      return 'card-frame-recovery';
  }
}

function getCategoryAccentColor(cat: GameCategory): string {
  switch (cat) {
    case 'flagship':
      return '#D4AF37';
    case 'dsp':
      return '#00E6FF';
    case 'hw':
      return '#A78BFA';
    case 'code':
      return '#10B981';
  }
}

function renderGameIcon(cat: GameCategory): ReactNode {
  switch (cat) {
    case 'flagship':
      return <Orbit size={13} />;
    case 'dsp':
      return <Radio size={13} />;
    case 'hw':
      return <Cpu size={13} />;
    case 'code':
      return <Terminal size={13} />;
  }
}

function renderGameComponent(gameId: GameId): ReactNode {
  switch (gameId) {
    case 'gargantua':
      return (
        <Suspense
          fallback={
            <div
              className="panel"
              style={{
                minHeight: 340,
                display: 'grid',
                placeItems: 'center',
                textAlign: 'center',
                border: '1px solid rgba(212, 175, 55, 0.36)',
                background: 'linear-gradient(160deg, #101A2B 0%, #070C17 100%)',
              }}
            >
              <div className="stack" style={{ alignItems: 'center', gap: 10 }}>
                <Orbit size={32} color="#D4AF37" />
                <strong style={{ color: '#F6E29C', fontSize: '0.92rem' }}>
                  Inizializzazione motore 3D Gargantua…
                </strong>
                <span className="muted" style={{ fontSize: '0.76rem' }}>
                  Caricamento shader WebGL e fisica relativistica
                </span>
              </div>
            </div>
          }
        >
          <GargantuaLabGame />
        </Suspense>
      );
    case 'phase-lock':
      return <PhaseLockGame />;
    case 'notch-hunter':
      return <NotchHunterGame />;
    case 'asrc-surfer':
      return <AsrcSurferGame />;
    case 'beamformer-defender':
      return <BeamformerDefenderGame />;
    case 'hex-calm':
      return <HexCalmGame />;
    case 'pcb-dash':
      return <PcbDashGame />;
    case 'memory-stack':
      return <MemoryStackGame />;
    case 'osc-flappy':
      return <OscilloscopeFlappyGame />;
    case 'bug-invaders':
      return <BugInvadersGame />;
    case 'prompt-arkanoid':
      return <PromptArkanoidGame />;
  }
}

function getGameCoverUrl(gameId: GameId): string {
  return `${import.meta.env.BASE_URL}assets/games/${gameId}.jpg`;
}

export function BrainResetView({ initialGameId, onGameChange }: BrainResetViewProps) {
  const lastInitialRef = useRef<string | undefined>(initialGameId);
  const [activeGame, setActiveGame] = useState<GameId | null>(() =>
    resolveGameId(initialGameId),
  );
  const [filter, setFilter] = useState<CategoryFilter>('all');
  const [failedCovers, setFailedCovers] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (initialGameId !== lastInitialRef.current) {
      lastInitialRef.current = initialGameId;
      setActiveGame(resolveGameId(initialGameId));
    }
  }, [initialGameId]);

  const selectGame = (gameId: GameId | null) => {
    setActiveGame(gameId);
    onGameChange?.(gameId ?? undefined);
  };

  const handleCoverError = useCallback((gameId: GameId) => {
    setFailedCovers((prev) => (prev[gameId] ? prev : { ...prev, [gameId]: true }));
  }, []);

  const filteredGames = useMemo(() => {
    if (filter === 'all') {
      return ARCADE_GAMES;
    }
    return ARCADE_GAMES.filter((g) => g.category === filter);
  }, [filter]);

  const activeMeta = useMemo(() => {
    if (!activeGame) {
      return null;
    }
    if (activeGame === 'gargantua') {
      return {
        title: 'GARGANTUA: No Time for Hollywood',
        category: 'flagship' as GameCategory,
        categoryLabel: 'LEGENDARY',
      };
    }
    const found = ARCADE_GAMES.find((g) => g.id === activeGame);
    if (!found) {
      return null;
    }
    return {
      title: found.title,
      category: found.category as GameCategory,
      categoryLabel: found.categoryLabel,
    };
  }, [activeGame]);

  if (activeGame && activeMeta) {
    return (
      <div className="stack">
        <div
          className="panel row-between"
          style={{
            padding: '10px 12px',
            borderRadius: 'var(--radius-md)',
            borderColor: 'rgba(212, 175, 55, 0.45)',
          }}
        >
          <button
            type="button"
            className="btn btn-secondary"
            style={{ minHeight: 40, padding: '6px 12px' }}
            onClick={() => selectGame(null)}
          >
            <ArrowLeft size={16} />
            <span>Giochi</span>
          </button>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              minWidth: 0,
              flexWrap: 'wrap',
              justifyContent: 'flex-end',
            }}
          >
            <strong style={{ fontSize: '0.96rem', color: '#E2E8F0' }}>{activeMeta.title}</strong>
            <span className={getCategoryBadgeClass(activeMeta.category)}>
              {renderGameIcon(activeMeta.category)}
              <span>{activeMeta.categoryLabel}</span>
            </span>
          </div>
        </div>

        <div className="game-stage">{renderGameComponent(activeGame)}</div>
      </div>
    );
  }

  return (
    <div className="stack">
      <section className="panel stack">
        <div className="panel-header" style={{ marginBottom: 0 }}>
          <div>
            <h2 className="panel-title">Brain Reset · 11 Moduli Arcade &amp; Lab</h2>
            <p className="panel-subtitle">
              1 Flagship Interstellar + 10 Arcade su Signal Processing, System Control e Recovery
            </p>
          </div>
          <span
            className="badge badge-cyan"
            style={{
              borderColor: 'rgba(212, 175, 55, 0.55)',
              color: '#F6E29C',
              background: 'rgba(212, 175, 55, 0.14)',
            }}
          >
            <Sparkles size={14} />
            <span>Touch + Joypad</span>
          </span>
        </div>

        {/* Flagship Banner with 16:9 Cover + Legendary Double-Bevel Frame */}
        <button
          type="button"
          className="game-flagship-card card-frame-legendary"
          onClick={() => selectGame('gargantua')}
        >
          <div className="card-frame-inner">
            <div
              style={{
                position: 'relative',
                width: '100%',
                aspectRatio: '16 / 9',
                background:
                  'radial-gradient(circle at 70% 35%, rgba(212, 175, 55, 0.25), transparent 55%), radial-gradient(circle at 25% 75%, rgba(0, 230, 255, 0.22), transparent 55%), #17130B',
                overflow: 'hidden',
                borderBottom: '1px solid rgba(246, 226, 156, 0.28)',
              }}
            >
              {!failedCovers['gargantua'] ? (
                <img
                  src={getGameCoverUrl('gargantua')}
                  alt="GARGANTUA: No Time for Hollywood"
                  loading="lazy"
                  onError={() => handleCoverError('gargantua')}
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    display: 'block',
                  }}
                />
              ) : (
                <div
                  style={{
                    width: '100%',
                    height: '100%',
                    display: 'grid',
                    placeItems: 'center',
                    color: '#D4AF37',
                  }}
                >
                  <Orbit size={42} />
                </div>
              )}
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  inset: 0,
                  background:
                    'linear-gradient(180deg, rgba(17, 13, 8, 0.16) 0%, rgba(17, 13, 8, 0.86) 100%)',
                }}
              />
              <div
                className="row-between"
                style={{
                  position: 'absolute',
                  top: 10,
                  left: 10,
                  right: 10,
                }}
              >
                <span className="cat-legendary">
                  <Orbit size={13} />
                  <span>★★★★★ LEGENDARY</span>
                </span>
                <ChevronRight size={18} style={{ color: '#F6E29C' }} />
              </div>
            </div>

            <div
              style={{
                padding: '11px 14px 12px',
                textAlign: 'left',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div
                className="collector-title"
                style={{ fontSize: '1.02rem', color: '#FFF6D6' }}
              >
                GARGANTUA: No Time for Hollywood
              </div>
              <hr className="collector-divider" />
              <p className="collector-tagline" style={{ fontSize: '0.8rem' }}>
                Cockpit Docking, Miller Escape, Mann Turret &amp; Black Hole Slingshot
              </p>
              <div className="collector-footer">
                <span>ANDREA DSP™ · 01/11</span>
                <span className="collector-stars" aria-label="5 stelle Legendary">
                  ★★★★★
                </span>
              </div>
            </div>
          </div>
        </button>

        {/* Category Filters */}
        <div className="row" role="tablist" aria-label="Filtra giochi per categoria">
          {(
            [
              { id: 'all', label: 'Tutti (10)' },
              { id: 'dsp', label: 'Signal (4)' },
              { id: 'hw', label: 'System (4)' },
              { id: 'code', label: 'Recovery (2)' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              className={filter === tab.id ? 'chip chip-active' : 'chip'}
              style={{ minHeight: 40, padding: '6px 12px', fontSize: '0.8rem' }}
              onClick={() => setFilter(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* 2-Column Symmetric Arcade Grid (2x5) with Metallic Collector Frames */}
        <div className="game-grid-2">
          {filteredGames.map((game) => {
            const catClass = getCategoryBadgeClass(game.category);
            const frameClass = getCategoryFrameClass(game.category);
            const fallbackColor = getCategoryAccentColor(game.category);
            const hasCoverError = Boolean(failedCovers[game.id]);
            const canonicalIndex = ARCADE_GAMES.findIndex((g) => g.id === game.id);
            const serialNumber = String(canonicalIndex + 2).padStart(2, '0');

            return (
              <button
                key={game.id}
                type="button"
                className={`game-card ${frameClass}`}
                onClick={() => selectGame(game.id)}
              >
                <div className="card-frame-inner">
                  <div
                    style={{
                      position: 'relative',
                      width: '100%',
                      aspectRatio: '16 / 9',
                      background:
                        'radial-gradient(circle at 75% 25%, rgba(0, 230, 255, 0.16), transparent 60%), linear-gradient(145deg, #2C3E50, #0B1220)',
                      overflow: 'hidden',
                      borderBottom: '1px solid rgba(226, 232, 240, 0.12)',
                      flexShrink: 0,
                    }}
                  >
                    {!hasCoverError ? (
                      <img
                        src={getGameCoverUrl(game.id)}
                        alt={game.title}
                        loading="lazy"
                        onError={() => handleCoverError(game.id)}
                        style={{
                          width: '100%',
                          height: '100%',
                          objectFit: 'cover',
                          display: 'block',
                        }}
                      />
                    ) : (
                      <div
                        style={{
                          width: '100%',
                          height: '100%',
                          display: 'grid',
                          placeItems: 'center',
                          color: fallbackColor,
                        }}
                      >
                        {renderGameIcon(game.category)}
                      </div>
                    )}
                    <div
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        inset: 0,
                        background:
                          'linear-gradient(180deg, rgba(11, 18, 32, 0.08) 0%, rgba(11, 18, 32, 0.72) 100%)',
                      }}
                    />
                    <span
                      className={catClass}
                      style={{
                        position: 'absolute',
                        top: 6,
                        left: 6,
                        fontSize: '0.58rem',
                        padding: '2px 7px',
                      }}
                    >
                      {renderGameIcon(game.category)}
                      <span>{game.categoryLabel}</span>
                    </span>
                  </div>

                  <div
                    style={{
                      padding: '8px 10px 9px',
                      textAlign: 'left',
                      width: '100%',
                      flex: 1,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 5,
                    }}
                  >
                    <div
                      className="collector-title"
                      style={{
                        fontSize: '0.82rem',
                        lineHeight: 1.24,
                      }}
                    >
                      {game.title}
                    </div>
                    <hr className="collector-divider" />
                    <p
                      className="collector-tagline"
                      style={{
                        fontSize: '0.71rem',
                        lineHeight: 1.34,
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                      }}
                    >
                      {game.description}
                    </p>
                    <div className="collector-footer">
                      <span>ANDREA DSP™ · {serialNumber}/11</span>
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
