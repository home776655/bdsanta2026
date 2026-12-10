import { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { isGlobalAudioMuted } from '../utils/audioSettings';
import './TrailerOverlay.css';

export const TRAILER_URL = `${import.meta.env.BASE_URL}video/trailer.mp4`;
export const TRAILER_POSTER_URL = `${import.meta.env.BASE_URL}video/trailer-poster.jpg`;

let trailerExists: boolean | null = null;

/** HEAD check: true only for a real video response (an SPA text/html fallback means "missing"). */
export function useTrailerExists(): boolean {
  const [ok, setOk] = useState<boolean>(trailerExists === true);
  useEffect(() => {
    if (trailerExists !== null) {
      setOk(trailerExists);
      return;
    }
    let cancelled = false;
    (async () => {
      let res = false;
      try {
        const r = await fetch(TRAILER_URL, { method: 'HEAD' });
        const ct = (r.headers.get('content-type') ?? '').toLowerCase();
        res = r.ok && !ct.includes('text/html') && (ct.startsWith('video/') || ct.includes('octet-stream'));
        if (r.ok || r.status === 404) trailerExists = res;
      } catch {
        res = false;
      }
      if (!cancelled) setOk(res);
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  return ok;
}

/** onEnded: when set, the video end calls it instead of closing (the parent shows its own buttons). */
export function TrailerOverlay({ onClose, onEnded }: { onClose: () => void; onEnded?: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [needSound, setNeedSound] = useState(isGlobalAudioMuted());
  const [poster, setPoster] = useState<string | undefined>(TRAILER_POSTER_URL);
  const closing = useRef(false);

  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    setLeaving(true);
    window.setTimeout(onClose, 350);
  }, [onClose]);

  useEffect(() => {
    const v = videoRef.current;
    if (v) {
      v.muted = isGlobalAudioMuted();
      void v.play().catch(() => {
        // autoplay with sound refused: retry muted
        v.muted = true;
        setNeedSound(true);
        void v.play().catch(() => setPaused(true));
      });
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close]);

  // Poster is optional: drop it when the file is missing.
  useEffect(() => {
    const img = new Image();
    img.onerror = () => setPoster(undefined);
    img.src = TRAILER_POSTER_URL;
  }, []);

  const onStageTap = () => {
    const v = videoRef.current;
    if (!v) return;
    if (needSound) {
      v.muted = false;
      setNeedSound(false);
      if (!v.paused) return;
    }
    if (v.paused) void v.play();
    else v.pause();
  };

  return (
    <div className={`trailer-overlay${leaving ? ' is-leaving' : ''}`} role="dialog" aria-modal="true" aria-label="Trailer">
      <video
        ref={videoRef}
        className="trailer-video"
        src={TRAILER_URL}
        poster={poster}
        playsInline
        autoPlay
        controls={false}
        preload="auto"
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          if (v.duration > 0) setProgress(v.currentTime / v.duration);
        }}
        onPlay={() => setPaused(false)}
        onPause={() => setPaused(!videoRef.current?.ended)}
        onEnded={onEnded ?? close}
        onError={close}
      />
      <div className="trailer-vignette" aria-hidden="true" />
      <div className="trailer-tap" onClick={onStageTap} />
      {needSound && <div className="trailer-hint">Tocca per l&apos;audio</div>}
      {paused && !needSound && <div className="trailer-paused" aria-hidden="true">❚❚</div>}
      <button type="button" className="trailer-close" onClick={close} aria-label="Chiudi trailer">
        <X size={22} />
      </button>
      <div className="trailer-progress" aria-hidden="true">
        <span style={{ width: `${progress * 100}%` }} />
      </div>
    </div>
  );
}
