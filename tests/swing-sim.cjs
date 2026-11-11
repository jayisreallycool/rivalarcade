// Offline Canopy Swing check: simulated hook-gun players (different reaction times) on seeded
// courses, using the same rules as the game loop (pace, fire wall, brambles, pads, berries).
// Run after: sh scripts/build-tests.sh   →   node tests/swing-sim.cjs [minutes]
const P = require('../.test-build/grapple-physics');
const { mulberry32 } = require('../.test-build/rng');
const MINUTES = Number(process.argv[2] || 10);
function run(seed, react, noise, r2, skilled = false) {
  const rng = mulberry32(seed);
  const as = [{ ...P.FIRST_ANCHOR }];
  const ensure = (n) => { while (as.length < n + 6) { const i = as.length; as.push(P.nextAnchor(as[i - 1], i, rng)); } };
  ensure(5);
  let t = 0;
  const A0 = P.anchorPos(as[0], 0);
  const b = { f: A0.f + P.ROPE * Math.sin(-0.8), y: A0.y - P.ROPE * Math.cos(-0.8), vf: 0, vy: 0 };
  let line = P.grab(b, 0, A0);
  let target = 1, passed = 0, pendingRel = -1, hits = 0, bigAir = 0, last = 0, berries = 0, escapes = 0;
  let podF = A0.f;
  const fire = P.newFire();
  const taken = new Set();
  const knocked = new Set();
  const jumps = []; let rescues = 0, skipOk = false, stun = 0, hangSteps = 0, flow = 0, flowMax = 0, launches = 0, perfect = 0, skips = 0, flightT = 0, hangT = 0;
  const h = 1 / 240; // real seconds per step
  const end = (why) => ({ why, passed, secs: Math.round(k * h), hits, bigAir, berries, escapes, fly: Math.round(100 - (100 * hangSteps) / Math.max(1, k)), far: Math.round(b.f), flowMax, launches, perfect, skips, rescues, jumps });
  let k = 0;
  for (; k < 240 * 60 * MINUTES; k++) {
    const st = P.stageAt(target);
    const dt = h * st.speed * P.PACE;
    t += dt;
    stun = Math.max(0, stun - h);
    if (line) hangSteps++;
    const pv = line ? P.anchorPos(as[line.anchor], t) : null;
    P.step(b, line, pv, dt);
    // holding on the rope: let go (after reaction time) once the release would carry you to the next point
    if (line) { hangT += dt; flightT = 0; if (hangT > 1.8 && flow) flow = 0; } else flightT += dt;
    const sweet = () => P.launchQuality(b, P.anchorPos(as[line.anchor], t)) > 0.8;
    if (line && pendingRel < 0 && (ensure(target + 8), P.releaseAny(b, as, target, st.reach, t, { A: P.anchorPos(as[line.anchor], t), flow }) >= 0) && (!skilled || sweet() || hangT > 1.2)) pendingRel = k * h + react + (r2() - 0.5) * noise;
    if (line && P.overTheTop(b, line, P.anchorPos(as[line.anchor], t))) pendingRel = k * h; // the game lets go by itself
    if (line && pendingRel >= 0 && k * h >= pendingRel) {
      const q = P.launch(b, P.anchorPos(as[line.anchor], t), flow);
      if (q > 0) launches++;
      if (q > 0.8) perfect++;
      line = null; pendingRel = -1;
    }
    // skilled: keep flying while still rising (or well above the vines) to skip over them
    // expert: stay off the vines while this flight still reaches a vine further ahead (re-checked every 1/20 s)
    if (skilled && !line && k % 12 === 0) { ensure(target + 2); skipOk = !!P.releaseWorks(b, as[target + 1], st.reach * 0.92, t); }
    const waitInAir = skilled && !line && skipOk;
    if (!line && stun <= 0 && !waitInAir) {
      // the finger goes back down right away: the hook gun fires at whatever comes in reach
      const g = P.grabbable(b, as, target + 1, t, st.reach);
      if (g >= 0) {
        const Ag = P.anchorPos(as[g], t); as[g].y0 = Ag.y; as[g].bob = 0;
        line = P.grab(b, g, Ag); podF = Ag.f; if (g < target - 1) rescues = (rescues || 0) + 1;
        if (P.fireEscape(fire)) escapes++;
        if (g - last >= 2) bigAir++; skips += Math.max(0, g - last - 1); jumps[Math.min(6, Math.max(0, g - last))] = (jumps[Math.min(6, Math.max(0, g - last))] || 0) + 1; last = g; target = Math.max(target, g + 1); ensure(target);
        const sp = Math.hypot(b.vf, b.vy);
        if (flightT >= 0.2 && sp >= 7) flow = Math.min(P.MAX_FLOW, flow + 1); else if (sp < 5) flow = 0;
        flowMax = Math.max(flowMax, flow); hangT = 0;
      }
    }
    if (P.fireStep(fire, h, st, podF, b.f, !!line)) return end("fire");
    for (const br of [as[target - 2]?.bramble, as[target - 1]?.bramble, as[target]?.bramble]) {
      if (br && !knocked.has(br) && P.hitsBramble(b, br)) { knocked.add(br); hits++; line = null; b.vf = -2.5; b.vy = Math.min(b.vy, -2) - 2; stun = 0.6; }
    }
    if (!line && P.padBounce(b, as, target)) {}
    for (let i = Math.max(0, target - 2); i <= target; i++) for (const bb of as[i].berries || []) if (!taken.has(bb) && Math.hypot(b.f - bb.f, b.y - bb.y) < 0.7) { taken.add(bb); berries++; }
    while (passed + 1 < as.length && b.f > as[passed + 1].f) passed++;
    if (!line && b.f > as[target].f + 0.6) { target++; ensure(target); }
    if (b.y < P.WATER_Y + 0.35) return end('splash');
  }
  return { ...end('alive'), timeout: true };
}
if (!process.env.JUMPS) for (const skilled of [false, true])
  for (const [react, noise] of [[0.08, 0.05], [0.18, 0.12], [0.28, 0.18], [0.4, 0.25]]) {
    const res = [];
    for (let s = 1; s <= 8; s++) res.push(run(s * 97, react, noise, mulberry32(s), skilled));
    console.log(skilled ? 'SKILLED' : 'basic  ', 'react', react, res.map((r) => `${r.passed}/${r.secs}s/${r.why}/fly${r.fly}%`).join(' '));
    console.log('   m/s', res.map((r) => (r.far / Math.max(1, r.secs)).toFixed(1)).join(' '), '| skips', res.map((r) => r.skips).join(','), '| flowMax', res.map((r) => r.flowMax).join(','), '| perfect', res.map((r) => r.perfect).join(','), '| rescues', res.map((r) => r.rescues).join(','));
  }
// how far single flights go (vines per catch: 1 = next vine, 4 = skipped three)
if (process.env.JUMPS) for (const [react, noise, skilled] of [[0.08, 0.05, false], [0.18, 0.12, false], [0.18, 0.12, true]]) {
  const tot = [];
  for (let s = 1; s <= 4; s++) run(s * 97, react, noise, mulberry32(s), skilled).jumps.forEach((n, i) => (tot[i] = (tot[i] || 0) + (n || 0)));
  console.log(skilled ? 'expert' : 'basic ', react, 'catches by vines per flight (1..6+):', tot.slice(1).map((n) => n || 0).join(' '));
}
