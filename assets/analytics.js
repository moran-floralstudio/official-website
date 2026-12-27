/* 瀏覽回報與 GA4（僅官網）：訪客明確同意後才傳送；不帶個資、表單值、網址路徑或參數的來源資訊。 */
(function () {
  var STORAGE_KEY = 'moran_analytics_consent';
  var VISIT_ENDPOINT = 'https://shop.moranfloral.tw/api/v1/telemetry/pageview';
  var ID_PATTERN = /^G-(?!X+$)[A-Z0-9]{6,12}$/;
  var SAFE_REFERRER = /^(www\.)?(google\.[a-z.]{2,6}|bing\.com|duckduckgo\.com|search\.yahoo\.com|tw\.search\.yahoo\.com|facebook\.com|l\.facebook\.com|lm\.facebook\.com|instagram\.com|l\.instagram\.com|line\.me|shop\.moranfloral\.tw)$/;
  var id = null;
  var loaded = false;
  var pageViewSent = false;
  var visitSent = false;
  var memoryChoice = null;
  var banner = null;

  function readChoice() {
    if (memoryChoice) return memoryChoice;
    try { return localStorage.getItem(STORAGE_KEY); } catch (_error) { return null; }
  }

  function saveChoice(value) {
    try {
      localStorage.setItem(STORAGE_KEY, value);
      memoryChoice = null;
    } catch (_error) {
      memoryChoice = value; // 寫不進去時以本頁選擇為準，避免撤回後讀到舊的「同意」
    }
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
    window['ga-disable-' + id] = false;
    if (!loaded) {
      loaded = true;
      window.dataLayer = window.dataLayer || [];
      gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
      gtag('js', new Date());
      // 固定網址與來源，之後所有事件（含自動事件）都沿用。
      gtag('set', { page_location: location.origin + '/' + (location.pathname === '/privacy' ? 'privacy' : ''), page_referrer: safeReferrer() });
      gtag('config', id, {
        send_page_view: false,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
        cookie_domain: location.hostname,
        cookie_flags: 'SameSite=Lax;Secure'
      });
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
    window['ga-disable-' + id] = true;
    var own = ['_ga', '_ga_' + id.slice(2)];
    document.cookie.split(';').forEach(function (item) {
      var name = item.split('=')[0].trim();
      if (own.indexOf(name) === -1) return;
      var expired = name + '=; Max-Age=0; Path=/';
      document.cookie = expired;
      document.cookie = expired + '; Domain=' + location.hostname;
      document.cookie = expired + '; Domain=.' + location.hostname;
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
      memoryChoice = null;
      if (readChoice() !== 'granted') stop();
    });
    document.querySelectorAll('[data-analytics-settings]').forEach(function (button) {
      button.hidden = false;
      button.addEventListener('click', showBanner);
    });
    var choice = readChoice();
    if (choice === 'granted') sendVisit();
    else if (choice !== 'denied') showBanner();
    id = await loadMeasurementId();
    if (id) {
      if (readChoice() === 'granted') start();
      else stop();
    }
  }

  window.moranAnalytics = { leadConfirmed: function () { send('generate_lead'); } };
  window.moranAnalytics.ready = init();
})();
