/**
 * PRISM SHIFT by OJDub — Procedural Web Audio Synthesizer & Safe Haptics
 * Zero external audio assets.
 */

const PENTATONIC_HZ = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51, 1567.98];

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('prism_muted') === '1';
    this.zenNodes = null;
    this.noiseBuffer = null;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this._buildNoiseBuffer();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  _buildNoiseBuffer() {
    if (!this.ctx) return;
    const len = Math.floor(this.ctx.sampleRate * 0.25);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    localStorage.setItem('prism_muted', this.muted ? '1' : '0');
    if (this.muted) this.setZenDrone(false);
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  vibrate(pattern) {
    try {
      if (typeof navigator === 'undefined') return;
      // Vibration needs a prior tap; skip it on unattended autoplay (shared deep links)
      if (navigator.userActivation && navigator.userActivation.hasBeenActive === false) return;
      if (typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern);
      }
    } catch {
      // Safely ignored on iOS Safari / restricted webviews
    }
  }

  playRotate() {
    this.vibrate(12);
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    // 1. High-pass filtered noise click (detent snap)
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(1800, now);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.024);
      src.connect(hp).connect(gain).connect(this.ctx.destination);
      src.start(now);
      src.stop(now + 0.025);
    }

    // 2. 180Hz sine thump
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(180, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.045);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.18, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.048);
    osc.connect(og).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  playSlide() {
    this.vibrate(12);
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 3.2;
      bp.frequency.setValueAtTime(340, now);
      bp.frequency.exponentialRampToValueAtTime(1100, now + 0.09);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.01, now);
      g.gain.linearRampToValueAtTime(0.14, now + 0.025);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      src.connect(bp).connect(g).connect(this.ctx.destination);
      src.start(now);
      src.stop(now + 0.12);
    }

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(330, now + 0.08);
    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(0.08, now);
    g2.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(g2).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  playLockedTap() {
    this.vibrate([8, 25, 8]);
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(85, now + 0.06);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.06, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  playBeamLock() {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [659.25, 783.99, 1046.5]; // Cheerful critter chirp chord!
    notes.forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq * 0.92, now + i * 0.03);
      osc.frequency.exponentialRampToValueAtTime(freq, now + i * 0.03 + 0.04);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now + i * 0.03);
      g.gain.linearRampToValueAtTime(0.065, now + i * 0.03 + 0.025);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.03 + 0.22);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(now + i * 0.03);
      osc.stop(now + i * 0.03 + 0.24);
    });
  }

  playCascadeStep(stepIndex = 0, flowMultiplier = 1) {
    if (stepIndex === 0) {
      this.vibrate([20, 40, 60]);
    }
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const baseFreq = PENTATONIC_HZ[stepIndex % PENTATONIC_HZ.length];
    const pitchBoost = 1 + Math.max(0, flowMultiplier - 1) * 0.075;
    const freq = baseFreq * pitchBoost;

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);

    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(freq * 1.5, now);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(0.001, now);
    g2.gain.linearRampToValueAtTime(0.04, now + 0.015);
    g2.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    osc.connect(g).connect(this.ctx.destination);
    sub.connect(g2).connect(this.ctx.destination);
    osc.start(now);
    sub.start(now);
    osc.stop(now + 0.25);
    sub.stop(now + 0.25);
  }

  playBlitzTick(secondsRemaining) {
    if (secondsRemaining <= 10) {
      this.vibrate(8);
    }
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const urgent = secondsRemaining <= 4;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(urgent ? 980 : 720, now);
    osc.frequency.exponentialRampToValueAtTime(urgent ? 520 : 420, now + 0.045);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(urgent ? 0.11 : 0.07, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  playSkip() {
    this.vibrate([15, 20, 15]);
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(300, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.14);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(lp).connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  playScurry() {
    this.vibrate([10, 18, 10]);
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    [390, 520, 680].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.04);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.07, now + i * 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.04 + 0.055);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(now + i * 0.04);
      osc.stop(now + i * 0.04 + 0.06);
    });
  }

  playGoldenBerry() {
    this.vibrate([15, 25, 25]);
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    [880, 1174.66, 1567.98].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.045);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.09, now + i * 0.045);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.045 + 0.2);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(now + i * 0.045);
      osc.stop(now + i * 0.045 + 0.22);
    });
  }

  playCritterVoice(species = 'axolotl') {
    this.vibrate(10);
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const voiceMap = {
      axolotl:   [620, 880],
      fox:       [740, 960],
      corgi:     [660, 940],
      duck:      [520, 440],
      cat:       [680, 920],
      frog:      [280, 420],
      alligator: [230, 340],
      bear:      [240, 310],
      bunny:     [820, 1120],
      dragon:    [410, 660],
      turtle:    [340, 480]
    };
    const [f1, f2] = voiceMap[species] || [600, 840];
    const osc = this.ctx.createOscillator();
    osc.type = species === 'frog' || species === 'alligator' || species === 'bear' ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(f1, now);
    osc.frequency.exponentialRampToValueAtTime(f2, now + 0.09);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  setZenDrone(enabled) {
    if (!enabled || this.muted) {
      if (this.zenNodes) {
        try {
          const now = this.ctx?.currentTime || 0;
          this.zenNodes.master.gain.setTargetAtTime(0.0001, now, 0.25);
          const nodes = this.zenNodes;
          setTimeout(() => {
            try {
              nodes.o1.stop();
              nodes.o2.stop();
              nodes.lfo.stop();
            } catch {}
          }, 700);
        } catch {}
        this.zenNodes = null;
      }
      return;
    }
    this.unlock();
    if (!this.ctx || this.zenNodes) return;
    const now = this.ctx.currentTime;

    const o1 = this.ctx.createOscillator();
    const o2 = this.ctx.createOscillator();
    o1.type = 'sine';
    o2.type = 'triangle';
    o1.frequency.setValueAtTime(130.81, now); // C3
    o2.frequency.setValueAtTime(196.0, now);  // G3

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(360, now);

    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(0.18, now);
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 140;
    lfo.connect(lfoGain).connect(lp.frequency);

    const master = this.ctx.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.gain.setTargetAtTime(0.045, now, 0.8);

    o1.connect(lp);
    o2.connect(lp);
    lp.connect(master).connect(this.ctx.destination);

    o1.start(now);
    o2.start(now);
    lfo.start(now);
    this.zenNodes = { o1, o2, lfo, master };
  }
}
