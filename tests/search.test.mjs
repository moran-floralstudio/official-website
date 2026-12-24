import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { onRequestGet } from '../functions/api/content.js';
import { normalizeContent } from '../functions/_lib/content-schema.mjs';

const read = name => readFile(new URL('../' + name, import.meta.url), 'utf8');
const html = await read('index.html');
const home = 'https://www.moranfloral.tw/';
const text = value => value.replace(/<[^>]+>/g, '').trim();
const [site, faq] = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(match => JSON.parse(match[1]));
const nodes = site['@graph'];
const organization = nodes.find(node => node['@id'] === home + '#organization');

test('only the official home page is listed and indexable, with a matching search and social title', async () => {
  assert.deepEqual([...html.matchAll(/rel="canonical" href="([^"]+)"/g)].map(m => m[1]), [home]);
  assert.match(html, /name="robots" content="index,follow,max-image-preview:large"/);
  const title = html.match(/<title>(.+)<\/title>/)[1];
  assert.match(title, /婚禮花藝.*空間花藝/);
  assert.equal(nodes.find(n => n['@type'] === 'WebPage').name, title);
  assert.ok(html.includes('property="og:title" content="' + title + '"'));
  assert.deepEqual([...(await read('sitemap.xml')).matchAll(/<loc>(.+)<\/loc>/g)].map(m => m[1]), [home]);
  assert.ok((await read('robots.txt')).includes('Sitemap: ' + home + 'sitemap.xml'));
  assert.match(await read('404.html'), /name="robots" content="noindex"/);
  assert.match(await read('_headers'), /https:\/\/moran-floral-studio\.pages\.dev\/\*\n  X-Robots-Tag: noindex/);
  assert.equal((await onRequestGet({ env: {} })).headers.get('X-Robots-Tag'), 'noindex');
});

test('each service describes the visible panel and offers a matching booking option', () => {
  const store = nodes.find(node => node['@type'] === 'OnlineStore');
  assert.equal(store.parentOrganization['@id'], organization['@id']);
  assert.ok(html.includes(store.address.addressRegion + store.address.addressLocality + store.address.streetAddress));
  assert.ok(html.includes('href="mailto:' + organization.contactPoint.email + '"'));
  assert.ok(html.includes('href="tel:' + organization.contactPoint.telephone.replaceAll('-', '') + '"'));
  const services = organization.hasOfferCatalog.itemListElement;
  assert.equal(services.length, 4);
  for (const { itemOffered } of services) {
    assert.equal(itemOffered.provider['@id'], organization['@id']);
    const id = new URL(itemOffered.url).hash.slice(1);
    const panel = html.split('class="panel" id="' + id + '">')[1].split('</article>')[0];
    assert.equal(panel.match(/<h3[^>]*>(.+)<\/h3>/)[1], itemOffered.name);
    assert.equal(panel.match(/<p[^>]*>(.+)<\/p>/)[1], itemOffered.description);
    assert.ok(panel.includes('data-service="' + itemOffered.name + '"'));
    assert.ok(html.includes('name="serviceType" value="' + itemOffered.name + '"'));
  }
});

test('nine visible answers match FAQ JSON-LD and editable defaults survive normalization', async () => {
  const details = [...html.matchAll(/<details><summary[^>]*>(.*?)<\/summary><p[^>]*>(.*?)<\/p>/g)];
  assert.equal(details.length, 9);
  assert.deepEqual(details.map(m => [text(m[1]), text(m[2])]), faq.mainEntity.map(q => [q.name, q.acceptedAnswer.text]));
  const defaults = normalizeContent(JSON.parse(await read('assets/site-content.json')));
  for (const [, key, value] of html.matchAll(/data-edit-key="(faq(?:Question|Answer)\d+)">([^<]+)</g)) {
    assert.equal(defaults.text[key], value);
  }
  assert.match(html, /<details>.*href="https:\/\/shop\.moranfloral\.tw\/products".*<\/details>/);
});

test('all seven works and captions are in initial HTML and local fragments resolve', () => {
  const works = [...html.matchAll(/<article class="work"[^>]*>([\s\S]*?)<\/article>/g)];
  assert.equal(works.length, 7);
  for (const [, work] of works) {
    assert.match(work, /<img [^>]+src="[^"]+\.webp" width="\d+" height="\d+" loading="lazy"[^>]+alt="[^"]+"/);
    assert.match(work, /<h3 data-edit-key="portfolioItemTitle\d+">[^<]+<\/h3>/);
  }
  for (const [, fragment] of html.matchAll(/href="#([^"]+)"/g)) {
    if (fragment !== 'admin-login') assert.ok(html.includes('id="' + fragment + '"'), fragment);
  }
});
