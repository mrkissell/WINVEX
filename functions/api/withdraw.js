/**
 * WINVEX Cloudflare Pages Function - Withdraw request stub
 * POST { amount, user_id, details, initData }
 *
 * In production: create a withdraw request in your main project and validate balance server-side.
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

const memoryStore = globalThis.__WINVEX_DEMO_STORE__ || (globalThis.__WINVEX_DEMO_STORE__ = new Map());
function getBalance(userId) {
  const key = String(userId || 'local');
  if (!memoryStore.has(key)) memoryStore.set(key, 1000);
  return Number(memoryStore.get(key));
}
function setBalance(userId, value) {
  const key = String(userId || 'local');
  const v = Math.max(0, Number(value) || 0);
  memoryStore.set(key, v);
  return v;
}

export async function onRequestOptions() {
  return json({ ok: true });
}

export async function onRequestPost(context) {
  let body = {};
  try { body = await context.request.json(); } catch {}
  const userId = body.user_id || 'local';
  const amount = Math.max(0, Number(body.amount || 0));
  if (amount <= 0) return json({ ok: false, error: 'Invalid amount' }, 400);

  const balance = getBalance(userId);
  if (balance < amount) return json({ ok: false, error: 'Insufficient balance', balance }, 400);

  // Demo behavior: reserve/deduct immediately. In real flow you may hold funds until approved.
  const next = setBalance(userId, balance - amount);
  return json({
    ok: true,
    balance: next,
    message: `Заявка на вывод ${amount} FC создана (demo stub).`,
    mode: 'cloudflare-demo-stub'
  });
}
