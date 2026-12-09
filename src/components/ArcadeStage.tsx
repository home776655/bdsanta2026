import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import {
  Gamepad2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { useGamepadConnected } from '../hooks/useGamepad';

export interface ArcadeStageProps {
  title: string;
  subtitle?: string;
  tutorialHint?: string;
  paused?: boolean;
  onTogglePause?: () => void;
  onRestart?: () => void;
  preferLandscape?: boolean;
  overlayControls?: ReactNode;
  hudTop?: ReactNode;
  children: ReactNode;
}

interface FullscreenCapableElement extends HTMLDivElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

interface FullscreenCapableDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface LockableScreenOrientation {
  lock?: (orientation: 'landscape' | 'portrait' | 'any' | 'natural') => Promise<void>;
  unlock?: () => void;
}

const TUTORIAL_AUTO_DISMISS_MS = 6500;

const STAGE_GUARD_STYLE: CSSProperties = {
  touchAction: 'none',
  overscrollBehavior: 'contain',
  userSelect: 'none',
  WebkitUserSelect: 'none',
};

const COMPACT_ACTION_BTN_STYLE: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 5,
  padding: '6px 10px',
  borderRadius: 999,
  border: '1px solid rgba(212, 175, 55, 0.34)',
  background: 'rgba(11, 18, 32, 0.84)',
  color: '#E2E8F0',
  fontSize: '0.76rem',
  fontWeight: 700,
  letterSpacing: '0.02em',
  lineHeight: 1.1,
  backdropFilter: 'blur(10px)',
  WebkitBackdropFilter: 'blur(10px)',
  cursor: 'pointer',
  touchAction: 'manipulation',
};

function getNativeFullscreenElement(): Element | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const doc = document as FullscreenCapableDocument;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

export function ArcadeStage({
  title,
  subtitle,
  tutorialHint,
  paused = false,
  onTogglePause,
  onRestart,
  preferLandscape = false,
  overlayControls,
  hudTop,
  children,
}: ArcadeStageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState<boolean>(false);
  const [isCssFullscreen, setIsCssFullscreen] = useState<boolean>(false);
  const [hintDismissed, setHintDismissed] = useState<boolean>(false);
  const gamepadConnected = useGamepadConnected();

  const isFullscreen = isNativeFullscreen || isCssFullscreen;

  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const onTogglePauseRef = useRef(onTogglePause);
  onTogglePauseRef.current = onTogglePause;

  const isFullscreenRef = useRef(isFullscreen);
  isFullscreenRef.current = isFullscreen;

  const tryUnlockOrientation = useCallback(() => {
    if (typeof screen === 'undefined') {
      return;
    }
    try {
      const orientation = screen.orientation as LockableScreenOrientation | undefined;
      orientation?.unlock?.();
    } catch {
      // Orientation unlock is best-effort across platforms.
    }
  }, []);

  const tryLockLandscape = useCallback(async () => {
    if (!preferLandscape || typeof screen === 'undefined') {
      return;
    }
    try {
      const orientation = screen.orientation as LockableScreenOrientation | undefined;
      if (orientation && typeof orientation.lock === 'function') {
        await orientation.lock('landscape');
      }
    } catch {
      // iOS Safari & desktop browsers may reject orientation.lock; ignore gracefully.
    }
  }, [preferLandscape]);

  const exitFullscreen = useCallback(async () => {
    setIsCssFullscreen(false);
    tryUnlockOrientation();

    if (typeof document === 'undefined') {
      return;
    }
    const doc = document as FullscreenCapableDocument;
    if (getNativeFullscreenElement()) {
      try {
        if (typeof doc.exitFullscreen === 'function') {
          await doc.exitFullscreen();
        } else if (typeof doc.webkitExitFullscreen === 'function') {
          await doc.webkitExitFullscreen();
        }
      } catch {
        // Ignore exit failures if browser already exited.
      }
    }
  }, [tryUnlockOrientation]);

  const enterFullscreen = useCallback(async () => {
    const el = stageRef.current as FullscreenCapableElement | null;
    if (!el) {
      return;
    }

    let enteredNative = false;
    try {
      if (typeof el.requestFullscreen === 'function') {
        await el.requestFullscreen();
        enteredNative = true;
      } else if (typeof el.webkitRequestFullscreen === 'function') {
        await el.webkitRequestFullscreen();
        enteredNative = true;
      }
    } catch {
      enteredNative = false;
    }

    if (enteredNative) {
      setIsCssFullscreen(false);
      await tryLockLandscape();
    } else {
      // Fallback for iOS Safari / restricted webviews lacking Fullscreen API.
      setIsCssFullscreen(true);
      await tryLockLandscape();
    }
  }, [tryLockLandscape]);

  const handleToggleFullscreen = useCallback(() => {
    if (isFullscreen) {
      void exitFullscreen();
    } else {
      void enterFullscreen();
    }
  }, [enterFullscreen, exitFullscreen, isFullscreen]);

  // Sync native fullscreen changes (e.g., browser Escape or gesture exit).
  useEffect(() => {
    if (typeof document === 'undefined') {
      return undefined;
    }

    const handleFullscreenChange = () => {
      const active = getNativeFullscreenElement() === stageRef.current;
      setIsNativeFullscreen(active);
      if (!active) {
        tryUnlockOrientation();
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
    };
  }, [tryUnlockOrientation]);

  // Lock body scroll while CSS fullscreen fallback is active on mobile/iOS.
  useEffect(() => {
    if (!isCssFullscreen || typeof document === 'undefined') {
      return undefined;
    }
    const prevOverflow = document.body.style.overflow;
    const prevOverscroll = document.body.style.overscrollBehavior;
    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'contain';
    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.style.overscrollBehavior = prevOverscroll;
    };
  }, [isCssFullscreen]);

  // Auto-pause when tab/app goes to background.
  useEffect(() => {
    if (typeof document === 'undefined') {
      return undefined;
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden' && !pausedRef.current) {
        onTogglePauseRef.current?.();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // Keyboard shortcuts: P toggles pause; Escape exits fullscreen or pauses.
  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }

      if (e.key === 'p' || e.key === 'P') {
        if (onTogglePauseRef.current) {
          e.preventDefault();
          onTogglePauseRef.current();
        }
        return;
      }

      if (e.key === 'Escape') {
        if (isFullscreenRef.current) {
          e.preventDefault();
          void exitFullscreen();
        } else if (onTogglePauseRef.current) {
          e.preventDefault();
          onTogglePauseRef.current();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [exitFullscreen]);

  // Reset & auto-dismiss tutorial hint pill.
  useEffect(() => {
    setHintDismissed(false);
    if (!tutorialHint) {
      return undefined;
    }
    const timerId = window.setTimeout(() => {
      setHintDismissed(true);
    }, TUTORIAL_AUTO_DISMISS_MS);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [tutorialHint]);

  const showTutorialPill = Boolean(tutorialHint) && !hintDismissed;

  const fullscreenContainerStyle: CSSProperties = isFullscreen
    ? {
        position: 'fixed',
        inset: 0,
        zIndex: 950,
        background: '#070D17',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        width: '100vw',
        height: '100dvh',
        ...STAGE_GUARD_STYLE,
      }
    : {
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        width: '100%',
        ...STAGE_GUARD_STYLE,
      };

  const renderActionButtons = (fullscreenMode: boolean) => (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        flexWrap: 'wrap',
        justifyContent: 'flex-end',
      }}
    >
      {gamepadConnected && (
        <span
          title="Gamepad rilevato"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            padding: '5px 8px',
            borderRadius: 999,
            border: '1px solid rgba(0, 230, 255, 0.42)',
            background: 'rgba(0, 230, 255, 0.12)',
            color: '#00E6FF',
            fontSize: '0.7rem',
            fontWeight: 700,
          }}
        >
          <Gamepad2 size={13} aria-hidden="true" />
          <span>PAD</span>
        </span>
      )}

      {onTogglePause && (
        <button
          type="button"
          onClick={onTogglePause}
          aria-label={paused ? 'Riprendi partita' : 'Metti in pausa'}
          style={{
            ...COMPACT_ACTION_BTN_STYLE,
            borderColor: paused
              ? 'rgba(0, 230, 255, 0.56)'
              : 'rgba(212, 175, 55, 0.34)',
            color: paused ? '#00E6FF' : '#E2E8F0',
          }}
        >
          {paused ? (
            <Play size={13} aria-hidden="true" />
          ) : (
            <Pause size={13} aria-hidden="true" />
          )}
          <span>{paused ? 'Riprendi' : 'Pausa'}</span>
        </button>
      )}

      {onRestart && (
        <button
          type="button"
          onClick={onRestart}
          aria-label="Riavvia partita"
          style={COMPACT_ACTION_BTN_STYLE}
        >
          <RotateCcw size={13} aria-hidden="true" />
          <span>Riavvia</span>
        </button>
      )}

      <button
        type="button"
        onClick={handleToggleFullscreen}
        aria-label={fullscreenMode ? 'Esci da schermo intero' : 'Schermo intero'}
        style={{
          ...COMPACT_ACTION_BTN_STYLE,
          borderColor: fullscreenMode
            ? 'rgba(239, 68, 68, 0.48)'
            : 'rgba(0, 230, 255, 0.44)',
          color: fullscreenMode ? '#FCA5A5' : '#00E6FF',
        }}
      >
        {fullscreenMode ? (
          <>
            <Minimize2 size={13} aria-hidden="true" />
            <span>Esci</span>
          </>
        ) : (
          <>
            <Maximize2 size={13} aria-hidden="true" />
            <span>Schermo Intero</span>
          </>
        )}
      </button>
    </div>
  );

  const tutorialPill = showTutorialPill ? (
    <button
      type="button"
      onClick={() => setHintDismissed(true)}
      aria-label="Chiudi suggerimento comandi"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 7,
        maxWidth: 'min(92vw, 520px)',
        padding: '6px 12px',
        borderRadius: 999,
        border: '1px solid rgba(0, 230, 255, 0.38)',
        background: 'rgba(11, 18, 32, 0.88)',
        color: '#E2E8F0',
        fontSize: '0.76rem',
        fontWeight: 600,
        lineHeight: 1.25,
        boxShadow: '0 8px 24px rgba(2, 6, 14, 0.55)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        cursor: 'pointer',
        pointerEvents: 'auto',
        textAlign: 'left',
      }}
    >
      <Sparkles size={13} color="#00E6FF" style={{ flexShrink: 0 }} aria-hidden="true" />
      <span>{tutorialHint}</span>
      <X size={13} color="#94A3B8" style={{ flexShrink: 0 }} aria-hidden="true" />
    </button>
  ) : null;

  if (isFullscreen) {
    return (
      <div
        ref={stageRef}
        className="arcade-stage arcade-stage--fullscreen"
        style={fullscreenContainerStyle}
      >
        {/* Fullscreen Game Viewport filling 100% */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            display: 'flex',
            alignItems: 'stretch',
            justifyContent: 'stretch',
            overflow: 'hidden',
            ...STAGE_GUARD_STYLE,
          }}
        >
          {children}
        </div>

        {/* Floating Top HUD + Compact Controls */}
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            zIndex: 20,
            pointerEvents: 'none',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 8,
            paddingTop: 'max(10px, env(safe-area-inset-top, 10px))',
            paddingRight: 'max(12px, env(safe-area-inset-right, 12px))',
            paddingLeft: 'max(12px, env(safe-area-inset-left, 12px))',
          }}
        >
          <div
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <div
              style={{
                pointerEvents: 'auto',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                minWidth: 0,
                flex: '1 1 auto',
              }}
            >
              {hudTop ?? (
                <span
                  style={{
                    padding: '5px 10px',
                    borderRadius: 999,
                    background: 'rgba(11, 18, 32, 0.78)',
                    border: '1px solid rgba(212, 175, 55, 0.28)',
                    color: '#F6E29C',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {title}
                </span>
              )}
            </div>

            <div style={{ pointerEvents: 'auto', flexShrink: 0 }}>
              {renderActionButtons(true)}
            </div>
          </div>

          {tutorialPill}
        </div>

        {/* Floating Bottom Overlay Controls (non-blocking container, interactive controls) */}
        {overlayControls && (
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              zIndex: 20,
              pointerEvents: 'none',
              display: 'flex',
              alignItems: 'flex-end',
              justifyContent: 'center',
              paddingLeft: 'max(12px, env(safe-area-inset-left, 12px))',
              paddingRight: 'max(12px, env(safe-area-inset-right, 12px))',
              paddingBottom: 'max(12px, env(safe-area-inset-bottom, 12px))',
            }}
          >
            <div
              style={{
                pointerEvents: 'auto',
                width: '100%',
                maxWidth: 820,
                opacity: 0.88,
              }}
            >
              {overlayControls}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div ref={stageRef} className="arcade-stage" style={fullscreenContainerStyle}>
      {/* Compact Header Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ minWidth: 0, flex: '1 1 200px' }}>
          <div
            style={{
              fontSize: '0.98rem',
              fontWeight: 800,
              color: '#F6E29C',
              letterSpacing: '0.01em',
              lineHeight: 1.2,
            }}
          >
            {title}
          </div>
          {subtitle && (
            <div
              style={{
                fontSize: '0.78rem',
                color: '#94A3B8',
                marginTop: 2,
              }}
            >
              {subtitle}
            </div>
          )}
        </div>

        {renderActionButtons(false)}
      </div>

      {hudTop && <div style={{ width: '100%' }}>{hudTop}</div>}

      {tutorialPill && (
        <div style={{ display: 'flex', justifyContent: 'center' }}>{tutorialPill}</div>
      )}

      {/* Game Canvas/WebGL Viewport */}
      <div
        style={{
          position: 'relative',
          width: '100%',
          flex: '1 1 auto',
          overflow: 'hidden',
          borderRadius: 14,
          ...STAGE_GUARD_STYLE,
        }}
      >
        {children}
      </div>

      {/* Inline / Ergonomic Controls Slot */}
      {overlayControls && (
        <div style={{ width: '100%', pointerEvents: 'auto' }}>{overlayControls}</div>
      )}
    </div>
  );
}
