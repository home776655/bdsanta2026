import { Play, Square, Volume2 } from 'lucide-react';
import type { PlaybackSource } from '../types';

export interface AudioBarProps {
  playing: boolean;
  source: PlaybackSource | null;
  onPlay: () => void;
  onStop: () => void;
  label?: string;
}

function getSourceBadge(source: PlaybackSource | null): {
  text: string;
  className: string;
} {
  if (source === 'file') {
    return { text: 'Audio Locale', className: 'badge badge-success' };
  }
  if (source === 'tts') {
    return { text: 'TTS Browser', className: 'badge badge-cyan' };
  }
  return { text: 'Solo Testo', className: 'badge' };
}

export function AudioBar({ playing, source, onPlay, onStop, label }: AudioBarProps) {
  const sourceBadge = getSourceBadge(source);

  return (
    <div className="audio-bar">
      <div className="row">
        {playing ? (
          <button
            type="button"
            className="btn btn-danger"
            onClick={onStop}
            aria-label="Stop riproduzione audio"
          >
            <Square size={16} />
            <span>Stop</span>
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            onClick={onPlay}
            aria-label="Riproduci audio"
          >
            <Play size={16} />
            <span>{label ?? 'Ascolta'}</span>
          </button>
        )}

        <span className="mono muted" style={{ fontSize: '0.8rem' }}>
          {playing ? 'Uscita attiva' : 'In standby'}
        </span>
      </div>

      <span className={sourceBadge.className}>
        <Volume2 size={14} />
        <span>{sourceBadge.text}</span>
      </span>
    </div>
  );
}
