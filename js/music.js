// Soft space music made live in the browser (Web Audio): slow choir-like pads
// on a D minor progression, a low drone, and sparse bells, all through a long
// reverb. Original, no recordings, so nothing to license or download.
// Off until the player turns it on; the choice is remembered. Browsers only
// allow sound after a click, so a remembered "on" starts at the first click.

const KEY = 'd2bf-music';
const VOLUME = 0.16;
const CHORD_SECONDS = 9;
// D minor: Dm(add9), Bbmaj7, F/A, C(sus2), Gm7, Bb, Dm, A(sus4)
const CHORDS = [
  [50, 57, 62, 64, 65], [46, 53, 57, 62, 65], [45, 53, 57, 60, 65], [48, 55, 60, 62, 67],
  [43, 50, 58, 62, 65], [46, 53, 58, 62, 65], [50, 57, 62, 65, 69], [45, 52, 57, 62, 64],
];
const BELLS = [74, 76, 77, 79, 81, 84, 86, 88, 89];

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

let ctx = null;
let master;
let reverb;
let dry;
let timer = null;
let nextChord = 0;
let chordIndex = 0;
let nextBell = 0;

function impulse(seconds) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2.6;
  }
  return buf;
}

function setup() {
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain();
  master.gain.value = 0;
  master.connect(ctx.destination);
  reverb = ctx.createConvolver();
  reverb.buffer = impulse(5);
  const wet = ctx.createGain();
  wet.gain.value = 0.85;
  reverb.connect(wet).connect(master);
  dry = ctx.createGain();
  dry.gain.value = 0.35;
  dry.connect(master);
}

function voice(freq, start, length, { type = 'sawtooth', gain = 0.03, attack = 3, cutoff = 900, detune = 7 } = {}) {
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, start);
  env.gain.linearRampToValueAtTime(gain, start + attack);
  env.gain.setValueAtTime(gain, start + length - 3);
  env.gain.linearRampToValueAtTime(0, start + length + 1.5);
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = cutoff;
  filter.Q.value = 0.6;
  filter.connect(env);
  env.connect(reverb);
  env.connect(dry);
  for (const d of [-detune, detune]) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    osc.detune.value = d;
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 0.2 + Math.random() * 0.3;
    lfoGain.gain.value = 4;
    lfo.connect(lfoGain).connect(osc.detune);
    osc.connect(filter);
    osc.start(start);
    lfo.start(start);
    osc.stop(start + length + 2);
    lfo.stop(start + length + 2);
  }
}

function bell(freq, start) {
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, start);
  env.gain.linearRampToValueAtTime(0.035, start + 0.02);
  env.gain.exponentialRampToValueAtTime(0.0001, start + 4);
  env.connect(reverb);
  for (const [mult, g] of [[1, 1], [2.76, 0.25]]) {
    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq * mult;
    og.gain.value = g;
    osc.connect(og).connect(env);
    osc.start(start);
    osc.stop(start + 4.2);
  }
}

function schedule() {
  const ahead = ctx.currentTime + 1.5;
  while (nextChord < ahead) {
    const chord = CHORDS[chordIndex % CHORDS.length];
    const len = CHORD_SECONDS + 2;
    voice(hz(chord[0] - 12), nextChord, len, { type: 'sine', gain: 0.07, cutoff: 400, detune: 2 });
    for (const n of chord) voice(hz(n), nextChord, len, { gain: 0.022, cutoff: 700 + Math.random() * 300 });
    // A soft "choir" an octave up on the top two notes.
    for (const n of chord.slice(-2)) voice(hz(n + 12), nextChord + 1, len - 1, { type: 'triangle', gain: 0.012, cutoff: 1800, attack: 4 });
    chordIndex++;
    nextChord += CHORD_SECONDS;
  }
  while (nextBell < ahead) {
    if (Math.random() < 0.55) bell(hz(BELLS[Math.floor(Math.random() * BELLS.length)]), nextBell);
    nextBell += 1.5 + Math.random() * 2.5;
  }
}

function start() {
  if (!ctx) setup();
  ctx.resume();
  const now = ctx.currentTime;
  master.gain.cancelScheduledValues(now);
  master.gain.setValueAtTime(master.gain.value, now);
  master.gain.linearRampToValueAtTime(VOLUME, now + 4);
  nextChord = Math.max(nextChord, now + 0.1);
  nextBell = Math.max(nextBell, now + 2);
  clearInterval(timer);
  timer = setInterval(schedule, 400);
  schedule();
}

function stop() {
  if (!ctx) return;
  const now = ctx.currentTime;
  master.gain.cancelScheduledValues(now);
  master.gain.setValueAtTime(master.gain.value, now);
  master.gain.linearRampToValueAtTime(0, now + 1.2);
  clearInterval(timer);
  timer = null;
  setTimeout(() => { if (!timer) ctx.suspend(); }, 1400);
}

export function setupMusic(button) {
  if (!button) return;
  let on = localStorage.getItem(KEY) === 'on';
  const show = () => {
    button.setAttribute('aria-pressed', String(on));
    button.title = on ? 'Turn the music off' : 'Turn soft music on';
  };
  show();
  button.addEventListener('click', () => {
    on = !on;
    localStorage.setItem(KEY, on ? 'on' : 'off');
    show();
    if (on) start(); else stop();
  });
  if (on) {
    // Browsers block sound until the first click or key press.
    const kick = (e) => {
      if (e.target === button) return;
      if (on) start();
    };
    window.addEventListener('pointerdown', kick, { once: true });
    window.addEventListener('keydown', kick, { once: true });
  }
  document.addEventListener('visibilitychange', () => {
    if (!ctx || !on) return;
    if (document.hidden) ctx.suspend(); else ctx.resume();
  });
}
