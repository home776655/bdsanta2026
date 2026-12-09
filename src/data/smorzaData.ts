export interface SmorzaQuoteItem {
  id: string;
  text: string;
  tag: string;
}

export type GroundObstacleKind =
  | 'five_min'
  | 'deadline_ieri'
  | 'zero_req'
  | 'big_bang';

export type FlyingObstacleKind = 'hype_ai' | 'cambiamo_tutto';

export type ObstacleKind = GroundObstacleKind | FlyingObstacleKind;

export interface ObstacleBlueprint {
  kind: ObstacleKind;
  label: string;
  sublabel: string;
  lane: 'ground' | 'air';
  width: number;
  height: number;
  accentColor: string;
  secondaryColor: string;
  minScore: number;
  weight: number;
}

export type CollectibleKind = 'poc' | 'un_passo' | 'ceo_bypass';

export interface CollectibleBlueprint {
  kind: CollectibleKind;
  label: string;
  points: number;
  radius: number;
  accentColor: string;
  glowColor: string;
}

export const SMORZA_BEST_STORAGE_KEY = 'andrea-dsp-smorza-best';

export const CEO_BYPASS_DURATION_SEC = 6;
export const CEO_BYPASS_BANNER_TEXT = 'Antonio CEO Bypass! Entusiasmo libero!';
export const CEO_BYPASS_SMASH_POINTS = 250;

export const SMORZA_OBSTACLE_BLUEPRINTS: readonly ObstacleBlueprint[] = [
  {
    kind: 'five_min',
    label: '5 MINUTI!',
    sublabel: 'STIMA OTTIMISTA',
    lane: 'ground',
    width: 68,
    height: 62,
    accentColor: '#F59E0B',
    secondaryColor: '#FDE68A',
    minScore: 0,
    weight: 30,
  },
  {
    kind: 'deadline_ieri',
    label: 'DEADLINE IERI',
    sublabel: 'URGENZA',
    lane: 'ground',
    width: 58,
    height: 70,
    accentColor: '#EF4444',
    secondaryColor: '#FCA5A5',
    minScore: 0,
    weight: 26,
  },
  {
    kind: 'zero_req',
    label: 'ZERO REQUISITI',
    sublabel: 'SCOPE APERTO',
    lane: 'ground',
    width: 78,
    height: 58,
    accentColor: '#64748B',
    secondaryColor: '#CBD5E1',
    minScore: 80,
    weight: 24,
  },
  {
    kind: 'big_bang',
    label: 'BIG BANG REWRITE',
    sublabel: 'TUTTO SUBITO',
    lane: 'ground',
    width: 64,
    height: 98,
    accentColor: '#F97316',
    secondaryColor: '#FED7AA',
    minScore: 220,
    weight: 18,
  },
  {
    kind: 'hype_ai',
    label: 'HYPE AI',
    sublabel: 'DRONE',
    lane: 'air',
    width: 84,
    height: 46,
    accentColor: '#00E6FF',
    secondaryColor: '#A5F3FC',
    minScore: 140,
    weight: 22,
  },
  {
    kind: 'cambiamo_tutto',
    label: 'CAMBIAMO TUTTO',
    sublabel: 'VENERDÌ SERA',
    lane: 'air',
    width: 112,
    height: 50,
    accentColor: '#C084FC',
    secondaryColor: '#F5D0FE',
    minScore: 260,
    weight: 20,
  },
];

export const SMORZA_COLLECTIBLES: Record<CollectibleKind, CollectibleBlueprint> = {
  poc: {
    kind: 'poc',
    label: 'PoC',
    points: 100,
    radius: 21,
    accentColor: '#00E6FF',
    glowColor: 'rgba(0, 230, 255, 0.5)',
  },
  un_passo: {
    kind: 'un_passo',
    label: 'UN PASSO',
    points: 150,
    radius: 23,
    accentColor: '#F5C451',
    glowColor: 'rgba(245, 196, 81, 0.55)',
  },
  ceo_bypass: {
    kind: 'ceo_bypass',
    label: 'CEO BYPASS',
    points: 300,
    radius: 26,
    accentColor: '#F6E29C',
    glowColor: 'rgba(246, 226, 156, 0.78)',
  },
};

export const SMORZA_GAMEOVER_QUOTES: SmorzaQuoteItem[] = [
  {
    id: 'go-01',
    tag: 'REALITY CHECK',
    text: "Te l'avevo detto che non erano cinque minuti.",
  },
  {
    id: 'go-02',
    tag: 'ARCHITETTURA',
    text: 'Mancavano le dipendenze, i test e tre settimane.',
  },
  {
    id: 'go-03',
    tag: 'METODO ANDREA',
    text: 'Un passo alla volta, non tutto insieme!',
  },
  {
    id: 'go-04',
    tag: 'PROTOCOLLO PoC',
    text: "Bello l'entusiasmo, ma qui serviva un PoC prima.",
  },
  {
    id: 'go-05',
    tag: 'BDSOUND LAB',
    text: "Antonio approva l'idea, la fisica un po' meno.",
  },
  {
    id: 'go-06',
    tag: 'STIME ONESTE',
    text: 'Bella intuizione! Adesso mettiamoci dentro anche i casi limite.',
  },
  {
    id: 'go-07',
    tag: 'PIEDI PER TERRA',
    text: 'Non è pessimismo, è che ho già visto questo film in produzione.',
  },
  {
    id: 'go-08',
    tag: 'SCOPE CREEP',
    text: 'Era partita come una piccola modifica, poi sono arrivati i requisiti a sorpresa.',
  },
  {
    id: 'go-09',
    tag: 'INCREMENTALE',
    text: 'Prima facciamo funzionare il primo mattone, poi costruiamo il grattacielo.',
  },
  {
    id: 'go-10',
    tag: 'SMORZA USEI',
    text: "Antonio sorride e mi chiama Smorza Usei, ma stavolta il muro c'era davvero!",
  },
  {
    id: 'go-11',
    tag: 'CALIBRAZIONE',
    text: "L'entusiasmo è il carburante giusto: basta solo dosarlo con i freni buoni.",
  },
  {
    id: 'go-12',
    tag: 'RELEASE DAY',
    text: 'Sulle slide volava benissimo; in pista serviva qualche test in più.',
  },
];

export const SMORZA_BYPASS_SUBTITLES: SmorzaQuoteItem[] = [
  {
    id: 'byp-01',
    tag: 'CEO OVERRIDE',
    text: 'Antonio dà luce verde: via ogni ostacolo per 6 secondi!',
  },
  {
    id: 'byp-02',
    tag: 'VISION MODE',
    text: 'Oggi vince la spinta creativa — sfonda tutto in oro!',
  },
  {
    id: 'byp-03',
    tag: 'FULL THROTTLE',
    text: 'Anche il nostro uccellino sorride: entusiasmo al 100%!',
  },
];
