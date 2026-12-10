import { useEffect, useState } from 'react';
import { getHomeMusicTime } from '../utils/gameMusic';
import { findLineIndex, loadKaraokeLines, type LrcLine } from './lrc';

/** Two line karaoke under the Trailer button, synced to the Home music; hidden when there are no timings or no music. */
export function Karaoke() {
  const [lines, setLines] = useState<LrcLine[] | null>(null);
  const [idx, setIdx] = useState<number | null>(null); // null = music not playing

  useEffect(() => {
    let off = false;
    void loadKaraokeLines().then((l) => {
      if (!off) setLines(l);
    });
    return () => {
      off = true;
    };
  }, []);

  useEffect(() => {
    if (!lines) return undefined;
    const id = window.setInterval(() => {
      const t = getHomeMusicTime();
      const next = t === null ? null : findLineIndex(lines, t);
      setIdx((p) => (p === next ? p : next));
    }, 80);
    return () => window.clearInterval(id);
  }, [lines]);

  if (!lines) return null;
  const show = idx !== null;
  const cur = show && idx >= 0 ? lines[idx] : null;
  const nxt = show ? lines[idx + 1] : undefined;
  return (
    <div className={`home-karaoke${show ? ' is-on' : ''}`} aria-live="off">
      {cur && (
        <div key={`c${idx}`} className="home-karaoke-cur">
          {cur.text}
        </div>
      )}
      {nxt && (
        <div key={`n${idx}`} className="home-karaoke-next">
          {nxt.text}
        </div>
      )}
    </div>
  );
}
