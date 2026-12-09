import type { AgcConfig, AgcStepResult, EscalationLevel, FrameMetrics } from '../types';

export const DB_FLOOR = -60;

export const DEFAULT_AGC_CONFIG: AgcConfig = {
  thresholdDb: -22,
  baselineDb: -40,
  marginDb: 12,
  holdMs: 400,
  gapMs: 1200,
  attackMs: 45,
  releaseMs: 420,
};

/** Calibration: threshold = measured floor + this margin, then clamped. */
export const CALIBRATION_MARGIN_DB = 18;
export const CALIBRATION_THRESHOLD_MIN_DB = -30;
export const CALIBRATION_THRESHOLD_MAX_DB = -8;
/** Calibration is repeated when p90 - p50 of the room noise exceeds this (someone is talking). */
const CALIBRATION_MAX_SPREAD_DB = 8;
const CALIBRATION_MAX_RETRIES = 2;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function amplitudeToDb(amp: number): number {
  if (!Number.isFinite(amp) || amp <= 0) {
    return DB_FLOOR;
  }
  const db = 20 * Math.log10(amp);
  return clamp(db, DB_FLOOR, 0);
}

export function computeFrameMetrics(samples: Float32Array): FrameMetrics {
  if (samples.length === 0) {
    return {
      rms: 0,
      peak: 0,
      rmsDb: DB_FLOOR,
      peakDb: DB_FLOOR,
    };
  }

  let sumSq = 0;
  let peak = 0;

  for (let i = 0; i < samples.length; i += 1) {
    const sample = samples[i];
    const abs = Math.abs(sample);
    sumSq += sample * sample;
    if (abs > peak) {
      peak = abs;
    }
  }

  const rms = Math.sqrt(sumSq / samples.length);
  return {
    rms,
    peak,
    rmsDb: amplitudeToDb(rms),
    peakDb: amplitudeToDb(peak),
  };
}

export function mapDbToEscalationLevel(
  smoothedDb: number,
  thresholdDb: number,
  baselineDb: number,
): EscalationLevel {
  const span = Math.max(4, thresholdDb - baselineDb);
  const level1Cutoff = baselineDb + span * 0.35;
  const level2Cutoff = baselineDb + span * 0.65;

  if (smoothedDb < level1Cutoff) {
    return 1;
  }
  if (smoothedDb < level2Cutoff) {
    return 2;
  }
  if (smoothedDb < thresholdDb) {
    return 3;
  }
  if (smoothedDb < thresholdDb + 6) {
    return 4;
  }
  return 5;
}

const PEAK_DECAY_DB_PER_SEC = 10;
/** Noise floor: falls fast, rises slowly, and never rises more than this above the calibrated floor. */
const FLOOR_FALL_TAU_MS = 300;
const FLOOR_RISE_DB_PER_SEC = 1;
const FLOOR_MAX_DRIFT_DB = 10;
/** While below the threshold the hold counter drains at this fraction of real time (speech has pauses). */
const HOLD_DRAIN_RATIO = 0.5;
/** Safety: if the phrase never starts playing after a trigger, resume after this long. */
const PENDING_TIMEOUT_MS = 3000;

type PhrasePhase = 'idle' | 'pending' | 'playing';

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) {
    return DB_FLOOR;
  }
  const idx = clamp(Math.round((sorted.length - 1) * p), 0, sorted.length - 1);
  return sorted[idx];
}

export class AgcProcessor {
  private config: AgcConfig;
  private onCalibrationComplete?: (config: AgcConfig) => void;

  private smoothedDb = DB_FLOOR;
  private peakHoldDb = DB_FLOOR;
  private noiseFloorDb: number;
  private holdMs = 0;
  private phase: PhrasePhase = 'idle';
  private pendingMs = 0;
  private gapRemainingMs = 0;

  private isCalibrating = false;
  private calibrationDurationMs = 3000;
  private calibrationElapsedMs = 0;
  private calibrationSamples: number[] = [];
  private calibrationRetries = 0;

  constructor(
    initialConfig?: Partial<AgcConfig>,
    onCalibrationComplete?: (config: AgcConfig) => void,
  ) {
    this.config = { ...DEFAULT_AGC_CONFIG, ...initialConfig };
    this.noiseFloorDb = this.config.baselineDb;
    this.onCalibrationComplete = onCalibrationComplete;
  }

  public getConfig(): AgcConfig {
    return { ...this.config };
  }

  public updateConfig(partial: Partial<AgcConfig>): void {
    this.config = { ...this.config, ...partial };
  }

  public setOnCalibrationComplete(callback?: (config: AgcConfig) => void): void {
    this.onCalibrationComplete = callback;
  }

  public startCalibration(durationMs = 3000): void {
    this.isCalibrating = true;
    this.calibrationDurationMs = Math.max(100, durationMs);
    this.calibrationRetries = 0;
    this.restartCalibrationWindow();
    this.holdMs = 0;
  }

  public cancelCalibration(): void {
    this.isCalibrating = false;
    this.calibrationRetries = 0;
    this.restartCalibrationWindow();
  }

  public reset(): void {
    this.smoothedDb = DB_FLOOR;
    this.peakHoldDb = DB_FLOOR;
    this.noiseFloorDb = this.config.baselineDb;
    this.holdMs = 0;
    this.phase = 'idle';
    this.pendingMs = 0;
    this.gapRemainingMs = 0;
    this.cancelCalibration();
  }

  private restartCalibrationWindow(): void {
    this.calibrationElapsedMs = 0;
    this.calibrationSamples = [];
  }

  private finishCalibrationWindow(): boolean {
    const sorted = [...this.calibrationSamples].sort((a, b) => a - b);
    const p50 = percentile(sorted, 0.5);
    const p90 = percentile(sorted, 0.9);

    if (p90 - p50 > CALIBRATION_MAX_SPREAD_DB && this.calibrationRetries < CALIBRATION_MAX_RETRIES) {
      this.calibrationRetries += 1;
      this.restartCalibrationWindow();
      return false;
    }

    // Median: robust against a few loud frames even after the retries are used up.
    const baselineDb = Number(clamp(p50, DB_FLOOR, -12).toFixed(1));
    const thresholdDb = Number(
      clamp(
        baselineDb + CALIBRATION_MARGIN_DB,
        CALIBRATION_THRESHOLD_MIN_DB,
        CALIBRATION_THRESHOLD_MAX_DB,
      ).toFixed(1),
    );
    this.config = { ...this.config, baselineDb, thresholdDb };
    this.noiseFloorDb = baselineDb;
    this.isCalibrating = false;
    this.holdMs = 0;
    this.onCalibrationComplete?.(this.getConfig());
    return true;
  }

  private effectiveThresholdDb(): number {
    return Math.max(this.config.thresholdDb, this.noiseFloorDb + this.config.marginDb);
  }

  /**
   * One analysis frame.
   * @param inputDb band-passed RMS level of the frame (relative dBFS)
   * @param dtMs time since the previous frame
   * @param phrasePlaying the app is playing a phrase: the mic is ignored for triggering
   */
  public step(inputDb: number, dtMs: number, phrasePlaying = false): AgcStepResult {
    const safeDtMs = Number.isFinite(dtMs) && dtMs > 0 ? dtMs : 0;
    const clampedInputDb = clamp(
      Number.isFinite(inputDb) ? inputDb : DB_FLOOR,
      DB_FLOOR,
      0,
    );

    const tauMs =
      clampedInputDb > this.smoothedDb
        ? Math.max(1, this.config.attackMs)
        : Math.max(1, this.config.releaseMs);

    const alpha = safeDtMs === 0 ? 0 : 1 - Math.exp(-safeDtMs / tauMs);
    this.smoothedDb = this.smoothedDb + alpha * (clampedInputDb - this.smoothedDb);

    const decayedPeak = this.peakHoldDb - (safeDtMs / 1000) * PEAK_DECAY_DB_PER_SEC;
    this.peakHoldDb = Math.max(DB_FLOOR, clampedInputDb, decayedPeak);

    // Phrase state machine: no overlap, gap after the phrase has ended.
    if (phrasePlaying) {
      this.phase = 'playing';
    } else if (this.phase === 'playing') {
      this.phase = 'idle';
      this.gapRemainingMs = this.config.gapMs;
    } else if (this.phase === 'pending') {
      this.pendingMs += safeDtMs;
      if (this.pendingMs >= PENDING_TIMEOUT_MS) {
        this.phase = 'idle';
        this.gapRemainingMs = this.config.gapMs;
      }
    }
    if (this.phase === 'idle') {
      this.gapRemainingMs = Math.max(0, this.gapRemainingMs - safeDtMs);
    }

    let calibrationProgress = 0;
    if (this.isCalibrating) {
      this.calibrationElapsedMs += Math.min(safeDtMs, 100);
      this.calibrationSamples.push(clampedInputDb);
      calibrationProgress = clamp(
        this.calibrationElapsedMs / this.calibrationDurationMs,
        0,
        1,
      );
      if (this.calibrationElapsedMs >= this.calibrationDurationMs) {
        if (this.finishCalibrationWindow()) {
          calibrationProgress = 1;
        } else {
          calibrationProgress = 0;
        }
      }
    }

    const listening = !this.isCalibrating && this.phase === 'idle';

    // Adaptive noise floor (fast falling, slow rising), frozen while the app speaks.
    if (!this.isCalibrating && this.phase !== 'playing' && this.phase !== 'pending') {
      if (clampedInputDb < this.noiseFloorDb) {
        const fallAlpha = safeDtMs === 0 ? 0 : 1 - Math.exp(-safeDtMs / FLOOR_FALL_TAU_MS);
        this.noiseFloorDb += fallAlpha * (clampedInputDb - this.noiseFloorDb);
      } else {
        const riseCap = this.config.baselineDb + FLOOR_MAX_DRIFT_DB;
        const rise = (safeDtMs / 1000) * FLOOR_RISE_DB_PER_SEC;
        this.noiseFloorDb = Math.max(
          this.noiseFloorDb,
          Math.min(this.noiseFloorDb + rise, clampedInputDb, riseCap),
        );
      }
      this.noiseFloorDb = clamp(this.noiseFloorDb, DB_FLOOR, 0);
    }

    const effectiveThresholdDb = this.effectiveThresholdDb();

    // Sustained-level detector on the raw frame level: bumps and clicks cannot fill it.
    if (listening) {
      if (clampedInputDb >= effectiveThresholdDb) {
        this.holdMs = Math.min(this.config.holdMs, this.holdMs + safeDtMs);
      } else {
        this.holdMs = Math.max(0, this.holdMs - safeDtMs * HOLD_DRAIN_RATIO);
      }
    } else {
      this.holdMs = 0;
    }

    let shouldTriggerAlert = false;
    if (listening && this.gapRemainingMs <= 0 && this.holdMs >= this.config.holdMs) {
      shouldTriggerAlert = true;
      this.holdMs = 0;
      this.phase = 'pending';
      this.pendingMs = 0;
    }

    const level = mapDbToEscalationLevel(
      this.smoothedDb,
      effectiveThresholdDb,
      this.noiseFloorDb,
    );

    return {
      smoothedDb: this.smoothedDb,
      peakHoldDb: this.peakHoldDb,
      level,
      isClipping: this.smoothedDb >= effectiveThresholdDb && !this.isCalibrating,
      shouldTriggerAlert,
      noiseFloorDb: this.noiseFloorDb,
      effectiveThresholdDb,
      gapRemainingSec: this.gapRemainingMs / 1000,
      isCalibrating: this.isCalibrating,
      calibrationProgress,
      calibrationRetries: this.calibrationRetries,
    };
  }
}
