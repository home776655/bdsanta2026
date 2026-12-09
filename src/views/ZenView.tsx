import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Music,
  Pause,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
  Wind,
  X,
} from 'lucide-react';
import { BreathingOrb } from '../components/BreathingOrb';
import musicTracksData from '../data/musicTracks.json';
import zenAbortPhrasesData from '../data/zenAbortPhrases.json';
import zenSessionsData from '../data/zenSessions.json';
import { useAudioCue } from '../hooks/useAudioCue';
import type { BreathPattern, MusicTrack, ZenSession } from '../types';
import { pickWithoutRecentRepeat } from '../utils/antiRepeat';
import {
  getMusicState,
  setMusicMuted,
  startSessionMusic,
  stopMusic,
  subscribeMusicState,
  type MusicState,
} from '../utils/musicPlayer';
import { safeGetJson, safeSetJson } from '../utils/storage';

export interface ZenViewProps {
  initialSessionId?: string;
  onSessionChange?: (sessionId?: string) => void;
}

type SlotKey = 'open' | 'mid' | 'end';

type DrawnCue = {
  slot: SlotKey;
  atSec: number;
  variantId: string;
  text: string;
  audioFile: string;
};

type ZenCardCategoryClass =
  | 'cat-system'
  | 'cat-signal'
  | 'cat-recovery'
  | 'cat-legendary';

type ZenCardFrameClass =
  | 'card-frame-system'
  | 'card-frame-signal'
  | 'card-frame-recovery'
  | 'card-frame-legendary';

type ZenCardMeta = {
  categoryClass: ZenCardCategoryClass;
  frameClass: ZenCardFrameClass;
  categoryLabel: string;
  microCaption: string;
  fallbackGlow: string;
  fallbackAccent: string;
};

const ZEN_SESSIONS = zenSessionsData as ZenSession[];
const ZEN_ABORT_PHRASES = zenAbortPhrasesData as Array<{
  id: string;
  text: string;
  audioFile: string;
}>;
const MUSIC_TRACKS = musicTracksData as MusicTrack[];
const SLOT_ORDER: readonly SlotKey[] = ['open', 'mid', 'end'];
const ZEN_HOLD_STORAGE_KEY = 'zen-hold-enabled';

const ZEN_CARD_META: Record<string, ZenCardMeta> = {
  'morning-boot': {
    categoryClass: 'cat-system',
    frameClass: 'card-frame-system',
    categoryLabel: 'System Control',
    microCaption:
      'Avvio a freddo senza caffè bollente: carica prima la pazienza, poi Microsoft Teams.',
    fallbackGlow: 'rgba(167, 139, 250, 0.28)',
    fallbackAccent: '#A78BFA',
  },
  'pre-meeting-buffer': {
    categoryClass: 'cat-signal',
    frameClass: 'card-frame-signal',
    categoryLabel: 'Signal Processing',
    microCaption:
      'Pre-carica headroom prima della riunione: così anche alla decima call resti in fascia verde.',
    fallbackGlow: 'rgba(0, 230, 255, 0.28)',
    fallbackAccent: '#00E6FF',
  },
  'emergency-cooling': {
    categoryClass: 'cat-recovery',
    frameClass: 'card-frame-recovery',
    categoryLabel: 'Recovery Protocol',
    microCaption:
      'Quando il mic sfiora il rosso e qualcuno dice «è una modifica da cinque minuti».',
    fallbackGlow: 'rgba(16, 185, 129, 0.28)',
    fallbackAccent: '#10B981',
  },
  'incremental-peace': {
    categoryClass: 'cat-legendary',
    frameClass: 'card-frame-legendary',
    categoryLabel: 'Legendary',
    microCaption:
      'La dottrina ufficiale di Andrea: niente Big Bang, solo calma a piccoli commit.',
    fallbackGlow: 'rgba(212, 175, 55, 0.3)',
    fallbackAccent: '#D4AF37',
  },
  'smart-working-reset': {
    categoryClass: 'cat-recovery',
    frameClass: 'card-frame-recovery',
    categoryLabel: 'Recovery Protocol',
    microCaption:
      'Scollega gli occhi dal monitor: nemmeno la tua CPU gira al 100% tutto il giorno.',
    fallbackGlow: 'rgba(16, 185, 129, 0.28)',
    fallbackAccent: '#10B981',
  },
};

const DEFAULT_CARD_META: ZenCardMeta = {
  categoryClass: 'cat-signal',
  frameClass: 'card-frame-signal',
  categoryLabel: 'Signal Processing',
  microCaption: 'Calibrazione respiratoria incrementale firmata ANDREA DSP™.',
  fallbackGlow: 'rgba(0, 230, 255, 0.25)',
  fallbackAccent: '#00E6FF',
};

type StageAmbience = {
  background: string;
  borderColor: string;
  headerBorderColor: string;
  fullscreenGlow: string;
};

const ZEN_STAGE_AMBIENCE: Record<string, StageAmbience> = {
  'morning-boot': {
    background:
      'radial-gradient(ellipse 84% 58% at 50% 42%, rgba(212, 175, 55, 0.14), rgba(0, 230, 255, 0.08) 38%, rgba(23, 36, 52, 0.9) 66%, rgba(11, 18, 32, 0.99) 100%)',
    borderColor: 'rgba(212, 175, 55, 0.36)',
    headerBorderColor: 'rgba(212, 175, 55, 0.24)',
    fullscreenGlow:
      'radial-gradient(ellipse 90% 60% at 50% 46%, rgba(212, 175, 55, 0.09), rgba(15, 21, 43, 0.35) 55%, rgba(7, 13, 23, 0) 100%)',
  },
  'pre-meeting-buffer': {
    background:
      'radial-gradient(ellipse 86% 58% at 50% 42%, rgba(0, 230, 255, 0.13), rgba(203, 213, 225, 0.06) 40%, rgba(23, 36, 52, 0.9) 66%, rgba(11, 18, 32, 0.99) 100%)',
    borderColor: 'rgba(0, 230, 255, 0.32)',
    headerBorderColor: 'rgba(212, 175, 55, 0.2)',
    fullscreenGlow:
      'radial-gradient(ellipse 90% 60% at 50% 46%, rgba(0, 230, 255, 0.08), rgba(12, 24, 42, 0.35) 55%, rgba(7, 13, 23, 0) 100%)',
  },
  'emergency-cooling': {
    background:
      'radial-gradient(ellipse 88% 60% at 50% 42%, rgba(0, 230, 255, 0.14), rgba(20, 184, 166, 0.09) 42%, rgba(20, 35, 52, 0.9) 68%, rgba(11, 18, 32, 0.99) 100%)',
    borderColor: 'rgba(45, 212, 191, 0.34)',
    headerBorderColor: 'rgba(0, 230, 255, 0.2)',
    fullscreenGlow:
      'radial-gradient(ellipse 90% 60% at 50% 46%, rgba(0, 230, 255, 0.07), rgba(16, 28, 48, 0.32) 55%, rgba(7, 13, 23, 0) 100%)',
  },
  'incremental-peace': {
    background:
      'radial-gradient(ellipse 86% 58% at 50% 42%, rgba(16, 185, 129, 0.14), rgba(212, 175, 55, 0.08) 42%, rgba(21, 36, 50, 0.9) 68%, rgba(11, 18, 32, 0.99) 100%)',
    borderColor: 'rgba(16, 185, 129, 0.34)',
    headerBorderColor: 'rgba(212, 175, 55, 0.24)',
    fullscreenGlow:
      'radial-gradient(ellipse 90% 60% at 50% 46%, rgba(20, 88, 86, 0.14), rgba(10, 28, 38, 0.34) 55%, rgba(7, 13, 23, 0) 100%)',
  },
  'smart-working-reset': {
    background:
      'radial-gradient(ellipse 86% 58% at 50% 42%, rgba(167, 139, 250, 0.14), rgba(212, 175, 55, 0.07) 42%, rgba(22, 31, 56, 0.9) 68%, rgba(11, 18, 32, 0.99) 100%)',
    borderColor: 'rgba(167, 139, 250, 0.34)',
    headerBorderColor: 'rgba(212, 175, 55, 0.22)',
    fullscreenGlow:
      'radial-gradient(ellipse 90% 60% at 50% 46%, rgba(0, 210, 235, 0.07), rgba(6, 22, 36, 0.35) 55%, rgba(7, 13, 23, 0) 100%)',
  },
};

const DEFAULT_STAGE_AMBIENCE: StageAmbience = {
  background:
    'radial-gradient(ellipse 88% 58% at 50% 42%, rgba(0, 230, 255, 0.12), rgba(23, 36, 52, 0.88) 62%, rgba(11, 18, 32, 0.98) 100%)',
  borderColor: 'rgba(212, 175, 55, 0.28)',
  headerBorderColor: 'rgba(212, 175, 55, 0.2)',
  fullscreenGlow:
    'radial-gradient(ellipse 90% 60% at 50% 46%, rgba(0, 230, 255, 0.08), rgba(7, 13, 23, 0) 100%)',
};

function formatMmSs(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatBreathBadge(baseBreath: BreathPattern, holdEnabled: boolean): string {
  if (!holdEnabled) {
    return `${baseBreath.inhaleSec}-${baseBreath.exhaleSec} · Senza apnea`;
  }
  return baseBreath.restSec > 0
    ? `${baseBreath.inhaleSec}-${baseBreath.holdSec}-${baseBreath.exhaleSec}-${baseBreath.restSec}`
    : `${baseBreath.inhaleSec}-${baseBreath.holdSec}-${baseBreath.exhaleSec}`;
}

function drawSessionCues(session: ZenSession): DrawnCue[] {
  const drawn: DrawnCue[] = [];

  for (const slotKey of SLOT_ORDER) {
    const slot = session.slots[slotKey];
    const picked = pickWithoutRecentRepeat(
      slot.variants,
      `zen-${session.id}-${slotKey}`,
    );
    if (picked) {
      drawn.push({
        slot: slotKey,
        atSec: slot.atSec,
        variantId: picked.id,
        text: picked.text,
        audioFile: picked.audioFile,
      });
    }
  }

  return drawn.sort((a, b) => a.atSec - b.atSec);
}

export function getZenSessionTitle(id?: string): string | null {
  return ZEN_SESSIONS.find((s) => s.id === id)?.title ?? null;
}

function resolveSessionById(id?: string): ZenSession | null {
  if (!id) {
    return null;
  }
  return ZEN_SESSIONS.find((s) => s.id === id) ?? null;
}

interface ZenControlPillBarProps {
  compact: boolean;
  voiceEnabled: boolean;
  musicOn: boolean;
  holdEnabled: boolean;
  hoveredControl: string | null;
  onHoverControl: (control: string | null) => void;
  onToggleVoice: () => void;
  onToggleMusic: () => void;
  onToggleHold: () => void;
  onReset: () => void;
}

function ZenControlPillBar({
  compact,
  voiceEnabled,
  musicOn,
  holdEnabled,
  hoveredControl,
  onHoverControl,
  onToggleVoice,
  onToggleMusic,
  onToggleHold,
  onReset,
}: ZenControlPillBarProps) {
  const minBtnH = compact ? 42 : 46;
  const iconSize = compact ? 15 : 16;

  return (
    <nav
      aria-label="Controlli sessione Zen"
      style={{
        width: '100%',
        maxWidth: compact ? 316 : 336,
        margin: '0 auto',
        display: 'grid',
        gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
        alignItems: 'center',
        gap: 2,
        padding: compact ? '3px 5px' : '4px 6px',
        borderRadius: 9999,
        background: compact ? 'rgba(11, 18, 32, 0.76)' : 'rgba(11, 18, 32, 0.84)',
        backdropFilter: 'blur(14px)',
        WebkitBackdropFilter: 'blur(14px)',
        border: '1px solid rgba(212, 175, 55, 0.24)',
        boxShadow:
          '0 12px 30px rgba(2, 6, 14, 0.52), inset 0 1px 0 rgba(255, 255, 255, 0.06)',
      }}
    >
      <button
        type="button"
        onClick={onToggleVoice}
        onMouseEnter={() => onHoverControl('voice')}
        onMouseLeave={() => onHoverControl(null)}
        aria-pressed={voiceEnabled}
        aria-label={
          voiceEnabled
            ? 'Voce guida attiva, premi per disattivare'
            : 'Voce guida disattivata, premi per attivare'
        }
        style={{
          minHeight: minBtnH,
          minWidth: 0,
          padding: '5px 2px',
          borderRadius: 9999,
          border: 'none',
          background:
            hoveredControl === 'voice'
              ? 'rgba(0, 230, 255, 0.12)'
              : voiceEnabled
                ? 'rgba(0, 230, 255, 0.09)'
                : 'transparent',
          color: voiceEnabled ? '#00E6FF' : '#94A3B8',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 3,
          transition: 'background-color 0.18s ease, color 0.18s ease',
        }}
      >
        {voiceEnabled ? (
          <Volume2 size={iconSize} strokeWidth={1.85} aria-hidden="true" />
        ) : (
          <VolumeX size={iconSize} strokeWidth={1.85} aria-hidden="true" />
        )}
        <span
          style={{
            fontSize: '0.58rem',
            fontWeight: 600,
            lineHeight: 1.1,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            maxWidth: '100%',
          }}
        >
          Voce
        </span>
      </button>

      <button
        type="button"
        onClick={onToggleMusic}
        onMouseEnter={() => onHoverControl('music')}
        onMouseLeave={() => onHoverControl(null)}
        aria-pressed={musicOn}
        aria-label={
          musicOn
            ? 'Musica ambient attiva, premi per disattivare'
            : 'Musica ambient disattivata, premi per attivare'
        }
        style={{
          minHeight: minBtnH,
          minWidth: 0,
          padding: '5px 2px',
          borderRadius: 9999,
          border: 'none',
          background:
            hoveredControl === 'music'
              ? 'rgba(212, 175, 55, 0.12)'
              : musicOn
                ? 'rgba(16, 185, 129, 0.1)'
                : 'transparent',
          color: musicOn ? '#34D399' : '#94A3B8',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 3,
          transition: 'background-color 0.18s ease, color 0.18s ease',
        }}
      >
        <Music size={iconSize} strokeWidth={1.85} aria-hidden="true" />
        <span
          style={{
            fontSize: '0.58rem',
            fontWeight: 600,
            lineHeight: 1.1,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            maxWidth: '100%',
          }}
        >
          Musica
        </span>
      </button>

      <button
        type="button"
        onClick={onToggleHold}
        onMouseEnter={() => onHoverControl('hold')}
        onMouseLeave={() => onHoverControl(null)}
        aria-pressed={holdEnabled}
        aria-label={
          holdEnabled
            ? 'Pause e apnea attive, premi per passare a respiro continuo senza apnea'
            : 'Modalità senza apnea attiva, premi per attivare pause e apnea'
        }
        style={{
          minHeight: minBtnH,
          minWidth: 0,
          padding: '5px 2px',
          borderRadius: 9999,
          border: 'none',
          background:
            hoveredControl === 'hold'
              ? 'rgba(212, 175, 55, 0.12)'
              : holdEnabled
                ? 'rgba(212, 175, 55, 0.1)'
                : 'transparent',
          color: holdEnabled ? '#F6E29C' : '#94A3B8',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 3,
          transition: 'background-color 0.18s ease, color 0.18s ease',
        }}
      >
        {holdEnabled ? (
          <Pause size={iconSize} strokeWidth={1.85} aria-hidden="true" />
        ) : (
          <Wind size={iconSize} strokeWidth={1.85} aria-hidden="true" />
        )}
        <span
          style={{
            fontSize: '0.57rem',
            fontWeight: 600,
            lineHeight: 1.1,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            maxWidth: '100%',
          }}
        >
          {holdEnabled ? 'Apnea ON' : 'Apnea OFF'}
        </span>
      </button>

      <button
        type="button"
        onClick={onReset}
        onMouseEnter={() => onHoverControl('reset')}
        onMouseLeave={() => onHoverControl(null)}
        aria-label="Reset sessione"
        style={{
          minHeight: minBtnH,
          minWidth: 0,
          padding: '5px 2px',
          borderRadius: 9999,
          border: 'none',
          background:
            hoveredControl === 'reset' ? 'rgba(212, 175, 55, 0.1)' : 'transparent',
          color: hoveredControl === 'reset' ? '#F6E29C' : '#CBD5E1',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 3,
          transition: 'background-color 0.18s ease, color 0.18s ease',
        }}
      >
        <RotateCcw size={iconSize} strokeWidth={1.85} aria-hidden="true" />
        <span
          style={{
            fontSize: '0.58rem',
            fontWeight: 600,
            lineHeight: 1.1,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            maxWidth: '100%',
          }}
        >
          Reset
        </span>
      </button>
    </nav>
  );
}

export function ZenView({ initialSessionId, onSessionChange }: ZenViewProps) {
  const { play, stop: stopAudio } = useAudioCue();
  const lastInitialRef = useRef<string | undefined>(initialSessionId);

  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(() => {
    const match = resolveSessionById(initialSessionId);
    return match ? match.id : null;
  });

  const activeSession = useMemo(
    () => (selectedSessionId ? resolveSessionById(selectedSessionId) : null),
    [selectedSessionId],
  );

  const [holdEnabled, setHoldEnabled] = useState<boolean>(() => {
    const stored = safeGetJson<unknown>(ZEN_HOLD_STORAGE_KEY, true);
    return typeof stored === 'boolean' ? stored : true;
  });

  const [running, setRunning] = useState<boolean>(false);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(true);
  const [musicState, setMusicState] = useState<MusicState>(() => getMusicState());
  const [drawnCues, setDrawnCues] = useState<DrawnCue[]>(() =>
    activeSession ? drawSessionCues(activeSession) : [],
  );
  const [activeCueText, setActiveCueText] = useState<string | null>(null);
  const [abortModalText, setAbortModalText] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [hoveredControl, setHoveredControl] = useState<string | null>(null);

  const [renderedWhisper, setRenderedWhisper] = useState<string | null>(null);
  const [whisperVisible, setWhisperVisible] = useState<boolean>(true);
  const renderedWhisperRef = useRef<string | null>(null);

  const voiceEnabledRef = useRef<boolean>(voiceEnabled);
  voiceEnabledRef.current = voiceEnabled;

  const musicMutedRef = useRef<boolean>(musicState.muted);
  musicMutedRef.current = musicState.muted;

  const triggeredSlotsRef = useRef<Set<string>>(new Set());
  const sessionStartedRef = useRef<boolean>(false);
  const lastFrameRef = useRef<number | null>(null);

  const effectivePattern = useMemo<BreathPattern>(() => {
    if (!activeSession) {
      return { inhaleSec: 4, holdSec: 0, exhaleSec: 6, restSec: 0 };
    }
    if (holdEnabled) {
      return activeSession.breath;
    }
    return {
      inhaleSec: activeSession.breath.inhaleSec,
      holdSec: 0,
      exhaleSec: activeSession.breath.exhaleSec,
      restSec: 0,
    };
  }, [activeSession, holdEnabled]);

  // Subscribe to ambient music player state
  useEffect(() => {
    return subscribeMusicState((next) => {
      setMusicState(next);
      musicMutedRef.current = next.muted;
    });
  }, []);

  // Sync external initialSessionId changes (e.g. clicking top Zen tab resets to mode list)
  useEffect(() => {
    if (initialSessionId === lastInitialRef.current) {
      return;
    }
    lastInitialRef.current = initialSessionId;

    const resolved = resolveSessionById(initialSessionId);
    if (!resolved) {
      stopAudio();
      stopMusic();
      triggeredSlotsRef.current.clear();
      sessionStartedRef.current = false;
      setRunning(false);
      setElapsedSec(0);
      setActiveCueText(null);
      renderedWhisperRef.current = null;
      setRenderedWhisper(null);
      setHoveredControl(null);
      setSelectedSessionId(null);
      setDrawnCues([]);
      return;
    }

    if (resolved.id === selectedSessionId) {
      return;
    }

    stopAudio();
    stopMusic();
    triggeredSlotsRef.current.clear();
    setRunning(false);
    setElapsedSec(0);
    setActiveCueText(null);
    renderedWhisperRef.current = null;
    setRenderedWhisper(null);
    setHoveredControl(null);
    setSelectedSessionId(resolved.id);
    setDrawnCues(drawSessionCues(resolved));
  }, [initialSessionId, selectedSessionId, stopAudio]);

  // Cleanup audio & ambient music on unmount
  useEffect(() => {
    return () => {
      stopAudio();
      stopMusic();
    };
  }, [stopAudio]);

  // Pure timer loop (React 18 StrictMode safe)
  useEffect(() => {
    if (!running || !activeSession) {
      lastFrameRef.current = null;
      return undefined;
    }

    const durationSec = activeSession.durationSec;
    let rafId = 0;
    lastFrameRef.current = performance.now();

    const tick = (now: number) => {
      const prev = lastFrameRef.current ?? now;
      lastFrameRef.current = now;
      const dtSec = Math.max(0, Math.min(0.25, (now - prev) / 1000));

      setElapsedSec((curr) => Math.min(durationSec, curr + dtSec));
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [running, activeSession]);

  // Trigger slot cues & completion side-effects outside state updater
  useEffect(() => {
    if (!running || !activeSession) {
      return;
    }

    for (const cue of drawnCues) {
      const cueKey = `${cue.slot}-${cue.atSec}`;
      if (elapsedSec >= cue.atSec && !triggeredSlotsRef.current.has(cueKey)) {
        triggeredSlotsRef.current.add(cueKey);
        setActiveCueText(cue.text);

        if (voiceEnabledRef.current) {
          void play({
            audioPath: cue.audioFile,
            fallbackText: cue.text,
          });
        }
      }
    }

    if (elapsedSec >= activeSession.durationSec) {
      sessionStartedRef.current = false;
      setRunning(false);
    }
  }, [running, elapsedSec, activeSession, drawnCues, play]);

  const isCompleted = activeSession
    ? elapsedSec >= activeSession.durationSec
    : false;

  const targetWhisper = useMemo(() => {
    if (!activeSession) {
      return null;
    }
    if (isCompleted) {
      return 'Sessione completata. Respira lento prima di tornare al lavoro.';
    }
    if (activeCueText) {
      return activeCueText;
    }
    if (elapsedSec <= 0.05) {
      return activeSession.subtitle;
    }
    return null;
  }, [activeSession, isCompleted, activeCueText, elapsedSec]);

  // Soft fade cross-transition for whisper guidance text
  useEffect(() => {
    if (!targetWhisper) {
      renderedWhisperRef.current = null;
      setWhisperVisible(false);
      setRenderedWhisper(null);
      return undefined;
    }

    if (renderedWhisperRef.current === null) {
      renderedWhisperRef.current = targetWhisper;
      setRenderedWhisper(targetWhisper);
      setWhisperVisible(true);
      return undefined;
    }

    if (targetWhisper === renderedWhisperRef.current) {
      setWhisperVisible(true);
      return undefined;
    }

    setWhisperVisible(false);
    const timer = window.setTimeout(() => {
      renderedWhisperRef.current = targetWhisper;
      setRenderedWhisper(targetWhisper);
      setWhisperVisible(true);
    }, 180);

    return () => {
      window.clearTimeout(timer);
    };
  }, [targetWhisper]);

  const handleSelectSession = useCallback(
    (session: ZenSession) => {
      stopAudio();
      stopMusic();
      triggeredSlotsRef.current.clear();
      sessionStartedRef.current = false;
      setRunning(false);
      setElapsedSec(0);
      setActiveCueText(null);
      renderedWhisperRef.current = null;
      setRenderedWhisper(null);
      setHoveredControl(null);
      setSelectedSessionId(session.id);
      setDrawnCues(drawSessionCues(session));
      lastInitialRef.current = session.id;
      onSessionChange?.(session.id);
    },
    [onSessionChange, stopAudio],
  );

  const triggerAbortEasterEgg = useCallback((): string | null => {
    if (
      !activeSession ||
      !sessionStartedRef.current ||
      elapsedSec >= activeSession.durationSec - 2 ||
      ZEN_ABORT_PHRASES.length === 0
    ) {
      return null;
    }
    sessionStartedRef.current = false;
    const picked = pickWithoutRecentRepeat(ZEN_ABORT_PHRASES, 'zen-abort', 0.5);
    if (!picked) {
      return null;
    }
    if (voiceEnabledRef.current) {
      void play({
        audioPath: picked.audioFile,
        fallbackText: picked.text,
      });
    }
    setAbortModalText(picked.text);
    return picked.text;
  }, [activeSession, elapsedSec, play]);

  const handleCloseAbortModal = useCallback(() => {
    stopAudio();
    setAbortModalText(null);
  }, [stopAudio]);

  const handleBackToModes = useCallback(() => {
    stopAudio();
    stopMusic();
    triggerAbortEasterEgg();
    triggeredSlotsRef.current.clear();
    setRunning(false);
    setElapsedSec(0);
    setActiveCueText(null);
    renderedWhisperRef.current = null;
    setRenderedWhisper(null);
    setHoveredControl(null);
    setSelectedSessionId(null);
    lastInitialRef.current = undefined;
    onSessionChange?.(undefined);
  }, [onSessionChange, stopAudio, triggerAbortEasterEgg]);

  const handleToggleRun = useCallback(() => {
    if (!activeSession) {
      return;
    }

    if (running) {
      setRunning(false);
      stopAudio();
      stopMusic();
      triggerAbortEasterEgg();
      return;
    }

    const isFreshStart =
      elapsedSec <= 0.05 || elapsedSec >= activeSession.durationSec;
    if (isFreshStart) {
      triggeredSlotsRef.current.clear();
      setElapsedSec(0);
      setActiveCueText(null);
      setDrawnCues(drawSessionCues(activeSession));
    }

    setAbortModalText(null);
    sessionStartedRef.current = true;
    setRunning(true);
    if (!musicMutedRef.current) {
      const sessionTrack = MUSIC_TRACKS.find((t) => t.id === activeSession.id);
      if (sessionTrack) {
        void startSessionMusic(sessionTrack);
      }
    }
  }, [activeSession, running, elapsedSec, stopAudio, triggerAbortEasterEgg]);

  const handleReset = useCallback(() => {
    if (!activeSession) {
      return;
    }
    setRunning(false);
    stopAudio();
    stopMusic();
    triggerAbortEasterEgg();
    triggeredSlotsRef.current.clear();
    setElapsedSec(0);
    setActiveCueText(null);
    setDrawnCues(drawSessionCues(activeSession));
  }, [activeSession, stopAudio, triggerAbortEasterEgg]);

  const handleToggleVoice = useCallback(() => {
    setVoiceEnabled((prev) => {
      const next = !prev;
      voiceEnabledRef.current = next;
      if (!next) {
        stopAudio();
      }
      return next;
    });
  }, [stopAudio]);

  const handleToggleMusic = useCallback(() => {
    const nextMuted = !musicMutedRef.current;
    musicMutedRef.current = nextMuted;
    setMusicMuted(nextMuted);
    if (!nextMuted && running && !musicState.playing && activeSession) {
      const sessionTrack = MUSIC_TRACKS.find((t) => t.id === activeSession.id);
      if (sessionTrack) {
        void startSessionMusic(sessionTrack);
      }
    }
  }, [running, musicState.playing, activeSession]);

  const handleToggleHold = useCallback(() => {
    setHoldEnabled((prev) => {
      const next = !prev;
      safeSetJson(ZEN_HOLD_STORAGE_KEY, next);
      return next;
    });
  }, []);

  // Allow Escape key to exit fullscreen active meditation cleanly into paused view
  useEffect(() => {
    if (!running) {
      return undefined;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        handleToggleRun();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [running, handleToggleRun]);

  const markImageFailed = useCallback((id: string) => {
    setFailedImages((prev) => (prev[id] ? prev : { ...prev, [id]: true }));
  }, []);

  const abortModal = abortModalText ? (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Sessione Zen interrotta"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
        background: 'rgba(5, 9, 18, 0.78)',
        backdropFilter: 'blur(10px)',
        WebkitBackdropFilter: 'blur(10px)',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 380,
          borderRadius: 18,
          padding: '22px 20px 18px',
          background:
            'linear-gradient(160deg, rgba(23, 36, 52, 0.98) 0%, rgba(11, 18, 32, 0.99) 100%)',
          border: '1px solid rgba(212, 175, 55, 0.55)',
          boxShadow:
            '0 24px 64px rgba(0, 0, 0, 0.72), 0 0 28px rgba(212, 175, 55, 0.14), inset 0 1px 0 rgba(246, 226, 156, 0.18)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          gap: 14,
        }}
      >
        <span
          className="mono"
          style={{
            fontSize: '0.68rem',
            fontWeight: 700,
            letterSpacing: '0.16em',
            textTransform: 'uppercase',
            color: '#D4AF37',
          }}
        >
          ANDREA DSP™ · SESSIONE INTERROTTA
        </span>
        <p
          style={{
            margin: 0,
            color: '#F1F5F9',
            fontSize: '1.02rem',
            fontWeight: 600,
            lineHeight: 1.5,
          }}
        >
          «{abortModalText}»
        </p>
        <button
          type="button"
          className="btn btn-primary"
          onClick={handleCloseAbortModal}
          style={{
            minWidth: 120,
            justifyContent: 'center',
            marginTop: 4,
          }}
        >
          OK
        </button>
      </div>
    </div>
  ) : null;

  // STEP 1: Mode Selection First (Illustrated 16:9 ANDREA DSP™ Cards)
  if (!activeSession) {
    return (
      <div className="stack">
        {abortModal}
        <section className="panel stack zen-select" style={{ gap: 14 }}>
          <div className="panel-header" style={{ marginBottom: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <span
                aria-hidden="true"
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 12,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background:
                    'radial-gradient(circle at 30% 25%, rgba(0, 230, 255, 0.22), rgba(23, 36, 52, 0.92))',
                  border: '1px solid rgba(212, 175, 55, 0.42)',
                  color: '#00E6FF',
                  flexShrink: 0,
                }}
              >
                <Wind size={18} strokeWidth={1.9} />
              </span>
              <div style={{ minWidth: 0 }}>
                <p className="panel-subtitle zen-select-sub">
                  Scegli una modalità prima di iniziare la sessione
                </p>
              </div>
            </div>

            <span className="badge badge-gold">
              <Sparkles size={13} style={{ color: '#D4AF37' }} aria-hidden="true" />
              <span>{ZEN_SESSIONS.length} modalità · 55 voci</span>
            </span>
          </div>

          <div className="zen-mode-grid">
            {ZEN_SESSIONS.map((session, idx) => {
              const durationLabel =
                session.durationSec % 60 === 0
                  ? `${session.durationSec / 60} min`
                  : `${session.durationSec}s`;
              const cardMeta = ZEN_CARD_META[session.id] ?? DEFAULT_CARD_META;
              const imgFailed = Boolean(failedImages[session.id]);
              const isLegendary = cardMeta.categoryClass === 'cat-legendary';
              const serialCode = `${String(idx + 1).padStart(2, '0')}/${String(ZEN_SESSIONS.length).padStart(2, '0')}`;

              return (
                <button
                  key={session.id}
                  type="button"
                  className={`media-card ${cardMeta.frameClass}`}
                  onClick={() => handleSelectSession(session)}
                >
                  <div className="card-frame-inner">
                    <div className="media-card-thumb">
                      {!imgFailed ? (
                        <img
                          src={`${import.meta.env.BASE_URL}assets/zen/${session.id}.jpg`}
                          alt={session.title}
                          loading="lazy"
                          onError={() => markImageFailed(session.id)}
                        />
                      ) : (
                        <div
                          aria-hidden="true"
                          style={{
                            width: '100%',
                            height: '100%',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            background: `radial-gradient(circle at 70% 30%, ${cardMeta.fallbackGlow}, transparent 58%), linear-gradient(145deg, #172434 0%, #0B1220 100%)`,
                            position: 'relative',
                          }}
                        >
                          <svg
                            viewBox="0 0 320 180"
                            width="100%"
                            height="100%"
                            preserveAspectRatio="xMidYMid slice"
                          >
                            <circle
                              cx="160"
                              cy="90"
                              r="54"
                              fill="none"
                              stroke={cardMeta.fallbackAccent}
                              strokeOpacity="0.32"
                              strokeWidth="1.5"
                            />
                            <circle
                              cx="160"
                              cy="90"
                              r="34"
                              fill="none"
                              stroke="#D4AF37"
                              strokeOpacity="0.4"
                              strokeWidth="1"
                              strokeDasharray="4 4"
                            />
                            <path
                              d="M 40 94 Q 100 54 160 94 T 280 94"
                              fill="none"
                              stroke={cardMeta.fallbackAccent}
                              strokeOpacity="0.55"
                              strokeWidth="2"
                            />
                          </svg>
                        </div>
                      )}

                      {/* Top overlay bar: Category Badge + Duration */}
                      <div
                        style={{
                          position: 'absolute',
                          top: 9,
                          left: 9,
                          right: 9,
                          zIndex: 2,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
                        }}
                      >
                        <span className={cardMeta.categoryClass}>
                          {isLegendary && <span aria-hidden="true">★★★★★</span>}
                          <span>{cardMeta.categoryLabel}</span>
                        </span>

                        <span
                          className="mono"
                          style={{
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            padding: '3px 9px',
                            borderRadius: 999,
                            background: 'rgba(11, 18, 32, 0.84)',
                            border: '1px solid rgba(212, 175, 55, 0.45)',
                            color: '#F6E29C',
                            backdropFilter: 'blur(6px)',
                            WebkitBackdropFilter: 'blur(6px)',
                            flexShrink: 0,
                          }}
                        >
                          {durationLabel}
                        </span>
                      </div>
                    </div>

                    <div className="media-card-body">
                      <div className="row-between" style={{ width: '100%', flexWrap: 'nowrap' }}>
                        <span
                          className="collector-title"
                          style={{
                            fontSize: '0.92rem',
                            minWidth: 0,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {session.title}
                        </span>
                        <ChevronRight
                          size={16}
                          style={{ color: cardMeta.fallbackAccent, flexShrink: 0 }}
                          aria-hidden="true"
                        />
                      </div>

                      <hr className="collector-divider" />

                      <p
                        className="zen-card-sub"
                        style={{
                          margin: 0,
                          fontSize: '0.8rem',
                          lineHeight: 1.4,
                          color: '#94A3B8',
                        }}
                      >
                        {session.subtitle}
                      </p>

                      <p
                        className="collector-tagline"
                        style={{
                          marginTop: 1,
                          padding: '5px 8px',
                          borderLeft: `2px solid ${cardMeta.fallbackAccent}`,
                          background: 'rgba(255, 255, 255, 0.03)',
                          borderRadius: '0 8px 8px 0',
                          fontSize: '0.74rem',
                        }}
                      >
                        «{cardMeta.microCaption}»
                      </p>

                      <div className="row zen-card-chips" style={{ gap: 6, marginTop: 2 }}>
                        <span
                          className="mono"
                          style={{
                            fontSize: '0.68rem',
                            fontWeight: 600,
                            padding: '3px 8px',
                            borderRadius: 999,
                            border: '1px solid rgba(0, 230, 255, 0.25)',
                            background: 'rgba(11, 18, 32, 0.72)',
                            color: '#B8F8FF',
                          }}
                        >
                          Respiro {formatBreathBadge(session.breath, holdEnabled)}
                        </span>
                        <span
                          className="mono"
                          style={{
                            fontSize: '0.68rem',
                            fontWeight: 600,
                            padding: '3px 8px',
                            borderRadius: 999,
                            border: '1px solid rgba(212, 175, 55, 0.28)',
                            background: 'rgba(11, 18, 32, 0.72)',
                            color: '#CBD5E1',
                          }}
                        >
                          {formatMmSs(session.durationSec)}
                        </span>
                      </div>

                      <div className="collector-footer">
                        <span>ANDREA DSP™ · {serialCode}</span>
                        {isLegendary && (
                          <span className="collector-stars" aria-label="5 stelle Legendary">
                            ★★★★★
                          </span>
                        )}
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

  const musicOn = !musicState.muted;
  const isFreshPreStart =
    !isCompleted && !activeCueText && elapsedSec <= 0.05;
  const stageAmbience =
    ZEN_STAGE_AMBIENCE[activeSession.id] ?? DEFAULT_STAGE_AMBIENCE;
  const remainingSec = Math.max(0, activeSession.durationSec - elapsedSec);
  const breathBadgeText = formatBreathBadge(activeSession.breath, holdEnabled);

  // STEP 2A: Minimal Fullscreen Immersive Meditation View when running === true
  if (running) {
    return (
      <section
        aria-label={`Sessione Zen attiva: ${activeSession.title}`}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 900,
          backgroundColor: '#070D17',
          backgroundImage: stageAmbience.fullscreenGlow,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          alignItems: 'center',
          paddingTop: 'max(12px, env(safe-area-inset-top))',
          paddingBottom: 'max(14px, env(safe-area-inset-bottom))',
          paddingLeft: 'max(14px, env(safe-area-inset-left))',
          paddingRight: 'max(14px, env(safe-area-inset-right))',
          overflowY: 'auto',
          overflowX: 'hidden',
        }}
      >
        {/* Discreet Top Bar: Session Title + Breath Badge + Remaining MM:SS + Close X */}
        <header
          style={{
            width: '100%',
            maxWidth: 440,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            padding: '2px 4px',
            minWidth: 0,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              minWidth: 0,
              flex: 1,
            }}
          >
            <span
              style={{
                fontSize: '0.88rem',
                fontWeight: 600,
                letterSpacing: '0.01em',
                color: 'rgba(226, 232, 240, 0.88)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {activeSession.title}
            </span>
            <span
              className="mono"
              style={{
                fontSize: '0.65rem',
                fontWeight: 600,
                padding: '2px 7px',
                borderRadius: 999,
                background: 'rgba(15, 24, 38, 0.72)',
                border: holdEnabled
                  ? '1px solid rgba(212, 175, 55, 0.28)'
                  : '1px solid rgba(0, 230, 255, 0.28)',
                color: holdEnabled ? '#F6E29C' : '#BAE6FD',
                flexShrink: 0,
                whiteSpace: 'nowrap',
              }}
            >
              {breathBadgeText}
            </span>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              flexShrink: 0,
            }}
          >
            <span
              className="mono"
              aria-label={`Tempo residuo ${formatMmSs(remainingSec)}`}
              style={{
                fontSize: '0.82rem',
                fontWeight: 500,
                color: 'rgba(246, 226, 156, 0.88)',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {formatMmSs(remainingSec)}
            </span>

            <button
              type="button"
              onClick={handleBackToModes}
              onMouseEnter={() => setHoveredControl('close')}
              onMouseLeave={() => setHoveredControl(null)}
              aria-label="Esci dalla sessione Zen"
              style={{
                width: 36,
                height: 36,
                borderRadius: '9999px',
                border: '1px solid rgba(148, 163, 184, 0.24)',
                background:
                  hoveredControl === 'close'
                    ? 'rgba(226, 232, 240, 0.14)'
                    : 'rgba(15, 24, 38, 0.65)',
                color: hoveredControl === 'close' ? '#FFFFFF' : '#CBD5E1',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'background-color 0.18s ease, color 0.18s ease',
              }}
            >
              <X size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Center Expansive 3D/Volumetric Breathing Stage */}
        <div
          style={{
            flex: '1 1 auto',
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            minWidth: 0,
          }}
        >
          <BreathingOrb
            pattern={effectivePattern}
            running={running}
            elapsedSec={elapsedSec}
            theme={activeSession.id}
            onToggleRun={handleToggleRun}
          />
        </div>

        {/* Discreet Bottom Whisper + Minimal 5-Button Audio/Apnea/Reset Pill Bar */}
        <div
          style={{
            width: '100%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <div
            style={{
              minHeight: 40,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '0 12px',
            }}
          >
            {renderedWhisper && (
              <p
                aria-live="polite"
                style={{
                  margin: 0,
                  maxWidth: 340,
                  textAlign: 'center',
                  fontSize: '0.89rem',
                  lineHeight: 1.45,
                  fontWeight: 400,
                  letterSpacing: '0.01em',
                  color: 'rgba(226, 232, 240, 0.9)',
                  opacity: whisperVisible ? 1 : 0,
                  transform: whisperVisible ? 'translateY(0)' : 'translateY(4px)',
                  transition: 'opacity 520ms ease, transform 520ms ease',
                }}
              >
                {renderedWhisper}
              </p>
            )}
          </div>

          <ZenControlPillBar
            compact={true}
            voiceEnabled={voiceEnabled}
            musicOn={musicOn}
            holdEnabled={holdEnabled}
            hoveredControl={hoveredControl}
            onHoverControl={setHoveredControl}
            onToggleVoice={handleToggleVoice}
            onToggleMusic={handleToggleMusic}
            onToggleHold={handleToggleHold}
            onReset={handleReset}
          />
        </div>
      </section>
    );
  }

  // STEP 2B: Pre-Start / Paused / Completed View
  return (
    <section
      className="zen-session"
      aria-label={`Sessione Zen: ${activeSession.title}`}
      style={{
        position: 'relative',
        borderRadius: 22,
        padding: '8px 10px 16px',
        border: `1px solid ${stageAmbience.borderColor}`,
        background: stageAmbience.background,
        boxShadow:
          '0 22px 52px rgba(2, 6, 14, 0.55), inset 0 1px 0 rgba(226, 232, 240, 0.08)',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        gap: 10,
        minHeight: 'min(580px, calc(100dvh - 154px))',
        overflow: 'hidden',
        minWidth: 0,
        transition: 'background 0.4s ease, border-color 0.4s ease',
      }}
    >
      {/* Thin Top Bar: <- Modalità · Session Title · Schema Badge + MM:SS */}
      <header
        className="zen-session-top"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          paddingBottom: 8,
          borderBottom: `1px solid ${stageAmbience.headerBorderColor}`,
          minWidth: 0,
        }}
      >
        <button
          type="button"
          onClick={handleBackToModes}
          onMouseEnter={() => setHoveredControl('back')}
          onMouseLeave={() => setHoveredControl(null)}
          style={{
            minHeight: 44,
            padding: '6px 8px',
            borderRadius: 999,
            border: '1px solid transparent',
            background:
              hoveredControl === 'back'
                ? 'rgba(212, 175, 55, 0.1)'
                : 'transparent',
            color: hoveredControl === 'back' ? '#F6E29C' : '#CBD5E1',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            fontSize: '0.82rem',
            fontWeight: 500,
            flexShrink: 0,
            whiteSpace: 'nowrap',
            transition: 'color 0.18s ease, background-color 0.18s ease',
          }}
        >
          <ArrowLeft size={15} strokeWidth={1.9} aria-hidden="true" />
          <span>Modalità</span>
        </button>

        <div
          className="zen-inner-title"
          style={{
            flex: 1,
            minWidth: 0,
            textAlign: 'center',
            fontSize: '0.88rem',
            fontWeight: 600,
            letterSpacing: '0.01em',
            color: '#E2E8F0',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            padding: '0 4px',
          }}
        >
          {activeSession.title}
        </div>

        <div
          className="mono"
          style={{
            fontSize: '0.78rem',
            fontWeight: 500,
            color: '#F6E29C',
            flexShrink: 0,
            whiteSpace: 'nowrap',
            paddingRight: 4,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {formatMmSs(remainingSec)}
        </div>
      </header>

      {/* Clear Interactive Breath Schema Badge (with/without Apnea) */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          marginTop: -2,
        }}
      >
        <button
          type="button"
          onClick={handleToggleHold}
          aria-pressed={holdEnabled}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '4px 11px',
            borderRadius: 999,
            border: holdEnabled
              ? '1px solid rgba(212, 175, 55, 0.36)'
              : '1px solid rgba(0, 230, 255, 0.36)',
            background: holdEnabled
              ? 'rgba(212, 175, 55, 0.1)'
              : 'rgba(0, 230, 255, 0.09)',
            color: holdEnabled ? '#F6E29C' : '#BAE6FD',
            fontSize: '0.7rem',
            fontWeight: 600,
            letterSpacing: '0.02em',
            transition: 'all 0.2s ease',
          }}
        >
          <span className="mono">{breathBadgeText}</span>
        </button>
      </div>

      {/* Center Volumetric Breathing Stage */}
      <div
        className="zen-stage"
        style={{
          flex: '1 1 auto',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '2px 0',
          minWidth: 0,
        }}
      >
        <BreathingOrb
          fill
          pattern={effectivePattern}
          running={running}
          elapsedSec={elapsedSec}
          theme={activeSession.id}
          onToggleRun={handleToggleRun}
        />
      </div>

      {/* Whisper Guidance Cue Below the Orb */}
      <div
        className="zen-whisper"
        style={{
          minHeight: 44,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '0 10px',
        }}
      >
        {renderedWhisper && (
          <p
            aria-live="polite"
            style={{
              margin: 0,
              maxWidth: 340,
              textAlign: 'center',
              fontSize: '0.9rem',
              lineHeight: 1.48,
              fontWeight: 400,
              letterSpacing: '0.01em',
              color: isCompleted
                ? '#A7F3D0'
                : isFreshPreStart
                  ? 'rgba(203, 213, 225, 0.72)'
                  : 'rgba(226, 232, 240, 0.94)',
              opacity: whisperVisible ? 1 : 0,
              transform: whisperVisible ? 'translateY(0)' : 'translateY(4px)',
              transition: 'opacity 520ms ease, transform 520ms ease',
            }}
          >
            {renderedWhisper}
          </p>
        )}
      </div>

      {/* Bottom Slim Dark-Glass Pill Bar + Subtle Track Info */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 8,
          width: '100%',
        }}
      >
        <ZenControlPillBar
          compact={false}
          voiceEnabled={voiceEnabled}
          musicOn={musicOn}
          holdEnabled={holdEnabled}
          hoveredControl={hoveredControl}
          onHoverControl={setHoveredControl}
          onToggleVoice={handleToggleVoice}
          onToggleMusic={handleToggleMusic}
          onToggleHold={handleToggleHold}
          onReset={handleReset}
        />

        {(musicState.currentTrack || !musicState.available) && (
          <div
            className="mono"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 5,
              fontSize: '0.68rem',
              color: musicState.currentTrack
                ? 'rgba(203, 213, 225, 0.78)'
                : 'rgba(212, 175, 55, 0.85)',
              textAlign: 'center',
            }}
          >
            {musicState.currentTrack ? (
              <>
                <Music size={11} aria-hidden="true" />
                <span>{musicState.currentTrack.title}</span>
              </>
            ) : (
              <span>Carica public/audio/music/{activeSession.id}.mp3</span>
            )}
          </div>
        )}
      </div>
      {abortModal}
    </section>
  );
}
