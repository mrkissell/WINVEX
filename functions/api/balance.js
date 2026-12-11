import { json, readJson } from './_lib/common.js';
import { getDb, ensureSchema, getBalance } from './_lib/store.js';
import { resolveTrustedUserId } from './_lib/telegram.js';

export async function onRequestOptions() {
  return json({ ok: true });
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const body = {};
  const auth = await resolveTrustedUserId(request, body, env);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status || 401);

  const db = getDb(env);
  if (!db) return json({ ok: false, error: 'DB is not configured (bind D1 as DB)' }, 500);

  await ensureSchema(db);
  const balance = await getBalance(db, auth.userId);
  return json({ ok: true, balance, user_id: auth.userId, currency: 'FC' });
}

// Read-only. Balance is credited only by server-side deposit webhook.
export async function onRequestPost() {
  return json({ ok: false, error: 'POST /api/balance is disabled. Balance is managed by server/webhooks.' }, 403);
}