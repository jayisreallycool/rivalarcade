import * as THREE from 'three';
import type { GameEngine } from '@/lib/engine';
import { mulberry32 } from '@/lib/rng';
import { MARK_PATHS } from '@/components/brand/RivalArcadeLogo';

/**
 * Street Clash stages. A fight's stage is picked at random (seeded) from the pool; the
 * tiebreaker round is always the Thanksgiving harvest festival. Every stage shows the
 * RivalArcade logo somewhere in the scene.
 */

export type StageId = 'street' | 'dojo' | 'arcade' | 'rooftop' | 'beach' | 'harvest';
export const STAGE_POOL: StageId[] = ['street', 'dojo', 'arcade', 'rooftop', 'beach'];
export const STAGE_IDS: StageId[] = [...STAGE_POOL, 'harvest'];
export const STAGE_NAMES: Record<StageId, string> = {
  street: 'RIVAL ST.',
  dojo: 'SAKURA DOJO',
  arcade: 'NEON ARCADE',
  rooftop: 'SKYLINE ROOF',
  beach: 'SUNSET PIER',
  harvest: 'HARVEST FEST',
};

export interface StageLook {
  bg: number;
  fog: number;
  density: number;
  sky: number;
  ground: number;
  hemi: number;
  key: number;
  keyI: number;
  a: number;
  b: number;
  lamp: number;
  floor: number;
  crowd: number;
}

const LOOKS: Record<StageId, StageLook> = {
  street: { bg: 0x0c0a1d, fog: 0x0c0a1d, density: 0.018, sky: 0xc4b5fd, ground: 0x1e1b4b, hemi: 0.7, key: 0xffffff, keyI: 1.6, a: 0xf472b6, b: 0x22d3ee, lamp: 18, floor: 0x1b1b2b, crowd: 0x0b0a16 },
  dojo: { bg: 0x2a1b3d, fog: 0x3b2440, density: 0.014, sky: 0xffc9d6, ground: 0x3b2418, hemi: 0.85, key: 0xffd9b0, keyI: 1.5, a: 0xff4d6d, b: 0xffb86b, lamp: 14, floor: 0x6b4a2f, crowd: 0x1d1222 },
  arcade: { bg: 0x07040f, fog: 0x0d0620, density: 0.03, sky: 0xa78bfa, ground: 0x12081f, hemi: 0.55, key: 0xe9d5ff, keyI: 1.2, a: 0xec4899, b: 0x06b6d4, lamp: 22, floor: 0x150b24, crowd: 0x05030a },
  rooftop: { bg: 0x050b1e, fog: 0x0a1430, density: 0.012, sky: 0x93c5fd, ground: 0x111827, hemi: 0.6, key: 0xdbeafe, keyI: 1.5, a: 0xef4444, b: 0x60a5fa, lamp: 14, floor: 0x3a3f4b, crowd: 0x060912 },
  beach: { bg: 0x3d1f4a, fog: 0xe8875a, density: 0.009, sky: 0xffd6a5, ground: 0x6b4226, hemi: 1.0, key: 0xffc58a, keyI: 1.7, a: 0xf97316, b: 0xfacc15, lamp: 10, floor: 0xd9b27c, crowd: 0x2a160f },
  harvest: { bg: 0x2a1240, fog: 0x5a2a36, density: 0.012, sky: 0xffd7a8, ground: 0x5b3a1e, hemi: 0.95, key: 0xffc58a, keyI: 1.6, a: 0xf97316, b: 0xfacc15, lamp: 14, floor: 0x2b2420, crowd: 0x2a160f },
};

/** The RivalArcade crest + wordmark on a dark panel, as a texture. */
export function drawLogo(w = 1024, h = 400, opts: { bg?: string; border?: string } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  const bg = opts.bg ?? '#0b0b12';
  g.fillStyle = bg;
  const r = h * 0.12;
  g.beginPath();
  g.roundRect?.(6, 6, w - 12, h - 12, r);
  if (!g.roundRect) g.rect(6, 6, w - 12, h - 12);
  g.fill();
  g.lineWidth = 10;
  const gold = g.createLinearGradient(0, 0, 0, h);
  gold.addColorStop(0, '#fff1b8');
  gold.addColorStop(0.45, '#e9b949');
  gold.addColorStop(1, '#8a5a0c');
  g.strokeStyle = opts.border ?? gold;
  g.stroke();
  // the crest (64×64 design space)
  const s = (h * 0.78) / 64;
  g.save();
  g.translate(h * 0.11, h * 0.11);
  g.scale(s, s);
  const markGold = g.createLinearGradient(0, 0, 0, 64);
  markGold.addColorStop(0, '#fff1b8');
  markGold.addColorStop(0.45, '#e9b949');
  markGold.addColorStop(1, '#8a5a0c');
  g.fillStyle = '#101014';
  g.strokeStyle = markGold;
  g.lineWidth = 3.2;
  const shield = new Path2D(MARK_PATHS.shield);
  g.fill(shield);
  g.stroke(shield);
  g.lineWidth = 4.6;
  g.translate(-1.5, 0);
  for (const d of MARK_PATHS.r) g.stroke(new Path2D(d));
  g.lineWidth = 2.8;
  g.stroke(new Path2D(MARK_PATHS.bar));
  g.translate(1.5, 0);
  g.fillStyle = markGold;
  g.fill(new Path2D(MARK_PATHS.crown));
  g.restore();
  // wordmark
  // the wordmark is sized to fit the space right of the crest
  const x0 = h * 1.0;
  const room = w - x0 - h * 0.12;
  let fs = h * 0.36;
  g.font = `900 ${fs}px 'Lilita One', 'Arial Black', system-ui, sans-serif`;
  const full = g.measureText('RIVAL ARCADE').width;
  if (full > room) fs *= room / full;
  g.font = `900 ${fs}px 'Lilita One', 'Arial Black', system-ui, sans-serif`;
  g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  g.fillText('RIVAL', x0, h * 0.5);
  const rw = g.measureText('RIVAL ').width;
  const tg = g.createLinearGradient(0, h * 0.3, 0, h * 0.7);
  tg.addColorStop(0, '#fff1b8');
  tg.addColorStop(0.5, '#e9b949');
  tg.addColorStop(1, '#b07a14');
  g.fillStyle = tg;
  g.fillText('ARCADE', x0 + rw, h * 0.5);
  return c;
}

export function buildStages(engine: GameEngine) {
  const { scene, quality } = engine;
  const own = <T extends { dispose: () => void }>(x: T) => engine.own(x);
  const std = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) => own(new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra }));
  const basic = (color: number, extra: THREE.MeshBasicMaterialParameters = {}) => own(new THREE.MeshBasicMaterial({ color, ...extra }));
  const BOX = own(new THREE.BoxGeometry(1, 1, 1));
  const CYL = own(new THREE.CylinderGeometry(0.5, 0.5, 1, 14));
  const SPH = own(new THREE.SphereGeometry(0.5, 14, 10));
  const ICO = own(new THREE.IcosahedronGeometry(1, 0));
  const PLANE = own(new THREE.PlaneGeometry(1, 1));
  const put = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.castShadow = false; // only the fighters cast shadows — a much cheaper shadow pass
    parent.add(m);
    return m;
  };
  const canvasTex = (c: HTMLCanvasElement, srgb = true) => {
    const t = own(new THREE.CanvasTexture(c));
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const gradient = (stops: [number, string][], w = 4, h = 256) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d')!;
    const gr = g.createLinearGradient(0, 0, 0, h);
    for (const [o, col] of stops) gr.addColorStop(o, col);
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    return canvasTex(c);
  };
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
  const glowTex = canvasTex(glowC, false);
  const glow = (parent: THREE.Object3D, color: number, x: number, y: number, z: number, size: number) => {
    const s = new THREE.Sprite(own(new THREE.SpriteMaterial({ map: glowTex, color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false })));
    s.position.set(x, y, z);
    s.scale.setScalar(size);
    parent.add(s);
    return s;
  };
  const sky = (parent: THREE.Object3D, stops: [number, string][], z = -16, w = 90, h = 26, y = 9) => {
    const m = new THREE.Mesh(PLANE, own(new THREE.MeshBasicMaterial({ map: gradient(stops), fog: false, depthWrite: false })));
    m.scale.set(w, h, 1);
    m.position.set(0, y, z);
    parent.add(m);
    // the same sky behind the camera, so a 360° orbit never looks into the void
    const back = m.clone();
    back.position.set(0, y, -z);
    back.rotation.y = Math.PI;
    parent.add(back);
    return m;
  };
  const logoTex = canvasTex(drawLogo());
  /** A RivalArcade logo board (w × w·0.39). */
  const logo = (parent: THREE.Object3D, x: number, y: number, z: number, w: number, lit = 1) => {
    const m = new THREE.Mesh(PLANE, own(new THREE.MeshBasicMaterial({ map: logoTex, fog: false, color: new THREE.Color(lit, lit, lit) })));
    m.scale.set(w, w * 0.39, 1);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  const planks = (base: string, line: string, n = 16) => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const g = c.getContext('2d')!;
    g.fillStyle = base;
    g.fillRect(0, 0, 256, 256);
    const r = mulberry32(4);
    for (let i = 0; i < n; i++) {
      g.fillStyle = `rgba(0,0,0,${0.05 + r() * 0.12})`;
      g.fillRect(0, (i * 256) / n, 256, 256 / n - 2);
      g.fillStyle = line;
      g.fillRect(0, ((i + 1) * 256) / n - 2, 256, 2);
      g.fillRect(r() * 256, (i * 256) / n, 2, 256 / n);
    }
    const t = canvasTex(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  };
  const floorDecal = (parent: THREE.Object3D, tex: THREE.Texture, repeat: [number, number], w = 30, d = 8, z = 0) => {
    tex.repeat.set(repeat[0], repeat[1]);
    const m = new THREE.Mesh(PLANE, own(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 })));
    m.rotation.x = -Math.PI / 2;
    m.scale.set(w, d, 1);
    m.position.set(0, 0.004, z);
    m.receiveShadow = quality.shadows;
    parent.add(m);
    return m;
  };
  const windows = (lit: string[], dark: string, seed: number) => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 256;
    const g = c.getContext('2d')!;
    g.fillStyle = '#16132b';
    g.fillRect(0, 0, 128, 256);
    const r = mulberry32(seed);
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 4; x++) {
        g.fillStyle = r() < 0.45 ? lit[Math.floor(r() * lit.length)] : dark;
        g.fillRect(10 + x * 29, 10 + y * 30, 18, 20);
      }
    return canvasTex(c);
  };
  const tree = (parent: THREE.Object3D, x: number, z: number, crowns: THREE.Material[], r: () => number, trunk: THREE.Material, h = 2.4) => {
    put(parent, CYL, trunk, x, h / 2, z, 0.3, h, 0.3);
    for (let k = 0; k < 3; k++) {
      const c = put(parent, ICO, crowns[Math.floor(r() * crowns.length)], x + (r() - 0.5) * 0.9, h + 0.2 + r() * 0.9, z + (r() - 0.5) * 0.6);
      c.scale.setScalar(0.75 + r() * 0.5);
      c.rotation.set(r() * 3, r() * 3, 0);
    }
  };
  /** Things drifting down (petals, leaves). */
  const fallers = (parent: THREE.Object3D, n: number, cols: number[], size: [number, number], seed: number) => {
    const r = mulberry32(seed);
    const mesh = new THREE.InstancedMesh(own(new THREE.PlaneGeometry(size[0], size[1])), own(new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide })), n);
    const col = new THREE.Color();
    for (let i = 0; i < n; i++) mesh.setColorAt(i, col.setHex(cols[Math.floor(r() * cols.length)]));
    parent.add(mesh);
    const st = Array.from({ length: n }, () => ({ x: (r() - 0.5) * 16, y: r() * 5, z: -2.5 + r() * 3.5, s: 0.4 + r() * 0.6, a: r() * 6, w: 1 + r() * 2 }));
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const p = new THREE.Vector3();
    const one = new THREE.Vector3(1, 1, 1);
    return (dt: number, t: number, camX: number) => {
      st.forEach((l, i) => {
        l.y -= l.s * dt;
        l.x += Math.sin(t * l.w + l.a) * 0.6 * dt + 0.15 * dt;
        if (l.y < 0.02) {
          l.y = 4.5 + r() * 1.5;
          l.x = camX + (r() - 0.5) * 12;
        }
        q.setFromEuler(e.set(t * l.w + l.a, t * 1.3 + l.a, Math.sin(t * 2 + l.a)));
        m4.compose(p.set(l.x, l.y, l.z), q, one);
        mesh.setMatrixAt(i, m4);
      });
      mesh.instanceMatrix.needsUpdate = true;
    };
  };
  const groundScatter = (parent: THREE.Object3D, n: number, cols: number[], seed: number) => {
    const r = mulberry32(seed);
    const mesh = new THREE.InstancedMesh(own(new THREE.PlaneGeometry(0.16, 0.11)), own(new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide })), n);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const col = new THREE.Color();
    for (let i = 0; i < n; i++) {
      q.setFromEuler(e.set(-Math.PI / 2, 0, r() * Math.PI * 2));
      m4.compose(new THREE.Vector3((r() - 0.5) * 22, 0.012, -3 + r() * 6), q, new THREE.Vector3(1, 1, 1));
      mesh.setMatrixAt(i, m4);
      mesh.setColorAt(i, col.setHex(cols[Math.floor(r() * cols.length)]));
    }
    parent.add(mesh);
  };

  const groups = {} as Record<StageId, THREE.Group>;
  const builders = {} as Record<StageId, () => void>;
  const built = new Set<StageId>();
  const near = new Map<StageId, THREE.Object3D[]>();
  const updates: Partial<Record<StageId, (dt: number, t: number, camX: number) => void>> = {};
  for (const id of STAGE_IDS) {
    const g = new THREE.Group();
    g.visible = false;
    scene.add(g);
    groups[id] = g;
  }

  // ---------------------------------------------------------------- RIVAL ST. (night street)
  builders.street = () => {
    const G = groups.street;
    const r = mulberry32(11);
    const lineMat = basic(0xfacc15);
    for (let i = -6; i <= 6; i++) {
      const l = put(G, PLANE, lineMat, i * 2.6, 0.005, 2.2, 1.4, 0.12, 1);
      l.rotation.x = -Math.PI / 2;
    }
    put(G, BOX, std(0x2e2e40, { roughness: 0.9 }), 0, 0.09, -3.4, 60, 0.18, 3);
    const winTex = windows(['#fde68a', '#fbcfe8'], '#221d3d', 3);
    const bMat = std(0xffffff, { map: winTex, emissiveMap: winTex, emissive: 0xffffff, emissiveIntensity: 0.22, roughness: 0.9 });
    for (let i = -7; i <= 7; i++) {
      const h = 5 + r() * 7;
      put(G, BOX, bMat, i * 3.4 + r(), h / 2, -6.5 - r() * 1.5, 2.6 + r() * 1.6, h, 3);
    }
    // the big RivalArcade billboard over the street
    logo(G, 0, 4.4, -4.85, 4.4);
    glow(G, 0xf472b6, -2.6, 4.4, -4.8, 1.6);
    glow(G, 0x22d3ee, 2.6, 4.4, -4.8, 1.6);
    const signC = document.createElement('canvas');
    signC.width = 512;
    signC.height = 128;
    const sg = signC.getContext('2d')!;
    sg.font = '900 78px system-ui, sans-serif';
    sg.textAlign = 'center';
    sg.textBaseline = 'middle';
    sg.shadowColor = '#f472b6';
    sg.shadowBlur = 24;
    sg.fillStyle = '#fbcfe8';
    sg.fillText('RIVAL ST.', 256, 66);
    const sign = put(G, PLANE, own(new THREE.MeshBasicMaterial({ map: canvasTex(signC), transparent: true, fog: false })), -5.5, 3.2, -4.9, 2.4, 0.6, 1);
    sign.castShadow = false;
  };

  // ---------------------------------------------------------------- SAKURA DOJO
  builders.dojo = () => {
    const G = groups.dojo;
    const r = mulberry32(21);
    sky(G, [
      [0, '#1d1238'],
      [0.5, '#7a3b6e'],
      [0.8, '#f08a7a'],
      [1, '#ffd2a1'],
    ]);
    const moon = put(G, SPH, basic(0xfff6dd, { fog: false }), 4.5, 7.5, -15, 2.2, 2.2, 0.1);
    moon.castShadow = false;
    glow(G, 0xffe4b5, 4.5, 7.5, -14.9, 7);
    const mtn = std(0x2a2147, { flatShading: true, roughness: 1 });
    for (let i = 0; i < 6; i++) {
      const m = put(G, own(new THREE.ConeGeometry(1, 1, 5)), mtn, -16 + i * 6.5 + r() * 2, 2.5, -13 - r() * 2, 5 + r() * 3, 5 + r() * 3, 3);
      m.castShadow = false;
    }
    floorDecal(G, planks('#7a5232', '#4a2f1b'), [6, 3], 30, 8);
    // temple
    const red = std(0xb3261e);
    const dark = std(0x231a1a);
    const wall = std(0xf1e7d2);
    put(G, BOX, std(0x6b6b6b, { roughness: 1 }), 0, 0.3, -9.5, 10, 0.6, 4);
    put(G, BOX, wall, 0, 2.2, -9.5, 8, 3.2, 3);
    for (const x of [-3.6, -1.2, 1.2, 3.6]) put(G, CYL, red, x, 2.2, -7.9, 0.28, 3.2, 0.28);
    const roof = (y: number, w: number) => {
      const m = put(G, own(new THREE.CylinderGeometry(0.6, 1, 1, 4, 1)), dark, 0, y, -9.5, w, 1.1, w * 0.45);
      m.rotation.y = Math.PI / 4;
      m.scale.set(w * 0.75, 1.1, w * 0.36);
    };
    roof(4.3, 12);
    put(G, BOX, wall, 0, 5.4, -9.5, 5, 1.4, 2.2);
    roof(6.5, 8);
    // big RivalArcade plaque on the temple
    logo(G, 0, 2.6, -7.95, 3.6);
    // torii gate
    const vermilion = std(0xd7261e, { roughness: 0.6 });
    for (const x of [-3.4, 3.4]) put(G, CYL, vermilion, x, 2.1, -4.4, 0.32, 4.2, 0.32);
    put(G, BOX, vermilion, 0, 3.7, -4.4, 7.6, 0.22, 0.3);
    const kasagi = put(G, BOX, dark, 0, 4.25, -4.4, 8.6, 0.32, 0.45);
    kasagi.rotation.z = 0;
    put(G, BOX, vermilion, 0, 4.0, -4.4, 0.25, 0.5, 0.25);
    // the hanging plaque on the torii carries the logo too
    logo(G, 0, 4.85, -4.25, 1.8);
    // stone lanterns + paper lanterns
    const stone = std(0x8d8a85, { roughness: 1 });
    const paper = std(0xff6b3d, { emissive: 0xff5a2a, emissiveIntensity: 1.2, roughness: 0.5 });
    for (const x of [-6.2, 6.2]) {
      put(G, CYL, stone, x, 0.35, -3.6, 0.6, 0.7, 0.6);
      put(G, CYL, stone, x, 0.95, -3.6, 0.22, 0.6, 0.22);
      put(G, BOX, std(0xffd27a, { emissive: 0xffb84d, emissiveIntensity: 1.4 }), x, 1.45, -3.6, 0.5, 0.45, 0.5);
      const cap = put(G, own(new THREE.ConeGeometry(0.6, 0.45, 4)), stone, x, 1.9, -3.6);
      cap.rotation.y = Math.PI / 4;
    }
    for (let i = 0; i < 9; i++) {
      const u = i / 8;
      const l = put(G, SPH, paper, -7 + u * 14, 3.3 - Math.sin(u * Math.PI) * 0.6, -3.0, 0.32, 0.42, 0.32);
      l.castShadow = false;
    }
    // "闘" (fight) banner
    const kanji = document.createElement('canvas');
    kanji.width = 128;
    kanji.height = 320;
    const kg = kanji.getContext('2d')!;
    kg.fillStyle = '#f5ecd7';
    kg.fillRect(0, 0, 128, 320);
    kg.fillStyle = '#b3261e';
    kg.font = '900 110px serif';
    kg.textAlign = 'center';
    kg.textBaseline = 'middle';
    kg.fillText('闘', 64, 110);
    kg.font = '900 40px serif';
    kg.fillText('魂', 64, 240);
    for (const x of [-5, 5]) put(G, PLANE, own(new THREE.MeshStandardMaterial({ map: canvasTex(kanji), side: THREE.DoubleSide })), x, 2.6, -4.3, 0.9, 2.2, 1);
    // cherry trees + petals
    const pinks = [0xf9a8d4, 0xfbcfe8, 0xf472b6, 0xffe4ef].map((c) => std(c, { flatShading: true }));
    const trunk = std(0x3b2418);
    for (const x of [-9, -7.4, 7.6, 9.3, -11.5, 11.6]) tree(G, x, -5.4 - r() * 1.5, pinks, r, trunk, 2.6);
    updates.dojo = fallers(G, quality.tier === 'low' ? 30 : 70, [0xf9a8d4, 0xfbcfe8, 0xffffff], [0.09, 0.07], 31);
    groundScatter(G, 90, [0xf9a8d4, 0xfbcfe8], 33);
  };

  // ---------------------------------------------------------------- NEON ARCADE
  builders.arcade = () => {
    const G = groups.arcade;
    const r = mulberry32(41);
    const checker = document.createElement('canvas');
    checker.width = checker.height = 64;
    const cg = checker.getContext('2d')!;
    cg.fillStyle = '#140a24';
    cg.fillRect(0, 0, 64, 64);
    cg.fillStyle = '#2a1145';
    cg.fillRect(0, 0, 32, 32);
    cg.fillRect(32, 32, 32, 32);
    const ct = canvasTex(checker);
    ct.wrapS = ct.wrapT = THREE.RepeatWrapping;
    ct.magFilter = THREE.NearestFilter;
    floorDecal(G, ct, [30, 8], 30, 8);
    const wallMat = std(0x120a1f, { roughness: 0.9 });
    put(G, BOX, wallMat, 0, 4, -7, 40, 8, 0.4);
    // neon tubes on the wall
    const tube = (color: number, x: number, y: number, w: number, h: number) => put(G, BOX, own(new THREE.MeshBasicMaterial({ color })), x, y, -6.75, w, h, 0.06);
    for (const [c, y] of [
      [0xec4899, 6.3],
      [0x06b6d4, 6.0],
    ] as const)
      tube(c, 0, y, 30, 0.07);
    for (const x of [-9, -4.5, 4.5, 9]) tube(x < 0 ? 0xec4899 : 0x06b6d4, x, 4.6, 0.07, 2.6);
    // giant neon logo
    logo(G, 0, 4.6, -6.7, 6);
    glow(G, 0x8a6a1c, 0, 4.6, -6.6, 4.5);
    // "INSERT COIN" + "HI-SCORE" signs
    const textSign = (txt: string, color: string, x: number, y: number, w: number) => {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 96;
      const g = c.getContext('2d')!;
      g.font = '900 64px "Courier New", monospace';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.shadowColor = color;
      g.shadowBlur = 22;
      g.fillStyle = color;
      g.fillText(txt, 256, 50);
      const m = put(G, PLANE, own(new THREE.MeshBasicMaterial({ map: canvasTex(c), transparent: true, fog: false })), x, y, -6.7, w, w * 0.19, 1);
      m.castShadow = false;
      return m;
    };
    const coin = textSign('INSERT COIN', '#fde047', -8.5, 2.9, 3.6);
    textSign('HI-SCORE', '#22d3ee', 8.5, 2.9, 3.2);
    // cabinets with pixel-art screens
    const screens: THREE.MeshBasicMaterial[] = [];
    const cabMat = std(0x1c1030, { roughness: 0.5, metalness: 0.3 });
    for (let x = -11; x <= 11; x += 1.25) {
      if (Math.abs(x) < 3.4) continue;
      const z = -5.2;
      put(G, BOX, cabMat, x, 1.0, z, 0.95, 2.0, 0.9);
      const sc = document.createElement('canvas');
      sc.width = sc.height = 32;
      const sg = sc.getContext('2d')!;
      sg.fillStyle = '#000';
      sg.fillRect(0, 0, 32, 32);
      const pal = ['#f43f5e', '#22d3ee', '#a3e635', '#fde047', '#c084fc', '#fb923c'];
      for (let i = 0; i < 40; i++) {
        sg.fillStyle = pal[Math.floor(r() * pal.length)];
        sg.fillRect(Math.floor(r() * 8) * 4, Math.floor(r() * 8) * 4, 4, 4);
      }
      const tex = canvasTex(sc);
      tex.magFilter = THREE.NearestFilter;
      const sm = own(new THREE.MeshBasicMaterial({ map: tex, fog: false }));
      screens.push(sm);
      const s = put(G, PLANE, sm, x, 1.35, z + 0.46, 0.7, 0.55, 1);
      s.castShadow = false;
      const marquee = put(G, BOX, own(new THREE.MeshBasicMaterial({ color: [0xec4899, 0x06b6d4, 0xfde047][Math.floor(r() * 3)] })), x, 2.05, z + 0.3, 0.9, 0.18, 0.3);
      marquee.castShadow = false;
      const panel = put(G, BOX, std(0x2b1747), x, 0.9, z + 0.55, 0.9, 0.12, 0.4);
      panel.rotation.x = -0.4;
    }
    updates.arcade = (dt, t) => {
      screens.forEach((m, i) => m.color.setScalar(0.75 + Math.abs(Math.sin(t * 3 + i * 1.7)) * 0.35));
      coin.visible = Math.floor(t * 2) % 2 === 0;
    };
  };

  // ---------------------------------------------------------------- SKYLINE ROOF
  builders.rooftop = () => {
    const G = groups.rooftop;
    const r = mulberry32(51);
    sky(G, [
      [0, '#020617'],
      [0.6, '#0b1b4a'],
      [1, '#25407a'],
    ], -40, 160, 50, 14);
    // stars
    const stars = new THREE.BufferGeometry();
    const sp: number[] = [];
    for (let i = 0; i < 260; i++) sp.push((r() - 0.5) * 140, 8 + r() * 24, -38);
    stars.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    G.add(new THREE.Points(own(stars), own(new THREE.PointsMaterial({ color: 0xffffff, size: 0.12, fog: false }))));
    // concrete roof + helipad
    const pad = document.createElement('canvas');
    pad.width = pad.height = 256;
    const pg = pad.getContext('2d')!;
    pg.fillStyle = '#4a4f5c';
    pg.fillRect(0, 0, 256, 256);
    pg.strokeStyle = '#facc15';
    pg.lineWidth = 10;
    pg.beginPath();
    pg.arc(128, 128, 100, 0, Math.PI * 2);
    pg.stroke();
    pg.fillStyle = '#facc15';
    pg.font = '900 150px system-ui';
    pg.textAlign = 'center';
    pg.textBaseline = 'middle';
    pg.fillText('H', 128, 136);
    const padM = put(G, PLANE, own(new THREE.MeshStandardMaterial({ map: canvasTex(pad), transparent: true, roughness: 0.9 })), 0, 0.006, 0.2, 5.5, 5.5, 1);
    padM.rotation.x = -Math.PI / 2;
    padM.castShadow = false;
    // railing at the roof edge
    const rail = std(0x9ca3af, { metalness: 0.6, roughness: 0.4 });
    put(G, BOX, rail, 0, 1.0, -3.2, 30, 0.07, 0.07);
    put(G, BOX, rail, 0, 0.55, -3.2, 30, 0.05, 0.05);
    for (let x = -14; x <= 14; x += 1.4) put(G, BOX, rail, x, 0.5, -3.2, 0.06, 1.0, 0.06);
    // skyline
    const lit = windows(['#fde68a', '#bae6fd', '#fef3c7'], '#0f1430', 7);
    lit.wrapS = lit.wrapT = THREE.RepeatWrapping;
    const bMat = std(0xffffff, { map: lit, emissiveMap: lit, emissive: 0xffffff, emissiveIntensity: 0.55, roughness: 0.9 });
    const beacons: THREE.Mesh[] = [];
    const beaconMat = own(new THREE.MeshBasicMaterial({ color: 0xff2020 }));
    for (let i = 0; i < 26; i++) {
      const h = 6 + r() * 16;
      const x = -36 + i * 2.9 + r();
      const z = -14 - r() * 14;
      put(G, BOX, bMat, x, h / 2 - 3, z, 2 + r() * 1.6, h, 2.4).castShadow = false;
      if (r() < 0.35) beacons.push(put(G, SPH, beaconMat, x, h - 2.9, z, 0.25, 0.25, 0.25));
    }
    // water tower + AC units
    const wood = std(0x6b4a2f);
    put(G, CYL, wood, -6.8, 3.4, -5.6, 1.8, 1.8, 1.8);
    const cone = put(G, own(new THREE.ConeGeometry(1, 0.8, 14)), std(0x3f3f46), -6.8, 4.7, -5.6);
    cone.scale.set(1.0, 1, 1.0);
    for (const [dx, dz] of [
      [-0.6, -0.6],
      [0.6, -0.6],
      [-0.6, 0.6],
      [0.6, 0.6],
    ])
      put(G, CYL, std(0x52525b), -6.8 + dx, 1.25, -5.6 + dz, 0.1, 2.5, 0.1);
    for (const x of [5.2, 6.6]) put(G, BOX, std(0x9ca3af, { metalness: 0.5 }), x, 0.45, -4.6, 1.2, 0.9, 1);
    // lit RivalArcade billboard on the roof
    for (const x of [1.8, 6.2]) put(G, CYL, rail, x, 2, -5.2, 0.12, 4, 0.12);
    put(G, BOX, std(0x1f2937), 4, 3.6, -5.25, 4.8, 2.1, 0.12);
    logo(G, 4, 3.6, -5.15, 4.5);
    glow(G, 0xfff1b8, 4, 4.8, -5.0, 3);
    updates.rooftop = (dt, t) => beacons.forEach((b, i) => (b.visible = Math.sin(t * 2.5 + i) > 0.2));
  };

  // ---------------------------------------------------------------- SUNSET PIER
  builders.beach = () => {
    const G = groups.beach;
    const r = mulberry32(61);
    sky(G, [
      [0, '#3d1f4a'],
      [0.5, '#c2416a'],
      [0.8, '#f7934c'],
      [1, '#ffe0a3'],
    ], -60, 200, 40, 12);
    glow(G, 0xffb35c, -2, 2.0, -55, 22);
    const sunDisc = put(G, SPH, basic(0xffd27a, { fog: false }), -2, 2.2, -58, 6, 6, 0.1);
    sunDisc.castShadow = false;
    // ocean
    const sea = new THREE.Mesh(PLANE, std(0x1e4e79, { roughness: 0.15, metalness: 0.4, emissive: 0x2a1840, emissiveIntensity: 0.4 }));
    sea.rotation.x = -Math.PI / 2;
    sea.scale.set(300, 80, 1);
    sea.position.set(0, -0.3, -46);
    G.add(sea);
    const glints: THREE.Sprite[] = [];
    for (let i = 0; i < 18; i++) glints.push(glow(G, 0xffd29a, -2 + (r() - 0.5) * 8, -0.25, -20 - r() * 30, 0.6 + r()));
    // sand and the boardwalk you fight on
    const sand = put(G, PLANE, std(0xd9b27c, { roughness: 1 }), 0, -0.02, -7, 300, 10, 1);
    sand.rotation.x = -Math.PI / 2;
    sand.castShadow = false;
    floorDecal(G, planks('#a8794c', '#6b4a2f', 10), [8, 2], 30, 7);
    // pier posts out to sea
    const post = std(0x4a3426);
    for (let z = -6; z > -30; z -= 2.2) for (const x of [6, 8]) put(G, CYL, post, x, 0.2, z, 0.25, 1.6, 0.25);
    put(G, BOX, std(0x8a6a48), 7, 0.95, -18, 2.6, 0.12, 24);
    // palms
    const trunk = std(0x7c5a36);
    const leaf = std(0x3f7d2a, { flatShading: true, side: THREE.DoubleSide });
    const palm = (x: number, z: number) => {
      const t = put(G, CYL, trunk, x, 1.7, z, 0.24, 3.4, 0.24);
      t.rotation.z = (r() - 0.5) * 0.25;
      for (let k = 0; k < 7; k++) {
        const l = put(G, own(new THREE.ConeGeometry(0.35, 2.0, 3)), leaf, x, 3.4, z);
        l.rotation.set(Math.PI / 2 - 0.55, (k / 7) * Math.PI * 2, 0, 'YXZ');
        l.translateY(0.9);
      }
    };
    for (const x of [-10, -6.5, 9.8, 12]) palm(x, -4.2 - r() * 2);
    // lifeguard tower flying the RivalArcade banner
    const white = std(0xf5f5f4);
    const redT = std(0xdc2626);
    for (const [dx, dz] of [
      [-0.7, -0.6],
      [0.7, -0.6],
      [-0.7, 0.6],
      [0.7, 0.6],
    ])
      put(G, CYL, white, -3.6 + dx, 1.1, -5.6 + dz, 0.1, 2.2, 0.1);
    put(G, BOX, redT, -3.6, 2.6, -5.6, 2, 1.2, 1.6);
    const roofT = put(G, own(new THREE.ConeGeometry(1.5, 0.7, 4)), white, -3.6, 3.55, -5.6);
    roofT.rotation.y = Math.PI / 4;
    logo(G, -3.6, 2.6, -4.78, 1.9);
    // big beach banner
    for (const x of [1.4, 6.6]) put(G, CYL, post, x, 1.6, -5.4, 0.1, 3.2, 0.1);
    logo(G, 4, 2.6, -5.35, 4.8);
    // umbrellas + surfboards
    const umb = (x: number, z: number, c: number) => {
      put(G, CYL, white, x, 0.9, z, 0.05, 1.8, 0.05);
      put(G, own(new THREE.ConeGeometry(1.0, 0.45, 10)), std(c), x, 1.85, z);
    };
    umb(-7.5, -3.6, 0xf43f5e);
    umb(8.5, -3.4, 0x22d3ee);
    for (const [x, c] of [
      [-1.2, 0xfacc15],
      [-0.6, 0x38bdf8],
    ] as const) {
      const b = put(G, SPH, std(c), x, 1.0, -4.4, 0.42, 2.0, 0.12);
      b.rotation.z = 0.12;
    }
    updates.beach = (dt, t) => glints.forEach((g, i) => ((g.material as THREE.SpriteMaterial).opacity = 0.3 + 0.7 * Math.max(0, Math.sin(t * 2.2 + i * 1.9))));
  };

  // ---------------------------------------------------------------- HARVEST FEST (Thanksgiving tiebreaker)
  const turkeyNecks: THREE.Group[] = [];
  builders.harvest = () => {
    const G = groups.harvest;
    const hr = mulberry32(1125);
    sky(G, [
      [0, '#2a1240'],
      [0.45, '#9d2f4a'],
      [0.75, '#f0782f'],
      [1, '#ffc46b'],
    ], -16, 80, 22, 9);
    glow(G, 0xffb35c, -3.5, 2.6, -15, 9);
    const hillMat = std(0x4a2a2e, { flatShading: true, roughness: 1 });
    for (let i = 0; i < 7; i++) {
      const h = put(G, SPH, hillMat, -18 + i * 6 + hr() * 2, 0, -12 - hr() * 2, 10 + hr() * 8, 3.2 + hr() * 3.2, 4);
      h.castShadow = false;
    }
    // red barn
    const barn = new THREE.Group();
    put(barn, BOX, std(0xa1272b), 0, 1.4, 0, 4, 2.8, 3);
    const roof = put(barn, own(new THREE.CylinderGeometry(0.01, 2.6, 1.6, 4, 1)), std(0x3f2a24), 0, 3.6, 0);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1.1, 1, 0.82);
    put(barn, BOX, std(0xf5efe6), 0, 0.9, 1.52, 1.4, 1.8, 0.05);
    put(barn, BOX, std(0x2b1810), 0, 2.5, 1.52, 0.8, 0.7, 0.05);
    barn.position.set(6.5, 0, -8.5);
    barn.rotation.y = -0.25;
    G.add(barn);
    const crowns = [0xea580c, 0xdc2626, 0xf59e0b, 0xb45309, 0xfacc15].map((c) => std(c, { flatShading: true }));
    const trunkMat = std(0x5b3a24);
    for (let x = -11; x <= 11; x += 2.2 + hr() * 1.4) if (Math.abs(x - 6.5) >= 2.5) tree(G, x, -5.6 - hr() * 2.5, crowns, hr, trunkMat);
    const hayMat = std(0xd9a441, { roughness: 1 });
    const pumpMat = std(0xf97316, { roughness: 0.6 });
    const stemMat = std(0x4d7c0f);
    const pumpkin = (x: number, y: number, z: number, sc: number) => {
      put(G, SPH, pumpMat, x, y + 0.2 * sc, z, 0.56 * sc, 0.42 * sc, 0.56 * sc);
      put(G, CYL, stemMat, x, y + 0.42 * sc, z, 0.07 * sc, 0.12 * sc, 0.07 * sc);
    };
    const bale = (x: number, z: number) => {
      const b = put(G, CYL, hayMat, x, 0.42, z, 0.84, 0.9, 0.84);
      b.rotation.z = Math.PI / 2;
    };
    const stalkMat = std(0xc8a25a, { flatShading: true });
    for (let x = -9; x <= 9; x += 2.6) {
      const z = -2.7 - hr() * 0.4;
      if (hr() < 0.5) {
        bale(x, z);
        pumpkin(x + 0.1, 0.84, z, 0.8 + hr() * 0.4);
        pumpkin(x + 0.7, 0, z + 0.4, 1 + hr() * 0.3);
      } else {
        for (let k = 0; k < 5; k++) {
          const st = put(G, own(new THREE.ConeGeometry(0.06, 2.2, 5)), stalkMat, x + (hr() - 0.5) * 0.5, 1.1, z + (hr() - 0.5) * 0.3);
          st.rotation.z = (hr() - 0.5) * 0.15;
        }
        pumpkin(x + 0.6, 0, z + 0.3, 1.2);
      }
    }
    const turkey = (x: number, z: number, flip: number) => {
      const tg = new THREE.Group();
      put(tg, SPH, std(0x6b3f22), 0, 0.32, 0, 0.56, 0.53, 0.5);
      const cols = [0xb91c1c, 0xea580c, 0xf59e0b, 0x7c2d12, 0xfacc15, 0xb91c1c, 0xea580c];
      cols.forEach((c, i) => {
        const a = Math.PI * (0.12 + (i / (cols.length - 1)) * 0.76);
        const f = put(tg, SPH, std(c), Math.cos(a) * 0.36, 0.34 + Math.sin(a) * 0.36, -0.18, 0.22, 0.6, 0.07);
        f.rotation.z = a - Math.PI / 2;
      });
      const neck = new THREE.Group();
      neck.position.set(0, 0.45, 0.2);
      put(neck, SPH, std(0x8b5a3c), 0, 0.12, 0.05, 0.22, 0.22, 0.22);
      put(neck, own(new THREE.ConeGeometry(0.035, 0.1, 6)), std(0xf59e0b), 0, 0.11, 0.16).rotation.x = Math.PI / 2;
      put(neck, SPH, std(0xdc2626), 0.02, 0.03, 0.13, 0.06, 0.12, 0.06);
      put(neck, SPH, std(0x111111), 0.05, 0.16, 0.13, 0.036, 0.036, 0.036);
      put(neck, SPH, std(0x111111), -0.05, 0.16, 0.13, 0.036, 0.036, 0.036);
      tg.add(neck);
      tg.position.set(x, 0.84, z);
      tg.rotation.y = flip * 0.5;
      G.add(tg);
      turkeyNecks.push(neck);
    };
    bale(-3.4, -2.4);
    bale(3.6, -2.4);
    turkey(-3.4, -2.4, 1);
    turkey(3.6, -2.4, -1);
    const poleMat = std(0x3f2a24);
    for (const x of [-7.5, 7.5]) put(G, CYL, poleMat, x, 2, -2.2, 0.1, 4, 0.1);
    const bulbs = [0xffd27a, 0xff9f43, 0xfff1c1, 0xff6b3d].map((c) => basic(c));
    for (let i = 0; i <= 40; i++) {
      const u = i / 40;
      put(G, SPH, bulbs[i % bulbs.length], -7.5 + u * 15, 3.9 - Math.sin(u * Math.PI) * 0.8 - Math.sin(u * Math.PI * 3) * 0.12, -2.2, 0.12, 0.12, 0.12).castShadow = false;
    }
    // banner: HAPPY THANKSGIVING · TIEBREAKER, with the RivalArcade logo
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
    put(G, PLANE, own(new THREE.MeshBasicMaterial({ map: canvasTex(banC), fog: false })), 0, 4.75, -4.6, 4.6, 1.15, 1).castShadow = false;
    logo(G, 0, 3.6, -4.58, 2.6);
    for (const sx of [-2.35, 2.35]) put(G, CYL, poleMat, sx, 2.6, -4.62, 0.08, 5.2, 0.08);
    const fall = fallers(G, quality.tier === 'low' ? 30 : 60, [0xea580c, 0xdc2626, 0xf59e0b, 0xb45309, 0xfacc15], [0.16, 0.11], 77);
    groundScatter(G, 160, [0xea580c, 0xdc2626, 0xf59e0b, 0xb45309, 0xfacc15], 78);
    updates.harvest = (dt, t, camX) => {
      fall(dt, t, camX);
      turkeyNecks.forEach((n, i) => (n.rotation.x = Math.max(0, Math.sin(t * (i ? 2.2 : 3.1) + i)) * 0.6));
    };
  };

  let current: StageId = 'street';
  return {
    look: (id: StageId) => LOOKS[id],
    get current() {
      return current;
    },
    /**
     * Props close to the fight (could stand between a 360° camera and the fighters) — the game
     * hides the ones on the camera's side. Big backdrops (skies, sea, far hills) are left out.
     */
    nearProps(id: StageId) {
      const cached = near.get(id);
      if (cached) return cached;
      const list = groups[id].children.filter((o) => {
        const d = Math.hypot(o.position.x, o.position.z);
        const big = o.scale.x > 30 || o.scale.y > 20;
        return d < 9.5 && !big && !(o instanceof THREE.Points) && !(o instanceof THREE.InstancedMesh);
      });
      near.set(id, list);
      return list;
    },
        /** Build a stage the first time it's needed (keeps loading fast). */
    ensure(id: StageId) {
      if (built.has(id)) return;
      built.add(id);
      builders[id]();
    },
    set(id: StageId) {
      if (!built.has(id)) {
        built.add(id);
        builders[id]();
      }
      current = id;
      for (const k of STAGE_IDS) groups[k].visible = k === id;
    },
    update(dt: number, t: number, camX: number) {
      updates[current]?.(dt, t, camX);
    },
  };
}
export type Stages = ReturnType<typeof buildStages>;
