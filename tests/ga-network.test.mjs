/*
 * 真實 gtag.js 的網路層回歸。需另行提供瀏覽器與 gtag.js（不納入版控），未提供時略過：
 *   curl -o /tmp/gtag.js 'https://www.googletagmanager.com/gtag/js?id=<G-ID>'
 *   GA_E2E_PLAYWRIGHT=<playwright-core/index.mjs> GA_E2E_CHROME=<chrome> GA_E2E_GTAG=/tmp/gtag.js GA_E2E_ID=<G-ID> \
 *     node --test tests/ga-network.test.mjs
 * 所有網域 DNS 解析失敗且請求全部攔截，不會送出任何事件、瀏覽回報或預約。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { GA_E2E_PLAYWRIGHT, GA_E2E_CHROME, GA_E2E_GTAG, GA_E2E_ID } = process.env;
const root = process.env.GA_E2E_ROOT || resolve(import.meta.dirname, '..');
const HOST = 'www.moranfloral.tw';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.json': 'application/json' };
const skip = GA_E2E_PLAYWRIGHT && GA_E2E_CHROME && GA_E2E_GTAG && GA_E2E_ID ? false : '未提供 GA_E2E_* 環境變數';

test('真實 gtag.js：同意、拒絕、撤回、重載、LINE、來源與參數', { skip, timeout: 240_000 }, async t => {
  const { chromium } = await import(pathToFileURL(GA_E2E_PLAYWRIGHT));
  const gtag = await readFile(GA_E2E_GTAG);
  const csp = (await readFile(resolve(root, '_headers'), 'utf8')).match(/Content-Security-Policy: (.*)/)[1].trim();
  const browser = await chromium.launch({ executablePath: GA_E2E_CHROME, args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server'] });
  t.after(() => browser.close());
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const log = { hits: [], visits: [], gtag: 0, bookings: 0 };
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/gtag/js') { log.gtag += 1; return route.fulfill({ contentType: 'application/javascript', body: gtag }); }
    if (url.pathname.endsWith('/collect')) {
      for (const line of (request.postData() || '').split('\n')) log.hits.push(Object.fromEntries([...url.searchParams, ...new URLSearchParams(line)]));
      return route.fulfill({ status: 204 });
    }
    if (url.pathname === '/api/v1/telemetry/pageview') { log.visits.push(request.postData()); return route.fulfill({ status: 204 }); }
    if (url.hostname !== HOST) return route.abort();
    if (url.pathname === '/api/analytics-config') return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ measurementId: GA_E2E_ID }) });
    if (url.pathname === '/api/booking') { log.bookings += 1; return route.abort(); }
    const path = url.pathname === '/' ? '/index.html' : url.pathname === '/privacy' ? '/privacy.html' : url.pathname;
    try {
      return await route.fulfill({ body: await readFile(resolve(root, path.slice(1))), contentType: TYPES[extname(path)], headers: { 'content-security-policy': csp } });
    } catch { return route.fulfill({ status: 404, body: '' }); }
  });
  await context.addInitScript(() => document.addEventListener('click', event => { if (event.target.closest?.('a[href^="https://line.me"]')) event.preventDefault(); }));
  const page = await context.newPage();
  const goto = async () => {
    await page.goto('about:blank');
    await page.goto(`https://${HOST}/?phone=0911222333&utm_source=probe&fbclid=probe`, { referer: 'https://www.google.com/search?q=secretq' });
    await page.waitForTimeout(1000);
  };
  const line = () => page.click('#contact a.btn-line');
  const choose = async value => {
    if (!await page.isVisible('#analyticsConsent')) await page.click('footer [data-analytics-settings]');
    await page.click(`[data-consent=${value}]`);
  };
  const gaCookies = async () => (await context.cookies()).filter(cookie => cookie.name.startsWith('_ga')).map(cookie => `${cookie.name} ${cookie.domain}`).sort();
  // 等 gtag 批次送出後取走本階段紀錄
  const take = async label => {
    await page.waitForTimeout(7000);
    const stage = { events: log.hits.map(hit => hit.en), hits: [...log.hits], visits: log.visits.length, gtag: log.gtag, cookies: await gaCookies() };
    t.diagnostic(`${label}: gtag=${stage.gtag} collect=${JSON.stringify(log.hits.map(hit => `${hit.en}/_s=${hit._s}/dl=${hit.dl}/dr=${hit.dr ?? '-'}`))} 商城=${stage.visits} cookie=${JSON.stringify(stage.cookies)}`);
    Object.assign(log, { hits: [], visits: [], gtag: 0 });
    return stage;
  };
  const silent = stage => assert.deepEqual([stage.events, stage.visits, stage.gtag], [[], 0, 0]);
  const clean = stage => {
    for (const hit of stage.hits) {
      assert.equal(hit.dl, `https://${HOST}/`);
      assert.equal(hit.dr, 'https://www.google.com/');
      assert.doesNotMatch(JSON.stringify(hit), /0911222333|utm_source|fbclid|secretq/);
    }
  };
  const legacy = ['_ga', `_ga_${GA_E2E_ID.slice(2)}`];
  const addLegacy = () => context.addCookies(legacy.map(name => ({ name, value: 'GA1.1.111.222', domain: '.moranfloral.tw', path: '/' })));

  await goto(); await line(); silent(await take('未選'));
  await choose('denied'); await line(); silent(await take('拒絕'));
  await goto(); await line(); silent(await take('拒絕後重載'));

  await choose('granted');
  let stage = await take('同意');
  assert.deepEqual(stage.events, ['page_view']);
  assert.equal(stage.visits, 1);
  clean(stage);
  assert.deepEqual(stage.cookies, legacy.map(name => `${name} .${HOST}`));

  await line(); stage = await take('LINE');
  assert.deepEqual(stage.events, ['line_click']);
  clean(stage);
  await choose('granted'); stage = await take('重複同意');
  assert.deepEqual([stage.events.includes('page_view'), stage.visits], [false, 0]);

  await goto(); stage = await take('同意後重載');
  assert.deepEqual(stage.events.filter(name => name === 'page_view'), ['page_view']);
  assert.equal(stage.visits, 1);
  clean(stage);

  await addLegacy(); // 舊版本寫在根網域的 cookie
  await choose('denied'); stage = await take('撤回');
  assert.deepEqual([stage.events, stage.visits, stage.cookies], [[], 0, []]);
  await line(); stage = await take('撤回後互動');
  assert.deepEqual([stage.events, stage.visits, stage.cookies], [[], 0, []]);
  await addLegacy();
  await goto(); await line(); stage = await take('撤回後重載');
  silent(stage);
  assert.deepEqual(stage.cookies, []);
  assert.equal(log.bookings, 0);
});
