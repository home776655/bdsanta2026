/* First-person Ranger cockpit for the docking mission. Built in "view units": the group sits 1 unit in front of
   the camera and is scaled by tan(fov/2), so local y in [-1, 1] is the full screen height and x in [-A, A] the width
   (A = aspect). Dashboard, pillars, MFD screens, switches, warning lights, yoke, glass and the HUD reticle. */
import * as THREE from 'three';
import type { QualityProfile } from '../../../../utils/adaptiveQuality';
import {
  drawScope, drawSpin, drawStatus, glassTexture, makeCanvas, panelTextures, reticleTexture, type ScopeData,
} from './textures';

export interface CockpitState {
  time: number;
  rpm: number;
  targetRpm: number;
  rpmTol: number;
  rpmOk: boolean;
  distOk: boolean;
  distTol: number;
  alignX: number;
  alignY: number;
  lock: number;
  locked: boolean;
  distM: number;
  gForce: number;
  hull: number;
  rcsL: boolean;
  rcsR: boolean;
  rcsPitch: number;
  rumble: number;
  reticleHex: number;
}

interface Lamp {
  mat: THREE.MeshStandardMaterial;
  glow: THREE.Sprite;
}

export class Cockpit {
  public readonly group = new THREE.Group();
  public readonly textures: THREE.Texture[] = [];
  private readonly rig = new THREE.Group();
  private readonly anchors = {
    dash: new THREE.Group(), pillarL: new THREE.Mesh(), pillarR: new THREE.Mesh(),
  };
  private readonly dashBody: THREE.Mesh;
  private readonly hood: THREE.Mesh;
  private readonly brow: THREE.Mesh;
  private readonly mfds: Array<{ mesh: THREE.Mesh; bezel: THREE.Mesh; c: HTMLCanvasElement; g: CanvasRenderingContext2D; tex: THREE.CanvasTexture }> = [];
  private readonly lamps: Lamp[] = [];
  private readonly switchTips: THREE.Mesh[] = [];
  private readonly grips: THREE.Group[] = [];
  private readonly glass: THREE.Mesh;
  private readonly reticle: THREE.Mesh;
  private readonly reticleMat: THREE.MeshBasicMaterial;
  private readonly rcsGlow: THREE.Sprite[] = [];
  private readonly lightA: THREE.PointLight;
  private readonly lightB: THREE.PointLight;
  private readonly trail: Array<[number, number]> = [];
  private acc = 0;
  private trailAcc = 0;
  private aspect = 1;
  private readonly period: number;

  constructor(tier: QualityProfile['tier'], glowTex: THREE.Texture) {
    this.period = tier === 'high' ? 1 / 24 : 1 / 12;
    const hi = tier === 'high';
    const metal = panelTextures(hi ? 512 : 256, '#2a313b', 21, 6);
    const trim = panelTextures(hi ? 256 : 128, '#424c5a', 5, 4);
    this.textures.push(metal.map, metal.rough, trim.map, trim.rough);
    metal.map.repeat.set(3, 1);
    metal.rough.repeat.set(3, 1);
    const metalMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, map: metal.map, roughnessMap: metal.rough, roughness: 1, metalness: 0.7, envMapIntensity: 0.9,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, map: trim.map, roughnessMap: trim.rough, roughness: 1, metalness: 0.8,
    });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x15181d, roughness: 0.85, metalness: 0.1 });
    const amber = new THREE.MeshStandardMaterial({ color: 0x331f00, emissive: 0xffa31a, emissiveIntensity: 1.5, roughness: 0.4 });

    // ----- dashboard
    this.dashBody = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), metalMat);
    this.hood = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), trimMat);
    this.brow = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), metalMat);
    this.group.add(this.dashBody, this.hood, this.brow);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1, 0.012, 0.02), amber);
    this.group.add(stripe);
    this.stripe = stripe;

    // brow indicator strip
    const browLit = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0x38d6ff, emissiveIntensity: 1.4 });
    const browLit2 = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffa31a, emissiveIntensity: 1.4 });
    for (let i = 0; i < 9; i += 1) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.018, 0.02), i % 3 === 1 ? browLit2 : browLit);
      this.browLights.push(b);
      this.group.add(b);
    }

    // ----- pillars
    const pillarGeo = new THREE.BoxGeometry(1, 1, 1);
    this.anchors.pillarL = new THREE.Mesh(pillarGeo, trimMat);
    this.anchors.pillarR = new THREE.Mesh(pillarGeo, trimMat);
    this.group.add(this.anchors.pillarL, this.anchors.pillarR);
    const pipeGeo = new THREE.CylinderGeometry(0.012, 0.012, 1, 6);
    this.pipeL = new THREE.Mesh(pipeGeo, rubber);
    this.pipeR = new THREE.Mesh(pipeGeo, rubber);
    this.group.add(this.pipeL, this.pipeR);

    // ----- MFD screens
    const titles = ['spin', 'scope', 'status'];
    for (let i = 0; i < 3; i += 1) {
      const { c, g } = makeCanvas(256, 256);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      this.textures.push(tex);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
      const bezel = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), rubber);
      this.group.add(bezel, mesh);
      this.mfds.push({ mesh, bezel, c, g, tex });
      void titles[i];
    }

    // ----- warning lamps (RPM, ALIGN, LOCK, HULL, RCS L, RCS R) with bloom sprites
    const lampGeo = new THREE.CylinderGeometry(0.022, 0.026, 0.02, 12);
    for (let i = 0; i < 6; i += 1) {
      const mat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0x000000, emissiveIntensity: 0, roughness: 0.3 });
      const m = new THREE.Mesh(lampGeo, mat);
      m.rotation.x = Math.PI / 2;
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      glow.scale.setScalar(0.16);
      this.group.add(m, glow);
      this.lamps.push({ mat, glow });
      this.lampMeshes.push(m);
    }

    // ----- toggle switches
    const baseGeo = new THREE.CylinderGeometry(0.022, 0.026, 0.02, 10);
    const leverGeo = new THREE.CylinderGeometry(0.006, 0.008, 0.06, 6);
    const tipGeo = new THREE.SphereGeometry(0.011, 8, 6);
    const nSw = hi ? 9 : 7;
    for (let i = 0; i < nSw; i += 1) {
      const b = new THREE.Mesh(baseGeo, trimMat);
      b.rotation.x = Math.PI / 2;
      const lv = new THREE.Mesh(leverGeo, trimMat);
      lv.rotation.x = 0.5 * (i % 2 ? 1 : -1);
      const tip = new THREE.Mesh(tipGeo, new THREE.MeshStandardMaterial({
        color: 0x222222, emissive: i % 3 === 0 ? 0xff7a1a : 0x22d3ee, emissiveIntensity: 1.2,
      }));
      const sw = new THREE.Group();
      sw.add(b, lv, tip);
      lv.position.set(0, 0.03, 0.015);
      tip.position.set(0, 0.062 * Math.cos(lv.rotation.x), 0.015 + 0.03 * Math.sin(lv.rotation.x));
      this.switchGroups.push(sw);
      this.group.add(sw);
      this.switchTips.push(tip);
    }

    // ----- yoke grips
    for (let i = 0; i < 2; i += 1) {
      const g = new THREE.Group();
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.26, 12), trimMat);
      col.position.y = 0.12;
      const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.13, 4, 10), rubber);
      grip.position.y = 0.3;
      grip.rotation.z = i === 0 ? 0.25 : -0.25;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.008, 6, 14), amber);
      ring.position.y = 0.36;
      ring.rotation.x = Math.PI / 2;
      const btn = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), new THREE.MeshStandardMaterial({ color: 0x3a0a0a, emissive: 0xff2a2a, emissiveIntensity: 1.0 }));
      btn.position.set(0, 0.34, 0.04);
      g.add(col, grip, ring, btn);
      this.grips.push(g);
      this.group.add(g);
    }

    // ----- glass + HUD reticle
    const gt = glassTexture();
    this.textures.push(gt);
    this.glass = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: gt, transparent: true, depthWrite: false, toneMapped: false }),
    );
    this.glass.renderOrder = 10;
    this.group.add(this.glass);
    const rt = reticleTexture();
    this.textures.push(rt);
    this.reticleMat = new THREE.MeshBasicMaterial({
      map: rt, color: 0x00e6ff, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending,
    });
    this.reticle = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.62), this.reticleMat);
    this.reticle.renderOrder = 11;
    this.group.add(this.reticle);

    // RCS flash glows at the window edges
    for (let i = 0; i < 2; i += 1) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, color: 0x66f0ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      sp.scale.set(0.9, 1.3, 1);
      sp.renderOrder = 12;
      this.group.add(sp);
      this.rcsGlow.push(sp);
    }

    // soft interior lights (screens cyan from below, amber from the brow)
    this.lightA = new THREE.PointLight(0x38d6ff, 0.9, 3.5, 1.6);
    this.lightB = new THREE.PointLight(0xffa24a, 0.55, 3.5, 1.6);
    this.group.add(this.lightA, this.lightB);
  }

  private readonly stripe: THREE.Mesh;
  private readonly pipeL: THREE.Mesh;
  private readonly pipeR: THREE.Mesh;
  private readonly lampMeshes: THREE.Mesh[] = [];
  private readonly switchGroups: THREE.Group[] = [];
  private readonly browLights: THREE.Mesh[] = [];

  /** Re-lay the cockpit out for a new aspect ratio. fov is the vertical FOV in degrees. */
  public layout(aspect: number, fovDeg: number): void {
    this.aspect = aspect;
    const A = aspect;
    const s = Math.tan((fovDeg * Math.PI) / 360);
    this.group.position.set(0, 0, -1);
    this.group.scale.setScalar(s);
    const portrait = A < 1.1;
    const W = A * 2 + 0.6;

    this.dashBody.scale.set(W, 0.95, 0.34);
    this.dashBody.position.set(0, -0.40 - 0.475, -0.12);
    this.hood.scale.set(W, 0.07, 0.30);
    this.hood.position.set(0, -0.385, 0.02);
    this.hood.rotation.x = -0.12;
    (this.stripe as THREE.Mesh).scale.set(W * 0.96, 1, 1);
    this.stripe.position.set(0, -0.352, 0.17);
    this.brow.scale.set(W, 0.20, 0.30);
    this.brow.position.set(0, 1.0, -0.03);
    this.brow.rotation.x = 0.1;

    this.browLights.forEach((b, i) => b.position.set((i - 4) * Math.min(0.2, A * 0.19), 0.9, 0.13));

    // pillars: bottom just outside the screen, top leaning inward
    const topX = A * (portrait ? 0.95 : 0.74);
    const botX = A * 1.12;
    for (const sign of [-1, 1]) {
      const p = sign < 0 ? this.anchors.pillarL : this.anchors.pillarR;
      const pipe = sign < 0 ? this.pipeL : this.pipeR;
      const x0 = sign * botX;
      const y0 = -0.45;
      const x1 = sign * topX;
      const y1 = 1.02;
      const len = Math.hypot(x1 - x0, y1 - y0);
      const ang = Math.atan2(x1 - x0, y1 - y0);
      p.scale.set(portrait ? 0.2 : 0.3, len, 0.2);
      p.position.set((x0 + x1) / 2, (y0 + y1) / 2, 0.0);
      p.rotation.set(0, 0, -ang);
      pipe.scale.set(1, len, 1);
      const off = -sign * (portrait ? 0.085 : 0.12);
      pipe.position.set((x0 + x1) / 2 + off * Math.cos(ang), (y0 + y1) / 2 - off * Math.sin(ang) * 0, 0.09);
      pipe.rotation.set(0, 0, -ang);
    }

    // MFDs
    const size = Math.min(0.42, (2 * A - 0.12) / 3 - 0.03);
    const gap = size + 0.03;
    const my = -0.605;
    this.mfds.forEach((m, i) => {
      const x = (i - 1) * gap;
      m.mesh.scale.set(size, size * 0.96, 1);
      m.mesh.position.set(x, my, 0.075);
      m.mesh.rotation.x = -0.16;
      m.bezel.scale.set(size + 0.03, size * 0.96 + 0.03, 0.04);
      m.bezel.position.set(x, my, 0.045);
      m.bezel.rotation.x = -0.16;
    });

    // lamps row above the dash edge, switches below the MFDs
    const lampSpan = Math.min(A * 1.7, 1.5);
    this.lampMeshes.forEach((m, i) => {
      const x = (i - 2.5) * (lampSpan / 6);
      const sp = this.lamps[i]?.glow;
      m.position.set(x, -0.835, 0.09);
      if (sp) sp.position.set(x, -0.835, 0.12);
    });
    const nSw = this.switchGroups.length;
    const swSpan = Math.min(A * 1.8, 1.55);
    this.switchGroups.forEach((sw, i) => {
      sw.position.set((i - (nSw - 1) / 2) * (swSpan / nSw), -0.925, 0.07);
    });

    // yoke grips (bottom corners of the dash)
    const gx = Math.min(A * 0.62, 0.9);
    this.grips.forEach((g, i) => {
      g.position.set(i === 0 ? -gx : gx, -1.06, 0.2);
      g.scale.setScalar(1.15);
    });

    // glass + reticle (port sits at NDC y = +REST_Y thanks to the camera pitch offset)
    this.glass.scale.set(A * 2.2, 2.2, 1);
    this.glass.position.set(0, 0, -0.25);
    const rs = Math.min(1, A * 1.3);
    this.reticle.scale.setScalar(rs);
    this.reticle.position.set(0, REST_Y, -0.2);
    this.rcsGlow[0]?.position.set(-A * 0.98, 0.1, -0.1);
    this.rcsGlow[1]?.position.set(A * 0.98, 0.1, -0.1);
    this.lightA.position.set(0, -0.55, 0.45);
    this.lightB.position.set(0, 0.7, 0.4);
  }

  public update(dt: number, st: CockpitState): void {
    const t = st.time;
    this.reticleMat.color.setHex(st.reticleHex);

    // rattle: the cockpit shakes a little against the camera under g-load
    const r = st.rumble;
    this.rig.position.set(0, 0, 0);
    this.group.rotation.set(
      Math.sin(t * 61) * r * 0.006 + st.rcsPitch * 0.01,
      Math.cos(t * 53) * r * 0.006,
      Math.sin(t * 37) * r * 0.004,
    );

    // lamps
    const blink = (Math.floor(t * 4) & 1) === 0;
    const set = (i: number, hex: number, on: boolean): void => {
      const l = this.lamps[i];
      if (!l) return;
      l.mat.emissive.setHex(on ? hex : 0x000000);
      l.mat.emissiveIntensity = on ? 2.2 : 0;
      const gm = l.glow.material as THREE.SpriteMaterial;
      gm.color.setHex(hex);
      gm.opacity = on ? 0.85 : 0;
    };
    set(0, st.rpmOk ? 0x22e08a : 0xffa31a, true);
    set(1, st.distOk ? 0x22e08a : 0xffa31a, true);
    set(2, 0x22e08a, st.locked || (st.lock > 0.3 && blink));
    set(3, 0xff2a3a, st.hull <= 1 ? blink : st.hull < 3);
    set(4, 0x38d6ff, st.rcsL);
    set(5, 0x38d6ff, st.rcsR);

    this.switchTips.forEach((tip, i) => {
      const m = tip.material as THREE.MeshStandardMaterial;
      m.emissiveIntensity = 0.6 + 0.7 * (0.5 + 0.5 * Math.sin(t * (1.3 + i * 0.37) + i));
    });

    // yoke follows the RCS inputs
    const yaw = (st.rcsR ? 1 : 0) - (st.rcsL ? 1 : 0);
    this.grips.forEach((g, i) => {
      g.rotation.z = -yaw * 0.28 + (i === 0 ? 0.05 : -0.05);
      g.rotation.x = -st.rcsPitch * 0.3;
    });

    const flash = (on: boolean, k: number): number => (on ? 0.5 + 0.35 * Math.sin(t * 40 + k) : 0);
    const gl = this.rcsGlow[0]?.material as THREE.SpriteMaterial | undefined;
    const gr = this.rcsGlow[1]?.material as THREE.SpriteMaterial | undefined;
    if (gl) gl.opacity = flash(st.rcsL, 0);
    if (gr) gr.opacity = flash(st.rcsR, 1.7);
    this.lightA.intensity = 0.8 + 0.1 * Math.sin(t * 3);

    // trail of the port position for the scope
    this.trailAcc += dt;
    if (this.trailAcc > 0.1) {
      this.trailAcc = 0;
      this.trail.push([-st.alignX, -st.alignY]);
      if (this.trail.length > 8) this.trail.shift();
    }

    // MFD redraws (throttled)
    this.acc += dt;
    if (this.acc < this.period) return;
    this.acc = 0;
    const m0 = this.mfds[0];
    const m1 = this.mfds[1];
    const m2 = this.mfds[2];
    if (m0) {
      m0.g.clearRect(0, 0, 256, 256);
      drawSpin(m0.g, { rpm: st.rpm, target: st.targetRpm, tol: st.rpmTol, ok: st.rpmOk, t });
      m0.tex.needsUpdate = true;
    }
    if (m1) {
      const d: ScopeData = {
        px: -st.alignX, py: -st.alignY, tol: st.distTol, ok: st.distOk, locked: st.locked,
        off: Math.hypot(st.alignX, st.alignY), trail: this.trail, t,
      };
      drawScope(m1.g, d);
      m1.tex.needsUpdate = true;
    }
    if (m2) {
      drawStatus(m2.g, { lock: st.lock, dist: st.distM, gf: st.gForce, hull: st.hull, locked: st.locked, t });
      m2.tex.needsUpdate = true;
    }
  }

  public getAspect(): number {
    return this.aspect;
  }

  public dispose(): void {
    for (const t of this.textures) t.dispose();
  }
}

/** NDC y of the docking port at rest (camera pitched so the port sits above the dashboard). */
export const REST_Y = 0.26;
