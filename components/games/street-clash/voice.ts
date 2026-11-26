import { sound } from '@/lib/sound';

/**
 * Street Clash announcer + fighter shouts — real recorded voice clips.
 *
 * The lines live in /public/sfx/clash/*.mp3: an energetic announcer ("ROUND ONE!", "THREE · TWO ·
 * ONE · FIGHT!", "K.O.!", "PERFECT!", "COMBO MODE!", "FINISH IT!", combo ranks…) and fighter shouts
 * ("Dragon… BEAM!", "Energy bomb!"), mastered loud with an arena echo. They're decoded once into
 * Web Audio buffers when the fight opens, so they play instantly and in sync, phones included.
 *
 * Two channels: the ANNOUNCER (big calls cut each other off; small calls are skipped while a big
 * one is talking, so it never lags behind the fight) and the FIGHTERS (shouts; player 2's voice is
 * pitched a little lower). A bass sting lands under the biggest calls. Respects mute + SFX volume.
 * If a clip can't load, the browser's speech voice reads that line instead.
 */

const ANNOUNCER = [
  'round1', 'round2', 'round3', 'round4', 'round5', 'final', 'tiebreak', 'three', 'two', 'one', 'fight',
  'ko', 'perfect', 'time', 'draw', 'youwin', 'youlose', 'winner', 'next',
  'nice', 'great', 'awesome', 'incredible', 'unstoppable', 'legendary', 'godlike', 'double', 'triple', 'streak',
  'counter', 'parry', 'breaker', 'reversal', 'dizzy', 'wall', 'first', 'combomode', 'finish', 'finisher', 'excellent',
] as const;
const SHOUTS = ['beamcharge', 'beamfire', 'rush', 'bomb', 'fireball', 'upper', 'spin', 'rocket', 'teleport', 'slide', 'cmshout', 'finshout'] as const;
const CLIPS: readonly string[] = [...ANNOUNCER, ...SHOUTS];

/** Big calls cut off whatever the announcer is saying. */
const BIG = new Set<string>(['round1', 'round2', 'round3', 'round4', 'round5', 'final', 'tiebreak', 'three', 'two', 'one', 'fight', 'ko', 'perfect', 'time', 'draw', 'youwin', 'youlose', 'winner', 'next', 'combomode', 'finish', 'finisher', 'breaker']);
const STING = new Set<string>(['fight', 'ko', 'finish', 'finisher', 'combomode', 'beamfire', 'final']);
const SAY: Record<string, string> = { round1: 'Round one', round2: 'Round two', round3: 'Round three', round4: 'Round four', round5: 'Round five', final: 'Final round', tiebreak: 'Tie breaker', ko: 'K.O.', youwin: 'You win', youlose: 'You lose', next: 'Here comes a new challenger', combomode: 'Combo mode', finish: 'Finish it', finisher: 'Obliterated', beamcharge: 'Dragon', beamfire: 'Beam', cmshout: "Let's go", finshout: "It's over" };
const RANK: Record<string, string> = { 'NICE!': 'nice', 'GREAT!': 'great', 'AWESOME!': 'awesome', 'INCREDIBLE!': 'incredible', 'UNSTOPPABLE!': 'unstoppable', 'LEGENDARY!': 'legendary', 'GODLIKE!!': 'godlike', 'Double combo': 'double', 'Triple combo': 'triple', 'Combo streak': 'streak' };
const SHOUT_SET = new Set<string>(SHOUTS);

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const buf = new Map<string, AudioBuffer>();
let loading: Promise<void> | null = null;
let annSrc: AudioBufferSourceNode | null = null;
let annBig = false;
let annEnd = 0;
let shoutEnd = 0;

function audio() {
  if (ctx || typeof window === 'undefined') return ctx;
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new AC();
    master = ctx.createGain();
    master.connect(ctx.destination);
  } catch {
    ctx = null;
  }
  return ctx;
}

/** Fetch + decode every clip (~700 KB). Safe to call more than once. */
export function loadVoice() {
  if (loading) return loading;
  const c = audio();
  if (!c) return Promise.resolve();
  loading = Promise.all(
    CLIPS.map(async (id) => {
      try {
        const r = await fetch(`/sfx/clash/${id}.mp3`);
        if (!r.ok) return;
        const ab = await r.arrayBuffer();
        buf.set(id, await new Promise<AudioBuffer>((res, rej) => c.decodeAudioData(ab, res, rej)));
      } catch {
        /* that line falls back to speech */
      }
    }),
  ).then(() => {});
  return loading;
}

/** Bass thump under the biggest calls. */
function sting(power: number) {
  const c = audio();
  if (!c || !master) return;
  const t = c.currentTime;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'sawtooth';
  o.frequency.setValueAtTime(130, t);
  o.frequency.exponentialRampToValueAtTime(40, t + 0.35);
  g.gain.setValueAtTime(0.4 * power, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 800;
  o.connect(lp).connect(g).connect(master);
  o.start(t);
  o.stop(t + 0.5);
}

function speak(text: string, big: boolean) {
  const s = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
  if (!s) return;
  if (big) s.cancel();
  else if (s.speaking) return;
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.pitch = 0.6;
    u.rate = 1.05;
    u.volume = Math.min(1, sound.volume.sfx);
    s.speak(u);
  } catch {}
}

function play(id: string, opts: { shout?: boolean; rate?: number } = {}) {
  if (!sound.enabled || sound.volume.sfx <= 0) return;
  const c = audio();
  if (!c || !master) return;
  if (c.state === 'suspended') c.resume().catch(() => {});
  const b = buf.get(id);
  const big = BIG.has(id);
  if (!b) {
    if (!opts.shout) speak(SAY[id] ?? id, big);
    return;
  }
  const now = c.currentTime;
  if (opts.shout) {
    if (now < shoutEnd - 0.15) return; // don't stack shouts
  } else if (big) {
    try {
      annSrc?.stop();
    } catch {}
  } else if (now < annEnd - (annBig ? 0 : 0.2)) return; // something's still being called
  master.gain.value = Math.min(1.4, sound.volume.sfx * 1.25);
  const rate = opts.rate ?? 1;
  const src = c.createBufferSource();
  src.buffer = b;
  src.playbackRate.value = rate;
  src.connect(master);
  src.start();
  const end = now + b.duration / rate;
  if (opts.shout) shoutEnd = end;
  else {
    annSrc = src;
    annBig = big;
    annEnd = end;
  }
  if (STING.has(id)) sting(id === 'ko' || id === 'finisher' ? 1.2 : 0.9);
}

/**
 * Play one line by id (ids travel in live-fight events, so both screens hear the same call).
 * Fighter shouts can name the fighter: `shout:1:bomb` is player 2's voice.
 */
export function vo(line: string) {
  if (line.startsWith('combo:')) {
    const id = RANK[line.slice(6)];
    if (id) play(id);
    return;
  }
  if (/^round\d/.test(line)) {
    play(`round${Math.max(1, Math.min(5, Number(line.slice(5)) || 1))}`);
    return;
  }
  let who = 0;
  let id = line;
  if (line.startsWith('shout:')) {
    const [, w, x] = line.split(':');
    who = Number(w) || 0;
    id = x;
  }
  if (SHOUT_SET.has(id)) play(id, { shout: true, rate: who === 1 ? 0.9 : 1.03 });
  else play(id);
}

/** Call from a tap (start button): phones only start audio inside a user gesture. */
export function primeVoice() {
  const c = audio();
  if (c?.state === 'suspended') c.resume().catch(() => {});
  if (c && master) {
    // a silent blip unlocks iOS audio for the rest of the session
    const s = c.createBufferSource();
    s.buffer = c.createBuffer(1, 1, 22050);
    s.connect(master);
    s.start();
  }
  void loadVoice();
}

export function stopVoice() {
  try {
    annSrc?.stop();
  } catch {}
  annEnd = shoutEnd = 0;
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
}
