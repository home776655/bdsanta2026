import { describe, expect, it, vi } from 'vitest';
import {
  AgcProcessor,
  DB_FLOOR,
  DEFAULT_AGC_CONFIG,
  amplitudeToDb,
  computeFrameMetrics,
  mapDbToEscalationLevel,
} from './agcEngine';

describe('agcEngine DSP', () => {
  describe('computeFrameMetrics', () => {
    it('returns DB_FLOOR for empty or silent frames', () => {
      const empty = computeFrameMetrics(new Float32Array(0));
      expect(empty).toEqual({
        rms: 0,
        peak: 0,
        rmsDb: DB_FLOOR,
        peakDb: DB_FLOOR,
      });

      const silent = computeFrameMetrics(new Float32Array(256));
      expect(silent.rms).toBe(0);
      expect(silent.peak).toBe(0);
      expect(silent.rmsDb).toBe(DB_FLOOR);
      expect(silent.peakDb).toBe(DB_FLOOR);
    });

    it('computes accurate RMS and peak dB for non-zero signal', () => {
      const samples = new Float32Array([0.5, -0.5, 0.5, -0.5]);
      const metrics = computeFrameMetrics(samples);

      expect(metrics.rms).toBeCloseTo(0.5, 6);
      expect(metrics.peak).toBeCloseTo(0.5, 6);
      expect(metrics.rmsDb).toBeCloseTo(amplitudeToDb(0.5), 4);
      expect(metrics.rmsDb).toBeCloseTo(-6.0206, 2);
      expect(metrics.peakDb).toBeCloseTo(-6.0206, 2);
    });
  });

  describe('attack and release smoothing', () => {
    it('reacts faster during attack than during release', () => {
      const processor = new AgcProcessor({
        attackMs: 45,
        releaseMs: 420,
      });

      // Step once with high input (-10 dB from -60 dB floor) for 45 ms (1 attack tau)
      const attackStep = processor.step(-10, 45);
      const expectedAfterOneTau = DB_FLOOR + (1 - Math.exp(-1)) * (-10 - DB_FLOOR);
      expect(attackStep.smoothedDb).toBeCloseTo(expectedAfterOneTau, 3);

      // Drive near -10 dB
      let currentDb = attackStep.smoothedDb;
      for (let i = 0; i < 15; i += 1) {
        currentDb = processor.step(-10, 45).smoothedDb;
      }
      expect(currentDb).toBeGreaterThan(-10.1);

      // Drop input to -50 dB for 45 ms: release tau is 420 ms, so drop should be small
      const releaseStep = processor.step(-50, 45);
      const dropDelta = currentDb - releaseStep.smoothedDb;
      const attackDelta = attackStep.smoothedDb - DB_FLOOR;
      expect(dropDelta).toBeLessThan(attackDelta * 0.25);
    });
  });

  describe('speech-driven trigger', () => {
    const DT = 20;

    /** Calibrated processor: quiet room at roomDb. */
    function calibrated(roomDb: number): AgcProcessor {
      const processor = new AgcProcessor();
      processor.startCalibration(3000);
      for (let i = 0; i < 150; i += 1) {
        processor.step(roomDb, DT);
      }
      return processor;
    }

    function run(
      processor: AgcProcessor,
      db: number,
      ms: number,
      playing = false,
    ): { triggers: number; last: ReturnType<AgcProcessor['step']> } {
      let triggers = 0;
      let last = processor.step(db, 0, playing);
      for (let t = 0; t < ms; t += DT) {
        last = processor.step(db, DT, playing);
        if (last.shouldTriggerAlert) {
          triggers += 1;
        }
      }
      return { triggers, last };
    }

    it('does not trigger on steady noise above the old default threshold', () => {
      // Fan at -15 dBFS (old default threshold was -18): calibration learns it.
      const processor = calibrated(-15);
      expect(processor.getConfig().baselineDb).toBe(-15);
      expect(processor.getConfig().thresholdDb).toBeGreaterThan(-15);
      expect(run(processor, -15, 30_000).triggers).toBe(0);
    });

    it('triggers on sustained speech-like level and not before the hold time', () => {
      const processor = calibrated(-50);
      const speech = processor.getConfig().thresholdDb + 8;
      expect(run(processor, speech, 300).triggers).toBe(0);
      expect(run(processor, speech, 300).triggers).toBe(1);
    });

    it('triggers on speech with short pauses between syllables', () => {
      const processor = calibrated(-50);
      const speech = processor.getConfig().thresholdDb + 8;
      let triggers = 0;
      for (let i = 0; i < 12; i += 1) {
        triggers += run(processor, speech, 140).triggers;
        triggers += run(processor, -50, 60).triggers;
      }
      expect(triggers).toBeGreaterThanOrEqual(1);
    });

    it('does not trigger on a 100 ms bump', () => {
      const processor = calibrated(-50);
      const loud = processor.getConfig().thresholdDb + 25;
      let triggers = run(processor, loud, 100).triggers;
      triggers += run(processor, -50, 5_000).triggers;
      expect(triggers).toBe(0);
    });

    it('triggers again after the phrase ended plus the gap, with the level still high', () => {
      const processor = calibrated(-50);
      const speech = processor.getConfig().thresholdDb + 8;
      const gapMs = processor.getConfig().gapMs;

      expect(run(processor, speech, 600).triggers).toBe(1);
      // phrase plays for 3 s: no trigger while playing, even though the level is high
      expect(run(processor, speech, 3_000, true).triggers).toBe(0);
      // phrase ended: still blocked during the gap
      expect(run(processor, speech, gapMs - 200).triggers).toBe(0);
      // gap over, level never dropped: next trigger without falling below the threshold
      expect(run(processor, speech, 600).triggers).toBe(1);
    });

    it('does not trigger while a phrase is playing, and not on a level that was loud only then', () => {
      const processor = calibrated(-50);
      const speech = processor.getConfig().thresholdDb + 8;
      expect(run(processor, speech, 5_000, true).triggers).toBe(0);
      // Back to silence when the phrase ends: nothing pending.
      expect(run(processor, -50, 5_000).triggers).toBe(0);
    });

    it('does not trigger twice before the phrase starts playing (pending)', () => {
      const processor = calibrated(-50);
      const speech = processor.getConfig().thresholdDb + 8;
      expect(run(processor, speech, 2_000).triggers).toBe(1);
    });

    it('resumes after a pending timeout if the phrase never played', () => {
      const processor = calibrated(-50);
      const speech = processor.getConfig().thresholdDb + 8;
      expect(run(processor, speech, 8_000).triggers).toBeGreaterThanOrEqual(2);
    });

    it('lets the level keep escalating while loud', () => {
      const processor = calibrated(-50);
      const thr = processor.getConfig().thresholdDb;
      const first = run(processor, thr + 2, 800).last;
      const loud = run(processor, thr + 12, 1_500).last;
      expect(loud.level).toBeGreaterThan(first.level);
      expect(loud.level).toBe(5);
    });

    it('adaptive floor rises slowly and falls fast', () => {
      const processor = calibrated(-50);
      const floor0 = run(processor, -50, 100).last.noiseFloorDb;
      const raised = run(processor, -35, 4_000).last.noiseFloorDb;
      expect(raised).toBeGreaterThan(floor0);
      expect(raised).toBeLessThan(floor0 + 6); // ~1 dB/s
      const fallen = run(processor, -60, 3_000).last.noiseFloorDb;
      expect(fallen).toBeLessThan(raised - 5);
    });
  });

  describe('3s calibration', () => {
    it('uses the median ambient level over 3s, sets floor and threshold, and notifies', () => {
      const onDone = vi.fn();
      const processor = new AgcProcessor(DEFAULT_AGC_CONFIG, onDone);
      processor.startCalibration(3000);

      for (let i = 0; i < 29; i += 1) {
        const step = processor.step(-38, 100);
        expect(step.isCalibrating).toBe(true);
        expect(step.shouldTriggerAlert).toBe(false);
        expect(step.calibrationProgress).toBeLessThan(1);
      }
      expect(onDone).not.toHaveBeenCalled();

      const doneStep = processor.step(-38, 100);
      expect(doneStep.isCalibrating).toBe(false);
      expect(doneStep.calibrationProgress).toBe(1);
      expect(onDone).toHaveBeenCalledTimes(1);

      const updated = processor.getConfig();
      expect(updated.baselineDb).toBe(-38);
      expect(updated.thresholdDb).toBe(-20); // -38 + 18

      // Quiet room: threshold lower clamp
      processor.startCalibration(3000);
      for (let i = 0; i < 30; i += 1) {
        processor.step(-60, 100);
      }
      expect(processor.getConfig().thresholdDb).toBe(-30);
    });

    it('retries when someone talks during calibration, then uses the median', () => {
      const onDone = vi.fn();
      const processor = new AgcProcessor(DEFAULT_AGC_CONFIG, onDone);
      processor.startCalibration(3000);

      // 3 s with half of the frames loud: high spread -> retry
      let last = processor.step(-50, 100);
      for (let i = 0; i < 30; i += 1) {
        last = processor.step(i % 2 === 0 ? -50 : -15, 100);
      }
      expect(onDone).not.toHaveBeenCalled();
      expect(last.isCalibrating).toBe(true);
      expect(last.calibrationRetries).toBe(1);

      // quiet retry succeeds
      for (let i = 0; i < 30; i += 1) {
        last = processor.step(-50, 100);
      }
      expect(onDone).toHaveBeenCalledTimes(1);
      expect(processor.getConfig().baselineDb).toBe(-50);
    });

    it('stops retrying after 2 retries and keeps a robust median', () => {
      const onDone = vi.fn();
      const processor = new AgcProcessor(DEFAULT_AGC_CONFIG, onDone);
      processor.startCalibration(3000);
      for (let i = 0; i < 100; i += 1) {
        processor.step(i % 4 === 0 ? -15 : -50, 100);
      }
      expect(onDone).toHaveBeenCalledTimes(1);
      expect(processor.getConfig().baselineDb).toBe(-50);
    });
  });

  describe('mapDbToEscalationLevel', () => {
    it('maps smoothed dB monotonically across levels 1..5', () => {
      expect(mapDbToEscalationLevel(-40, -18, -34)).toBe(1);
      expect(mapDbToEscalationLevel(-26, -18, -34)).toBe(2);
      expect(mapDbToEscalationLevel(-20, -18, -34)).toBe(3);
      expect(mapDbToEscalationLevel(-16, -18, -34)).toBe(4);
      expect(mapDbToEscalationLevel(-10, -18, -34)).toBe(5);
    });
  });
});
