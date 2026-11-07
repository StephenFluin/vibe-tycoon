/**
 * Background music. Two sources, picked in Settings:
 *  - 'synth': a generated lo-fi loop (Rhodes pad, sub-bass, marimba plucks, data blips) that
 *    never repeats exactly and leans into the game: more bots, busier marimba; smarter model,
 *    more blips. Nothing to download.
 *  - 'track': the ambient recording in public/music.mp3, looped.
 * Browsers only allow audio after a gesture, so both wait for the first click or key.
 */
export type MusicMode = 'synth' | 'track';

const BPM = 100;
const STEP = 60 / BPM / 4;
// a 10-bar progression of lush ninths
const CHORDS = [
  [53, 57, 60, 64, 67],
  [57, 61, 64, 67, 71],
  [50, 53, 57, 60, 64],
  [48, 51, 55, 58, 62],
  [46, 50, 53, 57, 60],
  [46, 49, 53, 55, 60],
  [45, 48, 52, 55, 59],
  [50, 54, 57, 60, 63],
  [43, 46, 50, 53, 57],
  [48, 52, 55, 58, 62],
];
const BASS = [41, 45, 38, 36, 34, 34, 33, 38, 31, 36];
const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

export class Music {
  private volume = 0.35;
  private mode: MusicMode = 'synth';
  private armed = false;
  /** 0..1: how busy the office is; drives the arpeggio */
  private busy = 0.3;
  /** 0..1: how clever the model is; drives the blips */
  private clever = 0.2;

  private ctx?: AudioContext;
  private master?: GainNode;
  private nextStep = 0;
  private step = 0;
  private timer?: ReturnType<typeof setInterval>;
  private audio?: HTMLAudioElement;

  setVolume(v: number) {
    this.volume = v;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.15);
    if (this.audio) this.audio.volume = v;
    this.sync();
  }

  setMode(mode: MusicMode) {
    this.mode = mode;
    this.sync();
  }

  /** Called a few times a second with the current state of the office. */
  setScene(bots: number, tier: number) {
    this.busy = Math.min(1, 0.25 + Math.log10(1 + bots) / 2.5);
    this.clever = Math.min(1, 0.1 + tier / 8);
  }

  arm() {
    const start = () => {
      window.removeEventListener('pointerdown', start);
      window.removeEventListener('keydown', start);
      this.armed = true;
      this.sync();
    };
    window.addEventListener('pointerdown', start);
    window.addEventListener('keydown', start);
  }

  /** Make whatever is playing match the mode and volume. */
  private sync() {
    if (!this.armed) return;
    const synth = this.mode === 'synth' && this.volume > 0;
    const track = this.mode === 'track' && this.volume > 0;
    if (synth) this.startSynth();
    else if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    if (track) this.startTrack();
    else this.audio?.pause();
  }

  // ---------------------------------------------------------------- the track

  private startTrack() {
    try {
      this.audio ??= Object.assign(new Audio('music.mp3'), { loop: true });
      this.audio.volume = this.volume;
      if (this.audio.paused) void this.audio.play().catch(() => {});
    } catch {}
  }

  // ---------------------------------------------------------------- the synth

  private startSynth() {
    if (this.timer) return;
    try {
      if (!this.ctx) {
        this.ctx = new AudioContext();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.volume;
        this.master.connect(this.ctx.destination);
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      this.nextStep = this.ctx.currentTime + 0.1;
      // look-ahead scheduling keeps the groove steady even when a frame hitches
      this.timer = setInterval(() => {
        const ctx = this.ctx!;
        if (ctx.state === 'suspended') void ctx.resume();
        while (this.nextStep < ctx.currentTime + 0.3) {
          this.scheduleStep(this.step, this.nextStep);
          this.step = (this.step + 1) % (CHORDS.length * 16);
          this.nextStep += STEP;
        }
      }, 100);
    } catch {}
  }

  private scheduleStep(step: number, t: number) {
    const bar = Math.floor(step / 16);
    const sixteenth = step % 16;
    const chord = CHORDS[bar % CHORDS.length];
    const root = BASS[bar % BASS.length];
    // warm rhodes pad on the downbeat
    if (sixteenth === 0) for (const n of chord) this.voice('sine', midi(n), t, 0.03, 0.06, 2.5);
    // syncopated sub-bass
    if (sixteenth === 0 || sixteenth === 6 || sixteenth === 12) {
      const n = sixteenth === 0 ? root : sixteenth === 6 ? root + 7 : root + 5;
      this.voice('triangle', midi(n), t, 0.12, 0.02, 0.45);
    }
    // quirky marimba arpeggio, busier the more bots you have
    if (Math.random() < 0.25 + this.busy * 0.45) {
      const n = chord[Math.floor(Math.random() * chord.length)] + (Math.random() > 0.4 ? 12 : 0);
      this.voice('sine', midi(n), t, 0.06, 0.004, 0.25);
    }
    // data blips from the model, more as it gets smarter
    if ((sixteenth === 3 || sixteenth === 11) && Math.random() < this.clever) {
      const f = midi(chord[Math.floor(Math.random() * chord.length)] + 24);
      this.voice('sine', f, t, 0.025, 0.004, 0.12, f * 1.25);
    }
  }

  private voice(
    type: OscillatorType,
    freq: number,
    t: number,
    vol: number,
    attack: number,
    dur: number,
    slideTo?: number,
  ) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.setValueAtTime(slideTo, t + 0.04);
    gain.gain.setValueAtTime(0.0008, t);
    gain.gain.linearRampToValueAtTime(vol, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    osc.connect(gain).connect(this.master!);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }
}
