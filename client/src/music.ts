// The music, made from scratch: big beat, drum and bass and trance, as on a 2001 console.
// Every pattern is 16 steps to the bar. In drum patterns "x" is a hit, "o" a quiet
// one and "." a rest. Notes are numbered as on a piano, and 0 is a rest.

interface Bar { kick: string; snare: string; hat: string; bass: number[] }

interface Tune {
  bpm: number;
  /** Four bars, repeated. */
  bars: Bar[];
  /** One chord for each bar. */
  chords: number[][];
  /** When the chord stabs. */
  stab: string;
  /** Steps through the chord, one figure for each step. "." is a rest. */
  arp: string;
  lead: number[];
  /** How far the bass filter opens, in hertz. */
  acid: number;
  /** Pushes every second step late, for a lazier groove. */
  swing: number;
}

const REST = Array<number>(16).fill(0);

const TUNES = {
  // Big beat, for standing around and shoving each other.
  island: {
    bpm: 122, acid: 1500, swing: 0.16,
    bars: [
      { kick: 'x.....x...x.....', snare: '....x..o.o..x...', hat: 'x.x.x.x.x.x.x.xo', bass: [28, 0, 0, 28, 0, 0, 31, 0, 33, 0, 0, 28, 0, 31, 0, 26] },
      { kick: 'x..x..x...x..x..', snare: '....x..o.o..x..o', hat: 'x.x.x.x.x.x.x.x.', bass: [28, 0, 0, 28, 0, 0, 31, 0, 35, 0, 33, 0, 31, 0, 28, 0] },
      { kick: 'x.....x...x.....', snare: '....x..o.o..x...', hat: 'x.x.x.x.x.x.x.xo', bass: [24, 0, 0, 24, 0, 0, 28, 0, 31, 0, 0, 24, 0, 28, 0, 24] },
      { kick: 'x..x..x...x...xx', snare: '....x..o.o..x.xx', hat: 'x.x.x.x.x.x.....', bass: [26, 0, 0, 26, 0, 0, 30, 0, 33, 0, 0, 26, 0, 30, 33, 35] },
    ],
    chords: [[52, 55, 59, 64], [52, 55, 59, 62], [48, 52, 55, 64], [50, 54, 57, 62]],
    stab: 'x..x..x.........', arp: '................',
    lead: [0, 0, 0, 0, 0, 0, 0, 0, 76, 0, 74, 76, 0, 71, 0, 0],
  },
  // Trance, for a loop that never ends.
  board: {
    bpm: 138, acid: 900, swing: 0,
    bars: [45, 41, 48, 43].map((root, i) => ({
      kick: 'x...x...x...x...', snare: i === 3 ? '....x.......x.xx' : '....x.......x...', hat: '..x...x...x...x.',
      bass: [0, 0, root - 12, root - 12, 0, 0, root - 12, root - 12, 0, 0, root - 12, root, 0, 0, root - 12, root - 12],
    })),
    chords: [[57, 60, 64, 69], [53, 57, 60, 69], [55, 60, 64, 67], [55, 59, 62, 67]],
    stab: '..x..x....x..x..', arp: '0.2.3.1.2.3.0.32',
    lead: [81, 0, 0, 79, 0, 0, 76, 0, 0, 0, 74, 0, 76, 0, 0, 0],
  },
  // Trip hop with a harpsichord, for people pretending to have manners.
  dinner: {
    bpm: 88, acid: 480, swing: 0.24,
    bars: [
      { kick: 'x......x..x.....', snare: '....x.......x..o', hat: 'x.xxx.x.x.xxx.x.', bass: [33, 0, 0, 0, 0, 0, 0, 33, 0, 0, 36, 0, 0, 0, 32, 0] },
      { kick: 'x......x..x.....', snare: '....x..o....x...', hat: 'x.xxx.x.x.xxx.x.', bass: [32, 0, 0, 0, 0, 0, 0, 32, 0, 0, 35, 0, 0, 0, 28, 0] },
      { kick: 'x......x..x.....', snare: '....x.......x..o', hat: 'x.xxx.x.x.xxx.x.', bass: [29, 0, 0, 0, 0, 0, 0, 29, 0, 0, 33, 0, 0, 0, 29, 0] },
      { kick: 'x......x..x...x.', snare: '....x..o....x.oo', hat: 'x.xxx.x.x.xxx...', bass: [28, 0, 0, 0, 0, 0, 0, 28, 0, 0, 32, 0, 35, 0, 32, 0] },
    ],
    chords: [[57, 60, 64, 69], [56, 59, 64, 68], [53, 57, 60, 65], [52, 56, 59, 64]],
    stab: '................', arp: '0.1.2.3.2.1.2.1.',
    lead: REST,
  },
  // Drum and bass with an acid line, for a brawl over a toilet.
  bathroom: {
    bpm: 172, acid: 2600, swing: 0,
    bars: [
      { kick: 'x.........x.....', snare: '....x..o.o..x...', hat: 'x.x.x.x.x.x.x.x.', bass: [28, 28, 0, 40, 0, 28, 34, 0, 28, 0, 28, 0, 33, 0, 31, 0] },
      { kick: 'x.........xx....', snare: '....x..o.o..x..o', hat: 'x.x.x.x.x.x.x.x.', bass: [28, 28, 0, 40, 0, 28, 35, 0, 34, 0, 33, 0, 31, 0, 26, 0] },
      { kick: 'x.........x.....', snare: '....x..o.o..x...', hat: 'x.x.x.x.x.x.x.x.', bass: [28, 28, 0, 40, 0, 28, 34, 0, 28, 0, 28, 0, 33, 0, 31, 0] },
      { kick: 'x..x......x.....', snare: '....x..o.oxox.xx', hat: 'x.x.x.x.x.x.....', bass: [27, 27, 0, 39, 0, 27, 34, 0, 27, 0, 30, 31, 33, 34, 35, 36] },
    ],
    chords: [[52, 55, 58, 64], [52, 55, 59, 64], [52, 55, 58, 64], [51, 54, 58, 63]],
    stab: 'x.....x.........', arp: '................',
    lead: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 76, 0, 75, 0],
  },
} satisfies Record<string, Tune>;

export type TuneName = keyof typeof TUNES;

/** Builds up over 16 bars, then starts over: drums, then bass, stabs and the lead. */
const SECTION = 16;

export class Music {
  private ctx: BaseAudioContext;
  private noise: AudioBuffer;
  private out: GainNode;
  private echo: DelayNode;
  private tune: Tune = TUNES.island;
  private step = 0;
  private at = 0;

  constructor(ctx: BaseAudioContext, noise: AudioBuffer) {
    this.ctx = ctx;
    this.noise = noise;
    this.out = ctx.createGain();
    this.out.gain.value = 0.55;
    // Squeezes everything together, so the kick makes the rest duck.
    const squeeze = ctx.createDynamicsCompressor();
    squeeze.threshold.value = -20;
    squeeze.ratio.value = 5;
    squeeze.attack.value = 0.004;
    squeeze.release.value = 0.14;
    // Leaves room for the farts.
    const level = ctx.createGain();
    level.gain.value = 0.7;
    this.out.connect(squeeze).connect(level).connect(ctx.destination);
    this.echo = ctx.createDelay(1);
    const again = ctx.createGain();
    again.gain.value = 0.38;
    this.echo.connect(again).connect(this.echo);
    again.connect(this.out);
  }

  setOn(on: boolean): void {
    this.out.gain.setTargetAtTime(on ? 0.55 : 0, this.ctx.currentTime, 0.05);
  }

  play(name: TuneName): void {
    if (this.tune === TUNES[name] && this.at) return;
    this.tune = TUNES[name];
    this.step = 0;
    this.echo.delayTime.value = (60 / this.tune.bpm) * 0.75;
  }

  /** Plans every note up to a moment. Call it often, and a little ahead of time. */
  schedule(until: number): void {
    if (this.at < this.ctx.currentTime) this.at = this.ctx.currentTime + 0.05;
    while (this.at < until) {
      this.playStep(this.at);
      this.at += 60 / this.tune.bpm / 4;
      this.step++;
    }
  }

  private playStep(at: number): void {
    const { tune } = this;
    const bar = Math.floor(this.step / 16) % SECTION;
    const i = this.step % 16;
    const { kick, snare, hat, bass } = tune.bars[bar % 4];
    const chord = tune.chords[bar % 4];
    const length = 60 / tune.bpm / 4;
    const when = at + (i % 2 ? length * tune.swing : 0);

    // The first pass keeps something back, and the last bar before a new section drops the kick.
    if (kick[i] === 'x' && !(bar === 7 && i > 7)) this.kick(when);
    if (snare[i] !== '.') this.snare(when, snare[i] === 'x' ? 1 : 0.3);
    if (hat[i] !== '.') this.hat(when, i % 4 === 2 ? 0.2 : 0.1, hat[i] === 'o' ? 0.16 : 0.04);
    if (bass[i]) this.bass(bass[i], when, length * 1.5, bar);
    if (bar >= 2 && tune.stab[i] === 'x') for (const note of chord) this.stab(note, when, length * 1.8);
    if (bar >= 4 && tune.arp[i] !== '.') this.pluck(chord[Number(tune.arp[i])] + 12, when, 0.075);
    if (bar >= 8 && tune.lead[i]) this.pluck(tune.lead[i], when, 0.1);
  }

  private volume(at: number, loud: number, seconds: number, to: AudioNode = this.out): GainNode {
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(loud, at);
    gain.gain.exponentialRampToValueAtTime(0.0008, at + seconds);
    gain.connect(to);
    return gain;
  }

  private tone(type: OscillatorType, pitch: number, at: number, seconds: number, detune = 0): OscillatorNode {
    const tone = this.ctx.createOscillator();
    tone.type = type;
    tone.frequency.setValueAtTime(pitch, at);
    tone.detune.value = detune;
    tone.start(at);
    tone.stop(at + seconds);
    return tone;
  }

  private hiss(at: number, seconds: number, type: BiquadFilterType, pitch: number, to: AudioNode): void {
    const source = this.ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = pitch;
    source.connect(filter).connect(to);
    // Start somewhere new each time, or every hit sounds the same.
    source.start(at, Math.random() * 0.5, seconds);
  }

  private kick(at: number): void {
    const thump = this.tone('sine', 165, at, 0.26);
    thump.frequency.exponentialRampToValueAtTime(44, at + 0.09);
    thump.connect(this.volume(at, 0.95, 0.26));
    this.hiss(at, 0.012, 'highpass', 2500, this.volume(at, 0.3, 0.012));
  }

  private snare(at: number, loud: number): void {
    this.hiss(at, 0.17, 'highpass', 1500, this.volume(at, 0.42 * loud, 0.17));
    const body = this.tone('triangle', 230, at, 0.1);
    body.frequency.exponentialRampToValueAtTime(150, at + 0.08);
    body.connect(this.volume(at, 0.45 * loud, 0.1));
  }

  private hat(at: number, loud: number, seconds: number): void {
    this.hiss(at, seconds, 'highpass', 8500, this.volume(at, loud, seconds));
  }

  /** A squelchy synth bass, with the filter opening further as the tune goes on. */
  private bass(note: number, at: number, seconds: number, bar: number): void {
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 9;
    const open = this.tune.acid * (0.6 + 0.7 * Math.abs(Math.sin((bar / SECTION) * Math.PI * 2)));
    filter.frequency.setValueAtTime(open, at);
    filter.frequency.exponentialRampToValueAtTime(110, at + seconds);
    filter.connect(this.volume(at, 0.3, seconds));
    this.tone('sawtooth', pitchOf(note), at, seconds).connect(filter);
    this.tone('square', pitchOf(note), at, seconds, 9).connect(filter);
  }

  /** One note of a rave chord: three saws, slightly out of tune with each other. */
  private stab(note: number, at: number, seconds: number): void {
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 3;
    filter.frequency.setValueAtTime(3800, at);
    filter.frequency.exponentialRampToValueAtTime(500, at + seconds);
    const volume = this.volume(at, 0.06, seconds);
    filter.connect(volume);
    volume.connect(this.echo);
    for (const detune of [-14, 0, 14]) this.tone('sawtooth', pitchOf(note), at, seconds, detune).connect(filter);
  }

  private pluck(note: number, at: number, loud: number): void {
    const volume = this.volume(at, loud, 0.24);
    volume.connect(this.echo);
    this.tone('square', pitchOf(note), at, 0.24, -6).connect(volume);
    this.tone('sawtooth', pitchOf(note), at, 0.24, 6).connect(volume);
  }
}

function pitchOf(note: number): number {
  return 440 * 2 ** ((note - 69) / 12);
}
