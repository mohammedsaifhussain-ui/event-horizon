import * as THREE from 'three';

export const CAMERA_PRESETS = [
  { name: 'HORIZON', pos: [0.35, 1.05, 7.6], target: [0, 0, 0] },
  { name: 'POLAR',   pos: [0.0, 7.2, 2.3],   target: [0, 0, 0] },
  { name: 'CAGE',    pos: [2.75, 0.78, 3.85], target: [0, 0, 0] },
  { name: 'DRIFT',   pos: [-3.4, 2.15, 9.2], target: [0, 0, 0] }
];

export class CameraRig {
  constructor(camera, controls, onChange) {
    this.camera = camera;
    this.controls = controls;
    this.onChange = onChange;

    this.activePreset = 0;
    this.autoDirector = false;
    this.transitioning = false;
    this._t = 0;
    this._duration = 1.15;
    this._autoTimer = 0;
    this._startPos = new THREE.Vector3();
    this._endPos = new THREE.Vector3();
    this._startTarget = new THREE.Vector3();
    this._endTarget = new THREE.Vector3();

    this.controls.addEventListener('start', () => {
      // User always wins immediately on drag or scroll
      if (this.transitioning || this.autoDirector) {
        this.transitioning = false;
        this.autoDirector = false;
        this.controls.autoRotate = false;
        this.onChange?.(this.activePreset, this.autoDirector);
      }
    });
  }

  goTo(index) {
    const i = ((index % CAMERA_PRESETS.length) + CAMERA_PRESETS.length) % CAMERA_PRESETS.length;
    const p = CAMERA_PRESETS[i];
    this.activePreset = i;
    this._startPos.copy(this.camera.position);
    this._endPos.set(...p.pos);
    this._startTarget.copy(this.controls.target);
    this._endTarget.set(...p.target);
    this._t = 0;
    this._autoTimer = 0;
    this.transitioning = true;
    this.onChange?.(this.activePreset, this.autoDirector);
  }

  toggleAuto() {
    this.autoDirector = !this.autoDirector;
    this.controls.autoRotate = this.autoDirector;
    this.controls.autoRotateSpeed = 0.65;
    this._autoTimer = 0;
    this.onChange?.(this.activePreset, this.autoDirector);
    return this.autoDirector;
  }

  update(dt) {
    if (this.transitioning) {
      this._t += dt / this._duration;
      const u = Math.min(this._t, 1.0);
      const ease = 1.0 - Math.pow(1.0 - u, 3.0);
      this.camera.position.lerpVectors(this._startPos, this._endPos, ease);
      this.controls.target.lerpVectors(this._startTarget, this._endTarget, ease);
      if (u >= 1.0) this.transitioning = false;
    } else if (this.autoDirector) {
      this._autoTimer += dt;
      if (this._autoTimer > 9.5) {
        this.goTo((this.activePreset + 1) % CAMERA_PRESETS.length);
      }
    }
  }
}
