import * as THREE from 'three';

export function makeGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  if (g) {
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.18, 'rgba(255,255,255,0.55)');
    grd.addColorStop(0.5, 'rgba(255,255,255,0.12)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeGlowSprite(tex: THREE.Texture, color: number, scale: number, opacity = 1): THREE.Sprite {
  const m = new THREE.SpriteMaterial({
    map: tex,
    color,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const s = new THREE.Sprite(m);
  s.scale.setScalar(scale);
  return s;
}

const PLUME_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const PLUME_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uPower;
  varying vec2 vUv;
  void main() {
    float t = vUv.y; // 0 at nozzle, 1 at tip
    float flick = 0.85 + 0.15 * sin(uTime * 55.0 + t * 12.0);
    float core = pow(1.0 - t, 1.6) * flick;
    vec3 col = mix(vec3(0.35, 0.85, 1.0), vec3(1.0, 0.97, 0.9), pow(1.0 - t, 3.0));
    gl_FragColor = vec4(col * core * 1.6, core * uPower);
  }
`;

export interface ProbeVisual {
  root: THREE.Group;
  /** Call each frame. thrust 0..1 */
  update(time: number, thrust: number): void;
  dispose(): void;
}

/** Deep space probe along +X: hull, gold foil, panels with grid, dish, mast, nozzle, nav lights, engine glow. */
export function createProbe(glowTex: THREE.Texture): ProbeVisual {
  const root = new THREE.Group();
  const model = new THREE.Group();
  model.scale.setScalar(1.9);
  root.add(model);
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const mk = <G extends THREE.BufferGeometry, M extends THREE.Material>(g: G, m: M): THREE.Mesh<G, M> => {
    geos.push(g);
    if (!mats.includes(m)) mats.push(m);
    return new THREE.Mesh(g, m);
  };

  const hull = new THREE.MeshStandardMaterial({ color: 0xe6ebf2, roughness: 0.3, metalness: 0.7 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a3142, roughness: 0.45, metalness: 0.8 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xd9b24a, roughness: 0.22, metalness: 0.95 });
  const panel = new THREE.MeshStandardMaterial({
    color: 0x16315f,
    roughness: 0.25,
    metalness: 0.6,
    emissive: 0x0a2a66,
    emissiveIntensity: 0.55,
  });

  const body = mk(new THREE.CylinderGeometry(0.2, 0.24, 0.62, 10), hull);
  body.rotation.z = Math.PI / 2;
  model.add(body);
  const foil = mk(new THREE.CylinderGeometry(0.255, 0.255, 0.2, 10), gold);
  foil.rotation.z = Math.PI / 2;
  foil.position.x = -0.22;
  model.add(foil);
  const ring = mk(new THREE.TorusGeometry(0.235, 0.018, 6, 20), dark);
  ring.rotation.y = Math.PI / 2;
  ring.position.x = 0.08;
  model.add(ring);

  // nozzle bell
  const bell = mk(new THREE.CylinderGeometry(0.1, 0.19, 0.22, 12, 1, true), dark);
  bell.rotation.z = Math.PI / 2;
  bell.position.x = -0.42;
  (bell.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  model.add(bell);

  // solar wings: boom + frame + panel on each side
  for (const sgn of [-1, 1]) {
    const boom = mk(new THREE.CylinderGeometry(0.012, 0.012, 0.42, 5), dark);
    boom.rotation.x = Math.PI / 2;
    boom.position.set(-0.05, 0, sgn * 0.42);
    model.add(boom);
    const frame = mk(new THREE.BoxGeometry(0.4, 0.018, 0.52), dark);
    frame.position.set(-0.05, 0, sgn * 0.9);
    model.add(frame);
    const pan = mk(new THREE.BoxGeometry(0.37, 0.022, 0.49), panel);
    pan.position.set(-0.05, 0, sgn * 0.9);
    model.add(pan);
    for (let i = 1; i < 4; i += 1) {
      const bar = mk(new THREE.BoxGeometry(0.4, 0.026, 0.01), dark);
      bar.position.set(-0.05, 0, sgn * (0.9 - 0.245 + i * 0.1225));
      model.add(bar);
    }
  }

  // forward dish + feed + mast
  const dish = mk(
    new THREE.SphereGeometry(0.3, 18, 8, 0, Math.PI * 2, 0, 0.95),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35, metalness: 0.45, side: THREE.DoubleSide }),
  );
  dish.rotation.z = -Math.PI / 2;
  dish.position.x = 0.5;
  model.add(dish);
  const mast = mk(new THREE.CylinderGeometry(0.01, 0.01, 0.34, 5), dark);
  mast.rotation.z = Math.PI / 2;
  mast.position.x = 0.5;
  model.add(mast);
  const feed = mk(new THREE.SphereGeometry(0.03, 8, 6), new THREE.MeshBasicMaterial({ color: 0x7ff0ff }));
  feed.position.x = 0.66;
  model.add(feed);

  // nav lights
  const redMat = new THREE.MeshBasicMaterial({ color: 0xff3b3b });
  const grnMat = new THREE.MeshBasicMaterial({ color: 0x3bff8a });
  const lr = mk(new THREE.SphereGeometry(0.03, 6, 5), redMat);
  lr.position.set(-0.05, 0.01, -1.17);
  const lg = mk(new THREE.SphereGeometry(0.03, 6, 5), grnMat);
  lg.position.set(-0.05, 0.01, 1.17);
  model.add(lr, lg);

  // engine plume (cone along -X) and glow sprites
  const plumeGeo = new THREE.ConeGeometry(0.17, 1.9, 14, 1, true);
  plumeGeo.rotateZ(Math.PI / 2); // tip to -X? cone tip is +Y -> after rotateZ(+90deg) tip points to -X
  plumeGeo.translate(-0.55 - 0.95, 0, 0);
  geos.push(plumeGeo);
  const plumeMat = new THREE.ShaderMaterial({
    vertexShader: PLUME_VERT,
    fragmentShader: PLUME_FRAG,
    uniforms: { uTime: { value: 0 }, uPower: { value: 0 } },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  mats.push(plumeMat);
  const plume = new THREE.Mesh(plumeGeo, plumeMat);
  model.add(plume);

  const engineGlow = makeGlowSprite(glowTex, 0x69e0ff, 1.8, 0);
  engineGlow.position.set(-0.55, 0, 0);
  model.add(engineGlow);
  const halo = makeGlowSprite(glowTex, 0xffc890, 3.2, 0.0);
  root.add(halo);
  const sprites = [engineGlow, halo];

  return {
    root,
    update(time, thrust) {
      (plumeMat.uniforms['uTime'] as { value: number }).value = time;
      (plumeMat.uniforms['uPower'] as { value: number }).value = thrust;
      plume.visible = thrust > 0.02;
      const pulse = 0.85 + 0.15 * Math.sin(time * 40);
      (engineGlow.material as THREE.SpriteMaterial).opacity = (0.35 + 0.65 * thrust) * pulse;
      engineGlow.scale.setScalar(1.3 + 1.1 * thrust);
      (halo.material as THREE.SpriteMaterial).opacity = 0.12 + 0.18 * thrust;
      const blink = Math.sin(time * 5) > 0.7 ? 1 : 0.15;
      redMat.color.setRGB(1 * blink, 0.23 * blink, 0.23 * blink);
      grnMat.color.setRGB(0.23 * (1.15 - blink), 1 * (1.15 - blink), 0.54 * (1.15 - blink));
    },
    dispose() {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      for (const s of sprites) s.material.dispose();
    },
  };
}
