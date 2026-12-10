import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Handler = (() => void) | null;
class FakeAudio {
  static instances: FakeAudio[] = [];
  static rejectPlay = false;
  onended: Handler = null;
  onerror: Handler = null;
  onpause: Handler = null;
  onabort: Handler = null;
  onplaying: Handler = null;
  onloadedmetadata: Handler = null;
  src = '';
  duration = 2;
  currentTime = 0;
  preload = '';
  constructor() {
    FakeAudio.instances.push(this);
  }
  play(): Promise<void> {
    return FakeAudio.rejectPlay ? Promise.reject(new Error('NotAllowed')) : Promise.resolve();
  }
  pause(): void {}
  load(): void {}
  removeAttribute(): void {
    this.src = '';
  }
}

async function load() {
  vi.resetModules();
  return import('./audioPlayer');
}

const req = { audioPath: 'x/a.mp3', fallbackText: '' };

describe('audioPlayer state machine', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeAudio.instances = [];
    FakeAudio.rejectPlay = false;
    vi.stubGlobal('Audio', FakeAudio);
    vi.stubGlobal('caches', undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'audio/mpeg' }) })),
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('reuses one element for consecutive phrases and resets on ended', async () => {
    const p = await load();
    for (let i = 0; i < 6; i++) {
      await p.playCue({ ...req, audioPath: `x/${i}.mp3` });
      expect(p.isAudioPlaying()).toBe(true);
      FakeAudio.instances[0].onended?.();
      expect(p.isAudioPlaying()).toBe(false);
    }
    expect(FakeAudio.instances).toHaveLength(1);
  });

  it('watchdog resets the state when ended never fires', async () => {
    const p = await load();
    await p.playCue(req);
    FakeAudio.instances[0].onloadedmetadata?.();
    expect(p.isAudioPlaying()).toBe(true);
    await vi.advanceTimersByTimeAsync(2900);
    expect(p.isAudioPlaying()).toBe(true);
    await vi.advanceTimersByTimeAsync(200);
    expect(p.isAudioPlaying()).toBe(false);
  });

  it('resets when play() rejects (no TTS available)', async () => {
    const p = await load();
    FakeAudio.rejectPlay = true;
    await p.playCue(req);
    expect(p.isAudioPlaying()).toBe(false);
  });

  it('resets on error, pause and abort', async () => {
    const p = await load();
    for (const ev of ['onerror', 'onpause', 'onabort'] as const) {
      await p.playCue(req);
      expect(p.isAudioPlaying()).toBe(true);
      FakeAudio.instances[0].onplaying?.();
      FakeAudio.instances[0][ev]?.();
      expect(p.isAudioPlaying()).toBe(false);
    }
  });

  it('ignores pause/abort events queued by loading the next src before playing starts', async () => {
    const p = await load();
    await p.playCue(req);
    expect(FakeAudio.instances[0].onpause).toBeNull();
    expect(FakeAudio.instances[0].onabort).toBeNull();
    FakeAudio.instances[0].onplaying?.();
    expect(FakeAudio.instances[0].onpause).not.toBeNull();
  });

  it('a stale end event of an older phrase does not reset the new one', async () => {
    const p = await load();
    await p.playCue(req);
    const first = FakeAudio.instances[0].onended;
    await p.playCue(req);
    first?.();
    expect(p.isAudioPlaying()).toBe(true);
  });
});
