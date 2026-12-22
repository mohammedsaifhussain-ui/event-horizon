import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const CinematicPass = {
  uniforms: {
    tDiffuse: { value: null },
    uShift: { value: 0.0012 },
    uTime: { value: 0 }
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uShift;
    uniform float uTime;
    varying vec2 vUv;

    float hash(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec2 dir = vUv - 0.5;
      float dist = length(dir);
      vec2 off = dir * dist * uShift;

      float r = texture2D(tDiffuse, vUv + off).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, vUv - off).b;

      vec3 col = max(vec3(r, g, b), 0.0);

      // Soft optical vignette preserving deep-dark depth
      col *= smoothstep(1.22, 0.32, dist);

      // Subtle anti-banding film grain
      float grain = (hash(vUv * 920.0 + fract(uTime * 19.7)) - 0.5) * 0.012;
      col = max(col + grain, 0.0);

      gl_FragColor = vec4(col, 1.0);
    }
  `
};

export class PostFX {
  constructor(renderer, scene, camera) {
    const size = new THREE.Vector2();
    renderer.getDrawingBufferSize(size);

    // HalfFloatType prevents 8-bit dark gradient banding and preserves true HDR bloom peaks
    const hdrTarget = new THREE.WebGLRenderTarget(
      Math.max(1, size.x),
      Math.max(1, size.y),
      { type: THREE.HalfFloatType }
    );

    this.composer = new EffectComposer(renderer, hdrTarget);
    this.composer.setPixelRatio(renderer.getPixelRatio());
    this.composer.addPass(new RenderPass(scene, camera));

    this.bloom = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.28, // restrained eye-safe glow
      0.58, // broad silky halo
      0.72  // HDR threshold: only hot inner plasma blooms
    );
    this.composer.addPass(this.bloom);

    this.cinematic = new ShaderPass(CinematicPass);
    this.composer.addPass(this.cinematic);
    this.composer.addPass(new OutputPass());
  }

  update(state) {
    this.cinematic.uniforms.uTime.value = state.time;
    const shift = 0.0009 + state.mouseVel * 0.015 + state.pulse * 0.014 + state.audioBass * 0.006;
    this.cinematic.uniforms.uShift.value = THREE.MathUtils.lerp(
      this.cinematic.uniforms.uShift.value,
      shift,
      0.14
    );
    this.bloom.strength = 0.24 + state.hover * 0.09 + state.pulse * 0.16 + state.audioBass * 0.18;
  }

  resize(w, h, pixelRatio) {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(w, h);
    this.bloom.setSize(w, h);
  }

  render() {
    this.composer.render();
  }
}
