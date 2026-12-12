import { json, readJson, normalizeAmount } from './_lib/common.js';
import { getDb, ensureSchema, getBalance, creditBalance, hasDepositUniqueId, recordDeposit } from './_lib/store.js';
import { foxcoinServiceHistory } from './_lib/foxcoin.js';

function pickFirst(...vals) {
  for (const v of vals) {
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return null;
}

function extractDepositPayload(body, url) {
  // Supports FoxCoin-like callbacks and manual/admin calls.
  // Expected common fields: user_id / telegram_id, sum/amount, unique_id/id
  const nested = body?.data && typeof body.data === 'object' ? body.data : {};
  const src = { ...nested, ...body };

  const userIdRaw = pickFirst(
    src.user_id, src.telegram_id, src.tg_id, src.to_user_id, src.target_user_id,
    url?.searchParams?.get('user_id'), url?.searchParams?.get('telegram_id')
  );
  const amountRaw = pickFirst(src.sum, src.amount, src.coins, src.value, url?.searchParams?.get('sum'), url?.searchParams?.get('amount'));
  const uniqueId = pickFirst(src.unique_id, src.transfer_id, src.tx_id, src.id, src.payment_id, src.operation_id, url?.searchParams?.get('unique_id'));

  const userId = Number(userIdRaw);
  const amount = normalizeAmount(amountRaw);

  return {
    userId: Number.isFinite(userId) && userId > 0 ? Math.floor(userId) : null,
    amount,
    uniqueId: uniqueId != null ? String(uniqueId) : null,
    side: pickFirst(src.side, src.direction, src.type, null),
    serviceId: pickFirst(src.service_id, src.service, null)
  };
}

async function findFoxcoinTransfer(env, uniqueId) {
  const limit = 100;
  let offset = 0;

  for (let page = 0; page < 10; page++) {
    const result = await foxcoinServiceHistory(env, { offset, limit });
    if (!result.ok) {
      return { ok: false, error: result.error || result.data?.error || 'FoxCoin history request failed' };
    }

    const items = Array.isArray(result.data?.data) ? result.data.data : [];
    const item = items.find((entry) => String(entry?.unique_id || '') === uniqueId);
    if (item) return { ok: true, item };
    if (items.length < limit) break;

    const nextOffset = Number(result.data?.next_offset);
    offset = Number.isInteger(nextOffset) && nextOffset > offset ? nextOffset : offset + items.length;
  }

  return { ok: true, item: null };
}

export async function onRequestOptions() {
  return json({ ok: true });
}

// GET is a safe status endpoint (no mutation)
async function handleDepositRequest(request, env, body = {}, source = 'webhook') {
  const url = new URL(request.url);

  const configuredSecret = env.DEPOSIT_WEBHOOK_SECRET || env.FOXCOIN_WEBHOOK_SECRET || '';
  const headerSecret = request.headers.get('x-webhook-secret') || request.headers.get('x-foxcoin-secret') || '';
  const bearer = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  const bodySecret = String(body?.secret || body?.webhook_secret || body?.access_key || '');
  const querySecret = url.searchParams.get('secret') || url.searchParams.get('webhook_secret') || url.searchParams.get('key') || '';
  const provided = headerSecret || bearer || bodySecret || querySecret;
  const suppliedPayload = extractDepositPayload(body, url);
  const secretAuthenticated = !!configuredSecret && provided === configuredSecret;

  let payload = suppliedPayload;
  if (!secretAuthenticated) {
    if (!suppliedPayload.uniqueId) return json({ ok: false, error: 'Missing unique_id for FoxCoin callback verification' }, 400);
    const verification = await findFoxcoinTransfer(env, suppliedPayload.uniqueId);
    if (!verification.ok) return json({ ok: false, error: `FoxCoin verification failed: ${verification.error}` }, 502);
    if (!verification.item) return json({ ok: false, error: 'Transfer not found in FoxCoin service history' }, 401);

    const verifiedItem = verification.item;
    if (env.FOXCOIN_SERVICE_ID && String(verifiedItem.service_id) !== String(env.FOXCOIN_SERVICE_ID)) {
      return json({ ok: false, error: 'Transfer belongs to a different FoxCoin service' }, 403);
    }
    payload = extractDepositPayload(verifiedItem, url);
  }

  const db = getDb(env);
  if (!db) return json({ ok: false, error: 'DB is not configured (bind D1 as DB)' }, 500);
  await ensureSchema(db);

  if (!payload.userId) return json({ ok: false, error: 'Missing or invalid user_id', received_keys: Object.keys(body || {}).slice(0, 20) }, 400);
  if (!(payload.amount > 0)) return json({ ok: false, error: 'Invalid amount', received: { amount: payload.amount, unique_id: payload.uniqueId } }, 400);
  if (!payload.uniqueId) return json({ ok: false, error: 'Missing unique_id' }, 400);

  // If callback has side/direction, only credit incoming payments to service.
  const side = payload.side ? String(payload.side).toLowerCase() : '';
  if (side && !['to_service', 'in', 'incoming', 'deposit', 'credit'].includes(side)) {
    return json({ ok: true, ignored: true, reason: `Unsupported side: ${payload.side}` });
  }
  if (!secretAuthenticated && side !== 'to_service') {
    return json({ ok: false, error: 'FoxCoin transfer is not an incoming service payment' }, 403);
  }

  // Idempotency by unique transfer id (prevents double-credit on retries)
  const exists = await hasDepositUniqueId(db, payload.uniqueId);
  if (exists) {
    const balance = await getBalance(db, payload.userId);
    return json({ ok: true, duplicate: true, user_id: payload.userId, balance, credited: 0, unique_id: payload.uniqueId });
  }

  const balance = await creditBalance(db, payload.userId, payload.amount, {
    kind: 'deposit',
    game: 'deposit',
    unique_id: payload.uniqueId,
    service_id: payload.serviceId,
    source
  });

  const rec = await recordDeposit(db, {
    userId: payload.userId,
    amount: payload.amount,
    uniqueId: payload.uniqueId,
    status: 'credited',
    raw: body && Object.keys(body).length ? body : Object.fromEntries(new URL(request.url).searchParams.entries())
  });
  if (rec && rec.duplicate) {
    // Race condition: already credited by parallel request. Return current balance without double-crediting.
    const current = await getBalance(db, payload.userId);
    return json({ ok: true, duplicate: true, user_id: payload.userId, balance: current, credited: 0, unique_id: payload.uniqueId });
  }

  return json({
    ok: true,
    credited: payload.amount,
    balance,
    user_id: payload.userId,
    unique_id: payload.uniqueId,
    message: 'Deposit credited'
  });
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  // Allow GET callback if it contains deposit payload params (some webhook setups use GET).
  const hasPayload = url.searchParams.get('unique_id') || url.searchParams.get('sum') || url.searchParams.get('amount') || url.searchParams.get('user_id');
  if (hasPayload) return handleDepositRequest(request, env, {}, 'webhook_get');
  return json({ ok: true, endpoint: '/api/deposit', mode: 'webhook', message: 'Use POST webhook from FoxCoin/main project to credit balance. GET also supported with payload params.' });
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const body = await readJson(request);
  return handleDepositRequest(request, env, body, 'webhook_post');
}