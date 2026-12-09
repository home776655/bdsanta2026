export interface PredefinedTask {
  id: string;
  title: string;
  category: 'ICC' | 'DSP' | 'AI' | 'Automotive' | 'Embedded' | 'Legacy' | 'Sci-Fi';
  chipLabel?: string;
  featured?: boolean;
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
