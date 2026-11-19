'use client';

import React, { useCallback, useRef, useState } from 'react';
import * as THREE from 'three';
import { sound } from '@/lib/sound';
import { haptic } from '@/lib/haptics';
import { CameraFeel, ParticleBursts, useGameEngine, useLatest, useStructuralMemo, useThrottledHud } from '@/lib/engine';
import { GameProps } from '@/lib/game-types';
import type { AvatarConfig } from '@/lib/avatar-types';
import { create3DAvatar } from '@/lib/avatar-3d-model';
import { mulberry32, randomSeed } from '@/lib/rng';
import { award, popStyle, ScoreBook } from '@/lib/scoring';
import GameShell, { PopupApi, useSwipe } from './GameShell';
import { Hand, Flame, Zap, Swords } from 'lucide-react';

/**
 * STREET CLASH: a side-view 2.5D fighter. Your own avatar against a ladder of 8 street fighters,
 * best of 3 rounds each. It plays like a classic arcade fighter:
 *
 *  STICK  walk · ▲ jump (↖ ↑ ↗) · ▼ crouch · hold AWAY from him to block (crouch-block lows,
 *         stand-block jump-ins) · tap → → / ← ← to dash
 *  PUNCH  jab (crouching: low jab) · next to him + toward = THROW (beats blocking)
 *  KICK   roundhouse (crouching: SWEEP, a low that knocks down) · in the air: jump kick
 *  Specials by button or by stick motion (motion inputs score +1):
 *    FIREBALL  ↓↘→ + PUNCH       UPPERCUT  →↓↘ + PUNCH (invincible start, anti-air, knockdown)
 *    WHIRLWIND ↓↙← + KICK (three hits, travels, sails over fireballs)
 *    SUPER     full meter: a rushing 7-hit combo with a cinematic finish (↓↘→↓↘→ + PUNCH)
 *  Moves that connect can be cancelled: jab → jab → roundhouse → fireball → super.
 *  Hitting him while his move is starting up is a COUNTER hit (more damage and stun).
 *  Keyboard: WASD/arrows stick · J punch · K kick · L block · U fireball · I uppercut · O whirlwind · Space super
 *
 * Score: hit 1 · special hit +2 · motion input +1 · combo of N ≥ 3 hits +(N−2) · super +5 ·
 * K.O. round +5 · perfect round +3 · champion (all 8 beaten) +20. Losing a match ends the run.
 * Fighters and their AI are seeded: everyone meets the same ladder.
 */

const HALF = 4.6;
const MAX_SEP = 3.2;
const ROUND_S = 35;
const GRAV = 24;
const SCALE = 1.15;
const LADDER = 8;
const BUF = 0.13; // input buffer (s)

type Move = 'jab' | 'heavy' | 'cjab' | 'sweep' | 'jp' | 'jk' | 'fireball' | 'upper' | 'spin' | 'throw' | 'super';
type Special = 'fireball' | 'upper' | 'spin' | 'super';
type St = 'intro' | 'stand' | 'crouch' | 'air' | 'dash' | 'attack' | 'hitstun' | 'blockstun' | 'down' | 'rise' | 'throwing' | 'thrown' | 'rush' | 'rushed' | 'ko' | 'win';
interface MoveDef {
  start: number;
  active: number;
  rec: number;
  dmg: number;
  range: number;
  height: 'high' | 'mid' | 'low' | 'throw';
  hitstun: number;
  blockstun: number;
  push: number;
  kd?: boolean;
  special?: boolean;
  chip?: number;
  heavy?: boolean;
}
const MV: Record<Move, MoveDef> = {
  jab: { start: 0.05, active: 0.07, rec: 0.13, dmg: 5, range: 1.3, height: 'mid', hitstun: 0.34, blockstun: 0.2, push: 1.6 },
  heavy: { start: 0.11, active: 0.09, rec: 0.24, dmg: 9, range: 1.6, height: 'mid', hitstun: 0.42, blockstun: 0.26, push: 2.8, heavy: true },
  cjab: { start: 0.05, active: 0.07, rec: 0.13, dmg: 4, range: 1.2, height: 'low', hitstun: 0.32, blockstun: 0.18, push: 1.4 },
  sweep: { start: 0.12, active: 0.1, rec: 0.36, dmg: 8, range: 1.75, height: 'low', hitstun: 0, blockstun: 0.24, push: 1.6, kd: true, heavy: true },
  jp: { start: 0.05, active: 0.3, rec: 0.02, dmg: 7, range: 1.3, height: 'high', hitstun: 0.46, blockstun: 0.24, push: 1.8 },
  jk: { start: 0.07, active: 0.32, rec: 0.02, dmg: 9, range: 1.55, height: 'high', hitstun: 0.5, blockstun: 0.26, push: 2.2, heavy: true },
  fireball: { start: 0.24, active: 0, rec: 0.36, dmg: 11, range: 0, height: 'mid', hitstun: 0.5, blockstun: 0.32, push: 2.6, special: true, chip: 2, heavy: true },
  upper: { start: 0.05, active: 0.28, rec: 0.36, dmg: 13, range: 1.25, height: 'mid', hitstun: 0, blockstun: 0.3, push: 1, kd: true, special: true, chip: 2, heavy: true },
  spin: { start: 0.1, active: 0.62, rec: 0.22, dmg: 4, range: 1.4, height: 'mid', hitstun: 0.34, blockstun: 0.2, push: 1.0, special: true, chip: 1 },
  throw: { start: 0.05, active: 0.05, rec: 0.45, dmg: 12, range: 1.1, height: 'throw', hitstun: 0, blockstun: 0, push: 0, kd: true },
  super: { start: 0.12, active: 0.4, rec: 0.5, dmg: 4, range: 1.35, height: 'mid', hitstun: 0.4, blockstun: 0.4, push: 1, special: true, chip: 6, heavy: true },
};
/** Which moves a connected move can be cancelled into. */
const CHAIN: Partial<Record<Move, Move[]>> = {
  jab: ['jab', 'cjab', 'heavy', 'sweep', 'fireball', 'upper', 'spin', 'super'],
  cjab: ['jab', 'cjab', 'heavy', 'sweep', 'fireball', 'upper', 'spin', 'super'],
  heavy: ['fireball', 'upper', 'spin', 'super'],
  fireball: ['super'],
  spin: ['super'],
  upper: ['super'],
};
const COMBO_SCALE = [1, 1, 0.85, 0.75, 0.65, 0.55, 0.5, 0.45];
const RUSH_HITS = [0.08, 0.22, 0.36, 0.5, 0.64, 0.78];
const RUSH_FINAL = 1.0;

interface Ctrl {
  x: number;
  y: number;
  p: boolean;
  k: boolean;
  guard: boolean;
  sp: Special | null;
  motion: boolean;
}
interface Pose {
  na: number; // near arm pitch (negative = forward / up)
  ni: number; // near arm inward
  fa: number;
  fi: number;
  nl: number; // near leg pitch
  fl: number;
  tor: number; // torso pitch forward
  lean: number; // whole body back, about the feet
  drop: number; // lower the body (crouch)
}
interface Fighter {
  me: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  face: number;
  hp: number;
  trail: number;
  trailT: number;
  meter: number;
  wins: number;
  st: St;
  t: number;
  move: Move | null;
  connected: boolean;
  fired: boolean;
  launched: boolean;
  hitT: number;
  hits: number;
  motion: boolean;
  stun: number;
  lowHit: boolean;
  invul: number;
  guard: boolean;
  crouchHold: boolean;
  combo: number;
  comboBy: Fighter | null;
  dashDir: number;
  airUsed: boolean;
  spinA: number;
  justStarted: boolean;
  roundDamage: number;
  holder: THREE.Group;
  inst: ReturnType<typeof create3DAvatar>;
  pose: Pose;
  wind: THREE.Mesh;
  aura: THREE.Sprite;
}
interface Ball {
  x: number;
  y: number;
  dir: number;
  owner: Fighter;
  core: THREE.Mesh;
  glow: THREE.Sprite;
  light: THREE.PointLight;
  alive: boolean;
}

const FOES: { name: string; cfg: Partial<AvatarConfig> }[] = [
  { name: 'ROCCO', cfg: { gender: 'male', skinToneId: 'bronze', hairStyleId: 'hair_buzz_cut', hairColorId: 'jet_black', shirtId: 'shirt_basic_tee', pantsId: 'pants_raw_denim', headwearId: 'none' } },
  { name: 'VIPER', cfg: { gender: 'female', skinToneId: 'golden', hairStyleId: 'hair_high_pony', hairColorId: 'matrix_green', shirtId: 'shirt_camo_shell', pantsId: 'pants_urban_camo', headwearId: 'none' } },
  { name: 'KANJI', cfg: { gender: 'male', skinToneId: 'fair', hairStyleId: 'hair_spiky_punk', hairColorId: 'platinum', shirtId: 'shirt_ronin_kimono', pantsId: 'pants_lounge_sweats', headwearId: 'headwear_neon_band' } },
  { name: 'BLAZE', cfg: { gender: 'female', skinToneId: 'espresso', hairStyleId: 'hair_afro_puff', hairColorId: 'crimson_surge', shirtId: 'shirt_inferno_jersey', pantsId: 'pants_afterburner', headwearId: 'none' } },
  { name: 'TITAN', cfg: { gender: 'male', skinToneId: 'olive', hairStyleId: 'hair_dreadlocks', hairColorId: 'jet_black', shirtId: 'shirt_champion_jacket', pantsId: 'pants_gold_trim', headwearId: 'none' } },
  { name: 'NOVA', cfg: { gender: 'female', skinToneId: 'cyber_synth', hairStyleId: 'hair_cyber_undercut', hairColorId: 'nova_sky', shirtId: 'shirt_neon_mech', pantsId: 'pants_cyber_greaves', headwearId: 'headwear_cyber_visor' } },
  { name: 'RAZOR', cfg: { gender: 'male', skinToneId: 'golden', hairStyleId: 'hair_neon_mohawk', hairColorId: 'riot_magenta', shirtId: 'shirt_synthwave_bomber', pantsId: 'pants_racing_cargo', headwearId: 'none' } },
  { name: 'KING', cfg: { gender: 'male', skinToneId: 'espresso', hairStyleId: 'hair_short_fade', hairColorId: 'solar_gold', shirtId: 'shirt_diamond_royale', pantsId: 'pants_gold_trim', headwearId: 'headwear_crown' } },
];

const INITIAL_HUD = { score: 0, php: 100, ptr: 100, ohp: 100, otr: 100, pm: 0, om: 0, time: ROUND_S, round: 1, tb: false, pw: 0, ow: 0, foe: 1, name: FOES[0].name, combo: 0, ocombo: 0 };
const NO_CTRL: Ctrl = { x: 0, y: 0, p: false, k: false, guard: false, sp: null, motion: false };

export default function StreetClash3DGame({ avatar, onFinish, seed, rival, match, onExit }: GameProps) {
  const stableAvatar = useStructuralMemo(avatar);
  const onFinishRef = useLatest(onFinish);
  const seedRef = useLatest(seed);
  const popups = useRef<PopupApi | null>(null);
  const [phase, setPhase] = useState<'ready' | 'playing' | 'over'>('ready');
  const [hud, pushHud] = useThrottledHud(INITIAL_HUD, 66);
  // stick + keys are held; buttons are time-stamped presses (a short input buffer)
  const input = useRef({ sx: 0, sy: 0, kl: false, kr: false, ku: false, kd: false, block: false, kblock: false, p: -9, k: -9, sp: null as Special | null, spT: -9, clock: 0, dirs: [] as { x: number; y: number; t: number }[] });
  const api = useRef({ start: () => {} });

  const startGame = useCallback(() => {
    api.current.start();
    setPhase('playing');
  }, []);
  const surface = useSwipe({
    onTap: () => (input.current.p = input.current.clock),
    onSwipe: (s) => {
      if (Math.abs(s.dx) > Math.abs(s.dy) && Math.abs(s.dx) > 40) input.current.k = input.current.clock;
    },
  });

  const { hostRef } = useGameEngine(
    {
      background: 0x0c0a1d,
      fog: { color: 0x0c0a1d, density: 0.018 },
      camera: { fov: 50, near: 0.1, far: 80, position: [0, 1.6, 6], lookAt: [0, 1.15, 0] },
      exposure: 1.05,
      bloom: { strength: 0.5, radius: 0.5, threshold: 0.86 },
      environment: 0.45,
      studio: { top: 0xffffff, left: 0xf472b6, right: 0x22d3ee },
      grade: { saturation: 1.15, vignette: 0.4 },
    },
    (engine) => {
      const { scene, camera, quality } = engine;
      const feel = new CameraFeel();
      engine.onResize((_w, _h, aspect) => {
        const halfW = MAX_SEP / 2 + 0.9;
        camera.fov = THREE.MathUtils.clamp((2 * Math.atan(halfW / 6 / aspect) * 180) / Math.PI, 38, 82);
        camera.updateProjectionMatrix();
      });
      const tmpV = new THREE.Vector3();

      // ================= the street =================
      const hemi = new THREE.HemisphereLight(0xc4b5fd, 0x1e1b4b, 0.7);
      scene.add(hemi);
      const key = new THREE.DirectionalLight(0xffffff, 1.6);
      key.position.set(3, 8, 6);
      key.castShadow = quality.shadows;
      key.shadow.mapSize.set(1024, 1024);
      Object.assign(key.shadow.camera, { left: -8, right: 8, top: 6, bottom: -2 });
      scene.add(key);
      const pink = new THREE.PointLight(0xf472b6, 18, 14, 1.6);
      pink.position.set(-4, 3.2, -1.5);
      const cyan = new THREE.PointLight(0x22d3ee, 18, 14, 1.6);
      cyan.position.set(4, 3.2, -1.5);
      // effect lights exist from the start (adding lights later would recompile every shader mid-fight)
      const impactLight = new THREE.PointLight(0xffd27a, 0, 6, 2);
      impactLight.position.set(0, 1.4, 1);
      scene.add(pink, cyan, impactLight);

      const road = new THREE.Mesh(engine.own(new THREE.PlaneGeometry(60, 24)), engine.own(new THREE.MeshStandardMaterial({ color: 0x1b1b2b, roughness: 0.32, metalness: 0.3 })));
      road.rotation.x = -Math.PI / 2;
      road.receiveShadow = quality.shadows;
      scene.add(road);
      const lineMat = engine.own(new THREE.MeshBasicMaterial({ color: 0xfacc15 }));
      const lineGeo = engine.own(new THREE.PlaneGeometry(1.4, 0.12));
      for (let i = -6; i <= 6; i++) {
        const l = new THREE.Mesh(lineGeo, lineMat);
        l.rotation.x = -Math.PI / 2;
        l.position.set(i * 2.6, 0.005, 2.2);
        scene.add(l);
      }
      const curb = new THREE.Mesh(engine.own(new THREE.BoxGeometry(60, 0.18, 3)), engine.own(new THREE.MeshStandardMaterial({ color: 0x2e2e40, roughness: 0.9 })));
      curb.position.set(0, 0.09, -3.4);
      scene.add(curb);
      const winC = document.createElement('canvas');
      winC.width = 128;
      winC.height = 256;
      {
        const g = winC.getContext('2d')!;
        g.fillStyle = '#16132b';
        g.fillRect(0, 0, 128, 256);
        const r = mulberry32(3);
        for (let y = 0; y < 8; y++)
          for (let x = 0; x < 4; x++) {
            g.fillStyle = r() < 0.45 ? (r() < 0.5 ? '#fde68a' : '#fbcfe8') : '#221d3d';
            g.fillRect(10 + x * 29, 10 + y * 30, 18, 20);
          }
      }
      const winTex = engine.own(new THREE.CanvasTexture(winC));
      winTex.colorSpace = THREE.SRGBColorSpace;
      const bMat = engine.own(new THREE.MeshStandardMaterial({ map: winTex, emissiveMap: winTex, emissive: 0xffffff, emissiveIntensity: 0.22, roughness: 0.9 }));
      const city = new THREE.Group(); // the night street; swapped for the harvest stage in tiebreakers
      scene.add(city);
      const br = mulberry32(11);
      for (let i = -7; i <= 7; i++) {
        const h = 5 + br() * 7;
        const b = new THREE.Mesh(engine.own(new THREE.BoxGeometry(2.6 + br() * 1.6, h, 3)), bMat);
        b.position.set(i * 3.4 + br(), h / 2, -6.5 - br() * 1.5);
        city.add(b);
      }
      const signC = document.createElement('canvas');
      signC.width = 512;
      signC.height = 128;
      {
        const g = signC.getContext('2d')!;
        g.font = '900 78px system-ui, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.shadowColor = '#f472b6';
        g.shadowBlur = 24;
        g.fillStyle = '#fbcfe8';
        g.fillText('RIVAL ST.', 256, 66);
      }
      const signTex = engine.own(new THREE.CanvasTexture(signC));
      signTex.colorSpace = THREE.SRGBColorSpace;
      const signMat = engine.own(new THREE.MeshBasicMaterial({ map: signTex, transparent: true, fog: false }));
      const sign = new THREE.Mesh(engine.own(new THREE.PlaneGeometry(4, 1)), signMat);
      sign.position.set(0, 4.3, -4.9);
      city.add(sign);
      // the crowd jumps when something big lands
      const crowdMat = engine.own(new THREE.MeshStandardMaterial({ color: 0x0b0a16, roughness: 1 }));
      const crowdGeo = engine.own(new THREE.CapsuleGeometry(0.22, 0.8, 3, 8));
      const crowdHead = engine.own(new THREE.SphereGeometry(0.17, 10, 8));
      const crowd: THREE.Group[] = [];
      const cr = mulberry32(5);
      for (let i = 0; i < 18; i++) {
        const c = new THREE.Group();
        const body = new THREE.Mesh(crowdGeo, crowdMat);
        body.position.y = 0.8;
        const head = new THREE.Mesh(crowdHead, crowdMat);
        head.position.y = 1.5;
        c.add(body, head);
        c.position.set(-9 + i + cr() * 0.5, 0.18, -3.2 - cr() * 0.8);
        c.scale.setScalar(0.9 + cr() * 0.25);
        scene.add(c);
        crowd.push(c);
      }
      let cheer = 0;

      const turkeyNecks: THREE.Group[] = [];
      let glowTexCache: THREE.Texture | null = null;
      function glowTexEarly() {
        if (glowTexCache) return glowTexCache;
        const c = document.createElement('canvas');
        c.width = c.height = 128;
        const g = c.getContext('2d')!;
        const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
        gr.addColorStop(0, 'rgba(255,255,255,1)');
        gr.addColorStop(0.25, 'rgba(255,255,255,0.75)');
        gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr;
        g.fillRect(0, 0, 128, 128);
        glowTexCache = engine.own(new THREE.CanvasTexture(c));
        return glowTexCache;
      }

      // ================= the Thanksgiving tiebreaker stage =================
      // A harvest festival at sunset: autumn trees, a red barn, hay bales, pumpkins, corn stalks,
      // turkeys, string lights and falling leaves. Only shown for a tiebreaker round.
      const harvest = new THREE.Group();
      harvest.visible = false;
      scene.add(harvest);
      const hr = mulberry32(1125);
      const std = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) => engine.own(new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra }));
      const put = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = harvest) => {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, y, z);
        m.castShadow = quality.shadows;
        parent.add(m);
        return m;
      };
      {
        // sunset sky + a low sun
        const skyC = document.createElement('canvas');
        skyC.width = 4;
        skyC.height = 256;
        const g = skyC.getContext('2d')!;
        const gr = g.createLinearGradient(0, 0, 0, 256);
        gr.addColorStop(0, '#2a1240');
        gr.addColorStop(0.45, '#9d2f4a');
        gr.addColorStop(0.75, '#f0782f');
        gr.addColorStop(1, '#ffc46b');
        g.fillStyle = gr;
        g.fillRect(0, 0, 4, 256);
        const skyTex = engine.own(new THREE.CanvasTexture(skyC));
        skyTex.colorSpace = THREE.SRGBColorSpace;
        const sky = new THREE.Mesh(engine.own(new THREE.PlaneGeometry(80, 22)), engine.own(new THREE.MeshBasicMaterial({ map: skyTex, fog: false, depthWrite: false })));
        sky.position.set(0, 9, -16);
        harvest.add(sky);
        const sun = new THREE.Sprite(engine.own(new THREE.SpriteMaterial({ map: glowTexEarly(), color: 0xffb35c, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false })));
        sun.scale.setScalar(9);
        sun.position.set(-3.5, 2.6, -15);
        harvest.add(sun);
        // rolling hills
        const hillMat = std(0x4a2a2e, { flatShading: true, roughness: 1 });
        const hillGeo = engine.own(new THREE.SphereGeometry(1, 12, 8));
        for (let i = 0; i < 7; i++) {
          const h = new THREE.Mesh(hillGeo, hillMat);
          h.scale.set(5 + hr() * 4, 1.6 + hr() * 1.6, 2);
          h.position.set(-18 + i * 6 + hr() * 2, 0, -12 - hr() * 2);
          harvest.add(h);
        }
        // red barn
        const barn = new THREE.Group();
        const red = std(0xa1272b);
        const white = std(0xf5efe6);
        put(engine.own(new THREE.BoxGeometry(4, 2.8, 3)), red, 0, 1.4, 0, barn);
        const roofGeo = engine.own(new THREE.CylinderGeometry(0.01, 2.6, 1.6, 4, 1));
        const roof = put(roofGeo, std(0x3f2a24), 0, 3.6, 0, barn);
        roof.rotation.y = Math.PI / 4;
        roof.scale.set(1.1, 1, 0.82);
        put(engine.own(new THREE.BoxGeometry(1.4, 1.8, 0.05)), white, 0, 0.9, 1.52, barn);
        const loft = put(engine.own(new THREE.BoxGeometry(0.8, 0.7, 0.05)), std(0x2b1810), 0, 2.5, 1.52, barn);
        loft.material = std(0x2b1810);
        barn.position.set(6.5, 0, -8.5);
        barn.rotation.y = -0.25;
        harvest.add(barn);
        // autumn trees
        const trunkGeo = engine.own(new THREE.CylinderGeometry(0.12, 0.2, 2.4, 7));
        const trunkMat = std(0x5b3a24);
        const crownGeo = engine.own(new THREE.IcosahedronGeometry(1, 0));
        const leafCols = [0xea580c, 0xdc2626, 0xf59e0b, 0xb45309, 0xfacc15];
        const crownMats = leafCols.map((c) => std(c, { flatShading: true }));
        for (let x = -11; x <= 11; x += 2.2 + hr() * 1.4) {
          if (Math.abs(x - 6.5) < 2.5) continue;
          const z = -5.6 - hr() * 2.5;
          put(trunkGeo, trunkMat, x, 1.2, z);
          for (let k = 0; k < 3; k++) {
            const c = put(crownGeo, crownMats[Math.floor(hr() * crownMats.length)], x + (hr() - 0.5) * 0.9, 2.6 + hr() * 0.9, z + (hr() - 0.5) * 0.6);
            c.scale.setScalar(0.75 + hr() * 0.5);
            c.rotation.set(hr() * 3, hr() * 3, 0);
          }
        }
        // hay bales, pumpkins, corn stalks along the curb
        const hayGeo = engine.own(new THREE.CylinderGeometry(0.42, 0.42, 0.9, 14));
        const hayMat = std(0xd9a441, { roughness: 1 });
        const pumpGeo = engine.own(new THREE.SphereGeometry(0.28, 14, 10));
        const pumpMat = std(0xf97316, { roughness: 0.6 });
        const stemGeo = engine.own(new THREE.CylinderGeometry(0.03, 0.04, 0.12, 6));
        const stemMat = std(0x4d7c0f);
        const pumpkin = (x: number, y: number, z: number, sc: number) => {
          const pm = put(pumpGeo, pumpMat, x, y + 0.2 * sc, z);
          pm.scale.set(sc, sc * 0.75, sc);
          put(stemGeo, stemMat, x, y + 0.42 * sc, z).scale.setScalar(sc);
        };
        const stalkGeo = engine.own(new THREE.ConeGeometry(0.06, 2.2, 5));
        const stalkLeafGeo = engine.own(new THREE.ConeGeometry(0.08, 0.9, 3));
        const stalkMat = std(0xc8a25a, { flatShading: true });
        for (let x = -9; x <= 9; x += 2.6) {
          const z = -2.7 - hr() * 0.4;
          const r = hr();
          if (r < 0.5) {
            const hb = put(hayGeo, hayMat, x, 0.42, z);
            hb.rotation.z = Math.PI / 2;
            pumpkin(x + 0.1, 0.84, z, 0.8 + hr() * 0.4);
            pumpkin(x + 0.7, 0, z + 0.4, 1 + hr() * 0.3);
          } else {
            for (let k = 0; k < 5; k++) {
              const sx = x + (hr() - 0.5) * 0.5;
              const st = put(stalkGeo, stalkMat, sx, 1.1, z + (hr() - 0.5) * 0.3);
              st.rotation.z = (hr() - 0.5) * 0.15;
              for (let j = 0; j < 2; j++) {
                const lf = put(stalkLeafGeo, stalkMat, sx + (j ? 0.18 : -0.18), 0.9 + j * 0.4, st.position.z);
                lf.rotation.z = j ? -1.0 : 1.0;
              }
            }
            pumpkin(x + 0.6, 0, z + 0.3, 1.2);
          }
        }
        // turkeys on a couple of bales (the one at left bobs his head)
        const turkey = (x: number, z: number, flip: number) => {
          const tg = new THREE.Group();
          const brown = std(0x6b3f22);
          const body = put(engine.own(new THREE.SphereGeometry(0.28, 14, 10)), brown, 0, 0.32, 0, tg);
          body.scale.set(1, 0.95, 0.9);
          const featherGeo = engine.own(new THREE.SphereGeometry(0.2, 10, 8));
          const featherCols = [0xb91c1c, 0xea580c, 0xf59e0b, 0x7c2d12, 0xfacc15, 0xb91c1c, 0xea580c];
          featherCols.forEach((c, i) => {
            const a = Math.PI * (0.12 + (i / (featherCols.length - 1)) * 0.76);
            const f = put(featherGeo, std(c), Math.cos(a) * 0.36, 0.34 + Math.sin(a) * 0.36, -0.18, tg);
            f.scale.set(0.55, 1.5, 0.18);
            f.rotation.z = a - Math.PI / 2;
          });
          const neck = new THREE.Group();
          neck.position.set(0, 0.45, 0.2);
          const head = put(engine.own(new THREE.SphereGeometry(0.11, 12, 8)), std(0x8b5a3c), 0, 0.12, 0.05, neck);
          put(engine.own(new THREE.ConeGeometry(0.035, 0.1, 6)), std(0xf59e0b), 0, 0.11, 0.16, neck).rotation.x = Math.PI / 2;
          put(engine.own(new THREE.SphereGeometry(0.04, 8, 6)), std(0xdc2626), 0.02, 0.03, 0.13, neck).scale.set(0.8, 1.6, 0.8);
          const eyeMat = std(0x111111);
          put(engine.own(new THREE.SphereGeometry(0.018, 6, 4)), eyeMat, 0.05, 0.16, 0.13, neck);
          put(engine.own(new THREE.SphereGeometry(0.018, 6, 4)), eyeMat, -0.05, 0.16, 0.13, neck);
          head.scale.setScalar(1);
          tg.add(neck);
          tg.position.set(x, 0.84, z);
          tg.rotation.y = flip * 0.5;
          harvest.add(tg);
          return neck;
        };
        const hb1 = put(hayGeo, hayMat, -3.4, 0.42, -2.4);
        hb1.rotation.z = Math.PI / 2;
        const hb2 = put(hayGeo, hayMat, 3.6, 0.42, -2.4);
        hb2.rotation.z = Math.PI / 2;
        turkeyNecks.push(turkey(-3.4, -2.4, 1), turkey(3.6, -2.4, -1));
        // string lights between two poles
        const poleMat = std(0x3f2a24);
        const poleGeo = engine.own(new THREE.CylinderGeometry(0.05, 0.06, 4, 6));
        put(poleGeo, poleMat, -7.5, 2, -2.2);
        put(poleGeo, poleMat, 7.5, 2, -2.2);
        const bulbGeo = engine.own(new THREE.SphereGeometry(0.06, 8, 6));
        const bulbCols = [0xffd27a, 0xff9f43, 0xfff1c1, 0xff6b3d];
        const bulbMats = bulbCols.map((c) => engine.own(new THREE.MeshBasicMaterial({ color: c })));
        for (let i = 0; i <= 40; i++) {
          const u = i / 40;
          const x = -7.5 + u * 15;
          const y = 3.9 - Math.sin(u * Math.PI) * 0.8 - Math.sin(u * Math.PI * 3) * 0.12;
          put(bulbGeo, bulbMats[i % bulbMats.length], x, y, -2.2);
        }
        // banner
        const banC = document.createElement('canvas');
        banC.width = 1024;
        banC.height = 256;
        const bg = banC.getContext('2d')!;
        bg.fillStyle = '#7c2d12';
        bg.fillRect(0, 0, 1024, 256);
        bg.strokeStyle = '#fbbf24';
        bg.lineWidth = 10;
        bg.strokeRect(10, 10, 1004, 236);
        bg.textAlign = 'center';
        bg.textBaseline = 'middle';
        bg.font = '900 80px Georgia, serif';
        bg.fillStyle = '#fde68a';
        bg.shadowColor = '#f97316';
        bg.shadowBlur = 18;
        bg.fillText('HAPPY THANKSGIVING', 512, 104);
        bg.font = '900 54px system-ui, sans-serif';
        bg.fillStyle = '#fed7aa';
        bg.fillText('🍂  TIEBREAKER  🍂', 512, 194);
        const banTex = engine.own(new THREE.CanvasTexture(banC));
        banTex.colorSpace = THREE.SRGBColorSpace;
        const banner = new THREE.Mesh(engine.own(new THREE.PlaneGeometry(4.6, 1.15)), engine.own(new THREE.MeshBasicMaterial({ map: banTex, fog: false })));
        banner.position.set(0, 4.6, -4.6);
        harvest.add(banner);
        for (const sx of [-2.35, 2.35]) put(engine.own(new THREE.CylinderGeometry(0.04, 0.04, 4.6, 6)), poleMat, sx, 2.3, -4.62);
      }
      // leaves: a carpet on the road and a slow fall from the trees
      const leafGeo = engine.own(new THREE.PlaneGeometry(0.16, 0.11));
      const leafMat = engine.own(new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide }));
      const groundLeaves = new THREE.InstancedMesh(leafGeo, leafMat, 160);
      const fallLeaves = new THREE.InstancedMesh(leafGeo, leafMat, quality.tier === 'low' ? 30 : 60);
      {
        const m4 = new THREE.Matrix4();
        const q = new THREE.Quaternion();
        const e = new THREE.Euler();
        const col = new THREE.Color();
        const cols = [0xea580c, 0xdc2626, 0xf59e0b, 0xb45309, 0xfacc15];
        for (let i = 0; i < groundLeaves.count; i++) {
          q.setFromEuler(e.set(-Math.PI / 2, 0, hr() * Math.PI * 2));
          m4.compose(new THREE.Vector3((hr() - 0.5) * 22, 0.012, -3 + hr() * 6), q, new THREE.Vector3(1, 1, 1));
          groundLeaves.setMatrixAt(i, m4);
          groundLeaves.setColorAt(i, col.setHex(cols[Math.floor(hr() * cols.length)]));
        }
        for (let i = 0; i < fallLeaves.count; i++) fallLeaves.setColorAt(i, col.setHex(cols[Math.floor(hr() * cols.length)]));
      }
      harvest.add(groundLeaves, fallLeaves);
      const leafState = Array.from({ length: fallLeaves.count }, () => ({ x: (hr() - 0.5) * 16, y: hr() * 5, z: -2.5 + hr() * 3.5, s: 0.4 + hr() * 0.6, a: hr() * 6, w: 1 + hr() * 2 }));
      const leafM4 = new THREE.Matrix4();
      const leafQ = new THREE.Quaternion();
      const leafE = new THREE.Euler();
      const leafP = new THREE.Vector3();
      const leafS = new THREE.Vector3(1, 1, 1);
      const stepLeaves = (dt: number, t: number) => {
        leafState.forEach((l, i) => {
          l.y -= l.s * dt;
          l.x += Math.sin(t * l.w + l.a) * 0.6 * dt + 0.15 * dt;
          if (l.y < 0.02) {
            l.y = 4.5 + hr() * 1.5;
            l.x = camera.position.x + (hr() - 0.5) * 12;
          }
          leafQ.setFromEuler(leafE.set(t * l.w + l.a, t * 1.3 + l.a, Math.sin(t * 2 + l.a)));
          leafM4.compose(leafP.set(l.x, l.y, l.z), leafQ, leafS);
          fallLeaves.setMatrixAt(i, leafM4);
        });
        fallLeaves.instanceMatrix.needsUpdate = true;
      };

      // stage looks: lights, sky colour and fog for each stage
      const STAGES = {
        city: { bg: 0x0c0a1d, fog: 0x0c0a1d, density: 0.018, sky: 0xc4b5fd, ground: 0x1e1b4b, hemi: 0.7, key: 0xffffff, a: 0xf472b6, b: 0x22d3ee, lamp: 18, road: 0x1b1b2b, crowd: 0x0b0a16 },
        harvest: { bg: 0x2a1240, fog: 0x5a2a36, density: 0.012, sky: 0xffd7a8, ground: 0x5b3a1e, hemi: 0.95, key: 0xffc58a, a: 0xf97316, b: 0xfacc15, lamp: 14, road: 0x2b2420, crowd: 0x2a160f },
      };
      let stageLook = STAGES.city;
      let tiebreak = false;
      const setStage = (tb: boolean) => {
        tiebreak = tb;
        stageLook = tb ? STAGES.harvest : STAGES.city;
        harvest.visible = tb;
        city.visible = !tb;
        (scene.background as THREE.Color).setHex(stageLook.bg);
        const fog = scene.fog as THREE.FogExp2 | null;
        if (fog) {
          fog.color.setHex(stageLook.fog);
          fog.density = stageLook.density;
        }
        hemi.color.setHex(stageLook.sky);
        hemi.groundColor.setHex(stageLook.ground);
        key.color.setHex(stageLook.key);
        pink.color.setHex(stageLook.a);
        cyan.color.setHex(stageLook.b);
        (road.material as THREE.MeshStandardMaterial).color.setHex(stageLook.road);
        crowdMat.color.setHex(stageLook.crowd);
      };

      // ================= effects =================
      const particles = new ParticleBursts(engine);
      const glowC = document.createElement('canvas');
      glowC.width = glowC.height = 128;
      {
        const g = glowC.getContext('2d')!;
        const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
        gr.addColorStop(0, 'rgba(255,255,255,1)');
        gr.addColorStop(0.25, 'rgba(255,255,255,0.75)');
        gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr;
        g.fillRect(0, 0, 128, 128);
      }
      const glowTex = engine.own(new THREE.CanvasTexture(glowC));
      const glowMat = (color: number) => engine.own(new THREE.SpriteMaterial({ map: glowTex, color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
      // impact shockwave rings (pooled)
      const ringGeo = engine.own(new THREE.RingGeometry(0.28, 0.4, 36));
      const rings = Array.from({ length: 10 }, () => {
        const mat = engine.own(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
        const m = new THREE.Mesh(ringGeo, mat);
        m.visible = false;
        scene.add(m);
        return { m, mat, t: 1, grow: 4 };
      });
      let ringIdx = 0;
      const ring = (x: number, y: number, color: number, grow = 4) => {
        const r = rings[ringIdx++ % rings.length];
        r.m.position.set(x, y, 0.35);
        r.m.scale.setScalar(0.4);
        r.mat.color.setHex(color);
        r.t = 0;
        r.grow = grow;
        r.m.visible = true;
      };
      const ballGeo = engine.own(new THREE.SphereGeometry(0.2, 16, 12));
      const coreMat = { me: engine.own(new THREE.MeshBasicMaterial({ color: 0xe0faff })), foe: engine.own(new THREE.MeshBasicMaterial({ color: 0xfff1e0 })) };
      const glowMats = { me: glowMat(0x38bdf8), foe: glowMat(0xf97316) };
      const ballLights = { me: new THREE.PointLight(0x38bdf8, 0, 5, 2), foe: new THREE.PointLight(0xf97316, 0, 5, 2) };
      scene.add(ballLights.me, ballLights.foe);
      const windGeo = engine.own(new THREE.TorusGeometry(0.75, 0.05, 6, 40));

      const spark = (x: number, y: number, color: number, n: number, speed: number) => particles.emit(new THREE.Vector3(x, y, 0.3), color, { count: n, speed, life: 0.35 + speed * 0.04, gravity: 3 });
      const dust = (x: number, n = 10) => particles.emit(new THREE.Vector3(x, 0.08, 0.2), 0x8b7d6b, { count: n, speed: 1.6, life: 0.6, gravity: -0.4, spread: 0.6 });
      const impact = (x: number, y: number, color: number, power: number) => {
        impactLight.position.set(x, y, 0.8);
        impactLight.color.setHex(color);
        impactLight.intensity = 4 + power * 6;
      };

      // ================= fighters =================
      const POSE0: Pose = { na: -1.0, ni: 0.6, fa: -0.8, fi: 0.65, nl: -0.35, fl: 0.35, tor: 0.16, lean: 0, drop: 0 };
      const makeFighter = (cfg: AvatarConfig, isMe: boolean): Fighter => {
        const inst = create3DAvatar(cfg);
        const holder = new THREE.Group();
        holder.rotation.order = 'ZYX'; // lean/flip in the screen plane, whichever way he faces
        inst.group.scale.setScalar(SCALE);
        inst.group.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) o.castShadow = quality.shadows;
        });
        holder.add(inst.group);
        const wind = new THREE.Mesh(windGeo, engine.own(new THREE.MeshBasicMaterial({ color: isMe ? 0x7dd3fc : 0xfdba74, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false })));
        wind.rotation.x = Math.PI / 2;
        wind.position.y = 0.6;
        wind.visible = false;
        holder.add(wind);
        const aura = new THREE.Sprite(glowMat(isMe ? 0xa78bfa : 0xf43f5e));
        aura.scale.set(3.2, 3.6, 1);
        aura.position.set(0, 1.1, -0.4);
        aura.visible = false;
        holder.add(aura);
        scene.add(holder);
        return {
          me: isMe,
          x: 0,
          y: 0,
          vx: 0,
          vy: 0,
          face: 1,
          hp: 100,
          trail: 100,
          trailT: 0,
          meter: 0,
          wins: 0,
          st: 'intro',
          t: 0,
          move: null,
          connected: false,
          fired: false,
          launched: false,
          hitT: 0,
          hits: 0,
          motion: false,
          stun: 0,
          lowHit: false,
          invul: 0,
          guard: false,
          crouchHold: false,
          combo: 0,
          comboBy: null,
          dashDir: 0,
          airUsed: false,
          spinA: 0,
          justStarted: false,
          roundDamage: 0,
          holder,
          inst,
          pose: { ...POSE0 },
          wind,
          aura,
        };
      };
      const foeConfigFor = (i: number): AvatarConfig => ({ ...stableAvatar, eyewearId: 'none', backId: 'none', trailId: 'none', expression: 'fierce', ...FOES[i % FOES.length].cfg }) as AvatarConfig;
      const me = makeFighter(stableAvatar, true);
      let foe: Fighter = makeFighter(foeConfigFor(0), false);
      const setFoe = (i: number) => {
        scene.remove(foe.holder);
        foe.inst.dispose?.();
        foe = makeFighter(foeConfigFor(i), false);
      };
      const other = (f: Fighter) => (f === me ? foe : me);

      // ================= game state =================
      let rng = mulberry32(1);
      let book = new ScoreBook();
      let playing = false;
      let fighting = false;
      let level = 0;
      let round = 1;
      let roundT = ROUND_S;
      let clock = 0;
      let hitStop = 0;
      let timeScale = 1;
      let slowT = 0;
      let freeze = 0; // super flash: the world stops while the owner powers up
      let freezeBy: Fighter | null = null;
      let focus: Fighter | null = null;
      let focusT = 0;
      let dim = 0;
      let between = 0;
      let afterBetween: (() => void) | null = null;
      const balls: Ball[] = [];
      const hist: { n: number; t: number }[] = []; // your stick in numpad notation (6 = toward him)
      let lastN = 5;

      const xy = (x: number, y: number): [number, number] => {
        const s = engine.toScreen(tmpV.set(x, y, 0));
        return [s.x, s.y];
      };
      const points = (parts: Record<string, number>, x: number, y: number, tone?: 'bonus' | 'gold' | 'jackpot') => {
        const raw = Object.values(parts).reduce((a, c) => a + c, 0);
        if (raw <= 0) return;
        const a = award(raw, {});
        book.record(a, parts);
        popups.current?.pop(`+${a.total}`, ...xy(x, y), popStyle(a.total, tone));
        pushHud({ score: book.score }, true);
      };

      const neutral = (f: Fighter) => f.st === 'stand' || f.st === 'crouch';
      const grounded = (f: Fighter) => f.y <= 0.0001;
      const hittable = (f: Fighter) => f.invul <= 0 && !['down', 'rise', 'ko', 'thrown', 'rushed', 'throwing', 'rush', 'win', 'intro'].includes(f.st);
      const facingTo = (f: Fighter, o: Fighter) => Math.sign(o.x - f.x) || f.face;

      const endCombo = (def: Fighter) => {
        const by = def.comboBy;
        const n = def.combo;
        def.combo = 0;
        def.comboBy = null;
        if (by === me && n >= 3) {
          const bonus = Math.min(8, n - 2);
          points({ Combos: bonus }, def.x, 2.6, n >= 6 ? 'jackpot' : 'bonus');
          popups.current?.banner(`${n} HIT COMBO!`, n >= 6 ? '#f472b6' : '#fde047');
          sound.playCombo(n);
        }
      };

      const start = (f: Fighter, mv: Move, c: Ctrl) => {
        f.st = 'attack';
        f.move = mv;
        f.t = 0;
        f.connected = false;
        f.fired = false;
        f.launched = false;
        f.hits = 0;
        f.hitT = 0;
        f.motion = c.motion && MV[mv].special === true;
        f.justStarted = true;
        if (mv === 'upper') f.invul = MV.upper.start + 0.12;
        if (mv === 'super') {
          f.meter = 0;
          f.invul = 0.5;
          freeze = 0.55;
          freezeBy = f;
          f.aura.visible = true;
          sound.playPowerup();
          engine.flash(0.6);
          popups.current?.banner(f === me ? 'RUSH STORM!' : `${FOES[level % FOES.length].name}: RUSH STORM!`, f === me ? '#c4b5fd' : '#fda4af');
          haptic('big');
        } else if (mv === 'jp' || mv === 'jk') f.airUsed = true;
        else if (mv === 'jab' || mv === 'cjab' || mv === 'heavy' || mv === 'sweep' || mv === 'throw') sound.playWhiff();
        else if (mv === 'spin') sound.playSwish();
        if (f.motion && f === me) popups.current?.pop(mv === 'fireball' ? '↓↘→' : mv === 'upper' ? '→↓↘' : mv === 'spin' ? '↓↙←' : '↓↘→↓↘→', ...xy(f.x, 2.6), { color: '#a5f3fc', size: 'sm' });
      };

      /** What the controls ask for right now, as a move (specials first). */
      const wanted = (f: Fighter, c: Ctrl): Move | null => {
        const o = other(f);
        if (c.sp === 'super') return f.meter >= 100 ? 'super' : null;
        if (c.sp === 'fireball') return balls.some((b) => b.alive && b.owner === f) ? null : 'fireball';
        if (c.sp) return c.sp;
        if (c.p) {
          const close = Math.abs(o.x - f.x) < MV.throw.range;
          const throwable = grounded(o) && o.invul <= 0 && (neutral(o) || o.st === 'blockstun' || (o.st === 'attack' && !!o.move && o.t < MV[o.move].start));
          if (close && c.x === facingTo(f, o) && c.y >= 0 && throwable && neutral(f)) return 'throw';
          return c.y < 0 ? 'cjab' : 'jab';
        }
        if (c.k) return c.y < 0 ? 'sweep' : 'heavy';
        return null;
      };

      // ================= rounds & the ladder =================
      const killBall = (b: Ball) => {
        b.alive = false;
        scene.remove(b.core, b.glow);
        b.light.intensity = 0;
      };
      // the opponent's memory (filled in by aiCtrl)
      type Act = Move | 'jumpin';
      const ai = { think: 0.5, plan: [] as Act[], guardT: 0, guardLow: false, sawAtk: false, sawJump: false, sawBall: false, moveX: 0 };

      const placeFighters = () => {
        for (const [f, x] of [
          [me, -1.5],
          [foe, 1.5],
        ] as const) {
          Object.assign(f, { x, y: 0, vx: 0, vy: 0, face: x < 0 ? 1 : -1, hp: 100, trail: 100, trailT: 0, st: 'intro', t: 0, move: null, stun: 0, invul: 0, combo: 0, comboBy: null, roundDamage: 0, airUsed: false });
          f.holder.rotation.set(0, f.face > 0 ? Math.PI / 2 - 0.3 : -Math.PI / 2 + 0.3, 0);
          f.aura.visible = false;
          f.wind.visible = false;
        }
        for (const b of balls) killBall(b);
        balls.length = 0;
        Object.assign(ai, { think: 0.5, plan: [], guardT: 0, sawAtk: false, sawJump: false, sawBall: false, moveX: 0 });
      };

      const beginRound = () => {
        // level after two (or more) rounds → the tiebreaker, on the Thanksgiving harvest stage
        let tb = round >= 3 && me.wins === foe.wins;
        // test builds only: preview the tiebreaker stage from round 1
        if (process.env.NEXT_PUBLIC_RA_TEST_AUTH === '1') {
          try {
            if (localStorage.getItem('ra.clash.tiebreak')) tb = true;
          } catch {}
        }
        setStage(tb);
        placeFighters();
        roundT = ROUND_S;
        fighting = false;
        timeScale = 1;
        focus = null;
        pushHud({ round, tb, time: ROUND_S, pw: me.wins, ow: foe.wins, php: 100, ptr: 100, ohp: 100, otr: 100, combo: 0, ocombo: 0 }, true);
        if (tb) {
          popups.current?.banner('🦃 TIEBREAKER · HARVEST FEST 🍂', '#fdba74');
          engine.flash(0.5);
          cheer = 2;
          sound.playBell(1);
          setTimeout(() => sound.playBell(1.2), 260);
        } else {
          popups.current?.banner(`ROUND ${round}`, '#f9a8d4');
          sound.playBell(1);
        }
        between = tb ? 1.9 : 1.3;
        afterBetween = () => {
          fighting = true;
          me.st = 'stand';
          foe.st = 'stand';
          popups.current?.banner('FIGHT!', '#fde047');
          sound.playBeep(true);
          haptic('go');
        };
      };

      const beginMatch = () => {
        setFoe(level);
        me.wins = 0;
        foe.wins = 0;
        foe.meter = Math.min(50, level * 8);
        round = 1;
        setStage(false);
        const name = FOES[level % FOES.length].name;
        pushHud({ foe: level + 1, name, pw: 0, ow: 0 }, true);
        popups.current?.banner(`FIGHT ${level + 1}/${LADDER} · VS ${name}`, '#c4b5fd');
        placeFighters();
        between = 1.3;
        afterBetween = beginRound;
      };

      const endRun = (champ: boolean) => {
        playing = false;
        fighting = false;
        if (!champ) {
          sound.playLose();
          haptic('fail');
          popups.current?.banner(`DEFEATED BY ${FOES[level % FOES.length].name}`, '#f87171');
        }
        pushHud({ score: book.score }, true);
        setPhase('over');
        setTimeout(() => onFinishRef.current(book.score, { maxCombo: level + 1, breakdown: book.breakdown() }), 1800);
      };

      const roundOver = (winner: 'me' | 'foe' | null, byKo: boolean) => {
        if (!fighting) return;
        fighting = false;
        if (!winner) {
          // a dead-even round: nobody scores it, fight it again (two level rounds → tiebreaker)
          endCombo(me);
          endCombo(foe);
          popups.current?.banner('TIME · DRAW!', '#fde68a');
          between = 2.0;
          afterBetween = () => {
            round += 1;
            beginRound();
          };
          return;
        }
        const w = winner === 'me' ? me : foe;
        const l = other(w);
        w.wins += 1;
        endCombo(l);
        if (winner === 'me') {
          const parts: Record<string, number> = {};
          if (byKo) parts['K.O. rounds'] = 5;
          const perfect = me.roundDamage <= 0;
          if (perfect) parts['Perfect rounds'] = 3;
          if (tiebreak) parts['Tiebreakers won'] = 3;
          setTimeout(() => {
            if (!playing) return;
            points(parts, me.x, 2.6, perfect ? 'jackpot' : 'gold');
            if (perfect) popups.current?.banner('PERFECT!', '#f472b6');
          }, 800);
          if (!byKo) popups.current?.banner('TIME · YOU TAKE THE ROUND', '#86efac');
          haptic('big');
        } else if (!byKo) popups.current?.banner('TIME · ROUND LOST', '#fca5a5');
        pushHud({ pw: me.wins, ow: foe.wins }, true);
        between = byKo ? 2.6 : 2.0;
        afterBetween = () => {
          if (w.st !== 'ko') {
            w.st = 'win';
            w.t = 0;
            w.move = null;
          }
          if (me.wins >= 2) {
            level += 1;
            sound.playWin();
            if (level >= LADDER) {
              points({ Champion: 20 }, me.x, 2.6, 'jackpot');
              popups.current?.banner('CHAMPION OF RIVAL ST.!', '#fde047');
              endRun(true);
              return;
            }
            popups.current?.banner(`${FOES[(level - 1) % FOES.length].name} DEFEATED!`, '#86efac');
            between = 1.6;
            afterBetween = beginMatch;
          } else if (foe.wins >= 2) {
            endRun(false);
          } else {
            round += 1;
            between = 1.2;
            afterBetween = beginRound;
          }
        };
      };

      const ko = (att: Fighter, def: Fighter) => {
        def.st = 'ko';
        def.t = 0;
        def.vy = Math.max(def.vy, 6);
        def.vx = att.face * 3.5;
        def.y = Math.max(def.y, 0.02);
        slowT = 1.3;
        timeScale = 0.25;
        focus = def;
        focusT = 1.7;
        engine.flash(1);
        feel.kick(1);
        sound.playExplosion(true);
        cheer = 2.5;
        popups.current?.banner('K.O.!', '#fde047');
        roundOver(att === me ? 'me' : 'foe', true);
      };

      // ================= combat resolution =================
      const land = (att: Fighter, def: Fighter, mv: Move, opts: { dmg?: number; final?: boolean; special?: boolean } = {}) => {
        const m = MV[mv];
        const dx = def.x - att.x;
        const facingAtt = Math.sign(-dx) === def.face || Math.abs(dx) < 0.25;
        const canGuard = (def.st === 'stand' || def.st === 'crouch' || def.st === 'blockstun') && grounded(def);
        const heightOk = m.height === 'mid' || (m.height === 'high' && !def.crouchHold) || (m.height === 'low' && def.crouchHold);
        const fx = def.x - att.face * 0.25;
        const fy = m.height === 'low' ? 0.55 : m.height === 'high' ? 1.85 : 1.45;
        const aiMul = att.me ? 1 : 0.7 + level * 0.07;
        const atWall = Math.abs(def.x) > HALF - 0.3;
        if (m.height !== 'throw' && canGuard && def.guard && facingAtt && heightOk && !opts.final) {
          // ---------- blocked
          def.st = 'blockstun';
          def.stun = m.blockstun;
          def.t = 0;
          def.hp = Math.max(1, def.hp - (m.chip ?? 0) * aiMul);
          def.trailT = 0.5;
          def.meter = Math.min(100, def.meter + 4);
          att.meter = Math.min(100, att.meter + 2);
          if (atWall) att.vx = -att.face * m.push * 0.7;
          else def.vx = att.face * m.push * 0.8;
          sound.playPunch(!!m.heavy, true);
          spark(fx, fy, 0x93c5fd, 10, 2.6);
          ring(fx, fy, 0x60a5fa, 3);
          impact(fx, fy, 0x60a5fa, 0.4);
          hitStop = Math.max(hitStop, 0.04);
          if (def === me) haptic('tap');
          return;
        }
        // ---------- clean hit
        const first = att.hits === 0 || opts.special === true;
        const counter = def.st === 'attack' && !!def.move && def.t < MV[def.move].start;
        const inCombo = (def.st === 'hitstun' || (def.st === 'down' && !grounded(def))) && def.comboBy === att;
        def.combo = inCombo ? def.combo + 1 : 1;
        def.comboBy = att;
        const scale = COMBO_SCALE[Math.min(def.combo - 1, COMBO_SCALE.length - 1)];
        const dmg = (opts.dmg ?? m.dmg) * scale * (counter ? 1.2 : 1) * aiMul;
        def.hp = Math.max(0, def.hp - dmg);
        def.roundDamage += dmg;
        def.trailT = 0.6;
        att.meter = Math.min(100, att.meter + (m.special ? 5 : 8));
        def.meter = Math.min(100, def.meter + 5);
        const kd = !!m.kd || !!opts.final || !grounded(def);
        def.move = null;
        if (kd) {
          def.st = 'down';
          def.t = 0;
          def.vy = mv === 'upper' || opts.final ? 7.5 : mv === 'throw' ? 2 : 3.8;
          def.vx = att.face * (opts.final ? 3.2 : 2.2);
          def.y = Math.max(def.y, 0.02);
        } else {
          def.st = 'hitstun';
          def.t = 0;
          def.stun = m.hitstun + (counter ? 0.14 : 0);
          def.lowHit = m.height === 'low';
          if (atWall) att.vx = -att.face * m.push * 0.8;
          else def.vx = att.face * m.push;
        }
        // ---------- effects
        const big = !!m.heavy || kd || !!opts.final;
        const col = mv === 'super' ? 0xc4b5fd : mv === 'fireball' ? (att.me ? 0x7dd3fc : 0xfdba74) : mv === 'upper' ? 0xfb923c : big ? 0xfbbf24 : 0xfde68a;
        spark(fx, fy, col, big ? 28 : 14, big ? 5 : 3.2);
        spark(fx, fy, 0xffffff, big ? 10 : 5, big ? 7 : 4.5);
        ring(fx, fy, col, big ? 6 : 4);
        if (big) ring(fx, fy, 0xffffff, 8);
        impact(fx, fy, col, big ? 1 : 0.5);
        sound.playPunch(big);
        feel.kick(opts.final ? 0.9 : big ? 0.38 : 0.18);
        hitStop = Math.max(hitStop, opts.final ? 0.18 : big ? 0.09 : 0.05);
        cheer = Math.max(cheer, big ? 1 : 0.4);
        if (counter) popups.current?.pop('COUNTER!', ...xy(def.x, 2.7), { color: '#fca5a5', size: 'md' });
        if (att === me) {
          haptic(big ? 'score' : 'light');
          const parts: Record<string, number> = { Hits: 1 };
          if (m.special && first && mv !== 'super') parts['Special moves'] = 2;
          if (att.motion && first) parts['Motion inputs'] = 1;
          if (opts.final) parts.Supers = 5;
          points(parts, def.x, 2.3, opts.final ? 'jackpot' : parts['Special moves'] ? 'gold' : undefined);
        } else {
          engine.flash(big ? 0.25 : 0.1);
          haptic(big ? 'fail' : 'tap');
        }
        att.hits += 1;
        if (def.hp <= 0) ko(att, def);
      };

      const tryHit = (f: Fighter, o: Fighter, mv: Move) => {
        const m = MV[mv];
        if (!hittable(o)) return false;
        const dx = o.x - f.x;
        if (Math.abs(dx) > m.range || (Math.sign(dx) !== f.face && Math.abs(dx) > 0.35)) return false;
        if (mv === 'jp' || mv === 'jk') {
          if (!(f.y > 0.15 && o.y < f.y + 0.7 && f.y - o.y < 2.0)) return false;
        } else if (mv === 'upper') {
          if (o.y > f.y + 2.2) return false;
        } else if (mv === 'sweep' || mv === 'cjab') {
          if (o.y > 0.6) return false;
        } else if (o.y > 1.1) return false;
        f.connected = true;
        land(f, o, mv);
        return true;
      };

      const throwFinish = (att: Fighter, def: Fighter) => {
        def.x = att.x - att.face * 1.05;
        def.y = 0.3;
        def.st = 'stand'; // a throw can't be blocked; land() takes it from here
        land(att, def, 'throw');
        const after = def.st as St;
        if (after === 'down' || after === 'ko') def.vx = -att.face * 1.6;
        dust(def.x, 18);
        sound.playThunk(0.5);
        feel.kick(0.7);
      };

      // ================= fireballs =================
      const throwBall = (f: Fighter) => {
        const k = f.me ? 'me' : 'foe';
        const core = new THREE.Mesh(ballGeo, coreMat[k]);
        const glow = new THREE.Sprite(glowMats[k]);
        glow.scale.setScalar(1.3);
        scene.add(core, glow);
        const b: Ball = { x: f.x + f.face * 0.7, y: 1.45, dir: f.face, owner: f, core, glow, light: ballLights[k], alive: true };
        balls.push(b);
        sound.playLaser();
        ring(b.x, b.y, f.me ? 0x38bdf8 : 0xf97316, 3);
      };

      // ================= one fighter, one step =================
      const step = (f: Fighter, c: Ctrl, dt: number) => {
        const o = other(f);
        f.t += dt;
        f.invul = Math.max(0, f.invul - dt);
        f.justStarted = false;
        f.crouchHold = c.y < 0;
        f.guard = c.guard || (c.x !== 0 && c.x === -facingTo(f, o));
        let gravity = true;
        switch (f.st) {
          case 'intro':
          case 'win':
          case 'thrown':
            gravity = false;
            break;
          case 'ko':
          case 'down':
            if (grounded(f) && f.st === 'down' && f.t > 0.9) {
              f.st = 'rise';
              f.t = 0;
              f.invul = 0.45;
              endCombo(f);
            }
            break;
          case 'rise':
            if (f.t > 0.38) f.st = 'stand';
            break;
          case 'hitstun':
          case 'blockstun':
            f.stun -= dt;
            if (f.stun <= 0 && grounded(f)) {
              f.st = c.y < 0 ? 'crouch' : 'stand';
              if (f.combo) endCombo(f);
            }
            break;
          case 'dash':
            f.x += f.dashDir * (f.dashDir === f.face ? 6.5 : 5) * dt;
            if (f.t > 0.2) f.st = 'stand';
            break;
          case 'throwing': {
            gravity = false;
            const p = Math.min(1, f.t / 0.6);
            if (o.st === 'thrown') {
              o.x = f.x + f.face * (0.85 - 1.9 * p);
              o.y = Math.sin(p * Math.PI) * 1.7;
              if (p >= 1) throwFinish(f, o);
            }
            if (f.t > 0.6 + MV.throw.rec) f.st = 'stand';
            break;
          }
          case 'rush':
            gravity = false;
            stepRush(f, o);
            break;
          case 'rushed':
            gravity = false;
            break;
          case 'air': {
            const mv = c.p && !f.airUsed ? 'jp' : c.k && !f.airUsed ? 'jk' : null;
            if (mv) start(f, mv, c);
            break;
          }
          case 'attack':
            gravity = runMove(f, o, c, dt);
            break;
          case 'stand':
          case 'crouch': {
            f.face = facingTo(f, o);
            const mv = wanted(f, c);
            if (mv) {
              start(f, mv, c);
              break;
            }
            if (c.y > 0) {
              f.st = 'air';
              f.t = 0;
              f.vy = 8.6;
              f.vx = c.x * 2.9;
              f.y = 0.01;
              f.airUsed = false;
              sound.playJump();
              dust(f.x, 6);
              break;
            }
            f.st = c.y < 0 ? 'crouch' : 'stand';
            if (f.st === 'stand' && !c.guard && c.x) f.x += c.x * (c.x === f.face ? 2.9 : 2.2) * dt;
            break;
          }
        }
        // movement: knock-back slides on the ground, momentum in the air
        if (!grounded(f) || f.st === 'down' || f.st === 'ko') {
          if (f.st !== 'thrown' && f.st !== 'rushed' && f.st !== 'throwing') f.x += f.vx * dt;
          if (grounded(f)) f.vx *= Math.pow(0.002, dt);
        } else if (f.vx) {
          f.x += f.vx * dt;
          f.vx *= Math.pow(0.0008, dt);
          if (Math.abs(f.vx) < 0.05) f.vx = 0;
        }
        // gravity + landing
        if (gravity) {
          f.vy -= GRAV * dt;
          f.y += f.vy * dt;
          if (f.y <= 0) {
            const hard = f.vy < -4;
            f.y = 0;
            f.vy = 0;
            if (f.st === 'air' || (f.st === 'attack' && (f.move === 'jp' || f.move === 'jk'))) {
              f.st = 'stand';
              f.move = null;
              f.vx = 0;
              dust(f.x, 6);
            } else if ((f.st === 'down' || f.st === 'ko') && hard) {
              dust(f.x, 16);
              sound.playThunk(0.6);
              feel.kick(0.3);
            }
          }
        }
      };

      /** Runs the current move; returns whether gravity applies. */
      const runMove = (f: Fighter, o: Fighter, c: Ctrl, dt: number) => {
        const mv = f.move!;
        const m = MV[mv];
        const t = f.t;
        // cancels: a move that connected goes straight into the next one
        const next = wanted(f, c);
        if (next && f.connected && CHAIN[mv]?.includes(next) && t >= m.start) {
          start(f, next, c);
          return true;
        }
        switch (mv) {
          case 'jab':
          case 'heavy':
          case 'cjab':
          case 'sweep':
            if (mv === 'heavy' && t < m.start + m.active * 0.5) f.x += f.face * 1.1 * dt;
            if (!f.connected && t >= m.start && t <= m.start + m.active) tryHit(f, o, mv);
            break;
          case 'jp':
          case 'jk':
            if (!f.connected && t >= m.start && t <= m.start + m.active) tryHit(f, o, mv);
            return true;
          case 'fireball':
            if (!f.fired && t >= m.start) {
              f.fired = true;
              throwBall(f);
            }
            break;
          case 'upper':
            if (!f.launched && t >= m.start) {
              f.launched = true;
              f.vy = 10;
              f.vx = f.face * 1.4;
              f.y = 0.02;
              sound.playWhiff();
            }
            if (f.launched && !f.connected && t <= m.start + m.active) tryHit(f, o, mv);
            // landing recovery (long if it whiffed — punish it!)
            if (f.launched && grounded(f) && t > m.start + 0.1 && t > m.start + m.active + (f.connected ? 0.12 : m.rec)) {
              f.st = 'stand';
              f.move = null;
              f.vx = 0;
              f.aura.visible = false;
            }
            return true;
          case 'spin':
            if (t >= m.start && t <= m.start + m.active) {
              f.y += (0.85 - f.y) * Math.min(1, dt * 14);
              f.vy = 0;
              f.x += f.face * 3.2 * dt;
              f.hitT -= dt;
              if (f.hitT <= 0 && f.hits < 3 && hittable(o) && Math.abs(o.x - f.x) < m.range && o.y < 1.6) {
                f.connected = true;
                f.hitT = 0.19;
                land(f, o, 'spin');
              }
              if (Math.random() < 0.6) particles.emit(new THREE.Vector3(f.x, f.y + 0.6, 0.2), f.me ? 0x7dd3fc : 0xfdba74, { count: 2, speed: 2, life: 0.25, gravity: 0 });
              return false;
            }
            break;
          case 'throw':
            if (!f.fired && t >= m.start) {
              f.fired = true;
              if (Math.abs(o.x - f.x) < m.range && grounded(o) && hittable(o)) {
                f.st = 'throwing';
                f.t = 0;
                o.st = 'thrown';
                o.t = 0;
                o.move = null;
                f.connected = true;
                sound.playWhiff();
                popups.current?.pop('THROW!', ...xy(o.x, 2.6), { color: '#fde68a', size: 'md' });
                return false;
              }
            }
            break;
          case 'super':
            if (t >= m.start && t <= m.start + m.active) {
              f.x += f.face * 7.5 * dt;
              if (Math.random() < 0.8) particles.emit(new THREE.Vector3(f.x - f.face * 0.3, 1.2, 0.2), f.me ? 0xc4b5fd : 0xfda4af, { count: 3, speed: 1.5, life: 0.3, gravity: 0 });
              if (!f.connected && Math.abs(o.x - f.x) < m.range && hittable(o) && o.y < 1.2) {
                f.connected = true;
                const guarded = (o.st === 'stand' || o.st === 'crouch' || o.st === 'blockstun') && o.guard && Math.sign(f.x - o.x) === o.face;
                if (guarded) land(f, o, 'super');
                else {
                  // the rush connects: cinematic combo
                  f.st = 'rush';
                  f.t = 0;
                  rushN = 0;
                  o.st = 'rushed';
                  o.t = 0;
                  o.move = null;
                  focus = f;
                  focusT = 1.4;
                }
              }
            }
            break;
        }
        if (f.st === 'attack' && t >= m.start + m.active + m.rec && grounded(f)) {
          f.st = c.y < 0 ? 'crouch' : 'stand';
          f.move = null;
          f.aura.visible = false;
        }
        return true;
      };

      let rushN = 0; // rush hits landed so far (only one super can be running)
      const stepRush = (f: Fighter, o: Fighter) => {
        o.x = f.x + f.face * 0.95;
        o.y = 0;
        const due = RUSH_HITS.filter((h) => h <= f.t).length;
        while (rushN < due) {
          rushN += 1;
          o.st = 'hitstun'; // counted as a combo hit, can't be blocked
          land(f, o, 'super', { dmg: 4 });
          if ((o.st as St) === 'ko') break;
          o.st = 'rushed';
          o.y = 0;
          o.vy = 0;
          f.x += f.face * 0.12;
        }
        if (o.st !== 'ko' && f.t >= RUSH_FINAL && rushN === RUSH_HITS.length) {
          rushN += 1;
          o.st = 'hitstun';
          land(f, o, 'super', { dmg: 18, final: true });
        } else if (o.st !== 'ko') return;
        // finish: rise into an uppercut
        f.st = 'attack';
        f.move = 'upper';
        f.t = MV.upper.start;
        f.launched = true;
        f.connected = true;
        f.vy = 8;
        f.vx = f.face * 0.6;
        f.y = 0.02;
        f.aura.visible = false;
        slowT = Math.max(slowT, 0.6);
        timeScale = Math.min(timeScale, 0.35);
      };

      const keepApart = (a: Fighter, b: Fighter) => {
        const skip = (f: Fighter) => ['thrown', 'throwing', 'rush', 'rushed'].includes(f.st);
        if (!skip(a) && !skip(b)) {
          const dx = b.x - a.x;
          const ad = Math.abs(dx);
          if (ad < 1.0 && Math.abs(a.y - b.y) < 1.4) {
            const push = (1.0 - ad) / 2;
            const s = Math.sign(dx) || (a.face > 0 ? 1 : -1);
            a.x -= s * push;
            b.x += s * push;
          }
        }
        for (const f of [a, b]) f.x = THREE.MathUtils.clamp(f.x, -HALF, HALF);
        const sep = b.x - a.x;
        if (Math.abs(sep) > MAX_SEP) {
          const over = (Math.abs(sep) - MAX_SEP) / 2;
          a.x += Math.sign(sep) * over;
          b.x -= Math.sign(sep) * over;
        }
      };

      // ================= the opponent's brain (seeded) =================
      const COMBOS: Act[][][] = [
        [['jab'], ['heavy'], ['cjab']],
        [['jab', 'jab'], ['heavy'], ['cjab', 'sweep']],
        [
          ['jab', 'jab', 'heavy'],
          ['cjab', 'sweep'],
          ['heavy', 'fireball'],
        ],
        [
          ['jab', 'heavy', 'fireball'],
          ['cjab', 'cjab', 'sweep'],
          ['jab', 'jab', 'upper'],
        ],
        [
          ['jab', 'jab', 'heavy', 'fireball'],
          ['cjab', 'heavy', 'upper'],
          ['heavy', 'spin'],
        ],
        [
          ['jab', 'jab', 'heavy', 'spin'],
          ['cjab', 'cjab', 'heavy', 'upper'],
          ['jab', 'heavy', 'fireball'],
        ],
      ];
      const pickCombo = () => {
        const set = COMBOS[Math.min(level, COMBOS.length - 1)];
        return [...set[Math.floor(rng() * set.length)]];
      };
      const aiCtrl = (f: Fighter, dt: number): Ctrl => {
        const c: Ctrl = { ...NO_CTRL };
        if (!fighting || f.st === 'ko' || f.st === 'win') return c;
        const L = level;
        const dx = me.x - f.x;
        const d = Math.abs(dx);
        const tw = Math.sign(dx) || f.face;
        const react = Math.max(0.06, 0.22 - L * 0.022);
        const blockP = Math.min(0.78, 0.16 + L * 0.085);
        const readP = Math.min(0.92, 0.45 + L * 0.065);
        const aaP = Math.min(0.75, 0.05 + L * 0.1);
        // sees your attack coming (after a human-ish reaction time)
        const pAtk = me.st === 'attack' && !!me.move && me.move !== 'throw' && me.move !== 'fireball';
        if (pAtk && !ai.sawAtk && me.t > react && d < 2.4) {
          ai.sawAtk = true;
          if (rng() < blockP) {
            const low = MV[me.move!].height === 'low';
            ai.guardLow = rng() < readP ? low : !low;
            ai.guardT = 0.42;
            ai.plan = [];
          }
        }
        if (!pAtk) ai.sawAtk = false;
        // sees your jump
        const pAir = me.y > 0.35 && me.st !== 'down' && me.st !== 'ko';
        if (pAir && !ai.sawJump) {
          ai.sawJump = true;
          if (d < 2.8 && Math.sign(me.vx) === -tw && rng() < aaP) {
            ai.plan = ['upper'];
            ai.guardT = 0;
          } else if (rng() < blockP) {
            ai.guardT = 0.7;
            ai.guardLow = false;
          }
        }
        if (!pAir) ai.sawJump = false;
        // fireballs coming at him
        const fb = balls.find((b) => b.alive && b.owner === me && Math.sign(f.x - b.x) === b.dir && Math.abs(f.x - b.x) < 2.8);
        if (fb && !ai.sawBall) {
          ai.sawBall = true;
          const r = rng();
          if (L >= 3 && r < 0.25) ai.plan = ['spin'];
          else if (r < 0.25 + L * 0.06) ai.plan = ['jumpin', 'jk'];
          else if (r < 0.65 + L * 0.04) {
            ai.guardT = 0.8;
            ai.guardLow = false;
          }
        }
        if (!fb) ai.sawBall = false;
        // punishes your whiffs
        if (me.st === 'attack' && me.move && !me.connected && me.t > MV[me.move].start + MV[me.move].active && d < 1.7 && ai.plan.length === 0 && rng() < Math.min(0.9, 0.1 + L * 0.13) * dt * 12) {
          ai.plan = pickCombo();
          ai.guardT = 0;
        }
        if (ai.guardT > 0) {
          ai.guardT -= dt;
          c.guard = true;
          c.y = ai.guardLow ? -1 : 0;
          c.x = -tw;
          return c;
        }
        ai.think -= dt;
        if (ai.think <= 0 && ai.plan.length === 0) {
          ai.think = Math.max(0.14, 0.46 - L * 0.04) * (0.7 + rng() * 0.6);
          const aggro = Math.min(0.88, 0.36 + L * 0.07);
          const zoneP = Math.min(0.45, 0.12 + L * 0.05);
          ai.moveX = 0;
          const r = rng();
          if (d > 3.0) {
            if (r < zoneP) ai.plan = ['fireball'];
            else if (L >= 2 && r < zoneP + 0.12) ai.plan = ['jumpin', 'jk'];
            else ai.moveX = rng() < aggro + 0.1 ? tw : 0;
          } else if (d > 1.6) {
            if (r < zoneP * 0.7) ai.plan = ['fireball'];
            else if (r < zoneP * 0.7 + 0.14 && d < 1.85) ai.plan = ['sweep'];
            else if (L >= 3 && r < zoneP * 0.7 + 0.24) ai.plan = ['spin'];
            else if (L >= 1 && r < zoneP * 0.7 + 0.32) ai.plan = ['jumpin', rng() < 0.5 ? 'jk' : 'jp'];
            else if (r < 0.9) ai.moveX = rng() < aggro ? tw : -tw;
          } else if (f.meter >= 100 && L >= 2 && rng() < 0.55) ai.plan = ['heavy', 'super'];
          else if (rng() < 0.12 + L * 0.03) ai.plan = ['throw'];
          else if (rng() < aggro) ai.plan = pickCombo();
          else if (rng() < 0.5) ai.moveX = -tw;
          else {
            ai.guardT = 0.35;
            ai.guardLow = rng() < 0.5;
          }
        }
        // carry out the plan, hit-confirming strings (it stops when a hit whiffs)
        if (ai.plan.length) {
          const a = ai.plan[0];
          if (a === 'jk' || a === 'jp') {
            if (f.st === 'air') {
              if (f.vy < 2 && d < 2.2) {
                c.k = a === 'jk';
                c.p = a === 'jp';
                ai.plan.shift();
              }
            } else if (neutral(f) && f.t > 0.05) ai.plan = []; // landed without it
          } else if (f.st === 'attack' && !f.connected && f.move && f.t > MV[f.move].start + MV[f.move].active) ai.plan = [];
          else if (neutral(f) || (f.st === 'attack' && f.connected && !!f.move && !!CHAIN[f.move]?.includes(a as Move))) {
            if (a === 'jumpin') {
              if (neutral(f)) {
                c.y = 1;
                c.x = tw;
                ai.plan.shift();
              }
            } else if (a === 'throw') {
              c.x = tw;
              if (d < MV.throw.range) {
                c.p = true;
                ai.plan.shift();
              } else if (rng() < dt * 1.5) ai.plan.shift();
            } else {
              if (a === 'jab') c.p = true;
              else if (a === 'cjab') {
                c.p = true;
                c.y = -1;
              } else if (a === 'heavy') c.k = true;
              else if (a === 'sweep') {
                c.k = true;
                c.y = -1;
              } else c.sp = a as Special;
              ai.plan.shift();
            }
          }
          return c;
        }
        c.x = ai.moveX;
        if (d < 1.05 && ai.moveX === tw) c.x = 0;
        return c;
      };

      // ================= your controls =================
      /** Was this stick motion done just now? Its last direction within 0.6 s, the whole motion within `span`. */
      const seen = (seq: number[], span: number) => {
        let k = seq.length - 1;
        let lastT = -1;
        for (let i = hist.length - 1; i >= 0 && k >= 0; i--) {
          const h = hist[i];
          if (lastT < 0) {
            if (clock - h.t > 0.6) return false;
          } else if (lastT - h.t > span) return false;
          if (h.n === seq[k]) {
            if (lastT < 0) lastT = h.t;
            k -= 1;
          }
        }
        return k < 0;
      };
      const myCtrl = (): Ctrl => {
        const inp = input.current;
        const x = THREE.MathUtils.clamp(inp.sx + (inp.kr ? 1 : 0) - (inp.kl ? 1 : 0), -1, 1);
        let y = THREE.MathUtils.clamp(inp.sy + (inp.ku ? 1 : 0) - (inp.kd ? 1 : 0), -1, 1);
        const guard = inp.block || inp.kblock;
        if (guard) y = Math.min(0, y);
        const c: Ctrl = { x, y, p: clock - inp.p < BUF, k: clock - inp.k < BUF, guard, sp: clock - inp.spT < BUF ? inp.sp : null, motion: false };
        // stick history → dashes and motion inputs. Direction changes are queued as they happen
        // (not sampled per frame), so quick motions register even when the frame rate dips.
        const face = facingTo(me, foe);
        const pushDir = (n: number, at: number) => {
          if (n === lastN) return;
          hist.push({ n, t: at });
          if (hist.length > 14) hist.shift();
          if ((n === 6 || n === 4) && hist.length >= 3) {
            const a = hist[hist.length - 3];
            const b = hist[hist.length - 2];
            if (a.n === n && b.n === 5 && at - a.t < 0.28 && neutral(me) && fighting) {
              me.st = 'dash';
              me.t = 0;
              me.dashDir = n === 6 ? face : -face;
              dust(me.x, 8);
              sound.playSwish();
            }
          }
          lastN = n;
        };
        for (const d of inp.dirs) pushDir(5 + d.x * face + d.y * 3, d.t);
        inp.dirs.length = 0;
        pushDir(5 + x * face + y * 3, clock);
        if (!c.sp && (c.p || c.k)) {
          let sp: Special | null = null;
          if (c.p && me.meter >= 100 && seen([2, 3, 6, 2, 3, 6], 1.0)) sp = 'super';
          else if (c.p && lastN !== 6 && seen([6, 2, 3], 0.6)) sp = 'upper'; // ends down-forward (so a fireball from walking forward isn't read as one)
          else if (c.p && seen([2, 3, 6], 0.6)) sp = 'fireball';
          else if (c.k && seen([2, 1, 4], 0.6)) sp = 'spin';
          if (sp && !(sp === 'fireball' && balls.some((b) => b.alive && b.owner === me))) {
            c.sp = sp;
            c.motion = true;
            c.p = false;
            c.k = false;
          }
        }
        return c;
      };
      const consumeInputs = () => {
        const inp = input.current;
        inp.p = -9;
        inp.k = -9;
        inp.spT = -9;
        inp.sp = null;
        hist.length = 0;
      };

      // ================= drawing =================
      const nearArm = (f: Fighter) => (f.face > 0 ? f.inst.leftArm : f.inst.rightArm);
      const farArm = (f: Fighter) => (f.face > 0 ? f.inst.rightArm : f.inst.leftArm);
      const nearLeg = (f: Fighter) => (f.face > 0 ? f.inst.leftLeg : f.inst.rightLeg);
      const farLeg = (f: Fighter) => (f.face > 0 ? f.inst.rightLeg : f.inst.leftLeg);
      const threatened = (f: Fighter) => Math.abs(other(f).x - f.x) < 3 || balls.some((b) => b.alive && b.owner !== f);
      const P: Pose = { ...POSE0 };
      const drawFighter = (f: Fighter, t: number, dt: number) => {
        const a = f.inst;
        a.updateAnimation(t, 'idle', dt);
        Object.assign(P, POSE0);
        const bounce = Math.sin(t * 6.5 + (f.me ? 0 : 1.7));
        P.drop = 0.03 + bounce * 0.03;
        P.na += bounce * 0.05;
        let rate = 16;
        let spin = 0;
        f.wind.visible = false;
        const m = f.move ? MV[f.move] : null;
        const prog = m ? THREE.MathUtils.clamp((f.t - m.start) / Math.max(0.01, m.active), 0, 1) : 0;
        const ext = m ? (f.t < m.start ? f.t / m.start : f.t < m.start + m.active + 0.06 ? 1 : Math.max(0, 1 - (f.t - m.start - m.active - 0.06) / Math.max(0.08, m.rec))) : 0;
        const crouchPose = () => {
          P.nl = -1.05;
          P.fl = 0.95;
          P.drop = 0.3;
          P.tor = 0.5;
          P.na = -1.5;
          P.fa = -1.2;
        };
        const guardPose = () => {
          P.na = -2.25;
          P.ni = 0.85;
          P.fa = -2.0;
          P.fi = 0.9;
          P.tor = 0.05;
          P.lean = 0.08;
        };
        switch (f.st) {
          case 'stand':
            if (f.guard && threatened(f)) guardPose();
            else if (f.guard || Math.abs(f.vx) > 0.1) {
              P.nl = -0.35 + Math.sin(t * 10) * 0.4;
              P.fl = 0.35 - Math.sin(t * 10) * 0.4;
            }
            break;
          case 'crouch':
            crouchPose();
            if (f.guard && threatened(f)) {
              P.na = -2.0;
              P.ni = 0.85;
              P.fa = -1.8;
              P.fi = 0.9;
            }
            break;
          case 'dash':
            P.tor = f.dashDir === f.face ? 0.55 : -0.3;
            P.nl = -0.9;
            P.fl = 0.7;
            break;
          case 'air':
            P.nl = -1.3;
            P.fl = -0.5;
            P.drop = -0.05;
            P.tor = 0.25;
            spin = f.vx !== 0 && f.t < 0.55 ? -f.t * 11.4 : 0; // a flip on forward/back jumps
            break;
          case 'hitstun': {
            const k = Math.min(1, Math.max(0, f.stun / 0.4));
            if (f.lowHit) {
              P.tor = 0.7 * k;
              P.nl = -0.6;
            } else {
              P.lean = 0.42 * k;
              P.tor = -0.35 * k;
            }
            P.na = -0.4;
            P.fa = -0.3;
            P.ni = 0.1;
            P.fi = 0.1;
            rate = 30;
            break;
          }
          case 'blockstun':
            if (f.crouchHold) crouchPose();
            guardPose();
            if (f.crouchHold) P.drop = 0.3;
            P.lean = 0.16;
            rate = 30;
            break;
          case 'down':
          case 'ko':
            P.lean = Math.min(1.5, 0.3 + f.t * 5);
            P.na = -2.8;
            P.fa = -2.6;
            P.ni = -0.4;
            P.fi = -0.4;
            P.nl = -0.3;
            P.fl = 0.1;
            P.tor = -0.2;
            rate = 10;
            break;
          case 'rise':
            P.lean = 1.5 * Math.max(0, 1 - f.t / 0.38);
            P.nl = -0.8;
            P.fl = 0.6;
            rate = 20;
            break;
          case 'thrown':
            P.lean = 1.2 + f.t * 5;
            P.na = -2.6;
            P.fa = -2.6;
            rate = 30;
            break;
          case 'throwing': {
            const p = Math.min(1, f.t / 0.6);
            P.na = -1.6 - p * 1.3;
            P.fa = -1.6 - p * 1.3;
            P.ni = 0.3;
            P.fi = 0.3;
            P.lean = -0.2 + p * 0.55;
            P.tor = -0.3 * p;
            rate = 26;
            break;
          }
          case 'rush': {
            const alt = Math.floor(f.t * 16) % 2 === 0;
            P.na = alt ? -1.65 : -0.7;
            P.fa = alt ? -0.7 : -1.65;
            P.ni = alt ? 0.15 : 0.5;
            P.fi = alt ? 0.5 : 0.15;
            P.tor = 0.45;
            P.nl = -0.5;
            P.fl = 0.5;
            rate = 40;
            if (Math.random() < 0.5) particles.emit(new THREE.Vector3(f.x + f.face * 0.75, 1.45, 0.3), 0xc4b5fd, { count: 2, speed: 3, life: 0.2, gravity: 0 });
            break;
          }
          case 'rushed':
            P.lean = 0.3 + Math.sin(f.t * 40) * 0.1;
            P.tor = -0.3;
            P.na = -0.3;
            P.fa = -0.3;
            rate = 40;
            break;
          case 'win': {
            const pump = Math.sin(f.t * 8) > 0;
            P.na = pump ? -3.05 : -2.6;
            P.ni = 0.1;
            P.fa = -0.5;
            P.tor = -0.1;
            break;
          }
          case 'attack':
            rate = 34;
            switch (f.move) {
              case 'jab':
                P.na = -1.0 - ext * 0.65;
                P.ni = 0.6 - ext * 0.5;
                P.tor = 0.12 + ext * 0.22;
                P.fa = -1.1;
                break;
              case 'cjab':
                crouchPose();
                P.na = -1.5 - ext * 0.12;
                P.ni = 0.1;
                break;
              case 'heavy':
                P.nl = -0.35 - ext * 1.3;
                P.fl = 0.35 + ext * 0.15;
                P.lean = ext * 0.32;
                P.tor = -0.1;
                P.na = -0.7;
                P.fa = -0.5;
                P.ni = -0.25;
                P.fi = -0.25;
                spin = -ext * 0.5;
                break;
              case 'sweep':
                crouchPose();
                P.drop = 0.42;
                P.nl = -1.05 - ext * 0.45;
                P.tor = 0.6;
                spin = -ext * 0.9;
                break;
              case 'jp':
                P.na = -1.25 - ext * 0.15;
                P.ni = 0.1;
                P.nl = -1.3;
                P.fl = -0.4;
                P.tor = 0.35;
                break;
              case 'jk':
                P.nl = -1.25;
                P.fl = -0.35;
                P.lean = ext * 0.35;
                P.na = -0.6;
                P.fa = -0.5;
                break;
              case 'fireball': {
                const charge = f.t < MV.fireball.start;
                P.na = charge ? -0.35 : -1.62;
                P.fa = P.na;
                P.ni = charge ? 0.7 : 0.28;
                P.fi = P.ni;
                P.tor = charge ? -0.15 : 0.32;
                P.nl = -0.6;
                P.fl = 0.6;
                P.drop = 0.1;
                if (charge && Math.random() < 0.7) particles.emit(new THREE.Vector3(f.x - f.face * 0.2, 1.1, 0.4), f.me ? 0x7dd3fc : 0xfdba74, { count: 1, speed: 0.6, life: 0.25, gravity: -2 });
                break;
              }
              case 'upper':
                if (!f.launched) {
                  crouchPose();
                  P.drop = 0.25;
                } else {
                  P.na = -3.05;
                  P.ni = 0.05;
                  P.fa = -0.5;
                  P.nl = -0.9;
                  P.fl = 0.25;
                  P.tor = -0.1;
                  spin = f.vy > 0 ? f.t * 14 : 0;
                  if (f.vy > 0 && Math.random() < 0.9) particles.emit(new THREE.Vector3(f.x + f.face * 0.25, f.y + 2.2, 0.3), 0xfb923c, { count: 2, speed: 1.2, life: 0.3, gravity: -3 });
                }
                break;
              case 'spin':
                if (f.t >= MV.spin.start && f.t <= MV.spin.start + MV.spin.active) {
                  f.spinA += dt * 20;
                  spin = f.spinA;
                  f.wind.visible = true;
                  f.wind.rotation.z = f.spinA * 0.7;
                  f.wind.scale.setScalar(1 + Math.sin(t * 30) * 0.08);
                }
                P.nl = -1.57;
                P.fl = 0.15;
                P.na = -1.2;
                P.fa = -1.2;
                P.ni = -1.1;
                P.fi = -1.1;
                P.drop = -0.05;
                break;
              case 'throw':
                P.na = -1.55;
                P.fa = -1.55;
                P.ni = 0.35;
                P.fi = 0.35;
                P.tor = 0.25;
                break;
              case 'super':
                P.tor = 0.55;
                P.na = -1.7;
                P.fa = -0.8;
                P.nl = -0.8;
                P.fl = 0.8;
                break;
            }
            // fist / foot streaks during the active frames
            if ((f.move === 'jab' || f.move === 'heavy' || f.move === 'jk' || f.move === 'jp' || f.move === 'sweep') && prog > 0 && prog < 1 && Math.random() < 0.85) {
              const lim = f.move === 'heavy' || f.move === 'jk' || f.move === 'sweep' ? nearLeg(f) : nearArm(f);
              lim.localToWorld(tmpV.set(0, -0.6, 0));
              particles.emit(tmpV.clone(), 0xfffbeb, { count: 1, speed: 0.3, life: 0.14, gravity: 0, size: 0.6 });
            }
            break;
        }
        // ease into the pose
        const k = 1 - Math.exp(-dt * rate);
        const cur = f.pose;
        (Object.keys(cur) as (keyof Pose)[]).forEach((key) => (cur[key] += (P[key] - cur[key]) * k));
        const na = nearArm(f);
        const side = na === a.leftArm ? 1 : -1; // arms swing inward with opposite z on each side
        na.rotation.set(cur.na, 0, cur.ni * side);
        farArm(f).rotation.set(cur.fa, 0, -cur.fi * side);
        nearLeg(f).rotation.set(cur.nl, 0, 0);
        farLeg(f).rotation.set(cur.fl, 0, 0);
        a.torso.rotation.x = cur.tor;
        a.group.position.y = -cur.drop * SCALE;
        const h = f.holder;
        h.position.set(f.x, f.y, 0);
        const baseY = f.face > 0 ? Math.PI / 2 - 0.3 : -Math.PI / 2 + 0.3;
        if (spin && f.st !== 'air') h.rotation.y = baseY + spin * f.face;
        else {
          let dy = baseY - h.rotation.y;
          dy = Math.atan2(Math.sin(dy), Math.cos(dy));
          h.rotation.y += dy * Math.min(1, dt * 18);
          if (f.move !== 'spin') f.spinA = 0;
        }
        // lean back about the feet; jump flips roll the body
        const wantZ = f.face * cur.lean + (f.st === 'air' ? spin * Math.sign(f.vx || 1) : 0);
        h.rotation.z = f.st === 'air' && spin ? wantZ : h.rotation.z + (wantZ - h.rotation.z) * Math.min(1, dt * rate);
        if ((f.st === 'hitstun' || f.st === 'rushed') && hitStop > 0) h.position.x += (Math.random() - 0.5) * 0.08;
        a.group.visible = !(f.invul > 0 && f.st === 'rise' && Math.floor(t * 20) % 2 === 1);
        if (f.aura.visible) {
          (f.aura.material as THREE.SpriteMaterial).opacity = 0.55 + Math.sin(t * 30) * 0.2;
          f.aura.scale.set(3.2 + Math.sin(t * 12) * 0.2, 3.6, 1);
        }
      };

      // ================= start / keyboard =================
      const reset = () => {
        rng = mulberry32(seedRef.current ?? randomSeed());
        book = new ScoreBook();
        level = 0;
        me.meter = 0;
        // test builds only: start with a full super meter (lets the e2e/screenshot scripts check the super)
        if (process.env.NEXT_PUBLIC_RA_TEST_AUTH === '1') {
          try {
            if (localStorage.getItem('ra.clash.fullMeter')) me.meter = 100;
          } catch {}
        }
        particles.clear();
        Object.assign(input.current, { sx: 0, sy: 0, kl: false, kr: false, ku: false, kd: false, block: false, kblock: false, p: -9, k: -9, sp: null, spT: -9, dirs: [] });
        pushHud({ ...INITIAL_HUD }, true);
        beginMatch();
      };
      api.current.start = () => {
        reset();
        playing = true;
        sound.startMusic(0.24);
      };

      const keyHold: Record<string, 'kl' | 'kr' | 'ku' | 'kd' | 'kblock'> = { a: 'kl', arrowleft: 'kl', d: 'kr', arrowright: 'kr', w: 'ku', arrowup: 'ku', s: 'kd', arrowdown: 'kd', l: 'kblock' };
      const keyPress: Record<string, 'p' | 'k' | Special> = { j: 'p', k: 'k', u: 'fireball', i: 'upper', o: 'spin', ' ': 'super' };
      const onKey = (down: boolean) => (e: KeyboardEvent) => {
        const k = e.key.toLowerCase();
        const h = keyHold[k];
        const p = keyPress[k];
        if (!h && !p) return;
        e.preventDefault();
        const inp = input.current;
        if (h) {
          inp[h] = down;
          inp.dirs.push({ x: (inp.kr ? 1 : 0) - (inp.kl ? 1 : 0), y: (inp.ku ? 1 : 0) - (inp.kd ? 1 : 0), t: clock });
        }
        else if (down && !e.repeat) {
          if (p === 'p' || p === 'k') inp[p] = clock;
          else {
            inp.sp = p;
            inp.spT = clock;
          }
        }
      };
      const kd = onKey(true);
      const ku = onKey(false);
      window.addEventListener('keydown', kd);
      window.addEventListener('keyup', ku);

      placeFighters();

      // ================= the loop =================
      engine.addUpdate((rawDt, t) => {
        const real = Math.min(rawDt, 1 / 30);
        // hit-stop freezes the fight for a few frames; K.O.s and super finishes go slow-mo
        if (slowT > 0) {
          slowT -= real;
          if (slowT <= 0) timeScale = 1;
        }
        let dt = real * timeScale;
        if (hitStop > 0) {
          hitStop -= real;
          dt = 0;
        }
        if (freeze > 0) {
          freeze -= real;
          dt = 0;
          if (freeze <= 0) freezeBy = null;
        }
        clock += real;
        input.current.clock = clock;
        if (between > 0) {
          between -= real;
          if (between <= 0 && afterBetween) {
            const fn = afterBetween;
            afterBetween = null;
            fn();
          }
        }

        if (dt > 0) {
          const mine = fighting ? myCtrl() : NO_CTRL;
          const theirs = aiCtrl(foe, dt);
          step(me, mine, dt);
          if (me.justStarted) consumeInputs();
          step(foe, theirs, dt);
          keepApart(me, foe);

          for (const b of balls) {
            if (!b.alive) continue;
            b.x += b.dir * 6.6 * dt;
            const tgt = other(b.owner);
            const clash = balls.find((o2) => o2 !== b && o2.alive && o2.owner !== b.owner && Math.abs(o2.x - b.x) < 0.45);
            if (clash) {
              spark(b.x, b.y, 0xffffff, 30, 5);
              ring(b.x, b.y, 0xffffff, 7);
              impact(b.x, b.y, 0xffffff, 1);
              sound.playExplosion(false);
              killBall(b);
              killBall(clash);
              continue;
            }
            if (Math.abs(b.x - tgt.x) < 0.5 && tgt.y < 0.75 && hittable(tgt)) {
              killBall(b);
              land(b.owner, tgt, 'fireball', { special: true });
              sound.playExplosion(false);
              continue;
            }
            if (Math.abs(b.x) > HALF + 2.5) killBall(b);
          }
          for (let i = balls.length - 1; i >= 0; i--) if (!balls[i].alive) balls.splice(i, 1);

          if (fighting && playing) {
            roundT -= dt;
            if (roundT <= 0) {
              roundT = 0;
              sound.playBuzzer();
              roundOver(Math.round(me.hp) > Math.round(foe.hp) ? 'me' : Math.round(me.hp) < Math.round(foe.hp) ? 'foe' : null, false);
            }
          }
        }

        for (const b of balls) {
          b.core.position.set(b.x, b.y + Math.sin(t * 22) * 0.03, 0);
          b.core.scale.setScalar(1 + Math.sin(t * 34) * 0.12);
          b.glow.position.copy(b.core.position);
          b.glow.scale.setScalar(1.3 + Math.sin(t * 20) * 0.15);
          b.light.position.copy(b.core.position);
          b.light.intensity = 6;
          if (dt > 0 && Math.random() < 0.8) particles.emit(b.core.position.clone(), b.owner.me ? 0x7dd3fc : 0xfdba74, { count: 2, speed: 0.7, life: 0.3, gravity: 0 });
        }
        for (const r of rings) {
          if (!r.m.visible) continue;
          r.t += real * 4;
          r.m.scale.setScalar(0.4 + r.t * r.grow * 0.5);
          r.mat.opacity = Math.max(0, 1 - r.t);
          if (r.t >= 1) r.m.visible = false;
        }
        impactLight.intensity *= Math.pow(0.0005, real);

        const poseDt = dt > 0 ? dt : real * 0.12;
        drawFighter(me, t, poseDt);
        drawFighter(foe, t, poseDt);

        // a super darkens the street
        dim += ((freeze > 0 || me.st === 'rush' || foe.st === 'rush' ? 1 : 0) - dim) * Math.min(1, real * 8);
        const lit = 1 - dim * 0.75;
        hemi.intensity = stageLook.hemi * lit;
        key.intensity = 1.6 * (1 - dim * 0.5);
        pink.intensity = (stageLook.lamp + Math.sin(t * 3) * 3) * lit;
        cyan.intensity = (stageLook.lamp + Math.cos(t * 2.6) * 3) * lit;
        if (tiebreak) {
          stepLeaves(real, t);
          turkeyNecks.forEach((n, i) => (n.rotation.x = Math.max(0, Math.sin(t * (i ? 2.2 : 3.1) + i)) * 0.6));
        }
        bMat.emissiveIntensity = 0.22 * lit;
        signMat.opacity = lit;

        cheer = Math.max(0, cheer - real);
        crowd.forEach((c, i) => (c.position.y = 0.18 + Math.max(0, Math.sin(t * (cheer > 0 ? 14 : 2.5) + i * 1.3)) * (cheer > 0 ? 0.25 : 0.03)));

        // camera: the middle of the fight, pushed in for supers and K.O.s
        focusT = Math.max(0, focusT - real);
        if (focusT <= 0) focus = null;
        const fo = freezeBy ?? focus;
        const mid = fo ? fo.x : THREE.MathUtils.clamp((me.x + foe.x) / 2, -HALF + 1.5, HALF - 1.5);
        const off = feel.update(real, t, 0);
        const kk = Math.min(1, real * (fo ? 7 : 5));
        camera.position.x += (mid - camera.position.x) * kk;
        camera.position.z += ((fo ? 4.3 : 6) - camera.position.z) * kk;
        camera.position.y += ((fo ? 1.5 : 1.6) + off.y - camera.position.y) * kk;
        camera.lookAt(camera.position.x + off.x, 1.2, 0);

        // health "damage trail" drains after a beat
        for (const f of [me, foe]) {
          f.trailT -= real;
          if (f.trailT <= 0) f.trail += (f.hp - f.trail) * Math.min(1, real * 3);
          if (f.trail < f.hp) f.trail = f.hp;
        }
        pushHud({
          php: Math.round(me.hp),
          ptr: Math.round(me.trail),
          ohp: Math.round(foe.hp),
          otr: Math.round(foe.trail),
          pm: Math.round(me.meter),
          om: Math.round(foe.meter),
          time: Math.ceil(roundT),
          combo: foe.comboBy === me ? foe.combo : 0,
          ocombo: me.comboBy === foe ? me.combo : 0,
        });
      });

      return () => {
        window.removeEventListener('keydown', kd);
        window.removeEventListener('keyup', ku);
        api.current = { start: () => {} };
      };
    },
    [stableAvatar],
  );

  // ---------------- touch controls
  const press = useCallback((k: 'p' | 'k' | Special) => {
    const inp = input.current;
    if (k === 'p' || k === 'k') inp[k] = inp.clock;
    else {
      inp.sp = k;
      inp.spT = inp.clock;
    }
    haptic('tap');
  }, []);
  const setBlock = useCallback((v: boolean) => {
    input.current.block = v;
    if (v) haptic('tap');
  }, []);
  const setStick = useCallback((x: number, y: number) => {
    const inp = input.current;
    inp.sx = x;
    inp.sy = y;
    inp.dirs.push({ x, y, t: inp.clock });
    if (inp.dirs.length > 16) inp.dirs.shift();
  }, []);

  const btn = 'select-none touch-none rounded-full font-black text-white shadow-lg active:scale-90 transition-transform backdrop-blur border border-white/20 flex items-center justify-center leading-none';
  const superReady = hud.pm >= 100;

  return (
    <GameShell
      title="STREET CLASH"
      accent="#f43f5e"
      hostRef={hostRef}
      popupsRef={popups}
      phase={phase}
      onStart={startGame}
      score={hud.score}
      chips={
        <span className="px-2 py-0.5 rounded-full bg-black/50 text-pink-200 text-[11px] font-black whitespace-nowrap" data-testid="clash-fight">
          FIGHT {hud.foe}/{LADDER} · {hud.tb ? '🦃 TIEBREAKER' : `ROUND ${hud.round}`}
        </span>
      }
      rival={rival}
      match={match}
      onExit={onExit}
      surface={surface}
      hint="Hold AWAY to block · ↓↘→ + PUNCH = fireball"
      guide={{
        goal: 'Beat 8 street fighters, best of 3 rounds each. Block, combo, cancel into specials and finish with a super.',
        controls: [
          { gesture: 'drag', label: 'Stick: move · jump · crouch' },
          { gesture: 'tap', label: 'Punch · Kick · Specials' },
          { gesture: 'swipe-x', label: 'Hold away = block' },
        ],
        points: [
          { label: 'Hit', value: '1' },
          { label: 'Special move hit', value: '+2', tone: 'gold' },
          { label: 'Special by stick motion', value: '+1', tone: 'bonus' },
          { label: 'Combo of N hits (3+)', value: '+N−2', tone: 'fire' },
          { label: 'Super', value: '+5', tone: 'jackpot' },
          { label: 'K.O. round · perfect', value: '+5 · +3', tone: 'gold' },
          { label: 'Tiebreaker won', value: '+3', tone: 'bonus' },
          { label: 'Champion', value: '+20', tone: 'jackpot' },
        ],
        ends: 'First to 2 round wins. Level after 2 → Thanksgiving tiebreaker. Lose a match and the run is over',
      }}
      tutorial={[
        { icon: <Hand className="w-6 h-6" />, label: 'Jab → kick → cancel' },
        { icon: <Flame className="w-6 h-6" />, label: '↓↘→ + P' },
        { icon: <Swords className="w-6 h-6" />, label: 'Hold away = block' },
        { icon: <Zap className="w-6 h-6" />, label: 'Full meter: SUPER' },
      ]}
      scoring="A classic arcade street fight with your own avatar. Stick: walk, jump (↖↑↗), crouch, tap →→ / ←← to dash, and HOLD AWAY from him to block — crouch-block his sweeps, stand-block his jump-ins (the BLOCK button blocks too). PUNCH jabs (crouching: low jab); right next to him + toward + PUNCH throws him, which beats blocking. KICK is a roundhouse (crouching: a SWEEP that knocks down; in the air: a jump kick). Specials by button or by stick motion (motions score +1): FIREBALL ↓↘→+P, UPPERCUT →↓↘+P (invincible start, great against jumps), WHIRLWIND ↓↙←+K (3 hits, sails over fireballs). A move that connects can cancel into the next: jab, jab, roundhouse, fireball. Hit him while he's starting a move for a COUNTER. Your meter fills as you fight; when full, SUPER unleashes a rushing 7-hit combo. 35 s rounds, first to 2 round wins; if it's level after two rounds the deciding TIEBREAKER is fought on a special Thanksgiving harvest stage (+3 for winning it). 8 fighters. Hit 1 · special +2 · motion +1 · N-hit combo +(N−2) · super +5 · K.O. round +5 · perfect +3 · champion +20. Keyboard: WASD, J punch, K kick, L block, U/I/O specials, Space super. Same ladder for every player."
    >
      {phase !== 'ready' && (
        <>
          {/* fighting HUD: health with a damage trail, round wins, timer, super meters, combo counters */}
          <div className={`absolute inset-x-0 z-20 pointer-events-none px-2 ${rival ? 'top-[132px]' : 'top-[96px]'}`} data-testid="clash-hud">
            <div className="flex items-center gap-1.5">
              <Bar hp={hud.php} trail={hud.ptr} side="left" />
              <div className="w-10 h-9 shrink-0 rounded-md bg-black/60 border border-white/15 flex items-center justify-center text-lg font-black tabular-nums text-white" data-testid="clash-time">
                {hud.time}
              </div>
              <Bar hp={hud.ohp} trail={hud.otr} side="right" />
            </div>
            <div className="mt-1 flex items-center justify-between text-[10px] font-black tracking-wider">
              <span className="flex items-center gap-1 text-emerald-200">
                YOU <Pips n={hud.pw} />
              </span>
              <span className="flex items-center gap-1 text-rose-200">
                <Pips n={hud.ow} /> {hud.name}
              </span>
            </div>
            <div className="mt-1 flex justify-between">
              <Meter v={hud.pm} side="left" />
              <Meter v={hud.om} side="right" />
            </div>
            {hud.combo >= 2 && (
              <div className="absolute left-3 top-[78px] italic font-black text-amber-300 drop-shadow-[0_2px_0_rgba(0,0,0,0.7)]" data-testid="clash-combo">
                <span className="text-4xl">{hud.combo}</span> <span className="text-sm">HITS</span>
              </div>
            )}
            {hud.ocombo >= 2 && (
              <div className="absolute right-3 top-[78px] italic font-black text-rose-300 drop-shadow-[0_2px_0_rgba(0,0,0,0.7)]">
                <span className="text-4xl">{hud.ocombo}</span> <span className="text-sm">HITS</span>
              </div>
            )}
          </div>

          {phase === 'playing' && (
            <div className="absolute inset-x-0 bottom-0 z-30 pointer-events-none pb-[max(env(safe-area-inset-bottom),12px)] px-2 flex items-end justify-between">
              <Stick onChange={setStick} />
              <div className="pointer-events-auto relative grid grid-cols-3 gap-1.5">
                {superReady && (
                  <Pad
                    aria-label="Super"
                    data-testid="clash-super"
                    className={`${btn} absolute -top-14 right-0 w-full h-11 rounded-2xl bg-gradient-to-r from-violet-500 to-fuchsia-500 text-sm animate-pulse shadow-[0_0_20px_#a78bfa]`}
                    onDown={() => press('super')}
                    onUp={noop}
                  >
                    ⚡ SUPER
                  </Pad>
                )}
                <Pad aria-label="Fireball" data-testid="clash-special" className={`${btn} w-[58px] h-[58px] bg-sky-500/70 text-[10px] flex-col gap-0.5`} onDown={() => press('fireball')} onUp={noop}>
                  <span className="text-base">🔥</span>FIRE
                </Pad>
                <Pad aria-label="Uppercut" data-testid="clash-upper" className={`${btn} w-[58px] h-[58px] bg-orange-500/75 text-[10px] flex-col gap-0.5`} onDown={() => press('upper')} onUp={noop}>
                  <span className="text-base">⤴</span>UPPER
                </Pad>
                <Pad aria-label="Whirlwind kick" data-testid="clash-spin" className={`${btn} w-[58px] h-[58px] bg-teal-500/70 text-[10px] flex-col gap-0.5`} onDown={() => press('spin')} onUp={noop}>
                  <span className="text-base">🌀</span>SPIN
                </Pad>
                <Pad aria-label="Block" data-testid="clash-block" className={`${btn} w-[58px] h-[58px] bg-indigo-500/60 text-[10px]`} onDown={() => setBlock(true)} onUp={() => setBlock(false)}>
                  BLOCK
                </Pad>
                <Pad aria-label="Kick" data-testid="clash-kick" className={`${btn} w-[58px] h-[58px] bg-blue-600/80 text-xs`} onDown={() => press('k')} onUp={noop}>
                  KICK
                </Pad>
                <Pad aria-label="Punch" data-testid="clash-punch" className={`${btn} w-[58px] h-[58px] bg-rose-500/85 text-xs`} onDown={() => press('p')} onUp={noop}>
                  PUNCH
                </Pad>
              </div>
            </div>
          )}
        </>
      )}
    </GameShell>
  );
}

const noop = () => {};

function Bar({ hp, trail, side }: { hp: number; trail: number; side: 'left' | 'right' }) {
  const anchor = side === 'left' ? 'right-0' : 'left-0';
  const low = hp <= 25;
  return (
    <div className="relative flex-1 h-4 rounded-sm bg-black/60 border border-white/25 overflow-hidden -skew-x-12" data-testid={`clash-hp-${side}`}>
      <div className={`absolute inset-y-0 ${anchor} bg-red-500/90`} style={{ width: `${trail}%` }} />
      <div className={`absolute inset-y-0 ${anchor} ${low ? 'bg-gradient-to-b from-orange-300 to-orange-500 animate-pulse' : 'bg-gradient-to-b from-yellow-200 to-amber-400'}`} style={{ width: `${hp}%` }} />
    </div>
  );
}
function Meter({ v, side }: { v: number; side: 'left' | 'right' }) {
  const full = v >= 100;
  return (
    <div className="relative w-[38%] h-1.5 rounded-full bg-black/60 border border-white/15 overflow-hidden">
      <div className={`absolute inset-y-0 ${side === 'left' ? 'left-0' : 'right-0'} ${full ? 'bg-gradient-to-r from-violet-400 to-fuchsia-400 animate-pulse' : 'bg-sky-400'}`} style={{ width: `${v}%` }} />
    </div>
  );
}
function Pips({ n }: { n: number }) {
  return (
    <span className="flex gap-0.5">
      {[0, 1].map((i) => (
        <span key={i} className={`w-2 h-2 rounded-full border border-white/40 ${i < n ? 'bg-amber-300 shadow-[0_0_6px_#fcd34d]' : 'bg-black/40'}`} />
      ))}
    </span>
  );
}

const DIRS: [number, number][] = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];
/** Virtual stick: 8 directions with a dead zone, for walking, jumping, crouching and motion inputs. */
function Stick({ onChange }: { onChange: (x: number, y: number) => void }) {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const center = useRef({ x: 0, y: 0 });
  const last = useRef('0,0');
  const R = 44;
  const update = (cx: number, cy: number) => {
    let dx = cx - center.current.x;
    let dy = cy - center.current.y;
    const len = Math.hypot(dx, dy);
    if (len > R) {
      dx = (dx / len) * R;
      dy = (dy / len) * R;
    }
    setKnob({ x: dx, y: dy });
    let x = 0;
    let y = 0;
    if (len > 16) [x, y] = DIRS[((Math.round(Math.atan2(-dy, dx) / (Math.PI / 4)) % 8) + 8) % 8];
    const k = `${x},${y}`;
    if (k !== last.current) {
      last.current = k;
      onChange(x, y);
    }
  };
  const end = () => {
    setKnob({ x: 0, y: 0 });
    last.current = '0,0';
    onChange(0, 0);
  };
  return (
    <div
      className="pointer-events-auto relative w-[132px] h-[132px] rounded-full bg-white/10 border border-white/20 backdrop-blur touch-none select-none"
      data-testid="clash-stick"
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
      {['▲', '▶', '▼', '◀'].map((s, i) => (
        <span key={s} className="absolute text-[10px] text-white/40" style={{ left: 61 + [0, 50, 0, -50][i], top: 59 + [-50, 0, 50, 0][i] }}>
          {s}
        </span>
      ))}
      <div className="absolute w-14 h-14 rounded-full bg-white/35 border border-white/50 shadow-lg" style={{ left: 38 + knob.x, top: 38 + knob.y }} />
    </div>
  );
}

/** A touch button that reports press and release (held buttons keep the pointer while the finger slides). */
function Pad({ onDown, onUp, children, ...rest }: { onDown: () => void; onUp: () => void; children: React.ReactNode } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onPointerDown' | 'onPointerUp'>) {
  return (
    <button
      {...rest}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        try {
          e.currentTarget.setPointerCapture?.(e.pointerId);
        } catch {}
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
