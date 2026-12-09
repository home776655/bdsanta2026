import { describe, expect, it } from 'vitest';
import { TRACK_GAIN, trackGain } from './musicLoudness';

describe('musicLoudness', () => {
  it('returns 1 for unknown files', () => {
    expect(trackGain('/audio/games/not-there.mp3')).toBe(1);
  });
  it('finds a track under any base and ignores the query', () => {
    expect(trackGain('/app/audio/games/hex-calm.mp3?v=1')).toBe(TRACK_GAIN['audio/games/hex-calm.mp3']);
    expect(trackGain('audio/music/home.mp3')).toBe(TRACK_GAIN['audio/music/home.mp3']);
  });
  it('all gains are positive and finite', () => {
    Object.values(TRACK_GAIN).forEach((g) => expect(g > 0 && Number.isFinite(g)).toBe(true));
  });
});
