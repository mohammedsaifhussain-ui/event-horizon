import * as THREE from 'three';

export class PeerOrbs {
  constructor() {
    this.mesh = new THREE.Group();
    this.peers = new Map();
    this._raycaster = new THREE.Raycaster();
    this._plane = new THREE.Plane();
    this._camDir = new THREE.Vector3();
    this._origin = new THREE.Vector3();
    this._tmpNdc = new THREE.Vector2();
    this._hit = new THREE.Vector3();
  }

  upsert(id, ndcX, ndcY, pulse = false) {
    let p = this.peers.get(id);
    if (!p) {
      const group = new THREE.Group();
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(0.065, 16, 16),
        new THREE.MeshBasicMaterial({
          color: 0x5eead4,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        })
      );
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.14, 0.008, 8, 28),
        new THREE.MeshBasicMaterial({
          color: 0xd49a5a,
          transparent: true,
          opacity: 0.55,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        })
      );
      group.add(core, ring);
      this.mesh.add(group);
      p = { group, ring, ndcX, ndcY, world: new THREE.Vector3(), lastSeen: performance.now(), flash: 0 };
      this.peers.set(id, p);
    }
    p.ndcX = ndcX;
    p.ndcY = ndcY;
    p.lastSeen = performance.now();
    if (pulse) p.flash = 1.0;
  }

  remove(id) {
    const p = this.peers.get(id);
    if (!p) return;
    this.mesh.remove(p.group);
    p.group.traverse((child) => {
      if (child.geometry) child.geometry.dispose();
      if (child.material) child.material.dispose();
    });
    this.peers.delete(id);
  }

  update(state, camera) {
    const now = performance.now();
    camera.getWorldDirection(this._camDir);
    this._plane.setFromNormalAndCoplanarPoint(this._camDir, this._origin);

    for (const [id, p] of this.peers) {
      if (now - p.lastSeen > 5500) {
        this.remove(id);
        continue;
      }
      this._tmpNdc.set(p.ndcX, p.ndcY);
      this._raycaster.setFromCamera(this._tmpNdc, camera);
      if (this._raycaster.ray.intersectPlane(this._plane, this._hit)) {
        p.world.lerp(this._hit, 0.16);
        p.group.position.copy(p.world);
      }
      p.ring.lookAt(camera.position);
      p.flash = Math.max(0, p.flash - 0.04);
      const s = 1.0 + p.flash * 2.2;
      p.ring.scale.setScalar(s);
    }
  }
}
