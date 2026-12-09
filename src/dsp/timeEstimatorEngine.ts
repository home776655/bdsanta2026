export type ComplexityLevel =
  | 'trivial'
  | 'standard'
  | 'complex'
  | 'architectural-revolution'
  | 'tech-not-invented';

export interface EstimatorFlags {
  requirementsIncomplete: boolean;
  legacyCode: boolean;
  multiplePlatforms: boolean;
  externalDependencies: boolean;
  testingRequired: boolean;
  customerValidation: boolean;
  automotiveCert: boolean;
  aiExcuse: boolean;
}

export type OfficialEstimate = '5 MINUTI' | '2 SETTIMANE';

export type ValidationStatus =
  | 'Further Analysis Required'
  | 'Estimate Not Validated'
  | 'Missing Requirements'
  | 'Complexity Underestimated'
  | 'Requires Technical Review'
  | 'Estimate Plausible — Rare Event';

export interface EstimationResult {
  officialEstimate: OfficialEstimate;
  confidence: 100;
  isTechNotInvented: boolean;
  validationStatus: ValidationStatus;
  criticalIssues: string[];
  ignoredFactors: string[];
  constructiveSuggestion: string;
}

export const DEFAULT_FLAGS: EstimatorFlags = {
  requirementsIncomplete: false,
  legacyCode: false,
  multiplePlatforms: false,
  externalDependencies: false,
  testingRequired: false,
  customerValidation: false,
  automotiveCert: false,
  aiExcuse: false,
};

/**
 * Deterministic BDsound official estimation law:
 * - 'trivial' -> ALWAYS '5 MINUTI'
 * - Any other complexity level -> ALWAYS '2 SETTIMANE'
 * - Confidence is ALWAYS 100%
 * - Technical flags are proudly ignored.
 */
export function computeOfficialEstimate(complexity: ComplexityLevel): {
  officialEstimate: OfficialEstimate;
  confidence: 100;
} {
  return {
    officialEstimate: complexity === 'trivial' ? '5 MINUTI' : '2 SETTIMANE',
    confidence: 100,
  };
}

function countActiveFlags(flags: EstimatorFlags): number {
  let count = 0;
  if (flags.requirementsIncomplete) count += 1;
  if (flags.legacyCode) count += 1;
  if (flags.multiplePlatforms) count += 1;
  if (flags.externalDependencies) count += 1;
  if (flags.testingRequired) count += 1;
  if (flags.customerValidation) count += 1;
  if (flags.automotiveCert) count += 1;
  if (flags.aiExcuse) count += 1;
  return count;
}

/**
 * Andrea Validation Engine™:
 * Critically audits the official BDsound estimate against complexity,
 * active technical risk factors, and task description.
 */
export function evaluateAndreaValidation(
  complexity: ComplexityLevel,
  flags: EstimatorFlags,
  taskText: string,
  rng: () => number = Math.random,
): EstimationResult {
  const { officialEstimate, confidence } = computeOfficialEstimate(complexity);
  const isTechNotInvented = complexity === 'tech-not-invented';
  const activeFlagCount = countActiveFlags(flags);
  const hasAnyRiskFlag = activeFlagCount > 0;
  const trimmedTask = taskText.trim();

  const criticalIssues: string[] = [];
  const ignoredFactors: string[] = [];

  if (isTechNotInvented) {
    criticalIssues.push(
      'Prima dovremmo almeno verificare se le leggi della fisica lo consentono.',
    );
    criticalIssues.push(
      'La tecnologia richiesta non esiste ancora: stimare 2 settimane presume un premio Nobel entro venerdì.',
    );
    ignoredFactors.push(
      'Leggi della fisica',
      'Ricerca fondamentale',
      'Fattibilità scientifica',
    );
  } else if (complexity === 'architectural-revolution') {
    criticalIssues.push(
      'Rivoluzione architetturale compressa in uno sprint standard senza piano di migrazione né analisi di regressione.',
    );
    ignoredFactors.push('Design architetturale', 'Piano di migrazione', 'Backward compatibility');
  } else if (complexity === 'complex') {
    criticalIssues.push(
      'Complessità elevata con possibili colli di bottiglia di integrazione e casi limite non ancora mappati.',
    );
    ignoredFactors.push('Edge case & integrazione', 'Analisi dei rischi');
  } else if (complexity === 'standard') {
    ignoredFactors.push('Code review', 'Debugging & hardening');
  }

  if (flags.requirementsIncomplete) {
    criticalIssues.push(
      'Requisiti incompleti o ambigui: stimare senza criteri di accettazione porta inevitabilmente a rilavorazioni.',
    );
    ignoredFactors.push('Requisiti incompleti');
  }

  if (flags.legacyCode) {
    criticalIssues.push(
      'Codice legacy coinvolto: dipendenze implicite, assenza di test e side-effect nascosti moltiplicano i tempi reali.',
    );
    ignoredFactors.push('Codice legacy');
  }

  if (flags.multiplePlatforms) {
    criticalIssues.push(
      'Target multipiattaforma: differenze di compilatore, ABI, driver e pipeline di build non sono state conteggiate.',
    );
    ignoredFactors.push('Matrice multipiattaforma');
  }

  if (flags.externalDependencies) {
    criticalIssues.push(
      'Dipendenze esterne presenti: tempi di risposta di terze parti, SDK opachi o API instabili fuori dal controllo del team.',
    );
    ignoredFactors.push('Dipendenze esterne');
  }

  if (flags.testingRequired) {
    criticalIssues.push(
      'Testing obbligatorio ignorato dalla stima: unit test, test di integrazione e verifica su target reale richiedono tempo dedicato.',
    );
    ignoredFactors.push('Testing & QA');
  }

  if (flags.customerValidation) {
    criticalIssues.push(
      'Validazione cliente richiesta: i cicli di feedback, demo e approvazione raramente avvengono in tempo zero.',
    );
    ignoredFactors.push('Validazione cliente');
  }

  if (flags.automotiveCert) {
    criticalIssues.push(
      'Certificazione Automotive attiva: tracciabilità requisiti, ASPICE, MISRA e documentazione formale non stanno in 2 settimane.',
    );
    ignoredFactors.push('Certificazione Automotive');
  }

  if (flags.aiExcuse) {
    criticalIssues.push(
      'Assunzione "Tanto adesso c\'è l\'AI": generare codice è veloce, ma verifica, integrazione, sicurezza e debugging restano a carico umano.',
    );
    ignoredFactors.push('AI ≠ Zero Effort');
  }

  if (trimmedTask.length === 0) {
    criticalIssues.push(
      'Nessuna descrizione del task fornita: stiamo letteralmente stimando il vuoto pneumatico.',
    );
    ignoredFactors.push('Definizione del task');
  }

  // Determine ValidationStatus
  let validationStatus: ValidationStatus;

  if (complexity === 'trivial' && !hasAnyRiskFlag && rng() < 0.35) {
    validationStatus = 'Estimate Plausible — Rare Event';
    if (criticalIssues.length === 0) {
      criticalIssues.push(
        'Nessuna criticità bloccante rilevata: per una volta i 5 minuti potrebbero quasi avvicinarsi alla realtà (esclusa la CI).',
      );
    }
    if (ignoredFactors.length === 0) {
      ignoredFactors.push('Tempo di build/CI', 'Code review minima');
    }
  } else if (isTechNotInvented) {
    validationStatus = 'Complexity Underestimated';
  } else if (flags.requirementsIncomplete) {
    validationStatus = 'Missing Requirements';
  } else if (
    complexity === 'architectural-revolution' ||
    flags.automotiveCert ||
    (complexity === 'trivial' && activeFlagCount >= 2)
  ) {
    validationStatus = 'Complexity Underestimated';
  } else if (
    flags.legacyCode ||
    flags.multiplePlatforms ||
    flags.externalDependencies
  ) {
    validationStatus = 'Requires Technical Review';
  } else if (complexity === 'complex' || flags.aiExcuse) {
    validationStatus = 'Estimate Not Validated';
  } else if (
    flags.testingRequired ||
    flags.customerValidation ||
    complexity === 'standard'
  ) {
    validationStatus = 'Further Analysis Required';
  } else {
    // Trivial without risk flags when rare event didn't trigger
    validationStatus = 'Requires Technical Review';
    if (criticalIssues.length === 0) {
      criticalIssues.push(
        'Anche una modifica banale richiede checkout, verifica di regressione, review e deploy: 5 minuti coprono a malapena l\'apertura dell\'IDE.',
      );
    }
    if (ignoredFactors.length === 0) {
      ignoredFactors.push('Code review', 'Pipeline CI/CD', 'Context switching');
    }
  }

  // Ensure standard/complex with no flags still have at least one clear critique
  if (criticalIssues.length === 0) {
    criticalIssues.push(
      'La stima ufficiale ignora analisi, review, integrazione e gestione degli imprevisti: serve una scomposizione reale del lavoro.',
    );
  }

  // Deduplicate ignoredFactors while preserving order
  const uniqueIgnoredFactors = Array.from(new Set(ignoredFactors));

  // Build tailored constructive engineering suggestion
  let constructiveSuggestion: string;
  if (isTechNotInvented) {
    constructiveSuggestion =
      'Prima di impegnarsi su una data, avvia uno studio di fattibilità (spike time-boxed) per verificare vincoli fisici, stato dell\'arte e alternative tecnologiche realistiche.';
  } else if (validationStatus === 'Estimate Plausible — Rare Event') {
    constructiveSuggestion =
      'Stima insolitamente ragionevole: esegui comunque un rapido controllo di regressione, una review sintetica e verifica il passaggio della pipeline prima del merge.';
  } else if (flags.requirementsIncomplete) {
    constructiveSuggestion =
      'Congela prima un documento minimo di requisiti e criteri di accettazione con gli stakeholder, poi scomponi il task in sotto-attività stimabili singolarmente.';
  } else if (flags.automotiveCert) {
    constructiveSuggestion =
      'Separa chiaramente la milestone di prototipo tecnico dalla fase di compliance/certificazione (tracciabilità, test formali, audit), allocando buffer dedicati per la documentazione.';
  } else if (complexity === 'architectural-revolution') {
    constructiveSuggestion =
      'Scrivi un breve RFC architetturale, valida i rischi principali con un piccolo PoC isolato e pianifica una migrazione incrementale a fasi invece di un big-bang in 2 settimane.';
  } else if (flags.legacyCode || flags.externalDependencies) {
    constructiveSuggestion =
      'Dedica 1-2 giorni di analisi esplorativa per mappare le dipendenze reali e aggiungere test di caratterizzazione prima di fornire una data di consegna impegnativa.';
  } else if (flags.aiExcuse) {
    constructiveSuggestion =
      'Usa pure l\'AI come acceleratore per boilerplate e bozze, ma pianifica esplicitamente tempo per design, review rigorosa, test automatici e debugging dei casi limite.';
  } else {
    constructiveSuggestion =
      'Scomponi l\'attività in fasi concrete (analisi, implementazione, review, test, integrazione), identifica le incognite principali e comunica un intervallo realistico invece di un numero simbolico.';
  }

  return {
    officialEstimate,
    confidence,
    isTechNotInvented,
    validationStatus,
    criticalIssues,
    ignoredFactors: uniqueIgnoredFactors,
    constructiveSuggestion,
  };
}
