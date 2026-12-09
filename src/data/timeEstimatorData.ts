import type { ComplexityLevel, EstimatorFlags } from '../dsp/timeEstimatorEngine';

export interface ComplexityOption {
  id: ComplexityLevel;
  code: string;
  label: string;
  subtitle: string;
  accentColor: string;
}

export interface FlagOption {
  key: keyof EstimatorFlags;
  label: string;
  shortTag: string;
  highlight?: boolean;
}

export interface PredefinedTask {
  id: string;
  title: string;
  defaultComplexity: ComplexityLevel;
}

export interface SatiricalComment {
  id: string;
  text: string;
}

export interface RealityCheckPhase {
  id: string;
  stepNumber: string;
  title: string;
  note: string;
}

export const COMPLEXITY_OPTIONS: ComplexityOption[] = [
  {
    id: 'trivial',
    code: 'L1',
    label: 'Trivial',
    subtitle: 'Una riga, una costante, un ritocco innocuo',
    accentColor: '#10B981',
  },
  {
    id: 'standard',
    code: 'L2',
    label: 'Standard',
    subtitle: 'Feature ordinaria con incognite ordinarie',
    accentColor: '#00E6FF',
  },
  {
    id: 'complex',
    code: 'L3',
    label: 'Complex',
    subtitle: 'Integrazione multi-modulo, DSP o vincoli stretti',
    accentColor: '#D4AF37',
  },
  {
    id: 'architectural-revolution',
    code: 'L4',
    label: 'Architectural Revolution',
    subtitle: 'Riscrittura core, migrazione o cambio paradigma',
    accentColor: '#F97316',
  },
  {
    id: 'tech-not-invented',
    code: 'L5',
    label: 'Technology Not Yet Invented',
    subtitle: 'Richiede nuova fisica o miracolo certificato',
    accentColor: '#A855F7',
  },
];

export const FLAG_OPTIONS: FlagOption[] = [
  {
    key: 'requirementsIncomplete',
    label: 'Requirements incomplete',
    shortTag: 'REQ?',
  },
  {
    key: 'legacyCode',
    label: 'Legacy code involved',
    shortTag: 'LEGACY',
  },
  {
    key: 'multiplePlatforms',
    label: 'Multiple platforms',
    shortTag: 'MULTI-OS',
  },
  {
    key: 'externalDependencies',
    label: 'External dependencies',
    shortTag: '3RD-PARTY',
  },
  {
    key: 'testingRequired',
    label: 'Testing required',
    shortTag: 'QA/TEST',
  },
  {
    key: 'customerValidation',
    label: 'Customer validation required',
    shortTag: 'SIGN-OFF',
  },
  {
    key: 'automotiveCert',
    label: 'Automotive certification',
    shortTag: 'ASPICE',
  },
  {
    key: 'aiExcuse',
    label: "Tanto adesso c'è l'AI",
    shortTag: 'AI-HYPE',
    highlight: true,
  },
];

export const PREDEFINED_TASKS: PredefinedTask[] = [
  // Trivial (6)
  {
    id: 'task-01',
    title: 'Cambiare una costante di timeout da 500ms a 750ms',
    defaultComplexity: 'trivial',
  },
  {
    id: 'task-02',
    title: 'Correggere un refuso nel messaggio di log di avvio',
    defaultComplexity: 'trivial',
  },
  {
    id: 'task-03',
    title: 'Aggiornare il colore del LED di stato nella UI diagnostica',
    defaultComplexity: 'trivial',
  },
  {
    id: 'task-04',
    title: 'Aggiungere un campo opzionale al file di configurazione JSON',
    defaultComplexity: 'trivial',
  },
  {
    id: 'task-05',
    title: 'Rinominare un pulsante in "Esporta Report" su richiesta del PM',
    defaultComplexity: 'trivial',
  },
  {
    id: 'task-06',
    title: 'Alzare il limite massimo di gain da +6 dB a +9 dB',
    defaultComplexity: 'trivial',
  },

  // Standard (6)
  {
    id: 'task-07',
    title: 'Implementare un nuovo filtro passa-alto configurabile via API',
    defaultComplexity: 'standard',
  },
  {
    id: 'task-08',
    title: 'Aggiungere esportazione CSV delle telemetrie audio in tempo reale',
    defaultComplexity: 'standard',
  },
  {
    id: 'task-09',
    title: 'Integrare la modalità dark/light sincronizzata con il sistema operativo',
    defaultComplexity: 'standard',
  },
  {
    id: 'task-10',
    title: 'Creare uno script di benchmark automatico per la latenza end-to-end',
    defaultComplexity: 'standard',
  },
  {
    id: 'task-11',
    title: 'Esporre diagnostica errori su endpoint REST con autenticazione token',
    defaultComplexity: 'standard',
  },
  {
    id: 'task-12',
    title: 'Aggiungere supporto multi-lingua completo ai pannelli di configurazione',
    defaultComplexity: 'standard',
  },

  // Complex (6)
  {
    id: 'task-13',
    title: 'Porting dell’intera pipeline DSP su nuovo SoC ARM senza documentazione SDK',
    defaultComplexity: 'complex',
  },
  {
    id: 'task-14',
    title: 'Cancellazione d’eco multi-zona in cabina auto con 12 microfoni asincroni',
    defaultComplexity: 'complex',
  },
  {
    id: 'task-15',
    title: 'Ridurre il consumo RAM del 60% mantenendo zero-copy e latenza sotto i 2ms',
    defaultComplexity: 'complex',
  },
  {
    id: 'task-16',
    title: 'Sincronizzazione clock audio sub-microsecondo su rete Ethernet automotive',
    defaultComplexity: 'complex',
  },
  {
    id: 'task-17',
    title: 'Integrare SDK proprietario di terze parti compilato solo per un kernel del 2017',
    defaultComplexity: 'complex',
  },
  {
    id: 'task-18',
    title: 'Certificazione MISRA-C + ASPICE CL2 per modulo di beamforming real-time',
    defaultComplexity: 'complex',
  },

  // Architectural Revolution (5)
  {
    id: 'task-19',
    title: 'Riscrivere da zero il motore audio C++ in Rust mantenendo compatibilità ABI',
    defaultComplexity: 'architectural-revolution',
  },
  {
    id: 'task-20',
    title: 'Migrare il monolite desktop legacy a microservizi cloud-native real-time',
    defaultComplexity: 'architectural-revolution',
  },
  {
    id: 'task-21',
    title: 'Unificare 4 codebase storiche diverse in un unico framework cross-platform',
    defaultComplexity: 'architectural-revolution',
  },
  {
    id: 'task-22',
    title: 'Sostituire l’intero layer di trasporto audio senza interrompere i clienti in produzione',
    defaultComplexity: 'architectural-revolution',
  },
  {
    id: 'task-23',
    title: 'Progettare un nuovo OS real-time proprietario per l’hardware della prossima generazione',
    defaultComplexity: 'architectural-revolution',
  },

  // Technology Not Yet Invented (5)
  {
    id: 'task-24',
    title: 'Sistema di propulsione interstellare con interfaccia diagnostica CAN bus',
    defaultComplexity: 'tech-not-invented',
  },
  {
    id: 'task-25',
    title: 'Computer quantistico portatile retrocompatibile con driver Windows XP',
    defaultComplexity: 'tech-not-invented',
  },
  {
    id: 'task-26',
    title: 'Cancellazione del rumore predittiva che elimina i suoni prima che vengano emessi',
    defaultComplexity: 'tech-not-invented',
  },
  {
    id: 'task-27',
    title: 'Trasmissione audio lossless istantanea più veloce della luce (zero latenza cosmica)',
    defaultComplexity: 'tech-not-invented',
  },
  {
    id: 'task-28',
    title: 'Compilatore telepatico che trasforma le slide del cliente in firmware certificato',
    defaultComplexity: 'tech-not-invented',
  },
];

export const CALCULATION_STEPS: string[] = [
  'Analyzing task description...',
  'Ignoring technical constraints...',
  'Skipping requirements verification...',
  'Discarding legacy codebase warnings...',
  'Bypassing QA & testing overhead...',
  'Applying optimistic corporate multiplier...',
  'Consulting BDsound Universal Estimation Matrix...',
  'Calibrating unjustified 100% confidence...',
  'Finalizing immutable delivery promise...',
];

export const ANDREA_COMMENTS_TRIVIAL: SatiricalComment[] = [
  {
    id: 'triv-1',
    text: '«Cinque minuti» è il tempo che serve solo per trovare il branch giusto e capire perché la build locale non parte.',
  },
  {
    id: 'triv-2',
    text: 'Ogni volta che qualcuno dice "sono 5 minuti", un senior engineer sente un brivido lungo la schiena.',
  },
  {
    id: 'triv-3',
    text: 'Se metti 5 minuti su un task con vincoli reali, stai stimando il tempo di digitazione, non il lavoro di ingegneria.',
  },
  {
    id: 'triv-4',
    text: 'Perfetto: 5 minuti per cambiare la riga, 3 ore per capire cosa si è rotto a valle e 2 giorni per la validazione.',
  },
  {
    id: 'triv-5',
    text: 'Cinque minuti è la durata esatta della call in cui qualcuno aggiungerà altri quattro requisiti "già che ci siamo".',
  },
];

export const ANDREA_COMMENTS_STANDARD: SatiricalComment[] = [
  {
    id: 'std-1',
    text: 'Due settimane è una costante universale della natura, indipendente dalla massa, dal codice legacy e dal numero di piattaforme.',
  },
  {
    id: 'std-2',
    text: 'Ho visto progetti da 6 mesi iniziare tutti con la stessa frase: "Dai, alla fine sono due settimane fatte bene".',
  },
  {
    id: 'std-3',
    text: 'Stima approvata con il 100% di confidenza e lo 0% di requisiti scritti. Cosa potrebbe mai andare storto?',
  },
  {
    id: 'std-4',
    text: 'Non abbiamo ancora deciso cosa deve fare il sistema, ma sappiamo già con certezza matematica che ci vorranno due settimane.',
  },
  {
    id: 'std-5',
    text: 'Bellissimo il flag "Tanto adesso c\'è l\'AI": genera codice in 10 secondi e crea bug sottili che richiedono 3 settimane di debug.',
  },
  {
    id: 'std-6',
    text: 'Due settimane di sviluppo, più il piccolo dettaglio trascurabile di integrazione, testing, documentazione e certificazione.',
  },
  {
    id: 'std-7',
    text: 'La matematica aziendale è meravigliosa: 1 settimana di analisi + 3 di sviluppo + 2 di test = sempre 2 settimane.',
  },
];

export const ANDREA_COMMENTS_PLAUSIBLE: SatiricalComment[] = [
  {
    id: 'plaus-1',
    text: 'Evento rarissimo: per una volta i 5 minuti hanno una vaga parentela con la realtà. Segniamolo sul calendario.',
  },
  {
    id: 'plaus-2',
    text: 'Incredibile ma vero: nessuna trappola evidente all’orizzonte. Fai comunque un test veloce prima di esultare.',
  },
  {
    id: 'plaus-3',
    text: 'Stima sorprendentemente plausibile. Andrea approva con sospetto moderato e riserva di code review.',
  },
];

export const ANDREA_COMMENTS_PHYSICS: SatiricalComment[] = [
  {
    id: 'phys-1',
    text: 'Prima dovremmo almeno verificare se le leggi della fisica lo consentono.',
  },
  {
    id: 'phys-2',
    text: 'Due settimane per violare la termodinamica e mantenere la retrocompatibilità mi sembrano leggermente ottimistiche.',
  },
  {
    id: 'phys-3',
    text: 'Ottimo: la prima settimana inventiamo la nuova fisica, la seconda facciamo il porting e scriviamo le release notes.',
  },
];

export const REALITY_CHECK_PHASES: RealityCheckPhase[] = [
  {
    id: 'phase-1',
    stepNumber: '01',
    title: 'Analisi requisiti',
    note: 'Chiarire scope, casi limite, vincoli non funzionali e criteri di accettazione.',
  },
  {
    id: 'phase-2',
    stepNumber: '02',
    title: 'Progettazione',
    note: 'Definire architettura, interfacce, impatti su moduli esistenti e rischi tecnici.',
  },
  {
    id: 'phase-3',
    stepNumber: '03',
    title: 'Implementazione',
    note: 'Scrivere codice pulito, manutenibile e coerente con gli standard del progetto.',
  },
  {
    id: 'phase-4',
    stepNumber: '04',
    title: 'Code review',
    note: 'Verifica tra pari su correttezza, prestazioni, sicurezza e leggibilità.',
  },
  {
    id: 'phase-5',
    stepNumber: '05',
    title: 'Integrazione',
    note: 'Merge con gli altri sottosistemi, gestione conflitti e build su target reali.',
  },
  {
    id: 'phase-6',
    stepNumber: '06',
    title: 'Testing',
    note: 'Unit test, integration test, regressione e verifica su hardware/piattaforme.',
  },
  {
    id: 'phase-7',
    stepNumber: '07',
    title: 'Debugging',
    note: 'Indagine e risoluzione di race condition, edge case e comportamenti imprevisti.',
  },
  {
    id: 'phase-8',
    stepNumber: '08',
    title: 'Documentazione',
    note: 'Aggiornare specifiche, note di rilascio, API doc e tracciabilità.',
  },
  {
    id: 'phase-9',
    stepNumber: '09',
    title: 'Validazione cliente',
    note: 'Demo, raccolta feedback, eventuali ritocchi finali e sign-off formale.',
  },
];

export const REALITY_CHECK_CLOSERS: SatiricalComment[] = [
  { id: 'close-1', text: 'Andrea has a point.' },
  { id: 'close-2', text: 'Engineering reality restored.' },
  { id: 'close-3', text: 'Il lavoro invisibile è comunque lavoro.' },
  { id: 'close-4', text: 'Una stima non è una promessa.' },
  { id: 'close-5', text: 'Finalmente qualcuno ha considerato il testing.' },
  { id: 'close-6', text: 'Andrea was right. Again.' },
];
