/**
 * Zero-dependency Web Audio API multi-track chiptune & synth soundtrack + SFX engine.
 * Automatically honors global mute state (header button) and auto-unlocks on first
 * pointer/key gesture for iOS Safari & Android Chrome.
 */
import { isGlobalAudioMuted, subscribeGlobalAudioMuted } from './audioSettings';
import { isGameMusicActive } from './gameMusic';

export type ChiptuneTrack =
  | 'hex-calm'
  | 'hex-groove'
  | 'hex-boss'
  | 'arcade-pulse'
  | 'dsp-chill'
  | 'space-synth';

interface TrackDef {
  bpm: number;
  leadType: OscillatorType;
  bassType: OscillatorType;
  leadVol: number;
  bassVol: number;
  lead: number[];
  bass: number[];
}

const TRACKS: Record<ChiptuneTrack, TrackDef> = {
  'hex-calm': {
    bpm: 112,
    leadType: 'square',
    bassType: 'triangle',
    leadVol: 0.026,
    bassVol: 0.048,
    lead: [64, 0, 67, 71, 74, 0, 71, 67, 69, 0, 71, 74, 76, 0, 74, 71],
    bass: [45, 45, 52, 45, 43, 43, 50, 43, 41, 41, 48, 41, 43, 43, 50, 47],
  },
  'hex-groove': {
    bpm: 126,
    leadType: 'square',
    bassType: 'sawtooth',
    leadVol: 0.026,
    bassVol: 0.032,
    lead: [69, 72, 0, 76, 74, 72, 69, 0, 67, 71, 74, 0, 79, 76, 74, 72],
    bass: [45, 0, 57, 45, 43, 0, 55, 43, 41, 0, 53, 41, 43, 47, 50, 55],
  },
  'hex-boss': {
    bpm: 142,
    leadType: 'sawtooth',
    bassType: 'square',
    leadVol: 0.024,
    bassVol: 0.034,
    lead: [64, 67, 70, 71, 76, 0, 74, 71, 70, 67, 64, 0, 71, 74, 76, 79],
    bass: [40, 40, 47, 40, 43, 43, 50, 43, 42, 42, 49, 42, 40, 43, 47, 52],
  },
  'arcade-pulse': {
    bpm: 134,
    leadType: 'square',
    bassType: 'triangle',
    leadVol: 0.026,
    bassVol: 0.046,
    lead: [69, 72, 76, 0, 79, 76, 72, 74, 76, 0, 72, 69, 67, 69, 72, 0],
    bass: [45, 0, 45, 52, 43, 0, 43, 50, 41, 0, 41, 48, 40, 43, 47, 52],
  },
  'dsp-chill': {
    bpm: 104,
    leadType: 'triangle',
    bassType: 'sine',
    leadVol: 0.036,
    bassVol: 0.055,
    lead: [72, 0, 76, 0, 79, 76, 74, 0, 71, 0, 74, 0, 76, 74, 72, 0],
    bass: [48, 48, 55, 48, 45, 45, 52, 45, 43, 43, 50, 43, 45, 45, 48, 43],
  },
  'space-synth': {
    bpm: 92,
    leadType: 'sine',
    bassType: 'triangle',
    leadVol: 0.034,
    bassVol: 0.052,
    lead: [57, 64, 69, 72, 69, 64, 57, 64, 55, 62, 67, 71, 67, 62, 55, 62],
    bass: [33, 33, 45, 33, 33, 33, 45, 33, 31, 31, 43, 31, 31, 31, 43, 31],
  },
};

function getAudioCtxCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as Window & { webkitAudioContext?: typeof AudioContext };
  return window.AudioContext ?? win.webkitAudioContext ?? null;
}

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export class ChiptuneSynth {
  private ctx: AudioContext | null = null;
  private timerId: number | null = null;
  private step = 0;
  private playing = false;
  private desiredTrack: ChiptuneTrack | null = null;
  private localMuted = false;
  private disposed = false;
  private unsubGlobal: (() => void) | null = null;
  private unlockBound: (() => void) | null = null;

  constructor() {
    this.unsubGlobal = subscribeGlobalAudioMuted((muted) => {
      if (this.disposed) return;
      if (muted) {
        this.pauseLoopOnly();
      } else if (this.desiredTrack && !this.localMuted) {
        this.startLoopInternal(this.desiredTrack);
      }
    });
  }

  private isMuted(): boolean {
    return this.disposed || this.localMuted || isGlobalAudioMuted();
  }

  private attachGestureUnlock(): void {
    if (this.unlockBound || typeof window === 'undefined') return;
    const handler = () => {
      if (this.disposed) return;
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      } else if (!this.ctx && this.desiredTrack && !this.isMuted()) {
        this.startLoopInternal(this.desiredTrack);
      }
      if (this.ctx && this.ctx.state === 'running') {
        this.detachGestureUnlock();
      }
    };
    this.unlockBound = handler;
    window.addEventListener('pointerdown', handler, { passive: true });
    window.addEventListener('keydown', handler, { passive: true });
  }

  private detachGestureUnlock(): void {
    if (!this.unlockBound || typeof window === 'undefined') return;
    window.removeEventListener('pointerdown', this.unlockBound);
    window.removeEventListener('keydown', this.unlockBound);
    this.unlockBound = null;
  }

  private ensureContext(): AudioContext | null {
    if (this.isMuted()) return null;
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
        this.attachGestureUnlock();
      }
      return this.ctx;
    }
    const Ctor = getAudioCtxCtor();
    if (!Ctor) return null;
    try {
      this.ctx = new Ctor();
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
        this.attachGestureUnlock();
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private playTone(
    freq: number,
    durationSec: number,
    type: OscillatorType,
    volume: number,
    delaySec = 0,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running' || freq <= 0) return;

    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.025);
  }

  private pauseLoopOnly(): void {
    this.playing = false;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  private startLoopInternal(track: ChiptuneTrack): void {
    this.pauseLoopOnly();
    if (this.isMuted() || isGameMusicActive()) return;
    this.ensureContext();
    this.attachGestureUnlock();

    const def = TRACKS[track];
    const stepMs = Math.round((60 / def.bpm / 2) * 1000);
    this.step = 0;
    this.playing = true;

    const tick = () => {
      if (!this.playing || this.isMuted() || isGameMusicActive()) return;
      const ctx = this.ctx;
      if (!ctx || ctx.state !== 'running') return;
      const idx = this.step % def.lead.length;
      const leadNote = def.lead[idx];
      const bassNote = def.bass[idx];
      if (leadNote > 0) {
        this.playTone(midiToHz(leadNote), (stepMs / 1000) * 0.86, def.leadType, def.leadVol);
      }
      if (bassNote > 0) {
        this.playTone(midiToHz(bassNote), (stepMs / 1000) * 0.92, def.bassType, def.bassVol);
      }
      this.step += 1;
    };

    tick();
    this.timerId = window.setInterval(tick, stepMs);
  }

  public startMusic(track: ChiptuneTrack = 'hex-calm'): void {
    this.desiredTrack = track;
    this.localMuted = false;
    this.startLoopInternal(track);
  }

  public stopMusic(): void {
    this.desiredTrack = null;
    this.pauseLoopOnly();
  }

  public setLocalMuted(muted: boolean): void {
    this.localMuted = muted;
    if (muted) {
      this.pauseLoopOnly();
    } else if (this.desiredTrack && !isGlobalAudioMuted()) {
      this.startLoopInternal(this.desiredTrack);
    }
  }

  public playBlip(high = false): void {
    this.playTone(high ? 880 : 587.33, 0.07, 'square', 0.04);
  }

  public playPoint(): void {
    this.playTone(784, 0.06, 'triangle', 0.05, 0);
    this.playTone(1046.5, 0.09, 'triangle', 0.05, 0.055);
  }

  public playPowerup(): void {
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((hz, i) => {
      this.playTone(hz, 0.09, 'square', 0.036, i * 0.045);
    });
  }

  public playLevelUp(): void {
    [440, 554.37, 659.25, 880, 1108.73].forEach((hz, i) => {
      this.playTone(hz, 0.14, 'triangle', 0.05, i * 0.075);
    });
  }

  public playShoot(): void {
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.085);
    gain.gain.setValueAtTime(0.038, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  public playHit(): void {
    this.playTone(175, 0.11, 'sawtooth', 0.048);
  }

  public playFail(): void {
    this.playTone(260, 0.12, 'sawtooth', 0.045, 0);
    this.playTone(170, 0.18, 'sawtooth', 0.045, 0.11);
  }

  public playWin(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((hz, i) => {
      this.playTone(hz, 0.15, 'square', 0.042, i * 0.085);
    });
  }

  public dispose(): void {
    this.disposed = true;
    this.desiredTrack = null;
    this.pauseLoopOnly();
    this.detachGestureUnlock();
    if (this.unsubGlobal) {
      this.unsubGlobal();
      this.unsubGlobal = null;
    }
    if (this.ctx) {
      const c = this.ctx;
      this.ctx = null;
      void c.close().catch(() => {});
    }
  }
}
