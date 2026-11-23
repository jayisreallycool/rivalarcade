// Google Analytics wiring: the tag is on player pages (not the admin console), passes the CSP,
// and page_view / game events reach the dataLayer. Admin → Analytics + AI connection test render.
// Run against a test build started with GA_MEASUREMENT_ID=G-TEST12345 and ADMIN_UIDS=p5550009999.
const { chromium } = require('playwright');
const { login } = require('./helpers.cjs');
const URL = process.env.APP_URL || 'http://localhost:3000';
const ok = (c, m) => {
  if (!c) throw new Error('✗ ' + m);
  console.log('  ✓ ' + m);
};
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 430, height: 860 } });
  // stand-in for Google's tag: it loads, defines google_tag_manager, and sends one hit to GA
  await ctx.route(/googletagmanager\.com\/gtm\.js/, (r) => r.fulfill({ status: 200, contentType: 'application/javascript', body: "window.google_tag_manager={}; fetch('https://region1.google-analytics.com/g/collect?v=2&tid=G-TEST12345&en=page_view',{method:'POST',mode:'no-cors'});" }));
  await ctx.route(/google-analytics\.com/, (r) => r.fulfill({ status: 204, body: '' }));
  const p = await ctx.newPage();
  const csp = [];
  await p.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => (window.__csp = [...(window.__csp || []), `${e.violatedDirective} ${e.blockedURI}`])));
  p.on('pageerror', (e) => csp.push(String(e)));
  await login(p, URL);
  const tag = await p.$('head script[src="https://www.googletagmanager.com/gtm.js?id=G-TEST12345"]');
  ok(!!tag, 'Google tag (gtm.js) in <head>');
  ok((await p.$$('script[src*="googletagmanager.com"]')).length === 1, 'exactly one Google tag on the page');
  ok(await p.evaluate(() => typeof window.gtag === 'function' && Array.isArray(window.dataLayer)), 'gtag ready');
  const events = () => p.evaluate(() => window.dataLayer.map((a) => [a[0], a[1], a[2] && (a[2].page_path || a[2].game_id || '')]));
  await p.click('[data-testid=nav-leagues], button:has-text("Leagues")').catch(() => {});
  await p.waitForTimeout(800);
  let ev = await events();
  ok(ev.some((e) => e[0] === 'js') && !ev.some((e) => e[0] === 'config'), "Google's snippet: gtag('js'), no config lines");
  ok(ev.some((e) => e[0] === 'event' && e[1] === 'page_view' && /^\//.test(e[2])), `page_view for in-app screens (${ev.filter((e) => e[1] === 'page_view').map((e) => e[2]).join(', ')})`);
  await p.goto(`${URL}/?open=play`);
  await p.waitForSelector('[data-testid=tile-strike-bowling]', { timeout: 30000 });
  await p.click('[data-testid=tile-strike-bowling]');
  await p.click('[data-testid=mode-practice]');
  await p.waitForTimeout(800);
  ev = await events();
  ok(ev.some((e) => e[1] === 'game_start' && e[2] === 'strike-bowling'), 'game_start event');
  // the browser's tag check reaches the server
  const hp = p.waitForRequest((r) => r.url().includes('/api/tag-health') && r.method() === 'POST', { timeout: 15000 });
  await p.goto(`${URL}/?open=play`);
  const hr = await hp;
  const rep = JSON.parse(hr.postData() || '{}');
  ok(rep.loaded === true && rep.sent === true, `browser reports: tag loaded + data sent to Google (${hr.postData()})`);
  ok(!(await p.evaluate(() => window.__csp || [])).length, `no CSP violations ${JSON.stringify(await p.evaluate(() => window.__csp || []))}`);

  // admin console: not tracked; Analytics + AI test work
  const a = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  a.on('pageerror', (e) => csp.push(String(e)));
  await login(a, URL, { phone: '5550009999', name: 'GaAdmin' });
  await a.goto(`${URL}/admin`);
  await a.waitForSelector('[data-testid=nav-analytics]', { timeout: 30000 });
  ok(!(await a.$('script[src*="googletagmanager"]')), 'admin console is not tracked');
  await a.click('[data-testid=nav-analytics]');
  await a.waitForSelector('[data-testid=analytics]');
  ok(/TAG ON · G-TEST12345/i.test(await a.innerText('[data-testid=analytics]')), 'Analytics shows the tag is on');
  await a.waitForSelector('[data-testid=tag-check]');
  ok(/WORKING/.test(await a.innerText('[data-testid=tag-check]').then(() => a.innerText('[data-testid=analytics]'))), 'Analytics says the tag is WORKING (from real browser reports)');
  ok(Number(await a.innerText('[data-testid=tag-loads]')) >= 1 && /100%/.test(await a.innerText('[data-testid=tag-sent]')), 'visits checked + data-sent rate shown');
  ok(/Online now · in app/i.test(await a.innerText('[data-testid=analytics]')), 'live in-app numbers shown');
  await a.click('[data-testid=ga-setup-open]');
  await a.waitForSelector('[data-testid=ga-setup]');
  await a.fill('[data-testid=ga-pid]', '123456789');
  await a.fill('[data-testid=ga-key]', '{"nope":1}');
  await a.click('[data-testid=ga-save]');
  await a.waitForTimeout(800);
  ok(/service account|service-account|bad_service_account/i.test(await a.innerText('body')), 'bad key rejected with a message');
  await a.screenshot({ path: 'tests/artifacts/admin-analytics.png', fullPage: true });
  await a.click('[data-testid=nav-ai]');
  await a.waitForSelector('[data-testid=ai-test]');
  await a.click('[data-testid=ai-test]');
  await a.waitForSelector('[data-testid=ai-banner]', { timeout: 20000 });
  ok(/No AI key|AI connected|AI not working/.test(await a.innerText('[data-testid=ai-banner]')), 'AI connection test reports status');
  await a.screenshot({ path: 'tests/artifacts/admin-ai-test.png' });
  ok(!csp.length, `no page errors ${csp.join(' | ')}`);
  await b.close();
  console.log('\nanalytics checks passed');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
