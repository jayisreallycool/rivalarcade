// Analytics + crash reporting: the app reports opens and errors, the admin Insights page shows
// daily actives and groups the crash. Run the server with ADMIN_UIDS=p5550009999.
// Usage: APP_URL=http://localhost:3000 node tests/e2e-insights.cjs   (test-auth build)
const { chromium } = require('playwright');
const { login, rpc } = require('./helpers.cjs');
const URL = process.env.APP_URL || 'http://localhost:3000';
let failures = 0;
const ok = (c, m) => {
  console.log(`  ${c ? '✓' : '✗'} ${m}`);
  if (!c) failures++;
};
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
  const sent = [];
  p.on('request', (r) => r.url().endsWith('/api/events') && sent.push(r.postData()));
  await login(p, URL, { phone: '5550009999', name: 'InsAdmin' });
  await p.evaluate(() => setTimeout(() => { throw new Error('e2e insights boom'); }, 0));
  await p.waitForTimeout(5500);
  ok(sent.some((s) => s && s.includes('app_open')), 'app_open event sent');
  ok(sent.some((s) => s && s.includes('e2e insights boom')), 'uncaught error reported');
  const bad = await p.evaluate(() => fetch('/api/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"sid":"x"}' }).then((r) => r.status));
  ok(bad === 400, 'malformed batch refused');
  const r = await rpc(p, 'adminInsights', { days: 7 });
  ok(r.status === 200 && r.series[r.series.length - 1].dau >= 1, 'admin sees daily actives');
  ok(r.errors.some((e) => e.msg.includes('e2e insights boom')), 'admin sees the crash');
  await p.goto(`${URL}/admin#insights`);
  await p.waitForSelector('[data-testid=admin-insights]', { timeout: 30000 });
  await p.waitForSelector('[data-testid=admin-error]');
  await p.screenshot({ path: 'tests/artifacts/insights.png', fullPage: true });
  ok(true, 'Insights page renders with the error list');
  const q = await (await b.newContext()).newPage();
  await login(q, URL, { name: 'NotAdmin' });
  ok((await rpc(q, 'adminInsights')).status === 403, 'non-admins refused');
  await b.close();
  console.log(failures ? `\n${failures} failed` : '\ninsights checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
