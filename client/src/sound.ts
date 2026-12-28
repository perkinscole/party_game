// Every sound is made from scratch, so there are no audio files to license.

let audio: AudioContext | null = null;
let noise: AudioBuffer | null = null;

let ready = () => {};
export function onSoundReady(callback: () => void): void {
  ready = callback;
}

/** Browsers stay silent until someone clicks or presses a key. */
export function unlockSound(): void {
  audio ??= new AudioContext();
  void audio.resume().then(() => {
    ready();
    startMusic();
  });
  if (!noise) {
    noise = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
}

function fade(ctx: AudioContext, loud: number, seconds: number): GainNode {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(loud, ctx.currentTime + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + seconds);
  gain.connect(ctx.destination);
  return gain;
}

/** Power runs from 0 for a squeak to 1 for a disaster. */
export function playFart(power: number): void {
  if (audio?.state !== 'running') return;
  const now = audio.currentTime;
  const seconds = 0.15 + power * 0.6 + Math.random() * 0.15;
  const pitch = 135 - power * 80 + Math.random() * 25;

  const buzz = audio.createOscillator();
  buzz.type = 'sawtooth';
  buzz.frequency.setValueAtTime(pitch, now);
  buzz.frequency.linearRampToValueAtTime(pitch * (0.55 + Math.random() * 0.9), now + seconds);

  // The flutter is what makes it a fart and not a kazoo.
  const flutter = audio.createOscillator();
  flutter.type = 'square';
  flutter.frequency.value = 18 + Math.random() * 22;
  const depth = audio.createGain();
  depth.gain.value = pitch * 0.35;
  flutter.connect(depth).connect(buzz.frequency);

  const muffle = audio.createBiquadFilter();
  muffle.type = 'lowpass';
  muffle.frequency.value = 500 + Math.random() * 500;
  muffle.Q.value = 6;
  buzz.connect(muffle).connect(fade(audio, 0.14 + power * 0.14, seconds));
  for (const node of [buzz, flutter]) {
    node.start(now);
    node.stop(now + seconds);
  }
}

export function playSplash(): void {
  if (audio?.state !== 'running') return;
  const source = audio.createBufferSource();
  source.buffer = noise;
  const band = audio.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.setValueAtTime(1800, audio.currentTime);
  band.frequency.exponentialRampToValueAtTime(250, audio.currentTime + 0.6);
  source.connect(band).connect(fade(audio, 0.5, 0.7));
  source.start();
  source.stop(audio.currentTime + 0.7);
}

/** A burst of filtered noise that slides from one pitch to another. */
function whoosh(type: BiquadFilterType, from: number, to: number, loud: number, seconds: number): void {
  if (audio?.state !== 'running') return;
  const source = audio.createBufferSource();
  source.buffer = noise;
  const filter = audio.createBiquadFilter();
  filter.type = type;
  filter.frequency.setValueAtTime(from, audio.currentTime);
  filter.frequency.exponentialRampToValueAtTime(to, audio.currentTime + seconds);
  source.connect(filter).connect(fade(audio, loud, seconds));
  source.start();
  source.stop(audio.currentTime + seconds);
}

/** A tone that slides from one pitch to another. */
function slide(type: OscillatorType, from: number, to: number, loud: number, seconds: number): void {
  if (audio?.state !== 'running') return;
  const tone = audio.createOscillator();
  tone.type = type;
  tone.frequency.setValueAtTime(from, audio.currentTime);
  tone.frequency.exponentialRampToValueAtTime(to, audio.currentTime + seconds);
  tone.connect(fade(audio, loud, seconds));
  tone.start();
  tone.stop(audio.currentTime + seconds);
}

export function playSwing(): void {
  whoosh('bandpass', 700, 2400, 0.35, 0.14);
}

export function playPunch(): void {
  whoosh('lowpass', 3200, 200, 0.9, 0.15);
  slide('sine', 190, 45, 0.7, 0.2);
}

export function playJump(): void {
  slide('triangle', 170, 620, 0.25, 0.2);
}

export function playLand(): void {
  slide('sine', 120, 50, 0.35, 0.1);
}

/** Someone new walked in. */
export function playJoin(): void {
  slide('square', 330, 335, 0.08, 0.12);
  setTimeout(() => slide('square', 495, 660, 0.1, 0.25), 110);
}

// ---- Music: one tune for each setting ----

interface Tune {
  /** Seconds per step. */
  step: number;
  bass: number[];
  lead: number[];
  sound: OscillatorType;
  loud: number;
  /** How long notes ring, in steps. */
  ring: number;
  /** Notes slide up from this fraction of their pitch. */
  slur: number;
}

// Notes are numbered as on a piano, and 0 is a rest.
const TUNES = {
  // A drunk tuba and a kazoo.
  island: {
    step: 60 / 126 / 2, sound: 'sawtooth', loud: 0.028, ring: 0.85, slur: 0.94,
    bass: [36, 0, 43, 0, 36, 0, 43, 0, 41, 0, 48, 0, 41, 0, 48, 0, 43, 0, 38, 0, 43, 0, 38, 0, 36, 0, 43, 0, 36, 35, 34, 33],
    lead: [60, 0, 64, 67, 0, 67, 66, 67, 69, 0, 65, 0, 60, 0, 0, 0, 62, 0, 65, 71, 0, 71, 70, 71, 72, 0, 67, 64, 60, 0, 0, 0],
  },
  // A polite waltz on a harpsichord.
  dinner: {
    step: 60 / 108 / 2, sound: 'square', loud: 0.022, ring: 1.6, slur: 1,
    bass: [45, 0, 52, 0, 52, 0, 44, 0, 52, 0, 52, 0, 43, 0, 50, 0, 50, 0, 40, 0, 47, 0, 47, 0],
    lead: [76, 0, 72, 74, 76, 0, 71, 0, 68, 71, 76, 0, 74, 0, 71, 72, 74, 0, 71, 69, 68, 0, 64, 0],
  },
  // A nervous sprint.
  bathroom: {
    step: 60 / 168 / 2, sound: 'sawtooth', loud: 0.022, ring: 0.6, slur: 0.97,
    bass: [40, 40, 0, 40, 43, 0, 40, 0, 40, 40, 0, 40, 46, 45, 43, 0],
    lead: [64, 0, 67, 0, 70, 69, 67, 0, 64, 0, 67, 0, 76, 75, 70, 67],
  },
} satisfies Record<string, Tune>;

let music: GainNode | null = null;
let musicOn = true;
let tune: Tune = TUNES.island;
let nextNote = 0;
let noteIndex = 0;

export function toggleMusic(): void {
  musicOn = !musicOn;
  if (audio && music) music.gain.setTargetAtTime(musicOn ? 1 : 0, audio.currentTime, 0.05);
}

export function playTune(name: keyof typeof TUNES): void {
  if (tune === TUNES[name]) return;
  tune = TUNES[name];
  noteIndex = 0;
}

function startMusic(): void {
  if (!audio || music) return;
  music = audio.createGain();
  music.gain.value = musicOn ? 1 : 0;
  music.connect(audio.destination);
  nextNote = audio.currentTime + 0.1;
  // Browsers slow timers down in the background, so schedule well ahead.
  setInterval(() => {
    if (!audio) return;
    if (nextNote < audio.currentTime) nextNote = audio.currentTime + 0.05;
    while (nextNote < audio.currentTime + 0.4) {
      note(tune.bass[noteIndex], nextNote, 'triangle', 0.18);
      note(tune.lead[noteIndex], nextNote, tune.sound, tune.loud);
      noteIndex = (noteIndex + 1) % tune.bass.length;
      nextNote += tune.step;
    }
  }, 100);
}

function note(key: number, at: number, type: OscillatorType, loud: number): void {
  if (!key || !audio || !music) return;
  const tone = audio.createOscillator();
  tone.type = type;
  const pitch = 440 * 2 ** ((key - 69) / 12);
  const seconds = tune.step * tune.ring;
  // Sliding up into every note is what makes the lobby band sound drunk.
  tone.frequency.setValueAtTime(pitch * tune.slur, at);
  tone.frequency.linearRampToValueAtTime(pitch, at + 0.05);
  const gain = audio.createGain();
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(loud, at + 0.02);
  gain.gain.linearRampToValueAtTime(0, at + seconds);
  tone.connect(gain).connect(music);
  tone.start(at);
  tone.stop(at + seconds);
}
