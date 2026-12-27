# 默藍花藝官網

這是一個可直接部署到 Cloudflare Pages 的繁體中文單頁形象網站。網站不需要前端建置步驟；預約表單透過 Pages Function 在伺服器端轉送。右下角編輯按鈕提供受保護的文字與照片管理模式，瀏覽器內不保存 Webhook 網址或管理員帳密。

## 結構

```text
上線/
├── index.html
├── _headers
├── _routes.json
├── robots.txt
├── sitemap.xml
├── assets/
│   ├── favicon.svg
│   ├── site-content.json
│   ├── image-urls.json
│   └── images/
│       ├── hero/
│       ├── service/
│       ├── portfolio/
│       └── uploads/
├── functions/
│   ├── _lib/
│   ├── api/booking.js
│   ├── api/admin/
│   ├── media/[[path]].js
│   └── image-proxy.js
├── scripts/
│   ├── hash-admin-password.mjs
│   └── local-admin-server.mjs
└── tests/
```

## 管理編輯模式

點右下角鉛筆按鈕，或點頁尾「設計與規劃由 **莫珩**管理團隊 極致打造」中的「莫珩」，即可開啟同一個管理登入。登入後可直接點選頁面文字編輯；照片則點「更換照片」並選擇本機 JPG、PNG 或 WebP 檔案（上限 8 MB）。上傳照片後仍需按「儲存變更」，才會把該照片套用到網站內容。

### 本機管理伺服器

先在目前 PowerShell 視窗設定管理帳密，再啟動內建伺服器：

```powershell
$env:MORAN_ADMIN_USER = '自訂管理帳號'
$env:MORAN_ADMIN_PASSWORD = '至少 12 個字元的管理密碼'
node scripts/local-admin-server.mjs
```

開啟 `http://localhost:4173`。本機模式會將內容寫入 `assets/site-content.json`，照片寫入 `assets/images/uploads/`，並回傳 `/assets/images/uploads/...` 相對網址。帳密只存在啟動伺服器的環境變數中。

### Cloudflare Pages 管理設定

Pages 的正式部署檔案在執行期間是唯讀的，因此線上編輯使用 Cloudflare R2 保存內容與照片：

1. 建立 R2 bucket，並在 Pages 專案的 Functions 綁定中設定變數名稱 `SITE_CONTENT`。
2. 產生密碼雜湊（不要把密碼直接設成 secret）：

```powershell
$env:MORAN_ADMIN_PASSWORD = '至少 12 個字元的管理密碼'
node scripts/hash-admin-password.mjs
```

3. 在 Pages 設定三個加密 secrets：`ADMIN_USERNAME`、`ADMIN_PASSWORD_HASH`、`ADMIN_SESSION_SECRET`。`ADMIN_SESSION_SECRET` 請使用獨立且足夠長的隨機值。
4. 重新部署並實際驗證登入、修改文字、上傳照片、儲存、重新整理與登出。

線上照片會以 `/media/uploads/...` 相對網址顯示。舊照片不會在替換時自動刪除，方便回復；可在確認不再使用後從 R2 管理介面人工整理。

## 圖片維護

正式頁面只引用版本化檔名，搭配一年 immutable 快取。換圖時請不要覆蓋舊檔名，應建立下一版，例如把 `hero-main-v1.webp` 政名為 `hero-main-v2.webp`，再同步更新 `index.html` 與 `assets/image-urls.json`。

| 用途 | 建議尺寸 | 目前檔案 |
|---|---:|---|
| Hero | 900 × 1200 | `assets/images/hero/hero-main-v1.webp` |
| 社群分享圖 | 1200 × 630 | `assets/images/hero/hero-og-v1.jpg` |
| 服務圖片 | 800 × 600 左右 | `assets/images/service/*-v1.webp` |
| 作品圖片 | 750 × 1000 或 1000 × 750 | `assets/images/portfolio/*-v1.webp` |

`source-images/` 存放未經壓縮的設計原始 PNG（約 17 MB），**站台不引用、不部署**（由組建命令排除）。要換圖時從這裡取原圖，轉成 WebP 後放進 `assets/images/` 對應子資料夾並更新 `assets/image-urls.json`。不要把原始 PNG 直接放進 `assets/`。

執行圖片清單驗證：

```powershell
node image-manager.js verify
```

## 預約服務設定

Pages Function 只從 Cloudflare 的加密環境變數讀取 Webhook：

```powershell
wrangler pages secret put BOOKING_WEBHOOK_URL --project-name <Cloudflare-Pages-專案名稱>
```

請輸入既有 Google Apps Script 的 HTTPS Webhook URL。不要把網址、密碼或 token 寫回 `index.html`、README 或 Git。

前端呼叫同網域 `POST /api/booking`。函式會驗證欄位、限制內容長度、攔截蜜罐欄位與過快送出，並等待上游回應；只有上游回傳 2xx 才會在畫面顯示成功及諮詢單號。

## Google Analytics 4（僅官網）

在 Cloudflare Pages 專案的正式環境變數設定 `GA4_MEASUREMENT_ID`（`G-` 開頭的正式評估 ID）後重新部署。缺值或格式不符時停用 GA4。只在 `www.moranfloral.tw` 運作，訪客按「同意」後才載入 gtag。同一個同意也控制送往商城的首頁瀏覽回報（`assets/analytics.js`），沒有 GA ID 仍會顯示詢問；回報只含固定路徑 `/` 與來源網域，不帶 Referer 標頭。同意與拒絕紀錄滿 6 個曆月失效並重問。`/privacy` 所載保存期限（預約 2 年、瀏覽回報與日報 14 個月）沒有程式化的刪除機制，需另行建立。事件：`page_view`、`line_click`（`link_location`）、`generate_lead`（表單確認成功）。

啟用前必須在 GA4 資料串流**關閉整個「加強型評估」**（外連點擊、表單互動等會自動蒐集，程式無法代為關閉），並確認「使用者提供的資料」蒐集與 Google 信號未開啟。停用方式：移除該環境變數並重新部署。

Google 代碼端會在 `gtag('js')` 時自行設定並送出 `page_view`，之後的 `config` 參數不會套用，因此限制一律先用 `gtag('set')`。改動 GA 程式後，啟用前請用真實 gtag.js 跑 `tests/ga-network.test.mjs`（用法見檔頭；一般 `node --test` 會略過）。

## 本機檢查

含管理編輯功能的本機頁面：

```powershell
$env:MORAN_ADMIN_USER = 'local-admin'
$env:MORAN_ADMIN_PASSWORD = '僅供本機測試且至少 12 字元'
node scripts/local-admin-server.mjs
```

函式單元測試：

```powershell
node --test tests/*.test.mjs
```

本機管理伺服器預設不會假裝預約成功；未串接正式 Webhook 時會回傳 503。只有自動化測試可設定 `MORAN_DEV_BOOKING_MODE=success` 啟用模擬成功，正式流程仍需以 Cloudflare Pages 與實際 Webhook 驗證。

## 部署界線

Pages 專案 `moran-floralstudio` 已連線至 `moran-floralstudio/official-website`，生產分支 `main`，push 即自動部署。

正式網域為 `https://www.moranfloral.tw`（Cloudflare 自訂網域）。`index.html` 的 canonical／og:url／JSON-LD、`robots.txt` 的 Sitemap 與 `sitemap.xml` 的 `<loc>` 都寫死這個網址，換網域時必須一起改。裸網域 `moranfloral.tw` 與原本的 `moran-floral-studio.pages.dev` 應在 Cloudflare 設 301 導向 www，否則管理登入的 session cookie（host-only、`SameSite=Strict`）不會跨主機沿用。

| 設定 | 值 | 原因 |
|---|---|---|
| Framework 預設 | 無 | 純靜態，無前端建置 |
| 組建輸出目錄 | `/`（留空） | 站台檔案就在 repo 根目錄 |
| 根目錄 | 留空 | 同上 |
| 組建命令 | `rm -rf docs tests scripts README.md image-manager.js source-images` | 見下 |

**為什麼組建命令是一行 `rm`**：輸出目錄是 repo 根目錄，所以根目錄下的每個檔案都會被當成公開靜態資源上傳。文件、測試、維護腳本與設計原始圖都不該對外提供，因此在組建階段從工作目錄移除 —— **只影響 Cloudflare 的暫存 clone，不動 repo 與本機**。新增這類非站台檔案時，記得同步加進這一行。

若組建命令沒設定或設錯，這些檔案會直接變成可公開下載的靜態資源。改完組建設定**不會自動重跑部署**，要推一個 commit（或在後台按「重試部署」）才會套用。

- 部署前先設定 `BOOKING_WEBHOOK_URL`、三個管理 secrets 與 `SITE_CONTENT` R2 binding。
- 部署後必須實際檢查首頁、手機版、圖片、`robots.txt`、`sitemap.xml` 與預約成功／失敗流程。
- 本機 HTTP 200、單元測試通過或畫面截圖，不等同於 Cloudflare 與 Google Apps Script 的正式環境驗證。

## 內容維護原則

- 作品區目前明確標示為「風格參考」，不可改寫成客戶案例，除非已取得真實案件資訊與使用授權。
- 工作室地址、營業時間、服務地區、回覆時限與退款規則目前沒有正式資料，因此頁面只保留逐案確認的中性說明。聯絡區的「商城聯絡地址」取自線上商店已公開的資訊，不代表可直接到訪。
- 若要新增這些資訊，請先確認實際營運規則，再同步更新頁面、結構化資料與 FAQ。

## SEO／AEO／GEO

- `index.html` 的 JSON-LD 以 `@graph` 描述品牌（`Organization`，`@id` 為 `https://www.moranfloral.tw/#organization`）、線上商店、網站與首頁。這個 `@id` 與線上商店 `shop.moranfloral.tw` 的結構化資料共用，兩站才會被視為同一品牌；要改就兩邊一起改。品牌不用 `Florist`：它屬於 `LocalBusiness`，需要實體店地址，而工作室地址未公告；已公開的德東街地址只掛在線上商店（`OnlineStore`）上。
- `#siteSchema` 的四項服務必須與 `#services` 卡片的標題、說明一致，`url` 對應卡片的 `id`（如 `#service-wedding`）；改 `id` 時兩處一起改。頁面載入後 `syncServiceSchema()` 會依畫面同步，但靜態版本仍要一併更新。
- 作品區的七件作品直接寫在 HTML，不靠 JS 產生。`legacyPortfolioSources` 會略過兩張約 2.5 MB 的舊上傳 PNG，改用同圖的 WebP；後台換上新照片後會照常顯示新照片。
- `#faqSchema`（FAQPage）的問答必須與 `#faq` 的文字一致。後台改了 FAQ 文字時，頁面載入後 `syncFaqSchema()` 會依畫面重新同步，但不執行 JS 的 AI 爬蟲讀到的仍是靜態版本，因此改過 FAQ 後也要更新 `index.html` 與 `llms.txt`。
- `llms.txt` 是給 AI 讀的站點摘要，只寫官網上已公開的內容；服務、流程或 FAQ 改動時一併更新。
- `404.html` 讓不存在的網址回 404，而不是由 Cloudflare Pages 把首頁當成任何網址的內容回 200。
- 「台南或其他縣市都能到場佈置嗎？」與「客製花禮和商城花禮怎麼選？」兩題含連結，不開放後台編輯，要改請直接改 `index.html`。
- `_headers` 對 `moran-floral-studio.pages.dev` 送出 `X-Robots-Tag: noindex`，避免與正式網域重複收錄；正式網域不受影響。
- 內容有實質更新時，順手更新 `sitemap.xml` 的 `<lastmod>`。
