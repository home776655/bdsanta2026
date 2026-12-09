import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FLAGS,
  computeOfficialEstimate,
  evaluateAndreaValidation,
  type ComplexityLevel,
  type EstimatorFlags,
} from './timeEstimatorEngine';

const ALL_FLAGS_TRUE: EstimatorFlags = {
  requirementsIncomplete: true,
  legacyCode: true,
  multiplePlatforms: true,
  externalDependencies: true,
  testingRequired: true,
  customerValidation: true,
  automotiveCert: true,
  aiExcuse: true,
};

describe('timeEstimatorEngine — Official BDsound Estimate', () => {
  it('ALWAYS returns "5 MINUTI" with confidence 100 for trivial complexity, even when all 8 flags are true', () => {
    const direct = computeOfficialEstimate('trivial');
    expect(direct).toEqual({
      officialEstimate: '5 MINUTI',
      confidence: 100,
    });

    const evaluatedDefault = evaluateAndreaValidation(
      'trivial',
      DEFAULT_FLAGS,
      'Cambiare una costante di timeout',
      () => 0.9,
    );
    expect(evaluatedDefault.officialEstimate).toBe('5 MINUTI');
    expect(evaluatedDefault.confidence).toBe(100);

    const evaluatedAllFlags = evaluateAndreaValidation(
      'trivial',
      ALL_FLAGS_TRUE,
      'Cambiare una costante in un firmware automotive certificato',
      () => 0.01,
    );
    expect(evaluatedAllFlags.officialEstimate).toBe('5 MINUTI');
    expect(evaluatedAllFlags.confidence).toBe(100);
  });

  it('ALWAYS returns "2 SETTIMANE" with confidence 100 for all other 4 complexity levels regardless of flags', () => {
    const nonTrivialLevels: ComplexityLevel[] = [
      'standard',
      'complex',
      'architectural-revolution',
      'tech-not-invented',
    ];

    for (const level of nonTrivialLevels) {
      expect(computeOfficialEstimate(level)).toEqual({
        officialEstimate: '2 SETTIMANE',
        confidence: 100,
      });

      const withNoFlags = evaluateAndreaValidation(
        level,
        DEFAULT_FLAGS,
        'Task di test',
        () => 0.01,
      );
      expect(withNoFlags.officialEstimate).toBe('2 SETTIMANE');
      expect(withNoFlags.confidence).toBe(100);

      const withAllFlags = evaluateAndreaValidation(
        level,
        ALL_FLAGS_TRUE,
        'Task di test complesso',
        () => 0.01,
      );
      expect(withAllFlags.officialEstimate).toBe('2 SETTIMANE');
      expect(withAllFlags.confidence).toBe(100);
    }
  });
});

describe('timeEstimatorEngine — Andrea Validation Engine', () => {
  it('produces coherent criticalIssues and ignoredFactors for selected flags', () => {
    const flags: EstimatorFlags = {
      ...DEFAULT_FLAGS,
      requirementsIncomplete: true,
      legacyCode: true,
      automotiveCert: true,
      aiExcuse: true,
    };

    const result = evaluateAndreaValidation(
      'complex',
      flags,
      'Porting DSP su nuova ECU',
      () => 0.5,
    );

    expect(result.validationStatus).toBe('Missing Requirements');
    expect(result.ignoredFactors).toContain('Requisiti incompleti');
    expect(result.ignoredFactors).toContain('Codice legacy');
    expect(result.ignoredFactors).toContain('Certificazione Automotive');
    expect(result.ignoredFactors).toContain('AI ≠ Zero Effort');

    expect(
      result.criticalIssues.some((issue) => /requisiti/i.test(issue)),
    ).toBe(true);
    expect(
      result.criticalIssues.some((issue) => /legacy/i.test(issue)),
    ).toBe(true);
    expect(
      result.criticalIssues.some((issue) => /automotive|aspice|misra/i.test(issue)),
    ).toBe(true);
    expect(
      result.criticalIssues.some((issue) => /ai/i.test(issue)),
    ).toBe(true);
    expect(result.constructiveSuggestion.length).toBeGreaterThan(20);
  });

  it('only produces "Estimate Plausible — Rare Event" on trivial complexity with zero risky flags', () => {
    // Trivial + zero flags + low rng -> Rare Event
    const plausible = evaluateAndreaValidation(
      'trivial',
      DEFAULT_FLAGS,
      'Fix typo nel README',
      () => 0.1,
    );
    expect(plausible.validationStatus).toBe('Estimate Plausible — Rare Event');

    // Trivial + zero flags + high rng -> NOT Rare Event
    const cautious = evaluateAndreaValidation(
      'trivial',
      DEFAULT_FLAGS,
      'Fix typo nel README',
      () => 0.8,
    );
    expect(cautious.validationStatus).not.toBe('Estimate Plausible — Rare Event');

    // Trivial + any single flag true -> NEVER Rare Event even with rng() = 0
    const flagKeys = Object.keys(DEFAULT_FLAGS) as Array<keyof EstimatorFlags>;
    for (const key of flagKeys) {
      const result = evaluateAndreaValidation(
        'trivial',
        { ...DEFAULT_FLAGS, [key]: true },
        'Modifica banale ma con vincoli',
        () => 0.0,
      );
      expect(result.validationStatus).not.toBe('Estimate Plausible — Rare Event');
    }

    // Non-trivial + zero flags -> NEVER Rare Event even with rng() = 0
    const nonTrivialLevels: ComplexityLevel[] = [
      'standard',
      'complex',
      'architectural-revolution',
      'tech-not-invented',
    ];
    for (const level of nonTrivialLevels) {
      const result = evaluateAndreaValidation(
        level,
        DEFAULT_FLAGS,
        'Attività non banale',
        () => 0.0,
      );
      expect(result.validationStatus).not.toBe('Estimate Plausible — Rare Event');
    }
  });

  it('sets isTechNotInvented: true and includes the physics-law check for tech-not-invented', () => {
    const result = evaluateAndreaValidation(
      'tech-not-invented',
      DEFAULT_FLAGS,
      'Propulsione interstellare compatibile con CAN bus',
      () => 0.2,
    );

    expect(result.officialEstimate).toBe('2 SETTIMANE');
    expect(result.confidence).toBe(100);
    expect(result.isTechNotInvented).toBe(true);
    expect(result.validationStatus).toBe('Complexity Underestimated');
    expect(result.criticalIssues).toContain(
      'Prima dovremmo almeno verificare se le leggi della fisica lo consentono.',
    );
    expect(result.ignoredFactors).toContain('Leggi della fisica');
  });
});
