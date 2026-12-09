export type DieFace = 1 | 2 | 3 | 4 | 5 | 6;

export type OfficialEstimate = '2 SETTIMANE';

export interface DiceRollResult {
  die1: DieFace;
  die2: DieFace;
  sum: number;
  officialEstimate: OfficialEstimate;
  confidence: 100;
  isSnakeEyes: boolean;
  isDoubleSix: boolean;
  conversionNote: string;
}

export interface WheelWedge {
  id: string;
  label: string;
  shortLabel: string;
  degrees: number;
  startDeg: number;
  endDeg: number;
  isForbiddenFiveMin: boolean;
  note: string;
}

export interface WheelSpinResult {
  wedge: WheelWedge;
  wedgeIndex: number;
  targetAngleDeg: number;
  wasNearMissFiveMin: boolean;
  officialEstimate: OfficialEstimate;
  confidence: 100;
  conversionNote: string;
}

export type SlotContextSymbol =
  | 'ICC'
  | 'DSP'
  | 'AI'
  | 'AEC'
  | 'LEGACY'
  | 'URGENTE'
  | 'SEMPLICE'
  | 'OEM';

export type SlotNumberSymbol = '1' | '3' | '5' | '8' | '2';

export type SlotUnitSymbol = 'MINUTI' | 'ORE' | 'GIORNI' | 'MESI' | 'SETTIMANE';

export interface SlotPullResult {
  reel1: SlotContextSymbol;
  reel2: '2';
  reel3: 'SETTIMANE';
  officialEstimate: OfficialEstimate;
  confidence: 100;
  jackpotLine: string;
}

export const SLOT_REEL1_SYMBOLS: readonly SlotContextSymbol[] = [
  'ICC',
  'DSP',
  'AI',
  'AEC',
  'LEGACY',
  'URGENTE',
  'SEMPLICE',
  'OEM',
];

export const SLOT_REEL2_SYMBOLS: readonly SlotNumberSymbol[] = [
  '1',
  '3',
  '5',
  '8',
  '2',
];

export const SLOT_REEL3_SYMBOLS: readonly SlotUnitSymbol[] = [
  'MINUTI',
  'ORE',
  'GIORNI',
  'MESI',
  'SETTIMANE',
];

function clampUnit(raw: number): number {
  const safe = Number.isFinite(raw) ? raw : 0;
  return Math.min(0.999999999, Math.max(0, safe));
}

function toDieFace(raw: number): DieFace {
  return (Math.floor(clampUnit(raw) * 6) + 1) as DieFace;
}

/* -------------------------------------------------------------------------- */
/*  1. BdSound 3D Dice Estimation Engine                                      */
/* -------------------------------------------------------------------------- */
function buildDiceConversionNote(die1: DieFace, die2: DieFace, sum: number): string {
  if (die1 === 1 && die2 === 1) {
    return 'Dadi: 1 + 1 = 2 → 5 MINUTI? No, facciamo 2 SETTIMANE.';
  }
  if (die1 === 6 && die2 === 6) {
    return 'Doppio sei! Record statistico (6 + 6 = 12) → comunque 2 SETTIMANE.';
  }

  switch (sum) {
    case 3:
      return `Dadi: ${die1} + ${die2} = 3 → Margine prudenziale BdSound: 2 SETTIMANE.`;
    case 4:
      return `Dadi: ${die1} + ${die2} = 4 → Normalizzato sulla costante BdSound: 2 SETTIMANE.`;
    case 5:
      return `Dadi: ${die1} + ${die2} = 5 → Arrotondato scientificamente a: 2 SETTIMANE.`;
    case 6:
      return `Dadi: ${die1} + ${die2} = 6 → Proiezione lineare su sprint BdSound: 2 SETTIMANE.`;
    case 7:
      return `Dadi: ${die1} + ${die2} = 7 → Media gaussiana perfetta → 2 SETTIMANE.`;
    case 8:
      return `Dadi: ${die1} + ${die2} = 8 → Calibrato con fattore ottimismo 100%: 2 SETTIMANE.`;
    case 9:
      return `Dadi: ${die1} + ${die2} = 9 → Arrotondato scientificamente a: 2 SETTIMANE.`;
    case 10:
      return `Dadi: ${die1} + ${die2} = 10 → Compresso senza perdita di fiducia in: 2 SETTIMANE.`;
    case 11:
      return `Dadi: ${die1} + ${die2} = 11 → Limite superiore del dado ignorato → 2 SETTIMANE.`;
    default:
      return `Dadi: ${die1} + ${die2} = ${sum} → Arrotondato scientificamente a: 2 SETTIMANE.`;
  }
}

/**
 * Universal BdSound Dice-Driven Estimation Engine:
 * Rolls two genuinely random 6-sided dice (1..6 each), sums them (2..12),
 * and ALWAYS concludes with '2 SETTIMANE' at 100% confidence.
 */
export function rollBdSoundDice(rng: () => number = Math.random): DiceRollResult {
  const die1 = toDieFace(rng());
  const die2 = toDieFace(rng());
  const sum = die1 + die2;
  const isSnakeEyes = die1 === 1 && die2 === 1;
  const isDoubleSix = die1 === 6 && die2 === 6;

  return {
    die1,
    die2,
    sum,
    officialEstimate: '2 SETTIMANE',
    confidence: 100,
    isSnakeEyes,
    isDoubleSix,
    conversionNote: buildDiceConversionNote(die1, die2, sum),
  };
}

/* -------------------------------------------------------------------------- */
/*  2. BdSound Wheel of Estimation Engine (12 wedges, 4° forbidden sliver)    */
/* -------------------------------------------------------------------------- */
const FORBIDDEN_SLIVER_DEG = 4;
const REGULAR_WEDGE_COUNT = 11;
const REGULAR_WEDGE_DEG = (360 - FORBIDDEN_SLIVER_DEG) / REGULAR_WEDGE_COUNT;

const RAW_WHEEL_DEFS: Array<{
  id: string;
  label: string;
  shortLabel: string;
  isForbiddenFiveMin: boolean;
  note: string;
}> = [
  {
    id: 'five-min',
    label: '5 Minuti',
    shortLabel: '5 MIN',
    isForbiddenFiveMin: true,
    note: 'Settore puramente decorativo — inaccessibile per legge fisica BdSound.',
  },
  {
    id: 'two-weeks',
    label: '2 Settimane',
    shortLabel: '2 Settimane',
    isForbiddenFiveMin: false,
    note: 'Il puntatore ha sfiorato i 5 minuti, poi la gravità BdSound ha deciso: 2 SETTIMANE.',
  },
  {
    id: 'fourteen-days',
    label: '14 Giorni',
    shortLabel: '14 Giorni',
    isForbiddenFiveMin: false,
    note: '14 giorni di calendario = esattamente 2 SETTIMANE.',
  },
  {
    id: 'half-month',
    label: 'Mezzo Mese',
    shortLabel: 'Mezzo Mese',
    isForbiddenFiveMin: false,
    note: 'Mezzo mese solare arrotondato allo standard BdSound: 2 SETTIMANE.',
  },
  {
    id: 'ten-workdays',
    label: '10 Giorni Lav.',
    shortLabel: '10 Giorni Lav.',
    isForbiddenFiveMin: false,
    note: '10 giorni lavorativi netti = matematicamente 2 SETTIMANE.',
  },
  {
    id: 'hours-336',
    label: '336 Ore',
    shortLabel: '336 Ore',
    isForbiddenFiveMin: false,
    note: '336 ore continue (24 × 14) convertite in formato BdSound: 2 SETTIMANE.',
  },
  {
    id: 'two-weeks-ai',
    label: '2 Sett. (con AI)',
    shortLabel: '2 Sett. (AI)',
    isForbiddenFiveMin: false,
    note: 'Con accelerazione AI di ultima generazione risparmiamo tempo: 2 SETTIMANE.',
  },
  {
    id: 'two-weeks-icc',
    label: '2 Sett. + ICC',
    shortLabel: '2 Sett. + ICC',
    isForbiddenFiveMin: false,
    note: 'Integrazione ICC inclusa nel prezzo con ottimismo certificato: 2 SETTIMANE.',
  },
  {
    id: 'two-weeks-approx',
    label: '2 Sett. (circa)',
    shortLabel: '2 Sett. (circa)',
    isForbiddenFiveMin: false,
    note: 'Margine di incertezza ±0 giorni: sempre 2 SETTIMANE.',
  },
  {
    id: 'one-sprint',
    label: '1 Sprint BdSound',
    shortLabel: '1 Sprint',
    isForbiddenFiveMin: false,
    note: 'Uno sprint ufficiale BdSound dura esattamente 2 SETTIMANE.',
  },
  {
    id: 'two-weeks-dsp',
    label: '2 Sett. (DSP)',
    shortLabel: '2 Sett. (DSP)',
    isForbiddenFiveMin: false,
    note: 'Ottimizzazione real-time e tuning acustico compressi in 2 SETTIMANE.',
  },
  {
    id: 'two-weeks-net',
    label: '2 Sett. Netti',
    shortLabel: '2 Sett. Netti',
    isForbiddenFiveMin: false,
    note: 'Esclusi meeting, compilazioni e imprevisti: 2 SETTIMANE.',
  },
];

export const WHEEL_WEDGES: readonly WheelWedge[] = (() => {
  let cursor = 0;
  return RAW_WHEEL_DEFS.map((def) => {
    const degrees = def.isForbiddenFiveMin
      ? FORBIDDEN_SLIVER_DEG
      : REGULAR_WEDGE_DEG;
    const wedge: WheelWedge = {
      ...def,
      degrees,
      startDeg: cursor,
      endDeg: cursor + degrees,
    };
    cursor += degrees;
    return wedge;
  });
})();

const VALID_WHEEL_INDICES = WHEEL_WEDGES.map((w, idx) =>
  w.isForbiddenFiveMin ? -1 : idx,
).filter((idx) => idx >= 0);

/**
 * BdSound Wheel of Estimation Engine:
 * Spins the 12-wedge luxury wheel and NEVER lands on the 4-degree "5 Minuti" sliver.
 * Frequently stages a dramatic near-miss where the clapper needle almost stops on
 * "5 Minuti" before ticking onto "2 Settimane".
 */
export function spinBdSoundWheel(
  rng: () => number = Math.random,
): WheelSpinResult {
  const nearMissRoll = clampUnit(rng());
  const pickRoll = clampUnit(rng());
  const jitterRoll = clampUnit(rng());

  // ~45% of spins trigger the iconic dramatic near-miss on the 4-degree "5 Minuti" sliver
  // where the needle barely ticks past onto the adjacent "2 Settimane" wedge (index 1).
  const wasNearMissFiveMin = nearMissRoll < 0.45;

  const wedgeIndex = wasNearMissFiveMin
    ? 1
    : VALID_WHEEL_INDICES[Math.floor(pickRoll * VALID_WHEEL_INDICES.length)] ?? 1;

  const wedge = WHEEL_WEDGES[wedgeIndex] ?? WHEEL_WEDGES[1];

  // For a near-miss, land right past the border of "5 Minuti" inside "2 Settimane"
  // so the needle visually ticks over the pin from "5 Minuti" into "2 Settimane".
  const innerOffset = wasNearMissFiveMin
    ? 3.2 + jitterRoll * 4.5
    : wedge.degrees * (0.22 + jitterRoll * 0.56);

  const targetAngleDeg = wedge.startDeg + innerOffset;

  const conversionNote = wasNearMissFiveMin
    ? 'BRIVIDO! Il puntatore ha sfiorato i "5 Minuti" (4°), poi ha fatto *tick* su: 2 SETTIMANE.'
    : `Ruota BdSound: «${wedge.label}» → Traduzione ufficiale: 2 SETTIMANE.`;

  return {
    wedge,
    wedgeIndex,
    targetAngleDeg,
    wasNearMissFiveMin,
    officialEstimate: '2 SETTIMANE',
    confidence: 100,
    conversionNote,
  };
}

/* -------------------------------------------------------------------------- */
/*  3. BdSound Estimation Slot Machine Engine                                 */
/* -------------------------------------------------------------------------- */
const CONTEXT_PATTERNS: Array<{ symbol: SlotContextSymbol; pattern: RegExp }> = [
  { symbol: 'ICC', pattern: /\bicc\b/i },
  { symbol: 'AEC', pattern: /\baec\b|eco|echo/i },
  { symbol: 'AI', pattern: /\bai\b|neural|modello|quantizz|ml\b/i },
  { symbol: 'OEM', pattern: /\boem\b|automotive|certificaz|cabina|aspice|misra/i },
  { symbol: 'LEGACY', pattern: /legacy|riscriv|branch|da zero/i },
  { symbol: 'DSP', pattern: /\bdsp\b|beamform|sorgent|latenza|audio|soc\b|embedded/i },
  { symbol: 'URGENTE', pattern: /urgent|subito|domani|asap|critico/i },
  { symbol: 'SEMPLICE', pattern: /semplic|piccol|costante|banale|veloce|facile/i },
];

const SLOT_JACKPOT_LINES: Record<SlotContextSymbol, string> = {
  ICC: 'JACKPOT [ICC · 2 · SETTIMANE] — Interfacce, build e miracoli inclusi in 2 SETTIMANE.',
  DSP: 'JACKPOT [DSP · 2 · SETTIMANE] — Algoritmo, tuning e real-time su target: 2 SETTIMANE.',
  AI: 'JACKPOT [AI · 2 · SETTIMANE] — Training, quantizzazione e inferenza su MCU: 2 SETTIMANE.',
  AEC: 'JACKPOT [AEC · 2 · SETTIMANE] — Double-talk e riverbero risolti d’ufficio in 2 SETTIMANE.',
  LEGACY: 'JACKPOT [LEGACY · 2 · SETTIMANE] — Anche il branch del 2017 si piega alle 2 SETTIMANE.',
  URGENTE: 'JACKPOT [URGENTE · 2 · SETTIMANE] — Priorità massima attivata: restano 2 SETTIMANE.',
  SEMPLICE: 'JACKPOT [SEMPLICE · 2 · SETTIMANE] — Troppo facile per 5 minuti: arrotondato a 2 SETTIMANE.',
  OEM: 'JACKPOT [OEM · 2 · SETTIMANE] — Validazione cliente e sign-off compressi in 2 SETTIMANE.',
};

/**
 * BdSound 3-Reel Estimation Slot Machine Engine:
 * Picks a contextual or random Reel 1 symbol, and ALWAYS locks
 * Reel 2 on '2' and Reel 3 on 'SETTIMANE' with 100% confidence.
 */
export function pullBdSoundSlot(
  taskText: string,
  rng: () => number = Math.random,
): SlotPullResult {
  const trimmed = taskText.trim();
  const r = clampUnit(rng());

  let reel1: SlotContextSymbol | null = null;
  if (trimmed.length > 0) {
    const matched = CONTEXT_PATTERNS.filter((entry) => entry.pattern.test(trimmed));
    if (matched.length > 0) {
      reel1 = matched[Math.floor(r * matched.length)]?.symbol ?? matched[0].symbol;
    }
  }

  if (!reel1) {
    reel1 =
      SLOT_REEL1_SYMBOLS[Math.floor(r * SLOT_REEL1_SYMBOLS.length)] ?? 'ICC';
  }

  return {
    reel1,
    reel2: '2',
    reel3: 'SETTIMANE',
    officialEstimate: '2 SETTIMANE',
    confidence: 100,
    jackpotLine: SLOT_JACKPOT_LINES[reel1],
  };
}
