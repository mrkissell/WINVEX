function parseInitData(initData) {
  const params = new URLSearchParams(String(initData || ''));
  const hash = params.get('hash') || '';
  params.delete('hash');
  const pairs = [];
  for (const [k, v] of params.entries()) pairs.push([k, v]);
  pairs.sort((a, b) => a[0].localeCompare(b[0]));
  const dataCheckString = pairs.map(([k, v]) => `${k}=${v}`).join('\n');
  const userRaw = params.get('user');
  let user = null;
  if (userRaw) {
    try { user = JSON.parse(userRaw); } catch { user = null; }
  }
  return { hash, dataCheckString, user, authDate: Number(params.get('auth_date') || 0) };
}

async function hmacSha256(keyBytes, message) {
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return new Uint8Array(sig);
}

function hex(bytes) {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyTelegramInitData(initData, botToken, { maxAgeSeconds = 86400 } = {}) {
  if (!initData || !botToken) return { ok: false, error: 'Missing initData or BOT_TOKEN' };
  const { hash, dataCheckString, user, authDate } = parseInitData(initData);
  if (!hash || !dataCheckString) return { ok: false, error: 'Invalid initData' };
  const secretKey = await hmacSha256(new TextEncoder().encode('WebAppData'), botToken);
  const calc = hex(await hmacSha256(secretKey, dataCheckString));
  if (calc !== hash) return { ok: false, error: 'Bad initData signature' };
  if (maxAgeSeconds > 0 && authDate) {
    const age = Math.floor(Date.now() / 1000) - authDate;
    if (age > maxAgeSeconds) return { ok: false, error: 'initData expired' };
  }
  const userId = Number(user?.id);
  if (!Number.isFinite(userId) || userId <= 0) return { ok: false, error: 'No Telegram user in initData' };
  return { ok: true, userId: Math.floor(userId), user };
}

export async function resolveTrustedUserId(request, body, env) {
  const botToken = env.BOT_TOKEN || env.TELEGRAM_BOT_TOKEN || '';
  const initData = body?.initData || body?.init_data || new URL(request.url).searchParams.get('initData') || request.headers.get('x-telegram-init-data') || '';
  if (botToken) {
    const v = await verifyTelegramInitData(initData, botToken);
    if (v.ok) return { ok: true, userId: v.userId, telegramUser: v.user, trusted: true };
    // If initData is missing/invalid, fall back to explicit user_id so balance can still work
    // (less secure; set up bot/webapp correctly for full protection).
    const raw = body?.user_id ?? body?.userId ?? new URL(request.url).searchParams.get('user_id') ?? request.headers.get('x-user-id');
    const userId = Number(raw);
    if (Number.isFinite(userId) && userId > 0) return { ok: true, userId: Math.floor(userId), trusted: false, warning: v.error };
    return { ok: false, status: 401, error: v.error };
  }

  // No BOT_TOKEN configured: fallback mode.
  const raw = body?.user_id ?? body?.userId ?? new URL(request.url).searchParams.get('user_id') ?? request.headers.get('x-user-id');
  const userId = Number(raw);
  if (!Number.isFinite(userId) || userId <= 0) return { ok: false, status: 400, error: 'Missing or invalid user_id (configure BOT_TOKEN for secure mode)' };
  return { ok: true, userId: Math.floor(userId), trusted: false };
}