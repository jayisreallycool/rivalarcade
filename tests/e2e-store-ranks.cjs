// Global per-game rankings + coin packs (test builds simulate a paid Stripe checkout).
// Usage: APP_URL=http://localhost:3000 node tests/e2e-store-ranks.cjs   (test-auth build)
const { chromium } = require('playwright');
const { login, rpc } = require('./helpers.cjs');
const URL = process.env.APP_URL || 'http://localhost:3000';
const OUT = 'tests/artifacts/store-ranks';
let failures = 0;
const ok = (c, m) => {
  console.log(`  ${c ? '✓' : '✗'} ${m}`);
  if (!c) failures++;
};
const mobile = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const tag = Math.random().toString(36).slice(2, 6);
(async () => {
  require('fs').mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch();
  const errs = [];
  const p = await (await b.newContext(mobile)).newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  await login(p, URL, { name: `Shop${tag}` });

  // ---- a verified practice score puts the player on Sky Stack's global ranking
  const st = await rpc(p, 'startPractice', { gameId: 'sky-stack' });
  await rpc(p, '__test', { advanceMs: 61000 });
  await rpc(p, 'submitPractice', { runToken: st.runToken, score: 25, stats: {} });
  await p.reload();
  await p.waitForSelector('[data-testid=lobby]');
  await p.waitForTimeout(2500);
  await p.click('text=Leagues');
  await p.click('[data-testid=seg-rankings]');
  await p.waitForSelector('[data-testid=game-rankings]');
  ok((await p.locator('[data-testid^=game-top-]').count()) === 12, 'top 3 shown for all 12 games');
  await p.screenshot({ path: `${OUT}/overview.png` });
  await p.click('[data-testid=game-top-sky-stack]');
  await p.waitForSelector('[data-testid=ranking-me]');
  const meText = await p.locator('[data-testid=ranking-me]').innerText();
  ok(/#\d+/.test(meText), `player sees their place (${meText.trim()})`);
  await p.screenshot({ path: `${OUT}/sky-stack.png`, fullPage: true });
  const r = await rpc(p, 'gameRanking', { gameId: 'sky-stack', page: 0 });
  ok(r.rows.every((x, i, a) => i === 0 || a[i - 1].score >= x.score), 'list is in descending order');
  await p.click('[data-testid=ranking-back]');
  await p.waitForSelector('[data-testid=game-rankings]');

  // ---- coin shop
  const before = (await rpc(p, 'me')).me.coins;
  await p.click('[data-testid=add-coins]');
  await p.waitForSelector('[data-testid=coin-shop]');
  ok((await p.locator('[data-testid^=pack-]').count()) === 5, 'five packs: $0.99 → $99.99');
  ok(await p.locator('[data-testid=first-bonus]').count(), 'first-purchase bonus shown');
  await p.screenshot({ path: `${OUT}/coin-shop.png` });
  await p.click('[data-testid=pack-pack_599]');
  await p.waitForSelector('[data-testid=coins-done-amount]', { timeout: 20000 });
  const got = await p.locator('[data-testid=coins-done-amount]').innerText();
  ok(got.includes('9,750'), `paid pack credited with the first-purchase bonus (${got})`);
  await p.screenshot({ path: `${OUT}/coins-done.png` });
  ok((await rpc(p, 'me')).me.coins === before + 9750, 'balance updated');
  ok((await rpc(p, 'buyCoins', { packId: 'pack_free' })).status === 400, 'unknown packs refused');
  ok((await rpc(p, 'coinPurchases')).rows.length === 1, 'purchase history recorded');

  ok(!errs.length, `no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
  await b.close();
  console.log(failures ? `\n${failures} failed` : '\nstore & rankings checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
