// Every sound is made from scratch, so there are no audio files to license.
import { Music } from './music.ts';
import type { TuneName } from './music.ts';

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

/** A number block gets hit. */
export function playBlock(): void {
  slide('square', 520, 1040, 0.07, 0.12);
  whoosh('highpass', 3000, 6000, 0.12, 0.08);
}

let hopHigh = false;
export function playHop(): void {
  hopHigh = !hopHigh;
  slide('square', hopHigh ? 390 : 330, hopHigh ? 520 : 440, 0.025, 0.07);
}

export function playCash(): void {
  slide('square', 988, 990, 0.06, 0.08);
  setTimeout(() => slide('square', 1319, 1322, 0.06, 0.3), 80);
}

export function playLoss(): void {
  slide('sawtooth', 300, 90, 0.1, 0.4);
}

/** Someone has a new kidney. */
export function playFanfare(): void {
  [523, 659, 784, 1047, 784, 1047].forEach((pitch, i) => {
    setTimeout(() => {
      slide('sawtooth', pitch, pitch + 2, 0.07, i === 5 ? 0.7 : 0.13);
      slide('square', pitch * 1.5, pitch * 1.5 + 2, 0.035, i === 5 ? 0.7 : 0.13);
    }, i * 105);
  });
}

/** A menu moves on. */
export function playSweep(): void {
  whoosh('bandpass', 300, 5000, 0.22, 0.35);
}

// ---- Music ----

let music: Music | null = null;
let musicOn = true;
let tune: TuneName = 'island';

export function toggleMusic(): void {
  musicOn = !musicOn;
  music?.setOn(musicOn);
}

export function playTune(name: TuneName): void {
  tune = name;
  music?.play(name);
}

function startMusic(): void {
  if (!audio || !noise || music) return;
  music = new Music(audio, noise);
  music.setOn(musicOn);
  music.play(tune);
  // Browsers slow timers down in the background, so plan well ahead.
  setInterval(() => {
    if (audio?.state === 'running') music!.schedule(audio.currentTime + 0.4);
  }, 100);
}
