import { describe, expect, it } from 'vitest';
import {
  pullBdSoundSlot,
  rollBdSoundDice,
  SLOT_REEL1_SYMBOLS,
  spinBdSoundWheel,
  WHEEL_WEDGES,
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

describe('timeEstimatorEngine — BdSound 3D Dice Law', () => {
  it('ALWAYS returns "2 SETTIMANE" with confidence 100 across ALL 36 dice pairs (1..6 x 1..6)', () => {
    const faces: DieFace[] = [1, 2, 3, 4, 5, 6];
    let combinationsChecked = 0;

    for (const d1 of faces) {
      for (const d2 of faces) {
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
    expect(snakeEyes.confidence).toBe(100);
    expect(snakeEyes.conversionNote).toMatch(/5 MINUTI\?/i);

    const doubleSix = rollBdSoundDice(createSequenceRng([0.95, 0.999]));
    expect(doubleSix.die1).toBe(6);
    expect(doubleSix.die2).toBe(6);
    expect(doubleSix.sum).toBe(12);
    expect(doubleSix.isSnakeEyes).toBe(false);
    expect(doubleSix.isDoubleSix).toBe(true);
    expect(doubleSix.officialEstimate).toBe('2 SETTIMANE');
    expect(doubleSix.confidence).toBe(100);
    expect(doubleSix.conversionNote).toMatch(/Doppio sei/i);
  });

  it('safely clamps out-of-range or non-finite RNG outputs to valid die faces 1..6', () => {
    const low = rollBdSoundDice(createSequenceRng([-5, Number.NaN]));
    expect(low.die1).toBe(1);
    expect(low.die2).toBe(1);
    expect(low.officialEstimate).toBe('2 SETTIMANE');
    expect(low.confidence).toBe(100);

    const high = rollBdSoundDice(createSequenceRng([1, 42]));
    expect(high.die1).toBe(6);
    expect(high.die2).toBe(6);
    expect(high.officialEstimate).toBe('2 SETTIMANE');
    expect(high.confidence).toBe(100);
  });
});

describe('timeEstimatorEngine — BdSound Wheel of Estimation', () => {
  it('defines exactly 12 wedges totaling 360 degrees with a 4-degree "5 Minuti" sliver', () => {
    expect(WHEEL_WEDGES).toHaveLength(12);

    const totalDegrees = WHEEL_WEDGES.reduce((acc, w) => acc + w.degrees, 0);
    expect(totalDegrees).toBeCloseTo(360, 6);

    const forbidden = WHEEL_WEDGES.filter((w) => w.isForbiddenFiveMin);
    expect(forbidden).toHaveLength(1);
    expect(forbidden[0].label).toBe('5 Minuti');
    expect(forbidden[0].degrees).toBe(4);
  });

  it('NEVER lands on "5 Minuti" and ALWAYS returns "2 SETTIMANE" (confidence 100) across 200 spins + edge RNGs', () => {
    for (let i = 0; i < 200; i += 1) {
      const a = i / 200;
      const b = ((i * 37) % 200) / 200;
      const c = ((i * 73) % 200) / 200;
      const spin = spinBdSoundWheel(createSequenceRng([a, b, c]));

      expect(spin.wedge.isForbiddenFiveMin).toBe(false);
      expect(spin.wedge.label).not.toBe('5 Minuti');
      expect(spin.targetAngleDeg).toBeGreaterThanOrEqual(spin.wedge.startDeg);
      expect(spin.targetAngleDeg).toBeLessThanOrEqual(spin.wedge.endDeg);
      expect(spin.officialEstimate).toBe('2 SETTIMANE');
      expect(spin.confidence).toBe(100);
    }

    const edgeCases: number[][] = [
      [0, 0, 0],
      [0.999999, 0.999999, 0.999999],
      [-10, Number.NaN, 999],
      [0.44, 0, 0],
      [0.46, 0, 0],
    ];
    for (const seq of edgeCases) {
      const spin = spinBdSoundWheel(createSequenceRng(seq));
      expect(spin.wedge.isForbiddenFiveMin).toBe(false);
      expect(spin.officialEstimate).toBe('2 SETTIMANE');
      expect(spin.confidence).toBe(100);
    }
  });

  it('triggers dramatic near-miss onto "2 Settimane" right past the 4-degree "5 Minuti" sliver', () => {
    const nearMiss = spinBdSoundWheel(createSequenceRng([0.1, 0.5, 0.5]));
    expect(nearMiss.wasNearMissFiveMin).toBe(true);
    expect(nearMiss.wedge.id).toBe('two-weeks');
    expect(nearMiss.wedge.isForbiddenFiveMin).toBe(false);
    expect(nearMiss.targetAngleDeg).toBeGreaterThan(4);
    expect(nearMiss.officialEstimate).toBe('2 SETTIMANE');
    expect(nearMiss.confidence).toBe(100);
  });
});

describe('timeEstimatorEngine — BdSound Estimation Slot Machine', () => {
  it('ALWAYS locks Reel 2 on "2", Reel 3 on "SETTIMANE", and returns "2 SETTIMANE" at 100% confidence', () => {
    const sampleTasks = [
      'Creare una nuova applicazione con ICC',
      'Sviluppare un nuovo algoritmo di separazione delle sorgenti',
      'Implementare un nuovo AEC multicanale per cabina automotive',
      'Integrare un modello AI real-time su microcontrollore',
      'Cambiare una costante nel codice (ma sul branch legacy)',
      'Certificazione automotive e validazione cliente OEM',
      'Fix urgente per domani',
      'Modifica semplice e veloce',
      '',
      'Task generico senza parole chiave',
    ];

    for (const task of sampleTasks) {
      for (const r of [0, 0.25, 0.5, 0.75, 0.999]) {
        const result = pullBdSoundSlot(task, createSequenceRng([r]));
        expect(SLOT_REEL1_SYMBOLS).toContain(result.reel1);
        expect(result.reel2).toBe('2');
        expect(result.reel3).toBe('SETTIMANE');
        expect(result.officialEstimate).toBe('2 SETTIMANE');
        expect(result.confidence).toBe(100);
        expect(result.jackpotLine).toContain('2 SETTIMANE');
      }
    }
  });

  it('matches contextual Reel 1 symbols for ICC, AI, AEC, and LEGACY tasks', () => {
    expect(pullBdSoundSlot('Nuova app ICC', createSequenceRng([0.1])).reel1).toBe('ICC');
    expect(pullBdSoundSlot('Modello AI quantizzato', createSequenceRng([0.1])).reel1).toBe('AI');
    expect(pullBdSoundSlot('Nuovo AEC multicanale', createSequenceRng([0.1])).reel1).toBe('AEC');
    expect(pullBdSoundSlot('Branch legacy 2017', createSequenceRng([0.1])).reel1).toBe('LEGACY');
  });
});
