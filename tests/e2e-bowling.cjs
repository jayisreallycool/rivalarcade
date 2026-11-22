// Strike Bowling: plays a full game through the test hook, checks scoring/scoreboard/effects, and
// takes screenshots. Run against a test build (NEXT_PUBLIC_RA_TEST_AUTH=1).
const { chromium } = require('playwright');
const { login } = require('./helpers.cjs');
const URL = process.env.APP_URL || 'http://localhost:3000';
const ok = (c, m) => {
  if (!c) throw new Error('✗ ' + m);
  console.log('  ✓ ' + m);
};
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await (await b.newContext({ viewport: { width: 430, height: 860 } })).newPage();
  global.__pg = p;
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e)));
  await login(p, URL);
  await p.evaluate(() => localStorage.setItem('ra.bowl.oil', 'house'));
  await p.click('[data-testid=tile-strike-bowling]');
  await p.click('[data-testid=mode-practice]');
  await p.waitForSelector('text=TAP TO PLAY');
  await p.click('[data-testid=bowl-locker-open]');
  await p.waitForSelector('[data-testid=bowl-locker]');
  ok((await p.$$('[data-testid^=bowl-skin-]')).length === 8, 'ball locker lists 8 finishes');
  await p.click('[data-testid=bowl-skin-pearl]');
  await p.screenshot({ path: 'tests/artifacts/bowl-locker.png' });
  await p.click('[data-testid=bowl-locker] [aria-label=Close]');
  await p.click('text=TAP TO PLAY');
  await p.waitForFunction(() => window.__bowl && window.__bowl.state().pause <= 0, null, { timeout: 20000 });
  await p.waitForSelector('[data-testid=bowl-spin]', { timeout: 10000 });
  await p.waitForTimeout(3500);
  ok(await p.$('[data-testid=bowl-hint]'), 'animated swipe hint while lining up');
  ok(await p.$('[data-testid=bowl-scorecard]'), 'scorecard shown');
  ok(/OIL|SHOT/.test(await p.innerText('[data-testid=bowl-oil]')), 'oil pattern shown');
  // spin dial
  await p.click('[aria-label="Spin right"]');
  await p.click('[aria-label="Spin right"]');
  ok((await p.innerText('[data-testid=bowl-spin-value]')).includes('2'), 'spin dial sets spin');
  // step back by dragging down
  const z0 = await p.evaluate(() => window.__bowl.state().z);
  await p.mouse.move(120, 600);
  await p.mouse.down();
  await p.mouse.move(130, 640, { steps: 4 });
  await p.mouse.move(140, 700, { steps: 8 });
  await p.mouse.up();
  const z1 = await p.evaluate(() => window.__bowl.state().z);
  ok(z1 > z0 + 0.3, `drag down steps back on the approach (${z0.toFixed(2)} → ${z1.toFixed(2)})`);
  // twirl two circles anticlockwise → spin left
  await p.click('[aria-label="Spin left"]');
  await p.click('[aria-label="Spin left"]');
  await p.mouse.move(300, 560);
  await p.mouse.down();
  for (let k = 0; k <= 80; k++) {
    const a = -(k / 40) * Math.PI * 2;
    await p.mouse.move(300 + Math.cos(a) * 50, 560 + Math.sin(a) * 50);
  }
  await p.mouse.up();
  const sp = await p.evaluate(() => window.__bowl.state().spin);
  ok(sp < 0, `twirling sets spin (${sp})`);
  await p.waitForTimeout(600);
  await p.screenshot({ path: 'tests/artifacts/bowl-aim.png' });
  // a real swipe throw
  await p.click('[aria-label="Spin right"]');
  await p.click('[aria-label="Spin right"]');
  await p.waitForTimeout(800);
  const bs = await p.evaluate(() => window.__bowl.state().screen);
  ok(bs.y < 860 - 150 && bs.y > 400, `ball sits clear of the controls (y ${Math.round(bs.y)})`);
  // a real-speed flick from the ball (pointer events at ~120 Hz, like a phone)
  await p.evaluate(async ({ x, y }) => {
    const el = document.querySelector('[data-testid=game-surface]');
    Element.prototype.setPointerCapture = () => {};
    const r = el.getBoundingClientRect();
    const fire = (type, px, py) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: r.left + px, clientY: r.top + py }));
    const wait = (ms) => new Promise((res) => setTimeout(res, ms));
    fire('pointerdown', x, y);
    void wait;
    for (let k = 1; k <= 18; k++) fire('pointermove', x - k * 0.3, y - k * 15);
    fire('pointerup', x - 6, y - 270);
  }, bs);
  await p.waitForTimeout(700);
  ok(await p.evaluate(() => window.__bowl.state().rolling), 'swipe up bowls the ball');
  await p.screenshot({ path: 'tests/artifacts/bowl-rolling.png' });
  await p.waitForFunction(() => !window.__bowl.state().rolling && window.__bowl.state().pause <= 0, null, { timeout: 20000 });
  // bowl out the game: the house-oil strike line on full racks, straight at the rest otherwise
  let strikes = 0;
  let pinCam = false;
  let fin = null;
  for (let shots = 0; shots < 26; shots++) {
    await p.waitForFunction(() => !window.__bowl || window.__bowl.state().over || (!window.__bowl.state().rolling && window.__bowl.state().pause <= 0), null, { timeout: 30000 });
    const st = await p.evaluate(() => window.__bowl && window.__bowl.state());
    if (!st || st.over) break;
    fin = st;
    const fr = st.rolls[st.frame - 1] || [];
    const tenthFresh = st.frame === 10 && (fr.length === 0 || fr[fr.length - 1] === 10 || (fr.length === 2 && fr[0] + fr[1] === 10));
    const fresh = fr.length === 0 || tenthFresh;
    const n0 = st.rolls.flat().length;
    const thrown = await p.evaluate((fresh) => (fresh ? window.__bowl.throw(0.3, 1.6, 0, 1.3, -1) : window.__bowl.throw(0, 1.4, 0, 1.2, 0)), fresh);
    if (!thrown) continue;
    if (!pinCam) {
      await p.waitForTimeout(2100);
      await p.screenshot({ path: 'tests/artifacts/bowl-pincam.png' });
      pinCam = true;
    }
    await p.waitForFunction((n0) => !window.__bowl || window.__bowl.state().rolls.flat().length > n0, n0, { timeout: 30000 });
    await p.waitForTimeout(250);
    const txt = (await p.$('[data-testid=bowl-shout]')) ? await p.innerText('[data-testid=bowl-shout]') : '';
    if (/STRIKE|DOUBLE|TURKEY|HAMBONE|BAGGER/.test(txt)) {
      strikes++;
      if (strikes === 1) await p.screenshot({ path: 'tests/artifacts/bowl-strike.png' });
      if (strikes === 3) await p.screenshot({ path: 'tests/artifacts/bowl-turkey.png' });
    }
    const after = await p.evaluate(() => window.__bowl && window.__bowl.state());
    if (after) fin = after;
  }
  ok(fin.rolls.length === 10, `ten frames bowled (${JSON.stringify(fin.rolls)})`);
  ok(strikes > 0, `strikes celebrated (${strikes})`);
  const flat = fin.rolls.flat();
  let want = 0;
  for (let f = 0, i = 0; f < 10; f++) {
    if (flat[i] === 10) { want += 10 + flat[i + 1] + flat[i + 2]; i += 1; }
    else if (flat[i] + flat[i + 1] === 10) { want += 10 + flat[i + 2]; i += 2; }
    else { want += flat[i] + flat[i + 1]; i += 2; }
  }
  const allStrikes = fin.rolls.slice(1).flat().every((n) => n === 10);
  ok(allStrikes && fin.total === want, `the house-oil strike line carries every rack; standard scoring gives ${fin.total} (expected ${want})`);
  await p.waitForSelector('[data-testid=bowl-shout]', { timeout: 6000 });
  await p.waitForTimeout(600);
  await p.screenshot({ path: 'tests/artifacts/bowl-final.png' });
  ok(Number(await p.innerText('[data-testid=bowl-total]')) === fin.total, `scoreboard total ${fin.total}`);
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
  await b.close();
  console.log('\nbowling checks passed');
})().catch(async (e) => {
  console.error(e);
  try { await global.__pg.screenshot({ path: 'tests/artifacts/bowl-fail.png' }); console.log(await global.__pg.evaluate(() => document.body.innerText.slice(0, 400))); } catch {}
  process.exit(1);
});
