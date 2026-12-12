import { json, readJson, getUserIdFromRequest, isAdminRequest } from './_lib/common.js';
import { foxcoinServiceInfo, foxcoinServiceStat, foxcoinServiceHistory, foxcoinSetCallback, foxcoinSetMaintenance, foxcoinUsersInfo } from './_lib/foxcoin.js';
import { getDb, ensureSchema, getBalance, creditBalance, recordDeposit, hasDepositUniqueId } from './_lib/store.js';
import { resolveTrustedUserId } from './_lib/telegram.js';

export async function onRequestOptions() {
  return json({ ok: true });
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const action = (url.searchParams.get('action') || 'health').toLowerCase();
  const userId = getUserIdFromRequest({ url, request });

  if (action === 'health') {
    const db = getDb(env);
    let dbOk = false;
    let dbError = null;
    try { if (db) { await ensureSchema(db); dbOk = true; } }
    catch (e) { dbError = e?.message || 'Database check failed'; }
    return json({
      ok: true,
      service: 'winvex-api',
      hasDb: !!db,
      dbOk,
      dbError,
      hasFoxcoinKey: !!(env.FOXCOIN_ACCESS_KEY || env.FOXCOIN_SERVICE_KEY),
      foxcoinBase: env.FOXCOIN_API_BASE || 'https://foxcoin-185-200-243-220.sslip.io',
      adminTokenConfigured: !!env.ADMIN_API_TOKEN,
      time: new Date().toISOString()
    });
  }

  // Public (per-user) balance read (used by mini app)
  if (action === 'balance') {
    const auth = await resolveTrustedUserId(request, {}, env);
    if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status || 401);
    const db = getDb(env);
    if (!db) return json({ ok: false, error: 'DB is not configured (bind D1 as DB)' }, 500);
    const balance = await getBalance(db, auth.userId);
    return json({ ok: true, user_id: auth.userId, balance });
  }

  // User-authenticated: sync only own deposits from FoxCoin history.
  if (action === 'sync_my_deposits') {
    const auth = await resolveTrustedUserId(request, {}, env);
    if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status || 401);
    const db = getDb(env);
    if (!db) return json({ ok: false, error: 'DB is not configured (bind D1 as DB)' }, 500);
    await ensureSchema(db);

    const limit = Math.min(200, Math.max(1, Math.floor(Number(url.searchParams.get('limit') || 100))));
    const maxPages = Math.min(10, Math.max(1, Math.floor(Number(url.searchParams.get('pages') || 3))));
    let offset = Math.max(0, Math.floor(Number(url.searchParams.get('offset') || 0)));
    let creditedCount = 0;
    let creditedSum = 0;
    let duplicates = 0;
    let scanned = 0;

    for (let page = 0; page < maxPages; page++) {
      const r = await foxcoinServiceHistory(env, { offset, limit });
      if (!r.ok) {
        const msg = r.data?.error || r.data?.message || r.error || 'FoxCoin history request failed';
        return json({ ok: false, error: `FoxCoin history error (${r.status}): ${msg}`, foxcoin_status: r.status, foxcoin: r.data }, 502);
      }
      const items = Array.isArray(r?.data?.data) ? r.data.data : [];
      scanned += items.length;
      for (const item of items) {
        const side = String(item?.side || '').toLowerCase();
        const uid = Number(item?.user_id);
        const amount = Number(item?.sum);
        const uniqueId = item?.unique_id ? String(item.unique_id) : null;
        if (side !== 'to_service' || uid !== auth.userId || !Number.isFinite(amount) || amount <= 0 || !uniqueId) continue;
        if (env.FOXCOIN_SERVICE_ID && String(item?.service_id) !== String(env.FOXCOIN_SERVICE_ID)) continue;
        const exists = await hasDepositUniqueId(db, uniqueId);
        if (exists) { duplicates++; continue; }
        await creditBalance(db, uid, amount, { kind: 'deposit', game: 'deposit', unique_id: uniqueId, source: 'foxcoin_history_sync_user' });
        await recordDeposit(db, { userId: uid, amount, uniqueId, status: 'credited', raw: item });
        creditedCount++;
        creditedSum += amount;
      }
      if (items.length < limit) break;
      const nextOffset = Number(r?.data?.next_offset);
      offset = Number.isInteger(nextOffset) && nextOffset > offset ? nextOffset : offset + items.length;
    }

    const balance = await getBalance(db, auth.userId);
    return json({ ok: true, user_id: auth.userId, balance, synced: { creditedCount, creditedSum, duplicates, scanned } });
  }

  // Admin-only diagnostics/actions
  if (!isAdminRequest(request, env)) {
    return json({ ok: false, error: 'Unauthorized admin action' }, 401);
  }

  try {
    if (action === 'service_info') {
      const r = await foxcoinServiceInfo(env);
      return json({ ok: r.ok, foxcoin: r.data, status: r.status, error: r.error || null }, r.ok ? 200 : 502);
    }
    if (action === 'service_stat') {
      const r = await foxcoinServiceStat(env);
      return json({ ok: r.ok, foxcoin: r.data, status: r.status, error: r.error || null }, r.ok ? 200 : 502);
    }
    if (action === 'service_history') {
      const offset = Math.max(0, Math.floor(Number(url.searchParams.get('offset') || 0)));
      const limit = Math.min(200, Math.max(1, Math.floor(Number(url.searchParams.get('limit') || 50))));
      const r = await foxcoinServiceHistory(env, { offset, limit });
      return json({ ok: r.ok, foxcoin: r.data, status: r.status, error: r.error || null }, r.ok ? 200 : 502);
    }
    if (action === 'users_info') {
      const ids = (url.searchParams.get('user_ids') || '').split(',').map((s) => s.trim()).filter(Boolean);
      const requestedIds = ids.length ? ids : (userId ? [userId] : []);
      if (!requestedIds.length) return json({ ok: false, error: 'At least one user_id is required' }, 400);
      const r = await foxcoinUsersInfo(env, requestedIds);
      return json({ ok: r.ok, foxcoin: r.data, status: r.status, error: r.error || null }, r.ok ? 200 : 502);
    }
    if (action === 'sync_deposits') {
      const db = getDb(env);
      if (!db) return json({ ok: false, error: 'DB is not configured (bind D1 as DB)' }, 500);
      await ensureSchema(db);

      const offset = Math.max(0, Math.floor(Number(url.searchParams.get('offset') || 0)));
      const limit = Math.min(200, Math.max(1, Math.floor(Number(url.searchParams.get('limit') || 100))));
      const r = await foxcoinServiceHistory(env, { offset, limit });
      if (!r.ok) return json({ ok: false, error: r.error || r.data?.error || 'FoxCoin history request failed', foxcoin: r.data, status: r.status }, 502);

      const items = Array.isArray(r?.data?.data) ? r.data.data : [];
      let creditedCount = 0;
      let creditedSum = 0;
      let duplicates = 0;
      let skipped = 0;
      const details = [];

      for (const item of items) {
        const side = String(item?.side || '').toLowerCase();
        const uid = Number(item?.user_id);
        const amount = Number(item?.sum);
        const uniqueId = item?.unique_id ? String(item.unique_id) : null;
        if (side !== 'to_service' || !Number.isFinite(uid) || uid <= 0 || !Number.isFinite(amount) || amount <= 0 || !uniqueId
          || (env.FOXCOIN_SERVICE_ID && String(item?.service_id) !== String(env.FOXCOIN_SERVICE_ID))) {
          skipped++;
          continue;
        }
        const exists = await hasDepositUniqueId(db, uniqueId);
        if (exists) { duplicates++; continue; }
        const balance = await creditBalance(db, uid, amount, { kind: 'deposit', game: 'deposit', unique_id: uniqueId, source: 'foxcoin_history_sync' });
        await recordDeposit(db, { userId: uid, amount, uniqueId, status: 'credited', raw: item });
        creditedCount++;
        creditedSum += amount;
        details.push({ user_id: uid, amount, unique_id: uniqueId, balance });
      }

      return json({
        ok: true,
        synced: { creditedCount, creditedSum, duplicates, skipped, scanned: items.length, offset, limit },
        next_offset: r?.data?.next_offset ?? null,
        items: details.slice(0, 50)
      });
    }
    return json({ ok: false, error: 'Unknown action' }, 400);
  } catch (e) {
    return json({ ok: false, error: e?.message || 'Internal error' }, 500);
  }
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const body = await readJson(request);
  const action = (url.searchParams.get('action') || body.action || '').toLowerCase();

  if (!isAdminRequest(request, env)) {
    return json({ ok: false, error: 'Unauthorized admin action' }, 401);
  }

  try {
    if (action === 'set_callback') {
      const callbackUrl = String(body.callback_url || body.url || new URL('/api/deposit', request.url).toString()).trim();
      let parsedCallbackUrl;
      try { parsedCallbackUrl = new URL(callbackUrl); } catch { return json({ ok: false, error: 'callback_url must be a valid URL' }, 400); }
      if (parsedCallbackUrl.protocol !== 'https:' && env.ENVIRONMENT !== 'development') {
        return json({ ok: false, error: 'callback_url must use HTTPS' }, 400);
      }
      const r = await foxcoinSetCallback(env, callbackUrl);
      return json({ ok: r.ok, foxcoin: r.data, status: r.status, error: r.error || null }, r.ok ? 200 : 502);
    }
    if (action === 'maintenance') {
      const r = await foxcoinSetMaintenance(env, !!body.on);
      return json({ ok: r.ok, foxcoin: r.data, status: r.status, error: r.error || null }, r.ok ? 200 : 502);
    }
    return json({ ok: false, error: 'Unknown action' }, 400);
  } catch (e) {
    return json({ ok: false, error: e?.message || 'Internal error' }, 500);
  }
}