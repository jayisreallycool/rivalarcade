// Offline Canopy Swing balance check: simulated players fire the hook at the centre of each aim
// window ± their timing error (σ) and let go mid-window ± error. Skilled players should go far,
// sloppy ones should not. Run after: sh scripts/build-tests.sh  →  node tests/swing-sim.cjs
// Simulated players for the aimed hook: fire at the centre of the aim window ± timing error σ.
const P = require('../.test-build/grapple-physics');
const { mulberry32 } = require('../.test-build/rng');
const gauss = (r) => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());
function run(seed, sigma, relNoise, minutes = 4) {
  const rng = mulberry32(seed), r2 = mulberry32(seed * 7 + 1);
  const as = [{ ...P.FIRST_ANCHOR }];
  const ensure = (n) => { while (as.length < n + 9) { const i = as.length; as.push(P.nextAnchor(as[i - 1], i, rng)); } };
  ensure(5);
  let t = 0; const A0 = P.anchorPos(as[0], 0);
  const b = { f: A0.f + P.ROPE * Math.sin(-0.8), y: A0.y - P.ROPE * Math.cos(-0.8), vf: 0, vy: 0 };
  let line = P.grab(b, 0, A0), target = 1, podF = A0.f, hook = null, reload = 0, pendingRel = -1, fireAt = -1, misses = 0, catches = 0, flow = 0, hangT = 0, flightT = 0;
  const fire = P.newFire();
  const h = 1 / 240;
  let k = 0;
  for (; k < 240 * 60 * minutes; k++) {
    const st = P.stageAt(target); const dt = h * st.speed * P.PACE; t += dt;
    const pv = line ? P.pivotOf(as, line, t) : null;
    P.step(b, line, pv, dt);
    if (line) { hangT += dt; flightT = 0; } else flightT += dt;
    ensure(target);
    // release: when a release would reach a vine (after reaction + noise)
    if (line && pendingRel < 0 && k % 8 === 0) {
      // plan the release: the middle of the next window in which letting go reaches a vine
      const sim = { ...b }, rope = { ...line }; let ws = -1, we = -1;
      for (let j = 0; j < 240 * 2; j += 4) {
        const Ap = P.pivotOf(as, line, t + j * dt);
        const ok = P.releaseAny(sim, as, target, st.reach, t + j * dt, { A: Ap, flow }, st.catchR) >= 0;
        if (ok && ws < 0) ws = j; if (ws >= 0 && !ok) { we = j; break; }
        for (let q = 0; q < 4; q++) P.step(sim, rope, Ap, dt);
      }
      if (ws >= 0) { if (we < 0) we = ws + 8; pendingRel = (k + (ws + we) / 2) * h + gauss(r2) * relNoise; }
    }
    if (line && P.overTheTop(b, line, P.pivotOf(as, line, t))) pendingRel = k * h;
    if (line && pendingRel >= 0 && k * h >= pendingRel) { P.launch(b, P.pivotOf(as, line, t), flow); line = null; pendingRel = -1; fireAt = -1; }
    // plan a shot: look ahead for the aim window and aim at its centre ± σ
    if (!line && !hook && fireAt < 0 && reload <= 0 && k % 6 === 0) {
      const sim = { ...b }; let ts = -1, te = -1;
      for (let j = 0; j < 240 * 1.2; j += 2) {
        const hit = P.aimTarget(sim, as, target, t + j * dt, st.reach, st.catchR) >= 0;
        if (hit && ts < 0) ts = j; if (ts >= 0 && !hit) { te = j; break; }
        P.step(sim, null, null, dt * 2);
        if (sim.y < 0.5) break;
      }
      if (ts >= 0) { if (te < 0) te = ts + 10; fireAt = k + Math.round((ts + te) / 2 + (gauss(r2) * sigma) / h); }
    }
    if (!line && !hook && fireAt >= 0 && k >= fireAt && reload <= 0) { hook = P.fireHook(b, st.reach); fireAt = -1; }
    reload -= dt;
    if (hook) {
      const rr = P.hookStep(hook, as, target, t, st.catchR, dt);
      if (rr && rr !== 'miss') {
        const r = rr.i; const Ag = P.anchorPos(as[r], t); as[r].y0 = Ag.y; as[r].bob = 0;
        line = P.grab(b, r, { f: Ag.f, y: Ag.y + rr.up }, rr.up); podF = Ag.f; hook = null; catches++; P.fireEscape(fire); target = Math.max(target, r + 1);
        const sp = Math.hypot(b.vf, b.vy); if (flightT >= 0.2 && sp >= 7) flow = Math.min(P.MAX_FLOW, flow + 1); else if (sp < 5) flow = 0; hangT = 0;
      } else if (rr === 'miss') { hook = null; reload = P.HOOK_RELOAD; misses++; }
    }
    if (!line) P.padBounce(b, as, target);
    if (P.fireStep(fire, h, st, podF, b.f, !!line)) return { why: 'fire', catches, misses, secs: Math.round(k * h), far: Math.round(b.f) };
    if (!line && b.f > as[target].f + 0.6) target++;
    if (b.y < P.WATER_Y + 0.35) return { why: 'splash', catches, misses, secs: Math.round(k * h), far: Math.round(b.f) };
  }
  return { why: 'time', catches, misses, secs: Math.round(k * h), far: Math.round(b.f) };
}
for (const [name, sigma, rel] of [['pro', 0.02, 0.03], ['good', 0.05, 0.06], ['casual', 0.1, 0.1], ['sloppy', 0.2, 0.15]]) {
  const rs = [1, 2, 3, 4, 5, 6].map((s) => run(s * 101, sigma, rel));
  const avg = (f) => Math.round(rs.reduce((a, r) => a + r[f], 0) / rs.length);
  console.log(name.padEnd(7), 'catches', String(avg('catches')).padStart(4), 'misses', String(avg('misses')).padStart(3), 'secs', String(avg('secs')).padStart(4), 'ends', rs.map((r) => r.why[0] + r.catches).join(' '));
}
