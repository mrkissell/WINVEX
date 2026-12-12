import { makeId } from './common.js';

export function getDb(env) {
  const db = env.DB || env.WINVEX_DB || null;
  return db;
}

const schemaStatements = [
  `CREATE TABLE IF NOT EXISTS balances (
    user_id TEXT PRIMARY KEY,
    balance REAL NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS deposits (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    amount REAL NOT NULL,
    unique_id TEXT,
    status TEXT NOT NULL DEFAULT 'credited',
    raw_json TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(unique_id)
  )`,
  `CREATE TABLE IF NOT EXISTS withdrawals (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    amount REAL NOT NULL,
    status TEXT NOT NULL,
    idempotency_key TEXT,
    foxcoin_unique_id TEXT,
    details TEXT,
    error_text TEXT,
    raw_json TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(idempotency_key)
  )`,
  `CREATE TABLE IF NOT EXISTS game_ledger (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    game TEXT,
    amount REAL NOT NULL,
    balance_after REAL,
    meta_json TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS bets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    game TEXT,
    amount REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    win_amount REAL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    settled_at TEXT
  )`,
  'CREATE INDEX IF NOT EXISTS idx_game_ledger_user_created ON game_ledger(user_id, created_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_deposits_user_created ON deposits(user_id, created_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_withdrawals_user_created ON withdrawals(user_id, created_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_bets_user_created ON bets(user_id, created_at DESC)'
];

export async function ensureSchema(db) {
  if (!db) return;
  await db.batch(schemaStatements.map((statement) => db.prepare(statement)));
}

export async function getBalance(db, userId) {
  const id = String(userId);
  await ensureSchema(db);
  const row = await db.prepare('SELECT balance FROM balances WHERE user_id = ?').bind(id).first();
  if (!row) {
    await db.prepare('INSERT INTO balances (user_id, balance) VALUES (?, 0)').bind(id).run();
    return 0;
  }
  return Number(row.balance || 0);
}

export async function setBalance(db, userId, balance) {
  const id = String(userId);
  const val = Math.max(0, Number(balance) || 0);
  await ensureSchema(db);
  await db.prepare(`
    INSERT INTO balances (user_id, balance, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(user_id) DO UPDATE SET balance = excluded.balance, updated_at = CURRENT_TIMESTAMP
  `).bind(id, val).run();
  return val;
}

export async function creditBalance(db, userId, amount, meta = {}) {
  const id = String(userId);
  const amt = Number(amount) || 0;
  if (amt <= 0) throw new Error('Invalid credit amount');
  await ensureSchema(db);
  const current = await getBalance(db, id);
  const next = Math.round((current + amt) * 100) / 100;
  await setBalance(db, id, next);
  await db.prepare('INSERT INTO game_ledger (id, user_id, kind, game, amount, balance_after, meta_json) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(makeId('led'), id, meta.kind || 'credit', meta.game || null, amt, next, JSON.stringify(meta || {})).run();
  return next;
}

export async function debitBalance(db, userId, amount, meta = {}) {
  const id = String(userId);
  const amt = Number(amount) || 0;
  if (amt <= 0) throw new Error('Invalid debit amount');
  await ensureSchema(db);
  const current = await getBalance(db, id);
  if (current < amt) {
    const err = new Error('Insufficient balance');
    err.code = 'INSUFFICIENT_BALANCE';
    err.balance = current;
    throw err;
  }
  const next = Math.round((current - amt) * 100) / 100;
  await setBalance(db, id, next);
  await db.prepare('INSERT INTO game_ledger (id, user_id, kind, game, amount, balance_after, meta_json) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(makeId('led'), id, meta.kind || 'debit', meta.game || null, amt, next, JSON.stringify(meta || {})).run();
  return next;
}

export async function hasDepositUniqueId(db, uniqueId) {
  if (!db || !uniqueId) return false;
  await ensureSchema(db);
  const row = await db.prepare('SELECT id FROM deposits WHERE unique_id = ?').bind(String(uniqueId)).first();
  return !!row;
}

export async function recordDeposit(db, { userId, amount, uniqueId = null, status = 'credited', raw = null }) {
  await ensureSchema(db);
  const id = makeId('dep');
  try {
    await db.prepare('INSERT INTO deposits (id, user_id, amount, unique_id, status, raw_json) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(id, String(userId), Number(amount) || 0, uniqueId ? String(uniqueId) : null, String(status), raw ? JSON.stringify(raw) : null)
      .run();
    return { id, inserted: true };
  } catch (e) {
    const msg = String((e && e.message) || e || '');
    if (uniqueId && /UNIQUE|constraint/i.test(msg)) {
      return { id: null, inserted: false, duplicate: true };
    }
    throw e;
  }
}

export async function recordWithdrawal(db, { userId, amount, status, idempotencyKey = null, foxcoinUniqueId = null, details = '', errorText = '', raw = null }) {
  await ensureSchema(db);
  const id = makeId('wd');
  await db.prepare(`INSERT INTO withdrawals (id, user_id, amount, status, idempotency_key, foxcoin_unique_id, details, error_text, raw_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(idempotency_key) DO UPDATE SET
      status = excluded.status,
      foxcoin_unique_id = excluded.foxcoin_unique_id,
      details = excluded.details,
      error_text = excluded.error_text,
      raw_json = excluded.raw_json`)
    .bind(id, String(userId), Number(amount) || 0, String(status), idempotencyKey, foxcoinUniqueId, details || '', errorText || '', raw ? JSON.stringify(raw) : null)
    .run();
  return id;
}

export async function getWithdrawalByIdempotency(db, idempotencyKey) {
  if (!db || !idempotencyKey) return null;
  await ensureSchema(db);
  return db.prepare('SELECT * FROM withdrawals WHERE idempotency_key = ? LIMIT 1')
    .bind(String(idempotencyKey))
    .first();
}

export async function recordBet(db, { userId, game, amount, status = 'open', meta = null }) {
  await ensureSchema(db);
  const id = makeId('bet');
  await db.prepare(`INSERT INTO bets (id, user_id, game, amount, status, win_amount, settled_at) VALUES (?, ?, ?, ?, ?, NULL, NULL)`)
    .bind(id, String(userId), game || null, Number(amount) || 0, String(status)).run();
  return id;
}

export async function settleBetWin(db, { userId, game, amount, meta = null }) {
  await ensureSchema(db);
  const row = await db.prepare(`
    SELECT id FROM bets
    WHERE user_id = ? AND status = 'open' AND (? IS NULL OR game = ?)
    ORDER BY created_at DESC LIMIT 1
  `).bind(String(userId), game || null, game || null).first();
  if (!row?.id) return null;
  await db.prepare(`UPDATE bets SET status = 'won', win_amount = ?, settled_at = CURRENT_TIMESTAMP WHERE id = ?`)
    .bind(Number(amount) || 0, row.id).run();
  return row.id;
}