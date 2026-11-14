// Growth & retention features: Quick Match, invite links (referrals), reminder settings.
// Usage: APP_URL=http://localhost:3000 node tests/e2e-retention.cjs   (test-auth build, fresh server)
const { chromium } = require('playwright');
const { login, rpc } = require('./helpers.cjs');
const URL = process.env.APP_URL || 'http://localhost:3000';
const OUT = 'tests/artifacts/retention';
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

  // ---- Quick Match: first player opens a duel, second is paired with them
  const a = await (await b.newContext(mobile)).newPage();
  a.on('pageerror', (e) => errs.push(e.message));
  await login(a, URL, { name: `QmA${tag}` });
  await a.click('[data-testid=quick-match]');
  await a.waitForSelector('[data-testid=game-modal][data-phase=play]', { timeout: 30000 });
  ok(true, 'Quick Match opens a ready-to-play 1v1 in one tap');
  const q = await (await b.newContext(mobile)).newPage();
  await login(q, URL, { name: `QmB${tag}` });
  const m = await rpc(q, 'quickMatch');
  ok(m.found && m.rival.username === `QmA${tag}`, 'second Quick Match player is paired with the waiting rival');

  // ---- Referrals
  const inv = await (await b.newContext(mobile)).newPage();
  inv.on('pageerror', (e) => errs.push(e.message));
  await login(inv, URL, { name: `Inv${tag}` });
  await inv.click('text=Profile');
  await inv.click('[data-testid=seg-friends]');
  await inv.waitForSelector('[data-testid=invite-card]');
  const code = (await inv.locator('[data-testid=invite-code]').innerText()).trim();
  ok(/^[A-Z2-9]{6}$/.test(code), `invite card shows a code (${code})`);
  await inv.screenshot({ path: `${OUT}/invite-card.png` });

  const nc = await b.newContext(mobile);
  const n = await nc.newPage();
  n.on('pageerror', (e) => errs.push(e.message));
  await n.goto(`${URL}/?ref=${code}`);
  await n.waitForSelector('[data-testid=invite-banner]', { timeout: 30000 });
  ok(!(await n.evaluate(() => location.search.includes('ref='))), 'code is removed from the address bar');
  await n.screenshot({ path: `${OUT}/invite-signin.png` });
  await login(n, URL, { name: `New${tag}` });
  await n.waitForSelector('[data-testid=invite-welcome]', { timeout: 15000 });
  ok((await n.locator('[data-testid=invite-welcome]').innerText()).includes(`Inv${tag}`), 'new player sees the welcome bonus from their inviter');
  await n.screenshot({ path: `${OUT}/invite-welcome.png` });
  const me = (await rpc(n, 'me')).me;
  ok(me.coins >= 500, 'welcome coins credited');
  ok((await rpc(n, 'redeemReferral', { code })).status === 409, 'a code works once per account');
  const info = await rpc(inv, 'referralInfo');
  ok(info.invited === 1 && info.friends[0].status === 'pending', 'inviter sees the friend as pending');

  // ---- welcome tour: intro → pick a game → practice → +250 RC starter bonus
  const oc = await b.newContext(mobile);
  await oc.addInitScript(() => {
    if (!localStorage.getItem('ra_onboard')) localStorage.setItem('ra_onboard', 'intro1');
  });
  const o = await oc.newPage();
  o.on('pageerror', (e) => errs.push(e.message));
  await login(o, URL, { name: `Tour${tag}` });
  await o.waitForSelector('[data-testid=onboarding][data-step=intro1]', { timeout: 15000 });
  await o.screenshot({ path: `${OUT}/tour-1.png` });
  await o.click('[data-testid=onboard-next]');
  await o.click('[data-testid=onboard-next]');
  await o.waitForSelector('[data-testid=onboarding][data-step=pick]');
  await o.screenshot({ path: `${OUT}/tour-pick.png` });
  await o.click('[data-testid=onboard-game-sky-stack]');
  await o.waitForSelector('[data-testid=game-modal][data-phase=play]', { timeout: 30000 });
  ok(!(await o.locator('[data-testid=onboarding]').count()), 'tour steps aside while the first game is played');
  const coins0 = (await rpc(o, 'me')).me.coins;
  ok((await rpc(o, 'claimStarter')).status === 409, 'starter bonus needs a finished game first');
  // finish the practice run through the test hook every game exposes
  await o.evaluate(() => localStorage.setItem('ra_test_score', '12'));
  await o.waitForTimeout(2500);
  await o.click('[data-testid=test-finish]', { force: true });
  await o.waitForSelector('[data-testid=match-results]', { timeout: 20000 });
  await o.click('[data-testid=results-continue]');
  await o.waitForSelector('[data-testid=onboarding][data-step=reward]', { timeout: 30000 });
  await o.click('[data-testid=onboard-claim]');
  await o.waitForSelector('[data-testid=onboard-claimed]');
  await o.screenshot({ path: `${OUT}/tour-reward.png` });
  ok((await rpc(o, 'me')).me.coins >= coins0 + 250, 'starter bonus credited');
  ok((await rpc(o, 'claimStarter')).status === 409, 'starter bonus is once per account');
  await o.click('[data-testid=onboard-done]');
  ok(!(await o.locator('[data-testid=onboarding]').count()), 'tour finished');

  // ---- settings: volume, vibration, reduced motion
  await o.click('text=Profile');
  await o.waitForSelector('[data-testid=more-settings]');
  await o.fill('[data-testid=vol-music]', '30').catch(async () => {
    await o.locator('[data-testid=vol-music]').evaluate((el) => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      set.call(el, '30');
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });
  await o.click('[data-testid=motion-reduce]');
  ok(await o.evaluate(() => document.documentElement.classList.contains('ra-reduce-motion')), 'reduced motion applies immediately');
  ok(await o.evaluate(() => JSON.parse(localStorage.getItem('ra_volume')).music === 0.3), 'music volume saved');
  await o.screenshot({ path: `${OUT}/settings.png`, fullPage: true });
  await o.reload();
  await o.waitForSelector('[data-testid=lobby]');
  ok(await o.evaluate(() => document.documentElement.classList.contains('ra-reduce-motion')), 'reduced motion remembered after reload');

  // ---- reminder setting persists
  await a.goto(URL);
  await a.waitForSelector('[data-testid=lobby]');
  await rpc(a, 'setSettings', { publicProfile: true, showActivity: true, reminders: false });
  ok((await rpc(a, 'me')).me.settings.reminders === false, 'reminders can be turned off');

  ok(!errs.length, `no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
  await b.close();
  console.log(failures ? `\n${failures} failed` : '\nretention checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
