/**
 * Global game audio/music mute state persisted in localStorage.
 * Default is UNMUTED (false) so music & SFX start enabled in every game.
 */
import { safeGetJson, safeSetJson } from './storage';

const STORAGE_KEY = 'global-audio-muted';

type Listener = (muted: boolean) => void;

let globalMuted: boolean = safeGetJson<boolean>(STORAGE_KEY, false);
const listeners = new Set<Listener>();

export function isGlobalAudioMuted(): boolean {
  return globalMuted;
}

export function setGlobalAudioMuted(muted: boolean): void {
  if (globalMuted === muted) return;
  globalMuted = muted;
  safeSetJson(STORAGE_KEY, muted);
  listeners.forEach((fn) => {
    try {
      fn(globalMuted);
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function toggleGlobalAudioMuted(): boolean {
  setGlobalAudioMuted(!globalMuted);
  return globalMuted;
}

export function subscribeGlobalAudioMuted(listener: Listener): () => void {
  listeners.add(listener);
  listener(globalMuted);
  return () => {
    listeners.delete(listener);
  };
}
