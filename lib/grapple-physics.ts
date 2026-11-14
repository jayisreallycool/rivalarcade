/**
 * Canopy Swing — swing physics in the vertical plane of travel (`f` = metres forward, `y` = up).
 * Pure and deterministic, so the course generator can prove every section is reachable and tests
 * can check the physics.
 *
 * Controls (one touch), like a real grappling gun: PRESS fires the hook in a FIXED direction —
 * up and forward at AIM_ANGLE. It flies out at HOOK_SPEED and bites the first hanging vine it
 * crosses (anywhere between the vine's tip and the canopy), out to the stage's range. Fire too
 * early and it falls short: it reels back and you can't fire again until it's home (and you've
 * lifted your finger). Keep holding to swing; RELEASE to let go with your exact velocity. Where
 * the hook bites matters: high on the vine = long rope and a deep swing, near the tip = short and
 * snappy. The skill is when you fire and, above all, when you let go.
 *
 * Physics: a rigid-length rope constraint (slack when you're closer than its length), real
 * gravity, a little air drag, and a pendulum you build up by "pumping" at the bottom of each arc,
 * plus a gentle winch that shortens a long grab (shorter rope → faster swing, angular momentum
 * is kept). Release on the up-swing for the longest flights. Points are never teleported to.
 *
 * Momentum game: letting go on the up-swing in the LAUNCH window (rope ~25°–65° forward of the
 * pivot, moving up) fires you off the vine with extra speed — the closer to the sweet spot, the
 * bigger the launch. Chaining fast catches builds FLOW (0–5), and each flow level makes launches
 * stronger, so a skilled run gets faster and flies over more vines. Stall and flow is lost.
 */

export const G = 13;
/** Lighter gravity in free flight: long, floaty air time between vines. */
export const G_AIR = 8.5;
/** Gentle forward glide in the air (m/s²) while you're slower than GLIDE_SPEED: the run always flows right. */
export const GLIDE = 2.2;
export const GLIDE_SPEED = 9;
/** Soft ceiling: above this height flights are pulled back down harder (stay near the vines). */
export const CEILING = 16;
/** Most upward speed a launch can leave you with (m/s). */
export const LAUNCH_MAX_VY = 8.5;
/** Pumping backwards is weaker: the swing naturally builds forward. */
export const BACK_PUMP = 0.35;
/** The backswing loses this share of its speed per second: the swing keeps flowing forward. */
export const BACK_DRAG = 0.55;
/** Glide (m/s²) that turns a backwards flight forward again. */
export const BACK_GLIDE = 7;
export const WATER_Y = 0;
export const MAX_SPEED = 26;
/** Air drag per second (fraction of speed). */
export const DRAG = 0.018;
/** The winch pulls a long rope in to this length. */
export const ROPE = 2.8;
export const REEL_SPEED = 2.6;
export const MIN_ROPE = 1.4;
/** Pumping: tangential push near the bottom of the arc (m/s²), up to this swing size (rad). */
export const PUMP = 11;
export const PUMP_MAX_AMP = 1.45;
/** A bounce pad sends you back up at this speed. */
export const PAD_BOUNCE = 13;
/** Game clock speed-up (a fast-paced game; geometry and reachability are unchanged by it). */
export const PACE = 1.3;
/** The fire wall shows up this far behind the pod you're on and reaches it in FIRE_APPROACH s. */
export const FIRE_START = 5.5;
export const FIRE_APPROACH = 1.5;

export interface Stage {
  name: 'SLOW' | 'MIDDLE' | 'FINAL' | 'CRAZY';
  from: number;
  /** You can grab a point within this distance. */
  reach: number;
  speed: number;
  gap: [number, number];
  dy: number;
  bob: number;
  /** Chance of a bramble obstacle in a gap, and of a bounce pad on the water. */
  bramble: number;
  pad: number;
  /** Real seconds on one pod (since your last catch) before the fire wall comes for you. */
  fire: number;
  /** The hook bites if it passes this close to a vine tip (m). */
  catchR: number;
  color: string;
}

export const STAGES: Stage[] = [
  { name: 'SLOW', from: 0, reach: 6.6, speed: 1, gap: [2.7, 3.4], dy: 1.8, bob: 0, bramble: 0, pad: 0.12, fire: 3.0, catchR: 1.1, color: '#4ade80' },
  { name: 'MIDDLE', from: 20, reach: 6.3, speed: 1.05, gap: [3.0, 3.9], dy: 2.3, bob: 0.25, bramble: 0, pad: 0.09, fire: 2.7, catchR: 0.85, color: '#facc15' },
  { name: 'FINAL', from: 50, reach: 5.9, speed: 1.12, gap: [3.5, 4.6], dy: 2.8, bob: 0.6, bramble: 0, pad: 0.05, fire: 2.2, catchR: 0.75, color: '#fb923c' },
  { name: 'CRAZY', from: 90, reach: 5.6, speed: 1.2, gap: [4.0, 5.3], dy: 3.1, bob: 0.9, bramble: 0, pad: 0.03, fire: 1.8, catchR: 0.68, color: '#f43f5e' },
];

/**
 * The fire wall: dawdle on a pod (or between catches) longer than the stage allows and a wall of
 * fire sweeps in from the left. Catch a new pod before it reaches you and it dies back.
 */
export interface Fire {
  /** Real seconds since your last catch. */
  heat: number;
  /** Front of the wall (`f`), or null when there's no fire. */
  front: number | null;
}
export const newFire = (): Fire => ({ heat: 0, front: null });
/** Advance the fire by `realDt` seconds; returns true if it reached you. */
export function fireStep(fire: Fire, realDt: number, s: Stage, podF: number, bodyF: number, hanging = true) {
  // the fire builds while you hang around on a vine — never while you're flying
  if (hanging || fire.front !== null) fire.heat += realDt;
  if (fire.front === null && fire.heat > s.fire) fire.front = podF - FIRE_START;
  if (fire.front === null) return false;
  fire.front += (FIRE_START / FIRE_APPROACH) * realDt;
  return fire.front >= bodyF - 0.3;
}
/** You caught a new pod: the fire dies back. Returns true if you escaped a live wall. */
export function fireEscape(fire: Fire) {
  const was = fire.front !== null;
  fire.heat = 0;
  fire.front = null;
  return was;
}

/** The first few vines are a gentle warm-up: close together and at similar heights. */
export const WARMUP = 6;

export function stageAt(i: number): Stage {
  if (i < WARMUP) return { ...STAGES[0], gap: [2.4, 2.9], dy: 1.0 };
  let s = STAGES[0];
  for (const st of STAGES) if (i >= st.from) s = st;
  if (s.name !== 'CRAZY') return s;
  const k = Math.min(1, (i - s.from) / 80);
  return { ...s, reach: s.reach - 0.3 * k, speed: s.speed + 0.12 * k, gap: [s.gap[0] + 0.4 * k, s.gap[1] + 0.7 * k], bob: s.bob + 0.3 * k, fire: s.fire - 0.3 * k, catchR: s.catchR - 0.08 * k };
}

export interface Bramble {
  f: number;
  y: number;
  r: number;
}
export interface Anchor {
  f: number;
  y0: number;
  bob: number;
  bobSpeed: number;
  phase: number;
  /** Optional bramble floating in the gap after this point. */
  bramble?: Bramble | null;
  /** Optional bounce pad on the water in the gap after this point (centre f, half-width). */
  pad?: { f: number; w: number } | null;
  /** Collectible berries along a proven flight line into the next point. */
  berries?: { f: number; y: number }[];
}

export const anchorPos = (a: Anchor, t: number) => ({ f: a.f, y: a.y0 + a.bob * Math.sin(a.bobSpeed * t + a.phase) });

export interface Body {
  f: number;
  y: number;
  vf: number;
  vy: number;
}
export interface Rope {
  anchor: number;
  L: number;
  t: number;
  /** The hook bit the vine this far above its tip (m): that's the pivot. */
  up: number;
}

/** Where the vine canopy starts: vines hang from here down to their tips. */
export const VINE_TOP = 16.6;
/** The pivot of a rope: the point on the vine where the hook bit. */
export const pivotOf = (anchors: Anchor[], r: Rope, t: number) => {
  const A = anchorPos(anchors[r.anchor], t);
  return { f: A.f, y: A.y + r.up };
};

export const ropeAngle = (b: Body, A: { f: number; y: number }) => Math.atan2(b.f - A.f, A.y - b.y);

/**
 * One physics step: gravity and drag; with a rope, the length constraint (outward speed removed,
 * swing speed kept), the winch (angular momentum kept, so it speeds you up) and the pump.
 */
export function step(b: Body, rope: Rope | null, A: { f: number; y: number } | null, dt: number) {
  const flying = !rope || !A || Math.hypot(b.f - A.f, b.y - A.y) < rope.L - 0.05;
  b.vy -= (flying ? (b.y > CEILING ? G_AIR + 14 * Math.min(1, (b.y - CEILING) / 3) : G_AIR) : G) * dt;
  if (flying && b.vf < GLIDE_SPEED) b.vf += (b.vf < 0 ? BACK_GLIDE : GLIDE) * dt;
  const drag = 1 - DRAG * dt;
  b.vf *= drag;
  b.vy *= drag;
  b.f += b.vf * dt;
  b.y += b.vy * dt;
  if (!rope || !A) return capSpeed(b);
  rope.t += dt;
  const Lold = rope.L;
  if (rope.L > ROPE) rope.L = Math.max(ROPE, rope.L - REEL_SPEED * dt);
  else if (rope.L < ROPE) rope.L = Math.min(ROPE, rope.L + REEL_SPEED * dt); // short grab: let rope out
  let df = b.f - A.f;
  let dy = b.y - A.y;
  const d = Math.hypot(df, dy) || 1e-6;
  if (d <= rope.L) return capSpeed(b); // slack rope: free flight inside the circle
  df /= d;
  dy /= d;
  b.f = A.f + df * rope.L;
  b.y = A.y + dy * rope.L;
  const radial = b.vf * df + b.vy * dy;
  if (radial > 0) {
    b.vf -= radial * df;
    b.vy -= radial * dy;
  }
  const tf = -dy; // tangent (forward when the rope angle increases)
  const ty = df;
  let s = b.vf * tf + b.vy * ty;
  if (Lold > rope.L) s *= Lold / rope.L; // winch: angular momentum is conserved
  if (s < 0) s *= 1 - BACK_DRAG * dt; // the backswing fades: you flow forward
  // pump near the bottom of the arc, in the direction you're moving, until the swing is big
  const theta = Math.atan2(df, -dy);
  const energyAmp = Math.acos(Math.max(-1, Math.min(1, Math.cos(theta) - (s * s) / (2 * G * rope.L))));
  if (Math.abs(theta) < 0.6 && energyAmp < PUMP_MAX_AMP) s += Math.sign(s || 1) * PUMP * (s >= 0 ? 1 : BACK_PUMP) * dt * Math.cos(theta);
  b.vf = s * tf;
  b.vy = s * ty;
  return capSpeed(b);
}

function capSpeed(b: Body) {
  const sp = Math.hypot(b.vf, b.vy);
  if (sp > MAX_SPEED) {
    b.vf *= MAX_SPEED / sp;
    b.vy *= MAX_SPEED / sp;
  }
}

/** Does the segment p→q pass through the bramble? */
export function blocked(p: { f: number; y: number }, q: { f: number; y: number }, br: Bramble | null | undefined) {
  if (!br) return false;
  const vx = q.f - p.f;
  const vy = q.y - p.y;
  const len2 = vx * vx + vy * vy || 1e-9;
  const u = Math.max(0, Math.min(1, ((br.f - p.f) * vx + (br.y - p.y) * vy) / len2));
  return Math.hypot(p.f + vx * u - br.f, p.y + vy * u - br.y) < br.r;
}

// ------------------------------------------------------------------ the hook gun

/** The gun always fires this far above horizontal, forward (rad). */
export const AIM_ANGLE = (64 * Math.PI) / 180;
export const AIM = { f: Math.cos(AIM_ANGLE), y: Math.sin(AIM_ANGLE) };
/** How fast the hook flies out (m/s, game time). */
export const HOOK_SPEED = 46;
/** A missed hook takes this long to reel home before you can fire again (s, game time). */
export const HOOK_RELOAD = 0.35;

/** A hook in flight: fired from `o` along AIM; `s` metres out so far. */
export interface Hook {
  o: { f: number; y: number };
  s: number;
  range: number;
}
export const fireHook = (b: Body, range: number): Hook => ({ o: { f: b.f, y: b.y }, s: 0, range });

/**
 * Where a hook line from `o` along AIM, `s0`→`s1` metres out, bites the vine of `A`: crossing the
 * hanging vine (tip A up to VINE_TOP), or passing within `catchR` of the gem at its tip. Returns
 * the distance along the line and how far above the tip it bit, or null.
 */
function crossVine(o: { f: number; y: number }, s0: number, s1: number, A: { f: number; y: number }, catchR: number) {
  // the hanging vine: the line crosses it between the tip and the canopy
  const s = (A.f - o.f) / AIM.f;
  if (s >= Math.max(0.5, s0) && s <= s1) {
    const y = o.y + AIM.y * s;
    if (y >= A.y && y <= VINE_TOP) return { s, up: y - A.y };
  }
  // the gem at the tip: the line passes within the catch radius of it
  const df = A.f - o.f;
  const dy = A.y - o.y;
  const along = df * AIM.f + dy * AIM.y;
  if (along < Math.max(0.5, s0 - catchR) || along > s1 + catchR * 0.5) return null;
  return Math.abs(-df * AIM.y + dy * AIM.f) <= catchR ? { s: along, up: 0 } : null;
}

/**
 * Advance a flying hook by `dt`. Returns { i, up } when it bites vine `i` (`up` m above the tip),
 * null while it's still flying, or 'miss' when it ran out of rope. Vines from `from - 1` on, never
 * through a bramble.
 */
export function hookStep(hk: Hook, anchors: Anchor[], from: number, t: number, catchR: number, dt: number): { i: number; up: number } | null | 'miss' {
  const s0 = hk.s;
  hk.s = Math.min(hk.range, hk.s + HOOK_SPEED * dt);
  let best: { i: number; up: number; s: number } | null = null;
  for (let i = Math.max(0, from - 1); i < Math.min(anchors.length, from + 8); i++) {
    const A = anchorPos(anchors[i], t);
    const x = crossVine(hk.o, s0, hk.s, A, catchR);
    if (!x || (best && x.s >= best.s)) continue;
    const at = { f: A.f, y: A.y + x.up };
    if ([anchors[i - 1]?.bramble, anchors[i]?.bramble].some((br) => blocked(hk.o, at, br))) continue;
    best = { i, up: x.up, s: x.s };
  }
  if (best) return { i: best.i, up: best.up };
  return hk.s >= hk.range ? 'miss' : null;
}

/**
 * A shot that proves a section can be done, with margin: well inside the range, clearly above the
 * tip and below the canopy, and a swing on it stays clear of the river.
 */
function provable(b: { f: number; y: number }, A: { f: number; y: number }, reach: number, catchR: number) {
  const x = crossVine(b, 0, reach * 0.85, A, catchR * 0.6);
  if (!x || (x.up > 0 && x.up < 0.3) || A.y + x.up > VINE_TOP - 0.4) return false;
  return A.y + x.up - Math.max(x.s, ROPE) > WATER_Y + 1.5;
}

/** Would a hook fired from here right now bite the vine of A (ignoring its short flight time)? */
export function onAim(b: { f: number; y: number }, A: { f: number; y: number }, range: number, catchR: number) {
  return crossVine(b, 0, range, A, catchR) !== null;
}

/** The vine (from…from+7) a hook fired now would bite, or -1. */
export function aimTarget(b: Body, anchors: Anchor[], from: number, t: number, range: number, catchR: number) {
  let best = -1;
  let bestS = Infinity;
  for (let i = Math.max(0, from - 1); i < Math.min(anchors.length, from + 8); i++) {
    const A = anchorPos(anchors[i], t);
    const x = crossVine(b, 0, range, A, catchR);
    if (!x || x.s >= bestS) continue;
    if ([anchors[i - 1]?.bramble, anchors[i]?.bramble].some((br) => blocked(b, { f: A.f, y: A.y + x.up }, br))) continue;
    best = i;
    bestS = x.s;
  }
  return best;
}

/** Share of the speed heading into/away from the grab point that the catch swings round into the arc. */
export const GRAB_KEEP = 0.96;

/** Launch window: rope angle forward of the pivot (rad) and the sweet spot inside it. */
export const LAUNCH_MIN = 0.3;
export const LAUNCH_MAX = 1.25;
export const LAUNCH_SWEET = 0.78;
/** Extra speed from a launch: base share + this much per flow level, times launch quality. */
export const LAUNCH_BASE = 0.22;
export const LAUNCH_FLOW = 0.05;
/** Upward kick (m/s) on a launch, times quality. */
export const LAUNCH_LIFT = 1.4;
export const MAX_FLOW = 5;

/** 0…1: how good a release this is (0 = outside the launch window). */
export function launchQuality(b: Body, A: { f: number; y: number }) {
  if (b.vf <= 0.5 || b.vy <= 0) return 0;
  const th = ropeAngle(b, A);
  if (th < LAUNCH_MIN || th > LAUNCH_MAX) return 0;
  const half = Math.max(LAUNCH_SWEET - LAUNCH_MIN, LAUNCH_MAX - LAUNCH_SWEET);
  return Math.max(0.25, 1 - Math.abs(th - LAUNCH_SWEET) / half);
}

/**
 * A swing fast enough to loop over the top lets go by itself on the forward upswing (and fires
 * the launch), so a fast run never whips round and flings you backwards.
 */
export function overTheTop(b: Body, rope: Rope, A: { f: number; y: number }) {
  if (b.vy <= 0 || b.vf <= 0) return false;
  const th = ropeAngle(b, A);
  if (th < 1.1) return false;
  const v2 = b.vf * b.vf + b.vy * b.vy;
  const cosAmp = Math.cos(th) - v2 / (2 * G * Math.max(MIN_ROPE, rope.L));
  return cosAmp < Math.cos(1.75);
}

/** Let go of the rope: in the launch window you're fired off with extra speed. Returns the quality. */
export function launch(b: Body, A: { f: number; y: number }, flow: number) {
  const q = launchQuality(b, A);
  if (q <= 0) return 0;
  const gain = 1 + q * (LAUNCH_BASE + LAUNCH_FLOW * Math.max(0, Math.min(MAX_FLOW, flow)));
  b.vf *= gain;
  b.vy = Math.min(LAUNCH_MAX_VY, b.vy * gain + LAUNCH_LIFT * q);
  capSpeed(b);
  return q;
}
/**
 * Catch a point. The hook bites and your speed is swung round along the arc (most of it kept),
 * so a well-timed catch carries straight on into the next swing instead of stalling you.
 */
export function grab(b: Body, i: number, A: { f: number; y: number }, up = 0): Rope {
  const d = Math.hypot(b.f - A.f, b.y - A.y);
  if (d > 1e-6) {
    const tf = -(b.y - A.y) / d; // unit tangent (points forward when you're under the point)
    const ty = (b.f - A.f) / d;
    const speed = Math.hypot(b.vf, b.vy);
    const vt = b.vf * tf + b.vy * ty;
    const vr2 = Math.max(0, speed * speed - vt * vt);
    const mag = Math.sqrt(vt * vt + GRAB_KEEP * GRAB_KEEP * vr2);
    // flying forward, the catch always swings you on forward (never flings you back the way you came)
    const fwd = Math.sign(tf) || 1;
    const dir = b.vf > 1 ? fwd : Math.abs(vt) > 0.3 * speed ? Math.sign(vt) : Math.sign(b.vf * tf || 1) || 1;
    b.vf = tf * mag * dir;
    b.vy = ty * mag * dir;
  }
  return { anchor: i, L: Math.max(MIN_ROPE, d), t: 0, up };
}

/** Bounce off a pad on the water (returns true if you hit one). */
export function padBounce(b: Body, anchors: Anchor[], from: number) {
  if (b.vy >= 0 || b.y > WATER_Y + 0.55) return false;
  for (let i = Math.max(0, from - 2); i < Math.min(anchors.length, from + 3); i++) {
    const p = anchors[i].pad;
    if (p && Math.abs(b.f - p.f) <= p.w) {
      b.y = WATER_Y + 0.55;
      b.vy = PAD_BOUNCE;
      b.vf = Math.max(b.vf, 3.5);
      return true;
    }
  }
  return false;
}

export const hitsBramble = (b: Body, br: Bramble | null | undefined) => !!br && Math.hypot(b.f - br.f, b.y - br.y) < br.r + 0.25;

/**
 * Let go now from `b`: does the flight pass within reach of point `B` (with margin, in line of
 * sight, above the river, without touching `avoid`)? Returns the flight path up to that moment.
 */
export function releaseWorks(b: Body, B: Anchor, reach: number, t0 = 0, avoid?: Bramble | null, from?: { A: { f: number; y: number }; flow: number }, catchR = STAGES[0].catchR) {
  const body = { ...b };
  // letting go here fires the launch too (when you're in the window)
  if (from) launch(body, from.A, from.flow);
  const dtS = 1 / 120;
  const path: { f: number; y: number }[] = [];
  for (let k = 0; k < 360; k++) {
    if (hitsBramble(body, avoid)) return null;
    const P = anchorPos(B, t0 + k * dtS);
    const d = Math.hypot(P.f - body.f, P.y - body.y);
    // provable with margin: the aim line crosses the tip well inside the catch radius and range
    if (provable(body, P, reach, catchR) && !blocked(body, P, avoid)) return path;
    if (k % 3 === 0) path.push({ f: body.f, y: body.y });
    step(body, null, null, dtS);
    if (body.y < WATER_Y + 1) return null;
  }
  return null;
}

/**
 * Let go now (with the launch, if you're in the window): the first vine ahead (index from…from+7)
 * the flight comes within catching reach of, or -1 if it ends in the river. The release cue and
 * the "skips N vines" hint use this, so a launch that flies over the next vine still counts.
 */
export function releaseAny(b: Body, anchors: Anchor[], from: number, reach: number, t0: number, launchFrom?: { A: { f: number; y: number }; flow: number }, catchR = STAGES[0].catchR) {
  const body = { ...b };
  if (launchFrom) launch(body, launchFrom.A, launchFrom.flow);
  const dtS = 1 / 60;
  for (let k = 0; k < 300; k++) {
    for (let i = from; i < Math.min(anchors.length, from + 8); i++) {
      const P = anchorPos(anchors[i], t0 + k * dtS);
      if (P.f < body.f - 1.2) continue;
      const d = Math.hypot(P.f - body.f, P.y - body.y);
      if (provable(body, P, reach, catchR) && !blocked(body, P, anchors[i - 1]?.bramble) && !blocked(body, P, anchors[i]?.bramble)) return i;
    }
    step(body, null, null, dtS);
    if (body.y < WATER_Y + 1) return -1;
  }
  return -1;
}

/** Steady-swing state on point `A` at swing size `amp`, rope angle `rel`, moving forward. */
export function swingState(A: { f: number; y: number }, amp: number, rel: number, L = ROPE): Body {
  const w = Math.sqrt(Math.max(0, 2 * G * L * (Math.cos(rel) - Math.cos(amp))));
  return { f: A.f + L * Math.sin(rel), y: A.y - L * Math.cos(rel), vf: w * Math.cos(rel), vy: w * Math.sin(rel) };
}

/** Can a typical pumped swing from `a` reach `b`? Returns a working flight path, or null. */
export function reachable(a: Anchor, b: Anchor, s: Stage, avoid?: Bramble | null, amp = PUMP_MAX_AMP - 0.12) {
  const A = anchorPos(a, 0);
  for (let rel = 0; rel <= amp - 0.04; rel += 0.04) {
    const path = releaseWorks(swingState(A, amp, rel), b, s.reach, 0, avoid, undefined, s.catchR);
    if (path) return path;
  }
  return null;
}

/**
 * Next point after `prev` (index `i`), seeded. Gaps a typical swing can't make are pulled in; a
 * bramble, if any, is placed in the gap only where a proven flight still gets past it; berries
 * sit on that proven line; bounce pads float on the water.
 */
export function nextAnchor(prev: Anchor, i: number, rng: () => number): Anchor {
  const s = stageAt(i);
  let gap = s.gap[0] + rng() * (s.gap[1] - s.gap[0]);
  // vines at all different altitudes: a big step up or down each time, kept between 7.5 and 14.5
  const step = (0.35 + rng() * 0.65) * s.dy * (rng() < 0.5 ? -1 : 1);
  let y0 = prev.y0 + step;
  if (y0 > 14.5 || y0 < 7.5) y0 = prev.y0 - step;
  y0 = Math.max(7.5, Math.min(14.5, y0));
  const bob = s.bob > 0 && rng() < 0.4 + 0.5 * (s.bob / 1.5) ? s.bob * (0.5 + rng() * 0.5) : 0;
  const bobSpeed = 1.1 + rng() * 0.9 + (s.name === 'CRAZY' ? 0.5 : 0);
  const phase = rng() * Math.PI * 2;
  const wantBramble = i > 20 && rng() < s.bramble;
  const brU = 0.35 + rng() * 0.3;
  const brY = (rng() - 0.5) * 3;
  const brR = 0.45 + rng() * 0.3;
  const wantPad = rng() < s.pad;
  const berryCount = rng() < 0.6 ? 1 + Math.floor(rng() * 3) : 0;
  for (let tries = 0; tries < 18; tries++) {
    const cand: Anchor = { f: prev.f + gap, y0, bob, bobSpeed, phase };
    // reachable from either end of this point's bob to either end of the next one's, from a swing
    // still building up AND from the full steady swing (a bobbing pivot can lock to the swing's rhythm)
    const ends = (a: Anchor) => (a.bob > 0 ? [-a.bob, a.bob] : [0]).map((d) => ({ ...a, bob: 0, y0: a.y0 + d }));
    const froms = ends(prev);
    const tos = ends(cand);
    let br: Bramble | null = wantBramble ? { f: prev.f + gap * brU, y: (prev.y0 + y0) / 2 - 2.2 + brY, r: brR } : null;
    if (br) {
      // never inside any rope arc: below the longest rope (its reach) on both points, so a bramble
      // only threatens you when you sag low; too low over the river → no bramble
      const below = (f: number, yLow: number, D: number) => {
        const df = Math.abs(br!.f - f);
        return df >= D ? Infinity : yLow - Math.sqrt(D * D - df * df);
      };
      br.y = Math.min(br.y, below(prev.f, prev.y0 - prev.bob, Math.max(ROPE, stageAt(i - 1).reach) + br.r + 0.5), below(cand.f, y0 - bob, Math.max(ROPE, s.reach) + br.r + 0.5));
      if (br.y < WATER_Y + 2.4) br = null;
    }
    const ok = (avoid: Bramble | null) => {
      let first: { f: number; y: number }[] | null = null;
      for (const fa of froms)
        for (const to of tos) {
          const p = reachable(fa, to, s, avoid);
          if (!p || !reachable(fa, to, s, avoid, PUMP_MAX_AMP - 0.02)) return null;
          first = first ?? p;
        }
      return first;
    };
    let path = ok(br);
    let bramble = br;
    if (!path && br) {
      bramble = null; // can't fit the bramble here: drop it rather than shrink the gap
      path = ok(null);
    }
    if (path) {
      prev.bramble = bramble;
      prev.pad = wantPad ? { f: prev.f + gap * (0.45 + rng() * 0.2), w: 0.9 } : null;
      prev.berries = path.length > 5 ? Array.from({ length: berryCount }, (_, k) => path[Math.min(path.length - 1, Math.floor(path.length * (0.35 + k * 0.2)))]) : [];
      return cand;
    }
    gap -= 0.3;
  }
  prev.bramble = null;
  prev.pad = null;
  prev.berries = [];
  return { f: prev.f + 3, y0: prev.y0, bob: 0, bobSpeed: 1, phase: 0 };
}

export const FIRST_ANCHOR: Anchor = { f: 0, y0: 10.5, bob: 0, bobSpeed: 1, phase: 0 };
