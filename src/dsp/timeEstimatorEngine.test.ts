import { describe, expect, it } from 'vitest';
import {
  buildAndreaReaction,
  rollBdSoundDice,
  type DieFace,
} from './timeEstimatorEngine';

function createSequenceRng(values: number[]): () => number {
  let index = 0;
  return () => {
    const value = values[index] ?? 0;
    index += 1;
    return value;
  };
}

describe('timeEstimatorEngine — BdSound Universal Dice Roll Law', () => {
  it('ALWAYS returns "2 SETTIMANE" with confidence 100 across ALL 36 dice combinations (1..6 x 1..6)', () => {
    const faces: DieFace[] = [1, 2, 3, 4, 5, 6];
    let combinationsChecked = 0;

    for (const d1 of faces) {
      for (const d2 of faces) {
        // Midpoint of each 1/6 bucket maps cleanly to d1 and d2
        const rng = createSequenceRng([(d1 - 0.5) / 6, (d2 - 0.5) / 6]);
        const result = rollBdSoundDice(rng);

        expect(result.die1).toBe(d1);
        expect(result.die2).toBe(d2);
        expect(result.sum).toBe(d1 + d2);
        expect(result.officialEstimate).toBe('2 SETTIMANE');
        expect(result.confidence).toBe(100);
        expect(result.isSnakeEyes).toBe(d1 === 1 && d2 === 1);
        expect(result.isDoubleSix).toBe(d1 === 6 && d2 === 6);
        expect(result.conversionNote).toContain('2 SETTIMANE');

        combinationsChecked += 1;
      }
    }

    expect(combinationsChecked).toBe(36);
  });

  it('flags snake eyes (1 + 1) and double six (6 + 6) with dedicated easter-egg conversion notes', () => {
    const snakeEyes = rollBdSoundDice(createSequenceRng([0.0, 0.05]));
    expect(snakeEyes.die1).toBe(1);
    expect(snakeEyes.die2).toBe(1);
    expect(snakeEyes.sum).toBe(2);
    expect(snakeEyes.isSnakeEyes).toBe(true);
    expect(snakeEyes.isDoubleSix).toBe(false);
    expect(snakeEyes.officialEstimate).toBe('2 SETTIMANE');
    expect(snakeEyes.conversionNote).toMatch(/5 MINUTI\?/i);

    const doubleSix = rollBdSoundDice(createSequenceRng([0.95, 0.999]));
    expect(doubleSix.die1).toBe(6);
    expect(doubleSix.die2).toBe(6);
    expect(doubleSix.sum).toBe(12);
    expect(doubleSix.isSnakeEyes).toBe(false);
    expect(doubleSix.isDoubleSix).toBe(true);
    expect(doubleSix.officialEstimate).toBe('2 SETTIMANE');
    expect(doubleSix.conversionNote).toMatch(/Doppio sei/i);
  });

  it('safely clamps out-of-range or non-finite RNG outputs to valid die faces 1..6', () => {
    const low = rollBdSoundDice(createSequenceRng([-5, Number.NaN]));
    expect(low.die1).toBe(1);
    expect(low.die2).toBe(1);
    expect(low.officialEstimate).toBe('2 SETTIMANE');

    const high = rollBdSoundDice(createSequenceRng([1, 42]));
    expect(high.die1).toBe(6);
    expect(high.die2).toBe(6);
    expect(high.officialEstimate).toBe('2 SETTIMANE');
  });
});

describe('timeEstimatorEngine — Andrea Reality Check Reactions', () => {
  const normalRoll = rollBdSoundDice(createSequenceRng([0.55, 0.72])); // 4 + 5 = 9

  it('detects ICC integration tasks and returns technical review reaction', () => {
    const reaction = buildAndreaReaction(
      'Creare una nuova applicazione con ICC',
      normalRoll,
    );
    expect(reaction.validationStatus).toBe('Requires Technical Review');
    expect(reaction.commentCategory).toBe('icc');
    expect(reaction.detectedHints.some((h) => h.id === 'icc')).toBe(true);
    expect(reaction.constructiveTip).toMatch(/ICC/i);
  });

  it('detects source separation, AEC, AI, automotive, embedded, and legacy keywords', () => {
    const sep = buildAndreaReaction(
      'Sviluppare un nuovo algoritmo di separazione delle sorgenti',
      normalRoll,
    );
    expect(sep.detectedHints.some((h) => h.id === 'source-separation')).toBe(true);
    expect(sep.validationStatus).toBe('Complexity Underestimated');

    const aecAuto = buildAndreaReaction(
      'Implementare un nuovo AEC multicanale per cabina automotive',
      normalRoll,
    );
    expect(aecAuto.detectedHints.some((h) => h.id === 'aec')).toBe(true);
    expect(aecAuto.detectedHints.some((h) => h.id === 'automotive')).toBe(true);
    expect(aecAuto.validationStatus).toBe('Complexity Underestimated');

    const aiMcu = buildAndreaReaction(
      'Integrare un modello AI real-time su microcontrollore',
      normalRoll,
    );
    expect(aiMcu.detectedHints.some((h) => h.id === 'ai')).toBe(true);
    expect(aiMcu.detectedHints.some((h) => h.id === 'embedded')).toBe(true);

    const legacy = buildAndreaReaction(
      'Cambiare una costante nel codice (ma sul branch legacy)',
      normalRoll,
    );
    expect(legacy.detectedHints.some((h) => h.id === 'legacy')).toBe(true);
    expect(legacy.commentCategory).toBe('legacy');
  });

  it('detects interstellar/physics tasks even when combined with ICC', () => {
    const reaction = buildAndreaReaction(
      'Sviluppare un sistema di propulsione interstellare compatibile con ICC',
      normalRoll,
    );
    expect(reaction.validationStatus).toBe('Physics Violation Detected');
    expect(reaction.commentCategory).toBe('physics');
    expect(reaction.detectedHints.some((h) => h.id === 'physics')).toBe(true);
    expect(reaction.detectedHints.some((h) => h.id === 'icc')).toBe(true);
    expect(
      reaction.criticalNotes.some((n) => /leggi della fisica/i.test(n)),
    ).toBe(true);
  });

  it('flags missing requirements when task text is empty', () => {
    const reaction = buildAndreaReaction('   ', normalRoll);
    expect(reaction.validationStatus).toBe('Missing Requirements');
    expect(reaction.detectedHints.some((h) => h.id === 'missing-task')).toBe(true);
    expect(reaction.constructiveTip.length).toBeGreaterThan(20);
  });

  it('propagates snake-eyes and double-six roll notes into Andrea reaction', () => {
    const snakeRoll = rollBdSoundDice(createSequenceRng([0.01, 0.02]));
    const snakeReaction = buildAndreaReaction('Nuova feature generica', snakeRoll);
    expect(snakeReaction.commentCategory).toBe('snake-eyes');
    expect(snakeReaction.criticalNotes[0]).toMatch(/Doppio 1/i);

    const sixRoll = rollBdSoundDice(createSequenceRng([0.99, 0.99]));
    const sixReaction = buildAndreaReaction('Nuova feature generica', sixRoll);
    expect(sixReaction.commentCategory).toBe('double-six');
    expect(sixReaction.criticalNotes[0]).toMatch(/Doppio 6/i);
  });
});
