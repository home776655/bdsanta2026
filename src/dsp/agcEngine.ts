import type { AgcConfig, AgcStepResult, EscalationLevel, FrameMetrics } from '../types';

export const DB_FLOOR = -60;

export const DEFAULT_AGC_CONFIG: AgcConfig = {
  thresholdDb: -18,
  hysteresisDb: 3.5,
  attackMs: 45,
  releaseMs: 420,
  cooldownSec: 12,
  baselineDb: -34,
};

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

export class AgcProcessor {
  private config: AgcConfig;
  private onCalibrationComplete?: (config: AgcConfig) => void;

  private smoothedDb = DB_FLOOR;
  private peakHoldDb = DB_FLOOR;
  private isClipping = false;
  private cooldownRemainingSec = 0;

  private isCalibrating = false;
  private calibrationDurationMs = 3000;
  private calibrationElapsedMs = 0;
  private calibrationSumDb = 0;
  private calibrationSamplesCount = 0;

  constructor(
    initialConfig?: Partial<AgcConfig>,
    onCalibrationComplete?: (config: AgcConfig) => void,
  ) {
    this.config = { ...DEFAULT_AGC_CONFIG, ...initialConfig };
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
    this.calibrationElapsedMs = 0;
    this.calibrationSumDb = 0;
    this.calibrationSamplesCount = 0;
  }

  public cancelCalibration(): void {
    this.isCalibrating = false;
    this.calibrationElapsedMs = 0;
    this.calibrationSumDb = 0;
    this.calibrationSamplesCount = 0;
  }

  public reset(): void {
    this.smoothedDb = DB_FLOOR;
    this.peakHoldDb = DB_FLOOR;
    this.isClipping = false;
    this.cooldownRemainingSec = 0;
    this.cancelCalibration();
  }

  public step(inputDb: number, dtMs: number): AgcStepResult {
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

    let calibrationProgress = 0;
    if (this.isCalibrating) {
      const calDt = Math.min(safeDtMs, 100);
      this.calibrationElapsedMs += calDt;
      this.calibrationSumDb += clampedInputDb;
      this.calibrationSamplesCount += 1;
      calibrationProgress = clamp(
        this.calibrationElapsedMs / this.calibrationDurationMs,
        0,
        1,
      );

      if (this.calibrationElapsedMs >= this.calibrationDurationMs) {
        const avgDb =
          this.calibrationSamplesCount > 0
            ? this.calibrationSumDb / this.calibrationSamplesCount
            : this.config.baselineDb;
        const newBaseline = Number(clamp(avgDb, DB_FLOOR, -18).toFixed(1));
        const newThreshold = Number(clamp(newBaseline + 12, -32, -6).toFixed(1));

        this.config = {
          ...this.config,
          baselineDb: newBaseline,
          thresholdDb: newThreshold,
        };
        this.isCalibrating = false;
        calibrationProgress = 1;
        this.onCalibrationComplete?.(this.getConfig());
      }
    }

    this.cooldownRemainingSec = Math.max(
      0,
      this.cooldownRemainingSec - safeDtMs / 1000,
    );

    if (!this.isClipping && this.smoothedDb >= this.config.thresholdDb) {
      this.isClipping = true;
    } else if (
      this.isClipping &&
      this.smoothedDb <= this.config.thresholdDb - this.config.hysteresisDb
    ) {
      this.isClipping = false;
    }

    let shouldTriggerAlert = false;
    if (!this.isCalibrating && this.isClipping && this.cooldownRemainingSec <= 0) {
      shouldTriggerAlert = true;
      this.cooldownRemainingSec = this.config.cooldownSec;
    }

    const level = mapDbToEscalationLevel(
      this.smoothedDb,
      this.config.thresholdDb,
      this.config.baselineDb,
    );

    return {
      smoothedDb: this.smoothedDb,
      peakHoldDb: this.peakHoldDb,
      level,
      isClipping: this.isClipping,
      shouldTriggerAlert,
      cooldownRemainingSec: this.cooldownRemainingSec,
      isCalibrating: this.isCalibrating,
      calibrationProgress,
    };
  }
}
