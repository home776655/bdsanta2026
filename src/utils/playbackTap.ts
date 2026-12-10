import { logger } from './logger';

/**
 * Lets the VU meter hear what the app plays (echo reference).
 *
 * One shared AudioContext lives for the whole page (browsers cap the number of contexts, and
 * a closed one cannot be reused). A media element can be wrapped by createMediaElementSource
 * only once, forever, so the wrapper is cached per element: audioPlayer reuses one element.
 * Once wrapped, the element's sound goes only through the graph (element -> destination, plus
 * the reference input while the mic hook has registered one). If the context is not running
 * the wrapped element would be silent, so callers use `isTapUsable` and fall back to a
 * plain element.
 */
type Tap = { ctx: AudioContext; input: AudioNode };
type Wrapped = { ctx: AudioContext; node: MediaElementAudioSourceNode; ref: AudioNode | null };

let sharedCtx: AudioContext | null = null;
let tap: Tap | null = null;
let referenceActive = false;
const wrapped = new WeakMap<HTMLAudioElement, Wrapped>();
let wrappedElement: HTMLAudioElement | null = null;

/** The page-wide AudioContext (created on first use, replaced only if it was closed). */
export function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') {
    return null;
  }
  if (sharedCtx && sharedCtx.state !== 'closed') {
    return sharedCtx;
  }
  const win = window as Window & { webkitAudioContext?: typeof AudioContext };
  const Ctor = window.AudioContext ?? win.webkitAudioContext;
  if (!Ctor) {
    return null;
  }
  try {
    sharedCtx = new Ctor();
  } catch (err) {
    logger.warn('playbackTap', 'AudioContext creation failed', err);
    sharedCtx = null;
  }
  return sharedCtx;
}

/** Resumes the shared context if it is not running; resolves after at most `timeoutMs`. */
export async function ensureContextRunning(timeoutMs = 400): Promise<boolean> {
  const ctx = sharedCtx;
  if (!ctx || ctx.state === 'closed') {
    return false;
  }
  if (ctx.state !== 'running') {
    try {
      await Promise.race([
        ctx.resume(),
        new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
      ]);
    } catch {
      // resume can reject without a user gesture
    }
  }
  return (ctx.state as AudioContextState) === 'running';
}

function disconnectRef(w: Wrapped): void {
  if (w.ref) {
    try {
      w.node.disconnect(w.ref);
    } catch {
      // not connected
    }
    w.ref = null;
  }
}

function connectRef(w: Wrapped): void {
  if (tap && tap.ctx === w.ctx && w.ref !== tap.input) {
    disconnectRef(w);
    try {
      w.node.connect(tap.input);
      w.ref = tap.input;
    } catch (err) {
      logger.debug('playbackTap', 'reference connect failed', err);
    }
  }
}

export function registerPlaybackTap(ctx: AudioContext, input: AudioNode): void {
  tap = { ctx, input };
  if (wrappedElement) {
    const w = wrapped.get(wrappedElement);
    if (w) {
      connectRef(w);
    }
  }
}

export function unregisterPlaybackTap(ctx: AudioContext): void {
  if (tap?.ctx === ctx) {
    tap = null;
    referenceActive = false;
    if (wrappedElement) {
      const w = wrapped.get(wrappedElement);
      if (w) {
        disconnectRef(w);
      }
    }
  }
}

/** True while the phrase being played is routed to the reference analyser. */
export function isReferenceActive(): boolean {
  return referenceActive && tap !== null && tap.ctx.state === 'running';
}

/** True when playing `audio` would be audible: not wrapped, or wrapped on a running context. */
export function isTapUsable(audio: HTMLAudioElement): boolean {
  const w = wrapped.get(audio);
  return !w || (w.ctx.state === 'running' && w.ctx === sharedCtx);
}

/**
 * Routes an element through the shared context (once per element) and, when a tap is
 * registered, to the reference input. Returns false (element untouched, plays normally)
 * when the context is missing or not running, or the element was wrapped by a dead context.
 */
export function attachPlaybackElement(audio: HTMLAudioElement): boolean {
  const ctx = sharedCtx;
  if (!ctx || ctx.state !== 'running') {
    return false;
  }
  try {
    let w = wrapped.get(audio);
    if (!w) {
      const node = ctx.createMediaElementSource(audio);
      node.connect(ctx.destination);
      w = { ctx, node, ref: null };
      wrapped.set(audio, w);
      wrappedElement = audio;
    } else if (w.ctx !== ctx) {
      return false;
    }
    connectRef(w);
    referenceActive = w.ref !== null;
    return true;
  } catch (err) {
    logger.debug('playbackTap', 'MediaElementSource failed', err);
    return false;
  }
}

export function detachPlaybackElement(): void {
  referenceActive = false;
}

/** Test helper. */
export function resetPlaybackTapForTests(): void {
  sharedCtx = null;
  tap = null;
  referenceActive = false;
  wrappedElement = null;
}
