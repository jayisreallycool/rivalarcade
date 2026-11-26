'use client';

import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { sound } from '@/lib/sound';
import { haptic } from '@/lib/haptics';
import { CameraFeel, ParticleBursts, useGameEngine, useLatest, useStructuralMemo, useThrottledHud } from '@/lib/engine';
import { GameProps } from '@/lib/game-types';
import type { AvatarConfig } from '@/lib/avatar-types';
import { create3DAvatar } from '@/lib/avatar-3d-model';
import { mulberry32, randomSeed } from '@/lib/rng';
import { award, popStyle, ScoreBook } from '@/lib/scoring';
import GameShell, { MatchExtrasContext, PopupApi, useSwipe } from './GameShell';
import { Hand, Flame, Zap, Swords } from 'lucide-react';
import { MV, SUPERS, FINISHERS, FINISHER_LIST, canChain, comboRank, normalFor, numpad, readFinisher, readSpecial, COMMANDS, FOES, STYLES, foeName, type Btn, type Finisher, type Move, type Press, type Special, type Style } from './street-clash/moves';
import { buildStages, STAGE_POOL, STAGE_IDS, STAGE_NAMES, type StageId } from './street-clash/stages';
import { createSfxLayer, type AnnTone, type SfxKind, type SfxLayer } from './street-clash/fx';
import { loadVoice, primeVoice, stopVoice, vo } from './street-clash/voice';
import { VersusLink, type LinkState } from './street-clash/net';

/**
 * STREET CLASH — a side-view 2.5D fighter with technical, arcade-style mechanics.
 *
 * Two modes:
 *  · LIVE 1v1 (1v1 matches): a real-time fight against a real person, peer-to-peer. The host's
 *    device runs the fight; the other sends its controls and draws the host's snapshots.
 *  · ARCADE (practice, arenas, cups): endless — beat fighter after fighter, each tougher, for the
 *    highest score. One lost match ends the run.
 *
 * Controls: a small stick plus LP / HP / LK / HK / BLOCK. Specials by stick motion (Street-Fighter
 * and Mortal-Kombat style), chains light → heavy, launcher into air juggles, parry (tap toward as a
 * hit lands), breaker (BLOCK while being comboed, half meter), reversal (toward + attack while
 * blocking, quarter meter), throws (LP + LK), and the RUSH STORM super.
 * Score: hit 1 · special +2 · motion input +1 · combo of N ≥ 3 hits +(N−2) (max +40) · each extra
 * combo in a streak +2 · super +5 · parry / breaker / reversal / dizzy +2 · K.O. round +5 · perfect +3 ·
 * tiebreaker +3 · 1v1 match won +100.
 * Every match is first to 2 rounds; level after two goes to a Thanksgiving tiebreaker stage.
 */

const HALF = 4.6;
const MAX_SEP = 3.2;
const ROUND_S = 35;
const GRAV = 33; // snappier jumps: same height, less float
// TURBO: the whole fight runs faster than real time (toggle in the HUD; saved per device)
const SPEEDS = { normal: 1.15, turbo: 1.42 } as const;
type SpeedMode = keyof typeof SPEEDS;
const CM_S = 3.6; // COMBO MODE length (fight seconds)
const CM_COST = 50; // meter for the COMBO button
const FIN_WINDOW = 5; // s the winner has to enter a finisher on the dazed loser
/** Every normal steps forward into the strike (metres covered by the end of the active frames). */
const LUNGE: Partial<Record<Move, number>> = { lp: 0.22, lk: 0.3, hp: 0.45, hk: 0.55, clp: 0.12, clk: 0.25, chp: 0.3, chk: 0.4, rev: 0.6, throw: 0.15 };
const KICKS = new Set<Move>(['lk', 'hk', 'clk', 'chk', 'jlk', 'jhk']);
const SCALE = 1.15;
const BUF = 0.14; // input buffer (s)
const PARRY_WIN = 0.15;
// damage scaling down a long combo (floors at 28% so 20-, 30-hit combos still hurt without being instant K.O.s)
const COMBO_SCALE = [1, 1, 0.9, 0.82, 0.75, 0.68, 0.62, 0.56, 0.51, 0.47, 0.43, 0.4, 0.37, 0.34, 0.31, 0.28];
const DIZZY_AT = 58; // stun gauge: this much damage without a breather and he sees stars
const DIZZY_S = 1.9;
const STREAK_GAP = 3.2; // s between combos that still counts as a streak
const BEAM_TICK = 0.1;
const BEAM_Y = 1.35;
const RUSH_HITS = [0.08, 0.2, 0.32, 0.44, 0.56, 0.68];
const RUSH_FINAL = 0.9;
const MATCH_WIN = 100;

type St = 'intro' | 'stand' | 'crouch' | 'air' | 'dash' | 'attack' | 'hitstun' | 'blockstun' | 'down' | 'rise' | 'throwing' | 'thrown' | 'rush' | 'rushed' | 'ko' | 'win' | 'dizzy' | 'trance' | 'gone';
const STS: St[] = ['intro', 'stand', 'crouch', 'air', 'dash', 'attack', 'hitstun', 'blockstun', 'down', 'rise', 'throwing', 'thrown', 'rush', 'rushed', 'ko', 'win', 'dizzy', 'trance', 'gone'];
const MOVES = Object.keys(MV) as Move[];
const PRESSES: (Press | null)[] = [null, 'lp', 'hp', 'lk', 'hk', 'throw'];
/** What a control's `sp` can carry: a special, the COMBO MODE button, or a finisher. */
type CtrlSp = Special | 'cmode' | Finisher;
const SPS: (CtrlSp | null)[] = [null, 'fireball', 'upper', 'spin', 'bomb', 'rocket', 'slide', 'teleport', 'super', 'beam', 'cmode', 'fin1', 'fin2', 'fin3'];
const POSE_KEYS = ['na', 'ni', 'fa', 'fi', 'nl', 'fl', 'tor', 'lean', 'drop', 'nlz', 'flz', 'tw', 'hd', 'ns', 'fs'] as const;

interface Ctrl {
  x: number;
  y: number;
  guard: boolean;
  press: Press | null;
  n: number; // id of the press (each button press is used once)
  sp: CtrlSp | null;
  motion: boolean;
  bk: boolean; // BLOCK tapped (breaker)
  bkN: number;
  dash: boolean; // DASH tapped
  dashN: number;
}
const NO_CTRL: Ctrl = { x: 0, y: 0, guard: false, press: null, n: 0, sp: null, motion: false, bk: false, bkN: 0, dash: false, dashN: 0 };

interface Pose {
  na: number; // near arm forward swing (negative = raised forward)
  ni: number; // near arm in/out
  fa: number;
  fi: number;
  nl: number; // near leg swing
  fl: number;
  tor: number; // torso pitch
  lean: number;
  drop: number;
  nlz: number; // leg spread (wide stances)
  flz: number;
  tw: number; // torso twist (hips and shoulders turn into a punch)
  hd: number; // head pitch (snaps back on hits)
  ns: number; // arm stretch at full extension (snap / smear)
  fs: number;
}
interface Fighter {
  idx: 0 | 1;
  name: string;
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
  str: number; // 0 light, 1 heavy (specials)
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
  airUsed: number;
  jabs: number;
  juggle: number;
  parryAt: number;
  prevToward: boolean;
  usedN: number;
  usedBk: number;
  spinA: number;
  justStarted: boolean;
  roundDamage: number;
  tx: number; // guest: snapshot targets
  ty: number;
  jumps: number;
  airDash: number;
  prevUp: boolean;
  usedDash: number;
  squash: number;
  flash: number;
  swooshed: boolean;
  prevSt: St;
  mats: { m: THREE.MeshStandardMaterial; c: THREE.Color; i: number }[];
  blob: THREE.Mesh;
  holder: THREE.Group;
  inst: ReturnType<typeof create3DAvatar>;
  pose: Pose;
  wind: THREE.Mesh;
  aura: THREE.Sprite;
  style: Style;
  walkPh: number;
  lastX: number;
  loops: number;
  sc: number;
  streak: number;
  streakT: number;
  rankHit: number;
  stunG: number;
  stunCool: number;
  dizzyT: number;
  wallB: number;
  beamTick: number;
  beamHits: number;
  hands: THREE.Object3D[];
  beam: THREE.Group;
  beamCore: THREE.Mesh;
  beamOuter: THREE.Mesh;
  beamTip: THREE.Sprite;
  beamRoot: THREE.Sprite;
  orb: THREE.Sprite;
  stars: THREE.Group;
  streakM: THREE.Mesh;
  streakMat: THREE.MeshBasicMaterial;
  /** COMBO MODE seconds left */
  cm: number;
  /** button stack: presses queued during COMBO MODE, fired as each hit connects */
  cmQ: Btn[];
  cmN: number;
  cmHits: number;
  /** walk velocity (eases in and out — no instant starts/stops) */
  wv: number;
}
interface Ball {
  id: number;
  kind: 0 | 1; // 0 fireball · 1 energy bomb
  x: number;
  y: number;
  vy: number;
  dir: number;
  str: number;
  owner: Fighter;
  core: THREE.Mesh;
  glow: THREE.Sprite;
  shell: THREE.Mesh | null;
  alive: boolean;
}
type Ev =
  | ['spark', number, number, number, number, number]
  | ['ring', number, number, number, number]
  | ['dust', number, number]
  | ['impact', number, number, number, number]
  | ['snd', string, number?, number?]
  | ['ban', string, string]
  | ['flash', number]
  | ['kick', number]
  | ['sfx', number, number, SfxKind, string?, string?]
  | ['pts', number, number, number, number, string?]
  | ['hap', number, string]
  | ['puff', number, number, number]
  | ['vo', string]
  | ['ann', string, AnnTone, string?]
  | ['cut', number, string, string, string]
  | ['vs', string, string, string]
  | ['hs', number, number, number, number]
  | ['boom', number, number, number]
  | ['fin', number, number, number] // finisher cinematic: kind 1-3, winner idx, loser idx
  | ['cm', number, number] // COMBO MODE: fighter idx, on (1) / off (0)
  | ['cin', number, number, number]; // cinematic: 0 impact (smash zoom + impact frame) / 1 speed lines · x · power 0..1

type CamMode = 'dynamic' | 'free' | 'classic';
const CAM_MODES: CamMode[] = ['dynamic', 'free', 'classic'];
const CAM_LABEL: Record<CamMode, string> = { dynamic: '🎥 3D', free: '🔄 360°', classic: '🎞 2D' };

const INITIAL_HUD = {
  score: 0,
  hp0: 100,
  tr0: 100,
  hp1: 100,
  tr1: 100,
  m0: 0,
  m1: 0,
  time: ROUND_S,
  round: 1,
  tb: false,
  w0: 0,
  w1: 0,
  n0: 'YOU',
  n1: FOES[0].name,
  c0: 0,
  c1: 0,
  level: 1,
  stage: STAGE_NAMES.street,
  you: 0,
  canBreak: false,
  fighting: false,
  wait: '' as string,
  link: '' as string,
  rk0: '' as string, // combo rank word under the counter
  rk1: '' as string,
  st0: 0, // combo streak (combos in a row)
  st1: 0,
  ko0: false, // low health (KO badge flashes)
  cmOn: false, // my COMBO MODE is on
  cmLeft: 0, // 0..1
  cmQ: 0, // buttons stacked
  foeCm: false,
  meter: 0,
  fin: false, // the loser is dazed and it's my finisher to do
  doomed: false, // I'm the dazed one
};

export default function StreetClash3DGame({ avatar, onFinish, seed, rival, match, onExit }: GameProps) {
  const stableAvatar = useStructuralMemo(avatar);
  const extras = useContext(MatchExtrasContext);
  const versus = extras?.versus ?? null;
  const versusRef = useLatest(versus);
  const onFinishRef = useLatest(onFinish);
  const onLiveScoreRef = useLatest(extras?.onLiveScore);
  const seedRef = useLatest(seed);
  const popups = useRef<PopupApi | null>(null);
  const [phase, setPhase] = useState<'ready' | 'playing' | 'over'>('ready');
  const [showMoves, setShowMoves] = useState(false);
  const [hud, pushHud] = useThrottledHud({ ...INITIAL_HUD, you: versus && !versus.host ? 1 : 0 }, 66);
  // the stick and keys are held; buttons are time-stamped presses (a short input buffer)
  const input = useRef({
    sx: 0,
    sy: 0,
    kl: false,
    kr: false,
    ku: false,
    kd: false,
    block: false,
    kblock: false,
    press: null as Press | null,
    pressT: -9,
    n: 0,
    lpT: -9,
    lkT: -9,
    sp: null as CtrlSp | null,
    spT: -9,
    bkT: -9,
    bkN: 0,
    dashT: -9,
    dashN: 0,
    gx: 0, // gamepad
    gy: 0,
    gblock: false,
    clock: 0,
    dirs: [] as { x: number; y: number; t: number }[],
    // camera: 'dynamic' (3D swings), 'free' (drag to orbit 360°), 'classic' (flat side view)
    cam: 'dynamic' as CamMode,
    speed: 'turbo' as SpeedMode,
    yaw: 0,
    pitch: 0.06,
    dragYaw: 0,
    dragPitch: 0,
    flip: 1, // stick left/right flips when the camera is round the other side
  });
  const api = useRef({ start: () => {} });
  const fxHost = useRef<HTMLDivElement | null>(null);

  const [autoMoves, setAutoMoves] = useState(false);
  const [cam, setCam] = useState<CamMode>(() => {
    try {
      const v = localStorage.getItem('ra.clash.cam') as CamMode | null;
      return v && CAM_MODES.includes(v) ? v : 'dynamic';
    } catch {
      return 'dynamic';
    }
  });
  const [speedMode, setSpeedMode] = useState<SpeedMode>(() => {
    try {
      return localStorage.getItem('ra.clash.speed') === 'normal' ? 'normal' : 'turbo';
    } catch {
      return 'turbo';
    }
  });
  const toggleSpeed = useCallback(() => {
    const next: SpeedMode = input.current.speed === 'turbo' ? 'normal' : 'turbo';
    input.current.speed = next;
    setSpeedMode(next);
    try {
      localStorage.setItem('ra.clash.speed', next);
    } catch {}
  }, []);
  const [ctlScale, setCtlScale] = useState(() => (typeof window === 'undefined' ? 1 : THREE.MathUtils.clamp(Math.min(window.innerWidth, window.innerHeight) / (window.innerWidth > window.innerHeight ? 440 : 390), 0.8, 1.45)));
  useEffect(() => {
    // controls scale with the screen: small phones, big phones, tablets, desktop, landscape
    const fit = () => setCtlScale(THREE.MathUtils.clamp(Math.min(window.innerWidth, window.innerHeight) / (window.innerWidth > window.innerHeight ? 440 : 390), 0.8, 1.45));
    window.addEventListener('resize', fit);
    window.addEventListener('orientationchange', fit);
    return () => {
      window.removeEventListener('resize', fit);
      window.removeEventListener('orientationchange', fit);
    };
  }, []);

  const startGame = useCallback(() => {
    api.current.start();
    setPhase('playing');
    // the move list shows as the game starts and tucks away when the first round's FIGHT! begins
    setShowMoves(true);
    setAutoMoves(true);
  }, []);
  const surface = useSwipe({
    onTap: () => {
      const inp = input.current;
      inp.press = 'lp';
      inp.pressT = inp.clock;
      inp.n += 1;
    },
    // 360° camera: drag the empty screen to orbit round the fight
    onDrag: (s, ph) => {
      const inp = input.current;
      if (inp.cam !== 'free') return;
      if (ph === 'start') {
        inp.dragYaw = inp.yaw;
        inp.dragPitch = inp.pitch;
      } else {
        inp.yaw = inp.dragYaw - s.dx * 0.012;
        inp.pitch = THREE.MathUtils.clamp(inp.dragPitch + s.dy * 0.004, -0.05, 0.75);
      }
    },
  });
  const cycleCam = useCallback(() => {
    const inp = input.current;
    const next = CAM_MODES[(CAM_MODES.indexOf(inp.cam) + 1) % CAM_MODES.length];
    inp.cam = next;
    if (next === 'free') {
      inp.yaw = 0.35;
      inp.pitch = 0.12;
    }
    setCam(next);
    try {
      localStorage.setItem('ra.clash.cam', next);
    } catch {}
    haptic('tap');
  }, []);

  const { hostRef } = useGameEngine(
    {
      background: 0x0c0a1d,
      fog: { color: 0x0c0a1d, density: 0.018 },
      camera: { fov: 50, near: 0.1, far: 220, position: [0, 1.6, 6], lookAt: [0, 1.15, 0] },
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
      const pv = new THREE.Vector3(); // scratch origin for particle bursts (emit copies it)
      const vs = versusRef.current;
      const isVersus = !!vs;
      const isHost = !vs || vs.host;
      const isGuest = !!vs && !vs.host;
      const you = isGuest ? 1 : 0;

      // ================= lights, floor, crowd (shared by every stage) =================
      const hemi = new THREE.HemisphereLight(0xc4b5fd, 0x1e1b4b, 0.7);
      const key = new THREE.DirectionalLight(0xffffff, 1.6);
      key.position.set(3, 8, 6);
      key.castShadow = quality.shadows;
      key.shadow.mapSize.set(quality.tier === 'high' ? 2048 : 1024, quality.tier === 'high' ? 2048 : 1024);
      Object.assign(key.shadow.camera, { left: -8, right: 8, top: 6, bottom: -2 });
      const lampA = new THREE.PointLight(0xf472b6, 18, 14, 1.6);
      lampA.position.set(-4, 3.2, -1.5);
      const lampB = new THREE.PointLight(0x22d3ee, 18, 14, 1.6);
      lampB.position.set(4, 3.2, -1.5);
      // effect lights exist from the start (adding lights later would recompile every shader mid-fight)
      const impactLight = new THREE.PointLight(0xffd27a, 0, 6, 2);
      const ballLights = [new THREE.PointLight(0x38bdf8, 0, 5, 2), new THREE.PointLight(0xf97316, 0, 5, 2)];
      scene.add(hemi, key, lampA, lampB, impactLight, ...ballLights);
      const floorMat = engine.own(new THREE.MeshStandardMaterial({ color: 0x1b1b2b, roughness: 0.32, metalness: 0.3 }));
      const floor = new THREE.Mesh(engine.own(new THREE.PlaneGeometry(80, 30)), floorMat);
      floor.rotation.x = -Math.PI / 2;
      floor.receiveShadow = quality.shadows;
      scene.add(floor);
      // a soft contact shadow under each fighter (depth on every quality tier) and a rim light from behind
      const blobC = document.createElement('canvas');
      blobC.width = blobC.height = 64;
      {
        const g = blobC.getContext('2d')!;
        const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        gr.addColorStop(0, 'rgba(0,0,0,0.55)');
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr;
        g.fillRect(0, 0, 64, 64);
      }
      const blobMat = engine.own(new THREE.MeshBasicMaterial({ map: engine.own(new THREE.CanvasTexture(blobC)), transparent: true, depthWrite: false }));
      const blobGeo = engine.own(new THREE.PlaneGeometry(1.5, 0.9));
      const rim = new THREE.DirectionalLight(0x22d3ee, 1.4);
      rim.position.set(0, 4, -7);
      scene.add(rim);
      const motes = (() => {
        const n = quality.tier === 'low' ? 60 : 160;
        const pos = new Float32Array(n * 3);
        const r = mulberry32(9);
        for (let i = 0; i < n; i++) {
          pos[i * 3] = (r() - 0.5) * 14;
          pos[i * 3 + 1] = r() * 4.5;
          pos[i * 3 + 2] = (r() - 0.5) * 7;
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        const m = new THREE.Points(engine.own(g), engine.own(new THREE.PointsMaterial({ color: 0xffffff, size: 0.04, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending })));
        scene.add(m);
        return m;
      })();
      const crowdMat = engine.own(new THREE.MeshStandardMaterial({ color: 0x0b0a16, roughness: 1 }));
      const crowdGeo = engine.own(new THREE.CapsuleGeometry(0.22, 0.8, 3, 8));
      const crowdHead = engine.own(new THREE.SphereGeometry(0.17, 10, 8));
      // one instanced mesh for the bodies and one for the heads: 2 draw calls instead of 72
      const CROWD_N = 36;
      const crowdBodies = new THREE.InstancedMesh(crowdGeo, crowdMat, CROWD_N);
      const crowdHeads = new THREE.InstancedMesh(crowdHead, crowdMat, CROWD_N);
      crowdBodies.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      crowdHeads.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      crowdBodies.frustumCulled = crowdHeads.frustumCulled = false;
      scene.add(crowdBodies, crowdHeads);
      const crowd: { position: THREE.Vector3; scale: number; visible: boolean }[] = [];
      const cr = mulberry32(5);
      for (let i = 0; i < CROWD_N; i++) {
        // two rows: behind the fight, and on the near side (only seen when the camera swings round)
        crowd.push({ position: new THREE.Vector3(-9 + (i % 18) + cr() * 0.5, 0.18, i < 18 ? -3.2 - cr() * 0.8 : 3.4 + cr() * 0.8), scale: 0.9 + cr() * 0.25, visible: true });
      }
      const cM = new THREE.Matrix4();
      const cS = new THREE.Vector3();
      const cP = new THREE.Vector3();
      const cQ = new THREE.Quaternion();
      const drawCrowd = () => {
        for (let i = 0; i < CROWD_N; i++) {
          const c = crowd[i];
          const sc = c.visible ? c.scale : 0;
          cS.setScalar(sc);
          cP.set(c.position.x, c.position.y + 0.8 * sc, c.position.z);
          cM.compose(cP, cQ, cS);
          crowdBodies.setMatrixAt(i, cM);
          cP.y = c.position.y + 1.5 * sc;
          cM.compose(cP, cQ, cS);
          crowdHeads.setMatrixAt(i, cM);
        }
        crowdBodies.instanceMatrix.needsUpdate = true;
        crowdHeads.instanceMatrix.needsUpdate = true;
      };
      let cheer = 0;
      const stages = buildStages(engine);
      let stageId: StageId = 'street';
      let look = stages.look('street');
      const setStage = (id: StageId) => {
        stageId = id;
        look = stages.look(id);
        stages.set(id);
        (scene.background as THREE.Color).setHex(look.bg);
        const fog = scene.fog as THREE.FogExp2 | null;
        if (fog) {
          fog.color.setHex(look.fog);
          fog.density = look.density;
        }
        hemi.color.setHex(look.sky);
        hemi.groundColor.setHex(look.ground);
        key.color.setHex(look.key);
        lampA.color.setHex(look.a);
        lampB.color.setHex(look.b);
        rim.color.setHex(look.b);
        (motes.material as THREE.PointsMaterial).color.setHex(look.a);
        floorMat.color.setHex(look.floor);
        crowdMat.color.setHex(look.crowd);
        pushHud({ stage: STAGE_NAMES[id] }, true);
      };
      setStage('street');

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
      const ringGeo = engine.own(new THREE.RingGeometry(0.28, 0.4, 36));
      const rings = Array.from({ length: 12 }, () => {
        const mat = engine.own(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
        const m = new THREE.Mesh(ringGeo, mat);
        m.visible = false;
        scene.add(m);
        return { m, mat, t: 1, grow: 4 };
      });
      let ringIdx = 0;
      const ballGeo = engine.own(new THREE.SphereGeometry(0.2, 16, 12));
      const coreMats = [engine.own(new THREE.MeshBasicMaterial({ color: 0xe0faff })), engine.own(new THREE.MeshBasicMaterial({ color: 0xfff1e0 }))];
      const glowMats = [glowMat(0x38bdf8), glowMat(0xf97316)];
      const windGeo = engine.own(new THREE.TorusGeometry(0.75, 0.05, 6, 40));
      // kick arcs: a crescent swoosh along the kick
      const arcGeo = engine.own(new THREE.RingGeometry(0.5, 0.78, 28, 1, 0, Math.PI * 0.8));
      const arcs = Array.from({ length: 4 }, () => {
        const mat = engine.own(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
        const m = new THREE.Mesh(arcGeo, mat);
        m.visible = false;
        scene.add(m);
        return { m, mat, t: 1 };
      });
      let arcIdx = 0;
      const swoosh = (f: Fighter, heavy: boolean, low: boolean, high: boolean) => {
        const a = arcs[arcIdx++ % arcs.length];
        a.m.position.set(f.x + f.face * 0.45, f.y + (low ? 0.45 : high ? 1.25 : 0.95), 0.25);
        a.m.rotation.set(0, f.face > 0 ? 0 : Math.PI, low ? -0.9 : -0.35);
        a.m.scale.setScalar(heavy ? 1.25 : 0.95);
        a.mat.color.setHex(f.idx === 0 ? 0xbae6fd : 0xfed7aa);
        a.t = 0;
        a.m.visible = true;
      };
      // ---- classic hit sparks: a bright starburst sprite that flashes at the point of impact
      const starC = document.createElement('canvas');
      starC.width = starC.height = 128;
      {
        const g = starC.getContext('2d')!;
        g.translate(64, 64);
        const rays = 10;
        g.beginPath();
        for (let i = 0; i < rays * 2; i++) {
          const r = i % 2 === 0 ? 62 : 16 + (i % 4) * 3;
          const a = (i / (rays * 2)) * Math.PI * 2;
          g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        g.closePath();
        const gr = g.createRadialGradient(0, 0, 0, 0, 0, 62);
        gr.addColorStop(0, 'rgba(255,255,255,1)');
        gr.addColorStop(0.35, 'rgba(255,255,255,0.95)');
        gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr;
        g.fill();
      }
      const starTex = engine.own(new THREE.CanvasTexture(starC));
      const hitSparks = Array.from({ length: 8 }, () => {
        const mat = engine.own(new THREE.SpriteMaterial({ map: starTex, color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false }));
        const sp = new THREE.Sprite(mat);
        sp.visible = false;
        sp.renderOrder = 5;
        scene.add(sp);
        return { sp, mat, t: 1, big: 1 };
      });
      let hsIdx = 0;
      // ---- energy bomb + dragon beam resources
      const bombGeo = engine.own(new THREE.SphereGeometry(0.34, 20, 16));
      const shellGeo = engine.own(new THREE.IcosahedronGeometry(0.5, 1));
      const bombCoreMats = [engine.own(new THREE.MeshBasicMaterial({ color: 0xf5f3ff, toneMapped: false })), engine.own(new THREE.MeshBasicMaterial({ color: 0xfff7ed, toneMapped: false }))];
      const shellMats = [0x8b5cf6, 0xf97316].map((c) => engine.own(new THREE.MeshBasicMaterial({ color: c, wireframe: true, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false })));
      const bombGlowMats = [glowMat(0xa78bfa), glowMat(0xfb923c)];
      const beamGeo = engine.own(new THREE.CylinderGeometry(1, 1, 1, 20, 1, true));
      beamGeo.rotateZ(Math.PI / 2); // lies along x
      beamGeo.translate(0.5, 0, 0); // starts at the hands, grows forward
      const streakGeo = engine.own(new THREE.CylinderGeometry(0.02, 0.11, 1, 8, 1, true));
      streakGeo.translate(0, 0.5, 0);
      const starGeo = engine.own(new THREE.OctahedronGeometry(0.07, 0));
      const starMat = engine.own(new THREE.MeshBasicMaterial({ color: 0xfde047, toneMapped: false }));
      const birdMat = engine.own(new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
      // ---- finisher effects: shatter cubes (instanced), a fire pillar, a lightning bolt
      const SHARDS = 90;
      const shardGeo = engine.own(new THREE.BoxGeometry(0.13, 0.13, 0.13));
      const shardMat = engine.own(new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.1, emissive: 0x220a00, emissiveIntensity: 0.6 }));
      const shards = new THREE.InstancedMesh(shardGeo, shardMat, SHARDS);
      shards.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      shards.frustumCulled = false;
      shards.count = 0;
      scene.add(shards);
      const shd = Array.from({ length: SHARDS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), life: 0 }));
      const shM = new THREE.Matrix4();
      const shQ = new THREE.Quaternion();
      const shS = new THREE.Vector3();
      const shC = new THREE.Color();
      let shardT = 0;
      /** The loser breaks apart into blocks in his own colours (cartoon, no gore). */
      const spawnShatter = (f: Fighter, burn: number) => {
        const cols = f.mats.map((x) => x.m.color);
        for (let i = 0; i < SHARDS; i++) {
          const s2 = shd[i];
          s2.p.set(f.x + (Math.random() - 0.5) * 0.7, f.y + 0.2 + Math.random() * 2.1, (Math.random() - 0.5) * 0.5);
          const up = f.y > 1.5 ? 0 : 3;
          s2.v.set((Math.random() - 0.5) * 7, up + Math.random() * 6, (Math.random() - 0.5) * 5);
          s2.r.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
          s2.w.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
          s2.life = 2.4 + Math.random() * 0.8;
          shC.copy(cols[i % Math.max(1, cols.length)] ?? shC.set(0xffffff));
          if (burn > 0) shC.lerp(new THREE.Color(burn === 1 ? 0x1c1917 : 0xe0f2fe), 0.35 + Math.random() * 0.4);
          shards.setColorAt(i, shC);
        }
        if (shards.instanceColor) shards.instanceColor.needsUpdate = true;
        shards.count = SHARDS;
        shardT = 3.4;
      };
      const stepShards = (dt: number) => {
        if (shardT <= 0) return;
        shardT -= dt;
        for (let i = 0; i < SHARDS; i++) {
          const s2 = shd[i];
          s2.life -= dt;
          s2.v.y -= 18 * dt;
          s2.p.addScaledVector(s2.v, dt);
          if (s2.p.y < 0.07) {
            s2.p.y = 0.07;
            s2.v.y *= -0.35;
            s2.v.x *= 0.7;
            s2.v.z *= 0.7;
            s2.w.multiplyScalar(0.8);
          }
          s2.r.x += s2.w.x * dt;
          s2.r.y += s2.w.y * dt;
          s2.r.z += s2.w.z * dt;
          shQ.setFromEuler(s2.r);
          shS.setScalar(Math.max(0, Math.min(1, s2.life)));
          shM.compose(s2.p, shQ, shS);
          shards.setMatrixAt(i, shM);
        }
        shards.instanceMatrix.needsUpdate = true;
        if (shardT <= 0) shards.count = 0;
      };
      const pillarGeo = engine.own(new THREE.CylinderGeometry(1, 1.3, 1, 24, 1, true));
      pillarGeo.translate(0, 0.5, 0);
      const pillar = new THREE.Group();
      const pillarOuter = new THREE.Mesh(pillarGeo, engine.own(new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })));
      const pillarInner = new THREE.Mesh(pillarGeo, engine.own(new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })));
      pillar.add(pillarOuter, pillarInner);
      pillar.visible = false;
      scene.add(pillar);
      const boltMat = engine.own(new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      const boltGeo = engine.own(new THREE.BoxGeometry(0.09, 1, 0.09));
      boltGeo.translate(0, 0.5, 0);
      const bolt = new THREE.Group();
      const boltSegs = Array.from({ length: 9 }, () => {
        const m = new THREE.Mesh(boltGeo, boltMat);
        bolt.add(m);
        return m;
      });
      const boltGlow = new THREE.Sprite(glowMat(0x93c5fd));
      boltGlow.scale.setScalar(3);
      bolt.add(boltGlow);
      bolt.visible = false;
      scene.add(bolt);
      const bA = new THREE.Vector3();
      const bB = new THREE.Vector3();
      /** A jagged bolt from the sky down to (x, y). */
      const drawBolt = (x: number, y: number) => {
        bolt.visible = true;
        let px = x + (Math.random() - 0.5) * 1.5;
        let py = 11;
        for (let i = 0; i < boltSegs.length; i++) {
          const k = (i + 1) / boltSegs.length;
          const nx = i === boltSegs.length - 1 ? x : x + (Math.random() - 0.5) * 1.2 * (1 - k);
          const ny = 11 - (11 - y) * k;
          bA.set(px, py, 0.4);
          bB.set(nx, ny, 0.4);
          const seg = boltSegs[i];
          seg.position.copy(bB);
          dirV2.subVectors(bA, bB);
          const len = dirV2.length();
          seg.quaternion.setFromUnitVectors(upV2, dirV2.divideScalar(len || 1));
          seg.scale.set(1.4 - k * 0.6, len, 1.4 - k * 0.6);
          px = nx;
          py = ny;
        }
        boltGlow.position.set(x, y, 0.5);
      };
      const upV2 = new THREE.Vector3(0, 1, 0);
      const dirV2 = new THREE.Vector3();

      const explosion = (x: number, y: number, color: number) => {
        particles.emit(pv.set(x, y, 0.3), color, { count: 46, speed: 7, life: 0.6, gravity: 2 });
        particles.emit(pv.set(x, y, 0.3), 0xffffff, { count: 18, speed: 9, life: 0.35, gravity: 0 });
        particles.emit(pv.set(x, Math.max(0.1, y - 0.4), 0.2), 0x52525b, { count: 24, speed: 2.4, life: 0.9, gravity: -1.2, spread: 0.7 });
        for (const [c, g] of [[color, 9], [0xffffff, 6], [0xfde047, 12]] as [number, number][]) {
          const r = rings[ringIdx++ % rings.length];
          r.m.position.set(x, y, 0.35);
          r.m.scale.setScalar(0.4);
          r.mat.color.setHex(c);
          r.t = 0;
          r.grow = g;
          r.m.visible = true;
        }
        impactLight.position.set(x, y, 0.8);
        impactLight.color.setHex(color);
        impactLight.intensity = 16;
        feel.kick(0.8);
        engine.flash(0.7);
      };

      // ---- comic SFX layer (DOM, over the canvas)
      let sfx: SfxLayer | null = null;
      if (fxHost.current) sfx = createSfxLayer(fxHost.current);
      const toScreen = (x: number, y: number): [number, number] => {
        const s = engine.toScreen(tmpV.set(x, y, 0));
        return [s.x, s.y];
      };

      // ---- events: effects run here and (when hosting a live fight) are sent to the guest
      const evq: Ev[] = [];
      const runEv = (e: Ev) => {
        switch (e[0]) {
          case 'spark':
            particles.emit(new THREE.Vector3(e[1], e[2], 0.3), e[3], { count: e[4], speed: e[5], life: 0.35 + e[5] * 0.04, gravity: 3 });
            break;
          case 'ring': {
            const r = rings[ringIdx++ % rings.length];
            r.m.position.set(e[1], e[2], 0.35);
            r.m.scale.setScalar(0.4);
            r.mat.color.setHex(e[3]);
            r.t = 0;
            r.grow = e[4];
            r.m.visible = true;
            break;
          }
          case 'dust':
            particles.emit(new THREE.Vector3(e[1], 0.08, 0.2), 0x8b7d6b, { count: e[2], speed: 1.6, life: 0.6, gravity: -0.4, spread: 0.6 });
            break;
          case 'puff':
            particles.emit(new THREE.Vector3(e[1], e[2], 0.2), e[3], { count: 26, speed: 2.2, life: 0.5, gravity: -1, spread: 0.5 });
            break;
          case 'impact':
            impactLight.position.set(e[1], e[2], 0.8);
            impactLight.color.setHex(e[3]);
            impactLight.intensity = 4 + e[4] * 6;
            break;
          case 'snd': {
            const [, n, a, b] = e;
            if (n === 'punch') sound.playPunch(!!a, !!b);
            else if (n === 'whiff') sound.playWhiff();
            else if (n === 'swish') sound.playSwish();
            else if (n === 'laser') sound.playLaser();
            else if (n === 'boom') sound.playExplosion(!!a);
            else if (n === 'thunk') sound.playThunk(a ?? 0.6);
            else if (n === 'bell') sound.playBell(a ?? 1);
            else if (n === 'beep') sound.playBeep(!!a);
            else if (n === 'buzzer') sound.playBuzzer();
            else if (n === 'combo') sound.playCombo(a ?? 3);
            else if (n === 'power') sound.playPowerup();
            else if (n === 'jump') sound.playJump();
            break;
          }
          case 'ban':
            popups.current?.banner(e[1], e[2]);
            break;
          case 'flash':
            engine.flash(e[1]);
            break;
          case 'kick':
            feel.kick(e[1]);
            break;
          case 'sfx': {
            const [x, y] = toScreen(e[1], e[2]);
            sfx?.pop(x, y, e[3], e[4], e[5]);
            break;
          }
          case 'pts':
            if (e[1] === you) {
              const [x, y] = toScreen(e[3], e[4]);
              popups.current?.pop(`+${e[2]}`, x, y, popStyle(e[2], e[5] as 'bonus' | 'gold' | 'jackpot' | undefined));
            }
            break;
          case 'hap':
            if (e[1] === you) haptic(e[2] as Parameters<typeof haptic>[0]);
            break;
          case 'vo':
            vo(e[1]);
            break;
          case 'ann':
            sfx?.announce(e[1], e[2], e[3]);
            break;
          case 'cut':
            sfx?.cutIn(e[2], e[3], e[1] as 0 | 1, e[4], e[1] === 0 ? '#6d28d9' : '#be123c');
            break;
          case 'vs':
            sfx?.versus(e[1], e[2], e[3]);
            break;
          case 'hs': {
            const h = hitSparks[hsIdx++ % hitSparks.length];
            h.sp.position.set(e[1], e[2], 0.5);
            h.mat.color.setHex(e[3]);
            h.mat.rotation = Math.random() * Math.PI;
            h.big = e[4];
            h.t = 0;
            h.sp.visible = true;
            break;
          }
          case 'boom':
            explosion(e[1], e[2], e[3]);
            break;
          case 'fin': {
            const nm = FINISHER_LIST[e[1] - 1]?.name ?? 'FINISHER';
            sfx?.cutIn(nm, e[1] === 1 ? '龍炎' : e[1] === 2 ? '天砕' : '雷撃', e[2] as 0 | 1, F[e[2]]?.name ?? '', '#b91c1c');
            if (isHost) {
              focus = F[e[3]] ?? null;
              focusT = 2.8;
            }
            break;
          }
          case 'cm':
            if (e[2]) fire(['ring', F[e[1]].x, 1.3, 0xe879f9, 8]);
            break;
          case 'cin':
            if (e[1] === 0) {
              // SMASH: the camera lunges at the hit and rolls; big ones get an anime impact frame
              camPunch = Math.max(camPunch, e[3]);
              camPunchX = e[2];
              camRoll = (Math.random() < 0.5 ? -1 : 1) * 0.07 * e[3];
              if (e[3] >= 0.6) sfx?.impact(e[3]);
              if (e[3] >= 0.45) sfx?.speed(e[3] * 0.7);
            } else sfx?.speed(e[3]);
            break;
        }
      };
      const fire = (e: Ev) => {
        runEv(e);
        if (isVersus && isHost) evq.push(e);
      };
      const snd = (n: string, a?: number, b?: number) => fire(['snd', n, a, b]);
      const ban = (text: string, color: string) => fire(['ban', text, color]);

      // ================= fighters =================
      const POSE0: Pose = { na: -1.0, ni: 0.6, fa: -0.8, fi: 0.65, nl: -0.35, fl: 0.35, tor: 0.16, lean: 0, drop: 0, nlz: 0, flz: 0, tw: 0, hd: 0, ns: 1, fs: 1 };
      /**
       * Fighting stances — the idle pose each style settles into, how it bobs, how it walks.
       *  karate: low, wide, lead fist out, rear fist chambered at the hip (the classic shoto stance)
       *  boxer:  tall, high guard by the chin, quick springy bounce
       *  kungfu: deep crouch, open hands staggered, slow sway
       */
      const STANCE: Record<Style, { p: Pose; bob: number; amp: number; walk: number }> = {
        karate: { p: { na: -1.35, ni: 0.45, fa: -0.55, fi: 0.8, nl: -0.5, fl: 0.5, tor: 0.22, lean: 0.04, drop: 0.12, nlz: 0.08, flz: 0.1, tw: 0.25, hd: -0.05, ns: 1, fs: 1 }, bob: 4.2, amp: 0.035, walk: 7 },
        boxer: { p: { na: -1.75, ni: 0.75, fa: -1.6, fi: 0.95, nl: -0.25, fl: 0.25, tor: 0.12, lean: 0.03, drop: 0.04, nlz: 0.03, flz: 0.04, tw: 0.1, hd: 0.08, ns: 1, fs: 1 }, bob: 8.5, amp: 0.045, walk: 9 },
        kungfu: { p: { na: -1.15, ni: 0.2, fa: -1.45, fi: 0.4, nl: -0.7, fl: 0.6, tor: 0.3, lean: 0.06, drop: 0.2, nlz: 0.14, flz: 0.12, tw: 0.35, hd: -0.1, ns: 1, fs: 1 }, bob: 3.2, amp: 0.04, walk: 6 },
      };
      const makeFighter = (cfg: AvatarConfig, idx: 0 | 1, name: string, style: Style): Fighter => {
        const inst = create3DAvatar(cfg);
        const holder = new THREE.Group();
        holder.rotation.order = 'ZYX'; // leans and flips stay in the screen plane whichever way he faces
        inst.group.scale.setScalar(SCALE);
        inst.group.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) o.castShadow = quality.shadows;
        });
        holder.add(inst.group);
        const wind = new THREE.Mesh(windGeo, engine.own(new THREE.MeshBasicMaterial({ color: idx === 0 ? 0x7dd3fc : 0xfdba74, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false })));
        wind.rotation.x = Math.PI / 2;
        wind.position.y = 0.6;
        wind.visible = false;
        holder.add(wind);
        const aura = new THREE.Sprite(glowMat(idx === 0 ? 0xa78bfa : 0xf43f5e));
        aura.scale.set(3.2, 3.6, 1);
        aura.position.set(0, 1.1, -0.4);
        aura.visible = false;
        holder.add(aura);
        scene.add(holder);
        // chunky fists (old-school fighter proportions): the hand spheres at the end of each arm
        const hands: THREE.Object3D[] = [];
        for (const arm of [inst.leftArm, inst.rightArm])
          for (const ch of arm.children)
            if ((ch as THREE.Mesh).isMesh && ch.position.y < -0.5 && (ch as THREE.Mesh).geometry.type === 'SphereGeometry') {
              ch.scale.multiplyScalar(1.4);
              hands.push(ch);
            }
        // DRAGON BEAM: white-hot core inside a coloured sheath, a flare at the hands and one at the tip
        const beam = new THREE.Group();
        const beamCol = idx === 0 ? 0x2563eb : 0xdb2777;
        const beamCore = new THREE.Mesh(beamGeo, engine.own(new THREE.MeshBasicMaterial({ color: idx === 0 ? 0xe0f2fe : 0xfce7f3, transparent: true, depthWrite: false })));
        const beamOuter = new THREE.Mesh(beamGeo, engine.own(new THREE.MeshBasicMaterial({ color: beamCol, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })));
        const beamTip = new THREE.Sprite(glowMat(beamCol));
        const beamRoot = new THREE.Sprite(glowMat(0xffffff));
        beam.add(beamOuter, beamCore, beamTip, beamRoot);
        beam.visible = false;
        scene.add(beam);
        // charging orb (beam super + energy bomb)
        const orb = new THREE.Sprite(glowMat(idx === 0 ? 0x93c5fd : 0xfda4af));
        orb.visible = false;
        scene.add(orb);
        // dizzy: stars and little birds circling his head
        const stars = new THREE.Group();
        for (let i = 0; i < 5; i++) {
          const m = new THREE.Mesh(starGeo, i % 2 ? birdMat : starMat);
          const a = (i / 5) * Math.PI * 2;
          m.position.set(Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42);
          stars.add(m);
        }
        stars.visible = false;
        scene.add(stars);
        // punch streak: a tapered light trail from shoulder to fist on fast strikes
        const streakMat = engine.own(new THREE.MeshBasicMaterial({ color: idx === 0 ? 0xe0f2fe : 0xffe4e6, toneMapped: false, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
        const streakM = new THREE.Mesh(streakGeo, streakMat);
        streakM.visible = false;
        scene.add(streakM);
        const mats: Fighter['mats'] = [];
        inst.group.traverse((o) => {
          const mm = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
          if (mm && 'emissive' in mm && mm.emissive && !mats.some((x) => x.m === mm)) mats.push({ m: mm, c: mm.emissive.clone(), i: mm.emissiveIntensity ?? 1 });
        });
        const blob = new THREE.Mesh(blobGeo, blobMat);
        blob.rotation.x = -Math.PI / 2;
        blob.renderOrder = 1;
        scene.add(blob);
        return {
          idx, name, x: 0, y: 0, vx: 0, vy: 0, face: 1, hp: 100, trail: 100, trailT: 0, meter: 0, wins: 0, st: 'intro', t: 0, move: null, str: 0, connected: false, fired: false, launched: false,
          hitT: 0, hits: 0, motion: false, stun: 0, lowHit: false, invul: 0, guard: false, crouchHold: false, combo: 0, comboBy: null, dashDir: 0, airUsed: 0, jabs: 0, juggle: 0, parryAt: -9,
          prevToward: false, usedN: -1, usedBk: -1, spinA: 0, justStarted: false, roundDamage: 0, tx: 0, ty: 0, jumps: 0, airDash: 0, prevUp: false, usedDash: -1, squash: 0, flash: 0, swooshed: false, prevSt: 'intro', mats, blob, holder, inst, pose: { ...STANCE[style].p }, wind, aura,
          style, walkPh: 0, lastX: 0, loops: 0, sc: 0, streak: 0, streakT: -99, rankHit: 0, stunG: 0, stunCool: 0, dizzyT: 0, wallB: 0, beamTick: 0, beamHits: 0, hands, beam, beamCore, beamOuter, beamTip, beamRoot, orb, stars, streakM, streakMat,
          cm: 0, cmQ: [], cmN: -1, cmHits: 0, wv: 0,
        };
      };
      const foeConfigFor = (i: number): AvatarConfig => ({ ...stableAvatar, eyewearId: 'none', backId: 'none', trailId: 'none', expression: 'fierce', ...FOES[i % FOES.length].cfg }) as AvatarConfig;
      const oppAvatar = vs?.opp.avatar ? ({ ...vs.opp.avatar } as AvatarConfig) : null;
      // In a live fight the host is P1 (left) and the guest P2 (right) on both screens.
      const p1Cfg = isGuest ? (oppAvatar ?? foeConfigFor(3)) : stableAvatar;
      const p2Cfg = isVersus ? (isGuest ? stableAvatar : (oppAvatar ?? foeConfigFor(3))) : foeConfigFor(0);
      // you fight karate-style (the classic); arcade foes rotate through the three stances; live: boxer
      const F: [Fighter, Fighter] = [
        makeFighter(p1Cfg, 0, vs ? (isGuest ? vs.opp.name : vs.you.name) : 'YOU', 'karate'),
        makeFighter(p2Cfg, 1, vs ? (isGuest ? vs.you.name : vs.opp.name) : FOES[0].name, isVersus ? 'boxer' : STYLES[1]),
      ];
      const setFoe = (lvl: number) => {
        const old = F[1];
        scene.remove(old.holder, old.blob, old.beam, old.orb, old.stars, old.streakM);
        old.inst.dispose?.();
        F[1] = makeFighter(foeConfigFor(lvl), 1, foeName(lvl), STYLES[(lvl + 1) % STYLES.length]);
      };
      const other = (f: Fighter) => F[1 - f.idx];
      pushHud({ n0: F[0].name, n1: F[1].name }, true);

      // ================= game state =================
      let rng = mulberry32(1);
      const books: [ScoreBook, ScoreBook] = [new ScoreBook(), new ScoreBook()];
      let playing = false;
      let fighting = false;
      let level = 0;
      let round = 1;
      let tiebreak = false;
      let roundT = ROUND_S;
      let clock = 0;
      let hitStop = 0;
      let timeScale = 1;
      let slowT = 0;
      let freeze = 0;
      let freezeBy: Fighter | null = null;
      let focus: Fighter | null = null;
      let focusT = 0;
      let dim = 0;
      let between = 0;
      let afterBetween: (() => void) | null = null;
      let ballId = 0;
      let rushN = 0;
      let lastStage: StageId | null = null;
      let firstDone = false; // FIRST ATTACK awarded this round
      // FINISHER window: after the match-winning K.O. the loser stands dazed and the winner can
      // enter a finisher combination; if not, he just falls
      let finWin: Fighter | null = null;
      let finT = 0;
      let testFin = false;
      let camYaw = 0;
      let camPitch = 0.066;
      let camMid = 0;
      let camDist = 6;
      let camPunch = 0; // smash-zoom (decays)
      let camPunchX = 0;
      let camRoll = 0;
      let cine: { t: number; dur: number; from: number; sweep: number } | null = null;
      try {
        const saved = localStorage.getItem('ra.clash.cam') as CamMode | null;
        if (saved && CAM_MODES.includes(saved)) input.current.cam = saved;
        if (localStorage.getItem('ra.clash.speed') === 'normal') input.current.speed = 'normal';
      } catch {}
      let finished = false;
      const balls: Ball[] = [];
      const hist: { n: number; t: number }[] = [];
      let lastN = 5;
      // live fight
      let link: VersusLink | null = null;
      let localReady = false;
      let remoteReady = false;
      let vsStarted = false;
      let readyAt = 0;
      let snapT = 0;
      let lastSentCtrl = '';
      let ctrlSentAt = 0;
      let guestScore = 0;
      let remote: { c: Ctrl; at: number } = { c: NO_CTRL, at: -9 };
      let endMsg: { s: [number, number]; b: unknown; w: number; why: string } | null = null;

      const points = (i: number, parts: Record<string, number>, x: number, y: number, tone?: 'bonus' | 'gold' | 'jackpot') => {
        const raw = Object.values(parts).reduce((a, c) => a + c, 0);
        if (raw <= 0) return;
        const a = award(raw, {});
        books[i].record(a, parts);
        fire(['pts', i, a.total, x, y, tone]);
        if (i === you) pushHud({ score: books[i].score }, true);
      };

      const neutral = (f: Fighter) => f.st === 'stand' || f.st === 'crouch';
      const grounded = (f: Fighter) => f.y <= 0.0001;
      const juggled = (f: Fighter) => f.st === 'down' && !grounded(f) && f.juggle > 0;
      const hittable = (f: Fighter) => f.invul <= 0 && (juggled(f) || !['down', 'rise', 'ko', 'thrown', 'rushed', 'throwing', 'rush', 'win', 'intro'].includes(f.st));
      const facingTo = (f: Fighter, o: Fighter) => Math.sign(o.x - f.x) || f.face;
      const spark = (x: number, y: number, color: number, n: number, speed: number) => fire(['spark', x, y, color, n, speed]);

      const STREAK_WORD = ['', '', 'DOUBLE COMBO', 'TRIPLE COMBO', 'QUAD COMBO', 'PENTA COMBO'];
      const endCombo = (def: Fighter) => {
        const by = def.comboBy;
        const n = def.combo;
        def.combo = 0;
        def.comboBy = null;
        def.rankHit = 0;
        if (by) {
          by.loops = 0;
          by.sc = 0;
          if (by.cm > 0) endComboMode(by); // the combo dropped: COMBO MODE ends with it
        }
        if (by && n >= 3) {
          // MULTI-COMBOS: combos landed one after another (without getting hit) build a streak
          const streak = clock - by.streakT < STREAK_GAP ? by.streak + 1 : 1;
          by.streak = streak;
          by.streakT = clock;
          const parts: Record<string, number> = { Combos: Math.min(40, n - 2) };
          if (streak >= 2) parts['Combo streaks'] = Math.min(10, 2 * (streak - 1));
          points(by.idx, parts, def.x, 2.7, n >= 10 || streak >= 3 ? 'jackpot' : 'bonus');
          const sw = streak >= 2 ? (STREAK_WORD[streak] ?? `COMBO ×${streak}`) : '';
          fire(['sfx', def.x, 2.9, 'combo', sw ? `${n} HITS · ${sw}` : `${n} HITS`, sw ? '連続コンボ!' : undefined]);
          if (streak >= 2) fire(['vo', `combo:${streak === 2 ? 'Double combo' : streak === 3 ? 'Triple combo' : 'Combo streak'}`]);
          snd('combo', n);
        }
      };

      const MOTION_LABEL: Partial<Record<Move, string>> = { fireball: '↓↘→', upper: '→↓↘', spin: '↓↙←', bomb: '←↓→', rocket: '←→', slide: '↓→', teleport: '↓←', super: '↓↘→↓↘→ K', beam: '↓↘→↓↘→ P' };
      const SPECIAL_NAME: Partial<Record<Move, string>> = { fireball: 'KI FIREBALL', upper: 'RISING DRAGON', spin: 'WHIRLWIND', bomb: 'ENERGY BOMB', rocket: 'ROCKET FIST', slide: 'SLIDE KICK', teleport: 'SHADOW STEP' };
      const start = (f: Fighter, mv: Move, c: Ctrl) => {
        const jab = mv === 'lp' || mv === 'clp';
        const prev = f.st === 'attack' ? f.move : null;
        // chain bookkeeping: loops (heavy → light) and special cancels, per combo
        if (prev) {
          if ((MV[prev].rank ?? -1) >= 2 && (MV[mv].rank ?? 9) <= 1) {
            f.loops += 1;
            fire(['sfx', f.x, 2.7, 'combo', `LOOP ${f.loops}`, 'ループ!']);
          }
          if (MV[prev].special && MV[mv].special && !SUPERS.has(mv)) {
            f.sc += 1;
            fire(['sfx', f.x, 2.85, 'special', 'SPECIAL CANCEL', 'キャンセル!']);
          }
        } else if (other(f).comboBy !== f) {
          f.loops = 0;
          f.sc = 0;
        }
        f.jabs = jab && (prev === 'lp' || prev === 'clp') ? f.jabs + 1 : jab ? 1 : 0;
        f.st = 'attack';
        f.move = mv;
        f.t = 0;
        f.connected = false;
        f.fired = false;
        f.wv = 0;
        if (c.n) f.cmN = c.n; // the press that started this move isn't stacked again
        f.launched = false;
        f.hits = 0;
        f.hitT = 0;
        f.motion = c.motion && MV[mv].special === true;
        f.str = c.press === 'hp' || c.press === 'hk' ? 1 : 0;
        f.justStarted = true;
        if (c.n) f.usedN = c.n;
        if (MV[mv].air) f.airUsed += 1;
        if (mv === 'upper') f.invul = MV.upper.start + 0.12;
        if (mv === 'teleport') f.invul = MV.teleport.start + 0.05;
        if (SUPERS.has(mv)) {
          const beam = mv === 'beam';
          f.meter = 0;
          f.invul = beam ? MV.beam.start + 0.1 : 0.5;
          freeze = beam ? 0.6 : 0.6;
          freezeBy = f;
          f.aura.visible = true;
          f.vx = 0;
          snd('power');
          fire(['flash', 0.7]);
          // the cut-in: a band sweeps across the screen with the super's name, then vanishes
          fire(['cut', f.idx, beam ? 'DRAGON BEAM' : 'RUSH STORM', beam ? '龍撃波' : '乱舞', f.name]);
          fire(['cin', 1, f.x, 1]);
          fire(['vo', `shout:${f.idx}:${beam ? 'beamcharge' : 'rush'}`]);
          fire(['hap', f.idx, 'big']);
        } else if (MV[mv].rank !== undefined || mv === 'throw' || mv === 'rocket' || mv === 'rev') snd('whiff');
        else if (mv === 'spin' || mv === 'slide') snd('swish');
        if (MV[mv].special && !SUPERS.has(mv)) {
          fire(['vo', `shout:${f.idx}:${mv}`]);
          if (f.motion) fire(['sfx', f.x, 2.75, 'special', `${SPECIAL_NAME[mv] ?? ''} ${MOTION_LABEL[mv] ?? ''}`.trim(), '技!']);
        }
      };

      /** What the controls ask for right now (specials first). */
      const wanted = (f: Fighter, c: Ctrl, airborne: boolean): Move | null => {
        const o = other(f);
        if (c.n && c.n === f.usedN) return null;
        if (c.sp === 'cmode' || (c.sp && FINISHERS.has(c.sp))) return null; // handled in step()
        if (c.sp === 'super' || c.sp === 'beam') return f.meter >= 100 && !airborne ? c.sp : null;
        if (c.sp && !airborne) {
          if ((c.sp === 'fireball' || c.sp === 'bomb') && balls.some((b) => b.alive && b.owner === f)) return null;
          return c.sp;
        }
        if (!c.press) return null;
        if (c.press === 'throw') {
          const close = Math.abs(o.x - f.x) < MV.throw.range;
          const throwable = grounded(o) && o.invul <= 0 && (neutral(o) || o.st === 'blockstun' || (o.st === 'attack' && !!o.move && o.t < MV[o.move].start));
          if (!airborne && close && throwable && neutral(f)) return 'throw';
          return airborne ? 'jlp' : 'lp';
        }
        return normalFor(c.press, c.y < 0, airborne);
      };

      // ================= rounds & matches =================
      const killBall = (b: Ball) => {
        b.alive = false;
        scene.remove(b.core, b.glow);
        if (b.shell) scene.remove(b.shell);
      };
      type Act = Move | 'jumpin';
      const ai = { think: 0.5, plan: [] as { a: Act; str: number }[], guardT: 0, guardLow: false, sawAtk: false, sawJump: false, sawBall: false, moveX: 0, n: 1, broke: false, sawBeam: false, blockBeam: false, finTried: false };

      const placeFighters = () => {
        for (const [f, x] of [
          [F[0], -1.5],
          [F[1], 1.5],
        ] as const) {
          Object.assign(f, { x, y: 0, tx: x, ty: 0, vx: 0, vy: 0, face: x < 0 ? 1 : -1, hp: 100, trail: 100, trailT: 0, st: 'intro', t: 0, move: null, stun: 0, invul: 0, combo: 0, comboBy: null, roundDamage: 0, airUsed: 0, juggle: 0 });
          f.holder.rotation.set(0, f.face > 0 ? Math.PI / 2 - 0.3 : -Math.PI / 2 + 0.3, 0);
          Object.assign(f, { stunG: 0, stunCool: 0, dizzyT: 0, wallB: 0, loops: 0, sc: 0, rankHit: 0, streak: 0, streakT: -99, lastX: x, cm: 0, cmHits: 0, wv: 0 });
          f.cmQ.length = 0;
          f.aura.visible = false;
          f.wind.visible = false;
          f.beam.visible = false;
          f.orb.visible = false;
          f.stars.visible = false;
        }
        firstDone = false;
        finWin = null;
        finT = 0;
        // automated tests: one round from the match, foe nearly out (to reach a finisher quickly)
        if (testFin) {
          F[0].wins = Math.max(F[0].wins, 1);
          F[1].hp = 4;
        }
        for (const b of balls) killBall(b);
        balls.length = 0;
        Object.assign(ai, { think: 0.5, plan: [], guardT: 0, sawAtk: false, sawJump: false, sawBall: false, moveX: 0, broke: false });
      };

      const beginRound = () => {
        let tb = round >= 3 && F[0].wins === F[1].wins;
        if (process.env.NEXT_PUBLIC_RA_TEST_AUTH === '1') {
          try {
            if (localStorage.getItem('ra.clash.tiebreak')) tb = true;
          } catch {}
        }
        tiebreak = tb;
        setStage(tb ? 'harvest' : (lastStage ?? 'street'));
        placeFighters();
        roundT = ROUND_S;
        fighting = false;
        timeScale = 1;
        focus = null;
        if (tb) {
          fire(['flash', 0.5]);
          cheer = 2;
        }
        const final = !tb && F[0].wins === 1 && F[1].wins === 1;
        fire(['ann', tb ? 'TIEBREAKER' : final ? 'FINAL ROUND' : `ROUND ${round}`, 'round', tb ? 'HARVEST FEST' : undefined]);
        fire(['vo', tb ? 'tiebreak' : final ? 'final' : `round${Math.min(9, round)}`]);
        snd('bell', 1);
        fire(['sfx', 0, 2.6, 'round', '', tb ? '決着!' : '勝負!']);
        between = tb ? 1.9 : 1.5;
        // 3 · 2 · 1 · FIGHT! (the announcer yells it)
        const countdown = (n: number) => {
          if (n > 0) {
            fire(['ann', String(n), 'count']);
            fire(['vo', ['', 'one', 'two', 'three'][n]]);
            snd('beep', 0);
            between = 0.62;
            afterBetween = () => countdown(n - 1);
            return;
          }
          fighting = true;
          F[0].st = 'stand';
          F[1].st = 'stand';
          F[0].t = F[1].t = 0;
          fire(['ann', 'FIGHT!', 'fight']);
          fire(['vo', 'fight']);
          snd('beep', 1);
          fire(['flash', 0.4]);
          fire(['kick', 0.25]);
          fire(['hap', 0, 'go']);
          fire(['hap', 1, 'go']);
          cheer = 1.5;
        };
        afterBetween = () => countdown(3);
      };

      const pickStage = () => {
        const pool = STAGE_POOL.filter((s) => s !== lastStage);
        let id = pool[Math.floor(rng() * pool.length)];
        if (process.env.NEXT_PUBLIC_RA_TEST_AUTH === '1') {
          try {
            const forced = localStorage.getItem('ra.clash.stage') as StageId | null;
            if (forced && STAGE_IDS.includes(forced)) id = forced;
          } catch {}
        }
        lastStage = id;
        return id;
      };

      const beginMatch = () => {
        if (!isVersus) setFoe(level);
        F[0].wins = 0;
        F[1].wins = 0;
        if (!isVersus) F[1].meter = Math.min(60, level * 8);
        round = 1;
        setStage(pickStage());
        pushHud({ level: level + 1, n0: F[0].name, n1: F[1].name, w0: 0, w1: 0 }, true);
        // old-school VS splash
        fire(['vs', F[0].name, F[1].name, isVersus ? 'LIVE 1v1' : `FIGHT ${level + 1}`]);
        if (!isVersus && level > 0) fire(['vo', 'next']);
        placeFighters();
        between = 1.8;
        afterBetween = beginRound;
      };

      const finishRun = (myScore: number, breakdown: unknown, why: string, win: boolean) => {
        if (finished) return;
        finished = true;
        playing = false;
        fighting = false;
        if (win) {
          sound.playWin();
          haptic('big');
        } else {
          sound.playLose();
          haptic('fail');
        }
        popups.current?.banner(why, win ? '#86efac' : '#f87171');
        sfx?.announce(win ? 'YOU WIN' : 'YOU LOSE', win ? 'win' : 'lose');
        vo(win ? 'youwin' : 'youlose');
        pushHud({ score: myScore, wait: '' }, true);
        setPhase('over');
        setTimeout(() => {
          link?.close();
          onFinishRef.current(myScore, { maxCombo: level + 1, breakdown: breakdown as ReturnType<ScoreBook['breakdown']> });
        }, 2200);
      };

      /** Host: the live match is decided. */
      const matchOver = (winner: Fighter, why: string) => {
        points(winner.idx, { 'Matches won': MATCH_WIN }, winner.x, 2.8, 'jackpot');
        endMsg = { s: [books[0].score, books[1].score], b: books[1].breakdown(), w: winner.idx, why };
        link?.send({ t: 'end', ...endMsg });
        finishRun(books[0].score, books[0].breakdown(), winner.idx === 0 ? `YOU WIN · ${why}` : `${winner.name} WINS · ${why}`, winner.idx === 0);
      };

      const roundOver = (winner: Fighter | null, byKo: boolean) => {
        if (!fighting) return;
        fighting = false;
        if (!winner) {
          endCombo(F[0]);
          endCombo(F[1]);
          fire(['ann', 'DRAW GAME', 'time']);
          fire(['vo', 'draw']);
          between = 2.0;
          afterBetween = () => {
            round += 1;
            beginRound();
          };
          return;
        }
        const l = other(winner);
        winner.wins += 1;
        endCombo(l);
        const parts: Record<string, number> = {};
        if (byKo) parts['K.O. rounds'] = 5;
        const perfect = winner.roundDamage <= 0;
        if (perfect) parts['Perfect rounds'] = 3;
        if (tiebreak) parts['Tiebreakers won'] = 3;
        setTimeout(() => {
          if (!playing) return;
          points(winner.idx, parts, winner.x, 2.6, perfect ? 'jackpot' : 'gold');
          if (perfect) {
            fire(['ann', 'PERFECT', 'perfect']);
            fire(['vo', 'perfect']);
          }
        }, 900);
        if (!byKo) {
          fire(['ann', 'TIME', 'time', `${winner.idx === you ? 'YOU TAKE' : `${winner.name} TAKES`} THE ROUND`]);
          fire(['vo', 'time']);
        }
        fire(['hap', winner.idx, 'big']);
        between = byKo ? 2.6 : 2.0;
        afterBetween = () => {
          if (winner.st !== 'ko') {
            winner.st = 'win';
            winner.t = 0;
            winner.move = null;
          }
          if (winner.wins >= 2) {
            if (isVersus) {
              matchOver(winner, 'MATCH');
              return;
            }
            if (winner.idx === 0) {
              level += 1;
              sound.playWin();
              ban(`${foeName(level - 1)} DEFEATED!`, '#86efac');
              between = 1.6;
              afterBetween = beginMatch;
            } else finishRun(books[0].score, books[0].breakdown(), `DEFEATED BY ${F[1].name} · FIGHT ${level + 1}`, false);
          } else {
            round += 1;
            between = 1.2;
            afterBetween = beginRound;
          }
        };
      };

      /** COMBO MODE: everything chains into everything for a few seconds (button stacking). */
      const startComboMode = (f: Fighter) => {
        f.cm = CM_S;
        f.cmQ.length = 0;
        f.cmHits = 0;
        f.aura.visible = true;
        hitStop = Math.max(hitStop, 0.14);
        fire(['cm', f.idx, 1]);
        fire(['ann', 'COMBO MODE', 'rank', 'STACK YOUR BUTTONS!']);
        fire(['cin', 1, f.x, 1]);
        fire(['vo', 'combomode']);
        fire(['vo', `shout:${f.idx}:cmshout`]);
        fire(['flash', 0.45]);
        fire(['ring', f.x, 1.3, 0xe879f9, 9]);
        fire(['hap', f.idx, 'big']);
        snd('power');
        cheer = Math.max(cheer, 1.5);
      };
      const endComboMode = (f: Fighter) => {
        if (f.cm <= 0 && !f.cmQ.length) return;
        f.cm = 0;
        f.cmQ.length = 0;
        if (!(f.st === 'attack' && f.move && SUPERS.has(f.move))) f.aura.visible = false;
        fire(['cm', f.idx, 0]);
        if (f.cmHits >= 3) {
          fire(['sfx', f.x, 3, 'combo', `COMBO MODE · ${f.cmHits} HITS`, 'コンボ!']);
          points(f.idx, { 'Combo mode hits': Math.min(20, f.cmHits) }, f.x, 2.8, 'bonus');
          if (f.cmHits >= 8) fire(['vo', 'excellent']);
        }
        f.cmHits = 0;
      };
      /** A finisher: the winner's cinematic on the dazed loser (timeline in runMove, visuals in draw). */
      const startFinisher = (f: Fighter, kind: Finisher) => {
        const o = other(f);
        f.st = 'attack';
        f.move = kind;
        f.t = 0;
        f.fired = false;
        f.vx = 0;
        f.invul = 99;
        f.face = facingTo(f, o);
        finT = 99;
        endComboMode(f);
        fire(['fin', Number(kind.slice(3)), f.idx, o.idx]);
        fire(['vo', `shout:${f.idx}:finshout`]);
        fire(['flash', 0.6]);
        snd('power');
      };
      const ko = (att: Fighter, def: Fighter) => {
        // the match-winning K.O.: the loser is left dazed — FINISH IT!
        const deciding = att.wins >= 1 || tiebreak;
        if (deciding && !finWin && def.st !== 'trance') {
          endCombo(def);
          endComboMode(att);
          def.st = 'trance';
          def.t = 0;
          def.vx = 0;
          def.vy = 0;
          def.y = 0;
          def.hp = 0;
          def.move = null;
          finWin = att;
          finT = FIN_WINDOW;
          slowT = 0.9;
          timeScale = 0.35;
          focus = def;
          focusT = 1.2;
          fire(['flash', 0.9]);
          fire(['kick', 0.8]);
          snd('boom', 1);
          fire(['ann', 'FINISH IT!', 'ko', 'ENTER A FINISHER']);
          fire(['cin', 0, def.x, 1]);
          fire(['vo', 'finish']);
          cheer = 2.5;
          return;
        }
        koFall(att, def);
      };
      const koFall = (att: Fighter, def: Fighter) => {
        finWin = null;
        def.st = 'ko';
        def.t = 0;
        def.vy = Math.max(def.vy, 6);
        def.vx = att.face * 3.5;
        def.y = Math.max(def.y, 0.02);
        endCombo(def);
        slowT = 1.3;
        timeScale = 0.25;
        focus = def;
        focusT = 1.7;
        fire(['flash', 1]);
        fire(['kick', 1]);
        snd('boom', 1);
        fire(['sfx', def.x, 2.4, 'ko', '']);
        fire(['boom', def.x, 1.2, 0xfde047]);
        cheer = 2.5;
        fire(['ann', 'K.O.', 'ko']);
        fire(['vo', 'ko']);
        fire(['cin', 0, def.x, 1]);
        roundOver(att, true);
      };

      // ================= combat =================
      const land = (att: Fighter, def: Fighter, mv: Move, opts: { dmg?: number; final?: boolean; projectile?: boolean } = {}) => {
        const m = MV[mv];
        // (while he's dazed, ordinary hits just spark: a missed combination doesn't cost the finisher)
        if (def.st === 'trance' || def.st === 'gone') {
          spark(def.x, 1.4, 0xfde047, 10, 3);
          return;
        }
        const dx = def.x - att.x;
        const facingAtt = Math.sign(-dx) === def.face || Math.abs(dx) < 0.25;
        const fx = def.x - att.face * 0.25;
        const fy = m.height === 'low' ? 0.55 : m.height === 'high' ? 1.85 : 1.45;
        const aiMul = isVersus || att.idx === 0 ? 1 : 0.7 + Math.min(level, 12) * 0.06 + Math.max(0, level - 12) * 0.02;
        const atWall = Math.abs(def.x) > HALF - 0.3;
        // ---------- PARRY: tapped toward just as the hit arrived
        if (m.height !== 'throw' && !opts.final && (def.st === 'stand' || def.st === 'crouch') && grounded(def) && facingAtt && clock - def.parryAt < PARRY_WIN) {
          def.parryAt = -9;
          def.meter = Math.min(100, def.meter + 6);
          def.st = 'stand';
          def.t = 0;
          if (!opts.projectile) {
            att.st = 'hitstun';
            att.stun = 0.32;
            att.move = null;
            att.vx = -att.face * 0.6;
          }
          hitStop = Math.max(hitStop, 0.16);
          spark(fx, fy, 0x93c5fd, 18, 4);
          fire(['ring', fx, fy, 0x60a5fa, 7]);
          fire(['impact', fx, fy, 0x60a5fa, 1]);
          fire(['sfx', fx, fy + 0.6, 'parry', 'PARRY']);
          fire(['vo', 'parry']);
          fire(['hs', fx, fy, 0x60a5fa, 1.6]);
          snd('beep', 1);
          points(def.idx, { Parries: 2 }, def.x, 2.4, 'bonus');
          fire(['hap', def.idx, 'score']);
          return;
        }
        // ---------- blocked
        const canGuard = (def.st === 'stand' || def.st === 'crouch' || def.st === 'blockstun') && grounded(def);
        const heightOk = m.height === 'mid' || (m.height === 'high' && !def.crouchHold) || (m.height === 'low' && def.crouchHold);
        if (m.height !== 'throw' && canGuard && def.guard && facingAtt && heightOk && !opts.final) {
          def.st = 'blockstun';
          def.stun = m.blockstun;
          def.t = 0;
          def.hp = Math.max(1, def.hp - (m.chip ?? 0) * aiMul);
          def.trailT = 0.5;
          def.meter = Math.min(100, def.meter + 4);
          att.meter = Math.min(100, att.meter + 2);
          if (atWall) att.vx = -att.face * m.push * 0.7;
          else def.vx = att.face * m.push * 0.8;
          snd('punch', m.heavy ? 1 : 0, 1);
          spark(fx, fy, 0x93c5fd, 10, 2.6);
          fire(['ring', fx, fy, 0x60a5fa, 3]);
          fire(['impact', fx, fy, 0x60a5fa, 0.4]);
          fire(['sfx', fx, fy + 0.5, 'block', '']);
          fire(['hs', fx, fy, 0x93c5fd, 0.75]);
          hitStop = Math.max(hitStop, 0.04);
          fire(['hap', def.idx, 'tap']);
          return;
        }
        // ---------- clean hit
        const first = att.hits === 0 || opts.projectile === true;
        const counter = def.st === 'attack' && !!def.move && def.t < MV[def.move].start;
        const wasJuggled = juggled(def);
        const airborneHit = wasJuggled || (def.st === 'down' && !grounded(def));
        const inCombo = (def.st === 'hitstun' || airborneHit) && def.comboBy === att;
        if (!inCombo && def.combo) endCombo(def);
        def.combo = inCombo ? def.combo + 1 : 1;
        def.comboBy = att;
        def.streak = 0; // getting hit breaks your own combo streak
        // supers keep most of their damage however long the combo (they're what the meter is for)
        const baseScale = COMBO_SCALE[Math.min(def.combo - 1, COMBO_SCALE.length - 1)];
        const scale = SUPERS.has(mv) ? Math.max(0.75, baseScale) : att.cm > 0 ? Math.max(0.42, baseScale) : baseScale;
        const strMul = m.special && att.str ? 1.25 : 1;
        const dmg = (opts.dmg ?? m.dmg) * scale * (counter ? 1.2 : 1) * aiMul * strMul;
        def.hp = Math.max(0, def.hp - dmg);
        def.roundDamage += dmg;
        const wasDizzy = def.st === 'dizzy';
        if (!wasDizzy) {
          def.stunG += dmg * (counter ? 1.35 : 1) * (mv === 'beam' || mv === 'super' ? 0.3 : 1);
          def.stunCool = 1.1;
        }
        def.trailT = 0.6;
        att.meter = Math.min(100, att.meter + (m.special ? 5 : 8));
        def.meter = Math.min(100, def.meter + 5);
        def.move = null;
        if (m.launch && grounded(def)) {
          // launcher: up into the air for a juggle
          def.st = 'down';
          def.t = 0;
          def.vy = 10.5;
          def.vx = att.face * 0.5;
          def.y = 0.02;
          def.juggle = 8;
        } else if (airborneHit) {
          def.st = 'down';
          def.t = 0;
          def.juggle = Math.max(0, def.juggle - 1);
          def.vy = m.kd && m.air ? -7 : Math.max(def.vy, mv === 'upper' ? 9 : 4.6);
          def.vx = att.face * 0.8;
          def.y = Math.max(def.y, 0.02);
        } else if (m.kd || opts.final || !grounded(def)) {
          def.st = 'down';
          def.t = 0;
          def.vy = mv === 'upper' || opts.final ? 7.5 : mv === 'throw' ? 2 : 3.8;
          def.vx = att.face * (opts.final ? 3.2 : 2.2);
          def.y = Math.max(def.y, 0.02);
          def.juggle = mv === 'upper' ? 3 : mv === 'bomb' ? 2 : 0;
          // WALL BOUNCE: knocked into the wall mid-combo, he bounces back off it for more
          if (!opts.final && mv !== 'throw' && def.wallB === 0 && def.combo >= 2 && Math.sign(def.x) === att.face && Math.abs(def.x) > HALF - 1.6) {
            def.wallB = 1;
            def.vx = att.face * 8.5;
            def.vy = Math.max(def.vy, 4.6);
          }
        } else {
          def.st = 'hitstun';
          def.t = 0;
          def.stun = (m.hitstun + (counter ? 0.14 : 0)) * Math.max(0.5, 1 - 0.035 * (def.combo - 1));
          def.lowHit = m.height === 'low';
          if (atWall) att.vx = -att.face * m.push * 0.8;
          else def.vx = att.face * m.push;
        }
        // COMBO MODE: he's held in place (longer stun, little push, floats in the air) while you stack hits
        if (att.cm > 0) {
          att.cmHits += 1;
          if (def.st === 'hitstun') def.stun = Math.max(def.stun, 0.55);
          def.vx *= 0.3;
          if (!grounded(def) || def.st === 'down') {
            def.juggle = Math.max(def.juggle, 2);
            def.vy = Math.max(def.vy, 3.4);
          }
          spark(fx, fy, 0xe879f9, 10, 4);
        }
        // ---------- effects
        const big = !!m.heavy || !!m.kd || !!opts.final || !!m.launch;
        def.squash = big ? 1 : 0.6;
        def.flash = big ? 0.12 : 0.07;
        const col = mv === 'super' ? 0xc4b5fd : mv === 'beam' ? (att.idx === 0 ? 0x93c5fd : 0xf9a8d4) : mv === 'fireball' ? (att.idx === 0 ? 0x7dd3fc : 0xfdba74) : mv === 'upper' || mv === 'rocket' || mv === 'bomb' ? 0xfb923c : big ? 0xfbbf24 : 0xfde68a;
        fire(['hs', fx, fy, col, big ? 1.7 : 1.05]);
        // cinematic: heavy, counter, launcher and knock-down hits smash the camera in; supers + long combo enders get an impact frame
        const smash = opts.final ? 1 : (m.kd || m.launch) && def.combo >= 6 ? 0.85 : counter && big ? 0.7 : m.kd || m.launch ? 0.5 : big ? 0.3 : 0;
        if (smash && !(mv === 'beam' && !opts.final)) fire(['cin', 0, fx, smash]);
        if ((m.kd || opts.final) && def.combo >= 6 && isHost) {
          slowT = 0.45; // slow-motion on a big combo's last hit
          timeScale = 0.3;
        }
        spark(fx, fy, col, big ? 28 : 14, big ? 5 : 3.2);
        spark(fx, fy, 0xffffff, big ? 10 : 5, big ? 7 : 4.5);
        fire(['ring', fx, fy, col, big ? 6 : 4]);
        if (big) fire(['ring', fx, fy, 0xffffff, 8]);
        fire(['impact', fx, fy, col, big ? 1 : 0.5]);
        snd('punch', big ? 1 : 0);
        fire(['kick', opts.final ? 0.9 : big ? 0.38 : 0.18]);
        hitStop = Math.max(hitStop, opts.final ? 0.18 : big ? 0.09 : 0.05);
        cheer = Math.max(cheer, big ? 1 : 0.4);
        const kind: SfxKind = counter ? 'counter' : SUPERS.has(mv) ? (opts.final ? 'super' : 'heavy') : mv === 'bomb' ? 'bomb' : m.special ? 'special' : big ? 'heavy' : 'light';
        // beam ticks are many and quick: only every third gets lettering
        if (mv !== 'beam' || opts.final || def.combo % 3 === 1) fire(['sfx', fx + (Math.random() - 0.5) * 0.4, fy + 0.55, kind, counter ? `COUNTER -${Math.round(dmg)}` : `-${Math.round(dmg)}`]);
        if (counter) fire(['vo', 'counter']);
        const parts: Record<string, number> = { Hits: 1 };
        if (m.special && first && !SUPERS.has(mv)) parts['Special moves'] = 2;
        if (!firstDone && fighting) {
          firstDone = true;
          parts['First attacks'] = 1;
          fire(['sfx', def.x, 2.95, 'first', 'FIRST ATTACK']);
          fire(['vo', 'first']);
        }
        // combo rank calls as it climbs: NICE → GREAT → AWESOME → INCREDIBLE → …
        const rk = comboRank(def.combo);
        if (rk && rk[0] > def.rankHit) {
          def.rankHit = rk[0];
          fire(['sfx', def.x + att.face * 0.3, 3.2, 'rank', `${def.combo} HITS`, rk[1]]);
          fire(['vo', `combo:${rk[1]}`]);
          if (rk[0] >= 14) fire(['flash', 0.35]);
          cheer = Math.max(cheer, 1.5);
        }
        if (att.motion && first) parts['Motion inputs'] = 1;
        if (opts.final) parts.Supers = 5;
        points(att.idx, parts, def.x, 2.3, opts.final ? 'jackpot' : parts['Special moves'] ? 'gold' : undefined);
        fire(['hap', att.idx, big ? 'score' : 'light']);
        fire(['hap', def.idx, big ? 'fail' : 'tap']);
        if (def.idx === you) fire(['flash', big ? 0.25 : 0.1]);
        att.hits += 1;
        if (def.hp <= 0) {
          ko(att, def);
          return;
        }
        // COMBO MODE kicks in on its own when a launcher or a heavy counter-hit lands
        if (att.cm <= 0 && fighting && !opts.projectile && (mv === 'chp' || (counter && (m.rank ?? 0) >= 2))) startComboMode(att);
        // DIZZY: too much damage too fast — he's seeing stars (any hit wakes him; mash to recover)
        if (!wasDizzy && def.stunG >= DIZZY_AT && def.st === 'hitstun' && grounded(def)) {
          endCombo(def);
          def.stunG = 0;
          def.st = 'dizzy';
          def.t = 0;
          def.dizzyT = DIZZY_S;
          def.vx = att.face * 0.6;
          fire(['sfx', def.x, 2.7, 'dizzy', 'DIZZY!']);
          fire(['vo', 'dizzy']);
          snd('bell', 0.6);
          points(att.idx, { Dizzies: 2 }, def.x, 2.5, 'bonus');
          cheer = 2;
        }
      };

      const tryHit = (f: Fighter, o: Fighter, mv: Move, range = MV[mv].range) => {
        if (!hittable(o)) return false;
        const dx = o.x - f.x;
        if (Math.abs(dx) > range || (Math.sign(dx) !== f.face && Math.abs(dx) > 0.35)) return false;
        const m = MV[mv];
        if (m.air) {
          if (!(f.y > 0.15 && o.y < f.y + 0.9 && f.y - o.y < 2.0)) return false;
        } else if (mv === 'upper' || mv === 'chp') {
          if (o.y > f.y + 2.4) return false;
        } else if (m.height === 'low') {
          if (o.y > 0.6) return false;
        } else if (o.y > 1.4 && !juggled(o)) return false;
        f.connected = true;
        land(f, o, mv);
        return true;
      };

      const breaker = (f: Fighter, c: Ctrl) => {
        f.usedBk = c.bkN;
        f.meter -= 50;
        const att = f.comboBy;
        endCombo(f);
        f.st = grounded(f) ? 'stand' : 'air';
        f.airUsed = 9;
        f.invul = 0.45;
        f.vx = 0;
        f.move = null;
        if (att) {
          att.st = 'hitstun';
          att.stun = 0.5;
          att.move = null;
          att.vx = -att.face * 5.5;
        }
        fire(['ring', f.x, 1.3, 0xef4444, 10]);
        fire(['ring', f.x, 1.3, 0xffffff, 7]);
        spark(f.x, 1.3, 0xef4444, 40, 6);
        fire(['flash', 0.5]);
        fire(['kick', 0.6]);
        snd('boom', 0);
        fire(['sfx', f.x, 2.4, 'breaker', 'BREAKER']);
        points(f.idx, { Breakers: 2 }, f.x, 2.6, 'bonus');
        fire(['hap', f.idx, 'big']);
      };

      const throwFinish = (att: Fighter, def: Fighter) => {
        def.x = att.x - att.face * 1.05;
        def.y = 0.3;
        def.st = 'stand';
        def.guard = false;
        land(att, def, 'throw');
        const after = def.st as St;
        if (after === 'down' || after === 'ko') def.vx = -att.face * 1.6;
        fire(['dust', def.x, 18]);
        fire(['sfx', def.x, 1.6, 'throw', 'THROW']);
        snd('thunk', 0.5);
        fire(['kick', 0.7]);
      };

      const ballMeshes = (kind: 0 | 1, owner: 0 | 1) => {
        if (kind === 1) {
          const core = new THREE.Mesh(bombGeo, bombCoreMats[owner]);
          const glow = new THREE.Sprite(bombGlowMats[owner]);
          glow.scale.setScalar(2.4);
          const shell = new THREE.Mesh(shellGeo, shellMats[owner]);
          scene.add(core, glow, shell);
          return { core, glow, shell };
        }
        const core = new THREE.Mesh(ballGeo, coreMats[owner]);
        const glow = new THREE.Sprite(glowMats[owner]);
        glow.scale.setScalar(1.3);
        scene.add(core, glow);
        return { core, glow, shell: null };
      };
      const throwBall = (f: Fighter) => {
        const b: Ball = { id: ++ballId, kind: 0, x: f.x + f.face * 0.7, y: 1.45, vy: 0, dir: f.face, str: f.str, owner: f, ...ballMeshes(0, f.idx), alive: true };
        balls.push(b);
        snd('laser');
        fire(['ring', b.x, b.y, f.idx === 0 ? 0x38bdf8 : 0xf97316, 3]);
      };
      /** ENERGY BOMB: lobbed from overhead in an arc (HP throws it further and flatter). */
      const throwBomb = (f: Fighter) => {
        const b: Ball = { id: ++ballId, kind: 1, x: f.x + f.face * 0.45, y: 2.55, vy: f.str ? 3.6 : 5.4, dir: f.face, str: f.str, owner: f, ...ballMeshes(1, f.idx), alive: true };
        balls.push(b);
        snd('power');
        snd('swish');
        fire(['ring', b.x, b.y, f.idx === 0 ? 0xa78bfa : 0xfb923c, 4]);
      };
      const bombBlast = (b: Ball) => {
        const col = b.owner.idx === 0 ? 0xa78bfa : 0xfb923c;
        const y = Math.max(0.45, b.y);
        killBall(b);
        fire(['boom', b.x, y, col]);
        snd('boom', 1);
        fire(['dust', b.x, 22]);
        fire(['sfx', b.x, y + 1.1, 'bomb', 'ENERGY BOMB']);
        cheer = Math.max(cheer, 1.2);
        const tgt = other(b.owner);
        if (Math.abs(tgt.x - b.x) < 1.45 && tgt.y < y + 1.6 && hittable(tgt)) {
          const keep = b.owner.str;
          b.owner.str = b.str;
          land(b.owner, tgt, 'bomb', { projectile: true });
          b.owner.str = keep;
        }
      };
      /** How far the dragon beam has reached (m), from the hands. */
      const beamReach = (f: Fighter) => Math.min(11, Math.max(0, (f.t - MV.beam.start) * 60));

      // ================= one fighter, one step =================
      const step = (f: Fighter, c: Ctrl, dt: number) => {
        const o = other(f);
        f.t += dt;
        f.invul = Math.max(0, f.invul - dt);
        f.justStarted = false;
        f.stunCool -= dt;
        if (f.stunCool <= 0) f.stunG = Math.max(0, f.stunG - 16 * dt);
        if (f.st === 'trance' || f.st === 'gone') {
          // dazed loser (or what's left of him): no control
          f.vx = 0;
          if (f.st === 'gone') return;
          f.vy -= GRAV * dt;
          f.y = Math.max(0, f.y + f.vy * dt);
          if (f.y <= 0) f.vy = 0;
          return;
        }
        // COMBO MODE: count down, and stack every new button press to fire as each hit lands
        if (f.cm > 0) {
          f.cm -= dt;
          if (c.press && c.press !== 'throw' && c.n && c.n !== f.cmN) {
            f.cmN = c.n;
            if (f.cmQ.length < 8) f.cmQ.push(c.press);
          }
          if (f.cm <= 0) endComboMode(f);
        }
        // COMBO button (half a meter)
        if (c.sp === 'cmode' && c.n && c.n !== f.usedN) {
          f.usedN = c.n;
          if (f.cm <= 0 && f.meter >= CM_COST && fighting && f.st !== 'hitstun' && f.st !== 'down' && f.st !== 'ko') {
            f.meter -= CM_COST;
            startComboMode(f);
          }
        }
        // FINISHER: the combination entered on the dazed loser
        if (c.sp && FINISHERS.has(c.sp as Move) && finWin === f && c.n !== f.usedN && grounded(f) && f.st !== 'attack') {
          f.usedN = c.n;
          startFinisher(f, c.sp as Finisher);
          return;
        }
        f.crouchHold = c.y < 0;
        const tw = facingTo(f, o);
        f.guard = c.guard || (c.x !== 0 && c.x === -tw);
        const toward = c.x === tw;
        if (toward && !f.prevToward) f.parryAt = clock;
        f.prevToward = toward;
        const upEdge = c.y > 0 && !f.prevUp;
        f.prevUp = c.y > 0;
        const dashPress = c.dash && c.dashN !== f.usedDash;
        // DOUBLE JUMP: up again in the air (once); AIR DASH: DASH in the air (once)
        if (!grounded(f) && (f.st === 'air' || (f.st === 'attack' && !!f.move && MV[f.move].air && f.t > MV[f.move].start + MV[f.move].active))) {
          if (upEdge && f.jumps < 2) {
            f.st = 'air';
            f.t = 0;
            f.move = null;
            f.jumps = 2;
            f.airUsed = 0;
            f.vy = 9.3;
            f.vx = c.x * 3.8;
            snd('jump');
            fire(['ring', f.x, f.y + 0.1, 0xffffff, 3]);
            fire(['puff', f.x, f.y + 0.1, 0xe2e8f0]);
            return;
          }
          if (dashPress && f.airDash < 1) {
            f.usedDash = c.dashN;
            f.airDash = 1;
            f.st = 'dash';
            f.t = 0;
            f.move = null;
            f.dashDir = c.x !== 0 ? c.x : f.face;
            f.vy = 0;
            snd('swish');
            fire(['puff', f.x, f.y + 1, 0xe2e8f0]);
            return;
          }
        }
        // BREAKER: BLOCK while being comboed (half a meter)
        if ((f.st === 'hitstun' || juggled(f)) && f.combo >= 2 && f.meter >= 50 && c.bk && c.bkN !== f.usedBk) {
          breaker(f, c);
          return;
        }
        // REVERSAL: toward + attack while blocking (quarter meter)
        if (f.st === 'blockstun' && f.meter >= 25 && c.press && c.press !== 'throw' && toward && c.n !== f.usedN) {
          f.meter -= 25;
          start(f, 'rev', c);
          f.invul = 0.22;
          f.face = tw;
          fire(['sfx', f.x, 2.4, 'reversal', 'REVERSAL']);
          points(f.idx, { Reversals: 2 }, f.x, 2.6, 'bonus');
          return;
        }
        let gravity = true;
        switch (f.st) {
          case 'intro':
          case 'win':
          case 'thrown':
            gravity = false;
            break;
          case 'ko':
          case 'down':
            if (f.wallB === 1 && !grounded(f) && Math.abs(f.x) >= HALF - 0.08) {
              // off the wall and back into the fight
              f.wallB = 2;
              f.vx = -Math.sign(f.x) * 3.2;
              f.vy = 7.2;
              f.juggle = Math.max(f.juggle, 3);
              f.squash = 1;
              fire(['dust', f.x, 20]);
              fire(['ring', f.x, f.y + 1, 0xfdba74, 8]);
              fire(['hs', f.x, f.y + 1, 0xfdba74, 1.8]);
              fire(['kick', 0.55]);
              fire(['sfx', f.x - Math.sign(f.x) * 0.6, f.y + 1.9, 'wall', 'WALL BOUNCE']);
              fire(['vo', 'wall']);
              snd('thunk', 0.9);
              hitStop = Math.max(hitStop, 0.08);
            }
            if (grounded(f) && f.st === 'down' && f.t > 0.9) {
              f.st = 'rise';
              f.t = 0;
              f.invul = 0.45;
              f.juggle = 0;
              f.wallB = 0;
              endCombo(f);
            }
            break;
          case 'dizzy':
            // mash any button to shake it off sooner
            if (c.n && c.n !== f.usedN) {
              f.usedN = c.n;
              f.dizzyT -= 0.12;
            }
            f.dizzyT -= dt;
            if (f.dizzyT <= 0) {
              f.st = 'stand';
              f.t = 0;
              f.invul = 0.15;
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
            f.x += f.dashDir * (f.dashDir === f.face ? 10.5 : 8) * dt;
            if (!grounded(f)) {
              gravity = f.t > 0.18;
              if (f.t > 0.18) f.st = 'air';
            } else if (f.t > 0.18) f.st = 'stand';
            // afterimage trail: a streak of ki down the body
            for (const hy of [0.5, 1.2, 1.9]) particles.emit(pv.set(f.x - f.dashDir * 0.35, f.y + hy, 0.1), f.idx === 0 ? 0x93c5fd : 0xfda4af, { count: 1, speed: 0.3, life: 0.22, gravity: 0 });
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
            const mv = f.airUsed < 1 ? wanted(f, c, true) : null;
            if (mv && MV[mv].air) start(f, mv, c);
            break;
          }
          case 'attack':
            gravity = runMove(f, o, c, dt);
            break;
          case 'stand':
          case 'crouch': {
            f.face = tw;
            const mv = wanted(f, c, false);
            if (mv) {
              start(f, mv, c);
              break;
            }
            if (dashPress) {
              f.usedDash = c.dashN;
              f.dashDir = c.x === -tw ? -tw : tw;
            }
            if (c.y > 0) {
              f.st = 'air';
              f.t = 0;
              f.vy = 10.4;
              f.vx = c.x * 3.9;
              f.y = 0.01;
              f.airUsed = 0;
              f.jumps = 1;
              f.airDash = 0;
              snd('jump');
              fire(['dust', f.x, 6]);
              break;
            }
            if (f.dashDir) {
              f.st = 'dash';
              f.t = 0;
              if (f.dashDir === f.face) fire(['cin', 1, f.x, 0.5]);
              fire(['dust', f.x, 8]);
              snd('swish');
              break;
            }
            f.st = c.y < 0 ? 'crouch' : 'stand';
            // walking eases in and out (no instant starts and stops) and is quicker than before
            const wantV = f.st === 'stand' && !c.guard && c.x ? c.x * (c.x === f.face ? 4.4 : 3.4) : 0;
            f.wv += (wantV - f.wv) * Math.min(1, dt * (wantV ? 16 : 22));
            if (Math.abs(f.wv) < 0.03) f.wv = 0;
            f.x += f.wv * dt;
            break;
          }
        }
        if (f.st !== 'dash') f.dashDir = 0;
        // movement: knock-back slides on the ground, momentum in the air
        if (!grounded(f) || f.st === 'down' || f.st === 'ko') {
          if (f.st !== 'thrown' && f.st !== 'rushed' && f.st !== 'throwing') f.x += f.vx * dt;
          if (grounded(f)) f.vx *= Math.pow(0.002, dt);
        } else if (f.vx) {
          f.x += f.vx * dt;
          f.vx *= Math.pow(0.0008, dt);
          if (Math.abs(f.vx) < 0.05) f.vx = 0;
        }
        if (gravity) {
          f.vy -= GRAV * dt;
          f.y += f.vy * dt;
          if (f.y <= 0) {
            const hard = f.vy < -4;
            f.y = 0;
            f.vy = 0;
            f.jumps = 0;
            f.airDash = 0;
            if (f.st === 'air' || (f.st === 'attack' && f.move && MV[f.move].air)) {
              f.st = 'stand';
              f.move = null;
              f.vx = 0;
              f.squash = 0.35;
              fire(['dust', f.x, 6]);
            } else if ((f.st === 'down' || f.st === 'ko') && hard) {
              fire(['dust', f.x, 16]);
              snd('thunk', 0.6);
              fire(['kick', 0.3]);
            }
          }
        }
      };

      /**
       * Finisher timeline (host). The visuals are drawn from the winner's move + time on both
       * screens; the loser's last moment is his state turning to 'gone' (he shatters).
       *  fin1 DRAGON INFERNO: a pillar of fire, he burns to embers
       *  fin2 SKY SHATTER: dash in, uppercut him into the sky, he bursts like a firework
       *  fin3 THUNDER CRUSH: lightning strikes him again and again, he shatters into pieces
       */
      const runFinisher = (f: Fighter, o: Fighter, kind: Finisher, t: number, dt: number) => {
        const goneAt = kind === 'fin1' ? 1.9 : kind === 'fin2' ? 1.8 : 1.7;
        if (kind === 'fin2') {
          const tx = o.x - f.face * 0.85;
          if (t < 0.45) f.x += (tx - f.x) * Math.min(1, dt * 12);
          if (t > 0.55 && o.st === 'trance') {
            o.st = 'thrown';
            o.vx = 0;
          }
          if (o.st === 'thrown') {
            const u = t - 0.55;
            o.y = u * u * 9 + u * 6;
            o.x += f.face * 0.4 * dt;
          }
          if (t > 0.5 && t < 0.62) fire(['kick', 0.4]);
        }
        if ((kind === 'fin1' && t > 0.5 && t < 0.56) || (kind === 'fin3' && ((t > 0.55 && t < 0.6) || (t > 0.95 && t < 1.0) || (t > 1.35 && t < 1.4)))) {
          fire(['kick', 0.7]);
          fire(['flash', kind === 'fin3' ? 0.9 : 0.5]);
          snd(kind === 'fin3' ? 'laser' : 'boom', 1);
        }
        if (t >= goneAt && o.st !== 'gone') {
          o.st = 'gone';
          o.vy = 0;
          fire(['cin', 0, o.x, 1]);
          fire(['boom', o.x, Math.max(1, o.y + 1), kind === 'fin1' ? 0xf97316 : kind === 'fin2' ? 0xfde047 : 0x93c5fd]);
          fire(['kick', 1]);
          snd('boom', 1);
          cheer = 3;
        }
        if (t >= goneAt + 0.7 && !f.fired) {
          f.fired = true;
          const nm = FINISHER_LIST.find((x) => x.id === kind)?.name ?? 'FINISHER';
          fire(['ann', 'OBLITERATED!', 'ko', nm]);
          fire(['vo', 'finisher']);
          fire(['sfx', o.x, 2.6, 'super', nm, '必殺!!']);
          points(f.idx, { Finishers: 10 }, o.x, 2.8, 'jackpot');
          finWin = null;
          f.invul = 0;
          roundOver(f, true);
        }
        if (t >= goneAt + 1.3) {
          f.st = 'win';
          f.t = 0;
          f.move = null;
        }
        return kind !== 'fin2' || t > 0.9;
      };

      /** Runs the current move; returns whether gravity applies. */
      const runMove = (f: Fighter, o: Fighter, c: Ctrl, dt: number) => {
        const mv = f.move!;
        const m = MV[mv];
        const t = f.t;
        if (FINISHERS.has(mv)) return runFinisher(f, o, mv as Finisher, t, dt);
        // COMBO MODE: fire the stacked buttons one after another as each hit lands (or once a whiff ends)
        if (f.cm > 0) {
          if (grounded(f) && Math.abs(o.x - f.x) > 1.15 && Math.sign(o.x - f.x) === f.face) f.x += f.face * 5 * dt; // stay in range
          if (f.cmQ.length && !SUPERS.has(mv) && (f.connected ? t >= m.start : t >= m.start + m.active)) {
            const air = !grounded(f);
            const nm = normalFor(f.cmQ[0], c.y < 0, air);
            if (!!MV[nm].air === air) {
              f.cmQ.shift();
              start(f, nm, c);
              return true;
            }
            f.cmQ.shift();
          }
        }
        // cancels: a move that connected (hit or block) goes straight into the next one
        const next = wanted(f, c, !grounded(f));
        if (next && f.connected && canChain(mv, next, f) && t >= m.start) {
          start(f, next, c);
          return true;
        }
        // launcher → super jump after him
        if (mv === 'chp' && f.connected && c.y > 0 && t >= m.start + 0.04) {
          f.st = 'air';
          f.t = 0;
          f.vy = 13.6;
          f.vx = f.face * 1.8;
          f.y = 0.01;
          f.airUsed = 0;
          f.jumps = 1;
          f.move = null;
          snd('jump');
          fire(['dust', f.x, 10]);
          fire(['sfx', f.x, 2.6, 'special', 'AIR COMBO', '空中!']);
          return true;
        }
        const active = t >= m.start && t <= m.start + m.active;
        switch (mv) {
          case 'lp':
          case 'hp':
          case 'lk':
          case 'hk':
          case 'clp':
          case 'chp':
          case 'clk':
          case 'chk':
          case 'rev':
            // every punch and kick dashes forward into the strike
            if (LUNGE[mv] && t < m.start + m.active) f.x += (f.face * (LUNGE[mv] ?? 0) * dt) / (m.start + m.active);
            if (!f.connected && active) tryHit(f, o, mv);
            break;
          case 'jlp':
          case 'jhp':
          case 'jlk':
          case 'jhk':
            if (!f.connected && active) tryHit(f, o, mv);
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
              f.vy = f.str ? 12.5 : 10;
              f.vx = f.face * 1.4;
              f.y = 0.02;
              snd('whiff');
            }
            if (f.launched && t <= m.start + m.active) {
              if (!f.connected) tryHit(f, o, mv);
              else if (f.str && f.hits === 1 && t > m.start + 0.12 && hittable(o) && Math.abs(o.x - f.x) < 1.6) land(f, o, 'upper', { dmg: 6 });
            }
            if (f.launched && grounded(f) && t > m.start + 0.1 && t > m.start + m.active + (f.connected ? 0.12 : m.rec)) {
              f.st = 'stand';
              f.move = null;
              f.vx = 0;
              f.aura.visible = false;
            }
            return true;
          case 'spin': {
            const len = m.active * (f.str ? 1.45 : 1);
            if (t >= m.start && t <= m.start + len) {
              f.y += (0.85 - f.y) * Math.min(1, dt * 14);
              f.vy = 0;
              f.x += f.face * 3.2 * dt;
              f.hitT -= dt;
              if (f.hitT <= 0 && f.hits < (f.str ? 5 : 3) && hittable(o) && Math.abs(o.x - f.x) < m.range && o.y < 1.8) {
                f.connected = true;
                f.hitT = 0.17;
                land(f, o, 'spin');
              }
              return false;
            }
            if (t > m.start + len + m.rec && grounded(f)) {
              f.st = 'stand';
              f.move = null;
            }
            return true;
          }
          case 'bomb':
            if (!f.fired && t >= m.start) {
              f.fired = true;
              throwBomb(f);
            }
            break;
          case 'rocket':
            if (active) {
              f.x += f.face * 8 * dt;
              if (!f.connected) tryHit(f, o, mv);
            }
            break;
          case 'slide':
            if (active) {
              f.x += f.face * 6.2 * (1 - (t - m.start) / m.active) * dt;
              if (!f.connected) tryHit(f, o, mv);
            }
            break;
          case 'teleport':
            if (!f.fired && t >= m.start * 0.6) {
              f.fired = true;
              fire(['puff', f.x, 1.0, 0x6b21a8]);
              const side = Math.sign(o.x - f.x) || f.face;
              f.x = THREE.MathUtils.clamp(o.x + side * 0.95, -HALF, HALF);
              f.face = -side;
              fire(['puff', f.x, 1.0, 0x6b21a8]);
              snd('swish');
            }
            if (!f.connected && active) tryHit(f, o, mv);
            break;
          case 'throw':
            if (t < m.start) f.x += (f.face * 0.15 * dt) / m.start;
            if (!f.fired && t >= m.start) {
              f.fired = true;
              if (Math.abs(o.x - f.x) < m.range && grounded(o) && hittable(o)) {
                f.st = 'throwing';
                f.t = 0;
                o.st = 'thrown';
                o.t = 0;
                o.move = null;
                f.connected = true;
                snd('whiff');
                return false;
              }
            }
            break;
          case 'beam': {
            // charge (frozen screen + cut-in), then the beam fires and hits again and again
            f.vx = 0;
            if (t < m.start || t > m.start + m.active) break;
            if (!f.fired) {
              f.fired = true;
              f.beamTick = 0;
              f.beamHits = 0;
              fire(['vo', `shout:${f.idx}:beamfire`]);
              fire(['cin', 0, f.x + f.face * 2, 0.75]);
              snd('laser');
              snd('boom', 1);
              fire(['flash', 0.9]);
              fire(['kick', 0.7]);
              fire(['ring', f.x + f.face * 0.8, BEAM_Y, 0xffffff, 10]);
              cheer = 2.5;
            }
            f.beamTick -= dt;
            if (f.beamTick <= 0) {
              f.beamTick = BEAM_TICK;
              const ahead = (o.x - f.x) * f.face;
              const reach = beamReach(f);
              if (ahead > -0.2 && ahead < reach + 0.6 && o.y < 1.9 && hittable(o)) {
                const last = t + BEAM_TICK >= m.start + m.active;
                const guarded = (o.st === 'stand' || o.st === 'crouch' || o.st === 'blockstun') && o.guard && Math.sign(f.x - o.x) === o.face;
                f.connected = true;
                f.beamHits += 1;
                if (last && !guarded) land(f, o, 'beam', { dmg: 18, final: true });
                else land(f, o, 'beam', { dmg: last ? 6 : 2.6 });
                if (!last && o.st === 'hitstun') o.stun = Math.max(o.stun, 0.3);
                fire(['kick', 0.15]);
              }
            }
            break;
          }
          case 'super':
            if (active) {
              f.x += f.face * 7.5 * dt;
              if (!f.connected && Math.abs(o.x - f.x) < m.range && hittable(o) && o.y < 1.2) {
                f.connected = true;
                const guarded = (o.st === 'stand' || o.st === 'crouch' || o.st === 'blockstun') && o.guard && Math.sign(f.x - o.x) === o.face;
                if (guarded) land(f, o, 'super');
                else {
                  f.st = 'rush';
                  f.t = 0;
                  rushN = 0;
                  o.st = 'rushed';
                  o.t = 0;
                  o.move = null;
                  focus = f;
                  focusT = 1.3;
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

      const stepRush = (f: Fighter, o: Fighter) => {
        o.x = f.x + f.face * 0.95;
        o.y = 0;
        const due = RUSH_HITS.filter((h) => h <= f.t).length;
        while (rushN < due) {
          rushN += 1;
          o.st = 'hitstun';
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
        f.st = 'attack';
        f.move = 'upper';
        f.t = MV.upper.start;
        f.launched = true;
        f.connected = true;
        f.hits = 9;
        f.vy = 8;
        f.vx = f.face * 0.6;
        f.y = 0.02;
        f.aura.visible = false;
        slowT = Math.max(slowT, 0.6);
        timeScale = Math.min(timeScale, 0.35);
      };

      const keepApart = (a: Fighter, b: Fighter) => {
        const skip = (f: Fighter) => ['thrown', 'throwing', 'rush', 'rushed'].includes(f.st) || (f.move === 'teleport' && f.st === 'attack');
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

      // ================= arcade opponents (seeded AI) =================
      const S = (a: Act, str = 0) => ({ a, str });
      const COMBOS: { a: Act; str: number }[][][] = [
        [[S('lp')], [S('lk')], [S('hp')]],
        [[S('lp'), S('lk')], [S('clk'), S('chk')], [S('hk')]],
        [[S('lp'), S('lk'), S('hp')], [S('clp'), S('clk'), S('chk')], [S('lk'), S('hk'), S('fireball')]],
        [[S('lp'), S('lk'), S('hp'), S('hk')], [S('clk'), S('hp'), S('upper')], [S('lp'), S('lk'), S('bomb')]],
        [[S('lp'), S('lk'), S('hp', 1), S('fireball', 1)], [S('clp'), S('clk'), S('chk')], [S('lk'), S('hp'), S('spin', 1)]],
        [[S('lp'), S('lk'), S('hp'), S('hk'), S('upper', 1)], [S('clk'), S('hp'), S('rocket', 1)], [S('lp'), S('lk'), S('hp'), S('hk'), S('lp'), S('lk'), S('hp')], [S('lp'), S('lk'), S('hp'), S('super', 1)]],
        [[S('lp'), S('lk'), S('hp'), S('hk'), S('lp'), S('lk'), S('hp'), S('fireball', 1), S('beam', 1)], [S('clk'), S('hp'), S('hk'), S('lk'), S('hp'), S('upper', 1)], [S('lp'), S('lk'), S('hp'), S('spin', 1), S('rocket', 1)]],
      ];
      const pickCombo = () => {
        const set = COMBOS[Math.min(level, COMBOS.length - 1)];
        return set[Math.floor(rng() * set.length)].map((x) => ({ ...x }));
      };
      const aiCtrl = (f: Fighter, dt: number): Ctrl => {
        const c: Ctrl = { ...NO_CTRL };
        if (!fighting || f.st === 'ko' || f.st === 'win') return c;
        if (f.st === 'trance' || f.st === 'gone') return c;
        // he won the match: usually finishes you off
        if (finWin === f && F[0].st === 'trance') {
          if (F[0].t > 0.9 && !ai.finTried) {
            ai.finTried = true;
            if (rng() < 0.75) {
              ai.n += 1;
              c.n = ai.n;
              c.press = 'hp';
              c.sp = (['fin1', 'fin2', 'fin3'] as const)[Math.floor(rng() * 3)];
            }
          }
          return c;
        }
        ai.finTried = false;
        // COMBO MODE: mash buttons into the stack
        if (f.cm > 0 && f.st === 'attack') {
          if (rng() < dt * (9 + Math.min(level, 10))) {
            ai.n += 1;
            c.n = ai.n;
            c.press = (['lp', 'lk', 'hp', 'hk'] as const)[Math.floor(rng() * 4)];
          }
          return c;
        }
        // tougher fighters spend half a meter on COMBO MODE once a hit lands
        if (f.cm <= 0 && f.meter >= 70 && level >= 3 && f.st === 'attack' && f.connected && rng() < dt * 1.5) {
          ai.n += 1;
          c.n = ai.n;
          c.sp = 'cmode';
          return c;
        }
        if (f.st === 'dizzy') {
          // tougher fighters mash out of it faster
          if (rng() < dt * (4 + Math.min(level, 10))) {
            ai.n += 1;
            c.n = ai.n;
            c.press = 'lp';
          }
          return c;
        }
        const me = F[0];
        const L = Math.min(level, 14);
        const dx = me.x - f.x;
        const d = Math.abs(dx);
        const tw = Math.sign(dx) || f.face;
        const react = Math.max(0.05, 0.22 - L * 0.022);
        const blockP = Math.min(0.8, 0.16 + L * 0.075);
        const readP = Math.min(0.94, 0.45 + L * 0.06);
        const aaP = Math.min(0.78, 0.05 + L * 0.09);
        const press = (p: Press, sp: Special | null = null) => {
          ai.n += 1;
          c.n = ai.n;
          c.press = p;
          c.sp = sp;
        };
        // breaker when being comboed (tougher fighters only)
        if ((f.st === 'hitstun' || juggled(f)) && f.combo >= 3 && f.meter >= 50 && !ai.broke) {
          ai.broke = true;
          if (rng() < Math.min(0.55, 0.06 * (L - 2))) {
            ai.n += 1;
            c.bk = true;
            c.bkN = ai.n;
            return c;
          }
        }
        if (f.st !== 'hitstun' && !juggled(f)) ai.broke = false;
        // reversal out of block pressure
        if (f.st === 'blockstun' && f.meter >= 25 && rng() < Math.min(0.25, 0.025 * (L - 1)) * dt * 30) {
          c.x = tw;
          press('hk');
          return c;
        }
        // sees your attack coming
        const pAtk = me.st === 'attack' && !!me.move && me.move !== 'throw' && me.move !== 'fireball' && me.move !== 'bomb' && me.move !== 'beam';
        // your dragon beam: tougher fighters read it and block (decided once per beam)
        if (me.st === 'attack' && me.move === 'beam' && me.t < MV.beam.start + MV.beam.active) {
          if (!ai.sawBeam) {
            ai.sawBeam = true;
            ai.blockBeam = rng() < Math.min(0.7, 0.08 + L * 0.06);
          }
          if (ai.blockBeam) {
            c.guard = true;
            c.x = -tw;
            return c;
          }
        } else ai.sawBeam = false;
        // you're dizzy: go for the biggest combo (and the super if he has it)
        if (me.st === 'dizzy' && d < 2 && ai.plan.length === 0 && neutral(f)) {
          ai.plan = [...pickCombo(), ...(f.meter >= 100 ? [S('super', 1)] : [])];
          ai.guardT = 0;
        }
        if (pAtk && !ai.sawAtk && me.t > react && d < 2.4) {
          ai.sawAtk = true;
          const r = rng();
          if (L >= 3 && r < Math.min(0.3, 0.03 * L)) f.parryAt = clock;
          else if (r < blockP) {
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
            ai.plan = [S('upper', rng() < 0.5 ? 1 : 0)];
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
          if (L >= 3 && r < 0.22) ai.plan = [S('spin', 1)];
          else if (L >= 4 && r < 0.32) ai.plan = [S('teleport')];
          else if (r < 0.3 + L * 0.05) ai.plan = [S('jumpin'), S('jhk')];
          else if (r < 0.7 + L * 0.03) {
            ai.guardT = 0.8;
            ai.guardLow = false;
          }
        }
        if (!fb) ai.sawBall = false;
        // punishes your whiffs
        if (me.st === 'attack' && me.move && !me.connected && me.t > MV[me.move].start + MV[me.move].active && d < 1.8 && ai.plan.length === 0 && rng() < Math.min(0.9, 0.1 + L * 0.12) * dt * 12) {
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
          ai.think = Math.max(0.12, 0.46 - L * 0.035) * (0.7 + rng() * 0.6);
          const aggro = Math.min(0.9, 0.36 + L * 0.065);
          const zoneP = Math.min(0.45, 0.12 + L * 0.045);
          ai.moveX = 0;
          const r = rng();
          if (d > 3.0) {
            if (r < zoneP) ai.plan = [S('fireball', rng() < 0.5 ? 1 : 0)];
            else if (f.meter >= 100 && L >= 2 && r < zoneP + 0.2) ai.plan = [S('beam', 1)];
            else if (L >= 3 && r < zoneP + 0.08) ai.plan = [S('bomb', rng() < 0.5 ? 1 : 0)];
            else if (L >= 2 && r < zoneP + 0.18) ai.plan = [S('jumpin'), S('jhk')];
            else ai.moveX = rng() < aggro + 0.1 ? tw : 0;
          } else if (d > 1.6) {
            if (r < zoneP * 0.7) ai.plan = [S('fireball', rng() < 0.5 ? 1 : 0)];
            else if (r < zoneP * 0.7 + 0.14 && d < 1.9) ai.plan = [S('chk')];
            else if (L >= 2 && r < zoneP * 0.7 + 0.22) ai.plan = [S(rng() < 0.5 ? 'slide' : 'rocket', 1)];
            else if (L >= 3 && r < zoneP * 0.7 + 0.3) ai.plan = [S('bomb', 1)];
            else if (L >= 1 && r < zoneP * 0.7 + 0.38) ai.plan = [S('jumpin'), S(rng() < 0.5 ? 'jhk' : 'jhp')];
            else if (r < 0.92) ai.moveX = rng() < aggro ? tw : -tw;
          } else if (f.meter >= 100 && L >= 2 && rng() < 0.55) ai.plan = [S('hp'), S(rng() < 0.5 ? 'beam' : 'super', 1)];
          else if (rng() < 0.1 + L * 0.025) ai.plan = [S('throw')];
          else if (rng() < aggro) ai.plan = pickCombo();
          else if (rng() < 0.5) ai.moveX = -tw;
          else {
            ai.guardT = 0.35;
            ai.guardLow = rng() < 0.5;
          }
        }
        // carry out the plan, hit-confirming strings (it stops when a hit whiffs)
        if (ai.plan.length) {
          const { a, str } = ai.plan[0];
          const air = a === 'jlp' || a === 'jhp' || a === 'jlk' || a === 'jhk';
          if (air) {
            if (f.st === 'air') {
              if (f.vy < 2 && d < 2.2) {
                press(a.slice(1) as Btn);
                ai.plan.shift();
              }
            } else if (neutral(f) && f.t > 0.05) ai.plan = [];
          } else if (f.st === 'attack' && !f.connected && f.move && f.t > MV[f.move].start + MV[f.move].active) ai.plan = [];
          else if (neutral(f) || (f.st === 'attack' && f.connected && !!f.move && a !== 'jumpin' && a !== 'throw' && canChain(f.move, a as Move, f))) {
            if (a === 'jumpin') {
              if (neutral(f)) {
                c.y = 1;
                c.x = tw;
                ai.plan.shift();
              }
            } else if (a === 'throw') {
              c.x = tw;
              if (d < MV.throw.range) {
                press('throw');
                ai.plan.shift();
              } else if (rng() < dt * 1.5) ai.plan.shift();
            } else if (MV[a as Move].special) {
              const kick = a === 'spin' || a === 'slide';
              press(kick ? (str ? 'hk' : 'lk') : str ? 'hp' : 'lp', a as Special);
              ai.plan.shift();
            } else {
              const mv = a as Move;
              if (mv.startsWith('c')) c.y = -1;
              press(mv.replace('c', '') as Btn);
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
      const myCtrl = (self: Fighter): Ctrl => {
        const inp = input.current;
        const x = THREE.MathUtils.clamp(inp.sx + inp.gx + (inp.kr ? 1 : 0) - (inp.kl ? 1 : 0), -1, 1) * inp.flip;
        let y = THREE.MathUtils.clamp(inp.sy + inp.gy + (inp.ku ? 1 : 0) - (inp.kd ? 1 : 0), -1, 1);
        const guard = inp.block || inp.kblock || inp.gblock;
        if (guard) y = Math.min(0, y);
        const face = self.face;
        // stick history (queued as it changes, so quick motions register even if a frame drops)
        const pushDir = (n: number, at: number) => {
          if (n === lastN) return;
          hist.push({ n, t: at });
          if (hist.length > 16) hist.shift();
          if ((n === 6 || n === 4) && hist.length >= 3) {
            const a = hist[hist.length - 3];
            const b = hist[hist.length - 2];
            if (a.n === n && b.n === 5 && at - a.t < 0.28 && neutral(self)) self.dashDir = n === 6 ? face : -face;
          }
          lastN = n;
        };
        for (const d of inp.dirs) pushDir(numpad(d.x * inp.flip, d.y, face), d.t);
        inp.dirs.length = 0;
        pushDir(numpad(x, y, face), clock);
        const fresh = clock - inp.pressT < BUF;
        const c: Ctrl = { x, y, guard, press: fresh ? inp.press : null, n: fresh ? inp.n : 0, sp: null, motion: false, bk: clock - inp.bkT < BUF, bkN: inp.bkN, dash: clock - inp.dashT < BUF, dashN: inp.dashN };
        // LP + LK together = throw
        if (c.press && (c.press === 'lp' || c.press === 'lk') && Math.abs(inp.lpT - inp.lkT) < 0.09) c.press = 'throw';
        // FINISHER: the combination, while the beaten fighter stands dazed
        const finBtn = c.press && c.press !== 'throw' && other(self).st === 'trance' && self.st !== 'trance' ? readFinisher(hist, clock, c.press) : null;
        if (finBtn) {
          c.sp = finBtn;
          c.motion = true;
        } else if (clock - inp.spT < BUF && inp.sp) {
          c.sp = inp.sp;
          c.n = inp.n;
          c.press = c.press ?? 'hp';
        } else if (c.press && c.press !== 'throw') {
          const sp = readSpecial(hist, clock, c.press, lastN, self.meter);
          if (sp && !((sp === 'fireball' || sp === 'bomb') && balls.some((b) => b.alive && b.owner === self))) {
            c.sp = sp;
            c.motion = true;
          }
        }
        return c;
      };
      const packCtrl = (c: Ctrl) => [c.x, c.y, c.guard ? 1 : 0, PRESSES.indexOf(c.press), c.n, SPS.indexOf(c.sp), c.motion ? 1 : 0, c.bk ? 1 : 0, c.bkN, c.dash ? 1 : 0, c.dashN];
      const unpackCtrl = (a: number[]): Ctrl => ({ x: a[0], y: a[1], guard: !!a[2], press: PRESSES[a[3]] ?? null, n: a[4], sp: SPS[a[5]] ?? null, motion: !!a[6], bk: !!a[7], bkN: a[8], dash: !!a[9], dashN: a[10] ?? 0 });

      // ================= live fight: snapshots & messages =================
      const r3 = (n: number) => Math.round(n * 1000) / 1000;
      const packF = (f: Fighter) => [
        r3(f.x), r3(f.y), r3(f.vx), r3(f.vy), f.face, r3(f.hp), r3(f.trail), Math.round(f.meter), f.wins, STS.indexOf(f.st), f.move ? MOVES.indexOf(f.move) : -1, r3(f.t), f.launched ? 1 : 0, r3(f.stun), f.lowHit ? 1 : 0,
        f.guard ? 1 : 0, f.crouchHold ? 1 : 0, r3(f.invul), f.aura.visible ? 1 : 0, f.dashDir, f.str, f.combo, f.comboBy ? f.comboBy.idx : -1, f.juggle, f.connected ? 1 : 0,
        clock - f.streakT < STREAK_GAP ? f.streak : 0,
        r3(f.cm),
      ];
      const unpackF = (f: Fighter, a: number[]) => {
        f.tx = a[0];
        f.ty = a[1];
        f.vx = a[2];
        f.vy = a[3];
        f.face = a[4];
        f.hp = a[5];
        f.trail = a[6];
        f.meter = a[7];
        f.wins = a[8];
        f.st = STS[a[9]] ?? 'stand';
        f.move = a[10] >= 0 ? MOVES[a[10]] : null;
        f.t = a[11];
        f.launched = !!a[12];
        f.stun = a[13];
        f.lowHit = !!a[14];
        f.guard = !!a[15];
        f.crouchHold = !!a[16];
        f.invul = a[17];
        f.aura.visible = !!a[18];
        f.dashDir = a[19];
        f.str = a[20];
        f.combo = a[21];
        f.comboBy = a[22] >= 0 ? F[a[22]] : null;
        f.juggle = a[23];
        f.connected = !!a[24];
        f.cm = a[26] ?? 0;
        if ((a[25] ?? 0) !== (clock - f.streakT < STREAK_GAP ? f.streak : 0)) {
          f.streak = a[25] ?? 0;
          f.streakT = f.streak ? clock : -99;
        }
      };
      const snapshot = () => ({
        t: 's',
        f: [packF(F[0]), packF(F[1])],
        b: balls.filter((b) => b.alive).map((b) => [b.id, r3(b.x), b.dir, b.owner.idx, b.str, b.kind, r3(b.y)]),
        r: [round, r3(roundT), tiebreak ? 1 : 0, STAGE_IDS.indexOf(stageId), fighting ? 1 : 0, r3(freeze), freezeBy ? freezeBy.idx : -1, focus ? focus.idx : -1, r3(focusT), r3(timeScale), r3(hitStop)],
        sc: [books[0].score, books[1].score],
        e: evq.splice(0),
      });
      const guestBalls = new Map<number, Ball>();
      interface Snap {
        f: number[][];
        b: number[][];
        r: number[];
        sc: number[];
        e: Ev[];
      }
      const applySnapshot = (s: Snap) => {
        unpackF(F[0], s.f[0]);
        unpackF(F[1], s.f[1]);
        const [rd, rt, tb, si, fi, fz, fzb, fo, foT, ts, hs] = s.r;
        round = rd;
        roundT = rt;
        tiebreak = !!tb;
        const sid = STAGE_IDS[si];
        if (sid && sid !== stageId) setStage(sid);
        fighting = !!fi;
        freeze = fz;
        freezeBy = fzb >= 0 ? F[fzb] : null;
        focus = fo >= 0 ? F[fo] : null;
        focusT = foT;
        timeScale = ts;
        hitStop = hs;
        const seen = new Set<number>();
        for (const [id, x, dir, owner, str, kind = 0, y = 1.45] of s.b) {
          seen.add(id);
          let b = guestBalls.get(id);
          if (!b) {
            const k = kind === 1 ? 1 : 0;
            b = { id, kind: k, x, y, vy: 0, dir, str, owner: F[owner as 0 | 1], ...ballMeshes(k, owner as 0 | 1), alive: true };
            guestBalls.set(id, b);
          }
          b.x = x;
          b.y = y;
        }
        for (const [id, b] of guestBalls)
          if (!seen.has(id)) {
            killBall(b);
            guestBalls.delete(id);
          }
        balls.length = 0;
        balls.push(...guestBalls.values());
        if (s.sc[1] !== guestScore) pushHud({ score: s.sc[1] }, true);
        guestScore = s.sc[1];
        for (const e of s.e) runEv(e);
        if (!vsStarted) {
          vsStarted = true;
          playing = true;
          pushHud({ wait: '' }, true);
        }
      };
      const forfeit = (why: string) => {
        if (finished || !isVersus) return;
        if (isHost) {
          books[0].record(award(MATCH_WIN, {}), { 'Matches won': MATCH_WIN });
          finishRun(books[0].score, books[0].breakdown(), `YOU WIN · ${why}`, true);
        } else {
          const bonus = award(MATCH_WIN, {}).total;
          finishRun(guestScore + bonus, { 'Matches won': bonus }, `YOU WIN · ${why}`, true);
        }
      };
      const onMessage = (raw: unknown) => {
        if (!raw || typeof raw !== 'object') return;
        const m = raw as { t?: string; c?: number[]; s?: [number, number]; b?: unknown; w?: number; why?: string };
        if (m.t === 'ready') {
          remoteReady = true;
          if (isGuest && localReady && !vsStarted) link?.send({ t: 'ready' });
        } else if (m.t === 'i' && isHost && Array.isArray(m.c)) remote = { c: unpackCtrl(m.c), at: clock };
        else if (m.t === 's' && isGuest) applySnapshot(raw as Snap);
        else if (m.t === 'end' && isGuest && !finished && m.s) finishRun(m.s[1], m.b ?? {}, m.w === 1 ? `YOU WIN · ${m.why ?? 'MATCH'}` : `${F[0].name} WINS · ${m.why ?? 'MATCH'}`, m.w === 1);
        else if (m.t === 'bye' && !finished && (vsStarted || localReady)) forfeit('OPPONENT LEFT');
      };
      if (vs) {
        link = new VersusLink(vs.code, vs.host, vs.call, onMessage, (st: LinkState) => pushHud({ link: st === 'p2p' ? 'DIRECT' : st === 'relay' ? 'RELAY' : '' }, true), { forceRelay: vs.forceRelay });
        link.start();
        pushHud({ wait: `Connecting to ${vs.opp.name}…` }, true);
      }

      // ================= drawing =================
      const nearArm = (f: Fighter) => (f.face > 0 ? f.inst.leftArm : f.inst.rightArm);
      const farArm = (f: Fighter) => (f.face > 0 ? f.inst.rightArm : f.inst.leftArm);
      const nearLeg = (f: Fighter) => (f.face > 0 ? f.inst.leftLeg : f.inst.rightLeg);
      const farLeg = (f: Fighter) => (f.face > 0 ? f.inst.rightLeg : f.inst.leftLeg);
      const nearHand = (f: Fighter) => f.hands[f.face > 0 ? 0 : 1] ?? nearArm(f);
      const farHand = (f: Fighter) => f.hands[f.face > 0 ? 1 : 0] ?? farArm(f);
      const threatened = (f: Fighter) => Math.abs(other(f).x - f.x) < 3 || balls.some((b) => b.alive && b.owner !== f);
      const P: Pose = { ...POSE0 };
      const hA = new THREE.Vector3();
      const hB = new THREE.Vector3();
      const sh = new THREE.Vector3();
      const upV = new THREE.Vector3(0, 1, 0);
      const dirV = new THREE.Vector3();
      /** Mid-point between the two fists (where the beam and the charge orbs come from). */
      const handsMid = (f: Fighter, out: THREE.Vector3) => {
        nearHand(f).getWorldPosition(hA);
        farHand(f).getWorldPosition(hB);
        return out.copy(hA).add(hB).multiplyScalar(0.5);
      };
      const drawFighter = (f: Fighter, t: number, dt: number) => {
        const a = f.inst;
        a.updateAnimation(t, 'idle', dt);
        const SD = STANCE[f.style];
        Object.assign(P, SD.p);
        // stance rhythm: the classic fighting-game bounce, a little different for every style
        const bounce = Math.sin(t * SD.bob + f.idx * 1.7);
        P.drop += bounce * SD.amp;
        P.na += bounce * 0.05;
        P.fa -= bounce * 0.04;
        P.hd += bounce * 0.02;
        let rate = 16;
        let spin = 0;
        let visible = true;
        let streakArm: THREE.Object3D | null = null;
        let streakHand: THREE.Object3D | null = null;
        let streakA = 0;
        f.wind.visible = false;
        f.beam.visible = false;
        f.orb.visible = false;
        f.stars.visible = f.st === 'dizzy' || f.st === 'trance';
        // walking speed from how far he moved this frame
        const walkV = dt > 0 ? (f.x - f.lastX) / dt : 0;
        f.lastX = f.x;
        const m = f.move ? MV[f.move] : null;
        const prog = m ? THREE.MathUtils.clamp((f.t - m.start) / Math.max(0.01, m.active), 0, 1) : 0;
        const ext = m ? (f.t < m.start ? f.t / m.start : f.t < m.start + m.active + 0.06 ? 1 : Math.max(0, 1 - (f.t - m.start - m.active - 0.06) / Math.max(0.08, m.rec))) : 0;
        // snap: peaks the instant the strike lands its active frames, then eases (drives arm stretch + streak)
        const snap = m && f.t >= m.start ? Math.max(0, 1 - (f.t - m.start) / Math.max(0.06, m.active + 0.05)) : 0;
        const crouchPose = () => {
          P.nl = -1.05;
          P.fl = 0.95;
          P.drop = 0.3;
          P.tor = 0.5;
          P.na = -1.5;
          P.fa = -1.2;
          P.nlz = 0.12;
          P.flz = 0.12;
        };
        const guardPose = () => {
          P.na = -2.25;
          P.ni = 0.85;
          P.fa = -2.0;
          P.fi = 0.9;
          P.tor = 0.05;
          P.lean = 0.08;
          P.hd = 0.15;
          P.tw = 0.05;
        };
        const airLegs = () => {
          P.nl = -1.3;
          P.fl = -0.4;
        };
        switch (f.st) {
          case 'intro': {
            // pre-fight ritual, then settle into the stance
            const k = Math.max(0, Math.sin(Math.min(1, f.t / 1.2) * Math.PI));
            if (f.style === 'karate') {
              P.tor += 0.85 * k; // a bow
              P.na += (0 - P.na) * k;
              P.fa += (0 - P.fa) * k;
              P.ni = P.fi = 0.15;
              P.hd += 0.3 * k;
            } else if (f.style === 'boxer') {
              const bump = Math.sin(f.t * 10) > 0 ? 1 : 0;
              P.na = P.fa = -1.55;
              P.ni = P.fi = 1.15 - bump * 0.2 * k; // gloves bump together
              P.drop += 0.03 * bump;
            } else {
              P.na = P.fa = -1.35; // fist-in-palm salute
              P.ni = P.fi = 1.25;
              P.tor = 0.35 * k + 0.1;
              P.nl = -0.1;
              P.fl = 0.1;
            }
            rate = 9;
            break;
          }
          case 'stand':
            if (f.guard && threatened(f)) guardPose();
            else if (Math.abs(walkV) > 0.4 && grounded(f)) {
              // walk cycle: legs swing, hips twist, a small step bounce
              const fwd = Math.sign(walkV) === f.face;
              f.walkPh += dt * SD.walk * (fwd ? 1 : 0.8) * Math.min(1.4, Math.abs(walkV) / 3);
              const sw = Math.sin(f.walkPh);
              P.nl += sw * 0.5;
              P.fl -= sw * 0.5;
              P.drop += Math.abs(Math.cos(f.walkPh)) * 0.05 - 0.02;
              P.tor += fwd ? 0.06 : -0.04;
              P.tw += sw * 0.07;
              P.na += sw * 0.08;
              P.fa -= sw * 0.08;
              rate = 20;
            }
            if (f.meter >= 100 && dt > 0 && Math.random() < 0.3) particles.emit(pv.set(f.x + (Math.random() - 0.5) * 0.8, f.y + Math.random() * 2, 0.2), f.idx === 0 ? 0xc4b5fd : 0xfda4af, { count: 1, speed: 0.4, life: 0.5, gravity: -2 });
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
            P.lean = f.dashDir === f.face ? 0.15 : -0.1;
            break;
          case 'air':
            P.nl = -1.3;
            P.fl = -0.5;
            P.drop = -0.05;
            P.tor = 0.25;
            spin = f.vx !== 0 && f.t < 0.55 ? -f.t * 11.4 : 0;
            break;
          case 'hitstun': {
            const k = Math.min(1, Math.max(0, f.stun / 0.4));
            if (f.lowHit) {
              P.tor = 0.7 * k;
              P.nl = -0.6;
              P.hd = 0.3 * k;
            } else {
              P.lean = 0.42 * k;
              P.tor = -0.35 * k;
              P.hd = -0.55 * k; // head snaps back
              P.tw = -0.25 * k;
            }
            P.na = -0.4;
            P.fa = -0.3;
            P.ni = 0.1;
            P.fi = 0.1;
            rate = 30;
            break;
          }
          case 'trance':
          case 'dizzy': {
            // wobbling on his feet, arms dangling, stars and birds round his head
            const w = Math.sin(f.t * 3.2);
            P.lean = w * 0.22;
            P.tor = 0.35 + Math.sin(f.t * 2.1) * 0.1;
            P.na = 0.15;
            P.fa = -0.05;
            P.ni = P.fi = 0.2;
            P.hd = 0.35 + w * 0.2;
            P.drop = 0.16;
            P.nl = -0.2;
            P.fl = 0.3;
            rate = 8;
            a.head.getWorldPosition(sh);
            f.stars.position.set(sh.x, sh.y + 0.42, sh.z);
            f.stars.rotation.y = t * 5;
            f.stars.children.forEach((c, i) => (c.position.y = Math.sin(t * 7 + i) * 0.06));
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
            P.hd = -0.4;
            P.nlz = 0.2;
            P.flz = 0.15;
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
            P.tw = 0.5 * p;
            rate = 26;
            break;
          }
          case 'rush': {
            // flurry: alternating straight punches with full hip drive, both arms streaking
            const alt = Math.floor(f.t * 16) % 2 === 0;
            P.na = alt ? -1.68 : -0.7;
            P.fa = alt ? -0.7 : -1.68;
            P.ni = alt ? 0.1 : 0.5;
            P.fi = alt ? 0.5 : 0.1;
            P.ns = alt ? 1.15 : 1;
            P.fs = alt ? 1 : 1.15;
            P.tw = alt ? -0.25 : 0.45;
            P.tor = 0.45;
            P.nl = -0.5;
            P.fl = 0.5;
            P.nlz = P.flz = 0.12;
            rate = 40;
            streakArm = alt ? nearArm(f) : farArm(f);
            streakHand = alt ? nearHand(f) : farHand(f);
            streakA = 0.8;
            if (Math.random() < 0.5) particles.emit(pv.set(f.x + f.face * 0.75, 1.45, 0.3), 0xc4b5fd, { count: 2, speed: 3, life: 0.2, gravity: 0 });
            break;
          }
          case 'rushed':
            P.lean = 0.3 + Math.sin(f.t * 40) * 0.1;
            P.tor = -0.3;
            P.na = -0.3;
            P.fa = -0.3;
            P.hd = -0.4 + Math.sin(f.t * 40) * 0.2;
            rate = 40;
            break;
          case 'win': {
            if (f.style === 'boxer') {
              const pump = Math.sin(f.t * 6) > 0;
              P.na = P.fa = pump ? -3.0 : -2.7; // both gloves up
              P.ni = P.fi = 0.35;
              P.hd = -0.2;
            } else if (f.style === 'kungfu') {
              P.na = P.fa = -1.35; // bows with the salute
              P.ni = P.fi = 1.25;
              P.tor = 0.2 + Math.max(0, Math.sin(f.t * 2.5)) * 0.5;
            } else {
              const pump = Math.sin(f.t * 8) > 0;
              P.na = pump ? -3.05 : -2.6;
              P.ni = 0.1;
              P.fa = -0.5;
              P.tor = -0.1;
              P.hd = -0.15;
            }
            break;
          }
          case 'attack':
            rate = 34;
            switch (f.move) {
              case 'lp':
              case 'jlp':
                // lead jab: snaps straight out, the rear fist stays guarding the chin
                P.na = -1.0 - ext * 0.62;
                P.ni = 0.6 - ext * 0.52;
                P.ns = 1 + snap * 0.16;
                P.fa = -1.65;
                P.fi = 0.95;
                P.tor = 0.16 + ext * 0.2;
                P.tw = -0.18 * ext;
                streakArm = nearArm(f);
                streakHand = nearHand(f);
                if (f.move === 'jlp') airLegs();
                break;
              case 'hp':
              case 'jhp':
                // rear-hand cross: hips and shoulders turn through, weight drops onto the front leg
                P.fa = -0.8 - ext * 0.88;
                P.fi = 0.65 - ext * 0.6;
                P.fs = 1 + snap * 0.2;
                P.na = -1.55;
                P.ni = 0.95;
                P.tor = 0.22 + ext * 0.3;
                P.tw = 0.2 + ext * 0.55;
                P.lean = ext * 0.08;
                P.drop += ext * 0.05;
                P.nl = -0.6 * ext - 0.3;
                P.hd = 0.1;
                spin = ext * 0.3;
                streakArm = farArm(f);
                streakHand = farHand(f);
                if (f.move === 'jhp') airLegs();
                break;
              case 'lk':
                P.nl = -0.35 - ext * 1.1;
                P.lean = -ext * 0.1;
                P.fa = -1.6;
                P.na = -1.3;
                P.tw = -0.1 * ext;
                P.fl = 0.45;
                break;
              case 'hk':
                // roundhouse: pivot on the back foot, body leans away, arms counterbalance
                P.nl = -0.35 - ext * 1.35;
                P.nlz = 0.3 * ext;
                P.fl = 0.35 + ext * 0.15;
                P.lean = -ext * 0.25;
                P.tor = -0.1;
                P.na = -0.7;
                P.fa = -0.5;
                P.ni = -0.25;
                P.fi = -0.25;
                P.tw = -0.4 * ext;
                spin = -ext * 0.55;
                break;
              case 'clp':
                crouchPose();
                P.na = -1.5 - ext * 0.12;
                P.ni = 0.1;
                P.ns = 1 + snap * 0.12;
                streakArm = nearArm(f);
                streakHand = nearHand(f);
                break;
              case 'chp':
                // the launcher: a rising uppercut out of a crouch
                crouchPose();
                P.drop = 0.3 * (1 - ext);
                P.nl = -1.05 * (1 - ext) - 0.3;
                P.fa = -1.4 - ext * 1.6;
                P.fi = 0.1;
                P.fs = 1 + snap * 0.15;
                P.tor = 0.5 - ext * 0.6;
                P.tw = 0.45 * ext;
                P.hd = -0.2 * ext;
                streakArm = farArm(f);
                streakHand = farHand(f);
                break;
              case 'clk':
                crouchPose();
                P.nl = -1.05 - ext * 0.5;
                P.drop = 0.36;
                break;
              case 'chk':
                crouchPose();
                P.drop = 0.42;
                P.nl = -1.05 - ext * 0.45;
                P.tor = 0.6;
                spin = -ext * 0.9;
                break;
              case 'jlk':
                P.nl = -1.0 - ext * 0.3;
                P.fl = -0.6;
                break;
              case 'jhk':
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
                P.tw = charge ? 0.6 : 0.2;
                P.nl = -0.6;
                P.fl = 0.6;
                P.nlz = P.flz = 0.12;
                P.drop = 0.12;
                if (charge && Math.random() < 0.7) particles.emit(pv.set(f.x - f.face * 0.2, 1.1, 0.4), f.idx === 0 ? 0x7dd3fc : 0xfdba74, { count: 1, speed: 0.6, life: 0.25, gravity: -2 });
                break;
              }
              case 'bomb': {
                // raise both hands overhead and build the bomb, then hurl it
                const charge = f.t < MV.bomb.start;
                P.na = charge ? -3.0 : -1.45;
                P.fa = charge ? -2.9 : -1.35;
                P.ni = P.fi = charge ? 0.45 : 0.3;
                P.tor = charge ? -0.2 : 0.4;
                P.lean = charge ? -0.12 : 0.1;
                P.drop = 0.1;
                P.nl = -0.55;
                P.fl = 0.55;
                if (charge) {
                  handsMid(f, sh);
                  f.orb.visible = true;
                  f.orb.position.set(sh.x, sh.y + 0.25, 0.2);
                  const g = f.t / MV.bomb.start;
                  f.orb.scale.setScalar(0.5 + g * 1.9 + Math.sin(t * 40) * 0.12);
                  if (Math.random() < 0.8) particles.emit(pv.copy(f.orb.position), f.idx === 0 ? 0xc4b5fd : 0xfdba74, { count: 2, speed: 1.4, life: 0.25, gravity: -1 });
                }
                break;
              }
              case 'beam': {
                const mm = MV.beam;
                if (f.t < mm.start) {
                  // cup the hands at the hip and gather the energy
                  const g = f.t / mm.start;
                  P.na = 0.55;
                  P.fa = 0.45;
                  P.ni = P.fi = 1.05;
                  P.tor = -0.1;
                  P.tw = 0.75;
                  P.drop = 0.24;
                  P.nl = -0.75;
                  P.fl = 0.75;
                  P.nlz = P.flz = 0.18;
                  P.hd = 0.1;
                  rate = 14;
                  handsMid(f, sh);
                  f.orb.visible = true;
                  f.orb.position.set(sh.x, sh.y, 0.25);
                  f.orb.scale.setScalar(0.4 + g * 1.5 + Math.sin(t * 50) * 0.15);
                  if (Math.random() < 0.9) {
                    // sparks drawn in toward the hands
                    const ang = Math.random() * Math.PI * 2;
                    particles.emit(pv.set(sh.x + Math.cos(ang) * 0.9, sh.y + Math.sin(ang) * 0.9, 0.25), f.idx === 0 ? 0x93c5fd : 0xf9a8d4, { count: 1, speed: 0.5, life: 0.3, gravity: 0 });
                  }
                } else if (f.t <= mm.start + mm.active) {
                  // thrust both palms out — and the beam
                  const u = (f.t - mm.start) / mm.active;
                  P.na = P.fa = -1.58;
                  P.ni = P.fi = 0.98;
                  P.ns = P.fs = 1.1;
                  P.tor = 0.3;
                  P.tw = 0.35;
                  P.lean = 0.1;
                  P.drop = 0.18;
                  P.nl = -0.85;
                  P.fl = 0.85;
                  P.nlz = P.flz = 0.2;
                  rate = 40;
                  handsMid(f, sh);
                  const L = beamReach(f);
                  const fade = u > 0.85 ? (1 - u) / 0.15 : 1;
                  const pulse = Math.sin(t * 60) * 0.04 + Math.sin(t * 23) * 0.03;
                  f.beam.visible = true;
                  f.beam.position.set(sh.x + f.face * 0.15, sh.y, 0.2);
                  f.beam.rotation.set(0, f.face > 0 ? 0 : Math.PI, 0);
                  const rc = (0.12 + pulse * 0.6) * fade;
                  const ro = (0.34 + pulse * 2.5) * (0.4 + 0.6 * fade);
                  f.beamCore.scale.set(L, rc, rc);
                  f.beamOuter.scale.set(L, ro, ro);
                  f.beamOuter.rotation.x = t * 9;
                  (f.beamCore.material as THREE.MeshBasicMaterial).opacity = Math.min(1, fade * 1.2);
                  (f.beamOuter.material as THREE.MeshBasicMaterial).opacity = 0.6 * fade;
                  f.beamTip.position.set(L, 0, 0);
                  f.beamTip.scale.setScalar((1.6 + Math.sin(t * 40) * 0.3) * (0.5 + fade * 0.5));
                  f.beamRoot.scale.setScalar(1.1 + Math.sin(t * 35) * 0.2);
                  if (dt > 0) {
                    particles.emit(pv.set(f.beam.position.x + f.face * L, sh.y, 0.3), f.idx === 0 ? 0x93c5fd : 0xf9a8d4, { count: 3, speed: 4, life: 0.3, gravity: 0 });
                    if (Math.random() < 0.6) particles.emit(pv.set(f.beam.position.x + f.face * Math.random() * L, sh.y + (Math.random() - 0.5) * 0.5, 0.3), 0xffffff, { count: 1, speed: 1.2, life: 0.2, gravity: 0 });
                  }
                }
                break;
              }
              case 'upper':
                if (!f.launched) {
                  crouchPose();
                  P.drop = 0.25;
                } else {
                  P.fa = -3.05;
                  P.fi = 0.05;
                  P.na = -0.5;
                  P.fs = 1.12;
                  P.nl = -0.9;
                  P.fl = 0.25;
                  P.tor = -0.1;
                  P.tw = 0.4;
                  spin = f.vy > 0 ? f.t * 14 : 0;
                  if (f.vy > 0 && Math.random() < 0.9) particles.emit(pv.set(f.x + f.face * 0.25, f.y + 2.2, 0.3), 0xfb923c, { count: 2, speed: 1.2, life: 0.3, gravity: -3 });
                }
                break;
              case 'spin':
                if (f.t >= MV.spin.start && f.t <= MV.spin.start + MV.spin.active * (f.str ? 1.45 : 1)) {
                  f.spinA += dt * 20;
                  spin = f.spinA;
                  f.wind.visible = true;
                  f.wind.rotation.z = f.spinA * 0.7;
                  f.wind.scale.setScalar(1 + Math.sin(t * 30) * 0.08);
                  if (Math.random() < 0.6) particles.emit(pv.set(f.x, f.y + 0.6, 0.2), f.idx === 0 ? 0x7dd3fc : 0xfdba74, { count: 2, speed: 2, life: 0.25, gravity: 0 });
                }
                P.nl = -1.57;
                P.fl = 0.15;
                P.na = -1.2;
                P.fa = -1.2;
                P.ni = -1.1;
                P.fi = -1.1;
                P.drop = -0.05;
                break;
              case 'rocket':
                P.fa = -1.68;
                P.fi = 0.1;
                P.fs = 1.18;
                P.na = -1.2;
                P.tor = 0.55;
                P.tw = 0.6;
                P.nl = -0.6;
                P.fl = 0.9;
                streakArm = farArm(f);
                streakHand = farHand(f);
                streakA = 0.7;
                if (Math.random() < 0.7) particles.emit(pv.set(f.x + f.face * 0.9, f.y + 1.45, 0.3), 0xfb923c, { count: 2, speed: 1.8, life: 0.2, gravity: 0 });
                break;
              case 'slide':
                P.drop = 0.5;
                P.lean = 0.7;
                P.nl = -1.5;
                P.fl = -0.4;
                P.na = -0.4;
                P.fa = -0.2;
                if (Math.random() < 0.4) particles.emit(pv.set(f.x, 0.1, 0.2), 0x8b7d6b, { count: 2, speed: 1, life: 0.4, gravity: -0.4 });
                break;
              case 'teleport':
                visible = !(f.t > MV.teleport.start * 0.3 && f.t < MV.teleport.start);
                P.fa = -0.8 - ext * 0.85;
                P.fi = 0.6 - ext * 0.5;
                P.fs = 1 + snap * 0.15;
                P.tor = 0.4 * ext;
                P.tw = 0.5 * ext;
                break;
              case 'throw':
                P.na = -1.55;
                P.fa = -1.55;
                P.ni = 0.35;
                P.fi = 0.35;
                P.tor = 0.25;
                break;
              case 'rev':
                P.na = -1.62;
                P.fa = -1.62;
                P.ni = 0.3;
                P.fi = 0.3;
                P.tor = 0.4;
                P.tw = 0.3;
                if (Math.random() < 0.6) particles.emit(pv.set(f.x + f.face * 0.9, 1.4, 0.3), 0x34d399, { count: 2, speed: 2, life: 0.2, gravity: 0 });
                break;
              case 'super':
                P.tor = 0.55;
                P.na = -1.7;
                P.fa = -0.8;
                P.nl = -0.8;
                P.fl = 0.8;
                P.tw = 0.4;
                if (Math.random() < 0.8) particles.emit(pv.set(f.x - f.face * 0.3, 1.2, 0.2), f.idx === 0 ? 0xc4b5fd : 0xfda4af, { count: 3, speed: 1.5, life: 0.3, gravity: 0 });
                break;
            }
            break;
        }
        if (f.st === 'gone') visible = false;
        // ---- finishers (both screens draw them from the winner's move + time)
        if (f.st === 'attack' && f.move && FINISHERS.has(f.move)) {
          const o = other(f);
          const t2 = f.t;
          rate = 26;
          if (f.move === 'fin1') {
            // DRAGON INFERNO: summon, then drive the fire up through him
            const up = t2 < 0.5;
            P.na = P.fa = up ? -3.0 : -1.4;
            P.ni = P.fi = up ? 0.3 : 0.6;
            P.tor = up ? -0.2 : 0.45;
            P.drop = up ? 0.05 : 0.25;
            P.nl = -0.6;
            P.fl = 0.6;
            P.nlz = P.flz = 0.15;
            if (Math.random() < 0.8) particles.emit(pv.set(f.x, f.y + (up ? 2.6 : 1.3), 0.3), 0xf97316, { count: 2, speed: 1.4, life: 0.3, gravity: -2 });
            const on = t2 > 0.45 && t2 < 2.5;
            pillar.visible = on;
            if (on) {
              const g = Math.min(1, (t2 - 0.45) / 0.25);
              const fade = t2 > 2.1 ? Math.max(0, (2.5 - t2) / 0.4) : 1;
              pillar.position.set(o.x, 0, 0.1);
              const r = (0.75 + Math.sin(t * 30) * 0.08) * fade;
              pillarOuter.scale.set(r, 7 * g, r);
              pillarInner.scale.set(r * 0.55, 7 * g, r * 0.55);
              pillarOuter.rotation.y = t * 4;
              (pillarOuter.material as THREE.MeshBasicMaterial).opacity = 0.6 * fade;
              (pillarInner.material as THREE.MeshBasicMaterial).opacity = 0.85 * fade;
              if (dt > 0) particles.emit(pv.set(o.x + (Math.random() - 0.5) * 1.2, Math.random() * 3, 0.3), Math.random() < 0.5 ? 0xf97316 : 0xfde047, { count: 3, speed: 2.5, life: 0.6, gravity: -6 });
              if (o.st !== 'gone') o.flash = 0.05;
            }
          } else if (f.move === 'fin2') {
            // SKY SHATTER: dash in, then the uppercut that sends him into the sky
            if (t2 < 0.45) {
              P.tor = 0.55;
              P.nl = -0.9;
              P.fl = 0.7;
              P.lean = 0.15;
            } else if (t2 < 1.0) {
              P.fa = -3.05;
              P.fi = 0.05;
              P.fs = 1.15;
              P.na = -0.5;
              P.nl = -0.9;
              P.fl = 0.25;
              P.tw = 0.45;
              streakArm = farArm(f);
              streakHand = farHand(f);
              streakA = 0.8;
              if (Math.random() < 0.9) particles.emit(pv.set(f.x + f.face * 0.3, f.y + 2.4, 0.3), 0xfde047, { count: 2, speed: 1.5, life: 0.3, gravity: -3 });
            } else {
              P.hd = -0.6; // watches him go
              P.na = -0.4;
              P.fa = -2.9;
            }
            if (o.st === 'thrown' && dt > 0) particles.emit(pv.set(o.x, o.y + 1, 0.3), 0xfde047, { count: 2, speed: 1, life: 0.4, gravity: 0 });
          } else {
            // THUNDER CRUSH: call the lightning down on him
            P.fa = -3.1;
            P.fi = 0.2;
            P.na = -1.2;
            P.tor = -0.1;
            P.nl = -0.5;
            P.fl = 0.5;
            const strike = (t2 > 0.55 && t2 < 0.7) || (t2 > 0.95 && t2 < 1.1) || (t2 > 1.35 && t2 < 1.55);
            if (strike && o.st !== 'gone') {
              drawBolt(o.x, 1.2);
              o.flash = 0.08;
              if (dt > 0) particles.emit(pv.set(o.x, 1.2, 0.3), 0xbfdbfe, { count: 6, speed: 4, life: 0.25, gravity: 0 });
            } else bolt.visible = false;
            if (Math.random() < 0.6) particles.emit(pv.set(f.x - f.face * 0.1, f.y + 2.7, 0.3), 0x93c5fd, { count: 1, speed: 1.2, life: 0.25, gravity: 0 });
          }
        }
        // wind-up before the strike (anticipation), then a sharp snap
        if (f.st === 'attack' && m && f.move && MV[f.move].rank !== undefined && f.t < m.start) {
          const wind = Math.sin((f.t / m.start) * Math.PI);
          if (KICKS.has(f.move)) {
            P.nl += wind * 0.55;
            P.drop += wind * 0.05;
            P.lean -= wind * 0.08;
          } else if (f.move.endsWith('hp')) {
            P.fa += wind * 0.55;
            P.tw -= wind * 0.3;
            P.tor -= wind * 0.12;
            spin -= wind * 0.3;
          } else {
            P.na += wind * 0.4;
            P.tor -= wind * 0.1;
          }
          rate = 40;
        }
        if (f.st === 'attack' && m && f.move && MV[f.move].rank !== undefined) rate = Math.max(rate, f.t >= m.start ? 60 : 46);
        // kick swoosh arcs
        if (f.st === 'attack' && m && f.move && KICKS.has(f.move)) {
          if (f.t < m.start) f.swooshed = false;
          else if (!f.swooshed) {
            f.swooshed = true;
            swoosh(f, !!m.heavy, m.height === 'low', !!m.air);
          }
        }
        const k = 1 - Math.exp(-dt * rate);
        const cur = f.pose;
        for (const key of POSE_KEYS) cur[key] += (P[key] - cur[key]) * k;
        const na = nearArm(f);
        const side = na === a.leftArm ? 1 : -1;
        na.rotation.set(cur.na, 0, cur.ni * side);
        farArm(f).rotation.set(cur.fa, 0, -cur.fi * side);
        na.scale.set(1, cur.ns, 1);
        farArm(f).scale.set(1, cur.fs, 1);
        const nl = nearLeg(f);
        // spread the legs outward (left leg out = −z, right leg out = +z)
        nl.rotation.set(cur.nl, 0, nl === a.leftLeg ? -cur.nlz : cur.nlz);
        const fl = farLeg(f);
        fl.rotation.set(cur.fl, 0, fl === a.leftLeg ? -cur.flz : cur.flz);
        a.torso.rotation.x = cur.tor;
        // twist: + turns the far (rear) shoulder toward him; the head keeps looking at him
        a.torso.rotation.y = -cur.tw * side;
        a.head.rotation.y = cur.tw * side * 0.75;
        a.head.rotation.x = cur.hd;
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
        const wantZ = f.face * cur.lean + (f.st === 'air' ? spin * Math.sign(f.vx || 1) : 0);
        h.rotation.z = f.st === 'air' && spin ? wantZ : h.rotation.z + (wantZ - h.rotation.z) * Math.min(1, dt * rate);
        if ((f.st === 'hitstun' || f.st === 'rushed') && hitStop > 0) h.position.x += (Math.random() - 0.5) * 0.08;
        a.group.visible = visible && !(f.invul > 0 && f.st === 'rise' && Math.floor(t * 20) % 2 === 1);
        // punch streak: a tapered light trail from the shoulder to the fist as the strike snaps out
        const sa = streakArm && streakHand ? Math.max(streakA, snap * 0.75) : 0;
        if (sa > 0.04 && streakArm && streakHand && a.group.visible) {
          streakArm.getWorldPosition(sh);
          streakHand.getWorldPosition(hA);
          dirV.subVectors(hA, sh);
          const len = dirV.length();
          if (len > 0.05) {
            f.streakM.visible = true;
            f.streakM.position.copy(sh);
            f.streakM.quaternion.setFromUnitVectors(upV, dirV.divideScalar(len));
            f.streakM.scale.set(1, len * 1.1, 1);
            f.streakMat.opacity = sa;
          } else f.streakM.visible = false;
        } else f.streakM.visible = false;
        // impact squash
        const sq = f.squash;
        h.scale.set(1 + 0.07 * sq, 1 - 0.09 * sq, 1 + 0.07 * sq);
        f.squash *= Math.pow(0.0002, Math.max(dt, 0.004));
        // white hit flash
        if (f.flash > 0) {
          f.flash -= Math.max(dt, 0.008);
          for (const x of f.mats) {
            x.m.emissive.setRGB(1, 1, 1);
            x.m.emissiveIntensity = 0.9;
          }
          if (f.flash <= 0)
            for (const x of f.mats) {
              x.m.emissive.copy(x.c);
              x.m.emissiveIntensity = x.i;
            }
        }
        // contact shadow
        f.blob.position.set(f.x, 0.014, 0.05);
        const bs = Math.max(0.35, 1 - f.y * 0.28);
        f.blob.scale.set(bs, bs, 1);
        f.blob.visible = a.group.visible;
        if (f.aura.visible) {
          (f.aura.material as THREE.SpriteMaterial).opacity = 0.55 + Math.sin(t * 30) * 0.2;
          f.aura.scale.set(3.2 + Math.sin(t * 12) * 0.2, 3.6, 1);
        }
      };

      // ================= start / keyboard =================
      const resetArcade = () => {
        rng = mulberry32(seedRef.current ?? randomSeed());
        books[0] = new ScoreBook();
        books[1] = new ScoreBook();
        level = 0;
        lastStage = null;
        F[0].meter = 0;
        if (process.env.NEXT_PUBLIC_RA_TEST_AUTH === '1') {
          try {
            if (localStorage.getItem('ra.clash.fullMeter')) F[0].meter = 100;
            testFin = !!localStorage.getItem('ra.clash.finTest');
          } catch {}
        }
        particles.clear();
        sfx?.clear();
        pushHud({ ...INITIAL_HUD, you, n0: F[0].name }, true);
        beginMatch();
      };
      const beginVersus = () => {
        rng = mulberry32(seedRef.current ?? randomSeed());
        books[0] = new ScoreBook();
        books[1] = new ScoreBook();
        vsStarted = true;
        playing = true;
        pushHud({ wait: '' }, true);
        beginMatch();
      };
      api.current.start = () => {
        sound.startMusic(0.24);
        primeVoice();
        if (!isVersus) {
          playing = true;
          resetArcade();
          return;
        }
        localReady = true;
        readyAt = clock;
        link?.send({ t: 'ready' });
        if (!vsStarted) pushHud({ wait: `Waiting for ${vs!.opp.name}…` }, true);
      };

      const keyHold: Record<string, 'kl' | 'kr' | 'ku' | 'kd' | 'kblock'> = { a: 'kl', arrowleft: 'kl', d: 'kr', arrowright: 'kr', w: 'ku', arrowup: 'ku', s: 'kd', arrowdown: 'kd', l: 'kblock', ' ': 'kblock' };
      const keyPress: Record<string, Btn | 'beam' | 'super' | 'dash' | 'cmode' | 'throw'> = { u: 'lp', i: 'hp', j: 'lk', k: 'hk', o: 'beam', p: 'super', y: 'cmode', n: 'throw', shift: 'dash', ';': 'dash', h: 'dash' };
      const onKey = (down: boolean) => (e: KeyboardEvent) => {
        const kk = e.key.toLowerCase();
        const h = keyHold[kk];
        const p = keyPress[kk];
        if (!h && !p) return;
        e.preventDefault();
        const inp = input.current;
        if (h) {
          if (h === 'kblock' && down && !e.repeat) {
            inp.bkT = clock;
            inp.bkN += 1;
          }
          inp[h] = down;
          inp.dirs.push({ x: (inp.kr ? 1 : 0) - (inp.kl ? 1 : 0), y: (inp.ku ? 1 : 0) - (inp.kd ? 1 : 0), t: clock });
        } else if (down && !e.repeat) {
          if (p === 'dash') {
            inp.dashT = clock;
            inp.dashN += 1;
            return;
          }
          inp.n += 1;
          if (p === 'super' || p === 'beam' || p === 'cmode') {
            inp.sp = p;
            inp.spT = clock;
          } else if (p === 'throw') {
            // THROW key = LP + LK together
            inp.press = 'lp';
            inp.pressT = inp.lpT = inp.lkT = clock;
          } else {
            inp.press = p;
            inp.pressT = clock;
            if (p === 'lp') inp.lpT = clock;
            if (p === 'lk') inp.lkT = clock;
          }
        }
      };
      const kd = onKey(true);
      const ku = onKey(false);
      window.addEventListener('keydown', kd);
      window.addEventListener('keyup', ku);
      const bye = () => link?.send({ t: 'bye' });
      window.addEventListener('pagehide', bye);

      placeFighters();
      void loadVoice(); // decode the announcer clips while the menu is up

      // ================= gamepads (standard mapping) =================
      // left stick / d-pad move · X LP · Y HP · A LK · B HK · LB/LT block · RB dash · RT super
      const padPrev: boolean[] = [];
      const pollPad = () => {
        const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : null;
        const gp = pads ? Array.from(pads).find((p) => p && p.connected) : null;
        const inp = input.current;
        if (!gp) {
          if (inp.gx || inp.gy) {
            inp.gx = inp.gy = 0;
            inp.dirs.push({ x: 0, y: 0, t: clock });
          }
          return;
        }
        const b = (i: number) => !!gp.buttons[i]?.pressed;
        const ax = gp.axes[0] ?? 0;
        const ay = gp.axes[1] ?? 0;
        const gx = b(15) ? 1 : b(14) ? -1 : Math.abs(ax) > 0.45 ? Math.sign(ax) : 0;
        const gy = b(12) ? 1 : b(13) ? -1 : Math.abs(ay) > 0.45 ? -Math.sign(ay) : 0;
        if (gx !== inp.gx || gy !== inp.gy) {
          inp.gx = gx;
          inp.gy = gy;
          inp.dirs.push({ x: gx, y: gy, t: clock });
        }
        const edge = (i: number) => b(i) && !padPrev[i];
        const map: [number, Btn][] = [
          [2, 'lp'],
          [3, 'hp'],
          [0, 'lk'],
          [1, 'hk'],
        ];
        for (const [i, btn] of map)
          if (edge(i)) {
            inp.n += 1;
            inp.press = btn;
            inp.pressT = clock;
            if (btn === 'lp') inp.lpT = clock;
            if (btn === 'lk') inp.lkT = clock;
          }
        if (edge(7) || edge(9)) {
          // RT = DRAGON BEAM · START = RUSH STORM
          inp.n += 1;
          inp.sp = edge(7) ? 'beam' : 'super';
          inp.spT = clock;
        }
        if (edge(5)) {
          inp.dashT = clock;
          inp.dashN += 1;
        }
        if (edge(10) || edge(8)) {
          // L3 / SELECT = COMBO MODE (half a meter)
          inp.n += 1;
          inp.sp = 'cmode';
          inp.spT = clock;
        }
        if (edge(11)) {
          // R3 = THROW
          inp.n += 1;
          inp.press = 'lp';
          inp.pressT = inp.lpT = inp.lkT = clock;
        }
        const blk = b(4) || b(6);
        if (blk && !inp.gblock) {
          inp.bkT = clock;
          inp.bkN += 1;
        }
        inp.gblock = blk;
        for (let i = 0; i < gp.buttons.length; i++) padPrev[i] = b(i);
      };

      // ================= the loop =================
      engine.addUpdate((rawDt, t) => {
        const real = Math.min(rawDt, 1 / 30);
        clock += real;
        input.current.clock = clock;
        link?.tick();
        pollPad();
        if (slowT > 0 && isHost) {
          slowT -= real;
          if (slowT <= 0) timeScale = 1;
        }
        const gameSpeed = SPEEDS[input.current.speed];
        let dt = real * timeScale * gameSpeed;
        if (hitStop > 0) {
          if (isHost) hitStop -= real;
          dt = 0;
        }
        if (freeze > 0) {
          if (isHost) {
            freeze -= real;
            if (freeze <= 0) freezeBy = null;
          }
          dt = 0;
        }

        if (isVersus && !finished) {
          // start once both have tapped play; give up on a no-show or a dropped connection
          if (isHost && localReady && remoteReady && !vsStarted && link && link.state !== 'connecting') beginVersus();
          if (localReady && !vsStarted && clock - readyAt > 40) forfeit('OPPONENT DIDN’T SHOW');
          if (vsStarted && link && link.silence > 9) forfeit('OPPONENT DISCONNECTED');
          if (localReady && !vsStarted && Math.floor(clock * 2) !== Math.floor((clock - real) * 2)) link?.send({ t: 'ready' });
        }

        if (isHost) {
          if (between > 0) {
            between -= real;
            if (between <= 0 && afterBetween) {
              const fn = afterBetween;
              afterBetween = null;
              fn();
            }
          }
          if (dt > 0 && (!isVersus || vsStarted)) {
            const mine = fighting ? myCtrl(F[0]) : NO_CTRL;
            let theirs: Ctrl;
            if (isVersus) {
              const rc = remote.c;
              const freshBtn = clock - remote.at < BUF + 0.1;
              theirs = fighting ? { ...rc, press: freshBtn ? rc.press : null, sp: freshBtn ? rc.sp : null, bk: freshBtn && rc.bk, dash: freshBtn && rc.dash } : NO_CTRL;
            } else theirs = aiCtrl(F[1], dt);
            step(F[0], mine, dt);
            if (F[0].justStarted) {
              input.current.press = null;
              input.current.sp = null;
              hist.length = 0;
            }
            step(F[1], theirs, dt);
            keepApart(F[0], F[1]);

            for (const b of balls) {
              if (!b.alive) continue;
              const tgt = other(b.owner);
              if (b.kind === 1) {
                // energy bomb: arcs through the air, bursts on him, on a fireball or on the floor
                b.x += b.dir * (b.str ? 6.6 : 4.6) * dt;
                b.vy -= 11 * dt;
                b.y += b.vy * dt;
                const hitBody = Math.abs(b.x - tgt.x) < 0.62 && b.y > tgt.y - 0.1 && b.y < tgt.y + 2.3 && hittable(tgt);
                const clashB = balls.find((o2) => o2 !== b && o2.alive && o2.owner !== b.owner && Math.abs(o2.x - b.x) < 0.6 && Math.abs(o2.y - b.y) < 0.7);
                if (clashB) killBall(clashB);
                if (hitBody || clashB || b.y <= 0.32 || Math.abs(b.x) > HALF + 0.4) bombBlast(b);
                continue;
              }
              b.x += b.dir * (b.str ? 8 : 5.6) * dt;
              const clash = balls.find((o2) => o2 !== b && o2.alive && o2.owner !== b.owner && o2.kind === 0 && Math.abs(o2.x - b.x) < 0.45);
              if (clash) {
                spark(b.x, b.y, 0xffffff, 30, 5);
                fire(['ring', b.x, b.y, 0xffffff, 7]);
                fire(['impact', b.x, b.y, 0xffffff, 1]);
                snd('boom', 0);
                killBall(b);
                killBall(clash);
                continue;
              }
              if (Math.abs(b.x - tgt.x) < 0.5 && tgt.y < 0.75 && hittable(tgt)) {
                killBall(b);
                const owner = b.owner;
                const keepStr = owner.str;
                owner.str = b.str;
                land(owner, tgt, 'fireball', { projectile: true });
                owner.str = keepStr;
                snd('boom', 0);
                continue;
              }
              if (Math.abs(b.x) > HALF + 2.5) killBall(b);
            }
            for (let i = balls.length - 1; i >= 0; i--) if (!balls[i].alive) balls.splice(i, 1);

            if (fighting && playing && finWin && finT < 90) {
              // no finisher entered in time: he just falls
              finT -= real;
              if (finT <= 0) koFall(finWin, other(finWin));
            }
            if (fighting && playing) {
              if (!finWin) roundT -= dt / gameSpeed;
              if (roundT <= 0) {
                roundT = 0;
                snd('buzzer');
                const a = Math.round(F[0].hp);
                const b = Math.round(F[1].hp);
                roundOver(a > b ? F[0] : a < b ? F[1] : null, false);
              }
            }
          }
          // hosting a live fight: snapshots to the guest (~30/s direct, ~11/s relayed)
          if (link && vsStarted && !finished) {
            snapT -= real;
            if (snapT <= 0) {
              snapT = link.state === 'relay' ? 0.09 : 0.033;
              link.send(snapshot());
            }
          }
          if (endMsg && link && Math.floor(clock * 2) !== Math.floor((clock - real) * 2)) link.send({ t: 'end', ...endMsg });
        } else {
          // guest: send controls; smooth toward the host's positions; keep animations moving
          if (vsStarted && !finished) {
            const c = myCtrl(F[1]);
            const packed = packCtrl(c);
            const key2 = packed.join(',');
            if (key2 !== lastSentCtrl || clock - ctrlSentAt > 0.07) {
              lastSentCtrl = key2;
              ctrlSentAt = clock;
              link?.send({ t: 'i', c: packed });
            }
          }
          for (const f of F) {
            f.x += (f.tx - f.x) * Math.min(1, real * 22);
            f.y += (f.ty - f.y) * Math.min(1, real * 22);
            if (dt > 0) f.t += dt;
          }
          for (const b of balls) if (b.kind === 0) b.x += b.dir * (b.str ? 8 : 5.6) * dt * 0.5;
        }

        // ----- visuals (both sides)
        for (const b of balls) {
          if (b.kind === 1) {
            b.core.position.set(b.x, b.y, 0);
            b.core.scale.setScalar(1 + Math.sin(t * 28) * 0.1);
            b.glow.position.copy(b.core.position);
            b.glow.scale.setScalar(2.4 + Math.sin(t * 18) * 0.35);
            if (b.shell) {
              b.shell.position.copy(b.core.position);
              b.shell.rotation.set(t * 3.1, t * 4.3, t * 2.2);
              b.shell.scale.setScalar(1 + Math.sin(t * 14) * 0.12);
            }
            if (dt > 0 && Math.random() < 0.9) particles.emit(b.core.position, b.owner.idx === 0 ? 0xc4b5fd : 0xfdba74, { count: 3, speed: 1.1, life: 0.35, gravity: 1 });
            continue;
          }
          b.core.position.set(b.x, b.y + Math.sin(t * 22) * 0.03, 0);
          b.core.scale.setScalar(1 + Math.sin(t * 34) * 0.12);
          b.glow.position.copy(b.core.position);
          b.glow.scale.setScalar(1.3 + Math.sin(t * 20) * 0.15);
          if (dt > 0 && Math.random() < 0.8) particles.emit(b.core.position, b.owner.idx === 0 ? 0x7dd3fc : 0xfdba74, { count: 2, speed: 0.7, life: 0.3, gravity: 0 });
        }
        ballLights.forEach((l, i) => {
          const b = balls.find((x) => x.alive && x.owner.idx === i);
          l.intensity = b ? 6 : 0;
          if (b) l.position.copy(b.core.position);
        });
        for (const r of rings) {
          if (!r.m.visible) continue;
          r.t += real * 4;
          r.m.scale.setScalar(0.4 + r.t * r.grow * 0.5);
          r.mat.opacity = Math.max(0, 1 - r.t);
          if (r.t >= 1) r.m.visible = false;
        }
        impactLight.intensity *= Math.pow(0.0005, real);
        stepShards(real);
        if (!F.some((f) => f.st === 'attack' && f.move && FINISHERS.has(f.move))) {
          pillar.visible = false;
          bolt.visible = false;
        }
        for (const h of hitSparks) {
          if (!h.sp.visible) continue;
          h.t += real * 7;
          const u = Math.min(1, h.t);
          h.sp.scale.setScalar(h.big * (0.3 + Math.sin(u * Math.PI * 0.5) * 0.6));
          h.mat.opacity = 0.85 * (1 - u * u);
          if (h.t >= 1) h.sp.visible = false;
        }
        const poseDt = dt > 0 ? dt : real * 0.12;
        drawFighter(F[0], t, poseDt);
        drawFighter(F[1], t, poseDt);

        dim += ((freeze > 0 || F[0].st === 'rush' || F[1].st === 'rush' ? 1 : 0) - dim) * Math.min(1, real * 8);
        const lit = 1 - dim * 0.75;
        hemi.intensity = look.hemi * lit;
        key.intensity = look.keyI * (1 - dim * 0.5);
        lampA.intensity = (look.lamp + Math.sin(t * 3) * 3) * lit;
        lampB.intensity = (look.lamp + Math.cos(t * 2.6) * 3) * lit;
        stages.update(real, t, camera.position.x);
        cheer = Math.max(0, cheer - real);
        crowd.forEach((c, i) => (c.position.y = 0.18 + Math.max(0, Math.sin(t * (cheer > 0 ? 14 : 2.5) + i * 1.3)) * (cheer > 0 ? 0.25 : 0.03)));

        if (isHost) focusT = Math.max(0, focusT - real);
        if (focusT <= 0) focus = null;
        const fo = freezeBy ?? focus;
        const inp = input.current;
        // cinematic swings: a full 360° orbit round a super, a half-orbit on a K.O.
        for (const f of F) {
          if (f.st !== f.prevSt) {
            if (f.st === 'gone') {
              const w = other(f);
              spawnShatter(f, w.move === 'fin1' ? 1 : w.move === 'fin3' ? 2 : 0);
              pillar.visible = false;
              bolt.visible = false;
            }
            if (f.st === 'attack' && f.move && FINISHERS.has(f.move) && inp.cam !== 'classic') cine = { t: 0, dur: 2.6, from: camYaw, sweep: Math.PI * 1.3 * (f.face || 1) };
            if (inp.cam !== 'classic') {
              if (f.st === 'rush') cine = { t: 0, dur: 1.25, from: camYaw, sweep: Math.PI * 2 * f.face };
              else if (f.st === 'ko') cine = { t: 0, dur: 1.9, from: camYaw, sweep: Math.PI * 0.85 * (f.face || 1) };
            }
            f.prevSt = f.st;
          }
        }
        let wantYaw = inp.cam === 'classic' ? 0 : inp.cam === 'free' ? inp.yaw : 0.3 * Math.sin(t * 0.09) + 0.1;
        let wantPitch = inp.cam === 'free' ? inp.pitch : inp.cam === 'classic' ? 0.066 : 0.07 + 0.03 * Math.sin(t * 0.13);
        if (cine) {
          cine.t += real;
          const u = Math.min(1, cine.t / cine.dur);
          wantYaw = cine.from + cine.sweep * (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
          wantPitch = 0.12;
          if (u >= 1) {
            // carry on from where the orbit ended (one full turn = same view)
            if (inp.cam === 'free') inp.yaw = wantYaw;
            camYaw = wantYaw;
            cine = null;
          }
        }
        if (inp.cam !== 'free' && !cine) {
          // settle back without spinning the long way round
          const d = Math.atan2(Math.sin(wantYaw - camYaw), Math.cos(wantYaw - camYaw));
          wantYaw = camYaw + d;
        }
        camYaw += (wantYaw - camYaw) * Math.min(1, real * (cine ? 14 : 4));
        camPitch += (wantPitch - camPitch) * Math.min(1, real * 5);
        const mid = fo ? fo.x : THREE.MathUtils.clamp((F[0].x + F[1].x) / 2, -HALF + 1.5, HALF - 1.5);
        const off = feel.update(real, t, 0);
        const kk = Math.min(1, real * (fo ? 7 : 5));
        camMid += (mid - camMid) * kk;
        camDist += ((fo ? 4.3 : inp.cam === 'free' ? 6.3 : 6) - camDist) * kk;
        // cinematic smash-zoom: lunge toward the hit, roll, then ease back out
        camPunch *= Math.pow(0.004, real);
        camRoll *= Math.pow(0.01, real);
        const pk = camPunch * camPunch;
        const dist = camDist - pk * 2.2;
        const pMid = camMid + (camPunchX - camMid) * pk * 0.5;
        const cp = Math.cos(camPitch);
        camera.position.set(pMid + Math.sin(camYaw) * dist * cp + off.x, 1.2 + Math.sin(camPitch) * dist + off.y, Math.cos(camYaw) * dist * cp);
        camera.lookAt(pMid + off.x * 0.5, 1.2, 0);
        if (camRoll) camera.rotateZ(camRoll);
        // stick left/right follows the screen when the camera is round the far side
        const cy = Math.cos(camYaw);
        if (cy > 0.2) inp.flip = 1;
        else if (cy < -0.2) inp.flip = -1;
        // hide props standing between the camera and the fighters
        const dx2 = Math.sin(camYaw);
        const dz2 = Math.cos(camYaw);
        const occ = stages.nearProps(stageId);
        const hides = (o: { position: THREE.Vector3; visible: boolean }) => {
          const vx = o.position.x - camMid;
          const vz = o.position.z;
          const along = vx * dx2 + vz * dz2;
          const lat = Math.abs(vx * dz2 - vz * dx2);
          o.visible = !(along > 0.8 && lat < 4.6);
        };
        for (const o of occ) hides(o);
        for (const o of crowd) hides(o);
        drawCrowd();
        motes.rotation.y = t * 0.02;
        for (const a of arcs) {
          if (!a.m.visible) continue;
          a.t += real * 4.5;
          a.mat.opacity = Math.max(0, 0.9 * (1 - a.t));
          a.m.scale.multiplyScalar(1 + real * 1.5);
          if (a.t >= 1) a.m.visible = false;
        }

        if (isHost)
          for (const f of F) {
            f.trailT -= real;
            if (f.trailT <= 0) f.trail += (f.hp - f.trail) * Math.min(1, real * 3);
            if (f.trail < f.hp) f.trail = f.hp;
          }
        const meF = F[you];
        pushHud({
          hp0: Math.round(F[0].hp),
          tr0: Math.round(F[0].trail),
          hp1: Math.round(F[1].hp),
          tr1: Math.round(F[1].trail),
          m0: Math.round(F[0].meter),
          m1: Math.round(F[1].meter),
          w0: F[0].wins,
          w1: F[1].wins,
          time: Math.ceil(roundT),
          round,
          tb: tiebreak,
          c0: F[1].comboBy === F[0] ? F[1].combo : 0,
          c1: F[0].comboBy === F[1] ? F[0].combo : 0,
          rk0: F[1].comboBy === F[0] ? (comboRank(F[1].combo)?.[1] ?? '') : '',
          rk1: F[0].comboBy === F[1] ? (comboRank(F[0].combo)?.[1] ?? '') : '',
          st0: clock - F[0].streakT < STREAK_GAP ? F[0].streak : 0,
          st1: clock - F[1].streakT < STREAK_GAP ? F[1].streak : 0,
          ko0: Math.min(F[0].hp, F[1].hp) <= 25,
          canBreak: (meF.st === 'hitstun' || juggled(meF)) && meF.combo >= 2 && meF.meter >= 50,
          fighting: fighting && playing,
          cmOn: meF.cm > 0,
          cmLeft: Math.max(0, meF.cm / CM_S),
          cmQ: meF.cmQ.length,
          foeCm: other(meF).cm > 0,
          meter: Math.round(meF.meter),
          fin: other(meF).st === 'trance' && meF.st !== 'trance',
          doomed: meF.st === 'trance',
        });
        if (isVersus && Math.floor(clock) !== Math.floor(clock - real)) onLiveScoreRef.current?.(isGuest ? guestScore : books[0].score);
      });

      return () => {
        window.removeEventListener('keydown', kd);
        window.removeEventListener('keyup', ku);
        window.removeEventListener('pagehide', bye);
        if (!finished) link?.send({ t: 'bye' });
        const l = link;
        setTimeout(() => l?.close(), 300);
        sfx?.clear();
        stopVoice();
        api.current = { start: () => {} };
      };
    },
    [stableAvatar],
  );

  // ---------------- touch controls
  const press = useCallback((b: PadPress) => {
    const inp = input.current;
    inp.n += 1;
    if (b === 'super' || b === 'beam' || b === 'cmode' || b === 'fireball' || b === 'bomb' || b === 'upper' || b === 'spin') {
      inp.sp = b;
      inp.spT = inp.clock;
    } else if (b === 'throw') {
      inp.press = 'lp';
      inp.pressT = inp.lpT = inp.lkT = inp.clock;
    } else {
      inp.press = b;
      inp.pressT = inp.clock;
      if (b === 'lp') inp.lpT = inp.clock;
      if (b === 'lk') inp.lkT = inp.clock;
    }
    haptic('tap');
  }, []);
  const setBlock = useCallback((v: boolean) => {
    const inp = input.current;
    if (v && !inp.block) {
      inp.bkT = inp.clock;
      inp.bkN += 1;
    }
    inp.block = v;
    if (v) haptic('tap');
  }, []);
  const dash = useCallback(() => {
    const inp = input.current;
    inp.dashT = inp.clock;
    inp.dashN += 1;
    haptic('tap');
  }, []);
  const setStick = useCallback((x: number, y: number) => {
    const inp = input.current;
    inp.sx = x;
    inp.sy = y;
    inp.dirs.push({ x, y, t: inp.clock });
    if (inp.dirs.length > 16) inp.dirs.shift();
  }, []);

  const you = hud.you;
  const myMeter = you === 0 ? hud.m0 : hud.m1;
  const superReady = myMeter >= 100;
  const live = !!versus;
  const label = (i: number) => {
    const name = i === 0 ? hud.n0 : hud.n1;
    if (i !== you) return name;
    return live ? `${name} (YOU)` : 'YOU';
  };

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
          {live ? `LIVE 1v1${hud.link ? ` · ${hud.link}` : ''}` : `ARCADE · FIGHT ${hud.level}`} · {hud.tb ? '🦃 TIEBREAKER' : `R${hud.round}`} · {hud.stage}
        </span>
      }
      rival={rival}
      match={match}
      onExit={onExit}
      surface={surface}
      hint="↓↘→ + P fireball · ←↓→ + P energy bomb · ↓↘→↓↘→ + P DRAGON BEAM · hold ← to block"
      guide={{
        goal: live
          ? 'A live fight against a real player. First to 2 rounds; level after two goes to the Thanksgiving tiebreaker.'
          : 'ARCADE: endless fighters, each tougher. First to 2 rounds each; one lost match ends the run. Score as high as you can.',
        controls: [
          { gesture: 'drag', label: 'Stick: move · jump · crouch · motions' },
          { gesture: 'tap', label: 'LP · HP · LK · HK' },
          { gesture: 'swipe-x', label: 'Hold away = block' },
        ],
        points: [
          { label: 'Hit', value: '1' },
          { label: 'Special move hit', value: '+2', tone: 'gold' },
          { label: 'Special by stick motion', value: '+1', tone: 'bonus' },
          { label: 'Combo of N hits (3+)', value: '+N−2', tone: 'fire' },
          { label: 'Each extra combo in a streak', value: '+2', tone: 'fire' },
          { label: 'Parry · breaker · reversal · dizzy', value: '+2', tone: 'bonus' },
          { label: 'First attack of a round', value: '+1', tone: 'bonus' },
          { label: 'Combo-mode hits', value: '+1 each', tone: 'fire' },
          { label: 'Finisher', value: '+10', tone: 'gold' },
          { label: 'Super', value: '+5', tone: 'jackpot' },
          { label: 'K.O. round · perfect · tiebreaker', value: '+5 · +3 · +3', tone: 'gold' },
          ...(live ? [{ label: 'Win the match', value: '+100', tone: 'jackpot' as const }] : []),
        ],
        ends: live ? 'First to 2 round wins takes the match' : 'Lose a match and the run is over',
      }}
      tutorial={[
        { icon: <Hand className="w-6 h-6" />, label: 'LP LK HP HK → loop' },
        { icon: <Flame className="w-6 h-6" />, label: '↓↘→↓↘→ + P BEAM' },
        { icon: <Swords className="w-6 h-6" />, label: 'Tap → = PARRY' },
        { icon: <Zap className="w-6 h-6" />, label: 'BLOCK in a combo = BREAK' },
      ]}
      scoring={`Arcade-style fighting with your own avatar. ${live ? 'LIVE: a real player, in real time. ' : 'ARCADE: endless opponents, each tougher. '}Stick: walk, jump, crouch, tap →→/←← to dash, hold AWAY to block (crouch-block lows, stand-block jump-ins). LP/HP punch, LK/HK kick — crouching HP is a LAUNCHER (press ↑ to jump after him for an air combo), crouching HK sweeps. COMBOS: chain light to heavy (LP → LK → HP → HK), LOOP a heavy back into a light twice a combo, cancel into a special, SPECIAL CANCEL into a second special, then into a super. COMBO MODE: land a launcher (↓+HP) or a heavy counter-hit — or press COMBO for half a meter — and for a few seconds every button chains into every button: mash and STACK your presses and they fire one after another as each hit lands. Knock him into the wall mid-combo for a WALL BOUNCE; pile on damage fast and he gets DIZZY. Land combos back to back for a COMBO STREAK. FINISHERS: the match-winning K.O. leaves him dazed — enter ← → ← + HP (Dragon Inferno), ↓ ↑ + HK (Sky Shatter) or → → ↓ + LP (Thunder Crush) within 5 seconds. TURBO (default) runs the fight faster; tap it for NORMAL speed. Specials: Fireball ↓↘→+P · Energy Bomb ←↓→+P (lobbed blast) · Rising Dragon →↓↘+P · Whirlwind ↓↙←+K · Rocket Fist ←→+HP · Shadow Step ↓←+P (teleport) · Slide ↓→+K. Supers at full meter: DRAGON BEAM ↓↘→↓↘→+P (or BEAM) · RUSH STORM ↓↘→↓↘→+K (or RUSH). Throw: LP+LK close. PARRY: tap → as a hit lands. BREAKER: BLOCK while being comboed (half meter). REVERSAL: → + attack while blocking (quarter meter). Hit 1 · special +2 · motion +1 · N-hit combo +(N−2) · streak +2 per extra combo · parry/breaker/reversal/dizzy +2 · first attack +1 · combo-mode hits +1 each (max +20) · finisher +10 · super +5 · K.O. round +5 · perfect +3 · tiebreaker +3${live ? ' · match win +100' : ''}. Keyboard: WASD, U LP · I HP · J LK · K HK · L/Space block · O beam · P rush · Y combo mode · N throw · H dash. Phones get the same moves as buttons: quick specials 🔥💣🐉🌪, COMBO, THROW, DASH, BLOCK, BEAM, RUSH.`}
    >
      <div ref={fxHost} className="absolute inset-0 pointer-events-none z-[15]" />
      {phase !== 'ready' && (
        <>
          {cam === 'classic' && <div className="absolute inset-0 z-[14] pointer-events-none opacity-[0.13]" style={{ background: 'repeating-linear-gradient(0deg, #000 0 1px, transparent 1px 3px)' }} aria-hidden />}
          <style>{COMBO_CSS}</style>
          {/* COMBO MODE: magenta pulse around the screen + timer and button-stack counter */}
          {(hud.cmOn || hud.foeCm) && <div className="absolute inset-0 z-[14] pointer-events-none rc-cm-vig" style={{ boxShadow: `inset 0 0 90px ${hud.cmOn ? '#d946efaa' : '#ef444466'}` }} aria-hidden />}
          {hud.cmOn && (
            <div className="absolute left-1/2 -translate-x-1/2 bottom-[40%] landscape:bottom-[30%] z-20 pointer-events-none text-center" data-testid="clash-cm">
              <div className="italic font-black text-fuchsia-200 text-[13px] tracking-widest drop-shadow-[2px_2px_0_#000]" style={{ fontFamily: "'Lilita One','Arial Black',system-ui,sans-serif" }}>
                COMBO MODE · MASH!
              </div>
              <div className="mt-1 w-40 h-1.5 bg-black/60 border border-black mx-auto overflow-hidden rounded">
                <div className="h-full bg-gradient-to-r from-fuchsia-400 to-amber-300" style={{ width: `${hud.cmLeft * 100}%` }} />
              </div>
              {hud.cmQ > 0 && <div className="mt-0.5 text-[10px] font-black text-amber-200 drop-shadow-[1px_1px_0_#000]">STACKED ×{hud.cmQ}</div>}
            </div>
          )}
          {hud.fin && (
            <div className="absolute inset-x-0 top-[30%] landscape:top-[46%] z-20 pointer-events-none flex flex-col items-center" data-testid="clash-finisher-prompt">
              <div className="italic font-black text-red-400 text-2xl landscape:text-lg drop-shadow-[3px_3px_0_#000] animate-pulse" style={{ fontFamily: "'Lilita One','Arial Black',system-ui,sans-serif", WebkitTextStroke: '1px #000' }}>
                FINISH IT!
              </div>
              <div className="mt-1 rounded-xl bg-black/70 border border-red-500/50 px-3 py-1.5 text-[11px] font-black">
                {FINISHER_LIST.map((x) => (
                  <div key={x.id} className="flex justify-between gap-4 text-white">
                    <span className="text-amber-200">{x.name}</span>
                    <span>{x.input}</span>
                  </div>
                ))}
                <div className="mt-0.5 text-center text-[9px] text-white/60">stick + button · or just wait</div>
              </div>
            </div>
          )}
          {hud.doomed && (
            <div className="absolute inset-x-0 top-[34%] z-20 pointer-events-none text-center italic font-black text-white/80 text-lg drop-shadow-[2px_2px_0_#000]">YOU&apos;RE DAZED…</div>
          )}
          <div className={`absolute inset-x-0 z-20 pointer-events-none px-2 ${rival ? 'top-[132px]' : 'top-[96px]'}`} data-testid="clash-hud">
            <div className="flex items-center justify-between text-[11px] font-black tracking-wider" style={{ fontFamily: "'Lilita One','Arial Black',system-ui,sans-serif" }}>
              <span className={`flex items-center gap-1 italic ${you === 0 ? 'text-amber-200' : 'text-rose-200'} drop-shadow-[1px_1px_0_#000]`} data-testid="clash-name-0">
                <span className="text-[9px] px-1 rounded bg-sky-600 text-white not-italic">1P</span> {label(0)}
              </span>
              <span className={`flex items-center gap-1 italic ${you === 1 ? 'text-amber-200' : 'text-rose-200'} drop-shadow-[1px_1px_0_#000]`} data-testid="clash-name-1">
                {label(1)} <span className="text-[9px] px-1 rounded bg-rose-600 text-white not-italic">2P</span>
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-1">
              <Bar hp={hud.hp0} trail={hud.tr0} side="left" />
              <div className="relative w-11 shrink-0 flex flex-col items-center -my-2">
                <div className={`px-1.5 rounded-sm italic text-[15px] leading-none font-black border-2 border-black ${hud.ko0 ? 'bg-red-600 text-yellow-200 animate-pulse' : 'bg-amber-500 text-red-800'}`} style={{ fontFamily: "'Lilita One','Arial Black',system-ui,sans-serif" }}>
                  KO
                </div>
                <div className="mt-0.5 text-[22px] leading-none font-black tabular-nums text-yellow-200 drop-shadow-[2px_2px_0_#000]" style={{ fontFamily: "'Lilita One','Arial Black',system-ui,sans-serif", WebkitTextStroke: '1px #000' }} data-testid="clash-time">
                  {hud.time}
                </div>
              </div>
              <Bar hp={hud.hp1} trail={hud.tr1} side="right" />
            </div>
            <div className="mt-0.5 flex items-center justify-between">
              <Pips n={hud.w0} />
              <Pips n={hud.w1} />
            </div>
            <div className="mt-1 flex justify-between">
              <Meter v={hud.m0} side="left" />
              <Meter v={hud.m1} side="right" />
            </div>
            {hud.c0 >= 2 && <ComboCounter n={hud.c0} rank={hud.rk0} streak={hud.st0} side="left" />}
            {hud.c0 < 2 && hud.st0 >= 2 && <StreakTag n={hud.st0} side="left" />}
            {hud.c1 >= 2 && <ComboCounter n={hud.c1} rank={hud.rk1} streak={hud.st1} side="right" />}
            {hud.c1 < 2 && hud.st1 >= 2 && <StreakTag n={hud.st1} side="right" />}
            {phase === 'playing' && (
              <div className="pointer-events-auto absolute right-2 top-[100px] landscape:top-[10px] landscape:right-3 flex gap-1.5">
                <button className={`px-2 h-6 rounded-full border text-[10px] font-black ${speedMode === 'turbo' ? 'bg-amber-500/80 border-amber-200/60 text-black' : 'bg-black/45 border-white/15 text-white/80'}`} onClick={toggleSpeed} data-testid="clash-turbo" aria-label="Game speed">
                  {speedMode === 'turbo' ? '⚡ TURBO' : 'NORMAL'}
                </button>
                <button className="px-2 h-6 rounded-full bg-black/45 border border-white/15 text-[10px] font-black text-white/80" onClick={cycleCam} data-testid="clash-cam-btn" aria-label="Camera mode">
                  {CAM_LABEL[cam]}
                </button>
                <button className="px-2 h-6 rounded-full bg-black/45 border border-white/15 text-[10px] font-black text-white/80" onClick={() => {
                    setShowMoves((v) => !(v && !(autoMoves && hud.fighting)));
                    setAutoMoves(false);
                  }}
                  data-testid="clash-moves-btn"
                >
                  📜 MOVES
                </button>
              </div>
            )}
            {phase === 'playing' && cam === 'free' && <div className="absolute left-0 right-0 top-[128px] text-center text-[10px] font-black text-white/45 pointer-events-none">DRAG THE SCREEN TO ORBIT 360°</div>}
          </div>

          {hud.wait && phase === 'playing' && (
            <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none" data-testid="clash-wait">
              <div className="px-5 py-3 rounded-2xl bg-black/70 border border-white/15 text-center">
                <div className="text-[10px] font-black tracking-[0.25em] text-rose-300">LIVE 1v1</div>
                <div className="mt-1 text-white font-black">{hud.wait}</div>
              </div>
            </div>
          )}

          {showMoves && !(autoMoves && hud.fighting) && phase === 'playing' && (
            // see-through and touch-through (you can still fight underneath) — only ✕ takes taps
            <div className="absolute inset-x-3 landscape:inset-x-[24%] top-[150px] landscape:top-[110px] z-40 rounded-2xl bg-black/70 backdrop-blur-sm border border-white/15 p-2.5 max-h-[46vh] landscape:max-h-[58vh] overflow-hidden pointer-events-none" data-testid="clash-moves">
              <div className="flex justify-between items-center mb-1">
                <span className="text-[11px] font-black tracking-widest text-amber-300">MOVE LIST · 技表</span>
                <button className="pointer-events-auto w-7 h-7 -m-1 rounded-full text-white/80 text-sm font-black" onClick={() => setShowMoves(false)} aria-label="Close move list">
                  ✕
                </button>
              </div>
              <div className="grid grid-cols-2 gap-x-3">
                {COMMANDS.map((c) => (
                  <div key={c.name} className="py-[3px] border-b border-white/5">
                    <div className="text-[10.5px] font-black text-white leading-tight truncate">{c.name}</div>
                    <div className="text-[10.5px] font-black text-cyan-200 leading-tight whitespace-nowrap">{c.input}</div>
                  </div>
                ))}
              </div>
              <div className="mt-1 text-[9.5px] text-white/50">Double-tap → or DASH to dash · ↑ again in the air = double jump · DASH in the air = air dash</div>
            </div>
          )}

          {phase === 'playing' && (
            <div
              className="absolute inset-x-0 bottom-0 z-30 pointer-events-none pb-[max(env(safe-area-inset-bottom),10px)] px-[max(env(safe-area-inset-left),8px)] flex items-end justify-between select-none"
              style={{ WebkitTouchCallout: 'none', WebkitTapHighlightColor: 'transparent', WebkitUserSelect: 'none' }}
            >
              <div style={{ transform: `scale(${ctlScale})`, transformOrigin: 'bottom left' }}>
                <Stick onChange={setStick} />
              </div>
              <div style={{ transform: `scale(${ctlScale})`, transformOrigin: 'bottom right' }}>
                <AttackPad onPress={press} onBlock={setBlock} onDash={dash} superReady={superReady} canBreak={hud.canBreak} comboReady={hud.meter >= CM_COST} comboOn={hud.cmOn} />
              </div>
            </div>
          )}
        </>
      )}
    </GameShell>
  );
}

/** Classic arcade life bar: yellow over red damage, thick black frame, flashes when it's low. */
function Bar({ hp, trail, side }: { hp: number; trail: number; side: 'left' | 'right' }) {
  const anchor = side === 'left' ? 'right-0' : 'left-0';
  const low = hp <= 25;
  return (
    <div className="relative flex-1 h-[18px] bg-black/75 border-2 border-black outline outline-1 outline-amber-200/70 overflow-hidden" data-testid={`clash-hp-${side}`}>
      <div className={`absolute inset-y-0 ${anchor} bg-gradient-to-b from-red-500 to-red-700`} style={{ width: `${trail}%` }} />
      <div
        className={`absolute inset-y-0 ${anchor} ${low ? 'bg-gradient-to-b from-orange-200 via-orange-400 to-orange-600 animate-pulse' : 'bg-gradient-to-b from-yellow-100 via-yellow-300 to-amber-500'}`}
        style={{ width: `${hp}%`, boxShadow: 'inset 0 2px 0 rgba(255,255,255,0.6), inset 0 -2px 0 rgba(0,0,0,0.25)' }}
      />
    </div>
  );
}
function Meter({ v, side }: { v: number; side: 'left' | 'right' }) {
  const full = v >= 100;
  return (
    <div className={`flex items-center gap-1 w-[42%] ${side === 'right' ? 'flex-row-reverse' : ''}`}>
      <span className={`text-[8px] font-black italic ${full ? 'text-fuchsia-200 animate-pulse' : 'text-sky-200/80'}`}>{full ? 'MAX' : 'SUPER'}</span>
      <div className="relative flex-1 h-2 bg-black/70 border border-black outline outline-1 outline-white/20 overflow-hidden">
        <div className={`absolute inset-y-0 ${side === 'left' ? 'left-0' : 'right-0'} ${full ? 'bg-gradient-to-r from-violet-400 via-fuchsia-300 to-violet-400 animate-pulse' : 'bg-gradient-to-b from-sky-300 to-blue-600'}`} style={{ width: `${v}%` }} />
        <div className="absolute inset-y-0 left-1/4 w-px bg-black/60" />
        <div className="absolute inset-y-0 left-1/2 w-px bg-black/60" />
        <div className="absolute inset-y-0 left-3/4 w-px bg-black/60" />
      </div>
    </div>
  );
}
/** Round wins as old-school "V" victory medals. */
function Pips({ n }: { n: number }) {
  return (
    <span className="flex gap-0.5">
      {[0, 1].map((i) => (
        <span key={i} className={`w-4 h-4 flex items-center justify-center rounded-full text-[9px] font-black italic border ${i < n ? 'bg-gradient-to-b from-yellow-200 to-amber-500 text-red-700 border-black shadow-[0_0_6px_#fcd34d]' : 'bg-black/40 text-white/20 border-white/25'}`}>
          V
        </span>
      ))}
    </span>
  );
}

const COMBO_CSS = `
@keyframes rc-pop{0%{transform:scale(1.9) rotate(-6deg);filter:brightness(2.2)}45%{transform:scale(.92) rotate(1deg)}100%{transform:scale(1) rotate(0);filter:brightness(1)}}
@keyframes rc-rank{0%{transform:translateX(var(--fx)) skewX(-12deg);opacity:0}25%{transform:translateX(0) skewX(-12deg);opacity:1}100%{transform:translateX(0) skewX(-12deg);opacity:1}}
@keyframes rc-shake{0%,100%{transform:translate(0,0)}25%{transform:translate(-2px,1px)}50%{transform:translate(2px,-1px)}75%{transform:translate(-1px,-1px)}}
.rc-pop{animation:rc-pop .28s cubic-bezier(.2,.9,.3,1)}
.rc-rank{animation:rc-rank .32s cubic-bezier(.2,.9,.3,1) forwards}
.rc-shake{animation:rc-shake .12s linear infinite}
@keyframes rc-cm{0%,100%{opacity:.55}50%{opacity:1}}
.rc-cm-vig{animation:rc-cm .5s ease-in-out infinite}
`;
const comboTone = (n: number) =>
  n >= 24 ? 'linear-gradient(#fff,#f0abfc 40%,#a855f7 75%,#4c1d95)' : n >= 14 ? 'linear-gradient(#fff,#fecaca 35%,#ef4444 70%,#7f1d1d)' : n >= 7 ? 'linear-gradient(#fff,#fed7aa 35%,#f97316 70%,#9a3412)' : 'linear-gradient(#fff,#fef08a 45%,#f59e0b 80%,#92400e)';

/** The hit counter: pops on every hit, heats up from gold to red to violet, rank word + streak underneath. */
function ComboCounter({ n, rank, streak, side }: { n: number; rank: string; streak: number; side: 'left' | 'right' }) {
  const left = side === 'left';
  return (
    <div className={`absolute ${left ? 'top-[130px] landscape:top-[84px] left-2 text-left' : 'top-[130px] right-2 text-right'} italic font-black ${n >= 14 ? 'rc-shake' : ''}`} data-testid={left ? 'clash-combo' : 'clash-combo-2'} style={{ fontFamily: "'Lilita One','Arial Black',system-ui,sans-serif" }}>
      <div className="flex items-end gap-1" style={{ flexDirection: left ? 'row' : 'row-reverse' }}>
        <span key={n} className="rc-pop inline-block leading-none" style={{ fontSize: Math.min(64, 38 + n * 1.2), background: comboTone(n), WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent', WebkitTextStroke: '2px #120612', filter: 'drop-shadow(3px 3px 0 #000)', transformOrigin: left ? 'left bottom' : 'right bottom' }}>
          {n}
        </span>
        <span className="text-sm text-white leading-none mb-1 drop-shadow-[2px_2px_0_#000]">HITS</span>
      </div>
      {rank && (
        <div key={rank} className="rc-rank mt-0.5 inline-block px-1.5 text-[13px] leading-tight bg-black/60 border-l-4 border-amber-400 text-amber-200" style={{ ['--fx' as string]: left ? '-40px' : '40px' }}>
          {rank}
        </div>
      )}
      {streak >= 1 && <div className="text-[10px] text-fuchsia-200 not-italic drop-shadow-[1px_1px_0_#000]">COMBO STREAK ×{streak + 1}</div>}
    </div>
  );
}
function StreakTag({ n, side }: { n: number; side: 'left' | 'right' }) {
  return (
    <div className={`absolute top-[130px] ${side === 'left' ? 'left-2' : 'right-2 text-right'} italic font-black text-fuchsia-200 text-[12px] drop-shadow-[2px_2px_0_#000]`} style={{ fontFamily: "'Lilita One','Arial Black',system-ui,sans-serif" }}>
      {n === 2 ? 'DOUBLE COMBO!' : n === 3 ? 'TRIPLE COMBO!' : `COMBO ×${n}!`}
      <div className="text-[9px] not-italic text-white/70">keep it going</div>
    </div>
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
/** Small translucent stick: 8 directions with a dead zone (walk, jump, crouch, motion inputs). */
function Stick({ onChange }: { onChange: (x: number, y: number) => void }) {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [dir, setDir] = useState('0,0');
  const center = useRef({ x: 0, y: 0 });
  const last = useRef('0,0');
  const R = 34;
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
    if (len > 12) [x, y] = DIRS[(((Math.round(Math.atan2(-dy, dx) / (Math.PI / 4)) % 8) + 8) % 8)];
    const k = `${x},${y}`;
    if (k !== last.current) {
      last.current = k;
      setDir(k);
      onChange(x, y);
    }
  };
  const end = () => {
    setKnob({ x: 0, y: 0 });
    last.current = '0,0';
    setDir('0,0');
    onChange(0, 0);
  };
  const [ax, ay] = dir.split(',').map(Number);
  return (
    <div
      className="pointer-events-auto relative w-[104px] h-[104px] rounded-full bg-white/[0.06] border border-white/15 backdrop-blur-[2px] touch-none select-none"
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
      {/* the 8 direction notches light up as you move (handy for motions) */}
      {DIRS.map(([x, y]) => (
        <span
          key={`${x},${y}`}
          className={`absolute w-1.5 h-1.5 rounded-full ${x === ax && y === ay ? 'bg-cyan-300 shadow-[0_0_6px_#67e8f9]' : 'bg-white/20'}`}
          style={{ left: 52 - 3 + x * (y ? 30 : 42), top: 52 - 3 - y * (x ? 30 : 42) }}
        />
      ))}
      <div className="absolute w-11 h-11 rounded-full bg-white/20 border border-white/35" style={{ left: 52 - 22 + knob.x, top: 52 - 22 + knob.y }} />
    </div>
  );
}

/** LP / HP / LK / HK in an arcade arc, BLOCK at the thumb's root, SUPER above when ready. */
type PadPress = Btn | 'super' | 'beam' | 'cmode' | 'throw' | 'fireball' | 'bomb' | 'upper' | 'spin';
function AttackPad({ onPress, onBlock, onDash, superReady, canBreak, comboReady, comboOn }: { onPress: (b: PadPress) => void; onBlock: (v: boolean) => void; onDash: () => void; superReady: boolean; canBreak: boolean; comboReady: boolean; comboOn: boolean }) {
  const base = 'absolute select-none touch-none rounded-full font-black text-white flex flex-col items-center justify-center leading-none border backdrop-blur-[2px] active:scale-90 transition-transform';
  const btn = (b: Btn, label: string, sub: string, cls: string, pos: React.CSSProperties) => (
    <Pad key={b} aria-label={label} data-testid={`clash-${b}`} className={`${base} w-[54px] h-[54px] ${cls}`} style={pos} onDown={() => onPress(b)} onUp={noop}>
      <span className="text-[13px]">{label}</span>
      <span className="text-[9px] opacity-70 mt-0.5">{sub}</span>
    </Pad>
  );
  return (
    <div className="pointer-events-auto relative w-[208px] h-[150px]" data-testid="clash-pad">
      {superReady && (
        <>
          <Pad aria-label="Dragon Beam super" data-testid="clash-super" className={`${base} right-0 -top-[88px] w-[104px] h-9 rounded-2xl border-white/30 bg-gradient-to-r from-sky-500/85 to-violet-500/85 text-xs animate-pulse shadow-[0_0_18px_#60a5fa]`} onDown={() => onPress('beam')} onUp={noop}>
            🐉 BEAM
          </Pad>
          <Pad aria-label="Rush Storm super" data-testid="clash-rush" className={`${base} right-[110px] -top-[88px] w-[88px] h-9 rounded-2xl border-white/30 bg-gradient-to-r from-violet-500/85 to-fuchsia-500/85 text-xs animate-pulse shadow-[0_0_18px_#a78bfa]`} onDown={() => onPress('super')} onUp={noop}>
            ⚡ RUSH
          </Pad>
        </>
      )}
      {/* top row: COMBO MODE + quick specials (the same moves as the stick motions on a keyboard) */}
      <div className="absolute left-0 right-0 -top-11 flex items-center justify-between gap-1">
        <Pad
          aria-label="Combo mode"
          data-testid="clash-combo-btn"
          className={`relative select-none touch-none w-[60px] h-[36px] rounded-xl font-black text-white text-[10px] leading-none flex flex-col items-center justify-center border active:scale-90 transition-transform ${comboOn ? 'bg-fuchsia-500 border-white animate-pulse shadow-[0_0_18px_#e879f9]' : comboReady ? 'bg-fuchsia-600/80 border-fuchsia-200 shadow-[0_0_12px_#e879f9]' : 'bg-white/5 border-white/15 opacity-50'}`}
          onDown={() => onPress('cmode')}
          onUp={noop}
        >
          <span>COMBO</span>
          <span className="text-[8px] opacity-80 mt-0.5">{comboOn ? 'MASH!' : '½ bar'}</span>
        </Pad>
        {(
          [
            ['fireball', '🔥', 'Fireball'],
            ['bomb', '💣', 'Energy Bomb'],
            ['upper', '🐉', 'Rising Dragon'],
            ['spin', '🌪', 'Whirlwind'],
          ] as const
        ).map(([k, ic, nm]) => (
          <Pad key={k} aria-label={nm} data-testid={`clash-sp-${k}`} className="relative select-none touch-none w-[34px] h-[36px] rounded-xl font-black text-white text-sm flex items-center justify-center border border-amber-200/30 bg-amber-500/25 active:scale-90 transition-transform" onDown={() => onPress(k)} onUp={noop}>
            {ic}
          </Pad>
        ))}
      </div>
      <Pad aria-label="Throw" data-testid="clash-throw" className={`${base} w-[40px] h-[40px] text-[8px] bg-orange-500/30 border-orange-200/35`} style={{ left: 4, top: 2 }} onDown={() => onPress('throw')} onUp={noop}>
        <span>THROW</span>
        <span className="text-[10px] mt-0.5">✊</span>
      </Pad>
      {btn('hp', 'HP', '👊', 'bg-rose-600/45 border-rose-300/40', { left: 92, top: 4 })}
      {btn('hk', 'HK', '🦶', 'bg-blue-600/45 border-blue-300/40', { left: 152, top: 22 })}
      {btn('lp', 'LP', '👊', 'bg-rose-400/30 border-rose-200/35', { left: 50, top: 62 })}
      {btn('lk', 'LK', '🦶', 'bg-sky-400/30 border-sky-200/35', { left: 110, top: 80 })}
      <Pad aria-label="Dash" data-testid="clash-dash" className={`${base} w-[44px] h-[44px] text-[9px] bg-emerald-500/25 border-emerald-200/35`} style={{ left: 2, top: 46 }} onDown={onDash} onUp={noop}>
        <span>DASH</span>
        <span className="text-[10px] mt-0.5">»</span>
      </Pad>
      <Pad
        aria-label={canBreak ? 'Breaker' : 'Block'}
        data-testid="clash-block"
        className={`${base} w-[48px] h-[48px] text-[10px] ${canBreak ? 'bg-red-600/80 border-red-200 animate-pulse shadow-[0_0_14px_#ef4444]' : 'bg-white/10 border-white/25'}`}
        style={{ left: 0, top: 100 }}
        onDown={() => onBlock(true)}
        onUp={() => onBlock(false)}
      >
        {canBreak ? 'BREAK' : 'BLOCK'}
      </Pad>
    </div>
  );
}

const noop = () => {};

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
