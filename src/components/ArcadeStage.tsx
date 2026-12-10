import { useCallback, useEffect, useRef, useState } from 'react';
import { setGameMusicPaused } from '../utils/gameMusic';
import type { CSSProperties, ReactNode } from 'react';
import {
  Gamepad2,
  HelpCircle,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { useGamepadConnected } from '../hooks/useGamepad';

/*
 * ArcadeStage layout contract (mobile first, portrait 360x640 / 390x664, no page scroll).
 *
 * Page shell: BrainResetView renders `.game-view` with
 *   min-height: calc(100dvh - var(--top-header-h) - var(--page-header-h) - paddings)   (theme.css)
 * ArcadeStage is a flex column that fills it:
 *   [toolbar]   one row: `hudTop` (flex 1, min-width 0) + icon-only buttons (info, pause, restart, fullscreen)
 *   [canvas]    `children`: flex 1 1 auto, min-height 0, overflow hidden. Takes ALL the remaining height
 *               (a child with `flex: 1 1 0; min-height: 0` adds nothing to the natural height, so it fills).
 *   [controls]  `overlayControls`: bottom slot, natural height (knobs, d-pad, buttons).
 * The stage shows no title and no long text: the page header has the game name; `subtitle` and
 * `tutorialHint` are shown on mount in a full-stage intro overlay (toolbar + canvas + controls) with a START
 * button: the game must not run until `onStart` fires. The "?" button reopens a small dismissible info card.
 *
 * A game MUST:
 *  - render ONE root element as the child, with `flex: 1 1 0; min-height: 0; width: 100%`;
 *    never `height: Npx` or `minHeight` above ~120px on the root or on the canvas box.
 *  - keep `hudTop` to ONE line (about 150px wide at 360px with 4 icon buttons): short chips, no wrap.
 *  - keep `overlayControls` as short as possible (it is subtracted from the canvas height); no hint
 *    text there, put hints in `tutorialHint`.
 *  - size the canvas from its container: canvas `position: absolute; inset: 0; width/height: 100%`
 *    inside a `position: relative; flex: 1; min-height: 0; overflow: hidden` box, and read
 *    clientWidth/clientHeight of that BOX with a ResizeObserver (observe the box, never the canvas).
 *    Do NOT write back to the container size (no style.height / minHeight from the measured size, no
 *    canvas in normal flow): that created the infinite growth loop fixed in commit 3627d0f.
 *    Set only the canvas backing store (canvas.width/height) from the measured size.
 *  - keep gameplay overlays (pause, level end) `position: absolute; inset: 0` inside the box.
 * Fullscreen (native or CSS fallback) renders children full-bleed; toolbar and controls float on top.
 */

export interface ArcadeStageProps {
  title: string;
  subtitle?: string;
  tutorialHint?: string;
  /** Optional node rendered in the intro overlay between the hint and START. */
  introExtra?: ReactNode;
  paused?: boolean;
  onTogglePause?: () => void;
  onRestart?: () => void;
  /** Called by the full-screen intro START button: the game starts only then. */
  onStart?: () => void;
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

const SERIF_DISPLAY_FONT =
  "'Cinzel', 'Cormorant Garamond', 'Didot', 'Bodoni MT', Georgia, 'Times New Roman', serif";

const COMPACT_ACTION_BTN_STYLE: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 40,
  height: 40,
  padding: 0,
  borderRadius: 12,
  border: '1px solid rgba(212, 175, 55, 0.42)',
  background:
    'linear-gradient(180deg, rgba(28, 41, 61, 0.88) 0%, rgba(11, 18, 32, 0.94) 100%)',
  color: '#E2E8F0',
  boxShadow:
    '0 4px 12px rgba(2, 6, 14, 0.48), inset 0 1px 0 rgba(246, 226, 156, 0.2), inset 0 -1px 0 rgba(0, 230, 255, 0.08)',
  backdropFilter: 'blur(12px)',
  WebkitBackdropFilter: 'blur(12px)',
  cursor: 'pointer',
  touchAction: 'manipulation',
  flexShrink: 0,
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
  introExtra,
  paused = false,
  onTogglePause,
  onRestart,
  onStart,
  preferLandscape = false,
  overlayControls,
  hudTop,
  children,
}: ArcadeStageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState<boolean>(false);
  const [isCssFullscreen, setIsCssFullscreen] = useState<boolean>(false);
  const [infoOpen, setInfoOpen] = useState<boolean>(false);
  const gamepadConnected = useGamepadConnected();

  const isFullscreen = isNativeFullscreen || isCssFullscreen;

  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  useEffect(() => {
    setGameMusicPaused(paused);
    return () => setGameMusicPaused(false);
  }, [paused]);

  const onTogglePauseRef = useRef(onTogglePause);
  onTogglePauseRef.current = onTogglePause;

  const introOpenRef = useRef(true);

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

      if (introOpenRef.current) {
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

  // Full-stage intro shown once per mount; the game starts only when START is pressed.
  const hasInfo = Boolean(tutorialHint || subtitle);
  const [introOpen, setIntroOpen] = useState<boolean>(true);
  introOpenRef.current = introOpen;
  const onStartRef = useRef(onStart);
  onStartRef.current = onStart;
  const handleStart = useCallback(() => {
    setIntroOpen(false);
    onStartRef.current?.();
  }, []);

  // The "?" info card (reopened on demand) dismisses itself after the timeout.
  useEffect(() => {
    if (!infoOpen) {
      return undefined;
    }
    const timerId = window.setTimeout(() => {
      setInfoOpen(false);
    }, TUTORIAL_AUTO_DISMISS_MS);
    return () => {
      window.clearTimeout(timerId);
    };
  }, [infoOpen]);

  const fullscreenContainerStyle: CSSProperties = isFullscreen
    ? {
        position: 'fixed',
        inset: 0,
        zIndex: 950,
        background:
          'radial-gradient(circle at 50% 0%, rgba(0, 230, 255, 0.08) 0%, #070D17 48%, #03060D 100%)',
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
        gap: 6,
        width: '100%',
        flex: '1 1 auto',
        minHeight: 0,
        padding: 6,
        borderRadius: 14,
        border: '1.5px solid rgba(212, 175, 55, 0.5)',
        background:
          'repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.016) 0px, rgba(255, 255, 255, 0.016) 1px, transparent 1px, transparent 4px), radial-gradient(circle at 18% 0%, rgba(0, 230, 255, 0.1) 0%, transparent 45%), radial-gradient(circle at 86% 6%, rgba(212, 175, 55, 0.1) 0%, transparent 42%), linear-gradient(162deg, #1E2C40 0%, #101A2B 48%, #09101C 100%)',
        boxShadow:
          '0 18px 42px rgba(2, 6, 14, 0.68), 0 0 0 1px rgba(203, 213, 225, 0.12), inset 0 1px 0 rgba(246, 226, 156, 0.34), inset 0 0 0 3px rgba(11, 18, 32, 0.72), inset 0 0 0 4px rgba(203, 213, 225, 0.14)',
        boxSizing: 'border-box',
        ...STAGE_GUARD_STYLE,
      };

  const renderActionButtons = (fullscreenMode: boolean) => (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        flexShrink: 0,
        justifyContent: 'flex-end',
      }}
    >
      {hasInfo && (
        <button
          type="button"
          onClick={() => setInfoOpen((prev) => !prev)}
          aria-label="Mostra istruzioni"
          aria-pressed={infoOpen}
          style={{ ...COMPACT_ACTION_BTN_STYLE, color: '#F6E29C' }}
        >
          <HelpCircle size={19} aria-hidden="true" />
        </button>
      )}
      {gamepadConnected && (
        <span
          title="Gamepad rilevato"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            padding: '5px 7px',
            borderRadius: 999,
            border: '1px solid rgba(0, 230, 255, 0.5)',
            background:
              'linear-gradient(180deg, rgba(0, 230, 255, 0.2) 0%, rgba(11, 24, 40, 0.9) 100%)',
            color: '#A5F3FC',
            fontSize: '0.7rem',
            fontWeight: 700,
            letterSpacing: '0.06em',
            boxShadow:
              '0 0 12px rgba(0, 230, 255, 0.2), inset 0 1px 0 rgba(226, 250, 255, 0.28)',
          }}
        >
          <Gamepad2 size={13} aria-hidden="true" />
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
            <Play size={19} aria-hidden="true" />
          ) : (
            <Pause size={19} aria-hidden="true" />
          )}
        </button>
      )}

      {onRestart && (
        <button
          type="button"
          onClick={onRestart}
          aria-label="Riavvia partita"
          style={COMPACT_ACTION_BTN_STYLE}
        >
          <RotateCcw size={19} aria-hidden="true" />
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
          <Minimize2 size={19} aria-hidden="true" />
        ) : (
          <Maximize2 size={19} aria-hidden="true" />
        )}
      </button>
    </div>
  );

  const introOverlay = introOpen ? (
    <div
      role="dialog"
      aria-label={`Istruzioni: ${title}`}
      className="arcade-intro"
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 40,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 14,
        padding: '20px 22px',
        boxSizing: 'border-box',
        borderRadius: isFullscreen ? 0 : 14,
        textAlign: 'center',
        overflowY: 'auto',
        background:
          'radial-gradient(circle at 50% 0%, rgba(212, 175, 55, 0.14) 0%, transparent 55%), linear-gradient(180deg, rgba(20, 34, 54, 0.97) 0%, rgba(7, 12, 22, 0.985) 100%)',
        border: '1.5px solid rgba(212, 175, 55, 0.55)',
        boxShadow: 'inset 0 1px 0 rgba(246, 226, 156, 0.3)',
        color: '#E2E8F0',
        pointerEvents: 'auto',
        touchAction: 'manipulation',
      }}
    >
      <Sparkles size={22} color="#00E6FF" aria-hidden="true" />
      <h2
        style={{
          margin: 0,
          color: '#F6E29C',
          fontFamily: SERIF_DISPLAY_FONT,
          fontSize: '1.35rem',
          fontWeight: 700,
          letterSpacing: '0.1em',
          textTransform: 'uppercase',
          textShadow: '0 1px 10px rgba(212, 175, 55, 0.35)',
        }}
      >
        {title}
      </h2>
      {subtitle && (
        <p style={{ margin: 0, color: '#F6E29C', fontSize: '0.95rem', fontWeight: 600, lineHeight: 1.35, maxWidth: 340 }}>
          {subtitle}
        </p>
      )}
      {tutorialHint && (
        <p style={{ margin: 0, fontSize: '0.88rem', fontWeight: 500, lineHeight: 1.45, maxWidth: 340, color: '#CBD5E1' }}>
          {tutorialHint}
        </p>
      )}
      {introExtra}
      <button
        type="button"
        onClick={handleStart}
        aria-label="Start"
        style={{
          marginTop: 8,
          minWidth: 200,
          padding: '16px 40px',
          borderRadius: 16,
          border: '1.5px solid rgba(246, 226, 156, 0.8)',
          background: 'linear-gradient(180deg, #F6E29C 0%, #D4AF37 55%, #A8861F 100%)',
          color: '#0B1220',
          fontFamily: SERIF_DISPLAY_FONT,
          fontSize: '1.3rem',
          fontWeight: 800,
          letterSpacing: '0.18em',
          textTransform: 'uppercase',
          boxShadow: '0 10px 26px rgba(2, 6, 14, 0.6), 0 0 22px rgba(212, 175, 55, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.5)',
          cursor: 'pointer',
          touchAction: 'manipulation',
        }}
      >
        START
      </button>
    </div>
  ) : null;

  const infoOverlay = infoOpen && hasInfo && !introOpen ? (
    <button
      type="button"
      onClick={() => setInfoOpen(false)}
      aria-label="Chiudi istruzioni"
      style={{
        position: 'absolute',
        left: 8,
        right: 8,
        top: 8,
        zIndex: 15,
        display: 'flex',
        alignItems: 'flex-start',
        gap: 8,
        padding: '8px 10px',
        borderRadius: 12,
        border: '1px solid rgba(0, 230, 255, 0.46)',
        background: 'linear-gradient(180deg, rgba(20, 34, 54, 0.94) 0%, rgba(9, 16, 29, 0.96) 100%)',
        color: '#E2E8F0',
        fontSize: '0.75rem',
        fontWeight: 600,
        lineHeight: 1.3,
        boxShadow: '0 10px 28px rgba(2, 6, 14, 0.62), 0 0 16px rgba(0, 230, 255, 0.14)',
        cursor: 'pointer',
        pointerEvents: 'auto',
        textAlign: 'left',
      }}
    >
      <Sparkles size={14} color="#00E6FF" style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
      <span style={{ flex: 1, minWidth: 0, maxHeight: '5.3em', overflowY: 'auto' }}>
        {subtitle && <span style={{ display: 'block', color: '#F6E29C' }}>{subtitle}</span>}
        {tutorialHint && <span style={{ display: 'block' }}>{tutorialHint}</span>}
      </span>
      <X size={14} color="#94A3B8" style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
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
                    padding: '5px 12px',
                    borderRadius: 999,
                    background:
                      'linear-gradient(180deg, rgba(26, 38, 56, 0.88) 0%, rgba(11, 18, 32, 0.92) 100%)',
                    border: '1px solid rgba(212, 175, 55, 0.44)',
                    boxShadow:
                      '0 6px 18px rgba(2, 6, 14, 0.52), inset 0 1px 0 rgba(246, 226, 156, 0.26)',
                    backdropFilter: 'blur(12px)',
                    WebkitBackdropFilter: 'blur(12px)',
                    color: '#F6E29C',
                    fontFamily: SERIF_DISPLAY_FONT,
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    letterSpacing: '0.1em',
                    textTransform: 'uppercase',
                    textShadow: '0 1px 8px rgba(212, 175, 55, 0.28)',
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

        </div>

        {infoOverlay}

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
        {introOverlay}
      </div>
    );
  }

  return (
    <div ref={stageRef} className="arcade-stage" style={fullscreenContainerStyle}>
      {/* Toolbar: one row, HUD left, icon buttons right */}
      <div
        className="arcade-toolbar"
        style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flexShrink: 0 }}
      >
        <div style={{ flex: '1 1 0', minWidth: 0 }}>{hudTop}</div>
        {renderActionButtons(false)}
      </div>

      {/* Canvas slot: takes all the remaining height */}
      <div
        className="arcade-canvas-slot"
        style={{
          position: 'relative',
          width: '100%',
          flex: '1 1 auto',
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          borderRadius: 12,
          boxShadow:
            '0 10px 26px rgba(2, 6, 14, 0.56), inset 0 0 0 1px rgba(203, 213, 225, 0.12)',
          ...STAGE_GUARD_STYLE,
        }}
      >
        {children}
        {infoOverlay}
      </div>

      {/* Controls slot (bottom, natural height) */}
      {overlayControls && (
        <div style={{ width: '100%', flexShrink: 0, pointerEvents: 'auto' }}>{overlayControls}</div>
      )}
      {introOverlay}
    </div>
  );
}
