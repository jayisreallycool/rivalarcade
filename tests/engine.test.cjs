/* Game-server checks against the in-memory store (same transaction rules as Firestore). */
const assert = require('assert');
const { Engine, CONFIG, utcDay } = require('../.test-build/server/engine');
const { MemoryStore } = require('../.test-build/server/store');
const { getStarterAvatar } = require('../.test-build/cosmetics-catalog');
const { questsForDay } = require('../.test-build/quests');
const { ECONOMY, loginReward } = require('../.test-build/economy');
const { isoWeek, weeklyFor } = require('../.test-build/progression');
const { Social } = require('../.test-build/server/social');
const RR = require('../.test-build/rivalrank');

let t = Date.UTC(2026, 10, 5, 12, 0, 0);
const clock = { now: () => t };
const store = new MemoryStore();
const eng = new Engine(store, clock);
const so = new Social(eng);
const av = getStarterAvatar('neutral');
const adultOpts = { cashEnabled: true, country: 'US', region: 'US-CA' };
let checks = 0;
const ok = (name) => {
  checks++;
  console.log(`  ✓ ${name}`);
};
async function rejects(p, code) {
  try {
    await p;
  } catch (e) {
    assert.strictEqual(e.code ?? e.message, code);
    return;
  }
  throw new Error(`expected ${code}`);
}
async function signup(uid, phone, name, dob = '1995-04-02') {
  await eng.ensureUser(uid, phone, null);
  await eng.completeProfile(uid, name, dob, av);
  return eng.me(uid);
}
async function play(uid, cid, score, secs = 61) {
  const { runToken } = await eng.startContestRun(uid, cid);
  t += secs * 1000;
  return eng.submitContestScore(uid, runToken, score, { baskets: 3 });
}

(async () => {
  // accounts
  await rejects(eng.ensureUser('x', null, null), 'phone_required');
  let me = await signup('a', '+15550000001', 'Alice');
  assert.strictEqual(me.coins, CONFIG.signupCoins);
  await rejects(eng.ensureUser('b2', '+15550000001', null), 'phone_in_use');
  await rejects(eng.completeProfile('a', 'Alice', '1995-04-02', av), 'profile_exists');
  await eng.ensureUser('b', '+15550000002', null);
  await rejects(eng.completeProfile('b', 'alice', '1995-04-02', av), 'username_taken');
  await rejects(eng.completeProfile('b', 'Bo', '2020-01-01', av), 'invalid_username');
  await rejects(eng.completeProfile('b', 'Bobby', '2020-01-01', av), 'too_young');
  await eng.completeProfile('b', 'Bobby', '1990-01-01', av);
  ok('one account per phone, unique usernames, age gate, welcome coins once');

  await rejects(eng.startPractice('ghost', 'dunk-rush'), 'no_profile');
  await eng.ensureUser('np', '+15550000009', null);
  await rejects(eng.startPractice('np', 'dunk-rush'), 'profile_incomplete');
  ok('no play without a finished profile');

  // cosmetics
  const CAT = require('../.test-build/cosmetics-catalog').COSMETICS_CATALOG;
  const RARITY_BANDS = Object.fromEntries(Object.entries(require('../.test-build/cosmetics-catalog').RARITY).map(([k, v]) => [k, v.price]));
  const pricey = CAT.find((c) => !c.isUnlockedDefault && c.cost > 2000 && c.category === 'headwear');
  await rejects(eng.saveAvatar('a', { ...av, headwearId: pricey.id }), `item_not_owned:${pricey.id}`);
  const cheap = CAT.filter((c) => !c.isUnlockedDefault && c.cost > 0 && c.category === 'shoes').sort((x, y) => x.cost - y.cost)[0];
  assert.ok(cheap.cost <= CONFIG.signupCoins);
  await eng.buyItem('a', cheap.id);
  await rejects(eng.buyItem('a', cheap.id), 'already_owned');
  await eng.saveAvatar('a', { ...av, shoesId: cheap.id });
  me = await eng.me('a');
  assert.strictEqual(me.coins, CONFIG.signupCoins - cheap.cost);
  assert.strictEqual(me.avatar.shoesId, cheap.id);
  assert.strictEqual(me.wallet.lifetimeSpent, cheap.cost);
  assert.strictEqual(me.wallet.lifetimeEarned, CONFIG.signupCoins);
  const mythic = CAT.find((c) => c.rarity === 'mythic');
  await rejects(eng.buyItem('a', mythic.id), 'insufficient_funds');
  assert.strictEqual((await eng.me('a')).coins, CONFIG.signupCoins - cheap.cost);
  await rejects(eng.buyItem('a', CAT.find((c) => c.isUnlockedDefault && c.id !== 'none').id), 'not_for_sale');
  ok('buy and equip items; unowned items refused; no overdraft; lifetime spent tracked');

  // two purchases at once can't overspend: only one of two items the balance covers once
  const twoOf = CAT.filter((c) => !c.isUnlockedDefault && c.cost > 500 && c.cost <= 1000 && c.id !== cheap.id).slice(0, 2);
  await signup('race', '+15550000777', 'Racer');
  const raceStart = (await eng.me('race')).coins; // 1000: enough for one, not both
  const results = await Promise.allSettled(twoOf.map((it) => eng.buyItem('race', it.id)));
  const spent = twoOf.filter((_, i) => results[i].status === 'fulfilled').reduce((a, it) => a + it.cost, 0);
  const raced = await eng.me('race');
  assert.ok(raced.coins >= 0 && raced.coins === raceStart - spent);
  assert.ok(spent <= raceStart);
  assert.strictEqual(results.filter((x) => x.status === 'fulfilled').length, 1, 'exactly one purchase goes through');
  ok('concurrent purchases never overspend (atomic balance + inventory)');

  // limited-time items are enforced by the server, not just shown
  const limited = CAT.find((c) => !c.isUnlockedDefault && c.cost > 0 && c.cost <= 1000 && c.id !== cheap.id);
  limited.availableUntil = new Date(t - 1000).toISOString();
  await rejects(eng.buyItem('b', limited.id), 'no_longer_available');
  delete limited.availableUntil;
  ok('limited-time items stop selling when their window ends');

  // practice + anti-cheat
  let { runToken } = await eng.startPractice('a', 'dunk-rush');
  t += 2000;
  let r = await eng.submitPractice('a', runToken, 30, {});
  assert.strictEqual(r.flagged, 'too_fast');
  assert.strictEqual(r.coins, 0);
  ({ runToken } = await eng.startPractice('a', 'dunk-rush'));
  t += 61_000;
  r = await eng.submitPractice('a', runToken, 999, {});
  assert.strictEqual(r.flagged, 'over_max');
  ({ runToken } = await eng.startPractice('b', 'dunk-rush'));
  t += 61_000;
  r = await eng.submitPractice('b', runToken, 40, { baskets: 40 });
  assert.strictEqual(r.flagged, null);
  assert.ok(r.coins >= ECONOMY.practice.min && r.coins <= ECONOMY.practice.max && r.xp === 30);
  ({ runToken } = await eng.startPractice('b', 'dunk-rush'));
  t += 61_000;
  r = await eng.submitPractice('b', runToken, 1, {});
  assert.strictEqual(r.coins, 0, 'a near-empty run earns nothing');
  await rejects(eng.submitPractice('b', runToken, 40, {}), 'already_submitted');
  me = await eng.me('a');
  assert.ok(me.underReview);
  ok('practice pays capped coins; impossible / instant scores rejected and flagged; one submit per run');

  // h2h coins, async
  await signup('c', '+15550000003', 'Cara');
  await signup('d', '+15550000004', 'Dev');
  const { contestId: h1 } = await eng.joinContest('c', 'h2h', 'dunk-rush', 'coins', 0);
  await rejects(eng.joinContest('c', 'h2h', 'dunk-rush', 'coins', 25), 'bad_entry');
  await rejects(eng.joinContest('c', 'h2h', 'dunk-rush', 'coins', 33), 'bad_entry');
  await play('c', h1, 30);
  let m = await eng.match('c', h1);
  assert.strictEqual(m.status, 'waiting');
  const { contestId: h1b } = await eng.joinContest('d', 'h2h', 'dunk-rush', 'coins', 0);
  assert.strictEqual(h1b, h1, 'matched into the waiting contest');
  await rejects(eng.startContestRun('d', 'nope'), 'not_entered');
  await play('d', h1, 20);
  m = await eng.match('c', h1);
  assert.strictEqual(m.status, 'settled');
  assert.strictEqual(m.rank, 1);
  assert.strictEqual(m.payout, ECONOMY.h2h.win);
  assert.strictEqual(m.opponents[0].username, 'Dev');
  const c = await eng.me('c');
  const d = await eng.me('d');
  assert.strictEqual(c.coins, CONFIG.signupCoins + ECONOMY.h2h.win);
  assert.strictEqual(d.coins, CONFIG.signupCoins + ECONOMY.h2h.played);
  assert.ok(c.rating > 1200 && d.rating < 1200 && c.rating + d.rating === 2400);
  assert.strictEqual(c.wins, 1);
  assert.strictEqual(d.losses, 1);
  assert.strictEqual(await eng.settle(h1), false);
  await rejects(eng.startContestRun('c', h1), 'already_played');
  ok('async 1v1: free entry, matched, one attempt each, house-paid Rival Coins, Elo, idempotent settle');

  // tie → refunds
  const { contestId: h2 } = await eng.joinContest('c', 'h2h', 'neon-dash', 'coins', 0);
  await eng.joinContest('d', 'h2h', 'neon-dash', 'coins', 0);
  await play('c', h2, 25);
  await play('d', h2, 25);
  assert.strictEqual((await eng.me('c')).coins, c.coins + ECONOMY.h2h.tie);
  ok('1v1 tie pays both players the tie reward');

  // device peers are never matched; shared device flags
  await signup('e', '+15550000005', 'Eve');
  const hash = 'ab'.repeat(32);
  await eng.registerDevice('c', hash);
  await eng.registerDevice('e', hash);
  const { contestId: h3 } = await eng.joinContest('c', 'h2h', 'gem-surge', 'coins', 0);
  const { contestId: h4 } = await eng.joinContest('e', 'h2h', 'gem-surge', 'coins', 0);
  assert.notStrictEqual(h3, h4);
  await signup('f', '+15550000006', 'Finn');
  await eng.registerDevice('f', hash);
  await rejects(eng.joinContest('f', 'h2h', 'gem-surge', 'usd', 100, adultOpts), 'account_review');
  ok('accounts on the same device are never matched; 3+ accounts on a device are held');

  // unmatched → refunded at close
  const before = (await eng.me('e')).coins;
  t += 25 * 3_600_000;
  await eng.tick();
  assert.strictEqual((await eng.me('e')).coins, before);
  assert.strictEqual((await eng.match('e', h4)).status, 'cancelled');
  ok('a 1v1 that never finds an opponent is cancelled when it closes (nothing was staked)');

  // abandoned run: the opponent who never submits loses
  const { contestId: h5 } = await eng.joinContest('c', 'h2h', 'canopy-swing', 'coins', 0);
  await eng.joinContest('d', 'h2h', 'canopy-swing', 'coins', 0);
  await play('c', h5, 20, 30);
  await eng.startContestRun('d', h5);
  t += 3601_000;
  m = await eng.match('c', h5);
  assert.strictEqual(m.status, 'settled');
  assert.strictEqual(m.rank, 1);
  ok('an abandoned run counts as 0 so the finished player is paid');

  // cash
  await rejects(eng.joinContest('c', 'h2h', 'dunk-rush', 'usd', 100, { ...adultOpts, region: 'US-AZ' }), 'region_blocked');
  await rejects(eng.joinContest('c', 'h2h', 'dunk-rush', 'usd', 100, { ...adultOpts, cashEnabled: false }), 'cash_disabled');
  await rejects(eng.joinContest('c', 'h2h', 'dunk-rush', 'usd', 100, adultOpts), 'insufficient_funds');
  await signup('k', '+15550000010', 'Kid', utcDay(t - 16 * 365.25 * 86_400_000));
  await rejects(eng.joinContest('k', 'h2h', 'dunk-rush', 'usd', 100, adultOpts), 'underage');
  assert.deepStrictEqual(await eng.creditDeposit('c', 1000, 'cs_1'), { credited: true, cashCents: 1000 });
  assert.deepStrictEqual(await eng.creditDeposit('c', 1000, 'cs_1'), { credited: false, cashCents: 1000 });
  await eng.creditDeposit('d', 500, 'cs_2');
  const { contestId: cash } = await eng.joinContest('c', 'h2h', 'dunk-rush', 'usd', 500, adultOpts);
  await eng.joinContest('d', 'h2h', 'dunk-rush', 'usd', 500, adultOpts);
  await play('c', cash, 35);
  await play('d', cash, 22);
  assert.strictEqual((await eng.me('c')).cashCents, 500 + 900);
  assert.strictEqual((await eng.me('d')).cashCents, 0);
  ok('cash 1v1: location / age / funds checks, idempotent deposits, $9 prize from $5 + $5');

  // withdrawals
  await rejects(eng.requestWithdrawal('c', 600), 'id_not_verified');
  await eng.setKyc('c', 'verified', '1995-04-02');
  await rejects(eng.requestWithdrawal('c', 600), 'payouts_not_set_up');
  await eng.setStripe('c', { accountId: 'acct_1', payoutsEnabled: true });
  await rejects(eng.requestWithdrawal('c', 100), 'min_withdrawal');
  await rejects(eng.requestWithdrawal('c', 99_999), 'insufficient_funds');
  const w = await eng.requestWithdrawal('c', 600);
  assert.strictEqual((await eng.me('c')).cashCents, 800);
  await eng.finishWithdrawal(w, false, null, 'bank_error');
  assert.strictEqual((await eng.me('c')).cashCents, 1400);
  await eng.finishWithdrawal(w, false, null, 'bank_error');
  assert.strictEqual((await eng.me('c')).cashCents, 1400);
  await rejects(eng.requestWithdrawal('a', 600), 'id_not_verified');
  ok('withdrawals need ID + payouts; failed payouts are reversed exactly once');

  // deposit limits / self-exclusion
  await eng.setLimits('d', 2000, 0);
  assert.strictEqual((await eng.depositAllowance('d')).remaining, 1500);
  await eng.setLimits('d', 9000, 0);
  assert.strictEqual((await eng.me('d')).depositLimitCents, 2000);
  await eng.setLimits('d', null, 7);
  await rejects(eng.joinContest('d', 'h2h', 'dunk-rush', 'usd', 500, adultOpts), 'self_excluded');
  await eng.joinContest('d', 'h2h', 'dunk-rush', 'coins', 0);
  ok('deposit limits only go down; self-exclusion blocks paid entries');

  // arena 50/30/20 of 90%
  const names = ['g', 'h', 'i', 'j', 'l'];
  for (const [i, n] of names.entries()) await signup(n, `+1555000010${i}`, `Arena${n}`);
  let arena;
  for (const n of names) arena = (await eng.joinContest(n, 'arena', 'cyber-reflex', 'coins', 0)).contestId;
  for (const [i, n] of names.entries()) await play(n, arena, 50 - i * 5);
  const prizes = await Promise.all(names.map((n) => eng.me(n).then((x) => x.coins - CONFIG.signupCoins)));
  assert.deepStrictEqual(prizes, [35, 21, 14, 0, 0]);
  ok('5-player arena pays 1st/2nd/3rd from the house pool');

  // quests
  const day = utcDay(t);
  const qs = questsForDay(day);
  me = await eng.me('c');
  assert.strictEqual(me.quests.length, 4);
  const playThree = qs.find((q) => q.id === 'play-three');
  const notDone = me.quests.find((q) => !q.completed);
  if (notDone) await rejects(eng.claimQuest('c', notDone.id), 'quest_not_complete');
  const done = me.quests.find((q) => q.completed);
  if (done) {
    await eng.claimQuest('c', done.id);
    await rejects(eng.claimQuest('c', done.id), 'already_claimed');
  }
  await rejects(eng.claimQuest('c', 'nope'), 'unknown_quest');
  void playThree;
  ok('quests are measured on the server and claimed once');

  // season + vip
  await rejects(eng.claimSeason('z', 1, false), 'no_profile');
  me = await eng.me('c');
  if (me.xp >= 100) {
    await eng.claimSeason('c', 1, false);
    await rejects(eng.claimSeason('c', 1, false), 'already_claimed');
  }
  await rejects(eng.claimSeason('c', 1, true), 'not_vip');
  await rejects(eng.claimSeason('c', 5, false), 'tier_locked');
  ok('season rewards: locked by xp, VIP-only track, once each');

  // cups
  let cups = await eng.cups('c');
  assert.ok(cups.length >= 5);
  const free = cups.find((x) => x.entry === 0);
  await eng.joinCup('c', free.id);
  await rejects(eng.joinCup('c', free.id), 'already_joined');
  await eng.joinCup('d', free.id);
  await play('c', free.id, 40);
  await play('d', free.id, 45);
  cups = await eng.cups('c');
  const live = cups.find((x) => x.id === free.id);
  assert.strictEqual(live.top[0].username, 'Dev');
  t = live.closesAt + 1000;
  const dBefore = (await eng.me('d')).coins;
  await eng.tick();
  const dm = await eng.match('d', free.id);
  assert.strictEqual(dm.status, 'settled');
  assert.strictEqual(dm.rank, 1);
  assert.ok((await eng.me('d')).coins > dBefore);
  assert.ok((await eng.me('d')).inventory.includes(live.prizeItem));
  assert.strictEqual((await eng.cups('c')).find((x) => x.id === free.id), undefined);
  ok('cups: public standings, settle at close, winner gets coins + the prize item, next cup opens');

  // anti-farming: the same pair only earns from a few matches a day
  await signup('p1', '+15550000201', 'PairOne');
  await signup('p2', '+15550000202', 'PairTwo');
  const pairStart = (await eng.me('p1')).coins;
  for (let i = 0; i < ECONOMY.sameOpponentDaily + 1; i++) {
    const { contestId } = await eng.joinContest('p1', 'h2h', 'sky-stack', 'coins', 0);
    await eng.joinContest('p2', 'h2h', 'sky-stack', 'coins', 0);
    await play('p1', contestId, 20, 30);
    await play('p2', contestId, 5, 30);
  }
  assert.strictEqual((await eng.me('p1')).coins, pairStart + ECONOMY.h2h.win * ECONOMY.sameOpponentDaily);
  ok('repeat matches against the same opponent stop paying after the daily limit');

  // daily login streak
  await signup('lg', '+15550000301', 'Logger');
  const lg0 = (await eng.me('lg')).coins;
  assert.deepStrictEqual(await eng.claimLogin('lg'), { coins: loginReward(1), streak: 1 });
  await rejects(eng.claimLogin('lg'), 'already_claimed');
  t += 86_400_000;
  assert.deepStrictEqual(await eng.claimLogin('lg'), { coins: loginReward(2), streak: 2 });
  t += 2 * 86_400_000;
  assert.deepStrictEqual(await eng.claimLogin('lg'), { coins: loginReward(1), streak: 1 });
  assert.strictEqual((await eng.me('lg')).coins, lg0 + loginReward(1) * 2 + loginReward(2));
  ok('daily login reward: once a day, streak grows, missing a day resets it');

  // daily earning cap: automatic rewards trim, claims wait for tomorrow
  const capU = await store.get('users/lg');
  capU.daily = { ...capU.daily, day: utcDay(t), earned: ECONOMY.dailyCap - 5 };
  await store.run(async (tx) => tx.set('users/lg', capU));
  let run2 = await eng.startPractice('lg', 'dunk-rush');
  t += 61_000;
  r = await eng.submitPractice('lg', run2.runToken, 40, {});
  assert.ok(r.coins <= 5, 'practice trimmed to the cap');
  assert.strictEqual((await eng.me('lg')).wallet.remainingToday, 5 - r.coins);
  t += 86_400_000;
  ok('the daily earning cap trims automatic rewards');
  const capV = await store.get('users/lg');
  capV.daily = { ...capV.daily, day: utcDay(t), earned: ECONOMY.dailyCap };
  capV.login = { last: utcDay(t - 86_400_000), streak: 1 };
  await store.run(async (tx) => tx.set('users/lg', capV));
  await rejects(eng.claimLogin('lg'), 'daily_limit');
  t += 86_400_000;
  await eng.claimLogin('lg');
  ok('claims over the daily cap wait for the next day instead of being lost');

  // weekly challenges
  const wk = weeklyFor(isoWeek(t));
  await rejects(eng.claimWeekly('lg', wk[0].id), 'challenge_not_complete');
  const wu = await store.get('users/lg');
  wu.weekly = { week: isoWeek(t), runs: 99, contests: 99, h2hWins: 99, cupRuns: 99, quests: 99, days: ['1', '2', '3', '4', '5', '6'], claimed: [] };
  wu.daily = { ...wu.daily, day: utcDay(t), earned: 0 };
  await store.run(async (tx) => tx.set('users/lg', wu));
  const wBefore = (await eng.me('lg')).coins;
  await eng.claimWeekly('lg', wk[0].id);
  await rejects(eng.claimWeekly('lg', wk[0].id), 'already_claimed');
  await rejects(eng.claimWeekly('lg', 'nope'), 'unknown_challenge');
  assert.strictEqual((await eng.me('lg')).coins, wBefore + wk[0].reward);
  ok('weekly challenges: server-measured, claimed once');

  // achievements
  await rejects(eng.claimAchievement('lg', 'wins-1'), 'achievement_locked');
  const p1Before = (await eng.me('p1')).coins;
  await eng.claimAchievement('p1', 'wins-1');
  await rejects(eng.claimAchievement('p1', 'wins-1'), 'already_claimed');
  assert.strictEqual((await eng.me('p1')).coins, p1Before + 100);
  ok('achievements unlock from real stats and pay once');

  // lifetime totals for accounts from before the wallet tracked them come from the ledger
  const old = await store.get('users/c');
  delete old.rcEarned;
  delete old.rcSpent;
  await store.run(async (tx) => tx.set('users/c', old));
  const cw = (await eng.me('c')).wallet;
  assert.strictEqual(cw.lifetimeEarned - cw.lifetimeSpent, (await eng.me('c')).coins);
  ok('lifetime earned/spent migrate from the ledger; balances untouched');

  // RivalRank: 1v1 Elo moves rank, game rating, placement, season soft reset
  const pa = await eng.me('p1');
  assert.ok(pa.rank.rating > 1200 && pa.rank.gameRatings['sky-stack'] > 1200, 'winner gains rating');
  assert.strictEqual((await eng.me('p2')).rank.rating, 2400 - pa.rank.rating, 'zero-sum Elo');
  assert.strictEqual(pa.rank.placed, false);
  assert.strictEqual(pa.rank.placementLeft, RR.PLACEMENT_MATCHES - 4);
  assert.strictEqual(RR.rankFor(1200, 5).tier.name, 'Silver');
  assert.strictEqual(RR.rankFor(1900, 5).tier.name, 'Rival Elite');
  assert.strictEqual(RR.seasonReset(1600), 1400);
  assert.strictEqual(RR.levelFor(0).level, 1);
  assert.strictEqual(RR.levelFor(RR.xpForLevel(10)).level, 10);
  ok('RivalRank: Elo rating, per-game rating, placement, tiers, season reset, levels');

  // notifications: match results land in the inbox; read & clear
  let inbox = await so.notifications('p1');
  assert.ok(inbox.rows.some((n) => n.type === 'match') && inbox.unread > 0);
  await so.markRead('p1', 'all');
  assert.strictEqual((await so.notifications('p1')).unread, 0);
  await so.clearNotifications('p1');
  assert.strictEqual((await so.notifications('p1')).rows.length, 0);
  ok('notifications: match results, read state, clear');

  // friends: search, request, accept, achievement, block, remove
  const found = await so.search('p1', 'pairt');
  assert.ok(found.length === 1 && found[0].uid === 'p2');
  await so.requestFriend('p1', 'p2');
  await rejects(so.requestFriend('p1', 'p2'), 'already_requested');
  await rejects(so.respondFriend('p1', 'p2', true), 'no_request');
  assert.ok((await so.notifications('p2')).rows.some((n) => n.type === 'friend'));
  await so.respondFriend('p2', 'p1', true);
  assert.strictEqual((await so.friends('p1'))[0].status, 'friends');
  assert.strictEqual((await eng.me('p1')).friendsCount, 1);
  await eng.claimAchievement('p1', 'friends-1');
  const fb = await so.leaderboard('p1', 'friends');
  assert.deepStrictEqual(fb.map((r) => r.uid).sort(), ['p1', 'p2']);
  await so.block('p2', 'p1');
  assert.strictEqual((await eng.me('p1')).friendsCount, 0);
  await rejects(so.requestFriend('p1', 'p2'), 'not_found');
  await so.removeFriend('p2', 'p1');
  await so.requestFriend('p1', 'p2');
  ok('friends: search, request, accept, friends board, block, unblock');

  // friend challenges: only friends, private (not matchmade), accept → settles, decline → cancelled
  await so.respondFriend('p2', 'p1', true);
  await rejects(eng.challengeFriend('p1', 'lg', 'dunk-rush'), 'not_friends');
  await rejects(eng.challengeFriend('p1', 'p2', 'nope'), 'unknown_game');
  const { contestId: ch1 } = await eng.challengeFriend('p1', 'p2', 'neon-dash');
  // a stranger looking for a public 1v1 in the same game is never put into the private challenge
  const { contestId: pub } = await eng.joinContest('c', 'h2h', 'neon-dash', 'coins', 0);
  assert.notStrictEqual(pub, ch1);
  await rejects(eng.acceptChallenge('c', ch1), 'unknown_contest');
  const inbox2 = await eng.challenges('p2');
  assert.ok(inbox2.length === 1 && inbox2[0].contestId === ch1 && inbox2[0].fromName === 'PairOne');
  assert.ok((await so.notifications('p2')).rows.some((n) => n.type === 'challenge'));
  await eng.acceptChallenge('p2', ch1);
  assert.strictEqual((await eng.challenges('p2')).length, 0);
  await play('p1', ch1, 30, 30);
  await play('p2', ch1, 10, 30);
  const chm = await eng.match('p1', ch1);
  assert.strictEqual(chm.status, 'settled');
  assert.strictEqual(chm.rank, 1);
  const { contestId: ch2 } = await eng.challengeFriend('p2', 'p1', 'gem-surge');
  await eng.declineChallenge('p1', ch2);
  assert.strictEqual((await eng.match('p2', ch2)).status, 'cancelled');
  await rejects(eng.declineChallenge('p1', ch2), 'unknown_contest');
  ok('friend challenges: friends only, private, accept & settle, decline cancels');

  // live rooms: lobby → ready → synchronized start → live scores → settled result → rematch
  const room = await eng.createRoom('p1', 'neon-dash', 2, true);
  assert.ok(/^[A-HJ-NP-Z2-9]{6}$/.test(room.code));
  await rejects(eng.joinRoom('c', room.code), 'room_private');
  await eng.joinRoom('p2', room.code);
  await rejects(eng.startRoom('p2', room.code), 'host_only');
  await rejects(eng.startRoom('p1', room.code), 'not_all_ready');
  await eng.readyRoom('p2', room.code, true);
  const started = await eng.startRoom('p1', room.code);
  assert.ok(started.contestId && started.startAt === t + 5000);
  await rejects(eng.startContestRun('p1', started.contestId), 'not_started');
  t += 6000;
  const live1 = await eng.roomPulse('p1', room.code, 999999, false);
  assert.ok(live1.players.find((x) => x.uid === 'p1').score < 999999, 'live score clamped to what is possible');
  await play('p1', started.contestId, 25, 30);
  await play('p2', started.contestId, 12, 30);
  const fin = await eng.roomState('lg', room.code).catch((e) => e.code);
  assert.strictEqual(fin, 'room_private', 'non-friends cannot spectate a private room');
  const roomDone = await eng.roomState('p2', room.code);
  assert.ok(roomDone.result && roomDone.result.find((x) => x.uid === 'p1').rank === 1);
  const re = await eng.rematchRoom('p2', room.code);
  const re2 = await eng.rematchRoom('p1', room.code);
  assert.strictEqual(re2.code, re.code, 'both players land in the same rematch room');
  ok('live rooms: private lobby, ready check, synchronized start, clamped live scores, settled result, rematch');

  // live 1v1 fighting: real people only, matched while both are searching; messages between them
  await rejects(eng.joinContest('p1', 'h2h', 'street-clash', 'coins', 0), 'live_only');
  await rejects(eng.challengeFriend('p1', 'p2', 'street-clash'), 'live_only');
  await rejects(eng.quickMatch('p1', 'street-clash'), 'live_only');
  await rejects(eng.createRoom('p1', 'street-clash', 3, true), 'bad_size');
  assert.strictEqual((await eng.versusFind('p1', 'street-clash')).status, 'waiting');
  t += 1000;
  assert.strictEqual((await eng.versusFind('p1', 'street-clash')).status, 'waiting', 'nobody else is looking yet');
  const vs = await eng.versusFind('p2', 'street-clash');
  assert.strictEqual(vs.status, 'matched');
  const vs1 = await eng.versusFind('p1', 'street-clash');
  assert.ok(vs1.status === 'matched' && vs1.code === vs.code && vs1.contestId === vs.contestId, 'the waiting player finds the same room');
  const info = await eng.versusInfo('p2', vs.code);
  assert.strictEqual(info.host, 'p1', 'the player who waited hosts the fight');
  assert.deepStrictEqual(info.players.map((x) => x.uid), ['p1', 'p2']);
  await rejects(eng.versusInfo('c', vs.code), 'room_not_found');
  await eng.versusSync('p1', vs.code, [{ k: 'offer', sdp: 'x' }, { k: 'ice', c: 1 }], 0);
  const got = await eng.versusSync('p2', vs.code, [{ k: 'answer', sdp: 'y' }], 0);
  assert.deepStrictEqual(got.msgs.map((m) => m.d.k), ['offer', 'ice']);
  assert.strictEqual((await eng.versusSync('p2', vs.code, [], got.last)).msgs.length, 0, 'only new messages');
  assert.strictEqual((await eng.versusSync('p1', vs.code, [], 0)).msgs[0].d.k, 'answer');
  await rejects(eng.versusSync('c', vs.code, [], 0), 'room_not_found');
  t += 7000;
  await play('p1', vs.contestId, 140, 90);
  await play('p2', vs.contestId, 30, 90);
  assert.strictEqual((await eng.match('p1', vs.contestId)).rank, 1, 'live 1v1 settles like any 1v1');
  // stale searchers are never matched
  await eng.versusFind('c', 'street-clash');
  t += 10_000;
  assert.strictEqual((await eng.versusFind('p2', 'street-clash')).status, 'matched', 'still in the finished room until it closes');
  await eng.versusCancel('c');
  ok('live 1v1: real players only (no async/quick/challenge), queue pairing, host, signaling relay, settled result');

  // private profile: friends-only details
  await eng.setSettings('p2', { publicProfile: false, showActivity: true });
  assert.strictEqual((await so.profile('lg', 'p2')).private, true);
  assert.strictEqual((await so.profile('lg', 'p1')).private, false);
  ok('private profiles hide details from non-friends');

  // reports (rate limited) → admin review with role checks and audit log
  const rep = await so.report('lg', 'p1', 'cheating', 'too good', '');
  await rejects(so.report('lg', 'p1', 'nonsense', '', ''), 'bad_reason');
  await rejects(so.adminOverview('lg'), 'forbidden');
  await rejects(so.adminSetBan('lg', 'p1', true, 'x'), 'forbidden');
  process.env.ADMIN_UIDS = 'lg';
  const ov = await so.adminOverview('lg');
  assert.ok(ov.players >= 8 && ov.openReports === 1 && ov.rcEarned > 0);
  await so.adminResolveReport('lg', rep.id, 'reviewed, no action');
  assert.strictEqual((await so.adminReports('lg', 'open')).length, 0);
  await so.adminAdjustCoins('lg', 'p1', 250, 'support refund');
  await rejects(so.adminAdjustCoins('lg', 'p1', 250, ' '), 'reason_required');
  await so.adminSetBan('lg', 'p1', true, 'test');
  await rejects(eng.startPractice('p1', 'dunk-rush'), 'account_suspended');
  await so.adminSetBan('lg', 'p1', false, 'appeal');
  const log = await so.adminAudit('lg');
  assert.deepStrictEqual(log.map((x) => x.action).sort(), ['adjust_coins', 'resolve_report', 'restore', 'suspend']);
  // live operations: who's online and doing what; message, kick, timed suspension; player directory
  {
    const PR = require('../.test-build/server/presence');
    const s1 = 'liveliveliveliveliveli01';
    const s2 = 'liveliveliveliveliveli02';
    const s3 = 'liveliveliveliveliveli03';
    await PR.heartbeat(store, s1, 'p1', t, { t0: t - 60000, country: 'US', region: 'US-CA', city: 'Los Angeles', ip: '203.0.113.x', dev: 'iPhone · Safari', where: 'play', game: 'street-clash', mode: 'live-1v1', opp: 'Kai', rtt: 84 });
    await PR.heartbeat(store, s2, null, t, { country: 'GB', where: 'shop', rtt: 140 });
    await PR.heartbeat(store, s3, 'p2', t, { country: 'JP', where: 'wardrobe' });
    await rejects(so.adminLive('p3'), 'forbidden');
    const live = await so.adminLive('lg');
    const r1 = live.rows.find((r) => r.sid === s1);
    assert.ok(r1 && r1.name && r1.game === 'street-clash' && r1.mode === 'live-1v1' && r1.opp === 'Kai' && r1.rtt === 84 && r1.country === 'US' && r1.city === 'Los Angeles' && r1.dev.includes('iPhone') && r1.t0 === t - 60000, 'name, game, mode, opponent, latency, location, device, session start');
    assert.ok(live.rows.some((r) => r.sid === s2 && r.uid === null && r.name === null), 'guests are listed too');
    assert.strictEqual(PR.deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'), 'iPhone · Safari');
    assert.strictEqual(PR.maskIp('203.0.113.42'), '203.0.113.x');
    const act = PR.clientActivity({ t0: t - 5, w: 'shop', g: '../etc', m: 'duel', o: '<b>Kai</b>', rtt: 99999 }, t);
    assert.ok(act.where === 'shop' && act.game === null && act.opp === 'bKaib' && act.rtt === null, 'browser-sent activity is cleaned');
    // message: delivered once, with the next heartbeat
    await so.adminMessage('lg', { uid: 'p2' }, 'Welcome to the beta!');
    assert.strictEqual((await PR.heartbeat(store, s3, 'p2', t + 1000, { country: 'JP', where: 'wardrobe' })).msg.reason, 'Welcome to the beta!');
    assert.ok(!(await PR.heartbeat(store, s3, 'p2', t + 2000, { country: 'JP', where: 'wardrobe' })).msg, 'a message is delivered once');
    await rejects(so.adminMessage('lg', { uid: 'p2' }, 'x'), 'bad_message');
    // kick: the next heartbeat carries it, even if the player closed the app first
    await rejects(so.adminKick('lg', { sid: s2 }, ' '), 'reason_required');
    await rejects(so.adminKick('lg', { uid: 'lg' }, 'self'), 'bad_target');
    await so.adminKick('lg', { sid: s2 }, 'spamming');
    assert.ok((await so.adminLive('lg')).rows.find((r) => r.sid === s2).kickPending, 'pending kick shown');
    await PR.leave(store, s2);
    const k = await PR.heartbeat(store, s2, null, t + 3000);
    assert.strictEqual(k.kick && k.kick.reason, 'spamming');
    assert.ok(!(await so.adminLive('lg')).rows.some((r) => r.sid === s2), 'a kicked session leaves the list');
    await rejects(so.adminKick('lg', { uid: 'p9' }, 'not here'), 'not_online');
    // timed suspension: kicks every open session, blocks play, lifts itself when it runs out
    await rejects(so.adminSetBan('lg', 'lg', true, 'self'), 'bad_target');
    const b = await so.adminSetBan('lg', 'p1', true, 'toxic chat', 0.001);
    assert.strictEqual(b.kicked, 1, 'suspending kicks the player');
    assert.strictEqual((await PR.heartbeat(store, s1, 'p1', t + 4000)).kick.ban, true);
    await rejects(eng.startPractice('p1', 'dunk-rush'), 'account_suspended');
    const meB = await eng.me('p1');
    assert.ok(meB.banned && meB.banReason === 'toxic chat' && meB.banUntil === t + 3600, 'reason and end time reach the app');
    t += 5000;
    assert.ok(!(await eng.me('p1')).banned, 'a timed suspension lifts itself');
    assert.ok(!(await store.get('users/p1')).banned);
    // every player, a page at a time, sorted
    const dir = await so.adminPlayers('lg', 'rating', 0);
    assert.ok(dir.total >= 8 && dir.rows.length > 0 && dir.rows.every((r, i) => i === 0 || dir.rows[i - 1].rating >= r.rating), 'directory sorted by rating');
    const dirAll = await so.adminPlayers('lg', 'active', 0);
    const dirP2 = dirAll.rows.find((r) => r.uid === 'p2');
    assert.ok(dirP2 && dirP2.online && dirP2.where === 'wardrobe', 'online status and screen in the directory');
    const u2 = await so.adminUser('lg', 'p2');
    assert.ok(u2.sessions.length === 1 && u2.sessions[0].country === 'JP', 'player view shows their live session');
    ok('live players (who, doing what, where, latency, device); message once; kick (survives leaving); timed suspension kicks and lifts; directory');
  }
  // AI item studio: drafts from a brief, validated, then published to the store
  {
    const AI = require('../.test-build/server/ai-items');
    const CAT2 = require('../.test-build/server/catalog');
    const CATALOG = require('../.test-build/server/catalog');
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.GEMINI_API_KEY;
    await rejects(so.adminAiItems('p1', 'a cool hoodie', { count: 1 }), 'forbidden');
    await rejects(so.adminAiItems('lg', 'x', { count: 1 }), 'bad_prompt');
    const r = await so.adminAiItems('lg', 'neon cyber samurai hoodie, legendary, holographic', { count: 3, collection: 'Neon Drop' });
    assert.strictEqual(r.engine, 'builtin', 'no AI key: the built-in designer');
    assert.strictEqual(r.items.length, 3);
    assert.strictEqual(new Set(r.items.map((d) => d.id)).size, 3, 'unique ids');
    for (const d of r.items) {
      const [lo, hi] = RARITY_BANDS[d.rarity];
      assert.ok(d.category === 'shirt' && d.rarity === 'legendary' && d.cost >= lo && d.cost <= hi && d.collection === 'Neon Drop' && d.finish === 'holo', `draft follows the brief: ${JSON.stringify(d)}`);
      assert.ok(CATALOG.BUILT_IN.get(d.model)?.category === 'shirt' && /^#[0-9a-f]{6}$/.test(d.color) && /^#[0-9a-f]{6}$/.test(d.accentColor));
      assert.ok(!CATALOG.BUILT_IN.has(d.id));
    }
    const shoes = await so.adminAiItems('lg', 'toxic green and black hazard sneakers', { count: 1 });
    assert.ok(shoes.items[0].category === 'shoes' && shoes.items[0].color === '#16a34a' && shoes.items[0].accentColor === '#0d0d12', `slot and named colours from the brief, in order: ${JSON.stringify(shoes.items[0])}`);
    // Precision: every stated detail is built exactly, on every variation
    const SPEC = require('../.test-build/server/item-spec');
    const fang = await so.adminAiItems('lg', 'a red hoodie with gold trim and gold flames, chrome, legendary, call it Dragon Fang', { count: 3 });
    assert.deepStrictEqual(fang.items.map((d) => d.name), ['Dragon Fang', 'Dragon Fang II', 'Dragon Fang III']);
    for (const d of fang.items) assert.ok(d.category === 'shirt' && /hoodie/i.test(CATALOG.BUILT_IN.get(d.model).name) && d.color === '#e11d2a' && d.accentColor === '#f2c14e' && d.pattern === 'flames' && d.finish === 'chrome' && d.rarity === 'legendary' && !d.glowColor, `exact build: ${JSON.stringify(d)}`);
    assert.ok(fang.understood.includes('Accent: gold') && fang.understood.includes('Print: flames'), 'studio shows what it understood');
    const hi = await so.adminAiItems('lg', 'black and red high-tops with neon green laces that glow', { count: 1 });
    const h = hi.items[0];
    assert.ok(h.category === 'shoes' && /high-tops/i.test(CATALOG.BUILT_IN.get(h.model).name) && h.color === '#0d0d12' && h.accentColor === h.glowColor && h.finish === 'neon' && /laces/.test(h.description), `colour placement by role ("laces", "glow"): ${JSON.stringify(h)}`);
    const jog = await so.adminAiItems('lg', 'navy blue joggers with white stripes, matte, 2,500 coins', { count: 2 });
    for (const d of jog.items) assert.ok(d.pattern === 'stripes' && d.finish === 'matte' && d.cost === 2500 && d.rarity === 'uncommon' && d.color === '#1e3a8a', `price picks the rarity, print kept: ${JSON.stringify(d)}`);
    const nog = await so.adminAiItems('lg', 'white sneakers with #ff6600 soles, no glow', { count: 2 });
    for (const d of nog.items) assert.ok(d.accentColor === '#ff6600' && !d.glowColor && d.finish !== 'neon' && d.finish !== 'chrome', `hex colours, no glow, no surprise chrome: ${JSON.stringify(d)}`);
    assert.strictEqual((await so.adminAiItems('lg', 'make 2 dark purple bomber jackets with hex print', { count: 5 })).items.length, 2, 'a count in the request wins');
    assert.strictEqual((await so.adminAiItems('lg', 'priced at 9000 coins, sky blue cap', { count: 1 })).items[0].name.includes('Ice'), false, '"priced" is not the ice theme');
    // A sloppy AI reply is corrected to the request
    const locked = SPEC.enforceSpec({ name: 'Inferno', model: 'shirt_ronin_kimono', color: '#000000', accentColor: '#ff0000', glowColor: '#ff8800', pattern: 'camo', finish: 'holo', rarity: 'mythic' }, SPEC.parseSpec('a red hoodie with gold trim and gold flames, chrome, legendary, call it Dragon Fang'));
    assert.ok(locked.name === 'Dragon Fang' && locked.model === 'shirt_street_hoodie' && locked.color === '#e11d2a' && locked.pattern === 'flames' && locked.finish === 'chrome' && locked.rarity === 'legendary' && !locked.glowColor, `AI output locked to the request: ${JSON.stringify(locked)}`);
    // AI replies are validated: junk is fixed or dropped
    assert.strictEqual(AI.cleanDraft({ name: 'X' }, { count: 1 }, new Set(), Math.random), null);
    const fixed = AI.cleanDraft({ name: 'Glitch Runner', category: 'shirt', model: 'nope', color: 'red', cost: 99999999, rarity: 'epic', pattern: 'weird', finish: 'sparkly', palette: ['#ffffff', 'nope'] }, { count: 1 }, new Set(), () => 0.5);
    const [elo, ehi] = RARITY_BANDS.epic;
    assert.ok(fixed && /^#[0-9a-f]{6}$/.test(fixed.color) && fixed.pattern === 'solid' && fixed.finish === 'metal' && fixed.cost >= elo && fixed.cost <= ehi && CATALOG.BUILT_IN.get(fixed.model).category === 'shirt' && fixed.palette.length === 1);
    // publish one: colours, print and finish are stored, the prompt stays private, players can buy it
    const d = { ...r.items[0], pattern: 'circuit' };
    await so.adminCatalogSave('lg', { ...d, aiPrompt: 'neon cyber samurai hoodie' });
    const it = (await so.adminCatalog('lg')).find((x) => x.id === d.id);
    assert.ok(it && it.custom && it.pattern === 'circuit' && it.finish === 'holo' && it.accentColor === d.accentColor && it.palette.length >= 2 && it.collection === 'Neon Drop');
    const pub = CATALOG.publicCatalog(await CATALOG.loadCatalog(store, true));
    assert.ok(pub.some((x) => x.id === d.id) && !pub.some((x) => 'aiPrompt' in x), 'the brief is not sent to players');
    assert.ok((await CATALOG.catalogVersion(store)) >= t, 'catalog version moves (apps re-sync the shop)');
    await rejects(so.adminCatalogSave('lg', { ...d, id: 'ai_bad_print', pattern: 'plaid' }), 'bad_pattern');
    await rejects(so.adminCatalogSave('lg', { ...d, id: 'ai_bad_finish', finish: 'glitter' }), 'bad_finish');
    await so.adminAdjustCoins('lg', 'p2', d.cost, 'ai item test', String(d.cost));
    await eng.buyItem('p2', d.id);
    assert.ok((await eng.me('p2')).inventory.includes(d.id), 'a published AI item can be bought');
    // refine one draft over and over until it's right
    await rejects(so.adminAiRefine('p1', d, 'darker'), 'forbidden');
    const v2 = await so.adminAiRefine('lg', d, 'make it red with flames and more glow, rarer');
    assert.ok(v2.item.id === d.id && v2.item.color === '#e11d2a' && v2.item.pattern === 'flames' && v2.item.finish === 'neon' && v2.item.glowColor && v2.item.rarity === 'mythic', `refine applied: ${JSON.stringify(v2)}`);
    assert.ok(v2.changes.some((c) => c.startsWith('Main colour')) && v2.changes.some((c) => c.startsWith('Print → flames')) && v2.changes.some((c) => c.startsWith('Rarity')));
    const [mlo, mhi] = RARITY_BANDS.mythic;
    assert.ok(v2.item.cost >= mlo && v2.item.cost <= mhi, 'price follows the new rarity band');
    const v3 = await so.adminAiRefine('lg', v2.item, 'call it Dragon Fang Hoodie, a bit darker, cheaper');
    assert.ok(v3.item.name === 'Dragon Fang Hoodie' && v3.item.cost < v2.item.cost && v3.item.color !== v2.item.color, 'rename, darker, cheaper');
    const v4 = await so.adminAiRefine('lg', v3.item, 'turn it into sneakers');
    assert.ok(v4.item.category === 'shoes' && CATALOG.BUILT_IN.get(v4.item.model).category === 'shoes' && v4.item.id === d.id, 'slot change keeps the record id');
    const v5 = await so.adminAiRefine('lg', v4.item, 'hmm not sure');
    assert.ok(v5.note && v5.changes.length > 0, 'unclear requests still give a variation, with a hint');
    // Refining changes only what was asked
    const flames = await so.adminAiRefine('lg', v3.item, 'add stripes');
    assert.deepStrictEqual(flames.changes, ['Print → stripes'], `"add stripes" only changes the print: ${JSON.stringify(flames.changes)}`);
    const trim = await so.adminAiRefine('lg', v3.item, 'make the trim gold');
    assert.ok(trim.item.accentColor === '#f2c14e' && trim.item.color === v3.item.color && trim.changes.length === 1, `"make the trim gold" only touches the accent: ${JSON.stringify(trim.changes)}`);
    const named = await so.adminAiRefine('lg', v3.item, 'call it Night Shift');
    assert.deepStrictEqual(named.changes, ['Name → Night Shift'], 'a new name’s words are not instructions');
    const g2 = await so.adminAiRefine('lg', v2.item, 'more glow');
    assert.ok(g2.changes.length > 0 && g2.item.glowColor !== v2.item.glowColor, `more glow on a glowing item still does something: ${JSON.stringify(g2.changes)}`);
    const cheap = await so.adminAiRefine('lg', v2.item, 'price 2500');
    assert.ok(cheap.item.cost === mlo && /Mythic items sell for/.test(cheap.note ?? ''), `out-of-band price explained: ${cheap.note}`);
    await so.adminCatalogSave('lg', { ...v3.item });
    assert.strictEqual((await so.adminCatalog('lg')).find((x) => x.id === d.id).name, 'Dragon Fang Hoodie', 'publishing a refined version updates the live item');
    ok('AI item studio: built-in designer follows the brief, AI output validated, publish → store with colours/print/finish, brief kept private');
  }
  // immutable result record + moderation queue + leaderboard hold
  const res = await store.get(`results/${ch1}`);
  assert.ok(res && res.standings.length === 2 && res.standings.find((x) => x.uid === 'p1').rank === 1, 'result record written at settlement');
  let overwrote = true;
  await store.run(async (tx) => tx.create(`results/${ch1}`, { forged: true })).catch(() => (overwrote = false));
  assert.strictEqual(overwrote, false, 'result records are create-once');
  await rejects(so.adminSuspicious('p1'), 'forbidden');
  await so.adminModerate('lg', 'p2', 'flag', 'odd pattern');
  assert.ok((await so.adminSuspicious('lg')).some((x) => x.uid === 'p2' && x.riskFlags.includes('manual')));
  await so.adminModerate('lg', 'p1', 'hold', 'review results');
  assert.ok(!(await so.leaderboard('lg', 'wins')).some((r) => r.uid === 'p1'), 'held players leave the boards');
  await so.adminModerate('lg', 'p1', 'release', 'cleared');
  assert.ok((await so.leaderboard('lg', 'wins')).some((r) => r.uid === 'p1'));
  await so.adminModerate('lg', 'p2', 'clear', 'false alarm');
  assert.ok(!(await so.adminSuspicious('lg')).some((x) => x.uid === 'p2'));
  // marketplace administration: edit a built-in item, create a variant, retire, sales report
  await rejects(so.adminCatalogSave('p1', { id: 'x_item', name: 'X' }), 'forbidden');
  const cheapB = CAT.filter((c) => !c.isUnlockedDefault && c.cost > 0 && c.cost <= 1000).sort((x, y) => x.cost - y.cost)[0];
  await so.adminCatalogSave('lg', { id: cheapB.id, cost: 123, rarity: cheapB.rarity });
  await rejects(so.adminCatalogSave('lg', { id: 'bad id!' }), 'bad_id');
  await rejects(so.adminCatalogSave('lg', { id: 'winter_shades', name: 'Winter Shades', cost: 900, rarity: 'common', model: 'nope' }), 'bad_model');
  const shadesBase = CAT.find((c) => c.category === 'eyewear' && !c.isUnlockedDefault);
  await so.adminCatalogSave('lg', { id: 'winter_shades', name: 'Winter Shades', description: 'Frosted lenses.', cost: 900, rarity: 'uncommon', model: shadesBase.id, collection: 'Winter 2026' });
  await rejects(so.adminCatalogImage('lg', 'winter_shades', 'data:text/html;base64,PGI+'), 'bad_image');
  await so.adminCatalogImage('lg', 'winter_shades', 'data:image/png;base64,iVBORw0KGgo=');
  await so.adminAdjustCoins('lg', 'p2', 2000, 'test top-up');
  const buyer = (await eng.me('p2')).coins;
  await eng.buyItem('p2', cheapB.id);
  assert.strictEqual((await eng.me('p2')).coins, buyer - 123, 'admin price applies to purchases');
  await eng.buyItem('p2', 'winter_shades');
  const meN = await eng.me('p2');
  assert.ok(meN.inventory.includes('winter_shades') && meN.coins === buyer - 123 - 900);
  await eng.saveAvatar('p2', { ...meN.avatar, eyewearId: 'winter_shades' });
  await rejects(eng.saveAvatar('p2', { ...meN.avatar, eyewearId: 'not_owned_thing' }), 'item_not_owned:not_owned_thing');
  await so.adminCatalogRevert('lg', 'winter_shades');
  await rejects(eng.buyItem('p1', 'winter_shades'), 'no_longer_available');
  const sales = await so.adminSales('lg', 0, t + 1);
  assert.ok(sales.count >= 2 && sales.totals.some((x) => x.itemId === 'winter_shades' && x.rc === 900));
  const cat = await so.adminCatalog('lg');
  assert.ok(cat.find((x) => x.id === 'winter_shades').disabled && cat.find((x) => x.id === cheapB.id).cost === 123);
  await so.adminCatalogRevert('lg', cheapB.id);
  assert.strictEqual((await so.adminCatalog('lg')).find((x) => x.id === cheapB.id).cost, cheapB.cost, 'reset restores the built-in price');
  ok('marketplace admin: edit prices, create variant items with artwork, retire, server-priced purchases, sales report');

  // owner tools: big adjustments need confirmation; grant / revoke items; bulk pricing stays in band
  await rejects(so.adminAdjustCoins('lg', 'p2', 20_000, 'big grant'), 'confirm_required');
  await so.adminAdjustCoins('lg', 'p2', 20_000, 'big grant', '20000');
  const C = { SHOP_ITEMS: () => CAT.filter((c) => c.id !== 'none'), RARITY: require('../.test-build/cosmetics-catalog').RARITY };
  const giftId = C.SHOP_ITEMS().find((i) => i.rarity === 'legendary' && !(meN.inventory || []).includes(i.id)).id;
  await so.adminGrantItem('lg', 'p2', giftId, 'tournament prize');
  assert.ok((await eng.me('p2')).inventory.includes(giftId));
  await rejects(so.adminGrantItem('lg', 'p2', giftId, 'again'), 'already_owned');
  await rejects(so.adminGrantItem('lg', 'p2', 'no_such_item', 'x'), 'unknown_item');
  assert.ok((await so.notifications('p2')).rows.some((n) => n.type === 'gift' && n.ref === giftId));
  await so.adminRevokeItem('lg', 'p2', giftId, 'granted by mistake');
  assert.ok(!(await eng.me('p2')).inventory.includes(giftId));
  const epics = C.SHOP_ITEMS().filter((i) => i.rarity === 'epic').slice(0, 3).map((i) => i.id);
  const bulk = await so.adminCatalogBulk('lg', epics, 'percent', -90, 'flash sale');
  assert.strictEqual(bulk.updated, 3);
  assert.ok(bulk.changes.every((c) => c.to === C.RARITY.epic.price[0]), 'a deep sale stops at the rarity floor');
  await so.adminCatalogBulk('lg', epics, 'band', 100, 'back to premium');
  assert.ok((await so.adminCatalog('lg')).filter((x) => epics.includes(x.id)).every((x) => x.cost === C.RARITY.epic.price[1]));
  await so.adminCatalogBulk('lg', epics.slice(0, 1), 'retire', 0, 'rotate out');
  await rejects(eng.buyItem('p1', epics[0]), 'no_longer_available');
  await rejects(so.adminCatalogBulk('lg', epics, 'percent', -95, 'too deep'), 'bad_value');
  for (const id of epics) await so.adminCatalogRevert('lg', id);
  // broadcast + site notice
  const bc = await so.adminBroadcast('lg', 'Season 2 is live', 'New items in the shop.', 'all', false);
  assert.ok(bc.sent >= 8);
  assert.ok((await so.notifications('p1')).rows.some((n) => n.type === 'broadcast' && n.title === 'Season 2 is live'));
  await rejects(so.adminBroadcast('lg', 'Again', 'Too soon', 'all', false), 'broadcast_too_soon');
  await so.adminNotice('lg', 'Maintenance at 2am', 'warning', 2);
  assert.strictEqual((await eng.store.get('config/notice')).text, 'Maintenance at 2am');
  await so.adminNotice('lg', '', 'info', 1);
  assert.strictEqual(await eng.store.get('config/notice'), null);
  assert.ok((await so.adminAudit('lg', { action: 'grant' })).every((r) => r.action === 'grant_item'));
  // moderators: player tools only, never money, items or broadcasts
  process.env.MODERATOR_UIDS = 'p3';
  await so.adminSuspicious('p3');
  await so.adminModerate('p3', 'p2', 'hold', 'checking');
  await so.adminModerate('p3', 'p2', 'release', 'ok');
  await rejects(so.adminAdjustCoins('p3', 'p2', 10, 'nope'), 'forbidden_role');
  await rejects(so.adminGrantItem('p3', 'p2', giftId, 'nope'), 'forbidden_role');
  await rejects(so.adminCatalogBulk('p3', epics, 'set', 1, 'nope'), 'forbidden_role');
  await rejects(so.adminBroadcast('p3', 'x', 'y', 'all', false), 'forbidden_role');
  // the route gate: role per call, phone, fresh sign-in, origin
  const SEC = require('../.test-build/server/admin-security');
  const req = (h = {}) => new Request('https://rivalarcade.vercel.app/api/rpc', { method: 'POST', headers: h });
  const fresh = Math.floor(Date.now() / 1000) - 60;
  assert.strictEqual(SEC.adminGate(req(), { uid: 'lg', phone: '+15550000001', authTime: fresh }, 'adminCatalogBulk', 'https://rivalarcade.vercel.app').role, 'owner');
  assert.strictEqual(SEC.adminGate(req(), { uid: 'p3', phone: '+15550000003', authTime: fresh }, 'adminUser', 'https://rivalarcade.vercel.app').role, 'moderator');
  assert.throws(() => SEC.adminGate(req(), { uid: 'p3', phone: '+15550000003', authTime: fresh }, 'adminAdjustCoins', 'https://rivalarcade.vercel.app'), /forbidden_role/);
  assert.throws(() => SEC.adminGate(req(), { uid: 'p1', phone: '+15550000002', authTime: fresh }, 'adminOverview', 'https://rivalarcade.vercel.app'), /forbidden/);
  assert.throws(() => SEC.adminGate(req(), { uid: 'lg', phone: null, authTime: fresh }, 'adminOverview', 'https://rivalarcade.vercel.app'), /admin_needs_phone/);
  assert.throws(() => SEC.adminGate(req(), { uid: 'lg', phone: '+15550000001', authTime: fresh - 13 * 3600 }, 'adminOverview', 'https://rivalarcade.vercel.app'), /reauth_required/);
  assert.throws(() => SEC.adminGate(req({ origin: 'https://evil.example' }), { uid: 'lg', phone: '+15550000001', authTime: fresh }, 'adminOverview', 'https://rivalarcade.vercel.app'), /bad_origin/);
  process.env.ADMIN_IP_ALLOWLIST = '10.0.0.1';
  assert.throws(() => SEC.adminGate(req({ 'x-real-ip': '10.0.0.2' }), { uid: 'lg', phone: '+15550000001', authTime: fresh }, 'adminOverview', 'https://rivalarcade.vercel.app'), /ip_not_allowed/);
  SEC.adminGate(req({ 'x-real-ip': '10.0.0.1' }), { uid: 'lg', phone: '+15550000001', authTime: fresh }, 'adminOverview', 'https://rivalarcade.vercel.app');
  delete process.env.ADMIN_IP_ALLOWLIST;
  delete process.env.MODERATOR_UIDS;
  ok('admin console: owner/moderator roles, route gate (phone, fresh sign-in, origin, IP), item grants, bulk pricing in band, broadcasts, site notice');

  // guest progress → new account: once, within a day, capped, no second welcome bonus
  await signup('gnew', '+15550009901', 'FreshFromGuest');
  const allItems = C.SHOP_ITEMS();
  const gCheap = allItems.filter((i) => !i.isUnlockedDefault && i.rarity === 'common').slice(0, 2).map((i) => i.id);
  const gPricey = allItems.find((i) => i.rarity === 'mythic').id;
  const gBefore = (await eng.me('gnew')).coins;
  const carried = await so.claimGuestProgress('gnew', { coins: 1_000_000, inventory: [...gCheap, gPricey, 'not_real'], xp: 99_999 });
  const spentOnItems = gCheap.reduce((a, id) => a + allItems.find((i) => i.id === id).cost, 0);
  assert.strictEqual(carried.items, 2, 'gCheap items fit the budget, the mythic and unknown ids do not');
  assert.strictEqual(carried.coins, 5000 - spentOnItems, 'coins fill the rest of the 5,000 RC budget');
  assert.strictEqual(carried.xp, 2000);
  const gme = await eng.me('gnew');
  assert.strictEqual(gme.coins, gBefore + carried.coins);
  assert.ok(gCheap.every((id) => gme.inventory.includes(id)) && !gme.inventory.includes(gPricey));
  await rejects(so.claimGuestProgress('gnew', { coins: 5000, inventory: [], xp: 0 }), 'already_claimed');
  await signup('gsmall', '+15550009902', 'SmallGuest');
  const small = await so.claimGuestProgress('gsmall', { coins: 1200, inventory: [], xp: 50 });
  assert.deepStrictEqual(small, { coins: 200, items: 0, xp: 50 }, 'the guest welcome bonus is not paid twice');
  await rejects(so.claimGuestProgress('p1', { coins: 3000, inventory: [], xp: 0 }), 'claim_window_closed');
  // hardening: uploads must really be images; test sign-in can't switch on next to real credentials
  const svgAsPng = 'data:image/png;base64,' + Buffer.from('<svg onload="alert(1)"></svg>').toString('base64');
  await rejects(so.adminCatalogImage('lg', gCheap[0], svgAsPng), 'bad_image');
  const realPng = 'data:image/png;base64,' + Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString('base64');
  await so.adminCatalogImage('lg', gCheap[0], realPng);
  const BK = require('../.test-build/server/backend');
  process.env.FIREBASE_SERVICE_ACCOUNT = '{}';
  assert.strictEqual(BK.testBackend(), false, 'test backend refuses to run beside real credentials');
  delete process.env.FIREBASE_SERVICE_ACCOUNT;
  assert.ok(BK.safeEqual('Bearer abc', 'Bearer abc') && !BK.safeEqual('Bearer abd', 'Bearer abc') && !BK.safeEqual('x', 'Bearer abc'));
  ok('guest progress carries to a new account once, capped at 5,000 RC + 2,000 XP, only within a day');

  // ---- AI providers: key detection, clear errors, model fallback (fetch is faked)
  process.env.ADMIN_UIDS = 'lg,lg2';
  process.env.MODERATOR_UIDS = 'mod1';
  {
    const AI = require('../.test-build/server/ai-items');
    const CAT2 = require('../.test-build/server/catalog');
    const realFetch = global.fetch;
    const calls = [];
    const reply = (status, json) => ({ status, ok: status < 300, json: async () => json });
    try {
      for (const k of ['ANTHROPIC_API_KEY', 'CLAUDE_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_AI_API_KEY', 'GOOGLE_API_KEY', 'AI_ITEM_MODEL']) delete process.env[k];
      assert.strictEqual(AI.aiEngine(), 'builtin');
      const none = await so.adminAiStatus('lg');
      assert.ok(!none.ok && /No AI key/.test(none.fix), 'no key: says how to add one');
      await rejects(so.adminAiStatus('mod1'), 'forbidden_role');
      // an OpenAI key pasted (with quotes + spaces) into ANTHROPIC_API_KEY goes to OpenAI
      process.env.ANTHROPIC_API_KEY = '  "sk-proj-abcdefghijklmnopqrstuvwxyz0123"  ';
      assert.strictEqual(AI.aiKeys()[0].provider, 'openai');
      assert.ok(AI.aiKeys()[0].misfiled && AI.aiKeys()[0].key === 'sk-proj-abcdefghijklmnopqrstuvwxyz0123', 'misfiled key cleaned + recognised');
      global.fetch = async (url, init) => {
        calls.push([url, JSON.parse(init.body)]);
        return reply(200, { choices: [{ message: { content: '{"ok":true}' } }] });
      };
      const viaOpenAI = await so.adminAiStatus('lg');
      assert.ok(viaOpenAI.ok && viaOpenAI.provider === 'openai' && /openai\.com/.test(calls[0][0]), 'misfiled OpenAI key works');
      // a real Anthropic key that's rejected → plain fix
      process.env.ANTHROPIC_API_KEY = 'sk-ant-api03-bad';
      calls.length = 0;
      global.fetch = async (url, init) => {
        calls.push([url, JSON.parse(init.body)]);
        return reply(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } });
      };
      const bad = await so.adminAiStatus('lg');
      assert.ok(!bad.ok && /rejected the API key in ANTHROPIC_API_KEY/.test(bad.fix) && calls.length === 1, `rejected key: clear fix, no pointless retries (${bad.fix})`);
      // model not on the account → falls back to the next model; temperature rejected → retried without
      calls.length = 0;
      global.fetch = async (url, init) => {
        const b = JSON.parse(init.body);
        calls.push([url, b]);
        if (b.model === 'claude-opus-5-5') return reply(404, { error: { type: 'not_found_error', message: 'model: claude-opus-5-5' } });
        if ('temperature' in b) return reply(400, { error: { message: 'temperature is not supported for this model' } });
        return reply(200, { content: [{ type: 'text', text: '{"ok":true}' }] });
      };
      const fb = await so.adminAiStatus('lg');
      assert.ok(fb.ok && fb.model === 'claude-sonnet-5-5' && calls.some((c) => !('temperature' in c[1])), `model fallback + temperature retry (${fb.model})`);
      // no credit → the studio still builds exactly what was asked, and reports why
      global.fetch = async () => reply(400, { error: { message: 'Your credit balance is too low to access the Anthropic API.' } });
      const noCredit = await so.adminAiItems('lg2', 'black hoodie with gold trim, epic, call it Night Owl', { count: 1 });
      assert.ok(noCredit.engine === 'builtin' && /no credit/.test(noCredit.aiError) && noCredit.items[0].name === 'Night Owl' && noCredit.items[0].accentColor === '#f2c14e', 'AI failure: exact build anyway + the reason');
      // a working AI reply is used, and locked to the request
      global.fetch = async () => reply(200, { content: [{ type: 'text', text: JSON.stringify({ items: [{ name: 'Wrong', description: 'An item.', category: 'shirt', model: 'shirt_basic_tee', color: '#000000', accentColor: '#ffffff', pattern: 'camo', finish: 'holo', rarity: 'common', cost: 100 }] }) }] });
      const good = await so.adminAiItems('lg2', 'black hoodie with gold trim, epic, call it Night Owl', { count: 1 });
      assert.ok(good.engine === 'claude' && !good.aiError && good.items[0].name === 'Night Owl' && good.items[0].rarity === 'epic' && good.items[0].accentColor === '#f2c14e' && /hoodie/i.test(CAT2.BUILT_IN.get(good.items[0].model).name), 'AI reply used + locked to the request');
    } finally {
      global.fetch = realFetch;
      delete process.env.ANTHROPIC_API_KEY;
    }
  }
  // ---- Google Analytics settings (no network: just config + validation + access)
  {
    const GA = require('../.test-build/server/ga');
    GA.clearGaCache();
    const d0 = await so.adminAnalytics('lg', 7, false);
    assert.ok(d0.ga.tag && d0.ga.settings.measurementId === 'G-546HXFX1TY' && d0.ga.settings.source.measurementId === 'default' && !d0.ga.data && typeof d0.live.online === 'number', 'analytics: built-in GA tag on, reports not connected, our live numbers');
    assert.ok(d0.ga.settings.adsId === 'AW-992993721' && d0.ga.settings.source.adsId === 'default', 'Google Ads tag on by default');
    assert.deepStrictEqual(await GA.gaTagIds(null), { ga: 'G-546HXFX1TY', ads: 'AW-992993721' });
    await rejects(so.adminAnalyticsConfig('lg', { adsId: 'GTM-123' }), 'bad_ads_id');
    await so.adminAnalytics('mod1', 7, true);
    await rejects(so.adminAnalyticsConfig('mod1', { measurementId: 'G-ABC1234' }), 'forbidden_role');
    await rejects(so.adminAnalytics('nobody', 7, false), 'forbidden');
    await rejects(so.adminAnalyticsConfig('lg', { measurementId: 'UA-123' }), 'bad_measurement_id');
    await rejects(so.adminAnalyticsConfig('lg', { propertyId: 'G-ABC' }), 'bad_property_id');
    await rejects(so.adminAnalyticsConfig('lg', { serviceAccount: '{"client_email":"x@y.com"}' }), 'bad_service_account');
    const fakeKey = JSON.stringify({ type: 'service_account', client_email: 'ga-reader@my-proj.iam.gserviceaccount.com', private_key: '-----BEGIN PRIVATE KEY-----\nMIIB\n-----END PRIVATE KEY-----\n' });
    const saved = await so.adminAnalyticsConfig('lg', { measurementId: 'g-abc1234xyz', propertyId: 'properties/123456789', serviceAccount: fakeKey });
    assert.ok(saved.measurementId === 'G-ABC1234XYZ' && saved.propertyId === '123456789' && saved.clientEmail === 'ga-reader@my-proj.iam.gserviceaccount.com' && saved.source.key === 'console' && !('key' in saved) && !JSON.stringify(saved).includes('PRIVATE'), 'analytics settings saved; key write-only');
    assert.strictEqual(await GA.gaMeasurementId(store), 'G-ABC1234XYZ', 'tag ID served to pages');
    process.env.GA_MEASUREMENT_ID = 'G-ENVWINS1';
    GA.clearGaCache();
    assert.strictEqual(await GA.gaMeasurementId(store), 'G-ENVWINS1', 'env var wins');
    delete process.env.GA_MEASUREMENT_ID;
    // the Data API path end to end, with a real signed JWT and a fake Google
    {
      const { generateKeyPairSync, createVerify } = require('node:crypto');
      const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
      const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
      await so.adminAnalyticsConfig('lg', { serviceAccount: Buffer.from(JSON.stringify({ type: 'service_account', client_email: 'reader@proj.iam.gserviceaccount.com', private_key: pem })).toString('base64') });
      const realFetch = global.fetch;
      const seen = [];
      const row = (dims, mets) => ({ dimensionValues: dims.map((value) => ({ value })), metricValues: mets.map((v) => ({ value: String(v) })) });
      global.fetch = async (url, init) => {
        seen.push(String(url));
        if (String(url).includes('oauth2')) {
          const jwt = new URLSearchParams(init.body).get('assertion').split('.');
          const v = createVerify('RSA-SHA256');
          v.update(`${jwt[0]}.${jwt[1]}`);
          const okSig = v.verify(publicKey, Buffer.from(jwt[2].replace(/-/g, '+').replace(/_/g, '/'), 'base64'));
          const claim = JSON.parse(Buffer.from(jwt[1], 'base64').toString());
          if (!okSig || claim.iss !== 'reader@proj.iam.gserviceaccount.com' || !/analytics\.readonly/.test(claim.scope)) return { ok: false, status: 400, json: async () => ({ error: 'invalid_grant' }) };
          return { ok: true, status: 200, json: async () => ({ access_token: 'tok', expires_in: 3600 }) };
        }
        assert.ok(/properties\/123456789:run/.test(url) && init.headers.authorization === 'Bearer tok');
        const b = JSON.parse(init.body);
        const dim = b.dimensions?.[0]?.name;
        const json = String(url).includes('Realtime')
          ? !dim ? { rows: [row([], [7])] } : dim === 'minutesAgo' ? { rows: [row(['0'], [3]), row(['5'], [2])] } : dim === 'eventName' ? { rows: [row(['game_start'], [12])] } : { rows: [row(['United States'], [5]), row(['Canada'], [2])] }
          : !dim ? { rows: [row([], [120, 80, 150, 900, 36000, 4000])] } : dim === 'date' ? { rows: [row(['20261121'], [40, 300]), row(['20261122'], [80, 600])] } : { rows: [row(['/play'], [500, 90])] };
        return { ok: true, status: 200, json: async () => json };
      };
      try {
        GA.clearGaCache();
        const dash = await so.adminAnalytics('lg', 28, false);
        assert.ok(!dash.ga.error, JSON.stringify(dash.ga.error));
        assert.strictEqual(dash.ga.realtime.active, 7);
        assert.strictEqual(dash.ga.realtime.byMinute[29], 3);
        assert.strictEqual(dash.ga.realtime.byMinute[24], 2);
        assert.deepStrictEqual(dash.ga.realtime.countries[0], { name: 'United States', users: 5 });
        assert.deepStrictEqual(dash.ga.report.totals, { users: 120, newUsers: 80, sessions: 150, views: 900, engagementSec: 36000, events: 4000 });
        assert.strictEqual(dash.ga.report.daily.length, 2);
        assert.deepStrictEqual(dash.ga.report.pages[0], { name: '/play', views: 500, users: 90 });
        const n0 = seen.length;
        await so.adminAnalytics('lg', 28, true);
        assert.strictEqual(seen.length, n0, 'realtime cached for 20 s (no extra Google calls)');
        // no access → plain fix
        GA.clearGaCache();
        global.fetch = async (url) => (String(url).includes('oauth2') ? { ok: true, status: 200, json: async () => ({ access_token: 'tok', expires_in: 3600 }) } : { ok: false, status: 403, json: async () => ({ error: { message: 'User does not have sufficient permissions for this property.' } }) });
        const denied = await so.adminAnalytics('lg', 7, false);
        assert.ok(denied.ga.error.kind === 'permission' && /Viewer/.test(denied.ga.error.fix), 'no property access → tells you to add the service account as Viewer');
        GA.clearGaCache();
        global.fetch = async (url) => (String(url).includes('oauth2') ? { ok: true, status: 200, json: async () => ({ access_token: 'tok', expires_in: 3600 }) } : { ok: false, status: 403, json: async () => ({ error: { status: 'PERMISSION_DENIED', message: 'Google Analytics Data API has not been used in project 501777083388 before or it is disabled. Enable it by visiting https://console.developers.google.com/apis/api/analyticsdata.googleapis.com/overview?project=501777083388 then retry.' } }) });
        const off = await so.adminAnalytics('lg', 7, false);
        assert.ok(off.ga.error.kind === 'api_disabled' && /turned off/.test(off.ga.error.fix) && off.ga.error.link.endsWith('?project=501777083388'), 'API turned off → says so, with an Enable link for that project');
      } finally {
        global.fetch = realFetch;
      }
    }
    // tag health: browsers' reports counted per hour, shown in the dashboard
    {
      const t = Date.UTC(2026, 10, 22, 21, 30);
      await GA.recordTagHealth(store, { loaded: true, sent: true, page: '/' }, t);
      await GA.recordTagHealth(store, { loaded: true, sent: false, page: '/maintenance' }, t + 60_000);
      await GA.recordTagHealth(store, { loaded: false, sent: false, page: '/' }, t + 120_000);
      await GA.recordTagHealth(store, { loaded: true, sent: true, page: '/' }, t - 3_600_000 * 3);
      const th = await GA.tagHealth(store, t + 600_000);
      assert.deepStrictEqual(th.lastHour, { hour: '2026-11-22T21', loads: 3, loaded: 2, sent: 1, lock: 1 });
      assert.deepStrictEqual(th.day, { loads: 4, loaded: 3, sent: 2, lock: 1 });
      assert.strictEqual(th.hours.length, 24);
    }
    const cleared = await so.adminAnalyticsConfig('lg', { clearKey: true });
    assert.ok(cleared.source.key === 'none' && cleared.adsId === 'AW-992993721', 'key removed; Ads kept');
    const adsOff = await so.adminAnalyticsConfig('lg', { adsId: '' });
    assert.ok(adsOff.adsId === '' && (await GA.gaTagIds(store)).ads === '', 'Ads can be switched off');
    await so.adminAnalyticsConfig('lg', { adsId: 'aw-992993721' });
    const gaOff = await so.adminAnalyticsConfig('lg', { measurementId: '' });
    assert.ok(gaOff.measurementId === '' && (await GA.gaTagIds(store)).ga === '', 'GA can be switched off');
    await so.adminAnalyticsConfig('lg', { measurementId: 'G-546HXFX1TY' });
    GA.clearGaCache();
  }
  delete process.env.MODERATOR_UIDS;

  delete process.env.ADMIN_UIDS;
  ok('reports, admin role checks, suspend/restore, coin adjustment, audit log, AI provider errors, analytics settings');
  ok('immutable result records; moderation queue; manual flags; leaderboard holds');

  // boards
  for (const b of ['rating', 'peak', 'wins', 'streak', 'xp', 'weekly', 'monthly', 'game:sky-stack']) {
    const rows = await so.leaderboard('p1', b);
    assert.ok(rows.every((r, i) => i === 0 || rows[i - 1].value >= r.value), `${b} sorted`);
  }
  assert.ok((await so.leaderboard('p1', 'wins')).some((r) => r.uid === 'p1'));
  await rejects(so.leaderboard('p1', 'game:nope'), 'bad_board');
  ok('leaderboards: season, all-time, wins, streak, XP, weekly, monthly, per-game');

  // leaderboard & bans
  const lb = await eng.leaderboard();
  assert.ok(lb.length > 3 && lb[0].rating >= lb[1].rating);
  assert.ok(!('phone' in lb[0]));
  await eng.setBan('d', true, 'test');
  await rejects(eng.startPractice('d', 'dunk-rush'), 'account_suspended');
  assert.ok(!(await eng.leaderboard()).some((p) => p.uid === 'd'));
  ok('leaderboard is public-safe and drops banned players');

  // privacy: export everything, then delete the account (name, phone and friendships released)
  await signup('del1', '+15550000901', 'Leaver');
  await so.requestFriend('del1', 'p1');
  await so.respondFriend('p1', 'del1', true);
  const before1 = (await eng.me('p1')).friendsCount;
  const dump = await so.exportData('del1');
  assert.ok(dump.account.username === 'Leaver' && dump.transactions.length >= 1 && dump.friends.length === 1 && !('devices' in dump.account));
  await rejects(so.deleteAccount('del1', 'nope', async () => {}), 'confirm_username');
  let authDeleted = false;
  await so.deleteAccount('del1', 'leaver', async () => {
    authDeleted = true;
  });
  assert.ok(authDeleted);
  assert.strictEqual(await store.get('public/del1'), null);
  assert.ok(![...store.docs.keys()].some((k) => k.startsWith('users/del1/')), 'subcollections removed');
  assert.strictEqual((await eng.me('p1')).friendsCount, before1 - 1);
  assert.strictEqual(await store.get('users/p1/friends/del1'), null);
  await signup('new1', '+15550000901', 'Leaver'); // name and phone are free again
  ok('data export; account deletion removes profile, history, friendships, name & phone, and the sign-in');

  // a Neon Dash run that crashes out early (all shields lost) is legitimate, not "too fast"
  {
    const { judgeRun } = require('../.test-build/server/engine');
    assert.strictEqual(judgeRun('neon-dash', 12, 0, 15_000, 0), null, 'early crash-out accepted');
    assert.ok(judgeRun('neon-dash', 400, 0, 15_000, 0), 'impossible rate still rejected');
    assert.strictEqual(judgeRun('cyber-reflex', 20, 0, 15_000, 0), 'too_fast', 'fixed-clock games still need the full round');
    ok('fair-play: early Neon Dash crash-outs accepted; impossible rates and short fixed-clock rounds rejected');
  }

  // change phone number: verified new number moves to the same account; in-use numbers refused
  {
    const u0 = await store.get('users/p2');
    const oldPhone = u0.phone;
    const newPhone = '+15559871234';
    const otherPhone = (await store.get('users/p1')).phone;
    await assert.rejects(eng.ensureUser('p2', otherPhone, null), /phone_in_use/, 'cannot take another player’s number');
    const u1 = await eng.ensureUser('p2', newPhone, null);
    assert.strictEqual(u1.phone, newPhone);
    assert.strictEqual(u1.coins, u0.coins, 'coins kept');
    assert.strictEqual(u1.username, u0.username, 'account kept');
    assert.strictEqual((await store.get(`phones/${newPhone}`)).uid, 'p2', 'new number indexed');
    assert.strictEqual(await store.get(`phones/${oldPhone}`), null, 'old number released');
    const notes = await store.query('users/p2/notifications', { limit: 200 });
    assert.ok(notes.some((n) => n.data.type === 'security' && n.data.body.includes('1234')), 'player is told');
    await eng.ensureUser('p2', oldPhone, null); // put it back for the rest of the tests
    ok('change phone number: same account, old number released, other players’ numbers refused, player notified');
  }

  // Lucky Spin: every 5 hours, server-picked, odds as published, boosts double rewards
  {
    const S = require('../.test-build/spin');
    assert.strictEqual(S.SPIN_TOTAL_WEIGHT, 1000, 'odds add up to 100%');
    const hits = S.SPIN_SEGMENTS.map(() => 0);
    for (let r = 0; r < 1000; r++) hits[S.pickSegment(r)]++;
    assert.deepStrictEqual(hits, S.SPIN_SEGMENTS.map((s) => s.weight), 'each segment wins exactly its published share');
    await signup('spin1', '+15550007001', 'Spinner');
    const me0 = await eng.me('spin1');
    assert.ok(me0.spin.ready, 'a new player can spin straight away');
    let res = await eng.spin('spin1');
    while (res.respin) res = await eng.spin('spin1'); // a respin is free and immediate
    assert.ok(S.SPIN_SEGMENTS[res.index].id === res.segment);
    await rejects(eng.spin('spin1'), 'spin_not_ready');
    t += 4 * 3_600_000;
    await rejects(eng.spin('spin1'), 'spin_not_ready', 'still locked after 4 hours');
    t += 3_600_000 + 1000;
    const seen = new Set();
    for (let k = 0; k < 40; k++) {
      let r = await eng.spin('spin1');
      seen.add(r.segment);
      while (r.respin) (r = await eng.spin('spin1')), seen.add(r.segment);
      const m = await eng.me('spin1');
      assert.ok(!m.spin.ready && m.spin.nextAt === t + S.SPIN_COOLDOWN_MS, 'next spin in exactly 5 hours');
      t += S.SPIN_COOLDOWN_MS;
      await eng.store.run(async (tx) => {
        const u = await tx.get('users/spin1');
        u.rate = {};
        tx.set('users/spin1', u);
      });
    }
    assert.ok(seen.size >= 5, `results vary (${[...seen].join(', ')})`);
    // boosts: 2x coins doubles a quest-style reward, 2x XP doubles run XP; both expire
    await eng.store.run(async (tx) => {
      const u = await tx.get('users/spin1');
      u.boosts = { coins2x: t + 90 * 60_000, xp2x: t + 90 * 60_000 };
      u.shields = 1;
      tx.set('users/spin1', u);
    });
    const before = await eng.me('spin1');
    assert.ok(before.boosts.coins2x > t && before.boosts.xp2x > t && before.shields === 1);
    const login = await eng.claimLogin('spin1').catch(() => null);
    const after = await eng.me('spin1');
    if (login) assert.strictEqual(after.coins - before.coins, login.coins * 2, '2x Coins doubles rewards');
    const xp0 = after.xp;
    const { runToken } = await eng.startPractice('spin1', 'dunk-rush');
    t += 61_000;
    await eng.submitPractice('spin1', runToken, 5, {});
    assert.strictEqual((await eng.me('spin1')).xp - xp0, 60, '2x XP doubles run XP (30 → 60)');
    t += 2 * 3_600_000;
    const late = await eng.me('spin1');
    assert.strictEqual(late.boosts.coins2x, 0, 'boosts expire');
    ok('Lucky Spin: every 5 h, free respins, published odds exact, 2x coins / 2x XP boosts that expire');
  }

  // players online: live heartbeats from every open app (guests too); leaving drops off at once
  {
    const PR = require('../.test-build/server/presence');
    const now = Date.now();
    const base = await PR.onlineCount(store, now, true);
    const sids = ['aaaaaaaaaaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbbbbbbbbbb', 'cccccccccccccccccccccccc'];
    assert.strictEqual((await PR.heartbeat(store, sids[0], 'p1', now)).online, base + 1, 'the arriving player is counted straight away');
    await PR.heartbeat(store, sids[1], null, now);
    await PR.heartbeat(store, sids[2], null, now);
    assert.strictEqual(await PR.onlineCount(store, now + 6000, true), base + 3, 'guests count too');
    await PR.heartbeat(store, sids[0], 'p1', now + 30_000);
    assert.strictEqual(await PR.onlineCount(store, now + 30_000, true), base + 3, 'a repeat heartbeat is the same player');
    await PR.leave(store, sids[1]);
    assert.strictEqual(await PR.onlineCount(store, now + 30_000, true), base + 2, 'closing the app drops off immediately');
    assert.strictEqual(await PR.onlineCount(store, now + PR.WINDOW_MS + 1000, true), base + 1, 'a silent device drops off after the window; the one still beating stays');
    assert.strictEqual(await PR.onlineCount(store, now + 30_000 + PR.WINDOW_MS + 1000, true), base, 'and everyone is gone once heartbeats stop');
    assert.ok(!PR.validSid('short') && !PR.validSid('../../users/p1') && PR.validSid(sids[0]));
    await PR.heartbeat(store, 'dddddddddddddddddddddddd', null, now - 2 * 3_600_000);
    assert.ok((await PR.sweepPresence(store, now)) >= 1, 'old sessions are cleaned up');
    ok('players online: heartbeats from signed-in players and guests, leave drops off, silent devices time out');
  }

  // winners ticker: outright winners with a prize are announced (newest first), with score and prize
  {
    const { recentAnnouncements } = require('../.test-build/server/engine');
    const anns = await recentAnnouncements(store, 50);
    assert.ok(anns.length > 0, 'wins were announced');
    assert.ok(anns.every((a, i) => i === 0 || anns[i - 1].at >= a.at), 'newest first');
    assert.ok(anns.every((a) => a.username && a.gameId && a.score > 0 && a.prize >= 0 && ['1v1', 'Arena', 'Cup', 'Live room', 'Challenge'].includes(a.type)), 'player, game type, game, score and prize');
    const resultsWon = [...store.docs.keys()].filter((k) => /^results\/[^/]+$/.test(k)).length;
    assert.ok(anns.length <= resultsWon, 'at most one announcement per settled contest');
    for (const a of anns) {
      const u = (await store.query('users', { where: [['username', '==', a.username]], limit: 1 }))[0]?.data;
      assert.ok(!u || (!u.hold && u.settings?.publicProfile !== false), 'held or private players are never announced');
    }
    ok('winners ticker: one announcement per outright win, newest first, never held/private players');
  }

  // device push: queued with the notification, sent after commit, dead devices dropped
  {
    const PUSH = require('../.test-build/server/push');
    const { notify } = require('../.test-build/server/engine');
    const sub = (n) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/dev${n}xxxxxxxxxxxx`, keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } });
    const earlier = await PUSH.flushPush(store, null, 500); // matches, challenges, invites, friend requests from the tests above
    assert.ok(earlier.queued > 0, 'earlier flows queued pushes');
    assert.ok(![...store.docs.keys()].some((k) => k.startsWith('pushOutbox/') && k.includes('lvl_')), 'level-ups stay in-app');
    assert.throws(() => PUSH.cleanSubscription({ ...sub(1), endpoint: 'https://evil.example.com/x' }), /bad_subscription/);
    assert.throws(() => PUSH.cleanSubscription({ ...sub(1), endpoint: 'http://fcm.googleapis.com/x' }), /bad_subscription/);
    await PUSH.subscribe(store, 'p1', sub(1), 'test', t);
    await PUSH.subscribe(store, 'p1', sub(2), 'test', t);
    await PUSH.subscribe(store, 'p1', sub(1), 'test', t + 1); // same device again: no duplicate
    assert.strictEqual(await PUSH.deviceCount(store, 'p1'), 2);
    await store.run(async (tx) => {
      notify(tx, 'p1', { type: 'room', title: 'Invite', body: 'room ABCDEF', ref: 'ABCDEF', push: true }, t, 'n_push');
      notify(tx, 'p1', { type: 'level', title: 'Level up', body: 'quiet' }, t, 'n_quiet');
    });
    assert.strictEqual((await store.get('users/p1/notifications/n_push')).push, undefined);
    const sent = [];
    const r1 = await PUSH.flushPush(store, async (s, p) => {
      sent.push([s.endpoint, p]);
      if (s.endpoint.includes('dev2')) return 'gone';
    });
    assert.strictEqual(r1.queued, 1, 'only push-marked notifications are queued');
    assert.strictEqual(sent.length, 2);
    assert.strictEqual(sent[0][1].url, '/?room=ABCDEF');
    assert.strictEqual(await PUSH.deviceCount(store, 'p1'), 1, 'unsubscribed device removed');
    assert.strictEqual((await PUSH.flushPush(store, async () => {})).queued, 0, 'outbox drained, nothing sent twice');
    await PUSH.unsubscribe(store, 'p1', sub(1).endpoint);
    assert.strictEqual(await PUSH.deviceCount(store, 'p1'), 0);
    ok('device push: queued in the same transaction, sent once, dead devices removed, push hosts only');
  }

  // Quick Match
  {
    // clear open free duels from earlier checks so pairing is deterministic
    for (const [k, v] of [...store.docs.entries()]) if (k.startsWith('contests/') && k.split('/').length === 2 && v.openKey) store.docs.set(k, { ...v, openKey: null });
    const setRating = async (uid, r) => {
      const u = await store.get(`users/${uid}`);
      store.docs.set(`users/${uid}`, { ...u, rating: r });
    };
    await signup('qm1', '+15550301001', 'QuickOne');
    await signup('qm2', '+15550301002', 'QuickTwo');
    await signup('qm3', '+15550301003', 'QuickThree');
    await setRating('qm1', 1300);
    await setRating('qm2', 1350);
    await setRating('qm3', 2400);
    const first = await eng.quickMatch('qm1', 'neon-dash');
    assert.strictEqual(first.found, false, 'nobody waiting → opens a duel');
    assert.strictEqual(first.gameId, 'neon-dash', 'in the preferred game');
    const far = await eng.quickMatch('qm3');
    assert.strictEqual(far.found, false, 'a 2400 player is not paired with a 1300 player');
    const second = await eng.quickMatch('qm2');
    assert.ok(second.found && second.contestId === first.contestId, 'the closest-rated waiting rival is taken');
    assert.strictEqual(second.rival.username, 'QuickOne');
    const c = await store.get(`contests/${first.contestId}`);
    assert.strictEqual(c.status, 'full');
    assert.deepStrictEqual(c.players.sort(), ['qm1', 'qm2']);
    await rejects(eng.quickMatch('qm1', 'no-such-game'), 'unknown_game');
    ok('quick match: pairs closest-rated waiting rival across games, opens a duel otherwise, never wide skill gaps');
  }

  // referrals
  {
    const REF = require('../.test-build/server/referrals');
    await signup('rf1', '+15550302001', 'Inviter');
    await signup('rf2', '+15550302002', 'Invitee');
    await signup('rf3', '+15550302003', 'SameDevice');
    const info = await REF.referralInfo(store, 'rf1', t);
    assert.ok(/^[A-HJ-KM-NP-Z2-9]{6}$/.test(info.code), 'short, unambiguous code');
    assert.strictEqual((await REF.referralInfo(store, 'rf1', t)).code, info.code, 'code is stable');
    await rejects(REF.redeemReferral(store, 'rf1', info.code, t), 'own_code');
    await rejects(REF.redeemReferral(store, 'rf2', 'ZZZZZZ', t), 'bad_code');
    const before = (await store.get('users/rf2')).coins;
    const r = await REF.redeemReferral(store, 'rf2', info.code, t);
    assert.strictEqual(r.inviter, 'Inviter');
    assert.strictEqual((await store.get('users/rf2')).coins, before + REF.WELCOME_RC, 'welcome bonus');
    await rejects(REF.redeemReferral(store, 'rf2', info.code, t), 'already_referred');
    const u3 = await store.get('users/rf3');
    const u1 = await store.get('users/rf1');
    store.docs.set('users/rf3', { ...u3, devices: ['dev-shared'] });
    store.docs.set('users/rf1', { ...u1, devices: [...u1.devices, 'dev-shared'] });
    await rejects(REF.redeemReferral(store, 'rf3', info.code, t), 'same_device');
    await rejects(REF.redeemReferral(store, 'a', info.code, t + 30 * 86400_000), 'too_late');
    // progress: inviter paid at the 3rd game, once
    const coins0 = (await store.get('users/rf1')).coins;
    assert.strictEqual((await REF.referralProgress(store, 'rf2', t)).rewarded, false);
    assert.strictEqual((await REF.referralProgress(store, 'rf2', t)).rewarded, false);
    const paid = await REF.referralProgress(store, 'rf2', t);
    assert.ok(paid.rewarded && paid.coins === REF.INVITER_RC, 'inviter rewarded after 3 games');
    assert.strictEqual((await store.get('users/rf1')).coins, coins0 + REF.INVITER_RC);
    assert.ok((await store.get('users/rf1')).inventory.includes(REF.LINK_ITEM) && (await store.get('users/rf2')).inventory.includes(REF.LINK_ITEM), 'both get the invite-only banner');
    assert.strictEqual(await REF.referralProgress(store, 'rf2', t), null, 'never paid twice');
    assert.strictEqual((await REF.referralInfo(store, 'rf1', t)).rewarded, 1);
    await rejects(eng.buyItem('rf3', REF.ALLY_ITEM), 'not_for_sale');
    ok('referrals: welcome bonus, inviter paid once after 3 games, invite-only items, self/same-device/late/duplicate blocked');
  }

  // crews + friends' activity feed
  {
    const { Crews, CREATE_COST, MAX_MEMBERS } = require('../.test-build/server/crews');
    const cr = new Crews(store, () => t);
    await signup('cw1', '+15550303001', 'CrewBoss');
    await signup('cw2', '+15550303002', 'CrewMate');
    await signup('cw3', '+15550303003', 'Outsider');
    const give = async (uid, n) => {
      const u = await store.get(`users/${uid}`);
      store.docs.set(`users/${uid}`, { ...u, coins: u.coins + n, rcEarned: (u.rcEarned ?? 0) + n });
    };
    await give('cw1', 5000);
    await rejects(cr.create('cw1', { name: '<b>', tag: 'X', color: '#fff' }), 'bad_crew_name');
    const before = (await store.get('users/cw1')).coins;
    const { id } = await cr.create('cw1', { name: 'Night Owls', tag: 'owl', color: '#22d3ee', about: 'late games', open: false });
    assert.strictEqual((await store.get('users/cw1')).coins, before - CREATE_COST, 'creating a crew costs coins');
    await give('cw3', 5000);
    await rejects(cr.create('cw3', { name: 'night owls', tag: 'NO' }), 'crew_name_taken');
    await rejects(cr.join('cw2', id, null), 'crew_invite_only');
    const info = await cr.info('cw1');
    assert.strictEqual(info.crew.tag, 'OWL');
    await cr.join('cw2', null, info.crew.code);
    await rejects(cr.join('cw2', id, null).then(() => cr.create('cw2', { name: 'Other', tag: 'OT' })), 'already_in_crew');
    // points: 3 per 1v1 win + 1 per match
    const u2 = await store.get('users/cw2');
    const { isoWeek } = require('../.test-build/progression');
    store.docs.set('users/cw2', { ...u2, weekly: { week: isoWeek(t), runs: 0, contests: 4, h2hWins: 2, cupRuns: 1, quests: 0, days: [], claimed: [] } });
    const i2 = await cr.info('cw2');
    assert.strictEqual(i2.crew.points, 11, 'crew points from members this week');
    assert.strictEqual(i2.members[0].username, 'CrewMate', 'members ranked by points');
    assert.strictEqual(i2.crew.code, i2.crew.isMember ? i2.crew.code : null);
    assert.strictEqual((await cr.info('cw3', id)).crew.code, null, 'invite code hidden from outsiders');
    assert.strictEqual((await cr.board())[0].id, id, 'crew leaderboard');
    assert.strictEqual((await cr.search('nig'))[0].name, 'Night Owls');
    await rejects(cr.leave('cw2', 'cw1'), 'forbidden');
    await cr.leave('cw1');
    assert.strictEqual((await cr.info('cw2')).crew.owner, 'cw2', 'ownership passes on when the owner leaves');
    assert.deepStrictEqual(await cr.leave('cw2'), { closed: true }, 'last member closes the crew');
    assert.strictEqual(await store.get(`crews/${id}`), null);
    ok(`crews: create (${CREATE_COST} RC), invite-only codes, weekly points, board, search, kick rules, owner hand-off (max ${MAX_MEMBERS})`);

    // activity feed: only friends, only shared
    const ENG = require('../.test-build/server/engine');
    await store.run(async (tx) => ENG.activity(tx, await tx.get('users/cw1'), 'win', 'won a 1v1 in Neon Dash', t, 'w1'));
    await so.requestFriend('cw2', 'cw1');
    await so.respondFriend('cw1', 'cw2', true);
    assert.strictEqual((await so.feed('cw2'))[0].text, 'won a 1v1 in Neon Dash', 'friends see each other’s activity');
    assert.strictEqual((await so.feed('cw3')).length, 0, 'non-friends see nothing');
    await eng.setSettings('cw1', { publicProfile: true, showActivity: false, reminders: true });
    await store.run(async (tx) => ENG.activity(tx, await tx.get('users/cw1'), 'win', 'hidden', t + 1, 'w2'));
    assert.ok(!(await so.feed('cw2')).some((a) => a.text === 'hidden'), 'sharing off → nothing new is posted');
    ok('activity feed: friends only, respects the share-activity setting');
  }

  // knockout brackets
  {
    const BR = require('../.test-build/server/brackets');
    const br = new BR.Brackets(eng);
    const ids = [];
    for (let i = 0; i < 8; i++) {
      const id = `ko${i}`;
      await signup(id, `+1555030400${i}`, `Knock${i}`);
      const u = await store.get(`users/${id}`);
      store.docs.set(`users/${id}`, { ...u, rating: 1200 + i * 50 });
      ids.push(id);
    }
    for (let i = 0; i < 7; i++) assert.strictEqual((await br.join(ids[i])).started, false);
    await rejects(br.join(ids[0]), 'already_in_knockout');
    await br.leave(ids[6]);
    await br.join(ids[6]);
    const r = await br.join(ids[7]);
    assert.ok(r.started, 'starts when 8 have joined');
    let v = await br.view('ko7');
    assert.strictEqual(v.bracket.rounds[0].length, 4);
    assert.deepStrictEqual([v.bracket.rounds[0][0].a.username, v.bracket.rounds[0][0].b.username], ['Knock7', 'Knock0'], 'seed 1 meets seed 8');
    assert.ok(v.bracket.rounds[0][0].canPlay, 'my quarter-final is ready to play');
    // play rounds: the lower-rated player wins every match (upsets!), except one no-show (higher seed advances)
    const playRound = async (round, noShow) => {
      const b = (await br.view('ko0')).bracket;
      for (const m of b.rounds[round]) {
        const lo = m.a.rating < m.b.rating ? m.a.uid : m.b.uid;
        const hi = lo === m.a.uid ? m.b.uid : m.a.uid;
        if (noShow && m === b.rounds[round][0]) continue; // nobody plays this one
        await play(lo, m.contestId, 50);
        await play(hi, m.contestId, 10);
      }
      if (noShow) {
        t += BR.ROUND_HOURS * 3600_000 + 1000;
        await eng.tick();
      }
      return br.sweep();
    };
    assert.strictEqual(await playRound(0, true), 1, 'quarter-finals done → semis open');
    v = await br.view('ko0');
    assert.strictEqual(v.bracket.round, 1);
    assert.strictEqual(v.bracket.rounds[0][0].winner, 'ko7', 'no-show → higher seed advances');
    assert.strictEqual(await br.sweep(), 0, 'nothing moves while a round is in progress');
    await playRound(1, false);
    const coins = Object.fromEntries(await Promise.all(ids.map(async (id) => [id, (await store.get(`users/${id}`)).coins])));
    await playRound(2, false);
    v = await br.view('ko0');
    assert.strictEqual(v.bracket.status, 'done');
    const champ = (await br.view('ko0')).bracket.rounds[2][0].winner;
    assert.ok((await store.get(`users/${champ}`)).coins - coins[champ] >= BR.CHAMPION_RC, 'champion gets the prize');
    const ru = v.bracket.rounds[2][0].a.uid === champ ? v.bracket.rounds[2][0].b.uid : v.bracket.rounds[2][0].a.uid;
    assert.ok((await store.get(`users/${ru}`)).coins - coins[ru] >= BR.RUNNER_UP_RC, 'runner-up paid');
    assert.strictEqual((await br.join('ko3')).started, false, 'players can enter the next knockout');
    ok('knockout: 8-player seeded bracket, async rounds, upsets, no-show → higher seed, prizes, rejoin');
  }

  const ENG_putUser = require('../.test-build/server/engine').putUser;
  // coin packs (real money → RC) + global per-game rankings
  {
    const CP = require('../.test-build/coin-packs');
    await signup('cp1', '+15550305001', 'Buyer');
    const u0 = await store.get('users/cp1');
    store.docs.set('users/cp1', { ...u0, dob: '1990-01-01' });
    const vault = CP.packById('pack_1999');
    const bal0 = (await store.get('users/cp1')).coins;
    const r1 = await eng.creditCoinPack('cp1', 'pack_1999', 'cs_1', 1999);
    assert.strictEqual(r1.coins, vault.coins + Math.round(vault.coins * CP.FIRST_BONUS_PCT / 100), 'first purchase gets the bonus');
    assert.strictEqual((await eng.creditCoinPack('cp1', 'pack_1999', 'cs_1', 1999)).credited, false, 'webhook retries never credit twice');
    const r2 = await eng.creditCoinPack('cp1', 'pack_099', 'cs_2', 99);
    assert.strictEqual(r2.coins, 1000, 'bonus only once');
    let u = await store.get('users/cp1');
    assert.strictEqual(u.coins, bal0 + r1.coins + r2.coins);
    assert.ok(u.boosts.xp2x > t, 'pack boosts applied');
    await rejects(eng.creditCoinPack('cp1', 'pack_9999', 'cs_3', 99), 'bad_amount');
    const k = await eng.creditCoinPack('cp1', 'pack_9999', 'cs_4', 9999);
    u = await store.get('users/cp1');
    assert.ok(u.inventory.includes(CP.PATRON_ITEM) && u.shields >= 3, 'Kingpin includes the exclusive banner + shields');
    await rejects(eng.buyItem('cp1', CP.PATRON_ITEM), 'not_for_sale');
    // daily limit ($500): 99.99 ×… already 120.97 today
    for (let i = 0; i < 3; i++) await eng.creditCoinPack('cp1', 'pack_9999', `cs_l${i}`, 9999);
    await rejects(eng.coinPackAllowed('cp1', 'pack_9999'), 'purchase_limit');
    // minors: $50 per 30 days
    await signup('cp2', '+15550305002', 'YoungOne');
    const m = await store.get('users/cp2');
    store.docs.set('users/cp2', { ...m, dob: new Date(t - 15 * 365.25 * 86400_000).toISOString().slice(0, 10) });
    await eng.coinPackAllowed('cp2', 'pack_4999');
    await eng.creditCoinPack('cp2', 'pack_4999', 'cs_m1', 4999);
    await rejects(eng.coinPackAllowed('cp2', 'pack_599'), 'purchase_limit_minor');
    // refund claws coins back and removes the exclusive item
    const before = (await store.get('users/cp1')).coins;
    await eng.reverseCoinPack('cs_4', 'refund');
    u = await store.get('users/cp1');
    assert.strictEqual(u.coins, before - k.coins, 'refund takes the coins back');
    assert.ok(!u.inventory.includes(CP.PATRON_ITEM), 'and the exclusive item');
    assert.strictEqual((await eng.reverseCoinPack('cs_4', 'refund')).reversed, false, 'only once');
    ok('coin packs: server prices, first-purchase bonus once, idempotent, extras, spending limits (adult/minor), refunds');

    // per-game rankings by best score
    const scores = { rk1: 900, rk2: 1500, rk3: 1500, rk4: 300, rk5: 1200 };
    let n = 0;
    for (const [id, sc] of Object.entries(scores)) {
      await signup(id, `+1555030600${n++}`, `Ranker${id}`);
      await store.run(async (tx) => {
        const x = await tx.get(`users/${id}`);
        x.highScores = { ...x.highScores, 'beat-tiles': sc };
        ENG_putUser(tx, x, t);
      });
    }
    const tops = await so.gameTops();
    assert.deepStrictEqual(tops['beat-tiles'].map((p) => p.score), [1500, 1500, 1200], 'top 3 for the game');
    const rk = await so.gameRanking('rk4', 'beat-tiles', 0);
    const mine = rk.rows.filter((r) => r.username.startsWith('Ranker'));
    assert.deepStrictEqual(mine.map((r) => r.score), [1500, 1500, 1200, 900, 300], 'everyone, best first');
    assert.strictEqual(mine[0].place, mine[1].place, 'equal scores share a place');
    assert.strictEqual(rk.me.score, 300);
    assert.strictEqual(rk.me.place, rk.total, 'my own place');
    await rejects(so.gameRanking('rk4', 'nope', 0), 'bad_board');
    ok('game rankings: top 3 per game, full descending list, shared places, my place');
  }

  // match recordings (replays) for coin PvP matches
  {
    process.env.RA_TEST_BACKEND = 'memory';
    const RP = require('../.test-build/server/replays');
    await signup('rp1', '+15550307001', 'Recorder1');
    await signup('rp2', '+15550307002', 'Recorder2');
    for (const [k, v] of [...store.docs.entries()]) if (k.startsWith('contests/') && k.split('/').length === 2 && v.openKey) store.docs.set(k, { ...v, openKey: null });
    const { contestId } = await eng.joinContest('rp1', 'h2h', 'beat-tiles', 'coins', 0);
    const r1 = await eng.startContestRun('rp1', contestId);
    const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(200, 1)]);
    await rejects(RP.saveVideo(store, 'rp1', r1.runToken, webm, 'video/webm', t), 'run_not_finished');
    t += 61_000;
    await eng.submitContestScore('rp1', r1.runToken, 30, {});
    await RP.saveTimeline(store, 'rp1', r1.runToken, [0, 5, 12, 20, 26, 999], 5000, t);
    await RP.saveVideo(store, 'rp1', r1.runToken, webm, 'video/webm', t);
    await rejects(RP.saveVideo(store, 'rp1', r1.runToken, webm, 'video/webm', t), 'already_uploaded');
    await rejects(RP.saveVideo(store, 'rp2', r1.runToken, webm, 'video/webm', t), 'unknown_run');
    await rejects(RP.saveTimeline(store, 'rp2', r1.runToken, [1], 1, t), 'unknown_run');
    let v = await RP.viewReplays(store, 'rp1', contestId);
    assert.ok(v.recordable && !v.settled && v.players.length === 1, 'before the rival plays you only see your own run');
    assert.strictEqual(v.players[0].timeline[v.players[0].timeline.length - 1], 30, 'timeline ends on the verified score');
    assert.ok(v.players[0].video.url, 'own video available right away');
    // rival joins + plays → settled → both visible
    const j2 = await eng.joinContest('rp2', 'h2h', 'beat-tiles', 'coins', 0);
    assert.strictEqual(j2.contestId, contestId);
    await rejects(RP.viewReplays(store, 'rp3x', contestId), 'not_found');
    const r2 = await eng.startContestRun('rp2', contestId);
    t += 61_000;
    await eng.submitContestScore('rp2', r2.runToken, 18, {});
    await RP.saveTimeline(store, 'rp2', r2.runToken, [0, 9, 18], 3000, t);
    v = await RP.viewReplays(store, 'rp2', contestId);
    assert.ok(v.settled && v.players.length === 2, 'after settling both runs are visible');
    assert.strictEqual(v.players[0].username, 'Recorder1', 'winner first');
    // not recorded: practice (training)
    const pr = await eng.startPractice('rp1', 'sky-stack');
    t += 61_000;
    await eng.submitPractice('rp1', pr.runToken, 5, {});
    await rejects(RP.saveTimeline(store, 'rp1', pr.runToken, [1], 1, t), 'unknown_run');
    await rejects(RP.saveVideo(store, 'rp1', r1.runToken, Buffer.alloc(300), 'video/webm', t), 'bad_video');
    // cleanup after 30 days
    assert.strictEqual(await RP.sweepReplays(store, t + 31 * 86400_000), 2, 'old replays deleted');
    ok('replays: PvP only (not practice), owner-only upload once, file check, rival hidden until settled, 30-day cleanup');
  }

  // reminder pushes
  {
    const REM = require('../.test-build/server/reminders');
    const PUSH = require('../.test-build/server/push');
    const dev = { endpoint: 'https://fcm.googleapis.com/fcm/send/remindxxxxxxxxxxxx', keys: { p256dh: 'C'.repeat(87), auth: 'b'.repeat(22) } };
    await PUSH.subscribe(store, 'b', dev, 'test', t);
    await PUSH.flushPush(store, async () => {}); // empty the outbox
    const outbox = () => [...store.docs.keys()].filter((k) => k.startsWith('pushOutbox/') && k.includes('remind_'));
    // spin ready
    let bu = await store.get('users/b');
    bu.spin = { nextAt: t + 5 * 3600_000, total: 1 };
    store.docs.set('users/b', bu);
    await REM.afterCall(store, 'b', 'spin', {}, t);
    assert.ok(await store.get('reminders/b_spin'), 'spin reminder scheduled');
    assert.strictEqual((await REM.sweepReminders(store, t + 3600_000)).sent, 0, 'not due yet');
    assert.strictEqual((await REM.sweepReminders(store, t + 5 * 3600_000 + 1000)).sent, 1, 'sent when the spin is ready');
    assert.strictEqual(outbox().length, 1, 'queued for the device');
    assert.ok(!(await store.get('reminders/b_spin')), 'sent once');
    // already spun again → skipped
    await REM.schedule(store, 'b', 'spin', t + 10);
    bu = await store.get('users/b');
    bu.spin = { nextAt: t + 9 * 3600_000, total: 2 };
    store.docs.set('users/b', bu);
    assert.strictEqual((await REM.sweepReminders(store, t + 6 * 3600_000)).sent, 0, 'skipped when the player spun again since');
    // streak: due 20:00 UTC tomorrow, skipped if claimed
    bu = await store.get('users/b');
    bu.login = { last: utcDay(t), streak: 4 };
    store.docs.set('users/b', bu);
    await REM.afterCall(store, 'b', 'claimLogin', {}, t);
    const due = (await store.get('reminders/b_streak')).due;
    assert.strictEqual(new Date(due).toISOString(), `${utcDay(t + 86400_000)}T20:00:00.000Z`);
    assert.strictEqual((await REM.sweepReminders(store, due + 60_000)).sent, 1, 'streak reminder sent the next evening');
    // turned off in settings → nothing
    await eng.setSettings('b', { publicProfile: true, showActivity: true, reminders: false });
    await REM.schedule(store, 'b', 'spin', t);
    bu = await store.get('users/b');
    bu.spin = { nextAt: t, total: 2 };
    store.docs.set('users/b', bu);
    assert.strictEqual((await REM.sweepReminders(store, t + 1000)).sent, 0, 'reminders off → none sent');
    await eng.setSettings('b', { publicProfile: true, showActivity: true, reminders: true });
    // no device → nothing; stale → dropped
    await REM.schedule(store, 'c', 'spin', t);
    assert.strictEqual((await REM.sweepReminders(store, t + 1000)).sent, 0, 'players without a device get none');
    await REM.schedule(store, 'b', 'spin', t - 5 * 3600_000);
    assert.strictEqual((await REM.sweepReminders(store, t)).sent, 0, 'hours-late reminders dropped');
    await PUSH.unsubscribe(store, 'b', dev.endpoint);
    ok('reminders: spin ready / streak ending sent on time, once, re-checked, opt-out + device + staleness respected');
  }

  // analytics + error monitoring
  {
    const INS = require('../.test-build/server/insights');
    const now = t;
    await INS.recordClient(store, { sid: 'devA_aaaaaaaaaaaaaaaaaaaaaa', uid: null, events: [{ n: 'app_open' }, { n: 'game_start', g: 'neon_dash' }, { n: 'game_finish', g: 'neon_dash' }, { n: 'evil<script>' }, { n: 'game_start', g: '../../x' }] }, now);
    await INS.recordClient(store, { sid: 'devA_aaaaaaaaaaaaaaaaaaaaaa', uid: null, events: [{ n: 'app_open' }] }, now);
    await INS.recordClient(store, { sid: 'devB_bbbbbbbbbbbbbbbbbbbbbb', uid: 'a', events: [{ n: 'game_start', g: 'neon_dash' }] }, now);
    await INS.serverEvent(store, 'signup', undefined, now);
    await INS.serverEvent(store, 'app_open', undefined, now); // client-only name: ignored from the server
    const fp1 = INS.fingerprint('Cannot read properties of undefined (reading 42)', 'TypeError\n    at draw (https://x.app/_next/static/chunks/a.js?v=1:10:20)');
    const fp2 = INS.fingerprint('Cannot read properties of undefined (reading 7)', 'TypeError\n    at draw (https://y.app/_next/static/chunks/a.js?v=2:99:1)');
    assert.strictEqual(fp1, fp2, 'same bug → same fingerprint despite numbers, hosts and line numbers');
    await INS.recordError(store, { msg: 'Boom 1', stack: 'at f (a.js:1:2)', game: 'neon_dash', ua: 'iPhone Safari/1' }, 'client', now);
    await INS.recordError(store, { msg: 'Boom 2', stack: 'at f (a.js:5:9)', game: 'neon_dash', ua: 'iPhone Safari/1' }, 'client', now + 1);
    const r = await INS.insights(store, 7, now);
    const last = r.series[r.series.length - 1];
    assert.strictEqual(last.dau, 2, 'two devices active today (repeat visits count once)');
    assert.strictEqual(last.guests, 1);
    assert.strictEqual(r.totals.app_open, 2);
    assert.strictEqual(r.totals['game_start:neon_dash'], 2);
    assert.strictEqual(r.totals.signup, 1);
    assert.ok(!('evil<script>' in r.totals) && !Object.keys(r.totals).some((k) => k.includes('..')), 'unknown events and bad game names dropped');
    assert.strictEqual(r.errors.length, 1, 'duplicate crashes grouped');
    assert.strictEqual(r.errors[0].count, 2);
    await INS.resolveError(store, r.errors[0].id);
    assert.strictEqual((await INS.insights(store, 7, now)).errors.length, 0, 'resolved errors hidden');
    await INS.recordError(store, { msg: 'Boom 3', stack: 'at f (a.js:1:2)' }, 'client', now + 2);
    assert.strictEqual((await INS.insights(store, 7, now)).errors[0].count, 1, 'a fixed bug that comes back reappears with a fresh count');
    ok('insights: events allow-listed, DAU per device, crashes grouped by fingerprint, resolve + regressions');
  }

  // ledger is complete: balance = sum of entries
  for (const uid of ['a', 'b', 'c', 'd', 'g']) {
    const u = await store.get(`users/${uid}`);
    const rows = [...store.docs.entries()].filter(([p]) => p.startsWith(`users/${uid}/ledger/`)).map(([, v]) => v);
    const sum = (cur) => rows.filter((x) => x.currency === cur).reduce((a, x) => a + x.amount, 0);
    assert.strictEqual(sum('coins'), u.coins, `coins ledger ${uid}`);
    assert.strictEqual(sum('usd'), u.cashCents, `cash ledger ${uid}`);
  }
  ok('every balance equals the sum of its ledger');

  console.log(`\n${checks} game-server checks passed`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
