// Fully synthesized WebAudio sound: engine, horn, skid-ish noise and city ambience.
// No external audio assets required.
class SoundEngine {
  ctx: AudioContext | null = null;
  engineOsc: OscillatorNode | null = null;
  engineGain: GainNode | null = null;
  engineFilter: BiquadFilterNode | null = null;
  ambGain: GainNode | null = null;
  volume = 0.7;
  muted = false;
  started = false;

  start() {
    if (this.started) return;
    try {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      this.ctx = new AC();
      const ctx = this.ctx;
      this.engineFilter = ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass'; this.engineFilter.frequency.value = 420;
      this.engineGain = ctx.createGain(); this.engineGain.gain.value = 0.0;
      this.engineOsc = ctx.createOscillator(); this.engineOsc.type = 'sawtooth'; this.engineOsc.frequency.value = 55;
      const sub = ctx.createOscillator(); sub.type = 'square'; sub.frequency.value = 28;
      const subGain = ctx.createGain(); subGain.gain.value = 0.5;
      this.engineOsc.connect(this.engineFilter); sub.connect(subGain); subGain.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain); this.engineGain.connect(ctx.destination);
      this.engineOsc.start(); sub.start();
      // Ambient city noise: filtered looping noise buffer.
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const noise = ctx.createBufferSource(); noise.buffer = buf; noise.loop = true;
      const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 500; nf.Q.value = 0.4;
      this.ambGain = ctx.createGain(); this.ambGain.gain.value = 0.015;
      noise.connect(nf); nf.connect(this.ambGain); this.ambGain.connect(ctx.destination);
      noise.start();
      this.started = true;
    } catch { /* audio unsupported: game remains playable silently */ }
  }
  setVolume(v: number) {
    this.volume = v;
    if (this.engineGain && this.ctx) this.engineGain.gain.setValueAtTime(this.muted ? 0 : v * 0.10, this.ctx.currentTime);
    if (this.ambGain && this.ctx) this.ambGain.gain.setValueAtTime(this.muted ? 0 : v * 0.03, this.ctx.currentTime);
  }
  update(rpmNorm: number, load: number, engineOn = true) {
    if (!this.ctx || !this.engineOsc || !this.engineFilter || !this.engineGain) return;
    const t = this.ctx.currentTime;
    const f = engineOn ? 50 + rpmNorm * 140 : 32;
    this.engineOsc.frequency.setTargetAtTime(f, t, 0.06);
    this.engineFilter.frequency.setTargetAtTime(engineOn ? 320 + rpmNorm * 900 + load * 300 : 120, t, 0.08);
    this.engineGain.gain.setTargetAtTime(this.muted || !engineOn ? 0 : this.volume * (0.045 + rpmNorm * 0.05 + load * 0.05), t, 0.08);
  }
  /** Fuel-starved engine dying: pitch collapses over half a second. */
  engineStall() {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx; const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(95, t);
    o.frequency.exponentialRampToValueAtTime(26, t + 0.55);
    const g = ctx.createGain();
    g.gain.setValueAtTime(this.volume * 0.14, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + 0.65);
  }
  /** Short gearbox clunk/blip played on every shift (intensity 1 = upshift, 0.5 = auto downshift). */
  shift(intensity = 1) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx; const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'square';
    o.frequency.setValueAtTime(170, t);
    o.frequency.exponentialRampToValueAtTime(65, t + 0.08);
    const g = ctx.createGain();
    g.gain.setValueAtTime(this.volume * 0.11 * intensity, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
    o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + 0.15);
  }
  horn() {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx; const t = ctx.currentTime;
    [370, 440].forEach((freq) => {
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(this.volume * 0.12, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
      o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + 0.5);
    });
  }
}
export const sound = new SoundEngine();
