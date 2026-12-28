// Every sound is made from scratch, so there are no audio files to license.

let audio: AudioContext | null = null;
let noise: AudioBuffer | null = null;

/** Browsers stay silent until someone clicks or presses a key. */
export function unlockSound(): void {
  audio ??= new AudioContext();
  void audio.resume();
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

export function playFart(): void {
  if (audio?.state !== 'running') return;
  const now = audio.currentTime;
  const seconds = 0.2 + Math.random() * 0.45;
  const pitch = 65 + Math.random() * 70;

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
  buzz.connect(muffle).connect(fade(audio, 0.22, seconds));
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
