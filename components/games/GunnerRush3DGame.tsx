'use client';

import React, { useCallback, useRef, useState } from 'react';
import * as THREE from 'three';
import { sound } from '@/lib/sound';
import { haptic } from '@/lib/haptics';
import { CameraFeel, ParticleBursts, useGameEngine, useLatest, useStructuralMemo, useThrottledHud } from '@/lib/engine';
import { GameProps } from '@/lib/game-types';
import { create3DAvatar } from '@/lib/avatar-3d-model';
import { mulberry32, randomSeed } from '@/lib/rng';
import { award, popStyle, ScoreBook } from '@/lib/scoring';
import GameShell, { PopupApi, useSwipe } from './GameShell';
import { Crosshair, Bomb, Users } from 'lucide-react';

/**
 * GUNNER RUSH — a side-scrolling run-and-gun. Your avatar pushes right through a desert war zone:
 * soldiers walk in and shoot, drones drop bombs from above, tanks lob shells, and every stage ends
 * with a boss tank. Free tied-up hostages for points and supplies; shoot crates for the HEAVY gun,
 * grenades or an extra heart.
 *
 *  ◀ ▶ run · ▲ jump (over bullets and shells) · hold FIRE (aims up at drones by itself) · BOMB
 *  Keyboard: A/D run · W/Space jump · J fire · K bomb
 *
 * Three hearts; a hit costs one, then you blink safe for a moment. Out of hearts = game over.
 * Score: enemy 1 · tank +5 · hostage freed +3 · boss +10 · stage without a hit +3.
 * Stages, spawns and drops are seeded: every player runs the same war.
 */

const STAGE_LEN = 52;
const SCALE = 1.0;
const GRAV = 22;
const BULLET_V = 18;
const HEARTS = 3;
const CAM_Z = 8;

type Kind = 'soldier' | 'drone' | 'tank' | 'boss' | 'crate' | 'hostage';
type Drop = 'heavy' | 'bombs' | 'heart';
interface Foe {
  kind: Kind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  w: number;
  h: number;
  cool: number;
  t: number;
  dead: boolean;
  dieT: number;
  flash: number;
  freed?: boolean;
  drop?: Drop;
  mesh: THREE.Group;
  parts: Record<string, THREE.Object3D>;
}
interface Shot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  grav: boolean;
  mine: boolean;
  dmg: number;
  mesh: THREE.Mesh;
  life: number;
  bomb?: boolean;
}
interface Pickup {
  kind: Drop;
  x: number;
  y: number;
  vy: number;
  mesh: THREE.Group;
  t: number;
}
interface Spawn {
  x: number;
  kind: Kind;
  n: number;
  drop?: Drop;
}

export default function GunnerRush3DGame({ avatar, onFinish, seed, rival, match, onExit }: GameProps) {
  const stableAvatar = useStructuralMemo(avatar);
  const onFinishRef = useLatest(onFinish);
  const seedRef = useLatest(seed);
  const popups = useRef<PopupApi | null>(null);
  const [phase, setPhase] = useState<'ready' | 'playing' | 'over'>('ready');
  const [hud, pushHud] = useThrottledHud({ score: 0, hearts: HEARTS, bombs: 3, heavy: 0, stage: 1, boss: -1 });
  const input = useRef({ left: false, right: false, fire: false, jump: false, bomb: false });
  const api = useRef({ start: () => {} });

  const startGame = useCallback(() => {
    api.current.start();
    setPhase('playing');
  }, []);
  const surface = useSwipe({
    onTap: () => (input.current.jump = true),
    onSwipe: (s) => {
      if (s.dy < -40) input.current.jump = true;
      else if (s.dy > 40) input.current.bomb = true;
    },
  });

  const { hostRef } = useGameEngine(
    {
      background: 0xf6c27a,
      fog: { color: 0xf3c189, density: 0.011 },
      camera: { fov: 50, near: 0.1, far: 160, position: [0, 2.2, 9], lookAt: [0, 1.6, 0] },
      exposure: 1.05,
      bloom: { strength: 0.45, radius: 0.5, threshold: 0.8 },
      environment: 0.55,
      studio: { top: 0xfff7ed, left: 0xfdba74, right: 0x93c5fd },
      grade: { saturation: 1.12, vignette: 0.3 },
    },
    (engine) => {
      const { scene, camera, quality } = engine;
      const feel = new CameraFeel();
      let halfW = 4;
      engine.onResize((_w, _h, aspect) => {
        const fov = aspect < 0.75 ? 80 : 52;
        camera.fov = fov;
        camera.updateProjectionMatrix();
        halfW = Math.tan(((fov / 2) * Math.PI) / 180) * CAM_Z * aspect;
      });

      // ---------------- the desert
      scene.add(new THREE.HemisphereLight(0xfff1d6, 0x8a5a2b, 0.9));
      const sun = new THREE.DirectionalLight(0xffe4b5, 2.0);
      sun.position.set(-6, 12, 8);
      sun.castShadow = quality.shadows;
      sun.shadow.mapSize.set(1024, 1024);
      sun.shadow.camera.left = -12;
      sun.shadow.camera.right = 12;
      sun.shadow.camera.top = 8;
      sun.shadow.camera.bottom = -3;
      scene.add(sun, sun.target);

      const skyC = document.createElement('canvas');
      skyC.width = 4;
      skyC.height = 256;
      {
        const g = skyC.getContext('2d')!;
        const gr = g.createLinearGradient(0, 0, 0, 256);
        gr.addColorStop(0, '#7dd3fc');
        gr.addColorStop(0.55, '#fde4b5');
        gr.addColorStop(1, '#f6b26b');
        g.fillStyle = gr;
        g.fillRect(0, 0, 4, 256);
      }
      const skyTex = engine.own(new THREE.CanvasTexture(skyC));
      skyTex.colorSpace = THREE.SRGBColorSpace;
      const sky = new THREE.Mesh(engine.own(new THREE.PlaneGeometry(260, 60)), engine.own(new THREE.MeshBasicMaterial({ map: skyTex, fog: false, depthWrite: false })));
      sky.position.set(0, 18, -60);
      scene.add(sky);

      const sandC = document.createElement('canvas');
      sandC.width = sandC.height = 128;
      {
        const g = sandC.getContext('2d')!;
        g.fillStyle = '#d9a45f';
        g.fillRect(0, 0, 128, 128);
        const r = mulberry32(9);
        for (let i = 0; i < 500; i++) {
          g.fillStyle = r() < 0.5 ? 'rgba(160,110,55,0.35)' : 'rgba(255,230,180,0.3)';
          g.fillRect(r() * 128, r() * 128, 2, 2);
        }
      }
      const sandTex = engine.own(new THREE.CanvasTexture(sandC));
      sandTex.wrapS = sandTex.wrapT = THREE.RepeatWrapping;
      sandTex.repeat.set(80, 6);
      sandTex.colorSpace = THREE.SRGBColorSpace;
      const ground = new THREE.Mesh(engine.own(new THREE.PlaneGeometry(400, 30)), engine.own(new THREE.MeshStandardMaterial({ map: sandTex, roughness: 1 })));
      ground.rotation.x = -Math.PI / 2;
      ground.position.set(150, 0, -6);
      ground.receiveShadow = quality.shadows;
      scene.add(ground);

      // scenery that repeats as you go: far mesas, ruined walls, palms, sandbags
      const scenery = new THREE.Group();
      scene.add(scenery);
      const mesaMat = engine.own(new THREE.MeshStandardMaterial({ color: 0xc47a45, roughness: 1, flatShading: true }));
      const wallMat = engine.own(new THREE.MeshStandardMaterial({ color: 0xb98b5e, roughness: 1, flatShading: true }));
      const trunkMat = engine.own(new THREE.MeshStandardMaterial({ color: 0x7c5a36, roughness: 1 }));
      const leafMat = engine.own(new THREE.MeshStandardMaterial({ color: 0x4d7c2f, roughness: 0.9, side: THREE.DoubleSide, flatShading: true }));
      const bagMat = engine.own(new THREE.MeshStandardMaterial({ color: 0x9b8458, roughness: 1 }));
      const mesaGeo = engine.own(new THREE.CylinderGeometry(4, 6, 7, 7));
      const wallGeo = engine.own(new THREE.BoxGeometry(1, 1, 1));
      const trunkGeo = engine.own(new THREE.CylinderGeometry(0.1, 0.16, 3.2, 6));
      const leafGeo = engine.own(new THREE.ConeGeometry(0.35, 1.8, 3));
      const bagGeo = engine.own(new THREE.CapsuleGeometry(0.22, 0.5, 3, 6));
      const sr = mulberry32(21);
      for (let x = -20; x < 340; x += 22 + sr() * 14) {
        const m = new THREE.Mesh(mesaGeo, mesaMat);
        m.position.set(x, 3, -34 - sr() * 10);
        m.scale.set(1 + sr(), 0.8 + sr() * 0.8, 1);
        scenery.add(m);
      }
      for (let x = -10; x < 330; x += 7 + sr() * 8) {
        const r = sr();
        if (r < 0.45) {
          const w = new THREE.Mesh(wallGeo, wallMat);
          const h = 0.9 + sr() * 2.2;
          w.scale.set(1.4 + sr() * 2.4, h, 0.6);
          w.position.set(x, h / 2, -8 - sr() * 5);
          w.rotation.z = (sr() - 0.5) * 0.12;
          w.castShadow = quality.shadows;
          scenery.add(w);
        } else if (r < 0.8) {
          const palm = new THREE.Group();
          const tr = new THREE.Mesh(trunkGeo, trunkMat);
          tr.position.y = 1.6;
          tr.rotation.z = (sr() - 0.5) * 0.3;
          palm.add(tr);
          for (let k = 0; k < 6; k++) {
            const lf = new THREE.Mesh(leafGeo, leafMat);
            lf.position.y = 3.2;
            lf.rotation.set(Math.PI / 2 - 0.5, (k / 6) * Math.PI * 2, 0, 'YXZ');
            lf.translateY(0.8);
            palm.add(lf);
          }
          palm.position.set(x, 0, -4 - sr() * 6);
          scenery.add(palm);
        } else {
          for (let k = 0; k < 4; k++) {
            const b = new THREE.Mesh(bagGeo, bagMat);
            b.rotation.z = Math.PI / 2;
            b.position.set(x + (k % 3) * 0.7 - 0.7 + (k >= 3 ? 0.35 : 0), 0.22 + (k >= 3 ? 0.36 : 0), -2.2);
            scenery.add(b);
          }
        }
      }

      // ---------------- shared meshes
      const own = <T extends { dispose: () => void }>(x: T) => engine.own(x);
      const olive = own(new THREE.MeshStandardMaterial({ color: 0x5b6b2f, roughness: 0.8 }));
      const oliveDark = own(new THREE.MeshStandardMaterial({ color: 0x3f4a20, roughness: 0.85 }));
      const khaki = own(new THREE.MeshStandardMaterial({ color: 0xb59a64, roughness: 0.9 }));
      const metal = own(new THREE.MeshStandardMaterial({ color: 0x3a3f47, roughness: 0.4, metalness: 0.6 }));
      const skinMat = own(new THREE.MeshStandardMaterial({ color: 0xc58b62, roughness: 0.7 }));
      const red = own(new THREE.MeshStandardMaterial({ color: 0xff3b3b, emissive: 0xff2020, emissiveIntensity: 2 }));
      const crateMat = own(new THREE.MeshStandardMaterial({ color: 0xa16207, roughness: 0.85 }));
      const ropeMat = own(new THREE.MeshStandardMaterial({ color: 0xe7d3a1, roughness: 1 }));
      const capGeo = own(new THREE.CapsuleGeometry(0.2, 0.55, 3, 8));
      const legGeo = own(new THREE.CapsuleGeometry(0.08, 0.5, 3, 6));
      const headGeo = own(new THREE.SphereGeometry(0.16, 12, 8));
      const helmGeo = own(new THREE.SphereGeometry(0.2, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2));
      const boxGeo = own(new THREE.BoxGeometry(1, 1, 1));
      const cylGeo = own(new THREE.CylinderGeometry(0.5, 0.5, 1, 12));
      const bulletGeo = own(new THREE.SphereGeometry(0.07, 8, 6));
      const shellGeo = own(new THREE.SphereGeometry(0.14, 10, 8));
      const myBulletMat = own(new THREE.MeshBasicMaterial({ color: 0xfff3a3 }));
      const heavyBulletMat = own(new THREE.MeshBasicMaterial({ color: 0xff9f43 }));
      const foeBulletMat = own(new THREE.MeshBasicMaterial({ color: 0xff4d4d }));
      const box = (mat: THREE.Material, sx: number, sy: number, sz: number, x = 0, y = 0, z = 0) => {
        const m = new THREE.Mesh(boxGeo, mat);
        m.scale.set(sx, sy, sz);
        m.position.set(x, y, z);
        m.castShadow = quality.shadows;
        return m;
      };

      const buildFoe = (kind: Kind): { mesh: THREE.Group; parts: Record<string, THREE.Object3D> } => {
        const g = new THREE.Group();
        const parts: Record<string, THREE.Object3D> = {};
        if (kind === 'soldier') {
          const body = new THREE.Mesh(capGeo, olive);
          body.position.y = 1.0;
          const head = new THREE.Mesh(headGeo, skinMat);
          head.position.y = 1.52;
          const helm = new THREE.Mesh(helmGeo, oliveDark);
          helm.position.y = 1.56;
          const lL = new THREE.Group();
          lL.position.set(0, 0.62, 0.1);
          const ll = new THREE.Mesh(legGeo, khaki);
          ll.position.y = -0.3;
          lL.add(ll);
          const lR = lL.clone();
          lR.position.z = -0.1;
          const gun = box(metal, 0.55, 0.08, 0.08, -0.32, 1.08, 0.18);
          g.add(body, head, helm, lL, lR, gun);
          Object.assign(parts, { lL, lR, body });
        } else if (kind === 'drone') {
          const hull = box(metal, 0.7, 0.22, 0.45);
          const eye = new THREE.Mesh(headGeo, red);
          eye.scale.setScalar(0.45);
          eye.position.set(-0.34, -0.03, 0);
          const r1 = box(oliveDark, 0.7, 0.02, 0.08, -0.35, 0.2, 0);
          const r2 = box(oliveDark, 0.7, 0.02, 0.08, 0.35, 0.2, 0);
          g.add(hull, eye, r1, r2);
          Object.assign(parts, { r1, r2 });
        } else if (kind === 'tank' || kind === 'boss') {
          const hull = box(olive, 2.2, 0.6, 1.2, 0, 0.55, 0);
          const tread = box(oliveDark, 2.4, 0.4, 1.3, 0, 0.22, 0);
          const turret = box(olive, 1.0, 0.45, 0.9, 0.15, 1.08, 0);
          const barrel = new THREE.Mesh(cylGeo, metal);
          barrel.scale.set(0.16, 1.3, 0.16);
          barrel.rotation.z = Math.PI / 2 - 0.12;
          barrel.position.set(-0.85, 1.12, 0);
          const star = box(khaki, 0.3, 0.3, 0.02, 0.25, 0.6, 0.61);
          g.add(tread, hull, turret, barrel, star);
          if (kind === 'boss') {
            const mg = box(metal, 0.7, 0.1, 0.1, -0.5, 1.45, 0.3);
            const ant = box(metal, 0.04, 0.9, 0.04, 0.5, 1.7, -0.2);
            g.add(mg, ant);
            g.scale.setScalar(1.8);
          }
          Object.assign(parts, { barrel, hull });
        } else if (kind === 'crate') {
          g.add(box(crateMat, 0.8, 0.8, 0.8, 0, 0.4, 0));
          const band = box(oliveDark, 0.82, 0.1, 0.82, 0, 0.4, 0);
          g.add(band);
        } else {
          // hostage: sitting, tied to a post
          const post = box(crateMat, 0.12, 1.4, 0.12, 0.2, 0.7, -0.15);
          const body = new THREE.Mesh(capGeo, khaki);
          body.position.y = 0.55;
          body.scale.set(0.9, 0.75, 0.9);
          const head = new THREE.Mesh(headGeo, skinMat);
          head.position.y = 1.05;
          const rope = box(ropeMat, 0.46, 0.08, 0.46, 0, 0.6, 0);
          const beard = box(own(new THREE.MeshStandardMaterial({ color: 0x5b3a1e })), 0.2, 0.12, 0.16, -0.08, 0.95, 0);
          g.add(post, body, head, rope, beard);
          Object.assign(parts, { rope, body, head });
        }
        g.traverse((o) => ((o as THREE.Mesh).castShadow = quality.shadows));
        scene.add(g);
        return { mesh: g, parts };
      };

      const pickupMats: Record<Drop, THREE.Material> = {
        heavy: own(new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xf97316, emissiveIntensity: 0.8 })),
        bombs: own(new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x16a34a, emissiveIntensity: 0.8 })),
        heart: own(new THREE.MeshStandardMaterial({ color: 0xf43f5e, emissive: 0xf43f5e, emissiveIntensity: 1.0 })),
      };
      const letter = (ch: string) => {
        const c = document.createElement('canvas');
        c.width = c.height = 64;
        const g = c.getContext('2d')!;
        g.font = '900 48px system-ui';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = '#fff';
        g.fillText(ch, 32, 36);
        const t = own(new THREE.CanvasTexture(c));
        return own(new THREE.SpriteMaterial({ map: t, depthTest: false }));
      };
      const letters: Record<Drop, THREE.SpriteMaterial> = { heavy: letter('H'), bombs: letter('B'), heart: letter('♥') };

      // ---------------- you
      const me = create3DAvatar(stableAvatar);
      const body = new THREE.Group();
      me.group.scale.setScalar(SCALE);
      me.group.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.castShadow = quality.shadows;
      });
      body.add(me.group);
      scene.add(body);
      const gun = new THREE.Group();
      const gunBody = box(metal, 0.1, 0.42, 0.14, 0, -0.62, 0.04);
      const gunMag = box(oliveDark, 0.06, 0.12, 0.16, 0, -0.55, 0.14);
      const muzzle = new THREE.Object3D();
      muzzle.position.set(0, -0.86, 0.04);
      gun.add(gunBody, gunMag, muzzle);
      me.rightArm.add(gun);
      const heavyBarrel = box(pickupMats.heavy, 0.14, 0.2, 0.18, 0, -0.78, 0.04);
      heavyBarrel.visible = false;
      gun.add(heavyBarrel);

      const particles = new ParticleBursts(engine);

      // ---------------- state
      let rng = mulberry32(1);
      let book = new ScoreBook();
      let playing = false;
      const p = { x: 0, y: 0, vy: 0, face: 1, hearts: HEARTS, inv: 0, bombs: 3, heavy: 0, cool: 0, run: 0, moving: false, fireT: 0 };
      let camX = 0;
      let stage = 1;
      let stageHit = false;
      let spawns: Spawn[] = [];
      let bossOn = false;
      let bossDown = false;
      const foes: Foe[] = [];
      const shots: Shot[] = [];
      const pickups: Pickup[] = [];
      const tmpV = new THREE.Vector3();

      const points = (parts: Record<string, number>, x: number, y: number, tone?: 'bonus' | 'gold' | 'jackpot') => {
        const raw = Object.values(parts).reduce((a, c) => a + c, 0);
        const a = award(raw, {});
        book.record(a, parts);
        const s = engine.toScreen(tmpV.set(x, y, 0));
        popups.current?.pop(`+${a.total}`, s.x, s.y, popStyle(a.total, tone));
        pushHud({ score: book.score }, true);
      };

      const planStage = (s: number) => {
        const start = (s - 1) * STAGE_LEN;
        const out: Spawn[] = [];
        let x = start + (s === 1 ? 7 : 4);
        const drops: Drop[] = ['heavy', 'bombs', 'heart'];
        let sinceHostage = 0;
        while (x < start + STAGE_LEN - 12) {
          const r = rng();
          sinceHostage += 1;
          if (sinceHostage >= 4 && rng() < 0.6) {
            out.push({ x, kind: 'hostage', n: 1, drop: drops[Math.floor(rng() * 3)] });
            sinceHostage = 0;
          } else if (r < 0.18) out.push({ x, kind: 'crate', n: 1, drop: drops[Math.floor(rng() * 2.4)] });
          else if (r < 0.36 && x > start + 10) out.push({ x, kind: 'drone', n: 1 + (rng() < 0.15 * s ? 1 : 0) });
          else if (r < 0.36 + Math.min(0.2, 0.06 * (s - 1)) && x > start + 14) out.push({ x, kind: 'tank', n: 1 });
          else out.push({ x, kind: 'soldier', n: 1 + Math.floor(rng() * Math.min(3, 1 + s * 0.6)) });
          x += 3.2 + rng() * 3 - Math.min(1.2, s * 0.15);
        }
        out.push({ x: start + STAGE_LEN - 2, kind: 'boss', n: 1 });
        return out;
      };

      const spawn = (kind: Kind, x: number, y = 0, drop?: Drop) => {
        const { mesh, parts } = buildFoe(kind);
        const hp = { soldier: 1, drone: 2, tank: 10 + stage * 3, boss: 50 + stage * 18, crate: 2, hostage: 1 }[kind];
        const dims = { soldier: [0.5, 1.7], drone: [0.8, 0.5], tank: [2.3, 1.4], boss: [4.2, 2.6], crate: [0.8, 0.8], hostage: [0.6, 1.2] }[kind];
        const f: Foe = { kind, x, y, vx: 0, vy: 0, hp, maxHp: hp, w: dims[0], h: dims[1], cool: 0.5 + rng() * 0.9, t: rng() * 10, dead: false, dieT: 0, flash: 0, drop, mesh, parts };
        mesh.position.set(x, y, 0);
        foes.push(f);
        return f;
      };

      const fire = (x: number, y: number, vx: number, vy: number, mine: boolean, opts: { grav?: boolean; dmg?: number; bomb?: boolean; heavy?: boolean } = {}) => {
        const mesh = new THREE.Mesh(opts.bomb || opts.grav ? shellGeo : bulletGeo, mine ? (opts.heavy ? heavyBulletMat : opts.bomb ? pickupMats.bombs : myBulletMat) : foeBulletMat);
        if (!opts.grav && !opts.bomb) mesh.scale.set(mine ? 2.6 : 1.6, 1, 1);
        mesh.position.set(x, y, 0);
        mesh.rotation.z = Math.atan2(vy, vx);
        scene.add(mesh);
        shots.push({ x, y, vx, vy, grav: !!opts.grav, mine, dmg: opts.dmg ?? 1, mesh, life: 3, bomb: opts.bomb });
      };

      const removeFoe = (f: Foe) => {
        scene.remove(f.mesh);
      };

      const dropPickup = (kind: Drop, x: number, y: number) => {
        const g = new THREE.Group();
        const b = new THREE.Mesh(boxGeo, pickupMats[kind]);
        b.scale.setScalar(0.42);
        const s = new THREE.Sprite(letters[kind]);
        s.scale.setScalar(0.4);
        s.position.z = 0.25;
        g.add(b, s);
        g.position.set(x, y, 0);
        scene.add(g);
        pickups.push({ kind, x, y, vy: 4, mesh: g, t: 0 });
      };

      const explode = (x: number, y: number, big: boolean) => {
        particles.emit(tmpV.set(x, y, 0.3), 0xffa23a, { count: big ? 50 : 24, speed: big ? 6 : 4, life: big ? 0.9 : 0.6, gravity: 3 });
        particles.emit(tmpV.set(x, y, 0.3), 0x3f3f46, { count: big ? 20 : 8, speed: 2, life: 1.1, gravity: -1 });
        sound.playExplosion(big);
        feel.kick(big ? 0.7 : 0.35);
      };

      const killFoe = (f: Foe) => {
        if (f.dead) return;
        f.dead = true;
        f.dieT = 0;
        if (f.kind === 'crate') {
          explode(f.x, 0.5, false);
          if (f.drop) dropPickup(f.drop === 'heart' && p.hearts >= HEARTS ? 'bombs' : f.drop, f.x, 0.6);
          return;
        }
        const parts: Record<string, number> = { Enemies: 1 };
        if (f.kind === 'tank') parts.Tanks = 5;
        if (f.kind === 'boss') parts.Bosses = 10;
        points(parts, f.x, f.y + f.h + 0.4, f.kind === 'boss' ? 'jackpot' : f.kind === 'tank' ? 'gold' : undefined);
        if (f.kind === 'tank' || f.kind === 'boss' || f.kind === 'drone') explode(f.x, f.y + f.h * 0.5, f.kind !== 'drone');
        else {
          particles.emit(tmpV.set(f.x, 1.1, 0.2), 0x9f1239, { count: 10, speed: 2.5, life: 0.4, gravity: 6 });
          sound.playPunch(false);
          f.vx = p.face * 3;
          f.vy = 4;
        }
        if (f.kind === 'boss') {
          bossDown = true;
          popups.current?.banner(`STAGE ${stage} CLEAR!`, '#86efac');
          sound.playWin();
          haptic('big');
          engine.flash(0.6);
          if (!stageHit) {
            setTimeout(() => {
              if (!playing) return;
              points({ 'Clean stages': 3 }, p.x, 2.6, 'bonus');
              popups.current?.banner('NO HITS TAKEN +3', '#fde047');
            }, 900);
          }
          setTimeout(() => {
            if (!playing) return;
            stage += 1;
            stageHit = false;
            bossOn = false;
            bossDown = false;
            spawns = planStage(stage);
            pushHud({ stage, boss: -1 }, true);
            popups.current?.banner(`STAGE ${stage} · GO!`, '#fde047');
          }, 2200);
        }
      };

      const freeHostage = (f: Foe) => {
        if (f.freed) return;
        f.freed = true;
        f.t = 0;
        points({ 'Hostages freed': 3 }, f.x, 1.8, 'gold');
        popups.current?.pop('THANK YOU!', ...xy(f.x, 2.3), { color: '#fde68a', size: 'sm' });
        sound.playPowerup();
        haptic('score');
        if (f.drop) dropPickup(f.drop === 'heart' && p.hearts >= HEARTS ? 'heavy' : f.drop, f.x - 0.4, 1.0);
      };
      const xy = (x: number, y: number): [number, number] => {
        const s = engine.toScreen(tmpV.set(x, y, 0));
        return [s.x, s.y];
      };

      const hurt = () => {
        if (p.inv > 0 || !playing) return;
        p.hearts -= 1;
        p.inv = 1.4;
        stageHit = true;
        p.vy = 5;
        sound.playPunch(true);
        haptic('fail');
        feel.kick(0.5);
        engine.flash(0.3);
        particles.emit(tmpV.set(p.x, 1.1, 0.3), 0xf43f5e, { count: 16, speed: 3, life: 0.4, gravity: 5 });
        pushHud({ hearts: p.hearts }, true);
        if (p.hearts <= 0) {
          playing = false;
          sound.playLose();
          popups.current?.banner(`DOWN IN STAGE ${stage}`, '#f87171');
          setPhase('over');
          setTimeout(() => onFinishRef.current(book.score, { maxCombo: stage, breakdown: book.breakdown() }), 1600);
        }
      };

      const clearAll = () => {
        for (const f of foes) removeFoe(f);
        foes.length = 0;
        for (const s of shots) scene.remove(s.mesh);
        shots.length = 0;
        for (const k of pickups) scene.remove(k.mesh);
        pickups.length = 0;
      };

      const reset = () => {
        rng = mulberry32(seedRef.current ?? randomSeed());
        book = new ScoreBook();
        clearAll();
        particles.clear();
        Object.assign(p, { x: 0, y: 0, vy: 0, face: 1, hearts: HEARTS, inv: 0, bombs: 3, heavy: 0, cool: 0, run: 0, moving: false, fireT: 0 });
        camX = halfW * 0.45;
        stage = 1;
        stageHit = false;
        bossOn = false;
        bossDown = false;
        spawns = planStage(1);
        input.current = { left: false, right: false, fire: false, jump: false, bomb: false };
        pushHud({ hearts: HEARTS, bombs: 3, heavy: 0, stage: 1, boss: -1 }, true);
      };
      reset();

      api.current.start = () => {
        reset();
        playing = true;
        sound.startMusic(0.25);
        popups.current?.banner('STAGE 1 · GO!', '#fde047');
        pushHud({ score: 0 }, true);
      };

      // ---------------- keyboard
      const keyMap: Record<string, keyof typeof input.current> = { a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right', w: 'jump', arrowup: 'jump', ' ': 'jump', j: 'fire', k: 'bomb' };
      const onKey = (down: boolean) => (e: KeyboardEvent) => {
        const k = keyMap[e.key.toLowerCase()];
        if (!k) return;
        e.preventDefault();
        if (k === 'jump' || k === 'bomb') {
          if (down && !e.repeat) input.current[k] = true;
        } else input.current[k] = down;
      };
      const kd = onKey(true);
      const ku = onKey(false);
      window.addEventListener('keydown', kd);
      window.addEventListener('keyup', ku);

      /** The nearest live target ahead, for the gun's little bit of auto-aim. */
      const aimTarget = () => {
        let best: Foe | null = null;
        let bd = 1e9;
        for (const f of foes) {
          if (f.dead || f.kind === 'hostage') continue;
          const dx = (f.x - p.x) * p.face;
          if (dx < 0.3 || dx > halfW * 1.5) continue;
          if (dx < bd) {
            bd = dx;
            best = f;
          }
        }
        return best;
      };

      engine.addUpdate((rawDt, t) => {
        const dt = Math.min(rawDt, 1 / 30);
        const inp = input.current;

        // ---- you
        if (playing) {
          const move = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
          p.moving = move !== 0;
          if (move) p.face = move;
          p.x += move * 3.7 * dt;
          if (inp.jump && p.y <= 0) {
            p.vy = 8.4;
            sound.playJump();
          }
          if (inp.bomb && p.bombs > 0) {
            p.bombs -= 1;
            fire(p.x + p.face * 0.3, 1.5, p.face * 6.5, 6, true, { grav: true, bomb: true, dmg: 5 });
            sound.playSwish();
            pushHud({ bombs: p.bombs }, true);
          }
          p.cool -= dt;
          if (inp.fire && p.cool <= 0) {
            const heavy = p.heavy > 0;
            p.cool = heavy ? 0.075 : 0.17;
            muzzle.getWorldPosition(tmpV);
            const mx = p.x + p.face * 0.55;
            const my = Math.max(0.8, tmpV.y);
            let ang = 0;
            const tg = aimTarget();
            if (tg) {
              const ty = tg.y + tg.h * 0.5;
              ang = THREE.MathUtils.clamp(Math.atan2(ty - my, Math.abs(tg.x - mx)), -0.25, 0.9);
            }
            ang += heavy ? (Math.random() - 0.5) * 0.06 : 0;
            fire(mx, my, Math.cos(ang) * BULLET_V * p.face, Math.sin(ang) * BULLET_V, true, { dmg: heavy ? 2 : 1, heavy });
            sound.playShot(heavy);
            p.fireT = 0.08;
            if (heavy) {
              p.heavy -= 1;
              if (p.heavy <= 0) popups.current?.banner('HEAVY GUN EMPTY', '#fdba74');
            }
          }
          pushHud({ heavy: Math.max(0, p.heavy) });
        }
        inp.jump = false;
        inp.bomb = false;
        p.vy -= GRAV * dt;
        p.y += p.vy * dt;
        if (p.y < 0) {
          p.y = 0;
          p.vy = 0;
        }
        p.inv = Math.max(0, p.inv - dt);
        p.fireT = Math.max(0, p.fireT - dt);
        // can't go back off screen, can't run past a boss fight
        const stageEnd = stage * STAGE_LEN;
        const leftWall = camX - halfW + 0.4;
        const rightWall = bossOn ? stageEnd - 1 : camX + halfW - 0.4;
        // tanks are solid
        for (const f of foes) {
          if (f.dead || (f.kind !== 'tank' && f.kind !== 'boss' && f.kind !== 'crate')) continue;
          const half = f.w / 2 + 0.25;
          if (Math.abs(p.x - f.x) < half && p.y < f.h * 0.8) p.x = f.x + Math.sign(p.x - f.x || -1) * half;
        }
        p.x = THREE.MathUtils.clamp(p.x, leftWall, rightWall);
        // camera follows forward only; locks for the boss
        const want = bossOn ? stageEnd - halfW + 3.6 : p.x + halfW * 0.35;
        camX = Math.max(camX, camX + (want - camX) * Math.min(1, dt * 4));
        if (!bossOn && p.x > stageEnd - halfW - 2 && !bossDown) {
          bossOn = true;
          popups.current?.banner('BOSS TANK!', '#f87171');
          sound.playBuzzer();
        }

        // ---- spawning as the screen reaches each spot
        while (spawns.length && spawns[0].x < camX + halfW + 1) {
          const s = spawns.shift()!;
          const edge = camX + halfW + 0.8;
          if (s.kind === 'soldier') for (let i = 0; i < s.n; i++) spawn('soldier', edge + i * 0.9);
          else if (s.kind === 'drone') for (let i = 0; i < s.n; i++) spawn('drone', edge + i * 1.4, 2.8 + rng() * 0.8);
          else if (s.kind === 'tank') spawn('tank', edge + 1.2);
          else if (s.kind === 'boss') {
            const b = spawn('boss', stageEnd + 1.3);
            pushHud({ boss: b.hp }, true);
          } else spawn(s.kind, Math.max(s.x, edge - 0.3), 0, s.drop);
        }

        // ---- enemies
        const onScreen = (f: Foe) => f.x < camX + halfW + 0.2 && f.x > camX - halfW - 1;
        for (const f of foes) {
          f.t += dt;
          f.flash = Math.max(0, f.flash - dt * 6);
          if (f.dead) {
            f.dieT += dt;
            if (f.kind === 'soldier') {
              f.x += f.vx * dt;
              f.vy -= GRAV * dt;
              f.y = Math.max(0, f.y + f.vy * dt);
              f.mesh.rotation.z = Math.min(Math.PI / 2, f.dieT * 6) * Math.sign(f.vx || 1) * -1;
            } else if (f.kind === 'drone') {
              f.vy -= GRAV * dt;
              f.y = Math.max(0, f.y + f.vy * dt);
              f.mesh.rotation.z += dt * 8;
            } else f.mesh.scale.multiplyScalar(1 - dt * 3);
            f.mesh.position.set(f.x, f.y, 0);
            continue;
          }
          const dx = p.x - f.x;
          const d = Math.abs(dx);
          const lvl = stage - 1;
          if (f.kind === 'soldier') {
            const stopAt = Math.min(5.5, halfW * 1.05) - (f.t % 7 > 5 ? 2 : 0);
            f.vx = d > stopAt ? Math.sign(dx) * (1.4 + lvl * 0.15) : 0;
            f.x += f.vx * dt;
            f.mesh.rotation.y = dx < 0 ? 0 : Math.PI;
            const sw = f.vx ? Math.sin(f.t * 10) * 0.6 : 0;
            f.parts.lL.rotation.z = sw;
            f.parts.lR.rotation.z = -sw;
            f.cool -= dt;
            if (playing && onScreen(f) && f.cool <= 0 && d < halfW * 1.6) {
              f.cool = Math.max(0.9, 2.1 - lvl * 0.2) * (0.7 + rng() * 0.6);
              fire(f.x + Math.sign(dx) * 0.4, 1.08, Math.sign(dx) * (5.5 + lvl * 0.5), 0, false);
              sound.playShot(false);
            }
            if (d < 0.45 && Math.abs(p.y) < 1.2) hurt();
          } else if (f.kind === 'drone') {
            const tx = p.x + Math.sin(f.t * 0.8) * 1.5;
            f.x += THREE.MathUtils.clamp(tx - f.x, -1, 1) * (1.6 + lvl * 0.2) * dt;
            f.y = 2.8 + Math.sin(f.t * 2) * 0.3;
            f.parts.r1.rotation.y = f.t * 40;
            f.parts.r2.rotation.y = -f.t * 40;
            f.cool -= dt;
            if (playing && onScreen(f) && f.cool <= 0 && d < 1.4) {
              f.cool = Math.max(1.0, 2.0 - lvl * 0.15);
              fire(f.x, f.y - 0.3, 0, -1, false, { grav: true });
            }
          } else if (f.kind === 'tank' || f.kind === 'boss') {
            const boss = f.kind === 'boss';
            const stopAt = boss ? 0 : Math.min(6, halfW * 1.1);
            if (!boss && d > stopAt) f.x -= (0.7 + lvl * 0.08) * dt;
            if (boss) f.x = stageEnd + 1.3 + Math.sin(f.t * 0.6) * 0.5;
            f.cool -= dt;
            if (playing && onScreen(f) && f.cool <= 0) {
              f.cool = boss ? Math.max(0.9, 1.7 - lvl * 0.12) : Math.max(1.6, 2.8 - lvl * 0.2);
              // lob a shell to land on you
              const sx = f.x - (boss ? 2.2 : 1.3);
              const sy = boss ? 2.2 : 1.2;
              const T = 1.1;
              fire(sx, sy, (p.x - sx) / T, (0 - sy + 0.5 * GRAV * 0.45 * T * T) / T, false, { grav: true });
              sound.playThunk(0.6);
              f.mesh.position.x += 0.1;
              if (boss && rng() < 0.6) {
                // and a machine-gun burst
                for (let i = 0; i < 3; i++) setTimeout(() => playing && !f.dead && fire(f.x - 1.2, 2.6 - i * 0.6, -7, -1.2, false), i * 140);
              }
            }
            if (boss) pushHud({ boss: f.hp });
          } else if (f.kind === 'hostage') {
            if (!f.freed && d < 0.6 && p.y < 1) freeHostage(f);
            if (f.freed) {
              // jumps, salutes, runs off left
              f.parts.rope.visible = false;
              if (f.t > 0.6) f.x -= 4 * dt;
              f.y = f.t < 0.6 ? Math.abs(Math.sin(f.t * 10)) * 0.4 : Math.abs(Math.sin(f.t * 12)) * 0.12;
              if (f.x < camX - halfW - 1) f.dead = true;
            } else f.parts.body.rotation.z = Math.sin(f.t * 3) * 0.08;
          }
          f.mesh.position.set(f.x, f.y, 0);
          if (f.kind === 'tank' || f.kind === 'boss') {
            const m = f.parts.hull as THREE.Mesh;
            m.scale.y = 0.6 * (1 + f.flash * 0.15);
          }
          if (f.flash > 0) f.mesh.position.x += (Math.random() - 0.5) * 0.05 * f.flash;
        }
        for (let i = foes.length - 1; i >= 0; i--) {
          const f = foes[i];
          if ((f.dead && f.dieT > 1.2) || f.x < camX - halfW - 4) {
            removeFoe(f);
            foes.splice(i, 1);
          }
        }

        // ---- shots
        for (const s of shots) {
          s.life -= dt;
          if (s.grav) s.vy -= GRAV * (s.bomb ? 1 : 0.45) * dt;
          s.x += s.vx * dt;
          s.y += s.vy * dt;
          s.mesh.position.set(s.x, s.y, 0);
          if (!s.grav) s.mesh.rotation.z = Math.atan2(s.vy, s.vx);
          if (s.mine) {
            if (s.bomb) {
              if (s.y <= 0.15) {
                s.life = 0;
                explode(s.x, 0.3, true);
                for (const f of foes) if (!f.dead && f.kind !== 'hostage' && Math.abs(f.x - s.x) < 1.8 + f.w / 2 && f.y < 2) damage(f, s.dmg);
              }
              continue;
            }
            for (const f of foes) {
              if (f.dead || (f.kind === 'hostage' && f.freed)) continue;
              if (Math.abs(s.x - f.x) < f.w / 2 && s.y > f.y - 0.1 && s.y < f.y + f.h) {
                s.life = 0;
                if (f.kind === 'hostage') freeHostage(f);
                else damage(f, s.dmg);
                break;
              }
            }
          } else {
            if (Math.abs(s.x - p.x) < 0.32 && s.y > p.y && s.y < p.y + 1.6) {
              s.life = 0;
              hurt();
            } else if (s.y <= 0.1 && s.grav) {
              s.life = 0;
              explode(s.x, 0.2, false);
              if (Math.abs(s.x - p.x) < 0.9 && p.y < 0.6) hurt();
            }
          }
          if (s.x < camX - halfW - 2 || s.x > camX + halfW + 3) s.life = 0;
        }
        for (let i = shots.length - 1; i >= 0; i--)
          if (shots[i].life <= 0) {
            scene.remove(shots[i].mesh);
            shots.splice(i, 1);
          }

        // ---- pickups
        for (let i = pickups.length - 1; i >= 0; i--) {
          const k = pickups[i];
          k.t += dt;
          k.vy -= GRAV * 0.5 * dt;
          k.y = Math.max(0.35, k.y + k.vy * dt);
          k.mesh.position.set(k.x, k.y + Math.sin(k.t * 4) * 0.06, 0);
          k.mesh.children[0].rotation.y += dt * 3;
          if (playing && Math.abs(k.x - p.x) < 0.6 && p.y < 1.2) {
            if (k.kind === 'heavy') {
              p.heavy = 140;
              popups.current?.banner('HEAVY MACHINE GUN!', '#fdba74');
            } else if (k.kind === 'bombs') {
              p.bombs = Math.min(6, p.bombs + 2);
              popups.current?.banner('+2 BOMBS', '#86efac');
            } else {
              p.hearts = Math.min(HEARTS, p.hearts + 1);
              popups.current?.banner('+1 HEART', '#fda4af');
            }
            sound.playPowerup();
            haptic('score');
            pushHud({ hearts: p.hearts, bombs: p.bombs, heavy: p.heavy }, true);
            scene.remove(k.mesh);
            pickups.splice(i, 1);
          } else if (k.x < camX - halfW - 2) {
            scene.remove(k.mesh);
            pickups.splice(i, 1);
          }
        }

        // ---- draw you
        body.position.set(p.x, p.y, 0);
        const wantY = p.face > 0 ? Math.PI / 2 - 0.3 : -Math.PI / 2 + 0.3;
        body.rotation.y += (wantY - body.rotation.y) * Math.min(1, dt * 14);
        me.updateAnimation(t, 'idle', dt);
        if (p.moving && p.y === 0) p.run += dt * 12;
        const sw = p.moving && p.y === 0 ? Math.sin(p.run) : 0;
        me.leftLeg.rotation.set(p.y > 0 ? -0.9 : sw * 0.7, 0, 0);
        me.rightLeg.rotation.set(p.y > 0 ? -0.4 : -sw * 0.7, 0, 0);
        // gun arm level with the aim, a little recoil kick
        const tg = playing ? aimTarget() : null;
        const aimUp = tg ? THREE.MathUtils.clamp(Math.atan2(tg.y + tg.h * 0.5 - 1.2, Math.abs(tg.x - p.x)), -0.25, 0.9) : 0;
        me.rightArm.rotation.set(-Math.PI / 2 - aimUp + p.fireT * 2, 0, 0.12);
        me.leftArm.rotation.set(-Math.PI / 2 - aimUp * 0.8 + 0.25, 0, -0.35);
        heavyBarrel.visible = p.heavy > 0;
        me.group.visible = p.inv <= 0 || Math.floor(t * 16) % 2 === 0;

        // ---- camera
        const off = feel.update(rawDt, t, 0);
        camera.position.set(camX + off.x, 2.5 + off.y, CAM_Z);
        camera.lookAt(camX, 2.3, 0);
        sun.position.set(camX - 6, 12, 8);
        sun.target.position.set(camX, 0, 0);
      });

      function damage(f: Foe, n: number) {
        if (f.dead) return;
        f.hp -= n;
        f.flash = 1;
        if (f.kind === 'tank' || f.kind === 'boss') {
          particles.emit(tmpV.set(f.x - f.w * 0.3, f.y + f.h * 0.6, 0.4), 0xfde047, { count: 4, speed: 2, life: 0.2, gravity: 0 });
          sound.playPunch(false, true);
        }
        if (f.hp <= 0) killFoe(f);
      }

      return () => {
        window.removeEventListener('keydown', kd);
        window.removeEventListener('keyup', ku);
        api.current = { start: () => {} };
        input.current = { left: false, right: false, fire: false, jump: false, bomb: false };
      };
    },
    [stableAvatar],
  );

  const hold = (k: 'left' | 'right' | 'fire') => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      input.current[k] = true;
      haptic('tap');
    },
    onPointerUp: (e: React.PointerEvent) => {
      e.stopPropagation();
      input.current[k] = false;
    },
    onPointerCancel: () => (input.current[k] = false),
    onLostPointerCapture: () => (input.current[k] = false),
  });
  const press = (k: 'jump' | 'bomb') => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      input.current[k] = true;
      haptic('tap');
    },
    onPointerUp: (e: React.PointerEvent) => e.stopPropagation(),
  });
  const btn = 'select-none touch-none rounded-full font-black text-white shadow-lg active:scale-95 transition-transform backdrop-blur border border-white/25 flex items-center justify-center';

  return (
    <GameShell
      title="GUNNER RUSH"
      accent="#f59e0b"
      hostRef={hostRef}
      popupsRef={popups}
      phase={phase}
      onStart={startGame}
      score={hud.score}
      chips={
        <>
          <span className="px-2 py-0.5 rounded-full bg-black/50 text-amber-200 text-[11px] font-black whitespace-nowrap" data-testid="gun-stage">
            STAGE {hud.stage}
          </span>
          <span className="px-2 py-0.5 rounded-full bg-black/50 text-rose-300 text-[11px] font-black whitespace-nowrap tracking-wider" data-testid="gun-hearts">
            {'♥'.repeat(Math.max(0, hud.hearts))}
            <span className="text-white/25">{'♥'.repeat(Math.max(0, HEARTS - hud.hearts))}</span>
          </span>
          <span className="px-2 py-0.5 rounded-full bg-black/50 text-emerald-200 text-[11px] font-black whitespace-nowrap" data-testid="gun-bombs">
            💣{hud.bombs}
            {hud.heavy > 0 && <span className="ml-1.5 text-orange-300">H {hud.heavy}</span>}
          </span>
          {hud.boss > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-rose-600/80 text-white text-[11px] font-black whitespace-nowrap" data-testid="gun-boss">
              BOSS {hud.boss}
            </span>
          )}
        </>
      }
      rival={rival}
      match={match}
      onExit={onExit}
      surface={surface}
      hint="◀ ▶ run · hold FIRE · ▲ jump"
      guide={{
        goal: 'Fight right through the war zone. Free hostages, grab the heavy gun, and take down the boss tank at the end of every stage.',
        controls: [
          { gesture: 'drag', label: 'Hold ◀ ▶ = run' },
          { gesture: 'tap', label: 'Hold FIRE · ▲ jump' },
          { gesture: 'swipe-down', label: 'BOMB' },
        ],
        points: [
          { label: 'Enemy', value: '1' },
          { label: 'Tank', value: '+5', tone: 'gold' },
          { label: 'Hostage freed', value: '+3', tone: 'bonus' },
          { label: 'Boss tank', value: '+10', tone: 'jackpot' },
          { label: 'Stage without a hit', value: '+3', tone: 'fire' },
        ],
        ends: 'Lose all 3 hearts',
      }}
      tutorial={[
        { icon: <Crosshair className="w-6 h-6" />, label: 'Hold fire' },
        { icon: <Bomb className="w-6 h-6" />, label: 'Bomb tanks' },
        { icon: <Users className="w-6 h-6" />, label: 'Free hostages' },
      ]}
      scoring="Side-scrolling run and gun with your own avatar. Hold ◀ ▶ to run, hold FIRE to shoot (the gun aims up at drones by itself), ▲ to jump over bullets and shells, BOMB to lob a grenade that blasts everything near where it lands. Shoot crates and free tied-up hostages (walk into them or shoot the rope) for the HEAVY machine gun, more bombs or an extra heart. Every stage ends with a boss tank. Three hearts. Enemy 1 · tank +5 · hostage +3 · boss +10 · stage without a hit +3. Keyboard: A/D, W/Space, J fire, K bomb. Same war for every player."
    >
      {phase === 'playing' && (
        <div className="absolute inset-x-0 bottom-0 z-30 pointer-events-none pb-[max(env(safe-area-inset-bottom),14px)] px-3 flex items-end justify-between">
          <div className="pointer-events-auto flex items-end gap-2">
            <button aria-label="Run left" data-testid="gun-left" className={`${btn} w-16 h-16 bg-black/30 text-2xl`} {...hold('left')}>
              ◀
            </button>
            <button aria-label="Run right" data-testid="gun-right" className={`${btn} w-16 h-16 bg-black/30 text-2xl`} {...hold('right')}>
              ▶
            </button>
          </div>
          <div className="pointer-events-auto flex items-end gap-2">
            <div className="flex flex-col gap-2">
              <button aria-label="Bomb" data-testid="gun-bomb" className={`${btn} w-14 h-14 text-xs ${hud.bombs > 0 ? 'bg-emerald-600/80' : 'bg-white/10 text-white/40'}`} {...press('bomb')}>
                BOMB
              </button>
              <button aria-label="Jump" data-testid="gun-jump" className={`${btn} w-14 h-14 bg-sky-500/70 text-xl`} {...press('jump')}>
                ▲
              </button>
            </div>
            <button aria-label="Fire" data-testid="gun-fire" className={`${btn} w-20 h-20 text-sm ${hud.heavy > 0 ? 'bg-orange-500/90' : 'bg-rose-500/85'}`} {...hold('fire')}>
              FIRE
            </button>
          </div>
        </div>
      )}
    </GameShell>
  );
}
