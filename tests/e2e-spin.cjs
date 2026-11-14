// Lucky Spin: card on Play/Rewards, the wheel lands on the server's result, rewards apply,
// the next spin is locked for 5 hours, odds are shown, and guests can spin too.
// Usage: APP_URL=http://localhost:3000 node tests/e2e-spin.cjs   (test-auth build)
const { chromium } = require('playwright');
const { login, rpc } = require('./helpers.cjs');
const URL = process.env.APP_URL || 'http://localhost:3000';
const OUT = 'tests/artifacts/spin';
let failures = 0;
const ok = (c, m) => {
  console.log(`  ${c ? '✓' : '✗'} ${m}`);
  if (!c) failures++;
};
(async () => {
  require('fs').mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch();
  for (const [name, opts] of [
    ['mobile', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }],
    ['desktop', { viewport: { width: 1280, height: 860 } }],
  ]) {
    const p = await (await b.newContext(opts)).newPage();
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    await login(p, URL, { name: `Spin${name.slice(0, 3)}` });
    await p.waitForSelector('[data-testid=spin-card]', { timeout: 30000 });
    ok((await p.locator('[data-testid=spin-card]').innerText()).includes('ready'), `${name}: new players see "Lucky Spin is ready!"`);
    await p.click('[data-testid=spin-card]');
    await p.waitForSelector('[data-testid=spin-wheel]');
    await p.screenshot({ path: `${OUT}/${name}-wheel.png` });
    await p.click('[data-testid=spin-odds-toggle]');
    ok((await p.locator('[data-testid=spin-odds] >> text=%').count()) >= 12, `${name}: odds for all 12 rewards are shown`);
    await p.click('[data-testid=spin-odds-toggle]');
    const before = (await rpc(p, 'me')).me;
    let spins = 0;
    for (;;) {
      await p.click('[data-testid=spin-go]');
      await p.waitForTimeout(1200);
      await p.screenshot({ path: `${OUT}/${name}-spinning.png` });
      await p.waitForSelector('[data-testid=spin-result]', { timeout: 15000 });
      spins++;
      await p.waitForTimeout(600);
      if (!(await p.locator('[data-testid=spin-go]').count())) break; // no free respin
    }
    const title = await p.locator('[data-testid=spin-result-title]').innerText();
    await p.screenshot({ path: `${OUT}/${name}-result.png` });
    const after = (await rpc(p, 'me')).me;
    const changed = after.coins !== before.coins || after.xp !== before.xp || after.boosts.coins2x || after.boosts.xp2x || after.shields || after.inventory.length !== before.inventory.length;
    ok(changed, `${name}: reward applied on the server ("${title}", ${spins} spin${spins > 1 ? 's' : ''})`);
    ok(!after.spin.ready && after.spin.nextAt - after.serverTime > 4.9 * 3_600_000, `${name}: next spin locked for 5 hours`);
    ok((await rpc(p, 'spin')).status === 429, `${name}: the server refuses an early spin`);
    await p.click('[data-testid=spin-done]');
    await p.waitForTimeout(400);
    ok(/\d+:\d\d:\d\d/.test(await p.locator('[data-testid=spin-card]').innerText()), `${name}: card shows the countdown`);
    await p.screenshot({ path: `${OUT}/${name}-after.png` });
    ok(!errs.length, `${name}: no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
  }
  // guests spin on their device too
  const g = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  await g.goto(URL);
  await g.click('[data-testid=play-guest]');
  await g.waitForSelector('[data-testid=spin-card]', { timeout: 30000 });
  await g.click('[data-testid=spin-card]');
  await g.click('[data-testid=spin-go]');
  await g.waitForSelector('[data-testid=spin-result]', { timeout: 15000 });
  ok(true, 'guests can spin');
  await b.close();
  console.log(failures ? `\n${failures} failed` : '\nspin checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
