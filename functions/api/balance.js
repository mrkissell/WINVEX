/**
 * WINVEX Cloudflare Pages Function - Balance API proxy/stub
 *
 * This is a starter endpoint so the mini app works out of the box on Cloudflare Pages.
 * By default it returns a "not connected" style response for GET?mode=demo
 * and echoes balance operations for local testing.
 *
 * IMPORTANT:
 * - For real production, DO NOT trust client-side balance changes.
 * - Connect this endpoint to your main project's database / bot backend.
 * - Validate Telegram initData on the server before trusting user_id.
 */

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET,POST,OPTIONS',
      'access-control-allow-headers': 'Content-Type, Authorization'
    }
  });
}

export async function onRequestOptions() {
  return json({ ok: true });
}

// Simple in-memory demo store (resets on cold start). For testing only.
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

export async function onRequestGet(context) {
  const { request } = context;
  const url = new URL(request.url);
  const userId = url.searchParams.get('user_id') || 'local';

  // This stub makes local integration easy. Replace with real DB lookup.
  return json({
    ok: true,
    balance: getBalance(userId),
    currency: 'FC',
    mode: 'cloudflare-demo-stub'
  });
}

export async function onRequestPost(context) {
  const { request } = context;
  let body = {};
  try { body = await request.json(); } catch { body = {}; }

  const userId = body.user_id || 'local';
  const action = body.action || 'set'; // demo only
  const amount = Number(body.amount || 0);

  let balance = getBalance(userId);
  if (action === 'credit') balance = setBalance(userId, balance + Math.max(0, amount));
  if (action === 'debit') balance = setBalance(userId, balance - Math.max(0, amount));
  if (action === 'set' && Number.isFinite(Number(body.balance))) balance = setBalance(userId, Number(body.balance));

  return json({
    ok: true,
    balance,
    currency: 'FC',
    mode: 'cloudflare-demo-stub'
  });
}
