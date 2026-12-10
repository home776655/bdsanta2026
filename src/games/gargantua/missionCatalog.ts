/* Light catalog of the 4 Gargantua missions (no 3D or sim imports: used by the menu and the route title). */
import { safeGetJson } from '../../utils/storage';
import type { BestRecord } from '../shared/gameProgress';

export type GargantuaMissionId = 'docking' | 'miller' | 'mann' | 'slingshot';

export const GARGANTUA_BEST_KEY = 'gargantua:best';
export const GARGANTUA_LEVELS = 3;

export interface MissionCatalogEntry {
  id: GargantuaMissionId;
  /** Position in the original campaign: best-record key = (level - 1) * 4 + order. */
  order: number;
  title: string;
  tag: string;
  blurb: string;
  accent: string;
  /** "Fisica vera" card: real science paragraphs, Hollywood paragraphs, one-line verdict. */
  realScience: string[];
  hollywood: string[];
  verdict: string;
  /** Cover image under public/ (undefined: the menu draws a generated cover). */
  cover?: string;
}

export const MISSION_CATALOG: readonly MissionCatalogEntry[] = [
  {
    id: 'docking',
    order: 0,
    title: 'Cockpit Docking',
    tag: 'M1',
    blurb: 'Aggancia l’Endurance in rotazione',
    accent: '#00E6FF',
    realScience: ["Una stazione spaziale rotante può generare gravità artificiale apparente. Per effettuare un aggancio sicuro, la navicella deve sincronizzare velocità angolare, fase e posizione con la stazione.", "La manovra mostrata in Interstellar è quindi basata su un principio fisico reale."],
    hollywood: ["Nel film la stazione raggiunge circa 68 giri al minuto. A questa velocità, a soli 1,5 metri dall’asse si raggiungono quasi 8 g, mentre a 20 metri si superano i 100 g.", "L’equipaggio rischierebbe di perdere conoscenza e la struttura della stazione sarebbe sottoposta a sollecitazioni enormi. La sopravvivenza dipenderebbe dalla posizione dell’equipaggio, dalla direzione delle accelerazioni e dalla durata dell’esposizione."],
    verdict: "No time for caution. Plenty of time for structural analysis.",
  },
  {
    id: 'miller',
    order: 1,
    title: 'Onda di Miller',
    tag: 'M2',
    blurb: 'Fuggi dall’onda gigante',
    accent: '#38BDF8',
    realScience: ["Vicino a un buco nero supermassiccio in rotazione quasi estrema, un’ora equivalente a sette anni terrestri è teoricamente possibile, in condizioni orbitali molto particolari.", "Le intense forze mareali esercitate da Gargantua potrebbero inoltre generare enormi deformazioni e perturbazioni oceaniche."],
    hollywood: ["La formazione delle gigantesche onde esattamente come rappresentate nel film rimane speculativa.", "La radiazione incidente potrebbe subire un enorme spostamento verso frequenze più energetiche, rendendo problematica l’abitabilità del pianeta.", "Inoltre, raggiungere e abbandonare un’orbita così vicina al buco nero potrebbe richiedere variazioni di velocità pari a una frazione significativa della velocità della luce, ben oltre le capacità dei razzi convenzionali."],
    verdict: "One hour of gameplay. Seven years of engineering.",
    cover: 'assets/gargantua/miller_ocean.jpg',
  },
  {
    id: 'mann',
    order: 2,
    title: 'Ghiaccio di Mann',
    tag: 'M3',
    blurb: 'Spara ai blocchi di ghiaccio',
    accent: '#BAE6FD',
    realScience: ["Un pianeta ghiacciato illuminato dal disco di accrescimento di un buco nero anziché da una stella è teoricamente plausibile.", "Il disco può emettere grandi quantità di radiazione elettromagnetica, fornendo una fonte di illuminazione e riscaldamento."],
    hollywood: ["Le gigantesche strutture ghiacciate sospese nell’atmosfera rappresentano una delle licenze cinematografiche più evidenti.", "Il ghiaccio d’acqua è circa 760 volte più denso dell’aria terrestre. Sebbene piccole particelle di ghiaccio possano rimanere sospese, sostenere enormi strutture solide richiederebbe condizioni fisiche molto particolari.", "Lo stesso Kip Thorne ha esplorato una possibile spiegazione basata sull’anidride carbonica congelata, ma la rappresentazione rimane altamente speculativa."],
    verdict: "Archimedes would like to have a word.",
    cover: 'assets/gargantua/mann_ice.jpg',
  },
  {
    id: 'slingshot',
    order: 3,
    title: 'Fionda Gargantua',
    tag: 'M4',
    blurb: 'Lancia la sonda attorno al buco nero',
    accent: '#F6E29C',
    realScience: ["La fionda gravitazionale è una tecnica realmente utilizzata nelle missioni spaziali per modificare velocità e traiettoria delle sonde sfruttando il movimento dei corpi celesti.", "Anche Gargantua è stato realizzato utilizzando un motore di rendering basato sulle equazioni della relatività generale. Il lavoro ha prodotto una vera pubblicazione scientifica nel 2015.", "La deformazione apparente del disco di accrescimento è dovuta alla lente gravitazionale."],
    hollywood: ["Per ragioni estetiche, Nolan ha rinunciato ad alcuni effetti relativistici. Il disco dovrebbe generalmente apparire più luminoso sul lato in avvicinamento e meno luminoso sul lato in allontanamento, con possibili variazioni di colore dovute all’effetto Doppler relativistico.", "Inoltre, un semplice passaggio attorno a un buco nero isolato e immobile non produce automaticamente un guadagno netto di energia. Una vera fionda gravitazionale richiede condizioni specifiche."],
    verdict: "Hollywood disabled. Engineering enabled.",
    cover: 'assets/gargantua/gargantua_bg.jpg',
  },
];

export function getMissionEntry(raw?: string): MissionCatalogEntry | null {
  if (!raw) return null;
  const id = raw.trim().toLowerCase();
  return MISSION_CATALOG.find((m) => m.id === id) ?? null;
}

/** Storage key of the best record of a level (same keys as the old 12-stage campaign: nothing is lost). */
export function bestKey(mission: GargantuaMissionId, level: number): string {
  const order = MISSION_CATALOG.find((m) => m.id === mission)?.order ?? 0;
  return String((level - 1) * 4 + order);
}

/** Best stars (0..3) of each level of a mission. */
export function readMissionStars(mission: GargantuaMissionId): number[] {
  const map = safeGetJson<Record<string, BestRecord>>(GARGANTUA_BEST_KEY, {});
  const out: number[] = [];
  for (let level = 1; level <= GARGANTUA_LEVELS; level += 1) {
    out.push(map[bestKey(mission, level)]?.stars ?? 0);
  }
  return out;
}
