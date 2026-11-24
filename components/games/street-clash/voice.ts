import { sound } from '@/lib/sound';

/**
 * Street Clash announcer + fighter shouts.
 *
 * The voice is the browser's own speech (Web Speech API), tuned low and punchy like an old arcade
 * announcer: "ROUND ONE … THREE, TWO, ONE … FIGHT!", "K.O.!", "PERFECT!", combo calls and special
 * move shouts. Under the big calls a synthesised "arcade sting" (bass thump + noise crack) plays so
 * the moment lands even on devices with no speech voices. Respects the game's mute + SFX volume.
 *
 * Priority: high lines (round calls, FIGHT, K.O.) cut off whatever is being said; low lines (shouts,
 * combo words) are dropped if something is already playing, so the voice never lags behind the fight.
 */

type Pri = 'high' | 'low';

let ctx: AudioContext | null = null;
let voice: SpeechSynthesisVoice | null = null;
let picked = false;
let lastLow = 0;

const synth = () => (typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null);

function pickVoice() {
  const s = synth();
  if (!s) return;
  const vs = s.getVoices().filter((v) => v.lang?.toLowerCase().startsWith('en'));
  if (!vs.length) return;
  picked = true;
  // a deep, male-sounding English voice where there is one
  const pref = [/daniel/i, /google uk english male/i, /\bfred\b/i, /\balex\b/i, /\baaron\b/i, /\barthur\b/i, /\bmale\b/i, /david/i, /guy/i, /ryan/i, /george/i];
  for (const re of pref) {
    const v = vs.find((x) => re.test(x.name));
    if (v) {
      voice = v;
      return;
    }
  }
  voice = vs[0];
}
if (typeof window !== 'undefined') synth()?.addEventListener?.('voiceschanged', pickVoice);

function audio() {
  if (ctx || typeof window === 'undefined') return ctx;
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new AC();
  } catch {
    ctx = null;
  }
  return ctx;
}

/** Bass thump + noise crack under the big calls (pure Web Audio — works with no speech voice). */
function sting(power: number) {
  const c = audio();
  if (!c || !sound.enabled) return;
  if (c.state === 'suspended') c.resume().catch(() => {});
  const t = c.currentTime;
  const vol = 0.5 * sound.volume.sfx * power;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'sawtooth';
  o.frequency.setValueAtTime(140, t);
  o.frequency.exponentialRampToValueAtTime(42, t + 0.35);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 900;
  o.connect(lp).connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + 0.5);
  const len = Math.floor(c.sampleRate * 0.25);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const n = c.createBufferSource();
  n.buffer = buf;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 2200;
  bp.Q.value = 0.8;
  const ng = c.createGain();
  ng.gain.value = vol * 0.6;
  n.connect(bp).connect(ng).connect(c.destination);
  n.start(t);
}

function say(text: string, pri: Pri, opts: { pitch?: number; rate?: number; vol?: number } = {}) {
  const s = synth();
  if (!s || !sound.enabled || sound.volume.sfx <= 0) return;
  if (!picked) pickVoice();
  const now = performance.now();
  if (pri === 'low') {
    if (s.speaking || s.pending || now - lastLow < 450) return;
    lastLow = now;
  } else s.cancel();
  try {
    const u = new SpeechSynthesisUtterance(text);
    if (voice) u.voice = voice;
    u.lang = voice?.lang ?? 'en-US';
    u.pitch = opts.pitch ?? 0.35;
    u.rate = opts.rate ?? 1.0;
    u.volume = Math.min(1, (opts.vol ?? 1) * sound.volume.sfx);
    s.speak(u);
  } catch {}
}

const NUM = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

export type VoLine =
  | 'round1' | 'round2' | 'round3' | 'round4' | 'round5' | 'final' | 'tiebreak'
  | 'three' | 'two' | 'one' | 'fight'
  | 'ko' | 'perfect' | 'time' | 'draw' | 'youwin' | 'youlose' | 'winner' | 'next'
  | 'beamcharge' | 'beamfire' | 'rush' | 'bomb' | 'fireball' | 'upper' | 'spin' | 'rocket' | 'teleport' | 'slide'
  | 'counter' | 'parry' | 'breaker' | 'reversal' | 'dizzy' | 'wall' | 'first'
  | `combo:${string}`;

/** Speak one line by id (ids travel in live-fight events, so both screens hear the same call). */
export function vo(line: VoLine | string) {
  if (line.startsWith('combo:')) {
    say(line.slice(6).replace(/!/g, ''), 'low', { pitch: 0.5, rate: 1.05 });
    return;
  }
  if (line.startsWith('round')) {
    const n = Number(line.slice(5));
    say(`Round ${NUM[n] ?? n}`, 'high', { rate: 0.85 });
    sting(0.7);
    return;
  }
  switch (line) {
    case 'final':
      say('Final round', 'high', { rate: 0.8 });
      sting(0.8);
      return;
    case 'tiebreak':
      say('Tie breaker', 'high', { rate: 0.85 });
      sting(0.8);
      return;
    case 'three':
    case 'two':
    case 'one':
      say(line, 'high', { rate: 1.1, pitch: 0.4 });
      return;
    case 'fight':
      say('Fight!', 'high', { rate: 1.0, pitch: 0.2 });
      sting(1);
      return;
    case 'ko':
      say('K. O.', 'high', { rate: 0.6, pitch: 0.2 });
      sting(1.2);
      return;
    case 'perfect':
      say('Perfect!', 'high', { rate: 0.85, pitch: 0.4 });
      return;
    case 'time':
      say('Time!', 'high', { rate: 0.9 });
      return;
    case 'draw':
      say('Draw game', 'high', { rate: 0.9 });
      return;
    case 'youwin':
      say('You win!', 'high', { rate: 0.9, pitch: 0.35 });
      return;
    case 'youlose':
      say('You lose', 'high', { rate: 0.85, pitch: 0.3 });
      return;
    case 'winner':
      say('Winner!', 'high', { rate: 0.9 });
      return;
    case 'next':
      say('Here comes a new challenger!', 'high', { rate: 1.05, pitch: 0.45 });
      return;
    // fighter shouts — higher pitch, quick
    case 'beamcharge':
      say('Dragon...', 'high', { rate: 0.55, pitch: 0.9 });
      return;
    case 'beamfire':
      say('BEAM!', 'high', { rate: 0.9, pitch: 1.0, vol: 1 });
      sting(1.1);
      return;
    case 'rush':
      say('Rush storm!', 'high', { rate: 1.1, pitch: 0.95 });
      sting(0.9);
      return;
    case 'bomb':
      say('Energy bomb!', 'low', { rate: 1.25, pitch: 1.0 });
      return;
    case 'fireball':
      say('Hah!', 'low', { rate: 1.3, pitch: 1.1 });
      return;
    case 'upper':
      say('Haiyah!', 'low', { rate: 1.3, pitch: 1.1 });
      return;
    case 'spin':
      say('Hyaaa!', 'low', { rate: 1.3, pitch: 1.2 });
      return;
    case 'rocket':
      say('Rocket!', 'low', { rate: 1.3, pitch: 1.0 });
      return;
    case 'teleport':
      say('Behind you', 'low', { rate: 1.3, pitch: 0.8 });
      return;
    case 'slide':
      say('Hut!', 'low', { rate: 1.3, pitch: 1.1 });
      return;
    case 'counter':
      say('Counter!', 'low', { pitch: 0.45 });
      return;
    case 'parry':
      say('Parry!', 'low', { pitch: 0.5 });
      return;
    case 'breaker':
      say('Breaker!', 'high', { pitch: 0.4 });
      return;
    case 'reversal':
      say('Reversal!', 'low', { pitch: 0.45 });
      return;
    case 'dizzy':
      say('Dizzy!', 'low', { pitch: 0.6 });
      return;
    case 'wall':
      say('Wall bounce!', 'low', { pitch: 0.5, rate: 1.1 });
      return;
    case 'first':
      say('First attack', 'low', { pitch: 0.45 });
      return;
  }
}

/** Call from a tap (start button): iOS only lets speech and audio start inside a user gesture. */
export function primeVoice() {
  const s = synth();
  if (s && sound.enabled) {
    if (!picked) pickVoice();
    try {
      const u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      s.speak(u);
    } catch {}
  }
  const c = audio();
  if (c?.state === 'suspended') c.resume().catch(() => {});
}

export function stopVoice() {
  synth()?.cancel();
}
