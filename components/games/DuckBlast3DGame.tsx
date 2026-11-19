'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { sound } from '@/lib/sound';
import { haptic } from '@/lib/haptics';
import { CameraFeel, ParticleBursts, useGameEngine, useLatest, useThrottledHud } from '@/lib/engine';
import { GameProps } from '@/lib/game-types';
import { mulberry32, randomSeed } from '@/lib/rng';
import { award, popStyle, ScoreBook } from '@/lib/scoring';
import GameShell, { PopupApi, useSwipe } from './GameShell';
import { Crosshair, Target, Zap } from 'lucide-react';

/**
 * DUCK BLAST — a first-person shooting gallery over a marsh. Ducks burst out of the reeds in
 * pairs and zig-zag across the sky; tap them to shoot. Each flight gives you 3 shells (4 when
 * three ducks fly). Every wave is 10 ducks and you must hit the wave's quota (6 → 9) or it's
 * over. Ducks get faster and twistier each wave. Golden ducks are worth extra.
 * Score: duck 1 · quick shot (within 1 s of take-off) +1 · golden duck +2 · perfect wave +5.
 * Same flight paths for every player (seeded).
 */

const Z0 = -9; // depth the ducks fly at
const SKY_TOP = 8.6;
const GRASS_Y = 0.2;
const WAVE_SIZE = 10;
const quotaFor = (w: number) => (w <= 2 ? 6 : w <= 4 ? 7 : w <= 7 ? 8 : 9);

type Phase = 'ready' | 'playing' | 'over';
interface Duck {
  g: THREE.Group;
  wingL: THREE.Object3D;
  wingR: THREE.Object3D;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  turn: number; // seconds until the next zig-zag
  age: number;
  life: number; // seconds before it escapes
  gold: boolean;
  state: 'fly' | 'hit' | 'escape';
  fall: number;
}

export default function DuckBlast3DGame({ onFinish, seed, rival, match, onExit }: GameProps) {
  const onFinishRef = useLatest(onFinish);
  const seedRef = useLatest(seed);
  const popups = useRef<PopupApi | null>(null);
  const [phase, setPhase] = useState<Phase>('ready');
  const [hud, pushHud] = useThrottledHud({ score: 0, wave: 1, shells: 3, hits: 0, done: 0, quota: quotaFor(1) });
  const api = useRef({ start: () => {}, shoot: (_x: number, _y: number) => {} });
  const host = useRef<HTMLDivElement | null>(null);

  const startGame = useCallback(() => {
    api.current.start();
    setPhase('playing');
  }, []);
  const surface = useSwipe({
    onDrag: (s, ph) => {
      if (ph !== 'start') return;
      const r = host.current?.getBoundingClientRect();
      api.current.shoot((r?.left ?? 0) + s.startX, (r?.top ?? 0) + s.startY);
    },
  });

  const { hostRef } = useGameEngine(
    {
      background: 0x7cc4ef,
      fog: { color: 0xb9e1f5, density: 0.018 },
      camera: { fov: 55, near: 0.1, far: 120, position: [0, 1.5, 6], lookAt: [0, 3.6, Z0] },
      exposure: 1.1,
      bloom: { strength: 0.25, radius: 0.4, threshold: 0.9 },
      environment: 0.6,
      studio: { top: 0xfff4d6, left: 0x9bd6ff, right: 0xffd9a0 },
      grade: { saturation: 1.12, vignette: 0.3 },
    },
    (engine) => {
      const { scene, camera, quality } = engine;
      host.current = engine.renderer.domElement.parentElement as HTMLDivElement;
      const feel = new CameraFeel();
      let halfW = 6;
      engine.onResize((_w, _h, aspect) => {
        camera.fov = aspect < 0.7 ? 66 : 55;
        camera.updateProjectionMatrix();
        // half the visible width at the ducks' depth (ducks turn back at the edges)
        const d = 6 - Z0;
        halfW = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * d * aspect * 0.92;
      });

      // --- sky, sun and hills
      const skyC = document.createElement('canvas');
      skyC.width = 4;
      skyC.height = 256;
      {
        const g = skyC.getContext('2d')!;
        const gr = g.createLinearGradient(0, 0, 0, 256);
        gr.addColorStop(0, '#3b9de0');
        gr.addColorStop(0.6, '#a6dcf7');
        gr.addColorStop(1, '#fef3c7');
        g.fillStyle = gr;
        g.fillRect(0, 0, 4, 256);
      }
      const skyTex = engine.own(new THREE.CanvasTexture(skyC));
      skyTex.colorSpace = THREE.SRGBColorSpace;
      const sky = new THREE.Mesh(engine.own(new THREE.PlaneGeometry(160, 60)), engine.own(new THREE.MeshBasicMaterial({ map: skyTex, fog: false, depthWrite: false })));
      sky.position.set(0, 18, -55);
      scene.add(sky);
      const sun = new THREE.Mesh(engine.own(new THREE.CircleGeometry(3.2, 32)), engine.own(new THREE.MeshBasicMaterial({ color: 0xfff7d6, fog: false })));
      sun.position.set(14, 16, -54);
      scene.add(sun);
      scene.add(new THREE.HemisphereLight(0xdff3ff, 0x4d7c2a, 1.25));
      const dirL = new THREE.DirectionalLight(0xfff1d0, 1.6);
      dirL.position.set(8, 14, 6);
      scene.add(dirL);

      const hillMat = engine.own(new THREE.MeshStandardMaterial({ color: 0x4d8b3a, roughness: 1 }));
      const hillMat2 = engine.own(new THREE.MeshStandardMaterial({ color: 0x3c7a30, roughness: 1 }));
      const hillGeo = engine.own(new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2));
      for (let i = 0; i < 9; i++) {
        const h = new THREE.Mesh(hillGeo, i % 2 ? hillMat : hillMat2);
        h.scale.set(10 + (i % 3) * 4, 3 + (i % 4), 6);
        h.position.set(-40 + i * 10, -0.6, -30 - (i % 3) * 6);
        scene.add(h);
      }
      // trees
      const trunkGeo = engine.own(new THREE.CylinderGeometry(0.12, 0.18, 1.4, 6));
      const trunkMat = engine.own(new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 1 }));
      const crownGeo = engine.own(new THREE.ConeGeometry(1, 2.6, 8));
      const crownMat = engine.own(new THREE.MeshStandardMaterial({ color: 0x2f6b2a, roughness: 0.9 }));
      for (let i = 0; i < 14; i++) {
        const t = new THREE.Group();
        const tr = new THREE.Mesh(trunkGeo, trunkMat);
        tr.position.y = 0.7;
        const cr = new THREE.Mesh(crownGeo, crownMat);
        cr.position.y = 2.4;
        t.add(tr, cr);
        const side = i % 2 ? 1 : -1;
        t.position.set(side * (7 + ((i * 37) % 11)), 0, -14 - ((i * 53) % 12));
        t.scale.setScalar(1 + ((i * 13) % 7) / 6);
        scene.add(t);
      }
      // marsh ground and water
      const ground = new THREE.Mesh(engine.own(new THREE.PlaneGeometry(200, 80)), engine.own(new THREE.MeshStandardMaterial({ color: 0x5d9c3c, roughness: 1 })));
      ground.rotation.x = -Math.PI / 2;
      ground.position.set(0, 0, -20);
      scene.add(ground);
      const water = new THREE.Mesh(engine.own(new THREE.PlaneGeometry(26, 6)), engine.own(new THREE.MeshStandardMaterial({ color: 0x4aa3c8, roughness: 0.15, metalness: 0.3 })));
      water.rotation.x = -Math.PI / 2;
      water.position.set(0, 0.02, Z0 + 1);
      scene.add(water);

      // reeds: one instanced mesh of thin blades in the foreground and around the pond
      const bladeGeo = engine.own(new THREE.PlaneGeometry(0.08, 1));
      bladeGeo.translate(0, 0.5, 0);
      const bladeMat = engine.own(new THREE.MeshStandardMaterial({ color: 0x5f9e2f, roughness: 0.9, side: THREE.DoubleSide }));
      const nBlades = quality.tier === 'low' ? 500 : 1100;
      const reeds = new THREE.InstancedMesh(bladeGeo, bladeMat, nBlades);
      const m4 = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const e = new THREE.Euler();
      const sc = new THREE.Vector3();
      const po = new THREE.Vector3();
      const prng = mulberry32(99);
      for (let i = 0; i < nBlades; i++) {
        const front = i < nBlades * 0.55;
        po.set((prng() - 0.5) * (front ? 16 : 30), 0, front ? 2.2 + prng() * 2.4 : Z0 - 1 + prng() * 4);
        e.set((prng() - 0.5) * 0.35, prng() * Math.PI, (prng() - 0.5) * 0.35);
        q.setFromEuler(e);
        sc.set(1, (front ? 0.9 : 1.4) + prng() * 0.9, 1);
        reeds.setMatrixAt(i, m4.compose(po, q, sc));
      }
      scene.add(reeds);

      // --- ducks
      const bodyGeo = engine.own(new THREE.SphereGeometry(0.42, 16, 12));
      bodyGeo.scale(1.35, 0.85, 0.85);
      const headGeo = engine.own(new THREE.SphereGeometry(0.24, 14, 10));
      const beakGeo = engine.own(new THREE.ConeGeometry(0.08, 0.26, 8));
      beakGeo.rotateZ(-Math.PI / 2);
      const wingGeo = engine.own(new THREE.BoxGeometry(0.62, 0.05, 0.42));
      wingGeo.translate(0, 0, 0.21);
      const tailGeo = engine.own(new THREE.ConeGeometry(0.16, 0.32, 6));
      tailGeo.rotateZ(Math.PI / 2);
      const mat = (c: number, o: Partial<THREE.MeshStandardMaterialParameters> = {}) => engine.own(new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, ...o }));
      const brown = mat(0x8b5a2b);
      const green = mat(0x167a3a, { roughness: 0.4 });
      const wingBrown = mat(0x6b4423);
      const orange = mat(0xf59e0b);
      const goldMat = mat(0xffc83a, { roughness: 0.25, metalness: 0.7, emissive: 0x6b4200, emissiveIntensity: 0.6 });
      const eyeMat = mat(0x111111);
      const eyeGeo = engine.own(new THREE.SphereGeometry(0.04, 8, 6));
      const hitGeo = engine.own(new THREE.SphereGeometry(0.85, 8, 6));
      const hitMat = engine.own(new THREE.MeshBasicMaterial({ visible: false }));

      const makeDuck = (gold: boolean): Omit<Duck, 'pos' | 'vel' | 'turn' | 'age' | 'life' | 'state' | 'fall'> => {
        const g = new THREE.Group();
        const body = new THREE.Mesh(bodyGeo, gold ? goldMat : brown);
        const head = new THREE.Mesh(headGeo, gold ? goldMat : green);
        head.position.set(0.55, 0.2, 0);
        const beak = new THREE.Mesh(beakGeo, orange);
        beak.position.set(0.82, 0.16, 0);
        const eye1 = new THREE.Mesh(eyeGeo, eyeMat);
        eye1.position.set(0.66, 0.28, 0.18);
        const eye2 = eye1.clone();
        eye2.position.z = -0.18;
        const tail = new THREE.Mesh(tailGeo, gold ? goldMat : wingBrown);
        tail.position.set(-0.6, 0.05, 0);
        const wingL = new THREE.Group();
        wingL.add(new THREE.Mesh(wingGeo, gold ? goldMat : wingBrown));
        wingL.position.set(0, 0.18, 0.12);
        const wingR = new THREE.Group();
        const wr = new THREE.Mesh(wingGeo, gold ? goldMat : wingBrown);
        wr.rotation.y = Math.PI;
        wingR.add(wr);
        wingR.position.set(0, 0.18, -0.12);
        const hit = new THREE.Mesh(hitGeo, hitMat);
        hit.userData.duck = true;
        g.add(body, head, beak, eye1, eye2, tail, wingL, wingR, hit);
        g.traverse((o) => ((o as THREE.Mesh).castShadow = false));
        return { g, wingL, wingR, gold };
      };

      const particles = new ParticleBursts(engine);
      // muzzle flash where you tap (a quick sprite)
      const flash = new THREE.Mesh(engine.own(new THREE.CircleGeometry(0.35, 12)), engine.own(new THREE.MeshBasicMaterial({ color: 0xfff1a8, transparent: true, opacity: 0, depthTest: false })));
      flash.renderOrder = 10;
      scene.add(flash);
      let flashT = 0;

      let rng = mulberry32(1);
      let ducks: Duck[] = [];
      let wave = 1;
      let launched = 0; // ducks released this wave
      let hits = 0;
      let done = 0; // ducks resolved (hit or escaped) this wave
      let shells = 3;
      let flight = 0; // ducks still flying in the current flight
      let gap = 0; // pause before the next flight
      let between = 0; // pause between waves
      let playing = false;
      let book = new ScoreBook();
      const tmp = new THREE.Vector3();

      const speedFor = (w: number) => Math.min(7.2, 2.6 + w * 0.42);
      const lifeFor = (w: number) => Math.max(2.6, 5.6 - w * 0.3);

      const launch = () => {
        const left = WAVE_SIZE - launched;
        const n = Math.min(left, wave >= 5 && rng() < 0.35 ? 3 : 2);
        for (let i = 0; i < n; i++) {
          const gold = wave >= 2 && rng() < 0.09;
          const d = makeDuck(gold);
          const sp = speedFor(wave) * (gold ? 1.25 : 1);
          const ang = THREE.MathUtils.degToRad(50 + rng() * 80); // up and to one side
          const duck: Duck = {
            ...d,
            pos: new THREE.Vector3((rng() - 0.5) * halfW * 1.4, GRASS_Y, Z0 + (rng() - 0.5) * 1.5),
            vel: new THREE.Vector3(Math.cos(ang) * sp, Math.sin(ang) * sp, 0),
            turn: 0.5 + rng() * 0.9,
            age: 0,
            life: lifeFor(wave) * (gold ? 0.8 : 1),
            state: 'fly',
            fall: 0,
          };
          duck.g.position.copy(duck.pos);
          scene.add(duck.g);
          ducks.push(duck);
        }
        launched += n;
        flight = n;
        shells = n + 1;
        sound.playWhiff();
        pushHud({ shells }, true);
      };

      const startWave = () => {
        launched = 0;
        hits = 0;
        done = 0;
        gap = 1.2;
        popups.current?.banner(`WAVE ${wave} · HIT ${quotaFor(wave)} OF ${WAVE_SIZE}`, '#fde047');
        pushHud({ wave, hits: 0, done: 0, quota: quotaFor(wave), shells: 0 }, true);
      };

      const reset = () => {
        rng = mulberry32(seedRef.current ?? randomSeed());
        ducks.forEach((d) => scene.remove(d.g));
        ducks = [];
        wave = 1;
        book = new ScoreBook();
        between = 0;
        particles.clear();
        startWave();
      };
      reset();

      const finish = () => {
        playing = false;
        sound.playLose();
        haptic('fail');
        popups.current?.banner(`MISSED THE QUOTA · WAVE ${wave}`, '#f87171');
        pushHud({ score: book.score }, true);
        setPhase('over');
        setTimeout(() => onFinishRef.current(book.score, { maxCombo: wave, breakdown: book.breakdown() }), 1500);
      };

      const points = (parts: Record<string, number>, at: THREE.Vector3, tone?: 'bonus' | 'gold' | 'jackpot') => {
        const raw = Object.values(parts).reduce((a, b) => a + b, 0);
        const a = award(raw, {});
        book.record(a, parts);
        const p = engine.toScreen(at);
        popups.current?.pop(`+${a.total}`, p.x, p.y, popStyle(a.total, tone));
        pushHud({ score: book.score }, true);
      };

      const resolve = () => {
        done += 1;
        flight -= 1;
        pushHud({ hits, done }, true);
        if (flight <= 0) {
          if (launched >= WAVE_SIZE) {
            // wave over
            if (hits < quotaFor(wave)) return finish();
            if (hits === WAVE_SIZE) {
              points({ 'Perfect waves': 5 }, tmp.set(0, 4, Z0), 'jackpot');
              popups.current?.banner('PERFECT WAVE +5', '#f472b6');
              sound.playWin();
            } else {
              popups.current?.banner(`WAVE ${wave} CLEARED · ${hits}/${WAVE_SIZE}`, '#86efac');
              sound.playCombo(2);
            }
            wave += 1;
            between = 2;
          } else gap = 0.7;
        }
      };

      api.current.start = () => {
        reset();
        playing = true;
        sound.startMusic(0.12);
        pushHud({ score: 0 }, true);
      };
      api.current.shoot = (cx: number, cy: number) => {
        if (!playing) return;
        if (shells <= 0 || flight <= 0) {
          sound.playBeep(false);
          return;
        }
        shells -= 1;
        sound.playShot();
        haptic('light');
        feel.kick(0.12);
        pushHud({ shells }, true);
        // flash at the aim point, a little in front of the ducks
        const hitsAt = engine.raycast(
          cx,
          cy,
          ducks.filter((d) => d.state === 'fly').map((d) => d.g),
        );
        const hit = hitsAt.find((h) => h.object.userData.duck);
        const rect = engine.renderer.domElement.getBoundingClientRect();
        tmp.set(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1, 0.5).unproject(camera);
        const dir = tmp.sub(camera.position).normalize();
        flash.position.copy(camera.position).addScaledVector(dir, 6);
        flash.lookAt(camera.position);
        flashT = 0.08;
        if (!hit) return;
        let obj: THREE.Object3D | null = hit.object;
        while (obj && !ducks.some((d) => d.g === obj)) obj = obj.parent;
        const duck = ducks.find((d) => d.g === obj);
        if (!duck || duck.state !== 'fly') return;
        duck.state = 'hit';
        duck.vel.set(0, 1.5, 0);
        hits += 1;
        const parts: Record<string, number> = { Ducks: 1 };
        if (duck.age <= 1) parts['Quick shots'] = 1;
        if (duck.gold) parts['Golden ducks'] = 2;
        points(parts, duck.pos.clone().add(new THREE.Vector3(0, 0.6, 0)), duck.gold ? 'gold' : parts['Quick shots'] ? 'bonus' : undefined);
        if (parts['Quick shots']) popups.current?.banner('QUICK SHOT +1', '#fde047');
        particles.emit(duck.pos, duck.gold ? 0xffd34d : 0xe7d3b0, { count: 26, speed: 4, life: 0.8, gravity: 4 });
        sound.playPunch(false);
        engine.flash(duck.gold ? 0.5 : 0.2);
        resolve();
      };

      engine.addUpdate((dt, t) => {
        if (flashT > 0) {
          flashT -= dt;
          (flash.material as THREE.MeshBasicMaterial).opacity = Math.max(0, flashT / 0.08);
        }
        if (playing) {
          if (between > 0) {
            between -= dt;
            if (between <= 0) startWave();
          } else if (gap > 0) {
            gap -= dt;
            if (gap <= 0 && launched < WAVE_SIZE) launch();
          }
        }
        for (let i = ducks.length - 1; i >= 0; i--) {
          const d = ducks[i];
          d.age += dt;
          if (d.state === 'fly') {
            d.turn -= dt;
            if (d.turn <= 0 && playing) {
              // zig-zag: a new heading, still climbing overall
              const sp = d.vel.length();
              const up = d.pos.y < 2 ? 0.8 : d.pos.y > 6.5 ? -0.4 : 0.15;
              const ang = Math.atan2(d.vel.y, d.vel.x) + (rng() - 0.5) * 2.2 + up;
              d.vel.set(Math.cos(ang) * sp, Math.sin(ang) * sp, 0);
              d.turn = 0.35 + rng() * Math.max(0.25, 1 - wave * 0.06);
            }
            if (Math.abs(d.pos.x) > halfW && Math.sign(d.vel.x) === Math.sign(d.pos.x)) d.vel.x *= -1;
            if (d.pos.y < GRASS_Y + 0.8 && d.vel.y < 0) d.vel.y = Math.abs(d.vel.y);
            if (d.pos.y > SKY_TOP && d.vel.y > 0 && d.age < d.life) d.vel.y *= -1;
            if (d.age >= d.life) {
              d.state = 'escape';
              d.vel.set(d.vel.x * 0.3, 7, 0);
              popups.current?.banner('FLEW AWAY', '#fca5a5');
              sound.playBuzzer();
              resolve();
            }
            d.pos.addScaledVector(d.vel, dt);
            const flap = Math.sin(t * 22 + i);
            d.wingL.rotation.x = -0.4 - flap * 0.9;
            d.wingR.rotation.x = 0.4 + flap * 0.9;
            d.g.rotation.set(0, d.vel.x >= 0 ? 0 : Math.PI, Math.atan2(d.vel.y, Math.abs(d.vel.x)) * 0.5);
          } else if (d.state === 'hit') {
            d.fall += dt;
            if (d.fall > 0.35) d.vel.y -= 22 * dt;
            d.pos.addScaledVector(d.vel, dt);
            d.g.rotation.z += dt * 8;
            d.wingL.rotation.x = 0.8;
            d.wingR.rotation.x = -0.8;
            if (d.pos.y < -1) {
              scene.remove(d.g);
              ducks.splice(i, 1);
              continue;
            }
          } else {
            d.pos.addScaledVector(d.vel, dt);
            d.wingL.rotation.x = -0.4 - Math.sin(t * 30) * 0.9;
            d.wingR.rotation.x = 0.4 + Math.sin(t * 30) * 0.9;
            if (d.pos.y > 16) {
              scene.remove(d.g);
              ducks.splice(i, 1);
              continue;
            }
          }
          d.g.position.copy(d.pos);
        }
        const off = feel.update(dt, t, 0);
        camera.position.set(off.x + Math.sin(t * 0.5) * 0.05, 1.5 + off.y, 6);
        camera.lookAt(0, 3.6, Z0);
      });

      return () => {
        api.current = { start: () => {}, shoot: () => {} };
      };
    },
    [],
  );

  return (
    <GameShell
      title="DUCK BLAST"
      accent="#38bdf8"
      hostRef={hostRef}
      popupsRef={popups}
      phase={phase}
      onStart={startGame}
      score={hud.score}
      chips={
        <>
          <span className="px-2 py-0.5 rounded-full bg-black/50 text-sky-200 text-[11px] font-black whitespace-nowrap" data-testid="duck-wave">
            WAVE {hud.wave}
          </span>
          <span className={`px-2 py-0.5 rounded-full text-[11px] font-black whitespace-nowrap ${hud.hits >= hud.quota ? 'bg-emerald-500 text-black' : 'bg-black/50 text-white'}`} data-testid="duck-quota">
            🦆 {hud.hits}/{hud.quota}
          </span>
          <span className="px-2 py-0.5 rounded-full bg-black/50 text-amber-200 text-[11px] font-black whitespace-nowrap tracking-widest" data-testid="duck-shells">
            {'●'.repeat(Math.max(0, hud.shells))}
            <span className="opacity-30">{'●'.repeat(Math.max(0, 4 - hud.shells))}</span>
          </span>
        </>
      }
      rival={rival}
      match={match}
      onExit={onExit}
      surface={surface}
      hint="Tap a duck to shoot"
      guide={{
        goal: `Shoot ducks before they fly away. Hit the quota (${quotaFor(1)} of 10) every wave.`,
        controls: [{ gesture: 'tap', label: 'Tap a duck = shoot' }],
        points: [
          { label: 'Duck', value: '1' },
          { label: 'Quick shot (under 1 s)', value: '+1', tone: 'bonus' },
          { label: 'Golden duck', value: '+2', tone: 'gold' },
          { label: 'Perfect wave (10/10)', value: '+5', tone: 'jackpot' },
        ],
        ends: 'Miss a wave’s quota and it’s over',
      }}
      tutorial={[
        { icon: <Crosshair className="w-6 h-6" />, label: 'Tap to shoot' },
        { icon: <Target className="w-6 h-6" />, label: '3 shells a flight' },
        { icon: <Zap className="w-6 h-6" />, label: 'Shoot fast' },
      ]}
      scoring="Ducks burst out of the reeds two (later three) at a time and zig-zag across the sky. Tap a duck to shoot it — you get 3 shells a flight (4 when three fly), so make them count. Each wave is 10 ducks and you must hit the quota: 6 of 10 in waves 1–2, 7 in 3–4, 8 in 5–7, then 9. Ducks fly faster and twistier every wave and escape after a few seconds. Duck 1 · QUICK SHOT +1 (hit it within 1 second of take-off) · golden duck +2 · PERFECT WAVE +5 (all 10). Same flight paths for every player."
    />
  );
}
