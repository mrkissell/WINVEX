import { json, readJson, normalizeAmount, idemKey } from './_lib/common.js';
import { getDb, ensureSchema, debitBalance, creditBalance, recordWithdrawal, getWithdrawalByIdempotency, getBalance } from './_lib/store.js';
import { foxcoinTransfer } from './_lib/foxcoin.js';
import { resolveTrustedUserId } from './_lib/telegram.js';

export async function onRequestOptions() {
  return json({ ok: true });
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const body = await readJson(request);
  const auth = await resolveTrustedUserId(request, body, env);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status || 401);
  const userId = auth.userId;

  const amount = normalizeAmount(body.amount);
  if (!(amount > 0)) return json({ ok: false, error: 'Invalid amount' }, 400);
  const details = String(body.details || '').slice(0, 500);

  const db = getDb(env);
  if (!db) return json({ ok: false, error: 'DB is not configured (bind D1 as DB)' }, 500);
  await ensureSchema(db);

  const suppliedKey = String(body.idempotency_key || '').trim();
  const idKeyPattern = /^[a-zA-Z0-9:_.-]{8,96}$/;
  const idKey = suppliedKey && idKeyPattern.test(suppliedKey)
    ? suppliedKey
    : idemKey('wd', userId, amount, Date.now().toString(36));

  if (suppliedKey && !idKeyPattern.test(suppliedKey)) {
    return json({ ok: false, error: 'Invalid idempotency_key' }, 400);
  }

  const existing = await getWithdrawalByIdempotency(db, idKey);
  if (existing && (String(existing.user_id) !== String(userId) || Number(existing.amount) !== amount)) {
    return json({ ok: false, error: 'Idempotency key belongs to another withdrawal' }, 409);
  }
  if (existing?.status === 'sent') {
    return json({
      ok: true,
      duplicate: true,
      balance: await getBalance(db, userId),
      user_id: userId,
      amount,
      foxcoin_unique_id: existing.foxcoin_unique_id,
      message: 'Вывод уже отправлен'
    });
  }

  // Reserve funds first (server-side), then call FoxCoin transfer.
  let reservedBalance = null;
  try {
    reservedBalance = await debitBalance(db, userId, amount, { kind: 'withdraw_reserve', game: 'wallet', reason: 'withdraw_request', meta: { details } });
  } catch (e) {
    if (e?.code === 'INSUFFICIENT_BALANCE') {
      return json({ ok: false, error: 'Insufficient balance', balance: e.balance ?? 0 }, 400);
    }
    return json({ ok: false, error: e?.message || 'Withdraw reserve failed' }, 500);
  }

  const transfer = await foxcoinTransfer(env, { userId, sum: amount, idempotencyKey: idKey });

  if (!transfer.ok) {
    // Roll back reserved funds on transfer failure.
    try {
      const rolledBack = await creditBalance(db, userId, amount, { kind: 'withdraw_refund', game: 'wallet', reason: 'withdraw_transfer_failed', meta: { idempotencyKey: idKey, error: transfer.error || transfer.data } });
      await recordWithdrawal(db, { userId, amount, status: 'failed', idempotencyKey: idKey, details, errorText: transfer.error || `FoxCoin ${transfer.status}`, raw: transfer.data });
      return json({ ok: false, error: (transfer.data && (transfer.data.error || transfer.data.message)) || transfer.error || 'FoxCoin transfer failed', balance: rolledBack }, 502);
    } catch (rollbackErr) {
      await recordWithdrawal(db, { userId, amount, status: 'failed_refund_error', idempotencyKey: idKey, details, errorText: String(rollbackErr?.message || rollbackErr), raw: transfer.data });
      return json({ ok: false, error: 'Transfer failed and refund failed. Contact admin.', balance: reservedBalance }, 502);
    }
  }

  const foxcoinUniqueId = transfer?.data?.data?.unique_id || transfer?.data?.unique_id || null;
  await recordWithdrawal(db, {
    userId,
    amount,
    status: 'sent',
    idempotencyKey: idKey,
    foxcoinUniqueId,
    details,
    raw: transfer.data
  });

  return json({
    ok: true,
    balance: reservedBalance,
    user_id: userId,
    amount,
    foxcoin_unique_id: foxcoinUniqueId,
    message: 'Вывод отправлен через FoxCoin API'
  });
}