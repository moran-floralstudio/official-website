import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { access, readdir, readFile } from 'node:fs/promises';
import { relative, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const html = await readFile(resolve(root, 'index.html'), 'utf8');

test('inline application script has valid JavaScript syntax', () => {
  const scripts = [...html.matchAll(/<script(?![^>]*type="application\/ld\+json")[^>]*>([\s\S]*?)<\/script>/gi)];
  assert.ok(scripts.length >= 1);
  scripts.forEach((match, index) => new vm.Script(match[1], { filename: `index-inline-${index + 1}.js` }));
});

test('navigation targets and required content sections exist', () => {
  for (const id of ['main', 'philosophy', 'services', 'portfolio', 'process', 'faq', 'contact']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
});

test('referenced local assets exist', async () => {
  const references = [...html.matchAll(/['"\s,](\/(?:assets|robots|sitemap)[^'"#?\s,]*)/g)].map(match => match[1]);
  assert.ok(references.length > 10);
  for (const reference of new Set(references)) {
    await access(resolve(root, reference.slice(1)));
  }
});

test('images have alt text and no removed production hazards remain', () => {
  for (const image of html.matchAll(/<img\b[^>]*>/gi)) assert.match(image[0], /\balt="[^"]*"/i);
  for (const forbidden of ['script.google.com', 'cdn.tailwindcss.com', 'static.line-scdn.net', 'placehold.co']) {
    assert.equal(html.includes(forbidden), false);
  }
});

test('booking dialog exposes accessible name and privacy consent', () => {
  assert.match(html, /id="bookingModal"[^>]*role="dialog"[^>]*aria-modal="true"[^>]*aria-labelledby="bookingTitle"/);
  assert.match(html, /name="privacyConsent"[^>]*required/);
  assert.match(html, /id="formStatus"[^>]*aria-live="polite"/);
});

test('booking form has one action button and a separate success dialog', () => {
  const form = html.match(/<form id="bookingForm"[\s\S]*?<\/form>/)?.[0] || '';
  assert.equal((form.match(/<button\b/g) || []).length, 1);
  assert.equal((form.match(/<a\b/g) || []).length, 0);
  assert.match(html, /id="successModal"[^>]*role="dialog"[^>]*aria-modal="true"/);
  assert.match(html, /hideModal\(bookingModal, false\);[\s\S]*showModal\(successModal\)/);
});

test('admin editor entry is hidden from static guest HTML and wired for authenticated sessions', () => {
  assert.doesNotMatch(html, /<button[^>]*id="adminEntry"/);
  assert.match(html, /function syncAdminEntry\(visible\)/);
  assert.ok((html.match(/data-edit-key=/g) || []).length >= 40);
  assert.ok((html.match(/data-image-key=/g) || []).length >= 5);
  assert.match(html, /id="adminImageInput"[^>]*type="file"[^>]*accept="image\/jpeg,image\/png,image\/webp"/);
  assert.match(html, /requestJson\('\/api\/admin\/upload'/);
  assert.match(html, /requestJson\('\/api\/admin\/content'/);
  assert.match(html, /applyContent\(payload\.content \?\? payload\)/);
});

test('hero includes responsive floral photo, Chinese CTAs, and decorative ghost aria-hidden', () => {
  assert.match(html, /id="heroGhost"[^>]*aria-hidden="true"/);
  assert.match(html, /id="heroImage"[^>]*srcset="\/assets\/images\/hero\/hero-main-v2-780\.webp 780w, \/assets\/images\/hero\/hero-main-v2-1440\.webp 1440w"[^>]*fetchpriority="high"/);
  assert.match(html, /<button[^>]*data-open-booking[^>]*>預約諮詢<\/button>/);
  assert.match(html, /<a[^>]*href="https:\/\/shop\.moranfloral\.tw\/"[^>]*>逛花禮商城<\/a>/);
  assert.match(html, /<a[^>]*href="#portfolio"[^>]*>看作品<\/a>/);
});

test('original footer credit is preserved and Moran name opens the shared admin flow', () => {
  assert.match(html, /class="container footer-original-row"/);
  assert.match(html, /設計與規劃由<\/span><a id="footerAdminLink"[^>]*>莫珩<\/a><span[^>]*>管理團隊 極致打造<\/span>/);
  assert.match(html, /footerAdminLink'\)\.addEventListener\('click',[\s\S]*openAdmin\(\)/);
});

const CREDENTIAL_HYGIENE_RULES = [
  {
    name: 'hardcoded-credential-assignment',
    pattern: /\b(?:admin(?:User(?:name)?|Pass(?:word)?|Pwd|Secret|Creds?)|password|passwd|sessionSecret|apiKey|webhookUrl)\b\s*[:=]\s*(['"`])(?:(?!\1).)+\1/i
  },
  {
    name: 'hardcoded-credential-comparison',
    pattern: /(?:(?<!\btypeof\s+(?:[\w$]+\.)*)\b(?:username|adminUser|adminUsername|password|passwd|pwd|adminPass|adminPassword)\b(?:\.value)?\s*={2,3}\s*(['"`])(?:(?!\1).)+\1|(['"`])(?:(?!\2).)+\2\s*={2,3}\s*(?<!\btypeof\s+(?:[\w$]+\.)*)\b(?:username|adminUser|adminUsername|password|passwd|pwd|adminPass|adminPassword)\b)/i
  },
  {
    name: 'hardcoded-password-hash',
    pattern: /pbkdf2-sha256\$\d+\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+/
  },
  {
    name: 'hardcoded-apps-script-webhook',
    pattern: /https?:\/\/script\.google(?:usercontent)?\.com\/macros\/s\//i
  },
  {
    name: 'prefilled-password-input',
    pattern: /<input\b(?:[^>]*\btype=["']password["'][^>]*\bvalue=["'][^"']+["']|[^>]*\bvalue=["'][^"']+["'][^>]*\btype=["']password["'])/i
  }
];

async function listSourceFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = resolve(dir, entry.name);
    if (entry.isDirectory()) files.push(...await listSourceFiles(fullPath));
    else if (/\.(?:html|m?js)$/i.test(entry.name)) files.push(fullPath);
  }
  return files;
}

test('frontend and server source files contain no hardcoded credentials or webhook URLs', async () => {
  const targets = [
    resolve(root, 'index.html'),
    resolve(root, '404.html'),
    ...await listSourceFiles(resolve(root, 'functions')),
    ...await listSourceFiles(resolve(root, 'scripts'))
  ];
  for (const filePath of targets) {
    const source = await readFile(filePath, 'utf8');
    const relPath = relative(root, filePath).replaceAll('\\', '/');
    const sourceLines = source.split(/\r?\n/);
    for (let index = 0; index < sourceLines.length; index += 1) {
      const line = sourceLines[index];
      for (const rule of CREDENTIAL_HYGIENE_RULES) {
        if (rule.pattern.test(line)) {
          assert.fail(`Credential hygiene violation [${rule.name}] at ${relPath}:${index + 1}`);
        }
      }
    }
  }
});
