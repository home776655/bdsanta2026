export interface SmorzaQuoteItem {
  id: string;
  text: string;
  tag: string;
}

export type ObstacleCategory = 'low' | 'high' | 'tall';

export type ObstacleKind =
  | 'five_min'
  | 'deadline_ieri'
  | 'hype_ai'
  | 'slide_infinite'
  | 'cambiamo_tutto'
  | 'zero_req'
  | 'big_bang';

export interface ObstacleBlueprint {
  kind: ObstacleKind;
  category: ObstacleCategory;
  label: string;
  sublabel: string;
  accentColor: string;
  secondaryColor: string;
  minLevel: number;
  weight: number;
}

export type CollectibleKind = 'poc' | 'un_passo' | 'ceo_bypass';

export interface CollectibleBlueprint {
  kind: CollectibleKind;
  label: string;
  points: number;
  accentColor: string;
  glowColor: string;
}

export interface SmorzaLevelConfig {
  level: number;
  name: string;
  shortName: string;
  bannerSubtitle: string;
  startDistance: number;
  nextDistance: number | null;
  baseSpeed: number;
  maxSpeed: number;
  spawnIntervalSec: number;
  scoreMultiplier: number;
  bypassChance: number;
  doubleLaneChance: number;
  accentHex: string;
  secondaryHex: string;
  fogHex: number;
  isOverdrive: boolean;
}

export const SMORZA_BEST_STORAGE_KEY = 'andrea-dsp-smorza-best';

export const CEO_BYPASS_DURATION_SEC = 6;
export const CEO_BYPASS_BANNER_TEXT = 'Antonio CEO Bypass! Entusiasmo libero!';
export const CEO_BYPASS_SMASH_POINTS = 250;

export const SMORZA_LEVELS: readonly SmorzaLevelConfig[] = [
  {
    level: 1,
    name: 'Morning Standup',
    shortName: 'Standup',
    bannerSubtitle: 'Riscaldamento: salta le stime da "5 minuti!"',
    startDistance: 0,
    nextDistance: 600,
    baseSpeed: 22,
    maxSpeed: 26,
    spawnIntervalSec: 1.32,
    scoreMultiplier: 1.0,
    bypassChance: 0.06,
    doubleLaneChance: 0.22,
    accentHex: '#00E6FF',
    secondaryHex: '#F5C451',
    fogHex: 0x070d17,
    isOverdrive: false,
  },
  {
    level: 2,
    name: 'Sprint Planning',
    shortName: 'Planning',
    bannerSubtitle: 'Arrivano i laser Hype AI (scivola!) e i muri Zero Requisiti!',
    startDistance: 600,
    nextDistance: 1300,
    baseSpeed: 26,
    maxSpeed: 31,
    spawnIntervalSec: 1.14,
    scoreMultiplier: 1.2,
    bypassChance: 0.08,
    doubleLaneChance: 0.42,
    accentHex: '#E879F9',
    secondaryHex: '#00E6FF',
    fogHex: 0x0a0d1c,
    isOverdrive: false,
  },
  {
    level: 3,
    name: 'Management Meeting',
    shortName: 'Meeting',
    bannerSubtitle: 'Ritmo serrato, doppie corsie e combo attive!',
    startDistance: 1300,
    nextDistance: 2200,
    baseSpeed: 31,
    maxSpeed: 36,
    spawnIntervalSec: 0.98,
    scoreMultiplier: 1.4,
    bypassChance: 0.1,
    doubleLaneChance: 0.58,
    accentHex: '#F59E0B',
    secondaryHex: '#C084FC',
    fogHex: 0x100e1b,
    isOverdrive: false,
  },
  {
    level: 4,
    name: 'Architectural Review',
    shortName: 'Arch Review',
    bannerSubtitle: 'Sequenze rapide Big Bang Rewrite — più CEO Bypass in pista!',
    startDistance: 2200,
    nextDistance: 3300,
    baseSpeed: 36,
    maxSpeed: 42,
    spawnIntervalSec: 0.86,
    scoreMultiplier: 1.65,
    bypassChance: 0.14,
    doubleLaneChance: 0.72,
    accentHex: '#F97316',
    secondaryHex: '#22D3EE',
    fogHex: 0x140d18,
    isOverdrive: false,
  },
  {
    level: 5,
    name: 'Release Friday (Overdrive)',
    shortName: 'Overdrive',
    bannerSubtitle: 'Velocità massima · Moltiplicatore 2× · Corsa infinita in oro!',
    startDistance: 3300,
    nextDistance: null,
    baseSpeed: 42,
    maxSpeed: 51,
    spawnIntervalSec: 0.76,
    scoreMultiplier: 2.0,
    bypassChance: 0.16,
    doubleLaneChance: 0.8,
    accentHex: '#F6E29C',
    secondaryHex: '#F59E0B',
    fogHex: 0x15110b,
    isOverdrive: true,
  },
];

export function getLevelForDistance(distanceMeters: number): SmorzaLevelConfig {
  for (let i = SMORZA_LEVELS.length - 1; i >= 0; i -= 1) {
    if (distanceMeters >= SMORZA_LEVELS[i].startDistance) {
      return SMORZA_LEVELS[i];
    }
  }
  return SMORZA_LEVELS[0];
}

export const SMORZA_OBSTACLE_BLUEPRINTS: readonly ObstacleBlueprint[] = [
  {
    kind: 'five_min',
    category: 'low',
    label: '5 MINUTI!',
    sublabel: 'SALTA SOPRA',
    accentColor: '#F59E0B',
    secondaryColor: '#FDE68A',
    minLevel: 1,
    weight: 32,
  },
  {
    kind: 'deadline_ieri',
    category: 'low',
    label: 'DEADLINE IERI',
    sublabel: 'SALTA SOPRA',
    accentColor: '#FB923C',
    secondaryColor: '#FED7AA',
    minLevel: 1,
    weight: 26,
  },
  {
    kind: 'hype_ai',
    category: 'high',
    label: 'HYPE AI',
    sublabel: 'SCIVOLA SOTTO',
    accentColor: '#E879F9',
    secondaryColor: '#00E6FF',
    minLevel: 2,
    weight: 28,
  },
  {
    kind: 'slide_infinite',
    category: 'high',
    label: 'SLIDE INFINITE',
    sublabel: 'SCIVOLA SOTTO',
    accentColor: '#00E6FF',
    secondaryColor: '#E879F9',
    minLevel: 2,
    weight: 24,
  },
  {
    kind: 'cambiamo_tutto',
    category: 'high',
    label: 'CAMBIAMO TUTTO',
    sublabel: 'SCIVOLA SOTTO',
    accentColor: '#C084FC',
    secondaryColor: '#F5D0FE',
    minLevel: 3,
    weight: 24,
  },
  {
    kind: 'zero_req',
    category: 'tall',
    label: 'ZERO REQUISITI',
    sublabel: 'CAMBIA CORSIA',
    accentColor: '#EF4444',
    secondaryColor: '#FCA5A5',
    minLevel: 2,
    weight: 26,
  },
  {
    kind: 'big_bang',
    category: 'tall',
    label: 'BIG BANG REWRITE',
    sublabel: 'CAMBIA CORSIA',
    accentColor: '#F97316',
    secondaryColor: '#EF4444',
    minLevel: 4,
    weight: 28,
  },
];

export const SMORZA_COLLECTIBLES: Record<CollectibleKind, CollectibleBlueprint> = {
  poc: {
    kind: 'poc',
    label: 'PoC',
    points: 100,
    accentColor: '#00E6FF',
    glowColor: 'rgba(0, 230, 255, 0.5)',
  },
  un_passo: {
    kind: 'un_passo',
    label: 'UN PASSO',
    points: 150,
    accentColor: '#F5C451',
    glowColor: 'rgba(245, 196, 81, 0.55)',
  },
  ceo_bypass: {
    kind: 'ceo_bypass',
    label: 'CEO BYPASS',
    points: 300,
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
