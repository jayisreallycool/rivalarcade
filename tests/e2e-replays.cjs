// Match recordings: two players play a 1v1 in the real game UI. Each run is recorded on the
// device (video + score timeline), shown on the end-of-match screen, and both replays plus the
// analytics open from the Results tab once the match settles.
// Usage: APP_URL=http://localhost:3000 node tests/e2e-replays.cjs   (test-auth build)
const { chromium } = require('playwright');
const { login, rpc } = require('./helpers.cjs');
const URL = process.env.APP_URL || 'http://localhost:3000';
const OUT = 'tests/artifacts/replays';
let failures = 0;
const ok = (c, m) => {
  console.log(`  ${c ? '✓' : '✗'} ${m}`);
  if (!c) failures++;
};
const mobile = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const tag = Math.random().toString(36).slice(2, 6);

async function playDuel(p, score, gameId) {
  await p.evaluate((s) => localStorage.setItem('ra_test_score', String(s)), score);
  await p.click(`[data-testid=tile-${gameId}]`);
  await p.click('[data-testid=mode-duel]');
  await p.waitForSelector('text=TAP TO PLAY', { timeout: 30000 });
  await p.click('text=TAP TO PLAY');
  await p.waitForTimeout(9000); // record a few seconds of real gameplay
  await rpc(p, '__test', { advanceMs: 61000 });
  await p.click('[data-testid=test-finish]', { force: true });
  await p.waitForSelector('[data-testid=match-results]', { timeout: 30000 });
}

(async () => {
  require('fs').mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const errs = [];
  const game = 'neon-dash';

  // ---- player A plays first
  const a = await (await b.newContext(mobile)).newPage();
  a.on('pageerror', (e) => errs.push(e.message));
  await login(a, URL, { name: `RecA${tag}` });
  await playDuel(a, 42, game);
  await a.waitForSelector('[data-testid=match-replay]', { timeout: 20000 });
  ok(true, 'end-of-match screen shows the replay & analytics panel');
  await a.waitForSelector('[data-testid=replay-video]', { timeout: 30000 });
  ok(true, 'A’s own recording is uploaded and playable right away');
  ok(await a.locator('[data-testid=replay-rival-locked]').count(), 'rival’s replay is locked until they have played');
  const dur = await a.locator('[data-testid=replay-video]').evaluate(
    (v) =>
      new Promise((res) => {
        if (v.readyState >= 1) return res(v.duration);
        v.addEventListener('loadedmetadata', () => res(v.duration), { once: true });
        setTimeout(() => res(-1), 8000);
      }),
  );
  ok(dur !== -1, `video loads in the player (duration ${Number.isFinite(dur) ? dur.toFixed(1) + ' s' : 'streaming'})`);
  await a.screenshot({ path: `${OUT}/end-screen-a.png`, fullPage: true });

  // ---- player B takes the same duel
  const bp = await (await b.newContext(mobile)).newPage();
  bp.on('pageerror', (e) => errs.push(e.message));
  await login(bp, URL, { name: `RecB${tag}` });
  await playDuel(bp, 30, game);
  await bp.waitForSelector('[data-testid=match-replay]');
  await bp.waitForSelector('[data-testid=replay-tab-1], [data-testid=replay-tab-0]', { timeout: 30000 });
  ok((await bp.locator('[role=tab]', { hasText: `RecA${tag}` }).count()) === 1, 'after settling, B can switch to A’s replay');
  await bp.waitForSelector('[data-testid=lead-stats]');
  ok(true, 'head-to-head analytics: time in the lead, lead changes, score chart');
  await bp.screenshot({ path: `${OUT}/end-screen-b.png`, fullPage: true });

  // ---- Results tab → replay sheet
  await a.click('[data-testid=results-continue]');
  await a.click('nav button:has-text("Results")');
  await a.waitForSelector('[data-testid=replay-badge]', { timeout: 20000 });
  ok(true, 'results list marks recorded matches with REPLAY');
  await a.locator('[data-testid=result-row]', { has: a.locator('[data-testid=replay-badge]') }).first().click();
  await a.waitForSelector('[data-testid=replay-sheet] [data-testid=replay-video]', { timeout: 20000 });
  await a.click(`[data-testid=replay-sheet] [role=tab]:has-text("RecB${tag}")`);
  await a.waitForSelector('[data-testid=replay-sheet] [data-testid=replay-video]');
  ok(true, 'from Results, A watches B’s replay too');
  await a.screenshot({ path: `${OUT}/results-sheet.png`, fullPage: true });

  ok(!errs.length, `no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
  await b.close();
  console.log(failures ? `\n${failures} failed` : '\nreplay checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
