# WINVEX — Telegram Mini Casino (Mini App)

Проект мини-казино для Telegram Mini App (frontend, Cloudflare Pages Functions и пример бота).

## Что сделано
- **4 вкладки внизу:** `Главная`, `Игры`, `Профиль`, `Админ`
- **Игры:** `Mines` и `Crash` (ракета, стиль Aviator)
- **Валюта:** `FC`
- **Подключение к FoxCoin:** серверные Cloudflare Pages Functions вызывают FoxCoin Service API; ключ хранится только на сервере
- **Баланс:** хранится в Cloudflare D1 и пополняется подтвержденными входящими переводами FoxCoin
- **Адаптивность:** мобильный-first интерфейс, корректно работает на телефонах и десктопе
- **Админ-панель:** PIN-вход, локальные настройки, тестовая подкрутка игр
- **Приветственная анимация WINVEX:** плавное появление логотипа/букв/линии (обновленная)

## Структура
```text
.
├── public/
│   ├── index.html      # UI мини-аппа
│   ├── styles.css      # стили (темная тема + акцентные цвета)
│   └── app.js          # логика игр, баланс, админка, навигация
├── functions/
│   └── api/            # Cloudflare Pages Functions
│       ├── balance.js
│       ├── bet.js
│       ├── win.js
│       ├── deposit.js
│       ├── withdraw.js
│       ├── foxcoin.js
│       └── _lib/        # авторизация, D1 и FoxCoin client
├── bot.py              # пример Telegram-бота с кнопкой открытия Mini App
├── requirements.txt
├── .env.example
└── README.md
```

## Логика игр
### Mines
- Поле 5x5
- Минимум **4 мины** (ограничение в интерфейсе и в коде)
- Кэшаут доступен после открытия хотя бы одной безопасной клетки
- Множитель рассчитывается по количеству безопасных открытий

### Crash
- График/ракета с ростом множителя
- Ручной кэшаут
- Авто-кэшаут (опционально)
- История последних коэффициентов

## Админ-панель (4-я кнопка)
Встроена локальная админ-панель для тестирования:
- вход по PIN (по умолчанию `2505`; меняется в `public/app.js`)
- смена PIN
- просмотр локальной статистики (баланс/кол-во игр/режим API)
- установка/пополнение демо-баланса
- **подкрутка (локально для теста):**
  - Mines: `случайно / всегда безопасно / всегда мина`
  - Crash: `случайно / ранний краш / высокий полет`

> Важно: логика игр и настройки подкрутки сейчас реализованы на клиенте и предназначены только для тестирования интерфейса. Не используйте реальные средства, пока результаты раундов не рассчитываются и не проверяются сервером.

## Деплой на Cloudflare Pages
Проект готов к загрузке в Cloudflare Pages.

### Настройки в Cloudflare Pages
- **Framework preset:** None
- **Build command:** *(пусто)*
- **Build output directory:** `public`

Файл `.python-version` закрепляет Python 3.12 для среды сборки Cloudflare, если там устанавливаются Python-зависимости. Для статического сайта зависимости из `requirements.txt` устанавливать не нужно.

Папка `functions/` будет автоматически подключена как Pages Functions (`/api/*`). Для реального API привяжите D1-базу с именем `DB` в настройках Pages.

### Переменные Cloudflare Pages
Добавьте в **Settings → Variables and Secrets**:

- `FOXCOIN_API_BASE` — `https://foxcoin-185-200-243-220.sslip.io`
- `ENVIRONMENT` — `production`
- `BOT_TOKEN` — Secret с токеном Telegram-бота; без него денежные API-запросы отклоняются
- `FOXCOIN_ACCESS_KEY` — Secret с ключом сервиса FoxCoin
- `ADMIN_API_TOKEN` — Secret для защищенных админских API-вызовов
- `DEPOSIT_WEBHOOK_SECRET` — Secret для доверенных webhook-запросов от вашего сервера (не обязателен для callback FoxCoin)
- `FOXCOIN_SERVICE_ID` — необязательный ID сервиса для дополнительной проверки переводов

Не помещайте FoxCoin access key в `public/app.js`, URL, GitHub Pages или клиентские переменные: сервер передает его только как `Authorization: Bearer ...`.

### Пополнения и callback FoxCoin
Пополнение в приложении открывает FoxCoin Mini App. Чтобы автоматически зачислять платежи, настройте callback один раз после деплоя. Запрос ниже сам использует адрес `/api/deposit` текущего Cloudflare Pages домена; нужен `ADMIN_API_TOKEN`:

```bash
curl -X POST "https://ВАШ-ДОМЕН/api/foxcoin?action=set_callback" \
  -H "Authorization: Bearer $ADMIN_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{}"
```

Callback не доверяет сумме из входящего запроса: сервер сверяет `unique_id`, пользователя, сумму и направление с историей FoxCoin, затем зачисляет только входящий перевод `to_service`. Повторная доставка того же `unique_id` не зачисляется повторно. Для ручной сверки после сбоя администратор может вызвать `GET /api/foxcoin?action=sync_deposits` с тем же Bearer-токеном.

FoxCoin Service API также доступен серверно через `GET /api/foxcoin?action=service_info`, `service_stat`, `service_history` и `users_info`; изменение callback и maintenance требует `POST /api/foxcoin` и `ADMIN_API_TOKEN`.

> GitHub Pages отдает только статические файлы и не запускает `functions/`. Для работы баланса, пополнений и выводов сайт нужно развернуть в Cloudflare Pages (или на платформе, совместимой с Cloudflare Pages Functions). GitHub Pages workflow в этом репозитории не является backend-деплоем.

Для ручного деплоя из GitHub Actions добавьте repository secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` и `CLOUDFLARE_PAGES_PROJECT`, затем запустите workflow **Deploy to Cloudflare Pages** из вкладки Actions. Этот workflow публикует сайт вместе с Pages Functions; переменные приложения и binding D1 все равно нужно настроить в Cloudflare Pages.

## Локальный запуск (проверка UI)
```bash
cd public
python -m http.server 8080
```
Откройте `http://localhost:8080`

Этот способ запускает только статический интерфейс. Для проверки API используйте Cloudflare Pages local development (`wrangler pages dev public`) и локальный `.dev.vars`. Для локальной разработки в `.dev.vars` установите `ENVIRONMENT=development`; не устанавливайте это значение в production.

## Telegram Bot (кнопка открытия Mini App)
1. Установите зависимости:
```bash
pip install -r requirements.txt
```
2. Создайте `.env` из `.env.example`
3. Укажите:
   - `BOT_TOKEN`
   - `WEBAPP_URL` (URL задеплоенного Mini App)
4. Запустите:
```bash
python bot.py
```

## Что важно для продакшена (обязательно)
- Не доверять клиентским результатам игр: текущая Mines/Crash-логика выполняется в браузере
- Перенести генерацию раундов и расчет выигрышей на сервер до запуска с реальными средствами
- Подкрутку/админ-логику перенести на сервер с авторизацией
- Хранить баланс и историю в серверной базе; в этой интеграции используется Cloudflare D1

## Быстрая кастомизация
- Тексты/экраны: `public/index.html`
- Стили/цвета: `public/styles.css`
- Логика/интеграция/админка: `public/app.js`
- Ссылка поддержки: замените `SUPPORT_USERNAME` в `public/app.js`
