// Plays the skill-upgraded games in a real browser (practice mode) with simple input bots and
// screenshots them: checks they run, score and finish without page errors.
// APP_URL=http://localhost:3000 node tests/skill-playtest.cjs [game…]
const { chromium } = require('playwright');
const { login } = require('./helpers.cjs');
const URL = process.env.APP_URL || 'http://localhost:3000';
const OUT = 'tests/artifacts/skill';
const GPU = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const ALL = ['slice-storm', 'cyber-reflex', 'gem-surge', 'brick-blitz', 'dunk-rush', 'fight-night', 'sky-stack', 'axe-spin', 'beat-tiles', 'prism-hop', 'neon-dash'];
const only = process.argv.slice(2);

const bots = {
  // swipe back and forth across the lower-middle of the screen, where fruit flies
  'slice-storm': async (p, i) => {
    const y = 330 + (i % 5) * 70;
    await p.mouse.move(i % 2 ? 360 : 30, y);
    await p.mouse.down();
    await p.mouse.move(i % 2 ? 30 : 360, y - 40, { steps: 8 });
    await p.mouse.up();
  },
  // tap a grid of spots (some hits, some misses)
  'cyber-reflex': async (p, i) => {
    await p.mouse.click(60 + ((i * 97) % 280), 240 + ((i * 53) % 330));
  },
  // swipe gems on the board in all directions
  'gem-surge': async (p, i) => {
    const x = 70 + ((i * 47) % 250);
    const y = 300 + ((i * 61) % 260);
    const d = [[40, 0], [-40, 0], [0, 40], [0, -40]][i % 4];
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x + d[0], y + d[1], { steps: 4 });
    await p.mouse.up();
  },
  // aim at alternating angles (banking off the walls) and fire
  'brick-blitz': async (p, i) => {
    await p.mouse.move(195, 700);
    await p.mouse.down();
    await p.mouse.move(i % 2 ? 40 : 350, 330, { steps: 6 });
    await p.mouse.up();
    await p.waitForTimeout(500);
    await p.mouse.click(195, 450); // fast-forward the volley
  },
  // drag up from the bottom with varied power and a little aim
  'dunk-rush': async (p, i) => {
    await p.mouse.move(195, 720);
    await p.mouse.down();
    await p.mouse.move(195 + ((i % 3) - 1) * 6, 720 - (230 + (i % 4) * 40), { steps: 8 });
    await p.mouse.up();
    await p.waitForTimeout(900);
  },
  // jabs both sides, an occasional haymaker, slip and block
  'fight-night': async (p, i) => {
    const k = i % 6;
    if (k < 3) await p.mouse.click(k % 2 ? 300 : 90, 450);
    else if (k === 3) {
      await p.mouse.move(100, 600);
      await p.mouse.down();
      await p.mouse.move(100, 380, { steps: 5 });
      await p.mouse.up();
    } else if (k === 4) {
      await p.mouse.move(250, 450);
      await p.mouse.down();
      await p.mouse.move(110, 450, { steps: 5 });
      await p.mouse.up();
    } else await p.mouse.click(195, 450);
  },
  'sky-stack': async (p, i) => {
    await p.mouse.click(195, 450);
    await p.waitForTimeout(500 + ((i * 37) % 300));
  },
  'axe-spin': async (p) => {
    await p.mouse.click(195, 600);
    await p.waitForTimeout(450);
  },
  'beat-tiles': async (p, i) => {
    await p.keyboard.press('DFJK'[(i * 7) % 4]);
  },
  'prism-hop': async (p) => {
    await p.mouse.click(195, 500);
    await p.waitForTimeout(120);
  },
  'neon-dash': async (p, i) => {
    const d = [[-90, 0], [90, 0], [0, -90], [0, 90]][(i * 3) % 4];
    await p.mouse.move(195, 500);
    await p.mouse.down();
    await p.mouse.move(195 + d[0], 500 + d[1], { steps: 4 });
    await p.mouse.up();
    await p.waitForTimeout(250);
  },
};

(async () => {
  require('fs').mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ args: GPU });
  let failures = 0;
  for (const id of only.length ? only : ALL) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => m.type() === 'error' && /shader|THREE|TypeError|ReferenceError/.test(m.text()) && errs.push(m.text().slice(0, 160)));
    await p.goto(URL);
    await p.waitForSelector('[data-testid=lobby], [data-testid=phone-input]', { timeout: 30000 });
    if (await p.locator('[data-testid=phone-input]').count()) await login(p, URL);
    await p.waitForTimeout(1200);
    await p.click(`[data-testid=tile-${id}]`);
    await p.click('[data-testid=mode-practice]');
    await p.waitForSelector('text=TAP TO PLAY', { timeout: 30000 });
    await p.click('text=TAP TO PLAY');
    await p.waitForTimeout(3300);
    const t0 = Date.now();
    let i = 0;
    let shot = 0;
    while (Date.now() - t0 < (id === 'fight-night' ? 160_000 : 75_000)) {
      if (await p.locator('[data-testid=match-results]').count()) break;
      await bots[id](p, i++).catch(() => {});
      if (Date.now() - t0 > (shot + 1) * 20_000 && shot < 3) await p.screenshot({ path: `${OUT}/${id}-${++shot}.png` });
      await p.waitForTimeout(id === 'cyber-reflex' ? 120 : 200);
    }
    // finish untimed games through the test hook so the results screen is checked too
    if (!(await p.locator('[data-testid=match-results]').count())) await p.click('[data-testid=test-finish]', { force: true }).catch(() => {});
    await p.waitForSelector('[data-testid=match-results]', { timeout: 20000 }).catch(() => {});
    const done = await p.locator('[data-testid=match-results]').count();
    const breakdown = await p.locator('[data-testid=match-results]').innerText().catch(() => '');
    await p.screenshot({ path: `${OUT}/${id}-end.png` });
    const ok = done > 0 && errs.length === 0;
    if (!ok) failures++;
    console.log(`${ok ? '✓' : '✗'} ${id}: ${((Date.now() - t0) / 1000).toFixed(0)}s, ${i} actions${errs.length ? ' · errors: ' + errs.slice(0, 3).join(' | ') : ''}`);
    console.log('   ' + breakdown.replace(/\s+/g, ' ').slice(0, 420));
    await ctx.close();
  }
  await b.close();
  process.exit(failures ? 1 : 0);
})();
