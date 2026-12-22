import * as THREE from 'three';

export function createStudioEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#04060c');

  const panels = [
    // Cool overhead key softbox
    { pos: [0, 8, 2], rot: [Math.PI / 2, 0, 0], size: [14, 6], color: 0x9ec5e6, mult: 2.2 },
    // Warm side rim strip
    { pos: [9, 2, -3], rot: [0, -Math.PI / 2, 0], size: [10, 5], color: 0xe6a87a, mult: 2.0 },
    // Deep indigo opposite fill
    { pos: [-9, -1, 4], rot: [0, Math.PI / 2, 0], size: [12, 6], color: 0x5d7aa8, mult: 1.4 },
    // Subtle lower bounce strip
    { pos: [0, -7, -2], rot: [-Math.PI / 2, 0, 0], size: [14, 4], color: 0x3b4d6b, mult: 1.1 },
    // Crisp back accent bar
    { pos: [0, 3, -9], rot: [0, 0, 0], size: [12, 1.4], color: 0xc2d8e8, mult: 2.8 }
  ];

  const disposables = [];
  for (const p of panels) {
    const geo = new THREE.PlaneGeometry(p.size[0], p.size[1]);
    const col = new THREE.Color(p.color).multiplyScalar(p.mult);
    const mat = new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(...p.pos);
    mesh.rotation.set(...p.rot);
    envScene.add(mesh);
    disposables.push(geo, mat);
  }

  const target = pmrem.fromScene(envScene, 0.04);
  disposables.forEach((d) => d.dispose());
  pmrem.dispose();
  return target.texture;
}
