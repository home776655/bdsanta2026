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
  },
  {
    id: 'miller',
    order: 1,
    title: 'Onda di Miller',
    tag: 'M2',
    blurb: 'Fuggi dall’onda gigante',
    accent: '#38BDF8',
    cover: 'assets/gargantua/miller_ocean.jpg',
  },
  {
    id: 'mann',
    order: 2,
    title: 'Ghiaccio di Mann',
    tag: 'M3',
    blurb: 'Spara ai blocchi di ghiaccio',
    accent: '#BAE6FD',
    cover: 'assets/gargantua/mann_ice.jpg',
  },
  {
    id: 'slingshot',
    order: 3,
    title: 'Fionda Gargantua',
    tag: 'M4',
    blurb: 'Lancia la sonda attorno al buco nero',
    accent: '#F6E29C',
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
