// "Players online" counter: every open app counts (signed-in and guests), the count updates
// live in every open copy, and players drop off as soon as they close or leave the app.
// Usage: APP_URL=http://localhost:3000 node tests/e2e-online.cjs   (test-auth build)
const { chromium } = require('playwright');
const { login } = require('./helpers.cjs');
const URL = process.env.APP_URL || 'http://localhost:3000';
let failures = 0;
const ok = (c, m) => {
  console.log(`  ${c ? '✓' : '✗'} ${m}`);
  if (!c) failures++;
};
const count = async (p) => Number(((await p.locator('[data-testid=players-online]').innerText().catch(() => '0')) || '0').replace(/[^\d]/g, '')) || 0;
const waitFor = async (p, want, ms = 45_000) => {
  const end = Date.now() + ms;
  let n = -1;
  while (Date.now() < end) {
    n = await count(p);
    if (n === want) return n;
    await p.waitForTimeout(1000);
  }
  return n;
};
(async () => {
  const b = await chromium.launch();
  const ctx = () => b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const a = await (await ctx()).newPage();
  await login(a, URL, { name: 'OnlineA' });
  await a.waitForSelector('[data-testid=players-online]', { timeout: 30000 });
  const base = await count(a);
  ok(base >= 1, `first player sees the counter including themselves (${base})`);

  const bc = await ctx();
  const bp = await bc.newPage();
  await login(bp, URL, { name: 'OnlineB' });
  await bp.waitForSelector('[data-testid=players-online]');
  ok((await waitFor(bp, base + 1, 10_000)) === base + 1, 'second player arrives: their counter shows them straight away');

  const gc = await ctx();
  const g = await gc.newPage();
  await g.goto(URL);
  await g.click('[data-testid=play-guest]');
  await g.waitForSelector('[data-testid=players-online]', { timeout: 30000 });
  ok((await waitFor(g, base + 2, 10_000)) === base + 2, 'guests count as online players');
  ok((await waitFor(a, base + 2)) === base + 2, 'the first player’s counter updates live without reloading');

  await bp.close({ runBeforeUnload: true });
  ok((await waitFor(a, base + 1)) === base + 1, 'closing the app drops that player within one heartbeat');

  await g.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  ok((await waitFor(a, base)) === base, 'switching away (phone locked / other app) drops the player');
  await g.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  ok((await waitFor(a, base + 1)) === base + 1, 'coming back counts them again');

  await b.close();
  console.log(failures ? `\n${failures} failed` : '\nonline counter checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
