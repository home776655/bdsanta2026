import * as THREE from 'three';
import { POWER_DEFS } from './powerups';
import type { PickupKind } from './powerups';

/* 3D pickup for the Smorza Usei power-ups: hex crystal + ring + beacon + camera-facing label. */

const labelMats = new Map<PickupKind, THREE.SpriteMaterial>();
let glowMat: THREE.SpriteMaterial | null = null;

function labelMaterial(kind: PickupKind): THREE.SpriteMaterial {
  let m = labelMats.get(kind);
  if (m) return m;
  const def = POWER_DEFS[kind];
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 80;
  const g = c.getContext('2d');
  if (g) {
    g.font = '900 44px ui-monospace, Menlo, Consolas, monospace';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 9;
    g.strokeStyle = 'rgba(4,8,16,0.95)';
    g.strokeText(def.chip, 96, 42);
    g.fillStyle = def.color;
    g.fillText(def.chip, 96, 42);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  m = new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false });
  labelMats.set(kind, m);
  return m;
}

function glowMaterial(): THREE.SpriteMaterial {
  if (glowMat) return glowMat;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.4, 'rgba(255,255,255,0.35)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  }
  const t = new THREE.CanvasTexture(c);
  glowMat = new THREE.SpriteMaterial({
    map: t, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0.8,
  });
  return glowMat;
}

export function createPowerMesh(kind: PickupKind): THREE.Group {
  const def = POWER_DEFS[kind];
  const group = new THREE.Group();

  const core = new THREE.Mesh(
    new THREE.CylinderGeometry(0.46, 0.46, 0.5, 6),
    new THREE.MeshStandardMaterial({
      color: def.hex, emissive: def.hex, emissiveIntensity: 1.5, roughness: 0.16, metalness: 0.5,
    }),
  );
  core.rotation.x = Math.PI / 2;
  group.add(core);

  const inner = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.24, 0),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
  );
  group.add(inner);

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.78, 0.045, 8, 30),
    new THREE.MeshBasicMaterial({ color: def.hex, transparent: true, opacity: 0.85 }),
  );
  ring.rotation.x = Math.PI / 2.6;
  group.add(ring);

  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.1, 0.34, 4, 10, 1, true),
    new THREE.MeshBasicMaterial({
      color: def.hex, transparent: true, opacity: 0.2, side: THREE.DoubleSide,
      depthWrite: false, blending: THREE.AdditiveBlending,
    }),
  );
  beam.position.y = 1.5;
  group.add(beam);

  const glow = new THREE.Sprite(glowMaterial().clone());
  glow.material.color.setHex(def.hex);
  glow.scale.set(2.6, 2.6, 1);
  group.add(glow);

  const label = new THREE.Sprite(labelMaterial(kind));
  label.scale.set(1.5, 0.62, 1);
  label.position.y = 1.02;
  group.add(label);

  return group;
}
