/**
 * Background music. Two sources, picked in Settings:
 *  - 'synth': a generated loop (pad, bass, plucks, data blips) that never repeats exactly and
 *    leans into the game: more bots, busier plucks; smarter model, more blips. Each HQ has its
 *    own tune, and the credits have a waltz. Nothing to download.
 *  - 'track': the ambient recording in public/music.mp3, looped.
 * Browsers only allow audio after a gesture, so both wait for the first click or key.
 */
export type MusicMode = 'synth' | 'track';

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

/** One musical personality per HQ, plus one for the credits. */
interface Style {
  name: string;
  bpm: number;
  /** steps in a bar: 16 for 4/4, 12 for a waltz */
  steps: number;
  chords: number[][];
  bass: number[];
  pad: OscillatorType;
  padVol: number;
  /** which steps the pad plays on; [0] is a sustained chord, more is a comped rhythm */
  padSteps: number[];
  padDur: number;
  bassType: OscillatorType;
  /** [step, semitones above the root] */
  bassSteps: [number, number][];
  bassDur: number;
  pluck: OscillatorType;
  /** the arpeggio's base chance per step, before the bots make it busier */
  pluckRate: number;
  /** semitone offset of the arpeggio above the chord */
  pluckUp: number;
  /** a lift bell every n bars, on the downbeat */
  bellEvery?: number;
  /** the blips slide down instead of up */
  blipDown?: boolean;
}

export const STYLES: Style[] = [
  {
    // garage: bedroom lo-fi, the original lush ninths
    name: 'garage lo-fi',
    bpm: 92,
    steps: 16,
    chords: [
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
    ],
    bass: [41, 45, 38, 36, 34, 34, 33, 38, 31, 36],
    pad: 'sine',
    padVol: 0.03,
    padSteps: [0],
    padDur: 2.5,
    bassType: 'triangle',
    bassSteps: [
      [0, 0],
      [6, 7],
      [12, 5],
    ],
    bassDur: 0.45,
    pluck: 'sine',
    pluckRate: 0.25,
    pluckUp: 12,
  },
  {
    // C-grade office: elevator bossa, with the lift bell
    name: 'office muzak',
    bpm: 116,
    steps: 16,
    chords: [
      [60, 64, 67, 71],
      [62, 65, 69, 72],
      [55, 59, 62, 65],
      [60, 64, 67, 71],
      [57, 60, 64, 67],
      [62, 65, 69, 72],
      [55, 59, 62, 65],
      [60, 64, 67, 70],
    ],
    bass: [36, 38, 31, 36, 33, 38, 31, 36],
    pad: 'triangle',
    padVol: 0.022,
    padSteps: [0, 3, 6, 10],
    padDur: 0.5,
    bassType: 'triangle',
    bassSteps: [
      [0, 0],
      [4, 4],
      [8, 7],
      [12, 4],
    ],
    bassDur: 0.35,
    pluck: 'triangle',
    pluckRate: 0.2,
    pluckUp: 12,
    bellEvery: 4,
  },
  {
    // B-grade loft: indie synthwave
    name: 'loft synthwave',
    bpm: 122,
    steps: 16,
    chords: [
      [57, 60, 64, 67],
      [53, 57, 60, 64],
      [48, 52, 55, 59],
      [55, 59, 62, 65],
    ],
    bass: [33, 29, 36, 31],
    pad: 'sawtooth',
    padVol: 0.012,
    padSteps: [0],
    padDur: 2.0,
    bassType: 'square',
    bassSteps: [
      [0, 0],
      [2, 0],
      [4, 0],
      [6, 12],
      [8, 0],
      [10, 0],
      [12, 0],
      [14, 12],
    ],
    bassDur: 0.14,
    pluck: 'square',
    pluckRate: 0.18,
    pluckUp: 12,
  },
  {
    // A-grade campus: bright, clean, keynote-ready add9s
    name: 'campus keynote',
    bpm: 104,
    steps: 16,
    chords: [
      [62, 66, 69, 76],
      [57, 61, 64, 71],
      [59, 62, 66, 73],
      [55, 59, 62, 69],
    ],
    bass: [38, 33, 35, 31],
    pad: 'sine',
    padVol: 0.035,
    padSteps: [0, 8],
    padDur: 1.6,
    bassType: 'sine',
    bassSteps: [
      [0, 0],
      [8, 7],
      [14, 12],
    ],
    bassDur: 0.6,
    pluck: 'triangle',
    pluckRate: 0.3,
    pluckUp: 24,
  },
  {
    // Vibe Tower: dark, driving, tron
    name: 'tower tron',
    bpm: 128,
    steps: 16,
    chords: [
      [50, 53, 57, 60],
      [46, 50, 53, 58],
      [43, 46, 50, 55],
      [45, 49, 52, 57],
    ],
    bass: [26, 34, 31, 33],
    pad: 'sawtooth',
    padVol: 0.014,
    padSteps: [0],
    padDur: 1.9,
    bassType: 'sawtooth',
    bassSteps: [
      [0, 0],
      [3, 0],
      [6, 0],
      [8, 12],
      [10, 0],
      [12, 0],
      [14, 0],
    ],
    bassDur: 0.12,
    pluck: 'square',
    pluckRate: 0.22,
    pluckUp: 24,
    blipDown: true,
  },
  {
    // the credits: a pastoral waltz by the waterfall
    name: 'credits waltz',
    bpm: 84,
    steps: 12,
    chords: [
      [60, 64, 67],
      [60, 65, 69],
      [59, 62, 67],
      [60, 64, 67],
      [57, 60, 64],
      [60, 65, 69],
      [59, 62, 65],
      [60, 64, 67],
    ],
    bass: [36, 41, 43, 36, 33, 41, 43, 36],
    pad: 'triangle',
    padVol: 0.03,
    padSteps: [4, 8],
    padDur: 0.55,
    bassType: 'triangle',
    bassSteps: [[0, 0]],
    bassDur: 0.9,
    pluck: 'sine',
    pluckRate: 0.35,
    pluckUp: 12,
  },
];

export class Music {
  private volume = 0.35;
  private mode: MusicMode = 'synth';
  private style = STYLES[0];
  private pendingStyle: Style | null = null;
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

  /** Which tune: an index into STYLES (one per HQ, the last one for the credits). Changes on the next bar. */
  setStyle(index: number) {
    const next = STYLES[Math.max(0, Math.min(STYLES.length - 1, index))];
    if (next === this.style) this.pendingStyle = null;
    else if (this.pendingStyle !== next) this.pendingStyle = next;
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
          const s = this.style;
          this.scheduleStep(this.step, this.nextStep);
          this.step = (this.step + 1) % (s.chords.length * s.steps);
          this.nextStep += 60 / s.bpm / 4;
          // a new tune waits for the bar line
          if (this.pendingStyle && this.step % s.steps === 0) {
            this.style = this.pendingStyle;
            this.pendingStyle = null;
            this.step = 0;
          }
        }
      }, 100);
    } catch {}
  }

  private scheduleStep(step: number, t: number) {
    const s = this.style;
    const bar = Math.floor(step / s.steps);
    const beat = step % s.steps;
    const chord = s.chords[bar % s.chords.length];
    const root = s.bass[bar % s.bass.length];
    // the pad: one sustained chord, or a comped rhythm
    if (s.padSteps.includes(beat))
      for (const n of chord) this.voice(s.pad, midi(n), t, s.padVol, 0.06, s.padDur);
    // the bass line
    for (const [at, up] of s.bassSteps)
      if (at === beat) this.voice(s.bassType, midi(root + up), t, 0.12, 0.02, s.bassDur);
    // the arpeggio, busier the more bots you have
    if (Math.random() < s.pluckRate + this.busy * 0.45) {
      const n =
        chord[Math.floor(Math.random() * chord.length)] + (Math.random() > 0.4 ? s.pluckUp : 0);
      this.voice(s.pluck, midi(n), t, s.pluck === 'square' ? 0.03 : 0.06, 0.004, 0.25);
    }
    // the lift bell
    if (s.bellEvery && beat === 0 && bar % s.bellEvery === 0)
      this.voice('sine', midi(chord[chord.length - 1] + 12), t, 0.05, 0.004, 1.2);
    // data blips from the model, more as it gets smarter
    if ((beat === 3 || beat === 11) && Math.random() < this.clever) {
      const f = midi(chord[Math.floor(Math.random() * chord.length)] + 24);
      this.voice('sine', f, t, 0.025, 0.004, 0.12, f * (s.blipDown ? 0.8 : 1.25));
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
