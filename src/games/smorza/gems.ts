import * as THREE from 'three';
import type { CollectibleKind } from '../../data/smorzaData';

/*
 * Smorza Usei: faceted gems. The colour follows the value: PoC (100) sapphire, UN PASSO (150) rose,
 * CEO BYPASS (300) gold. Each gem is a cut stone (lathe, flat shading) with an inner glow core, a soft halo and
 * two twinkling sparkle stars. `animateGem` spins/bobs it; `GemBurst` is the pickup sparkle pool.
 */

export interface GemStyle {
  hex: number;
  glow: number;
  segments: number;
  size: number;
}

export const GEM_STYLES: Record<CollectibleKind, GemStyle> = {
  poc: { hex: 0x3d8bff, glow: 0x9fd0ff, segments: 8, size: 1 },
  un_passo: { hex: 0xff4f9a, glow: 0xffb3d6, segments: 6, size: 1.12 },
  ceo_bypass: { hex: 0xffc83a, glow: 0xfff3b0, segments: 10, size: 1.5 },
};

let starTex: THREE.CanvasTexture | null = null;
let glowTex: THREE.CanvasTexture | null = null;
const spriteMats = new Map<string, THREE.SpriteMaterial>();

function starTexture(): THREE.CanvasTexture {
  if (starTex) return starTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  if (g) {
    g.translate(32, 32);
    const grad = g.createRadialGradient(0, 0, 0, 0, 0, 30);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
      const r = i % 2 === 0 ? 31 : 3.2;
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.closePath();
    g.fill();
  }
  starTex = new THREE.CanvasTexture(c);
  starTex.colorSpace = THREE.SRGBColorSpace;
  return starTex;
}

function softGlowTexture(): THREE.CanvasTexture {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.4, 'rgba(255,255,255,0.3)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  }
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

function spriteMat(kind: 'star' | 'glow', hex: number): THREE.SpriteMaterial {
  const key = `${kind}:${hex}`;
  let m = spriteMats.get(key);
  if (!m) {
    m = new THREE.SpriteMaterial({
      map: kind === 'star' ? starTexture() : softGlowTexture(),
      color: hex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    });
    spriteMats.set(key, m);
  }
  return m;
}

/** Brilliant-cut profile (bottom tip -> girdle -> crown -> table). */
function cutGeometry(segments: number, tall: boolean): THREE.LatheGeometry {
  const t = tall ? 1.25 : 1;
  const pts = [
    new THREE.Vector2(0.001, -0.36 * t),
    new THREE.Vector2(0.33, 0.02),
    new THREE.Vector2(0.35, 0.07),
    new THREE.Vector2(0.27, 0.17),
    new THREE.Vector2(0.17, 0.25),
    new THREE.Vector2(0.001, 0.25),
  ];
  const geo = new THREE.LatheGeometry(pts, segments);
  return geo;
}

export function createGem(kind: CollectibleKind): THREE.Group {
  const st = GEM_STYLES[kind];
  const group = new THREE.Group();
  const spin = new THREE.Group();
  group.add(spin);

  const stone = new THREE.Mesh(
    cutGeometry(st.segments, kind === 'un_passo'),
    new THREE.MeshPhysicalMaterial({
      color: st.hex,
      emissive: st.hex,
      emissiveIntensity: 0.6,
      roughness: 0.08,
      metalness: 0.1,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
      flatShading: true,
      transparent: true,
      opacity: 0.93,
      side: THREE.DoubleSide,
    }),
  );
  spin.add(stone);

  // inner glow core
  const core = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.17, 0),
    new THREE.MeshBasicMaterial({ color: st.glow, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  core.position.y = -0.02;
  spin.add(core);

  // bright table edge (thin ring) catches the light
  const edge = new THREE.Mesh(
    new THREE.TorusGeometry(0.17, 0.012, 4, st.segments),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }),
  );
  edge.rotation.x = Math.PI / 2;
  edge.position.y = 0.25;
  spin.add(edge);

  group.scale.setScalar(st.size * 1.25);

  const halo = new THREE.Sprite(spriteMat('glow', st.hex));
  halo.scale.setScalar(1.9);
  halo.name = 'halo';
  group.add(halo);

  const s1 = new THREE.Sprite(spriteMat('star', 0xffffff));
  const s2 = new THREE.Sprite(spriteMat('star', st.glow));
  s1.name = 'spark1';
  s2.name = 'spark2';
  s1.position.set(0.22, 0.24, 0.3);
  s2.position.set(-0.26, -0.05, 0.3);
  group.add(s1, s2);

  if (kind === 'ceo_bypass') {
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.36, 4.6, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xf6e29c, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    beam.position.y = 1.5;
    group.add(beam);
  }
  group.userData.gemKind = kind;
  return group;
}

/** Spin, tilt and twinkle (called every frame while the gem is on screen). */
export function animateGem(group: THREE.Group, time: number, phase: number, dt: number): void {
  const spin = group.children[0];
  spin.rotation.y += dt * 2.6;
  spin.rotation.z = Math.sin(time * 1.8 + phase) * 0.16;
  const s1 = group.getObjectByName('spark1');
  const s2 = group.getObjectByName('spark2');
  const halo = group.getObjectByName('halo');
  if (s1) {
    const k = Math.max(0, Math.sin(time * 5.2 + phase * 2));
    s1.scale.setScalar(0.12 + k * k * 0.5);
  }
  if (s2) {
    const k = Math.max(0, Math.sin(time * 4.3 + phase * 3 + 2));
    s2.scale.setScalar(0.1 + k * k * 0.42);
  }
  if (halo) halo.scale.setScalar(1.8 + Math.sin(time * 3 + phase) * 0.18);
}

/** Pickup burst: star sprites flying outwards and fading (pool, no allocation at pickup). */
export class GemBurst {
  private readonly pool: Array<{ s: THREE.Sprite; vx: number; vy: number; vz: number; life: number; max: number; size: number }> = [];
  private readonly root = new THREE.Group();

  constructor(scene: THREE.Scene, size = 48) {
    scene.add(this.root);
    for (let i = 0; i < size; i += 1) {
      const m = new THREE.SpriteMaterial({
        map: starTexture(), color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      });
      const s = new THREE.Sprite(m);
      s.visible = false;
      this.root.add(s);
      this.pool.push({ s, vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 0.4 });
    }
  }

  burst(x: number, y: number, z: number, hex: number, count: number): void {
    const white = new THREE.Color(0xffffff);
    let n = 0;
    for (const p of this.pool) {
      if (p.life > 0) continue;
      const a = Math.random() * Math.PI * 2;
      const sp = 2.2 + Math.random() * 3.4;
      p.vx = Math.cos(a) * sp;
      p.vy = Math.sin(a) * sp * 0.9 + 1.2;
      p.vz = (Math.random() - 0.3) * 2.2;
      p.life = p.max = 0.42 + Math.random() * 0.3;
      p.size = 0.32 + Math.random() * 0.4;
      p.s.position.set(x, y, z);
      (p.s.material as THREE.SpriteMaterial).color.setHex(hex).lerp(white, Math.random() * 0.6);
      p.s.visible = true;
      n += 1;
      if (n >= count) break;
    }
  }

  update(dt: number): void {
    for (const p of this.pool) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.s.visible = false;
        continue;
      }
      const k = p.life / p.max;
      p.vy -= 5 * dt;
      p.s.position.x += p.vx * dt;
      p.s.position.y += p.vy * dt;
      p.s.position.z += p.vz * dt;
      p.s.scale.setScalar(p.size * (0.4 + k));
      (p.s.material as THREE.SpriteMaterial).opacity = Math.min(1, k * 1.6);
    }
  }

  dispose(scene: THREE.Scene): void {
    scene.remove(this.root);
    for (const p of this.pool) (p.s.material as THREE.SpriteMaterial).dispose();
  }
}
