/* Endurance station for the docking scene (improved copy of core/props.ts: textured hull, port, guide lights). */
import * as THREE from 'three';
import type { QualityProfile } from '../../../../utils/adaptiveQuality';
import { panelTextures, solarTexture } from './textures';

export interface DockStation {
  root: THREE.Group;
  portAccent: THREE.MeshStandardMaterial;
  guideLights: THREE.Mesh[];
  guideGlows: THREE.Sprite[];
  windowGlows: THREE.Sprite[];
  textures: THREE.Texture[];
  update(time: number, locked: boolean, ready: boolean): void;
}

export function createDockStation(tier: QualityProfile['tier'], glowTex: THREE.Texture): DockStation {
  const root = new THREE.Group();
  const textures: THREE.Texture[] = [];
  const hi = tier === 'high';
  const lo = tier === 'low';
  const seg = lo ? 10 : hi ? 24 : 16;

  const hullT = panelTextures(hi ? 512 : 256, '#cfd6df', 3, 8);
  const darkT = panelTextures(hi ? 256 : 128, '#3a4350', 9, 4);
  textures.push(hullT.map, hullT.rough, darkT.map, darkT.rough);
  const solar = solarTexture();
  textures.push(solar);

  const hull = new THREE.MeshStandardMaterial({
    color: 0xffffff, map: hullT.map, roughnessMap: hullT.rough, roughness: 1, metalness: 0.5, envMapIntensity: 1.2,
  });
  const dark = new THREE.MeshStandardMaterial({
    color: 0xffffff, map: darkT.map, roughnessMap: darkT.rough, roughness: 1, metalness: 0.75,
  });
  const gold = new THREE.MeshStandardMaterial({ color: 0xd4af37, roughness: 0.3, metalness: 0.9 });
  const windowMat = new THREE.MeshStandardMaterial({
    color: 0x3b2a10, emissive: 0xffc46b, emissiveIntensity: 1.6, roughness: 0.2,
  });
  const panelMat = new THREE.MeshStandardMaterial({
    map: solar, roughness: 0.28, metalness: 0.6, emissive: 0x0a1a40, emissiveIntensity: 0.5, side: THREE.DoubleSide,
  });
  const portAccent = new THREE.MeshStandardMaterial({
    color: 0x00e6ff, emissive: 0x00e6ff, emissiveIntensity: 0.9, roughness: 0.25, metalness: 0.6,
  });
  const cavity = new THREE.MeshStandardMaterial({ color: 0x05070b, roughness: 0.9, metalness: 0.2, side: THREE.BackSide });

  // Ring of 12 modules (capsules along the tangent) + structural torus.
  const ringR = 5.6;
  root.add(new THREE.Mesh(new THREE.TorusGeometry(ringR, 0.16, 8, lo ? 32 : 64), dark));
  const modGeo = new THREE.CapsuleGeometry(0.46, 1.5, 4, seg);
  const stripGeo = new THREE.BoxGeometry(0.16, 1.4, 0.06);
  const windowGlows: THREE.Sprite[] = [];
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * Math.PI * 2;
    const g = new THREE.Group();
    g.position.set(Math.cos(a) * ringR, Math.sin(a) * ringR, 0);
    g.rotation.z = a;
    const m = new THREE.Mesh(modGeo, i % 3 === 0 ? dark : hull);
    m.scale.set(1, 1, 1.15);
    m.rotation.x = 0;
    g.add(m);
    const w = new THREE.Mesh(stripGeo, windowMat);
    w.position.set(0, 0, 0.55);
    g.add(w);
    if (i % 3 === 0) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.18, seg), gold);
      band.position.set(0, 0.5, 0);
      g.add(band);
    }
    root.add(g);
    if (!lo && i % 2 === 0) {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: glowTex, color: 0xffc46b, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      sp.scale.setScalar(1.6);
      sp.position.set(Math.cos(a) * ringR, Math.sin(a) * ringR, 0.7);
      root.add(sp);
      windowGlows.push(sp);
    }
  }

  // Spokes
  const spokeGeo = new THREE.BoxGeometry(0.3, 4.0, 0.34);
  for (let s = 0; s < 6; s += 1) {
    const a = (s / 6) * Math.PI * 2 + 0.26;
    const sp = new THREE.Mesh(spokeGeo, dark);
    sp.position.set(Math.cos(a) * 2.9, Math.sin(a) * 2.9, 0);
    sp.rotation.z = a + Math.PI / 2;
    root.add(sp);
  }
  // Solar wings on the ring
  if (!lo) {
    for (let s = 0; s < 4; s += 1) {
      const a = (s / 4) * Math.PI * 2 + Math.PI / 4;
      const wing = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 1.6), panelMat);
      wing.position.set(Math.cos(a) * (ringR + 2.1), Math.sin(a) * (ringR + 2.1), -0.2);
      wing.rotation.z = a;
      root.add(wing);
    }
  }

  // Hub: body + docking port
  const hubBody = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.7, 1.6, seg * 2), hull);
  hubBody.rotation.x = Math.PI / 2;
  root.add(hubBody);
  const portRim = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.13, 10, seg * 2), gold);
  portRim.position.z = 0.82;
  root.add(portRim);
  const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.75, 0.9, seg * 2, 1, true), cavity);
  inner.rotation.x = Math.PI / 2;
  inner.position.z = 0.45;
  root.add(inner);
  const plate = new THREE.Mesh(new THREE.CircleGeometry(0.76, seg * 2), new THREE.MeshBasicMaterial({ color: 0x03060a }));
  plate.position.z = 0.02;
  root.add(plate);
  const accentRing = new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.05, 8, seg * 2), portAccent);
  accentRing.position.z = 0.8;
  root.add(accentRing);
  // outer decor ring on the hub face
  const outerFace = new THREE.Mesh(new THREE.RingGeometry(1.25, 1.62, seg * 2), dark);
  outerFace.position.z = 0.805;
  root.add(outerFace);

  // Guide lights (blinking sequence) + alignment cross markers
  const guideLights: THREE.Mesh[] = [];
  const guideGlows: THREE.Sprite[] = [];
  const lightGeo = new THREE.SphereGeometry(0.075, 8, 6);
  const nL = lo ? 8 : 12;
  for (let i = 0; i < nL; i += 1) {
    const a = (i / nL) * Math.PI * 2;
    const m = new THREE.Mesh(
      lightGeo,
      new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0x00e6ff, emissiveIntensity: 1.2 }),
    );
    m.position.set(Math.cos(a) * 1.44, Math.sin(a) * 1.44, 0.85);
    root.add(m);
    guideLights.push(m);
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTex, color: 0x00e6ff, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    sp.scale.setScalar(0.6);
    sp.position.copy(m.position);
    root.add(sp);
    guideGlows.push(sp);
  }
  const barGeo = new THREE.BoxGeometry(0.1, 0.5, 0.05);
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 2;
    const b = new THREE.Mesh(barGeo, portAccent);
    b.position.set(Math.cos(a) * 1.9, Math.sin(a) * 1.9, 0.82);
    b.rotation.z = a + Math.PI / 2;
    root.add(b);
  }
  // Hub antenna mast behind
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3.2, 6), dark);
  mast.rotation.x = Math.PI / 2;
  mast.position.z = -1.8;
  root.add(mast);

  const tmp = new THREE.Color();
  return {
    root, portAccent, guideLights, guideGlows, windowGlows, textures,
    update(time, locked, ready) {
      const base = locked ? 0x22e08a : ready ? 0xffd25a : 0x00e6ff;
      portAccent.color.setHex(base);
      portAccent.emissive.setHex(base);
      portAccent.emissiveIntensity = locked ? 1.6 : 0.9;
      const n = guideLights.length;
      for (let i = 0; i < n; i += 1) {
        const ph = ((time * 1.6 - i / n) % 1 + 1) % 1;
        const k = locked ? 1 : 0.15 + 0.85 * Math.pow(1 - ph, 3);
        const l = guideLights[i];
        const gl = guideGlows[i];
        if (!l || !gl) continue;
        const mat = l.material as THREE.MeshStandardMaterial;
        mat.emissive.setHex(base);
        mat.emissiveIntensity = 0.3 + k * 2.4;
        tmp.setHex(base);
        (gl.material as THREE.SpriteMaterial).color.copy(tmp);
        (gl.material as THREE.SpriteMaterial).opacity = 0.15 + k * 0.75;
      }
    },
  };
}
