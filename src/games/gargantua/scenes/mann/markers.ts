import * as THREE from 'three';

/*
 * Readability layer of the Mann scene (third-person view): for every ice block a glowing halo, a comet trail,
 * a ground shadow with a drop line; a pulsing danger ring around the dome; edge arrows on the screen border for
 * blocks outside the view; and the aim reticle placed in the world where the barrels point.
 */

export interface MarkerBlock {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  r: number;
}

interface BlockMarker {
  group: THREE.Group;
  halo: THREE.Sprite;
  haloMat: THREE.SpriteMaterial;
  trail: THREE.Mesh;
  trailMat: THREE.MeshBasicMaterial;
  shadow: THREE.Mesh;
  shadowMat: THREE.MeshBasicMaterial;
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  line: THREE.Line;
  lineMat: THREE.LineBasicMaterial;
}

const MAX_ARROWS = 8;
const SAFE = new THREE.Color(0x35e6ff);
const DANGER = new THREE.Color(0xff3b30);

function radialTexture(draw: (c: CanvasRenderingContext2D, s: number) => void, size = 128): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const c = cv.getContext('2d');
  if (!c) return null;
  draw(c, size);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export interface MarkersPart {
  /** World-space objects (add to the scene). */
  object: THREE.Group;
  /** Screen-space overlay: add it as a child of the camera. */
  overlay: THREE.Group;
  update(
    blocks: readonly MarkerBlock[],
    camera: THREE.PerspectiveCamera,
    time: number,
    reticle: THREE.Vector3 | null,
    overdrive: boolean,
  ): number;
  dispose(): void;
}

export function createMarkers(): MarkersPart {
  const object = new THREE.Group();
  const overlay = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(d: T): T => {
    disposables.push(d);
    return d;
  };

  const haloTex = track(
    radialTexture((c, s) => {
      const g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      g.addColorStop(0, 'rgba(255,255,255,0.0)');
      g.addColorStop(0.45, 'rgba(255,255,255,0.0)');
      g.addColorStop(0.72, 'rgba(255,255,255,0.55)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, s, s);
    }) ?? new THREE.Texture(),
  );
  const reticleTex = track(
    radialTexture((c, s) => {
      c.translate(s / 2, s / 2);
      c.strokeStyle = 'rgba(255,255,255,0.95)';
      c.lineWidth = s * 0.03;
      c.beginPath();
      c.arc(0, 0, s * 0.3, 0, Math.PI * 2);
      c.stroke();
      c.lineWidth = s * 0.035;
      for (let i = 0; i < 4; i += 1) {
        c.rotate(Math.PI / 2);
        c.beginPath();
        c.moveTo(0, -s * 0.2);
        c.lineTo(0, -s * 0.46);
        c.stroke();
      }
      c.fillStyle = 'rgba(255,255,255,1)';
      c.beginPath();
      c.arc(0, 0, s * 0.04, 0, Math.PI * 2);
      c.fill();
    }, 192) ?? new THREE.Texture(),
  );

  const trailGeo = track(new THREE.ConeGeometry(1, 1, 12, 1, true));
  trailGeo.translate(0, 0.5, 0);
  const discGeo = track(new THREE.CircleGeometry(1, 28));
  discGeo.rotateX(-Math.PI / 2);
  const ringGeo = track(new THREE.RingGeometry(0.86, 1, 36));
  ringGeo.rotateX(-Math.PI / 2);
  const arrowGeo = track(new THREE.BufferGeometry());
  arrowGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 1, 0, -0.75, -0.7, 0, 0.75, -0.7, 0, 0, 0.15, 0]), 3));
  arrowGeo.setIndex([0, 1, 3, 0, 3, 2]);

  const blocks = new Map<number, BlockMarker>();

  // danger ring around the dome
  const dangerMat = track(new THREE.MeshBasicMaterial({ color: DANGER, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  const dangerRing = new THREE.Mesh(track(new THREE.RingGeometry(4.35, 4.75, 64)), dangerMat);
  dangerRing.rotation.x = -Math.PI / 2;
  dangerRing.position.y = 0.09;
  object.add(dangerRing);

  // reticle
  const reticleMat = track(new THREE.SpriteMaterial({ map: reticleTex, color: 0x6ff3ff, transparent: true, depthTest: false, depthWrite: false, opacity: 0.92 }));
  const reticleSprite = new THREE.Sprite(reticleMat);
  reticleSprite.renderOrder = 1001;
  reticleSprite.visible = false;
  object.add(reticleSprite);

  const arrows: THREE.Mesh[] = [];
  const arrowMats: THREE.MeshBasicMaterial[] = [];
  for (let i = 0; i < MAX_ARROWS; i += 1) {
    const m = track(new THREE.MeshBasicMaterial({ color: SAFE, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
    const a = new THREE.Mesh(arrowGeo, m);
    a.renderOrder = 1002;
    a.visible = false;
    a.frustumCulled = false;
    overlay.add(a);
    arrows.push(a);
    arrowMats.push(m);
  }

  const tmp = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const q = new THREE.Quaternion();

  function make(): BlockMarker {
    const group = new THREE.Group();
    const haloMat = new THREE.SpriteMaterial({ map: haloTex, color: SAFE, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.8 });
    const halo = new THREE.Sprite(haloMat);
    halo.renderOrder = 900;
    const trailMat = new THREE.MeshBasicMaterial({ color: SAFE, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const trail = new THREE.Mesh(trailGeo, trailMat);
    const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000814, transparent: true, opacity: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const shadow = new THREE.Mesh(discGeo, shadowMat);
    const ringMat = new THREE.MeshBasicMaterial({ color: SAFE, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    const lineMat = new THREE.LineBasicMaterial({ color: SAFE, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false });
    const line = new THREE.Line(lg, lineMat);
    line.frustumCulled = false;
    group.add(halo, trail, shadow, ring, line);
    object.add(group);
    return { group, halo, haloMat, trail, trailMat, shadow, shadowMat, ring, ringMat, line, lineMat };
  }

  function drop(m: BlockMarker): void {
    object.remove(m.group);
    m.haloMat.dispose();
    m.trailMat.dispose();
    m.shadowMat.dispose();
    m.ringMat.dispose();
    m.lineMat.dispose();
    m.line.geometry.dispose();
  }

  return {
    object,
    overlay,
    update(list, camera, time, reticle, overdrive) {
      const seen = new Set<number>();
      const halfH = Math.tan((camera.fov * Math.PI) / 360);
      const halfW = halfH * camera.aspect;
      let maxDanger = 0;
      let arrowIdx = 0;

      for (const b of list) {
        seen.add(b.id);
        let m = blocks.get(b.id);
        if (!m) {
          m = make();
          blocks.set(b.id, m);
        }
        const dist = Math.hypot(b.x, b.y - 0.85, b.z);
        const danger = smooth(15, 5.5, dist);
        maxDanger = Math.max(maxDanger, danger);
        const col = SAFE.clone().lerp(DANGER, danger);
        const camDist = camera.position.distanceTo(tmp.set(b.x, b.y, b.z));

        m.haloMat.color.copy(col);
        m.halo.position.set(b.x, b.y, b.z);
        const hs = Math.max(b.r * 3.3, camDist * 0.085) * (1 + 0.06 * Math.sin(time * 6 + b.id));
        m.halo.scale.set(hs, hs, 1);

        const sp = Math.hypot(b.vx, b.vy, b.vz) || 1;
        const len = 2.6 + b.r * 2.4;
        m.trail.position.set(b.x, b.y, b.z);
        tmp.set(-b.vx / sp, -b.vy / sp, -b.vz / sp);
        q.setFromUnitVectors(up, tmp);
        m.trail.quaternion.copy(q);
        m.trail.scale.set(b.r * 0.95, len, b.r * 0.95);
        m.trailMat.color.copy(col);

        const hFrac = Math.min(1, Math.max(0, b.y / 11));
        m.shadow.position.set(b.x, 0.07, b.z);
        const ss = b.r * (1.15 + 0.5 * hFrac);
        m.shadow.scale.set(ss, 1, ss);
        m.shadowMat.opacity = 0.62 - 0.32 * hFrac;
        m.ring.position.set(b.x, 0.08, b.z);
        const rs = b.r * (1.7 + 0.6 * hFrac) * (1 + 0.08 * Math.sin(time * 8 + b.id));
        m.ring.scale.set(rs, 1, rs);
        m.ringMat.color.copy(col);
        const pa = m.line.geometry.getAttribute('position') as THREE.BufferAttribute;
        pa.setXYZ(0, b.x, b.y, b.z);
        pa.setXYZ(1, b.x, 0.08, b.z);
        pa.needsUpdate = true;
        m.lineMat.color.copy(col);

        // edge arrow when the block is outside the view
        tmp.set(b.x, b.y, b.z).applyMatrix4(camera.matrixWorldInverse);
        let nx: number;
        let ny: number;
        if (tmp.z < -0.1) {
          nx = tmp.x / (-tmp.z * halfW);
          ny = tmp.y / (-tmp.z * halfH);
        } else {
          nx = -tmp.x * 1000;
          ny = -tmp.y * 1000 - 1;
        }
        const off = Math.abs(nx) > 0.93 || ny > 0.9 || ny < -0.92;
        if (off && arrowIdx < MAX_ARROWS) {
          const bx = 0.86;
          const byTop = 0.7;
          const byBot = -0.82;
          const by = ny >= 0 ? byTop : byBot;
          const k = Math.min(bx / Math.max(1e-4, Math.abs(nx)), Math.abs(by) / Math.max(1e-4, Math.abs(ny)));
          const px = nx * k;
          const py = ny * k;
          const a = arrows[arrowIdx]!;
          const am = arrowMats[arrowIdx]!;
          arrowIdx += 1;
          a.visible = true;
          a.position.set(px * halfW, py * halfH, -1);
          a.rotation.z = Math.atan2(ny * halfH, nx * halfW) - Math.PI / 2;
          const sz = halfH * (0.055 + 0.03 * danger) * (1 + 0.12 * Math.sin(time * 9 + b.id));
          a.scale.set(sz, sz, 1);
          am.color.copy(col);
        }
      }
      for (let i = arrowIdx; i < MAX_ARROWS; i += 1) arrows[i]!.visible = false;

      for (const [id, m] of blocks) {
        if (!seen.has(id)) {
          drop(m);
          blocks.delete(id);
        }
      }

      dangerMat.opacity = maxDanger * (0.35 + 0.35 * Math.sin(time * 13));
      reticleMat.color.setHex(overdrive ? 0xffd27a : 0x6ff3ff);
      if (reticle) {
        reticleSprite.visible = true;
        reticleSprite.position.copy(reticle);
        const d = camera.position.distanceTo(reticle);
        const s = d * halfH * 0.2;
        reticleSprite.scale.set(s, s, 1);
      } else {
        reticleSprite.visible = false;
      }
      return maxDanger;
    },
    dispose() {
      for (const m of blocks.values()) drop(m);
      blocks.clear();
      for (const d of disposables) d.dispose();
    },
  };
}
