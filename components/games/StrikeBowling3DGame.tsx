'use client';

import React, { useCallback, useRef, useState } from 'react';
import * as THREE from 'three';
import { sound } from '@/lib/sound';
import { haptic } from '@/lib/haptics';
import { CameraFeel, ParticleBursts, useGameEngine, useLatest, useStructuralMemo, useThrottledHud } from '@/lib/engine';
import { GameProps } from '@/lib/game-types';
import { award, popStyle, ScoreBook } from '@/lib/scoring';
import { COSMETICS_CATALOG } from '@/lib/cosmetics-catalog';
import GameShell, { PopupApi, useSwipe } from './GameShell';
import { MoveHorizontal, ArrowUp, Undo2 } from 'lucide-react';

/**
 * STRIKE BOWLING — ten frames on a real-size lane, first person. Slide your finger sideways to
 * line up, then swipe up to bowl: the swipe's direction aims, its speed is the ball speed, and
 * bending the swipe at the end puts hook on the ball (it curls once it leaves the oil, two thirds
 * down the lane). Pins are simulated: they scatter, tumble and knock each other down.
 * Score (small numbers): 1 per pin · strike +3 · spare +2 · turkey (3 strikes in a row) +5.
 * Standard 10th frame (a strike or spare there earns bonus balls). No randomness — it's all you.
 */

const LANE_HALF = 0.53;
const GUTTER = 0.66;
const BALL_R = 0.109;
const PIN_R = 0.062;
const HEAD_Z = -18.3;
const PIT_Z = -19.6;
const OIL_END = -11;
const SPACING = 0.3048;

type Phase = 'ready' | 'playing' | 'over';
interface Pin {
  g: THREE.Group;
  x: number;
  z: number;
  vx: number;
  vz: number;
  up: boolean; // still standing
  tilt: number; // 0 standing → π/2 lying
  fallDir: number;
  gone: boolean;
}

const RACK: [number, number][] = [];
for (let r = 0; r < 4; r++) for (let i = 0; i <= r; i++) RACK.push([(i - r / 2) * SPACING, HEAD_Z - r * SPACING * 0.866]);

export default function StrikeBowling3DGame({ avatar, onFinish, rival, match, onExit }: GameProps) {
  const onFinishRef = useLatest(onFinish);
  const stableAvatar = useStructuralMemo(avatar);
  const popups = useRef<PopupApi | null>(null);
  const [phase, setPhase] = useState<Phase>('ready');
  const [hud, pushHud] = useThrottledHud({ score: 0, frame: 1, ball: 1, standing: 10, card: '' });
  const api = useRef({ start: () => {}, drag: (_dx: number, _dy: number, _ph: 'start' | 'move' | 'end', _speed: number) => {} });

  const startGame = useCallback(() => {
    api.current.start();
    setPhase('playing');
  }, []);
  const surface = useSwipe({ onDrag: (s, ph) => api.current.drag(s.dx, s.dy, ph, s.speed) });

  const { hostRef } = useGameEngine(
    {
      background: 0x0c0a1d,
      fog: { color: 0x0c0a1d, density: 0.02 },
      camera: { fov: 50, near: 0.05, far: 60, position: [0, 1.15, 2.4], lookAt: [0, 0.1, -18] },
      exposure: 1.15,
      bloom: { strength: 0.45, radius: 0.5, threshold: 0.9 },
      environment: 0.7,
      studio: { top: 0xffffff, left: 0xa78bfa, right: 0x22d3ee },
      grade: { saturation: 1.1, vignette: 0.35 },
    },
    (engine) => {
      const { scene, camera, quality } = engine;
      const feel = new CameraFeel();
      engine.onResize((_w, _h, aspect) => {
        camera.fov = aspect < 0.7 ? 60 : 48;
        camera.updateProjectionMatrix();
      });
      scene.add(new THREE.HemisphereLight(0xe9e3ff, 0x1a1030, 0.9));
      const pinLight = new THREE.SpotLight(0xffffff, 22, 12, 0.5, 0.6, 1.4);
      pinLight.position.set(0, 4, HEAD_Z + 1.5);
      pinLight.target.position.set(0, 0, HEAD_Z - 0.4);
      pinLight.castShadow = quality.shadows;
      scene.add(pinLight, pinLight.target);
      const laneLight = new THREE.DirectionalLight(0xfff4e0, 0.7);
      laneLight.position.set(0, 6, 2);
      scene.add(laneLight);

      // --- lane: maple boards, arrows and dots
      const laneC = document.createElement('canvas');
      laneC.width = 256;
      laneC.height = 2048;
      {
        const g = laneC.getContext('2d')!;
        for (let i = 0; i < 39; i++) {
          g.fillStyle = i % 2 ? '#d9a865' : '#e3b778';
          g.fillRect((i / 39) * 256, 0, 256 / 39 + 1, 2048);
          g.fillStyle = 'rgba(80,40,10,0.18)';
          g.fillRect((i / 39) * 256, 0, 1, 2048);
        }
        const gr = g.createLinearGradient(0, 0, 0, 2048);
        gr.addColorStop(0, 'rgba(255,255,255,0.18)');
        gr.addColorStop(0.45, 'rgba(255,255,255,0)');
        g.fillStyle = gr;
        g.fillRect(0, 0, 256, 2048);
        // arrows ~4.6 m past the foul line (near the bottom of the texture), dots at 2 m
        g.fillStyle = '#5b1a0a';
        for (let k = 0; k < 7; k++) {
          const x = 256 * (0.14 + k * 0.12);
          const y = 2048 * (1 - 4.6 / 19.6) + Math.abs(k - 3) * 20;
          g.beginPath();
          g.moveTo(x, y - 26);
          g.lineTo(x - 7, y + 4);
          g.lineTo(x + 7, y + 4);
          g.fill();
        }
        for (let k = 0; k < 5; k++) {
          g.beginPath();
          g.arc(256 * (0.18 + k * 0.16), 2048 * (1 - 2 / 19.6), 4, 0, Math.PI * 2);
          g.fill();
        }
      }
      const laneTex = engine.own(new THREE.CanvasTexture(laneC));
      laneTex.colorSpace = THREE.SRGBColorSpace;
      laneTex.anisotropy = 4;
      const lane = new THREE.Mesh(engine.own(new THREE.PlaneGeometry(LANE_HALF * 2, 19.6)), engine.own(new THREE.MeshStandardMaterial({ map: laneTex, roughness: 0.25, metalness: 0.05 })));
      lane.rotation.x = -Math.PI / 2;
      lane.position.z = -9.8;
      lane.receiveShadow = quality.shadows;
      scene.add(lane);
      const approach = new THREE.Mesh(engine.own(new THREE.PlaneGeometry(1.8, 4)), engine.own(new THREE.MeshStandardMaterial({ color: 0xc8955a, roughness: 0.5 })));
      approach.rotation.x = -Math.PI / 2;
      approach.position.set(0, -0.001, 2);
      scene.add(approach);
      const foul = new THREE.Mesh(engine.own(new THREE.PlaneGeometry(1.8, 0.02)), engine.own(new THREE.MeshBasicMaterial({ color: 0x111111 })));
      foul.rotation.x = -Math.PI / 2;
      foul.position.set(0, 0.002, 0);
      scene.add(foul);
      // gutters
      const gutterGeo = engine.own(new THREE.CylinderGeometry(0.12, 0.12, 19.6, 12, 1, true, 0, Math.PI));
      const gutterMat = engine.own(new THREE.MeshStandardMaterial({ color: 0x2a2440, roughness: 0.4, metalness: 0.5, side: THREE.DoubleSide }));
      for (const s of [-1, 1]) {
        const gt = new THREE.Mesh(gutterGeo, gutterMat);
        gt.rotation.set(Math.PI / 2, 0, Math.PI / 2 + Math.PI / 2);
        gt.rotation.x = -Math.PI / 2;
        gt.rotation.z = Math.PI;
        gt.position.set(s * (LANE_HALF + 0.12), 0.0, -9.8);
        scene.add(gt);
        // neon side rails
        const rail = new THREE.Mesh(engine.own(new THREE.BoxGeometry(0.05, 0.08, 19.6)), engine.own(new THREE.MeshStandardMaterial({ color: s < 0 ? 0xa78bfa : 0x22d3ee, emissive: s < 0 ? 0xa78bfa : 0x22d3ee, emissiveIntensity: 0.9 })));
        rail.position.set(s * (GUTTER + 0.1), 0.06, -9.8);
        scene.add(rail);
      }
      // pit, back wall with a glowing marquee
      const pit = new THREE.Mesh(engine.own(new THREE.BoxGeometry(2, 0.4, 1)), engine.own(new THREE.MeshStandardMaterial({ color: 0x050308 })));
      pit.position.set(0, -0.2, PIT_Z - 0.5);
      scene.add(pit);
      const back = new THREE.Mesh(engine.own(new THREE.PlaneGeometry(6, 3)), engine.own(new THREE.MeshStandardMaterial({ color: 0x140f2a, roughness: 0.9 })));
      back.position.set(0, 1.2, PIT_Z - 1);
      scene.add(back);
      const marquee = new THREE.Mesh(engine.own(new THREE.BoxGeometry(2.2, 0.06, 0.06)), engine.own(new THREE.MeshStandardMaterial({ color: 0xf472b6, emissive: 0xf472b6, emissiveIntensity: 2 })));
      marquee.position.set(0, 1.4, PIT_Z - 0.9);
      scene.add(marquee);
      // neighbouring lanes for depth
      const sideLaneMat = engine.own(new THREE.MeshStandardMaterial({ color: 0x8a6438, roughness: 0.4 }));
      for (const s of [-1, 1]) {
        const sl = new THREE.Mesh(engine.own(new THREE.PlaneGeometry(1.1, 22)), sideLaneMat);
        sl.rotation.x = -Math.PI / 2;
        sl.position.set(s * 1.75, -0.01, -9);
        scene.add(sl);
      }

      // --- pins (lathe profile, striped texture)
      const prof: THREE.Vector2[] = [
        [0, 0], [0.026, 0], [0.04, 0.03], [0.058, 0.1], [0.062, 0.14], [0.055, 0.2], [0.036, 0.26], [0.024, 0.29], [0.022, 0.31], [0.03, 0.34], [0.032, 0.36], [0.026, 0.38], [0.012, 0.384], [0, 0.385],
      ].map(([r, y]) => new THREE.Vector2(r, y));
      const pinGeo = engine.own(new THREE.LatheGeometry(prof, 18));
      const pinC = document.createElement('canvas');
      pinC.width = 8;
      pinC.height = 128;
      {
        const g = pinC.getContext('2d')!;
        g.fillStyle = '#ffffff';
        g.fillRect(0, 0, 8, 128);
        g.fillStyle = '#e11d48';
        g.fillRect(0, 128 - 0.71 * 128, 8, 4);
        g.fillRect(0, 128 - 0.665 * 128, 8, 4);
      }
      const pinTex = engine.own(new THREE.CanvasTexture(pinC));
      pinTex.colorSpace = THREE.SRGBColorSpace;
      const pinMat = engine.own(new THREE.MeshStandardMaterial({ map: pinTex, roughness: 0.25, metalness: 0 }));
      // the ball, in your shirt's accent colour
      const shirt = COSMETICS_CATALOG.find((c) => c.id === stableAvatar.shirtId);
      const ballCol = new THREE.Color(shirt?.accentColor ?? '#7c3aed');
      const ball = new THREE.Group();
      const ballMesh = new THREE.Mesh(engine.own(new THREE.SphereGeometry(BALL_R, 28, 20)), engine.own(new THREE.MeshPhysicalMaterial({ color: ballCol, roughness: 0.12, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 })));
      ballMesh.castShadow = quality.shadows;
      ball.add(ballMesh);
      const holeGeo = engine.own(new THREE.CircleGeometry(0.014, 10));
      const holeMat = engine.own(new THREE.MeshBasicMaterial({ color: 0x050505 }));
      for (const [a, b] of [
        [0.35, -0.25],
        [0.35, 0.25],
        [0.05, 0],
      ]) {
        const h = new THREE.Mesh(holeGeo, holeMat);
        const n = new THREE.Vector3(Math.sin(b), Math.cos(a), Math.sin(a)).normalize();
        h.position.copy(n).multiplyScalar(BALL_R + 0.0005);
        h.lookAt(n.clone().multiplyScalar(2));
        ballMesh.add(h);
      }
      scene.add(ball);
      // aim guide (dotted line on the lane while lining up)
      const guideGeo = engine.own(new THREE.PlaneGeometry(0.02, 0.14));
      const guideMat = engine.own(new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.7 }));
      const guide = new THREE.Group();
      for (let i = 0; i < 12; i++) {
        const d = new THREE.Mesh(guideGeo, guideMat);
        d.rotation.x = -Math.PI / 2;
        d.position.set(0, 0.004, -0.4 - i * 0.55);
        guide.add(d);
      }
      scene.add(guide);
      const particles = new ParticleBursts(engine);

      // --- state
      let pins: Pin[] = [];
      const bp = { x: 0, z: 0.4, vx: 0, vz: 0, spin: 0, rolling: false, gutter: false, settle: 0, t: 0 };
      let startX = 0;
      let lineX = 0;
      let path: { dx: number; dy: number }[] = [];
      let frame = 1;
      let ballNo = 1;
      let standingAtStart = 10;
      let rolls: number[][] = []; // pins per roll, per frame
      let strikeRun = 0;
      let playing = false;
      let over = false;
      let book = new ScoreBook();
      let pause = 0; // after a roll, before the next one
      const camPos = new THREE.Vector3(0, 1.15, 2.4);
      const camLook = new THREE.Vector3(0, 0.1, -18);

      const makePin = (x: number, z: number): Pin => {
        const g = new THREE.Group();
        const m = new THREE.Mesh(pinGeo, pinMat);
        m.castShadow = quality.shadows;
        g.add(m);
        g.position.set(x, 0, z);
        scene.add(g);
        return { g, x, z, vx: 0, vz: 0, up: true, tilt: 0, fallDir: 0, gone: false };
      };
      const rack = (keep?: Pin[]) => {
        const keepSet = new Set(keep?.filter((p) => p.up && !p.gone).map((p) => `${p.x.toFixed(2)},${p.z.toFixed(2)}`));
        pins.forEach((p) => scene.remove(p.g));
        // a full rack, or only the pins left standing (put back on their spots)
        if (!keep) pins = RACK.map(([x, z]) => makePin(x, z));
        else pins = RACK.filter(([x, z]) => [...keepSet].some((k) => {
          const [kx, kz] = k.split(',').map(Number);
          return Math.hypot(kx - x, kz - z) < 0.12;
        })).map(([x, z]) => makePin(x, z));
        standingAtStart = pins.length;
      };
      const resetBall = () => {
        bp.x = lineX;
        bp.z = 0.4;
        bp.vx = bp.vz = bp.spin = 0;
        bp.rolling = false;
        bp.gutter = false;
        bp.settle = 0;
        bp.t = 0;
        ball.position.set(bp.x, BALL_R, bp.z);
        guide.visible = true;
      };
      const card = () => rolls.map((r, i) => `${i + 1}:${r.map((n, k) => (k === 0 && n === 10 ? 'X' : k > 0 && r[k - 1] !== 10 && r[k - 1] + n === 10 ? '/' : n === 0 ? '-' : String(n))).join('')}`).join(' ');
      const push = () => pushHud({ frame: Math.min(10, frame), ball: ballNo, standing: pins.filter((p) => p.up && !p.gone).length, card: card() }, true);

      const reset = () => {
        frame = 1;
        ballNo = 1;
        rolls = [[]];
        strikeRun = 0;
        book = new ScoreBook();
        lineX = 0;
        over = false;
        pause = 0;
        particles.clear();
        rack();
        resetBall();
        push();
      };
      reset();

      const points = (parts: Record<string, number>, tone?: 'bonus' | 'gold' | 'jackpot') => {
        const raw = Object.values(parts).reduce((a, b) => a + b, 0);
        if (!raw) return;
        const a = award(raw, {});
        book.record(a, parts);
        const p = engine.toScreen(new THREE.Vector3(0, 0.6, HEAD_Z));
        popups.current?.pop(`+${a.total}`, p.x, p.y, popStyle(a.total, tone));
        pushHud({ score: book.score }, true);
      };

      const finish = () => {
        playing = false;
        over = true;
        const strikes = rolls.flat().filter((n) => n === 10).length;
        popups.current?.banner(`GAME OVER · ${book.score} PTS`, '#c4b5fd');
        sound.playWin();
        pushHud({ score: book.score }, true);
        setPhase('over');
        setTimeout(() => onFinishRef.current(book.score, { maxCombo: strikes, breakdown: book.breakdown() }), 1600);
      };

      /** The roll has settled: count pins, score it, advance the frame. */
      const endRoll = () => {
        const left = pins.filter((p) => p.up && !p.gone).length;
        const down = standingAtStart - left;
        const fr = rolls[frame - 1];
        fr.push(down);
        const firstOfRack = standingAtStart === 10;
        const parts: Record<string, number> = { Pins: down };
        let tone: 'bonus' | 'gold' | 'jackpot' | undefined;
        let fullRack = false;
        if (down === 10 && firstOfRack) {
          parts.Strikes = 3;
          strikeRun += 1;
          tone = 'gold';
          fullRack = true;
          if (strikeRun % 3 === 0) {
            parts.Turkeys = 5;
            tone = 'jackpot';
            popups.current?.banner('TURKEY! +5', '#f472b6');
          } else popups.current?.banner(strikeRun === 2 ? 'DOUBLE!' : 'STRIKE! +3', '#fde047');
          sound.playPins(10);
          sound.playCombo(3);
          haptic('big');
          engine.flash(0.6);
          particles.emit(new THREE.Vector3(0, 0.3, HEAD_Z - 0.4), 0xfde047, { count: 60, speed: 5, life: 1, gravity: 4 });
        } else if (!firstOfRack && left === 0) {
          parts.Spares = 2;
          tone = 'bonus';
          strikeRun = 0;
          fullRack = true;
          popups.current?.banner('SPARE! +2', '#86efac');
          sound.playCombo(2);
          haptic('light');
        } else {
          strikeRun = 0;
          if (bp.gutter && down === 0) popups.current?.banner('GUTTER BALL', '#fca5a5');
          else if (down === 0) popups.current?.banner('MISS', '#fca5a5');
          else popups.current?.banner(`${down} PIN${down === 1 ? '' : 'S'}`, '#e9d5ff');
          if (down) sound.playPins(down);
        }
        points(parts, tone);

        // frame bookkeeping (standard bowling, incl. the 10th)
        const tenth = frame === 10;
        let nextFrame = false;
        let rerack = false;
        if (!tenth) {
          if (fr.length === 1 && down === 10) nextFrame = true;
          else if (fr.length === 2) nextFrame = true;
        } else {
          // 10th frame: a strike or spare earns bonus balls (up to 3), with a fresh rack after each clear
          const [a, b] = fr;
          if (fr.length === 1) rerack = a === 10;
          else if (fr.length === 2) {
            if (a === 10) rerack = b === 10;
            else if (a + b === 10) rerack = true;
            else nextFrame = true;
          } else nextFrame = true;
        }
        if (nextFrame) {
          if (frame >= 10) {
            pause = 1.4;
            setTimeout(finish, 1200);
            return;
          }
          frame += 1;
          ballNo = 1;
          rolls.push([]);
          pause = 1.3;
          setTimeout(() => {
            rack();
            resetBall();
            push();
          }, 1200);
        } else {
          ballNo += 1;
          pause = 1.3;
          setTimeout(() => {
            if ((fullRack && !tenth) || rerack) rack();
            else rack(pins);
            resetBall();
            push();
          }, 1200);
        }
        push();
      };

      api.current.start = () => {
        reset();
        playing = true;
        sound.startMusic(0.1);
        pushHud({ score: 0 }, true);
      };
      api.current.drag = (dx, dy, ph, speed) => {
        if (!playing || bp.rolling || pause > 0 || over) return;
        if (ph === 'start') {
          startX = lineX;
          path = [{ dx: 0, dy: 0 }];
          return;
        }
        path.push({ dx, dy });
        if (ph === 'move') {
          // mostly sideways and not yet a throw: line up
          if (Math.abs(dy) < 28) {
            lineX = THREE.MathUtils.clamp(startX + dx * 0.0032, -LANE_HALF + BALL_R, LANE_HALF - BALL_R);
            bp.x = lineX;
          }
          return;
        }
        // release: a throw needs an upward swipe
        if (dy > -60) return;
        const n = path.length;
        const a = path[Math.floor(n * 0.45)] ?? path[0];
        const total = path[n - 1];
        // aim from the first half of the swipe, hook from how the second half bends away from it
        const aimSlope = a.dy < -5 ? a.dx / -a.dy : total.dx / -total.dy;
        const endSlope = (total.dx - a.dx) / Math.max(10, -(total.dy - a.dy));
        const v = THREE.MathUtils.clamp(5 + speed * 3.2, 5.5, 10.5);
        const ang = THREE.MathUtils.clamp(Math.atan(aimSlope) * 0.12, -0.06, 0.06);
        bp.vx = Math.sin(ang) * v;
        bp.vz = -Math.cos(ang) * v;
        bp.spin = THREE.MathUtils.clamp((endSlope - aimSlope) * 1.6, -1.6, 1.6);
        bp.rolling = true;
        bp.t = 0;
        guide.visible = false;
        sound.playWhiff();
        haptic('light');
      };

      const stepPhysics = (dt: number) => {
        // ball
        if (bp.rolling) {
          bp.t += dt;
          if (!bp.gutter && bp.z < OIL_END) bp.vx += bp.spin * 1.9 * dt; // the hook bites past the oil
          bp.x += bp.vx * dt;
          bp.z += bp.vz * dt;
          if (!bp.gutter && Math.abs(bp.x) > LANE_HALF + BALL_R * 0.2 && bp.z > HEAD_Z + 0.5) {
            bp.gutter = true;
            bp.x = Math.sign(bp.x) * (LANE_HALF + 0.12);
            bp.vx = 0;
            sound.playThunk(0.6);
          }
          if (bp.z < PIT_Z - 0.3) bp.vz = 0;
        }
        // ball ↔ pins
        if (bp.rolling && !bp.gutter) {
          for (const p of pins) {
            if (p.gone) continue;
            const dx = p.x - bp.x;
            const dz = p.z - bp.z;
            const d = Math.hypot(dx, dz);
            const min = BALL_R + PIN_R;
            if (d < min && d > 1e-4) {
              const nx = dx / d;
              const nz = dz / d;
              const rel = (bp.vx - p.vx) * nx + (bp.vz - p.vz) * nz;
              if (rel > 0) {
                // the heavy ball barely slows; the pin takes off along the contact normal
                p.vx += nx * rel * 1.55;
                p.vz += nz * rel * 1.55;
                bp.vx -= nx * rel * 0.18;
                bp.vz -= nz * rel * 0.12;
                if (p.up) {
                  p.up = false;
                  p.fallDir = Math.atan2(p.vx, -p.vz);
                  sound.playPins(2);
                }
              }
              p.x = bp.x + nx * min;
              p.z = bp.z + nz * min;
            }
          }
        }
        // pins ↔ pins (equal mass)
        for (let i = 0; i < pins.length; i++) {
          const a = pins[i];
          if (a.gone) continue;
          for (let j = i + 1; j < pins.length; j++) {
            const b = pins[j];
            if (b.gone) continue;
            const dx = b.x - a.x;
            const dz = b.z - a.z;
            const d = Math.hypot(dx, dz);
            // a falling pin reaches further (its length sweeps the deck)
            const reach = PIN_R * 2 + (a.up ? 0 : 0.14 * Math.sin(a.tilt)) + (b.up ? 0 : 0.14 * Math.sin(b.tilt));
            if (d < reach && d > 1e-4) {
              const nx = dx / d;
              const nz = dz / d;
              const rel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
              if (rel > 0) {
                const imp = rel * 0.9;
                a.vx -= nx * imp;
                a.vz -= nz * imp;
                b.vx += nx * imp;
                b.vz += nz * imp;
                for (const p of [a, b])
                  if (p.up && Math.hypot(p.vx, p.vz) > 0.25) {
                    p.up = false;
                    p.fallDir = Math.atan2(p.vx, -p.vz);
                  }
              }
              const push = (reach - d) / 2;
              a.x -= nx * push;
              a.z -= nz * push;
              b.x += nx * push;
              b.z += nz * push;
            }
          }
        }
        for (const p of pins) {
          if (p.gone) continue;
          const sp = Math.hypot(p.vx, p.vz);
          if (sp > 0) {
            const dec = Math.min(sp, (p.up ? 6 : 2.2) * dt);
            p.vx -= (p.vx / sp) * dec;
            p.vz -= (p.vz / sp) * dec;
          }
          p.x += p.vx * dt;
          p.z += p.vz * dt;
          if (!p.up) p.tilt = Math.min(Math.PI / 2, p.tilt + dt * 9);
          if (Math.abs(p.x) > GUTTER + 0.05 || p.z < PIT_Z - 0.2 || p.z > HEAD_Z + 1.2) {
            p.gone = true;
            p.up = false;
            scene.remove(p.g);
          }
        }
      };

      engine.addUpdate((dt, t) => {
        if (playing) {
          if (pause > 0) pause -= dt;
          // fixed sub-steps for stable collisions
          const n = Math.ceil(dt / (1 / 240));
          for (let k = 0; k < n; k++) stepPhysics(dt / n);
          if (bp.rolling) {
            const moving = pins.some((p) => !p.gone && Math.hypot(p.vx, p.vz) > 0.04) || (bp.vz !== 0 && bp.z > PIT_Z - 0.3);
            if (!moving || bp.t > 9) {
              bp.settle += dt;
              if (bp.settle > 0.6) {
                bp.rolling = false;
                endRoll();
              }
            } else bp.settle = 0;
          }
        }
        ball.position.set(bp.x, bp.gutter ? BALL_R - 0.06 : BALL_R, bp.z);
        if (bp.rolling) {
          ballMesh.rotation.x -= (bp.vz * dt) / BALL_R;
          ballMesh.rotation.z -= (bp.vx * dt) / BALL_R + bp.spin * dt * 0.5;
        }
        for (const p of pins) {
          if (p.gone) continue;
          p.g.position.set(p.x, 0, p.z);
          p.g.rotation.set(0, 0, 0);
          if (p.tilt > 0) {
            p.g.rotation.order = 'YXZ';
            p.g.rotation.y = -p.fallDir;
            p.g.rotation.x = -p.tilt;
          }
        }
        guide.position.x = lineX;
        guide.children.forEach((d, i) => ((d as THREE.Mesh).position.y = 0.004 + 0.0005 * Math.sin(t * 6 + i)));
        // camera: behind the ball, then trailing it toward the pins
        const followZ = bp.rolling ? Math.max(HEAD_Z + 4.5, bp.z + 2.4) : 2.4;
        camPos.set(bp.rolling ? bp.x * 0.5 : lineX * 0.7, bp.rolling ? 0.85 : 1.15, followZ);
        camLook.set(0, 0.1, bp.rolling ? HEAD_Z - 0.4 : -18);
        const off = feel.update(dt, t, 0);
        camera.position.lerp(camPos, Math.min(1, dt * (bp.rolling ? 5 : 3)));
        camera.position.x += off.x * 0.3;
        camera.lookAt(camLook);
      });

      return () => {
        api.current = { start: () => {}, drag: () => {} };
      };
    },
    [stableAvatar],
  );

  return (
    <GameShell
      title="STRIKE BOWLING"
      accent="#a78bfa"
      hostRef={hostRef}
      popupsRef={popups}
      phase={phase}
      onStart={startGame}
      score={hud.score}
      chips={
        <>
          <span className="px-2 py-0.5 rounded-full bg-black/50 text-violet-200 text-[11px] font-black whitespace-nowrap" data-testid="bowl-frame">
            FRAME {hud.frame}/10 · BALL {hud.ball}
          </span>
          <span className="px-2 py-0.5 rounded-full bg-black/50 text-white text-[11px] font-black whitespace-nowrap" data-testid="bowl-standing">
            🎳 {hud.standing}
          </span>
        </>
      }
      rival={rival}
      match={match}
      onExit={onExit}
      surface={surface}
      hint="Slide to line up · swipe up to bowl · bend the swipe to hook"
      guide={{
        goal: 'Ten frames. Knock down as many pins as you can — strikes and spares earn bonuses.',
        controls: [
          { gesture: 'swipe-x', label: 'Slide = line up' },
          { gesture: 'swipe-up', label: 'Swipe up = bowl' },
          { gesture: 'drag', label: 'Bend it = hook' },
        ],
        points: [
          { label: 'Each pin', value: '1' },
          { label: 'Spare', value: '+2', tone: 'bonus' },
          { label: 'Strike', value: '+3', tone: 'gold' },
          { label: 'Turkey (3 strikes in a row)', value: '+5', tone: 'jackpot' },
        ],
        ends: 'After the 10th frame',
      }}
      tutorial={[
        { icon: <MoveHorizontal className="w-6 h-6" />, label: 'Slide to aim' },
        { icon: <ArrowUp className="w-6 h-6" />, label: 'Swipe to bowl' },
        { icon: <Undo2 className="w-6 h-6" />, label: 'Bend = hook' },
      ]}
      scoring="Slide your finger sideways to line the ball up, then swipe up to bowl. The swipe's direction aims, its speed sets the ball speed, and bending the end of the swipe left or right puts hook on the ball — it curls once it leaves the oil, about two thirds down the lane. Hit the pocket (just beside the head pin) for strikes. Each pin 1 · spare +2 · strike +3 · TURKEY +5 (every third strike in a row). Ten frames with a standard 10th frame: a strike or spare there earns bonus balls. Pins are simulated, so there's no luck — the same throw always knocks down the same pins."
    />
  );
}
