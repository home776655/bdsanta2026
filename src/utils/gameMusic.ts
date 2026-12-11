/**
 * Background MP3 for each game: public/audio/games/<game-id>.mp3 (see README there).
 * - Missing file (or SPA text/html fallback) => silent, nothing changes for the game.
 * - Present file => loop, fade in/out, global mute, pause/resume, and the chiptune BGM is suppressed.
 * Autoplay: playback starts on the first user gesture inside the game; if blocked, retries on the next one.
 */
import { isGlobalAudioMuted, subscribeGlobalAudioMuted } from './audioSettings';
import { logger } from './logger';
import { trackGain } from './musicLoudness';

export const GAME_MUSIC_VOL = 0.6; // same base level as the Zen music (musicPlayer BASE_VOL)
export const GAME_MUSIC_FADE_IN_MS = 800;
export const GAME_MUSIC_FADE_OUT_MS = 500;
const FADE_TICK_MS = 25;
const GESTURE_EVENTS = ['pointerdown', 'touchstart', 'keydown', 'mousedown'] as const;

export const RESUME_SAVE_MS = 2000;
export const HOME_MUSIC_ID = 'home';
export const HOME_MUSIC_STORAGE_KEY = 'bdsanta.homeMusicPos';

export interface GameMusicOptions {
  /** Override of the file URL (default: audio/games/<id>.mp3). */
  url?: string;
  /** localStorage key: when set, the position is saved (memory + storage) and restored on the next start. */
  resumeKey?: string;
  /** Try play() even without a user gesture yet (the browser may allow or reject it). */
  tryAutoplay?: boolean;
}

/** Home page music: public/audio/music/home.mp3, resumes from the last position. */
export function startHomeMusic(opts: { tryAutoplay?: boolean } = {}): void {
  startGameMusic(HOME_MUSIC_ID, {
    url: getMusicUrl('music/home.mp3'),
    resumeKey: HOME_MUSIC_STORAGE_KEY,
    tryAutoplay: opts.tryAutoplay,
  });
}

/**
 * Call synchronously inside a click/tap handler (no await before): marks the page as gestured, unpauses and
 * calls audio.play() right away so mobile browsers accept it. Starts the Home music if it is not open yet.
 */
export function playHomeMusicNow(): void {
  everGestured = true;
  if (gameId !== HOME_MUSIC_ID) {
    startHomeMusic();
    return;
  }
  paused = false;
  gestured = true;
  sync();
}

const positions = new Map<string, number>();
let resumeKey: string | null = null;

const existsCache = new Map<string, boolean>();

let gameId: string | null = null;
let generation = 0;
let exists = false;
let gestured = false;
/** Sticky: the page already had a user gesture (the click that opened this view counts). */
let everGestured = false;

function pageHasUserActivation(): boolean {
  if (everGestured) return true;
  const ua = typeof navigator !== 'undefined' ? (navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } }).userActivation : undefined;
  return ua?.hasBeenActive === true;
}
let paused = false;
let hidden = false;
let muted = isGlobalAudioMuted();
let audio: HTMLAudioElement | null = null;
let volume = 0;
/** Target volume of the open track: base level times its loudness-matching gain. */
let targetVol = GAME_MUSIC_VOL;
let fadeTimer: ReturnType<typeof setInterval> | null = null;
let cleanups: Array<() => void> = [];

/** True while an MP3 exists for the open game: chiptune BGM must stay silent (SFX unaffected). */
export function isGameMusicActive(): boolean {
  return exists;
}

function getMusicUrl(path: string): string {
  const rawBase = import.meta.env?.BASE_URL ?? '/';
  const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  return `${base}audio/${path}`;
}

export function getGameMusicUrl(id: string): string {
  return getMusicUrl(`games/${id}.mp3`);
}

export function loadMusicPosition(key: string): number {
  const mem = positions.get(key);
  if (mem !== undefined) return mem;
  try {
    const v = Number(globalThis.localStorage?.getItem(key));
    return Number.isFinite(v) && v > 0 ? v : 0;
  } catch {
    return 0;
  }
}

/** Restart the Home song from 0:00 next time it starts (and now, if it is already open). */
export function resetHomeMusicPosition(): void {
  positions.set(HOME_MUSIC_STORAGE_KEY, 0);
  try {
    globalThis.localStorage?.setItem(HOME_MUSIC_STORAGE_KEY, '0');
  } catch {
    // storage blocked
  }
  if (gameId === HOME_MUSIC_ID && audio) audio.currentTime = 0;
}

function saveMusicPosition(): void {
  if (!resumeKey || !audio) return;
  const t = audio.currentTime;
  if (!Number.isFinite(t)) return;
  positions.set(resumeKey, t);
  try {
    globalThis.localStorage?.setItem(resumeKey, String(t));
  } catch {
    // storage full or blocked
  }
}

/** Same content-type check as musicPlayer: a SPA fallback (text/html) means "missing". */
export function isAudioResponse(ok: boolean, contentType: string): boolean {
  const ct = contentType.toLowerCase();
  return (
    ok &&
    !ct.includes('text/html') &&
    (ct.startsWith('audio/') || ct.startsWith('video/mp4') || ct.includes('octet-stream'))
  );
}

async function checkExists(url: string): Promise<boolean> {
  const cached = existsCache.get(url);
  if (cached !== undefined) return cached;
  if (typeof caches !== 'undefined') {
    try {
      if (await caches.match(url)) {
        existsCache.set(url, true);
        return true;
      }
    } catch {
      // ignore CacheStorage errors
    }
  }
  if (typeof fetch !== 'function') return false;
  try {
    const res = await fetch(url, { method: 'HEAD' });
    const ok = isAudioResponse(res.ok, res.headers.get('content-type') ?? '');
    if (ok || res.status === 404 || res.ok) existsCache.set(url, ok);
    return ok;
  } catch {
    return false;
  }
}

function clearFade(): void {
  if (fadeTimer !== null) {
    clearInterval(fadeTimer);
    fadeTimer = null;
  }
}

function setVolume(v: number): void {
  volume = Math.max(0, Math.min(1, v));
  if (audio) {
    try {
      audio.volume = volume;
    } catch {
      // read-only volume on some mobile platforms
    }
  }
}

function fadeTo(target: number, ms: number, done?: () => void): void {
  clearFade();
  const start = volume;
  const delta = target - start;
  if (!audio || ms <= 0 || Math.abs(delta) < 0.002) {
    setVolume(target);
    done?.();
    return;
  }
  const t0 = Date.now();
  fadeTimer = setInterval(() => {
    const t = Math.min(1, (Date.now() - t0) / ms);
    setVolume(start + delta * t);
    if (t >= 1) {
      clearFade();
      done?.();
    }
  }, FADE_TICK_MS);
}

function shouldPlay(): boolean {
  return exists && gestured && !paused && !hidden && !muted;
}

function sync(): void {
  const a = audio;
  if (!a) return;
  a.muted = muted;
  if (shouldPlay()) {
    if (a.paused) {
      const gen = generation;
      try {
        const p = a.play();
        void Promise.resolve(p).then(
          () => {
            if (gen === generation && shouldPlay()) fadeTo(targetVol, GAME_MUSIC_FADE_IN_MS);
          },
          (err: unknown) => {
            if (gen !== generation) return;
            logger.debug('gameMusic', 'play blocked, waiting next gesture', err);
            gestured = false; // retry on the next user gesture
          },
        );
      } catch {
        gestured = false;
      }
    } else {
      fadeTo(targetVol, GAME_MUSIC_FADE_IN_MS);
    }
  } else if (!a.paused) {
    const gen = generation;
    fadeTo(0, muted ? 160 : GAME_MUSIC_FADE_OUT_MS, () => {
      if (gen === generation && !shouldPlay()) a.pause();
    });
  }
}

function teardown(): void {
  saveMusicPosition();
  resumeKey = null;
  generation += 1;
  clearFade();
  cleanups.forEach((fn) => fn());
  cleanups = [];
  if (audio) {
    try {
      audio.pause();
      audio.src = '';
    } catch {
      // ignore
    }
    audio = null;
  }
  volume = 0;
  exists = false;
  gestured = false;
  paused = false;
  gameId = null;
}

/** Call when a game is opened. Safe to call again with another id (previous one is stopped). */
export function startGameMusic(id: string, opts: GameMusicOptions = {}): void {
  teardown();
  if (typeof Audio === 'undefined') return;
  gameId = id;
  hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
  muted = isGlobalAudioMuted();
  const gen = generation;
  // A gesture before this view opened (Back, logo, card tap) already unlocked autoplay.
  gestured = pageHasUserActivation() || opts.tryAutoplay === true;

  const onGesture = () => {
    everGestured = true;
    if (gestured) return;
    gestured = true;
    sync();
  };
  const onVisibility = () => {
    hidden = document.visibilityState === 'hidden';
    if (hidden) saveMusicPosition();
    sync();
  };
  if (typeof document !== 'undefined') {
    GESTURE_EVENTS.forEach((ev) => {
      document.addEventListener(ev, onGesture, true);
      cleanups.push(() => document.removeEventListener(ev, onGesture, true));
    });
    document.addEventListener('visibilitychange', onVisibility);
    cleanups.push(() => document.removeEventListener('visibilitychange', onVisibility));
  }
  if (opts.resumeKey) {
    resumeKey = opts.resumeKey;
    const timer = setInterval(saveMusicPosition, RESUME_SAVE_MS);
    cleanups.push(() => clearInterval(timer));
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', saveMusicPosition);
      cleanups.push(() => window.removeEventListener('pagehide', saveMusicPosition));
    }
  }
  cleanups.push(
    subscribeGlobalAudioMuted((m) => {
      muted = m;
      sync();
    }),
  );

  const url = opts.url ?? getGameMusicUrl(id);
  void checkExists(url).then((ok) => {
    if (gen !== generation || !ok || gameId !== id) return;
    const a = new Audio(url);
    a.loop = true;
    a.preload = 'auto';
    a.muted = muted;
    if (opts.resumeKey) {
      const pos = loadMusicPosition(opts.resumeKey);
      if (pos > 0) {
        const apply = () => {
          const d = a.duration;
          try {
            a.currentTime = Number.isFinite(d) && d > 0 ? pos % d : pos;
          } catch {
            // not seekable yet
          }
        };
        apply();
        a.addEventListener?.('loadedmetadata', apply, { once: true });
      }
    }
    audio = a;
    targetVol = Math.min(1, GAME_MUSIC_VOL * trackGain(url));
    setVolume(0);
    exists = true;
    sync();
  });
}

/** Audio element of the Home music while it exists (for the wave analyser), else null. */
export function getHomeMusicElement(): HTMLAudioElement | null {
  return gameId === HOME_MUSIC_ID && audio ? audio : null;
}

/** Current time (s) of the Home music while it is really playing, else null (karaoke hidden). */
export function getHomeMusicTime(): number | null {
  const a = getHomeMusicElement();
  if (!a || a.paused || muted) return null;
  return Number.isFinite(a.currentTime) ? a.currentTime : null;
}

/** Duration (s) of the Home music once its metadata is loaded, else null. */
export function getHomeMusicDuration(): number | null {
  const a = getHomeMusicElement();
  return a && Number.isFinite(a.duration) && a.duration > 0 ? a.duration : null;
}

/** Position (s) of the Home music even when paused (progress bar), else null. */
export function getHomeMusicPosition(): number | null {
  const a = getHomeMusicElement();
  return a && Number.isFinite(a.currentTime) ? a.currentTime : null;
}

/** Seek the Home music (clamped to the duration) and update the saved resume position. Returns false if not loaded. */
export function seekHomeMusic(sec: number): boolean {
  const a = getHomeMusicElement();
  if (!a || !Number.isFinite(sec)) return false;
  const d = a.duration;
  const max = Number.isFinite(d) && d > 0 ? d : Infinity;
  const t = Math.max(0, Math.min(sec, max));
  try {
    a.currentTime = t;
  } catch {
    return false;
  }
  saveMusicPosition();
  return true;
}

/** Call when the game is closed. */
export function stopGameMusic(): void {
  teardown();
}

/** Game pause (ArcadeStage). Fades out on pause, fades in on resume. */
export function setGameMusicPaused(value: boolean): void {
  if (paused === value) return;
  paused = value;
  sync();
}
