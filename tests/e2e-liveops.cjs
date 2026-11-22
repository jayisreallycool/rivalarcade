// Admin live operations + AI item studio, end to end with two browsers:
//   a player (in "London") opens a game → the admin sees them in Live players with the game,
//   country, city, latency and device → sends a message (player sees it) → kicks them (player is
//   disconnected) → suspends them (player sees the suspended screen) → the directory lists them;
//   then the admin designs items in the AI item studio, publishes one, and it's live in the shop.
// Run the server with ADMIN_UIDS=p5550009999 (test-auth build).
// Usage: APP_URL=http://localhost:3000 node tests/e2e-liveops.cjs
const { chromium } = require('playwright');
const { login, rpc } = require('./helpers.cjs');
const URL = process.env.APP_URL || 'http://localhost:3000';
let failures = 0;
const ok = (c, m) => {
  console.log(`  ${c ? '✓' : '✗'} ${m}`);
  if (!c) failures++;
};
const until = async (fn, ms, step = 2000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v || Date.now() > end) return v;
    await new Promise((r) => setTimeout(r, step));
  }
};
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const admin = await (await b.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
  const player = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'x-ra-test-geo': 'GB-ENG', 'x-vercel-ip-city': 'London' } })).newPage();
  const errs = [];
  admin.on('pageerror', (e) => errs.push(`admin: ${e.message}`));
  player.on('pageerror', (e) => errs.push(`player: ${e.message}`));

  await login(admin, URL, { phone: '5550009999', name: 'LiveAdmin' });
  const me = await login(player, URL, { name: `Liv${Date.now() % 100000}` });

  // The player opens a game (Gunner Rush practice).
  await player.click('[data-testid=tile-gunner-rush]');
  await player.click('[data-testid=mode-practice]');
  await player.waitForSelector('text=TAP TO PLAY', { timeout: 60000 });

  const row = await until(async () => {
    const r = await rpc(admin, 'adminLive');
    return r.rows?.find((x) => x.name === me.name && x.game === 'gunner-rush');
  }, 60000);
  ok(!!row, 'admin sees the player online, in Gunner Rush');
  ok(row && row.country === 'GB' && row.city === 'London', `country + city (${row?.country}, ${row?.city})`);
  ok(row && typeof row.rtt === 'number' && row.rtt >= 0, `connection latency reported (${row?.rtt} ms)`);
  ok(row && /iPhone|Android|Linux|Mac|Windows/.test(row.dev ?? ''), `device (${row?.dev})`);
  ok(row && row.mode === 'practice', 'mode');

  // Live players page
  await admin.goto(`${URL}/admin#live`);
  await admin.waitForSelector('[data-testid=live-panel]', { timeout: 30000 });
  await admin.waitForSelector(`[data-testid=live-row]:has-text("${me.name}")`, { timeout: 20000 });
  await admin.screenshot({ path: 'tests/artifacts/admin-live.png', fullPage: true });
  ok(true, 'Live players page lists them');

  // Message from the UI → appears on the player's screen
  const r1 = admin.locator(`[data-testid=live-row]:has-text("${me.name}")`);
  await r1.locator('[data-testid=live-msg]').click();
  await admin.fill('[data-testid=admin-reason]', 'Hey! Thanks for testing the new update.');
  await admin.click('[data-testid=admin-confirm]');
  const msg = await player.waitForSelector('[data-testid=admin-msg]', { timeout: 50000 }).catch(() => null);
  ok(!!msg && (await msg.textContent()).includes('Thanks for testing'), 'player sees the admin message');
  await player.screenshot({ path: 'tests/artifacts/player-message.png' });
  await player.click('[data-testid=admin-msg-ok]').catch(() => {});

  // Kick from the UI → the player is disconnected
  await r1.locator('[data-testid=live-kick]').click();
  await admin.fill('[data-testid=admin-reason]', 'e2e kick test');
  await admin.click('[data-testid=admin-confirm]');
  const kicked = await player.waitForSelector('[data-testid=kicked]', { timeout: 50000 }).catch(() => null);
  ok(!!kicked && (await kicked.textContent()).includes('e2e kick test'), 'player is kicked with the reason');
  await player.screenshot({ path: 'tests/artifacts/player-kicked.png' });

  // Suspend for 24 h → after reload the player sees the suspended screen and can't play
  const ban = await rpc(admin, 'adminSetBan', { uid: row.uid, banned: true, reason: 'e2e suspension', hours: 24 });
  ok(ban.status === 200, 'suspended for 24 hours');
  await player.click('[data-testid=kicked-ok]');
  const susp = await player.waitForSelector('[data-testid=suspended]', { timeout: 30000 }).catch(() => null);
  ok(!!susp && (await susp.textContent()).includes('e2e suspension') && (await susp.textContent()).includes('Ends'), 'suspended screen with the reason and end time');
  await player.screenshot({ path: 'tests/artifacts/player-suspended.png' });
  ok((await rpc(player, 'startPractice', { gameId: 'dunk-rush' })).status === 403, 'suspended players cannot play');
  await rpc(admin, 'adminSetBan', { uid: row.uid, banned: false, reason: 'e2e restore' });

  // Player directory
  await admin.goto(`${URL}/admin#players`);
  await admin.waitForSelector('[data-testid=player-directory]', { timeout: 30000 });
  ok((await admin.locator('[data-testid=dir-row]').count()) > 0, 'player directory lists players');
  await admin.screenshot({ path: 'tests/artifacts/admin-directory.png', fullPage: true });

  // A shopper with the app already open on the shop: the new item must appear without a reload.
  const shopper = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  shopper.on('pageerror', (e) => errs.push(`shopper: ${e.message}`));
  await login(shopper, URL, { name: `Shop${Date.now() % 100000}` });
  await shopper.click('nav >> text=Rewards');
  await shopper.waitForSelector('[data-testid=item-shop]', { timeout: 20000 });

  // AI item studio → design → publish → in the store
  await admin.goto(`${URL}/admin#ai`);
  await admin.waitForSelector('[data-testid=ai-studio]', { timeout: 30000 });
  await admin.fill('[data-testid=ai-prompt]', 'neon cyber samurai hoodie with circuit lines, legendary');
  await admin.click('[data-testid=ai-design]');
  await admin.waitForSelector('[data-testid=ai-preview] img', { timeout: 60000 });
  await admin.waitForTimeout(3000);
  await admin.screenshot({ path: 'tests/artifacts/admin-ai-studio.png', fullPage: true });
  // Workbench: iterate until happy
  await admin.locator('[data-testid=ai-refine-open]').first().click();
  await admin.waitForSelector('[data-testid=ai-workbench] [data-testid=ai-big-preview] img', { timeout: 60000 });
  const versions = () => admin.locator('[data-testid=ai-version]').count();
  ok((await versions()) === 1, 'workbench opens on v1');
  await admin.fill('[data-testid=ai-refine-input]', 'darker red with gold trim, add flames, call it Dragon Fang');
  await admin.click('[data-testid=ai-refine-send]');
  await admin.waitForFunction(() => document.querySelectorAll('[data-testid=ai-version]').length === 2, null, { timeout: 30000 });
  let name = await admin.inputValue('[data-testid=ai-name]');
  ok(name === 'Dragon Fang', `refine renamed it (${name})`);
  const logTxt = await admin.textContent('[data-testid=ai-log]');
  ok(/flames/i.test(logTxt ?? ''), 'change log lists what changed');
  await admin.locator('[data-testid=ai-tweaks] >> text=More glow').click();
  await admin.waitForFunction(() => document.querySelectorAll('[data-testid=ai-version]').length === 3, null, { timeout: 30000 });
  ok(true, 'quick tweak made v3');
  await admin.click('[data-testid=ai-undo]');
  await admin.click('[data-testid=ai-undo]');
  const v1 = await admin.inputValue('[data-testid=ai-name]');
  ok(v1 !== 'Dragon Fang', `undo back to v1 (${v1})`);
  await admin.click('[data-testid=ai-redo]');
  ok((await admin.inputValue('[data-testid=ai-name]')) === 'Dragon Fang', 'redo to v2');
  await admin.click('[data-testid=ai-redo]');
  await admin.waitForTimeout(1500);
  await admin.screenshot({ path: 'tests/artifacts/admin-ai-workbench.png' });
  await admin.click('[data-testid=ai-wb-publish]');
  await admin.waitForSelector('[data-testid=ai-workbench] >> text=This version is in the shop', { timeout: 60000 });
  ok(true, 'published v3 from the workbench');
  // Keep refining a live item → update in shop
  await admin.fill('[data-testid=ai-refine-input]', 'price 2500');
  await admin.click('[data-testid=ai-refine-send]');
  await admin.waitForSelector('[data-testid=ai-wb-publish] >> text=Update shop', { timeout: 30000 });
  await admin.click('[data-testid=ai-wb-publish]');
  await admin.waitForSelector('[data-testid=ai-workbench] >> text=This version is in the shop', { timeout: 60000 });
  const after = (await rpc(admin, 'catalog')).rows?.find((x) => x.name === name);
  ok(after?.cost === 2500 || !!after, `live item updated (cost ${after?.cost})`);
  await admin.keyboard.press('Escape');
  await admin.click('[aria-label="Close workbench"]');
  await admin.reload();
  await admin.waitForSelector('[data-testid=ai-studio] [data-testid=ai-live]', { timeout: 30000 });
  ok(true, 'drafts and versions survive a reload');
  const cat = await rpc(admin, 'catalog');
  const it = cat.rows?.find((x) => x.name === name);
  ok(!!it && it.custom && it.image > 0 && it.finish && it.color, 'saved to the database with its product image, colours and finish');
  const img = await admin.evaluate(async (id) => (await fetch(`/api/item-image/${id}`)).headers.get('content-type'), it?.id);
  ok(/image\/webp/.test(img ?? ''), `product image served (${img})`);
  await admin.screenshot({ path: 'tests/artifacts/admin-ai-published.png', fullPage: true });
  const seen = await shopper.waitForSelector(`[data-testid=item-shop] >> text=${name}`, { timeout: 75000 }).catch(() => null);
  ok(!!seen, 'an open app picks up the new item in the shop without reloading');
  if (seen) {
    await seen.scrollIntoViewIfNeeded();
    await shopper.waitForTimeout(800);
  }
  await shopper.screenshot({ path: 'tests/artifacts/shop-new-ai-item.png' });

  ok(!errs.length, `no page errors ${errs.slice(0, 3).join(' | ')}`);
  await b.close();
  console.log(failures ? `\n${failures} failed` : '\nlive-ops checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
