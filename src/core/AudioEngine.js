export class AudioEngine {
  constructor() {
    this.mode = 'off'; // 'off' | 'synth' | 'mic'
    this.ctx = null;
    this.analyser = null;
    this.bins = null;
    this.nodes = [];
    this.stream = null;
    this.masterGain = null;
    this.filter = null;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
  }

  _ensureContext() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.82;
      this.bins = new Uint8Array(this.analyser.frequencyBinCount);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  stop() {
    for (const n of this.nodes) {
      try { if (n.stop) n.stop(); } catch {}
      try { n.disconnect(); } catch {}
    }
    this.nodes = [];
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.masterGain = null;
    this.filter = null;
    this.mode = 'off';
  }

  async setMode(nextMode) {
    this.stop();
    if (nextMode === 'off') return 'off';

    this._ensureContext();

    if (nextMode === 'synth') {
      const now = this.ctx.currentTime;
      const master = this.ctx.createGain();
      master.gain.setValueAtTime(0.0001, now);
      master.gain.exponentialRampToValueAtTime(0.16, now + 0.8);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(260, now);
      filter.Q.value = 3.2;

      const delay = this.ctx.createDelay();
      delay.delayTime.value = 0.38;
      const feedback = this.ctx.createGain();
      feedback.gain.value = 0.36;

      // Dark minor-9th ambient drone (A1, E2, C3, G3)
      const freqs = [
        { f: 55.0, type: 'sine', g: 0.48 },
        { f: 82.41, type: 'triangle', g: 0.24 },
        { f: 130.81, type: 'sawtooth', g: 0.14 },
        { f: 196.0, type: 'triangle', g: 0.1 }
      ];

      freqs.forEach(({ f, type, g }) => {
        const osc = this.ctx.createOscillator();
        const og = this.ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(f, now);
        og.gain.value = g;
        osc.connect(og).connect(filter);
        osc.start(now);
        this.nodes.push(osc, og);
      });

      filter.connect(master);
      filter.connect(delay);
      delay.connect(feedback);
      feedback.connect(delay);
      delay.connect(master);

      master.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      this.masterGain = master;
      this.filter = filter;
      this.nodes.push(filter, delay, feedback, master);
      this.mode = 'synth';
      return 'synth';
    }

    if (nextMode === 'mic') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const src = this.ctx.createMediaStreamSource(stream);
        src.connect(this.analyser);
        this.stream = stream;
        this.nodes.push(src);
        this.mode = 'mic';
        return 'mic';
      } catch {
        this.mode = 'off';
        return 'denied';
      }
    }
    return 'off';
  }

  triggerPulse() {
    if (this.mode !== 'synth' || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.55);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.32, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.75);
  }

  update(wSpeed, hover) {
    if (this.mode === 'off' || !this.analyser || !this.bins) {
      this.bass *= 0.88;
      this.mid *= 0.88;
      this.high *= 0.88;
      return;
    }

    if (this.filter && this.ctx) {
      const targetFreq = 190 + wSpeed * 220 + hover * 340;
      this.filter.frequency.setTargetAtTime(targetFreq, this.ctx.currentTime, 0.12);
    }

    this.analyser.getByteFrequencyData(this.bins);
    let b = 0, m = 0, h = 0;
    for (let i = 0; i < 8; i++) b += this.bins[i];
    for (let i = 8; i < 32; i++) m += this.bins[i];
    for (let i = 32; i < 80; i++) h += this.bins[i];

    this.bass += ((b / (8 * 255)) - this.bass) * 0.2;
    this.mid += ((m / (24 * 255)) - this.mid) * 0.18;
    this.high += ((h / (48 * 255)) - this.high) * 0.16;
  }
}
