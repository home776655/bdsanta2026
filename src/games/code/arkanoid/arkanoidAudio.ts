import { isGlobalAudioMuted } from '../../../utils/audioSettings';
import type { BrickKind } from './arkanoidLogic';

export class BrickAudioFx {
  private ctx: AudioContext | null = null;
  private disposed = false;

  private ensureCtx(): AudioContext | null {
    if (this.disposed || isGlobalAudioMuted() || typeof window === 'undefined') {
      return null;
    }
    if (!this.ctx) {
      const win = window as Window & { webkitAudioContext?: typeof AudioContext };
      const Ctor = window.AudioContext ?? win.webkitAudioContext;
      if (!Ctor) return null;
      try {
        this.ctx = new Ctor();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx.state === 'running' ? this.ctx : null;
  }

  private tone(
    freq: number,
    endFreq: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    delay = 0,
  ): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);
    }
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.015);
  }

  public playBrickImpact(kind: BrickKind, broken: boolean): void {
    if (kind === 'Token') {
      // Translucent Glass chime / shatter
      this.tone(1480, 1760, 0.08, 'sine', 0.055);
      if (broken) {
        this.tone(2217, 2637, 0.09, 'sine', 0.045, 0.03);
        this.tone(2960, 2400, 0.07, 'triangle', 0.03, 0.06);
      }
    } else if (kind === 'Over-Hype') {
      // Brushed Metal clang
      this.tone(410, 320, 0.11, 'triangle', 0.06);
      this.tone(635, 510, 0.09, 'square', 0.024, 0.005);
      if (broken) {
        this.tone(890, 520, 0.12, 'triangle', 0.045, 0.035);
      }
    } else if (kind === 'Bias') {
      // Amber Crystal resonant ping
      this.tone(987, 1174, 0.1, 'sine', 0.055);
      this.tone(1480, 1480, 0.08, 'triangle', 0.03, 0.02);
      if (broken) {
        this.tone(1975, 2349, 0.11, 'sine', 0.045, 0.04);
      }
    } else if (kind === 'Allucinazione') {
      // Ruby Prism crisp snap
      this.tone(740, 460, 0.085, 'triangle', 0.055);
      if (broken) {
        this.tone(1108, 1396, 0.09, 'sine', 0.045, 0.03);
      }
    } else {
      // Halluc. Core: Heavy Armored Core thud / detonation
      this.tone(155, 68, 0.14, 'sawtooth', 0.065);
      this.tone(230, 110, 0.11, 'square', 0.035);
      if (broken) {
        this.tone(310, 55, 0.25, 'sawtooth', 0.07, 0.03);
        this.tone(880, 440, 0.18, 'triangle', 0.045, 0.06);
      }
    }
  }

  public playPaddleHit(): void {
    this.tone(320, 540, 0.065, 'triangle', 0.05);
  }

  public playWallTick(): void {
    this.tone(460, 420, 0.04, 'sine', 0.03);
  }

  public dispose(): void {
    this.disposed = true;
    if (this.ctx) {
      const c = this.ctx;
      this.ctx = null;
      void c.close().catch(() => {});
    }
  }
}
