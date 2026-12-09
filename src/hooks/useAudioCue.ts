import { useCallback, useEffect, useState } from 'react';
import type { PlaybackRequest, PlaybackSource } from '../types';
import {
  isAudioPlaying,
  playCue,
  stopCue,
  subscribeAudioState,
} from '../utils/audioPlayer';

export type UseAudioCueReturn = {
  playing: boolean;
  source: PlaybackSource | null;
  play: (req: PlaybackRequest) => Promise<{ source: PlaybackSource; error?: string }>;
  stop: () => void;
};

export function useAudioCue(): UseAudioCueReturn {
  const [state, setState] = useState<{
    playing: boolean;
    source: PlaybackSource | null;
  }>(() => ({
    playing: isAudioPlaying(),
    source: null,
  }));

  useEffect(() => {
    return subscribeAudioState((next) => {
      setState(next);
    });
  }, []);

  const play = useCallback(
    (req: PlaybackRequest) => playCue(req),
    [],
  );

  const stop = useCallback(() => {
    stopCue();
  }, []);

  return {
    playing: state.playing,
    source: state.source,
    play,
    stop,
  };
}
