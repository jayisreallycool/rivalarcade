'use client';

import React, { useCallback, useRef, useState } from 'react';
import * as THREE from 'three';
import { sound } from '@/lib/sound';
import { haptic } from '@/lib/haptics';
import { CameraFeel, ParticleBursts, useGameEngine, useLatest, useThrottledHud } from '@/lib/engine';
import { GameProps } from '@/lib/game-types';
import { mulberry32, randomSeed } from '@/lib/rng';
import { award, popStyle, ScoreBook } from '@/lib/scoring';
import GameShell, { PopupApi, useSwipe } from './GameShell';
import { ArrowUpRight, Undo2, Target } from 'lucide-react';

/**
 * PENALTY KICK — first person, 11 m from goal. Swipe from the ball toward where you want it to
 * go: sideways = across the goal, longer = higher, faster = harder, and bending the end of the
 * swipe curls the ball (it still arrives where you aimed, bending on the way — that's how you get
 * round the defensive wall). Rounds of 5 kicks; score the quota (3, then 4) or it's over. The
 * keeper reacts faster and reads you better every round; walls appear from round 3.
 * Score: goal 1 · through a target ring +2 · top corner +1 · perfect round (5/5) +3.
 * Same targets, walls and keeper for every player (seeded).
 */

const GOAL_Z = -11;
const GOAL_HALF = 3.66;
const GOAL_H = 2.44;
const BALL_R = 0.11;
const KEEPER_Z = GOAL_Z + 0.35;
const WALL_Z = -9.15 + 0.35; // walls stand 9.15 m away... from the ball at 0.35 m
const G = 9.81;
const KICKS = 5;
const quotaFor = (r: number) => (r <= 2 ? 3 : 4);

type Phase = 'ready' | 'playing' | 'over';
interface Kick {
  rings: { x: number; y: number }[];
  wall: { x0: number; n: number } | null;
  guess: number; // 0 = keeper waits; ±1 = keeper commits early to a side
}

export default function PenaltyKick3DGame({ onFinish, seed, rival, match, onExit }: GameProps) {
  const onFinishRef = useLatest(onFinish);
  const seedRef = useLatest(seed);
  const popups = useRef<PopupApi | null>(null);
  const [phase, setPhase] = useState<Phase>('ready');
  const [hud, pushHud] = useThrottledHud({ score: 0, round: 1, kick: 1, goals: 0, quota: quotaFor(1), marks: '' });
  const api = useRef({ start: () => {}, swipe: (_p: { dx: number; dy: number }[], _speed: number, _w: number, _h: number) => {} });
  const path = useRef<{ dx: number; dy: number }[]>([]);
  const hostEl = useRef<HTMLDivElement | null>(null);

  const startGame = useCallback(() => {
    api.current.start();
    setPhase('playing');
  }, []);
  const surface = useSwipe({
    onDrag: (s, ph) => {
      if (ph === 'start') path.current = [{ dx: 0, dy: 0 }];
      else path.current.push({ dx: s.dx, dy: s.dy });
      if (ph === 'end') {
        const r = hostEl.current?.getBoundingClientRect();
        api.current.swipe(path.current, s.speed, r?.width ?? 390, r?.height ?? 844);
      }
    },
  });

  const { hostRef } = useGameEngine(
    {
      background: 0x0b1530,
      fog: { color: 0x0b1530, density: 0.006 },
      camera: { fov: 52, near: 0.05, far: 140, position: [0, 1.35, 3.1], lookAt: [0, 1.1, GOAL_Z] },
      exposure: 1.1,
      bloom: { strength: 0.35, radius: 0.5, threshold: 0.92 },
      environment: 0.6,
      studio: { top: 0xffffff, left: 0x86efac, right: 0x93c5fd },
      grade: { saturation: 1.1, vignette: 0.32 },
    },
    (engine) => {
      const { scene, camera, quality } = engine;
      hostEl.current = engine.renderer.domElement.parentElement as HTMLDivElement;
      const feel = new CameraFeel();
      engine.onResize((_w, _h, aspect) => {
        camera.fov = aspect < 0.7 ? 64 : 50;
        camera.updateProjectionMatrix();
      });
      scene.add(new THREE.HemisphereLight(0xdbeafe, 0x14532d, 1.0));
      for (const x of [-14, 14]) {
        const fl = new THREE.SpotLight(0xffffff, 55, 60, 0.6, 0.5, 1.2);
        fl.position.set(x, 16, -4);
        fl.target.position.set(0, 0, GOAL_Z);
        fl.castShadow = quality.shadows && x < 0;
        scene.add(fl, fl.target);
      }

      // --- pitch with mowing stripes and markings
      const pitchC = document.createElement('canvas');
      pitchC.width = 512;
      pitchC.height = 512;
      {
        const g = pitchC.getContext('2d')!;
        for (let i = 0; i < 16; i++) {
          g.fillStyle = i % 2 ? '#1f8a3b' : '#23983f';
          g.fillRect(0, i * 32, 512, 32);
        }
        g.strokeStyle = 'rgba(255,255,255,0.9)';
        g.lineWidth = 3;
        // goal line, 6-yard box and penalty box (texture spans 40 m × 40 m, goal line at y=96)
        const m = 512 / 40;
        g.strokeRect(256 - 9.16 * m, 96, 18.32 * m, 5.5 * m);
        g.strokeRect(256 - 20.16 * m, 96, 40.32 * m, 16.5 * m);
        g.beginPath();
        g.moveTo(0, 96);
        g.lineTo(512, 96);
        g.stroke();
        g.fillStyle = '#fff';
        g.beginPath();
        g.arc(256, 96 + 11 * m, 2, 0, Math.PI * 2);
        g.fill();
        g.beginPath();
        g.arc(256, 96 + 11 * m, 9.15 * m, 0.2 * Math.PI, 0.8 * Math.PI);
        g.stroke();
      }
      const pitchTex = engine.own(new THREE.CanvasTexture(pitchC));
      pitchTex.colorSpace = THREE.SRGBColorSpace;
      const pitch = new THREE.Mesh(engine.own(new THREE.PlaneGeometry(40, 40)), engine.own(new THREE.MeshStandardMaterial({ map: pitchTex, roughness: 0.95 })));
      pitch.rotation.x = -Math.PI / 2;
      // texture y=96px (of 512) is the goal line → place the plane so that lands on z = GOAL_Z
      pitch.position.set(0, 0, GOAL_Z + 20 - (96 / 512) * 40);
      pitch.receiveShadow = quality.shadows;
      scene.add(pitch);
      const outer = new THREE.Mesh(engine.own(new THREE.PlaneGeometry(200, 200)), engine.own(new THREE.MeshStandardMaterial({ color: 0x1a7a35, roughness: 1 })));
      outer.rotation.x = -Math.PI / 2;
      outer.position.y = -0.01;
      scene.add(outer);
      // stands: dark tiers with a scatter of crowd lights
      const standMat = engine.own(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 1 }));
      const stand = new THREE.Mesh(engine.own(new THREE.BoxGeometry(70, 14, 6)), standMat);
      stand.position.set(0, 4, GOAL_Z - 18);
      stand.rotation.x = -0.35;
      scene.add(stand);
      const crowdGeo = engine.own(new THREE.SphereGeometry(0.42, 6, 4));
      const crowdMat = engine.own(new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.3 }));
      const nCrowd = quality.tier === 'low' ? 250 : 600;
      const crowd = new THREE.InstancedMesh(crowdGeo, crowdMat, nCrowd);
      const cr = mulberry32(7);
      const m4 = new THREE.Matrix4();
      const col = new THREE.Color();
      const pal = [0xef4444, 0x3b82f6, 0xfacc15, 0xffffff, 0x22c55e, 0xf472b6];
      for (let i = 0; i < nCrowd; i++) {
        const row = cr();
        m4.makeTranslation((cr() - 0.5) * 66, 0.5 + row * 10, GOAL_Z - 15.2 - row * 4);
        crowd.setMatrixAt(i, m4);
        crowd.setColorAt(i, col.setHex(pal[Math.floor(cr() * pal.length)]));
      }
      scene.add(crowd);

      // LED boards behind the goal
      const adC = document.createElement('canvas');
      adC.width = 1024;
      adC.height = 64;
      {
        const g = adC.getContext('2d')!;
        g.fillStyle = '#0b1530';
        g.fillRect(0, 0, 1024, 64);
        g.font = '900 40px system-ui, sans-serif';
        g.textBaseline = 'middle';
        for (let i = 0; i < 4; i++) {
          g.fillStyle = i % 2 ? '#22d3ee' : '#f472b6';
          g.fillText(i % 2 ? 'RIVAL ARCADE' : 'PLAY FOR KEEPS', 20 + i * 256, 34);
        }
      }
      const adTex = engine.own(new THREE.CanvasTexture(adC));
      adTex.colorSpace = THREE.SRGBColorSpace;
      adTex.wrapS = THREE.RepeatWrapping;
      adTex.repeat.set(3, 1);
      const ads = new THREE.Mesh(engine.own(new THREE.PlaneGeometry(36, 0.9)), engine.own(new THREE.MeshBasicMaterial({ map: adTex, fog: false })));
      ads.position.set(0, 0.45, GOAL_Z - 4.5);
      scene.add(ads);

      // --- goal: posts, bar and net
      const postMat = engine.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.2 }));
      const postGeo = engine.own(new THREE.CylinderGeometry(0.06, 0.06, GOAL_H, 12));
      for (const s of [-1, 1]) {
        const p = new THREE.Mesh(postGeo, postMat);
        p.position.set(s * GOAL_HALF, GOAL_H / 2, GOAL_Z);
        p.castShadow = quality.shadows;
        scene.add(p);
      }
      const bar = new THREE.Mesh(engine.own(new THREE.CylinderGeometry(0.06, 0.06, GOAL_HALF * 2 + 0.12, 12)), postMat);
      bar.rotation.z = Math.PI / 2;
      bar.position.set(0, GOAL_H, GOAL_Z);
      scene.add(bar);
      const netC = document.createElement('canvas');
      netC.width = netC.height = 64;
      {
        const g = netC.getContext('2d')!;
        g.strokeStyle = 'rgba(255,255,255,0.75)';
        g.lineWidth = 2;
        g.strokeRect(0, 0, 64, 64);
      }
      const netTex = engine.own(new THREE.CanvasTexture(netC));
      netTex.wrapS = netTex.wrapT = THREE.RepeatWrapping;
      netTex.repeat.set(36, 12);
      const netMat = engine.own(new THREE.MeshBasicMaterial({ map: netTex, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
      const netBack = new THREE.Mesh(engine.own(new THREE.PlaneGeometry(GOAL_HALF * 2, GOAL_H)), netMat);
      netBack.position.set(0, GOAL_H / 2, GOAL_Z - 1.6);
      netBack.rotation.x = -0.25;
      scene.add(netBack);
      const netTop = new THREE.Mesh(engine.own(new THREE.PlaneGeometry(GOAL_HALF * 2, 1.7)), netMat);
      netTop.rotation.x = -Math.PI / 2 + 0.25;
      netTop.position.set(0, GOAL_H - 0.1, GOAL_Z - 0.82);
      scene.add(netTop);
      for (const s of [-1, 1]) {
        const side = new THREE.Mesh(engine.own(new THREE.PlaneGeometry(1.7, GOAL_H)), netMat);
        side.rotation.y = Math.PI / 2;
        side.position.set(s * GOAL_HALF, GOAL_H / 2, GOAL_Z - 0.82);
        scene.add(side);
      }

      // --- target rings
      const ringGeo = engine.own(new THREE.TorusGeometry(0.45, 0.04, 8, 32));
      const ringMat = engine.own(new THREE.MeshStandardMaterial({ color: 0xfde047, emissive: 0xfde047, emissiveIntensity: 1.6 }));
      const rings: THREE.Mesh[] = [0, 1].map(() => {
        const r = new THREE.Mesh(ringGeo, ringMat);
        r.visible = false;
        scene.add(r);
        return r;
      });

      // --- keeper (built from simple shapes: jersey, gloves, head)
      const jersey = engine.own(new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.6 }));
      const shorts = engine.own(new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.7 }));
      const skin = engine.own(new THREE.MeshStandardMaterial({ color: 0xc98a5a, roughness: 0.6 }));
      const glove = engine.own(new THREE.MeshStandardMaterial({ color: 0x22d3ee, roughness: 0.5, emissive: 0x0e7490, emissiveIntensity: 0.4 }));
      const keeper = new THREE.Group();
      const kBody = new THREE.Group(); // tilts for dives
      keeper.add(kBody);
      const torso = new THREE.Mesh(engine.own(new THREE.CapsuleGeometry(0.22, 0.5, 4, 10)), jersey);
      torso.position.y = 1.25;
      const head = new THREE.Mesh(engine.own(new THREE.SphereGeometry(0.15, 14, 10)), skin);
      head.position.y = 1.78;
      const legGeo = engine.own(new THREE.CapsuleGeometry(0.09, 0.62, 4, 8));
      const legL = new THREE.Mesh(legGeo, shorts);
      legL.position.set(-0.13, 0.45, 0);
      const legR = legL.clone();
      legR.position.x = 0.13;
      const armGeo = engine.own(new THREE.CapsuleGeometry(0.07, 0.5, 4, 8));
      const armL = new THREE.Group();
      armL.position.set(-0.3, 1.5, 0);
      const aL = new THREE.Mesh(armGeo, jersey);
      aL.position.y = -0.3;
      const gL = new THREE.Mesh(engine.own(new THREE.SphereGeometry(0.1, 10, 8)), glove);
      gL.position.y = -0.62;
      armL.add(aL, gL);
      const armR = armL.clone();
      armR.position.x = 0.3;
      kBody.add(torso, head, legL, legR, armL, armR);
      kBody.traverse((o) => ((o as THREE.Mesh).castShadow = quality.shadows));
      keeper.position.set(0, 0, KEEPER_Z);
      scene.add(keeper);

      // --- defensive wall
      const wallGroup = new THREE.Group();
      const defenderMat = engine.own(new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.6 }));
      const defGeo = engine.own(new THREE.CapsuleGeometry(0.24, 1.2, 4, 10));
      const defHead = engine.own(new THREE.SphereGeometry(0.14, 12, 8));
      scene.add(wallGroup);

      // --- ball
      const ballC = document.createElement('canvas');
      ballC.width = 256;
      ballC.height = 128;
      {
        const g = ballC.getContext('2d')!;
        g.fillStyle = '#fafafa';
        g.fillRect(0, 0, 256, 128);
        g.fillStyle = '#111827';
        for (let i = 0; i < 12; i++) {
          const x = (i % 6) * 44 + (i >= 6 ? 22 : 0);
          const y = i >= 6 ? 88 : 36;
          g.beginPath();
          for (let k = 0; k < 5; k++) {
            const a = (k / 5) * Math.PI * 2 - Math.PI / 2;
            g.lineTo(x + Math.cos(a) * 12, y + Math.sin(a) * 12);
          }
          g.fill();
        }
      }
      const ballTex = engine.own(new THREE.CanvasTexture(ballC));
      ballTex.colorSpace = THREE.SRGBColorSpace;
      const ball = new THREE.Mesh(engine.own(new THREE.SphereGeometry(BALL_R, 24, 16)), engine.own(new THREE.MeshStandardMaterial({ map: ballTex, roughness: 0.4 })));
      ball.castShadow = quality.shadows;
      scene.add(ball);
      const particles = new ParticleBursts(engine);

      // --- state
      let rng = mulberry32(1);
      let round = 1;
      let kickNo = 1;
      let goals = 0;
      let marks: string[] = [];
      let k: Kick | null = null;
      let book = new ScoreBook();
      let playing = false;
      const b = { p: new THREE.Vector3(0, BALL_R, 0), v: new THREE.Vector3(), ax: 0, flying: false, t: 0, done: false, inNet: false };
      const kp = { x: 0, vx: 0, dive: 0, target: 0, targetY: 1, react: 0, lunge: false };
      let wait = 0;
      let ringHit = -1;

      const makeKick = (): Kick => {
        const ringsN = round === 1 ? 1 : rng() < 0.5 ? 1 : 2;
        const rs: { x: number; y: number }[] = [];
        for (let i = 0; i < ringsN; i++) rs.push({ x: (rng() < 0.5 ? -1 : 1) * (1.4 + rng() * 1.6), y: 0.5 + rng() * 1.5 });
        const wall = round >= 3 && rng() < Math.min(0.85, 0.35 + round * 0.12) ? { x0: (rng() < 0.5 ? -1 : 1) * (0.4 + rng() * 1.6), n: 3 + Math.floor(rng() * Math.min(3, round - 1)) } : null;
        const guess = round >= 2 && rng() < Math.min(0.4, 0.12 + round * 0.05) ? (rng() < 0.5 ? -1 : 1) : 0;
        return { rings: rs, wall, guess };
      };

      const setupKick = () => {
        k = makeKick();
        b.p.set(0, BALL_R, 0);
        b.v.set(0, 0, 0);
        b.flying = false;
        b.done = false;
        b.inNet = false;
        b.t = 0;
        ringHit = -1;
        kp.x = 0;
        kp.vx = 0;
        kp.dive = 0;
        kp.lunge = false;
        rings.forEach((r, i) => {
          const rr = k!.rings[i];
          r.visible = !!rr;
          if (rr) r.position.set(rr.x, rr.y, GOAL_Z + 0.02);
        });
        while (wallGroup.children.length) wallGroup.remove(wallGroup.children[0]);
        if (k.wall) {
          for (let i = 0; i < k.wall.n; i++) {
            const d = new THREE.Group();
            const body = new THREE.Mesh(defGeo, defenderMat);
            body.position.y = 0.85;
            const h = new THREE.Mesh(defHead, skin);
            h.position.y = 1.62;
            d.add(body, h);
            d.position.set(k.wall.x0 + (i - (k.wall.n - 1) / 2) * 0.52, 0, WALL_Z);
            d.traverse((o) => ((o as THREE.Mesh).castShadow = quality.shadows));
            wallGroup.add(d);
          }
        }
        pushHud({ round, kick: kickNo, goals, quota: quotaFor(round), marks: marks.join('') }, true);
      };

      const reset = () => {
        rng = mulberry32(seedRef.current ?? randomSeed());
        round = 1;
        kickNo = 1;
        goals = 0;
        marks = [];
        book = new ScoreBook();
        wait = 0;
        particles.clear();
        setupKick();
      };
      reset();

      const finish = () => {
        playing = false;
        sound.playLose();
        haptic('fail');
        popups.current?.banner(`OUT IN ROUND ${round}`, '#f87171');
        pushHud({ score: book.score }, true);
        setPhase('over');
        setTimeout(() => onFinishRef.current(book.score, { maxCombo: round, breakdown: book.breakdown() }), 1500);
      };

      const points = (parts: Record<string, number>, at: THREE.Vector3, tone?: 'bonus' | 'gold' | 'jackpot') => {
        const raw = Object.values(parts).reduce((a, c) => a + c, 0);
        const a = award(raw, {});
        book.record(a, parts);
        const p = engine.toScreen(at);
        popups.current?.pop(`+${a.total}`, p.x, p.y, popStyle(a.total, tone));
        pushHud({ score: book.score }, true);
      };

      /** The kick is decided: goal or not. Then the next kick, round or the end. */
      const decide = (goal: boolean, why: string) => {
        if (b.done) return;
        b.done = true;
        if (goal) {
          goals += 1;
          marks.push('●');
          const parts: Record<string, number> = { Goals: 1 };
          const corner = Math.abs(b.p.x) > GOAL_HALF - 0.85 && b.p.y > GOAL_H - 0.75;
          if (ringHit >= 0) parts['Target rings'] = 2;
          if (corner) parts['Top corners'] = 1;
          points(parts, new THREE.Vector3(b.p.x, b.p.y + 0.4, GOAL_Z), ringHit >= 0 ? 'gold' : corner ? 'bonus' : undefined);
          popups.current?.banner(ringHit >= 0 ? 'GOAL! TARGET +2' : corner ? 'TOP BINS! +1' : 'GOAL!', ringHit >= 0 ? '#fde047' : '#86efac');
          sound.playScore(1.2);
          sound.playCombo(2);
          haptic('big');
          engine.flash(0.4);
          particles.emit(new THREE.Vector3(b.p.x, b.p.y, GOAL_Z - 0.6), 0xffffff, { count: 30, speed: 3, life: 0.7, gravity: 3 });
        } else {
          marks.push('○');
          popups.current?.banner(why, '#fca5a5');
          sound.playBuzzer();
          haptic('fail');
        }
        pushHud({ goals, marks: marks.join('') }, true);
        wait = 1.6;
      };

      const nextKick = () => {
        const left = KICKS - kickNo;
        const need = quotaFor(round) - goals;
        if (need > left) return finish(); // can't make the quota any more
        if (kickNo >= KICKS) {
          if (goals === KICKS) {
            points({ 'Perfect rounds': 3 }, new THREE.Vector3(0, 2, GOAL_Z), 'jackpot');
            popups.current?.banner('PERFECT ROUND +3', '#f472b6');
            sound.playWin();
          } else popups.current?.banner(`ROUND ${round} DONE · ${goals}/${KICKS}`, '#86efac');
          round += 1;
          kickNo = 1;
          goals = 0;
          marks = [];
          wait = 0;
          setTimeout(() => {
            if (!playing) return;
            popups.current?.banner(`ROUND ${round} · SCORE ${quotaFor(round)} OF 5${round === 3 ? ' · WALLS!' : ''}`, '#fde047');
            setupKick();
          }, 1300);
          return;
        }
        kickNo += 1;
        setupKick();
      };

      api.current.start = () => {
        reset();
        playing = true;
        sound.startMusic(0.1);
        popups.current?.banner(`ROUND 1 · SCORE ${quotaFor(1)} OF 5`, '#fde047');
        pushHud({ score: 0 }, true);
      };

      api.current.swipe = (pts, speed, w, h) => {
        if (!playing || b.flying || b.done || !k) return;
        const end = pts[pts.length - 1];
        if (!end || end.dy > -50) return;
        const mid = pts[Math.floor(pts.length * 0.5)] ?? end;
        // where it's going: sideways across the goal, height from swipe length
        const tx = THREE.MathUtils.clamp((end.dx / (w * 0.38)) * GOAL_HALF, -GOAL_HALF - 1.2, GOAL_HALF + 1.2);
        const ty = THREE.MathUtils.clamp((-end.dy / (h * 0.5)) * GOAL_H - 0.1, 0.15, GOAL_H + 1.1);
        // curl: how much the second half of the swipe bends away from the first
        const s1 = mid.dy < -5 ? mid.dx / -mid.dy : 0;
        const s2 = (end.dx - mid.dx) / Math.max(10, -(end.dy - mid.dy));
        const curl = THREE.MathUtils.clamp((s2 - s1) * 1.2, -1.2, 1.2);
        const vz = THREE.MathUtils.clamp(17 + speed * 7, 17, 30);
        const T = -GOAL_Z / vz;
        b.ax = curl * 14;
        b.v.set((tx - 0.5 * b.ax * T * T) / T, (ty - BALL_R + 0.5 * G * T * T) / T, -vz);
        b.flying = true;
        b.t = 0;
        // keeper: reaction delay and read improve every round; sometimes he guesses a side early
        kp.react = Math.max(0.1, 0.34 - round * 0.035);
        const err = (rng() - 0.5) * Math.max(0.5, 2.4 - round * 0.3);
        kp.target = THREE.MathUtils.clamp(tx + err, -GOAL_HALF, GOAL_HALF);
        kp.targetY = ty;
        if (k.guess) {
          kp.target = k.guess * (1.2 + rng() * 1.8);
          kp.react = 0.04;
        }
        sound.playThunk(1.3);
        haptic('light');
        feel.kick(0.25);
      };

      engine.addUpdate((dt, t) => {
        if (playing && wait > 0) {
          wait -= dt;
          if (wait <= 0) nextKick();
        }
        // ball flight
        if (b.flying) {
          b.t += dt;
          const prevZ = b.p.z;
          b.v.y -= G * dt;
          b.v.x += b.ax * dt;
          b.p.addScaledVector(b.v, dt);
          if (b.p.y < BALL_R) {
            b.p.y = BALL_R;
            b.v.y = Math.abs(b.v.y) * 0.5;
            b.v.x *= 0.9;
            b.v.z *= 0.9;
          }
          ball.rotation.x -= b.v.z * dt * 3;
          ball.rotation.y += b.ax * dt * 0.6;
          // the wall
          if (!b.done && k?.wall && prevZ > WALL_Z && b.p.z <= WALL_Z) {
            const hitWall = wallGroup.children.some((d) => Math.abs(d.position.x - b.p.x) < 0.34 && b.p.y < 1.95);
            if (hitWall) {
              b.v.set((Math.random() - 0.5) * 3, 2.5, 6);
              b.ax = 0;
              sound.playPunch(false, true);
              decide(false, 'BLOCKED BY THE WALL');
            }
          }
          // rings (scored as the ball crosses the goal line)
          if (prevZ > GOAL_Z && b.p.z <= GOAL_Z && k) {
            k.rings.forEach((r, i) => {
              if (Math.hypot(b.p.x - r.x, b.p.y - r.y) < 0.45) ringHit = i;
            });
          }
          // keeper save check
          if (!b.done && prevZ > KEEPER_Z && b.p.z <= KEEPER_Z) {
            const kx = kp.x;
            const reachX = 0.38 + Math.abs(kp.dive) * 0.75;
            const reachY = 2.2 - Math.abs(kp.dive) * 0.85;
            const lowGap = Math.abs(kp.dive) > 0.6 ? 0.25 : 0;
            const inX = Math.abs(b.p.x - (kx + Math.sign(kp.dive) * Math.abs(kp.dive) * 0.55)) < reachX;
            if (inX && b.p.y < reachY + 0.25 && b.p.y > lowGap) {
              b.v.set((b.p.x - kx) * 2 + (Math.random() - 0.5) * 2, 3, 7);
              b.ax = 0;
              sound.playPunch(true);
              particles.emit(b.p.clone(), 0x22d3ee, { count: 18, speed: 3, life: 0.4, gravity: 3 });
              decide(false, 'SAVED!');
            }
          }
          // posts and crossbar
          if (!b.done && prevZ > GOAL_Z && b.p.z <= GOAL_Z) {
            const nearPost = Math.abs(Math.abs(b.p.x) - GOAL_HALF) < BALL_R + 0.06 && b.p.y < GOAL_H + 0.06;
            const nearBar = Math.abs(b.p.y - GOAL_H) < BALL_R + 0.06 && Math.abs(b.p.x) < GOAL_HALF;
            if (nearPost || nearBar) {
              b.v.set(b.v.x * -0.4, nearBar ? 2 : b.v.y * 0.5, 5);
              b.ax = 0;
              sound.playBell(1);
              decide(false, nearBar ? 'OFF THE BAR!' : 'OFF THE POST!');
            } else if (Math.abs(b.p.x) < GOAL_HALF && b.p.y < GOAL_H) {
              b.inNet = true;
              decide(true, '');
            } else decide(false, 'WIDE!');
          }
          // net catches the ball
          if (b.inNet && b.p.z < GOAL_Z - 1.2) {
            b.p.z = GOAL_Z - 1.2;
            b.v.set(0, Math.min(0, b.v.y), 0);
            b.ax = 0;
          }
          if (b.t > 3) b.flying = false;
        }
        ball.position.copy(b.p);
        // keeper motion
        if (b.flying && b.t > kp.react && !kp.lunge) kp.lunge = true;
        if (kp.lunge) {
          const want = kp.target - kp.x;
          const maxV = 5.8 + round * 0.45;
          kp.vx = THREE.MathUtils.clamp(want * 9, -maxV, maxV);
          kp.x += kp.vx * dt;
          const diveAmt = THREE.MathUtils.clamp((kp.target - 0) / GOAL_HALF, -1, 1) * (kp.targetY < 1.6 || Math.abs(kp.target) > 1.2 ? 1 : 0.35);
          kp.dive += (diveAmt - kp.dive) * Math.min(1, dt * 7);
        } else {
          // bouncing on his toes, mirroring you a little
          kp.x += (Math.sin(t * 1.7) * 0.25 - kp.x) * Math.min(1, dt * 2);
          kp.dive *= 0.9;
        }
        keeper.position.x = kp.x;
        kBody.rotation.z = -kp.dive * 1.15;
        kBody.position.y = Math.abs(kp.dive) > 0.2 ? -Math.abs(kp.dive) * 0.3 + 0.35 * Math.abs(kp.dive) : Math.abs(Math.sin(t * 6)) * 0.05;
        armL.rotation.z = kp.lunge ? -2.6 : -0.5 + Math.sin(t * 6) * 0.1;
        armR.rotation.z = kp.lunge ? 2.6 : 0.5 - Math.sin(t * 6) * 0.1;
        adTex.offset.x = (t * 0.05) % 1;
        rings.forEach((r, i) => {
          r.rotation.z = t * 0.6;
          (r.material as THREE.MeshStandardMaterial).emissiveIntensity = ringHit === i ? 4 : 1.4 + Math.sin(t * 5) * 0.4;
        });
        const off = feel.update(dt, t, 0);
        camera.position.set(off.x, 1.35 + off.y, 3.1);
        camera.lookAt(0, 1.1, GOAL_Z);
      });

      return () => {
        api.current = { start: () => {}, swipe: () => {} };
      };
    },
    [],
  );

  return (
    <GameShell
      title="PENALTY KICK"
      accent="#22c55e"
      hostRef={hostRef}
      popupsRef={popups}
      phase={phase}
      onStart={startGame}
      score={hud.score}
      chips={
        <>
          <span className="px-2 py-0.5 rounded-full bg-black/50 text-emerald-200 text-[11px] font-black whitespace-nowrap" data-testid="pk-round">
            ROUND {hud.round} · KICK {hud.kick}/5
          </span>
          <span className={`px-2 py-0.5 rounded-full text-[11px] font-black whitespace-nowrap ${hud.goals >= hud.quota ? 'bg-emerald-500 text-black' : 'bg-black/50 text-white'}`} data-testid="pk-goals">
            ⚽ {hud.goals}/{hud.quota} {hud.marks}
          </span>
        </>
      }
      rival={rival}
      match={match}
      onExit={onExit}
      surface={surface}
      hint="Swipe toward the goal · bend the swipe to curl it"
      guide={{
        goal: `Score ${quotaFor(1)} of 5 penalties each round to go on. Beat the keeper — and later the wall.`,
        controls: [
          { gesture: 'flick-up', label: 'Swipe = shoot' },
          { gesture: 'drag', label: 'Bend it = curl' },
        ],
        points: [
          { label: 'Goal', value: '1' },
          { label: 'Top corner', value: '+1', tone: 'bonus' },
          { label: 'Through a target ring', value: '+2', tone: 'gold' },
          { label: 'Perfect round (5/5)', value: '+3', tone: 'jackpot' },
        ],
        ends: 'Miss a round’s quota and it’s over',
      }}
      tutorial={[
        { icon: <ArrowUpRight className="w-6 h-6" />, label: 'Swipe to shoot' },
        { icon: <Undo2 className="w-6 h-6" />, label: 'Bend = curl' },
        { icon: <Target className="w-6 h-6" />, label: 'Hit the rings' },
      ]}
      scoring="Swipe up from the ball toward the goal. Sideways sets where it goes across the goal, a longer swipe goes higher, a faster swipe hits harder — and bending the end of your swipe curls the ball, which still lands where you aimed but bends on the way (use it to get round the wall). Rounds of 5 kicks: score 3 (4 from round 3) or it's over. The keeper reacts faster and reads you better each round, sometimes guessing a side early; walls appear from round 3. Goal 1 · top corner +1 · through a glowing target ring +2 · PERFECT ROUND +3. Same rings, walls and keeper for every player."
    />
  );
}
