import * as THREE from 'three';

export function buildEnvironmentMap(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x091322);

  const warmPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 14),
    new THREE.MeshBasicMaterial({ color: 0xf6b85c, side: THREE.DoubleSide }),
  );
  warmPanel.position.set(10, 6, -12);
  warmPanel.lookAt(0, 0, 0);

  const coolPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 12),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide }),
  );
  coolPanel.position.set(-12, 10, 8);
  coolPanel.lookAt(0, 0, 0);

  envScene.add(warmPanel, coolPanel);
  const rt = pmrem.fromScene(envScene, 0.04);

  warmPanel.geometry.dispose();
  (warmPanel.material as THREE.Material).dispose();
  coolPanel.geometry.dispose();
  (coolPanel.material as THREE.Material).dispose();
  pmrem.dispose();

  return rt;
}

export function setupStandardLights(scene: THREE.Scene): void {
  const hemi = new THREE.HemisphereLight(0x7dd3fc, 0x0f172a, 0.85);
  const key = new THREE.DirectionalLight(0xfff1d6, 2.2);
  key.position.set(12, 16, 10);
  const rim = new THREE.DirectionalLight(0x38bdf8, 1.15);
  rim.position.set(-14, 8, -12);
  scene.add(hemi, key, rim);
}

export function disposeObject3D(obj: THREE.Object3D): void {
  obj.traverse((node) => {
    if (node instanceof THREE.Mesh || node instanceof THREE.Points || node instanceof THREE.LineSegments) {
      node.geometry.dispose();
      const mat = node.material;
      if (Array.isArray(mat)) {
        for (const m of mat) {
          m.dispose();
        }
      } else {
        mat.dispose();
      }
    }
  });
}
