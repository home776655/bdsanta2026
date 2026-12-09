import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Cpu,
  Dices,
  Layers,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Volume2,
  VolumeX,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  ANDREA_COMMENTS_PHYSICS,
  ANDREA_COMMENTS_PLAUSIBLE,
  ANDREA_COMMENTS_STANDARD,
  ANDREA_COMMENTS_TRIVIAL,
  CALCULATION_STEPS,
  COMPLEXITY_OPTIONS,
  FLAG_OPTIONS,
  PREDEFINED_TASKS,
  REALITY_CHECK_CLOSERS,
  REALITY_CHECK_PHASES,
  type SatiricalComment,
} from '../data/timeEstimatorData';
import {
  DEFAULT_FLAGS,
  evaluateAndreaValidation,
  type ComplexityLevel,
  type EstimationResult,
  type EstimatorFlags,
  type ValidationStatus,
} from '../dsp/timeEstimatorEngine';
import { pickWithoutRecentRepeat } from '../utils/antiRepeat';
import {
  isGlobalAudioMuted,
  subscribeGlobalAudioMuted,
  toggleGlobalAudioMuted,
} from '../utils/audioSettings';

export interface TimeEstimatorViewProps {
  onBack: () => void;
}

const WORKFLOW_STEPS = [
  { id: 'wf-1', label: 'Requisiti', detail: 'Scope & criteri' },
  { id: 'wf-2', label: 'Scomposizione', detail: 'Task atomici' },
  { id: 'wf-3', label: 'Piccolo PoC', detail: 'Riduci rischi' },
  { id: 'wf-4', label: 'Dipendenze', detail: 'Target & terze parti' },
  { id: 'wf-5', label: 'Validazione', detail: 'Test & sign-off' },
];

/* -------------------------------------------------------------------------- */
/*  Discrete local Web Audio API SFX synthesizer                              */
/* -------------------------------------------------------------------------- */
function useConsoleSfx() {
  const ctxRef = useRef<AudioContext | null>(null);

  const getContext = useCallback((): AudioContext | null => {
    if (isGlobalAudioMuted()) return null;
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctxRef.current) {
      ctxRef.current = new AudioCtx();
    }
    if (ctxRef.current.state === 'suspended') {
      ctxRef.current.resume().catch(() => {});
    }
    return ctxRef.current;
  }, []);

  useEffect(() => {
    return () => {
      if (ctxRef.current) {
        ctxRef.current.close().catch(() => {});
        ctxRef.current = null;
      }
    };
  }, []);

  const playKeyClick = useCallback(
    (pitchHz = 620) => {
      const ctx = getContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(pitchHz, now);
      osc.frequency.exponentialRampToValueAtTime(pitchHz * 0.45, now + 0.035);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.045);
    },
    [getContext],
  );

  const playTelemetryTick = useCallback(
    (stepIndex: number) => {
      const ctx = getContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const base = 760 + stepIndex * 95;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(base, now);
      osc.frequency.exponentialRampToValueAtTime(base * 1.15, now + 0.055);
      gain.gain.setValueAtTime(0.045, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.065);
    },
    [getContext],
  );

  const playRevealChime = useCallback(
    (isFiveMinutes: boolean) => {
      const ctx = getContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const notes = isFiveMinutes ? [523.25, 659.25, 783.99] : [392.0, 523.25, 659.25];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const start = now + idx * 0.055;
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(0.07, start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.28);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.3);
      });
    },
    [getContext],
  );

  const playQuantumShimmer = useCallback(() => {
    const ctx = getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const freqs = [220, 329.63, 440, 659.25, 880, 1174.66];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = now + idx * 0.045;
      osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq * 0.92, start);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.06, start + 0.55);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.045, start + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.65);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.68);
    });
  }, [getContext]);

  return {
    playKeyClick,
    playTelemetryTick,
    playRevealChime,
    playQuantumShimmer,
  };
}

function getStatusBadgeStyle(status: ValidationStatus): {
  color: string;
  bg: string;
  border: string;
} {
  switch (status) {
    case 'Estimate Plausible — Rare Event':
      return {
        color: '#10B981',
        bg: 'rgba(16, 185, 129, 0.14)',
        border: 'rgba(16, 185, 129, 0.42)',
      };
    case 'Complexity Underestimated':
      return {
        color: '#F97316',
        bg: 'rgba(249, 115, 22, 0.15)',
        border: 'rgba(249, 115, 22, 0.45)',
      };
    case 'Missing Requirements':
      return {
        color: '#EF4444',
        bg: 'rgba(239, 68, 68, 0.15)',
        border: 'rgba(239, 68, 68, 0.45)',
      };
    case 'Estimate Not Validated':
      return {
        color: '#D4AF37',
        bg: 'rgba(212, 175, 55, 0.15)',
        border: 'rgba(212, 175, 55, 0.45)',
      };
    case 'Requires Technical Review':
      return {
        color: '#00E6FF',
        bg: 'rgba(0, 230, 255, 0.13)',
        border: 'rgba(0, 230, 255, 0.4)',
      };
    case 'Further Analysis Required':
    default:
      return {
        color: '#F59E0B',
        bg: 'rgba(245, 158, 11, 0.14)',
        border: 'rgba(245, 158, 11, 0.42)',
      };
  }
}

function pickAndreaComment(result: EstimationResult): string {
  let pool: SatiricalComment[];
  let bucket: string;

  if (result.isTechNotInvented) {
    pool = ANDREA_COMMENTS_PHYSICS;
    bucket = 'te-andrea-physics';
  } else if (result.validationStatus === 'Estimate Plausible — Rare Event') {
    pool = ANDREA_COMMENTS_PLAUSIBLE;
    bucket = 'te-andrea-plausible';
  } else if (result.officialEstimate === '5 MINUTI') {
    pool = ANDREA_COMMENTS_TRIVIAL;
    bucket = 'te-andrea-trivial';
  } else {
    pool = ANDREA_COMMENTS_STANDARD;
    bucket = 'te-andrea-standard';
  }

  return pickWithoutRecentRepeat(pool, bucket)?.text ?? pool[0].text;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function TimeEstimatorView({ onBack }: TimeEstimatorViewProps) {
  const [taskText, setTaskText] = useState<string>(PREDEFINED_TASKS[6].title);
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    PREDEFINED_TASKS[6].id,
  );
  const [complexity, setComplexity] = useState<ComplexityLevel>(
    PREDEFINED_TASKS[6].defaultComplexity,
  );
  const [flags, setFlags] = useState<EstimatorFlags>({ ...DEFAULT_FLAGS });

  const [isCalculating, setIsCalculating] = useState<boolean>(false);
  const [calcMessage, setCalcMessage] = useState<string>('');
  const [calcProgress, setCalcProgress] = useState<number>(0);

  const [result, setResult] = useState<EstimationResult | null>(null);
  const [andreaComment, setAndreaComment] = useState<string>('');
  const [revealKey, setRevealKey] = useState<number>(0);

  const [showRealityCheck, setShowRealityCheck] = useState<boolean>(false);
  const [realityCloser, setRealityCloser] = useState<string>('');

  const [muted, setMuted] = useState<boolean>(() => isGlobalAudioMuted());

  const timersRef = useRef<number[]>([]);
  const sfx = useConsoleSfx();

  useEffect(() => {
    return subscribeGlobalAudioMuted(setMuted);
  }, []);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      clearTimers();
    };
  }, [clearTimers]);

  const activeFlagCount = useMemo(
    () => FLAG_OPTIONS.filter((opt) => flags[opt.key]).length,
    [flags],
  );

  const handleToggleMute = () => {
    const nextMuted = toggleGlobalAudioMuted();
    setMuted(nextMuted);
    if (!nextMuted) {
      sfx.playKeyClick(740);
    }
  };

  const handleReset = () => {
    clearTimers();
    sfx.playKeyClick(420);
    setIsCalculating(false);
    setCalcMessage('');
    setCalcProgress(0);
    setTaskText('');
    setSelectedPresetId('');
    setComplexity('standard');
    setFlags({ ...DEFAULT_FLAGS });
    setResult(null);
    setAndreaComment('');
    setShowRealityCheck(false);
    setRealityCloser('');
  };

  const handlePresetChange = (presetId: string) => {
    setSelectedPresetId(presetId);
    const found = PREDEFINED_TASKS.find((t) => t.id === presetId);
    if (found) {
      sfx.playKeyClick(660);
      setTaskText(found.title);
      setComplexity(found.defaultComplexity);
    }
  };

  const handleRandomTask = () => {
    const picked = pickWithoutRecentRepeat(PREDEFINED_TASKS, 'te-random-task');
    if (!picked) return;
    sfx.playKeyClick(780);
    setSelectedPresetId(picked.id);
    setTaskText(picked.title);
    setComplexity(picked.defaultComplexity);
  };

  const handleSelectComplexity = (level: ComplexityLevel) => {
    sfx.playKeyClick(level === 'tech-not-invented' ? 920 : 600);
    setComplexity(level);
  };

  const handleToggleFlag = (key: keyof EstimatorFlags) => {
    sfx.playKeyClick(flags[key] ? 460 : 680);
    setFlags((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const finalizeCalculation = useCallback(
    (
      targetComplexity: ComplexityLevel,
      targetFlags: EstimatorFlags,
      targetText: string,
    ) => {
      const nextResult = evaluateAndreaValidation(
        targetComplexity,
        targetFlags,
        targetText,
      );
      setResult(nextResult);
      setAndreaComment(pickAndreaComment(nextResult));
      setRevealKey((k) => k + 1);
      setIsCalculating(false);
      setCalcProgress(100);
      setCalcMessage('ESTIMATION LOCKED — 100% CONFIDENCE');

      if (nextResult.isTechNotInvented) {
        sfx.playQuantumShimmer();
      } else {
        sfx.playRevealChime(nextResult.officialEstimate === '5 MINUTI');
      }
    },
    [sfx],
  );

  const handleCalculate = () => {
    if (isCalculating) return;
    clearTimers();
    sfx.playKeyClick(520);

    const snapshotComplexity = complexity;
    const snapshotFlags = { ...flags };
    const snapshotText = taskText;

    if (prefersReducedMotion()) {
      finalizeCalculation(snapshotComplexity, snapshotFlags, snapshotText);
      return;
    }

    setIsCalculating(true);
    setCalcProgress(8);

    // Pick 5 ordered steps from CALCULATION_STEPS for a crisp ~1.4s telemetry sequence
    const sequenceIndices = [0, 1, 3, 6, 8];
    const sequence = sequenceIndices.map((idx) => CALCULATION_STEPS[idx]);
    const stepDurationMs = 280;

    sequence.forEach((msg, idx) => {
      const timerId = window.setTimeout(() => {
        setCalcMessage(msg);
        setCalcProgress(Math.min(96, Math.round(((idx + 1) / sequence.length) * 92)));
        sfx.playTelemetryTick(idx);
      }, idx * stepDurationMs);
      timersRef.current.push(timerId);
    });

    const finishId = window.setTimeout(() => {
      finalizeCalculation(snapshotComplexity, snapshotFlags, snapshotText);
    }, sequence.length * stepDurationMs + 40);
    timersRef.current.push(finishId);
  };

  const handleToggleRealityCheck = () => {
    sfx.playKeyClick(showRealityCheck ? 480 : 720);
    if (!showRealityCheck) {
      const closer =
        pickWithoutRecentRepeat(REALITY_CHECK_CLOSERS, 'te-reality-closer')
          ?.text ?? REALITY_CHECK_CLOSERS[0].text;
      setRealityCloser(closer);
    }
    setShowRealityCheck((prev) => !prev);
  };

  const statusStyle = result ? getStatusBadgeStyle(result.validationStatus) : null;

  return (
    <div className="te-page">
      <style>{TIME_ESTIMATOR_CSS}</style>

      <div className="te-shell">
        {/* Top Console Navigation & Identity Bar */}
        <header className="te-topbar">
          <div className="te-topbar-left">
            <button
              type="button"
              className="te-nav-btn"
              onClick={() => {
                sfx.playKeyClick(440);
                onBack();
              }}
            >
              <ArrowLeft size={16} />
              <span>Home</span>
            </button>
            <div className="te-brand">
              <div className="te-brand-row">
                <Cpu size={16} className="te-brand-icon" />
                <h1 className="te-title">BDSOUND TIME ESTIMATOR™</h1>
              </div>
              <p className="te-subtitle">Universal Engineering Estimation Engine</p>
              <p className="te-slogan">
                Zero requirements. Zero analysis. Maximum confidence.
              </p>
            </div>
          </div>

          <div className="te-topbar-actions">
            <button
              type="button"
              className={`te-icon-btn ${muted ? 'is-muted' : ''}`}
              onClick={handleToggleMute}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              title={muted ? 'Audio disattivato' : 'Audio attivo'}
            >
              {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
              <span>{muted ? 'Muted' : 'SFX On'}</span>
            </button>
            <button
              type="button"
              className="te-icon-btn"
              onClick={handleReset}
              title="Ripristina impostazioni predefinite"
            >
              <RotateCcw size={15} />
              <span>Reset</span>
            </button>
          </div>
        </header>

        {/* PRIMARY HARDWARE CHASSIS — BDSOUND TIME ESTIMATOR CONSOLE */}
        <section
          className={`te-chassis ${
            result?.isTechNotInvented ? 'te-chassis--quantum' : ''
          }`}
          aria-label="BDsound Time Estimator Console"
        >
          {/* Decorative corner screws */}
          <span className="te-screw te-screw--tl" aria-hidden="true" />
          <span className="te-screw te-screw--tr" aria-hidden="true" />
          <span className="te-screw te-screw--bl" aria-hidden="true" />
          <span className="te-screw te-screw--br" aria-hidden="true" />

          <div className="te-bezel-header">
            <span className="te-engraved-tag">MODULE 02 // ESTIMATION CORE</span>
            <span className="te-status-led-group">
              <span
                className={`te-led ${isCalculating ? 'is-pulsing' : 'is-ready'}`}
              />
              <span className="te-mono-xs">
                {isCalculating ? 'COMPUTING' : 'CALIBRATED'}
              </span>
            </span>
          </div>

          {/* 1. TASK INPUT DECK */}
          <div className="te-section">
            <div className="te-section-head">
              <label htmlFor="te-task-input" className="te-section-label">
                01 // TASK SPECIFICATION DECK
              </label>
              <button
                type="button"
                className="te-tactile-btn te-tactile-btn--cyan"
                onClick={handleRandomTask}
                disabled={isCalculating}
              >
                <Dices size={15} />
                <span>Random Task</span>
              </button>
            </div>

            <div className="te-task-controls">
              <input
                id="te-task-input"
                type="text"
                className="te-input"
                value={taskText}
                onChange={(e) => {
                  setTaskText(e.target.value);
                  setSelectedPresetId('');
                }}
                placeholder="Descrivi il task da stimare (opzionale per la confidenza al 100%)..."
                disabled={isCalculating}
              />

              <select
                aria-label="Scegli un task predefinito"
                className="te-select"
                value={selectedPresetId}
                onChange={(e) => handlePresetChange(e.target.value)}
                disabled={isCalculating}
              >
                <option value="">— Seleziona uno dei 28 preset aziendali —</option>
                {PREDEFINED_TASKS.map((task) => (
                  <option key={task.id} value={task.id}>
                    [{task.defaultComplexity.toUpperCase()}] {task.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 2. COMPLEXITY SELECTOR — 5 PHYSICAL 3D METALLIC KEYS */}
          <div className="te-section">
            <div className="te-section-head">
              <span className="te-section-label">
                02 // COMPLEXITY MATRIX SELECTOR
              </span>
              <span className="te-mono-xs te-muted">
                SELECT 1 OF 5 HARDWARE KEYS
              </span>
            </div>

            <div className="te-complexity-grid" role="radiogroup" aria-label="Complexity level">
              {COMPLEXITY_OPTIONS.map((opt) => {
                const isSelected = complexity === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    disabled={isCalculating}
                    onClick={() => handleSelectComplexity(opt.id)}
                    className={`te-metal-key ${isSelected ? 'is-selected' : ''} ${
                      opt.id === 'tech-not-invented' ? 'is-quantum-key' : ''
                    }`}
                    style={
                      {
                        '--key-accent': opt.accentColor,
                      } as CSSProperties
                    }
                  >
                    <div className="te-key-top">
                      <span className="te-key-code">{opt.code}</span>
                      <span
                        className={`te-key-pip ${isSelected ? 'is-lit' : ''}`}
                      />
                    </div>
                    <div className="te-key-label">{opt.label}</div>
                    <div className="te-key-sub">{opt.subtitle}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. TECHNICAL FACTORS GRID — 8 HARDWARE TOGGLE SWITCHES */}
          <div className="te-section">
            <div className="te-section-head">
              <span className="te-section-label">
                03 // TECHNICAL RISK FACTORS ({activeFlagCount}/8 ACTIVE)
              </span>
              <span className="te-mono-xs te-gold-text">
                PROUDLY IGNORED BY OFFICIAL ENGINE
              </span>
            </div>

            <div className="te-flags-grid">
              {FLAG_OPTIONS.map((flagOpt) => {
                const active = flags[flagOpt.key];
                return (
                  <button
                    key={flagOpt.key}
                    type="button"
                    role="switch"
                    aria-checked={active}
                    disabled={isCalculating}
                    onClick={() => handleToggleFlag(flagOpt.key)}
                    className={`te-toggle-switch ${active ? 'is-on' : ''} ${
                      flagOpt.highlight ? 'is-highlight' : ''
                    }`}
                  >
                    <span className="te-switch-left">
                      <span className={`te-switch-pip ${active ? 'is-on' : ''}`} />
                      <span className="te-switch-label">{flagOpt.label}</span>
                    </span>
                    <span className="te-switch-pill">
                      <span className="te-switch-tag">{flagOpt.shortTag}</span>
                      <span className="te-switch-track">
                        <span className="te-switch-thumb" />
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. CALCULATE ESTIMATE ACTUATOR + OLED DISPLAY */}
          <div className="te-action-row">
            <button
              type="button"
              className={`te-calculate-btn ${isCalculating ? 'is-busy' : ''}`}
              onClick={handleCalculate}
              disabled={isCalculating}
            >
              <Zap size={19} />
              <span>
                {isCalculating
                  ? 'CALCULATING ESTIMATE...'
                  : 'CALCULATE ESTIMATE'}
              </span>
            </button>
          </div>

          {/* OLED TELEMETRY & OFFICIAL ESTIMATE DISPLAY */}
          <div
            className={`te-oled ${
              result?.isTechNotInvented ? 'te-oled--quantum' : ''
            }`}
            aria-live="polite"
          >
            {result?.isTechNotInvented && (
              <div className="te-quantum-field" aria-hidden="true" />
            )}

            <div className="te-oled-header">
              <span className="te-oled-label">BDSOUND OFFICIAL ESTIMATE</span>
              <span className="te-oled-badge">
                {isCalculating
                  ? 'TELEMETRY ACTIVE'
                  : result
                    ? `CONFIDENCE: ${result.confidence}%`
                    : 'STANDBY'}
              </span>
            </div>

            {isCalculating ? (
              <div className="te-calc-sequence">
                <div className="te-calc-msg">{calcMessage || CALCULATION_STEPS[0]}</div>
                <div className="te-progress-track">
                  <div
                    className="te-progress-fill"
                    style={{ width: `${calcProgress}%` }}
                  />
                </div>
                <div className="te-calc-meta">
                  <span>BYPASSING REALITY FILTERS</span>
                  <span>{calcProgress}%</span>
                </div>
              </div>
            ) : result ? (
              <div key={revealKey} className="te-reveal-block">
                <div
                  className={`te-estimate-readout ${
                    result.officialEstimate === '5 MINUTI'
                      ? 'is-five-min'
                      : 'is-two-weeks'
                  }`}
                >
                  {result.officialEstimate}
                </div>

                <div className="te-confidence-row">
                  <span className="te-confidence-pill">
                    <CheckCircle2 size={14} />
                    <span>CONFIDENCE: {result.confidence}%</span>
                  </span>
                  <span className="te-mono-xs te-muted">
                    FLAGS CONSIDERED: 0 / {activeFlagCount}
                  </span>
                </div>

                {result.isTechNotInvented && (
                  <div className="te-quantum-banner">
                    <Sparkles size={16} className="te-quantum-icon" />
                    <div>
                      <strong>QUANTUM OVERDRIVE EASTER EGG:</strong> Tecnologia non
                      ancora inventata rilevata — la legge universale BDsound resta
                      imperturbabile: <strong>2 SETTIMANE</strong> (fisica opzionale).
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="te-oled-idle">
                <div className="te-idle-segments">-- : --</div>
                <p className="te-idle-hint">
                  Seleziona complessità e premi <strong>CALCULATE ESTIMATE</strong>{' '}
                  per ottenere una certezza ingegneristica assoluta.
                </p>
              </div>
            )}
          </div>
        </section>

        {/* SECOND HARDWARE MODULE — ANDREA VALIDATION ENGINE™ */}
        {result && !isCalculating && (
          <section
            key={`val-${revealKey}`}
            className="te-validation-module"
            aria-label="Andrea Validation Engine"
          >
            <div className="te-val-header">
              <div className="te-val-title-group">
                <ShieldAlert size={18} className="te-val-icon" />
                <div>
                  <h2 className="te-val-title">ANDREA VALIDATION ENGINE™</h2>
                  <p className="te-val-sub">
                    Independent Critical Engineering Audit &amp; Reality Telemetry
                  </p>
                </div>
              </div>

              {statusStyle && (
                <span
                  className="te-val-status-badge"
                  style={{
                    color: statusStyle.color,
                    background: statusStyle.bg,
                    borderColor: statusStyle.border,
                  }}
                >
                  {result.validationStatus}
                </span>
              )}
            </div>

            {/* Satirical Andrea Quote */}
            <blockquote className="te-andrea-quote">
              <span className="te-quote-tag">ANDREA // AUDIT NOTE</span>
              <p>“{andreaComment}”</p>
            </blockquote>

            <div className="te-val-grid">
              {/* Critical Issues */}
              <div className="te-val-card">
                <h3 className="te-val-card-title">
                  <AlertTriangle size={15} />
                  <span>Criticità Rilevate ({result.criticalIssues.length})</span>
                </h3>
                <ul className="te-issues-list">
                  {result.criticalIssues.map((issue, idx) => (
                    <li key={idx}>{issue}</li>
                  ))}
                </ul>
              </div>

              {/* Ignored Factors + Constructive Suggestion */}
              <div className="te-val-right-col">
                <div className="te-val-card">
                  <h3 className="te-val-card-title">
                    <Layers size={15} />
                    <span>Fattori Ignorati dalla Stima Ufficiale</span>
                  </h3>
                  <div className="te-chips-wrap">
                    {result.ignoredFactors.map((factor) => (
                      <span key={factor} className="te-ignored-chip">
                        {factor}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="te-val-card te-val-card--constructive">
                  <h3 className="te-val-card-title">
                    <Wrench size={15} />
                    <span>Suggerimento Ingegneristico Costruttivo</span>
                  </h3>
                  <p className="te-constructive-text">
                    {result.constructiveSuggestion}
                  </p>
                </div>
              </div>
            </div>

            {/* REALITY CHECK TRIGGER */}
            <div className="te-rc-trigger-row">
              <button
                type="button"
                className={`te-rc-btn ${showRealityCheck ? 'is-open' : ''}`}
                onClick={handleToggleRealityCheck}
              >
                <Sparkles size={16} />
                <span>
                  {showRealityCheck
                    ? 'HIDE REALITY CHECK'
                    : 'REALITY CHECK — MOSTRA IL LAVORO REALE'}
                </span>
              </button>
              <span className="te-mono-xs te-muted">
                NOTA: LA STIMA UFFICIALE ({result.officialEstimate}) RESTA IMMUTATA
              </span>
            </div>

            {/* REALITY CHECK BREAKDOWN PANEL */}
            {showRealityCheck && (
              <div className="te-rc-panel">
                <div className="te-rc-head">
                  <div>
                    <span className="te-engraved-tag">
                      REALITY CHECK // 9 FASI INGEGNERISTICHE REALI
                    </span>
                    <h3 className="te-rc-title">
                      Cosa contiene davvero una consegna affidabile
                    </h3>
                  </div>
                  <div className="te-rc-stubborn-pill">
                    STIMA UFFICIALE ANCORA: <strong>{result.officialEstimate}</strong>
                  </div>
                </div>

                {/* 9 Real Engineering Phases */}
                <div className="te-phases-grid">
                  {REALITY_CHECK_PHASES.map((phase) => (
                    <div key={phase.id} className="te-phase-card">
                      <div className="te-phase-top">
                        <span className="te-phase-num">{phase.stepNumber}</span>
                        <span className="te-phase-name">{phase.title}</span>
                      </div>
                      <p className="te-phase-note">{phase.note}</p>
                    </div>
                  ))}
                </div>

                {/* Concrete Incremental Workflow */}
                <div className="te-workflow-box">
                  <div className="te-workflow-title">
                    Workflow Incrementale Consigliato
                  </div>
                  <div className="te-workflow-steps">
                    {WORKFLOW_STEPS.map((step, idx) => (
                      <div key={step.id} className="te-wf-item">
                        <div className="te-wf-pill">
                          <strong>{step.label}</strong>
                          <span>{step.detail}</span>
                        </div>
                        {idx < WORKFLOW_STEPS.length - 1 && (
                          <ArrowRight
                            size={14}
                            className="te-wf-arrow"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Non-repeating closing quote */}
                <div className="te-rc-closer">
                  <span>{realityCloser}</span>
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Scoped Industrial Engineering Console Styles                              */
/* -------------------------------------------------------------------------- */
const TIME_ESTIMATOR_CSS = `
.te-page {
  min-height: 100dvh;
  padding: 16px 14px 48px;
  color: var(--text, #E2E8F0);
}

.te-shell {
  max-width: 980px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

/* Top Bar */
.te-topbar {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  padding: 14px 16px;
  border-radius: 14px;
  background: linear-gradient(180deg, rgba(23, 36, 52, 0.92), rgba(11, 18, 32, 0.96));
  border: 1px solid rgba(212, 175, 55, 0.3);
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.45);
}

.te-topbar-left {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  flex: 1 1 320px;
}

.te-nav-btn,
.te-icon-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  border-radius: 10px;
  border: 1px solid rgba(148, 163, 184, 0.25);
  background: linear-gradient(180deg, #1E2E42, #121D2E);
  color: #E2E8F0;
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
  transition: transform 0.12s ease, border-color 0.15s ease, box-shadow 0.15s ease;
}

.te-nav-btn:hover,
.te-icon-btn:hover {
  border-color: rgba(212, 175, 55, 0.55);
  box-shadow: 0 0 12px rgba(212, 175, 55, 0.18);
}

.te-nav-btn:active,
.te-icon-btn:active {
  transform: translateY(1px);
}

.te-icon-btn.is-muted {
  color: #94A3B8;
  border-color: rgba(148, 163, 184, 0.18);
}

.te-topbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.te-brand-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.te-brand-icon {
  color: #D4AF37;
  flex-shrink: 0;
}

.te-title {
  margin: 0;
  font-family: var(--font-mono, monospace);
  font-size: clamp(1.05rem, 2.5vw, 1.38rem);
  font-weight: 800;
  letter-spacing: 0.06em;
  color: #F6E29C;
}

.te-subtitle {
  margin: 2px 0 0;
  font-size: 0.84rem;
  font-weight: 600;
  color: #00E6FF;
  letter-spacing: 0.03em;
}

.te-slogan {
  margin: 2px 0 0;
  font-size: 0.78rem;
  font-style: italic;
  color: #94A3B8;
}

/* Primary Brushed Titanium Chassis */
.te-chassis {
  position: relative;
  padding: 22px 20px;
  border-radius: 18px;
  background:
    repeating-linear-gradient(
      90deg,
      rgba(255, 255, 255, 0.015) 0px,
      rgba(255, 255, 255, 0.015) 1px,
      transparent 1px,
      transparent 4px
    ),
    linear-gradient(155deg, #1A2738 0%, #0E1726 52%, #0A111D 100%);
  border: 1.5px solid rgba(212, 175, 55, 0.42);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.08),
    inset 0 -1px 0 rgba(0, 0, 0, 0.7),
    0 20px 50px rgba(0, 0, 0, 0.55);
  display: flex;
  flex-direction: column;
  gap: 20px;
  transition: border-color 0.35s ease, box-shadow 0.35s ease;
}

.te-chassis--quantum {
  border-color: rgba(168, 85, 247, 0.65);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.1),
    0 20px 55px rgba(88, 28, 135, 0.38);
}

.te-screw {
  position: absolute;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 35%, #64748B, #1E293B 70%);
  border: 1px solid rgba(212, 175, 55, 0.32);
  box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.8);
}
.te-screw::after {
  content: '';
  position: absolute;
  top: 4px;
  left: 1px;
  right: 1px;
  height: 1px;
  background: rgba(15, 23, 42, 0.85);
  transform: rotate(35deg);
}
.te-screw--tl { top: 10px; left: 10px; }
.te-screw--tr { top: 10px; right: 10px; }
.te-screw--bl { bottom: 10px; left: 10px; }
.te-screw--br { bottom: 10px; right: 10px; }

.te-bezel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-bottom: 10px;
  border-bottom: 1px solid rgba(212, 175, 55, 0.22);
}

.te-engraved-tag {
  font-family: var(--font-mono, monospace);
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.12em;
  color: #D4AF37;
  text-transform: uppercase;
}

.te-status-led-group {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.te-led {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #10B981;
  box-shadow: 0 0 8px rgba(16, 185, 129, 0.8);
}

.te-led.is-pulsing {
  background: #00E6FF;
  box-shadow: 0 0 10px rgba(0, 230, 255, 0.9);
  animation: tePulse 0.6s infinite alternate;
}

.te-mono-xs {
  font-family: var(--font-mono, monospace);
  font-size: 0.72rem;
  letter-spacing: 0.08em;
}

.te-muted {
  color: #94A3B8;
}

.te-gold-text {
  color: #D4AF37;
}

/* Sections */
.te-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.te-section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.te-section-label {
  font-family: var(--font-mono, monospace);
  font-size: 0.76rem;
  font-weight: 700;
  letter-spacing: 0.09em;
  color: #CBD5E1;
}

.te-tactile-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 9px;
  border: 1px solid rgba(0, 230, 255, 0.42);
  background: linear-gradient(180deg, rgba(0, 230, 255, 0.18), rgba(0, 184, 212, 0.1));
  color: #E0F7FA;
  font-size: 0.8rem;
  font-weight: 700;
  cursor: pointer;
  transition: transform 0.1s ease, box-shadow 0.15s ease;
}

.te-tactile-btn:hover:not(:disabled) {
  box-shadow: 0 0 14px rgba(0, 230, 255, 0.28);
}

.te-tactile-btn:active:not(:disabled) {
  transform: translateY(1px);
}

.te-tactile-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.te-task-controls {
  display: grid;
  grid-template-columns: 1fr;
  gap: 10px;
}

.te-input,
.te-select {
  width: 100%;
  padding: 11px 13px;
  border-radius: 10px;
  border: 1px solid rgba(148, 163, 184, 0.28);
  background: #080F1B;
  color: #F1F5F9;
  font-size: 0.92rem;
  outline: none;
  box-shadow: inset 0 2px 6px rgba(0, 0, 0, 0.65);
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.te-input:focus,
.te-select:focus {
  border-color: #00E6FF;
  box-shadow: inset 0 2px 6px rgba(0, 0, 0, 0.65), 0 0 0 2px rgba(0, 230, 255, 0.18);
}

.te-select {
  font-size: 0.85rem;
  color: #CBD5E1;
  cursor: pointer;
}

/* Complexity 3D Metallic Keys */
.te-complexity-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(162px, 1fr));
  gap: 10px;
}

.te-metal-key {
  text-align: left;
  padding: 12px 12px 13px;
  border-radius: 12px;
  border: 1px solid rgba(148, 163, 184, 0.22);
  background: linear-gradient(180deg, #223147 0%, #152132 58%, #101A28 100%);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.1),
    0 4px 0 #070C15,
    0 6px 14px rgba(0, 0, 0, 0.45);
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 6px;
  transition: transform 0.1s ease, border-color 0.18s ease, box-shadow 0.18s ease;
}

.te-metal-key:hover:not(:disabled) {
  border-color: color-mix(in srgb, var(--key-accent) 65%, transparent);
}

.te-metal-key:active:not(:disabled) {
  transform: translateY(2px);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.08),
    0 2px 0 #070C15;
}

.te-metal-key.is-selected {
  border-color: var(--key-accent);
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--key-accent) 22%, #1E2E42) 0%,
    #131F30 100%
  );
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.16),
    0 0 18px color-mix(in srgb, var(--key-accent) 30%, transparent),
    0 3px 0 #070C15;
}

.te-key-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.te-key-code {
  font-family: var(--font-mono, monospace);
  font-size: 0.7rem;
  font-weight: 700;
  color: #94A3B8;
  letter-spacing: 0.08em;
}

.te-key-pip {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #1E293B;
  border: 1px solid rgba(148, 163, 184, 0.35);
}

.te-key-pip.is-lit {
  background: var(--key-accent);
  border-color: #FFFFFF;
  box-shadow: 0 0 10px var(--key-accent);
}

.te-key-label {
  font-size: 0.88rem;
  font-weight: 700;
  color: #F8FAFC;
  line-height: 1.25;
}

.te-key-sub {
  font-size: 0.74rem;
  color: #94A3B8;
  line-height: 1.3;
}

/* Technical Factors Toggle Switches */
.te-flags-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 9px;
}

.te-toggle-switch {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid rgba(148, 163, 184, 0.2);
  background: linear-gradient(180deg, #142031, #0E1725);
  color: #CBD5E1;
  cursor: pointer;
  text-align: left;
  transition: border-color 0.16s ease, background 0.16s ease;
}

.te-toggle-switch:hover:not(:disabled) {
  border-color: rgba(212, 175, 55, 0.45);
}

.te-toggle-switch.is-on {
  border-color: rgba(249, 115, 22, 0.6);
  background: linear-gradient(180deg, rgba(249, 115, 22, 0.14), rgba(14, 23, 37, 0.96));
  color: #FFF7ED;
}

.te-toggle-switch.is-highlight.is-on {
  border-color: rgba(212, 175, 55, 0.75);
  background: linear-gradient(180deg, rgba(212, 175, 55, 0.2), rgba(14, 23, 37, 0.96));
}

.te-switch-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.te-switch-pip {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
  background: #334155;
}

.te-switch-pip.is-on {
  background: #F97316;
  box-shadow: 0 0 8px rgba(249, 115, 22, 0.85);
}

.te-toggle-switch.is-highlight .te-switch-pip.is-on {
  background: #D4AF37;
  box-shadow: 0 0 8px rgba(212, 175, 55, 0.9);
}

.te-switch-label {
  font-size: 0.82rem;
  font-weight: 600;
  line-height: 1.25;
}

.te-switch-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  flex-shrink: 0;
}

.te-switch-tag {
  font-family: var(--font-mono, monospace);
  font-size: 0.65rem;
  color: #64748B;
  letter-spacing: 0.05em;
}

.te-toggle-switch.is-on .te-switch-tag {
  color: #FDBA74;
}

.te-switch-track {
  width: 30px;
  height: 16px;
  border-radius: 999px;
  background: #080E18;
  border: 1px solid rgba(148, 163, 184, 0.3);
  padding: 2px;
  display: flex;
  align-items: center;
}

.te-switch-thumb {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #64748B;
  transition: transform 0.16s ease, background 0.16s ease;
}

.te-toggle-switch.is-on .te-switch-thumb {
  transform: translateX(14px);
  background: #F97316;
}

.te-toggle-switch.is-highlight.is-on .te-switch-thumb {
  background: #D4AF37;
}

/* Calculate Actuator */
.te-action-row {
  display: flex;
  justify-content: center;
  padding-top: 2px;
}

.te-calculate-btn {
  width: 100%;
  max-width: 440px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 15px 24px;
  border-radius: 13px;
  border: 1.5px solid #F6E29C;
  background: linear-gradient(180deg, #E3BE4B 0%, #B88F24 55%, #8F6C15 100%);
  color: #0B1220;
  font-family: var(--font-mono, monospace);
  font-size: 0.98rem;
  font-weight: 900;
  letter-spacing: 0.1em;
  cursor: pointer;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.55),
    0 5px 0 #5C430B,
    0 10px 26px rgba(212, 175, 55, 0.32);
  transition: transform 0.1s ease, filter 0.15s ease, box-shadow 0.15s ease;
}

.te-calculate-btn:hover:not(:disabled) {
  filter: brightness(1.07);
}

.te-calculate-btn:active:not(:disabled) {
  transform: translateY(3px);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.4),
    0 2px 0 #5C430B;
}

.te-calculate-btn.is-busy {
  opacity: 0.82;
  cursor: wait;
}

/* Segmented OLED Display */
.te-oled {
  position: relative;
  overflow: hidden;
  padding: 18px 18px 20px;
  border-radius: 14px;
  background:
    radial-gradient(circle at 50% 0%, rgba(0, 230, 255, 0.08), transparent 65%),
    #050911;
  border: 1.5px solid rgba(0, 230, 255, 0.28);
  box-shadow:
    inset 0 4px 18px rgba(0, 0, 0, 0.92),
    0 1px 0 rgba(255, 255, 255, 0.06);
}

.te-oled--quantum {
  border-color: rgba(168, 85, 247, 0.65);
  background:
    radial-gradient(circle at 20% 20%, rgba(168, 85, 247, 0.2), transparent 55%),
    radial-gradient(circle at 80% 80%, rgba(0, 230, 255, 0.16), transparent 55%),
    #060514;
}

.te-quantum-field {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image:
    radial-gradient(1.5px 1.5px at 14% 28%, rgba(255, 255, 255, 0.75), transparent),
    radial-gradient(1.5px 1.5px at 42% 68%, rgba(0, 230, 255, 0.8), transparent),
    radial-gradient(2px 2px at 76% 24%, rgba(192, 132, 252, 0.85), transparent),
    radial-gradient(1.5px 1.5px at 88% 72%, rgba(246, 226, 156, 0.8), transparent),
    radial-gradient(1.5px 1.5px at 28% 82%, rgba(192, 132, 252, 0.7), transparent);
  animation: teQuantumDrift 5s ease-in-out infinite alternate;
  opacity: 0.75;
}

.te-oled-header {
  position: relative;
  z-index: 1;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 14px;
}

.te-oled-label {
  font-family: var(--font-mono, monospace);
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.12em;
  color: #64748B;
}

.te-oled-badge {
  font-family: var(--font-mono, monospace);
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  padding: 3px 9px;
  border-radius: 999px;
  background: rgba(0, 230, 255, 0.12);
  border: 1px solid rgba(0, 230, 255, 0.32);
  color: #00E6FF;
}

.te-calc-sequence {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 0;
}

.te-calc-msg {
  font-family: var(--font-mono, monospace);
  font-size: 0.92rem;
  color: #00E6FF;
  min-height: 1.4em;
}

.te-progress-track {
  height: 8px;
  border-radius: 999px;
  background: #0F1A2B;
  overflow: hidden;
  border: 1px solid rgba(0, 230, 255, 0.22);
}

.te-progress-fill {
  height: 100%;
  background: linear-gradient(90deg, #00E6FF, #D4AF37);
  transition: width 0.22s ease;
}

.te-calc-meta {
  display: flex;
  justify-content: space-between;
  font-family: var(--font-mono, monospace);
  font-size: 0.7rem;
  color: #64748B;
}

.te-reveal-block {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 12px;
  animation: teRevealPop 0.36s cubic-bezier(0.22, 1, 0.36, 1);
}

.te-estimate-readout {
  font-family: var(--font-mono, monospace);
  font-size: clamp(2.1rem, 7vw, 3.7rem);
  font-weight: 900;
  letter-spacing: 0.1em;
  line-height: 1.05;
}

.te-estimate-readout.is-five-min {
  color: #10B981;
  text-shadow: 0 0 24px rgba(16, 185, 129, 0.55);
}

.te-estimate-readout.is-two-weeks {
  color: #F6E29C;
  text-shadow: 0 0 26px rgba(212, 175, 55, 0.55);
}

.te-confidence-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 12px;
}

.te-confidence-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  border-radius: 999px;
  background: rgba(16, 185, 129, 0.14);
  border: 1px solid rgba(16, 185, 129, 0.45);
  color: #34D399;
  font-family: var(--font-mono, monospace);
  font-size: 0.78rem;
  font-weight: 800;
  letter-spacing: 0.08em;
}

.te-quantum-banner {
  margin-top: 4px;
  width: 100%;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  text-align: left;
  padding: 11px 13px;
  border-radius: 10px;
  background: linear-gradient(90deg, rgba(168, 85, 247, 0.2), rgba(0, 230, 255, 0.12));
  border: 1px solid rgba(192, 132, 252, 0.5);
  color: #F3E8FF;
  font-size: 0.84rem;
  line-height: 1.4;
}

.te-quantum-icon {
  color: #C084FC;
  flex-shrink: 0;
  margin-top: 2px;
}

.te-oled-idle {
  text-align: center;
  padding: 10px 0;
}

.te-idle-segments {
  font-family: var(--font-mono, monospace);
  font-size: 2.2rem;
  font-weight: 800;
  letter-spacing: 0.18em;
  color: rgba(148, 163, 184, 0.28);
}

.te-idle-hint {
  margin: 8px 0 0;
  font-size: 0.84rem;
  color: #94A3B8;
}

/* Second Hardware Module — Andrea Validation Engine */
.te-validation-module {
  padding: 20px;
  border-radius: 18px;
  background: linear-gradient(175deg, #131E30 0%, #0C1422 100%);
  border: 1.5px solid rgba(0, 230, 255, 0.28);
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.45);
  display: flex;
  flex-direction: column;
  gap: 16px;
  animation: teFadeUp 0.3s ease;
}

.te-val-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.18);
}

.te-val-title-group {
  display: flex;
  align-items: center;
  gap: 10px;
}

.te-val-icon {
  color: #00E6FF;
  flex-shrink: 0;
}

.te-val-title {
  margin: 0;
  font-family: var(--font-mono, monospace);
  font-size: 0.98rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  color: #E2E8F0;
}

.te-val-sub {
  margin: 2px 0 0;
  font-size: 0.78rem;
  color: #94A3B8;
}

.te-val-status-badge {
  font-family: var(--font-mono, monospace);
  font-size: 0.75rem;
  font-weight: 800;
  letter-spacing: 0.05em;
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid;
}

.te-andrea-quote {
  margin: 0;
  padding: 14px 16px;
  border-radius: 12px;
  background: rgba(11, 18, 32, 0.82);
  border-left: 3px solid #D4AF37;
}

.te-quote-tag {
  display: block;
  font-family: var(--font-mono, monospace);
  font-size: 0.68rem;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: #D4AF37;
  margin-bottom: 5px;
}

.te-andrea-quote p {
  margin: 0;
  font-size: 0.95rem;
  font-weight: 500;
  color: #F8FAFC;
  line-height: 1.5;
}

.te-val-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 14px;
}

.te-val-right-col {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.te-val-card {
  padding: 14px;
  border-radius: 12px;
  background: rgba(15, 24, 39, 0.78);
  border: 1px solid rgba(148, 163, 184, 0.18);
}

.te-val-card--constructive {
  border-color: rgba(16, 185, 129, 0.34);
  background: rgba(16, 185, 129, 0.06);
}

.te-val-card-title {
  margin: 0 0 10px;
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 0.82rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: #CBD5E1;
}

.te-issues-list {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 0.86rem;
  color: #E2E8F0;
  line-height: 1.45;
}

.te-chips-wrap {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.te-ignored-chip {
  font-family: var(--font-mono, monospace);
  font-size: 0.73rem;
  font-weight: 600;
  padding: 4px 9px;
  border-radius: 7px;
  background: rgba(249, 115, 22, 0.13);
  border: 1px solid rgba(249, 115, 22, 0.35);
  color: #FDBA74;
}

.te-constructive-text {
  margin: 0;
  font-size: 0.87rem;
  color: #D1FAE5;
  line-height: 1.5;
}

/* Reality Check Button & Panel */
.te-rc-trigger-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-top: 4px;
}

.te-rc-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 11px 16px;
  border-radius: 11px;
  border: 1px solid rgba(16, 185, 129, 0.55);
  background: linear-gradient(180deg, rgba(16, 185, 129, 0.2), rgba(16, 185, 129, 0.08));
  color: #A7F3D0;
  font-family: var(--font-mono, monospace);
  font-size: 0.8rem;
  font-weight: 800;
  letter-spacing: 0.07em;
  cursor: pointer;
  transition: transform 0.1s ease, box-shadow 0.15s ease;
}

.te-rc-btn:hover {
  box-shadow: 0 0 16px rgba(16, 185, 129, 0.25);
}

.te-rc-btn:active {
  transform: translateY(1px);
}

.te-rc-panel {
  padding: 16px;
  border-radius: 14px;
  background: #09111E;
  border: 1px solid rgba(16, 185, 129, 0.32);
  display: flex;
  flex-direction: column;
  gap: 16px;
  animation: teFadeUp 0.25s ease;
}

.te-rc-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.te-rc-title {
  margin: 4px 0 0;
  font-size: 1rem;
  color: #F8FAFC;
}

.te-rc-stubborn-pill {
  font-family: var(--font-mono, monospace);
  font-size: 0.74rem;
  padding: 6px 11px;
  border-radius: 8px;
  background: rgba(212, 175, 55, 0.14);
  border: 1px solid rgba(212, 175, 55, 0.4);
  color: #F6E29C;
}

.te-phases-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 10px;
}

.te-phase-card {
  padding: 11px 12px;
  border-radius: 10px;
  background: rgba(23, 36, 52, 0.62);
  border: 1px solid rgba(148, 163, 184, 0.16);
}

.te-phase-top {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 5px;
}

.te-phase-num {
  font-family: var(--font-mono, monospace);
  font-size: 0.72rem;
  font-weight: 800;
  color: #00E6FF;
  padding: 2px 6px;
  border-radius: 5px;
  background: rgba(0, 230, 255, 0.12);
}

.te-phase-name {
  font-size: 0.86rem;
  font-weight: 700;
  color: #F1F5F9;
}

.te-phase-note {
  margin: 0;
  font-size: 0.78rem;
  color: #94A3B8;
  line-height: 1.4;
}

.te-workflow-box {
  padding: 12px 14px;
  border-radius: 11px;
  background: rgba(0, 230, 255, 0.05);
  border: 1px solid rgba(0, 230, 255, 0.22);
}

.te-workflow-title {
  font-family: var(--font-mono, monospace);
  font-size: 0.74rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #00E6FF;
  margin-bottom: 10px;
}

.te-workflow-steps {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.te-wf-item {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.te-wf-pill {
  display: flex;
  flex-direction: column;
  padding: 6px 10px;
  border-radius: 8px;
  background: #101C2E;
  border: 1px solid rgba(148, 163, 184, 0.22);
  font-size: 0.78rem;
}

.te-wf-pill strong {
  color: #F8FAFC;
}

.te-wf-pill span {
  font-size: 0.7rem;
  color: #94A3B8;
}

.te-wf-arrow {
  color: #D4AF37;
}

.te-rc-closer {
  text-align: center;
  padding: 10px 12px;
  border-radius: 9px;
  background: rgba(212, 175, 55, 0.1);
  border: 1px dashed rgba(212, 175, 55, 0.38);
  font-family: var(--font-mono, monospace);
  font-size: 0.88rem;
  font-weight: 700;
  color: #F6E29C;
}

/* Keyframes */
@keyframes tePulse {
  from { opacity: 0.45; transform: scale(0.9); }
  to { opacity: 1; transform: scale(1.15); }
}

@keyframes teRevealPop {
  0% { opacity: 0; transform: scale(0.92) translateY(6px); }
  100% { opacity: 1; transform: scale(1) translateY(0); }
}

@keyframes teFadeUp {
  0% { opacity: 0; transform: translateY(8px); }
  100% { opacity: 1; transform: translateY(0); }
}

@keyframes teQuantumDrift {
  0% { transform: translate3d(0, 0, 0) scale(1); }
  100% { transform: translate3d(6px, -4px, 0) scale(1.03); }
}

@media (prefers-reduced-motion: reduce) {
  .te-led.is-pulsing,
  .te-reveal-block,
  .te-validation-module,
  .te-rc-panel,
  .te-quantum-field {
    animation: none !important;
  }
  .te-progress-fill,
  .te-metal-key,
  .te-calculate-btn {
    transition: none !important;
  }
}

@media (max-width: 600px) {
  .te-chassis {
    padding: 18px 14px;
  }
  .te-validation-module {
    padding: 16px 14px;
  }
}
`;
