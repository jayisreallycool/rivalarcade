'use client';

import React, { useCallback, useRef, useState } from 'react';
import * as THREE from 'three';
import { sound } from '@/lib/sound';
import { haptic } from '@/lib/haptics';
import { CameraFeel, ParticleBursts, useGameEngine, useLatest, useStructuralMemo, useThrottledHud } from '@/lib/engine';
import { create3DAvatar } from '@/lib/avatar-3d-model';
import { GameProps } from '@/lib/game-types';
import { mulberry32, randomSeed } from '@/lib/rng';
import { award, popStyle, ScoreBook } from '@/lib/scoring';
import { Anchor, Body, FIRST_ANCHOR, MAX_FLOW, PACE, ROPE, Rope, STAGES, WATER_Y, anchorPos, fireEscape, fireStep, grab, grabbable, launch, launchQuality, newFire, overTheTop, nextAnchor, padBounce, releaseAny, ropeAngle, stageAt, step } from '@/lib/grapple-physics';
import GameShell, { PopupApi, useSwipe } from './GameShell';
import { Crosshair, Hand, Flame } from 'lucide-react';

/**
 * CANOPY SWING — a fast physics swinging game through a jungle canopy above a river, left to right.
 * You carry a HOOK GUN: hold anywhere and it fires a hook on a rope at the tip of the nearest vine
 * in reach (its target lights up); keep holding to swing on it, LET GO to fly off with exactly the
 * speed you had. Real pendulum physics, so a well-timed release on the upswing can carry you over
 * two, three or more vines. Dawdle and a FIRE WALL sweeps in from the left — catch a new vine
 * before it reaches you and it dies back; let it touch you and the run is over.
 * No obstacles — just vines at all different heights, each with a shiny gem at its tip.
 * Lily pads on the water bounce you back up; berries are a bonus.
 * Score: the distance you travel (1 point per 2 m), counting up as you go, +3 per berry, +2 for
 * every vine you fly right over, +1 for a PERFECT LAUNCH.
 * Momentum is the skill: let go in the LAUNCH window on the upswing and you're fired off the vine
 * with extra speed; chain fast catches to build FLOW (up to 5), which makes every launch stronger.
 * Hang around or stall and your flow is gone. Stages: SLOW → MIDDLE → FINAL → CRAZY.
 * Feel: floaty air (lighter gravity in flight, a gentle forward glide), a long hook, backswings
 * that fade so the run keeps flowing right, catches that always carry you forward, a swing fast
 * enough to loop lets go by itself at the top, and falling with nothing ahead the hook can still
 * catch the vine behind you.
 */

/** A small, nimble swinger: the avatar is drawn at this scale so the jungle reads big around you. */
const AV_SCALE = 0.62;
/** Height of the canopy every vine hangs from. */
const CANOPY_Y = 17.2;
const HAND_UP = 1.87 * AV_SCALE;
/** Distance score: 1 point per this many metres travelled. */
const M_PER_POINT = 2;
const BERRY_POINTS = 3;
const SKIP_POINTS = 2;
/** Seconds (game time) on one vine before your flow is lost. */
const FLOW_HANG = 1.8;
const VIEW_W = 12.5;
const VIEW_H = 11;
const FOV = 42;
const AHEAD = 6;
const BEHIND = 3;

type Phase = 'ready' | 'playing' | 'over';

function barkTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#4a3222';
  g.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 70; i++) {
    g.strokeStyle = i % 3 ? 'rgba(25,14,8,0.55)' : 'rgba(120,90,60,0.35)';
    g.lineWidth = 1 + Math.random() * 3;
    const x = Math.random() * 128;
    g.beginPath();
    g.moveTo(x, 0);
    for (let y = 0; y <= 256; y += 32) g.lineTo(x + Math.sin(y * 0.05 + i) * 6, y);
    g.stroke();
  }
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(${60 + Math.random() * 40},${110 + Math.random() * 50},40,0.35)`;
    g.beginPath();
    g.ellipse(Math.random() * 128, Math.random() * 256, 4 + Math.random() * 10, 2 + Math.random() * 6, 0, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function waterTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, '#0e5a5a');
  grd.addColorStop(1, '#0b4a4f');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 160; i++) {
    g.strokeStyle = `rgba(190,255,240,${0.05 + Math.random() * 0.18})`;
    g.lineWidth = 1 + Math.random() * 2;
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + 10, y - 3, x + 24 + Math.random() * 30, y);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(6, 30);
  return t;
}

/** The fire wall: opaque embers on the left fading to licking flames at the leading (right) edge. */
function fireTexture() {
  const W = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = 512;
  const g = c.getContext('2d')!;
  const grd = g.createLinearGradient(0, 0, W, 0);
  grd.addColorStop(0, 'rgba(60,3,0,0.95)');
  grd.addColorStop(0.7, 'rgba(150,18,0,0.95)');
  grd.addColorStop(0.86, 'rgba(225,45,0,0.97)');
  grd.addColorStop(0.94, 'rgba(255,105,10,0.97)');
  grd.addColorStop(0.975, 'rgba(255,175,60,0.9)');
  grd.addColorStop(1, 'rgba(255,220,140,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, W, 512);
  // flame tongues licking forward at the front
  for (let k = 0; k < 30; k++) {
    const y = (k / 30) * 512 + Math.random() * 8;
    const len = 18 + Math.random() * 30;
    const x0 = W * 0.93;
    const fl = g.createLinearGradient(x0, 0, x0 + len, 0);
    fl.addColorStop(0, 'rgba(255,150,40,0.95)');
    fl.addColorStop(1, 'rgba(255,200,90,0)');
    g.fillStyle = fl;
    g.beginPath();
    g.moveTo(x0, y - 9);
    g.quadraticCurveTo(x0 + len * 0.6, y - 7, x0 + len, y + 1);
    g.quadraticCurveTo(x0 + len * 0.5, y + 8, x0, y + 10);
    g.fill();
  }
  // darker smoke swirls in the body
  for (let k = 0; k < 40; k++) {
    g.fillStyle = `rgba(40,0,0,${0.15 + Math.random() * 0.2})`;
    g.beginPath();
    g.ellipse(Math.random() * W * 0.7, Math.random() * 512, 20 + Math.random() * 40, 8 + Math.random() * 20, Math.random(), 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, 2);
  return t;
}

const UP = new THREE.Vector3(0, 1, 0);
/** Stretch a unit-height, centred cylinder between two world points. */
function span(mesh: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3) {
  const d = b.clone().sub(a);
  const len = d.length();
  mesh.position.copy(a).addScaledVector(d, 0.5);
  mesh.scale.set(1, Math.max(0.001, len), 1);
  if (len > 1e-4) mesh.quaternion.setFromUnitVectors(UP, d.divideScalar(len));
}



const BEST_KEY = 'ra_best_canopy';
const readBest = () => {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0;
  } catch {
    return 0;
  }
};
const saveBest = (v: number) => {
  try {
    localStorage.setItem(BEST_KEY, String(v));
  } catch {
    /* private mode: best just isn't kept */
  }
};

export default function CanopySwing3DGame({ avatar, onFinish, seed, rival, match, onExit }: GameProps) {
  const stableAvatar = useStructuralMemo(avatar);
  const onFinishRef = useLatest(onFinish);
  const seedRef = useLatest(seed);
  const popups = useRef<PopupApi | null>(null);
  const [phase, setPhase] = useState<Phase>('ready');
  const [hud, pushHud] = useThrottledHud({ score: 0, stage: 0, streak: 0, best: 0, fire: 0, flow: 0, launch: 0, skip: 0 });
  const api = useRef({ press: () => {}, lift: () => {}, start: () => {} });

  const startGame = useCallback(() => {
    api.current.start();
    setPhase('playing');
  }, []);

  // Touch and hold anywhere = hold on; let go = let go.
  const surface = useSwipe({
    onDrag: (_s, ph) => {
      if (ph === 'start') api.current.press();
      else if (ph === 'end') api.current.lift();
    },
    onCancel: () => api.current.lift(),
  });

  const { hostRef } = useGameEngine(
    {
      background: 0x5f9a7c,
      fog: { color: 0x5f9a7c, density: 0.014 },
      camera: { fov: FOV, near: 0.5, far: 240, position: [30, 8, 0], lookAt: [0, 7, 0] },
      exposure: 1.2,
      bloom: { strength: 0.45, radius: 0.4, threshold: 0.9 },
      environment: 0.45,
      studio: { top: 0x3b6b4a, left: 0xffd27a, right: 0x46b38a },
      grade: { saturation: 1.12, vignette: 0.35 },
    },
    (engine) => {
      const { scene, camera, quality } = engine;
      const feel = new CameraFeel();
      let camDist = 30;
      engine.onResize((_w, _h, aspect) => {
        camera.fov = FOV;
        camera.updateProjectionMatrix();
        const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
        camDist = Math.max(VIEW_H / (2 * tan), VIEW_W / (2 * tan * aspect));
      });

      // ---------------- lights
      const hemi = new THREE.HemisphereLight(0xe6f5d8, 0x1d5a4a, 1.6);
      const sun = new THREE.DirectionalLight(0xffe2a8, 2.6);
      sun.position.set(6, 24, 6);
      engine.configureShadows(sun, 14);
      scene.add(hemi, sun, sun.target);

      // ---------------- shared assets
      const bark = engine.own(barkTexture());
      bark.repeat.set(1, 4);
      const barkMat = engine.own(new THREE.MeshStandardMaterial({ map: bark, roughness: 0.95, metalness: 0 }));
      const leafMats = [0x2f7d3a, 0x3f9a45, 0x25663a, 0x4fae52].map((c) => engine.own(new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, metalness: 0, flatShading: true })));
      const trunkGeo = engine.own(new THREE.CylinderGeometry(0.32, 0.48, 26, 12, 1));
      const canopyGeo = engine.own(new THREE.IcosahedronGeometry(1.6, 1));
      const leafGeo = engine.own(new THREE.PlaneGeometry(0.24, 0.13));
      const leafMat = engine.own(new THREE.MeshStandardMaterial({ color: 0x4caf50, roughness: 0.7, side: THREE.DoubleSide }));
      const unitCyl = engine.own(new THREE.CylinderGeometry(1, 1, 1, 7, 1));
      // obstacles, safe landings and collectibles
      const padGeo = engine.own(new THREE.CylinderGeometry(1, 1, 0.08, 28, 1, false, 0.35, Math.PI * 2 - 0.35));
      const padMat = engine.own(new THREE.MeshStandardMaterial({ color: 0x3fa34d, roughness: 0.55, emissive: 0x0f3d12, emissiveIntensity: 0.6 }));
      const bloomGeo = engine.own(new THREE.IcosahedronGeometry(0.22, 0));
      const bloomMat = engine.own(new THREE.MeshStandardMaterial({ color: 0xffa6d2, roughness: 0.4, emissive: 0xff5fa8, emissiveIntensity: 1.4, flatShading: true }));
      const berryGeo = engine.own(new THREE.SphereGeometry(0.17, 14, 10));
      const berryMat = engine.own(new THREE.MeshStandardMaterial({ color: 0xff3d8b, roughness: 0.25, emissive: 0xff2a7a, emissiveIntensity: 2.2 }));
      const berryLeafGeo = engine.own(new THREE.PlaneGeometry(0.16, 0.08));

      // River
      const water = engine.own(waterTexture());
      const river = new THREE.Mesh(new THREE.PlaneGeometry(48, 420), new THREE.MeshStandardMaterial({ map: water, roughness: 0.15, metalness: 0.35, color: 0xbfffee }));
      engine.own(river.geometry);
      engine.own(river.material as THREE.Material);
      river.rotation.x = -Math.PI / 2;
      river.position.set(16, WATER_Y, -180); // from under the camera back to the bank (x ≈ -8)
      river.receiveShadow = quality.shadows;
      scene.add(river);

      // Far jungle wall
      const farCount = Math.round(110 * quality.propDensity);
      const farTrunks = new THREE.InstancedMesh(trunkGeo, barkMat, farCount);
      const farLeaves = new THREE.InstancedMesh(canopyGeo, leafMats[2], farCount);
      const m4 = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const sc = new THREE.Vector3();
      const pv = new THREE.Vector3();
      const farRng = mulberry32(7);
      for (let i = 0; i < farCount; i++) {
        const x = -(8 + farRng() * 26);
        const z = -farRng() * 200;
        sc.set(0.8 + farRng() * 0.8, 1, 0.8 + farRng() * 0.8);
        m4.compose(pv.set(x, 11, z), q.identity(), sc);
        farTrunks.setMatrixAt(i, m4);
        sc.setScalar(2.2 + farRng() * 2);
        m4.compose(pv.set(x, 21 + farRng() * 4, z), q.setFromEuler(new THREE.Euler(farRng(), farRng(), 0)), sc);
        farLeaves.setMatrixAt(i, m4);
      }
      const world = new THREE.Group();
      // the far bank: a wall of bushes rising out of the water, and the forest floor behind it
      const bankN = Math.round(220 * Math.max(0.6, quality.propDensity));
      const bank = new THREE.InstancedMesh(canopyGeo, leafMats[0], bankN);
      const bankRng = mulberry32(11);
      for (let i = 0; i < bankN; i++) {
        sc.set(0.55 + bankRng() * 0.45, 0.45 + bankRng() * 0.45, 0.55 + bankRng() * 0.45);
        m4.compose(pv.set(-8 - bankRng() * 1.5, 0.3 + bankRng() * 1.1, -(i / bankN) * 200), q.setFromEuler(new THREE.Euler(bankRng(), bankRng() * 3, 0)), sc);
        bank.setMatrixAt(i, m4);
        bank.setColorAt(i, new THREE.Color().setHSL(0.3 + bankRng() * 0.06, 0.45, 0.22 + bankRng() * 0.12));
      }
      const floorMat = engine.own(new THREE.MeshStandardMaterial({ color: 0x24492f, roughness: 1 }));
      const floor = new THREE.Mesh(engine.own(new THREE.PlaneGeometry(40, 420)), floorMat);
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(-28, WATER_Y + 0.25, -180);
      world.add(farTrunks, farLeaves, bank);
      scene.add(floor);
      scene.add(world);

      // Sun shafts + fireflies
      const shaftMat = engine.own(new THREE.MeshBasicMaterial({ color: 0xffe9b0, transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
      const shaftGeo = engine.own(new THREE.PlaneGeometry(2.4, 32));
      const shafts: THREE.Mesh[] = [];
      for (let i = 0; i < 8; i++) {
        const sh = new THREE.Mesh(shaftGeo, shaftMat);
        sh.rotation.set(0, Math.random() * Math.PI, 0.35);
        sh.position.set((Math.random() - 0.5) * 10, 10, -i * 9);
        shafts.push(sh);
        scene.add(sh);
      }
      const flyN = Math.round(140 * quality.propDensity);
      const flyGeo = engine.own(new THREE.BufferGeometry());
      const flyPos = new Float32Array(flyN * 3);
      const flySeed = Array.from({ length: flyN }, () => [Math.random() * 16 - 8, 2 + Math.random() * 15, -Math.random() * 70, Math.random() * 6]);
      flyGeo.setAttribute('position', new THREE.BufferAttribute(flyPos, 3));
      const flies = new THREE.Points(flyGeo, engine.own(new THREE.PointsMaterial({ color: 0xfff2a8, size: 0.08, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false })));
      flies.frustumCulled = false;
      scene.add(flies);

      const particles = new ParticleBursts(engine);
      const glowMat = (c: number, k: number, o: number) => engine.own(new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), transparent: true, opacity: o, toneMapped: false, depthWrite: false }));

      // The hook gun in your hand, its hook and the cable it trails.
      const metalMat = engine.own(new THREE.MeshStandardMaterial({ color: 0x2b313a, roughness: 0.35, metalness: 0.8 }));
      const trimMat = engine.own(new THREE.MeshStandardMaterial({ color: 0xffb02e, roughness: 0.4, metalness: 0.3, emissive: 0xff8a00, emissiveIntensity: 0.9 }));
      const gun = new THREE.Group();
      const gunBody = new THREE.Mesh(engine.own(new THREE.BoxGeometry(0.11, 0.12, 0.34)), metalMat);
      const barrel = new THREE.Mesh(engine.own(new THREE.CylinderGeometry(0.035, 0.04, 0.26, 10)), metalMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.z = -0.27;
      const muzzle = new THREE.Mesh(engine.own(new THREE.TorusGeometry(0.045, 0.014, 6, 14)), trimMat);
      muzzle.position.z = -0.4;
      const grip = new THREE.Mesh(engine.own(new THREE.BoxGeometry(0.07, 0.16, 0.08)), metalMat);
      grip.position.set(0, -0.11, 0.06);
      grip.rotation.x = 0.35;
      const spool = new THREE.Mesh(engine.own(new THREE.CylinderGeometry(0.07, 0.07, 0.07, 14)), trimMat);
      spool.rotation.z = Math.PI / 2;
      spool.position.set(0, 0.04, 0.08);
      gun.add(gunBody, barrel, muzzle, grip, spool);
      gun.scale.setScalar(0.75);
      gun.traverse((o) => ((o as THREE.Mesh).castShadow = quality.shadows));
      scene.add(gun);
      const hook = new THREE.Group();
      const shank = new THREE.Mesh(engine.own(new THREE.CylinderGeometry(0.025, 0.025, 0.24, 8)), metalMat);
      const clawGeo = engine.own(new THREE.ConeGeometry(0.03, 0.2, 6));
      clawGeo.translate(0, 0.1, 0);
      hook.add(shank);
      for (let k = 0; k < 3; k++) {
        const claw = new THREE.Mesh(clawGeo, trimMat);
        const ang = (k / 3) * Math.PI * 2;
        claw.position.y = 0.1;
        claw.rotation.set(Math.cos(ang) * 2.3, 0, Math.sin(ang) * 2.3);
        hook.add(claw);
      }
      hook.visible = false;
      scene.add(hook);
      const ropeMat = engine.own(new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.7, emissive: 0x332a14 }));
      const rope = new THREE.Mesh(unitCyl, ropeMat);
      rope.visible = false;
      rope.castShadow = quality.shadows;
      scene.add(rope);
      // laser sight: from the muzzle to the vine tip you'd hit right now
      const laser = new THREE.Mesh(unitCyl, glowMat(0x6dff9c, 2, 0.55));
      laser.visible = false;
      scene.add(laser);

      // The fire wall sweeping in from the left (a glowing sheet between you and the camera).
      const fireTex = engine.own(fireTexture());
      const FIRE_W = 22;
      const fireMat = engine.own(new THREE.MeshBasicMaterial({ map: fireTex, transparent: true, opacity: 0, blending: THREE.NormalBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, fog: false }));
      fireMat.color.setRGB(1.15, 1, 1);
      const fireMat2 = fireMat.clone();
      fireMat2.map = fireTex.clone();
      fireMat2.map.repeat.set(1, 1.3);
      engine.own(fireMat2);
      engine.own(fireMat2.map);
      const fireGeo = engine.own(new THREE.PlaneGeometry(FIRE_W, 30));
      const fireSheet = new THREE.Mesh(fireGeo, fireMat);
      const fireSheet2 = new THREE.Mesh(fireGeo, fireMat2);
      for (const sh of [fireSheet, fireSheet2]) {
        sh.rotation.y = Math.PI / 2; // its right edge leads, toward +f
        sh.visible = false;
        scene.add(sh);
      }
      fireSheet.position.x = 2.2;
      fireSheet2.position.x = -1.2;
      const fireLight = new THREE.PointLight(0xff6a1a, 0, 14, 1.6);
      scene.add(fireLight);
      const fire = newFire();
      let fireVis = 0; // 0 → 1 fade
      let fireFront = -1e9; // drawn front (keeps retreating after you escape)

      // ---------------- course
      let rng = mulberry32(1);
      let anchors: Anchor[] = [];
      type Berry = { mesh: THREE.Group; f: number; y: number; taken: boolean };
      const objs: { tree: THREE.Group; holder: THREE.Group; knot: THREE.Object3D; gap: THREE.Group; berries: Berry[] }[] = [];
      const rings: THREE.Mesh[] = [];
      // hanging vines: the hook catches the TIP at the bottom of each vine — that's where the target sits
      const vineGeo = engine.own(new THREE.CylinderGeometry(0.05, 0.07, 1, 6));
      vineGeo.translate(0, 0.5, 0); // spans 0 → 1 upward from the tip
      const vineMat = engine.own(new THREE.MeshStandardMaterial({ color: 0x5c7a2e, roughness: 0.9, metalness: 0 }));
      const tipGeo = engine.own(new THREE.TorusGeometry(0.16, 0.055, 8, 18));
      // the shiny prize at every vine tip: a faceted gem with a twinkling star of light
      const gemGeo = engine.own(new THREE.OctahedronGeometry(0.2, 0));
      gemGeo.scale(1, 1.35, 1);
      const gemMat = engine.own(new THREE.MeshStandardMaterial({ color: 0xfff1a8, roughness: 0.08, metalness: 0.9, emissive: 0xffc23a, emissiveIntensity: 1.8, flatShading: true }));
      const starTex = (() => {
        const c = document.createElement('canvas');
        c.width = c.height = 64;
        const g = c.getContext('2d')!;
        const rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        rg.addColorStop(0, 'rgba(255,255,230,1)');
        rg.addColorStop(0.25, 'rgba(255,220,120,0.55)');
        rg.addColorStop(1, 'rgba(255,200,80,0)');
        g.fillStyle = rg;
        g.fillRect(0, 0, 64, 64);
        g.fillStyle = 'rgba(255,255,240,0.95)';
        g.fillRect(30, 2, 4, 60);
        g.fillRect(2, 30, 60, 4);
        return new THREE.CanvasTexture(c);
      })();
      engine.own(starTex);
      const starMat = engine.own(new THREE.SpriteMaterial({ map: starTex, color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      const reticleRingGeo = engine.own(new THREE.TorusGeometry(0.5, 0.025, 6, 40));
      const reticleTickGeo = engine.own(new THREE.BoxGeometry(0.03, 0.22, 0.04));
      const glow = glowMat;
      const tgtDimMat = glow(0xffc85a, 1.1, 0.22);
      const tgtNextMat = glow(0xffd36b, 1.6, 0.65);
      const tgtLockMat = glow(0x6dff9c, 2.4, 1);
      const reticles: THREE.Group[] = [];
      const buildReticle = () => {
        const r = new THREE.Group();
        const ring = new THREE.Mesh(reticleRingGeo, tgtDimMat);
        ring.rotation.y = Math.PI / 2;
        r.add(ring);
        for (let k = 0; k < 4; k++) {
          const tk = new THREE.Mesh(reticleTickGeo, tgtDimMat);
          const ang = (k / 4) * Math.PI * 2;
          tk.position.set(0, Math.cos(ang) * 0.68, Math.sin(ang) * 0.68);
          tk.rotation.x = -ang;
          r.add(tk);
        }
        return r;
      };
      const setReticle = (r: THREE.Group, m: THREE.Material) => r.children.forEach((c) => ((c as THREE.Mesh).material = m));
      let t = 0;

      /** Lily pad and berries in the gap after anchor `a` (known once the next one exists). */
      const buildGap = (a: Anchor, gap: THREE.Group, berries: Berry[]) => {
        if (a.pad) {
          const pad = new THREE.Group();
          const leaf = new THREE.Mesh(padGeo, padMat);
          leaf.scale.set(a.pad.w * 0.75, 1, a.pad.w);
          leaf.receiveShadow = quality.shadows;
          const flower = new THREE.Mesh(bloomGeo, bloomMat);
          flower.position.set(0.2, 0.15, 0.25);
          pad.add(leaf, flower);
          pad.position.set(0, WATER_Y + 0.05, -a.pad.f);
          gap.add(pad);
        }
        for (const p of a.berries ?? []) {
          const g = new THREE.Group();
          const berry = new THREE.Mesh(berryGeo, berryMat);
          const lf = new THREE.Mesh(berryLeafGeo, leafMat);
          lf.position.set(0.04, 0.17, 0.05);
          lf.rotation.set(0.5, Math.PI / 2, 0.4);
          g.add(berry, lf);
          g.position.set(0, p.y, -p.f);
          gap.add(g);
          berries.push({ mesh: g, f: p.f, y: p.y, taken: false });
        }
      };

      const buildAnchor = (a: Anchor, i: number) => {
        const tree = new THREE.Group();
        const tx = -(3.4 + (i % 3) * 0.8);
        const crown = new THREE.Group();
        for (let k = 0; k < 4; k++) {
          const leaf = new THREE.Mesh(canopyGeo, leafMats[(i + k) % leafMats.length]);
          leaf.position.set(tx * (0.4 + k * 0.2) + (k - 1.5) * 0.6, CANOPY_Y + (k % 2) * 0.8 + ((i * 3 + k) % 4) * 0.25, -a.f + (k - 1.5) * 0.9);
          leaf.scale.setScalar(0.7 + ((i * 7 + k * 3) % 5) * 0.12);
          leaf.rotation.set(k, i, 0);
          leaf.castShadow = quality.shadows;
          crown.add(leaf);
        }
        // (one canopy height for all, so each vine hangs down to its own altitude)
        tree.add(crown);
        const holder = new THREE.Group(); // bobs with the pod
        holder.position.set(0, a.y0, -a.f);
        // a vine hanging from the canopy, a loop at its tip (the hook point) and the target on it
        const vine = new THREE.Mesh(vineGeo, vineMat);
        vine.scale.y = CANOPY_Y + 2 + a.bob - a.y0;
        vine.castShadow = quality.shadows;
        const tip = new THREE.Mesh(tipGeo, vineMat);
        tip.rotation.y = Math.PI / 2;
        const knot = new THREE.Group(); // the gem marks the tip
        const gem = new THREE.Mesh(gemGeo, gemMat);
        const star = new THREE.Sprite(starMat);
        star.scale.setScalar(0.9);
        knot.add(gem, star);
        knot.position.y = -0.3;
        holder.add(vine, tip, knot);
        for (let k = 0; k < 5 && 0.9 + k * 1.5 < vine.scale.y - 1.5; k++) {
          const lf = new THREE.Mesh(leafGeo, leafMat);
          lf.position.set(0.06, 0.9 + k * 1.5 + ((i + k) % 3) * 0.3, 0.06 * (k % 2 ? 1 : -1));
          lf.rotation.set(0.4, Math.PI / 2 + k, 0.7 * (k % 2 ? 1 : -1));
          lf.scale.setScalar(1.6);
          holder.add(lf);
        }
        const ret = buildReticle();
        holder.add(ret);
        reticles[i] = ret;
        const gap = new THREE.Group();
        world.add(tree, holder, gap);
        objs[i] = { tree, holder, knot, gap, berries: [] };
        // the previous gap's obstacles are known now that this point exists
        const prev = objs[i - 1];
        if (i > 0 && prev) buildGap(anchors[i - 1], prev.gap, prev.berries);
      };

      const ensureAhead = (cur: number) => {
        while (anchors.length < cur + AHEAD) {
          const i = anchors.length;
          const a = nextAnchor(anchors[i - 1], i, rng);
          anchors.push(a);
          buildAnchor(a, i);
        }
        for (let i = 0; i < cur - BEHIND; i++) {
          const o = objs[i];
          if (o) {
            world.remove(o.tree, o.holder, o.gap);
            delete objs[i];
          }
        }
      };

      // ---------------- player
      const me = create3DAvatar(stableAvatar);
      const body = new THREE.Group();
      me.group.scale.setScalar(AV_SCALE);
      me.group.position.y = -HAND_UP;
      me.group.rotation.y = Math.PI - 0.75;
      me.group.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.castShadow = quality.shadows;
      });
      body.add(me.group);
      scene.add(body);

      const b: Body = { f: 0, y: 0, vf: 0, vy: 0 };
      let line: Rope | null = null;
      let holding = false; // finger is down
      let firstHang = true; // you start on the first rope and stay on it until your first touch
      let lastGrab = 0;
      let target = 1; // next point ahead of you
      let streak = 0;
      let best = readBest();
      let playing = false;
      let over = false;
      let passed = 0;
      let distPts = 0;
      let stageIdx = 0;
      let whip = 1; // 0 → 1: the hook flying out to the vine tip on a shot
      let reel = 0; // 1 → 0: the hook reeling back into the gun after you let go
      let podF = 0; // the vine you last caught (where the fire wall measures from)
      let flow = 0; // momentum chain 0…MAX_FLOW: stronger launches
      let hangT = 0; // game seconds on the current vine
      let flightT = 0; // game seconds since you let go
      let launchHint = 0;
      let launchSkip = 0;
      const lastTip = new THREE.Vector3();
      let book = new ScoreBook();
      const camFocus = new THREE.Vector3(0, 7, -3);
      const tmpV = new THREE.Vector3();
      const tmpA = new THREE.Vector3();
      const tmpB = new THREE.Vector3();

      const clearWorld = () => {
        objs.forEach((o) => o && world.remove(o.tree, o.holder, o.gap));
        objs.length = 0;
        reticles.length = 0;
      };

      const reset = () => {
        clearWorld();
        rng = mulberry32(seedRef.current ?? randomSeed());
        t = 0;
        anchors = [{ ...FIRST_ANCHOR }];
        buildAnchor(anchors[0], 0);
        ensureAhead(0);
        const A = anchorPos(anchors[0], 0);
        b.f = A.f + ROPE * Math.sin(-0.8);
        b.y = A.y - ROPE * Math.cos(-0.8);
        b.vf = b.vy = 0;
        line = grab(b, 0, A);
        holding = false;
        firstHang = true;
        lastGrab = 0;
        target = 1;
        streak = 0;
        best = readBest();
        passed = 0;
        distPts = 0;
        stageIdx = 0;
        whip = 1;
        reel = 0;
        podF = A.f;
        flow = 0;
        hangT = 0;
        flightT = 0;
        launchHint = 0;
        fireEscape(fire);
        fireVis = 0;
        fireFront = -1e9;
        book = new ScoreBook();
        over = false;
        particles.clear();
      };
      reset();

      const pushScore = () => pushHud({ score: book.score, stage: stageIdx, streak, best, fire: fire.front !== null ? 1 : 0, flow }, true);
      const popAtWorld = (f: number, y: number, text: string, style: { color: string; size: 'sm' | 'md' | 'lg' }) => {
        const p = engine.toScreen(tmpV.set(0, y, -f));
        if (p.visible) popups.current?.pop(text, p.x, p.y, style);
      };
      const addPoints = (n: number, label: string, f: number, y: number, text?: string) => {
        if (n <= 0) return;
        book.record(award(n, {}), { [label]: n });
        popAtWorld(f, y, text ?? `+${n}`, popStyle(n));
      };

      api.current.start = () => {
        reset();
        playing = true;
        pushScore();
        sound.startMusic(0.25);
      };
      api.current.press = () => {
        holding = true;
        firstHang = false;
      };
      api.current.lift = () => {
        holding = false;
        firstHang = false;
      };

      const finish = (why: string) => {
        playing = false;
        over = true;
        line = null;
        holding = false;
        sound.stopMusic(0.4);
        sound.playLose();
        haptic('fail');
        engine.flash(0.4);
        const isBest = book.score > best;
        if (isBest) {
          best = book.score;
          saveBest(best);
        }
        popups.current?.banner(isBest ? `NEW BEST · ${book.score}` : `${why} · ${passed} VINES`, isBest ? '#fde047' : '#5eead4');
        pushScore();
        setPhase('over');
        setTimeout(() => onFinishRef.current(book.score, { vines: passed, distance: Math.round(b.f), breakdown: book.breakdown() }), 1200);
      };

      /** Distance: the score ticks up as you travel (1 per M_PER_POINT metres, furthest point reached). */
      const countDistance = () => {
        const want = Math.floor(Math.max(0, b.f) / M_PER_POINT);
        if (want > distPts) {
          book.record(award(want - distPts, {}), { Distance: want - distPts });
          distPts = want;
          pushScore();
        }
      };
      /** Vines passed (for stats, quests and stage changes). */
      const countPassed = () => {
        countDistance();
        while (passed + 1 < anchors.length && b.f > anchors[passed + 1].f) {
          passed += 1;
          const ns = STAGES.findIndex((x) => x.name === stageAt(passed + 1).name);
          if (ns > stageIdx) {
            stageIdx = ns;
            const x = STAGES[ns];
            popups.current?.banner(x.name === 'CRAZY' ? '🔥 CRAZY MODE' : `${x.name} STAGE`, x.color);
          }
          ensureAhead(passed);
          pushScore();
        }
      };

      /** Holding and a vine tip is in reach: the hook gun fires and the hook bites into the tip. */
      const onGrab = (i: number) => {
        const A = anchorPos(anchors[i], t);
        // your weight steadies a bobbing pod where you caught it (a moving pivot would fight the swing)
        anchors[i].y0 = A.y;
        anchors[i].bob = 0;
        line = grab(b, i, A);
        whip = 0;
        reel = 0;
        podF = A.f;
        sound.playLaser();
        if (fireEscape(fire)) {
          popAtWorld(b.f, b.y + 1.8, 'ESCAPED!', { color: '#fdba74', size: 'md' });
          haptic('big');
        }
        const jump = i - lastGrab;
        lastGrab = i;
        streak += 1;
        // FLOW: a real flight into a fast catch builds it; a slow, stalled catch loses it
        const sp = Math.hypot(b.vf, b.vy);
        const before = flow;
        if (flightT >= 0.2 && sp >= 7) flow = Math.min(MAX_FLOW, flow + 1);
        else if (sp < 5) flow = 0;
        if (flow > before && flow >= 2) popAtWorld(b.f, b.y + 2.2, flow === MAX_FLOW ? 'MAX FLOW!' : `FLOW ×${flow}`, { color: flow === MAX_FLOW ? '#f472b6' : '#a5f3fc', size: 'sm' });
        hangT = 0;
        flightT = 0;
        // flying right over vines is the skill shot
        if (jump >= 2) addPoints(SKIP_POINTS * (jump - 1), 'Vines skipped', A.f, A.y + 2.2, `SKIP ×${jump - 1} +${SKIP_POINTS * (jump - 1)}`);
        sound.playScore(1 + Math.min(0.8, Math.max(0, jump - 1) * 0.15));
        haptic('light');
        feel.kick(0.06);
        particles.emit(tmpV.set(0, A.y, -A.f), 0x9be15d, { count: 6 + Math.max(0, jump) * 3, speed: 3, life: 0.6, gravity: 5 });
        if (jump >= 3) {
          // a long flight over several vines: the distance is its own reward, this is the cheer
          popAtWorld(A.f, A.y + 1, jump >= 5 ? `MEGA AIR ×${jump}` : `BIG AIR ×${jump}`, { color: jump >= 5 ? '#f472b6' : '#38bdf8', size: 'md' });
          feel.kick(0.2 + jump * 0.04);
        }
        target = Math.max(target, i + 1);
        ensureAhead(i);
        pushScore();
      };


      // ---------------- frame
      engine.addUpdate((rawDt, time) => {
        const st = stageAt(target);
        const realDt = Math.min(rawDt, 1 / 20);
        const dt = realDt * (playing ? st.speed * PACE : 1);
        t += dt;
        const sub = 8; // fine physics steps: smooth arcs at any speed
        const h = dt / sub;
        for (let k = 0; k < sub && !over; k++) {
          // let go = detach, keeping every bit of velocity
          // a swing fast enough to loop lets go by itself at the top of the forward swing
          const autoLaunch = playing && !!line && !firstHang && overTheTop(b, line, anchorPos(anchors[line.anchor], t));
          if (playing && line && (!holding || autoLaunch) && !firstHang) {
            const T0 = anchorPos(anchors[line.anchor], t);
            lastTip.set(0, T0.y, -T0.f);
            reel = 1;
            line = null;
            // let go in the launch window on the upswing: fired off the vine with extra speed
            const q = launch(b, T0, flow);
            if (q > 0) {
              const perfect = q >= 0.8;
              if (perfect) addPoints(1, 'Perfect launches', b.f, b.y + 1.6, 'PERFECT LAUNCH +1');
              else popAtWorld(b.f, b.y + 1.6, 'LAUNCH', { color: '#a5f3fc', size: 'sm' });
              particles.emit(tmpV.set(0, b.y, -b.f), perfect ? 0xfde047 : 0xa5f3fc, { count: 10 + Math.round(q * 14) + flow * 3, speed: 3 + q * 3, life: 0.5, gravity: 2 });
              feel.kick(0.12 + q * 0.18);
              sound.playJump();
              haptic(perfect ? 'score' : 'light');
            } else {
              sound.playSwish();
              haptic('light');
            }
          }
          if (line) {
            hangT += h;
            if (hangT > FLOW_HANG && flow > 0 && playing) {
              flow = 0;
              popAtWorld(b.f, b.y + 1.8, 'FLOW LOST', { color: '#94a3b8', size: 'sm' });
              pushScore();
            }
          } else flightT += h;
          const A = line ? anchorPos(anchors[line.anchor], t) : null;
          step(b, line, A, h);
          if (!playing) continue;
          // holding in the air: catch the nearest vine tip in reach
          if (!line && holding) {
            const g = grabbable(b, anchors, target + 1, t, stageAt(target).reach);
            if (g >= 0) onGrab(g); // (a vine behind you only when you're falling with nothing ahead)
          }
          // lily pads: a safe landing that bounces you back up
          if (!line && padBounce(b, anchors, target)) {
            particles.emit(tmpV.set(0, WATER_Y + 0.3, -b.f), 0xbff7ee, { count: 22, speed: 4, life: 0.6, gravity: 8 });
            popAtWorld(b.f, b.y + 1.2, 'BOUNCE!', { color: '#86efac', size: 'sm' });
            sound.playJump();
            haptic('big');
            feel.kick(0.3);
          }
          // berries
          for (let i = Math.max(0, target - 2); i <= target && i < anchors.length; i++) {
            for (const bb of objs[i]?.berries ?? []) {
              if (bb.taken || Math.min(Math.hypot(b.f - bb.f, b.y - bb.y), Math.hypot(b.f - bb.f, b.y - HAND_UP * 0.5 - bb.y)) > 0.7) continue;
              bb.taken = true;
              bb.mesh.visible = false;
              addPoints(BERRY_POINTS, 'Berries', bb.f, bb.y + 0.5);
              particles.emit(tmpV.set(0, bb.y, -bb.f), 0xff3d8b, { count: 16, speed: 3, life: 0.5, gravity: 3 });
              sound.playPowerup();
              haptic('light');
              pushScore();
            }
          }
          // the fire wall: too slow and it reaches you
          if (fireStep(fire, realDt / sub, st, podF, b.f, !!line)) {
            particles.emit(tmpV.set(0, b.y - 1, -b.f), 0xff7a1a, { count: 60, speed: 6, life: 1, gravity: -2 });
            finish('BURNED!');
            break;
          }
          countPassed();
          if (!line && b.f > anchors[target].f + 0.6) {
            target += 1;
            ensureAhead(target);
          }
          if (b.y < WATER_Y + 0.35) {
            particles.emit(tmpV.set(0, WATER_Y + 0.1, -b.f), 0xbff7ee, { count: 50, speed: 6, life: 1, gravity: 9 });
            finish('SPLASH!');
            break;
          }
        }

        // which vine tip would the hook hit right now? its target locks on
        const inReach = playing && !line ? grabbable(b, anchors, target + 1, t, stageAt(target).reach) : -1;
        for (let i = Math.max(0, target - BEHIND); i < anchors.length; i++) {
          const o = objs[i];
          if (!o) continue;
          const A = anchorPos(anchors[i], t);
          o.holder.position.y = A.y;
          const r = reticles[i];
          const isNext = i === target && playing;
          if (r) {
            const held = !!line && line.anchor === i;
            // one ring only: on the tip you'd catch right now, else (dimmer) on the next one
            r.visible = !held && (inReach >= 0 ? i === inReach : isNext);
            setReticle(r, i === inReach ? tgtLockMat : tgtNextMat);
            // a locked target snaps tight and spins; the next one breathes
            r.scale.setScalar(i === inReach ? 0.8 + Math.sin(time * 14) * 0.05 : isNext ? 1.1 + Math.sin(time * 5) * 0.08 : 1);
            r.rotation.x = i === inReach ? time * 3 : 0;
          }
          o.knot.scale.setScalar(i === inReach ? 1.5 : isNext ? 1.2 + Math.sin(time * 6) * 0.1 : 1);
          o.knot.children[0].rotation.y += rawDt * 2.2;
          (o.knot.children[1] as THREE.Sprite).material.rotation = time * 0.8;
          o.knot.children[1].scale.setScalar(0.75 + Math.sin(time * 5 + i * 1.7) * 0.2 + (i === inReach ? 0.5 : 0));
          for (const bb of o.berries) if (!bb.taken) bb.mesh.position.y = bb.y + Math.sin(time * 3 + bb.f) * 0.06;
        }

        // ---- you: the body leans with the rope, or with your flight
        body.position.set(0, b.y, -b.f);
        me.updateAnimation(time, 'idle', dt);
        if (line) {
          const A = anchorPos(anchors[line.anchor], t);
          const ang = ropeAngle(b, A);
          body.rotation.x = ang;
          me.leftArm.rotation.x = me.rightArm.rotation.x = -Math.PI;
          me.leftArm.rotation.z = -0.1;
          me.rightArm.rotation.z = 0.1;
          const kick = -b.vf * 0.05;
          me.leftLeg.rotation.x = kick + 0.12;
          me.rightLeg.rotation.x = kick - 0.08;
        } else {
          const tilt = THREE.MathUtils.clamp(-b.vy * 0.035, -0.45, 0.45);
          body.rotation.x += (tilt - body.rotation.x) * Math.min(1, dt * 8);
          me.leftArm.rotation.x = -2.4;
          me.rightArm.rotation.x = inReach >= 0 ? -2.9 : -2.5;
          me.leftLeg.rotation.x = -0.9;
          me.rightLeg.rotation.x = -0.5;
        }

        // ---- the hook gun: aim at the rope (or the target), fire the hook, reel it back on release
        const hand = tmpA.set(0.12, b.y + 0.05, -b.f);
        let aimF = b.vf >= 0 ? 1 : -1;
        let aimY = 0.6;
        const aimAt = line ? anchorPos(anchors[line.anchor], t) : inReach >= 0 ? anchorPos(anchors[inReach], t) : null;
        if (aimAt) {
          aimF = aimAt.f - b.f;
          aimY = aimAt.y - b.y;
        }
        gun.position.copy(hand);
        gun.lookAt(tmpB.set(hand.x, hand.y + aimY, hand.z - aimF));
        gun.rotateY(Math.PI); // the barrel points down local -z
        gun.updateMatrixWorld();
        const muzzleAt = tmpV.set(0, 0, -0.42).applyMatrix4(gun.matrixWorld); // (local units: scale applies)
        if (line) {
          const A = anchorPos(anchors[line.anchor], t);
          whip = Math.min(1, whip + rawDt * 12);
          const tipAt = tmpB.set(0, A.y, -A.f);
          const hookAt = new THREE.Vector3().lerpVectors(muzzleAt, tipAt, whip);
          rope.visible = hook.visible = true;
          span(rope, muzzleAt, hookAt);
          rope.scale.x = rope.scale.z = 0.022;
          hook.position.copy(hookAt);
          hook.quaternion.setFromUnitVectors(UP, hookAt.clone().sub(muzzleAt).normalize());
          spool.rotation.x += rawDt * (whip < 1 ? 60 : 0);
        } else if (reel > 0) {
          reel = Math.max(0, reel - rawDt * 7);
          const hookAt = new THREE.Vector3().lerpVectors(muzzleAt, lastTip, reel);
          rope.visible = hook.visible = reel > 0.02;
          span(rope, muzzleAt, hookAt);
          rope.scale.x = rope.scale.z = 0.018;
          hook.position.copy(hookAt);
          spool.rotation.x -= rawDt * 60;
        } else {
          rope.visible = hook.visible = false;
        }
        // laser sight on the tip you'd hit
        if (!line && inReach >= 0) {
          const A = anchorPos(anchors[inReach], t);
          laser.visible = true;
          span(laser, muzzleAt, tmpB.set(0, A.y, -A.f));
          laser.scale.x = laser.scale.z = 0.008;
        } else laser.visible = false;

        // ---- the fire wall
        pushHud({ fire: !playing ? 0 : fire.front !== null ? 2 : fire.heat > st.fire - 1 ? 1 : 0 });
        // (the edge is always drawn at least just inside the left of the screen, so you see it coming)
        const camLeft = -camFocus.z - (2 * camDist * Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * camera.aspect) / 2;
        if (fire.front !== null) {
          fireFront = Math.max(fire.front, camLeft + 2.6);
          fireVis = Math.min(1, fireVis + rawDt * 4);
          const gapToYou = b.f - fireFront;
          if (playing && gapToYou < 3) {
            feel.kick(0.05 * (3 - gapToYou));
            if (Math.floor(time * 6) !== Math.floor((time - rawDt) * 6)) haptic('tap');
          }
          if (Math.random() < rawDt * 30) particles.emit(tmpV.set(1.5, 2 + Math.random() * 14, -fireFront), 0xffa040, { count: 3, speed: 2.5, life: 0.7, gravity: -3 });
        } else if (fireVis > 0) {
          fireFront -= rawDt * 16; // dies back to the left
          fireVis = Math.max(0, fireVis - rawDt * 2.5);
        }
        for (const [sh, mat, sp] of [[fireSheet, fireMat, 0.6], [fireSheet2, fireMat2, -0.45]] as const) {
          sh.visible = fireVis > 0.01;
          mat.opacity = fireVis * (sh === fireSheet ? 0.95 : 0.7) * (0.92 + Math.sin(time * 17 + sp) * 0.08);
          sh.position.set(sh.position.x, 10, -fireFront + FIRE_W / 2 + (sh === fireSheet2 ? 0.8 : 0));
          mat.map!.offset.y -= rawDt * sp;
        }
        fireLight.intensity = fireVis * (40 + Math.sin(time * 23) * 8);
        fireLight.position.set(3, 7, -fireFront + 0.5);

        // first pods: show when to let go, and when to hold
        const ropeA = line ? anchorPos(anchors[line.anchor], t) : null;
        // letting go now: which vine ahead would the flight reach (launch included)?
        const lands = playing && line && ropeA && anchors[target] ? releaseAny(b, anchors, target, st.reach, t, { A: ropeA, flow }) : -1;
        const canRelease = lands >= 0;
        // launch window cue (HUD chip): you're on the upswing in the sweet spot; shows the vines you'd fly over
        const lq = playing && holding && ropeA ? launchQuality(b, ropeA) : 0;
        const lh = lq >= 0.8 && canRelease ? 2 : lq > 0 ? 1 : 0;
        const flyOver = lh === 2 ? Math.max(0, lands - target) : 0;
        if (lh !== launchHint || flyOver !== launchSkip) {
          launchHint = lh;
          launchSkip = flyOver;
          pushHud({ launch: lh, skip: flyOver });
        }
        if (passed < 2 && Math.floor(time * 4) % 4 === 0) {
          const p = engine.toScreen(tmpV.set(0, b.y + 1, -b.f));
          if (canRelease && holding) popups.current?.pop('LET GO!', p.x, p.y, { color: '#fde047', size: 'sm' });
          else if (inReach >= 0 && !holding) popups.current?.pop('HOLD — FIRE!', p.x, p.y, { color: '#86efac', size: 'sm' });
        }
        // (read by automated play-tests)
        engine.renderer.domElement.dataset.shot = !playing ? 'none' : line ? (canRelease ? 'release' : 'hang') : inReach >= 0 ? 'reach' : 'fly';

        // ---- camera: glide left → right with the swing, keeping you ~30% from the left
        const T = anchorPos(anchors[Math.min(target, anchors.length - 1)], t);
        const aspect = camera.aspect;
        const viewW = 2 * camDist * Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * aspect;
        // look ahead by where you're heading (fast flights see further), follow you up on big launches
        const lead = THREE.MathUtils.clamp((T.f - b.f) * 0.5 + Math.max(0, b.vf) * 0.22, 0, viewW * 0.38) + viewW * 0.06;
        const follow = b.y > 12.5 ? THREE.MathUtils.lerp(0.3, 0.75, Math.min(1, (b.y - 12.5) / 4)) : 0.3;
        camFocus.lerp(tmpV.set(0, THREE.MathUtils.lerp(6.8, b.y - 0.5, follow), -(b.f + lead)), 1 - Math.exp(-rawDt * 3.6));
        const off = feel.update(rawDt, time, 0);
        camera.position.set(camDist, camFocus.y + 1 + off.y, camFocus.z + off.x);
        camera.lookAt(camFocus);

        sun.position.set(10, 24, camFocus.z + 6);
        sun.target.position.set(0, 8, camFocus.z);
        river.position.z = floor.position.z = camFocus.z - 150;
        (river.material as THREE.MeshStandardMaterial).map!.offset.y += rawDt * 0.05;
        const zNow = camFocus.z + 12;
        if (Math.abs(zNow - farTrunks.position.z) > 100) farTrunks.position.z = farLeaves.position.z = bank.position.z = Math.round(zNow / 100) * 100;
        shafts.forEach((sh, i) => {
          if (sh.position.z > zNow + 6) sh.position.z -= 72;
          sh.rotation.y += rawDt * 0.02 * (i % 2 ? 1 : -1);
        });
        for (let i = 0; i < flyN; i++) {
          const sd = flySeed[i];
          let z = sd[2] + zNow;
          z = zNow - ((((zNow - z) % 70) + 70) % 70);
          flyPos[i * 3] = sd[0] - 4 + Math.sin(time * 0.7 + sd[3]) * 0.5;
          flyPos[i * 3 + 1] = sd[1] + Math.sin(time * 1.1 + sd[3] * 2) * 0.3;
          flyPos[i * 3 + 2] = z;
        }
        flyGeo.attributes.position.needsUpdate = true;
      });

      return () => {
        me.dispose();
        api.current = { press: () => {}, lift: () => {}, start: () => {} };
      };
    },
    [stableAvatar],
  );

  const stage = STAGES[hud.stage] ?? STAGES[0];
  const chips = (
    <>
      <span className="px-2 py-0.5 rounded-full bg-black/50 text-[11px] font-black" style={{ color: stage.color }} data-testid="swing-stage">
        {stage.name}
      </span>
      {hud.fire > 0 && (
        <span className={`px-2 py-0.5 rounded-full text-[11px] font-black animate-pulse ${hud.fire === 2 ? 'bg-orange-500 text-black' : 'bg-black/60 text-orange-300'}`} data-testid="swing-fire">
          {hud.fire === 2 ? '🔥 FIRE — JUMP!' : 'MOVE!'}
        </span>
      )}
      <span className="px-2 py-0.5 rounded-full bg-black/50 text-[11px] font-black text-cyan-200 flex items-center gap-1" data-testid="swing-flow">
        FLOW
        {Array.from({ length: MAX_FLOW }, (_, i) => (
          <span key={i} className={`inline-block w-1.5 h-2.5 rounded-sm ${i < hud.flow ? (hud.flow === MAX_FLOW ? 'bg-pink-400' : 'bg-cyan-300') : 'bg-white/20'}`} />
        ))}
      </span>
      {hud.launch > 0 && (
        <span className={`px-2 py-0.5 rounded-full text-[11px] font-black ${hud.launch === 2 ? 'bg-yellow-300 text-black' : 'bg-black/60 text-yellow-200'}`} data-testid="swing-launch">
          {hud.launch === 2 ? `⚡ LET GO!${hud.skip > 0 ? ` · OVER ${hud.skip}` : ''}` : 'LAUNCH'}
        </span>
      )}
      {hud.best > 0 && (
        <span className="px-2 py-0.5 rounded-full bg-black/50 text-amber-200 text-[11px] font-black" data-testid="swing-best">
          BEST {hud.best}
        </span>
      )}
    </>
  );

  return (
    <GameShell
      title="CANOPY SWING"
      accent="#4ade80"
      hostRef={hostRef}
      popupsRef={popups}
      phase={phase}
      onStart={startGame}
      score={hud.score}
      chips={chips}
      rival={rival}
      match={match}
      onExit={onExit}
      surface={surface}
      hint="Hold to fire the hook · let go to fly · keep moving — fire is coming"
      guide={{
        goal: 'Hook vine to vine across the river, left to right. Outrun the fire. Don’t fall in.',
        controls: [
          { gesture: 'drag', label: 'Hold anywhere: the long-range hook fires at the vine tip in reach (green target)' },
          { gesture: 'release', label: 'Let go to fly — you keep all your speed' },
          { gesture: 'timing', label: 'Let go in the LAUNCH window on the upswing (⚡) to be fired off with extra speed' },
          { gesture: 'chain', label: 'Fast catches build FLOW — each level makes launches stronger; hang around and it’s gone' },
          { gesture: 'avoid', label: 'Hang around and a fire wall comes from the left — hook a new vine to escape it' },
          { gesture: 'auto', label: 'Good momentum? Stay let go and fly right over vines' },
        ],
        points: [
          { label: 'Every 2 m you travel', value: '1' },
          { label: 'Vine flown over', value: '+2', tone: 'bonus' },
          { label: 'Perfect launch', value: '+1', tone: 'bonus' },
          { label: 'Berry', value: '+3', tone: 'bonus' },
        ],
        ends: 'Slow → Middle → Final → Crazy · the fire or one splash ends the run',
      }}
      tutorial={[
        { icon: <Hand className="w-6 h-6" />, label: 'Hold = fire hook' },
        { icon: <Crosshair className="w-6 h-6" />, label: 'Let go = fly far' },
        { icon: <Flame className="w-6 h-6" />, label: 'Outrun the fire' },
      ]}
      scoring="You carry a hook gun. Hold anywhere on the screen and it fires a hook on a rope at the tip of the nearest vine in reach — the target at the bottom of that vine turns green — and you swing on it for as long as you hold. Let go to fly off with all the speed you had — flights are long and floaty, and the swing always flows forward. Let go in the LAUNCH window on the upswing (the ⚡ cue, which also shows how many vines you'll fly over) and you're fired off the vine with extra speed and lift — a PERFECT LAUNCH is worth +1. Fast catches after real flights build FLOW (up to 5 bars), and every bar makes your launches stronger, so a skilled run keeps speeding up and flies over three, four or more vines (+2 for every vine you fly right over). Hang on one vine too long or stall and your flow is lost. A swing fast enough to loop lets go by itself at the top, and if you fall with nothing ahead in reach, the hook can still catch the vine behind you. Don’t hang around: after a few seconds without a new catch a wall of fire sweeps in from the left. Hook a new vine before it reaches you and it dies back; if it touches you, the run is over. Lily pads on the water bounce you back up. Your score counts up with the distance you travel (1 point every 2 m), plus +3 per berry — fly fast, far and over the vines. One splash ends the run too. Stages: Slow, Middle, Final, Crazy. Same jungle for every player; your best is saved on this device."
    />
  );
}
