import { fetchNextCategoryUrl, sendCategoryResult, fetchNextProductUrl, sendProductResult, sendAvailabilityResult } from './api.js';
import { parseInOffscreen } from './parser.js';
import { downloadJsonFile } from './logger.js';
import { fetchPage } from './fetcher.js';
import {
    getSite,
    getTask,
    getStatus,
    setStatus,
    bumpStats,
    setLastError,
} from './state.js';
import { getSiteModule } from '../sites/index.js';
import { TASKS } from '../config.js';

// ---------- Настройки выполнения ----------
const MAX_PAGES_PER_TICK = 100;                 // предохранитель
const TICK_TIME_BUDGET_MS = 4 * 60 * 1000;      // < 5 мин лимита alarm-хендлера
const MIN_DELAY_MS = 500;
const MAX_DELAY_MS = 1500;

// ---------- Внутреннее состояние ----------
let runningLock = false;

function sleep(ms) {
    return new Promise(r => setTimeout(r, ms));
}

function randomDelay() {
    return MIN_DELAY_MS + Math.random() * (MAX_DELAY_MS - MIN_DELAY_MS);
}

// ---------- Точка входа ----------
export async function tick() {
    if (runningLock) return;
    runningLock = true;

    const startedAt = Date.now();
    try {
        if ((await getStatus()) !== 'running') return;

        const taskKey = await getTask();
        const task = TASKS.find(t => t.key === taskKey);

        if (!task) {
            await setLastError(`Неизвестная задача: ${taskKey}`);
            await setStatus('error');
            return;
        }

        if (!task.implemented) {
            await setLastError(`Задача не реализована: ${taskKey}`);
            await setStatus('error');
            return;
        }

        switch (task.key) {
            case 'list-products':
                await tickListProducts(startedAt);
                break;

            case 'product-details':
                await tickProductDetails(startedAt);
                break;

            case 'availability':
                await tickAvailability(startedAt);
                break;

            default:
                await setStatus('error');
                await setLastError(`Нет обработчика для задачи: ${task.key}`);
        }
    } catch (e) {
        await setLastError('tick: ' + e.message);
        await setStatus('error');
    } finally {
        runningLock = false;
    }
}

// ---------- Задача №1: список товаров ----------
async function tickListProducts(startedAt) {
    const siteKey = await getSite();
    const site = getSiteModule(siteKey);

    if (!site) {
        await setLastError(`Неизвестный сайт: ${siteKey}`);
        await setStatus('error');
        return;
    }

    for (let i = 0; i < MAX_PAGES_PER_TICK; i++) {
        if (Date.now() - startedAt > TICK_TIME_BUDGET_MS) return;
        if ((await getStatus()) !== 'running') return;

        // 1) запросить у сервера следующую страницу
        let next;
        try {
            next = await fetchNextCategoryUrl(siteKey);
        } catch (e) {
            await setLastError('next: ' + e.message);
            await setStatus('error');
            return;
        }

        if (!next || next.done || !next.url) {
            await setStatus('done');
            return;
        }

        const { id, url } = next;

        // 2) скачать HTML (fetch → fallback hidden tab)
        let html;
        try {
            html = await fetchPage(url);
        } catch (e) {
            await setLastError('fetch: ' + e.message);
            // сообщаем серверу, чтобы строка не залипла — тот же URL на повтор
            try {
                await sendCategoryResult(siteKey, {
                    id,
                    products: [],
                    is_last_page: false,
                    next_page_url: url,
                    error: e.message,
                });
            } catch (_) { /* игнорируем */ }
            await setStatus('error');
            return;
        }

        // 3) распарсить
        let parsed;
        try {
            parsed = await parseInOffscreen(siteKey, 'parseCategoryPage', { html, pageUrl: url });
        } catch (e) {
            await setLastError('parse: ' + e.message);
            try {
                await sendCategoryResult(siteKey, {
                    id,
                    products: [],
                    is_last_page: false,
                    next_page_url: url,
                    error: e.message,
                });
            } catch (_) { /* игнорируем */ }
            await setStatus('error');
            return;
        }

        // 4) отправить результат на сервер
        const payload = {
            id,
            products: parsed.products,
            is_last_page: !parsed.nextPageUrl,
            next_page_url: parsed.nextPageUrl,
            error: null,
        };

        let serverResult;
        try {
            serverResult = await sendCategoryResult(siteKey, payload);
        } catch (e) {
            await setLastError('result: ' + e.message);
            await setStatus('error');
            return;
        }

        // сохранить лог цикла в файл (папка Downloads)
        try {
            await downloadJsonFile(
                `scraper-category-${siteKey}-${id}-${Date.now()}.json`,
                {
                    brand: siteKey,
                    category_url: url,
                    products: payload.products,
                    result: serverResult,
                },
            );
        } catch (e) {
            // скачивание лога не должно ронять парсинг
            console.warn('[list] log download: ' + e.message);
        }

        // 5) обновить локальные счётчики
        await bumpStats({
            pagesProcessed: 1,
            productsFound: parsed.products.length,
            categoriesDone: parsed.nextPageUrl ? 0 : 1,
        });

        // 6) пауза, чтобы не долбить сервер
        await sleep(randomDelay());
    }
}

// ---------- Задача №2: данные о товаре ----------
async function tickProductDetails(startedAt) {
    const siteKey = await getSite();
    const site = getSiteModule(siteKey);

    if (!site) {
        await setLastError(`Неизвестный сайт: ${siteKey}`);
        await setStatus('error');
        return;
    }

    const lang = site.lang ?? null;

    for (let i = 0; i < MAX_PAGES_PER_TICK; i++) {
        if (Date.now() - startedAt > TICK_TIME_BUDGET_MS) return;
        if ((await getStatus()) !== 'running') return;

        // 1) запросить у сервера следующую ссылку на товар
        let next;
        try {
            next = await fetchNextProductUrl(siteKey, lang);
        } catch (e) {
            await setLastError('next: ' + e.message);
            await setStatus('error');
            return;
        }

        if (!next || next.done || !next.url) {
            await setStatus('done');
            return;
        }

        const { id, url } = next;

        const reportError = async (message) => {
            try {
                await sendProductResult(siteKey, { id, lang, product: null, error: message });
            } catch (_) { /* игнорируем */ }
        };

        const sku = (typeof site.skuFromUrl === 'function') ? site.skuFromUrl(url) : null;

        // 2) данные товара: предпочитаем JSON-эндпоинт detail,
        //    при неудаче — deprecated fallback на парсинг HTML-страницы
        let product = null;
        if (sku && typeof site.detailUrl === 'function' && typeof site.parseProductDetail === 'function') {
            try {
                const detailText = await fetchPage(site.detailUrl(sku));
                product = await parseInOffscreen(siteKey, 'parseProductDetail', { html: detailText, pageUrl: url, sku });
            } catch (e) {
                console.warn('[tick] detail: ' + e.message);
            }
        }

        if (!product || !product.id) {
            try {
                const html = await fetchPage(url);
                product = await parseInOffscreen(siteKey, 'parseProductPage', { html, pageUrl: url });
            } catch (e) {
                await setLastError('parse: ' + e.message);
                await reportError(e.message);
                await setStatus('error');
                return;
            }
        }

        if (!product || !product.id) {
            const err = 'Товар не распознан (пустой результат парсинга)';
            await setLastError('parse: ' + err);
            await reportError(err);
            await setStatus('error');
            return;
        }

        // 4) наличие размеров — отдельный JSON-эндпоинт (не критично).
        //    Предпочитаем cached/availability (полный IN_STOCK по размерам).
        let sizes = [];
        try {
            if (typeof site.parseAvailability === 'function') {
                const productId = product.id || sku;
                const availUrl = typeof site.cachedAvailabilityUrl === 'function'
                    ? site.cachedAvailabilityUrl(productId)
                    : site.availabilityUrl(productId);
                const availText = await fetchPage(availUrl);   // fetch → hidden tab fallback (проходит Akamai)
                sizes = await parseInOffscreen(siteKey, 'parseAvailability', { html: availText, sku: productId });
            }
        } catch (e) {
            // размеры не критичны — товар отправим и без них
            console.warn('[tick] availability: ' + e.message);
        }
        product.sizes = Array.isArray(sizes) ? sizes : [];

        // 5) отправить результат на сервер
        try {
            await sendProductResult(siteKey, { id, lang, product, error: null });
        } catch (e) {
            await setLastError('result: ' + e.message);
            await setStatus('error');
            return;
        }

        // 6) обновить локальные счётчики
        await bumpStats({
            pagesProcessed: 1,
            productsFound: 1,
        });

        // 7) пауза
        await sleep(randomDelay());
    }
}

// ---------- Задача №3: цены и наличие размеров ----------
async function tickAvailability(startedAt) {
    const siteKey = await getSite();
    const site = getSiteModule(siteKey);

    if (!site) {
        await setLastError(`Неизвестный сайт: ${siteKey}`);
        await setStatus('error');
        return;
    }

    const lang = site.lang ?? null;

    // Сводная статистика замера времени за tick (мс, суммарно по всем товарам)
    const timing = {
        count: 0,
        priceFetchMs: 0,
        priceParseMs: 0,
        availFetchMs: 0,
        availParseMs: 0,
    };

    for (let i = 0; i < MAX_PAGES_PER_TICK; i++) {
        if (Date.now() - startedAt > TICK_TIME_BUDGET_MS) return;

        // Stop: не запрашиваем следующую запись (/next), если процесс остановлен.
        // Уже полученная запись дообрабатывается и отправляется ниже,
        // а следующая итерация сюда не дойдёт.
        if ((await getStatus()) !== 'running') return;

        // 1) запросить у сервера следующую ссылку на товар
        let next;
        try {
            next = await fetchNextProductUrl(siteKey, lang);
        } catch (e) {
            await setLastError('next: ' + e.message);
            await setStatus('error');
            return;
        }

        if (!next || next.done || !next.url) {
            await setStatus('done');
            return;
        }

        const { id, url } = next;
        const sku = (typeof site.skuFromUrl === 'function') ? site.skuFromUrl(url) : null;
        if (!sku) {
            await setLastError('Не удалось извлечь SKU из URL: ' + url);
            await setStatus('error');
            return;
        }

        if (typeof site.detailUrl !== 'function' || typeof site.parseProductDetail !== 'function') {
            await setLastError('Сайт не поддерживает парсинг деталей через API');
            await setStatus('error');
            return;
        }

        // 2) детали товара: цена + попытка найти IN_STOCK в том же ответе
        // Замер: запрос цены (fetch detail + parseProductDetail)
        const tPriceFetchStart = performance.now();
        let detailText;
        try {
            detailText = await fetchPage(site.detailUrl(sku));
        } catch (e) {
            await setLastError('detail: ' + e.message);
            await setStatus('error');
            return;
        }
        const priceFetchMs = performance.now() - tPriceFetchStart;

        let priceBase = null;
        let priceSell = null;
        const tPriceParseStart = performance.now();
        try {
            const detail = await parseInOffscreen(siteKey, 'parseProductDetail', { html: detailText, pageUrl: url, sku });
            priceBase = detail?.priceBase ?? null;
            priceSell = detail?.priceSell ?? null;
        } catch (e) {
            await setLastError('detail parse: ' + e.message);
            await setStatus('error');
            return;
        }
        const priceParseMs = performance.now() - tPriceParseStart;

        // 3) наличие размеров: пробуем IN_STOCK из detail, иначе cached/availability
        // Замер: запрос доступности (parse из detail + опционально fetch cached/availability + parse)
        let sizes = [];
        let availFetchMs = 0;
        let availParseMs = 0;
        try {
            if (typeof site.parseAvailability === 'function') {
                const tAvailParseStart = performance.now();
                sizes = await parseInOffscreen(siteKey, 'parseAvailability', { html: detailText, sku });
                availParseMs += performance.now() - tAvailParseStart;

                if (sizes.length === 0) {
                    const cachedUrl = typeof site.cachedAvailabilityUrl === 'function'
                        ? site.cachedAvailabilityUrl(sku)
                        : site.availabilityUrl(sku);

                    const tAvailFetchStart = performance.now();
                    const availText = await fetchPage(cachedUrl);
                    availFetchMs = performance.now() - tAvailFetchStart;

                    const tAvailParse2Start = performance.now();
                    sizes = await parseInOffscreen(siteKey, 'parseAvailability', { html: availText, sku });
                    availParseMs += performance.now() - tAvailParse2Start;
                }
            }
        } catch (e) {
            await setLastError('availability: ' + e.message);
            await setStatus('error');
            return;
        }

        timing.count += 1;
        timing.priceFetchMs += priceFetchMs;
        timing.priceParseMs += priceParseMs;
        timing.availFetchMs += availFetchMs;
        timing.availParseMs += availParseMs;

        console.log(
            `[tick] availability ${sku}: цена ${priceFetchMs.toFixed(0)}ms fetch + ${priceParseMs.toFixed(0)}ms parse, ` +
            `доступность ${availFetchMs.toFixed(0)}ms fetch + ${availParseMs.toFixed(0)}ms parse`
        );

        // 4) отправить результат на сервер
        try {
            await sendAvailabilityResult(siteKey, { id, priceBase, priceSell, sizes });
        } catch (e) {
            await setLastError('result: ' + e.message);
            await setStatus('error');
            return;
        }

        // 5) обновить локальные счётчики
        await bumpStats({
            pagesProcessed: 1,
            productsFound: 1,
        });

        // 6) пауза. Если нажат Stop — выходим сразу, следующую запись не берём.
        if ((await getStatus()) !== 'running') return;
        await sleep(randomDelay());
    }

    if (timing.count > 0) {
        console.log(
            `[tick] availability: обработано ${timing.count} товаров, среднее на товар — ` +
            `цена ${(timing.priceFetchMs / timing.count).toFixed(0)}ms fetch + ${(timing.priceParseMs / timing.count).toFixed(0)}ms parse, ` +
            `доступность ${(timing.availFetchMs / timing.count).toFixed(0)}ms fetch + ${(timing.availParseMs / timing.count).toFixed(0)}ms parse`
        );
    }
}

export async function ensureAlarm() {
    const existing = await chrome.alarms.get('scraper-tick');
    if (!existing) {
        chrome.alarms.create('scraper-tick', { periodInMinutes: 0.5 });
    }
}