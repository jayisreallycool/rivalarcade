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
import { Crosshair, Bot, Users } from 'lucide-react';

/**
 * GUNNER RUSH — a side-scrolling run-and-gun with depth, in the spirit of the arcade classics.
 * Push right through six war zones that climb and drop (ramps, cliffs, stacked catwalks). You can
 * SIDE-STEP into and out of the screen. Every enemy shot flies straight to where you were, so
 * stepping aside or jumping always dodges it.
 *
 *  SURVIVAL MODE: the run is endless — missions are WAVES now. Each wave is a full war zone
 *  that ends with a boss; clearing it pays survival points and unlocks the next wave, which
 *  hits harder: denser squads, seeded-random compositions and surge packs, shuffled battle
 *  screen patterns, faster enemy fire and scarcer hearts. The run ends only when you fall.
 *  The score is pure skill — drops, spawns and wave order all come from the run's seed, so
 *  every tournament player on the same seed faces the identical war. How long can you last?
 *
 *  WAR SUIT: one is parked in every mission. Walk into it: armour, a vulcan cannon, homing
 *  missiles (BOMB button), a hover jump (hold JUMP) and a stomp that crushes troops. EJECT leaves
 *  it parked. If its armour runs out it blows up and throws you clear.
 *  WEAPONS (crates + hostages): H heavy MG · R homing rockets · F flame · S shotgun · L laser,
 *  plus bombs, hearts and a shield bubble.
 *  ENEMIES: riflemen, grenadiers, riot shields (shoot them from behind, or use rockets / flame /
 *  laser / bombs / the suit), rocket troopers (their rockets can be shot down), jetpack troopers,
 *  drones and tanks.
 *  BOSSES rotate: IRON BEHEMOTH tank, SKY REAPER gunship, FROST TITAN walker, MAGMA CRAB.
 *  ZONES rotate: desert, jungle, snow, volcano, harbor, night city.
 *
 * Fair-fire rules: every attack telegraphs (glows, landing rings, red shadows, lane lasers, a
 * lock-on reticle before missiles, a raised leg before a shockwave), nothing fires in its first
 * moment on screen, enemy shots in the air are capped with a short gap between them, and a hit
 * clears the fire around you.
 * Terrain, spawns and drops are seeded: every player runs the same war.
 */

const STAGE_LEN = 120;
/** battle screens per mission (x from the mission start); the camera locks at each one */
const ZONE_AT = [26, 62, 94];
/** after which screens the path forks into a HIGH ROAD and a LOW ROAD */
const FORK_AFTER = [0, 1];
const ARENA_W = 12;
const zoneXs = (s: number) => ZONE_AT.map((z) => (s - 1) * STAGE_LEN + z);
/** points multiplier per road */
const ROUTE_MULT: Record<Route, number> = { hi: 2, lo: 1 };
const GRAV = 26;
const JUMP_V = 10.9;
const RUN_V = 4.7;
const STEP_V = 3.7;
const BULLET_V = 18;
const HEARTS = 3;
const SUIT_MAX = 6;
const CAM_Z = 10;
const Z_MIN = -2.3;
const Z_MAX = 2.1;
const Z_FRONT = 2.9;
const Z_BACK = -7.5;
const BOTTOM = -8;
const LEDGE_Z0 = -1.6;
const LEDGE_Z1 = -0.2;
const LEDGE_ZM = (LEDGE_Z0 + LEDGE_Z1) / 2;
const LEDGE_H = 2.1;

type Kind = 'soldier' | 'grenadier' | 'shield' | 'rocket' | 'jet' | 'drone' | 'tank' | 'boss' | 'crate' | 'hostage' | 'suit';
type BossKind = 'tank' | 'heli' | 'walker' | 'crab';
type Weapon = 'pistol' | 'H' | 'R' | 'F' | 'S' | 'L' | 'C' | 'G';
type Drop = 'H' | 'R' | 'F' | 'S' | 'L' | 'C' | 'G' | 'bombs' | 'heart' | 'shield' | 'rapid' | 'power' | 'speed' | 'mech';
/** what a mech carries: each slug has its own main gun */
type MechW = 'vulcan' | 'cannon' | 'flame' | 'laser';
const MECHS: Record<MechW, { name: string; col: number }> = {
  vulcan: { name: 'VULCAN SLUG', col: 0xf97316 },
  cannon: { name: 'CANNON SLUG', col: 0xef4444 },
  flame: { name: 'FLAME SLUG', col: 0xfacc15 },
  laser: { name: 'LASER SLUG', col: 0x22d3ee },
};
const MECH_LIST: MechW[] = ['vulcan', 'cannon', 'flame', 'laser'];
/** mechs run out of power: seconds of fuel */
const MECH_TIME = 24;
const BOOST_TIME = 12;
type ShotKind = 'bullet' | 'heavy' | 'rocket' | 'flame' | 'pellet' | 'laser' | 'bomb' | 'suitgun' | 'suitmsl' | 'ebullet' | 'shell' | 'grenade' | 'emsl' | 'wave';
const TROOP = new Set<Kind>(['soldier', 'grenadier', 'shield', 'rocket', 'jet']);
const SHIELD_STOPS = new Set<ShotKind>(['bullet', 'heavy', 'pellet']);
const TELE: Partial<Record<Kind, number>> = { soldier: 0.5, jet: 0.5, grenadier: 0.55, rocket: 0.7, shield: 0.45 };
const WEAPONS: Record<Exclude<Weapon, 'pistol'>, { name: string; ammo: number; rate: number }> = {
  H: { name: 'HEAVY MACHINE GUN', ammo: 140, rate: 0.075 },
  R: { name: 'ROCKET LAUNCHER', ammo: 26, rate: 0.36 },
  F: { name: 'FLAME SHOT', ammo: 90, rate: 0.05 },
  S: { name: 'SHOTGUN', ammo: 30, rate: 0.42 },
  L: { name: 'LASER GUN', ammo: 70, rate: 0.13 },
  C: { name: 'ENEMY CHASER', ammo: 120, rate: 0.12 },
  G: { name: 'GRENADE LAUNCHER', ammo: 24, rate: 0.5 },
};
const BOSSES: Record<BossKind, { name: string; hp: number; w: number; h: number; d: number }> = {
  tank: { name: 'IRON BEHEMOTH', hp: 50, w: 4.3, h: 2.6, d: 2.3 },
  heli: { name: 'SKY REAPER', hp: 46, w: 4.2, h: 1.6, d: 1.6 },
  walker: { name: 'FROST TITAN', hp: 62, w: 2.6, h: 4.3, d: 2.0 },
  crab: { name: 'MAGMA CRAB', hp: 58, w: 3.8, h: 1.9, d: 2.6 },
};
const BOSS_ORDER: BossKind[] = ['tank', 'heli', 'walker', 'crab'];
const bossOf = (stage: number) => BOSS_ORDER[(stage - 1) % BOSS_ORDER.length];

interface Ledge {
  x0: number;
  x1: number;
  y: number;
  base: number;
  stage: number;
  /** depth band it covers: catwalks sit at the back, decks span the whole path */
  z0: number;
  z1: number;
  /** a full-width platform on the path you run along */
  deck?: boolean;
  /** part of a HIGH ROAD chain (fork index) */
  hi?: number;
  /** the step up onto a high road */
  ramp?: number;
}
/** A battle screen: the camera locks, units rally in until the quota is cleared. */
interface Zone {
  idx: number;
  lockX: number;
  state: 'wait' | 'fight' | 'clear';
  quota: number;
  left: number;
  spawned: number;
  waveT: number;
  t: number;
  fork: boolean;
}
type Route = 'hi' | 'lo';
interface Mark {
  x: number;
  z: number;
  m: THREE.Mesh;
}
interface Foe {
  kind: Kind;
  boss?: BossKind;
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
  face: number;
  turn: number;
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
  marks: Mark[];
  white?: boolean;
  /** sniper (laser sight, one fast shot) or brute (heavy gunner, 3-round bursts) */
  vr?: Variant;
  mech?: MechW;
  fuel?: number;
  /** paratrooper canopy while it drops in */
  para?: THREE.Object3D | null;
  /** counts toward the battle screen's quota */
  zone?: boolean;
  route?: Route;
  beam?: THREE.Mesh;
  aimX?: number;
  aimY?: number;
  aimZ?: number;
  mesh: THREE.Group;
  parts: Record<string, THREE.Object3D>;
  spin: THREE.Object3D[];
  shadow?: THREE.Mesh;
}
interface Shot {
  kind: ShotKind;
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
  age: number;
  hp: number;
  home: number;
  target?: Foe | null;
  hit?: Set<Foe>;
  marker?: THREE.Mesh;
  /** ground shadow under enemy bullets, so you can read their depth */
  shadow?: THREE.Mesh;
  counted?: boolean;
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
type Variant = 'sniper' | 'brute';
interface Spawn {
  x: number;
  kind: Kind;
  n: number;
  vr?: Variant;
  /** only spawns if you're on this road */
  route?: Route;
  drop?: Drop;
  ledge?: Ledge;
  flank?: boolean;
}
type Props = 'desert' | 'jungle' | 'snow' | 'volcano' | 'harbor' | 'city';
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
  plain?: number;
  hemiSky: number;
  hemiGround: number;
  hemiI: number;
  sunC: number;
  sunI: number;
  props: Props;
  rough: number;
  ledgeP: number;
  weather: 'none' | 'snow' | 'embers' | 'rain' | 'dust';
}

const THEMES: Theme[] = [
  { name: 'DESERT', sky: ['#7dd3fc', '#fde4b5', '#f6b26b'], bg: 0xf6c27a, fog: 0xf3c189, top: '#d9a45f', speck: ['rgba(160,110,55,0.35)', 'rgba(255,230,180,0.3)'], face: '#a8683a', band: '#8a522c', ledge: 0x8b5a2b, uni: 0x9c8a55, uniDark: 0x5c4f2e, visor: 0x38bdf8, tank: 0x8a7d4b, tankDark: 0x4f4628, far: 0xc47a45, hemiSky: 0xfff1d6, hemiGround: 0x8a5a2b, hemiI: 0.9, sunC: 0xffe4b5, sunI: 2.0, props: 'desert', rough: 1, ledgeP: 0.6, weather: 'dust' },
  { name: 'JUNGLE', sky: ['#5eead4', '#bbf7d0', '#84cc16'], bg: 0x9fd8a0, fog: 0x8fcf9a, top: '#5a8f3a', speck: ['rgba(30,70,20,0.4)', 'rgba(170,220,110,0.3)'], face: '#5b4630', band: '#3f2f1d', ledge: 0x6b4a2a, uni: 0x4b5d2a, uniDark: 0x27321a, visor: 0xfacc15, tank: 0x4d5e2d, tankDark: 0x2a351a, far: 0x2f6b3a, hemiSky: 0xf0fff0, hemiGround: 0x2f4a1f, hemiI: 0.95, sunC: 0xfff7d1, sunI: 1.7, props: 'jungle', rough: 1.2, ledgeP: 0.7, weather: 'none' },
  { name: 'SNOW', sky: ['#93c5fd', '#e0f2fe', '#f8fafc'], bg: 0xdbeafe, fog: 0xe2e8f0, top: '#eef2f7', speck: ['rgba(148,163,184,0.35)', 'rgba(255,255,255,0.6)'], face: '#8796ab', band: '#5c6a7e', ledge: 0x7c6a58, uni: 0xe5e7eb, uniDark: 0x4b5563, visor: 0xf97316, tank: 0xcbd2da, tankDark: 0x5b6470, far: 0xa5b4c8, hemiSky: 0xf8fbff, hemiGround: 0x8ea0b8, hemiI: 0.95, sunC: 0xffffff, sunI: 1.6, props: 'snow', rough: 1.1, ledgeP: 0.55, weather: 'snow' },
  { name: 'VOLCANO', sky: ['#1c0a0a', '#7f1d1d', '#f97316'], bg: 0x4a1d12, fog: 0x5a2414, top: '#3b2a26', speck: ['rgba(0,0,0,0.4)', 'rgba(249,115,22,0.25)'], face: '#2a1d1a', band: '#c2410c', ledge: 0x3f3f46, uni: 0x57534e, uniDark: 0x1c1917, visor: 0xfacc15, tank: 0x57534e, tankDark: 0x292524, far: 0x2a120c, hemiSky: 0xffb38a, hemiGround: 0x7c2d12, hemiI: 0.95, sunC: 0xff9a5a, sunI: 1.5, props: 'volcano', rough: 1.45, ledgeP: 0.5, weather: 'embers' },
  { name: 'HARBOR', sky: ['#38bdf8', '#bae6fd', '#e0f2fe'], bg: 0xa5d8f3, fog: 0xb8dff2, top: '#8b8f96', speck: ['rgba(30,41,59,0.3)', 'rgba(255,255,255,0.15)'], face: '#5b6470', band: '#3f4650', ledge: 0x64748b, uni: 0x1e3a8a, uniDark: 0x0f172a, visor: 0x22d3ee, tank: 0x475569, tankDark: 0x1e293b, far: 0x1e293b, plain: 0x1d6fa3, hemiSky: 0xffffff, hemiGround: 0x52606d, hemiI: 0.95, sunC: 0xfff7e6, sunI: 1.8, props: 'harbor', rough: 0.6, ledgeP: 0.85, weather: 'none' },
  { name: 'NIGHT CITY', sky: ['#0b1026', '#312e81', '#a855f7'], bg: 0x1e1b4b, fog: 0x2a2557, top: '#4b4b55', speck: ['rgba(0,0,0,0.35)', 'rgba(167,139,250,0.18)'], face: '#2f2f37', band: '#1c1c22', ledge: 0x5b5b66, uni: 0x334155, uniDark: 0x111827, visor: 0xf43f5e, tank: 0x46505f, tankDark: 0x1f2937, far: 0x1e1b4b, hemiSky: 0x9aa8ff, hemiGround: 0x2a2140, hemiI: 1.0, sunC: 0xc7d2fe, sunI: 1.25, props: 'city', rough: 0.9, ledgeP: 0.7, weather: 'rain' },
];
const themeIdx = (stage: number) => (stage - 1) % THEMES.length;
const themeOf = (stage: number) => THEMES[themeIdx(stage)];

export default function GunnerRush3DGame({ avatar, onFinish, seed, rival, match, onExit }: GameProps) {
  const stableAvatar = useStructuralMemo(avatar);
  const onFinishRef = useLatest(onFinish);
  const seedRef = useLatest(seed);
  const popups = useRef<PopupApi | null>(null);
  const [phase, setPhase] = useState<'ready' | 'playing' | 'over'>('ready');
  const [hud, pushHud] = useThrottledHud({ score: 0, hearts: HEARTS, bombs: 3, weapon: 'pistol' as Weapon, ammo: 0, stage: 1, boss: -1, bossMax: 1, bossName: '', suit: 0, missiles: 0, shield: 0, combo: 0, zoneLeft: -1, zoneMax: 1, zoneNo: 0, go: 0, route: '' as '' | Route, warn: '' as '' | 'L' | 'R' | 'LR', dash: 1, rapid: 0, power: 0, speed: 0, mechT: 0, mech: 'vulcan' as MechW });
  // stick / keys / pad are read separately and combined every frame
  const input = useRef<GunInput>({ sx: 0, sz: 0, fire: false, jump: false, jumpHeld: false, bomb: false, eject: false, dash: false });
  // auto-fire: on by default on touch screens, so you never have to hold FIRE
  const [autoFire, setAutoFire] = useState(() => {
    try {
      const v = localStorage.getItem('ra.gun.auto');
      if (v) return v === '1';
      return typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
    } catch {
      return false;
    }
  });
  const autoRef = useLatest(autoFire);
  const toggleAuto = useCallback(() => {
    setAutoFire((v) => {
      try {
        localStorage.setItem('ra.gun.auto', v ? '0' : '1');
      } catch {}
      return !v;
    });
  }, []);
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
      bloom: { strength: 0.55, radius: 0.5, threshold: 0.76 },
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
      const testMode = process.env.NEXT_PUBLIC_RA_TEST_AUTH === '1';

      // ---------------- light + sky (re-tinted per zone)
      const hemi = new THREE.HemisphereLight(0xfff1d6, 0x8a5a2b, 0.9);
      scene.add(hemi);
      const sun = new THREE.DirectionalLight(0xffe4b5, 2.0);
      sun.castShadow = quality.shadows;
      sun.shadow.mapSize.set(1024, 1024);
      Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 11, bottom: -6 });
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
      const starGeo = own(new THREE.BufferGeometry());
      {
        const r = mulberry32(5);
        const a: number[] = [];
        for (let i = 0; i < 220; i++) a.push((r() - 0.5) * 300, 10 + r() * 50, -68);
        starGeo.setAttribute('position', new THREE.Float32BufferAttribute(a, 3));
      }
      const starMat = own(new THREE.PointsMaterial({ color: 0xffffff, size: 0.35, fog: false, transparent: true, opacity: 0 }));
      const stars = new THREE.Points(starGeo, starMat);
      scene.add(stars);

      // weather: snow, volcano embers, city rain, desert dust
      const WN = 260;
      const wPos = new Float32Array(WN * 3);
      const wGeo = own(new THREE.BufferGeometry());
      wGeo.setAttribute('position', new THREE.BufferAttribute(wPos, 3));
      const wMat = own(new THREE.PointsMaterial({ color: 0xffffff, size: 0.08, transparent: true, opacity: 0, depthWrite: false }));
      const weather = new THREE.Points(wGeo, wMat);
      weather.frustumCulled = false;
      scene.add(weather);
      {
        const r = mulberry32(3);
        for (let i = 0; i < WN; i++) {
          wPos[i * 3] = (r() - 0.5) * 24;
          wPos[i * 3 + 1] = r() * 10;
          wPos[i * 3 + 2] = -4 + r() * 7;
        }
      }
      let weatherKind: Theme['weather'] = 'dust';

      // the far plain under everything (snaps along in whole texture tiles so it never ends)
      const plainMat = own(new THREE.MeshStandardMaterial({ color: 0xc8955a, roughness: 1, metalness: 0 }));
      const plain = new THREE.Mesh(own(new THREE.PlaneGeometry(420, 120)), plainMat);
      plain.rotation.x = -Math.PI / 2;
      plain.position.set(0, -1.6, -40);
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
      const glowCyan = glowMat(0x67e8f9);
      const glowFlame = glowMat(0xff7a1a);
      const reticleMat = own(
        new THREE.SpriteMaterial({
          map: canvasTex(
            128,
            128,
            (g) => {
              g.strokeStyle = '#ff2d2d';
              g.lineWidth = 7;
              g.beginPath();
              g.arc(64, 64, 44, 0, Math.PI * 2);
              g.stroke();
              for (const [x0, y0, x1, y1] of [
                [64, 4, 64, 36],
                [64, 92, 64, 124],
                [4, 64, 36, 64],
                [92, 64, 124, 64],
              ]) {
                g.beginPath();
                g.moveTo(x0, y0);
                g.lineTo(x1, y1);
                g.stroke();
              }
            },
            false,
          ),
          depthTest: false,
          transparent: true,
        }),
      );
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
      const containerTex = canvasTex(64, 64, (g) => {
        g.fillStyle = '#ffffff';
        g.fillRect(0, 0, 64, 64);
        g.fillStyle = 'rgba(0,0,0,0.22)';
        for (let x = 2; x < 64; x += 6) g.fillRect(x, 0, 2, 64);
        g.fillStyle = 'rgba(0,0,0,0.35)';
        g.fillRect(0, 0, 64, 3);
        g.fillRect(0, 61, 64, 3);
      });

      // per-zone materials, made the first time a zone is needed
      type TM = Record<'top' | 'face' | 'ledge' | 'post' | 'far' | 'a' | 'b' | 'leaf' | 'accent' | 'uni' | 'uniDark' | 'visor' | 'tank' | 'tankDark' | 'win' | 'snowCap' | 'mid' | 'scatter', THREE.Material>;
      /** Camouflage for the uniforms: blotches in the wild, digital squares in the city and docks. */
      const camoTex = (i: number, th: Theme) =>
        canvasTex(64, 64, (g) => {
          const c0 = new THREE.Color(th.uni);
          const c1 = new THREE.Color(th.uniDark);
          const c2 = c0.clone().lerp(new THREE.Color(0xffffff), 0.22);
          g.fillStyle = '#' + c0.getHexString();
          g.fillRect(0, 0, 64, 64);
          const r = mulberry32(400 + i);
          const digital = th.props === 'city' || th.props === 'harbor';
          for (let k = 0; k < (digital ? 90 : 26); k++) {
            g.fillStyle = '#' + (r() < 0.55 ? c1 : c2).getHexString();
            if (digital) g.fillRect(Math.floor(r() * 16) * 4, Math.floor(r() * 16) * 4, 4 + Math.floor(r() * 2) * 4, 4);
            else {
              g.beginPath();
              g.ellipse(r() * 64, r() * 64, 3 + r() * 7, 2 + r() * 4, r() * Math.PI, 0, Math.PI * 2);
              g.fill();
            }
          }
        });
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
          if (th.props === 'city' || th.props === 'harbor') {
            g.strokeStyle = th.props === 'harbor' ? 'rgba(250,204,21,0.35)' : 'rgba(255,255,255,0.12)';
            g.lineWidth = 2;
            for (let k = 0; k <= 128; k += 32) {
              g.beginPath();
              g.moveTo(k, 0);
              g.lineTo(k, 128);
              g.stroke();
            }
          }
          if (th.props === 'volcano') {
            g.strokeStyle = 'rgba(249,115,22,0.75)';
            g.lineWidth = 1.5;
            for (let k = 0; k < 7; k++) {
              g.beginPath();
              let x = r() * 128;
              let y = r() * 128;
              g.moveTo(x, y);
              for (let q = 0; q < 4; q++) {
                x += (r() - 0.5) * 30;
                y += (r() - 0.5) * 30;
                g.lineTo(x, y);
              }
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
          g.fillStyle = th.top;
          g.fillRect(0, 0, 128, 12);
          g.fillStyle = 'rgba(0,0,0,0.25)';
          g.fillRect(0, 12, 128, 3);
        });
        const std = (o: THREE.MeshStandardMaterialParameters) => own(new THREE.MeshStandardMaterial({ roughness: 0.9, ...o }));
        const P = th.props;
        const pick = <T,>(m: Record<Props, T>) => m[P];
        tmCache[i] = {
          top: std({ map: topTex, roughness: 1, emissive: P === 'volcano' ? 0x2a0a00 : 0x000000 }),
          face: std({ map: faceTex, roughness: 1, emissive: P === 'volcano' ? 0x3a0f00 : 0x000000, emissiveMap: P === 'volcano' ? faceTex : null }),
          ledge: std({ color: th.ledge, metalness: P === 'harbor' || P === 'volcano' ? 0.5 : 0 }),
          post: std({ color: new THREE.Color(th.ledge).multiplyScalar(0.7).getHex() }),
          far: std({ color: th.far, roughness: 1, flatShading: true }),
          a: std({ color: pick({ desert: 0xb98b5e, jungle: 0x6b5a45, snow: 0xdfe7ef, volcano: 0x292524, harbor: 0x2563eb, city: 0x3a3a48 }), map: P === 'harbor' ? containerTex : null, flatShading: true }),
          b: std({ color: pick({ desert: 0x9b8458, jungle: 0x7c8a7a, snow: 0x9aa8b8, volcano: 0x44403c, harbor: 0xc2410c, city: 0x52525b }), map: P === 'harbor' ? containerTex : null, flatShading: true }),
          leaf: std({ color: pick({ desert: 0x4d7c2f, jungle: 0x1f6b2a, snow: 0x1e4d3a, volcano: 0x1c1917, harbor: 0x15803d, city: 0x334155 }), flatShading: true, side: THREE.DoubleSide }),
          accent: std({ color: pick({ desert: 0xf59e0b, jungle: 0xfacc15, snow: 0xef4444, volcano: 0xf97316, harbor: 0xfacc15, city: 0xf472b6 }), emissive: P === 'city' || P === 'volcano' ? pick({ desert: 0, jungle: 0, snow: 0, volcano: 0xf97316, harbor: 0, city: 0xf472b6 }) : 0x000000, emissiveIntensity: 1.6 }),
          uni: std({ color: 0xffffff, map: camoTex(i, th), roughness: 0.85 }),
          uniDark: std({ color: th.uniDark, roughness: 0.85 }),
          visor: std({ color: th.visor, emissive: th.visor, emissiveIntensity: 1.6, roughness: 0.3 }),
          tank: std({ color: th.tank, roughness: 0.6, metalness: 0.3 }),
          tankDark: std({ color: th.tankDark, roughness: 0.8, metalness: 0.2 }),
          win: std({ color: 0xffffff, map: windowTex, emissive: 0xffffff, emissiveMap: windowTex, emissiveIntensity: 1.1, roughness: 0.7 }),
          snowCap: std({ color: 0xf8fafc, roughness: 1 }),
          mid: std({ color: new THREE.Color(th.far).lerp(new THREE.Color(th.fog), 0.4).getHex(), roughness: 1, flatShading: true }),
          scatter: std({ color: new THREE.Color(th.face).lerp(new THREE.Color(th.top), 0.5).getHex(), roughness: 1, flatShading: true }),
        };
        return tmCache[i];
      };
      const metal = own(new THREE.MeshStandardMaterial({ color: 0x2f343c, roughness: 0.38, metalness: 0.7 }));
      const metalLight = own(new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.35, metalness: 0.75 }));
      const rubber = own(new THREE.MeshStandardMaterial({ color: 0x1c1c1f, roughness: 0.95 }));
      const skinMat = own(new THREE.MeshStandardMaterial({ color: 0xc58b62, roughness: 0.7 }));
      const red = own(new THREE.MeshStandardMaterial({ color: 0xff3b3b, emissive: 0xff2020, emissiveIntensity: 2.4 }));
      const glass = own(new THREE.MeshStandardMaterial({ color: 0x67e8f9, emissive: 0x0e7490, emissiveIntensity: 0.5, roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.45 }));
      const crateMat = own(new THREE.MeshStandardMaterial({ color: 0xa16207, roughness: 0.85 }));
      const crateDark = own(new THREE.MeshStandardMaterial({ color: 0x6b3f0a, roughness: 0.9 }));
      const ropeMat = own(new THREE.MeshStandardMaterial({ color: 0xe7d3a1, roughness: 1 }));
      const beardMat = own(new THREE.MeshStandardMaterial({ color: 0x5b3a1e, roughness: 1 }));
      const shieldMat = own(new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.3, metalness: 0.4, transparent: true, opacity: 0.85 }));
      const shieldWin = own(new THREE.MeshStandardMaterial({ color: 0x93c5fd, roughness: 0.1, transparent: true, opacity: 0.55 }));
      const grenadeMat = own(new THREE.MeshStandardMaterial({ color: 0x3f6212, roughness: 0.6 }));
      const suitMat = own(new THREE.MeshStandardMaterial({ color: 0x8f9a5b, roughness: 0.55, metalness: 0.35 }));
      const suitDark = own(new THREE.MeshStandardMaterial({ color: 0x4b5232, roughness: 0.6, metalness: 0.3 }));
      const suitStripe = own(new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.5, emissive: 0x7c2d12, emissiveIntensity: 0.4 }));
      const bulletShadowMat = own(new THREE.MeshBasicMaterial({ color: 0xff2d2d, transparent: true, opacity: 0.45, depthWrite: false }));
      const mechStripe = Object.fromEntries(MECH_LIST.map((n) => [n, own(new THREE.MeshStandardMaterial({ color: MECHS[n].col, roughness: 0.5, emissive: MECHS[n].col, emissiveIntensity: 0.35 }))])) as Record<MechW, THREE.MeshStandardMaterial>;
      const crabMat = own(new THREE.MeshStandardMaterial({ color: 0xc2410c, roughness: 0.45, metalness: 0.4 }));
      const crabDark = own(new THREE.MeshStandardMaterial({ color: 0x431407, roughness: 0.6, metalness: 0.3 }));
      const lavaMat = own(new THREE.MeshStandardMaterial({ color: 0xff6a00, emissive: 0xff4d00, emissiveIntensity: 2.2, roughness: 0.4 }));
      const rotorMat = own(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }));
      const shadowMat = own(new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }));
      const dangerMat = own(new THREE.MeshBasicMaterial({ color: 0xff2d2d, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
      const laserMat = own(new THREE.MeshBasicMaterial({ color: 0xff2d2d, transparent: true, opacity: 0.25, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
      const waveMat = own(new THREE.MeshBasicMaterial({ color: 0xff8a3d, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
      const bubbleMat = own(new THREE.MeshBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending }));
      const myBulletMat = own(new THREE.MeshBasicMaterial({ color: 0xfff3a3 }));
      const hitMat = own(new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.55, roughness: 0.6 }));
      const lightMat = own(new THREE.MeshStandardMaterial({ color: 0xfff7cc, emissive: 0xfff1a8, emissiveIntensity: 2 }));
      const coreMat = own(new THREE.MeshStandardMaterial({ color: 0xff2d2d, emissive: 0xff1a1a, emissiveIntensity: 2.5, roughness: 0.3 }));
      const wpnLight = own(new THREE.MeshStandardMaterial({ color: 0xd4d4d8, roughness: 0.3, metalness: 0.6 }));
      const wpnCyan = own(new THREE.MeshStandardMaterial({ color: 0x67e8f9, emissive: 0x22d3ee, emissiveIntensity: 2.2 }));
      const wpnOrange = own(new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.5, metalness: 0.3 }));
      const wpnPurple = own(new THREE.MeshStandardMaterial({ color: 0x7c3aed, roughness: 0.5, metalness: 0.3 }));
      const hazardMat = own(
        new THREE.MeshStandardMaterial({
          map: canvasTex(64, 64, (g) => {
            g.fillStyle = '#facc15';
            g.fillRect(0, 0, 64, 64);
            g.fillStyle = '#111111';
            for (let k = -64; k < 128; k += 16) {
              g.beginPath();
              g.moveTo(k, 0);
              g.lineTo(k + 8, 0);
              g.lineTo(k + 72, 64);
              g.lineTo(k + 64, 64);
              g.fill();
            }
          }),
          roughness: 0.6,
        }),
      );
      const bruteMat = own(new THREE.MeshStandardMaterial({ color: 0x3f3f46, roughness: 0.45, metalness: 0.6 }));
      const sniperCape = own(new THREE.MeshStandardMaterial({ color: 0x3f4f2a, roughness: 1, flatShading: true }));
      const sniperBeamMat = own(new THREE.MeshBasicMaterial({ color: 0xff1f1f, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }));
      const paraMat = own(new THREE.MeshStandardMaterial({ color: 0xf8fafc, emissive: 0x64748b, emissiveIntensity: 0.6, roughness: 0.8, side: THREE.DoubleSide }));
      const highDeckMat = own(new THREE.MeshStandardMaterial({ color: 0x3f3f46, roughness: 0.45, metalness: 0.65, emissive: 0x7c2d12, emissiveIntensity: 0.25 }));
      const routeHiMat = own(new THREE.MeshStandardMaterial({ color: 0xfb923c, emissive: 0xf97316, emissiveIntensity: 2.2 }));
      const routeGlow = glowMat(0xfb923c);
      /** A road sign: an arrow, the road's name and what it pays. */
      const signMat = (title: string, sub: string, col: string, up: boolean) =>
        own(
          new THREE.SpriteMaterial({
            map: canvasTex(
              256,
              128,
              (g) => {
                g.fillStyle = 'rgba(10,10,14,0.88)';
                g.strokeStyle = col;
                g.lineWidth = 6;
                g.beginPath();
                g.roundRect(4, 4, 248, 120, 18);
                g.fill();
                g.stroke();
                g.save();
                g.translate(48, 64);
                g.rotate(up ? -Math.PI / 4 : 0);
                g.fillStyle = col;
                g.beginPath();
                g.moveTo(-26, -12);
                g.lineTo(6, -12);
                g.lineTo(6, -30);
                g.lineTo(34, 0);
                g.lineTo(6, 30);
                g.lineTo(6, 12);
                g.lineTo(-26, 12);
                g.closePath();
                g.fill();
                g.restore();
                g.fillStyle = '#ffffff';
                g.font = '900 34px system-ui';
                g.textBaseline = 'middle';
                g.fillText(title, 92, 46);
                g.fillStyle = col;
                g.font = '900 24px system-ui';
                g.fillText(sub, 92, 88);
              },
              false,
            ),
            transparent: true,
            depthWrite: false,
          }),
        );
      const signHi = signMat('HIGH ROAD', 'HARD · ×2 PTS', '#fb923c', true);
      const signLo = signMat('LOW ROAD', 'SAFER · ×1 PTS', '#38bdf8', false);
      const flashStar = own(
        new THREE.SpriteMaterial({
          map: canvasTex(
            64,
            64,
            (g) => {
              g.translate(32, 32);
              for (let k = 0; k < 6; k++) {
                g.rotate(Math.PI / 3);
                const gr = g.createLinearGradient(0, 0, 31, 0);
                gr.addColorStop(0, 'rgba(255,255,255,1)');
                gr.addColorStop(1, 'rgba(255,255,255,0)');
                g.fillStyle = gr;
                g.beginPath();
                g.moveTo(0, -5);
                g.lineTo(31, 0);
                g.lineTo(0, 5);
                g.fill();
              }
              const rg = g.createRadialGradient(0, 0, 0, 0, 0, 14);
              rg.addColorStop(0, 'rgba(255,255,255,1)');
              rg.addColorStop(1, 'rgba(255,255,255,0)');
              g.fillStyle = rg;
              g.fillRect(-14, -14, 28, 28);
            },
            false,
          ),
          color: 0xfff1a8,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          transparent: true,
        }),
      );
      const smokeTex = canvasTex(
        64,
        64,
        (g) => {
          const r = mulberry32(8);
          for (let k = 0; k < 7; k++) {
            const x = 20 + r() * 24;
            const y = 20 + r() * 24;
            const gr = g.createRadialGradient(x, y, 0, x, y, 14 + r() * 8);
            gr.addColorStop(0, 'rgba(255,255,255,0.55)');
            gr.addColorStop(1, 'rgba(255,255,255,0)');
            g.fillStyle = gr;
            g.fillRect(0, 0, 64, 64);
          }
        },
        false,
      );
      const slashMat = own(
        new THREE.SpriteMaterial({
          map: canvasTex(
            128,
            128,
            (g) => {
              g.strokeStyle = 'rgba(255,255,255,0.95)';
              g.lineCap = 'round';
              for (let k = 0; k < 3; k++) {
                g.lineWidth = 10 - k * 3;
                g.globalAlpha = 1 - k * 0.3;
                g.beginPath();
                g.arc(40, 64, 48 - k * 6, -1.1, 1.1);
                g.stroke();
              }
            },
            false,
          ),
          color: 0xe0f2fe,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          transparent: true,
        }),
      );
      const lockMat = own(
        new THREE.SpriteMaterial({
          map: canvasTex(
            64,
            64,
            (g) => {
              g.fillStyle = '#fde047';
              g.strokeStyle = '#000000';
              g.lineWidth = 4;
              g.beginPath();
              g.moveTo(12, 14);
              g.lineTo(52, 14);
              g.lineTo(32, 48);
              g.closePath();
              g.stroke();
              g.fill();
            },
            false,
          ),
          depthTest: false,
          transparent: true,
        }),
      );
      const numMat = own(
        new THREE.MeshStandardMaterial({
          map: canvasTex(
            64,
            48,
            (g) => {
              g.fillStyle = '#4b5232';
              g.fillRect(0, 0, 64, 48);
              g.fillStyle = '#fde047';
              g.font = '900 34px system-ui';
              g.textAlign = 'center';
              g.textBaseline = 'middle';
              g.fillText('01', 32, 26);
            },
            false,
          ),
          roughness: 0.6,
        }),
      );
      const numGeo = own(new THREE.PlaneGeometry(0.34, 0.24));
      /** Hit flash: swap a foe's meshes to white for a beat. */
      const setWhite = (f: Foe, on: boolean) => {
        if (!!f.white === on) return;
        f.white = on;
        f.mesh.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh || m instanceof THREE.InstancedMesh) return;
          if (on) {
            m.userData.om = m.material;
            m.material = hitMat;
          } else if (m.userData.om) m.material = m.userData.om;
        });
      };
      // sky dressing: drifting clouds, a sun (or moon), haze on the horizon
      const cloudMat = own(
        new THREE.SpriteMaterial({
          map: canvasTex(
            256,
            128,
            (g) => {
              const r = mulberry32(12);
              for (let k = 0; k < 14; k++) {
                const x = 40 + r() * 176;
                const y = 50 + r() * 40 - Math.abs(x - 128) * 0.15;
                const rad = 22 + r() * 26;
                const gr = g.createRadialGradient(x, y, 0, x, y, rad);
                gr.addColorStop(0, 'rgba(255,255,255,0.9)');
                gr.addColorStop(0.6, 'rgba(255,255,255,0.5)');
                gr.addColorStop(1, 'rgba(255,255,255,0)');
                g.fillStyle = gr;
                g.fillRect(0, 0, 256, 128);
              }
            },
            false,
          ),
          transparent: true,
          depthWrite: false,
          fog: false,
          opacity: 0.85,
        }),
      );
      const clouds: THREE.Sprite[] = [];
      {
        const r = mulberry32(21);
        for (let k = 0; k < 12; k++) {
          const c = new THREE.Sprite(cloudMat);
          c.scale.set(18 + r() * 20, 6 + r() * 4, 1);
          c.userData.bx = (r() - 0.5) * 170;
          c.userData.by = 7 + r() * 12;
          c.position.set(0, c.userData.by, -56 - r() * 8);
          c.renderOrder = -1;
          scene.add(c);
          clouds.push(c);
        }
      }
      const sunDiscMat = own(new THREE.SpriteMaterial({ map: glowTex, color: 0xfff4d6, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
      const sunDisc = new THREE.Sprite(sunDiscMat);
      sunDisc.scale.setScalar(14);
      sunDisc.renderOrder = -1;
      scene.add(sunDisc);
      const hazeMat = own(
        new THREE.MeshBasicMaterial({
          map: canvasTex(
            4,
            128,
            (g) => {
              const gr = g.createLinearGradient(0, 0, 0, 128);
              gr.addColorStop(0, 'rgba(255,255,255,0)');
              gr.addColorStop(0.65, 'rgba(255,255,255,0.55)');
              gr.addColorStop(1, 'rgba(255,255,255,0.9)');
              g.fillStyle = gr;
              g.fillRect(0, 0, 4, 128);
            },
            false,
          ),
          transparent: true,
          depthWrite: false,
          fog: false,
        }),
      );
      const haze = new THREE.Mesh(own(new THREE.PlaneGeometry(420, 22)), hazeMat);

      // ---- painted panoramas: two detailed parallax layers per zone, repainted when the zone changes
      const BW = 2048;
      const BH = 400;
      interface Backdrop {
        c: HTMLCanvasElement;
        tex: THREE.CanvasTexture;
        m: THREE.Mesh;
        k: number;
        tile: number;
      }
      const mkBackdrop = (z: number, w: number, h: number, y: number, k: number, tile: number): Backdrop => {
        const c = document.createElement('canvas');
        c.width = BW;
        c.height = BH;
        const tex = own(new THREE.CanvasTexture(c));
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.RepeatWrapping;
        tex.repeat.set(w / tile, 1);
        tex.anisotropy = 4;
        const m = new THREE.Mesh(own(new THREE.PlaneGeometry(w, h)), own(new THREE.MeshBasicMaterial({ map: tex, transparent: true, fog: false, depthWrite: false })));
        m.position.set(0, y, z);
        m.renderOrder = -1;
        m.userData.y = y;
        scene.add(m);
        return { c, tex, m, k, tile };
      };
      const backFar = mkBackdrop(-60, 300, 36, 13.5, 0.1, 150);
      const backNear = mkBackdrop(-49, 240, 26, 8.5, 0.2, 120);
      const mix = (a: number, b: number, t: number) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();
      /** Paint one layer. `near` layers are darker, closer to the fog, with more detail. */
      const paintBackdrop = (bd: Backdrop, th: Theme, near: boolean, seed: number) => {
        const g = bd.c.getContext('2d')!;
        const W = BW;
        const H = BH;
        g.clearRect(0, 0, W, H);
        const r = mulberry32(seed);
        const P = th.props;
        const base = near ? mix(th.far, 0x000000, P === 'city' || P === 'volcano' ? 0.35 : 0.15) : mix(th.far, th.fog, 0.5);
        const lite = near ? mix(th.far, th.fog, 0.25) : mix(th.far, th.fog, 0.68);
        const dark = near ? mix(th.far, 0x000000, 0.45) : mix(th.far, th.fog, 0.35);
        // everything is drawn three times (x - W, x, x + W) so the strip tiles with no seam
        const wrap = (fn: (o: number) => void) => [-W, 0, W].forEach(fn);
        const poly = (pts: number[], fill: string | CanvasGradient) => {
          g.fillStyle = fill;
          g.beginPath();
          g.moveTo(pts[0], pts[1]);
          for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
          g.closePath();
          g.fill();
        };
        /** A ridge line across the whole strip (wraps), filled down to the bottom. */
        const ridge = (y0: number, amp: number, step: number, fill: string | CanvasGradient, jag = 0.5) => {
          const pts: number[] = [];
          const n = Math.ceil(W / step);
          const ys: number[] = [];
          for (let i = 0; i < n; i++) ys.push(y0 - amp * (0.3 + r() * 0.7) * (r() < jag ? 1 : 0.4));
          g.fillStyle = fill;
          g.beginPath();
          g.moveTo(0, H);
          for (let i = 0; i <= n; i++) {
            const x = i * step;
            const y = ys[i % n];
            if (i === 0) g.lineTo(0, y);
            else {
              const px = (i - 1) * step;
              const py = ys[(i - 1) % n];
              g.quadraticCurveTo(px + step / 2, Math.min(py, y) - amp * 0.15 * r(), x, y);
            }
          }
          g.lineTo(W, H);
          g.closePath();
          g.fill();
          void pts;
        };
        const vgrad = (top: string, bot: string, y0 = 0, y1 = H) => {
          const gr = g.createLinearGradient(0, y0, 0, y1);
          gr.addColorStop(0, top);
          gr.addColorStop(1, bot);
          return gr;
        };
        const windows = (x: number, y: number, w: number, h: number, on: string[], p = 0.45) => {
          for (let yy = y + 6; yy < y + h - 4; yy += 9)
            for (let xx = x + 4; xx < x + w - 4; xx += 7) {
              if (r() > p) continue;
              g.fillStyle = on[Math.floor(r() * on.length)];
              g.fillRect(xx, yy, 3, 4);
            }
        };
        if (P === 'desert') {
          if (!near) {
            // mesas and buttes with stratified bands
            for (let i = 0; i < 9; i++) {
              const x = r() * W;
              const w = 120 + r() * 260;
              const top = 150 + r() * 90;
              wrap((o) => {
                poly([o + x, H, o + x + 30, top, o + x + w - 30, top, o + x + w, H], vgrad(lite, base, top, H));
                g.fillStyle = 'rgba(120,60,30,0.16)';
                for (let b = top + 18; b < H; b += 16 + r() * 12) g.fillRect(o + x + 10, b, w - 20, 4);
              });
            }
            ridge(330, 40, 160, vgrad(lite, base, 280, H), 0.8);
          } else {
            ridge(300, 60, 220, vgrad(base, dark, 240, H), 0.9);
            for (let i = 0; i < 6; i++) {
              const x = r() * W;
              // oil derricks and radio masts on the dunes
              wrap((o) => {
                g.strokeStyle = dark;
                g.lineWidth = 3;
                const by = 300;
                g.beginPath();
                g.moveTo(o + x - 16, by);
                g.lineTo(o + x, by - 90);
                g.lineTo(o + x + 16, by);
                for (let k = 1; k < 5; k++) {
                  g.moveTo(o + x - 16 + k * 3, by - k * 18);
                  g.lineTo(o + x + 16 - k * 3, by - k * 18);
                }
                g.stroke();
                g.fillStyle = '#ef4444';
                g.fillRect(o + x - 2, by - 94, 4, 4);
              });
            }
            for (let i = 0; i < 5; i++) {
              const x = r() * W;
              wrap((o) => {
                // a rock arch
                g.fillStyle = dark;
                g.beginPath();
                g.moveTo(o + x, H);
                g.quadraticCurveTo(o + x + 10, 250, o + x + 70, 240);
                g.quadraticCurveTo(o + x + 130, 250, o + x + 140, H);
                g.lineTo(o + x + 110, H);
                g.quadraticCurveTo(o + x + 70, 280, o + x + 30, H);
                g.fill();
              });
            }
          }
        } else if (P === 'jungle') {
          if (!near) {
            ridge(200, 120, 190, vgrad(lite, base, 100, H), 0.9);
            ridge(260, 70, 150, vgrad(mix(th.far, th.fog, 0.58), base, 180, H), 0.8);
            // a waterfall in the hills
            for (let i = 0; i < 2; i++) {
              const x = r() * W;
              wrap((o) => {
                const gr = vgrad('rgba(255,255,255,0.75)', 'rgba(255,255,255,0.15)', 170, 330);
                g.fillStyle = gr;
                g.fillRect(o + x, 170, 14, 160);
                g.fillStyle = 'rgba(255,255,255,0.4)';
                g.beginPath();
                g.ellipse(o + x + 7, 330, 34, 8, 0, 0, Math.PI * 2);
                g.fill();
              });
            }
          } else {
            // an overgrown temple, then a wall of canopy
            const tx = r() * W;
            wrap((o) => {
              g.fillStyle = dark;
              for (let k = 0; k < 5; k++) g.fillRect(o + tx + k * 18, 200 + k * 24, 220 - k * 36, 26);
              g.fillRect(o + tx + 92, 170, 36, 32);
              g.fillStyle = 'rgba(250,204,21,0.5)';
              g.fillRect(o + tx + 104, 182, 12, 14);
            });
            for (let i = 0; i < 70; i++) {
              const x = r() * W;
              const rad = 26 + r() * 40;
              const y = 250 + r() * 70;
              wrap((o) => {
                g.fillStyle = r() < 0.5 ? base : dark;
                g.beginPath();
                g.arc(o + x, y, rad, 0, Math.PI * 2);
                g.fill();
              });
            }
            for (let i = 0; i < 14; i++) {
              const x = r() * W;
              const h = 120 + r() * 120;
              wrap((o) => {
                g.fillStyle = dark;
                g.fillRect(o + x - 4, H - h, 8, h);
                for (let k = 0; k < 6; k++) {
                  g.beginPath();
                  g.ellipse(o + x, H - h, 60, 12, (k / 6) * Math.PI + 0.2, 0, Math.PI);
                  g.fill();
                }
              });
            }
            g.fillStyle = dark;
            g.fillRect(0, 330, W, H - 330);
          }
        } else if (P === 'snow') {
          if (!near) {
            // jagged peaks: lit left faces, shaded right faces, snow caps
            for (let i = 0; i < 12; i++) {
              const x = r() * W;
              const w = 200 + r() * 260;
              const top = 40 + r() * 120;
              const px = x + w * (0.35 + r() * 0.3);
              wrap((o) => {
                poly([o + x, H, o + px, top, o + x + w, H], vgrad(lite, base, top, H));
                poly([o + px, top, o + x + w, H, o + px + 20, H], 'rgba(30,41,59,0.22)');
                poly([o + px, top, o + px - 34, top + 60, o + px - 12, top + 52, o + px + 4, top + 74, o + px + 22, top + 48, o + px + 40, top + 64], '#f8fafc');
              });
            }
          } else {
            ridge(270, 70, 180, vgrad(base, dark, 200, H), 0.8);
            for (let i = 0; i < 110; i++) {
              const x = r() * W;
              const h = 40 + r() * 50;
              const y = 290 + r() * 60;
              wrap((o) => {
                poly([o + x - h * 0.28, y, o + x, y - h, o + x + h * 0.28, y], dark);
                poly([o + x - h * 0.1, y - h * 0.62, o + x, y - h, o + x + h * 0.1, y - h * 0.62], 'rgba(248,250,252,0.85)');
              });
            }
            const dx = r() * W;
            wrap((o) => {
              // a radar station on the ridge
              g.fillStyle = mix(0xe2e8f0, th.fog, 0.3);
              g.beginPath();
              g.arc(o + dx, 236, 34, Math.PI, 0);
              g.fill();
              g.fillStyle = dark;
              g.fillRect(o + dx - 40, 236, 80, 30);
              g.fillStyle = '#ef4444';
              g.fillRect(o + dx - 2, 196, 4, 6);
            });
          }
        } else if (P === 'volcano') {
          if (!near) {
            for (let i = 0; i < 3; i++) {
              const x = i * (W / 3) + r() * 200;
              const w = 520 + r() * 200;
              const top = 70 + r() * 50;
              const cx = x + w / 2;
              wrap((o) => {
                poly([o + x, H, o + cx - 50, top, o + cx + 50, top, o + x + w, H], vgrad(base, dark, top, H));
                // crater glow and lava streaks
                const cg = g.createRadialGradient(o + cx, top, 0, o + cx, top, 140);
                cg.addColorStop(0, 'rgba(255,170,60,0.95)');
                cg.addColorStop(0.3, 'rgba(255,90,20,0.45)');
                cg.addColorStop(1, 'rgba(255,60,0,0)');
                g.fillStyle = cg;
                g.fillRect(o + cx - 140, top - 140, 280, 280);
                g.strokeStyle = 'rgba(255,120,30,0.85)';
                g.lineWidth = 4;
                for (let k = 0; k < 4; k++) {
                  g.beginPath();
                  let lx = o + cx + (r() - 0.5) * 60;
                  let ly = top + 4;
                  g.moveTo(lx, ly);
                  while (ly < H) {
                    lx += (r() - 0.5) * 30 + (lx - (o + cx)) * 0.06;
                    ly += 20 + r() * 20;
                    g.lineTo(lx, ly);
                  }
                  g.stroke();
                }
                // smoke column
                for (let k = 0; k < 8; k++) {
                  g.fillStyle = `rgba(40,20,18,${0.35 - k * 0.035})`;
                  g.beginPath();
                  g.arc(o + cx + Math.sin(k) * 20 + k * 12, top - 20 - k * 26, 34 + k * 8, 0, Math.PI * 2);
                  g.fill();
                }
              });
            }
          } else {
            ridge(290, 90, 120, vgrad(dark, '#0c0505', 200, H), 1);
            g.strokeStyle = 'rgba(255,110,20,0.9)';
            g.lineWidth = 5;
            for (let i = 0; i < 8; i++) {
              const x = r() * W;
              wrap((o) => {
                g.beginPath();
                g.moveTo(o + x, 300);
                g.bezierCurveTo(o + x + 40, 330, o + x - 30, 360, o + x + 20, H);
                g.stroke();
              });
            }
            const gl = vgrad('rgba(255,90,20,0)', 'rgba(255,90,20,0.55)', 300, H);
            g.fillStyle = gl;
            g.fillRect(0, 300, W, H - 300);
          }
        } else if (P === 'harbor') {
          if (!near) {
            g.fillStyle = vgrad(mix(0x1d6fa3, th.fog, 0.4), mix(0x1d6fa3, th.fog, 0.1), 300, H);
            g.fillRect(0, 300, W, H - 300);
            g.fillStyle = 'rgba(255,255,255,0.35)';
            for (let i = 0; i < 90; i++) g.fillRect(r() * W, 305 + r() * 90, 10 + r() * 30, 2);
            // islands, a lighthouse, cargo ships on the horizon
            for (let i = 0; i < 3; i++) {
              const x = r() * W;
              wrap((o) => {
                g.fillStyle = lite;
                g.beginPath();
                g.ellipse(o + x, 302, 180, 50, 0, Math.PI, 0);
                g.fill();
              });
            }
            const lx = r() * W;
            wrap((o) => {
              g.fillStyle = '#f8fafc';
              g.fillRect(o + lx, 200, 18, 102);
              g.fillStyle = '#ef4444';
              for (let k = 0; k < 3; k++) g.fillRect(o + lx, 214 + k * 30, 18, 12);
              const lg = g.createRadialGradient(o + lx + 9, 196, 0, o + lx + 9, 196, 50);
              lg.addColorStop(0, 'rgba(255,240,180,0.9)');
              lg.addColorStop(1, 'rgba(255,240,180,0)');
              g.fillStyle = lg;
              g.fillRect(o + lx - 50, 146, 120, 100);
            });
            for (let i = 0; i < 4; i++) {
              const x = r() * W;
              wrap((o) => {
                g.fillStyle = base;
                poly([o + x, 290, o + x + 200, 290, o + x + 185, 304, o + x + 12, 304], base);
                for (let k = 0; k < 6; k++) {
                  g.fillStyle = ['#c2410c', '#2563eb', '#16a34a', '#eab308'][Math.floor(r() * 4)];
                  g.fillRect(o + x + 24 + k * 24, 276, 22, 14);
                }
                g.fillStyle = base;
                g.fillRect(o + x + 160, 258, 26, 32);
              });
            }
          } else {
            // container cranes, stacks and warehouses on the docks
            g.fillStyle = dark;
            g.fillRect(0, 330, W, H - 330);
            for (let i = 0; i < 6; i++) {
              const x = r() * W;
              wrap((o) => {
                g.strokeStyle = mix(0xf97316, th.fog, 0.35);
                g.lineWidth = 7;
                g.beginPath();
                g.moveTo(o + x, 330);
                g.lineTo(o + x, 150);
                g.moveTo(o + x + 60, 330);
                g.lineTo(o + x + 60, 150);
                g.moveTo(o + x - 80, 150);
                g.lineTo(o + x + 170, 150);
                g.moveTo(o + x, 240);
                g.lineTo(o + x + 60, 240);
                g.moveTo(o + x, 150);
                g.lineTo(o + x + 30, 110);
                g.lineTo(o + x + 60, 150);
                g.stroke();
                g.fillStyle = '#ef4444';
                g.fillRect(o + x + 27, 104, 6, 6);
              });
            }
            for (let i = 0; i < 26; i++) {
              const x = r() * W;
              const rows = 1 + Math.floor(r() * 4);
              wrap((o) => {
                for (let k = 0; k < rows; k++) {
                  g.fillStyle = mix([0xc2410c, 0x2563eb, 0x15803d, 0xa16207, 0x64748b][Math.floor(r() * 5)], th.fog, 0.35);
                  g.fillRect(o + x, 316 - k * 18, 56, 17);
                }
              });
            }
          }
        } else {
          // NIGHT CITY: a dense skyline, lit windows, neon signs, blinking masts
          const on = near ? ['#fde68a', '#fef3c7', '#67e8f9', '#f0abfc'] : ['rgba(253,230,138,0.8)', 'rgba(103,232,249,0.7)', 'rgba(240,171,252,0.7)'];
          const count = near ? 34 : 60;
          for (let i = 0; i < count; i++) {
            const x = r() * W;
            const w = near ? 70 + r() * 110 : 40 + r() * 80;
            const h = near ? 140 + r() * 220 : 120 + r() * 230;
            const y = H - h;
            const col = near ? mix(th.far, 0x000000, 0.35 + r() * 0.2) : mix(th.far, th.fog, 0.25 + r() * 0.2);
            const spire = r() < 0.3;
            const sign = near && r() < 0.35;
            const signC = ['#f472b6', '#22d3ee', '#a78bfa', '#facc15'][Math.floor(r() * 4)];
            const seedW = Math.floor(r() * 1e6);
            wrap((o) => {
              g.fillStyle = col;
              g.fillRect(o + x, y, w, h);
              if (spire) {
                g.fillRect(o + x + w / 2 - 3, y - 50, 6, 50);
                g.fillStyle = '#ef4444';
                g.fillRect(o + x + w / 2 - 3, y - 56, 6, 6);
              }
              const keep = r;
              const rr = mulberry32(seedW);
              for (let yy = y + 8; yy < H - 6; yy += near ? 12 : 9)
                for (let xx = o + x + 5; xx < o + x + w - 5; xx += near ? 10 : 7) {
                  if (rr() > 0.42) continue;
                  g.fillStyle = on[Math.floor(rr() * on.length)];
                  g.fillRect(xx, yy, near ? 5 : 3, near ? 6 : 4);
                }
              void keep;
              if (sign) {
                g.fillStyle = signC;
                g.shadowColor = signC;
                g.shadowBlur = 18;
                g.fillRect(o + x + 8, y + 24, Math.min(60, w - 16), 16);
                g.shadowBlur = 0;
              }
            });
          }
          void windows;
        }
        // atmospheric haze toward the ground line so layers sit in the air
        g.fillStyle = vgrad('rgba(0,0,0,0)', near ? 'rgba(0,0,0,0)' : `${mix(th.fog, th.fog, 0)}55`, 200, H);
        g.fillRect(0, 0, W, H);
        bd.tex.needsUpdate = true;
      };
      scene.add(haze);
      const heavyBulletMat = own(new THREE.MeshBasicMaterial({ color: 0xffa94d }));
      const laserBoltMat = own(new THREE.MeshBasicMaterial({ color: 0xa5f3fc }));
      const foeBulletMat = own(new THREE.MeshBasicMaterial({ color: 0xff5236 }));
      const shellMat = own(new THREE.MeshStandardMaterial({ color: 0x2b2b2b, emissive: 0xff4d2d, emissiveIntensity: 0.6, roughness: 0.4, metalness: 0.5 }));
      const mslBody = own(new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.4, metalness: 0.5 }));
      const mslFoe = own(new THREE.MeshStandardMaterial({ color: 0x3f3f46, roughness: 0.4, metalness: 0.5 }));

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
      const sprite = (mat: THREE.SpriteMaterial, s: number, x = 0, y = 0, z = 0) => {
        const sp = new THREE.Sprite(mat);
        sp.scale.setScalar(s);
        sp.position.set(x, y, z);
        return sp;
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
            /** Where something at (x, y, z) stands: the ground, or a ledge it's at or above. */
      const floorAt = (x: number, y: number, z: number) => {
        let f = gY(x);
        for (const l of ledges) if (x >= l.x0 && x <= l.x1 && z >= l.z0 - 0.08 && z <= l.z1 + 0.08 && y >= l.y - 0.15 && l.y > f) f = l.y;
        return f;
      };
      const planTerrain = (s: number) => {
        const th = themeOf(s);
        const start = (s - 1) * STAGE_LEN;
        const end = s * STAGE_LEN;
        const arena = end - 18;
        const zs = zoneXs(s);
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
        const deck = (x0: number, x1: number, y: number, base: number, extra: Partial<Ledge> = {}) => {
          const l: Ledge = { x0, x1, y, base, stage: s, z0: Z_MIN - 0.15, z1: Z_MAX + 0.15, deck: true, ...extra };
          ledges.push(l);
          return l;
        };
        let x = start + (s === 1 ? 11 : 6);
        push(x, h);
        const R = th.rough;
        while (x < arena - 5) {
          // a battle screen: flat ground with low decks to fight from
          const zi = zs.findIndex((zx) => x >= zx - ARENA_W && x < zx + 0.6);
          if (zi >= 0) {
            const zx = zs[zi];
            if (x < zx - ARENA_W + 0.2) x = zx - ARENA_W;
            push(x, h);
            deck(zx - 11.2, zx - 8.2, h + 1.9, h);
            deck(zx - 4.6, zx - 1.4, h + 1.9, h);
            if (trng() < 0.6) ledges.push({ x0: zx - 8.6, x1: zx - 4.4, y: h + LEDGE_H * 2, base: h, stage: s, z0: LEDGE_Z0, z1: LEDGE_Z1 });
            x = zx + 0.6;
            push(x, h);
            // the fork: an on-ramp up to the HIGH ROAD, or stay on the LOW ROAD
            if (zi < zs.length - 1 && FORK_AFTER.includes(zi)) {
              const fe = zs[zi + 1] - ARENA_W - 2;
              const h0 = h;
              let mx = h;
              const fx = x;
              while (x < fe - 2) {
                const len = 3 + trng() * 2.5;
                h = THREE.MathUtils.clamp(h + (trng() - 0.5) * 1.0, h0 - 0.6, h0 + 0.6);
                x += len;
                push(x, h);
                mx = Math.max(mx, h);
              }
              mx = Math.max(mx, gY(fx), h);
              ledges.push({ x0: fx + 0.6, x1: fx + 2.8, y: h0 + 1.8, base: h0, stage: s, z0: Z_MIN - 0.15, z1: Z_MAX + 0.15, deck: true, ramp: zi });
              let dx = fx + 3.3;
              let dy = mx + 3.0;
              let first = true;
              while (dx < fe - 3) {
                const len = first ? 4.6 : 3.2 + trng() * 2.8;
                const x1 = Math.min(fe - 1, dx + len);
                deck(dx, x1, dy, h0, { hi: zi });
                const gap = 1.0 + trng() * (0.6 + Math.min(0.5, s * 0.06));
                dx = x1 + gap;
                dy = THREE.MathUtils.clamp(dy + (trng() - 0.5) * 1.0, mx + 3.0, mx + 3.7);
                first = false;
              }
              x = Math.max(x, fe);
              push(x, h);
            }
            continue;
          }
          const r = trng();
          if (r < 0.2 * R && h < 2.4) {
            x += 4 + trng() * 3;
            h = Math.min(3, h + 0.8 + trng() * 1.1);
            push(x, h);
          } else if (r < 0.38 * R && h > 0.5) {
            x += 4 + trng() * 3;
            h = Math.max(0, h - 0.8 - trng() * 1.2);
            push(x, h);
          } else if (r < 0.5 * R && h < 2.5) {
            // a cliff step up: needs a jump
            x += 0.03;
            h += 0.5 + trng() * 0.3;
            push(x, h);
          } else if (r < 0.62 * R && h > 0.9) {
            x += 0.03;
            h = Math.max(0, h - 0.6 - trng() * 0.7);
            push(x, h);
          } else {
            const len = 4.5 + trng() * 5;
            if (len > 5.5 && trng() < th.ledgeP) {
              if (trng() < 0.45) {
                // a platform right on your path: jump up through it, fight from on top
                deck(x + 0.9, x + Math.min(len - 0.9, 4.6), h + 1.9, h);
              } else {
                const lg: Ledge = { x0: x + 0.8, x1: x + len - 0.8, y: h + LEDGE_H, base: h, stage: s, z0: LEDGE_Z0, z1: LEDGE_Z1 };
                ledges.push(lg);
                if (lg.x1 - lg.x0 > 3.2 && trng() < 0.5) ledges.push({ x0: lg.x0 + 0.8, x1: lg.x1 - 0.8, y: lg.y + LEDGE_H, base: lg.y, stage: s, z0: LEDGE_Z0, z1: LEDGE_Z1 });
              }
            }
            x += len;
            push(x, h);
          }
        }
        push(Math.max(x + 0.5, arena), h);
        push(end + 8, h);
        planned = s;
      };

      // ---------------- zone chunks: terrain mesh + ledges + scenery, built a stage ahead
      interface Chunk {
        group: THREE.Group;
        far: THREE.Group;
        geos: THREE.BufferGeometry[];
        inst: THREE.InstancedMesh[];
      }
      const chunks = new Map<number, Chunk>();
      const buildChunk = (s: number) => {
        const ti = themeIdx(s);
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

        for (const l of ledges) {
          if (l.stage !== s) continue;
          const len = l.x1 - l.x0;
          const mid = (l.x0 + l.x1) / 2;
          if (l.deck) {
            // a deck right on the path: full depth, hazard edge, posts down to the ground
            const dz = l.z1 - l.z0;
            const zm = (l.z0 + l.z1) / 2;
            const hi = l.hi !== undefined;
            const slab = box(hi ? highDeckMat : tm.ledge, len, 0.26, dz, mid, l.y - 0.13, zm);
            slab.castShadow = quality.shadows;
            slab.receiveShadow = quality.shadows;
            group.add(slab, box(hazardMat, len, 0.1, 0.06, mid, l.y - 0.1, l.z1 + 0.01));
            group.add(box(hi ? routeHiMat : tm.accent, len, 0.04, 0.04, mid, l.y + 0.01, l.z1 - 0.03), box(hi ? routeHiMat : tm.accent, 0.05, 0.03, dz * 0.96, l.x0 + 0.03, l.y + 0.01, zm), box(hi ? routeHiMat : tm.accent, 0.05, 0.03, dz * 0.96, l.x1 - 0.03, l.y + 0.01, zm));
            for (const px of [l.x0 + 0.2, l.x1 - 0.2])
              for (const pz of [l.z0 + 0.25, l.z1 - 0.25]) {
                const gb = gY(px);
                const ph = l.y - 0.26 - gb;
                if (ph > 0.05) group.add(box(tm.post, 0.14, ph, 0.14, px, gb + ph / 2, pz));
              }
            if (len > 3.4) {
              const gb = gY(mid);
              const ph = l.y - 0.26 - gb;
              const brace = box(tm.post, 0.07, Math.hypot(len * 0.8, ph), 0.07, mid, gb + ph / 2, l.z0 + 0.25);
              brace.rotation.z = Math.atan2(len * 0.8, ph);
              if (ph > 0.3) group.add(brace);
            }
            if (hi) for (let k = l.x0 + 0.6; k < l.x1 - 0.3; k += 1.4) group.add(sprite(routeGlow, 0.5, k, l.y - 0.3, l.z1 + 0.05));
            if (l.ramp !== undefined) {
              // the fork signs: HIGH ROAD up the ramp, LOW ROAD straight on
              const sg1 = new THREE.Sprite(signHi);
              sg1.scale.set(2.2, 1.1, 1);
              sg1.position.set(l.x0 + 0.4, l.y + 2.0, l.z0 + 0.3);
              const sg2 = new THREE.Sprite(signLo);
              sg2.scale.set(1.9, 0.95, 1);
              sg2.position.set(l.x1 + 2.2, gY(l.x1 + 2.2) + 1.2, Z_MIN - 0.7);
              group.add(sg1, sg2);
            }
            continue;
          }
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
          const br = box(tm.post, 0.06, Math.hypot(len, ph) * 0.98, 0.06, mid, l.base + ph / 2, LEDGE_Z0 + 0.08);
          br.rotation.z = Math.atan2(len, ph) * (s % 2 ? 1 : -1);
          group.add(br);
        }
        // battle-screen gates: striped barrier posts that drop when the screen is clear
        for (const zx of zoneXs(s)) {
          const gb = gY(zx);
          group.add(box(hazardMat, 0.3, 2.6, 0.3, zx + 0.2, gb + 1.3, Z_MIN - 0.4), box(hazardMat, 0.3, 2.6, 0.3, zx + 0.2, gb + 1.3, Z_MAX + 0.4));
        }

        const r = mulberry32(1000 + s * 7);
        for (let x = a; x < b; x += 2 + r() * 3.2) addProp(group, th, tm, x, gY(x), -3.1 - r() * 3.8, r);
        // the far layer is its own group: only the current zone's horizon shows
        const far = new THREE.Group();
        for (let x = a - 30; x < b + 20; x += 9 + r() * 9) addFar(far, th, tm, x, -28 - r() * 14, r);
        // mid layer between the plateau and the horizon
        for (let x = a - 8; x < b + 8; x += 3.5 + r() * 4) addMid(far, th, tm, x, -12 - r() * 6, r);
        far.visible = s === stage;
        group.add(far);
        // ground scatter: pebbles, tufts, snow lumps or debris; rocks along the front lip
        const inst: THREE.InstancedMesh[] = [];
        const scatter = (geo: THREE.BufferGeometry, mat: THREE.Material, n: number, zA: number, zB: number, s0: number, s1: number, lift: number) => {
          const im = new THREE.InstancedMesh(geo, mat, n);
          const m4 = new THREE.Matrix4();
          const q = new THREE.Quaternion();
          const e = new THREE.Euler();
          const v = new THREE.Vector3();
          const sc = new THREE.Vector3();
          let k = 0;
          for (let i = 0; i < n; i++) {
            const x = a + r() * (b - a);
            const sz = s0 + r() * (s1 - s0);
            const z = zA + r() * (zB - zA);
            if (Math.abs(gY(x + 0.15) - gY(x - 0.15)) > 0.15) continue;
            v.set(x, gY(x) + sz * lift, z);
            e.set(0, r() * Math.PI * 2, 0);
            q.setFromEuler(e);
            sc.set(sz, sz * (0.5 + r() * 0.6), sz);
            m4.compose(v, q, sc);
            im.setMatrixAt(k++, m4);
          }
          im.count = k;
          im.instanceMatrix.needsUpdate = true;
          im.receiveShadow = quality.shadows;
          group.add(im);
          inst.push(im);
        };
        const P = th.props;
        scatter(rockGeo, tm.scatter, 80, -2.8, Z_FRONT - 0.1, 0.06, 0.18, 0.3);
        scatter(rockGeo, tm.face, 60, Z_FRONT - 0.3, Z_FRONT + 0.05, 0.2, 0.42, 0.12);
        if (P === 'jungle' || P === 'desert') scatter(coneGeo, tm.leaf, P === 'jungle' ? 150 : 50, -3, Z_FRONT - 0.1, 0.12, 0.32, 0.45);
        if (P === 'snow') scatter(sphGeo, tm.snowCap, 70, -3, Z_FRONT - 0.1, 0.2, 0.5, 0.05);
        if (P === 'volcano') scatter(rockGeo, lavaMat, 30, -3, Z_FRONT - 0.2, 0.05, 0.1, 0.3);
        if (P === 'city' || P === 'harbor') scatter(boxGeo, tm.b, 34, -2.8, Z_FRONT - 0.2, 0.08, 0.2, 0.4);
        group.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh && m !== top && m !== face && m.geometry !== discGeo) m.castShadow = quality.shadows && m.position.z > -5 && m.position.z < 0;
        });
        scene.add(group);
        chunks.set(s, { group, far, geos: [topG, faceG], inst });
      };
      const dropChunk = (s: number) => {
        const c = chunks.get(s);
        if (!c) return;
        scene.remove(c.group);
        c.geos.forEach((g) => g.dispose());
        c.inst.forEach((m) => m.dispose());
        chunks.delete(s);
      };

      function addProp(g: THREE.Group, th: Theme, tm: TM, x: number, y: number, z: number, r: () => number) {
        const k = r();
        const P = th.props;
        if (P === 'desert') {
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
        } else if (P === 'jungle') {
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
        } else if (P === 'snow') {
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
        } else if (P === 'volcano') {
          if (k < 0.35) {
            // lava pool with a glow
            const pool = mesh(discGeo, lavaMat, 1.6 + r() * 1.6, 1, 1, x, y + 0.02, z);
            pool.scale.y = 0.9 + r();
            pool.rotation.x = -Math.PI / 2;
            g.add(pool, sprite(glowOrange, 2.2, x, y + 0.4, z));
          } else if (k < 0.7) {
            const rk = mesh(rockGeo, tm.a, 1 + r() * 1.4, 0.8 + r() * 1.4, 1, x, y + 0.4, z);
            g.add(rk, box(lavaMat, 0.05, 0.6, 0.05, x - 0.2, y + 0.4, z + 0.45));
          } else {
            // dead tree
            const h = 1.8 + r() * 1.4;
            g.add(mesh(cylGeo, tm.leaf, 0.14, h, 0.14, x, y + h / 2, z));
            for (let q = 0; q < 3; q++) {
              const br = mesh(cylGeo, tm.leaf, 0.06, 0.8, 0.06, x, y + h * (0.5 + q * 0.18), z);
              br.rotation.z = (q % 2 ? 1 : -1) * (0.7 + r() * 0.4);
              br.translateY(0.35);
              g.add(br);
            }
          }
        } else if (P === 'harbor') {
          if (k < 0.5) {
            // stacked shipping containers
            const n = 1 + Math.floor(r() * 3);
            for (let q = 0; q < n; q++) {
              const c = box(r() < 0.5 ? tm.a : tm.b, 2.4, 1.15, 1.1, x + (q % 2) * 0.3, y + 0.58 + q * 1.16, z - 0.6);
              g.add(c);
            }
          } else if (k < 0.65) {
            // dock crane
            for (const dx2 of [-0.5, 0.5]) g.add(box(tm.accent, 0.14, 5.5, 0.14, x + dx2, y + 2.75, z - 1));
            g.add(box(tm.accent, 1.2, 0.2, 0.2, x, y + 5.5, z - 1), box(tm.accent, 4.5, 0.18, 0.18, x - 1.2, y + 5.8, z - 1), box(metal, 0.04, 2.2, 0.04, x - 2.8, y + 4.6, z - 1));
          } else {
            g.add(mesh(cylGeo, metal, 0.32, 0.5, 0.32, x, y + 0.25, z), mesh(cylGeo, metal, 0.42, 0.08, 0.42, x, y + 0.5, z));
          }
        } else {
          if (k < 0.45) {
            const h = 3 + r() * 5;
            const w = 1.6 + r() * 2;
            g.add(box(tm.win, w, h, 1.4, x, y + h / 2, z - 1.2), box(tm.a, w + 0.1, 0.2, 1.5, x, y + h + 0.1, z - 1.2));
          } else if (k < 0.75) {
            g.add(box(metalLight, 0.08, 2.6, 0.08, x, y + 1.3, z), box(metalLight, 0.6, 0.06, 0.08, x - 0.27, y + 2.6, z), box(tm.accent, 0.22, 0.08, 0.16, x - 0.55, y + 2.55, z));
          } else {
            g.add(box(tm.b, 1.4, 0.7, 0.3, x, y + 0.35, z), box(tm.accent, 1.42, 0.12, 0.31, x, y + 0.5, z));
          }
        }
      }
      function addMid(g: THREE.Group, th: Theme, tm: TM, x: number, z: number, r: () => number) {
        const P = th.props;
        const y0 = -1.6;
        if (P === 'desert') {
          if (r() < 0.6) g.add(mesh(sphGeo, tm.mid, 6 + r() * 6, 2.5 + r() * 2, 4, x, y0, z));
          else {
            const h = 3 + r() * 4;
            g.add(box(tm.mid, 1.4, h, 1.4, x, y0 + h / 2, z), mesh(coneGeo, tm.mid, 1.8, 1.2, 1.8, x, y0 + h + 0.6, z));
          }
        } else if (P === 'jungle') {
          const h = 5 + r() * 5;
          g.add(mesh(cylGeo, tm.mid, 0.35, h, 0.35, x, y0 + h / 2, z), mesh(sphGeo, tm.mid, 3 + r() * 2, 2.2 + r(), 2.6, x, y0 + h, z));
        } else if (P === 'snow') {
          const h = 4 + r() * 4;
          g.add(mesh(coneGeo, tm.mid, 2.2, h, 2.2, x, y0 + h / 2, z), mesh(coneGeo, tm.snowCap, 1.1, h * 0.35, 1.1, x, y0 + h * 0.85, z + 0.1));
        } else if (P === 'volcano') {
          const h = 3 + r() * 6;
          g.add(mesh(coneGeo, tm.mid, 1.6 + r() * 1.5, h, 1.6, x, y0 + h / 2, z));
          if (r() < 0.3) g.add(sprite(glowOrange, 3, x, y0 + 0.5, z + 0.5));
        } else if (P === 'harbor') {
          const h = 2.5 + r() * 3;
          const w = 4 + r() * 4;
          g.add(box(tm.mid, w, h, 3, x, y0 + h / 2, z), box(tm.mid, w + 0.4, 0.4, 3.4, x, y0 + h + 0.2, z));
        } else {
          const h = 5 + r() * 9;
          g.add(box(r() < 0.5 ? tm.win : tm.mid, 2 + r() * 2.5, h, 2, x, y0 + h / 2, z));
        }
      }
      function addFar(g: THREE.Group, th: Theme, tm: TM, x: number, z: number, r: () => number) {
        const P = th.props;
        if (P === 'desert') g.add(mesh(cyl6Geo, tm.far, 8 + r() * 8, 6 + r() * 6, 7, x, 1.5, z));
        else if (P === 'jungle') g.add(mesh(sphGeo, tm.far, 14 + r() * 10, 8 + r() * 6, 8, x, -1, z));
        else if (P === 'snow') {
          const h = 9 + r() * 9;
          const w = 10 + r() * 8;
          g.add(mesh(coneGeo, tm.far, w, h, 6, x, h / 2 - 1.5, z), mesh(coneGeo, tm.snowCap, w * 0.36, h * 0.36, 2.3, x, h * 0.82 - 1.5, z + 0.5));
        } else if (P === 'volcano') {
          const h = 10 + r() * 10;
          const w = 12 + r() * 8;
          g.add(mesh(coneGeo, tm.far, w, h, 7, x, h / 2 - 1.5, z), mesh(cylGeo, lavaMat, w * 0.12, 0.6, 1.4, x, h - 1.9, z + 0.4), sprite(glowOrange, 9, x, h - 1, z + 1));
        } else if (P === 'harbor') {
          // ships out at sea
          const w = 9 + r() * 8;
          g.add(box(tm.far, w, 1.6, 2.4, x, -0.8, z), box(tm.snowCap, w * 0.25, 1.8, 2, x + w * 0.25, 1, z), box(tm.accent, 0.4, 2.6, 0.4, x - w * 0.2, 1.3, z));
        } else {
          const h = 8 + r() * 16;
          g.add(box(tm.win, 3 + r() * 4, h, 3, x, h / 2 - 1.5, z));
        }
      }

      // ---------------- zone switching (sky, fog, lights, weather fade across)
      const bgCol = scene.background as THREE.Color;
      const fogCol = (scene.fog as THREE.FogExp2 | null)?.color;
      const tgt = { bg: new THREE.Color(), fog: new THREE.Color(), hs: new THREE.Color(), hg: new THREE.Color(), sun: new THREE.Color(), plain: new THREE.Color(), hemiI: 0.9, sunI: 2 };
      let night = 0;
      const applyTheme = (s: number, instant: boolean) => {
        const th = themeOf(s);
        for (const [k, c] of chunks) c.far.visible = k === s;
        cloudMat.color.setHex({ desert: 0xffffff, jungle: 0xdfe9df, snow: 0xe2e8f0, volcano: 0x4a2a24, harbor: 0xffffff, city: 0x6d5ba8 }[th.props]);
        cloudMat.opacity = th.props === 'city' ? 0.45 : th.props === 'volcano' ? 0.95 : 0.85;
        sunDiscMat.color.setHex({ desert: 0xfff1c1, jungle: 0xfffbe0, snow: 0xffffff, volcano: 0xff5a1f, harbor: 0xfff7e0, city: 0xdbe4ff }[th.props]);
        sunDisc.scale.setScalar(th.props === 'volcano' ? 24 : th.props === 'city' ? 7 : 14);
        paintSky(th);
        paintBackdrop(backFar, th, false, 900 + themeIdx(s) * 13);
        paintBackdrop(backNear, th, true, 1700 + themeIdx(s) * 17);
        tgt.bg.setHex(th.bg);
        tgt.fog.setHex(th.fog);
        tgt.hs.setHex(th.hemiSky);
        tgt.hg.setHex(th.hemiGround);
        tgt.sun.setHex(th.sunC);
        tgt.plain.setHex(th.plain ?? new THREE.Color(th.top).multiplyScalar(0.85).getHex());
        tgt.hemiI = th.hemiI;
        tgt.sunI = th.sunI;
        night = th.props === 'city' || th.props === 'volcano' ? 1 : 0;
        weatherKind = th.weather;
        wMat.color.setHex({ none: 0xffffff, snow: 0xffffff, embers: 0xff8a3d, rain: 0x93c5fd, dust: 0xe8c48d }[th.weather]);
        wMat.size = { none: 0.08, snow: 0.11, embers: 0.09, rain: 0.06, dust: 0.06 }[th.weather];
        wMat.blending = th.weather === 'embers' ? THREE.AdditiveBlending : THREE.NormalBlending;
        wMat.needsUpdate = true;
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

      // ---------------- enemy troopers (all share one rig, with a different kit)
      const buildTrooper = (kind: Kind, tm: TM) => {
        const g = new THREE.Group();
        const parts: Record<string, THREE.Object3D> = {};
        const leg = (z: number) => {
          const p = new THREE.Group();
          p.position.set(0, 0.86, z);
          p.add(mesh(capGeo, tm.uni, 0.17, 0.42, 0.17, 0, -0.3, 0), box(rubber, 0.22, 0.16, 0.17, -0.02, -0.79, 0), mesh(sphGeo, rubber, 0.16, 0.13, 0.17, -0.12, -0.81, 0), box(tm.uniDark, 0.17, 0.08, 0.18, 0, -0.62, 0), mesh(sphGeo, tm.uniDark, 0.12, 0.15, 0.16, -0.08, -0.44, 0));
          return p;
        };
        const lL = leg(0.11);
        const lR = leg(-0.11);
        const torso = new THREE.Group();
        torso.position.y = 0.9;
        const heavyKit = kind === 'shield';
        torso.add(
          mesh(capGeo, tm.uni, 0.4, 0.32, 0.32, 0, 0.32, 0),
          box(heavyKit ? metal : tm.uniDark, 0.34, 0.36, 0.42, -0.02, 0.36, 0),
          box(tm.uniDark, 0.08, 0.08, 0.2, -0.2, 0.42, 0.08),
          box(tm.uniDark, 0.08, 0.08, 0.2, -0.2, 0.28, -0.08),
          box(rubber, 0.36, 0.07, 0.42, 0, 0.06, 0),
          box(metalLight, 0.04, 0.05, 0.08, -0.19, 0.06, 0),
        );
        torso.add(
          mesh(helmGeo, heavyKit ? metal : tm.uniDark, 0.24, 0.16, 0.24, 0, 0.6, 0.2),
          mesh(helmGeo, heavyKit ? metal : tm.uniDark, 0.24, 0.16, 0.24, 0, 0.6, -0.2),
          box(rubber, 0.03, 0.44, 0.05, -0.22, 0.32, 0.1),
          box(rubber, 0.03, 0.44, 0.05, -0.22, 0.32, -0.1),
          mesh(cylGeo, tm.uniDark, 0.26, 0.08, 0.26, 0, 0.66, 0),
        );
        if (kind === 'soldier') torso.add(box(metal, 0.015, 0.55, 0.015, 0.3, 0.85, -0.1), mesh(sphGeo, red, 0.03, 0.03, 0.03, 0.3, 1.13, -0.1));
        if (kind !== 'jet') torso.add(box(tm.uniDark, 0.22, 0.42, 0.34, 0.24, 0.36, 0), mesh(cylGeo, tm.uni, 0.1, 0.34, 0.1, 0.26, 0.6, 0).rotateX(Math.PI / 2));
        const head = new THREE.Group();
        head.position.y = 0.78;
        head.add(mesh(sphGeo, skinMat, 0.3, 0.32, 0.3, 0, 0, 0), mesh(helmGeo, heavyKit ? metal : tm.uni, 0.4, 0.36, 0.4, 0, 0.02, 0), mesh(cylGeo, heavyKit ? metal : tm.uni, 0.44, 0.03, 0.44, 0, 0.03, 0));
        if (heavyKit) head.add(box(shieldWin, 0.05, 0.22, 0.3, -0.18, -0.02, 0));
        else head.add(box(tm.visor, 0.06, 0.07, 0.24, -0.14, 0.02, 0), box(tm.uniDark, 0.05, 0.08, 0.2, -0.14, -0.1, 0));
        torso.add(head);
        const aimP = new THREE.Group();
        aimP.position.set(0, 0.5, 0);
        const muzzle = sprite(kind === 'grenadier' ? glowOrange : glowRed, 0);
        if (kind === 'soldier' || kind === 'jet') {
          const rifle = new THREE.Group();
          rifle.position.set(-0.3, -0.06, 0.12);
          rifle.add(box(metal, 0.62, 0.09, 0.07), box(metal, 0.22, 0.11, 0.06, 0.38, -0.02, 0), box(metal, 0.07, 0.16, 0.05, -0.04, -0.1, 0), mesh(cylGeo, metal, 0.035, 0.32, 0.035, -0.46, 0.015, 0).rotateZ(Math.PI / 2), box(metalLight, 0.12, 0.03, 0.03, -0.05, 0.07, 0));
          muzzle.position.set(-0.66, 0.015, 0);
          rifle.add(muzzle);
          aimP.add(rifle, mesh(capGeo, tm.uni, 0.12, 0.34, 0.12, -0.18, -0.06, 0.16).rotateZ(Math.PI / 2 - 0.2), mesh(capGeo, tm.uni, 0.12, 0.3, 0.12, -0.1, -0.1, -0.12).rotateZ(Math.PI / 2 + 0.3), mesh(sphGeo, rubber, 0.11, 0.1, 0.11, -0.36, -0.08, 0.14));
          parts.rifle = rifle;
        } else if (kind === 'grenadier') {
          // throwing arm on the pivot, a grenade in hand, a bandolier of them
          const arm = new THREE.Group();
          arm.add(mesh(capGeo, tm.uni, 0.12, 0.34, 0.12, 0.05, 0.12, 0.2).rotateZ(-0.4), mesh(sphGeo, grenadeMat, 0.16, 0.18, 0.16, 0.18, 0.36, 0.2));
          muzzle.position.set(0.18, 0.36, 0.2);
          arm.add(muzzle);
          aimP.add(arm, mesh(capGeo, tm.uni, 0.12, 0.3, 0.12, -0.1, -0.15, -0.16).rotateZ(0.4));
          for (let q = 0; q < 3; q++) torso.add(mesh(sphGeo, grenadeMat, 0.1, 0.12, 0.1, -0.22, 0.5 - q * 0.12, -0.1 + q * 0.08));
          parts.rifle = arm;
        } else if (kind === 'rocket') {
          const tube = new THREE.Group();
          tube.position.set(0.05, 0.12, 0.2);
          tube.add(mesh(cylGeo, tm.tankDark, 0.17, 1.05, 0.17, 0, 0, 0).rotateZ(Math.PI / 2), mesh(coneGeo, grenadeMat, 0.17, 0.26, 0.17, -0.64, 0, 0).rotateZ(Math.PI / 2), mesh(cylGeo, metal, 0.22, 0.12, 0.22, 0.5, 0, 0).rotateZ(Math.PI / 2), box(metal, 0.06, 0.16, 0.05, -0.1, -0.14, 0));
          muzzle.position.set(-0.72, 0, 0);
          tube.add(muzzle);
          aimP.add(tube, mesh(capGeo, tm.uni, 0.12, 0.3, 0.12, -0.1, -0.05, 0.12).rotateZ(Math.PI / 2 - 0.3));
          parts.rifle = tube;
        } else {
          // riot shield in front, baton behind
          const sh = new THREE.Group();
          sh.position.set(-0.38, -0.2, 0.05);
          sh.add(box(shieldMat, 0.05, 1.05, 0.66), box(shieldWin, 0.06, 0.18, 0.4, 0, 0.28, 0), box(red, 0.06, 0.04, 0.5, 0, -0.35, 0));
          torso.add(sh);
          const baton = new THREE.Group();
          baton.position.set(0.05, 0.05, -0.2);
          baton.add(mesh(capGeo, tm.uni, 0.12, 0.3, 0.12, 0, -0.1, 0), box(rubber, 0.05, 0.6, 0.05, -0.05, 0.25, 0));
          muzzle.position.set(-0.05, 0.6, 0);
          baton.add(muzzle);
          aimP.add(baton);
          parts.shield = sh;
          parts.rifle = baton;
        }
        torso.add(aimP);
        if (kind === 'jet') {
          const pack = new THREE.Group();
          pack.position.set(0.24, 0.36, 0);
          pack.add(mesh(cylGeo, metalLight, 0.16, 0.5, 0.16, 0, 0, 0.1), mesh(cylGeo, metalLight, 0.16, 0.5, 0.16, 0, 0, -0.1), box(tm.tankDark, 0.12, 0.3, 0.3, -0.05, 0.05, 0));
          const fA = sprite(glowFlame, 0.45, 0, -0.42, 0.1);
          const fB = sprite(glowFlame, 0.45, 0, -0.42, -0.1);
          pack.add(fA, fB);
          torso.add(pack);
          parts.fA = fA;
          parts.fB = fB;
        }
        g.add(lL, lR, torso);
        Object.assign(parts, { lL, lR, torso, aimP, muzzle });
        return { g, parts };
      };

      // ---------------- the WAR SUIT: a two-legged mech, faces +z like your avatar
      const buildSuit = (parked: boolean, mw: MechW = 'vulcan') => {
        const g = new THREE.Group();
        const stripe = mechStripe[mw];
        const stripes: THREE.Mesh[] = [];
        const legs: THREE.Group[] = [];
        for (const x of [-0.38, 0.38]) {
          const hip = new THREE.Group();
          hip.position.set(x, 1.1, -0.05);
          const knee = new THREE.Group();
          knee.position.set(0, -0.55, 0.12);
          hip.add(box(suitDark, 0.24, 0.62, 0.26, 0, -0.27, 0.06), box(suitMat, 0.28, 0.32, 0.06, 0, -0.22, 0.2), mesh(cylGeo, metalLight, 0.05, 0.5, 0.05, 0, -0.3, -0.12), mesh(sphGeo, metal, 0.26, 0.26, 0.26), knee);
          knee.add(box(suitMat, 0.26, 0.56, 0.24, 0, -0.26, -0.08), box(suitDark, 0.32, 0.12, 0.56, 0, -0.56, 0.06), box(hazardMat, 0.33, 0.05, 0.1, 0, -0.5, 0.3), mesh(sphGeo, metal, 0.22, 0.22, 0.22), mesh(sphGeo, stripe, 0.14, 0.14, 0.12, 0, 0, 0.12));
          g.add(hip);
          legs.push(hip, knee);
        }
        const pod = new THREE.Group();
        pod.position.y = 1.45;
        pod.add(
          box(suitMat, 1.15, 0.62, 0.95, 0, 0, 0),
          box(stripe, 1.17, 0.1, 0.97, 0, -0.12, 0),
          box(suitDark, 1.0, 0.18, 0.6, 0, -0.38, -0.05),
          box(suitMat, 0.5, 0.2, 0.3, 0.42, 0.38, -0.28), // shoulder
        );
        const canopy = mesh(helmGeo, glass, 0.78, 0.62, 0.7, 0, 0.3, 0.05);
        pod.add(canopy);
        // armour detail: sloped front plate, hazard-striped skirts, headlights, exhausts, antenna, unit number
        const fp = box(suitMat, 0.9, 0.42, 0.12, 0, -0.02, 0.5);
        fp.rotation.x = 0.35;
        pod.add(
          fp,
          box(hazardMat, 0.04, 0.24, 0.74, 0.6, -0.1, 0),
          box(hazardMat, 0.04, 0.24, 0.74, -0.6, -0.1, 0),
          mesh(cylGeo, metal, 0.08, 0.5, 0.08, 0.26, 0.45, -0.45),
          mesh(cylGeo, metal, 0.08, 0.5, 0.08, 0.12, 0.45, -0.45),
          box(metal, 0.02, 0.7, 0.02, -0.2, 0.75, -0.42),
          mesh(sphGeo, red, 0.05, 0.05, 0.05, -0.2, 1.1, -0.42),
        );
        for (const hx of [-0.36, 0.36]) pod.add(mesh(cylGeo, lightMat, 0.12, 0.06, 0.12, hx, 0.14, 0.5).rotateX(Math.PI / 2), sprite(glowYellow, 0.3, hx, 0.14, 0.56));
        for (const sx of [1, -1]) {
          const n = new THREE.Mesh(numGeo, numMat);
          n.position.set(sx * 0.585, 0.12, -0.1);
          n.rotation.y = (sx * Math.PI) / 2;
          pod.add(n);
        }
        // missile pod on the back shoulder
        const mpod = new THREE.Group();
        mpod.position.set(-0.38, 0.45, -0.32);
        mpod.add(box(suitDark, 0.36, 0.3, 0.42));
        for (let q = 0; q < 4; q++) mpod.add(mesh(cylGeo, red, 0.07, 0.04, 0.07, -0.08 + (q % 2) * 0.16, 0.06 - Math.floor(q / 2) * 0.12, 0.22).rotateX(Math.PI / 2));
        pod.add(mpod);
        // vulcan cannon under the front
        const cannon = new THREE.Group();
        cannon.position.set(0.3, -0.18, 0.5);
        cannon.add(box(suitDark, 0.3, 0.26, 0.3));
        const gatling = new THREE.Group();
        gatling.position.z = 0.4;
        for (let q = 0; q < 3; q++) {
          const a = (q / 3) * Math.PI * 2;
          gatling.add(mesh(cylGeo, metal, 0.06, 0.6, 0.06, Math.cos(a) * 0.07, Math.sin(a) * 0.07, 0).rotateX(Math.PI / 2));
        }
        const muzzle = new THREE.Object3D();
        muzzle.position.z = 0.36;
        gatling.add(muzzle);
        const flash = new THREE.Sprite(flashStar);
        flash.scale.setScalar(0);
        flash.position.set(0, 0, 0.42);
        gatling.add(flash);
        cannon.add(gatling);
        // each slug's own main gun, mounted on the cannon arm (one shows at a time)
        const kits = {} as Record<MechW, THREE.Group>;
        {
          const k = (n: MechW) => (kits[n] = new THREE.Group());
          k('vulcan');
          k('cannon').add(mesh(cylGeo, metal, 0.2, 0.75, 0.2, 0, 0.12, 0.55).rotateX(Math.PI / 2), mesh(cylGeo, metalLight, 0.26, 0.12, 0.26, 0, 0.12, 0.92).rotateX(Math.PI / 2), box(mechStripe.cannon, 0.32, 0.2, 0.36, 0, 0.12, 0.12));
          k('flame').add(mesh(capGeo, mechStripe.flame, 0.22, 0.3, 0.22, 0.16, 0.12, -0.05).rotateX(Math.PI / 2), mesh(coneGeo, metal, 0.18, 0.22, 0.18, 0, 0.1, 0.72).rotateX(-Math.PI / 2), sprite(glowFlame, 0.3, 0, 0.1, 0.86));
          k('laser').add(box(wpnLight, 0.2, 0.2, 0.62, 0, 0.12, 0.5), sprite(glowCyan, 0.4, 0, 0.12, 0.84));
          for (const r of [0.38, 0.5, 0.62]) kits.laser.add(mesh(cylGeo, wpnCyan, 0.26, 0.04, 0.26, 0, 0.12, r).rotateX(Math.PI / 2));
          for (const n of MECH_LIST) {
            kits[n].visible = n === mw;
            cannon.add(kits[n]);
          }
        }
        pod.add(cannon);
        // hover thrusters
        const thr: THREE.Sprite[] = [];
        for (const x of [-0.35, 0.35]) {
          pod.add(mesh(cylGeo, metal, 0.18, 0.3, 0.18, x, -0.2, -0.55));
          const fl = sprite(glowFlame, 0, x, -0.45, -0.6);
          pod.add(fl);
          thr.push(fl);
        }
        const seat = new THREE.Group();
        seat.position.set(0, 0.0, 0.05);
        pod.add(seat);
        g.add(pod);
        let arrow: THREE.Sprite | null = null;
        if (parked) {
          arrow = sprite(glowYellow, 0.6, 0, 2.6, 0);
          g.add(arrow);
        }
        g.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh && m.material !== glass) m.castShadow = quality.shadows;
          if (m.isMesh && m.material === stripe) stripes.push(m);
        });
        // compact, Metal Slug sized
        g.scale.setScalar(0.72);
        /** repaint and re-arm for another slug type */
        const setType = (n: MechW) => {
          for (const m of stripes) m.material = mechStripe[n];
          for (const q of MECH_LIST) kits[q].visible = q === n;
          gatling.visible = n === 'vulcan';
        };
        setType(mw);
        return { g, legs, pod, cannon, gatling, muzzle, flash, thr, seat, arrow, mpod, setType };
      };

      // ---------------- enemies + bosses
      const buildFoe = (kind: Kind, s: number, bk?: BossKind) => {
        const tm = themeMats(themeIdx(s));
        let g = new THREE.Group();
        let parts: Record<string, THREE.Object3D> = {};
        const spin: THREE.Object3D[] = [];
        if (TROOP.has(kind)) {
          const t = buildTrooper(kind, tm);
          g = t.g;
          parts = t.parts;
        } else if (kind === 'drone') {
          g.add(mesh(sphGeo, metal, 0.7, 0.28, 0.6), mesh(sphGeo, tm.tank, 0.46, 0.2, 0.42, 0.04, 0.09, 0), mesh(sphGeo, red, 0.14, 0.14, 0.14, -0.33, -0.02, 0), sprite(glowRed, 0.35, -0.4, -0.02, 0));
          for (const [ax, az] of [
            [0.42, 0.42],
            [-0.42, 0.42],
            [0.42, -0.42],
            [-0.42, -0.42],
          ]) {
            const arm = box(metal, 0.06, 0.04, 0.64, ax / 2, 0.06, az / 2);
            arm.rotation.y = Math.atan2(ax, az);
            const rot = mesh(discGeo, rotorMat, 0.62, 0.62, 1, ax, 0.14, az);
            rot.rotation.x = -Math.PI / 2;
            g.add(arm, mesh(cylGeo, metalLight, 0.1, 0.1, 0.1, ax, 0.08, az), rot);
            spin.push(rot);
          }
          const bomb = mesh(capGeo, tm.tankDark, 0.14, 0.14, 0.14, 0, -0.22, 0);
          g.add(bomb, box(metal, 0.5, 0.03, 0.03, 0, -0.2, 0.16), box(metal, 0.5, 0.03, 0.03, 0, -0.2, -0.16));
          parts.bomb = bomb;
        } else if (kind === 'tank' || (kind === 'boss' && bk === 'tank')) {
          const boss = kind === 'boss';
          for (const z of [0.5, -0.5]) {
            g.add(box(rubber, 2.4, 0.44, 0.3, 0, 0.24, z));
            for (let i = 0; i < 5; i++) {
              const wh = mesh(cylGeo, metalLight, 0.3, 0.32, 0.3, -0.9 + i * 0.45, 0.22, z + Math.sign(z) * 0.02);
              wh.rotation.x = Math.PI / 2;
              g.add(wh);
              spin.push(wh);
            }
            g.add(box(tm.tankDark, 2.5, 0.1, 0.34, 0, 0.5, z));
          }
          g.add(box(tm.tank, 2.1, 0.42, 1.0, 0.05, 0.62, 0));
          const glacis = box(tm.tank, 0.55, 0.4, 1.0, -1.1, 0.6, 0);
          glacis.rotation.z = -0.6;
          g.add(glacis, box(tm.tankDark, 0.3, 0.2, 0.5, 0.95, 0.7, 0));
          const turret = new THREE.Group();
          turret.position.set(0.15, 0.98, 0);
          turret.add(mesh(cyl6Geo, tm.tank, 1.1, 0.42, 0.95), box(tm.tankDark, 0.5, 0.2, 0.9, 0.55, -0.02, 0));
          const cmdr = new THREE.Group();
          cmdr.position.set(0.15, 0.3, 0.15);
          cmdr.add(mesh(sphGeo, skinMat, 0.18, 0.2, 0.18, 0, 0.06, 0), mesh(helmGeo, tm.uniDark, 0.24, 0.2, 0.24, 0, 0.1, 0), box(tm.visor, 0.04, 0.04, 0.14, -0.09, 0.08, 0));
          turret.add(mesh(cylGeo, tm.tankDark, 0.34, 0.08, 0.34, 0.15, 0.24, 0.15), cmdr, box(metal, 0.03, 0.9, 0.03, 0.4, 0.55, -0.3));
          const pivot = new THREE.Group();
          pivot.position.set(-0.45, 0.04, 0);
          for (const bz of boss ? [0.16, -0.16] : [0]) pivot.add(mesh(cylGeo, metal, 0.13, 1.3, 0.13, -0.65, 0, bz).rotateZ(Math.PI / 2), box(metal, 0.2, 0.17, 0.17, -1.32, 0, bz));
          const muzzle = sprite(glowOrange, 0, -1.45, 0, 0);
          pivot.add(muzzle);
          turret.add(pivot);
          g.add(turret, box(tm.accent, 0.24, 0.24, 0.02, 0.3, 0.64, 0.51));
          g.add(mesh(cylGeo, metal, 0.1, 0.35, 0.1, 1.05, 0.95, 0.3), mesh(cylGeo, metal, 0.1, 0.35, 0.1, 1.05, 0.95, -0.3), box(tm.tankDark, 0.7, 0.16, 0.12, 0.2, 0.78, 0.56), box(metal, 0.5, 0.06, 0.08, -0.4, 0.86, 0.56), box(tm.tankDark, 0.7, 0.16, 0.12, 0.2, 0.78, -0.56));
          for (const sz of [0.36, -0.36]) turret.add(mesh(cylGeo, tm.tankDark, 0.08, 0.22, 0.08, -0.3, 0.14, sz).rotateZ(0.9));
          turret.add(box(hazardMat, 0.04, 0.12, 0.92, -0.56, 0.0, 0));
          Object.assign(parts, { turret, pivot, muzzle, cmdr });
          if (boss) {
            g.add(box(tm.tankDark, 2.5, 0.3, 0.06, 0, 0.45, 0.68), box(tm.tankDark, 2.5, 0.3, 0.06, 0, 0.45, -0.68), box(red, 2.5, 0.05, 0.065, 0, 0.5, 0.69), mesh(sphGeo, red, 0.12, 0.12, 0.12, -1.25, 0.72, 0.42), mesh(sphGeo, red, 0.12, 0.12, 0.12, -1.25, 0.72, -0.42));
            const mg = new THREE.Group();
            mg.position.set(-0.2, 0.34, -0.25);
            const mgGlow = sprite(glowRed, 0, -0.6, 0, 0);
            mg.add(box(metal, 0.2, 0.16, 0.16), mesh(cylGeo, metal, 0.05, 0.5, 0.05, -0.32, 0, 0).rotateZ(Math.PI / 2), mgGlow);
            const pod = box(tm.tankDark, 0.5, 0.3, 0.5, 0.5, 0.35, 0.25);
            const podGlow = sprite(glowRed, 0, 0.5, 0.6, 0.25);
            turret.add(mg, pod, podGlow);
            g.add(mesh(sphGeo, coreMat, 0.3, 0.3, 0.3, 0.95, 0.95, 0), box(hazardMat, 2.5, 0.12, 0.07, 0, 0.32, 0.69));
            Object.assign(parts, { mg, mgGlow, podGlow });
            g.scale.setScalar(1.8);
          }
        } else if (kind === 'boss' && bk === 'heli') {
          // SKY REAPER: attack gunship, faces -x
          g.add(mesh(capGeo, tm.tank, 0.8, 1.5, 0.8, 0, 0.55, 0).rotateZ(Math.PI / 2), mesh(sphGeo, glass, 0.75, 0.5, 0.62, -1.05, 0.6, 0), box(tm.tankDark, 2.2, 0.24, 0.24, 1.9, 0.62, 0), box(tm.tankDark, 0.36, 0.7, 0.07, 2.95, 0.9, 0), box(red, 1.6, 0.05, 0.82, 0, 0.32, 0));
          const tail = mesh(discGeo, rotorMat, 0.9, 0.9, 1, 2.95, 0.9, 0.1);
          g.add(tail);
          spin.push(tail);
          const mast = mesh(cylGeo, metal, 0.12, 0.35, 0.12, 0, 1.12, 0);
          const rotor = new THREE.Group();
          rotor.position.set(0, 1.3, 0);
          const disc = mesh(discGeo, rotorMat, 5.2, 5.2, 1);
          disc.rotation.x = -Math.PI / 2;
          rotor.add(disc, box(metal, 5.0, 0.03, 0.18), box(metal, 0.18, 0.03, 5.0));
          g.add(mast, rotor);
          parts.rotor = rotor;
          // stub wings + rocket pods
          g.add(box(tm.tankDark, 0.5, 0.07, 2.1, -0.1, 0.4, 0));
          for (const z of [0.95, -0.95]) g.add(mesh(cylGeo, metal, 0.24, 0.7, 0.24, -0.15, 0.3, z).rotateZ(Math.PI / 2), mesh(cylGeo, red, 0.18, 0.04, 0.18, -0.5, 0.3, z).rotateZ(Math.PI / 2));
          const podGlow = sprite(glowRed, 0, -0.6, 0.3, 0);
          const muzzle = sprite(glowOrange, 0, -1.5, 0.1, 0);
          g.add(podGlow, muzzle, mesh(cylGeo, metal, 0.12, 0.45, 0.12, -1.4, 0.15, 0).rotateZ(Math.PI / 2));
          for (const z of [0.4, -0.4]) g.add(box(metal, 1.8, 0.05, 0.06, -0.1, -0.15, z), box(metal, 0.05, 0.4, 0.05, -0.5, 0.05, z), box(metal, 0.05, 0.4, 0.05, 0.4, 0.05, z));
          g.add(mesh(sphGeo, coreMat, 0.36, 0.26, 0.36, 0, 0.12, 0), box(hazardMat, 0.3, 0.3, 0.02, 2.95, 0.9, 0.04));
          Object.assign(parts, { podGlow, muzzle });
          g.scale.setScalar(1.25);
        } else if (kind === 'boss' && bk === 'walker') {
          // FROST TITAN: a two-legged assault walker
          const legs: THREE.Group[] = [];
          for (const z of [0.72, -0.72]) {
            const hip = new THREE.Group();
            hip.position.set(0.1, 2.45, z);
            const knee = new THREE.Group();
            knee.position.set(0.25, -1.15, 0);
            hip.add(box(tm.tankDark, 0.45, 1.25, 0.45, 0.12, -0.58, 0).rotateZ(-0.2), mesh(sphGeo, metal, 0.5, 0.5, 0.5), knee);
            knee.add(box(tm.tank, 0.42, 1.2, 0.42, -0.1, -0.6, 0).rotateZ(0.15), mesh(sphGeo, metal, 0.42, 0.42, 0.42), box(tm.tankDark, 1.1, 0.26, 0.7, -0.15, -1.2, 0));
            g.add(hip);
            legs.push(hip);
          }
          const torso = new THREE.Group();
          torso.position.y = 3.05;
          torso.add(box(tm.tank, 1.8, 1.15, 1.6), box(tm.tankDark, 0.4, 0.9, 1.4, -0.95, -0.05, 0).rotateZ(0.3), box(tm.tankDark, 0.62, 0.42, 0.62, -0.6, 0.72, 0), box(red, 0.06, 0.08, 0.46, -0.92, 0.74, 0));
          // arm cannon (z+), laser arm (z-), shoulder missile pods
          torso.add(mesh(cylGeo, metal, 0.36, 1.5, 0.36, -0.85, -0.25, 1.0).rotateZ(Math.PI / 2), box(tm.tankDark, 0.6, 0.5, 0.5, 0, -0.2, 1.0), mesh(cylGeo, metalLight, 0.22, 1.3, 0.22, -0.75, -0.3, -1.0).rotateZ(Math.PI / 2), box(tm.tankDark, 0.5, 0.45, 0.45, 0, -0.25, -1.0));
          for (const z of [0.5, -0.5]) {
            torso.add(box(tm.tankDark, 0.7, 0.42, 0.5, 0.3, 0.8, z));
            for (let q = 0; q < 3; q++) torso.add(mesh(cylGeo, red, 0.08, 0.04, 0.08, 0.1 + q * 0.18, 1.02, z).rotateX(0));
          }
          const muzzle = sprite(glowOrange, 0, -1.7, -0.25, 1.0);
          const mgGlow = sprite(glowRed, 0, -1.5, -0.3, -1.0);
          const podGlow = sprite(glowRed, 0, 0.3, 1.2, 0);
          torso.add(muzzle, mgGlow, podGlow, mesh(sphGeo, coreMat, 0.38, 0.38, 0.3, -0.92, 0.1, 0), box(hazardMat, 0.05, 0.2, 1.62, -0.9, -0.52, 0));
          g.add(torso);
          Object.assign(parts, { torso, muzzle, mgGlow, podGlow, hipA: legs[0], hipB: legs[1] });
        } else if (kind === 'boss' && bk === 'crab') {
          // MAGMA CRAB: wide armoured crab, glowing seams
          g.add(mesh(sphGeo, crabMat, 2.4, 1.0, 2.0, 0, 1.1, 0), mesh(sphGeo, crabDark, 2.0, 0.55, 1.7, 0.1, 1.45, 0), box(lavaMat, 1.6, 0.05, 1.5, 0.1, 1.1, 0));
          for (const z of [0.35, -0.35]) g.add(mesh(cylGeo, crabDark, 0.08, 0.5, 0.08, -0.85, 1.65, z), mesh(sphGeo, red, 0.18, 0.18, 0.18, -0.85, 1.92, z));
          const claws: THREE.Group[] = [];
          for (const z of [1.0, -1.0]) {
            const arm = new THREE.Group();
            arm.position.set(-0.8, 1.0, z);
            const pinA = box(crabMat, 0.9, 0.22, 0.32, -0.95, 0.15, 0);
            pinA.rotation.z = 0.25;
            const pinB = box(crabDark, 0.8, 0.18, 0.3, -0.9, -0.15, 0);
            pinB.rotation.z = -0.25;
            arm.add(box(crabDark, 0.8, 0.26, 0.26, -0.3, 0, 0), mesh(sphGeo, crabMat, 0.6, 0.5, 0.5, -0.65, 0, 0), pinA, pinB);
            g.add(arm);
            claws.push(arm);
          }
          for (let q = 0; q < 3; q++)
            for (const sz of [1, -1]) {
              const lg = box(crabDark, 0.12, 1.3, 0.12, 0.3 - q * 0.5, 0.55, sz * 1.25);
              lg.rotation.x = sz * 0.75;
              g.add(lg);
              spin.push(lg);
            }
          const muzzle = sprite(glowOrange, 0, -1.25, 1.15, 0);
          const mgGlow = sprite(glowRed, 0, -2.1, 0.8, 0);
          g.add(muzzle, mgGlow);
          Object.assign(parts, { muzzle, mgGlow, clawA: claws[0], clawB: claws[1] });
        } else if (kind === 'crate') {
          g.add(box(crateMat, 0.8, 0.8, 0.8, 0, 0.4, 0));
          for (const y of [0.08, 0.72]) g.add(box(crateDark, 0.82, 0.09, 0.82, 0, y, 0));
          const x1 = box(crateDark, 0.08, 1.05, 0.02, 0, 0.4, 0.41);
          x1.rotation.z = Math.PI / 4;
          const x2 = x1.clone();
          x2.rotation.z = -Math.PI / 4;
          g.add(x1, x2);
        } else if (kind === 'hostage') {
          const body = mesh(capGeo, ropeMat, 0.36, 0.32, 0.34, 0, 0.55, 0);
          const rope = box(crateDark, 0.46, 0.08, 0.46, 0, 0.6, 0);
          const help = sprite(glowYellow, 0.35, 0, 1.55, 0);
          g.add(box(crateMat, 0.12, 1.4, 0.12, 0.2, 0.7, -0.15), body, mesh(sphGeo, skinMat, 0.3, 0.32, 0.3, 0, 1.05, 0), rope, box(beardMat, 0.2, 0.12, 0.16, -0.08, 0.95, 0), help);
          Object.assign(parts, { rope, body, help });
        }
        g.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh && m.material !== rotorMat && m.material !== glass) m.castShadow = quality.shadows;
        });
        scene.add(g);
        return { mesh: g, parts, spin };
      };

      const DROP_COL: Record<Drop, number> = { H: 0xf97316, R: 0xef4444, F: 0xfb923c, S: 0xa855f7, L: 0x22d3ee, C: 0x4ade80, G: 0x65a30d, bombs: 0x22c55e, heart: 0xf43f5e, shield: 0x38bdf8, rapid: 0xfacc15, power: 0xdc2626, speed: 0x0ea5e9, mech: 0xa3e635 };
      const pickupMats = Object.fromEntries(Object.entries(DROP_COL).map(([k, c]) => [k, own(new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.85 }))])) as unknown as Record<Drop, THREE.Material>;
      const letter = (ch: string) =>
        own(
          new THREE.SpriteMaterial({
            map: canvasTex(
              64,
              64,
              (g) => {
                g.font = '900 46px system-ui';
                g.textAlign = 'center';
                g.textBaseline = 'middle';
                g.fillStyle = '#fff';
                g.fillText(ch, 32, 36);
              },
              false,
            ),
            depthTest: false,
          }),
        );
      const letters: Record<Drop, THREE.SpriteMaterial> = { H: letter('H'), R: letter('R'), F: letter('F'), S: letter('S'), L: letter('L'), C: letter('C'), G: letter('G'), bombs: letter('B'), heart: letter('♥'), shield: letter('◎'), rapid: letter('⚡'), power: letter('P'), speed: letter('»'), mech: letter('M') };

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
      scene.add(myShadow);
      const gun = new THREE.Group();
      const muzzle = new THREE.Object3D();
      muzzle.position.set(0, -0.86, 0.04);
      const flashS = new THREE.Sprite(flashStar);
      flashS.scale.setScalar(0);
      gun.add(muzzle, flashS);
      me.rightArm.add(gun);
      // a real model for every weapon (barrels run down the arm, -y)
      const TIP: Record<Weapon, number> = { pistol: -0.86, H: -1.16, R: -1.42, F: -1.12, S: -1.2, L: -1.14, C: -1.12, G: -1.1 };
      const wModels = {} as Record<Weapon, THREE.Group>;
      {
        const G = () => new THREE.Group();
        const pistol = G();
        pistol.add(box(metal, 0.1, 0.42, 0.14, 0, -0.62, 0.04), box(metal, 0.06, 0.12, 0.16, 0, -0.55, 0.14), box(metalLight, 0.03, 0.22, 0.03, 0, -0.66, -0.04));
        const H = G();
        H.add(box(metal, 0.15, 0.36, 0.18, 0, -0.62, 0.04), mesh(cylGeo, metalLight, 0.11, 0.4, 0.11, 0, -0.98, 0.04), mesh(cylGeo, metal, 0.05, 0.18, 0.05, 0, -1.1, 0.04), mesh(cylGeo, wpnOrange, 0.25, 0.1, 0.25, 0, -0.62, -0.13).rotateX(Math.PI / 2), box(metal, 0.04, 0.14, 0.1, 0, -0.52, 0.16));
        const R = G();
        R.add(mesh(cylGeo, grenadeMat, 0.17, 0.95, 0.17, 0, -0.82, 0.1), mesh(coneGeo, red, 0.15, 0.24, 0.15, 0, -1.4, 0.1).rotateZ(Math.PI), mesh(cylGeo, metal, 0.22, 0.08, 0.22, 0, -0.36, 0.1), box(metal, 0.05, 0.12, 0.06, 0, -0.64, 0.22), box(wpnLight, 0.04, 0.16, 0.06, 0.09, -0.72, 0.18));
        const F = G();
        F.add(box(metal, 0.13, 0.3, 0.16, 0, -0.6, 0.04), mesh(cylGeo, metalLight, 0.08, 0.36, 0.08, 0, -0.9, 0.04), mesh(coneGeo, metal, 0.13, 0.12, 0.13, 0, -1.06, 0.04).rotateZ(Math.PI), mesh(capGeo, wpnOrange, 0.17, 0.22, 0.17, 0, -0.58, -0.15), sprite(glowFlame, 0.16, 0, -1.12, 0.04));
        const S = G();
        S.add(box(wpnPurple, 0.12, 0.3, 0.16, 0, -0.58, 0.04), mesh(cylGeo, metal, 0.07, 0.62, 0.07, 0, -0.94, 0.08), mesh(cylGeo, metal, 0.06, 0.5, 0.06, 0, -0.9, -0.01), box(rubber, 0.1, 0.16, 0.13, 0, -0.92, -0.03), box(wpnPurple, 0.08, 0.2, 0.1, 0, -0.36, 0.0));
        const L = G();
        L.add(box(wpnLight, 0.13, 0.52, 0.17, 0, -0.74, 0.04), box(metal, 0.06, 0.2, 0.08, 0, -1.04, 0.04), sprite(glowCyan, 0.18, 0, -1.14, 0.04));
        for (const yy of [-0.82, -0.92, -1.02]) L.add(mesh(cylGeo, wpnCyan, 0.17, 0.035, 0.21, 0, yy, 0.04));
        const C = G();
        C.add(box(metal, 0.14, 0.42, 0.18, 0, -0.66, 0.04), mesh(cylGeo, pickupMats.C, 0.09, 0.3, 0.09, 0, -0.98, 0.04), mesh(sphGeo, pickupMats.C, 0.16, 0.16, 0.16, 0, -0.62, -0.1), sprite(glowCyan, 0.14, 0, -1.1, 0.04));
        const GL = G();
        GL.add(box(metal, 0.13, 0.3, 0.16, 0, -0.56, 0.04), mesh(cylGeo, grenadeMat, 0.28, 0.26, 0.28, 0, -0.78, 0.04).rotateZ(Math.PI / 2), mesh(cylGeo, metal, 0.13, 0.34, 0.13, 0, -1.0, 0.04), box(metal, 0.05, 0.12, 0.08, 0, -0.48, 0.16));
        Object.assign(wModels, { pistol, H, R, F, S, L, C, G: GL });
        for (const m of Object.values(wModels)) {
          m.visible = false;
          m.traverse((o) => {
            if ((o as THREE.Mesh).isMesh) o.castShadow = quality.shadows;
          });
          gun.add(m);
        }
        pistol.visible = true;
      }
      const knife = new THREE.Group();
      knife.add(box(rubber, 0.05, 0.14, 0.06, 0, -0.56, 0.04), box(metalLight, 0.025, 0.36, 0.08, 0, -0.8, 0.06));
      knife.visible = false;
      me.leftArm.add(knife);
      const slash = new THREE.Sprite(slashMat);
      slash.visible = false;
      scene.add(slash);
      const bubble = new THREE.Mesh(sphGeo, bubbleMat);
      bubble.scale.set(1.4, 2.1, 1.4);
      bubble.visible = false;
      scene.add(bubble);
      const suit = buildSuit(false);
      suit.g.visible = false;
      body.add(suit.g);

      const laser = new THREE.Mesh(own(new THREE.PlaneGeometry(1, 0.22)), laserMat);
      laser.visible = false;
      scene.add(laser);
      const reticle = new THREE.Sprite(reticleMat);
      reticle.visible = false;
      reticle.renderOrder = 10;
      scene.add(reticle);
      const lockS = new THREE.Sprite(lockMat);
      lockS.visible = false;
      lockS.renderOrder = 10;
      scene.add(lockS);

      const particles = new ParticleBursts(engine);

      // ---- explosion FX: fireballs, shock rings and smoke puffs from small pools
      interface Fx {
        o: THREE.Mesh | THREE.Sprite;
        mat: THREE.MeshBasicMaterial | THREE.SpriteMaterial;
        t: number;
        life: number;
        r: number;
        kind: 0 | 1 | 2;
        vx: number;
        vy: number;
      }
      const fxPool: Fx[] = [];
      const mkFx = (kind: 0 | 1 | 2) => {
        let o: THREE.Mesh | THREE.Sprite;
        let mat: THREE.MeshBasicMaterial | THREE.SpriteMaterial;
        if (kind === 0) {
          mat = own(new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
          o = new THREE.Mesh(sphGeo, mat);
        } else if (kind === 1) {
          mat = own(new THREE.MeshBasicMaterial({ color: 0xffe0a0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
          o = new THREE.Mesh(ringGeo, mat);
        } else {
          const sm = own(new THREE.SpriteMaterial({ map: smokeTex, color: 0x52525b, transparent: true, depthWrite: false }));
          mat = sm;
          o = new THREE.Sprite(sm);
        }
        o.visible = false;
        scene.add(o);
        fxPool.push({ o, mat, t: 0, life: 1, r: 1, kind, vx: 0, vy: 0 });
      };
      for (let i = 0; i < 12; i++) mkFx(0);
      for (let i = 0; i < 8; i++) mkFx(1);
      for (let i = 0; i < 28; i++) mkFx(2);
      const takeFx = (kind: 0 | 1 | 2) => {
        let best: Fx | null = null;
        for (const f of fxPool) {
          if (f.kind !== kind) continue;
          if (!f.o.visible) return f;
          if (!best || f.t / f.life > best.t / best.life) best = f;
        }
        return best!;
      };
      const fxBurst = (x: number, y: number, z: number, big: boolean) => {
        const r = big ? 1.5 : 0.8;
        const b = takeFx(0);
        Object.assign(b, { t: 0, life: big ? 0.45 : 0.3, r });
        b.o.position.set(x, y, z + 0.3);
        b.o.visible = true;
        const ring = takeFx(1);
        Object.assign(ring, { t: 0, life: 0.32, r: r * 1.6 });
        ring.o.position.set(x, y, z + 0.35);
        ring.o.visible = true;
        for (let i = 0; i < (big ? 5 : 3); i++) {
          const sm = takeFx(2);
          Object.assign(sm, { t: 0, life: 1 + Math.random() * 0.6, r: r * (0.8 + Math.random() * 0.6), vx: (Math.random() - 0.5) * 0.8, vy: 0.5 + Math.random() * 0.6 });
          sm.o.position.set(x + (Math.random() - 0.5) * r * 0.6, y + Math.random() * 0.3, z + 0.1);
          sm.o.visible = true;
        }
      };
      const tickFx = (dt: number) => {
        for (const f of fxPool) {
          if (!f.o.visible) continue;
          f.t += dt;
          const k = f.t / f.life;
          if (k >= 1) {
            f.o.visible = false;
            continue;
          }
          if (f.kind === 0) {
            f.o.scale.setScalar(f.r * (0.35 + k * 0.8));
            f.mat.opacity = 1 - k;
            f.mat.color.setHSL(0.13 - k * 0.11, 1, 0.65 - k * 0.25);
          } else if (f.kind === 1) {
            f.o.scale.setScalar(f.r * (0.2 + k * 1.6));
            f.mat.opacity = (1 - k) * 0.8;
          } else {
            f.o.scale.setScalar(f.r * (0.6 + k * 1.2));
            f.mat.opacity = 0.6 * (1 - k) * Math.min(1, k * 6);
            f.o.position.x += f.vx * dt;
            f.o.position.y += f.vy * dt;
          }
        }
      };

      // ---------------- state
      let rng = mulberry32(1);
      let book = new ScoreBook();
      let playing = false;
      const p = { dashT: 0, dashCd: 0, dashDx: 0, dashDz: 0, mech: 'vulcan' as MechW, mechT: 0, rapidT: 0, powerT: 0, speedT: 0, x: 0, y: 0, z: 0, vy: 0, face: 1, hearts: HEARTS, inv: 0, bombs: 3, weapon: 'pistol' as Weapon, ammo: 0, cool: 0, mcool: 0, run: 0, moving: false, fireT: 0, ground: true, stepT: 0, suit: 0, missiles: 0, hover: 0, ejectT: 0, shield: 0, spinG: 0, knifeT: 0 };
      let camX = 0;
      let camY = 0;
      let stage = 1;
      let stageHit = false;
      let spawns: Spawn[] = [];
      let zones: Zone[] = [];
      /** the road you're on (null outside a fork stretch); it sets the points multiplier */
      let route: Route | null = null;
      let pendingFork = -1;
      let forkAt = { x: 0, y: 0, end: 0 };
      let goState = 0;
      let goUntilX = 0;
      let lastProgX = 0;
      let idleT = 0;
      let waveNo = 0;
      /** the current battle screen's shuffled wave-pattern deck (seeded) */
      let waveDeck: string[] = [];
      let waveDeckAt = 0;
      let escortT = 8;
      let escortCalled = false;
      let warnT = 0;
      let bossOn = false;
      let bossDown = false;
      let clock = 0;
      let lastFoeShot = -9;
      let lockT = 0;
      let combo = 0;
      let comboT = 0;
      let mShots = 0;
      let mHits = 0;
      let mStart = 0;
      const foes: Foe[] = [];
      const shots: Shot[] = [];
      const pickups: Pickup[] = [];
      const tmpV = new THREE.Vector3();
      const tmpD = new THREE.Vector3();
      const X_AXIS = new THREE.Vector3(1, 0, 0);
      const timers: ReturnType<typeof setTimeout>[] = [];
      const later = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms));

      const ph = () => (p.suit > 0 ? 1.7 : 1.5); // hurtbox height
      const pw = () => (p.suit > 0 ? 0.42 : 0.3);
      const pd = () => (p.suit > 0 ? 0.42 : 0.32);
      const chest = () => p.y + (p.suit > 0 ? 1.1 : 1.0);

      const curMult = () => (route ? ROUTE_MULT[route] : 1);
      const points = (parts: Record<string, number>, x: number, y: number, z: number, tone?: 'bonus' | 'gold' | 'jackpot', streak = 0, mult = curMult()) => {
        let raw = Object.values(parts).reduce((a, c) => a + c, 0);
        if (mult > 1) {
          parts = { ...parts, [`High road ×${mult}`]: raw * (mult - 1) };
          raw *= mult;
        }
        const a = award(raw, { streak });
        book.record(a, parts);
        const s = engine.toScreen(tmpV.set(x, y, z));
        popups.current?.pop(`+${a.total}`, s.x, s.y, popStyle(a.total, tone));
        pushHud({ score: book.score }, true);
      };
      const xy = (x: number, y: number, z = 0): [number, number] => {
        const s = engine.toScreen(tmpV.set(x, y, z));
        return [s.x, s.y];
      };
      const hudSync = () => pushHud({ hearts: p.hearts, bombs: p.bombs, weapon: p.weapon, ammo: Math.max(0, Math.ceil(p.ammo)), suit: p.suit, missiles: p.missiles, shield: p.shield > 0 ? 1 : 0, mechT: p.suit > 0 ? Math.ceil(Math.max(0, p.mechT)) : 0, mech: p.mech }, true);

      const DROPS: [Drop, number][] = [
        ['H', 2],
        ['R', 1.4],
        ['F', 1.2],
        ['S', 1.3],
        ['L', 1.1],
        ['bombs', 1.4],
        ['heart', 0.6],
        ['shield', 0.6],
        ['C', 1.1],
        ['G', 1.0],
        ['rapid', 1.0],
        ['power', 0.9],
        ['speed', 0.7],
        ['mech', 0.55],
      ];
      const pickDrop = (): Drop => {
        // SURVIVAL: hearts get scarce from wave 4 onward; weapon drops keep flowing
        const heartW = stage >= 4 ? 0.2 : 0.6;
        const wOf = (d: Drop, w: number) => (d === 'heart' ? heartW : w);
        let r = rng() * DROPS.reduce((a, d) => a + wOf(d[0], d[1]), 0);
        for (const [d, w] of DROPS) if ((r -= wOf(d, w)) <= 0) return d;
        return 'H';
      };
      const pickKind = (s: number, x: number, start: number): Kind => {
        const w: [Kind, number][] = [
          ['soldier', 5],
          ['crate', 1.1],
        ];
        if (x > start + 4) w.push(['drone', 1.8]);
        if (x > start + 16) w.push(['jet', 1.0]);
        if (s >= 2 || x > start + 18) w.push(['grenadier', 1.3]);
        if (s >= 2 || x > start + 40) w.push(['shield', 1.1], ['rocket', 1.1]);
        if ((s >= 2 && x > start + 14) || (s === 1 && x > start + 34)) w.push(['tank', 0.5 + s * 0.12]);
        if (s >= 3) w.push(['jet', 1.2 + s * 0.05]);
        let r = rng() * w.reduce((a, d) => a + d[1], 0);
        for (const [k, q] of w) if ((r -= q) <= 0) return k;
        return 'soldier';
      };

      const planStage = (s: number) => {
        const start = (s - 1) * STAGE_LEN;
        const out: Spawn[] = [];
        const zs = zoneXs(s);
        let x = start + (s === 1 ? 8 : 5);
        let sinceHostage = 0;
        const myLedges = ledges.filter((l) => l.stage === s && l.hi === undefined && l.ramp === undefined);
        const used = new Set<Ledge>();
        const suitX = start + (s === 1 ? 13 : 10);
        out.push({ x: suitX, kind: 'suit', n: 1 });
        const troopN = (k: Kind, extra = 0) => (k === 'soldier' ? 3 + Math.floor(rng() * Math.min(9, 3.5 + s * 1.1)) + extra : k === 'grenadier' || k === 'drone' ? 1 + (rng() < 0.45 + 0.1 * s ? 1 : 0) + (s >= 3 && rng() < 0.45 ? 1 : 0) : k === 'jet' ? 1 + (rng() < 0.35 + s * 0.1 ? 1 : 0) + (s >= 4 && rng() < 0.3 ? 1 : 0) : k === 'shield' || k === 'rocket' ? 1 + (s >= 2 && rng() < 0.3 ? 1 : 0) + (s >= 4 && rng() < 0.35 ? 1 : 0) : 1);
        const variant = (k: Kind): Variant | undefined => (k === 'soldier' && s >= 2 && rng() < 0.16 + s * 0.03 ? 'brute' : undefined);
        while (x < start + STAGE_LEN - 16) {
          // battle screens fill themselves with waves; skip them here
          const zx = zs.find((z) => x >= z - ARENA_W && x < z + 1);
          if (zx !== undefined) {
            x = zx + 1.5;
            continue;
          }
          const fi = FORK_AFTER.find((zi) => zi < zs.length - 1 && x > zs[zi] && x < zs[zi + 1] - ARENA_W);
          const route: Route | undefined = fi !== undefined && x > zs[fi] + 4 ? 'lo' : undefined;
          sinceHostage += 1;
          const lg = route ? undefined : myLedges.find((l) => !used.has(l) && x >= l.x0 - 2 && x <= l.x1);
          if (Math.abs(x - suitX) < 2.5) {
            x += 3;
            continue;
          }
          if (lg && rng() < 0.75) {
            used.add(lg);
            const k = rng();
            if (k < 0.5) {
              const sniper = s >= 2 && !lg.deck && rng() < 0.45;
              out.push({ x: lg.x1 - 0.4, kind: sniper ? 'soldier' : s >= 3 && rng() < 0.4 ? 'rocket' : s >= 2 && rng() < 0.4 ? 'grenadier' : 'soldier', vr: sniper ? 'sniper' : undefined, n: lg.deck && !sniper ? 2 : 1, ledge: lg });
            } else if (k < 0.75) out.push({ x: (lg.x0 + lg.x1) / 2, kind: 'hostage', n: 1, drop: pickDrop(), ledge: lg });
            else out.push({ x: (lg.x0 + lg.x1) / 2, kind: 'crate', n: 1, drop: pickDrop(), ledge: lg });
          } else if (sinceHostage >= 4 && rng() < 0.5) {
            out.push({ x, kind: 'hostage', n: 1, drop: pickDrop(), route });
            sinceHostage = 0;
          } else {
            const k = pickKind(s, x, start);
            const vr = variant(k);
            out.push({ x, kind: k, n: vr ? 1 : troopN(k), vr, route, drop: k === 'crate' ? pickDrop() : undefined, flank: !route && s >= 2 && TROOP.has(k) && k !== 'jet' && rng() < 0.12 + s * 0.02 });
          }
          x += 1.85 + rng() * 1.65 - Math.min(1.35, s * 0.16);
        }
        // SURVIVAL SURGES: seeded bonus clusters — a tight pack of one kind at a random
        // spot outside the battle screens. Same seed, same surges.
        const surges = (s >= 2 ? 1 : 0) + (rng() < 0.45 ? 1 : 0);
        for (let i = 0; i < surges; i++) {
          let sx = start + 16 + rng() * (STAGE_LEN - 44);
          const zx = zs.find((z) => sx >= z - ARENA_W && sx < z + 2);
          if (zx !== undefined) sx = zx + 3 + rng() * 4;
          if (Math.abs(sx - suitX) < 3) sx += 5;
          let sk = pickKind(s, sx, start);
          if (!TROOP.has(sk) && sk !== 'drone') sk = 'soldier';
          out.push({ x: sx, kind: sk, n: 3 + Math.floor(rng() * 3), vr: variant(sk) });
        }
        // the HIGH ROAD: every deck is held, the air is busier, and the loot is better
        for (const l of ledges) {
          if (l.stage !== s || l.hi === undefined) continue;
          const len = l.x1 - l.x0;
          const k = rng();
          const elite: Kind = s >= 3 && rng() < 0.4 ? 'rocket' : rng() < 0.45 ? 'grenadier' : 'soldier';
          out.push({ x: l.x1 - 0.5, kind: elite, n: len > 4 ? 2 : 1, ledge: l, route: 'hi' });
          if (k < 0.35) out.push({ x: l.x0 + len * 0.4, kind: 'soldier', vr: 'sniper', n: 1, ledge: l, route: 'hi' });
          else if (k < 0.55 && s >= 2) out.push({ x: l.x0 + len * 0.5, kind: 'soldier', vr: 'brute', n: 1, ledge: l, route: 'hi' });
          else if (k < 0.75) out.push({ x: l.x0 + len * 0.5, kind: 'crate', n: 1, drop: pickDrop(), ledge: l, route: 'hi' });
          if (rng() < 0.45) out.push({ x: l.x0 + 0.5, kind: s >= 2 && rng() < 0.5 ? 'jet' : 'drone', n: 1, route: 'hi' });
          if (rng() < 0.25) out.push({ x: l.x0 + len * 0.5, kind: 'hostage', n: 1, drop: pickDrop(), ledge: l, route: 'hi' });
        }
        out.push({ x: start + STAGE_LEN - 2, kind: 'boss', n: 1 });
        out.sort((a, b) => a.x - b.x);
        return out;
      };
      const planZones = (s: number): Zone[] =>
        zoneXs(s).map((lockX, idx) => ({ idx, lockX, state: 'wait', quota: 0, left: 0, spawned: 0, waveT: 0, t: 0, fork: FORK_AFTER.includes(idx) && idx < ZONE_AT.length - 1 }));

      const spawn = (kind: Kind, x: number, z: number, opts: { y?: number; drop?: Drop; perch?: Ledge; boss?: BossKind; hp?: number; vr?: Variant; para?: boolean; zone?: boolean; route?: Route; mech?: MechW; fuel?: number } = {}) => {
        const { mesh: m, parts, spin } =
          kind === 'suit'
            ? (() => {
                const s2 = buildSuit(true, opts.mech ?? 'vulcan');
                scene.add(s2.g);
                s2.g.rotation.y = -0.5;
                return { mesh: s2.g, parts: { arrow: s2.arrow as THREE.Object3D, pod: s2.pod }, spin: [] as THREE.Object3D[] };
              })()
            : buildFoe(kind, stage, opts.boss);
        const lvl = stage - 1;
        let hp = { soldier: 1, grenadier: 1, shield: 4, rocket: 2, jet: 2, drone: 2, tank: 10 + stage * 3, boss: 0, crate: 2, hostage: 1, suit: opts.hp ?? SUIT_MAX }[kind];
        let dims = { soldier: [0.5, 1.7, 0.55], grenadier: [0.5, 1.7, 0.55], shield: [0.65, 1.7, 0.6], rocket: [0.5, 1.7, 0.55], jet: [0.6, 1.7, 0.6], drone: [0.9, 0.5, 0.9], tank: [2.4, 1.4, 1.3], boss: [4, 2, 2], crate: [0.8, 0.8, 0.8], hostage: [0.6, 1.2, 0.6], suit: [0.85, 1.65, 0.8] }[kind];
        if (kind === 'boss' && opts.boss) {
          const B = BOSSES[opts.boss];
          hp = Math.round(B.hp * 1.15) + stage * 20 + Math.max(0, lvl - 3) * 12;
          dims = [B.w, B.h, B.d];
        }
        const y = opts.y ?? (kind === 'drone' ? gY(x) + 2.9 : kind === 'jet' ? gY(x) + 2.6 : gY(x));
        const f: Foe = { kind, boss: opts.boss, x, y, z, vx: 0, vy: 0, hp, maxHp: hp, w: dims[0], h: dims[1], d: dims[2], cool: 0.6 + rng() * 0.9, t: rng() * 10, seen: 0, aim: 0, recoil: 0, face: -1, turn: 0, dead: false, dieT: 0, flash: 0, drop: opts.drop, perch: opts.perch ?? null, mode: 'idle', modeT: 1.4, lane: 0, burst: 0, marks: [], mesh: m, parts, spin };
        f.zone = opts.zone;
        f.route = opts.route;
        if (kind === 'suit') {
          f.mech = opts.mech ?? 'vulcan';
          f.fuel = opts.fuel ?? MECH_TIME;
        }
        if (kind !== 'drone' && kind !== 'boss' && kind !== 'suit') {
          // a soft contact shadow: it shows where everyone is in depth
          f.shadow = new THREE.Mesh(discGeo, shadowMat);
          f.shadow.rotation.x = -Math.PI / 2;
          f.shadow.scale.setScalar(kind === 'tank' ? 2.6 : kind === 'crate' ? 1 : 0.75);
          scene.add(f.shadow);
        }
        if (opts.vr && TROOP.has(kind)) {
          f.vr = opts.vr;
          const fp = f.parts;
          const rifle = fp.rifle;
          if (opts.vr === 'brute') {
            // heavy gunner: bigger, armoured, a rotary cannon
            f.hp = f.maxHp = 6 + stage;
            f.w = 0.75;
            f.h = 2.3;
            f.d = 0.7;
            m.scale.setScalar(1.35);
            rifle.add(mesh(cylGeo, metal, 0.16, 0.5, 0.16, -0.2, 0, 0).rotateZ(Math.PI / 2), box(bruteMat, 0.34, 0.2, 0.2, 0.12, 0, 0));
            for (const [oy, oz] of [[0.045, 0.045], [-0.045, 0.045], [0.045, -0.045], [-0.045, -0.045]]) rifle.add(mesh(cylGeo, metalLight, 0.03, 0.46, 0.03, -0.72, oy, oz).rotateZ(Math.PI / 2));
            fp.torso.add(box(bruteMat, 0.5, 0.5, 0.62, 0, 0.42, 0), box(bruteMat, 0.26, 0.14, 0.7, 0, 0.72, 0));
            (fp.muzzle as THREE.Sprite).position.x = -1.0;
          } else {
            // sniper: long rifle with a scope, and a laser sight you can see
            f.hp = f.maxHp = 2;
            rifle.add(mesh(cylGeo, metal, 0.03, 0.6, 0.03, -0.85, 0.015, 0).rotateZ(Math.PI / 2), mesh(cylGeo, metalLight, 0.05, 0.22, 0.05, 0.0, 0.1, 0).rotateZ(Math.PI / 2), mesh(sphGeo, red, 0.05, 0.05, 0.05, -0.12, 0.1, 0));
            (fp.muzzle as THREE.Sprite).position.x = -1.16;
            fp.torso.add(mesh(sphGeo, sniperCape, 0.5, 0.62, 0.5, 0.05, 0.5, 0));
            const beam = new THREE.Mesh(boxGeo, sniperBeamMat);
            beam.visible = false;
            scene.add(beam);
            f.beam = beam;
          }
        }
        if (opts.para) {
          // drops in under a canopy: shoot them in the air for a bonus
          const c = new THREE.Group();
          c.add(mesh(helmGeo, paraMat, 1.5, 0.75, 1.5, 0, 2.55, 0));
          for (const [ox, oz] of [[0.6, 0.6], [-0.6, 0.6], [0.6, -0.6], [-0.6, -0.6]]) {
            const str = box(ropeMat, 0.02, 1.25, 0.02, ox * 0.5, 2.0, oz * 0.5);
            str.rotation.set(oz * 0.45, 0, -ox * 0.45);
            c.add(str);
          }
          m.add(c);
          f.para = c;
          f.y = floorAt(x, 99, z) + 6.5 + rng() * 1.5;
        }
        if (kind === 'drone') {
          f.shadow = new THREE.Mesh(discGeo, shadowMat);
          f.shadow.rotation.x = -Math.PI / 2;
          scene.add(f.shadow);
        }
        m.position.set(x, y, z);
        foes.push(f);
        return f;
      };

      const makeMarker = (x: number, z: number, big = false) => {
        const m = new THREE.Mesh(ringGeo, dangerMat);
        m.rotation.x = -Math.PI / 2;
        m.position.set(x, floorAt(x, 99, z) + 0.04, z);
        if (big) m.scale.setScalar(1.25);
        scene.add(m);
        return m;
      };

      const missileMesh = (mine: boolean) => {
        const grp = new THREE.Group();
        grp.add(mesh(cylGeo, mine ? mslBody : mslFoe, 0.12, 0.5, 0.12).rotateZ(Math.PI / 2), mesh(coneGeo, red, 0.12, 0.18, 0.12, 0.33, 0, 0).rotateZ(-Math.PI / 2), sprite(mine ? glowOrange : glowRed, 0.5, -0.3, 0, 0));
        return grp;
      };
      const fire = (kind: ShotKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, opts: { g?: number; dmg?: number; marker?: THREE.Mesh; life?: number; home?: number; target?: Foe | null } = {}) => {
        const mine = !['ebullet', 'shell', 'grenade', 'emsl', 'wave'].includes(kind);
        let obj: THREE.Object3D;
        if (kind === 'bomb' || kind === 'shell' || kind === 'grenade') {
          obj = new THREE.Mesh(shellGeo, kind === 'bomb' ? pickupMats.bombs : kind === 'grenade' ? grenadeMat : shellMat);
          if (kind !== 'bomb') obj.add(sprite(kind === 'grenade' ? glowOrange : glowOrange, kind === 'grenade' ? 0.45 : 0.7));
          if (kind === 'grenade') obj.scale.setScalar(0.8);
        } else if (kind === 'rocket' || kind === 'suitmsl' || kind === 'emsl') obj = missileMesh(mine);
        else if (kind === 'flame') obj = sprite(glowFlame, 0.3);
        else if (kind === 'wave') {
          const grp = new THREE.Group();
          grp.add(box(waveMat, 0.4, 0.55, Z_MAX - Z_MIN + 0.8), sprite(glowOrange, 1.1, 0, 0.1, 1.2), sprite(glowOrange, 1.1, 0, 0.1, -1.2));
          obj = grp;
        } else {
          const grp = new THREE.Group();
          const laserB = kind === 'laser';
          const core = new THREE.Mesh(laserB ? boxGeo : bulletGeo, laserB ? laserBoltMat : mine ? (kind === 'heavy' || kind === 'suitgun' ? heavyBulletMat : myBulletMat) : foeBulletMat);
          if (laserB) core.scale.set(1.5, 0.06, 0.06);
          else if (kind === 'suitgun') core.scale.set(3.4, 1.4, 1.4);
          else if (kind === 'pellet') core.scale.set(1.6, 1, 1);
          else core.scale.set(mine ? 2.8 : 2.4, mine ? 1 : 1.35, mine ? 1 : 1.35);
          grp.add(core);
          if (!mine) grp.add(sprite(glowRed, 0.8));
          else if (!laserB) grp.add(sprite(kind === 'pellet' ? glowOrange : glowYellow, kind === 'suitgun' ? 0.5 : 0.3));
          if (laserB) grp.add(sprite(glowCyan, 0.6));
          obj = grp;
        }
        if (kind !== 'flame' && kind !== 'wave' && kind !== 'bomb' && kind !== 'shell' && kind !== 'grenade') {
          tmpD.set(vx, vy, vz).normalize();
          obj.quaternion.setFromUnitVectors(X_AXIS, tmpD);
        }
        obj.position.set(x, y, z);
        scene.add(obj);
        const s: Shot = { kind, x, y, z, vx, vy, vz, g: opts.g ?? 0, mine, dmg: opts.dmg ?? 1, mesh: obj, life: opts.life ?? 4, age: 0, hp: kind === 'emsl' ? 1 : 0, home: opts.home ?? 0, target: opts.target, marker: opts.marker };
        if (kind === 'flame' || kind === 'laser') s.hit = new Set();
        if (kind === 'ebullet' || kind === 'emsl') {
          s.shadow = new THREE.Mesh(discGeo, bulletShadowMat);
          s.shadow.rotation.x = -Math.PI / 2;
          s.shadow.scale.setScalar(kind === 'emsl' ? 0.45 : 0.3);
          scene.add(s.shadow);
        }
        shots.push(s);
        return s;
      };

      // fairness: a cap on enemy shots in the air and a short gap between any two
      const foeShotCount = () => {
        let n = 0;
        for (const s of shots) if (!s.mine) n++;
        return n;
      };
      const canFire = () => playing && foeShotCount() < Math.min(20, 6 + Math.round(stage * 1.5) + Math.floor((stage - 1) / 3)) && clock - lastFoeShot > Math.max(0.1, 0.2 - stage * 0.015);
      const shotFired = () => (lastFoeShot = clock);
      /** A straight shot at where you are right now: move and it misses. */
      const aimShot = (ox: number, oy: number, oz: number, speed: number) => {
        tmpD.set(p.x - ox, chest() - oy, p.z - oz);
        const len = tmpD.length() || 1;
        tmpD.multiplyScalar(speed / len);
        fire('ebullet', ox, oy, oz, tmpD.x, tmpD.y, tmpD.z);
        shotFired();
      };
      /** A lobbed shell that lands on a red ring. */
      const lob = (kind: 'shell' | 'grenade', sx: number, sy: number, sz: number, tx: number, tz: number, T: number) => {
        const ty = floorAt(tx, 99, tz);
        const g = GRAV * 0.45;
        fire(kind, sx, sy, sz, (tx - sx) / T, (ty - sy + 0.5 * g * T * T) / T, (tz - sz) / T, { g: 0.45, marker: makeMarker(tx, tz) });
        shotFired();
      };

      const removeShot = (s: Shot) => {
        scene.remove(s.mesh);
        if (s.shadow) scene.remove(s.shadow);
        if (s.marker) scene.remove(s.marker);
      };
      const removeFoe = (f: Foe) => {
        scene.remove(f.mesh);
        if (f.beam) scene.remove(f.beam);
        if (f.shadow) scene.remove(f.shadow);
        for (const mk of f.marks) scene.remove(mk.m);
        f.marks = [];
      };

      const dropPickup = (kind: Drop, x: number, y: number, z: number) => {
        if (kind === 'heart' && p.hearts >= HEARTS) kind = 'shield';
        const g = new THREE.Group();
        const b = new THREE.Mesh(boxGeo, pickupMats[kind]);
        b.scale.setScalar(0.42);
        const s = sprite(letters[kind], 0.4, 0, 0, 0.25);
        g.add(sprite(kind === 'heart' || kind === 'R' ? glowRed : kind === 'L' || kind === 'shield' ? glowCyan : glowOrange, 0.9), b, s);
        g.position.set(x, y, z);
        scene.add(g);
        pickups.push({ kind, x, y, z, vy: 4, mesh: g, t: 0 });
      };

      const explode = (x: number, y: number, z: number, big: boolean) => {
        fxBurst(x, y, z, big);
        particles.emit(tmpV.set(x, y, z + 0.2), 0xffa23a, { count: big ? 50 : 24, speed: big ? 6 : 4, life: big ? 0.9 : 0.6, gravity: 3 });
        particles.emit(tmpV.set(x, y, z + 0.2), 0xfff3a3, { count: big ? 16 : 8, speed: big ? 8 : 5, life: 0.25, gravity: 0 });
        particles.emit(tmpV.set(x, y, z), 0x3f3f46, { count: big ? 20 : 8, speed: 2, life: 1.1, gravity: -1 });
        sound.playExplosion(big);
        feel.kick(big ? 0.7 : 0.35);
      };

      const killFoe = (f: Foe, how?: string) => {
        if (f.dead) return;
        f.dead = true;
        f.dieT = 0;
        if (f.kind === 'crate') {
          explode(f.x, f.y + 0.5, f.z, false);
          if (f.drop) dropPickup(f.drop, f.x, f.y + 0.6, f.z);
          return;
        }
        const parts: Record<string, number> = { Enemies: 1 };
        if (f.kind === 'shield' || f.kind === 'rocket' || f.kind === 'jet' || f.vr) parts.Elites = 1;
        if (f.vr === 'brute') parts.Brutes = 2;
        if (f.vr === 'sniper') parts.Snipers = 1;
        if (f.para) {
          parts['Air kills'] = 1;
          f.mesh.remove(f.para);
          f.para = null;
        }
        if (f.beam) f.beam.visible = false;
        if (f.zone) {
          const zf = zones.find((q) => q.state === 'fight');
          if (zf) {
            zf.left = Math.max(0, zf.left - 1);
            pushHud({ zoneLeft: zf.left }, true);
          }
        }
        if (f.kind === 'tank') parts.Tanks = 5;
        if (f.kind === 'boss') parts.Bosses = 10 + Math.min(10, stage - 1);
        if (how === 'stomp') parts['Suit stomps'] = 1;
        if (how === 'knife') parts['Knife kills'] = 1;
        // combo chain: kills within 3 s of each other; 5+ is ON FIRE (double points)
        combo += 1;
        comboT = 3;
        points(parts, f.x, f.y + f.h + 0.4, f.z, f.kind === 'boss' ? 'jackpot' : f.kind === 'tank' ? 'gold' : undefined, combo);
        pushHud({ combo }, true);
        if (combo === 5) popups.current?.banner('COMBO x5 · ON FIRE!', '#fb923c');
        else if (combo > 5 && combo % 10 === 0) popups.current?.banner(`COMBO x${combo}!`, '#fb923c');
        setWhite(f, false);
        if (f.kind === 'tank' || f.kind === 'boss' || f.kind === 'drone') explode(f.x, f.y + f.h * 0.5, f.z, f.kind !== 'drone');
        else {
          particles.emit(tmpV.set(f.x, f.y + 1.1, f.z + 0.2), 0x9f1239, { count: 10, speed: 2.5, life: 0.4, gravity: 6 });
          sound.playPunch(false);
          f.vx = (Math.sign(f.x - p.x) || 1) * 3;
          f.vy = 4;
          (f.parts.muzzle as THREE.Sprite).scale.setScalar(0);
          if (f.kind === 'rocket' && Math.random() < 0.5) explode(f.x, f.y + 1.2, f.z, false);
        }
        if (f.kind === 'boss') {
          bossDown = true;
          laser.visible = false;
          lockT = 0;
          for (const s of shots) if (!s.mine) s.life = 0;
          for (const mk of f.marks) scene.remove(mk.m);
          f.marks = [];
          for (let i = 1; i <= 4; i++) later(i * 220, () => playing && explode(f.x + (Math.random() - 0.5) * 3, f.y + 1 + Math.random() * 2, f.z, true));
          popups.current?.banner(`${BOSSES[f.boss ?? 'tank'].name} DOWN!`, '#86efac');
          sound.playWin();
          haptic('big');
          engine.flash(0.6);
          {
            // mission grade: no hits, accuracy and speed
            const secs = clock - mStart;
            const acc = mShots ? Math.min(1, mHits / mShots) : 1;
            const par = 170 + (stage - 1) * 8;
            const gp = (stageHit ? 0 : 2) + (acc >= 0.5 ? 1 : 0) + (acc >= 0.7 ? 1 : 0) + (secs <= par ? 1 : 0) + (secs <= par * 0.7 ? 1 : 0);
            const grade = gp >= 5 ? 'S' : gp >= 4 ? 'A' : gp >= 2 ? 'B' : 'C';
            const bonus = { S: 6, A: 4, B: 2, C: 0 }[grade];
            later(900, () => {
              if (!playing) return;
              popups.current?.banner(`GRADE ${grade} · ${Math.round(acc * 100)}% · ${Math.round(secs)}s${stageHit ? '' : ' · NO HIT'}`, grade === 'S' ? '#f472b6' : grade === 'A' ? '#fde047' : '#e5e7eb');
              if (bonus) points({ 'Wave grades': bonus }, p.x, p.y + 2.6, p.z, 'bonus');
            });
          }
          later(2300, () => {
            if (!playing) return;
            // SURVIVAL: clearing a wave pays survival points, scaled with the wave
            points({ 'Wave survived': 4 + stage }, p.x, p.y + 2.6, p.z, 'bonus');
            stage += 1;
            stageHit = false;
            mShots = 0;
            mHits = 0;
            mStart = clock;
            bossOn = false;
            bossDown = false;
            if (planned < stage + 1) {
              planTerrain(stage + 1);
              buildChunk(stage + 1);
            }
            dropChunk(stage - 2);
            ledges = ledges.filter((l) => l.stage >= stage - 1);
            spawns = planStage(stage);
            zones = planZones(stage);
            route = null;
            pendingFork = -1;
            escortT = 8;
            applyTheme(stage, false);
            pushHud({ stage, boss: -1 }, true);
            popups.current?.banner(`WAVE ${stage} · ${themeOf(stage).name}`, '#fde047');
          });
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
        if (f.drop) dropPickup(f.drop, f.x - 0.4, f.y + 1.0, f.z);
      };

      // ---- the war suit: in, out, and blowing up
      const enterSuit = (armor: number, missiles: number, mw: MechW = 'vulcan', fuel = MECH_TIME) => {
        p.suit = Math.max(1, armor);
        p.missiles = Math.max(p.missiles, missiles);
        p.mech = mw;
        p.mechT = fuel;
        suit.setType(mw);
        suit.g.visible = true;
        suit.seat.add(me.group);
        me.group.scale.setScalar(0.8);
        me.group.position.set(0, -0.25, 0);
        gun.visible = false;
        popups.current?.banner(`${MECHS[mw].name}! · ${Math.ceil(fuel)}s`, '#bef264');
        sound.playPowerup();
        haptic('big');
        hudSync();
      };
      const leaveSuit = (park: boolean) => {
        if (p.suit <= 0) return;
        if (park && p.mechT > 1) {
          const f = spawn('suit', p.x, p.z, { hp: p.suit, mech: p.mech, fuel: p.mechT });
          f.mesh.rotation.y = body.rotation.y;
        }
        p.suit = 0;
        suit.g.visible = false;
        body.add(me.group);
        me.group.scale.setScalar(1);
        me.group.position.set(0, 0, 0);
        gun.visible = true;
        p.vy = 8;
        p.ground = false;
        p.ejectT = 1.2;
        hudSync();
      };

      const hurt = (dmg = 1) => {
        if (p.inv > 0 || !playing) return;
        if (testMode && localStorage.getItem('ra.gun.god') === '1') return;
        stageHit = true;
        combo = 0;
        comboT = 0;
        pushHud({ combo: 0 }, true);
        sound.playPunch(true);
        haptic('fail');
        feel.kick(0.5);
        particles.emit(tmpV.set(p.x, p.y + 1.1, p.z + 0.3), p.suit > 0 ? 0xfde047 : 0xf43f5e, { count: 16, speed: 3, life: 0.4, gravity: 5 });
        for (const s of shots) if (!s.mine && Math.abs(s.x - p.x) < 3.2) s.life = 0;
        if (p.suit > 0) {
          p.suit -= dmg;
          p.inv = 0.9;
          if (p.suit <= 0) {
            explode(p.x, p.y + 1.4, p.z, true);
            popups.current?.banner('SUIT DESTROYED!', '#f87171');
            p.suit = 1;
            leaveSuit(false);
            p.inv = 2;
          }
          hudSync();
          return;
        }
        if (p.shield > 0) {
          p.shield = 0;
          p.inv = 1.2;
          popups.current?.pop('SHIELD!', ...xy(p.x, p.y + 2, p.z), { color: '#67e8f9', size: 'sm' });
          hudSync();
          return;
        }
        p.hearts -= 1;
        p.inv = 1.8;
        p.vy = Math.max(p.vy, 5);
        engine.flash(0.3);
        hudSync();
        if (p.hearts <= 0) {
          playing = false;
          laser.visible = false;
          reticle.visible = false;
          sound.playLose();
          const secs = Math.floor(clock);
          popups.current?.banner(`SURVIVED TO WAVE ${stage} · ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`, '#f87171');
          setPhase('over');
          later(1600, () => onFinishRef.current(book.score, { maxCombo: stage, breakdown: book.breakdown() }));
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
        timers.forEach(clearTimeout);
        timers.length = 0;
        clearAll();
        particles.clear();
        if (p.suit > 0) leaveSuit(false);
        TX = [];
        TY = [];
        ledges = [];
        planned = 0;
        planTerrain(1);
        planTerrain(2);
        buildChunk(1);
        buildChunk(2);
        Object.assign(p, { dashT: 0, dashCd: 0, dashDx: 0, dashDz: 0, mech: 'vulcan', mechT: 0, rapidT: 0, powerT: 0, speedT: 0, x: 0, y: 0, z: 0, vy: 0, face: 1, hearts: HEARTS, inv: 0, bombs: 3, weapon: 'pistol', ammo: 0, cool: 0, mcool: 0, run: 0, moving: false, fireT: 0, ground: true, stepT: 0, suit: 0, missiles: 0, hover: 0, ejectT: 0, shield: 0, spinG: 0, knifeT: 0 });
        camX = halfW * 0.45;
        camY = 0;
        stage = 1;
        stageHit = false;
        bossOn = false;
        bossDown = false;
        clock = 0;
        lastFoeShot = -9;
        lockT = 0;
        combo = 0;
        comboT = 0;
        mShots = 0;
        mHits = 0;
        mStart = 0;
        laser.visible = false;
        reticle.visible = false;
        spawns = planStage(1);
        zones = planZones(1);
        route = null;
        pendingFork = -1;
        goState = 0;
        lastProgX = 0;
        idleT = 0;
        waveNo = 0;
        escortT = 8;
        warnT = 0;
        applyTheme(1, true);
        input.current = { sx: 0, sz: 0, fire: false, jump: false, jumpHeld: false, bomb: false, eject: false, dash: false };
        pushHud({ hearts: HEARTS, bombs: 3, weapon: 'pistol', ammo: 0, stage: 1, boss: -1, suit: 0, missiles: 0, shield: 0, zoneLeft: -1, go: 0, route: '', warn: '', rapid: 0, power: 0, speed: 0, mechT: 0 }, true);
      };

      // ---------------- keyboard + gamepad
      const keys = new Set<string>();
      const onKeyDown = (e: KeyboardEvent) => {
        const k = e.key.toLowerCase();
        if (!['a', 'd', 'w', 's', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' ', 'j', 'k', 'l', 'e', 'shift', 'i'].includes(k)) return;
        e.preventDefault();
        if (e.repeat) return;
        keys.add(k);
        if (k === ' ' || k === 'l') input.current.jump = true;
        if (k === 'k') input.current.bomb = true;
        if (k === 'e') input.current.eject = true;
        if (k === 'shift' || k === 'i') input.current.dash = true;
      };
      const onKeyUp = (e: KeyboardEvent) => keys.delete(e.key.toLowerCase());
      const onBlur = () => keys.clear();
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      window.addEventListener('blur', onBlur);
      const padPrev: boolean[] = [];
      const pad = { x: 0, z: 0, fire: false, jump: false };
      const pollPad = () => {
        pad.x = 0;
        pad.z = 0;
        pad.fire = false;
        pad.jump = false;
        const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : null;
        const gp = pads && Array.from(pads).find((g) => g && g.connected);
        if (!gp) return;
        const b = (i: number) => !!gp.buttons[i]?.pressed;
        const ax = gp.axes[0] ?? 0;
        const ay = gp.axes[1] ?? 0;
        pad.x = b(14) ? -1 : b(15) ? 1 : Math.abs(ax) > 0.35 ? Math.sign(ax) : 0;
        pad.z = b(12) ? -1 : b(13) ? 1 : Math.abs(ay) > 0.3 ? ay : 0;
        pad.fire = b(2) || b(7);
        pad.jump = b(0);
        const edge = (i: number) => b(i) && !padPrev[i];
        if (edge(0)) input.current.jump = true;
        if (edge(1) || edge(5)) input.current.bomb = true;
        if (edge(3)) input.current.eject = true;
        for (let i = 0; i < 16; i++) padPrev[i] = b(i);
      };

      reset();
      if (testMode)
        (window as unknown as Record<string, unknown>).__grt = {
          tp: (x: number, y?: number, z?: number) => {
            p.x = x;
            p.y = y ?? gY(x);
            if (z !== undefined) p.z = z;
            p.vy = 0;
          },
          /** shoot every live unit the screen has sent (as if you did) */
          killZone: () => {
            for (const f of foes) if (f.zone && !f.dead) killFoe(f);
          },
          killAll: () => {
            for (const f of foes) if (!f.dead && f.kind !== 'hostage' && f.kind !== 'suit' && f.kind !== 'boss') killFoe(f);
          },
          spawnSniper: () => spawn('soldier', p.x + Math.min(5, halfW), p.z, { vr: 'sniper' }),
          spawnPara: () => spawn('soldier', p.x + 2, p.z, { para: true }),
          spawnBrute: () => spawn('soldier', p.x + 3, p.z, { vr: 'brute' }),
          drop: (k: Drop) => dropPickup(k, p.x, p.y + 0.8, p.z),
          state: () => ({ mech: p.mech, mechT: p.mechT, suit: p.suit, rapidT: p.rapidT, powerT: p.powerT, speedT: p.speedT, weapon: p.weapon }),
        };

      api.current.start = () => {
        reset();
        playing = true;
        sound.startMusic(0.25);
        // test hooks: start deeper in the war, in a suit, or with a weapon
        const skip = testMode ? Number(localStorage.getItem('ra.gun.stage') || 1) : 1;
        if (skip > 1) {
          for (let s = 3; s <= skip + 1; s++) planTerrain(s);
          for (const k of [...chunks.keys()]) dropChunk(k);
          stage = skip;
          buildChunk(skip - 1);
          buildChunk(skip);
          buildChunk(skip + 1);
          spawns = planStage(skip);
          zones = planZones(skip);
          p.x = (skip - 1) * STAGE_LEN + 2;
          p.y = gY(p.x);
          camX = p.x + halfW * 0.45;
          camY = p.y;
          applyTheme(skip, true);
          pushHud({ stage: skip }, true);
        }
        if (testMode && localStorage.getItem('ra.gun.boss') === '1') {
          spawns = spawns.filter((s) => s.kind === 'boss');
          for (const z of zones) z.state = 'clear';
          p.x = stage * STAGE_LEN - halfW - 6;
          p.y = gY(p.x);
          camX = p.x + halfW * 0.35;
          camY = p.y;
        }
        if (testMode && localStorage.getItem('ra.gun.suit') === '1') enterSuit(SUIT_MAX, 24);
        // test hook: start at a battle screen (index), or at the fork after screen 1
        const tz = testMode ? localStorage.getItem('ra.gun.zone') : null;
        if (tz !== null) {
          const zi = Number(tz);
          for (const z of zones) if (z.idx < zi) z.state = 'clear';
          spawns = spawns.filter((sp) => sp.x > zones[zi].lockX || sp.kind === 'boss');
          p.x = zones[zi].lockX - ARENA_W + 1;
          p.y = gY(p.x);
          camX = p.x + halfW * 0.35;
          camY = p.y;
          if (localStorage.getItem('ra.gun.fork') === '1') {
            const z = zones[zi];
            z.state = 'clear';
            p.x = z.lockX - 3;
            p.y = gY(p.x);
            camX = z.lockX - halfW;
            beginFork(z);
          }
        }
        if (testMode && localStorage.getItem('ra.gun.parade') === '1') {
          spawns = [];
          (['soldier', 'grenadier', 'shield', 'rocket', 'jet'] as Kind[]).forEach((k, i) => {
            const f = spawn(k, p.x + 1.6 + i * 1.1, 0.4 - i * 0.25);
            f.cool = 99;
          });
          spawn('suit', p.x - 1.8, -0.6);
        }
        const tw = testMode ? (localStorage.getItem('ra.gun.weapon') as Weapon | null) : null;
        if (tw && tw in WEAPONS) {
          p.weapon = tw;
          p.ammo = WEAPONS[tw as keyof typeof WEAPONS].ammo;
          hudSync();
        }
        popups.current?.banner(stage === 1 ? 'SURVIVAL · HOW LONG CAN YOU LAST?' : `WAVE ${stage} · ${themeOf(stage).name}`, '#fde047');
        pushHud({ score: 0 }, true);
      };

      /** The nearest live target ahead, for the gun's auto-aim (height and depth). */
      const aimTarget = () => {
        let best: Foe | null = null;
        let bd = 1e9;
        for (const f of foes) {
          if (f.dead || f.kind === 'hostage' || f.kind === 'suit') continue;
          const dx = (f.x - p.x) * p.face;
          if (dx < 0.3 || dx > halfW * 1.5) continue;
          // skill: the gun only locks on to targets in (or near) your lane, so line up first
          const air = f.kind === 'drone' || f.kind === 'jet' || f.kind === 'boss';
          if (Math.abs(f.z - p.z) > f.d / 2 + (air ? 0.8 : 0.42) + (p.suit > 0 ? 0.25 : 0)) continue;
          const sc = dx + Math.abs(f.y - p.y) * 0.4 + Math.abs(f.z - p.z) * 0.3;
          if (sc < bd) {
            bd = sc;
            best = f;
          }
        }
        return best;
      };

      function damage(f: Foe, n: number, sx: number, sy: number, sz: number) {
        if (f.dead || f.kind === 'suit') return;
        f.hp -= n;
        f.flash = 1;
        particles.emit(tmpV.set(sx, sy, sz + 0.1), f.kind === 'tank' || f.kind === 'boss' ? 0xfde047 : 0xffffff, { count: 4, speed: 2, life: 0.18, gravity: 0 });
        if (f.kind === 'tank' || f.kind === 'boss') sound.playPunch(false, true);
        if (f.kind === 'boss') pushHud({ boss: Math.max(0, Math.ceil(f.hp)) });
        if (f.hp <= 0) killFoe(f);
      }
      /** Blast damage: ignores riot shields, also pops enemy rockets. */
      const splash = (x: number, y: number, z: number, r: number, dmg: number) => {
        for (const f of foes) if (!f.dead && f.kind !== 'hostage' && f.kind !== 'suit' && Math.abs(f.x - x) < r + f.w / 2 && Math.abs(f.z - z) < r + f.d / 2 && y > f.y - r && y < f.y + f.h + r) damage(f, dmg, f.x, Math.min(y, f.y + f.h * 0.5), f.z);
        for (const s of shots) if (s.kind === 'emsl' && Math.hypot(s.x - x, s.y - y) < r + 0.3) s.life = 0;
      };
      const shieldBlocks = (f: Foe, s: Shot) => f.kind === 'shield' && SHIELD_STOPS.has(s.kind) && Math.sign(s.vx) === -f.face;
      const steer = (s: Shot, tx: number, ty: number, tz: number, rate: number, dt: number) => {
        const sp = Math.hypot(s.vx, s.vy, s.vz) || 1;
        tmpD.set(tx - s.x, ty - s.y, tz - s.z).normalize().multiplyScalar(sp);
        const k = Math.min(1, rate * dt);
        s.vx += (tmpD.x - s.vx) * k;
        s.vy += (tmpD.y - s.vy) * k;
        s.vz += (tmpD.z - s.vz) * k;
        const n = Math.hypot(s.vx, s.vy, s.vz) || 1;
        s.vx *= sp / n;
        s.vy *= sp / n;
        s.vz *= sp / n;
      };

      // ---------------- bosses: each pattern telegraphs, then fires
      const BOSS_PATS: Record<BossKind, (s: number) => string[]> = {
        tank: (s) => (s >= 5 ? ['lob', 'sweep', 'missiles'] : ['lob', 'sweep']),
        heli: () => ['bombrun', 'missiles', 'bombrun', 'sweep'],
        walker: () => ['stomp', 'lob', 'sweep', 'missiles'],
        crab: () => ['sweepLow', 'lob', 'stomp'],
      };
      const TELE_T: Record<string, number> = { lob: 0.6, sweep: 0.85, sweepLow: 0.85, missiles: 0.8, bombrun: 0.95, stomp: 0.7 };
      const bossTick = (f: Foe, dt: number) => {
        const bk = f.boss!;
        const end = stage * STAGE_LEN;
        const lvl = stage - 1;
        const g0 = gY(f.x);
        // movement
        if (bk === 'tank') {
          f.x = end + 1.3 + Math.sin(f.t * 0.6) * 0.5;
          f.y = g0;
          for (const w of f.spin) w.rotation.y += dt * 2;
        } else if (bk === 'heli') {
          f.x = end + 1.2 + Math.sin(f.t * 0.45) * 1.6;
          f.y = g0 + 4.5 + Math.sin(f.t * 1.3) * 0.3;
          f.z = -0.3;
          f.mesh.rotation.z = Math.cos(f.t * 0.45) * 0.08 - 0.06;
          f.parts.rotor.rotation.y += dt * 22;
          for (const r of f.spin) r.rotation.z += dt * 30;
        } else if (bk === 'walker') {
          f.x = end + 1.2 + Math.sin(f.t * 0.5) * 0.6;
          f.y = g0;
          const st = f.mode === 'stompAim' ? 1 - f.modeT / TELE_T.stomp : 0;
          f.parts.hipA.rotation.z = Math.sin(f.t * 1.0) * 0.12 - st * 0.7;
          f.parts.hipB.rotation.z = -Math.sin(f.t * 1.0) * 0.12;
          f.parts.torso.position.y = 3.05 + Math.abs(Math.sin(f.t)) * 0.05 + st * 0.2;
        } else {
          f.x = end + 1.0 + Math.sin(f.t * 0.9) * 0.8;
          f.y = g0;
          for (const [i, l] of f.spin.entries()) l.rotation.z = Math.sin(f.t * 8 + i) * 0.2;
          const raise = f.mode === 'stompAim' ? 1 - f.modeT / TELE_T.stomp : f.mode === 'sweepLowAim' ? 0.3 : 0;
          f.parts.clawA.rotation.z = Math.sin(f.t * 2) * 0.1 + raise * 0.9;
          f.parts.clawB.rotation.z = -Math.sin(f.t * 2) * 0.1 + raise * 0.9;
        }
        if (!playing || !bossOn || f.seen < 0.6) return;
        const sc = f.mesh.scale.x;
        const muzzleS = f.parts.muzzle as THREE.Sprite | undefined;
        const mgG = f.parts.mgGlow as THREE.Sprite | undefined;
        const podG = f.parts.podGlow as THREE.Sprite | undefined;
        const cd = () => Math.max(0.9, 2.1 - lvl * 0.12);
        f.modeT -= dt;
        const pats = BOSS_PATS[bk](stage);
        if (f.mode === 'idle') {
          if (f.modeT > 0) return;
          const pat = pats[f.burst++ % pats.length];
          f.mode = pat + 'Aim';
          f.modeT = TELE_T[pat];
          f.lane = p.z;
          if (pat === 'missiles') lockT = TELE_T.missiles;
          if (pat === 'bombrun') {
            // rings first, bombs follow down the lane you're in
            const n = Math.min(6, 4 + Math.floor(lvl / 3));
            const startX = THREE.MathUtils.clamp(p.x - 1.3, camX - halfW + 0.6, end - 2);
            for (let i = 0; i < n; i++) {
              const mx = Math.min(end - 0.6, startX + i * 1.25);
              f.marks.push({ x: mx, z: f.lane, m: makeMarker(mx, f.lane) });
            }
          }
          if (pat === 'stomp') f.marks.push({ x: f.x - f.w / 2 - 0.5, z: 0, m: makeMarker(f.x - f.w / 2 - 0.5, -0.1, true) });
          return;
        }
        const aimP = 1 - Math.max(0, f.modeT) / (TELE_T[f.mode.replace('Aim', '')] || 1);
        if (f.mode === 'lobAim') {
          muzzleS?.scale.setScalar(aimP * 1.1);
          if (f.modeT <= 0) {
            muzzleS?.scale.setScalar(0);
            const n = Math.min(4, 1 + Math.floor((stage + 1) / 2));
            const offs = [0, -1.8, 1.8, 3.4].slice(0, n);
            const src: Record<BossKind, [number, number]> = { tank: [-2.6, 2.1], heli: [-1.6, 0.2], walker: [-1.9, 2.8], crab: [-1.3, 1.2] };
            offs.forEach((o, i) =>
              later(i * 170, () => {
                if (!playing || f.dead) return;
                lob('shell', f.x + src[bk][0], f.y + src[bk][1], f.z, THREE.MathUtils.clamp(p.x + o, camX - halfW + 0.5, end - 1.5), THREE.MathUtils.clamp(p.z + (i % 2 ? 0.5 : -0.3), Z_MIN, Z_MAX), 1.2);
              }),
            );
            sound.playThunk(0.5);
            f.mode = 'idle';
            f.modeT = cd();
          }
        } else if (f.mode === 'sweepAim' || f.mode === 'sweepLowAim') {
          // the lane it will rake glows red: step out of it (or jump)
          const low = f.mode === 'sweepLowAim';
          const x0 = camX - halfW - 1;
          const x1 = f.x - f.w / 2;
          laser.visible = true;
          laser.position.set((x0 + x1) / 2, gY(p.x) + (low ? 0.35 : 1.0), f.lane);
          laser.scale.set(x1 - x0, 1 + Math.sin(clock * 30) * 0.15, 1);
          laserMat.opacity = 0.18 + aimP * 0.35;
          mgG?.scale.setScalar(aimP * 0.7);
          if (f.modeT <= 0) {
            f.mode = low ? 'sweepLow' : 'sweep';
            f.modeT = 0;
            f.aim = 6 + Math.min(4, Math.floor(lvl / 2));
          }
        } else if (f.mode === 'sweep' || f.mode === 'sweepLow') {
          const low = f.mode === 'sweepLow';
          if (f.modeT <= 0 && f.aim > 0) {
            f.aim -= 1;
            f.modeT = 0.11;
            fire('ebullet', f.x - f.w / 2, gY(p.x) + (low ? 0.35 : 1.0), f.lane, -8.5, 0, 0);
            shotFired();
            sound.playShot(false);
          }
          if (f.aim <= 0) {
            laser.visible = false;
            mgG?.scale.setScalar(0);
            f.mode = 'idle';
            f.modeT = cd();
          }
        } else if (f.mode === 'missilesAim') {
          podG?.scale.setScalar(aimP * 1.2);
          if (f.modeT <= 0) {
            podG?.scale.setScalar(0);
            const n = Math.min(4, 2 + Math.floor(lvl / 3));
            const o = podG ? podG.getWorldPosition(tmpV) : tmpV.set(f.x, f.y + f.h, f.z);
            const ox = o.x;
            const oy = o.y;
            for (let i = 0; i < n; i++)
              later(i * 200, () => {
                if (!playing || f.dead) return;
                fire('emsl', ox, oy, f.z + (i - (n - 1) / 2) * 0.4, -2.2, 3 - i * 0.4, 0, { home: 1.4, life: 6 });
                shotFired();
                sound.playThunk(0.8);
              });
            f.mode = 'idle';
            f.modeT = cd() + 0.6;
          }
        } else if (f.mode === 'bombrunAim') {
          for (const mk of f.marks) mk.m.scale.setScalar(0.85 + Math.sin(clock * 18) * 0.15);
          if (f.modeT <= 0) {
            const marks = f.marks;
            f.marks = [];
            marks.forEach((mk, i) =>
              later(i * 140, () => {
                if (!playing || f.dead) {
                  scene.remove(mk.m);
                  return;
                }
                const fy = floorAt(mk.x, 99, mk.z);
                fire('shell', mk.x, fy + 4.5, mk.z, 0, -2, 0, { g: 0.6, marker: mk.m });
                shotFired();
              }),
            );
            sound.playThunk(0.4);
            f.mode = 'idle';
            f.modeT = cd() + 0.4;
          }
        } else if (f.mode === 'stompAim') {
          for (const mk of f.marks) mk.m.scale.setScalar(1.2 + Math.sin(clock * 18) * 0.2);
          if (f.modeT <= 0) {
            for (const mk of f.marks) scene.remove(mk.m);
            f.marks = [];
            // a shockwave rolls along the ground through every lane: JUMP it
            fire('wave', f.x - f.w / 2 - 0.3, gY(f.x) + 0.28, (Z_MIN + Z_MAX) / 2, -(5.2 + lvl * 0.2), 0, 0, { life: 6 });
            shotFired();
            explode(f.x - f.w / 2, gY(f.x) + 0.2, 0, false);
            feel.kick(0.8);
            popups.current?.pop('JUMP!', ...xy(p.x, p.y + 2.6, p.z), { color: '#fdba74', size: 'sm' });
            f.mode = 'idle';
            f.modeT = cd();
          }
        }
        void sc;
      };

      // ---------------- battle screens, the fork in the road, and the boss's backup
      const zoneAlive = () => {
        let n = 0;
        for (const f of foes) if (f.zone && !f.dead) n++;
        return n;
      };
      const setGo = (v: number, untilX = 0) => {
        if (goState === v) return;
        goState = v;
        goUntilX = untilX;
        pushHud({ go: v }, true);
      };
      const warn = (side: 'L' | 'R' | 'LR') => {
        warnT = 1.6;
        pushHud({ warn: side }, true);
      };
      /** One unit for a battle screen, by mission, screen and road. */
      const zoneKind = (z: Zone): { kind: Kind; vr?: Variant } => {
        const w: [Kind | Variant, number][] = [['soldier', 5], ['drone', 1.2]];
        if (stage >= 2 || z.idx >= 1) w.push(['jet', 1.1]);
        if (stage >= 2 || z.idx >= 1) w.push(['grenadier', 1.4]);
        if (stage >= 2 || z.idx >= 2) w.push(['shield', 0.9], ['rocket', 1.0]);
        if ((stage >= 2 && z.idx >= 1) || stage >= 3) w.push(['brute', 0.9 + stage * 0.14]);
        if (stage >= 2 || z.idx >= 2) w.push(['sniper', 1.0]);
        if (route === 'hi') w.push(['rocket', 1], ['brute', 0.6]);
        let r = rng() * w.reduce((a, d) => a + d[1], 0);
        for (const [k, q] of w) if ((r -= q) <= 0) return k === 'brute' || k === 'sniper' ? { kind: 'soldier', vr: k } : { kind: k as Kind };
        return { kind: 'soldier' };
      };
      const WAVES = ['right', 'para', 'pincer', 'air', 'right', 'heavy', 'para', 'pincer'] as const;
      /** SURVIVAL: each battle screen shuffles its wave patterns from the run's seed —
          same seed, same order, but no fixed rotation to memorise. */
      const shuffledWaves = (): string[] => {
        const d: string[] = [...WAVES];
        for (let i = d.length - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          [d[i], d[j]] = [d[j], d[i]];
        }
        return d;
      };
      const spawnWave = (z: Zone, room: number) => {
        const pat = z.spawned === 0 ? 'right' : waveDeck.length ? waveDeck[waveDeckAt++ % waveDeck.length] : 'right';
        const n = Math.max(1, Math.min(room, 4 + Math.floor(rng() * 3) + Math.min(5, Math.floor(stage / 2)) + (route === 'hi' ? 2 : 0)));
        const lane = () => Z_MIN + 0.2 + rng() * (Z_MAX - Z_MIN - 0.4);
        const R = camX + halfW + 0.8;
        const L = camX - halfW - 0.8;
        const opts = { zone: true, route: route ?? undefined };
        let made = 0;
        const add = (f: Foe) => {
          made++;
          return f;
        };
        if (pat === 'para') {
          for (let i = 0; i < n; i++) {
            let x = camX - halfW + 1 + rng() * (halfW * 2 - 2);
            if (Math.abs(x - p.x) < 1.4) x += x < p.x ? -1.4 : 1.4;
            const u = zoneKind(z);
            add(spawn(u.kind === 'shield' || u.kind === 'drone' || u.kind === 'jet' ? 'soldier' : u.kind, THREE.MathUtils.clamp(x, camX - halfW + 0.8, camX + halfW - 0.8), lane(), { ...opts, vr: u.vr, para: true }));
          }
          popups.current?.pop('▼ PARATROOPERS ▼', ...xy(camX, camY + 4.4, 0), { color: '#fde047', size: 'md' });
        } else if (pat === 'air') {
          for (let i = 0; i < n; i++) {
            const k: Kind = i % 2 ? 'jet' : 'drone';
            add(spawn(k, R + i * 1.4, lane(), opts));
          }
          warn('R');
        } else if (pat === 'heavy' && stage >= 2 && z.idx >= 1) {
          add(spawn('tank', R + 1.2, THREE.MathUtils.clamp(lane(), -0.8, 0.6), opts));
          for (let i = 1; i < n; i++) add(spawn('soldier', L - i * 0.9, lane(), { ...opts, vr: i === 1 && stage >= 3 ? 'brute' : undefined }));
          warn('LR');
        } else {
          const both = pat === 'pincer' || pat === 'heavy';
          for (let i = 0; i < n; i++) {
            const left = both && i % 2 === 1;
            const u = zoneKind(z);
            add(spawn(u.kind, left ? L - Math.floor(i / 2) * 0.9 : R + Math.floor(i / (both ? 2 : 1)) * 0.9, lane(), { ...opts, vr: u.vr }));
          }
          warn(both ? 'LR' : 'R');
          if (both) sound.playBuzzer();
        }
        z.spawned += made;
        z.waveT = Math.max(1.4, 3.4 - stage * 0.28 - (route === 'hi' ? 0.6 : 0));
      };
      const startZone = (z: Zone) => {
        z.state = 'fight';
        z.quota = Math.min(84, Math.round((18 + z.idx * 7 + (stage - 1) * 6) * (route === 'hi' ? 1.4 : 1)));
        z.left = z.quota;
        z.spawned = 0;
        z.waveT = 0.6;
        z.t = 0;
        waveDeck = shuffledWaves();
        waveDeckAt = 0;
        setGo(0);
        popups.current?.banner(`WAVE ${stage} · SECTOR ${z.idx + 1} · TAKE DOWN ${z.quota}`, '#f87171');
        sound.playBuzzer();
        pushHud({ zoneLeft: z.quota, zoneMax: z.quota, zoneNo: z.idx + 1 }, true);
      };
      /** After screen `z`: the on-ramp leads to the HIGH ROAD; walking past it is the LOW ROAD. */
      const beginFork = (z: Zone) => {
        const ramp = ledges.find((l) => l.stage === stage && l.ramp === z.idx);
        const first = ledges.filter((l) => l.stage === stage && l.hi === z.idx).sort((a, b) => a.x0 - b.x0)[0];
        const next = zones[z.idx + 1];
        if (!ramp || !first || !next) return false;
        pendingFork = z.idx;
        route = null;
        forkAt = { x: first.x0 + 1.1, y: first.y, end: next.lockX - ARENA_W };
        setGo(2, forkAt.x);
        pushHud({ route: '' }, true);
        return true;
      };
      const clearZone = (z: Zone) => {
        z.state = 'clear';
        const par = 10 + z.quota * 1.4;
        const speed = THREE.MathUtils.clamp(Math.round((par - z.t) / 2), 0, 10);
        const parts: Record<string, number> = { 'Sectors cleared': 3 + z.idx };
        if (speed) parts['Speed bonus'] = speed;
        points(parts, p.x, p.y + 2.6, p.z, 'gold');
        popups.current?.banner(`SECTOR CLEAR · ${Math.round(z.t)}s${speed ? ` · SPEED +${speed}` : ''}`, '#86efac');
        sound.playPowerup();
        haptic('big');
        pushHud({ zoneLeft: -1 }, true);
        route = null;
        pendingFork = -1;
        if (!(z.fork && beginFork(z))) {
          pushHud({ route: '' }, true);
          setGo(1, z.lockX + 2);
        }
      };
      function tickZones(dt: number, stageEnd: number) {
        if (warnT > 0) {
          warnT -= dt;
          if (warnT <= 0) pushHud({ warn: '' }, true);
        }
        // picking a road: on the first HIGH ROAD deck when you pass it, or not
        if (pendingFork >= 0 && !route && p.x > forkAt.x) {
          route = p.y > forkAt.y - 0.4 ? 'hi' : 'lo';
          popups.current?.banner(route === 'hi' ? 'HIGH ROAD · ×2 POINTS · HOLD ON!' : 'LOW ROAD · ×1', route === 'hi' ? '#fb923c' : '#7dd3fc');
          if (route === 'hi') sound.playPowerup();
          pushHud({ route }, true);
          setGo(0);
        }
        if (route === 'hi' && pendingFork >= 0 && p.ground && p.y < forkAt.y - 1.4 && p.x < forkAt.end) {
          route = 'lo';
          popups.current?.banner('FELL TO THE LOW ROAD · ×1', '#7dd3fc');
          sound.playBuzzer();
          pushHud({ route }, true);
        }
        if (pendingFork >= 0 && p.x > forkAt.end) pendingFork = -1;
        // GO arrows: after a clear, or whenever you've stopped with nothing left to shoot
        if (goState && goUntilX && p.x > goUntilX) setGo(0);
        const z = zones.find((q) => q.state !== 'clear');
        const fighting = z?.state === 'fight';
        if (!fighting && !bossOn && goState === 0) {
          const threat = foes.some((f) => !f.dead && f.kind !== 'hostage' && f.kind !== 'suit' && f.kind !== 'crate' && f.x < camX + halfW && f.x > camX - halfW);
          if (p.x > lastProgX + 0.6 || threat) {
            lastProgX = Math.max(lastProgX, p.x);
            idleT = 0;
          } else if ((idleT += dt) > 3.5) setGo(1, p.x + 3);
        }
        if (!z || bossOn || p.x > stageEnd) return;
        if (z.state === 'wait') {
          if (camX >= z.lockX - halfW - 0.35) startZone(z);
          return;
        }
        z.t += dt;
        z.waveT -= dt;
        const alive = zoneAlive();
        const cap = 6 + Math.min(9, Math.round(stage * 1.6)) + (route === 'hi' ? 2 : 0);
        if (z.spawned < z.quota && alive < cap && (z.waveT <= 0 || alive <= 1)) spawnWave(z, Math.min(cap - alive, z.quota - z.spawned));
        if (z.spawned >= z.quota && alive === 0) clearZone(z);
        else if (z.t > 120) for (const f of foes) if (f.zone && !f.dead) f.dead = true;
      }
      /** The boss calls in backup on a timer: troops, paratroopers, drones and jets. */
      const tickEscorts = (dt: number) => {
        if (!bossOn || bossDown || !playing) return;
        const boss = foes.find((f) => f.kind === 'boss' && !f.dead);
        if (!boss || boss.seen < 1.5) return;
        escortT -= dt;
        if (escortT > 0) return;
        escortT = Math.max(5, 10 - stage * 0.6);
        let alive = 0;
        for (const f of foes) if (!f.dead && f.kind !== 'boss' && f.kind !== 'hostage' && f.kind !== 'suit' && f.kind !== 'crate') alive++;
        const cap = 2 + Math.min(4, Math.floor(stage / 2) + 1);
        if (alive >= cap) return;
        const lane = () => Z_MIN + 0.2 + rng() * (Z_MAX - Z_MIN - 0.4);
        const k = waveNo++ % 4;
        const n = Math.min(cap - alive, 2 + (stage >= 3 ? 1 : 0));
        if (k === 0) {
          for (let i = 0; i < n; i++) spawn('soldier', camX - halfW - 0.8 - i * 0.9, lane(), { vr: i === 0 && stage >= 3 ? 'brute' : undefined });
          warn('L');
          popups.current?.pop('⚠ BACKUP BEHIND!', ...xy(camX - halfW * 0.6, camY + 2.8, 0), { color: '#f87171', size: 'md' });
        } else if (k === 1) {
          for (let i = 0; i < n; i++) spawn(i % 2 && stage >= 2 ? 'grenadier' : 'soldier', camX - halfW + 1.2 + rng() * halfW, lane(), { para: true });
          popups.current?.pop('▼ PARATROOPERS ▼', ...xy(camX, camY + 4.4, 0), { color: '#fde047', size: 'md' });
        } else if (k === 2) {
          for (let i = 0; i < Math.min(n, 2); i++) spawn(stage >= 2 && i ? 'jet' : 'drone', camX - halfW - 1 - i * 1.4, lane());
          warn('L');
        } else {
          spawn('soldier', camX - halfW - 0.8, lane(), { vr: stage >= 2 ? 'sniper' : undefined });
          if (n > 1) spawn('soldier', camX - halfW - 1.8, lane());
          warn('L');
        }
        if (!escortCalled) {
          escortCalled = true;
          popups.current?.banner('THE BOSS CALLED BACKUP!', '#f87171');
        }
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
        const firing = inp.fire || keys.has('j') || pad.fire || (autoRef.current && playing && !!aimTarget());
        const jumpHeld = inp.jumpHeld || keys.has(' ') || keys.has('l') || pad.jump;
        if (testMode)
          (window as unknown as Record<string, unknown>).__gr = {
            firing,
            shots: shots.length,
            foes: foes.map((f) => [f.kind, +f.x.toFixed(1), +f.z.toFixed(1), f.hp, f.vr ?? '', f.para ? 1 : 0, f.zone ? 1 : 0, +f.y.toFixed(1)]),
            p: [+p.x.toFixed(1), +p.y.toFixed(1), +p.z.toFixed(1)],
            ground: p.ground,
            suit: p.suit,
            weapon: p.weapon,
            stage,
            playing,
            score: book.score,
            breakdown: book.breakdown(),
            zones: zones.map((z) => [z.state, z.left, z.quota, z.lockX]),
            route,
            pendingFork,
            forkAt,
            go: goState,
            camX: +camX.toFixed(2),
            halfW: +halfW.toFixed(2),
            ramps: ledges.filter((l) => l.ramp !== undefined && l.stage === stage).map((l) => [l.x0, l.x1, l.y]),
            hiDecks: ledges.filter((l) => l.hi !== undefined && l.stage === stage).map((l) => [+l.x0.toFixed(2), +l.x1.toFixed(2), +l.y.toFixed(2)]),
          };
        const inSuit = p.suit > 0;
        const lvl = stage - 1;

        // ---- you
        const prevY = p.y;
        if (playing) {
          p.moving = move !== 0;
          if (move) p.face = Math.sign(move);
          const nx = p.x + move * (inSuit ? 4.3 : RUN_V) * (p.speedT > 0 ? 1.4 : 1) * dt;
          if (gY(nx) <= p.y + (inSuit ? 0.45 : 0.32)) p.x = nx;
          p.z = THREE.MathUtils.clamp(p.z + step * STEP_V * (p.speedT > 0 ? 1.4 : 1) * dt, Z_MIN, Z_MAX);
          p.stepT = step;
          if (inp.jump && p.ground) {
            p.vy = inSuit ? 12 : JUMP_V;
            p.ground = false;
            p.hover = inSuit ? 0.9 : 0;
            sound.playJump();
          }
          // DASH: a quick burst (any direction you're pushing) with dodge frames, then a short cooldown
          p.dashCd = Math.max(0, p.dashCd - dt);
          if (inp.dash && p.dashCd <= 0) {
            p.dashT = 0.24;
            p.dashCd = inSuit ? 1.4 : 0.9;
            p.dashDx = move !== 0 ? Math.sign(move) : step !== 0 ? 0 : p.face;
            p.dashDz = step !== 0 ? Math.sign(step) : 0;
            p.inv = Math.max(p.inv, 0.32);
            sound.playSwish();
            haptic('light');
            pushHud({ dash: 0 }, true);
          }
          if (p.dashT > 0) {
            p.dashT -= dt;
            const dxs = p.x + p.dashDx * 14 * dt;
            if (gY(dxs) <= p.y + 0.45) p.x = dxs;
            p.z = THREE.MathUtils.clamp(p.z + p.dashDz * 10 * dt, Z_MIN, Z_MAX);
            if (Math.random() < dt * 40) particles.emit(tmpV.set(p.x - p.dashDx * 0.3, p.y + 0.8, p.z), inSuit ? 0xbef264 : 0xa78bfa, { count: 2, speed: 0.6, life: 0.25, gravity: 0 });
            if (p.dashT <= 0) pushHud({ dash: 1 }, true);
          }
          if (inp.eject && inSuit) leaveSuit(true);
          p.ejectT = Math.max(0, p.ejectT - dt);
          p.mcool -= dt;
          if (inp.bomb) {
            if (inSuit) {
              if (p.missiles > 0 && p.mcool <= 0) {
                // two homing missiles from the shoulder pod
                p.mcool = 0.45;
                p.missiles = Math.max(0, p.missiles - 2);
                suit.mpod.getWorldPosition(tmpV);
                const tg = aimTarget();
                for (const dz of [-0.2, 0.2]) fire('suitmsl', tmpV.x, tmpV.y + 0.1, p.z + dz, p.face * 4, 5, dz * 4, { dmg: 5, home: 6, target: tg, life: 3.5 });
                sound.playThunk(0.9);
                hudSync();
              }
            } else if (p.bombs > 0) {
              p.bombs -= 1;
              const tg = aimTarget();
              const vz = tg ? THREE.MathUtils.clamp((tg.z - p.z) / 0.9, -2, 2) : 0;
              fire('bomb', p.x + p.face * 0.3, p.y + 1.5, p.z, p.face * 6.5, 6, vz, { g: 1, dmg: 5 });
              sound.playSwish();
              hudSync();
            }
          }
          p.cool -= dt;
          const close = !inSuit && firing && p.cool <= 0 ? foes.find((f) => !f.dead && TROOP.has(f.kind) && f.kind !== 'jet' && Math.abs(f.x - p.x) < 0.95 && (f.x - p.x) * p.face > -0.25 && Math.abs(f.z - p.z) < 0.55 && Math.abs(f.y - p.y) < 1.1) : undefined;
          if (close) {
            // knife: up close FIRE slashes instead, one hit on any trooper (riot shields too)
            p.cool = 0.3;
            p.knifeT = 0.22;
            sound.playSwish();
            haptic('tap');
            particles.emit(tmpV.set(close.x, close.y + 1.1, close.z + 0.2), 0xffffff, { count: 8, speed: 3, life: 0.2, gravity: 0 });
            close.hp = 0;
            killFoe(close, 'knife');
          } else if (firing && p.cool <= 0) {
            const tg = aimTarget();
            let ang = 0;
            let vz = 0;
            const origin = inSuit ? suit.muzzle.getWorldPosition(tmpV) : muzzle.getWorldPosition(tmpV);
            const mx = inSuit ? origin.x : p.x + p.face * 0.55;
            const my = inSuit ? origin.y : Math.max(p.y + 0.8, origin.y);
            if (tg) {
              const ty = tg.y + tg.h * 0.5;
              const dist = Math.max(0.5, Math.abs(tg.x - mx));
              ang = THREE.MathUtils.clamp(Math.atan2(ty - my, dist), -0.6, 0.95);
              vz = THREE.MathUtils.clamp(((tg.z - p.z) * BULLET_V) / dist, -8, 8);
            }
            const dmgK = p.powerT > 0 ? 2 : 1;
            const shoot = (kind: ShotKind, a: number, speed: number, dmg: number, extra: { life?: number; vz?: number; home?: number; target?: Foe | null } = {}) => {
              if (kind !== 'flame') mShots++;
              return fire(kind, mx, my, p.z, Math.cos(a) * speed * p.face, Math.sin(a) * speed, extra.vz ?? (vz * speed) / BULLET_V, { dmg: dmg * dmgK, life: extra.life, home: extra.home, target: extra.target });
            };
            if (inSuit) {
              const mw = p.mech;
              if (mw === 'cannon') {
                // big shells that burst on impact
                p.cool = 0.42;
                shoot('rocket', ang * 0.8, 13, 5, { life: 1.6 });
                sound.playThunk(0.7);
                feel.kick(0.25);
              } else if (mw === 'flame') {
                p.cool = 0.045;
                shoot('flame', ang * 0.7 + (Math.random() - 0.5) * 0.16, 11, 0.9, { life: 0.5 });
              } else if (mw === 'laser') {
                p.cool = 0.11;
                shoot('laser', ang, 32, 2.2, { life: 0.8 });
                sound.playLaser();
              } else {
                p.cool = 0.07;
                shoot('suitgun', ang + (Math.random() - 0.5) * 0.05, 20, 1.5);
                sound.playShot(true);
                p.spinG = 0.15;
              }
            } else {
              const w = p.weapon;
              if (w === 'H') {
                p.cool = WEAPONS.H.rate;
                shoot('heavy', ang + (Math.random() - 0.5) * 0.06, BULLET_V, 2);
                sound.playShot(true);
              } else if (w === 'R') {
                p.cool = WEAPONS.R.rate;
                shoot('rocket', ang * 0.5, 8, 4, { home: 5, target: tg, life: 3 });
                sound.playThunk(1.1);
              } else if (w === 'F') {
                p.cool = WEAPONS.F.rate;
                shoot('flame', ang * 0.7 + (Math.random() - 0.5) * 0.12, 9, 0.6, { life: 0.36 });
              } else if (w === 'S') {
                p.cool = WEAPONS.S.rate;
                for (const k of [-2, -1, 0, 1, 2]) shoot('pellet', ang + k * 0.11, 16, 1.6, { life: 0.3, vz: (vz * 16) / BULLET_V + k * 0.9 });
                sound.playShot(true);
                feel.kick(0.2);
              } else if (w === 'L') {
                p.cool = WEAPONS.L.rate;
                shoot('laser', ang, 30, 1.6, { life: 0.8 });
                sound.playLaser();
              } else if (w === 'C') {
                // enemy chaser: bullets that curve onto the nearest target
                p.cool = WEAPONS.C.rate;
                shoot('heavy', ang + (Math.random() - 0.5) * 0.2, 15, 1.3, { home: 7, target: tg, life: 1.6 });
                sound.playShot(false);
              } else if (w === 'G') {
                p.cool = WEAPONS.G.rate;
                mShots++;
                fire('bomb', mx, my, p.z, p.face * 8.5, 4.2 + Math.max(0, ang) * 4, (vz * 8.5) / BULLET_V, { g: 1, dmg: 3 * dmgK });
                sound.playThunk(1.3);
              } else {
                p.cool = 0.17;
                shoot('bullet', ang, BULLET_V, 1);
                sound.playShot(false);
              }
              if (w !== 'pistol') {
                p.ammo -= w === 'S' ? 1 : 1;
                if (p.ammo <= 0) {
                  popups.current?.banner(`${WEAPONS[w].name} EMPTY`, '#fdba74');
                  p.weapon = 'pistol';
                  p.ammo = 0;
                }
                pushHud({ ammo: Math.max(0, Math.ceil(p.ammo)), weapon: p.weapon });
              }
            }
            if (p.rapidT > 0) p.cool *= 0.5;
            p.fireT = 0.08;
            if (!inSuit && (p.weapon === 'pistol' || p.weapon === 'H' || p.weapon === 'S')) particles.emit(tmpV.set(p.x, p.y + 1.25, p.z + 0.1), 0xd4a017, { count: 1, speed: 1.6, life: 0.45, gravity: 9 });
            else if (inSuit) particles.emit(tmpV.set(p.x, p.y + 1.3, p.z + 0.2), 0xd4a017, { count: 1, speed: 2, life: 0.45, gravity: 9 });
          }
        }
        inp.jump = false;
        inp.bomb = false;
        inp.eject = false;
        inp.dash = false;
        // gravity, with the suit's hover thrusters when JUMP is held on the way down
        const hovering = inSuit && jumpHeld && p.vy < 0 && p.hover > 0 && !p.ground;
        if (hovering) {
          p.hover -= dt;
          p.vy = Math.max(p.vy - GRAV * 0.15 * dt, -1.0);
        } else p.vy -= GRAV * dt;
        p.y += p.vy * dt;
        {
          const fl = floorAt(p.x, prevY, p.z);
          const wasGround = p.ground;
          if (p.y <= fl && (p.vy <= 0 || prevY >= fl - 0.34)) {
            if (!wasGround && p.vy < -6) {
              particles.emit(tmpV.set(p.x, fl + 0.05, p.z), 0xd6c3a0, { count: inSuit ? 16 : 6, speed: inSuit ? 3 : 1.4, life: 0.35, gravity: 2 });
              if (inSuit) {
                // suit stomp: crushes troops underfoot
                feel.kick(0.4);
                sound.playThunk(0.4);
                for (const f of foes) if (!f.dead && TROOP.has(f.kind) && Math.abs(f.x - p.x) < 0.95 && Math.abs(f.z - p.z) < 0.8 && Math.abs(f.y - fl) < 0.7) killFoe(f, 'stomp');
              }
            }
            p.y = fl;
            p.vy = 0;
            p.ground = true;
          } else if (wasGround && p.vy <= 0 && p.y > fl && p.y - fl < 0.3) {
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
        p.knifeT = Math.max(0, p.knifeT - dt);
        if (playing) {
          // timed power-ups and the mech's fuel
          const was = [Math.ceil(p.rapidT), Math.ceil(p.powerT), Math.ceil(p.speedT), Math.ceil(p.mechT)];
          p.rapidT = Math.max(0, p.rapidT - dt);
          p.powerT = Math.max(0, p.powerT - dt);
          p.speedT = Math.max(0, p.speedT - dt);
          if (inSuit) {
            p.mechT -= dt;
            if (p.mechT <= 0) {
              explode(p.x, p.y + 1, p.z, true);
              popups.current?.banner('MECH OUT OF POWER!', '#fdba74');
              p.suit = 1;
              leaveSuit(false);
              p.inv = 1.5;
            }
          }
          const now = [Math.ceil(p.rapidT), Math.ceil(p.powerT), Math.ceil(p.speedT), Math.ceil(Math.max(0, p.mechT))];
          if (now.some((v, i) => v !== was[i])) pushHud({ rapid: now[0], power: now[1], speed: now[2], mechT: p.suit > 0 ? now[3] : 0, mech: p.mech });
        }
        if (comboT > 0) {
          comboT -= dt;
          if (comboT <= 0) {
            combo = 0;
            pushHud({ combo: 0 }, true);
          }
        }
        if (p.shield > 0) p.shield -= dt;
        const stageEnd = stage * STAGE_LEN;
        const leftWall = camX - halfW + 0.4;
        // a battle screen holds the camera (and you) until every unit it sends is down
        const zLock = zones.find((z) => z.state !== 'clear');
        const lockX = zLock && !bossOn ? zLock.lockX : Infinity;
        const rightWall = bossOn ? stageEnd - 1 : Math.min(camX + halfW - 0.4, lockX - 0.4);
        for (const f of foes) {
          if (f.dead || (f.kind !== 'tank' && f.kind !== 'crate' && !(f.kind === 'boss' && f.boss !== 'heli'))) continue;
          if (Math.abs(p.z - f.z) > f.d / 2 + 0.2) continue;
          const half = f.w / 2 + pw();
          if (Math.abs(p.x - f.x) < half && p.y < f.y + f.h * 0.8) p.x = f.x + Math.sign(p.x - f.x || -1) * half;
        }
        p.x = THREE.MathUtils.clamp(p.x, leftWall, rightWall);
        const want = bossOn ? stageEnd - halfW + 3.6 : Math.min(p.x + halfW * 0.35, lockX - halfW);
        camX = Math.max(camX, camX + (want - camX) * Math.min(1, dt * 4));
        const wantY = Math.max(gY(camX) * 0.55 + gY(p.x) * 0.45, p.y * 0.75 + gY(p.x) * 0.25 - 0.2) + (bossOn && bossOf(stage) !== 'tank' ? 0.6 : 0);
        camY += (wantY - camY) * Math.min(1, dt * 2.6);
        if (!bossOn && p.x > stageEnd - halfW - 2 && !bossDown) {
          bossOn = true;
          popups.current?.banner(`${BOSSES[bossOf(stage)].name}!`, '#f87171');
          sound.playBuzzer();
        }

        if (playing) {
          tickZones(dt, stageEnd);
          tickEscorts(dt);
        }

        // ---- spawning as the screen reaches each spot
        while (spawns.length && spawns[0].x < camX + halfW + 1) {
          // a road's units wait until you've picked your road
          if (spawns[0].route && pendingFork >= 0 && !route) break;
          const s = spawns.shift()!;
          if (s.route && route !== s.route) continue;
          const edge = camX + halfW + 0.8;
          const lane = () => Z_MIN + 0.2 + rng() * (Z_MAX - Z_MIN - 0.4);
          if (s.ledge) {
            const l = s.ledge;
            for (let i = 0; i < s.n; i++) {
              const x = THREE.MathUtils.clamp(s.x - i * 1.1, l.x0 + 0.4, l.x1 - 0.4);
              const z = l.deck ? THREE.MathUtils.clamp(lane(), l.z0 + 0.3, l.z1 - 0.3) : LEDGE_ZM;
              spawn(s.kind, x, z, { y: l.y, drop: s.drop, perch: l, vr: s.vr, route: s.route });
            }
          } else if (s.kind === 'suit') spawn('suit', Math.max(s.x, edge - 0.6), 0.1, { mech: MECH_LIST[(stage - 1 + Math.floor(rng() * 2)) % MECH_LIST.length] });
          else if (s.flank) {
            // a squad flanks from behind: the warning comes first, they need a beat to walk in
            for (let i = 0; i < s.n; i++) spawn(s.kind, camX - halfW - 0.8 - i * 0.9, lane());
            popups.current?.pop('⚠ BEHIND!', ...xy(camX - halfW * 0.65, camY + 2.6, 0), { color: '#f87171', size: 'md' });
            sound.playBuzzer();
          } else if (TROOP.has(s.kind) || s.kind === 'drone') for (let i = 0; i < s.n; i++) spawn(s.kind, edge + i * (s.kind === 'drone' ? 1.4 : 0.9), lane(), { vr: s.vr, route: s.route });
          else if (s.kind === 'tank') spawn('tank', edge + 1.2, THREE.MathUtils.clamp(lane(), -0.8, 0.6));
          else if (s.kind === 'boss') {
            const bk = bossOf(stage);
            const b = spawn('boss', stageEnd + 1.3, -0.1, { boss: bk });
            pushHud({ boss: b.hp, bossMax: b.hp, bossName: BOSSES[bk].name }, true);
          } else spawn(s.kind, Math.max(s.x, edge - 0.3), lane(), { drop: s.drop });
        }

        // ---- enemies
        const onScreen = (f: Foe) => f.x < camX + halfW - 0.1 && f.x > camX - halfW - 1;
        for (const f of foes) {
          f.t += dt;
          f.flash = Math.max(0, f.flash - dt * 6);
          f.recoil = Math.max(0, f.recoil - dt * 6);
          if (onScreen(f)) f.seen += dt;
          if (f.dead) {
            f.dieT += dt;
            if (TROOP.has(f.kind)) {
              f.x += f.vx * dt;
              f.vy -= GRAV * dt;
              f.y = Math.max(floorAt(f.x, f.y, f.z), f.y + f.vy * dt);
              f.mesh.rotation.z = Math.min(Math.PI / 2, f.dieT * 6) * (f.mesh.rotation.y ? 1 : -1);
            } else if (f.kind === 'drone' || (f.kind === 'boss' && f.boss === 'heli')) {
              f.vy -= GRAV * dt * 0.6;
              f.y = Math.max(gY(f.x), f.y + f.vy * dt);
              f.mesh.rotation.z += dt * 4;
              if (f.shadow) f.shadow.visible = false;
            } else f.mesh.scale.multiplyScalar(1 - dt * 2.4);
            f.mesh.position.set(f.x, f.y, f.z);
            if (f.shadow && f.kind !== 'drone') f.shadow.visible = false;
            continue;
          }
          const dx = p.x - f.x;
          const d = Math.abs(dx);
          if (TROOP.has(f.kind) && f.para) {
            // paratrooper: drifts down, can't shoot until it lands
            f.y -= 2.3 * dt;
            f.x += Math.sin(f.t * 1.3) * 0.25 * dt;
            f.mesh.rotation.z = Math.sin(f.t * 2) * 0.12;
            f.face = Math.sign(p.x - f.x) || 1;
            f.mesh.rotation.y = f.face < 0 ? 0 : Math.PI;
            f.parts.lL.rotation.z = 0.3;
            f.parts.lR.rotation.z = -0.2;
            const fl = floorAt(f.x, f.y + 0.2, f.z);
            if (f.y <= fl) {
              f.y = fl;
              f.mesh.remove(f.para);
              f.para = null;
              f.mesh.rotation.z = 0;
              f.seen = 0.2;
              f.cool = 0.6 + rng() * 0.6;
              particles.emit(tmpV.set(f.x, fl + 0.05, f.z), 0xd6c3a0, { count: 6, speed: 1.2, life: 0.35, gravity: 2 });
              const lg = ledges.find((l) => f.x >= l.x0 && f.x <= l.x1 && Math.abs(l.y - fl) < 0.05 && f.z >= l.z0 - 0.08 && f.z <= l.z1 + 0.08);
              if (lg) f.perch = lg;
            }
            f.mesh.position.set(f.x, f.y, f.z);
            setWhite(f, f.flash > 0.55);
            if (f.shadow) {
              // the landing spot
              const sf = floorAt(f.x, f.y, f.z);
              f.shadow.position.set(f.x, sf + 0.03, f.z);
              f.shadow.scale.setScalar(Math.max(0.3, 0.9 - (f.y - sf) * 0.06));
            }
            continue;
          }
          if (TROOP.has(f.kind)) {
            const jet = f.kind === 'jet';
            const brute = f.vr === 'brute';
            const sniper = f.vr === 'sniper';
            if (f.perch) {
              // on a platform: walk along it toward you, never off the edge
              f.y = f.perch.y;
              const stop = sniper ? 99 : f.kind === 'grenadier' || f.kind === 'rocket' ? 3.5 : 2.2;
              const sp = (brute ? 0.8 : 1.2) + lvl * 0.1;
              f.vx = f.perch.deck && d > stop && f.aim <= 0 ? Math.sign(dx) * sp : 0;
              f.x = THREE.MathUtils.clamp(f.x + f.vx * dt, f.perch.x0 + 0.3, f.perch.x1 - 0.3);
            } else if (jet) {
              const side = Math.sign(f.x - p.x) || 1;
              const tx = p.x + side * Math.min(4, halfW * 0.8);
              if (f.aim <= 0) f.x += THREE.MathUtils.clamp(tx - f.x, -1, 1) * 2.2 * dt;
              f.y += (gY(f.x) + 2.5 + Math.sin(f.t * 1.7) * 0.4 - f.y) * Math.min(1, dt * 3);
              (f.parts.fA as THREE.Sprite).scale.setScalar(0.35 + Math.random() * 0.2);
              (f.parts.fB as THREE.Sprite).scale.setScalar(0.35 + Math.random() * 0.2);
            } else {
              const stopAt = sniper ? Math.min(8, halfW * 1.45) : brute ? Math.min(4, halfW * 0.8) : f.kind === 'shield' ? 0.85 : f.kind === 'rocket' ? Math.min(6.5, halfW * 1.15) : f.kind === 'grenadier' ? Math.min(5, halfW * 0.95) : Math.min(5.5, halfW * 1.05) - (f.t % 7 > 5 ? 2 : 0);
              const sp = (brute ? 0.85 : f.kind === 'shield' ? 1.15 : 1.4) + lvl * 0.15;
              f.vx = d > stopAt && f.aim <= 0 ? Math.sign(dx) * sp : 0;
              // in a locked fight nobody waits off-screen: walk in until you can be shot
              if ((f.zone || bossOn) && f.aim <= 0) {
                if (f.x > camX + halfW - 0.7) f.vx = -sp;
                else if (f.x < camX - halfW + 0.7) f.vx = sp;
              }
              const nx = f.x + f.vx * dt;
              if (gY(nx) <= f.y + 0.9) f.x = nx;
              f.y += (gY(f.x) - f.y) * Math.min(1, dt * 12);
            }
            // facing: riot shields turn slowly (jump over and shoot their backs)
            const wantF = Math.sign(dx) || 1;
            if (f.kind === 'shield') {
              if (wantF !== f.face) {
                f.turn += dt;
                if (f.turn > 0.6) {
                  f.face = wantF;
                  f.turn = 0;
                }
              } else f.turn = 0;
            } else f.face = wantF;
            f.mesh.rotation.y = f.face < 0 ? 0 : Math.PI;
            const walking = f.vx !== 0;
            const sw = walking ? Math.sin(f.t * 10) * 0.6 : jet ? 0.3 : 0;
            f.parts.lL.rotation.z = sw;
            f.parts.lR.rotation.z = jet ? -0.1 : -sw;
            const kneel = f.kind === 'rocket' && !walking && !f.perch;
            f.parts.torso.position.y = (kneel ? 0.62 : 0.9) + (walking ? Math.abs(Math.sin(f.t * 10)) * 0.04 : 0);
            if (kneel) {
              f.parts.lL.rotation.z = -1.2;
              f.parts.lR.rotation.z = 0.9;
            }
            const aimP = f.parts.aimP;
            const tele = (sniper ? 1.15 : brute ? 0.7 : (TELE[f.kind] ?? 0.5)) * Math.max(0.68, 1 - lvl * 0.05);
            if (f.kind === 'grenadier') aimP.rotation.z += ((f.aim > 0 ? -1.4 * (1 - f.aim / tele) : 0) - aimP.rotation.z) * Math.min(1, dt * 10);
            else if (f.kind === 'shield') aimP.rotation.z += ((f.aim > 0 ? 1.2 * (1 - f.aim / tele) : f.recoil > 0 ? -1.4 : 0) - aimP.rotation.z) * Math.min(1, dt * 14);
            else {
              const elev = Math.atan2(chest() - (f.y + (kneel ? 1.08 : 1.36)), Math.max(0.5, d));
              aimP.rotation.z += (-elev - aimP.rotation.z) * Math.min(1, dt * 8);
              f.parts.rifle.position.x = (f.kind === 'rocket' ? 0.05 : -0.3) + f.recoil * 0.08;
            }
            f.cool -= dt;
            const muzzleS = f.parts.muzzle as THREE.Sprite;
            const inRange =
              f.kind === 'shield' ? d < 1.15 && Math.abs(p.z - f.z) < 0.65 && Math.abs(p.y - f.y) < 1.3 : f.kind === 'grenadier' ? d < halfW * 1.3 && d > 1.2 : f.kind === 'rocket' ? d < halfW * 1.7 : sniper ? d < halfW * 1.95 : d < halfW * 1.6;
            const gunY = f.y + (kneel ? 1.08 : 1.36) * (brute ? 1.35 : 1);
            if (sniper && f.beam) {
              // laser sight: tracks you, then holds still (brighter) for the last beat before the shot
              f.beam.visible = f.aim > 0 && playing;
              if (f.aim > 0) {
                const lockAt = tele * 0.4;
                if (f.aim > lockAt) {
                  f.aimX = p.x;
                  f.aimY = chest();
                  f.aimZ = p.z;
                }
                const ox = f.x + (Math.sign(dx) || 1) * 1.05;
                tmpD.set(f.aimX! - ox, f.aimY! - gunY, f.aimZ! - f.z);
                const L = tmpD.length() + 2;
                tmpD.normalize();
                f.beam.quaternion.setFromUnitVectors(X_AXIS, tmpD);
                f.beam.position.set(ox + (tmpD.x * L) / 2, gunY + (tmpD.y * L) / 2, f.z + (tmpD.z * L) / 2);
                const locked = f.aim <= lockAt;
                f.beam.scale.set(L, locked ? 0.055 : 0.025, locked ? 0.055 : 0.025);
                sniperBeamMat.opacity = locked ? 0.95 : 0.55;
              }
            }
            if (f.aim > 0) {
              f.aim -= dt;
              muzzleS.scale.setScalar(0.25 + (1 - f.aim / tele) * 0.5 + Math.sin(f.t * 40) * 0.04);
              if (f.aim <= 0) {
                muzzleS.scale.setScalar(0);
                const sgn = Math.sign(dx) || 1;
                if (f.kind === 'shield') {
                  f.recoil = 1;
                  sound.playSwish();
                  if (d < 1.2 && Math.abs(p.z - f.z) < 0.65 && Math.abs(p.y - f.y) < 1.3) hurt();
                  f.cool = 1.2;
                } else if (canFire()) {
                  if (f.kind === 'grenadier') lob('grenade', f.x, f.y + 1.6, f.z, p.x, p.z, 1.0);
                  else if (f.kind === 'rocket') {
                    const ox = f.x + sgn * 0.8;
                    const oy = f.y + (kneel ? 1.18 : 1.46);
                    tmpD.set(p.x - ox, chest() - oy, p.z - f.z).normalize().multiplyScalar(4.3 + lvl * 0.15);
                    fire('emsl', ox, oy, f.z, tmpD.x, tmpD.y, tmpD.z, { life: 5 });
                    shotFired();
                    sound.playThunk(0.9);
                  } else if (sniper) {
                    // one fast round at where the laser held: move off the line
                    const ox = f.x + sgn * 1.05;
                    tmpD.set(f.aimX! - ox, f.aimY! - gunY, f.aimZ! - f.z).normalize().multiplyScalar(13 + lvl * 0.4);
                    fire('ebullet', ox, gunY, f.z, tmpD.x, tmpD.y, tmpD.z);
                    shotFired();
                    sound.playShot(true);
                  } else if (brute) {
                    // three-round burst, each aimed where you are at that moment
                    aimShot(f.x + sgn * 1.2, gunY, f.z, Math.min(6, 4.4 + lvl * 0.25));
                    for (let k = 1; k < 3; k++)
                      later(k * 150, () => {
                        if (!playing || f.dead) return;
                        aimShot(f.x + (Math.sign(p.x - f.x) || 1) * 1.2, gunY, f.z, Math.min(6, 4.4 + lvl * 0.25));
                        sound.playShot(false);
                      });
                    sound.playShot(false);
                  } else {
                    aimShot(f.x + sgn * 0.75, f.y + 1.36, f.z, Math.min(6.4, 4.2 + lvl * 0.25));
                    sound.playShot(false);
                  }
                  f.recoil = 1;
                }
                if (f.kind !== 'shield') f.cool = Math.max(0.72, (sniper ? 3.2 : brute ? 2.4 : f.kind === 'rocket' ? 2.7 : 1.9) - lvl * 0.26) * (0.7 + rng() * 0.6);
              }
            } else if (playing && onScreen(f) && f.seen > 0.9 && f.cool <= 0 && inRange) {
              if (f.kind === 'shield' || canFire()) f.aim = tele;
              else f.cool = 0.3;
            }
            if (!jet && f.kind !== 'shield' && d < 0.45 && Math.abs(p.z - f.z) < 0.45 && Math.abs(p.y - f.y) < 1.2) hurt();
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
              f.shadow.position.set(f.x, floorAt(f.x, f.y - 0.5, f.z) + 0.03, f.z);
              const warn = f.aim > 0 ? 1 - f.aim / 0.55 : 0;
              f.shadow.scale.setScalar(0.7 + warn * 0.5);
              f.shadow.material = warn > 0 ? dangerMat : shadowMat;
            }
            f.parts.bomb.visible = f.cool < 0.6 || f.aim > 0;
            if (f.aim > 0) {
              f.aim -= dt;
              if (f.aim <= 0) {
                if (canFire()) {
                  fire('shell', f.x, f.y - 0.3, f.z, 0, -0.5, 0, { g: 0.45 });
                  shotFired();
                }
                f.cool = Math.max(0.95, 2.1 - lvl * 0.22);
              }
            } else if (playing && onScreen(f) && f.seen > 0.9 && f.cool <= 0 && d < 1.3 && Math.abs(p.z - f.z) < 0.9) {
              if (canFire()) f.aim = 0.55;
              else f.cool = 0.3;
            }
          } else if (f.kind === 'tank') {
            if ((d > Math.min(6, halfW * 1.1) || f.x > camX + halfW - 1.3) && f.aim <= 0) {
              const nx = f.x - (0.7 + lvl * 0.08) * dt;
              if (gY(nx) <= f.y + 0.9) f.x = nx;
              for (const w of f.spin) w.rotation.y += dt * 3;
            }
            f.y += (gY(f.x) - f.y) * Math.min(1, dt * 10);
            const slope = (gY(f.x + 0.6) - gY(f.x - 0.6)) / 1.2;
            f.mesh.rotation.z += (Math.atan(THREE.MathUtils.clamp(slope, -0.6, 0.6)) - f.mesh.rotation.z) * Math.min(1, dt * 6);
            const elev = THREE.MathUtils.clamp(0.25 + d * 0.03, 0.2, 0.5);
            f.parts.pivot.rotation.z += (-elev - f.parts.pivot.rotation.z) * Math.min(1, dt * 4);
            (f.parts.cmdr as THREE.Group).position.y = 0.3 + Math.sin(f.t * 0.7) * 0.05;
            if (f.hp < f.maxHp * 0.4 && Math.random() < dt * 8) particles.emit(tmpV.set(f.x + 0.4, f.y + 1.2, f.z), 0x3f3f46, { count: 2, speed: 0.8, life: 1.0, gravity: -2 });
            const muzzleS = f.parts.muzzle as THREE.Sprite;
            f.cool -= dt;
            if (f.aim > 0) {
              f.aim -= dt;
              muzzleS.scale.setScalar((1 - f.aim / 0.6) * 0.9 + Math.sin(f.t * 30) * 0.06);
              if (f.aim <= 0) {
                muzzleS.scale.setScalar(0);
                if (canFire()) {
                  lob('shell', f.x - 1.4, f.y + 1.15, f.z, p.x, p.z, 1.15);
                  sound.playThunk(0.6);
                  f.mesh.position.x += 0.1;
                }
                f.cool = Math.max(1.8, 3.0 - lvl * 0.2);
              }
            } else if (playing && onScreen(f) && f.seen > 0.9 && f.cool <= 0) {
              if (canFire()) f.aim = 0.6;
              else f.cool = 0.3;
            }
          } else if (f.kind === 'boss') {
            bossTick(f, dt);
            if (f.hp < f.maxHp * 0.35 && Math.random() < dt * 10) particles.emit(tmpV.set(f.x + (Math.random() - 0.5) * f.w * 0.6, f.y + f.h * 0.8, f.z), 0x3f3f46, { count: 2, speed: 1, life: 1.1, gravity: -2 });
          } else if (f.kind === 'hostage') {
            if (!f.freed && d < 0.6 && Math.abs(p.z - f.z) < 0.7 && Math.abs(p.y - f.y) < 1) freeHostage(f);
            if (f.freed) {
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
          } else if (f.kind === 'suit') {
            f.y = gY(f.x);
            f.parts.arrow.position.y = 2.6 + Math.sin(f.t * 4) * 0.12;
            if (playing && p.ejectT <= 0 && d < 0.8 && Math.abs(p.z - f.z) < 0.8 && Math.abs(p.y - f.y) < 1.2) {
              if (p.suit > 0) {
                p.suit = SUIT_MAX;
                p.missiles = Math.max(p.missiles, 16);
                popups.current?.banner('SUIT REPAIRED', '#bef264');
                sound.playPowerup();
                hudSync();
              } else enterSuit(f.hp, 16, f.mech, f.fuel);
              f.dead = true;
              f.dieT = 9;
              continue;
            }
          } else if (f.kind === 'crate' && !f.perch) f.y = gY(f.x);
          f.mesh.position.set(f.x, f.y, f.z);
          if (f.shadow && f.kind !== 'drone') {
            const sf = floorAt(f.x, f.y + 0.1, f.z);
            f.shadow.position.set(f.x, sf + 0.03, f.z);
            f.shadow.visible = f.kind !== 'hostage' || !f.freed;
          }
          if (f.kind !== 'boss' && f.kind !== 'tank') setWhite(f, f.flash > 0.55);
          if (f.flash > 0) {
            f.mesh.position.x += (Math.random() - 0.5) * 0.06 * f.flash;
            const base = f.kind === 'boss' ? (f.boss === 'tank' ? 1.8 : f.boss === 'heli' ? 1.25 : 1) : 1;
            f.mesh.scale.setScalar(base * (1 + f.flash * 0.04));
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
        lockT = Math.max(0, lockT - dt);
        reticle.visible = lockT > 0 && playing;
        if (reticle.visible) {
          reticle.position.set(p.x, chest(), p.z + 0.3);
          reticle.scale.setScalar(0.9 + lockT * 0.8);
          reticle.material.rotation = clock * 3;
        }
        for (const s of shots) {
          s.life -= dt;
          s.age += dt;
          if (s.g) s.vy -= GRAV * s.g * dt;
          // homing: your rockets/missiles chase their target; enemy missiles only for a moment
          if (s.home > 0) {
            if (s.mine) {
              if (!s.target || s.target.dead) s.target = aimTargetFrom(s);
              if (s.target) {
                if (s.age > 0.15) steer(s, s.target.x, s.target.y + s.target.h * 0.5, s.target.z, s.home, dt);
                const sp = Math.hypot(s.vx, s.vy, s.vz);
                if (sp < 15) {
                  const k = (sp + dt * 18) / sp;
                  s.vx *= k;
                  s.vy *= k;
                  s.vz *= k;
                }
              } else if (s.vy > 0) s.vy -= GRAV * 0.3 * dt;
            } else if (s.age < s.home) steer(s, p.x, chest(), p.z, 2.2, dt);
            else if (s.age < s.home + 0.1) {
              const sp = Math.hypot(s.vx, s.vy, s.vz);
              const k = Math.min(5.5, sp + dt * 4) / sp;
              s.vx *= k;
              s.vy *= k;
              s.vz *= k;
            }
          }
          s.x += s.vx * dt;
          s.y += s.vy * dt;
          s.z += s.vz * dt;
          s.mesh.position.set(s.x, s.y, s.z);
          if (s.kind === 'rocket' || s.kind === 'suitmsl' || s.kind === 'emsl') {
            tmpD.set(s.vx, s.vy, s.vz).normalize();
            s.mesh.quaternion.setFromUnitVectors(X_AXIS, tmpD);
            if (Math.random() < dt * 30) particles.emit(tmpV.set(s.x - tmpD.x * 0.3, s.y - tmpD.y * 0.3, s.z), 0x9ca3af, { count: 1, speed: 0.3, life: 0.5, gravity: -1 });
          }
          if (s.kind === 'flame') s.mesh.scale.setScalar(0.3 + s.age * 3.2);
          if (s.kind === 'wave') {
            s.y = gY(s.x) + 0.28;
            if (Math.random() < dt * 20) particles.emit(tmpV.set(s.x, s.y, (Math.random() - 0.5) * 2.6), 0xd6a06a, { count: 2, speed: 1.5, life: 0.4, gravity: 3 });
          }
          if (s.marker) s.marker.scale.setScalar(0.85 + Math.sin(clock * 18) * 0.15);
          if (s.shadow) s.shadow.position.set(s.x, floorAt(s.x, s.y, s.z) + 0.03, s.z);
          if (s.kind === 'bomb' || s.kind === 'shell' || s.kind === 'grenade') s.mesh.rotation.z += dt * 6;
          const fl = floorAt(s.x, s.y + 0.2, s.z);
          const lo = Math.min(s.x - s.vx * dt, s.x);
          const hi = Math.max(s.x - s.vx * dt, s.x);
          if (s.mine) {
            if (s.kind === 'bomb') {
              if (s.y <= fl + 0.12) {
                s.life = 0;
                explode(s.x, fl + 0.3, s.z, true);
                splash(s.x, fl + 0.5, s.z, 1.8, s.dmg);
              }
              continue;
            }
            const blast = s.kind === 'rocket' || s.kind === 'suitmsl';
            const pierce = s.kind === 'flame' || s.kind === 'laser';
            for (const f of foes) {
              if (f.dead || f.kind === 'suit' || (f.kind === 'hostage' && f.freed)) continue;
              if (s.hit?.has(f)) continue;
              if (lo < f.x + f.w / 2 && hi > f.x - f.w / 2 && s.y > f.y - 0.1 && s.y < f.y + f.h && Math.abs(s.z - f.z) < f.d / 2 + (s.kind === 'flame' ? 0.5 : 0.3)) {
                if (f.kind === 'hostage') {
                  freeHostage(f);
                  if (!pierce) s.life = 0;
                  break;
                }
                if (shieldBlocks(f, s)) {
                  s.life = 0;
                  particles.emit(tmpV.set(f.x + f.face * 0.4, s.y, f.z + 0.2), 0xe5e7eb, { count: 5, speed: 3, life: 0.2, gravity: 2 });
                  sound.playThunk(2.2);
                  break;
                }
                if (!s.counted) {
                  s.counted = true;
                  mHits++;
                }
                if (blast) {
                  s.life = 0;
                  explode(s.x, s.y, s.z, false);
                  splash(s.x, s.y, s.z, s.kind === 'suitmsl' ? 1.4 : 1.2, s.dmg);
                  break;
                }
                damage(f, s.dmg, s.x, s.y, s.z);
                if (pierce) s.hit!.add(f);
                else {
                  s.life = 0;
                  break;
                }
              }
            }
            // shoot enemy rockets out of the sky
            if (s.life > 0 && s.kind !== 'flame')
              for (const e of shots) {
                if (e.kind !== 'emsl' || e.life <= 0) continue;
                if (lo < e.x + 0.35 && hi > e.x - 0.35 && Math.abs(e.y - s.y) < 0.4 && Math.abs(e.z - s.z) < 0.6) {
                  e.life = 0;
                  if (!pierce) s.life = 0;
                  explode(e.x, e.y, e.z, false);
                  points({ 'Rockets shot down': 1 }, e.x, e.y + 0.5, e.z);
                  break;
                }
              }
            if (s.life > 0 && blast && s.y <= fl + 0.05) {
              s.life = 0;
              explode(s.x, fl + 0.2, s.z, false);
              splash(s.x, fl + 0.3, s.z, 1.2, s.dmg);
            }
          } else if (s.kind === 'ebullet' || s.kind === 'emsl') {
            if (lo < p.x + pw() && hi > p.x - pw() && s.y > p.y + 0.15 && s.y < p.y + ph() && Math.abs(s.z - p.z) < pd()) {
              s.life = 0;
              if (s.kind === 'emsl') explode(s.x, s.y, s.z, false);
              hurt(s.kind === 'emsl' ? 2 : 1);
            } else if (s.kind === 'emsl' && s.y <= fl + 0.05) {
              s.life = 0;
              explode(s.x, fl + 0.2, s.z, false);
            }
          } else if (s.kind === 'wave') {
            // only a jump clears it (ledges are safe too)
            if (lo < p.x + pw() && hi > p.x - pw() && p.y - gY(p.x) < 0.5) hurt(2);
          } else if ((s.kind === 'shell' || s.kind === 'grenade') && s.y <= fl + 0.1) {
            s.life = 0;
            explode(s.x, fl + 0.2, s.z, false);
            if (Math.abs(s.x - p.x) < 0.85 + pw() - 0.3 && Math.abs(s.z - p.z) < 0.75 && p.y - fl < 0.7 && p.y >= fl - 0.5) hurt(2);
          }
          if (s.life > 0 && s.kind !== 'bomb' && s.kind !== 'shell' && s.kind !== 'grenade' && s.kind !== 'wave' && s.kind !== 'emsl' && !(s.mine && (s.kind === 'rocket' || s.kind === 'suitmsl')) && s.y < gY(s.x) + 0.02) {
            s.life = 0;
            particles.emit(tmpV.set(s.x, gY(s.x) + 0.05, s.z), 0xd6c3a0, { count: 4, speed: 1.5, life: 0.25, gravity: 3 });
          }
          if (s.x < camX - halfW - 2 || s.x > camX + halfW + 3 || s.y < BOTTOM || s.y > camY + 14) s.life = 0;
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
          if (playing && Math.abs(k.x - p.x) < 0.6 + (inSuit ? 0.3 : 0) && Math.abs(k.z - p.z) < 0.75 && Math.abs(p.y + 0.5 - k.y) < 1.4) {
            if (k.kind in WEAPONS) {
              const w = k.kind as keyof typeof WEAPONS;
              p.ammo = p.weapon === w ? p.ammo + WEAPONS[w].ammo : WEAPONS[w].ammo;
              p.weapon = w;
              popups.current?.banner(WEAPONS[w].name + '!', '#fdba74');
            } else if (k.kind === 'bombs') {
              if (inSuit) {
                p.missiles += 8;
                popups.current?.banner('+8 MISSILES', '#86efac');
              } else {
                p.bombs = Math.min(9, p.bombs + 3);
                popups.current?.banner('+3 BOMBS', '#86efac');
              }
            } else if (k.kind === 'heart') {
              p.hearts = Math.min(HEARTS, p.hearts + 1);
              popups.current?.banner('+1 HEART', '#fda4af');
            } else if (k.kind === 'rapid') {
              p.rapidT = BOOST_TIME;
              popups.current?.banner('⚡ RAPID FIRE ×2', '#facc15');
            } else if (k.kind === 'power') {
              p.powerT = BOOST_TIME;
              popups.current?.banner('POWER SHOT · DOUBLE DAMAGE', '#f87171');
            } else if (k.kind === 'speed') {
              p.speedT = BOOST_TIME;
              popups.current?.banner('» SPEED BOOTS', '#38bdf8');
            } else if (k.kind === 'mech') {
              if (inSuit) {
                p.mechT = Math.min(MECH_TIME * 1.5, p.mechT + 12);
                popups.current?.banner('MECH POWER +12s', '#bef264');
              } else {
                // a slug drops out of the sky right next to you
                const mw = MECH_LIST[Math.floor(rng() * MECH_LIST.length)];
                const dx = THREE.MathUtils.clamp(p.x + p.face * 1.4, camX - halfW + 0.8, camX + halfW - 0.8);
                spawn('suit', dx, p.z, { mech: mw });
                explode(dx, gY(dx) + 0.4, p.z, false);
                popups.current?.banner(`MECH DROP · ${MECHS[mw].name}`, '#bef264');
              }
            } else {
              if (inSuit) {
                p.suit = Math.min(SUIT_MAX, p.suit + 3);
                popups.current?.banner('SUIT ARMOUR +3', '#bef264');
              } else {
                p.shield = 12;
                popups.current?.banner('SHIELD BUBBLE', '#67e8f9');
              }
            }
            sound.playPowerup();
            haptic('score');
            hudSync();
            scene.remove(k.mesh);
            pickups.splice(i, 1);
          } else if (k.x < camX - halfW - 2) {
            scene.remove(k.mesh);
            pickups.splice(i, 1);
          }
        }

        // ---- draw you
        body.position.set(p.x, p.y, p.z);
        const wantRY = (p.face > 0 ? Math.PI / 2 - (inSuit ? 0.15 : 0.3) : -Math.PI / 2 + (inSuit ? 0.15 : 0.3)) + p.stepT * -0.35 * p.face;
        body.rotation.y += (wantRY - body.rotation.y) * Math.min(1, dt * 14);
        // dash: a low forward lunge
        body.rotation.z = p.dashT > 0 && !inSuit ? -p.face * 0.5 : body.rotation.z * Math.max(0, 1 - dt * 16);
        me.updateAnimation(t, 'idle', dt);
        const walking = (p.moving || Math.abs(p.stepT) > 0.2) && p.ground;
        if (walking) p.run += dt * (inSuit ? 8 : 12);
        const sw = walking ? Math.sin(p.run) : 0;
        const tg = playing ? aimTarget() : null;
        lockS.visible = !!tg;
        if (tg) {
          lockS.position.set(tg.x, tg.y + tg.h + 0.38 + Math.sin(t * 6) * 0.06, tg.z);
          lockS.scale.setScalar(0.34);
        }
        const aimUp = tg ? THREE.MathUtils.clamp(Math.atan2(tg.y + tg.h * 0.5 - (p.y + (inSuit ? 1.3 : 1.2)), Math.abs(tg.x - p.x)), -0.6, 0.95) : 0;
        if (inSuit) {
          // mech legs, gatling spin, cannon pitch, thrusters
          const [hipA, kneeA, hipB, kneeB] = suit.legs;
          hipA.rotation.x = !p.ground ? -0.5 : sw * 0.55;
          hipB.rotation.x = !p.ground ? 0.2 : -sw * 0.55;
          kneeA.rotation.x = !p.ground ? 0.8 : Math.max(0, -sw) * 0.7;
          kneeB.rotation.x = !p.ground ? 0.4 : Math.max(0, sw) * 0.7;
          suit.pod.position.y = 1.45 + (walking ? Math.abs(Math.sin(p.run)) * 0.08 : Math.sin(t * 2) * 0.02);
          suit.cannon.rotation.x += (-aimUp - suit.cannon.rotation.x) * Math.min(1, dt * 10);
          p.spinG = Math.max(0, p.spinG - dt);
          suit.gatling.rotation.z += dt * (p.spinG > 0 ? 40 : 2);
          suit.flash.scale.setScalar(p.fireT > 0.03 ? 0.5 + Math.random() * 0.3 : 0);
          for (const th of suit.thr) th.scale.setScalar(hovering ? 0.6 + Math.random() * 0.3 : !p.ground && p.vy > 0 ? 0.4 : 0);
          me.leftLeg.rotation.set(-1.3, 0, 0);
          me.rightLeg.rotation.set(-1.3, 0, 0);
          me.rightArm.rotation.set(-0.9, 0, 0.1);
          me.leftArm.rotation.set(-0.9, 0, -0.1);
          suit.g.visible = p.inv <= 0 || Math.floor(t * 16) % 2 === 0;
          me.group.visible = true;
          knife.visible = false;
          slash.visible = false;
        } else {
          me.leftLeg.rotation.set(!p.ground ? -0.9 : sw * 0.7, 0, 0);
          me.rightLeg.rotation.set(!p.ground ? -0.4 : -sw * 0.7, 0, 0);
          me.group.position.y = walking ? Math.abs(Math.sin(p.run)) * 0.05 : 0;
          me.rightArm.rotation.set(-Math.PI / 2 - aimUp + p.fireT * 2, 0, 0.12);
          me.leftArm.rotation.set(-Math.PI / 2 - aimUp * 0.8 + 0.25, 0, -0.35);
          for (const [w, m] of Object.entries(wModels)) m.visible = w === p.weapon;
          muzzle.position.y = TIP[p.weapon];
          flashS.position.set(0, TIP[p.weapon] - 0.08, 0.04);
          flashS.material = p.weapon === 'L' ? glowCyan : p.weapon === 'F' ? glowFlame : flashStar;
          flashS.scale.setScalar(p.fireT > 0.04 ? (p.weapon === 'S' ? 0.85 : 0.5) + Math.random() * 0.25 : 0);
          flashS.material.rotation = Math.random() * Math.PI;
          knife.visible = p.knifeT > 0;
          if (p.knifeT > 0) me.leftArm.rotation.set(-Math.PI / 2 - 1.2 + (1 - p.knifeT / 0.22) * 2.2, 0, -0.2);
          slash.visible = p.knifeT > 0.06;
          if (slash.visible) {
            slash.position.set(p.x + p.face * 0.75, p.y + 1.1, p.z + 0.15);
            slash.scale.set(1.3 * p.face, 1.3, 1);
          }
          me.group.visible = p.inv <= 0 || Math.floor(t * 16) % 2 === 0;
        }
        bubble.visible = p.shield > 0 && !inSuit;
        if (bubble.visible) {
          bubble.position.set(p.x, p.y + 0.9, p.z);
          bubbleMat.opacity = p.shield < 2.5 && Math.floor(t * 8) % 2 ? 0.05 : 0.18;
        }
        const sf = floorAt(p.x, p.y + 0.05, p.z);
        myShadow.position.set(p.x, sf + 0.03, p.z);
        myShadow.scale.setScalar(Math.max(0.35, (inSuit ? 1.2 : 0.8) - (p.y - sf) * 0.15));

        // ---- zone fade + weather
        const k = Math.min(1, dt * 1.5);
        bgCol?.lerp(tgt.bg, k);
        fogCol?.lerp(tgt.fog, k);
        hemi.color.lerp(tgt.hs, k);
        hemi.groundColor.lerp(tgt.hg, k);
        sun.color.lerp(tgt.sun, k);
        plainMat.color.lerp(tgt.plain, k);
        hemi.intensity += (tgt.hemiI - hemi.intensity) * k;
        sun.intensity += (tgt.sunI - sun.intensity) * k;
        starMat.opacity += (night * 0.85 - starMat.opacity) * k;
        stars.visible = starMat.opacity > 0.02;
        lavaMat.emissiveIntensity = 2 + Math.sin(clock * 2.2) * 0.5;
        coreMat.emissiveIntensity = 2.2 + Math.sin(clock * 7) * 1.2;
        const wTarget = weatherKind === 'none' ? 0 : weatherKind === 'dust' ? 0.35 : 0.85;
        wMat.opacity += (wTarget - wMat.opacity) * k;
        weather.visible = wMat.opacity > 0.02;
        if (weather.visible) {
          const vy = { none: 0, snow: -1.1, embers: 0.9, rain: -9, dust: 0.05 }[weatherKind];
          const vx = { none: 0, snow: -0.3, embers: 0.2, rain: -1.5, dust: -1.2 }[weatherKind];
          for (let i = 0; i < WN; i++) {
            let x = wPos[i * 3] + (vx + Math.sin(clock + i) * 0.2) * dt;
            let y = wPos[i * 3 + 1] + vy * dt;
            if (y < -1) y += 11;
            if (y > 10) y -= 11;
            if (x < -12) x += 24;
            if (x > 12) x -= 24;
            wPos[i * 3] = x;
            wPos[i * 3 + 1] = y;
          }
          wGeo.attributes.position.needsUpdate = true;
          weather.position.set(camX, camY - 1, 0);
        }

        // ---- camera
        const off = feel.update(rawDt, t, 0);
        camera.position.set(camX + off.x, camY + 4.3 + off.y, CAM_Z);
        camera.lookAt(camX, camY + 1.2, 0);
        sky.position.set(camX, camY + 20, -70);
        stars.position.set(camX, camY, 0);
        plain.position.x = Math.floor(camX / 50) * 50;
        sun.position.set(camX - 6, camY + 13, 8);
        sun.target.position.set(camX, camY, 0);
        rim.position.set(camX + 6, camY + 5, -8);
        for (const c of clouds) {
          let x = c.userData.bx + clock * 0.5 - camX * 0.12;
          x = ((((x + 90) % 180) + 180) % 180) - 90;
          c.position.x = camX + x;
          c.position.y = camY + c.userData.by;
        }
        sunDisc.position.set(camX + 16, camY + 17, -66);
        haze.position.set(camX, camY + 2, -23);
        for (const bd of [backFar, backNear]) {
          bd.m.position.x = camX;
          bd.m.position.y = camY * 0.6 + bd.m.userData.y;
          bd.tex.offset.x = (camX * bd.k) / bd.tile;
        }
        if (fogCol) hazeMat.color.copy(fogCol);
        tickFx(dt);
      });

      /** Re-target for a rocket whose target died: nearest live foe ahead of it. */
      function aimTargetFrom(s: Shot): Foe | null {
        let best: Foe | null = null;
        let bd = 1e9;
        const dir = Math.sign(s.vx) || 1;
        for (const f of foes) {
          if (f.dead || f.kind === 'hostage' || f.kind === 'suit' || f.kind === 'crate') continue;
          const dx = (f.x - s.x) * dir;
          if (dx < -0.5 || dx > halfW * 1.6) continue;
          const sc = Math.abs(dx) + Math.abs(f.y - s.y) * 0.5;
          if (sc < bd) {
            bd = sc;
            best = f;
          }
        }
        return best;
      }

      return () => {
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', onBlur);
        timers.forEach(clearTimeout);
        for (const k of [...chunks.keys()]) dropChunk(k);
        api.current = { start: () => {} };
        input.current = { sx: 0, sz: 0, fire: false, jump: false, jumpHeld: false, bomb: false, eject: false, dash: false };
      };
    },
    [stableAvatar],
  );

  const inSuit = hud.suit > 0;
  const wCol: Record<Weapon, string> = { pistol: 'text-white/80', H: 'text-orange-300', R: 'text-red-300', F: 'text-amber-300', S: 'text-purple-300', L: 'text-cyan-300', C: 'text-green-300', G: 'text-lime-300' };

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
            WAVE {hud.stage}
          </span>
          <span className="px-2 py-0.5 rounded-full bg-black/50 text-rose-300 text-[11px] font-black whitespace-nowrap tracking-wider" data-testid="gun-hearts">
            {'♥'.repeat(Math.max(0, hud.hearts))}
            <span className="text-white/25">{'♥'.repeat(Math.max(0, HEARTS - hud.hearts))}</span>
            {hud.shield > 0 && <span className="ml-1 text-cyan-300">◎</span>}
          </span>
          <span className={`px-2 py-0.5 rounded-full bg-black/50 text-[11px] font-black whitespace-nowrap ${wCol[hud.weapon]}`} data-testid="gun-weapon">
            {hud.weapon === 'pistol' ? 'GUN ∞' : `${hud.weapon} ${hud.ammo}`}
          </span>
          {(hud.rapid > 0 || hud.power > 0 || hud.speed > 0) && (
            <span className="px-2 py-0.5 rounded-full bg-black/60 text-[11px] font-black whitespace-nowrap" data-testid="gun-boosts">
              {hud.rapid > 0 && <span className="text-yellow-300" data-testid="gun-rapid">⚡{hud.rapid} </span>}
              {hud.power > 0 && <span className="text-red-400" data-testid="gun-power">P{hud.power} </span>}
              {hud.speed > 0 && <span className="text-sky-300" data-testid="gun-speed">»{hud.speed}</span>}
            </span>
          )}
          {hud.combo >= 2 && (
            <span className="px-2 py-0.5 rounded-full bg-orange-600/80 text-white text-[11px] font-black whitespace-nowrap" data-testid="gun-combo">
              x{hud.combo}
              {hud.combo >= 5 ? ' 🔥' : ''}
            </span>
          )}
          {inSuit ? (
            <span className="px-2 py-0.5 rounded-full bg-lime-900/70 text-lime-200 text-[11px] font-black whitespace-nowrap" data-testid="gun-suit">
              {MECHS[hud.mech].name.split(' ')[0]} {'▮'.repeat(Math.max(0, hud.suit))}
              <span className="text-white/25">{'▮'.repeat(Math.max(0, SUIT_MAX - hud.suit))}</span> 🚀{hud.missiles} <span className={hud.mechT <= 6 ? 'text-rose-300' : ''}>⏱{hud.mechT}</span>
            </span>
          ) : (
            <span className="px-2 py-0.5 rounded-full bg-black/50 text-emerald-200 text-[11px] font-black whitespace-nowrap" data-testid="gun-bombs">
              💣{hud.bombs}
            </span>
          )}
        </>
      }
      rival={rival}
      match={match}
      onExit={onExit}
      surface={surface}
      hint="Left thumb: move · FIRE (or AUTO) · JUMP · DASH dodges"
      guide={{
        goal: 'Push right through six war zones. At each BATTLE SCREEN the camera locks and units rally in from both sides and the sky until you take them all down, then GO! Pick your road at every fork: the HIGH ROAD across the platforms is harder and pays ×2, the LOW ROAD is safer at ×1. Clear screens fast for a speed bonus, then beat the boss and its backup.',
        controls: [
          { gesture: 'drag', label: 'Left thumb anywhere: ◀ ▶ run · ▲ ▼ side-step' },
          { gesture: 'tap', label: 'FIRE (or AUTO ON) · JUMP (hold in a mech = hover)' },
          { gesture: 'swipe-x', label: 'DASH: a quick dodge, bullets pass through you' },
          { gesture: 'swipe-down', label: 'BOMB · in the suit: MISSILES' },
        ],
        points: [
          { label: 'Enemy', value: '1' },
          { label: 'HIGH ROAD (all points)', value: 'x2', tone: 'fire' },
          { label: 'Screen cleared', value: '+3 and up', tone: 'gold' },
          { label: 'Fast clear', value: 'up to +10', tone: 'gold' },
          { label: 'Paratrooper shot in the air', value: '+1', tone: 'bonus' },
          { label: 'Power-ups: ⚡ rapid · P double damage · » speed · M mech drop', value: '12s', tone: 'bonus' },
          { label: 'Brute / sniper', value: '4 / 3', tone: 'bonus' },
          { label: 'Shield / rocket / jetpack trooper', value: '2', tone: 'bonus' },
          { label: 'Tank', value: '+5', tone: 'gold' },
          { label: 'Hostage freed', value: '+3', tone: 'bonus' },
          { label: 'Rocket shot down', value: '1' },
          { label: 'Boss', value: '+10 and up', tone: 'jackpot' },
          { label: 'Knife kill (up close)', value: '+1', tone: 'bonus' },
          { label: 'Combo of 5+ kills', value: 'x2', tone: 'fire' },
          { label: 'Wave grade S / A / B', value: '+6 / +4 / +2', tone: 'gold' },
        ],
        ends: 'Lose all 3 hearts',
      }}
      tutorial={[
        { icon: <Crosshair className="w-6 h-6" />, label: 'Hold fire, side-step' },
        { icon: <Bot className="w-6 h-6" />, label: 'Jump in the war suit' },
        { icon: <Users className="w-6 h-6" />, label: 'Free hostages' },
      ]}
      scoring="Side-scrolling run and gun, left to right, using your own avatar. Every mission has three BATTLE SCREENS: the camera locks, a counter shows how many units are coming, and they rally in from the right, flank from the left (red ◀! arrows), drop in by parachute and fly in, until the screen is clear. Then a big GO! arrow sends you on. Clear a screen fast for a speed bonus of up to +10. After screens 1 and 2 the path forks: jump up the on-ramp onto the HIGH ROAD, a chain of platforms with gaps, snipers and brutes, where every point counts double (and the next screen sends more units), or stay on the LOW ROAD at ×1. Fall off the high road and you drop to ×1. Platforms on your path can be jumped up through from below. New enemies: SNIPERS (a red laser sight tracks you, holds still, then fires one fast shot: get off the line) and BRUTES (armoured heavy gunners, 3-round bursts). The boss calls in backup during the fight. MECHS (slugs) are compact and temporary: each has its own main gun (VULCAN, CANNON shells, FLAME, LASER) and about 24 seconds of power (⏱), then it blows up and throws you clear. The M power-up drops a mech next to you (or adds +12s). Timed power-ups last 12 seconds: ⚡ rapid fire, P double damage, » speed boots. New weapons: C enemy chaser (homing bullets) and G grenade launcher. Every enemy bullet casts a red shadow on the ground: read its depth and side-step out of its lane, or jump it. Stick ◀ ▶ runs, ▲ ▼ side-steps into and out of the screen. Hold FIRE: the gun aims up and down by itself but only locks on to enemies in or near your lane (a yellow marker shows the lock), so line up first. Up close, FIRE becomes a knife slash that drops any trooper, riot shields included. JUMP over shots and up cliffs and catwalks; BOMB lobs a grenade. Kills within 3 seconds of each other build a combo, and 5+ is ON FIRE for double points; getting hit breaks it. Every mission ends with a grade from hits taken, accuracy and time (S +6, A +4, B +2). Squads sometimes flank from behind (watch for BEHIND!). A WAR SUIT is parked in every mission: armour, a vulcan cannon, homing missiles (BOMB), a hover jump (hold JUMP) and a stomp that crushes troops. EJECT leaves it parked. Crates and hostages drop weapons: H heavy machine gun, R homing rockets, F flame, S shotgun, L piercing laser, plus bombs, hearts and a shield bubble. Enemies: riflemen, grenadiers, riot shields, rocket troopers (shoot their rockets down), jetpack troopers, drones and tanks. Bosses: Iron Behemoth, Sky Reaper, Frost Titan, Magma Crab. Zones: desert, jungle, snow, volcano, harbor, night city, and each mission is faster and tougher. Every attack still warns first. Three hearts. Enemy 1 · elite 2 · tank +5 · hostage +3 · knife +1 · rocket shot down 1 · boss +10 and up. Touch: put your left thumb anywhere on the left half and the stick appears under it; the right half has FIRE, JUMP, DASH and BOMB with big hit areas, and AUTO fires at whatever you're locked on to so you don't have to hold FIRE. DASH is a quick burst in the direction you're pushing with a moment where bullets can't hit you. Keyboard: A/D run, W/S side-step, Space jump, J fire, K bomb, Shift dash, E eject. Gamepad: stick/d-pad, A jump, X/RT fire, B/RB bomb, Y eject. Same war for every player."
    >
      {phase === 'playing' && (
        <>
          <style>{GUN_CSS}</style>
          {hud.zoneLeft >= 0 && hud.boss <= 0 && (
            <div className="absolute top-[86px] inset-x-0 z-30 pointer-events-none flex justify-center px-6" data-testid="gun-zone">
              <div className="w-full max-w-[300px]">
                <div className="text-center text-[11px] font-black tracking-[0.18em] text-rose-100 drop-shadow">
                  SCREEN {hud.zoneNo} · <span data-testid="gun-zone-left">{hud.zoneLeft}</span> LEFT
                </div>
                <div className="h-2 rounded-full bg-black/50 border border-white/20 overflow-hidden">
                  <div className="h-full bg-gradient-to-r from-amber-400 to-rose-500 transition-[width] duration-150" style={{ width: `${Math.max(0, Math.min(100, (1 - hud.zoneLeft / Math.max(1, hud.zoneMax)) * 100))}%` }} />
                </div>
              </div>
            </div>
          )}
          {hud.route && (
            <div className="absolute top-[118px] inset-x-0 z-30 pointer-events-none flex justify-center" data-testid="gun-route">
              <span className={`px-3 py-0.5 rounded-full text-[11px] font-black tracking-wider border ${hud.route === 'hi' ? 'bg-orange-600/80 border-orange-200/60 text-white' : 'bg-sky-700/70 border-sky-200/50 text-white'}`}>
                {hud.route === 'hi' ? '▲ HIGH ROAD · ×2' : '▶ LOW ROAD · ×1'}
              </span>
            </div>
          )}
          {hud.go === 1 && (
            <div className="absolute right-3 top-1/2 -translate-y-1/2 z-30 pointer-events-none flex flex-col items-center gun-go" data-testid="gun-go">
              <div className="flex items-center">
                {[0, 1, 2].map((i) => (
                  <svg key={i} viewBox="0 0 40 60" className="w-9 h-14 -ml-3 drop-shadow-[0_0_10px_rgba(250,204,21,0.9)] gun-chev" style={{ animationDelay: `${i * 0.15}s` }}>
                    <path d="M6 4 L34 30 L6 56 L6 40 L18 30 L6 20 Z" fill="#facc15" stroke="#000" strokeWidth="3" strokeLinejoin="round" />
                  </svg>
                ))}
              </div>
              <div className="text-[30px] leading-none font-black italic text-yellow-300 [text-shadow:0_3px_0_#000,0_0_18px_rgba(250,204,21,0.8)]">GO!</div>
            </div>
          )}
          {hud.go === 2 && (
            <div className="absolute right-2 top-[30%] z-30 pointer-events-none flex flex-col gap-3 items-end" data-testid="gun-fork">
              <div className="flex items-center gap-2 gun-go">
                <div className="text-right">
                  <div className="text-[17px] font-black italic text-orange-300 [text-shadow:0_2px_0_#000]">HIGH ROAD</div>
                  <div className="text-[10px] font-black text-white/90 [text-shadow:0_1px_0_#000]">HARD · ×2 POINTS · JUMP UP</div>
                </div>
                <svg viewBox="0 0 60 60" className="w-14 h-14 drop-shadow-[0_0_12px_rgba(251,146,60,0.95)] gun-chev">
                  <path d="M10 50 L36 24 L26 14 L54 6 L46 34 L36 24" fill="#fb923c" stroke="#000" strokeWidth="3" strokeLinejoin="round" />
                </svg>
              </div>
              <div className="flex items-center gap-2 gun-go" style={{ animationDelay: '0.4s' }}>
                <div className="text-right">
                  <div className="text-[17px] font-black italic text-sky-300 [text-shadow:0_2px_0_#000]">LOW ROAD</div>
                  <div className="text-[10px] font-black text-white/90 [text-shadow:0_1px_0_#000]">SAFER · ×1 POINTS</div>
                </div>
                <svg viewBox="0 0 40 60" className="w-12 h-14 drop-shadow-[0_0_12px_rgba(56,189,248,0.95)] gun-chev" style={{ animationDelay: '0.4s' }}>
                  <path d="M6 4 L34 30 L6 56 L6 40 L18 30 L6 20 Z" fill="#38bdf8" stroke="#000" strokeWidth="3" strokeLinejoin="round" />
                </svg>
              </div>
            </div>
          )}
          {hud.warn && (
            <>
              {hud.warn !== 'R' && (
                <div className="absolute left-1 top-[40%] z-30 pointer-events-none gun-warn" data-testid="gun-warn-l">
                  <div className="text-[34px] font-black text-rose-500 [text-shadow:0_2px_0_#000,0_0_14px_rgba(244,63,94,0.9)]">◀!</div>
                </div>
              )}
              {hud.warn !== 'L' && (
                <div className="absolute right-1 top-[40%] z-30 pointer-events-none gun-warn" data-testid="gun-warn-r">
                  <div className="text-[34px] font-black text-rose-500 [text-shadow:0_2px_0_#000,0_0_14px_rgba(244,63,94,0.9)]">!▶</div>
                </div>
              )}
            </>
          )}
          {hud.boss > 0 && (
            <div className="absolute top-[86px] inset-x-0 z-30 pointer-events-none flex justify-center px-6" data-testid="gun-boss">
              <div className="w-full max-w-[320px]">
                <div className="text-center text-[10px] font-black tracking-[0.2em] text-rose-200 drop-shadow">{hud.bossName}</div>
                <div className="h-2 rounded-full bg-black/50 border border-white/20 overflow-hidden">
                  <div className="h-full bg-gradient-to-r from-rose-500 to-orange-400 transition-[width] duration-150" style={{ width: `${Math.max(0, Math.min(100, (hud.boss / Math.max(1, hud.bossMax)) * 100))}%` }} />
                </div>
              </div>
            </div>
          )}
          <TouchControls input={input} inSuit={inSuit} ammo={inSuit ? hud.missiles : hud.bombs} fireCls={inSuit ? 'from-lime-400 to-lime-700' : hud.weapon !== 'pistol' ? 'from-orange-400 to-orange-700' : 'from-rose-400 to-rose-700'} auto={autoFire} onAuto={toggleAuto} dashReady={hud.dash === 1} />
        </>
      )}
    </GameShell>
  );
}

const noop = () => {};
const GUN_CSS = `
@keyframes gunGo { 0%,100% { transform: translateX(0); opacity: 1 } 50% { transform: translateX(10px); opacity: .75 } }
@keyframes gunChev { 0%,100% { opacity: .35 } 40% { opacity: 1 } }
@keyframes gunWarn { 0%,100% { opacity: 1 } 50% { opacity: .2 } }
.gun-go { animation: gunGo .7s ease-in-out infinite }
.gun-chev { animation: gunChev .7s ease-in-out infinite }
.gun-warn { animation: gunWarn .3s linear infinite }
`;

type Role = 'stick' | 'fire' | 'jump' | 'bomb' | 'eject' | 'dash' | 'auto';
type GunInput = { sx: number; sz: number; fire: boolean; jump: boolean; jumpHeld: boolean; bomb: boolean; eject: boolean; dash: boolean };

/**
 * Every touch goes through one layer with native, non-passive touch listeners, so the phone never
 * turns a held finger into a scroll, zoom, text selection or long-press menu (which is what cancels
 * a hold on iOS). Each finger keeps the control it landed on until it lifts; anything not listed in
 * `touches` any more is released, so a control can never stick or drop out mid-hold.
 *  - left half: a floating stick that appears under your thumb and follows it
 *  - right half: FIRE / JUMP / DASH / BOMB, with generous hit areas (a miss goes to the nearest)
 */
function TouchControls({ input, inSuit, ammo, fireCls, auto, onAuto, dashReady }: { input: React.MutableRefObject<GunInput>; inSuit: boolean; ammo: number; fireCls: string; auto: boolean; onAuto: () => void; dashReady: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const base = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLDivElement>(null);
  const [down, setDown] = useState<Set<Role>>(() => new Set());
  const live = useLatest({ inSuit, onAuto });

  React.useEffect(() => {
    const el = root.current;
    if (!el) return;
    const R = 46;
    const roles = new Map<number | string, Role>();
    const stick = { id: null as number | string | null, cx: 0, cy: 0 };
    const sync = () => setDown(new Set(roles.values()));
    const showStick = (on: boolean) => {
      if (base.current) base.current.style.opacity = on ? '1' : '0.45';
    };
    const parkStick = () => {
      const r = el.getBoundingClientRect();
      stick.cx = r.left + 86;
      stick.cy = r.bottom - 96;
      place(stick.cx, stick.cy, 0, 0);
    };
    const place = (cx: number, cy: number, dx: number, dy: number) => {
      const r = el.getBoundingClientRect();
      if (base.current) base.current.style.transform = `translate(${cx - r.left - 56}px, ${cy - r.top - 56}px)`;
      if (knob.current) knob.current.style.transform = `translate(${dx}px, ${dy}px)`;
    };
    const moveStick = (x: number, y: number) => {
      let dx = x - stick.cx;
      let dy = y - stick.cy;
      const len = Math.hypot(dx, dy);
      if (len > R) {
        // the base follows a thumb that drifts past the rim: you never slide off the stick
        stick.cx += (dx / len) * (len - R);
        stick.cy += (dy / len) * (len - R);
        dx = (dx / len) * R;
        dy = (dy / len) * R;
      }
      place(stick.cx, stick.cy, dx, dy);
      const nx = dx / R;
      const ny = dy / R;
      input.current.sx = Math.abs(nx) > 0.25 ? Math.sign(nx) : 0;
      input.current.sz = Math.abs(ny) > 0.3 ? THREE.MathUtils.clamp((ny - Math.sign(ny) * 0.2) / 0.8, -1, 1) : 0;
    };
    const press = (role: Role) => {
      const i = input.current;
      if (role === 'fire') i.fire = true;
      else if (role === 'jump') {
        i.jump = true;
        i.jumpHeld = true;
      } else if (role === 'bomb') i.bomb = true;
      else if (role === 'eject') i.eject = true;
      else if (role === 'dash') i.dash = true;
      else if (role === 'auto') live.current.onAuto();
      haptic('tap');
    };
    const release = (role: Role) => {
      const i = input.current;
      if (role === 'fire' && ![...roles.values()].includes('fire')) i.fire = false;
      if (role === 'jump' && ![...roles.values()].includes('jump')) i.jumpHeld = false;
      if (role === 'stick') {
        i.sx = 0;
        i.sz = 0;
        stick.id = null;
        parkStick();
        showStick(false);
      }
    };
    /** which control a finger landing at (x, y) belongs to */
    const pick = (x: number, y: number): Role => {
      const r = el.getBoundingClientRect();
      let best: Role | null = null;
      let bd = Infinity;
      for (const b of Array.from(el.querySelectorAll<HTMLElement>('[data-role]'))) {
        const role = b.dataset.role as Role;
        const q = b.getBoundingClientRect();
        const ddx = Math.max(q.left - x, 0, x - q.right);
        const ddy = Math.max(q.top - y, 0, y - q.bottom);
        const d = Math.hypot(ddx, ddy);
        if (d < bd) {
          bd = d;
          best = role;
        }
      }
      if (best && bd < 14) return best;
      if (x < r.left + r.width * 0.48) return 'stick';
      return best && bd < 48 ? best : 'fire';
    };
    const start = (id: number | string, x: number, y: number) => {
      if (roles.has(id)) return;
      const role = pick(x, y);
      if (role === 'stick') {
        if (stick.id !== null) return; // one stick finger at a time
        stick.id = id;
        stick.cx = x;
        stick.cy = y;
        showStick(true);
        moveStick(x, y);
      }
      roles.set(id, role);
      press(role);
      sync();
    };
    const end = (id: number | string) => {
      const role = roles.get(id);
      if (!role) return;
      roles.delete(id);
      release(role);
      sync();
    };
    const releaseAll = () => {
      for (const id of [...roles.keys()]) end(id);
      const i = input.current;
      i.fire = false;
      i.jumpHeld = false;
      i.sx = 0;
      i.sz = 0;
    };
    const onTS = (e: TouchEvent) => {
      e.preventDefault();
      for (const t of Array.from(e.changedTouches)) start(t.identifier, t.clientX, t.clientY);
    };
    const onTM = (e: TouchEvent) => {
      e.preventDefault();
      for (const t of Array.from(e.changedTouches)) if (t.identifier === stick.id) moveStick(t.clientX, t.clientY);
    };
    const onTE = (e: TouchEvent) => {
      e.preventDefault();
      for (const t of Array.from(e.changedTouches)) end(t.identifier);
      // reconcile: anything the browser no longer reports as touching is released
      const still = new Set(Array.from(e.touches).map((t) => t.identifier));
      for (const id of [...roles.keys()]) if (typeof id === 'number' && !still.has(id)) end(id);
    };
    // mouse / pen (desktop, tests)
    const onPD = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      e.preventDefault();
      start('m' + e.pointerId, e.clientX, e.clientY);
    };
    const onPM = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (stick.id === 'm' + e.pointerId) moveStick(e.clientX, e.clientY);
    };
    const onPU = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      end('m' + e.pointerId);
    };
    const onHide = () => {
      if (document.visibilityState !== 'visible') releaseAll();
    };
    const noGesture = (e: Event) => e.preventDefault();
    const opts = { passive: false } as const;
    el.addEventListener('touchstart', onTS, opts);
    el.addEventListener('touchmove', onTM, opts);
    el.addEventListener('touchend', onTE, opts);
    el.addEventListener('touchcancel', onTE, opts);
    el.addEventListener('pointerdown', onPD);
    window.addEventListener('pointermove', onPM);
    window.addEventListener('pointerup', onPU);
    window.addEventListener('blur', releaseAll);
    window.addEventListener('pagehide', releaseAll);
    document.addEventListener('visibilitychange', onHide);
    el.addEventListener('contextmenu', noGesture);
    document.addEventListener('gesturestart', noGesture, opts);
    // no rubber-band scrolling or pull-to-refresh under the game while it's on
    const html = document.documentElement;
    const prevO = html.style.overscrollBehavior;
    const prevB = document.body.style.overflow;
    html.style.overscrollBehavior = 'none';
    document.body.style.overflow = 'hidden';
    parkStick();
    showStick(false);
    const ro = new ResizeObserver(() => stick.id === null && parkStick());
    ro.observe(el);
    return () => {
      releaseAll();
      ro.disconnect();
      el.removeEventListener('touchstart', onTS);
      el.removeEventListener('touchmove', onTM);
      el.removeEventListener('touchend', onTE);
      el.removeEventListener('touchcancel', onTE);
      el.removeEventListener('pointerdown', onPD);
      window.removeEventListener('pointermove', onPM);
      window.removeEventListener('pointerup', onPU);
      window.removeEventListener('blur', releaseAll);
      window.removeEventListener('pagehide', releaseAll);
      document.removeEventListener('visibilitychange', onHide);
      el.removeEventListener('contextmenu', noGesture);
      document.removeEventListener('gesturestart', noGesture);
      html.style.overscrollBehavior = prevO;
      document.body.style.overflow = prevB;
    };
  }, [input, live]);

  const on = (r: Role) => down.has(r);
  const ring = (r: Role) => (on(r) ? 'scale-90 brightness-125 ring-4 ring-white/70' : 'scale-100');
  return (
    <div ref={root} className="absolute inset-x-0 bottom-0 h-[44%] min-h-[220px] z-30 select-none" style={{ touchAction: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' }} data-testid="gun-stick">
      {/* floating stick */}
      <div ref={base} className="absolute left-0 top-0 w-[112px] h-[112px] rounded-full border-2 border-white/25 bg-black/25 pointer-events-none transition-opacity duration-150" style={{ opacity: 0.45 }}>
        <span className="absolute left-1/2 top-1 -translate-x-1/2 text-[9px] font-black text-white/50">IN</span>
        <span className="absolute left-1/2 bottom-1 -translate-x-1/2 text-[9px] font-black text-white/50">OUT</span>
        <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[11px] font-black text-white/60">◀</span>
        <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] font-black text-white/60">▶</span>
        <div className="absolute left-[30px] top-[30px] w-[52px] h-[52px]">
          <div ref={knob} className="w-full h-full rounded-full bg-gradient-to-b from-white/60 to-white/25 border-2 border-white/70 shadow-[0_0_14px_rgba(255,255,255,0.35)]" />
        </div>
      </div>
      <div className="absolute left-3 bottom-[max(env(safe-area-inset-bottom),8px)] text-[9px] font-bold text-white/35 pointer-events-none">thumb anywhere here to move</div>
      {/* right-hand cluster */}
      <div className="absolute right-3 bottom-[max(env(safe-area-inset-bottom),12px)] w-[196px] h-[176px] pointer-events-none">
        <div
          data-role="fire"
          data-testid="gun-fire"
          className={`absolute right-0 bottom-2 w-[92px] h-[92px] rounded-full bg-gradient-to-b ${fireCls} border-2 border-white/50 shadow-[0_6px_0_rgba(0,0,0,0.35),0_0_22px_rgba(255,255,255,0.15)] flex flex-col items-center justify-center text-white font-black transition-transform duration-75 ${ring('fire')}`}
        >
          <span className="text-[15px] leading-none">FIRE</span>
          <span className="text-[8px] opacity-80">{auto ? 'AUTO ON' : 'HOLD'}</span>
        </div>
        <div data-role="jump" data-testid="gun-jump" className={`absolute right-[98px] bottom-0 w-[66px] h-[66px] rounded-full bg-gradient-to-b from-sky-400 to-sky-700 border-2 border-white/50 shadow-[0_5px_0_rgba(0,0,0,0.35)] flex items-center justify-center text-white text-[12px] font-black transition-transform duration-75 ${ring('jump')}`}>
          JUMP
        </div>
        <div data-role="dash" data-testid="gun-dash" className={`absolute right-[70px] bottom-[104px] w-[54px] h-[54px] rounded-full bg-gradient-to-b from-violet-400 to-violet-700 border-2 border-white/50 ${dashReady ? '' : 'opacity-45'} shadow-[0_4px_0_rgba(0,0,0,0.35)] flex items-center justify-center text-white text-[10px] font-black transition-transform duration-75 ${ring('dash')}`}>
          DASH
        </div>
        <div data-role="bomb" data-testid="gun-bomb" className={`absolute right-[132px] bottom-[76px] w-[50px] h-[50px] rounded-full border-2 flex flex-col items-center justify-center text-[15px] font-black transition-transform duration-75 ${ammo > 0 ? 'bg-gradient-to-b from-emerald-400 to-emerald-700 border-white/50 text-white' : 'bg-white/10 border-white/20 text-white/40'} ${ring('bomb')}`}>
          {inSuit ? '🚀' : '💣'}
          <span className="text-[9px] leading-none">{ammo}</span>
        </div>
        {inSuit && (
          <div data-role="eject" data-testid="gun-eject" className={`absolute right-[132px] bottom-[134px] w-[42px] h-[34px] rounded-xl bg-lime-700/80 border-2 border-lime-200/60 flex items-center justify-center text-white text-[8px] font-black ${ring('eject')}`}>
            EJECT
          </div>
        )}
        <div data-role="auto" data-testid="gun-auto" className={`absolute right-0 bottom-[112px] px-2 h-[28px] rounded-full border-2 flex items-center text-[10px] font-black ${auto ? 'bg-amber-400 text-black border-amber-100' : 'bg-black/50 text-white/70 border-white/30'}`}>
          AUTO {auto ? 'ON' : 'OFF'}
        </div>
      </div>
    </div>
  );
}
