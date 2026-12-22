import * as THREE from 'three';

const PALETTES = [
  [0x4e96a8, 0xd49a5a, 0x6b8fb5], // OBSIDIAN
  [0xd97336, 0x9e3b2e, 0xc98b52], // EMBER
  [0x2b9a8e, 0x63cbb8, 0x3b7a8c], // ABYSS
  [0xb86d82, 0x7a4d94, 0xc78998]  // DUSK
];

export class Satellites {
  constructor() {
    this.mesh = new THREE.Group();
    this.probes = [];

    const specs = [
      { r: 2.55, speed: 0.42, phase: 0.0, tiltX: 0.48, tiltZ: -0.22 },
      { r: 3.15, speed: -0.31, phase: 2.1, tiltX: -0.62, tiltZ: 0.35 },
      { r: 3.72, speed: 0.24, phase: 4.2, tiltX: 0.22, tiltZ: 0.64 }
    ];

    specs.forEach((s, i) => {
      const group = new THREE.Group();

      // Glossy smoked obsidian-glass core
      const coreGeo = new THREE.SphereGeometry(0.145, 28, 28);
      const coreMat = new THREE.MeshPhysicalMaterial({
        color: 0x0b0e14,
        emissive: PALETTES[0][i],
        emissiveIntensity: 0.55,
        metalness: 0.15,
        roughness: 0.08,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        envMapIntensity: 2.2
      });
      const core = new THREE.Mesh(coreGeo, coreMat);

      // Machined titanium outer gimbal ring
      const ringGeo = new THREE.TorusGeometry(0.26, 0.018, 16, 48);
      const ringMat = new THREE.MeshPhysicalMaterial({
        color: 0x9aa4b2,
        metalness: 0.94,
        roughness: 0.2,
        clearcoat: 0.5,
        envMapIntensity: 2.0
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);

      // Slim polar collar
      const collarGeo = new THREE.TorusGeometry(0.21, 0.01, 12, 40);
      const collar = new THREE.Mesh(collarGeo, ringMat);
      collar.rotation.x = Math.PI / 2;

      // Real local light sweeping specular glints across the 4D titanium struts
      const light = new THREE.PointLight(PALETTES[0][i], 1.8, 5.2, 1.8);

      group.add(core, ring, collar, light);
      this.mesh.add(group);

      this.probes.push({ group, coreMat, ring, collar, light, ...s });
    });
  }

  update(state) {
    const pal = PALETTES[state.palette % PALETTES.length];
    this.probes.forEach((p, i) => {
      const ang = state.time * p.speed * (1.0 + state.hover * 0.55) + p.phase;
      const r = p.r - state.hover * 0.22 + state.pulse * 0.72 + state.audioBass * 0.28;

      const x = Math.cos(ang) * r;
      const z = Math.sin(ang) * r;
      const y = Math.sin(ang * 1.5 + p.phase) * 0.45;

      // Apply clean orbital tilt
      const ty = y * Math.cos(p.tiltX) - z * Math.sin(p.tiltX);
      const tz = y * Math.sin(p.tiltX) + z * Math.cos(p.tiltX);
      const fx = x * Math.cos(p.tiltZ) - ty * Math.sin(p.tiltZ);
      const fy = x * Math.sin(p.tiltZ) + ty * Math.cos(p.tiltZ);

      p.group.position.set(fx, fy, tz);
      p.ring.rotation.x = state.time * 0.9 + i;
      p.ring.rotation.y = state.time * 0.65;
      p.collar.rotation.z = -state.time * 1.1;

      p.coreMat.emissive.setHex(pal[i]);
      p.coreMat.emissiveIntensity = 0.48 + state.hover * 0.25 + state.pulse * 0.6 + state.audioBass * 0.85;
      p.light.color.setHex(pal[i]);
      p.light.intensity = 1.65 + state.pulse * 2.2 + state.audioBass * 2.5;
    });
  }
}
