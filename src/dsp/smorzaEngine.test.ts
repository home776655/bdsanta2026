import { describe, expect, it } from 'vitest';
import {
  ATTACK_MAX_MS,
  ATTACK_MIN_MS,
  RELEASE_MAX_MS,
  RELEASE_MIN_MS,
  SMORZA_DEFAULTS,
  SMORZA_PRESETS,
  SMORZA_RATIOS,
  attackMsToNorm,
  computeMeterSnapshot,
  computeStaticCompression,
  normToAttackMs,
  normToReleaseMs,
  releaseMsToNorm,
  stepCompressionEnvelope,
} from './smorzaEngine';

describe('smorzaEngine', () => {
  describe('computeStaticCompression', () => {
    it('applies no reduction when input is at or below threshold', () => {
      const below = computeStaticCompression(15, 20, 10, 0, false);
      expect(below.rawOutput).toBe(15);
      expect(below.reduction).toBe(0);
      expect(below.makeupRecovery).toBe(0);
      expect(below.output).toBe(15);

      const atThreshold = computeStaticCompression(20, 20, 'inf', 50, false);
      expect(atThreshold.rawOutput).toBe(20);
      expect(atThreshold.reduction).toBe(0);
      expect(atThreshold.output).toBe(20);
    });

    it('compresses accurately above threshold for 2:1, 4:1, 10:1, and 20:1 ratios', () => {
      // input 100, threshold 20 => excess 80
      const r2 = computeStaticCompression(100, 20, 2, 0, false);
      expect(r2.rawOutput).toBeCloseTo(60, 5);
      expect(r2.reduction).toBeCloseTo(40, 5);
      expect(r2.output).toBeCloseTo(60, 5);

      const r4 = computeStaticCompression(100, 20, 4, 0, false);
      expect(r4.rawOutput).toBeCloseTo(40, 5);
      expect(r4.reduction).toBeCloseTo(60, 5);
      expect(r4.output).toBeCloseTo(40, 5);

      const r10 = computeStaticCompression(100, 20, 10, 0, false);
      expect(r10.rawOutput).toBeCloseTo(28, 5);
      expect(r10.reduction).toBeCloseTo(72, 5);
      expect(r10.output).toBeCloseTo(28, 5);

      const r20 = computeStaticCompression(100, 20, 20, 0, false);
      expect(r20.rawOutput).toBeCloseTo(24, 5);
      expect(r20.reduction).toBeCloseTo(76, 5);
      expect(r20.output).toBeCloseTo(24, 5);
    });

    it('hard-limits with inf ratio so rawOutput never exceeds threshold', () => {
      for (const threshold of [5, 20, 50]) {
        for (const input of [threshold + 1, 75, 100]) {
          const res = computeStaticCompression(input, threshold, 'inf', 0, false);
          expect(res.rawOutput).toBe(threshold);
          expect(res.output).toBe(threshold);
          expect(res.reduction).toBeCloseTo(input - threshold, 5);
        }
      }
    });

    it('recovers lost enthusiasm via makeupGain and clamps output to 100%', () => {
      // input 100, threshold 20, ratio 10 => rawOutput 28, reduction 72
      const halfMakeup = computeStaticCompression(100, 20, 10, 50, false);
      expect(halfMakeup.makeupRecovery).toBeCloseTo(36, 5);
      expect(halfMakeup.output).toBeCloseTo(64, 5);

      const fullMakeup = computeStaticCompression(100, 20, 10, 100, false);
      expect(fullMakeup.makeupRecovery).toBeCloseTo(72, 5);
      expect(fullMakeup.output).toBeCloseTo(100, 5);

      // Over-range makeupGain input gets clamped so output never exceeds 100
      const clamped = computeStaticCompression(100, 10, 'inf', 150, false);
      expect(clamped.output).toBe(100);
    });

    it('enforces linear 1:1 output and zero reduction in CEO Bypass mode', () => {
      for (const input of [0, 33, 88, 100]) {
        const res = computeStaticCompression(input, 5, 'inf', 40, true);
        expect(res.rawOutput).toBe(input);
        expect(res.output).toBe(input);
        expect(res.reduction).toBe(0);
        expect(res.makeupRecovery).toBe(0);
      }
    });
  });

  describe('stepCompressionEnvelope', () => {
    it('clamps almost instantaneously at 0.1ms attack and releases slowly at 10s-30s', () => {
      // Attack: 0 -> 72 with 0.1ms attack over a single 16ms animation frame
      const attacked = stepCompressionEnvelope(0, 72, 0.1, 10000, 16);
      expect(attacked).toBeCloseTo(72, 3);

      // Slower attack (500ms) over 16ms moves only partially
      const slowAttacked = stepCompressionEnvelope(0, 72, 500, 10000, 16);
      expect(slowAttacked).toBeGreaterThan(0);
      expect(slowAttacked).toBeLessThan(10);

      // Release: 72 -> 0 with 10000ms release over 16ms moves very little
      const releasedSlow = stepCompressionEnvelope(72, 0, 0.1, 10000, 16);
      expect(releasedSlow).toBeGreaterThan(71);
      expect(releasedSlow).toBeLessThan(72);

      // Fast release (100ms) recovers much faster than 30000ms release
      const released100 = stepCompressionEnvelope(72, 0, 0.1, 100, 50);
      const released30k = stepCompressionEnvelope(72, 0, 0.1, 30000, 50);
      expect(released100).toBeLessThan(released30k);
    });
  });

  describe('presets and defaults', () => {
    it('provides exactly 6 valid presets with expected names and bounded parameters', () => {
      expect(SMORZA_PRESETS).toHaveLength(6);

      const expectedNames = [
        'Constructive Andrea',
        'One Step at a Time',
        'Classic Andrea',
        'Monday Management Meeting',
        'Full Smorza Usei',
        'Post AI Revelation',
      ];
      expect(SMORZA_PRESETS.map((p) => p.name)).toEqual(expectedNames);

      for (const preset of SMORZA_PRESETS) {
        const { threshold, ratio, attackMs, releaseMs, makeupGain } = preset.params;
        expect(threshold).toBeGreaterThanOrEqual(0);
        expect(threshold).toBeLessThanOrEqual(100);
        expect(SMORZA_RATIOS).toContain(ratio);
        expect(attackMs).toBeGreaterThanOrEqual(ATTACK_MIN_MS);
        expect(attackMs).toBeLessThanOrEqual(ATTACK_MAX_MS);
        expect(releaseMs).toBeGreaterThanOrEqual(RELEASE_MIN_MS);
        expect(releaseMs).toBeLessThanOrEqual(RELEASE_MAX_MS);
        expect(makeupGain).toBeGreaterThanOrEqual(0);
        expect(makeupGain).toBeLessThanOrEqual(100);
      }
    });

    it('matches Classic Andrea default settings', () => {
      expect(SMORZA_DEFAULTS.threshold).toBe(20);
      expect(SMORZA_DEFAULTS.ratio).toBe(10);
      expect(SMORZA_DEFAULTS.attackMs).toBe(0.1);
      expect(SMORZA_DEFAULTS.releaseMs).toBe(10000);
      expect(SMORZA_DEFAULTS.makeupGain).toBe(0);
      expect(SMORZA_DEFAULTS.ceoBypass).toBe(false);
    });
  });

  describe('log-scale helpers and meter snapshots', () => {
    it('maps attack and release boundaries accurately on log scale', () => {
      expect(attackMsToNorm(ATTACK_MIN_MS)).toBeCloseTo(0, 6);
      expect(attackMsToNorm(ATTACK_MAX_MS)).toBeCloseTo(1, 6);
      expect(normToAttackMs(0)).toBeCloseTo(ATTACK_MIN_MS, 2);
      expect(normToAttackMs(1)).toBeCloseTo(ATTACK_MAX_MS, 2);

      expect(releaseMsToNorm(RELEASE_MIN_MS)).toBeCloseTo(0, 6);
      expect(releaseMsToNorm(RELEASE_MAX_MS)).toBeCloseTo(1, 6);
      expect(normToReleaseMs(0)).toBe(RELEASE_MIN_MS);
      expect(normToReleaseMs(1)).toBe(RELEASE_MAX_MS);
    });

    it('reports accurate status labels for bypass, linear, and limiting states', () => {
      const bypassSnap = computeMeterSnapshot({ ...SMORZA_DEFAULTS, ceoBypass: true }, 50);
      expect(bypassSnap.statusLabel).toBe('BYPASS · ANTONIO APPROVES');
      expect(bypassSnap.reduction).toBe(0);

      const linearSnap = computeMeterSnapshot({ ...SMORZA_DEFAULTS, inputEnthusiasm: 15 }, 0);
      expect(linearSnap.statusLabel).toBe('LINEAR · SAFE');

      const limitSnap = computeMeterSnapshot(
        { ...SMORZA_DEFAULTS, inputEnthusiasm: 95, threshold: 5, ratio: 'inf' },
        90,
      );
      expect(limitSnap.statusLabel).toBe('HARD SMORZA LIMITING');
      expect(limitSnap.isLimiting).toBe(true);
    });
  });
});
