import { logger } from './logger';

/**
 * Lets the VU meter hear what the app plays (echo reference). The mic hook registers its
 * AudioContext and a reference input node; audioPlayer routes the phrase element through
 * them (element -> destination + reference). Nothing is routed when no tap is registered
 * or the context is not running, so playback never depends on the tap.
 */
type Tap = { ctx: AudioContext; input: AudioNode };

let tap: Tap | null = null;
let referenceActive = false;

export function registerPlaybackTap(ctx: AudioContext, input: AudioNode): void {
  tap = { ctx, input };
}

export function unregisterPlaybackTap(ctx: AudioContext): void {
  if (tap?.ctx === ctx) {
    tap = null;
    referenceActive = false;
  }
}

/** True while the phrase being played is routed to the reference analyser. */
export function isReferenceActive(): boolean {
  return referenceActive && tap !== null && tap.ctx.state === 'running';
}

/**
 * Routes an element through the tap. Returns false (and leaves the element untouched,
 * so it plays normally) when the tap is missing or the context is not running.
 */
export function attachPlaybackElement(audio: HTMLAudioElement): boolean {
  if (!tap || tap.ctx.state !== 'running') {
    return false;
  }
  try {
    const node = tap.ctx.createMediaElementSource(audio);
    node.connect(tap.ctx.destination);
    node.connect(tap.input);
    referenceActive = true;
    return true;
  } catch (err) {
    logger.debug('playbackTap', 'MediaElementSource failed', err);
    return false;
  }
}

export function detachPlaybackElement(): void {
  referenceActive = false;
}
