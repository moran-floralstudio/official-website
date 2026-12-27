/* 瀏覽回報與 GA4（僅官網）：訪客明確同意後才傳送；不帶個資、表單值、網址路徑或參數的來源資訊。 */
(function () {
  var STORAGE_KEY = 'moran_analytics_consent';
  var CONSENT_MONTHS = 6;
  var CLOCK_SKEW = 5 * 60 * 1000;
  var MAX_TIMER = 2147483647; // setTimeout 上限約 24.8 天，需分段等待
  var VISIT_ENDPOINT = 'https://shop.moranfloral.tw/api/v1/telemetry/pageview';
  var ID_PATTERN = /^G-(?!X+$)[A-Z0-9]{6,12}$/;
  var SAFE_REFERRER = /^(www\.)?(google\.[a-z.]{2,6}|bing\.com|duckduckgo\.com|search\.yahoo\.com|tw\.search\.yahoo\.com|facebook\.com|l\.facebook\.com|lm\.facebook\.com|instagram\.com|l\.instagram\.com|line\.me|shop\.moranfloral\.tw)$/;
  var id = null;
  var loaded = false;
  var pageViewSent = false;
  var visitSent = false;
  var memoryRecord = null;
  var expiryTimer = null;
  var banner = null;

  // 到期日以曆月計算（UTC）；目標月份沒有同一天時取月底。
  function expiresAt(at) {
    var date = new Date(at);
    var day = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + CONSENT_MONTHS);
    var lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    date.setUTCDate(Math.min(day, lastDay));
    return date.getTime();
  }

  // 沒有時間戳的舊值、壞資料、未來時間與過期紀錄一律無效。
  function isValid(record) {
    if (!record || (record.choice !== 'granted' && record.choice !== 'denied')) return false;
    if (!Number.isFinite(record.at) || record.at > Date.now() + CLOCK_SKEW) return false;
    return Date.now() < expiresAt(record.at);
  }

  function parseRecord(text) {
    try { return JSON.parse(text); } catch (_error) { return null; }
  }

  function readRecord() {
    if (memoryRecord) return memoryRecord;
    try { return parseRecord(localStorage.getItem(STORAGE_KEY)); } catch (_error) { return null; }
  }

  // 每次都重新判斷是否過期。
  function readChoice() {
    var record = readRecord();
    return isValid(record) ? record.choice : null;
  }

  function purgeInvalid() {
    try {
      var text = localStorage.getItem(STORAGE_KEY);
      if (text !== null && !isValid(parseRecord(text))) localStorage.removeItem(STORAGE_KEY);
    } catch (_error) { /* 刪不掉也無妨，讀取時仍判定無效 */ }
  }

  function saveChoice(value) {
    var record = { choice: value, at: Date.now() };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
      memoryRecord = null;
    } catch (_error) {
      memoryRecord = record; // 寫不進去時以本頁選擇為準，避免撤回後讀到舊的「同意」
    }
  }

  function scheduleExpiry() {
    clearTimeout(expiryTimer);
    var record = readRecord();
    if (isValid(record)) expiryTimer = setTimeout(review, Math.min(expiresAt(record.at) - Date.now(), MAX_TIMER));
  }

  // 到期計時、分頁喚醒時重新檢查；失效就停送並重新詢問。
  function review() {
    purgeInvalid();
    if (!readChoice()) {
      stop();
      showBanner();
    }
    scheduleExpiry();
  }

  function gtag() { window.dataLayer.push(arguments); }

  // 不可回傳空字串：gtag 會改用完整的 document.referrer。
  function safeReferrer() {
    try {
      var url = new URL(document.referrer);
      if (url.protocol === 'https:' && SAFE_REFERRER.test(url.hostname)) return url.origin + '/';
    } catch (_error) { /* 沒有來源 */ }
    return location.origin + '/';
  }

  // 只留來源網域：路徑、參數、帳密與連接埠一律丟棄。
  function referrerDomain() {
    try {
      var url = new URL(document.referrer);
      if (url.protocol === 'https:' || url.protocol === 'http:') return url.protocol + '//' + url.hostname + '/';
    } catch (_error) { /* 沒有來源 */ }
    return null;
  }

  // 回報商城日報的首頁瀏覽，每次載入最多一次。用 fetch 而非 sendBeacon，才能不帶 Referer 標頭。
  function sendVisit() {
    if (visitSent || readChoice() !== 'granted') return;
    if (location.pathname !== '/' && location.pathname !== '/index.html') return;
    visitSent = true;
    try {
      fetch(VISIT_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify({ site: 'www', pathname: '/', referer: referrerDomain() }),
        referrerPolicy: 'no-referrer',
        credentials: 'omit',
        mode: 'cors',
        keepalive: true
      }).catch(function () {});
    } catch (_error) { /* 回報失敗不影響網站 */ }
  }

  function send(name, params) {
    if (!loaded || readChoice() !== 'granted') return;
    if (params) gtag('event', name, params);
    else gtag('event', name);
  }

  function start() {
    if (!id) return;
    if (!loaded) {
      loaded = true;
      window.dataLayer = window.dataLayer || [];
      gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
      // Google 代碼端在處理 `js` 指令時就會自行設定並送出 page_view，之後的 config 參數不會套用，
      // 所以所有限制必須先用 set 寫好，順序不可調換。
      var settings = {
        send_page_view: false,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
        cookie_domain: location.hostname,
        cookie_flags: 'SameSite=Lax;Secure',
        // 固定網址與來源，之後所有事件（含自動事件）都沿用。
        page_location: location.origin + '/' + (location.pathname === '/privacy' ? 'privacy' : ''),
        page_referrer: safeReferrer()
      };
      gtag('set', settings);
      gtag('js', new Date());
      gtag('config', id, settings);
      var script = document.createElement('script');
      script.async = true;
      script.src = 'https://www.googletagmanager.com/gtag/js?id=' + id;
      document.head.append(script);
    }
    if (!pageViewSent) {
      pageViewSent = true;
      send('page_view');
    }
  }

  function stop() {
    if (!id) return;
    var own = ['_ga', '_ga_' + id.slice(2)];
    var names = document.cookie.split(';').map(function (item) { return item.split('=')[0].trim(); });
    var root = location.hostname.replace(/^www\./, '');
    // 根網域的 _ga 由同網域各站共用；看得到別的 GA 資源時就保留它。
    var sharedRoot = names.some(function (name) { return name.indexOf('_ga_') === 0 && name !== own[1]; });
    names.forEach(function (name) {
      if (own.indexOf(name) === -1) return;
      var expired = name + '=; Max-Age=0; Path=/';
      document.cookie = expired;
      document.cookie = expired + '; Domain=.' + location.hostname;
      if (name === own[0] && sharedRoot) return;
      document.cookie = expired + '; Domain=.' + root;
    });
  }

  function apply(choice) {
    if (choice === 'granted') {
      sendVisit();
      start();
    } else {
      stop();
    }
  }

  function element(tag, text, attributes) {
    var node = document.createElement(tag);
    if (text) node.textContent = text;
    Object.keys(attributes || {}).forEach(function (key) { node.setAttribute(key, attributes[key]); });
    return node;
  }

  function showBanner() {
    if (!banner) {
      banner = element('section', '', { id: 'analyticsConsent', class: 'analytics-consent', 'aria-label': '分析設定' });
      var copy = element('p', '我們想了解官網的使用情形（瀏覽回報至默藍商城，並可能使用 Google Analytics）。只有您按「同意」後才會傳送；不同意不影響瀏覽與預約。');
      copy.append(element('a', '隱私告知', { href: '/privacy' }));
      var actions = element('div', '', { class: 'analytics-consent-actions' });
      [['denied', '拒絕'], ['granted', '同意']].forEach(function (option) {
        var button = element('button', option[1], { type: 'button', 'data-consent': option[0] });
        button.addEventListener('click', function () {
          saveChoice(option[0]);
          apply(option[0]);
          scheduleExpiry();
          banner.hidden = true;
        });
        actions.append(button);
      });
      banner.append(copy, actions);
      document.body.append(banner);
    }
    banner.hidden = false;
  }

  function lineClick(event) {
    var link = event.target.closest && event.target.closest('a[href]');
    if (!link || String(link.href).indexOf('https://line.me/') !== 0) return;
    if (event.type === 'auxclick' && event.button !== 1) return;
    var section = link.closest('section[id]');
    var place = section && (section.id === 'contact' || section.id === 'faq') ? section.id : 'other';
    send('line_click', { link_location: place });
  }

  async function loadMeasurementId() {
    try {
      var response = await fetch('/api/analytics-config', { headers: { Accept: 'application/json' } });
      var config = response.ok ? await response.json() : null;
      if (config && typeof config.measurementId === 'string' && ID_PATTERN.test(config.measurementId)) return config.measurementId;
    } catch (_error) { /* 讀不到設定即停用 GA */ }
    return null;
  }

  async function init() {
    if (location.hostname !== 'www.moranfloral.tw') return;
    document.addEventListener('click', function (event) { lineClick({ type: 'click', target: event.target, button: event.button }); }, true);
    document.addEventListener('auxclick', function (event) { lineClick({ type: 'auxclick', target: event.target, button: event.button }); }, true);
    window.addEventListener('storage', function (event) {
      if (event.key !== STORAGE_KEY && event.key !== null) return; // null：整個儲存被清除
      memoryRecord = null;
      if (readChoice() !== 'granted') stop();
      if (readChoice() && banner) banner.hidden = true;
      scheduleExpiry();
    });
    document.querySelectorAll('[data-analytics-settings]').forEach(function (button) {
      button.hidden = false;
      button.addEventListener('click', showBanner);
    });
    document.addEventListener('visibilitychange', review);
    window.addEventListener('pageshow', review);
    purgeInvalid();
    var choice = readChoice();
    if (choice === 'granted') sendVisit();
    else if (!choice) showBanner();
    scheduleExpiry();
    id = await loadMeasurementId();
    if (id) {
      // gtag 每次送出前讀取此旗標，撤回或過期後連自動事件也一併停送。
      Object.defineProperty(window, 'ga-disable-' + id, { configurable: true, get: function () { return readChoice() !== 'granted'; } });
      if (readChoice() === 'granted') start();
      else stop();
    }
  }

  window.moranAnalytics = { leadConfirmed: function () { send('generate_lead'); } };
  window.moranAnalytics.ready = init();
})();
