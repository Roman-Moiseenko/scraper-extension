# Scraper Extension — Документация проекта

Документ описывает архитектуру, конвенции и фактическое состояние проекта так, чтобы новый AI-агент мог продолжить работу без восстановления контекста из переписки.

---

## 1. Цель проекта

Chrome-расширение (Manifest V3) для парсинга товаров с сайтов брендов (adidas.pl, salomon.com, nike.com/pl), защищённых WAF (Akamai, PerimeterX, Kasada). Расширение работает в браузере пользователя, использует его реальную сессию и cookies, поэтому обходит поведенческие и TLS-детекторы, которые блокируют серверный парсинг.

Пользователь: маркетолог/аналитик, вручную запускающий парсинг из popup и наблюдающий прогресс. Останавливать/продолжать работу можно в любой момент.

Бэкенд: Laravel, отдельный проект, здесь не разрабатывается. Расширение лишь выполняет контракт API (см. §5).

---

## 2. Ключевые архитектурные решения

| Решение | Обоснование |
|---|---|
| Chrome MV3, `service_worker` + `"type": "module"` | Требование Chrome с 2024. `import`/`export` работает только с `"type": "module"`. |
| Сервер — источник истины | Расширение не хранит очередь и прогресс. Chrome убивает SW через ~30 с простоя, любая локальная очередь будет потеряна. Все checkpoint — в БД Laravel. |
| Алгоритм «спросил → обработал → отчитался → спросил» | `tick()` делает ограниченную пачку работы и выходит. Alarm каждые 30 сек перезапускает `tick()`. |
| `chrome.alarms`, не `while(true)` | MV3 не даёт держать SW живым бесконечно. `alarms.onAlarm` — единственное надёжное событие для периодических задач. |
| `fetch` из SW + fallback на скрытую вкладку | `fetch` идёт через TLS-стек Chrome (обходит JA3-детект Akamai) и прикладывает cookies. Если WAF всё же вернул челлендж — открываем `chrome.tabs.create({active:false})`, ждём `status:'complete'`, читаем `documentElement.outerHTML` через `scripting.executeScript`. |
| Модули сайтов через общий контракт | Каждый бренд — отдельная папка `sites/<key>/` с `parseCategoryPage`, `parseProductPage`, `parseAvailability`. `runner.js` не знает про конкретный сайт. |
| API key в заголовке `X-Api-Key` | Хранится в [`config.js`](config.js:2), отправляется в каждом запросе. |
| Бренд в теле запроса, не в URL | Контракт: `POST /api/scraper-categories/next` и `POST /api/scraper-products/next` с `{"brand": "adidas"}`. |

---

## 3. Структура файлов (фактическая)

```
extension/
├── manifest.json                 ← MV3: permissions, host_permissions, SW type=module
├── config.js                     ← хардкод API_BASE, API_KEY, реестр TASKS
├── background/
│   ├── service-worker.js         ← точка входа SW: boot, onMessage, onAlarm
│   ├── state.js                  ← chrome.storage.local: site, task, status, stats, last_error
│   ├── api.js                    ← клиент Laravel API (fetch + X-Api-Key)
│   ├── fetcher.js                ← fetchPage(url): fetch → fallback hidden tab
│   └── runner.js                 ← tick(), tickListProducts(), tickProductDetails(), tickAvailability(), ensureAlarm()
├── sites/
│   ├── index.js                  ← реестр MODULES, export getSiteModule(key)
│   └── adidas/
│       ├── index.js              ← default export: SiteModule
│       ├── selectors.js          ← все CSS-селекторы в одном файле
│       └── extract.js            ← чистые функции: category → {products,nextPageUrl}, product → product, availability → sizes
├── popup/
│   ├── popup.html                ← UI: селектор сайта + селектор задачи + Start/Stop + статус
│   └── popup.js                  ← import TASKS, рендер, chrome.runtime.sendMessage
└── icons/                        ← icon-16/24/48/128.png (manifest использует 16/48/128)
```

Файлы `sites/` лежат в корне расширения, НЕ внутри `background/`. Импорт из [`runner.js`](background/runner.js:11): `'../sites/index.js'`.

### Устаревшие / неиспользуемые файлы (мусор от первой итерации)

| Файл | Статус | Что делать |
|---|---|---|
| [`background.js`](background.js:1) | Мёртвый черновик старого подхода (`startScrapingLoop`, открытие вкладки из SW). НЕ подключён в manifest (manifest указывает `background/service-worker.js`). | Удалить при наведении порядка. |
| [`content/content.js`](content/content.js:1) | Старый content script (`scrapePage`). Manifest НЕ объявляет `content_scripts`, поэтому не используется. | Удалить. |
| [`content/parser.js`](content/parser.js:1) | Пустой. | Удалить. |
| [`lib/messaging.js`](lib/messaging.js:1) | Пустой. | Удалить. |
| [`package.json`](package.json:1) | Не используется расширением (без npm/bundler). `"type": "commonjs"` и `main: index.js` могут сбивать с толку. | Можно удалить или игнорировать. |
| [`icons/icon-24.png`](icons/icon-24.png) | Лишний (manifest не ссылается на 24px). | Не мешает, можно удалить. |

Актуальная точка входа — [`background/service-worker.js`](background/service-worker.js:1). Старый корневой [`background.js`](background.js:1) с ним НЕ связан.

---

## 4. Контракт модуля сайта (`sites/base.js`-стиль)

Каждый бренд экспортирует `default` объект:

```js
{
  key: 'adidas',                                       // строковый ключ = brand в API
  hosts: ['https://www.adidas.pl'],                    // для host_permissions манифеста
  lang: 'pl',                                          // локаль сайта, передаётся в корне API-запросов

  parseCategoryPage(html, pageUrl) {
    // → { products: [{sku, url}], nextPageUrl: string|null }
  },
  skuFromUrl(url) {
    // → код товара (SKU) из URL карточки
  },
  detailUrl(id) {
    // → JSON-эндпоинт деталей товара (https://www.adidas.pl/gw/prd/details/{id}/detail)
  },
  parseProductDetail(text, pageUrl) {
    // → product из JSON detail (id, name, priceSell←discount_price, priceBase←original_price, images, color, whom, url)
  },
  parseProductPage(html, pageUrl) {
    // @deprecated — HTML-парсер, оставлен как fallback
    // → product: { id, name, sku, description, priceSell, priceBase,
    //              images, color, model, series, whom, material, url, weight, surface, sizes: [] }
  },
  availabilityUrl(id) {
    // @deprecated — используй cachedAvailabilityUrl
    // → https://www.adidas.pl/api/products/{id}/availability
  },
  cachedAvailabilityUrl(id) {
    // → https://www.adidas.pl/api/products/{id}/cached/availability (содержит IN_STOCK по размерам)
  },
  parseAvailability(data, sku) {
    // → sizes: [{ size, sku, available, price: null }] — только availability_status = IN_STOCK
  },
}
```

`parseCategoryPage`, `skuFromUrl`, `detailUrl`, `parseProductDetail`, `cachedAvailabilityUrl` и `parseAvailability` реализованы для adidas. `parseProductPage` и `availabilityUrl` помечены `@deprecated`, но оставлены как fallback.

Фактическая реализация adidas:
- [`sites/adidas/index.js`](sites/adidas/index.js:1) — тонкая обёртка: `parseCategoryPage`, `skuFromUrl`, `detailUrl`, `parseProductDetail` (новое), `cachedAvailabilityUrl` (новое), `parseProductPage` (deprecated), `availabilityUrl` (deprecated), `parseAvailability`.
- [`sites/adidas/selectors.js`](sites/adidas/selectors.js:1) — экспорт `SEL` (карточки, ссылка, пагинация).
- [`sites/adidas/extract.js`](sites/adidas/extract.js:1) — `extractCategoryPage`, `extractProductDetail` (новое), `extractProductPage` (deprecated), `extractAvailability`. SKU из URL по regex `/\/([A-Z0-9]{4,10})\.html?(?:[?#].*)?$/i`, дедупликация по SKU, fallback на `a[href$=".html"]`, пагинация из `SEL.nextPage`.

---

## 5. Протокол с Laravel

Все запросы: `POST {API_BASE}<path>`, заголовки:

```
Content-Type: application/json
Accept: application/json
X-Api-Key: <API_KEY>
```

Фактические значения в [`config.js`](config.js:1):

```js
export const API_BASE = 'http://127.0.0.1:8000';
export const API_KEY  = 'tNCq3q4xN9pykuPWts6mrgJ3ydhr2CUmPcguvsXsxLtTLpiF';
```

### 5.1. `/api/scraper-categories/next`

Запрос: `{ "brand": "adidas" }`

Ответ (есть работа):
```json
{ "id": 123, "url": "https://www.adidas.pl/..." }
```

Ответ (всё обойдено):
```json
{ "done": true }
```

Семантика на бэкенде: возвращать первую недообработанную строку очереди категорий для данного бренда. «Недообработанная» = `next_page_url IS NOT NULL` OR `result_sent_at IS NULL`. Категории с `next_page_url = NULL` считаются завершёнными. При первом вызове, если очередь пуста, бэкенд сам должен засеять её из мастер-списка категорий бренда (это НЕ работа расширения).

Реализация: [`api.js`](background/api.js:25) → `fetchNextCategoryUrl(brand)`.

### 5.2. `/api/scraper-categories/result`

Запрос:
```json
{
  "brand": "adidas",
  "id": 123,
  "products": [{ "sku": "KZ9160", "url": "https://..." }],
  "is_last_page": false,
  "next_page_url": "https://www.adidas.pl/...?page=2",
  "error": null
}
```

Семантика на бэкенде:
- `products`: upsert по `UNIQUE(brand, sku)` — дубликаты молча игнорируются;
- `next_page_url = null` → категория закрыта;
- `error != null` → строку не продвигать, оставить с тем же URL для повтора;
- `id` — это `scraper_categories.id`, не `products.id`.

Реализация: [`api.js`](background/api.js:40) → `sendCategoryResult(brand, payload)`.

### 5.3. `/api/scraper-products/next` и `/api/scraper-products/result` (задача 2)

`/api/scraper-products/next`: запрос `{ "brand": "adidas", "lang": "pl" }` → `{ "id": 123, "url": "https://www.adidas.pl/..." }` или `{ "done": true }`.

`/api/scraper-products/result`: запрос:

```json
{
  "brand": "adidas",
  "id": 123,
  "lang": "pl",
  "product": {
    "id": "JI0079",
    "name": "Buty Superstar II",
    "sku": "JI0079",
    "description": "...",
    "priceSell": 529,
    "priceBase": 529,
    "images": ["https://assets.adidas.com/images/..."],
    "color": ["Czerń"],
    "model": "NJG92",
    "series": "SuperII",
    "whom": ["Для всех", "Для него", "Для нее"],
    "material": ["Cholewka ze skóry"],
    "url": "https://www.adidas.pl/...",
    "weight": 424.5,
    "surface": ["Asfalt"],
    "sizes": [{ "size": "42", "sku": "JI0079_620", "available": true, "price": null }]
  },
  "error": null
}
```

`lang` передаётся в корне (`next` и `result`) из поля модуля сайта `lang`. Для adidas — `"pl"`.

Семантика: `error != null` → строку не продвигать, оставить для повтора. `next_page_url` не отправляется — в задаче 2 его нет.

Реализация: [`api.js`](background/api.js) → `fetchNextProductUrl(brand, lang)`, [`api.js`](background/api.js) → `sendProductResult(brand, payload)`.

### 5.4. `/api/scraper-available/next` и `/api/scraper-available/result` (задача 3)

`/api/scraper-available/next`: запрос `{ "brand": "adidas", "lang": "pl" }` → `{ "id": 123, "url": "https://www.adidas.pl/..." }` или `{ "done": true }`.

Алгоритм — как у задачи 2: получить ссылку → спарсить доступность → отправить результат → по циклу. Цена на этом этапе не проверяется и передаётся как `null`.

`/api/scraper-available/result`: запрос:
```json
{
  "id": 123,
  "brand": "adidas",
  "priceBase": null,
  "priceSell": null,
  "sizes": [{ "size": "35 1/2", "sku": "JQ1978_520", "available": true, "price": null }]
}
```

- `id` — id строки очереди доступности, `brand` — ключ сайта;
- `priceBase`/`priceSell` — всегда `null` (этап проверяет только доступность);
- `sizes` — формат как `product.sizes` в `/api/scraper-products/result`, только размеры с `availability_status = IN_STOCK`; `price` в размере всегда `null` (в availability-ответе цены нет).

Реализация: [`api.js`](background/api.js) → `fetchNextAvailableUrl(brand, lang)`, [`api.js`](background/api.js) → `sendAvailabilityResult(brand, payload)`.

---

## 6. Состояние задачи (popup)

Три задачи в [`config.js`](config.js:3), реализованы все:

```js
export const TASKS = [
  { key: 'list-products',   title: 'Собрать список товаров',     implemented: true,  sites: ['adidas'] },
  { key: 'product-details', title: 'Получить данные о товарах',  implemented: true,  sites: ['adidas'] },
  { key: 'availability',    title: 'Цены и наличие размеров',    implemented: true,  sites: ['adidas'] },
];
```

Каждая задача имеет поле `hint` (описание в [`config.js`](config.js:3)).

В popup селектор задач показывает все три; `option` для нереализованных задач — `disabled` ([`popup.js`](popup/popup.js:22)), сейчас все три доступны. Кнопка Start защищена двумя проверками в [`popup.js`](popup/popup.js:102): `task.implemented` и `task.sites.includes(site)`.

Селектор сайта в [`popup.html`](popup/popup.html:114) сейчас содержит только `<option value="adidas">adidas.pl</option>`.

---

## 7. Поток выполнения (`runner.tick()`)

```
tick()
├─ if runningLock → return                              // защита от параллельного вызова
├─ if getStatus() !== 'running' → return
├─ task = TASKS.find(getTask())
├─ switch (task.key)
│   ├─ 'list-products'  → tickListProducts()
│   ├─ 'product-details'→ tickProductDetails()
│   └─ 'availability'   → tickAvailability()
└─ finally: runningLock = false
```

Реализация: [`background/runner.js`](background/runner.js:32). Дополнительные проверки: неизвестная задача → `error`; `!task.implemented` → `error`.

`tickListProducts(startedAt)` ([`runner.js`](background/runner.js:83)):

```
for i in 0..MAX_PAGES_PER_TICK (100):
  if elapsed > TICK_TIME_BUDGET_MS (4 мин) → return
  if status !== 'running' → return

  next = fetchNextCategoryUrl(brand)         // POST /api/scraper-categories/next
  if next.done → setStatus('done'); return

  html = fetchPage(next.url)                 // fetch → hidden tab fallback
  parsed = site.parseCategoryPage(html, next.url)
  sendCategoryResult(brand, {                // POST /api/scraper-categories/result
    id: next.id,
    products: parsed.products,
    is_last_page: !parsed.nextPageUrl,
    next_page_url: parsed.nextPageUrl,
    error: null,
  })
  bumpStats({ pagesProcessed: 1, productsFound: N, categoriesDone: ? })

  sleep(500..1500ms random)                  // антибот-пауза
```

Константы в [`runner.js`](background/runner.js:15):
```js
const MAX_PAGES_PER_TICK = 100;
const TICK_TIME_BUDGET_MS = 4 * 60 * 1000;   // < 5 мин лимита alarm-хендлера
const MIN_DELAY_MS = 500;
const MAX_DELAY_MS = 1500;
```

**Анти-залипание**: при ошибке `fetch`/`parse` отправлять `result` с `error` и `next_page_url = url` (тот же URL), чтобы сервер понял: строку надо повторить. Реализовано в [`runner.js`](background/runner.js:121) (fetch) и [`runner.js`](background/runner.js:141) (parse).

`tickProductDetails(startedAt)` ([`runner.js`](background/runner.js:180)):

```
for i in 0..MAX_PAGES_PER_TICK:
  if elapsed > TICK_TIME_BUDGET_MS → return
  if status !== 'running' → return

  next = fetchNextProductUrl(brand, lang)    // POST /api/scraper-products/next
  if next.done → setStatus('done'); return

  sku = site.skuFromUrl(next.url)

  // новый путь: JSON-эндпоинт detail (не парсим всю страницу)
  if sku && site.detailUrl && site.parseProductDetail:
      detailText = fetchPage(site.detailUrl(sku))
      product = site.parseProductDetail(detailText, next.url)

  // deprecated fallback: HTML-парсер
  if !product || !product.id:
      html = fetchPage(next.url)
      product = site.parseProductPage(html, next.url)

  sizes = []
  if site.parseAvailability:
      text = fetchPage(site.cachedAvailabilityUrl(product.id))   // JSON cached/availability
      sizes = site.parseAvailability(text, sku)   // только availability_status = IN_STOCK
  product.sizes = sizes

  sendProductResult(brand, {                  // POST /api/scraper-products/result
    id: next.id, lang, product, error: null,
  })
  bumpStats({ pagesProcessed: 1, productsFound: 1 })

  sleep(500..1500ms random)
```

При ошибке `fetch`/`parse` — `sendProductResult` с `product: null` и `error: message`, чтобы строка не залипла. Ошибка `availability` некритична: товар отправляется без размеров, в SW-консоль пишется `[tick] availability: ...`.

`tickAvailability(startedAt)` ([`runner.js`](background/runner.js:312)):

```
for i in 0..MAX_PAGES_PER_TICK:
  if elapsed > TICK_TIME_BUDGET_MS → return
  if status !== 'running' → return

  next = fetchNextAvailableUrl(brand, lang)   // POST /api/scraper-available/next
  if next.done → setStatus('done'); return

  sku = site.skuFromUrl(next.url)

  text = fetchPage(site.cachedAvailabilityUrl(sku))   // только доступность
  sizes = site.parseAvailability(text, sku)           // только availability_status = IN_STOCK

  sendAvailabilityResult(brand, {              // POST /api/scraper-available/result
    id: next.id, priceBase: null, priceSell: null, sizes,
  })
  bumpStats({ pagesProcessed: 1, productsFound: 1 })

  sleep(500..1500ms random)
```

В `tickAvailability` любая ошибка `fetch`/`parse` критична: статус → `error`, результат не отправляется (строка остаётся в очереди на повтор).

`ensureAlarm()` ([`runner.js`](background/runner.js:398)): создаёт `chrome.alarms` с именем `scraper-tick` и `periodInMinutes: 0.5`, если его ещё нет.

---

## 8. Конвенции кода

1. **ESM везде.** Все `.js` используют `import`/`export`. `manifest.background.type = "module"` ([`manifest.json`](manifest.json:12)).
2. **Никаких зависимостей.** Ни npm, ни bundler. Чистый JS, работает в Chrome напрямую.
3. **Хардкод только в [`config.js`](config.js:1).** Меняющиеся значения (домены, ключи, задачи) — только там.
4. **Селекторы — только в `sites/<site>/selectors.js`.** Парсинг — только в `extract.js`. `index.js` — тонкая обёртка.
5. **`console.log` с префиксом `[SW]`, `[tick]`, `[list]`** — для отладки через SW-консоль.
6. **Никаких `alert`, `confirm`, `prompt`** — они блокируют SW.
7. **UTF-8 без BOM для всех файлов.** Проверять при сохранении в PhpStorm.
8. **`host_permissions` в манифесте** должны покрывать: домены сайтов брендов + `API_BASE`.

---

## 9. Известные подводные камни

| Симптом | Причина | Лечение |
|---|---|---|
| `Service worker registration failed. Status code: 15` | Любая ошибка в графе import (отсутствующий экспорт, неверный путь, файл не на месте) | Открыть `chrome://extensions/` → Errors → точная ошибка. Проверить, что каждый `import { X }` имеет `export X` в целевом файле. |
| `Could not establish connection. Receiving end does not exist` | SW не зарегистрирован (см. выше) | То же. |
| Start ничего не делает | SW упал, `chrome.runtime.sendMessage` не дошёл | Inspect views: service worker → Console → искать `[SW] booted`. Если нет — смотреть Errors. |
| 404 от Laravel на `/api/scraper-categories/next` | Лишний `/api` в `API_BASE` (например, `http://x/api` + `/api/...` = `/api/api/...`), либо `route:cache` не сброшен, либо `/` в конце | Network tab в SW → точный URL → сравнить с `route:list`. `php artisan optimize:clear`. |
| `Failed to fetch` на API-запрос | CORS / `host_permissions` не включает домен `API_BASE`, либо сервер недоступен | Проверить домен в [`manifest.json`](manifest.json:7) → `host_permissions`. Проверить, что Laravel слушает нужный порт. |
| Рассогласование протокола API | Исправлено: [`manifest.json`](manifest.json:7) содержит и `http://127.0.0.1:8000/*`, и `https://127.0.0.1:8000/*` под `API_BASE = 'http://127.0.0.1:8000'` ([`config.js`](config.js:1)). | — |
| `TypeError: Cannot read property 'xxx' of null` в `parseCategoryPage` | Селекторы устарели (редизайн сайта) | Обновить `sites/<site>/selectors.js`. Fallback: `a[href$=".html"]` + regex SKU. |
| Кракозябры в popup (`РЎР°Р№С‚`) | `popup.html` сохранён не в UTF-8 | PhpStorm → правый нижний угол → UTF-8 → Convert → Save. |
| Счётчики не растут, статус running, `last_error` пусто | `tick()` висит на первом fetch | SW → Network → смотреть запрос `next`. |
| Статус done, но счётчики = 0 | Сервер вернул `{done: true}` на первом же запросе | Проверить, что в очереди `scraper_categories` для adidas есть данные. |

---

## 10. Как добавить новый сайт (например, salomon)

1. Создать `sites/salomon/selectors.js` — собрать актуальные селекторы через DevTools на `salomon.com/pl-pl`.
2. Создать `sites/salomon/extract.js` — реализовать `extractCategoryPage(html, pageUrl)`, возвращающий `{products: [{sku, url}], nextPageUrl}`. SKU извлекать из URL (обычно `/{slug}/{SKU}.html` или `?sku=...`).
3. Создать `sites/salomon/index.js` — экспортировать `default` объект с `key: 'salomon'`, `hosts`, `parseCategoryPage`.
4. Зарегистрировать в [`sites/index.js`](sites/index.js:1): `import salomon from './salomon/index.js';` и `const MODULES = { adidas, salomon };`.
5. В [`manifest.json`](manifest.json:7) добавить `"https://www.salomon.com/*"` в `host_permissions`.
6. В [`config.js`](config.js:3) — `sites: ['adidas', 'salomon']` в задачу `list-products`, и добавить `<option value="salomon">salomon.com</option>` в [`popup.html`](popup/popup.html:114).
7. На бэкенде — реализовать ту же логику для `brand=salomon`.

---

## 11. Задача availability (задача 3) — реализовано

1. [`config.js`](config.js:3) — `availability.implemented = true`.
2. [`runner.js`](background/runner.js:65) — ветка `case 'availability'` вызывает `await tickAvailability(startedAt)`.
3. [`runner.js`](background/runner.js:312) — `tickAvailability(startedAt)`:
   - `fetchNextAvailableUrl(brand, lang)` → `{id, url}` из очереди доступности;
   - `site.skuFromUrl(url)` → код товара;
   - `fetchPage(site.cachedAvailabilityUrl(sku))` → только доступность;
   - `site.parseAvailability(text, sku)` → только `availability_status = IN_STOCK`;
   - `sendAvailabilityResult(brand, { id, priceBase: null, priceSell: null, sizes })` → `POST /api/scraper-available/result`;
   - `bumpStats`.
4. [`api.js`](background/api.js) — `fetchNextAvailableUrl(brand, lang)`, `sendAvailabilityResult(brand, payload)`.
5. [`sites/adidas/index.js`](sites/adidas/index.js) — `cachedAvailabilityUrl`, `skuFromUrl`, `parseAvailability` (задача 3); `detailUrl`/`parseProductDetail` используются задачей 2.
6. Бэкенд — эндпоинты `POST /api/scraper-available/next` и `POST /api/scraper-available/result` с DTO `{id, brand, priceBase, priceSell, sizes}`.

Важно: задачи 1, 2 и 3 независимы — их можно запускать в любой момент, у них разные очереди на бэкенде. Пользователь в popup выбирает задачу, которая сейчас нужна.

---

## 12. Отладка: шпаргалка

```js
// В SW-консоли:
chrome.runtime.getManifest()                    // расширение зарегистрировано
chrome.storage.local.get(null).then(console.log) // site, task, status, stats, last_error
chrome.alarms.getAll().then(console.log)        // должно быть [{name:'scraper-tick',...}]
chrome.alarms.create('scraper-tick', {periodInMinutes: 0.5}) // создать вручную
await chrome.storage.local.set({status: 'running'}); await chrome.storage.local.set({task:'list-products'})
// затем вручную вызвать:
import('./runner.js').then(m => m.tick())       // прогнать tick без ожидания alarm
```

- В popup-консоли (правый клик внутри popup → Inspect → Console) — ошибки import, `chrome.runtime.lastError`.
- В Network tab SW-консоли (не popup!) — все запросы к Laravel и к сайтам брендов.
- Триггер для немедленного запуска: кнопка Start вызывает `tick()` сразу, не ждёт alarm. Alarm нужен только для продолжения работы после паузы.

Ключи `chrome.storage.local` (фактические, см. [`state.js`](background/state.js:1)):
- `site` (default `'adidas'`)
- `task` (default `'list-products'`)
- `status` (`idle` | `running` | `stopped` | `done` | `error`)
- `stats` = `{ pagesProcessed, productsFound, categoriesDone }`
- `last_error`

---

## 13. Что НЕ делать

- ❌ Не хранить очередь в `chrome.storage.local` — она потеряется при закрытии браузера.
- ❌ Не использовать `setTimeout`/`setInterval` для длительных процессов — SW умрёт, таймер потеряется.
- ❌ Не использовать `XMLHttpRequest` — только `fetch`.
- ❌ Не отправлять `X-Api-Key` в preflight OPTIONS (Chrome сам его не отправит; сервер не должен требовать ключ на OPTIONS — это ломает CORS).
- ❌ Не парсить HTML через regex — только `DOMParser` в `extract.js`.
- ❌ Не хардкодить URL API в `runner.js`/`api.js` — только через `API_BASE` из `config.js`.
- ❌ Не добавлять новые задачи, пока не реализована текущая, — задачи пишутся последовательно, чтобы не распылять внимание.
- ❌ Не пытаться обойти `robots.txt` техническими методами (например, подменой User-Agent для `/api/products/*/availability`). Расширение работает в браузере пользователя — это легитимный пользовательский запрос, а не краулер. Этой границы не переходим.

---

## 14. Приоритеты следующего агента

1. **Проверить задачу 2 (product-details) на adidas** — прогон через новый detail-эндпоинт, корректность полей `product` и `sizes`.
2. **Проверить задачу 3 (availability) на adidas** — прогон через `/api/scraper-available/*`, корректность `sizes` (цена всегда `null`).
3. **Добавить salomon** — если adidas работает, второй сайт — это копипаст с новыми селекторами, проверит расширяемость контракта (category + product + availability).
4. **Вычистить мусор** — удалить [`background.js`](background.js:1), `content/`, `lib/messaging.js`, при необходимости `package.json` (см. §3).

Порядок не случайный: каждая следующая задача использует данные и паттерны предыдущей, а отладка в браузере пользователя ограничена по скорости (нельзя гонять тысячи запросов за минуту).

---

## 15. Язык и стиль общения с пользователем

Пользователь — разработчик Laravel, не новичок в вебе, но в браузерных расширениях — не эксперт. Он резко реагирует на потерю контекста (если агент забыл, что задач три, или что `API_BASE` — хардкод). Перед ответом перечитывать ТЗ и текущее состояние. Отвечать по-русски, коротко, по делу, с кодом. Никаких «может быть» — только конкретика. Если что-то не уверены — спросить одним вопросом, а не гадать.

Не использовать слова «давайте рассмотрим» и прочие воды. Сразу — ответ. Если ответ требует изменений в нескольких файлах, перечислить файлы, дать полный код каждого изменяемого файла (не фрагменты). Это правило пользователь установил явно.

---

## 16. Быстрый старт для нового агента

Четыре файла, дающие полную картину текущего состояния:

1. [`config.js`](config.js:1) — `API_BASE`, `API_KEY`, `TASKS`.
2. [`sites/index.js`](sites/index.js:1) — реестр сайтов.
3. [`background/runner.js`](background/runner.js:1) — логика `tick()`.
4. [`popup/popup.html`](popup/popup.html:1) — UI.

Точка входа расширения — [`background/service-worker.js`](background/service-worker.js:1) (НЕ корневой [`background.js`](background.js:1)).
