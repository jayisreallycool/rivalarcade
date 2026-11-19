/**
 * Comic-book hit effects for Street Clash: Japanese manga sound-effect lettering (ドカッ! バキッ!),
 * a starburst with halftone dots, and an emoji damage number. Each pops in, hangs a beat and floats
 * away fading. DOM elements over the canvas (cheap, crisp at any resolution); pooled and capped.
 */

export type SfxKind = 'light' | 'heavy' | 'special' | 'super' | 'combo' | 'counter' | 'parry' | 'breaker' | 'reversal' | 'throw' | 'ko' | 'block' | 'first' | 'round';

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
};

const CSS = `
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
  clear(): void;
}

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
    clear() {
      for (const el of live) el.remove();
      live.length = 0;
    },
  };
}
