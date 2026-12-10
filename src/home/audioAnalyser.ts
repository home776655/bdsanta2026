/** One shared AudioContext + AnalyserNode for the Home music element (source created once per element). */
let ctx: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
const sources = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>();
let lastSource: MediaElementAudioSourceNode | null = null;
let failed = false;

function getCtx(): AudioContext | null {
  if (failed) return null;
  if (ctx) return ctx;
  try {
    const C: typeof AudioContext | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) {
      failed = true;
      return null;
    }
    ctx = new C();
    analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.5;
    analyser.minDecibels = -90;
    analyser.maxDecibels = -15;
    analyser.connect(ctx.destination);
  } catch {
    failed = true;
    ctx = null;
    analyser = null;
  }
  return ctx;
}

/**
 * Attach the element to the analyser. Returns null (use the idle animation) when the context is not
 * running yet: the element is attached only to a running context, so the music is never silenced.
 */
export function attachAnalyser(el: HTMLMediaElement): AnalyserNode | null {
  const c = getCtx();
  if (!c || !analyser) return null;
  if (c.state !== 'running') {
    void c.resume().catch(() => undefined);
    return null;
  }
  try {
    let src = sources.get(el);
    if (!src) {
      src = c.createMediaElementSource(el);
      sources.set(el, src);
    }
    if (lastSource !== src) {
      lastSource?.disconnect();
      src.connect(analyser);
      lastSource = src;
    }
    return analyser;
  } catch {
    return null;
  }
}

/** Call from a user gesture. */
export function resumeAnalyserContext(): void {
  if (ctx && ctx.state !== 'running') void ctx.resume().catch(() => undefined);
}

/** Create the context inside a user gesture so it can start running. */
export function primeAnalyserContext(): void {
  const c = getCtx();
  if (c && c.state !== 'running') void c.resume().catch(() => undefined);
}
