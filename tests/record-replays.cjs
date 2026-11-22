// Records short gameplay clips for the under-construction screen's background.
// A simple bot plays each game in practice mode while Playwright records the screen;
// scripts/encode-replays.sh then trims and encodes them into public/replays/.
// Usage: APP_URL=http://localhost:3000 GAMES=gunner-rush,street-clash node tests/record-replays.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const { login } = require('./helpers.cjs');
const URL = process.env.APP_URL || 'http://localhost:3000';
const OUT = `tests/artifacts/replays/${process.env.TAG || 'clips'}`;
const SECS = Number(process.env.SECS || 16);
const W = Number(process.env.W || 540);
const H = Number(process.env.H || 960);
const GAMES = (process.env.GAMES || 'gunner-rush,street-clash,duck-blast,strike-bowling,penalty-kick,slice-storm,dunk-rush,neon-dash').split(',');
const rnd = (a, b) => a + Math.random() * (b - a);

async function swipe(p, x0, y0, x1, y1, steps = 6) {
  await p.mouse.move(x0, y0);
  await p.mouse.down();
  await p.mouse.move(x1, y1, { steps });
  await p.mouse.up();
}

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const tap = async (p, k, ms = 90) => {
  await p.keyboard.down(k);
  await p.waitForTimeout(ms);
  await p.keyboard.up(k);
};
/** Per-game "looks like a decent player" inputs. Anything not listed gets taps + swipes. */
const style = {
  // Run right, gun blazing, hop and side-step.
  'gunner-rush': {
    async start(p) {
      await p.keyboard.down('d');
      await p.keyboard.down('j');
    },
    async step(p) {
      const r = Math.random();
      if (r < 0.3) await tap(p, ' ', rnd(120, 380));
      else if (r < 0.5) await tap(p, pick(['w', 's']), rnd(150, 400));
      else if (r < 0.58) await tap(p, 'k');
      else if (r < 0.68) {
        await p.keyboard.up('d');
        await p.waitForTimeout(rnd(200, 500));
        await p.keyboard.down('d');
      }
      await p.waitForTimeout(rnd(150, 350));
    },
  },
  // Close the move list, close the gap, throw strings and specials.
  'street-clash': {
    async start(p) {
      await p.click('[aria-label="Close move list"]', { timeout: 3000 }).catch(() => {});
    },
    async step(p) {
      const r = Math.random();
      if (r < 0.25) await tap(p, 'd', rnd(200, 500));
      else if (r < 0.7) for (const k of pick([['u', 'u', 'i'], ['j', 'k'], ['u', 'i', 'k'], ['i'], ['k']])) await tap(p, k, 70), await p.waitForTimeout(110);
      else if (r < 0.78) await tap(p, 'o');
      else if (r < 0.88) await tap(p, 'l', rnd(250, 600));
      else await tap(p, 'h');
      await p.waitForTimeout(rnd(120, 300));
    },
  },
  'fight-night': {
    async step(p) {
      await tap(p, pick(['u', 'i', 'j', 'k', 'a', 'd']), 80);
      await p.waitForTimeout(rnd(150, 350));
    },
  },
  'slice-storm': {
    async step(p, b) {
      const y = b.y + b.height * rnd(0.3, 0.7);
      const l2r = Math.random() < 0.5;
      await swipe(p, b.x + b.width * (l2r ? 0.1 : 0.9), y, b.x + b.width * (l2r ? 0.9 : 0.1), y + rnd(-140, 140), 8);
      await p.waitForTimeout(rnd(200, 420));
    },
  },
  'neon-dash': {
    async step(p, b) {
      const cx = b.x + b.width / 2, cy = b.y + b.height * 0.6;
      const [dx, dy] = pick([[-160, 0], [160, 0], [0, -160], [0, 140]]);
      await swipe(p, cx, cy, cx + dx, cy + dy, 4);
      await p.waitForTimeout(rnd(350, 800));
    },
  },
};
async function generic(p, b) {
  if (Math.random() < 0.6) {
    const x0 = b.x + b.width / 2, y0 = b.y + b.height * 0.82;
    const len = b.height * rnd(0.35, 0.55);
    await swipe(p, x0, y0, x0 + len * rnd(-0.12, 0.12), y0 - len);
  } else {
    await p.mouse.click(b.x + b.width * rnd(0.25, 0.75), b.y + b.height * rnd(0.3, 0.7));
  }
  await p.waitForTimeout(rnd(900, 1600));
}
/** Hide every bit of UI so only the 3D scene is filmed. */
const CLEAN = 'body *{visibility:hidden!important} canvas{visibility:visible!important}';

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const base = await b.newContext({ viewport: { width: W, height: H } });
  const lp = await base.newPage();
  await login(lp, URL);
  const state = await base.storageState();
  await base.close();

  for (const id of GAMES) {
    const ctx = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, storageState: state, recordVideo: { dir: OUT, size: { width: W, height: H } } });
    const p = await ctx.newPage();
    const t0 = Date.now();
    let started = 0;
    try {
      await p.goto(URL);
      await p.waitForSelector(`[data-testid=tile-${id}]`, { timeout: 30000 });
      await p.click(`[data-testid=tile-${id}]`);
      await p.click('[data-testid=mode-practice]');
      await p.waitForSelector('text=TAP TO PLAY', { timeout: 30000 });
      await p.click('text=TAP TO PLAY');
      await p.waitForTimeout(1200);
      const box = await (await p.$('[data-testid=game-surface]')).boundingBox();
      const play = style[id] ?? { step: generic };
      if (play.start) await play.start(p, box);
      await p.addStyleTag({ content: CLEAN });
      started = (Date.now() - t0) / 1000;
      while (Date.now() - t0 < (started + SECS) * 1000 && !(await p.$('[data-testid=results-modal]'))) await play.step(p, box);
    } catch (e) {
      console.log(`  ✗ ${id}: ${e.message.split('\n')[0]}`);
    }
    const video = p.video();
    await ctx.close();
    if (video) {
      const path = await video.path();
      fs.renameSync(path, `${OUT}/${id}.webm`);
      fs.writeFileSync(`${OUT}/${id}.json`, JSON.stringify({ start: started + 0.3, secs: SECS }));
      console.log(`  ✓ ${id} (gameplay from ${started.toFixed(1)}s)`);
    }
  }
  await b.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
