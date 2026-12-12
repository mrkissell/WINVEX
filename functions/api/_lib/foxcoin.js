const FOXCOIN_BASE = (env) => (env.FOXCOIN_API_BASE || 'https://foxcoin-185-200-243-220.sslip.io').replace(/\/+$/, '');

export function getFoxcoinConfig(env = {}) {
  const rawKey = env.FOXCOIN_ACCESS_KEY || env.FOXCOIN_SERVICE_KEY || '';
  return {
    baseUrl: FOXCOIN_BASE(env),
    accessKey: String(rawKey).trim(),
    serviceId: String(env.FOXCOIN_SERVICE_ID || '').trim()
  };
}

export function foxcoinAuthHeaders(env = {}) {
  const { accessKey } = getFoxcoinConfig(env);
  const headers = { 'content-type': 'application/json' };
  if (accessKey) headers['Authorization'] = `Bearer ${accessKey}`;
  return headers;
}

export async function foxcoinFetch(env, path, { method = 'GET', body, query } = {}) {
  const { baseUrl, accessKey } = getFoxcoinConfig(env);
  if (!accessKey) {
    return { ok: false, status: 500, error: 'FOXCOIN_ACCESS_KEY is not configured', data: null };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const url = new URL(baseUrl + path);
    if (query && typeof query === 'object') {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
      }
    }
    const init = { method, headers: { ...foxcoinAuthHeaders(env), Accept: 'application/json' } };
    if (body !== undefined) init.body = JSON.stringify(body);
    const res = await fetch(url.toString(), { ...init, signal: controller.signal });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
    const error = data && (data.error || data.message) ? String(data.error || data.message) : null;
    return { ok: res.ok, status: res.status, data, error: res.ok ? null : error };
  } catch (e) {
    return { ok: false, status: 502, error: e?.name === 'AbortError' ? 'FoxCoin API request timed out' : e?.message || 'FoxCoin API request failed', data: null };
  } finally {
    clearTimeout(timeout);
  }
}

export async function foxcoinServiceInfo(env) { return foxcoinFetch(env, '/api/service/info'); }
export async function foxcoinServiceHistory(env, { offset = 0, limit = 50 } = {}) {
  return foxcoinFetch(env, '/api/service/history', { query: { offset, limit } });
}
export async function foxcoinServiceStat(env) { return foxcoinFetch(env, '/api/service/stat'); }
export async function foxcoinSetMaintenance(env, on) {
  return foxcoinFetch(env, '/api/service/maintenance', { method: 'POST', body: { on: !!on } });
}
export async function foxcoinSetCallback(env, callbackUrl) {
  return foxcoinFetch(env, '/api/service/callback', { method: 'POST', body: { callback_url: callbackUrl } });
}
export async function foxcoinTransfer(env, { userId, sum, idempotencyKey }) {
  return foxcoinFetch(env, '/api/service/transfer', {
    method: 'POST',
    body: { user_id: Number(userId), sum: Number(sum), idempotency_key: String(idempotencyKey) }
  });
}
export async function foxcoinUsersInfo(env, userIds) {
  const ids = (Array.isArray(userIds) ? userIds : [userIds])
    .map((n) => Number(n))
    .filter((n) => Number.isSafeInteger(n) && n > 0)
    .slice(0, 200);
  return foxcoinFetch(env, '/api/users/info', { method: 'POST', body: { user_ids: ids } });
}