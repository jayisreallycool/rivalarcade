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
 * GUNNER RUSH — a side-scrolling run-and-gun with depth. Your avatar pushes right through a war
 * zone that climbs and drops: ramps, cliffs to jump, and stacked catwalk ledges at the back of the
 * lane. You can SIDE-STEP into and out of the screen. Every enemy shot flies in a straight line to
 * where you were, so stepping aside (or jumping) always dodges it.
 *
 *  Stick: ◀ ▶ run · ▲ ▼ side-step (in / out of the screen) · JUMP · hold FIRE (auto-aims) · BOMB
 *  Keyboard: A/D run · W/S side-step · Space jump · J fire · K bomb · gamepad supported
 *
 * Fair-fire rules: every enemy telegraphs (rifle glow, tank barrel glow + a red landing ring, a
 * drone's shadow darkening, a boss laser for its machine-gun lane), no enemy fires in its first
 * moment on screen, there's a cap on enemy shots in the air and a gap between them, and a hit
 * clears the bullets near you.
 *
 * Stages cycle DESERT → JUNGLE → SNOW → NIGHT CITY, each ending with a boss tank.
 * Score: enemy 1 · tank +5 · hostage freed +3 · boss +10 · stage without a hit +3.
 * Terrain, spawns and drops are seeded: every player runs the same war.
 */

const STAGE_LEN = 60;
const GRAV = 22;
const JUMP_V = 10;
const RUN_V = 3.8;
const STEP_V = 2.8;
const BULLET_V = 18;
const HEARTS = 3;
const CAM_Z = 9;
const Z_MIN = -1.5;
const Z_MAX = 1.3;
const Z_FRONT = 2.1;
const Z_BACK = -7.5;
const BOTTOM = -8;
const LEDGE_Z0 = -1.6;
const LEDGE_Z1 = -0.2;
const LEDGE_ZM = (LEDGE_Z0 + LEDGE_Z1) / 2;
const LEDGE_H = 2.1;

type Kind = 'soldier' | 'drone' | 'tank' | 'boss' | 'crate' | 'hostage';
type Drop = 'heavy' | 'bombs' | 'heart';
interface Ledge {
  x0: number;
  x1: number;
  y: number;
  base: number;
  stage: number;
}
interface Foe {
  kind: Kind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  w: number;
  h: number;
  d: number;
  cool: number;
  t: number;
  seen: number;
  aim: number;
  recoil: number;
  dead: boolean;
  dieT: number;
  flash: number;
  freed?: boolean;
  drop?: Drop;
  perch?: Ledge | null;
  mode: string;
  modeT: number;
  lane: number;
  burst: number;
  mesh: THREE.Group;
  parts: Record<string, THREE.Object3D>;
  spin: THREE.Object3D[];
  shadow?: THREE.Mesh;
}
interface Shot {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  g: number;
  mine: boolean;
  dmg: number;
  mesh: THREE.Object3D;
  life: number;
  bomb?: boolean;
  shell?: boolean;
  marker?: THREE.Mesh;
}
interface Pickup {
  kind: Drop;
  x: number;
  y: number;
  z: number;
  vy: number;
  mesh: THREE.Group;
  t: number;
}
interface Spawn {
  x: number;
  kind: Kind;
  n: number;
  drop?: Drop;
  ledge?: Ledge;
}
interface Theme {
  name: string;
  sky: [string, string, string];
  bg: number;
  fog: number;
  top: string;
  speck: [string, string];
  face: string;
  band: string;
  ledge: number;
  uni: number;
  uniDark: number;
  visor: number;
  tank: number;
  tankDark: number;
  far: number;
  hemiSky: number;
  hemiGround: number;
  hemiI: number;
  sunC: number;
  sunI: number;
  props: 'desert' | 'jungle' | 'snow' | 'city';
}

const THEMES: Theme[] = [
  { name: 'DESERT', sky: ['#7dd3fc', '#fde4b5', '#f6b26b'], bg: 0xf6c27a, fog: 0xf3c189, top: '#d9a45f', speck: ['rgba(160,110,55,0.35)', 'rgba(255,230,180,0.3)'], face: '#a8683a', band: '#8a522c', ledge: 0x8b5a2b, uni: 0x9c8a55, uniDark: 0x5c4f2e, visor: 0x38bdf8, tank: 0x8a7d4b, tankDark: 0x4f4628, far: 0xc47a45, hemiSky: 0xfff1d6, hemiGround: 0x8a5a2b, hemiI: 0.9, sunC: 0xffe4b5, sunI: 2.0, props: 'desert' },
  { name: 'JUNGLE', sky: ['#5eead4', '#bbf7d0', '#84cc16'], bg: 0x9fd8a0, fog: 0x8fcf9a, top: '#5a8f3a', speck: ['rgba(30,70,20,0.4)', 'rgba(170,220,110,0.3)'], face: '#5b4630', band: '#3f2f1d', ledge: 0x6b4a2a, uni: 0x4b5d2a, uniDark: 0x27321a, visor: 0xfacc15, tank: 0x4d5e2d, tankDark: 0x2a351a, far: 0x2f6b3a, hemiSky: 0xf0fff0, hemiGround: 0x2f4a1f, hemiI: 0.95, sunC: 0xfff7d1, sunI: 1.7, props: 'jungle' },
  { name: 'SNOW', sky: ['#93c5fd', '#e0f2fe', '#f8fafc'], bg: 0xdbeafe, fog: 0xe2e8f0, top: '#eef2f7', speck: ['rgba(148,163,184,0.35)', 'rgba(255,255,255,0.6)'], face: '#8796ab', band: '#5c6a7e', ledge: 0x7c6a58, uni: 0xe5e7eb, uniDark: 0x4b5563, visor: 0xf97316, tank: 0xcbd2da, tankDark: 0x5b6470, far: 0xa5b4c8, hemiSky: 0xf8fbff, hemiGround: 0x8ea0b8, hemiI: 0.95, sunC: 0xffffff, sunI: 1.6, props: 'snow' },
  { name: 'NIGHT CITY', sky: ['#0b1026', '#312e81', '#a855f7'], bg: 0x1e1b4b, fog: 0x2a2557, top: '#4b4b55', speck: ['rgba(0,0,0,0.35)', 'rgba(167,139,250,0.18)'], face: '#2f2f37', band: '#1c1c22', ledge: 0x5b5b66, uni: 0x334155, uniDark: 0x111827, visor: 0xf43f5e, tank: 0x46505f, tankDark: 0x1f2937, far: 0x1e1b4b, hemiSky: 0x9aa8ff, hemiGround: 0x2a2140, hemiI: 1.0, sunC: 0xc7d2fe, sunI: 1.25, props: 'city' },
];
const themeOf = (stage: number) => THEMES[(stage - 1) % THEMES.length];

export default function GunnerRush3DGame({ avatar, onFinish, seed, rival, match, onExit }: GameProps) {
  const stableAvatar = useStructuralMemo(avatar);
  const onFinishRef = useLatest(onFinish);
  const seedRef = useLatest(seed);
  const popups = useRef<PopupApi | null>(null);
  const [phase, setPhase] = useState<'ready' | 'playing' | 'over'>('ready');
  const [hud, pushHud] = useThrottledHud({ score: 0, hearts: HEARTS, bombs: 3, heavy: 0, stage: 1, boss: -1 });
  // stick / keys / pad are read separately and combined every frame
  const input = useRef({ sx: 0, sz: 0, fire: false, jump: false, bomb: false });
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
      fog: { color: 0xf3c189, density: 0.012 },
      camera: { fov: 50, near: 0.1, far: 170, position: [0, 3, CAM_Z], lookAt: [0, 1.5, 0] },
      exposure: 1.05,
      bloom: { strength: 0.5, radius: 0.5, threshold: 0.78 },
      environment: 0.55,
      studio: { top: 0xfff7ed, left: 0xfdba74, right: 0x93c5fd },
      grade: { saturation: 1.12, vignette: 0.3 },
    },
    (engine) => {
      const { scene, camera, quality } = engine;
      const feel = new CameraFeel();
      let halfW = 4;
      engine.onResize((_w, _h, aspect) => {
        const fov = aspect < 0.75 ? 76 : 50;
        camera.fov = fov;
        camera.updateProjectionMatrix();
        halfW = Math.tan(((fov / 2) * Math.PI) / 180) * CAM_Z * aspect;
      });
      const own = <T extends { dispose: () => void }>(x: T) => engine.own(x);

      // ---------------- light + sky (re-tinted per theme)
      const hemi = new THREE.HemisphereLight(0xfff1d6, 0x8a5a2b, 0.9);
      scene.add(hemi);
      const sun = new THREE.DirectionalLight(0xffe4b5, 2.0);
      sun.castShadow = quality.shadows;
      sun.shadow.mapSize.set(1024, 1024);
      Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 10, bottom: -6 });
      scene.add(sun, sun.target);
      const rim = new THREE.DirectionalLight(0xffffff, 0.6);
      rim.position.set(6, 5, -8);
      scene.add(rim);

      const skyC = document.createElement('canvas');
      skyC.width = 4;
      skyC.height = 256;
      const skyTex = own(new THREE.CanvasTexture(skyC));
      skyTex.colorSpace = THREE.SRGBColorSpace;
      const paintSky = (th: Theme) => {
        const g = skyC.getContext('2d')!;
        const gr = g.createLinearGradient(0, 0, 0, 256);
        gr.addColorStop(0, th.sky[0]);
        gr.addColorStop(0.55, th.sky[1]);
        gr.addColorStop(1, th.sky[2]);
        g.fillStyle = gr;
        g.fillRect(0, 0, 4, 256);
        skyTex.needsUpdate = true;
      };
      const sky = new THREE.Mesh(own(new THREE.PlaneGeometry(320, 80)), own(new THREE.MeshBasicMaterial({ map: skyTex, fog: false, depthWrite: false })));
      sky.position.set(0, 20, -70);
      sky.renderOrder = -1;
      scene.add(sky);
      // stars, only at night
      const starGeo = own(new THREE.BufferGeometry());
      {
        const r = mulberry32(5);
        const a: number[] = [];
        for (let i = 0; i < 220; i++) a.push((r() - 0.5) * 300, 10 + r() * 50, -68);
        starGeo.setAttribute('position', new THREE.Float32BufferAttribute(a, 3));
      }
      const stars = new THREE.Points(starGeo, own(new THREE.PointsMaterial({ color: 0xffffff, size: 0.35, fog: false, transparent: true, opacity: 0.85 })));
      scene.add(stars);

      // the far plain under everything (snaps along in whole texture tiles so it never ends)
      const plainMat = own(new THREE.MeshStandardMaterial({ color: 0xc8955a, roughness: 1 }));
      const plain = new THREE.Mesh(own(new THREE.PlaneGeometry(420, 120)), plainMat);
      plain.rotation.x = -Math.PI / 2;
      plain.position.set(0, -1.6, -40);
      plain.receiveShadow = false;
      scene.add(plain);

      // ---------------- shared geometry + textures
      const boxGeo = own(new THREE.BoxGeometry(1, 1, 1));
      const cylGeo = own(new THREE.CylinderGeometry(0.5, 0.5, 1, 12));
      const cyl6Geo = own(new THREE.CylinderGeometry(0.5, 0.5, 1, 6));
      const coneGeo = own(new THREE.ConeGeometry(0.5, 1, 7));
      const sphGeo = own(new THREE.SphereGeometry(0.5, 14, 10));
      const rockGeo = own(new THREE.DodecahedronGeometry(0.5, 0));
      const capGeo = own(new THREE.CapsuleGeometry(0.5, 1, 3, 8));
      const helmGeo = own(new THREE.SphereGeometry(0.5, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2));
      const discGeo = own(new THREE.CircleGeometry(0.5, 20));
      const ringGeo = own(new THREE.RingGeometry(0.62, 0.8, 28));
      const bulletGeo = own(new THREE.SphereGeometry(0.07, 8, 6));
      const shellGeo = own(new THREE.SphereGeometry(0.15, 10, 8));

      const canvasTex = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = true) => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        draw(c.getContext('2d')!);
        const t = own(new THREE.CanvasTexture(c));
        if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 4;
        return t;
      };
      const glowTex = canvasTex(
        64,
        64,
        (g) => {
          const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
          gr.addColorStop(0, 'rgba(255,255,255,1)');
          gr.addColorStop(0.3, 'rgba(255,255,255,0.65)');
          gr.addColorStop(1, 'rgba(255,255,255,0)');
          g.fillStyle = gr;
          g.fillRect(0, 0, 64, 64);
        },
        false,
      );
      const glowMat = (color: number) => own(new THREE.SpriteMaterial({ map: glowTex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      const glowRed = glowMat(0xff3b2f);
      const glowOrange = glowMat(0xffa63d);
      const glowYellow = glowMat(0xfff3a3);
      const windowTex = canvasTex(64, 128, (g) => {
        g.fillStyle = '#15132b';
        g.fillRect(0, 0, 64, 128);
        const r = mulberry32(77);
        for (let y = 6; y < 124; y += 12)
          for (let x = 5; x < 60; x += 11) {
            const k = r();
            g.fillStyle = k < 0.45 ? '#fde68a' : k < 0.6 ? '#67e8f9' : k < 0.68 ? '#f0abfc' : '#26233f';
            g.fillRect(x, y, 6, 7);
          }
      });

      // per-theme materials, made the first time a theme is needed
      type TM = Record<'top' | 'face' | 'ledge' | 'post' | 'far' | 'a' | 'b' | 'leaf' | 'accent' | 'uni' | 'uniDark' | 'visor' | 'tank' | 'tankDark' | 'win' | 'snowCap', THREE.Material>;
      const tmCache: Record<number, TM> = {};
      const themeMats = (i: number): TM => {
        if (tmCache[i]) return tmCache[i];
        const th = THEMES[i];
        const topTex = canvasTex(128, 128, (g) => {
          g.fillStyle = th.top;
          g.fillRect(0, 0, 128, 128);
          const r = mulberry32(9 + i);
          for (let k = 0; k < 600; k++) {
            g.fillStyle = r() < 0.5 ? th.speck[0] : th.speck[1];
            const s = 1 + Math.floor(r() * 3);
            g.fillRect(r() * 128, r() * 128, s, s);
          }
          if (th.props === 'city') {
            g.strokeStyle = 'rgba(255,255,255,0.12)';
            g.lineWidth = 2;
            for (let k = 0; k <= 128; k += 32) {
              g.beginPath();
              g.moveTo(k, 0);
              g.lineTo(k, 128);
              g.stroke();
            }
          }
        });
        const faceTex = canvasTex(128, 128, (g) => {
          g.fillStyle = th.face;
          g.fillRect(0, 0, 128, 128);
          const r = mulberry32(31 + i);
          for (let y = 16; y < 128; y += 10 + r() * 12) {
            g.fillStyle = th.band;
            g.globalAlpha = 0.45 + r() * 0.3;
            g.fillRect(0, y, 128, 3 + r() * 5);
          }
          g.globalAlpha = 1;
          for (let k = 0; k < 160; k++) {
            g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.1)';
            g.fillRect(r() * 128, 14 + r() * 114, 3, 2);
          }
          // lip: the top colour wraps over the edge
          g.fillStyle = th.top;
          g.fillRect(0, 0, 128, 12);
          g.fillStyle = 'rgba(0,0,0,0.25)';
          g.fillRect(0, 12, 128, 3);
        });
        const std = (o: THREE.MeshStandardMaterialParameters) => own(new THREE.MeshStandardMaterial({ roughness: 0.9, ...o }));
        const leafC = { desert: 0x4d7c2f, jungle: 0x1f6b2a, snow: 0x1e4d3a, city: 0x334155 }[th.props];
        tmCache[i] = {
          top: std({ map: topTex, roughness: 1 }),
          face: std({ map: faceTex, roughness: 1 }),
          ledge: std({ color: th.ledge }),
          post: std({ color: new THREE.Color(th.ledge).multiplyScalar(0.7).getHex() }),
          far: std({ color: th.far, roughness: 1, flatShading: true }),
          a: std({ color: { desert: 0xb98b5e, jungle: 0x6b5a45, snow: 0xdfe7ef, city: 0x3a3a48 }[th.props], flatShading: true }),
          b: std({ color: { desert: 0x9b8458, jungle: 0x7c8a7a, snow: 0x9aa8b8, city: 0x52525b }[th.props], flatShading: true }),
          leaf: std({ color: leafC, flatShading: true, side: THREE.DoubleSide }),
          accent: std({ color: { desert: 0xf59e0b, jungle: 0xfacc15, snow: 0xef4444, city: 0xf472b6 }[th.props], emissive: th.props === 'city' ? 0xf472b6 : 0x000000, emissiveIntensity: 1.4 }),
          uni: std({ color: th.uni, roughness: 0.85 }),
          uniDark: std({ color: th.uniDark, roughness: 0.85 }),
          visor: std({ color: th.visor, emissive: th.visor, emissiveIntensity: 1.6, roughness: 0.3 }),
          tank: std({ color: th.tank, roughness: 0.65, metalness: 0.25 }),
          tankDark: std({ color: th.tankDark, roughness: 0.8, metalness: 0.2 }),
          win: std({ color: 0xffffff, map: windowTex, emissive: 0xffffff, emissiveMap: windowTex, emissiveIntensity: 1.1, roughness: 0.7 }),
          snowCap: std({ color: 0xf8fafc, roughness: 1 }),
        };
        return tmCache[i];
      };
      const metal = own(new THREE.MeshStandardMaterial({ color: 0x2f343c, roughness: 0.38, metalness: 0.7 }));
      const metalLight = own(new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.35, metalness: 0.75 }));
      const rubber = own(new THREE.MeshStandardMaterial({ color: 0x1c1c1f, roughness: 0.95 }));
      const skinMat = own(new THREE.MeshStandardMaterial({ color: 0xc58b62, roughness: 0.7 }));
      const red = own(new THREE.MeshStandardMaterial({ color: 0xff3b3b, emissive: 0xff2020, emissiveIntensity: 2.4 }));
      const crateMat = own(new THREE.MeshStandardMaterial({ color: 0xa16207, roughness: 0.85 }));
      const crateDark = own(new THREE.MeshStandardMaterial({ color: 0x6b3f0a, roughness: 0.9 }));
      const ropeMat = own(new THREE.MeshStandardMaterial({ color: 0xe7d3a1, roughness: 1 }));
      const beardMat = own(new THREE.MeshStandardMaterial({ color: 0x5b3a1e, roughness: 1 }));
      const rotorMat = own(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }));
      const shadowMat = own(new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }));
      const dangerMat = own(new THREE.MeshBasicMaterial({ color: 0xff2d2d, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
      const laserMat = own(new THREE.MeshBasicMaterial({ color: 0xff2d2d, transparent: true, opacity: 0.25, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
      const myBulletMat = own(new THREE.MeshBasicMaterial({ color: 0xfff3a3 }));
      const heavyBulletMat = own(new THREE.MeshBasicMaterial({ color: 0xffa94d }));
      const foeBulletMat = own(new THREE.MeshBasicMaterial({ color: 0xff5236 }));
      const shellMat = own(new THREE.MeshStandardMaterial({ color: 0x2b2b2b, emissive: 0xff4d2d, emissiveIntensity: 0.6, roughness: 0.4, metalness: 0.5 }));

      const box = (mat: THREE.Material, sx: number, sy: number, sz: number, x = 0, y = 0, z = 0) => {
        const m = new THREE.Mesh(boxGeo, mat);
        m.scale.set(sx, sy, sz);
        m.position.set(x, y, z);
        return m;
      };
      const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, sx: number, sy: number, sz: number, x = 0, y = 0, z = 0) => {
        const m = new THREE.Mesh(geo, mat);
        m.scale.set(sx, sy, sz);
        m.position.set(x, y, z);
        return m;
      };

      // ---------------- terrain: one polyline of ground heights + catwalk ledges at the back
      let TX: number[] = [];
      let TY: number[] = [];
      let ledges: Ledge[] = [];
      let trng = mulberry32(1);
      let planned = 0;
      const gY = (x: number) => {
        const n = TX.length;
        if (!n) return 0;
        if (x <= TX[0]) return TY[0];
        if (x >= TX[n - 1]) return TY[n - 1];
        let lo = 0;
        let hi = n - 1;
        while (hi - lo > 1) {
          const m = (lo + hi) >> 1;
          if (TX[m] <= x) lo = m;
          else hi = m;
        }
        return TY[lo] + (TY[hi] - TY[lo]) * ((x - TX[lo]) / (TX[hi] - TX[lo] || 1));
      };
      const inLedgeZ = (z: number) => z >= LEDGE_Z0 - 0.08 && z <= LEDGE_Z1 + 0.08;
      /** Where something at (x, y, z) stands: the ground, or a ledge it's at or above. */
      const floorAt = (x: number, y: number, z: number) => {
        let f = gY(x);
        if (inLedgeZ(z)) for (const l of ledges) if (x >= l.x0 && x <= l.x1 && y >= l.y - 0.15 && l.y > f) f = l.y;
        return f;
      };
      const planTerrain = (s: number) => {
        const start = (s - 1) * STAGE_LEN;
        const end = s * STAGE_LEN;
        const arena = end - 16;
        if (!TX.length) {
          TX.push(-40);
          TY.push(0);
        }
        let h = TY[TY.length - 1];
        const push = (x: number, y: number) => {
          if (x <= TX[TX.length - 1]) x = TX[TX.length - 1] + 0.02;
          TX.push(x);
          TY.push(y);
        };
        let x = start + (s === 1 ? 11 : 6);
        push(x, h);
        while (x < arena - 5) {
          const r = trng();
          if (r < 0.2 && h < 2.4) {
            x += 4 + trng() * 3;
            h = Math.min(3, h + 0.8 + trng() * 1.1);
            push(x, h);
          } else if (r < 0.38 && h > 0.5) {
            x += 4 + trng() * 3;
            h = Math.max(0, h - 0.8 - trng() * 1.2);
            push(x, h);
          } else if (r < 0.5 && h < 2.5) {
            // a cliff step up: needs a jump
            x += 0.03;
            h += 0.5 + trng() * 0.3;
            push(x, h);
          } else if (r < 0.62 && h > 0.9) {
            x += 0.03;
            h = Math.max(0, h - 0.6 - trng() * 0.7);
            push(x, h);
          } else {
            const len = 4.5 + trng() * 5;
            if (len > 5.5 && trng() < 0.65) {
              const lg: Ledge = { x0: x + 0.8, x1: x + len - 0.8, y: h + LEDGE_H, base: h, stage: s };
              ledges.push(lg);
              if (lg.x1 - lg.x0 > 3.2 && trng() < 0.5) ledges.push({ x0: lg.x0 + 0.8, x1: lg.x1 - 0.8, y: lg.y + LEDGE_H, base: lg.y, stage: s });
            }
            x += len;
            push(x, h);
          }
        }
        push(Math.max(x + 0.5, arena), h);
        push(end + 8, h);
        planned = s;
      };

      // ---------------- stage chunks: terrain mesh + ledges + scenery, built a stage ahead
      interface Chunk {
        group: THREE.Group;
        geos: THREE.BufferGeometry[];
      }
      const chunks = new Map<number, Chunk>();
      const buildChunk = (s: number) => {
        const ti = (s - 1) % THEMES.length;
        const th = THEMES[ti];
        const tm = themeMats(ti);
        const a = s === 1 ? -30 : (s - 1) * STAGE_LEN + 8;
        const b = s * STAGE_LEN + 8;
        const xs: number[] = [];
        for (let x = a; x <= b + 1e-6; x += 0.5) xs.push(x);
        for (const x of TX) if (x > a && x < b) xs.push(x);
        xs.sort((p, q) => p - q);
        const X = xs.filter((x, i) => i === 0 || x - xs[i - 1] > 0.004);
        const topP: number[] = [];
        const topU: number[] = [];
        const faceP: number[] = [];
        const faceU: number[] = [];
        const idx: number[] = [];
        X.forEach((x, i) => {
          const y = gY(x);
          topP.push(x, y, Z_FRONT, x, y, Z_BACK);
          topU.push(x * 0.3, Z_FRONT * 0.3, x * 0.3, Z_BACK * 0.3);
          faceP.push(x, y, Z_FRONT, x, BOTTOM, Z_FRONT);
          faceU.push(x * 0.3, 1, x * 0.3, 1 - (y - BOTTOM) * 0.25);
          if (i) {
            const k = (i - 1) * 2;
            idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
          }
        });
        const mk = (p: number[], u: number[], flip: boolean) => {
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
          g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
          g.setIndex(flip ? idx.map((_, i) => idx[i - (i % 3) + [0, 2, 1][i % 3]]) : idx);
          g.computeVertexNormals();
          return g;
        };
        const topG = mk(topP, topU, false);
        const faceG = mk(faceP, faceU, true);
        const group = new THREE.Group();
        const top = new THREE.Mesh(topG, tm.top);
        top.receiveShadow = quality.shadows;
        const face = new THREE.Mesh(faceG, tm.face);
        face.receiveShadow = quality.shadows;
        group.add(top, face);

        // catwalk ledges
        for (const l of ledges) {
          if (l.stage !== s) continue;
          const len = l.x1 - l.x0;
          const mid = (l.x0 + l.x1) / 2;
          const dz = LEDGE_Z1 - LEDGE_Z0;
          const deck = box(tm.ledge, len, 0.22, dz, mid, l.y - 0.11, LEDGE_ZM);
          deck.castShadow = quality.shadows;
          deck.receiveShadow = quality.shadows;
          const lip = box(tm.accent, len, 0.05, 0.05, mid, l.y - 0.02, LEDGE_Z1 + 0.02);
          const rail = box(tm.post, len, 0.06, 0.06, mid, l.y + 0.6, LEDGE_Z0 + 0.05);
          group.add(deck, lip, rail);
          const ph = l.y - l.base;
          for (const px of [l.x0 + 0.15, l.x1 - 0.15]) {
            group.add(box(tm.post, 0.12, ph, 0.12, px, l.base + ph / 2, LEDGE_Z0 + 0.08), box(tm.post, 0.1, ph, 0.1, px, l.base + ph / 2, LEDGE_Z1 - 0.08));
            group.add(box(tm.post, 0.06, 0.62, 0.06, px, l.y + 0.3, LEDGE_Z0 + 0.05));
          }
          // a cross brace so it reads as built
          const br = box(tm.post, 0.06, Math.hypot(len, ph) * 0.98, 0.06, mid, l.base + ph / 2, LEDGE_Z0 + 0.08);
          br.rotation.z = Math.atan2(len, ph) * (s % 2 ? 1 : -1);
          group.add(br);
        }

        // scenery on the plateau behind the lane + a far layer
        const r = mulberry32(1000 + s * 7);
        for (let x = a; x < b; x += 2 + r() * 3.2) addProp(group, th, tm, x, gY(x), -3.1 - r() * 3.8, r);
        for (let x = s === 1 ? a - 10 : a; x < b; x += 9 + r() * 9) addFar(group, th, tm, x, -28 - r() * 14, r);
        group.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh && m !== top && m !== face && m.geometry !== discGeo) m.castShadow = quality.shadows && m.position.z > -5;
        });
        scene.add(group);
        chunks.set(s, { group, geos: [topG, faceG] });
      };
      const dropChunk = (s: number) => {
        const c = chunks.get(s);
        if (!c) return;
        scene.remove(c.group);
        c.geos.forEach((g) => g.dispose());
        chunks.delete(s);
      };

      function addProp(g: THREE.Group, th: Theme, tm: TM, x: number, y: number, z: number, r: () => number) {
        const k = r();
        if (th.props === 'desert') {
          if (k < 0.4) {
            const h = 0.9 + r() * 2.2;
            const w = box(tm.a, 1.4 + r() * 2.4, h, 0.6, x, y + h / 2, z);
            w.rotation.z = (r() - 0.5) * 0.12;
            g.add(w);
          } else if (k < 0.75) {
            const lean = (r() - 0.5) * 0.3;
            const tr = mesh(cylGeo, tm.post, 0.22, 3.2, 0.22, x + lean * 1.6, y + 1.6, z);
            tr.rotation.z = lean;
            g.add(tr);
            for (let q = 0; q < 6; q++) {
              const lf = mesh(coneGeo, tm.leaf, 0.7, 1.8, 0.7, x + lean * 3.2, y + 3.2, z);
              lf.rotation.set(Math.PI / 2 - 0.5, (q / 6) * Math.PI * 2, 0, 'YXZ');
              lf.translateY(0.8);
              g.add(lf);
            }
          } else {
            for (let q = 0; q < 5; q++) g.add(mesh(capGeo, tm.b, 0.44, 0.5, 0.44, x + (q % 3) * 0.7 - 0.7 + (q >= 3 ? 0.35 : 0), y + 0.22 + (q >= 3 ? 0.38 : 0), z).rotateZ(Math.PI / 2));
          }
        } else if (th.props === 'jungle') {
          if (k < 0.55) {
            const h = 2.4 + r() * 2;
            g.add(mesh(cylGeo, tm.post, 0.26, h, 0.26, x, y + h / 2, z));
            for (let q = 0; q < 3; q++) g.add(mesh(sphGeo, tm.leaf, 1.6 - q * 0.3, 1.1 - q * 0.15, 1.5 - q * 0.3, x + (r() - 0.5) * 0.6, y + h - 0.2 + q * 0.55, z));
          } else if (k < 0.82) {
            g.add(mesh(sphGeo, tm.leaf, 1.4 + r(), 0.8, 1.1, x, y + 0.3, z));
          } else {
            const h = 1 + r() * 1.8;
            g.add(mesh(cyl6Geo, tm.b, 0.5, h, 0.5, x, y + h / 2, z), mesh(boxGeo, tm.b, 0.7, 0.2, 0.7, x, y + h + 0.1, z));
          }
        } else if (th.props === 'snow') {
          if (k < 0.6) {
            const s2 = 0.8 + r() * 0.6;
            g.add(mesh(cylGeo, tm.post, 0.18, 0.6, 0.18, x, y + 0.3, z));
            for (let q = 0; q < 3; q++) {
              g.add(mesh(coneGeo, tm.leaf, (1.5 - q * 0.38) * s2, 1.2 * s2, (1.5 - q * 0.38) * s2, x, y + (0.9 + q * 0.75) * s2, z));
              g.add(mesh(coneGeo, tm.snowCap, (0.7 - q * 0.17) * s2, 0.45 * s2, (0.7 - q * 0.17) * s2, x, y + (1.3 + q * 0.75) * s2, z));
            }
          } else if (k < 0.85) {
            g.add(mesh(rockGeo, tm.a, 1 + r(), 0.7 + r() * 0.6, 1, x, y + 0.3, z));
          } else {
            for (let q = 0; q < 4; q++) g.add(box(tm.post, 0.08, 0.8, 0.08, x + q * 0.5, y + 0.4, z));
            g.add(box(tm.post, 1.6, 0.06, 0.06, x + 0.75, y + 0.6, z));
          }
        } else {
          if (k < 0.45) {
            const h = 3 + r() * 5;
            const w = 1.6 + r() * 2;
            const bld = box(tm.win, w, h, 1.4, x, y + h / 2, z - 1.2);
            g.add(bld, box(tm.a, w + 0.1, 0.2, 1.5, x, y + h + 0.1, z - 1.2));
          } else if (k < 0.75) {
            g.add(box(metalLight, 0.08, 2.6, 0.08, x, y + 1.3, z), box(metalLight, 0.6, 0.06, 0.08, x - 0.27, y + 2.6, z));
            const bulb = box(tm.accent, 0.22, 0.08, 0.16, x - 0.55, y + 2.55, z);
            g.add(bulb);
          } else {
            g.add(box(tm.b, 1.4, 0.7, 0.3, x, y + 0.35, z), box(tm.accent, 1.42, 0.12, 0.31, x, y + 0.5, z));
          }
        }
      }
      function addFar(g: THREE.Group, th: Theme, tm: TM, x: number, z: number, r: () => number) {
        if (th.props === 'desert') g.add(mesh(cyl6Geo, tm.far, 8 + r() * 8, 6 + r() * 6, 7, x, 1.5, z));
        else if (th.props === 'jungle') g.add(mesh(sphGeo, tm.far, 14 + r() * 10, 8 + r() * 6, 8, x, -1, z));
        else if (th.props === 'snow') {
          const h = 9 + r() * 9;
          const w = 10 + r() * 8;
          g.add(mesh(coneGeo, tm.far, w, h, 6, x, h / 2 - 1.5, z), mesh(coneGeo, tm.snowCap, w * 0.36, h * 0.36, 2.3, x, h * 0.82 - 1.5, z + 0.5));
        } else {
          const h = 8 + r() * 16;
          g.add(box(tm.win, 3 + r() * 4, h, 3, x, h / 2 - 1.5, z));
        }
      }

      // ---------------- theme switching (sky, fog, lights fade across)
      const bgCol = scene.background as THREE.Color;
      const fogCol = (scene.fog as THREE.FogExp2 | null)?.color;
      const tgt = { bg: new THREE.Color(), fog: new THREE.Color(), hs: new THREE.Color(), hg: new THREE.Color(), sun: new THREE.Color(), plain: new THREE.Color(), hemiI: 0.9, sunI: 2 };
      let night = 0;
      const applyTheme = (s: number, instant: boolean) => {
        const th = themeOf(s);
        paintSky(th);
        tgt.bg.setHex(th.bg);
        tgt.fog.setHex(th.fog);
        tgt.hs.setHex(th.hemiSky);
        tgt.hg.setHex(th.hemiGround);
        tgt.sun.setHex(th.sunC);
        tgt.plain.setHex(new THREE.Color(th.top).multiplyScalar(0.85).getHex());
        tgt.hemiI = th.hemiI;
        tgt.sunI = th.sunI;
        night = th.props === 'city' ? 1 : 0;
        if (instant) {
          bgCol?.copy(tgt.bg);
          fogCol?.copy(tgt.fog);
          hemi.color.copy(tgt.hs);
          hemi.groundColor.copy(tgt.hg);
          sun.color.copy(tgt.sun);
          plainMat.color.copy(tgt.plain);
          hemi.intensity = tgt.hemiI;
          sun.intensity = tgt.sunI;
        }
      };

      // ---------------- enemies
      const buildFoe = (kind: Kind, s: number) => {
        const tm = themeMats((s - 1) % THEMES.length);
        const g = new THREE.Group();
        const parts: Record<string, THREE.Object3D> = {};
        const spin: THREE.Object3D[] = [];
        if (kind === 'soldier') {
          // legs (hip pivots) with boots
          const leg = (z: number) => {
            const p = new THREE.Group();
            p.position.set(0, 0.86, z);
            p.add(mesh(capGeo, tm.uni, 0.17, 0.42, 0.17, 0, -0.3, 0), box(rubber, 0.26, 0.14, 0.16, -0.05, -0.8, 0), box(tm.uniDark, 0.16, 0.12, 0.17, 0, -0.42, 0));
            return p;
          };
          const lL = leg(0.11);
          const lR = leg(-0.11);
          const torso = new THREE.Group();
          torso.position.y = 0.9;
          torso.add(
            mesh(capGeo, tm.uni, 0.4, 0.32, 0.32, 0, 0.32, 0),
            box(tm.uniDark, 0.34, 0.36, 0.42, -0.02, 0.36, 0), // vest
            box(tm.uniDark, 0.08, 0.08, 0.2, -0.2, 0.42, 0.08), // pouches
            box(tm.uniDark, 0.08, 0.08, 0.2, -0.2, 0.28, -0.08),
            box(rubber, 0.36, 0.07, 0.42, 0, 0.06, 0), // belt
            box(metalLight, 0.04, 0.05, 0.08, -0.19, 0.06, 0),
            box(tm.uniDark, 0.22, 0.42, 0.34, 0.24, 0.36, 0), // backpack
            mesh(cylGeo, tm.uni, 0.1, 0.34, 0.1, 0.26, 0.6, 0).rotateX(Math.PI / 2),
          );
          const head = new THREE.Group();
          head.position.y = 0.78;
          head.add(
            mesh(sphGeo, skinMat, 0.3, 0.32, 0.3, 0, 0, 0),
            mesh(helmGeo, tm.uni, 0.4, 0.36, 0.4, 0, 0.02, 0),
            mesh(cylGeo, tm.uni, 0.44, 0.03, 0.44, 0, 0.03, 0),
            box(tm.visor, 0.06, 0.07, 0.24, -0.14, 0.02, 0), // goggles
            box(tm.uniDark, 0.05, 0.08, 0.2, -0.14, -0.1, 0), // scarf/mask
          );
          torso.add(head);
          // arms holding the rifle, both on a pivot that pitches to aim
          const aimP = new THREE.Group();
          aimP.position.set(0, 0.5, 0);
          const rifle = new THREE.Group();
          rifle.position.set(-0.3, -0.06, 0.12);
          rifle.add(
            box(metal, 0.62, 0.09, 0.07, 0, 0, 0),
            box(metal, 0.22, 0.11, 0.06, 0.38, -0.02, 0), // stock
            box(metal, 0.07, 0.16, 0.05, -0.04, -0.1, 0), // mag
            mesh(cylGeo, metal, 0.035, 0.32, 0.035, -0.46, 0.015, 0).rotateZ(Math.PI / 2), // barrel
            box(metalLight, 0.12, 0.03, 0.03, -0.05, 0.07, 0), // sight
          );
          const muzzle = new THREE.Sprite(glowRed);
          muzzle.position.set(-0.66, 0.015, 0);
          muzzle.scale.setScalar(0);
          rifle.add(muzzle);
          const armF = mesh(capGeo, tm.uni, 0.12, 0.34, 0.12, -0.18, -0.06, 0.16).rotateZ(Math.PI / 2 - 0.2);
          const armB = mesh(capGeo, tm.uni, 0.12, 0.3, 0.12, -0.1, -0.1, -0.12).rotateZ(Math.PI / 2 + 0.3);
          aimP.add(rifle, armF, armB, mesh(sphGeo, skinMat, 0.1, 0.1, 0.1, -0.36, -0.08, 0.14));
          torso.add(aimP);
          g.add(lL, lR, torso);
          Object.assign(parts, { lL, lR, torso, aimP, rifle, muzzle });
        } else if (kind === 'drone') {
          const hull = mesh(sphGeo, metal, 0.7, 0.28, 0.6, 0, 0, 0);
          const cap = mesh(sphGeo, tm.tank, 0.46, 0.2, 0.42, 0.04, 0.09, 0);
          const eye = mesh(sphGeo, red, 0.14, 0.14, 0.14, -0.33, -0.02, 0);
          const eyeGlow = new THREE.Sprite(glowRed);
          eyeGlow.position.set(-0.4, -0.02, 0);
          eyeGlow.scale.setScalar(0.35);
          g.add(hull, cap, eye, eyeGlow);
          for (const [ax, az] of [
            [0.42, 0.42],
            [-0.42, 0.42],
            [0.42, -0.42],
            [-0.42, -0.42],
          ]) {
            const arm = box(metal, 0.06, 0.04, 0.64, ax / 2, 0.06, az / 2);
            arm.rotation.y = Math.atan2(ax, az);
            const motor = mesh(cylGeo, metalLight, 0.1, 0.1, 0.1, ax, 0.08, az);
            const rot = mesh(discGeo, rotorMat, 0.62, 0.62, 1, ax, 0.14, az);
            rot.rotation.x = -Math.PI / 2;
            g.add(arm, motor, rot);
            spin.push(rot);
          }
          const bomb = mesh(capGeo, tm.tankDark, 0.14, 0.14, 0.14, 0, -0.22, 0);
          const skidL = box(metal, 0.5, 0.03, 0.03, 0, -0.2, 0.16);
          const skidR = box(metal, 0.5, 0.03, 0.03, 0, -0.2, -0.16);
          g.add(bomb, skidL, skidR);
          Object.assign(parts, { bomb, eyeGlow });
        } else if (kind === 'tank' || kind === 'boss') {
          const boss = kind === 'boss';
          for (const z of [0.5, -0.5]) {
            g.add(box(rubber, 2.4, 0.44, 0.3, 0, 0.24, z));
            for (let i = 0; i < 5; i++) {
              const wh = mesh(cylGeo, metalLight, 0.3, 0.32, 0.3, -0.9 + i * 0.45, 0.22, z + Math.sign(z) * 0.02);
              wh.rotation.x = Math.PI / 2;
              g.add(wh);
              spin.push(wh);
            }
            g.add(box(tm.tankDark, 2.5, 0.1, 0.34, 0, 0.5, z)); // fender
          }
          g.add(box(tm.tank, 2.1, 0.42, 1.0, 0.05, 0.62, 0));
          const glacis = box(tm.tank, 0.55, 0.4, 1.0, -1.1, 0.6, 0);
          glacis.rotation.z = -0.6;
          g.add(glacis, box(tm.tankDark, 0.3, 0.2, 0.5, 0.95, 0.7, 0)); // engine deck
          const turret = new THREE.Group();
          turret.position.set(0.15, 0.98, 0);
          turret.add(mesh(cyl6Geo, tm.tank, 1.1, 0.42, 0.95, 0, 0, 0), box(tm.tankDark, 0.5, 0.2, 0.9, 0.55, -0.02, 0));
          const hatch = mesh(cylGeo, tm.tankDark, 0.34, 0.08, 0.34, 0.15, 0.24, 0.15);
          const cmdr = new THREE.Group();
          cmdr.position.set(0.15, 0.3, 0.15);
          cmdr.add(mesh(sphGeo, skinMat, 0.18, 0.2, 0.18, 0, 0.06, 0), mesh(helmGeo, tm.uniDark, 0.24, 0.2, 0.24, 0, 0.1, 0), box(tm.visor, 0.04, 0.04, 0.14, -0.09, 0.08, 0));
          turret.add(hatch, cmdr, box(metal, 0.03, 0.9, 0.03, 0.4, 0.55, -0.3)); // antenna
          const pivot = new THREE.Group();
          pivot.position.set(-0.45, 0.04, 0);
          const barrels = boss ? [0.16, -0.16] : [0];
          for (const bz of barrels) {
            pivot.add(mesh(cylGeo, metal, 0.13, 1.3, 0.13, -0.65, 0, bz).rotateZ(Math.PI / 2), box(metal, 0.2, 0.17, 0.17, -1.32, 0, bz));
          }
          const muzzle = new THREE.Sprite(glowOrange);
          muzzle.position.set(-1.45, 0, 0);
          muzzle.scale.setScalar(0);
          pivot.add(muzzle);
          turret.add(pivot);
          g.add(turret);
          // star decal
          g.add(box(tm.accent, 0.24, 0.24, 0.02, 0.3, 0.64, 0.51));
          Object.assign(parts, { turret, pivot, muzzle, cmdr });
          if (boss) {
            g.add(box(tm.tankDark, 2.5, 0.3, 0.06, 0, 0.45, 0.68), box(tm.tankDark, 2.5, 0.3, 0.06, 0, 0.45, -0.68), box(red, 2.5, 0.05, 0.065, 0, 0.5, 0.69));
            const mg = new THREE.Group();
            mg.position.set(-0.2, 0.34, -0.25);
            mg.add(box(metal, 0.2, 0.16, 0.16, 0, 0, 0), mesh(cylGeo, metal, 0.05, 0.5, 0.05, -0.32, 0, 0).rotateZ(Math.PI / 2));
            const mgGlow = new THREE.Sprite(glowRed);
            mgGlow.position.set(-0.6, 0, 0);
            mgGlow.scale.setScalar(0);
            mg.add(mgGlow);
            turret.add(mg);
            const lamp = mesh(sphGeo, red, 0.12, 0.12, 0.12, -1.25, 0.72, 0.42);
            const lamp2 = mesh(sphGeo, red, 0.12, 0.12, 0.12, -1.25, 0.72, -0.42);
            g.add(lamp, lamp2);
            Object.assign(parts, { mg, mgGlow });
            g.scale.setScalar(1.8);
          }
        } else if (kind === 'crate') {
          g.add(box(crateMat, 0.8, 0.8, 0.8, 0, 0.4, 0));
          for (const y of [0.08, 0.72]) g.add(box(crateDark, 0.82, 0.09, 0.82, 0, y, 0));
          const x1 = box(crateDark, 0.08, 1.05, 0.02, 0, 0.4, 0.41);
          x1.rotation.z = Math.PI / 4;
          const x2 = x1.clone();
          x2.rotation.z = -Math.PI / 4;
          g.add(x1, x2);
        } else {
          // hostage: sitting, tied to a post, waving for help
          const post = box(crateMat, 0.12, 1.4, 0.12, 0.2, 0.7, -0.15);
          const body = mesh(capGeo, ropeMat, 0.36, 0.32, 0.34, 0, 0.55, 0);
          const head = mesh(sphGeo, skinMat, 0.3, 0.32, 0.3, 0, 1.05, 0);
          const rope = box(ropeMat, 0.46, 0.08, 0.46, 0, 0.6, 0);
          rope.material = crateDark;
          const beard = box(beardMat, 0.2, 0.12, 0.16, -0.08, 0.95, 0);
          const help = new THREE.Sprite(glowYellow);
          help.position.set(0, 1.55, 0);
          help.scale.setScalar(0.35);
          g.add(post, body, head, rope, beard, help);
          Object.assign(parts, { rope, body, head, help });
        }
        g.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh && m.material !== rotorMat) m.castShadow = quality.shadows;
        });
        scene.add(g);
        return { mesh: g, parts, spin };
      };

      const pickupMats: Record<Drop, THREE.Material> = {
        heavy: own(new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xf97316, emissiveIntensity: 0.8 })),
        bombs: own(new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x16a34a, emissiveIntensity: 0.8 })),
        heart: own(new THREE.MeshStandardMaterial({ color: 0xf43f5e, emissive: 0xf43f5e, emissiveIntensity: 1.0 })),
      };
      const letter = (ch: string) => {
        const t = canvasTex(
          64,
          64,
          (g) => {
            g.font = '900 48px system-ui';
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillStyle = '#fff';
            g.fillText(ch, 32, 36);
          },
          false,
        );
        return own(new THREE.SpriteMaterial({ map: t, depthTest: false }));
      };
      const letters: Record<Drop, THREE.SpriteMaterial> = { heavy: letter('H'), bombs: letter('B'), heart: letter('♥') };

      // ---------------- you
      const me = create3DAvatar(stableAvatar);
      const body = new THREE.Group();
      me.group.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.castShadow = quality.shadows;
      });
      body.add(me.group);
      scene.add(body);
      const myShadow = new THREE.Mesh(discGeo, shadowMat);
      myShadow.rotation.x = -Math.PI / 2;
      myShadow.scale.setScalar(0.8);
      scene.add(myShadow);
      const gun = new THREE.Group();
      const muzzle = new THREE.Object3D();
      muzzle.position.set(0, -0.86, 0.04);
      gun.add(box(metal, 0.1, 0.42, 0.14, 0, -0.62, 0.04), box(metal, 0.06, 0.12, 0.16, 0, -0.55, 0.14), muzzle);
      const flashS = new THREE.Sprite(glowYellow);
      flashS.position.set(0, -0.92, 0.04);
      flashS.scale.setScalar(0);
      gun.add(flashS);
      me.rightArm.add(gun);
      const heavyBarrel = box(pickupMats.heavy, 0.14, 0.2, 0.18, 0, -0.78, 0.04);
      heavyBarrel.visible = false;
      gun.add(heavyBarrel);

      const laser = new THREE.Mesh(own(new THREE.PlaneGeometry(1, 0.22)), laserMat);
      laser.visible = false;
      scene.add(laser);

      const particles = new ParticleBursts(engine);

      // ---------------- state
      let rng = mulberry32(1);
      let book = new ScoreBook();
      let playing = false;
      const p = { x: 0, y: 0, z: 0, vy: 0, face: 1, hearts: HEARTS, inv: 0, bombs: 3, heavy: 0, cool: 0, run: 0, moving: false, fireT: 0, ground: true, stepT: 0 };
      let camX = 0;
      let camY = 0;
      let stage = 1;
      let stageHit = false;
      let spawns: Spawn[] = [];
      let bossOn = false;
      let bossDown = false;
      let clock = 0;
      let lastFoeShot = -9;
      const foes: Foe[] = [];
      const shots: Shot[] = [];
      const pickups: Pickup[] = [];
      const tmpV = new THREE.Vector3();
      const tmpD = new THREE.Vector3();
      const X_AXIS = new THREE.Vector3(1, 0, 0);

      const points = (parts: Record<string, number>, x: number, y: number, z: number, tone?: 'bonus' | 'gold' | 'jackpot') => {
        const raw = Object.values(parts).reduce((a, c) => a + c, 0);
        const a = award(raw, {});
        book.record(a, parts);
        const s = engine.toScreen(tmpV.set(x, y, z));
        popups.current?.pop(`+${a.total}`, s.x, s.y, popStyle(a.total, tone));
        pushHud({ score: book.score }, true);
      };
      const xy = (x: number, y: number, z = 0): [number, number] => {
        const s = engine.toScreen(tmpV.set(x, y, z));
        return [s.x, s.y];
      };

      const planStage = (s: number) => {
        const start = (s - 1) * STAGE_LEN;
        const out: Spawn[] = [];
        let x = start + (s === 1 ? 8 : 5);
        const drops: Drop[] = ['heavy', 'bombs', 'heart'];
        let sinceHostage = 0;
        const myLedges = ledges.filter((l) => l.stage === s);
        const used = new Set<Ledge>();
        while (x < start + STAGE_LEN - 14) {
          const r = rng();
          sinceHostage += 1;
          const lg = myLedges.find((l) => !used.has(l) && x >= l.x0 - 2 && x <= l.x1);
          if (lg && rng() < 0.7) {
            // something up on the catwalk: a sniper, or a reward for climbing
            used.add(lg);
            const k = rng();
            if (k < 0.5) out.push({ x: lg.x1 - 0.4, kind: 'soldier', n: 1, ledge: lg });
            else if (k < 0.78) out.push({ x: (lg.x0 + lg.x1) / 2, kind: 'hostage', n: 1, drop: drops[Math.floor(rng() * 3)], ledge: lg });
            else out.push({ x: (lg.x0 + lg.x1) / 2, kind: 'crate', n: 1, drop: drops[Math.floor(rng() * 2.4)], ledge: lg });
          } else if (sinceHostage >= 4 && rng() < 0.6) {
            out.push({ x, kind: 'hostage', n: 1, drop: drops[Math.floor(rng() * 3)] });
            sinceHostage = 0;
          } else if (r < 0.18) out.push({ x, kind: 'crate', n: 1, drop: drops[Math.floor(rng() * 2.4)] });
          else if (r < 0.36 && x > start + 10) out.push({ x, kind: 'drone', n: 1 + (rng() < 0.15 * s ? 1 : 0) });
          else if (r < 0.36 + Math.min(0.2, 0.06 * (s - 1)) && x > start + 14) out.push({ x, kind: 'tank', n: 1 });
          else out.push({ x, kind: 'soldier', n: 1 + Math.floor(rng() * Math.min(3, 1 + s * 0.6)) });
          x += 3.4 + rng() * 3 - Math.min(1.2, s * 0.15);
        }
        out.push({ x: start + STAGE_LEN - 2, kind: 'boss', n: 1 });
        out.sort((a, b) => a.x - b.x);
        return out;
      };

      const spawn = (kind: Kind, x: number, z: number, opts: { y?: number; drop?: Drop; perch?: Ledge } = {}) => {
        const { mesh, parts, spin } = buildFoe(kind, stage);
        const hp = { soldier: 1, drone: 2, tank: 10 + stage * 3, boss: 50 + stage * 18, crate: 2, hostage: 1 }[kind];
        const dims = { soldier: [0.5, 1.7, 0.55], drone: [0.9, 0.5, 0.9], tank: [2.4, 1.4, 1.3], boss: [4.3, 2.6, 2.3], crate: [0.8, 0.8, 0.8], hostage: [0.6, 1.2, 0.6] }[kind];
        const y = opts.y ?? (kind === 'drone' ? gY(x) + 2.9 : gY(x));
        const f: Foe = { kind, x, y, z, vx: 0, vy: 0, hp, maxHp: hp, w: dims[0], h: dims[1], d: dims[2], cool: 0.6 + rng() * 0.9, t: rng() * 10, seen: 0, aim: 0, recoil: 0, dead: false, dieT: 0, flash: 0, drop: opts.drop, perch: opts.perch ?? null, mode: 'idle', modeT: 1.2, lane: 0, burst: 0, mesh, parts, spin };
        if (kind === 'drone') {
          f.shadow = new THREE.Mesh(discGeo, shadowMat);
          f.shadow.rotation.x = -Math.PI / 2;
          scene.add(f.shadow);
        }
        mesh.position.set(x, y, z);
        foes.push(f);
        return f;
      };

      const makeMarker = (x: number, z: number) => {
        const m = new THREE.Mesh(ringGeo, dangerMat);
        m.rotation.x = -Math.PI / 2;
        m.position.set(x, floorAt(x, 99, z) + 0.04, z);
        scene.add(m);
        return m;
      };

      const fire = (x: number, y: number, z: number, vx: number, vy: number, vz: number, mine: boolean, opts: { g?: number; dmg?: number; bomb?: boolean; heavy?: boolean; shell?: boolean; marker?: THREE.Mesh } = {}) => {
        let obj: THREE.Object3D;
        if (opts.bomb || opts.shell) obj = new THREE.Mesh(shellGeo, opts.bomb ? pickupMats.bombs : shellMat);
        else {
          const grp = new THREE.Group();
          const core = new THREE.Mesh(bulletGeo, mine ? (opts.heavy ? heavyBulletMat : myBulletMat) : foeBulletMat);
          core.scale.set(mine ? 2.8 : 2.4, mine ? 1 : 1.35, mine ? 1 : 1.35);
          grp.add(core);
          if (!mine) {
            const gl = new THREE.Sprite(glowRed);
            gl.scale.setScalar(0.55);
            grp.add(gl);
          }
          tmpD.set(vx, vy, vz).normalize();
          grp.quaternion.setFromUnitVectors(X_AXIS, tmpD);
          obj = grp;
        }
        if (opts.shell && !mine) {
          const gl = new THREE.Sprite(glowOrange);
          gl.scale.setScalar(0.7);
          obj.add(gl);
        }
        obj.position.set(x, y, z);
        scene.add(obj);
        shots.push({ x, y, z, vx, vy, vz, g: opts.g ?? 0, mine, dmg: opts.dmg ?? 1, mesh: obj, life: 4, bomb: opts.bomb, shell: opts.shell, marker: opts.marker });
      };

      // fairness: a cap on enemy shots in the air and a short gap between any two
      const foeShotCount = () => {
        let n = 0;
        for (const s of shots) if (!s.mine) n++;
        return n;
      };
      const canFire = () => playing && foeShotCount() < Math.min(8, 3 + stage) && clock - lastFoeShot > 0.3;
      const shotFired = () => (lastFoeShot = clock);

      const removeShot = (s: Shot) => {
        scene.remove(s.mesh);
        if (s.marker) scene.remove(s.marker);
      };
      const removeFoe = (f: Foe) => {
        scene.remove(f.mesh);
        if (f.shadow) scene.remove(f.shadow);
      };

      const dropPickup = (kind: Drop, x: number, y: number, z: number) => {
        const g = new THREE.Group();
        const b = new THREE.Mesh(boxGeo, pickupMats[kind]);
        b.scale.setScalar(0.42);
        const s = new THREE.Sprite(letters[kind]);
        s.scale.setScalar(0.4);
        s.position.z = 0.25;
        const gl = new THREE.Sprite(kind === 'heart' ? glowRed : kind === 'heavy' ? glowOrange : glowYellow);
        gl.scale.setScalar(0.9);
        g.add(gl, b, s);
        g.position.set(x, y, z);
        scene.add(g);
        pickups.push({ kind, x, y, z, vy: 4, mesh: g, t: 0 });
      };

      const explode = (x: number, y: number, z: number, big: boolean) => {
        particles.emit(tmpV.set(x, y, z + 0.2), 0xffa23a, { count: big ? 50 : 24, speed: big ? 6 : 4, life: big ? 0.9 : 0.6, gravity: 3 });
        particles.emit(tmpV.set(x, y, z + 0.2), 0xfff3a3, { count: big ? 16 : 8, speed: big ? 8 : 5, life: 0.25, gravity: 0 });
        particles.emit(tmpV.set(x, y, z), 0x3f3f46, { count: big ? 20 : 8, speed: 2, life: 1.1, gravity: -1 });
        sound.playExplosion(big);
        feel.kick(big ? 0.7 : 0.35);
      };

      const killFoe = (f: Foe) => {
        if (f.dead) return;
        f.dead = true;
        f.dieT = 0;
        if (f.kind === 'crate') {
          explode(f.x, f.y + 0.5, f.z, false);
          if (f.drop) dropPickup(f.drop === 'heart' && p.hearts >= HEARTS ? 'bombs' : f.drop, f.x, f.y + 0.6, f.z);
          return;
        }
        const parts: Record<string, number> = { Enemies: 1 };
        if (f.kind === 'tank') parts.Tanks = 5;
        if (f.kind === 'boss') parts.Bosses = 10;
        points(parts, f.x, f.y + f.h + 0.4, f.z, f.kind === 'boss' ? 'jackpot' : f.kind === 'tank' ? 'gold' : undefined);
        if (f.kind === 'tank' || f.kind === 'boss' || f.kind === 'drone') explode(f.x, f.y + f.h * 0.5, f.z, f.kind !== 'drone');
        else {
          particles.emit(tmpV.set(f.x, f.y + 1.1, f.z + 0.2), 0x9f1239, { count: 10, speed: 2.5, life: 0.4, gravity: 6 });
          sound.playPunch(false);
          f.vx = p.face * 3;
          f.vy = 4;
          (f.parts.muzzle as THREE.Sprite).scale.setScalar(0);
        }
        if (f.kind === 'boss') {
          bossDown = true;
          laser.visible = false;
          // finish off its shots so the win is clean
          for (const s of shots) if (!s.mine) s.life = 0;
          for (let i = 1; i <= 3; i++) setTimeout(() => playing && explode(f.x + (Math.random() - 0.5) * 3, f.y + 1 + Math.random() * 2, f.z, true), i * 220);
          popups.current?.banner(`STAGE ${stage} CLEAR!`, '#86efac');
          sound.playWin();
          haptic('big');
          engine.flash(0.6);
          if (!stageHit) {
            setTimeout(() => {
              if (!playing) return;
              points({ 'Clean stages': 3 }, p.x, p.y + 2.6, p.z, 'bonus');
              popups.current?.banner('NO HITS TAKEN +3', '#fde047');
            }, 900);
          }
          setTimeout(() => {
            if (!playing) return;
            stage += 1;
            stageHit = false;
            bossOn = false;
            bossDown = false;
            if (planned < stage + 1) {
              planTerrain(stage + 1);
              buildChunk(stage + 1);
            }
            dropChunk(stage - 2);
            ledges = ledges.filter((l) => l.stage >= stage - 1);
            spawns = planStage(stage);
            applyTheme(stage, false);
            pushHud({ stage, boss: -1 }, true);
            popups.current?.banner(`STAGE ${stage} · ${themeOf(stage).name} · GO!`, '#fde047');
          }, 2200);
        }
      };

      const freeHostage = (f: Foe) => {
        if (f.freed) return;
        f.freed = true;
        f.t = 0;
        f.perch = null;
        points({ 'Hostages freed': 3 }, f.x, f.y + 1.8, f.z, 'gold');
        popups.current?.pop('THANK YOU!', ...xy(f.x, f.y + 2.3, f.z), { color: '#fde68a', size: 'sm' });
        sound.playPowerup();
        haptic('score');
        f.parts.help.visible = false;
        if (f.drop) dropPickup(f.drop === 'heart' && p.hearts >= HEARTS ? 'heavy' : f.drop, f.x - 0.4, f.y + 1.0, f.z);
      };

      const hurt = () => {
        if (p.inv > 0 || !playing) return;
        p.hearts -= 1;
        p.inv = 1.8;
        stageHit = true;
        p.vy = Math.max(p.vy, 5);
        sound.playPunch(true);
        haptic('fail');
        feel.kick(0.5);
        engine.flash(0.3);
        particles.emit(tmpV.set(p.x, p.y + 1.1, p.z + 0.3), 0xf43f5e, { count: 16, speed: 3, life: 0.4, gravity: 5 });
        // clear the enemy fire around you, so one mistake never chains into another
        for (const s of shots) if (!s.mine && Math.abs(s.x - p.x) < 3.2) s.life = 0;
        pushHud({ hearts: p.hearts }, true);
        if (p.hearts <= 0) {
          playing = false;
          laser.visible = false;
          sound.playLose();
          popups.current?.banner(`DOWN IN STAGE ${stage}`, '#f87171');
          setPhase('over');
          setTimeout(() => onFinishRef.current(book.score, { maxCombo: stage, breakdown: book.breakdown() }), 1600);
        }
      };

      const clearAll = () => {
        for (const f of foes) removeFoe(f);
        foes.length = 0;
        for (const s of shots) removeShot(s);
        shots.length = 0;
        for (const k of pickups) scene.remove(k.mesh);
        pickups.length = 0;
        for (const k of [...chunks.keys()]) dropChunk(k);
      };

      const reset = () => {
        const sd = seedRef.current ?? randomSeed();
        rng = mulberry32(sd);
        trng = mulberry32((sd ^ 0x5bd1e995) >>> 0);
        book = new ScoreBook();
        clearAll();
        particles.clear();
        TX = [];
        TY = [];
        ledges = [];
        planned = 0;
        planTerrain(1);
        planTerrain(2);
        buildChunk(1);
        buildChunk(2);
        Object.assign(p, { x: 0, y: 0, z: 0, vy: 0, face: 1, hearts: HEARTS, inv: 0, bombs: 3, heavy: 0, cool: 0, run: 0, moving: false, fireT: 0, ground: true, stepT: 0 });
        camX = halfW * 0.45;
        camY = 0;
        stage = 1;
        stageHit = false;
        bossOn = false;
        bossDown = false;
        clock = 0;
        lastFoeShot = -9;
        laser.visible = false;
        spawns = planStage(1);
        applyTheme(1, true);
        input.current = { sx: 0, sz: 0, fire: false, jump: false, bomb: false };
        pushHud({ hearts: HEARTS, bombs: 3, heavy: 0, stage: 1, boss: -1 }, true);
      };

      // ---------------- keyboard + gamepad
      const keys = new Set<string>();
      const onKeyDown = (e: KeyboardEvent) => {
        const k = e.key.toLowerCase();
        if (!['a', 'd', 'w', 's', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' ', 'j', 'k', 'l'].includes(k)) return;
        e.preventDefault();
        if (e.repeat) return;
        keys.add(k);
        if (k === ' ' || k === 'l') input.current.jump = true;
        if (k === 'k') input.current.bomb = true;
      };
      const onKeyUp = (e: KeyboardEvent) => keys.delete(e.key.toLowerCase());
      const onBlur = () => keys.clear();
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      window.addEventListener('blur', onBlur);
      const padPrev: boolean[] = [];
      const pad = { x: 0, z: 0, fire: false };
      const pollPad = () => {
        pad.x = 0;
        pad.z = 0;
        pad.fire = false;
        const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : null;
        const gp = pads && Array.from(pads).find((g) => g && g.connected);
        if (!gp) return;
        const b = (i: number) => !!gp.buttons[i]?.pressed;
        const ax = gp.axes[0] ?? 0;
        const ay = gp.axes[1] ?? 0;
        pad.x = b(14) ? -1 : b(15) ? 1 : Math.abs(ax) > 0.35 ? Math.sign(ax) : 0;
        pad.z = b(12) ? -1 : b(13) ? 1 : Math.abs(ay) > 0.3 ? ay : 0;
        pad.fire = b(2) || b(7) || b(3);
        const edge = (i: number) => b(i) && !padPrev[i];
        if (edge(0)) input.current.jump = true;
        if (edge(1) || edge(5)) input.current.bomb = true;
        for (let i = 0; i < 16; i++) padPrev[i] = b(i);
      };

      reset();

      api.current.start = () => {
        reset();
        playing = true;
        sound.startMusic(0.25);
        // test hook: start deeper in the war (theme checks)
        const skip = process.env.NEXT_PUBLIC_RA_TEST_AUTH === '1' ? Number(localStorage.getItem('ra.gun.stage') || 1) : 1;
        if (skip > 1) {
          for (let s = 3; s <= skip + 1; s++) planTerrain(s);
          for (const k of [...chunks.keys()]) dropChunk(k);
          stage = skip;
          buildChunk(skip - 1);
          buildChunk(skip);
          buildChunk(skip + 1);
          spawns = planStage(skip);
          p.x = (skip - 1) * STAGE_LEN + 2;
          p.y = gY(p.x);
          camX = p.x + halfW * 0.45;
          camY = p.y;
          applyTheme(skip, true);
          pushHud({ stage: skip }, true);
        }
        popups.current?.banner(`STAGE ${stage} · ${themeOf(stage).name} · GO!`, '#fde047');
        pushHud({ score: 0 }, true);
      };

      /** The nearest live target ahead, for the gun's bit of auto-aim (height and depth). */
      const aimTarget = () => {
        let best: Foe | null = null;
        let bd = 1e9;
        for (const f of foes) {
          if (f.dead || f.kind === 'hostage') continue;
          const dx = (f.x - p.x) * p.face;
          if (dx < 0.3 || dx > halfW * 1.5) continue;
          const sc = dx + Math.abs(f.y - p.y) * 0.4 + Math.abs(f.z - p.z) * 0.3;
          if (sc < bd) {
            bd = sc;
            best = f;
          }
        }
        return best;
      };

      engine.addUpdate((rawDt, t) => {
        const dt = Math.min(rawDt, 1 / 30);
        clock += dt;
        const inp = input.current;
        pollPad();
        const kx = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
        const kz = (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('arrowup') ? 1 : 0);
        const move = THREE.MathUtils.clamp(inp.sx + kx + pad.x, -1, 1);
        const step = THREE.MathUtils.clamp(inp.sz + kz + pad.z, -1, 1);
        const firing = inp.fire || keys.has('j') || pad.fire;
        if (process.env.NEXT_PUBLIC_RA_TEST_AUTH === '1') (window as unknown as Record<string, unknown>).__gr = { firing, keys: [...keys], shots: shots.length, foes: foes.map((f) => [f.kind, +f.x.toFixed(1), +f.z.toFixed(1), f.hp]), p: [+p.x.toFixed(1), +p.y.toFixed(1), +p.z.toFixed(1)], cool: p.cool, playing };

        // ---- you
        const prevY = p.y;
        if (playing) {
          p.moving = move !== 0;
          if (move) p.face = Math.sign(move);
          const nx = p.x + move * RUN_V * dt;
          // cliffs higher than a small step block you until you jump
          if (gY(nx) <= p.y + 0.32) p.x = nx;
          p.z = THREE.MathUtils.clamp(p.z + step * STEP_V * dt, Z_MIN, Z_MAX);
          p.stepT = step;
          if (inp.jump && p.ground) {
            p.vy = JUMP_V;
            p.ground = false;
            sound.playJump();
          }
          if (inp.bomb && p.bombs > 0) {
            p.bombs -= 1;
            const tg = aimTarget();
            const vz = tg ? THREE.MathUtils.clamp((tg.z - p.z) / 0.9, -2, 2) : 0;
            fire(p.x + p.face * 0.3, p.y + 1.5, p.z, p.face * 6.5, 6, vz, true, { g: 1, bomb: true, dmg: 5 });
            sound.playSwish();
            pushHud({ bombs: p.bombs }, true);
          }
          p.cool -= dt;
          if (firing && p.cool <= 0) {
            const heavy = p.heavy > 0;
            p.cool = heavy ? 0.075 : 0.17;
            muzzle.getWorldPosition(tmpV);
            const mx = p.x + p.face * 0.55;
            const my = Math.max(p.y + 0.8, tmpV.y);
            let ang = 0;
            let vz = 0;
            const tg = aimTarget();
            if (tg) {
              const ty = tg.y + tg.h * 0.5;
              const dist = Math.max(0.5, Math.abs(tg.x - mx));
              ang = THREE.MathUtils.clamp(Math.atan2(ty - my, dist), -0.6, 0.95);
              vz = THREE.MathUtils.clamp(((tg.z - p.z) * BULLET_V) / dist, -8, 8);
            }
            ang += heavy ? (Math.random() - 0.5) * 0.06 : 0;
            fire(mx, my, p.z, Math.cos(ang) * BULLET_V * p.face, Math.sin(ang) * BULLET_V, vz, true, { dmg: heavy ? 2 : 1, heavy });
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
        {
          const fl = floorAt(p.x, prevY, p.z);
          const wasGround = p.ground;
          if (p.y <= fl && (p.vy <= 0 || prevY >= fl - 0.34)) {
            if (!wasGround && p.vy < -6) particles.emit(tmpV.set(p.x, fl + 0.05, p.z), 0xd6c3a0, { count: 6, speed: 1.4, life: 0.35, gravity: 2 });
            p.y = fl;
            p.vy = 0;
            p.ground = true;
          } else if (wasGround && p.vy <= 0 && p.y > fl && p.y - fl < 0.3) {
            // stay glued going down ramps
            p.y = fl;
            p.vy = 0;
            p.ground = true;
          } else p.ground = false;
        }
        if (p.y < BOTTOM + 2) {
          p.y = gY(p.x);
          p.vy = 0;
        }
        p.inv = Math.max(0, p.inv - dt);
        p.fireT = Math.max(0, p.fireT - dt);
        // can't go back off screen, can't run past a boss fight
        const stageEnd = stage * STAGE_LEN;
        const leftWall = camX - halfW + 0.4;
        const rightWall = bossOn ? stageEnd - 1 : camX + halfW - 0.4;
        // tanks and crates are solid (if you're in their lane)
        for (const f of foes) {
          if (f.dead || (f.kind !== 'tank' && f.kind !== 'boss' && f.kind !== 'crate')) continue;
          if (Math.abs(p.z - f.z) > f.d / 2 + 0.2) continue;
          const half = f.w / 2 + 0.25;
          if (Math.abs(p.x - f.x) < half && p.y < f.y + f.h * 0.8) p.x = f.x + Math.sign(p.x - f.x || -1) * half;
        }
        p.x = THREE.MathUtils.clamp(p.x, leftWall, rightWall);
        // camera follows forward only (locks for the boss) and rides the terrain up and down
        const want = bossOn ? stageEnd - halfW + 3.6 : p.x + halfW * 0.35;
        camX = Math.max(camX, camX + (want - camX) * Math.min(1, dt * 4));
        const wantY = Math.max(gY(camX) * 0.55 + gY(p.x) * 0.45, p.y * 0.75 + gY(p.x) * 0.25 - 0.2);
        camY += (wantY - camY) * Math.min(1, dt * 2.6);
        if (!bossOn && p.x > stageEnd - halfW - 2 && !bossDown) {
          bossOn = true;
          popups.current?.banner('BOSS TANK!', '#f87171');
          sound.playBuzzer();
        }

        // ---- spawning as the screen reaches each spot
        while (spawns.length && spawns[0].x < camX + halfW + 1) {
          const s = spawns.shift()!;
          const edge = camX + halfW + 0.8;
          const lane = () => Z_MIN + 0.2 + rng() * (Z_MAX - Z_MIN - 0.4);
          if (s.ledge) {
            const l = s.ledge;
            const x = THREE.MathUtils.clamp(s.x, l.x0 + 0.4, l.x1 - 0.4);
            spawn(s.kind, x, LEDGE_ZM, { y: l.y, drop: s.drop, perch: l });
          } else if (s.kind === 'soldier') for (let i = 0; i < s.n; i++) spawn('soldier', edge + i * 0.9, lane());
          else if (s.kind === 'drone') for (let i = 0; i < s.n; i++) spawn('drone', edge + i * 1.4, lane());
          else if (s.kind === 'tank') spawn('tank', edge + 1.2, THREE.MathUtils.clamp(lane(), -0.8, 0.6));
          else if (s.kind === 'boss') {
            const b = spawn('boss', stageEnd + 1.3, -0.1);
            pushHud({ boss: b.hp }, true);
          } else spawn(s.kind, Math.max(s.x, edge - 0.3), lane(), { drop: s.drop });
        }

        // ---- enemies
        const onScreen = (f: Foe) => f.x < camX + halfW - 0.1 && f.x > camX - halfW - 1;
        const lvl = stage - 1;
        for (const f of foes) {
          f.t += dt;
          f.flash = Math.max(0, f.flash - dt * 6);
          f.recoil = Math.max(0, f.recoil - dt * 6);
          if (onScreen(f)) f.seen += dt;
          if (f.dead) {
            f.dieT += dt;
            if (f.kind === 'soldier') {
              f.x += f.vx * dt;
              f.vy -= GRAV * dt;
              f.y = Math.max(floorAt(f.x, f.y, f.z), f.y + f.vy * dt);
              f.mesh.rotation.z = Math.min(Math.PI / 2, f.dieT * 6) * Math.sign(f.vx || 1) * (f.mesh.rotation.y ? 1 : -1);
            } else if (f.kind === 'drone') {
              f.vy -= GRAV * dt;
              f.y = Math.max(gY(f.x), f.y + f.vy * dt);
              f.mesh.rotation.z += dt * 8;
              if (f.shadow) f.shadow.visible = false;
            } else f.mesh.scale.multiplyScalar(1 - dt * 3);
            f.mesh.position.set(f.x, f.y, f.z);
            continue;
          }
          const dx = p.x - f.x;
          const d = Math.abs(dx);
          // shared aimed shot: a straight line to where you are now (move and it misses)
          const aimShot = (ox: number, oy: number, oz: number, speed: number) => {
            tmpD.set(p.x - ox, p.y + 1.0 - oy, p.z - oz);
            const len = tmpD.length() || 1;
            tmpD.multiplyScalar(speed / len);
            fire(ox, oy, oz, tmpD.x, tmpD.y, tmpD.z, false);
            shotFired();
          };
          if (f.kind === 'soldier') {
            if (f.perch) {
              f.vx = 0;
              f.y = f.perch.y;
            } else {
              const stopAt = Math.min(5.5, halfW * 1.05) - (f.t % 7 > 5 ? 2 : 0);
              f.vx = d > stopAt && f.aim <= 0 ? Math.sign(dx) * (1.4 + lvl * 0.15) : 0;
              const nx = f.x + f.vx * dt;
              if (gY(nx) <= f.y + 0.9) f.x = nx;
              const fl = gY(f.x);
              f.y += (fl - f.y) * Math.min(1, dt * 12);
            }
            f.mesh.rotation.y = dx < 0 ? 0 : Math.PI;
            const sw = f.vx ? Math.sin(f.t * 10) * 0.6 : 0;
            f.parts.lL.rotation.z = sw;
            f.parts.lR.rotation.z = -sw;
            f.parts.torso.position.y = 0.9 + (f.vx ? Math.abs(Math.sin(f.t * 10)) * 0.04 : 0);
            // rifle pitches to you
            const elev = Math.atan2(p.y + 1.0 - (f.y + 1.36), Math.max(0.5, d));
            const aimP = f.parts.aimP;
            aimP.rotation.z += (-elev - aimP.rotation.z) * Math.min(1, dt * 8);
            f.parts.rifle.position.x = -0.3 + f.recoil * 0.08;
            f.cool -= dt;
            const muzzleS = f.parts.muzzle as THREE.Sprite;
            if (f.aim > 0) {
              // telegraph: the muzzle glows for a beat before the shot
              f.aim -= dt;
              muzzleS.scale.setScalar(0.25 + (1 - f.aim / 0.5) * 0.45 + Math.sin(f.t * 40) * 0.04);
              if (f.aim <= 0) {
                muzzleS.scale.setScalar(0);
                if (canFire()) {
                  const sgn = Math.sign(dx) || 1;
                  aimShot(f.x + sgn * 0.75, f.y + 1.36, f.z, Math.min(6.8, 4.6 + lvl * 0.3));
                  f.recoil = 1;
                  sound.playShot(false);
                }
                f.cool = Math.max(1.0, 2.2 - lvl * 0.18) * (0.7 + rng() * 0.6);
              }
            } else if (playing && onScreen(f) && f.seen > 0.9 && f.cool <= 0 && d < halfW * 1.6) {
              if (canFire()) f.aim = 0.5;
              else f.cool = 0.3;
            }
            if (d < 0.45 && Math.abs(p.z - f.z) < 0.45 && Math.abs(p.y - f.y) < 1.2) hurt();
          } else if (f.kind === 'drone') {
            const tx = p.x + Math.sin(f.t * 0.8) * 1.5;
            const sp = 1.6 + lvl * 0.2;
            if (f.aim <= 0) {
              f.x += THREE.MathUtils.clamp(tx - f.x, -1, 1) * sp * dt;
              f.z += THREE.MathUtils.clamp(p.z - f.z, -1, 1) * 0.8 * dt;
            }
            const fl = Math.max(gY(f.x), floorAt(f.x, f.y - 2.9, f.z));
            f.y += (fl + 2.9 + Math.sin(f.t * 2) * 0.25 - f.y) * Math.min(1, dt * 3);
            f.mesh.rotation.z = THREE.MathUtils.clamp(-(tx - f.x) * 0.15, -0.25, 0.25);
            for (const r of f.spin) r.rotation.z = f.t * 40;
            f.cool -= dt;
            if (f.shadow) {
              const sy = floorAt(f.x, f.y - 0.5, f.z);
              f.shadow.position.set(f.x, sy + 0.03, f.z);
              const warn = f.aim > 0 ? 1 - f.aim / 0.55 : 0;
              f.shadow.scale.setScalar(0.7 + warn * 0.5);
              f.shadow.material = warn > 0 ? dangerMat : shadowMat;
            }
            f.parts.bomb.visible = f.cool < 0.6 || f.aim > 0;
            if (f.aim > 0) {
              f.aim -= dt;
              if (f.aim <= 0) {
                if (canFire()) {
                  fire(f.x, f.y - 0.3, f.z, 0, -0.5, 0, false, { g: 0.45, shell: true });
                  shotFired();
                }
                f.cool = Math.max(1.1, 2.1 - lvl * 0.15);
              }
            } else if (playing && onScreen(f) && f.seen > 0.9 && f.cool <= 0 && d < 1.3 && Math.abs(p.z - f.z) < 0.9) {
              if (canFire()) f.aim = 0.55;
              else f.cool = 0.3;
            }
          } else if (f.kind === 'tank' || f.kind === 'boss') {
            const boss = f.kind === 'boss';
            const stopAt = boss ? 0 : Math.min(6, halfW * 1.1);
            if (!boss && d > stopAt && f.aim <= 0) {
              const nx = f.x - (0.7 + lvl * 0.08) * dt;
              if (gY(nx) <= f.y + 0.9) f.x = nx;
              for (const w of f.spin) w.rotation.y += dt * 3;
            }
            if (boss) f.x = stageEnd + 1.3 + Math.sin(f.t * 0.6) * 0.5;
            const fl = gY(f.x);
            f.y += (fl - f.y) * Math.min(1, dt * 10);
            const slope = (gY(f.x + 0.6) - gY(f.x - 0.6)) / 1.2;
            f.mesh.rotation.z += (Math.atan(THREE.MathUtils.clamp(slope, -0.6, 0.6)) - f.mesh.rotation.z) * Math.min(1, dt * 6);
            const sc = boss ? 1.8 : 1;
            const elev = THREE.MathUtils.clamp(0.25 + d * 0.03, 0.2, 0.5);
            f.parts.pivot.rotation.z += (-elev - f.parts.pivot.rotation.z) * Math.min(1, dt * 4);
            (f.parts.cmdr as THREE.Group).position.y = 0.3 + Math.sin(f.t * 0.7) * 0.05;
            if (f.hp < f.maxHp * 0.4 && Math.random() < dt * 8) particles.emit(tmpV.set(f.x + 0.4 * sc, f.y + 1.2 * sc, f.z), 0x3f3f46, { count: 2, speed: 0.8, life: 1.0, gravity: -2 });
            const muzzleS = f.parts.muzzle as THREE.Sprite;
            f.cool -= dt;
            const lob = (tx: number, tz: number) => {
              const sx = f.x - (boss ? 2.6 : 1.4);
              const sy = f.y + (boss ? 2.1 : 1.15);
              const T = boss ? 1.25 : 1.15;
              const ty = floorAt(tx, 99, tz);
              const g = GRAV * 0.45;
              fire(sx, sy, f.z, (tx - sx) / T, (ty - sy + 0.5 * g * T * T) / T, (tz - f.z) / T, false, { g: 0.45, shell: true, marker: makeMarker(tx, tz) });
              shotFired();
            };
            if (!boss) {
              if (f.aim > 0) {
                f.aim -= dt;
                muzzleS.scale.setScalar((1 - f.aim / 0.6) * 0.9 + Math.sin(f.t * 30) * 0.06);
                if (f.aim <= 0) {
                  muzzleS.scale.setScalar(0);
                  if (canFire()) {
                    lob(p.x, p.z);
                    sound.playThunk(0.6);
                    f.mesh.position.x += 0.1;
                  }
                  f.cool = Math.max(1.8, 3.0 - lvl * 0.2);
                }
              } else if (playing && onScreen(f) && f.seen > 0.9 && f.cool <= 0) {
                if (canFire()) f.aim = 0.6;
                else f.cool = 0.3;
              }
            } else if (playing && bossOn && f.seen > 0.6) {
              // boss patterns, every one telegraphed: LOB shells at marked rings, SWEEP a laser-marked lane
              f.modeT -= dt;
              const mgG = f.parts.mgGlow as THREE.Sprite;
              if (f.mode === 'idle' && f.modeT <= 0) {
                f.mode = f.burst++ % 2 === 0 ? 'lobAim' : 'sweepAim';
                f.modeT = f.mode === 'lobAim' ? 0.6 : 0.85;
                f.lane = p.z;
              } else if (f.mode === 'lobAim') {
                muzzleS.scale.setScalar((1 - f.modeT / 0.6) * 1.0);
                if (f.modeT <= 0) {
                  muzzleS.scale.setScalar(0);
                  const n = Math.min(3, 1 + Math.floor((stage + 1) / 2));
                  const offs = n === 1 ? [0] : n === 2 ? [-0.9, 0.9] : [-1.8, 0, 1.8];
                  offs.forEach((o, i) => setTimeout(() => playing && !f.dead && lob(THREE.MathUtils.clamp(p.x + o, camX - halfW + 0.5, stageEnd - 1.5), THREE.MathUtils.clamp(p.z + (i % 2 ? 0.5 : -0.3), Z_MIN, Z_MAX)), i * 160));
                  sound.playThunk(0.5);
                  f.mode = 'idle';
                  f.modeT = Math.max(1.1, 2.2 - lvl * 0.15);
                }
              } else if (f.mode === 'sweepAim') {
                // the lane it will rake glows red: step out of it or jump
                const x0 = camX - halfW - 1;
                const x1 = f.x - 2.4;
                laser.visible = true;
                laser.position.set((x0 + x1) / 2, gY(p.x) + 1.0, f.lane);
                laser.scale.set(x1 - x0, 1 + Math.sin(clock * 30) * 0.15, 1);
                laserMat.opacity = 0.18 + (1 - f.modeT / 0.85) * 0.35;
                mgG.scale.setScalar((1 - f.modeT / 0.85) * 0.6);
                if (f.modeT <= 0) {
                  f.mode = 'sweep';
                  f.modeT = 0;
                  f.aim = 6;
                }
              } else if (f.mode === 'sweep') {
                if (f.modeT <= 0 && f.aim > 0) {
                  f.aim -= 1;
                  f.modeT = 0.11;
                  fire(f.x - 2.4, gY(p.x) + 1.0, f.lane, -8, 0, 0, false);
                  shotFired();
                  sound.playShot(false);
                }
                if (f.aim <= 0) {
                  laser.visible = false;
                  mgG.scale.setScalar(0);
                  f.mode = 'idle';
                  f.modeT = Math.max(1.0, 2.0 - lvl * 0.15);
                }
              }
            }
            if (boss) pushHud({ boss: f.hp });
          } else if (f.kind === 'hostage') {
            if (!f.freed && d < 0.6 && Math.abs(p.z - f.z) < 0.7 && Math.abs(p.y - f.y) < 1) freeHostage(f);
            if (f.freed) {
              // jumps, salutes, runs off left
              f.parts.rope.visible = false;
              if (f.t > 0.6) f.x -= 4 * dt;
              const fl = floorAt(f.x, f.y, f.z);
              f.vy -= GRAV * dt;
              f.y = Math.max(fl, f.y + f.vy * dt);
              if (f.y <= fl) f.vy = f.t < 0.6 ? 3 : 2;
              if (f.x < camX - halfW - 1) f.dead = true;
            } else {
              f.parts.body.rotation.z = Math.sin(f.t * 3) * 0.08;
              f.parts.help.scale.setScalar(0.3 + Math.abs(Math.sin(f.t * 4)) * 0.15);
            }
          } else if (f.kind === 'crate' && !f.perch) f.y = gY(f.x);
          f.mesh.position.set(f.x, f.y, f.z);
          if (f.flash > 0) {
            f.mesh.position.x += (Math.random() - 0.5) * 0.06 * f.flash;
            const k = (f.kind === 'boss' ? 1.8 : 1) * (1 + f.flash * 0.05);
            f.mesh.scale.setScalar(k);
          }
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
          if (s.g) s.vy -= GRAV * s.g * dt;
          s.x += s.vx * dt;
          s.y += s.vy * dt;
          s.z += s.vz * dt;
          s.mesh.position.set(s.x, s.y, s.z);
          if (s.marker) s.marker.scale.setScalar(0.85 + Math.sin(clock * 18) * 0.15);
          if (s.bomb || s.shell) s.mesh.rotation.z += dt * 6;
          const fl = floorAt(s.x, s.y + 0.2, s.z);
          if (s.mine) {
            if (s.bomb) {
              if (s.y <= fl + 0.12) {
                s.life = 0;
                explode(s.x, fl + 0.3, s.z, true);
                for (const f of foes) if (!f.dead && f.kind !== 'hostage' && Math.abs(f.x - s.x) < 1.8 + f.w / 2 && Math.abs(f.z - s.z) < 1.5 + f.d / 2 && Math.abs(f.y - fl) < 2.4) damage(f, s.dmg, s);
              }
              continue;
            }
            // swept along this frame's path, so fast bullets never skip through a thin target
            const px = s.x - s.vx * dt;
            const lo = Math.min(px, s.x);
            const hi = Math.max(px, s.x);
            for (const f of foes) {
              if (f.dead || (f.kind === 'hostage' && f.freed)) continue;
              if (lo < f.x + f.w / 2 && hi > f.x - f.w / 2 && s.y > f.y - 0.1 && s.y < f.y + f.h && Math.abs(s.z - f.z) < f.d / 2 + 0.3) {
                s.life = 0;
                if (f.kind === 'hostage') freeHostage(f);
                else damage(f, s.dmg, s);
                break;
              }
            }
          } else if (Math.min(s.x - s.vx * dt, s.x) < p.x + 0.3 && Math.max(s.x - s.vx * dt, s.x) > p.x - 0.3 && s.y > p.y + 0.15 && s.y < p.y + 1.5 && Math.abs(s.z - p.z) < 0.32 && !s.shell) {
            s.life = 0;
            hurt();
          } else if (s.shell && s.y <= fl + 0.1) {
            s.life = 0;
            explode(s.x, fl + 0.2, s.z, false);
            if (Math.abs(s.x - p.x) < 0.85 && Math.abs(s.z - p.z) < 0.75 && p.y - fl < 0.7 && p.y >= fl - 0.5) hurt();
          }
          // bullets stop at the ground / cliffs
          if (s.life > 0 && !s.bomb && !s.shell && s.y < gY(s.x) + 0.02) {
            s.life = 0;
            particles.emit(tmpV.set(s.x, gY(s.x) + 0.05, s.z), 0xd6c3a0, { count: 4, speed: 1.5, life: 0.25, gravity: 3 });
          }
          if (s.x < camX - halfW - 2 || s.x > camX + halfW + 3 || s.y < BOTTOM) s.life = 0;
        }
        for (let i = shots.length - 1; i >= 0; i--)
          if (shots[i].life <= 0) {
            removeShot(shots[i]);
            shots.splice(i, 1);
          }

        // ---- pickups
        for (let i = pickups.length - 1; i >= 0; i--) {
          const k = pickups[i];
          k.t += dt;
          k.vy -= GRAV * 0.5 * dt;
          const fl = floorAt(k.x, k.y - 0.35, k.z);
          k.y = Math.max(fl + 0.35, k.y + k.vy * dt);
          if (k.y <= fl + 0.35) k.vy = 0;
          k.mesh.position.set(k.x, k.y + Math.sin(k.t * 4) * 0.06, k.z);
          k.mesh.children[1].rotation.y += dt * 3;
          if (playing && Math.abs(k.x - p.x) < 0.6 && Math.abs(k.z - p.z) < 0.75 && Math.abs(p.y + 0.5 - k.y) < 1.2) {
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
        body.position.set(p.x, p.y, p.z);
        const wantRY = (p.face > 0 ? Math.PI / 2 - 0.3 : -Math.PI / 2 + 0.3) + p.stepT * -0.35 * p.face;
        body.rotation.y += (wantRY - body.rotation.y) * Math.min(1, dt * 14);
        me.updateAnimation(t, 'idle', dt);
        const walking = (p.moving || Math.abs(p.stepT) > 0.2) && p.ground;
        if (walking) p.run += dt * 12;
        const sw = walking ? Math.sin(p.run) : 0;
        me.leftLeg.rotation.set(!p.ground ? -0.9 : sw * 0.7, 0, 0);
        me.rightLeg.rotation.set(!p.ground ? -0.4 : -sw * 0.7, 0, 0);
        me.group.position.y = walking ? Math.abs(Math.sin(p.run)) * 0.05 : 0;
        // gun arm level with the aim, a little recoil kick, a muzzle flash
        const tg = playing ? aimTarget() : null;
        const aimUp = tg ? THREE.MathUtils.clamp(Math.atan2(tg.y + tg.h * 0.5 - (p.y + 1.2), Math.abs(tg.x - p.x)), -0.6, 0.95) : 0;
        me.rightArm.rotation.set(-Math.PI / 2 - aimUp + p.fireT * 2, 0, 0.12);
        me.leftArm.rotation.set(-Math.PI / 2 - aimUp * 0.8 + 0.25, 0, -0.35);
        heavyBarrel.visible = p.heavy > 0;
        flashS.scale.setScalar(p.fireT > 0.04 ? 0.45 + Math.random() * 0.2 : 0);
        me.group.visible = p.inv <= 0 || Math.floor(t * 16) % 2 === 0;
        const sf = floorAt(p.x, p.y + 0.05, p.z);
        myShadow.position.set(p.x, sf + 0.03, p.z);
        myShadow.scale.setScalar(Math.max(0.35, 0.8 - (p.y - sf) * 0.15));

        // ---- theme fade
        const k = Math.min(1, dt * 1.5);
        bgCol?.lerp(tgt.bg, k);
        fogCol?.lerp(tgt.fog, k);
        hemi.color.lerp(tgt.hs, k);
        hemi.groundColor.lerp(tgt.hg, k);
        sun.color.lerp(tgt.sun, k);
        plainMat.color.lerp(tgt.plain, k);
        hemi.intensity += (tgt.hemiI - hemi.intensity) * k;
        sun.intensity += (tgt.sunI - sun.intensity) * k;
        (stars.material as THREE.PointsMaterial).opacity += (night * 0.85 - (stars.material as THREE.PointsMaterial).opacity) * k;
        stars.visible = (stars.material as THREE.PointsMaterial).opacity > 0.02;

        // ---- camera
        const off = feel.update(rawDt, t, 0);
        camera.position.set(camX + off.x, camY + 3.1 + off.y, CAM_Z);
        camera.lookAt(camX, camY + 1.45, 0);
        sky.position.set(camX, camY + 20, -70);
        stars.position.set(camX, camY, 0);
        plain.position.x = Math.floor(camX / 50) * 50;
        sun.position.set(camX - 6, camY + 13, 8);
        sun.target.position.set(camX, camY, 0);
        rim.position.set(camX + 6, camY + 5, -8);
      });

      function damage(f: Foe, n: number, s: Shot) {
        if (f.dead) return;
        f.hp -= n;
        f.flash = 1;
        particles.emit(tmpV.set(s.x, s.y, s.z + 0.1), f.kind === 'tank' || f.kind === 'boss' ? 0xfde047 : 0xffffff, { count: 4, speed: 2, life: 0.18, gravity: 0 });
        if (f.kind === 'tank' || f.kind === 'boss') sound.playPunch(false, true);
        if (f.hp <= 0) killFoe(f);
      }

      return () => {
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', onBlur);
        for (const k of [...chunks.keys()]) dropChunk(k);
        api.current = { start: () => {} };
        input.current = { sx: 0, sz: 0, fire: false, jump: false, bomb: false };
      };
    },
    [stableAvatar],
  );

  const setStick = useCallback((x: number, z: number) => {
    input.current.sx = x;
    input.current.sz = z;
  }, []);
  const btn = 'select-none touch-none rounded-full font-black text-white active:scale-90 transition-transform backdrop-blur-[2px] border flex items-center justify-center';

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
      hint="Stick: run + side-step · hold FIRE · JUMP"
      guide={{
        goal: 'Fight right through a war zone that climbs and drops. Side-step in and out of the screen to dodge fire, climb the catwalks, free hostages and take down the boss tank at the end of every stage.',
        controls: [
          { gesture: 'drag', label: 'Stick ◀ ▶ run · ▲ ▼ side-step' },
          { gesture: 'tap', label: 'Hold FIRE · JUMP' },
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
        { icon: <Bomb className="w-6 h-6" />, label: 'Side-step shots' },
        { icon: <Users className="w-6 h-6" />, label: 'Free hostages' },
      ]}
      scoring="Side-scrolling run and gun with depth, using your own avatar. The ground climbs and drops: ramps, cliffs to jump up, and stacked catwalk ledges at the back of the lane. Stick ◀ ▶ runs, ▲ ▼ side-steps into and out of the screen. Hold FIRE to shoot (it aims up, down and across lanes by itself), JUMP over shots and up cliffs and ledges, BOMB lobs a grenade. Every enemy warns before it fires: rifles glow, tank barrels glow and a red ring marks where the shell lands, a drone's shadow turns red, and the boss lights up the lane it will rake. Shots fly straight to where you were, so side-step or jump. Stages cycle desert, jungle, snow and night city, each ending in a boss tank. Three hearts. Enemy 1 · tank +5 · hostage +3 · boss +10 · stage without a hit +3. Keyboard: A/D run, W/S side-step, Space jump, J fire, K bomb. Gamepad: stick/d-pad, A jump, X/RT fire, B/RB bomb. Same war for every player."
    >
      {phase === 'playing' && (
        <div className="absolute inset-x-0 bottom-0 z-30 pointer-events-none pb-[max(env(safe-area-inset-bottom),14px)] px-3 flex items-end justify-between">
          <MoveStick onChange={setStick} />
          <div className="pointer-events-auto relative w-[176px] h-[128px]">
            <HoldBtn
              aria-label="Bomb"
              data-testid="gun-bomb"
              className={`${btn} absolute left-0 top-2 w-12 h-12 text-[10px] ${hud.bombs > 0 ? 'bg-emerald-600/45 border-emerald-200/40' : 'bg-white/10 border-white/15 text-white/40'}`}
              onDown={() => (input.current.bomb = true)}
              onUp={noop}
            >
              💣
            </HoldBtn>
            <HoldBtn aria-label="Jump" data-testid="gun-jump" className={`${btn} absolute left-6 bottom-0 w-[60px] h-[60px] text-[11px] bg-sky-500/40 border-sky-200/40`} onDown={() => (input.current.jump = true)} onUp={noop}>
              JUMP
            </HoldBtn>
            <HoldBtn
              aria-label="Fire"
              data-testid="gun-fire"
              className={`${btn} absolute right-0 bottom-3 w-[84px] h-[84px] text-sm ${hud.heavy > 0 ? 'bg-orange-500/60 border-orange-200/50' : 'bg-rose-500/50 border-rose-200/40'}`}
              onDown={() => (input.current.fire = true)}
              onUp={() => (input.current.fire = false)}
            >
              FIRE
            </HoldBtn>
          </div>
        </div>
      )}
    </GameShell>
  );
}

const noop = () => {};

/** Translucent stick: left/right runs (digital), up/down side-steps (analog). */
function MoveStick({ onChange }: { onChange: (x: number, z: number) => void }) {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const center = useRef({ x: 0, y: 0 });
  const R = 36;
  const update = (cx: number, cy: number) => {
    let dx = cx - center.current.x;
    let dy = cy - center.current.y;
    const len = Math.hypot(dx, dy);
    if (len > R) {
      dx = (dx / len) * R;
      dy = (dy / len) * R;
    }
    setKnob({ x: dx, y: dy });
    const nx = dx / R;
    const ny = dy / R;
    onChange(Math.abs(nx) > 0.3 ? Math.sign(nx) : 0, Math.abs(ny) > 0.32 ? THREE.MathUtils.clamp((ny - Math.sign(ny) * 0.2) / 0.8, -1, 1) : 0);
  };
  const end = () => {
    setKnob({ x: 0, y: 0 });
    onChange(0, 0);
  };
  return (
    <div
      className="pointer-events-auto relative w-[112px] h-[112px] rounded-full bg-white/[0.06] border border-white/15 backdrop-blur-[2px] touch-none select-none"
      data-testid="gun-stick"
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        try {
          e.currentTarget.setPointerCapture?.(e.pointerId);
        } catch {}
        const r = e.currentTarget.getBoundingClientRect();
        center.current = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        update(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) update(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        end();
      }}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onContextMenu={(e) => e.preventDefault()}
    >
      <span className="absolute left-1/2 top-1 -translate-x-1/2 text-[9px] font-black text-white/45">IN</span>
      <span className="absolute left-1/2 bottom-1 -translate-x-1/2 text-[9px] font-black text-white/45">OUT</span>
      <span className="absolute left-1.5 top-1/2 -translate-y-1/2 text-[10px] font-black text-white/45">◀</span>
      <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] font-black text-white/45">▶</span>
      <div className="absolute w-12 h-12 rounded-full bg-white/20 border border-white/35" style={{ left: 56 - 24 + knob.x, top: 56 - 24 + knob.y }} />
    </div>
  );
}

/** A touch button that reports press and release; keeps its finger while it slides (multi-touch safe). */
function HoldBtn({ onDown, onUp, children, ...rest }: { onDown: () => void; onUp: () => void; children: React.ReactNode } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onPointerDown' | 'onPointerUp'>) {
  return (
    <button
      {...rest}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        try {
          e.currentTarget.setPointerCapture?.(e.pointerId);
        } catch {}
        haptic('tap');
        onDown();
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        onUp();
      }}
      onPointerCancel={onUp}
      onLostPointerCapture={onUp}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </button>
  );
}
