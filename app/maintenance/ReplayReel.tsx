'use client';

import React, { useEffect, useRef, useState } from 'react';
import { GAME_NAMES, type GameId } from '@/lib/game-types';

/**
 * Full-screen background of real gameplay replays that crossfade in rotation (like big GIFs:
 * muted, looping, no controls). Two <video> layers swap: while one plays, the next clip loads in
 * the other, then it fades in over the last second. Landscape clips on wide screens, portrait
 * clips on phones. Reduced-motion users get the still frames, slowly crossfading.
 * Clips: public/replays/<game>-<land|port>.mp4 (+ .jpg poster), made by tests/record-replays.cjs
 * + scripts/encode-replays.sh.
 */
const CLIPS: GameId[] = ['gunner-rush', 'street-clash', 'neon-dash', 'duck-blast', 'dunk-rush', 'strike-bowling'];
const FADE_MS = 1200;
const STILL_MS = 6000;

export default function ReplayReel() {
  const [orient, setOrient] = useState<'land' | 'port' | null>(null);
  const [still, setStill] = useState(false);
  const [slots, setSlots] = useState<[number, number]>([0, 1]);
  const [front, setFront] = useState<0 | 1>(0);
  const [shown, setShown] = useState(false);
  const layerA = useRef<HTMLVideoElement>(null);
  const layerB = useRef<HTMLVideoElement>(null);
  const layer = (i: number) => (i ? layerB : layerA).current;
  const swapping = useRef(false);

  useEffect(() => {
    const mq = window.matchMedia('(max-aspect-ratio: 1/1)');
    const rm = window.matchMedia('(prefers-reduced-motion: reduce)');
    const set = () => {
      setOrient(mq.matches ? 'port' : 'land');
      setStill(rm.matches);
    };
    set();
    mq.addEventListener('change', set);
    rm.addEventListener('change', set);
    return () => {
      mq.removeEventListener('change', set);
      rm.removeEventListener('change', set);
    };
  }, []);

  // Reduced motion: posters only, swapped on a slow timer. Layer n%2 shows clip n, the other
  // keeps the previous clip while it fades out.
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!still || !orient) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- show the first still at once
    setShown(true);
    const t = setInterval(() => setN((x) => x + 1), STILL_MS);
    return () => clearInterval(t);
  }, [still, orient]);
  // Moving clips: start the first one.
  useEffect(() => {
    if (!orient || still) return;
    void layer(0)?.play().catch(() => {});
     
  }, [orient, still]);

  // Fade the next clip in over the end of the current one.
  const onTime = (i: 0 | 1) => {
    const v = layer(i);
    if (still || i !== front || !v || !v.duration || swapping.current) return;
    if (v.duration - v.currentTime > FADE_MS / 1000) return;
    const back = layer(i ^ 1);
    if (!back) return;
    swapping.current = true;
    back.currentTime = 0;
    void back
      .play()
      .catch(() => {})
      .finally(() => {
        setFront((i ^ 1) as 0 | 1);
        // After the fade, load the clip after that into the layer that just faded out.
        setTimeout(() => {
          v.pause();
          setSlots((s) => {
            const ns: [number, number] = [...s];
            ns[i] = (s[i ^ 1] + 1) % CLIPS.length;
            return ns;
          });
          swapping.current = false;
        }, FADE_MS + 100);
      });
  };

  if (!orient) return null;
  const stillFront = (n % 2) as 0 | 1;
  const stillClip = (i: number) => (i === stillFront ? n : n - 1 + CLIPS.length) % CLIPS.length;
  const src = (k: number, ext: 'mp4' | 'jpg') => `/replays/${CLIPS[k]}-${orient}.${ext}`;
  return (
    <div className={`pointer-events-none absolute inset-0 transition-opacity duration-[1500ms] ${shown ? 'opacity-100' : 'opacity-0'}`} aria-hidden data-testid="replay-reel">
      {([0, 1] as const).map((i) =>
        still ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={i} src={src(stillClip(i), 'jpg')} alt="" className="absolute inset-0 w-full h-full object-cover transition-opacity ease-in-out" style={{ opacity: stillFront === i ? 1 : 0, transitionDuration: `${FADE_MS * 1.5}ms` }} />
        ) : (
          <video
            key={`${i}-${orient}`}
            ref={i ? layerB : layerA}
            src={src(slots[i], 'mp4')}
            poster={src(slots[i], 'jpg')}
            muted
            playsInline
            preload="auto"
            disablePictureInPicture
            onPlaying={() => i === 0 && setShown(true)}
            onTimeUpdate={() => onTime(i)}
            // A single clip can't fade into itself: loop it if the other layer never loaded.
            onEnded={(e) => {
              if (front === i) void e.currentTarget.play().catch(() => {});
            }}
            className="absolute inset-0 w-full h-full object-cover transition-opacity ease-in-out"
            style={{ opacity: front === i ? 1 : 0, transitionDuration: `${FADE_MS}ms` }}
            data-testid="replay-video"
            data-game={CLIPS[slots[i]]}
            data-front={front === i ? '1' : '0'}
          />
        ),
      )}
      {/* Keep the text readable: darken, tint toward the page colours, vignette the edges. */}
      <div className="absolute inset-0 bg-[#07060c]/50" />
      <div className="absolute inset-0" style={{ background: 'radial-gradient(75% 60% at 50% 45%, rgba(7,6,12,0.15) 0%, rgba(7,6,12,0.75) 100%)' }} />
      <div className="absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-[#07060c] to-transparent" />
      <div className="absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-[#05050a] to-transparent" />
      {/* "Replay" tag with the game's name */}
      <div className="absolute right-4 top-24 hidden sm:flex items-center gap-2 px-2.5 py-1 rounded-full bg-black/55 ring-1 ring-white/15 text-[10px] font-black tracking-[0.16em] text-white/80" data-testid="replay-tag">
        <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
        REPLAY · {GAME_NAMES[CLIPS[still ? stillClip(stillFront) : slots[front]]].toUpperCase()}
      </div>
    </div>
  );
}
