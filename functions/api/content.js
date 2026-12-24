import { json } from '../_lib/admin-auth.mjs';
import { normalizeContent } from '../_lib/content-schema.mjs';

const contentJson = (status, body) => json(status, body, { 'X-Robots-Tag': 'noindex' });

export async function onRequestGet({ env }) {
  if (!env.SITE_CONTENT) return contentJson(200, { ok: true, content: null, storage: 'unconfigured' });
  try {
    const object = await env.SITE_CONTENT.get('content/site-content.json');
    if (!object) return contentJson(200, { ok: true, content: null, storage: 'empty' });
    const stored = JSON.parse(await object.text());
    return contentJson(200, { ok: true, content: normalizeContent(stored, stored?.updatedAt), storage: 'r2' });
  } catch {
    return contentJson(500, { ok: false, code: 'CONTENT_READ_FAILED', message: '目前無法讀取網站內容。' });
  }
}
