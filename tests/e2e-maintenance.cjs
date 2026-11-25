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
  // Gameplay replays crossfade behind the construction screen.
  const clip = await p.request.get(`${URL}/replays/gunner-rush-port.mp4`);
  ok(clip.status() === 200 && /video\/mp4/.test(clip.headers()['content-type'] ?? ''), 'replay clips are served while locked');
  await p.waitForFunction(() => [...document.querySelectorAll('[data-testid=replay-video]')].some((v) => v.dataset.front === '1' && !v.paused && v.currentTime > 0.5), null, { timeout: 20000 });
  ok(/-port\.mp4$/.test(await p.getAttribute('[data-testid=replay-video][data-front="1"]', 'src')), 'phones get the portrait clips, playing');
  const first = await p.getAttribute('[data-testid=replay-video][data-front="1"]', 'data-game');
  await p.waitForTimeout(3500);
  await p.screenshot({ path: 'tests/artifacts/maintenance.png' });
  await p.waitForFunction((g) => document.querySelector('[data-testid=replay-video][data-front="1"]')?.dataset.game !== g, first, { timeout: 15000 });
  const second = await p.getAttribute('[data-testid=replay-video][data-front="1"]', 'data-game');
  ok(true, `rotates to the next replay (${first} → ${second})`);
  await p.waitForTimeout(600);
  await p.screenshot({ path: 'tests/artifacts/maintenance-fade.png' });
  const desk = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await desk.goto(URL);
  await desk.waitForFunction(() => [...document.querySelectorAll('[data-testid=replay-video]')].some((v) => v.dataset.front === '1' && !v.paused && v.currentTime > 2), null, { timeout: 20000 });
  ok(/-land\.mp4$/.test(await desk.getAttribute('[data-testid=replay-video][data-front="1"]', 'src')), 'desktop gets the landscape clips');
  await desk.screenshot({ path: 'tests/artifacts/maintenance-desktop.png' });
  await desk.close();
  await p.click('[data-testid=admin-unlock-open]');
  await p.fill('[data-testid=admin-password]', 'wrong');
  await p.keyboard.press('Enter');
  await p.waitForSelector('[data-testid=admin-unlock-error]');
  ok((await p.locator('[data-testid=admin-unlock-error]').innerText()).includes('Wrong'), 'wrong password refused');
  await p.fill('[data-testid=admin-password]', PASSWORD);
  await p.keyboard.press('Enter');
  await p.waitForSelector('[data-testid=construction]', { state: 'detached', timeout: 20000 });
  // The movie intro plays right after unlocking, then hands over to the app.
  await p.waitForSelector('[data-testid=movie-intro]', { timeout: 20000 });
  ok(new globalThis.URL(p.url()).pathname === '/' && !p.url().includes('intro='), 'intro plays after unlock, on the plain homepage URL');
  await p.waitForSelector('[data-testid=movie-intro][data-scene="1"]', { timeout: 6000 });
  // phones get the reel as an animated WebP (computers get the MP4)
  await p.waitForFunction(() => { const i = document.querySelector('[data-testid=intro-anim]'); return !!i && i.complete && i.naturalWidth > 0 && getComputedStyle(i).opacity === '1'; }, null, { timeout: 6000 });
  ok(!(await p.$('[data-testid=intro-clip]')), 'phone: animated reel playing, no video element needed');
  ok((await p.innerText('[data-testid=intro-title]')).length > 3, 'gameplay cuts with titles');
  const t0 = await p.innerText('[data-testid=intro-title]');
  await p.waitForFunction((t) => document.querySelector('[data-testid=intro-title]')?.textContent !== t, t0, { timeout: 4000 });
  await p.waitForTimeout(450);
  await p.screenshot({ path: 'tests/artifacts/intro-cut.png' });
  await p.waitForSelector('[data-testid=intro-name]:not(.invisible)', { timeout: 10000 });
  await p.waitForTimeout(1100);
  await p.screenshot({ path: 'tests/artifacts/intro-logo.png' });
  ok(true, 'logo slam + title');
  await p.waitForSelector('[data-testid=movie-intro]', { state: 'detached', timeout: 10000 });
  ok(true, 'intro ends by itself');
  await p.waitForSelector('[data-testid=auth-gate], [data-testid=lobby]', { timeout: 30000 });
  ok(true, 'right password opens the real site');
  // password on EVERY load: a reload shows the lock again, even for the owner
  ok(!(await ctx.cookies()).some((c) => c.name === 'ra_pass'), 'one-time page pass used up');
  await p.reload();
  await p.waitForSelector('[data-testid=construction]', { timeout: 20000 });
  ok(true, 'reload shows the lock screen again (password every load)');
  await p.goto(`${URL}/admin`);
  await p.waitForSelector('[data-testid=construction]', { timeout: 20000 });
  ok(true, 'any page, any visit: lock screen first');
  ok((await p.request.post(`${URL}/api/rpc`, { data: { fn: 'me', args: {} } })).status() !== 503, 'game API still works for the owner while locked pages need the password');
  // unlock again → intro again → site
  await p.goto(URL);
  await p.waitForSelector('[data-testid=construction]');
  await p.click('text=Admin access').catch(() => {});
  await p.fill('[data-testid=admin-password]', PASSWORD);
  await p.keyboard.press('Enter');
  await p.waitForSelector('[data-testid=movie-intro]', { timeout: 20000 });
  await p.click('[data-testid=intro-skip]');
  await p.waitForSelector('[data-testid=movie-intro]', { state: 'detached', timeout: 3000 });
  await p.waitForSelector('[data-testid=auth-gate], [data-testid=lobby]', { timeout: 30000 });
  ok(true, 'password again → intro again (Skip works) → site');
  const cookie = (await ctx.cookies()).find((c) => c.name === 'ra_bypass');
  ok(cookie && cookie.httpOnly, 'bypass cookie is HttpOnly');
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
