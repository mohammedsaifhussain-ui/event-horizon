import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { PostFX } from './PostFX.js';
import { AudioEngine } from './AudioEngine.js';
import { CameraRig } from './CameraRig.js';
import { createStudioEnvironment } from '../world/Environment.js';

export class Engine {
  constructor(canvas, peerOrbs) {
    this.peerOrbs = peerOrbs;
    this.clientId = Math.random().toString(36).slice(2, 10);
    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.1, 100);
    this.camera.position.set(0.35, 1.05, 7.6);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.92;

    this.scene.environment = createStudioEnvironment(this.renderer);
    const keyLight = new THREE.DirectionalLight(0xb8d4e8, 1.35);
    keyLight.position.set(4, 6, 5);
    const rimLight = new THREE.DirectionalLight(0xd49a5a, 0.85);
    rimLight.position.set(-5, -2, -4);
    this.scene.add(keyLight, rimLight);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.05;
    this.controls.minDistance = 2.9;
    this.controls.maxDistance = 13.0;
    this.controls.enablePan = false;

    this.cameraRig = new CameraRig(this.camera, this.controls, (idx, isAuto) => {
      document.querySelectorAll('#camBar [data-cam]').forEach((b) => {
        b.classList.toggle('active', parseInt(b.dataset.cam, 10) === idx);
      });
      const autoBtn = document.getElementById('autoBtn');
      if (autoBtn) autoBtn.classList.toggle('active', isAuto);
    });

    this.postFX = new PostFX(this.renderer, this.scene, this.camera);
    this.audio = new AudioEngine();
    this.clock = new THREE.Clock();
    this.raycaster = new THREE.Raycaster();

    this.mouse = new THREE.Vector2(0, 0);
    this.targetMouse = new THREE.Vector2(0, 0);
    this.prevMouse = new THREE.Vector2(0, 0);
    this.mouseWorld = new THREE.Vector3();
    this.mouseVel = 0;
    this.hover = 0;
    this.pulse = 0;
    this.palette = 0;
    this.polytope = 0;
    this.wSpeed = 0.45;
    this.exposure = 0.92;
    this.lensing = 1.0;
    this.diskSpeed = 0.9;
    this.quality = 1;
    this.localPulses = 0;
    this._lastCursorPush = 0;

    this._origin = new THREE.Vector3(0, 0, 0);
    this._camDir = new THREE.Vector3();
    this._dragPlane = new THREE.Plane();
    this.updatables = [];

    this._fpsEl = document.getElementById('fps');
    this._cursorEl = document.getElementById('cursor');
    this._backendEl = document.getElementById('backend');
    this._peersEl = document.getElementById('peers');
    this._memEl = document.getElementById('mem');
    this._shocksEl = document.getElementById('shocks');
    this._frames = 0;
    this._lastFpsTime = performance.now();

    this._bindUI();
    this._connectBackend();
  }

  _applyPreset(data) {
    if (typeof data.palette === 'number') this._setPalette(data.palette, false);
    if (typeof data.polytope === 'number') this._setPolytope(data.polytope, false);
    const map = [
      ['wSpeed', (v) => (this.wSpeed = v)],
      ['exposure', (v) => { this.exposure = v; this.renderer.toneMappingExposure = v; }],
      ['lensing', (v) => (this.lensing = v)],
      ['diskSpeed', (v) => (this.diskSpeed = v)]
    ];
    for (const [id, fn] of map) {
      if (typeof data[id] === 'number') {
        fn(data[id]);
        const el = document.getElementById(id);
        if (el) el.value = data[id];
      }
    }
    if (typeof data.quality === 'number') this._setQuality(data.quality);
    if (typeof data.totalShockwaves === 'number') {
      this.localPulses = data.totalShockwaves;
      if (this._shocksEl) this._shocksEl.textContent = `${this.localPulses} PULSES`;
    }
  }

  _setPalette(idx, pulse = true) {
    this.palette = ((idx % 4) + 4) % 4;
    if (pulse) this.pulse = Math.max(this.pulse, 0.55);
    document.querySelectorAll('#palettes [data-p]').forEach((b) => {
      b.classList.toggle('active', parseInt(b.dataset.p, 10) === this.palette);
    });
  }

  _setPolytope(idx, pulse = true) {
    this.polytope = ((idx % 3) + 3) % 3;
    if (pulse) this.pulse = Math.max(this.pulse, 0.45);
    document.querySelectorAll('#polytopes [data-poly]').forEach((b) => {
      b.classList.toggle('active', parseInt(b.dataset.poly, 10) === this.polytope);
    });
  }

  _setQuality(idx) {
    this.quality = Math.max(0, Math.min(2, idx));
    document.querySelectorAll('.qual').forEach((b) => {
      b.classList.toggle('active', parseInt(b.dataset.q, 10) === this.quality);
    });
  }

  _captureScreenshot() {
    this.postFX.render();
    const link = document.createElement('a');
    link.download = `event-horizon-4d-${Date.now()}.png`;
    link.href = this.renderer.domElement.toDataURL('image/png');
    link.click();
  }

  _bindUI() {
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('pointermove', (e) => {
      const nx = (e.clientX / window.innerWidth) * 2 - 1;
      const ny = -(e.clientY / window.innerHeight) * 2 + 1;
      this.targetMouse.set(nx, ny);
      if (this._cursorEl) {
        this._cursorEl.style.left = `${e.clientX}px`;
        this._cursorEl.style.top = `${e.clientY}px`;
      }
      const now = performance.now();
      if (now - this._lastCursorPush > 65) {
        this._lastCursorPush = now;
        fetch('/api/cursor', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: this.clientId, x: nx, y: ny })
        }).catch(() => {});
      }
    });

    document.querySelectorAll('.chrome').forEach((el) => {
      if (el.id !== 'hud' && el.id !== 'hint') {
        el.addEventListener('pointerdown', (e) => e.stopPropagation());
      }
    });

    this.renderer.domElement.addEventListener('pointerdown', () => {
      this.pulse = 1.0;
      this.localPulses++;
      this.audio.triggerPulse();
      if (this._shocksEl) this._shocksEl.textContent = `${this.localPulses} PULSES`;
      fetch('/api/click', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: this.clientId, x: this.targetMouse.x, y: this.targetMouse.y })
      }).catch(() => {});
    });

    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'BUTTON')) return;
      if (e.code === 'Space') { e.preventDefault(); this._setPalette(this.palette + 1); }
      else if (e.key === '1') this.cameraRig.goTo(0);
      else if (e.key === '2') this.cameraRig.goTo(1);
      else if (e.key === '3') this.cameraRig.goTo(2);
      else if (e.key === '4') this.cameraRig.goTo(3);
      else if (e.key.toLowerCase() === 'a') this.cameraRig.toggleAuto();
      else if (e.key.toLowerCase() === 'q') this._setPolytope(this.polytope + 1);
      else if (e.key.toLowerCase() === 'h') document.body.classList.toggle('hud-hidden');
      else if (e.key.toLowerCase() === 'p') this._captureScreenshot();
    });

    document.querySelectorAll('#palettes [data-p]').forEach((b) => {
      b.addEventListener('click', () => this._setPalette(parseInt(b.dataset.p, 10)));
    });
    document.querySelectorAll('#polytopes [data-poly]').forEach((b) => {
      b.addEventListener('click', () => this._setPolytope(parseInt(b.dataset.poly, 10)));
    });
    document.querySelectorAll('#camBar [data-cam]').forEach((b) => {
      b.addEventListener('click', () => this.cameraRig.goTo(parseInt(b.dataset.cam, 10)));
    });
    document.getElementById('autoBtn')?.addEventListener('click', () => this.cameraRig.toggleAuto());
    document.querySelectorAll('.qual').forEach((b) => {
      b.addEventListener('click', () => this._setQuality(parseInt(b.dataset.q, 10)));
    });
    document.querySelectorAll('.aud').forEach((b) => {
      b.addEventListener('click', async () => {
        const res = await this.audio.setMode(b.dataset.a);
        document.querySelectorAll('.aud').forEach((btn) => {
          btn.classList.toggle('active', btn.dataset.a === (res === 'denied' ? 'off' : b.dataset.a));
        });
      });
    });

    const bindRange = (id, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('input', (e) => fn(parseFloat(e.target.value)));
    };
    bindRange('lensing', (v) => (this.lensing = v));
    bindRange('diskSpeed', (v) => (this.diskSpeed = v));
    bindRange('wSpeed', (v) => (this.wSpeed = v));
    bindRange('exposure', (v) => { this.exposure = v; this.renderer.toneMappingExposure = v; });

    document.getElementById('shotBtn')?.addEventListener('click', () => this._captureScreenshot());

    const saveBtn = document.getElementById('saveBtn');
    if (saveBtn) {
      saveBtn.addEventListener('click', async () => {
        saveBtn.textContent = 'SYNCING...';
        try {
          const r = await fetch('/api/preset', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: this.clientId,
              palette: this.palette,
              polytope: this.polytope,
              wSpeed: this.wSpeed,
              exposure: this.exposure,
              lensing: this.lensing,
              diskSpeed: this.diskSpeed,
              quality: this.quality
            })
          });
          saveBtn.textContent = r.ok ? 'SYNCED ALL TABS' : 'LOCAL MODE';
        } catch {
          saveBtn.textContent = 'LOCAL MODE';
        }
        setTimeout(() => (saveBtn.textContent = 'SAVE SYNC'), 1200);
      });
    }
  }

  _connectBackend() {
    try {
      const es = new EventSource(`/api/stream?id=${encodeURIComponent(this.clientId)}`);
      es.addEventListener('init', (e) => {
        const d = JSON.parse(e.data);
        this._applyPreset(d);
        if (this._backendEl) this._backendEl.textContent = 'API LIVE';
        if (this._peersEl) this._peersEl.textContent = `${d.peers} ${d.peers === 1 ? 'PEER' : 'PEERS'}`;
        if (this._memEl) this._memEl.textContent = `RAM ${d.memUsedPct}%`;
      });
      es.addEventListener('heartbeat', (e) => {
        const d = JSON.parse(e.data);
        if (this._backendEl) this._backendEl.textContent = 'API LIVE';
        if (this._peersEl) this._peersEl.textContent = `${d.peers} ${d.peers === 1 ? 'PEER' : 'PEERS'}`;
        if (this._memEl) this._memEl.textContent = `RAM ${d.memUsedPct}%`;
        if (this._shocksEl && typeof d.totalShockwaves === 'number') {
          this.localPulses = d.totalShockwaves;
          this._shocksEl.textContent = `${this.localPulses} PULSES`;
        }
      });
      es.addEventListener('peers', (e) => {
        const d = JSON.parse(e.data);
        if (this._peersEl) this._peersEl.textContent = `${d.peers} ${d.peers === 1 ? 'PEER' : 'PEERS'}`;
      });
      es.addEventListener('peerLeave', (e) => {
        const d = JSON.parse(e.data);
        this.peerOrbs?.remove(d.id);
        if (this._peersEl) this._peersEl.textContent = `${d.peers} ${d.peers === 1 ? 'PEER' : 'PEERS'}`;
      });
      es.addEventListener('cursor', (e) => {
        const d = JSON.parse(e.data);
        if (d.id && d.id !== this.clientId) this.peerOrbs?.upsert(d.id, d.x, d.y, false);
      });
      es.addEventListener('pulse', (e) => {
        const d = JSON.parse(e.data);
        this.pulse = 1.0;
        this.audio.triggerPulse();
        if (d.id && d.id !== this.clientId) this.peerOrbs?.upsert(d.id, d.x, d.y, true);
        if (this._shocksEl && typeof d.totalShockwaves === 'number') {
          this.localPulses = d.totalShockwaves;
          this._shocksEl.textContent = `${this.localPulses} PULSES`;
        }
      });
      es.addEventListener('preset', (e) => this._applyPreset(JSON.parse(e.data)));
      es.onerror = () => {
        if (this._backendEl) this._backendEl.textContent = 'LOCAL';
      };
    } catch {
      if (this._backendEl) this._backendEl.textContent = 'LOCAL';
    }
  }

  add(entity) {
    this.scene.add(entity.mesh);
    if (entity.update) this.updatables.push(entity);
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const pr = Math.min(window.devicePixelRatio, 1.75);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    this.postFX.resize(w, h, pr);
  }

  start() {
    const tick = () => {
      requestAnimationFrame(tick);
      const dt = Math.min(this.clock.getDelta(), 0.05);
      const elapsed = this.clock.elapsedTime;

      this.cameraRig.update(dt);
      this.controls.update();
      this.camera.updateMatrixWorld();

      this.prevMouse.copy(this.mouse);
      this.mouse.lerp(this.targetMouse, 0.09);
      const vel = this.mouse.distanceTo(this.prevMouse) * 18.0;
      this.mouseVel = THREE.MathUtils.lerp(this.mouseVel, Math.min(vel, 1.5), 0.14);

      this.raycaster.setFromCamera(this.targetMouse, this.camera);
      const isHovering = this.raycaster.ray.distanceToPoint(this._origin) < 1.35;
      this.hover = THREE.MathUtils.lerp(this.hover, isHovering ? 1.0 : 0.0, 0.08);
      if (this._cursorEl) this._cursorEl.classList.toggle('hover', isHovering);

      this.camera.getWorldDirection(this._camDir);
      this._dragPlane.setFromNormalAndCoplanarPoint(this._camDir, this._origin);
      this.raycaster.ray.intersectPlane(this._dragPlane, this.mouseWorld);

      this.pulse = THREE.MathUtils.lerp(this.pulse, 0.0, 0.045);
      this.audio.update(this.wSpeed, this.hover);

      const state = {
        dt,
        time: elapsed,
        mouse: this.mouse,
        mouseWorld: this.mouseWorld,
        mouseVel: this.mouseVel,
        hover: this.hover,
        pulse: this.pulse,
        palette: this.palette,
        polytope: this.polytope,
        wSpeed: this.wSpeed,
        lensing: this.lensing,
        diskSpeed: this.diskSpeed,
        quality: this.quality,
        audioBass: this.audio.bass,
        audioMid: this.audio.mid
      };

      for (const obj of this.updatables) obj.update(state, this.camera);
      this.postFX.update(state);
      this.postFX.render();

      this._frames++;
      const now = performance.now();
      if (now - this._lastFpsTime >= 500) {
        const fps = Math.round((this._frames * 1000) / (now - this._lastFpsTime));
        if (this._fpsEl) this._fpsEl.textContent = `${fps} FPS`;
        this._frames = 0;
        this._lastFpsTime = now;
      }
    };
    tick();
  }
}
