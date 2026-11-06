const MUTE_KEY = 'vibe-tycoon-muted';

/** Tiny synth: every sound in the game is a couple of oscillator blips. */
export class Sfx {
  muted = false;
  private ctx?: AudioContext;
  private lastShip = 0;

  constructor() {
    try {
      this.muted = localStorage.getItem(MUTE_KEY) === '1';
    } catch {}
  }

  toggle() {
    this.muted = !this.muted;
    try {
      localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0');
    } catch {}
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
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    } catch {}
  }

  clack() {
    this.tone(500 + Math.random() * 700, 0.035, 'square', 0.025);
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
