import type { SmorzaRatio } from '../dsp/smorzaEngine';

export interface SmorzaIdeaItem {
  id: string;
  category: string;
  text: string;
}

export interface SmorzaMessageItem {
  id: string;
  text: string;
}

export interface RatioLabelInfo {
  code: string;
  title: string;
  full: string;
}

export const RATIO_LABELS: Record<SmorzaRatio, RatioLabelInfo> = {
  2: {
    code: '2:1',
    title: 'Constructive Skepticism',
    full: '2:1 — Constructive Skepticism',
  },
  4: {
    code: '4:1',
    title: 'Engineering Reality Check',
    full: '4:1 — Engineering Reality Check',
  },
  10: {
    code: '10:1',
    title: 'Classic Andrea',
    full: '10:1 — Classic Andrea',
  },
  20: {
    code: '20:1',
    title: 'Management Meeting',
    full: '20:1 — Management Meeting',
  },
  inf: {
    code: '∞:1',
    title: 'Full Smorza Usei',
    full: '∞:1 — Full Smorza Usei',
  },
};

export const SMORZA_IDEAS: SmorzaIdeaItem[] = [
  {
    id: 'idea-01',
    category: 'AI & DSP',
    text: 'Riscriviamo tutto il firmware DSP in Rust entro venerdì usando un agente AI autonomo.',
  },
  {
    id: 'idea-02',
    category: 'Product Vision',
    text: 'Lanciamo uno speaker beamforming olografico al prossimo CES con demo live in sala affollata.',
  },
  {
    id: 'idea-03',
    category: 'Neural Audio',
    text: 'Sostituiamo l’intero cancellatore d’eco classico con una rete neurale zero-latency su MCU da 2 dollari.',
  },
  {
    id: 'idea-04',
    category: 'Hardware',
    text: 'Progettiamo un array circolare da 64 microfoni MEMS che sta dentro una penna USB.',
  },
  {
    id: 'idea-05',
    category: 'Cloud',
    text: 'Portiamo il mixing audio real-time nel browser con sincronizzazione globale sub-millisecondo.',
  },
  {
    id: 'idea-06',
    category: 'AI Assistant',
    text: 'Creiamo un copilota vocale che traduce in simultanea dialetto lombardo, inglese tecnico e datasheet.',
  },
  {
    id: 'idea-07',
    category: 'Architecture',
    text: 'Facciamo un refactor totale dell’SDK audio: retrocompatibile, metà RAM e pronto per la release di lunedì.',
  },
  {
    id: 'idea-08',
    category: 'Automotive',
    text: 'Offriamo a un OEM automotive la cancellazione del rumore predittiva prima ancora che giri la ruota.',
  },
  {
    id: 'idea-09',
    category: 'Marketing',
    text: 'Promettiamo 120 dB di SNR reale in ambiente aperto durante un concerto rock.',
  },
  {
    id: 'idea-10',
    category: 'Embedded',
    text: 'Facciamo girare un LLM da 7B parametri direttamente sul DSP audio senza SDRAM esterna.',
  },
  {
    id: 'idea-11',
    category: 'DevOps',
    text: 'Automatizziamo i test in camera anecoica con un braccio robotico controllato via Slack.',
  },
  {
    id: 'idea-12',
    category: 'Startup Pitch',
    text: 'Apriamo una nuova linea SaaS "Acoustics-as-a-Service" con pricing a decibel risparmiato.',
  },
  {
    id: 'idea-13',
    category: 'Prototyping',
    text: 'Stampiamo il cabinet acustico in 3D stanotte e domani lo portiamo direttamente dal cliente.',
  },
  {
    id: 'idea-14',
    category: 'UI/UX',
    text: 'Aggiungiamo una dashboard WebGL 3D del campo sonoro in tempo reale dentro il tool di debug seriale.',
  },
  {
    id: 'idea-15',
    category: 'IoT',
    text: 'Integriamo Wake-Word, beamforming, Bluetooth LE Audio e diagnostica predittiva con 6 mesi di batteria.',
  },
  {
    id: 'idea-16',
    category: 'Research',
    text: 'Pubblichiamo un paper IEEE entro fine mese su un filtro adattivo che prevede il fischio prima del feedback.',
  },
  {
    id: 'idea-17',
    category: 'Sales Demo',
    text: 'Facciamo la demo live davanti al board usando il Wi-Fi della fiera e una build compilata in taxi.',
  },
  {
    id: 'idea-18',
    category: 'Firmware',
    text: 'Unifichiamo cinque piattaforme hardware diverse in un singolo binario universale senza `#ifdef`.',
  },
  {
    id: 'idea-19',
    category: 'Audio Spatial',
    text: 'Creiamo bolle sonore personali in open space così nessuno sente le call del collega a un metro.',
  },
  {
    id: 'idea-20',
    category: 'Supply Chain',
    text: 'Cambiamo codec audio due settimane prima della produzione di massa perché il nuovo costa 15 centesimi in meno.',
  },
  {
    id: 'idea-21',
    category: 'AI Agents',
    text: 'Colleghiamo uno swarm di agenti al repository per chiudere tutti i bug Jira mentre dormiamo.',
  },
  {
    id: 'idea-22',
    category: 'Acoustics',
    text: 'Eliminiamo il riverbero di una cattedrale gotica con un solo microfono omnidirezionale sul tavolo.',
  },
  {
    id: 'idea-23',
    category: 'Mobile',
    text: 'Facciamo un’app companion cross-platform con tuning parametrico live e calibrazione automatica della stanza.',
  },
  {
    id: 'idea-24',
    category: 'Strategy',
    text: 'Entriamo nel mercato pro-audio, medicale e wearable nello stesso trimestre con lo stesso team.',
  },
  {
    id: 'idea-25',
    category: 'Calibration',
    text: 'Calibriamo automaticamente l’array microfonico usando solo il rumore della macchinetta del caffè.',
  },
  {
    id: 'idea-26',
    category: 'SDK',
    text: 'Rilasciamo una API plug-and-play che si integra in 3 righe di codice su qualsiasi RTOS mai esistito.',
  },
  {
    id: 'idea-27',
    category: 'Hardware Lab',
    text: 'Costruiamo un analizzatore audio open-hardware da scrivania che batte strumenti da 20.000 euro.',
  },
  {
    id: 'idea-28',
    category: 'Culture',
    text: 'Sostituiamo tutte le slide trimestrali con un plugin VST interattivo che sonifica i KPI aziendali.',
  },
];

export const SMORZA_RESPONSES: SmorzaMessageItem[] = [
  {
    id: 'resp-01',
    text: 'Bellissima idea. Adesso però dimmi quanta RAM resta libera e chi la mantiene a ferragosto.',
  },
  {
    id: 'resp-02',
    text: 'Sulla slide funziona da dio. Peccato che la fisica acustica non abbia firmato il pitch deck.',
  },
  {
    id: 'resp-03',
    text: 'Interessante. Facciamo così: prima chiudiamo i 3 bug in consegna venerdì, poi salviamo il mondo.',
  },
  {
    id: 'resp-04',
    text: 'Ottimo slancio! Adesso moltiplica la stima per π e aggiungi due settimane di certificazione.',
  },
  {
    id: 'resp-05',
    text: 'Sì, ok, ma il cliente domani vuole solo che la chiamata non gracchi quando apre la finestra.',
  },
  {
    id: 'resp-06',
    text: 'Fantastico. Nel frattempo ho già trovato quattro edge case prima che finissi la frase.',
  },
  {
    id: 'resp-07',
    text: 'Zero-latency e rete neurale nella stessa frase fanno scattare il limiter hardware in automatico.',
  },
  {
    id: 'resp-08',
    text: 'Mi piace l’entusiasmo, davvero. Però il BOM ha appena chiesto asilo politico.',
  },
  {
    id: 'resp-09',
    text: 'Certo che si può fare: basta avere 48 ore al giorno e un DSP raffreddato ad azoto liquido.',
  },
  {
    id: 'resp-10',
    text: 'Aspetta che apro Excel: vediamo se questo entusiasmo sopravvive alla colonna dei tempi di test.',
  },
  {
    id: 'resp-11',
    text: 'Idea brillante per un TED Talk. In produzione però ci serve qualcosa che non crashi al secondo boot.',
  },
  {
    id: 'resp-12',
    text: 'Demo live sul Wi-Fi della fiera? Coraggioso. Preparo già il cavo Ethernet da 15 metri.',
  },
  {
    id: 'resp-13',
    text: 'Perfetto, lo mettiamo subito nella cartella "Fase 2" insieme al teletrasporto.',
  },
  {
    id: 'resp-14',
    text: 'Hai appena scoperto un modo elegantissimo per raddoppiare il consumo in standby.',
  },
  {
    id: 'resp-15',
    text: 'Tutto molto poetico, ma la latenza di gruppo non perdona neanche i sogni più belli.',
  },
  {
    id: 'resp-16',
    text: 'Se funziona al primo colpo offro il caffè per un mese. Spoiler: il mio portafoglio è al sicuro.',
  },
  {
    id: 'resp-17',
    text: 'Soglia superata di 68 punti percentuali: attivo il protocollo "Piedi per Terra v4.2".',
  },
  {
    id: 'resp-18',
    text: 'Prima di riscrivere tutto in Rust, qualcuno ha controllato se il problema era un cavo staccato?',
  },
  {
    id: 'resp-19',
    text: 'Molto ambizioso! Facciamo un passo alla volta: iniziamo dal compilare senza warning.',
  },
  {
    id: 'resp-20',
    text: 'Questa proposta è così avanti che il datasheet del silicio non è ancora stato inventato.',
  },
  {
    id: 'resp-21',
    text: 'Apprezzo la visione, ma il Gantt ha appena emesso un segnale di clipping rosso fisso.',
  },
  {
    id: 'resp-22',
    text: 'Calma, respira, guarda l’oscilloscopio: il picco di hype si sta già attenuando da solo.',
  },
];

export const CEO_BYPASS_MESSAGES: SmorzaMessageItem[] = [
  {
    id: 'ceo-01',
    text: 'CEO BYPASS ATTIVO — Antonio approva: "Facciamolo! Poi i dettagli li sistemiamo strada facendo!"',
  },
  {
    id: 'ceo-02',
    text: 'Compressione disattivata: curva 1:1 dorata, visione al 100%, zero attrito e rotta verso il futuro.',
  },
  {
    id: 'ceo-03',
    text: 'Antonio entra in sala: "Ragazzi questa è una bomba, portiamola in fiera già la settimana prossima!"',
  },
  {
    id: 'ceo-04',
    text: 'Limiter scollegato! Ogni grande innovazione è nata prima che qualcuno dicesse "non c’è tempo".',
  },
  {
    id: 'ceo-05',
    text: 'Segnale puro senza attenuazione: oggi vince il coraggio di provare qualcosa di memorabile.',
  },
  {
    id: 'ceo-06',
    text: 'CEO Override confermato: budget di entusiasmo sbloccato, prototipo lampo autorizzato!',
  },
  {
    id: 'ceo-07',
    text: 'Modalità Visionaria inserita: 0 dB di gain reduction, 100% di energia creativa sul bus master.',
  },
  {
    id: 'ceo-08',
    text: 'Relè di bypass chiuso in oro: a volte serve spingere oltre la soglia per scoprire cosa è davvero possibile.',
  },
  {
    id: 'ceo-09',
    text: 'Antonio sorride: "Se non ci proviamo noi, chi lo fa?" — Entusiasmo in uscita pari all’ingresso.',
  },
  {
    id: 'ceo-10',
    text: 'Bypass analogico trasparente: nessuna idea viene fermata prima di aver visto almeno una demo funzionante.',
  },
];

export const CONSTRUCTIVE_MESSAGES: SmorzaMessageItem[] = [
  {
    id: 'const-01',
    text: 'Nota tecnica: trasforma l’entusiasmo in un PoC time-boxed da 2 giorni con metriche chiare (MIPS, RAM, latenza).',
  },
  {
    id: 'const-02',
    text: 'Approccio bilanciato: separa il valore percepito dal cliente dal rischio architetturale prima di impegnare la roadmap.',
  },
  {
    id: 'const-03',
    text: 'Regola d’oro R&D: testa prima l’assunzione più rischiosa con il minimo codice possibile.',
  },
  {
    id: 'const-04',
    text: 'L’entusiasmo è carburante prezioso: comprimerlo troppo spegne il motore, dosarlo con criterio porta lontano.',
  },
  {
    id: 'const-05',
    text: 'Buona pratica: definisci una soglia di "done" misurabile in laboratorio prima di annunciare la feature.',
  },
  {
    id: 'const-06',
    text: 'Prossimo passo concreto: scrivi un benchmark riproducibile e confrontalo con la baseline attuale.',
  },
  {
    id: 'const-07',
    text: 'Visione + rigore = prodotto che spedisce davvero. Tieni vivo lo slancio, proteggi la stabilità.',
  },
  {
    id: 'const-08',
    text: 'Se l’idea regge 10 minuti di domande scomode, merita davvero uno sprint dedicato.',
  },
];
