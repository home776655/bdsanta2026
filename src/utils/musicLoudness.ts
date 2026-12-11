/**
 * Per-track gain (multiplier of the base music volume) so all tracks play at about the same perceived level.
 * GENERATED from ~/claude_tools/audio_loudness.mjs (BS.1770 approx, target -15.0 LUFS, base volume 0.6,
 * gain capped so peak * gain * 0.6 <= 1, no clipping). Re-measure when a track is added or replaced.
 * Keys: path served under the app base, e.g. 'audio/games/hex-calm.mp3'. Unknown files => 1.
 */
export const MUSIC_TARGET_LUFS = -15.0;

export const TRACK_GAIN: Record<string, number> = {
  'audio/games/asrc-surfer.mp3': 0.918, // -14.26 LUFS, peak 0.9397
  'audio/games/beamformer-defender.mp3': 0.973, // -14.76 LUFS, peak 0.9277
  'audio/games/bug-invaders.mp3': 0.886, // -13.95 LUFS, peak 0.9004
  'audio/games/estimator.mp3': 0.842, // -13.51 LUFS, peak 1
  'audio/games/gargantua.mp3': 0.797, // -13.03 LUFS, peak 1.0284
  'audio/games/hex-calm.mp3': 1.151, // -16.22 LUFS, peak 0.9405
  'audio/games/memory-stack.mp3': 1.048, // -15.41 LUFS, peak 0.9579
  'audio/games/notch-hunter.mp3': 1.464, // -18.31 LUFS, peak 0.9233
  'audio/games/osc-flappy.mp3': 1.215, // -16.69 LUFS, peak 0.9849
  'audio/games/pcb-dash.mp3': 1.029, // -15.25 LUFS, peak 0.9201
  'audio/games/phase-lock.mp3': 1.235, // -16.83 LUFS, peak 0.8528
  'audio/games/prompt-arkanoid.mp3': 0.967, // -14.71 LUFS, peak 0.9953
  'audio/games/smorza-usei.mp3': 0.488, // -8.76 LUFS, peak 1
  'audio/music/emergency-cooling.mp3': 0.677, // -11.61 LUFS, peak 1
  'audio/music/home.mp3': 1.26, // -17.01 LUFS, peak 0.8979
  'audio/music/incremental-peace.mp3': 0.749, // -12.49 LUFS, peak 1
  'audio/music/morning-boot.mp3': 0.969, // -14.73 LUFS, peak 0.97
  'audio/music/pre-meeting-buffer.mp3': 1.056, // -15.47 LUFS, peak 0.8302
  'audio/music/smart-working-reset.mp3': 0.578, // -10.24 LUFS, peak 1
};

/** Gain for a track URL (any base path, query ignored); 1 when the file is not in the table. */
export function trackGain(url: string): number {
  const clean = url.split(/[?#]/)[0];
  const i = clean.lastIndexOf('audio/');
  const key = i >= 0 ? clean.slice(i) : clean.replace(/^\/+/, '');
  const g = Object.prototype.hasOwnProperty.call(TRACK_GAIN, key) ? TRACK_GAIN[key] : 1;
  return Number.isFinite(g) && g > 0 ? g : 1;
}
