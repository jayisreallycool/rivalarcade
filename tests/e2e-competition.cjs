// Competition: crews (create, invite code, join, weekly board), friends' activity feed,
// and an 8-player knockout bracket played through to a champion.
// Usage: APP_URL=http://localhost:3000 node tests/e2e-competition.cjs   (test-auth build)
const { chromium } = require('playwright');
const { login, rpc } = require('./helpers.cjs');
const URL = process.env.APP_URL || 'http://localhost:3000';
const OUT = 'tests/artifacts/competition';
let failures = 0;
const ok = (c, m) => {
  console.log(`  ${c ? '✓' : '✗'} ${m}`);
  if (!c) failures++;
};
const mobile = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const tag = Math.random().toString(36).slice(2, 5).toUpperCase();
const base = 5550500000 + Math.floor(Math.random() * 90000) * 10;

/** Calls as another (synthetic) player from the page — test backend tokens only. */
const as = (page, phone, fn, args = {}) =>
  page.evaluate(
    async ([phone, fn, args]) => {
      const r = await fetch('/api/rpc', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer test.p${phone}.+1${phone}` }, body: JSON.stringify({ fn, args }) });
      return { status: r.status, ...(await r.json()) };
    },
    [phone, fn, args],
  );

(async () => {
  require('fs').mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch();
  const errs = [];
  const p = await (await b.newContext(mobile)).newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  await login(p, URL, { name: `Cap${tag}` });
  const avatar = (await rpc(p, 'me')).me.avatar;
  const bots = [];
  for (let i = 0; i < 7; i++) {
    const phone = String(base + i);
    await as(p, phone, 'me');
    const r = await as(p, phone, 'completeProfile', { username: `Bot${tag}${i}`, dob: '1990-01-01', avatar });
    if (r.status !== 200) throw new Error(`bot ${i}: ${JSON.stringify(r)}`);
    bots.push(phone);
  }

  // ---- crews through the UI
  await rpc(p, '__test', { coins: 3000 });
  await p.reload();
  await p.waitForSelector('[data-testid=lobby]');
  await p.click('text=Leagues');
  await p.click('[data-testid=seg-crews]');
  await p.waitForSelector('[data-testid=crews]');
  await p.click('[data-testid=crew-create-open]');
  await p.fill('[data-testid=crew-name-input]', `Crew ${tag}`);
  await p.fill('[data-testid=crew-tag-input]', tag);
  await p.click('[data-testid=crew-create-go]');
  await p.waitForSelector('[data-testid=crew-page]', { timeout: 15000 });
  ok((await p.locator('[data-testid=crew-name]').innerText()).includes(`Crew ${tag}`), 'player starts a crew from the Leagues tab');
  const code = (await p.locator('[data-testid=crew-code]').innerText()).trim();
  const j = await as(p, bots[0], 'crewJoin', { code });
  ok(j.status === 200, 'a friend joins with the invite code');
  await p.reload();
  await p.click('text=Leagues');
  await p.click('[data-testid=seg-crews]');
  await p.waitForSelector('[data-testid=crew-members] li >> nth=1');
  ok((await p.locator('[data-testid=crew-members] li').count()) === 2, 'crew page lists both members');
  ok((await rpc(p, 'crewBoard')).rows.some((r) => r.tag === tag), 'crew is on the weekly leaderboard');
  await p.waitForTimeout(3000);
  await p.screenshot({ path: `${OUT}/crew.png` });

  // ---- knockout: player + 7 bots fill a bracket, play it through
  await p.click('[data-testid=seg-knockout]');
  await p.waitForSelector('[data-testid=knockout]');
  await p.click('[data-testid=knockout-join]');
  await p.waitForSelector('[data-testid=knockout-queue]');
  ok(true, 'player enters the knockout queue');
  for (const ph of bots) {
    const r = await as(p, ph, 'knockoutJoin');
    if (r.status !== 200) throw new Error(`join: ${JSON.stringify(r)}`);
  }
  await p.reload();
  await p.click('text=Leagues');
  await p.click('[data-testid=seg-knockout]');
  await p.waitForSelector('[data-testid=knockout-bracket]', { timeout: 15000 });
  await p.waitForTimeout(3000);
  await p.screenshot({ path: `${OUT}/knockout-r1.png` });
  ok(await p.locator('[data-testid=knockout-play]').count(), 'bracket starts at 8 and the player can play their quarter-final');
  // the player plays their match through the game UI
  await p.click('[data-testid=knockout-play]');
  await p.waitForSelector('[data-testid=game-modal][data-phase=play]', { timeout: 30000 });
  await p.evaluate(() => localStorage.setItem('ra_test_score', '40'));
  await p.waitForTimeout(2500);
  await rpc(p, '__test', { advanceMs: 61000 });
  await p.click('[data-testid=test-finish]', { force: true });
  await p.waitForSelector('[data-testid=match-results]', { timeout: 20000 });
  await p.click('[data-testid=results-continue]');
  // bots play their runs (low scores) for every round until it finishes
  const me = (await rpc(p, 'me')).me.uid;
  for (let round = 0; round < 3; round++) {
    const v = (await rpc(p, 'knockout')).bracket;
    if (v.status === 'done') break;
    for (const m of v.rounds[v.round]) {
      for (const side of [m.a, m.b]) {
        if (side.uid === me) continue;
        const ph = side.uid.slice(1);
        const st = await as(p, ph, 'startContestRun', { contestId: m.contestId });
        if (st.status !== 200) continue;
        await p.waitForTimeout(50);
        await as(p, ph, '__test', { advanceMs: 61000 });
        await as(p, ph, 'submitContestScore', { runToken: st.runToken, score: 10 + Math.floor(Math.random() * 20), stats: { baskets: 3 } });
      }
      if ((m.a.uid === me || m.b.uid === me) && round > 0) {
        const st = await rpc(p, 'startContestRun', { contestId: m.contestId });
        await rpc(p, '__test', { advanceMs: 61000 });
        await rpc(p, 'submitContestScore', { runToken: st.runToken, score: 40, stats: { baskets: 3 } });
      }
    }
  }
  const fin = (await rpc(p, 'knockout')).bracket;
  ok(fin.status === 'done' && fin.champion === `Cap${tag}`, `bracket plays through to a champion (${fin.champion})`);
  await p.reload();
  await p.click('text=Leagues');
  await p.click('[data-testid=seg-knockout]');
  await p.waitForSelector('[data-testid=knockout-bracket]');
  await p.waitForTimeout(3000);
  await p.screenshot({ path: `${OUT}/knockout-done.png` });

  // ---- activity feed: a friend sees the champion's wins
  await as(p, bots[1], 'friendRequest', { uid: me });
  await rpc(p, 'friendRespond', { uid: `p${bots[1]}`, accept: true });
  const feed = await as(p, bots[1], 'feed');
  ok(feed.rows.some((r) => r.username === `Cap${tag}`), `friend sees activity in their feed (${feed.rows.length} entries)`);
  await p.click('text=Profile');
  await p.click('[data-testid=seg-friends]');
  await p.waitForSelector('[data-testid=activity-feed]');
  await p.screenshot({ path: `${OUT}/feed.png` });

  ok(!errs.length, `no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
  await b.close();
  console.log(failures ? `\n${failures} failed` : '\ncompetition checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
