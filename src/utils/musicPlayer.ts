import type { MusicTrack } from '../types';
import { logger } from './logger';
import { trackGain } from './musicLoudness';

export type MusicState = {
  playing: boolean;
  muted: boolean;
  available: boolean;
  currentTrack: MusicTrack | null;
};

type MusicStateListener = (state: MusicState) => void;

const BASE_VOL = 0.6; // was 0.34 (+5 dB)
const DUCK_VOL = 0.36; // was 0.09; 60% of base during voice
const FADE_IN_MS = 850;
const DUCK_DOWN_MS = 220;
const DUCK_UP_MS = 480;
const MUTE_FADE_MS = 160;
const FADE_TICK_MS = 25;

const trackExistsCache = new Map<string, boolean>();
const listeners = new Set<MusicStateListener>();

let currentState: MusicState = {
  playing: false,
  muted: false,
  available: true,
  currentTrack: null,
};

let currentAudio: HTMLAudioElement | null = null;
let currentVolume = 0;
let currentGain = 1;
let isDucked = false;
let musicGeneration = 0;
let fadeTimer: ReturnType<typeof setInterval> | null = null;
let activePlaylist: MusicTrack[] = [];

function notifyListeners(): void {
  const snapshot: MusicState = { ...currentState };
  listeners.forEach((listener) => {
    try {
      listener(snapshot);
    } catch {
      // Ignore subscriber errors
    }
  });
}

function setMusicState(partial: Partial<MusicState>): void {
  const next: MusicState = {
    playing: partial.playing ?? currentState.playing,
    muted: partial.muted ?? currentState.muted,
    available: partial.available ?? currentState.available,
    currentTrack:
      partial.currentTrack !== undefined ? partial.currentTrack : currentState.currentTrack,
  };

  if (
    next.playing === currentState.playing &&
    next.muted === currentState.muted &&
    next.available === currentState.available &&
    next.currentTrack?.id === currentState.currentTrack?.id
  ) {
    return;
  }

  currentState = next;
  notifyListeners();
}

function resolveMusicUrl(file: string): string {
  const rawBase = import.meta.env?.BASE_URL ?? '/';
  const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  let cleaned = file.trim().replace(/^\/+/, '');
  if (cleaned.startsWith('audio/')) {
    cleaned = cleaned.slice('audio/'.length);
  }
  return `${base}audio/${cleaned}`;
}

async function checkMusicFileExists(url: string): Promise<boolean> {
  const cached = trackExistsCache.get(url);
  if (cached !== undefined) {
    return cached;
  }

  if (typeof caches !== 'undefined') {
    try {
      const cacheMatch = await caches.match(url);
      if (cacheMatch) {
        trackExistsCache.set(url, true);
        return true;
      }
    } catch {
      // Ignore CacheStorage errors
    }
  }

  if (typeof fetch !== 'function') {
    return false;
  }

  try {
    const res = await fetch(url, { method: 'HEAD' });
    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    const isAudio =
      res.ok &&
      !contentType.includes('text/html') &&
      (contentType.startsWith('audio/') ||
        contentType.startsWith('video/mp4') ||
        contentType.includes('octet-stream'));
    if (isAudio) {
      trackExistsCache.set(url, true);
      return true;
    }
    if (res.status === 404 || (res.ok && !isAudio)) {
      trackExistsCache.set(url, false);
    }
    return false;
  } catch {
    return false;
  }
}

function clearFadeTimer(): void {
  if (fadeTimer !== null) {
    clearInterval(fadeTimer);
    fadeTimer = null;
  }
}

function clampVolume(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function getTargetVolume(): number {
  if (currentState.muted) {
    return 0;
  }
  return (isDucked ? DUCK_VOL : BASE_VOL) * currentGain;
}

function applyAudioVolume(volume: number): void {
  currentVolume = clampVolume(volume);
  if (!currentAudio) {
    return;
  }
  try {
    currentAudio.volume = currentVolume;
  } catch {
    // Ignore read-only volume errors on mobile platforms
  }
}

function fadeVolumeTo(target: number, durationMs: number): void {
  clearFadeTimer();
  const clampedTarget = clampVolume(target);

  if (!currentAudio) {
    currentVolume = clampedTarget;
    return;
  }

  const startVol = currentVolume;
  const delta = clampedTarget - startVol;
  if (Math.abs(delta) < 0.002 || durationMs <= 0) {
    applyAudioVolume(clampedTarget);
    return;
  }

  const startTime = Date.now();
  fadeTimer = setInterval(() => {
    if (!currentAudio) {
      clearFadeTimer();
      return;
    }
    const elapsed = Date.now() - startTime;
    const t = Math.min(1, elapsed / durationMs);
    // Smooth ease-out curve
    const eased = 1 - (1 - t) * (1 - t);
    applyAudioVolume(startVol + delta * eased);
    if (t >= 1) {
      clearFadeTimer();
    }
  }, FADE_TICK_MS);
}

function cleanupAudioElement(): void {
  clearFadeTimer();
  if (currentAudio) {
    try {
      currentAudio.onended = null;
      currentAudio.onerror = null;
      currentAudio.pause();
      currentAudio.currentTime = 0;
      currentAudio.src = '';
    } catch {
      // Ignore audio cleanup errors
    }
    currentAudio = null;
  }
  currentVolume = 0;
  currentGain = 1;
}

function buildRandomCandidateOrder(
  tracks: MusicTrack[],
  avoidTrackId: string | null,
): MusicTrack[] {
  const pool = [...tracks];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }

  if (avoidTrackId && pool.length > 1) {
    const avoidIndex = pool.findIndex((track) => track.id === avoidTrackId);
    if (avoidIndex >= 0 && avoidIndex < pool.length - 1) {
      const [avoided] = pool.splice(avoidIndex, 1);
      pool.push(avoided);
    }
  }

  return pool;
}

async function playRandomFromPool(
  tracks: MusicTrack[],
  avoidTrackId: string | null,
): Promise<boolean> {
  musicGeneration += 1;
  const generation = musicGeneration;
  cleanupAudioElement();

  if (tracks.length === 0 || typeof Audio === 'undefined') {
    setMusicState({
      playing: false,
      available: false,
      currentTrack: null,
    });
    return false;
  }

  activePlaylist = [...tracks];
  const candidates = buildRandomCandidateOrder(tracks, avoidTrackId);

  for (const track of candidates) {
    const url = resolveMusicUrl(track.file);
    const exists = await checkMusicFileExists(url);

    if (musicGeneration !== generation) {
      return false;
    }

    if (!exists) {
      continue;
    }

    try {
      const audio = new Audio(url);
      audio.loop = tracks.length === 1;
      audio.preload = 'auto';
      audio.muted = currentState.muted;
      currentAudio = audio;
      currentGain = trackGain(url);
      applyAudioVolume(0);

      audio.onended = () => {
        if (musicGeneration !== generation || audio.loop) {
          return;
        }
        void playRandomFromPool(activePlaylist, track.id);
      };

      audio.onerror = () => {
        if (musicGeneration !== generation) {
          return;
        }
        logger.debug('musicPlayer', 'Audio playback error, trying next track', track.id);
        void playRandomFromPool(activePlaylist, track.id);
      };

      setMusicState({
        playing: true,
        available: true,
        currentTrack: track,
      });

      await audio.play();

      if (musicGeneration !== generation) {
        return false;
      }

      fadeVolumeTo(getTargetVolume(), FADE_IN_MS);
      return true;
    } catch (err) {
      logger.debug('musicPlayer', 'Unable to start ambient track', err);
      cleanupAudioElement();
      if (musicGeneration !== generation) {
        return false;
      }
    }
  }

  setMusicState({
    playing: false,
    available: false,
    currentTrack: null,
  });
  return false;
}

export async function startSessionMusic(track: MusicTrack): Promise<boolean> {
  return playRandomFromPool([track], null);
}

export async function startRandomMusic(tracks: MusicTrack[]): Promise<boolean> {
  const avoidId = currentState.currentTrack?.id ?? null;
  return playRandomFromPool(tracks, avoidId);
}

export async function nextRandomMusic(tracks: MusicTrack[]): Promise<boolean> {
  const avoidId = currentState.currentTrack?.id ?? null;
  return playRandomFromPool(tracks, avoidId);
}

export function stopMusic(): void {
  musicGeneration += 1;
  cleanupAudioElement();
  setMusicState({
    playing: false,
    currentTrack: null,
  });
}

export function setMusicMuted(muted: boolean): void {
  setMusicState({ muted });
  if (currentAudio) {
    currentAudio.muted = muted;
    fadeVolumeTo(getTargetVolume(), MUTE_FADE_MS);
  }
}

export function setMusicDucked(ducked: boolean): void {
  if (isDucked === ducked) {
    return;
  }
  isDucked = ducked;
  if (currentAudio && currentState.playing) {
    const duration = ducked ? DUCK_DOWN_MS : DUCK_UP_MS;
    fadeVolumeTo(getTargetVolume(), duration);
  }
}

export function getMusicState(): MusicState {
  return { ...currentState };
}

export function subscribeMusicState(listener: MusicStateListener): () => void {
  listeners.add(listener);
  listener({ ...currentState });
  return () => {
    listeners.delete(listener);
  };
}
