import * as THREE from 'three';
import type { ObstacleBlueprint } from '../../data/smorzaData';
import { SIGN_CUES, SIGN_WORDS } from './world';

/*
 * Smorza Usei: obstacle meshes. Every obstacle carries a big billboard sign (short word, bold font, high
 * contrast, leaning back towards the camera). Jump-over = amber barrier, slide-under = overhead gantry with a
 * floor decal and down arrows, wall = red monolith. Shared textures live in the two caches of the caller.
 */

const FONT = "'Arial Black', 'Arial Rounded MT Bold', Impact, system-ui, sans-serif";
export const SIGN_W = 2.5;
export const SIGN_H = 1.3;
const SIGN_TILT = -0.2;

function luminance(hex: string): number {
  const c = new THREE.Color(hex);
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Arrow icon drawn with paths (no font glyph). dir: 'up' | 'down' | 'left' | 'right'. */
function arrow(g: CanvasRenderingContext2D, cx: number, cy: number, s: number, dir: string, fill: string): void {
  g.save();
  g.translate(cx, cy);
  g.rotate({ up: 0, right: Math.PI / 2, down: Math.PI, left: -Math.PI / 2 }[dir] ?? 0);
  g.beginPath();
  g.moveTo(0, -s);
  g.lineTo(s * 0.95, s * 0.1);
  g.lineTo(s * 0.4, s * 0.1);
  g.lineTo(s * 0.4, s);
  g.lineTo(-s * 0.4, s);
  g.lineTo(-s * 0.4, s * 0.1);
  g.lineTo(-s * 0.95, s * 0.1);
  g.closePath();
  g.fillStyle = fill;
  g.fill();
  g.restore();
}

function signTexture(bp: ObstacleBlueprint): THREE.CanvasTexture {
  const W = 512;
  const H = 266;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (g) {
    const dark = luminance(bp.accentColor) > 0.3;
    const ink = dark ? '#0B1220' : '#FFFFFF';
    const halo = dark ? 'rgba(255,255,255,0.0)' : 'rgba(0,0,0,0.0)';
    // outer black frame + white keyline + saturated plate
    roundRect(g, 2, 2, W - 4, H - 4, 26);
    g.fillStyle = '#05080F';
    g.fill();
    roundRect(g, 10, 10, W - 20, H - 20, 20);
    g.fillStyle = '#FFFFFF';
    g.fill();
    roundRect(g, 18, 18, W - 36, H - 36, 14);
    const grad = g.createLinearGradient(0, 18, 0, H - 18);
    grad.addColorStop(0, bp.accentColor);
    grad.addColorStop(1, bp.accentColor);
    g.fillStyle = grad;
    g.fill();
    g.save();
    g.clip();
    g.fillStyle = 'rgba(255,255,255,0.16)';
    g.fillRect(18, 18, W - 36, 34);
    // action strip
    g.fillStyle = '#05080F';
    g.fillRect(18, H - 84, W - 36, 66);
    g.restore();

    // main word: as big as it fits
    const word = SIGN_WORDS[bp.kind] ?? bp.label;
    let size = 130;
    g.font = `900 ${size}px ${FONT}`;
    const maxW = W - 70;
    const wMeasured = g.measureText(word).width;
    if (wMeasured > maxW) size = Math.floor((size * maxW) / wMeasured);
    g.font = `900 ${size}px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const cy = 18 + (H - 84 - 18) / 2 + 4;
    g.lineJoin = 'round';
    g.lineWidth = Math.max(8, size * 0.1);
    g.strokeStyle = dark ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.65)';
    g.strokeText(word, W / 2, cy);
    g.fillStyle = ink;
    g.fillText(word, W / 2, cy);
    void halo;

    // action cue: arrows + word, in white on near-black
    const cue = SIGN_CUES[bp.category];
    const sy = H - 51;
    g.font = `900 46px ${FONT}`;
    g.fillStyle = '#FFFFFF';
    g.fillText(cue, W / 2, sy + 2);
    const half = g.measureText(cue).width / 2 + 40;
    const col = bp.category === 'high' ? '#38F0FF' : bp.category === 'low' ? '#FFD84A' : '#FF8A8A';
    if (bp.category === 'low') {
      arrow(g, W / 2 - half, sy, 22, 'up', col);
      arrow(g, W / 2 + half, sy, 22, 'up', col);
    } else if (bp.category === 'high') {
      arrow(g, W / 2 - half, sy, 22, 'down', col);
      arrow(g, W / 2 + half, sy, 22, 'down', col);
    } else {
      arrow(g, W / 2 - half, sy, 22, 'left', col);
      arrow(g, W / 2 + half, sy, 22, 'right', col);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function hazardTexture(accentHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = '#111827';
    g.fillRect(0, 0, 256, 128);
    g.fillStyle = accentHex;
    for (let x = -128; x < 384; x += 56) {
      g.beginPath();
      g.moveTo(x, 128);
      g.lineTo(x + 28, 128);
      g.lineTo(x + 100, 0);
      g.lineTo(x + 72, 0);
      g.closePath();
      g.fill();
    }
    g.fillStyle = 'rgba(255,255,255,0.22)';
    g.fillRect(0, 0, 256, 6);
    g.fillRect(0, 122, 256, 6);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Floor decal under a slide-under gantry: glowing pad with down chevrons. */
function underDecalTexture(accentHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(1, 'rgba(255,255,255,0.35)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 256);
    g.strokeStyle = accentHex;
    g.lineWidth = 12;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    for (let i = 0; i < 3; i += 1) {
      const y = 50 + i * 62;
      g.globalAlpha = 0.45 + i * 0.22;
      g.beginPath();
      g.moveTo(22, y);
      g.lineTo(64, y + 34);
      g.lineTo(106, y);
      g.stroke();
    }
    g.globalAlpha = 1;
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function mkSign(tex: THREE.Texture): THREE.Mesh {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(SIGN_W, SIGN_H),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, fog: false, toneMapped: false }),
  );
  m.rotation.x = SIGN_TILT;
  m.renderOrder = 4;
  return m;
}

export function createObstacleMesh(
  blueprint: ObstacleBlueprint,
  signCache: Map<string, THREE.CanvasTexture>,
  hazardCache: Map<string, THREE.CanvasTexture>,
): THREE.Group {
  const group = new THREE.Group();
  const accent = new THREE.Color(blueprint.accentColor);

  let signTex = signCache.get(blueprint.kind);
  if (!signTex) {
    signTex = signTexture(blueprint);
    signCache.set(blueprint.kind, signTex);
  }
  let hazardTex = hazardCache.get(blueprint.accentColor);
  if (!hazardTex) {
    hazardTex = hazardTexture(blueprint.accentColor);
    hazardCache.set(blueprint.accentColor, hazardTex);
  }
  const shared: THREE.Texture[] = [signTex, hazardTex];

  const glowMat = (i: number) =>
    new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: i, roughness: 0.2 });

  if (blueprint.category === 'low') {
    // jump over: hazard barrier on two feet, sign leaning above it
    const barMat = new THREE.MeshStandardMaterial({
      map: hazardTex, roughness: 0.5, metalness: 0.15, emissive: accent, emissiveIntensity: 0.2,
    });
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.88, 0.7), barMat);
    base.position.y = 0.44;
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(2.36, 0.1, 0.74), glowMat(1.6));
    rail.position.y = 0.93;
    group.add(rail);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x2b3446, roughness: 0.5, metalness: 0.4 });
    [-0.95, 0.95].forEach((px) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.7, 0.1), postMat);
      post.position.set(px, 1.28, 0.1);
      group.add(post);
    });
    const sign = mkSign(signTex);
    sign.position.set(0, 1.95, 0.2);
    group.add(sign);
  } else if (blueprint.category === 'high') {
    // slide under: gantry with a clear gap (y < 1.32) below the beam
    const postMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.6 });
    [-1.14, 1.14].forEach((px) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.85, 0.45), postMat);
      post.position.set(px, 1.425, 0);
      post.castShadow = true;
      group.add(post);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.2, 0.1), glowMat(2));
      lamp.position.set(px * 0.93, 0.7, 0.26);
      group.add(lamp);
    });
    const header = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 1.33, 0.56),
      new THREE.MeshStandardMaterial({ color: 0x151c2e, emissive: accent, emissiveIntensity: 0.3, roughness: 0.3, metalness: 0.5 }),
    );
    header.position.y = 2.085;
    header.castShadow = true;
    group.add(header);
    // underside: hazard stripes + glowing lip, so the clearance reads at a glance
    const under = new THREE.Mesh(
      new THREE.BoxGeometry(2.42, 0.16, 0.6),
      new THREE.MeshStandardMaterial({ map: hazardTex, emissive: accent, emissiveIntensity: 0.55, roughness: 0.4 }),
    );
    under.position.y = 1.4;
    group.add(under);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(2.36, 0.07, 0.62), glowMat(2.6));
    lip.position.y = 1.31;
    group.add(lip);
    // down arrows hanging from the beam (cones pointing down)
    const coneMat = glowMat(2.2);
    [-0.7, 0, 0.7].forEach((cx) => {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.3, 4), coneMat);
      cone.rotation.x = Math.PI;
      cone.position.set(cx, 1.12, 0.3);
      group.add(cone);
    });
    // floor decal
    const dKey = `under:${blueprint.accentColor}`;
    let dTex = hazardCache.get(dKey);
    if (!dTex) {
      dTex = underDecalTexture(blueprint.accentColor);
      hazardCache.set(dKey, dTex);
    }
    shared.push(dTex);
    const decal = new THREE.Mesh(
      new THREE.PlaneGeometry(2.1, 4.2),
      new THREE.MeshBasicMaterial({
        map: dTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      }),
    );
    decal.rotation.x = -Math.PI / 2;
    decal.position.set(0, 0.04, 2.2);
    group.add(decal);
    const sign = mkSign(signTex);
    sign.position.set(0, 2.09, 0.5);
    group.add(sign);
  } else {
    // wall: change lane
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(2.3, 3.35, 1.05),
      new THREE.MeshStandardMaterial({ color: 0x1b2236, roughness: 0.45, metalness: 0.4, emissive: accent, emissiveIntensity: 0.16 }),
    );
    wall.position.y = 1.675;
    wall.castShadow = true;
    wall.receiveShadow = true;
    group.add(wall);
    const bandMat = new THREE.MeshStandardMaterial({ map: hazardTex, emissive: accent, emissiveIntensity: 0.35, roughness: 0.4 });
    const b1 = new THREE.Mesh(new THREE.BoxGeometry(2.36, 0.42, 1.09), bandMat);
    b1.position.y = 0.24;
    const b2 = new THREE.Mesh(new THREE.BoxGeometry(2.36, 0.34, 1.09), bandMat);
    b2.position.y = 3.2;
    group.add(b1, b2);
    [-1.15, 1.15].forEach((ex) => {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.09, 3.3, 0.14), glowMat(1.8));
      strip.position.set(ex, 1.68, 0.5);
      group.add(strip);
    });
    const sign = mkSign(signTex);
    sign.position.set(0, 1.95, 0.72);
    group.add(sign);
  }

  group.userData.sharedTextures = shared;
  return group;
}
