import { json, readJson, normalizeAmount } from './_lib/common.js';
import { getDb, ensureSchema, debitBalance, recordBet } from './_lib/store.js';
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
    const balance = await debitBalance(db, auth.userId, amount, {
      kind: 'bet',
      game,
      reason: body.reason || 'bet',
      meta: body.meta || {}
    });
    const betId = await recordBet(db, { userId: auth.userId, game, amount, status: 'open', meta: body.meta || {} });
    return json({ ok: true, balance, user_id: auth.userId, bet_id: betId });
  } catch (e) {
    if (e?.code === 'INSUFFICIENT_BALANCE') {
      return json({ ok: false, error: 'Insufficient balance', balance: e.balance ?? 0 }, 400);
    }
    return json({ ok: false, error: e?.message || 'Bet failed' }, 500);
  }
}