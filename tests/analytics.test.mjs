import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { onRequestGet } from '../functions/api/analytics-config.js';

const root = resolve(import.meta.dirname, '..');
const read = path => readFile(resolve(root, path), 'utf8');
const source = await read('assets/analytics.js').catch(() => '');
const ID = 'G-TEST12345'; // 僅供模擬，不會連線 Google
const KEY = 'moran_analytics_consent';

class Element {
  constructor(tag) { Object.assign(this, { tag, children: [], attributes: {}, listeners: {}, hidden: false, textContent: '', parent: null }); }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  append(...nodes) { for (const node of nodes) { if (typeof node === 'object') { node.parent = this; this.children.push(node); } } }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  click() { (this.listeners.click || []).forEach(fn => fn({ target: this })); }
  all() { return this.children.flatMap(child => [child, ...child.all()]); }
}

async function load({ id = ID, stored = null, host = 'www.moranfloral.tw', referrer = '', configFails = false, storageThrows = false, writeThrows = false, pathname = '/', cookies = {} } = {}) {
  const head = new Element('head');
  const body = new Element('body');
  const settings = new Element('button');
  settings.hidden = true;
  const listeners = {};
  const windowListeners = {};
  const store = new Map(stored ? [[KEY, stored]] : []);
  const jar = new Map(Object.entries(cookies));
  const requests = [];
  const visits = [];
  const document = {
    head, body, referrer,
    createElement: tag => new Element(tag),
    querySelectorAll: selector => (selector === '[data-analytics-settings]' ? [settings] : []),
    addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
    get cookie() { return [...jar].map(([k, v]) => `${k}=${v}`).join('; '); },
    set cookie(text) { if (/Max-Age=0/i.test(text)) jar.delete(text.split('=')[0]); }
  };
  const window = { addEventListener: (type, fn) => { (windowListeners[type] ||= []).push(fn); } };
  const storage = {
    getItem: key => { if (storageThrows) throw new Error('blocked'); return store.get(key) ?? null; },
    setItem: (key, value) => { if (storageThrows || writeThrows) throw new Error('blocked'); store.set(key, value); }
  };
  const context = {
    window, document, localStorage: storage, URL,
    location: { hostname: host, origin: `https://${host}`, pathname, search: '?phone=0912345678', hash: '#admin-login' },
    fetch: async (url, options) => {
      if (url === 'https://shop.moranfloral.tw/api/v1/telemetry/pageview') { visits.push(JSON.parse(JSON.stringify(options))); return { ok: true }; }
      requests.push(url);
      if (configFails) throw new Error('offline');
      return { ok: true, json: async () => ({ measurementId: id }) };
    }
  };
  vm.runInNewContext(source, context, { filename: 'analytics.js' });
  await window.moranAnalytics?.ready;
  const api = {
    window, head, body, settings, store, jar, requests, visits,
    bodies: () => visits.map(options => JSON.parse(options.body)),
    scripts: () => head.all().filter(node => node.tag === 'script'),
    banner: () => body.all().find(node => node.attributes.id === 'analyticsConsent'),
    choose: value => body.all().find(node => node.attributes['data-consent'] === value).click(),
    commands: () => JSON.parse(JSON.stringify((window.dataLayer || []).map(args => Array.from(args)))),
    events: name => api.commands().filter(c => c[0] === 'event' && c[1] === name),
    lead: () => window.moranAnalytics.leadConfirmed(),
    lineClick: (section = 'contact', type = 'click', button = 0, href = 'https://line.me/R/ti/p/%40474xknil') => {
      const link = { href, closest: selector => (selector.startsWith('section') ? { id: section } : link) };
      (listeners[type] || []).forEach(fn => fn({ target: link, button }));
    },
    storageEvent: (value, key = KEY) => { if (key) store.set(KEY, value); else store.clear(); (windowListeners.storage || []).forEach(fn => fn({ key })); }
  };
  return api;
}

const nothingSent = page => {
  assert.equal(page.visits.length, 0);
  assert.equal(page.scripts().length, 0);
  assert.equal(page.commands().length, 0);
};

for (const [label, options] of [['缺值', { id: null }], ['空字串', { id: '' }], ['格式錯誤', { id: 'UA-12345-1' }], ['佔位值', { id: 'G-XXXXXXXXXX' }], ['夾帶字元', { id: 'G-ABC123&x=1' }], ['讀取失敗', { configFails: true }]]) {
  test(`評估 ID ${label}：GA 停用，瀏覽回報仍須同意`, async () => {
    const page = await load(options);
    nothingSent(page);
    assert.equal(page.settings.hidden, false);
    page.choose('granted');
    page.lineClick();
    page.lead();
    assert.equal(page.visits.length, 1);
    assert.equal(page.scripts().length + page.commands().length, 0);
    for (const stored of [null, 'denied']) nothingSent(await load({ ...options, stored }));
    assert.equal((await load({ ...options, stored: 'granted' })).visits.length, 1);
  });
}

test('非正式網域不讀設定也不載入', async () => {
  const page = await load({ host: 'preview.pages.dev', stored: 'granted' });
  nothingSent(page);
  assert.equal(page.requests.length, 0);
});

test('未選擇前只顯示詢問，不載入、不傳送、不補送', async () => {
  const page = await load();
  page.lineClick();
  page.lead();
  nothingSent(page);
  assert.equal(page.banner().hidden, false);
  page.choose('granted');
  assert.equal(page.events('line_click').length, 0);
  assert.equal(page.events('generate_lead').length, 0);
});

test('拒絕後記住選擇且不載入', async () => {
  const page = await load();
  page.choose('denied');
  page.lineClick();
  page.lead();
  nothingSent(page);
  assert.equal(page.store.get(KEY), 'denied');
  assert.equal(page.banner().hidden, true);
  const again = await load({ stored: 'denied' });
  nothingSent(again);
  assert.equal(again.banner(), undefined);
  assert.equal(again.settings.hidden, false);
});

test('同意後載入一次，page_view 只送一次', async () => {
  const page = await load();
  page.choose('granted');
  page.settings.click();
  page.choose('granted');
  assert.equal(page.scripts().length, 1);
  assert.equal(page.scripts()[0].src, `https://www.googletagmanager.com/gtag/js?id=${ID}`);
  assert.equal(page.events('page_view').length, 1);
  const config = page.commands().find(c => c[0] === 'config');
  assert.equal(config[2].send_page_view, false);
  assert.equal(config[2].allow_google_signals, false);
  assert.equal(config[2].allow_ad_personalization_signals, false);
  const consent = page.commands().find(c => c[0] === 'consent')[2];
  assert.deepEqual([consent.ad_storage, consent.ad_user_data, consent.ad_personalization], ['denied', 'denied', 'denied']);
});

test('瀏覽回報只含固定路徑與來源網域，且不帶 Referer', async () => {
  const page = await load({ stored: 'granted', referrer: 'https://user:pw@mail.example.com:8443/u/0912345678?email=a@b.com#x' });
  assert.deepEqual(page.bodies(), [{ site: 'www', pathname: '/', referer: 'https://mail.example.com/' }]);
  const [options] = page.visits;
  assert.equal(options.referrerPolicy, 'no-referrer');
  assert.equal(options.credentials, 'omit');
  assert.equal(options.mode, 'cors');
  assert.doesNotMatch(JSON.stringify(options), /0912345678|a@b\.com|admin-login|phone|pw@|8443/);
  for (const referrer of ['', 'not a url', 'android-app://com.example/path', 'file:///C:/secret']) {
    assert.equal((await load({ stored: 'granted', referrer })).bodies()[0].referer, null);
  }
  assert.equal((await load({ stored: 'granted', pathname: '/index.html' })).bodies()[0].pathname, '/');
  for (const pathname of ['/privacy', '/0912345678']) assert.equal((await load({ stored: 'granted', pathname })).visits.length, 0);
});

test('同一次瀏覽只回報一次；撤回後不再傳送', async () => {
  const page = await load();
  page.choose('granted');
  page.choose('granted');
  page.choose('denied');
  page.choose('granted');
  page.storageEvent('granted');
  assert.equal(page.visits.length, 1);
  const refused = await load({ stored: 'granted' });
  refused.settings.click();
  refused.choose('denied');
  assert.equal(refused.visits.length, 1);
  assert.equal((await load({ stored: refused.store.get(KEY) })).visits.length, 0);
});

test('瀏覽器無法寫入儲存時，撤回仍立即生效', async () => {
  const page = await load({ stored: 'granted', writeThrows: true });
  page.settings.click();
  page.choose('denied');
  page.lead();
  assert.equal(page.events('generate_lead').length, 0);
});

test('其他分頁清除儲存後停止傳送', async () => {
  const page = await load();
  page.choose('granted');
  page.storageEvent(null, null);
  page.lead();
  assert.equal(page.events('generate_lead').length, 0);
});

test('頁面沒有繞過同意的瀏覽回報', async () => {
  for (const file of ['index.html', 'privacy.html', '404.html']) {
    assert.doesNotMatch(await read(file), /telemetry\/pageview|sendBeacon/);
  }
});

test('網址參數與敏感來源不進入任何指令', async () => {
  const page = await load({ stored: 'granted', referrer: 'https://mail.example.com/inbox?user=a@b.com' });
  const sent = JSON.stringify(page.commands());
  assert.doesNotMatch(sent, /0912345678|admin-login|mail\.example|a@b\.com/);
  const set = page.commands().find(c => c[0] === 'set')[1];
  assert.equal(set.page_location, 'https://www.moranfloral.tw/');
  assert.equal(set.page_referrer, 'https://www.moranfloral.tw/'); // 空字串會讓 gtag 退回 document.referrer
});

test('常見搜尋與社群來源只保留網域', async () => {
  const page = await load({ stored: 'granted', referrer: 'https://www.google.com/search?q=secret' });
  assert.equal(page.commands().find(c => c[0] === 'set')[1].page_referrer, 'https://www.google.com/');
});

test('line_click 只帶固定位置代號', async () => {
  const page = await load({ stored: 'granted' });
  page.lineClick('contact');
  page.lineClick('process', 'auxclick', 1);
  page.lineClick('contact', 'auxclick', 2);
  page.lineClick('contact', 'click', 0, 'https://shop.moranfloral.tw/');
  assert.deepEqual(page.events('line_click').map(c => c[2]), [{ link_location: 'contact' }, { link_location: 'other' }]);
});

test('generate_lead 不帶任何參數', async () => {
  const page = await load({ stored: 'granted' });
  page.lead();
  assert.deepEqual(page.events('generate_lead'), [['event', 'generate_lead']]);
});

test('撤回後停止傳送並清除本站 GA cookie；重新同意不重送 page_view', async () => {
  const page = await load({ stored: 'granted', cookies: { _ga: '1', _ga_TEST12345: '2', _ga_OTHER: '3', keep: '4' } });
  page.settings.click();
  page.choose('denied');
  page.lineClick();
  page.lead();
  assert.equal(page.window[`ga-disable-${ID}`], true);
  assert.equal(page.events('line_click').length + page.events('generate_lead').length, 0);
  assert.deepEqual([...page.jar.keys()], ['_ga_OTHER', 'keep']);
  page.settings.click();
  page.choose('granted');
  page.lead();
  assert.equal(page.window[`ga-disable-${ID}`], false);
  assert.equal(page.scripts().length, 1);
  assert.equal(page.events('page_view').length, 1);
  assert.equal(page.events('generate_lead').length, 1);
});

test('其他分頁撤回後本頁停止傳送', async () => {
  const page = await load({ stored: 'granted' });
  page.storageEvent('denied');
  page.lead();
  assert.equal(page.window[`ga-disable-${ID}`], true);
  assert.equal(page.events('generate_lead').length, 0);
});

test('localStorage 被封鎖時仍可同意與拒絕', async () => {
  const page = await load({ storageThrows: true });
  nothingSent(page);
  page.choose('granted');
  page.lead();
  assert.equal(page.events('generate_lead').length, 1);
});

test('設定端點只回傳格式正確的 ID', async () => {
  const get = async env => (await (await onRequestGet({ env })).json()).measurementId;
  assert.equal(await get({ GA4_MEASUREMENT_ID: ` ${ID} ` }), ID);
  for (const bad of [undefined, '', 'G-XXXXXXXXXX', 'GTM-ABC123', 'G-abc', `${ID}<script>`]) {
    assert.equal(await get({ GA4_MEASUREMENT_ID: bad }), null);
  }
});

/* 直接執行 index.html 內的送出處理，確認只有伺服器確認成功才記事件。 */
async function submit(respond) {
  const html = await read('index.html');
  const handler = html.match(/form\.addEventListener\('submit'[\s\S]*?\n    \}\);/)[0];
  const requestJson = html.match(/async function requestJson[\s\S]*?\n    \}/)[0];
  let onSubmit;
  let leads = 0;
  let success = false;
  const context = {
    form: { addEventListener: (_, fn) => { onSubmit = fn; }, reportValidity: () => true, reset() {} },
    formStatus: { focus() {} }, submitButton: {}, bookingOpenedAt: 0, bookingModal: {}, successModal: {},
    document: { getElementById: () => ({}) }, hideModal() {}, showModal() { success = true; },
    window: { moranAnalytics: { leadConfirmed: () => { leads += 1; } } },
    FormData: class { get() { return ''; } }, fetch: respond
  };
  vm.runInNewContext(`${requestJson}\n${handler}`, context);
  await onSubmit({ preventDefault() {} });
  return { leads, success };
}

const reply = (ok, body) => async () => ({ ok, status: ok ? 201 : 502, json: async () => { if (body === null) throw new Error('not json'); return body; } });

test('表單確認成功才記 generate_lead', async () => {
  assert.equal((await submit(reply(true, { ok: true, refCode: 'MR-1' }))).leads, 1);
});

test('失敗、斷線或未確認的回應不記 generate_lead', async () => {
  for (const respond of [reply(false, { ok: false }), reply(true, { ok: false }), reply(true, {}), reply(true, null), async () => { throw new Error('offline'); }]) {
    assert.equal((await submit(respond)).leads, 0);
  }
});

test('CSP、頁面接線與隱私告知', async () => {
  const [headers, html, privacy] = await Promise.all([read('_headers'), read('index.html'), read('privacy.html')]);
  const csp = headers.match(/Content-Security-Policy: (.*)/)[1];
  assert.match(csp, /script-src [^;]*https:\/\/\*\.googletagmanager\.com/);
  assert.match(csp, /connect-src [^;]*https:\/\/\*\.google-analytics\.com/);
  for (const page of [html, privacy]) {
    assert.match(page, /<script src="\/assets\/analytics\.js" defer><\/script>/);
    assert.match(page, /data-analytics-settings hidden/);
    assert.doesNotMatch(page, /<script[^>]*googletagmanager/);
  }
  assert.match(html, /href="\/privacy"/);
  assert.match(privacy, /Google Analytics/);
  assert.match(privacy, /撤回/);
});
