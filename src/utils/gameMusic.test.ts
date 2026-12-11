import { trackGain } from './musicLoudness';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class FakeAudio {
  static last: FakeAudio | null = null;
  loop = false;
  muted = false;
  volume = 1;
  paused = true;
  preload = '';
  src: string;
  constructor(src: string) {
    this.src = src;
    FakeAudio.last = this;
  }
  play() {
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
  currentTime = 0;
  duration = NaN;
  addEventListener() {}
}

const flush = async () => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

describe('gameMusic', () => {
  let gm: typeof import('./gameMusic');
  let settings: typeof import('./audioSettings');
  let contentType = 'audio/mpeg';

  beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers();
    FakeAudio.last = null;
    contentType = 'audio/mpeg';
    const listeners = new Map<string, Set<() => void>>();
    vi.stubGlobal('Audio', FakeAudio);
    vi.stubGlobal('document', {
      visibilityState: 'visible',
      addEventListener: (ev: string, fn: () => void) => {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev)!.add(fn);
      },
      removeEventListener: (ev: string, fn: () => void) => listeners.get(ev)?.delete(fn),
      dispatch: (ev: string) => listeners.get(ev)?.forEach((fn) => fn()),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, status: 200, headers: { get: () => contentType } })),
    );
    gm = await import('./gameMusic');
    settings = await import('./audioSettings');
    settings.setGlobalAudioMuted(false);
  });

  afterEach(() => {
    gm.stopGameMusic();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const gesture = () => (document as unknown as { dispatch: (e: string) => void }).dispatch('pointerdown');

  it('plays looped only after a user gesture, with fade in', async () => {
    gm.startGameMusic('phase-lock');
    await flush();
    expect(gm.isGameMusicActive()).toBe(true);
    expect(FakeAudio.last?.src).toContain('audio/games/phase-lock.mp3');
    expect(FakeAudio.last?.loop).toBe(true);
    expect(FakeAudio.last?.paused).toBe(true);
    gesture();
    await flush();
    expect(FakeAudio.last?.paused).toBe(false);
    vi.advanceTimersByTime(900);
    expect(FakeAudio.last?.volume).toBeCloseTo(Math.min(1, gm.GAME_MUSIC_VOL * trackGain(gm.getGameMusicUrl('phase-lock'))), 2);
  });

  it('exposes the home music time only while it plays', async () => {
    gm.startHomeMusic();
    await flush();
    expect(gm.getHomeMusicElement()).toBe(FakeAudio.last);
    expect(gm.getHomeMusicTime()).toBeNull();
    gesture();
    await flush();
    FakeAudio.last!.currentTime = 12.5;
    expect(gm.getHomeMusicTime()).toBe(12.5);
    gm.stopGameMusic();
    expect(gm.getHomeMusicTime()).toBeNull();
    gm.startGameMusic('pcb-dash');
    await flush();
    expect(gm.getHomeMusicElement()).toBeNull();
  });

  it('stays silent and inactive when the file is missing (SPA html fallback)', async () => {
    contentType = 'text/html; charset=utf-8';
    gm.startGameMusic('hex-calm');
    await flush();
    gesture();
    await flush();
    expect(gm.isGameMusicActive()).toBe(false);
    expect(FakeAudio.last).toBeNull();
  });

  it('pauses and resumes, and honors global mute', async () => {
    gm.startGameMusic('pcb-dash');
    await flush();
    gesture();
    await flush();
    const a = FakeAudio.last!;
    gm.setGameMusicPaused(true);
    vi.advanceTimersByTime(600);
    expect(a.paused).toBe(true);
    gm.setGameMusicPaused(false);
    await flush();
    expect(a.paused).toBe(false);
    settings.setGlobalAudioMuted(true);
    vi.advanceTimersByTime(300);
    expect(a.paused).toBe(true);
    settings.setGlobalAudioMuted(false);
    await flush();
    expect(a.paused).toBe(false);
  });

  it('stop releases the audio and clears the chiptune suppression flag', async () => {
    gm.startGameMusic('osc-flappy');
    await flush();
    expect(gm.isGameMusicActive()).toBe(true);
    gm.stopGameMusic();
    expect(gm.isGameMusicActive()).toBe(false);
    expect(FakeAudio.last?.paused).toBe(true);
  });

  it('resume: saves the position on stop and restores it on the next start (memory + storage)', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
    gm.startHomeMusic();
    await flush();
    gesture();
    await flush();
    expect(FakeAudio.last?.src).toContain('audio/music/home.mp3');
    FakeAudio.last!.currentTime = 42.5;
    vi.advanceTimersByTime(gm.RESUME_SAVE_MS + 10);
    expect(store.get(gm.HOME_MUSIC_STORAGE_KEY)).toBe('42.5');
    FakeAudio.last!.currentTime = 50;
    gm.stopGameMusic();
    expect(store.get(gm.HOME_MUSIC_STORAGE_KEY)).toBe('50');
    gm.startHomeMusic();
    await flush();
    expect(FakeAudio.last?.currentTime).toBe(50);
    gm.stopGameMusic();
    // after a reload: memory empty, storage kept
    store.set(gm.HOME_MUSIC_STORAGE_KEY, '12');
    vi.resetModules();
    const gm2 = await import('./gameMusic');
    expect(gm2.loadMusicPosition(gm2.HOME_MUSIC_STORAGE_KEY)).toBe(12);
  });

  it('seekHomeMusic seeks, clamps, saves the resume position and ignores a missing music', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
    expect(gm.seekHomeMusic(5)).toBe(false);
    gm.startHomeMusic();
    await flush();
    gesture();
    await flush();
    FakeAudio.last!.duration = 100;
    expect(gm.getHomeMusicDuration()).toBe(100);
    expect(gm.seekHomeMusic(37)).toBe(true);
    expect(FakeAudio.last!.currentTime).toBe(37);
    expect(store.get(gm.HOME_MUSIC_STORAGE_KEY)).toBe('37');
    expect(gm.getHomeMusicTime()).toBe(37);
    gm.seekHomeMusic(500);
    expect(FakeAudio.last!.currentTime).toBe(100);
    gm.seekHomeMusic(-4);
    expect(FakeAudio.last!.currentTime).toBe(0);
    expect(gm.seekHomeMusic(NaN)).toBe(false);
    gm.stopGameMusic();
  });

  it('games without resumeKey do not touch storage', async () => {
    const setItem = vi.fn();
    vi.stubGlobal('localStorage', { getItem: () => null, setItem });
    gm.startGameMusic('smorza');
    await flush();
    gm.stopGameMusic();
    expect(setItem).not.toHaveBeenCalled();
  });

  it('isAudioResponse rejects html and failures', () => {
    expect(gm.isAudioResponse(true, 'audio/mpeg')).toBe(true);
    expect(gm.isAudioResponse(true, 'text/html')).toBe(false);
    expect(gm.isAudioResponse(false, 'audio/mpeg')).toBe(false);
  });

  it('resetHomeMusicPosition restarts the Home song from 0:00', () => {
    globalThis.localStorage?.setItem(gm.HOME_MUSIC_STORAGE_KEY, '75');
    gm.resetHomeMusicPosition();
    expect(gm.loadMusicPosition(gm.HOME_MUSIC_STORAGE_KEY)).toBe(0);
  });
});

describe('chiptune suppression', () => {
  it('exposes the flag used by ChiptuneSynth', async () => {
    const gm = await import('./gameMusic');
    expect(gm.isGameMusicActive()).toBe(false);
  });
});
