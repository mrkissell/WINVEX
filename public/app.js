/**
 * WINVEX Mini Casino (Telegram Mini App)
 * Screens: home, games, mines, crash, profile, admin
 * Features: server-backed FC balance, Mines, Crash, history, admin panel.
 */
(() => {
  'use strict';

  const CONFIG = {
    APP_NAME: 'WINVEX',
    CURRENCY: 'FC',
    // Same-origin API by default (Cloudflare Pages Functions in /functions/api).
    // Set to full URL only if API is hosted on another domain.
    API_BASE_URL: '',
    USE_API: true,
    ENDPOINTS: {
      balance: '/api/balance',
      bet: '/api/bet',
      win: '/api/win',
      deposit: '/api/deposit',
      withdraw: '/api/withdraw',
      foxcoin: '/api/foxcoin'
    },
    AUTH_HEADER_NAME: '',
    AUTH_HEADER_VALUE: '',
    STORAGE_PREFIX: 'winvex_',
    ADMIN_DEFAULT_PIN: '2505',
    MIN_MINES: 4,
    MAX_MINES: 20,

    // Deposit redirect (main project / FoxCoin service)
    DEPOSIT_URL: 'https://t.me/foxcoingame_bot/app?startapp=service_64a9c1b9030d',

    // Admin access: ONLY these Telegram user IDs/usernames can see/use admin panel.
    // Add your Telegram numeric ID here, e.g. [123456789]
    ADMIN_IDS: [8716738710],
    // Optional: usernames without @, e.g. ['your_username']
    ADMIN_USERNAMES: [],
    MIN_BET: 0.01
  };

  const state = {
    balance: 0,
    balanceLoading: false,
    currentScreen: 'home',
    user: { id: 'local', name: 'Игрок', username: '', firstName: '', photo: '' },
    mines: {
      active: false,
      bet: 10,
      minesCount: 4,
      grid: [],
      revealed: new Set(),
      safeRevealed: 0,
      multiplier: 1
    },
    crash: {
      phase: 'idle', // idle | running | crashed | cashed
      bet: 10,
      multiplier: 1,
      crashPoint: 0,
      startedAt: 0,
      elapsedMs: 0,
      rafId: null,
      autoCashout: null,
      history: []
    },
    withdrawIdempotencyKey: null,
    history: [],
    admin: {
      unlocked: false,
      rigEnabled: false,
      rigMinesMode: 'random', // random | safe | bomb
      rigCrashMode: 'random'  // random | low | high
    }
  };

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
  const toNumber = (v, fb = 0) => { const n = Number(v); return Number.isFinite(n) ? n : fb; };
  const normalizeBet = (value) => {
    const amount = Number(value);
    return Number.isFinite(amount) ? Math.round(amount * 100) / 100 : 0;
  };
  function setBetInput(selector, amount, sync) {
    const input = $(selector);
    if (!input) return;
    input.value = String(normalizeBet(amount));
    sync();
  }
  function adjustBetInput(selector, multiplier, sync) {
    const input = $(selector);
    if (!input) return;
    const current = normalizeBet(input.value) || 10;
    setBetInput(selector, Math.max(CONFIG.MIN_BET, current * multiplier), sync);
  }
  function setMaxBetInput(selector, sync) {
    const amount = normalizeBet(state.balance);
    if (amount < CONFIG.MIN_BET) {
      toast('Недостаточно FC на балансе', 'error');
      return;
    }
    setBetInput(selector, amount, sync);
  }
  const fmtMoney = (n) => toNumber(n, 0).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtMult = (n) => `${toNumber(n, 1).toFixed(2)}x`;
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const nowTime = () => new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function storageKey(key) {
    const userPart = state.user && state.user.id ? String(state.user.id) : 'local';
    return `${CONFIG.STORAGE_PREFIX}${userPart}_${key}`;
  }
  function lsGet(key, fallback = null) {
    try { const raw = localStorage.getItem(storageKey(key)); return raw == null ? fallback : JSON.parse(raw); }
    catch { return fallback; }
  }
  function lsSet(key, value) {
    try { localStorage.setItem(storageKey(key), JSON.stringify(value)); } catch {}
  }
  function appLsGet(key, fallback = null) {
    try { const raw = localStorage.getItem(CONFIG.STORAGE_PREFIX + key); return raw == null ? fallback : JSON.parse(raw); }
    catch { return fallback; }
  }
  function appLsSet(key, value) {
    try { localStorage.setItem(CONFIG.STORAGE_PREFIX + key, JSON.stringify(value)); } catch {}
  }

  function vibrate(style = 'light') {
    try {
      const tg = window.Telegram && window.Telegram.WebApp;
      if (tg && tg.HapticFeedback) {
        if (['light','medium','heavy','rigid','soft'].includes(style)) tg.HapticFeedback.impactOccurred(style);
        else if (['success','warning','error'].includes(style)) tg.HapticFeedback.notificationOccurred(style);
        return;
      }
      if (navigator.vibrate) {
        const map = { light: 10, medium: 20, heavy: 35, success: [10,30,10], error: [30,40,30], warning: [15,20,15] };
        navigator.vibrate(map[style] || 10);
      }
    } catch {}
  }

  function toast(message, type = 'info', timeout = 2800) {
    const wrap = $('#toastWrap');
    if (!wrap) return;
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    wrap.appendChild(el);
    setTimeout(() => el.remove(), timeout);
  }

  function openModal({ kicker = 'WINVEX', title = '', body = '', actions = [] }) {
    $('#modalKicker').textContent = kicker;
    $('#modalTitle').textContent = title;
    const bodyEl = $('#modalBody');
    const actionsEl = $('#modalActions');
    bodyEl.innerHTML = '';
    actionsEl.innerHTML = '';
    if (typeof body === 'string') bodyEl.innerHTML = body;
    else if (body instanceof Node) bodyEl.appendChild(body);
    actions.forEach((action) => {
      const btn = document.createElement('button');
      btn.className = action.className || 'btn-secondary';
      btn.textContent = action.label;
      btn.type = 'button';
      btn.addEventListener('click', async () => {
        if (action.onClick) await action.onClick();
        if (action.closeOnClick !== false) closeModal();
      });
      actionsEl.appendChild(btn);
    });
    $('#modal').classList.add('show');
    $('#modal').setAttribute('aria-hidden', 'false');
  }
  function closeModal() {
    $('#modal').classList.remove('show');
    $('#modal').setAttribute('aria-hidden', 'true');
  }
  // =========================================================
  // TELEGRAM / USER
  // =========================================================
  function initTelegram() {
    const tg = window.Telegram && window.Telegram.WebApp;
    if (!tg) return;
    try {
      tg.ready();
      tg.expand();
      const can = (ver) => (typeof tg.isVersionAtLeast === 'function' ? tg.isVersionAtLeast(ver) : false);
      if (tg.setHeaderColor && can('6.1')) tg.setHeaderColor('#070707');
      if (tg.setBackgroundColor && can('6.1')) tg.setBackgroundColor('#070707');
    } catch {}
    const u = tg.initDataUnsafe && tg.initDataUnsafe.user;
    if (u) {
      state.user.id = u.id || 'local';
      state.user.firstName = u.first_name || '';
      state.user.username = u.username || '';
      state.user.name = [u.first_name, u.last_name].filter(Boolean).join(' ') || (u.username ? `@${u.username}` : 'Игрок');
      state.user.photo = u.photo_url || '';
    }
  }
  function getUserInitial() {
    const base = state.user.firstName || state.user.name || 'U';
    return (base.trim().charAt(0) || 'U').toUpperCase();
  }

  function isAdminUser() {
    const ids = Array.isArray(CONFIG.ADMIN_IDS) ? CONFIG.ADMIN_IDS.map(String) : [];
    const usernames = Array.isArray(CONFIG.ADMIN_USERNAMES) ? CONFIG.ADMIN_USERNAMES.map((u) => String(u).toLowerCase().replace(/^@/, '')) : [];
    const uid = String(state.user.id ?? '');
    const uname = String(state.user.username ?? '').toLowerCase().replace(/^@/, '');
    return (uid && ids.includes(uid)) || (uname && usernames.includes(uname));
  }

  // =========================================================
  // API / BALANCE
  // =========================================================
    function hasRemoteApi() {
    if (typeof CONFIG.API_BASE_URL === 'string' && CONFIG.API_BASE_URL.trim().length > 0) return true;
    return CONFIG.USE_API === true;
  }
  function buildApiUrl(path) {
    const base = (CONFIG.API_BASE_URL || '').replace(/\/+$/, '');
    const p = path.startsWith('/') ? path : `/${path}`;
    return base ? `${base}${p}` : p;
  }
  async function apiRequest(path, { method = 'GET', body = null, timeoutMs = 10000 } = {}) {
    let url = buildApiUrl(path);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const headers = { 'Accept': 'application/json' };
    if (body != null) headers['Content-Type'] = 'application/json';
    if (CONFIG.AUTH_HEADER_NAME && CONFIG.AUTH_HEADER_VALUE) headers[CONFIG.AUTH_HEADER_NAME] = CONFIG.AUTH_HEADER_VALUE;
    const tg = window.Telegram && window.Telegram.WebApp;
    const initData = (tg && tg.initData) ? String(tg.initData) : '';
    if (initData) headers['X-Telegram-Init-Data'] = initData;

    // Ensure user_id is always available (GET query / POST body) for fallback mode when BOT_TOKEN is not configured.
    try {
      const full = new URL(url, window.location.origin);
      if (state.user && state.user.id && !full.searchParams.get('user_id')) full.searchParams.set('user_id', String(state.user.id));
      if (initData && !full.searchParams.get('initData')) full.searchParams.set('initData', initData);
      url = (url.startsWith('http://') || url.startsWith('https://')) ? full.toString() : (full.pathname + full.search);
    } catch {}

    const requestBody = body ? { ...body } : null;
    if (requestBody) {
      if (requestBody.user_id == null && state.user && state.user.id) requestBody.user_id = state.user.id;
      if (initData && !requestBody.initData) requestBody.initData = initData;
    }
    try {
      const res = await fetch(url, { method, headers, body: requestBody ? JSON.stringify(requestBody) : undefined, signal: controller.signal });
      const text = await res.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
      if (!res.ok) throw new Error((data && (data.error || data.message)) || `HTTP ${res.status}`);
      return data;
    } finally { clearTimeout(timer); }
  }

  function getLocalBalance() {
    const v = lsGet('balance', null);
    // No API mode: do not auto-grant balance to avoid fake "self top-up".
    // Balance stays 0 until real backend is connected.
    if (v == null) { lsSet('balance', 0); return 0; }
    return Math.max(0, toNumber(v, 0));
  }
  function setLocalBalance(value) {
    const v = Math.max(0, toNumber(value, 0));
    lsSet('balance', v);
    return v;
  }

  async function loadBalance({ silent = false } = {}) {
    state.balanceLoading = true;
    renderBalance();
    if (!hasRemoteApi()) {
      state.balance = 0;
      state.balanceLoading = false;
      renderBalance();
      return state.balance;
    }
    try {
      const tg = window.Telegram && window.Telegram.WebApp;
      const query = new URLSearchParams();
      if (state.user.id) query.set('user_id', String(state.user.id));
      if (tg && tg.initData) query.set('initData', tg.initData);
      const path = CONFIG.ENDPOINTS.balance + (query.toString() ? `?${query.toString()}` : '');
      const data = await apiRequest(path, { method: 'GET' });
      const balance = toNumber(data && (data.balance ?? data.data?.balance ?? data.result?.balance), NaN);
      if (!Number.isFinite(balance)) throw new Error('Некорректный ответ баланса');
      state.balance = Math.max(0, balance);
      lsSet('balance_cache', state.balance);
      if (!silent) toast('Баланс обновлен', 'success');
    } catch (err) {
      const cached = lsGet('balance_cache', null);
      const msg = String((err && err.message) || err || '');
      if (cached != null) {
        state.balance = Math.max(0, toNumber(cached, 0));
        if (!silent) toast('Не удалось обновить баланс: ' + msg, 'warn', 4500);
      } else {
        state.balance = 0;
        if (!silent) {
          if (/BOT_TOKEN/i.test(msg)) toast('Сервер не настроен: добавьте BOT_TOKEN в Cloudflare Secrets.', 'error', 5000);
          else if (/DB is not configured|D1/i.test(msg)) toast('Сервер не настроен: привяжите D1 базу (binding DB) в Cloudflare.', 'error', 5000);
          else if (/HTTP 404/i.test(msg)) toast('API не найден (404). Проверьте деплой Cloudflare Pages + папку functions/.', 'error', 6000);
          else toast('Ошибка баланса: ' + msg, 'error', 5000);
        }
      }
      console.warn('[WINVEX] balance load failed:', err);
    } finally {
      state.balanceLoading = false;
      renderBalance();
    }
    return state.balance;
  }

  async function changeBalance(delta, reason = 'adjust', meta = {}) {
    const amount = Math.abs(toNumber(delta, 0));
    if (!amount) return { ok: true, balance: state.balance };
    if (!hasRemoteApi()) {
      // Prevent fake balance from client-side localStorage when API is not connected.
      return { ok: false, error: 'API не подключен. Баланс управляется только основным проектом.' };
    }
    try {
      const isDebit = delta < 0;
      const endpoint = isDebit ? CONFIG.ENDPOINTS.bet : CONFIG.ENDPOINTS.win;
      const data = await apiRequest(endpoint, {
        method: 'POST',
        body: { amount, currency: CONFIG.CURRENCY, game: meta.game || 'casino', reason, meta, user_id: state.user.id }
      });
      const balance = toNumber(data && (data.balance ?? data.data?.balance ?? data.result?.balance), NaN);
      if (Number.isFinite(balance)) {
        state.balance = Math.max(0, balance);
        lsSet('balance_cache', state.balance);
      } else {
        state.balance = Math.max(0, state.balance + toNumber(delta, 0));
      }
      renderBalance();
      return { ok: true, balance: state.balance, data };
    } catch (err) {
      console.warn('[WINVEX] balance change failed:', err);
      return { ok: false, error: err.message || 'Ошибка запроса к серверу' };
    }
  }

  function getDepositUrl() {
    return CONFIG.DEPOSIT_URL || 'https://t.me/foxcoingame_bot/app?startapp=service_64a9c1b9030d';
  }

  function openDepositLink() {
    const url = getDepositUrl();
    const tg = window.Telegram && window.Telegram.WebApp;
    if (tg && tg.openTelegramLink) tg.openTelegramLink(url);
    else if (tg && tg.openLink) tg.openLink(url);
    else window.open(url, '_blank');
  }

  let depositRefreshTimer = null;
  function scheduleBalanceRefreshAfterDeposit() {
    if (depositRefreshTimer) clearInterval(depositRefreshTimer);
    let tries = 0;
    depositRefreshTimer = setInterval(async () => {
      tries += 1;
      try {
        // Sync from FoxCoin history first (works even if webhook wasn't configured),
        // then reload balance from our DB.
        await syncMyDeposits({ silent: true });
        await loadBalance({ silent: true });
      } catch {}
      if (tries >= 12) { clearInterval(depositRefreshTimer); depositRefreshTimer = null; }
    }, 5000);
  }

  async function syncMyDeposits({ silent = true } = {}) {
    if (!hasRemoteApi()) return { ok: false, skipped: true, error: 'API not configured' };
    try {
      const data = await apiRequest('/api/foxcoin?action=sync_my_deposits&limit=100&pages=3', { method: 'GET', timeoutMs: 15000 });
      if (data && typeof data.balance === 'number') {
        state.balance = Math.max(0, toNumber(data.balance, state.balance));
        lsSet('balance_cache', state.balance);
        renderBalance();
        renderAdminStats();
      }
      return { ok: true, data };
    } catch (e) {
      if (!silent) console.warn('[WINVEX] deposit sync failed:', e);
      // Keep a small hint for admins/debugging
      try { lsSet('last_sync_error', String((e && e.message) || e || 'sync failed')); } catch {}
      return { ok: false, error: e?.message || 'sync failed' };
    }
  }

  async function requestDeposit(amount) {
    // Deposit is handled by FoxCoin/main project. Our server credits balance via webhook.
    openDepositLink();
    scheduleBalanceRefreshAfterDeposit();
    // Fallback: if webhook is not configured, pull own history and credit missing deposits.
    setTimeout(() => { syncMyDeposits({ silent: true }); }, 4000);
    setTimeout(() => { syncMyDeposits({ silent: true }); }, 12000);
    return { ok: true, redirect: true, message: 'Открываю пополнение. После оплаты баланс обновится автоматически.' };
  }
  async function requestWithdraw(amount, details) {
    if (!hasRemoteApi()) {
      return { ok: false, error: 'Вывод недоступен: подключите API основного проекта (списание должно выполняться на сервере).' };
    }
    if (!state.withdrawIdempotencyKey) state.withdrawIdempotencyKey = `wd_${uid()}`;
    const data = await apiRequest(CONFIG.ENDPOINTS.withdraw, {
      method: 'POST',
      body: {
        amount,
        currency: CONFIG.CURRENCY,
        details,
        user_id: state.user.id,
        idempotency_key: state.withdrawIdempotencyKey
      }
    });
    if (data && typeof data.balance === 'number') {
      state.balance = Math.max(0, toNumber(data.balance, state.balance));
      lsSet('balance_cache', state.balance);
      renderBalance();
      renderAdminStats();
    }
    return { ok: true, data, message: (data && (data.message || data.status)) || 'Заявка на вывод отправлена.' };
  }

  function renderBalance() {
    const val = fmtMoney(state.balance);
    const a = $('#balanceValue');
    const b = $('#profileBalance');
    if (a) a.textContent = val;
    if (b) b.textContent = val;
    const refreshBtn = $('#refreshBalanceBtn');
    if (refreshBtn) refreshBtn.classList.toggle('spinning', state.balanceLoading);
    const adminBal = $('#adminBalanceStat');
    if (adminBal) adminBal.textContent = `${fmtMoney(state.balance)} FC`;
  }
  // =========================================================
  // NAV / SCREENS
  // =========================================================
  function showScreen(name) {
    let screenName = ['home', 'games', 'mines', 'crash', 'profile', 'admin'].includes(name) ? name : 'home';
    if (screenName === 'admin' && !isAdminUser()) {
      toast('Админ-панель недоступна', 'error');
      screenName = 'home';
    }
    state.currentScreen = screenName;
    $$('.screen').forEach((s) => s.classList.toggle('active', s.id === `screen-${screenName}`));
    $$('.nav-btn[data-nav]').forEach((btn) => btn.classList.toggle('active', btn.dataset.nav === screenName));
    try {
      const newHash = `#${screenName}`;
      if (location.hash !== newHash) history.replaceState(null, '', newHash);
    } catch {}
    if (screenName === 'profile') renderProfile();
    if (screenName === 'admin') renderAdmin();
    if (screenName === 'mines') syncMinesUI();
    if (screenName === 'crash') { syncCrashUI(); drawCrashFrame(state.crash.elapsedMs || 0, state.crash.multiplier || 1, state.crash.phase || 'idle', state.crash.crashPoint || null); }
  }
  function handleHashRoute() {
    const hash = (location.hash || '').replace('#', '').trim().toLowerCase();
    if (['home','games','mines','crash','profile','admin'].includes(hash)) showScreen(hash);
  }

  // =========================================================
  // HISTORY
  // =========================================================
  function loadHistory() {
    const list = lsGet('history', []);
    state.history = Array.isArray(list) ? list : [];
  }
  function saveHistory() { lsSet('history', state.history.slice(0, 50)); }
  function addHistoryItem(item) {
    state.history.unshift({ id: uid(), time: nowTime(), ...item });
    state.history = state.history.slice(0, 50);
    saveHistory();
    renderHistory();
    renderAdminStats();
  }
  function clearHistory() {
    state.history = [];
    saveHistory();
    renderHistory();
    renderAdminStats();
  }
  function renderHistory() {
    const list = $('#historyList');
    if (!list) return;
    list.innerHTML = '';
    if (!state.history.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'Пока нет игр. Сыграйте в Mines или Crash.';
      list.appendChild(empty);
      return;
    }
    for (const item of state.history) {
      const row = document.createElement('div');
      row.className = 'history-item';
      const left = document.createElement('div');
      left.className = 'history-item-left';
      const icon = document.createElement('div');
      icon.className = 'history-game-icon';
      icon.innerHTML = item.game === 'crash'
        ? '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7 17c3-1 5.5-2.5 7.8-4.8C17 9.9 18.5 7.4 20 4c-3.4 1.5-5.9 3-8.2 5.2C9.5 11.5 8 14 7 17Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>'
        : '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="4" y="4" width="7" height="7" rx="2" stroke="currentColor" stroke-width="1.6"/><rect x="13" y="4" width="7" height="7" rx="2" stroke="currentColor" stroke-width="1.6"/><rect x="4" y="13" width="7" height="7" rx="2" stroke="currentColor" stroke-width="1.6"/><rect x="13" y="13" width="7" height="7" rx="2" stroke="currentColor" stroke-width="1.6"/></svg>';
      const meta = document.createElement('div');
      meta.className = 'history-meta';
      const title = document.createElement('div');
      title.className = 'history-title';
      title.textContent = item.title || (item.game === 'crash' ? 'Crash' : 'Mines');
      const sub = document.createElement('div');
      sub.className = 'history-sub';
      sub.textContent = item.subtitle || '';
      meta.append(title, sub);
      left.append(icon, meta);
      const right = document.createElement('div');
      right.className = 'history-item-right';
      const amount = document.createElement('div');
      const amt = toNumber(item.amount, 0);
      amount.className = `history-amount ${amt > 0 ? 'win' : amt < 0 ? 'lose' : 'neutral'}`;
      amount.textContent = `${amt > 0 ? '+' : ''}${fmtMoney(amt)} FC`;
      const time = document.createElement('div');
      time.className = 'history-time';
      time.textContent = item.time || '';
      right.append(amount, time);
      row.append(left, right);
      list.appendChild(row);
    }
  }
  // =========================================================
  // MINES
  // =========================================================
  function minesMultiplier(minesCount, safeRevealed) {
    const total = 25;
    const mines = clamp(toNumber(minesCount, 4), CONFIG.MIN_MINES, CONFIG.MAX_MINES);
    const k = clamp(toNumber(safeRevealed, 0), 0, total - mines);
    if (k === 0) return 1;
    let probability = 1;
    for (let i = 0; i < k; i++) {
      const safeCells = (total - mines - i);
      const totalCells = (total - i);
      probability *= safeCells / totalCells;
    }
    if (probability <= 0) return 1;
    const houseEdge = 0.03;
    return Math.max(1, (1 / probability) * (1 - houseEdge));
  }
  function minesNextMultiplier() {
    const s = state.mines;
    return minesMultiplier(s.minesCount, s.safeRevealed + 1);
  }
  function buildMinesGrid(minesCount) {
    const total = 25;
    const mines = clamp(toNumber(minesCount, 4), CONFIG.MIN_MINES, CONFIG.MAX_MINES);
    const arr = Array(total).fill('safe');
    let placed = 0;
    while (placed < mines) {
      const idx = Math.floor(Math.random() * total);
      if (arr[idx] === 'mine') continue;
      arr[idx] = 'mine';
      placed++;
    }
    return arr;
  }
  function renderMinesGrid() {
    const grid = $('#minesGrid');
    if (!grid) return;
    grid.innerHTML = '';
    for (let i = 0; i < 25; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mine-tile';
      btn.dataset.index = String(i);
      btn.setAttribute('aria-label', `Клетка ${i + 1}`);
      btn.innerHTML = '<span class="tile-inner"><span class="tile-dot"></span></span>';
      btn.addEventListener('click', () => onMineTileClick(i));
      grid.appendChild(btn);
    }
  }
  function resetMinesRoundUI() {
    state.mines.active = false;
    state.mines.grid = [];
    state.mines.revealed = new Set();
    state.mines.safeRevealed = 0;
    state.mines.multiplier = 1;
    $$('#minesGrid .mine-tile').forEach((tile) => {
      tile.className = 'mine-tile';
      tile.disabled = false;
      tile.innerHTML = '<span class="tile-inner"><span class="tile-dot"></span></span>';
    });
    syncMinesUI();
  }
  function syncMinesUI() {
    const s = state.mines;
    const minesCount = clamp(Math.floor(toNumber($('#minesCount')?.value, s.minesCount)), CONFIG.MIN_MINES, CONFIG.MAX_MINES);
    s.minesCount = minesCount;
    const next = s.active ? minesNextMultiplier() : minesMultiplier(s.minesCount, 1);
    $('#minesNextMult').textContent = fmtMult(next);
    $('#minesOpened').textContent = `${s.safeRevealed} / ${25 - s.minesCount}`;
    const betVal = s.active ? s.bet : toNumber($('#minesBet')?.value, s.bet);
    $('#minesSummaryBet').textContent = `${fmtMoney(betVal)} FC`;
    const currentWin = s.active ? (s.bet * s.multiplier) : 0;
    $('#minesSummaryWin').textContent = `${fmtMoney(currentWin)} FC`;
    $('#minesStatusPill').textContent = s.active ? 'Игра идет' : 'Готово';
    const statusDot = $('#minesStatusDot');
    if (statusDot) statusDot.className = `pill-dot ${s.active ? '' : ''}`;

    const actionBtn = $('#minesActionBtn');
    const actionText = $('#minesActionText');
    if (s.active) {
      actionText.textContent = s.safeRevealed > 0 ? `Забрать ${fmtMoney(currentWin)} FC` : 'Забрать';
      actionBtn.classList.toggle('btn-success', s.safeRevealed > 0);
      actionBtn.disabled = s.safeRevealed === 0;
    } else {
      actionText.textContent = 'Начать игру';
      actionBtn.classList.remove('btn-success', 'btn-danger');
      actionBtn.disabled = false;
    }

    $('#minesHint').textContent = !s.active
      ? 'Выберите ставку и количество мин (от 4), затем нажмите «Начать игру».'
      : (s.safeRevealed === 0
        ? 'Откройте первую клетку. Чем больше безопасных клеток, тем выше множитель.'
        : `Открыто безопасных клеток: ${s.safeRevealed}. Можно забрать выигрыш или рискнуть дальше.`);

    const betInput = $('#minesBet');
    if (betInput) betInput.disabled = s.active;
    const minesSelect = $('#minesCount');
    if (minesSelect) minesSelect.disabled = s.active;
    $$('#screen-mines .bet-adj, #screen-mines .chip-btn[data-mines-quick], #minesBetMax').forEach((el) => { el.disabled = s.active; });
    $$('#minesGrid .mine-tile').forEach((tile) => {
      const idx = Number(tile.dataset.index);
      const revealed = s.revealed.has(idx);
      tile.disabled = !s.active || revealed;
    });
  }

  async function startMinesRound() {
    if (state.mines.active) return;
    const bet = normalizeBet($('#minesBet').value);
    const minesCount = clamp(Math.floor(toNumber($('#minesCount').value, 4)), CONFIG.MIN_MINES, CONFIG.MAX_MINES);
    if (bet < CONFIG.MIN_BET) return toast('Введите корректную ставку', 'error');
    if (minesCount < CONFIG.MIN_MINES) return toast(`Минимум ${CONFIG.MIN_MINES} мины`, 'error');
    if (bet > normalizeBet(state.balance)) { vibrate('error'); return toast('Недостаточно FC на балансе', 'error'); }

    const debit = await changeBalance(-bet, 'mines_bet', { game: 'mines', minesCount });
    if (!debit.ok) return toast(debit.error || 'Не удалось списать ставку', 'error');

    state.mines.active = true;
    state.mines.bet = bet;
    state.mines.minesCount = minesCount;
    state.mines.grid = buildMinesGrid(minesCount);
    state.mines.revealed = new Set();
    state.mines.safeRevealed = 0;
    state.mines.multiplier = 1;

    $$('#minesGrid .mine-tile').forEach((tile) => {
      tile.className = 'mine-tile';
      tile.disabled = false;
      tile.innerHTML = '<span class="tile-inner"><span class="tile-dot"></span></span>';
    });

    vibrate('medium');
    toast(`Ставка ${fmtMoney(bet)} FC принята`, 'success');
    syncMinesUI();
  }

  function revealMineTile(index, type) {
    const tile = $(`#minesGrid .mine-tile[data-index="${index}"]`);
    if (!tile) return;
    tile.classList.add('revealed', type === 'mine' ? 'boom' : 'safe', 'pop');
    tile.disabled = true;
    tile.innerHTML = type === 'mine'
      ? '<span class="tile-inner"><svg class="tile-icon tile-icon-mine" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="5" fill="currentColor" fill-opacity=".18" stroke="currentColor" stroke-width="1.5"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></span>'
      : '<span class="tile-inner"><svg class="tile-icon tile-icon-gem" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3l3 3 4 1-7 12L5 7l4-1 3-3Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M5 7h14M9 6l3 12 3-12" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg></span>';
  }

  function revealAllMinesAfterLoss(hitIndex) {
    state.mines.grid.forEach((cell, idx) => {
      const tile = $(`#minesGrid .mine-tile[data-index="${idx}"]`);
      if (!tile || idx === hitIndex || state.mines.revealed.has(idx)) return;
      if (cell === 'mine') {
        tile.classList.add('revealed', 'boom', 'dim');
        tile.innerHTML = '<span class="tile-inner"><svg class="tile-icon tile-icon-mine" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="5" fill="currentColor" fill-opacity=".14" stroke="currentColor" stroke-width="1.5"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></span>';
      } else {
        tile.classList.add('dim');
      }
      tile.disabled = true;
    });
  }

  function revealRemainingSafeTiles() {
    const s = state.mines;
    $$('#minesGrid .mine-tile').forEach((tile) => {
      const idx = Number(tile.dataset.index);
      if (s.revealed.has(idx)) return;
      if (s.grid[idx] === 'mine') {
        tile.classList.add('revealed', 'boom', 'dim');
        tile.innerHTML = '<span class="tile-inner"><svg class="tile-icon tile-icon-mine" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="5" fill="currentColor" fill-opacity=".14" stroke="currentColor" stroke-width="1.5"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></span>';
      } else {
        tile.classList.add('revealed', 'safe', 'dim');
        tile.innerHTML = '<span class="tile-inner"><svg class="tile-icon tile-icon-gem" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3l3 3 4 1-7 12L5 7l4-1 3-3Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M5 7h14M9 6l3 12 3-12" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg></span>';
      }
      tile.disabled = true;
    });
  }

  function applyMinesRig(index) {
    const s = state.mines;
    if (!state.admin.rigEnabled) return s.grid[index];
    if (state.admin.rigMinesMode === 'random') return s.grid[index];
    const wantMine = state.admin.rigMinesMode === 'bomb';
    const current = s.grid[index];
    if ((wantMine && current === 'mine') || (!wantMine && current === 'safe')) return current;

    // Swap with another cell to keep mine count consistent.
    let swapIdx = -1;
    for (let i = 0; i < s.grid.length; i++) {
      if (i === index || s.revealed.has(i)) continue;
      if (wantMine && s.grid[i] === 'mine') { swapIdx = i; break; }
      if (!wantMine && s.grid[i] === 'safe') { swapIdx = i; break; }
    }
    if (swapIdx === -1) return current; // cannot satisfy (e.g. no safe cells left)
    const tmp = s.grid[index];
    s.grid[index] = s.grid[swapIdx];
    s.grid[swapIdx] = tmp;
    return s.grid[index];
  }

  async function onMineTileClick(index) {
    const s = state.mines;
    if (!s.active) return toast('Сначала начните игру', 'warn');
    if (s.revealed.has(index) || index < 0 || index >= s.grid.length) return;

    const cell = applyMinesRig(index);
    s.revealed.add(index);

    if (cell === 'mine') {
      revealMineTile(index, 'mine');
      const tile = $(`#minesGrid .mine-tile[data-index="${index}"]`);
      if (tile) tile.classList.add('shake');
      revealAllMinesAfterLoss(index);
      s.active = false;
      vibrate('error');
      addHistoryItem({ game: 'mines', title: 'Mines', subtitle: `Проигрыш • ${s.minesCount} мин • ${s.safeRevealed} откр.`, amount: -s.bet });
      syncMinesUI();
      $('#minesHint').textContent = `Мина! Раунд завершен. Потеря: ${fmtMoney(s.bet)} FC.`;
      toast('Вы попали на мину', 'error');
      return;
    }

    s.safeRevealed += 1;
    s.multiplier = minesMultiplier(s.minesCount, s.safeRevealed);
    revealMineTile(index, 'safe');
    vibrate('light');
    syncMinesUI();

    const totalSafe = 25 - s.minesCount;
    if (s.safeRevealed >= totalSafe) await cashoutMines(true);
  }

  async function cashoutMines(auto = false) {
    const s = state.mines;
    if (!s.active || s.safeRevealed < 1) return;
    const multiplier = minesMultiplier(s.minesCount, s.safeRevealed);
    const payout = s.bet * multiplier;
    const credit = await changeBalance(payout, 'mines_cashout', { game: 'mines', minesCount: s.minesCount, safeRevealed: s.safeRevealed, multiplier, bet: s.bet });
    if (!credit.ok) return toast(credit.error || 'Не удалось начислить выигрыш', 'error');

    s.active = false;
    revealRemainingSafeTiles();
    addHistoryItem({ game: 'mines', title: 'Mines', subtitle: `${auto ? 'Поле очищено' : 'Кэшаут'} • ${fmtMult(multiplier)} • ${s.minesCount} мин`, amount: payout - s.bet });
    vibrate('success');
    syncMinesUI();
    $('#minesHint').textContent = `Выигрыш зачислен: ${fmtMoney(payout)} FC.`;
    toast(auto ? `Поле очищено! +${fmtMoney(payout - s.bet)} FC` : `Выигрыш ${fmtMoney(payout)} FC зачислен`, 'success');
  }

  function randomMinesPick() {
    const s = state.mines;
    if (!s.active) return toast('Сначала начните игру', 'warn');
    const available = [];
    for (let i = 0; i < 25; i++) if (!s.revealed.has(i)) available.push(i);
    if (!available.length) return;
    onMineTileClick(available[Math.floor(Math.random() * available.length)]);
  }
  // =========================================================
  // CRASH
  // =========================================================
  function ensureCrashCanvas() {
    const canvas = $('#crashCanvas');
    if (!canvas) return null;
    const wrap = canvas.parentElement;
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    const cssW = wrap.clientWidth || 900;
    const cssH = Math.max(280, Math.min(460, Math.round(cssW * 0.58)));
    const targetW = Math.floor(cssW * dpr);
    const targetH = Math.floor(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      canvas.style.height = cssH + 'px';
    }
    return { canvas, ctx: canvas.getContext('2d'), w: canvas.width, h: canvas.height, dpr };
  }

  function crashMultiplierAt(elapsedMs) {
    const t = Math.max(0, elapsedMs) / 1000;
    const k = 0.12;
    return Math.exp(k * t);
  }

  function generateCrashPoint() {
    // Admin rig
    if (state.admin.rigEnabled) {
      if (state.admin.rigCrashMode === 'low') {
        return Number((1.00 + Math.random() * 0.5).toFixed(2)); // 1.00 - 1.50
      }
      if (state.admin.rigCrashMode === 'high') {
        return Number((5 + Math.random() * 15).toFixed(2)); // 5 - 20
      }
    }

    const houseEdge = 0.03;
    const r = Math.random();
    if (r < houseEdge) return Number((1.00 + Math.random() * 0.05).toFixed(2));
    const u = Math.random();
    const point = 1 / Math.max(0.0001, (1 - u));
    let blended = Math.max(1.01, Math.min(100, point * (1 - houseEdge) + 0.2));
    if (blended > 20 && Math.random() < 0.6) blended = Math.max(1.2, 1 + Math.random() * 20);
    return Number(blended.toFixed(2));
  }

  function parseAutoCashout(value) {
    const v = toNumber(value, NaN);
    if (!Number.isFinite(v) || v < 1.01) return null;
    return Math.min(1000, v);
  }

  function addCrashHistoryPoint(mult, type) {
    state.crash.history.unshift({ mult, type });
    state.crash.history = state.crash.history.slice(0, 8);
    renderCrashHistory();
  }
  function renderCrashHistory() {
    const wrap = $('#crashHistory');
    if (!wrap) return;
    wrap.innerHTML = '';
    if (!state.crash.history.length) {
      const chip = document.createElement('span');
      chip.className = 'history-chip mid';
      chip.textContent = '—';
      wrap.appendChild(chip);
      return;
    }
    state.crash.history.forEach((item) => {
      const chip = document.createElement('span');
      const m = toNumber(item.mult, 1);
      chip.className = `history-chip ${m < 2 ? 'low' : m < 5 ? 'mid' : 'high'}`;
      chip.textContent = `${m.toFixed(2)}x`;
      wrap.appendChild(chip);
    });
  }

  function syncCrashUI() {
    const s = state.crash;
    const bet = toNumber($('#crashBet')?.value, s.bet);
    $('#crashSummaryBet').textContent = `${fmtMoney(bet)} FC`;
    const potential = bet * (s.phase === 'running' ? s.multiplier : Math.max(1, s.multiplier));
    $('#crashSummaryWin').textContent = `${fmtMoney(potential)} FC`;

    const multEl = $('#crashMultiplier');
    multEl.textContent = fmtMult(s.multiplier);
    multEl.classList.toggle('running', s.phase === 'running');
    multEl.classList.toggle('cashed', s.phase === 'cashed');
    multEl.classList.toggle('crashed', s.phase === 'crashed');

    const subEl = $('#crashMultiplierSub');
    if (s.phase === 'idle') subEl.textContent = 'Готов к запуску';
    else if (s.phase === 'running') subEl.textContent = 'Ракета летит... забирай вовремя';
    else if (s.phase === 'cashed') subEl.textContent = `Вы забрали на ${fmtMult(s.multiplier)}`;
    else if (s.phase === 'crashed') subEl.textContent = `Краш на ${fmtMult(s.crashPoint)}`;

    $('#crashStatusPill').textContent = s.phase === 'idle' ? 'Ожидание' : s.phase === 'running' ? 'В полете' : s.phase === 'cashed' ? 'Выигрыш' : 'Краш';
    const statusDot = $('#crashStatusDot');
    statusDot.className = 'pill-dot ' + (s.phase === 'running' ? '' : s.phase === 'crashed' ? 'pill-dot-red' : s.phase === 'cashed' ? '' : 'pill-dot-amber');

    const actionText = $('#crashActionText');
    const actionBtn = $('#crashActionBtn');
    if (s.phase === 'running') {
      actionText.textContent = `Забрать ${fmtMoney(s.bet * s.multiplier)} FC`;
      actionBtn.classList.add('btn-success');
      actionBtn.disabled = false;
    } else {
      actionText.textContent = 'Поставить и запустить';
      actionBtn.classList.remove('btn-success', 'btn-danger');
      actionBtn.disabled = false;
    }

    const note = $('#crashControlNote');
    if (s.phase === 'running') {
      const auto = parseAutoCashout($('#crashAutoCashout')?.value);
      note.textContent = auto ? `Авто-вывод включен на ${fmtMult(auto)}.` : 'Авто-вывод не задан. Нажмите «Забрать» вручную.';
    } else if (s.phase === 'cashed') {
      note.textContent = `Вы успешно забрали выигрыш: ${fmtMoney(s.bet * s.multiplier)} FC.`;
    } else if (s.phase === 'crashed') {
      note.textContent = `Раунд завершился крашем на ${fmtMult(s.crashPoint)}.`;
    } else {
      note.textContent = 'Во время раунда кнопка превратится в «Забрать».';
    }

    const running = s.phase === 'running';
    $('#crashBet').disabled = running;
    $('#crashAutoCashout').disabled = running;
    $$('#screen-crash .bet-adj, #screen-crash .chip-btn[data-crash-quick], #crashBetMax, #screen-crash .chip-btn[data-crash-auto], #crashAutoClear').forEach((el) => { el.disabled = running; });
  }

  function drawCrashFrame(elapsedMs, multiplier, phase, crashPoint = null) {
    const pack = ensureCrashCanvas();
    if (!pack) return;
    const { ctx, w, h } = pack;
    ctx.clearRect(0, 0, w, h);

    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#141416');
    bg.addColorStop(1, '#09090a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // subtle stars
    ctx.save();
    ctx.globalAlpha = 0.35;
    for (let i = 0; i < 36; i++) {
      const x = (i * 97 % w);
      const y = (i * 53 % Math.floor(h * 0.7)) + 10;
      const r = (i % 3) * 0.6 + 0.4;
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();

    const padL = 52, padR = 22, padT = 24, padB = 42;
    const gw = w - padL - padR;
    const gh = h - padT - padB;

    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    const vLines = 6, hLines = 5;
    for (let i = 0; i <= vLines; i++) { const x = padL + (gw * i) / vLines; ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, padT + gh); ctx.stroke(); }
    for (let i = 0; i <= hLines; i++) { const y = padT + (gh * i) / hLines; ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + gw, y); ctx.stroke(); }
    ctx.restore();

    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    ctx.font = '12px Manrope, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const maxMultLabel = Math.max(2, Math.ceil(Math.max(multiplier, crashPoint || 1) * 1.2));
    for (let i = 0; i <= hLines; i++) {
      const val = (maxMultLabel * (hLines - i)) / hLines;
      const y = padT + (gh * i) / hLines;
      ctx.fillText(val.toFixed(1) + 'x', padL - 10, y);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const totalSec = Math.max(5, (elapsedMs / 1000) * 1.2);
    for (let i = 0; i <= vLines; i++) {
      const sec = (totalSec * i) / vLines;
      const x = padL + (gw * i) / vLines;
      ctx.fillText(sec.toFixed(1) + 's', x, padT + gh + 10);
    }
    ctx.restore();

    const tMax = Math.max(1, elapsedMs);
    const mMax = Math.max(1.6, Math.max(multiplier, crashPoint || 1) * 1.2);
    const points = [];
    const steps = Math.max(40, Math.floor(gw / 6));
    const maxMs = Math.max(1200, elapsedMs || 1200);
    for (let i = 0; i <= steps; i++) {
      const t = (maxMs * i) / steps;
      const m = crashMultiplierAt(t);
      if (t > elapsedMs) {
        points.push({ t: elapsedMs, m: multiplier, x: padL + (gw * elapsedMs) / maxMs, y: padT + gh - (gh * (multiplier - 1)) / (mMax - 1) });
        break;
      }
      const x = padL + (gw * t) / maxMs;
      const y = padT + gh - (gh * (m - 1)) / (mMax - 1);
      points.push({ t, m, x, y });
      if (t >= elapsedMs) break;
    }
    if (!points.length) points.push({ t: 0, m: 1, x: padL, y: padT + gh });

    if (points.length > 1) {
      const grad = ctx.createLinearGradient(0, padT, 0, padT + gh);
      if (phase === 'crashed') { grad.addColorStop(0, 'rgba(255,110,110,0.22)'); grad.addColorStop(1, 'rgba(255,110,110,0.0)'); }
      else if (phase === 'cashed') { grad.addColorStop(0, 'rgba(140,255,200,0.16)'); grad.addColorStop(1, 'rgba(140,255,200,0.0)'); }
      else { grad.addColorStop(0, 'rgba(190,170,255,0.16)'); grad.addColorStop(1, 'rgba(255,255,255,0.0)'); }
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(points[0].x, padT + gh);
      points.forEach((p) => ctx.lineTo(p.x, p.y));
      ctx.lineTo(points[points.length - 1].x, padT + gh);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();
    }

    if (points.length > 1) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) {
        const prev = points[i - 1];
        const cur = points[i];
        const cx = (prev.x + cur.x) / 2;
        ctx.quadraticCurveTo(prev.x, prev.y, cx, (prev.y + cur.y) / 2);
      }
      const last = points[points.length - 1];
      ctx.lineTo(last.x, last.y);
      ctx.lineWidth = 3;
      ctx.strokeStyle = phase === 'crashed' ? '#ff8f8f' : '#f3f3f3';
      ctx.shadowColor = phase === 'crashed' ? 'rgba(255,110,110,0.45)' : 'rgba(200,185,255,0.30)';
      ctx.shadowBlur = 14;
      ctx.stroke();
      ctx.restore();
    }

    const last = points[points.length - 1] || { x: padL, y: padT + gh, m: 1 };
    drawRocketMarker(ctx, last.x, last.y, phase);

    if (phase === 'crashed' && crashPoint) {
      ctx.save();
      ctx.fillStyle = 'rgba(255,120,120,0.95)';
      ctx.font = 'bold 13px Manrope, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`CRASH ${crashPoint.toFixed(2)}x`, Math.min(w - 120, last.x + 10), Math.max(padT + 20, last.y - 10));
      ctx.restore();
    }
  }

  function drawRocketMarker(ctx, x, y, phase) {
    ctx.save();
    ctx.translate(x, y);
    if (phase === 'running') {
      const trail = ctx.createLinearGradient(-48, 14, 0, 0);
      trail.addColorStop(0, 'rgba(255,255,255,0)');
      trail.addColorStop(1, 'rgba(200,185,255,0.35)');
      ctx.strokeStyle = trail;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-42, 16); ctx.quadraticCurveTo(-18, 8, -2, 2); ctx.stroke();
    }
    const glowColor = phase === 'crashed' ? 'rgba(255,110,110,0.55)' : phase === 'cashed' ? 'rgba(160,255,200,0.45)' : 'rgba(255,255,255,0.45)';
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = 18;
    ctx.rotate(-Math.PI / 7);
    ctx.fillStyle = phase === 'crashed' ? '#ffb0b0' : '#f4f4f4';
    ctx.strokeStyle = phase === 'crashed' ? '#ff8f8f' : '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(16, 0); ctx.quadraticCurveTo(8, -7, -8, -6); ctx.lineTo(-14, -2); ctx.lineTo(-14, 2); ctx.lineTo(-8, 6); ctx.quadraticCurveTo(8, 7, 16, 0); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(3, 0, 3.2, 0, Math.PI * 2); ctx.fillStyle = phase === 'crashed' ? '#5a1f1f' : '#1a1a1a'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = phase === 'crashed' ? '#ff9b9b' : '#dddddd';
    ctx.beginPath(); ctx.moveTo(-8, -6); ctx.lineTo(-14, -11); ctx.lineTo(-12, -5); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-8, 6); ctx.lineTo(-14, 11); ctx.lineTo(-12, 5); ctx.closePath(); ctx.fill();
    if (phase === 'running') {
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath(); ctx.moveTo(-14, -2); ctx.lineTo(-24 - Math.random() * 4, 0); ctx.lineTo(-14, 2); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  function stopCrashLoop() {
    if (state.crash.rafId) { cancelAnimationFrame(state.crash.rafId); state.crash.rafId = null; }
  }

  async function startCrashRound() {
    if (state.crash.phase === 'running') return;
    const bet = normalizeBet($('#crashBet').value);
    const autoCashout = parseAutoCashout($('#crashAutoCashout').value);
    if (bet < CONFIG.MIN_BET) return toast('Введите корректную ставку', 'error');
    if (bet > normalizeBet(state.balance)) { vibrate('error'); return toast('Недостаточно FC на балансе', 'error'); }

    const debit = await changeBalance(-bet, 'crash_bet', { game: 'crash', autoCashout });
    if (!debit.ok) return toast(debit.error || 'Не удалось списать ставку', 'error');

    stopCrashLoop();
    state.crash.phase = 'running';
    state.crash.bet = bet;
    state.crash.multiplier = 1.0;
    state.crash.crashPoint = generateCrashPoint();
    state.crash.startedAt = performance.now();
    state.crash.elapsedMs = 0;
    state.crash.autoCashout = autoCashout;
    vibrate('medium');
    syncCrashUI();
    drawCrashFrame(0, 1, 'running');
    toast('Раунд запущен. Следите за ракетой!', 'success');

    const tick = (now) => {
      if (state.crash.phase !== 'running') return;
      const elapsed = now - state.crash.startedAt;
      state.crash.elapsedMs = elapsed;
      const mult = crashMultiplierAt(elapsed);
      state.crash.multiplier = mult;

      if (state.crash.autoCashout && mult >= state.crash.autoCashout) {
        state.crash.multiplier = state.crash.autoCashout;
        drawCrashFrame(elapsed, state.crash.multiplier, 'running');
        syncCrashUI();
        cashoutCrash(true);
        return;
      }

      if (mult >= state.crash.crashPoint) {
        state.crash.multiplier = state.crash.crashPoint;
        state.crash.phase = 'crashed';
        stopCrashLoop();
        drawCrashFrame(elapsed, state.crash.crashPoint, 'crashed', state.crash.crashPoint);
        addCrashHistoryPoint(state.crash.crashPoint, 'crash');
        addHistoryItem({ game: 'crash', title: 'Crash', subtitle: `Краш на ${fmtMult(state.crash.crashPoint)}`, amount: -state.crash.bet });
        vibrate('error');
        syncCrashUI();
        return;
      }

      drawCrashFrame(elapsed, mult, 'running');
      $('#crashMultiplier').textContent = fmtMult(mult);
      $('#crashSummaryWin').textContent = `${fmtMoney(state.crash.bet * mult)} FC`;
      $('#crashActionText').textContent = `Забрать ${fmtMoney(state.crash.bet * mult)} FC`;
      state.crash.rafId = requestAnimationFrame(tick);
    };

    state.crash.rafId = requestAnimationFrame(tick);
  }

  async function cashoutCrash(isAuto = false) {
    const s = state.crash;
    if (s.phase !== 'running') return;
    const multiplier = s.multiplier;
    const payout = s.bet * multiplier;
    stopCrashLoop();
    s.phase = 'cashed';

    const credit = await changeBalance(payout, 'crash_cashout', { game: 'crash', multiplier, bet: s.bet, auto: isAuto, crashPoint: s.crashPoint });
    if (!credit.ok) toast(credit.error || 'Ошибка начисления выигрыша. Свяжитесь с поддержкой.', 'error');

    drawCrashFrame(s.elapsedMs, multiplier, 'cashed');
    addCrashHistoryPoint(multiplier, 'cashout');
    addHistoryItem({ game: 'crash', title: 'Crash', subtitle: `${isAuto ? 'Авто-вывод' : 'Вы забрали'} • ${fmtMult(multiplier)}`, amount: payout - s.bet });
    vibrate('success');
    syncCrashUI();
    toast(`${isAuto ? 'Авто-вывод' : 'Выигрыш'}: ${fmtMoney(payout)} FC`, 'success');
  }
  // =========================================================
  // PROFILE / MODALS
  // =========================================================
  function renderProfile() {
    $('#profileAvatar').textContent = getUserInitial();
    $('#profileName').textContent = state.user.name || 'Игрок';
    $('#profileId').textContent = `ID: ${state.user.id ?? '—'}${state.user.username ? ` • @${state.user.username}` : ''}`;
    renderHistory();
  }

  function openDepositModal() {
    openModal({
      kicker: 'КОШЕЛЕК',
      title: 'Пополнение FC',
      body: `
        <p>Пополнение открывается через FoxCoin / основной проект.</p>
        <p class="modal-note" style="margin-top:12px;">После успешной оплаты сервер зачислит баланс на этот же Telegram аккаунт на ту же сумму.</p>
        <p class="modal-note" style="margin-top:8px;">Если баланс не появился сразу, нажмите «Обновить».</p>
      `,
      actions: [
        { label: 'Отмена', className: 'btn-secondary' },
        { label: 'Перейти к пополнению', className: 'btn-primary', closeOnClick: false, onClick: async () => {
          const res = await requestDeposit();
          if (!res.ok) return toast(res.error || 'Не удалось открыть пополнение', 'error');
          toast(res.message || 'Открываю пополнение...', 'success');
          closeModal();
        }}
      ]
    });
  }

  function openWithdrawModal() {
    state.withdrawIdempotencyKey = `wd_${uid()}`;
    openModal({
      kicker: 'КОШЕЛЕК',
      title: 'Вывод FC',
      body: `
        <p>Вывод FC отправляется как заявка в основной проект. Подтверждение и зачисление выполняются на стороне вашего основного сервера/бота.</p>
        <div class="modal-form">
          <label class="field-label" for="withdrawAmount">Сумма вывода (FC)</label>
          <input class="field-input" id="withdrawAmount" type="number" min="1" step="1" value="100" inputmode="numeric" />
          <label class="field-label" for="withdrawDetails">Комментарий / реквизиты (необязательно)</label>
          <input class="field-input" id="withdrawDetails" type="text" placeholder="Например: комментарий" />
        </div>
        <p class="modal-note" style="margin-top:12px;">Вывод работает только при подключенном API основного проекта.</p>
      `,
      actions: [
        { label: 'Отмена', className: 'btn-secondary', onClick: () => { state.withdrawIdempotencyKey = null; } },
        { label: 'Создать заявку', className: 'btn-primary', closeOnClick: false, onClick: async () => {
          const amount = Math.floor(toNumber($('#withdrawAmount')?.value, 0));
          const details = ($('#withdrawDetails')?.value || '').trim();
          if (amount < 1) return toast('Введите сумму вывода', 'error');
          if (amount > state.balance) return toast('Недостаточно FC на балансе', 'error');
          try {
            const res = await requestWithdraw(amount, details);
            if (!res.ok) return toast(res.error || 'Ошибка вывода', 'error');
            toast(res.message || 'Заявка создана', 'success');
            state.withdrawIdempotencyKey = null;
            closeModal();
          } catch (e) { toast(e.message || 'Ошибка вывода', 'error'); }
        }}
      ]
    });
  }

  function openSupportModal() {
    openModal({
      kicker: 'ПОМОЩЬ',
      title: 'Поддержка',
      body: `
        <p>Если нужна помощь по балансу, ставкам или подключению мини-аппа к основному проекту, свяжитесь с поддержкой.</p>
        <p class="modal-note">Замените ссылку <code>SUPPORT_USERNAME</code> в <code>public/app.js</code> на ваш Telegram username.</p>
        <p style="margin-top:10px; font-size:12px; color:#8f8f8f;">Текущий режим: <strong style="color:#fff;">${hasRemoteApi() ? 'Подключен внешний API' : 'Локальный демо-режим'}</strong></p>
      `,
      actions: [
        { label: 'Закрыть', className: 'btn-secondary' },
        { label: 'Открыть чат', className: 'btn-primary', onClick: () => {
          const url = 'https://t.me/SUPPORT_USERNAME';
          const tg = window.Telegram && window.Telegram.WebApp;
          if (tg && tg.openTelegramLink) tg.openTelegramLink(url); else window.open(url, '_blank');
        }}
      ]
    });
  }

  async function copyProfileId() {
    const text = String(state.user.id ?? '');
    if (!text) return toast('ID недоступен', 'warn');
    try { await navigator.clipboard.writeText(text); toast('ID скопирован', 'success'); }
    catch {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast('ID скопирован', 'success'); }
      catch { toast('Не удалось скопировать ID', 'error'); }
      finally { ta.remove(); }
    }
  }
  // =========================================================
  // ADMIN
  // =========================================================
  function getAdminPin() {
    return String(appLsGet('admin_pin', CONFIG.ADMIN_DEFAULT_PIN) || CONFIG.ADMIN_DEFAULT_PIN);
  }
  function setAdminPin(pin) { appLsSet('admin_pin', String(pin)); }

  function loadAdminSettings() {
    const saved = appLsGet('admin_settings', {});
    if (saved && typeof saved === 'object') {
      state.admin.rigEnabled = !!saved.rigEnabled;
      state.admin.rigMinesMode = saved.rigMinesMode || 'random';
      state.admin.rigCrashMode = saved.rigCrashMode || 'random';
    }
  }
  function saveAdminSettings() {
    appLsSet('admin_settings', {
      rigEnabled: !!state.admin.rigEnabled,
      rigMinesMode: state.admin.rigMinesMode,
      rigCrashMode: state.admin.rigCrashMode
    });
  }

  function renderAdminStats() {
    const bal = $('#adminBalanceStat');
    if (bal) bal.textContent = `${fmtMoney(state.balance)} FC`;
    const games = $('#adminGamesStat');
    if (games) games.textContent = String(state.history.length);
    const mode = $('#adminApiModeStat');
    if (mode) mode.textContent = hasRemoteApi() ? 'API' : 'Демо';
  }

  function applyAdminAccessUI() {
    const allowed = isAdminUser();
    const adminNav = document.querySelector('.nav-btn[data-nav="admin"]');
    if (adminNav) adminNav.classList.toggle('hidden', !allowed);
    const adminScreen = $('#screen-admin');
    if (adminScreen && !allowed) adminScreen.classList.remove('active');
  }

  function renderAdmin() {
    const badge = $('#adminStatusBadge');
    const lock = $('#adminLockArea');
    const panel = $('#adminPanelArea');
    const allowed = isAdminUser();
    const unlocked = allowed && state.admin.unlocked;

    if (badge) {
      badge.textContent = !allowed ? 'Нет доступа' : (unlocked ? 'Открыто' : 'Заблокировано');
      badge.classList.toggle('is-open', unlocked);
    }
    if (lock) lock.classList.toggle('hidden', unlocked);
    if (panel) panel.classList.toggle('hidden', !unlocked);

    // Toggle admin lock controls without destroying DOM nodes (important for event bindings)
    if (lock) {
      const pinLabel = lock.querySelector('label[for="adminPinInput"]');
      const pinRow = lock.querySelector('.admin-pin-row');
      const note = lock.querySelector('.control-note');
      let denied = lock.querySelector('.admin-denied-msg');

      if (pinLabel) pinLabel.style.display = allowed ? '' : 'none';
      if (pinRow) pinRow.style.display = allowed ? '' : 'none';
      if (note) note.style.display = allowed ? '' : 'none';

      if (!allowed) {
        if (!denied) {
          denied = document.createElement('p');
          denied.className = 'control-note control-note-left admin-denied-msg';
          denied.textContent = 'Админ-панель доступна только владельцу.';
          lock.appendChild(denied);
        }
        denied.style.display = '';
      } else if (denied) {
        denied.style.display = 'none';
      }
    }

    const rigEnabled = $('#rigEnabled');
    const rigMinesMode = $('#rigMinesMode');
    const rigCrashMode = $('#rigCrashMode');
    if (rigEnabled) rigEnabled.checked = !!state.admin.rigEnabled;
    if (rigMinesMode) rigMinesMode.value = state.admin.rigMinesMode;
    if (rigCrashMode) rigCrashMode.value = state.admin.rigCrashMode;
    renderAdminStats();
  }

  function unlockAdmin() {
    if (!isAdminUser()) {
      vibrate('error');
      return toast('Админ-панель доступна только владельцу', 'error');
    }
    const pin = String($('#adminPinInput')?.value || '').trim();
    if (!pin) return toast('Введите PIN', 'warn');
    if (pin !== getAdminPin()) {
      vibrate('error');
      return toast('Неверный PIN', 'error');
    }
    state.admin.unlocked = true;
    $('#adminPinInput').value = '';
    renderAdmin();
    toast('Админ-панель открыта', 'success');
  }

  function lockAdmin() {
    state.admin.unlocked = false;
    renderAdmin();
    toast('Админ-панель заблокирована', 'success');
  }

  function adminSetBalance() {
    if (!isAdminUser() || !state.admin.unlocked) return;
    if (hasRemoteApi()) return toast('При подключенном API баланс меняется в основном проекте', 'warn');
    toast('Локальное изменение баланса отключено. Подключите API основного проекта.', 'warn');
  }

  function adminAdjustBalance(delta) {
    if (!isAdminUser() || !state.admin.unlocked) return;
    if (hasRemoteApi()) return toast('При подключенном API баланс меняется в основном проекте', 'warn');
    toast('Локальное изменение баланса отключено. Подключите API основного проекта.', 'warn');
  }

  function adminSaveRig() {
    if (!isAdminUser() || !state.admin.unlocked) return;
    state.admin.rigEnabled = !!$('#rigEnabled').checked;
    state.admin.rigMinesMode = $('#rigMinesMode').value || 'random';
    state.admin.rigCrashMode = $('#rigCrashMode').value || 'random';
    saveAdminSettings();
    toast(state.admin.rigEnabled ? 'Подкрутка включена (локально)' : 'Подкрутка выключена', 'success');
  }

  function adminChangePin() {
    if (!isAdminUser() || !state.admin.unlocked) return;
    const newPin = String($('#adminNewPinInput').value || '').trim();
    if (!/^\d{4,8}$/.test(newPin)) return toast('PIN должен быть из 4-8 цифр', 'error');
    setAdminPin(newPin);
    $('#adminNewPinInput').value = '';
    toast('PIN обновлен', 'success');
  }
  // =========================================================
  // SPLASH
  // =========================================================
  async function runSplash() {
    const splash = $('#splash');
    const mark = $('#splashMark');
    const wordmark = $('#splashWordmark');
    const line = $('#splashLine');
    const sub = $('#splashSub');
    const letters = $$('.wm-letter', wordmark);

    await sleep(120);
    mark.classList.add('show');
    await sleep(260);

    letters.forEach((el, i) => {
      setTimeout(() => el.classList.add('show'), i * 70);
    });
    await sleep(letters.length * 70 + 180);

    line.classList.add('show');
    await sleep(180);
    sub.classList.add('show');
    await sleep(850);

    splash.classList.add('hide');
    $('#app').classList.remove('hidden');
    setTimeout(() => { splash.style.display = 'none'; }, 700);
  }

  // =========================================================
  // EVENTS
  // =========================================================
  function bindEvents() {
    const on = (selectorOrId, event, handler) => {
      const sel = String(selectorOrId);
      const el = sel.startsWith('#') || sel.startsWith('.') || sel.includes('[') || sel.includes(' ')
        ? document.querySelector(sel)
        : document.getElementById(sel);
      if (el) el.addEventListener(event, handler);
    };
    // Brand/home
    on('#brandHome','click', () => showScreen('home'));
    on('#brandHome','keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') showScreen('home'); });

    // Nav
    $$('.nav-btn[data-nav]').forEach((btn) => btn.addEventListener('click', () => showScreen(btn.dataset.nav)));
    $$('.back-btn[data-back]').forEach((btn) => btn.addEventListener('click', () => showScreen(btn.dataset.back)));

    // Header/profile
    on('#profileBtn','click', () => showScreen('profile'));
        on('#refreshBalanceBtn','click', async () => {
    const sync = await syncMyDeposits({ silent: true });
    await loadBalance({ silent: false });
    if (sync && sync.ok && sync.data && sync.data.synced && sync.data.synced.creditedCount > 0) {
      toast('Зачислено пополнений: ' + sync.data.synced.creditedCount + ' на ' + fmtMoney(sync.data.synced.creditedSum) + ' FC', 'success');
    } else if (sync && !sync.ok && !sync.skipped) {
      toast('Синхронизация пополнений не удалась: ' + (sync.error || 'ошибка'), 'warn', 5000);
    }
  });

    // Home buttons
    on('#heroPlayBtn','click', () => showScreen('games'));
    on('#heroProfileBtn','click', () => showScreen('profile'));
    on('#homeAllGamesBtn','click', () => showScreen('games'));
    on('#homeOpenMinesBtn','click', () => showScreen('mines'));
    on('#homeOpenCrashBtn','click', () => showScreen('crash'));

    // Games screen
    on('#gamesOpenMinesBtn','click', () => showScreen('mines'));
    on('#gamesOpenCrashBtn','click', () => showScreen('crash'));

    // Quick actions
    on('#quickDepositBtn','click', openDepositModal);
    on('#quickWithdrawBtn','click', openWithdrawModal);
    on('#quickHistoryBtn','click', () => showScreen('profile'));
    on('#quickSupportBtn','click', openSupportModal);

    // Mines controls
    on('#minesBetHalf','click', () => adjustBetInput('#minesBet', 0.5, syncMinesUI));
    on('#minesBetDouble','click', () => adjustBetInput('#minesBet', 2, syncMinesUI));
    on('#minesBetMax','click', () => setMaxBetInput('#minesBet', syncMinesUI));
    $$('.chip-btn[data-mines-quick]').forEach((btn) => btn.addEventListener('click', () => setBetInput('#minesBet', btn.dataset.minesQuick, syncMinesUI)));
    on('#minesBet','input', syncMinesUI);
    on('#minesCount','change', () => { state.mines.minesCount = clamp(Math.floor(toNumber($('#minesCount').value, 4)), CONFIG.MIN_MINES, CONFIG.MAX_MINES); syncMinesUI(); });
    on('#minesActionBtn','click', async () => { if (state.mines.active) await cashoutMines(false); else await startMinesRound(); });
    on('#minesRandomBtn','click', randomMinesPick);

    // Crash controls
    on('#crashBetHalf','click', () => adjustBetInput('#crashBet', 0.5, syncCrashUI));
    on('#crashBetDouble','click', () => adjustBetInput('#crashBet', 2, syncCrashUI));
    on('#crashBetMax','click', () => setMaxBetInput('#crashBet', syncCrashUI));
    $$('.chip-btn[data-crash-quick]').forEach((btn) => btn.addEventListener('click', () => setBetInput('#crashBet', btn.dataset.crashQuick, syncCrashUI)));
    $$('.chip-btn[data-crash-auto]').forEach((btn) => btn.addEventListener('click', () => { $('#crashAutoCashout').value = String(btn.dataset.crashAuto); syncCrashUI(); }));
    on('#crashAutoClear','click', () => { $('#crashAutoCashout').value = ''; syncCrashUI(); });
    on('#crashBet','input', syncCrashUI);
    on('#crashAutoCashout','input', syncCrashUI);
    on('#crashActionBtn','click', async () => { if (state.crash.phase === 'running') await cashoutCrash(false); else await startCrashRound(); });

    // Profile
    on('#profileDepositBtn','click', openDepositModal);
    on('#profileWithdrawBtn','click', openWithdrawModal);
    on('#profileRefreshBtn','click', async () => {
      const sync = await syncMyDeposits({ silent: true });
      await loadBalance({ silent: false });
      if (sync && sync.ok && sync.data && sync.data.synced && sync.data.synced.creditedCount > 0) {
        toast('Зачислено пополнений: ' + sync.data.synced.creditedCount + ' на ' + fmtMoney(sync.data.synced.creditedSum) + ' FC', 'success');
      } else if (sync && !sync.ok && !sync.skipped) {
        toast('Синхронизация пополнений не удалась: ' + (sync.error || 'ошибка'), 'warn', 5000);
      }
    });
    on('#copyIdBtn','click', copyProfileId);
    on('#clearHistoryBtn','click', () => {
      openModal({
        kicker: 'ИСТОРИЯ',
        title: 'Очистить историю?',
        body: '<p>Локальная история игр будет удалена с этого устройства.</p>',
        actions: [
          { label: 'Отмена', className: 'btn-secondary' },
          { label: 'Очистить', className: 'btn-primary', onClick: () => { clearHistory(); toast('История очищена', 'success'); } }
        ]
      });
    });

    // Admin
    on('#adminUnlockBtn','click', unlockAdmin);
    on('#adminPinInput','keydown', (e) => { if (e.key === 'Enter') unlockAdmin(); });
    on('#adminLogoutBtn','click', lockAdmin);
    on('#adminSetBalanceBtn','click', adminSetBalance);
    on('#adminResetBalanceBtn','click', adminSetBalance);
    $$('.chip-btn[data-admin-balance]').forEach((btn) => btn.addEventListener('click', () => adminAdjustBalance(toNumber(btn.dataset.adminBalance, 0))));
    on('#adminSaveRigBtn','click', adminSaveRig);
    on('#adminChangePinBtn','click', adminChangePin);
    on('#adminBalanceInput','keydown', (e) => { if (e.key === 'Enter') adminSetBalance(); });

    // Modal
    on('#modalBackdrop','click', closeModal);
    on('#modalClose','click', closeModal);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

    // Resize
    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        drawCrashFrame(state.crash.elapsedMs || 0, state.crash.multiplier || 1, state.crash.phase || 'idle', state.crash.crashPoint || null);
      }, 80);
    });

    window.addEventListener('hashchange', handleHashRoute);
  }

  // =========================================================
  // INIT
  // =========================================================
  async function init() {
    initTelegram();
    loadAdminSettings();

    // User UI
    const initial = getUserInitial();
    $('#avatarLetter').textContent = initial;
    $('#profileAvatar').textContent = initial;
    $('#profileName').textContent = state.user.name || 'Игрок';
    $('#profileId').textContent = `ID: ${state.user.id ?? '—'}${state.user.username ? ` • @${state.user.username}` : ''}`;

    // Defaults
    state.mines.bet = 10;
    state.mines.minesCount = CONFIG.MIN_MINES;
    state.crash.bet = 10;
    $('#minesCount').value = String(CONFIG.MIN_MINES);

    loadHistory();
    renderHistory();
    renderMinesGrid();
    renderCrashHistory();
    resetMinesRoundUI();
    syncCrashUI();
    drawCrashFrame(0, 1, 'idle');
    renderAdminStats();
    renderAdmin();

    bindEvents();
    applyAdminAccessUI();
    handleHashRoute();

    // Auto-sync deposits from FoxCoin history (fallback when callback is not configured)
    setTimeout(async () => {
      try {
        const sync = await syncMyDeposits({ silent: true });
        await loadBalance({ silent: true });
        if (sync && sync.ok && sync.data && sync.data.synced && sync.data.synced.creditedCount > 0) {
          toast('Зачислено пополнений: ' + sync.data.synced.creditedCount + ' на ' + fmtMoney(sync.data.synced.creditedSum) + ' FC', 'success');
        }
      } catch {}
    }, 1200);

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        syncMyDeposits({ silent: true }).then(() => loadBalance({ silent: true })).catch(() => {});
      }
    });

    // Online count small dynamic touch
    const onlineEl = $('#onlineCount');
    if (onlineEl) {
      const base = 110 + Math.floor(Math.random() * 60);
      onlineEl.textContent = String(base);
      setInterval(() => {
        const cur = toNumber(onlineEl.textContent, base);
        const next = clamp(cur + Math.floor(Math.random() * 7) - 3, 80, 220);
        onlineEl.textContent = String(next);
      }, 5000);
    }

    const balancePromise = loadBalance({ silent: true });
    await runSplash();
    await balancePromise;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

})();
