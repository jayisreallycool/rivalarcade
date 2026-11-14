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
