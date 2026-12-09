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

  describe('hysteresis anti-oscillation', () => {
    it('prevents chatter between thresholdDb - hysteresisDb and thresholdDb', () => {
      const processor = new AgcProcessor({
        thresholdDb: -18,
        hysteresisDb: 3.5,
        attackMs: 10,
        releaseMs: 10,
        cooldownSec: 12,
      });

      // Push above threshold (-18 dB)
      let res = processor.step(-14, 100);
      expect(res.smoothedDb).toBeGreaterThanOrEqual(-18);
      expect(res.isClipping).toBe(true);

      // Drop to -20 dB (above -18 - 3.5 = -21.5 dB): must remain clipping
      for (let i = 0; i < 10; i += 1) {
        res = processor.step(-20, 50);
      }
      expect(res.smoothedDb).toBeCloseTo(-20, 1);
      expect(res.isClipping).toBe(true);

      // Drop to -24 dB (below -21.5 dB): must clear clipping
      for (let i = 0; i < 10; i += 1) {
        res = processor.step(-24, 50);
      }
      expect(res.smoothedDb).toBeLessThanOrEqual(-21.5);
      expect(res.isClipping).toBe(false);
    });
  });

  describe('cooldown alerts', () => {
    it('triggers once on clip and suppresses alerts until cooldownSec expires', () => {
      const processor = new AgcProcessor({
        thresholdDb: -18,
        hysteresisDb: 3.5,
        attackMs: 5,
        releaseMs: 50,
        cooldownSec: 12,
      });

      // First clip triggers alert
      const first = processor.step(-10, 50);
      expect(first.isClipping).toBe(true);
      expect(first.shouldTriggerAlert).toBe(true);
      expect(first.cooldownRemainingSec).toBe(12);

      // Subsequent loud frames during cooldown do not re-trigger
      const second = processor.step(-10, 1000);
      expect(second.shouldTriggerAlert).toBe(false);
      expect(second.cooldownRemainingSec).toBeCloseTo(11, 4);

      // Advance 11 more seconds (total 12s elapsed since trigger): cooldown reaches 0 and re-triggers if still clipping
      for (let i = 0; i < 10; i += 1) {
        const mid = processor.step(-10, 1000);
        expect(mid.shouldTriggerAlert).toBe(false);
      }
      const afterCooldown = processor.step(-10, 1000);
      expect(afterCooldown.shouldTriggerAlert).toBe(true);
      expect(afterCooldown.cooldownRemainingSec).toBe(12);
    });
  });

  describe('3s calibration', () => {
    it('averages ambient RMS dB over 3s, updates baseline & clamped threshold, and notifies callback', () => {
      const onDone = vi.fn();
      const processor = new AgcProcessor(DEFAULT_AGC_CONFIG, onDone);

      processor.startCalibration(3000);

      // Feed 29 frames of 100 ms at -38 dB (2900 ms)
      for (let i = 0; i < 29; i += 1) {
        const step = processor.step(-38, 100);
        expect(step.isCalibrating).toBe(true);
        expect(step.shouldTriggerAlert).toBe(false);
        expect(step.calibrationProgress).toBeLessThan(1);
      }
      expect(onDone).not.toHaveBeenCalled();

      // 30th frame completes 3000 ms
      const doneStep = processor.step(-38, 100);
      expect(doneStep.isCalibrating).toBe(false);
      expect(doneStep.calibrationProgress).toBe(1);
      expect(onDone).toHaveBeenCalledTimes(1);

      const updated = processor.getConfig();
      expect(updated.baselineDb).toBe(-38);
      expect(updated.thresholdDb).toBe(-26); // clamp(-38 + 12, -32, -6)

      // Test threshold lower clamp (-50 + 12 = -38 -> clamped to -32)
      processor.startCalibration(3000);
      for (let i = 0; i < 30; i += 1) {
        processor.step(-50, 100);
      }
      expect(processor.getConfig().thresholdDb).toBe(-32);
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
