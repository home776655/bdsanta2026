import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  FlaskConical,
  Maximize2,
  Mic,
  Minimize2,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react';
import { AudioBar } from '../components/AudioBar';
import { LevelBadge } from '../components/LevelBadge';
import { RotaryKnob } from '../components/RotaryKnob';
import { VuMeterCanvas } from '../components/VuMeterCanvas';
import vuPhrasesData from '../data/vuPhrases.json';
import { DB_FLOOR, DEFAULT_AGC_CONFIG } from '../dsp/agcEngine';
import { useAudioCue } from '../hooks/useAudioCue';
import { useMicrophoneAgc } from '../hooks/useMicrophoneAgc';
import type { AppRoute, EscalationLevel, VuPhrase } from '../types';
import { pickWithoutRecentRepeat } from '../utils/antiRepeat';

const ENABLE_SIM_MODE = true;
const HISTORY_MAX_POINTS = 120;
const HISTORY_INTERVAL_MS = 125;

export interface VuMeterViewProps {
  onNavigate: (route: AppRoute) => void;
}

type VuBand = 'warn' | 'clip' | 'red';

const VU_PHRASES = vuPhrasesData as VuPhrase[];

const ESCALATION_SEGMENTS: ReadonlyArray<{
  level: EscalationLevel;
  code: string;
  name: string;
  color: string;
  bgSoft: string;
  glow: string;
}> = [
  {
    level: 1,
    code: 'L1',
    name: 'Nominal',
    color: '#10B981',
    bgSoft: 'rgba(16, 185, 129, 0.16)',
    glow: 'rgba(16, 185, 129, 0.45)',
  },
  {
    level: 2,
    code: 'L2',
    name: '+3 dB',
    color: '#84CC16',
    bgSoft: 'rgba(132, 204, 22, 0.16)',
    glow: 'rgba(132, 204, 22, 0.44)',
  },
  {
    level: 3,
    code: 'L3',
    name: 'Warning',
    color: '#D4AF37',
    bgSoft: 'rgba(212, 175, 55, 0.18)',
    glow: 'rgba(212, 175, 55, 0.48)',
  },
  {
    level: 4,
    code: 'L4',
    name: 'Clipping',
    color: '#F97316',
    bgSoft: 'rgba(249, 115, 22, 0.18)',
    glow: 'rgba(249, 115, 22, 0.5)',
  },
  {
    level: 5,
    code: 'L5',
    name: 'Limiter',
    color: '#EF4444',
    bgSoft: 'rgba(239, 68, 68, 0.2)',
    glow: 'rgba(239, 68, 68, 0.56)',
  },
];

function mapLevelToBand(level: number): VuBand {
  if (level >= 5) {
    return 'red';
  }
  if (level === 4) {
    return 'clip';
  }
  return 'warn';
}

function bandLabel(band: VuBand): string {
  switch (band) {
    case 'red':
      return 'RED';
    case 'clip':
      return 'CLIP';
    case 'warn':
      return 'WARN';
  }
}

function formatDbNumeric(db: number): string {
  if (!Number.isFinite(db) || db <= DB_FLOOR + 0.2) {
    return '-∞';
  }
  return db.toFixed(1);
}

function getPreviewDbForLevel(
  level: EscalationLevel,
  thresholdDb: number,
  baselineDb: number,
): number {
  const span = Math.max(4, thresholdDb - baselineDb);
  switch (level) {
    case 1:
      return Math.max(DB_FLOOR, baselineDb);
    case 2:
      return Math.min(0, baselineDb + span * 0.5);
    case 3:
      return Math.min(0, thresholdDb - 1.5);
    case 4:
      return Math.min(0, thresholdDb + 2.5);
    case 5:
      return Math.min(0, thresholdDb + 8);
  }
}

export function VuMeterView({ onNavigate }: VuMeterViewProps) {
  const {
    status,
    error,
    config,
    metrics,
    simDb,
    simWaveEnabled,
    startMicrophone,
    startSimulation,
    stop,
    setSimDb,
    setSimWaveEnabled,
    updateConfig,
    resetConfig,
    startCalibration,
  } = useMicrophoneAgc();

  const { playing, source, play, stop: stopAudio } = useAudioCue();

  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(true);
  const [showParams, setShowParams] = useState<boolean>(false);
  const [lastPhrase, setLastPhrase] = useState<VuPhrase | null>(null);
  const [historyDb, setHistoryDb] = useState<number[]>([]);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [interventionSeq, setInterventionSeq] = useState<number>(0);
  const [isInterventionPulsing, setIsInterventionPulsing] = useState<boolean>(false);

  const viewShellRef = useRef<HTMLDivElement | null>(null);
  const voiceEnabledRef = useRef<boolean>(voiceEnabled);
  voiceEnabledRef.current = voiceEnabled;

  const latestSmoothedDbRef = useRef<number>(metrics.smoothedDb);
  latestSmoothedDbRef.current = metrics.smoothedDb;

  const pulseTimeoutRef = useRef<number | null>(null);

  const isRunning = status === 'live' || status === 'simulation';

  const triggerInterventionPulse = useCallback(() => {
    setInterventionSeq((prev) => prev + 1);
    setIsInterventionPulsing(true);
    if (pulseTimeoutRef.current !== null) {
      window.clearTimeout(pulseTimeoutRef.current);
    }
    pulseTimeoutRef.current = window.setTimeout(() => {
      setIsInterventionPulsing(false);
      pulseTimeoutRef.current = null;
    }, 1250);
  }, []);

  const triggerBandPhrase = useCallback(
    (band: VuBand, speak: boolean) => {
      const filtered = VU_PHRASES.filter((item) => item.band === band);
      const pool = filtered.length > 0 ? filtered : VU_PHRASES;
      const chosen = pickWithoutRecentRepeat(pool, `vu-${band}`);
      if (!chosen) {
        return;
      }
      setLastPhrase(chosen);
      triggerInterventionPulse();
      if (speak) {
        void play({
          audioPath: chosen.audioFile,
          fallbackText: chosen.text,
        });
      }
    },
    [play, triggerInterventionPulse],
  );

  // Trigger audio cue only when alert fires while Voice is ON
  useEffect(() => {
    if (!metrics.shouldTriggerAlert || !voiceEnabledRef.current) {
      return;
    }
    const band = mapLevelToBand(metrics.level);
    triggerBandPhrase(band, true);
  }, [metrics.shouldTriggerAlert, metrics.level, triggerBandPhrase]);

  // Sample ~8 Hz vocal level history (~15 seconds = 120 samples) while active
  useEffect(() => {
    if (!isRunning) {
      return undefined;
    }
    const id = window.setInterval(() => {
      const nextSample = latestSmoothedDbRef.current;
      setHistoryDb((prev) =>
        prev.length >= HISTORY_MAX_POINTS
          ? [...prev.slice(prev.length - HISTORY_MAX_POINTS + 1), nextSample]
          : [...prev, nextSample],
      );
    }, HISTORY_INTERVAL_MS);

    return () => {
      window.clearInterval(id);
    };
  }, [isRunning]);

  // Keep native Fullscreen API and Escape key synchronized with CSS fullscreen fallback
  useEffect(() => {
    if (typeof document === 'undefined') {
      return undefined;
    }

    const handleFullscreenChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isFullscreen && !document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isFullscreen]);

  // Cleanup audio, timers, and native fullscreen on unmount
  useEffect(() => {
    return () => {
      stopAudio();
      if (pulseTimeoutRef.current !== null) {
        window.clearTimeout(pulseTimeoutRef.current);
      }
      if (typeof document !== 'undefined' && document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
    };
  }, [stopAudio]);

  const handleToggleVoice = () => {
    setVoiceEnabled((prev) => {
      const next = !prev;
      voiceEnabledRef.current = next;
      if (!next) {
        stopAudio();
      }
      return next;
    });
  };

  const handleStartMic = () => {
    setHistoryDb([]);
    void startMicrophone();
  };

  const handleStartSim = () => {
    setHistoryDb([]);
    startSimulation();
  };

  const handleStopAll = () => {
    stop();
    stopAudio();
  };

  const handleEnterFullscreen = async () => {
    setIsFullscreen(true);
    const el = viewShellRef.current;
    if (
      el &&
      typeof document !== 'undefined' &&
      !document.fullscreenElement &&
      typeof el.requestFullscreen === 'function'
    ) {
      try {
        await el.requestFullscreen();
      } catch {
        // CSS fixed fullscreen fallback remains active seamlessly
      }
    }
  };

  const handleExitFullscreen = async () => {
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        // Ignore exit errors
      }
    }
    setIsFullscreen(false);
  };

  const handleToggleFullscreen = () => {
    if (isFullscreen) {
      void handleExitFullscreen();
    } else {
      void handleEnterFullscreen();
    }
  };

  const statusTagLabel =
    status === 'live'
      ? 'MIC LIVE'
      : status === 'simulation'
        ? 'SIMULAZIONE'
        : status === 'starting'
          ? 'AVVIO...'
          : 'STANDBY';

  const statusDotColor =
    status === 'live'
      ? '#10B981'
      : status === 'simulation'
        ? '#D4AF37'
        : status === 'error'
          ? '#EF4444'
          : '#64748B';

  return (
    <div
      ref={viewShellRef}
      className={isFullscreen ? 'vu-pro-fullscreen stack' : 'stack vu-mobile'}
    >
      <style>{`
        .vu-pro-fullscreen {
          position: fixed;
          inset: 0;
          z-index: 9999;
          background:
            radial-gradient(circle at 50% 0%, rgba(0, 230, 255, 0.08), transparent 48%),
            radial-gradient(circle at 86% 10%, rgba(212, 175, 55, 0.08), transparent 44%),
            #0B1220;
          overflow-y: auto;
          overscroll-behavior: contain;
          padding: calc(env(safe-area-inset-top, 0px) + 12px) 14px calc(env(safe-area-inset-bottom, 0px) + 18px);
        }

        .vu-pro-fullscreen-inner {
          max-width: 860px;
          width: 100%;
          margin: 0 auto;
        }

        .vu-pro-telemetry {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
          padding: 10px 12px;
          border-radius: 12px;
          background: linear-gradient(180deg, rgba(16, 26, 41, 0.94) 0%, rgba(10, 17, 29, 0.98) 100%);
          border: 1px solid rgba(212, 175, 55, 0.24);
        }

        @media (min-width: 540px) {
          .vu-pro-telemetry {
            grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto;
            align-items: center;
          }
        }

        .vu-pro-tel-cell {
          display: flex;
          flex-direction: column;
          gap: 2px;
          min-width: 0;
        }

        .vu-pro-tel-state {
          grid-column: 1 / -1;
          display: flex;
          flex-direction: row;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding-top: 8px;
          border-top: 1px solid rgba(44, 62, 80, 0.65);
        }

        @media (min-width: 540px) {
          .vu-pro-tel-state {
            grid-column: auto;
            flex-direction: column;
            align-items: flex-end;
            justify-content: center;
            padding-top: 0;
            border-top: none;
          }
        }

        .vu-pro-tel-kicker {
          font-size: 0.66rem;
          font-weight: 700;
          letter-spacing: 0.09em;
          text-transform: uppercase;
          color: #94A3B8;
        }

        .vu-pro-tel-val {
          font-family: var(--font-mono);
          font-size: clamp(1.22rem, 4.2vw, 1.56rem);
          font-weight: 800;
          line-height: 1.1;
          font-variant-numeric: tabular-nums;
        }

        .vu-pro-tel-unit {
          font-family: var(--font-mono);
          font-size: 0.66rem;
          color: #64748B;
        }

        .vu-pro-esc-bar {
          display: grid;
          grid-template-columns: repeat(5, minmax(0, 1fr));
          gap: 4px;
        }

        @media (min-width: 540px) {
          .vu-pro-esc-bar {
            gap: 6px;
          }
        }

        .vu-pro-esc-seg {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 3px;
          padding: 6px 3px 7px;
          min-width: 0;
          border-radius: 10px;
          border: 1px solid rgba(44, 62, 80, 0.78);
          background: rgba(11, 18, 32, 0.76);
          color: #64748B;
          text-align: center;
          transition: border-color 0.16s ease, background-color 0.16s ease, box-shadow 0.16s ease, transform 0.12s ease;
        }

        .vu-pro-esc-seg[data-interactive='true']:hover {
          border-color: rgba(212, 175, 55, 0.45);
          transform: translateY(-1px);
        }

        .vu-pro-esc-led {
          width: 78%;
          height: 3.5px;
          border-radius: 999px;
          transition: background-color 0.16s ease, box-shadow 0.16s ease;
        }

        .vu-pro-esc-code {
          font-family: var(--font-mono);
          font-size: 0.72rem;
          font-weight: 800;
          line-height: 1.1;
        }

        .vu-pro-esc-name {
          font-size: 0.61rem;
          font-weight: 600;
          line-height: 1.15;
          max-width: 100%;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .vu-pro-intervention {
          position: relative;
          overflow: hidden;
          padding: 12px;
          border-radius: 12px;
          border: 1px solid rgba(212, 175, 55, 0.3);
          background: linear-gradient(160deg, rgba(23, 36, 52, 0.88) 0%, rgba(10, 17, 29, 0.96) 100%);
          transition: border-color 0.25s ease, box-shadow 0.25s ease;
        }

        .vu-pro-intervention.is-pulsing {
          animation: vuInterventionGlow 1.2s ease-out;
        }

        .vu-pro-intervention-wave {
          position: absolute;
          inset: 0;
          pointer-events: none;
          background: linear-gradient(
            105deg,
            transparent 0%,
            rgba(0, 230, 255, 0.14) 38%,
            rgba(212, 175, 55, 0.16) 54%,
            transparent 80%
          );
          animation: vuInterventionSweep 0.95s ease-out forwards;
        }

        @keyframes vuInterventionGlow {
          0% {
            border-color: #00E6FF;
            box-shadow: 0 0 22px rgba(0, 230, 255, 0.36), inset 0 0 14px rgba(212, 175, 55, 0.16);
          }
          55% {
            border-color: #D4AF37;
            box-shadow: 0 0 18px rgba(212, 175, 55, 0.28), inset 0 0 8px rgba(0, 230, 255, 0.08);
          }
          100% {
            border-color: rgba(212, 175, 55, 0.3);
            box-shadow: none;
          }
        }

        @keyframes vuInterventionSweep {
          0% {
            transform: translateX(-100%);
            opacity: 0.95;
          }
          100% {
            transform: translateX(100%);
            opacity: 0;
          }
        }

        .vu-pro-knobs-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
        }

        @media (min-width: 640px) {
          .vu-pro-knobs-grid {
            grid-template-columns: repeat(4, minmax(0, 1fr));
          }
        }
      `}</style>

      <section
        className={isFullscreen ? 'panel stack vu-pro-fullscreen-inner' : 'panel stack vu-section'}
      >
        {/* Header Bar */}
        {isFullscreen ? (
          <div className="row-between" style={{ gap: 8 }}>
            <div className="row" style={{ gap: 8 }}>
              <span
                className="mono"
                style={{
                  fontSize: '0.78rem',
                  fontWeight: 800,
                  letterSpacing: '0.09em',
                  color: '#D4AF37',
                }}
              >
                ANDREA DSP™ · CALL MONITOR
              </span>
              <span className="badge mono" style={{ padding: '3px 9px', fontSize: '0.68rem' }}>
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '999px',
                    background: statusDotColor,
                    boxShadow: `0 0 8px ${statusDotColor}`,
                  }}
                  aria-hidden="true"
                />
                <span>{statusTagLabel}</span>
              </span>
            </div>

            <button
              type="button"
              className="btn btn-secondary"
              style={{ minHeight: 38, padding: '6px 12px', fontSize: '0.78rem' }}
              onClick={handleToggleFullscreen}
              aria-label="Esci da schermo intero"
            >
              <Minimize2 size={15} aria-hidden="true" />
              <span>Esci</span>
            </button>
          </div>
        ) : (
          <div className="panel-header vu-head" style={{ marginBottom: 0 }}>
            <div className="vu-head-text" style={{ minWidth: 0 }}>
              <span
                className="mono"
                style={{
                  display: 'block',
                  fontSize: '0.66rem',
                  fontWeight: 700,
                  letterSpacing: '0.11em',
                  color: '#D4AF37',
                  marginBottom: 2,
                }}
              >
                ANDREA DSP™ · VOCAL UNSTABILITY METER
              </span>
              <p className="panel-subtitle">
                Monitoraggio livello relativo · {VU_PHRASES.length} cue vocali locali
              </p>
            </div>

            <div className="row" style={{ gap: 6 }}>
              <LevelBadge level={metrics.level} compact />
              <button
                type="button"
                className="btn btn-ghost"
                style={{
                  minHeight: 38,
                  padding: '6px 10px',
                  fontSize: '0.76rem',
                  borderRadius: 999,
                  borderColor: 'rgba(212, 175, 55, 0.36)',
                  color: '#F6E29C',
                }}
                onClick={handleToggleFullscreen}
                aria-label="Attiva modalità schermo intero per call"
                title="Modalità schermo intero per call"
              >
                <Maximize2 size={14} aria-hidden="true" />
                <span className="vu-fs-label">Schermo Intero</span>
              </button>
            </div>
          </div>
        )}

        {/* Analog VU + 30-LED Bar + 15s Sparkline Canvas */}
        <VuMeterCanvas
          smoothedDb={metrics.smoothedDb}
          peakHoldDb={metrics.peakHoldDb}
          thresholdDb={config.thresholdDb}
          baselineDb={config.baselineDb}
          isClipping={metrics.isClipping}
          isSimulation={status === 'simulation'}
          historyDb={historyDb}
          fill={!isFullscreen}
        />

        {/* Telemetry Bar (INPUT RMS · PEAK HOLD · SYSTEM STATE) */}
        <div className="vu-pro-telemetry">
          <div className="vu-pro-tel-cell">
            <span className="vu-pro-tel-kicker">INPUT RMS</span>
            <span className="vu-pro-tel-val" style={{ color: '#00E6FF' }}>
              {formatDbNumeric(metrics.smoothedDb)}
            </span>
            <span className="vu-pro-tel-unit">dBFS rel.</span>
          </div>

          <div className="vu-pro-tel-cell">
            <span className="vu-pro-tel-kicker">PEAK HOLD</span>
            <span className="vu-pro-tel-val" style={{ color: '#F6E29C' }}>
              {formatDbNumeric(metrics.peakHoldDb)}
            </span>
            <span className="vu-pro-tel-unit">dBFS rel.</span>
          </div>

          <div className="vu-pro-tel-state">
            <span className="vu-pro-tel-kicker">SYSTEM STATE</span>
            <LevelBadge level={metrics.level} compact />
          </div>
        </div>

        {/* 5-Level Escalation Indicator */}
        <div className="stack" style={{ gap: 5 }}>
          <div className="row-between vu-esc-head">
            <span className="vu-pro-tel-kicker">Escalation DSP (5 Livelli)</span>
            <span className="mono muted" style={{ fontSize: '0.68rem' }}>
              Soglia {config.thresholdDb.toFixed(1)} dBFS · Base {config.baselineDb.toFixed(1)} dBFS
            </span>
          </div>

          <div
            className="vu-pro-esc-bar"
            role="group"
            aria-label="Indicatori escalation 5 livelli"
          >
            {ESCALATION_SEGMENTS.map((seg) => {
              const isCurrent = metrics.level === seg.level;
              const isReached = metrics.level >= seg.level;
              const canPreviewSim = status === 'simulation';

              return (
                <button
                  key={seg.level}
                  type="button"
                  data-interactive={canPreviewSim ? 'true' : 'false'}
                  className="vu-pro-esc-seg"
                  aria-current={isCurrent ? 'step' : undefined}
                  title={
                    canPreviewSim
                      ? `${seg.code} ${seg.name} (clicca per simulare questo livello)`
                      : `${seg.code} ${seg.name}`
                  }
                  onClick={() => {
                    if (canPreviewSim) {
                      setSimDb(
                        getPreviewDbForLevel(
                          seg.level,
                          config.thresholdDb,
                          config.baselineDb,
                        ),
                      );
                    }
                  }}
                  style={{
                    cursor: canPreviewSim ? 'pointer' : 'default',
                    borderColor: isCurrent
                      ? seg.color
                      : isReached
                        ? `${seg.color}66`
                        : 'rgba(44, 62, 80, 0.78)',
                    background: isCurrent
                      ? seg.bgSoft
                      : isReached
                        ? 'rgba(23, 36, 52, 0.72)'
                        : 'rgba(11, 18, 32, 0.76)',
                    boxShadow: isCurrent ? `0 0 14px ${seg.glow}` : 'none',
                    color: isCurrent ? '#F8FAFC' : isReached ? '#CBD5E1' : '#64748B',
                  }}
                >
                  <span
                    className="vu-pro-esc-led"
                    style={{
                      backgroundColor: isReached ? seg.color : 'rgba(100, 116, 139, 0.25)',
                      boxShadow: isCurrent ? `0 0 8px ${seg.color}` : 'none',
                    }}
                    aria-hidden="true"
                  />
                  <span
                    className="vu-pro-esc-code"
                    style={{ color: isReached ? seg.color : '#64748B' }}
                  >
                    {seg.code}
                  </span>
                  <span className="vu-pro-esc-name">{seg.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* DSP Intervention Card with Discrete Pulse Animation */}
        <div
          className={
            isInterventionPulsing
              ? 'vu-pro-intervention is-pulsing stack'
              : 'vu-pro-intervention stack'
          }
          style={{ gap: 8 }}
          aria-live="polite"
        >
          {interventionSeq > 0 && isInterventionPulsing && (
            <span
              key={interventionSeq}
              className="vu-pro-intervention-wave"
              aria-hidden="true"
            />
          )}

          <div className="row-between" style={{ position: 'relative', zIndex: 1 }}>
            <span
              className="mono vu-int-kicker"
              style={{
                fontSize: '0.7rem',
                fontWeight: 800,
                letterSpacing: '0.1em',
                color: '#D4AF37',
              }}
            >
              DSP INTERVENTION
            </span>
            <div className="row" style={{ gap: 6 }}>
              {lastPhrase && (
                <span className="badge badge-gold mono" style={{ padding: '2px 8px', fontSize: '0.68rem' }}>
                  CUE · {bandLabel(lastPhrase.band)}
                </span>
              )}
              {metrics.cooldownRemainingSec > 0 && (
                <span className="mono muted" style={{ fontSize: '0.7rem' }}>
                  Cooldown {Math.ceil(metrics.cooldownRemainingSec)}s
                </span>
              )}
            </div>
          </div>

          <p
            style={{
              position: 'relative',
              zIndex: 1,
              margin: 0,
              fontSize: '0.94rem',
              fontWeight: lastPhrase ? 600 : 500,
              color: lastPhrase ? '#F1F5F9' : '#94A3B8',
              lineHeight: 1.42,
            }}
          >
            {lastPhrase
              ? lastPhrase.text
              : isRunning
                ? 'Monitoraggio locale attivo: gli interventi vocali scattano solo oltre la soglia DSP.'
                : 'Avvia il microfono o Test Sim per monitorare il livello vocale relativo in tempo reale.'}
          </p>

          {lastPhrase && (
            <div style={{ position: 'relative', zIndex: 1 }}>
              <AudioBar
                playing={playing}
                source={source}
                onPlay={() => {
                  void play({
                    audioPath: lastPhrase.audioFile,
                    fallbackText: lastPhrase.text,
                  });
                }}
                onStop={stopAudio}
                label="Riascolta"
              />
            </div>
          )}
        </div>

        {/* Calibration Progress & Error Banner */}
        {metrics.isCalibrating && (
          <div className="stack" style={{ gap: 6 }}>
            <div className="row-between" style={{ fontSize: '0.78rem' }}>
              <span className="muted">Calibrazione rumore ambiente (3s)...</span>
              <span className="mono" style={{ color: '#00E6FF' }}>
                {Math.round(metrics.calibrationProgress * 100)}%
              </span>
            </div>
            <div className="progress-bar">
              <div
                className="progress-bar-fill"
                style={{ width: `${Math.round(metrics.calibrationProgress * 100)}%` }}
              />
            </div>
          </div>
        )}

        {status === 'error' && error && (
          <div className="status-banner status-err" role="alert">
            <span>{error}</span>
          </div>
        )}

        {/* Action Controls (Quick Call Controls in Fullscreen vs Full Controls in Normal Mode) */}
        <div className="vu-actions-grid">
          {isRunning ? (
            <button
              type="button"
              className="btn btn-danger"
              onClick={handleStopAll}
            >
              <Square size={16} aria-hidden="true" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleStartMic}
              disabled={status === 'starting'}
            >
              <Mic size={16} aria-hidden="true" />
              <span>{status === 'starting' ? 'Avvio...' : 'Avvia Mic'}</span>
            </button>
          )}

          <button
            type="button"
            className="btn btn-secondary"
            onClick={startCalibration}
            disabled={!isRunning || metrics.isCalibrating}
          >
            <span>
              {metrics.isCalibrating
                ? `${Math.round(metrics.calibrationProgress * 100)}%`
                : 'Calibra 3s'}
            </span>
          </button>

          <button
            type="button"
            className={voiceEnabled ? 'btn btn-secondary' : 'btn btn-ghost'}
            onClick={handleToggleVoice}
            aria-pressed={voiceEnabled}
          >
            {voiceEnabled ? (
              <Volume2 size={16} aria-hidden="true" />
            ) : (
              <VolumeX size={16} aria-hidden="true" />
            )}
            <span>{voiceEnabled ? 'Voce ON' : 'Muto'}</span>
          </button>

          {isFullscreen ? (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={handleToggleFullscreen}
            >
              <Minimize2 size={16} aria-hidden="true" />
              <span>Esci</span>
            </button>
          ) : (
            ENABLE_SIM_MODE && (
              <button
                type="button"
                className={status === 'simulation' ? 'btn btn-amber' : 'btn btn-ghost'}
                onClick={() => {
                  if (status === 'simulation') {
                    handleStopAll();
                  } else {
                    handleStartSim();
                  }
                }}
              >
                <FlaskConical size={15} aria-hidden="true" />
                <span>Test Sim</span>
              </button>
            )
          )}
        </div>

        {/* Simulation Panel (Normal Mode) */}
        {!isFullscreen && ENABLE_SIM_MODE && status === 'simulation' && (
          <div className="sim-panel stack" style={{ gap: 10 }}>
            <div className="row-between">
              <span className="badge badge-gold mono">[SIMULAZIONE TEST]</span>
              <button
                type="button"
                className={simWaveEnabled ? 'chip chip-active' : 'chip'}
                style={{ minHeight: 36, padding: '4px 10px', fontSize: '0.76rem' }}
                onClick={() => setSimWaveEnabled(!simWaveEnabled)}
              >
                {simWaveEnabled ? 'Onda ON' : 'Onda OFF'}
              </button>
            </div>

            <div className="slider-row">
              <div className="slider-row-head">
                <label htmlFor="vu-sim-db">Livello simulato</label>
                <span className="mono" style={{ color: '#00E6FF' }}>
                  {simDb.toFixed(1)} dBFS
                </span>
              </div>
              <input
                id="vu-sim-db"
                className="slider-input"
                type="range"
                min={DB_FLOOR}
                max={0}
                step={0.5}
                value={simDb}
                onChange={(e) => setSimDb(Number(e.target.value))}
              />
            </div>

            <div className="row" style={{ gap: 6 }}>
              <span className="mono muted" style={{ fontSize: '0.72rem' }}>
                Test frase:
              </span>
              {(['warn', 'clip', 'red'] as const).map((band) => (
                <button
                  key={band}
                  type="button"
                  className="btn btn-ghost"
                  style={{ minHeight: 36, padding: '4px 10px', fontSize: '0.76rem' }}
                  onClick={() => triggerBandPhrase(band, voiceEnabledRef.current)}
                >
                  {bandLabel(band)}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Advanced DSP Parameters Accordion with 4 RotaryKnob Controls */}
        {!isFullscreen && (
          <div>
            <button
              type="button"
              className="accordion-btn"
              aria-expanded={showParams}
              aria-controls="vu-params-panel"
              onClick={() => setShowParams((prev) => !prev)}
            >
              <span className="row" style={{ gap: 8 }}>
                <SlidersHorizontal size={15} style={{ color: '#D4AF37' }} aria-hidden="true" />
                <span>
                  Parametri DSP<span className="vu-acc-long"> Avanzati (Soglia {config.thresholdDb.toFixed(0)} dBFS)</span>
                </span>
              </span>
              {showParams ? (
                <ChevronUp size={16} aria-hidden="true" />
              ) : (
                <ChevronDown size={16} aria-hidden="true" />
              )}
            </button>

            {showParams && (
              <div id="vu-params-panel" className="accordion-body">
                <div className="vu-pro-knobs-grid">
                  <RotaryKnob
                    label="Threshold"
                    value={config.thresholdDb}
                    min={-36}
                    max={-4}
                    step={0.5}
                    unit="dBFS"
                    defaultValue={DEFAULT_AGC_CONFIG.thresholdDb}
                    accent="gold"
                    formatValue={(v) => v.toFixed(1)}
                    onChange={(next) => updateConfig({ thresholdDb: next })}
                  />

                  <RotaryKnob
                    label="Attack"
                    value={config.attackMs}
                    min={5}
                    max={250}
                    step={5}
                    unit="ms"
                    defaultValue={DEFAULT_AGC_CONFIG.attackMs}
                    accent="cyan"
                    formatValue={(v) => Math.round(v).toString()}
                    onChange={(next) => updateConfig({ attackMs: next })}
                  />

                  <RotaryKnob
                    label="Release"
                    value={config.releaseMs}
                    min={100}
                    max={1500}
                    step={20}
                    unit="ms"
                    defaultValue={DEFAULT_AGC_CONFIG.releaseMs}
                    accent="cyan"
                    formatValue={(v) => Math.round(v).toString()}
                    onChange={(next) => updateConfig({ releaseMs: next })}
                  />

                  <RotaryKnob
                    label="Cooldown"
                    value={config.cooldownSec}
                    min={3}
                    max={30}
                    step={1}
                    unit="s"
                    defaultValue={DEFAULT_AGC_CONFIG.cooldownSec}
                    accent="emerald"
                    formatValue={(v) => Math.round(v).toString()}
                    onChange={(next) => updateConfig({ cooldownSec: next })}
                  />
                </div>

                <div className="row-between" style={{ paddingTop: 2 }}>
                  <span className="mono muted" style={{ fontSize: '0.72rem' }}>
                    Baseline: {config.baselineDb.toFixed(1)} dBFS · Trascina o usa rotellina (doppio tap = reset)
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ minHeight: 38, padding: '6px 14px', fontSize: '0.8rem' }}
                    onClick={resetConfig}
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                    <span>Reset</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Privacy & Relative dBFS Disclaimer + Emergency Zen Cooling Shortcut */}
        {!isFullscreen && (
          <details className="vu-info-mobile">
            <summary>Info</summary>
            <p>
              ANDREA DSP™ · VOCAL UNSTABILITY METER. Monitoraggio livello relativo · {VU_PHRASES.length} cue vocali locali.
              100% locale · dBFS relativi (nessun audio in rete) — misura il livello microfonico relativo, non emozioni o rabbia.
            </p>
          </details>
        )}
        <div className="row-between vu-disclaimer" style={{ paddingTop: 2 }}>
          <span className="mono muted" style={{ fontSize: '0.7rem', lineHeight: 1.4 }}>
            100% locale · dBFS relativi (nessun audio in rete) — misura il livello microfonico relativo, non emozioni o rabbia.
          </span>

          {!isFullscreen && metrics.level >= 4 && (
            <button
              type="button"
              className="btn btn-amber"
              style={{ minHeight: 44, padding: '6px 12px', fontSize: '0.8rem' }}
              onClick={() => onNavigate({ view: 'zen', session: 'emergency-cooling' })}
            >
              <Wind size={15} aria-hidden="true" />
              <span>Passa a Zen Cooling</span>
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
