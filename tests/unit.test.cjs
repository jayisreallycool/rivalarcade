const assert = require('assert');
const { mulberry32, hashSeed, seedCode } = require('../.test-build/rng');
const { questsForDay, applyQuestEvent, msUntilLocalMidnight, localDayKey } = require('../.test-build/quests');
let n = 0; const ok = (name, fn) => { fn(); n++; console.log('  ✓', name); };

ok('same seed → identical sequence', () => {
  const a = mulberry32(42), b = mulberry32(42);
  const sa = Array.from({ length: 1000 }, a), sb = Array.from({ length: 1000 }, b);
  assert.deepStrictEqual(sa, sb);
  assert(sa.every((x) => x >= 0 && x < 1));
  assert.notDeepStrictEqual(sa.slice(0, 10), Array.from({ length: 10 }, mulberry32(43)));
});
ok('rng roughly uniform', () => {
  const r = mulberry32(7); const buckets = Array(10).fill(0);
  for (let i = 0; i < 100000; i++) buckets[Math.floor(r() * 10)]++;
  buckets.forEach((c) => assert(c > 9500 && c < 10500, c));
});
ok('seed code format', () => assert.match(seedCode(hashSeed('x')), /^[0-9A-F]{4}-[0-9A-F]{4}$/));

ok('daily quests: 4 per day, deterministic, always a duel quest', () => {
  const a = questsForDay('2026-10-27'), b = questsForDay('2026-10-27');
  assert.deepStrictEqual(a, b);
  assert.strictEqual(a.length, 4);
  assert(a.some((q) => q.id === 'duel-wins'));
  assert.strictEqual(new Set(a.map((q) => q.id)).size, 4);
  const days = new Set(['2026-10-27','2026-10-28','2026-10-29','2026-10-30'].map((d) => questsForDay(d).map((q) => q.id).join()));
  assert(days.size > 1, 'quests should rotate between days');
});
ok('quest progress: sum vs max, caps, completes', () => {
  let q = [{ id: 'dunk-baskets', progress: 0, target: 5, completed: false, claimed: false }, { id: 'reflex-combo', progress: 0, target: 15, completed: false, claimed: false }];
  q = applyQuestEvent(q, { gameId: 'dunk-rush', mode: 'practice', score: 20, stats: { baskets: 3 }, won: false });
  q = applyQuestEvent(q, { gameId: 'dunk-rush', mode: 'practice', score: 20, stats: { baskets: 4 }, won: false });
  assert.strictEqual(q[0].progress, 5); assert(q[0].completed);
  q = applyQuestEvent(q, { gameId: 'cyber-reflex', mode: 'duel', score: 99999, stats: { maxCombo: 9 }, won: true });
  assert.strictEqual(q[1].progress, 9, 'combo quest must use combo, not score'); assert(!q[1].completed);
  q = applyQuestEvent(q, { gameId: 'cyber-reflex', mode: 'duel', score: 1, stats: { maxCombo: 4 }, won: true });
  assert.strictEqual(q[1].progress, 9, 'max kind keeps best');
});
ok('midnight countdown', () => {
  const d = new Date(2026, 9, 27, 23, 30, 0).getTime();
  assert.strictEqual(msUntilLocalMidnight(d), 30 * 60000);
  assert.strictEqual(localDayKey(d), '2026-10-27');
});

const G = require('../.test-build/game-types');
const E = require('../.test-build/economy');
ok('Rival Coin contests are free (no staking) and pay from the house, mirroring the server', () => {
  assert.deepStrictEqual([...G.STAKES], [0]);
  assert.strictEqual(G.duelPrize(0), E.ECONOMY.h2h.win);
  assert.deepStrictEqual(G.arenaPrizes(0), [35, 21, 14]);
  // cash pots (dormant) still pay at most the pot minus the fee
  assert.deepStrictEqual(G.arenaPrizes(100), [225, 135, 90]);
});

ok('economy model: earnings at 1, 2, 4 and 8 hours, inside the daily targets', () => {
  const { questsForDay: qd } = require('../.test-build/quests');
  const P = require('../.test-build/progression');
  // average over a month of real daily / weekly challenge rotations
  const days = Array.from({ length: 28 }, (_, i) => new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10));
  const daily = days.reduce((a, d) => a + qd(d).reduce((x, q) => x + q.rewardCoins, 0), 0) / days.length;
  const weeks = [...new Set(days.map((d) => P.isoWeek(Date.parse(d))))];
  const weekly = weeks.reduce((a, w) => a + P.weeklyFor(w).reduce((x, c) => x + c.reward, 0), 0) / weeks.length;
  const rows = [1, 2, 4, 8].map((h) => E.modelDailyEarnings(h, daily, weekly));
  console.log('      hours  login  daily  weekly  practice  matches  total');
  for (const r of rows) console.log(`      ${String(r.hours).padStart(5)}  ${String(r.login).padStart(5)}  ${String(r.dailyChallenges).padStart(5)}  ${String(r.weeklyChallenges).padStart(6)}  ${String(r.practice).padStart(8)}  ${String(r.competitive).padStart(7)}  ${String(r.total).padStart(5)}`);
  const eight = rows[3].total;
  assert(eight >= 1350 && eight <= 1700, `8h active day should earn ~1,500 RC, got ${eight}`);
  assert(rows.every((r) => r.total <= E.ECONOMY.dailyCap));
  assert(rows[0].total >= 300, 'a casual hour still makes meaningful progress');
  assert(rows[0].total < rows[1].total && rows[1].total < rows[2].total && rows[2].total < rows[3].total);
  // Mythics take about 6–8 weeks of active play; nothing Mythic in under 6 weeks even at the cap.
  const C = require('../.test-build/cosmetics-catalog');
  const mythics = C.SHOP_ITEMS().filter((i) => i.rarity === 'mythic');
  for (const m of mythics) {
    const weeksActive = m.cost / eight / 7;
    assert(weeksActive >= 6 && weeksActive <= 8.6, `${m.id}: ${weeksActive.toFixed(1)} weeks`);
    assert(m.cost / E.ECONOMY.dailyCap / 7 >= 5, `${m.id} too fast at the cap`);
  }
  // A Common is about a day's play, a Rare a few days.
  const commons = C.SHOP_ITEMS().filter((i) => i.rarity === 'common' && i.cost > 0);
  assert(commons.every((i) => i.cost <= eight));
});

ok('economy: practice rewards need real effort; login streak caps', () => {
  assert.strictEqual(E.practiceReward(0, 40), 0);
  assert.strictEqual(E.practiceReward(3, 40), 0, 'below 10% of baseline earns nothing');
  assert.strictEqual(E.practiceReward(40, 40), E.ECONOMY.practice.max);
  assert.strictEqual(E.practiceReward(400, 40), E.ECONOMY.practice.max, 'capped per run');
  assert.strictEqual(E.loginReward(1), 50);
  assert.strictEqual(E.loginReward(30), E.ECONOMY.login.max);
  assert.strictEqual(E.formatRc(1250), '1,250 RC');
});

ok('weekly challenges and achievements are well formed', () => {
  const P = require('../.test-build/progression');
  assert.strictEqual(P.isoWeek(Date.UTC(2026, 10, 9, 12)), '2026-W46');
  assert.strictEqual(P.isoWeek(Date.UTC(2021, 0, 3, 12)), '2020-W53');
  const w = P.weeklyFor('2026-W46');
  assert.strictEqual(w.length, 3);
  assert.deepStrictEqual(P.weeklyFor('2026-W46'), w);
  assert.strictEqual(new Set(P.ACHIEVEMENTS.map((a) => a.id)).size, P.ACHIEVEMENTS.length);
  assert(P.ACHIEVEMENTS.every((a) => a.reward > 0 && a.reward <= 2000 && a.target > 0));
});
ok('leagues by crowns', () => {
  assert.strictEqual(G.leagueFor(0).name, 'Bronze');
  assert.strictEqual(G.leagueFor(9).name, 'Bronze');
  assert.strictEqual(G.leagueFor(10).name, 'Silver');
  assert.strictEqual(G.leagueFor(500).name, 'Champion');
  assert.strictEqual(G.leagueFor(500).next, null);
  const s = G.leagueFor(17); assert(s.progress > 0 && s.progress < 1);
  assert(G.GAME_IDS.length === Object.keys(G.GAME_NAMES).length && G.GAME_IDS.every((id) => G.SCORE_BASELINE[id] > 0));
});

ok('item catalog: unique ids + names, priced inside their rarity band, image per item', () => {
  const C = require('../.test-build/cosmetics-catalog');
  const items = C.SHOP_ITEMS();
  assert(items.length >= 70, `catalog size ${items.length}`);
  assert.strictEqual(new Set(items.map((i) => i.id)).size, items.length, 'duplicate item id');
  assert.strictEqual(new Set(items.map((i) => i.name.toLowerCase())).size, items.length, 'duplicate item name');
  const fs = require('fs');
  for (const i of items) {
    const [lo, hi] = C.RARITY[i.rarity].price;
    if (!i.isUnlockedDefault) assert(i.cost >= lo && i.cost <= hi, `${i.id} costs ${i.cost}, ${i.rarity} band is ${lo}-${hi}`);
    assert(fs.existsSync(`public${C.itemImage(i.id)}`), `missing image for ${i.id}`);
  }
  // Higher rarity never cheaper on average.
  const avg = (r) => { const xs = items.filter((i) => i.rarity === r && !i.isUnlockedDefault).map((i) => i.cost); return xs.reduce((a, b) => a + b, 0) / xs.length; };
  const order = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'].map(avg);
  // bands match the economy targets
  assert.deepStrictEqual([...C.RARITY.mythic.price], [75000, 90000]);
  assert.deepStrictEqual([...C.RARITY.common.price], [500, 1000]);
  // Mythic stays exclusive: a small share of the catalog
  assert(items.filter((i) => i.rarity === 'mythic').length <= items.length * 0.1);
  assert.deepStrictEqual(order.slice().sort((a, b) => a - b), order);
});

ok('item looks: every item has its own design, and named features are really there', () => {
  const C = require('../.test-build/cosmetics-catalog');
  const L = require('../.test-build/item-looks');
  const items = C.SHOP_ITEMS();
  // No two items in a slot share a design (shape + features + print + finish + colours).
  const sigs = new Map();
  for (const i of items) {
    const sig = L.signature(i);
    assert(!sigs.has(sig), `${i.id} looks identical to ${sigs.get(sig)}`);
    sigs.set(sig, i.id);
  }
  // Every top, bottom, shoe and trail has an explicit look (no silent default).
  for (const i of items) {
    const shape = C.itemShape(i);
    if (i.category === 'shirt') assert(L.TOP_LOOKS[shape], `no top look for ${i.id}`);
    if (i.category === 'pants') assert(L.BOTTOM_LOOKS[shape], `no bottom look for ${i.id}`);
    if (i.category === 'shoes') assert(L.SHOE_LOOKS[shape], `no shoe look for ${i.id}`);
    if (i.category === 'trail') assert(L.TRAIL_STYLE[shape], `no trail style for ${i.id}`);
  }
  // Trails each move differently.
  const trails = items.filter((i) => i.category === 'trail');
  assert.strictEqual(new Set(trails.map((t) => L.trailStyle(t))).size, trails.length, 'two trails share a style');
  // Names promise features: check the ones a player would notice.
  const find = (id) => items.find((i) => i.id === id);
  const promise = [
    [/hoodie/i, (i) => L.topLook(i).hood],
    [/jersey|tee\b/i, (i) => L.topLook(i).sleeves === 'short'],
    [/vest/i, (i) => L.topLook(i).sleeves === 'none'],
    [/coat/i, (i) => L.topLook(i).coat],
    [/bomber|windbreaker|jacket/i, (i) => L.topLook(i).sleeves === 'long' && L.topLook(i).collar],
    [/#\s?(\d+)/, (i) => L.topLook(i).emblem?.text === i.name.match(/#\s?(\d+)/)[1]],
    [/shorts/i, (i) => L.bottomLook(i).length === 'shorts'],
    [/leggings/i, (i) => L.bottomLook(i).length === 'leggings'],
    [/cargo/i, (i) => L.bottomLook(i).cargo],
    [/high-tops/i, (i) => L.shoeLook(i).height === 'high'],
    [/boots/i, (i) => L.shoeLook(i).height === 'boot'],
    [/cleats/i, (i) => L.shoeLook(i).studs],
    [/lows/i, (i) => L.shoeLook(i).height === 'low'],
  ];
  for (const i of items.filter((x) => ['shirt', 'pants', 'shoes'].includes(x.category)))
    for (const [re, has] of promise) if (re.test(i.name)) assert(has(i), `"${i.name}" is missing what its name promises (${re})`);
  // Recolours that share a base shape still differ in print or colour.
  assert(find('headwear_lava_snapback').pattern === 'flames');
  assert(C.itemShape(find('eyewear_ruby_shades')) !== C.itemShape(find('eyewear_pixel_shades')));
  // A hairstyle's shop colour is one the player can pick, so equipping it matches the image.
  for (const h of items.filter((x) => x.category === 'hair')) assert(C.HAIR_COLORS.some((c) => c.color === h.color), `${h.id} colour not in HAIR_COLORS`);
});

ok('canopy swing fire wall: comes after dawdling, burns when it reaches you, dies back on a catch', () => {
  const P = require('../.test-build/grapple-physics');
  const s = P.STAGES[0];
  const f = P.newFire();
  let burnedAt = -1;
  for (let k = 0; k < 600 && burnedAt < 0; k++) if (P.fireStep(f, 1 / 60, s, 10, 10)) burnedAt = k / 60;
  assert(Math.abs(burnedAt - (s.fire + P.FIRE_APPROACH)) < 0.1, `burn at ${burnedAt}`);
  const g = P.newFire();
  for (let k = 0; k < 60 * (s.fire + 0.5); k++) P.fireStep(g, 1 / 60, s, 10, 10);
  assert(g.front !== null, 'wall should be out');
  assert(P.fireEscape(g) === true && g.front === null && g.heat === 0, 'escape resets');
  assert(P.STAGES.every((x, i) => i === 0 || x.fire < P.STAGES[i - 1].fire), 'later stages give less time');
  assert(P.PACE > 1, 'fast pace');
});

ok('canopy swing hook gun: fixed aim, bites the vine it crosses, falls short when fired too early, no auto-grab', () => {
  const P = require('../.test-build/grapple-physics');
  const st = P.STAGES[0];
  const vine = [{ f: 0, y0: 10, bob: 0, bobSpeed: 1, phase: 0 }, { f: 3, y0: 11, bob: 0, bobSpeed: 1, phase: 0 }];
  const fly = (b) => {
    const hk = P.fireHook(b, st.reach);
    for (let k = 0; k < 240; k++) {
      const r = P.hookStep(hk, vine, 1, 0, st.catchR, 1 / 240);
      if (r) return r;
    }
    return 'timeout';
  };
  // well placed under and behind the vine: the line crosses it above the tip
  const good = fly({ f: 0.8, y: 10.5, vf: 5, vy: 0 });
  assert(good !== 'miss' && good.i === 1 && good.up > 0 && 11 + good.up <= P.VINE_TOP, `bites the vine above its tip (${JSON.stringify(good)})`);
  const gem = fly({ f: 1.2, y: 8.5, vf: 5, vy: 0 });
  assert(gem !== 'miss' && gem.i === 1 && gem.up === 0, 'or the gem at the tip when the line passes close to it');
  // the same moment's aim prediction agrees
  assert(P.aimTarget({ f: 0.8, y: 10.5, vf: 5, vy: 0 }, vine, 1, 0, st.reach, st.catchR) === 1);
  // far back: the line runs out of rope before the vine
  assert(fly({ f: -4.5, y: 6, vf: 5, vy: 0 }) === 'miss', 'fired too early: falls short');
  // above the vine top or past it: nothing to bite
  assert(fly({ f: 3.5, y: 9, vf: 5, vy: 0 }) === 'miss', 'past the vine: miss');
  assert(P.AIM_ANGLE > 0.9 && P.AIM_ANGLE < 1.3 && P.HOOK_RELOAD > 0.2, 'fixed steep aim and a reload after a miss');
  assert(typeof P.grabbable === 'undefined', 'no auto-grab of the nearest vine');
  assert(P.STAGES.every((x, i) => i === 0 || x.catchR < P.STAGES[i - 1].catchR), 'the catch zone tightens each stage');
  const rope = P.grab({ f: 3, y: 9, vf: 4, vy: 0 }, 1, { f: 3, y: 13 }, 2);
  assert(rope.up === 2 && P.pivotOf(vine, rope, 0).y === 13, 'the rope swings from where the hook bit');
});

ok('canopy swing physics: rope constraint, momentum kept on release, reachable sections, no obstacles, varied heights', () => {
  const P = require('../.test-build/grapple-physics');
  const { mulberry32 } = require('../.test-build/rng');
  const gen = (seed, n) => {
    const rng = mulberry32(seed);
    const as = [{ ...P.FIRST_ANCHOR }];
    for (let i = 1; i <= n; i++) as.push(P.nextAnchor(as[i - 1], i, rng));
    return as;
  };
  const as = gen(1234, 90);
  for (let i = 1; i < as.length; i++) {
    const st = P.stageAt(i);
    const b = as[i];
    const from = { ...as[i - 1], bob: 0 };
    const br = as[i - 1].bramble;
    assert(P.reachable(from, { ...b, bob: 0, y0: b.y0 + b.bob }, st, br) && P.reachable(from, { ...b, bob: 0, y0: b.y0 - b.bob }, st, br), `section ${i} not reachable`);
  }
  assert(as.every((a) => !a.bramble), 'no obstacles on the course');
  const ys = as.map((a) => a.y0);
  assert(Math.max(...ys) - Math.min(...ys) > 5 && ys.slice(1).filter((y, i) => Math.abs(y - ys[i]) > 1).length > ys.length * 0.5, 'vines at all different heights');
  assert(as.some((a) => a.pad) && as.some((a) => a.berries && a.berries.length), 'pads and berries generated');
  assert(P.stageAt(170).reach < P.stageAt(0).reach - 0.8, 'reach shrinks');
  assert.deepStrictEqual(gen(77, 30).map((a) => a.f), gen(77, 30).map((a) => a.f));
  // Rope constraint: never stretches; swing accelerates on the way down; pumping builds the arc.
  const A = { f: 0, y: 10 };
  const b = { f: P.ROPE * Math.sin(-0.5), y: 10 - P.ROPE * Math.cos(-0.5), vf: 0, vy: 0 };
  const rope = P.grab(b, 0, A);
  let maxD = 0, maxSpeed = 0, speedAtBottom = 0, maxAngle = 0;
  for (let k = 0; k < 240 * 12; k++) {
    P.step(b, rope, A, 1 / 240);
    maxD = Math.max(maxD, Math.hypot(b.f - A.f, b.y - A.y));
    const sp = Math.hypot(b.vf, b.vy);
    maxSpeed = Math.max(maxSpeed, sp);
    if (k === 60) speedAtBottom = sp;
    maxAngle = Math.max(maxAngle, Math.abs(P.ropeAngle(b, A)));
  }
  assert(maxD <= rope.L + 0.01, `rope stretched to ${maxD}`);
  assert(speedAtBottom > 2, 'gravity accelerates the swing down');
  assert(maxAngle > 1.2 && maxAngle < 1.75, `pumping builds a big but controlled arc (${maxAngle})`);
  // A catch swings your speed round into the arc instead of killing it.
  const fb = { f: -1, y: 8, vf: 7, vy: 1 };
  const sp0 = Math.hypot(fb.vf, fb.vy);
  P.grab(fb, 0, { f: 1, y: 10 });
  assert(Math.hypot(fb.vf, fb.vy) > 0.8 * sp0 && Math.abs(fb.vf * 2 + fb.vy * 2) < 1e-6, 'catch keeps momentum along the arc');
  // Release keeps velocity exactly.
  const v0 = { vf: b.vf, vy: b.vy };
  P.step(b, null, null, 1 / 240);
  assert(Math.abs(b.vf - v0.vf) < 0.04 && b.vy < v0.vy, 'momentum kept on release (plus the gentle forward glide)');
  // Flow forward: a backwards flight is turned forward by the glide; air is floatier than the swing.
  const back = { f: 0, y: 12, vf: -4, vy: 0 };
  for (let k = 0; k < 240; k++) P.step(back, null, null, 1 / 240);
  assert(back.vf > 0, `backwards flights turn forward within a second (${back.vf.toFixed(2)})`);
  assert(P.G_AIR < P.G, 'lighter gravity in flight');
  // Launch: in the window on the upswing you leave faster; outside it nothing changes.
  const Al = { f: 0, y: 10 };
  const inWin = P.swingState(Al, 1.4, P.LAUNCH_SWEET);
  const sp1 = Math.hypot(inWin.vf, inWin.vy);
  assert(P.launch(inWin, Al, 3) > 0.9 && Math.hypot(inWin.vf, inWin.vy) > sp1 * 1.15, 'perfect launch adds speed');
  const low = P.swingState(Al, 1.4, 0.1);
  const sp2 = Math.hypot(low.vf, low.vy);
  assert(P.launch(low, Al, 3) === 0 && Math.hypot(low.vf, low.vy) === sp2, 'no launch outside the window');
  // A swing fast enough to loop lets go by itself at the top (never whips round backwards).
  const fast = { f: P.ROPE * Math.sin(1.2), y: 10 - P.ROPE * Math.cos(1.2), vf: 6, vy: 14 };
  assert(P.overTheTop(fast, { anchor: 0, L: P.ROPE, t: 0 }, Al), 'loop swing auto-releases');
  assert(!P.overTheTop(P.swingState(Al, 1.4, 1.2), { anchor: 0, L: P.ROPE, t: 0 }, Al), 'normal swing keeps holding');
  // Aim: the hook only goes along the aim line, within range, never through a bramble.
  const pts = [{ f: 3, y0: 10, bob: 0, bobSpeed: 1, phase: 0, bramble: null }, { f: 6, y0: 10, bob: 0, bobSpeed: 1, phase: 0 }];
  const under = { f: 1.5, y: 8, vf: 0, vy: 0 };
  assert.strictEqual(P.aimTarget(under, pts, 0, 0, 6, 1), 0, 'on the aim line');
  assert.strictEqual(P.aimTarget({ f: 1.5, y: 8 }, [{ ...pts[0], f: 30 }], 0, 0, 6, 1), -1, 'out of range');
  assert.strictEqual(P.aimTarget({ f: 3.5, y: 8 }, [pts[0]], 0, 0, 6, 1), -1, 'never behind you');
  pts[0].bramble = { f: 2.2, y: 9.5, r: 0.6 };
  assert.strictEqual(P.aimTarget(under, [pts[0]], 0, 0, 6, 1), -1, 'not through a bramble');
  // Bounce pads throw you back up.
  const fall = { f: 4, y: 0.4, vf: 2, vy: -8 };
  assert(P.padBounce(fall, [{ ...pts[1], pad: { f: 4, w: 1 } }], 0) && fall.vy > 10);
});

ok('scoring: 1 point per action, specials and multipliers', () => {
  const S = require('../.test-build/scoring');
  assert.strictEqual(S.award(1).total, 1);
  assert.strictEqual(S.award(S.PTS.gold).total, 3);
  assert.strictEqual(S.award(1, { streak: 5 }).total, 2);
  assert.strictEqual(S.award(1, { timeLeft: 5 }).total, 2);
  assert.strictEqual(S.award(2, { streak: 6, timeLeft: 3 }).total, 8);
  const b = new S.ScoreBook();
  b.record(S.award(2, { streak: 5, timeLeft: 4 }), { Baskets: 1, 'Swish bonus': 1 });
  b.record(S.award(1), { Baskets: 1 });
  assert.strictEqual(b.score, 9);
  assert.strictEqual(b.breakdown().reduce((a, x) => a + x.points, 0), 9, 'breakdown sums to score');
});

console.log(`\n${n} unit checks passed`);
