import type { MissionId } from '../gargantuaSim';
import type { GargantuaScene, SceneContext } from '../core';
import { createDockingScene } from './docking';
import { createMannScene } from './mann';
import { createMillerScene } from './miller';
import { createSlingshotScene } from './slingshot';

export type { MannScene } from './mann';
export type { SlingshotScene } from './slingshot';

export const SCENE_FACTORIES: Record<MissionId, (ctx: SceneContext) => GargantuaScene> = {
  docking: createDockingScene,
  miller: createMillerScene,
  mann: createMannScene,
  slingshot: createSlingshotScene,
};
