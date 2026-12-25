/** Tiny synth: every sound in the game is a couple of oscillator blips. */
export class Sfx {
  muted = false;
  private volume = 0.7;
  private ctx?: AudioContext;
  private master?: GainNode;
  private noise?: AudioBuffer;
  private lastShip = 0;

  /** 0..1; 0 behaves like mute. */
  setVolume(v: number) {
    this.volume = v;
    this.muted = v <= 0;
    if (this.master) this.master.gain.value = this.volume;
  }

  /** Every sound goes through one gain node so the settings slider can turn it all down. */
  private out(): AudioNode {
    this.ctx ??= new AudioContext();
    if (!this.master) {
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
    }
    return this.master;
  }

  private tone(
    freq: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    delay = 0,
    slideTo?: number,
  ) {
    if (this.muted) return;
    try {
      this.ctx ??= new AudioContext();
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      const t = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      gain.gain.setValueAtTime(vol, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain).connect(this.out());
      osc.start(t);
      osc.stop(t + dur + 0.02);
    } catch {}
  }

  /**
   * One key of a mechanical keyboard: a short burst of filtered noise for the thock plus a tiny
   * click on top. `strength` 1 is a deliberate mash; the background typing uses less.
   */
  clack(strength = 1) {
    if (this.muted) return;
    try {
      this.ctx ??= new AudioContext();
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      const ctx = this.ctx;
      if (!this.noise) {
        this.noise = ctx.createBuffer(1, ctx.sampleRate * 0.08, ctx.sampleRate);
        const data = this.noise.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      }
      const t = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.playbackRate.value = 0.8 + Math.random() * 0.5;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1400 + Math.random() * 1800;
      filter.Q.value = 1.2;
      const gain = ctx.createGain();
      const vol = 0.06 * strength * (0.75 + Math.random() * 0.5);
      gain.gain.setValueAtTime(vol, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
      src.connect(filter).connect(gain).connect(this.out());
      src.start(t);
      src.stop(t + 0.06);
      // the little plastic tick on top of the thock
      this.tone(2200 + Math.random() * 1500, 0.012, 'square', 0.008 * strength);
    } catch {}
  }
  ship() {
    const now = performance.now();
    if (now - this.lastShip < 350) return;
    this.lastShip = now;
    this.tone(700, 0.12, 'triangle', 0.035, 0, 1400);
  }
  /** Loading or unloading the laptop. */
  thunk(drop: boolean) {
    this.tone(drop ? 220 : 330, 0.09, 'triangle', 0.06, 0, drop ? 110 : 520);
  }
  /** Boing. */
  hop() {
    this.tone(260, 0.14, 'sine', 0.05, 0, 620);
  }
  buy() {
    [660, 880, 1320].forEach((f, i) => this.tone(f, 0.09, 'square', 0.03, i * 0.06));
  }
  nope() {
    this.tone(160, 0.12, 'sawtooth', 0.03);
  }
  alert() {
    [0, 0.2, 0.4].forEach((d) => this.tone(240, 0.14, 'sawtooth', 0.05, d, 180));
  }
  fixed() {
    [520, 780, 1040].forEach((f, i) => this.tone(f, 0.1, 'triangle', 0.05, i * 0.07));
  }
  cash() {
    [1200, 1600, 2000, 2400].forEach((f, i) => this.tone(f, 0.08, 'square', 0.03, i * 0.05));
  }
  ding() {
    this.tone(1320, 0.25, 'sine', 0.05);
  }
  fanfare() {
    [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.22, 'square', 0.04, i * 0.11));
  }
}
