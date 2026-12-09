import type { PlaybackRequest, PlaybackSource } from '../types';
import { logger } from './logger';
import { setMusicDucked } from './musicPlayer';
import { attachPlaybackElement, detachPlaybackElement } from './playbackTap';

type AudioState = {
  playing: boolean;
  source: PlaybackSource | null;
};

type AudioStateListener = (state: AudioState) => void;

const fileExistsCache = new Map<string, boolean>();
const listeners = new Set<AudioStateListener>();

let currentState: AudioState = { playing: false, source: null };
let currentAudio: HTMLAudioElement | null = null;
let currentUtterance: SpeechSynthesisUtterance | null = null;
let playbackGeneration = 0;

function setAudioState(next: AudioState): void {
  if (currentState.playing === next.playing && currentState.source === next.source) {
    return;
  }
  currentState = next;
  setMusicDucked(next.playing);
  listeners.forEach((listener) => {
    try {
      listener(currentState);
    } catch {
      // Ignore subscriber errors
    }
  });
}

function resolveAudioUrl(audioPath: string): string {
  const rawBase = import.meta.env?.BASE_URL ?? '/';
  const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  let cleaned = audioPath.trim().replace(/^\/+/, '');
  if (cleaned.startsWith('audio/')) {
    cleaned = cleaned.slice('audio/'.length);
  }
  return `${base}audio/${cleaned}`;
}

async function checkAudioFileExists(url: string): Promise<boolean> {
  const cached = fileExistsCache.get(url);
  if (cached !== undefined) {
    return cached;
  }

  if (typeof caches !== 'undefined') {
    try {
      const cacheMatch = await caches.match(url);
      if (cacheMatch) {
        fileExistsCache.set(url, true);
        return true;
      }
    } catch {
      // Ignore CacheStorage lookup errors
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
      fileExistsCache.set(url, true);
      return true;
    }
    if (res.status === 404 || (res.ok && !isAudio)) {
      fileExistsCache.set(url, false);
    }
    return false;
  } catch {
    return false;
  }
}

function stopActiveElements(): void {
  detachPlaybackElement();
  if (currentAudio) {
    try {
      currentAudio.onended = null;
      currentAudio.onerror = null;
      currentAudio.pause();
      currentAudio.currentTime = 0;
      currentAudio.src = '';
    } catch {
      // Ignore cleanup errors
    }
    currentAudio = null;
  }

  if (currentUtterance) {
    currentUtterance.onend = null;
    currentUtterance.onerror = null;
    currentUtterance = null;
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore speechSynthesis cancel errors
    }
  }
}

function selectItalianVoice(lang: string): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return null;
  }
  try {
    const voices = window.speechSynthesis.getVoices();
    const normalizedLang = lang.toLowerCase();
    const exactMatch = voices.find((v) => v.lang.toLowerCase() === normalizedLang);
    if (exactMatch) {
      return exactMatch;
    }
    const prefix = normalizedLang.split('-')[0] || 'it';
    return voices.find((v) => v.lang.toLowerCase().startsWith(prefix)) ?? null;
  } catch {
    return null;
  }
}

function playWithTts(
  req: PlaybackRequest,
  generation: number,
): { source: PlaybackSource; error?: string } {
  const text = req.fallbackText.trim();
  if (!text) {
    setAudioState({ playing: false, source: null });
    return { source: 'silent' };
  }

  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    typeof SpeechSynthesisUtterance === 'undefined'
  ) {
    setAudioState({ playing: false, source: null });
    return { source: 'silent' };
  }

  try {
    const lang = req.lang ?? 'it-IT';
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    utterance.rate = req.rate ?? 0.96;

    const voice = selectItalianVoice(lang);
    if (voice) {
      utterance.voice = voice;
    }

    utterance.onend = () => {
      if (currentUtterance === utterance) {
        currentUtterance = null;
      }
      if (playbackGeneration === generation) {
        setAudioState({ playing: false, source: null });
      }
    };
    utterance.onerror = () => {
      if (currentUtterance === utterance) {
        currentUtterance = null;
      }
      if (playbackGeneration === generation) {
        setAudioState({ playing: false, source: null });
      }
    };

    currentUtterance = utterance;
    setAudioState({ playing: true, source: 'tts' });
    window.speechSynthesis.speak(utterance);
    return { source: 'tts' };
  } catch (err) {
    currentUtterance = null;
    logger.warn('audioPlayer', 'SpeechSynthesis fallback failed', err);
    setAudioState({ playing: false, source: null });
    return { source: 'silent', error: err instanceof Error ? err.message : 'TTS failed' };
  }
}

export async function playCue(
  req: PlaybackRequest,
): Promise<{ source: PlaybackSource; error?: string }> {
  playbackGeneration += 1;
  const generation = playbackGeneration;
  stopActiveElements();

  if (req.audioPath && typeof Audio !== 'undefined') {
    const url = resolveAudioUrl(req.audioPath);
    const exists = await checkAudioFileExists(url);

    if (playbackGeneration !== generation) {
      return { source: 'silent' };
    }

    if (exists) {
      try {
        const audio = new Audio(url);
        currentAudio = audio;
        attachPlaybackElement(audio);

        audio.onended = () => {
          if (playbackGeneration === generation) {
            currentAudio = null;
            detachPlaybackElement();
            setAudioState({ playing: false, source: null });
          }
        };
        audio.onerror = () => {
          if (playbackGeneration === generation) {
            currentAudio = null;
            detachPlaybackElement();
            setAudioState({ playing: false, source: null });
          }
        };

        setAudioState({ playing: true, source: 'file' });
        await audio.play();

        if (playbackGeneration !== generation) {
          return { source: 'silent' };
        }
        return { source: 'file' };
      } catch (err) {
        logger.debug('audioPlayer', 'Audio file playback failed, falling back to TTS', err);
        currentAudio = null;
        if (playbackGeneration !== generation) {
          return { source: 'silent' };
        }
      }
    }
  }

  return playWithTts(req, generation);
}

export function stopCue(): void {
  playbackGeneration += 1;
  stopActiveElements();
  setAudioState({ playing: false, source: null });
  setMusicDucked(false);
}

export function isAudioPlaying(): boolean {
  return currentState.playing;
}

export function subscribeAudioState(listener: AudioStateListener): () => void {
  listeners.add(listener);
  listener(currentState);
  return () => {
    listeners.delete(listener);
  };
}
