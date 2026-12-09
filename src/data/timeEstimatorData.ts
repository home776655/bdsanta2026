import type { CommentCategory } from '../dsp/timeEstimatorEngine';

export interface PredefinedTask {
  id: string;
  title: string;
  category: 'ICC' | 'DSP' | 'AI' | 'Automotive' | 'Embedded' | 'Legacy' | 'Sci-Fi';
  chipLabel?: string;
  featured?: boolean;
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

export const PREDEFINED_TASKS: PredefinedTask[] = [
  {
    id: 'task-01',
    title: 'Creare una nuova applicazione con ICC',
    category: 'ICC',
    chipLabel: 'Nuova app ICC',
    featured: true,
  },
  {
    id: 'task-02',
    title: 'Sviluppare un nuovo algoritmo di separazione delle sorgenti',
    category: 'DSP',
    chipLabel: 'Separazione sorgenti',
    featured: true,
  },
  {
    id: 'task-03',
    title: 'Implementare un nuovo AEC multicanale per cabina automotive',
    category: 'Automotive',
    chipLabel: 'AEC automotive',
    featured: true,
  },
  {
    id: 'task-04',
    title: 'Nuovo beamformer adattivo anti-rumore stradale',
    category: 'DSP',
    chipLabel: 'Beamformer adattivo',
    featured: true,
  },
  {
    id: 'task-05',
    title: 'Porting della libreria DSP su un nuovo SoC embedded',
    category: 'Embedded',
    chipLabel: 'Porting DSP SoC',
    featured: true,
  },
  {
    id: 'task-06',
    title: 'Integrare un modello AI real-time su microcontrollore',
    category: 'AI',
    chipLabel: 'AI su MCU',
    featured: true,
  },
  {
    id: 'task-07',
    title: 'Certificazione automotive e validazione cliente OEM',
    category: 'Automotive',
    chipLabel: 'Certificazione OEM',
    featured: true,
  },
  {
    id: 'task-08',
    title: 'Riscrivere da zero il framework audio legacy',
    category: 'Legacy',
  },
  {
    id: 'task-09',
    title: 'Ottimizzare la latenza audio sotto i 4 millisecondi',
    category: 'DSP',
  },
  {
    id: 'task-10',
    title: 'Cambiare una costante nel codice (ma sul branch legacy)',
    category: 'Legacy',
  },
  {
    id: 'task-11',
    title: 'Sviluppare un sistema di propulsione interstellare compatibile con ICC',
    category: 'Sci-Fi',
    chipLabel: 'Propulsione ICC',
    featured: true,
  },
  {
    id: 'task-12',
    title: 'Sincronizzazione clock audio sub-microsecondo su rete Ethernet automotive',
    category: 'Automotive',
  },
  {
    id: 'task-13',
    title: 'Ridurre il consumo RAM del 60% mantenendo zero-copy in pipeline DSP',
    category: 'Embedded',
  },
  {
    id: 'task-14',
    title: 'Integrare un SDK proprietario di terze parti compilato per kernel 2017',
    category: 'Legacy',
  },
  {
    id: 'task-15',
    title: 'Aggiungere supporto multi-zona ICC con 8 microfoni asincroni in cabina',
    category: 'ICC',
  },
  {
    id: 'task-16',
    title: 'Quantizzare una rete neurale di denoising in INT8 senza degrado percettivo',
    category: 'AI',
  },
  {
    id: 'task-17',
    title: 'Implementare diagnostica telemetrica real-time per array microfonici',
    category: 'DSP',
  },
  {
    id: 'task-18',
    title: 'Certificazione MISRA-C e tracciabilità ASPICE CL2 per modulo voce',
    category: 'Automotive',
  },
  {
    id: 'task-19',
    title: 'Migrare l’intera suite di test acustici su hardware-in-the-loop automatico',
    category: 'Embedded',
  },
  {
    id: 'task-20',
    title: 'Unificare 4 branch storici clienti in un’unica libreria BdSound cross-platform',
    category: 'Legacy',
  },
  {
    id: 'task-21',
    title: 'Cancellazione del rumore predittiva che elimina i suoni prima che vengano emessi',
    category: 'Sci-Fi',
  },
  {
    id: 'task-22',
    title: 'Compilatore telepatico che trasforma le slide del cliente in firmware ICC certificato',
    category: 'Sci-Fi',
  },
];

export const FEATURED_TASKS: PredefinedTask[] = PREDEFINED_TASKS.filter(
  (task) => task.featured,
);

export const ANDREA_COMMENTS_BY_CATEGORY: Record<CommentCategory, SatiricalComment[]> = {
  'snake-eyes': [
    {
      id: 'se-1',
      text: 'Doppio uno! Per mezzo secondo hai sperato nei 5 minuti, poi ti sei ricordato che serve almeno compilare e aprire la PR.',
    },
    {
      id: 'se-2',
      text: '1 + 1 = 2: la matematica è chiara, sono comunque 2 settimane. I 5 minuti erano solo un’allucinazione statistica.',
    },
    {
      id: 'se-3',
      text: 'Anche con il risultato più basso possibile sui dadi, la costante gravitazionale BdSound riporta tutto a 2 settimane.',
    },
  ],
  'double-six': [
    {
      id: 'd6-1',
      text: 'Doppio sei! Record statistico di complessità sui dadi, ma il display BdSound non batte ciglio: sempre 2 settimane.',
    },
    {
      id: 'd6-2',
      text: '6 + 6 = 12: i dadi stanno letteralmente gridando "serve un trimestre", ma la stima ufficiale resta stoicamente 2 settimane.',
    },
    {
      id: 'd6-3',
      text: 'Nemmeno un doppio sei riesce a scalfire la certezza monolitica del motore BdSound. Andrea prende appunti in silenzio.',
    },
  ],
  physics: [
    {
      id: 'phy-1',
      text: 'Prima di firmare per 2 settimane dovremmo almeno verificare se le leggi della fisica lo consentono.',
    },
    {
      id: 'phy-2',
      text: 'Ottimo piano: la prima settimana violiamo la termodinamica, la seconda integriamo ICC e chiudiamo i test.',
    },
    {
      id: 'phy-3',
      text: 'Due settimane per piegare lo spazio-tempo con retrocompatibilità inclusa mi sembrano leggermente ottimistiche.',
    },
  ],
  icc: [
    {
      id: 'icc-1',
      text: 'Appena compare "ICC" nel titolo, i dadi rispondono 2 settimane mentre l’integrazione reale prepara il caffè per i prossimi due mesi.',
    },
    {
      id: 'icc-2',
      text: 'Creare qualcosa con ICC in 2 settimane funziona benissimo — se ignoriamo requisiti, interfacce, testing e il mondo fisico.',
    },
    {
      id: 'icc-3',
      text: 'Bellissima stima su ICC: 2 giorni di codice, 2 settimane di integrazione e almeno 3 giri di validazione sul target.',
    },
  ],
  dsp: [
    {
      id: 'dsp-1',
      text: 'Separazione sorgenti, AEC o beamformer in 2 settimane: in simulazione MATLAB forse, su target real-time con rumore vero ne riparliamo.',
    },
    {
      id: 'dsp-2',
      text: 'I dadi non conoscono il double-talk, il riverbero in cabina né il budget CPU del SoC. Per questo sono così sereni.',
    },
    {
      id: 'dsp-3',
      text: 'La matematica aziendale del DSP: 1 settimana di R&D + 3 di tuning + 2 di porting = sempre e comunque 2 settimane.',
    },
  ],
  legacy: [
    {
      id: 'leg-1',
      text: 'Toccare il branch legacy in 2 settimane? Solo trovare il compilatore giusto consuma il primo sprint.',
    },
    {
      id: 'leg-2',
      text: '«È solo una costante sul branch legacy» — famose ultime parole prima di scoprire 14 dipendenze nascoste.',
    },
    {
      id: 'leg-3',
      text: 'Riscrivere codice legacy senza test di regressione con stima a dadi: il brivido preferito di ogni senior engineer.',
    },
  ],
  standard: [
    {
      id: 'std-1',
      text: 'Due settimane è una costante universale BdSound, indipendente da massa, codice legacy e numero di piattaforme.',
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
      text: 'Due settimane di sviluppo, più il piccolo dettaglio trascurabile di PoC, integrazione, testing, debugging e validazione.',
    },
    {
      id: 'std-5',
      text: 'Qualsiasi numero esca sui dadi, il risultato converge a 2 settimane: finalmente una legge fisica più stabile della gravità.',
    },
  ],
};

export const REALITY_CHECK_PHASES: RealityCheckPhase[] = [
  {
    id: 'rc-1',
    stepNumber: '01',
    title: 'Requisiti',
    note: 'Chiarire scope, vincoli acustici/hardware, casi limite e criteri di accettazione.',
  },
  {
    id: 'rc-2',
    stepNumber: '02',
    title: 'PoC',
    note: 'Prototipo rapido per validare fattibilità tecnica, rischi e prestazioni prima di impegnarsi.',
  },
  {
    id: 'rc-3',
    stepNumber: '03',
    title: 'Algoritmo / DSP',
    note: 'Progettazione matematica, stabilità numerica, tuning su segnali reali e profilazione CPU/RAM.',
  },
  {
    id: 'rc-4',
    stepNumber: '04',
    title: 'Integrazione ICC',
    note: 'Contratti di interfaccia, sincronizzazione flussi, compatibilità librerie e build su target.',
  },
  {
    id: 'rc-5',
    stepNumber: '05',
    title: 'Testing',
    note: 'Unit test, integration test, regressione automatica e misure su hardware reale.',
  },
  {
    id: 'rc-6',
    stepNumber: '06',
    title: 'Debugging',
    note: 'Indagine su race condition, artefatti audio, edge case di cabina e bug di piattaforma.',
  },
  {
    id: 'rc-7',
    stepNumber: '07',
    title: 'Validazione',
    note: 'Demo cliente/OEM, raccolta feedback, rifinitura finale e sign-off formale.',
  },
];

export const REALITY_CHECK_CLOSERS: SatiricalComment[] = [
  { id: 'close-1', text: 'Andrea has a point.' },
  { id: 'close-2', text: 'Engineering reality restored.' },
  { id: 'close-3', text: 'Il lavoro invisibile è comunque lavoro.' },
  { id: 'close-4', text: 'Una stima non è un lancio di dadi.' },
  { id: 'close-5', text: 'Finalmente qualcuno ha considerato l’integrazione ICC.' },
  { id: 'close-6', text: 'Andrea was right. Again.' },
];
