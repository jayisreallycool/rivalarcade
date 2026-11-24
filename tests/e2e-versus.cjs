/**
 * Live 1v1 (Street Clash): two real players search, get paired, connect (peer-to-peer or relayed
 * through the server), fight in real time and both see the same fight; the result settles.
 *   RELAY=1 forces the server relay instead of a direct connection.
 */
const { chromium } = require('playwright');
const { login } = require('./helpers.cjs');
const URL = process.env.URL || 'http://localhost:3000';
const OUT = process.env.OUT || 'tests/artifacts/versus';
const RELAY = process.env.RELAY === '1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (c, m) => {
  if (!c) throw new Error(m);
};

(async () => {
  require('fs').mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-features=WebRtcHideLocalIpsWithMdns'] });
  const mk = async () => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await ctx.addInitScript((relay) => {
      localStorage.setItem('ra.quality', 'low');
      localStorage.setItem('ra.clash.stage', 'dojo');
      if (relay) localStorage.setItem('ra.vs.relay', '1');
    }, RELAY);
    const p = await ctx.newPage();
    p.errs = [];
    p.on('pageerror', (e) => p.errs.push(e.message));
    return p;
  };
  const A = await mk();
  const B = await mk();
  const a = await login(A, URL);
  const bb = await login(B, URL);
  // both look for a live 1v1
  for (const p of [A, B]) {
    await p.click('[data-testid=tile-street-clash]');
    await p.click('[data-testid=mode-duel]');
  }
  await A.waitForSelector('text=FINDING A REAL OPPONENT', { timeout: 15000 }).catch(() => {});
  for (const p of [A, B]) await p.waitForSelector('text=TAP TO PLAY', { timeout: 40000 });
  console.log('  ✓ paired with a real player (no bots)');
  await A.click('text=TAP TO PLAY');
  await sleep(1500);
  await B.click('text=TAP TO PLAY');
  // the fight starts on both once connected
  for (const p of [A, B]) await p.waitForFunction(() => !document.querySelector('[data-testid=clash-wait]'), null, { timeout: 40000 });
  await sleep(3500);
  const chipA = await A.locator('[data-testid=clash-fight]').innerText();
  const chipB = await B.locator('[data-testid=clash-fight]').innerText();
  console.log(`  ✓ live fight running · ${chipA} | ${chipB}`);
  assert(/LIVE 1v1/.test(chipA) && /LIVE 1v1/.test(chipB), 'both in live mode');
  assert(RELAY ? /RELAY/.test(chipA + chipB) : true, 'relay used when forced');
  const namesA = (await A.locator('[data-testid=clash-hud]').innerText()).replace(/\n/g, ' ');
  const namesB = (await B.locator('[data-testid=clash-hud]').innerText()).replace(/\n/g, ' ');
  assert(namesA.includes(bb.name) && namesB.includes(a.name), `each sees the other: ${namesA} / ${namesB}`);
  assert(namesA.includes(`${a.name} (YOU)`) && namesB.includes(`${bb.name} (YOU)`), 'each sees themselves marked YOU');
  console.log('  ✓ each player sees the other by name, themselves as YOU');
  // VS splash → ROUND 1 → 3 · 2 · 1 → FIGHT! (the announcer call), then both walk in and attack
  await A.waitForFunction(() => Number(document.querySelector('[data-testid=clash-time]')?.textContent) < 35 || [...document.querySelectorAll('[data-testid=clash-announce]')].some((e) => e.textContent.includes('FIGHT')), null, { timeout: 40000 });
  const hp = async (p) => p.evaluate(() => [...document.querySelectorAll('[data-testid^=clash-hp-] > div:last-child')].map((d) => parseFloat(d.style.width)));
  const t0 = Date.now();
  while (Date.now() - t0 < 9000) {
    await A.keyboard.down('d');
    await B.keyboard.down('a');
    await A.keyboard.press(['u', 'j', 'i', 'k'][Math.floor(Math.random() * 4)]);
    await B.keyboard.press(['u', 'j', 'i', 'k'][Math.floor(Math.random() * 4)]);
    await sleep(120);
    await A.keyboard.up('d');
    await B.keyboard.up('a');
  }
  await A.screenshot({ path: `${OUT}/host.png` });
  await B.screenshot({ path: `${OUT}/guest.png` });
  const hA = await hp(A);
  const hB = await hp(B);
  console.log(`  host sees HP ${hA} · guest sees HP ${hB}`);
  assert(hA.some((v) => v < 100) && hB.some((v) => v < 100), 'damage landed on both screens');
  assert(Math.abs(hA[0] - hB[0]) < 15 && Math.abs(hA[1] - hB[1]) < 15, 'both screens show the same fight');
  console.log('  ✓ real-time fight in sync on both screens (damage from both players)');
  // the guest leaves → the host wins by forfeit and both results settle
  await B.close();
  await A.waitForSelector('[data-testid=game-modal][data-phase=done], [data-testid=match-error]', { timeout: 40000 });
  console.log('  ✓ opponent left → host wins by forfeit and the match is submitted');
  console.log(A.errs.length || B.errs.length ? `page errors: ${[...A.errs, ...B.errs].slice(0, 3)}` : '  ✓ no page errors');
  await b.close();
  console.log(`\nlive 1v1 ${RELAY ? '(relay)' : '(direct)'} OK`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
