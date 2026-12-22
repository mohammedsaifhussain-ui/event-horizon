import * as THREE from 'three';

const PALETTES = [
  { near: new THREE.Color('#6ca8b8'), far: new THREE.Color('#273a4f'), joint: new THREE.Color('#d49a5a') }, // OBSIDIAN
  { near: new THREE.Color('#c87644'), far: new THREE.Color('#471d18'), joint: new THREE.Color('#e08a52') }, // EMBER
  { near: new THREE.Color('#4ca89c'), far: new THREE.Color('#133336'), joint: new THREE.Color('#66cbb8') }, // ABYSS
  { near: new THREE.Color('#b07085'), far: new THREE.Color('#2d1b36'), joint: new THREE.Color('#d08ca0') }  // DUSK
];

export const POLYTOPE_NAMES = ['8-CELL', '16-CELL', '24-CELL'];

function buildTesseract() {
  const verts = [];
  for (let i = 0; i < 16; i++) {
    verts.push([i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1, i & 8 ? 1 : -1]);
  }
  const edges = [];
  for (let i = 0; i < 16; i++) {
    for (let j = i + 1; j < 16; j++) {
      const d = i ^ j;
      if ((d & (d - 1)) === 0) edges.push([i, j]);
    }
  }
  return { verts, edges }; // 16v, 32e, circumradius = 2
}

function build16Cell() {
  const verts = [];
  for (let axis = 0; axis < 4; axis++) {
    for (const s of [-2, 2]) {
      const v = [0, 0, 0, 0];
      v[axis] = s;
      verts.push(v);
    }
  }
  const edges = [];
  for (let i = 0; i < verts.length; i++) {
    for (let j = i + 1; j < verts.length; j++) {
      const dot = verts[i][0] * verts[j][0] + verts[i][1] * verts[j][1] + verts[i][2] * verts[j][2] + verts[i][3] * verts[j][3];
      if (dot > -3.9) edges.push([i, j]);
    }
  }
  return { verts, edges }; // 8v, 24e, circumradius = 2
}

function build24Cell() {
  const s = Math.SQRT2;
  const verts = [];
  for (let a = 0; a < 4; a++) {
    for (let b = a + 1; b < 4; b++) {
      for (const sa of [-s, s]) {
        for (const sb of [-s, s]) {
          const v = [0, 0, 0, 0];
          v[a] = sa;
          v[b] = sb;
          verts.push(v);
        }
      }
    }
  }
  const edges = [];
  for (let i = 0; i < verts.length; i++) {
    for (let j = i + 1; j < verts.length; j++) {
      let d2 = 0;
      for (let k = 0; k < 4; k++) {
        const diff = verts[i][k] - verts[j][k];
        d2 += diff * diff;
      }
      if (Math.abs(d2 - 4.0) < 0.05) edges.push([i, j]);
    }
  }
  return { verts, edges }; // 24v, 96e, circumradius = 2
}

export class Hypercube4D {
  constructor() {
    this.mesh = new THREE.Group();
    this.polytopes = [buildTesseract(), build16Cell(), build24Cell()];
    this.activeIdx = 0;
    this._morphPop = 0;

    // Pre-allocated to max 24-cell capacity (96 struts, 24 joints)
    const strutGeo = new THREE.CylinderGeometry(1, 1, 1, 10, 1);
    const strutMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      metalness: 0.9,
      roughness: 0.22,
      clearcoat: 0.65,
      clearcoatRoughness: 0.18,
      envMapIntensity: 1.9
    });
    this.struts = new THREE.InstancedMesh(strutGeo, strutMat, 96);

    const jointGeo = new THREE.IcosahedronGeometry(1, 1);
    const jointMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      metalness: 0.92,
      roughness: 0.15,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
      envMapIntensity: 2.25
    });
    this.joints = new THREE.InstancedMesh(jointGeo, jointMat, 24);

    // Initialize full instanceColor buffers on frame 0
    const initCol = new THREE.Color('#6ca8b8');
    for (let i = 0; i < 96; i++) this.struts.setColorAt(i, initCol);
    for (let i = 0; i < 24; i++) this.joints.setColorAt(i, initCol);

    this.mesh.add(this.struts, this.joints);

    this._dummy = new THREE.Object3D();
    this._up = new THREE.Vector3(0, 1, 0);
    this._dir = new THREE.Vector3();
    this._p1 = new THREE.Vector3();
    this._p2 = new THREE.Vector3();
    this._tmpCol = new THREE.Color();
    this._projected = new Array(24).fill(null).map(() => ({ p: new THREE.Vector3(), w: 0 }));

    this.angleW = 0;
  }

  setPolytope(idx) {
    const next = ((idx % this.polytopes.length) + this.polytopes.length) % this.polytopes.length;
    if (next !== this.activeIdx) {
      this.activeIdx = next;
      this._morphPop = 1.0;
    }
  }

  update(state) {
    if (typeof state.polytope === 'number') this.setPolytope(state.polytope);
    this._morphPop = Math.max(0, this._morphPop - state.dt * 2.4);

    const active = this.polytopes[this.activeIdx];
    this.struts.count = active.edges.length;
    this.joints.count = active.verts.length;

    const dt = Math.min(state.dt || 0.016, 0.05);
    const speed = state.wSpeed * (1.0 + state.hover * 0.85 + state.pulse * 1.5 + state.audioMid * 0.75);
    this.angleW += dt * speed;

    const aXW = this.angleW + state.mouse.x * 0.75;
    const aYW = this.angleW * 0.71 + state.mouse.y * 0.75;
    const aZW = this.angleW * 0.43;

    const cXW = Math.cos(aXW), sXW = Math.sin(aXW);
    const cYW = Math.cos(aYW), sYW = Math.sin(aYW);
    const cZW = Math.cos(aZW), sZW = Math.sin(aZW);

    const popBoost = this._morphPop * 0.38;
    const scale = 5.05 + state.hover * 0.18 + state.pulse * 0.28 + state.audioBass * 0.24 + popBoost;
    const dist4D = 4.25;
    const pal = PALETTES[state.palette % PALETTES.length];
    const thinFactor = this.activeIdx === 2 ? 0.68 : 1.0; // sleeker titanium rods for dense 96-edge 24-cell

    for (let i = 0; i < active.verts.length; i++) {
      let [x, y, z, w] = active.verts[i];

      let tx = x * cXW - w * sXW;
      let tw = x * sXW + w * cXW;
      x = tx; w = tw;

      let ty = y * cYW - w * sYW;
      tw = y * sYW + w * cYW;
      y = ty; w = tw;

      let tz = z * cZW - w * sZW;
      tw = z * sZW + w * cZW;
      z = tz; w = tw;

      const factor = scale / (dist4D - w);
      const px = x * factor;
      const py = y * factor;
      const pz = z * factor;

      this._projected[i].p.set(px, py, pz);
      this._projected[i].w = w;

      const wNorm = THREE.MathUtils.clamp((w + 1.6) / 3.2, 0, 1);
      const jr = (0.032 + wNorm * 0.04) * thinFactor * (1.0 + state.hover * 0.2 + state.audioBass * 0.42);

      this._dummy.position.set(px, py, pz);
      this._dummy.quaternion.identity();
      this._dummy.scale.setScalar(jr);
      this._dummy.updateMatrix();
      this.joints.setMatrixAt(i, this._dummy.matrix);

      this._tmpCol.lerpColors(pal.far, pal.joint, 0.35 + wNorm * 0.65);
      this.joints.setColorAt(i, this._tmpCol);
    }

    for (let e = 0; e < active.edges.length; e++) {
      const [i, j] = active.edges[e];
      const v1 = this._projected[i];
      const v2 = this._projected[j];

      this._p1.copy(v1.p);
      this._p2.copy(v2.p);
      this._dir.subVectors(this._p2, this._p1);
      const len = this._dir.length();

      if (len < 1e-4) {
        this._dummy.scale.set(0, 0, 0);
      } else {
        this._dir.divideScalar(len);
        this._dummy.position.addVectors(this._p1, this._p2).multiplyScalar(0.5);
        this._dummy.quaternion.setFromUnitVectors(this._up, this._dir);
        const wAvg = (v1.w + v2.w) * 0.5;
        const wNorm = THREE.MathUtils.clamp((wAvg + 1.6) / 3.2, 0, 1);
        const thick = (0.011 + wNorm * 0.022) * thinFactor * (1.0 + state.hover * 0.2 + state.audioBass * 0.35);
        this._dummy.scale.set(thick, len, thick);

        this._tmpCol.lerpColors(pal.far, pal.near, wNorm);
        this.struts.setColorAt(e, this._tmpCol);
      }

      this._dummy.updateMatrix();
      this.struts.setMatrixAt(e, this._dummy.matrix);
    }

    this.struts.instanceMatrix.needsUpdate = true;
    this.joints.instanceMatrix.needsUpdate = true;
    if (this.struts.instanceColor) this.struts.instanceColor.needsUpdate = true;
    if (this.joints.instanceColor) this.joints.instanceColor.needsUpdate = true;
  }
}
