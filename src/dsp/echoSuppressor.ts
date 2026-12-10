/**
 * Residual echo suppression for the VU meter.
 *
 * While the app plays a phrase, the speaker bleeds into the mic (browser AEC only removes
 * part of it). With a reference level (the phrase itself, same speech-band filter) the
 * coupling `mic - reference` is learned; the mic counts only when it exceeds the predicted
 * echo by a margin (a real voice on top). Without a reference (SpeechSynthesis) the level
 * is held at the pre-playback value. A short tail after playback is held too (reverb).
 * Pure logic: no Web Audio here.
 */

export const ECHO_DB_FLOOR = -60;

export type EchoSuppressorConfig = {
  /** A voice must exceed the predicted echo by this much to be shown. */
  marginDb: number;
  /** Suppression continues this long after the playback ended. */
  tailMs: number;
  /** Safety: "playing" for longer than this is a stuck flag; the mic is passed through again. */
  maxPlayingMs: number;
  /** Reference below this level is treated as "no reference signal". */
  refMinDb: number;
  initialCouplingDb: number;
  /** Mic-ref spread (dB, max-min) under which the mic is considered to track the reference. */
  trackSpreadDb: number;
  trackWindowMs: number;
  couplingMinDb: number;
  couplingMaxDb: number;
  /** Coupling smoother: fast for the first `fastLearnMs` of learning, then slow. */
  couplingFastTauMs: number;
  couplingSlowTauMs: number;
  fastLearnMs: number;
  /** Reference smoother (covers the speaker-to-mic delay): instant attack, slower release. */
  refReleaseTauMs: number;
  /** Pre-playback level tracker. */
  preLevelTauMs: number;
  /** Displayed level smoother. */
  outAttackTauMs: number;
  outReleaseTauMs: number;
};

export const DEFAULT_ECHO_CONFIG: EchoSuppressorConfig = {
  marginDb: 6,
  tailMs: 250,
  maxPlayingMs: 30000,
  refMinDb: -50,
  initialCouplingDb: 3,
  trackSpreadDb: 6,
  trackWindowMs: 300,
  couplingMinDb: -45,
  couplingMaxDb: 6,
  couplingFastTauMs: 200,
  couplingSlowTauMs: 1500,
  fastLearnMs: 600,
  refReleaseTauMs: 150,
  preLevelTauMs: 400,
  outAttackTauMs: 60,
  outReleaseTauMs: 200,
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function approach(current: number, target: number, dtMs: number, tauMs: number): number {
  if (dtMs <= 0) {
    return current;
  }
  return current + (1 - Math.exp(-dtMs / Math.max(1, tauMs))) * (target - current);
}

export class EchoSuppressor {
  private readonly cfg: EchoSuppressorConfig;
  private couplingDb: number;
  private learnedMs = 0;
  private refDb = ECHO_DB_FLOOR;
  private preLevelDb = ECHO_DB_FLOOR;
  private outDb = ECHO_DB_FLOOR;
  private tailLeftMs = 0;
  private wasPlaying = false;
  private initialised = false;
  private suppressing = false;
  private track: { t: number; obs: number; ref: number }[] = [];
  private clock = 0;
  private playingMs = 0;

  constructor(config?: Partial<EchoSuppressorConfig>) {
    this.cfg = { ...DEFAULT_ECHO_CONFIG, ...config };
    this.couplingDb = this.cfg.initialCouplingDb;
  }

  public getCouplingDb(): number {
    return this.couplingDb;
  }

  /** Restores a learned coupling (clamped). */
  public setCouplingDb(db: number): void {
    if (Number.isFinite(db)) {
      this.couplingDb = clamp(db, this.cfg.couplingMinDb, this.cfg.couplingMaxDb);
      this.learnedMs = this.cfg.fastLearnMs;
    }
  }

  /** Forgets the learned coupling (back to the conservative default). */
  public resetCoupling(): void {
    this.couplingDb = this.cfg.initialCouplingDb;
    this.learnedMs = 0;
  }

  public isSuppressing(): boolean {
    return this.suppressing;
  }

  public reset(): void {
    this.refDb = ECHO_DB_FLOOR;
    this.track = [];
    this.preLevelDb = ECHO_DB_FLOOR;
    this.outDb = ECHO_DB_FLOOR;
    this.tailLeftMs = 0;
    this.wasPlaying = false;
    this.initialised = false;
    this.suppressing = false;
    this.playingMs = 0;
  }

  /**
   * @param micDb speech-band mic level (dB)
   * @param refDb speech-band level of the played signal, or null when there is no reference
   *   (SpeechSynthesis, tap unavailable)
   * @param playing the app is playing a phrase
   * @param dtMs time since the previous frame
   * @returns the level to display / feed to the AGC
   */
  public step(micDb: number, refDb: number | null, playing: boolean, dtMs: number): number {
    const c = this.cfg;
    const dt = Number.isFinite(dtMs) && dtMs > 0 ? dtMs : 0;
    const mic = clamp(Number.isFinite(micDb) ? micDb : ECHO_DB_FLOOR, ECHO_DB_FLOOR, 0);

    if (!this.initialised) {
      this.preLevelDb = mic;
      this.outDb = mic;
      this.initialised = true;
    }

    if (playing) {
      this.playingMs += dt;
      if (this.playingMs > c.maxPlayingMs) {
        // Stuck "playing" flag: stop suppressing so the meter lives again.
        playing = false;
        this.wasPlaying = false;
        this.tailLeftMs = 0;
      }
    } else {
      this.playingMs = 0;
    }

    if (playing) {
      this.tailLeftMs = c.tailMs;
    } else if (this.wasPlaying) {
      this.tailLeftMs = c.tailMs;
    } else {
      this.tailLeftMs = Math.max(0, this.tailLeftMs - dt);
    }
    this.wasPlaying = playing;

    const active = playing || this.tailLeftMs > 0;
    this.suppressing = active;

    if (!active) {
      // Normal listening: track the pre-playback level and pass the mic through.
      this.preLevelDb = approach(this.preLevelDb, mic, dt, c.preLevelTauMs);
      this.outDb = mic;
      this.refDb = ECHO_DB_FLOOR;
      this.track = [];
      return mic;
    }

    let target = this.preLevelDb;

    if (playing && refDb !== null && Number.isFinite(refDb)) {
      const ref = clamp(refDb, ECHO_DB_FLOOR, 0);
      // Instant attack (no lag after the phrase starts), slower release (speaker-to-mic delay).
      this.refDb = ref > this.refDb ? ref : approach(this.refDb, ref, dt, c.refReleaseTauMs);
      if (this.refDb > c.refMinDb) {
        const predicted = this.refDb + this.couplingDb;
        const isVoice = mic > predicted + c.marginDb;
        const observed = clamp(mic - this.refDb, c.couplingMinDb, c.couplingMaxDb);
        this.clock += dt;
        this.track.push({ t: this.clock, obs: clamp(mic - ref, c.couplingMinDb, c.couplingMaxDb), ref });
        while (this.track.length > 0 && this.clock - this.track[0].t > c.trackWindowMs) {
          this.track.shift();
        }
        let tracking = false;
        if (this.track.length > 1 && this.clock - this.track[0].t >= c.trackWindowMs * 0.8) {
          let lo = Infinity;
          let hi = -Infinity;
          let rlo = Infinity;
          let rhi = -Infinity;
          for (const p of this.track) {
            lo = Math.min(lo, p.obs);
            hi = Math.max(hi, p.obs);
            rlo = Math.min(rlo, p.ref);
            rhi = Math.max(rhi, p.ref);
          }
          // Tracking needs the reference to move (speech does) and the gap to stay stable:
          // a steady voice over a steady reference proves nothing.
          tracking = hi - lo <= c.trackSpreadDb && rhi - rlo >= c.trackSpreadDb;
        }
        // A stable mic-ref gap means the mic follows the reference: that is bleed, learn it in
        // both directions. Otherwise learn only from frames that are not a voice.
        if (!isVoice || tracking) {
          const tau = this.learnedMs < c.fastLearnMs ? c.couplingFastTauMs : c.couplingSlowTauMs;
          this.couplingDb = clamp(
            approach(this.couplingDb, observed, dt, tau),
            c.couplingMinDb,
            c.couplingMaxDb,
          );
          this.learnedMs += dt;
        }
        if (isVoice && !tracking) {
          target = mic;
        }
      }
    }

    this.outDb = approach(
      this.outDb,
      target,
      dt,
      target > this.outDb ? c.outAttackTauMs : c.outReleaseTauMs,
    );
    return this.outDb;
  }
}
