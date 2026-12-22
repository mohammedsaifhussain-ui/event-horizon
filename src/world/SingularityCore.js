import * as THREE from 'three';

const DISK_TILT_X = 0.24;
const DISK_TILT_Z = -0.14;

export function getDiskMatrix() {
  const rx = new THREE.Matrix4().makeRotationX(DISK_TILT_X);
  const rz = new THREE.Matrix4().makeRotationZ(DISK_TILT_Z);
  return new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().multiplyMatrices(rx, rz));
}

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform mat4 uInvProjection;
  uniform mat4 uCamWorld;
  uniform mat3 uDiskMat;
  uniform float uTime;
  uniform float uPalette;
  uniform float uHover;
  uniform float uPulse;
  uniform float uAudioBass;
  uniform float uAudioMid;
  uniform float uLensing;
  uniform float uDiskSpeed;
  uniform int uMaxSteps;

  varying vec2 vUv;

  const float RS = 0.50;
  const float R_IN = 0.92;
  const float R_OUT = 3.95;

  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }

  float hash21(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float noise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = hash31(i);
    float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash31(i + vec3(1.0, 1.0, 1.0));
    return mix(
      mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
      mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
      f.z
    );
  }

  // Eye-safe deep blackbody-inspired color ramps (no blinding white blowout)
  vec3 rampColor(float t, float mode) {
    t = clamp(t, 0.0, 1.0);
    vec3 c0 = vec3(0.025, 0.045, 0.095);
    vec3 c1 = vec3(0.10, 0.34, 0.46);
    vec3 c2 = vec3(0.95, 0.66, 0.38); // OBSIDIAN

    if (mode >= 0.5 && mode < 1.5) {
      c0 = vec3(0.07, 0.02, 0.02);
      c1 = vec3(0.50, 0.14, 0.08);
      c2 = vec3(0.96, 0.54, 0.24); // EMBER
    } else if (mode >= 1.5 && mode < 2.5) {
      c0 = vec3(0.02, 0.06, 0.07);
      c1 = vec3(0.06, 0.38, 0.35);
      c2 = vec3(0.38, 0.80, 0.72); // ABYSS
    } else if (mode >= 2.5) {
      c0 = vec3(0.05, 0.025, 0.08);
      c1 = vec3(0.36, 0.17, 0.40);
      c2 = vec3(0.86, 0.50, 0.58); // DUSK
    }

    return t < 0.52 ? mix(c0, c1, t / 0.52) : mix(c1, c2, (t - 0.52) / 0.48);
  }

  // Schwarzschild null geodesic acceleration: a = -1.5 * rs * h^2 * r / r^5
  vec3 geodesicAcc(vec3 pos, float h2, float rsEff) {
    float r2 = max(dot(pos, pos), 0.01);
    float invR5 = 1.0 / (r2 * r2 * sqrt(r2));
    return -1.5 * rsEff * h2 * pos * invR5;
  }

  vec3 sampleDiskColor(vec3 dp, vec3 drd, float waveR, out float radialMask, out float swirlVal) {
    float rDisk = length(dp.xz);
    radialMask = smoothstep(R_IN, R_IN + 0.24, rDisk) * smoothstep(R_OUT, R_IN + 1.15, rDisk);
    if (radialMask <= 0.001) {
      swirlVal = 0.0;
      return vec3(0.0);
    }

    // Keplerian differential shear: inner gas orbits dramatically faster than outer gas
    float omega = (uDiskSpeed * 0.65 + uHover * 0.22 + uAudioMid * 0.35) / pow(max(rDisk, 0.55), 1.35);
    float ang = atan(dp.z, dp.x) + uTime * omega + 1.85 * log(max(rDisk, 0.4));
    vec3 sw = vec3(cos(ang) * rDisk * 1.35, dp.y * 5.2, sin(ang) * rDisk * 1.35);

    float f1 = noise3(sw);
    float f2 = noise3(sw * 2.4 + vec3(0.0, uTime * 0.12, 0.0));
    float ringLines = 0.5 + 0.5 * sin(rDisk * 14.0 + f1 * 3.8 - uTime * 0.45);
    swirlVal = clamp(f1 * 0.52 + f2 * 0.30 + ringLines * 0.22, 0.0, 1.0);

    // Relativistic Doppler beaming asymmetry + gravitational redshift near ISCO
    vec3 tang = normalize(vec3(-dp.z, 0.0, dp.x) + 1e-5);
    float doppler = dot(tang, -normalize(drd));
    float beta = 0.34 / sqrt(max(rDisk, 0.65));
    float beam = clamp(pow(max(1.0 + beta * doppler, 0.35), 2.6), 0.42, 1.68);
    float gravRed = sqrt(clamp(1.0 - (RS / max(rDisk, RS + 0.04)), 0.12, 1.0));

    float ripple = exp(-pow((rDisk - waveR) / 0.28, 2.0)) * uPulse * 1.2;
    float temp = clamp(
      smoothstep(R_OUT - 0.35, R_IN + 0.12, rDisk) * 0.80
      + swirlVal * 0.26
      + doppler * 0.14
      + ripple * 0.34
      + uAudioBass * 0.18,
      0.0,
      1.0
    );

    return rampColor(temp, uPalette) * beam * (0.72 + 0.45 * gravRed) * (1.22 + ripple + uHover * 0.18);
  }

  // Dual-layer lensed Einstein starfield & subtle galactic band
  vec3 backdrop(vec3 rd, float mode) {
    vec3 drd = uDiskMat * rd;
    float band = pow(1.0 - min(abs(drd.y), 1.0), 3.6);
    float neb = noise3(drd * 2.2 + vec3(0.0, uTime * 0.008, 0.0)) * 0.65
              + noise3(drd * 4.8 - vec3(uTime * 0.01, 0.0, 0.0)) * 0.35;

    vec3 col = vec3(0.006, 0.009, 0.017) + rampColor(0.26 + neb * 0.24, mode) * band * (0.04 + neb * 0.075);

    vec3 g1 = floor(rd * 175.0);
    vec3 f1 = fract(rd * 175.0) - 0.5;
    float h1 = hash31(g1);
    if (h1 > 0.990) {
      float star = smoothstep(0.28, 0.03, length(f1));
      vec3 tint = mix(vec3(0.62, 0.78, 0.98), vec3(0.98, 0.80, 0.62), fract(h1 * 31.7));
      col += tint * star * (0.24 + 0.48 * fract(h1 * 97.3));
    }

    vec3 g2 = floor(rd * 320.0);
    vec3 f2 = fract(rd * 320.0) - 0.5;
    float h2 = hash31(g2);
    if (h2 > 0.986) {
      float star2 = smoothstep(0.32, 0.07, length(f2));
      col += vec3(0.58, 0.66, 0.80) * star2 * 0.16;
    }

    return col;
  }

  void main() {
    vec2 ndc = vUv * 2.0 - 1.0;
    vec4 viewPos = uInvProjection * vec4(ndc, -1.0, 1.0);
    vec3 viewDir = normalize(viewPos.xyz / viewPos.w);
    vec3 ro = uCamWorld[3].xyz;
    vec3 rd = normalize((uCamWorld * vec4(viewDir, 0.0)).xyz);

    float rsEff = RS * (uLensing + uHover * 0.08 + uAudioBass * 0.14);
    float dither = (hash21(gl_FragCoord.xy) - 0.5) * 0.045;
    vec3 p = ro + rd * dither;
    vec3 v = rd;

    // Conserved specific angular momentum h^2 = |p x v|^2
    vec3 hVec = cross(p, v);
    float h2 = dot(hVec, hVec);
    vec3 acc = geodesicAcc(p, h2, rsEff);

    vec3 accum = vec3(0.0);
    float trans = 1.0;
    float minR = 100.0;
    bool hitHorizon = false;
    float waveR = R_IN + (1.0 - uPulse) * 3.1;
    vec3 dpPrev = uDiskMat * p;

    for (int i = 0; i < 96; i++) {
      if (i >= uMaxSteps) break;

      float r = length(p);
      minR = min(minR, r);

      if (r <= rsEff * 1.06) {
        hitHorizon = true;
        break;
      }
      if (r > 14.5 && i > 8) {
        break;
      }

      float speedMag = max(length(v), 1.0);
      float spatialStep = clamp(0.052 + 0.058 * max(r - rsEff, 0.0), 0.052, 0.36);
      float dt = spatialStep / speedMag;

      // Velocity-Verlet symplectic step through curved Schwarzschild spacetime
      vec3 pNext = p + v * dt + 0.5 * acc * dt * dt;
      vec3 accNext = geodesicAcc(pNext, h2, rsEff);
      vec3 vNext = v + 0.5 * (acc + accNext) * dt;

      vec3 dpCurr = uDiskMat * pNext;

      // 1. Exact interpolated equatorial-plane crossing (razor-sharp lensed arch!)
      if (dpPrev.y * dpCurr.y <= 0.0 && abs(dpPrev.y - dpCurr.y) > 1e-5) {
        float tHit = dpPrev.y / (dpPrev.y - dpCurr.y);
        vec3 pCross = mix(dpPrev, dpCurr, clamp(tHit, 0.0, 1.0));
        float rMask, sw;
        vec3 gasCol = sampleDiskColor(pCross, uDiskMat * v, waveR, rMask, sw);
        if (rMask > 0.001) {
          float alpha = clamp(rMask * (0.28 + 0.52 * sw), 0.0, 0.72);
          accum += trans * gasCol * alpha;
          trans *= (1.0 - alpha * 0.74);
        }
      }

      // 2. Soft volumetric corona hovering just above/below the midplane
      float absY = abs(dpCurr.y);
      if (absY < 0.65 && r > R_IN - 0.15 && r < R_OUT + 0.25) {
        float rDisk = length(dpCurr.xz);
        float halfH = 0.05 + max(rDisk - R_IN, 0.0) * 0.058;
        float vert = exp(-pow(absY / halfH, 1.7));
        if (vert > 0.02) {
          float rMask, sw;
          vec3 gasCol = sampleDiskColor(dpCurr, uDiskMat * v, waveR, rMask, sw);
          float alpha = clamp(vert * rMask * smoothstep(0.18, 0.90, sw) * spatialStep * 1.45, 0.0, 0.6);
          accum += trans * gasCol * alpha;
          trans *= (1.0 - alpha * 0.78);
        }
      }

      p = pNext;
      v = vNext;
      acc = accNext;
      dpPrev = dpCurr;
      if (trans < 0.03) break;
    }

    // Crisp eye-safe photon ring hugging the Schwarzschild photon sphere (1.5 * rs)
    float photonR = 1.50 * rsEff;
    float ringBand = exp(-pow((minR - photonR) / 0.055, 2.0));
    vec3 photonCol = rampColor(0.95, uPalette) * ringBand * (0.62 + uHover * 0.25 + uAudioBass * 0.35 + uPulse * 0.4);

    vec3 bg = hitHorizon ? vec3(0.002, 0.003, 0.006) : backdrop(normalize(v), uPalette);
    vec3 color = bg * trans + accum + photonCol * (hitHorizon ? 0.18 : 1.0);

    // Clamp extreme HDR peaks gently so bloom breathes without whiteout
    color = color / (vec3(1.0) + color * 0.32);

    gl_FragColor = vec4(color, 1.0);
  }
`;

export class SingularityCore {
  constructor() {
    this.mesh = new THREE.Group();

    const geo = new THREE.PlaneGeometry(2, 2);
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uInvProjection: { value: new THREE.Matrix4() },
        uCamWorld: { value: new THREE.Matrix4() },
        uDiskMat: { value: getDiskMatrix() },
        uTime: { value: 0 },
        uPalette: { value: 0 },
        uHover: { value: 0 },
        uPulse: { value: 0 },
        uAudioBass: { value: 0 },
        uAudioMid: { value: 0 },
        uLensing: { value: 1.0 },
        uDiskSpeed: { value: 0.9 },
        uMaxSteps: { value: 64 }
      }
    });

    this.quad = new THREE.Mesh(geo, this.material);
    this.quad.frustumCulled = false;
    this.quad.renderOrder = -100;
    this.mesh.add(this.quad);

    // Depth-only shadow occluder matching Schwarzschild apparent shadow envelope (~1.08)
    const occGeo = new THREE.SphereGeometry(1.08, 48, 48);
    const occMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true });
    this.occluder = new THREE.Mesh(occGeo, occMat);
    this.occluder.renderOrder = -50;
    this.mesh.add(this.occluder);
  }

  update(state, camera) {
    const u = this.material.uniforms;
    u.uInvProjection.value.copy(camera.projectionMatrixInverse);
    u.uCamWorld.value.copy(camera.matrixWorld);
    u.uTime.value = state.time;
    u.uPalette.value = state.palette;
    u.uHover.value = state.hover;
    u.uPulse.value = state.pulse;
    u.uAudioBass.value = state.audioBass;
    u.uAudioMid.value = state.audioMid;
    u.uLensing.value = state.lensing;
    u.uDiskSpeed.value = state.diskSpeed;
    const stepMap = [40, 64, 92];
    u.uMaxSteps.value = stepMap[state.quality] ?? 64;
  }
}
