import { useEffect, useRef, useState } from 'react';
import { getHomeMusicDuration, getHomeMusicPosition, seekHomeMusic } from '../utils/gameMusic';

function fmt(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Compact progress bar of the Home song: time, draggable range, hidden while the music is not loaded. */
export function SongProgress() {
  const [dur, setDur] = useState<number | null>(null);
  const [pos, setPos] = useState(0);
  const dragging = useRef(false);

  useEffect(() => {
    const id = window.setInterval(() => {
      const d = getHomeMusicDuration();
      setDur((p) => (p === d ? p : d));
      const t = getHomeMusicPosition();
      if (!dragging.current && t !== null) setPos(t);
    }, 200);
    return () => window.clearInterval(id);
  }, []);

  if (dur === null) return null;
  const pct = Math.min(100, (pos / dur) * 100);
  const onInput = (v: number) => {
    setPos(v);
    seekHomeMusic(v);
  };
  return (
    <div className="home-progress">
      <span className="home-progress-time">{fmt(pos)}</span>
      <input
        type="range"
        className="home-progress-range"
        aria-label="Posizione del brano"
        min={0}
        max={dur}
        step={0.1}
        value={Math.min(pos, dur)}
        style={{ '--p': `${pct}%` } as React.CSSProperties}
        onPointerDown={() => {
          dragging.current = true;
        }}
        onPointerUp={() => {
          dragging.current = false;
        }}
        onPointerCancel={() => {
          dragging.current = false;
        }}
        onChange={(e) => onInput(Number(e.target.value))}
      />
      <span className="home-progress-time">{fmt(dur)}</span>
    </div>
  );
}
