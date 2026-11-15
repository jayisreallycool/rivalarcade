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
  // a few other players with scores
  const avatar = (await rpc(p, 'me')).me.avatar;
  const base = 5550700000 + Math.floor(Math.random() * 9000) * 10;
  const names = ['Nova', 'Blaze', 'Kai', 'Mira', 'Zed', 'Echo'];
  for (let i = 0; i < names.length; i++) {
    const ph = String(base + i);
    const call = (fn, args = {}) =>
      p.evaluate(
        async ([ph, fn, args]) => (await fetch('/api/rpc', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer test.p${ph}.+1${ph}` }, body: JSON.stringify({ fn, args }) })).json(),
        [ph, fn, args],
      );
    await call('me');
    await call('completeProfile', { username: `${names[i]}${tag}`, dob: '1995-05-05', avatar });
    const r = await call('startPractice', { gameId: 'sky-stack' });
    await rpc(p, '__test', { advanceMs: 61000 });
    await call('submitPractice', { runToken: r.runToken, score: [40, 31, 22, 18, 12, 6][i], stats: {} });
  }
  await p.reload();
  await p.waitForSelector('[data-testid=lobby]');
  await p.waitForTimeout(2500);
  await p.click('text=Leagues');
  await p.click('[data-testid=seg-rankings]');
  await p.waitForSelector('[data-testid=game-rankings]');
  ok((await p.locator('[data-testid^=rank-game-]').count()) === 12, 'game picker lists all 12 games');
  await p.click('[data-testid=rank-game-sky-stack]');
  await p.waitForSelector('[data-testid=ranking-row]');
  const row = await p.locator('[data-testid=ranking-row]').first().innerText();
  ok(row.includes(`Nova${tag}`) && row.includes('40'), `one list: rank · name · score (${row.replace(/\s+/g, ' ')})`);
  const all = await p.locator('[data-testid=ranking-row]').allInnerTexts();
  ok(all.length >= 7 && all.findIndex((t) => t.includes(`Shop${tag}`)) === 2, 'everyone listed in score order (you are 3rd with 25)');
  await p.fill('[data-testid=ranking-search]', `shop${tag}`);
  await p.waitForTimeout(900);
  ok((await p.locator('[data-testid=ranking-row]').count()) === 1, 'search finds the player by name');
  await p.fill('[data-testid=ranking-search]', 'zzzznobody');
  await p.waitForSelector('[data-testid=ranking-empty]');
  ok(true, 'search with no match says so');
  await p.fill('[data-testid=ranking-search]', '');
  await p.waitForTimeout(1000);
  await p.screenshot({ path: `${OUT}/sky-stack.png` });
  await p.screenshot({ path: `${OUT}/sky-stack-full.png`, fullPage: true });
  const r = await rpc(p, 'gameRanking', { gameId: 'sky-stack', page: 0 });
  ok(r.rows.every((x, i, a) => i === 0 || a[i - 1].score >= x.score), 'list is in descending order');

  // ---- coin shop entry points: header GET (+50% flag), lobby banner, store banner, "Get N more" on an item
  await p.click('nav button:has-text("Play")');
  await p.waitForSelector('[data-testid=coin-banner]');
  ok((await p.locator('[data-testid=add-coins]').innerText()).includes('+50%'), 'header button flags the first-purchase bonus');
  await p.screenshot({ path: `${OUT}/lobby-banner.png` });
  await p.click('nav button:has-text("Rewards")');
  await p.click('[data-testid=seg-shop]');
  await p.waitForSelector('[data-testid=item-shop] [data-testid=coin-banner]');
  ok(true, 'store opens with the coin shop banner');
  // an item the player can't afford offers to top up, and the shop highlights the pack that covers it
  await p.locator('[data-testid=item-shop] button:has-text("Lock")').first().click().catch(() => {});
  const pricey = await p.evaluate(() => {
    const el = [...document.querySelectorAll('[data-testid=item-shop] [aria-label="Not enough Rival Coins"]')][0];
    el?.closest('button')?.click();
    return !!el;
  });
  if (pricey) {
    await p.waitForSelector('[data-testid=insufficient]');
    await p.screenshot({ path: `${OUT}/item-short.png` });
    await p.click('[data-testid=insufficient]');
    await p.waitForSelector('[data-testid=coin-need]');
    ok(await p.locator('text=GETS YOU THAT ITEM').count(), '"Get N more" opens the shop with the right pack highlighted');
    await p.screenshot({ path: `${OUT}/coin-shop-need.png` });
    await p.keyboard.press('Escape');
    await p.click('[data-testid=coin-shop] [aria-label=Close] >> nth=0').catch(() => {});
    await p.reload();
    await p.waitForSelector('[data-testid=lobby]');
    await p.waitForTimeout(2500);
  } else ok(false, 'found an item the player cannot afford');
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
