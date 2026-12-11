import { json, readJson, normalizeAmount } from './_lib/common.js';
import { getDb, ensureSchema, creditBalance, settleBetWin } from './_lib/store.js';
import { resolveTrustedUserId } from './_lib/telegram.js';

export async function onRequestOptions() {
  return json({ ok: true });
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const body = await readJson(request);
  const auth = await resolveTrustedUserId(request, body, env);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status || 401);

  const amount = normalizeAmount(body.amount);
  if (!(amount > 0)) return json({ ok: false, error: 'Invalid amount' }, 400);

  const db = getDb(env);
  if (!db) return json({ ok: false, error: 'DB is not configured (bind D1 as DB)' }, 500);
  await ensureSchema(db);

  try {
    const game = body.game || 'casino';
    const settledBetId = await settleBetWin(db, { userId: auth.userId, game, amount, meta: body.meta || {} });
    if (!settledBetId) {
      return json({ ok: false, error: 'No open bet to settle for this win' }, 400);
    }
    const balance = await creditBalance(db, auth.userId, amount, {
      kind: 'win',
      game,
      reason: body.reason || 'win',
      meta: { ...(body.meta || {}), settled_bet_id: settledBetId }
    });
    return json({ ok: true, balance, user_id: auth.userId, settled_bet_id: settledBetId });
  } catch (e) {
    return json({ ok: false, error: e?.message || 'Win credit failed' }, 500);
  }
}