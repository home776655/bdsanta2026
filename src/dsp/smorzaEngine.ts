export type SmorzaRatio = 2 | 4 | 10 | 20 | 'inf';

export interface SmorzaParams {
  inputEnthusiasm: number;
  threshold: number;
  ratio: SmorzaRatio;
  attackMs: number;
  releaseMs: number;
  makeupGain: number;
  ceoBypass: boolean;
}

export interface SmorzaPreset {
  id: string;
  name: string;
  shortLabel: string;
  description: string;
  params: Pick<SmorzaParams, 'threshold' | 'ratio' | 'attackMs' | 'releaseMs' | 'makeupGain'>;
}

export interface StaticCompressionResult {
  input: number;
  rawOutput: number;
  reduction: number;
  makeupRecovery: number;
  output: number;
}

export interface SmorzaMeterSnapshot {
  input: number;
  output: number;
  rawOutput: number;
  reduction: number;
  attenuationPct: number;
  makeupRecovery: number;
  isCompressing: boolean;
  isLimiting: boolean;
  ceoBypass: boolean;
  statusLabel: string;
}

export const ATTACK_MIN_MS = 0.1;
export const ATTACK_MAX_MS = 1000;
export const RELEASE_MIN_MS = 100;
export const RELEASE_MAX_MS = 30000;

export const SMORZA_RATIOS: readonly SmorzaRatio[] = [2, 4, 10, 20, 'inf'];

export const SMORZA_DEFAULTS: SmorzaParams = {
  inputEnthusiasm: 74,
  threshold: 20,
  ratio: 10,
  attackMs: 0.1,
  releaseMs: 10000,
  makeupGain: 0,
  ceoBypass: false,
};

export const SMORZA_PRESETS: readonly SmorzaPreset[] = [
  {
    id: 'constructive-andrea',
    name: 'Constructive Andrea',
    shortLabel: 'Constructive',
    description: 'Soglia alta, rapporto 2:1 e ascolto paziente prima della valutazione.',
    params: {
      threshold: 65,
      ratio: 2,
      attackMs: 500,
      releaseMs: 1000,
      makeupGain: 20,
    },
  },
  {
    id: 'one-step-at-a-time',
    name: 'One Step at a Time',
    shortLabel: 'One Step',
    description: 'Controllo pragmatico 4:1: un prototipo alla volta, piedi per terra.',
    params: {
      threshold: 40,
      ratio: 4,
      attackMs: 100,
      releaseMs: 3000,
      makeupGain: 10,
    },
  },
  {
    id: 'classic-andrea',
    name: 'Classic Andrea',
    shortLabel: 'Classic',
    description: 'Curva di fabbrica 10:1 con attacco 0.1 ms e rientro graduale di 10 secondi.',
    params: {
      threshold: 20,
      ratio: 10,
      attackMs: 0.1,
      releaseMs: 10000,
      makeupGain: 0,
    },
  },
  {
    id: 'monday-management-meeting',
    name: 'Monday Management Meeting',
    shortLabel: 'Monday Mgmt',
    description: 'Compressione 20:1 da riunione del lunedì mattina con caffè freddo.',
    params: {
      threshold: 10,
      ratio: 20,
      attackMs: 0.1,
      releaseMs: 20000,
      makeupGain: 0,
    },
  },
  {
    id: 'full-smorza-usei',
    name: 'Full Smorza Usei',
    shortLabel: 'Full Smorza',
    description: 'Brickwall ∞:1 istantaneo: nessun picco di entusiasmo supera il 5%.',
    params: {
      threshold: 5,
      ratio: 'inf',
      attackMs: 0.1,
      releaseMs: 30000,
      makeupGain: 0,
    },
  },
  {
    id: 'post-ai-revelation',
    name: 'Post AI Revelation',
    shortLabel: 'Post AI',
    description: 'Dopo una demo LLM riuscita: soglia 75%, 2:1 e +30% di makeup gain.',
    params: {
      threshold: 75,
      ratio: 2,
      attackMs: 300,
      releaseMs: 1000,
      makeupGain: 30,
    },
  },
];

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.max(min, Math.min(max, value));
}

export function computeStaticCompression(
  input: number,
  threshold: number,
  ratio: SmorzaRatio,
  makeupGain: number,
  ceoBypass: boolean,
): StaticCompressionResult {
  const clampedInput = clamp(input, 0, 100);
  const clampedThreshold = clamp(threshold, 0, 100);
  const clampedMakeup = clamp(makeupGain, 0, 100);

  if (ceoBypass) {
    return {
      input: clampedInput,
      rawOutput: clampedInput,
      reduction: 0,
      makeupRecovery: 0,
      output: clampedInput,
    };
  }

  let rawOutput: number;
  let reduction: number;

  if (clampedInput <= clampedThreshold) {
    rawOutput = clampedInput;
    reduction = 0;
  } else if (ratio === 'inf') {
    rawOutput = clampedThreshold;
    reduction = clampedInput - clampedThreshold;
  } else {
    rawOutput = clampedThreshold + (clampedInput - clampedThreshold) / ratio;
    reduction = clampedInput - rawOutput;
  }

  const makeupRecovery = (clampedMakeup / 100) * reduction;
  const output = clamp(rawOutput + makeupRecovery, 0, 100);

  return {
    input: clampedInput,
    rawOutput,
    reduction,
    makeupRecovery,
    output,
  };
}

export function stepCompressionEnvelope(
  currentReduction: number,
  targetReduction: number,
  attackMs: number,
  releaseMs: number,
  dtMs: number,
): number {
  const current = clamp(currentReduction, 0, 100);
  const target = clamp(targetReduction, 0, 100);

  if (!Number.isFinite(dtMs) || dtMs <= 0) {
    return current;
  }

  const isAttack = target > current;
  const tauMs = isAttack
    ? Math.max(ATTACK_MIN_MS, attackMs)
    : Math.max(RELEASE_MIN_MS, releaseMs);

  const alpha = 1 - Math.exp(-dtMs / tauMs);
  const next = current + (target - current) * alpha;

  if (Math.abs(target - next) < 1e-4) {
    return target;
  }

  return clamp(next, 0, 100);
}

export function computeMeterSnapshot(
  params: SmorzaParams,
  activeReduction: number,
): SmorzaMeterSnapshot {
  const input = clamp(params.inputEnthusiasm, 0, 100);

  if (params.ceoBypass) {
    return {
      input,
      output: input,
      rawOutput: input,
      reduction: 0,
      attenuationPct: 0,
      makeupRecovery: 0,
      isCompressing: false,
      isLimiting: false,
      ceoBypass: true,
      statusLabel: 'BYPASS · ANTONIO APPROVES',
    };
  }

  const reduction = clamp(activeReduction, 0, input);
  const rawOutput = clamp(input - reduction, 0, 100);
  const makeupRecovery = (clamp(params.makeupGain, 0, 100) / 100) * reduction;
  const output = clamp(rawOutput + makeupRecovery, 0, 100);
  const attenuationPct = input > 0.01 ? clamp((reduction / input) * 100, 0, 100) : 0;
  const isCompressing = reduction >= 0.5;
  const isLimiting =
    (params.ratio === 'inf' && reduction >= 0.5) || reduction >= 45;

  let statusLabel: string;
  if (!isCompressing) {
    statusLabel = 'LINEAR · SAFE';
  } else if (isLimiting) {
    statusLabel = 'HARD SMORZA LIMITING';
  } else if (reduction < 15) {
    statusLabel = 'SOFT SKEPTICISM';
  } else {
    statusLabel = 'ACTIVE COMPRESSION';
  }

  return {
    input,
    output,
    rawOutput,
    reduction,
    attenuationPct,
    makeupRecovery,
    isCompressing,
    isLimiting,
    ceoBypass: false,
    statusLabel,
  };
}

export function logScaleToNorm(value: number, min: number, max: number): number {
  const safeMin = Math.max(1e-6, min);
  const safeMax = Math.max(safeMin * 1.0001, max);
  const clamped = clamp(value, safeMin, safeMax);
  return Math.log(clamped / safeMin) / Math.log(safeMax / safeMin);
}

export function normToLogScale(norm: number, min: number, max: number): number {
  const safeMin = Math.max(1e-6, min);
  const safeMax = Math.max(safeMin * 1.0001, max);
  const t = clamp(norm, 0, 1);
  return safeMin * Math.pow(safeMax / safeMin, t);
}

export function attackMsToNorm(ms: number): number {
  return logScaleToNorm(ms, ATTACK_MIN_MS, ATTACK_MAX_MS);
}

export function normToAttackMs(norm: number): number {
  const raw = normToLogScale(norm, ATTACK_MIN_MS, ATTACK_MAX_MS);
  if (raw < 1) {
    return Number(raw.toFixed(1));
  }
  if (raw < 10) {
    return Number(raw.toFixed(1));
  }
  return Math.round(raw);
}

export function releaseMsToNorm(ms: number): number {
  return logScaleToNorm(ms, RELEASE_MIN_MS, RELEASE_MAX_MS);
}

export function normToReleaseMs(norm: number): number {
  const raw = normToLogScale(norm, RELEASE_MIN_MS, RELEASE_MAX_MS);
  if (raw < 1000) {
    return Math.round(raw / 10) * 10;
  }
  return Math.round(raw / 100) * 100;
}

export function formatAttackMs(ms: number): string {
  const clamped = clamp(ms, ATTACK_MIN_MS, ATTACK_MAX_MS);
  if (clamped < 10) {
    return `${clamped.toFixed(1)} ms`;
  }
  if (clamped >= 1000) {
    return '1.00 s';
  }
  return `${Math.round(clamped)} ms`;
}

export function formatReleaseMs(ms: number): string {
  const clamped = clamp(ms, RELEASE_MIN_MS, RELEASE_MAX_MS);
  if (clamped < 1000) {
    return `${Math.round(clamped)} ms`;
  }
  return `${(clamped / 1000).toFixed(1)} s`;
}
