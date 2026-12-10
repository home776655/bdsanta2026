import * as THREE from 'three';

export function createRangerWedgeMesh(withLandingGear: boolean): {
  root: THREE.Group;
  leftFlame: THREE.Mesh;
  rightFlame: THREE.Mesh;
  stageOneGroup: THREE.Group;
} {
  const root = new THREE.Group();

  const hullShape = new THREE.Shape();
  hullShape.moveTo(0, 1.75);
  hullShape.lineTo(1.22, -0.55);
  hullShape.lineTo(0.95, -1.35);
  hullShape.lineTo(-0.95, -1.35);
  hullShape.lineTo(-1.22, -0.55);
  hullShape.closePath();

  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 0.38,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.09,
    bevelSegments: 2,
  });
  hullGeo.rotateX(Math.PI * 0.5);
  hullGeo.translate(0, 0.22, 0);

  const ceramicMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.36,
    metalness: 0.35,
  });
  const hullMesh = new THREE.Mesh(hullGeo, ceramicMat);
  root.add(hullMesh);

  // Dark heat-shield underbelly
  const bellyGeo = new THREE.BoxGeometry(1.72, 0.16, 2.65);
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.72,
    metalness: 0.45,
  });
  const belly = new THREE.Mesh(bellyGeo, carbonMat);
  belly.position.set(0, -0.14, 0.1);
  root.add(belly);

  // Dorsal spine ridge + gold thermal trim
  const spineGeo = new THREE.BoxGeometry(0.62, 0.26, 2.05);
  const titaniumMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.32,
    metalness: 0.65,
  });
  const spine = new THREE.Mesh(spineGeo, titaniumMat);
  spine.position.set(0, 0.28, 0.25);
  root.add(spine);

  const goldTrimGeo = new THREE.BoxGeometry(1.85, 0.07, 0.22);
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xd4af37,
    roughness: 0.24,
    metalness: 0.88,
  });
  const trim = new THREE.Mesh(goldTrimGeo, goldMat);
  trim.position.set(0, 0.19, 0.35);
  root.add(trim);

  // Tinted armored cockpit glass canopy
  const canopyGeo = new THREE.BoxGeometry(0.68, 0.22, 0.82);
  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: 0x082f49,
    emissive: 0x00e6ff,
    emissiveIntensity: 0.32,
    roughness: 0.12,
    metalness: 0.2,
    clearcoat: 1.0,
  });
  const canopy = new THREE.Mesh(canopyGeo, canopyMat);
  canopy.position.set(0, 0.36, -0.52);
  canopy.rotation.x = 0.28;
  root.add(canopy);

  // Twin rear engine thruster bells + plasma cones
  const bellGeo = new THREE.CylinderGeometry(0.18, 0.24, 0.36, 12);
  bellGeo.rotateX(Math.PI * 0.5);
  const flameGeo = new THREE.ConeGeometry(0.22, 1.45, 12);
  flameGeo.rotateX(Math.PI * 0.5);
  flameGeo.translate(0, 0, 0.72);

  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const leftBell = new THREE.Mesh(bellGeo, carbonMat);
  leftBell.position.set(-0.46, 0.04, 1.42);
  root.add(leftBell);

  const rightBell = new THREE.Mesh(bellGeo, carbonMat);
  rightBell.position.set(0.46, 0.04, 1.42);
  root.add(rightBell);

  const leftFlame = new THREE.Mesh(flameGeo, flameMat);
  leftFlame.position.set(-0.46, 0.04, 1.54);
  root.add(leftFlame);

  const rightFlame = new THREE.Mesh(flameGeo, flameMat);
  rightFlame.position.set(0.46, 0.04, 1.54);
  root.add(rightFlame);

  // Detachable Stage-1 booster pod underneath (for M2)
  const stageOneGroup = new THREE.Group();
  const tankGeo = new THREE.CylinderGeometry(0.26, 0.3, 1.75, 12);
  tankGeo.rotateX(Math.PI * 0.5);
  const tankMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.42,
    metalness: 0.65,
  });
  const tank = new THREE.Mesh(tankGeo, tankMat);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.28, 12), goldMat);
  band.rotation.x = Math.PI * 0.5;
  stageOneGroup.add(tank, band);
  stageOneGroup.position.set(0, -0.34, 0.35);
  root.add(stageOneGroup);

  if (withLandingGear) {
    stageOneGroup.visible = false;
    const strutGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.68, 8);
    const skidGeo = new THREE.BoxGeometry(0.24, 0.08, 0.65);
    const legOffsets: ReadonlyArray<[number, number]> = [
      [-0.78, -0.65],
      [0.78, -0.65],
      [-0.82, 0.82],
      [0.82, 0.82],
    ];
    for (const [lx, lz] of legOffsets) {
      const strut = new THREE.Mesh(strutGeo, titaniumMat);
      strut.position.set(lx * 0.92, -0.38, lz);
      strut.rotation.z = lx < 0 ? 0.22 : -0.22;
      root.add(strut);

      const skid = new THREE.Mesh(skidGeo, carbonMat);
      skid.position.set(lx, -0.66, lz);
      root.add(skid);
    }
  }

  return { root, leftFlame, rightFlame, stageOneGroup };
}

export function createEnduranceStation(): {
  root: THREE.Group;
  clampMeshes: THREE.Mesh[];
  clampMat: THREE.MeshStandardMaterial;
} {
  const root = new THREE.Group();

  const whiteHullMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.34,
    metalness: 0.45,
  });
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.5,
    metalness: 0.68,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xd4af37,
    roughness: 0.26,
    metalness: 0.85,
  });
  const windowMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.75,
    roughness: 0.2,
  });

  // Main connecting outer ring torus
  const outerRing = new THREE.Mesh(new THREE.TorusGeometry(5.6, 0.18, 12, 48), darkTrimMat);
  root.add(outerRing);

  const innerRing = new THREE.Mesh(new THREE.TorusGeometry(4.45, 0.1, 8, 40), goldMat);
  root.add(innerRing);

  // 12 radial Endurance modules
  const modGeo = new THREE.BoxGeometry(1.48, 0.96, 1.25);
  const winGeo = new THREE.BoxGeometry(0.9, 0.24, 0.08);
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * Math.PI * 2;
    const modGroup = new THREE.Group();
    modGroup.position.set(Math.cos(a) * 5.6, Math.sin(a) * 5.6, 0);
    modGroup.rotation.z = a + Math.PI * 0.5;

    const mod = new THREE.Mesh(modGeo, whiteHullMat);
    const win = new THREE.Mesh(winGeo, windowMat);
    win.position.set(0, 0, 0.64);
    modGroup.add(mod, win);

    if (i % 3 === 0) {
      const collar = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.22, 1.32), goldMat);
      modGroup.add(collar);
    }

    root.add(modGroup);
  }

  // 4 structural radial spokes linking ring to docking hub
  const spokeGeo = new THREE.BoxGeometry(0.32, 4.1, 0.36);
  for (let s = 0; s < 4; s += 1) {
    const a = (s * Math.PI) / 2;
    const spoke = new THREE.Mesh(spokeGeo, darkTrimMat);
    spoke.position.set(Math.cos(a) * 2.55, Math.sin(a) * 2.55, 0);
    spoke.rotation.z = a + Math.PI * 0.5;
    root.add(spoke);
  }

  // Central illuminated docking hub
  const hubCyl = new THREE.Mesh(new THREE.CylinderGeometry(1.32, 1.48, 1.3, 24), whiteHullMat);
  hubCyl.rotation.x = Math.PI * 0.5;
  root.add(hubCyl);

  const hubCore = new THREE.Mesh(
    new THREE.TorusGeometry(0.86, 0.1, 10, 28),
    new THREE.MeshStandardMaterial({
      color: 0x00e6ff,
      emissive: 0x00e6ff,
      emissiveIntensity: 0.9,
    }),
  );
  hubCore.position.z = 0.66;
  root.add(hubCore);

  const clampMat = new THREE.MeshStandardMaterial({
    color: 0x00e6ff,
    emissive: 0x00e6ff,
    emissiveIntensity: 0.75,
    roughness: 0.25,
    metalness: 0.6,
  });
  const clampMeshes: THREE.Mesh[] = [];
  const clampGeo = new THREE.BoxGeometry(0.18, 0.36, 0.28);
  for (let c = 0; c < 4; c += 1) {
    const a = (c * Math.PI) / 2 + Math.PI * 0.25;
    const clampMesh = new THREE.Mesh(clampGeo, clampMat);
    clampMesh.position.set(Math.cos(a) * 0.98, Math.sin(a) * 0.98, 0.7);
    clampMesh.rotation.z = a;
    root.add(clampMesh);
    clampMeshes.push(clampMesh);
  }

  return { root, clampMeshes, clampMat };
}
