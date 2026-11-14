// Plays Canopy Swing in a real browser with the aimed hook: presses when the aim line would bite
// a vine, lets go in the launch window, re-arms after a miss. Also reports the frame rate.
// APP_URL=http://localhost:3000 node tests/swing-bot.cjs
const { chromium } = require('playwright');
const { login } = require('./helpers.cjs');
const URL = process.env.APP_URL || 'http://localhost:3000';
const OUT = 'tests/artifacts/swing';
(async () => {
  require('fs').mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await login(p, URL);
  await p.click('[data-testid=tile-canopy-swing]');
  await p.click('[data-testid=mode-practice]');
  await p.waitForSelector('text=TAP TO PLAY', { timeout: 30000 });
  await p.click('text=TAP TO PLAY');
  await p.waitForTimeout(3300);
  await p.evaluate(() => {
    window.__frames = 0;
    const f = () => { window.__frames++; requestAnimationFrame(f); };
    requestAnimationFrame(f);
  });
  const t0 = Date.now();
  let down = false, shots = 0, catches = 0, releases = 0, last = '';
  const seen = new Set();
  await p.mouse.move(195, 500);
  while (Date.now() - t0 < 90000) {
    if (await p.locator('[data-testid=match-results]').count()) break;
    const st = await p.evaluate(() => document.querySelector('[data-testid=game-surface] canvas')?.dataset.shot);
    if (st === 'hang' && last === 'hook') catches++;
    if (!seen.has(st)) { seen.add(st); await p.screenshot({ path: `${OUT}/state-${st}.png` }); }
    if (st === 'release' && (down || releases === 0)) {
      if (down) await p.mouse.up(); else await p.mouse.click(195, 500);
      down = false; releases++;
    } else if (st === 'reach' && !down) {
      await p.mouse.down(); down = true; shots++;
    } else if (st === 'fly' && down) {
      await p.mouse.up(); down = false; // missed: re-arm
    }
    last = st;
    await p.waitForTimeout(16);
  }
  const secs = (Date.now() - t0) / 1000;
  const fps = await p.evaluate((s) => Math.round(window.__frames / s), secs);
  const score = await p.locator('[data-testid=your-score]').innerText().catch(() => '?');
  await p.screenshot({ path: `${OUT}/9-end.png` });
  console.log(JSON.stringify({ shots, catches, releases, secs: Math.round(secs), fps, score, states: [...seen], errs: errs.slice(0, 3) }));
  await b.close();
})();
