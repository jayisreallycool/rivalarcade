"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { RivalArcadeMark } from "@/components/brand/RivalArcadeLogo";

/**
 * Cinematic intro ("movie trailer" open) shown over the app:
 *   0  black → light flare → "A RIVALARCADE ORIGINAL"
 *   1  fast cuts of real gameplay replays with big titles (letterboxed, flash cuts)
 *   2  riser → the logo slams in: shockwave, gold light sweep, sparks, camera shake
 *   3  RIVAL / ARCADE title + tagline → zooms through into the app
 * Plays when the site is opened at the homepage (once per visit), right after the admin unlock,
 * or any time at /?intro=1.
 * Skippable. Sound is synthesised (Web Audio), and starts on the first tap if the browser
 * blocked it. Reduced-motion users get a short logo fade.
 */

const SEEN_KEY = "ra.intro.seen.v1";
const CUTS: { game: string; at: number; title: string; sub: string }[] = [
  {
    game: "gunner-rush",
    at: 1.6,
    title: "17 GAMES",
    sub: "Pure skill. Same seed for everyone.",
  },
  {
    game: "street-clash",
    at: 2.2,
    title: "1V1 DUELS",
    sub: "Real rivals. Live.",
  },
  { game: "neon-dash", at: 1.4, title: "LIVE CUPS", sub: "Climb the bracket." },
  {
    game: "dunk-rush",
    at: 0.6,
    title: "ONE RANK",
    sub: "Prove you’re the best.",
  },
];
const CUT_MS = 1150;
const T = {
  flare: 0,
  cuts: 1500,
  logo: 1500 + CUTS.length * CUT_MS,
  title: 1500 + CUTS.length * CUT_MS + 1700,
  out: 1500 + CUTS.length * CUT_MS + 4300,
  done: 1500 + CUTS.length * CUT_MS + 5200,
};

// ------------------------------------------------------------------------------------- sound

type Sfx = { ctx: AudioContext; master: GainNode };
function makeSfx(): Sfx | null {
  try {
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    const ctx = new AC();
    const master = ctx.createGain();
    master.gain.value = 0.55;
    master.connect(ctx.destination);
    return { ctx, master };
  } catch {
    return null;
  }
}
function noise(s: Sfx, secs: number) {
  const buf = s.ctx.createBuffer(
    1,
    Math.ceil(s.ctx.sampleRate * secs),
    s.ctx.sampleRate,
  );
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = s.ctx.createBufferSource();
  src.buffer = buf;
  return src;
}
/** Deep cinematic "boom" (sub sweep + filtered noise burst). */
function boom(s: Sfx, when = 0, big = false) {
  const t = s.ctx.currentTime + when;
  const o = s.ctx.createOscillator();
  const g = s.ctx.createGain();
  o.type = "sine";
  o.frequency.setValueAtTime(big ? 110 : 90, t);
  o.frequency.exponentialRampToValueAtTime(
    big ? 28 : 38,
    t + (big ? 1.6 : 0.7),
  );
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(big ? 1 : 0.7, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + (big ? 2.4 : 0.9));
  o.connect(g).connect(s.master);
  o.start(t);
  o.stop(t + 2.6);
  const n = noise(s, big ? 1.4 : 0.4);
  const f = s.ctx.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.setValueAtTime(big ? 2400 : 1400, t);
  f.frequency.exponentialRampToValueAtTime(120, t + (big ? 1.3 : 0.35));
  const ng = s.ctx.createGain();
  ng.gain.setValueAtTime(big ? 0.55 : 0.3, t);
  ng.gain.exponentialRampToValueAtTime(0.0001, t + (big ? 1.4 : 0.4));
  n.connect(f).connect(ng).connect(s.master);
  n.start(t);
}
/** Rising noise + pitch "riser" into the logo hit. */
function riser(s: Sfx, secs: number, when = 0) {
  const t = s.ctx.currentTime + when;
  const n = noise(s, secs);
  const f = s.ctx.createBiquadFilter();
  f.type = "bandpass";
  f.Q.value = 4;
  f.frequency.setValueAtTime(300, t);
  f.frequency.exponentialRampToValueAtTime(6000, t + secs);
  const g = s.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.35, t + secs * 0.95);
  g.gain.exponentialRampToValueAtTime(0.0001, t + secs);
  n.connect(f).connect(g).connect(s.master);
  n.start(t);
  const o = s.ctx.createOscillator();
  const og = s.ctx.createGain();
  o.type = "sawtooth";
  o.frequency.setValueAtTime(70, t);
  o.frequency.exponentialRampToValueAtTime(420, t + secs);
  og.gain.setValueAtTime(0.0001, t);
  og.gain.exponentialRampToValueAtTime(0.08, t + secs * 0.9);
  og.gain.exponentialRampToValueAtTime(0.0001, t + secs);
  const lp = s.ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 1800;
  o.connect(lp).connect(og).connect(s.master);
  o.start(t);
  o.stop(t + secs + 0.1);
}
/** Short airy whoosh (flare, zoom-out). */
function whoosh(s: Sfx, when = 0, secs = 0.7) {
  const t = s.ctx.currentTime + when;
  const n = noise(s, secs);
  const f = s.ctx.createBiquadFilter();
  f.type = "bandpass";
  f.Q.value = 1.2;
  f.frequency.setValueAtTime(500, t);
  f.frequency.exponentialRampToValueAtTime(3500, t + secs * 0.6);
  f.frequency.exponentialRampToValueAtTime(800, t + secs);
  const g = s.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.4, t + secs * 0.5);
  g.gain.exponentialRampToValueAtTime(0.0001, t + secs);
  n.connect(f).connect(g).connect(s.master);
  n.start(t);
}
/** Bright shimmer chord for the title. */
function shimmer(s: Sfx, when = 0) {
  const t = s.ctx.currentTime + when;
  for (const [i, hz] of [523.25, 659.25, 783.99, 1046.5].entries()) {
    const o = s.ctx.createOscillator();
    const g = s.ctx.createGain();
    o.type = "triangle";
    o.frequency.value = hz;
    g.gain.setValueAtTime(0.0001, t + i * 0.05);
    g.gain.exponentialRampToValueAtTime(0.07, t + i * 0.05 + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
    o.connect(g).connect(s.master);
    o.start(t + i * 0.05);
    o.stop(t + 2);
  }
}

// ------------------------------------------------------------------------------------- intro

/**
 * Start a clip (muted, inline). If the phone refuses (iOS Low Power Mode, data saver), the
 * poster frame stays up with the zoom move, so the cut still reads as a shot; it retries once
 * the clip can play.
 */
function playClip(v: HTMLVideoElement) {
  v.muted = true;
  const p = v.play();
  if (p)
    p.catch(() => {
      v.addEventListener("canplay", () => void v.play().catch(() => {}), {
        once: true,
      });
    });
}

/** Set right before the owner's unlock sends the browser to the homepage. */
export const PLAY_NEXT_KEY = "ra.intro.next";
const SESSION_KEY = "ra.intro.session";

/**
 * Should the intro play on this visit?
 *  · every time the site is opened at rivalarcade.vercel.app (once per visit/tab — a reload in
 *    the same tab doesn't replay it)
 *  · right after the owner unlocks the construction screen
 *  · ?intro=1 still forces it (and is tidied out of the address bar)
 */
function wantIntro(): boolean {
  try {
    const u = new URL(window.location.href);
    let forced = false;
    if (u.searchParams.has("intro")) {
      u.searchParams.delete("intro");
      window.history.replaceState(
        null,
        "",
        u.pathname + (u.search ? u.search : "") + u.hash,
      );
      forced = true;
    }
    if (sessionStorage.getItem(PLAY_NEXT_KEY)) {
      sessionStorage.removeItem(PLAY_NEXT_KEY);
      forced = true;
    }
    if (forced) return true;
    // Automated test builds only play it when asked.
    if (process.env.NEXT_PUBLIC_RA_TEST_AUTH === "1") return false;
    return !sessionStorage.getItem(SESSION_KEY);
  } catch {
    return false;
  }
}

export default function MovieIntro() {
  const [on, setOn] = useState(false);
  const [now, setNow] = useState(-1);
  const reelGo = useRef(false); // the cuts have started (the warm-up must not pause it then)
  const reelT0 = useRef(0); // performance.now() when the cuts started
  const lastJump = useRef(0);
  const [ending, setEnding] = useState(false);
  const [muted, setMuted] = useState(false);
  // Phones get the reel as an animated WebP image: images animate everywhere (no autoplay
  // rules, no Low Power Mode pause, no tap needed). Computers get the MP4.
  const [mobile, setMobile] = useState(false);
  const [anim, setAnim] = useState<string | null>(null); // blob: URL of the animated reel, set at the first cut
  const animBlob = useRef<Blob | null>(null);
  const [orient, setOrient] = useState<"land" | "port">("land");
  const sfx = useRef<Sfx | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const reel = useRef<HTMLVideoElement | null>(null);
  const [live, setLive] = useState(false); // the reel is actually drawing frames
  const started = useRef(false);

  const finish = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    try {
      localStorage.setItem(SEEN_KEY, "1");
      sessionStorage.setItem(SESSION_KEY, "1");
    } catch {
      /* private mode */
    }
    setEnding(true);
    setTimeout(() => {
      setOn(false);
      setAnim((u) => {
        if (u) URL.revokeObjectURL(u);
        return null;
      });
      void sfx.current?.ctx.close().catch(() => {});
      sfx.current = null;
    }, 700);
  }, []);

  useEffect(() => {
    if (!wantIntro()) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- decided once on mount
    setOn(true);
    const o = window.matchMedia("(max-aspect-ratio: 1/1)").matches
      ? "port"
      : "land";
    setOrient(o);
    const phone =
      window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 900;
    setMobile(phone);
    if (phone)
      // download the animated reel during the opening flare (~380 KB portrait)
      void fetch(`/intro/reel-${o}.webp`)
        .then((r) => (r.ok ? r.blob() : null))
        .then((b) => {
          animBlob.current = b;
        })
        .catch(() => {});
  }, []);

  // Run the timeline.
  useEffect(() => {
    if (!on || started.current) return;
    started.current = true;
    document.documentElement.style.overflow = "hidden";
    const at = (ms: number, f: () => void) =>
      timers.current.push(setTimeout(f, ms));
    // One pre-cut reel (all four gameplay cuts in a single ~4.7 s file), so a phone only has to
    // load and decode ONE video. Phones (iOS especially) won't buffer video before playback, so
    // start it muted right away, then park it on frame 0 until the cuts begin. If the phone
    // refuses video (Low Power Mode, data saver), the still frame of each cut shows instead.
    const v = reel.current;
    if (v) {
      v.muted = true;
      v.setAttribute("muted", "");
      v.setAttribute("playsinline", "");
      v.setAttribute("webkit-playsinline", "");
      const p = v.play();
      if (p)
        p.then(() => {
          if (!reelGo.current) {
            v.pause();
            try {
              v.currentTime = 0;
            } catch {
              /* ignore */
            }
          }
        }).catch(() => {});
    }
    sfx.current = makeSfx();
    const s = sfx.current;

    setMuted(!s || s.ctx.state !== "running");
    const play = (f: (s: Sfx) => void) => {
      if (s && s.ctx.state === "running") f(s);
    };
    const cue = (ms: number) => at(ms, () => setNow(ms));
    cue(T.flare);
    at(T.flare + 250, () => play((x) => whoosh(x, 0, 1.1)));
    CUTS.forEach((_c, i) => {
      const ms = T.cuts + i * CUT_MS;
      if (i === 0)
        at(ms - 40, () => {
          reelGo.current = true;
          reelT0.current = performance.now();
          // phones: a fresh blob URL makes the animated image start on its first frame right now
          if (animBlob.current) setAnim(URL.createObjectURL(animBlob.current));
          const v = reel.current;
          if (!v) return;
          try {
            v.currentTime = 0;
          } catch {
            /* ignore */
          }
          playClip(v);
        });
      cue(ms);
      at(ms, () => play((x) => boom(x)));
    });
    at(T.logo - 1300, () => play((x) => riser(x, 1.3)));
    cue(T.logo);
    at(T.logo, () => play((x) => boom(x, 0, true)));
    cue(T.title);
    at(T.title, () => play((x) => shimmer(x)));
    at(T.out - 150, () => play((x) => whoosh(x, 0, 0.9)));
    cue(T.out);
    at(T.done, finish);
    return () => {
      document.documentElement.style.overflow = "";
    };
  }, [on, finish]);

  useEffect(() => {
    if (!on) document.documentElement.style.overflow = "";
  }, [on]);

  const unmute = () => {
    const s = sfx.current;
    if (!s) return;
    void s.ctx.resume().then(() => setMuted(s.ctx.state !== "running"));
  };

  if (!on) return null;
  const cut =
    now >= T.cuts && now < T.logo
      ? Math.min(CUTS.length - 1, Math.floor((now - T.cuts) / CUT_MS))
      : -1;
  const scene =
    now < 0 ? -1 : now < T.cuts ? 0 : now < T.logo ? 1 : now < T.out ? 2 : 3;
  const titled = now >= T.title;
  return (
    <div
      className={`ra-intro fixed inset-0 z-[10000] bg-black overflow-hidden select-none ${ending ? "ra-intro-end" : ""} ${scene === 3 ? "ra-intro-out" : ""}`}
      role="dialog"
      aria-label="RivalArcade intro"
      data-testid="movie-intro"
      data-scene={scene}
      onPointerDown={muted ? unmute : undefined}
      onClick={muted ? unmute : undefined}
    >
      <style>{CSS}</style>

      {/* Scene 0: flare + credit */}
      {scene === 0 && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="ra-flare" />
          <p className="ra-credit text-[11px] sm:text-sm font-black tracking-[0.6em] text-white/85 pl-[0.6em]">
            A RIVALARCADE ORIGINAL
          </p>
        </div>
      )}

      {/* Scene 1: gameplay cuts */}
      {/* (opacity, not visibility: iOS Safari won't start a video it considers hidden) */}
      <div
        className="absolute inset-0"
        style={{ opacity: scene === 1 ? 1 : 0, pointerEvents: "none" }}
        aria-hidden={scene !== 1}
      >
        {/* still frame of each cut: shows instantly, and stays as the picture if the phone won't play video */}
        {CUTS.map((c, i) => (
          // eslint-disable-next-line @next/next/no-img-element -- tiny local stills, must be in the DOM up front
          <img
            key={c.game}
            src={`/intro/cut${i}-${orient}.jpg`}
            alt=""
            decoding="async"
            className={`absolute inset-0 w-full h-full object-cover ${cut === i ? "ra-cut" : ""}`}
            style={{ opacity: cut === i ? 1 : 0 }}
          />
        ))}
        {anim && (
          // eslint-disable-next-line @next/next/no-img-element -- animated reel from a blob URL
          <img
            src={anim}
            alt=""
            className="absolute inset-0 w-full h-full object-cover"
            style={{ opacity: cut >= 0 ? 1 : 0 }}
            data-testid="intro-anim"
          />
        )}
        {!mobile && (
          <video
            ref={reel}
            src={`/intro/reel-${orient}.mp4`}
            muted
            playsInline
            preload="auto"
            disablePictureInPicture
            disableRemotePlayback
            controls={false}
            onTimeUpdate={(e) => {
              // Only show the reel while it matches the cut on screen (slow phone data can make it
              // start late); otherwise the still frame stays up, and a late reel jumps ahead to catch up.
              const v = e.currentTarget;
              if (!reelGo.current || v.paused) return;
              const want = (performance.now() - reelT0.current) / 1000;
              const drift = want - v.currentTime;
              const ok = v.currentTime > 0.04 && Math.abs(drift) < 0.3;
              if (ok !== live) setLive(ok);
              const now2 = performance.now();
              if (
                drift > 0.5 &&
                want < (v.duration || 4.6) - 0.3 &&
                now2 - lastJump.current > 900
              ) {
                lastJump.current = now2;
                try {
                  v.currentTime = want + 0.25;
                } catch {
                  /* not seekable yet */
                }
              }
            }}
            className="absolute inset-0 w-full h-full object-cover"
            style={{
              opacity: live && cut >= 0 ? 1 : 0,
              transition: "opacity .12s",
            }}
            data-testid="intro-clip"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-black/40" />
        {cut >= 0 && (
          <div
            key={cut}
            className="absolute inset-x-0 bottom-[22%] sm:bottom-[24%] px-6 text-center"
          >
            <h2
              className="ra-kinetic font-[family-name:var(--font-display)] text-white leading-none text-[16vw] sm:text-[9vw] lg:text-[8rem]"
              data-testid="intro-title"
            >
              {CUTS[cut].title}
            </h2>
            <p className="ra-kinetic-sub mt-2 text-sm sm:text-lg font-bold text-white/80">
              {CUTS[cut].sub}
            </p>
          </div>
        )}
        {cut >= 0 && (
          <div
            key={`f${cut}`}
            className="ra-flash absolute inset-0 bg-white pointer-events-none"
          />
        )}
      </div>

      {/* Scene 2/3: logo slam + title */}
      {scene >= 2 && (
        <div className="ra-shake absolute inset-0 flex flex-col items-center justify-center">
          <div className="ra-burst absolute inset-0" />
          <div className="ra-ring absolute left-1/2 top-1/2" />
          <div className="ra-ring ra-ring2 absolute left-1/2 top-1/2" />
          {Array.from({ length: 22 }, (_, i) => (
            <span
              key={i}
              className="ra-spark absolute left-1/2 top-1/2"
              style={
                {
                  ["--a" as string]: `${(i / 22) * 360}deg`,
                  ["--d" as string]: `${120 + ((i * 53) % 140)}px`,
                  animationDelay: `${(i % 5) * 18}ms`,
                } as React.CSSProperties
              }
            />
          ))}
          <div className="sm:scale-[1.4] lg:scale-[1.6] sm:mb-10 lg:mb-14">
            <div className="ra-logo relative">
              <RivalArcadeMark size={150} />
              <div className="ra-sweep absolute inset-0 overflow-hidden rounded-[28%]" />
            </div>
          </div>
          <div
            className={`mt-6 flex items-baseline gap-3 font-[family-name:var(--font-display)] text-[13vw] sm:text-7xl lg:text-8xl leading-none ${titled ? "" : "invisible"}`}
            data-testid="intro-name"
          >
            <span className={titled ? "ra-word-l text-white" : ""}>RIVAL</span>
            <span className={titled ? "ra-word-r ra-gold-text" : ""}>
              ARCADE
            </span>
          </div>
          <p
            className={`mt-4 text-[11px] sm:text-sm font-black tracking-[0.5em] pl-[0.5em] text-[var(--ra-gold,#e9b949)] ${titled ? "ra-tag" : "invisible"}`}
          >
            SKILL · NOT · LUCK
          </p>
        </div>
      )}

      {/* Film look: letterbox, grain, vignette */}
      <div className="ra-bar ra-bar-top absolute inset-x-0 top-0 bg-black" />
      <div className="ra-bar ra-bar-bot absolute inset-x-0 bottom-0 bg-black" />
      <div className="ra-grain absolute inset-[-50%] pointer-events-none" />
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            "radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,0.65) 100%)",
        }}
      />

      {/* Controls */}
      <div className="absolute top-[calc(env(safe-area-inset-top)+14px)] right-3 flex gap-2 z-10">
        {muted && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              unmute();
            }}
            className="h-9 px-3 rounded-full bg-white/10 ring-1 ring-white/20 text-white text-xs font-black backdrop-blur"
            data-testid="intro-sound"
          >
            🔊 Sound on
          </button>
        )}
        <button
          onClick={(e) => {
            e.stopPropagation();
            finish();
          }}
          className="h-9 px-4 rounded-full bg-white/10 ring-1 ring-white/20 text-white text-xs font-black backdrop-blur hover:bg-white/20"
          data-testid="intro-skip"
        >
          Skip ›
        </button>
      </div>
    </div>
  );
}

const CSS = `
.ra-intro{animation:raIntroIn .35s ease-out both}
.ra-intro-end{animation:raIntroEnd .7s ease-in forwards}
.ra-intro-out .ra-shake{animation:raZoomThrough .9s cubic-bezier(.6,0,.9,.4) forwards}
@keyframes raIntroIn{from{opacity:0}to{opacity:1}}
@keyframes raIntroEnd{to{opacity:0;visibility:hidden}}
@keyframes raZoomThrough{0%{transform:scale(1);filter:blur(0)}100%{transform:scale(7);opacity:0;filter:blur(6px)}}

.ra-intro{height:100dvh;width:100vw}
.ra-bar{height:11dvh;z-index:5;animation:raBars 1s cubic-bezier(.2,.8,.2,1) both}
@keyframes raBars{from{height:50dvh}to{height:11dvh}}
.ra-intro video{-webkit-transform:translateZ(0)}
.ra-intro video::-webkit-media-controls,.ra-intro video::-webkit-media-controls-start-playback-button{display:none!important;-webkit-appearance:none}
.ra-intro-out .ra-bar{transition:height .6s ease-in;height:0}

.ra-grain{opacity:.09;z-index:6;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");animation:raGrain .5s steps(6) infinite}
@keyframes raGrain{0%{transform:translate(0,0)}20%{transform:translate(-4%,3%)}40%{transform:translate(3%,-5%)}60%{transform:translate(-6%,-2%)}80%{transform:translate(5%,4%)}100%{transform:translate(0,0)}}

.ra-flare{position:absolute;left:-60%;top:50%;width:220%;height:3px;margin-top:-1px;background:linear-gradient(90deg,transparent,rgba(255,214,120,.0) 30%,#fff3c4 50%,rgba(255,180,60,.0) 70%,transparent);box-shadow:0 0 40px 10px rgba(255,190,80,.45);animation:raFlare 1.5s ease-in-out both}
@keyframes raFlare{0%{transform:translateX(-40%) scaleY(.4);opacity:0}25%{opacity:1}70%{opacity:.9}100%{transform:translateX(30%) scaleY(1);opacity:0}}
.ra-credit{animation:raCredit 1.5s ease-out both}
@keyframes raCredit{0%{opacity:0;letter-spacing:.2em;filter:blur(6px)}35%{opacity:1;filter:blur(0)}80%{opacity:1}100%{opacity:0;letter-spacing:.75em}}

.ra-cut{animation:raCut ${CUT_MS}ms linear both}
@keyframes raCut{0%{transform:scale(1.18) rotate(-.6deg)}100%{transform:scale(1.02) rotate(0)}}
.ra-flash{animation:raFlash .28s ease-out both;mix-blend-mode:screen}
@keyframes raFlash{0%{opacity:.85}100%{opacity:0}}
.ra-kinetic{text-shadow:0 6px 30px rgba(0,0,0,.6),0 0 40px rgba(233,185,73,.35);animation:raKinetic ${CUT_MS}ms cubic-bezier(.2,.9,.2,1) both}
@keyframes raKinetic{0%{transform:translateY(30px) scale(1.25);opacity:0;letter-spacing:.2em;filter:blur(8px)}18%{transform:none;opacity:1;letter-spacing:.02em;filter:blur(0)}82%{opacity:1;transform:scale(1.04)}100%{opacity:0;transform:scale(1.08)}}
.ra-kinetic-sub{animation:raSub ${CUT_MS}ms ease-out both}
@keyframes raSub{0%,15%{opacity:0;transform:translateY(10px)}30%,82%{opacity:1;transform:none}100%{opacity:0}}

.ra-logo{animation:raSlam .75s cubic-bezier(.2,1.4,.3,1) both;filter:drop-shadow(0 0 30px rgba(233,185,73,.55)) drop-shadow(0 10px 30px rgba(0,0,0,.6))}
@keyframes raSlam{0%{transform:scale(4.5) rotate(-8deg);opacity:0;filter:blur(14px)}55%{opacity:1;filter:blur(0)}100%{transform:none;opacity:1}}
.ra-sweep::after{content:'';position:absolute;top:-20%;bottom:-20%;width:35%;left:-60%;background:linear-gradient(100deg,transparent,rgba(255,244,200,.85),transparent);transform:skewX(-18deg);animation:raSweep 1.4s .55s ease-in-out both;mix-blend-mode:overlay}
@keyframes raSweep{to{left:130%}}
.ra-shake{animation:raShake .5s .38s both}
@keyframes raShake{0%,100%{transform:none}15%{transform:translate(-9px,5px)}30%{transform:translate(8px,-7px)}45%{transform:translate(-6px,-4px)}60%{transform:translate(5px,6px)}75%{transform:translate(-3px,2px)}}
.ra-burst{background:radial-gradient(circle at 50% 50%,rgba(255,214,120,.55),rgba(233,120,30,.18) 25%,transparent 55%);animation:raBurst 1.6s .35s ease-out both}
@keyframes raBurst{0%{opacity:0;transform:scale(.3)}15%{opacity:1}100%{opacity:.35;transform:scale(1.4)}}
.ra-ring{width:20px;height:20px;margin:-10px 0 0 -10px;border-radius:50%;border:3px solid rgba(255,220,140,.9);box-shadow:0 0 30px rgba(255,190,80,.8);animation:raRing 1.1s .38s cubic-bezier(.1,.7,.3,1) both}
.ra-ring2{animation-delay:.52s;border-color:rgba(255,255,255,.6)}
@keyframes raRing{0%{transform:scale(0);opacity:1}100%{transform:scale(60);opacity:0;border-width:1px}}
.ra-spark{width:4px;height:18px;margin:-9px 0 0 -2px;border-radius:4px;background:linear-gradient(#fff6d6,#e9b949);animation:raSpark .9s .4s cubic-bezier(.1,.8,.3,1) both}
@keyframes raSpark{0%{transform:rotate(var(--a)) translateY(0) scaleY(1.6);opacity:1}100%{transform:rotate(var(--a)) translateY(calc(var(--d) * -1)) scaleY(.3);opacity:0}}

.ra-gold-text{background:linear-gradient(180deg,#fff1b8,#e9b949 50%,#a86f14);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 4px 18px rgba(233,185,73,.45))}
.ra-word-l{display:inline-block;animation:raWordL .6s cubic-bezier(.2,1.3,.3,1) both}
.ra-word-r{display:inline-block;animation:raWordR .6s .08s cubic-bezier(.2,1.3,.3,1) both}
@keyframes raWordL{from{transform:translateX(-60vw) skewX(20deg);opacity:0}to{transform:none;opacity:1}}
@keyframes raWordR{from{transform:translateX(60vw) skewX(-20deg);opacity:0}to{transform:none;opacity:1}}
.ra-tag{animation:raTag .9s .45s ease-out both}
@keyframes raTag{from{opacity:0;letter-spacing:1.2em}to{opacity:1;letter-spacing:.5em}}

@media (prefers-reduced-motion: reduce){
  /* keep the gameplay and titles; drop the shake, zooms, flashes and grain */
  .ra-shake,.ra-cut,.ra-grain,.ra-burst{animation:none!important}
  .ra-flash,.ra-ring,.ra-spark,.ra-flare{display:none!important}
  .ra-logo,.ra-word-l,.ra-word-r{animation:raIntroIn .8s ease-out both!important}
}
`;
