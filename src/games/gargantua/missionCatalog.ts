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
  /** "Fisica vera" card: what is real / what does not add up (hedged numbers). */
  physicsTrue: string;
  physicsFalse: string;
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
    physicsTrue: 'Una stazione che ruota crea gravità artificiale, a = ω²·r: allinearsi al giro prima di agganciare è la manovra giusta.',
    physicsFalse: 'A circa 68 giri/min (≈7 rad/s) anche a 1,5 m dall’asse si sentono ≈7-8 g, sull’anello (raggio ~30 m) ben oltre 100 g. Cooper sverrebbe prima di “No time for caution”.',
  },
  {
    id: 'miller',
    order: 1,
    title: 'Onda di Miller',
    tag: 'M2',
    blurb: 'Fuggi dall’onda gigante',
    accent: '#38BDF8',
    physicsTrue: 'Vicino a un buco nero Kerr velocissimo il tempo rallenta: 1 ora = 7 anni è possibile in principio (numeri di Thorne), e le maree alzano onde enormi.',
    physicsFalse: 'Luce e radiazione in caduta sarebbero blueshiftate ~60.000 volte (pianeta fritto), e risalire richiederebbe un Δv di una frazione notevole di c, non un Ranger.',
    cover: 'assets/gargantua/miller_ocean.jpg',
  },
  {
    id: 'mann',
    order: 2,
    title: 'Ghiaccio di Mann',
    tag: 'M3',
    blurb: 'Spara ai blocchi di ghiaccio',
    accent: '#BAE6FD',
    physicsTrue: 'Un pianeta di ghiaccio illuminato solo dal disco di accrescimento è plausibile, e un’atmosfera di ammoniaca/ghiaccio può essere ostile.',
    physicsFalse: 'Le “nuvole solide congelate”: il ghiaccio è ~750 volte più denso dell’aria, lastre così non galleggiano. Lo stesso Thorne le definì una forzatura.',
    cover: 'assets/gargantua/mann_ice.jpg',
  },
  {
    id: 'slingshot',
    order: 3,
    title: 'Fionda Gargantua',
    tag: 'M4',
    blurb: 'Lancia la sonda attorno al buco nero',
    accent: '#F6E29C',
    physicsTrue: 'Il buco nero del film è vero ray-tracing (Thorne + Double Negative, paper scientifico): disco lensato e anello di fotoni corretti. La fionda costa tempo: Cooper perde decenni.',
    physicsFalse: 'Nolan ha tolto il Doppler per estetica: il disco vero è più luminoso e blu dal lato che si avvicina, fioco e rosso dall’altro. Qui c’è: Andrea insisterebbe.',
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
