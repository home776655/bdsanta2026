import * as THREE from 'three';
import { createIceMaterial } from './ice';
import { makeRng, type Part } from './glsl';

/* Floating ice slabs hanging in the sky (like the cover): big jagged plates that drift and bob. */

interface SlabCfg { x: number; y: number; z: number; w: number; h: number; d: number; rz: number; ry: number; s: number }

const CFGS: readonly SlabCfg[] = [
  { x: 14, y: 22, z: -52, w: 28, h: 3.0, d: 10, rz: 0.1, ry: -0.35, s: 1 },
  { x: -20, y: 17, z: -60, w: 22, h: 2.4, d: 8, rz: -0.06, ry: 0.25, s: 2 },
  { x: -44, y: 13, z: -74, w: 18, h: 2.0, d: 6, rz: 0.04, ry: 0.5, s: 3 },
  { x: 40, y: 12, z: -82, w: 20, h: 2.2, d: 7, rz: -0.08, ry: -0.5, s: 4 },
];

function slabGeometry(c: SlabCfg): THREE.BufferGeometry {
  const rng = makeRng(c.s * 977);
  const g = new THREE.BoxGeometry(c.w, c.h, c.d, 14, 2, 6);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i += 1) {
    let x = p.getX(i);
    let y = p.getY(i);
    let z = p.getZ(i);
    const edge = Math.max(Math.abs(x) / (c.w / 2), Math.abs(z) / (c.d / 2));
    // ragged outline and a stalactite-like underside
    const n = Math.sin(x * 1.7 + c.s * 3) * Math.cos(z * 2.3 + c.s) + (rng() - 0.5) * 0.5;
    x += n * 0.9 * edge;
    z += n * 0.7 * edge;
    if (y < 0) y -= (0.5 + 0.5 * Math.sin(x * 0.9 + z * 1.3 + c.s)) * c.h * 0.9 * (1 - edge * 0.6);
    else y += n * 0.25;
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

export function createSlabs(count: number): Part {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.ShaderMaterial[] = [];
  const meshes: THREE.Mesh[] = [];
  const cfgs = CFGS.slice(0, count);
  for (const c of cfgs) {
    const g = slabGeometry(c);
    const m = createIceMaterial({ seed: c.s * 3.1, alpha: 0.96, tint: 0xd8e6f4, frost: 0.7, detail: 1, transparent: false });
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(c.x, c.y, c.z);
    mesh.rotation.set(0, c.ry, c.rz);
    group.add(mesh);
    geos.push(g);
    mats.push(m);
    meshes.push(mesh);
  }
  return {
    object: group,
    update(_dt, time) {
      for (let i = 0; i < meshes.length; i += 1) {
        const c = cfgs[i];
        const m = meshes[i];
        const mat = mats[i];
        if (!c || !m || !mat) continue;
        m.position.y = c.y + Math.sin(time * 0.18 + c.s * 2) * 0.35;
        m.position.x = c.x + Math.sin(time * 0.05 + c.s) * 1.6;
        m.rotation.y = c.ry + Math.sin(time * 0.04 + c.s) * 0.03;
        mat.uniforms['uTime'].value = time;
      }
    },
    dispose() {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}
