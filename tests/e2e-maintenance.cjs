// Under-construction mode: visitors see the construction page (and the game API is closed)
// until the owner unlocks it with the password. Run the server with MAINTENANCE=on.
// Usage: APP_URL=http://localhost:3000 node tests/e2e-maintenance.cjs
const { chromium } = require('playwright');
const URL = process.env.APP_URL || 'http://localhost:3000';
const PASSWORD = process.env.MAINTENANCE_TEST_PASSWORD || 'trees';
let failures = 0;
const ok = (c, m) => {
  console.log(`  ${c ? '✓' : '✗'} ${m}`);
  if (!c) failures++;
};
(async () => {
  require('fs').mkdirSync('tests/artifacts', { recursive: true });
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  for (const path of ['/', '/admin', '/help']) {
    await p.goto(URL + path);
    await p.waitForSelector('[data-testid=construction]', { timeout: 20000 });
  }
  ok(true, 'home, admin and other pages all show the construction page');
  ok((await p.request.post(`${URL}/api/rpc`, { data: { fn: 'me', args: {} } })).status() === 503, 'game API closed');
  await p.goto(URL);
  await p.screenshot({ path: 'tests/artifacts/maintenance.png' });
  await p.click('[data-testid=admin-unlock-open]');
  await p.fill('[data-testid=admin-password]', 'wrong');
  await p.keyboard.press('Enter');
  await p.waitForSelector('[data-testid=admin-unlock-error]');
  ok((await p.locator('[data-testid=admin-unlock-error]').innerText()).includes('Wrong'), 'wrong password refused');
  await p.fill('[data-testid=admin-password]', PASSWORD);
  await p.keyboard.press('Enter');
  await p.waitForSelector('[data-testid=construction]', { state: 'detached', timeout: 20000 });
  await p.waitForSelector('[data-testid=auth-gate], [data-testid=lobby]', { timeout: 30000 });
  ok(true, 'right password opens the real site');
  const cookie = (await ctx.cookies()).find((c) => c.name === 'ra_bypass');
  ok(cookie && cookie.httpOnly, 'bypass cookie is HttpOnly');
  ok((await p.request.post(`${URL}/api/rpc`, { data: { fn: 'me', args: {} } })).status() !== 503, 'API open for the owner');
  // forged cookie doesn't work
  const f = await (await b.newContext()).newPage();
  await f.context().addCookies([{ name: 'ra_bypass', value: `${Date.now() + 1e9}.deadbeef`, url: URL }]);
  await f.goto(URL);
  await f.waitForSelector('[data-testid=construction]');
  ok(true, 'a forged bypass cookie is ignored');
  // lock again
  await p.request.delete(`${URL}/api/maintenance`);
  await p.goto(URL);
  await p.waitForSelector('[data-testid=construction]');
  ok(true, 'locking again shows the construction page');
  ok(!errs.length, `no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
  await b.close();
  console.log(failures ? `\n${failures} failed` : '\nmaintenance checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
