/**
 * WINVEX Cloudflare Pages Function - Deposit request stub
 * POST { amount, user_id, initData }
 *
 * In production: create a deposit invoice/request in your main project.
 */
function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'POST,OPTIONS',
      'access-control-allow-headers': 'Content-Type, Authorization'
    }
  });
}

export async function onRequestOptions() {
  return json({ ok: true });
}

export async function onRequestPost(context) {
  let body = {};
  try { body = await context.request.json(); } catch {}
  const amount = Math.max(0, Number(body.amount || 0));
  if (amount <= 0) return json({ ok: false, error: 'Invalid amount' }, 400);

  // Demo: just acknowledge. Real implementation should create a payment/deposit request.
  return json({
    ok: true,
    message: `Заявка на пополнение ${amount} FC принята (demo stub). Подключите основной backend.`,
    mode: 'cloudflare-demo-stub'
  });
}
