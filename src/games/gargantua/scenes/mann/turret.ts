import * as THREE from 'three';

/* Dorsal twin-barrel laser turret: pedestal, yoke, breech, two barrels with recoil, cooling fins, heat glow,
 * muzzle flash. Pivot at (0, 1.38, 0.1) like the sim expects; barrels point to -z, pitch about x. */

function glowTexture(kind: 'soft' | 'star'): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  if (!g) return null;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  if (kind === 'star') {
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.fillRect(30, 0, 4, 64);
    g.fillRect(0, 30, 64, 4);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface TurretRig {
  readonly root: THREE.Group;
  readonly yaw: THREE.Group;
  readonly pitch: THREE.Group;
  setAim(yaw: number, pitch: number): void;
  /** Call every frame; `shot` is true on the frame a bolt is fired. */
  update(dt: number, shot: boolean, flashNorm: number, coil: number, overdrive: boolean, aiming: boolean): void;
  dispose(): void;
}

export function createTurret(): TurretRig {
  const disposables: Array<{ dispose(): void }> = [];
  const track = <T extends { dispose(): void }>(d: T): T => {
    disposables.push(d);
    return d;
  };

  const root = new THREE.Group();
  const metal = track(new THREE.MeshStandardMaterial({ color: 0x1b2430, metalness: 0.85, roughness: 0.38 }));
  const metalLight = track(new THREE.MeshStandardMaterial({ color: 0x4b5a6b, metalness: 0.9, roughness: 0.26 }));
  const gun = track(new THREE.MeshStandardMaterial({ color: 0x8ea0b3, metalness: 0.95, roughness: 0.22 }));
  const coilMat = track(new THREE.MeshStandardMaterial({
    color: 0x0a1822, emissive: 0x00e6ff, emissiveIntensity: 0.9, metalness: 0.4, roughness: 0.4,
  }));
  const heatMat = track(new THREE.MeshBasicMaterial({
    color: 0xff5a14, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
  }));

  const add = <G extends THREE.BufferGeometry>(parent: THREE.Object3D, g: G, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh => {
    const mesh = new THREE.Mesh(track(g), m);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };

  // static base
  add(root, new THREE.CylinderGeometry(0.62, 0.78, 0.2, 20), metal, 0, 1.08, 0.1);
  add(root, new THREE.CylinderGeometry(0.5, 0.58, 0.16, 20), metalLight, 0, 1.22, 0.1);
  const ring = add(root, new THREE.TorusGeometry(0.55, 0.025, 8, 28), coilMat, 0, 1.3, 0.1);
  ring.rotation.x = Math.PI / 2;

  const yaw = new THREE.Group();
  yaw.position.set(0, 1.38, 0.1);
  root.add(yaw);
  // yoke: two side cheeks with trunnions
  for (const sx of [-1, 1]) {
    add(yaw, new THREE.BoxGeometry(0.1, 0.5, 0.62), metal, sx * 0.5, 0.12, 0.02);
    const tr = add(yaw, new THREE.CylinderGeometry(0.09, 0.09, 0.14, 12), metalLight, sx * 0.55, 0.1, 0);
    tr.rotation.z = Math.PI / 2;
  }
  add(yaw, new THREE.BoxGeometry(1.1, 0.12, 0.7), metal, 0, -0.1, 0.02);

  const pitch = new THREE.Group();
  yaw.add(pitch);
  add(pitch, new THREE.BoxGeometry(0.78, 0.38, 0.8), metalLight, 0, 0, 0.12);
  add(pitch, new THREE.BoxGeometry(0.6, 0.2, 0.5), metal, 0, 0.26, 0.2); // top cover
  add(pitch, new THREE.BoxGeometry(0.26, 0.3, 0.3), metal, 0.52, -0.04, 0.4); // ammo / capacitor box
  add(pitch, new THREE.BoxGeometry(0.26, 0.3, 0.3), metal, -0.52, -0.04, 0.4);
  add(pitch, new THREE.BoxGeometry(0.62, 0.22, 0.14), coilMat, 0, 0.0, -0.3); // glowing coil band

  interface Barrel { group: THREE.Group; recoil: number; flashT: number; flash: THREE.Sprite | null; glow: THREE.Mesh }
  const barrels: Barrel[] = [];
  const softTex = glowTexture('soft');
  const starTex = glowTexture('star');
  if (softTex) disposables.push(softTex);
  if (starTex) disposables.push(starTex);
  const barrelGeo = track(new THREE.CylinderGeometry(0.07, 0.085, 1.25, 12));
  barrelGeo.rotateX(Math.PI / 2);
  const finGeo = track(new THREE.CylinderGeometry(0.125, 0.125, 0.035, 14));
  finGeo.rotateX(Math.PI / 2);
  const brakeGeo = track(new THREE.CylinderGeometry(0.11, 0.095, 0.2, 12));
  brakeGeo.rotateX(Math.PI / 2);
  const sleeveGeo = track(new THREE.CylinderGeometry(0.115, 0.115, 0.34, 12));
  sleeveGeo.rotateX(Math.PI / 2);
  const glowGeo = track(new THREE.CylinderGeometry(0.1, 0.12, 1.05, 12, 1, true));
  glowGeo.rotateX(Math.PI / 2);
  const coilGeo = track(new THREE.CylinderGeometry(0.095, 0.095, 0.05, 12));
  coilGeo.rotateX(Math.PI / 2);
  const flashMat = softTex
    ? track(new THREE.SpriteMaterial({ map: starTex ?? softTex, color: 0x66f0ff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }))
    : null;

  for (const sx of [-1, 1]) {
    const g = new THREE.Group();
    g.position.set(sx * 0.24, 0.03, 0);
    pitch.add(g);
    add(g, sleeveGeo, metal, 0, 0, -0.38); // fixed-looking sleeve moves with the barrel for a simple read
    add(g, barrelGeo, gun, 0, 0, -0.95);
    for (let k = 0; k < 5; k += 1) add(g, finGeo, metalLight, 0, 0, -0.58 - k * 0.13);
    for (let k = 0; k < 3; k += 1) add(g, coilGeo, coilMat, 0, 0, -1.0 - k * 0.14);
    add(g, brakeGeo, metal, 0, 0, -1.6);
    const glow = add(g, glowGeo, heatMat, 0, 0, -1.0);
    let flash: THREE.Sprite | null = null;
    if (flashMat) {
      flash = new THREE.Sprite(flashMat.clone());
      track(flash.material as THREE.Material);
      flash.position.set(0, 0, -1.78);
      flash.scale.setScalar(0.001);
      g.add(flash);
    }
    barrels.push({ group: g, recoil: 0, flashT: 0, flash, glow });
  }

  // aiming laser sight with a soft end spot
  const rayMat = track(new THREE.MeshBasicMaterial({
    color: 0x00e6ff, transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  const rayGeo = track(new THREE.CylinderGeometry(0.012, 0.03, 18, 6, 1, true));
  rayGeo.rotateX(Math.PI / 2);
  rayGeo.translate(0, 0, -10.5);
  const ray = new THREE.Mesh(rayGeo, rayMat);
  pitch.add(ray);

  const light = new THREE.PointLight(0x00e6ff, 0, 14);
  light.position.set(0, 0.1, -1.9);
  pitch.add(light);

  let heat = 0;
  let side = 0;
  let kick = 0;

  return {
    root,
    yaw,
    pitch,
    setAim(y, p) {
      yaw.rotation.y = -y;
      pitch.rotation.x = p;
    },
    update(dt, shot, flashNorm, coil, overdrive, aiming) {
      if (shot) {
        const b = barrels[side % barrels.length];
        if (b) { b.recoil = overdrive ? 0.2 : 0.3; b.flashT = 1; }
        side += 1;
        heat = Math.min(1, heat + (overdrive ? 0.08 : 0.12));
        kick = 1;
      }
      heat = Math.max(0, heat - dt * 0.35);
      kick = Math.max(0, kick - dt * 6);
      const hex = overdrive ? 0xf6e29c : 0x00e6ff;
      coilMat.emissive.setHex(hex);
      coilMat.emissiveIntensity = 0.7 + coil * 1.8 + heat * 0.8;
      rayMat.color.setHex(hex);
      ray.visible = aiming;
      heatMat.opacity = Math.pow(heat, 1.3) * 0.75;
      heatMat.color.setHex(heat > 0.55 ? 0xff7a1a : 0xff4a10);
      light.color.setHex(overdrive ? 0xffe2a0 : 0x66f0ff);
      light.intensity = flashNorm * 9;
      for (const b of barrels) {
        b.recoil = Math.max(0, b.recoil - dt * 1.6);
        // spring-like return: fast kick, smooth settle
        b.flashT = Math.max(0, b.flashT - dt * 13);
        b.group.position.z = b.recoil * 0.85;
        if (b.flash) {
          const f = b.flashT;
          const s = f * (overdrive ? 1.9 : 1.4) * (0.85 + 0.3 * Math.random());
          b.flash.scale.setScalar(Math.max(0.001, s));
          (b.flash.material as THREE.SpriteMaterial).color.setHex(overdrive ? 0xffe9a8 : 0x7af2ff);
          (b.flash.material as THREE.SpriteMaterial).rotation = Math.random() * 3;
        }
      }
      root.position.y = -kick * 0.012;
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
