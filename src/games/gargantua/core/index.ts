/*
 * Gargantua 3D core and the scene interface.
 *
 * Layout:
 *   core/       shared 3D code: GargantuaRenderer3D (WebGL renderer, quality tier, DPR cap, resize, one
 *               canvas), blackHole.ts (shared black hole shader), starfield.ts, particles.ts, props.ts
 *               (Endurance station, Ranger), environment.ts (env map, lights, dispose helper).
 *   scenes/     ONE file per mission (docking, miller, mann, slingshot) that exports `createXScene(ctx)`.
 *               A scene file only imports from core/ and from gargantuaSim.ts (types and state).
 *   missions/   per-mission gameplay logic (the sim update of each mission, no 3D code).
 *
 * Scene interface (GargantuaScene), built by `createXScene(ctx: SceneContext)`:
 *   scene, camera     THREE.Scene and PerspectiveCamera owned by the scene (the core renders them)
 *   setAspect(a)      called by the core on create and on every resize (update camera.aspect)
 *   update(dt, sim)   once per frame BEFORE the render: move the camera and meshes from the SimState;
 *                     dt in seconds (sim.time is the clock for animation); quality via ctx.getProfile()
 *   dispose()         free geometries and materials (the core disposes the renderer and the env map)
 *   aimFromNdc?(...)  optional input hook: pointer in NDC (-1..1) to game values; Mann returns
 *                     {yaw, pitch}, Slingshot returns {angleDeg, power} | null (see the scene file)
 * SceneContext: { renderer, envMap (PMREM texture to use as scene.environment), getProfile() }.
 * The core creates a scene lazily the first time its mission is rendered and disposes all on dispose().
 */
import type * as THREE from 'three';
import type { QualityProfile } from '../../../utils/adaptiveQuality';
import type { SimState } from '../gargantuaSim';

export interface SceneContext {
  renderer: THREE.WebGLRenderer;
  envMap: THREE.Texture;
  getProfile(): QualityProfile;
}

export interface GargantuaScene {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  setAspect(aspect: number): void;
  update(dt: number, sim: SimState): void;
  dispose(): void;
}

export { GargantuaRenderer3D } from './GargantuaRenderer3D';
