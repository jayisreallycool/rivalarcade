// Gunner Rush: battle screens (lock, waves, clear, GO), the HIGH/LOW ROAD fork and its ×2 scoring,
// the new enemies (paratroopers, snipers, brutes), boss backup, and screenshots of each zone's
// backdrop. Run against a test build (NEXT_PUBLIC_RA_TEST_AUTH=1).
const { chromium } = require('playwright');
const { login } = require('./helpers.cjs');
const URL = process.env.APP_URL || 'http://localhost:3000';
const ok = (c, m) => {
  if (!c) throw new Error('✗ ' + m);
  console.log('  ✓ ' + m);
};
const ART = 'tests/artifacts';
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: 430, height: 860 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e)));
  await login(p, URL);
  const gr = () => p.evaluate(() => window.__gr);
  const open = async (hooks) => {
    await p.evaluate((h) => {
      for (const k of ['ra.gun.stage', 'ra.gun.boss', 'ra.gun.zone', 'ra.gun.fork', 'ra.gun.suit']) localStorage.removeItem(k);
      localStorage.setItem('ra.gun.god', '1');
      for (const [k, v] of Object.entries(h)) localStorage.setItem(k, v);
    }, hooks);
    await p.click('[data-testid=tile-gunner-rush]');
    await p.click('[data-testid=mode-practice]');
    await p.waitForSelector('text=TAP TO PLAY');
    await p.click('text=TAP TO PLAY');
    await p.waitForFunction(() => window.__gr && window.__gr.playing, null, { timeout: 20000 });
  };
  const close = async () => {
    await p.keyboard.up('d');
    await p.keyboard.up('j');
    await p.goto(URL);
    await p.waitForSelector('[data-testid=tile-gunner-rush]');
  };

  // 1) run right into the first battle screen
  await open({});
  let g = await gr();
  ok(g.zones.length === 3 && g.zones.every((z) => z[0] === 'wait'), 'three battle screens per mission');
  ok(g.hiDecks.length >= 3 && g.ramps.length === 2, `two forks with high-road deck chains (${g.hiDecks.length} decks)`);
  await p.keyboard.down('d');
  // run right, hopping now and then (cliff steps need a jump)
  for (let i = 0; i < 60 && (await gr()).zones[0][0] !== 'fight'; i++) {
    await p.keyboard.press('Space');
    await p.waitForTimeout(700);
  }
  g = await gr();
  const lock = g.zones[0][3];
  ok(g.camX <= lock - g.halfW + 0.05, 'the camera locks at the screen edge');
  await p.waitForSelector('[data-testid=gun-zone]');
  ok(/SCREEN 1/.test(await p.innerText('[data-testid=gun-zone]')), 'enemies-left counter shows');
  await p.keyboard.down('j');
  await p.waitForTimeout(4000);
  g = await gr();
  ok(g.p[0] <= lock - 0.39, `you can't leave until it's clear (x ${g.p[0]} / gate ${lock})`);
  ok(g.foes.some((f) => f[6] === 1), 'units rally into the screen');
  await p.screenshot({ path: `${ART}/gun-zone-fight.png` });
  const left0 = Number(await p.innerText('[data-testid=gun-zone-left]'));
  // finish it off quickly
  for (let i = 0; i < 40; i++) {
    g = await gr();
    if (g.zones[0][0] === 'clear') break;
    await p.evaluate(() => window.__grt.killZone());
    await p.waitForTimeout(400);
  }
  g = await gr();
  ok(g.zones[0][0] === 'clear', `screen clears once all ${g.zones[0][2]} units are down (counter started at ${left0})`);
  ok(g.breakdown.some((x) => x.label === 'Screens cleared'), 'screen-clear bonus scored');
  await p.waitForSelector('[data-testid=gun-fork]', { timeout: 4000 });
  ok(/HIGH ROAD/.test(await p.innerText('[data-testid=gun-fork]')) && /LOW ROAD/.test(await p.innerText('[data-testid=gun-fork]')), 'fork arrows: HIGH ROAD ×2 and LOW ROAD ×1');
  await p.keyboard.up('j');
  await p.keyboard.up('d');
  await p.waitForTimeout(600);
  await p.screenshot({ path: `${ART}/gun-fork.png` });

  // 2) take the HIGH ROAD with real jumps: ramp, then the first deck
  const ramp = g.ramps[0];
  await p.evaluate((x) => window.__grt.tp(x), ramp[0] - 1.2);
  await p.waitForTimeout(300);
  await p.keyboard.press('Space');
  await p.keyboard.down('d');
  await p.waitForFunction(() => window.__gr.ground && window.__gr.p[1] > 1.2, null, { timeout: 3000 });
  await p.keyboard.up('d');
  ok(true, 'jumped up onto the on-ramp');
  await p.evaluate((x) => window.__grt.tp(x, window.__gr.ramps[0][2]), ramp[0] + 0.4);
  await p.waitForTimeout(300);
  await p.keyboard.press('Space');
  await p.keyboard.down('d');
  await p.waitForFunction(() => window.__gr.route !== null, null, { timeout: 6000 });
  g = await gr();
  ok(g.route === 'hi', `landed on the high road (y ${g.p[1]})`);
  await p.keyboard.up('d');
  ok(/HIGH ROAD/.test(await p.innerText('[data-testid=gun-route]')), 'HIGH ROAD ×2 chip');
  await p.waitForTimeout(1500);
  await p.screenshot({ path: `${ART}/gun-high-road.png` });
  g = await gr();
  ok(g.foes.some((f) => f[7] > 2.5 && f[0] !== 'drone' && f[0] !== 'jet'), 'the high road decks are held');
  const s0 = g.score;
  await p.evaluate(() => window.__grt.killAll());
  g = await gr();
  ok(g.breakdown.some((x) => /High road/.test(x.label)), `high-road kills pay double (+${g.score - s0})`);
  // fall off: drop to the low road
  await p.evaluate(() => window.__grt.tp(window.__gr.hiDecks[1][0] - 0.5, undefined));
  await p.waitForFunction(() => window.__gr.route === 'lo', null, { timeout: 4000 });
  ok(true, 'falling off the high road drops you to ×1');
  await close();

  // 3) new enemies: paratrooper, sniper laser, brute
  await open({ 'ra.gun.stage': '2' });
  await p.waitForTimeout(1200);
  await p.evaluate(() => {
    window.__grt.killAll();
    window.__grt.spawnPara();
    window.__grt.spawnSniper();
    window.__grt.spawnBrute();
  });
  await p.waitForTimeout(400);
  g = await gr();
  ok(g.foes.some((f) => f[5] === 1 && f[7] > 3), 'a paratrooper drops in from above');
  ok(g.foes.some((f) => f[4] === 'sniper') && g.foes.some((f) => f[4] === 'brute' && f[3] >= 7), 'sniper and armoured brute spawn');
  await p.waitForTimeout(2400);
  await p.screenshot({ path: `${ART}/gun-new-enemies.png` });
  await p.waitForFunction(() => !window.__gr.foes.some((f) => f[5] === 1), null, { timeout: 8000 });
  ok(true, 'the paratrooper lands and fights');
  await close();

  // 3b) power-ups and a mech drop
  await open({ 'ra.gun.stage': '1' });
  await p.waitForTimeout(800);
  await p.evaluate(() => window.__grt.killAll());
  for (const k of ['rapid', 'power', 'speed', 'C']) {
    await p.evaluate((k) => window.__grt.drop(k), k);
    await p.waitForTimeout(700);
  }
  let st = await p.evaluate(() => window.__grt.state());
  ok(st.rapidT > 8 && st.powerT > 8 && st.speedT > 8, 'rapid fire, double damage and speed boots are timed');
  ok(st.weapon === 'C', 'enemy chaser weapon picked up');
  ok(await p.$('[data-testid=gun-rapid]') && await p.$('[data-testid=gun-power]'), 'power-up timers on the HUD');
  await p.evaluate(() => window.__grt.drop('mech'));
  await p.waitForTimeout(600);
  g = await gr();
  ok(g.foes.some((f) => f[0] === 'suit'), 'M power-up drops a mech next to you');
  const sx = g.foes.find((f) => f[0] === 'suit')[1];
  await p.evaluate((x) => window.__grt.tp(x), sx);
  await p.waitForTimeout(700);
  st = await p.evaluate(() => window.__grt.state());
  ok(st.suit > 0 && st.mechT > 20, `in the ${st.mech} mech with ${st.mechT.toFixed(0)}s of power`);
  await p.keyboard.down('j');
  await p.waitForTimeout(1500);
  await p.screenshot({ path: `${ART}/gun-mech.png` });
  await p.keyboard.up('j');
  await close();

  // 4) boss backup
  await open({ 'ra.gun.boss': '1' });
  await p.keyboard.down('d');
  await p.waitForFunction(() => window.__gr.foes.some((f) => f[0] === 'boss'), null, { timeout: 15000 });
  await p.waitForFunction(() => window.__gr.foes.filter((f) => f[0] !== 'boss' && f[0] !== 'hostage' && f[0] !== 'suit' && f[0] !== 'crate').length > 0, null, { timeout: 20000 });
  ok(true, 'the boss calls in backup');
  await p.screenshot({ path: `${ART}/gun-boss-backup.png` });
  await close();

  // 5) backdrops: one screenshot per zone
  for (const st of [2, 3, 4, 5, 6]) {
    await open({ 'ra.gun.stage': String(st) });
    await p.waitForTimeout(1800);
    await p.screenshot({ path: `${ART}/gun-zone-${st}.png` });
    await close();
  }
  // 6) phone: multi-touch holds survive (stick + FIRE held together, JUMP and DASH tapped on top)
  {
    const mctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const m = await mctx.newPage();
    m.on('pageerror', (e) => errors.push(String(e)));
    await login(m, URL);
    await m.evaluate(() => {
      localStorage.setItem('ra.gun.god', '1');
      localStorage.setItem('ra.gun.auto', '0');
    });
    await m.tap('[data-testid=tile-gunner-rush]');
    await m.tap('[data-testid=mode-practice]');
    await m.waitForSelector('text=TAP TO PLAY');
    await m.tap('text=TAP TO PLAY');
    await m.waitForFunction(() => window.__gr && window.__gr.playing, null, { timeout: 20000 });
    await m.waitForTimeout(600);
    const cdp = await mctx.newCDPSession(m);
    const box = async (sel) => {
      const r = await m.locator(sel).boundingBox();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    };
    const fireB = await box('[data-testid=gun-fire]');
    const jumpB = await box('[data-testid=gun-jump]');
    const dashB = await box('[data-testid=gun-dash]');
    const stickP = { x: 90, y: 700 };
    const T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((q) => ({ x: q.x, y: q.y, id: q.id, radiusX: 8, radiusY: 8, force: 1 })) });
    const scroll0 = await m.evaluate(() => [window.scrollY, document.scrollingElement.scrollTop]);
    const st = { ...stickP, id: 1 };
    const fi = { ...fireB, id: 2 };
    await T('touchStart', [st]);
    await T('touchMove', [{ ...st, x: st.x + 40 }]);
    await T('touchStart', [{ ...st, x: st.x + 40 }, fi]);
    const x0 = (await m.evaluate(() => window.__gr.p[0]));
    let firingAll = true;
    for (let i = 0; i < 12; i++) {
      // wiggle both held fingers a little, like a real thumb does
      await T('touchMove', [{ ...st, x: st.x + 40 + (i % 3) * 6, y: st.y + (i % 2) * 5 }, { ...fi, x: fi.x + (i % 2) * 7 }]);
      if (i === 4) {
        await T('touchStart', [{ ...st, x: st.x + 40 }, fi, { ...jumpB, id: 3 }]);
        await T('touchMove', [{ ...st, x: st.x + 40 }, fi]);
      }
      if (i === 8) {
        await T('touchStart', [{ ...st, x: st.x + 40 }, fi, { ...dashB, id: 4 }]);
        await T('touchMove', [{ ...st, x: st.x + 40 }, fi]);
      }
      await m.waitForTimeout(250);
      const q = await m.evaluate(() => window.__gr.firing);
      if (!q) console.log('    not firing at step', i);
      firingAll = firingAll && q;
    }
    const g2 = await m.evaluate(() => window.__gr);
    ok(firingAll, 'FIRE stays held through 3s of thumb wiggle and extra taps');
    ok(g2.p[0] > x0 + 4, `the stick keeps running while FIRE is held (moved ${(g2.p[0] - x0).toFixed(1)})`);
    await m.screenshot({ path: `${ART}/gun-touch.png` });
    await T('touchEnd', []);
    await m.waitForTimeout(300);
    const g3 = await m.evaluate(() => window.__gr);
    ok(!g3.firing, 'lifting every finger releases everything');
    const scroll1 = await m.evaluate(() => [window.scrollY, document.scrollingElement.scrollTop]);
    ok(scroll1.join() === scroll0.join(), `the page never scrolls under the game (${scroll0} → ${scroll1})`);
    await mctx.close();
  }
  ok(errors.length === 0, 'no page errors ' + errors.join(' | '));
  await b.close();
  console.log('gunner rush e2e passed');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
