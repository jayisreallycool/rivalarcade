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
  // pointer helper: real-speed touch gestures on the play surface
  const gesture = (pts, gap = 0) =>
    p.evaluate(async ({ pts, gap }) => {
      const el = document.querySelector('[data-testid=game-surface]');
      Element.prototype.setPointerCapture = () => {};
      const r = el.getBoundingClientRect();
      const fire = (type, [x, y]) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: r.left + x, clientY: r.top + y }));
      fire('pointerdown', pts[0]);
      for (let i = 1; i < pts.length - 1; i++) {
        if (gap) await new Promise((res) => setTimeout(res, gap));
        fire('pointermove', pts[i]);
      }
      fire('pointerup', pts[pts.length - 1]);
    }, { pts, gap });
  // step back by dragging down on the lane (off the ball)
  const z0 = await p.evaluate(() => window.__bowl.state().z);
  await gesture([[90, 520], [92, 540], [95, 580], [96, 620]]);
  const z1 = await p.evaluate(() => window.__bowl.state().z);
  ok(z1 > z0 + 0.3, `drag down on the lane steps back (${z0.toFixed(2)} → ${z1.toFixed(2)})`);
  await p.waitForTimeout(800);
  // tap the ball to pick it up
  let bs = await p.evaluate(() => window.__bowl.state().screen);
  ok(bs.y < 860 - 150 && bs.y > 400, `ball sits clear of the controls (y ${Math.round(bs.y)})`);
  await gesture([[bs.x, bs.y], [bs.x + 1, bs.y], [bs.x + 1, bs.y]]);
  await p.waitForTimeout(500);
  ok(await p.evaluate(() => window.__bowl.state().held), 'tapping the ball picks it up');
  // rub it sideways to the left → left hook momentum
  bs = await p.evaluate(() => window.__bowl.state().screen);
  const rub = (dir, n) => {
    const pts = [[bs.x, bs.y]];
    for (let k = 0; k < n; k++) for (const o of [-40, 40]) pts.push([bs.x + o * dir * (k % 2 ? -1 : 1), bs.y + 2]);
    // only strokes in `dir` count much: make each pass long in that direction
    return pts;
  };
  // back-and-forth rub, starting to the left
  const strokes = [];
  for (let k = 0; k < 8; k++) strokes.push([bs.x - 25, bs.y], [bs.x - 50, bs.y], [bs.x - 10, bs.y], [bs.x + 30, bs.y], [bs.x + 50, bs.y], [bs.x + 10, bs.y], [bs.x - 30, bs.y]);
  await gesture([[bs.x, bs.y], ...strokes, [bs.x - 50, bs.y]]);
  void rub;
  const left = await p.evaluate(() => window.__bowl.state().spin);
  ok(left < -1, `rubbing the ball builds spin momentum (${left.toFixed(2)})`);
  await p.waitForTimeout(600);
  await p.screenshot({ path: 'tests/artifacts/bowl-spinning.png' });
  await p.waitForTimeout(1500);
  const faded = await p.evaluate(() => window.__bowl.state().spin);
  ok(Math.abs(faded) < Math.abs(left) && Math.abs(faded) > 0.2, `momentum fades slowly when you stop (${left.toFixed(2)} → ${faded.toFixed(2)})`);
  // rub right, much harder → flips to right hook
  // separate swipes to the right (finger lifted between, like spinning a globe) brake it and wind it the other way
  for (let k = 0; k < 7; k++) await gesture([[bs.x - 50, bs.y], [bs.x - 20, bs.y], [bs.x + 10, bs.y], [bs.x + 40, bs.y], [bs.x + 60, bs.y]]);
  const right = await p.evaluate(() => window.__bowl.state().spin);
  ok(right > 1, `rubbing the other way builds the other hook (${right.toFixed(2)})`);
  // camera: cycle to SIDE
  await p.click('[data-testid=bowl-cam]');
  await p.click('[data-testid=bowl-cam]');
  await p.click('[data-testid=bowl-cam]');
  ok((await p.innerText('[data-testid=bowl-cam]')).includes('SIDE') && (await p.evaluate(() => window.__bowl.state().cam)) === 'side', 'camera picker switches views');
  // flick up from the ball to bowl, keeping the gathered spin
  bs = await p.evaluate(() => window.__bowl.state().screen);
  const flick = [[bs.x, bs.y]];
  for (let k = 1; k <= 18; k++) flick.push([bs.x - k * 0.3, bs.y - k * 15]);
  await gesture(flick);
  await p.waitForTimeout(900);
  ok(await p.evaluate(() => window.__bowl.state().rolling), 'flick up bowls the ball');
  await p.screenshot({ path: 'tests/artifacts/bowl-cam-side.png' });
  await p.waitForFunction(() => !window.__bowl.state().rolling, null, { timeout: 30000 });
  await p.waitForTimeout(300);
  await p.screenshot({ path: 'tests/artifacts/bowl-result.png' });
  // back to AUTO for the rest
  await p.waitForFunction(() => window.__bowl.state().pause <= 0, null, { timeout: 30000 });
  for (let k = 0; k < 3; k++) await p.click('[data-testid=bowl-cam]');
  ok((await p.evaluate(() => window.__bowl.state().cam)) === 'auto', 'back to AUTO camera');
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
      await p.waitForTimeout(450);
      await p.screenshot({ path: 'tests/artifacts/bowl-cam-chase.png' });
      await p.waitForTimeout(1250);
      await p.screenshot({ path: 'tests/artifacts/bowl-cam-auto-late.png' });
      await p.waitForTimeout(450);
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
