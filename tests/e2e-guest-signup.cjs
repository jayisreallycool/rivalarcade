// Optional guest play while sign-in is live: "Play as guest" → practice and shop on-device →
// reminders to save progress → create an account → guest progress moves over (capped).
// Run against the test-auth build (see tests/helpers.cjs):  APP_URL=http://localhost:3000 node tests/e2e-guest-signup.cjs
const { chromium } = require('playwright');
const { nextPhone, rpc } = require('./helpers.cjs');
const URL = process.env.APP_URL || 'http://localhost:3000';
const OUT = 'tests/artifacts/guest-signup';
let failures = 0;
const ok = (c, m) => {
  console.log(`  ${c ? '✓' : '✗'} ${m}`);
  if (!c) failures++;
};
(async () => {
  require('fs').mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(URL);
  await p.waitForSelector('[data-testid=play-guest]', { timeout: 30000 });
  await p.screenshot({ path: `${OUT}/signin.png` });
  await p.click('[data-testid=play-guest]');
  await p.waitForSelector('[data-testid=lobby]', { timeout: 30000 });
  ok(await p.locator('[data-testid=guest-strip]').isVisible(), 'guest plays without signing in; save-progress strip shown');
  await p.waitForFunction(() => document.querySelector('[data-testid=hdr-coins]')?.textContent.includes('1,000'));
  await p.screenshot({ path: `${OUT}/lobby.png` });

  // a practice run → the "don't lose your progress" prompt
  await p.click('[data-testid=tile-canopy-swing]');
  ok(await p.locator('[data-testid=mode-duel]').isDisabled(), 'real-player modes stay locked for guests');
  await p.click('[data-testid=mode-practice]');
  await p.waitForSelector('text=TAP TO PLAY', { timeout: 30000 });
  await p.click('text=TAP TO PLAY');
  await p.waitForTimeout(3500);
  await p.mouse.click(195, 500);
  await p.waitForSelector('[data-testid=match-results]', { timeout: 90000 }).catch(() => {});
  ok(await p.locator('[data-testid=guest-result-card]').isVisible(), 'results screen tells the guest to save their rewards');
  ok(!(await p.locator('[data-testid=guest-nudge]').count()), 'the save prompt waits until the game is closed');
  await p.screenshot({ path: `${OUT}/results.png` });
  await p.click('[data-testid=results-continue]');
  await p.waitForSelector('[data-testid=guest-nudge]', { timeout: 15000 });
  ok(true, 'after the first game a guest is reminded to save progress');
  await p.screenshot({ path: `${OUT}/nudge.png` });
  await p.click('[data-testid=guest-nudge-later]');

  // buy an item as a guest
  await p.click('nav button:has-text("Rewards")');
  await p.waitForSelector('[data-testid=mythic-vault]');
  await p.click('[data-testid=rarity-common]');
  await p.click('[data-testid=browse] [data-testid=shop-item-shoes_retro_canvas]');
  await p.click('[data-testid=buy-item]');
  await p.click('[data-testid=buy-item]');
  await p.waitForSelector('[data-testid=item-equipped]', { timeout: 15000 });
  await p.mouse.click(10, 10);
  ok(true, 'guest bought Retro Canvas');

  // save progress → sign-in screen explains the carry-over → new account
  await p.click('[data-testid=guest-save]');
  await p.waitForSelector('[data-testid=guest-save-note]', { timeout: 15000 });
  ok((await p.locator('[data-testid=play-guest]').innerText()).includes('Keep playing'), 'sign-in offers to keep playing as guest');
  await p.screenshot({ path: `${OUT}/save.png` });
  const phone = nextPhone();
  await p.fill('[data-testid=phone-input]', phone);
  await p.click('[data-testid=send-code]');
  await p.waitForSelector('[data-testid=code-input]');
  await p.fill('[data-testid=code-input]', '123456');
  await p.waitForSelector('[data-testid=username-input]', { timeout: 20000 });
  await p.fill('[data-testid=username-input]', `G${phone.slice(-6)}`);
  await p.selectOption('[data-testid=dob-month]', '4');
  await p.selectOption('[data-testid=dob-day]', '2');
  await p.selectOption('[data-testid=dob-year]', '1995');
  await p.click('[data-testid=create-player]');
  await p.waitForSelector('[data-testid=guest-carried]', { timeout: 20000 });
  const carried = await p.locator('[data-testid=guest-carried]').innerText();
  ok(/1 item/.test(carried), `the guest's item moved to the account (${carried.replace(/\s+/g, ' ').slice(0, 90)})`);
  await p.screenshot({ path: `${OUT}/carried.png` });
  await p.click('[data-testid=guest-carried] button:has-text("Let")');
  ok(!(await p.locator('[data-testid=guest-strip]').count()), 'no guest strip once signed in');
  const me = await rpc(p, 'me');
  ok(me.me.inventory.includes('shoes_retro_canvas'), 'server account owns the item');
  ok(me.me.coins >= 1000, `balance kept: welcome bonus + carried coins (${me.me.coins} RC)`);
  ok(!(await p.evaluate(() => localStorage.getItem('ra_guest_db_v1'))), 'local guest data cleared after moving it');
  const again = await rpc(p, 'claimGuestProgress', { coins: 5000, inventory: [], xp: 0 });
  ok(again.status === 409, 'progress can only be moved once');
  ok(!errs.length, `no page errors${errs.length ? `: ${errs.join(' | ')}` : ''}`);
  await b.close();
  console.log(failures ? `\n${failures} failed` : '\nguest sign-up checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
