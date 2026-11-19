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
import { Hand, Footprints, Flame, Shield } from 'lucide-react';

/**
 * STREET CLASH — a side-view street fighter. Your own avatar against a ladder of street fighters,
 * one after another, each faster, smarter and harder hitting than the last. A loss ends the run.
 *
 *  ◀ ▶  walk (walking away from him while he swings doesn't block — hold BLOCK)
 *  ▲    jump (jump over fireballs; KICK in the air for a jump kick)
 *  PUNCH fast and short · KICK slower, longer reach, hits jumpers
 *  BLOCK hold it: takes 80% off any hit from the front
 *  FIRE  throws a fireball once your meter is half full (it fills as you land and take hits)
 *  Keyboard: A/D walk · W jump · S block · J punch · K kick · L fireball
 *
 * 60 s a fight: knock him out, or have more health left when time runs out.
 * Score: clean hit 1 · fireball hit +2 · every 3-hit combo +1 · KO +5 · perfect (no damage) +3.
 * Opponents and their AI are seeded, so every player meets the same ladder.
 */

const HALF = 4.4; // arena half-width
const MAX_SEP = 3.0; // fighters can't get further apart than this (keeps both on a phone screen)
const FIGHT_S = 60;
const GRAV = 20;
const SCALE = 1.15;

type Act = 'idle' | 'punch' | 'kick' | 'special' | 'hit' | 'ko' | 'win';
type Atk = 'punch' | 'kick' | 'special';
const MOVES: Record<Atk, { dur: number; a0: number; a1: number; range: number; dmg: number }> = {
  punch: { dur: 0.3, a0: 0.07, a1: 0.16, range: 1.25, dmg: 6 },
  kick: { dur: 0.46, a0: 0.16, a1: 0.28, range: 1.55, dmg: 9 },
  special: { dur: 0.52, a0: 0.22, a1: 0.22, range: 0, dmg: 14 },
};

interface Ctrl {
  move: number;
  block: boolean;
  jump: boolean;
  attack: Atk | null;
}
interface Fighter {
  x: number;
  y: number;
  vy: number;
  face: number;
  hp: number;
  act: Act;
  at: number;
  hitDone: boolean;
  stun: number;
  stunMax: number;
  knock: number;
  block: boolean;
  meter: number;
  walk: number;
  moving: boolean;
  airKick: boolean;
  holder: THREE.Group;
  inst: ReturnType<typeof create3DAvatar>;
}
interface Ball {
  x: number;
  dir: number;
  owner: Fighter;
  mesh: THREE.Mesh;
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

export default function StreetClash3DGame({ avatar, onFinish, seed, rival, match, onExit }: GameProps) {
  const stableAvatar = useStructuralMemo(avatar);
  const onFinishRef = useLatest(onFinish);
  const seedRef = useLatest(seed);
  const popups = useRef<PopupApi | null>(null);
  const [phase, setPhase] = useState<'ready' | 'playing' | 'over'>('ready');
  const [hud, pushHud] = useThrottledHud({ score: 0, php: 100, ohp: 100, meter: 0, time: FIGHT_S, foe: 1, name: FOES[0].name });
  const input = useRef({ left: false, right: false, block: false, jump: false, attack: null as Atk | null });
  const api = useRef({ start: () => {} });

  const startGame = useCallback(() => {
    api.current.start();
    setPhase('playing');
  }, []);
  const surface = useSwipe({
    onTap: () => (input.current.attack = 'punch'),
    onSwipe: (s) => {
      if (s.dy < -40 && Math.abs(s.dy) > Math.abs(s.dx)) input.current.jump = true;
      else if (Math.abs(s.dx) > 40) input.current.attack = 'kick';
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
      let fov = 50;
      engine.onResize((_w, _h, aspect) => {
        // fit MAX_SEP + a body either side across the screen width
        const halfW = MAX_SEP / 2 + 0.9;
        const vfov = (2 * Math.atan(halfW / 6 / aspect) * 180) / Math.PI;
        fov = THREE.MathUtils.clamp(vfov, 38, 82);
        camera.fov = fov;
        camera.updateProjectionMatrix();
      });

      // ---------------- the street
      scene.add(new THREE.HemisphereLight(0xc4b5fd, 0x1e1b4b, 0.7));
      const key = new THREE.DirectionalLight(0xffffff, 1.6);
      key.position.set(3, 8, 6);
      key.castShadow = quality.shadows;
      key.shadow.mapSize.set(1024, 1024);
      key.shadow.camera.left = -8;
      key.shadow.camera.right = 8;
      key.shadow.camera.top = 6;
      key.shadow.camera.bottom = -2;
      scene.add(key);
      const pink = new THREE.PointLight(0xf472b6, 18, 14, 1.6);
      pink.position.set(-4, 3.2, -1.5);
      const cyan = new THREE.PointLight(0x22d3ee, 18, 14, 1.6);
      cyan.position.set(4, 3.2, -1.5);
      scene.add(pink, cyan);

      const road = new THREE.Mesh(engine.own(new THREE.PlaneGeometry(60, 24)), engine.own(new THREE.MeshStandardMaterial({ color: 0x1b1b2b, roughness: 0.35, metalness: 0.25 })));
      road.rotation.x = -Math.PI / 2;
      road.receiveShadow = quality.shadows;
      scene.add(road);
      // painted lines
      const lineMat = engine.own(new THREE.MeshBasicMaterial({ color: 0xfacc15 }));
      for (let i = -6; i <= 6; i++) {
        const l = new THREE.Mesh(engine.own(new THREE.PlaneGeometry(1.4, 0.12)), lineMat);
        l.rotation.x = -Math.PI / 2;
        l.position.set(i * 2.6, 0.005, 2.2);
        scene.add(l);
      }
      // sidewalk + buildings with lit windows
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
            const on = r() < 0.45;
            g.fillStyle = on ? (r() < 0.5 ? '#fde68a' : '#fbcfe8') : '#221d3d';
            g.fillRect(10 + x * 29, 10 + y * 30, 18, 20);
          }
      }
      const winTex = engine.own(new THREE.CanvasTexture(winC));
      winTex.colorSpace = THREE.SRGBColorSpace;
      const bMat = engine.own(new THREE.MeshStandardMaterial({ map: winTex, emissiveMap: winTex, emissive: 0xffffff, emissiveIntensity: 0.22, roughness: 0.9 }));
      const br = mulberry32(11);
      for (let i = -7; i <= 7; i++) {
        const h = 5 + br() * 7;
        const w = 2.6 + br() * 1.6;
        const b = new THREE.Mesh(engine.own(new THREE.BoxGeometry(w, h, 3)), bMat);
        b.position.set(i * 3.4 + br(), h / 2, -6.5 - br() * 1.5);
        scene.add(b);
      }
      // neon sign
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
      const sign = new THREE.Mesh(engine.own(new THREE.PlaneGeometry(4, 1)), engine.own(new THREE.MeshBasicMaterial({ map: signTex, transparent: true, fog: false })));
      sign.position.set(0, 4.3, -4.9);
      scene.add(sign);
      // crowd silhouettes that bounce when someone lands a hit
      const crowdMat = engine.own(new THREE.MeshStandardMaterial({ color: 0x0b0a16, roughness: 1 }));
      const crowdGeo = engine.own(new THREE.CapsuleGeometry(0.22, 0.8, 3, 8));
      const crowdHead = engine.own(new THREE.SphereGeometry(0.17, 10, 8));
      const crowd: THREE.Group[] = [];
      const cr = mulberry32(5);
      for (let i = 0; i < 16; i++) {
        const c = new THREE.Group();
        const body = new THREE.Mesh(crowdGeo, crowdMat);
        body.position.y = 0.8;
        const head = new THREE.Mesh(crowdHead, crowdMat);
        head.position.y = 1.5;
        c.add(body, head);
        c.position.set(-8 + i + cr() * 0.5, 0.18, -3.2 - cr() * 0.8);
        c.scale.setScalar(0.9 + cr() * 0.25);
        scene.add(c);
        crowd.push(c);
      }
      let cheer = 0;

      const particles = new ParticleBursts(engine);
      const ballGeo = engine.own(new THREE.SphereGeometry(0.2, 16, 12));
      const ballMatP = engine.own(new THREE.MeshBasicMaterial({ color: 0x67e8f9 }));
      const ballMatO = engine.own(new THREE.MeshBasicMaterial({ color: 0xfb923c }));

      // ---------------- fighters
      const makeFighter = (cfg: AvatarConfig): Fighter => {
        const inst = create3DAvatar(cfg);
        const holder = new THREE.Group();
        inst.group.scale.setScalar(SCALE);
        inst.group.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) o.castShadow = quality.shadows;
        });
        holder.add(inst.group);
        scene.add(holder);
        return { x: 0, y: 0, vy: 0, face: 1, hp: 100, act: 'idle', at: 0, hitDone: false, stun: 0, stunMax: 1, knock: 0, block: false, meter: 0, walk: 0, moving: false, airKick: false, holder, inst };
      };
      const me = makeFighter(stableAvatar);
      let foe: Fighter | null = null;
      const foeConfig = (i: number): AvatarConfig => ({ ...stableAvatar, eyewearId: 'none', backId: 'none', trailId: 'none', expression: 'fierce', ...FOES[i % FOES.length].cfg }) as AvatarConfig;
      const setFoe = (i: number) => {
        if (foe) {
          scene.remove(foe.holder);
          foe.inst.dispose?.();
        }
        foe = makeFighter(foeConfig(i));
      };

      // ---------------- game state
      let rng = mulberry32(1);
      let book = new ScoreBook();
      let playing = false;
      let fighting = false;
      let level = 0;
      let fightT = FIGHT_S;
      let tookDamage = false;
      let chain = 0;
      let lastHitAt = -9;
      let clock = 0;
      let hitStop = 0;
      let between = 0;
      let afterBetween: (() => void) | null = null;
      const balls: Ball[] = [];
      // AI memory
      const ai = { think: 0, move: 0, blockT: 0, want: null as Atk | null, jump: false, seenAtk: false };

      const points = (parts: Record<string, number>, at: THREE.Vector3, tone?: 'bonus' | 'gold' | 'jackpot') => {
        const raw = Object.values(parts).reduce((a, c) => a + c, 0);
        const a = award(raw, {});
        book.record(a, parts);
        const p = engine.toScreen(at);
        popups.current?.pop(`+${a.total}`, p.x, p.y, popStyle(a.total, tone));
        pushHud({ score: book.score }, true);
      };

      const place = () => {
        me.x = -1.4;
        me.y = me.vy = 0;
        me.face = 1;
        me.act = 'idle';
        me.stun = 0;
        me.hp = 100;
        me.holder.rotation.set(0, 0, 0);
        if (foe) {
          foe.x = 1.4;
          foe.y = foe.vy = 0;
          foe.face = -1;
          foe.act = 'idle';
          foe.hp = 100;
          foe.meter = Math.min(40, level * 8);
          foe.holder.rotation.set(0, 0, 0);
        }
        for (const b of balls) scene.remove(b.mesh);
        balls.length = 0;
        Object.assign(ai, { think: 0.6, move: 0, blockT: 0, want: null, jump: false, seenAtk: false });
        fightT = FIGHT_S;
        tookDamage = false;
        chain = 0;
      };

      const beginFight = () => {
        setFoe(level);
        place();
        fighting = false;
        const name = FOES[level % FOES.length].name + (level >= FOES.length ? ` ${Math.floor(level / FOES.length) + 1}` : '');
        pushHud({ foe: level + 1, name, php: 100, ohp: 100, time: FIGHT_S, meter: Math.round(me.meter) }, true);
        popups.current?.banner(`FIGHT ${level + 1} · VS ${name}`, '#f9a8d4');
        sound.playBell(1);
        between = 1.4;
        afterBetween = () => {
          fighting = true;
          popups.current?.banner('FIGHT!', '#fde047');
          sound.playBeep(true);
        };
      };

      const reset = () => {
        rng = mulberry32(seedRef.current ?? randomSeed());
        book = new ScoreBook();
        level = 0;
        me.meter = 0;
        clock = 0;
        particles.clear();
        input.current = { left: false, right: false, block: false, jump: false, attack: null };
        beginFight();
      };

      const endRun = (why: string) => {
        playing = false;
        fighting = false;
        sound.playLose();
        haptic('fail');
        popups.current?.banner(why, '#f87171');
        pushHud({ score: book.score }, true);
        setPhase('over');
        setTimeout(() => onFinishRef.current(book.score, { maxCombo: level + 1, breakdown: book.breakdown() }), 1700);
      };

      const fightOver = (playerWon: boolean, ko: boolean) => {
        fighting = false;
        if (!foe) return;
        if (playerWon) {
          foe.act = ko ? 'ko' : 'hit';
          me.act = 'win';
          me.at = 0;
          const parts: Record<string, number> = {};
          if (ko) parts.Knockouts = 5;
          if (!tookDamage) parts['Perfect fights'] = 3;
          if (Object.keys(parts).length) points(parts, new THREE.Vector3(me.x, 2.4, 0), !tookDamage ? 'jackpot' : 'gold');
          popups.current?.banner(!tookDamage ? 'PERFECT K.O.!' : ko ? 'K.O.!' : 'YOU WIN ON POINTS', '#86efac');
          sound.playWin();
          haptic('big');
          cheer = 1.5;
          between = 2.4;
          afterBetween = () => {
            level += 1;
            beginFight();
          };
        } else {
          if (ko) me.act = 'ko';
          foe.act = 'win';
          foe.at = 0;
          between = 0;
          endRun(ko ? `K.O. · BEATEN BY ${FOES[level % FOES.length].name}` : 'TIME · YOU LOSE ON POINTS');
        }
      };

      const spark = (x: number, y: number, color: number, big: boolean) => {
        particles.emit(new THREE.Vector3(x, y, 0.2), color, { count: big ? 26 : 14, speed: big ? 4.5 : 3, life: big ? 0.5 : 0.35, gravity: 2 });
      };

      /** att lands (or tries to land) a blow on def. */
      const strike = (att: Fighter, def: Fighter, kind: Atk) => {
        if (def.act === 'ko' || !fighting) return;
        const isMe = att === me;
        const facingAtt = Math.sign(att.x - def.x) === def.face;
        const blocked = def.block && facingAtt && def.y < 0.05;
        let dmg = MOVES[kind].dmg * (isMe ? 1 : 0.75 + level * 0.08);
        const hx = def.x - att.face * 0.25;
        const hy = kind === 'kick' ? 1.2 : 1.6;
        if (blocked) {
          dmg *= 0.2;
          def.meter = Math.min(100, def.meter + 4);
          def.knock = att.face * 1.6;
          sound.playPunch(kind !== 'punch', true);
          spark(hx, hy, 0x93c5fd, false);
          if (isMe) popups.current?.pop('BLOCKED', ...xy(def.x, 2.2), { color: '#93c5fd', size: 'sm' });
        } else {
          def.act = 'hit';
          def.stun = def.stunMax = kind === 'special' ? 0.55 : kind === 'kick' ? 0.34 : 0.26;
          def.knock = att.face * (kind === 'punch' ? 2.2 : 3.6);
          def.block = false;
          att.meter = Math.min(100, att.meter + 12);
          def.meter = Math.min(100, def.meter + 6);
          sound.playPunch(kind !== 'punch');
          spark(hx, hy, kind === 'special' ? 0xfb923c : 0xfde047, kind !== 'punch');
          feel.kick(kind === 'punch' ? 0.18 : 0.32);
          hitStop = kind === 'punch' ? 0.04 : 0.07;
          cheer = Math.max(cheer, 0.5);
          if (isMe) {
            const parts: Record<string, number> = { Hits: 1 };
            if (kind === 'special') parts['Fireball hits'] = 2;
            chain = clock - lastHitAt < 1.1 ? chain + 1 : 1;
            lastHitAt = clock;
            if (chain > 0 && chain % 3 === 0) {
              parts['3-hit combos'] = 1;
              popups.current?.banner(`${chain}-HIT COMBO!`, '#fde047');
              sound.playCombo(chain);
            }
            points(parts, new THREE.Vector3(def.x, 2.2, 0), parts['3-hit combos'] ? 'bonus' : kind === 'special' ? 'gold' : undefined);
            haptic('light');
          } else {
            chain = 0;
            tookDamage = true;
            haptic('tap');
            engine.flash(0.12);
          }
        }
        def.hp = Math.max(0, def.hp - dmg);
        if (def.hp <= 0) {
          def.act = 'ko';
          def.at = 0;
          def.vy = 4;
          def.knock = att.face * 4;
          sound.playExplosion(false);
          feel.kick(0.6);
          hitStop = 0.25;
          engine.flash(0.4);
          fightOver(isMe, true);
        }
      };
      const xy = (x: number, y: number): [number, number] => {
        const p = engine.toScreen(new THREE.Vector3(x, y, 0));
        return [p.x, p.y];
      };

      const throwBall = (f: Fighter) => {
        const mesh = new THREE.Mesh(ballGeo, f === me ? ballMatP : ballMatO);
        mesh.position.set(f.x + f.face * 0.65, 1.5, 0);
        scene.add(mesh);
        balls.push({ x: f.x + f.face * 0.55, dir: f.face, owner: f, mesh, alive: true });
        sound.playLaser();
      };

      // ---------------- per-fighter simulation
      const stepFighter = (f: Fighter, o: Fighter, c: Ctrl, dt: number) => {
        const grounded = f.y <= 0 && f.vy <= 0;
        if (f.act !== 'idle') f.moving = false;
        if (f.act === 'ko') {
          f.at += dt;
          f.x += f.knock * dt;
          f.knock *= Math.pow(0.05, dt);
        } else if (f.act === 'win') {
          f.at += dt;
        } else if (f.act === 'hit') {
          f.stun -= dt;
          f.x += f.knock * dt;
          f.knock *= Math.pow(0.02, dt);
          if (f.stun <= 0) f.act = 'idle';
        } else if (f.act === 'idle') {
          f.at = 0;
          f.moving = false;
          if (grounded) f.face = Math.sign(o.x - f.x) || f.face;
          f.block = c.block && grounded;
          if (f.knock) {
            f.x += f.knock * dt;
            f.knock *= Math.pow(0.01, dt);
            if (Math.abs(f.knock) < 0.05) f.knock = 0;
          }
          if (!f.block) {
            const back = c.move !== 0 && Math.sign(c.move) !== f.face;
            f.x += c.move * (back ? 2.0 : 2.7) * dt;
            if (c.move && grounded) {
              f.walk += dt * 11 * Math.sign(c.move) * f.face;
              f.moving = true;
            }
            if (c.jump && grounded) {
              f.vy = 7.4;
              f.airKick = false;
              sound.playJump();
            }
            if (c.attack) {
              const a = c.attack;
              const canSpecial = a !== 'special' || (f.meter >= 50 && grounded);
              if (canSpecial && !(a === 'kick' && !grounded && f.airKick)) {
                if (a === 'special') f.meter -= 50;
                if (a === 'kick' && !grounded) f.airKick = true;
                f.act = a;
                f.at = 0;
                f.hitDone = false;
                if (a === 'punch' || a === 'kick') sound.playWhiff();
              }
            }
          }
        } else {
          // attacking
          const m = MOVES[f.act as Atk];
          f.at += dt;
          f.block = false;
          if (f.act === 'special') {
            if (!f.hitDone && f.at >= m.a0) {
              f.hitDone = true;
              throwBall(f);
            }
          } else if (!f.hitDone && f.at >= m.a0 && f.at <= m.a1) {
            const dx = Math.abs(o.x - f.x);
            const aimOk = Math.sign(o.x - f.x) === f.face || dx < 0.3;
            const heightOk = f.act === 'kick' ? Math.abs(o.y - f.y) < 1.1 : o.y - f.y < 0.7;
            if (dx < m.range && aimOk && heightOk && o.act !== 'ko') {
              f.hitDone = true;
              strike(f, o, f.act as Atk);
            }
          }
          if (f.at >= m.dur) f.act = 'idle';
          // a little lunge into the strike
          if (f.act === 'punch' || f.act === 'kick') f.x += f.face * (f.at < m.a1 ? 0.9 : -0.3) * dt;
        }
        // gravity
        f.vy -= GRAV * dt;
        f.y += f.vy * dt;
        if (f.y < 0) {
          if (f.vy < -3 && f.act !== 'ko') sound.playThunk(0.7);
          f.y = 0;
          f.vy = 0;
          f.airKick = false;
          if (f.act === 'kick' && f.at > 0.1) f.act = 'idle';
        }
      };

      const keepApart = (a: Fighter, b: Fighter) => {
        const dx = b.x - a.x;
        const ad = Math.abs(dx);
        if (ad < 0.9 && Math.abs(a.y - b.y) < 1.5) {
          const push = (0.9 - ad) / 2;
          const s = Math.sign(dx) || 1;
          a.x -= s * push;
          b.x += s * push;
        }
        for (const f of [a, b]) f.x = THREE.MathUtils.clamp(f.x, -HALF, HALF);
        if (b.x - a.x > MAX_SEP) {
          const over = (b.x - a.x - MAX_SEP) / 2;
          a.x += over;
          b.x -= over;
        } else if (a.x - b.x > MAX_SEP) {
          const over = (a.x - b.x - MAX_SEP) / 2;
          a.x -= over;
          b.x += over;
        }
      };

      // ---------------- the opponent's brain (seeded)
      const aiCtrl = (f: Fighter, dt: number): Ctrl => {
        const c: Ctrl = { move: 0, block: false, jump: false, attack: null };
        if (!fighting || f.act === 'ko') return c;
        const L = level;
        const dx = me.x - f.x;
        const d = Math.abs(dx);
        // react to your swing (it takes him a moment to see it)
        const react = Math.max(0.05, 0.19 - L * 0.018);
        if ((me.act === 'punch' || me.act === 'kick') && !ai.seenAtk && me.at > react && me.at < MOVES[me.act].a1 && d < 1.9) {
          ai.seenAtk = true; // one read per swing
          if (rng() < Math.min(0.72, 0.14 + L * 0.08)) ai.blockT = 0.35;
        }
        if (me.act !== 'punch' && me.act !== 'kick') ai.seenAtk = false;
        // fireballs coming at him
        const incoming = balls.find((b) => b.alive && b.owner === me && Math.sign(f.x - b.x) === b.dir && Math.abs(f.x - b.x) < 2.4);
        if (incoming && ai.think <= 0) {
          const r = rng();
          if (r < 0.22 + L * 0.08) ai.jump = true;
          else if (r < 0.5 + L * 0.06) ai.blockT = 0.5;
        }
        ai.think -= dt;
        if (ai.think <= 0) {
          ai.think = Math.max(0.16, 0.44 - L * 0.04) * (0.7 + rng() * 0.6);
          const aggro = Math.min(0.88, 0.36 + L * 0.07);
          ai.want = null;
          if (d > 1.4) {
            ai.move = rng() < aggro ? Math.sign(dx) : rng() < 0.3 ? -Math.sign(dx) : 0;
            if (f.meter >= 50 && rng() < 0.18 + L * 0.04) ai.want = 'special';
          } else {
            const r = rng();
            if (r < aggro * 0.55) ai.want = 'punch';
            else if (r < aggro * 0.9) ai.want = 'kick';
            else if (r < aggro * 0.9 + 0.15) ai.move = -Math.sign(dx);
            else ai.move = 0;
            if (rng() < 0.08 + L * 0.02) ai.jump = true;
          }
        }
        if (ai.blockT > 0) {
          ai.blockT -= dt;
          c.block = true;
          return c;
        }
        c.move = ai.move;
        if (d < 1.0 && ai.move === Math.sign(dx)) c.move = 0;
        if (ai.want) {
          c.attack = ai.want;
          ai.want = null;
        }
        if (ai.jump) {
          c.jump = true;
          ai.jump = false;
          if (rng() < 0.5 + L * 0.05) ai.want = 'kick';
        }
        return c;
      };

      // ---------------- drawing a fighter
      const tmpE = new THREE.Euler();
      const drawFighter = (f: Fighter, t: number, dt: number) => {
        const a = f.inst;
        a.updateAnimation(t, 'idle', dt);
        const h = f.holder;
        h.position.set(f.x, f.y, 0);
        const wantY = f.face > 0 ? Math.PI / 2 - 0.3 : -Math.PI / 2 + 0.3;
        h.rotation.y += (wantY - h.rotation.y) * Math.min(1, dt * 16);
        // defaults: a boxer's guard, feet apart
        let lx = -0.95, rx = -0.75, lz = -0.35, rz = 0.35;
        let llx = 0.28, rlx = -0.32;
        let lean = 0;
        const bob = Math.sin(t * 5.5 + f.face) * 0.025;
        if (f.act === 'idle' && f.y === 0 && f.moving) {
          llx = 0.28 + Math.sin(f.walk) * 0.45;
          rlx = -0.32 - Math.sin(f.walk) * 0.45;
        }
        if (f.y > 0.02 && f.act !== 'ko') {
          llx = -0.9;
          rlx = -0.6;
        }
        if (f.block) {
          lx = rx = -2.25;
          lz = -0.7;
          rz = 0.7;
          lean = 0.08;
        }
        if (f.act === 'punch' || f.act === 'kick' || f.act === 'special') {
          const m = MOVES[f.act];
          const p = f.at / m.dur;
          const ext = p < m.a0 / m.dur ? p / (m.a0 / m.dur) : p < (m.a1 / m.dur) + 0.15 ? 1 : Math.max(0, 1 - (p - m.a1 / m.dur - 0.15) / 0.4);
          if (f.act === 'punch') {
            rx = -0.75 - ext * 0.85;
            rz = 0.35 - ext * 0.3;
            lean = -ext * 0.1;
          } else if (f.act === 'kick') {
            rlx = -0.32 - ext * 1.35;
            llx = 0.28 + ext * 0.2;
            lean = ext * 0.3;
            lx = -0.6;
            rx = -0.4;
          } else {
            lx = rx = -0.9 - ext * 0.7;
            lz = -0.2;
            rz = 0.2;
            lean = -ext * 0.12;
          }
        }
        if (f.act === 'hit') {
          const k = Math.max(0, f.stun / f.stunMax);
          lean = 0.45 * k;
          lx = rx = -0.4;
        }
        if (f.act === 'win') {
          const pump = Math.sin(f.at * 9) > 0;
          rx = pump ? -3.0 : -2.4;
          lx = -0.6;
          rz = 0.15;
        }
        if (f.act === 'ko') {
          lean = Math.min(1.5, f.at * 4.5);
          lx = rx = -2.6;
          llx = -0.4;
          rlx = -0.2;
        }
        a.leftArm.rotation.set(lx, 0, lz);
        a.rightArm.rotation.set(rx, 0, rz);
        a.leftLeg.rotation.set(llx, 0, 0);
        a.rightLeg.rotation.set(rlx, 0, 0);
        // lean back (away from the way he faces) about the feet
        tmpE.set(0, 0, f.face * lean);
        h.rotation.z += (tmpE.z - h.rotation.z) * Math.min(1, dt * (f.act === 'ko' ? 6 : 18));
        a.group.position.y = f.act === 'ko' ? 0 : bob;
      };

      api.current.start = () => {
        reset();
        playing = true;
        sound.startMusic(0.22);
        pushHud({ score: 0 }, true);
      };

      // ---------------- keyboard
      const keys: Record<string, keyof typeof input.current | Atk> = { a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right', w: 'jump', arrowup: 'jump', ' ': 'jump', s: 'block', arrowdown: 'block', j: 'punch', k: 'kick', l: 'special' };
      const onKey = (down: boolean) => (e: KeyboardEvent) => {
        const k = keys[e.key.toLowerCase()];
        if (!k) return;
        e.preventDefault();
        if (k === 'left' || k === 'right' || k === 'block') input.current[k] = down;
        else if (k === 'jump') {
          if (down && !e.repeat) input.current.jump = true;
        } else if (down && !e.repeat) input.current.attack = k as Atk;
      };
      const kd = onKey(true);
      const ku = onKey(false);
      window.addEventListener('keydown', kd);
      window.addEventListener('keyup', ku);

      // idle preview before the first fight
      setFoe(0);
      place();

      engine.addUpdate((rawDt, t) => {
        let dt = Math.min(rawDt, 1 / 30);
        if (hitStop > 0) {
          hitStop -= dt;
          dt *= 0.08;
        }
        clock += dt;
        if (between > 0) {
          between -= rawDt;
          if (between <= 0 && afterBetween) {
            const f = afterBetween;
            afterBetween = null;
            f();
          }
        }
        if (!foe) return;
        const f2 = foe;
        const inp = input.current;
        const myCtrl: Ctrl = fighting
          ? { move: (inp.right ? 1 : 0) - (inp.left ? 1 : 0), block: inp.block, jump: inp.jump, attack: inp.attack }
          : { move: 0, block: false, jump: false, attack: null };
        inp.jump = false;
        inp.attack = null;
        const foeCtrl = aiCtrl(f2, dt);
        stepFighter(me, f2, myCtrl, dt);
        stepFighter(f2, me, foeCtrl, dt);
        keepApart(me, f2);

        // fireballs
        for (const b of balls) {
          if (!b.alive) continue;
          b.x += b.dir * 6.8 * dt;
          b.mesh.position.set(b.x, 1.5 + Math.sin(t * 20) * 0.03, 0);
          b.mesh.scale.setScalar(1 + Math.sin(t * 30) * 0.15);
          if (Math.random() < 0.5) particles.emit(b.mesh.position.clone(), b.owner === me ? 0x67e8f9 : 0xfb923c, { count: 2, speed: 0.6, life: 0.25, gravity: 0 });
          const target = b.owner === me ? f2 : me;
          // two fireballs meeting cancel out
          const other = balls.find((o) => o !== b && o.alive && o.owner !== b.owner && Math.abs(o.x - b.x) < 0.4);
          if (other) {
            b.alive = other.alive = false;
            spark(b.x, 1.5, 0xffffff, true);
            sound.playExplosion(false);
            continue;
          }
          if (Math.abs(b.x - target.x) < 0.45 && target.y < 0.75 && target.act !== 'ko') {
            b.alive = false;
            strike(b.owner, target, 'special');
          } else if (Math.abs(b.x) > HALF + 2) b.alive = false;
        }
        for (let i = balls.length - 1; i >= 0; i--)
          if (!balls[i].alive) {
            scene.remove(balls[i].mesh);
            balls.splice(i, 1);
          }

        // the clock
        if (fighting && playing) {
          fightT -= dt;
          if (fightT <= 0) {
            fightT = 0;
            fightOver(me.hp > f2.hp, false);
          }
        }

        drawFighter(me, t, dt);
        drawFighter(f2, t, dt);

        // crowd
        cheer = Math.max(0, cheer - rawDt);
        crowd.forEach((c, i) => {
          c.position.y = 0.18 + Math.max(0, Math.sin(t * (cheer > 0 ? 14 : 2.5) + i * 1.3)) * (cheer > 0 ? 0.25 : 0.03);
        });
        pink.intensity = 18 + Math.sin(t * 3) * 3;
        cyan.intensity = 18 + Math.cos(t * 2.6) * 3;

        // camera: follow the middle of the fight
        const mid = THREE.MathUtils.clamp((me.x + f2.x) / 2, -HALF + 1.6, HALF - 1.6);
        const off = feel.update(rawDt, t, 0);
        camera.position.x += (mid - camera.position.x) * Math.min(1, rawDt * 5);
        camera.position.y = 1.6 + off.y;
        camera.position.z = 6;
        camera.lookAt(camera.position.x + off.x, 1.15, 0);

        pushHud({ php: Math.round(me.hp), ohp: Math.round(f2.hp), meter: Math.round(me.meter), time: Math.ceil(fightT) });
      });

      return () => {
        window.removeEventListener('keydown', kd);
        window.removeEventListener('keyup', ku);
        api.current = { start: () => {} };
        input.current = { left: false, right: false, block: false, jump: false, attack: null };
      };
    },
    [stableAvatar],
  );

  const pad = useCallback((k: 'left' | 'right' | 'block' | 'jump' | Atk, down: boolean) => {
    const inp = input.current;
    if (k === 'left' || k === 'right' || k === 'block') inp[k] = down;
    else if (down) {
      if (k === 'jump') inp.jump = true;
      else inp.attack = k;
    }
    if (down) haptic('tap');
  }, []);
  const btn = 'select-none touch-none rounded-full font-black text-white shadow-lg active:scale-95 transition-transform backdrop-blur border border-white/20 flex items-center justify-center';
  const ready = hud.meter >= 50;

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
        <>
          <span className="px-2 py-0.5 rounded-full bg-black/50 text-pink-200 text-[11px] font-black whitespace-nowrap" data-testid="clash-fight">
            FIGHT {hud.foe} · ⏱ {hud.time}
          </span>
          <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/50 text-[10px] font-black whitespace-nowrap" data-testid="clash-hp">
            <span className="text-emerald-300">YOU</span>
            <span className="relative w-10 h-1.5 rounded-full bg-white/15 overflow-hidden">
              <span className="absolute inset-y-0 left-0 bg-emerald-400 transition-[width]" style={{ width: `${hud.php}%` }} />
            </span>
            <span className="relative w-10 h-1.5 rounded-full bg-white/15 overflow-hidden">
              <span className="absolute inset-y-0 right-0 bg-rose-500 transition-[width]" style={{ width: `${hud.ohp}%` }} />
            </span>
            <span className="text-rose-300">{hud.name}</span>
          </span>
        </>
      }
      rival={rival}
      match={match}
      onExit={onExit}
      surface={surface}
      hint="◀ ▶ move · PUNCH · KICK · hold BLOCK"
      guide={{
        goal: 'Beat street fighter after fighter. Knock them out — or have more health when the 60 s run out. One loss ends the run.',
        controls: [
          { gesture: 'tap', label: 'Punch · Kick' },
          { gesture: 'swipe-up', label: 'Jump' },
          { gesture: 'drag', label: 'Hold = move / block' },
        ],
        points: [
          { label: 'Clean hit', value: '1' },
          { label: 'Fireball hit', value: '+2', tone: 'gold' },
          { label: 'Every 3-hit combo', value: '+1', tone: 'bonus' },
          { label: 'Knockout', value: '+5', tone: 'fire' },
          { label: 'Perfect (no damage)', value: '+3', tone: 'jackpot' },
        ],
        ends: 'Lose a fight and the run is over',
      }}
      tutorial={[
        { icon: <Hand className="w-6 h-6" />, label: 'Punch fast' },
        { icon: <Footprints className="w-6 h-6" />, label: 'Kick far' },
        { icon: <Shield className="w-6 h-6" />, label: 'Hold block' },
        { icon: <Flame className="w-6 h-6" />, label: 'Fireball' },
      ]}
      scoring="Side-view street fight with your own avatar. ◀ ▶ walk, ▲ jumps (kick in the air for a jump kick, jump over fireballs). PUNCH is fast and short, KICK is slower with longer reach. Hold BLOCK to take 80% off a hit from the front. FIRE throws a fireball when your meter is half full — it fills as you land and take hits. Fights last 60 s: knock him out, or have more health left at the bell. Each fighter on the ladder is faster, blocks more and hits harder. Clean hit 1 · fireball hit +2 · every 3-hit combo +1 · KO +5 · perfect fight +3. Keyboard: A/D, W, S, J, K, L. Same ladder for every player."
    >
      {phase === 'playing' && (
        <div className="absolute inset-x-0 bottom-0 z-30 pointer-events-none pb-[max(env(safe-area-inset-bottom),14px)] px-3 flex items-end justify-between">
          <div className="pointer-events-auto flex items-end gap-2">
            <Pad aria-label="Walk left" data-testid="clash-left" className={`${btn} w-16 h-16 bg-white/15 text-2xl`} onDown={() => pad('left', true)} onUp={() => pad('left', false)}>
              ◀
            </Pad>
            <div className="flex flex-col items-center gap-2">
              <Pad aria-label="Jump" data-testid="clash-jump" className={`${btn} w-14 h-14 bg-white/15 text-xl`} onDown={() => pad('jump', true)} onUp={() => pad('jump', false)}>
                ▲
              </Pad>
              <Pad aria-label="Walk right" data-testid="clash-right" className={`${btn} w-16 h-16 bg-white/15 text-2xl`} onDown={() => pad('right', true)} onUp={() => pad('right', false)}>
                ▶
              </Pad>
            </div>
          </div>
          <div className="pointer-events-auto grid grid-cols-2 gap-2">
            <Pad
              aria-label="Fireball"
              data-testid="clash-special"
              className={`${btn} relative w-16 h-16 text-[11px] overflow-hidden ${ready ? 'bg-orange-500/80 animate-pulse' : 'bg-white/10 text-white/50'}`}
              onDown={() => pad('special', true)} onUp={() => pad('special', false)}
            >
              <span className="absolute inset-x-0 bottom-0 bg-orange-400/40" style={{ height: `${Math.min(100, hud.meter * 2)}%` }} />
              <span className="relative">FIRE</span>
            </Pad>
            <Pad aria-label="Kick" data-testid="clash-kick" className={`${btn} w-16 h-16 bg-sky-500/70 text-xs`} onDown={() => pad('kick', true)} onUp={() => pad('kick', false)}>
              KICK
            </Pad>
            <Pad aria-label="Block" data-testid="clash-block" className={`${btn} w-16 h-16 bg-indigo-500/60 text-[11px]`} onDown={() => pad('block', true)} onUp={() => pad('block', false)}>
              BLOCK
            </Pad>
            <Pad aria-label="Punch" data-testid="clash-punch" className={`${btn} w-16 h-16 bg-rose-500/80 text-xs`} onDown={() => pad('punch', true)} onUp={() => pad('punch', false)}>
              PUNCH
            </Pad>
          </div>
        </div>
      )}
    </GameShell>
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
        e.currentTarget.setPointerCapture?.(e.pointerId);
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
