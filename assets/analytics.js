/* GA4（僅官網）：訪客明確同意後才載入 gtag；事件不帶個資、表單值或網址參數。 */
(function () {
  var STORAGE_KEY = 'moran_analytics_consent';
  var ID_PATTERN = /^G-(?!X+$)[A-Z0-9]{6,12}$/;
  var SAFE_REFERRER = /^(www\.)?(google\.[a-z.]{2,6}|bing\.com|duckduckgo\.com|search\.yahoo\.com|tw\.search\.yahoo\.com|facebook\.com|l\.facebook\.com|lm\.facebook\.com|instagram\.com|l\.instagram\.com|line\.me|shop\.moranfloral\.tw)$/;
  var id = null;
  var loaded = false;
  var pageViewSent = false;
  var memoryChoice = null;
  var banner = null;

  function readChoice() {
    try { return localStorage.getItem(STORAGE_KEY) || memoryChoice; } catch (_error) { return memoryChoice; }
  }

  function saveChoice(value) {
    memoryChoice = value;
    try { localStorage.setItem(STORAGE_KEY, value); } catch (_error) { /* 僅本頁有效 */ }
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

  function send(name, params) {
    if (!loaded || readChoice() !== 'granted') return;
    if (params) gtag('event', name, params);
    else gtag('event', name);
  }

  function start() {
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
    if (choice === 'granted') start();
    else stop();
  }

  function element(tag, text, attributes) {
    var node = document.createElement(tag);
    if (text) node.textContent = text;
    Object.keys(attributes || {}).forEach(function (key) { node.setAttribute(key, attributes[key]); });
    return node;
  }

  function showBanner() {
    if (!banner) {
      banner = element('section', '', { id: 'analyticsConsent', class: 'analytics-consent', 'aria-label': '分析 Cookie 設定' });
      var copy = element('p', '我們想使用 Google Analytics 了解官網的使用情形。只有您按「同意」後才會載入；不同意不影響瀏覽與預約。');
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

  async function init() {
    if (location.hostname !== 'www.moranfloral.tw') return;
    try {
      var response = await fetch('/api/analytics-config', { headers: { Accept: 'application/json' } });
      var config = response.ok ? await response.json() : null;
      if (!config || typeof config.measurementId !== 'string' || !ID_PATTERN.test(config.measurementId)) return;
      id = config.measurementId;
    } catch (_error) {
      return;
    }
    document.addEventListener('click', function (event) { lineClick({ type: 'click', target: event.target, button: event.button }); }, true);
    document.addEventListener('auxclick', function (event) { lineClick({ type: 'auxclick', target: event.target, button: event.button }); }, true);
    window.addEventListener('storage', function (event) {
      if (event.key !== STORAGE_KEY) return;
      memoryChoice = null;
      if (readChoice() !== 'granted') stop();
    });
    document.querySelectorAll('[data-analytics-settings]').forEach(function (button) {
      button.hidden = false;
      button.addEventListener('click', showBanner);
    });
    var choice = readChoice();
    if (choice === 'granted') start();
    else if (choice !== 'denied') showBanner();
  }

  window.moranAnalytics = { leadConfirmed: function () { send('generate_lead'); } };
  window.moranAnalytics.ready = init();
})();
