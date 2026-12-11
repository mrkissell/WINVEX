export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET,POST,OPTIONS',
      'access-control-allow-headers': 'Content-Type, Authorization, X-Admin-Token',
      ...extraHeaders
    }
  });
}

export async function readJson(request) {
  try { return await request.json(); } catch { return {}; }
}

export function getBearer(request) {
  const auth = request.headers.get('authorization') || '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : '';
}

export function isAdminRequest(request, env) {
  const token = env.ADMIN_API_TOKEN || '';
  if (!token) return false;
  const bearer = getBearer(request);
  const header = request.headers.get('x-admin-token') || '';
  return bearer === token || header === token;
}

export function getUserIdFromRequest({ url, body, request }) {
  const bodyId = body?.user_id ?? body?.userId ?? body?.id;
  const qId = url?.searchParams?.get('user_id') || url?.searchParams?.get('id');
  const headerId = request?.headers?.get('x-user-id');
  const raw = bodyId ?? qId ?? headerId;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.floor(n);
}

export function requireUserId({ url, body, request }) {
  const userId = getUserIdFromRequest({ url, body, request });
  if (!userId) return { error: 'Missing or invalid user_id' };
  return { userId };
}

export function normalizeAmount(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export function makeId(prefix = 'tx') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function idemKey(...parts) {
  const safe = parts
    .map((p) => String(p ?? '').trim())
    .filter(Boolean)
    .join('-')
    .replace(/[^a-zA-Z0-9:._-]+/g, '_')
    .slice(0, 96);
  return safe || makeId('idem');
}