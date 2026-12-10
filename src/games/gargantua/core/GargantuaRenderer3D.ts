import * as THREE from 'three';
import { AdaptiveQualityMonitor, type QualityProfile } from '../../../utils/adaptiveQuality';
import type { MissionId, SimState } from '../gargantuaSim';
import { SCENE_FACTORIES, type MannScene, type SlingshotScene } from '../scenes';
import { buildEnvironmentMap } from './environment';
import type { GargantuaScene, SceneContext } from './index';

/** Shared renderer: owns the WebGL context, quality tier, DPR cap and resize; delegates each mission to its scene. */
export class GargantuaRenderer3D {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly qualityMonitor: AdaptiveQualityMonitor;
  private readonly envRt: THREE.WebGLRenderTarget;
  private readonly ctx: SceneContext;
  private readonly scenes = new Map<MissionId, GargantuaScene>();
  private disposed = false;

  private width = 360;
  private height = 320;
  private lastDprCap = 0;

  constructor(canvas: HTMLCanvasElement, initialWidth: number, initialHeight: number) {
    this.qualityMonitor = new AdaptiveQualityMonitor();
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.envRt = buildEnvironmentMap(this.renderer);
    this.ctx = {
      renderer: this.renderer,
      envMap: this.envRt.texture,
      getProfile: () => this.qualityMonitor.getProfile(),
    };

    this.resize(initialWidth, initialHeight);
  }

  private getScene(mission: MissionId): GargantuaScene {
    let sc = this.scenes.get(mission);
    if (!sc) {
      sc = SCENE_FACTORIES[mission](this.ctx);
      sc.setAspect(this.width / this.height);
      this.scenes.set(mission, sc);
    }
    return sc;
  }

  public resize(width: number, height: number): void {
    if (this.disposed) return;
    const w = Math.max(240, Math.round(width));
    const h = Math.max(200, Math.round(height));
    const profile = this.qualityMonitor.getProfile();

    if (w === this.width && h === this.height && this.lastDprCap === profile.dprCap) {
      return;
    }
    this.width = w;
    this.height = h;
    this.lastDprCap = profile.dprCap;

    const dpr = Math.min(window.devicePixelRatio || 1, profile.dprCap);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);

    const aspect = w / h;
    for (const sc of this.scenes.values()) sc.setAspect(aspect);
  }

  public getQualityTier(): QualityProfile['tier'] {
    return this.qualityMonitor.getProfile().tier;
  }

  public aimMannFromNdc(ndcX: number, ndcY: number): { yaw: number; pitch: number } {
    return (this.getScene('mann') as MannScene).aimFromNdc(ndcX, ndcY);
  }

  public aimSlingshotFromNdc(
    ndcX: number,
    ndcY: number,
    sim: SimState,
  ): { angleDeg: number; power: number } | null {
    return (this.getScene('slingshot') as SlingshotScene).aimFromNdc(ndcX, ndcY, sim);
  }

  public render(sim: SimState, dtMs: number): void {
    if (this.disposed) return;

    const prevTier = this.qualityMonitor.getProfile().tier;
    const nextTier = this.qualityMonitor.sampleFrame(dtMs);
    if (prevTier !== nextTier) {
      this.resize(this.width, this.height);
    }

    const sc = this.getScene(sim.mission);
    sc.update(dtMs / 1000, sim);
    this.renderer.render(sc.scene, sc.camera);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const sc of this.scenes.values()) sc.dispose();
    this.scenes.clear();
    this.envRt.dispose();
    this.renderer.dispose();
  }
}
