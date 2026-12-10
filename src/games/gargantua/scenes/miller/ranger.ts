import * as THREE from 'three';

export interface RangerRig {
  root: THREE.Group;
  leftFlame: THREE.Mesh;
  rightFlame: THREE.Mesh;
  stageOneGroup: THREE.Group;
  /** extra glow sprites pulsing with the thrust (nav lights, landing lights, engine cores) */
  glows: THREE.Sprite[];
  coreMats: THREE.MeshBasicMaterial[];
}

let glowTex: THREE.CanvasTexture | null = null;
export function getGlowTexture(): THREE.CanvasTexture {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  if (g) {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.25, 'rgba(255,255,255,0.5)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
  }
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

/** Hull plating: grey ceramic panels, panel lines, rivets, a gold band and a dark stripe. Deterministic. */
function createHullTexture(): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  if (g) {
    g.fillStyle = '#c4cacf';
    g.fillRect(0, 0, size, size);
    const cols = 8;
    const rows = 10;
    for (let r = 0; r < rows; r += 1) {
      for (let q = 0; q < cols; q += 1) {
        const l = 176 + Math.floor(rnd() * 44);
        g.fillStyle = `rgb(${l},${l + 3},${l + 6})`;
        g.fillRect((q * size) / cols + 2, (r * size) / rows + 2, size / cols - 4, size / rows - 4);
      }
    }
    g.strokeStyle = 'rgba(30,40,52,0.75)';
    g.lineWidth = 2;
    for (let r = 0; r <= rows; r += 1) {
      g.beginPath();
      g.moveTo(0, (r * size) / rows);
      g.lineTo(size, (r * size) / rows);
      g.stroke();
    }
    for (let q = 0; q <= cols; q += 1) {
      g.beginPath();
      g.moveTo((q * size) / cols, 0);
      g.lineTo((q * size) / cols, size);
      g.stroke();
    }
    g.fillStyle = 'rgba(40,50,62,0.7)';
    for (let r = 0; r < rows; r += 1) {
      for (let q = 0; q < cols; q += 1) {
        for (let k = 0; k < 3; k += 1) {
          g.fillRect((q * size) / cols + 6 + k * 8, (r * size) / rows + 6, 2, 2);
        }
      }
    }
    g.fillStyle = 'rgba(212,175,55,0.9)';
    g.fillRect(0, size * 0.3, size, 14);
    g.fillStyle = 'rgba(20,28,40,0.85)';
    g.fillRect(0, size * 0.62, size, 34);
    // scorch and streaks
    for (let k = 0; k < 40; k += 1) {
      g.fillStyle = `rgba(30,35,40,${0.04 + rnd() * 0.07})`;
      g.fillRect(rnd() * size, rnd() * size, 2 + rnd() * 3, 20 + rnd() * 80);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function glowSprite(color: number, scale: number, opacity = 0.9): THREE.Sprite {
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: getGlowTexture(),
      color,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    }),
  );
  s.scale.setScalar(scale);
  return s;
}

/**
 * Detailed Ranger: lofted fuselage with plated hull, delta wings, twin tail, canopy, nacelles with bells and glowing
 * cores, nav and landing lights, detachable Stage-1 pod. Nose toward -Z, engines toward +Z.
 */
export function createDetailedRanger(): RangerRig {
  const root = new THREE.Group();
  const hullTex = createHullTexture();
  const hullMat = new THREE.MeshStandardMaterial({ map: hullTex, roughness: 0.42, metalness: 0.45 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x131a24, roughness: 0.7, metalness: 0.5 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x8a97a6, roughness: 0.3, metalness: 0.85 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xd4af37, roughness: 0.25, metalness: 0.9 });

  // Fuselage
  const prof: THREE.Vector2[] = [
    [0.0, -1.7],
    [0.5, -1.7],
    [0.6, -1.3],
    [0.64, -0.5],
    [0.58, 0.4],
    [0.42, 1.15],
    [0.24, 1.65],
    [0.09, 1.95],
    [0.0, 2.02],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const fuse = new THREE.LatheGeometry(prof, 28);
  fuse.rotateX(-Math.PI * 0.5);
  fuse.scale(1.05, 0.55, 1);
  root.add(new THREE.Mesh(fuse, hullMat));

  // Dark heat-shield belly
  const belly = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.1, 2.9), darkMat);
  belly.position.set(0, -0.28, 0.0);
  root.add(belly);

  // Delta wings with trim
  const ws = new THREE.Shape();
  ws.moveTo(0, -0.9);
  ws.lineTo(2.0, 0.85);
  ws.lineTo(2.0, 1.28);
  ws.lineTo(0.55, 1.4);
  ws.lineTo(-0.55, 1.4);
  ws.lineTo(-2.0, 1.28);
  ws.lineTo(-2.0, 0.85);
  ws.closePath();
  const wing = new THREE.ExtrudeGeometry(ws, {
    depth: 0.06,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.03,
    bevelSegments: 1,
  });
  wing.rotateX(Math.PI * 0.5);
  wing.translate(0, -0.1, 0);
  const wuv = wing.attributes['uv'];
  if (wuv) {
    for (let i = 0; i < wuv.count; i += 1) wuv.setXY(i, wuv.getX(i) * 0.3, wuv.getY(i) * 0.3);
  }
  root.add(new THREE.Mesh(wing, hullMat));
  for (const sx of [-1, 1]) {
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 0.55), goldMat);
    edge.position.set(sx * 2.0, -0.09, 1.06);
    root.add(edge);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshBasicMaterial({ color: sx < 0 ? 0xff3030 : 0x30ff60 }));
    tip.position.set(sx * 2.02, -0.09, 1.1);
    root.add(tip);
  }

  // Twin tail fins
  for (const sx of [-1, 1]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.62, 0.6), hullMat);
    fin.position.set(sx * 0.5, 0.42, 1.05);
    fin.rotation.z = -sx * 0.32;
    root.add(fin);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.06, 0.62), darkMat);
    cap.position.set(sx * 0.62, 0.72, 1.05);
    cap.rotation.z = -sx * 0.32;
    root.add(cap);
  }

  // Cockpit canopy
  const canopy = new THREE.Mesh(
    new THREE.SphereGeometry(0.5, 20, 12),
    new THREE.MeshPhysicalMaterial({
      color: 0x06141f,
      emissive: 0x0a4a66,
      emissiveIntensity: 0.55,
      roughness: 0.05,
      metalness: 0.4,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
    }),
  );
  canopy.scale.set(0.62, 0.34, 1.05);
  canopy.position.set(0, 0.17, -0.95);
  root.add(canopy);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 1.0), metalMat);
  frame.position.set(0, 0.34, -0.95);
  root.add(frame);

  // Engine nacelles, bells, glowing cores, flames
  const glows: THREE.Sprite[] = [];
  const coreMats: THREE.MeshBasicMaterial[] = [];
  const nacelleGeo = new THREE.CylinderGeometry(0.24, 0.27, 1.0, 16);
  nacelleGeo.rotateX(Math.PI * 0.5);
  const bellGeo = new THREE.CylinderGeometry(0.3, 0.22, 0.3, 16, 1, true);
  bellGeo.rotateX(Math.PI * 0.5);
  const flameOuterGeo = new THREE.ConeGeometry(0.24, 1.5, 14);
  flameOuterGeo.rotateX(Math.PI * 0.5);
  flameOuterGeo.translate(0, 0, 0.74);
  const flameCoreGeo = new THREE.ConeGeometry(0.11, 0.95, 10);
  flameCoreGeo.rotateX(Math.PI * 0.5);
  flameCoreGeo.translate(0, 0, 0.48);
  const flames: THREE.Mesh[] = [];
  for (const sx of [-1, 1]) {
    const x = sx * 0.55;
    const nac = new THREE.Mesh(nacelleGeo, hullMat);
    nac.position.set(x, -0.02, 1.0);
    root.add(nac);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.255, 0.025, 6, 16), goldMat);
    ring.position.set(x, -0.02, 0.8);
    root.add(ring);
    const bell = new THREE.Mesh(bellGeo, new THREE.MeshStandardMaterial({ color: 0x1b222d, roughness: 0.5, metalness: 0.8, side: THREE.DoubleSide }));
    bell.position.set(x, -0.02, 1.62);
    root.add(bell);
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
    coreMats.push(coreMat);
    const core = new THREE.Mesh(new THREE.CircleGeometry(0.2, 14), coreMat);
    core.position.set(x, -0.02, 1.7);
    root.add(core);
    const flameMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false });
    const flame = new THREE.Mesh(flameOuterGeo, flameMat);
    flame.position.set(x, -0.02, 1.72);
    root.add(flame);
    const inner = new THREE.Mesh(
      flameCoreGeo,
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    flame.add(inner);
    flames.push(flame);
    const halo = glowSprite(0x7cd8ff, 0.9, 0.6);
    halo.position.set(x, -0.02, 1.8);
    root.add(halo);
    glows.push(halo);
  }

  // Landing lights under the nose, and a soft beam toward the water
  for (const sx of [-1, 1]) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: 0xfff3c8 }));
    lamp.position.set(sx * 0.28, -0.2, -1.3);
    root.add(lamp);
    const lg = glowSprite(0xfff0c0, 0.7, 0.8);
    lg.position.copy(lamp.position);
    root.add(lg);
    const beam = new THREE.Mesh(
      new THREE.ConeGeometry(0.9, 4.5, 14, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xfff0c0, transparent: true, opacity: 0.045, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    beam.position.set(sx * 0.28, -2.4, -1.5);
    root.add(beam);
  }
  for (const sx of [-1, 1]) {
    const nav = glowSprite(sx < 0 ? 0xff3030 : 0x30ff60, 0.55, 0.9);
    nav.position.set(sx * 2.02, -0.09, 1.1);
    root.add(nav);
  }

  // Stage-1 booster pod under the belly
  const stageOneGroup = new THREE.Group();
  const tankGeo = new THREE.CylinderGeometry(0.28, 0.3, 1.9, 16);
  tankGeo.rotateX(Math.PI * 0.5);
  const tank = new THREE.Mesh(tankGeo, metalMat);
  const bandGeo = new THREE.CylinderGeometry(0.31, 0.31, 0.16, 16);
  bandGeo.rotateX(Math.PI * 0.5);
  const b1 = new THREE.Mesh(bandGeo, goldMat);
  b1.position.z = -0.4;
  const b2 = new THREE.Mesh(bandGeo, goldMat);
  b2.position.z = 0.45;
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), metalMat);
  cap.rotation.x = -Math.PI * 0.5;
  cap.position.z = -0.95;
  stageOneGroup.add(tank, b1, b2, cap);
  stageOneGroup.position.set(0, -0.5, 0.2);
  root.add(stageOneGroup);

  return {
    root,
    leftFlame: flames[0] as THREE.Mesh,
    rightFlame: flames[1] as THREE.Mesh,
    stageOneGroup,
    glows,
    coreMats,
  };
}

/** Extra textures that a plain disposeObject3D does not free. */
export function disposeRangerTextures(root: THREE.Object3D): void {
  root.traverse((n) => {
    if (n instanceof THREE.Mesh) {
      const m = n.material;
      const list = Array.isArray(m) ? m : [m];
      for (const mm of list) {
        const map = (mm as THREE.MeshStandardMaterial).map;
        if (map && map !== glowTex) map.dispose();
      }
    }
  });
}
