import * as THREE from 'three';
import type { PowerKind } from './powerups';

/*
 * Smorza Usei: extra scene dressing (sky, parallax skyline, light beams, speed lines, embers, shockwave
 * rings, power-up auras). Pure rendering: the game loop calls `update` once per frame.
 * Adaptive quality: `setTier` hides the expensive layers on slow devices.
 */

export type FxTier = 'high' | 'med' | 'low';

export interface FxFrame {
  dt: number;
  time: number;
  /** World speed in units/s (0 when paused). */
  speed: number;
  birdX: number;
  birdY: number;
  /** 0..1 beat envelope (decays after every beat). */
  beat: number;
  accent: THREE.Color;
  secondary: THREE.Color;
  /** Smoothed 0..1 blend per active power. */
  powers: Record<PowerKind, number>;
  motion: number;
}

export interface SceneFx {
  update(f: FxFrame): void;
  ring(x: number, y: number, z: number, hex: number, size?: number): void;
  setTier(t: FxTier): void;
  /** District sky: 5 gradient stops (top -> horizon), horizon glow colour, sun colour/height/size. */
  setSky(stops: THREE.Color[], horizon: THREE.Color, sun: THREE.Color, sunY: number, sunScale: number): void;
  dispose(): void;
}

function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.45)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function skyTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 256;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#02050b');
    grad.addColorStop(0.45, '#0a1124');
    grad.addColorStop(0.78, '#1b1740');
    grad.addColorStop(0.93, '#3a2358');
    grad.addColorStop(1, '#5a2f5e');
    g.fillStyle = grad;
    g.fillRect(0, 0, 8, 256);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const SKYLINE_COUNT = 34;

export function createSceneFx(scene: THREE.Scene, initialTier: FxTier): SceneFx {
  const root = new THREE.Group();
  scene.add(root);
  const glowTex = glowTexture();
  const skyTex = skyTexture();
  const tmp = new THREE.Object3D();
  const goldHot = new THREE.Color(0xfff2b0);
  const goldDrop = new THREE.Color(0xffd84a);
  let tier: FxTier = initialTier;
  let skyOverride = false;
  const skyCanvas = skyTex.image as HTMLCanvasElement;

  /* ---- sky + horizon glow ---- */
  const sky = new THREE.Mesh(
    new THREE.PlaneGeometry(330, 120),
    new THREE.MeshBasicMaterial({ map: skyTex, fog: false, depthWrite: false }),
  );
  sky.position.set(0, 34, -158);
  sky.renderOrder = -10;
  root.add(sky);

  const horizonMat = new THREE.SpriteMaterial({
    map: glowTex, color: 0xe879f9, transparent: true, opacity: 0.55,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  });
  const horizon = new THREE.Sprite(horizonMat);
  horizon.scale.set(150, 34, 1);
  horizon.position.set(0, 3, -150);
  root.add(horizon);

  const sunMat = new THREE.SpriteMaterial({
    map: glowTex, color: 0x00e6ff, transparent: true, opacity: 0.5,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  });
  const sun = new THREE.Sprite(sunMat);
  sun.scale.set(46, 46, 1);
  sun.position.set(0, 9, -148);
  root.add(sun);

  /* ---- parallax skyline: two layers of speaker-stack towers, instanced ---- */
  interface Layer { mesh: THREE.InstancedMesh; strips: THREE.InstancedMesh; z: number[]; x: number[]; w: number[]; h: number[]; d: number[]; mul: number; span: number }
  const layers: Layer[] = [];
  const towerGeo = new THREE.BoxGeometry(1, 1, 1);
  const stripGeo = new THREE.BoxGeometry(1, 1, 1);
  const makeLayer = (xMin: number, xMax: number, mul: number, hMax: number, shade: number): Layer => {
    const mesh = new THREE.InstancedMesh(towerGeo, new THREE.MeshBasicMaterial({ color: shade }), SKYLINE_COUNT);
    const stripMat = new THREE.MeshBasicMaterial({ color: 0x007a8a });
    const strips = new THREE.InstancedMesh(stripGeo, stripMat, SKYLINE_COUNT);
    const L: Layer = { mesh, strips, z: [], x: [], w: [], h: [], d: [], mul, span: 150 };
    for (let i = 0; i < SKYLINE_COUNT; i += 1) {
      const side = i % 2 === 0 ? -1 : 1;
      L.x.push(side * (xMin + Math.random() * (xMax - xMin)));
      L.z.push(-(i / SKYLINE_COUNT) * L.span - Math.random() * 3);
      L.w.push(3 + Math.random() * 6);
      L.h.push(6 + Math.random() * hMax);
      L.d.push(3 + Math.random() * 5);
    }
    mesh.frustumCulled = false;
    strips.frustumCulled = false;
    root.add(mesh, strips);
    layers.push(L);
    return L;
  };
  makeLayer(16, 30, 0.82, 16, 0x0c1424);
  makeLayer(34, 62, 0.5, 34, 0x0a101d);
  // the themed districts (districts.ts) replace the generic skyline
  layers.forEach((L) => { L.mesh.visible = false; L.strips.visible = false; });

  /* ---- sweeping light beams ---- */
  const beamGeo = new THREE.CylinderGeometry(0.1, 2.6, 34, 14, 1, true);
  beamGeo.translate(0, -17, 0);
  const beams: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i += 1) {
    const m = new THREE.Mesh(
      beamGeo,
      new THREE.MeshBasicMaterial({
        color: 0x00e6ff, transparent: true, opacity: 0.075, side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
      }),
    );
    const side = i % 2 === 0 ? -1 : 1;
    m.position.set(side * 9.5, 24, -26 - Math.floor(i / 2) * 34);
    root.add(m);
    beams.push(m);
  }

  /* ---- speed lines ---- */
  const LINES = 44;
  const linePos = new Float32Array(LINES * 6);
  const lineBase: Array<{ x: number; y: number; z: number; len: number }> = [];
  for (let i = 0; i < LINES; i += 1) {
    const edge = Math.random() < 0.7;
    lineBase.push({
      x: (Math.random() < 0.5 ? -1 : 1) * (edge ? 3 + Math.random() * 9 : Math.random() * 3),
      y: 0.4 + Math.random() * (edge ? 8 : 4),
      z: -Math.random() * 100,
      len: 0.6 + Math.random() * 0.9,
    });
  }
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
  const lineMat = new THREE.LineBasicMaterial({
    color: 0x9be8ff, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  });
  const lines = new THREE.LineSegments(lineGeo, lineMat);
  lines.frustumCulled = false;
  root.add(lines);

  /* ---- embers (parallax motes) ---- */
  const EMBERS = 70;
  const emberPos = new Float32Array(EMBERS * 3);
  for (let i = 0; i < EMBERS; i += 1) {
    emberPos[i * 3] = (Math.random() - 0.5) * 22;
    emberPos[i * 3 + 1] = 0.3 + Math.random() * 7;
    emberPos[i * 3 + 2] = -Math.random() * 80 + 6;
  }
  const emberGeo = new THREE.BufferGeometry();
  emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
  const emberMat = new THREE.PointsMaterial({
    map: glowTex, color: 0xf6e29c, size: 0.5, transparent: true, opacity: 0.8,
    blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
  });
  const embers = new THREE.Points(emberGeo, emberMat);
  embers.frustumCulled = false;
  root.add(embers);

  /* ---- shockwave rings (pool) ---- */
  interface Ring { mesh: THREE.Mesh; life: number; max: number; size: number }
  const rings: Ring[] = [];
  const ringGeo = new THREE.RingGeometry(0.82, 1, 40);
  for (let i = 0; i < 7; i += 1) {
    const mesh = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0, side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
      }),
    );
    mesh.visible = false;
    root.add(mesh);
    rings.push({ mesh, life: 0, max: 0.5, size: 3 });
  }

  /* ---- ground glow under the bird ---- */
  const underMat = new THREE.MeshBasicMaterial({
    map: glowTex, color: 0x00e6ff, transparent: true, opacity: 0.55,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  });
  const under = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 4.6), underMat);
  under.rotation.x = -Math.PI / 2;
  under.position.y = 0.05;
  root.add(under);

  /* ---- power-up auras around the bird ---- */
  const aura = new THREE.Group();
  root.add(aura);
  const addBasic = (c: number, o: number, side: THREE.Side = THREE.FrontSide) =>
    new THREE.MeshBasicMaterial({
      color: c, transparent: true, opacity: o, side, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    });

  // shield: faceted bubble + wire
  const shieldGroup = new THREE.Group();
  shieldGroup.add(new THREE.Mesh(new THREE.IcosahedronGeometry(1.2, 1), addBasic(0x38e8ff, 0.12, THREE.DoubleSide)));
  const shieldWire = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.22, 1),
    new THREE.MeshBasicMaterial({ color: 0x9ff3ff, wireframe: true, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
  );
  shieldGroup.add(shieldWire);
  shieldGroup.position.y = 1.1;
  aura.add(shieldGroup);

  // magnet: expanding rings (FIFO queue)
  const magnetRings: THREE.Mesh[] = [];
  const magnetGroup = new THREE.Group();
  for (let i = 0; i < 3; i += 1) {
    const m = new THREE.Mesh(new THREE.TorusGeometry(1, 0.025, 6, 40), addBasic(0x34f5a0, 0.7));
    m.rotation.x = Math.PI / 2;
    magnetRings.push(m);
    magnetGroup.add(m);
  }
  magnetGroup.position.y = 0.8;
  aura.add(magnetGroup);

  // lowpass: filter-slope discs that fall in size
  const lpGroup = new THREE.Group();
  const lpRings: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i += 1) {
    const m = new THREE.Mesh(new THREE.TorusGeometry(1.0 - i * 0.22, 0.04, 6, 36), addBasic(0xb37bff, 0.75));
    m.position.y = 0.55 + i * 0.55;
    m.rotation.x = Math.PI / 2;
    lpRings.push(m);
    lpGroup.add(m);
  }
  aura.add(lpGroup);

  // gain: spiky orange crown
  const gainGroup = new THREE.Group();
  const spikeGeo = new THREE.ConeGeometry(0.1, 0.8, 5);
  for (let i = 0; i < 9; i += 1) {
    const sp = new THREE.Mesh(spikeGeo, addBasic(0xff9f43, 0.85));
    const a = (i / 9) * Math.PI * 2;
    sp.position.set(Math.cos(a) * 0.95, 0, Math.sin(a) * 0.95);
    sp.rotation.set(Math.PI / 2 * Math.sin(a), 0, -Math.PI / 2 * Math.cos(a));
    gainGroup.add(sp);
  }
  gainGroup.position.y = 1.1;
  aura.add(gainGroup);

  // drop: golden ray fan behind the bird
  const dropGroup = new THREE.Group();
  const rayGeo = new THREE.PlaneGeometry(0.34, 7);
  rayGeo.translate(0, 3.5, 0);
  for (let i = 0; i < 9; i += 1) {
    const r = new THREE.Mesh(rayGeo, addBasic(0xffd84a, 0.22, THREE.DoubleSide));
    r.rotation.z = (i / 9) * Math.PI * 2;
    dropGroup.add(r);
  }
  dropGroup.position.set(0, 1.3, -1.2);
  aura.add(dropGroup);

  const applyTier = () => {
    const hi = tier === 'high';
    const med = tier !== 'low';
    beams.forEach((b) => { b.visible = med; });
    embers.visible = med;
    lines.visible = true;
    const n = hi ? LINES : tier === 'med' ? 26 : 14;
    lineGeo.setDrawRange(0, n * 2);
  };
  applyTier();

  const stripColor = new THREE.Color();

  return {
    ring(x, y, z, hex, size = 3) {
      const r = rings.find((q) => q.life <= 0) ?? rings[0];
      r.life = r.max = 0.5;
      r.size = size;
      r.mesh.visible = true;
      r.mesh.position.set(x, y, z);
      (r.mesh.material as THREE.MeshBasicMaterial).color.setHex(hex);
    },
    setSky(stops, horizon, sunC, sunY, sunScale) {
      skyOverride = true;
      const g = skyCanvas.getContext('2d');
      if (g) {
        const grad = g.createLinearGradient(0, 0, 0, 256);
        const at = [0, 0.45, 0.78, 0.93, 1];
        stops.forEach((c, i) => grad.addColorStop(at[i], `#${c.getHexString()}`));
        g.fillStyle = grad;
        g.fillRect(0, 0, 8, 256);
        skyTex.needsUpdate = true;
      }
      horizonMat.color.copy(horizon);
      sunMat.color.copy(sunC);
      sun.position.y = sunY;
      sun.scale.set(sunScale, sunScale, 1);
    },
    setTier(t) {
      if (t === tier) return;
      tier = t;
      applyTier();
    },
    update(f) {
      const { dt, time, speed, beat } = f;

      // sky tint follows the level accent
      if (!skyOverride) {
        horizonMat.color.lerp(f.secondary, Math.min(1, dt * 2));
        sunMat.color.lerp(f.accent, Math.min(1, dt * 2));
      }
      horizonMat.opacity = 0.42 + beat * 0.18;
      sunMat.opacity = 0.34 + beat * 0.14 + f.powers.drop * 0.3;
      stripColor.copy(f.accent).multiplyScalar(0.55);

      // skyline parallax
      for (let li = 0; li < layers.length; li += 1) {
        const L = layers[li];
        if (!L.mesh.visible) continue;
        for (let i = 0; i < SKYLINE_COUNT; i += 1) {
          L.z[i] += speed * dt * L.mul;
          if (L.z[i] > 12) L.z[i] -= L.span;
          // equaliser breathing
          const k = 0.86 + 0.14 * Math.sin(time * 2.2 + i * 1.3);
          const h = L.h[i] * k;
          tmp.position.set(L.x[i], h * 0.5 - 0.1, L.z[i]);
          tmp.scale.set(L.w[i], h, L.d[i]);
          tmp.updateMatrix();
          L.mesh.setMatrixAt(i, tmp.matrix);
          tmp.position.y = h + 0.12;
          tmp.scale.set(L.w[i] + 0.15, 0.24, L.d[i] + 0.15);
          tmp.updateMatrix();
          L.strips.setMatrixAt(i, tmp.matrix);
        }
        L.mesh.instanceMatrix.needsUpdate = true;
        L.strips.instanceMatrix.needsUpdate = true;
        (L.strips.material as THREE.MeshBasicMaterial).color.lerp(stripColor, Math.min(1, dt * 3));
      }

      // beams sweep
      if (beams[0].visible) {
        for (let i = 0; i < beams.length; i += 1) {
          const m = beams[i];
          const side = i % 2 === 0 ? -1 : 1;
          m.rotation.z = side * (0.5 + Math.sin(time * 0.9 + i * 1.7) * 0.32 * f.motion);
          m.rotation.x = Math.sin(time * 0.7 + i) * 0.25 * f.motion;
          const mat = m.material as THREE.MeshBasicMaterial;
          mat.color.lerp(i % 3 === 0 ? f.secondary : f.accent, Math.min(1, dt * 2));
          mat.opacity = 0.05 + beat * 0.07 + f.powers.drop * 0.08;
        }
      }

      // speed lines
      const boost = Math.min(1, Math.max(0, (speed - 20) / 30)) * 0.5 + f.powers.bypass * 0.4 + f.powers.gain * 0.15 + f.powers.drop * 0.3;
      lineMat.opacity = Math.min(0.85, (speed > 0 ? 0.12 : 0) + boost * 0.55) * (0.4 + 0.6 * f.motion);
      lineMat.color.lerp(f.powers.bypass > 0.3 ? goldHot : f.accent, Math.min(1, dt * 4));
      const lenK = 1 + speed * 0.1;
      for (let i = 0; i < LINES; i += 1) {
        const b = lineBase[i];
        b.z += speed * dt * 1.5;
        if (b.z > 10) b.z -= 110;
        const o = i * 6;
        linePos[o] = b.x; linePos[o + 1] = b.y; linePos[o + 2] = b.z;
        linePos[o + 3] = b.x; linePos[o + 4] = b.y; linePos[o + 5] = b.z - b.len * lenK;
      }
      lineGeo.attributes.position.needsUpdate = true;

      // embers drift past
      if (embers.visible) {
        for (let i = 0; i < EMBERS; i += 1) {
          emberPos[i * 3 + 2] += speed * dt * 0.55;
          emberPos[i * 3 + 1] += Math.sin(time * 1.3 + i) * dt * 0.15;
          if (emberPos[i * 3 + 2] > 8) emberPos[i * 3 + 2] -= 86;
        }
        emberGeo.attributes.position.needsUpdate = true;
        emberMat.color.lerp(f.powers.bypass > 0.3 ? goldHot : f.accent, Math.min(1, dt * 2));
      }

      // rings
      for (const r of rings) {
        if (r.life <= 0) continue;
        r.life -= dt;
        if (r.life <= 0) { r.mesh.visible = false; continue; }
        const t = 1 - r.life / r.max;
        r.mesh.scale.setScalar(0.3 + (1 - (1 - t) * (1 - t)) * r.size);
        (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.9;
        r.mesh.lookAt(0, r.mesh.position.y + 1.5, 20);
      }

      // under-glow and aura follow the bird
      under.position.x = f.birdX;
      underMat.color.lerp(f.powers.bypass > 0.3 || f.powers.drop > 0.3 ? goldDrop : f.accent, Math.min(1, dt * 5));
      underMat.opacity = 0.35 + beat * 0.18 + 0.15 * Math.max(0, 1 - f.birdY * 0.6);
      under.scale.setScalar(1 + f.birdY * 0.25);
      aura.position.set(f.birdX, f.birdY, 0);

      const p = f.powers;
      shieldGroup.visible = p.shield > 0.02;
      if (shieldGroup.visible) {
        shieldGroup.scale.setScalar(p.shield * (1 + Math.sin(time * 6) * 0.03 + beat * 0.04));
        shieldGroup.rotation.y = time * 0.9;
        shieldGroup.rotation.x = time * 0.5;
      }
      magnetGroup.visible = p.magnet > 0.02;
      if (magnetGroup.visible) {
        magnetRings.forEach((m, i) => {
          const ph = (time * 1.4 + i / 3) % 1;
          m.scale.setScalar((2.4 - ph * 1.7) * p.magnet);
          (m.material as THREE.MeshBasicMaterial).opacity = Math.sin(ph * Math.PI) * 0.8;
        });
      }
      lpGroup.visible = p.lowpass > 0.02;
      if (lpGroup.visible) {
        lpRings.forEach((m, i) => {
          m.rotation.z = time * (1.6 + i * 0.6);
          m.scale.setScalar(p.lowpass);
        });
        lpGroup.rotation.y = time * 0.8;
      }
      gainGroup.visible = p.gain > 0.02;
      if (gainGroup.visible) {
        gainGroup.rotation.y = time * 2.2;
        gainGroup.scale.setScalar(p.gain * (1 + beat * 0.18));
      }
      dropGroup.visible = p.drop > 0.02;
      if (dropGroup.visible) {
        dropGroup.rotation.z = time * 0.7;
        dropGroup.scale.setScalar(p.drop * (1 + beat * 0.12));
      }
    },
    dispose() {
      scene.remove(root);
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else if (mat) mat.dispose();
      });
      glowTex.dispose();
      skyTex.dispose();
    },
  };
}
