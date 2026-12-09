export type DieFace = 1 | 2 | 3 | 4 | 5 | 6;

export type OfficialEstimate = '2 SETTIMANE';

export type ValidationStatus =
  | 'Physics Violation Detected'
  | 'Missing Requirements'
  | 'Complexity Underestimated'
  | 'Requires Technical Review'
  | 'Estimate Not Validated'
  | 'Further Analysis Required';

export type CommentCategory =
  | 'snake-eyes'
  | 'double-six'
  | 'physics'
  | 'icc'
  | 'dsp'
  | 'legacy'
  | 'standard';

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

export interface ComplexityHint {
  id: string;
  label: string;
  detail: string;
}

export interface AndreaReaction {
  validationStatus: ValidationStatus;
  detectedHints: ComplexityHint[];
  criticalNotes: string[];
  constructiveTip: string;
  commentCategory: CommentCategory;
}

function toDieFace(raw: number): DieFace {
  const safe = Number.isFinite(raw) ? raw : 0;
  const clamped = Math.min(0.999999999, Math.max(0, safe));
  return (Math.floor(clamped * 6) + 1) as DieFace;
}

function buildConversionNote(die1: DieFace, die2: DieFace, sum: number): string {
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
    conversionNote: buildConversionNote(die1, die2, sum),
  };
}

interface KeywordRule {
  id: string;
  pattern: RegExp;
  label: string;
  detail: string;
  criticalNote: string;
}

const KEYWORD_RULES: KeywordRule[] = [
  {
    id: 'physics',
    pattern: /interstell|quantist|telepat|più veloce della luce|antigravit|fisica|wormhole|warp|prima che vengano emessi/i,
    label: 'Leggi della Fisica',
    detail: 'Richiede ricerca fondamentale o violazione della causalità',
    criticalNote:
      'Prima di confermare 2 settimane dovremmo almeno verificare se le leggi della fisica lo consentono.',
  },
  {
    id: 'icc',
    pattern: /\bicc\b/i,
    label: 'Integrazione ICC',
    detail: 'Interfacce ICC, sincronizzazione stati e test di sistema',
    criticalNote:
      'Coinvolge ICC: contratti di interfaccia, compatibilità tra moduli e test di integrazione reali non stanno in un lancio di dadi.',
  },
  {
    id: 'source-separation',
    pattern: /separazione.*sorgent|source separation|sorgenti/i,
    label: 'Separazione Sorgenti',
    detail: 'R&D algoritmico, dataset acustici e tuning percettivo',
    criticalNote:
      'Sviluppare un algoritmo di separazione delle sorgenti implica PoC, valutazione oggettiva/percettiva e iterazioni su casi rumorosi reali.',
  },
  {
    id: 'aec',
    pattern: /\baec\b|cancellazione d['’]eco|echo/i,
    label: 'AEC Multicanale',
    detail: 'Convergenza double-talk, non-linearità e acustica reale',
    criticalNote:
      'Un AEC multicanale richiede tuning su riverbero, double-talk e percorsi acustici reali: la simulazione offline è solo l’inizio.',
  },
  {
    id: 'dsp',
    pattern: /beamform|\bdsp\b|latenza|millisecond|microsecond|filtro|audio|real-?time/i,
    label: 'DSP & Real-Time',
    detail: 'Vincoli stretti di latenza, CPU, memoria e stabilità numerica',
    criticalNote:
      'Vincoli DSP real-time rilevati: profilazione su target, gestione buffer e casi limite numerici vanno stimati esplicitamente.',
  },
  {
    id: 'ai',
    pattern: /\bai\b|modello|neural|machine learning|\bml\b|quantizz/i,
    label: 'AI Embedded',
    detail: 'Quantizzazione, footprint RAM/Flash e validazione edge-case',
    criticalNote:
      'Integrare un modello AI real-time richiede quantizzazione, benchmark di inferenza e verifica di robustezza su dati fuori distribuzione.',
  },
  {
    id: 'automotive',
    pattern: /automotive|\boem\b|certificazion|aspice|misra|cabina|\becu\b|can bus/i,
    label: 'Automotive / OEM',
    detail: 'Tracciabilità, ASPICE/MISRA, validazione OEM e sign-off',
    criticalNote:
      'Contesto automotive/OEM rilevato: documentazione formale, tracciabilità requisiti e cicli di validazione cliente raramente entrano in 2 settimane.',
  },
  {
    id: 'embedded',
    pattern: /porting|\bsoc\b|embedded|microcontrollor|firmware|\barm\b|rtos|hardware/i,
    label: 'Target Embedded / SoC',
    detail: 'SDK, toolchain, driver e debugging su scheda fisica',
    criticalNote:
      'Porting su hardware/SoC embedded: toolchain opache, limiti DMA/cache e debug su board fisica introducono incognite non banali.',
  },
  {
    id: 'legacy',
    pattern: /legacy|riscriv|da zero|monolit|branch legacy|retrocompatib/i,
    label: 'Codice Legacy',
    detail: 'Dipendenze implicite, test mancanti e rischio regressioni',
    criticalNote:
      'Codice legacy coinvolto: anche una modifica apparentemente piccola può attivare effetti collaterali nascosti e richiedere test di regressione.',
  },
];

/**
 * Andrea Reality Check Engine:
 * Inspects the task description and the dice roll result to produce
 * an engineering validation status, detected complexity hints, critical notes,
 * and a constructive incremental tip.
 */
export function buildAndreaReaction(
  taskText: string,
  roll: DiceRollResult,
): AndreaReaction {
  const trimmed = taskText.trim();
  const detectedHints: ComplexityHint[] = [];
  const criticalNotes: string[] = [];

  if (trimmed.length === 0) {
    detectedHints.push({
      id: 'missing-task',
      label: 'Requisiti Assenti',
      detail: 'Nessun task descritto: stima eseguita sul vuoto pneumatico',
    });
    criticalNotes.push(
      'Nessuna descrizione del task fornita: i dadi hanno comunque votato 2 settimane con il 100% di fiducia.',
    );
    return {
      validationStatus: 'Missing Requirements',
      detectedHints,
      criticalNotes,
      constructiveTip:
        'Scrivi almeno obiettivo, vincoli di piattaforma e criteri di accettazione prima di trasformare una stima in una promessa di consegna.',
      commentCategory: roll.isSnakeEyes
        ? 'snake-eyes'
        : roll.isDoubleSix
          ? 'double-six'
          : 'standard',
    };
  }

  const matchedIds = new Set<string>();
  for (const rule of KEYWORD_RULES) {
    if (rule.pattern.test(trimmed)) {
      matchedIds.add(rule.id);
      detectedHints.push({
        id: rule.id,
        label: rule.label,
        detail: rule.detail,
      });
      criticalNotes.push(rule.criticalNote);
    }
  }

  // Always add roll-specific nuance for snake eyes or double six
  if (roll.isSnakeEyes) {
    criticalNotes.unshift(
      'Doppio 1 (1 + 1 = 2): per 0,6 secondi qualcuno ha sperato in "5 minuti", poi la realtà ingegneristica ha ripristinato le 2 settimane.',
    );
  } else if (roll.isDoubleSix) {
    criticalNotes.unshift(
      'Doppio 6 (6 + 6 = 12): i dadi hanno segnalato massima complessità, ma il convertitore BdSound ha comunque bloccato il display su 2 settimane.',
    );
  }

  if (detectedHints.length === 0) {
    detectedHints.push(
      {
        id: 'scope-hidden',
        label: 'Scope da Chiarire',
        detail: 'Dipendenze, test e integrazione non ancora esplosi',
      },
      {
        id: 'testing-overhead',
        label: 'Testing & Review',
        detail: 'Code review, regressione e validazione sul target reale',
      },
    );
  }

  if (criticalNotes.length === 0) {
    criticalNotes.push(
      'I dadi ignorano analisi dei requisiti, dipendenze esterne, testing e debugging: serve una scomposizione tecnica reale.',
    );
  }

  // Determine ValidationStatus
  let validationStatus: ValidationStatus;
  if (matchedIds.has('physics')) {
    validationStatus = 'Physics Violation Detected';
  } else if (
    matchedIds.has('automotive') ||
    matchedIds.has('source-separation') ||
    matchedIds.has('aec') ||
    matchedIds.size >= 3
  ) {
    validationStatus = 'Complexity Underestimated';
  } else if (matchedIds.has('icc') || matchedIds.has('legacy') || matchedIds.has('embedded')) {
    validationStatus = 'Requires Technical Review';
  } else if (matchedIds.has('ai') || matchedIds.has('dsp')) {
    validationStatus = 'Estimate Not Validated';
  } else {
    validationStatus = 'Further Analysis Required';
  }

  // Determine constructive incremental tip
  let constructiveTip: string;
  if (matchedIds.has('physics')) {
    constructiveTip =
      'Avvia uno spike di fattibilità time-boxed di 2 giorni per verificare cosa è fisicamente realizzabile oggi prima di promettere una data.';
  } else if (matchedIds.has('icc')) {
    constructiveTip =
      'Definisci subito interfacce ICC e scenari di integrazione, valida il flusso end-to-end con un piccolo PoC e stima separatamente testing e validazione.';
  } else if (matchedIds.has('automotive')) {
    constructiveTip =
      'Separa la milestone del prototipo tecnico dalla fase di certificazione/validazione OEM, allocando buffer dedicati per tracciabilità e audit.';
  } else if (matchedIds.has('source-separation') || matchedIds.has('aec') || matchedIds.has('ai')) {
    constructiveTip =
      'Spezza il lavoro in: (1) benchmark offline e PoC su dataset reale, (2) ottimizzazione real-time su target, (3) validazione acustica e regressione.';
  } else if (matchedIds.has('legacy')) {
    constructiveTip =
      'Dedica 1-2 giorni a mappare le dipendenze del branch legacy e aggiungere test di caratterizzazione prima di fissare la consegna.';
  } else {
    constructiveTip =
      'Scomponi il task in micro-fasi verificabili (requisiti, PoC, implementazione, integrazione, testing) e comunica un intervallo realistico invece di una costante fissa.';
  }

  // Determine comment category for Andrea's satirical quote pool
  let commentCategory: CommentCategory;
  if (matchedIds.has('physics')) {
    commentCategory = 'physics';
  } else if (roll.isSnakeEyes) {
    commentCategory = 'snake-eyes';
  } else if (roll.isDoubleSix) {
    commentCategory = 'double-six';
  } else if (matchedIds.has('icc')) {
    commentCategory = 'icc';
  } else if (matchedIds.has('legacy')) {
    commentCategory = 'legacy';
  } else if (
    matchedIds.has('source-separation') ||
    matchedIds.has('aec') ||
    matchedIds.has('dsp') ||
    matchedIds.has('ai') ||
    matchedIds.has('embedded')
  ) {
    commentCategory = 'dsp';
  } else {
    commentCategory = 'standard';
  }

  return {
    validationStatus,
    detectedHints,
    criticalNotes,
    constructiveTip,
    commentCategory,
  };
}
