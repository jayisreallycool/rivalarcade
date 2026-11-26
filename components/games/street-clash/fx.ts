/**
 * Comic-book hit effects for Street Clash: Japanese manga sound-effect lettering (ドカッ! バキッ!),
 * a starburst with halftone dots, and an emoji damage number. Each pops in, hangs a beat and floats
 * away fading. DOM elements over the canvas (cheap, crisp at any resolution); pooled and capped.
 */

export type SfxKind = 'light' | 'heavy' | 'special' | 'super' | 'combo' | 'counter' | 'parry' | 'breaker' | 'reversal' | 'throw' | 'ko' | 'block' | 'first' | 'round' | 'dizzy' | 'wall' | 'bomb' | 'rank';

const WORDS: Record<SfxKind, { jp: string[]; emoji: string }> = {
  light: { jp: ['ドッ!', 'パン!', 'バシ!', 'ペシ!'], emoji: '👊' },
  heavy: { jp: ['ドカッ!', 'バキッ!', 'ズガン!', 'ゴッ!'], emoji: '💥' },
  special: { jp: ['ドーン!', 'ゴォッ!', '必殺!'], emoji: '🔥' },
  super: { jp: ['超必殺!!', 'ドドドド!!'], emoji: '⚡' },
  combo: { jp: ['連撃!', 'コンボ!'], emoji: '🔥' },
  counter: { jp: ['カウンター!'], emoji: '⚡' },
  parry: { jp: ['見切り!'], emoji: '🛡️' },
  breaker: { jp: ['破!'], emoji: '💢' },
  reversal: { jp: ['返し!'], emoji: '🔄' },
  throw: { jp: ['投げ!'], emoji: '🤼' },
  ko: { jp: ['K.O.!!'], emoji: '💀' },
  block: { jp: ['ガード'], emoji: '🛡️' },
  first: { jp: ['先制!'], emoji: '☝️' },
  round: { jp: ['勝負!'], emoji: '🥊' },
  dizzy: { jp: ['ピヨピヨ'], emoji: '💫' },
  wall: { jp: ['ドゴォ!'], emoji: '🧱' },
  bomb: { jp: ['爆!', 'ドカーン!'], emoji: '💣' },
  rank: { jp: ['連撃!'], emoji: '🔥' },
};

const CSS = `
.ra-imp{position:absolute;inset:0;z-index:6;backdrop-filter:invert(1) grayscale(1) contrast(6) brightness(1.2);-webkit-backdrop-filter:invert(1) grayscale(1) contrast(6) brightness(1.2);animation:ra-imp var(--ms) steps(1) forwards}
@keyframes ra-imp{0%{backdrop-filter:invert(1) grayscale(1) contrast(6) brightness(1.2)}50%{backdrop-filter:grayscale(1) contrast(7) brightness(.9)}100%{backdrop-filter:none;opacity:0}}
.ra-impf{position:absolute;inset:0;z-index:5;background:radial-gradient(circle,#fff 0%,#fff8 35%,transparent 75%);mix-blend-mode:screen;animation:ra-impf .4s ease-out forwards}
@keyframes ra-impf{from{transform:scale(.8)}to{opacity:0;transform:scale(1.3)}}
.ra-spd{position:absolute;inset:-25%;z-index:1;background:repeating-conic-gradient(from 0deg at 50% 50%,#fff0 0deg 2.2deg,#ffffff38 2.2deg 2.8deg,#fff0 2.8deg 6deg);mask:radial-gradient(circle,transparent 34%,#000 70%);-webkit-mask:radial-gradient(circle,transparent 34%,#000 70%);animation:ra-spd .55s ease-out forwards}
@keyframes ra-spd{0%{transform:scale(1.35) rotate(0)}100%{transform:scale(1) rotate(4deg);opacity:0}}
.ra-ann{position:absolute;left:50%;top:40%;transform:translate(-50%,-50%);text-align:center;white-space:nowrap;font-family:'Lilita One','Arial Black',system-ui,sans-serif;font-style:italic;line-height:.9;animation:ra-ann var(--dur) cubic-bezier(.2,.9,.25,1) forwards;will-change:transform,opacity;z-index:3}
.ra-ann .t{display:block;font-size:var(--fs);letter-spacing:2px;background:var(--fill);-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-stroke:calc(var(--fs)*.055) #120612;paint-order:stroke fill;filter:drop-shadow(0 calc(var(--fs)*.06) 0 #000) drop-shadow(0 0 18px var(--glow))}
.ra-ann .s{display:block;margin-top:6px;font-size:calc(var(--fs)*.24);color:#fff;-webkit-text-stroke:1px #000;text-shadow:2px 2px 0 #000;letter-spacing:4px}
@keyframes ra-ann{0%{transform:translate(-50%,-50%) scale(3.2);opacity:0;filter:blur(6px)}12%{transform:translate(-50%,-50%) scale(.92);opacity:1;filter:blur(0)}20%{transform:translate(-50%,-50%) scale(1.06)}28%{transform:translate(-50%,-50%) scale(1)}78%{opacity:1;transform:translate(-50%,-50%) scale(1.04)}100%{opacity:0;transform:translate(-50%,-50%) scale(1.5);filter:blur(4px)}}
.ra-cut{position:absolute;left:-10%;right:-10%;top:var(--top);height:var(--h);transform:skewY(-7deg);overflow:hidden;animation:ra-cut 1.25s cubic-bezier(.2,.9,.2,1) forwards;z-index:2}
.ra-cut .band{position:absolute;inset:0;background:linear-gradient(90deg,transparent,var(--c) 12%,var(--c2) 50%,var(--c) 88%,transparent);box-shadow:0 0 40px var(--c)}
.ra-cut .lines{position:absolute;inset:0;background:repeating-linear-gradient(90deg,#fff0 0 18px,#ffffff55 18px 20px,#fff0 20px 46px);animation:ra-cut-lines .35s linear infinite;mix-blend-mode:overlay}
.ra-cut .jp{position:absolute;right:8%;top:50%;transform:translateY(-50%) skewY(7deg);font-family:'Hiragino Kaku Gothic StdN','Noto Sans JP','Yu Gothic',system-ui,sans-serif;font-weight:900;font-size:calc(var(--h)*.95);color:#ffffff22;-webkit-text-stroke:2px #ffffff55;white-space:nowrap}
.ra-cut .who{position:absolute;left:var(--x);top:12%;transform:skewY(7deg);font:900 italic calc(var(--h)*.16)/1 system-ui,sans-serif;letter-spacing:6px;color:#fff;text-shadow:2px 2px 0 #000}
.ra-cut .nm{position:absolute;left:var(--x);top:34%;transform:skewY(7deg);font-family:'Lilita One','Arial Black',system-ui,sans-serif;font-style:italic;font-size:min(calc(var(--h)*.44),calc(var(--w)*.105));line-height:1;color:#fff;-webkit-text-stroke:3px #120612;paint-order:stroke fill;text-shadow:0 0 22px #fff,4px 4px 0 #000;white-space:nowrap;animation:ra-cut-nm 1.25s cubic-bezier(.15,.9,.2,1) forwards}
@keyframes ra-cut{0%{clip-path:inset(48% 0 48% 0);opacity:1}14%{clip-path:inset(0 0 0 0)}80%{clip-path:inset(0 0 0 0);opacity:1}100%{clip-path:inset(50% 0 50% 0);opacity:0}}
@keyframes ra-cut-lines{from{background-position:0 0}to{background-position:-46px 0}}
@keyframes ra-cut-nm{0%{transform:skewY(7deg) translateX(var(--from));opacity:0}18%{transform:skewY(7deg) translateX(0);opacity:1}82%{transform:skewY(7deg) translateX(calc(var(--from)*-.06));opacity:1;filter:blur(0)}100%{transform:skewY(7deg) translateX(calc(var(--from)*-1));opacity:0;filter:blur(8px)}}
.ra-speed{position:absolute;inset:-20%;background:repeating-conic-gradient(from 0deg at 50% 50%,#fff0 0deg 3deg,#ffffff30 3deg 4deg);mask:radial-gradient(circle,transparent 28%,#000 60%);-webkit-mask:radial-gradient(circle,transparent 28%,#000 60%);animation:ra-speed 1.1s ease-out forwards;z-index:1}
@keyframes ra-speed{0%{opacity:0;transform:rotate(0) scale(1.2)}15%{opacity:1}100%{opacity:0;transform:rotate(8deg) scale(1)}}
.ra-vs{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;animation:ra-vs 1.7s ease forwards;z-index:4;background:linear-gradient(115deg,#1e3a8acc 0 49.6%,#fde047 49.6% 50.4%,#7f1d1dcc 50.4%)}
.ra-vs .a,.ra-vs .b{position:absolute;top:50%;font-family:'Lilita One','Arial Black',system-ui,sans-serif;font-style:italic;font-size:clamp(28px,8vw,64px);color:#fff;-webkit-text-stroke:2px #000;paint-order:stroke fill;text-shadow:4px 4px 0 #000;white-space:nowrap}
.ra-vs .a{right:56%;transform:translateY(-110%);animation:ra-vs-a 1.7s cubic-bezier(.2,.9,.2,1) forwards}
.ra-vs .b{left:56%;transform:translateY(10%);animation:ra-vs-b 1.7s cubic-bezier(.2,.9,.2,1) forwards}
.ra-vs .v{font-family:'Lilita One','Arial Black',system-ui,sans-serif;font-style:italic;font-size:clamp(60px,18vw,140px);background:linear-gradient(#fff,#fde047 45%,#f97316 70%,#dc2626);-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-stroke:4px #120612;paint-order:stroke fill;filter:drop-shadow(0 6px 0 #000);animation:ra-vs-v 1.7s cubic-bezier(.2,.9,.2,1) forwards}
.ra-vs .sub{position:absolute;bottom:22%;left:0;right:0;text-align:center;font:900 13px system-ui,sans-serif;letter-spacing:6px;color:#fde047;text-shadow:2px 2px 0 #000}
@keyframes ra-vs{0%{opacity:0}10%{opacity:1}82%{opacity:1}100%{opacity:0}}
@keyframes ra-vs-a{0%{transform:translate(-120%,-110%)}20%{transform:translate(0,-110%)}100%{transform:translate(4%,-110%)}}
@keyframes ra-vs-b{0%{transform:translate(120%,10%)}20%{transform:translate(0,10%)}100%{transform:translate(-4%,10%)}}
@keyframes ra-vs-v{0%{transform:scale(4);opacity:0}22%{transform:scale(.9);opacity:1}30%{transform:scale(1.05)}100%{transform:scale(1)}}
.ra-fx{position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:15}
.ra-sfx{position:absolute;transform:translate(-50%,-50%) rotate(var(--rot)) scale(var(--s));animation:ra-sfx var(--dur) cubic-bezier(.2,.9,.3,1) forwards;text-align:center;white-space:nowrap;font-style:italic;font-weight:900;line-height:.95;will-change:transform,opacity}
.ra-sfx .jp{display:block;position:relative;font-family:'Hiragino Kaku Gothic StdN','Hiragino Sans','Noto Sans JP','Yu Gothic','Meiryo',system-ui,sans-serif;font-size:calc(30px*var(--big));letter-spacing:-1px;background:var(--fill);-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-stroke:calc(2px*var(--big)) #12060a;filter:drop-shadow(3px 3px 0 #000)}
.ra-sfx .en{display:block;position:relative;margin-top:2px;font-family:system-ui,sans-serif;font-size:calc(14px*var(--big));color:#fff;-webkit-text-stroke:1px #000;text-shadow:2px 2px 0 #000,0 0 8px var(--glow)}
.ra-sfx .burst{position:absolute;left:50%;top:42%;width:calc(120px*var(--big));height:calc(120px*var(--big));transform:translate(-50%,-50%) rotate(var(--rot2));background:radial-gradient(circle,#fff 0 18%,var(--burst) 19% 52%,transparent 53%);clip-path:polygon(50% 0%,57% 33%,79% 10%,68% 39%,98% 32%,73% 52%,100% 68%,68% 63%,77% 92%,55% 70%,45% 100%,40% 70%,18% 90%,30% 62%,0% 66%,27% 50%,3% 30%,32% 38%,22% 8%,43% 32%);opacity:.9;animation:ra-burst .32s ease-out forwards}
.ra-sfx .burst::after{content:'';position:absolute;inset:0;background-image:radial-gradient(#0008 28%,transparent 30%);background-size:7px 7px;mix-blend-mode:multiply}
.ra-sfx .lines{position:absolute;left:50%;top:45%;width:calc(190px*var(--big));height:calc(190px*var(--big));transform:translate(-50%,-50%);background:repeating-conic-gradient(from 0deg,#fff0 0deg 7deg,#fff9 7deg 9deg);mask:radial-gradient(circle,transparent 30%,#000 32%,#000 48%,transparent 50%);-webkit-mask:radial-gradient(circle,transparent 30%,#000 32%,#000 48%,transparent 50%);animation:ra-lines .4s ease-out forwards}
@keyframes ra-sfx{0%{transform:translate(-50%,-50%) rotate(var(--rot)) scale(calc(var(--s)*.15));opacity:0}10%{transform:translate(-50%,-50%) rotate(var(--rot)) scale(calc(var(--s)*1.35));opacity:1}22%{transform:translate(-50%,-50%) rotate(var(--rot)) scale(var(--s))}65%{opacity:1;transform:translate(-50%,-70%) rotate(var(--rot)) scale(var(--s))}100%{opacity:0;transform:translate(-50%,-140%) rotate(calc(var(--rot)*1.6)) scale(calc(var(--s)*.85))}}
@keyframes ra-burst{0%{transform:translate(-50%,-50%) rotate(var(--rot2)) scale(.2)}60%{transform:translate(-50%,-50%) rotate(var(--rot2)) scale(1.15)}100%{transform:translate(-50%,-50%) rotate(var(--rot2)) scale(1);opacity:0}}
@keyframes ra-lines{0%{transform:translate(-50%,-50%) scale(.4);opacity:1}100%{transform:translate(-50%,-50%) scale(1.3);opacity:0}}
`;

const STYLE: Record<SfxKind, { fill: string; burst: string; glow: string; big: number; dur: number; lines?: boolean; noBurst?: boolean }> = {
  light: { fill: 'linear-gradient(#fffbe0,#ffd84d 60%,#ff9b2f)', burst: '#ffe066', glow: '#ffd84d', big: 0.85, dur: 0.75, noBurst: true },
  heavy: { fill: 'linear-gradient(#fff7ae,#ff9d2f 55%,#ff3b1f)', burst: '#ff9d2f', glow: '#ff5a1f', big: 1.1, dur: 0.9 },
  special: { fill: 'linear-gradient(#e0fbff,#5ee7ff 50%,#2563eb)', burst: '#7dd3fc', glow: '#38bdf8', big: 1.25, dur: 1.0, lines: true },
  super: { fill: 'linear-gradient(#fff,#f0abfc 40%,#a855f7 75%,#6d28d9)', burst: '#e879f9', glow: '#c084fc', big: 1.7, dur: 1.3, lines: true },
  combo: { fill: 'linear-gradient(#fffbe0,#fde047 45%,#f97316)', burst: '#fde047', glow: '#facc15', big: 1.35, dur: 1.2, lines: true },
  counter: { fill: 'linear-gradient(#fff,#fca5a5 45%,#dc2626)', burst: '#f87171', glow: '#ef4444', big: 1.1, dur: 0.95 },
  parry: { fill: 'linear-gradient(#fff,#bfdbfe 40%,#3b82f6)', burst: '#93c5fd', glow: '#60a5fa', big: 1.3, dur: 1.0, lines: true },
  breaker: { fill: 'linear-gradient(#fff,#fecaca 35%,#ef4444 70%,#7f1d1d)', burst: '#ef4444', glow: '#f87171', big: 1.5, dur: 1.1, lines: true },
  reversal: { fill: 'linear-gradient(#fff,#a7f3d0 40%,#10b981)', burst: '#6ee7b7', glow: '#34d399', big: 1.3, dur: 1.0, lines: true },
  throw: { fill: 'linear-gradient(#fffbe0,#fcd34d 50%,#b45309)', burst: '#fcd34d', glow: '#f59e0b', big: 1.2, dur: 1.0 },
  ko: { fill: 'linear-gradient(#fff,#fde047 35%,#ef4444 70%,#7f1d1d)', burst: '#fde047', glow: '#fde047', big: 2.2, dur: 1.6, lines: true },
  block: { fill: 'linear-gradient(#f8fafc,#94a3b8)', burst: '#cbd5e1', glow: '#94a3b8', big: 0.7, dur: 0.6, noBurst: true },
  first: { fill: 'linear-gradient(#fff,#fde68a 50%,#f59e0b)', burst: '#fde68a', glow: '#fbbf24', big: 1.0, dur: 1.0 },
  round: { fill: 'linear-gradient(#fff,#fbcfe8 45%,#ec4899)', burst: '#f9a8d4', glow: '#ec4899', big: 1.6, dur: 1.2, lines: true },
  dizzy: { fill: 'linear-gradient(#fff,#fef08a 50%,#eab308)', burst: '#fef08a', glow: '#facc15', big: 1.2, dur: 1.2 },
  wall: { fill: 'linear-gradient(#fff,#fed7aa 45%,#ea580c)', burst: '#fdba74', glow: '#f97316', big: 1.3, dur: 1.0, lines: true },
  bomb: { fill: 'linear-gradient(#fff,#fde68a 35%,#f97316 70%,#b91c1c)', burst: '#fb923c', glow: '#f97316', big: 1.6, dur: 1.1, lines: true },
  rank: { fill: 'linear-gradient(#fff,#fde047 40%,#f97316 75%,#dc2626)', burst: '#fde047', glow: '#f97316', big: 1.5, dur: 1.15, lines: true },
};

const ANN: Record<AnnTone, { fill: string; glow: string; fs: number; dur: number }> = {
  round: { fill: 'linear-gradient(#fff,#fde68a 40%,#f59e0b 70%,#b45309)', glow: '#f59e0b', fs: 64, dur: 1.25 },
  count: { fill: 'linear-gradient(#fff,#e0f2fe 40%,#38bdf8 75%,#1d4ed8)', glow: '#38bdf8', fs: 120, dur: 0.6 },
  fight: { fill: 'linear-gradient(#fff,#fde047 35%,#f97316 65%,#dc2626)', glow: '#ef4444', fs: 104, dur: 1.0 },
  ko: { fill: 'linear-gradient(#fff,#fecaca 30%,#ef4444 65%,#7f1d1d)', glow: '#ef4444', fs: 140, dur: 1.9 },
  perfect: { fill: 'linear-gradient(#fff,#fbcfe8 40%,#ec4899 75%,#831843)', glow: '#ec4899', fs: 80, dur: 1.6 },
  win: { fill: 'linear-gradient(#fff,#bbf7d0 40%,#22c55e 75%,#14532d)', glow: '#22c55e', fs: 72, dur: 1.9 },
  lose: { fill: 'linear-gradient(#fff,#e2e8f0 40%,#64748b 75%,#0f172a)', glow: '#94a3b8', fs: 72, dur: 1.9 },
  time: { fill: 'linear-gradient(#fff,#fde68a 40%,#f59e0b 75%,#78350f)', glow: '#f59e0b', fs: 84, dur: 1.4 },
  rank: { fill: 'linear-gradient(#fff,#fde047 40%,#f97316 75%,#dc2626)', glow: '#f97316', fs: 46, dur: 1.0 },
};

let injected = false;
function injectCss() {
  if (injected || typeof document === 'undefined') return;
  injected = true;
  const s = document.createElement('style');
  s.id = 'ra-sfx-css';
  s.textContent = CSS;
  document.head.appendChild(s);
}

export interface SfxLayer {
  pop(x: number, y: number, kind: SfxKind, sub?: string, word?: string): void;
  /** Big centre-screen arcade call ("ROUND 1", "3", "FIGHT!", "K.O.", "PERFECT"). */
  announce(text: string, tone?: AnnTone, sub?: string): void;
  /** Super cut-in: a diagonal band with the move name sweeping across, then vanishing. */
  cutIn(name: string, jp: string, side: 0 | 1, who: string, color?: string): void;
  /** Old-school VS splash between fighters. */
  versus(a: string, b: string, sub: string): void;
  /** Anime IMPACT FRAME: a split-second of inverted, high-contrast black & white, then a flash. */
  impact(power: number): void;
  /** Speed lines rushing in from the screen edges (dashes, power-ups, beams). */
  speed(power: number): void;
  clear(): void;
}

export type AnnTone = 'round' | 'count' | 'fight' | 'ko' | 'perfect' | 'win' | 'lose' | 'time' | 'rank';

/** Comic lettering over the game, positioned in screen pixels. */
export function createSfxLayer(host: HTMLElement): SfxLayer {
  injectCss();
  const layer = document.createElement('div');
  layer.className = 'ra-fx';
  layer.setAttribute('data-testid', 'clash-sfx');
  host.appendChild(layer);
  const live: HTMLElement[] = [];
  return {
    pop(x, y, kind, sub, word) {
      const st = STYLE[kind];
      const w = WORDS[kind];
      const el = document.createElement('div');
      el.className = 'ra-sfx';
      const rot = (Math.random() - 0.5) * 22;
      el.style.cssText = `left:${x}px;top:${y}px;--rot:${rot.toFixed(1)}deg;--rot2:${(Math.random() * 90).toFixed(0)}deg;--s:1;--big:${st.big};--dur:${st.dur}s;--fill:${st.fill};--burst:${st.burst};--glow:${st.glow}`;
      if (st.lines) {
        const l = document.createElement('span');
        l.className = 'lines';
        el.appendChild(l);
      }
      if (!st.noBurst) {
        const b = document.createElement('span');
        b.className = 'burst';
        el.appendChild(b);
      }
      const jp = document.createElement('span');
      jp.className = 'jp';
      jp.textContent = word ?? w.jp[Math.floor(Math.random() * w.jp.length)];
      el.appendChild(jp);
      if (sub !== '') {
        const en = document.createElement('span');
        en.className = 'en';
        en.textContent = `${w.emoji} ${sub ?? ''}`.trim();
        el.appendChild(en);
      }
      layer.appendChild(el);
      live.push(el);
      while (live.length > 12) live.shift()?.remove();
      setTimeout(() => {
        el.remove();
        const i = live.indexOf(el);
        if (i >= 0) live.splice(i, 1);
      }, st.dur * 1000 + 50);
    },
    announce(text, tone = 'round', sub) {
      const st = ANN[tone];
      for (const el of layer.querySelectorAll('.ra-ann')) el.remove();
      const el = document.createElement('div');
      el.className = 'ra-ann';
      el.setAttribute('data-testid', 'clash-announce');
      const fs = Math.round(st.fs * Math.min(1, Math.max(0.55, host.clientWidth / 520)));
      el.style.cssText = `--fs:${fs}px;--dur:${st.dur}s;--fill:${st.fill};--glow:${st.glow}`;
      const t = document.createElement('span');
      t.className = 't';
      t.textContent = text;
      el.appendChild(t);
      if (sub) {
        const s2 = document.createElement('span');
        s2.className = 's';
        s2.textContent = sub;
        el.appendChild(s2);
      }
      layer.appendChild(el);
      setTimeout(() => el.remove(), st.dur * 1000 + 60);
    },
    cutIn(name, jp, side, who, color = '#7c3aed') {
      const h = Math.round(Math.min(150, Math.max(92, host.clientHeight * 0.17)));
      const wrap = document.createElement('div');
      wrap.setAttribute('data-testid', 'clash-cutin');
      const speed = document.createElement('div');
      speed.className = 'ra-speed';
      const el = document.createElement('div');
      el.className = 'ra-cut';
      el.style.cssText = `--top:${Math.round(host.clientHeight * 0.3)}px;--h:${h}px;--w:${host.clientWidth}px;--c:${color}dd;--c2:${color};--x:${side === 0 ? '14%' : '22%'};--from:${side === 0 ? '-120%' : '120%'}`;
      el.innerHTML = '<span class="band"></span><span class="lines"></span><span class="jp"></span><span class="who"></span><span class="nm"></span>';
      (el.querySelector('.jp') as HTMLElement).textContent = jp;
      (el.querySelector('.who') as HTMLElement).textContent = `${who} · SUPER ART`;
      (el.querySelector('.nm') as HTMLElement).textContent = name;
      wrap.append(speed, el);
      layer.appendChild(wrap);
      setTimeout(() => wrap.remove(), 1300);
    },
    impact(power) {
      const inv = document.createElement('div');
      inv.className = 'ra-imp';
      inv.style.setProperty('--ms', `${Math.round(60 + power * 50)}ms`);
      const fl = document.createElement('div');
      fl.className = 'ra-impf';
      fl.style.opacity = String(0.35 + power * 0.45);
      layer.append(inv, fl);
      setTimeout(() => inv.remove(), 140 + power * 60);
      setTimeout(() => fl.remove(), 420);
    },
    speed(power) {
      for (const el of layer.querySelectorAll('.ra-spd')) el.remove();
      const el = document.createElement('div');
      el.className = 'ra-spd';
      el.style.opacity = String(Math.min(1, 0.4 + power * 0.6));
      layer.appendChild(el);
      setTimeout(() => el.remove(), 560);
    },
    versus(a, b, sub) {
      const el = document.createElement('div');
      el.className = 'ra-vs';
      el.setAttribute('data-testid', 'clash-vs');
      el.innerHTML = '<span class="a"></span><span class="v">VS</span><span class="b"></span><span class="sub"></span>';
      (el.querySelector('.a') as HTMLElement).textContent = a;
      (el.querySelector('.b') as HTMLElement).textContent = b;
      (el.querySelector('.sub') as HTMLElement).textContent = sub;
      layer.appendChild(el);
      setTimeout(() => el.remove(), 1750);
    },
    clear() {
      for (const el of live) el.remove();
      live.length = 0;
      layer.replaceChildren();
    },
  };
}
