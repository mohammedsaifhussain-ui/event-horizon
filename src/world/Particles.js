import * as THREE from 'three';

const vertexShader = /* glsl */ `
  uniform float uTime;
  uniform vec3 uLocalMouse;
  uniform float uHover;
  uniform float uPulse;
  uniform float uMouseVel;
  uniform float uAudioBass;
  uniform float uDiskSpeed;
  attribute vec3 aSeed;
  varying float vHeat;
  varying float vAlpha;

  vec3 field(vec3 p) {
    return vec3(
      sin(p.y * 1.25 + uTime * 0.28) + cos(p.z * 1.15 - uTime * 0.21),
      sin(p.z * 1.30 - uTime * 0.24) + cos(p.x * 1.25 + uTime * 0.19),
      sin(p.x * 1.18 + uTime * 0.22) + cos(p.y * 1.38 - uTime * 0.26)
    );
  }

  vec3 curlOffset(vec3 p) {
    float e = 0.24;
    vec3 px1 = field(p + vec3(e, 0.0, 0.0));
    vec3 px0 = field(p - vec3(e, 0.0, 0.0));
    vec3 py1 = field(p + vec3(0.0, e, 0.0));
    vec3 py0 = field(p - vec3(0.0, e, 0.0));
    vec3 pz1 = field(p + vec3(0.0, 0.0, e));
    vec3 pz0 = field(p - vec3(0.0, 0.0, e));
    return vec3(
      (py1.z - py0.z) - (pz1.y - pz0.y),
      (pz1.x - pz0.x) - (px1.z - px0.z),
      (px1.y - px0.y) - (py1.x - py0.x)
    ) / (2.0 * e);
  }

  void main() {
    vec3 base = position;
    float r = length(base.xz);
    float speed = (uDiskSpeed * 0.55 + aSeed.x * 0.2 + uHover * 0.25) / pow(max(r, 0.65), 1.25);
    float ang = atan(base.z, base.x) + uTime * speed;

    vec3 pos = vec3(cos(ang) * r, base.y, sin(ang) * r);

    float life = fract(aSeed.y + uTime * (0.06 + aSeed.z * 0.06));
    float env = sin(life * 3.14159);
    vec3 curl = curlOffset(pos * 0.62);
    pos += curl * (0.16 + aSeed.z * 0.26 + uAudioBass * 0.34) * env;

    pos += normalize(pos + 1e-4) * uPulse * (0.85 / (0.65 + r * 0.35));

    vec3 diff = pos - uLocalMouse;
    float d = length(diff);
    float push = smoothstep(2.0, 0.0, d) * (0.6 + uMouseVel * 0.55);
    pos += normalize(diff + 1e-4) * push;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;
    gl_PointSize = clamp((12.5 * (0.55 + aSeed.z) * (1.0 + uAudioBass * 0.4)) / -mvPos.z, 1.0, 7.0);

    vHeat = clamp(smoothstep(4.2, 1.1, r) * 0.75 + push * 0.42 + uPulse * 0.35, 0.0, 1.0);
    vAlpha = env * smoothstep(4.8, 1.5, r) * smoothstep(0.95, 1.35, r) * 0.18;
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uPalette;
  varying float vHeat;
  varying float vAlpha;

  vec3 rampColor(float t, float mode) {
    vec3 c0 = vec3(0.08, 0.20, 0.32);
    vec3 c1 = vec3(0.82, 0.58, 0.36);
    if (mode >= 0.5 && mode < 1.5) {
      c0 = vec3(0.38, 0.12, 0.08);
      c1 = vec3(0.88, 0.48, 0.22);
    } else if (mode >= 1.5 && mode < 2.5) {
      c0 = vec3(0.06, 0.28, 0.28);
      c1 = vec3(0.38, 0.78, 0.70);
    } else if (mode >= 2.5) {
      c0 = vec3(0.24, 0.14, 0.32);
      c1 = vec3(0.80, 0.50, 0.58);
    }
    return mix(c0, c1, t);
  }

  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float soft = pow(max(1.0 - d * 2.0, 0.0), 2.5);
    gl_FragColor = vec4(rampColor(vHeat, uPalette) * 0.95, soft * vAlpha);
  }
`;

export class Particles {
  constructor(count = 42000) {
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      const r = 1.15 + Math.pow(Math.random(), 1.25) * 3.35;
      const theta = Math.random() * Math.PI * 2;
      const thickness = 0.12 + (r - 1.0) * 0.12;

      positions[i * 3] = Math.cos(theta) * r;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 2.0 * thickness;
      positions[i * 3 + 2] = Math.sin(theta) * r;

      seeds[i * 3] = Math.random();
      seeds[i * 3 + 1] = Math.random();
      seeds[i * 3 + 2] = Math.random();
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));

    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uLocalMouse: { value: new THREE.Vector3() },
        uHover: { value: 0 },
        uPulse: { value: 0 },
        uMouseVel: { value: 0 },
        uAudioBass: { value: 0 },
        uDiskSpeed: { value: 0.9 },
        uPalette: { value: 0 }
      }
    });

    this.mesh = new THREE.Points(geometry, this.material);
    this.mesh.rotation.set(-0.24, 0, 0.14, 'ZXY');
    this._localMouse = new THREE.Vector3();
  }

  update(state) {
    this.mesh.updateMatrixWorld();
    this._localMouse.copy(state.mouseWorld);
    this.mesh.worldToLocal(this._localMouse);

    const u = this.material.uniforms;
    u.uTime.value = state.time;
    u.uLocalMouse.value.copy(this._localMouse);
    u.uHover.value = state.hover;
    u.uPulse.value = state.pulse;
    u.uMouseVel.value = state.mouseVel;
    u.uAudioBass.value = state.audioBass;
    u.uDiskSpeed.value = state.diskSpeed;
    u.uPalette.value = state.palette;
  }
}
