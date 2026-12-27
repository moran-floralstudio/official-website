// GA4 評估 ID 只從 Cloudflare Pages 環境變數 GA4_MEASUREMENT_ID 讀取；缺值或格式不符即停用。
const MEASUREMENT_ID = /^G-(?!X+$)[A-Z0-9]{6,12}$/;

export async function onRequestGet({ env }) {
  const value = typeof env.GA4_MEASUREMENT_ID === 'string' ? env.GA4_MEASUREMENT_ID.trim() : '';
  return new Response(JSON.stringify({ measurementId: MEASUREMENT_ID.test(value) ? value : null }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }
  });
}
